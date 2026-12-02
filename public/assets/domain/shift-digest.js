import { seatInRigScope, rigInScope, rigScopeLabel } from './rig-scope.js';
import { shortSeat as shortSeatLabel, rigFromSeat, toMs } from './format.js';
/**
 * Pure zero-DOM domain module for Shift Catch-Up / Overnight Digest
 * and telemetry state-transition diffing (ADR-0014).
 *
 * Works identically in Node.js (server.mjs / tests) and browser ES modules (offline demo).
 */

export const SHIFT_DIGEST_WINDOWS_H = Object.freeze([1, 4, 8, 24]);
export const CHECKPOINT_INTERVAL_MS = 5 * 60 * 1000;
export const CHECKPOINT_SPEND_DELTA_USD = 0.25;
export const CTX_WARN_THRESHOLD = 75;
export const CTX_CRIT_THRESHOLD = 85;
export const CTX_COMPACT_DROP_PCT = 15;

function isQaSeat(seatId) {
  return /(?:check|qa|verif|audit)/i.test(String(seatId || ''));
}

function cleanSliceName(raw) {
  const name = String(raw || '').replace(/^slice:/i, '').trim();
  if (!name || name === 'noise' || name === 'general' || /^q:qitem-recovery-/i.test(name) || /stuck-sweep|change-detector|opgate/i.test(name)) {
    return '';
  }
  return name;
}

const TECHNICAL_EPIC_PREFIXES = new Set(['q', 'qitem', 'q:qitem', 'slice', 'task', 'item', 'chain', 'job', 'work', 'run', 'auto']);

function extractEpicTokens(sliceName) {
  const raw = String(sliceName || '').trim().toLowerCase();
  if (!raw || /^q:qitem[-_]/i.test(raw) || /^qitem[-_]/i.test(raw)) return [];
  const tokens = raw.split(/[-_/]+/).filter(Boolean);
  if (tokens.length === 0 || TECHNICAL_EPIC_PREFIXES.has(tokens[0]) || /^\d+$/.test(tokens[0])) {
    return [];
  }
  return tokens;
}

/**
 * Pure 2-pass Epic grouping for slices:
 * 1. Explicit `epic` / `mission` metadata wins.
 * 2. Pass A: Shared 2-token prefix (e.g. `trex-pay-*` across >=2 slices).
 * 3. Pass B: Among remaining slices only, shared 1-token prefix (`ux-*`, `elb-*` across >=2 slices).
 * 4. Fallback: `project` / `rigId` so singletons & raw `q:qitem-*` IDs never create noisy groups.
 */
export function inferEpicGroups(sliceEntries = []) {
  const list = Array.isArray(sliceEntries) ? sliceEntries : [];
  const resolved = new Array(list.length).fill(null);
  const p2Counts = new Map();

  // Pass 0: Explicit epic / mission & count 2-token prefixes
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s) continue;
    const explicit = String(s.explicitEpic || '').trim();
    if (explicit && !/^(default|none|general)$/i.test(explicit)) {
      resolved[i] = explicit;
      continue;
    }
    const tokens = extractEpicTokens(s.slice);
    if (tokens.length >= 3 && !/^\d+$/.test(tokens[1])) {
      const p2 = `${tokens[0]}-${tokens[1]}`;
      p2Counts.set(p2, (p2Counts.get(p2) || 0) + 1);
    }
  }

  // Pass A: Assign shared 2-token prefixes, then count 1-token prefixes ONLY on remaining items
  const p1Counts = new Map();
  for (let i = 0; i < list.length; i++) {
    if (resolved[i]) continue;
    const s = list[i];
    if (!s) continue;
    const tokens = extractEpicTokens(s.slice);
    if (tokens.length >= 3 && !/^\d+$/.test(tokens[1])) {
      const p2 = `${tokens[0]}-${tokens[1]}`;
      if ((p2Counts.get(p2) || 0) >= 2) {
        resolved[i] = p2;
        continue;
      }
    }
    if (tokens.length >= 2) {
      const p1 = tokens[0];
      p1Counts.set(p1, (p1Counts.get(p1) || 0) + 1);
    }
  }

  // Pass B: Shared 1-token prefix or project/rigId fallback
  return list.map((s, i) => {
    if (resolved[i]) return { ...s, epic: resolved[i] };
    const tokens = extractEpicTokens(s && s.slice);
    if (tokens.length >= 2) {
      const p1 = tokens[0];
      if ((p1Counts.get(p1) || 0) >= 2) return { ...s, epic: p1 };
    }
    const fallback = String((s && (s.project || s.rigId)) || (tokens[0] || 'general')).trim();
    return { ...s, epic: fallback || 'general' };
  });
}

function matchesRigFilter(rigFilter, rigId, seatId) {
  if (!rigFilter || rigFilter === 'all') return true;
  return rigInScope(rigFilter, rigId) || seatInRigScope(rigFilter, seatId);
}

function extractNodeSummary(node, parkedSeats = {}) {
  const seatId = (node && (node.canonicalSessionName || node.logicalId || node.id)) || '';
  if (!seatId) return null;
  const rigId = (node && node.rigId) || rigFromSeat(seatId) || 'default';
  const act = (node && node.activityState) || {};
  const display = act.display || (node && node.agentActivity && node.agentActivity.state) || (node && node.state) || 'idle';
  const needsInputCount = Number((act.needsInput && act.needsInput.count) || (node && node.needsInputCount) || 0);
  const needsInputReason = String((act.needsInput && act.needsInput.reason) || (node && node.needsInputReason) || '').slice(0, 140);
  const shellExited = Boolean((act && act.shellExited) || (node && node.shellExited));
  const parkedObj = (parkedSeats && parkedSeats[seatId]) || (node && node.parkedData) || null;
  const parked = Boolean(parkedObj && parkedObj.parked);
  const parkedReason = String((parkedObj && parkedObj.reason) || (node && node.parkedReason) || '').slice(0, 120);
  const cu = (node && node.contextUsage) || null;
  const ctxPct = cu && typeof cu.usedPercentage === 'number'
    ? Math.round(cu.usedPercentage)
    : (typeof node.ctxPct === 'number' ? Math.round(node.ctxPct) : null);
  const assignedWorkCount = Number(
    (node && node.workState && node.workState.assignedCount) ||
    (node && node.assignedWorkCount) ||
    0
  );

  let normState = 'idle';
  if (shellExited) normState = 'shell_exited';
  else if (display === 'needs-input' || display === 'urgent' || needsInputCount > 0) normState = 'needs_input';
  else if (parked) normState = 'parked';
  else if (display === 'working' || display === 'running') normState = 'working';

  return {
    seatId,
    rigId,
    normState,
    display,
    needsInputCount,
    needsInputReason,
    shellExited,
    parked,
    parkedReason,
    ctxPct,
    assignedWorkCount
  };
}

/**
 * Compares previous compact snapshot state against the latest telemetry payload
 * and emits only meaningful edge-triggered transition events (+ periodic checkpoint).
 */
