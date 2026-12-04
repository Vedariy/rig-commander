// RigCommander Interactive Cyber-Console, Action Flight Guard & 80-Line Terminal Modal.
// ===== Interactive Cyber-Console Controller =====
const terminalHistory = [];
let historyIdx = -1;

function handleHistoryKey(e, inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (e.key === 'ArrowUp') {
    if (terminalHistory.length === 0) return;
    e.preventDefault();
    if (historyIdx === -1) historyIdx = terminalHistory.length - 1;
    else if (historyIdx > 0) historyIdx--;
    input.value = terminalHistory[historyIdx] || '';
  } else if (e.key === 'ArrowDown') {
    if (historyIdx === -1) return;
    e.preventDefault();
    if (historyIdx < terminalHistory.length - 1) {
      historyIdx++;
      input.value = terminalHistory[historyIdx] || '';
    } else {
      historyIdx = -1;
      input.value = '';
    }
  }
}

function applyDemoAction(seat, text, type, actionId) {
  const a = AGENTS.find(x => x.id === seat);
  const act = actionId || (text === '/compact' ? 'compact_context' : type === 'key' ? 'answer_prompt_option' : 'send_command');
  let detail = 'применено (demo)';

  const previousPct = a?.ctxPct;
  if (a) {
    if (act === 'compact_context' || text.startsWith('/compact')) {
      const prevPct = typeof a.ctxPct === 'number' ? a.ctxPct : 75;
      a.ctxPct = 18;
      a.ctxUsedTokens = a.ctxWindowSize ? Math.round(a.ctxWindowSize * 0.18) : 85500;
      a.ctxHistory = [{ t: Date.now(), pct: 18 }];
      a.compactionsCount = (a.compactionsCount || 0) + 1;
      detail = `CTX ${prevPct}% → 18%`;
    } else if (act === 'adjust_prompt_scope') {
      detail = 'область разрешения переключена';
    } else if (act === 'answer_prompt_option' || act === 'proceed_prompt' || act === 'cancel_prompt') {
      const cancelled = act === 'cancel_prompt' || /^3\b|^Escape$/i.test(text);
      a.state = cancelled ? 'idle' : 'working';
      a.needsInputCount = 0;
      a.needsInputReason = '';
      a.isAnomaly = !cancelled;
      a.activityLabel = cancelled ? '🔵 IDLE (Отменено)' : '🟢 WORKING (1)';
      a.reworkBadge = cancelled ? '⏸️ Отменено оператором' : '✅ HITL Подтверждён';
      a.reworkClass = 'chip-rework-good';
      detail = cancelled ? 'меню закрыто (Esc)' : 'выход из needs-input';
      if (!cancelled && typeof markDemoQuestStep === 'function') markDemoQuestStep('hitl');
    } else if (act === 'wake_parked_seat') {
      a.state = 'working';
      a.parkedData = null;
      a.parkedReason = '';
      a.isAnomaly = true;
      a.activityLabel = '🟢 WORKING (2)';
      detail = 'снят статус PARKED';
    } else if (act === 'interrupt_execution' || text === 'C-c') {
      a.state = 'idle';
      a.needsInputCount = 0;
      a.isAnomaly = false;
      a.activityLabel = '🔵 IDLE (Прервано)';
      detail = 'остановлено (C-c)';
    }
  }

  if (act !== 'adjust_prompt_scope') {
    DEMO_SCREEN_OVERRIDES[seat] = { actionId: act, text, previousPct, cancelled: act === 'cancel_prompt' || /^3\b|^Escape$/i.test(text) };
  }
  if (window.ONTOLOGY_SNAPSHOT && Array.isArray(window.ONTOLOGY_SNAPSHOT.actionRecords)) {
    window.ONTOLOGY_SNAPSHOT.actionRecords.unshift({
      execId: `demo-${Date.now()}`,
      actionId: act,
      targetSeatId: seat,
      payloadPreview: text.slice(0, 60),
      executedAt: new Date().toISOString(),
      postconditionStatus: 'verified',
      postconditionDetail: detail
    });
  }

  localizeDemoData(deckLang);
  rebuildDemoIntelligence();
  renderTriageStrip();
  renderReservoirs();
  renderWaitRadarAndDecisions();
  renderTopology();
  renderInspectorAndScorecards(false);
  fetchTerminalCapture(selectedAgentId, true);
  if (modalSeatId) fetchModalCapture();
  const advModal = document.getElementById('fleetAdvisorModal');
  if (advModal && advModal.classList.contains('open')) renderFleetAdvisorModal();
  return getDemoActionDetail(seat);
}

