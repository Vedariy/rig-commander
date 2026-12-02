import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import * as RigDomain from '../openrig/assets/domain/index.js';
import * as RigOntology from '../openrig/assets/ontology/index.js';
import {
  tDeck,
  splitSeatAndFleetFindings,
  computeBlastRadius,
  classifyInspectorLifecycleState,
  buildSeatTruthEvidence,
  buildExecutiveVerdict,
  evaluateHitlSnapshotGuard,
  scopeQueueEnvelopes,
  classifyQaScorecards,
  sortGitWorktreeFiles
} from '../openrig/assets/domain/index.js';
import * as InspectorView from '../openrig/assets/ui/inspector-view.js';
const {
  renderHarnessQuickKeys,
  renderInspectorAndScorecards,
  renderInteractivePromptOptionsHtml,
  renderSeatDiagnosisHtml,
  renderSeatGitWorktreeHtml
} = InspectorView;

const entities = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => entities[c]);

function baseCtx(lang = 'ru') {
  return {
    deckLang: lang,
    td: (key, values) => tDeck(lang, key, values),
    escapeHtml,
    shortSeat: (id) => String(id || '').split('@')[0],
    getNodeDisplayTitle: (a) => a.shortName || String(a.id || '').split('@')[0],
    resolveSeatIdByShort: () => null,
    ageLabel: () => '16m',
    formatEnvelopeClock: () => '18:01',
    formatRoleForRig: (r) => r || 'Role',
    renderStateIndicatorHtml: () => '<span>IDLE</span>',
    getControlLockAttrs: () => '',
    renderEvaluatorVerdictCardHtml: () => '',
    isEvalRunning: () => false,
    CMD_COPY_LABEL_HTML: '<span class="cmd-copy-label">Cmd 📋</span>',
    lastScreenBySeat: {},
    liveScreenCapture: '',
    queueItems: [],
    openQueue: [],
    ganttRows: [],
    activeInspectorTab: 'rules',
    tmuxStreamConnected: false,
    tmuxStreamSeat: '',
    autoFollow: true,
    inspectorRefOpen: false,
    currentRigFilter: 'all',
    expandedQueueEnvelopes: new Set()
  };
}

function makeStickyDom() {
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) {
      const attrs = new Map();
      const classes = new Set();
      els.set(id, {
        id,
        hidden: false,
        innerHTML: '',
        textContent: '',
        title: '',
        dataset: { seat: '' },
        style: {},
        className: '',
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          toggle: (c, f) => {
            const on = f === undefined ? !classes.has(c) : Boolean(f);
            if (on) classes.add(c); else classes.delete(c);
            return on;
          },
          contains: (c) => classes.has(c)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) ?? null
      });
    }
    return els.get(id);
  };
  const doc = {
    getElementById: (id) => (id === 'inspectorBoxCard' ? null : getEl(id)),
    querySelectorAll: () => []
  };
  return { doc, getEl };
}

test('pure inspector-model separates 7 lifecycle states, 4 truth proofs, watchdog stale notice, and 4-stage fresh-session recovery', () => {
  const queuedButIdle = { id: 'coder@rig-a', state: 'idle', assignedWorkCount: 2, ctxPct: 40 };
  assert.equal(
    classifyInspectorLifecycleState(queuedButIdle, {}),
    'assigned',
    'Queue assignment alone must never report working'
  );
  assert.equal(
    classifyInspectorLifecycleState({ id: 'coder@rig-a', state: 'working' }, {}),
    'working'
  );
  assert.equal(
    classifyInspectorLifecycleState({ id: 'coder@rig-a', state: 'idle' }, { telemetryOffline: true }),
    'blind'
  );

  const watchdogScreen = "Context watch 01M6 can't read dev-owner@pwa's context use (its last sample is 10 or more minutes old)";
  const staleTruth = buildSeatTruthEvidence(
    { id: 'dev-owner@pwa', harness: 'codex', model: 'gpt-5-codex', state: 'idle' },
    { lang: 'en', screenText: watchdogScreen }
  );
  assert.equal(staleTruth.seat.status, 'ok');
  assert.equal(staleTruth.process.status, 'ok');
  assert.equal(staleTruth.telemetry.status, 'warn');
  assert.equal(staleTruth.staleSample, true);

  // Fresh low-context session after prior compactions flags warn_new instead of green "recovered"
  const restartedTruth = buildSeatTruthEvidence(
    { id: 'dev-coder2@rig-a', harness: 'codex', model: 'gpt-5-codex', state: 'idle', ctxPct: 4, compactionsCount: 3, assignedWorkCount: 1 },
    { lang: 'ru' }
  );
  assert.ok(restartedTruth.recovery);
  assert.equal(restartedTruth.recovery.processStarted, 'done');
  assert.equal(restartedTruth.recovery.agentReady, 'done');
  assert.equal(restartedTruth.recovery.sessionContinuity, 'warn_new');
  assert.equal(restartedTruth.recovery.obligationsRebound, 'pending');
});