export function diffTelemetrySnapshots(prevState, payload, nowMs = Date.now()) {
  const tsIso = new Date(nowMs).toISOString();
  const nodes = Array.isArray(payload && payload.nodes) ? payload.nodes : [];
  const parkedSeats = (payload && payload.parkedSeats) || {};
  const gitRadar = (payload && payload.gitRadar) || null;
  const intelligence = (payload && payload.intelligence) || null;
  const usageSummary = (payload && payload.fleetUsageSummary) || {};
  const activeQueue = Array.isArray(payload && payload.activeQueue) ? payload.activeQueue : [];

  const nextSeats = {};
  const events = [];

  for (const rawNode of nodes) {
    const cur = extractNodeSummary(rawNode, parkedSeats);
    if (!cur) continue;
    nextSeats[cur.seatId] = cur;

    const prev = prevState && prevState.seats ? prevState.seats[cur.seatId] : null;
    if (!prev) continue;

    // 1. Seat state transitions
    if (prev.normState !== cur.normState) {
      if (cur.normState === 'shell_exited') {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'seat_state',
          severity: 'critical',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `state:${cur.seatId}:shell_exited`,
          title: `${shortSeatLabel(cur.seatId)} exited to OS shell`,
          detail: 'Agent process terminated; restart required.',
          meta: { from: prev.normState, to: cur.normState }
        });
      } else if (cur.normState === 'needs_input') {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'seat_state',
          severity: 'critical',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `state:${cur.seatId}:needs_input`,
          title: `${shortSeatLabel(cur.seatId)} waiting for human (HITL)`,
          detail: cur.needsInputReason || 'Stopped at terminal confirmation prompt.',
          meta: { from: prev.normState, to: cur.normState, needsInputCount: cur.needsInputCount }
        });
      } else if (prev.normState === 'needs_input') {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'seat_state',
          severity: 'success',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `state:${cur.seatId}:hitl_cleared`,
          title: `${shortSeatLabel(cur.seatId)} resumed from HITL`,
          detail: `State: ${cur.normState}`,
          meta: { from: prev.normState, to: cur.normState }
        });
      } else if (cur.normState === 'parked') {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'seat_state',
          severity: cur.assignedWorkCount > 0 ? 'warn' : 'info',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `state:${cur.seatId}:parked`,
          title: `${shortSeatLabel(cur.seatId)} parked`,
          detail: cur.parkedReason || (cur.assignedWorkCount > 0 ? `${cur.assignedWorkCount} open obligations` : 'No active wake timer'),
          meta: { from: prev.normState, to: cur.normState, assignedWorkCount: cur.assignedWorkCount }
        });
      } else if (prev.normState === 'parked' && cur.normState === 'working') {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'seat_state',
          severity: 'success',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `state:${cur.seatId}:unparked`,
          title: `${shortSeatLabel(cur.seatId)} unparked & resumed work`,
          detail: 'Active execution resumed.',
          meta: { from: prev.normState, to: cur.normState }
        });
      }
    }

    // 2. Context window threshold crossings & compactions
    if (typeof prev.ctxPct === 'number' && typeof cur.ctxPct === 'number') {
      if (prev.ctxPct < CTX_CRIT_THRESHOLD && cur.ctxPct >= CTX_CRIT_THRESHOLD) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'ctx_event',
          severity: 'critical',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `ctx:${cur.seatId}:crit`,
          title: `${shortSeatLabel(cur.seatId)} context critical (${cur.ctxPct}%)`,
          detail: `Crossed ${CTX_CRIT_THRESHOLD}% threshold (${prev.ctxPct}% -> ${cur.ctxPct}%).`,
          meta: { fromPct: prev.ctxPct, toPct: cur.ctxPct, eventType: 'overheat' }
        });
      } else if (prev.ctxPct < CTX_WARN_THRESHOLD && cur.ctxPct >= CTX_WARN_THRESHOLD) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'ctx_event',
          severity: 'warn',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `ctx:${cur.seatId}:warn`,
          title: `${shortSeatLabel(cur.seatId)} context reached ${cur.ctxPct}%`,
          detail: `Recommend /compact soon (${prev.ctxPct}% -> ${cur.ctxPct}%).`,
          meta: { fromPct: prev.ctxPct, toPct: cur.ctxPct, eventType: 'warn' }
        });
      } else if (prev.ctxPct - cur.ctxPct >= CTX_COMPACT_DROP_PCT) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'ctx_event',
          severity: 'success',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `ctx:${cur.seatId}:compact`,
          title: `${shortSeatLabel(cur.seatId)} context compacted (${prev.ctxPct}% → ${cur.ctxPct}%)`,
          detail: `Reclaimed ${prev.ctxPct - cur.ctxPct}% context window.`,
          meta: { fromPct: prev.ctxPct, toPct: cur.ctxPct, eventType: 'compacted' }
        });
      }
    }
  }

  // 3. Git Worktree / Conflict transitions
  const nextConflictKeys = {};
  const nextUnmergedKeys = {};
  if (gitRadar && Array.isArray(gitRadar.conflicts)) {
    for (const c of gitRadar.conflicts) {
      const ck = `${c.repoKey || c.repoLabel || 'repo'}::${c.filePath}`;
      const primarySeat = (c.workspaces && c.workspaces[0] && c.workspaces[0].seatIds && c.workspaces[0].seatIds[0]) || null;
      nextConflictKeys[ck] = {
        filePath: c.filePath,
        severity: c.severity || 'medium',
        seatId: primarySeat,
        rigId: rigFromSeat(primarySeat) || 'all',
        dirs: (c.workspaces || []).map(w => w.dirName).filter(Boolean)
      };
    }
  }
  if (gitRadar && Array.isArray(gitRadar.unmergedWorkspaces)) {
    for (const u of gitRadar.unmergedWorkspaces) {
      const uk = u.workspaceId || u.dirName;
      const primarySeat = (u.seatIds && u.seatIds[0]) || null;
      nextUnmergedKeys[uk] = {
        dirName: u.dirName,
        unmergedCount: u.unmergedCount || 1,
        seatId: primarySeat,
        rigId: rigFromSeat(primarySeat) || 'all'
      };
    }
  }

  if (prevState) {
    const prevConflicts = prevState.gitConflicts || {};
    for (const [ck, info] of Object.entries(nextConflictKeys)) {
      if (!prevConflicts[ck]) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'git_alert',
          severity: info.severity === 'high' ? 'critical' : 'warn',
          rigId: info.rigId,
          seatId: info.seatId,
          key: `git:overlap:${ck}`,
          title: `Cross-worktree overlap: ${info.filePath}`,
          detail: `Edited in parallel across ${info.dirs.join(' vs ')}.`,
          meta: { filePath: info.filePath, dirs: info.dirs, alertType: 'overlap' }
        });
      }
    }
    for (const [ck, oldInfo] of Object.entries(prevConflicts)) {
      if (!nextConflictKeys[ck]) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'git_alert',
          severity: 'success',
          rigId: oldInfo.rigId,
          seatId: oldInfo.seatId,
          key: `git:overlap_cleared:${ck}`,
          title: `Worktree overlap resolved: ${oldInfo.filePath}`,
          detail: 'File is no longer modified concurrently.',
          meta: { filePath: oldInfo.filePath, alertType: 'overlap_cleared' }
        });
      }
    }

    const prevUnmerged = prevState.gitUnmerged || {};
    for (const [uk, info] of Object.entries(nextUnmergedKeys)) {
      if (!prevUnmerged[uk]) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'git_alert',
          severity: 'critical',
          rigId: info.rigId,
          seatId: info.seatId,
          key: `git:unmerged:${uk}`,
          title: `Unmerged conflict in ${info.dirName} (${info.unmergedCount})`,
          detail: 'Repository index contains unresolved merge entries.',
          meta: { dirName: info.dirName, unmergedCount: info.unmergedCount, alertType: 'unmerged' }
        });
      }
    }
  }

  // 3.5. Slice & Epic milestone transitions (persisted in shift-events.jsonl across shifts!)
  const nextSlices = {};
  for (const q of activeQueue) {
    if (!q || typeof q !== 'object') continue;
    const rawSlice = q.slice || (Array.isArray(q.tags) ? (q.tags.find(t => String(t).startsWith('slice:')) || '') : '');
    const sliceName = cleanSliceName(rawSlice);
    if (!sliceName) continue;
    const st = String(q.state || 'pending').toLowerCase();
    const dst = String(q.destinationSession || q.to || '').trim();
    const src = String(q.sourceSession || q.from || '').trim();
    const rigId = q.rigId || rigFromSeat(dst) || rigFromSeat(src) || 'all';
    const epic = String(q.epic || q.mission || '').trim();
    const stage = st === 'blocked' ? 'blocked' : (isQaSeat(dst) ? 'qa' : 'active');
    const prevRec = nextSlices[sliceName];
    const rank = { blocked: 3, qa: 2, active: 1 };
    if (!prevRec || (rank[stage] || 0) >= (rank[prevRec.stage] || 0)) {
      nextSlices[sliceName] = { slice: sliceName, stage, state: st, epic, rigId, seatId: dst || src || null };
    }
  }
  if (prevState && prevState.slices) {
    const prevSlices = prevState.slices;
    for (const [sliceName, cur] of Object.entries(nextSlices)) {
      const prev = prevSlices[sliceName];
      if (!prev) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'slice_milestone',
          severity: cur.stage === 'blocked' ? 'warn' : 'info',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `slice:${sliceName}:started`,
          title: `Slice started: ${sliceName}`,
          detail: cur.epic ? `Epic: ${cur.epic} · stage=${cur.stage}` : `Stage: ${cur.stage}`,
          meta: { slice: sliceName, epic: cur.epic || '', stage: cur.stage, milestone: 'started' }
        });
      } else if (prev.stage !== cur.stage) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'slice_milestone',
          severity: cur.stage === 'blocked' ? 'warn' : 'info',
          rigId: cur.rigId,
          seatId: cur.seatId,
          key: `slice:${sliceName}:${cur.stage}`,
          title: cur.stage === 'blocked'
            ? `Slice blocked: ${sliceName}`
            : (cur.stage === 'qa' ? `Slice entered QA: ${sliceName}` : `Slice resumed: ${sliceName}`),
          detail: `${prev.stage} → ${cur.stage}${cur.epic ? ` (epic: ${cur.epic})` : ''}`,
          meta: { slice: sliceName, epic: cur.epic || '', fromStage: prev.stage, stage: cur.stage, milestone: cur.stage }
        });
      }
    }
    for (const [sliceName, old] of Object.entries(prevSlices)) {
      if (!nextSlices[sliceName]) {
        events.push({
          ts: tsIso,
          tsMs: nowMs,
          kind: 'slice_milestone',
          severity: 'success',
          rigId: old.rigId,
          seatId: old.seatId,
          key: `slice:${sliceName}:closed`,
          title: `Slice closed: ${sliceName}`,
          detail: old.epic ? `Epic: ${old.epic} · left active queue` : 'Completed / left active queue.',
          meta: { slice: sliceName, epic: old.epic || '', fromStage: old.stage, stage: 'closed', milestone: 'closed' }
        });
      }
    }
  }

  // 4. Periodic telemetry checkpoint (for spend/token/health deltas across windows)
  const seatValues = Object.values(nextSeats);
  const workingCount = seatValues.filter(s => s.normState === 'working').length;
  const urgentCount = seatValues.filter(s => s.normState === 'needs_input' || s.normState === 'shell_exited').length;
  const estUsd = Number(usageSummary.totalEstUsd) || 0;
  const totalTokens = Number(usageSummary.totalTokens) || 0;
  const healthScore = intelligence && typeof intelligence.healthScore === 'number' ? intelligence.healthScore : null;

  const prevCpTs = (prevState && prevState.lastCheckpointMs) || 0;
  const prevCpUsd = (prevState && typeof prevState.lastCheckpointUsd === 'number') ? prevState.lastCheckpointUsd : estUsd;
  const needCheckpoint = !prevState ||
    (nowMs - prevCpTs >= CHECKPOINT_INTERVAL_MS) ||
    Math.abs(estUsd - prevCpUsd) >= CHECKPOINT_SPEND_DELTA_USD;

  let lastCheckpointMs = prevCpTs;
  let lastCheckpointUsd = prevCpUsd;
  if (needCheckpoint && seatValues.length > 0) {
    lastCheckpointMs = nowMs;
    lastCheckpointUsd = estUsd;
    events.push({
      ts: tsIso,
      tsMs: nowMs,
      kind: 'checkpoint',
      severity: 'info',
      rigId: (payload && payload.requestedRig) || 'all',
      seatId: null,
      key: `cp:${Math.floor(nowMs / 60000)}`,
      title: `Telemetry checkpoint`,
      detail: `working=${workingCount}, urgent=${urgentCount}, openQueue=${activeQueue.length}`,
      meta: {
        seatsCount: seatValues.length,
        workingCount,
        urgentCount,
        openQueueCount: activeQueue.length,
        estUsd: Math.round(estUsd * 100) / 100,
        totalTokens,
        healthScore,
        conflictCount: Object.keys(nextConflictKeys).length
      }
    });
  }

  return {
    events,
    nextState: {
      seats: nextSeats,
      slices: nextSlices,
      gitConflicts: nextConflictKeys,
      gitUnmerged: nextUnmergedKeys,
      lastCheckpointMs,
      lastCheckpointUsd
    }
  };
}

