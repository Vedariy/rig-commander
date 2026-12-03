/** Pure, advisory resilience models. These functions never execute recovery. */
export const OUTAGE_TIERS = Object.freeze({ HEALTHY: 'healthy', SEAT_EXITED: 'seat_exited', RIG_DOWN: 'rig_down', DAEMON_DOWN: 'daemon_down' });
export const STATE_BUNDLE_SCHEMA_VERSION = 1;
export const SAFE_RIG_NAME_RE = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const SAFE_SEAT_ID_RE = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_.@-]{0,127}$/;
export const SAFE_ATTEMPT_ID_RE = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export const SAFE_PROVIDER_ID_RE = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const SAFE_SERVICE_UNIT_RE = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_.@-]{1,127}$/;
export const LOCAL_SERVICE_MANAGERS = Object.freeze(['launchd', 'systemd-user']);
export const MAX_LOCAL_SERVICES = 32;
export const VAULT_HOST_ONLINE_MS = 15 * 60_000;
export const VAULT_HOST_RECENT_MS = 24 * 3600_000;
const list = value => Array.isArray(value) ? value : [];
const text = value => typeof value === 'string' ? value : '';
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const rigId = value => typeof value === 'string' ? value : text(value?.rigName || value?.rigId || value?.name || value?.id);
const seatId = value => typeof value === 'string' ? value : text(value?.canonicalSessionName || value?.seatId || value?.id);
const SQLITE_UTC_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
const normalizeTimestamp = value => typeof value === 'string' && SQLITE_UTC_RE.test(value.trim()) ? value.trim().replace(' ', 'T') + 'Z' : value;
const dateMs = value => typeof value === 'string' ? Date.parse(normalizeTimestamp(value)) : NaN;

/** Boolean validator; fleet uses no target (null/undefined/empty/'all'). */
export function validateResilienceTarget({ providerId, scope, target } = {}) {
  if (typeof providerId !== 'string' || !SAFE_PROVIDER_ID_RE.test(providerId)) return false;
  if (scope === 'fleet') return target == null || target === '' || target === 'all';
  return typeof target === 'string' && (scope === 'rig' ? SAFE_RIG_NAME_RE : scope === 'seat' ? SAFE_SEAT_ID_RE : /$a/).test(target);
}

export function parseSnapshotTable(stdout) {
  if (typeof stdout !== 'string' || stdout.length > 1024 * 1024) return [];
  let rows;
  try { rows = JSON.parse(stdout); } catch { /* Native CLI is a padded table. */ }
  if (!Array.isArray(rows)) rows = stdout.split(/\r?\n/).map(line => {
    const cells = line.trim().split(/\s{2,}/);
    return cells.length === 4 ? { id: cells[0], kind: cells[1], status: cells[2], createdAt: cells[3] } : null;
  });
  return rows.filter(row => row && SAFE_ATTEMPT_ID_RE.test(text(row.id)) &&
    /^[a-z][a-z0-9-]{0,63}$/i.test(text(row.kind)) && /^[a-z][a-z0-9_-]{0,31}$/i.test(text(row.status)) &&
    Number.isFinite(dateMs(row.createdAt)))
    .map(({ id, kind, status, createdAt }) => ({ id, kind, status, createdAt: new Date(dateMs(createdAt)).toISOString(), restoreUsable: status === 'complete' }))
    .sort((a, b) => dateMs(b.createdAt) - dateMs(a.createdAt) || cmp(a.id, b.id));
}

export function detectSleepWakeJump(prevWallMs, nowWallMs, thresholdMs = 90_000) {
  const valid = Number.isFinite(prevWallMs) && Number.isFinite(nowWallMs) && prevWallMs >= 0 && nowWallMs >= prevWallMs;
  const deltaMs = valid ? nowWallMs - prevWallMs : 0;
  return { jumped: valid && deltaMs > (Number.isFinite(thresholdMs) && thresholdMs >= 0 ? thresholdMs : 90_000), deltaMs };
}

