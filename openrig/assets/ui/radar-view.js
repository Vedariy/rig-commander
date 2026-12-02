/**
 * Dark Cockpit Wait Radar View (Zero-Build Native ESM).
 * Pure model & HTML renderers with zero DOM/window coupling:
 * - Mathematically honest tab counts (All = Blockers + Tasks; system noise folded cleanly)
 * - Grouped compact SHELL crash card (4x height reduction, 1-click per-seat relaunch preserved)
 * - Strict Dark Cockpit color hierarchy (crimson strictly for P0 HITL, calm amber for P1, quiet slate for tasks)
 * - Same-rig deduplication on actor flows (dev-owner → dev-check-devin + single @rig chip)
 */
import { DECISION_STREAM_FILTERS, filterDecisionStreamBySource } from '../domain/decision-stream.js';
import { planRadarBatchActions } from '../domain/batch-actions.js';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

/**
 * Splits "seat@rig" or "seat (rig)" into { name, rig } for compact single-line display.
 */
export function splitSeatRig(rawLabel = '') {
  const clean = String(rawLabel || '').trim();
  if (!clean) return { name: '', rig: '' };
  const atIdx = clean.lastIndexOf('@');
  if (atIdx > 0 && atIdx < clean.length - 1 && !/\s/.test(clean.slice(atIdx + 1))) {
    return { name: clean.slice(0, atIdx), rig: clean.slice(atIdx + 1) };
  }
  const paren = clean.match(/^(.+?)\s*\(([^()]+)\)$/);
  if (paren) {
    return { name: paren[1].trim(), rig: paren[2].trim() };
  }
  return { name: clean, rig: '' };
}

/**
 * Deduplicates shared @rig across from → to actor labels so task flows stay on 1 crisp line.
 */
export function formatRadarActorFlow(fromRaw = '', toRaw = '') {
  const from = splitSeatRig(fromRaw);
  const to = splitSeatRig(toRaw);
  if (from.rig && to.rig && from.rig === to.rig) {
    return {
      fromLabel: from.name,
      toLabel: to.name,
      sharedRig: from.rig
    };
  }
  return {
    fromLabel: String(fromRaw || '').trim(),
    toLabel: String(toRaw || '').trim(),
    sharedRig: ''
  };
}

/**
 * Partitions filtered radar items into mathematically honest buckets:
 * primary (blockers + tasks) so All === Blockers + Tasks, plus folded systemSignals.
 */
export function partitionRadarItems(items = [], filter = 'all') {
  const list = Array.isArray(items) ? items : [];
  const blockers = [];
  const tasks = [];
  const systemSignals = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    if (item.category === 'blocker') blockers.push(item);
    else if (item.category === 'system') systemSignals.push(item);
    else tasks.push(item);
  }
  const primary = list.filter(item => item && item.category !== 'system');
  const activeItems = filter === 'blockers'
    ? blockers
    : filter === 'tasks'
      ? tasks
      : primary;
  return {
    blockers,
    tasks,
    systemSignals,
    counts: {
      all: blockers.length + tasks.length,
      blockers: blockers.length,
      tasks: tasks.length,
      system: systemSignals.length
    },
    activeItems
  };
}