test('splitSeatAndFleetFindings keeps seat issues primary and routes QUEUE_ZOMBIE_STORM to quiet fleet Radar hint', () => {
  const seatId = 'dev-owner@pwa';
  const findings = [
    {
      code: 'QUEUE_ZOMBIE_STORM',
      severity: 'p1_high',
      shortTitle: 'Queue storm (4 opgate)',
      title: '🧟 Queue zombie storm',
      metrics: { affectedSeats: [seatId] },
      actionPlan: { kind: 'open_hygiene_crash_cart', actionId: 'hygiene-plan-queue' }
    },
    {
      id: 'git-behind',
      severity: 'p2_warn',
      title: 'Behind upstream by 52 commits',
      actionPlan: { seatTarget: seatId }
    }
  ];

  const split = splitSeatAndFleetFindings(findings, seatId);
  assert.equal(split.seatFindings.length, 1);
  assert.equal(split.seatFindings[0].id, 'git-behind');
  assert.equal(split.fleetFindings.length, 1);
  assert.equal(split.fleetFindings[0].code, 'QUEUE_ZOMBIE_STORM');

  const ctx = baseCtx('en');
  ctx.intelligence = { allFindings: findings };
  const diagHtml = renderSeatDiagnosisHtml(ctx, { id: seatId, state: 'idle', harness: 'codex' });
  assert.match(diagHtml, /Behind upstream by 52 commits/);
  assert.match(diagHtml, /class="insp-fleet-hint-row"/);
  assert.doesNotMatch(diagHtml, /diag-title[^>]*>[^<]*Queue zombie storm/);
});

test('Executive Verdict surfaces explicit "Do not intervene" during active hot-context work and computes Blast Radius', () => {
  const owner = { id: 'owner@rig-a', state: 'working', ctxPct: 84 };
  const queue = [
    { id: 'q1', from: 'coder@rig-a', to: 'owner@rig-a', state: 'in-progress', summary: 'Review patch' }
  ];
  const br = computeBlastRadius(owner, queue, []);
  assert.deepEqual(br.blockingSeats, ['coder@rig-a']);

  for (const lang of ['en', 'ru']) {
    const v = buildExecutiveVerdict(owner, {
      lang,
      lifecycleState: 'working',
      blastRadius: br
    });
    assert.equal(v.doNotIntervene, true);
    assert.match(v.decision, lang === 'en' ? /Do not interrupt now/ : /Не вмешиваться сейчас/);
  }
});

