// RigCommander Gantt, Topology/Swimlanes & Inspector/HITL Controllers.
// ===== GANTT VIEW: one chain = one color =====
// GANTT_LONG_WAIT_MS, ganttChainColor, ganttRoleRank imported from /assets/domain/gantt-model.js

function setCenterView(mode, fromInit = false, skipPersist = false) {
  centerViewMode = mode === 'gantt' ? 'gantt' : 'graph';
  if (!fromInit && !skipPersist) {
    persistDeckPref({ centerView: centerViewMode });
  }
  const isGantt = centerViewMode === 'gantt';
  const canvas = document.querySelector('#panelCenter .canvas-wrap');
  const dock = document.getElementById('canvasBottomDock');
  const gantt = document.getElementById('ganttWrap');
  if (canvas) canvas.style.display = isGantt ? 'none' : '';
  if (dock) dock.style.display = isGantt ? 'none' : '';
  if (gantt) gantt.style.display = isGantt ? 'flex' : 'none';
  const bG = document.getElementById('btnViewGraph');
  const bT = document.getElementById('btnViewGantt');
  const isNoEdges = document.body?.classList?.contains('fleet-no-edges');
  if (bG) {
    bG.classList.toggle('active', !isGantt);
    bG.textContent = isNoEdges ? td('center.btnPanes') : td('center.btnGraph');
  }
  if (bT) bT.classList.toggle('active', isGantt);
  updateGraphLayoutSwitchUi();
  const title = document.getElementById('centerPanelTitle');
  if (title) {
    title.textContent = isGantt ? td('center.ganttTitle') : (isNoEdges ? td('center.panesTitle') : td('center.graphTitle'));
  }
  document.querySelectorAll('[data-gantt-window]').forEach(b => {
    b.classList.toggle('active', Number(b.getAttribute('data-gantt-window')) === ganttWindowH);
  });
  if (isGantt) {
    renderGantt();
    if (!fromInit && typeof markDemoQuestStep === 'function') markDemoQuestStep('gantt');
  } else {
    renderTopology();
  }
}

function setGanttWindow(hours) {
  ganttWindowH = [0.5, 1, 6, 24].includes(Number(hours)) ? Number(hours) : 6;
  persistDeckPref({ ganttWindowH });
  syncGanttControlsUi();
  renderGantt();
}

function setGanttMode(mode, skipPersist = false) {
  ganttMode = mode === 'sequence' ? 'sequence' : 'timeline';
  if (!skipPersist) persistDeckPref({ ganttMode });
  syncGanttControlsUi();
  renderGantt();
}

function setGanttGroupBy(groupBy, skipPersist = false) {
  ganttGroupBy = groupBy === 'chain' ? 'chain' : (groupBy === 'epic' ? 'epic' : 'agent');
  if (!skipPersist) persistDeckPref({ ganttGroupBy });
  syncGanttControlsUi();
  renderGantt();
}

function toggleGanttHideNoise() {
  ganttHideNoise = !ganttHideNoise;
  persistDeckPref({ ganttHideNoise });
  syncGanttControlsUi();
  renderGantt();
}

function toggleGanttBottlenecks() {
  ganttOnlyBottlenecks = !ganttOnlyBottlenecks;
  syncGanttControlsUi();
  renderGantt();
}

function toggleGanttOnlyActive() {
  ganttOnlyActive = !ganttOnlyActive;
  syncGanttControlsUi();
  renderGantt();
}

function setGanttSearch(query) {
  ganttSearchQuery = String(query || '');
  syncGanttControlsUi();
  renderGantt();
}

function toggleGanttRigGroup(rigId) {
  const id = String(rigId || '').trim();
  if (!id) return;
  const hdr = document.querySelector(`.gantt-rig-header[data-gantt-rig="${CSS.escape(id)}"]`);
  const currentlyCollapsed = hdr ? hdr.classList.contains('is-collapsed') : Boolean(ganttRigCollapseOverrides[id]);
  ganttRigCollapseOverrides[id] = !currentlyCollapsed;
  renderGantt();
}

function scrollGanttToNow() {
  const body = document.getElementById('ganttBody');
  if (!body) return;
  if (typeof body.scrollTo === 'function') {
    body.scrollTo({ left: body.scrollWidth, behavior: 'smooth' });
  } else {
    body.scrollLeft = body.scrollWidth;
  }
}

function openGanttSpanOnMap(seatId, slice) {
  setCenterView('graph');
  if (slice && slice !== 'all' && typeof setSliceFilter === 'function') {
    setSliceFilter(slice);
  }
  if (seatId && AGENTS.some(a => a.id === seatId)) {
    selectAgent(seatId);
    if (typeof centerMobileCanvasOnSelectedNode === 'function') {
      requestAnimationFrame(centerMobileCanvasOnSelectedNode);
    }
  }
}