export function classifyFleetResilience({ daemonUp, crashCart, liveRigs = [], liveNodes = [], manifestRigs = [], snapshotsByRig = {}, nowMs = Date.now() } = {}) {
  const known = new Map();
  for (const rig of [...list(manifestRigs), ...list(liveRigs)]) {
    const id = rigId(rig);
    if (SAFE_RIG_NAME_RE.test(id)) known.set(id, { ...known.get(id), ...(typeof rig === 'object' ? rig : {}), rigId: id,
      intentionallyStopped: known.get(id)?.intentionallyStopped === true || rig?.intentionallyStopped === true });
  }
  const downStates = new Set(['down', 'stopped', 'exited', 'dead', 'failed', 'offline']);
  const live = new Set(list(liveRigs).filter(r => r?.running !== false && r?.isRunning !== false && !downStates.has(r?.status || r?.state)).map(rigId));
  const daemonDown = daemonUp === false || (daemonUp !== true && ['down', 'daemon_down'].includes(crashCart?.state));
  const rigReports = [...known.values()].sort((a, b) => cmp(a.rigId, b.rigId)).map(rig => {
    const online = !daemonDown && live.has(rig.rigId);
    const intentionallyStopped = rig.intentionallyStopped === true;
    const nodes = list(liveNodes).filter(n => (rigId({ rigId: n.rigName || n.rigId }) || seatId(n).split('@')[1]) === rig.rigId);
    const present = new Set(nodes.map(seatId));
    const absentSeats = online ? list(rig.seats).filter(s => s?.intentionallyStopped !== true && !present.has(seatId(s))).map(seatId) : [];
    const exitedSeats = [...new Set([...absentSeats, ...nodes.filter(n => n.intentionallyStopped !== true &&
      (n.shellExited === true || downStates.has(n.state || n.status))).map(seatId)])].filter(id => SAFE_SEAT_ID_RE.test(id)).sort(cmp);
    const usable = list(snapshotsByRig[rig.rigId]).filter(s => s && s.restoreUsable !== false && s.status === 'complete' && Number.isFinite(dateMs(s.createdAt)))
      .sort((a, b) => dateMs(b.createdAt) - dateMs(a.createdAt) || cmp(text(a.id), text(b.id)))[0];
    const ageMs = usable && Number.isFinite(nowMs) ? Math.max(0, nowMs - dateMs(usable.createdAt)) : null;
    const snapshot = { id: usable?.id || null, createdAt: usable?.createdAt || null, ageMs,
      freshness: ageMs == null ? 'missing' : ageMs <= 15 * 60_000 ? 'fresh' : ageMs <= 2 * 3600_000 ? 'aging' : 'stale' };
    return { rigId: rig.rigId, online, intentionallyStopped, recoverable: !online && !intentionallyStopped,
      tier: intentionallyStopped ? OUTAGE_TIERS.HEALTHY : daemonDown ? OUTAGE_TIERS.DAEMON_DOWN : !online ? OUTAGE_TIERS.RIG_DOWN : exitedSeats.length ? OUTAGE_TIERS.SEAT_EXITED : OUTAGE_TIERS.HEALTHY,
      exitedSeats: intentionallyStopped ? [] : exitedSeats, snapshot };
  });
  const offlineRigs = rigReports.filter(r => r.recoverable).map(r => r.rigId);
  const exitedSeats = rigReports.flatMap(r => r.exitedSeats);
  return { tier: daemonDown ? OUTAGE_TIERS.DAEMON_DOWN : offlineRigs.length ? OUTAGE_TIERS.RIG_DOWN : exitedSeats.length ? OUTAGE_TIERS.SEAT_EXITED : OUTAGE_TIERS.HEALTHY,
    rigReports, offlineRigs, summary: { totalRigs: rigReports.length, onlineRigs: rigReports.filter(r => r.online).length,
      offlineRigs: offlineRigs.length, intentionallyStoppedRigs: rigReports.filter(r => r.intentionallyStopped).length, exitedSeats: exitedSeats.length } };
}

