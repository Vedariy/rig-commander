import * as rigScope from '../openrig/assets/domain/rig-scope.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { tDeck } from '../openrig/assets/domain/i18n.js';
import {
  dedupeRadarItemsByAgent, renderActionAuditHtml, renderContextBadgesHtml, renderContextLineageHtml, renderCurrentTaskHtml, renderHarnessQuickKeys,
  renderInspectorAndScorecards, renderInteractivePromptOptionsHtml, renderOntologyActionBtn, renderSeatDiagnosisHtml, renderSeatGitWorktreeHtml, updateInspectorPromptOptions
} from '../openrig/assets/ui/inspector-view.js';

const seat = 'coder@example';
const agent = { id: seat, state: 'idle', harness: 'codex' };
const special = '<file & "branch">';
const escaped = '&lt;file &amp; &quot;branch&quot;&gt;';
const entities = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' };
const context = (lang = 'en') => ({
  deckLang: lang,
  td: (key, values) => tDeck(lang, key, values),
  escapeHtml: value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]),
  shortSeat: id => id.split('@')[0],
  getControlLockAttrs: () => '',
  renderEvaluatorVerdictCardHtml: () => '',
  isEvalRunning: () => false,
  lastScreenBySeat: {},
  queueItems: [],
  openQueue: [],
  resolveSeatIdByShort: () => null,
  CMD_COPY_LABEL_HTML: 'Cmd'
});

