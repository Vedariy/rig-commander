import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShareCardModel, renderShareCardSvg } from '../openrig/assets/domain/share-card.js';
import { computeFleetFinOpsReport } from '../openrig/assets/domain/finops.js';
import { classifyModelPool, computeModelPools } from '../openrig/assets/ontology/snapshot.js';

const SAMPLE_AGENTS = [
  {
    id: 'dev-owner@secret-corp',
    shortName: 'dev-owner',
    harness: 'codex',
    model: 'gpt-6.2-sol',
    state: 'working',
    ctxPct: 48,
    usage: { totalTokens: 70_000_000, inputTokens: 69_000_000, uncachedInputTokens: 2_000_000, cachedInputTokens: 67_000_000, outputTokens: 1_000_000, estUsd: 24.5, spanDays: 1 }
  },
  {
    id: 'dev-coder4@secret-corp',
    shortName: 'dev-coder4',
    harness: 'claude-code',
    model: 'glm-5.3-flash',
    state: 'idle',
    ctxPct: 22,
    usage: { totalTokens: 5_000_000, inputTokens: 4_800_000, uncachedInputTokens: 400_000, cachedInputTokens: 4_400_000, outputTokens: 200_000, estUsd: 1.04, spanDays: 1 }
  }
];

test('buildShareCardModel & renderShareCardSvg generate valid 1200x630 SVG with ROI and Mini Gantt', () => {
  const finops = computeFleetFinOpsReport({
    agents: SAMPLE_AGENTS,
    rigFilter: 'secret-corp',
    windowKey: 'h24',
    billingPlans: { 'codex-gpt': { mode: 'sub', monthlyUsd: 200 }, 'fast-open': { mode: 'payg', monthlyUsd: 0 } },
    classifyPoolFn: classifyModelPool,
    computePoolsFn: computeModelPools
  });
  const now = Date.parse('2026-11-22T15:00:00.000Z');
  const model = buildShareCardModel({
    agents: SAMPLE_AGENTS,
    rigFilter: 'secret-corp',
    ganttItems: [
      { id: 'q1', from: 'dev-owner@secret-corp', to: 'dev-coder4@secret-corp', chain: 'slice:payments', createdAt: '2026-11-22T12:00:00.000Z', claimedAt: '2026-11-22T12:30:00.000Z', endAt: '2026-11-22T14:00:00.000Z' }
    ],
    finopsReport: finops,
    windowKey: 'h24',
    healthScore: 92,
    anonymize: false,
    lang: 'en',
    nowMs: now
  });

  assert.equal(model.rigLabel, 'secret-corp');
  assert.equal(model.savingsPositive, true);
  assert.ok(model.roiMultiplier >= 3.5);
  assert.equal(model.ganttLanes.length, 1);

  const svg = renderShareCardSvg(model);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"'));
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.includes('~$25.54'));
  assert.ok(svg.includes('SUB ROI'));
  assert.ok(svg.includes('dev-coder4'));
  assert.ok(svg.includes('Nov 21 – Nov 22, 2026'), 'date range must be explicitly visible on card');
  assert.ok(svg.includes('SAVINGS VS API · 24H'), 'KPI tile must state exact calculation window');
  assert.ok(svg.includes('/mo pace'), 'monthly savings run-rate must be shown');
});

test('anonymize mode strips private rig and seat identifiers while keeping real metrics intact', () => {
  const finops = computeFleetFinOpsReport({
    agents: SAMPLE_AGENTS,
    rigFilter: 'secret-corp',
    windowKey: 'h24',
    classifyPoolFn: classifyModelPool,
    computePoolsFn: computeModelPools
  });
  const model = buildShareCardModel({
    agents: SAMPLE_AGENTS,
    rigFilter: 'secret-corp',
    ganttItems: [
      { id: 'q1', from: 'dev-owner@secret-corp', to: 'dev-coder4@secret-corp', chain: 'slice:secret-payroll', createdAt: '2026-11-22T12:00:00.000Z', endAt: '2026-11-22T14:00:00.000Z' }
    ],
    finopsReport: finops,
    windowKey: 'h24',
    anonymize: true,
    lang: 'ru',
    nowMs: Date.parse('2026-11-22T15:00:00.000Z')
  });

  const svg = renderShareCardSvg(model);
  assert.equal(svg.includes('secret-corp'), false, 'private rig name must be scrubbed');
  assert.equal(svg.includes('dev-owner'), false, 'private seat name must be scrubbed');
  assert.equal(svg.includes('dev-coder4'), false, 'private seat name must be scrubbed');
  assert.equal(svg.includes('secret-payroll'), false, 'private slice name must be scrubbed');
  assert.ok(svg.includes('private-fleet'));
  assert.ok(svg.includes('coder-1'));
  assert.ok(svg.includes('~$25.54'));
  assert.ok(model.shareText.includes('Отчёт') || model.shareText.includes('Сводка'));
});

test('renderShareCardSvg XML-escapes special characters cleanly', () => {
  const model = buildShareCardModel({
    agents: [{ id: 'a&b<1>@rig"x', shortName: 'a&b<1>', harness: 'codex', model: 'gpt-6', state: 'idle' }],
    rigFilter: 'rig"x',
    anonymize: false,
    lang: 'en'
  });
  const svg = renderShareCardSvg(model);
  assert.ok(svg.includes('a&amp;b&lt;1&gt;'));
  assert.ok(svg.includes('rig&quot;x'));
});

