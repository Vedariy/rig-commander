import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { enrichTerminalSeatContextFromTranscripts } from '../openrig/lib/universal-discovery.mjs';
import {
  signLicenseToken,
  verifyLicenseToken,
  loadLocalLicense
} from '../openrig/lib/license-verifier.mjs';
import {
  PLUGIN_API_VERSION,
  isSafeLocalPluginPath,
  resolveConfiguredPluginSpecs,
  sanitizePluginSlotPayload,
  createPluginHost
} from '../openrig/lib/plugin-host.mjs';
import { FleetResilienceService } from '../openrig/lib/resilience/index.mjs';
import { renderPluginSlotsHtml, renderResilienceModalHtml } from '../openrig/assets/ui/resilience-view.js';
import { renderFleetAdvisorModalView } from '../openrig/assets/ui/fleet-advisor-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';

test('Slice 31: enrichTerminalSeatContextFromTranscripts enriches unambiguous terminal seats and blocks collisions/incompatible harnesses', () => {
  const nowMs = 1_760_000_000_000;
  const transcripts = [
    {
      filePath: '/tmp/claude-a.jsonl',
      cwd: '/work/repo-a',
      runtime: 'claude-code',
      mtimeMs: nowMs - 60_000,
      usedTokens: 64_000,
      contextWindowSize: 200_000,
      usedPercentage: 32
    },
    {
      filePath: '/tmp/codex-shared.jsonl',
      cwd: '/work/shared',
      runtime: 'codex',
      mtimeMs: nowMs - 30_000,
      usedTokens: 120_000,
      contextWindowSize: 400_000,
      usedPercentage: 30
    },
    {
      filePath: '/tmp/claude-shared.jsonl',
      cwd: '/work/shared',
      runtime: 'claude-code',
      mtimeMs: nowMs - 45_000,
      usedTokens: 100_000,
      contextWindowSize: 200_000,
      usedPercentage: 50
    },
    {
      filePath: '/tmp/already-claimed.jsonl',
      cwd: '/work/claimed',
      runtime: 'claude-code',
      mtimeMs: nowMs - 20_000,
      usedTokens: 80_000,
      contextWindowSize: 200_000,
      usedPercentage: 40
    },
    {
      filePath: '/tmp/ambig.jsonl',
      cwd: '/work/ambig',
      runtime: 'claude-code',
      mtimeMs: nowMs - 10_000,
      usedTokens: 90_000,
      contextWindowSize: 200_000,
      usedPercentage: 45
    }
  ];

  const nodes = [
    // 1. Unambiguous terminal seat -> enriched!
    { canonicalSessionName: 'dev-a@rig', runtime: 'terminal', cwd: '/work/repo-a/', contextUsage: { status: 'unknown' } },
    // 2. Gemini/Argon terminal seat in same repo -> MUST NOT attach Claude JSONL!
    { canonicalSessionName: 'dev-argon@rig', runtime: 'terminal', cwd: '/work/repo-a', detectedModel: 'gemini-4-argon', contextUsage: { status: 'unknown' } },
    // 3 & 4. Shared cwd, disambiguated by detectedHarness (claude vs codex) -> BOTH enriched cleanly!
    { canonicalSessionName: 'dev-sh-c@rig', runtime: 'terminal', cwd: '/work/shared', detectedHarness: 'claude', contextUsage: {} },
    { canonicalSessionName: 'dev-sh-x@rig', runtime: 'terminal', cwd: '/work/shared', detectedHarness: 'codex', contextUsage: {} },
    // 5 & 6. Claimed transcript by native seat -> terminal seat in same cwd MUST NOT steal it!
    { canonicalSessionName: 'native@rig', runtime: 'claude-code', cwd: '/work/claimed', contextUsage: { usedPercentage: 70, transcriptPath: '/tmp/already-claimed.jsonl' } },
    { canonicalSessionName: 'term-claimed@rig', runtime: 'terminal', cwd: '/work/claimed', contextUsage: {} },
    // 7 & 8. Two ambiguous unknown-harness terminal seats in same cwd -> BOTH stay unknown!
    { canonicalSessionName: 'ambig-1@rig', runtime: 'terminal', cwd: '/work/ambig', contextUsage: {} },
    { canonicalSessionName: 'ambig-2@rig', runtime: 'terminal', cwd: '/work/ambig', contextUsage: {} }
  ];

  const enriched = enrichTerminalSeatContextFromTranscripts(nodes, transcripts, { nowMs });
  const byId = new Map(enriched.map(n => [n.canonicalSessionName, n]));

  assert.equal(byId.get('dev-a@rig').contextUsage.usedPercentage, 32);
  assert.equal(byId.get('dev-a@rig').contextUsage.source, 'cwd_jsonl_fallback');
  assert.equal(byId.get('dev-a@rig').contextUsage.transcriptPath, '/tmp/claude-a.jsonl');

  assert.equal(byId.get('dev-argon@rig').contextUsage.usedPercentage, undefined, 'Gemini/Argon seat must never borrow Claude JSONL');

  assert.equal(byId.get('dev-sh-c@rig').contextUsage.usedPercentage, 50);
  assert.equal(byId.get('dev-sh-c@rig').contextUsage.transcriptPath, '/tmp/claude-shared.jsonl');
  assert.equal(byId.get('dev-sh-x@rig').contextUsage.usedPercentage, 30);
  assert.equal(byId.get('dev-sh-x@rig').contextUsage.transcriptPath, '/tmp/codex-shared.jsonl');

  assert.equal(byId.get('native@rig').contextUsage.usedPercentage, 70);
  assert.equal(byId.get('term-claimed@rig').contextUsage.usedPercentage, undefined, 'Must never steal claimed transcript');

  assert.equal(byId.get('ambig-1@rig').contextUsage.usedPercentage, undefined, 'Ambiguous seats must remain unknown');
  assert.equal(byId.get('ambig-2@rig').contextUsage.usedPercentage, undefined, 'Ambiguous seats must remain unknown');
});

