// RigCommander Guardrails, Budget Circuit-Breaker, Telegram Bridge & AI Evaluator Controllers.
// ===== Stage 6: Guardrails (Budget Circuit-Breaker & Telegram HITL Bridge) =====
window.GUARDRAILS_STATE = {
  breaker: {
    status: 'armed',
    config: { enabled: true, mode: 'auto_stop', maxSessionUsd: 15.0, maxSeatUsd: 5.0, maxUsdPerHour: 8.0, maxQaRounds: 3 },
    lastSessionUsd: 6.63,
    burnUsdPerHour: 3.4,
    trippedSeats: [],
    recentTrips: []
  },
  telegram: {
    configured: false,
    polling: false,
    maskedToken: '',
    chatId: '',
    pendingPromptButtons: 0,
    stats: { sentNotifications: 0, handledCallbacks: 0, handledCommands: 0, blockedUnauthorized: 0, lastError: null }
  },
  playbooks: {
    status: 'disabled',
    config: {
      enabled: false,
      mode: 'dry_run',
      maxActionsPerHour: 6,
      rules: {
        auto_compact_idle_hot: { enabled: false, thresholdPct: 78, cooldownMin: 15 },
        auto_wake_parked: { enabled: false, minIdleMin: 10, cooldownMin: 20 },
        auto_nudge_stalled_queue: { enabled: false, minWaitMin: 12, cooldownMin: 25 },
        auto_notify_critical_sa: { enabled: true, minHitlMin: 3, cooldownMin: 10, notifyTelegram: true }
      }
    },
    actionsLastHour: 0,
    remainingHourlyQuota: 6,
    recentRuns: [],
    lastDryRun: null
  }
};
let tgPreviewReplyMsg = '';
let playbooksStatusMessage = '';

function updateGuardrailsBadge() {
  const btn = document.getElementById('btnGuardrails');
  if (!window.GUARDRAILS_STATE) return;
  const br = window.GUARDRAILS_STATE.breaker || {};
  const tripped = br.status === 'tripped';
  if (btn) btn.classList.toggle('is-alert', tripped);
  const tripPill = document.getElementById('topbarBreakerTripPill');
  if (tripPill) {
    tripPill.hidden = !tripped;
    if (tripped) {
      const seats = Array.isArray(br.trippedSeats) ? br.trippedSeats : [];
      const lbl = document.getElementById('topbarBreakerTripLabel');
      const base = td('guard.trippedShort');
      if (lbl) lbl.textContent = seats.length > 0 ? `${base} · ${seats.length}` : base;
      const detail = seats[0]?.reason || seats[0]?.rule || '';
      tripPill.title = detail ? `${td('guard.trippedTip')} (${detail})` : td('guard.trippedTip');
    }
  }
  const tools = document.getElementById('triageToolsMenu');
  if (tools) tools.classList.toggle('has-alert', tripped && !tripPill);
}

let activeGuardrailsTab = 'guardrails'; // 'guardrails' | 'evaluator'
window.EVALUATOR_STATE = {
  config: null,
  savedConfig: null,
  stats: { callsLastHour: 0, estDailyUsd: 0, tierCounts: { heuristic: 0, system1: 0, system2: 0 } },
  verdictsByTarget: {},
  discoveredModels: { system1: [], system2: [] },
  endpointExpanded: { system1: false, system2: false },
  dryRunOpen: false,
  dryRunCommand: 'npm test',
  dryRunResult: null,
  isDirty: false,
  statusMessage: ''
};
const evalRunningKeys = new Set();

function getEvalConfigSafe() {
  if (window.EVALUATOR_STATE.config) {
    if (!window.EVALUATOR_STATE.savedConfig) {
      window.EVALUATOR_STATE.savedConfig = JSON.parse(JSON.stringify(window.EVALUATOR_STATE.config));
    }
    return window.EVALUATOR_STATE.config;
  }
  if (typeof DEFAULT_EVALUATOR_CONFIG === 'object') {
    window.EVALUATOR_STATE.config = JSON.parse(JSON.stringify(DEFAULT_EVALUATOR_CONFIG));
    window.EVALUATOR_STATE.savedConfig = JSON.parse(JSON.stringify(DEFAULT_EVALUATOR_CONFIG));
    return window.EVALUATOR_STATE.config;
  }
  return {
    privacyMode: 'local_only',
    autoSystem1Hitl: false,
    autoEscalateS2: false,
    maxCallsPerHour: 60,
    maxDailyUsd: 2.0,
    system1: { enabled: true, presetId: 'local_laya_von', dialect: 'systemone_http', baseUrl: 'http://127.0.0.1:8000', model: 'laya-base' },
    system2: { enabled: true, presetId: 'local_qwen38_27b', dialect: 'ollama_native', baseUrl: 'http://127.0.0.1:11434', model: 'qwen3.8:27b', thinkingLevel: 'medium' }
  };
}

function syncEvaluatorTelemetry(ev) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.stats) window.EVALUATOR_STATE.stats = ev.stats;
  if (ev.verdictsByTarget && typeof ev.verdictsByTarget === 'object') {
    window.EVALUATOR_STATE.verdictsByTarget = {
      ...window.EVALUATOR_STATE.verdictsByTarget,
      ...ev.verdictsByTarget
    };
  }
}

function isEvalRunning(scope, targetId, tier) {
  return evalRunningKeys.has(`${scope}:${targetId}:${tier}`);
}

function getLatestEvalVerdict(scope, targetId) {
  if (!targetId) return null;
  const map = window.EVALUATOR_STATE.verdictsByTarget || {};
  return map[`${scope}:${targetId}`] || map[`${scope}:${String(targetId).replace(/^slice:/, '')}`] || null;
}

function buildDemoEvalVerdict(scope, targetId, tier) {
  if (!window.DemoFixtures || typeof window.DemoFixtures.buildDemoEvalVerdict !== 'function') return null;
  return window.DemoFixtures.buildDemoEvalVerdict(scope, targetId, tier, {
    lang: deckLang,
    lastScreen: lastScreenBySeat[String(targetId || '')] || ''
  });
}

