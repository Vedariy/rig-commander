// Source evidence stays separate: a reachable bridge is not a running daemon or a verified resume.
export const STARTUP_STAGES = ['browser', 'bridge', 'daemon', 'discovery', 'registry', 'history', 'recovery'];
export const STARTUP_CACHE_KEY = 'rigcommander_live_metadata_v1';
export const STARTUP_CACHE_LIMIT = 48 * 1024;
const byteLength = value => new TextEncoder().encode(value).byteLength;
const states = new Set(['pending', 'running', 'ok', 'failed', 'unknown', 'not-applicable']);
const iso = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
export function createStartupState(now = Date.now()) {
  return { phase: 'checking', observedAt: null, snapshot: null, rigs: null, seats: null,
    tmuxSocket: '', tmuxSessions: '', readOnlyMode: false, discoveryMode: '',
    stages: Object.fromEntries(STARTUP_STAGES.map(id => [id, { status: id === 'browser' ? 'ok' : id === 'bridge' ? 'running' : 'pending', reason: id === 'browser' ? 'browserReady' : 'notObserved', checkedAt: id === 'browser' || id === 'bridge' ? new Date(now).toISOString() : null }])) };
}
export function setStartupStage(state, id, status, reason, now = Date.now()) {
  if (STARTUP_STAGES.includes(id) && states.has(status)) state.stages[id] = { status, reason, checkedAt: Number.isFinite(now) ? new Date(now).toISOString() : null };
  return state;
}
export function observeStartupTelemetry(state, data, now = Date.now()) {
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.availableRigs)) throw new Error('invalid_telemetry');
  state.phase = 'live'; state.observedAt = iso(data.timestamp) || new Date(now).toISOString();
  state.rigs = data.availableRigs.length; state.seats = data.nodes.length;
  state.tmuxSocket = typeof data.tmuxSocket === 'string' ? data.tmuxSocket.trim() : '';
  state.tmuxSessions = typeof data.tmuxSessions === 'string' ? data.tmuxSessions.trim() : '';
  state.readOnlyMode = Boolean(data.readOnlyMode);
  state.discoveryMode = typeof data.discoveryMode === 'string' ? data.discoveryMode : '';
  setStartupStage(state, 'bridge', 'ok', 'bridgeReply', now);
  const o = data.startupObservation;
  setStartupStage(state, 'registry', o?.registry?.status === 'ok' ? 'ok' : 'unknown', o?.registry?.status === 'ok' ? 'registryObserved' : 'notObserved', now);
  setStartupStage(state, 'discovery', o?.discovery?.status === 'ok' ? 'ok' : 'unknown', o?.discovery?.status === 'ok' ? 'discoveryObserved' : 'notObserved', now);
  return state;
}
export function observeStartupRecovery(state, data, now = Date.now()) {
  setStartupStage(state, 'bridge', 'ok', 'bridgeReply', now);
  const providers = Array.isArray(data?.providers) ? data.providers : [];
  const p = providers.find(p => p.id === 'openrig') || providers[0];
  const observation = p?.observation;
  const up = observation?.daemonUp;
  const probeAt = Date.parse(observation?.checkedAt) || now;
  setStartupStage(state, 'daemon', up === true ? 'ok' : up === false ? 'failed' : 'unknown', up === true ? 'daemonReply' : up === false ? 'daemonDown' : 'notObserved', probeAt);
  if (observation?.registryObserved === true) setStartupStage(state, 'registry', 'ok', 'registryObserved', now);
  const checkpoints = observation?.checkpoints;
  setStartupStage(state, 'history', checkpoints === 'ok' ? 'ok' : checkpoints === 'not-applicable' ? 'not-applicable' : 'unknown', checkpoints === 'ok' || checkpoints === 'not-applicable' ? 'metadataOnly' : 'historyUnknown', Date.parse(observation?.checkpointsCheckedAt) || (checkpoints === 'not-applicable' ? probeAt : NaN));
  const preview = Boolean(p?.report && p.capabilities?.planPreview === true);
  setStartupStage(state, 'recovery', preview ? 'ok' : 'unknown', preview ? 'previewAvailable' : 'historyUnknown', now);
  return state;
}
export function markStartupOffline(state, now = Date.now(), reason = 'bridgeDown') {
  state.phase = state.observedAt || state.snapshot ? 'stale' : reason === 'telemetryUnavailable' ? 'unavailable' : 'offline';
  setStartupStage(state, 'bridge', reason === 'telemetryUnavailable' ? 'ok' : 'failed', reason, now);
  // Do not turn an unobserved daemon or agent into a stopped/sleeping verdict.
  for (const id of STARTUP_STAGES.slice(2)) setStartupStage(state, id, 'unknown', 'notObserved', now);
  return state;
}
const id = value => typeof value === 'string' && /^[a-zA-Z0-9._@-]{1,160}$/.test(value) ? value : null;
const flag = value => typeof value === 'boolean' ? value : null;
const smallState = value => typeof value === 'string' && /^[a-z_ -]{1,40}$/i.test(value) ? value : null;
export function makeStartupSnapshot(data, origin, now = Date.now()) {
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.availableRigs) || !['openrig', 'universal', 'swarm', 'none'].includes(data.discoveryMode)) return null;
  // Per-tab, same-origin metadata only. Never store terminal text, cwd, recap, resume IDs, tokens or credentials.
  const snapshot = { version: 1, source: 'bridge-telemetry', origin, savedAt: new Date(now).toISOString(),
    observedAt: iso(data.timestamp) || new Date(now).toISOString(),
    rigs: data.availableRigs.slice(0, 64).map(r => ({ id: id(r.id || r.rigId || r.name), name: id(r.name || r.rigId || r.id), intentionallyStopped: flag(r.intentionallyStopped) })).filter(r => r.id),
    seats: data.nodes.slice(0, 256).map(n => ({ id: id(n.canonicalSessionName || n.id), rigId: id(n.rigId || n.rigName),
      process: smallState(n.sessionStatus), activity: smallState(n.activityState?.display), startup: smallState(n.startupStatus), continuity: smallState(n.continuityVerdict || n.continuityState), intentionallyStopped: flag(n.intentionallyStopped) })).filter(s => s.id) };
  return byteLength(JSON.stringify(snapshot)) <= STARTUP_CACHE_LIMIT ? snapshot : null;
}
export function readStartupSnapshot(raw, origin, now = Date.now()) {
  if (typeof raw !== 'string' || byteLength(raw) > STARTUP_CACHE_LIMIT) return null;
  try {
    const s = JSON.parse(raw), age = now - Date.parse(s.savedAt);
    if (s.version !== 1 || s.source !== 'bridge-telemetry' || s.origin !== origin || !Number.isFinite(age) || age < 0 || age > 24 * 3600_000 || !Array.isArray(s.rigs) || !Array.isArray(s.seats)) return null;
    // Re-allowlist even persisted content: no raw object is trusted or projected into the live graph.
    return makeStartupSnapshot({ timestamp: s.observedAt, discoveryMode: 'none', availableRigs: s.rigs,
      nodes: s.seats.map(n => ({ canonicalSessionName: n.id, rigId: n.rigId, sessionStatus: n.process, activityState: { display: n.activity }, startupStatus: n.startup, continuityState: n.continuity, intentionallyStopped: n.intentionallyStopped })) }, origin, Date.parse(s.savedAt));
  } catch { return null; }
}