function getDemoActionDetail(seat) {
  const action = DEMO_SCREEN_OVERRIDES[seat];
  if (!action) return td('demo.actionApplied');
  if (action.actionId === 'compact_context' || action.text.startsWith('/compact')) return `CTX ${action.previousPct ?? 75}% → 18%`;
  if (['answer_prompt_option', 'proceed_prompt', 'cancel_prompt'].includes(action.actionId)) return td(action.cancelled ? 'demo.menuClosed' : 'demo.inputCleared');
  if (action.actionId === 'wake_parked_seat') return td('demo.seatAwakened');
  if (action.actionId === 'interrupt_execution' || action.text === 'C-c') return td('demo.executionStopped');
  return td('demo.actionApplied');
}

function renderDemoControlFeedback(el, seat, toast = false) {
  const detail = getDemoActionDetail(seat);
  el.textContent = toast ? `✅ [DEMO] ${shortSeat(seat)}: ${detail}` : td('demo.actionStatus', { detail });
  el.demoControlFeedback = { seat, toast, text: el.textContent };
}

function getDeckToken() {
  if (IS_OFFLINE_DEMO) return '';
  const m = document.querySelector('meta[name="deck-token"]');
  return (m && m.content) ? m.content : '';
}

async function refreshDeckTokenFromShell() {
  try {
    const res = await deckFetch('/', { cache: 'no-store' });
    if (!res.ok) return '';
    const html = await res.text();
    const match = html.match(/<meta\s+name=["']deck-token["']\s+content=["']([a-f0-9]+)["']/i);
    if (!match) return '';
    let meta = document.querySelector('meta[name="deck-token"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'deck-token');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', match[1]);
    return match[1];
  } catch {
    return '';
  }
}

// ===== Shared Control-Primitive Guard (Double-Click & Idempotency Protection) =====
let _deckActionGuard = null;
function getDeckActionGuard() {
  if (!_deckActionGuard && typeof ActionFlightGuard === 'function') {
    _deckActionGuard = new ActionFlightGuard({ defaultCooldownMs: DEFAULT_ACTION_COOLDOWN_MS || 1800 });
    _deckActionGuard.onChange(() => syncMutatingControlsDom());
  }
  return _deckActionGuard;
}

function syncMutatingControlsDom() {
  const guard = getDeckActionGuard();
  if (!guard) return;
  document.querySelectorAll('[data-mutating="1"]').forEach(el => {
    const scopeKey = el.getAttribute('data-lock-scope') || '';
    const fp = el.getAttribute('data-lock-fp') || '';
    const locked = guard.isLocked(scopeKey, fp);
    const guardBlocked = el.getAttribute('data-guard-blocked') === '1';
    el.disabled = locked || guardBlocked;
    if (locked) {
      el.setAttribute('aria-busy', 'true');
      el.setAttribute('data-ctrl-busy', '1');
    } else {
      el.removeAttribute('aria-busy');
      el.removeAttribute('data-ctrl-busy');
    }
  });
}

function scheduleControlUnlockSync(delayMs) {
  if (delayMs > 0) {
    setTimeout(() => syncMutatingControlsDom(), delayMs + 45);
  }
}

async function deckPostJson(endpoint, payload, opts = {}) {
  const guard = getDeckActionGuard();
  const useEndpointGuard = opts.skipEndpointGuard !== true && endpoint !== '/api/send';
  const epScope = typeof buildEndpointScopeKey === 'function' ? buildEndpointScopeKey(endpoint) : `endpoint:${endpoint}`;

  const execPost = async (idemKey) => {
    const doPost = async (tok) => {
      const headers = {
        'Content-Type': 'application/json',
        'X-Deck-Token': tok
      };
      if (idemKey) headers['X-Idempotency-Key'] = idemKey;
      const res = await deckFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      return { res, data };
    };
    let result = await doPost(getDeckToken());
    if (result.res.status === 403 && /deck token/i.test(String(result.data && result.data.error || ''))) {
      const freshTok = await refreshDeckTokenFromShell();
      if (freshTok) {
        result = await doPost(freshTok);
      }
    }
    return result;
  };

  if (useEndpointGuard && guard) {
    const out = await guard.runGuarded(
      { scopeKey: epScope, fingerprint: `${epScope}:${JSON.stringify(payload || {})}`, cooldownMs: 700 },
      ({ idempotencyKey }) => execPost(opts.idempotencyKey || idempotencyKey)
    );
    scheduleControlUnlockSync(700);
    if (out.skipped) {
      return { res: { ok: false, status: 409 }, data: { ok: false, deduplicated: true, error: 'Request already in progress' } };
    }
    return out.value;
  }

  return execPost(opts.idempotencyKey || '');
}

async function executeApiSend(seat, text, type, statusElId, actionId = '', controlEl = null) {
  if (!acceptScopedSeat(seat)) return;
  const guard = getDeckActionGuard();
  const scopeKey = typeof buildSeatScopeKey === 'function' ? buildSeatScopeKey(seat) : `seat:${seat}`;
  const fingerprint = typeof buildSeatSendKey === 'function' ? buildSeatSendKey(seat, type, text) : `send:${seat}:${type}:${text}`;
  const isScopeStep = actionId === 'adjust_prompt_scope';
  const cooldownMs = isScopeStep
    ? 180
    : ((type === 'key' || type === 'raw') ? (DEFAULT_DESTRUCTIVE_COOLDOWN_MS || 2200) : (DEFAULT_ACTION_COOLDOWN_MS || 1800));
  const scopeCooldownMs = isScopeStep ? 160 : 450;
  const statusEl = statusElId ? document.getElementById(statusElId) : null;

  const onBlocked = (acq) => {
    const sec = Math.max(0.5, Math.ceil((acq.remainingMs || 1000) / 100) / 10).toFixed(1);
    const msg = acq.reason === 'in_flight'
      ? td('ctrl.inFlight', { seat: shortSeat(seat) })
      : td('ctrl.cooldown', { seat: shortSeat(seat), sec });
    if (statusEl) {
      statusEl.className = 'ctrl-status';
      statusEl.textContent = msg;
    }
    if (typeof showToast === 'function') showToast(msg, false);
  };

  const runSend = async (idempotencyKey) => {
    if (controlEl) {
      controlEl.disabled = true;
      controlEl.setAttribute('aria-busy', 'true');
      controlEl.setAttribute('data-ctrl-busy', '1');
    }
    if (statusEl) {
      statusEl.className = 'ctrl-status';
      statusEl.textContent = td('ctrl.sending', { seat: shortSeat(seat), type });
    }
    try {
      const bodyPayload = { seat, text, type, actionId };
      if (IS_LIVE && type === 'key' && (actionId === 'answer_prompt_option' || actionId === 'proceed_prompt')) {
        const renderedScreen = (typeof lastScreenBySeat === 'object' && lastScreenBySeat && lastScreenBySeat[seat])
          || (seat === selectedAgentId ? liveScreenCapture : '')
          || '';
        if (renderedScreen) bodyPayload.expectedScreenTail = String(renderedScreen).slice(-4000);
      }
      const { res, data } = await deckPostJson('/api/send', bodyPayload, {
        skipEndpointGuard: true,
        idempotencyKey
      });
      if (res.status === 409 && data && data.deduplicated) {
        onBlocked({ reason: 'cooldown', remainingMs: 1500 });
        return { ok: false, deduplicated: true };
      }
      if (res.status === 409 && data && data.code === 'TOCTOU_PROMPT_DRIFT') {
        fetchTerminalCapture(seat, false);
        if (modalSeatId === seat) fetchModalCapture();
        throw new Error(deckLang === 'en'
          ? 'Prompt changed before click — screen refreshed, please verify and retry.'
          : 'Запрос изменился до клика — экран обновлён, проверьте команду и повторите.');
      }
      if (!data.ok) throw new Error(data.error || (deckLang === 'en' ? 'Send failed' : 'Ошибка отправки'));
      if (statusEl) {
        statusEl.className = 'ctrl-status ok';
        statusEl.textContent = deckLang === 'en'
          ? `✓ Sent [${type}]: ${text.slice(0, 45)}`
          : `✓ Отправлено [${type}]: ${text.slice(0, 45)}`;
        setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 3500);
      }
      const toast = document.getElementById('copyToast');
      if (toast) {
        toast.textContent = deckLang === 'en'
          ? `Sent to ${shortSeat(seat)}: ${text.slice(0, 35)}`
          : `Отправлено в ${shortSeat(seat)}: ${text.slice(0, 35)}`;
        toast.style.display = 'block';
        setTimeout(() => { toast.style.display = 'none'; }, 2200);
      }
      // Immediate updates (terminal + telemetry reconciliation)
      if (isScopeStep) {
        setTimeout(() => {
          fetchTerminalCapture(selectedAgentId, true);
          if (modalSeatId) fetchModalCapture();
        }, 150);
      }
      setTimeout(() => {
        fetchTerminalCapture(selectedAgentId, true);
        if (modalSeatId) fetchModalCapture();
        refreshTelemetryNow(true);
      }, 450);
      setTimeout(() => {
        fetchTerminalCapture(selectedAgentId, true);
        if (modalSeatId) fetchModalCapture();
        refreshTelemetryNow(true);
      }, 1400);
      return { ok: true };
    } catch (err) {
      if (!IS_LIVE) {
        applyDemoAction(seat, text, type, actionId);
        if (statusEl) {
          statusEl.className = 'ctrl-status ok';
          renderDemoControlFeedback(statusEl, seat);
          setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 3800);
        }
        const toast = document.getElementById('copyToast');
        if (toast) {
          renderDemoControlFeedback(toast, seat, true);
          toast.style.display = 'block';
          setTimeout(() => { toast.style.display = 'none'; }, 2400);
        }
        return { ok: true, demo: true };
      }
      if (statusEl) {
        statusEl.className = 'ctrl-status err';
        statusEl.textContent = deckLang === 'en' ? `✕ Error: ${err.message}` : `✕ Ошибка: ${err.message}`;
      }
      const errToast = document.getElementById('copyToast');
      if (errToast) {
        errToast.textContent = `⚠️ ${shortSeat(seat)}: ${String(err.message || (deckLang === 'en' ? 'Send failed' : 'Ошибка отправки')).slice(0, 120)}`;
        errToast.style.display = 'block';
        setTimeout(() => { errToast.style.display = 'none'; }, 4200);
      }
      return { ok: false, __skipCooldown: true };
    } finally {
      if (controlEl && (!guard || !guard.isLocked(scopeKey, fingerprint))) {
        controlEl.disabled = false;
        controlEl.removeAttribute('aria-busy');
        controlEl.removeAttribute('data-ctrl-busy');
      }
    }
  };

  if (!guard) {
    return runSend('');
  }
  const res = await guard.runGuarded(
    { scopeKey, fingerprint, cooldownMs, scopeCooldownMs, onBlocked },
    ({ idempotencyKey }) => runSend(idempotencyKey)
  );
  scheduleControlUnlockSync(scopeCooldownMs);
  scheduleControlUnlockSync(cooldownMs);
  return res;
}