function adjustGanttZoom(delta) {
  const levels = [1, 2, 4];
  const idx = levels.indexOf(ganttZoom);
  const nextIdx = Math.max(0, Math.min(levels.length - 1, (idx === -1 ? 0 : idx) + delta));
  ganttZoom = levels[nextIdx];
  syncGanttControlsUi();
  renderGantt();
  const body = document.getElementById('ganttBody');
  if (body && ganttZoom > 1) {
    body.scrollLeft = body.scrollWidth;
  }
}

function getGanttViewDeps(clientWidth = 0) {
  return {
    deckLang, td, escapeHtml, shortSeat, getNodeDisplayTitle, agents: AGENTS,
    selectedAgentId, ganttMode, ganttGroupBy, ganttWindowH, ganttZoom,
    ganttFocusChain, ganttHoverChain, ganttSelectedSpanId, ganttHideNoise,
    ganttOnlyBottlenecks, ganttOnlyActive, ganttSearchQuery, ganttRigCollapseOverrides,
    clientWidth, CMD_COPY_LABEL_HTML,
    renderContextBadgesHtml, renderEvaluatorVerdictCardHtml
  };
}

function syncGanttControlsUi(hiddenNoiseCount = 0, hiddenCompletedCount = 0) {
  GanttView.syncGanttControlsUi(document, getGanttViewDeps(), hiddenNoiseCount, hiddenCompletedCount);
}

function setGanttFocus(chain, skipRerender = false) {
  ganttFocusChain = chain;
  syncGanttControlsUi();
  if (!skipRerender && centerViewMode === 'gantt') {
    renderGantt();
  } else {
    applyGanttFocus();
  }
}

function ganttHover(chain, spanId = '', ev = null) {
  ganttHoverChain = chain;
  applyGanttFocus();
  const tipEl = document.getElementById('ganttTooltip');
  if (!tipEl) return;
  const sp = spanId ? ganttSpanById.get(spanId) : null;
  if (!sp) {
    tipEl.classList.remove('visible');
    return;
  }
  tipEl.innerHTML = GanttView.renderGanttTooltipHtml(sp, getGanttViewDeps());
  tipEl.classList.add('visible');
  ganttMoveTip(ev);
}

function ganttMoveTip(ev) {
  GanttView.positionGanttTooltip(document, ev, window);
}

function renderGanttSpanDetail() {
  const box = document.getElementById('ganttSpanDetail');
  if (!box) return;
  const sp = ganttSelectedSpanId ? ganttSpanById.get(ganttSelectedSpanId) : null;
  box.classList.toggle('open', Boolean(sp));
  if (sp) box.style.setProperty('--span-color', sp.color || 'var(--cyan)');
  box.innerHTML = GanttView.renderGanttSpanDetail(sp, getGanttViewDeps());
}

function selectGanttSpan(spanId) {
  ganttSelectedSpanId = spanId || null;
  renderGanttSpanDetail();
  const body = document.getElementById('ganttBody');
  if (body) {
    body.querySelectorAll('.g-chain, .gantt-seq-step').forEach(el => {
      el.classList.toggle('is-selected', Boolean(spanId && el.getAttribute('data-span-id') === spanId));
    });
  }
}

function openChainInSequence(chain) {
  ganttFocusChain = chain || ganttFocusChain;
  ganttMode = 'sequence';
  persistDeckPref({ ganttMode });
  syncGanttControlsUi();
  renderGantt();
}

function jumpToGanttBottleneck() {
  const b = ganttLastTopBottleneck;
  if (!b) return;
  ganttFocusChain = b.chain;
  ganttSelectedSpanId = b.id;
  syncGanttControlsUi();
  renderGantt();
  if (b.to && AGENTS.some(a => a.id === b.to)) {
    selectAgent(b.to);
  }
}

function ganttClick(el, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const chain = el.getAttribute('data-chain');
  const seat = el.getAttribute('data-seat');
  const spanId = el.getAttribute('data-span-id') || '';
  if (spanId) {
    ganttSelectedSpanId = spanId;
  }
  setGanttFocus(ganttFocusChain === chain ? null : chain);
  if (seat && AGENTS.some(a => a.id === seat)) selectAgent(seat);
}

function applyGanttFocus() {
  GanttView.applyGanttFocus(document, getGanttViewDeps());
}

function buildDemoGanttItems() {
  return GanttView.buildDemoGanttItems({ agents: AGENTS, deckLang, nowMs: Date.now() });
}

function getGanttItems() {
  const live = window.LIVE_GANTT;
  if (Array.isArray(live) && live.length > 0) return live;
  return IS_LIVE ? [] : buildDemoGanttItems();
}

function renderGanttKpiStrip(kpis) {
  const strip = document.getElementById('ganttKpiStrip');
  if (!strip) return;
  ganttLastTopBottleneck = kpis.topBottleneck || null;
  strip.innerHTML = GanttView.renderGanttKpiStrip(kpis, getGanttViewDeps());
}

