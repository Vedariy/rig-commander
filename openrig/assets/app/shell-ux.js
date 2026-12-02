// RigCommander Audio Radar, Dynamic Sidebars, Density/Fullscreen Hotkeys & Guided Tour.
// ===== Stage 5: Audio radar & tab title =====
function ensureAudioCtxUnlocked() {
  if (!audioRadarOn) return;
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

function toggleAudioRadar() {
  audioRadarOn = !audioRadarOn;
  persistDeckPref({ audioRadarOn });
  if (audioRadarOn) ensureAudioCtxUnlocked();
  document.getElementById('btnAudioRadar')?.setAttribute('aria-pressed', String(audioRadarOn));
  if (audioRadarOn) playBeep([660, 990]);
}

function playBeep(freqs, opts = {}) {
  if (!audioRadarOn || !audioCtx) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const wave = opts.wave || 'sine';
  const step = opts.step || 0.18;
  const dur = opts.dur || 0.20;
  const peakGain = opts.gain || 0.14;
  let t = audioCtx.currentTime + (opts.delay || 0);
  for (const f of freqs) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = wave;
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peakGain, t + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    t += step;
  }
}

function playAgentInputAlert(agentId, delaySec = 0) {
  const profile = getAgentAudioProfile(agentId);
  playBeep(profile.freqs, { ...profile, delay: delaySec });
}

function updateAlertsAndTitle() {
  const attn = AGENTS.filter(a => a.state === 'urgent');
  const shells = AGENTS.filter(a => Boolean(a.shellExited));
  const gitConflicts = (window.LIVE_GIT_RADAR && Array.isArray(window.LIVE_GIT_RADAR.conflicts)) ? window.LIVE_GIT_RADAR.conflicts : [];
  const livePaneAgents = AGENTS.filter(a => a.hasLivePane !== false && !/\(JSONL\)$/i.test(String(a.role || '')));
  const hot = livePaneAgents.filter(a => typeof a.ctxPct === 'number' && a.ctxPct >= 75);
  const warm = livePaneAgents.filter(a => typeof a.ctxPct === 'number' && a.ctxPct >= 70);
  const working = AGENTS.filter(a => a.state === 'working');

  // New alerts only → individual sound per waiting agent + opt-in Critical SA Desktop Notification
  const keys = new Set([
    ...attn.map(a => 'attn:' + a.id),
    ...shells.map(a => 'shell:' + a.id),
    ...gitConflicts.map(c => 'git:' + (c.file || 'conflict')),
    ...hot.map(a => 'hot:' + a.id)
  ]);
  const fresh = [...keys].filter(k => !prevAlertKeys.has(k));
  const freshAttn = fresh.filter(k => k.startsWith('attn:'));
  const freshShell = fresh.filter(k => k.startsWith('shell:'));
  const freshGit = fresh.filter(k => k.startsWith('git:'));
  if (freshAttn.length > 0) {
    freshAttn.slice(0, 3).forEach((k, idx) => {
      const seatId = k.slice('attn:'.length);
      playAgentInputAlert(seatId, idx * 0.6);
      if (idx === 0) {
        dispatchCriticalSaDesktopNotification(
          deckLang === 'en' ? `🚨 HITL Needed: ${shortSeat(seatId)}` : `🚨 Ждёт человека: ${shortSeat(seatId)}`,
          deckLang === 'en' ? 'Click to focus seat and approve in 1 click.' : 'Нажмите, чтобы перейти к узлу и ответить в 1 клик.',
          seatId
        );
      }
    });
  } else if (freshShell.length > 0) {
    const seatId = freshShell[0].slice('shell:'.length);
    playBeep([440, 330]);
    dispatchCriticalSaDesktopNotification(
      deckLang === 'en' ? `⚠️ Shell Exited: ${shortSeat(seatId)}` : `⚠️ Выход в shell: ${shortSeat(seatId)}`,
      deckLang === 'en' ? 'Agent dropped to bare shell — requires rig seat launch --fresh --stop.' : 'Агент вышел в голый shell — нужен rig seat launch --fresh --stop.',
      seatId
    );
  } else if (freshGit.length > 0) {
    playBeep([580, 440]);
    dispatchCriticalSaDesktopNotification(
      deckLang === 'en' ? `🌿 Git Worktree Conflict (${gitConflicts.length})` : `🌿 Конфликт Git Worktree (${gitConflicts.length})`,
      freshGit[0].slice('git:'.length),
      ''
    );
  } else if (fresh.length > 0) {
    playBeep([520, 780]);
  }
  prevAlertKeys = keys;

  const criticalCount = attn.length + shells.length + gitConflicts.length;
  if (criticalCount > 0) {
    updateDynamicFaviconBadge('critical', criticalCount);
  } else if (hot.length > 0) {
    updateDynamicFaviconBadge('warn', hot.length);
  } else {
    updateDynamicFaviconBadge('ok', 0);
  }

  if (attn.length) document.title = `🚨 [${attn.length} ATTN] RigCommander Deck`;
  else if (shells.length) document.title = `⚠️ [${shells.length} SHELL] RigCommander Deck`;
  else if (gitConflicts.length) document.title = `🌿 [${gitConflicts.length} GIT CONFLICT] RigCommander Deck`;
  else if (hot.length) document.title = `🔥 [COMPACT ${shortSeat(hot[0].id)} ${hot[0].ctxPct}%] RigCommander Deck`;
  else if (warm.length) document.title = `⚠️ [ROTATE ${shortSeat(warm[0].id)} ${warm[0].ctxPct}%] RigCommander Deck`;
  else if (working.length) document.title = `⚡ [${working.length} WORK] RigCommander Deck`;
  else document.title = '🟢 [IDLE] RigCommander Deck';
}

