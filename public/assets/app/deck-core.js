// RigCommander Core Runtime State, Demo Presets, Auth Fetch & Topbar/Resilience/Auto-Consent Init.
let IS_LIVE = false;
let IS_READ_ONLY_MODE = false;
let resilienceUi = null;
let startupUi = null, startupTelemetryFresh = false, startupUsageKnown = false;
let startupPageActive = true, restartTelemetryPolling = () => {};
const startupRequests = new Set();
function startupRequest() { const controller = new AbortController(); startupRequests.add(controller); const timer = setTimeout(() => controller.abort('timeout'), 12000); return { controller, signal: controller.signal, done() { clearTimeout(timer); startupRequests.delete(controller); } }; }
function cancelStartupRequests(reason) { for (const c of startupRequests) c.abort(reason); }
let autoConsentUi = null;
const IS_OFFLINE_DEMO = /^\/demo(?:\/|$)/.test(location.pathname);
let demoPreset = 'openrig'; // 'openrig' | 'universal'
const OPENRIG_DEMO_BACKUP = {
  agents: JSON.parse(JSON.stringify(AGENTS)),
  edges: JSON.parse(JSON.stringify(EDGES)),
  qitems: JSON.parse(JSON.stringify(LIVE_QITEMS)),
  decisions: JSON.parse(JSON.stringify(RECENT_DECISIONS)),
  lanes: JSON.parse(JSON.stringify(SLICES_LANES)),
  envelopes: JSON.parse(JSON.stringify(PAIR_ENVELOPES))
};

if (!IS_OFFLINE_DEMO) {
  AGENTS.length = 0; EDGES.length = 0; LIVE_QITEMS.length = 0; RECENT_DECISIONS.length = 0; SLICES_LANES.length = 0;
  PAIR_ENVELOPES = {}; selectedAgentId = '';
}
function updateStartupPresentation() {
  if (IS_OFFLINE_DEMO) return;
  const layout = document.getElementById('mainLayout');
  if (layout) layout.inert = !startupTelemetryFresh;
  const badge = document.getElementById('liveConnectionBadge');
  if (badge) {
    const pill = typeof StartupView !== 'undefined' && typeof StartupView.formatStartupPill === 'function'
      ? StartupView.formatStartupPill(startupUi?.state, { td, telemetryFresh: startupTelemetryFresh })
      : { tone: startupTelemetryFresh ? 'live' : 'checking', label: td(startupTelemetryFresh ? 'startup.bridgeReply' : 'startup.checking'), title: td('startup.checking') };
    badge.dataset.tone = pill.tone;
    badge.title = pill.title;
    badge.classList.toggle('offline', pill.tone !== 'live');
    badge.innerHTML = `<span class="live-conn-dot" aria-hidden="true"></span><span class="live-conn-text">${escapeHtml(pill.label)}</span><span class="live-conn-caret" aria-hidden="true">▾</span>`;
  }
  if (!startupUsageKnown || !startupTelemetryFresh) { const pill = document.getElementById('finopsPillText'); if (pill) pill.textContent = td('startup.state.unknown') + ' · CTX —'; }
  if (!startupTelemetryFresh || !AGENTS.length) { const triage = document.getElementById('triageBadge'); if (triage) { triage.textContent = td('startup.state.unknown'); triage.style.color = '#94a3b8'; triage.style.borderColor = '#334155'; } }
}

function buildUniversalTmuxPresetData(lang = deckLang) {
  return window.DemoFixtures && typeof window.DemoFixtures.buildUniversalTmuxPresetData === 'function'
    ? window.DemoFixtures.buildUniversalTmuxPresetData(lang)
    : { agents: [], edges: [] };
}

