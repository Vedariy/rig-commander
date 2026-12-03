import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_LOCAL_SERVICES,
  isLoopbackHealthUrl,
  sanitizeLocalServicesConfig
} from '../openrig/assets/domain/resilience-model.js';
import { LocalServiceResilienceProvider } from '../openrig/lib/resilience/local-service-provider.mjs';
import { FleetResilienceService } from '../openrig/lib/resilience/index.mjs';
import { ActionAuditLog } from '../openrig/lib/action-audit.mjs';
import { ShiftHistoryStore } from '../openrig/lib/shift-history.mjs';
import { tDeck } from '../openrig/assets/domain/i18n.js';
import {
  renderCrashCartBannerHtml,
  renderResilienceModalHtml
} from '../openrig/assets/ui/resilience-view.js';

test('Slice 26: sanitizeLocalServicesConfig enforces unit allowlists, loopback-only healthUrl (anti-SSRF), and 32-service cap', () => {
  assert.equal(isLoopbackHealthUrl('http://127.0.0.1:11434/api/tags'), true);
  assert.equal(isLoopbackHealthUrl('http://localhost:8000/health'), true);
  assert.equal(isLoopbackHealthUrl('http://[::1]:8080/healthz'), true);
  assert.equal(isLoopbackHealthUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isLoopbackHealthUrl('https://evil.example.com/health'), false);
  assert.equal(isLoopbackHealthUrl('http://user:pass@127.0.0.1:8000/health'), false);
  assert.equal(isLoopbackHealthUrl('file:///etc/passwd'), false);

  const res = sanitizeLocalServicesConfig({
    services: [
      { id: 'ollama-s1', label: 'Ollama S1', unit: 'homebrew.mxcl.ollama', healthUrl: 'http://127.0.0.1:11434/api/tags' },
      { id: 'tunnel-pwa', manager: 'systemd-user', unit: 'cloudflared.service', intentionallyStopped: true },
      // Rejected entries:
      { id: 'bad-ssrf', unit: 'com.good.unit', healthUrl: 'http://10.0.0.1:8000/health' },
      { id: 'bad-flag', unit: '--user-inject' },
      { id: 'bad-shell', unit: 'foo;rm -rf /' },
      { id: 'bad-mgr', manager: 'arbitrary-shell', unit: 'foo.service' },
      { id: 'ollama-s1', unit: 'duplicate.unit' }
    ]
  }, { platform: 'darwin' });

  assert.equal(res.services.length, 2);
  assert.equal(res.rejectedCount, 5);
  assert.deepEqual(res.services[0], {
    id: 'ollama-s1',
    label: 'Ollama S1',
    manager: 'launchd',
    unit: 'homebrew.mxcl.ollama',
    healthUrl: 'http://127.0.0.1:11434/api/tags',
    intentionallyStopped: false
  });
  assert.equal(res.services[1].manager, 'systemd-user');
  assert.equal(res.services[1].intentionallyStopped, true);

  // Enforce MAX_LOCAL_SERVICES cap
  const many = Array.from({ length: MAX_LOCAL_SERVICES + 5 }, (_, i) => ({
    id: `svc-${i}`,
    unit: `com.test.svc-${i}`
  }));
  const capped = sanitizeLocalServicesConfig(many, { platform: 'darwin' });
  assert.equal(capped.services.length, MAX_LOCAL_SERVICES);
  assert.equal(capped.rejectedCount, 5);
});

