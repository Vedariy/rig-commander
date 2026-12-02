/**
 * Pure zero-DOM Shift Handover / Catch-Up Digest UI view builder.
 * Directly importable in `node --test` and browser ES modules.
 */
import { escapeHtml, shortSeat } from '../domain/format.js';
import { formatTokensShort } from '../domain/thermal.js';
import { tDeck } from '../domain/i18n.js';

export function renderShiftDigestModalHtml(digest, opts = {}) {
  if (!digest) return '';
  const {
    lang = 'ru',
    td = (key, vars) => tDeck(lang, key, vars),
    activeDigestWindow = 8,
    activeDigestFilter = 'all',
    activeDigestSliceFilter = '',
    shiftSessionPrevVisitMs = 0,
    fallbackHistoryMeta = null,
    selectedShiftId = '',
    rotateFormOpen = false,
    readOnlyMode = false
  } = opts;

  const k = digest.kpis || {};
  const locale = lang === 'en' ? 'en-US' : 'ru-RU';
  const activeShift = digest.activeShift || null;
  const recentShifts = Array.isArray(digest.recentShifts) ? digest.recentShifts : [];
  const viewingShift = digest.viewingShift || null;
  const epicHistory = digest.epicHistory || {};
  const shiftComp = digest.shiftComparison || null;

  const winButtons = [];
  if (activeShift && !viewingShift) {
    winButtons.push(['shift', `📋 ${td('digest.winShift')}`]);
  }
  if (shiftSessionPrevVisitMs > 0 && !viewingShift) {
    winButtons.push(['visit', `⏱ ${td('digest.winVisit')}`]);
  }
  if (!viewingShift) {
    winButtons.push([1, td('digest.win1h')], [4, td('digest.win4h')], [8, td('digest.win8h')], [24, td('digest.win24h')]);
  }

  const fmtShiftOptTime = (iso) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`;
    } catch { return ''; }
  };

  const shiftSelectorHtml = (activeShift || recentShifts.length > 0) ? `
    <div class="digest-shift-ledger-bar">
      <div class="digest-shift-selector-wrap">
        <span class="digest-shift-lbl">${escapeHtml(td('digest.shiftSelectorLabel'))}</span>
        <select class="digest-shift-select" aria-label="${escapeHtml(td('digest.shiftSelectorLabel'))}" onchange="selectShiftLedgerRecord(this.value)">
          <option value=""${!selectedShiftId ? ' selected' : ''}>${escapeHtml(td('digest.shiftCurrentOpt', { label: (activeShift && activeShift.label) || td('digest.winShift') }))}</option>
          ${recentShifts.map(sh => {
            const sk = sh.kpis || {};
            const optText = `${sh.label} (${fmtShiftOptTime(sh.endedAt)} · ${sk.completedSlicesCount || 0}✓/${sk.epicsCount || 0}ep)`;
            return `<option value="${escapeHtml(sh.shiftId)}"${selectedShiftId === sh.shiftId ? ' selected' : ''}>${escapeHtml(optText)}</option>`;
          }).join('')}
        </select>
      </div>
      ${viewingShift
        ? `<button type="button" class="action-pill" style="font-size:10.5px;" onclick="selectShiftLedgerRecord('')">${escapeHtml(td('digest.backToCurrent'))}</button>`
        : (!readOnlyMode
            ? `<button type="button" class="action-pill digest-rotate-btn" onclick="toggleRotateShiftForm()">${escapeHtml(td('digest.rotateBtn'))}</button>`
            : '')}
    </div>
    ${rotateFormOpen && !viewingShift && !readOnlyMode ? `
      <div class="digest-rotate-form">
        <div class="digest-rotate-form-title">📋 ${escapeHtml(td('digest.rotateTitle'))}</div>
        <div class="digest-rotate-form-row">
          <input id="shiftRotateNextLabel" type="text" class="digest-rotate-input" maxlength="96" placeholder="${escapeHtml(td('digest.rotateLabelPlaceholder'))}" />
          <input id="shiftRotateNote" type="text" class="digest-rotate-input" maxlength="240" placeholder="${escapeHtml(td('digest.rotateNotePlaceholder'))}" />
          <button type="button" class="action-pill key-proceed" style="font-weight:700; white-space:nowrap;" onclick="submitRotateShift()">${escapeHtml(td('digest.rotateConfirmBtn'))}</button>
          <button type="button" class="action-pill" onclick="toggleRotateShiftForm(false)">${escapeHtml(td('digest.rotateCancelBtn'))}</button>
        </div>
      </div>` : ''}
    ${viewingShift ? `
      <div class="digest-archived-banner">
        <span>🗂️ ${escapeHtml(td('digest.viewingArchived', { label: viewingShift.label }))}${viewingShift.note ? ` — <em>${escapeHtml(viewingShift.note)}</em>` : ''}</span>
      </div>` : ''}
  ` : '';

  const windowBarHtml = `
    ${shiftSelectorHtml}
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; font-family:var(--font-mono); font-size:11px;">
      <div style="display:inline-flex; gap:4px; flex-wrap:wrap;">
        ${winButtons.map(([wk, lbl]) => `
          <button type="button" class="hud-segment-btn ${String(activeDigestWindow) === String(wk) ? 'active' : ''}" data-digest-win="${escapeHtml(String(wk))}" onclick="setShiftDigestWindow(${typeof wk === 'number' ? wk : `'${wk}'`})">${escapeHtml(lbl)}</button>
        `).join('')}
      </div>
      <span style="color:#64748b; font-size:10.5px;">
        ${escapeHtml(new Date(digest.cutoffIso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }))} → ${escapeHtml(new Date(digest.nowIso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }))}
      </span>
    </div>
  `;

  const fmtSigned = (n) => (n > 0 ? `+${n}` : `${n}`);
  const comparisonBarHtml = shiftComp && !viewingShift ? `
    <div class="digest-compare-bar">
      <span class="digest-compare-title">⇄ ${escapeHtml(td('digest.vsPrevTitle', { label: shiftComp.prevLabel }))}</span>
      <span class="digest-compare-chip ${shiftComp.completedDelta > 0 ? 'is-good' : ''}">${escapeHtml(td('digest.vsDone'))} ${fmtSigned(shiftComp.completedDelta)}</span>
      <span class="digest-compare-chip ${shiftComp.blockedDelta < 0 ? 'is-good' : (shiftComp.blockedDelta > 0 ? 'is-bad' : '')}">${escapeHtml(td('digest.vsBlocked'))} ${fmtSigned(shiftComp.blockedDelta)}</span>
      ${shiftComp.epicsAdvanced && shiftComp.epicsAdvanced.length > 0 ? `<span class="digest-compare-chip is-good">↗ ${escapeHtml(td('digest.vsAdvanced'))}: ${escapeHtml(shiftComp.epicsAdvanced.slice(0, 2).map(e => `${e.epic}${e.deltaPct > 0 ? ` +${e.deltaPct}%` : ''}`).join(', '))}</span>` : ''}
      ${shiftComp.epicsStalled && shiftComp.epicsStalled.length > 0 ? `<span class="digest-compare-chip is-warn">⏸ ${escapeHtml(td('digest.vsStalled'))}: ${escapeHtml(shiftComp.epicsStalled.slice(0, 2).map(e => e.epic).join(', '))}</span>` : ''}
    </div>
  ` : '';

  const kpisHtml = `
    <div class="digest-kpi-grid">
      <div class="digest-kpi is-ok">
        <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('digest.kpiDone'))}</div>
        <div style="font-size:18px; font-weight:800; color:#6ee7b7; margin-top:2px;">${k.completedSlicesCount || 0} <span style="font-size:11px; color:#94a3b8;">(${k.activeSlicesCount || 0} act)</span></div>
        <div style="font-size:9.5px; color:#64748b;">📦 ${k.epicsCount || 0} ${lang === 'en' ? 'epics' : 'эпик.'}${(k.blockedSlicesCount || 0) > 0 ? ` · 🔴 ${k.blockedSlicesCount}` : ''}</div>
      </div>
      <div class="digest-kpi ${(k.openAttentionNowCount || 0) > 0 ? 'is-danger' : 'is-ok'}">
        <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('digest.kpiNow'))}</div>
        <div style="font-size:18px; font-weight:800; color:${(k.openAttentionNowCount || 0) > 0 ? '#fda4af' : '#6ee7b7'}; margin-top:2px;">${k.openAttentionNowCount || 0} <span style="font-size:11px; color:#fecdd3;">(P0: ${k.p0NowCount || 0})</span></div>
      </div>
      <div class="digest-kpi">
        <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('digest.kpiIncidents'))}</div>
        <div style="font-size:18px; font-weight:800; color:#fde68a; margin-top:2px;">${k.incidentsCount || 0}</div>
      </div>
      <div class="digest-kpi">
        <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('digest.kpiActions'))}</div>
        <div style="font-size:18px; font-weight:800; color:#7dd3fc; margin-top:2px;">${k.actionsCount || 0} <span style="font-size:11px; color:#6ee7b7;">(${k.verifiedActionsCount || 0}✓ · ${k.compactionsCount || 0}c)</span></div>
      </div>
      <div class="digest-kpi">
        <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('digest.kpiSpend'))}</div>
        <div style="font-size:17px; font-weight:800; color:#fde68a; margin-top:2px;">~$${(k.spendUsd || 0).toFixed(2)}</div>
        <div style="font-size:9.5px; color:#64748b;">${formatTokensShort(k.totalTokens || 0)} • ${escapeHtml(k.spendSource === 'checkpoints' ? td('digest.spendDelta') : td('digest.spend24h'))}</div>
      </div>
    </div>
  `;

  const attnItems = Array.isArray(digest.openAttentionNow) ? digest.openAttentionNow : [];
  const attentionHtml = `
    <div class="digest-sec-title" style="color:${attnItems.length > 0 ? '#fda4af' : '#6ee7b7'};">
      <span>${escapeHtml(td('digest.secAttention'))} (${attnItems.length})</span>
    </div>
    ${attnItems.length === 0
      ? `<div style="padding:10px 12px; font-family:var(--font-mono); font-size:11.5px; color:#86efac; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28); border-radius:7px;">${escapeHtml(td('digest.allQuietNow'))}</div>`
      : `<div style="display:flex; flex-direction:column; gap:6px;">
          ${attnItems.map(item => {
            const btnLabel = item.actionTransport === 'modal_terminal'
              ? td('digest.openScreen')
              : (item.actionTransport === 'git_diff' ? td('git.diffBtn') : td('digest.openSeat'));
            return `
              <div class="digest-attn-card ${item.severity === 'p1' ? 'is-p1' : ''}">
                <div style="min-width:0; flex:1;">
                  <div style="font-size:11.5px; font-weight:800; color:#fff;">
                    <span style="color:${item.severity === 'p0' ? '#fda4af' : '#fde68a'};">[${escapeHtml(String(item.severity || 'p1').toUpperCase())}]</span>
                    ${escapeHtml(item.title)}
                  </div>
                  <div style="font-size:10.5px; color:#cbd5e1; margin-top:2px;">${escapeHtml(item.detail || '')}</div>
                </div>
                ${item.seatId ? `<button type="button" class="action-pill" style="white-space:nowrap; font-size:10px;" data-tr="${escapeHtml(item.actionTransport || 'select_seat')}" data-seat="${escapeHtml(item.seatId)}" data-pl="${escapeHtml(item.actionPayload || '')}" onclick="dispatchShiftAttentionAction(this.getAttribute('data-tr'), this.getAttribute('data-seat'), this.getAttribute('data-pl'))">${escapeHtml(btnLabel)}</button>` : ''}
              </div>
            `;
          }).join('')}
        </div>`
    }
  `;

  const epics = Array.isArray(digest.epicRollups) ? digest.epicRollups : [];
  const decisions = Array.isArray(digest.recentDecisions) ? digest.recentDecisions : [];
  const epicsHtml = `
    <div class="digest-sec-title">
      <span>${escapeHtml(td('digest.secEpics'))} (${epics.length}${decisions.length ? ` · ${decisions.length} dec` : ''})</span>
    </div>
    ${epics.length === 0 && decisions.length === 0
      ? `<div style="padding:10px 12px; font-family:var(--font-mono); font-size:11px; color:#94a3b8; background:rgba(15,23,42,0.5); border-radius:7px;">${escapeHtml(td('digest.noEpics'))}</div>`
      : `<div class="digest-epic-list">
          ${epics.map(ep => {
            const epTone = ep.status === 'blocked' ? 'is-blocked' : (ep.status === 'done' ? 'is-done' : 'is-active');
            const epLbl = ep.status === 'blocked' ? td('digest.epicStatusBlocked') : (ep.status === 'done' ? td('digest.epicStatusDone') : td('digest.epicStatusActive'));
            const sliceRowsHtml = (ep.slices || []).map(s => {
              const sIcon = s.status === 'completed' ? '✅' : (s.status === 'blocked' ? '🔴' : (s.status === 'in_qa' ? '🟣' : '🟢'));
              const deltaLbl = s.inShiftDelta === 'closed_in_shift'
                ? td('digest.sliceDeltaClosed')
                : (s.inShiftDelta === 'started_in_shift' ? td('digest.sliceDeltaStarted') : td('digest.sliceDeltaContinued'));
              const isFilt = activeDigestSliceFilter === s.slice;
              const titleText = s.displayTitle || s.slice;
              const showSummary = Boolean(s.latestSummary && s.latestSummary !== titleText);
              const hasSeats = Boolean(s.seats && s.seats.length);
              return `
                <div class="digest-epic-slice-row${isFilt ? ' is-selected' : ''}">
                  <div class="digest-epic-slice-main">
                    <span class="digest-epic-slice-name" title="${escapeHtml(s.slice)}">${sIcon} ${escapeHtml(titleText)}</span>
                    <span class="digest-slice-delta is-${escapeHtml(s.inShiftDelta)}">${escapeHtml(deltaLbl)}</span>
                    ${s.qaRounds > 0 ? `<span class="digest-slice-qa">🪃${s.qaRounds}</span>` : ''}
                    ${s.hasMeter && typeof s.estUsd === 'number' ? `<span class="digest-slice-cost">~$${s.estUsd.toFixed(2)}${s.qaTaxUsd > 0 ? ` · 🔥$${s.qaTaxUsd.toFixed(2)}` : ''}</span>` : ''}
                    ${s.shiftEventsCount > 0 ? `<span class="digest-slice-ev">${escapeHtml(td('digest.shiftCorrEvents', { n: s.shiftEventsCount }))}</span>` : ''}
                  </div>
                  <div class="digest-epic-slice-actions">
                    <button type="button" class="action-pill${isFilt ? ' active' : ''}" style="padding:1px 6px; font-size:9.5px;" data-slice="${escapeHtml(s.slice)}" onclick="setShiftDigestSliceFilter(this.getAttribute('data-slice'))">🔍 ${escapeHtml(td('digest.sliceFilterBtn'))}</button>
                    <button type="button" class="action-pill" style="padding:1px 6px; font-size:9.5px;" data-slice="${escapeHtml(s.slice)}" onclick="closeShiftDigestModal(); openSliceOnGantt(this.getAttribute('data-slice'))">${escapeHtml(td('digest.openGantt'))}</button>
                  </div>
                  ${showSummary || hasSeats ? `<div class="digest-epic-slice-sub">${showSummary ? escapeHtml(s.latestSummary) : ''}${hasSeats ? `${showSummary ? ' · ' : ''}<span style="color:#64748b;">${escapeHtml(s.seats.join(', '))}</span>` : ''}</div>` : ''}
                </div>`;
            }).join('');
            const hist = epicHistory[ep.epic] || null;
            const trailHtml = hist && hist.shiftsSpan >= 2 ? `
              <div class="digest-epic-shift-trail">
                <span class="digest-epic-span-pill">🕒 ${escapeHtml(td('digest.epicShiftSpan', { n: hist.shiftsSpan }))}</span>
                ${hist.stalled ? `<span class="digest-epic-stalled-pill">${escapeHtml(td('digest.epicStalledBadge'))}</span>` : ''}
                <span class="digest-epic-trail-steps">${hist.trail.slice(-4).map(st => `${escapeHtml(st.isCurrent ? (lang === 'en' ? 'Now' : 'Сейчас') : st.label.slice(0, 14))} ${st.progressPct}%`).join(' → ')}</span>
              </div>` : '';
            return `
              <div class="digest-epic-card ${epTone}">
                <div class="digest-epic-head">
                  <span class="digest-epic-title">📦 ${escapeHtml(ep.epic)}</span>
                  <span class="digest-epic-badge ${epTone}">${escapeHtml(epLbl)}</span>
                  <span class="digest-epic-counts">${ep.completedCount}/${ep.totalSlices} · ${ep.progressPct}%</span>
                  ${ep.hasMeter && typeof ep.estUsd === 'number' ? `<span class="digest-epic-cost">~$${ep.estUsd.toFixed(2)}</span>` : ''}
                  ${ep.hasMeter && ep.qaTaxUsd > 0 ? `<span class="digest-epic-qatax">${escapeHtml(td('finops.qaTaxBadge', { usd: ep.qaTaxUsd.toFixed(2), pct: ep.qaTaxPct || 0 }))}</span>` : ''}
                  ${ep.shiftEventsCount > 0 ? `<span class="digest-slice-ev">⚡ ${escapeHtml(td('digest.shiftCorrEvents', { n: ep.shiftEventsCount }))}</span>` : ''}
                </div>
                ${trailHtml}
                <div class="digest-epic-bar"><span class="${epTone}" style="width:${ep.progressPct}%"></span></div>
                <div class="digest-epic-slices">${sliceRowsHtml}</div>
              </div>`;
          }).join('')}
          ${decisions.slice(0, 4).map(d => `
            <div class="digest-slice-card" style="border-color:rgba(56,189,248,0.28);">
              <div style="font-size:11px; font-weight:800; color:#7dd3fc;">🧭 ${escapeHtml(d.scope || 'decision')}</div>
              <div style="font-size:10.5px; color:#e2e8f0; line-height:1.35;">${escapeHtml(d.title)}</div>
            </div>
          `).join('')}
        </div>`
    }
  `;

  const allEvents = Array.isArray(digest.timeline) ? digest.timeline : [];
  const activeSliceObj = activeDigestSliceFilter
    ? [...(digest.completedSlices || []), ...(digest.activeSlices || [])].find(s => s.slice === activeDigestSliceFilter)
    : null;
  const activeSliceSeatSet = new Set(activeSliceObj && Array.isArray(activeSliceObj.fullSeatIds) ? activeSliceObj.fullSeatIds : []);
  const filteredEvents = allEvents.filter(ev => {
    if (activeDigestSliceFilter) {
      const evSlice = String(ev?.meta?.slice || '').trim();
      const matchSlice = evSlice === activeDigestSliceFilter ||
        (ev.seatId && activeSliceSeatSet.has(ev.seatId)) ||
        String(ev.title || '').includes(activeDigestSliceFilter);
      if (!matchSlice) return false;
    }
    if (activeDigestFilter === 'all') return true;
    if (activeDigestFilter === 'critical') return ev.severity === 'critical' || ev.severity === 'warn';
    return ev.kind === activeDigestFilter;
  });

  const filterChips = [
    ['all', `${td('digest.filterAll')} (${allEvents.length})`],
    ['slice_milestone', `🎯 ${td('digest.filterSlices')}`],
    ['critical', td('digest.filterCrit')],
    ['operator_action', td('digest.filterActions')],
    ['git_alert', td('digest.filterGit')],
    ['ctx_event', td('digest.filterCtx')]
  ];
  const sliceFilterBannerHtml = activeDigestSliceFilter
    ? `<div class="digest-slice-filter-banner"><span>🔍 ${escapeHtml(td('digest.sliceFilterActive', { slice: activeDigestSliceFilter }))}</span><button type="button" class="action-pill" style="padding:1px 7px; font-size:9.5px;" onclick="setShiftDigestSliceFilter('')">${escapeHtml(td('digest.sliceFilterClear'))}</button></div>`
    : '';

  const timelineHtml = `
    <div class="digest-sec-title">
      <span>${escapeHtml(td('digest.secTimeline'))}</span>
      <div style="display:inline-flex; gap:4px; flex-wrap:wrap;">
        ${filterChips.map(([fk, fl]) => `
          <button type="button" class="action-pill ${activeDigestFilter === fk ? 'active' : ''}" style="padding:1px 7px; font-size:10px; ${activeDigestFilter === fk ? 'border-color:var(--cyan); color:var(--cyan); background:rgba(0,240,255,0.14);' : ''}" data-digest-filter="${escapeHtml(fk)}" onclick="setShiftDigestFilter(this.getAttribute('data-digest-filter'))">${escapeHtml(fl)}</button>
        `).join('')}
      </div>
    </div>
    ${sliceFilterBannerHtml}
    ${filteredEvents.length === 0
      ? `<div style="padding:12px; font-family:var(--font-mono); font-size:11px; color:#94a3b8; background:rgba(15,23,42,0.5); border-radius:7px;">${escapeHtml(td('digest.noEvents'))}</div>`
      : `<div class="digest-timeline">
          ${filteredEvents.map(ev => {
            const timeTxt = ev.ts ? new Date(ev.ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : '--:--';
            const kindColor = ev.severity === 'critical' ? '#fda4af' : (ev.severity === 'warn' ? '#fde68a' : (ev.severity === 'success' ? '#6ee7b7' : '#7dd3fc'));
            return `
              <div class="digest-event-row sev-${escapeHtml(ev.severity || 'info')}">
                <span style="color:#64748b;">${escapeHtml(timeTxt)}</span>
                <span style="color:${kindColor}; font-weight:700; font-size:9.5px; text-transform:uppercase;">${escapeHtml(String(ev.kind || '').replace('_', ' '))}</span>
                <div style="min-width:0;">
                  <div style="color:#e2e8f0; font-weight:700;">${escapeHtml(ev.title || '')}</div>
                  ${ev.detail ? `<div style="color:#94a3b8; font-size:10px;">${escapeHtml(ev.detail)}</div>` : ''}
                </div>
                ${ev.seatId ? `<button type="button" class="git-file-pill" data-seat="${escapeHtml(ev.seatId)}" onclick="closeShiftDigestModal(); selectAgent(this.getAttribute('data-seat'))">${escapeHtml(shortSeat(ev.seatId))}</button>` : '<span></span>'}
              </div>
            `;
          }).join('')}
        </div>`
    }
  `;

  const hMeta = digest.historyMeta || fallbackHistoryMeta || { fileName: 'shift-events.jsonl', totalStored: allEvents.length };
  const footerHtml = `
    <div class="digest-footer-meta">
      <span>💾 ${escapeHtml(td('digest.persistedFooter', { file: hMeta.fileName || 'shift-events.jsonl', n: hMeta.totalStored || 0 }))}</span>
      <span>${escapeHtml(digest.rigFilter === 'all' ? td('hud.allRigs') : digest.rigFilter)}</span>
    </div>
  `;

  return `${windowBarHtml}${kpisHtml}${comparisonBarHtml}${attentionHtml}${epicsHtml}${timelineHtml}${footerHtml}`;
}
