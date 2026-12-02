import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  inferEpicGroups,
  diffTelemetrySnapshots,
  buildShiftDigest,
  formatShiftDigestMarkdown
} from '../openrig/assets/domain/shift-digest.js';
import { ShiftHistoryStore } from '../openrig/lib/shift-history.mjs';

test('diffTelemetrySnapshots emits edge-triggered state, context, compaction, git conflict & checkpoint events', () => {
  const t0 = Date.parse('2026-11-25T00:00:00.000Z');
  const snap1 = {
    requestedRig: 'all',
    nodes: [
      { canonicalSessionName: 'dev-coder@core', rigId: 'core', activityState: { display: 'working' }, contextUsage: { usedPercentage: 70 } },
      { canonicalSessionName: 'dev-check@core', rigId: 'core', activityState: { display: 'working' }, contextUsage: { usedPercentage: 80 } }
    ],
    parkedSeats: {},
    fleetUsageSummary: { totalEstUsd: 1.0, totalTokens: 100000 },
    gitRadar: { conflicts: [], unmergedWorkspaces: [] },
    intelligence: { healthScore: 92 },
    activeQueue: []
  };

  const r1 = diffTelemetrySnapshots(null, snap1, t0);
  // First snapshot emits initial checkpoint, no spurious transitions
  assert.equal(r1.events.length, 1);
  assert.equal(r1.events[0].kind, 'checkpoint');

  // Second snapshot 6 minutes later: dev-coder crosses 85%, dev-check enters HITL & compacts, git overlap appears, spend increases
  const t1 = t0 + 6 * 60 * 1000;
  const snap2 = {
    requestedRig: 'all',
    nodes: [
      { canonicalSessionName: 'dev-coder@core', rigId: 'core', activityState: { display: 'working' }, contextUsage: { usedPercentage: 87 } },
      {
        canonicalSessionName: 'dev-check@core',
        rigId: 'core',
        activityState: { display: 'needs-input', needsInput: { count: 1, reason: 'Approve npm test?' } },
        contextUsage: { usedPercentage: 30 }
      }
    ],
    parkedSeats: {},
    fleetUsageSummary: { totalEstUsd: 2.35, totalTokens: 420000 },
    gitRadar: {
      conflicts: [
        {
          repoKey: 'remote:demo/core',
          filePath: 'src/router.ts',
          severity: 'high',
          workspaces: [
            { dirName: 'core-main', seatIds: ['dev-coder@core'] },
            { dirName: 'core-wt2', seatIds: ['dev-coder4@core'] }
          ]
        }
      ],
      unmergedWorkspaces: []
    },
    intelligence: { healthScore: 61 },
    activeQueue: [{ qitemId: 'q1' }]
  };

  const r2 = diffTelemetrySnapshots(r1.nextState, snap2, t1);
  assert.ok(r2.events.some(e => e.kind === 'ctx_event' && e.severity === 'critical' && e.seatId === 'dev-coder@core'));
  assert.ok(r2.events.some(e => e.kind === 'seat_state' && e.severity === 'critical' && e.seatId === 'dev-check@core'));
  assert.ok(r2.events.some(e => e.kind === 'ctx_event' && e.meta.eventType === 'compacted' && e.seatId === 'dev-check@core'));
  assert.ok(r2.events.some(e => e.kind === 'git_alert' && e.meta.filePath === 'src/router.ts'));
  assert.ok(r2.events.some(e => e.kind === 'checkpoint' && e.meta.estUsd === 2.35));

  // Third snapshot with identical state 10s later emits ZERO duplicate events!
  const r3 = diffTelemetrySnapshots(r2.nextState, snap2, t1 + 10_000);
  assert.equal(r3.events.length, 0);
});