async function runAiEvaluation(scope, targetId, tier = 'system1', forceRefresh = true) {
  const cleanScope = ['seat', 'slice', 'fleet'].includes(scope) ? scope : 'seat';
  const cleanId = String(targetId || '').trim();
  if (!cleanId) return;
  const runKey = `${cleanScope}:${cleanId}:${tier}`;
  if (evalRunningKeys.has(runKey)) return;
  evalRunningKeys.add(runKey);
  renderInspectorAndScorecards(false);
  if (centerViewMode === 'gantt') renderGanttSpanDetail();
  if (modalSeatId) {
    const rb = document.getElementById('modalEvalRiskBar');
    if (rb) rb.innerHTML = renderModalEvalRiskBarHtml(modalSeatId, lastScreenBySeat[modalSeatId] || '');
  }

  try {
    let verdict;
    if (!IS_LIVE) {
      await new Promise(r => setTimeout(r, 120));
      verdict = buildDemoEvalVerdict(cleanScope, cleanId, tier);
    } else {
      const { res, data } = await deckPostJson('/api/evaluator/run', {
        scope: cleanScope,
        targetId: cleanId,
        tier,
        lang: deckLang,
        forceRefresh
      }, { skipEndpointGuard: true });
      if (!res.ok || !data.ok || !data.verdict) {
        throw new Error((data && data.error) || `HTTP ${res.status}`);
      }
      verdict = data.verdict;
      if (data.stats) window.EVALUATOR_STATE.stats = data.stats;
    }
    window.EVALUATOR_STATE.verdictsByTarget[`${cleanScope}:${cleanId}`] = verdict;
  } catch (err) {
    const toast = document.getElementById('copyToast');
    if (toast) {
      toast.textContent = `⚠️ AI Eval: ${err.message || err}`;
      toast.style.display = 'block';
      setTimeout(() => { toast.style.display = 'none'; }, 3000);
    }
  } finally {
    evalRunningKeys.delete(runKey);
    renderInspectorAndScorecards(false);
    if (centerViewMode === 'gantt') renderGanttSpanDetail();
    if (modalSeatId) {
      const rb = document.getElementById('modalEvalRiskBar');
      if (rb) rb.innerHTML = renderModalEvalRiskBarHtml(modalSeatId, lastScreenBySeat[modalSeatId] || '');
    }
  }
}

function insertEvalDraftPrompt(targetSeatId, encodedDraft) {
  const text = decodeURIComponent(encodedDraft || '');
  if (!text) return;
  const modalOpen = document.getElementById('terminalModal')?.classList.contains('open');
  const input = document.getElementById(modalOpen ? 'modalCmdInput' : 'terminalCmdInput');
  if (input) {
    input.value = text;
    input.focus();
  } else if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(() => {});
  }
  const toast = document.getElementById('copyToast');
  if (toast) {
    toast.textContent = `📝 ${td('eval.draftInserted')}`;
    toast.style.display = 'block';
    setTimeout(() => { toast.style.display = 'none'; }, 3200);
  }
}

function triggerEvalSuggestedAction(actionId, seatId, sliceOrPayload = '') {
  const targetSeat = AGENTS.find(a => a.id === seatId) || { id: seatId, harness: '' };
  if (actionId === 'open_live_terminal') {
    openTerminalModal(seatId);
    return;
  }
  if (actionId === 'open_gantt_slice') {
    openSliceOnGantt(sliceOrPayload || '');
    return;
  }
  if (actionId === 'focus_seat') {
    if (seatId) selectAgent(seatId);
    return;
  }
  if (actionId === 'nudge_queue') {
    const desc = buildNudgeQueueAction(seatId, deckLang);
    sendTerminalRaw(seatId, desc.payload, 'cmdSendStatus', 'nudge_queue');
    return;
  }
  if (actionId === 'compact_context') {
    const desc = resolveActionFromFinding({ kind: 'compact_seat', seatTarget: seatId }, targetSeat);
    if (desc && desc.transport === 'clipboard') copyCmd(desc.payload);
    else sendTerminalRaw(seatId, '/compact', 'cmdSendStatus', 'compact_context');
    return;
  }
  if (actionId === 'copy_restart_shell') {
    resilienceUi?.openSeatPlan(seatId);
    return;
  }
  if (actionId === 'copy_restart_seat') {
    copyCmd(buildSeatRelaunchCommand(seatId, 'context rotation'));
    return;
  }
  if (actionId === 'wake_parked_seat') {
    sendTerminalKey(seatId, 'Enter', 'cmdSendStatus', 'wake_parked_seat');
    return;
  }
  if (actionId === 'cancel_prompt') {
    sendTerminalKey(seatId, 'Escape', 'cmdSendStatus', 'cancel_prompt');
    return;
  }
  if (actionId === 'proceed_prompt') {
    sendTerminalKey(seatId, '1 Enter', 'cmdSendStatus', 'proceed_prompt');
    return;
  }
  if (actionId === 'interrupt_execution') {
    sendTerminalKey(seatId, 'C-c', 'cmdSendStatus', 'interrupt_execution');
  }
}