/** Structural v1 check only. Local store additionally verifies the payload SHA-256. */
export function isStateBundleEnvelope(value) {
  return value?.schemaVersion === STATE_BUNDLE_SCHEMA_VERSION && value.bundleType === 'fleet-manifest' &&
    SAFE_RIG_NAME_RE.test(text(value.hostId)) && Number.isSafeInteger(value.lamportClock) && value.lamportClock >= 0 &&
    Number.isFinite(dateMs(value.updatedAt)) && /^[a-f0-9]{64}$/.test(text(value.contentSha256)) &&
    value.encryption?.mode === 'none' && value.payload && typeof value.payload === 'object' && !Array.isArray(value.payload);
}

export function mergeHostManifestEnvelopes(envelopes = []) {
  const hosts = new Map();
  for (const envelope of list(envelopes).filter(isStateBundleEnvelope)) {
    const prior = hosts.get(envelope.hostId);
    // Payload hash breaks equal-clock/time ties deterministically, independent of arrival order.
    if (!prior || envelope.lamportClock > prior.lamportClock || (envelope.lamportClock === prior.lamportClock &&
      (dateMs(envelope.updatedAt) > dateMs(prior.updatedAt) || (dateMs(envelope.updatedAt) === dateMs(prior.updatedAt) &&
        (cmp(envelope.contentSha256, prior.contentSha256) || cmp(JSON.stringify(envelope), JSON.stringify(prior))) > 0)))) hosts.set(envelope.hostId, envelope);
  }
  const partitions = [...hosts.values()].sort((a, b) => cmp(a.hostId, b.hostId));
  const rigs = partitions.flatMap(e => list(e.payload.rigs).map(r => ({ ...r, provenance: { hostId: e.hostId, hostLabel: e.hostLabel || '', lamportClock: e.lamportClock, updatedAt: e.updatedAt } })));
  return { hosts: partitions, rigs };
}

/**
 * Pure multi-host vault inventory summarizer (ADR-0018 Port 2).
 * Accepts either merged StateBundleEnvelope[] (`hostManifests`) or pre-summarized `vault.hosts[]`.
 * Strips raw paths/secrets and classifies host sync freshness deterministically.
 */
