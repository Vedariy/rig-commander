import test from 'node:test';
import assert from 'node:assert/strict';

import { EpicFinOpsDetector } from '../openrig/lib/fleet-intelligence/detectors/epic-finops.mjs';
import { FleetIntelligenceEngine } from '../openrig/lib/fleet-intelligence/index.mjs';
import {
  TelegramHitlBridge,
  formatTelegramShiftSummary,
  formatTelegramEpicsSummary,
  formatTelegramFinopsSummary
} from '../openrig/lib/telegram-bridge.mjs';
import { resolveActionFromFinding } from '../openrig/assets/ontology/actions.js';

const NOW = Date.parse('2026-12-03T12:00:00.000Z');
const min = 60_000;

function mkSpan(id, slice, from, to, startMinAgo, endMinAgo, state = 'done', extra = {}) {
  return {
    id,
    slice,
    chain: `slice:${slice}`,
    from,
    to,
    state,
    createdAt: new Date(NOW - startMinAgo * min).toISOString(),
    claimedAt: new Date(NOW - startMinAgo * min).toISOString(),
    endAt: endMinAgo === null ? null : new Date(NOW - endMinAgo * min).toISOString(),
    ...extra
  };
}

test('EpicFinOpsDetector flags active high QA-tax slices as p1_high, closed retro as p3_info, and stalled epics across 2+ shifts', () => {
  const detector = new EpicFinOpsDetector();
  const seatUsage = {
    'dev-coder@core': { estUsd: 6.0, totalTokens: 600_000 },
    'dev-check@core': { estUsd: 3.0, totalTokens: 300_000 }
  };

  // Active slice with 3 QA rounds & heavy rework -> p1_high
  // Closed slice with 2 QA rounds -> p3_info
  const recentQueue = [
    mkSpan('a1', 'pay-retry', 'dev-owner@core', 'dev-coder@core', 300, 260, 'done'),
    mkSpan('a2', 'pay-retry', 'dev-coder@core', 'dev-check@core', 255, 235, 'done'),
    mkSpan('a3', 'pay-retry', 'dev-check@core', 'dev-coder@core', 230, 170, 'done'),
    mkSpan('a4', 'pay-retry', 'dev-coder@core', 'dev-check@core', 165, 145, 'done'),
    mkSpan('a5', 'pay-retry', 'dev-check@core', 'dev-coder@core', 140, 80, 'in-progress'),
    mkSpan('a6', 'pay-retry', 'dev-coder@core', 'dev-check@core', 75, 55, 'done'),

    mkSpan('c1', 'pay-done', 'dev-owner@core', 'dev-coder@core', 280, 260, 'done'),
    mkSpan('c2', 'pay-done', 'dev-coder@core', 'dev-check@core', 255, 245, 'done'),
    mkSpan('c3', 'pay-done', 'dev-check@core', 'dev-coder@core', 240, 210, 'done'),
    mkSpan('c4', 'pay-done', 'dev-coder@core', 'dev-check@core', 205, 195, 'done')
  ];

  // Two closed shifts where epic `pay` stayed at 50% (same as current 1/2 = 50%) -> 3 shifts total -> p1_high stalled
  const closedShifts = [
    {
      shiftId: 'sh-1',
      label: 'Night Shift',
      startedAt: new Date(NOW - 24 * 3600_000).toISOString(),
      endedAt: new Date(NOW - 16 * 3600_000).toISOString(),
      status: 'closed',
      epics: [{ epic: 'pay', status: 'active', completedCount: 1, totalSlices: 2, progressPct: 50 }]
    },
    {
      shiftId: 'sh-2',
      label: 'Morning Shift',
      startedAt: new Date(NOW - 16 * 3600_000).toISOString(),
      endedAt: new Date(NOW - 8 * 3600_000).toISOString(),
      status: 'closed',
      epics: [{ epic: 'pay', status: 'active', completedCount: 1, totalSlices: 2, progressPct: 50 }]
    }
  ];

  const findings = detector.evaluate({
    nodes: [{ canonicalSessionName: 'dev-coder@core' }, { canonicalSessionName: 'dev-check@core' }],
    recentQueue,
    activeQueue: [],
    seatUsage,
    closedShifts,
    rigId: 'all',
    nowMs: NOW
  });

  const activeTax = findings.find(f => f.id === 'finops-qa-tax-pay-retry');
  assert.ok(activeTax, 'Active high-tax slice must emit finding');
  assert.equal(activeTax.detectorId, 'finops.qa_tax');
  assert.equal(activeTax.severity, 'p1_high');
  assert.equal(activeTax.actionPlan.kind, 'open_gantt_slice');

  const retroTax = findings.find(f => f.id === 'finops-qa-tax-pay-done');
  assert.ok(retroTax, 'Closed high-tax slice emits p3_info retrospective');
  assert.equal(retroTax.severity, 'p3_info');

  const stalled = findings.find(f => f.id === 'epic-stalled-pay');
  assert.ok(stalled, 'Epic stalled across 3 shifts must emit finding');
  assert.equal(stalled.detectorId, 'epics.stalled_shift');
  assert.equal(stalled.severity, 'p1_high');
  assert.equal(stalled.metrics.shiftsSpan, 3);
  assert.equal(stalled.actionPlan.kind, 'open_shift_digest');

  // Verify ontology resolver maps open_shift_digest -> shift_digest transport
  const resolved = resolveActionFromFinding(stalled.actionPlan);
  assert.equal(resolved.transport, 'shift_digest');
  assert.equal(resolved.payload, 'pay');
});