function renderGantt() {
  if (centerViewMode !== 'gantt') return;
  const body = document.getElementById('ganttBody');
  if (!body) return;
  const model = normalizeGanttSpans(getGanttItems(), {
    nowMs: Date.now(), windowH: ganttWindowH, rigFilter: currentRigFilter,
    hideNoise: ganttHideNoise,
    onlyBottlenecks: ganttMode === 'timeline' && ganttOnlyBottlenecks,
    onlyActive: ganttOnlyActive,
    searchQuery: ganttSearchQuery,
    sliceFilter: currentSliceFilter !== 'all' ? currentSliceFilter : ''
  });
  ganttSpanById = new Map(model.allWindowSpans.map(sp => [sp.id, sp]));
  if (ganttSelectedSpanId && !ganttSpanById.has(ganttSelectedSpanId)) ganttSelectedSpanId = null;
  syncGanttControlsUi(model.kpis.hiddenNoiseCount, model.kpis.hiddenCompletedCount);
  renderGanttKpiStrip(model.kpis);
  renderGanttSpanDetail();
  body.innerHTML = GanttView.renderGantt(model, getGanttViewDeps(body.clientWidth));
  if (ganttMode !== 'sequence' && model.spans.length > 0) applyGanttFocus();
}

function renderTopology() {
  if (centerViewMode === 'gantt') renderGantt();
  TopologyView.renderTopology({
    doc: document, browser: window, viewState: topologyViewState,
    agents: AGENTS,
    edges: EDGES.map(edge => edge.stalledInProgress
      ? { ...edge, statusTooltip: edge.statusTooltip + ' — ' + td('center.stalledInProgress') }
      : edge),
    isEdgeInSlice, hoveredAgentId, currentSliceFilter,
    currentRigFilter, hideIdleNodes, selectedAgentId, getNodeDisplayTitle,
    escapeHtml, td, shortSeat, nodeLastActiveAt, nowMs: Date.now(), TOPOLOGY_STAGE_COOLDOWN_MS,
    graphLayoutMode, getContextThermal, computeBurn, deckLang, buildThermalCurveSvgHtml,
    calmMode, expandedQuietRigs
  });
}

function applySwimlanesCollapsedUi(collapsed) {
  const sec = document.getElementById('swimlanesSection');
  const btn = document.getElementById('btnToggleSwimlanes');
  const isCollapsed = Boolean(collapsed);
  if (sec) sec.classList.toggle('collapsed', isCollapsed);
  if (btn) {
    btn.textContent = isCollapsed ? '▸' : '▾';
    btn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    btn.title = isCollapsed ? td('swim.expandTip') : td('swim.collapseTip');
  }
}

function toggleSwimlanesCollapsed() {
  const sec = document.getElementById('swimlanesSection');
  const next = sec ? !sec.classList.contains('collapsed') : false;
  applySwimlanesCollapsedUi(next);
  persistDeckPref({ swimlanesCollapsed: next });
  window.requestAnimationFrame(() => renderTopology());
}

let swimlanesGroupByEpic = false;

function syncSwimlanesEpicBtnUi() {
  const btn = document.getElementById('btnSwimlanesGroupEpic');
  if (!btn) return;
  btn.classList.toggle('active', Boolean(swimlanesGroupByEpic));
  btn.setAttribute('aria-pressed', swimlanesGroupByEpic ? 'true' : 'false');
  btn.textContent = swimlanesGroupByEpic ? td('swim.groupFlat') : td('swim.groupByEpic');
}

function toggleSwimlanesGroupByEpic() {
  swimlanesGroupByEpic = !swimlanesGroupByEpic;
  persistDeckPref({ swimlanesGroupByEpic });
  syncSwimlanesEpicBtnUi();
  renderSwimlanes();
}

function renderSwimlanes() {
  renderFilterButtons();
  syncSwimlanesEpicBtnUi();
  const container = document.getElementById('swimlanesContainer');
  const section = document.getElementById('swimlanesSection') || (container ? container.closest('.swimlanes-section') : null);
  const countBadge = document.getElementById('swimlanesCountBadge');
  const chipsEl = document.getElementById('swimlanesSummaryChips');
  const visibleLanes = getVisibleSliceLanes();
  const stageNames = getStageNames();
  if (section) section.style.display = visibleLanes.length > 0 ? '' : 'none';
  if (countBadge) countBadge.textContent = String(visibleLanes.length);
  if (chipsEl) {
    const nextChipsHtml = IS_OFFLINE_DEMO
      ? `<span class="swim-summary-text">${escapeHtml(td('swim.stages'))}</span>`
      : TopologyView.renderSwimlanesSummaryChips({
          visibleLanes, stageNames, currentSliceFilter, escapeHtml
        });
    if (chipsEl.__lastHtml !== nextChipsHtml) {
      chipsEl.innerHTML = nextChipsHtml;
      chipsEl.__lastHtml = nextChipsHtml;
    }
  }
  if (!container) return;
  const epicHistory = (lastLoadedShiftDigest && lastLoadedShiftDigest.epicHistory) || window.LIVE_EPIC_HISTORY || null;
  const nextSwimHtml = TopologyView.renderSwimlanes({
    visibleLanes, stageNames, currentSliceFilter, escapeHtml, deckLang,
    groupByEpic: swimlanesGroupByEpic, epicHistory
  });
  if (container.__lastHtml !== nextSwimHtml) {
    container.innerHTML = nextSwimHtml;
    container.__lastHtml = nextSwimHtml;
  }
}