/**
 * Builds the Shift Catch-Up / Overnight Digest across the chosen time window
 * by fusing persisted append-only shift events + live OpenRig history, decisions,
 * usage metrics, git worktree radar, and current unresolved blockers.
 */
export function buildShiftDigest({
  windowHours = 8,
  sinceMs = 0,
  nowMs = Date.now(),
  rigFilter = 'all',
  events = [],
  ganttItems = [],
  activeQueue = [],
  decisions = [],
  nodes = [],
  parkedSeats = {},
  seatUsage = {},
  fleetUsageSummary = {},
  gitRadar = null,
  actionAudit = [],
  intelligence = null,
  historyMeta = null
} = {}) {
  const safeHours = Math.max(0.25, Math.min(168, Number(windowHours) || 8));
  const usedSinceVisit = Boolean(sinceMs && Number.isFinite(sinceMs) && sinceMs > 0 && sinceMs < nowMs);
  const cutoffMs = usedSinceVisit ? sinceMs : (nowMs - safeHours * 3600 * 1000);
  const actualDurationMs = Math.max(60_000, nowMs - cutoffMs);

  // 1. Filter persisted events within window & rig
  const windowEvents = (Array.isArray(events) ? events : []).filter(ev => {
    if (!ev) return false;
    const t = toMs(ev.tsMs || ev.ts);
    if (t < cutoffMs || t > nowMs + 60_000) return false;
    return matchesRigFilter(rigFilter, ev.rigId, ev.seatId);
  });

  const checkpoints = windowEvents.filter(e => e.kind === 'checkpoint').sort((a, b) => toMs(a.tsMs || a.ts) - toMs(b.tsMs || b.ts));
  const nonCheckpointEvents = windowEvents.filter(e => e.kind !== 'checkpoint');

  // 2. Completed, active & blocked slices from OpenRig ganttItems + activeQueue inside the shift window
  const sliceMap = new Map();
  const touchSlice = (raw, fromActiveQueue = false) => {
    if (!raw) return;
    const seatA = raw.from || raw.sourceSession || '';
    const seatB = raw.to || raw.destinationSession || '';
    const rigId = raw.rigId || rigFromSeat(seatB) || rigFromSeat(seatA) || '';
    if (rigFilter !== 'all' && !matchesRigFilter(rigFilter, rigId, seatA) && !matchesRigFilter(rigFilter, rigId, seatB)) {
      return;
    }
    const createdT = toMs(raw.createdAt || raw.ts);
    const endT = toMs(raw.endAt || raw.tsUpdated || raw.updatedAt || raw.claimedAt || raw.createdAt || raw.ts);
    if (!fromActiveQueue && endT > 0 && endT < cutoffMs) return;
    const state = String(raw.state || '').toLowerCase();
    const rawSliceTag = raw.slice || (Array.isArray(raw.tags) ? (raw.tags.find(t => String(t).startsWith('slice:')) || '') : '') || raw.chain || '';
    const sliceName = cleanSliceName(rawSliceTag);
    if (!sliceName) return;

    if (!sliceMap.has(sliceName)) {
      sliceMap.set(sliceName, {
        slice: sliceName,
        explicitEpic: String(raw.epic || raw.mission || '').trim(),
        project: String(raw.project || '').trim(),
        rigId: rigId || 'local',
        doneCount: 0,
        activeCount: 0,
        blockedCount: 0,
        openBlockedCount: 0,
        openActiveCount: 0,
        qaRounds: 0,
        inQaNow: false,
        seenItemIds: new Set(),
        seats: new Set(),
        fullSeatIds: new Set(),
        firstAtMs: Infinity,
        latestAtMs: 0,
        latestState: '',
        latestSummary: ''
      });
    }
    const entry = sliceMap.get(sliceName);
    if (!entry.explicitEpic && (raw.epic || raw.mission)) entry.explicitEpic = String(raw.epic || raw.mission).trim();
    if (!entry.project && raw.project) entry.project = String(raw.project).trim();
    if ((!entry.rigId || entry.rigId === 'local') && rigId) entry.rigId = rigId;

    const itemId = String(raw.qitemId || raw.id || '').trim();
    const duplicateAcrossSources = Boolean(itemId && entry.seenItemIds.has(itemId));
    if (itemId) entry.seenItemIds.add(itemId);

    if (fromActiveQueue) {
      if (state === 'blocked') entry.openBlockedCount += 1;
      else entry.openActiveCount += 1;
      if (isQaSeat(seatB)) entry.inQaNow = true;
    }

    if (!duplicateAcrossSources) {
      if (state === 'done' || state === 'closed' || state === 'accepted' || state === 'completed') {
        entry.doneCount += 1;
      } else if (state === 'blocked') {
        entry.blockedCount += 1;
      } else if (state === 'in-progress' || state === 'pending' || state === 'claimed' || state === 'open' || state === 'handed-off' || fromActiveQueue) {
        entry.activeCount += 1;
        if (isQaSeat(seatB)) entry.inQaNow = true;
      }
    }
    if (isQaSeat(seatB) && !fromActiveQueue) {
      entry.qaRounds += 1;
    }
    if (seatA) { entry.seats.add(shortSeatLabel(seatA)); entry.fullSeatIds.add(seatA); }
    if (seatB) { entry.seats.add(shortSeatLabel(seatB)); entry.fullSeatIds.add(seatB); }
    if (createdT > 0 && createdT < entry.firstAtMs) entry.firstAtMs = createdT;
    if (endT >= entry.latestAtMs) {
      entry.latestAtMs = endT;
      if (state) entry.latestState = state;
      if (raw.summary) entry.latestSummary = String(raw.summary).slice(0, 140);
    }
  };

  for (const raw of (Array.isArray(ganttItems) ? ganttItems : [])) touchSlice(raw, false);
  for (const raw of (Array.isArray(activeQueue) ? activeQueue : [])) touchSlice(raw, true);

  const groupedSlices = inferEpicGroups([...sliceMap.values()]);
  const completedSlices = [];
  const activeSlices = [];
  const blockedSlices = [];
  const allSliceObjs = [];

  for (const entry of groupedSlices) {
    const isBlockedNow = entry.openBlockedCount > 0 || (entry.openActiveCount === 0 && entry.blockedCount > 0 && entry.doneCount === 0);
    const isActiveNow = entry.openActiveCount > 0 || (entry.activeCount > 0 && entry.latestState !== 'done' && entry.latestState !== 'closed' && entry.latestState !== 'accepted' && entry.latestState !== 'completed');
    const status = isBlockedNow
      ? 'blocked'
      : (isActiveNow
          ? (entry.inQaNow ? 'in_qa' : 'active')
          : 'completed');
    const startedInShift = Number.isFinite(entry.firstAtMs) && entry.firstAtMs >= cutoffMs;
    const inShiftDelta = status === 'completed'
      ? 'closed_in_shift'
      : (startedInShift ? 'started_in_shift' : 'continued_in_shift');

    // Correlate shift events touching this slice (explicit meta.slice OR participating seatId)
    let shiftEventsCount = 0;
    for (const ev of nonCheckpointEvents) {
      const evSlice = String(ev?.meta?.slice || '').trim();
      if (evSlice && evSlice === entry.slice) {
        shiftEventsCount += 1;
      } else if (ev.seatId && entry.fullSeatIds.has(ev.seatId)) {
        shiftEventsCount += 1;
      }
    }

    const isRawQitem = /^q:qitem[-_]/i.test(entry.slice);
    const displayTitle = isRawQitem && entry.latestSummary
      ? entry.latestSummary.slice(0, 68)
      : entry.slice;

    const obj = {
      slice: entry.slice,
      displayTitle,
      epic: entry.epic,
      rigId: entry.rigId,
      status,
      inShiftDelta,
      doneCount: entry.doneCount,
      activeCount: entry.activeCount,
      blockedCount: entry.openBlockedCount || (isBlockedNow ? entry.blockedCount : 0),
      qaRounds: entry.qaRounds,
      shiftEventsCount,
      seats: Array.from(entry.seats).slice(0, 5),
      fullSeatIds: Array.from(entry.fullSeatIds).slice(0, 8),
      firstAt: Number.isFinite(entry.firstAtMs) && entry.firstAtMs > 0 ? new Date(entry.firstAtMs).toISOString() : null,
      latestAt: entry.latestAtMs ? new Date(entry.latestAtMs).toISOString() : null,
      latestSummary: entry.latestSummary
    };
    allSliceObjs.push(obj);
    if (status === 'completed') completedSlices.push(obj);
    else if (status === 'blocked') { blockedSlices.push(obj); activeSlices.push(obj); }
    else activeSlices.push(obj);
  }
  completedSlices.sort((a, b) => toMs(b.latestAt) - toMs(a.latestAt));
  activeSlices.sort((a, b) => (b.blockedCount - a.blockedCount) || (toMs(b.latestAt) - toMs(a.latestAt)));

  // Roll up slices into shift-correlated Epics
  const epicMap = new Map();
  for (const s of allSliceObjs) {
    if (!epicMap.has(s.epic)) {
      epicMap.set(s.epic, {
        epic: s.epic,
        rigIds: new Set(),
        totalSlices: 0,
        completedCount: 0,
        activeCount: 0,
        blockedCount: 0,
        qaRounds: 0,
        handoffsCount: 0,
        shiftEventsCount: 0,
        slices: []
      });
    }
    const ep = epicMap.get(s.epic);
    if (s.rigId) ep.rigIds.add(s.rigId);
    ep.totalSlices += 1;
    if (s.status === 'completed') ep.completedCount += 1;
    else if (s.status === 'blocked') ep.blockedCount += 1;
    else ep.activeCount += 1;
    ep.qaRounds += s.qaRounds;
    ep.handoffsCount += s.doneCount + s.activeCount + s.blockedCount;
    ep.shiftEventsCount += s.shiftEventsCount;
    ep.slices.push(s);
  }
  const statusOrder = { blocked: 0, in_qa: 1, active: 2, completed: 3 };
  const epicRollups = [...epicMap.values()].map(ep => {
    ep.slices.sort((a, b) => (statusOrder[a.status] - statusOrder[b.status]) || (toMs(b.latestAt) - toMs(a.latestAt)));
    const status = ep.blockedCount > 0 ? 'blocked' : (ep.activeCount > 0 ? 'active' : 'done');
    const progressPct = ep.totalSlices > 0 ? Math.round((ep.completedCount / ep.totalSlices) * 100) : 0;
    return {
      epic: ep.epic,
      rigIds: Array.from(ep.rigIds),
      totalSlices: ep.totalSlices,
      completedCount: ep.completedCount,
      activeCount: ep.activeCount,
      blockedCount: ep.blockedCount,
      qaRounds: ep.qaRounds,
      handoffsCount: ep.handoffsCount,
      shiftEventsCount: ep.shiftEventsCount,
      progressPct,
      status,
      slices: ep.slices
    };
  }).sort((a, b) => {
    const rank = { blocked: 0, active: 1, done: 2 };
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    return (b.totalSlices - a.totalSlices) || (b.shiftEventsCount - a.shiftEventsCount) || a.epic.localeCompare(b.epic);
  });

  // 3. Decisions inside the window
  const recentDecisions = (Array.isArray(decisions) ? decisions : [])
    .filter(d => {
      if (!d) return false;
      const dt = toMs(d.ts || d.timestamp || d.createdAt || d.date);
      if (dt > 0 && dt < cutoffMs) return false;
      if (!matchesRigFilter(rigFilter, d.rigId, d.seatId)) return false;
      return true;
    })
    .slice(0, 10)
    .map(d => ({
      id: d.id || d.decisionId || '',
      ts: d.ts || d.timestamp || d.date || '',
      title: String(d.title || d.summary || d.decision || d.subject || '').slice(0, 140),
      scope: String(d.scope || d.slice || d.rigId || '')
    }))
    .filter(d => d.title);

  // 4. Open attention items RIGHT NOW (what still requires operator action)
  const openAttentionNow = [];
  for (const rawNode of (Array.isArray(nodes) ? nodes : [])) {
    const s = extractNodeSummary(rawNode, parkedSeats);
    if (!s || !matchesRigFilter(rigFilter, s.rigId, s.seatId)) continue;
    if (s.normState === 'shell_exited') {
      openAttentionNow.push({
        severity: 'p0',
        kind: 'shell_exited',
        seatId: s.seatId,
        title: `${shortSeatLabel(s.seatId)}: agent exited to OS shell`,
        detail: 'Requires relaunch (rig seat launch --fresh --stop).',
        actionTransport: 'select_seat',
        actionPayload: ''
      });
    } else if (s.normState === 'needs_input') {
      openAttentionNow.push({
        severity: 'p0',
        kind: 'hitl',
        seatId: s.seatId,
        title: `${shortSeatLabel(s.seatId)}: waiting for HITL approval`,
        detail: s.needsInputReason || 'Interactive terminal prompt awaiting decision.',
        actionTransport: 'modal_terminal',
        actionPayload: ''
      });
    } else if (s.normState === 'parked' && s.assignedWorkCount > 0) {
      openAttentionNow.push({
        severity: 'p1',
        kind: 'parked',
        seatId: s.seatId,
        title: `${shortSeatLabel(s.seatId)}: parked with ${s.assignedWorkCount} open item(s)`,
        detail: s.parkedReason || 'Open obligations without active wake timer.',
        actionTransport: 'select_seat',
        actionPayload: ''
      });
    }
    if (typeof s.ctxPct === 'number' && s.ctxPct >= CTX_WARN_THRESHOLD) {
      openAttentionNow.push({
        severity: s.ctxPct >= CTX_CRIT_THRESHOLD ? 'p0' : 'p1',
        kind: 'hot_ctx',
        seatId: s.seatId,
        title: `${shortSeatLabel(s.seatId)}: context at ${s.ctxPct}%`,
        detail: 'Run /compact before context degradation.',
        actionTransport: 'select_seat',
        actionPayload: ''
      });
    }
  }

  if (gitRadar && Array.isArray(gitRadar.unmergedWorkspaces)) {
    for (const u of gitRadar.unmergedWorkspaces) {
      const seatId = (u.seatIds && u.seatIds[0]) || '';
      if (!matchesRigFilter(rigFilter, null, seatId)) continue;
      openAttentionNow.push({
        severity: 'p0',
        kind: 'git_unmerged',
        seatId,
        title: `${u.dirName}: ${u.unmergedCount} unmerged git conflict(s)`,
        detail: 'Unresolved merge index entries blocking clean commits.',
        actionTransport: 'git_diff',
        actionPayload: ''
      });
    }
  }
  if (gitRadar && Array.isArray(gitRadar.conflicts)) {
    for (const c of gitRadar.conflicts.slice(0, 6)) {
      const seatId = (c.workspaces && c.workspaces[0] && c.workspaces[0].seatIds && c.workspaces[0].seatIds[0]) || '';
      if (!matchesRigFilter(rigFilter, null, seatId)) continue;
      const dirs = (c.workspaces || []).map(w => w.dirName).join(' vs ');
      openAttentionNow.push({
        severity: c.severity === 'high' ? 'p1' : 'p2',
        kind: 'git_overlap',
        seatId,
        title: `Overlap on ${c.filePath}`,
        detail: `Modified across ${dirs}.`,
        actionTransport: 'git_diff',
        actionPayload: c.filePath
      });
    }
  }

  const sevRank = { p0: 0, p1: 1, p2: 2 };
  openAttentionNow.sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));

  // 5. Operator actions inside the window (from ActionAuditLog + persisted operator_action events)
  const auditInWindow = (Array.isArray(actionAudit) ? actionAudit : []).filter(a => {
    if (!a) return false;
    const t = toMs(a.executedAt);
    if (t < cutoffMs) return false;
    return matchesRigFilter(rigFilter, null, a.targetSeatId);
  });
  const persistedActions = nonCheckpointEvents.filter(e => e.kind === 'operator_action');
  const seenExecIds = new Set(auditInWindow.map(a => a.execId).filter(Boolean));
  const mergedActionsCount = auditInWindow.length + persistedActions.filter(e => !(e.meta && seenExecIds.has(e.meta.execId))).length;
  const verifiedActionsCount =
    auditInWindow.filter(a => a.postconditionStatus === 'verified').length +
    persistedActions.filter(e => !(e.meta && seenExecIds.has(e.meta.execId)) && e.meta && e.meta.postconditionStatus === 'verified').length;

  // 6. Spend & token delta calculation (checkpoint delta preferred; honest 24h fallback when freshly booted)
  let spendUsd = 0;
  let totalTokens = 0;
  let spendSource = 'usage_24h';
  if (checkpoints.length >= 2) {
    const first = checkpoints[0].meta || {};
    const last = checkpoints[checkpoints.length - 1].meta || {};
    const dUsd = (Number(last.estUsd) || 0) - (Number(first.estUsd) || 0);
    const dTok = (Number(last.totalTokens) || 0) - (Number(first.totalTokens) || 0);
    if (dUsd >= 0 && dTok >= 0 && (dUsd > 0 || dTok > 0)) {
      spendUsd = Math.round(dUsd * 100) / 100;
      totalTokens = dTok;
      spendSource = 'checkpoints';
    }
  }
  if (spendSource === 'usage_24h') {
    let sumUsd = 0;
    let sumTok = 0;
    for (const [sid, u] of Object.entries(seatUsage || {})) {
      if (!u || !matchesRigFilter(rigFilter, null, sid)) continue;
      const win = (u.windows && u.windows.h24) || u;
      sumUsd += Number(win.estUsd) || 0;
      sumTok += Number(win.totalTokens) || 0;
    }
    if (sumUsd === 0 && sumTok === 0 && rigFilter === 'all' && fleetUsageSummary) {
      sumUsd = Number(fleetUsageSummary.totalEstUsd) || 0;
      sumTok = Number(fleetUsageSummary.totalTokens) || 0;
    }
    spendUsd = Math.round(sumUsd * 100) / 100;
    totalTokens = sumTok;
  }

  // 7. Merge & sort timeline (newest first, capped at 60)
  const timelineRaw = [...nonCheckpointEvents];
  for (const a of auditInWindow) {
    const alreadyPersisted = persistedActions.some(e => e.meta && e.meta.execId && e.meta.execId === a.execId);
    if (alreadyPersisted) continue;
    timelineRaw.push({
      ts: a.executedAt,
      tsMs: toMs(a.executedAt),
      kind: 'operator_action',
      severity: a.postconditionStatus === 'verified' ? 'success' : (a.postconditionStatus === 'failed' ? 'critical' : 'info'),
      rigId: rigFromSeat(a.targetSeatId) || 'all',
      seatId: a.targetSeatId,
      key: `audit:${a.execId}`,
      title: `${a.actionId} → ${shortSeatLabel(a.targetSeatId)}`,
      detail: `${a.payloadPreview || ''} (${a.postconditionStatus}: ${a.postconditionDetail || ''})`.trim(),
      meta: { execId: a.execId, postconditionStatus: a.postconditionStatus }
    });
  }
  timelineRaw.sort((a, b) => toMs(b.tsMs || b.ts) - toMs(a.tsMs || a.ts));
  const timeline = timelineRaw.slice(0, 60);

  const compactionsCount = nonCheckpointEvents.filter(e => e.kind === 'ctx_event' && e.meta && e.meta.eventType === 'compacted').length;
  const incidentsCount = nonCheckpointEvents.filter(e => e.severity === 'critical' || e.severity === 'warn').length;

  return {
    windowHours: usedSinceVisit ? Math.round((actualDurationMs / 3600000) * 10) / 10 : safeHours,
    usedSinceVisit,
    rigFilter: rigScopeLabel(rigFilter),
    cutoffIso: new Date(cutoffMs).toISOString(),
    nowIso: new Date(nowMs).toISOString(),
    healthScore: rigFilter === 'all' && intelligence && typeof intelligence.healthScore === 'number' ? intelligence.healthScore : null,
    kpis: {
      completedSlicesCount: completedSlices.length,
      activeSlicesCount: activeSlices.length,
      blockedSlicesCount: blockedSlices.length,
      epicsCount: epicRollups.length,
      openAttentionNowCount: openAttentionNow.length,
      p0NowCount: openAttentionNow.filter(x => x.severity === 'p0').length,
      incidentsCount,
      actionsCount: mergedActionsCount,
      verifiedActionsCount,
      compactionsCount,
      decisionsCount: recentDecisions.length,
      spendUsd,
      totalTokens,
      spendSource,
      eventsCount: timeline.length,
      openQueueCount: (Array.isArray(activeQueue) ? activeQueue : []).filter(q => matchesRigFilter(rigFilter, q.rigId, q.destinationSession || q.to) || seatInRigScope(rigFilter, q.sourceSession || q.from)).length
    },
    openAttentionNow,
    epicRollups: epicRollups.slice(0, 12),
    completedSlices: completedSlices.slice(0, 12),
    activeSlices: activeSlices.slice(0, 12),
    blockedSlices: blockedSlices.slice(0, 12),
    recentDecisions,
    timeline,
    historyMeta: historyMeta || null
  };
}

