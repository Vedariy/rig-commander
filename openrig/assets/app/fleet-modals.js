// RigCommander Fleet Advisor Modal & Daily Share Card PNG Export.
// ===== Stage 5: Fleet Intelligence & Advisory Radar (ADR-0009) =====
let activeFleetView = 'advisor'; // 'health' (Score + Action Plan triage) | 'advisor' (4 analytical tabs)
let activeFleetTab = 'findings';
let fleetCategoryFilter = 'all';

function refreshPluginsStatusIfLive() {
  if (!IS_LIVE) return;
  fetch('/api/plugins', { credentials: 'same-origin' })
    .then(r => (r && r.ok ? r.json() : null))
    .then(data => {
      if (data && data.ok) {
        window.LIVE_PLUGINS_STATUS = data;
        const modal = document.getElementById('fleetAdvisorModal');
        if (modal && modal.classList.contains('open')) renderFleetAdvisorModal();
      }
    })
    .catch(() => {});
}

function openFleetAdvisorModal(tabOrView = 'findings') {
  if (tabOrView === 'health') {
    activeFleetView = 'health';
  } else {
    activeFleetView = 'advisor';
    activeFleetTab = tabOrView || 'findings';
  }
  const modal = document.getElementById('fleetAdvisorModal');
  if (modal) modal.classList.add('open');
  renderFleetAdvisorModal();
  if (activeFleetView === 'health') refreshPluginsStatusIfLive();
  if (activeFleetView === 'advisor' && activeFleetTab === 'budget' && typeof markDemoQuestStep === 'function') markDemoQuestStep('budget');
}

function setFleetAdvisorView(view) {
  activeFleetView = view === 'health' ? 'health' : 'advisor';
  renderFleetAdvisorModal();
}

function closeFleetAdvisorModal() {
  const modal = document.getElementById('fleetAdvisorModal');
  if (modal) modal.classList.remove('open');
}

function setFleetAdvisorTab(tab) {
  activeFleetView = 'advisor';
  activeFleetTab = tab;
  renderFleetAdvisorModal();
  if (activeFleetTab === 'budget' && typeof markDemoQuestStep === 'function') markDemoQuestStep('budget');
}

function setFleetCategoryFilter(cat) {
  fleetCategoryFilter = cat;
  renderFleetAdvisorModal();
}

async function refreshFleetAdvisorModal() {
  await refreshTelemetryNow();
  renderFleetAdvisorModal();
}

function findingInCurrentRig(finding) {
  if (currentRigFilter === 'all') return true;
  const target = finding.actionPlan?.seatTarget;
  if (target) return inCurrentRig(target);
  return rigInScope(currentRigFilter, finding.rigId) ||
    (finding.metrics?.rigIds || []).some(r => rigInScope(currentRigFilter, r)) ||
    (finding.metrics?.affectedSeats || []).some(inCurrentRig) ||
    (finding.metrics?.affectedSlices || []).some(id => getVisibleSliceLanes().some(l => l.id === id));
}

let finopsOnlyQaTax = false;
function setFinopsOnlyQaTax(flag) {
  finopsOnlyQaTax = Boolean(flag);
  renderFleetAdvisorModal();
}