test('empty diagnosis keeps evaluator controls and only disables the running tier', () => {
  const ctx = context();
  ctx.isEvalRunning = (scope, id, tier) => id === seat && tier === 'system2';
  const html = renderSeatDiagnosisHtml(ctx, agent);
  assert.match(html, /id="inspEvalMiniBar"/);
  assert.doesNotMatch(html, /seat-diagnosis-card/);
  assert.match(html, /is-s2" data-eval-seat="coder@example" disabled/);
});

test('urgent seat has a localized P0 and a terminal action even before findings arrive', () => {
  for (const lang of ['ru', 'en']) {
    const ctx = context(lang);
    const html = renderSeatDiagnosisHtml(ctx, { ...agent, state: 'urgent', needsInputReason: special });
    assert.match(html, /is-p0/);
    assert.match(html, /data-transport="modal_terminal"/);
    assert.ok(html.includes(ctx.td('diag.resolveHitlBtn')));
    assert.ok(html.includes(escaped));
    assert.ok(!html.includes(special));
  }
});

test('P1 shows only the affected seat’s active queue samples and brackets extra findings', () => {
  const ctx = context();
  ctx.intelligence = { allFindings: [
    { severity: 'p0_urgent', actionPlan: { seatTarget: 'other' }, title: 'Unrelated' },
    { severity: 'p1_high', detectorId: 'topology.bottleneck', metrics: { affectedSeats: [seat] }, title: 'Waiting for QA' },
    { severity: 'p2_warn', actionPlan: { seatTarget: seat }, title: 'Secondary' }
  ] };
  ctx.openQueue = [
    { destinationSession: seat, sourceSession: 'owner@example', summary: special, tags: ['slice:qa'] },
    { destinationSession: seat, sourceSession: 'change-detector', summary: 'Internal wake' }
  ];
  const html = renderSeatDiagnosisHtml(ctx, agent);
  assert.match(html, /is-p1/);
  assert.match(html, /Waiting for QA/);
  assert.match(html, /Secondary/);
  assert.match(html, /diag-queue-row/);
  assert.ok(html.includes(escaped));
  assert.doesNotMatch(html, /Unrelated|Internal wake/);
  assert.match(html, /data-transport="gantt_slice"/);
});

test('real HITL options and manual quick keys propagate the current lock and modal status target', () => {
  const ctx = context();
  let busy = true;
  ctx.getControlLockAttrs = (scope, fp) => {
    assert.equal(scope, 'seat:' + seat);
    assert.ok(fp.startsWith('send:' + seat + ':'));
    return busy ? ' disabled aria-busy="true"' : '';
  };
  const screen = ['Run this command?', '> 1. Yes, run ' + special, '  2. No, cancel', 'esc to cancel'].join('\n');
  const options = () => renderInteractivePromptOptionsHtml(ctx, seat, screen, 'modalCmdStatus');
  assert.match(options(), /data-key="1 Enter" data-status="modalCmdStatus" disabled/);
  assert.ok(options().includes(escaped));
  assert.match(renderHarnessQuickKeys(ctx, agent, 'modalCmdStatus'), /data-status="modalCmdStatus"[^>]* disabled/);
  busy = false;
  assert.doesNotMatch(options(), / disabled/);
  assert.equal(renderInteractivePromptOptionsHtml(ctx, seat, 'Notes:\n1. Read logs\n2. Review logs\nDone.\n>'), '');
});

test('terminal text and queue summaries stay escaped in current task', () => {
  const ctx = context();
  ctx.lastScreenBySeat[seat] = 'building\n' + special;
  const working = { ...agent, state: 'working' };
  for (const queueItems of [[], [{ to: seat, summary: special, state: 'pending' }]]) {
    const html = renderCurrentTaskHtml({ ...ctx, queueItems }, working);
    assert.ok(html.includes(escaped));
    assert.ok(!html.includes(special));
  }
});

test('action audit filters by seat, caps at five records, and escapes operator text', () => {
  const ctx = context();
  assert.equal(renderActionAuditHtml(ctx, seat), '');
  const records = Array.from({ length: 6 }, (_, i) => ({
    targetSeatId: seat, actionId: 'action-' + i, postconditionStatus: 'verified',
    payloadPreview: special, postconditionDetail: special
  }));
  ctx.ontologySnapshot = { actionRecords: [{ ...records[0], targetSeatId: 'other', actionId: 'elsewhere' }, ...records] };
  const html = renderActionAuditHtml(ctx, seat);
  assert.match(html, /action-4/);
  assert.doesNotMatch(html, /elsewhere|action-5/);
  assert.ok(html.includes(escaped));
  assert.ok(!html.includes(special));
});

test('lineage keeps queue IDs in data attributes and escapes body, decisions and artifacts', () => {
  const ctx = context();
  const id = "qitem-'example";
  const html = renderContextLineageHtml(ctx, {
    item: { id, from: seat, body: special, summary: special, project: special },
    lineage: { ancestors: [{ id, summary: special }] },
    artifacts: { docs: [special], adrs: [], commits: [], linkedQitems: [id] },
    relatedDecisions: [{ decision: special }]
  });
  assert.match(html, /ctx-lineage-node is-current/);
  assert.match(html, /data-qitem="qitem-&#39;example"/);
  assert.doesNotMatch(html, /onclick="[^"]*qitem-&#39;example/);
  assert.match(html, /ctx-body-pre/);
  assert.ok(html.includes(escaped));
  assert.ok(!html.includes(special));
});

test('worktree keeps conflicted files first and carries the full escaped path to the diff button', () => {
  const html = renderSeatGitWorktreeHtml(context(), { ...agent, git: {
    branch: 'main', dirtyCount: 2, conflictFilesCount: 1,
    conflictFiles: [special], files: ['ordinary', { path: special }]
  } });
  assert.match(html, /has-conflict/);
  assert.ok(html.indexOf('data-file="' + escaped + '"') < html.indexOf('data-file="ordinary"'));
  assert.match(html, /openGitDiffModal\(this.getAttribute\('data-seat'\), this.getAttribute\('data-file'\)\)/);
});

test('preview immediately precedes approval controls, with full escaped tooltip and bounded text', () => {
  for (const lang of ['en', 'ru']) {
    const ctx = context(lang);
    const command = 'echo ' + special + ' ' + 'long '.repeat(45) + 'tail';
    const html = renderInteractivePromptOptionsHtml(ctx, seat, 'Requesting permission for:\n  ' + command +
      '\nRun this command?\n> 1. Yes, run\n  2. No, cancel', 'modalCmdStatus');
    assert.ok(html.indexOf('hitl-command-preview') < html.indexOf('triggerPromptOption(this)'));
    assert.ok(html.includes('title="' + ctx.escapeHtml(command) + '"'));
    assert.ok(html.includes(ctx.td('insp.hitlCmdLabel')));
    assert.match(html, /…<\/code>/);
    assert.ok(!html.includes(special));
  }
});

test('preview-only yes/no prompts and repeated credentials in option labels have no raw credential sinks', () => {
  const ctx = context();
  const question = 'Continue with --api-key fixture-only? [Y/n]';
  const yesNo = renderInteractivePromptOptionsHtml(ctx, seat, question);
  assert.match(yesNo, /hitl-command-preview/);
  assert.doesNotMatch(yesNo, /fixture-only|triggerPromptOption/);
  const numbered = renderInteractivePromptOptionsHtml(ctx, seat,
    'Requesting permission for:\n  tool --password fixture-only\nRun this command?\n1. Yes, run with --password fixture-only\n2. No, cancel');
  assert.match(numbered, /triggerPromptOption/);
  assert.doesNotMatch(numbered, /fixture-only/);
});

test('handoff chips dispatch full queue and seat IDs in either direction', () => {
  const ctx = { ...context(), shortSeat: id => id }; // All Rigs can retain the rig suffix.
  const seatId = 'dev-check@rig-commander';
  const queueIds = ['qitem-20261125224306-8f3c8035', 'QITEM-demo@source-8f3c8035'];
  for (const [field, arrow] of [['handedOffFrom', '↖'], ['handedOffTo', '↘']]) {
    const seatChip = renderContextBadgesHtml(ctx, { [field]: seatId });
    assert.ok(seatChip.includes(`title="${field}: ${seatId}" data-seat="${seatId}"`));
    assert.ok(seatChip.includes(`selectAgent(this.dataset.seat)">${arrow} dev-check</button>`));
    for (const qitemId of queueIds) {
      const queueChip = renderContextBadgesHtml(ctx, { [field]: qitemId });
      assert.ok(queueChip.includes(`title="${field}: ${qitemId}" data-qitem="${qitemId}"`));
      assert.ok(queueChip.includes(`openQueueItemContext(this.dataset.qitem)">${arrow} 8f3c8035</button>`));
    }
  }
});

test('untyped handoff labels are trimmed, limited to 24 characters and inert', () => {
  const ref = 'First review of the 🚀 launch checklist';
  const html = renderContextBadgesHtml(context(), { handedOffFrom: '   ', handedOffTo: '  ' + ref + '  ' });
  assert.ok(html.includes(`title="handedOffTo: ${ref}">↘ First review of the 🚀 l…</span>`));
  assert.doesNotMatch(html, /handedOffFrom|onclick|<button|data-seat|data-qitem/);
  const exact = 'a'.repeat(24);
  assert.ok(renderContextBadgesHtml(context(), { handedOffFrom: exact }).includes(`↖ ${exact}</span>`));
});

test('handoff titles, labels and routing attributes escape markup in both directions', () => {
  const ctx = context();
  for (const field of ['handedOffFrom', 'handedOffTo']) {
    for (const ref of [special, special + '@rig', 'qitem-' + special]) {
      const html = renderContextBadgesHtml(ctx, { [field]: ref });
      assert.ok(html.includes(`title="${field}: ${ctx.escapeHtml(ref)}"`));
      assert.ok(!html.includes('<file'));
      if (ref.includes('@')) assert.ok(html.includes(`data-seat="${ctx.escapeHtml(ref)}"`));
      if (ref.startsWith('qitem-')) assert.ok(html.includes(`data-qitem="${ctx.escapeHtml(ref)}"`));
    }
  }
});

test('v3.9.0 inline HITL command preview and Option 1/2/3 buttons render directly inside Inspector P0 diagnosis card (EN & RU)', () => {
  const demoScreens = {
    en: '[dev-check@core-platform] core-platform (codex • gpt-5-codex)\n12 passed; 2 boundary checks need a negative control.\nPERMISSION PROMPT (HITL):\n● Bash(npx playwright test e2e/boundaries.spec.ts)\nRun this command?\n\n› 1. Yes, allow once (y)\n  2. Yes, always allow in this worktree\n  3. No, cancel and tell agent (esc)',
    ru: '[dev-check@core-platform] core-platform (codex • gpt-5-codex)\n12 тестов пройдены; 2 проверки границ требуют негативного контроля.\nЗАПРОС РАЗРЕШЕНИЯ (HITL):\n● Bash(npx playwright test e2e/boundaries.spec.ts)\nВыполнить эту команду?\n\n› 1. Да, разрешить один раз (y)\n  2. Да, всегда разрешать в этом рабочем дереве\n  3. Нет, отменить и сообщить агенту (esc)'
  };
  for (const lang of ['en', 'ru']) {
    const ctx = context(lang);
    const qaId = 'dev-check@core-platform';
    ctx.selectedAgentId = qaId;
    ctx.lastScreenBySeat[qaId] = demoScreens[lang];
    const html = renderSeatDiagnosisHtml(ctx, { id: qaId, state: 'urgent', harness: 'codex', needsInputReason: 'permission_prompt' });
    assert.match(html, /id="inspDiagInlineHitl"/);
    assert.match(html, /hitl-command-preview/);
    assert.ok(html.includes('npx playwright test e2e/boundaries.spec.ts'), `${lang}: parsed command preview must appear inline inside P0 card`);
    assert.match(html, /data-key="1 Enter"[^>]*onclick="triggerPromptOption\(this\)"/);
    assert.match(html, /data-key="2 Enter"[^>]*onclick="triggerPromptOption\(this\)"/);
    assert.match(html, /data-key="3 Enter"[^>]*onclick="triggerPromptOption\(this\)"/);
    // v3.10.0 + v3.14.1: zero contradiction & zero duplicate TMUX entry points when inline Option 1/2/3 buttons are rendered
    assert.doesNotMatch(html, /diag-hitl-primary/);
    assert.ok(!html.includes(ctx.td('diag.resolveHitlBtn')), `${lang}: contradictory red resolveHitlBtn must not render alongside inline HITL options`);
    assert.doesNotMatch(html, /diag-tmux-secondary-link/, `${lang}: duplicate 80-line TMUX link must not render inside P0 card when unified Terminal disclosure hosts it`);
    assert.match(html, /class="hitl-option-list"/, `${lang}: native options share a full-width ordered list`);
    // v3.10.0: S1/S2 tucked inside expandable details; distinct key-neutral class on Option 2
    assert.match(html, /class="diag-ai-details"/);
    assert.match(html, /key-neutral/);
  }
});

test('v3.10.0 Universal tmux preset, FinOps pill, zero scattered widget-hints & modal inert isolation', async () => {
  const fs = await import('node:fs/promises');
  const vm = await import('node:vm');
  const DemoFixtures = await import('../openrig/assets/demo/demo-fixtures.js');
  const indexHtml = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');

  // 1. Scattered 16x16 .widget-hint micro-buttons removed; single clean ? keyboard help trigger exists
  assert.doesNotMatch(indexHtml, /class="widget-hint"/);
  assert.match(indexHtml, /id="btnKeyboardHelp"/);

  // 2. Compact FinOps pill + popover reservoirs + Universal/OpenRig preset switcher + 3-tab mobile nav
  assert.match(indexHtml, /id="btnFinopsPill"/);
  assert.match(indexHtml, /id="reservoirsPopover"/);
  assert.match(indexHtml, /id="demoPresetSwitch"/);
  const mobileBtns = [...indexHtml.matchAll(/class="mobile-nav-btn[^"]*"/g)];
  assert.equal(mobileBtns.length, 3, 'Mobile bottom nav must have exactly 3 clean tabs (Triage, Map, Inspector)');

  // 3. Test setDemoPreset('universal') and syncModalBackgroundInert() in VM
  const { loadDeckScripts } = await import('./helpers/load-deck-scripts.mjs');
  const script = await loadDeckScripts();
  const makeEl = (id) => ({
    id,
    inert: false,
    attrs: new Map(),
    classes: new Set(),
    hidden: false,
    textContent: '',
    title: '',
    classList: {
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, f) { const on = f === undefined ? !this._s.has(c) : Boolean(f); if (on) this._s.add(c); else this._s.delete(c); return on; },
      contains(c) { return this._s.has(c); }
    },
    setAttribute(k, v) { this.attrs.set(k, String(v)); },
    getAttribute(k) { return this.attrs.get(k) || null; },
    removeAttribute(k) { this.attrs.delete(k); }
  });
  const els = {
    triageStrip: makeEl('triageStrip'),
    hudHeader: makeEl('hudHeader'),
    mainLayout: makeEl('mainLayout'),
    mobileBottomNav: makeEl('mobileBottomNav'),
    guardrailsModal: makeEl('guardrailsModal')
  };
  for (const el of Object.values(els)) el.classList._s = el.classes;
  const bodyClasses = new Set();
  const sandbox = {
    ...rigScope, console,
    location: { pathname: '/demo', search: '', protocol: 'http:', port: '7440', hostname: '127.0.0.1' },
    navigator: { language: 'en' },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      addEventListener() {},
      getElementById: (id) => els[id] || null,
      querySelector: (sel) => {
        if (sel === '.hud-header') return els.hudHeader;
        if (sel === '.modal-overlay.open, .palette-overlay.open') return els.guardrailsModal.classes.has('open') ? els.guardrailsModal : null;
        return null;
      },
      querySelectorAll: () => [],
      body: { classList: { toggle: (c, f) => (f ? bodyClasses.add(c) : bodyClasses.delete(c)), contains: (c) => bodyClasses.has(c) } }
    },
    addEventListener() {},
    requestAnimationFrame() {},
    setTimeout() {},
    clearTimeout() {},
    CONTEXT_WARN_PCT: 65,
    CONTEXT_CRIT_PCT: 75,
    tDeck,
    DemoFixtures
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);

  // Switch to Universal tmux preset: 4 sessions, codex-tests HITL npm test, claude-refactor CTX 78%, zero OpenRig slices
  vm.runInContext("deckLang='en'; setDemoPreset('universal', true)", sandbox);
  const uniAgents = JSON.parse(vm.runInContext('JSON.stringify(AGENTS)', sandbox));
  assert.deepEqual(uniAgents.map(a => a.id), ['claude-api', 'codex-tests', 'gemini-docs', 'claude-refactor']);
  assert.equal(uniAgents.find(a => a.id === 'codex-tests').state, 'urgent');
  assert.equal(uniAgents.find(a => a.id === 'claude-refactor').ctxPct, 78);
  assert.equal(vm.runInContext('SLICES_LANES.length', sandbox), 0);
  assert.equal(vm.runInContext('RECENT_DECISIONS.length', sandbox), 0);
  assert.match(vm.runInContext("getDemoTerminalCapture('codex-tests')", sandbox), /npm test/);
  assert.doesNotMatch(vm.runInContext("getDemoTerminalCapture('codex-tests')", sandbox), /rig capture|decisions\/\*\.tsv|parked: no live wake/i);
  assert.equal(bodyClasses.has('demo-preset-universal'), true);

  // Switch back to OpenRig Pod losslessly
  vm.runInContext("setDemoPreset('openrig', true)", sandbox);
  assert.equal(vm.runInContext('selectedAgentId', sandbox), 'dev-check@core-platform');
  assert.ok(vm.runInContext('SLICES_LANES.length', sandbox) >= 6);
  assert.equal(bodyClasses.has('demo-preset-universal'), false);

  // Modal inert isolation: openGuardrailsModal sets inert & aria-hidden on background chrome, close clears them
  vm.runInContext('setGuardrailsTab = () => {}; openGuardrailsModal("auto-consent")', sandbox);
  for (const k of ['triageStrip', 'hudHeader', 'mainLayout', 'mobileBottomNav']) {
    assert.equal(els[k].inert, true, `${k} must be inert while #guardrailsModal is open`);
    assert.equal(els[k].getAttribute('aria-hidden'), 'true', `${k} must have aria-hidden="true" while modal is open`);
  }
  vm.runInContext('closeGuardrailsModal()', sandbox);
  for (const k of ['triageStrip', 'hudHeader', 'mainLayout', 'mobileBottomNav']) {
    assert.equal(els[k].inert, false, `${k} inert must clear when #guardrailsModal closes`);
    assert.equal(els[k].getAttribute('aria-hidden'), null, `${k} aria-hidden must clear on close`);
  }
});