let inspectorRefOpen = false;
let inspectorCatchupOpen = false;
let inspectorTruthOpen = false;
let inspectorLens = 'agent';
let inspectorQueueScope = 'seat';
let inspectorQueueScopeExplicit = false;
let inspectorQueueOnlyBlocked = false;
let inspectorQaScope = 'rig';
const inspectorBackStack = [];
let pendingNewGuardSeat = '';
let pendingNewGuardActionId = 'manual_new';
let pendingNewGuardPayload = '/new';
const captureMetaBySeat = {};
let hitlShiftTimer = null;

function recordSeatCaptureMeta(seatId, screenText) {
  if (!seatId) return;
  const now = Date.now();
  const prev = captureMetaBySeat[seatId] || null;
  const hitl = typeof detectLiveHitlPrompt === 'function' ? detectLiveHitlPrompt(screenText || '') : { blocked: false };
  const nextHash = typeof fnv1aHash === 'function' ? fnv1aHash(screenText || '') : String((screenText || '').length);
  let shiftGuardUntilMs = prev && prev.shiftGuardUntilMs > now ? prev.shiftGuardUntilMs : 0;
  if (prev && prev.wasHitlBlocked && hitl.blocked && prev.hash && prev.hash !== nextHash) {
    shiftGuardUntilMs = now + 3000;
    if (hitlShiftTimer) clearTimeout(hitlShiftTimer);
    hitlShiftTimer = setTimeout(() => {
      hitlShiftTimer = null;
      renderInspectorAndScorecards(false);
    }, 3050);
  }
  captureMetaBySeat[seatId] = {
    capturedAtMs: now,
    hash: nextHash,
    wasHitlBlocked: Boolean(hitl.blocked),
    shiftGuardUntilMs
  };
}

function setInspectorLens(lens) {
  if (!['agent', 'queue', 'qa'].includes(lens)) return;
  inspectorLens = lens;
  renderInspectorAndScorecards(false);
  const body = document.getElementById('inspectorPanelBody');
  if (body && typeof body.scrollTo === 'function') body.scrollTo({ top: 0 });
}

function toggleInspectorTruth() {
  inspectorTruthOpen = !inspectorTruthOpen;
  renderInspectorAndScorecards(false);
}

function setInspectorCatchupOpen(flag) {
  inspectorCatchupOpen = Boolean(flag);
}

function setInspectorQueueScope(scope) {
  if (!['seat', 'rig', 'fleet'].includes(scope)) return;
  inspectorQueueScope = scope;
  inspectorQueueScopeExplicit = true;
  renderInspectorAndScorecards(false);
}

function toggleInspectorQueueBlocked(flag) {
  inspectorQueueOnlyBlocked = Boolean(flag);
  renderInspectorAndScorecards(false);
}

function setInspectorQaScope(scope) {
  if (!['rig', 'fleet'].includes(scope)) return;
  inspectorQaScope = scope;
  renderInspectorAndScorecards(false);
}

function cancelInspectorNewGuard() {
  pendingNewGuardSeat = '';
  pendingNewGuardActionId = 'manual_new';
  pendingNewGuardPayload = '/new';
  renderInspectorAndScorecards(false);
}

function pivotInspectorSeat(rawTarget) {
  if (!rawTarget) return;
  const exact = AGENTS.find(a => a && a.id === rawTarget);
  const resolvedId = exact ? exact.id : (typeof resolveSeatIdByShort === 'function' ? resolveSeatIdByShort(rawTarget) : null);
  const targetId = resolvedId || (AGENTS.some(a => a && a.shortName === rawTarget) ? AGENTS.find(a => a.shortName === rawTarget).id : '');
  if (!targetId || targetId === selectedAgentId) return;
  if (selectedAgentId) {
    inspectorBackStack.push(selectedAgentId);
    if (inspectorBackStack.length > 10) inspectorBackStack.shift();
  }
  inspectorLens = 'agent';
  selectAgent(targetId);
}

function goBackInspectorSeat() {
  while (inspectorBackStack.length > 0) {
    const prev = inspectorBackStack.pop();
    if (prev && prev !== selectedAgentId && AGENTS.some(a => a && a.id === prev)) {
      inspectorLens = 'agent';
      selectAgent(prev);
      return;
    }
  }
}