function renderFleetAdvisorModal() {
  const modal = document.getElementById('fleetAdvisorModal');
  const body = document.getElementById('fleetAdvisorModalBody');
  const badge = document.getElementById('modalFleetHealthBadge');
  if (!modal || !body) return;
  if (!window.FleetAdvisorView || typeof window.FleetAdvisorView.renderFleetAdvisorModalView !== 'function') return;

  const intel = window.LIVE_INTELLIGENCE || {
    healthScore: 85,
    counts: { total: 0, p0: 0, p1: 0, p2: 0, p3: 0 },
    allFindings: [],
    topRecommendations: []
  };
  const openQueueItems = IS_LIVE
    ? (Array.isArray(LIVE_OPEN_QUEUE) ? LIVE_OPEN_QUEUE : [])
    : (Array.isArray(window.DEMO_OPEN_QUEUE) ? window.DEMO_OPEN_QUEUE : []);
  const view = window.FleetAdvisorView.renderFleetAdvisorModalView({
    lang: deckLang,
    td,
    intel,
    agents: AGENTS,
    currentRigFilter,
    inCurrentRig,
    findingInCurrentRig,
    activeFleetView,
    activeFleetTab,
    fleetCategoryFilter,
    budgetWindow,
    finopsOnlyQaTax,
    contextCritPct: CONTEXT_CRIT_PCT,
    isOfflineDemo: IS_OFFLINE_DEMO,
    liveProviderDrift: window.LIVE_PROVIDER_DRIFT || null,
    liveResilienceStatus: window.LIVE_RESILIENCE_STATUS || null,
    livePluginsStatus: window.LIVE_PLUGINS_STATUS || null,
    liveGitRadar: window.LIVE_GIT_RADAR || (window.ONTOLOGY_SNAPSHOT && window.ONTOLOGY_SNAPSHOT.gitRadar) || null,
    ganttSpans: typeof getGanttItems === 'function' ? getGanttItems() : [],
    openQueueItems,
    billingPlans: getActiveBillingPlans(),
    resolveActionFromFinding,
    renderOntologyActionBtn,
    isPiHarness,
    buildSeatRelaunchCommand,
    computeFleetFinOpsReport: typeof computeFleetFinOpsReport === 'function' ? computeFleetFinOpsReport : null,
    getUsageForWindow: typeof getUsageForWindow === 'function' ? getUsageForWindow : null,
    classifyModelPool: typeof classifyModelPool === 'function' ? classifyModelPool : null,
    computeModelPools: typeof computeModelPools === 'function' ? computeModelPools : null
  });

  if (badge) {
    badge.textContent = `${td('triage.health')}: ${view.scoreText}${view.scoreLabel ? ' • ' + view.scoreLabel : ''}`;
    badge.style.borderColor = view.scoreColor;
    badge.style.color = view.scoreColor;
  }
  const hdrIcon = document.getElementById('modalFleetHeaderIcon');
  const hdrTitle = document.getElementById('modalFleetHeaderTitle');
  const btnVH = document.getElementById('btnFleetViewHealth');
  const btnVA = document.getElementById('btnFleetViewAdvisor');
  if (hdrIcon) hdrIcon.textContent = view.isHealthView ? '🩺' : '💡';
  if (hdrTitle) hdrTitle.textContent = view.isHealthView ? td('advisor.modeHealthTitle') : td('advisor.modeAdvisorTitle');
  if (btnVH) {
    btnVH.textContent = td('advisor.switchHealth');
    btnVH.classList.toggle('active', view.isHealthView);
  }
  if (btnVA) {
    btnVA.textContent = td('advisor.switchAdvisor');
    btnVA.classList.toggle('active', !view.isHealthView);
  }
  body.innerHTML = view.html;
}

function stepHitlQueue(delta = 1) {
  if (typeof buildHitlQueue !== 'function' || typeof getAdjacentHitlSeat !== 'function') return;
  const queue = buildHitlQueue(AGENTS, { openQueue: LIVE_OPEN_QUEUE, rigFilter: currentRigFilter });
  const nextSeat = getAdjacentHitlSeat(queue, selectedAgentId, delta);
  if (nextSeat) {
    focusSeatDiagnosis(nextSeat);
  }
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { const quietPop = document.querySelector('#quietClustersPill details.quiet-clusters-popover[open]'); if (quietPop) quietPop.open = false; closeReservoirsPopover(); closeKeyboardHelpPopover(); closeTerminalModal(); closeEdgeXray(); closeContextLineageModal(); closeGitDiffModal(); closeShiftDigestModal(); closeCommandPalette(); closeFleetAdvisorModal(); closeGuardrailsModal(); closeShareCardModal(); closeMobileQrModal(); closeUpdateModal(); closeSaTour(); if (typeof closeSpawnAgentModal === 'function') closeSpawnAgentModal(); syncModalBackgroundInert(); }
  if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
    e.preventDefault();
    stepHitlQueue(e.code === 'BracketRight' ? 1 : -1);
  }
});

// Global ⌘K / Ctrl+K opens the Command Palette (works even while focus is inside inputs)
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K' || e.key === 'л' || e.key === 'Л' || e.code === 'KeyK')) {
    e.preventDefault();
    e.stopPropagation();
    const pal = document.getElementById('commandPalette');
    if (pal && pal.classList.contains('open')) closeCommandPalette();
    else openCommandPalette();
  }
}, true);