let fleetSafetyPaused = false;

function syncFleetPauseUi() {
  const btn = document.getElementById('btnFleetPause');
  const lbl = document.getElementById('btnFleetPauseLabel');
  const mobLbl = document.getElementById('btnFleetPauseMobileLabel') || btn?.querySelector?.('.fleet-pause-mobile-lbl');
  const isDemo = typeof IS_OFFLINE_DEMO !== 'undefined' && IS_OFFLINE_DEMO;
  document.body?.classList?.toggle('fleet-safety-paused', fleetSafetyPaused);
  if (btn) {
    btn.classList.toggle('is-paused', fleetSafetyPaused);
    btn.classList.toggle('is-demo-sim', isDemo && !fleetSafetyPaused);
    btn.setAttribute('aria-pressed', fleetSafetyPaused ? 'true' : 'false');
    btn.title = isDemo
      ? (fleetSafetyPaused ? td('hud.demoSimPausedTip') : td('hud.demoSimTip'))
      : (fleetSafetyPaused ? td('hud.resumeFleetTip') : td('hud.pauseFleetTip'));
    const iconNode = btn.firstChild;
    if (iconNode && iconNode.nodeType === 3) {
      iconNode.nodeValue = fleetSafetyPaused ? '🔒 ' : '⏸ ';
    }
  }
  if (lbl) {
    lbl.textContent = isDemo
      ? (fleetSafetyPaused ? td('hud.demoSimPaused') : td('hud.demoSim'))
      : (fleetSafetyPaused ? td('hud.resumeFleet') : td('hud.pauseFleet'));
  }
  if (mobLbl) {
    mobLbl.textContent = isDemo
      ? (fleetSafetyPaused ? td('hud.demoSimPausedMobile') : td('hud.demoSimMobile'))
      : (fleetSafetyPaused ? td('hud.resumeFleetMobile') : td('hud.pauseFleetMobile'));
  }
  const bottomPauseBtn = document.getElementById('btnMobileBottomPause');
  const bottomPauseIcon = document.getElementById('btnMobileBottomPauseIcon');
  const bottomPauseLbl = document.getElementById('btnMobileBottomPauseLabel');
  if (bottomPauseBtn) {
    bottomPauseBtn.classList.toggle('is-paused', fleetSafetyPaused);
    bottomPauseBtn.classList.toggle('is-demo-sim', isDemo && !fleetSafetyPaused);
    bottomPauseBtn.setAttribute('aria-pressed', fleetSafetyPaused ? 'true' : 'false');
    bottomPauseBtn.title = isDemo
      ? (fleetSafetyPaused ? td('hud.demoSimPausedTip') : td('hud.demoSimTip'))
      : (fleetSafetyPaused ? td('hud.resumeFleetTip') : td('hud.pauseFleetTip'));
  }
  if (bottomPauseIcon) {
    bottomPauseIcon.textContent = fleetSafetyPaused ? '▶' : '⏸';
  }
  if (bottomPauseLbl) {
    bottomPauseLbl.textContent = isDemo
      ? (fleetSafetyPaused ? td('mobile.resumeDemo') : td('mobile.pauseDemo'))
      : (fleetSafetyPaused ? td('mobile.resumeLive') : td('mobile.pauseLive'));
  }
}

