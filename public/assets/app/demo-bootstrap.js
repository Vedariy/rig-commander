// RigCommander Demo Mission Quest, URL Track Routing, Preference Restore & App Init.
// ===== FIRST-CONTACT 10-SECOND DEMO MISSION (ITEM 5) =====
let demoQuestState = { steps: { hitl: false, gantt: false, budget: false }, dismissed: false, minimized: false };
let demoQuestOpen = false;

function loadDemoQuestDismissed() {
  try { return sessionStorage.getItem('rigcommander_quest_dismissed') === '1'; } catch { return false; }
}

function saveDemoQuestDismissed(val) {
  try {
    if (val) sessionStorage.setItem('rigcommander_quest_dismissed', '1');
    else sessionStorage.removeItem('rigcommander_quest_dismissed');
  } catch {}
}

function initDemoQuest(activeTrack = '') {
  const dismissed = loadDemoQuestDismissed();
  demoQuestState = typeof createQuestState === 'function'
    ? createQuestState({ dismissed })
    : { steps: { hitl: false, gantt: false, budget: false }, dismissed, minimized: false };
  const cleanTrack = String(activeTrack || '').toLowerCase().trim();
  const explicitQuestTrack = cleanTrack === 'quest' || cleanTrack === 'mission' || cleanTrack === 'start';
  // Keep the inline mission dock collapsed by default on /demo initial load (accessible via #btnDemoQuest)
  // to preserve vertical viewport height on 1280×720; only auto-open when explicitly requested via ?track=quest.
  demoQuestOpen = explicitQuestTrack && !IS_LIVE && (
    typeof shouldAutoOpenQuest === 'function'
      ? shouldAutoOpenQuest({ isLive: IS_LIVE, track: activeTrack, dismissed })
      : true
  );
  if (demoQuestOpen) {
    demoQuestState.dismissed = false;
    saveDemoQuestDismissed(false);
  }
  syncDemoQuestVisibility();
}

function syncDemoQuestVisibility() {
  const btn = document.getElementById('btnDemoQuest');
  if (IS_LIVE) {
    demoQuestOpen = false;
    if (btn) btn.style.display = 'none';
  } else if (btn) {
    btn.style.display = 'inline-flex';
  }
  renderDemoQuest();
}

function markDemoQuestStep(stepId) {
  if (IS_LIVE) return;
  if (typeof completeQuestStep !== 'function') return;
  const res = completeQuestStep(demoQuestState, stepId);
  demoQuestState = res.state;
  renderDemoQuest();
  if (res.newlyCompleted) {
    const t = document.getElementById('copyToast');
    if (t) {
      renderDemoQuestFeedback(t, stepId, res.completed);
      t.style.display = 'block';
      setTimeout(() => { t.style.display = 'none'; }, 2600);
    }
  }
}

function runDemoQuestStep(stepId) {
  if (stepId === 'hitl') {
    if (centerViewMode === 'gantt') setCenterView('graph', true);
    selectAgent('dev-check@core-platform');
    openTerminalModal('dev-check@core-platform');
  } else if (stepId === 'gantt') {
    setCenterView('gantt');
    ganttFocusChain = 'slice:moderation-single-writer';
    applyGanttFocus();
  } else if (stepId === 'budget') {
    openFleetAdvisorModal('budget');
  }
}

function toggleDemoQuest() {
  if (IS_LIVE) return;
  demoQuestOpen = !demoQuestOpen;
  demoQuestState.dismissed = !demoQuestOpen;
  saveDemoQuestDismissed(!demoQuestOpen);
  if (demoQuestOpen && saTourOpen) closeSaTour();
  renderDemoQuest();
}

function dismissDemoQuest() {
  demoQuestOpen = false;
  demoQuestState.dismissed = true;
  saveDemoQuestDismissed(true);
  renderDemoQuest();
}

function resetDemoQuest() {
  demoQuestState = typeof resetQuestState === 'function'
    ? resetQuestState()
    : { steps: { hitl: false, gantt: false, budget: false }, dismissed: false, minimized: false };
  demoQuestOpen = true;
  saveDemoQuestDismissed(false);
  renderDemoQuest();
}