test('EpicFinOpsDetector stays silent on healthy 1st-pass fleet and FleetIntelligenceEngine integrates it', () => {
  const engine = new FleetIntelligenceEngine({ evalThrottleMs: 0 });
  const report = engine.evaluate({
    requestedRig: 'all',
    nodes: [{ canonicalSessionName: 'dev-coder@core' }, { canonicalSessionName: 'dev-check@core' }],
    seatUsage: {
      'dev-coder@core': { estUsd: 2.0, totalTokens: 200_000 },
      'dev-check@core': { estUsd: 0.5, totalTokens: 50_000 }
    },
    recentQueue: [
      mkSpan('ok1', 'clean-feature', 'dev-owner@core', 'dev-coder@core', 100, 60, 'done'),
      mkSpan('ok2', 'clean-feature', 'dev-coder@core', 'dev-check@core', 55, 40, 'done')
    ],
    activeQueue: [],
    closedShifts: []
  });

  const epicFinFindings = (report.allFindings || []).filter(
    f => f.detectorId === 'finops.qa_tax' || f.detectorId === 'epics.stalled_shift'
  );
  assert.equal(epicFinFindings.length, 0);
});

test('TelegramHitlBridge handles /shift, /epics, /finops for authorized chat only and deduplicates notifyEpicAlert', async () => {
  const sentMessages = [];
  const requestedKinds = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body || '{}');
    sentMessages.push({ url, body });
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: sentMessages.length } }) };
  };

  const bridge = new TelegramHitlBridge({
    botToken: '123456:ABCDEF-test-token',
    chatId: '999001',
    fetchImpl: fakeFetch,
    getFleetSummary: async (kind) => {
      requestedKinds.push(kind);
      return `summary:${kind}`;
    }
  });

  // Unauthorized chat blocked
  const unauth = await bridge.handleUpdate({
    message: { chat: { id: '777777' }, text: '/shift' }
  });
  assert.equal(unauth.unauthorized, true);
  assert.equal(requestedKinds.length, 0);
  assert.equal(sentMessages.length, 0);

  // Authorized /shift, /epics, /finops
  for (const cmd of ['/shift', '/epics', '/finops']) {
    const res = await bridge.handleUpdate({
      message: { chat: { id: '999001' }, text: cmd }
    });
    assert.equal(res.handled, true);
    assert.equal(res.command, cmd);
  }
  assert.deepEqual(requestedKinds, ['shift', 'epics', 'finops']);
  assert.equal(sentMessages.length, 3);

  // notifyEpicAlert deduplicates within 60m window and re-sends after expiry
  const finding = {
    id: 'epic-stalled-pay',
    severity: 'p1_high',
    title: '⏸ Epic pay stalled (3 shifts)',
    summary: 'No progress across 3 shifts.',
    metrics: { epic: 'pay', affectedSlices: ['pay-retry'] }
  };
  const first = await bridge.notifyEpicAlert(finding, NOW);
  assert.equal(first.ok, true);
  assert.equal(Boolean(first.deduplicated), false);

  const dup = await bridge.notifyEpicAlert(finding, NOW + 10 * min);
  assert.equal(dup.ok, true);
  assert.equal(dup.deduplicated, true);
  assert.equal(sentMessages.length, 4);

  const afterTtl = await bridge.notifyEpicAlert(finding, NOW + 65 * min);
  assert.equal(afterTtl.ok, true);
  assert.equal(Boolean(afterTtl.deduplicated), false);
  assert.equal(sentMessages.length, 5);
});