test('v3.9.0 index.html enforces #autoConsentInspectorRoot below #nodeInspector, zero Google Fonts, readOnlyMode badge, collapsed demo quest & concise P1 context copy', async () => {
  const fs = await import('node:fs/promises');
  const vm = await import('node:vm');
  const DemoFixtures = await import('../openrig/assets/demo/demo-fixtures.js');
  const indexHtml = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');

  // 1. Zero external Google Fonts <link>
  assert.doesNotMatch(indexHtml, /fonts\.googleapis\.com/i);

  // 2. #autoConsentInspectorRoot placed strictly BELOW #nodeInspector
  const nodeIdx = indexHtml.indexOf('<div id="nodeInspector"></div>');
  const acIdx = indexHtml.indexOf('<div id="autoConsentInspectorRoot"></div>');
  assert.ok(nodeIdx > 0 && acIdx > nodeIdx, '#autoConsentInspectorRoot must sit below #nodeInspector');

  // 3. #readOnlyModeBadge present in top HUD, hidden by default, toggled cleanly by syncReadOnlyModeUi
  assert.match(indexHtml, /id="readOnlyModeBadge"[^>]*hidden/);
  const { loadDeckScripts } = await import('./helpers/load-deck-scripts.mjs');
  const script = await loadDeckScripts();
  const badgeEl = { hidden: true, textContent: '', title: '' };
  const bodyClasses = new Set();
  const sandbox = {
    ...rigScope, console,
    location: { pathname: '/demo', search: '', protocol: 'http:', port: '7440', hostname: '127.0.0.1' },
    navigator: { language: 'ru' },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      addEventListener() {},
      getElementById: (id) => (id === 'readOnlyModeBadge' ? badgeEl : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { toggle: (c, f) => (f ? bodyClasses.add(c) : bodyClasses.delete(c)), contains: (c) => bodyClasses.has(c) } }
    },
    addEventListener() {},
    requestAnimationFrame() {},
    setTimeout() {},
    clearTimeout() {},
    CONTEXT_WARN_PCT: 65,
    CONTEXT_CRIT_PCT: 75,
    tDeck,
    DemoFixtures
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);

  // Undefined / false readOnlyMode -> stays hidden with zero errors
  vm.runInContext('syncReadOnlyModeUi(undefined)', sandbox);
  assert.equal(badgeEl.hidden, true);
  assert.equal(bodyClasses.has('read-only-mode'), false);

  // True readOnlyMode -> surfaces 🔒 READ-ONLY badge cleanly
  vm.runInContext('syncReadOnlyModeUi(true)', sandbox);
  assert.equal(badgeEl.hidden, false);
  assert.equal(badgeEl.textContent, '🔒 READ-ONLY');
  assert.equal(bodyClasses.has('read-only-mode'), true);

  // Initial /demo load keeps inline mission dock collapsed by default (only opens on ?track=quest)
  vm.runInContext("initDemoQuest('')", sandbox);
  assert.equal(vm.runInContext('demoQuestOpen', sandbox), false);
  vm.runInContext("initDemoQuest('quest')", sandbox);
  assert.equal(vm.runInContext('demoQuestOpen', sandbox), true);
});