function setDemoPreset(nextPreset, silent = false) {
  if (!IS_OFFLINE_DEMO || IS_LIVE) return;
  const target = nextPreset === 'universal' ? 'universal' : 'openrig';
  demoPreset = target;
  document.body?.classList?.toggle('demo-preset-universal', demoPreset === 'universal');
  currentSliceFilter = 'all';
  Object.keys(DEMO_SCREEN_OVERRIDES).forEach(k => delete DEMO_SCREEN_OVERRIDES[k]);
  Object.keys(lastScreenBySeat).forEach(k => delete lastScreenBySeat[k]);

  if (demoPreset === 'universal') {
    const uni = buildUniversalTmuxPresetData(deckLang);
    AGENTS.splice(0, AGENTS.length, ...uni.agents);
    EDGES.splice(0, EDGES.length, ...uni.edges);
    LIVE_QITEMS.splice(0, LIVE_QITEMS.length);
    RECENT_DECISIONS.splice(0, RECENT_DECISIONS.length);
    SLICES_LANES.splice(0, SLICES_LANES.length);
    PAIR_ENVELOPES = {};
    selectedAgentId = 'codex-tests';
    const layoutEl = document.getElementById('mainLayout');
    if (layoutEl && localStorage.getItem('openrig_sidebar_left') === null) {
      layoutEl.classList.remove('left-collapsed');
      updateSidebarUi();
    }
  } else {
    AGENTS.splice(0, AGENTS.length, ...JSON.parse(JSON.stringify(OPENRIG_DEMO_BACKUP.agents)));
    EDGES.splice(0, EDGES.length, ...JSON.parse(JSON.stringify(OPENRIG_DEMO_BACKUP.edges)));
    LIVE_QITEMS.splice(0, LIVE_QITEMS.length, ...JSON.parse(JSON.stringify(OPENRIG_DEMO_BACKUP.qitems)));
    RECENT_DECISIONS.splice(0, RECENT_DECISIONS.length, ...JSON.parse(JSON.stringify(OPENRIG_DEMO_BACKUP.decisions)));
    SLICES_LANES.splice(0, SLICES_LANES.length, ...JSON.parse(JSON.stringify(OPENRIG_DEMO_BACKUP.lanes)));
    PAIR_ENVELOPES = JSON.parse(JSON.stringify(OPENRIG_DEMO_BACKUP.envelopes));
    selectedAgentId = 'dev-check@core-platform';
    const layoutEl = document.getElementById('mainLayout');
    if (layoutEl && localStorage.getItem('openrig_sidebar_left') === null) {
      layoutEl.classList.add('left-collapsed');
      updateSidebarUi();
    }
  }

  liveScreenCapture = getDemoTerminalCapture(selectedAgentId);
  lastScreenBySeat[selectedAgentId] = liveScreenCapture;
  seedDemoOntologyState();
  if (renderRigPicker) applyRigCatalog(window.ONTOLOGY_SNAPSHOT.rigs, window.ONTOLOGY_SNAPSHOT.seats);
  localizeDemoData(deckLang);
  rebuildDemoIntelligence();
  syncDemoHeader();
  if (!silent) {
    renderTriageStrip();
    renderReservoirs();
    renderWaitRadarAndDecisions();
    renderTopology();
    renderSwimlanes();
    renderInspectorAndScorecards(true);
    autoConsentUi?.renderAll?.();
    syncMobileRadarBadge();
    updateAlertsAndTitle();
  }
}

function buildInteractiveLaunchCmd() {
  const verMeta = typeof document !== 'undefined' && document.querySelector ? document.querySelector('meta[name="app-version"]')?.getAttribute('content') : '';
  const pkgRef = verMeta && !verMeta.includes('APP_VERSION') ? `rig-commander@${verMeta}` : 'rig-commander@latest';
  const parts = ['npx', pkgRef];
  const sock = typeof window !== 'undefined' && window.LIVE_TMUX_SOCKET ? String(window.LIVE_TMUX_SOCKET).trim() : '';
  const sess = typeof window !== 'undefined' && window.LIVE_TMUX_SESSIONS ? String(window.LIVE_TMUX_SESSIONS).trim() : '';
  if (sock) parts.push('--tmux-socket', sock);
  if (sess) parts.push('--tmux-session', sess);
  return parts.join(' ');
}

function copyInteractiveLaunchCmd() {
  const cmd = buildInteractiveLaunchCmd();
  if (typeof copyCmd === 'function') {
    copyCmd(cmd, td('hud.readOnlyCopiedToast'));
  } else if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    void navigator.clipboard.writeText(cmd);
    if (typeof showToast === 'function') showToast(td('hud.readOnlyCopiedToast'));
  }
}

function syncReadOnlyModeUi(flag) {
  IS_READ_ONLY_MODE = Boolean(flag);
  document.body?.classList?.toggle('read-only-mode', IS_READ_ONLY_MODE);
  const badge = document.getElementById('readOnlyModeBadge');
  if (badge) {
    badge.hidden = !IS_READ_ONLY_MODE;
    badge.textContent = td('hud.readOnlyBadge');
    badge.title = `${td('hud.readOnlyTip')}: ${buildInteractiveLaunchCmd()}`;
  }
}

function deckFetch(resource, options) {
  // The public sandbox never discovers a bridge, even on an API-capable origin.
  if (IS_OFFLINE_DEMO && !String(resource).startsWith('data:')) return Promise.reject(new Error('Offline sandbox'));
  const method = String((options && options.method) || 'GET').toUpperCase();
  const urlStr = String(resource || '');
  if (method !== 'GET' && method !== 'HEAD' && urlStr.startsWith('/api/') && typeof DECK_TOKEN === 'string' && DECK_TOKEN) {
    const hdrs = new Headers((options && options.headers) || {});
    if (!hdrs.has('X-Deck-Token')) hdrs.set('X-Deck-Token', DECK_TOKEN);
    return window.fetch(resource, { ...options, headers: hdrs });
  }
  return window.fetch(resource, options);
}