function renderDemoQuest() {
  const dock = document.getElementById('demoQuestDock');
  const countEl = document.getElementById('btnDemoQuestCount');
  const btn = document.getElementById('btnDemoQuest');
  const prog = typeof getQuestProgress === 'function'
    ? getQuestProgress(demoQuestState)
    : { completed: 0, total: 3, pct: 0, allDone: false };
  const nextStep = typeof getNextQuestStep === 'function' ? getNextQuestStep(demoQuestState) : 'hitl';

  if (countEl) {
    countEl.textContent = prog.allDone ? '3/3 ✓' : `${prog.completed}/${prog.total}`;
  }
  if (btn) {
    btn.style.borderColor = prog.allDone ? 'rgba(0,255,157,0.75)' : (demoQuestOpen ? 'rgba(0,240,255,0.85)' : 'rgba(0,240,255,0.45)');
  }
  if (!dock) return;

  if (IS_LIVE || !demoQuestOpen || saTourOpen) {
    dock.classList.remove('open');
    return;
  }

  const steps = [
    { id: 'hitl', title: td('quest.step1Title'), desc: td('quest.step1Desc'), cta: td('quest.step1Cta') },
    { id: 'gantt', title: td('quest.step2Title'), desc: td('quest.step2Desc'), cta: td('quest.step2Cta') },
    { id: 'budget', title: td('quest.step3Title'), desc: td('quest.step3Desc'), cta: td('quest.step3Cta') }
  ];

  const bodyHtml = prog.allDone
    ? `<div class="quest-complete-banner">
         <div>
           <div style="font-size:12.5px; font-weight:800; color:#6ee7b7;">${escapeHtml(td('quest.completeTitle'))}</div>
           <div style="font-size:11px; color:#94a3b8; margin-top:2px;">${escapeHtml(td('quest.completeSub'))}</div>
         </div>
         <div class="quest-complete-actions">
           <button type="button" class="quest-mini-btn active" onclick="openGuardrailsModal()">${escapeHtml(td('quest.ctaGuardrails'))}</button>
           <button type="button" class="quest-mini-btn" style="border-color:rgba(168,85,247,0.55); color:#e9d5ff;" onclick="openShareCardModal()">📸 ${escapeHtml(td('share.btn'))}</button>
           <button type="button" class="quest-mini-btn" onclick="dismissDemoQuest(); toggleSaTour()">${escapeHtml(td('quest.ctaTour'))}</button>
           <button type="button" class="quest-mini-btn" title="npx rig-commander@latest" onclick="copyCmd('npx rig-commander@latest')">${CMD_COPY_LABEL_HTML}</button>
         </div>
       </div>`
    : `<div class="quest-steps-grid">
         ${steps.map(s => {
           const done = Boolean(demoQuestState.steps && demoQuestState.steps[s.id]);
           const isNext = !done && nextStep === s.id;
           const cls = done ? 'is-done' : (isNext ? 'is-next' : '');
           const pill = done
             ? `<span class="quest-step-pill done">✓ ${escapeHtml(td('quest.doneTag'))}</span>`
             : (isNext ? `<span class="quest-step-pill next">${escapeHtml(td('quest.nextTag'))}</span>` : '');
           return `
             <button type="button" class="quest-step-card ${cls}" data-quest-step="${s.id}" onclick="runDemoQuestStep('${s.id}')">
               <div class="quest-step-head">
                 <span>${done ? '✅ ' : ''}${escapeHtml(s.title)}</span>
                 ${pill}
               </div>
               <div class="quest-step-desc">${escapeHtml(s.desc)}</div>
               <div class="quest-step-cta">${done ? '✓ ' : ''}${escapeHtml(s.cta)}</div>
             </button>`;
         }).join('')}
       </div>`;

  dock.innerHTML = `
    <div class="quest-top">
      <div class="quest-top-left">
        <span class="quest-badge">${escapeHtml(td('quest.badge'))}</span>
        <span class="quest-counter ${prog.allDone ? 'all-done' : ''}" id="questProgressCounter">${prog.completed} / ${prog.total}</span>
        <span class="quest-sub">${escapeHtml(td('quest.subtitle'))}</span>
      </div>
      <div class="quest-top-actions">
        ${prog.completed > 0 ? `<button type="button" class="quest-mini-btn" onclick="resetDemoQuest()">${escapeHtml(td('quest.reset'))}</button>` : ''}
        <button type="button" class="quest-mini-btn" onclick="dismissDemoQuest()" aria-label="${escapeHtml(td('quest.hide'))}">✕</button>
      </div>
    </div>
    <div class="quest-progress-rail"><div class="quest-progress-fill" style="width:${prog.pct}%"></div></div>
    ${bodyHtml}
  `;
  dock.classList.add('open');
}

function seedDemoOntologyState() {
  if (!IS_OFFLINE_DEMO) return;
  const now = Date.now();
  const fx = window.DemoFixtures || {};
  const seatUsage = {};
  const sessionsBySeatId = {};
  let totalInputTokens = 0;
  let totalCachedInputTokens = 0;
  let totalOutputTokens = 0;
  let totalTokens = 0;
  let totalEstUsd = 0;

  for (const a of AGENTS) {
    if (a.state === 'urgent' && !a.needsInputSince) {
      a.needsInputSince = now - 4 * 60000;
    }
    if (a.usage) {
      seatUsage[a.id] = a.usage;
      totalInputTokens += a.usage.inputTokens || 0;
      totalCachedInputTokens += a.usage.cachedInputTokens || 0;
      totalOutputTokens += a.usage.outputTokens || 0;
      totalTokens += a.usage.totalTokens || 0;
      totalEstUsd += a.usage.estUsd || 0;
    }
    sessionsBySeatId[a.id] = {
      sessionKey: `${a.id}:demo`,
      seatId: a.id,
      model: a.model,
      ctxPct: a.ctxPct,
      ctxWindowSize: a.ctxWindowSize,
      ctxUsedTokens: a.ctxUsedTokens || null,
      ctxHistory: a.ctxHistory || [],
      usage: a.usage || null
    };
  }

  const fleetUsageSummary = {
    totalInputTokens,
    totalCachedInputTokens,
    totalOutputTokens,
    totalTokens,
    cachedPct: totalInputTokens > 0 ? Math.round((totalCachedInputTokens / totalInputTokens) * 100) : 0,
    totalEstUsd: Math.round(totalEstUsd * 100) / 100
  };

  window.LIVE_SEAT_USAGE = seatUsage;
  window.LIVE_FLEET_USAGE = fleetUsageSummary;

  let demoGitRadar = null;
  if (typeof analyzeFleetGitRadar === 'function') {
    const seatStates = {};
    for (const a of AGENTS) {
      seatStates[a.id] = a.state === 'working' ? 'working' : (a.state === 'urgent' ? 'needs-input' : 'idle');
    }
    const gitWorkspaces = typeof fx.buildDemoGitWorkspaces === 'function' ? fx.buildDemoGitWorkspaces(demoPreset) : [];
    demoGitRadar = analyzeFleetGitRadar(gitWorkspaces, seatStates);
    for (const a of AGENTS) {
      a.git = (demoGitRadar.bySeatId && demoGitRadar.bySeatId[a.id]) || null;
    }
  }
  window.LIVE_GIT_RADAR = demoGitRadar;

  window.ONTOLOGY_SNAPSHOT = {
    timestamp: new Date(now).toISOString(),
    requestedRig: 'all',
    hasLiveDaemonData: false,
    gitRadar: demoGitRadar,
    rigs: demoPreset === 'universal'
      ? [{ rigId: 'payments-api', name: 'payments-api', status: 'running', nodeCount: 4, runningCount: 4 }]
      : [
          { rigId: 'core-platform', name: 'core-platform', status: 'running', nodeCount: 8, runningCount: 4 },
          { rigId: 'kernel', name: 'kernel', status: 'running', nodeCount: 3, runningCount: 2 }
        ],
    seats: [],
    seatsById: {},
    sessionsBySeatId,
    chainsById: {},
    obligations: [],
    openObligations: [],
    situations: [],
    fleetUsageSummary,
    actionRecords: typeof fx.buildDemoActionRecords === 'function' ? fx.buildDemoActionRecords(demoPreset, now) : []
  };

  window.DEMO_SHIFT_EVENTS = typeof fx.buildDemoShiftEvents === 'function' ? fx.buildDemoShiftEvents(now) : [];
  window.LIVE_SHIFT_META = {
    rev: 'sh:demo',
    totalStored: window.DEMO_SHIFT_EVENTS.length,
    criticalLast1h: 2,
    fileName: 'shift-events.jsonl'
  };
  window.DEMO_OPEN_QUEUE = typeof fx.buildDemoOpenQueue === 'function' ? fx.buildDemoOpenQueue(now) : [];
  if (typeof updatePaletteTriageBadge === 'function') updatePaletteTriageBadge();
  if (typeof updateShiftDigestBadge === 'function') updateShiftDigestBadge();
}