function renderShellGroupCard(shellItems, { td, selectedAgentId = '', renderActionBtn }) {
  const rowsHtml = shellItems.map(w => {
    const safeSeat = esc(w.seatId || '');
    const parsed = splitSeatRig(w.seatId || w.from);
    const isSel = Boolean(w.seatId && w.seatId === selectedAgentId);
    const btnHtml = w.action && typeof renderActionBtn === 'function'
      ? renderActionBtn(w.action, {
          className: 'radar-shell-row-btn',
          stopPropagation: true,
          compactLabel: `🔄 ${td('radar.restartShort')}`
        })
      : '';
    const secondaryHtml = Array.isArray(w.secondaryChips) && w.secondaryChips.length > 0
      ? w.secondaryChips.map(ch => `<span class="wait-secondary-chip">${esc(ch.label)}</span>`).join('')
      : '';
    return `
      <div class="wait-shell-row${isSel ? ' is-selected-row' : ''}"
           data-seat="${safeSeat}"
           onmouseenter="if (this.getAttribute('data-seat')) setHoverAgent(this.getAttribute('data-seat'))"
           onmouseleave="if (this.getAttribute('data-seat')) setHoverAgent(null)"
           onclick="if (this.getAttribute('data-seat')) focusFromRadar(this.getAttribute('data-seat'), 'focus')">
        <div class="wait-shell-row-id">
          <strong class="wait-shell-seat">${esc(parsed.name || w.from)}</strong>
          ${parsed.rig ? `<span class="wait-rig-tag">@${esc(parsed.rig)}</span>` : ''}
          ${secondaryHtml}
        </div>
        ${btnHtml}
      </div>`;
  }).join('');

  const batchBtnHtml = shellItems.length >= 2
    ? `<button type="button" class="radar-shell-batch-btn" data-batch-id="batch_hygiene_shells" onclick="event.stopPropagation(); if (typeof runRadarBatchAction === 'function') runRadarBatchAction('batch_hygiene_shells')" title="${esc(td('resilience.hygieneTitle') || td('radar.batchShellPlan', { n: shellItems.length }))}">🩺 ${esc(td('radar.batchShellPlan', { n: shellItems.length }))}</button>`
    : '';

  return `
    <div class="wait-card is-compact-alert is-p1-alert wait-shell-group" style="--wait-color:#f59e0b; --wait-wash:rgba(245, 158, 11, 0.10);">
      <div class="wait-compact-head">
        <span class="wait-prio-tag is-p1">SHELL</span>
        <strong class="wait-seat-name">${esc(td('radar.shellGroupTitle'))} · ${shellItems.length}</strong>
        ${batchBtnHtml}
      </div>
      <div class="wait-shell-list">${rowsHtml}</div>
    </div>`;
}