function getInspectorViewDeps() {
  const telemetryOffline = Boolean(IS_LIVE && telemetryConsecutiveFailures >= 2 && !telemetrySseConnected);
  return {
    agents: AGENTS.filter(a => inCurrentRig(a.id)), isLive: IS_LIVE,
    queueItems: currentRigFilter === 'all' ? LIVE_QITEMS : LIVE_QITEMS.map(q => ({
      ...q, fromId: q.fromId || resolveSeatIdByShort(q.from), toId: q.toId || resolveSeatIdByShort(q.to)
    })), openQueue: LIVE_OPEN_QUEUE,
    ontologySnapshot: window.ONTOLOGY_SNAPSHOT, intelligence: window.LIVE_INTELLIGENCE,
    ganttRows: window.LIVE_GANTT, showAllQueuePackets: window.__showAllQueuePackets,
    deckLang, td, escapeHtml, shortSeat, getNodeDisplayTitle, resolveSeatIdByShort,
    ageLabel, activeInspectorTab, lastScreenBySeat, liveScreenCapture, selectedAgentId,
    getControlLockAttrs, CMD_COPY_LABEL_HTML, focusedDiagnosisSeatId, focusedDiagnosisUntil,
    focusedDiagnosisFindingId, renderEvaluatorVerdictCardHtml, isEvalRunning,
    renderStateIndicatorHtml, formatRoleForRig, tmuxStreamConnected, tmuxStreamSeat,
    autoFollow, inspectorRefOpen, currentRigFilter, expandedQueueEnvelopes, formatEnvelopeClock,
    useStickyInspectorChrome: Boolean(document.getElementById('inspStickySeatSummary')),
    inspectorLens, inspectorTruthOpen, inspectorCatchupOpen,
    inspectorQueueScope, inspectorQueueScopeExplicit, inspectorQueueOnlyBlocked, inspectorQaScope,
    inspectorBackStack, pendingNewGuardSeat, pendingNewGuardActionId, pendingNewGuardPayload, captureMetaBySeat,
    readOnlyMode: IS_READ_ONLY_MODE, telemetryOffline
  };
}


const lastScreenBySeat = {};

function disarmAlwaysConfirmBtn(btn) {
  const state = btn?._promptConfirmation;
  if (!state) return;
  clearTimeout(state.timer);
  state.observer.disconnect();
  delete btn._promptConfirmation;
  btn.removeAttribute('data-confirm-armed');
  btn.classList.remove('is-confirm-armed');
  btn.setAttribute('title', state.title);
  state.chip.hidden = true;
  state.chip.textContent = '';
}

function promptOptionAvailable(btn) {
  return btn.isConnected && !btn.disabled && btn.getClientRects().length > 0
    && !btn.closest('[hidden], [inert], details:not([open]), .modal-overlay:not(.open)');
}

function matchesArmedOption(btn, state) {
  return btn.getAttribute('data-confirm-always') === 'true'
    && btn.getAttribute('data-key') === state.key
    && btn.getAttribute('data-seat') === state.seat
    && btn.getAttribute('data-confirm-label') === state.label;
}

function armAlwaysConfirmBtn(btn) {
  if (btn._promptConfirmation) return;
  const state = {
    deadline: Date.now() + 5000,
    key: btn.getAttribute('data-key'),
    seat: btn.getAttribute('data-seat'),
    label: btn.getAttribute('data-confirm-label'),
    title: btn.getAttribute('title'),
    chip: btn.querySelector('.hitl-confirm-countdown'),
    observer: new MutationObserver(() => {
      if (btn._promptConfirmation === state && (!promptOptionAvailable(btn) || !matchesArmedOption(btn, state))) {
        disarmAlwaysConfirmBtn(btn);
      }
    })
  };
  btn._promptConfirmation = state;
  btn.setAttribute('data-confirm-armed', 'true');
  btn.classList.add('is-confirm-armed');
  state.chip.hidden = false;
  // Watch only this control and its ancestry, and only until it expires or is confirmed.
  for (let el = btn; el; el = el.parentElement) {
    state.observer.observe(el, { childList: true, attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'inert', 'open', 'disabled', 'data-key', 'data-seat', 'data-confirm-always', 'data-confirm-label'] });
  }
  function updateCountdown() {
    if (btn._promptConfirmation !== state) return;
    const remaining = state.deadline - Date.now();
    if (remaining <= 0 || !promptOptionAvailable(btn)) {
      disarmAlwaysConfirmBtn(btn);
      return;
    }
    const seconds = Math.ceil(remaining / 1000);
    const text = td('insp.hitlConfirmWindow', { n: seconds });
    state.chip.textContent = text;
    btn.setAttribute('title', text + ' — ' + state.label);
    state.timer = setTimeout(updateCountdown, remaining - (seconds - 1) * 1000);
  }
  updateCountdown();
}

function triggerPromptOption(btn) {
  if (!btn || !promptOptionAvailable(btn)) {
    disarmAlwaysConfirmBtn(btn);
    return;
  }
  const seat = btn.getAttribute('data-seat');
  const key = btn.getAttribute('data-key');
  const statusElId = btn.getAttribute('data-status') || 'cmdSendStatus';
  if (!seat || !key) return;
  const armed = btn._promptConfirmation;
  if (armed && !matchesArmedOption(btn, armed)) {
    disarmAlwaysConfirmBtn(btn);
    return;
  }
  if (btn.getAttribute('data-confirm-always') === 'true') {
    if (!armed || Date.now() >= armed.deadline) {
      disarmAlwaysConfirmBtn(btn);
      armAlwaysConfirmBtn(btn);
      return;
    }
    disarmAlwaysConfirmBtn(btn);
  }
  const actionId = btn.getAttribute('data-action-override') || 'answer_prompt_option';
  sendTerminalKey(seat, key, statusElId, actionId, btn);
}