test('Telegram formatters render shift, epics, and finops summaries in RU & EN cleanly', () => {
  const digest = {
    windowHours: 8,
    activeShift: { label: 'Дневная смена 03.12' },
    kpis: { completedSlicesCount: 2, activeSlicesCount: 3, blockedSlicesCount: 1, openAttentionNowCount: 1, p0NowCount: 1, incidentsCount: 2, spendUsd: 6.4 },
    finopsSummary: { qaTaxUsd: 1.5, qaTaxPct: 24 },
    shiftComparison: { prevLabel: 'Утренняя смена', completedDelta: 1, blockedDelta: -1 },
    epicRollups: [
      { epic: 'core_platform', status: 'blocked', completedCount: 1, totalSlices: 3, progressPct: 33, hasMeter: true, estUsd: 4.5, qaTaxUsd: 1.5, qaTaxPct: 33 }
    ],
    epicHistory: {
      core_platform: { shiftsSpan: 3, stalled: true }
    },
    openAttentionNow: [{ severity: 'p0', title: 'dev_check: HITL prompt' }]
  };

  const shiftRu = formatTelegramShiftSummary(digest, 'ru');
  assert.ok(shiftRu.includes('Сводка смены'));
  assert.ok(shiftRu.includes('QA-налог'));
  assert.ok(shiftRu.includes('ЗАВИС (3см)'));
  assert.ok(shiftRu.includes('dev\\_check'), 'Underscore in title must be Markdown-escaped');

  const epicsEn = formatTelegramEpicsSummary(digest, 'en');
  assert.ok(epicsEn.includes('RigCommander Epics'));
  assert.ok(epicsEn.includes('STALLED'));

  const finRu = formatTelegramFinopsSummary({
    totals: {
      attributedUsd: 5.63,
      unattributedUsd: 2.13,
      qaTaxUsd: 1.07,
      qaTaxPct: 19,
      totalReworkLoops: 2,
      firstPassRatePct: 67,
      firstPassSlicesCount: 2,
      qaMeasuredSlicesCount: 3,
      highestTaxSlice: { slice: 'moderation-single-writer', displayTitle: 'moderation-single-writer', qaTaxUsd: 1.07, qaTaxPct: 25 }
    },
    epics: [{ epic: 'core-platform', hasMeter: true, totalUsd: 5.63, qaTaxUsd: 1.07, qaTaxPct: 19, completedCount: 1, totalSlices: 6 }]
  }, 'ru');
  assert.ok(finRu.includes('~$5.63'));
  assert.ok(finRu.includes('QA-налог'));
  assert.ok(finRu.includes('moderation-single-writer'));
});