test('Sticky 3-Lens Inspector renders non-duplicated header, honest Queue clicks (zero card-level copyCmd), and honest n=1 QA sample confidence', () => {
  const agents = [
    {
      id: 'dev-owner@pwa',
      shortName: 'dev-owner',
      role: 'Architect',
      state: 'idle',
      harness: 'codex',
      model: 'gpt-5-codex',
      ctxPct: 51,
      ctxUsedTokens: 242000,
      ctxWindowSize: 475000,
      icon: '🏛️',
      cwd: 'pwa',
      git: {
        branch: 'dev',
        isSharedCheckout: true,
        sharedWithSeats: ['dev-coder3@pwa'],
        dirtyCount: 8,
        conflictFilesCount: 0,
        files: ['.prettierignore', 'README.md', 'devProxy.ts', 'config/settings.js']
      }
    },
    {
      id: 'dev-coder3@pwa',
      shortName: 'dev-coder3',
      role: 'Coder',
      state: 'working',
      harness: 'codex',
      model: 'gpt-5-codex',
      ctxPct: 29,
      ctxWindowSize: 200000,
      icon: '💻',
      cwd: 'pwa',
      reworkHistory: [1],
      reworkAvg: 1,
      firstPassPct: '100%',
      callsIn: 10,
      callsOut: 8
    },
    {
      id: 'dev-coder@pwa',
      shortName: 'dev-coder',
      role: 'Coder',
      state: 'idle',
      harness: 'codex',
      model: 'gpt-5-codex',
      ctxPct: 40,
      ctxWindowSize: 200000,
      icon: '💻',
      cwd: 'pwa',
      reworkHistory: [3, 1, 1, 1, 1, 1],
      reworkAvg: 1.3,
      firstPassPct: '83%',
      callsIn: 25,
      callsOut: 24
    }
  ];

  const queueItems = [
    { id: 'qitem-single-1111', from: 'dev-owner@pwa', to: 'operator@kernel', state: 'blocked (parked)', color: '#f59e0b', slice: 'payments', summary: 'Single event item without Gantt history' },
    { id: 'qitem-other-2222', from: 'dev-coder@rig-b', to: 'dev-check@rig-b', state: 'pending', color: '#38bdf8', slice: 'other', summary: 'Unrelated rig item' }
  ];

  for (const lang of ['ru', 'en']) {
    const { doc, getEl } = makeStickyDom();
    const ctx = {
      ...baseCtx(lang),
      agents,
      queueItems,
      selectedAgentId: 'dev-owner@pwa',
      useStickyInspectorChrome: true,
      inspectorLens: 'queue',
      inspectorQueueScope: 'seat',
      inspectorQaScope: 'rig'
    };
    renderInspectorAndScorecards(doc, ctx, true);

    // 1. Sticky chrome populated; duplicate inline .insp-identity-row omitted from #nodeInspector
    assert.match(getEl('inspStickySeatSummary').innerHTML, /insp-truth-bar-btn/);
    assert.doesNotMatch(getEl('nodeInspector').innerHTML, /class="insp-identity-row"/);

    // 2. Lens visibility: Queue pane shown, Agent & QA panes hidden
    assert.equal(getEl('inspLensQueue').hidden, false);
    assert.equal(getEl('inspLensAgent').hidden, true);
    assert.equal(getEl('inspLensQa').hidden, true);
    assert.match(getEl('inspLensBar').innerHTML, /1\/2/);

    // 3. Queue card body NEVER has onclick="copyCmd(...)"; only explicit Cmd button copies
    const qHtml = getEl('queuePacketsList').innerHTML;
    assert.ok(qHtml.includes('Single event item without Gantt history'));
    assert.ok(!qHtml.includes('Unrelated rig item'), 'Seat scope filters out unrelated rigs');
    assert.doesNotMatch(qHtml, /class="insp-stat[^"]*"[^>]*onclick="copyCmd/);
    assert.match(qHtml, /onclick="toggleQueueEnvelope\(this\.dataset\.envelope\)"/);

    // 4. QA n=1 coder shows insufficient data instead of false 100%, and 3-rnd coder links to envelope when matched
    const qaHtml = getEl('coderScorecards').innerHTML;
    assert.ok(qaHtml.includes(tDeck(lang, 'insp.qaInsufficient')));
    assert.doesNotMatch(qaHtml, /100% \(1\/1\)/);

    // 5. Git worktree prioritizes code files ahead of .prettierignore and highlights active shared neighbor
    const gitHtml = renderSeatGitWorktreeHtml(ctx, agents[0]);
    assert.ok(gitHtml.indexOf('data-file="devProxy.ts"') < gitHtml.indexOf('data-file=".prettierignore"'));
    assert.match(gitHtml, /dev-coder3/);
    assert.ok(gitHtml.includes(tDeck(lang, 'insp.gitSharedBoundary', { n: 2 })));
  }

  // Pure sortGitWorktreeFiles keeps conflict files strictly first
  const sorted = sortGitWorktreeFiles({
    conflictFiles: ['README.md'],
    files: ['.prettierignore', 'src/app.js', 'README.md']
  });
  assert.equal(sorted[0], 'README.md');
  assert.equal(sorted[1], 'src/app.js');

  // Context >= 50% exposes calm inline /compact button right on the Context Pulse Strip (and in contextual actions)
  const { doc: cDoc, getEl: getCEl } = makeStickyDom();
  renderInspectorAndScorecards(cDoc, {
    ...baseCtx('ru'),
    agents: [agents[0]], // 51% context, codex
    queueItems: [],
    selectedAgentId: 'dev-owner@pwa',
    useStickyInspectorChrome: true
  }, true);
  assert.match(getCEl('nodeInspector').innerHTML, /id="inspCtxQuickCompactSlot"[\s\S]*data-action-id="compact_context"[^>]*data-payload="\/compact"/);
});