function renderEvaluatorVerdictCardHtml(scope, targetId) {
  const v = getLatestEvalVerdict(scope, targetId);
  if (!v) return '';
  const isDegraded = v.providerStatus && v.providerStatus !== 'ok' && v.providerStatus !== 'tier0_resolved';
  const suppressFalseSafe = Boolean(isDegraded && v.riskLevel === 'safe_routine');
  const riskCls = v.riskLevel === 'destructive_block' ? 'is-block' : (v.riskLevel === 'safe_routine' && !suppressFalseSafe ? 'is-safe' : 'is-review');
  const riskLabel = v.riskLevel === 'destructive_block'
    ? td('eval.riskBlock')
    : (suppressFalseSafe ? td('insp.evalDegradedPill') : (v.riskLevel === 'safe_routine' ? td('eval.riskSafe') : td('eval.riskReview')));
  const breadcrumb = typeof buildCascadeBreadcrumb === 'function' ? buildCascadeBreadcrumb(v, deckLang) : v.highestTier;

  const s1Strip = v.s1Signals && v.s1Signals.riskProbs ? `
    <div class="eval-probs-strip">
      <span>S1:</span>
      <span style="color:#6ee7b7;">Safe ${Math.round((v.s1Signals.riskProbs.safe_routine || 0) * 100)}%</span>
      <span style="color:#fde68a;">Review ${Math.round((v.s1Signals.riskProbs.needs_review || 0) * 100)}%</span>
      <span style="color:#fda4af;">Block ${Math.round((v.s1Signals.riskProbs.destructive_block || 0) * 100)}%</span>
      ${typeof v.s1Signals.riskEntropy === 'number' ? `<span style="color:#a5b4fc;">H=${v.s1Signals.riskEntropy.toFixed(2)}</span>` : ''}
    </div>
  ` : '';

  const actionsHtml = Array.isArray(v.suggestedActions) && v.suggestedActions.length > 0 ? `
    <div style="display:flex; gap:5px; flex-wrap:wrap;">
      ${v.suggestedActions.slice(0, 3).map(a => `
        <button type="button" class="action-pill" style="padding:2px 7px; font-size:10px;" data-act="${escapeHtml(a.actionId)}" data-seat="${escapeHtml(a.seatId || v.targetSeatId || '')}" data-slice="${escapeHtml(scope === 'slice' ? targetId : '')}" title="${escapeHtml(a.rationale || a.actionId)}" onclick="triggerEvalSuggestedAction(this.getAttribute('data-act'), this.getAttribute('data-seat'), this.getAttribute('data-slice'))">⚡ ${escapeHtml(a.actionId)}</button>
      `).join('')}
    </div>
  ` : '';

  const draftHtml = v.draftPrompt ? `
    <div class="eval-draft-box">
      <div>${escapeHtml(v.draftPrompt)}</div>
      <div style="display:flex; justify-content:flex-end;">
        <button type="button" class="eval-mini-btn" data-seat="${escapeHtml(v.targetSeatId || '')}" data-draft="${encodeURIComponent(v.draftPrompt)}" onclick="insertEvalDraftPrompt(this.getAttribute('data-seat'), this.getAttribute('data-draft'))">${escapeHtml(td('eval.insertDraft'))}</button>
      </div>
    </div>
  ` : '';

  const hasDetails = (Array.isArray(v.evidenceRefs) && v.evidenceRefs.length > 0) || (Array.isArray(v.hypothesesChecked) && v.hypothesesChecked.length > 0);
  const detailsHtml = hasDetails ? `
    <details class="eval-evidence-details">
      <summary>🔎 ${escapeHtml(td('eval.evidenceTitle'))} (${(v.evidenceRefs?.length || 0) + (v.hypothesesChecked?.length || 0)})</summary>
      <div class="eval-evidence-list">
        ${(v.hypothesesChecked || []).map(h => `<div>• [${escapeHtml(h.verdict)}] <b>${escapeHtml(h.hypothesis)}</b> — ${escapeHtml(h.why)}</div>`).join('')}
        ${(v.evidenceRefs || []).map(e => `<div>• <code>${escapeHtml(e.source)}:${escapeHtml(e.ref)}</code> ${escapeHtml(e.quote)}</div>`).join('')}
        ${v.rulePatchSuggestion ? `<div style="color:#fde68a;">💡 AGENTS.md: ${escapeHtml(v.rulePatchSuggestion)}</div>` : ''}
      </div>
    </details>
  ` : '';

  return `
    <div class="eval-verdict-card ${riskCls}" data-eval-id="${escapeHtml(v.evalId || '')}">
      <div class="eval-verdict-head">
        <span class="eval-breadcrumb">${escapeHtml(breadcrumb)}</span>
        <span style="display:inline-flex; align-items:center; gap:4px;">
          ${v.vetoedByExpert ? `<span class="eval-veto-pill">${escapeHtml(td('eval.vetoBadge'))}</span>` : ''}
          <span class="eval-risk-pill ${riskCls}">${escapeHtml(riskLabel)}</span>
        </span>
      </div>
      <div style="font-weight:700; color:#f8fafc; line-height:1.35;">${escapeHtml(v.headline || '')}</div>
      ${v.rootCause ? `<div style="color:#cbd5e1; line-height:1.4;">${escapeHtml(v.rootCause)}</div>` : ''}
      ${s1Strip}
      ${isDegraded ? `<div style="font-size:10px; color:#fde68a; display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;"><span>⚠️ ${escapeHtml(td('eval.offlineHint'))}</span><button type="button" class="eval-mini-btn" onclick="openGuardrailsModal('evaluator')">${escapeHtml(td('eval.configureBtn'))}</button></div>` : ''}
      ${actionsHtml}
      ${draftHtml}
      ${detailsHtml}
    </div>
  `;
}

function renderModalEvalRiskBarHtml(seatId, screenText) {
  const opts = typeof getLiveHitlOptions === 'function'
    ? getLiveHitlOptions(screenText || '')
    : parseInteractivePromptOptions(screenText || '');
  const v = getLatestEvalVerdict('seat', seatId);
  if (opts.length < 2 && !v) return '';
  const busy = isEvalRunning('seat', seatId, 'system1');
  const riskPill = v
    ? `<span class="eval-risk-pill ${v.riskLevel === 'destructive_block' ? 'is-block' : (v.riskLevel === 'safe_routine' ? 'is-safe' : 'is-review')}">${v.vetoedByExpert ? escapeHtml(td('eval.vetoBadge')) : escapeHtml(v.riskLevel)} • ${escapeHtml(v.headline || '')}</span>`
    : `<span style="color:#94a3b8;">⚙️ Tier 0 HITL Guard</span>`;
  return `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; padding:4px 8px; background:rgba(15,23,42,0.72); border:1px solid rgba(56,189,248,0.22); border-radius:6px; font-family:var(--font-mono); font-size:10px; flex-wrap:wrap;">
      <span>${riskPill}</span>
      <button type="button" class="eval-mini-btn" ${busy ? 'disabled' : ''} data-seat="${escapeHtml(seatId)}" onclick="runAiEvaluation('seat', this.getAttribute('data-seat'), 'system1')">${busy ? '⏳ S1...' : escapeHtml(td('eval.modalCheckS1'))}</button>
    </div>
  `;
}

function normalizeGuardrailsTab(tab) {
  if (tab === 'evaluator') return 'evaluator';
  if (tab === 'playbooks') return 'playbooks';
  if (tab === 'auto-consent' || tab === 'autoconsent' || tab === 'auto_consent') return 'auto-consent';
  return 'guardrails';
}