function renderSingleCard(w, {
  td,
  lang = 'en',
  selectedAgentId = '',
  groupBtn = '',
  descKey = '',
  expandedRadarDescs = null,
  renderActionBtn = null,
  agents = []
}) {
  const safeSeat = esc(w.seatId || '');
  const isSelectedHitlInRight = Boolean(w.seatId && w.seatId === selectedAgentId && w.prio === 0);
  const radarActionDesc = w.action || (w.seatId && w.actionLabel
    ? { id: 'focus_seat', transport: 'select_seat', seatId: w.seatId, payload: '', label: w.actionLabel, tone: 'default' }
    : null);
  const quickActionBtn = isSelectedHitlInRight
    ? ''
    : (radarActionDesc && typeof renderActionBtn === 'function'
      ? renderActionBtn(radarActionDesc, {
          className: `radar-quick-btn ${w.actionKind === 'tmux' ? 'urgent' : ''}`,
          stopPropagation: true
        })
      : '');
  const secondaryChipsHtml = Array.isArray(w.secondaryChips) && w.secondaryChips.length > 0
    ? w.secondaryChips.map(ch => `<span class="wait-secondary-chip">${esc(ch.label)}</span>`).join('')
    : '';

  const isRoutineRow = w.prio >= 3 && w.slice === 'active' && !quickActionBtn && !groupBtn && secondaryChipsHtml === '';
  if (isRoutineRow) {
    const agentObj = Array.isArray(agents) ? agents.find(a => a.id === w.seatId) : null;
    const ctxText = agentObj && typeof agentObj.ctxPct === 'number' ? `${Math.round(agentObj.ctxPct)}%` : '';
    const parsed = splitSeatRig(w.seatId || w.from);
    return `
      <div class="wait-card is-routine-row${w.seatId === selectedAgentId ? ' is-selected-card' : ''}" style="--wait-color:${esc(w.color || '#38bdf8')};"
           data-seat="${safeSeat}"
           title="${esc(td('radar.routineWorking'))}"
           onmouseenter="if (this.getAttribute('data-seat')) setHoverAgent(this.getAttribute('data-seat'))"
           onmouseleave="if (this.getAttribute('data-seat')) setHoverAgent(null)"
           onclick="if (this.getAttribute('data-seat')) focusFromRadar(this.getAttribute('data-seat'), 'focus')">
        <span class="routine-dot" aria-hidden="true">●</span>
        <span class="routine-name">${esc(parsed.name || w.from)}</span>
        ${ctxText ? `<span class="routine-ctx">${esc(ctxText)}</span>` : ''}
      </div>`;
  }

  // Compact Dark Cockpit alert cards for P0 HITL, P1 CTX, single SHELL, and PARKED
  const isCompactAlert = (w.prio === 0 || w.prio === 0.8 || w.kind === 'ctx' || w.kind === 'shell' || w.kind === 'parked') && !groupBtn;
  if (isCompactAlert) {
    const isP0 = w.prio === 0;
    const isShell = w.kind === 'shell';
    const isParked = w.kind === 'parked';
    const tagText = isP0 ? 'P0' : isShell ? 'SHELL' : isParked ? 'PARKED' : w.slice;
    const parsed = splitSeatRig(w.seatId || w.from);
    const reasonText = isP0
      ? String(w.state || '').replace(/^P0\s*[·•:\-]\s*/i, '')
      : (isShell || isParked) ? '' : w.state;
    const compactSummary = isP0
      ? (w.needsInputReason
        ? esc(w.needsInputReason)
        : (lang === 'en' ? 'Waiting on terminal confirmation — answer in Inspector.' : 'Ждёт подтверждения в терминале — ответьте в инспекторе.'))
      : isShell
        ? esc(td('radar.shellCompactDesc'))
        : esc(String(w.summary || ''));
    const washColor = isP0 ? 'rgba(255, 0, 85, 0.14)' : 'rgba(245, 158, 11, 0.10)';
    return `
      <div class="wait-card is-compact-alert ${isP0 ? 'is-p0-alert' : 'is-p1-alert'}${w.seatId === selectedAgentId ? ' is-selected-card' : ''}" style="--wait-color:${esc(w.color || '#f59e0b')}; --wait-wash:${washColor};"
           data-seat="${safeSeat}"
           onmouseenter="if (this.getAttribute('data-seat')) setHoverAgent(this.getAttribute('data-seat'))"
           onmouseleave="if (this.getAttribute('data-seat')) setHoverAgent(null)"
           onclick="if (this.getAttribute('data-seat')) focusFromRadar(this.getAttribute('data-seat'), 'focus')">
        <div class="wait-compact-head">
          <span class="wait-prio-tag ${isP0 ? 'is-p0' : 'is-p1'}">${esc(tagText)}</span>
          <strong class="wait-seat-name">${esc(parsed.name || w.from)}</strong>
          ${parsed.rig ? `<span class="wait-rig-tag">@${esc(parsed.rig)}</span>` : ''}
          ${secondaryChipsHtml}
          ${reasonText ? `<span class="wait-reason-chip">${esc(reasonText)}</span>` : ''}
        </div>
        <div class="wait-compact-summary">${compactSummary}</div>
        ${quickActionBtn}
      </div>`;
  }

  // Calm Dark Cockpit task / handoff card with same-rig deduplication & 2-line clamped summary
  const flow = formatRadarActorFlow(w.from, w.to);
  const renderActorHtml = (rawLabel) => {
    const parsed = splitSeatRig(rawLabel);
    if (parsed.rig && !flow.sharedRig) {
      return `${esc(parsed.name)}<span class="wait-inline-rig"> @${esc(parsed.rig)}</span>`;
    }
    return esc(rawLabel);
  };
  const rawSummary = String(w.summary || '');
  const isLongDesc = rawSummary.length > 105;
  const isDescOpen = Boolean(expandedRadarDescs && expandedRadarDescs.has(descKey));
  const accentColor = w.category === 'system'
    ? '#64748b'
    : (w.color === '#00ff9d' || w.color === '#10b981') ? '#10b981' : (w.color || '#f59e0b');
  return `
    <div class="wait-card is-task-card${w.category === 'system' ? ' is-system-card' : ''}${w.seatId === selectedAgentId ? ' is-selected-card' : ''}" style="--wait-color:${esc(accentColor)};"
         data-seat="${safeSeat}"
         onmouseenter="if (this.getAttribute('data-seat')) setHoverAgent(this.getAttribute('data-seat'))"
         onmouseleave="if (this.getAttribute('data-seat')) setHoverAgent(null)"
         onclick="if (this.getAttribute('data-seat')) focusFromRadar(this.getAttribute('data-seat'), 'focus')">
      <div class="wait-task-head">
        <div class="wait-flow-inline">
          <span class="wait-actor-name">${renderActorHtml(flow.fromLabel)}</span>
          <span class="wait-arrow" aria-hidden="true">→</span>
          <span class="wait-actor-name is-target">${renderActorHtml(flow.toLabel)}</span>
        </div>
        ${flow.sharedRig ? `<span class="wait-rig-tag">@${esc(flow.sharedRig)}</span>` : ''}
        ${groupBtn}
      </div>
      <div class="wait-meta-row">
        <span class="wait-slice-label">${esc(w.slice || '—')}</span>
        <span class="wait-meta-right">
          ${secondaryChipsHtml}
          <span class="wait-state-pill" style="color:${esc(accentColor)};">${esc(w.state || '')}</span>
        </span>
      </div>
      ${rawSummary ? `<div class="${isLongDesc ? `wait-desc-clamped${isDescOpen ? ' expanded' : ''}` : 'wait-task-desc'}">${esc(rawSummary)}</div>` : ''}
      ${isLongDesc ? `<button type="button" class="wait-desc-toggle" data-desc-key="${esc(descKey)}" onclick="event.stopPropagation(); toggleRadarDesc(this.getAttribute('data-desc-key'))">${esc(isDescOpen ? td('radar.collapseDesc') : td('radar.expandDesc'))}</button>` : ''}
      ${quickActionBtn}
    </div>`;
}

