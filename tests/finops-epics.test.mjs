import test from 'node:test';
import assert from 'node:assert/strict';

import { computeEpicSliceFinOps } from '../openrig/assets/domain/finops.js';
import { buildShiftDigest, formatShiftDigestMarkdown } from '../openrig/assets/domain/shift-digest.js';
import { renderFleetAdvisorModalView } from '../openrig/assets/ui/fleet-advisor-view.js';
import { renderShiftDigestModalHtml } from '../openrig/assets/ui/shift-digest-view.js';

const NOW = Date.parse('2026-12-02T20:00:00.000Z');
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

test('computeEpicSliceFinOps: conserves seat spend and separates Build, 1st QA, and QA Rework Tax', () => {
  const agents = [
    { id: 'dev-coder@core', usage: { estUsd: 10.0, totalTokens: 1_000_000 } },
    { id: 'dev-check@core', usage: { estUsd: 4.0, totalTokens: 400_000 } },
    { id: 'dev-owner@core', usage: { estUsd: 2.0, totalTokens: 200_000 } },
    { id: 'operator-agent@core', usage: { estUsd: 3.0, totalTokens: 300_000 } } // no slice spans -> unattributed overhead
  ];

  // Slice A (elb-001): 1 QA round + owner accept -> 0 QA tax, passedFirstTry = true
  //   coder: 60m (build), check: 20m (1st QA), owner: 10m (accept -> build)
  // Slice B (elb-002): 2 QA rounds + 1 coder fix -> QA tax on fix (40m coder) + 2nd QA (20m check)
  //   coder: 60m build + 40m rework = 100m; check: 20m 1st QA + 20m 2nd QA = 40m
  // Total coder weight = 60 + 60 + 40 = 160m ($10.00 -> $3.75 build A, $3.75 build B, $2.50 tax B)
  // Total check weight = 20 + 20 + 20 = 60m ($4.00 -> $1.333 each)
  // Total owner weight = 10m ($2.00 -> $2.00 build A)
  const ganttItems = [
    mkSpan('s1', 'elb-001', 'dev-owner@core', 'dev-coder@core', 300, 240),
    mkSpan('s2', 'elb-001', 'dev-coder@core', 'dev-check@core', 238, 218),
    mkSpan('s3', 'elb-001', 'dev-check@core', 'dev-owner@core', 216, 206),

    mkSpan('s4', 'elb-002', 'dev-owner@core', 'dev-coder@core', 200, 140),
    mkSpan('s5', 'elb-002', 'dev-coder@core', 'dev-check@core', 138, 118),
    mkSpan('s6', 'elb-002', 'dev-check@core', 'dev-coder@core', 116, 76),
    mkSpan('s7', 'elb-002', 'dev-coder@core', 'dev-check@core', 74, 54)
  ];

  const report = computeEpicSliceFinOps({
    agents,
    ganttItems,
    windowKey: 'h24',
    nowMs: NOW
  });

  // Conservation invariant: fleet $19.00 = $16.00 attributed + $3.00 unattributed
  assert.equal(report.totals.fleetApiEqUsd, 19);
  assert.equal(report.totals.attributedUsd, 16);
  assert.equal(report.totals.unattributedUsd, 3);

  const sA = report.bySlice['elb-001'];
  assert.equal(sA.epic, 'elb');
  assert.equal(sA.qaRounds, 1);
  assert.equal(sA.reworkLoops, 0);
  assert.equal(sA.passedFirstTry, true);
  assert.equal(sA.qaTaxUsd, 0);
  assert.equal(sA.buildUsd, 5.75); // $3.75 coder + $2.00 owner
  assert.equal(sA.firstPassQaUsd, 1.33);

  const sB = report.bySlice['elb-002'];
  assert.equal(sB.epic, 'elb');
  assert.equal(sB.qaRounds, 2);
  assert.equal(sB.reworkLoops, 1);
  assert.equal(sB.passedFirstTry, false);
  assert.equal(sB.buildUsd, 3.75);
  assert.equal(sB.firstPassQaUsd, 1.33);
  assert.equal(sB.qaTaxUsd, 3.83); // $2.50 coder fix + $1.333 2nd QA
  assert.equal(sB.qaTaxPct, 43);

  // Epic rollup
  assert.equal(report.epics.length, 1);
  const ep = report.byEpic.elb;
  assert.equal(ep.totalUsd, 16);
  assert.equal(ep.qaTaxUsd, 3.83);
  assert.equal(ep.firstPassSlicesCount, 1);
  assert.equal(ep.qaMeasuredSlicesCount, 2);
  assert.equal(ep.firstPassRatePct, 50);
  assert.equal(report.totals.highestTaxSlice.slice, 'elb-002');
});