/**
 * Formats a Shift Catch-Up Digest into clean standup/handoff Markdown.
 */
export function formatShiftDigestMarkdown(digest, lang = 'en') {
  if (!digest) return '';
  const ru = lang === 'ru';
  const k = digest.kpis || {};
  const lines = [];
  const winTxt = digest.usedSinceVisit
    ? (ru ? `с последнего визита (~${digest.windowHours}ч)` : `since last visit (~${digest.windowHours}h)`)
    : (ru ? `последние ${digest.windowHours}ч` : `last ${digest.windowHours}h`);

  lines.push(ru
    ? `# 🌅 Сводка смены RigCommander (${winTxt})`
    : `# 🌅 RigCommander Shift Catch-Up Digest (${winTxt})`);
  lines.push(`- ${ru ? 'Период' : 'Window'}: ${digest.cutoffIso} → ${digest.nowIso}`);
  lines.push(`- ${ru ? 'Сдано слайсов' : 'Completed slices'}: **${k.completedSlicesCount || 0}** | ${ru ? 'В работе' : 'Active'}: **${k.activeSlicesCount || 0}**`);
  lines.push(`- ${ru ? 'Требуют внимания сейчас' : 'Needs attention now'}: **${k.openAttentionNowCount || 0}** (P0: ${k.p0NowCount || 0})`);
  lines.push(`- ${ru ? 'Инцидентов за период' : 'Incidents'}: **${k.incidentsCount || 0}** | ${ru ? 'Компакций CTX' : 'Compactions'}: **${k.compactionsCount || 0}** | ${ru ? 'Действий' : 'Actions'}: **${k.actionsCount || 0}** (${k.verifiedActionsCount || 0} verified)`);
  lines.push(`- ${ru ? 'Расход API-экв.' : 'Est. API-eq spend'}: **$${(k.spendUsd || 0).toFixed(2)}** (${k.spendSource === 'checkpoints' ? (ru ? 'дельта окна' : 'window delta') : '24h'})`);
  lines.push('');

  if (Array.isArray(digest.openAttentionNow) && digest.openAttentionNow.length > 0) {
    lines.push(ru ? '## 🚨 Требует внимания СЕЙЧАС' : '## 🚨 Needs Attention NOW');
    for (const item of digest.openAttentionNow) {
      lines.push(`- **[${String(item.severity || 'p1').toUpperCase()}]** ${item.title} — ${item.detail}`);
    }
    lines.push('');
  }

  if (Array.isArray(digest.epicRollups) && digest.epicRollups.length > 0) {
    lines.push(ru ? '## 🎯 Эпики и слайсы за смену' : '## 🎯 Epics & Slices in Shift');
    for (const ep of digest.epicRollups) {
      const epStatus = ep.status === 'blocked'
        ? (ru ? 'БЛОКЕР' : 'BLOCKED')
        : (ep.status === 'done' ? (ru ? 'ЗАКРЫТ' : 'DONE') : (ru ? 'В РАБОТЕ' : 'ACTIVE'));
      lines.push(`### ${ep.epic} — ${epStatus} (${ep.completedCount}/${ep.totalSlices} ${ru ? 'слайсов' : 'slices'} · ${ep.progressPct}%${ep.shiftEventsCount ? ` · ${ep.shiftEventsCount} ${ru ? 'соб. смены' : 'shift events'}` : ''})`);
      for (const s of ep.slices) {
        const icon = s.status === 'completed' ? '✅' : (s.status === 'blocked' ? '🔴' : (s.status === 'in_qa' ? '🟣' : '🟢'));
        const deltaTxt = s.inShiftDelta === 'closed_in_shift'
          ? (ru ? 'закрыт в смене' : 'closed in shift')
          : (s.inShiftDelta === 'started_in_shift' ? (ru ? 'начат в смене' : 'started in shift') : (ru ? 'продолжается' : 'continued'));
        const qaTxt = s.qaRounds > 0 ? ` · QA×${s.qaRounds}` : '';
        const label = s.displayTitle || s.slice;
        const showSummary = s.latestSummary && s.latestSummary !== label;
        lines.push(`- ${icon} **${label}** (${deltaTxt}${qaTxt}${s.seats && s.seats.length ? ` · ${s.seats.join(', ')}` : ''})${showSummary ? `: ${s.latestSummary}` : ''}`);
      }
      lines.push('');
    }
  } else if (Array.isArray(digest.completedSlices) && digest.completedSlices.length > 0) {
    lines.push(ru ? '## ✅ Закрыто за период' : '## ✅ Completed in Window');
    for (const s of digest.completedSlices) {
      lines.push(`- **${s.slice}** (${s.doneCount} ${ru ? 'шаг.' : 'handoffs'}${s.seats && s.seats.length ? `, ${s.seats.join(', ')}` : ''})${s.latestSummary ? `: ${s.latestSummary}` : ''}`);
    }
    lines.push('');
  }

  if (Array.isArray(digest.timeline) && digest.timeline.length > 0) {
    lines.push(ru ? '## 🕒 Ключевые события смены' : '## 🕒 Key Shift Events');
    for (const ev of digest.timeline.slice(0, 15)) {
      const hhmm = String(ev.ts || '').slice(11, 16) || '--:--';
      lines.push(`- \`${hhmm}Z\` [${ev.kind}] ${ev.title}${ev.detail ? ` — ${ev.detail}` : ''}`);
    }
  }

  return lines.join('\n').trim() + '\n';
}