test('Slice 22: Share Card epics mode renders First-Pass QA Rate, QA Rework Tax & shift window, and scrubs epic/shift names in anonymize mode', () => {
  const now = Date.parse('2026-12-03T16:00:00.000Z');
  const agents = [
    ...SAMPLE_AGENTS,
    {
      id: 'dev-check@secret-corp',
      shortName: 'dev-check',
      harness: 'claude-code',
      model: 'claude-sonnet-4.5',
      state: 'idle',
      ctxPct: 30,
      usage: { totalTokens: 8_000_000, inputTokens: 7_500_000, uncachedInputTokens: 500_000, cachedInputTokens: 7_000_000, outputTokens: 500_000, estUsd: 6.2, spanDays: 1 }
    }
  ];
  const ganttItems = [
    // Slice 1: clean 1st-pass QA
    { id: 's1-b', from: 'dev-owner@secret-corp', to: 'dev-coder4@secret-corp', slice: 'secret-billing-v1', state: 'done', createdAt: '2026-12-03T11:00:00.000Z', claimedAt: '2026-12-03T11:05:00.000Z', endAt: '2026-12-03T11:45:00.000Z' },
    { id: 's1-q', from: 'dev-coder4@secret-corp', to: 'dev-check@secret-corp', slice: 'secret-billing-v1', state: 'done', createdAt: '2026-12-03T11:46:00.000Z', claimedAt: '2026-12-03T11:48:00.000Z', endAt: '2026-12-03T12:10:00.000Z' },
    // Slice 2: 2 QA rounds (rework tax)
    { id: 's2-b', from: 'dev-owner@secret-corp', to: 'dev-coder4@secret-corp', slice: 'secret-billing-v2', state: 'done', createdAt: '2026-12-03T12:15:00.000Z', claimedAt: '2026-12-03T12:20:00.000Z', endAt: '2026-12-03T13:00:00.000Z' },
    { id: 's2-q1', from: 'dev-coder4@secret-corp', to: 'dev-check@secret-corp', slice: 'secret-billing-v2', state: 'done', createdAt: '2026-12-03T13:02:00.000Z', claimedAt: '2026-12-03T13:05:00.000Z', endAt: '2026-12-03T13:30:00.000Z' },
    { id: 's2-fix', from: 'dev-check@secret-corp', to: 'dev-coder4@secret-corp', slice: 'secret-billing-v2', state: 'done', createdAt: '2026-12-03T13:32:00.000Z', claimedAt: '2026-12-03T13:35:00.000Z', endAt: '2026-12-03T14:05:00.000Z' },
    { id: 's2-q2', from: 'dev-coder4@secret-corp', to: 'dev-check@secret-corp', slice: 'secret-billing-v2', state: 'done', createdAt: '2026-12-03T14:06:00.000Z', claimedAt: '2026-12-03T14:10:00.000Z', endAt: '2026-12-03T14:40:00.000Z' }
  ];
  const activeShift = {
    shiftId: 'shift-1',
    label: 'Internal Secret Shift Alpha',
    startedAt: '2026-12-03T10:00:00.000Z'
  };

  const openModel = buildShareCardModel({
    agents,
    rigFilter: 'secret-corp',
    ganttItems,
    windowKey: 'shift',
    cardMode: 'epics',
    activeShift,
    anonymize: false,
    lang: 'en',
    nowMs: now
  });
  assert.equal(openModel.cardMode, 'epics');
  assert.equal(openModel.winShort, '6H SHIFT');
  assert.equal(openModel.epicSummary.slicesCount, 2);
  assert.equal(openModel.epicSummary.completedSlicesCount, 2);
  assert.equal(openModel.epicSummary.firstPassRatePct, 50);
  assert.ok(openModel.epicSummary.qaTaxUsd > 0);

  const openSvg = renderShareCardSvg(openModel);
  assert.ok(openSvg.includes('1ST-PASS QA'));
  assert.ok(openSvg.includes('EPICS &amp; SLICES · 6H SHIFT'));
  assert.ok(openSvg.includes('QA REWORK TAX · 6H SHIFT'));
  assert.ok(openSvg.includes('EPIC DELIVERY &amp; QA TAX'));
  assert.ok(openSvg.includes('secret-billing'));

  // Anonymize mode MUST scrub private epic names, slice names, custom shift labels, rig names & seat names
  const anonModel = buildShareCardModel({
    agents,
    rigFilter: 'secret-corp',
    ganttItems,
    windowKey: 'shift',
    cardMode: 'epics',
    activeShift,
    anonymize: true,
    lang: 'ru',
    nowMs: now
  });
  const anonSvg = renderShareCardSvg(anonModel);
  for (const secret of ['secret-corp', 'secret-billing', 'Internal Secret Shift', 'dev-owner', 'dev-coder4', 'dev-check']) {
    assert.equal(anonSvg.includes(secret), false, `anonymized SVG leaked "${secret}"`);
    assert.equal(anonModel.shareText.includes(secret), false, `anonymized shareText leaked "${secret}"`);
  }
  assert.ok(anonSvg.includes('epic-1'));
  assert.ok(anonSvg.includes('ТЕКУЩАЯ СМЕНА'));
  assert.ok(anonSvg.includes('ЭПИКИ И QA-НАЛОГ'));
  assert.ok(anonModel.shareText.includes('50% с 1-го прохода QA'));
});
