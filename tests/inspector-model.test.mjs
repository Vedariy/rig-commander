import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  shortSeat,
  rigFromSeat,
  toMs
} from '../openrig/assets/domain/format.js';
import {
  fnv1aHash,
  extractSeatRig,
  detectWatchdogStaleSample,
  splitSeatAndFleetFindings,
  computeBlastRadius,
  classifyInspectorLifecycleState,
  buildSeatTruthEvidence,
  buildExecutiveVerdict,
  evaluateHitlSnapshotGuard,
  scopeQueueEnvelopes,
  classifyQaScorecards,
  buildInspectorCatchUpEvents,
  sortGitWorktreeFiles
} from '../openrig/assets/domain/inspector-model.js';

test('format.js: escapeHtml, shortSeat, rigFromSeat and toMs handle edge cases safely', () => {
  assert.equal(escapeHtml(`<img src="x" onerror='alert(1)'> & ok`), '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; ok');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(42), '42');

  assert.equal(shortSeat('dev-coder@core-platform'), 'dev-coder');
  assert.equal(shortSeat('  standalone-seat  '), 'standalone-seat');
  assert.equal(shortSeat(''), '');

  assert.equal(rigFromSeat('dev-coder@core-platform'), 'core-platform');
  assert.equal(rigFromSeat('standalone-seat'), '');

  assert.equal(toMs(1700000000000), 1700000000000);
  assert.equal(toMs('2026-12-01T12:00:00.000Z'), Date.parse('2026-12-01T12:00:00.000Z'));
  assert.equal(toMs('not-a-date'), 0);
  assert.equal(toMs(null), 0);
});

test('inspector-model: fnv1aHash, extractSeatRig, detectWatchdogStaleSample and splitSeatAndFleetFindings', () => {
  assert.equal(fnv1aHash('hello'), fnv1aHash('hello'));
  assert.notEqual(fnv1aHash('hello'), fnv1aHash('hello!'));
  assert.equal(fnv1aHash('').length, 8);

  assert.equal(extractSeatRig('dev-check@streamdonation-pwa'), 'streamdonation-pwa');
  assert.equal(extractSeatRig('no-rig'), '');

  assert.equal(detectWatchdogStaleSample('Warning: last sample is 10 or more minutes old'), true);
  assert.equal(detectWatchdogStaleSample('Последний замер контекста устарел'), true);
  assert.equal(detectWatchdogStaleSample('Tests passed 12/12'), false);

  const { seatFindings, fleetFindings } = splitSeatAndFleetFindings([
    { code: 'CTX_HOT', severity: 'p1_high', actionPlan: { seatTarget: 'dev-coder@core' } },
    { code: 'QUEUE_ZOMBIE_STORM', severity: 'p1_high', actionPlan: { seatTarget: 'operator@kernel' } },
    { code: 'INFO_NOTE', severity: 'p3_info', actionPlan: { seatTarget: 'dev-coder@core' } }
  ], 'dev-coder@core');
  assert.equal(seatFindings.length, 1);
  assert.equal(seatFindings[0].code, 'CTX_HOT');
  assert.equal(fleetFindings.length, 1);
  assert.equal(fleetFindings[0].code, 'QUEUE_ZOMBIE_STORM');
});

test('inspector-model: computeBlastRadius and classifyInspectorLifecycleState cover all 7 contract states', () => {
  const seat = { id: 'dev-check@core', state: 'idle', assignedWorkCount: 1 };
  const queue = [
    { id: 'q1', state: 'pending', fromId: 'dev-coder@core', toId: 'dev-check@core' },
    { id: 'q2', state: 'blocked', fromId: 'dev-check@core', toId: 'dev-owner@core' },
    { id: 'q3', state: 'done', fromId: 'dev-coder2@core', toId: 'dev-check@core' }
  ];
  const br = computeBlastRadius(seat, queue);
  assert.equal(br.inboundItems.length, 1);
  assert.equal(br.outboundItems.length, 1);
  assert.equal(br.inboundActiveCount, 1);
  assert.equal(br.outboundBlockedCount, 1);
  assert.deepEqual(br.blockingSeats, ['dev-coder@core']);

  assert.equal(classifyInspectorLifecycleState(null), 'blind');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', state: 'working' }, { telemetryOffline: true }), 'blind');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', shellExited: true }), 'stopped');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', state: 'urgent', needsInputCount: 1 }), 'waiting_human');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', state: 'working' }), 'working');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', state: 'idle', parkedData: { parked: true } }), 'waiting_dep');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', state: 'idle' }, { activeObligation: { state: 'in-progress' } }), 'accepted');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', state: 'idle', assignedWorkCount: 1 }), 'assigned');
  assert.equal(classifyInspectorLifecycleState({ id: 'a@r', state: 'idle', hasLivePane: true }), 'idle');
});