test('ShiftHistoryStore persists append-only JSONL with 0600 mode, redacts secrets/paths, survives reload & corrupt lines', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-shift-hist-'));
  const histFile = path.join(tmpDir, 'shift-events.jsonl');

  try {
    const store = new ShiftHistoryStore({ filePath: histFile, maxFileBytes: 512 * 1024 });
    store.loadSync();
    store.recordOperatorAction({
      execId: 'act-1',
      actionId: 'compact_context',
      targetSeatId: 'dev-check@core',
      payloadPreview: '/compact token=sk-proj-secret123456789012345678901234567',
      executedAt: new Date().toISOString(),
      httpStatus: 200,
      postconditionStatus: 'verified',
      postconditionDetail: 'CTX 82% -> 21% in /home/alice/secret-dir'
    });
    store.recordGuardrailEvent({
      severity: 'critical',
      rigId: 'core',
      seatId: 'dev-coder@core',
      title: 'Budget Circuit-Breaker tripped',
      detail: 'Hourly spend cap reached'
    });
    await store.flush();

    // Verify 0600 permissions and redaction on disk
    const stat = await fs.stat(histFile);
    assert.equal(stat.mode & 0o777, 0o600);
    const rawDisk = await fs.readFile(histFile, 'utf8');
    assert.equal(rawDisk.includes('sk-proj-secret123456789012345678901234567'), false, 'API key must be redacted before persisting');
    assert.equal(rawDisk.includes('/home/alice/'), false, 'OS home path must be redacted before persisting');

    // Append a corrupt truncated line to simulate crash mid-write
    await fs.appendFile(histFile, '{"ts":"2026-11-25","kind":"broken_trunc', 'utf8');

    // Reload in a fresh store instance
    const reloaded = new ShiftHistoryStore({ filePath: histFile });
    const loadedCount = reloaded.loadSync();
    assert.equal(loadedCount, 2);
    const meta = reloaded.getSummaryMeta();
    assert.equal(meta.totalStored, 2);
    assert.equal(meta.fileName, 'shift-events.jsonl');
    assert.equal(JSON.stringify(meta).includes(tmpDir), false, 'Summary meta must never leak full filesystem path');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('buildShiftDigest fuses persisted events, slices, spend deltas, live blockers & renders EN/RU Markdown', () => {
  const nowMs = Date.parse('2026-11-25T08:00:00.000Z');
  const events = [
    {
      ts: '2026-11-25T01:00:00.000Z',
      tsMs: nowMs - 7 * 3600 * 1000,
      kind: 'checkpoint',
      severity: 'info',
      rigId: 'all',
      seatId: null,
      title: 'Telemetry checkpoint',
      detail: '',
      meta: { estUsd: 1.5, totalTokens: 200000 }
    },
    {
      ts: '2026-11-25T03:30:00.000Z',
      tsMs: nowMs - 4.5 * 3600 * 1000,
      kind: 'ctx_event',
      severity: 'success',
      rigId: 'core',
      seatId: 'dev-coder4@core',
      title: 'dev-coder4 context compacted (81% → 22%)',
      detail: 'Reclaimed 59%',
      meta: { eventType: 'compacted' }
    },
    {
      ts: '2026-11-25T07:40:00.000Z',
      tsMs: nowMs - 20 * 60 * 1000,
      kind: 'checkpoint',
      severity: 'info',
      rigId: 'all',
      seatId: null,
      title: 'Telemetry checkpoint',
      detail: '',
      meta: { estUsd: 6.25, totalTokens: 950000 }
    }
  ];

  const digest = buildShiftDigest({
    windowHours: 8,
    nowMs,
    rigFilter: 'all',
    events,
    ganttItems: [
      { slice: 'auth-refresh', state: 'done', from: 'dev-coder@core', to: 'dev-check@core', endAt: new Date(nowMs - 2 * 3600 * 1000).toISOString(), summary: 'Accepted by QA' },
      { slice: 'git-radar', state: 'in-progress', from: 'dev-owner@core', to: 'dev-coder4@core', endAt: new Date(nowMs - 10 * 60 * 1000).toISOString(), summary: 'Implementing worktree UI' }
    ],
    decisions: [
      { id: 'd1', ts: new Date(nowMs - 3 * 3600 * 1000).toISOString(), title: 'Adopt read-only --no-optional-locks for git radar', scope: 'core' }
    ],
    nodes: [
      { canonicalSessionName: 'dev-check@core', rigId: 'core', activityState: { display: 'needs-input', needsInput: { count: 1, reason: 'Approve e2e run?' } }, contextUsage: { usedPercentage: 79 } }
    ],
    actionAudit: [
      { execId: 'a1', actionId: 'compact_context', targetSeatId: 'dev-coder4@core', payloadPreview: '/compact', executedAt: new Date(nowMs - 4.5 * 3600 * 1000).toISOString(), postconditionStatus: 'verified', postconditionDetail: 'CTX 81% -> 22%' }
    ]
  });

  assert.equal(digest.kpis.completedSlicesCount, 1);
  assert.equal(digest.kpis.activeSlicesCount, 1);
  assert.equal(digest.kpis.compactionsCount, 1);
  assert.equal(digest.kpis.actionsCount, 1);
  assert.equal(digest.kpis.verifiedActionsCount, 1);
  assert.equal(digest.kpis.spendSource, 'checkpoints');
  assert.equal(digest.kpis.spendUsd, 4.75);
  assert.equal(digest.kpis.totalTokens, 750000);
  assert.equal(digest.kpis.p0NowCount, 1);
  assert.equal(digest.openAttentionNow[0].kind, 'hitl');

  const mdEn = formatShiftDigestMarkdown(digest, 'en');
  const mdRu = formatShiftDigestMarkdown(digest, 'ru');
  assert.match(mdEn, /RigCommander Shift Catch-Up Digest/);
  assert.match(mdEn, /auth-refresh/);
  assert.match(mdEn, /\$4\.75/);
  assert.match(mdRu, /Сводка смены RigCommander/);
});

test('Slice 18: inferEpicGroups groups by explicit epic, shared 2-token/1-token prefix, then project/rig fallback', () => {
  const grouped = inferEpicGroups([
    { slice: 'custom-slice-a', explicitEpic: 'checkout-v2', rigId: 'pwa' },
    { slice: 'trex-pay-t1-t2', rigId: 'pwa' },
    { slice: 'trex-pay-history', rigId: 'pwa' },
    { slice: 'trex-app-ledger', rigId: 'pwa' },
    { slice: 'q:qitem-20261129164430-abc', rigId: 'kernel' },
    { slice: 'q:qitem-20261129165813-def', rigId: 'kernel' },
    { slice: 'ux-demo-route', rigId: 'core' },
    { slice: 'ux-hero-badge', rigId: 'core' },
    { slice: 'standalone-fix', explicitEpic: 'default', project: 'payments-api', rigId: 'api' },
    { slice: 'solo-cleanup', rigId: 'infra' }
  ]);

  const bySlice = Object.fromEntries(grouped.map(x => [x.slice, x.epic]));
  assert.equal(bySlice['custom-slice-a'], 'checkout-v2');
  assert.equal(bySlice['trex-pay-t1-t2'], 'trex-pay');
  assert.equal(bySlice['trex-pay-history'], 'trex-pay');
  assert.equal(bySlice['trex-app-ledger'], 'pwa');
  assert.equal(bySlice['q:qitem-20261129164430-abc'], 'kernel');
  assert.equal(bySlice['q:qitem-20261129165813-def'], 'kernel');
  assert.equal(bySlice['ux-demo-route'], 'ux');
  assert.equal(bySlice['ux-hero-badge'], 'ux');
  assert.equal(bySlice['standalone-fix'], 'payments-api');
  assert.equal(bySlice['solo-cleanup'], 'infra');
});

test('Slice 18: diffTelemetrySnapshots emits persistent slice_milestone events across started -> qa -> blocked -> closed', () => {
  const t0 = Date.parse('2026-12-01T10:00:00.000Z');
  const baseNodes = [
    { canonicalSessionName: 'dev-coder@pwa', rigId: 'pwa', activityState: { display: 'working' } },
    { canonicalSessionName: 'dev-check@pwa', rigId: 'pwa', activityState: { display: 'idle' } }
  ];

  // Initial baseline with empty activeQueue
  const r0 = diffTelemetrySnapshots(null, { nodes: baseNodes, activeQueue: [] }, t0);
  assert.equal(r0.events.filter(e => e.kind === 'slice_milestone').length, 0);

  // T+1m: slice started in activeQueue
  const r1 = diffTelemetrySnapshots(r0.nextState, {
    nodes: baseNodes,
    activeQueue: [
      { qitemId: 'q1', state: 'in-progress', sourceSession: 'dev-owner@pwa', destinationSession: 'dev-coder@pwa', tags: ['slice:trex-pay-t1'], epic: 'trex-pay' }
    ]
  }, t0 + 60_000);
  const startedEv = r1.events.find(e => e.kind === 'slice_milestone' && e.meta?.milestone === 'started');
  assert.ok(startedEv, 'should emit slice_milestone started');
  assert.equal(startedEv.meta.slice, 'trex-pay-t1');
  assert.equal(startedEv.meta.epic, 'trex-pay');

  // T+2m: handed off to QA seat
  const r2 = diffTelemetrySnapshots(r1.nextState, {
    nodes: baseNodes,
    activeQueue: [
      { qitemId: 'q2', state: 'pending', sourceSession: 'dev-coder@pwa', destinationSession: 'dev-check@pwa', tags: ['slice:trex-pay-t1'], epic: 'trex-pay' }
    ]
  }, t0 + 120_000);
  const qaEv = r2.events.find(e => e.kind === 'slice_milestone' && e.meta?.milestone === 'qa');
  assert.ok(qaEv, 'should emit slice_milestone qa');
  assert.equal(qaEv.meta.fromStage, 'active');

  // T+3m: blocked
  const r3 = diffTelemetrySnapshots(r2.nextState, {
    nodes: baseNodes,
    activeQueue: [
      { qitemId: 'q2', state: 'blocked', sourceSession: 'dev-coder@pwa', destinationSession: 'dev-check@pwa', tags: ['slice:trex-pay-t1'], epic: 'trex-pay' }
    ]
  }, t0 + 180_000);
  const blkEv = r3.events.find(e => e.kind === 'slice_milestone' && e.meta?.milestone === 'blocked');
  assert.ok(blkEv, 'should emit slice_milestone blocked');
  assert.equal(blkEv.severity, 'warn');

  // T+4m: left activeQueue -> closed
  const r4 = diffTelemetrySnapshots(r3.nextState, {
    nodes: baseNodes,
    activeQueue: []
  }, t0 + 240_000);
  const closedEv = r4.events.find(e => e.kind === 'slice_milestone' && e.meta?.milestone === 'closed');
  assert.ok(closedEv, 'should emit slice_milestone closed');
  assert.equal(closedEv.severity, 'success');
});

test('Slice 18: buildShiftDigest correlates Epics & Slices with shift events, inShiftDelta, QA rounds & renders Handover 2.0 Markdown', () => {
  const nowMs = Date.parse('2026-12-01T18:00:00.000Z');
  const events = [
    {
      ts: new Date(nowMs - 2 * 3600_000).toISOString(),
      tsMs: nowMs - 2 * 3600_000,
      kind: 'slice_milestone',
      severity: 'success',
      rigId: 'pwa',
      seatId: 'dev-check@pwa',
      title: 'Slice closed: trex-pay-t1',
      detail: 'Epic: trex-pay',
      meta: { slice: 'trex-pay-t1', epic: 'trex-pay', milestone: 'closed' }
    },
    {
      ts: new Date(nowMs - 45 * 60_000).toISOString(),
      tsMs: nowMs - 45 * 60_000,
      kind: 'seat_state',
      severity: 'critical',
      rigId: 'pwa',
      seatId: 'dev-coder2@pwa',
      title: 'dev-coder2 waiting for human (HITL)',
      detail: 'Approve migration?',
      meta: { from: 'working', to: 'needs_input' }
    }
  ];

  const digest = buildShiftDigest({
    windowHours: 8,
    nowMs,
    rigFilter: 'all',
    events,
    ganttItems: [
      {
        slice: 'trex-pay-t1',
        state: 'done',
        from: 'dev-coder@pwa',
        to: 'dev-check@pwa',
        createdAt: new Date(nowMs - 5 * 3600_000).toISOString(),
        endAt: new Date(nowMs - 2 * 3600_000).toISOString(),
        summary: 'T1 payment ledger verified'
      },
      {
        slice: 'trex-pay-t2',
        state: 'in-progress',
        from: 'dev-owner@pwa',
        to: 'dev-coder2@pwa',
        createdAt: new Date(nowMs - 14 * 3600_000).toISOString(), // started BEFORE shift -> continued_in_shift
        endAt: new Date(nowMs - 20 * 60_000).toISOString(),
        summary: 'T2 webhook retry'
      }
    ],
    activeQueue: [
      {
        qitemId: 'q-t2',
        state: 'blocked',
        sourceSession: 'dev-owner@pwa',
        destinationSession: 'dev-coder2@pwa',
        createdAt: new Date(nowMs - 14 * 3600_000).toISOString(),
        tags: ['slice:trex-pay-t2'],
        summary: 'Blocked on upstream sandbox key'
      },
      {
        qitemId: 'q-ux1',
        state: 'pending',
        sourceSession: 'dev-owner@core',
        destinationSession: 'dev-coder@core',
        createdAt: new Date(nowMs - 1 * 3600_000).toISOString(), // started INSIDE shift -> started_in_shift
        tags: ['slice:ux-shift-card'],
        summary: 'New epic progress bar'
      }
    ]
  });

  assert.equal(digest.kpis.epicsCount, 2);
  assert.equal(digest.kpis.completedSlicesCount, 1);
  assert.equal(digest.kpis.blockedSlicesCount, 1);
  assert.equal(digest.blockedSlices.length, 1);
  assert.equal(digest.blockedSlices[0].slice, 'trex-pay-t2');

  // Blocked epic sorts first
  const payEpic = digest.epicRollups[0];
  assert.equal(payEpic.epic, 'trex-pay');
  assert.equal(payEpic.status, 'blocked');
  assert.equal(payEpic.totalSlices, 2);
  assert.equal(payEpic.completedCount, 1);
  assert.equal(payEpic.blockedCount, 1);
  assert.equal(payEpic.progressPct, 50);
  assert.equal(payEpic.qaRounds, 1);
  assert.ok(payEpic.shiftEventsCount >= 2, 'should correlate slice_milestone + seat HITL events');

  const s1 = payEpic.slices.find(s => s.slice === 'trex-pay-t1');
  const s2 = payEpic.slices.find(s => s.slice === 'trex-pay-t2');
  assert.equal(s1.inShiftDelta, 'closed_in_shift');
  assert.equal(s2.inShiftDelta, 'continued_in_shift');
  assert.equal(s2.status, 'blocked');

  const uxEpic = digest.epicRollups.find(e => e.epic === 'core');
  assert.ok(uxEpic);
  assert.equal(uxEpic.slices[0].inShiftDelta, 'started_in_shift');

  const mdEn = formatShiftDigestMarkdown(digest, 'en');
  const mdRu = formatShiftDigestMarkdown(digest, 'ru');
  assert.match(mdEn, /## 🎯 Epics & Slices in Shift/);
  assert.match(mdEn, /### trex-pay — BLOCKED \(1\/2 slices · 50%/);
  assert.match(mdEn, /closed in shift/);
  assert.match(mdEn, /continued/);
  assert.match(mdEn, /QA×1/);
  assert.match(mdRu, /## 🎯 Эпики и слайсы за смену/);
  assert.match(mdRu, /### trex-pay — БЛОКЕР \(1\/2 слайсов · 50%/);
  assert.match(mdRu, /закрыт в смене/);
  assert.match(mdRu, /начат в смене/);
});