let deckLang = 'ru';
function td(key, vars) {
  return typeof tDeck === 'function' ? tDeck(deckLang, key, vars) : key;
}

function localizeDemoData(lang) {
  if (!IS_OFFLINE_DEMO) return;
  if (IS_LIVE) return;
  if (demoPreset === 'universal') {
    const uni = buildUniversalTmuxPresetData(lang);
    const byId = new Map(uni.agents.map(x => [x.id, x]));
    for (const a of AGENTS) {
      const fresh = byId.get(a.id);
      if (!fresh) continue;
      a.role = fresh.role;
      a.details = fresh.details;
      a.activityLabel = a.state === 'urgent' ? '🚨 ' + td('demo.needsInput') : a.state === 'working'
        ? '🟢 ' + td('demo.working') + ` (${a.assignedWorkCount || 1})` : '🔵 ' + td('demo.idle');
      if (a.reworkBadge) a.reworkBadge = DEMO_SCREEN_OVERRIDES[a.id]?.cancelled ? td('demo.cancelled') : ['answer_prompt_option', 'proceed_prompt'].includes(DEMO_SCREEN_OVERRIDES[a.id]?.actionId) ? td('demo.hitlConfirmed') : fresh.reworkBadge;
    }
    EDGES.forEach((edge, i) => {
      if (uni.edges[i]) edge.freqLabel = uni.edges[i].freqLabel;
    });
    if (IS_OFFLINE_DEMO) {
      liveScreenCapture = getDemoTerminalCapture(selectedAgentId);
      lastScreenBySeat[selectedAgentId] = liveScreenCapture;
      if (modalSeatId) updateModalScreen(modalSeatId, getDemoTerminalCapture(modalSeatId), 40);
    }
    return;
  }
  const rolesDict = (window.DemoFixtures && window.DemoFixtures.DEMO_ROLES_I18N) || { en: {}, ru: {} };
  const map = rolesDict[lang === 'en' ? 'en' : 'ru'] || {};
  for (const a of AGENTS) {
    const entry = map[a.id];
    if (!entry) continue;
    a.role = entry.role;
    a.details = entry.details;
    a.activityLabel = a.state === 'urgent' ? '🚨 ' + td('demo.needsInput') : a.state === 'working'
      ? '🟢 ' + td('demo.working') + ` (${a.assignedWorkCount || 1})` : a.state === 'waiting' ? '🟠 PARKED' : '🔵 ' + td('demo.idle');
    if (a.reworkBadge) a.reworkBadge = DEMO_SCREEN_OVERRIDES[a.id]?.cancelled ? td('demo.cancelled') : ['answer_prompt_option', 'proceed_prompt'].includes(DEMO_SCREEN_OVERRIDES[a.id]?.actionId) ? td('demo.hitlConfirmed') : a.reworkAvg ? `QA: ${a.reworkAvg} ${td('demo.rounds')}` : a.state === 'urgent' ? td('demo.qaWaiting') : td('demo.accepted');
    if (entry.parkedReason && a.parkedData && a.parkedData.parked) {
      a.parkedReason = entry.parkedReason;
      a.parkedData.reason = entry.parkedReason;
    }
  }
  EDGES.forEach(edge => { edge.freqLabel = `${edge.calls} ${td('demo.calls')} • ${shortSeat(edge.from)} → ${shortSeat(edge.to)}`; });
  LIVE_QITEMS.forEach((item, i) => { item.summary = td(`demo.queue${i}`); });
  RECENT_DECISIONS.forEach((item, i) => { item.decision = td(`demo.decision${i}`); item.reason = td(`demo.decisionReason${i}`); item.outcome = td('demo.decisionOutcome'); });
  SLICES_LANES.forEach(lane => { lane.coder = lane.coderIds.map(shortSeat).join(' / ') + ' • ' + td('demo.laneStatus', { stage: getStageNames()[lane.currentStage] }); });
  Object.values(PAIR_ENVELOPES).forEach((items, group) => items.forEach((item, i) => { item.summary = td(`demo.envelope${Math.min(4, group * 2 + i)}`); }));
  (window.DEMO_SHIFT_EVENTS || []).forEach((item, i) => { item.title = td(`demo.shiftTitle${i}`); item.detail = td(`demo.shiftDetail${i}`); });
  (window.ONTOLOGY_SNAPSHOT?.actionRecords || []).forEach(item => { if (!/^CTX /.test(item.postconditionDetail || '')) item.postconditionDetail = td('demo.actionApplied'); });
  (window.DEMO_OPEN_QUEUE || []).forEach((item, i) => { item.summary = td(`demo.openQueue${i}`); });
  if (IS_OFFLINE_DEMO) {
    liveScreenCapture = getDemoTerminalCapture(selectedAgentId);
    lastScreenBySeat[selectedAgentId] = liveScreenCapture;
    if (modalSeatId) updateModalScreen(modalSeatId, getDemoTerminalCapture(modalSeatId), 40);
  }
}