test('Plugin API v1: offline Ed25519 license verification validates authentic tokens and rejects tampering/expiry', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const { publicKey: otherPub } = crypto.generateKeyPairSync('ed25519');
  const otherPubPem = otherPub.export({ type: 'spki', format: 'pem' }).toString();

  const nowMs = 1_760_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const token = signLicenseToken({
    tier: 'pro',
    sub: 'ops@example.com',
    features: ['vault.webdav', 'vault.ssh', 'resilience.remote-host'],
    iat: nowSec - 60,
    exp: nowSec + 3600,
    maxHosts: 5
  }, privPem);

  const ok = verifyLicenseToken(token, { publicKeyPem: pubPem, nowMs });
  assert.equal(ok.valid, true);
  assert.equal(ok.tier, 'pro');
  assert.deepEqual(ok.features, ['vault.webdav', 'vault.ssh', 'resilience.remote-host']);
  assert.equal(ok.maxHosts, 5);

  // Wrong public key
  assert.equal(verifyLicenseToken(token, { publicKeyPem: otherPubPem, nowMs }).reason, 'invalid_signature');

  // Tampered payload
  const parts = token.split('.');
  const fakePayload = Buffer.from(JSON.stringify({ v: 1, tier: 'enterprise', sub: 'hacker', features: ['all'], iat: nowSec })).toString('base64url');
  assert.equal(verifyLicenseToken(`${parts[0]}.${fakePayload}.${parts[2]}`, { publicKeyPem: pubPem, nowMs }).reason, 'invalid_signature');

  // Expired token
  const expired = verifyLicenseToken(token, { publicKeyPem: pubPem, nowMs: (nowSec + 7200) * 1000 });
  assert.equal(expired.valid, false);
  assert.equal(expired.expired, true);
  assert.equal(expired.tier, 'community');

  // Disk load: absent vs present
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-lic-test-'));
  const absent = loadLocalLicense({ stateDir: tmpDir, publicKeyPem: pubPem, nowMs });
  assert.equal(absent.present, false);
  assert.equal(absent.tier, 'community');

  fs.writeFileSync(path.join(tmpDir, 'license.key'), token + '\n', { mode: 0o600 });
  const loaded = loadLocalLicense({ stateDir: tmpDir, publicKeyPem: pubPem, nowMs });
  assert.equal(loaded.valid, true);
  assert.equal(loaded.tier, 'pro');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Plugin API v1: createPluginHost enforces path safety, hexagonal port registration, namespaced routes, and fault isolation', async () => {
  // Path validation rejects traversal, remote URLs, relative paths, non-JS extensions
  assert.equal(isSafeLocalPluginPath('/opt/rig-plugins/pro/index.mjs'), true);
  assert.equal(isSafeLocalPluginPath('./relative.mjs'), false);
  assert.equal(isSafeLocalPluginPath('/opt/../etc/evil.mjs'), false);
  assert.equal(isSafeLocalPluginPath('https://evil.example/plugin.mjs'), false);
  assert.equal(isSafeLocalPluginPath('data:text/javascript,export default {}'), false);
  assert.equal(isSafeLocalPluginPath('/opt/plugin/config.json'), false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-plugin-test-'));
  const pluginFile = path.join(tmpDir, 'demo-pro-plugin.mjs');
  fs.writeFileSync(pluginFile, `
export default {
  id: 'demo-pro',
  name: 'Demo Pro Extension',
  version: '1.0.0',
  apiVersion: 1,
  async register(ctx) {
    ctx.resilience.registerProvider({
      id: 'remote-demo',
      kind: 'remote',
      capabilities: { daemonProbe: true, checkpoints: false, fleetRecover: false, unitRecover: true, planPreview: true, receiptPolling: false },
      probe: async () => ({ daemonUp: true, liveRigs: [], liveNodes: [] }),
      listCheckpoints: async () => [],
      createCheckpoint: async () => ({ created: false }),
      planRecover: async () => ({ commandPreview: 'ssh host rig start' }),
      executeRecover: async () => ({ status: 'restored', rigs: [] }),
      getReceipt: async () => ({ status: 'unknown', rigs: [] })
    });
    ctx.resilience.setVaultAdapter({
      id: 'webdav-demo',
      capabilities: { read: true, write: true, list: true, encrypted: true },
      read: async () => null,
      write: async () => {},
      list: async () => [],
      health: async () => ({ healthy: true, cipher: 'aes-256-gcm' })
    });
    ctx.routes.get('/status', async () => ({ ok: true, tier: ctx.license.tier }));
    ctx.ui.registerSlot({ slot: 'resilience-panel', id: 'remote-hosts', title: 'Remote Hosts', titleRu: 'Удалённые хосты', apiPath: '/status' });
    ctx.events.publishShiftEvent({ severity: 'info', title: 'Pro plugin initialized', detail: 'Remote host bridge ready' });
  }
};
`, 'utf8');

  const routes = new Map();
  const routeRegistry = {
    get(p, h) { routes.set(`GET ${p}`, h); },
    post(p, h) { routes.set(`POST ${p}`, h); }
  };
  const shiftEvents = [];
  const sseEvents = [];
  const resilience = new FleetResilienceService({ stateDir: tmpDir, providers: [] });

  // 0 plugins configured -> 0 imports
  let importCount = 0;
  const emptyHost = createPluginHost({
    stateDir: tmpDir,
    pluginsConfigPath: path.join(tmpDir, 'missing.json'),
    importModule: async (s) => { importCount += 1; return import(s); }
  });
  const emptySt = await emptyHost.loadConfiguredPlugins();
  assert.equal(importCount, 0);
  assert.equal(emptySt.plugins.length, 0);
  assert.equal(emptySt.apiVersion, PLUGIN_API_VERSION);

  // Configured valid plugin + invalid path rejected safely
  fs.writeFileSync(path.join(tmpDir, 'plugins.json'), JSON.stringify({
    plugins: [pluginFile, 'https://evil.example/x.mjs']
  }), { mode: 0o600 });

  const resolved = resolveConfiguredPluginSpecs({ configPath: path.join(tmpDir, 'plugins.json') });
  assert.equal(resolved.paths.length, 1);
  assert.equal(resolved.configWarning, 'rejected_invalid_plugins:1');

  const host = createPluginHost({
    stateDir: tmpDir,
    readOnly: true,
    resilience,
    routeRegistry,
    shiftHistory: { recordGuardrailEvent(ev) { shiftEvents.push(ev); } },
    sseHub: { publishShiftEvent(ev) { sseEvents.push(ev); } }
  });
  const st = await host.loadConfiguredPlugins();

  assert.equal(st.plugins.length, 1);
  assert.equal(st.plugins[0].id, 'demo-pro');
  assert.equal(st.readOnly, true);
  assert.ok(resilience.registry.get('remote-demo'), 'Provider registered via Port 1');
  assert.equal(resilience.store.vault.id, 'webdav-demo', 'Vault adapter swapped via Port 2');
  assert.ok(routes.has('GET /api/plugins/demo-pro/status'), 'Plugin route strictly namespaced');
  assert.equal(st.uiSlots.length, 1);
  assert.equal(st.uiSlots[0].apiPath, '/api/plugins/demo-pro/status');
  assert.equal(shiftEvents.length, 1);
  assert.equal(sseEvents.length, 1);

  // Fault isolation: incompatible API version & throwing plugin never crash host
  const badVer = await host.registerPluginObject({ id: 'bad-ver', apiVersion: 99, register() {} });
  assert.equal(badVer.ok, false);
  const badCrash = await host.registerPluginObject({ id: 'crasher', apiVersion: 1, register() { throw new Error('boom'); } });
  assert.equal(badCrash.ok, false);
  assert.equal(host.getStatus().plugins.length, 1);
  assert.equal(host.getStatus().errors.length, 2);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Plugin API v1: declarative uiSlots getStatusAsync + XSS-safe renderPluginSlotsHtml in Probe & Fleet Health', async () => {
  const clean = sanitizePluginSlotPayload({
    badge: 'PRO ACTIVE',
    tone: 'ok',
    summary: 'Connected to 2 remote hosts',
    items: [
      { label: 'vps-eu-1', value: 'online · 3 rigs', status: 'ok' },
      { label: 'bad-status', value: 'x', status: 'injected' }
    ],
    footnote: 'E2EE AES-256-GCM via WebDAV'
  });
  assert.equal(clean.tone, 'ok');
  assert.equal(clean.items[1].status, 'idle');

  const host = createPluginHost({ pluginsConfigPath: null, licensePath: null });
  await host.registerPluginObject({
    id: 'rig-commander-pro',
    version: '1.0.0',
    apiVersion: 1,
    register(ctx) {
      ctx.ui.registerSlot({
        slot: 'resilience-panel',
        id: 'pro-remote',
        title: 'Pro Remote Vault',
        titleRu: 'Pro: Удалённое хранилище',
        getData: async () => ({
          badge: 'E2EE',
          tone: 'ok',
          summary: 'Synced 2 hosts',
          items: [{ label: 'gpu-box', value: 'online', status: 'ok' }],
          footnote: 'WebDAV + SSH'
        })
      });
      ctx.ui.registerSlot({
        slot: 'fleet-health-card',
        id: 'pro-health',
        title: 'Pro Sync Health',
        titleRu: 'Pro: Статус синхронизации',
        getData: async () => ({
          badge: 'SYNCED',
          tone: 'ok',
          summary: 'All remote partitions verified',
          items: [{ label: 'mac-mini', value: 'L#42', status: 'ok' }]
        })
      });
      ctx.ui.registerSlot({
        slot: 'fleet-health-card',
        id: 'pro-throws',
        title: 'Failing Slot',
        getData: async () => { throw new Error('transient'); }
      });
    }
  });

  const st = await host.getStatusAsync();
  assert.equal(st.uiSlots.length, 3);
  assert.equal(st.slotData['rig-commander-pro:pro-remote'].badge, 'E2EE');
  assert.equal(st.slotData['rig-commander-pro:pro-health'].badge, 'SYNCED');
  assert.equal(st.slotData['rig-commander-pro:pro-throws'], undefined, 'Throwing slot resolver is isolated cleanly');

  // Empty -> returns '' (0 bytes clutter)
  assert.equal(renderPluginSlotsHtml([], {}, { slotName: 'resilience-panel', lang: 'en' }), '');
  assert.equal(renderPluginSlotsHtml(st.uiSlots, st.slotData, { slotName: 'settings-panel', lang: 'en' }), '');

  // Probe modal renders resilience-panel slot in EN & RU
  for (const lang of ['en', 'ru']) {
    const probeHtml = renderResilienceModalHtml({
      phase: 'probe',
      probeStatus: {
        providers: [],
        plugins: st
      }
    }, { td: (k, v) => tDeck(lang, k, v), lang });
    assert.ok(probeHtml.includes(lang === 'ru' ? 'Pro: Удалённое хранилище' : 'Pro Remote Vault'));
    assert.ok(probeHtml.includes('gpu-box'));
    assert.ok(!probeHtml.includes('Pro Sync Health'), 'Must only render slots matching resilience-panel');
  }

  // Fleet Health renders fleet-health-card slot
  const advisorView = renderFleetAdvisorModalView({
    lang: 'ru',
    td: (k, v) => tDeck('ru', k, v),
    activeFleetView: 'health',
    livePluginsStatus: st
  });
  assert.ok(advisorView.html.includes('Pro: Статус синхронизации'));
  assert.ok(advisorView.html.includes('mac-mini'));

  // XSS escaping invariant: untrusted strings stay plain text
  const xss = '<img src=x onerror=alert(1)>';
  const xssHtml = renderPluginSlotsHtml(
    [{ pluginId: 'demo', slot: 'resilience-panel', id: 's1', title: xss }],
    { 'demo:s1': { badge: xss, tone: 'warn', summary: xss, items: [{ label: xss, value: xss, status: 'warn' }], footnote: xss } },
    { slotName: 'resilience-panel', lang: 'en' }
  );
  assert.ok(!xssHtml.includes('<img'), 'Raw HTML from plugins must NEVER render unescaped');
  assert.ok(xssHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));
});
