import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTEXT_WARN_PCT,
  CONTEXT_CRIT_PCT,
  buildSeatRelaunchCommand,
  isPiHarness,
  isDevinHarness,
  buildNudgeQueueAction,
  buildAdjustPromptScopeAction,
  getSeatContextualActions,
  getManualHarnessActions,
  resolveActionFromFinding
} from '../openrig/assets/ontology/index.js';

test('healthy idle seat with cold context exposes zero contextual write-back buttons', () => {
  const actions = getSeatContextualActions(
    { id: 'dev-coder@rig', harness: 'codex', state: 'idle', ctxPct: 22 },
    'nothing to commit, working tree clean'
  );
  assert.deepEqual(actions, []);
});

test('working seat exposes only interrupt_execution when context is cool', () => {
  const actions = getSeatContextualActions({
    id: 'dev-coder4@rig',
    harness: 'codex',
    state: 'working',
    ctxPct: 40
  });
  assert.deepEqual(actions.map(a => a.id), ['interrupt_execution']);
  assert.equal(actions[0].transport, 'tmux_key');
  assert.equal(actions[0].payload, 'C-c');
});

test('urgent seat without parsed menu exposes proceed, yes, cancel and interrupt', () => {
  const actions = getSeatContextualActions({
    id: 'dev-owner@rig',
    harness: 'codex',
    state: 'urgent',
    ctxPct: 30
  }, 'Waiting for confirmation...');
  assert.deepEqual(
    actions.map(a => a.id),
    ['proceed_prompt', 'confirm_yes', 'cancel_prompt', 'interrupt_execution']
  );
});

test('urgent seat with parsed Codex menu omits duplicate proceed/yes and keeps cancel + interrupt', () => {
  const codexMenu = [
    'Would you like to run the following command?',
    '› 1. Yes, proceed (y)',
    '  2. Yes, and don\'t ask again (p)',
    '  3. No, and tell Codex what to do differently (esc)'
  ].join('\n');
  const actions = getSeatContextualActions({
    id: 'dev-senior@rig',
    harness: 'codex',
    state: 'urgent',
    ctxPct: 35
  }, codexMenu);
  assert.deepEqual(actions.map(a => a.id), ['cancel_prompt', 'interrupt_execution']);
});

test('hot context >= 65% exposes compact_context on Codex/Claude and copy_restart_seat on Pi', () => {
  const warmCodex = getSeatContextualActions({
    id: 'dev-owner@rig',
    harness: 'codex',
    state: 'idle',
    ctxPct: CONTEXT_WARN_PCT
  });
  assert.deepEqual(warmCodex.map(a => a.id), ['compact_context']);
  assert.equal(warmCodex[0].tone, 'warn');

  const critCodex = getSeatContextualActions({
    id: 'dev-owner@rig',
    harness: 'codex',
    state: 'idle',
    ctxPct: CONTEXT_CRIT_PCT + 3
  });
  assert.equal(critCodex[0].id, 'compact_context');
  assert.equal(critCodex[0].tone, 'critical');

  const critPi = getSeatContextualActions({
    id: 'dev-coder3@rig',
    harness: 'pi',
    state: 'idle',
    ctxPct: 80
  });
  assert.equal(isPiHarness({ id: 'dev-coder3@rig', harness: 'pi' }), true);
  assert.equal(isPiHarness({ id: 'dev-coder3@rig-commander', harness: 'codex', model: 'gpt-6.2-astra' }), false);
  const hotCodexCoder3 = getSeatContextualActions({
    id: 'dev-coder3@rig-commander',
    harness: 'codex',
    model: 'gpt-6.2-astra',
    state: 'idle',
    ctxPct: 80
  });
  assert.deepEqual(hotCodexCoder3.map(a => a.id), ['compact_context']);
  assert.equal(hotCodexCoder3[0].payload, '/compact');
  assert.deepEqual(critPi.map(a => a.id), ['copy_restart_seat']);
  assert.equal(critPi[0].transport, 'clipboard');
  assert.equal(critPi[0].payload, 'rig seat launch dev-coder3@rig --fresh --stop --reason "context rotation"');
  assert.equal(buildSeatRelaunchCommand('dev-coder3@rig', 'context rotation'), critPi[0].payload);
});