export function summarizeVaultHosts({ vault = null, hostManifests = null, localHostId = '', nowMs = Date.now() } = {}) {
  const v = vault && typeof vault === 'object' ? vault : {};
  const myHostId = text(localHostId || v.hostId).slice(0, 64);
  const rawList = Array.isArray(hostManifests)
    ? hostManifests
    : (Array.isArray(v.hosts) ? v.hosts : []);

  const byHost = new Map();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const hId = text(item.hostId).slice(0, 64);
    if (!hId || !SAFE_RIG_NAME_RE.test(hId)) continue;
    const rawRigs = Array.isArray(item.payload?.rigs)
      ? item.payload.rigs
      : (Array.isArray(item.rigs) ? item.rigs : []);
    const rigs = rawRigs.slice(0, 64).map(r => {
      const rId = rigId(r).slice(0, 64);
      if (!rId || !SAFE_RIG_NAME_RE.test(rId)) return null;
      const seatCount = Array.isArray(r?.seats)
        ? r.seats.length
        : (Number.isFinite(Number(r?.seatCount)) ? Math.max(0, Math.round(Number(r.seatCount))) : 0);
      return {
        rigId: rId,
        rigName: text(r?.rigName || rId).slice(0, 64),
        seatCount,
        intentionallyStopped: r?.intentionallyStopped === true,
        lastSeenAt: Number.isFinite(dateMs(r?.lastSeenAt)) ? new Date(dateMs(r.lastSeenAt)).toISOString() : null
      };
    }).filter(Boolean).sort((a, b) => cmp(a.rigId, b.rigId));

    const updatedMs = dateMs(item.updatedAt);
    const updatedAt = Number.isFinite(updatedMs) ? new Date(updatedMs).toISOString() : null;
    const ageMs = updatedAt && Number.isFinite(nowMs) ? Math.max(0, nowMs - updatedMs) : null;
    const status = ageMs == null
      ? 'unknown'
      : ageMs <= VAULT_HOST_ONLINE_MS
        ? 'online'
        : ageMs <= VAULT_HOST_RECENT_MS
          ? 'recent'
          : 'stale';
    const lamportClock = Number.isSafeInteger(item.lamportClock) && item.lamportClock >= 0 ? item.lamportClock : 0;
    const seatCount = rigs.reduce((sum, r) => sum + r.seatCount, 0);
    const stoppedRigCount = rigs.filter(r => r.intentionallyStopped).length;

    const prior = byHost.get(hId);
    if (!prior || lamportClock > prior.lamportClock || (lamportClock === prior.lamportClock && (updatedMs || 0) >= (dateMs(prior.updatedAt) || 0))) {
      byHost.set(hId, {
        hostId: hId,
        hostLabel: text(item.hostLabel || hId).slice(0, 64),
        isLocal: Boolean(myHostId && hId === myHostId),
        lamportClock,
        updatedAt,
        ageMs,
        status,
        rigCount: rigs.length,
        seatCount,
        stoppedRigCount,
        rigs
      });
    }
  }

  const hosts = [...byHost.values()].sort((a, b) => {
    if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
    const aMs = dateMs(a.updatedAt) || 0;
    const bMs = dateMs(b.updatedAt) || 0;
    if (aMs !== bMs) return bMs - aMs;
    return cmp(a.hostId, b.hostId);
  });

  const encrypted = v.encrypted === true;
  const adapterId = text(v.adapterId || (encrypted ? 'sync-folder-e2ee' : 'local-fs')).slice(0, 64);
  const cipher = encrypted ? (text(v.cipher) || 'aes-256-gcm') : null;
  const hostCount = hosts.length;
  const remoteHostCount = hosts.filter(h => !h.isLocal).length;
  const totalRigs = hosts.reduce((sum, h) => sum + h.rigCount, 0);
  const totalSeats = hosts.reduce((sum, h) => sum + h.seatCount, 0);
  const skippedPartitionsCount = Number.isFinite(Number(v.skippedPartitionsCount))
    ? Math.max(0, Math.round(Number(v.skippedPartitionsCount)))
    : 0;

  return {
    adapterId,
    encrypted,
    cipher,
    healthy: v.healthy !== false,
    hostId: myHostId || (hosts.find(h => h.isLocal)?.hostId || ''),
    hostLabel: text(v.hostLabel || hosts.find(h => h.isLocal)?.hostLabel || '').slice(0, 64),
    lastUpdatedAt: Number.isFinite(dateMs(v.lastUpdatedAt))
      ? new Date(dateMs(v.lastUpdatedAt)).toISOString()
      : (hosts[0]?.updatedAt || null),
    lamportClock: Number.isSafeInteger(v.lamportClock) && v.lamportClock >= 0
      ? v.lamportClock
      : (hosts.find(h => h.isLocal)?.lamportClock || 0),
    warning: text(v.warning).slice(0, 64) || null,
    skippedPartitionsCount,
    hostCount,
    remoteHostCount,
    totalRigs,
    totalSeats,
    hosts
  };
}