/**
 * Pure renderer for the entire Wait Radar list body, returning HTML + honest header/tab counts.
 */
export function renderWaitRadarListHtml(items, {
  filter = 'all',
  td,
  lang = 'en',
  selectedAgentId = '',
  expandedRadarGroups = new Set(),
  expandedRadarDescs = new Set(),
  isFlatNoEdges = false,
  renderActionBtn = null,
  agents = [],
  batchContext = null,
  armedBatchId = '',
  busyBatchId = ''
} = {}) {
  const { activeItems, systemSignals, counts } = partitionRadarItems(items, filter);
  const batchPlans = planRadarBatchActions(activeItems, batchContext || {});
  const writeBatchPlans = batchPlans.filter(p => p.requiresWrite);

  // Extract 2+ homogeneous SHELL crashes into 1 compact grouped Dark Cockpit card
  const shellItems = activeItems.filter(w => w.kind === 'shell');
  const groupShells = shellItems.length >= 2;
  const nonGroupedShellItems = groupShells ? activeItems.filter(w => w.kind !== 'shell') : activeItems;

  // Group remaining repeated homogeneous entries (e.g. repeated wakes / queue rows)
  const groups = [];
  const groupByKey = new Map();
  for (const w of nonGroupedShellItems) {
    const sumPrefix = String(w.summary || '').replace(/\s+/g, ' ').slice(0, 38);
    const key = `${w.from}|${w.to}|${w.state}|${sumPrefix}`;
    let g = groupByKey.get(key);
    if (!g) {
      g = { key, items: [w], lead: w };
      groupByKey.set(key, g);
      groups.push(g);
    } else {
      g.items.push(w);
    }
  }

  let foldedHealthyCount = 0;
  let shellGroupInserted = false;
  const cards = [];

  if (writeBatchPlans.length > 0) {
    const btnsHtml = writeBatchPlans.map(plan => {
      const isArmed = armedBatchId === plan.id && !plan.disabled;
      const isBusy = busyBatchId === plan.id;
      const baseLbl = plan.id === 'batch_compact_ctx'
        ? `🗜️ ${td('radar.batchCompact', { n: plan.count })}`
        : `▶ ${td('radar.batchWake', { n: plan.count })}`;
      const label = isBusy
        ? td('radar.batchRunning', { n: plan.count })
        : (isArmed ? `⚠️ ${td('radar.batchConfirm', { n: plan.count })}` : baseLbl);
      const disabledTitle = plan.disabledReason === 'read_only'
        ? td('radar.batchBlockedReadOnly')
        : (plan.disabledReason === 'paused' || plan.disabledReason === 'input_locked'
            ? td('radar.batchBlockedPaused')
            : `${plan.payload} → ${plan.seatIds.join(', ')}`);
      return `<button type="button" class="radar-batch-btn${isArmed ? ' is-armed' : ''}" data-batch-id="${esc(plan.id)}"${plan.disabled || isBusy ? ' disabled' : ''} title="${esc(disabledTitle)}" onclick="event.stopPropagation(); if (typeof runRadarBatchAction === 'function') runRadarBatchAction(this.getAttribute('data-batch-id'))">${esc(label)}</button>`;
    }).join('');
    cards.push(`<div class="radar-batch-bar" id="radarBatchBar">${btnsHtml}</div>`);
  }

  if (activeItems.length === 0) {
    cards.push(`<div class="wait-card is-empty-card"><div class="wait-empty-text">${esc(td('radar.empty'))}</div></div>`);
  } else {
    for (const g of groups) {
      // Insert grouped SHELL card right after P0/P0.8 items (prio < 1.1) and before tasks (prio >= 1.2)
      if (groupShells && !shellGroupInserted && (g.lead.prio ?? 1.5) > 1.1) {
        cards.push(renderShellGroupCard(shellItems, { td, selectedAgentId, renderActionBtn }));
        shellGroupInserted = true;
      }
      const isExpanded = expandedRadarGroups.has(g.key);
      const listToRender = isExpanded ? g.items : [g.lead];
      for (let idx = 0; idx < listToRender.length; idx++) {
        const w = listToRender[idx];
        const isRoutineRow = w.prio >= 3 && w.slice === 'active' && !w.action && !w.actionLabel && g.items.length === 1 && !(Array.isArray(w.secondaryChips) && w.secondaryChips.length > 0);
        if (isRoutineRow && isFlatNoEdges && filter !== 'tasks') {
          foldedHealthyCount += 1;
          continue;
        }
        const safeKey = esc(g.key);
        const groupBtn = g.items.length > 1 && idx === 0
          ? `<button type="button" class="wait-group-badge" data-group-key="${safeKey}" onclick="event.stopPropagation(); toggleRadarGroup(this.getAttribute('data-group-key'))">${esc(isExpanded ? td('radar.groupCollapse', { n: g.items.length }) : td('radar.groupSimilar', { n: g.items.length }))}</button>`
          : '';
        cards.push(renderSingleCard(w, {
          td,
          lang,
          selectedAgentId,
          groupBtn,
          descKey: `${g.key}|${idx}`,
          expandedRadarDescs,
          renderActionBtn,
          agents
        }));
      }
    }
    if (groupShells && !shellGroupInserted) {
      cards.push(renderShellGroupCard(shellItems, { td, selectedAgentId, renderActionBtn }));
    }
  }

  if (foldedHealthyCount > 0) {
    cards.push(`<div class="wait-healthy-summary">${esc(td('radar.healthySummary', { n: foldedHealthyCount }))}</div>`);
  }

  // Fold low-priority system signals cleanly in 'all' view so they stay accessible without breaking All = Blockers + Tasks
  if (filter === 'all' && systemSignals.length > 0) {
    const sysOpen = expandedRadarGroups.has('__system_signals__');
    const sysCards = systemSignals.map((w, idx) => renderSingleCard(w, {
      td,
      lang,
      selectedAgentId,
      groupBtn: '',
      descKey: `sys|${idx}`,
      expandedRadarDescs,
      renderActionBtn,
      agents
    })).join('');
    cards.push(`
      <details class="wait-system-fold"${sysOpen ? ' open' : ''} ontoggle="if (this.open) expandedRadarGroups.add('__system_signals__'); else expandedRadarGroups.delete('__system_signals__');">
        <summary>⚙ ${esc(td('radar.systemSignalsFold', { n: systemSignals.length }))}</summary>
        <div class="wait-system-fold-body">${sysCards}</div>
      </details>`);
  }

  const displayedGroupCount = groups.length + (groupShells ? 1 : 0);
  const badgeText = displayedGroupCount < activeItems.length
    ? `${displayedGroupCount} ${td('radar.groups')} (${activeItems.length})`
    : `${activeItems.length} ${td('radar.inLoop')}`;

  return {
    html: cards.join(''),
    counts,
    badgeText,
    shellGroupedCount: groupShells ? shellItems.length : 0,
    foldedHealthyCount,
    batchPlans
  };
}