test('HITL fat-finger safety: destination+scope, native order and 2-step confirmation guard on Option 2', async () => {
  const fs = await import('node:fs/promises');
  const vm = await import('node:vm');
  const DemoFixtures = await import('../openrig/assets/demo/demo-fixtures.js');
  const indexHtml = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');

  for (const lang of ['en', 'ru']) {
    const ctx = context(lang);
    ctx.agents = [{ id: 'codex-tests', shortName: 'codex-tests', cwd: '~/projects/payments-api', state: 'urgent', harness: 'codex' }];
    const screen = lang === 'en'
      ? '[tmux: codex-tests] ~/projects/payments-api\nPERMISSION PROMPT (HITL):\n● Bash(npm test)\nRun this command?\n› 1. Yes, allow once (y)\n  2. Yes, always allow in this directory\n  3. No, cancel and tell agent (esc)'
      : '[tmux: codex-tests] ~/projects/payments-api\nЗАПРОС РАЗРЕШЕНИЯ (HITL):\n● Bash(npm test)\nВыполнить эту команду?\n› 1. Да, разрешить один раз (y)\n  2. Да, всегда разрешать в этом каталоге\n  3. Нет, отменить и сообщить агенту (esc)';
    const html = renderInteractivePromptOptionsHtml(ctx, 'codex-tests', screen);

    // 1. Target + scope line above command preview
    assert.match(html, /class="hitl-target-scope"/);
    assert.ok(html.includes('codex-tests'));
    assert.ok(html.includes('~/projects/payments-api'));
    assert.ok(html.includes(ctx.td('insp.hitlScopeSingle')));
    assert.ok(html.indexOf('hitl-target-scope') < html.indexOf('hitl-command-preview'));

    // 2. Safe one-time options (Allow Once + Cancel) precede persistent CLI rules inside disclosure.
    assert.match(html, /class="action-pill key-pill key-proceed hitl-btn-primary"/);
    assert.match(html, /class="hitl-option-list"/);
    assert.match(html, /class="hitl-perm-disclosure"/);
    const cancelIdx = html.indexOf('key-cancel hitl-btn-secondary');
    const alwaysIdx = html.indexOf('key-neutral hitl-btn-secondary');
    assert.ok(cancelIdx > 0 && alwaysIdx > cancelIdx, `${lang}: Cancel must precede elevated persistent rule disclosure`);
    assert.match(html, /data-key="2 Enter"[^>]*data-confirm-always="true"/);
  }

  // 3. Test 2-step confirmation guard in VM: 1st click arms for 5s (0 dispatches), 2nd click dispatches Option 2
  const { loadDeckScripts } = await import('./helpers/load-deck-scripts.mjs');
  const script = await loadDeckScripts();
  const sent = [];
  const timers = [];
  const sandbox = {
    ...rigScope, console,
    location: { pathname: '/demo', search: '', protocol: 'http:', port: '7440', hostname: '127.0.0.1' },
    navigator: { language: 'en' },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], body: { classList: { toggle() {}, contains: () => false } } },
    addEventListener() {},
    requestAnimationFrame() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    Date: class extends Date { static now() { return 10000; } },
    MutationObserver: class { observe() {} disconnect() {} },
    CONTEXT_WARN_PCT: 65,
    CONTEXT_CRIT_PCT: 75,
    tDeck,
    DemoFixtures
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  sandbox.sendTerminalKey = (seatId, key) => sent.push({ seatId, key });

  const attrs = new Map([
    ['data-seat', 'codex-tests'],
    ['data-key', '2 Enter'],
    ['data-status', 'cmdSendStatus'],
    ['data-confirm-always', 'true'],
    ['data-confirm-label', '⚠️ Confirm Always?']
  ]);
  const cls = new Set();
  const chip = { hidden: true, textContent: '' };
  const alwaysBtn = {
    isConnected: true, closest: () => null, getClientRects: () => [{}],
    querySelector: () => chip,
    disabled: false,
    innerHTML: '🔹 Always in repo...',
    textContent: '🔹 Always in repo...',
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
    getAttribute: k => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: k => attrs.delete(k)
  };
  sandbox.__btn = alwaysBtn;
  vm.runInContext('triggerPromptOption(__btn)', sandbox);
  assert.equal(sent.length, 0, 'First click on Always must NOT dispatch Option 2');
  assert.equal(attrs.get('data-confirm-armed'), 'true');
  assert.equal(cls.has('is-confirm-armed'), true);
  assert.equal(chip.hidden, false);
  assert.equal(chip.textContent, tDeck('ru', 'insp.hitlConfirmWindow', { n: 5 }));
  assert.equal(alwaysBtn.textContent, '🔹 Always in repo...');
  assert.equal(timers.at(-1).ms, 1000);

  // Second click while armed dispatches Option 2 and disarms
  vm.runInContext('triggerPromptOption(__btn)', sandbox);
  assert.deepEqual(sent, [{ seatId: 'codex-tests', key: '2 Enter' }]);
  assert.equal(attrs.get('data-confirm-armed'), undefined);
  assert.equal(cls.has('is-confirm-armed'), false);
});