export function buildDemoVaultSummary(nowMs = Date.now()) {
  const localTs = new Date(nowMs - 2 * 60_000).toISOString();
  const peerTs = new Date(nowMs - 9 * 60_000).toISOString();
  return summarizeVaultHosts({
    nowMs,
    localHostId: 'h-workstation-mac',
    vault: {
      adapterId: 'sync-folder-e2ee',
      encrypted: true,
      cipher: 'aes-256-gcm',
      healthy: true,
      hostId: 'h-workstation-mac',
      hostLabel: 'workstation-mac',
      lastUpdatedAt: localTs,
      lamportClock: 18,
      warning: null,
      skippedPartitionsCount: 0,
      hosts: [
        {
          hostId: 'h-workstation-mac',
          hostLabel: 'workstation-mac',
          lamportClock: 18,
          updatedAt: localTs,
          rigs: [
            { rigId: 'core-platform', rigName: 'core-platform', seatCount: 6, intentionallyStopped: false, lastSeenAt: localTs },
            { rigId: 'api-edge', rigName: 'api-edge', seatCount: 3, intentionallyStopped: false, lastSeenAt: localTs }
          ]
        },
        {
          hostId: 'h-studio-linux',
          hostLabel: 'studio-linux',
          lamportClock: 11,
          updatedAt: peerTs,
          rigs: [
            { rigId: 'ml-eval-rig', rigName: 'ml-eval-rig', seatCount: 4, intentionallyStopped: false, lastSeenAt: peerTs },
            { rigId: 'nightly-bench', rigName: 'nightly-bench', seatCount: 2, intentionallyStopped: true, lastSeenAt: peerTs }
          ]
        }
      ]
    }
  });
}

export function isLoopbackHealthUrl(rawUrl) {
  const s = text(rawUrl).trim();
  if (!s || s.length > 256) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

/**
 * Pure opt-in local service registry sanitizer (ADR-0018 Port 1).
 * Strictly enforces allowlisted managers (`launchd` | `systemd-user`), safe unit names,
 * and loopback-only healthcheck URLs (blocks SSRF and shell/flag injection).
 */
export function sanitizeLocalServicesConfig(raw, { platform = 'darwin' } = {}) {
  const defaultMgr = platform === 'darwin' ? 'launchd' : 'systemd-user';
  const rawList = Array.isArray(raw) ? raw : (Array.isArray(raw?.services) ? raw.services : []);
  const seen = new Set();
  const services = [];
  let rejectedCount = 0;

  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejectedCount += 1;
      continue;
    }
    const id = text(item.id).trim();
    const unit = text(item.unit).trim();
    const mgrRaw = text(item.manager).trim() || defaultMgr;
    if (!SAFE_RIG_NAME_RE.test(id) || !SAFE_SERVICE_UNIT_RE.test(unit) || !LOCAL_SERVICE_MANAGERS.includes(mgrRaw)) {
      rejectedCount += 1;
      continue;
    }
    if (seen.has(id)) {
      rejectedCount += 1;
      continue;
    }
    const healthUrlRaw = text(item.healthUrl).trim();
    let healthUrl = null;
    if (healthUrlRaw) {
      if (!isLoopbackHealthUrl(healthUrlRaw)) {
        rejectedCount += 1;
        continue;
      }
      healthUrl = healthUrlRaw;
    }
    if (services.length >= MAX_LOCAL_SERVICES) {
      rejectedCount += 1;
      continue;
    }
    seen.add(id);
    const label = text(item.label).trim().slice(0, 80) || id;
    services.push({
      id,
      label,
      manager: mgrRaw,
      unit,
      healthUrl,
      intentionallyStopped: item.intentionallyStopped === true
    });
  }

  return { services, rejectedCount };
}

export function buildResurrectPlanPreview({ providerId = 'openrig', scope = 'fleet', target = null, report = {}, capabilities = {}, commandPreview = '', warnings = [] } = {}) {
  if (!validateResilienceTarget({ providerId, scope, target })) throw new TypeError('Invalid resilience target');
  const required = scope === 'fleet' ? 'fleetRecover' : 'unitRecover';
  const skippedRigs = list(report.rigReports).filter(r => r.intentionallyStopped).map(r => r.rigId);
  const targetRigs = scope === 'fleet' ? list(report.offlineRigs).filter(id => !skippedRigs.includes(id)) : scope === 'rig' ? [target] : [];
  return { providerId, scope, target, commandPreview: text(commandPreview).slice(0, 2048), targetRigs, targetSeats: scope === 'seat' ? [target] : [],
    skippedRigs, warnings: list(warnings).filter(w => typeof w === 'string').slice(0, 32).map(w => w.slice(0, 512)),
    supported: capabilities.planPreview === true && capabilities[required] === true, requiresConfirmation: true };
}