test('HITL stale/shift guards, /new continuity guard, degraded evaluator pill, and seat breadcrumb back-stack work end-to-end', async () => {
  const prompt = 'Requesting permission for:\n  npm test\nRun this command?\n> 1. Yes, allow once\n  2. No, cancel';
  const now = Date.now();
  const staleGuard = evaluateHitlSnapshotGuard(prompt, { capturedAtMs: now - 45_000, shiftGuardUntilMs: 0 }, { nowMs: now, isLive: true });
  assert.equal(staleGuard.stale, true);

  const staleCtx = {
    ...baseCtx('en'),
    isLive: true,
    captureMetaBySeat: { 'qa@rig': { capturedAtMs: Date.now() - 45_000, shiftGuardUntilMs: 0 } }
  };
  const staleHitlHtml = renderInteractivePromptOptionsHtml(staleCtx, 'qa@rig', prompt);
  assert.match(staleHitlHtml, /hitl-guard-banner is-stale/);
  assert.match(staleHitlHtml, /data-key="1 Enter"[^>]* disabled/);

  // /new guard renders inline confirmation when pendingNewGuardSeat matches
  const qkHtml = renderHarnessQuickKeys({ ...baseCtx('ru'), pendingNewGuardSeat: 'qa@rig' }, { id: 'qa@rig', harness: 'codex' });
  assert.match(qkHtml, /id="inspNewSessionGuard"/);
  assert.match(qkHtml, /data-confirmed-new="1"/);

  // VM verification on real openrig/index.html: /new interception, pivot back-stack, and degraded evaluator badge suppression
  const html = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const sent = [];
  const sandbox = {
    console,
    location: { pathname: '/demo', search: '', protocol: 'http:', port: '7440', hostname: '127.0.0.1' },
    navigator: { language: 'en' },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      addEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { toggle() {}, contains: () => false } }
    },
    addEventListener() {},
    requestAnimationFrame() {},
    setTimeout() {},
    clearTimeout() {},
    CONTEXT_WARN_PCT: 65,
    CONTEXT_CRIT_PCT: 75,
    InspectorView,
    ...RigDomain,
    ...RigOntology
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  sandbox.sendTerminalRaw = (seatId, payload) => sent.push({ seatId, payload });
  vm.runInContext('renderInspectorAndScorecards = renderWaitRadarAndDecisions = renderTopology = fetchTerminalCapture = () => {}', sandbox);

  // 1st click on /new or /clear arms pendingNewGuardSeat with 0 tmux writes; confirmed click dispatches exact payload
  const unconfirmedAttrs = { 'data-action-id': 'manual_new', 'data-transport': 'tmux_raw', 'data-seat': 'dev-check@core-platform', 'data-payload': '/new' };
  sandbox.__newBtn = { disabled: false, getAttribute: (k) => unconfirmedAttrs[k] || '' };
  vm.runInContext('dispatchOntologyAction(__newBtn)', sandbox);
  assert.equal(sent.length, 0);
  assert.equal(vm.runInContext('pendingNewGuardSeat', sandbox), 'dev-check@core-platform');
  assert.equal(vm.runInContext('pendingNewGuardPayload', sandbox), '/new');

  const confirmedAttrs = { ...unconfirmedAttrs, 'data-confirmed-new': '1' };
  sandbox.__confirmBtn = { disabled: false, getAttribute: (k) => confirmedAttrs[k] || '' };
  vm.runInContext('dispatchOntologyAction(__confirmBtn)', sandbox);
  assert.deepEqual(sent, [{ seatId: 'dev-check@core-platform', payload: '/new' }]);
  assert.equal(vm.runInContext('pendingNewGuardSeat', sandbox), '');

  const clearAttrs = { 'data-action-id': 'manual_clear', 'data-transport': 'tmux_raw', 'data-seat': 'dev-coder@core-platform', 'data-payload': '/clear' };
  sandbox.__clearBtn = { disabled: false, getAttribute: (k) => clearAttrs[k] || '' };
  vm.runInContext('dispatchOntologyAction(__clearBtn)', sandbox);
  assert.equal(sent.length, 1, 'Claude /clear also requires confirmation before dispatch');
  assert.equal(vm.runInContext('pendingNewGuardPayload', sandbox), '/clear');
  sandbox.__clearConfirmBtn = { disabled: false, getAttribute: (k) => ({ ...clearAttrs, 'data-confirmed-new': '1' })[k] || '' };
  vm.runInContext('dispatchOntologyAction(__clearConfirmBtn)', sandbox);
  assert.deepEqual(sent[1], { seatId: 'dev-coder@core-platform', payload: '/clear' });

  // Seat pivot pushes previous seat onto inspectorBackStack and goBackInspectorSeat restores it
  vm.runInContext("selectedAgentId = 'dev-owner@core-platform'; pivotInspectorSeat('dev-coder@core-platform')", sandbox);
  assert.equal(vm.runInContext('selectedAgentId', sandbox), 'dev-coder@core-platform');
  vm.runInContext('goBackInspectorSeat()', sandbox);
  assert.equal(vm.runInContext('selectedAgentId', sandbox), 'dev-owner@core-platform');

  // Degraded offline Tier-0 evaluator verdict suppresses misleading green SAFE pill
  vm.runInContext(`
    deckLang = 'en';
    window.EVALUATOR_STATE = {
      verdictsByTarget: {
        'seat:dev-owner@core-platform': {
          evalId: 'ev-1',
          targetSeatId: 'dev-owner@core-platform',
          highestTier: 'heuristic',
          providerStatus: 'offline',
          riskLevel: 'safe_routine',
          headline: 'Expert baseline'
        }
      }
    };
  `, sandbox);
  const degradedCard = vm.runInContext("renderEvaluatorVerdictCardHtml('seat', 'dev-owner@core-platform')", sandbox);
  assert.doesNotMatch(degradedCard, /eval-risk-pill is-safe/);
  assert.match(degradedCard, /Tier 0 · offline/);
});