function syncDemoHeader() {
  document.body?.classList?.toggle('demo-mode', IS_OFFLINE_DEMO);
  document.body?.classList?.toggle('demo-preset-universal', !IS_LIVE && demoPreset === 'universal');
  const back = document.getElementById('demoBackLink');
  if (back) back.hidden = !IS_OFFLINE_DEMO;
  const presetSw = document.getElementById('demoPresetSwitch');
  if (presetSw) presetSw.hidden = !IS_OFFLINE_DEMO;
  const btnUni = document.getElementById('btnPresetUniversal');
  const btnRig = document.getElementById('btnPresetOpenRig');
  if (btnUni) {
    btnUni.classList.toggle('active', demoPreset === 'universal');
    btnUni.title = td('preset.universalTip');
  }
  if (btnRig) {
    btnRig.classList.toggle('active', demoPreset !== 'universal');
    btnRig.title = td('preset.openrigTip');
  }
  const copyLbl = document.getElementById('btnCopyStatusLabel');
  const copyBtn = document.getElementById('btnCopyStatusCmd');
  if (copyLbl) copyLbl.textContent = demoPreset === 'universal' ? td('cmd.copyTmuxLs') : td('cmd.copyRigStatus');
  if (copyBtn) copyBtn.title = demoPreset === 'universal' ? 'tmux ls' : 'rig status';
  if (!IS_OFFLINE_DEMO) return;
  const badge = document.getElementById('liveConnectionBadge');
  if (badge) {
    badge.textContent = td('demo.sandboxBadge');
    badge.classList.remove('offline');
    badge.removeAttribute('aria-haspopup');
    badge.removeAttribute('aria-expanded');
    badge.disabled = true;
  }
  const sub = document.getElementById('lastSyncSubtitle');
  if (sub) sub.textContent = demoPreset === 'universal' ? td('preset.universalSub') : td('demo.sandboxSubtitle');
}

function toggleReservoirsPopover(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  closeKeyboardHelpPopover();
  const pop = document.getElementById('reservoirsPopover');
  const btn = document.getElementById('btnFinopsPill');
  if (!pop || !btn) return;
  const nextOpen = pop.hidden;
  pop.hidden = !nextOpen;
  btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
}

