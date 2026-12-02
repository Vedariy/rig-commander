/**
 * Pure OpenRig Queue History Aggregator & Gantt Item Builder.
 * Zero I/O — Node.js built-ins only.
 */
import crypto from 'node:crypto';
import { extractItemContextMeta } from '../assets/domain/context-lineage.js';

export const EMPTY_HISTORY = Object.freeze({
  pairCounts: {},
  pairEnvelopes: {},
  coderStats: {},
  nodeTraffic: {},
  sliceStats: {},
  ganttItems: []
});

const GANTT_OPEN_STATES = new Set(['pending', 'in-progress', 'claimed']);
const GANTT_STALE_OPEN_MS = 6 * 3600 * 1000;

export function extractTsFromQitemId(id) {
  const m = String(id || '').match(/^qitem-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/);
  if (!m) return '';
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
}

export function isGanttSystemNoise(q) {
  const id = q.qitemId || q.id || '';
  if (id.startsWith('qitem-opgate-')) return true;
  if (q.sourceSession === 'operator-change-detector@external') return true;
  if (Array.isArray(q.tags) && q.tags.includes('stuck-sweep-finding')) return true;
  return false;
}

export function buildGanttItems(allQueue) {
  if (!Array.isArray(allQueue)) return [];
  const rows = allQueue.filter(q => q && q.destinationSession && (q.tsCreated || q.createdAt) && !isGanttSystemNoise(q));

  // Union-find over qitem links (handoff / recovery-for) to group untagged rows into chains
  const parent = new Map();
  const find = (a) => {
    let r = a;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r);
    return r;
  };
  const union = (a, b) => {
    if (!a || !b) return;
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const q of rows) {
    const id = q.qitemId || q.id;
    if (!id) continue;
    if (!parent.has(id)) parent.set(id, id);
    for (const ref of [q.handedOffFrom, q.handedOffTo]) {
      if (typeof ref === 'string' && ref.startsWith('qitem-')) union(ref, id);
    }
    for (const t of (q.tags || [])) {
      const m = /^recovery-for:(qitem-[\w-]+)$/.exec(t);
      if (m) union(m[1], id);
    }
  }

  // Track next task createdAt per destinationSession to cap stale superseded open rows
  const byDestTimes = new Map();
  for (const q of rows) {
    const t = Date.parse(q.tsCreated || q.createdAt || '');
    if (!Number.isFinite(t)) continue;
    if (!byDestTimes.has(q.destinationSession)) byDestTimes.set(q.destinationSession, []);
    byDestTimes.get(q.destinationSession).push(t);
  }
  for (const arr of byDestTimes.values()) arr.sort((a, b) => a - b);

  const nowMs = Date.now();
  return rows.map(q => {
    const id = q.qitemId || q.id || '';
    const sliceTag = (q.tags || []).find(t => typeof t === 'string' && t.startsWith('slice:'));
    const slice = sliceTag ? sliceTag.slice('slice:'.length) : '';
    const state = q.state || 'done';
    const createdStr = q.tsCreated || q.createdAt || null;
    const createdMs = Date.parse(createdStr || '');
    const updatedStr = q.closedAt || q.tsUpdated || q.updatedAt || null;
    const lastTouchMs = Date.parse(updatedStr || q.claimedAt || createdStr || '');

    const destTimes = byDestTimes.get(q.destinationSession) || [];
    const nextCreatedMs = Number.isFinite(createdMs) ? destTimes.find(t => t > createdMs) : undefined;
    const hasLaterTask = Number.isFinite(nextCreatedMs);
    const isStaleOpen = Number.isFinite(lastTouchMs) && (nowMs - lastTouchMs > GANTT_STALE_OPEN_MS);

    let endAt = null;
    if (!GANTT_OPEN_STATES.has(state)) {
      endAt = updatedStr || q.claimedAt || createdStr;
    } else if (hasLaterTask || isStaleOpen) {
      endAt = updatedStr || (hasLaterTask ? new Date(nextCreatedMs).toISOString() : null) || q.claimedAt || createdStr;
    }

    const ctxMeta = extractItemContextMeta(q);
    return {
      id,
      from: q.sourceSession || '',
      to: q.destinationSession,
      chain: slice ? `slice:${slice}` : `q:${id ? find(id) : id}`,
      slice,
      summary: (q.summary || '').slice(0, 240),
      state,
      createdAt: createdStr,
      claimedAt: q.claimedAt || null,
      endAt,
      blockedOn: ctxMeta.blockedOn,
      blockedOnQitemId: ctxMeta.blockedOnQitemId,
      handedOffFrom: ctxMeta.handedOffFrom,
      handedOffTo: ctxMeta.handedOffTo,
      parent: ctxMeta.parent,
      project: ctxMeta.project,
      mission: ctxMeta.mission,
      gate: ctxMeta.gate,
      bodyContextRef: ctxMeta.bodyContextRef,
      evidenceRef: ctxMeta.evidenceRef,
      targetRepo: ctxMeta.targetRepo
    };
  });
}