// ===== Stage 7: Viral Daily Fleet Receipt / Share Card PNG Export (Item 6) =====
let shareCardAnonymize = null; // null = auto (true on live fleet, false on demo)
let shareCardMode = 'finops'; // 'finops' | 'epics'
let shareWindowOverride = null; // null | 'shift'
let latestShareCardModel = null;
let latestShareCardSvg = '';

function openShareCardModal(initialMode = null) {
  if (shareCardAnonymize === null) {
    shareCardAnonymize = Boolean(IS_LIVE);
  }
  if (initialMode === 'epics' || initialMode === 'finops') {
    shareCardMode = initialMode;
  }
  const modal = document.getElementById('shareCardModal');
  if (modal) modal.classList.add('open');
  renderShareCardModal();
}

function closeShareCardModal() {
  const modal = document.getElementById('shareCardModal');
  if (modal) modal.classList.remove('open');
}

function toggleShareAnonymize() {
  shareCardAnonymize = !shareCardAnonymize;
  renderShareCardModal();
}

function setShareCardMode(mode) {
  shareCardMode = mode === 'epics' ? 'epics' : 'finops';
  renderShareCardModal();
}

function getActiveShiftForShareCard() {
  if (IS_LIVE) {
    return (window.LIVE_SHIFT_LEDGER && window.LIVE_SHIFT_LEDGER.activeShift)
      || (typeof lastLoadedShiftDigest === 'object' && lastLoadedShiftDigest && lastLoadedShiftDigest.activeShift)
      || (window.LIVE_SHIFT_META && window.LIVE_SHIFT_META.activeShift)
      || null;
  }
  const demoLedger = typeof ensureDemoShiftLedger === 'function' ? ensureDemoShiftLedger() : null;
  return (demoLedger && demoLedger.activeShift) || null;
}

function setShareWindow(wk) {
  if (wk === 'shift') {
    shareWindowOverride = 'shift';
  } else {
    shareWindowOverride = null;
    setBudgetWindow(wk);
  }
  renderShareCardModal();
}