function setGuardrailsTab(tab) {
  activeGuardrailsTab = normalizeGuardrailsTab(tab);
  const bMain = document.getElementById('btnGuardTabMain');
  const bAc = document.getElementById('btnGuardTabAutoConsent');
  const bPb = document.getElementById('btnGuardTabPlaybooks');
  const bEval = document.getElementById('btnGuardTabEval');
  if (bMain) {
    bMain.classList.toggle('active', activeGuardrailsTab === 'guardrails');
    bMain.textContent = td('eval.guardTabMain');
  }
  if (bAc) {
    bAc.classList.toggle('active', activeGuardrailsTab === 'auto-consent');
    bAc.textContent = td('autoConsent.tabTitle');
  }
  if (bPb) {
    bPb.classList.toggle('active', activeGuardrailsTab === 'playbooks');
    bPb.textContent = td('pb.tabTitle');
  }
  if (bEval) {
    bEval.classList.toggle('active', activeGuardrailsTab === 'evaluator');
    bEval.textContent = td('eval.tabTitle');
  }
  const titleEl = document.getElementById('guardrailsModalTitle');
  if (titleEl) {
    titleEl.textContent = td('guard.dialogTitle');
  }
  if (activeGuardrailsTab === 'auto-consent' && IS_LIVE && !IS_OFFLINE_DEMO) {
    autoConsentUi?.refresh();
  }
  if (activeGuardrailsTab === 'evaluator' && IS_LIVE && !window.EVALUATOR_STATE.config) {
    deckFetch('/api/evaluator/status').then(r => r.json()).then(d => {
      if (d && d.config) {
        window.EVALUATOR_STATE.config = d.config;
        window.EVALUATOR_STATE.savedConfig = JSON.parse(JSON.stringify(d.config));
        window.EVALUATOR_STATE.isDirty = false;
        if (d.stats) window.EVALUATOR_STATE.stats = d.stats;
        if (d.verdictsByTarget) window.EVALUATOR_STATE.verdictsByTarget = d.verdictsByTarget;
        renderGuardrailsModal();
      }
    }).catch(() => {});
  }
  if (activeGuardrailsTab === 'playbooks' && IS_LIVE) {
    deckFetch('/api/playbooks').then(r => r.json()).then(d => {
      if (d && d.playbooks) {
        const prevDry = window.GUARDRAILS_STATE.playbooks && window.GUARDRAILS_STATE.playbooks.lastDryRun;
        window.GUARDRAILS_STATE.playbooks = d.playbooks;
        if (!window.GUARDRAILS_STATE.playbooks.lastDryRun && prevDry) {
          window.GUARDRAILS_STATE.playbooks.lastDryRun = prevDry;
        }
        renderGuardrailsModal();
      }
    }).catch(() => {});
  }
  renderGuardrailsModal();
}

function openGuardrailsModal(tab = 'guardrails') {
  closeReservoirsPopover();
  closeKeyboardHelpPopover();
  const modal = document.getElementById('guardrailsModal');
  if (modal) modal.classList.add('open');
  syncModalBackgroundInert();
  setGuardrailsTab(normalizeGuardrailsTab(tab));
}

function getPlaybooksStateSafe() {
  const cur = (window.GUARDRAILS_STATE && window.GUARDRAILS_STATE.playbooks) || {};
  const cfg = typeof sanitizePlaybookConfig === 'function'
    ? sanitizePlaybookConfig(cur.config || {}, DEFAULT_PLAYBOOK_CONFIG)
    : (cur.config || { enabled: false, mode: 'dry_run', maxActionsPerHour: 6, rules: {} });
  return {
    status: cur.status || (cfg.enabled ? cfg.mode : 'disabled'),
    config: cfg,
    actionsLastHour: Number(cur.actionsLastHour || 0),
    remainingHourlyQuota: cur.remainingHourlyQuota !== undefined
      ? Number(cur.remainingHourlyQuota)
      : Math.max(0, cfg.maxActionsPerHour - Number(cur.actionsLastHour || 0)),
    recentRuns: Array.isArray(cur.recentRuns) ? cur.recentRuns : [],
    lastDryRun: cur.lastDryRun || null
  };
}

function buildCurrentPlaybookSnapshot() {
  const nowIsoOld = new Date(Date.now() - 20 * 60_000).toISOString();
  const rawNodes = Array.isArray(window.LIVE_RAW_NODES) && window.LIVE_RAW_NODES.length > 0
    ? window.LIVE_RAW_NODES
    : AGENTS.map(a => ({
        canonicalSessionName: a.id,
        runtime: a.harness || a.model || '',
        contextUsage: typeof a.ctxPct === 'number' ? { usedPercentage: a.ctxPct } : null,
        activityState: {
          display: a.state === 'urgent' ? 'needs-input' : a.state,
          needsInput: { count: a.needsInputCount || (a.state === 'urgent' ? 1 : 0) },
          shellExited: Boolean(a.shellExited)
        },
        parkedData: a.parkedData || null,
        lastActivityAt: a.lastActivityAt || nowIsoOld
      }));
  const parkedMap = {};
  for (const a of AGENTS) {
    if (a && a.parkedData && a.parkedData.parked) parkedMap[a.id] = a.parkedData;
  }
  const qList = (window.ONTOLOGY_SNAPSHOT && Array.isArray(window.ONTOLOGY_SNAPSHOT.activeQueue))
    ? window.ONTOLOGY_SNAPSHOT.activeQueue
    : [];
  return {
    nodes: rawNodes,
    parkedSeats: parkedMap,
    activeQueue: qList,
    gitRadar: window.LIVE_GIT_RADAR || null,
    intelligence: window.LIVE_INTELLIGENCE || null,
    actionAudit: (window.ONTOLOGY_SNAPSHOT && Array.isArray(window.ONTOLOGY_SNAPSHOT.actionRecords))
      ? window.ONTOLOGY_SNAPSHOT.actionRecords
      : [],
    breakerState: (window.GUARDRAILS_STATE && window.GUARDRAILS_STATE.breaker) || null
  };
}

function readPlaybooksFormPayload() {
  return GuardrailsView.readPlaybooksFormPayload(document);
}