test('inspector-model: buildSeatTruthEvidence & buildExecutiveVerdict synthesize truthful EN/RU verdicts', () => {
  const nowMs = Date.parse('2026-12-02T12:00:00.000Z');
  const exitedAgent = {
    id: 'dev-coder2@pwa',
    shellExited: true,
    harness: 'codex',
    model: 'gpt-5',
    lastActivityAt: new Date(nowMs - 60_000).toISOString()
  };
  const truthExited = buildSeatTruthEvidence(exitedAgent, { lang: 'en', nowMs });
  assert.equal(truthExited.seat.status, 'ok');
  assert.equal(truthExited.process.status, 'fail');
  assert.equal(truthExited.session.status, 'fail');
  assert.ok(truthExited.recovery);
  assert.equal(truthExited.recovery.processStarted, 'fail');

  const truthStale = buildSeatTruthEvidence(
    { id: 'dev-coder@pwa', state: 'working', harness: 'claude-code', lastActivityAt: new Date(nowMs - 20 * 60_000).toISOString() },
    { lang: 'ru', nowMs, screenText: 'last sample is 10 or more minutes old' }
  );
  assert.equal(truthStale.staleSample, true);
  assert.equal(truthStale.telemetry.status, 'warn');

  const workingHotVerdict = buildExecutiveVerdict(
    { id: 'dev-coder@pwa', ctxPct: 82 },
    { lang: 'en', lifecycleState: 'working', activeObligation: { slice: 'trex-pay-t1' } }
  );
  assert.equal(workingHotVerdict.doNotIntervene, true);
  assert.equal(workingHotVerdict.tone, 'warning');
  assert.match(workingHotVerdict.decision, /82%/);

  const hitlVerdict = buildExecutiveVerdict(
    { id: 'dev-check@pwa', needsInputReason: 'Approve npm test?' },
    { lang: 'ru', lifecycleState: 'waiting_human', blastRadius: { blockingSeats: ['dev-coder@pwa'] } }
  );
  assert.equal(hitlVerdict.tone, 'urgent');
  assert.equal(hitlVerdict.doNotIntervene, false);
  assert.match(hitlVerdict.now, /Approve npm test\?/);
});

test('inspector-model: evaluateHitlSnapshotGuard enforces staleness (>30s) and 3s shift guard', () => {
  const nowMs = Date.parse('2026-12-02T12:00:00.000Z');
  const promptScreen = 'Do you want to run this command?\n1. Yes\n2. No';

  const staleRes = evaluateHitlSnapshotGuard(promptScreen, {
    capturedAtMs: nowMs - 45_000,
    shiftGuardUntilMs: nowMs + 2_200
  }, { nowMs, isLive: true });
  assert.equal(staleRes.blocked, true);
  assert.equal(staleRes.stale, true);
  assert.equal(staleRes.ageSec, 45);
  assert.equal(staleRes.shiftGuardRemainingSec, 3);

  const freshRes = evaluateHitlSnapshotGuard(promptScreen, {
    capturedAtMs: nowMs - 4_000,
    shiftGuardUntilMs: 0
  }, { nowMs, isLive: true });
  assert.equal(freshRes.stale, false);
  assert.equal(freshRes.shiftGuardRemainingSec, 0);
});

test('inspector-model: scopeQueueEnvelopes, classifyQaScorecards, buildInspectorCatchUpEvents and sortGitWorktreeFiles', () => {
  const agent = { id: 'dev-coder@core', shortName: 'dev-coder', lastActivityAt: '2026-12-02T11:55:00.000Z', state: 'working' };
  const queueItems = [
    { id: 'q1', state: 'pending', fromId: 'dev-owner@core', toId: 'dev-coder@core', slice: 'slice:auth-v2' },
    { id: 'q2', state: 'blocked', fromId: 'dev-coder@core', toId: 'dev-check@core', slice: 'slice:auth-v2' },
    { id: 'q3', state: 'pending', fromId: 'dev-owner@other', toId: 'dev-coder@other', slice: 'slice:other' }
  ];

  const scopedSeat = scopeQueueEnvelopes(queueItems, { agent, scope: 'seat' });
  assert.deepEqual(scopedSeat.counts, { seat: 2, rig: 2, fleet: 3 });
  assert.equal(scopedSeat.groups.map(g => g.id).join(','), 'inbound,outbound');

  const scopedBlocked = scopeQueueEnvelopes(queueItems, { agent, scope: 'fleet', onlyBlocked: true });
  assert.equal(scopedBlocked.totalMatching, 1);
  assert.equal(scopedBlocked.groups[0].items[0].id, 'q2');

  const qa = classifyQaScorecards([
    { id: 'dev-coder@core', reworkHistory: [1, 2, 1, 1, 1], callsIn: 4, callsOut: 5 },
    { id: 'dev-coder2@other', reworkHistory: [3], callsIn: 1, callsOut: 1 }
  ], { selectedAgent: agent, scope: 'rig', queueItems });
  assert.equal(qa.scope, 'rig');
  assert.equal(qa.cards.length, 1);
  assert.equal(qa.cards[0].confidenceTier, 'normal');
  assert.equal(qa.cards[0].firstPassPct, 80);
  assert.equal(qa.cards[0].avgRounds, 1.2);

  const catchup = buildInspectorCatchUpEvents(agent, {
    lang: 'en',
    actionRecords: [{ actionId: 'compact_context', executedAt: '2026-12-02T11:58:00.000Z', postconditionDetail: 'CTX 80% -> 22%' }],
    ganttRows: [{ from: 'dev-owner@core', to: 'dev-coder@core', state: 'in-progress', endAt: '2026-12-02T11:50:00.000Z', summary: 'Auth fix' }]
  });
  assert.equal(catchup.length, 2);
  assert.match(catchup[0].text, /compact_context/);
  assert.match(catchup[1].text, /from dev-owner/);

  const sorted = sortGitWorktreeFiles({
    files: ['README.md', 'src/app.js', '.eslintrc.json', 'src/conflict.js'],
    conflictFiles: ['src/conflict.js']
  });
  assert.deepEqual(sorted, ['src/conflict.js', 'src/app.js', 'README.md', '.eslintrc.json']);
});