function renderDemoQuestFeedback(el, stepId, done) {
  const key = { hitl: 'quest.step1Title', gantt: 'quest.step2Title', budget: 'quest.step3Title' }[stepId];
  el.textContent = td('quest.toastStep', { done, label: key ? td(key) : stepId });
  el.demoQuestFeedback = { stepId, done, text: el.textContent };
}

function setDeckLang(lang, skipRerender = false) {
  deckLang = lang === 'en' ? 'en' : 'ru';
  resilienceUi?.render(); startupUi?.render(); updateStartupPresentation(); updateGuardrailsBadge();
  document.documentElement.lang = deckLang;
  try { localStorage.setItem('rigcommander_lang', deckLang); } catch {}

  const language = document.getElementById('deckLangToggle');
  if (language) language.textContent = deckLang.toUpperCase();
  for (const button of document.querySelectorAll('[data-header-label]')) {
    button.title = td(button.dataset.headerLabel);
    button.setAttribute('aria-label', button.title);
  }

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const k = el.getAttribute('data-i18n');
    const txt = td(k);
    if (txt && txt !== k) el.textContent = txt;
  });

  const sub = document.getElementById('lastSyncSubtitle');
  if (sub && !IS_LIVE) sub.textContent = td(IS_OFFLINE_DEMO ? 'hud.snapshotSub' : 'startup.checking');
  const cTitle = document.getElementById('centerPanelTitle');
  if (cTitle) cTitle.textContent = centerViewMode === 'gantt' ? td('center.ganttTitle') : td('center.graphTitle');
  updateGraphLayoutSwitchUi();
  updateActiveFilterLabel();

  localizeDemoData(deckLang);
  syncDemoHeader();
  syncReadOnlyModeUi(IS_READ_ONLY_MODE);
  if (typeof syncFleetPauseUi === 'function') syncFleetPauseUi();
  ['cmdSendStatus', 'modalCmdStatus', 'copyToast'].forEach(id => {
    const el = document.getElementById(id);
    const feedback = el?.demoControlFeedback;
    if (feedback && el.textContent === feedback.text) renderDemoControlFeedback(el, feedback.seat, feedback.toast);
    const quest = el?.demoQuestFeedback;
    if (quest && el.textContent === quest.text) renderDemoQuestFeedback(el, quest.stepId, quest.done);
    const copied = el?.copiedCommandFeedback;
    if (copied && el.textContent === copied.text) renderCopiedCommandFeedback(el, copied.cmd);
  });
  autoConsentUi?.renderTopButton?.();
  updateRigPicker();
  if (skipRerender) return;
  rebuildDemoIntelligence();
  updateSidebarUi();
  updateDensityUi();
  renderTriageStrip();
  renderReservoirs();
  renderWaitRadarAndDecisions();
  renderTopology();
  renderSwimlanes();
  renderInspectorAndScorecards(true);
  if (IS_LIVE && modalSeatId) updateModalScreen(modalSeatId, lastScreenBySeat[modalSeatId] || '');
  const adv = document.getElementById('fleetAdvisorModal');
  if (adv && adv.classList.contains('open')) renderFleetAdvisorModal();
  const grd = document.getElementById('guardrailsModal');
  if (grd && grd.classList.contains('open')) {
    setGuardrailsTab(activeGuardrailsTab);
  }
  autoConsentUi?.renderAll();
  const dig = document.getElementById('shiftDigestModal');
  if (dig && dig.classList.contains('open')) refreshShiftDigestModal();
  const palEl = document.getElementById('commandPalette');
  if (palEl && palEl.classList.contains('open')) {
    paletteIndexCache = buildPaletteIndexNow();
    const palInput = document.getElementById('paletteInput');
    if (palInput) palInput.placeholder = td('palette.placeholder');
    renderCommandPalette();
  }
  const shr = document.getElementById('shareCardModal');
  if (shr && shr.classList.contains('open')) renderShareCardModal();
  const qrm = document.getElementById('mobileQrModal');
  if (qrm && qrm.classList.contains('open')) renderMobileQrModal();
  const upd = document.getElementById('updateModal');
  if (upd && upd.classList.contains('open')) renderUpdateModal();
  if (typeof syncUpdateButtonUi === 'function') syncUpdateButtonUi();
  syncStaleTabPill();
  if (saTourOpen) renderSaTour();
  if (typeof renderDemoQuest === 'function') renderDemoQuest();
}

