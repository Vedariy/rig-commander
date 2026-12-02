/**
 * Pure Inspector domain model (Variant A+: Pinned Seat Context + 3-Scale Lenses).
 * Zero DOM / window / Node coupling — directly importable in `node --test`.
 */
import { detectLiveHitlPrompt } from './prompt-parser.js';

export const INSPECTOR_LENSES = Object.freeze(['agent', 'queue', 'qa']);
export const INSPECTOR_QUEUE_SCOPES = Object.freeze(['seat', 'rig', 'fleet']);
export const INSPECTOR_QA_SCOPES = Object.freeze(['rig', 'fleet']);
export const HITL_STALE_THRESHOLD_MS = 30_000;
export const HITL_SHIFT_GUARD_MS = 3_000;
export const TELEMETRY_STALE_MS = 10 * 60 * 1000;

export function fnv1aHash(text) {
  const s = String(text ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function extractSeatRig(seatId) {
  const s = String(seatId || '').trim();
  const at = s.lastIndexOf('@');
  return at > 0 ? s.slice(at + 1) : '';
}

function sameSeat(a, b, resolveSeatIdByShort) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (typeof resolveSeatIdByShort === 'function') {
    const ra = resolveSeatIdByShort(a);
    if (ra && ra === b) return true;
    const rb = resolveSeatIdByShort(b);
    if (rb && rb === a) return true;
  }
  return false;
}

export function detectWatchdogStaleSample(screenText) {
  const s = String(screenText || '');
  if (!s) return false;
  return /last sample[\s\S]{0,80}(?:10 or more minutes old|stale)|последний замер контекста устарел|can't read [\w@.-]+'s context use/i.test(s);
}

/**
 * Separates seat-local findings from fleet-wide control-plane hygiene findings
 * so fleet storms never hijack the selected seat's primary diagnosis.
 */
export function splitSeatAndFleetFindings(allFindings, seatId) {
  if (!Array.isArray(allFindings) || !seatId) {
    return { seatFindings: [], fleetFindings: [] };
  }
  const seatFindings = [];
  const fleetFindings = [];
  for (const f of allFindings) {
    if (!f || f.severity === 'p3_info') continue;
    const target = f.actionPlan && f.actionPlan.seatTarget;
    const affected = Array.isArray(f.metrics && f.metrics.affectedSeats) ? f.metrics.affectedSeats : [];
    const matchesSeat = target === seatId || affected.includes(seatId);
    const isFleetHygiene =
      f.code === 'QUEUE_ZOMBIE_STORM' ||
      f.code === 'DAEMON_DEGRADED' ||
      f.code === 'BROKEN_ESCALATION_ROUTE' ||
      f.detectorId === 'control_plane.hygiene' ||
      (f.actionPlan && (f.actionPlan.kind === 'open_hygiene_crash_cart' || f.actionPlan.actionId === 'hygiene-plan-queue'));

    if (isFleetHygiene && target !== seatId) {
      fleetFindings.push(f);
    } else if (matchesSeat) {
      seatFindings.push(f);
    }
  }
  return { seatFindings, fleetFindings };
}

/**
 * Computes downstream impact (Blast Radius) and inbound/outbound obligations for a seat.
 */
export function computeBlastRadius(agent, queueItems = [], openQueue = [], resolveSeatIdByShort = null) {
  const seatId = agent && agent.id ? agent.id : '';
  if (!seatId) {
    return {
      inboundItems: [],
      outboundItems: [],
      inboundActiveCount: 0,
      outboundBlockedCount: 0,
      blockingSeats: []
    };
  }
  const items = Array.isArray(queueItems) && queueItems.length > 0
    ? queueItems
    : (Array.isArray(openQueue) ? openQueue : []);

  const inboundItems = [];
  const outboundItems = [];
  const blockingSet = new Set();

  for (const q of items) {
    if (!q) continue;
    const st = String(q.state || '').toLowerCase();
    if (st === 'done' || st === 'terminal' || st === 'canceled') continue;
    const fromId = q.fromId || q.sourceSession || q.from || '';
    const toId = q.toId || q.destinationSession || q.to || '';
    const isTo = sameSeat(toId, seatId, resolveSeatIdByShort);
    const isFrom = sameSeat(fromId, seatId, resolveSeatIdByShort);
    if (isTo) {
      inboundItems.push(q);
      if (fromId && !sameSeat(fromId, seatId, resolveSeatIdByShort)) {
        blockingSet.add(fromId);
      }
    }
    if (isFrom && !isTo) {
      outboundItems.push(q);
    }
  }

  const inboundActiveCount = inboundItems.filter(q => {
    const st = String(q.state || '').toLowerCase();
    return st.includes('in-progress') || st.includes('pending') || st.includes('blocked');
  }).length;

  const outboundBlockedCount = outboundItems.filter(q => {
    const st = String(q.state || '').toLowerCase();
    return st.includes('blocked') || st.includes('parked') || Boolean(q.blockedOn || q.blockedOnQitemId);
  }).length;

  return {
    inboundItems,
    outboundItems,
    inboundActiveCount,
    outboundBlockedCount,
    blockingSeats: [...blockingSet]
  };
}

/**
 * Classifies an agent into one of the 7 honest contract lifecycle states:
 * assigned | accepted | working | waiting_dep | waiting_human | stopped | blind
 */
export function classifyInspectorLifecycleState(agent, opts = {}) {
  const {
    telemetryOffline = false,
    blastRadius = null,
    activeObligation = null
  } = opts;
  if (!agent) return 'blind';
  if (telemetryOffline || agent.schemaDrift || agent.hasLivePane === false) {
    if (agent.state === 'urgent' && !telemetryOffline) return 'waiting_human';
    if (telemetryOffline || agent.schemaDrift) return 'blind';
  }
  if (agent.shellExited || agent.operationalState === 'disconnected' || agent.intentionallyStopped || agent.state === 'dead' || agent.state === 'offline') {
    return 'stopped';
  }
  if (agent.state === 'urgent' || (agent.needsInputCount && agent.needsInputCount > 0)) {
    return 'waiting_human';
  }
  if (agent.state === 'working') {
    return 'working';
  }
  const hasInboundBlocked = Boolean(
    (blastRadius && blastRadius.inboundItems && blastRadius.inboundItems.some(q => String(q.state || '').toLowerCase().includes('blocked'))) ||
    (blastRadius && blastRadius.outboundBlockedCount > 0) ||
    (agent.parkedData && agent.parkedData.parked)
  );
  if (hasInboundBlocked) {
    return 'waiting_dep';
  }
  const obState = String(activeObligation && activeObligation.state || '').toLowerCase();
  if (obState.includes('in-progress')) {
    return 'accepted';
  }
  if (obState.includes('pending') || (agent.assignedWorkCount && agent.assignedWorkCount > 0) || (blastRadius && blastRadius.inboundActiveCount > 0)) {
    return 'assigned';
  }
  if (agent.hasLivePane === false) {
    return 'blind';
  }
  return 'idle';
}

/**
 * Builds the 4-proof Truth Bar (Seat != Process != Session != Telemetry)
 * and optional 4-stage recovery breakdown when a seat exited or restarted.
 */
export function buildSeatTruthEvidence(agent, opts = {}) {
  const {
    lang = 'ru',
    screenText = '',
    telemetryOffline = false,
    tmuxStreamConnected = false,
    tmuxStreamSeat = '',
    nowMs = Date.now(),
    captureAgeSec = null,
    activeObligation = null
  } = opts;
  const en = lang === 'en';
  if (!agent) {
    const unknown = { status: 'unknown', detail: en ? 'No seat selected' : 'Кресло не выбрано' };
    return { seat: unknown, process: unknown, session: unknown, telemetry: unknown, staleSample: false, recovery: null };
  }

  const rig = extractSeatRig(agent.id) || (en ? 'local' : 'локально');
  const seatProof = {
    status: 'ok',
    detail: en ? `Registered in ${rig}` : `Зарегистрировано в ${rig}`
  };

  const isSwarm = Boolean(agent.capabilities && agent.capabilities.readOnlyBoard === true && agent.capabilities.canSendKeys === false);
  const processProof = agent.shellExited
    ? { status: 'fail', detail: en ? 'Agent exited to bare shell' : 'Агент вышел в голый shell' }
    : agent.operationalState === 'disconnected'
      ? { status: 'fail', detail: en ? 'Seat stopped / disconnected — no live process' : 'Кресло остановлено / отключено — нет живого процесса' }
      : isSwarm
        ? { status: 'ok', detail: en ? 'Read-only swarm board source' : 'Источник swarm board (только чтение)' }
        : agent.hasLivePane === false
          ? { status: 'warn', detail: en ? 'Archived JSONL — no live tmux pane' : 'Архив JSONL — нет живой tmux-панели' }
          : { status: 'ok', detail: en ? 'Live tmux pane attached' : 'Живая tmux-панель активна' };

  const harness = String(agent.detectedHarness || agent.harness || '').trim();
  const model = String(agent.model || '').trim();
  const sessionUnverified = Boolean(agent.schemaDrift || (agent.providerDrift && agent.providerDrift.status === 'unverified_version'));
  const freshRestartDetected = Boolean(
    !agent.shellExited &&
    typeof agent.ctxPct === 'number' &&
    agent.ctxPct > 0 &&
    agent.ctxPct <= 6 &&
    (agent.compactionsCount || 0) > 0 &&
    (agent.assignedWorkCount || 0) > 0 &&
    agent.state !== 'working'
  );
  const sessionProof = agent.shellExited
    ? { status: 'fail', detail: en ? 'No active agent session' : 'Активной сессии агента нет' }
    : freshRestartDetected
      ? { status: 'warn', detail: en ? `Fresh low-context session (${agent.ctxPct}%) — verify continuity` : `Новая сессия с низким контекстом (${agent.ctxPct}%) — проверьте непрерывность` }
      : sessionUnverified
        ? { status: 'warn', detail: en ? `Unverified source (${harness || 'agent'})` : `Непроверенный источник (${harness || 'агент'})` }
        : { status: 'ok', detail: [harness || 'agent', model].filter(Boolean).join(' · ') };

  const watchdogStale = detectWatchdogStaleSample(screenText);
  const lastActMs = agent.lastActivityAt ? Date.parse(agent.lastActivityAt) : NaN;
  const ageMs = Number.isFinite(lastActMs) ? Math.max(0, nowMs - lastActMs) : null;
  const streamLiveForSeat = Boolean(tmuxStreamConnected && tmuxStreamSeat === agent.id);

  let telemetryProof;
  let staleSample = false;
  if (telemetryOffline) {
    staleSample = true;
    telemetryProof = { status: 'fail', detail: en ? 'Telemetry stream disconnected' : 'Поток телеметрии потерян' };
  } else if (agent.schemaDrift) {
    staleSample = true;
    telemetryProof = { status: 'warn', detail: en ? 'Schema drift — context metrics unknown' : 'Расхождение схемы — метрики контекста неизвестны' };
  } else if (watchdogStale) {
    staleSample = true;
    telemetryProof = { status: 'warn', detail: en ? 'Context sample stale (>10m watchdog notice)' : 'Замер контекста устарел (>10м по watchdog)' };
  } else if (streamLiveForSeat) {
    telemetryProof = { status: 'ok', detail: en ? 'Live SSE tmux stream active' : 'Активный SSE-поток терминала' };
  } else if (typeof captureAgeSec === 'number' && captureAgeSec > 120) {
    staleSample = true;
    telemetryProof = { status: 'warn', detail: en ? `Last snapshot ${Math.round(captureAgeSec / 60)}m ago` : `Последний снимок ${Math.round(captureAgeSec / 60)}м назад` };
  } else if (ageMs !== null && ageMs > TELEMETRY_STALE_MS && agent.state === 'working') {
    staleSample = true;
    telemetryProof = { status: 'warn', detail: en ? `No update for ${Math.round(ageMs / 60000)}m` : `Нет обновлений ${Math.round(ageMs / 60000)}м` };
  } else {
    telemetryProof = { status: 'ok', detail: en ? 'Telemetry fresh' : 'Телеметрия свежая' };
  }

  let recovery = null;
  if (agent.shellExited || freshRestartDetected) {
    recovery = {
      processStarted: agent.shellExited ? 'fail' : 'done',
      agentReady: agent.shellExited ? 'pending' : 'done',
      sessionContinuity: agent.shellExited ? 'pending' : (freshRestartDetected ? 'warn_new' : 'done'),
      obligationsRebound: (!agent.shellExited && agent.state === 'working') ? 'done' : 'pending',
      pendingObligationId: activeObligation && activeObligation.id ? activeObligation.id : ''
    };
  }

  return {
    seat: seatProof,
    process: processProof,
    session: sessionProof,
    telemetry: telemetryProof,
    staleSample,
    recovery
  };
}

/**
 * Synthesizes a 3-row Executive Verdict answering:
 * "What is happening, does it affect the team, and should I intervene (including 'do not intervene')?"
 */
export function buildExecutiveVerdict(agent, opts = {}) {
  const {
    lang = 'ru',
    lifecycleState = 'waiting_dep',
    blastRadius = null,
    truth = null,
    seatFindings = [],
    fleetFindings = [],
    activeObligation = null
  } = opts;
  const en = lang === 'en';
  const br = blastRadius || { inboundActiveCount: 0, outboundBlockedCount: 0, blockingSeats: [] };
  const topFleet = fleetFindings[0] || null;
  const fleetHint = topFleet ? {
    id: topFleet.id || topFleet.code || 'fleet-hygiene',
    title: String(topFleet.title || topFleet.shortTitle || '').trim(),
    actionPlan: topFleet.actionPlan || null
  } : null;

  const ctxPct = typeof agent?.ctxPct === 'number' ? agent.ctxPct : null;
  const highCtx = ctxPct !== null && ctxPct >= 75 && !agent?.schemaDrift;

  if (lifecycleState === 'blind') {
    return {
      tone: 'urgent',
      doNotIntervene: false,
      now: en
        ? 'Observation unavailable — showing last known telemetry'
        : 'Наблюдение недоступно — показаны последние реальные данные',
      blockingSeats: br.blockingSeats,
      decision: en
        ? 'Refresh or restore telemetry before sending any mutating action.'
        : 'Сначала восстановите наблюдение — отправка команд заблокирована до свежего снимка.',
      fleetHint
    };
  }

  if (lifecycleState === 'waiting_human') {
    return {
      tone: 'urgent',
      doNotIntervene: false,
      now: agent?.needsInputReason
        ? (en ? `Paused on confirmation: ${agent.needsInputReason}` : `Остановлен на подтверждении: ${agent.needsInputReason}`)
        : (en ? 'Paused at an interactive terminal prompt (HITL)' : 'Остановлен на запросе подтверждения в терминале (HITL)'),
      blockingSeats: br.blockingSeats,
      decision: en
        ? 'Review the exact command and permission scope below, then pick an option.'
        : 'Проверьте точную команду и область разрешения ниже, затем выберите вариант.',
      fleetHint
    };
  }

  if (lifecycleState === 'stopped') {
    return {
      tone: 'warning',
      doNotIntervene: false,
      now: en ? 'Agent process exited to bare shell' : 'Процесс агента завершён (выход в shell)',
      blockingSeats: br.blockingSeats,
      decision: en
        ? 'Review the seat recovery plan before restarting so conversation continuity is checked.'
        : 'Откройте план восстановления кресла — проверьте RECAP и обязательства перед запуском.',
      fleetHint
    };
  }

  if (lifecycleState === 'working') {
    const taskSlice = activeObligation && activeObligation.slice ? ` (${activeObligation.slice})` : '';
    return {
      tone: highCtx ? 'warning' : 'calm',
      doNotIntervene: true,
      now: en
        ? `Actively working${taskSlice}`
        : `Активно работает${taskSlice}`,
      blockingSeats: br.blockingSeats,
      decision: highCtx
        ? (en
            ? `Do not interrupt now: active step in progress. Context is ${ctxPct}% — plan a RECAP at a natural boundary.`
            : `Не вмешиваться сейчас: идёт активный шаг. Контекст ${ctxPct}% — запланируйте RECAP на естественной границе.`)
        : (en
            ? 'Do not intervene: normal execution in progress.'
            : 'Не вмешиваться: штатная работа идёт без сбоев.'),
      fleetHint
    };
  }

  if (truth && truth.recovery && truth.recovery.sessionContinuity === 'warn_new') {
    return {
      tone: 'warning',
      doNotIntervene: false,
      now: en
        ? 'Fresh low-context session started instead of resuming prior thread'
        : 'Запущена новая сессия вместо продолжения прежнего диалога',
      blockingSeats: br.blockingSeats,
      decision: en
        ? 'Check RECAP and open obligations before letting the seat continue.'
        : 'Проверьте RECAP и открытые обязательства, чтобы не потерять контекст.',
      fleetHint
    };
  }

  if (lifecycleState === 'waiting_dep' && br.inboundItems && br.inboundItems.length > 0) {
    const nIn = br.inboundItems.length;
    const nBlock = br.blockingSeats.length;
    return {
      tone: nBlock > 0 || (truth && truth.staleSample) || seatFindings.length > 0 ? 'warning' : 'calm',
      doNotIntervene: false,
      now: en
        ? `${nIn} inbound obligation(s) parked / waiting on dependencies`
        : `${nIn} входящих обязательств запаркованы / ждут зависимостей`,
      blockingSeats: br.blockingSeats,
      decision: nBlock > 0
        ? (en
            ? `Open Obligations (${nIn}) to inspect blockers holding ${nBlock} waiting seat(s).`
            : `Откройте «Обязательства» (${nIn}), чтобы разобрать блокеры для ${nBlock} ожидающих агентов.`)
        : (en
            ? `Open Obligations (${nIn}) to review parked dependencies before nudging.`
            : `Откройте «Обязательства» (${nIn}), чтобы проверить причины парковки перед вмешательством.`),
      fleetHint
    };
  }

  if (br.outboundBlockedCount > 0 && br.inboundActiveCount === 0) {
    return {
      tone: (truth && truth.staleSample) || seatFindings.length > 0 ? 'warning' : 'calm',
      doNotIntervene: seatFindings.length === 0 && !(truth && truth.staleSample),
      now: en
        ? `Idle on inbound · ${br.outboundBlockedCount} outbound waiting on others`
        : `Свободен на вход · ${br.outboundBlockedCount} исх. ждут ответа от других`,
      blockingSeats: br.blockingSeats,
      decision: truth && truth.staleSample
        ? (en
            ? 'No urgent terminal intervention needed. Refresh stale telemetry or inspect blockers in Obligations.'
            : 'Вмешательство в сессию не требуется. Обновите устаревший замер или разберите блокеры во вкладке «Обязательства».')
        : (en
            ? 'No intervention on this seat needed — follow the blocker owner in Obligations.'
            : 'Вмешиваться в это кресло не нужно — проверьте владельца блокера во вкладке «Обязательства».'),
      fleetHint
    };
  }

  if (lifecycleState === 'assigned' || lifecycleState === 'accepted') {
    return {
      tone: seatFindings.length > 0 ? 'warning' : 'calm',
      doNotIntervene: seatFindings.length === 0,
      now: lifecycleState === 'accepted'
        ? (en ? 'Task accepted, waiting for terminal output' : 'Задача принята, ожидание активности в терминале')
        : (en ? `Assigned (${br.inboundActiveCount || agent?.assignedWorkCount || 1}) — not yet actively running` : `Назначена (${br.inboundActiveCount || agent?.assignedWorkCount || 1}) — агент ещё не взял в работу`),
      blockingSeats: br.blockingSeats,
      decision: seatFindings.length > 0
        ? (en ? 'Inspect the diagnosis below before nudging the queue.' : 'Проверьте диагностику ниже, прежде чем отправлять nudge.')
        : (en ? 'Wait or inspect Obligations to confirm dependency state.' : 'Не торопитесь вмешиваться — проверьте статус зависимости в «Обязательствах».'),
      fleetHint
    };
  }

  const hasUrgentOrHighFinding = seatFindings.some(f => f && (f.severity === 'p0_urgent' || f.severity === 'p1_high'));
  return {
    tone: (truth && truth.staleSample) || hasUrgentOrHighFinding ? 'warning' : 'calm',
    doNotIntervene: !hasUrgentOrHighFinding && !(truth && truth.staleSample),
    now: en ? 'Idle · no active inbound obligation' : 'Простаивает · нет активных входящих задач',
    blockingSeats: br.blockingSeats,
    decision: truth && truth.staleSample
      ? (en ? 'Telemetry sample is stale — refresh capture before deciding.' : 'Замер устарел — обновите снимок перед решением.')
      : (en ? 'No intervention required.' : 'Вмешательство не требуется.'),
    fleetHint
  };
}

/**
 * Evaluates HITL snapshot freshness & 3s shift-guard.
 */
export function evaluateHitlSnapshotGuard(screenText, captureMeta = null, opts = {}) {
  const {
    nowMs = Date.now(),
    isLive = false,
    telemetryOffline = false,
    staleThresholdMs = HITL_STALE_THRESHOLD_MS
  } = opts;
  const liveHitl = detectLiveHitlPrompt(screenText || '');
  const captureHash = fnv1aHash(screenText || '');
  const capturedAtMs = captureMeta && Number.isFinite(captureMeta.capturedAtMs) ? captureMeta.capturedAtMs : null;
  const ageMs = capturedAtMs !== null ? Math.max(0, nowMs - capturedAtMs) : 0;
  const ageSec = Math.floor(ageMs / 1000);
  const stale = Boolean(
    telemetryOffline ||
    (isLive && liveHitl.blocked && capturedAtMs !== null && ageMs > staleThresholdMs)
  );
  const shiftUntilMs = captureMeta && Number.isFinite(captureMeta.shiftGuardUntilMs) ? captureMeta.shiftGuardUntilMs : 0;
  const shiftGuardRemainingSec = shiftUntilMs > nowMs ? Math.ceil((shiftUntilMs - nowMs) / 1000) : 0;

  return {
    blocked: liveHitl.blocked,
    captureHash,
    ageSec,
    stale,
    shiftGuardRemainingSec
  };
}

/**
 * Filters and groups Active Queue Envelopes with explicit scope clarity (seat | rig | fleet).
 */
export function scopeQueueEnvelopes(queueItems = [], opts = {}) {
  const {
    agent = null,
    scope = 'seat',
    onlyBlocked = false,
    shortSeat = (id) => String(id || '').split('@')[0],
    resolveSeatIdByShort = null
  } = opts;
  const list = Array.isArray(queueItems) ? queueItems.filter(Boolean) : [];
  const seatId = agent && agent.id ? agent.id : '';
  const seatShort = agent ? (agent.shortName || shortSeat(seatId)) : '';
  const rig = extractSeatRig(seatId);

  const isSeatMatch = (raw) => {
    if (!raw || !seatId) return false;
    return sameSeat(raw, seatId, resolveSeatIdByShort) || (seatShort && shortSeat(raw) === seatShort && (!rig || !String(raw).includes('@') || extractSeatRig(raw) === rig));
  };
  const isSeatInvolved = (q) => isSeatMatch(q.fromId || q.from) || isSeatMatch(q.toId || q.to);
  const isRigInvolved = (q) => {
    if (!rig) return true;
    const sfx = '@' + rig;
    return String(q.fromId || q.from || '').endsWith(sfx) || String(q.toId || q.to || '').endsWith(sfx) || String(q.project || '') === rig;
  };
  const isBlockedItem = (q) => {
    const st = String(q.state || '').toLowerCase();
    return st.includes('blocked') || st.includes('parked') || Boolean(q.blockedOn || q.blockedOnQitemId);
  };

  const seatAll = list.filter(isSeatInvolved);
  const rigAll = list.filter(isRigInvolved);
  const counts = {
    seat: seatAll.length,
    rig: rigAll.length,
    fleet: list.length
  };

  const effectiveScope = INSPECTOR_QUEUE_SCOPES.includes(scope) ? scope : 'seat';
  let filtered = effectiveScope === 'seat' ? seatAll : effectiveScope === 'rig' ? rigAll : list;
  if (onlyBlocked) filtered = filtered.filter(isBlockedItem);

  const groups = [];
  if (effectiveScope === 'seat') {
    const inbound = [];
    const outbound = [];
    for (const q of filtered) {
      if (isSeatMatch(q.toId || q.to)) inbound.push(q);
      else outbound.push(q);
    }
    if (inbound.length) groups.push({ id: 'inbound', items: inbound });
    if (outbound.length) groups.push({ id: 'outbound', items: outbound });
  } else {
    const related = [];
    const other = [];
    for (const q of filtered) {
      if (isSeatInvolved(q)) related.push(q);
      else other.push(q);
    }
    if (related.length) groups.push({ id: 'related', items: related });
    if (other.length) groups.push({ id: 'other', items: other });
  }

  return {
    scope: effectiveScope,
    onlyBlocked: Boolean(onlyBlocked),
    counts,
    totalMatching: filtered.length,
    groups,
    isSeatInvolved
  };
}

/**
 * Classifies Coders QA Rework cards with explicit scope, sample-size confidence,
 * and drill-down linkage to related envelopes/slices.
 */
export function classifyQaScorecards(agents = [], opts = {}) {
  const {
    selectedAgent = null,
    scope = 'rig',
    queueItems = [],
    ganttRows = []
  } = opts;
  const allCoders = (Array.isArray(agents) ? agents : []).filter(a => a && Array.isArray(a.reworkHistory) && a.reworkHistory.length > 0);
  const selectedRig = selectedAgent ? extractSeatRig(selectedAgent.id) : '';
  const rigCoders = selectedRig ? allCoders.filter(c => extractSeatRig(c.id) === selectedRig) : allCoders;

  const effectiveScope = (scope === 'rig' && rigCoders.length > 0) ? 'rig' : 'fleet';
  const visible = effectiveScope === 'rig' ? rigCoders : allCoders;
  const selectedIsCoder = Boolean(selectedAgent && allCoders.some(c => c.id === selectedAgent.id));

  // Build quick lookup of recent envelopes/slices per coder for bounce drill-down
  const envelopesBySeat = new Map();
  for (const q of (Array.isArray(queueItems) ? queueItems : [])) {
    if (!q || !q.id) continue;
    for (const key of [q.fromId || q.from, q.toId || q.to]) {
      if (!key) continue;
      if (!envelopesBySeat.has(key)) envelopesBySeat.set(key, []);
      envelopesBySeat.get(key).push({ id: q.id, slice: String(q.slice || '').replace(/^slice:/, '') });
    }
  }
  for (const g of (Array.isArray(ganttRows) ? ganttRows : [])) {
    if (!g || !g.id) continue;
    for (const key of [g.from, g.to]) {
      if (!key) continue;
      if (!envelopesBySeat.has(key)) envelopesBySeat.set(key, []);
      envelopesBySeat.get(key).push({ id: g.id, slice: String(g.slice || '').replace(/^slice:/, '') });
    }
  }

  const cards = visible.map(c => {
    const history = Array.isArray(c.reworkHistory) ? c.reworkHistory : [];
    const n = history.length;
    const firstPassCount = history.filter(r => r <= 1).length;
    const confidenceTier = n <= 1 ? 'insufficient' : n < 5 ? 'low' : 'normal';
    const firstPassPct = n <= 1 ? null : Math.round((firstPassCount / n) * 100);
    const avgRounds = typeof c.reworkAvg === 'number'
      ? Number(c.reworkAvg.toFixed(1))
      : Number((history.reduce((s, r) => s + Number(r || 1), 0) / Math.max(1, n)).toFixed(1));
    const linked = envelopesBySeat.get(c.id) || [];

    const rounds = history.map((r, idx) => {
      const ref = linked[idx] || linked[0] || null;
      return {
        rounds: Number(r || 1),
        envelopeId: ref ? ref.id : '',
        slice: ref ? ref.slice : ''
      };
    });

    return {
      agent: c,
      sampleSize: n,
      confidenceTier,
      firstPassCount,
      firstPassPct,
      avgRounds,
      callsTotal: (c.callsIn || 0) + (c.callsOut || 0),
      rounds
    };
  });

  return {
    scope: effectiveScope,
    rig: selectedRig,
    rigCount: rigCoders.length,
    fleetCount: allCoders.length,
    selectedIsCoder,
    cards
  };
}

/**
 * Builds deterministic Catch-Up ("While You Were Away") bullets without any LLM calls.
 */
export function buildInspectorCatchUpEvents(agent, opts = {}) {
  const {
    lang = 'ru',
    ganttRows = [],
    actionRecords = [],
    blastRadius = null,
    formatClock = (ts) => (ts ? new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : ''),
    shortSeat = (id) => String(id || '').split('@')[0]
  } = opts;
  if (!agent) return [];
  const en = lang === 'en';
  const events = [];

  for (const r of (Array.isArray(actionRecords) ? actionRecords.slice(0, 2) : [])) {
    events.push({
      ts: r.executedAt ? Date.parse(r.executedAt) || 0 : 0,
      time: formatClock(r.executedAt),
      text: en
        ? `Operator action ${r.actionId}: ${r.postconditionDetail || r.postconditionStatus}`
        : `Действие оператора ${r.actionId}: ${r.postconditionDetail || r.postconditionStatus}`
    });
  }

  const seatGantt = (Array.isArray(ganttRows) ? ganttRows : [])
    .filter(g => g && (g.from === agent.id || g.to === agent.id))
    .sort((a, b) => (Date.parse(b.endAt || b.claimedAt || b.createdAt || 0) || 0) - (Date.parse(a.endAt || a.claimedAt || a.createdAt || 0) || 0))
    .slice(0, 3);

  for (const g of seatGantt) {
    const rawTs = g.endAt || g.claimedAt || g.createdAt;
    const dir = g.to === agent.id
      ? (en ? `from ${shortSeat(g.from)}` : `от ${shortSeat(g.from)}`)
      : (en ? `to ${shortSeat(g.to)}` : `для ${shortSeat(g.to)}`);
    const sum = String(g.summary || g.slice || '').trim().slice(0, 95);
    events.push({
      ts: rawTs ? Date.parse(rawTs) || 0 : 0,
      time: formatClock(rawTs),
      text: `${dir} [${g.state || 'open'}]${sum ? ` — ${sum}` : ''}`
    });
  }

  if (blastRadius && blastRadius.outboundBlockedCount > 0 && events.length < 4) {
    events.push({
      ts: 1,
      time: formatClock(agent.lastActivityAt),
      text: en
        ? `${blastRadius.outboundBlockedCount} outbound obligation(s) parked awaiting external resolution`
        : `${blastRadius.outboundBlockedCount} исх. обязательств(а) ждут внешнего решения`
    });
  }

  if (events.length === 0 && agent.lastActivityAt) {
    events.push({
      ts: Date.parse(agent.lastActivityAt) || 0,
      time: formatClock(agent.lastActivityAt),
      text: en
        ? `Last recorded seat activity (${agent.state || 'idle'})`
        : `Последняя зафиксированная активность кресла (${agent.state || 'idle'})`
    });
  }

  return events.sort((a, b) => b.ts - a.ts).slice(0, 4);
}

/**
 * Sorts Git files with conflicted files strictly first, then source/app files ahead of boilerplate dotfiles.
 */
export function sortGitWorktreeFiles(git) {
  if (!git || !Array.isArray(git.files)) return [];
  const conflictSet = new Set(git.conflictFiles || []);
  const paths = git.files.map(f => (typeof f === 'string' ? f : f && f.path)).filter(Boolean);
  const isBoilerplate = (p) => /^\.(?:prettier|eslint|git|editor|npm)|^(?:README|LICENSE|CHANGELOG|CLAUDE|AGENTS)\.md$/i.test(String(p || '').split('/').pop() || '');
  return [...paths].sort((a, b) => {
    const ca = conflictSet.has(a) ? 1 : 0;
    const cb = conflictSet.has(b) ? 1 : 0;
    if (cb !== ca) return cb - ca;
    const ba = isBoilerplate(a) ? 1 : 0;
    const bb = isBoilerplate(b) ? 1 : 0;
    if (ba !== bb) return ba - bb;
    return 0;
  });
}
