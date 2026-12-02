import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import * as RigDomain from '../openrig/assets/domain/index.js';
import * as RigOntology from '../openrig/assets/ontology/index.js';
import * as RadarView from '../openrig/assets/ui/radar-view.js';
import * as InspectorView from '../openrig/assets/ui/inspector-view.js';
import * as DemoFixtures from '../openrig/assets/demo/demo-fixtures.js';
import { buildUnifiedDecisionStream, filterDecisionStreamBySource } from '../openrig/assets/domain/decision-stream.js';
import { renderDecisionStreamHtml } from '../openrig/assets/ui/radar-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';

test('buildUnifiedDecisionStream fuses all 5 sources, deduplicates by execId, drops noise, and sorts newest first', () => {
  const tBase = Date.parse('2026-12-01T17:00:00.000Z');
  const stream = buildUnifiedDecisionStream({
    actionAudit: [
      {
        execId: 'act-1',
        actionId: 'answer_prompt_option',
        targetSeatId: 'dev-owner@streamdonation-pwa',
        payloadPreview: '2 Enter',
        executedAt: new Date(tBase + 60_000).toISOString(),
        verifiedAt: new Date(tBase + 65_000).toISOString(),
        postconditionStatus: 'verified',
        postconditionDetail: 'Вышел из NEEDS INPUT (working)'
      },
      {
        execId: 'act-scope-1',
        actionId: 'adjust_prompt_scope',
        targetSeatId: 'dev-check-devin@streamdonation-pwa',
        payloadPreview: 'Left',
        executedAt: new Date(tBase + 70_000).toISOString(),
        postconditionStatus: 'verified'
      }
    ],
    shiftEvents: [
      { kind: 'checkpoint', tsMs: tBase + 90_000, title: 'Telemetry checkpoint', detail: 'working=2' },
      { kind: 'seat_state', tsMs: tBase + 85_000, seatId: 'dev-coder@streamdonation-pwa', title: 'seat idle' },
      {
        kind: 'operator_action',
        tsMs: tBase + 65_000,
        rigId: 'streamdonation-pwa',
        seatId: 'dev-owner@streamdonation-pwa',
        title: 'answer_prompt_option → dev-owner',
        detail: 'duplicate of act-1',
        meta: { execId: 'act-1', actionId: 'answer_prompt_option', postconditionStatus: 'verified' }
      },
      {
        kind: 'ctx_event',
        tsMs: tBase + 40_000,
        rigId: '01M67K8ARXGTK4NFKC1C0NZP4X',
        seatId: 'dev-owner@streamdonation-pwa',
        title: 'dev-owner context compacted (67% → 25%)',
        detail: 'Reclaimed 42% context window.',
        severity: 'success'
      },
      {
        kind: 'guardrail',
        tsMs: tBase + 80_000,
        rigId: 'streamdonation-pwa',
        seatId: 'dev-coder@streamdonation-pwa',
        title: 'Auto-Consent approved npm test',
        detail: '1 Enter after 3s grace',
        severity: 'success'
      }
    ],
    ganttItems: [
      {
        id: 'qitem-noise',
        from: 'change-detector@streamdonation-pwa',
        to: 'dev-owner@streamdonation-pwa',
        state: 'done',
        summary: 'undelivered-wake stuck-sweep',
        endAt: new Date(tBase + 95_000).toISOString()
      },
      {
        id: 'qitem-qa-pass',
        from: 'dev-check-devin@streamdonation-pwa',
        to: 'dev-owner@streamdonation-pwa',
        state: 'done',
        slice: 'closeout-batch1',
        summary: 'GO: Batch 1 QA passed',
        resolution: 'Accepted with full build & smoke checks',
        endAt: new Date(tBase + 50_000).toISOString()
      }
    ],
    evaluations: {
      'seat:dev-coder@streamdonation-pwa': {
        evalId: 'eval-veto-1',
        scope: 'seat',
        targetId: 'dev-coder@streamdonation-pwa',
        highestTier: 'heuristic',
        riskLevel: 'destructive_block',
        vetoedByExpert: true,
        headline: 'Hard veto: git push --force blocked',
        evaluatedAt: new Date(tBase + 100_000).toISOString()
      }
    },
    tsvDecisions: [
      {
        rigId: 'streamdonation-pwa',
        dateFile: '2026-11-06',
        time: '05:08',
        slice: 'pwa-config',
        decision: 'Keep local facade',
        reason: 'ADR0011'
      }
    ],
    lang: 'ru'
  });

  // 6 unique decision entries: ai (+100s) > auto (+80s) > operator (+65s) > qa (+50s) > shift (+40s) > tsv (Nov 6)
  assert.equal(stream.length, 6);
  assert.deepEqual(stream.map(e => e.source), ['ai', 'auto', 'operator', 'qa', 'shift', 'tsv']);
  assert.equal(stream[2].execId, 'act-1');
  assert.equal(stream[3].qitemId, 'qitem-qa-pass');
  assert.equal(stream[4].rigId, 'streamdonation-pwa', 'ULID rigId is normalized from seatId suffix');

  // Rig scope filtering isolates only matching rig
  const otherRig = buildUnifiedDecisionStream({
    tsvDecisions: [
      { rigId: 'streamdonation-pwa', dateFile: '2026-11-06', time: '05:08', slice: 'a', decision: 'D1', reason: 'R1' },
      { rigId: 'rig-commander', dateFile: '2026-12-01', time: '12:00', slice: 'b', decision: 'D2', reason: 'R2' }
    ],
    rigFilter: 'rig-commander'
  });
  assert.equal(otherRig.length, 1);
  assert.equal(otherRig[0].decision || otherRig[0].title, 'D2');
});