function rebuildDemoIntelligence() {
  if (!IS_OFFLINE_DEMO) return;
  if (IS_LIVE) return;
  const en = deckLang === 'en';
  const findings = [];
  for (const a of AGENTS) {
    if (a.state === 'urgent') {
      findings.push({
        id: `demo-hitl-${a.id}`,
        detectorId: 'hitl_permission_prompt',
        severity: 'p0_urgent',
        category: 'topology',
        title: en ? `${a.shortName} is awaiting HITL terminal approval` : `${a.shortName} ожидает подтверждения HITL в терминале`,
        summary: en ? '3 interactive permission_prompt options parsed from tmux. Approve in 1 click via Inspector or 80-line screen.' : 'В tmux распознаны 3 интерактивных варианта permission_prompt. Подтвердите в 1 клик через Инспектор или 80-строчный экран.',
        metrics: { roiEstimate: en ? 'Unblock QA' : 'Снятие простоя QA', affectedSeats: [a.id] },
        actionPlan: {
          kind: 'open_modal',
          seatTarget: a.id,
          label: en ? '📺 Open Terminal Screen' : '📺 Открыть экран терминала',
          commandPreview: demoPreset === 'universal' ? `tmux capture-pane -t ${a.id} -p -S -80` : `rig capture ${a.id} --lines 80`
        }
      });
    }
    if (typeof a.ctxPct === 'number' && a.ctxPct >= CONTEXT_WARN_PCT) {
      const isCrit = a.ctxPct >= CONTEXT_CRIT_PCT;
      findings.push({
        id: `demo-ctx-${a.id}`,
        detectorId: 'context_saturation',
        severity: isCrit ? 'p1_high' : 'p2_medium',
        category: 'budget',
        title: en ? `High context load on ${a.shortName}: ${a.ctxPct}% (75% threshold)` : `Нагрев контекста ${a.shortName}: ${a.ctxPct}% (порог 75%)`,
        summary: en ? `Trigger preemptive /compact (${a.ctxUsedTokens ? Math.round(a.ctxUsedTokens / 1000) + 'K' : a.ctxPct + '%'}) to keep accuracy high and cut token burn.` : `Выполните превентивный /compact (${a.ctxUsedTokens ? Math.round(a.ctxUsedTokens / 1000) + 'K' : a.ctxPct + '%'}), чтобы сохранить точность и снизить расход токенов.`,
        metrics: { roiEstimate: en ? '−60% context' : '−60% контекст', affectedSeats: [a.id] },
        actionPlan: {
          kind: 'compact_seat',
          seatTarget: a.id,
          label: en ? `⚡ Compact /compact (${a.ctxPct}%)` : `⚡ Сжать /compact (${a.ctxPct}%)`,
          commandPreview: `/compact → ${a.shortName}`
        }
      });
    }
    if (a.parkedData && a.parkedData.parked) {
      findings.push({
        id: `demo-parked-${a.id}`,
        detectorId: 'parked_seat',
        severity: 'p1_high',
        category: 'topology',
        title: en ? `${a.shortName} is PARKED with open obligations` : `${a.shortName} запаркован с открытыми обязательствами`,
        summary: a.parkedReason || (en ? 'Holding queue tasks without an active wake timer.' : 'Узел держит открытые задачи очереди без активного wake-таймера.'),
        metrics: { roiEstimate: en ? 'Unblock 2 tasks' : 'Разблокировка 2 задач', affectedSeats: [a.id] },
        actionPlan: {
          kind: 'wake_seat',
          seatTarget: a.id,
          label: en ? '⚡ Wake (Enter)' : '⚡ Разбудить (Enter)',
          commandPreview: `tmux send-keys ${a.id} Enter`
        }
      });
    }
    if (typeof a.reworkAvg === 'number' && a.reworkAvg > 2.1) {
      findings.push({
        id: `demo-rework-${a.id}`,
        detectorId: 'qa_bounce_back',
        severity: 'p2_medium',
        category: 'quality',
        title: en ? `Elevated QA bounce-back on ${a.shortName} (Avg: ${a.reworkAvg} rnd)` : `Повышенное число кругов QA на ${a.shortName} (Avg: ${a.reworkAvg} кр)`,
        summary: en ? `1st-pass QA rate is ${a.firstPassPct || '33%'}. Run boundary checks before handing off to QA.` : `1-й пас прохождения QA составляет ${a.firstPassPct || '33%'}. Проверьте граничные тесты до передачи на dev-check.`,
        metrics: { roiEstimate: en ? '−1 QA round' : '−1 круг QA', affectedSeats: [a.id] },
        actionPlan: {
          kind: 'select_seat',
          seatTarget: a.id,
          label: en ? `🔍 Inspect ${a.shortName}` : `🔍 Инспектор ${a.shortName}`,
          commandPreview: `focus ${a.id}`
        }
      });
    }
  }

  // Slice 21: Real-math QA Rework Tax finding in /demo via computeEpicSliceFinOps
  if (demoPreset !== 'universal' && typeof computeEpicSliceFinOps === 'function' && typeof getGanttItems === 'function') {
    const demoFin = computeEpicSliceFinOps({
      agents: AGENTS,
      ganttItems: getGanttItems(),
      openQueueItems: Array.isArray(window.DEMO_OPEN_QUEUE) ? window.DEMO_OPEN_QUEUE : [],
      rigFilter: currentRigFilter,
      windowKey: 'h24'
    });
    const hs = demoFin && demoFin.totals && demoFin.totals.highestTaxSlice;
    if (hs && (hs.qaTaxUsd >= 0.50 || hs.reworkLoops >= 2)) {
      findings.push({
        id: `finops-qa-tax-${hs.slice}`,
        detectorId: 'finops.qa_tax',
        severity: 'p2_medium',
        category: 'budget',
        title: en
          ? `🔥 High QA rework tax on ${hs.displayTitle || hs.slice}: ~$${hs.qaTaxUsd.toFixed(2)} (${hs.qaTaxPct}%)`
          : `🔥 Высокий QA-налог по слайсу ${hs.displayTitle || hs.slice}: ~$${hs.qaTaxUsd.toFixed(2)} (${hs.qaTaxPct}%)`,
        summary: en
          ? `Slice "${hs.displayTitle || hs.slice}" spent ~$${hs.qaTaxUsd.toFixed(2)} (${hs.qaTaxPct}% of ~$${hs.totalUsd.toFixed(2)}) across ${hs.qaRounds} QA rounds and ${hs.reworkLoops} rework loops. Open Task Gantt to trace bounce-backs.`
          : `Слайс «${hs.displayTitle || hs.slice}» сжёг ~$${hs.qaTaxUsd.toFixed(2)} (${hs.qaTaxPct}% от ~$${hs.totalUsd.toFixed(2)}) на ${hs.qaRounds} раундах QA и ${hs.reworkLoops} возвратах. Откройте Гант задач для разбора откатов.`,
        metrics: {
          roiEstimate: en ? `−$${hs.qaTaxUsd.toFixed(2)} rework` : `−$${hs.qaTaxUsd.toFixed(2)} возвраты`,
          affectedSeats: [],
          affectedSlices: [hs.slice],
          epic: hs.epic,
          qaTaxUsd: hs.qaTaxUsd,
          qaTaxPct: hs.qaTaxPct
        },
        actionPlan: {
          kind: 'open_gantt_slice',
          label: en ? '📊 Inspect on Gantt' : '📊 Разобрать на Ганте',
          params: { slice: hs.slice },
          commandPreview: ''
        }
      });
    }
  }

  const p0 = findings.filter(f => f.severity === 'p0_urgent').length;
  const p1 = findings.filter(f => f.severity === 'p1_high').length;
  const p2 = findings.filter(f => f.severity === 'p2_medium').length;
  const p3 = findings.filter(f => f.severity === 'p3_info').length;
  const p0Penalty = Math.min(55, p0 * 22);
  const p1Penalty = Math.min(30, p1 * 10);
  const p2Penalty = Math.min(15, p2 * 3);
  const p3Penalty = Math.min(5, p3 * 1);
  const totalPenalty = Math.min(85, p0Penalty + p1Penalty + p2Penalty + p3Penalty);
  const healthScore = Math.max(15, Math.min(100, 100 - totalPenalty));

  window.LIVE_INTELLIGENCE = {
    healthScore,
    scoreBreakdown: { base: 100, p0Penalty, p1Penalty, p2Penalty, p3Penalty, totalPenalty },
    counts: { total: findings.length, p0, p1, p2, p3 },
    allFindings: findings,
    topRecommendations: []
  };
}

