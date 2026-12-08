import { tDeck } from '../domain/i18n.js';
import { seatInRigScope } from '../domain/rig-scope.js';
/** Inspector, queue scorecards and context lineage. The deck supplies current state on each render. */
import { getHitlPromptPresentation, detectLiveHitlPrompt, formatHitlWaitLabel, classifyTerminalScreen } from '../domain/prompt-parser.js';
import { buildSeatScopeKey, buildSeatSendKey } from '../domain/action-guard.js';
import { buildHitlQueue, formatHitlWaitAge } from '../domain/hitl-queue.js';
import { buildThermalCurveSvgHtml, computeBurn, formatTokensShort, getContextThermal } from '../domain/thermal.js';
import {
  extractSeatRig,
  splitSeatAndFleetFindings,
  computeBlastRadius,
  classifyInspectorLifecycleState,
  buildSeatTruthEvidence,
  buildExecutiveVerdict,
  evaluateHitlSnapshotGuard,
  scopeQueueEnvelopes,
  classifyQaScorecards,
  buildInspectorCatchUpEvents,
  sortGitWorktreeFiles
} from '../domain/inspector-model.js';
import { buildNudgeQueueAction, buildSeatRelaunchCommand, CONTEXT_COMPACT_READY_PCT, getManualHarnessActions, getSeatContextualActions, isPiHarness, resolveActionFromFinding } from '../ontology/actions.js';
import { getActionRecordsForSeat, getSeatActiveObligation } from '../ontology/snapshot.js';

export function renderCurrentTaskHtml(ctx, agent) {
  const {
    isLive, ontologySnapshot, queueItems, deckLang, escapeHtml, shortSeat,
    resolveSeatIdByShort, lastScreenBySeat, liveScreenCapture
  } = ctx;
  if (!agent) return '';
  let activeTask = null;
  let totalCount = 0;
  if (isLive && ontologySnapshot) {
    const hit = getSeatActiveObligation(ontologySnapshot, agent.id);
    if (hit) {
      activeTask = {
        slice: hit.primary.slice,
        from: hit.primary.fromSeatId,
        state: hit.primary.state,
        summary: hit.primary.summary
      };
      totalCount = hit.totalCount;
    }
  } else {
    const myTasks = queueItems.filter(q =>
      q.to === agent.id || resolveSeatIdByShort(q.to) === agent.id
    ).map(q => ({
      slice: (q.slice || '').replace(/^slice:/, ''),
      from: q.from,
      state: String(q.state || '').includes('in-progress') ? 'in-progress' : 'pending',
      summary: q.summary || ''
    }));
    myTasks.sort((a, b) => (a.state === 'in-progress' ? -1 : 1) - (b.state === 'in-progress' ? -1 : 1));
    activeTask = myTasks[0] || null;
    totalCount = myTasks.length;
  }

  const disconnected = agent.operationalState === 'disconnected';
  if (activeTask) {
    const sliceTag = activeTask.slice || '';
    const fromShort = activeTask.from ? shortSeat(activeTask.from) : '';
    const extra = totalCount > 1 ? ` <span style="color:#94a3b8; font-weight:500;">(+${totalCount - 1})</span>` : '';
    return `
      <div style="background:rgba(14,165,233,0.08); border:1px solid rgba(56,189,248,0.28); border-radius:6px; padding:7px 9px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:3px;">
          <span style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#38bdf8; letter-spacing:0.4px;">🎯 ${disconnected ? tDeck(deckLang, 'insp.assignedTask') : deckLang === 'en' ? 'CURRENT TASK' : 'ЧЕМ ЗАНЯТ СЕЙЧАС'}${extra}</span>
          ${sliceTag ? `<span style="font-family:var(--font-mono); font-size:10px; color:#7dd3fc; background:rgba(56,189,248,0.14); padding:1px 6px; border-radius:4px; max-width:165px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(sliceTag)}">${escapeHtml(sliceTag)}</span>` : ''}
        </div>
        <div style="font-size:11.5px; color:#e2e8f0; line-height:1.35;">${escapeHtml(activeTask.summary || (deckLang === 'en' ? 'Task in progress' : 'Задача в работе'))}</div>
        ${fromShort ? `<div style="font-size:10px; color:#94a3b8; margin-top:3px; font-family:var(--font-mono);">${deckLang === 'en' ? 'from' : 'от'} ${escapeHtml(fromShort)} • ${escapeHtml(activeTask.state)}</div>` : ''}
      </div>
    `;
  }

  if (agent.state === 'urgent') {
    const hasP0Diag = getActiveFindingsForSeat(ctx, agent.id).some(f => f && f.severity === 'p0_urgent');
    if (hasP0Diag) return '';
    return `
      <div style="background:rgba(255,0,85,0.12); border:1px solid rgba(255,0,85,0.5); border-radius:6px; padding:7px 9px;">
        <div style="font-family:var(--font-mono); font-size:10.5px; font-weight:800; color:#fda4af;">${deckLang === 'en' ? '🚨 WAITING FOR HUMAN INPUT' : '🚨 ЖДЁТ РЕШЕНИЯ ЧЕЛОВЕКА'}</div>
        <div style="font-size:11.5px; color:#ffe4e6; margin-top:2px;">${escapeHtml(formatHitlWaitLabel(agent.needsInputReason, agent.needsInputCommand, deckLang))}</div>
      </div>
    `;
  }

  if (agent.parkedData && agent.parkedData.parked) {
    return `
      <div style="background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.45); border-radius:6px; padding:7px 9px;">
        <div style="font-family:var(--font-mono); font-size:10.5px; font-weight:800; color:#fde68a;">🟠 ${deckLang === 'en' ? 'SEAT PARKED' : 'УЗЕЛ ЗАПАРКОВАН'}</div>
        <div style="font-size:11.5px; color:#fef3c7; margin-top:2px;">${escapeHtml(agent.parkedReason || (deckLang === 'en' ? 'Open obligations without an active wake' : 'Есть обязательства без активного wake'))}</div>
      </div>
    `;
  }

  if (agent.state === 'working') {
    const screen = lastScreenBySeat[agent.id] || liveScreenCapture || '';
    const lastLine = screen.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^[-─=]+$/.test(l)).slice(-1)[0] || '';
    return `
      <div style="background:rgba(0,255,157,0.06); border:1px solid rgba(0,255,157,0.25); border-radius:6px; padding:6px 9px;">
        <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#6ee7b7;">${deckLang === 'en' ? '⚡ WORKING IN TERMINAL' : '⚡ РАБОТАЕТ В ТЕРМИНАЛЕ'}</div>
        ${lastLine ? `<div style="font-family:var(--font-mono); font-size:10.5px; color:#cbd5e1; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(lastLine)}">${escapeHtml(lastLine)}</div>` : ''}
      </div>
    `;
  }

  if (agent.parkedData?.heldCount > 0) {
    return `<div class="insp-signals-strip">${escapeHtml(tDeck(deckLang, 'insp.heldWork', { count: agent.parkedData.heldCount }))}</div>`;
  }
  if (disconnected || agent.state === 'unknown' || agent.hasLivePane === false) {
    const key = disconnected ? 'insp.noActiveSession' : 'insp.activityUnknown';
    return `<div class="insp-signals-strip">${escapeHtml(tDeck(deckLang, key))}</div>`;
  }

  const blast = computeBlastRadius(agent, queueItems, ctx.openQueue, resolveSeatIdByShort);
  if (blast.inboundItems.length > 0) {
    return `
      <div style="background:rgba(15,23,42,0.55); border:1px solid rgba(245,158,11,0.28); border-radius:6px; padding:6px 9px; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-family:var(--font-mono); font-size:10.5px; color:#fde68a;">${deckLang === 'en' ? `${blast.inboundItems.length} inbound waiting on blockers` : `${blast.inboundItems.length} входящих ждут разблокировки`}</span>
        <button type="button" class="action-pill" style="padding:1px 7px; font-size:10px;" onclick="setInspectorLens('queue')">${deckLang === 'en' ? 'Obligations →' : 'Обязательства →'}</button>
      </div>
    `;
  }
  if (blast.outboundBlockedCount > 0) {
    return `
      <div style="background:rgba(15,23,42,0.55); border:1px solid rgba(245,158,11,0.28); border-radius:6px; padding:6px 9px; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-family:var(--font-mono); font-size:10.5px; color:#fde68a;">${deckLang === 'en' ? `Idle on inbound · ${blast.outboundBlockedCount} outbound waiting` : `Свободен на вход · ${blast.outboundBlockedCount} исх. ждут ответа`}</span>
        <button type="button" class="action-pill" style="padding:1px 7px; font-size:10px;" onclick="setInspectorLens('queue')">${deckLang === 'en' ? 'Obligations →' : 'Обязательства →'}</button>
      </div>
    `;
  }

  return `
    <div style="background:rgba(15,23,42,0.5); border:1px solid rgba(148,163,184,0.16); border-radius:6px; padding:6px 9px; display:flex; justify-content:space-between; align-items:center;">
      <span style="font-family:var(--font-mono); font-size:10.5px; color:#94a3b8;">${deckLang === 'en' ? 'Waiting for work · no active inbound task' : 'Ожидает задачу · нет активной входящей задачи'}</span>
      ${agent.assignedWorkCount ? `<span style="font-family:var(--font-mono); font-size:10.5px; color:#7dd3fc;">${deckLang === 'en' ? 'queued:' : 'в очереди:'} ${agent.assignedWorkCount}</span>` : ''}
    </div>
  `;
}

export function renderWarningSignsHtml(ctx, agent) {
  const { deckLang, escapeHtml, ageLabel } = ctx;
  const isCoder = agent.id.includes('dev-coder');
  const compCount = agent.compactionsCount || 0;
  const frequentSwaps = compCount >= 5;
  const retCount = typeof agent.returnCount === 'number'
    ? agent.returnCount
    : (Array.isArray(agent.reworkHistory) ? agent.reworkHistory.filter(r => r > 1).length : 0);
  const isReworkWarn = isCoder && (agent.reworkAvg || 1.0) > 2.0;

  // Note: context % + burn rate + ETA are already rendered in the top context pulse strip (#inspValContext),
  // so we avoid duplicating a tall "Context warming up" card and render secondary signals in one compact strip.
  const chips = [];
  if (frequentSwaps) {
    const swapMeta = agent.lastSwapAt ? ` · ${ageLabel(agent.lastSwapAt)}` : '';
    chips.push(`<span class="insp-signal-chip">🔄 ${deckLang === 'en' ? 'Swaps' : 'Свапы'}: <b>${compCount}</b>${escapeHtml(swapMeta)}</span>`);
  }
  if (isReworkWarn) {
    chips.push(`<span class="insp-signal-chip">🪃 ${deckLang === 'en' ? 'QA returns' : 'Возвраты QA'}: <b>${retCount}</b> (${agent.reworkAvg}${deckLang === 'en' ? 'r' : ' кр'})</span>`);
  }

  if (chips.length === 0) {
    // Dark Cockpit Management-by-Exception: nominal 0-warning seats emit zero chrome noise.
    return '';
  }

  return `<div class="insp-signals-strip has-warn">${chips.join('<span style="opacity:0.35;">·</span>')}</div>`;
}

export function renderGuidanceHtml(ctx, agent) {
  const { deckLang, escapeHtml, activeInspectorTab } = ctx;
  const en = deckLang === 'en';
  const g = agent.guidance || {};
  const dutiesList = Array.isArray(g.duties) && g.duties.length > 0
    ? g.duties.map(d => `<div class="guidance-item-bullet"><span style="color:var(--cyan); flex-shrink:0;">▸</span><span>${escapeHtml(d)}</span></div>`).join('')
    : `<div style="color:#94a3b8;">${en ? 'Standard duties for this OpenRig role.' : 'Штатные обязанности агента OpenRig.'}</div>`;

  const boundariesList = Array.isArray(g.boundaries) && g.boundaries.length > 0
    ? g.boundaries.map(b => `<div class="guidance-boundary-item"><span style="color:#ff2a6d; flex-shrink:0;">⛔</span><span>${escapeHtml(b)}</span></div>`).join('')
    : `<div style="color:#94a3b8;">${en ? 'Uses the permissions granted to its workspace.' : 'Действует в рамках прав своего воркспейса.'}</div>`;

  if (activeInspectorTab === 'rules') {
    return `
      <div style="font-family:var(--font-mono); font-size:10.5px; font-weight:800; color:var(--cyan); margin-bottom:5px; text-transform:uppercase;">
        📌 ${en ? 'Role duties:' : 'Обязанности роли:'}
      </div>
      ${dutiesList}
      <div style="font-family:var(--font-mono); font-size:10.5px; font-weight:800; color:#fda4af; margin: 8px 0 5px 0; text-transform:uppercase;">
        🛑 ${en ? 'Required boundaries (AGENTS.md):' : 'Жесткие границы и запреты (AGENTS.md):'}
      </div>
      ${boundariesList}
    `;
  } else if (activeInspectorTab === 'fallback') {
    return `
      <div style="display:flex; flex-direction:column; gap:6px;">
        <div>
          <span style="font-family:var(--font-mono); font-size:10.5px; color:#94a3b8;">${en ? 'CURRENT HARNESS / MODEL:' : 'ТЕКУЩИЙ ХАРНЕС / МОДЕЛЬ:'}</span>
          <div style="font-family:var(--font-mono); font-size:12px; font-weight:700; color:#38bdf8;">${escapeHtml(agent.harness)} • ${escapeHtml(agent.model)}</div>
        </div>
        <div>
          <span style="font-family:var(--font-mono); font-size:10.5px; color:#94a3b8;">${en ? 'BILLING PROFILE:' : 'ПРОФИЛЬ БИЛЛИНГА:'}</span>
          <div style="font-size:11.5px; color:#e2e8f0;">${escapeHtml(g.profile || 'default')}</div>
        </div>
        <div>
          <span style="font-family:var(--font-mono); font-size:10.5px; color:#fcd34d;">${en ? 'FALLBACK WHEN QUOTA IS EXHAUSTED:' : 'ФОЛБЭК-МАРШРУТ (ПРИ ИСЧЕРПАНИИ КВОТЫ):'}</span>
          <div style="font-size:11.5px; color:#fde68a;">${escapeHtml(g.fallbackRoute || (deckLang === 'en' ? 'Standard restart via rig handover' : 'Штатный перезапуск через rig handover'))}</div>
        </div>
        <div style="font-size:11px; color:#94a3b8; line-height:1.4; margin-top:4px; padding:6px; background:rgba(0,0,0,0.3); border-radius:4px;">
          ${en ? '💡 <b>OpenRig:</b> The seat keeps its instructions and role during fallback. Only its runtime adapter (.toml profile, CLI flags) and model change.' : '💡 <b>Принцип OpenRig:</b> Инструкция и контракт роли привязаны к сиденью и <u>не меняются при фолбэке</u>. Меняется только адаптер рантайма (профиль .toml, CLI-флаги) и модель.'}
        </div>
      </div>
    `;
  } else if (activeInspectorTab === 'memory') {
    const recapText = agent.recapText || agent.recapSnippet || (deckLang === 'en' ? 'Latest checkpoint has no remarks.' : 'Свежая контрольная точка без замечаний.');
    const tdFn = ctx.td || ((k) => k);
    return `
      <div style="font-family:var(--font-mono); font-size:10.5px; font-weight:800; color:#a7f3d0; margin-bottom:4px;">
        🧠 ${en ? 'CHECKPOINT (RECAP.md):' : 'БЕЗОПАСНАЯ ТОЧКА (RECAP.md):'}
      </div>
      <div style="font-size:10.5px; color:#94a3b8; background:rgba(15,23,42,0.55); border:1px solid rgba(148,163,184,0.18); border-radius:4px; padding:4px 7px; margin-bottom:6px;">
        ${escapeHtml(tdFn('insp.recapCaveat'))}
      </div>
      <pre style="margin:0; font-family:var(--font-mono); font-size:10.5px; line-height:1.45; color:#cbd5e1; background:rgba(0,0,0,0.38); padding:8px; border-radius:5px; border-left:3px solid var(--emerald); max-height:210px; overflow:auto; white-space:pre-wrap; word-break:break-word;">${escapeHtml(recapText)}</pre>
      <div style="font-size:11px; color:#94a3b8; margin-top:6px;">
        ${en ? 'Session compactions and swaps:' : 'Всего сжатий и свапов сессии за историю:'} <b>${agent.compactionsCount || 0}</b>. ${en ? 'Seat memory is stored in' : 'Память сиденья сохраняется в'} <code>~/.openrig/topology/.../seats/${escapeHtml(agent.shortName)}/</code>.
      </div>
    `;
  }
  return '';
}

export function dedupeRadarItemsByAgent(items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const out = [];
  const primaryBySeat = new Map();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const seatId = String(raw.seatId || '').trim();
    if (!seatId) {
      out.push(raw);
      continue;
    }
    const existing = primaryBySeat.get(seatId);
    if (!existing) {
      const entry = {
        ...raw,
        secondaryChips: Array.isArray(raw.secondaryChips) ? raw.secondaryChips.slice() : []
      };
      primaryBySeat.set(seatId, entry);
      out.push(entry);
      continue;
    }
    // Fold secondary signals for the same agent into compact inline chips on the primary card.
    const sliceText = String(raw.slice || '').trim();
    let chipLabel = '';
    if (/^CTX\s+\d+%/i.test(sliceText)) {
      chipLabel = `⚠️ ${sliceText}`;
    } else if (raw.prio < 1.5 && raw.state) {
      chipLabel = String(raw.state).trim();
    }
    if (chipLabel && !existing.secondaryChips.some(c => c.label === chipLabel)) {
      existing.secondaryChips.push({ label: chipLabel, tone: 'amber' });
    }
  }
  return out;
}