test('v3.11.0 Wait Radar deduplication merges multiple alerts per agent into ONE card with inline CTX chip & single-row topbar structure', async () => {
  const fs = await import('node:fs/promises');
  const indexHtml = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');

  // 1. dedupeRadarItemsByAgent merges P0 + P1 CTX for same agent into 1 card with inline chip
  const merged = dedupeRadarItemsByAgent([
    { prio: 0, seatId: 'dev-check@core-platform', slice: 'terminal gate', state: 'P0 • NEEDS HUMAN', category: 'blocker' },
    { prio: 0.8, seatId: 'dev-check@core-platform', slice: 'CTX 79%', state: '75% THRESHOLD PASSED', category: 'blocker' },
    { prio: 1.1, seatId: 'dev-coder3@core-platform', slice: 'parked', state: 'PARKED', category: 'blocker' },
    { prio: 3, seatId: 'dev-coder3@core-platform', slice: 'active', state: 'WORKING', category: 'task' }
  ]);
  assert.equal(merged.length, 2, 'Each agent must appear at most once in Wait Radar');
  assert.equal(merged[0].seatId, 'dev-check@core-platform');
  assert.deepEqual(merged[0].secondaryChips, [{ label: '⚠️ CTX 79%', tone: 'amber' }]);
  assert.equal(merged[1].seatId, 'dev-coder3@core-platform');

  // 2. Single-row unified topbar + default Fleet (OpenRig) preset active + unified Guardrails dialog title
  assert.match(indexHtml, /class="triage-strip unified-topbar"/);
  assert.match(indexHtml, /id="btnPresetOpenRig"[^>]*active|class="hud-segment-btn active" id="btnPresetOpenRig"/);
  assert.match(indexHtml, /data-i18n="guard\.dialogTitle"/);
});