// ===== Dynamic Sidebars, Fullscreen, Density Mode & Hotkeys (User Requests 0, 1, 2) =====
function toggleSidebar(side) {
  const layout = document.getElementById('mainLayout');
  if (!layout) return;
  if (side === 'left') {
    layout.classList.toggle('left-collapsed');
    persistDeckPref({ sidebarLeftCollapsed: layout.classList.contains('left-collapsed') });
  } else if (side === 'right') {
    layout.classList.toggle('right-collapsed');
    persistDeckPref({ sidebarRightCollapsed: layout.classList.contains('right-collapsed') });
  }
  updateSidebarUi();
  window.requestAnimationFrame(() => renderTopology());
}

function toggleBothSidebars() {
  const layout = document.getElementById('mainLayout');
  if (!layout) return;
  const bothNow = layout.classList.contains('left-collapsed') && layout.classList.contains('right-collapsed');
  if (bothNow) {
    layout.classList.remove('left-collapsed', 'right-collapsed');
    persistDeckPref({ sidebarLeftCollapsed: false, sidebarRightCollapsed: false });
  } else {
    layout.classList.add('left-collapsed', 'right-collapsed');
    persistDeckPref({ sidebarLeftCollapsed: true, sidebarRightCollapsed: true });
  }
  updateSidebarUi();
  window.requestAnimationFrame(() => renderTopology());
}

function updateSidebarUi() {
  const layout = document.getElementById('mainLayout');
  if (!layout) return;
  const leftCol = layout.classList.contains('left-collapsed');
  const rightCol = layout.classList.contains('right-collapsed');
  const bothCol = leftCol && rightCol;

  const btnLeft = document.getElementById('btnToggleLeft');
  if (btnLeft) {
    btnLeft.classList.toggle('active', !leftCol);
    btnLeft.innerHTML = `<span class="dock-glyph">${leftCol ? '◻' : '◧'}</span> ${td('hud.radar')}`;
  }
  const btnRight = document.getElementById('btnToggleRight');
  if (btnRight) {
    btnRight.classList.toggle('active', !rightCol);
    btnRight.innerHTML = `${td('hud.inspector')} <span class="dock-glyph">${rightCol ? '◻' : '◨'}</span>`;
  }
  const btnMax = document.getElementById('btnMaximizeCanvas');
  if (btnMax) {
    btnMax.classList.toggle('zen-active', bothCol);
    btnMax.innerHTML = `<span class="dock-glyph">${bothCol ? '🗗' : '⛶'}</span> ${bothCol ? td('hud.allPanels') : td('hud.graphOnly')}`;
  }
}

