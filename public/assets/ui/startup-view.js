import { STARTUP_STAGES, STARTUP_CACHE_KEY, createStartupState, setStartupStage, observeStartupTelemetry, observeStartupRecovery, markStartupOffline, makeStartupSnapshot, readStartupSnapshot } from '../domain/startup-model.js';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function formatStartupPill(state, { td, telemetryFresh = null } = {}) {
  const phase = state?.phase || 'checking';
  const fresh = telemetryFresh === null ? phase === 'live' : Boolean(telemetryFresh);
  const rigs = state?.rigs;
  const seats = state?.seats;
  if (phase === 'stale') {
    return { tone: 'stale', label: td('startup.pillStale'), title: td('startup.stale') };
  }
  if (phase === 'unavailable') {
    return { tone: 'unavailable', label: td('startup.pillUnavailable'), title: td('startup.telemetryUnavailable') };
  }
  if (phase === 'offline') {
    return { tone: 'offline', label: td('startup.pillOffline'), title: td('startup.bridgeDown') };
  }
  if (phase === 'live' && fresh) {
    if (seats > 0) {
      const label = rigs != null
        ? td('startup.pillLive', { rigs, seats })
        : td('startup.pillLiveBrief');
      const title = rigs != null
        ? `${td('startup.connected')} · ${td('startup.counts', { rigs, seats })}`
        : td('startup.connected');
      return { tone: 'live', label, title };
    }
    return { tone: 'empty', label: td('startup.pillEmpty'), title: td('startup.empty') };
  }
  return { tone: 'checking', label: td('startup.pillChecking'), title: td('startup.checking') };
}