test('renderDecisionStreamHtml collapses quietly when empty and renders escaped source-attributed cards in EN & RU', () => {
  for (const lang of ['en', 'ru']) {
    const td = (k, v) => tDeck(lang, k, v);
    const emptyHtml = renderDecisionStreamHtml([], { td });
    assert.match(emptyHtml, /class="decisions-stream-drawer is-empty"/);
    assert.doesNotMatch(emptyHtml, /\bopen\b/);
    assert.ok(emptyHtml.includes(td('radar.decisionsTitle')));

    const populatedHtml = renderDecisionStreamHtml([
      {
        id: 'q-1',
        qitemId: 'qitem-123',
        source: 'qa',
        title: '[QA] dev-check → dev-owner <script>',
        detail: 'Accepted with 0 fail',
        status: 'verified',
        statusIcon: '✓',
        timeLabel: '19:45'
      },
      {
        id: 'act-1',
        seatId: 'dev-owner@rig',
        source: 'operator',
        title: 'HITL approved · dev-owner',
        detail: '2 Enter',
        status: 'verified',
        statusIcon: '✓',
        timeLabel: '19:40'
      }
    ], { td });

    assert.match(populatedHtml, /id="decisionsStreamDrawer" open/);
    assert.ok(populatedHtml.includes(td('radar.decSrc.qa')));
    assert.ok(populatedHtml.includes(td('radar.decSrc.operator')));
    assert.ok(populatedHtml.includes(td('radar.decisionsAllDigest')));
    assert.match(populatedHtml, /openQueueItemContext/);
    assert.match(populatedHtml, /focusFromRadar/);
    assert.doesNotMatch(populatedHtml, /<script>/, 'untrusted title must be HTML-escaped');
  }
});

test('openrig/index.html renderWaitRadarAndDecisions runs cleanly against real LIVE_QITEMS and LIVE_GANTT without ReferenceError', async () => {
  const html = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const dom = new Map();
  const makeEl = (id) => {
    if (!dom.has(id)) {
      dom.set(id, {
        id, innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {},
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        setAttribute() {}, getAttribute: () => null
      });
    }
    return dom.get(id);
  };
  const sandbox = {
    console,
    location: { pathname: '/', search: '', protocol: 'http:', port: '7441', hostname: '127.0.0.1', origin: 'http://127.0.0.1:7441' },
    navigator: { language: 'ru' },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      addEventListener() {},
      getElementById: (id) => makeEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      documentElement: { lang: 'ru', dataset: {} },
      body: { classList: { toggle() {}, contains: () => false } }
    },
    addEventListener() {},
    requestAnimationFrame() {},
    setTimeout() {},
    clearTimeout() {},
    RadarView,
    ...RigDomain,
    ...RigOntology
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  sandbox.window.LIVE_GANTT = [{ id: 'qitem-qa-1', from: 'dev-check@rig', to: 'dev-owner@rig', state: 'done', slice: 's1', summary: 'QA pass', resolution: 'PASS', endAt: new Date().toISOString() }];
  assert.doesNotThrow(() => vm.runInContext('renderWaitRadarAndDecisions()', sandbox));
  assert.match(dom.get('decisionsListContainer').innerHTML, /id="decisionsStreamDrawer"/);
  assert.match(dom.get('decisionsListContainer').innerHTML, /qitem-qa-1/);
});

