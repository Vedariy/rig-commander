import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  resolveNoSessionLogsMode,
  resolveRedactLiveCapture,
  resolveTmuxSocket,
  resolveTmuxSessionFilter,
  isSeatAllowedByTmuxFilter,
  redactLiveCaptureScreen
} from '../openrig/server.mjs';
import {
  discoverUniversalFleet,
  buildTmuxArgs,
  matchesTmuxSessionFilter,
  sanitizeTmuxSocketName,
  listScopedTmuxPanes,
  formatScopedTmuxPanesReport
} from '../openrig/lib/universal-discovery.mjs';
import { renderAutoConsentTabHtml, renderSeatAutoConsentPickerHtml, getAutoConsentModalBadge } from '../openrig/assets/ui/auto-consent-view.js';
import { renderStateIndicatorHtml, renderRigSummaryChipsHtml, renderNodeHitlPromptLineHtml } from '../openrig/assets/ui/topology-view.js';
import { renderWarningSignsHtml, renderInteractivePromptOptionsHtml, renderActionAuditHtml } from '../openrig/assets/ui/inspector-view.js';
import { computeTopologyLayout } from '../openrig/assets/domain/topology-layout.js';
import { detectLiveHitlPrompt, formatHitlWaitLabel } from '../openrig/assets/domain/prompt-parser.js';
import { createStartupController } from '../openrig/assets/ui/startup-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';

const execFileAsync = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');

test('resolveNoSessionLogsMode & resolveRedactLiveCapture parse CLI flags and env vars', () => {
  assert.equal(resolveNoSessionLogsMode({}, ['node', 'server.mjs']), false);
  assert.equal(resolveNoSessionLogsMode({}, ['node', 'server.mjs', '--no-session-logs']), true);
  assert.equal(resolveNoSessionLogsMode({ RIGCOMMANDER_NO_SESSION_LOGS: '1' }, ['node', 'server.mjs']), true);

  assert.equal(resolveRedactLiveCapture({}, ['node', 'server.mjs']), true);
  assert.equal(resolveRedactLiveCapture({}, ['node', 'server.mjs', '--raw-capture']), false);
  assert.equal(resolveRedactLiveCapture({ RIGCOMMANDER_RAW_CAPTURE: '1' }, ['node', 'server.mjs']), false);
});

test('redactLiveCaptureScreen masks API keys, Bearer/JWT, .env secrets and PEM blocks while keeping workspace paths readable', () => {
  const raw = [
    '[tmux: codex-tests] ~/projects/payments-api',
    'OPENAI_API_KEY=sk-proj-abc12345678901234567890',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature12345678',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAtest\n-----END RSA PRIVATE KEY-----',
    '$ npm test'
  ].join('\n');

  const masked = redactLiveCaptureScreen(raw, { enabled: true });
  assert.ok(!masked.includes('sk-proj-abc12345678901234567890'), 'API key must be masked');
  assert.ok(!masked.includes('eyJhbGciOiJIUzI1NiJ9'), 'JWT token must be masked');
  assert.ok(!masked.includes('MIIEpAIBAAKCAQEAtest'), 'PEM block must be masked');
  assert.ok(masked.includes('~/projects/payments-api'), 'Local workspace path stays readable for operator');
  assert.ok(masked.includes('$ npm test'), 'Normal command stays readable');

  const unmasked = redactLiveCaptureScreen(raw, { enabled: false });
  assert.equal(unmasked, raw);
});