export function createStartupController({ root, trigger = null, td, origin, storage, now = Date.now, retry, recovery, autoCollapseDelayMs = 0, hoverExpandDelayMs = 5000 }) {
  const state = createStartupState(now());
  try { state.snapshot = readStartupSnapshot(storage?.getItem(STARTUP_CACHE_KEY), origin, now()); } catch {}
  const values = new Set(["running", "stopped", "detached", "failed", "starting", "ready", "working", "sleeping", "idle", "parked", "waiting", "awaiting_input", "urgent", "blocked", "pending", "unknown", "unverified", "restored", "partial", "fully_restored", "partially_restored"]);
  const valueLabel = value => td('startup.value.' + (values.has(value) ? value : 'unknown'));
  let collapseTimer = null;
  let hoverExpandTimer = null;
  let userToggledDetails = false;
  let userPinnedPopover = false;
  let userDismissedDegraded = false;
  let autoCollapsed = false;
  let popoverOpen = true;
  let isHovering = false;
  let expanded = false;

  function isLiveWithSeats() {
    return state.phase === 'live' && state.seats > 0;
  }
  function clearCollapseTimer() {
    if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null; }
  }
  function clearHoverExpandTimer() {
    if (hoverExpandTimer) { clearTimeout(hoverExpandTimer); hoverExpandTimer = null; }
  }
  function syncPopoverVisibility() {
    root.hidden = !popoverOpen;
    if ('inert' in root) root.inert = !popoverOpen;
    root.dataset.popoverOpen = popoverOpen ? 'true' : 'false';
    root.dataset.expanded = expanded ? 'true' : 'false';
    trigger?.setAttribute?.('aria-expanded', popoverOpen ? 'true' : 'false');
  }
  function openPopover({ pin = true } = {}) {
    clearCollapseTimer();
    clearHoverExpandTimer();
    if (pin) userPinnedPopover = true;
    userDismissedDegraded = false;
    expanded = false;
    popoverOpen = true;
    syncPopoverVisibility();
    const details = root.querySelector('details');
    if (details) details.open = true;
  }
  function closePopover({ restoreFocus = false } = {}) {
    clearCollapseTimer();
    clearHoverExpandTimer();
    popoverOpen = false;
    expanded = false;
    isHovering = false;
    autoCollapsed = true;
    if (!isLiveWithSeats()) userDismissedDegraded = true;
    syncPopoverVisibility();
    const details = root.querySelector('details');
    if (details) details.open = false;
    if (restoreFocus && trigger && typeof trigger.focus === 'function') trigger.focus();
  }
  function togglePopover() {
    if (popoverOpen) closePopover({ restoreFocus: false });
    else openPopover({ pin: true });
  }
  function scheduleAutoCollapse(delayMs = autoCollapseDelayMs) {
    if (delayMs <= 0 || isHovering || userToggledDetails || userPinnedPopover || autoCollapsed || collapseTimer) return;
    collapseTimer = setTimeout(() => {
      collapseTimer = null;
      if (isHovering || userToggledDetails || userPinnedPopover) return;
      autoCollapsed = true;
      popoverOpen = false;
      expanded = false;
      syncPopoverVisibility();
      const details = root.querySelector('details');
      if (details) details.open = false;
    }, delayMs);
  }
  function scheduleHoverExpand() {
    if (hoverExpandDelayMs <= 0 || !popoverOpen || expanded || hoverExpandTimer) return;
    hoverExpandTimer = setTimeout(() => {
      hoverExpandTimer = null;
      if (!isHovering || !popoverOpen) return;
      expanded = true;
      userPinnedPopover = true;
      clearCollapseTimer();
      syncPopoverVisibility();
    }, hoverExpandDelayMs);
  }
  function render() {
    const previous = root.querySelector('details');
    const prevOpen = previous ? previous.open : true;
    const becameLiveWithSeats = isLiveWithSeats() && root.dataset.phase !== 'live';
    const degradedTransition = !isLiveWithSeats() && root.dataset.phase === 'live';
    let detailsOpen = prevOpen;
    if (becameLiveWithSeats && !userToggledDetails && !userPinnedPopover) {
      userDismissedDegraded = false;
      if (autoCollapseDelayMs > 0) {
        popoverOpen = true;
        detailsOpen = true;
        scheduleAutoCollapse();
      } else {
        popoverOpen = false;
        detailsOpen = false;
        autoCollapsed = true;
      }
    } else if (isLiveWithSeats() && autoCollapsed && !userToggledDetails && !userPinnedPopover) {
      popoverOpen = false;
      detailsOpen = false;
    } else if (!isLiveWithSeats()) {
      clearCollapseTimer();
      autoCollapsed = false;
      if (degradedTransition) userDismissedDegraded = false;
      if (!userDismissedDegraded) {
        popoverOpen = true;
        detailsOpen = true;
      }
    }
    const title = state.phase === 'live' ? state.seats ? 'connected' : 'empty' : state.phase === 'stale' || state.snapshot ? 'stale' : state.phase === 'unavailable' ? 'telemetryUnavailable' : state.phase === 'offline' ? 'bridgeDown' : 'checking';
    const last = state.observedAt || state.snapshot?.observedAt;
    const liveHealthy = isLiveWithSeats();
    const emptyScopeDiagHtml = (() => {
      if (state.phase !== 'live' || state.seats !== 0) return '';
      const restartCmd = state.readOnlyMode ? 'npx rig-commander --read-only' : 'npx rig-commander';
      if (state.tmuxSocket) {
        return `<div class="startup-empty-diag is-isolated" role="status">
          <b>${esc(td('startup.emptySocketTitle', { socket: state.tmuxSocket }))}</b>
          <p>${esc(td('startup.emptySocketBody', { socket: state.tmuxSocket }))}</p>
          <div class="startup-empty-diag-actions">
            <button type="button" data-startup="copy-default" data-cmd="${esc(restartCmd)}">${esc(td('startup.emptyRestartDefaultCmd'))}</button>
            ${state.readOnlyMode ? '' : `<button type="button" data-startup="spawn">${esc(td('startup.emptySpawnCta'))}</button>`}
          </div>
        </div>`;
      }
      if (state.tmuxSessions) {
        return `<div class="startup-empty-diag is-isolated" role="status">
          <p>${esc(td('startup.emptyFilterBody', { filter: state.tmuxSessions }))}</p>
          <div class="startup-empty-diag-actions">
            <button type="button" data-startup="copy-default" data-cmd="${esc(restartCmd)}">${esc(td('startup.emptyRestartDefaultCmd'))}</button>
          </div>
        </div>`;
      }
      return `<div class="startup-empty-diag" role="status">
        <p>${esc(td('startup.emptyDefaultBody'))}</p>
        ${state.readOnlyMode ? '' : `<div class="startup-empty-diag-actions"><button type="button" data-startup="spawn">${esc(td('startup.emptySpawnCta'))}</button></div>`}
      </div>`;
    })();
    root.innerHTML = `<div class="startup-summary"><div class="startup-summary-meta"><strong>${esc(td('startup.' + title))}</strong>${state.rigs != null ? `<span class="startup-counts">${esc(td('startup.counts', { rigs: state.rigs, seats: state.seats }))}</span>` : ''}<span class="startup-observed">${last ? esc(td('startup.observedAt', { at: new Date(last).toLocaleString() })) : esc(td('startup.noSnapshot'))}</span></div>
      <div class="startup-summary-actions"><button type="button" data-startup="retry">${esc(td('startup.retry'))}</button><button type="button" data-startup="recovery">${esc(td('startup.recoveryEntry'))}</button>${liveHealthy ? '' : `<a href="/demo/">${esc(td('startup.demo'))}</a>`}<button type="button" class="startup-close-btn" data-startup="close" aria-label="${esc(td('startup.closePopover'))}" title="${esc(td('startup.closePopover'))}">✕</button></div></div>
      ${emptyScopeDiagHtml}
      <details ${detailsOpen ? 'open' : ''}><summary>${esc(td('startup.stages'))}</summary><ol class="startup-stages">${STARTUP_STAGES.map(id => { const s = state.stages[id]; return `<li data-stage="${id}" data-status="${s.status}"><b>${esc(td('startup.stage.' + id))}</b><span>${esc(td('startup.state.' + s.status))} — ${esc(td('startup.' + s.reason))}</span><time>${s.checkedAt ? esc(new Date(s.checkedAt).toLocaleTimeString()) : '—'}</time></li>`; }).join('')}</ol>
      <p>${esc(td('startup.dependencies'))}</p>${state.phase !== 'live' ? `<p>${esc(td('startup.localInstruction'))}</p><button type="button" data-startup="copy">Cmd 📋 npx rig-commander</button><p>${esc(td('startup.origin', { origin }))}</p>` : ''}
      ${state.snapshot ? `<section class="startup-snapshot"><b>${esc(td(state.phase === 'live' ? 'startup.liveMetadata' : 'startup.cachedSource'))}</b><p>${esc(td('startup.savedAt', { at: new Date(state.snapshot.savedAt).toLocaleString() }))}</p><ul>${state.snapshot.rigs.map(r => `<li>${esc(r.name || r.id)}${r.intentionallyStopped ? ' — ' + esc(td('startup.intentionallyStopped')) : ''}</li>`).join('')}</ul><ul>${state.snapshot.seats.map(n => `<li>${esc(n.id)} · ${esc(td('startup.process'))}: ${esc(valueLabel(n.process))} · ${esc(td('startup.activity'))}: ${esc(valueLabel(n.activity))} · ${esc(td('startup.startupReadiness'))}: ${esc(valueLabel(n.startup))} · ${esc(td('startup.continuity'))}: ${esc(valueLabel(n.continuity))}</li>`).join('')}</ul><p>${esc(td('startup.metadataOnly'))}</p></section>` : ''}</details>
      ${liveHealthy ? `<div class="startup-popover-footer"><a class="startup-demo-subtle" href="/demo/">${esc(td('startup.demo'))} →</a></div>` : ''}`;
    root.dataset.phase = state.phase;
    syncPopoverVisibility();
  }
  const click = async event => {
    if (event.target?.closest?.('summary')) {
      userToggledDetails = true;
      userPinnedPopover = true;
      clearCollapseTimer();
      return;
    }
    const actionEl = event.target?.closest?.('[data-startup]');
    const action = actionEl?.dataset?.startup;
    if (action === 'close') { closePopover({ restoreFocus: true }); return; }
    if (action === 'retry') { userToggledDetails = false; userPinnedPopover = false; userDismissedDegraded = false; autoCollapsed = false; popoverOpen = true; clearCollapseTimer(); setStartupStage(state, 'bridge', 'running', 'checking', now()); render(); await retry?.(); return; }
    if (action === 'recovery') { closePopover({ restoreFocus: false }); await recovery?.(); return; }
    if (action === 'spawn') { closePopover({ restoreFocus: false }); if (typeof globalThis.openSpawnAgentModal === 'function') globalThis.openSpawnAgentModal(); return; }
    if (action === 'copy-default') {
      const cmd = actionEl?.dataset?.cmd || 'npx rig-commander --read-only';
      if (typeof globalThis.copyCmd === 'function') globalThis.copyCmd(cmd);
      else { try { await navigator.clipboard.writeText(cmd); } catch {} }
      return;
    }
    if (action === 'copy') { try { await navigator.clipboard.writeText('npx rig-commander'); } catch { /* The visible Cmd remains selectable; no pretend action. */ } }
  };
  const onPointerInteract = () => {
    if (collapseTimer) {
      userPinnedPopover = true;
      clearCollapseTimer();
    }
  };
  const onMouseEnter = () => {
    isHovering = true;
    clearCollapseTimer();
    scheduleHoverExpand();
  };
  const onMouseLeave = () => {
    isHovering = false;
    clearHoverExpandTimer();
    if (popoverOpen && isLiveWithSeats() && !userPinnedPopover && !userToggledDetails && !expanded && !autoCollapsed && autoCollapseDelayMs > 0) {
      scheduleAutoCollapse(Math.min(autoCollapseDelayMs, 1500));
    }
  };
  const onTriggerClick = event => {
    event?.stopPropagation?.();
    togglePopover();
  };
  const onDocClick = event => {
    if (!popoverOpen || !isLiveWithSeats()) return;
    if (root.contains?.(event.target) || trigger?.contains?.(event.target)) return;
    closePopover({ restoreFocus: false });
  };
  const onDocKeydown = event => {
    if (!popoverOpen || event?.key !== 'Escape') return;
    const focusInside = typeof document !== 'undefined' && root.contains?.(document.activeElement);
    closePopover({ restoreFocus: Boolean(focusInside) });
  };
  root.addEventListener('click', click);
  root.addEventListener('pointerdown', onPointerInteract);
  root.addEventListener('mouseenter', onMouseEnter);
  root.addEventListener('mouseleave', onMouseLeave);
  trigger?.addEventListener?.('click', onTriggerClick);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKeydown);
  }
  render();
  return {
    state,
    render,
    openPopover,
    closePopover,
    togglePopover,
    isPopoverOpen: () => popoverOpen,
    isExpanded: () => expanded,
    telemetry(data) { observeStartupTelemetry(state, data, now()); state.snapshot = makeStartupSnapshot(data, origin, now()); try { if (state.snapshot) storage?.setItem(STARTUP_CACHE_KEY, JSON.stringify(state.snapshot)); } catch {} render(); },
    recovery(data) { observeStartupRecovery(state, data, now()); render(); },
    offline(reason) { markStartupOffline(state, now(), reason); render(); },
    recoveryError() { setStartupStage(state, 'history', 'unknown', 'historyUnknown', now()); setStartupStage(state, 'recovery', 'unknown', 'historyUnknown', now()); render(); },
    dispose() {
      clearCollapseTimer();
      clearHoverExpandTimer();
      root.removeEventListener('click', click);
      root.removeEventListener('pointerdown', onPointerInteract);
      root.removeEventListener('mouseenter', onMouseEnter);
      root.removeEventListener('mouseleave', onMouseLeave);
      trigger?.removeEventListener?.('click', onTriggerClick);
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onDocKeydown);
      }
    }
  };
}