/**
 * Generates a human-friendly shift name from its start timestamp (e.g. "Дневная смена 02.12" / "Day Shift 02.12").
 */
export function formatDefaultShiftLabel(startedAtMs = Date.now(), lang = 'ru') {
  const d = new Date(Number.isFinite(startedAtMs) ? startedAtMs : Date.now());
  const h = d.getHours();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const en = lang === 'en';
  let period;
  if (h >= 0 && h < 6) period = en ? 'Night Shift' : 'Ночная смена';
  else if (h >= 6 && h < 12) period = en ? 'Morning Shift' : 'Утренняя смена';
  else if (h >= 12 && h < 18) period = en ? 'Day Shift' : 'Дневная смена';
  else period = en ? 'Evening Shift' : 'Вечерняя смена';
  return `${period} ${dd}.${mm}`;
}

/**
 * Builds a compact, secret-free shift snapshot record for persistence in `shifts.jsonl`.
 */
export function buildShiftRecord({
  shiftId = '',
  label = '',
  startedAt = '',
  endedAt = '',
  closedBy = 'manual',
  note = '',
  digest = null,
  lang = 'ru'
} = {}) {
  const endMs = toMs(endedAt) || Date.now();
  const startMs = toMs(startedAt) || toMs(digest && digest.cutoffIso) || (endMs - 8 * 3600_000);
  const id = String(shiftId || '').trim() || `shift-${new Date(startMs).toISOString().replace(/[-:T.]/g, '').slice(0, 12)}`;
  const k = (digest && digest.kpis) || {};
  const epics = (Array.isArray(digest && digest.epicRollups) ? digest.epicRollups : []).slice(0, 16).map(ep => ({
    epic: String(ep.epic || ''),
    rigIds: Array.isArray(ep.rigIds) ? ep.rigIds.slice(0, 4) : [],
    status: String(ep.status || 'active'),
    completedCount: Number(ep.completedCount) || 0,
    activeCount: Number(ep.activeCount) || 0,
    blockedCount: Number(ep.blockedCount) || 0,
    totalSlices: Number(ep.totalSlices) || 0,
    progressPct: Number(ep.progressPct) || 0,
    shiftEventsCount: Number(ep.shiftEventsCount) || 0,
    slices: (Array.isArray(ep.slices) ? ep.slices : []).slice(0, 16).map(s => ({
      slice: String(s.slice || ''),
      displayTitle: String(s.displayTitle || s.slice || '').slice(0, 80),
      status: String(s.status || 'active'),
      inShiftDelta: String(s.inShiftDelta || 'continued_in_shift'),
      qaRounds: Number(s.qaRounds) || 0
    }))
  }));

  return {
    schemaVersion: 1,
    shiftId: id,
    label: String(label || '').trim().slice(0, 96) || formatDefaultShiftLabel(startMs, lang),
    status: 'closed',
    closedBy: ['manual', 'auto_gap'].includes(closedBy) ? closedBy : 'manual',
    startedAt: new Date(startMs).toISOString(),
    endedAt: new Date(endMs).toISOString(),
    durationHours: Math.max(0.1, Math.round(((endMs - startMs) / 3600_000) * 10) / 10),
    rigFilter: String((digest && digest.rigFilter) || 'all'),
    note: String(note || '').trim().slice(0, 280),
    kpis: {
      completedSlicesCount: Number(k.completedSlicesCount) || 0,
      activeSlicesCount: Number(k.activeSlicesCount) || 0,
      blockedSlicesCount: Number(k.blockedSlicesCount) || 0,
      epicsCount: epics.length,
      openAttentionNowCount: Number(k.openAttentionNowCount) || 0,
      p0NowCount: Number(k.p0NowCount) || 0,
      incidentsCount: Number(k.incidentsCount) || 0,
      actionsCount: Number(k.actionsCount) || 0,
      verifiedActionsCount: Number(k.verifiedActionsCount) || 0,
      compactionsCount: Number(k.compactionsCount) || 0,
      spendUsd: Number(k.spendUsd) || 0,
      totalTokens: Number(k.totalTokens) || 0,
      spendSource: String(k.spendSource || 'checkpoints')
    },
    epics
  };
}