export function renderInteractivePromptOptionsHtml(ctx, seatId, screenText, statusElId = 'cmdSendStatus') {
  const { td, escapeHtml, getControlLockAttrs } = ctx;
  const { preview, fullCommand, options, contextLines = [], scopeControl = null } = getHitlPromptPresentation(screenText);
  if (!preview && !options.length) return '';
  const agent = Array.isArray(ctx.agents) ? ctx.agents.find(a => a && a.id === seatId) : null;
  const shortName = ctx.shortSeat ? ctx.shortSeat(seatId) : String(seatId || '').split('@')[0];
  const cwdText = agent && agent.cwd ? String(agent.cwd).trim() : '';
  const openQueue = Array.isArray(ctx.openQueue) ? ctx.openQueue : (Array.isArray(ctx.liveOpenQueue) ? ctx.liveOpenQueue : []);
  const hitlQueue = buildHitlQueue(ctx.agents || [], { openQueue, rigFilter: ctx.currentRigFilter || 'all' });
  const queueIdx = hitlQueue.indexById.has(seatId) ? hitlQueue.indexById.get(seatId) : -1;
  const curQueueItem = queueIdx >= 0 ? hitlQueue.items[queueIdx] : null;
  const blockingCount = curQueueItem
    ? curQueueItem.blockingCount
    : new Set(
        openQueue
          .filter(q => q && (q.destinationSession === seatId || q.to === seatId) && q.sourceSession && q.sourceSession !== seatId)
          .map(q => q.sourceSession)
      ).size;
  const queueStepperHtml = hitlQueue.total >= 1 && options.length
    ? (() => {
        const displayIdx = queueIdx >= 0 ? queueIdx + 1 : 1;
        const ageChip = curQueueItem && curQueueItem.waitAgeMs > 0
          ? `<span class="hitl-queue-age">⏳ ${escapeHtml(formatHitlWaitAge(curQueueItem.waitAgeMs, ctx.deckLang || 'en'))}</span>`
          : '';
        if (hitlQueue.total === 1) {
          return `
            <div class="hitl-queue-stepper is-single-queue" role="region" aria-label="HITL Queue">
              <span class="hitl-queue-badge is-calm">📋 ${escapeHtml(td('insp.hitlQueueSingle'))}</span>
              ${ageChip}
            </div>`;
        }
        const otherChips = hitlQueue.items
          .filter(it => it.seatId !== seatId)
          .slice(0, 3)
          .map(it => `<button type="button" class="hitl-queue-seat-chip" data-seat="${escapeHtml(it.seatId)}" onclick="if (typeof selectAgent === 'function') selectAgent(this.getAttribute('data-seat'))">${escapeHtml(it.shortName)}${it.blockingCount > 0 ? ` · ${it.blockingCount}` : ''}</button>`)
          .join('');
        return `
          <div class="hitl-queue-stepper" role="region" aria-label="HITL Queue">
            <span class="hitl-queue-badge">🔴 ${escapeHtml(td('insp.hitlQueueCounter', { idx: displayIdx, total: hitlQueue.total }))}</span>
            ${ageChip}
            <div class="hitl-queue-peers">${otherChips}</div>
            <div class="hitl-queue-nav">
              <button type="button" class="hitl-queue-nav-btn" title="${escapeHtml(td('insp.hitlQueuePrev'))}" aria-label="${escapeHtml(td('insp.hitlQueuePrev'))}" onclick="if (typeof stepHitlQueue === 'function') stepHitlQueue(-1)">◀</button>
              <button type="button" class="hitl-queue-nav-btn" title="${escapeHtml(td('insp.hitlQueueNext'))}" aria-label="${escapeHtml(td('insp.hitlQueueNext'))}" onclick="if (typeof stepHitlQueue === 'function') stepHitlQueue(1)">▶</button>
            </div>
          </div>`;
      })()
    : '';
  const scopeLabel = td('insp.hitlScopeSingle');
  const impactText = blockingCount > 0
    ? `${td('insp.impactBlocking')} ${blockingCount}`
    : td('insp.impactNone');
  const impactToneCls = blockingCount > 0 ? 'hitl-impact-pill is-blocking' : 'hitl-impact-pill is-clear';
  const demoSimBadgeHtml = ctx.isLive === false
    ? `<span class="hitl-demo-sim-badge">${escapeHtml(td('insp.hitlDemoSimBadge'))}</span>`
    : '';
  const targetScopeHtml = options.length
    ? `<div class="hitl-target-scope">${demoSimBadgeHtml}<span class="hitl-target-seat">tmux: <b>${escapeHtml(shortName)}</b>${cwdText ? ` · <span>${escapeHtml(cwdText)}</span>` : ''}</span><span class="hitl-impact-inline ${impactToneCls}">${escapeHtml(impactText)}</span><span class="hitl-scope-meta-txt">${escapeHtml(scopeLabel)}</span></div>`
    : '';
  const gitState = agent && agent.git ? agent.git : null;
  const worktreeWarnHtml = (() => {
    if (!options.length || !gitState) return '';
    const formatPeer = (sid) => (ctx.shortSeat ? ctx.shortSeat(sid) : String(sid || '').split('@')[0]);
    const conflictPeers = Array.isArray(gitState.conflictPeers) && gitState.conflictPeers.length > 0
      ? gitState.conflictPeers.slice(0, 2).map(formatPeer).join(', ')
      : '';
    if (gitState.conflictFilesCount > 0 || gitState.unmergedCount > 0 || gitState.isSharedWriteHazard) {
      const peersText = conflictPeers || (Array.isArray(gitState.sharedWithSeats) ? gitState.sharedWithSeats.slice(0, 2).map(formatPeer).join(', ') : 'worktree');
      return `<button type="button" class="hitl-worktree-warn-btn" onclick="var el=document.getElementById('inspGitWorktree'); if(el && el.scrollIntoView) el.scrollIntoView({behavior:'smooth', block:'center'});">⚔️ ${escapeHtml(td('insp.hitlWorktreeOverlap', { peers: peersText || 'worktree' }))}</button>`;
    }
    if (gitState.isSharedCheckout && gitState.dirtyCount > 0) {
      const sharedTotal = (Array.isArray(gitState.sharedWithSeats) ? gitState.sharedWithSeats.length : 0) + 1;
      return `<button type="button" class="hitl-worktree-warn-btn" onclick="var el=document.getElementById('inspGitWorktree'); if(el && el.scrollIntoView) el.scrollIntoView({behavior:'smooth', block:'center'});">👥 ${escapeHtml(td('insp.hitlWorktreeShared', { n: sharedTotal }))}</button>`;
    }
    return '';
  })();
  const banner = preview
    ? `<div class="hitl-command-preview" title="${escapeHtml(fullCommand)}"><strong>${escapeHtml(td('insp.hitlCmdLabel'))}</strong> <code>${escapeHtml(preview)}</code></div>`
    : '';
  const BOILERPLATE_HITL_LINE_RE = /^(?:(?:ЗАПРОС РАЗРЕШЕНИЯ|PERMISSION PROMPT)\s*(?:\(HITL\))?\s*:?|Выполнить эту команду\??|Run this command\??|Do you want to proceed\??)$/i;
  const dedupedContextLines = preview
    ? contextLines.filter((line) => {
        const trimmed = String(line || '').trim();
        if (!trimmed) return false;
        if (BOILERPLATE_HITL_LINE_RE.test(trimmed)) return false;
        const normPreview = String(preview).trim();
        if (trimmed === normPreview || trimmed === `$ ${normPreview}`) return false;
        if (trimmed.includes(normPreview) && /^(?:●|•|\$|Bash\(|Run\()/i.test(trimmed)) return false;
        return true;
      })
    : contextLines;
  const termContextHtml = dedupedContextLines.length
    ? `<pre class="hitl-term-context" aria-label="Live terminal context">${escapeHtml(dedupedContextLines.join('\n'))}</pre>`
    : '';
  if (!options.length) return banner;
  const scopeKey = buildSeatScopeKey(seatId);
  const captureMeta = ctx.captureMetaBySeat && ctx.captureMetaBySeat[seatId] ? ctx.captureMetaBySeat[seatId] : null;
  const hitlGuard = captureMeta
    ? evaluateHitlSnapshotGuard(screenText, captureMeta, {
        isLive: Boolean(ctx.isLive),
        telemetryOffline: Boolean(ctx.telemetryOffline)
      })
    : { stale: false, shiftGuardRemainingSec: 0, ageSec: 0 };
  const guardBlocked = Boolean(hitlGuard.stale || hitlGuard.shiftGuardRemainingSec > 0 || ctx.readOnlyMode || ctx.telemetryOffline);
  const guardBannerHtml = ctx.readOnlyMode
    ? `<div class="hitl-guard-banner is-readonly" role="status"><span>${escapeHtml(td('insp.hitlReadOnlyWarn'))}</span><button type="button" class="action-pill hitl-readonly-copy-btn" onclick="if (typeof copyInteractiveLaunchCmd === 'function') copyInteractiveLaunchCmd()">${escapeHtml(td('hud.readOnlyRestartCmd'))}</button></div>`
    : ctx.telemetryOffline
      ? `<div class="hitl-guard-banner is-stale" role="status">${escapeHtml(td('insp.hitlOfflineWarn'))}</div>`
      : hitlGuard.stale
        ? `<div class="hitl-guard-banner is-stale"><span>${escapeHtml(td('insp.hitlStaleWarn', { sec: hitlGuard.ageSec || 30 }))}</span><button type="button" class="action-pill" style="padding:2px 8px; font-size:10px;" data-seat="${escapeHtml(seatId)}" onclick="fetchTerminalCapture(this.getAttribute('data-seat'), false)">${escapeHtml(td('insp.hitlRefreshBtn'))}</button></div>`
        : hitlGuard.shiftGuardRemainingSec > 0
          ? `<div class="hitl-guard-banner is-shift">${escapeHtml(td('insp.hitlShiftWarn', { sec: hitlGuard.shiftGuardRemainingSec }))}</div>`
          : '';
  const primaryOpt = options.find(opt => opt.isPrimary && !opt.isCancel) || (!options[0].isCancel ? options[0] : null);
  const isAlwaysOption = (opt) => !opt.isCancel && /always|всегда|persist|settings\.json|config\.json|remember|запомнить|don'?t ask again|не спрашивать|allow.*(?:dir|folder|session|all|project)/i.test(opt.fullText || '');
  const renderOptBtn = (opt, isPrimarySlot) => {
    const isAlways = isAlwaysOption(opt);
    const cls = isPrimarySlot
      ? 'action-pill key-pill key-proceed hitl-btn-primary'
      : (opt.isCancel ? 'action-pill key-pill key-cancel hitl-btn-secondary' : 'action-pill key-pill key-neutral hitl-btn-secondary hitl-btn-always');
    const fp = buildSeatSendKey(seatId, 'key', opt.keyStroke);
    const rawLock = getControlLockAttrs(scopeKey, fp);
    const lockAttrs = guardBlocked
      ? `${rawLock}${/\bdisabled\b/.test(rawLock) ? '' : ' disabled'} data-guard-blocked="1"`
      : rawLock;
    const confirmAttrs = isAlways
      ? ` data-confirm-always="true" data-confirm-label="${escapeHtml(td('insp.hitlConfirmAlways') + ' ' + opt.fullText)}"`
      : '';
    const icon = opt.isCancel ? '✕' : (isPrimarySlot ? '✓' : '▸');
    const countdown = isAlways ? '<span class="hitl-confirm-countdown" hidden></span>' : '';
    const badgeText = /^\d+$/.test(String(opt.badge || '')) ? `${opt.badge}.` : String(opt.badge || '');
    const alwaysTag = isAlways ? `<span class="hitl-always-badge">${escapeHtml(td('insp.hitlAlwaysInlineTag'))}</span>` : '';
    const fullTextStr = String(opt.fullText || '').trim();
    const parenMatch = fullTextStr.match(/^(.*?)(\s*\((?:y|n|yes|no|esc|escape|enter)\))$/i);
    const optionTextHtml = parenMatch
      ? `${escapeHtml(parenMatch[1])}<span class="hitl-kbd-hint">${escapeHtml(parenMatch[2])}</span>`
      : escapeHtml(fullTextStr);
    const hasInlineParenKey = Boolean(parenMatch);
    const keyHintTag = (opt.keyStroke && !hasInlineParenKey)
      ? `<span class="hitl-key-chip" aria-hidden="true">→ ${escapeHtml(opt.keyStroke)}</span>`
      : '';
    const effectSublineHtml = (!isAlways && opt.keyStroke)
      ? (() => {
          const effKey = opt.isCancel
            ? (ctx.isLive === false ? 'insp.hitlBtnEffectCancelDemo' : 'insp.hitlBtnEffectCancelLive')
            : (ctx.isLive === false ? 'insp.hitlBtnEffectAllowDemo' : 'insp.hitlBtnEffectAllowLive');
          return `<span class="hitl-btn-effect">${escapeHtml(td(effKey, { key: opt.keyStroke, seat: shortName }))}</span>`;
        })()
      : '';
    const labelHtml = `<span class="hitl-btn-main">${countdown}${icon} <b>${escapeHtml(badgeText)}</b> <span class="hitl-option-label">${optionTextHtml}</span>${alwaysTag}${keyHintTag}</span>${effectSublineHtml}`;
    const btnTitle = isAlways ? `${opt.fullText} (${opt.keyStroke}) — ${td('insp.hitlAlwaysScopeNote')}` : `${opt.fullText} (${opt.keyStroke})`;
    return `<button type="button" class="${cls}" title="${escapeHtml(btnTitle)}" data-seat="${escapeHtml(seatId)}" data-key="${escapeHtml(opt.keyStroke)}" data-status="${escapeHtml(statusElId)}"${confirmAttrs}${lockAttrs} onclick="triggerPromptOption(this)">${labelHtml}</button>`;
  };

  // Safe one-time options (Allow once + Deny/Cancel) stay together at the top;
  // persistent "Always allow" CLI options are isolated below inside an explicit disclosure
  // so operators on mobile or at 23:00 never accidentally tap a persistent rule between Allow & Deny.
  const oneTimeOpts = options.filter(opt => !isAlwaysOption(opt));
  const alwaysOpts = options.filter(opt => isAlwaysOption(opt));
  const optionsHtml = oneTimeOpts.map(opt => renderOptBtn(opt, opt === primaryOpt)).join('');
  let scopeStepperHtml = '';
  if (scopeControl && scopeControl.hasScopeToggle) {
    const renderScopeBtn = (keyStr, labelKey) => {
      const fp = buildSeatSendKey(seatId, 'key', keyStr);
      const rawLock = getControlLockAttrs(scopeKey, fp);
      const lockAttrs = guardBlocked
        ? `${rawLock}${/\bdisabled\b/.test(rawLock) ? '' : ' disabled'} data-guard-blocked="1"`
        : rawLock;
      return `<button type="button" class="action-pill key-pill key-neutral hitl-scope-btn" title="${escapeHtml(td('insp.hitlScopeTip'))}" data-seat="${escapeHtml(seatId)}" data-key="${escapeHtml(keyStr)}" data-action-override="adjust_prompt_scope" data-status="${escapeHtml(statusElId)}"${lockAttrs} onclick="triggerPromptOption(this)">${escapeHtml(td(labelKey))}</button>`;
    };
    const sliderHtml = scopeControl.slider ? `<span class="hitl-scope-slider">${escapeHtml(scopeControl.slider)}</span>` : '';
    const scopeValHtml = scopeControl.currentScope ? `<code class="hitl-scope-val">${escapeHtml(scopeControl.currentScope)}</code>` : '';
    scopeStepperHtml = `<div class="hitl-scope-stepper" role="group" aria-label="${escapeHtml(td('insp.hitlScopeLabel'))}"><span class="hitl-scope-meta"><span class="hitl-scope-lbl">${escapeHtml(td('insp.hitlScopeLabel'))}:</span>${sliderHtml}${scopeValHtml}</span><span class="hitl-scope-actions">${renderScopeBtn(scopeControl.prevKey || 'Left', 'insp.hitlScopePrev')}${renderScopeBtn(scopeControl.nextKey || 'Right', 'insp.hitlScopeNext')}</span></div>`;
  }
  const truncatedNoteHtml = options.some(opt => /\.{3}|…/.test(opt.fullText))
    ? `<span class="hitl-always-note">${escapeHtml(td('insp.hitlTruncatedScopeNote'))}</span>`
    : '';
  const permDisclosureHtml = alwaysOpts.length > 0
    ? `<details class="hitl-perm-disclosure"><summary class="hitl-perm-summary">▸ ${escapeHtml(td('insp.hitlPermDisclosure'))}</summary><div class="hitl-perm-body"><div class="hitl-option-list hitl-perm-list">${alwaysOpts.map(opt => renderOptBtn(opt, false)).join('')}</div><span class="hitl-always-note">${escapeHtml(td('insp.hitlAlwaysScopeNote'))}</span></div></details>`
    : '';
  const hasWorktreeHazard = Boolean(worktreeWarnHtml);
  return `
    <div class="ctrl-prompt-options${hasWorktreeHazard ? ' has-worktree-hazard' : ''}" style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; width:100%; padding-bottom:6px; border-bottom:1px dashed rgba(56,189,248,0.25); margin-bottom:4px;">
      ${queueStepperHtml}
      ${targetScopeHtml}
      ${worktreeWarnHtml}
      ${banner}
      ${termContextHtml}
      ${guardBannerHtml}
      <span class="hitl-options-kicker" style="font-family:var(--font-mono); font-size:10.5px; color:#fbbf24; font-weight:800;">${td('insp.promptOptions')}</span>
      ${scopeStepperHtml}
      <div class="hitl-option-list">${optionsHtml}</div>
      ${permDisclosureHtml}
      ${truncatedNoteHtml}
    </div>
  `;
}

export function updateInspectorPromptOptions(bar, html) {
  if (!bar) return;
  const doc = bar.ownerDocument;
  const hasTopInlineHitl = Boolean(doc && doc.getElementById && doc.getElementById('inspDiagInlineHitl'));
  const targetHtml = hasTopInlineHitl ? '' : html;
  if (bar.getAttribute('data-cache-key') !== targetHtml) {
    bar.innerHTML = targetHtml;
    bar.setAttribute('data-cache-key', targetHtml);
  }
}

export function renderOntologyActionBtn(ctx, desc, opts = {}) {
  const { escapeHtml, getControlLockAttrs, CMD_COPY_LABEL_HTML } = ctx;
  if (!desc) return '';
  if (desc.id === 'copy_restart_shell' && desc.transport === 'resilience_modal' && ctx.td) {
    desc = {
      ...desc,
      label: opts.compactLabel || ctx.td('triage.restartShell'),
      title: opts.compactLabel ? `${ctx.td('triage.restartShell')} — ${ctx.td('resilience.previewTitle')}` : ctx.td('resilience.previewTitle')
    };
  }
  const isThermalCompact = desc.id === 'compact_context' || desc.id === 'manual_compact';
  let compactFillPct = null;
  if (isThermalCompact) {
    const matchedSeat = Array.isArray(ctx.agents) && desc.seatId
      ? ctx.agents.find(a => a && a.id === desc.seatId)
      : null;
    const rawPct = Number.isFinite(Number(desc.ctxPct))
      ? Number(desc.ctxPct)
      : (matchedSeat && Number.isFinite(Number(matchedSeat.ctxPct)) ? Number(matchedSeat.ctxPct) : null);
    if (rawPct !== null && rawPct > 0) {
      compactFillPct = Math.min(100, Math.max(4, Math.round(rawPct)));
    }
  }
  const baseClass = (opts.className || (
    desc.tone === 'proceed' ? 'action-pill key-pill key-proceed' :
    desc.tone === 'cancel' ? 'action-pill key-pill key-cancel' :
    'action-pill key-pill'
  )) + (compactFillPct !== null ? ' is-thermal-compact' : '');
  const baseToneStyle = opts.style || (
    desc.tone === 'critical' ? 'border-color:#ff0055; color:#fda4af;' :
    desc.tone === 'warn' ? 'border-color:#f59e0b; color:#fde68a;' : ''
  );
  const toneStyle = compactFillPct !== null
    ? `${baseToneStyle}${baseToneStyle && !baseToneStyle.trim().endsWith(';') ? ';' : ''} --ctx-fill-pct:${compactFillPct}%;`
    : baseToneStyle;
  const statusElId = opts.statusElId || 'cmdSendStatus';
  const closeModal = opts.closeModal || '';
  const stop = opts.stopPropagation ? 'event.stopPropagation(); ' : '';
  const isCopyCmd = desc.transport === 'clipboard';
  const explicitCopyLabel = desc.label && desc.label !== 'Cmd' ? desc.label : (ctx.td ? ctx.td('cmd.copyCommand') : 'Copy cmd');
  const rawBtnLabelHtml = isCopyCmd
    ? `<span class="cmd-copy-label">${escapeHtml(explicitCopyLabel)} · Cmd 📋</span>`
    : escapeHtml(desc.label || (ctx.deckLang === 'en' ? '⚡ Apply' : '⚡ Применить'));
  const btnLabelHtml = compactFillPct !== null
    ? `<span class="compact-thermal-bg" aria-hidden="true"><span class="compact-thermal-fill">${buildThermalCurveSvgHtml()}</span></span><span class="compact-btn-label">${rawBtnLabelHtml}</span>`
    : rawBtnLabelHtml;
  const btnTitle = isCopyCmd && desc.payload
    ? `${desc.title || desc.label || 'Copy command'} (${desc.payload})`
    : (desc.title || desc.label || '');
  const isMutating = (desc.transport === 'tmux_key' || desc.transport === 'tmux_raw') && desc.seatId;
  let lockAttrs = '';
  if (isMutating) {
    const scopeKey = buildSeatScopeKey(desc.seatId);
    const sendType = desc.transport === 'tmux_raw' ? 'raw' : 'key';
    const fp = buildSeatSendKey(desc.seatId, sendType, desc.payload);
    lockAttrs = getControlLockAttrs(scopeKey, fp);
  }
  return `<button type="button" class="${baseClass}"${toneStyle ? ` style="${toneStyle}"` : ''} title="${escapeHtml(btnTitle)}" data-action-id="${escapeHtml(desc.id || '')}" data-transport="${escapeHtml(desc.transport || '')}" data-seat="${escapeHtml(desc.seatId || '')}" data-payload="${escapeHtml(desc.payload || '')}" data-finding-id="${escapeHtml(desc.findingId || '')}" data-status="${escapeHtml(statusElId)}" data-close-modal="${escapeHtml(closeModal)}"${lockAttrs} onclick="${stop}dispatchOntologyAction(this)">${btnLabelHtml}</button>`;
}

export function renderHarnessQuickKeys(ctx, agent, statusElId = 'cmdSendStatus') {
  const { td, escapeHtml, lastScreenBySeat, liveScreenCapture, selectedAgentId } = ctx;
  if (!agent) return '';
  const screenText = lastScreenBySeat[agent.id] || (agent.id === selectedAgentId ? liveScreenCapture : '');
  const contextualActions = agent.operationalState === 'disconnected' ? [] : getSeatContextualActions(agent, screenText);
  const manualActions = getManualHarnessActions(agent);
  const contextualHtml = contextualActions.map(a => renderOntologyActionBtn(ctx, a, { statusElId })).join('');
  const manualHtml = manualActions.map(a => renderOntologyActionBtn(ctx, a, { statusElId })).join('');
  const showNewGuard = ctx.pendingNewGuardSeat === agent.id;
  const guardActionId = ctx.pendingNewGuardActionId || 'manual_new';
  const guardPayload = ctx.pendingNewGuardPayload || '/new';
  const guardHtml = showNewGuard ? `
    <div class="insp-new-guard-box" id="inspNewSessionGuard">
      <div class="insp-new-guard-title">${escapeHtml(td('insp.guardNewTitle', { cmd: guardPayload }))}</div>
      <div class="insp-new-guard-body">${escapeHtml(td('insp.guardNewBody', { cmd: guardPayload }))}</div>
      <div class="insp-new-guard-actions">
        <button type="button" class="action-pill key-pill" style="border-color:#f59e0b; color:#fde68a;" data-action-id="${escapeHtml(guardActionId)}" data-transport="tmux_raw" data-seat="${escapeHtml(agent.id)}" data-payload="${escapeHtml(guardPayload)}" data-status="${escapeHtml(statusElId)}" data-confirmed-new="1"${ctx.getControlLockAttrs ? ctx.getControlLockAttrs(buildSeatScopeKey(agent.id), buildSeatSendKey(agent.id, 'raw', guardPayload)) : ''} onclick="dispatchOntologyAction(this)">${escapeHtml(td('insp.guardProceedNew', { cmd: guardPayload }))}</button>
        <button type="button" class="action-pill" onclick="cancelInspectorNewGuard()">${escapeHtml(td('insp.guardCancel'))}</button>
      </div>
    </div>
  ` : '';

  return `
    ${contextualHtml ? `<div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center; width:100%;">${contextualHtml}</div>` : ''}
    ${guardHtml}
    <details style="width:100%; margin-top:${contextualHtml ? '4px' : '0'};"${showNewGuard ? ' open' : ''}>
      <summary style="cursor:pointer; font-family:var(--font-mono); font-size:10px; color:#64748b; user-select:none;">${td('insp.manualKeys')}</summary>
      <div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:5px;">${manualHtml}</div>
    </details>
  `;
}

export function renderActionAuditHtml(ctx, seatId) {
  const { ontologySnapshot, td, escapeHtml } = ctx;
  const records = ontologySnapshot
    ? getActionRecordsForSeat(ontologySnapshot, seatId, 5)
    : [];
  if (!records.length) return '';
  const iconOf = (st) =>
    st === 'verified' ? '✅' :
    st === 'pending' ? '⏳' :
    st === 'unchanged' ? '⚠️' : '❌';
  const colorOf = (st) =>
    st === 'verified' ? '#6ee7b7' :
    st === 'pending' ? '#7dd3fc' :
    st === 'unchanged' ? '#fde68a' : '#fda4af';
  const hasVerifiedDemoHitl = Boolean(
    ctx.isLive === false &&
    records.some(r =>
      r &&
      String(r.execId || '').startsWith('demo-') &&
      (r.actionId === 'answer_prompt_option' || r.actionId === 'proceed_prompt') &&
      r.postconditionStatus === 'verified'
    )
  );
  const demoNextStepHtml = hasVerifiedDemoHitl
    ? `<div class="demo-next-local-card" id="demoPostHitlLocalCard" role="status">
        <div class="demo-next-local-title">${escapeHtml(td('demo.postHitlTitle'))}</div>
        <div class="demo-next-local-sub">${escapeHtml(td('demo.postHitlSub'))}</div>
        <div class="demo-next-local-actions">
          <button type="button" class="action-pill demo-next-copy-btn" onclick="copyCmd('npx rig-commander@latest --read-only')">${escapeHtml(td('demo.postHitlCopyCmd'))}</button>
          <a class="action-pill demo-next-guide-link" href="/guide?track=tmux#quickstart">${escapeHtml(td('demo.postHitlGuideCta'))}</a>
        </div>
      </div>`
    : '';
  return `
    <div style="background:rgba(15,23,42,0.55); border:1px solid rgba(56,189,248,0.16); border-radius:6px; padding:6px 8px; display:flex; flex-direction:column; gap:4px;">
      <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#94a3b8; letter-spacing:0.4px;">${td('insp.auditTitle')}</div>
      ${records.map(r => {
        const tm = r.executedAt ? new Date(r.executedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
        return `
          <div style="font-family:var(--font-mono); font-size:10.5px; display:flex; justify-content:space-between; align-items:baseline; gap:6px; border-top:1px dashed rgba(148,163,184,0.12); padding-top:3px;">
            <span style="color:#e2e8f0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(r.payloadPreview)}">${iconOf(r.postconditionStatus)} <b>${escapeHtml(r.actionId)}</b></span>
            <span style="color:${colorOf(r.postconditionStatus)}; flex-shrink:0; font-size:10px;" title="${escapeHtml(r.postconditionDetail || '')}">${escapeHtml(r.postconditionDetail || r.postconditionStatus)} · ${tm}</span>
          </div>
        `;
      }).join('')}
    </div>
    ${demoNextStepHtml}
  `;
}

function isNoiseQueueItemUi(q) {
  if (!q) return false;
  const src = String(q.sourceSession || q.from || '').toLowerCase();
  const sum = String(q.summary || '').toLowerCase();
  const tags = Array.isArray(q.tags) ? q.tags.map(t => String(t || '').toLowerCase()) : [];
  return src.includes('change-detector') ||
    src.includes('context-guardian-observer') ||
    src.includes('opgate') ||
    tags.some(t => t.startsWith('stuck-sweep') || t.startsWith('recovery-for:') || t.startsWith('wake-')) ||
    sum.includes('undelivered-wake') || sum.includes('stalled-after-claim') || sum.includes('stuck-sweep');
}

function getSeparatedFindingsForSeat(ctx, seatId) {
  const { intelligence, focusedDiagnosisSeatId, focusedDiagnosisFindingId } = ctx;
  if (!seatId) return { seatFindings: [], fleetFindings: [] };
  const all = (intelligence && Array.isArray(intelligence.allFindings))
    ? intelligence.allFindings
    : [];
  const { seatFindings, fleetFindings } = splitSeatAndFleetFindings(all, seatId);
  if (focusedDiagnosisFindingId && focusedDiagnosisSeatId === seatId) {
    const idx = seatFindings.findIndex(f => f.id === focusedDiagnosisFindingId);
    if (idx > 0) {
      const [hit] = seatFindings.splice(idx, 1);
      seatFindings.unshift(hit);
    }
  }
  return { seatFindings, fleetFindings };
}

function getActiveFindingsForSeat(ctx, seatId) {
  return getSeparatedFindingsForSeat(ctx, seatId).seatFindings;
}

function renderFleetSignalHintHtml(ctx, fleetFindings) {
  const { td, escapeHtml } = ctx;
  if (!Array.isArray(fleetFindings) || fleetFindings.length === 0) return '';
  const top = fleetFindings[0];
  const isHygiene = Boolean(top.actionPlan && (top.actionPlan.kind === 'open_hygiene_crash_cart' || top.actionPlan.actionId === 'hygiene-plan-queue'));
  const clickAttr = isHygiene
    ? `data-action-id="open_hygiene_plan" data-transport="hygiene_modal" onclick="dispatchOntologyAction(this)"`
    : `onclick="openFleetAdvisorModal('findings')"`;
  return `
    <div class="insp-fleet-hint-row">
      <span class="insp-fleet-hint-text" title="${escapeHtml(top.summary || top.title || '')}">
        <b>${escapeHtml(td('insp.fleetHintPrefix'))}</b> ${escapeHtml(top.shortTitle || top.title || '')}
      </span>
      <button type="button" class="action-pill insp-fleet-hint-btn" ${clickAttr}>${escapeHtml(td('insp.fleetHintOpen'))}</button>
    </div>
  `;
}

export function renderSeatDiagnosisHtml(ctx, agent) {
  const {
    openQueue, deckLang, td, escapeHtml, shortSeat, focusedDiagnosisSeatId,
    focusedDiagnosisUntil, renderEvaluatorVerdictCardHtml, isEvalRunning
  } = ctx;
  if (!agent || !agent.id) return '';
  const { seatFindings: findings, fleetFindings } = getSeparatedFindingsForSeat(ctx, agent.id);
  const relevantFleetFindings = fleetFindings.filter(f =>
    Array.isArray(f?.metrics?.affectedSeats) && f.metrics.affectedSeats.includes(agent.id)
  );
  const fleetHintHtml = renderFleetSignalHintHtml(ctx, relevantFleetFindings);
  if (agent.state === 'urgent' && !findings.some(f => f && f.severity === 'p0_urgent')) {
    const sName = shortSeat(agent.id);
    findings.unshift({
      id: `live-hitl-${agent.id}`,
      detectorId: 'topology.live_blocker',
      severity: 'p0_urgent',
      title: deckLang === 'en'
        ? `🚨 ${sName} is waiting for human confirmation (HITL)`
        : `🚨 ${sName} ждёт подтверждения человека (HITL)`,
      summary: formatHitlWaitLabel(agent.needsInputReason, agent.needsInputCommand, deckLang),
      remediation: deckLang === 'en'
        ? 'Click "Resolve HITL prompt" to inspect the full terminal context, review AI risk, and pick an option.'
        : 'Нажмите «Ответить на запрос (HITL)», проверьте контекст в широком терминале и выберите вариант ответа.',
      actionPlan: { kind: 'open_modal', seatTarget: agent.id }
    });
  }
  const evalVerdictHtml = renderEvaluatorVerdictCardHtml('seat', agent.id);
  const s1Busy = isEvalRunning('seat', agent.id, 'system1');
  const s2Busy = isEvalRunning('seat', agent.id, 'system2');
  const evalTriggersHtml = `
    <span class="eval-inline-triggers">
      <button type="button" class="eval-mini-btn" data-eval-seat="${escapeHtml(agent.id)}" ${s1Busy ? 'disabled' : ''} title="${escapeHtml(td('eval.btnS1Tip'))}" onclick="runAiEvaluation('seat', this.getAttribute('data-eval-seat'), 'system1')">${s1Busy ? '⏳ S1' : escapeHtml(td('eval.btnS1Full'))}</button>
      <button type="button" class="eval-mini-btn is-s2" data-eval-seat="${escapeHtml(agent.id)}" ${s2Busy ? 'disabled' : ''} title="${escapeHtml(td('eval.btnS2Tip'))}" onclick="runAiEvaluation('seat', this.getAttribute('data-eval-seat'), 'system2')">${s2Busy ? '⏳ S2' : escapeHtml(td('eval.btnS2Full'))}</button>
      <button type="button" class="eval-mini-btn" style="border-color:rgba(148,163,184,0.3); color:#94a3b8; background:transparent;" title="${escapeHtml(td('eval.configureBtn'))}" onclick="openGuardrailsModal('evaluator')">⚙️</button>
    </span>
  `;
  const evalDetailsHtml = `
    <details class="diag-ai-details"${s1Busy || s2Busy ? ' open' : ''}>
      <summary class="diag-ai-summary" title="${escapeHtml(td('eval.detailsSummaryTip'))}">${escapeHtml(td('eval.detailsSummary'))}</summary>
      <div class="diag-ai-body">${evalTriggersHtml}</div>
    </details>
  `;
  if (findings.length === 0) {
    const isEvalActive = Boolean(s1Busy || s2Busy || evalVerdictHtml);
    return `
      <div class="eval-bar-row${isEvalActive ? '' : ' is-quiet-inline'}" id="inspEvalMiniBar">
        ${evalDetailsHtml}
      </div>
      ${evalVerdictHtml}
      ${fleetHintHtml}
    `;
  }

  const primary = findings[0];
  const extras = findings.slice(1, 3);
  const sevClass = primary.severity === 'p0_urgent' ? 'is-p0' : (primary.severity === 'p1_high' ? 'is-p1' : 'is-p2');
  const sevBadge = primary.severity === 'p0_urgent' ? 'P0' : (primary.severity === 'p1_high' ? 'P1' : 'P2');
  const isSpotlight = focusedDiagnosisSeatId === agent.id && Date.now() <= focusedDiagnosisUntil;

  // Collect concrete pending/open tasks for this seat so the operator sees WHAT is actually waiting
  let samples = Array.isArray(primary.metrics && primary.metrics.pendingSamples)
    ? primary.metrics.pendingSamples
    : [];
  let totalPending = Number(primary.metrics && primary.metrics.pendingCount) || samples.length;
  let noiseCount = Number(primary.metrics && primary.metrics.noisePendingCount) || 0;

  if (samples.length === 0 && Array.isArray(openQueue) && openQueue.length > 0) {
    const forSeat = openQueue.filter(q => q.destinationSession === agent.id && q.state !== 'done' && q.state !== 'terminal');
    const realRows = [];
    for (const q of forSeat) {
      if (isNoiseQueueItemUi(q)) {
        noiseCount++;
        continue;
      }
      const slice = ((q.tags || []).find(t => typeof t === 'string' && t.startsWith('slice:')) || '').replace(/^slice:/, '');
      realRows.push({
        from: q.sourceSession || '',
        slice,
        summary: String(q.summary || q.title || '').trim().slice(0, 120),
        state: q.state || 'pending'
      });
    }
    if (realRows.length > 0 && (primary.detectorId === 'topology.bottleneck' || primary.detectorId === 'topology.live_blocker' || primary.detectorId === 'parked_seat')) {
      samples = realRows.slice(0, 3);
      totalPending = realRows.length;
    }
  }

  const maxDiagSamples = agent.state === 'urgent' ? 2 : 3;
  const queueBoxHtml = (samples.length > 0 || noiseCount > 0) ? `
    <div class="diag-queue-box">
      <div class="diag-queue-head">
        <span>📦 ${escapeHtml(td('diag.queueWaiting'))} ${totalPending > 0 ? `<b>${totalPending}</b>` : '0'}</span>
        ${noiseCount > 0 ? `<span style="color:#94a3b8;">${escapeHtml(td('diag.noiseNote', { n: noiseCount }))}</span>` : ''}
      </div>
      ${samples.slice(0, maxDiagSamples).map(item => `
        <div class="diag-queue-row">
          ${item.slice ? `<span style="color:var(--cyan); font-weight:700;">${escapeHtml(item.slice)}</span> · ` : ''}
          <span style="color:#94a3b8;">${escapeHtml(shortSeat(item.from || ''))}</span>
          ${item.summary ? ` — ${escapeHtml(item.summary)}` : ''}
        </div>
      `).join('')}
      ${totalPending > maxDiagSamples ? `<div style="font-family:var(--font-mono); font-size:9.5px; color:#64748b;">${escapeHtml(td('diag.moreTasks', { n: totalPending - maxDiagSamples }))}</div>` : ''}
    </div>
  ` : '';

  // Remediation guidance text
  const fallbackRemediation = agent.shellExited
    ? (deckLang === 'en'
        ? `Agent exited to bare shell — restart the seat with ${buildSeatRelaunchCommand(agent.id, 'shell exited')}.`
        : `Агент вышел в shell — перезапустите сиденье командой ${buildSeatRelaunchCommand(agent.id, 'shell exited')}.`)
    : (primary.detectorId === 'topology.bottleneck' || primary.detectorId === 'topology.live_blocker' || primary.detectorId === 'parked_seat')
      ? (deckLang === 'en'
          ? 'Click "Process queue" to send an explicit instruction (empty Enter on an idle prompt does nothing), or inspect tasks on Gantt.'
          : 'Нажмите «Разобрать очередь», чтобы отправить агенту явную задачу проверить rig queue list --owned (пустой Enter на чистом промпте не запускает работу), либо откройте Гант.')
      : '';
  const remediationText = primary.remediation || fallbackRemediation;

  const inlineHitlScreen = agent.state === 'urgent'
    ? ((ctx.lastScreenBySeat && ctx.lastScreenBySeat[agent.id]) || (agent.id === ctx.selectedAgentId ? ctx.liveScreenCapture : '') || '')
    : '';
  const inlineHitlHtml = inlineHitlScreen
    ? renderInteractivePromptOptionsHtml(ctx, agent.id, inlineHitlScreen, 'cmdSendStatus')
    : '';
  const hasInlineHitlOptions = Boolean(inlineHitlHtml && inlineHitlHtml.includes('triggerPromptOption'));
  const inlineHitlBlockHtml = inlineHitlHtml
    ? `<div class="diag-inline-hitl" id="inspDiagInlineHitl">${inlineHitlHtml}</div>`
    : '';

  // Build actionable 1-click buttons (skip useless select_seat since we are already on this seat!)
  const actionBtns = [];
  const seenActionIds = new Set();
  const pushAction = (desc, extraStyle = '', extraClass = '') => {
    if (!desc || !desc.id || seenActionIds.has(desc.id)) return;
    seenActionIds.add(desc.id);
    const opts = { statusElId: 'cmdSendStatus', style: extraStyle };
    if (extraClass) opts.className = extraClass;
    actionBtns.push(renderOntologyActionBtn(ctx, desc, opts));
  };

  const resolvedPrimary = primary.actionPlan ? resolveActionFromFinding(primary.actionPlan, agent) : null;
  if (resolvedPrimary && resolvedPrimary.transport !== 'select_seat') {
    if (agent.state === 'urgent' && resolvedPrimary.transport === 'modal_terminal') {
      // v3.14.1: Avoid duplicating TMUX entry points when inline HITL options are active;
      // the single unified Terminal (80 lines) disclosure below hosts inline TMUX + 80-line modal expand.
      if (!hasInlineHitlOptions) {
        pushAction({ ...resolvedPrimary, label: td('diag.resolveHitlBtn') }, '', 'action-pill diag-hitl-primary');
      }
    } else {
      pushAction(resolvedPrimary);
    }
  }

  const isQueueOrParkedIssue =
    primary.detectorId === 'topology.bottleneck' ||
    primary.detectorId === 'topology.live_blocker' ||
    primary.detectorId === 'parked_seat';

  if (isQueueOrParkedIssue && !agent.shellExited && agent.state !== 'urgent') {
    pushAction(
      buildNudgeQueueAction(agent.id, deckLang, {
        label: td('diag.nudgeQueueBtn'),
        title: td('diag.nudgeQueueTip')
      }),
      'border-color:rgba(0,255,157,0.55); color:#6ee7b7; background:rgba(0,255,157,0.12);'
    );

    pushAction({
      id: 'open_diag_gantt',
      transport: 'gantt_slice',
      seatId: agent.id,
      payload: (primary.metrics && primary.metrics.affectedSlices && primary.metrics.affectedSlices[0]) || '',
      label: td('diag.openGanttBtn'),
      title: td('diag.openGanttBtn'),
      tone: 'default'
    });

    pushAction({
      id: 'copy_queue_cmd',
      transport: 'clipboard',
      seatId: agent.id,
      payload: 'rig queue list --owned',
      label: td('cmd.copyCommand'),
      title: 'rig queue list --owned',
      tone: 'default'
    });
  }

  // Dark Cockpit Subtraction: when inline HITL is active, the CTX thermal bar + /compact button
  // already sit directly below this card — suppress duplicate context_saturation text inside HITL.
  const visibleExtras = hasInlineHitlOptions
    ? extras.filter(ex => !/context[_.]saturation|ctx[_.]hot/i.test(String(ex?.detectorId || '')))
    : extras;
  const extrasHtml = visibleExtras.length > 0 ? `
    <div class="diag-extra-row">
      <div style="font-family:var(--font-mono); font-size:9.5px; color:#94a3b8; font-weight:700;">${escapeHtml(td('diag.moreFindings', { n: visibleExtras.length }))}:</div>
      ${visibleExtras.map(ex => `
        <div style="font-size:10.5px; color:#cbd5e1;">• <b>${escapeHtml(ex.title || '')}</b>${ex.summary ? ` — ${escapeHtml(String(ex.summary).slice(0, 120))}` : ''}</div>
      `).join('')}
    </div>
  ` : '';

  const useCompactUtilityRow = hasInlineHitlOptions && actionBtns.length <= 1 && !s1Busy && !s2Busy;
  const actionsAndEvalHtml = useCompactUtilityRow
    ? `<div class="diag-utility-row${actionBtns.length === 0 ? ' is-eval-only' : ''}">${actionBtns[0] || ''}${evalDetailsHtml}</div>`
    : `${actionBtns.length > 0 ? `<div class="diag-actions">${actionBtns.join('')}</div>` : ''}${evalDetailsHtml}`;

  return `
    <div class="seat-diagnosis-card ${sevClass}${hasInlineHitlOptions ? ' is-inline-hitl-compact' : ''} ${isSpotlight ? 'is-spotlight' : ''}" id="seatDiagnosisCard">
      ${hasInlineHitlOptions ? '' : `<div class="diag-kicker"><span>${sevBadge} • ${escapeHtml(td('diag.header'))}</span></div><div class="diag-title">${escapeHtml(primary.title || '')}</div>`}
      ${primary.summary && !hasInlineHitlOptions ? `<div class="diag-summary">${escapeHtml(primary.summary)}</div>` : ''}
      ${inlineHitlBlockHtml}
      ${queueBoxHtml}
      ${remediationText && !inlineHitlHtml ? `<div class="diag-remediation"><b style="color:var(--cyan);">${escapeHtml(td('diag.whatToDo'))}</b> ${escapeHtml(remediationText)}</div>` : ''}
      ${actionsAndEvalHtml}
      ${evalVerdictHtml}
      ${extrasHtml}
      ${fleetHintHtml}
    </div>
  `;
}

function formatSeatUsageMeta(agent, deckLang) {
  const u = agent && agent.usage;
  if (!u || !u.totalTokens) return '';
  return ` • 💰 ~$${u.estUsd.toFixed(2)} (${formatTokensShort(u.totalTokens)} tok, ${u.cachedPct}% ${deckLang === 'en' ? 'cached' : 'кэш'})`;
}

function formatAgentHarnessLabel(ctx, agent) {
  const { lastScreenBySeat, liveScreenCapture, selectedAgentId } = ctx;
  if (!agent) return '';
  if (agent.operationalState === 'disconnected' || agent.state === 'unknown') return '';
  let harness = String(agent.detectedHarness || agent.harness || 'agent').trim();
  let model = String(agent.model || '').trim();
  if (!model || model === 'terminal' || harness === 'terminal') {
    const scr = (lastScreenBySeat && lastScreenBySeat[agent.id]) || (agent.id === selectedAgentId ? liveScreenCapture : '');
    if (scr) {
      const cls = classifyTerminalScreen(scr, harness);
      if (cls && cls.harness && cls.harness !== 'generic' && (harness === 'terminal' || harness === 'generic')) {
        harness = cls.harness === 'antigravity' ? 'agy' : cls.harness;
      }
      if (cls && cls.detectedModel && (!model || model === 'terminal' || model === harness)) {
        model = cls.detectedModel;
      }
    }
  }
  if (harness === 'antigravity') harness = 'agy';
  if (!model || model === 'terminal' || model === harness) return harness;
  return `${harness} • ${model}`;
}

// Follow output only while the reader is at the bottom. A blocking prompt must be visible
// even when the capture is unchanged (for example, after opening a collapsed panel).
export function updateTerminalScreen(box, text, followThreshold = 45, updateControls) {
  if (!box) return;
  const changed = box.textContent !== text;
  const oldHeight = box.clientHeight;
  const wasFollowing = box.scrollHeight - box.scrollTop - oldHeight < followThreshold;
  if (changed) box.textContent = text;
  // The modal controls share the available height with this scroll box.
  updateControls?.();
  const follow = wasFollowing && (changed || (updateControls && oldHeight !== box.clientHeight));
  if (follow || detectLiveHitlPrompt(text).blocked) box.scrollTop = box.scrollHeight;
}

export function renderExecutiveVerdictHtml(ctx, agent, model) {
  const { td, escapeHtml, shortSeat } = ctx;
  if (!agent || !model || !model.verdict) return '';
  const { verdict, truth } = model;
  const toneCls = verdict.tone === 'urgent' ? 'is-urgent' : (verdict.tone === 'warning' ? 'is-warning' : 'is-calm');
  const blockingHtml = Array.isArray(verdict.blockingSeats) && verdict.blockingSeats.length > 0
    ? `<span class="insp-verdict-blocking-lbl">${escapeHtml(td('insp.impactBlocking'))}</span> ${verdict.blockingSeats.slice(0, 4).map(sid =>
        `<button type="button" class="insp-seat-pivot-chip" data-seat="${escapeHtml(sid)}" onclick="pivotInspectorSeat(this.getAttribute('data-seat'))">${escapeHtml(shortSeat(sid))}</button>`
      ).join(' ')}`
    : `<span style="color:#94a3b8;">${escapeHtml(td('insp.impactNone'))}</span>`;

  const rec = truth && truth.recovery ? truth.recovery : null;
  const renderStep = (num, label, st) => {
    const cls = st === 'done' ? 'is-done' : (st === 'warn_new' || st === 'fail' ? 'is-warn' : 'is-pending');
    const sym = st === 'done' ? '✓' : (st === 'warn_new' || st === 'fail' ? '!' : '○');
    return `<span class="insp-rec-step ${cls}"><span class="insp-rec-dot">${sym}</span><span>${num}. ${escapeHtml(label)}</span></span>`;
  };
  const recoveryHtml = rec ? `
    <div class="insp-recovery-stepper" id="inspRecoveryStepper">
      <div class="insp-recovery-title">${escapeHtml(td('insp.recTitle'))}</div>
      <div class="insp-recovery-grid">
        ${renderStep(1, td('insp.recS1'), rec.processStarted)}
        ${renderStep(2, td('insp.recS2'), rec.agentReady)}
        ${renderStep(3, rec.sessionContinuity === 'warn_new' ? td('insp.recS3New') : td('insp.recS3Ok'), rec.sessionContinuity)}
        ${renderStep(4, td('insp.recS4'), rec.obligationsRebound)}
      </div>
      ${rec.sessionContinuity === 'warn_new' ? `<div class="insp-recovery-warn">${escapeHtml(td('insp.recWarnNew'))}</div>` : ''}
    </div>
  ` : '';

  const ctxHotCalmHtml = (typeof agent.ctxPct === 'number' && agent.ctxPct >= 75 && !agent.schemaDrift && agent.state === 'working')
    ? `<div class="insp-ctx-calm-hint">${escapeHtml(td('insp.ctxHotCalmHint'))}</div>`
    : '';

  const hasBlockers = Array.isArray(verdict.blockingSeats) && verdict.blockingSeats.length > 0;
  // Dark Cockpit: collapse calm nominal "Do not intervene" verdicts so live TMUX gets priority vertical space.
  if (verdict.tone === 'calm' && verdict.doNotIntervene && !rec && !ctxHotCalmHtml) {
    if (!hasBlockers) {
      return `
        <div class="insp-verdict-card is-calm is-compact-nominal" id="inspExecutiveVerdictCard" title="${escapeHtml(verdict.now)}">
          <span class="insp-verdict-compact-dot" aria-hidden="true">●</span>
          <span class="insp-verdict-val is-calm-decision">${escapeHtml(verdict.decision)}</span>
        </div>
      `;
    }
    return `
      <div class="insp-verdict-card is-calm is-compact-blocking" id="inspExecutiveVerdictCard" title="${escapeHtml(verdict.now)}">
        <div class="insp-verdict-row">
          <span class="insp-verdict-lbl">${escapeHtml(td('insp.verdictImpact'))}</span>
          <span class="insp-verdict-val">${blockingHtml}</span>
        </div>
        <div class="insp-verdict-row">
          <span class="insp-verdict-lbl">${escapeHtml(td('insp.verdictDecision'))}</span>
          <span class="insp-verdict-val is-calm-decision">${escapeHtml(verdict.decision)}</span>
        </div>
      </div>
    `;
  }

  return `
    ${recoveryHtml}
    <div class="insp-verdict-card ${toneCls}" id="inspExecutiveVerdictCard">
      <div class="insp-verdict-row">
        <span class="insp-verdict-lbl">${escapeHtml(td('insp.verdictNow'))}</span>
        <span class="insp-verdict-val is-strong">${escapeHtml(verdict.now)}</span>
      </div>
      <div class="insp-verdict-row">
        <span class="insp-verdict-lbl">${escapeHtml(td('insp.verdictImpact'))}</span>
        <span class="insp-verdict-val">${blockingHtml}</span>
      </div>
      <div class="insp-verdict-row">
        <span class="insp-verdict-lbl">${escapeHtml(td('insp.verdictDecision'))}</span>
        <span class="insp-verdict-val ${verdict.doNotIntervene ? 'is-calm-decision' : ''}">${escapeHtml(verdict.decision)}</span>
      </div>
      ${ctxHotCalmHtml}
    </div>
  `;
}

export function renderCatchUpHtml(ctx, agent, events) {
  const { td, escapeHtml, inspectorCatchupOpen } = ctx;
  if (!agent || !Array.isArray(events) || events.length === 0) return '';
  return `
    <details class="insp-catchup-disclosure" ${inspectorCatchupOpen ? 'open' : ''} ontoggle="setInspectorCatchupOpen(this.open)">
      <summary class="insp-catchup-summary">
        <span>${escapeHtml(td('insp.catchupTitle'))} (${events.length})</span>
        <span style="font-size:10px; color:#64748b;">▾</span>
      </summary>
      <div class="insp-catchup-body">
        ${events.map(ev => `
          <div class="insp-catchup-row">
            ${ev.time ? `<span class="insp-catchup-time">${escapeHtml(ev.time)}</span>` : ''}
            <span class="insp-catchup-text">${escapeHtml(ev.text)}</span>
          </div>
        `).join('')}
      </div>
    </details>
  `;
}

function buildSeatInspectorModel(ctx, agent, screenText) {
  const {
    isLive, ontologySnapshot, queueItems, openQueue, ganttRows, deckLang,
    resolveSeatIdByShort, tmuxStreamConnected, tmuxStreamSeat, formatEnvelopeClock, shortSeat
  } = ctx;
  const activeHit = (isLive && ontologySnapshot && agent)
    ? getSeatActiveObligation(ontologySnapshot, agent.id)
    : null;
  const activeObligation = activeHit && activeHit.primary ? activeHit.primary : null;
  const blastRadius = computeBlastRadius(agent, queueItems, openQueue, resolveSeatIdByShort);
  const { seatFindings, fleetFindings } = getSeparatedFindingsForSeat(ctx, agent ? agent.id : '');
  const captureMeta = ctx.captureMetaBySeat && agent ? ctx.captureMetaBySeat[agent.id] : null;
  const captureAgeSec = captureMeta && Number.isFinite(captureMeta.capturedAtMs)
    ? Math.max(0, Math.floor((Date.now() - captureMeta.capturedAtMs) / 1000))
    : null;
  const lifecycleState = classifyInspectorLifecycleState(agent, {
    telemetryOffline: Boolean(ctx.telemetryOffline),
    blastRadius,
    activeObligation
  });
  const truth = buildSeatTruthEvidence(agent, {
    lang: deckLang,
    screenText,
    telemetryOffline: Boolean(ctx.telemetryOffline),
    tmuxStreamConnected: Boolean(tmuxStreamConnected),
    tmuxStreamSeat: tmuxStreamSeat || '',
    captureAgeSec,
    activeObligation
  });
  const verdict = buildExecutiveVerdict(agent, {
    lang: deckLang,
    lifecycleState,
    blastRadius,
    truth,
    seatFindings,
    fleetFindings,
    activeObligation
  });
  const actionRecords = ontologySnapshot && agent ? getActionRecordsForSeat(ontologySnapshot, agent.id, 3) : [];
  const catchupEvents = buildInspectorCatchUpEvents(agent, {
    lang: deckLang,
    ganttRows,
    actionRecords,
    blastRadius,
    formatClock: formatEnvelopeClock || ((ts) => (ts ? new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '')),
    shortSeat
  });
  return { lifecycleState, blastRadius, truth, verdict, seatFindings, fleetFindings, catchupEvents };
}

function renderStickyInspectorChrome(document, ctx, agent, model, meta) {
  const {
    td, escapeHtml, shortSeat, getNodeDisplayTitle, formatRoleForRig, CMD_COPY_LABEL_HTML,
    inspectorLens = 'agent', inspectorTruthOpen = false, inspectorBackStack = [],
    readOnlyMode = false, telemetryOffline = false
  } = ctx;
  const backBtn = document.getElementById('btnInspBackSeat');
  const backLbl = document.getElementById('inspBackSeatLabel');
  if (backBtn) {
    const prevId = Array.isArray(inspectorBackStack) && inspectorBackStack.length > 0
      ? inspectorBackStack[inspectorBackStack.length - 1]
      : '';
    if (prevId) {
      backBtn.hidden = false;
      backBtn.title = td('insp.backTip');
      if (backLbl) backLbl.textContent = shortSeat(prevId);
    } else {
      backBtn.hidden = true;
    }
  }

  const stickySummaryEl = document.getElementById('inspStickySeatSummary');
  if (stickySummaryEl && agent) {
    const rigSlug = extractSeatRig(agent.id);
    const shortDisplay = String(agent.id || '').includes('@')
      ? String(agent.id).split('@')[0]
      : (shortSeat(agent.id) || getNodeDisplayTitle(agent));
    const stateToneCls = model.lifecycleState === 'working'
      ? 'is-working'
      : model.lifecycleState === 'idle'
        ? 'is-idle'
        : (model.lifecycleState === 'waiting_human' || model.lifecycleState === 'blind' ? 'is-urgent' : 'is-warn');
    const proofChip = (lbl, proof) => {
      const cls = proof.status === 'ok' ? 'is-ok' : (proof.status === 'fail' ? 'is-fail' : 'is-warn');
      const sym = proof.status === 'ok' ? '✓' : (proof.status === 'fail' ? '✕' : '!');
      return `<span class="insp-proof-chip ${cls}" title="${escapeHtml(proof.detail)}"><span>${sym}</span><span>${escapeHtml(lbl)}</span></span>`;
    };
    const allTruthOk = ['seat', 'process', 'session', 'telemetry'].every(k => model.truth[k]?.status === 'ok');
    const compactTruthPillHtml = (allTruthOk && !inspectorTruthOpen)
      ? `<button type="button" class="insp-truth-bar-btn is-nominal-compact" onclick="toggleInspectorTruth()" aria-expanded="false" title="${escapeHtml(td('insp.proofAllOkTip'))}">✓ ${escapeHtml(td('insp.proofAllOk'))} <span class="insp-truth-caret">▾</span></button>`
      : '';
    const expandedTruthRowHtml = (!allTruthOk || inspectorTruthOpen)
      ? `<button type="button" class="insp-truth-bar-btn" onclick="toggleInspectorTruth()" aria-expanded="${inspectorTruthOpen ? 'true' : 'false'}">
          <span class="insp-truth-chips">
            ${proofChip(td('insp.proofSeat'), model.truth.seat)}
            ${proofChip(td('insp.proofProc'), model.truth.process)}
            ${proofChip(td('insp.proofSess'), model.truth.session)}
            ${proofChip(td('insp.proofTelem'), model.truth.telemetry)}
          </span>
          <span class="insp-truth-caret">${inspectorTruthOpen ? '▴' : '▾'}</span>
        </button>`
      : '';
    const stickyHtml = `
      <div class="insp-sticky-card">
        <div class="insp-sticky-top">
          <div class="insp-sticky-id">
            <div class="insp-sticky-name-row" title="${escapeHtml(agent.id)}">
              <span class="insp-sticky-short">${escapeHtml(shortDisplay)}</span>
              ${formatRoleForRig(agent.role) ? `<span class="insp-sticky-role">${escapeHtml(formatRoleForRig(agent.role))}</span>` : ''}
            </div>
          </div>
          <div class="insp-sticky-actions">
            <button type="button" class="action-pill insp-copy-attach-btn" style="padding:3px 8px; font-size:10px; min-height:24px;" data-seat="${escapeHtml(agent.id)}" data-cmd="${escapeHtml(meta.attachCmd)}" title="${escapeHtml(meta.attachCmd)}" onclick="attachSeatInTerminal(this.getAttribute('data-seat'), this.getAttribute('data-cmd'))">${escapeHtml(meta.attachBtnLabel)}</button>
            ${meta.isSwarmSeat ? '' : `<button type="button" class="env-copy-btn" style="min-height:24px; padding:2px 6px;" title="${escapeHtml(meta.attachCmd)}" data-cmd="${escapeHtml(meta.attachCmd)}" onclick="copyCmd(this.getAttribute('data-cmd'))">${CMD_COPY_LABEL_HTML}</button>`}
          </div>
        </div>
        <div class="insp-sticky-state-row">
          <span class="insp-honest-state-pill ${stateToneCls}">${escapeHtml(td('insp.state.' + model.lifecycleState))}</span>
          <span class="insp-sticky-meta-right">
            <span class="insp-sticky-harness" title="${escapeHtml(meta.harnessLabel)}">${escapeHtml(meta.harnessLabel)}</span>
            ${meta.lastActStr ? `<span class="insp-sticky-clock">${escapeHtml(meta.lastActStr)}</span>` : ''}
            ${compactTruthPillHtml}
          </span>
        </div>
        ${expandedTruthRowHtml}
        ${inspectorTruthOpen ? `
          <div class="insp-truth-drawer">
            <div class="insp-truth-explain">${escapeHtml(td('insp.truthExplain'))}</div>
            <div><b>${escapeHtml(td('insp.proofSeat'))}:</b> ${escapeHtml(model.truth.seat.detail)}</div>
            <div><b>${escapeHtml(td('insp.proofProc'))}:</b> ${escapeHtml(model.truth.process.detail)}</div>
            <div><b>${escapeHtml(td('insp.proofSess'))}:</b> ${escapeHtml(model.truth.session.detail)}</div>
            <div><b>${escapeHtml(td('insp.proofTelem'))}:</b> ${escapeHtml(model.truth.telemetry.detail)}</div>
          </div>
        ` : ''}
      </div>
    `;
    if (stickySummaryEl.__lastHtml !== stickyHtml) {
      stickySummaryEl.innerHTML = stickyHtml;
      stickySummaryEl.__lastHtml = stickyHtml;
    }
  }

  const connEl = document.getElementById('inspConnectionBanner');
  if (connEl) {
    if (telemetryOffline) {
      connEl.hidden = false;
      connEl.className = 'insp-conn-banner is-offline';
      connEl.textContent = td('insp.offlineBanner');
    } else {
      connEl.hidden = true;
    }
  }

  const lensBarEl = document.getElementById('inspLensBar');
  if (lensBarEl) {
    const activeLens = ['agent', 'queue', 'qa'].includes(inspectorLens) ? inspectorLens : 'agent';
    const hasAgentAlert = Boolean(agent && (agent.state === 'urgent' || model.truth.recovery || model.seatFindings.some(f => f.severity === 'p0_urgent')));
    const lensHtml = [
      { id: 'agent', label: td('insp.lensAgent'), badge: hasAgentAlert ? '!' : '', alert: hasAgentAlert },
      { id: 'queue', label: td('insp.lensQueue'), badge: `${meta.queueSeatCount}/${meta.queueTotalCount}`, alert: false },
      { id: 'qa', label: td('insp.lensQa'), badge: `${meta.qaRigCount}`, alert: false }
    ].map(l => `
      <button type="button" role="tab" aria-selected="${activeLens === l.id ? 'true' : 'false'}" class="insp-lens-btn ${activeLens === l.id ? 'is-active' : ''}" data-lens="${l.id}" onclick="setInspectorLens('${l.id}')">
        <span>${escapeHtml(l.label)}</span>
        ${l.badge ? `<span class="insp-lens-badge ${l.alert ? 'is-alert' : ''}">${escapeHtml(l.badge)}</span>` : ''}
      </button>
    `).join('');
    if (lensBarEl.__lastHtml !== lensHtml) {
      lensBarEl.innerHTML = lensHtml;
      lensBarEl.__lastHtml = lensHtml;
    }
    for (const [paneId, key] of [['inspLensAgent', 'agent'], ['inspLensQueue', 'queue'], ['inspLensQa', 'qa']]) {
      const pEl = document.getElementById(paneId);
      if (pEl) {
        const show = activeLens === key;
        pEl.hidden = !show;
        pEl.classList?.toggle('is-active', show);
      }
    }
  }
}

export function renderInspectorAndScorecards(document, ctx, flashHighlight = false) {
  const {
    agents, queueItems, ganttRows, showAllQueuePackets, deckLang, td, escapeHtml, shortSeat,
    getNodeDisplayTitle, ageLabel, activeInspectorTab, lastScreenBySeat, liveScreenCapture,
    selectedAgentId, getControlLockAttrs, CMD_COPY_LABEL_HTML, renderStateIndicatorHtml,
    formatRoleForRig, tmuxStreamConnected, tmuxStreamSeat, autoFollow, inspectorRefOpen,
    currentRigFilter, expandedQueueEnvelopes, formatEnvelopeClock, resolveSeatIdByShort
  } = ctx;
  const agent = agents.find(a => a.id === selectedAgentId) || agents[0];
  if (!agent) {
    const emptyText = td('startup.empty');
    const unknownText = td('startup.state.unknown');
    const box = document.getElementById('nodeInspector');
    if (box) box.textContent = emptyText;
    const badge = document.getElementById('selectedNodeHeaderBadge');
    if (badge) badge.textContent = emptyText;
    const stickyEl = document.getElementById('inspStickySeatSummary');
    if (stickyEl) { stickyEl.innerHTML = ''; stickyEl.__lastHtml = ''; }
    const lensBarEl = document.getElementById('inspLensBar');
    if (lensBarEl) { lensBarEl.innerHTML = ''; lensBarEl.__lastHtml = ''; }
    const backRowEl = document.getElementById('inspBackRow');
    if (backRowEl) backRowEl.hidden = true;
    for (const id of ['coderScorecards', 'queuePacketsList', 'tmuxScreenBox', 'queueCountBadge']) {
      const el = document.getElementById(id);
      if (el) el.textContent = unknownText;
    }
    return;
  }
  const thermal = getContextThermal(agent.ctxPct, agent.ctxWindowSize);
  const box = document.getElementById('nodeInspector');
  const headerBadge = document.getElementById('selectedNodeHeaderBadge');
  if (headerBadge) {
    headerBadge.textContent = ctx.useStickyInspectorChrome
      ? `@${extractSeatRig(agent.id) || getNodeDisplayTitle(agent)}`
      : `◎ ${td('insp.selected', { name: getNodeDisplayTitle(agent).toUpperCase() })}`;
    headerBadge.style.color = ctx.useStickyInspectorChrome ? '#94a3b8' : '#7dd3fc';
    headerBadge.style.borderColor = ctx.useStickyInspectorChrome ? 'rgba(148, 163, 184, 0.28)' : 'rgba(0, 240, 255, 0.55)';
    headerBadge.style.background = ctx.useStickyInspectorChrome ? 'rgba(15, 23, 42, 0.7)' : 'rgba(0, 240, 255, 0.1)';
  }

  const lastActStr = agent.lastActivityAt
    ? new Date(agent.lastActivityAt).toLocaleTimeString('ru-RU')
    : agent.state === 'unknown' || agent.hasLivePane === false ? '' : (ctx.isLive === false ? 'demo' : 'live');
  const exactTokensLine = agent.ctxUsedTokens && agent.ctxWindowSize
    ? `${agent.ctxUsedTokens.toLocaleString('ru-RU')} / ${agent.ctxWindowSize.toLocaleString('ru-RU')} tok`
    : thermal.label;
  const isSwarmSeat = Boolean(agent.capabilities && agent.capabilities.canSendKeys === false && agent.capabilities.readOnlyBoard === true);
  const attachCmd = isSwarmSeat ? '/swarm board' : (agent.tmuxAttachCommand || `rig capture ${agent.id} --lines 40`);
  const showBurnInline = (typeof agent.ctxPct === 'number' && agent.ctxPct >= 60) || computeBurn(agent, deckLang).perHour > 0;
  const contextLabel = agent.schemaDrift ? td('drift.unknownMetrics')
    : Number.isFinite(agent.retainedCtxPct) ? td('insp.retainedContext', { pct: agent.retainedCtxPct })
    : thermal.label + (showBurnInline ? ' • ' + computeBurn(agent, deckLang).label : '');
  const contextTitle = Number.isFinite(agent.retainedCtxPct) ? contextLabel : exactTokensLine;
  const quickKeysHtml = isSwarmSeat ? '' : renderHarnessQuickKeys(ctx, agent, 'cmdSendStatus');
  const diagHtmlNow = renderSeatDiagnosisHtml(ctx, agent);
  const hasTopInlineHitl = Boolean(diagHtmlNow && diagHtmlNow.includes('id="inspDiagInlineHitl"'));
  const optionsHtml = (isSwarmSeat || hasTopInlineHitl || agent.operationalState === 'disconnected')
    ? ''
    : renderInteractivePromptOptionsHtml(ctx, agent.id, lastScreenBySeat[agent.id] || '');
  const attachBtnLabel = isSwarmSeat ? td('swarm.copyBoardBtn') : td('insp.copyAttachBtn');
  const driftBadgeHtml = agent.schemaDrift
    ? `<span class="spec-drift-pill is-schema-drift" title="${escapeHtml(td('drift.schemaDriftTip'))}">⚠️ ${escapeHtml(td('drift.schemaDriftBadge'))}</span>`
    : (agent.providerDrift?.status === 'unverified_version'
        ? `<span class="spec-drift-pill is-unverified" title="${escapeHtml(td('drift.unverifiedTip'))}">ℹ️ ${escapeHtml(td('drift.unverifiedBadge'))}</span>`
        : '');
  const renderSwarmBoardBody = () => {
    const sm = agent.swarmMeta || {};
    const tail = Array.isArray(sm.boardTail) ? sm.boardTail : [];
    const metaLine = [sm.title, sm.workspaceMode ? `ws:${sm.workspaceMode}` : '', sm.boardCursor != null ? `#${sm.boardCursor}` : '']
      .filter(Boolean).join(' · ');
    const tailText = tail.length > 0
      ? tail.map(e => `[#${e.seq ?? '?'} ${e.agent || '?'}] ${e.text || ''}`).join('\n')
      : (sm.goalLine || td('swarm.emptyBoard'));
    return `${metaLine ? `${metaLine}\n${'─'.repeat(Math.min(48, Math.max(16, metaLine.length)))}\n` : ''}${tailText}`;
  };
  const screenOrSwarmTitle = isSwarmSeat ? `🐝 ${escapeHtml(td('swarm.boardTailTitle'))}` : '🖥️ TMUX';
  const screenOrSwarmText = isSwarmSeat ? renderSwarmBoardBody() : agent.operationalState === 'disconnected' ? td('insp.noTerminal') : liveScreenCapture;

  const model = buildSeatInspectorModel(ctx, agent, lastScreenBySeat[agent.id] || screenOrSwarmText || '');
  const verdictHtmlNow = renderExecutiveVerdictHtml(ctx, agent, model);
  const catchupHtmlNow = renderCatchUpHtml(ctx, agent, model.catchupEvents);
  const staleCtxSuffix = (!agent.schemaDrift && !Number.isFinite(agent.retainedCtxPct) && model.truth.staleSample)
    ? ` · ⚠ ${td('insp.ctxStaleBadge')}`
    : '';
  const ctxLabelText = `${contextLabel}${staleCtxSuffix}`;

  // Precompute Queue & QA scope models so lens badges in Sticky Chrome are exact
  const scopedQueueInput = currentRigFilter === 'all'
    ? queueItems
    : queueItems.filter(q => seatInRigScope(currentRigFilter, q.fromId || q.from) || seatInRigScope(currentRigFilter, q.toId || q.to));
  const scopedAgentsInput = currentRigFilter === 'all'
    ? agents
    : agents.filter(a => seatInRigScope(currentRigFilter, a.id));
  const rawRequestedQScope = ctx.inspectorQueueScope || 'seat';
  const prelimScopedQ = scopeQueueEnvelopes(scopedQueueInput, {
    agent,
    scope: rawRequestedQScope,
    onlyBlocked: Boolean(ctx.inspectorQueueOnlyBlocked),
    shortSeat,
    resolveSeatIdByShort
  });
  const effectiveQScope = (!ctx.inspectorQueueScopeExplicit && rawRequestedQScope === 'seat' && prelimScopedQ.counts.seat === 0 && prelimScopedQ.counts.rig > 0)
    ? 'rig'
    : prelimScopedQ.scope;
  const scopedQ = effectiveQScope === prelimScopedQ.scope
    ? prelimScopedQ
    : scopeQueueEnvelopes(scopedQueueInput, {
        agent,
        scope: effectiveQScope,
        onlyBlocked: Boolean(ctx.inspectorQueueOnlyBlocked),
        shortSeat,
        resolveSeatIdByShort
      });
  const qaModel = classifyQaScorecards(scopedAgentsInput, {
    selectedAgent: agent,
    scope: ctx.inspectorQaScope || 'rig',
    queueItems: scopedQueueInput,
    ganttRows
  });

  if (ctx.useStickyInspectorChrome) {
    renderStickyInspectorChrome(document, ctx, agent, model, {
      attachCmd,
      attachBtnLabel,
      isSwarmSeat,
      harnessLabel: formatAgentHarnessLabel(ctx, agent),
      lastActStr,
      queueSeatCount: scopedQ.counts.seat,
      queueTotalCount: scopedQ.counts.fleet,
      qaRigCount: qaModel.rigCount || qaModel.fleetCount
    });
  }

  const existingCard = document.getElementById('inspectorBoxCard');
  const canPatchInPlace = existingCard && existingCard.dataset.seat === agent.id && !flashHighlight;
  const controlsDisabled = Boolean(ctx.readOnlyMode || ctx.telemetryOffline);
  const rawSendLockAttrs = getControlLockAttrs(buildSeatScopeKey(agent.id));
  const sendLockAttrs = controlsDisabled && !/\bdisabled\b/.test(rawSendLockAttrs) ? `${rawSendLockAttrs} disabled` : rawSendLockAttrs;
  const showInlineCompact = Boolean(
    !isSwarmSeat &&
    !agent.shellExited &&
    !agent.schemaDrift &&
    !isPiHarness(agent) &&
    typeof agent.ctxPct === 'number' &&
    agent.ctxPct >= CONTEXT_COMPACT_READY_PCT
  );
  const inlineCompactHtml = showInlineCompact
    ? renderOntologyActionBtn(ctx, {
        id: 'compact_context',
        transport: 'tmux_raw',
        seatId: agent.id,
        payload: '/compact',
        label: '⚡ /compact',
        title: deckLang === 'en'
          ? `Context ${agent.ctxPct}% — send /compact to ${agent.id}`
          : `Контекст ${agent.ctxPct}% — отправить /compact в ${agent.id}`,
        tone: agent.ctxPct >= 75 ? 'critical' : (agent.ctxPct >= 65 ? 'warn' : 'default')
      }, { statusElId: 'cmdSendStatus', style: 'padding:2px 7px; font-size:10px; min-height:22px;' })
    : '';

  const hasContextMetrics = Boolean(
    typeof agent.ctxPct === 'number' ||
    Number.isFinite(agent.retainedCtxPct) ||
    agent.schemaDrift ||
    Boolean(driftBadgeHtml) ||
    showInlineCompact ||
    model.truth.staleSample ||
    !ctx.useStickyInspectorChrome
  );

  const isHitlPriority = Boolean(agent.state === 'urgent' && hasTopInlineHitl);

  if (canPatchInPlace) {
    // --- SURGICAL IN-PLACE DOM PATCHING (Preserves input focus, text selection, scroll) ---
    existingCard.style.borderColor = '';
    existingCard.classList.toggle('is-hitl-priority', isHitlPriority);
    if (isHitlPriority) existingCard.setAttribute('data-hitl-priority', '1');
    else existingCard.removeAttribute('data-hitl-priority');
    const elCtxStrip = document.getElementById('inspContextStrip');
    if (elCtxStrip) elCtxStrip.hidden = !hasContextMetrics;

    const elAct = document.getElementById('inspValActivity');
    if (elAct) {
      const isUrg = agent.state === 'urgent';
      elAct.className = isUrg ? 'insp-act-pill is-urgent' : 'insp-act-pill';
      elAct.style.color = isUrg ? '#fecdd3' : (agent.state === 'working' ? '#6ee7b7' : '#7dd3fc');
      elAct.innerHTML = `${renderStateIndicatorHtml(agent)} <span style="font-size:10.5px; color:${isUrg ? '#ffe4e6' : '#94a3b8'}; font-weight:500;">${lastActStr ? '(' + lastActStr + ')' : ''}</span>`;
    }

    const elHarness = document.getElementById('inspValHarness');
    if (elHarness) {
      const harnessLbl = formatAgentHarnessLabel(ctx, agent);
      elHarness.hidden = !harnessLbl;
      elHarness.textContent = harnessLbl;
      elHarness.title = harnessLbl;
    }
    const elDrift = document.getElementById('inspValDriftBadge');
    if (elDrift && elDrift.getAttribute('data-cache-key') !== driftBadgeHtml) {
      elDrift.innerHTML = driftBadgeHtml;
      elDrift.setAttribute('data-cache-key', driftBadgeHtml);
    }

    const streamBadge = document.getElementById('inspTmuxStreamBadge');
    if (streamBadge) streamBadge.style.display = tmuxStreamConnected && tmuxStreamSeat === agent.id &&
      agent.operationalState !== 'disconnected' ? 'inline-flex' : 'none';

    const elCtx = document.getElementById('inspValContext');
    if (elCtx) {
      const isCritCtx = thermal.tier === 'crit' || model.truth.staleSample;
      elCtx.className = isCritCtx ? 'insp-ctx-pill is-crit' : 'insp-ctx-pill';
      elCtx.style.color = isCritCtx ? '#fde68a' : thermal.color;
      elCtx.title = contextTitle;
      elCtx.textContent = ctxLabelText;
    }

    const elCtxBar = document.getElementById('inspCtxBarFill');
    if (elCtxBar) {
      elCtxBar.style.width = `${thermal.pct}%`;
      elCtxBar.style.background = (thermal.tier === 'crit' || model.truth.staleSample) ? '#f59e0b' : thermal.color;
    }

    const elCtxCompact = document.getElementById('inspCtxQuickCompactSlot');
    if (elCtxCompact && elCtxCompact.getAttribute('data-cache-key') !== inlineCompactHtml) {
      elCtxCompact.innerHTML = inlineCompactHtml;
      elCtxCompact.setAttribute('data-cache-key', inlineCompactHtml);
    }

    const verdictRendered = isHitlPriority && verdictHtmlNow
      ? `<details class="insp-hitl-verdict-fold"><summary>${escapeHtml(td('insp.hitlVerdictFold'))}</summary>${verdictHtmlNow}</details>`
      : verdictHtmlNow;
    const elVerdict = document.getElementById('inspExecutiveVerdict');
    if (elVerdict && elVerdict.getAttribute('data-cache-key') !== verdictRendered) {
      elVerdict.innerHTML = verdictRendered;
      elVerdict.setAttribute('data-cache-key', verdictRendered);
    }

    const elCatchup = document.getElementById('inspCatchUpSlot');
    if (elCatchup && elCatchup.getAttribute('data-cache-key') !== catchupHtmlNow) {
      elCatchup.innerHTML = catchupHtmlNow;
      elCatchup.setAttribute('data-cache-key', catchupHtmlNow);
    }

    const elDiag = document.getElementById('inspSeatDiagnosis');
    if (elDiag) {
      if (elDiag.getAttribute('data-cache-key') !== diagHtmlNow) {
        elDiag.innerHTML = diagHtmlNow;
        elDiag.setAttribute('data-cache-key', diagHtmlNow);
      }
    }

    const elTask = document.getElementById('inspCurrentTask');
    if (elTask) {
      const taskHtml = renderCurrentTaskHtml(ctx, agent);
      if (elTask.getAttribute('data-cache-key') !== taskHtml) {
        elTask.innerHTML = taskHtml;
        elTask.setAttribute('data-cache-key', taskHtml);
      }
    }

    const elGit = document.getElementById('inspGitWorktree');
    if (elGit) {
      const gitHtml = renderSeatGitWorktreeHtml(ctx, agent);
      if (elGit.getAttribute('data-cache-key') !== gitHtml) {
        elGit.innerHTML = gitHtml;
        elGit.setAttribute('data-cache-key', gitHtml);
      }
    }

    const elWarnGrid = document.getElementById('inspWarningSignsGrid');
    if (elWarnGrid) {
      const warnHtml = renderWarningSignsHtml(ctx, agent);
      if (elWarnGrid.getAttribute('data-cache-key') !== warnHtml) {
        elWarnGrid.innerHTML = warnHtml;
        elWarnGrid.setAttribute('data-cache-key', warnHtml);
      }
    }

    const elQuickKeys = document.getElementById('ctrlQuickKeysBar');
    if (elQuickKeys && elQuickKeys.getAttribute('data-cache-key') !== quickKeysHtml) {
      elQuickKeys.innerHTML = quickKeysHtml;
      elQuickKeys.setAttribute('data-cache-key', quickKeysHtml);
    }

    const elCmdInput = document.getElementById('terminalCmdInput');
    if (elCmdInput) elCmdInput.disabled = controlsDisabled;

    const elTechMeta = document.getElementById('inspTechMeta');
    if (elTechMeta) {
      elTechMeta.innerHTML = `📥 ${agent.callsIn} / 📤 ${agent.callsOut} ${deckLang === 'en' ? 'calls' : 'выз'} • 📂 ${escapeHtml(agent.cwd)}${agent.assignedWorkCount ? ` • ${deckLang === 'en' ? 'Active' : 'В работе'}: ${agent.assignedWorkCount}` : ''}${escapeHtml(formatSeatUsageMeta(agent, deckLang))}`;
    }

    const elAudit = document.getElementById('inspActionAudit');
    if (elAudit) {
      const auditHtml = renderActionAuditHtml(ctx, agent.id);
      if (elAudit.getAttribute('data-cache-key') !== auditHtml) {
        elAudit.innerHTML = auditHtml;
        elAudit.setAttribute('data-cache-key', auditHtml);
      }
    }

    const elGuidance = document.getElementById('inspGuidanceBody');
    if (elGuidance) {
      const gHtml = renderGuidanceHtml(ctx, agent);
      const gKey = `${activeInspectorTab}:${gHtml}`;
      if (elGuidance.getAttribute('data-cache-key') !== gKey) {
        elGuidance.innerHTML = gHtml;
        elGuidance.setAttribute('data-cache-key', gKey);
      }
    }

    const tabBtns = document.querySelectorAll('.guidance-tab-btn');
    tabBtns.forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === activeInspectorTab);
    });

    updateInspectorPromptOptions(document.getElementById('inspectorPromptOptionsBar'), optionsHtml);
    const btnFollow = document.getElementById('btnAutoFollow');
    if (btnFollow) {
      btnFollow.textContent = autoFollow ? td('insp.autoFollowOn') : td('insp.autoFollowOff');
    }
  } else {
    // --- FULL MOUNT (When switching to another node or flashHighlight requested) ---
    const prevInput = document.getElementById('terminalCmdInput');
    const hadFocus = prevInput && document.activeElement === prevInput;
    const curInputVal = prevInput ? prevInput.value : '';
    const inlineIdentityHtml = ctx.useStickyInspectorChrome ? '' : `
        <div class="insp-identity-row" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:5px 6px; margin-bottom:5px; width:100%; box-sizing:border-box;">
          <div style="display:flex; align-items:center; gap:6px; min-width:130px; flex:1 1 130px;">
            <span style="font-size:17px; flex-shrink:0;">${escapeHtml(agent.icon)}</span>
            <div style="min-width:0; flex:1;">
              <div style="font-family:var(--font-mono); font-size:12.5px; font-weight:800; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:1.2;" title="${escapeHtml(agent.id)}">
                ${escapeHtml(getNodeDisplayTitle(agent))}
              </div>
              <div class="insp-role-subtitle" style="font-size:10.5px; color:#94a3b8; margin-top:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(formatRoleForRig(agent.role))}</div>
            </div>
          </div>
          <div class="insp-identity-actions" style="display:flex; gap:6px; align-items:center; flex-shrink:0;">
            <button type="button" class="action-pill insp-copy-attach-btn" style="padding:4px 9px; font-size:10px; min-height:28px;" data-seat="${escapeHtml(agent.id)}" data-cmd="${escapeHtml(attachCmd)}" title="${escapeHtml(attachCmd)}" onclick="attachSeatInTerminal(this.getAttribute('data-seat'), this.getAttribute('data-cmd'))">${escapeHtml(attachBtnLabel)}</button>
          </div>
        </div>
    `;

    box.innerHTML = `
      <div class="inspector-box${isHitlPriority ? ' is-hitl-priority' : ''}" id="inspectorBoxCard" data-seat="${escapeHtml(agent.id)}"${isHitlPriority ? ' data-hitl-priority="1"' : ''} style="transition: box-shadow 0.25s ease;">
        ${inlineIdentityHtml}

        <!-- SA Level 1: Context & Freshness Pulse Strip -->
        <div id="inspContextStrip" class="insp-status-strip${agent.state === 'urgent' && hasTopInlineHitl ? ' is-compact-hitl' : ''}"${hasContextMetrics ? '' : ' hidden'} style="background:rgba(15,23,42,0.62); border:1px solid rgba(56,189,248,0.18); border-radius:6px; padding:5px 8px; display:flex; flex-direction:column; gap:4px;">
          ${ctx.useStickyInspectorChrome ? (driftBadgeHtml ? `<div style="display:flex; justify-content:flex-end;"><span id="inspValDriftBadge" data-cache-key="${escapeHtml(driftBadgeHtml)}">${driftBadgeHtml}</span></div>` : `<span id="inspValDriftBadge" data-cache-key="" hidden></span>`) : `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div id="inspValActivity" class="${agent.state === 'urgent' ? 'insp-act-pill is-urgent' : 'insp-act-pill'}" style="display:flex; align-items:center; gap:5px; font-family:var(--font-mono); font-size:11.5px; font-weight:700; color:${agent.state === 'urgent' ? '#fecdd3' : agent.state === 'working' ? '#6ee7b7' : '#7dd3fc'};">
              ${renderStateIndicatorHtml(agent)} <span style="font-size:10.5px; color:${agent.state === 'urgent' ? '#ffe4e6' : '#94a3b8'}; font-weight:500;">${lastActStr ? '(' + lastActStr + ')' : ''}</span>
            </div>
            <span style="display:inline-flex; align-items:center; gap:4px; max-width:100%; flex-wrap:wrap; justify-content:flex-end;">
              <span id="inspValHarness" ${formatAgentHarnessLabel(ctx, agent) ? '' : 'hidden'} style="font-family:var(--font-mono); font-size:10.5px; color:#e9d5ff; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.25); padding:1px 6px; border-radius:4px; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(formatAgentHarnessLabel(ctx, agent))}">${escapeHtml(formatAgentHarnessLabel(ctx, agent))}</span>
              <span id="inspValDriftBadge" data-cache-key="${escapeHtml(driftBadgeHtml)}">${driftBadgeHtml}</span>
            </span>
          </div>`}
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <div style="position:relative; flex:1 1 56px; min-width:44px; height:5px; background:rgba(148,163,184,0.16); border-radius:999px; overflow:hidden;">
              <div id="inspCtxBarFill" style="width:${thermal.pct}%; height:100%; background:${(thermal.tier === 'crit' || model.truth.staleSample) ? '#f59e0b' : thermal.color}; transition:width 0.3s ease;"></div>
              <div style="position:absolute; top:0; bottom:0; left:80%; width:1px; background:rgba(245,158,11,0.55);" title="80%"></div>
            </div>
            <span id="inspValContext" class="${(thermal.tier === 'crit' || model.truth.staleSample) ? 'insp-ctx-pill is-crit' : 'insp-ctx-pill'}" style="font-family:var(--font-mono); font-size:10.5px; font-weight:700; color:${(thermal.tier === 'crit' || model.truth.staleSample) ? '#fde68a' : thermal.color}; max-width:100%; white-space:normal; line-height:1.35; overflow-wrap:anywhere;" title="${escapeHtml(contextTitle)}">${escapeHtml(ctxLabelText)}</span>
            <span id="inspCtxQuickCompactSlot" data-cache-key="${escapeHtml(inlineCompactHtml)}" style="display:inline-flex; align-items:center; flex-shrink:0;">${inlineCompactHtml}</span>
          </div>
        </div>

        <!-- SA Level 1.2: Executive Synthesis Verdict (Fact + Team Impact + Decision) -->
        <div id="inspExecutiveVerdict" data-cache-key="${escapeHtml(isHitlPriority && verdictHtmlNow ? `<details class="insp-hitl-verdict-fold"><summary>${escapeHtml(td('insp.hitlVerdictFold'))}</summary>${verdictHtmlNow}</details>` : verdictHtmlNow)}">${isHitlPriority && verdictHtmlNow ? `<details class="insp-hitl-verdict-fold"><summary>${escapeHtml(td('insp.hitlVerdictFold'))}</summary>${verdictHtmlNow}</details>` : verdictHtmlNow}</div>

        <!-- SA Level 1.5: Actionable Seat Diagnosis (Fleet storms separated out) -->
        <div id="inspSeatDiagnosis" data-cache-key="${escapeHtml(diagHtmlNow)}">${diagHtmlNow}</div>

        <!-- SA Level 2: Current Task & Catch-Up Digest -->
        <div id="inspCurrentTask" data-cache-key="${escapeHtml(renderCurrentTaskHtml(ctx, agent))}">${renderCurrentTaskHtml(ctx, agent)}</div>
        <div id="inspCatchUpSlot" data-cache-key="${escapeHtml(catchupHtmlNow)}">${catchupHtmlNow}</div>

        <!-- SA Level 2: Git Worktree & Conflict Status -->
        <div id="inspGitWorktree" data-cache-key="${escapeHtml(renderSeatGitWorktreeHtml(ctx, agent))}">${renderSeatGitWorktreeHtml(ctx, agent)}</div>

        <!-- SA Level 2: Management-by-Exception Signals -->
        <div id="inspWarningSignsGrid" data-cache-key="${escapeHtml(renderWarningSignsHtml(ctx, agent))}">${renderWarningSignsHtml(ctx, agent)}</div>

        <!-- SA Level 3: Verified Action Audit Trail & Closed-Loop Receipt (Positioned right above/adjacent to Terminal) -->
        <div id="cmdSendStatus" class="ctrl-status"></div>
        <div id="inspActionAudit" data-cache-key="${escapeHtml(renderActionAuditHtml(ctx, agent.id))}">${renderActionAuditHtml(ctx, agent.id)}</div>

        <details class="insp-raw-tmux-disclosure"${(agent.state === 'urgent' && hasTopInlineHitl && !isSwarmSeat) ? '' : ' open'}>
          <summary class="insp-raw-tmux-summary">
            <span style="display:inline-flex; align-items:center; gap:5px; white-space:nowrap; font-weight:700;">${(agent.state === 'urgent' && hasTopInlineHitl && !isSwarmSeat) ? escapeHtml(td('insp.rawTmuxSummary')) : screenOrSwarmTitle} ${isSwarmSeat ? '' : `<span id="inspTmuxStreamBadge" class="tmux-stream-pill" style="display:${tmuxStreamConnected && tmuxStreamSeat === agent.id && agent.operationalState !== 'disconnected' ? 'inline-flex' : 'none'};" title="${escapeHtml(td('sse.streamTip'))}">${escapeHtml(td('sse.streamLive'))}</span>`}</span>
            ${(isSwarmSeat || agent.state === 'urgent') ? '' : `<span style="display:flex; gap:4px; flex-shrink:0; align-items:center;" onclick="event.stopPropagation()">
              <button class="action-pill tmux-hdr-btn" type="button" title="${escapeHtml(td('insp.retryCaptureBtn'))}" onclick="fetchTerminalCapture(selectedAgentId, false)">🔄</button>
              <button class="action-pill tmux-hdr-btn" type="button" id="btnAutoFollow" onclick="toggleAutoFollow()">${autoFollow ? td('insp.autoFollowOn') : td('insp.autoFollowOff')}</button>
              <button class="action-pill tmux-hdr-btn" type="button" data-seat="${escapeHtml(agent.id)}" onclick="openTerminalModal(this.getAttribute('data-seat'))">${td('insp.expand80')}</button>
            </span>`}
          </summary>
          <div class="insp-raw-tmux-body">
            ${(!isSwarmSeat && agent.state === 'urgent') ? `<div class="insp-raw-tmux-toolbar">
              <button class="action-pill tmux-hdr-btn" type="button" title="${escapeHtml(td('insp.retryCaptureBtn'))}" onclick="fetchTerminalCapture(selectedAgentId, false)">🔄</button>
              <button class="action-pill tmux-hdr-btn" type="button" id="btnAutoFollow" onclick="toggleAutoFollow()">${autoFollow ? td('insp.autoFollowOn') : td('insp.autoFollowOff')}</button>
              <button class="action-pill tmux-hdr-btn" type="button" data-seat="${escapeHtml(agent.id)}" onclick="openTerminalModal(this.getAttribute('data-seat'))">${escapeHtml(td('diag.openTmux80Btn'))}</button>
            </div>` : ''}
            <div class="terminal-screen" id="tmuxScreenBox">${escapeHtml(screenOrSwarmText)}</div>

            ${isSwarmSeat ? `
            <div class="swarm-readonly-note" style="font-family:var(--font-mono); font-size:10.5px; color:#94a3b8; background:rgba(15,23,42,0.55); border:1px solid rgba(56,189,248,0.22); border-radius:8px; padding:8px 10px; margin-top:4px; line-height:1.45;">🐝 ${escapeHtml(td('swarm.readonlyNotice'))}</div>
            ` : `
            <div class="terminal-ctrl-bar" id="terminalCtrlBar">
              <div id="inspectorPromptOptionsBar" data-cache-key="${escapeHtml(optionsHtml)}">${optionsHtml}</div>
              <div class="ctrl-quick-keys" id="ctrlQuickKeysBar" data-cache-key="${escapeHtml(quickKeysHtml)}">
                ${quickKeysHtml}
              </div>
              <details class="manual-cmd-disclosure" id="manualCmdDisclosure">
                <summary class="manual-cmd-summary"><span>${escapeHtml(td('insp.manualCmdSummary'))}</span> <span style="color:#7dd3fc;">(${escapeHtml(td('insp.termTarget'))}: ${escapeHtml(shortSeat(agent.id))})</span></summary>
                <form class="ctrl-input-form" data-seat="${escapeHtml(agent.id)}" onsubmit="submitAgentPrompt(this.dataset.seat, event, 'terminalCmdInput', 'cmdSendStatus')">
                  <div class="ctrl-prompt-tag">&gt;</div>
                  <input type="text" id="terminalCmdInput" class="ctrl-input" placeholder="${escapeHtml(td('insp.cmdPlaceholder'))}" autocomplete="off" ${controlsDisabled ? 'disabled' : ''} onkeydown="handleHistoryKey(event, 'terminalCmdInput')" />
                  <button type="submit" class="cyber-btn active ctrl-send-btn"${sendLockAttrs}>${td('insp.sendBtn')}</button>
                </form>
              </details>
            </div>
            `}
          </div>
        </details>

        <!-- Reference & Rare Metadata Accordion (Collapsed by default) -->
        <details ${inspectorRefOpen ? 'open' : ''} ontoggle="setInspectorRefOpen(this.open)" style="border-top:1px solid rgba(56,189,248,0.14); padding-top:6px;">
          <summary style="cursor:pointer; font-family:var(--font-mono); font-size:10.5px; color:#94a3b8; user-select:none; display:flex; justify-content:space-between; align-items:center;">
            <span>${td('insp.refSummary')}</span>
            <span style="font-size:10px; color:#64748b;">${td('insp.expand')}</span>
          </summary>
          <div style="margin-top:8px; display:flex; flex-direction:column; gap:8px;">
            <div id="inspTechMeta" style="font-family:var(--font-mono); font-size:10.5px; color:#94a3b8; background:rgba(15,23,42,0.45); padding:5px 8px; border-radius:5px;">
              📥 ${agent.callsIn} / 📤 ${agent.callsOut} • 📂 ${escapeHtml(agent.cwd)}${agent.assignedWorkCount ? ` • ${deckLang === 'en' ? 'Active' : 'В работе'}: ${agent.assignedWorkCount}` : ''}${escapeHtml(formatSeatUsageMeta(agent, deckLang))}
            </div>
            <div class="guidance-panel" style="margin-top:0;">
              <div class="guidance-tabs">
                <button class="guidance-tab-btn ${activeInspectorTab === 'rules' ? 'active' : ''}" data-tab="rules" onclick="setInspectorTab('rules')">${td('insp.tabRules')}</button>
                <button class="guidance-tab-btn ${activeInspectorTab === 'fallback' ? 'active' : ''}" data-tab="fallback" onclick="setInspectorTab('fallback')">${td('insp.tabHarness')}</button>
                <button class="guidance-tab-btn ${activeInspectorTab === 'memory' ? 'active' : ''}" data-tab="memory" onclick="setInspectorTab('memory')">${td('insp.tabRecap')}</button>
              </div>
              <div class="guidance-body" id="inspGuidanceBody">
                ${renderGuidanceHtml(ctx, agent)}
              </div>
            </div>
          </div>
        </details>
      </div>
    `;

    const nextInput = document.getElementById('terminalCmdInput');
    if (nextInput && curInputVal) nextInput.value = curInputVal;
    if (nextInput && hadFocus) nextInput.focus();

    if (flashHighlight) {
      const card = document.getElementById('inspectorBoxCard');
      if (card) {
        card.style.boxShadow = `0 0 26px ${thermal.color}`;
        setTimeout(() => {
          if (card) card.style.boxShadow = 'none';
        }, 450);
      }
    }
  }

  updateTerminalScreen(document.getElementById('tmuxScreenBox'), screenOrSwarmText, 35);

  // --- LENS 2: ACTIVE OBLIGATIONS (Explicit Scope + Honest Clicks + Flipped Card Hierarchy) ---
  const countBadgeEl = document.getElementById('queueCountBadge');
  if (countBadgeEl) {
    countBadgeEl.textContent = `${scopedQ.totalMatching} ${td('insp.itemsUnit')}`;
  }
  const qToolbarEl = document.getElementById('queueScopeToolbar');
  if (qToolbarEl) {
    const qToolbarHtml = `
      <div class="insp-scope-toolbar">
        <div class="insp-scope-seg">
          <button type="button" class="insp-scope-btn ${scopedQ.scope === 'seat' ? 'is-active' : ''}" onclick="setInspectorQueueScope('seat')">${escapeHtml(td('insp.qScopeSeat'))} <span>${scopedQ.counts.seat}</span></button>
          <button type="button" class="insp-scope-btn ${scopedQ.scope === 'rig' ? 'is-active' : ''}" onclick="setInspectorQueueScope('rig')">${escapeHtml(td('insp.qScopeRig'))} <span>${scopedQ.counts.rig}</span></button>
          <button type="button" class="insp-scope-btn ${scopedQ.scope === 'fleet' ? 'is-active' : ''}" onclick="setInspectorQueueScope('fleet')">${escapeHtml(td('insp.qScopeFleet'))} <span>${scopedQ.counts.fleet}</span></button>
        </div>
        <div class="insp-scope-sub">
          <label class="insp-scope-check"><input type="checkbox" ${scopedQ.onlyBlocked ? 'checked' : ''} onchange="toggleInspectorQueueBlocked(this.checked)" /> <span>${escapeHtml(td('insp.qOnlyBlocked'))}</span></label>
          <span class="insp-scope-hint">${escapeHtml(td('insp.qClickHint'))}</span>
        </div>
      </div>
    `;
    if (qToolbarEl.__lastHtml !== qToolbarHtml) {
      qToolbarEl.innerHTML = qToolbarHtml;
      qToolbarEl.__lastHtml = qToolbarHtml;
    }
  }

  // Index Gantt history once for all queue cards.
  const ganttBySlice = new Map();
  for (const g of (Array.isArray(ganttRows) ? ganttRows : [])) {
    if (!g) continue;
    const sl = g.slice || (typeof g.chain === 'string' && g.chain.startsWith('slice:') ? g.chain.slice(6) : '');
    if (!sl) continue;
    if (!ganttBySlice.has(sl)) ganttBySlice.set(sl, []);
    ganttBySlice.get(sl).push(g);
  }

  const QUEUE_PACKETS_LIMIT = 24;
  const showAllQ = Boolean(showAllQueuePackets);
  let renderedCount = 0;
  const renderQueueCardHtml = (q) => {
    const rawFrom = q.fromId || q.from || '';
    const rawTo = q.toId || q.to || '';
    const fromDisp = shortSeat(rawFrom);
    const toDisp = shortSeat(rawTo);
    const isNodeInvolved = scopedQ.isSeatInvolved(q);
    const borderStyle = isNodeInvolved
      ? `border: 1px solid ${escapeHtml(q.color)}; border-left: 4px solid ${escapeHtml(q.color)}; background: rgba(0, 240, 255, 0.08);`
      : `border-left: 3px solid ${escapeHtml(q.color)};`;
    const cleanSlice = String(q.slice || '').replace(/^slice:/, '');
    const envKey = q.id || `${fromDisp}-${toDisp}-${cleanSlice}`;
    const rawRelated = cleanSlice ? (ganttBySlice.get(cleanSlice) || []) : [];
    const isExpanded = expandedQueueEnvelopes.has(envKey);
    const related = isExpanded
      ? rawRelated
          .slice()
          .sort((a, b) => (Date.parse(b.endAt || b.claimedAt || b.createdAt || 0) || 0) - (Date.parse(a.endAt || a.claimedAt || a.createdAt || 0) || 0))
          .slice(0, 8)
      : rawRelated;
    const tsStr = formatEnvelopeClock(q.ts);
    const relAge = q.ts ? ageLabel(q.ts) : '';
    const historyHtml = isExpanded
      ? (related.length > 0 ? `
        <div class="env-history-timeline">
          ${related.map(ev => {
            const evColor = ev.state === 'in-progress' ? '#00ff9d' : ev.state === 'canceled' ? '#fda4af' : ev.state === 'blocked' ? '#fb923c' : '#7dd3fc';
            const evTs = formatEnvelopeClock(ev.endAt || ev.claimedAt || ev.createdAt);
            const evAge = ageLabel(ev.endAt || ev.claimedAt || ev.createdAt);
            const evIdShort = String(ev.id || '').slice(-8);
            return `
              <div class="env-history-row">
                <div class="env-history-row-head">
                  <span style="color:#e2e8f0; font-weight:700;">${escapeHtml(shortSeat(ev.from))} ▶ ${escapeHtml(shortSeat(ev.to))}</span>
                  <span style="display:flex; align-items:center; gap:5px;">
                    <span style="color:${evColor}; font-weight:700;">${escapeHtml(ev.state)}</span>
                    ${evTs ? `<span style="color:#94a3b8;">${escapeHtml(evTs)}${evAge ? ` · ${escapeHtml(evAge)}` : ''}</span>` : ''}
                    ${ev.id ? `<button type="button" class="env-copy-btn" title="rig queue show ${escapeHtml(ev.id)} --full" data-cmd="rig queue show ${escapeHtml(ev.id)} --full" onclick="event.stopPropagation(); copyCmd(this.dataset.cmd)">${CMD_COPY_LABEL_HTML}</button>` : ''}
                  </span>
                </div>
                <div style="font-size:11px; color:#cbd5e1; line-height:1.35;">${escapeHtml(ev.summary || td('xray.emptySummary', { id: evIdShort || '—' })).slice(0, 220)}</div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `<div class="env-history-timeline"><div class="env-history-row" style="font-size:10.5px; color:#94a3b8;">${escapeHtml(td('insp.qSingleEvent'))}${tsStr ? ` · ${escapeHtml(tsStr)}` : ''}</div></div>`)
      : '';

    const fromNodeHtml = rawFrom
      ? `<button type="button" class="insp-seat-pivot-chip" data-seat="${escapeHtml(rawFrom)}" onclick="event.stopPropagation(); pivotInspectorSeat(this.getAttribute('data-seat'))">${escapeHtml(fromDisp)}</button>`
      : escapeHtml(fromDisp);
    const toNodeHtml = rawTo
      ? `<button type="button" class="insp-seat-pivot-chip" data-seat="${escapeHtml(rawTo)}" onclick="event.stopPropagation(); pivotInspectorSeat(this.getAttribute('data-seat'))">${escapeHtml(toDisp)}</button>`
      : escapeHtml(toDisp);

    // Honest card interaction: clicking card ALWAYS toggles history/details — NEVER silently copies CLI!
    return `
      <div class="insp-stat insp-queue-card" style="padding:8px 10px; ${borderStyle} cursor:pointer;" data-envelope="${escapeHtml(envKey)}" onclick="toggleQueueEnvelope(this.dataset.envelope)">
        <div class="insp-queue-summary">${escapeHtml(q.summary || td('xray.emptySummary', { id: String(q.id || '').slice(-8) }))}</div>
        <div class="insp-queue-meta-row">
          <span style="color:${escapeHtml(q.color)}; font-weight:700;">${escapeHtml(q.state)}</span>
          ${relAge || tsStr ? `<span style="color:#94a3b8;">${escapeHtml(relAge || tsStr)}</span>` : ''}
          ${q.slice ? `<span style="color:#94a3b8;">(${escapeHtml(q.slice)})</span>` : ''}
        </div>
        ${renderContextBadgesHtml(ctx, q)}
        <div class="insp-queue-route-row">
          <span>${fromNodeHtml} ──▶ ${toNodeHtml}</span>
          <span style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;">
            <span class="env-history-toggle ${isExpanded ? 'open' : ''}">${rawRelated.length > 1 ? `📜 ${td('xray.eventsCount', { n: rawRelated.length })}` : `…${escapeHtml(String(q.id || '').slice(-6))}`} ${isExpanded ? '▴' : '▾'}</span>
            ${q.id ? `<button type="button" class="env-copy-btn" style="border-color:rgba(56,189,248,0.45); color:#7dd3fc;" title="${escapeHtml(td('ctx.openTip'))}" data-qitem="${escapeHtml(q.id)}" onclick="event.stopPropagation(); openQueueItemContext(this.dataset.qitem)">${escapeHtml(td('ctx.openBtn'))}</button>` : ''}
            ${q.id ? `<button type="button" class="env-copy-btn" title="rig queue show ${escapeHtml(q.id)} --full" data-cmd="rig queue show ${escapeHtml(q.id)} --full" onclick="event.stopPropagation(); copyCmd(this.dataset.cmd)">${CMD_COPY_LABEL_HTML}</button>` : ''}
          </span>
        </div>
        ${historyHtml}
      </div>
    `;
  };

  let nextQueueHtml = '';
  if (scopedQ.totalMatching === 0) {
    nextQueueHtml = `<div class="insp-empty-lens">${escapeHtml(td('insp.qEmpty'))}</div>`;
  } else {
    const groupLabelOf = (gid) =>
      gid === 'inbound' ? td('insp.qInbound') :
      gid === 'outbound' ? td('insp.qOutbound') :
      gid === 'related' ? td('insp.qRelated', { name: shortSeat(agent.id) }) :
      td('insp.qOther');

    for (const grp of scopedQ.groups) {
      const remaining = showAllQ ? grp.items.length : Math.max(0, QUEUE_PACKETS_LIMIT - renderedCount);
      if (remaining <= 0) break;
      const sliceItems = grp.items.slice(0, remaining);
      renderedCount += sliceItems.length;
      nextQueueHtml += `<div class="insp-queue-group-hdr">${escapeHtml(groupLabelOf(grp.id))} (${grp.items.length})</div>`;
      nextQueueHtml += sliceItems.map(renderQueueCardHtml).join('');
    }
    const hiddenQCount = Math.max(0, scopedQ.totalMatching - renderedCount);
    if (hiddenQCount > 0) {
      nextQueueHtml += `<button type="button" class="action-pill" style="width:100%; justify-content:center; margin-top:4px;" onclick="window.__showAllQueuePackets = true; renderInspectorAndScorecards(false);">${deckLang === 'en' ? `Show all ${scopedQ.totalMatching} obligations (+${hiddenQCount})` : `Показать все ${scopedQ.totalMatching} обязательств (+${hiddenQCount})`}</button>`;
    } else if (showAllQ && scopedQ.totalMatching > QUEUE_PACKETS_LIMIT) {
      nextQueueHtml += `<button type="button" class="action-pill" style="width:100%; justify-content:center; margin-top:4px;" onclick="window.__showAllQueuePackets = false; renderInspectorAndScorecards(false);">${deckLang === 'en' ? `Collapse to top ${QUEUE_PACKETS_LIMIT}` : `Свернуть до ${QUEUE_PACKETS_LIMIT}`}</button>`;
    }
  }
  const qListEl = document.getElementById('queuePacketsList');
  if (qListEl && qListEl.__lastHtml !== nextQueueHtml) {
    qListEl.innerHTML = nextQueueHtml;
    qListEl.__lastHtml = nextQueueHtml;
  }

  // --- LENS 3: CODERS QA (Diagnostic Framing + Sample Confidence + Bounce Drill-Down) ---
  const qaToolbarEl = document.getElementById('qaScopeToolbar');
  if (qaToolbarEl) {
    const rigName = qaModel.rig || 'local';
    const noteHtml = !qaModel.selectedIsCoder
      ? `<div class="insp-qa-context-note">${escapeHtml(qaModel.rigCount === 0 ? td('insp.qaNoRigCoders', { rig: rigName }) : td('insp.qaNonCoderNote', { name: shortSeat(agent.id), rig: rigName }))}</div>`
      : '';
    const qaToolbarHtml = `
      <div class="insp-scope-toolbar">
        <div class="insp-scope-seg">
          <button type="button" class="insp-scope-btn ${qaModel.scope === 'rig' ? 'is-active' : ''}" ${qaModel.rigCount === 0 ? 'disabled' : ''} onclick="setInspectorQaScope('rig')">${escapeHtml(td('insp.qaScopeRig'))}: ${escapeHtml(rigName)} <span>${qaModel.rigCount}</span></button>
          <button type="button" class="insp-scope-btn ${qaModel.scope === 'fleet' ? 'is-active' : ''}" onclick="setInspectorQaScope('fleet')">${escapeHtml(td('insp.qaScopeFleet'))} <span>${qaModel.fleetCount}</span></button>
        </div>
        ${noteHtml}
        <div class="insp-qa-disclaimer">${escapeHtml(td('insp.qaDisclaimer'))}</div>
      </div>
    `;
    if (qaToolbarEl.__lastHtml !== qaToolbarHtml) {
      qaToolbarEl.innerHTML = qaToolbarHtml;
      qaToolbarEl.__lastHtml = qaToolbarHtml;
    }
  }

  const scoreEl = document.getElementById('coderScorecards');
  const nextScoreHtml = qaModel.cards.map(card => {
    const c = card.agent;
    const isCurrent = c.id === selectedAgentId;
    const isInsufficient = card.confidenceTier === 'insufficient';
    const avgColor = isInsufficient ? '#94a3b8' : (card.avgRounds > 2.0 ? '#fcd34d' : '#6ee7b7');
    const sampleNote = isInsufficient
      ? `<span class="insp-qa-sample-pill is-muted">n=${card.sampleSize} · ${escapeHtml(td('insp.qaInsufficient'))}</span>`
      : card.confidenceTier === 'low'
        ? `<span class="insp-qa-sample-pill is-muted">n=${card.sampleSize} · ${escapeHtml(td('insp.qaLowSample'))}</span>`
        : `<span class="insp-qa-sample-pill">n=${card.sampleSize}</span>`;
    const firstPassText = isInsufficient
      ? '—'
      : `${card.firstPassPct}% (${card.firstPassCount}/${card.sampleSize})`;

    const dots = card.rounds.map(r => {
      const dotCls = isInsufficient ? 'round-dot is-insufficient' : `round-dot round-${Math.min(4, r.rounds)}`;
      const baseTip = deckLang === 'en' ? `Accepted on QA round ${r.rounds}` : `Принят с ${r.rounds}-го круга QA`;
      const fullTip = r.envelopeId ? `${baseTip} (${r.slice || r.envelopeId.slice(-8)}) — ${td('insp.qaRoundTip')}` : baseTip;
      if (r.envelopeId && r.rounds > 1) {
        return `<button type="button" class="${dotCls} is-clickable" title="${escapeHtml(fullTip)}" data-qitem="${escapeHtml(r.envelopeId)}" onclick="event.stopPropagation(); openQueueItemContext(this.getAttribute('data-qitem'))">${r.rounds} ${td('insp.roundsUnit')}</button>`;
      }
      return `<span class="${dotCls}" title="${escapeHtml(fullTip)}">${r.rounds} ${td('insp.roundsUnit')}</span>`;
    }).join('');

    return `
      <div class="insp-stat" style="padding:8px 10px; cursor:pointer; ${isCurrent ? 'border-color:var(--cyan); background:rgba(0,240,255,0.09);' : ''}" data-seat="${escapeHtml(c.id)}" onclick="pivotInspectorSeat(this.dataset.seat)">
        <div style="display:flex; justify-content:space-between; align-items:baseline; gap:6px; font-family:var(--font-mono); font-size:12px; font-weight:700; flex-wrap:wrap;">
          <span>${escapeHtml(c.icon)} ${escapeHtml(getNodeDisplayTitle(c))} <span style="color:#94a3b8; font-weight:500;">(${escapeHtml(c.model)})</span></span>
          <span style="color:${avgColor}; display:inline-flex; align-items:center; gap:5px;">Avg: ${card.avgRounds} ${td('insp.roundsUnit')} ${sampleNote}</span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:5px; flex-wrap:wrap;">
          <span style="font-family:var(--font-mono); font-size:11px; color:#cbd5e1;">${td('insp.firstPass')} ${escapeHtml(firstPassText)} • ${td('insp.calls')} ${card.callsTotal}</span>
          <div class="rework-history-dots">${dots}</div>
        </div>
      </div>
    `;
  }).join('');
  if (scoreEl && scoreEl.__lastHtml !== nextScoreHtml) {
    scoreEl.innerHTML = nextScoreHtml;
    scoreEl.__lastHtml = nextScoreHtml;
  }
}

