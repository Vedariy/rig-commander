/**
 * Pure Unified HITL Operator Queue Engine (Zero DOM).
 *
 * Orders concurrent terminal approval prompts (state === 'urgent') across 1..N rigs
 * by operational blast radius (blocking peers first), wait age (oldest first), and
 * deterministic seat ID so operators triaging 20-50 agents can cycle through every
 * waiting prompt with zero hunting.
 */
import { seatInRigScope } from './rig-scope.js';

export function formatHitlWaitAge(ms, lang = 'en') {
  const safe = Math.max(0, Number(ms) || 0);
  if (safe < 60_000) {
    const s = Math.max(1, Math.round(safe / 1000));
    return lang === 'ru' ? `${s}с` : `${s}s`;
  }
  const m = Math.round(safe / 60_000);
  if (m < 60) return lang === 'ru' ? `${m}м` : `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (rem === 0) return lang === 'ru' ? `${h}ч` : `${h}h`;
  return lang === 'ru' ? `${h}ч ${rem}м` : `${h}h ${rem}m`;
}

export function buildHitlQueue(agents = [], {
  openQueue = [],
  rigFilter = 'all',
  nowMs = Date.now()
} = {}) {
  const agentList = Array.isArray(agents) ? agents : [];
  const queueList = Array.isArray(openQueue) ? openQueue : [];

  const blockingMap = new Map();
  for (const q of queueList) {
    if (!q || typeof q !== 'object') continue;
    const dst = String(q.destinationSession || q.to || '').trim();
    const src = String(q.sourceSession || q.from || '').trim();
    if (!dst || !src || dst === src) continue;
    if (!blockingMap.has(dst)) blockingMap.set(dst, new Set());
    blockingMap.get(dst).add(src);
  }

  const items = [];
  for (const a of agentList) {
    if (!a || a.state !== 'urgent' || !a.id) continue;
    if (rigFilter && rigFilter !== 'all' && !seatInRigScope(rigFilter, a.id)) continue;
    const blockingPeers = blockingMap.has(a.id) ? Array.from(blockingMap.get(a.id)) : [];
    const sinceRaw = a.needsInputSince || a.lastActivityAt || '';
    const sinceMs = typeof sinceRaw === 'number'
      ? sinceRaw
      : (sinceRaw ? Date.parse(String(sinceRaw)) : NaN);
    const waitAgeMs = Number.isFinite(sinceMs) && sinceMs > 0 ? Math.max(0, nowMs - sinceMs) : 0;
    items.push({
      seatId: a.id,
      shortName: a.shortName || String(a.id).split('@')[0],
      cwd: a.cwd || '',
      reason: a.needsInputReason || '',
      blockingCount: blockingPeers.length,
      blockingPeers,
      waitAgeMs
    });
  }

  items.sort((a, b) =>
    (b.blockingCount - a.blockingCount) ||
    (b.waitAgeMs - a.waitAgeMs) ||
    a.seatId.localeCompare(b.seatId)
  );

  const indexById = new Map();
  items.forEach((it, idx) => indexById.set(it.seatId, idx));

  return {
    items,
    total: items.length,
    indexById
  };
}

export function getAdjacentHitlSeat(queue, currentSeatId = '', delta = 1) {
  if (!queue || !Array.isArray(queue.items) || queue.items.length === 0) return null;
  const total = queue.items.length;
  const curIdx = queue.indexById instanceof Map && queue.indexById.has(currentSeatId)
    ? queue.indexById.get(currentSeatId)
    : -1;
  if (curIdx === -1) return queue.items[0].seatId;
  const step = delta < 0 ? -1 : 1;
  const nextIdx = (curIdx + step + total) % total;
  return queue.items[nextIdx].seatId;
}