test('Slice 26: LocalServiceResilienceProvider is strictly idle-silent when 0 services are configured', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-svc-empty-'));
  let execCalls = 0;
  let fetchCalls = 0;
  const provider = new LocalServiceResilienceProvider({
    stateDir: tmpDir,
    execFileFn: async () => { execCalls += 1; return { stdout: '' }; },
    fetchImpl: async () => { fetchCalls += 1; return { ok: true }; }
  });

  const probed = await provider.probe();
  assert.deepEqual(probed, { daemonUp: true, liveRigs: [], liveNodes: [] });
  assert.equal(execCalls, 0);
  assert.equal(fetchCalls, 0);

  // Corrupt JSON config degrades cleanly without crashing
  fs.writeFileSync(path.join(tmpDir, 'services.json'), '{not-valid-json', { mode: 0o600 });
  const probedCorrupt = await provider.probe();
  assert.deepEqual(probedCorrupt, { daemonUp: true, liveRigs: [], liveNodes: [] });
  assert.equal(provider.lastConfigWarning, 'corrupt_services_config');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Slice 26: launchd + systemd-user probe detects stopped units and unhealthy loopback healthchecks, and executes 2-step planHash recovery with honest receipts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-svc-test-'));
  const svcPath = path.join(tmpDir, 'services.json');
  fs.writeFileSync(svcPath, JSON.stringify({
    services: [
      { id: 'ollama-s1', label: 'Ollama S1', manager: 'launchd', unit: 'homebrew.mxcl.ollama', healthUrl: 'http://127.0.0.1:11434/api/tags' },
      { id: 'cloudflared-pwa', label: 'Cloudflare Tunnel', manager: 'systemd-user', unit: 'cloudflared.service' },
      { id: 'mlx-paused', label: 'MLX Standby', manager: 'launchd', unit: 'com.rig.mlx', intentionallyStopped: true }
    ]
  }, null, 2), { mode: 0o600 });

  const state = {
    ollamaActive: true,
    ollamaHealthy: false, // running in launchd, but loopback healthcheck fails -> offline!
    cfActive: false,
    cfShouldRecover: false // restart succeeds, but post-probe stays inactive -> failed!
  };
  const execCalls = [];

  const provider = new LocalServiceResilienceProvider({
    configPath: svcPath,
    platform: 'darwin',
    uid: 501,
    execFileFn: async (bin, argv, opts) => {
      assert.equal(opts.shell, false, 'Must ALWAYS run with shell: false');
      execCalls.push({ bin, argv });
      if (bin === 'launchctl' && argv[0] === 'print') {
        if (argv[1] === 'gui/501/homebrew.mxcl.ollama') {
          return { stdout: state.ollamaActive ? 'state = running\npid = 4242\n' : 'state = not running\n' };
        }
        return { stdout: 'state = not running\n' };
      }
      if (bin === 'launchctl' && argv[0] === 'kickstart') {
        if (argv[2] === 'gui/501/homebrew.mxcl.ollama') {
          state.ollamaActive = true;
          state.ollamaHealthy = true;
          return { stdout: '' };
        }
      }
      if (bin === 'systemctl' && argv[1] === 'is-active') {
        return { stdout: state.cfActive ? 'active\n' : 'inactive\n' };
      }
      if (bin === 'systemctl' && argv[1] === 'restart') {
        state.cfActive = state.cfShouldRecover;
        return { stdout: '' };
      }
      throw new Error(`Unexpected exec: ${bin} ${argv.join(' ')}`);
    },
    fetchImpl: async (url) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/tags');
      return { ok: state.ollamaHealthy, status: state.ollamaHealthy ? 200 : 503 };
    }
  });

  const actionAudit = new ActionAuditLog();
  const shiftHistory = new ShiftHistoryStore({ filePath: null });
  const resilience = new FleetResilienceService({
    stateDir: tmpDir,
    providers: [provider],
    actionAudit,
    shiftHistory
  });

  // 1. Probe detects ollama-s1 (unhealthy loopback) & cloudflared-pwa (inactive), while mlx-paused is intentionallyStopped
  const status = await resilience.getStatus({ refresh: true });
  const svcProv = status.providers.find(p => p.id === 'local-service');
  assert.ok(svcProv);
  assert.equal(svcProv.kind, 'service');
  assert.deepEqual(svcProv.report.offlineRigs, ['cloudflared-pwa', 'ollama-s1']);
  assert.equal(svcProv.report.summary.intentionallyStoppedRigs, 1);

  // 2. Intentionally stopped service is rejected for unit recovery
  await assert.rejects(
    () => resilience.gate.createPlan({ providerId: 'local-service', scope: 'rig', target: 'mlx-paused' }),
    (err) => err.message === 'intentionally_stopped'
  );

  // 3. Bulk fleet recovery previews exact allowlisted commands and skips intentionallyStopped mlx-paused
  const fleetPlanRes = await resilience.gate.createPlan({ providerId: 'local-service', scope: 'fleet' });
  assert.deepEqual(fleetPlanRes.plan.targetRigs, ['cloudflared-pwa', 'ollama-s1']);
  assert.deepEqual(fleetPlanRes.plan.skippedRigs, ['mlx-paused']);
  assert.ok(fleetPlanRes.plan.commandPreview.includes('launchctl kickstart -k gui/501/homebrew.mxcl.ollama'));
  assert.ok(fleetPlanRes.plan.commandPreview.includes('systemctl --user restart cloudflared.service'));
  assert.ok(!fleetPlanRes.plan.commandPreview.includes('com.rig.mlx'));

  // 4. Executing confirmed fleet plan returns honest `partial` receipt (ollama restored, cloudflared failed)
  const partialReceipt = await resilience.gate.executeRecovery({
    providerId: 'local-service',
    scope: 'fleet',
    confirmed: true,
    planHash: fleetPlanRes.planHash
  });
  assert.equal(partialReceipt.status, 'partial');
  assert.deepEqual(partialReceipt.rigs, [
    { target: 'cloudflared-pwa', status: 'failed' },
    { target: 'ollama-s1', status: 'restored' }
  ]);
  assert.ok(actionAudit.list(10).some(r => r.actionId === 'resilience_resurrect'));

  // 5. Retry single failed unit cloudflared-pwa once it comes up -> honest `restored` receipt
  state.cfShouldRecover = true;
  const unitPlanRes = await resilience.gate.createPlan({
    providerId: 'local-service',
    scope: 'rig',
    target: 'cloudflared-pwa'
  });
  assert.equal(unitPlanRes.plan.commandPreview, 'systemctl --user restart cloudflared.service');
  const unitReceipt = await resilience.gate.executeRecovery({
    providerId: 'local-service',
    scope: 'rig',
    target: 'cloudflared-pwa',
    confirmed: true,
    planHash: unitPlanRes.planHash
  });
  assert.equal(unitReceipt.status, 'restored');
  assert.deepEqual(unitReceipt.rigs, [{ target: 'cloudflared-pwa', status: 'restored' }]);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Slice 26: resilience-view hides unconfigured local-service in Probe and renders localized label when configured/offline', () => {
  for (const lang of ['en', 'ru']) {
    const td = (k, v) => tDeck(lang, k, v);
    const emptyProbeHtml = renderResilienceModalHtml({
      phase: 'probe',
      probeStatus: {
        providers: [
          { id: 'openrig', capabilities: { unitRecover: true, planPreview: true }, report: { tier: 'healthy', rigReports: [{ rigId: 'core', online: true }], offlineRigs: [] } },
          { id: 'local-service', capabilities: { unitRecover: true, fleetRecover: true, planPreview: true }, report: { tier: 'healthy', rigReports: [], offlineRigs: [] } }
        ]
      }
    }, { td, lang });
    assert.ok(!emptyProbeHtml.includes(tDeck(lang, 'resilience.providerLocalService')), 'Empty local-service must stay hidden in Probe');
    assert.ok(emptyProbeHtml.includes('services.json'), 'Live empty Probe shows opt-in services.json hint');

    const demoProbeHtml = renderResilienceModalHtml({
      phase: 'probe',
      probeStatus: {
        providers: [
          { id: 'local-service', capabilities: { unitRecover: true, fleetRecover: true, planPreview: true }, report: { tier: 'healthy', rigReports: [], offlineRigs: [] } }
        ]
      }
    }, { td, lang, demo: true });
    assert.ok(!demoProbeHtml.includes('services.json'), 'Demo mode hides services.json opt-in hint');

    const activeStatus = {
      providers: [
        {
          id: 'local-service',
          kind: 'service',
          capabilities: { unitRecover: true, fleetRecover: true, planPreview: true },
          commandPreview: 'launchctl kickstart -k gui/501/homebrew.mxcl.ollama',
          report: {
            tier: 'rig_down',
            offlineRigs: ['ollama-s1'],
            rigReports: [{ rigId: 'ollama-s1', online: false, recoverable: true, intentionallyStopped: false, commandPreview: 'launchctl kickstart -k gui/501/homebrew.mxcl.ollama' }]
          }
        }
      ],
      report: { tier: 'rig_down', offlineRigs: ['ollama-s1'], rigReports: [{ rigId: 'ollama-s1', online: false, recoverable: true }] }
    };

    const bannerHtml = renderCrashCartBannerHtml(activeStatus, { td, lang, collapsed: false });
    assert.ok(bannerHtml.includes(tDeck(lang, 'resilience.providerLocalService')));
    assert.match(bannerHtml, /data-provider-id="local-service" data-scope="rig" data-target="ollama-s1"/);

    const probeHtml = renderResilienceModalHtml({ phase: 'probe', probeStatus: activeStatus }, { td, lang });
    assert.ok(probeHtml.includes(tDeck(lang, 'resilience.providerLocalService')));
    assert.ok(probeHtml.includes('ollama-s1'));
  }
});