test('discoverUniversalFleet respects readSessionLogs: false and ignores ~/.claude & ~/.codex directories', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-nologs-'));
  try {
    const claudeDir = path.join(tmpDir, 'claude');
    const codexDir = path.join(tmpDir, 'codex');
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.mkdirSync(codexDir, { recursive: true });
    fs.writeFileSync(
      path.join(claudeDir, 'sess.jsonl'),
      JSON.stringify({ cwd: '/tmp/secret-proj', message: { model: 'claude-sonnet-4', usage: { input_tokens: 1000 } } }) + '\n'
    );

    const res = await discoverUniversalFleet({
      claudeDir,
      codexDir,
      readSessionLogs: false,
      execTmux: async () => ''
    });
    assert.equal(res.nodes.length, 0, 'With readSessionLogs: false and 0 tmux panes, zero nodes should be discovered from ~/.claude');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('bin/cli.mjs --help documents --no-session-logs, --raw-capture, --tmux-socket and --tmux-session flags', async () => {
  const { stdout } = await execFileAsync(process.execPath, [path.join(root, 'bin/cli.mjs'), '--help']);
  assert.match(stdout, /--no-session-logs\b/);
  assert.match(stdout, /--raw-capture\b/);
  assert.match(stdout, /--tmux-socket\b/);
  assert.match(stdout, /--tmux-session\b/);
});

test('v3.14.0 TMUX isolation: --tmux-socket passes -L and --tmux-session excludes prod SSH panes BEFORE capture-pane', async () => {
  assert.equal(sanitizeTmuxSocketName('agents-sock_1'), 'agents-sock_1');
  assert.equal(sanitizeTmuxSocketName('../bad;rm'), '');
  assert.deepEqual(buildTmuxArgs('agents', ['list-panes', '-a']), ['-L', 'agents', 'list-panes', '-a']);
  assert.deepEqual(buildTmuxArgs('', ['list-panes', '-a']), ['list-panes', '-a']);

  assert.equal(resolveTmuxSocket({}, ['node', 'server.mjs', '--tmux-socket', 'ai-dev']), 'ai-dev');
  assert.equal(resolveTmuxSocket({ RIGCOMMANDER_TMUX_SOCKET: 'env-sock' }, ['node', 'server.mjs']), 'env-sock');
  assert.deepEqual(resolveTmuxSessionFilter({}, ['node', 'server.mjs', '--tmux-session', 'ai,codex-*']), ['ai', 'codex-*']);
  assert.equal(matchesTmuxSessionFilter('ai-payments', ['ai', 'codex-*']), true);
  assert.equal(matchesTmuxSessionFilter('codex-tests', ['ai', 'codex-*']), true);
  assert.equal(matchesTmuxSessionFilter('prod-ssh-db', ['ai', 'codex-*']), false);
  assert.equal(isSeatAllowedByTmuxFilter('prod-ssh-db@ops', { filterList: ['ai', 'codex-*'], knownTargets: new Map() }), false);
  assert.equal(isSeatAllowedByTmuxFilter('codex-tests@payments', { filterList: ['ai', 'codex-*'], knownTargets: new Map() }), true);

  const calls = [];
  const execTmux = async (argv) => {
    calls.push(argv);
    if (argv.includes('list-panes')) {
      return [
        'prod-ssh\t0\t0\t%1\tclaude\t/srv/prod\tprod-db\t1',
        'codex-tests\t0\t0\t%2\tcodex\t/tmp/payments\tcodex-tests\t1'
      ].join('\n');
    }
    return 'Working...\n';
  };
  const res = await discoverUniversalFleet({
    tmuxSocket: 'agents',
    tmuxSessionFilter: ['codex-*'],
    readSessionLogs: false,
    execTmux
  });
  assert.equal(res.nodes.length, 1, 'Only allowlisted session is discovered');
  assert.ok(res.nodes[0].canonicalSessionName.startsWith('codex-tests@'));
  assert.equal(res.nodes[0].tmuxAttachCommand, 'tmux -L agents attach -t codex-tests');
  assert.ok(calls.every(c => c[0] === '-L' && c[1] === 'agents'), 'Every tmux invocation must target -L agents');
  assert.ok(!calls.some(c => c.includes('%1')), 'Non-allowlisted prod-ssh pane %1 must NEVER be passed to capture-pane');
  assert.ok(calls.some(c => c.includes('capture-pane') && c.includes('%2')), 'Allowlisted pane %2 is captured');
});

test('v3.13.0–v3.14.0 Dark Cockpit UI contracts: monochrome master-OFF, collapsed inherited rows, standalone tmux WORK & quiet urgent strip', () => {
  const td = (k, vars) => tDeck('ru', k, vars);
  const offHtml = renderAutoConsentTabHtml({
    state: {
      config: { enabled: false, mode: 'dry_run', masterPaused: false, projects: {}, seats: {} },
      sessionGrants: [],
      pendingApprovals: [],
      recentRuns: []
    },
    rigs: ['payments-api'],
    agents: [
      { id: 'claude-api', shortName: 'claude-api' },
      { id: 'codex-tests', shortName: 'codex-tests' }
    ],
    td,
    deckLang: 'ru'
  });
  assert.match(offHtml, /class="ac-tab-wrap is-master-off"/);
  assert.match(offHtml, /class="ac-master-off-note"/);
  assert.match(offHtml, /class="ac-switch-note"/, 'Pre-armed CTX switch shows quiet inline pending text without button-like pill');
  assert.ok(!offHtml.includes('ac-switch-pill'), 'No bordered button-like switch status pills in master-OFF modal');
  assert.match(offHtml, /class="ac-inherit-disclosure"/, 'Identical inherited OFF agent rows collapse into disclosure so session grants stay unclipped');
  assert.match(offHtml, /class="ac-veto-caveat"/, 'Hard Veto strip includes honest wrapper-script boundary caveat');
  assert.ok(!offHtml.includes('ac-cmd-summary-kicker'), 'No defensive "NOT BUTTONS" kicker needed for flat inline legend');
  assert.ok(!offHtml.includes('ac-eff-chip is-off'), 'Inherited OFF rows omit redundant global-off chip');

  const offBadge = getAutoConsentModalBadge({ config: { enabled: false, mode: 'dry_run', masterPaused: false } }, td);
  assert.equal(offBadge.text, 'АВТО-СОГЛАСИЕ ВЫКЛ');

  const compactSeatHtml = renderSeatAutoConsentPickerHtml({
    seat: { id: 'codex-tests' },
    state: { config: { enabled: false, mode: 'dry_run', masterPaused: false, projects: {}, seats: {} }, sessionGrants: [] },
    td,
    lang: 'ru'
  });
  assert.match(compactSeatHtml, /class="ac-inspector-strip is-compact-off"/, 'Unconfigured master-OFF inspector auto-consent strip collapses cleanly');

  const escapeHtml = (s) => String(s ?? '');
  const standaloneInd = renderStateIndicatorHtml({ id: 'claude-api', state: 'working', assignedWorkCount: 1 }, { escapeHtml, deckLang: 'ru', td });
  assert.ok(standaloneInd.includes('Работает · 1 задача'), 'Standalone tmux working node shows status and task count instead of cryptic "1"');

  const urgentWarn = renderWarningSignsHtml({ deckLang: 'ru', escapeHtml, ageLabel: () => '', td }, { id: 'codex-tests', state: 'urgent', compactionsCount: 0 });
  assert.equal(urgentWarn, '', 'Urgent P0 HITL seat omits contradictory "Seat: nominal" strip');

  const landingSrc = fs.readFileSync(path.join(root, 'landing/index.html'), 'utf8');
  assert.ok(landingSrc.includes('npx rig-commander@{{APP_VERSION}} --read-only --no-session-logs'), 'Hero CLI command matches /guide with --no-session-logs');
  assert.ok(landingSrc.includes('class="sim-panes-grid"'), 'Desktop hero simulator mirrors /demo 2x2 tmux panes layout');
});

test('v3.24 Start Guide & --list-panes preflight: 0 capture-pane calls, session exclusion count & no fallback to default socket', async () => {
  const { stdout: helpOut } = await execFileAsync(process.execPath, [path.join(root, 'bin/cli.mjs'), '--help']);
  assert.match(helpOut, /--list-panes\b/);

  // 1. Missing named socket never falls back to default socket
  let calledArgs = null;
  const missingReport = await listScopedTmuxPanes({
    tmuxSocket: 'agents',
    execFileFn: async (_bin, args) => {
      calledArgs = args;
      throw new Error('no server running');
    }
  });
  assert.equal(calledArgs[0], '-L');
  assert.equal(calledArgs[1], 'agents');
  assert.equal(missingReport.serverRunning, false);
  assert.deepEqual(missingReport.matched, []);
  assert.match(formatScopedTmuxPanesReport(missingReport), /never falls back to default socket/);

  // 2. Session allowlist counts excluded prod SSH panes with 0 capture-pane calls
  const invocations = [];
  const filteredReport = await listScopedTmuxPanes({
    tmuxSocket: 'agents',
    tmuxSessions: 'ai,codex-*',
    execFileFn: async (_bin, args) => {
      invocations.push(args);
      return {
        stdout: [
          'prod-ssh\t0\t0\t%1\tssh\t/srv/prod\tprod\t1',
          'codex-api\t0\t0\t%2\tcodex\t/work/api\tcodex\t1'
        ].join('\n')
      };
    }
  });
  assert.equal(invocations.length, 1);
  assert.ok(!invocations[0].includes('capture-pane'), '--list-panes must never invoke capture-pane');
  assert.equal(filteredReport.matched.length, 1);
  assert.equal(filteredReport.excludedCount, 1);
  assert.equal(filteredReport.matched[0].sessionName, 'codex-api');
  assert.equal(filteredReport.matched[0].runtime, 'codex');

  // 3. Invalid socket name fails closed
  const badSock = await listScopedTmuxPanes({ tmuxSocket: '../evil' });
  assert.equal(badSock.ok, false);

  // 4. Start Guide interactive builder & Verify+Run exact binary present in landing/guide.html
  const guideSrc = fs.readFileSync(path.join(root, 'landing/guide.html'), 'utf8');
  assert.match(guideSrc, /selectStartTrack\('audit'\)/);
  assert.match(guideSrc, /\.\/node_modules\/\.bin\/rig-commander/, 'Guide Verify+Run executes the exact Sigstore-verified binary');
});

test('v3.24.1 Tracks B & C: Multi-rig above-the-fold summary chips, Checks 4/4 label & symmetrical project inheritance disclosure', () => {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  assert.equal(renderRigSummaryChipsHtml([{ id: 'lead@core-platform', state: 'working' }], { escapeHtml: esc }), '', 'Single rig hides summary strip');

  const multiChips = renderRigSummaryChipsHtml([
    { id: 'dev-check@core-platform', state: 'urgent' },
    { id: 'dev-coder@core-platform', state: 'working' },
    { id: 'qa@billing<xss>', state: 'waiting' }
  ], { escapeHtml: esc });
  assert.match(multiChips, /class="rig-summary-chip is-urgent"[^>]*data-rig-id="core-platform"/);
  assert.match(multiChips, /@core-platform <b>2<\/b> <span class="rig-chip-sig">🔴 1<\/span>/);
  assert.match(multiChips, /data-rig-id="billing&lt;xss&gt;"/, 'Untrusted rig IDs are HTML-escaped');
  assert.match(multiChips, /<span class="rig-chip-sig">🟠 1<\/span>/);

  assert.equal(tDeck('en', 'insp.proofAllOk'), 'Checks: 4/4');
  assert.equal(tDeck('ru', 'insp.proofAllOk'), 'Проверки: 4/4');

  const td = (k, vars) => tDeck('ru', k, vars);
  const multiRigOffHtml = renderAutoConsentTabHtml({
    state: {
      config: { enabled: false, mode: 'dry_run', masterPaused: false, projects: {}, seats: {} },
      sessionGrants: [],
      pendingApprovals: [],
      recentRuns: []
    },
    rigs: ['core-platform', 'billing-api'],
    agents: [
      { id: 'lead@core-platform', shortName: 'lead' },
      { id: 'qa@billing-api', shortName: 'qa' }
    ],
    td,
    deckLang: 'ru'
  });
  const disclosureMatches = multiRigOffHtml.match(/class="ac-inherit-disclosure"/g) || [];
  assert.equal(disclosureMatches.length, 2, 'Both project policies and seat policies collapse symmetrically when master is OFF');
});

test('v3.25.0 Sprint 1: honest demo simulation labels, inline HITL worktree overlap & click effect, 1280x720 dual-rig fit, crisp Auto-Consent draft switches', () => {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // 1. EN / RU parity for Demo Pause label & Live Pause action
  for (const lang of ['en', 'ru']) {
    assert.ok(tDeck(lang, 'hud.demoSim').length >= 6);
    assert.ok(tDeck(lang, 'hud.demoSimMobile').length >= 4);
    assert.ok(tDeck(lang, 'insp.impactNone').includes('0'));
    assert.ok(tDeck(lang, 'autoConsent.masterEnableDraft').length >= 10);
  }

  // 2. Inline HITL shared-worktree overlap warning + exact click-effect line ABOVE action buttons
  const ruTd = (k, vars) => tDeck('ru', k, vars);
  const hitlHtml = renderInteractivePromptOptionsHtml({
    td: ruTd,
    escapeHtml: esc,
    getControlLockAttrs: () => '',
    shortSeat: (s) => String(s || '').split('@')[0],
    deckLang: 'ru',
    isLive: false,
    agents: [{
      id: 'dev-check@core-platform',
      shortName: 'dev-check',
      cwd: 'core-platform',
      state: 'urgent',
      git: { conflictFilesCount: 1, conflictPeers: ['dev-coder4@core-platform', 'evil<xss>@rig'], isSharedCheckout: true, dirtyCount: 3 }
    }]
  }, 'dev-check@core-platform', '● Bash(npx playwright test)\n› 1. Да, разрешить один раз\n  2. Да, всегда разрешать в этом каталоге\n  3. Нет, отменить и сообщить агенту');
  assert.match(hitlHtml, /class="hitl-worktree-warn-btn"/);
  assert.ok(hitlHtml.includes('dev-coder4'));
  assert.ok(hitlHtml.includes('evil&lt;xss&gt;'), 'Conflict peer names must be HTML-escaped');
  const effectMatches = hitlHtml.match(/class="hitl-btn-effect"/g) || [];
  assert.equal(effectMatches.length, 2, 'Both Allow and Cancel buttons must embed their own exact action effect');
  assert.ok(hitlHtml.includes('1 Enter') && hitlHtml.includes('3 Enter'));
  assert.ok(hitlHtml.indexOf('hitl-worktree-warn-btn') < hitlHtml.indexOf('hitl-command-preview'));

  // 3. 1280x720 laptop canvas (936x581) keeps @core-platform and @kernel side-by-side above the fold with measuredBoxes
  const laptopLayout = computeTopologyLayout({
    agents: [
      { id: 'dev-owner@core-platform', rigId: 'core-platform', state: 'working', role: 'Owner' },
      { id: 'dev-coder@core-platform', rigId: 'core-platform', state: 'working', role: 'Coder' },
      { id: 'dev-coder4@core-platform', rigId: 'core-platform', state: 'working', role: 'Coder 4' },
      { id: 'dev-check@core-platform', rigId: 'core-platform', state: 'urgent', role: 'QA' },
      { id: 'dev-coder3@core-platform', rigId: 'core-platform', state: 'waiting', role: 'Coder 3', parked: true },
      { id: 'kernel-dev@kernel', rigId: 'kernel', state: 'working', role: 'Kernel Dev' },
      { id: 'kernel-qa@kernel', rigId: 'kernel', state: 'working', role: 'Kernel QA' }
    ],
    edges: [
      { from: 'dev-owner@core-platform', to: 'dev-coder@core-platform', liveActive: true },
      { from: 'dev-owner@core-platform', to: 'dev-coder4@core-platform', liveActive: true },
      { from: 'dev-coder4@core-platform', to: 'dev-check@core-platform', liveActive: true },
      { from: 'dev-check@core-platform', to: 'dev-owner@core-platform', liveActive: true, isP0: true },
      { from: 'kernel-dev@kernel', to: 'kernel-qa@kernel', liveActive: true }
    ],
    canvasWidth: 936,
    canvasHeight: 581,
    detailed: false,
    mode: 'dynamic',
    measuredBoxes: {
      'dev-owner@core-platform': { width: 172, height: 64 },
      'dev-coder@core-platform': { width: 160, height: 64 },
      'dev-coder3@core-platform': { width: 124, height: 26 },
      'dev-coder4@core-platform': { width: 166, height: 66 },
      'dev-check@core-platform': { width: 166, height: 164 },
      'kernel-dev@kernel': { width: 158, height: 63 },
      'kernel-qa@kernel': { width: 158, height: 63 }
    }
  });
  assert.equal(laptopLayout.rigClusters.length, 2);
  assert.ok(
    Math.abs(laptopLayout.rigClusters[0].yPct - laptopLayout.rigClusters[1].yPct) < 0.5,
    'Laptop 1280x720 must keep @core-platform and @kernel side-by-side on row 0 above the fold'
  );

  // 4. Auto-Consent master-OFF shows exactly 1 inline draft note (only on checked CTX switch, not 3x redundant OFF notes)
  const offHtml = renderAutoConsentTabHtml({
    state: { config: { enabled: false, mode: 'dry_run', masterPaused: false, projects: {}, seats: {} }, sessionGrants: [], pendingApprovals: [], recentRuns: [] },
    rigs: ['core-platform'],
    agents: [{ id: 'dev-check@core-platform', shortName: 'dev-check' }],
    td: ruTd,
    deckLang: 'ru'
  });
  const noteMatches = offHtml.match(/class="ac-switch-note"/g) || [];
  assert.equal(noteMatches.length, 1, 'Only the pre-armed ON switch carries inline draft note (zero redundant OFF notes)');
});

test('v3.25.0 Sprint 2: Hero Verify-before-npx CTA inversion, Guide Data-Access Scope Table & Passport 3-column Verify layout', () => {
  const landingSrc = fs.readFileSync(path.join(root, 'landing/index.html'), 'utf8');
  const guideSrc = fs.readFileSync(path.join(root, 'landing/guide.html'), 'utf8');
  const passportSrc = fs.readFileSync(path.join(root, 'landing/passport.html'), 'utf8');

  assert.match(landingSrc, /class="btn-verify-hero"/);
  assert.ok(landingSrc.indexOf('btn-verify-hero') < landingSrc.indexOf('heroCliCopyBox'), 'Verify package CTA must precede copyable npx command');
  assert.match(landingSrc, /data-i18n="pain\.hTopic"/, 'Mid-page pain comparison uses 4-row structured table');

  assert.match(guideSrc, /class="sg-scope-table"/, 'Guide displays explicit Data-Access Scope Table for --read-only --no-session-logs');
  assert.match(guideSrc, /publish\.yml/, 'Guide specifies expected Sigstore attestation workflow');
  assert.match(guideSrc, /--cap-drop=ALL/, 'Guide documents OS-level container isolation boundary');

  assert.match(passportSrc, /'sg\.c3': 'Проверка'/);
  assert.match(passportSrc, /'sg\.c3': 'Verify'/);
});

test('v3.26.0 Two-tier cognitive architecture, thumb-zone mobile Pause, Decision Queue (1), read-only HITL bridge & macOS/Linux OS isolation', () => {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const deckHtml = fs.readFileSync(path.join(root, 'openrig/index.html'), 'utf8');
  const landingSrc = fs.readFileSync(path.join(root, 'landing/index.html'), 'utf8');
  const guideSrc = fs.readFileSync(path.join(root, 'landing/guide.html'), 'utf8');

  // 1. Two-tier cognitive layout: view optics live in center-panel-header with inline idle counter; topbar hosts fleetRisksSummaryPill
  assert.match(deckHtml, /id="fleetRisksSummaryPill"/);
  const centerHeaderIdx = deckHtml.indexOf('class="panel-header center-panel-header"');
  const viewSlotIdx = deckHtml.indexOf('id="headerViewSlot"');
  const canvasWrapIdx = deckHtml.indexOf('class="canvas-wrap"');
  assert.ok(viewSlotIdx > centerHeaderIdx && viewSlotIdx < canvasWrapIdx, 'headerViewSlot must reside inside center-panel-header');
  assert.match(deckHtml, /id="btnHideIdleCount"/);

  const inlineRigTabs = renderRigSummaryChipsHtml([
    { id: 'dev-check@core-platform', state: 'urgent' },
    { id: 'kernel-dev@kernel', state: 'working' }
  ], { escapeHtml: esc, currentRigFilter: 'all', allLabel: 'Все' });
  assert.match(inlineRigTabs, /class="rig-summary-chip is-active"[^>]*data-rig-id="all"[^>]*>Все <b>2<\/b>/);

  // 2. Mobile thumb-zone Pause control inside #mobileBottomNav
  const navIdx = deckHtml.indexOf('id="mobileBottomNav"');
  const mobPauseIdx = deckHtml.indexOf('id="btnMobileBottomPause"');
  assert.ok(navIdx > 0 && mobPauseIdx > navIdx, 'btnMobileBottomPause must reside inside mobileBottomNav');

  // 3. Single-item Decision Queue header with wait age + Read-Only restart bridge with Cmd 📋 suffix
  const ruTd = (k, vars) => tDeck('ru', k, vars);
  const roHitlHtml = renderInteractivePromptOptionsHtml({
    td: ruTd,
    escapeHtml: esc,
    getControlLockAttrs: () => '',
    shortSeat: (s) => String(s || '').split('@')[0],
    deckLang: 'ru',
    isLive: true,
    readOnlyMode: true,
    agents: [{
      id: 'dev-check@core-platform',
      shortName: 'dev-check',
      cwd: 'core-platform',
      state: 'urgent',
      needsInputSince: Date.now() - 4 * 60000
    }]
  }, 'dev-check@core-platform', '● Bash(npm test)\nВыполнить эту команду?\n› 1. Да, разрешить один раз\n  2. Да, всегда разрешать в этом каталоге\n  3. Нет, отменить и сообщить агенту');
  assert.match(roHitlHtml, /class="hitl-queue-stepper is-single-queue"/, 'Single urgent item renders Decision Queue header');
  assert.match(roHitlHtml, /class="hitl-queue-age"/, 'Decision Queue displays wait age');
  assert.match(roHitlHtml, /class="action-pill hitl-readonly-copy-btn"[^>]*>[^<]*Cmd 📋<\/button>/, 'Read-only banner offers honest Cmd 📋 restart copy button');

  // 4. Hero 2-mode launch switch & Guide macOS sandbox-exec + Linux Docker isolation
  assert.match(landingSrc, /id="heroCliModeRo"/);
  assert.match(landingSrc, /id="heroCliModeRw"/);
  assert.match(guideSrc, /sandbox-exec -p/, 'Guide documents native macOS Seatbelt kernel isolation');
  assert.match(guideSrc, /docker run --rm --network host --read-only --cap-drop=ALL/, 'Guide documents Linux read-only Docker isolation');
});

test('v3.27.1 First-run clarity: HITL command on graph cards, empty-socket diagnosis, post-HITL demo bridge & landing/guide parity', () => {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // 1. detectLiveHitlPrompt extracts secret-redacted commandPreview & formatHitlWaitLabel never leaks raw permission_prompt
  const hitl = detectLiveHitlPrompt('● Bash(npx playwright test e2e/boundaries.spec.ts)\nRun this command?\n› 1. Allow once (y)\n  2. Always allow\n  3. Cancel (esc)');
  assert.equal(hitl.blocked, true);
  assert.equal(hitl.commandPreview, 'npx playwright test e2e/boundaries.spec.ts');

  const secretHitl = detectLiveHitlPrompt('● Bash(curl -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig" https://example.test)\nRun this command?\n› 1. Allow once (y)\n  2. Cancel (esc)');
  assert.equal(secretHitl.blocked, true);
  assert.ok(!secretHitl.commandPreview.includes('eyJhbGciOiJIUzI1NiJ9'), 'Secret token in HITL commandPreview must be redacted');

  assert.equal(formatHitlWaitLabel('permission_prompt', 'npm test', 'en'), 'Waiting to run: npm test');
  assert.equal(formatHitlWaitLabel('permission_prompt', 'npm test', 'ru'), 'Ждёт разрешения: npm test');
  assert.ok(!formatHitlWaitLabel('permission_prompt', '', 'en').includes('permission_prompt'));
  assert.ok(!formatHitlWaitLabel('permission_prompt', '', 'ru').includes('permission_prompt'));

  // 2. Urgent graph node card renders human-readable .node-hitl-line; non-urgent nodes render none
  const urgentLineRu = renderNodeHitlPromptLineHtml(
    { state: 'urgent', needsInputReason: 'permission_prompt', needsInputCommand: 'npx playwright test' },
    { deckLang: 'ru', escapeHtml: esc }
  );
  assert.match(urgentLineRu, /class="node-hitl-line"/);
  assert.ok(urgentLineRu.includes('Ждёт разрешения: npx playwright test'));
  assert.equal(renderNodeHitlPromptLineHtml({ state: 'working', needsInputCommand: 'npm test' }, { deckLang: 'en', escapeHtml: esc }), '');

  // 3. Startup empty-deck diagnosis explains isolated --tmux-socket and offers honest Cmd 📋 restart
  const fakeRoot = { innerHTML: '', dataset: {}, querySelector: () => null, addEventListener() {}, removeEventListener() {} };
  const startupCtrl = createStartupController({
    root: fakeRoot,
    td: (key, vars) => tDeck('ru', key, vars),
    origin: 'http://127.0.0.1:7440'
  });
  startupCtrl.telemetry({
    timestamp: new Date().toISOString(),
    discoveryMode: 'universal',
    readOnlyMode: true,
    tmuxSocket: 'agents',
    tmuxSessions: '',
    availableRigs: [],
    nodes: []
  });
  assert.match(fakeRoot.innerHTML, /class="startup-empty-diag is-isolated"/);
  assert.ok(fakeRoot.innerHTML.includes('tmux -L agents'));
  assert.match(fakeRoot.innerHTML, /data-startup="copy-default"[^>]*>[^<]*Cmd 📋<\/button>/);

  // --list-panes report also tips user when isolated socket has 0 panes
  const emptySockReport = formatScopedTmuxPanesReport({
    ok: true,
    socket: 'agents',
    sessionFilter: [],
    serverRunning: false,
    matched: [],
    excludedCount: 0
  });
  assert.ok(emptySockReport.includes('without --tmux-socket agents'));

  // 4. Post-HITL demo next-step card appears in /demo right after verified HITL answer (never in live mode)
  const demoAuditHtml = renderActionAuditHtml({
    isLive: false,
    td: (k, vars) => tDeck('ru', k, vars),
    escapeHtml: esc,
    ontologySnapshot: {
      actionRecords: [{
        execId: 'demo-1234',
        actionId: 'answer_prompt_option',
        targetSeatId: 'dev-check@core-platform',
        payloadPreview: '1 Enter',
        executedAt: new Date().toISOString(),
        postconditionStatus: 'verified',
        postconditionDetail: 'выход из needs-input'
      }]
    }
  }, 'dev-check@core-platform');
  assert.match(demoAuditHtml, /id="demoPostHitlLocalCard"/);
  assert.match(demoAuditHtml, /class="action-pill demo-next-copy-btn"[^>]*>[^<]*Cmd 📋<\/button>/);
  assert.match(demoAuditHtml, /href="\/guide\?track=tmux#quickstart"/);

  const liveAuditHtml = renderActionAuditHtml({
    isLive: true,
    td: (k, vars) => tDeck('en', k, vars),
    escapeHtml: esc,
    ontologySnapshot: {
      actionRecords: [{
        execId: 'exec-1234',
        actionId: 'answer_prompt_option',
        targetSeatId: 'dev-check@core-platform',
        payloadPreview: '1 Enter',
        executedAt: new Date().toISOString(),
        postconditionStatus: 'verified',
        postconditionDetail: 'verified'
      }]
    }
  }, 'dev-check@core-platform');
  assert.ok(!liveAuditHtml.includes('demoPostHitlLocalCard'), 'Live deck must never render demo next-step CTA');

  // 5. Landing & Guide alignment checks
  const landingSrc = fs.readFileSync(path.join(root, 'landing/index.html'), 'utf8');
  const guideSrc = fs.readFileSync(path.join(root, 'landing/guide.html'), 'utf8');
  assert.ok(landingSrc.indexOf('id="comparison"') < landingSrc.indexOf('id="security-guarantees"'), 'Pain comparison section must precede detailed 7-card security strip');
  assert.match(landingSrc, /class="sim-body radar-collapsed" id="simBodyGrid"/, 'Hero simulator opens right HITL inspector by default on desktop');
  assert.match(landingSrc, /'waitlist\.badge': '🚀 PRO \/ TEAM EARLY ACCESS'/);
  assert.match(landingSrc, /'waitlist\.badge': '🚀 РАННИЙ ДОСТУП К PRO \/ TEAM'/);
  assert.match(guideSrc, /id="sgOutcomeHint"/);
  assert.match(guideSrc, /params\.get\('track'\)/);
});
