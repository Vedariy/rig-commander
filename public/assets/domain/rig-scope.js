/** Stored selections contain stable rig IDs. Only the explicit all mode follows fleet additions. */
export function reconcileRigSelection(saved, rigs) {
  if (saved === 'all' || saved == null) return 'all';
  const ids = new Set(rigs.map(r => r.rigId));
  if (Array.isArray(saved)) return [...new Set(saved.filter(id => ids.has(id)))];
  // Older selectors persisted the display name.
  const legacy = rigs.find(r => r.rigId === saved) || rigs.find(r => r.name === saved);
  return legacy ? [legacy.rigId] : [];
}

export function buildRigScope(selection, rigs, seats = []) {
  if (selection === 'all') return 'all';
  const selected = rigs.filter(r => selection.includes(r.rigId));
  const keys = [...new Set(selected.flatMap(r => [r.rigId, r.name]).filter(Boolean))];
  const idsByName = new Map(rigs.map(r => [r.name, r.rigId]));
  const stableIds = new Set(rigs.map(r => r.rigId));
  const bySeat = Object.fromEntries(seats.filter(s => s.seatId && s.rigId).map(s =>
    [s.seatId, stableIds.has(s.rigId) ? s.rigId : idsByName.get(s.rigId) || s.rigId]));
  if (keys.length === 1 && keys[0] !== 'all' && !seats.some(s => s.rigId && !s.seatId?.endsWith('@' + s.rigId))) return keys[0];
  return { ids: selection, keys, bySeat, labels: selected.map(r => r.name || r.rigId) };
}

export function rigInScope(scope, rig) {
  if (!scope || scope === 'all') return true;
  return typeof scope === 'string' ? scope === rig : scope.keys.includes(rig);
}

export function seatInRigScope(scope, seat) {
  if (!scope || scope === 'all') return true;
  const id = String(seat || '');
  if (typeof scope === 'object' && Object.hasOwn(scope.bySeat || {}, id)) return scope.ids.includes(scope.bySeat[id]);
  const at = id.lastIndexOf('@');
  return at >= 0 && rigInScope(scope, id.slice(at + 1));
}

export function singleRigScope(scope) {
  if (!scope || scope === 'all') return false;
  return typeof scope === 'string' || scope.ids.length === 1;
}

export function rigScopeLabel(scope) {
  return typeof scope === 'string' ? scope : scope.labels.join(', ');
}