function getControlLockAttrs(scopeKey, fingerprint = '') {
  const guard = typeof getDeckActionGuard === 'function' ? getDeckActionGuard() : null;
  const locked = Boolean(guard && guard.isLocked(scopeKey, fingerprint));
  return ` data-mutating="1" data-lock-scope="${escapeHtml(scopeKey)}"${fingerprint ? ` data-lock-fp="${escapeHtml(fingerprint)}"` : ''}${locked ? ' disabled aria-busy="true" data-ctrl-busy="1"' : ''}`;
}

function renderInteractivePromptOptionsHtml(seatId, screenText, statusElId = 'cmdSendStatus') {
  const baseHtml = InspectorView.renderInteractivePromptOptionsHtml(getInspectorViewDeps(), seatId, screenText, statusElId);
  if (!baseHtml || typeof AutoConsentView === 'undefined' || typeof AutoConsentView.renderHitlTrustSessionBtnHtml !== 'function') {
    return baseHtml;
  }
  const trustBtn = AutoConsentView.renderHitlTrustSessionBtnHtml({
    seatId,
    screenText,
    td,
    statusElId,
    disabled: Boolean(autoConsentUi && autoConsentUi.isBusy && autoConsentUi.isBusy())
  });
  if (!trustBtn) return baseHtml;
  const closeIdx = baseHtml.lastIndexOf('</div>');
  return closeIdx >= 0
    ? `${baseHtml.slice(0, closeIdx)}${trustBtn}${baseHtml.slice(closeIdx)}`
    : `${baseHtml}${trustBtn}`;
}

const COPY_CLIPBOARD_SVG = '<svg class="cmd-copy-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.6"/><path d="M3 11H2.4A1.4 1.4 0 0 1 1 9.6V2.4A1.4 1.4 0 0 1 2.4 1h7.2A1.4 1.4 0 0 1 11 2.4V3"/></svg>';
const CMD_COPY_LABEL_HTML = `<span class="cmd-copy-label">Cmd ${COPY_CLIPBOARD_SVG}</span>`;

function renderOntologyActionBtn(desc, opts = {}) {
  return InspectorView.renderOntologyActionBtn(getInspectorViewDeps(), desc, opts);
}

let focusedDiagnosisSeatId = '';
let focusedDiagnosisFindingId = '';
let focusedDiagnosisUntil = 0;

function focusSeatDiagnosis(seatId, findingId = '') {
  if (!seatId) return;
  const layout = document.getElementById('mainLayout');
  if (layout && layout.classList.contains('right-collapsed') && typeof toggleSidebar === 'function') {
    toggleSidebar('right');
  }
  focusedDiagnosisSeatId = seatId;
  focusedDiagnosisFindingId = findingId || '';
  focusedDiagnosisUntil = Date.now() + 2600;
  selectAgent(seatId);
  const body = document.getElementById('inspectorPanelBody');
  if (body) body.scrollTo({ top: 0, behavior: 'smooth' });
}

function acceptScopedSeat(id) {
  if (id && inCurrentRig(id)) return true;
  const button = document.getElementById('rigFilterTrigger');
  if (button && button.getAttribute('aria-expanded') !== 'true') button.click();
  document.getElementById('rigScopeHint').textContent = td('rig.chooseRig');
  return false;
}

function dispatchOntologyAction(btn) {
  if (!btn || btn.disabled) return;
  const actionId = btn.getAttribute('data-action-id') || '';
  const transport = btn.getAttribute('data-transport') || '';
  const seatId = btn.getAttribute('data-seat') || '';
  if (seatId && !acceptScopedSeat(seatId)) return;
  const payload = btn.getAttribute('data-payload') || '';
  const findingId = btn.getAttribute('data-finding-id') || '';
  const requestedStatus = btn.getAttribute('data-status') || 'cmdSendStatus';
  const statusElId = document.getElementById(requestedStatus) ? requestedStatus : 'cmdSendStatus';
  const closeModal = btn.getAttribute('data-close-modal') || '';

  if ((actionId === 'manual_new' || actionId === 'manual_clear') && seatId && btn.getAttribute('data-confirmed-new') !== '1') {
    pendingNewGuardSeat = seatId;
    pendingNewGuardActionId = actionId;
    pendingNewGuardPayload = payload || (actionId === 'manual_clear' ? '/clear' : '/new');
    renderInspectorAndScorecards(false);
    return;
  }
  if (actionId === 'manual_new' || actionId === 'manual_clear') {
    pendingNewGuardSeat = '';
  }

  if (transport === 'tmux_key' && seatId && payload) {
    sendTerminalKey(seatId, payload, statusElId, actionId, btn);
  } else if (transport === 'tmux_raw' && seatId && payload) {
    sendTerminalRaw(seatId, payload, statusElId, actionId, btn);
  } else if (transport === 'modal_terminal' && seatId) {
    selectAgent(seatId);
    openTerminalModal(seatId);
  } else if (transport === 'select_seat' && seatId) {
    focusSeatDiagnosis(seatId, findingId);
  } else if (transport === 'gantt_slice') {
    openSliceOnGantt(payload);
  } else if (transport === 'shift_digest') {
    if (typeof closeFleetAdvisorModal === 'function') closeFleetAdvisorModal();
    if (typeof openShiftDigestModal === 'function') openShiftDigestModal('shift');
  } else if (transport === 'git_diff' && seatId) {
    openGitDiffModal(seatId, payload);
  } else if (transport === 'resilience_modal' && seatId) {
    resilienceUi?.openSeatPlan(seatId);
  } else if (transport === 'hygiene_modal') {
    if (typeof closeFleetAdvisorModal === 'function') closeFleetAdvisorModal();
    if (resilienceUi && typeof resilienceUi.openHygienePlan === 'function') resilienceUi.openHygienePlan();
  } else if (transport === 'clipboard' && payload) {
    copyCmd(payload);
  }

  if (closeModal === 'fleet' && typeof closeFleetAdvisorModal === 'function') {
    closeFleetAdvisorModal();
  }
}