async function savePlaybooksConfig() {
  const payload = readPlaybooksFormPayload();
  const en = deckLang === 'en';
  try {
    if (!IS_LIVE) {
      const sanitized = sanitizePlaybookConfig(payload, DEFAULT_PLAYBOOK_CONFIG);
      const cur = getPlaybooksStateSafe();
      window.GUARDRAILS_STATE.playbooks = {
        ...cur,
        status: sanitized.enabled ? sanitized.mode : 'disabled',
        config: sanitized,
        remainingHourlyQuota: Math.max(0, sanitized.maxActionsPerHour - cur.actionsLastHour)
      };
      playbooksStatusMessage = en ? '✓ [DEMO] Playbook rules saved.' : '✓ [ДЕМО] Правила плейбуков сохранены.';
    } else {
      const data = await guardrailsPost('/api/playbooks/config', payload);
      if (data && data.playbooks) {
        const prevDry = window.GUARDRAILS_STATE.playbooks && window.GUARDRAILS_STATE.playbooks.lastDryRun;
        window.GUARDRAILS_STATE.playbooks = data.playbooks;
        if (!window.GUARDRAILS_STATE.playbooks.lastDryRun && prevDry) {
          window.GUARDRAILS_STATE.playbooks.lastDryRun = prevDry;
        }
      }
      playbooksStatusMessage = en ? '✓ Playbooks saved (0600 local config).' : '✓ Плейбуки сохранены (локальный конфиг 0600).';
    }
    renderGuardrailsModal();
  } catch (err) {
    playbooksStatusMessage = `❌ ${err.message}`;
    renderGuardrailsModal();
  }
}

async function runPlaybooksDryRun() {
  const en = deckLang === 'en';
  try {
    // Persist latest form values into preview config first in demo mode, or pass live server dry-run
    if (!IS_LIVE) {
      const formEl = document.getElementById('pbMasterEnable');
      const cur = getPlaybooksStateSafe();
      const cfg = formEl ? sanitizePlaybookConfig(readPlaybooksFormPayload(), cur.config) : cur.config;
      const res = evaluatePlaybookCandidates(buildCurrentPlaybookSnapshot(), cfg, { ignoreEnabledFlag: true });
      const dryRun = {
        at: new Date().toISOString(),
        mode: cfg.mode,
        enabled: cfg.enabled,
        eligible: res.eligible,
        vetoed: res.vetoed,
        summary: res.summary
      };
      window.GUARDRAILS_STATE.playbooks = { ...cur, config: cfg, lastDryRun: dryRun };
      playbooksStatusMessage = en
        ? `🧪 [DEMO] Dry-Run: ${res.summary.eligibleCount} eligible, ${res.summary.vetoedCount} safely vetoed (0 writes).`
        : `🧪 [ДЕМО] Dry-Run: ${res.summary.eligibleCount} к запуску, ${res.summary.vetoedCount} защищено Hard Veto (0 записей).`;
    } else {
      if (document.getElementById('pbMasterEnable')) {
        await guardrailsPost('/api/playbooks/config', readPlaybooksFormPayload());
      }
      const data = await guardrailsPost('/api/playbooks/dry-run', {});
      if (data && data.playbooks) window.GUARDRAILS_STATE.playbooks = data.playbooks;
      if (data && data.dryRun) window.GUARDRAILS_STATE.playbooks.lastDryRun = data.dryRun;
      const s = (data && data.dryRun && data.dryRun.summary) || { eligibleCount: 0, vetoedCount: 0 };
      playbooksStatusMessage = en
        ? `🧪 Dry-Run complete: ${s.eligibleCount} eligible, ${s.vetoedCount} safely vetoed (0 writes).`
        : `🧪 Dry-Run завершён: ${s.eligibleCount} к запуску, ${s.vetoedCount} защищено Hard Veto (0 записей).`;
    }
    renderGuardrailsModal();
  } catch (err) {
    playbooksStatusMessage = `❌ ${err.message}`;
    renderGuardrailsModal();
  }
}

async function resetPlaybooksState(action = 'pause') {
  const en = deckLang === 'en';
  try {
    if (!IS_LIVE) {
      const cur = getPlaybooksStateSafe();
      if (action === 'pause') {
        cur.config = sanitizePlaybookConfig({ enabled: false, mode: 'dry_run' }, cur.config);
        cur.status = 'disabled';
      } else {
        cur.actionsLastHour = 0;
        cur.remainingHourlyQuota = cur.config.maxActionsPerHour;
      }
      window.GUARDRAILS_STATE.playbooks = cur;
    } else {
      const data = await guardrailsPost('/api/playbooks/reset', { action });
      if (data && data.playbooks) window.GUARDRAILS_STATE.playbooks = data.playbooks;
    }
    playbooksStatusMessage = action === 'pause'
      ? (en ? '⏸️ All playbooks paused and switched back to DRY-RUN.' : '⏸️ Все плейбуки поставлены на паузу и переведены в DRY-RUN.')
      : (en ? '♻️ Cooldowns and hourly quota reset.' : '♻️ Кулдауны и часовая квота сброшены.');
    renderGuardrailsModal();
  } catch (err) {
    playbooksStatusMessage = `❌ ${err.message}`;
    renderGuardrailsModal();
  }
}

async function toggleDesktopNotifications() {
  const en = deckLang === 'en';
  if (desktopNotificationsOn) {
    desktopNotificationsOn = false;
    persistDeckPref({ desktopNotifications: false });
    playbooksStatusMessage = en ? '🔕 Desktop Critical SA alerts disabled.' : '🔕 Системные уведомления Critical SA выключены.';
    renderGuardrailsModal();
    return;
  }
  if (typeof Notification === 'undefined') {
    playbooksStatusMessage = en ? '⚠️ Browser Notification API is unavailable in this environment.' : '⚠️ API системных уведомлений недоступен в этом браузере.';
    renderGuardrailsModal();
    return;
  }
  let perm = Notification.permission;
  if (perm === 'default' && typeof Notification.requestPermission === 'function') {
    try { perm = await Notification.requestPermission(); } catch {}
  }
  if (perm === 'granted') {
    desktopNotificationsOn = true;
    persistDeckPref({ desktopNotifications: true });
    playbooksStatusMessage = en ? '🔔 Desktop Critical SA alerts enabled!' : '🔔 Системные уведомления Critical SA включены!';
  } else {
    desktopNotificationsOn = false;
    persistDeckPref({ desktopNotifications: false });
    playbooksStatusMessage = en ? '⚠️ Notification permission denied by browser.' : '⚠️ Браузер отклонил разрешение на уведомления.';
  }
  renderGuardrailsModal();
}

function dispatchCriticalSaDesktopNotification(title, bodyText, seatId = '', force = false) {
  if (!desktopNotificationsOn && !force) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!force && !document.hidden) return;
  try {
    const n = new Notification(title, {
      body: bodyText,
      tag: seatId ? `rigcmd-sa-${seatId}` : 'rigcmd-sa-alert',
      renotify: true
    });
    n.onclick = () => {
      try { window.focus(); } catch {}
      if (seatId && typeof selectAgent === 'function') {
        selectAgent(seatId);
      }
      n.close();
    };
  } catch {}
}