test('Slice 22: EpicFinOpsDetector EN/RU parity, multi-epic/multi-slice non-collision & Gantt By Epic search', async () => {
  const { localizeFindingForLang } = await import('../openrig/assets/domain/epics.js');
  const { compileAdvisoryReport } = await import('../openrig/lib/fleet-intelligence/advisory.mjs');
  const { buildOntologySnapshot } = await import('../openrig/assets/ontology/snapshot.js');
  const { resolveActionFromFinding } = await import('../openrig/assets/ontology/actions.js');
  const { renderFleetAdvisorModalView } = await import('../openrig/assets/ui/fleet-advisor-view.js');
  const { normalizeGanttSpans, buildGanttLanes, groupGanttLanesByEpic } = await import('../openrig/assets/domain/gantt-model.js');

  const detector = new EpicFinOpsDetector();
  const NOW = Date.parse('2026-12-03T15:00:00.000Z');
  const min = 60_000;
  const nodes = [
    { canonicalSessionName: 'dev-coder@core', usage: { totalTokens: 800_000, estUsd: 4.0, spanDays: 0.5 } },
    { canonicalSessionName: 'dev-check@core', usage: { totalTokens: 600_000, estUsd: 6.0, spanDays: 0.5 } }
  ];
  // Two distinct slices with heavy QA tax + two distinct stalled epics across 3 shifts
  const recentQueue = [
    { qitemId: 'a1', from: 'dev-owner@core', to: 'dev-coder@core', slice: 'auth-sso', state: 'done', createdAt: new Date(NOW - 120 * min).toISOString(), claimedAt: new Date(NOW - 118 * min).toISOString(), endAt: new Date(NOW - 105 * min).toISOString() },
    { qitemId: 'a2', from: 'dev-coder@core', to: 'dev-check@core', slice: 'auth-sso', state: 'done', createdAt: new Date(NOW - 104 * min).toISOString(), claimedAt: new Date(NOW - 102 * min).toISOString(), endAt: new Date(NOW - 90 * min).toISOString() },
    { qitemId: 'a3', from: 'dev-check@core', to: 'dev-coder@core', slice: 'auth-sso', state: 'done', createdAt: new Date(NOW - 89 * min).toISOString(), claimedAt: new Date(NOW - 88 * min).toISOString(), endAt: new Date(NOW - 70 * min).toISOString() },
    { qitemId: 'a4', from: 'dev-coder@core', to: 'dev-check@core', slice: 'auth-sso', state: 'done', createdAt: new Date(NOW - 69 * min).toISOString(), claimedAt: new Date(NOW - 68 * min).toISOString(), endAt: new Date(NOW - 45 * min).toISOString() },
    { qitemId: 'b1', from: 'dev-owner@core', to: 'dev-coder@core', slice: 'pay-webhook', state: 'done', createdAt: new Date(NOW - 115 * min).toISOString(), claimedAt: new Date(NOW - 114 * min).toISOString(), endAt: new Date(NOW - 100 * min).toISOString() },
    { qitemId: 'b2', from: 'dev-coder@core', to: 'dev-check@core', slice: 'pay-webhook', state: 'done', createdAt: new Date(NOW - 99 * min).toISOString(), claimedAt: new Date(NOW - 98 * min).toISOString(), endAt: new Date(NOW - 85 * min).toISOString() },
    { qitemId: 'b3', from: 'dev-check@core', to: 'dev-coder@core', slice: 'pay-webhook', state: 'done', createdAt: new Date(NOW - 84 * min).toISOString(), claimedAt: new Date(NOW - 82 * min).toISOString(), endAt: new Date(NOW - 65 * min).toISOString() },
    { qitemId: 'b4', from: 'dev-coder@core', to: 'dev-check@core', slice: 'pay-webhook', state: 'done', createdAt: new Date(NOW - 64 * min).toISOString(), claimedAt: new Date(NOW - 62 * min).toISOString(), endAt: new Date(NOW - 40 * min).toISOString() }
  ];
  const activeQueue = [
    { qitemId: 'a5', from: 'dev-check@core', to: 'dev-coder@core', slice: 'auth-sso', state: 'in-progress', createdAt: new Date(NOW - 35 * min).toISOString(), claimedAt: new Date(NOW - 30 * min).toISOString() },
    { qitemId: 'a6', from: 'dev-owner@core', to: 'dev-coder@core', slice: 'auth-mfa', state: 'done', createdAt: new Date(NOW - 200 * min).toISOString(), endAt: new Date(NOW - 180 * min).toISOString() },
    { qitemId: 'b5', from: 'dev-check@core', to: 'dev-coder@core', slice: 'pay-webhook', state: 'in-progress', createdAt: new Date(NOW - 35 * min).toISOString(), claimedAt: new Date(NOW - 30 * min).toISOString() },
    { qitemId: 'b6', from: 'dev-owner@core', to: 'dev-coder@core', slice: 'pay-ledger', state: 'done', createdAt: new Date(NOW - 200 * min).toISOString(), endAt: new Date(NOW - 180 * min).toISOString() }
  ];
  const closedShifts = [
    {
      shiftId: 's-1',
      startedAt: new Date(NOW - 20 * 3600_000).toISOString(),
      endedAt: new Date(NOW - 12 * 3600_000).toISOString(),
      epics: [
        { epic: 'auth', completedCount: 1, totalSlices: 2, progressPct: 50 },
        { epic: 'pay', completedCount: 1, totalSlices: 2, progressPct: 50 }
      ]
    },
    {
      shiftId: 's-2',
      startedAt: new Date(NOW - 12 * 3600_000).toISOString(),
      endedAt: new Date(NOW - 4 * 3600_000).toISOString(),
      epics: [
        { epic: 'auth', completedCount: 1, totalSlices: 2, progressPct: 50 },
        { epic: 'pay', completedCount: 1, totalSlices: 2, progressPct: 50 }
      ]
    }
  ];

  const findingsRu = detector.evaluate({ nodes, recentQueue, activeQueue, closedShifts, lang: 'ru', nowMs: NOW });
  const findingsEn = detector.evaluate({ nodes, recentQueue, activeQueue, closedShifts, lang: 'en', nowMs: NOW });
  assert.equal(findingsRu.length, 4, '2 QA-tax slices + 2 stalled epics');
  assert.equal(findingsEn.length, 4);
  assert.ok(findingsEn.some(f => f.title.includes('High QA rework tax on')));
  assert.ok(findingsEn.some(f => f.title.includes('stalled across 3 shifts')));

  // Dynamic RU -> EN re-localization matches native EN output
  const relocalized = findingsRu.map(f => localizeFindingForLang(f, 'en'));
  assert.deepEqual(relocalized.map(f => f.title), findingsEn.map(f => f.title));
  assert.deepEqual(relocalized.map(f => f.actionPlan.label), findingsEn.map(f => f.actionPlan.label));

  // Advisory Engine, OntologySnapshot & FleetAdvisorView must NOT drop the 2nd slice or 2nd epic
  const report = compileAdvisoryReport(findingsRu, 'all');
  assert.equal(report.allFindings.length, 4, 'compileAdvisoryReport must preserve distinct slices and distinct stalled epics');

  const snap = buildOntologySnapshot({ nodes, intelligence: report });
  const findingSits = snap.situations.filter(s => s.situationId.startsWith('finding:'));
  assert.equal(findingSits.length, 4, 'OntologySnapshot situations must not collide when targetSeatId is empty');

  const viewEn = renderFleetAdvisorModalView({
    lang: 'en',
    intel: report,
    agents: [],
    activeFleetView: 'health',
    activeFleetTab: 'findings',
    resolveActionFromFinding,
    renderOntologyActionBtn: (desc) => `<button>${desc.label}</button>`
  });
  assert.ok(viewEn.html.includes('Epic &quot;auth&quot; stalled across 3 shifts'));
  assert.ok(viewEn.html.includes('Epic &quot;pay&quot; stalled across 3 shifts'));
  assert.ok(viewEn.html.includes('🌅 Open Shift Digest'));

  // Gantt search by Epic name matches all spans of that epic and preserves Epic group header on single-slice filter
  const ganttAuth = normalizeGanttSpans([...recentQueue, ...activeQueue], { windowH: 24, searchQuery: 'auth', nowMs: NOW });
  assert.ok(ganttAuth.spans.length >= 5);
  assert.ok(ganttAuth.spans.every(sp => sp.inferredEpic === 'auth'));

  const ganttSingleSlice = normalizeGanttSpans([...recentQueue, ...activeQueue], { windowH: 24, searchQuery: 'auth-sso', nowMs: NOW });
  const singleLanes = buildGanttLanes(ganttSingleSlice.spans, { groupBy: 'chain' });
  const epicGrouped = groupGanttLanesByEpic(singleLanes);
  assert.equal(epicGrouped.groups[0].epic, 'auth', 'single filtered slice must keep its pre-filter Epic header');
});