export function renderContextBadgesHtml(ctx, meta) {
  const { escapeHtml } = ctx;
  if (!meta || typeof meta !== 'object') return '';
  const chips = [];
  if (meta.blockedOn || meta.blockedOnQitemId) {
    const blkId = meta.blockedOnQitemId || '';
    const blkText = String(meta.blockedOn || blkId).slice(0, 44);
    if (blkId) {
      chips.push(`<button type="button" class="ctx-chip is-blocker is-clickable" title="${escapeHtml(meta.blockedOn || blkId)}" data-qitem="${escapeHtml(blkId)}" onclick="event.stopPropagation(); openQueueItemContext(this.dataset.qitem)">🧱 ${escapeHtml(blkText)}</button>`);
    } else {
      chips.push(`<span class="ctx-chip is-blocker" title="${escapeHtml(meta.blockedOn)}">🧱 ${escapeHtml(blkText)}</span>`);
    }
  }
  if (meta.bodyContextRef) {
    chips.push(`<span class="ctx-chip is-pack" title="body-context:${escapeHtml(meta.bodyContextRef)}">📦 ${escapeHtml(meta.bodyContextRef)}</span>`);
  }
  if (meta.gate) {
    chips.push(`<span class="ctx-chip is-gate" title="gate:${escapeHtml(meta.gate)}">🛡️ gate:${escapeHtml(meta.gate)}</span>`);
  }
  if (meta.mission) {
    chips.push(`<span class="ctx-chip" title="mission:${escapeHtml(meta.mission)}">🎯 ${escapeHtml(meta.mission)}</span>`);
  }
  if (meta.project) {
    chips.push(`<span class="ctx-chip" title="project:${escapeHtml(meta.project)}">🏛️ ${escapeHtml(meta.project)}</span>`);
  }
  if (meta.parent) {
    chips.push(`<button type="button" class="ctx-chip is-clickable" title="parent:${escapeHtml(meta.parent)}" data-qitem="${escapeHtml(meta.parent)}" onclick="event.stopPropagation(); openQueueItemContext(this.dataset.qitem)">🔗 parent:${escapeHtml(String(meta.parent).slice(-8))}</button>`);
  }
  for (const [field, arrow] of [['handedOffFrom', '↖'], ['handedOffTo', '↘']]) {
    const ref = String(meta[field] ?? '').trim();
    if (!ref) continue;
    const escapedRef = escapeHtml(ref);
    const title = `${field}: ${escapedRef}`;
    if (/^qitem-/i.test(ref)) {
      chips.push(`<button type="button" class="ctx-chip is-clickable" title="${title}" data-qitem="${escapedRef}" onclick="event.stopPropagation(); openQueueItemContext(this.dataset.qitem)">${arrow} ${escapeHtml(ref.slice(-8))}</button>`);
    } else if (ref.includes('@')) {
      const label = ctx.shortSeat(ref.split('@')[0]) || ref;
      chips.push(`<button type="button" class="ctx-chip is-clickable" title="${title}" data-seat="${escapedRef}" onclick="event.stopPropagation(); selectAgent(this.dataset.seat)">${arrow} ${escapeHtml(label)}</button>`);
    } else {
      const chars = Array.from(ref);
      const label = chars.length > 24 ? chars.slice(0, 23).join('') + '…' : ref;
      chips.push(`<span class="ctx-chip" title="${title}">${arrow} ${escapeHtml(label)}</span>`);
    }
  }
  if (meta.evidenceRef) {
    chips.push(`<span class="ctx-chip is-artifact" title="${escapeHtml(meta.evidenceRef)}">📎 ${escapeHtml(meta.evidenceRef.split('/').pop())}</span>`);
  }
  if (meta.targetRepo) {
    chips.push(`<span class="ctx-chip" title="repo: ${escapeHtml(meta.targetRepo)}">📁 ${escapeHtml(meta.targetRepo)}</span>`);
  }
  return chips.length ? `<div class="ctx-chip-row">${chips.join('')}</div>` : '';
}