function renderShareCardModal() {
  const body = document.getElementById('shareCardModalBody');
  if (!body || typeof buildShareCardModel !== 'function' || typeof renderShareCardSvg !== 'function') return;

  const activeShift = getActiveShiftForShareCard();
  const effectiveWindowKey = (shareWindowOverride === 'shift' && activeShift && activeShift.startedAt)
    ? 'shift'
    : budgetWindow;

  const finops = typeof computeFleetFinOpsReport === 'function'
    ? computeFleetFinOpsReport({
        agents: AGENTS,
        rigFilter: currentRigFilter,
        billingPlans: getActiveBillingPlans(),
        windowKey: budgetWindow,
        classifyPoolFn: classifyModelPool,
        computePoolsFn: computeModelPools
      })
    : null;

  const ganttItems = typeof getGanttItems === 'function'
    ? getGanttItems()
    : (Array.isArray(window.LIVE_GANTT) ? window.LIVE_GANTT : []);
  const openQueueItems = IS_LIVE
    ? (Array.isArray(LIVE_OPEN_QUEUE) ? LIVE_OPEN_QUEUE : [])
    : (Array.isArray(window.DEMO_OPEN_QUEUE) ? window.DEMO_OPEN_QUEUE : []);
  const health = (window.LIVE_INTELLIGENCE && typeof window.LIVE_INTELLIGENCE.healthScore === 'number')
    ? window.LIVE_INTELLIGENCE.healthScore
    : 85;

  latestShareCardModel = buildShareCardModel({
    agents: AGENTS,
    seatUsage: window.LIVE_SEAT_USAGE || null,
    rigFilter: currentRigFilter,
    ganttItems,
    openQueueItems,
    finopsReport: finops,
    windowKey: effectiveWindowKey,
    cardMode: shareCardMode,
    activeShift,
    healthScore: currentRigFilter === 'all' ? health : null,
    anonymize: Boolean(shareCardAnonymize),
    lang: deckLang
  });
  latestShareCardSvg = renderShareCardSvg(latestShareCardModel);

  const windowBtns = [
    ['h24', td('finops.win24h')],
    ['d7', td('finops.win7d')],
    ['session', td('finops.winSession')],
    ...(activeShift && activeShift.startedAt ? [['shift', td('share.winShift')]] : [])
  ];

  body.innerHTML = `
    <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-bottom:12px; font-family:var(--font-mono); font-size:11.5px;">
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="display:inline-flex; background:rgba(8,14,28,0.92); border:1px solid rgba(148,163,184,0.22); border-radius:7px; padding:2px; gap:2px; margin-right:4px;" role="tablist">
          <button type="button" id="btnShareModeFinops" class="hud-segment-btn ${shareCardMode === 'finops' ? 'active' : ''}" onclick="setShareCardMode('finops')">${escapeHtml(td('share.modeFinops'))}</button>
          <button type="button" id="btnShareModeEpics" class="hud-segment-btn ${shareCardMode === 'epics' ? 'active' : ''}" onclick="setShareCardMode('epics')">${escapeHtml(td('share.modeEpics'))}</button>
        </span>
        <span style="color:#94a3b8;">${td('finops.windowLabel')}</span>
        ${windowBtns.map(([wk, lbl]) => `
          <button type="button" class="hud-segment-btn ${effectiveWindowKey === wk ? 'active' : ''}" onclick="setShareWindow('${wk}')">${escapeHtml(lbl)}</button>
        `).join('')}
        <button type="button" id="btnShareAnonymize" class="action-pill" style="margin-left:6px; border-color:${shareCardAnonymize ? '#00ff9d' : 'rgba(148,163,184,0.35)'}; color:${shareCardAnonymize ? '#6ee7b7' : '#cbd5e1'};" onclick="toggleShareAnonymize()">
          ${escapeHtml(td('share.anonymize'))}: <b>${shareCardAnonymize ? 'ON' : 'OFF'}</b>
        </button>
      </div>
      <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
        <button type="button" class="action-pill key-proceed" onclick="downloadShareCardPng()">${escapeHtml(td('share.downloadPng'))}</button>
        <button type="button" class="action-pill" style="border-color:var(--cyan); color:var(--cyan);" onclick="copyShareCardPng()">${escapeHtml(td('share.copyPng'))}</button>
        <button type="button" class="action-pill" style="border-color:rgba(168,85,247,0.55); color:#e9d5ff;" onclick="copySharePostText()">${escapeHtml(td('share.copyPost'))}</button>
      </div>
    </div>
    <div id="shareCardPreview" style="width:100%; border-radius:12px; overflow:hidden; border:1px solid rgba(56,189,248,0.3); box-shadow:0 16px 40px rgba(0,0,0,0.65); background:#030712; display:flex; justify-content:center;">
      ${latestShareCardSvg.replace('<svg ', '<svg style="display:block; width:100%; max-height:62vh; height:auto;" ')}
    </div>
    <div id="shareCardStatus" style="margin-top:8px; font-family:var(--font-mono); font-size:11px; color:#6ee7b7; min-height:16px;"></div>
  `;
}

function renderShareCardPngDataUrl() {
  return new Promise((resolve, reject) => {
    if (!latestShareCardSvg) return reject(new Error('No card rendered'));
    const blob = new Blob([latestShareCardSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 630;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 1200, 630);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err || new Error('SVG render error'));
    };
    img.src = url;
  });
}

async function downloadShareCardPng() {
  const st = document.getElementById('shareCardStatus');
  try {
    const dataUrl = await renderShareCardPngDataUrl();
    const a = document.createElement('a');
    a.href = dataUrl;
    const wkTag = (latestShareCardModel && latestShareCardModel.windowKey) || budgetWindow;
    a.download = `rigcommander-${shareCardMode}-${wkTag}-${(latestShareCardModel && latestShareCardModel.dateStr) || 'today'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (st) st.textContent = td('share.downloaded');
  } catch (err) {
    if (st) st.textContent = `✕ ${err.message || err}`;
  }
}

async function copyShareCardPng() {
  const st = document.getElementById('shareCardStatus');
  try {
    const dataUrl = await renderShareCardPngDataUrl();
    const res = await deckFetch(dataUrl);
    const blob = await res.blob();
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      if (st) st.textContent = td('share.copiedPng');
    } else {
      await downloadShareCardPng();
    }
  } catch {
    await downloadShareCardPng();
  }
}

function copySharePostText() {
  const st = document.getElementById('shareCardStatus');
  const txt = (latestShareCardModel && latestShareCardModel.shareText) || '';
  if (!txt) return;
  navigator.clipboard.writeText(txt).then(() => {
    if (st) st.textContent = td('share.copiedPost');
  }).catch(() => {});
}

