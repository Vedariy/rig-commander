import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assertValidProcessProvider, ProcessProviderRegistry } from '../openrig/lib/resilience/provider-interface.mjs';
import { OpenRigResilienceProvider } from '../openrig/lib/resilience/openrig-provider.mjs';
import { UniversalTmuxResilienceProvider } from '../openrig/lib/resilience/universal-tmux-provider.mjs';
import { FleetResilienceService } from '../openrig/lib/resilience/index.mjs';

test('UniversalTmuxResilienceProvider satisfies ProcessRecoveryProvider contract and coexists with OpenRig', () => {
  const tmuxProv = new UniversalTmuxResilienceProvider({ tmuxSocket: 'agents' });
  assertValidProcessProvider(tmuxProv);
  assert.equal(tmuxProv.id, 'universal-tmux');
  assert.equal(tmuxProv.capabilities.daemonProbe, true);
  assert.equal(tmuxProv.capabilities.unitRecover, true);
  assert.equal(tmuxProv.capabilities.fleetRecover, true);
  assert.equal(tmuxProv.capabilities.planPreview, true);
  assert.equal(tmuxProv.capabilities.checkpoints, false);

  const reg = new ProcessProviderRegistry([
    new OpenRigResilienceProvider(),
    tmuxProv
  ]);
  assert.equal(reg.resolveDefault().id, 'openrig', 'default provider stays openrig for backward compatibility');
  assert.deepEqual(reg.list().map(p => p.id), ['openrig', 'universal-tmux']);
});

test('UniversalTmuxResilienceProvider detects shell-exited standalone panes and disappeared sessions while skipping rig-* sessions', async () => {
  let paneLines = [
    'rig-core-dev-coder\t0\t0\t%1\tclaude\t/work/core\tClaude\t1',
    'solo-gemini\t0\t0\t%10\tgemini\t/work/app\tGemini\t1',
    'solo-codex\t0\t0\t%11\tcodex\t/work/api\tCodex\t0'
  ].join('\n');

  const execCalls = [];
  const prov = new UniversalTmuxResilienceProvider({
    tmuxSocket: 'agents',
    execFileFn: async (bin, argv) => {
      execCalls.push({ bin, argv });
      if (argv.includes('list-panes')) return { stdout: paneLines, stderr: '' };
      return { stdout: '', stderr: '' };
    }
  });

  // 1. Initial probe discovers standalone gemini + codex, excludes rig-core-dev-coder
  const p1 = await prov.probe();
  assert.equal(p1.daemonUp, true);
  assert.equal(p1.liveNodes.length, 2);
  assert.ok(p1.liveNodes.every(n => !n.canonicalSessionName.includes('rig-core')));
  assert.ok(execCalls[0].argv[0] === '-L' && execCalls[0].argv[1] === 'agents', 'respects --tmux-socket');

  // 2. solo-gemini exits to bare zsh; solo-codex session disappears completely
  paneLines = [
    'rig-core-dev-coder\t0\t0\t%1\tclaude\t/work/core\tClaude\t1',
    'solo-gemini\t0\t0\t%10\tzsh\t/work/app\tzsh\t1'
  ].join('\n');

  const p2 = await prov.probe();
  assert.equal(p2.daemonUp, true);
  const geminiNode = p2.liveNodes.find(n => n.canonicalSessionName === 'solo-gemini@app');
  assert.equal(geminiNode.shellExited, true);
  assert.equal(p2.liveRigs.find(r => r.rigId === 'api').running, false);

  // 3. Plan & execute seat relaunch (send-keys with C-u line clear) for shell-exited solo-gemini
  const seatPlan = await prov.planRecover({ scope: 'seat', target: 'solo-gemini@app' });
  assert.equal(seatPlan.commandPreview, 'tmux -L agents send-keys -t %10 C-u gemini Enter');
  const seatRec = await prov.executeRecover({ scope: 'seat', target: 'solo-gemini@app' });
  assert.equal(seatRec.status, 'restored');
  assert.equal(seatRec.seats[0].target, 'solo-gemini@app');

  // 4. Plan & execute rig recovery (new-session) for disappeared solo-codex
  const rigPlan = await prov.planRecover({ scope: 'rig', target: 'api' });
  assert.equal(rigPlan.commandPreview, 'tmux -L agents new-session -d -s solo-codex -c /work/api codex');
  const rigRec = await prov.executeRecover({ scope: 'rig', target: 'api' });
  assert.equal(rigRec.status, 'restored');
  assert.equal(rigRec.rigs[0].target, 'api');
});

test('FleetResilienceService runs 2-step SHA-256 planHash confirmation for universal-tmux and records ActionAuditLog', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-utmux-res-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const dispatched = [];
  const tmuxProv = new UniversalTmuxResilienceProvider({
    knownSessions: [
      { seatId: 'solo-claude@web', rigId: 'web', sessionName: 'solo-claude', target: '%7', runtime: 'claude-code', cwd: '/work/web' }
    ],
    execFileFn: async (_bin, argv) => {
      dispatched.push(argv);
      if (argv.includes('list-panes')) {
        return { stdout: 'solo-claude\t0\t0\t%7\tzsh\t/work/web\tzsh\t1\n', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    }
  });

  const svc = new FleetResilienceService({
    stateDir: dir,
    providers: [tmuxProv]
  });

  const status = await svc.getStatus({ refresh: true });
  assert.equal(status.providers.length, 1);
  assert.equal(status.providers[0].id, 'universal-tmux');
  assert.equal(status.providers[0].report.tier, 'seat_exited');

  const { plan, planHash } = await svc.gate.createPlan({ providerId: 'universal-tmux', scope: 'seat', target: 'solo-claude@web' });
  assert.ok(/^[a-f0-9]{64}$/.test(planHash));
  assert.ok(plan.commandPreview.includes('send-keys -t %7 C-u claude Enter'));

  const receipt = await svc.gate.executeRecovery({
    providerId: 'universal-tmux',
    scope: 'seat',
    target: 'solo-claude@web',
    planHash,
    confirmed: true
  });
  assert.equal(receipt.status, 'restored');
  assert.ok(dispatched.some(a => a.includes('send-keys') && a.includes('claude')));
});

test('UniversalTmuxResilienceProvider rejects non-allowlisted commands and unsafe session names', async () => {
  const prov = new UniversalTmuxResilienceProvider({
    knownSessions: [
      { seatId: 'evil@app', rigId: 'app', sessionName: 'evil;rm -rf /', target: '%1', runtime: 'claude-code', cwd: '/work/app' },
      { seatId: 'badrt@app', rigId: 'app', sessionName: 'good', target: '%2', runtime: 'rm -rf /', cwd: '/work/app' }
    ]
  });
  assert.equal(prov.knownSessions.size, 0, 'unsafe session names and non-allowlisted runtimes are never stored');
  await assert.rejects(() => prov.planRecover({ scope: 'seat', target: 'evil@app' }), /seat_unavailable/);
});