function createStubDom() {
  const els = new Map();
  const getEl = id => {
    if (!els.has(id)) {
      const attrs = new Map();
      els.set(id, {
        id,
        innerHTML: '',
        textContent: '',
        title: '',
        dataset: { seat: '' },
        style: {},
        className: '',
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: k => attrs.get(k) ?? null
      });
    }
    return els.get(id);
  };
  const doc = {
    getElementById: id => (id === 'inspectorBoxCard' ? null : getEl(id)),
    querySelectorAll: () => []
  };
  return { doc, getEl };
}

test('inspector deduplicates HITL bar, preserves full native labels and enforces read-only swarm seats + schemaDrift badges', () => {
  const promptScreen = [
    'Do you want to run tests?',
    '$ npm test',
    '❯ 1. Yes',
    '  2. Yes, and always allow in this directory',
    '  3. No'
  ].join('\n');

  // Native terminal labels are preserved, independent of the UI language.
  for (const lang of ['en', 'ru']) {
    const { doc, getEl } = createStubDom();
    const baseCtx = {
      ...context(lang),
      agents: [{ id: 'codex-tests', shortName: 'codex-tests', role: 'CLI', state: 'urgent', harness: 'codex', ctxPct: 35, ctxWindowSize: 200000, icon: '⚡', cwd: '/work/repo', capabilities: { canSendKeys: true, canCaptureTmux: true } }],
      queueItems: [],
      ganttRows: [],
      showAllQueuePackets: false,
      activeInspectorTab: 'status',
      lastScreenBySeat: { 'codex-tests': promptScreen },
      liveScreenCapture: promptScreen,
      selectedAgentId: 'codex-tests',
      renderStateIndicatorHtml: () => '<span>NEEDS INPUT</span>',
      formatRoleForRig: r => r,
      getNodeDisplayTitle: a => a.shortName,
      ageLabel: () => '1m',
      tmuxStreamConnected: false,
      tmuxStreamSeat: null,
      autoFollow: true,
      inspectorRefOpen: false,
      currentRigFilter: 'all',
      expandedQueueEnvelopes: new Set(),
      formatEnvelopeClock: () => '12:00'
    };
    renderInspectorAndScorecards(doc, baseCtx, true);
    const html = getEl('nodeInspector').innerHTML;
    assert.match(html, /id="inspDiagInlineHitl"/);
    assert.ok(html.includes('Yes, and always allow in this directory'), `Expected full native scope in ${lang}`);
    assert.ok(!html.includes('Always in repo...'), 'Should not use truncated Always label');
    const optBarMatch = html.match(/<div id="inspectorPromptOptionsBar"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(optBarMatch, '#inspectorPromptOptionsBar container should exist');
    assert.equal(optBarMatch[1].trim(), '', 'Bottom #inspectorPromptOptionsBar must be empty when top inline HITL renders');
  }

  // 2. Non-tmux read-only swarm seat with schemaDrift -> SWARM BOARD (READ-ONLY), no #terminalCtrlBar/#manualCmdDisclosure, SCHEMA DRIFT + unknown (schema_drift)
  const { doc: swarmDoc, getEl: getSwarmEl } = createStubDom();
  const swarmAgent = {
    id: 'worker-1@swarm-4b4b',
    shortName: 'worker-1',
    role: 'Swarm Worker',
    state: 'working',
    harness: 'antigravity',
    providerKind: 'antigravity_swarm',
    ctxPct: 0,
    ctxWindowSize: 200000,
    icon: '🐝',
    schemaDrift: true,
    capabilities: { canSendKeys: false, canCaptureTmux: false, readOnlyBoard: true },
    swarmMeta: {
      title: 'Release Swarm',
      workspaceMode: 'share',
      boardCursor: 12,
      boardTail: [{ seq: 12, agent: 'coordinator', text: 'Verify ~/repo build' }]
    }
  };
  renderInspectorAndScorecards(swarmDoc, {
    ...context('en'),
    agents: [swarmAgent],
    queueItems: [],
    ganttRows: [],
    showAllQueuePackets: false,
    activeInspectorTab: 'status',
    lastScreenBySeat: {},
    liveScreenCapture: '',
    selectedAgentId: swarmAgent.id,
    renderStateIndicatorHtml: () => '<span>ACTIVE</span>',
    formatRoleForRig: r => r,
    getNodeDisplayTitle: a => a.shortName,
    ageLabel: () => '1m',
    tmuxStreamConnected: false,
    tmuxStreamSeat: null,
    autoFollow: true,
    inspectorRefOpen: false,
    currentRigFilter: 'all',
    expandedQueueEnvelopes: new Set(),
    formatEnvelopeClock: () => '12:00'
  }, true);
  const swarmHtml = getSwarmEl('nodeInspector').innerHTML;
  assert.ok(swarmHtml.includes(tDeck('en', 'swarm.boardTailTitle')));
  assert.match(swarmHtml, /class="swarm-readonly-note"/);
  assert.doesNotMatch(swarmHtml, /id="terminalCtrlBar"|id="manualCmdDisclosure"/);
  assert.ok(swarmHtml.includes(tDeck('en', 'drift.schemaDriftBadge')));
  assert.ok(swarmHtml.includes(tDeck('en', 'drift.unknownMetrics')));
  assert.ok(getSwarmEl('tmuxScreenBox').textContent.includes('Verify ~/repo build'));

  // 3. updateInspectorPromptOptions clears bar when #inspDiagInlineHitl is already in ownerDocument
  const attrs = new Map([['data-cache-key', 'stale']]);
  const barStub = {
    innerHTML: '<button>dup</button>',
    ownerDocument: { getElementById: id => (id === 'inspDiagInlineHitl' ? {} : null) },
    getAttribute: k => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, String(v))
  };
  updateInspectorPromptOptions(barStub, '<button>duplicate</button>');
  assert.equal(barStub.innerHTML, '');
  assert.equal(attrs.get('data-cache-key'), '');
});