function openSliceOnGantt(sliceName = '') {
  const clean = String(sliceName || '').replace(/^slice:/, '').trim();
  const targetChain = clean ? `slice:${clean}` : null;
  if (targetChain && ganttWindowH < 24) {
    const items = typeof getGanttItems === 'function' ? getGanttItems() : [];
    const cutoff = Date.now() - ganttWindowH * 3600 * 1000;
    const inCurWindow = items.some(it =>
      (it.chain === targetChain || it.slice === clean) &&
      new Date(it.endAt || it.claimedAt || it.createdAt || 0).getTime() >= cutoff
    );
    if (!inCurWindow) {
      ganttWindowH = 24;
      document.querySelectorAll('[data-gantt-window]').forEach(b => {
        b.classList.toggle('active', Number(b.getAttribute('data-gantt-window')) === 24);
      });
    }
  }
  setCenterView('gantt');
  if (targetChain) {
    setGanttFocus(targetChain);
  }
  if (typeof showToast === 'function') {
    showToast(td('advisor.ganttOpened', { slice: clean || '24h' }));
  }
}

function openEpicOnGantt(epicName = '') {
  const clean = String(epicName || '').trim();
  if (clean && ganttWindowH < 24) {
    const items = typeof getGanttItems === 'function' ? getGanttItems() : [];
    const cutoff = Date.now() - ganttWindowH * 3600 * 1000;
    const low = clean.toLowerCase();
    const inCurWindow = items.some(it => {
      if (!it) return false;
      const hay = `${it.slice || ''} ${it.chain || ''} ${it.mission || ''} ${it.epic || ''} ${it.project || ''} ${it.rigId || ''}`.toLowerCase();
      return hay.includes(low) && new Date(it.endAt || it.claimedAt || it.createdAt || 0).getTime() >= cutoff;
    });
    if (!inCurWindow) {
      ganttWindowH = 24;
      document.querySelectorAll('[data-gantt-window]').forEach(b => {
        b.classList.toggle('active', Number(b.getAttribute('data-gantt-window')) === 24);
      });
    }
  }
  ganttFocusChain = null;
  ganttMode = 'timeline';
  ganttGroupBy = 'epic';
  ganttSearchQuery = clean;
  if (clean) ganttRigCollapseOverrides[clean] = false;
  syncGanttControlsUi();
  setCenterView('gantt');
  if (typeof showToast === 'function') {
    showToast(td('advisor.epicOpened', { epic: clean || 'all' }));
  }
}

function renderHarnessQuickKeys(agent, statusElId = 'cmdSendStatus') {
  return InspectorView.renderHarnessQuickKeys(getInspectorViewDeps(), agent, statusElId);
}