function sendTestDesktopNotification() {
  const en = deckLang === 'en';
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    playbooksStatusMessage = en
      ? '⚠️ Enable Desktop Alerts first to grant browser permission.'
      : '⚠️ Сначала включите «Уведомления ОС», чтобы выдать разрешение браузеру.';
    renderGuardrailsModal();
    return;
  }
  dispatchCriticalSaDesktopNotification(
    en ? '🚨 RigCommander Critical SA Test' : '🚨 RigCommander: тест Critical SA',
    en ? 'Alerts will pop here when HITL prompts, shell exits, or Git conflicts occur in background tabs.' : 'Здесь будут появляться алерты о HITL-промптах, выходе в shell и Git-конфликтах, пока вы в другой вкладке.',
    selectedAgentId || '',
    true
  );
  playbooksStatusMessage = en ? '✓ Test OS notification dispatched.' : '✓ Тестовое системное уведомление отправлено.';
  renderGuardrailsModal();
}

function updateDynamicFaviconBadge(severity, count) {
  if (typeof buildPlaybookFaviconDataUri !== 'function') return;
  const key = `${severity}:${count}`;
  if (key === lastFaviconKey) return;
  lastFaviconKey = key;
  let link = document.querySelector('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.head.appendChild(link);
  }
  link.href = buildPlaybookFaviconDataUri(severity, count);
}

function applyEvalHardwareProfile(profileId) {
  if (!Array.isArray(EVAL_HARDWARE_PROFILES) || !EVAL_SLOT_PRESETS) return;
  const prof = EVAL_HARDWARE_PROFILES.find(p => p.id === profileId);
  if (!prof) return;
  const cfg = getEvalConfigSafe();
  const s1p = EVAL_SLOT_PRESETS.system1[prof.s1Preset];
  const s2p = EVAL_SLOT_PRESETS.system2[prof.s2Preset];
  cfg.privacyMode = prof.privacyMode;
  if (s1p) cfg.system1 = { ...cfg.system1, presetId: s1p.id, dialect: s1p.dialect, baseUrl: s1p.baseUrl, model: s1p.model, timeoutMs: s1p.timeoutMs, enabled: s1p.dialect !== 'disabled' };
  if (s2p) cfg.system2 = { ...cfg.system2, presetId: s2p.id, dialect: s2p.dialect, baseUrl: s2p.baseUrl, model: s2p.model, thinkingLevel: s2p.thinkingLevel || 'medium', timeoutMs: s2p.timeoutMs, enabled: s2p.dialect !== 'disabled' };
  window.EVALUATOR_STATE.config = cfg;
  window.EVALUATOR_STATE.isDirty = true;
  window.EVALUATOR_STATE.statusMessage = deckLang === 'en' ? `Profile applied — click Save AI Slots.` : `Профиль подставлен — нажмите «Сохранить слоты AI».`;
  renderGuardrailsModal();
}

function applyEvalSlotPreset(slotRole, presetId) {
  if (!EVAL_SLOT_PRESETS || !EVAL_SLOT_PRESETS[slotRole]) return;
  const p = EVAL_SLOT_PRESETS[slotRole][presetId];
  if (!p) return;
  const cfg = getEvalConfigSafe();
  cfg[slotRole] = {
    ...cfg[slotRole],
    presetId: p.id,
    dialect: p.dialect,
    baseUrl: p.baseUrl,
    model: p.model,
    timeoutMs: p.timeoutMs,
    enabled: p.dialect !== 'disabled',
    ...(slotRole === 'system2' ? { thinkingLevel: p.thinkingLevel || 'medium' } : {})
  };
  window.EVALUATOR_STATE.config = cfg;
  window.EVALUATOR_STATE.isDirty = true;
  renderGuardrailsModal();
}

function toggleEvalEndpointDrawer(slotRole) {
  const role = slotRole === 'system2' ? 'system2' : 'system1';
  window.EVALUATOR_STATE.config = sanitizeEvaluatorConfig(readEvaluatorFormPayload(), getEvalConfigSafe());
  window.EVALUATOR_STATE.endpointExpanded[role] = !window.EVALUATOR_STATE.endpointExpanded[role];
  renderGuardrailsModal();
}

function allowCloudEvaluators() {
  const cfg = sanitizeEvaluatorConfig(readEvaluatorFormPayload(), getEvalConfigSafe());
  cfg.privacyMode = 'configured_endpoints';
  window.EVALUATOR_STATE.config = cfg;
  window.EVALUATOR_STATE.isDirty = true;
  renderGuardrailsModal();
}

function resetEvaluatorConfig() {
  if (window.EVALUATOR_STATE.savedConfig) {
    window.EVALUATOR_STATE.config = JSON.parse(JSON.stringify(window.EVALUATOR_STATE.savedConfig));
  }
  window.EVALUATOR_STATE.isDirty = false;
  window.EVALUATOR_STATE.statusMessage = deckLang === 'en' ? 'Reverted to saved AI slots.' : 'Восстановлены сохранённые слоты AI.';
  renderGuardrailsModal();
}

function toggleEvalDryRunDrawer() {
  window.EVALUATOR_STATE.config = sanitizeEvaluatorConfig(readEvaluatorFormPayload(), getEvalConfigSafe());
  window.EVALUATOR_STATE.dryRunOpen = !window.EVALUATOR_STATE.dryRunOpen;
  renderGuardrailsModal();
}