/**
 * Traces each epic across past closed shifts + the current active digest so operators see
 * how many shifts an epic has spanned and whether it is advancing or stalled.
 */
export function computeEpicShiftHistory(closedShifts = [], currentDigest = null) {
  const ordered = (Array.isArray(closedShifts) ? closedShifts : [])
    .filter(s => s && typeof s === 'object' && Array.isArray(s.epics))
    .slice()
    .sort((a, b) => toMs(a.startedAt) - toMs(b.startedAt));

  const trailByEpic = new Map();
  for (const sh of ordered) {
    for (const ep of sh.epics) {
      if (!ep || !ep.epic) continue;
      if (!trailByEpic.has(ep.epic)) trailByEpic.set(ep.epic, []);
      trailByEpic.get(ep.epic).push({
        shiftId: sh.shiftId,
        label: sh.label,
        startedAt: sh.startedAt,
        endedAt: sh.endedAt,
        status: ep.status,
        completedCount: Number(ep.completedCount) || 0,
        totalSlices: Number(ep.totalSlices) || 0,
        progressPct: Number(ep.progressPct) || 0,
        isCurrent: false
      });
    }
  }

  const curEpics = Array.isArray(currentDigest && currentDigest.epicRollups) ? currentDigest.epicRollups : [];
  const result = {};

  const epicNames = new Set([...trailByEpic.keys(), ...curEpics.map(e => e.epic).filter(Boolean)]);
  for (const epicName of epicNames) {
    const pastTrail = trailByEpic.get(epicName) || [];
    const cur = curEpics.find(e => e.epic === epicName) || null;
    const fullTrail = pastTrail.slice(-5);
    if (cur) {
      fullTrail.push({
        shiftId: 'current',
        label: 'Now',
        startedAt: (currentDigest && currentDigest.cutoffIso) || null,
        endedAt: (currentDigest && currentDigest.nowIso) || null,
        status: cur.status,
        completedCount: Number(cur.completedCount) || 0,
        totalSlices: Number(cur.totalSlices) || 0,
        progressPct: Number(cur.progressPct) || 0,
        isCurrent: true
      });
    }
    const prevEntry = pastTrail.length > 0 ? pastTrail[pastTrail.length - 1] : null;
    const progressDeltaPct = (cur && prevEntry) ? (Number(cur.progressPct) - Number(prevEntry.progressPct)) : null;
    const slicesClosedDelta = (cur && prevEntry) ? (Number(cur.completedCount) - Number(prevEntry.completedCount)) : null;
    const stalled = Boolean(cur && prevEntry && cur.status !== 'done' && progressDeltaPct <= 0 && slicesClosedDelta <= 0);
    result[epicName] = {
      epic: epicName,
      shiftsSpan: pastTrail.length + (cur ? 1 : 0),
      firstSeenAt: (pastTrail[0] && pastTrail[0].startedAt) || (currentDigest && currentDigest.cutoffIso) || null,
      progressDeltaPct,
      slicesClosedDelta,
      stalled,
      trail: fullTrail
    };
  }
  return result;
}