function toggleFleetPause() {
  fleetSafetyPaused = !fleetSafetyPaused;
  syncFleetPauseUi();
  if (fleetSafetyPaused && autoConsentUi && typeof autoConsentUi.getState === 'function') {
    const st = autoConsentUi.getState();
    if (st && st.config && st.config.enabled && !st.config.masterPaused && typeof autoConsentUi.handleAction === 'function') {
      void autoConsentUi.handleAction('pause-all');
    }
  }
  if (typeof showToast === 'function') {
    showToast(fleetSafetyPaused ? td('hud.pauseToastOn') : td('hud.pauseToastOff'));
  }
}

function sendTerminalKey(seat, keyStr, statusElId = 'cmdSendStatus', actionId = '', controlEl = null) {
  if (fleetSafetyPaused) {
    if (typeof showToast === 'function') showToast(td('hud.pauseToastOn'));
    return Promise.resolve({ ok: false, blockedByPause: true });
  }
  return executeApiSend(seat, keyStr, 'key', statusElId, actionId, controlEl);
}

function sendTerminalRaw(seat, rawText, statusElId = 'cmdSendStatus', actionId = '', controlEl = null) {
  if (fleetSafetyPaused) {
    if (typeof showToast === 'function') showToast(td('hud.pauseToastOn'));
    return Promise.resolve({ ok: false, blockedByPause: true });
  }
  return executeApiSend(seat, rawText, 'raw', statusElId, actionId, controlEl);
}