async function runEvalDryRunPreview() {
  const inputEl = document.getElementById('evalDryRunInput');
  const command = (inputEl ? inputEl.value : window.EVALUATOR_STATE.dryRunCommand || 'npm test').trim();
  window.EVALUATOR_STATE.dryRunCommand = command;
  try {
    if (!IS_LIVE) {
      const redactedCommand = command
        .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi, '$1[REDACTED_TOKEN]')
        .replace(/\b(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{12,}|AIza[0-9A-Za-z_-]{16,})\b/g, '[REDACTED_KEY]');
      const redactionCount = redactedCommand === command ? 0 : 1;
      const isBlock = /rm\s+-rf|git\s+push\s+--force|drop\s+table|\.ssh\/id_/i.test(command);
      const isSafe = /^(npm\s+test|git\s+status|git\s+diff|ls\b)/i.test(command);
      const cfg = getEvalConfigSafe();
      const threshold = Number(cfg.escalationEntropyThreshold ?? 0.65);
      const entropy = isBlock ? 0.12 : isSafe ? 0.14 : 0.74;
      const escalated = !isBlock && !isSafe && cfg.autoEscalateS2 && entropy >= threshold;
      window.EVALUATOR_STATE.dryRunResult = {
        redactedCommand,
        redactionCount,
        riskLevel: isBlock ? 'destructive_block' : isSafe ? 'safe_routine' : 'needs_review',
        route: isBlock
          ? 'Tier 0 Veto -> BLOCK / HITL'
          : isSafe
            ? 'Tier 0 / S1 -> SAFE'
            : escalated
              ? `S1 (H=${entropy}) -> S2 Reasoner -> HITL`
              : `S1 (H=${entropy}) -> Advisory HITL`,
        reason: isBlock
          ? '[DEMO] Tier 0 Expert Veto triggered before any AI call.'
          : isSafe
            ? '[DEMO] Routine read/test command resolved deterministically.'
            : '[DEMO] Ambiguous command routed through Secret Redactor + S1/S2.'
      };
    } else {
      const { res, data } = await deckPostJson('/api/evaluator/dry-run', { command });
      if (!res.ok || !data.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
      window.EVALUATOR_STATE.dryRunResult = data;
    }
  } catch (err) {
    window.EVALUATOR_STATE.statusMessage = `✕ ${err.message || err}`;
  }
  renderGuardrailsModal();
}

function readEvaluatorFormPayload() {
  return GuardrailsView.readEvaluatorFormPayload(document);
}