test('computeEpicSliceFinOps: post-QA coder fix counts as QA tax even before 2nd QA starts; noMeter stays honest', () => {
  const agents = [
    { id: 'dev-coder@core', usage: { estUsd: 6.0, totalTokens: 600_000 } },
    { id: 'dev-check@core', usage: { estUsd: 2.0, totalTokens: 200_000 } }
  ];
  const ganttItems = [
    mkSpan('p1', 'alpha-fix', 'dev-owner@core', 'dev-coder@core', 180, 120), // 60m build ($3)
    mkSpan('p2', 'alpha-fix', 'dev-coder@core', 'dev-check@core', 118, 98),  // 20m 1st QA ($2)
    mkSpan('p3', 'alpha-fix', 'dev-check@core', 'dev-coder@core', 60, null, 'in-progress'), // 60m post-QA fix ($3)
    mkSpan('u1', 'unmetered-slice', 'dev-owner@other', 'dev-bot@other', 50, 20)
  ];

  // Duplicate p3 in openQueueItems must be deduplicated
  const openQueueItems = [
    { qitemId: 'p3', tags: ['slice:alpha-fix'], sourceSession: 'dev-check@core', destinationSession: 'dev-coder@core', state: 'in-progress', tsCreated: new Date(NOW - 60 * min).toISOString() }
  ];

  const report = computeEpicSliceFinOps({ agents, ganttItems, openQueueItems, windowKey: 'h24', nowMs: NOW });
  const alpha = report.bySlice['alpha-fix'];
  assert.equal(alpha.qaRounds, 1);
  assert.equal(alpha.reworkLoops, 1);
  assert.equal(alpha.passedFirstTry, false);
  assert.equal(alpha.buildUsd, 3);
  assert.equal(alpha.firstPassQaUsd, 2);
  assert.equal(alpha.qaTaxUsd, 3);

  const unmetered = report.bySlice['unmetered-slice'];
  assert.equal(unmetered.hasMeter, false);
  assert.equal(unmetered.totalUsd, 0);
});

test('Shift Digest & Markdown include per-epic and per-slice FinOps cost and QA tax', () => {
  const seatUsage = {
    'dev-coder@core': { estUsd: 8.0, totalTokens: 800_000 },
    'dev-check@core': { estUsd: 4.0, totalTokens: 400_000 }
  };
  const ganttItems = [
    mkSpan('m1', 'pay-retry', 'dev-owner@core', 'dev-coder@core', 160, 120),
    mkSpan('m2', 'pay-retry', 'dev-coder@core', 'dev-check@core', 115, 95),
    mkSpan('m3', 'pay-retry', 'dev-check@core', 'dev-coder@core', 90, 50),
    mkSpan('m4', 'pay-retry', 'dev-coder@core', 'dev-check@core', 45, 25)
  ];

  const digest = buildShiftDigest({
    windowHours: 8,
    nowMs: NOW,
    ganttItems,
    seatUsage
  });

  assert.ok(digest.finopsSummary);
  assert.equal(digest.finopsSummary.attributedUsd, 12);
  assert.equal(digest.finopsSummary.qaTaxUsd, 6);
  assert.equal(digest.epicRollups.length, 1);
  assert.equal(digest.epicRollups[0].estUsd, 12);
  assert.equal(digest.epicRollups[0].qaTaxUsd, 6);
  assert.equal(digest.epicRollups[0].qaTaxPct, 50);

  const md = formatShiftDigestMarkdown(digest, 'ru');
  assert.ok(md.includes('~$12.00'));
  assert.ok(md.includes('QA-налог ~$6.00 / 50%'));

  const modalHtml = renderShiftDigestModalHtml(digest, { lang: 'ru' });
  assert.ok(modalHtml.includes('digest-epic-cost'));
  assert.ok(modalHtml.includes('digest-epic-qatax'));
  assert.ok(modalHtml.includes('digest-slice-cost'));
});

test('FleetAdvisorView budget tab renders Epic/Slice economics, QA-tax filter, and escapes untrusted names', () => {
  const agents = [
    { id: 'dev-coder@core', shortName: 'dev-coder', usage: { estUsd: 5.0, totalTokens: 500_000 } },
    { id: 'dev-check@core', shortName: 'dev-check', usage: { estUsd: 2.0, totalTokens: 200_000 } }
  ];
  const ganttSpans = [
    mkSpan('x1', '<img src=x onerror=alert(1)>', 'dev-owner@core', 'dev-coder@core', 150, 120, 'done', { epic: '<b>evil</b>' }),
    mkSpan('x2', '<img src=x onerror=alert(1)>', 'dev-coder@core', 'dev-check@core', 115, 95, 'done', { epic: '<b>evil</b>' }),
    mkSpan('x3', '<img src=x onerror=alert(1)>', 'dev-check@core', 'dev-coder@core', 90, 60, 'done', { epic: '<b>evil</b>' }),
    mkSpan('x4', '<img src=x onerror=alert(1)>', 'dev-coder@core', 'dev-check@core', 55, 35, 'done', { epic: '<b>evil</b>' }),
    mkSpan('c1', 'clean-slice', 'dev-owner@core', 'dev-coder@core', 30, 10, 'done', { epic: 'clean-epic' })
  ];

  const allView = renderFleetAdvisorModalView({
    lang: 'ru',
    activeFleetView: 'advisor',
    activeFleetTab: 'budget',
    agents,
    ganttSpans,
    finopsOnlyQaTax: false,
    nowMs: NOW
  });
  assert.ok(allView.html.includes('finops-epics-section'));
  assert.ok(allView.html.includes('finops-top-tax-banner'));
  assert.ok(allView.html.includes('clean-epic'));
  assert.equal(allView.html.includes('<img src=x'), false, 'Slice name must be HTML-escaped');
  assert.equal(allView.html.includes('<b>evil</b>'), false, 'Epic name must be HTML-escaped');

  const taxOnlyView = renderFleetAdvisorModalView({
    lang: 'ru',
    activeFleetView: 'advisor',
    activeFleetTab: 'budget',
    agents,
    ganttSpans,
    finopsOnlyQaTax: true,
    nowMs: NOW
  });
  assert.equal(taxOnlyView.html.includes('clean-epic'), false, 'QA-tax filter hides zero-tax epics');
  assert.ok(taxOnlyView.html.includes('&lt;b&gt;evil&lt;/b&gt;'));
});