export function renderSeatGitWorktreeHtml(ctx, agent) {
  const { td, escapeHtml, shortSeat } = ctx;
  const g = agent && agent.git;
  if (!g) return '';
  const hasDanger = g.unmergedCount > 0 || g.conflictFilesCount > 0;
  const hasWarn = Boolean(g.isSharedWriteHazard) || (g.behind || 0) >= 15;
  const cardClass = hasDanger ? 'git-worktree-card has-conflict' : (hasWarn ? 'git-worktree-card has-warn' : 'git-worktree-card');

  const branchLabel = g.detached
    ? `${td('git.detached')} @${String(g.oid || '').slice(0, 7)}`
    : (g.branch || td('git.detached'));
  const sharedSeats = Array.isArray(g.sharedWithSeats) ? g.sharedWithSeats : [];
  const sharedTotal = sharedSeats.length + 1;
  const typeBadge = g.isSharedCheckout
    ? `<span class="git-badge is-shared" title="${escapeHtml(sharedSeats.map(shortSeat).join(', '))}">👥 ${escapeHtml(td('git.sharedBadge', { n: sharedTotal }))}</span>`
    : g.isWorktree
      ? `<span class="git-badge is-worktree">🌿 ${escapeHtml(td('git.worktreeBadge'))}</span>`
      : `<span class="git-badge">${escapeHtml(td('git.cloneBadge'))}</span>`;

  const driftBits = [];
  if (g.ahead > 0) driftBits.push(`↑${g.ahead}`);
  if (g.behind > 0) driftBits.push(`↓${g.behind}`);
  const driftBadge = driftBits.length > 0
    ? `<span class="git-badge ${g.behind >= 15 ? 'is-behind' : ''}" title="${g.behind >= 15 ? escapeHtml(td('git.behindWarn', { n: g.behind })) : ''}">${driftBits.join(' ')}</span>`
    : '';

  const diffStatBadge = g.dirtyCount === 0
    ? `<span class="git-badge is-clean">✓ ${escapeHtml(td('git.clean'))}</span>`
    : `<span class="git-badge">✎ ${escapeHtml(td('git.dirtyFiles', { n: g.dirtyCount }))}${g.insertions || g.deletions ? ` <span style="color:#86efac;">+${g.insertions}</span>/<span style="color:#fda4af;">-${g.deletions}</span>` : ''}</span>`;

  const banners = [];
  if (g.unmergedCount > 0) {
    banners.push(`<div class="git-conflict-banner">${escapeHtml(td('git.unmergedBanner', { n: g.unmergedCount }))}</div>`);
  }
  if (g.conflictFilesCount > 0) {
    const peerStr = (g.conflictPeers || []).slice(0, 3).map(shortSeat).join(', ');
    banners.push(`<div class="git-conflict-banner">${escapeHtml(td('git.conflictBanner', { n: g.conflictFilesCount, peers: peerStr || 'worktree' }))}</div>`);
  }
  if (g.isSharedWriteHazard) {
    banners.push(`<div class="git-conflict-banner is-warn">${escapeHtml(td('git.sharedHazard'))}</div>`);
  } else if (g.isSharedCheckout && g.dirtyCount > 0) {
    const allAgents = Array.isArray(ctx.agents) ? ctx.agents : [];
    const activePeers = sharedSeats.filter(sid => {
      const peer = allAgents.find(a => a && a.id === sid);
      return peer && (peer.state === 'working' || peer.state === 'urgent');
    });
    const peerHtml = activePeers.length > 0
      ? `<div style="margin-top:3px; display:flex; flex-wrap:wrap; align-items:center; gap:4px;"><span>${escapeHtml(td('insp.gitActiveNeighbors'))}</span>${activePeers.slice(0, 4).map(sid => `<button type="button" class="insp-seat-pivot-chip" data-seat="${escapeHtml(sid)}" onclick="pivotInspectorSeat(this.getAttribute('data-seat'))">● ${escapeHtml(shortSeat(sid))}</button>`).join('')}</div>`
      : `<div style="margin-top:2px; color:#94a3b8;">${escapeHtml(td('insp.gitNoActiveNeighbors'))}</div>`;
    banners.push(`<div class="git-conflict-banner is-warn"><div>${escapeHtml(td('insp.gitSharedBoundary', { n: sharedTotal }))}</div>${peerHtml}</div>`);
  }

  const conflictSet = new Set(g.conflictFiles || []);
  const sortedDirty = sortGitWorktreeFiles(g);
  const shownFiles = sortedDirty.slice(0, 6);
  const hiddenCount = Math.max(0, (g.dirtyCount || sortedDirty.length) - shownFiles.length);
  const filePillsHtml = shownFiles.length > 0
    ? `<div class="git-file-pills">
        ${shownFiles.map(fp => {
          const isConf = conflictSet.has(fp);
          const shortFp = fp.length > 34 ? '…/' + fp.split('/').slice(-2).join('/') : fp;
          return `<button type="button" class="git-file-pill ${isConf ? 'is-conflict' : ''}" title="${escapeHtml(fp)}" data-seat="${escapeHtml(agent.id)}" data-file="${escapeHtml(fp)}" onclick="openGitDiffModal(this.getAttribute('data-seat'), this.getAttribute('data-file'))">${isConf ? '⚔️ ' : ''}${escapeHtml(shortFp)}</button>`;
        }).join('')}
        ${hiddenCount > 0 ? `<button type="button" class="git-file-pill" data-seat="${escapeHtml(agent.id)}" onclick="openGitDiffModal(this.getAttribute('data-seat'), '')">+${hiddenCount}</button>` : ''}
      </div>`
    : '';

  return `
    <div class="${cardClass}">
      <div class="git-worktree-head">
        <span style="font-size:10px; font-weight:800; color:#7dd3fc; letter-spacing:0.4px;">${escapeHtml(td('git.sectionTitle'))}</span>
        <button type="button" class="action-pill" style="padding:1px 7px; font-size:9.5px;" title="${escapeHtml(td('git.diffTip'))}" data-seat="${escapeHtml(agent.id)}" onclick="openGitDiffModal(this.getAttribute('data-seat'), '')">${escapeHtml(td('git.diffBtn'))}</button>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:4px; align-items:center;">
        <span class="git-badge is-branch" title="${escapeHtml(g.dirName || '')}">⎇ ${escapeHtml(branchLabel)}</span>
        ${typeBadge}
        ${driftBadge}
        ${diffStatBadge}
      </div>
      ${banners.join('')}
      ${filePillsHtml}
    </div>
  `;
}