test('Slice 9 /demo Unified Decision Stream fuses OPERATOR, AUTO playbook, and DEMO_SHIFT_EVENTS cleanly', async () => {
  const html = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const dom = new Map();
  const makeEl = (id) => {
    if (!dom.has(id)) {
      dom.set(id, {
        id, innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {},
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        setAttribute() {}, getAttribute: () => null
      });
    }
    return dom.get(id);
  };
  const sandbox = {
    console,
    location: { pathname: '/demo', search: '', protocol: 'http:', port: '7441', hostname: '127.0.0.1', origin: 'http://127.0.0.1:7441' },
    navigator: { language: 'en' },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      addEventListener() {},
      getElementById: (id) => makeEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      documentElement: { lang: 'en', dataset: {} },
      body: { classList: { toggle() {}, contains: () => false } }
    },
    addEventListener() {},
    requestAnimationFrame() {},
    setTimeout() {},
    clearTimeout() {},
    RadarView,
    InspectorView,
    DemoFixtures,
    ...RigDomain,
    ...RigOntology
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  assert.doesNotThrow(() => vm.runInContext('deckLang = "en"; seedDemoOntologyState(); localizeDemoData("en"); renderWaitRadarAndDecisions()', sandbox));
  const decHtml = dom.get('decisionsListContainer').innerHTML;
  assert.match(decHtml, /id="decisionsStreamDrawer"/);
  assert.match(decHtml, /is-src-operator/);
  assert.match(decHtml, /is-src-auto/);
  assert.match(decHtml, /OPERATOR/);
  assert.match(decHtml, /AUTO/);
  assert.match(decHtml, /class="decisions-filter-row"/, 'multi-source /demo stream renders filter chip bar');
  assert.match(decHtml, /openGuardrailsModal\('auto-consent'\)/, 'AUTO card exposes Policy deep-link');
});

test('Slice 12 Decision Stream source filter chips, deep links, show-all toggle, and filtered empty reset work in EN & RU', () => {
  const sample = [
    { id: '1', source: 'operator', seatId: 'dev-owner@rig', title: 'HITL approved', detail: '2 Enter', status: 'verified', statusIcon: '✓', timeLabel: '12:05' },
    { id: '2', source: 'auto', seatId: 'dev-coder@rig', title: 'Auto-Consent approved npm test', detail: '3s grace', status: 'verified', statusIcon: '✓', timeLabel: '12:04' },
    { id: '3', source: 'qa', qitemId: 'q-99', title: 'QA PASS', detail: '0 fail', status: 'verified', statusIcon: '✓', timeLabel: '12:03' },
    { id: '4', source: 'ai', seatId: 'dev-coder@rig', title: 'VETO · dev-coder', detail: 'git push --force', status: 'failed', statusIcon: '✕', timeLabel: '12:02' },
    { id: '5', source: 'qa', qitemId: 'q-98', title: 'QA PASS 2', detail: 'green', status: 'verified', statusIcon: '✓', timeLabel: '12:01' },
    { id: '6', source: 'qa', qitemId: 'q-97', title: 'QA PASS 3', detail: 'green', status: 'verified', statusIcon: '✓', timeLabel: '12:00' }
  ];

  const scoped = filterDecisionStreamBySource(sample, 'auto');
  assert.equal(scoped.items.length, 1);
  assert.equal(scoped.counts.all, 6);
  assert.equal(scoped.counts.qa, 3);
  assert.equal(scoped.distinctSources, 4);

  for (const lang of ['en', 'ru']) {
    const td = (k, v) => tDeck(lang, k, v);
    const htmlAll = renderDecisionStreamHtml(sample, { td, limit: 5, sourceFilter: 'all', showAll: false });
    assert.ok(htmlAll.includes('data-dec-filter="operator"'));
    assert.ok(htmlAll.includes('data-dec-filter="auto"'));
    assert.ok(htmlAll.includes('data-dec-filter="qa"'));
    assert.ok(htmlAll.includes('data-dec-filter="ai"'));
    assert.ok(htmlAll.includes(td('radar.decPolicyLink')));
    assert.ok(htmlAll.includes(td('radar.decEvalLink')));
    assert.ok(htmlAll.includes(td('radar.decShowMore', { n: 6 })));

    const htmlShowAll = renderDecisionStreamHtml(sample, { td, limit: 5, sourceFilter: 'all', showAll: true });
    assert.ok(htmlShowAll.includes(td('radar.decShowLess')));
    assert.ok(htmlShowAll.includes('QA PASS 3'));

    const htmlAuto = renderDecisionStreamHtml(sample, { td, limit: 5, sourceFilter: 'auto' });
    assert.ok(htmlAuto.includes('Auto-Consent approved npm test'));
    assert.ok(!htmlAuto.includes('QA PASS 2'));
    assert.ok(htmlAuto.includes('1/6'));

    const htmlEmptyFilter = renderDecisionStreamHtml([sample[0]], { td, sourceFilter: 'ai' });
    assert.ok(htmlEmptyFilter.includes(td('radar.decEmptyFiltered')));
    assert.ok(htmlEmptyFilter.includes(td('radar.decResetFilter')));
  }
});