function applyDemoTrackFromUrl() {
  let track = '';
  try {
    const params = new URLSearchParams(window.location.search);
    track = (params.get('track') || window.location.hash.replace(/^#/, '') || '').toLowerCase().trim();
  } catch {}
  if (!track) return '';

  const showTrackToast = (msg) => {
    const t = document.getElementById('copyToast');
    if (!t) return;
    t.textContent = msg;
    t.style.display = 'block';
    setTimeout(() => { t.style.display = 'none'; }, 3200);
  };

  if (track === 'gantt') {
    setCenterView('gantt', false, true);
    ganttFocusChain = 'slice:moderation-single-writer';
    applyGanttFocus();
    showTrackToast('📊 UX-трек: Диаграмма Ганта (клавиша G) • подсветка цепочки single-writer');
  } else if (track === 'hitl') {
    const hitlId = AGENTS.find(a => a.state === 'urgent')?.id || AGENTS[0]?.id || 'codex-tests';
    selectAgent(hitlId);
    openTerminalModal(hitlId);
    showTrackToast('⚡ UX-трек: Кликабельный HITL • 80-строчный TMUX экран');
  } else if (track === 'finops' || track === 'budget') {
    openFleetAdvisorModal('budget');
    showTrackToast('💰 UX-трек: FinOps-бюджет токенов и эксклюзивные пулы моделей');
  } else if (track === 'ontology' || track === 'audit') {
    const auditId = AGENTS.find(a => a.state === 'urgent')?.id || AGENTS[0]?.id || 'dev-check@core-platform';
    selectAgent(auditId);
    const auditEl = document.getElementById('inspActionAudit');
    if (auditEl) auditEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showTrackToast('🧬 UX-трек: Онтология v2.0 • Actions по причине + Журнал postcondition');
  } else if (track === 'advisor' || track === 'intelligence') {
    openFleetAdvisorModal('health');
    showTrackToast('🩺 UX-трек: Здоровье флота и План действий (переключатель Аналитики в шапке)');
  } else if (track === 'calm') {
    if (!calmMode) toggleCalmMode(true);
    showTrackToast('🧘 UX-трек: Calm HUD (ISO 11064) • в фокусе только аномалии и работа');
  } else if (track === 'guardrails' || track === 'telegram' || track === 'breaker') {
    openGuardrailsModal();
    showTrackToast(deckLang === 'en'
      ? '🛡️ UX Track: Budget Circuit-Breaker & Telegram HITL Phone Preview'
      : '🛡️ UX-трек: Предохранитель бюджета и Telegram HITL-мост');
  } else if (track === 'playbooks' || track === 'automation') {
    openGuardrailsModal('playbooks');
    setTimeout(() => runPlaybooksDryRun(), 150);
    showTrackToast(deckLang === 'en'
      ? '🤖 UX Track: Safe Playbook Automation (Dry-Run Preview + Hard Safety Vetoes)'
      : '🤖 UX-трек: Safe Playbook Automation (Dry-Run превью + Hard Safety Vetoes)');
  } else if (track === 'auto-consent' || track === 'autoconsent' || track === 'auto_consent') {
    selectAgent('dev-check@core-platform');
    autoConsentUi?.startDemoTrack();
  } else if (track === 'share' || track === 'receipt' || track === 'card') {
    openShareCardModal();
    showTrackToast(deckLang === 'en'
      ? '📸 UX Track: Daily Fleet Receipt / 1200×630 PNG Share Card'
      : '📸 UX-трек: Карточка смены — экспорт в 1200×630 PNG');
  } else if (track === 'qr' || track === 'mobile' || track === 'phone') {
    openMobileQrModal();
    showTrackToast(deckLang === 'en'
      ? '📱 Scan QR with your phone camera to open Mobile PWA'
      : '📱 Наведи камеру телефона на QR, чтобы открыть Mobile PWA');
  } else if (track === 'evaluator' || track === 'ai') {
    selectAgent('dev-coder4@core-platform');
    runAiEvaluation('seat', 'dev-coder4@core-platform', 'system2', true);
    showTrackToast(deckLang === 'en'
      ? '🧠 UX Track: 3-Tier AI Evaluator (Expert ➔ System 1 Laya ➔ System 2 Gemini 4 Hydrogen)'
      : '🧠 UX-трек: 3-уровневый AI Evaluator (Эксперт ➔ System 1 Laya ➔ System 2 Gemini 4 Hydrogen)');
  } else if (track === 'git' || track === 'worktrees' || track === 'conflicts') {
    selectAgent('dev-coder4@core-platform');
    openFleetAdvisorModal('worktrees');
    showTrackToast(deckLang === 'en'
      ? '🌿 UX Track: Git Worktree & Conflict Radar (cross-worktree overlap + read-only Diff)'
      : '🌿 UX-трек: Радар Git Worktree и конфликтов (пересечения файлов + read-only Diff)');
  } else if (track === 'digest' || track === 'catchup' || track === 'shift') {
    openShiftDigestModal(8);
    showTrackToast(deckLang === 'en'
      ? '🌅 UX Track: Shift Catch-Up / Overnight Digest & Persistent JSONL History'
      : '🌅 UX-трек: Сводка смены (Catch-Up Digest) и персистентная JSONL-история');
  } else if (track === 'palette' || track === 'cmdk') {
    openCommandPalette('');
    showTrackToast(deckLang === 'en'
      ? '⌘K UX Track: Command Palette (> actions, @ seats, # queue, / views)'
      : '⌘K UX-трек: Палитра команд (> действия, @ сиденья, # очередь, / виды)');
  } else if (track === 'triage' || track === 'queue') {
    openCommandPalette('#');
    showTrackToast(deckLang === 'en'
      ? '🧹 UX Track: Safe Queue Triage (stalled handoffs, one guarded nudge per seat)'
      : '🧹 UX-трек: Безопасный триаж очереди (зависшие передачи, один защищённый nudge на сиденье)');
  } else if (track === 'update') {
    openUpdateModal();
  } else if (track === 'tour') {
    if (!saTourOpen) toggleSaTour();
  } else if (track === 'quest' || track === 'mission' || track === 'start') {
    showTrackToast(deckLang === 'en'
      ? '🎯 10-Second Mission: 3 clicks to experience full fleet control'
      : '🎯 Мини-квест за 10 сек: 3 шага, чтобы прочувствовать контроль флота');
  }
  return track;
}

function restoreDeckPreferences() {
  if (typeof loadDeckPrefs !== 'function') return;
  const prefs = loadDeckPrefs(localStorage);
  if (IS_OFFLINE_DEMO) {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(PREFS_STORAGE_KEY) || '{}') || {}; } catch {}
    if (typeof stored.swimlanesCollapsed !== 'boolean') prefs.swimlanesCollapsed = true;
    if (typeof stored.hideIdleNodes !== 'boolean') prefs.hideIdleNodes = true;
    if (!AGENTS.some(a => a.id === prefs.selectedAgentId)) prefs.selectedAgentId = 'dev-check@core-platform';
  }
  savedRigSelection = IS_OFFLINE_DEMO ? 'all' : prefs.rigFilter;
  rigSelection = savedRigSelection;
  currentRigFilter = buildRigScope(rigSelection === 'all' ? 'all' : [].concat(rigSelection), []);
  calmMode = prefs.calmMode;
  hideIdleNodes = prefs.hideIdleNodes;
  currentRadarFilter = prefs.radarFilter;
  centerViewMode = prefs.centerView;
  graphLayoutMode = prefs.graphLayout || 'dynamic';
  ganttWindowH = prefs.ganttWindowH;
  ganttMode = prefs.ganttMode || 'timeline';
  ganttGroupBy = prefs.ganttGroupBy || 'agent';
  ganttHideNoise = typeof prefs.ganttHideNoise === 'boolean' ? prefs.ganttHideNoise : true;
  autoFollow = prefs.autoFollow;
  audioRadarOn = prefs.audioRadarOn;
  desktopNotificationsOn = Boolean(prefs.desktopNotifications) && (typeof Notification !== 'undefined' && Notification.permission === 'granted');
  activeInspectorTab = prefs.inspectorTab;
  inspectorRefOpen = prefs.inspectorRefOpen;
  budgetWindow = prefs.budgetWindow || 'h24';
  billingPlans = prefs.billingPlans || (typeof sanitizeBillingPlans === 'function' ? sanitizeBillingPlans({}) : null);
  if (prefs.selectedAgentId) {
    selectedAgentId = prefs.selectedAgentId;
  }

  document.body.classList.toggle('calm-mode', calmMode);
  document.getElementById('btnCalmMode')?.setAttribute('aria-pressed', String(calmMode));
  document.getElementById('btnHideIdle')?.setAttribute('aria-pressed', String(hideIdleNodes));
  document.getElementById('btnAudioRadar')?.setAttribute('aria-pressed', String(audioRadarOn));
  if (audioRadarOn) {
    const unlockOnce = () => {
      ensureAudioCtxUnlocked();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
  }
  document.querySelectorAll('#radarFilterBar .radar-tab').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-radar-tab') === currentRadarFilter);
  });
  const layout = document.getElementById('mainLayout');
  if (layout) {
    layout.classList.toggle('left-collapsed', prefs.sidebarLeftCollapsed);
    layout.classList.toggle('right-collapsed', prefs.sidebarRightCollapsed);
  }
  applySwimlanesCollapsedUi(prefs.swimlanesCollapsed);
  swimlanesGroupByEpic = Boolean(prefs.swimlanesGroupByEpic);
  syncSwimlanesEpicBtnUi();
  document.body.classList.toggle('density-detailed', prefs.density === 'detailed');
  updateGraphLayoutSwitchUi();
  syncGanttControlsUi();
}