export function renderContextLineageHtml(ctx, data) {
  const { td, escapeHtml, shortSeat, CMD_COPY_LABEL_HTML } = ctx;
  if (!data || !data.item) return '';
  const it = data.item;
  const lin = data.lineage || { ancestors: [], descendants: [], blocker: null, dependents: [], parentRef: null, siblings: [], driftSignals: [] };
  const art = data.artifacts || { docs: [], adrs: [], commits: [], linkedQitems: [], mentionedSeats: [] };
  const decs = Array.isArray(data.relatedDecisions) ? data.relatedDecisions : [];

  const renderNodeCard = (ref, isCurrent = false) => {
    if (!ref) return '';
    const route = ref.from || ref.to ? `${shortSeat(ref.from || '?')} ▶ ${shortSeat(ref.to || '?')}` : ref.id.slice(-10);
    const clickAttr = !isCurrent && ref.id ? `data-qitem="${escapeHtml(ref.id)}" onclick="openQueueItemContext(this.dataset.qitem)"` : '';
    return `
      <button type="button" class="ctx-lineage-node ${isCurrent ? 'is-current' : ''}" ${clickAttr} title="${escapeHtml(ref.summary || ref.id)}">
        <span style="font-weight:800; color:${isCurrent ? '#00f0ff' : '#e2e8f0'};">${escapeHtml(route)}</span>
        <span style="font-size:9.5px; color:#94a3b8; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(ref.state || '')}${ref.id ? ` · #${escapeHtml(ref.id.slice(-8))}` : ''}</span>
      </button>
    `;
  };

  const chainCards = [
    ...(lin.ancestors || []).map(a => renderNodeCard(a, false)),
    renderNodeCard({ id: it.id, from: it.from, to: it.to, state: it.state, summary: it.summary }, true),
    ...(lin.descendants || []).map(d => renderNodeCard(d, false))
  ].join('<span style="color:#64748b; font-weight:800;">→</span>');

  const driftHtml = (lin.driftSignals || []).map(s => {
    if (s.kind === 'context_pack_drift') {
      return `<div style="font-family:var(--font-mono); font-size:11px; color:#fde68a; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.4); border-radius:6px; padding:6px 9px;">${escapeHtml(td('ctx.driftPack', { vals: (s.values || []).join(' ≠ ') }))}</div>`;
    }
    if (s.kind === 'active_blocker_chain') {
      return `<div style="font-family:var(--font-mono); font-size:11px; color:#fed7aa; background:rgba(251,146,60,0.12); border:1px solid rgba(251,146,60,0.42); border-radius:6px; padding:6px 9px;">${escapeHtml(td('ctx.driftBlockers', { n: s.count || 1 }))}</div>`;
    }
    return '';
  }).filter(Boolean).join('');

  const artifactChips = [
    ...art.docs.map(d => `<span class="ctx-chip is-artifact" title="${escapeHtml(d)}">📄 ${escapeHtml(d)}</span>`),
    ...art.adrs.map(a => `<span class="ctx-chip is-pack">📐 ${escapeHtml(a)}</span>`),
    ...art.commits.map(c => `<span class="ctx-chip">🔖 ${escapeHtml(c)}</span>`),
    ...art.linkedQitems.map(q => `<button type="button" class="ctx-chip is-clickable" data-qitem="${escapeHtml(q)}" onclick="openQueueItemContext(this.dataset.qitem)">🔗 #${escapeHtml(q.slice(-8))}</button>`)
  ];

  const fullCmd = `rig queue show ${it.id} --full`;

  return `
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; background:rgba(15,23,42,0.72); border:1px solid rgba(56,189,248,0.22); border-radius:8px; padding:10px 12px;">
        <div style="min-width:0; flex:1;">
          <div style="font-family:var(--font-mono); font-size:11.5px; font-weight:800; color:#7dd3fc;">
            ${escapeHtml(shortSeat(it.from || '?'))} ▶ ${escapeHtml(shortSeat(it.to || '?'))}
            <span style="color:#6ee7b7; margin-left:6px;">[${escapeHtml(it.state)}]</span>
            ${it.slice ? `<span style="color:#fcd34d; margin-left:6px;">🏷️ ${escapeHtml(it.slice)}</span>` : ''}
          </div>
          <div style="font-size:12.5px; color:#f8fafc; margin-top:4px; line-height:1.4;">${escapeHtml(it.summary || it.id)}</div>
          ${renderContextBadgesHtml(ctx, it)}
        </div>
        <button type="button" class="action-pill" title="${escapeHtml(fullCmd)}" data-cmd="${escapeHtml(fullCmd)}" onclick="copyCmd(this.dataset.cmd)">${CMD_COPY_LABEL_HTML}</button>
      </div>

      ${driftHtml}

      <div>
        <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#94a3b8; margin-bottom:5px; letter-spacing:0.5px;">${escapeHtml(td('ctx.lineageTitle'))}</div>
        <div class="ctx-lineage-rail">${chainCards}</div>
        ${lin.blocker ? `
          <div class="ctx-chip-row" style="margin-top:6px;">
            <span style="font-family:var(--font-mono); font-size:10.5px; color:#fed7aa; font-weight:700;">${escapeHtml(td('ctx.blockedBy'))}</span>
            ${lin.blocker.id
              ? `<button type="button" class="ctx-chip is-blocker is-clickable" data-qitem="${escapeHtml(lin.blocker.id)}" onclick="openQueueItemContext(this.dataset.qitem)">🧱 #${escapeHtml(lin.blocker.id.slice(-8))} ${escapeHtml(lin.blocker.summary || lin.blocker.to || '')}</button>`
              : `<span class="ctx-chip is-blocker">🧱 ${escapeHtml(lin.blocker.summary)}</span>`}
          </div>
        ` : ''}
        ${lin.dependents && lin.dependents.length ? `
          <div class="ctx-chip-row" style="margin-top:6px;">
            <span style="font-family:var(--font-mono); font-size:10.5px; color:#7dd3fc; font-weight:700;">${escapeHtml(td('ctx.waitingOnThis'))}</span>
            ${lin.dependents.map(dep => `<button type="button" class="ctx-chip is-clickable" data-qitem="${escapeHtml(dep.id)}" onclick="openQueueItemContext(this.dataset.qitem)">⏳ ${escapeHtml(shortSeat(dep.to || ''))} · #${escapeHtml(dep.id.slice(-8))}</button>`).join('')}
          </div>
        ` : ''}
        ${lin.parentRef ? `
          <div class="ctx-chip-row" style="margin-top:6px;">
            <span style="font-family:var(--font-mono); font-size:10.5px; color:#cbd5e1; font-weight:700;">${escapeHtml(td('ctx.parentTask'))}</span>
            <button type="button" class="ctx-chip is-clickable" data-qitem="${escapeHtml(lin.parentRef.id)}" onclick="openQueueItemContext(this.dataset.qitem)">🔗 #${escapeHtml(lin.parentRef.id.slice(-8))} ${escapeHtml(lin.parentRef.summary || '')}</button>
          </div>
        ` : ''}
      </div>

      ${artifactChips.length ? `
        <div>
          <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#94a3b8; margin-bottom:5px; letter-spacing:0.5px;">${escapeHtml(td('ctx.artifactsTitle'))}</div>
          <div class="ctx-chip-row">${artifactChips.join('')}</div>
        </div>
      ` : ''}

      ${decs.length ? `
        <div>
          <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#94a3b8; margin-bottom:5px; letter-spacing:0.5px;">${escapeHtml(td('ctx.decisionsTitle'))}</div>
          <div style="display:flex; flex-direction:column; gap:4px;">
            ${decs.map(d => `<div style="font-size:11px; color:#cbd5e1; background:rgba(15,23,42,0.55); border-left:2px solid #a855f7; padding:5px 8px; border-radius:4px;"><b style="color:#e9d5ff;">${escapeHtml(d.time || '')}</b> ${escapeHtml(d.decision || '')}${d.reason ? ` — <span style="color:#94a3b8;">${escapeHtml(d.reason)}</span>` : ''}</div>`).join('')}
          </div>
        </div>
      ` : ''}

      <div>
        <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#94a3b8; margin-bottom:5px; letter-spacing:0.5px;">${escapeHtml(td('ctx.bodyTitle'))}</div>
        <pre class="ctx-body-pre">${escapeHtml(it.body || td('ctx.emptyBody'))}</pre>
      </div>

      ${it.resolution ? `
        <div>
          <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#6ee7b7; margin-bottom:5px; letter-spacing:0.5px;">${escapeHtml(td('ctx.resolutionTitle'))}</div>
          <pre class="ctx-body-pre" style="max-height:130px; border-color:rgba(16,185,129,0.35);">${escapeHtml(it.resolution)}</pre>
        </div>
      ` : ''}

      ${lin.siblings && lin.siblings.length ? `
        <div>
          <div style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:#94a3b8; margin-bottom:5px; letter-spacing:0.5px;">${escapeHtml(td('ctx.siblingsTitle'))}</div>
          <div class="ctx-chip-row">
            ${lin.siblings.map(s => `<button type="button" class="ctx-chip is-clickable" data-qitem="${escapeHtml(s.id)}" onclick="openQueueItemContext(this.dataset.qitem)">${escapeHtml(shortSeat(s.from || '?'))}▶${escapeHtml(shortSeat(s.to || '?'))} (${escapeHtml(s.state)})</button>`).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}