function initSidebarState() {
  const layout = document.getElementById('mainLayout');
  if (!layout) return;
  const savedLeft = localStorage.getItem('openrig_sidebar_left');
  const savedRight = localStorage.getItem('openrig_sidebar_right');
  if (savedLeft === '1' || (savedLeft === null && IS_OFFLINE_DEMO && demoPreset !== 'universal')) {
    layout.classList.add('left-collapsed');
  }
  if (savedRight === '1') layout.classList.add('right-collapsed');
  updateSidebarUi();
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(err => {
      console.warn('Fullscreen request failed:', err);
    });
  } else {
    if (document.exitFullscreen) {
      document.exitFullscreen().catch(err => {
        console.warn('Exit fullscreen failed:', err);
      });
    }
  }
}

document.addEventListener('fullscreenchange', () => {
  const isFs = Boolean(document.fullscreenElement);
  document.body.classList.toggle('is-fullscreen', isFs);
  document.getElementById('btnFullscreen')?.setAttribute('aria-pressed', String(isFs));
  window.requestAnimationFrame(() => renderTopology());
});

function toggleDensityMode() {
  const isDetailed = document.body.classList.toggle('density-detailed');
  persistDeckPref({ density: isDetailed ? 'detailed' : 'fit' });
  updateDensityUi();
  window.requestAnimationFrame(() => renderTopology());
}

function updateDensityUi() {
  const isDetailed = document.body.classList.contains('density-detailed');
  document.getElementById('btnDensityMode')?.setAttribute('aria-pressed', String(!isDetailed));
}

function initDensityMode() {
  const saved = localStorage.getItem('openrig_density_mode');
  if (saved === 'detailed') {
    document.body.classList.add('density-detailed');
  } else {
    document.body.classList.remove('density-detailed');
  }
  updateDensityUi();
}

window.addEventListener('keydown', e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable)) return;
  if (e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowLeft') {
    e.preventDefault();
    goBackInspectorSeat();
    return;
  }
  if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
    const anyModalOpen = Boolean(document.querySelector('.modal-overlay.open, .palette-overlay.open'));
    const isUniversal = Boolean(document.body?.classList?.contains('demo-preset-universal'));
    if (!anyModalOpen && !isUniversal) {
      setInspectorLens(e.key === '1' ? 'agent' : e.key === '2' ? 'queue' : 'qa');
      return;
    }
  }
  if (e.key === '[' || e.key === '{') {
    e.preventDefault();
    toggleSidebar('left');
  } else if (e.key === ']' || e.key === '}') {
    e.preventDefault();
    toggleSidebar('right');
  } else if (e.key === '\\' || e.key === '|') {
    e.preventDefault();
    toggleBothSidebars();
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    toggleFullscreen();
  } else if (e.key === 'd' || e.key === 'D') {
    e.preventDefault();
    toggleDensityMode();
  } else if (e.shiftKey && e.code === 'Space') {
    e.preventDefault();
    toggleFleetPause();
  } else if (e.key === '?') {
    e.preventDefault();
    toggleSaTour();
  }
});