test('parked seat exposes wake_parked_seat', () => {
  const actions = getSeatContextualActions({
    id: 'dev-owner@rig',
    harness: 'codex',
    state: 'waiting',
    ctxPct: 45,
    parkedData: { parked: true }
  });
  assert.deepEqual(actions.map(a => a.id), ['wake_parked_seat']);
  assert.equal(actions[0].payload, 'Enter');
});

test('getManualHarnessActions respects harness capabilities (Pi has no /compact)', () => {
  const piManual = getManualHarnessActions({ id: 'dev-coder3@rig', harness: 'pi' });
  assert.equal(piManual.some(a => a.payload === '/compact'), false);

  const claudeManual = getManualHarnessActions({ id: 'dev-coder@rig', harness: 'claude-code' });
  assert.deepEqual(claudeManual.map(a => a.payload), ['/compact', '/clear', '/cost', 'Enter']);
});

test('resolveActionFromFinding maps compact_seat safely and protects Pi harness', () => {
  const codexAct = resolveActionFromFinding(
    { kind: 'compact_seat', seatTarget: 'dev-owner@rig', label: '⚡ Сжать' },
    { id: 'dev-owner@rig', harness: 'codex' }
  );
  assert.equal(codexAct.id, 'compact_context');
  assert.equal(codexAct.transport, 'tmux_raw');
  assert.equal(codexAct.payload, '/compact');

  const piAct = resolveActionFromFinding(
    { kind: 'compact_seat', seatTarget: 'dev-coder3@rig', label: '⚡ Сжать' },
    { id: 'dev-coder3@rig', harness: 'pi' }
  );
  assert.equal(piAct.id, 'copy_restart_seat');
  assert.equal(piAct.transport, 'clipboard');
  assert.equal(piAct.payload, 'rig seat launch dev-coder3@rig --fresh --stop --reason "context rotation"');

  const fallbackAct = resolveActionFromFinding(
    { kind: 'reroute_task', commandPreview: 'rig queue handoff ...', label: 'Направить' },
    null
  );
  assert.equal(fallbackAct.id, 'copy_command');
  assert.equal(fallbackAct.payload, 'rig queue handoff ...');
});

test('resolveActionFromFinding maps open_modal, wake_seat and select_seat to live UX transports', () => {
  const modalAct = resolveActionFromFinding(
    { kind: 'open_modal', seatTarget: 'dev-check@rig', label: '📺 Открыть экран QA' },
    null
  );
  assert.equal(modalAct.id, 'open_live_terminal');
  assert.equal(modalAct.transport, 'modal_terminal');
  assert.equal(modalAct.seatId, 'dev-check@rig');

  const wakeAct = resolveActionFromFinding(
    { kind: 'wake_seat', seatTarget: 'dev-coder3@rig', label: '⚡ Разбудить' },
    null
  );
  assert.equal(wakeAct.id, 'wake_parked_seat');
  assert.equal(wakeAct.transport, 'tmux_key');
  assert.equal(wakeAct.payload, 'Enter');

  const selectAct = resolveActionFromFinding(
    { kind: 'select_seat', seatTarget: 'dev-coder3@rig', label: '🔍 Осмотреть' },
    null
  );
  assert.equal(selectAct.id, 'focus_seat');
  assert.equal(selectAct.transport, 'select_seat');

  const ganttAct = resolveActionFromFinding(
    { kind: 'open_gantt_slice', params: { slice: 'auth-flow' }, label: '📊 Разобрать на Ганте' },
    null
  );
  assert.equal(ganttAct.id, 'open_gantt_slice');
  assert.equal(ganttAct.transport, 'gantt_slice');
  assert.equal(ganttAct.payload, 'auth-flow');
});

test('parked seat whose agent exited to bare shell offers rig seat launch --fresh --stop instead of wake Enter', () => {
  const shellSeat = {
    id: 'dev-operator@rig',
    harness: 'terminal',
    state: 'waiting',
    parkedData: { parked: true },
    shellExited: true
  };
  const actions = getSeatContextualActions(shellSeat);
  assert.deepEqual(actions.map(a => a.id), ['copy_restart_shell']);
  assert.equal(actions[0].transport, 'resilience_modal');
  assert.equal(actions[0].payload, 'rig seat launch dev-operator@rig --fresh --stop --reason "shell exited"');

  const resolved = resolveActionFromFinding(
    { kind: 'wake_seat', seatTarget: 'dev-operator@rig', label: '⚡ Разбудить' },
    shellSeat
  );
  assert.equal(resolved.id, 'copy_restart_shell');
  assert.equal(resolved.transport, 'resilience_modal');
  assert.equal(resolved.payload, 'rig seat launch dev-operator@rig --fresh --stop --reason "shell exited"');
});