export function computeHistoryStats(allQueue) {
  if (!Array.isArray(allQueue)) return { pairCounts: {}, pairEnvelopes: {}, coderStats: {}, sliceStats: {}, nodeTraffic: {} };
  const pairCounts = {};
  const pairEnvelopes = {};
  const sliceMap = {};
  const nodeTraffic = {};

  for (const q of allQueue) {
    const src = q.sourceSession || 'unknown';
    const dst = q.destinationSession || 'unknown';
    const sliceTag = (q.tags || []).find(t => t.startsWith('slice:'));
    const sName = sliceTag ? sliceTag.replace('slice:', '') : '';

    if (src && src !== 'unknown') {
      if (!nodeTraffic[src]) nodeTraffic[src] = { in: 0, out: 0 };
      nodeTraffic[src].out += 1;
    }
    if (dst && dst !== 'unknown') {
      if (!nodeTraffic[dst]) nodeTraffic[dst] = { in: 0, out: 0 };
      nodeTraffic[dst].in += 1;
    }

    if (src !== dst) {
      const key = [src, dst].sort().join(' <-> ');
      pairCounts[key] = (pairCounts[key] || 0) + 1;
      if (!pairEnvelopes[key]) pairEnvelopes[key] = [];
      if (pairEnvelopes[key].length < 20) {
        const qId = q.qitemId || q.id || '';
        const createdIso = q.tsCreated || q.createdAt || extractTsFromQitemId(qId);
        const updatedIso = q.tsUpdated || q.updatedAt || q.tsClosed || q.tsClaimed || createdIso;
        const ctxMeta = extractItemContextMeta(q);
        pairEnvelopes[key].push({
          id: qId,
          from: src,
          to: dst,
          slice: sName,
          state: q.state || 'done',
          pickupState: (q.pickup && q.pickup.state) || '',
          summary: q.summary || q.title || q.subject || '',
          createdAt: createdIso,
          updatedAt: updatedIso,
          blockedOn: ctxMeta.blockedOn,
          blockedOnQitemId: ctxMeta.blockedOnQitemId,
          handedOffFrom: ctxMeta.handedOffFrom,
          handedOffTo: ctxMeta.handedOffTo,
          parent: ctxMeta.parent,
          project: ctxMeta.project,
          mission: ctxMeta.mission,
          gate: ctxMeta.gate,
          bodyContextRef: ctxMeta.bodyContextRef,
          evidenceRef: ctxMeta.evidenceRef,
          targetRepo: ctxMeta.targetRepo
        });
      }
    }
    if (sliceTag) {
      if (!sliceMap[sName]) {
        sliceMap[sName] = { slice: sName, turns: 0, checkRounds: 0, coders: new Set(), rigs: new Set(), lastTs: '', lastSummary: q.summary || '' };
      }
      sliceMap[sName].turns += 1;
      if (dst.startsWith('dev-check@')) sliceMap[sName].checkRounds += 1;
      if (src.startsWith('dev-coder')) sliceMap[sName].coders.add(src);
      if (dst.startsWith('dev-coder')) sliceMap[sName].coders.add(dst);
      for (const sessId of [src, dst]) {
        const atIdx = sessId.lastIndexOf('@');
        if (atIdx > 0) {
          const rigKey = sessId.slice(atIdx + 1);
          if (rigKey && rigKey !== 'external' && rigKey !== 'human') {
            sliceMap[sName].rigs.add(rigKey);
          }
        }
      }
      const rowTs = q.tsUpdated || q.tsCreated || extractTsFromQitemId(q.qitemId) || '';
      if (rowTs && (!sliceMap[sName].lastTs || rowTs > sliceMap[sName].lastTs)) {
        sliceMap[sName].lastTs = rowTs;
        if (q.summary) sliceMap[sName].lastSummary = q.summary;
      }
    }
  }

  const coderSlices = {};
  for (const s of Object.values(sliceMap)) {
    const rounds = Math.max(1, s.checkRounds);
    for (const c of s.coders) {
      if (!coderSlices[c]) coderSlices[c] = [];
      coderSlices[c].push({ slice: s.slice, rounds, turns: s.turns });
    }
  }

  const coderStats = {};
  for (const [coder, list] of Object.entries(coderSlices)) {
    const roundsArr = list.slice(0, 6).map(x => x.rounds);
    const avg = roundsArr.length
      ? Number((roundsArr.reduce((a, b) => a + b, 0) / roundsArr.length).toFixed(1))
      : 1.0;
    const firstPass = roundsArr.length
      ? Math.round((roundsArr.filter(r => r === 1).length / roundsArr.length) * 100)
      : 100;
    const returnCount = roundsArr.filter(r => r > 1).length;
    coderStats[coder] = {
      avgRounds: avg,
      firstPassPct: `${firstPass}%`,
      recentRounds: roundsArr,
      sliceCount: list.length,
      returnCount
    };
  }

  return {
    pairCounts,
    pairEnvelopes,
    coderStats,
    nodeTraffic,
    ganttItems: buildGanttItems(allQueue),
    sliceStats: Object.fromEntries(
      Object.entries(sliceMap).map(([k, v]) => [k, { ...v, coders: Array.from(v.coders), rigs: Array.from(v.rigs || []) }])
    )
  };
}

export function computeHistoryFingerprint(allQueue) {
  if (!Array.isArray(allQueue) || allQueue.length === 0) return 'empty';
  const h = crypto.createHash('sha1');
  h.update(String(allQueue.length));
  for (let i = 0; i < allQueue.length; i++) {
    const q = allQueue[i];
    if (!q) continue;
    h.update('|');
    h.update(String(q.qitemId || q.id || ''));
    h.update(':');
    h.update(String(q.state || ''));
    h.update(':');
    h.update(String(q.closedAt || q.tsUpdated || q.updatedAt || q.claimedAt || q.tsCreated || ''));
  }
  return `h:${allQueue.length}:${h.digest('hex').slice(0, 12)}`;
}