function closeReservoirsPopover() {
  const pop = document.getElementById('reservoirsPopover');
  const btn = document.getElementById('btnFinopsPill');
  if (pop) pop.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function renderKeyboardHelpPopover() {
  const pop = document.getElementById('keyboardHelpPopover');
  if (!pop) return;
  pop.innerHTML = `
    <div class="kbd-help-title">${escapeHtml(td('help.title'))}</div>
    <div class="kbd-help-list">
      <div class="kbd-help-row"><kbd>G</kbd><span>${escapeHtml(td('help.keysGraph'))}</span></div>
      <div class="kbd-help-row"><kbd>⌘K</kbd><span>${escapeHtml(td('help.keysPalette'))}</span></div>
      <div class="kbd-help-row"><kbd>F</kbd><span>${escapeHtml(td('help.keysFull'))}</span></div>
      <div class="kbd-help-row"><kbd>Esc</kbd><span>${escapeHtml(td('help.keysEsc'))}</span></div>
    </div>
    <button type="button" class="triage-refresh-btn" style="width:100%; justify-content:center; margin-top:8px; border-color:rgba(0,240,255,0.45); color:#67e8f9;" onclick="closeKeyboardHelpPopover(); toggleSaTour()">${escapeHtml(td('help.startTour'))}</button>
  `;
}

function toggleKeyboardHelpPopover(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  closeReservoirsPopover();
  const pop = document.getElementById('keyboardHelpPopover');
  const btn = document.getElementById('btnKeyboardHelp');
  if (!pop || !btn) return;
  const nextOpen = pop.hidden;
  if (nextOpen) {
    const tools = btn.closest('details');
    if (tools) tools.open = false;
    renderKeyboardHelpPopover();
  }
  pop.hidden = !nextOpen;
  btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
}

function closeKeyboardHelpPopover() {
  const pop = document.getElementById('keyboardHelpPopover');
  const btn = document.getElementById('btnKeyboardHelp');
  if (pop) pop.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function syncModalBackgroundInert() {
  if (!document || typeof document.querySelector !== 'function') return;
  const anyOpen = Boolean(document.querySelector('.modal-overlay.open, .palette-overlay.open'));
  const targets = [
    document.getElementById('triageStrip'),
    document.querySelector('.hud-header'),
    document.getElementById('mainLayout'),
    document.getElementById('mobileBottomNav')
  ].filter(Boolean);
  for (const el of targets) {
    el.inert = anyOpen;
    if (anyOpen) el.setAttribute('aria-hidden', 'true');
    else el.removeAttribute('aria-hidden');
  }
}

function initCompactTriageTools() {
  const host = document.querySelector('#triageStrip .triage-meta');
  if (!host) return;
  if (host.querySelector('details.triage-tools')) return;
  const menu = document.createElement('details');
  menu.id = 'triageToolsMenu';
  menu.className = 'triage-tools';
  const summary = document.createElement('summary');
  summary.setAttribute('aria-label', td('demo.tools'));
  summary.innerHTML = `<span class="tools-lbl-desktop" data-i18n="demo.tools">${escapeHtml(td('demo.tools'))}</span><span class="tools-lbl-mobile" aria-hidden="true">⚙️</span>`;
  const body = document.createElement('div');
  body.className = 'triage-tools-body';
  // Keep independent safety controls (Auto-Consent, Input Lock, Update) directly accessible in Zone 3.
  const keepDirect = new Set(['btnFleetPause', 'btnAutoConsentTop', 'btnReloadStaleTab', 'btnAppUpdate']);
  const scopeSlot = document.getElementById('centerScopeSlot');
  if (scopeSlot) {
    const rigSel = document.getElementById('rigFilterSelect');
    if (rigSel) scopeSlot.appendChild(rigSel);
  }
  const swimToggleBtn = document.getElementById('btnToggleSwimlanes');
  const sliceSel = document.getElementById('sliceFilterSelect');
  if (swimToggleBtn && swimToggleBtn.parentElement && sliceSel) {
    sliceSel.addEventListener('click', (ev) => ev.stopPropagation());
    swimToggleBtn.parentElement.insertBefore(sliceSel, swimToggleBtn.parentElement.firstChild);
  }
  const toolGroups = [
    { key: 'tools.grpSaDss', ids: ['btnFleetAdvisor', 'btnShiftDigest', 'btnShareCard'] },
    { key: 'tools.grpSettings', ids: ['btnGuardrails', 'btnConsentSettings', 'btnRefresh', 'btnPwaInstall', 'btnMobileQr', 'btnCopyStatusCmd'] },
    { key: 'tools.grpPerceptual', ids: ['btnAudioRadar', 'btnFullscreen', 'graphLayoutSwitch'] },
    { key: 'tools.grpLearn', ids: ['btnKeyboardHelp', 'btnSaTour', 'btnDemoQuest', 'linkPassportTool', 'linkGuideTool', 'demoBackLink'] }
  ];
  const placed = new Set();
  for (const grp of toolGroups) {
    const els = grp.ids
      .map(id => document.getElementById(id))
      .filter(el => el && !keepDirect.has(el.id));
    if (!els.length) continue;
    const sec = document.createElement('div');
    sec.className = 'tools-section';
    const hdr = document.createElement('div');
    hdr.className = 'tools-section-title';
    hdr.dataset.i18n = grp.key;
    hdr.textContent = td(grp.key);
    const row = document.createElement('div');
    row.className = 'tools-section-items';
    for (const el of els) {
      placed.add(el);
      row.appendChild(el);
    }
    sec.append(hdr, row);
    body.appendChild(sec);
  }
  const staging = document.getElementById('triageToolsStaging');
  if (staging) {
    for (const el of [...staging.querySelectorAll(':scope > button, :scope > a')]) {
      if (!keepDirect.has(el.id) && !placed.has(el)) body.appendChild(el);
    }
    staging.remove();
  }
  // Append any remaining non-direct controls safely
  for (const el of [...host.querySelectorAll(':scope > button, :scope > a')]) {
    if (!keepDirect.has(el.id) && !placed.has(el)) body.appendChild(el);
  }
  const mobileQuick = document.createElement('div');
  mobileQuick.className = 'triage-tools-mobile-only';
  body.prepend(mobileQuick);
  menu.append(summary, body);
  host.appendChild(menu);

  // Reparent the actual controls at each breakpoint, preserving their state and listeners.
  function moveToToolsWhen(query, id, overflow) {
    const media = window.matchMedia(query);
    const control = document.getElementById(id);
    if (!control) return;
    const home = control.parentElement;
    const place = () => (media.matches ? overflow : home).appendChild(control);
    place();
    media.addEventListener('change', place);
  }
  const overflow = document.createElement('div');
  overflow.className = 'header-overflow';
  body.prepend(overflow);
  if (IS_OFFLINE_DEMO) moveToToolsWhen('(max-width: 1839px)', 'demoPresetSwitch', body);
  moveToToolsWhen('(max-width: 768px)', 'deckLangToggle', mobileQuick);

  const strip = document.getElementById('triageStrip');
  const brand = strip.querySelector('.topbar-left');
  const stats = strip.querySelector('.topbar-center');
  const language = strip.querySelector('.triage-right-cluster');
  const paletteSlot = document.getElementById('headerPaletteSlot');
  const viewSlot = document.getElementById('headerViewSlot');
  const centerActions = document.getElementById('headerCenterActions');
  const viewActions = document.getElementById('headerViewActions');
  const centerWidth = centerActions ? centerActions.offsetWidth : 0;
  const viewWidth = viewActions ? viewActions.offsetWidth : 0;

  function placeGroup(group, target) {
    if (!group || !target || group.parentElement === target) return;
    const focused = group.contains(document.activeElement) && document.activeElement;
    target.appendChild(group);
    if (focused) (target === overflow && !menu.open ? summary : focused).focus();
  }

  function fitHeaderActions() {
    const style = getComputedStyle(strip);
    const gap = parseFloat(style.columnGap) || 0;
    const spare = strip.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
      - brand.offsetWidth - stats.offsetWidth - host.offsetWidth - language.offsetWidth - 4 * gap;
    const desktop = window.matchMedia('(min-width: 769px)').matches;
    const paletteFits = desktop && spare >= centerWidth + 2;
    placeGroup(centerActions, paletteFits ? paletteSlot : overflow);
    if (viewSlot && strip.contains(viewSlot)) {
      const viewsFit = paletteFits && spare >= centerWidth + viewWidth + 10;
      placeGroup(viewActions, viewsFit ? viewSlot : overflow);
    }
  }
  fitHeaderActions();
  // Text width can change with language, telemetry, safety state or conditional update buttons.
  if (typeof ResizeObserver === 'function') {
    const headerSizes = new ResizeObserver(fitHeaderActions);
    for (const element of [strip, brand, stats, language, ...host.children]) {
      headerSizes.observe(element);
    }
  } else {
    window.addEventListener('resize', fitHeaderActions);
  }
  body.addEventListener('click', event => {
    if (event.target.closest('select')) return;
    if (event.target.closest('button, a')) menu.open = false;
  });
  document.addEventListener('click', (e) => {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
    const finWrap = document.getElementById('finopsPillWrap');
    if (finWrap && !finWrap.contains(e.target)) closeReservoirsPopover();
    const kbdPop = document.getElementById('keyboardHelpPopover');
    const kbdBtn = document.getElementById('btnKeyboardHelp');
    if (kbdPop && !kbdPop.hidden && !kbdPop.contains(e.target) && (!kbdBtn || !kbdBtn.contains(e.target))) {
      closeKeyboardHelpPopover();
    }
    const quietPop = document.querySelector('#quietClustersPill details.quiet-clusters-popover[open]');
    if (quietPop && !quietPop.contains(e.target)) quietPop.open = false;
  });
}

function initResilienceUi() {
  const demo = IS_OFFLINE_DEMO;
  const demoOutage = demo && new URLSearchParams(location.search).get('track') === 'resilience';
  resilienceUi = ResilienceView.createResilienceController({
    root: document.getElementById('resilienceRoot'),
    pillRoot: document.getElementById('topbarResiliencePillRoot'),
    modalRoot: document.getElementById('resilienceModalRoot'),
    td, lang: () => deckLang, demo, demoOutage, isLive: () => !IS_OFFLINE_DEMO,
    onStatus: value => {
      window.LIVE_RESILIENCE_STATUS = value || null;
      startupUi?.recovery(value);
      updateStartupPresentation();
      const adv = document.getElementById('fleetAdvisorModal');
      if (adv && adv.classList.contains('open') && typeof activeFleetView !== 'undefined' && activeFleetView === 'health' && typeof renderFleetAdvisorModal === 'function') {
        renderFleetAdvisorModal();
      }
    },
    onError: () => startupUi?.recoveryError(),
    pendingStorage: (() => { try { return sessionStorage; } catch { return null; } })(),
    copyCommand: text => navigator.clipboard.writeText(text),
    getJson: async endpoint => {
      const request = startupRequest();
      try { const res = await deckFetch(endpoint, { cache: 'no-store', signal: request.signal });
        if (!res.ok) throw new Error(td('resilience.statusUnknown')); return await res.json();
      } finally { request.done(); }
    },
    postJson: async (endpoint, payload) => {
      const { res, data } = await deckPostJson(endpoint, payload, {
        skipEndpointGuard: endpoint === '/api/resilience/plan' || endpoint === '/api/resilience/hygiene/plan'
      });
      if (!res.ok) {
        const error = new Error(data?.error || td('resilience.statusUnknown'));
        error.receipt = data?.receipt;
        throw error;
      }
      return data;
    }
  });
  resilienceUi.refresh();
  document.getElementById('btnRefresh')?.addEventListener('click', () => resilienceUi.refresh());
}

function initAutoConsentUi() {
  if (typeof AutoConsentView === 'undefined' || !AutoConsentView?.createAutoConsentController) return;
  if (autoConsentUi) return;
  const isAutoConsentTrack = IS_OFFLINE_DEMO && ['auto-consent', 'autoconsent', 'auto_consent'].includes(
    (new URLSearchParams(location.search).get('track') || '').toLowerCase().trim()
  );
  autoConsentUi = AutoConsentView.createAutoConsentController({
    hudRoot: document.getElementById('autoConsentHudRoot'),
    topBtn: document.getElementById('btnAutoConsentTop'),
    topBadge: document.getElementById('btnAutoConsentStateBadge'),
    toastRoot: document.getElementById('autoConsentToastRoot'),
    inspectorRoot: document.getElementById('autoConsentInspectorRoot'),
    demoBarRoot: document.getElementById('autoConsentDemoBarRoot'),
    guardrailsBodyRoot: document.getElementById('guardrailsModalBody'),
    hitlRoots: [
      document.getElementById('nodeInspector'),
      document.getElementById('modalTerminalCtrlMount')
    ].filter(Boolean),
    td,
    lang: () => deckLang,
    demo: IS_OFFLINE_DEMO,
    demoTrack: isAutoConsentTrack,
    isLive: () => !IS_OFFLINE_DEMO && Boolean(IS_LIVE || getDeckToken()),
    getAgents: () => AGENTS,
    getRigs: () => {
      if (!IS_LIVE && demoPreset === 'universal') {
        return ['payments-api'];
      }
      if (window.ONTOLOGY_SNAPSHOT && Array.isArray(window.ONTOLOGY_SNAPSHOT.rigs) && window.ONTOLOGY_SNAPSHOT.rigs.length > 0) {
        return window.ONTOLOGY_SNAPSHOT.rigs;
      }
      return [...new Set(AGENTS.map(a => String(a?.id || '').split('@')[1]).filter(Boolean))];
    },
    getSelectedSeat: () => AGENTS.find(a => a.id === selectedAgentId && inCurrentRig(a.id)) || null,
    getJson: async (endpoint) => {
      const res = await deckFetch(endpoint, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    postJson: async (endpoint, payload) => {
      const { res, data } = await deckPostJson(endpoint, payload, { skipEndpointGuard: true });
      if (!res.ok || data?.ok === false) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    },
    sendAllowOnce: (seatId, statusElId, controlEl) => {
      sendTerminalKey(seatId, '1 Enter', statusElId || 'cmdSendStatus', 'answer_prompt_option', controlEl);
    },
    onOpenTab: () => openGuardrailsModal('auto-consent'),
    onCloseModal: () => closeGuardrailsModal(),
    onGuardrailsRerender: () => {
      const gm = document.getElementById('guardrailsModal');
      if (gm && gm.classList.contains('open') && activeGuardrailsTab === 'auto-consent') {
        renderGuardrailsModal();
      }
    },
    onDemoScreenUpdate: ({ seatId, screenText, seatState, reason, ctxPct }) => {
      if (!seatId || IS_LIVE) return;
      const a = AGENTS.find(x => x.id === seatId);
      if (a) {
        if (typeof ctxPct === 'number' && Number.isFinite(ctxPct)) {
          a.ctxPct = ctxPct;
          if (a.ctxWindowSize) a.ctxUsedTokens = Math.round(a.ctxWindowSize * (ctxPct / 100));
        }
        if (seatState === 'urgent') {
          a.state = 'urgent';
          a.needsInputCount = 1;
          a.needsInputReason = reason || 'permission_prompt';
          a.activityLabel = `🚨 ${td('demo.needsInput')}`;
          a.isAnomaly = true;
        } else if (seatState === 'working') {
          a.state = 'working';
          a.needsInputCount = 0;
          a.needsInputReason = '';
          a.activityLabel = `🟢 ${td('demo.working')}`;
          a.reworkBadge = `✅ ${td('demo.hitlConfirmed')}`;
          a.isAnomaly = false;
        }
      }
      if (typeof screenText === 'string') {
        lastScreenBySeat[seatId] = screenText;
        if (selectedAgentId === seatId) liveScreenCapture = screenText;
      }
      rebuildDemoIntelligence();
      renderTriageStrip();
      renderWaitRadarAndDecisions();
      renderTopology();
      renderInspectorAndScorecards(false);
      if (modalSeatId === seatId && typeof screenText === 'string') {
        updateModalScreen(seatId, screenText);
      }
    },
    onToastNotice: (msg) => {
      if (!msg) return;
      const t = document.getElementById('copyToast');
      if (!t) return;
      t.textContent = msg;
      t.style.display = 'block';
      setTimeout(() => { if (t.textContent === msg) t.style.display = 'none'; }, 2800);
    }
  });
  if (!IS_OFFLINE_DEMO && IS_LIVE) {
    autoConsentUi.refresh();
  }
}
let autoFollow = true;
let audioRadarOn = false;
let desktopNotificationsOn = false;
let lastFaviconKey = '';
let audioCtx = null;
let prevAlertKeys = new Set();
let selectedEdgeIdx = null;
let modalSeatId = null;
let hoveredAgentId = null;
let currentSliceFilter = 'all';
let currentRigFilter = 'all';
let rigSelection = 'all';
let savedRigSelection = 'all';
let rigCatalog = [];
let renderRigPicker;
const inCurrentRig = id => seatInRigScope(currentRigFilter, id);

function updateRigPicker() {
  renderRigPicker?.(rigSelection, rigCatalog, td);
  const empty = document.getElementById('rigScopeEmpty');
  if (empty) empty.hidden = rigSelection === 'all' || rigSelection.length > 0;
}

function applyRigCatalog(rigs, seats = []) {
  const nextRigs = Array.isArray(rigs) ? rigs : [];
  rigCatalog = nextRigs;
  if (nextRigs.length === 0) {
    // Never wipe the operator's saved rig selection during a transient empty/reconnect poll.
    rigSelection = savedRigSelection;
    currentRigFilter = buildRigScope(savedRigSelection === 'all' ? 'all' : [].concat(savedRigSelection), [], seats);
    paletteIndexCache = null;
    updateRigPicker();
    return;
  }
  // One-time legacy display-name migration (e.g. 'East' -> ['id-0']) without pruning transient misses.
  if (typeof savedRigSelection === 'string' && savedRigSelection !== 'all') {
    const migrated = reconcileRigSelection(savedRigSelection, nextRigs);
    if (migrated.length > 0) {
      savedRigSelection = migrated;
      if (!IS_OFFLINE_DEMO) persistDeckPref({ rigFilter: savedRigSelection });
    }
  }
  // Reconcile for the current catalog view ONLY — never destructively overwrite localStorage
  // on transient daemon hiccups, fallback universal polls, or stopped/restarting rigs.
  const next = reconcileRigSelection(savedRigSelection, nextRigs);
  rigSelection = next;
  currentRigFilter = buildRigScope(next, nextRigs, seats);
  if (hoveredAgentId && !inCurrentRig(hoveredAgentId)) hoveredAgentId = null;
  if (!inCurrentRig(selectedAgentId)) {
    selectedAgentId = '';
    liveScreenCapture = '';
  }
  if (modalSeatId && !inCurrentRig(modalSeatId)) closeTerminalModal();
  if (currentSliceFilter !== 'all' && !getVisibleSliceLanes().some(l => l.id === currentSliceFilter)) {
    currentSliceFilter = 'all';
    updateActiveFilterLabel();
  }
  paletteIndexCache = null;
  updateRigPicker();
}
let calmMode = false;
const expandedQuietRigs = new Set();
let hideIdleNodes = false;
let budgetWindow = 'h24'; // 'h24' | 'd7' | 'session'
let billingPlans = null;
let centerViewMode = localStorage.getItem('openrig_center_view') === 'gantt' ? 'gantt' : 'graph';
let graphLayoutMode = 'dynamic'; // 'dynamic' | 'fixed'
const nodeLastActiveAt = new Map();
const TOPOLOGY_STAGE_COOLDOWN_MS = 12000;
const topologyViewState = { tweenRaf: null, hasInitialLayout: false };
let topologyResizeObserver = null;
let ganttWindowH = [0.5, 1, 6, 24].includes(Number(localStorage.getItem('openrig_gantt_window')))
  ? Number(localStorage.getItem('openrig_gantt_window'))
  : 6;
let ganttMode = 'timeline'; // 'timeline' | 'sequence'
let ganttGroupBy = 'agent'; // 'agent' | 'chain'
let ganttHideNoise = true;
let ganttOnlyBottlenecks = false;
let ganttOnlyActive = false;
let ganttSearchQuery = '';
let ganttRigCollapseOverrides = {};
let ganttZoom = 1; // 1 | 2 | 4
let ganttFocusChain = null;
let ganttHoverChain = null;
let ganttSelectedSpanId = null;
let ganttSpanById = new Map();
let ganttLastTopBottleneck = null;
const expandedRadarGroups = new Set();
let liveScreenCapture = 'Нажми «🔄 Обновить экран tmux» или выбери узел для живого захвата rig capture...';
let activeInspectorTab = 'rules'; // 'rules' | 'fallback' | 'memory'

function persistDeckPref(patch) {
  if (typeof saveDeckPrefs === 'function') {
    try { saveDeckPrefs(localStorage, patch); } catch {}
  }
}

function onRigFilterChange(val) {
  resilienceUi?.cancel();
  if (val === 'all' || (Array.isArray(val) && val.length === 0)) {
    savedRigSelection = val;
  } else {
    const picked = Array.isArray(val) ? val : [val];
    const catalogIds = new Set(rigCatalog.map(r => r.rigId));
    const preservedOffline = Array.isArray(savedRigSelection)
      ? savedRigSelection.filter(id => !catalogIds.has(id))
      : [];
    savedRigSelection = [...new Set([...preservedOffline, ...picked])];
  }
  applyRigCatalog(rigCatalog, window.ONTOLOGY_SNAPSHOT?.seats);
  if (!IS_OFFLINE_DEMO) persistDeckPref({ rigFilter: savedRigSelection });
  if (IS_LIVE) syncTmuxStream();
  renderTriageStrip();
  renderReservoirs();
  renderWaitRadarAndDecisions();
  renderTopology();
  renderSwimlanes();
  renderInspectorAndScorecards(true);
  renderEdgeXray();
  updatePaletteTriageBadge();
  if (document.getElementById('shiftDigestModal')?.classList.contains('open')) refreshShiftDigestModal();
}

function getNodeDisplayTitle(agent) {
  if (!agent) return '';
  const rawId = String(agent.id || '');
  const atIdx = rawId.lastIndexOf('@');
  const seatPart = atIdx > 0 ? rawId.slice(0, atIdx) : String(agent.shortName || rawId);
  const rigPart = atIdx > 0 ? rawId.slice(atIdx + 1) : '';
  if (singleRigScope(currentRigFilter)) {
    if (!rigPart || inCurrentRig(rawId)) return seatPart;
  }
  if (window.LIVE_DISCOVERY_MODE === 'universal') {
    return seatPart;
  }
  if (currentRigFilter !== 'all' && !singleRigScope(currentRigFilter) && rigPart &&
      AGENTS.some(other => other.id !== rawId && inCurrentRig(other.id) && other.id.split('@')[0] === seatPart)) return rawId;
  if (!IS_LIVE && agent.shortName) {
    return agent.shortName;
  }
  return rigPart ? `${seatPart}@${rigPart}` : seatPart;
}

function setInspectorTab(tab) {
  activeInspectorTab = tab;
  persistDeckPref({ inspectorTab: tab });
  renderInspectorAndScorecards(false);
}

function setInspectorRefOpen(isOpen) {
  inspectorRefOpen = Boolean(isOpen);
  persistDeckPref({ inspectorRefOpen });
}

function isEdgeInSlice(edge) {
  if (currentSliceFilter === 'all') return true;
  if (edge.slice === currentSliceFilter) return true;
  const lane = SLICES_LANES.find(l => l.id === currentSliceFilter);
  if (lane && Array.isArray(lane.coderIds) && lane.coderIds.length > 0) {
    if (lane.coderIds.includes(edge.from) || lane.coderIds.includes(edge.to)) return true;
    if (edge.from.startsWith('dev-check') && edge.to.startsWith('dev-owner')) return true;
  }
  return false;
}

function updateActiveFilterLabel() {
  const el = document.getElementById('activeFilterLabel');
  if (!el) return;
  if (currentSliceFilter === 'all') {
    el.hidden = true;
    el.className = '';
    el.style.color = '';
    el.removeAttribute('title');
    el.onclick = null;
    el.textContent = '';
  } else {
    el.hidden = false;
    el.className = 'active-filter-chip';
    el.style.color = '';
    el.title = deckLang === 'en' ? 'Click to reset slice filter' : 'Нажмите, чтобы сбросить фильтр потока';
    el.onclick = () => setSliceFilter('all');
    el.innerHTML = `<span>${escapeHtml(td('center.flowFocus', { slice: currentSliceFilter.toUpperCase() }))}</span><span style="font-weight:900;">✕</span>`;
  }
}

function isLaneInCurrentRig(lane) {
  if (!lane || currentRigFilter === 'all') return true;
  if (Array.isArray(lane.rigs) && lane.rigs.length > 0) {
    return lane.rigs.some(id => rigInScope(currentRigFilter, id));
  }
  if (Array.isArray(lane.coderIds) && lane.coderIds.length > 0) {
    return lane.coderIds.some(inCurrentRig);
  }
  return false;
}

function getVisibleSliceLanes() {
  return SLICES_LANES.filter(isLaneInCurrentRig);
}

function renderFilterButtons() {
  const btnAll = document.getElementById('btnFilterAll');
  if (btnAll) btnAll.classList.toggle('active', currentSliceFilter === 'all');

  const scopedLanes = getVisibleSliceLanes();
  const sliceSel = document.getElementById('sliceFilterSelect');
  if (sliceSel) {
    const optsHtml = `<option value="all">${escapeHtml(td('hud.allFlows'))}</option>` +
      scopedLanes.map(lane => `<option value="${escapeHtml(lane.id)}">${escapeHtml(String(lane.name || '').replace(/^🏷️\s*/, ''))}</option>`).join('');
    if (sliceSel.__lastHtml !== optsHtml) {
      sliceSel.innerHTML = optsHtml;
      sliceSel.__lastHtml = optsHtml;
    }
    sliceSel.value = scopedLanes.some(l => l.id === currentSliceFilter) ? currentSliceFilter : 'all';
  }

  const container = document.getElementById('dynamicSliceButtons');
  if (!container) return;

  const topSlices = scopedLanes.slice(0, 3);
  if (currentSliceFilter !== 'all' && !topSlices.some(l => l.id === currentSliceFilter)) {
    const extra = scopedLanes.find(l => l.id === currentSliceFilter) || {
      id: currentSliceFilter,
      name: currentSliceFilter
    };
    topSlices.push(extra);
  }
  container.innerHTML = topSlices.map(lane => {
    const isActive = currentSliceFilter === lane.id;
    return `
      <button class="hud-segment-btn ${isActive ? 'active' : ''}"
              title="${escapeHtml(lane.name)}"
              data-slice="${escapeHtml(lane.id === currentSliceFilter ? 'all' : lane.id)}"
              style="max-width: 142px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block;"
              onclick="setSliceFilter(this.getAttribute('data-slice'))">
        ${escapeHtml(String(lane.name || '').replace(/^🏷️\s*/, ''))}${isActive ? ' ✕' : ''}
      </button>
    `;
  }).join('');
}