function submitAgentPrompt(seat, ev, inputId = 'terminalCmdInput', statusElId = 'cmdSendStatus') {
  if (ev && ev.preventDefault) ev.preventDefault();
  const input = document.getElementById(inputId);
  if (!input) return;
  const val = input.value.trim();
  if (!val) return;

  const submitBtn = (ev && ev.submitter) || (input.form && input.form.querySelector('button[type="submit"]')) || null;
  const targetAgent = AGENTS.find(a => a.id === seat);
  const hasInteractiveMenu = (targetAgent && targetAgent.state === 'urgent') ||
    (typeof detectLiveHitlPrompt === 'function'
      ? detectLiveHitlPrompt(lastScreenBySeat[seat] || '').blocked
      : parseInteractivePromptOptions(lastScreenBySeat[seat] || '').length >= 2);

  let resolvedType = 'msg';
  let resolvedPayload = val;
  if (val.startsWith('/')) {
    resolvedType = 'raw';
    resolvedPayload = val.replace(/(\/[a-zA-Z0-9_-]+)\1+/g, '$1');
  } else if (hasInteractiveMenu && /^[1-9yn]$/i.test(val)) {
    resolvedType = 'key';
    resolvedPayload = `${val} Enter`;
  }

  // Check lock BEFORE clearing the input box so a blocked double-submit never erases operator text
  const guard = getDeckActionGuard();
  const scopeKey = typeof buildSeatScopeKey === 'function' ? buildSeatScopeKey(seat) : `seat:${seat}`;
  const fp = typeof buildSeatSendKey === 'function' ? buildSeatSendKey(seat, resolvedType, resolvedPayload) : '';
  if (guard && guard.isLocked(scopeKey, fp)) {
    executeApiSend(seat, resolvedPayload, resolvedType, statusElId, '', submitBtn);
    return;
  }

  terminalHistory.push(val);
  historyIdx = -1;
  input.value = '';
  executeApiSend(seat, resolvedPayload, resolvedType, statusElId, '', submitBtn);
}