/**
 * Pure Dark Cockpit renderer for the Unified Operational Decision Stream in the left rail.
 * Collapses to a single quiet 26px line when empty; shows source filter chips, deep-links,
 * and compact source-attributed cards when populated.
 */
export function renderDecisionStreamHtml(decisions = [], {
  td,
  collapsed = false,
  limit = 5,
  sourceFilter = 'all',
  showAll = false
} = {}) {
  const list = Array.isArray(decisions) ? decisions : [];
  const count = list.length;
  const titleText = td('radar.decisionsTitle');
  const isOpen = count > 0 && !collapsed;

  if (count === 0) {
    return `
      <details class="decisions-stream-drawer is-empty" id="decisionsStreamDrawer">
        <summary class="decisions-stream-summary">
          <span class="decisions-stream-title">📜 ${esc(titleText)}</span>
          <span class="decisions-stream-count">0</span>
        </summary>
        <div class="decisions-stream-empty">${esc(td('radar.decisionsEmpty'))}</div>
      </details>`;
  }

  const scoped = filterDecisionStreamBySource(list, sourceFilter);
  const showFilterRow = scoped.distinctSources >= 2 || scoped.activeFilter !== 'all';
  const filterRowHtml = showFilterRow
    ? `<div class="decisions-filter-row" role="tablist" aria-label="${esc(titleText)}">${DECISION_STREAM_FILTERS
        .filter(key => key === 'all' || scoped.counts[key] > 0 || scoped.activeFilter === key)
        .map(key => {
          const isAct = scoped.activeFilter === key;
          const cnt = scoped.counts[key] ?? 0;
          const lbl = td(`radar.decFilter.${key}`) || key;
          return `<button type="button" class="dec-filter-chip is-src-${esc(key)}${isAct ? ' active' : ''}" data-dec-filter="${esc(key)}" aria-pressed="${isAct ? 'true' : 'false'}" onclick="event.stopPropagation(); if (typeof setDecisionStreamFilter === 'function') setDecisionStreamFilter(this.getAttribute('data-dec-filter'))">${esc(lbl)} <span class="dec-filter-cnt">${cnt}</span></button>`;
        }).join('')}</div>`
    : '';

  const effectiveLimit = showAll ? scoped.items.length : Math.max(1, limit);
  const shown = scoped.items.slice(0, effectiveLimit);
  const cardsHtml = shown.length > 0
    ? shown.map(d => {
        const src = String(d.source || 'shift');
        const srcLabel = td(`radar.decSrc.${src}`) || src.toUpperCase();
        const statusCls = d.status === 'failed' ? 'is-fail' : (d.status === 'warn' ? 'is-warn' : (d.status === 'verified' ? 'is-ok' : ''));
        const clickAttrs = d.qitemId
          ? ` data-qitem="${esc(d.qitemId)}" onclick="openQueueItemContext(this.getAttribute('data-qitem'))"`
          : (d.seatId
              ? ` data-seat="${esc(d.seatId)}" onclick="focusFromRadar(this.getAttribute('data-seat'), 'focus')"`
              : (src === 'auto'
                  ? ` onclick="if (typeof openGuardrailsModal === 'function') openGuardrailsModal('auto-consent')"`
                  : (src === 'ai' ? ` onclick="if (typeof openGuardrailsModal === 'function') openGuardrailsModal('evaluator')"` : '')));
        const clickableCls = clickAttrs ? ' is-clickable' : '';
        const detailText = String(d.detail || '').replace(/\s+/g, ' ').trim();
        const deepLinkHtml = src === 'auto'
          ? `<button type="button" class="dec-deep-link is-src-auto" onclick="event.stopPropagation(); if (typeof openGuardrailsModal === 'function') openGuardrailsModal('auto-consent')">${esc(td('radar.decPolicyLink'))}</button>`
          : (src === 'ai'
              ? `<button type="button" class="dec-deep-link is-src-ai" onclick="event.stopPropagation(); if (typeof openGuardrailsModal === 'function') openGuardrailsModal('evaluator')">${esc(td('radar.decEvalLink'))}</button>`
              : '');
        return `
      <div class="dec-card is-src-${esc(src)}${clickableCls}"${clickAttrs} title="${esc(`${d.title}${detailText ? ' — ' + detailText : ''}`)}">
        <div class="dec-card-head">
          <span class="dec-src-badge is-src-${esc(src)}">${esc(srcLabel)}</span>
          ${d.statusIcon ? `<span class="dec-status-icon ${statusCls}">${esc(d.statusIcon)}</span>` : ''}
          <span class="dec-card-title">${esc(d.title)}</span>
          ${deepLinkHtml}
          <span class="dec-card-time">${esc(d.timeLabel || d.time || '')}</span>
        </div>
        ${detailText ? `<div class="dec-card-detail">${esc(detailText)}</div>` : ''}
      </div>`;
      }).join('')
    : `<div class="decisions-stream-empty">${esc(td('radar.decEmptyFiltered'))} <button type="button" class="decisions-digest-link" onclick="event.stopPropagation(); if (typeof setDecisionStreamFilter === 'function') setDecisionStreamFilter('all')">${esc(td('radar.decResetFilter'))}</button></div>`;

  const moreBtnHtml = scoped.items.length > Math.max(1, limit)
    ? `<button type="button" class="decisions-more-btn" onclick="event.stopPropagation(); if (typeof toggleDecisionsShowAll === 'function') toggleDecisionsShowAll()">${esc(showAll ? td('radar.decShowLess') : td('radar.decShowMore', { n: scoped.items.length }))}</button>`
    : '';

  const displayCount = scoped.activeFilter === 'all' ? `${count}` : `${scoped.items.length}/${count}`;
  return `
    <details class="decisions-stream-drawer" id="decisionsStreamDrawer"${isOpen ? ' open' : ''} ontoggle="window.__decisionsDrawerCollapsed = !this.open;">
      <summary class="decisions-stream-summary">
        <span class="decisions-stream-title">📜 ${esc(titleText)}</span>
        <span class="decisions-stream-meta">
          <span class="decisions-stream-count">${esc(displayCount)}</span>
          <button type="button" class="decisions-digest-link" onclick="event.preventDefault(); event.stopPropagation(); if (typeof openShiftDigestModal === 'function') openShiftDigestModal();">${esc(td('radar.decisionsAllDigest'))}</button>
        </span>
      </summary>
      ${filterRowHtml}
      <div class="decisions-stream-list">${cardsHtml}</div>
      ${moreBtnHtml}
    </details>`;
}
