/**
 * Pure Batch Ontology Action Planner & Sequential Executor (Zero DOM).
 *
 * Groups homogeneous Wait Radar alerts (2+ eligible seats) into safe, honest
 * batch actions that either:
 *   - Dispatch sequentially through the seat-level ActionAuditLog + ActionFlightGuard pipeline, OR
 *   - Open the interactive Fleet Hygiene & Recovery Plan modal (never copies CLI to clipboard).
 */

export function planRadarBatchActions(radarItems = [], {
  readOnly = false,
  inputLocked = false,
  paused = false
} = {}) {
  const list = Array.isArray(radarItems) ? radarItems : [];
  const compactSeats = [];
  const compactSeen = new Set();
  const wakeSeats = [];
  const wakeSeen = new Set();
  const shellSeats = [];
  const shellSeen = new Set();

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const seatId = String(item.seatId || '').trim();
    if (!seatId) continue;

    if (item.kind === 'ctx' && item.action && item.action.id === 'compact_context' && item.action.transport === 'tmux_raw') {
      if (!compactSeen.has(seatId)) {
        compactSeen.add(seatId);
        compactSeats.push(seatId);
      }
    } else if (item.kind === 'parked' && item.action && item.action.id === 'wake_parked_seat' && item.action.transport === 'tmux_key') {
      if (!wakeSeen.has(seatId)) {
        wakeSeen.add(seatId);
        wakeSeats.push(seatId);
      }
    } else if (item.kind === 'shell') {
      if (!shellSeen.has(seatId)) {
        shellSeen.add(seatId);
        shellSeats.push(seatId);
      }
    }
  }

  const writeDisabledReason = paused
    ? 'paused'
    : (readOnly ? 'read_only' : (inputLocked ? 'input_locked' : ''));
  const writeDisabled = Boolean(writeDisabledReason);

  const plans = [];

  if (compactSeats.length >= 2) {
    plans.push({
      id: 'batch_compact_ctx',
      kind: 'ctx',
      actionId: 'compact_context',
      transport: 'tmux_raw',
      payload: '/compact',
      seatIds: compactSeats,
      count: compactSeats.length,
      requiresWrite: true,
      disabled: writeDisabled,
      disabledReason: writeDisabledReason
    });
  }

  if (wakeSeats.length >= 2) {
    plans.push({
      id: 'batch_wake_parked',
      kind: 'parked',
      actionId: 'wake_parked_seat',
      transport: 'tmux_key',
      payload: 'Enter',
      seatIds: wakeSeats,
      count: wakeSeats.length,
      requiresWrite: true,
      disabled: writeDisabled,
      disabledReason: writeDisabledReason
    });
  }

  if (shellSeats.length >= 2) {
    plans.push({
      id: 'batch_hygiene_shells',
      kind: 'shell',
      actionId: 'open_hygiene_plan',
      transport: 'hygiene_modal',
      payload: '',
      seatIds: shellSeats,
      count: shellSeats.length,
      requiresWrite: false,
      disabled: false,
      disabledReason: ''
    });
  }

  return plans;
}

export async function executeBatchActionPlan(plan, {
  dispatchSeat = null,
  openHygienePlan = null
} = {}) {
  if (!plan || typeof plan !== 'object') {
    return { ok: false, blocked: true, reason: 'invalid_plan', attempted: 0, succeeded: 0, failed: 0, results: [] };
  }
  if (plan.disabled) {
    return { ok: false, blocked: true, reason: plan.disabledReason || 'disabled', attempted: 0, succeeded: 0, failed: 0, results: [] };
  }
  if (plan.transport === 'hygiene_modal') {
    if (typeof openHygienePlan === 'function') {
      openHygienePlan(plan);
      return { ok: true, modalOpened: true, count: plan.count || 0, attempted: 0, succeeded: 0, failed: 0, results: [] };
    }
    return { ok: false, blocked: true, reason: 'no_modal_handler', attempted: 0, succeeded: 0, failed: 0, results: [] };
  }
  if (typeof dispatchSeat !== 'function') {
    return { ok: false, blocked: true, reason: 'no_dispatcher', attempted: 0, succeeded: 0, failed: 0, results: [] };
  }

  const seatIds = Array.isArray(plan.seatIds) ? plan.seatIds : [];
  const results = [];
  let succeeded = 0;
  let failed = 0;

  for (const seatId of seatIds) {
    try {
      const res = await dispatchSeat(seatId, plan);
      const ok = Boolean(res && res.ok);
      if (ok) succeeded += 1;
      else failed += 1;
      results.push({ seatId, ok, ...(res && typeof res === 'object' ? res : {}) });
    } catch (err) {
      failed += 1;
      results.push({ seatId, ok: false, error: err && err.message ? err.message : String(err) });
    }
  }

  return {
    ok: failed === 0 && succeeded > 0,
    blocked: false,
    attempted: seatIds.length,
    succeeded,
    failed,
    results
  };
}