test('Slice 5 Dark Cockpit Seat Inspector collapses nominal noise and expands automatically on anomalies (EN & RU)', () => {
  for (const lang of ['en', 'ru']) {
    const { doc, getEl } = makeStickyDom();
    const healthyDevin = {
      id: 'dev-check-devin@streamdonation-pwa',
      shortName: 'dev-check-devin',
      role: 'QA',
      state: 'working',
      harness: 'devin-swe2',
      model: 'swe-2-high',
      ctxPct: null,
      icon: '🧪',
      cwd: 'qa'
    };
    const unrelatedFleetStorm = {
      code: 'QUEUE_ZOMBIE_STORM',
      severity: 'p1_high',
      shortTitle: 'Queue storm (4 opgate)',
      metrics: { affectedSeats: ['other-seat@other-rig'] },
      actionPlan: { kind: 'open_hygiene_crash_cart', actionId: 'hygiene-plan-queue' }
    };
    renderInspectorAndScorecards(doc, {
      ...baseCtx(lang),
      agents: [healthyDevin],
      selectedAgentId: healthyDevin.id,
      useStickyInspectorChrome: true,
      intelligence: { allFindings: [unrelatedFleetStorm] },
      tmuxStreamConnected: true,
      tmuxStreamSeat: healthyDevin.id,
      captureMetaBySeat: { [healthyDevin.id]: { capturedAtMs: Date.now() } },
      lastScreenBySeat: { [healthyDevin.id]: 'running checks...' }
    }, true);

    const stickyHtml = getEl('inspStickySeatSummary').innerHTML;
    const bodyHtml = getEl('nodeInspector').innerHTML;

    // 1. Clean non-duplicated seat name and collapsed 4/4 nominal proof pill (zero 4-chip green garland)
    assert.match(stickyHtml, /class="insp-sticky-short">dev-check-devin</);
    assert.match(stickyHtml, /class="insp-truth-bar-btn is-nominal-compact"/);
    assert.ok(stickyHtml.includes(tDeck(lang, 'insp.proofAllOk')));
    assert.doesNotMatch(stickyHtml, /class="insp-proof-chip/);
    assert.equal(getEl('selectedNodeHeaderBadge').textContent, '@streamdonation-pwa');

    // 2. Empty context strip hidden when ctxPct is null; nominal verdict collapsed to 1-row calm pill
    assert.match(bodyHtml, /id="inspContextStrip"[^>]* hidden/);
    assert.match(bodyHtml, /class="insp-verdict-card is-calm is-compact-nominal"/);

    // 3. Zero-warning seat emits empty warning strip, quiet inline evaluator bar, and omits unrelated fleet storm
    assert.match(bodyHtml, /id="inspWarningSignsGrid"[^>]*><\/div>/);
    assert.match(bodyHtml, /class="eval-bar-row is-quiet-inline" id="inspEvalMiniBar"/);
    assert.doesNotMatch(bodyHtml, /class="insp-fleet-hint-row"/);

    // 4. Any truth warning (e.g. stale watchdog sample) automatically expands all 4 proof chips
    const { doc: warnDoc, getEl: getWarnEl } = makeStickyDom();
    renderInspectorAndScorecards(warnDoc, {
      ...baseCtx(lang),
      agents: [healthyDevin],
      selectedAgentId: healthyDevin.id,
      useStickyInspectorChrome: true,
      lastScreenBySeat: { [healthyDevin.id]: "Context watch 01M6 can't read dev-check-devin's context use (its last sample is 10 or more minutes old)" }
    }, true);
    const warnStickyHtml = getWarnEl('inspStickySeatSummary').innerHTML;
    assert.doesNotMatch(warnStickyHtml, /is-nominal-compact/);
    assert.match(warnStickyHtml, /class="insp-proof-chip is-warn"/);
  }
});

test('Slice 9 blind-panel P0 fixes: HITL-priority inspector ordering, P0 topbar without duplicate CTX, and >=24px/32px proof pill target', async () => {
  const fs = await import('node:fs/promises');
  const urgentSeat = {
    id: 'dev-check@core-platform',
    shortName: 'dev-check',
    role: 'Evidence QA',
    icon: '🧪',
    state: 'urgent',
    operationalState: 'running',
    harness: 'codex',
    model: 'gpt-5-codex',
    ctxPct: 79,
    ctxUsedTokens: 204000,
    ctxWindowSize: 258000,
    needsInputCount: 1,
    needsInputReason: 'permission_prompt'
  };
  const hitlScreen = 'PERMISSION PROMPT (HITL):\n● Bash(npx playwright test)\n› 1. Yes, allow once (y)\n  2. Yes, always allow\n  3. No, cancel (esc)';
  const { doc, getEl } = makeStickyDom();
  renderInspectorAndScorecards(doc, {
    ...baseCtx('ru'),
    agents: [urgentSeat],
    selectedAgentId: urgentSeat.id,
    useStickyInspectorChrome: true,
    liveScreenCapture: hitlScreen,
    lastScreenBySeat: { [urgentSeat.id]: hitlScreen },
    liveIntelligence: {
      findings: [{
        id: 'f-hitl',
        detectorId: 'hitl_permission_prompt',
        severity: 'p0_urgent',
        title: 'HITL waiting',
        summary: 'Confirm command',
        metrics: { affectedSeats: [urgentSeat.id] }
      }]
    }
  }, true);
  const bodyHtml = getEl('nodeInspector').innerHTML;
  assert.match(bodyHtml, /class="inspector-box is-hitl-priority" id="inspectorBoxCard"[^>]*data-hitl-priority="1"/);

  const css = (await Promise.all(['deck.css', 'mobile.css'].map(f => fs.readFile(new URL(`../openrig/assets/styles/${f}`, import.meta.url), 'utf8')))).join('\n');
  assert.match(css, /\.inspector-box\.is-hitl-priority > #inspSeatDiagnosis\s*\{\s*order:\s*1;\s*\}/);
  assert.match(css, /\.inspector-box\.is-hitl-priority > #inspContextStrip\s*\{\s*order:\s*2;\s*\}/);
  assert.match(css, /\.insp-truth-bar-btn\.is-nominal-compact\s*\{[^}]*min-height:\s*24px;/);
  assert.match(css, /\.insp-truth-bar-btn\.is-nominal-compact\s*\{\s*min-height:\s*36px;/);

  const indexHtml = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(indexHtml, /triage\.awaitingShort[^;\n]*triage\.p1Short/);
});

test('Live screenshot defect fixes: idle lifecycle state, calm P2-only verdict, scoped fleet hint, honest P1 topbar, compact dormant selection, and readable radar/decision titles', async () => {
  const fs = await import('node:fs/promises');
  const idleSeat = {
    id: 'dev-senior-architector@streamdonation-pwa',
    shortName: 'dev-senior-architect',
    role: 'Старший Архитектор (Spec & Arch)',
    icon: '📐',
    state: 'idle',
    operationalState: 'running',
    harness: 'codex',
    model: 'gpt-6.2-sol',
    assignedWorkCount: 0
  };
  assert.equal(classifyInspectorLifecycleState(idleSeat, {}), 'idle');

  const { doc, getEl } = makeStickyDom();
  renderInspectorAndScorecards(doc, {
    ...baseCtx('ru'),
    agents: [idleSeat],
    selectedAgentId: idleSeat.id,
    useStickyInspectorChrome: true,
    liveIntelligence: {
      findings: [
        {
          id: 'p2-git',
          detectorId: 'git_behind',
          severity: 'p2_medium',
          title: 'Branch behind upstream',
          summary: 'Behind by 56 commits',
          metrics: { affectedSeats: [idleSeat.id] }
        },
        {
          id: 'fleet-storm',
          code: 'QUEUE_ZOMBIE_STORM',
          detectorId: 'control_plane.hygiene',
          severity: 'p1_high',
          title: 'Queue storm',
          metrics: { affectedSeats: ['other-seat@rig'] }
        }
      ]
    }
  }, true);

  const stickyHtml = getEl('inspStickySeatSummary').innerHTML;
  const bodyHtml = getEl('nodeInspector').innerHTML;
  assert.match(stickyHtml, /insp-honest-state-pill is-idle[^>]*>Простаивает</);
  assert.match(stickyHtml, /class="insp-sticky-role">Старший Архитектор/);
  assert.doesNotMatch(stickyHtml, /class="insp-sticky-role">· /);
  assert.match(bodyHtml, /class="insp-verdict-card is-calm is-compact-nominal"/);
  assert.doesNotMatch(bodyHtml, /class="insp-fleet-hint-row"/);

  const css = (await Promise.all(['deck.css', 'mobile.css'].map(f => fs.readFile(new URL(`../openrig/assets/styles/${f}`, import.meta.url), 'utf8')))).join('\n');
  assert.match(css, /\.agent-node\[data-activity-tier="dormant"\]\.selected:not\(:hover\)\s+\.node-role/);

  const indexHtml = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /function formatFleetP1Summary\(stats\)/);
  assert.match(indexHtml, /triage\.shellShort/);
});