// Initial render + start live polling loop (invoked after /assets/domain/index.js loads)
window.__initRigCommander = function initRigCommander() {
  const initialLang = typeof resolveDeckLang === 'function'
    ? resolveDeckLang(window.location.search, localStorage.getItem('rigcommander_lang') || '', navigator.language || '')
    : 'en';
  setDeckLang(initialLang, true);
  restoreDeckPreferences();
  initCompactTriageTools();
  renderRigPicker = createRigPicker(document.getElementById('rigFilterSelect'), onRigFilterChange);
  updateRigPicker();
  if (!IS_OFFLINE_DEMO) {
    let storage = null; try { storage = sessionStorage; } catch {}
    startupUi = StartupView.createStartupController({
      root: document.getElementById('startupRoot'),
      trigger: document.getElementById('liveConnectionBadge'),
      td, origin: location.origin, storage,
      autoCollapseDelayMs: 4000,
      hoverExpandDelayMs: 5000,
      retry: async () => { telemetryConsecutiveFailures = 0; telemetrySseFailures = 0; await Promise.all([refreshTelemetryNow(true), resilienceUi?.refresh()]); restartTelemetryPolling(); },
      recovery: () => resilienceUi?.openProbe()
    });
    updateStartupPresentation();
  }
  const initialPreset = (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const p = (params.get('preset') || '').toLowerCase().trim();
      const tr = (params.get('track') || window.location.hash.replace(/^#/, '') || '').toLowerCase().trim();
      if (p === 'openrig' || tr === 'openrig' || ['auto-consent', 'autoconsent', 'auto_consent', 'gantt', 'git', 'worktrees', 'conflicts', 'triage', 'queue'].includes(tr)) {
        return 'openrig';
      }
      if (p === 'universal' || p === 'tmux') return 'universal';
      return 'openrig';
    } catch { return 'openrig'; }
  })();
  if (IS_OFFLINE_DEMO && initialPreset === 'universal') {
    setDemoPreset('universal', true);
  } else {
    if (IS_OFFLINE_DEMO) {
      demoPreset = 'openrig';
      const layoutEl = document.getElementById('mainLayout');
      if (layoutEl && localStorage.getItem('openrig_sidebar_left') === null) {
        layoutEl.classList.add('left-collapsed');
      }
      liveScreenCapture = getDemoTerminalCapture(selectedAgentId);
      lastScreenBySeat[selectedAgentId] = liveScreenCapture;
    }
    seedDemoOntologyState();
    localizeDemoData(deckLang);
    rebuildDemoIntelligence();
  }
  if (IS_OFFLINE_DEMO) applyRigCatalog(window.ONTOLOGY_SNAPSHOT.rigs, window.ONTOLOGY_SNAPSHOT.seats);
  updateSidebarUi();
  updateDensityUi();
  syncDemoHeader();
  renderTriageStrip();
  renderReservoirs();
  renderWaitRadarAndDecisions();
  renderTopology();
  renderSwimlanes();
  initAutoConsentUi();
  renderInspectorAndScorecards();
  updateAlertsAndTitle();
  initResilienceUi();
  refreshTelemetryNow();
  let telemetryPollTimer = null;
  let lastVisibleRefreshAt = Date.now();
  const scheduleNextTelemetryPoll = () => {
    if (IS_OFFLINE_DEMO || !startupPageActive || document.visibilityState === 'hidden' || telemetryConsecutiveFailures >= 3) return;
    if (telemetryPollTimer) clearTimeout(telemetryPollTimer);
    const hidden = document.visibilityState === 'hidden';
    const delayMs = telemetrySseConnected
      ? (hidden ? 32000 : 20000)
      : Math.min(16000, 4000 * 2 ** telemetryConsecutiveFailures);
    telemetryPollTimer = setTimeout(async () => {
      await refreshTelemetryNow();
      scheduleNextTelemetryPoll();
    }, delayMs);
  };
  restartTelemetryPolling = scheduleNextTelemetryPoll;
  scheduleNextTelemetryPoll();
  window.addEventListener('pagehide', () => { startupPageActive = false; clearTimeout(telemetryPollTimer); cancelStartupRequests('closed'); disconnectTelemetryStream(); disconnectTmuxStream(); });
  window.addEventListener('pageshow', event => { if (event.persisted) { startupPageActive = true; telemetryConsecutiveFailures = 0; refreshTelemetryNow(true); scheduleNextTelemetryPoll(); } });
  document.addEventListener('visibilitychange', () => {
    syncTmuxStream();
    if (document.visibilityState === 'visible') {
      telemetryConsecutiveFailures = 0; telemetrySseFailures = 0;
      resilienceUi?.refresh();
      const now = Date.now();
      if (now - lastVisibleRefreshAt >= 1500) {
        lastVisibleRefreshAt = now;
        refreshTelemetryNow();
      }
      scheduleNextTelemetryPoll();
    } else {
      clearTimeout(telemetryPollTimer); cancelStartupRequests('hidden'); disconnectTelemetryStream(); disconnectTmuxStream();
    }
  });
  setCenterView(centerViewMode, true);
  const activeTrack = applyDemoTrackFromUrl();
  initDemoQuest(activeTrack);
  initPwaSupport();
  setMobileTab(IS_OFFLINE_DEMO && window.innerWidth <= 768 ? 'tmux' : 'map', true);
  window.addEventListener('resize', () => { if (centerViewMode === 'gantt') renderGantt(); });
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'g' || e.key === 'G' || e.key === 'п' || e.key === 'П') {
      setCenterView(centerViewMode === 'gantt' ? 'graph' : 'gantt');
    } else if (e.key === '?') {
      toggleKeyboardHelpPopover();
    }
  });
  window.addEventListener('resize', () => { renderTopology(); positionEdgeXrayDrawer(); });
  if (typeof ResizeObserver === 'function') {
    const canvasWrapEl = document.querySelector('#panelCenter .canvas-wrap');
    if (canvasWrapEl) {
      canvasWrapEl.addEventListener('scroll', () => positionEdgeXrayDrawer(), { passive: true });
      canvasWrapEl.addEventListener('click', (e) => {
        if (selectedEdgeIdx === null) return;
        if (e.target && e.target.closest && (e.target.closest('#edgeXrayDrawer') || e.target.closest('.edge-group') || e.target.closest('.agent-node'))) {
          return;
        }
        closeEdgeXray();
      });
      let roRaf = null;
      topologyResizeObserver = new ResizeObserver(() => {
        if (centerViewMode === 'gantt') return;
        if (roRaf) cancelAnimationFrame(roRaf);
        roRaf = requestAnimationFrame(() => {
          roRaf = null;
          renderTopology();
          positionEdgeXrayDrawer();
        });
      });
      topologyResizeObserver.observe(canvasWrapEl);
    }
  }
};