function renderInspectorAndScorecards(flashHighlight = false) {
  const agent = AGENTS.find(a => a.id === selectedAgentId && inCurrentRig(a.id));
  const body = document.getElementById('inspectorPanelBody');
  body.hidden = !agent;
  if (!agent) {
    document.getElementById('selectedNodeHeaderBadge').textContent = td('rig.chooseSeat');
    return;
  }
  const res = InspectorView.renderInspectorAndScorecards(document, getInspectorViewDeps(), flashHighlight);
  if (agent) {
    const promptOptsBar = document.getElementById('inspectorPromptOptionsBar');
    if (promptOptsBar) {
      const isReadOnlySwarm = Boolean(agent.capabilities && agent.capabilities.canSendKeys === false && agent.capabilities.readOnlyBoard === true);
      const hasTopInline = Boolean(document.getElementById('inspDiagInlineHitl'));
      InspectorView.updateInspectorPromptOptions(
        promptOptsBar,
        (isReadOnlySwarm || hasTopInline) ? '' : renderInteractivePromptOptionsHtml(agent.id, lastScreenBySeat[agent.id] || '', 'cmdSendStatus')
      );
    }
  }
  autoConsentUi?.renderInspector(agent);
  return res;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const DEMO_SCREEN_OVERRIDES = {};

function getDemoTerminalCapture(seatId) {
  if (!window.DemoFixtures || typeof window.DemoFixtures.buildDemoTerminalCapture !== 'function') return '';
  return window.DemoFixtures.buildDemoTerminalCapture(seatId, {
    agent: AGENTS.find(x => x.id === seatId) || null,
    lang: deckLang,
    override: DEMO_SCREEN_OVERRIDES[seatId] || null,
    actionAppliedText: td('demo.actionApplied'),
    idleText: td('demo.idle')
  });
}

async function fetchTerminalCapture(seatId, silent = false) {
  if (!seatId || !inCurrentRig(seatId)) return;
  const box = document.getElementById('tmuxScreenBox');
  const targetAgent = AGENTS.find(x => x.id === seatId);
  if (targetAgent?.operationalState === 'disconnected') {
    if (selectedAgentId === seatId) InspectorView.updateTerminalScreen(box, td('insp.noTerminal'));
    return;
  }
  if (targetAgent && (targetAgent.hasLivePane === false || /\(JSONL\)$/i.test(String(targetAgent.role || '')))) {
    liveScreenCapture = deckLang === 'en'
      ? `📄 Archived JSONL session (${seatId}) — no live tmux pane attached.\nOnly historical token/context telemetry is available.`
      : `📄 Архивная JSONL-сессия (${seatId}) — живая tmux-панель не привязана.\nДоступна только историческая телеметрия токенов и контекста.`;
    lastScreenBySeat[seatId] = liveScreenCapture;
    InspectorView.updateTerminalScreen(box, liveScreenCapture);
    return;
  }
  if (box && !silent && !lastScreenBySeat[seatId]) box.textContent = `Захват экрана tmux для ${seatId}...`;
  try {
    const res = await deckFetch(`/api/capture?seat=${encodeURIComponent(seatId)}&lines=72`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (selectedAgentId !== seatId || targetAgent?.operationalState === 'disconnected') return;
    liveScreenCapture = data.screen || '(Пустой экран терминала)';
    lastScreenBySeat[seatId] = liveScreenCapture;
    recordSeatCaptureMeta(seatId, liveScreenCapture);
  } catch {
    if (selectedAgentId !== seatId || targetAgent?.operationalState === 'disconnected') return;
    liveScreenCapture = getDemoTerminalCapture(seatId);
    lastScreenBySeat[seatId] = liveScreenCapture;
    recordSeatCaptureMeta(seatId, liveScreenCapture);
  }
  const updatedBox = document.getElementById('tmuxScreenBox');
  InspectorView.updateTerminalScreen(updatedBox, liveScreenCapture);
  const quickKeysBar = document.getElementById('ctrlQuickKeysBar');
  const curAgent = AGENTS.find(x => x.id === seatId);
  if (IS_LIVE && curAgent && typeof detectLiveHitlPrompt === 'function') {
    const liveHitl = detectLiveHitlPrompt(liveScreenCapture);
    if (liveHitl.blocked && (curAgent.state !== 'urgent' || (liveHitl.commandPreview && curAgent.needsInputCommand !== liveHitl.commandPreview))) {
      curAgent.state = 'urgent';
      curAgent.needsInputCount = 1;
      curAgent.needsInputReason = liveHitl.reason || 'permission_prompt';
      curAgent.needsInputCommand = liveHitl.commandPreview || curAgent.needsInputCommand || '';
      curAgent.activityLabel = `🚨 NEEDS INPUT (${curAgent.needsInputCommand || curAgent.needsInputReason})`;
      curAgent.isAnomaly = true;
      renderTriageStrip();
      renderWaitRadarAndDecisions();
      renderTopology();
    }
  }
  if (curAgent && curAgent.state === 'urgent') {
    const elDiag = document.getElementById('inspSeatDiagnosis');
    if (elDiag) {
      const diagHtml = InspectorView.renderSeatDiagnosisHtml(getInspectorViewDeps(), curAgent);
      if (elDiag.getAttribute('data-cache-key') !== diagHtml) {
        elDiag.innerHTML = diagHtml;
        elDiag.setAttribute('data-cache-key', diagHtml);
      }
    }
  }
  const promptOptsBar = document.getElementById('inspectorPromptOptionsBar');
  if (promptOptsBar) {
    const isReadOnlySwarm = Boolean(curAgent?.capabilities && curAgent.capabilities.canSendKeys === false && curAgent.capabilities.readOnlyBoard === true);
    const hasTopInline = Boolean(document.getElementById('inspDiagInlineHitl'));
    InspectorView.updateInspectorPromptOptions(
      promptOptsBar,
      (isReadOnlySwarm || hasTopInline) ? '' : renderInteractivePromptOptionsHtml(seatId, liveScreenCapture)
    );
  }
  if (quickKeysBar && curAgent) {
    const qHtml = renderHarnessQuickKeys(curAgent, 'cmdSendStatus');
    if (quickKeysBar.getAttribute('data-cache-key') !== qHtml) {
      quickKeysBar.innerHTML = qHtml;
      quickKeysBar.setAttribute('data-cache-key', qHtml);
    }
  }
}