export function normalizeRestoreReceipt(raw) {
  const statuses = ['restored', 'partial', 'failed', 'unknown'];
  const nativeStatus = value => value === 'fully_restored' ? 'restored' : value === 'partially_restored' ? 'partial' : value === 'failed' ? 'failed' : 'unknown';
  const normalize = item => ({ target: text(item?.target || item?.rigId || item?.seatId).slice(0, 128), status: statuses.includes(item?.status) ? item.status : 'unknown' });
  const rigs = list(raw?.rigs).slice(0, 64).map(normalize);
  const seats = Array.isArray(raw?.seats) ? raw.seats.slice(0, 4096).map(normalize) : list(raw?.currentNodes).slice(0, 4096).map(node => ({
    target: text(node?.logicalId || node?.nodeId).slice(0, 128),
    status: list(node?.guidanceGaps).length ? 'partial' : ['resumed', 'rebuilt', 'operator_recovered'].includes(node?.status) ? 'restored' :
      node?.status === 'failed' ? 'failed' : ['fresh', 'fresh-primed'].includes(node?.status) ? node.noConversation === true ? 'restored' : 'partial' : 'unknown'
  }));
  let status = statuses.includes(raw?.status) ? raw.status : nativeStatus(raw?.currentIntendedSetVerdict || raw?.rigResult);
  const children = [...rigs, ...seats];
  if (status === 'restored' && children.some(c => c.status !== 'restored')) status = 'partial';
  const attemptId = Number.isSafeInteger(raw?.attemptId) && raw.attemptId >= 0 ? String(raw.attemptId) : text(raw?.attemptId);
  const detail = text(raw?.detail).slice(0, 260);
  const out = { attemptId: SAFE_ATTEMPT_ID_RE.test(attemptId) ? attemptId : null, status, rigs, seats };
  if (detail) out.detail = detail;
  return out;
}

export function buildDemoResilienceScenario(step = 'blackout') {
  const selected = ['blackout', 'preview', 'recovered'].includes(step) ? step : 'blackout';
  const capabilities = { daemonProbe: true, checkpoints: true, fleetRecover: true, unitRecover: true, planPreview: true, receiptPolling: true };
  const report = classifyFleetResilience({ daemonUp: selected === 'recovered', manifestRigs: [{ rigId: 'demo-fleet' }],
    liveRigs: selected === 'recovered' ? ['demo-fleet'] : [], nowMs: 1_800_000_000_000,
    snapshotsByRig: { 'demo-fleet': [{ id: 'demo-checkpoint', status: 'complete', createdAt: new Date(1_800_000_000_000 - 240_000).toISOString() }] } });
  return { step: selected, providers: [{ id: 'openrig', capabilities }],
    vault: summarizeVaultHosts({
      nowMs: 1_800_000_000_000,
      localHostId: 'demo-host',
      vault: {
        adapterId: 'local-fs',
        encrypted: false,
        healthy: true,
        hostId: 'demo-host',
        hostLabel: 'demo-workstation',
        lastUpdatedAt: new Date(1_800_000_000_000 - 240_000).toISOString(),
        lamportClock: 1,
        hosts: [{
          hostId: 'demo-host',
          hostLabel: 'demo-workstation',
          lamportClock: 1,
          updatedAt: new Date(1_800_000_000_000 - 240_000).toISOString(),
          rigs: [{ rigId: 'demo-fleet', rigName: 'demo-fleet', seatCount: 4, intentionallyStopped: false, lastSeenAt: new Date(1_800_000_000_000 - 240_000).toISOString() }]
        }]
      }
    }),
    report,
    activeRecoveries: [], history: [], plan: selected === 'blackout' ? null : buildResurrectPlanPreview({ report, capabilities, commandPreview: 'rig start --last --json' }),
    receipt: selected === 'recovered' ? normalizeRestoreReceipt({ attemptId: 'demo-attempt', status: 'restored', rigs: [{ target: 'demo-fleet', status: 'restored' }] }) : null };
}