test('v3.12.2 P0 HITL renders inline 3-line redacted terminal context above Allow Once and Wait Radar drops fake selected-pill button', async () => {
  const fs = await import('node:fs/promises');
  const indexHtml = await fs.readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');
  const screen = [
    '[tmux: codex-tests] ~/projects/payments-api (codex • gpt-5-codex)',
    'Updated 3 test files in tests/webhooks.test.mjs.',
    'export API_TOKEN="secret-fixture-value-12345"',
    '$ npm test',
    '› 1. Yes, allow once (y)',
    '  2. Yes, always allow in this directory',
    '  3. No, cancel (esc)'
  ].join('\n');
  const html = renderInteractivePromptOptionsHtml({ ...context('en'), agents: [{ id: 'codex-tests', cwd: '~/projects/payments-api' }] }, 'codex-tests', screen);
  assert.match(html, /class="hitl-term-context"/);
  assert.ok(html.includes('Updated 3 test files in tests/webhooks.test.mjs.'));
  assert.ok(!html.includes('secret-fixture-value-12345'), 'Secrets in inline terminal context must be redacted');
  assert.ok(html.indexOf('hitl-term-context') < html.indexOf('hitl-btn-primary'), 'Terminal context must sit above primary Allow Once button');
  assert.doesNotMatch(indexHtml, /class="radar-selected-pill"/, 'Wait Radar must not render non-interactive pseudo-button');

  // Regression: non-Always option #2 must preserve its real parsed label and not be mislabeled as Always (dir)
  const choiceScreen = [
    'Select deployment strategy:',
    '› 1. Roll out canary 10%',
    '  2. Run dry-run diff only',
    '  3. Cancel'
  ].join('\n');
  const choiceHtml = renderInteractivePromptOptionsHtml(context('en'), 'codex-tests', choiceScreen);
  assert.ok(choiceHtml.includes('Run dry-run diff only'), 'Option 2 non-Always label must be preserved verbatim');
  assert.ok(!choiceHtml.includes('Always (dir)'), 'Non-Always option #2 must never be mislabeled as Always (dir)');
});