test('buildNudgeQueueAction and resolveActionFromFinding(nudge_queue) enforce canonical prompt and shellExited guard', () => {
  const ruAct = buildNudgeQueueAction('dev-owner@rig', 'ru');
  assert.equal(ruAct.id, 'nudge_queue');
  assert.equal(ruAct.transport, 'tmux_raw');
  assert.match(ruAct.payload, /rig queue list --owned/);

  const enAct = resolveActionFromFinding(
    { kind: 'nudge_queue', seatTarget: 'dev-owner@rig', lang: 'en', label: '📨 Process queue' },
    { id: 'dev-owner@rig', harness: 'codex', shellExited: false }
  );
  assert.equal(enAct.id, 'nudge_queue');
  assert.equal(enAct.transport, 'tmux_raw');
  assert.match(enAct.payload, /Check your open queue/);

  const guarded = resolveActionFromFinding(
    { kind: 'nudge_queue', seatTarget: 'dev-operator@rig', lang: 'ru' },
    { id: 'dev-operator@rig', harness: 'terminal', shellExited: true }
  );
  assert.equal(guarded.id, 'copy_restart_shell');
  assert.equal(guarded.transport, 'resilience_modal');
  assert.equal(guarded.payload, 'rig seat launch dev-operator@rig --fresh --stop --reason "shell exited"');
});

test('parked urgent (NEEDS INPUT) seat never exposes blind wake_parked_seat Enter', () => {
  const urgentParkedSeat = {
    id: 'dev-senior-architect@rig',
    harness: 'codex',
    state: 'urgent',
    ctxPct: 65,
    parkedData: { parked: true }
  };
  const actions = getSeatContextualActions(urgentParkedSeat, 'Waiting for confirmation...');
  assert.equal(actions.some(a => a.id === 'wake_parked_seat'), false);
  assert.equal(actions.some(a => a.id === 'cancel_prompt'), true);

  const resolvedWake = resolveActionFromFinding(
    { kind: 'wake_seat', seatTarget: 'dev-senior-architect@rig' },
    urgentParkedSeat
  );
  assert.equal(resolvedWake.id, 'open_live_terminal');
  assert.equal(resolvedWake.transport, 'modal_terminal');
});

test('Ontology v2.3 guards disconnected and read-only Swarm seats from write-back and supports Devin CLI actions', () => {
  const disconnectedSeat = {
    id: 'dev-coder@rig',
    harness: 'codex',
    state: 'urgent',
    operationalState: 'disconnected',
    hasLivePane: false,
    ctxPct: 85
  };
  assert.deepEqual(getSeatContextualActions(disconnectedSeat), []);
  assert.deepEqual(getManualHarnessActions(disconnectedSeat), []);

  const swarmSeat = {
    id: 'worker-1@swarm',
    harness: 'codex',
    state: 'working',
    ctxPct: 82,
    capabilities: { canSendKeys: false, readOnlyBoard: true }
  };
  assert.deepEqual(getSeatContextualActions(swarmSeat), []);
  assert.deepEqual(getManualHarnessActions(swarmSeat), []);

  const devinSeat = { id: 'dev-check-devin@rig', harness: 'devin-swe2', model: 'swe-2-high', state: 'idle', ctxPct: 58 };
  assert.equal(isDevinHarness(devinSeat), true);
  assert.deepEqual(getManualHarnessActions(devinSeat).map(a => a.payload), ['/compact', 'Enter']);

  const prevScope = buildAdjustPromptScopeAction('dev-check-devin@rig', 'prev', 'en');
  const nextScope = buildAdjustPromptScopeAction('dev-check-devin@rig', 'next', 'ru');
  assert.equal(prevScope.id, 'adjust_prompt_scope');
  assert.equal(prevScope.payload, 'Left');
  assert.equal(nextScope.payload, 'Right');
  assert.equal(nextScope.label, 'Шире →');
});