function renderModalCtrl(seatId) {
  const mount = document.getElementById('modalTerminalCtrlMount');
  if (!mount) return;
  const modalAgent = AGENTS.find(a => a.id === seatId) || { id: seatId, harness: '', shortName: shortSeat(seatId) };
  const optionsHtml = renderInteractivePromptOptionsHtml(seatId, lastScreenBySeat[seatId] || '', 'modalCmdStatus');
  mount.innerHTML = `
    <div class="terminal-ctrl-bar" style="margin-top:0; background:transparent; border:none; padding:0;">
      <div id="modalEvalRiskBar">${renderModalEvalRiskBarHtml(seatId, lastScreenBySeat[seatId] || '')}</div>
      <div id="modalPromptOptionsBar" data-cache-key="${escapeHtml(optionsHtml)}">${optionsHtml}</div>
      <div class="ctrl-quick-keys" id="modalQuickKeysBar">
        ${renderHarnessQuickKeys(modalAgent, 'modalCmdStatus')}
      </div>
      <form class="ctrl-input-form" onsubmit="submitAgentPrompt('${seatId}', event, 'modalCmdInput', 'modalCmdStatus')">
        <div class="ctrl-prompt-tag">&gt;</div>
        <input type="text" id="modalCmdInput" class="ctrl-input" placeholder="${deckLang === 'en' ? `Command, prompt, or /slash in ${seatId}...` : `Команда, промпт или /команда в ${seatId}...`}" autocomplete="off" onkeydown="handleHistoryKey(event, 'modalCmdInput')" />
        <button type="submit" class="cyber-btn active ctrl-send-btn"${getControlLockAttrs(typeof buildSeatScopeKey === 'function' ? buildSeatScopeKey(seatId) : `seat:${seatId}`)}>${deckLang === 'en' ? '🚀 SEND' : '🚀 ОТПРАВИТЬ'}</button>
      </form>
      <div id="modalCmdStatus" class="ctrl-status"></div>
    </div>
  `;
}