test('compact_context buttons embed the seat exponential thermal curve clipped to real ctxPct and stay clean when unknown', () => {
  const ctx = {
    ...context('ru'),
    agents: [
      { id: 'dev-owner@streamdonation-pwa', ctxPct: 67 },
      { id: 'unknown-ctx@rig', ctxPct: null }
    ]
  };
  const hotBtn = renderOntologyActionBtn(ctx, {
    id: 'compact_context',
    transport: 'tmux_raw',
    seatId: 'dev-owner@streamdonation-pwa',
    payload: '/compact',
    label: '⚡ Превентивный /compact',
    tone: 'proceed'
  });
  assert.match(hotBtn, /class="[^"]*\bis-thermal-compact\b/);
  assert.match(hotBtn, /--ctx-fill-pct:67%;/);
  assert.match(hotBtn, /class="compact-thermal-bg"/);
  assert.match(hotBtn, /class="node-thermal-svg"/);
  assert.match(hotBtn, /class="compact-btn-label"/);

  const noCtxBtn = renderOntologyActionBtn(ctx, {
    id: 'compact_context',
    transport: 'tmux_raw',
    seatId: 'unknown-ctx@rig',
    payload: '/compact',
    label: '⚡ /compact',
    tone: 'proceed'
  });
  assert.doesNotMatch(noCtxBtn, /is-thermal-compact|compact-thermal-bg/, 'Unknown context must not fabricate thermal heat on /compact button');
});

test('v3.24.0 OSS polish: demo HITL shows DEMO badge, exact keystroke chips, strips boilerplate & suppresses duplicate context_saturation', () => {
  const screen = [
    '[dev-check@core-platform] core-platform (codex • gpt-5-codex)',
    'ЗАПРОС РАЗРЕШЕНИЯ (HITL):',
    '● Bash(npx playwright test e2e/boundaries.spec.ts)',
    'Выполнить эту команду?',
    '› 1. Да, разрешить один раз (y)',
    '  2. Да, всегда разрешать в этом рабочем дереве',
    '  3. Нет, отменить и сообщить агенту (esc)'
  ].join('\n');

  const demoCtx = {
    ...context('ru'),
    isLive: false,
    selectedAgentId: 'dev-check@core-platform',
    lastScreenBySeat: { 'dev-check@core-platform': screen },
    fleetIntelSnapshot: {
      findings: [
        { id: 'f1', detectorId: 'topology.live_blocker', severity: 'p0_urgent', title: 'HITL', metrics: { affectedSeats: ['dev-check@core-platform'] } },
        { id: 'f2', detectorId: 'context_saturation', severity: 'p1_high', title: 'Нагрев контекста dev-check: 79%', metrics: { affectedSeats: ['dev-check@core-platform'] } }
      ]
    }
  };
  const html = renderSeatDiagnosisHtml(demoCtx, { id: 'dev-check@core-platform', state: 'urgent', harness: 'codex', needsInputReason: 'permission_prompt' });
  assert.match(html, /class="hitl-demo-sim-badge"/, 'Demo mode must label HITL card as simulation');
  assert.ok(html.includes('DEMO · имитация'));
  assert.match(html, /class="hitl-key-chip"[^>]*>→ 2 Enter<\/span>/, 'HITL button without inline (y)/(esc) must show exact terminal keystroke');
  assert.doesNotMatch(html, /→ 3 Enter/, 'Option already ending in (esc) must not render conflicting → 3 Enter chip');
  assert.ok(!html.includes('Выполнить эту команду?'), 'Generic boilerplate question must be stripped when command preview is visible');
  assert.ok(!html.includes('Нагрев контекста dev-check'), 'Duplicate context_saturation text must be suppressed inside inline HITL card');

  const liveHtml = renderInteractivePromptOptionsHtml({ ...context('en'), isLive: true }, 'dev-check@core-platform', screen);
  assert.doesNotMatch(liveHtml, /hitl-demo-sim-badge/, 'Live mode must not render DEMO simulation badge');
});