/**
 * Compares the current shift digest against the immediately preceding closed shift record.
 */
export function compareShiftRecords(currentDigest, prevShift) {
  if (!currentDigest || !prevShift || typeof prevShift !== 'object') return null;
  const ck = currentDigest.kpis || {};
  const pk = prevShift.kpis || {};
  const curEpics = Array.isArray(currentDigest.epicRollups) ? currentDigest.epicRollups : [];
  const prevEpicsByName = new Map((Array.isArray(prevShift.epics) ? prevShift.epics : []).map(e => [e.epic, e]));

  const epicsAdvanced = [];
  const epicsStalled = [];
  for (const ce of curEpics) {
    const pe = prevEpicsByName.get(ce.epic);
    if (!pe) continue;
    const dPct = (Number(ce.progressPct) || 0) - (Number(pe.progressPct) || 0);
    const dDone = (Number(ce.completedCount) || 0) - (Number(pe.completedCount) || 0);
    if (dPct > 0 || dDone > 0) {
      epicsAdvanced.push({ epic: ce.epic, deltaPct: dPct, deltaDone: dDone, progressPct: ce.progressPct });
    } else if (ce.status !== 'done') {
      epicsStalled.push({ epic: ce.epic, status: ce.status, progressPct: ce.progressPct });
    }
  }

  return {
    prevShiftId: prevShift.shiftId,
    prevLabel: prevShift.label,
    prevEndedAt: prevShift.endedAt,
    completedDelta: (Number(ck.completedSlicesCount) || 0) - (Number(pk.completedSlicesCount) || 0),
    blockedDelta: (Number(ck.blockedSlicesCount) || 0) - (Number(pk.blockedSlicesCount) || 0),
    incidentsDelta: (Number(ck.incidentsCount) || 0) - (Number(pk.incidentsCount) || 0),
    spendDeltaUsd: Math.round(((Number(ck.spendUsd) || 0) - (Number(pk.spendUsd) || 0)) * 100) / 100,
    epicsAdvanced,
    epicsStalled
  };
}