// ===== Stage 3: Auto-follow & 80-line terminal modal =====
function toggleAutoFollow() {
  autoFollow = !autoFollow;
  persistDeckPref({ autoFollow });
  const b = document.getElementById('btnAutoFollow');
  if (b) b.textContent = autoFollow ? td('insp.autoFollowOn') : td('insp.autoFollowOff');
  syncTmuxStream();
}

function openTerminalModal(seatId) {
  if (!acceptScopedSeat(seatId)) return;
  modalSeatId = seatId;
  const mBody = document.getElementById('terminalModalBody');
  const cachedScreen = lastScreenBySeat[seatId] || '';
  document.getElementById('terminalModalTitle').textContent = `🖥️ LIVE TMUX • ${seatId} • ${deckLang === 'en' ? '80 lines' : '80 строк'}`;
  if (mBody) {
    mBody.textContent = cachedScreen || (deckLang === 'en' ? 'Loading rig capture...' : 'Загрузка rig capture...');
  }
  renderModalCtrl(seatId);
  document.getElementById('terminalModal').classList.add('open');
  if (IS_LIVE) syncTmuxStream();
  updateTmuxStreamBadgeUi();
  if (cachedScreen) {
    applyIncomingTmuxScreen(seatId, cachedScreen);
    if (mBody) mBody.scrollTop = mBody.scrollHeight;
  }
  if (!cachedScreen || !(tmuxStreamConnected && tmuxStreamSeat === seatId)) {
    fetchModalCapture();
  }
}

function closeTerminalModal() {
  modalSeatId = null;
  const modal = document.getElementById('terminalModal');
  modal.querySelectorAll('[data-confirm-armed]').forEach(disarmAlwaysConfirmBtn);
  modal.classList.remove('open');
  syncTmuxStream();
}

function updateModalScreen(seatId, text, followThreshold = 45) {
  const body = document.getElementById('terminalModalBody');
  InspectorView.updateTerminalScreen(body, text, followThreshold, () => {
    const modalRiskBar = document.getElementById('modalEvalRiskBar');
    if (modalRiskBar) modalRiskBar.innerHTML = renderModalEvalRiskBarHtml(seatId, text);
    const modalOpts = document.getElementById('modalPromptOptionsBar');
    if (modalOpts) {
      const html = renderInteractivePromptOptionsHtml(seatId, text, 'modalCmdStatus');
      if (modalOpts.getAttribute('data-cache-key') !== html) {
        modalOpts.innerHTML = html;
        modalOpts.setAttribute('data-cache-key', html);
      }
    }
    const modalQuick = document.getElementById('modalQuickKeysBar');
    const modalAgent = AGENTS.find(a => a.id === seatId);
    if (modalQuick && modalAgent) modalQuick.innerHTML = renderHarnessQuickKeys(modalAgent, 'modalCmdStatus');
  });
}

async function fetchModalCapture() {
  if (!modalSeatId) return;
  const seat = modalSeatId;
  let screenText;
  try {
    const res = await deckFetch(`/api/capture?seat=${encodeURIComponent(seat)}&lines=80`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    screenText = data.screen || '(Пустой экран терминала)';
  } catch (e) {
    if (modalSeatId !== seat) return;
    screenText = !IS_LIVE
      ? getDemoTerminalCapture(seat)
      : `Не удалось получить экран: ${e.message}\n$ rig capture ${seat} --lines 80`;
  }
  if (modalSeatId !== seat) return;
  lastScreenBySeat[seat] = screenText;
  updateModalScreen(seat, screenText, 40);
}