// ===== SA-DSS & Cognitive Load Interactive Tour =====
function getSaTourSteps() {
  const en = deckLang === 'en';
  return [
    {
      badge: 'SA LEVEL 1 • CALM HUD (ISO 11064)',
      title: en ? 'Exception-Based Signaling: normal stays silent, only anomalies light up' : 'Сигнализация по исключениям: норма молчит, горят только аномалии',
      desc: en ? 'Sleeping and nominal nodes (Zzz) never flash. Only real blockers break through: NEEDS INPUT, PARKED seats, and ≥ 75% context heat.' : 'Спящие и штатные узлы (Zzz) не мигают и не отнимают внимание. Пульсируют и пробивают тишину только реальные проблемы: NEEDS INPUT, PARKED и перегрев контекста ≥ 75%.',
      meta: en ? 'Effect: 70%+ less visual noise • CALM FOCUS dims healthy nodes in 1 click.' : 'Эффект: снижение зрительного шума на 70%+ • режим CALM FOCUS приглушает здоровые узлы одним кликом.',
      selector: '#panelCenter',
      actionLabel: en ? '🧘 Toggle CALM FOCUS' : '🧘 Переключить CALM FOCUS',
      action: () => toggleCalmMode()
    },
    {
      badge: 'SA LEVEL 2 • TOPOLOGICAL RADAR',
      title: en ? 'Wait Radar ("Who → Whom → Why") & Call Highways' : 'Радар «Кто → Кого → Зачем ждёт» и Sankey-магистрали',
      desc: en ? 'Instead of hopping across 10 terminals, see every blocker chain on the left and live call volume in the center.' : 'Вместо прыжков по 10 терминалам оператор за 1 взгляд видит цепочку блокировок слева и толщину потока задач в центре. Клик по магистрали открывает историю конвертов.',
      meta: en ? 'Effect: full fleet comprehension in 2–3 seconds without grepping logs.' : 'Эффект: понимание состояния всего флота за 2–3 секунды без чтения логов.',
      selector: '#panelLeft',
      actionLabel: en ? '◧ Toggle Wait Radar' : '◧ Показать / скрыть Радар',
      action: () => toggleSidebar('left')
    },
    {
      badge: 'SA LEVEL 3 • PROJECTION & ADVISOR',
      title: en ? 'Context Burn-Rate Projection & Fleet Advisor' : 'Прогноз выгорания контекста (Burn-Rate) и Советник флота',
      desc: en ? 'Top triage predicts time to 75% CTX and surfaces bottlenecks (QA bounce-backs, model cost mismatch, parked seats) with 1-click actions.' : 'Верхняя полоса прогнозирует время до порога 75% CTX и подсвечивает системные узкие места (зависшие задачи, перекос моделей, частые возвраты QA) с готовыми действиями в 1 клик.',
      meta: en ? 'Effect: preemptive /compact before an agent degrades or burns quota.' : 'Эффект: превентивный /compact и перебалансировка до того, как агент упадёт или сожжёт квоту.',
      selector: '#triageStrip',
      actionLabel: en ? '💡 Open Fleet Advisor' : '💡 Открыть Советник флота',
      action: () => { if (typeof openFleetAdvisorModal === 'function') openFleetAdvisorModal(); }
    },
    {
      badge: 'COGNITIVE ERGONOMICS • PROGRESSIVE DISCLOSURE',
      title: en ? '3 Depth Levels (L1 → L2 → L3) & FIT Density' : '3 уровня глубины (L1 → L2 → L3) и компактная плотность FIT',
      desc: en ? 'Map (L1) shows status & context; Inspector (L2) shows task & signals; bottom block (L3) streams live tmux with clickable HITL options.' : 'Карта (L1) показывает только статус и контекст; инспектор справа (L2) — паспорт и правила роли; нижний блок (L3) — живой захват tmux и отправку команд прямо из браузера.',
      meta: en ? 'Hotkeys: [ Radar • ] Inspector • \\ Zen Graph • D Fit/Detailed • G Gantt • F Fullscreen.' : 'Горячие клавиши: [ Радар • ] Инспектор • \\ Только граф • D Плотность • G Гант • F Fullscreen.',
      selector: '#panelRight',
      actionLabel: en ? '📐 Toggle FIT / Detailed' : '📐 Переключить FIT / Детально',
      action: () => toggleDensityMode()
    },
    {
      badge: en ? 'PIPELINE FLOW • 6 DELIVERY STAGES' : 'PIPELINE FLOW • 6 СТАНЦИЙ ПОСТАВКИ',
      title: en ? 'Slice Swimlanes & QA Bounce-Back Detection' : 'Дорожки слайсов и детекция возвратов QA (Bounce-Back)',
      desc: en ? 'Track every slice across 6 delivery stations and immediately spot rework loops.' : 'Каждая задача видна на 6 фиксированных этапах (Spec/Dev → Код → QA Границы → Сверка → Приёмка → Push). Сразу видно, какой слайс зациклился на доработках.',
      meta: en ? 'Effect: zero dropped tasks across 4–10+ parallel coding agents.' : 'Эффект: ноль потерянных задач при параллельной работе 4–10+ кодеров.',
      selector: '.swimlanes-section',
      actionLabel: en ? '🕸️ Reset Flow Filters' : '🕸️ Сбросить фильтры потоков',
      action: () => setSliceFilter('all')
    },
    {
      badge: 'ONTOLOGY v2.0 • GANTT & ACTION AUDIT',
      title: en ? 'Task Gantt (key G) & Postcondition Action Audit' : 'Диаграмма Ганта (клавиша G) и журнал действий с проверкой postcondition',
      desc: en ? 'Flip the center pane to Gantt to distinguish queue wait from work. Every write-back action logs into ActionAuditLog with automatic postcondition verification.' : 'Переключите центр в режим Ганта, чтобы увидеть реальное время ожидания vs работы по цепочкам. Каждое write-back действие (HITL, /compact, wake) фиксируется в ActionAuditLog и автоматически проверяет эффект.',
      meta: en ? 'Effect: evidence-based fleet control — queue delays and verified action outcomes side by side.' : 'Эффект: доказательный контроль флота — видны и простои в очереди, и подтверждённый результат каждой команды.',
      selector: '#panelCenter',
      actionLabel: en ? '📊 Toggle Graph ⇄ Gantt' : '📊 Переключить Граф ⇄ Гант',
      action: () => setCenterView(centerViewMode === 'gantt' ? 'graph' : 'gantt')
    }
  ];
}

