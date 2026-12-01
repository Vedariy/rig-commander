import { STARTUP_STAGES, STARTUP_CACHE_KEY, createStartupState, setStartupStage, observeStartupTelemetry, observeStartupRecovery, markStartupOffline, makeStartupSnapshot, readStartupSnapshot } from '../domain/startup-model.js';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createStartupController({ root, td, origin, storage, now = Date.now, retry, recovery, autoCollapseDelayMs = 0 }) {
  const state = createStartupState(now());
  try { state.snapshot = readStartupSnapshot(storage?.getItem(STARTUP_CACHE_KEY), origin, now()); } catch {}
  const values = new Set(["running", "stopped", "detached", "failed", "starting", "ready", "working", "sleeping", "idle", "parked", "waiting", "awaiting_input", "urgent", "blocked", "pending", "unknown", "unverified", "restored", "partial", "fully_restored", "partially_restored"]);
  const valueLabel = value => td('startup.value.' + (values.has(value) ? value : 'unknown'));
  let collapseTimer = null;
  let userToggledDetails = false;
  let autoCollapsed = false;
  function clearCollapseTimer() {
    if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null; }
  }
  function scheduleAutoCollapse() {
    if (autoCollapseDelayMs <= 0 || userToggledDetails || autoCollapsed || collapseTimer) return;
    collapseTimer = setTimeout(() => {
      collapseTimer = null;
      if (userToggledDetails) return;
      autoCollapsed = true;
      const details = root.querySelector('details');
      if (details) details.open = false;
    }, autoCollapseDelayMs);
  }
  function render() {
    const previous = root.querySelector('details');
    const prevOpen = previous ? previous.open : true;
    const becameLiveWithSeats = state.phase === 'live' && state.seats > 0 && root.dataset.phase !== 'live';
    let open = prevOpen;
    if (becameLiveWithSeats && !userToggledDetails) {
      if (autoCollapseDelayMs > 0) {
        open = true;
        scheduleAutoCollapse();
      } else {
        open = false;
        autoCollapsed = true;
      }
    } else if (state.phase === 'live' && state.seats > 0 && autoCollapsed && !userToggledDetails) {
      open = false;
    } else if (state.phase !== 'live') {
      clearCollapseTimer();
      autoCollapsed = false;
    }
    const title = state.phase === 'live' ? state.seats ? 'connected' : 'empty' : state.phase === 'stale' || state.snapshot ? 'stale' : state.phase === 'unavailable' ? 'telemetryUnavailable' : state.phase === 'offline' ? 'bridgeDown' : 'checking';
    const last = state.observedAt || state.snapshot?.observedAt;
    root.innerHTML = `<div class="startup-summary"><strong>${esc(td('startup.' + title))}</strong>${state.rigs != null ? `<span>${esc(td('startup.counts', { rigs: state.rigs, seats: state.seats }))}</span>` : ''}<span>${last ? esc(td('startup.observedAt', { at: new Date(last).toLocaleString() })) : esc(td('startup.noSnapshot'))}</span>
      <button type="button" data-startup="retry">${esc(td('startup.retry'))}</button><button type="button" data-startup="recovery">${esc(td('startup.recoveryEntry'))}</button><a href="/demo/">${esc(td('startup.demo'))}</a></div>
      <details ${open ? 'open' : ''}><summary>${esc(td('startup.stages'))}</summary><ol class="startup-stages">${STARTUP_STAGES.map(id => { const s = state.stages[id]; return `<li data-stage="${id}" data-status="${s.status}"><b>${esc(td('startup.stage.' + id))}</b><span>${esc(td('startup.state.' + s.status))} — ${esc(td('startup.' + s.reason))}</span><time>${s.checkedAt ? esc(new Date(s.checkedAt).toLocaleTimeString()) : '—'}</time></li>`; }).join('')}</ol>
      <p>${esc(td('startup.dependencies'))}</p>${state.phase !== 'live' ? `<p>${esc(td('startup.localInstruction'))}</p><button type="button" data-startup="copy">Cmd 📋 npx rig-commander</button><p>${esc(td('startup.origin', { origin }))}</p>` : ''}
      ${state.snapshot ? `<section class="startup-snapshot"><b>${esc(td(state.phase === 'live' ? 'startup.liveMetadata' : 'startup.cachedSource'))}</b><p>${esc(td('startup.savedAt', { at: new Date(state.snapshot.savedAt).toLocaleString() }))}</p><ul>${state.snapshot.rigs.map(r => `<li>${esc(r.name || r.id)}${r.intentionallyStopped ? ' — ' + esc(td('startup.intentionallyStopped')) : ''}</li>`).join('')}</ul><ul>${state.snapshot.seats.map(n => `<li>${esc(n.id)} · ${esc(td('startup.process'))}: ${esc(valueLabel(n.process))} · ${esc(td('startup.activity'))}: ${esc(valueLabel(n.activity))} · ${esc(td('startup.startupReadiness'))}: ${esc(valueLabel(n.startup))} · ${esc(td('startup.continuity'))}: ${esc(valueLabel(n.continuity))}</li>`).join('')}</ul><p>${esc(td('startup.metadataOnly'))}</p></section>` : ''}</details>`;
    root.dataset.phase = state.phase;
  }
  const click = async event => {
    if (event.target.closest?.('summary')) {
      userToggledDetails = true;
      clearCollapseTimer();
      return;
    }
    const action = event.target.closest?.('[data-startup]')?.dataset.startup;
    if (action === 'retry') { userToggledDetails = false; autoCollapsed = false; clearCollapseTimer(); setStartupStage(state, 'bridge', 'running', 'checking', now()); render(); await retry(); }
    if (action === 'recovery') await recovery();
    if (action === 'copy') { try { await navigator.clipboard.writeText('npx rig-commander'); } catch { /* The visible Cmd remains selectable; no pretend action. */ } }
  };
  root.addEventListener('click', click); render();
  return { state, render, telemetry(data) { observeStartupTelemetry(state, data, now()); state.snapshot = makeStartupSnapshot(data, origin, now()); try { if (state.snapshot) storage?.setItem(STARTUP_CACHE_KEY, JSON.stringify(state.snapshot)); } catch {} render(); },
    recovery(data) { observeStartupRecovery(state, data, now()); render(); },
    offline(reason) { markStartupOffline(state, now(), reason); render(); },
    recoveryError() { setStartupStage(state, 'history', 'unknown', 'historyUnknown', now()); setStartupStage(state, 'recovery', 'unknown', 'historyUnknown', now()); render(); },
    dispose() { clearCollapseTimer(); root.removeEventListener('click', click); } };
}
