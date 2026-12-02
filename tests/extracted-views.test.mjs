import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShiftDigest } from '../openrig/assets/domain/shift-digest.js';
import { renderShiftDigestModalHtml } from '../openrig/assets/ui/shift-digest-view.js';
import { renderFleetAdvisorModalView, renderFleetWorktreesTabHtml } from '../openrig/assets/ui/fleet-advisor-view.js';
import {
  DEMO_ROLES_I18N,
  buildUniversalTmuxPresetData,
  buildDemoGitWorkspaces,
  buildDemoActionRecords,
  buildDemoShiftEvents,
  buildDemoOpenQueue,
  buildDemoTerminalCapture,
  buildDemoEvalVerdict
} from '../openrig/assets/demo/demo-fixtures.js';

test('shift-digest-view: renders Epics, slice cross-filter banner, and escapes untrusted titles', () => {
  const nowMs = Date.parse('2026-12-02T18:00:00.000Z');
  const digest = buildShiftDigest({
    windowHours: 8,
    nowMs,
    events: [
      {
        ts: new Date(nowMs - 30 * 60000).toISOString(),
        tsMs: nowMs - 30 * 60000,
        kind: 'slice_milestone',
        severity: 'success',
        rigId: 'core',
        seatId: 'dev-coder@core',
        title: `Slice closed: <img src=x onerror=alert(1)>`,
        detail: 'Done',
        meta: { slice: 'trex-pay-t1', milestone: 'closed' }
      }
    ],
    ganttItems: [
      { slice: 'trex-pay-t1', state: 'done', from: 'dev-coder@core', to: 'dev-check@core', endAt: new Date(nowMs - 20 * 60000).toISOString(), summary: 'Accepted' },
      { slice: 'trex-pay-t2', state: 'in-progress', from: 'dev-owner@core', to: 'dev-coder@core', endAt: new Date(nowMs - 10 * 60000).toISOString(), summary: 'Working' }
    ]
  });

  const html = renderShiftDigestModalHtml(digest, {
    lang: 'en',
    activeDigestWindow: 8,
    activeDigestFilter: 'all',
    activeDigestSliceFilter: 'trex-pay-t1'
  });

  assert.match(html, /digest-epic-card/);
  assert.match(html, /trex-pay/);
  assert.match(html, /digest-slice-filter-banner/);
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/, 'must escape untrusted event title');
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('fleet-advisor-view: renders Health, Quality, Topology (honest WWR) and Worktrees while neutralizing XSS seat IDs', () => {
  const nowMs = Date.parse('2026-12-02T18:00:00.000Z');
  const evilSeatId = `dev-coder'"><script>alert(1)</script>@core`;
  const agents = [
    { id: evilSeatId, shortName: `dev-coder'<b>x</b>`, role: 'Coder <i>A</i>', harness: 'codex', model: 'gpt-5', ctxPct: 72, assignedWorkCount: 2, callsIn: 5, reworkHistory: [1, 2] },
    { id: 'dev-idle@core', shortName: 'dev-idle', role: 'Verifier', harness: 'claude-code', model: 'sonnet', ctxPct: 18, assignedWorkCount: 0, callsIn: 0 }
  ];

  // Health view with provider contracts
  const healthView = renderFleetAdvisorModalView({
    lang: 'en',
    activeFleetView: 'health',
    agents,
    isOfflineDemo: true,
    intel: { healthScore: 88, counts: { total: 0, p0: 0, p1: 0, p2: 0, p3: 0 }, allFindings: [] }
  });
  assert.equal(healthView.scoreText, '88%');
  assert.match(healthView.html, /provider-contracts-card/);

  // Quality tab: untrusted seatId must stay escaped in data-seat, never interpolated raw into JS onclick
  const qualityView = renderFleetAdvisorModalView({
    lang: 'en',
    activeFleetView: 'advisor',
    activeFleetTab: 'quality',
    agents
  });
  assert.doesNotMatch(qualityView.html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(qualityView.html, /selectAgent\('/, 'must use data-seat instead of inline JS string interpolation');
  assert.match(qualityView.html, /data-seat="dev-coder&#39;&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;@core"/);

  // Topology tab: honest measured WWR vs '—' (no samples) — never hardcoded 1.9 / ~18m
  const topoView = renderFleetAdvisorModalView({
    lang: 'en',
    activeFleetView: 'advisor',
    activeFleetTab: 'topology',
    agents,
    nowMs,
    ganttSpans: [
      {
        to: evilSeatId,
        createdAt: new Date(nowMs - 40 * 60000).toISOString(),
        claimedAt: new Date(nowMs - 20 * 60000).toISOString(), // 20m wait
        endAt: new Date(nowMs - 10 * 60000).toISOString()      // 10m work -> WWR = 2.00
      }
    ]
  });
  assert.match(topoView.html, /2\.00/);
  assert.match(topoView.html, /20 m/);
  assert.match(topoView.html, /BOTTLENECK/);
  assert.match(topoView.html, /NO SAMPLES/);
  assert.doesNotMatch(topoView.html, /~18 мин/);

  // Worktrees tab
  const wtHtml = renderFleetWorktreesTabHtml({
    workspaces: [{ dirName: 'core-wt', repoKey: 'demo/core', branch: 'dev', isWorktree: true, dirtyCount: 1, insertions: 10, deletions: 2, unmergedCount: 0, seatIds: [evilSeatId] }],
    conflicts: [],
    sharedWriteHazards: []
  }, { lang: 'en' });
  assert.match(wtHtml, /core-wt/);
  assert.doesNotMatch(wtHtml, /<script>alert\(1\)<\/script>/);
});

test('demo-fixtures: maintains EN/RU parity for DEMO_ROLES_I18N and builds valid preset, queue, shift & eval payloads', () => {
  assert.deepEqual(Object.keys(DEMO_ROLES_I18N.en).sort(), Object.keys(DEMO_ROLES_I18N.ru).sort());

  const uniEn = buildUniversalTmuxPresetData('en');
  const uniRu = buildUniversalTmuxPresetData('ru');
  assert.equal(uniEn.agents.length, 4);
  assert.equal(uniRu.agents.length, 4);

  assert.equal(buildDemoGitWorkspaces('universal').length, 4);
  assert.equal(buildDemoGitWorkspaces('openrig').length, 4);
  assert.equal(buildDemoActionRecords('openrig').length, 4);
  assert.equal(buildDemoActionRecords('universal').length, 0);

  const shiftEvs = buildDemoShiftEvents();
  assert.ok(shiftEvs.some(e => e.kind === 'slice_milestone'));
  assert.equal(buildDemoOpenQueue().length, 6);

  const cap = buildDemoTerminalCapture('dev-check@core-platform', { lang: 'en' });
  assert.match(cap, /PERMISSION PROMPT \(HITL\)/);

  const veto = buildDemoEvalVerdict('seat', 'dev-check@core-platform', 'system1', { lang: 'en' });
  assert.equal(veto.vetoedByExpert, true);
  assert.equal(veto.riskLevel, 'destructive_block');

  const s2 = buildDemoEvalVerdict('slice', 'moderation-single-writer', 'system2', { lang: 'ru' });
  assert.equal(s2.highestTier, 'system2');
  assert.ok(s2.hypothesesChecked.length >= 2);
});