let saTourOpen = false;
let saTourIdx = 0;

function clearSaSpotlight() {
  document.querySelectorAll('.sa-spotlight').forEach(el => el.classList.remove('sa-spotlight'));
}

function renderSaTour() {
  const card = document.getElementById('saTourCard');
  const btn = document.getElementById('btnSaTour');
  clearSaSpotlight();
  if (!saTourOpen) {
    if (card) card.classList.remove('open');
    if (btn) btn.classList.remove('sa-active');
    return;
  }
  if (btn) btn.classList.add('sa-active');
  const steps = getSaTourSteps();
  const step = steps[saTourIdx] || steps[0];
  const targetEl = step.selector ? document.querySelector(step.selector) : null;
  if (targetEl) {
    targetEl.classList.add('sa-spotlight');
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  if (!card) return;
  card.innerHTML = `
    <div class="sa-tour-top">
      <span class="sa-tour-badge">${step.badge}</span>
      <span style="font-family:var(--font-mono); font-size:11px; color:#94a3b8;">${td('tour.step', { cur: saTourIdx + 1, total: steps.length })}</span>
    </div>
    <div class="sa-tour-title">${step.title}</div>
    <div class="sa-tour-desc">${step.desc}</div>
    <div class="sa-tour-meta">${step.meta}</div>
    <div class="sa-tour-actions">
      <button class="cyber-btn" onclick="runSaTourAction()" style="border-color:rgba(0,255,157,0.55); color:#6ee7b7;">${step.actionLabel}</button>
      <div style="display:flex; gap:6px; align-items:center;">
        <button class="cyber-btn" onclick="moveSaTour(-1)">${td('tour.prev')}</button>
        <button class="cyber-btn" onclick="moveSaTour(1)" style="border-color:#00f0ff; color:#67e8f9;">${td('tour.next')}</button>
        <button class="cyber-btn" onclick="closeSaTour()">✕</button>
      </div>
    </div>
  `;
  card.classList.add('open');
}

function toggleSaTour() {
  saTourOpen = !saTourOpen;
  if (saTourOpen) saTourIdx = 0;
  renderSaTour();
  if (typeof renderDemoQuest === 'function') renderDemoQuest();
}

function closeSaTour() {
  if (!saTourOpen) return;
  saTourOpen = false;
  renderSaTour();
  if (typeof renderDemoQuest === 'function') renderDemoQuest();
}

function moveSaTour(delta) {
  const len = getSaTourSteps().length;
  saTourIdx = (saTourIdx + delta + len) % len;
  renderSaTour();
}

function runSaTourAction() {
  const step = getSaTourSteps()[saTourIdx];
  if (step && typeof step.action === 'function') step.action();
}