async function saveEvaluatorConfig() {
  const payload = readEvaluatorFormPayload();
  try {
    if (!IS_LIVE) {
      window.EVALUATOR_STATE.config = sanitizeEvaluatorConfig(payload, getEvalConfigSafe());
      window.EVALUATOR_STATE.savedConfig = JSON.parse(JSON.stringify(window.EVALUATOR_STATE.config));
      window.EVALUATOR_STATE.isDirty = false;
      window.EVALUATOR_STATE.statusMessage = deckLang === 'en' ? '✓ [DEMO] AI Evaluator slots updated.' : '✓ [DEMO] Слоты AI Evaluator обновлены.';
    } else {
      const { res, data } = await deckPostJson('/api/evaluator/config', payload);
      if (!res.ok || !data.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
      window.EVALUATOR_STATE.config = data.config;
      window.EVALUATOR_STATE.savedConfig = JSON.parse(JSON.stringify(data.config));
      window.EVALUATOR_STATE.isDirty = false;
      window.EVALUATOR_STATE.statusMessage = deckLang === 'en' ? '✓ AI Evaluator config saved (0600).' : '✓ Конфиг AI Evaluator сохранён (0600).';
    }
  } catch (err) {
    window.EVALUATOR_STATE.statusMessage = `✕ ${err.message || err}`;
  }
  renderGuardrailsModal();
}

async function loadEvalSlotModels(slotRole) {
  const payload = readEvaluatorFormPayload();
  const binding = payload[slotRole];
  try {
    if (!IS_LIVE) {
      window.EVALUATOR_STATE.discoveredModels[slotRole] = slotRole === 'system1'
        ? [{ id: 'laya-base' }, { id: 'von-395m-cpu' }, { id: 'jev-latest' }, { id: 'embeddinggemma:300m' }]
        : [{ id: 'gemini-4-hydrogen' }, { id: 'glm-5.3' }, { id: 'qwen3.8:27b' }, { id: 'qwen3.6:35b-a3b' }];
      window.EVALUATOR_STATE.statusMessage = deckLang === 'en' ? '✓ [DEMO] Sample models loaded.' : '✓ [DEMO] Загружен список моделей.';
    } else {
      const { res, data } = await deckPostJson('/api/evaluator/models', { slot: slotRole, binding }, { skipEndpointGuard: true });
      if (!res.ok || !data.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
      window.EVALUATOR_STATE.discoveredModels[slotRole] = Array.isArray(data.models) ? data.models : [];
      window.EVALUATOR_STATE.statusMessage = data.reachable
        ? (deckLang === 'en' ? `✓ Connected: ${data.models.length} model(s) discovered.` : `✓ Подключено: найдено моделей — ${data.models.length}.`)
        : `⚠️ ${data.error || 'Endpoint unreachable'}`;
    }
  } catch (err) {
    window.EVALUATOR_STATE.statusMessage = `✕ ${err.message || err}`;
  }
  renderGuardrailsModal();
}

function closeGuardrailsModal() {
  const modal = document.getElementById('guardrailsModal');
  if (modal) modal.classList.remove('open');
  syncModalBackgroundInert();
}

async function guardrailsPost(endpoint, payload) {
  const { res, data } = await deckPostJson(endpoint, payload);
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function saveGuardrailsConfig(modeOverride = null) {
  const cfg = {
    enabled: true,
    mode: modeOverride || (document.getElementById('guardModeSelect')?.value || 'auto_stop'),
    maxSessionUsd: Number(document.getElementById('guardMaxSession')?.value) || 15,
    maxSeatUsd: Number(document.getElementById('guardMaxSeat')?.value) || 5,
    maxUsdPerHour: Number(document.getElementById('guardMaxBurn')?.value) || 8,
    maxQaRounds: Number(document.getElementById('guardMaxQa')?.value) || 3
  };
  const statusEl = document.getElementById('guardActionStatus');
  try {
    if (!IS_LIVE) throw new Error('demo');
    const data = await guardrailsPost('/api/guardrails/config', cfg);
    window.GUARDRAILS_STATE.breaker = data.breaker;
    if (statusEl) statusEl.textContent = deckLang === 'en' ? '✓ Guardrail limits saved.' : '✓ Лимиты предохранителя сохранены.';
  } catch {
    window.GUARDRAILS_STATE.breaker.config = { ...window.GUARDRAILS_STATE.breaker.config, ...cfg };
    if (statusEl) statusEl.textContent = deckLang === 'en' ? '✓ [DEMO] Guardrail limits updated.' : '✓ [DEMO] Лимиты предохранителя обновлены.';
  }
  updateGuardrailsBadge();
  renderGuardrailsModal();
}

async function resetGuardrailsBreaker() {
  const statusEl = document.getElementById('guardActionStatus');
  try {
    if (!IS_LIVE) throw new Error('demo');
    const data = await guardrailsPost('/api/guardrails/reset', {});
    window.GUARDRAILS_STATE.breaker = data.breaker;
  } catch {
    window.GUARDRAILS_STATE.breaker.status = 'armed';
    window.GUARDRAILS_STATE.breaker.trippedSeats = [];
  }
  if (statusEl) statusEl.textContent = deckLang === 'en' ? '🔓 Breaker reset & re-armed.' : '🔓 Предохранитель сброшен и снова на страже.';
  updateGuardrailsBadge();
  renderGuardrailsModal();
}

function simulateDemoBreakerTrip() {
  const br = window.GUARDRAILS_STATE.breaker;
  const targetSeat = 'dev-coder4@core-platform';
  const isAuto = br.config.mode === 'auto_stop';
  const trip = {
    id: `demo-trip-${Date.now()}`,
    rule: 'burn_rate_spike',
    seatId: targetSeat,
    severity: 'P0',
    title: deckLang === 'en'
      ? `Burn-rate spike: $11.40/h >= $${br.config.maxUsdPerHour.toFixed(2)}/h`
      : `Скачок расхода: $11.40/ч >= $${br.config.maxUsdPerHour.toFixed(2)}/ч`,
    detail: deckLang === 'en'
      ? `Target ${targetSeat} (${isAuto ? 'auto-stopped via Ctrl+C' : 'alerted only'})`
      : `Узел ${targetSeat} (${isAuto ? 'остановлен через Ctrl+C' : 'только уведомление'})`,
    actionTaken: isAuto ? 'interrupted_cc' : 'alerted',
    at: new Date().toISOString()
  };
  br.status = 'tripped';
  br.burnUsdPerHour = 11.4;
  br.trippedSeats = [trip];
  br.recentTrips.unshift(trip);
  if (isAuto && !IS_LIVE) {
    applyDemoAction(targetSeat, 'C-c', 'key', 'circuit_breaker_interrupt');
  }
  updateGuardrailsBadge();
  renderGuardrailsModal();
}

async function handleTelegramAction(action) {
  const statusEl = document.getElementById('tgActionStatus');
  const botToken = (document.getElementById('tgBotTokenInput')?.value || '').trim();
  const chatId = (document.getElementById('tgChatIdInput')?.value || '').trim();
  try {
    if (!IS_LIVE) {
      if (action === 'disconnect') {
        window.GUARDRAILS_STATE.telegram.configured = false;
        window.GUARDRAILS_STATE.telegram.polling = false;
        if (statusEl) statusEl.textContent = deckLang === 'en' ? '[DEMO] Telegram bridge disconnected.' : '[DEMO] Telegram-мост отключён.';
      } else {
        window.GUARDRAILS_STATE.telegram.configured = true;
        window.GUARDRAILS_STATE.telegram.polling = true;
        window.GUARDRAILS_STATE.telegram.maskedToken = botToken ? `${botToken.slice(0, 5)}…DEMO` : '74129…DEMO';
        window.GUARDRAILS_STATE.telegram.chatId = chatId || '998…42';
        window.GUARDRAILS_STATE.telegram.stats.sentNotifications += 1;
        if (statusEl) statusEl.textContent = deckLang === 'en'
          ? '✓ [DEMO] Telegram bridge simulated! Tap any phone button below to test HITL.'
          : '✓ [DEMO] Telegram-мост симулирован! Нажми кнопку в превью телефона ниже.';
      }
      updateGuardrailsBadge();
      renderGuardrailsModal();
      return;
    }
    const data = await guardrailsPost('/api/guardrails/telegram', { action, botToken, chatId });
    window.GUARDRAILS_STATE.telegram = data.telegram;
    if (statusEl) {
      statusEl.textContent = action === 'test'
        ? (deckLang === 'en' ? '✓ Test message sent to Telegram!' : '✓ Тестовое сообщение отправлено в Telegram!')
        : action === 'disconnect'
          ? (deckLang === 'en' ? 'Disconnected.' : 'Отключено.')
          : (deckLang === 'en' ? '✓ Connected & polling Telegram!' : '✓ Подключено! Опрос Telegram активен.');
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = `✕ ${err.message}`;
  }
  updateGuardrailsBadge();
  renderGuardrailsModal();
}

function triggerTelegramPreviewAction(seatId, keyStroke, label, actionId) {
  tgPreviewReplyMsg = `✅ Sent "${label}" to ${shortSeat(seatId)} • Logged in ActionAuditLog (${actionId})`;
  window.GUARDRAILS_STATE.telegram.stats.handledCallbacks = (window.GUARDRAILS_STATE.telegram.stats.handledCallbacks || 0) + 1;
  sendTerminalKey(seatId, keyStroke, 'cmdSendStatus', actionId);
  setTimeout(() => renderGuardrailsModal(), 150);
}

function renderGuardrailsModal() {
  const body = document.getElementById('guardrailsModalBody');
  if (!body) return;
  if (activeGuardrailsTab === 'auto-consent' && autoConsentUi && typeof AutoConsentView !== 'undefined') {
    const acState = autoConsentUi.getState();
    body.innerHTML = autoConsentUi.renderTabHtml();
    const badge = document.getElementById('modalGuardStatusBadge');
    if (badge) {
      const isOff = !acState?.config?.enabled && !acState?.config?.masterPaused;
      badge.hidden = isOff;
      if (!isOff) {
        const b = AutoConsentView.getAutoConsentModalBadge(acState, td);
        badge.textContent = b.text;
        badge.style.borderColor = b.borderColor;
        badge.style.color = b.color;
      }
    }
    return;
  }
  const view = GuardrailsView.renderGuardrailsModal({
    activeGuardrailsTab, deckLang, td, escapeHtml, shortSeat,
    guardrails: window.GUARDRAILS_STATE,
    liveFleetUsage: window.LIVE_FLEET_USAGE || {},
    playbooks: getPlaybooksStateSafe(),
    evaluator: { ...window.EVALUATOR_STATE, config: getEvalConfigSafe() },
    agents: AGENTS, lastScreenBySeat, getDemoTerminalCapture, parseInteractivePromptOptions,
    tgPreviewReplyMsg, playbooksStatusMessage, desktopNotificationsOn,
    notifPerm: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  });
  body.innerHTML = view.html;
  const badge = document.getElementById('modalGuardStatusBadge');
  if (badge) {
    badge.hidden = false;
    badge.textContent = view.badge.text;
    badge.style.borderColor = view.badge.borderColor;
    badge.style.color = view.badge.color;
  }
}

