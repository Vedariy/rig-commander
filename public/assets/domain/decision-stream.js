import { rigInScope, seatInRigScope } from './rig-scope.js';

export const DECISION_STREAM_FILTERS = Object.freeze(['all', 'operator', 'auto', 'qa', 'ai']);

export function filterDecisionStreamBySource(entries = [], sourceFilter = 'all') {
  const list = Array.isArray(entries) ? entries : [];
  const norm = DECISION_STREAM_FILTERS.includes(String(sourceFilter || '').toLowerCase())
    ? String(sourceFilter).toLowerCase()
    : 'all';
  const counts = { all: list.length, operator: 0, auto: 0, qa: 0, ai: 0 };
  const distinctSet = new Set();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const src = String(item.source || 'shift');
    distinctSet.add(src);
    if (src === 'operator') counts.operator += 1;
    else if (src === 'auto') counts.auto += 1;
    else if (src === 'qa') counts.qa += 1;
    else if (src === 'ai') counts.ai += 1;
  }
  const items = norm === 'all' ? list : list.filter(item => item && item.source === norm);
  return {
    items,
    counts,
    activeFilter: norm,
    distinctSources: distinctSet.size
  };
}

const QUEUE_NOISE_RE = /(?:stuck-sweep|undelivered-wake|stalled-after-claim|change-detector|context-guardian-observer|opgate|wake\s+escalation)/i;
const DECISION_SUMMARY_RE = /\b(?:accept(?:ed)?|reject(?:ed)?|approve(?:d)?|blocked|hold|held|gate|go:|no-go|verdict|decision|rework|rollback|defer(?:red)?|принят[ао]?|отклон[её]н|решени[ея]|вердикт|возврат|заблокирован|доработк)\b/i;

function inferRigSlug(rigId = '', seatId = '') {
  const s = String(seatId || '').trim();
  const at = s.indexOf('@');
  if (at > 0) return s.slice(at + 1);
  const r = String(rigId || '').trim();
  if (!r || r === 'all' || /^01[A-Z0-9]{20,}$/.test(r)) return '';
  return r;
}

function shortSeatName(seatId = '') {
  const s = String(seatId || '').trim();
  if (!s) return '';
  const at = s.indexOf('@');
  return at > 0 ? s.slice(0, at) : s;
}

function formatClock(tsMs, fallback = '') {
  if (typeof tsMs === 'number' && Number.isFinite(tsMs) && tsMs > 0) {
    const d = new Date(tsMs);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  return String(fallback || '').slice(0, 5);
}

function parseTsvTimestamp(dateFile = '', timeStr = '') {
  const df = String(dateFile || '').trim();
  const tm = String(timeStr || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(df)) {
    const hhmm = /^\d{2}:\d{2}/.test(tm) ? tm.slice(0, 5) : '00:00';
    const ms = Date.parse(`${df}T${hhmm}:00`);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function formatActionLabel(actionId, lang = 'en') {
  const isRu = lang === 'ru';
  switch (String(actionId || '')) {
    case 'answer_prompt_option':
    case 'proceed_prompt':
    case 'confirm_yes':
      return isRu ? 'HITL подтверждён' : 'HITL approved';
    case 'cancel_prompt':
      return isRu ? 'HITL отменён (Esc)' : 'HITL cancelled (Esc)';
    case 'compact_context':
    case 'manual_compact':
      return isRu ? 'Сжатие /compact' : 'Context /compact';
    case 'interrupt_execution':
      return isRu ? 'Прерывание (Ctrl+C)' : 'Interrupted (Ctrl+C)';
    case 'wake_parked_seat':
      return isRu ? 'Пробуждение (Enter)' : 'Wake seat (Enter)';
    case 'nudge_queue':
      return isRu ? 'Разбор очереди' : 'Queue nudge';
    case 'copy_restart_shell':
      return isRu ? 'Перезапуск shell' : 'Shell restart';
    default:
      return String(actionId || (isRu ? 'Действие' : 'Action'));
  }
}

/**
 * Pure domain synthesizer that fuses all 5 live decision sources into a single
 * deduplicated, chronologically sorted Dark Cockpit Decision Stream:
 *   1. ActionRecord (ActionAuditLog) — operator & auto-consent commands + postcondition
 *   2. ShiftHistoryStore (shiftDecisionEvents) — persistent cross-restart operator/guardrail/compaction events
 *   3. QueueObligation (ganttItems / queueItems) — QA verdicts, resolutions, gates (zero system noise)
 *   4. EvaluationRecord (AI Evaluator) — hard vetoes & S1/S2 risk verdicts
 *   5. DecisionRecord (decisions/*.tsv) — optional lead/architect TSV entries
 */
export function buildUnifiedDecisionStream({
  actionAudit = [],
  shiftEvents = [],
  queueItems = [],
  ganttItems = [],
  evaluations = [],
  tsvDecisions = [],
  rigFilter = 'all',
  sliceFilter = 'all',
  sourceFilter = 'all',
  visibleSlices = [],
  lang = 'en',
  limit = 14
} = {}) {
  const entries = [];
  const seenExecIds = new Set();
  const seenQitemIds = new Set();
  const seenFingerprints = new Set();

  const pushEntry = (item) => {
    if (!item || !item.title) return;
    if (item.execId) {
      if (seenExecIds.has(item.execId)) return;
      seenExecIds.add(item.execId);
    }
    if (item.qitemId) {
      if (seenQitemIds.has(item.qitemId)) return;
      seenQitemIds.add(item.qitemId);
    }
    const minBucket = item.tsMs ? Math.floor(item.tsMs / 60_000) : 0;
    const fp = `${item.source}|${item.seatId || ''}|${item.title.slice(0, 48).toLowerCase()}|${minBucket}`;
    if (seenFingerprints.has(fp)) return;
    seenFingerprints.add(fp);
    entries.push(item);
  };

  // 1. Live ActionAuditLog (Operator & Auto-Consent actions with verified postconditions)
  for (const r of (Array.isArray(actionAudit) ? actionAudit : [])) {
    if (!r || !r.targetSeatId) continue;
    if (r.actionId === 'adjust_prompt_scope') continue; // Collapse intermediate scope-stepper ticks
    const tsMs = Date.parse(r.verifiedAt || r.executedAt || '') || 0;
    const rigId = inferRigSlug('', r.targetSeatId);
    const short = shortSeatName(r.targetSeatId);
    const statusIcon = r.postconditionStatus === 'verified' ? '✓'
      : r.postconditionStatus === 'failed' ? '✕'
      : r.postconditionStatus === 'unchanged' ? '!' : '…';
    const isAuto = r.transport === 'auto_consent'
      || String(r.actionId || '').includes('auto_consent')
      || String(r.evalId || '').startsWith('playbook:')
      || String(r.evalId || '').startsWith('auto_consent:');
    pushEntry({
      id: r.execId || `act-${tsMs}-${short}`,
      execId: r.execId || '',
      source: isAuto ? 'auto' : 'operator',
      rigId,
      seatId: r.targetSeatId,
      slice: '',
      title: `${formatActionLabel(r.actionId, lang)} · ${short}`,
      detail: r.postconditionDetail || r.payloadPreview || '',
      status: r.postconditionStatus || 'pending',
      statusIcon,
      tsMs,
      timeLabel: formatClock(tsMs)
    });
  }

  // 2. Persistent ShiftHistoryStore decision-grade events (survives browser/server restarts)
  for (const ev of (Array.isArray(shiftEvents) ? shiftEvents : [])) {
    if (!ev || !ev.kind) continue;
    const kind = String(ev.kind);
    if (kind === 'checkpoint' || kind === 'seat_state') continue;
    const execId = (ev.meta && ev.meta.execId) || '';
    const actionId = (ev.meta && ev.meta.actionId) || '';
    if (actionId === 'adjust_prompt_scope') continue;
    const tsMs = (typeof ev.tsMs === 'number' && Number.isFinite(ev.tsMs))
      ? ev.tsMs
      : (Date.parse(ev.ts || '') || 0);
    const seatId = ev.seatId || '';
    const rigId = inferRigSlug(ev.rigId, seatId);
    let source = 'shift';
    if (kind === 'operator_action') source = 'operator';
    else if (kind === 'guardrail' || kind === 'auto_consent' || kind === 'playbook') source = 'auto';
    else if (kind === 'ctx_event' && /compact/i.test(`${ev.title || ''} ${ev.detail || ''}`)) source = 'shift';
    else continue;

    const status = (ev.meta && ev.meta.postconditionStatus) || (ev.severity === 'critical' ? 'failed' : (ev.severity === 'success' ? 'verified' : 'info'));
    const statusIcon = status === 'verified' ? '✓' : (status === 'failed' ? '✕' : '');
    pushEntry({
      id: ev.key || `shift-${kind}-${tsMs}`,
      execId,
      source,
      rigId,
      seatId,
      slice: (ev.meta && ev.meta.slice) || '',
      title: ev.title || kind,
      detail: ev.detail || '',
      status,
      statusIcon,
      tsMs,
      timeLabel: formatClock(tsMs)
    });
  }

  // 3. QueueObligation decision milestones (QA verdicts, explicit resolutions, gates; zero system noise)
  const rawObligations = [
    ...(Array.isArray(ganttItems) ? ganttItems : []),
    ...(Array.isArray(queueItems) ? queueItems : [])
  ];
  for (const q of rawObligations) {
    if (!q) continue;
    const from = String(q.from || q.fromId || q.sourceSession || '').trim();
    const to = String(q.to || q.toId || q.destinationSession || '').trim();
    const summary = String(q.summary || '').trim();
    const resolution = String(q.resolution || '').trim();
    const gate = String(q.gate || '').trim();
    const evidenceRef = String(q.evidenceRef || '').trim();
    const tags = Array.isArray(q.tags) ? q.tags.map(t => String(t || '')) : [];
    const blob = `${from} ${to} ${summary} ${tags.join(' ')}`;
    if (QUEUE_NOISE_RE.test(blob)) continue;

    const isFromQa = /(?:^|[-_])(?:check|qa)(?:[-_@]|$)/i.test(from);
    const isClosed = q.state === 'done' || q.state === 'accepted' || q.state === 'canceled' || q.state === 'blocked';
    const hasExplicitDecision = Boolean(resolution || gate || evidenceRef || (isFromQa && isClosed) || (isClosed && DECISION_SUMMARY_RE.test(summary)));
    if (!hasExplicitDecision) continue;

    const tsMs = Date.parse(q.endAt || q.claimedAt || q.createdAt || q.ts || '') || 0;
    const sliceTag = String(q.slice || '').replace(/^slice:/, '') ||
      (tags.find(t => t.startsWith('slice:')) || '').replace(/^slice:/, '');
    const seatId = from || to;
    const rigId = inferRigSlug(q.rigId, seatId) || inferRigSlug('', to);
    const qitemId = String(q.id || q.qitemId || '').trim();
    const route = from && to ? `${shortSeatName(from)} → ${shortSeatName(to)}` : shortSeatName(seatId);
    const titlePrefix = gate ? `${gate} · ` : '';
    pushEntry({
      id: qitemId || `q-${tsMs}-${route}`,
      qitemId,
      source: 'qa',
      rigId,
      seatId,
      slice: sliceTag,
      title: `${titlePrefix}${sliceTag ? `${sliceTag} · ` : ''}${route}`,
      detail: resolution || summary,
      status: q.state === 'blocked' || q.state === 'canceled' ? 'warn' : 'verified',
      statusIcon: q.state === 'blocked' || q.state === 'canceled' ? '!' : '✓',
      tsMs,
      timeLabel: formatClock(tsMs)
    });
  }

  // 4. AI Evaluator verdicts (Hard Vetoes & S1/S2 advisories)
  const evalList = Array.isArray(evaluations)
    ? evaluations
    : (evaluations && typeof evaluations === 'object' ? Object.values(evaluations) : []);
  for (const ev of evalList) {
    if (!ev || typeof ev !== 'object') continue;
    const risk = String(ev.riskLevel || '');
    const isImportant = Boolean(ev.vetoedByExpert || risk === 'destructive_block' || risk === 'needs_review' || ev.highestTier === 'system2');
    if (!isImportant) continue;
    const tsMs = Date.parse(ev.evaluatedAt || ev.ts || '') || 0;
    const seatId = ev.scope === 'seat' ? (ev.targetId || '') : '';
    const rigId = inferRigSlug('', seatId);
    pushEntry({
      id: ev.evalId || `eval-${tsMs}-${ev.targetId || ''}`,
      source: 'ai',
      rigId,
      seatId,
      slice: ev.scope === 'slice' ? (ev.targetId || '') : '',
      title: `${ev.vetoedByExpert ? 'VETO' : (ev.highestTier || 'AI').toUpperCase()} · ${shortSeatName(seatId) || ev.targetId || 'fleet'}`,
      detail: ev.headline || ev.rootCause || risk,
      status: ev.vetoedByExpert || risk === 'destructive_block' ? 'failed' : 'warn',
      statusIcon: ev.vetoedByExpert || risk === 'destructive_block' ? '✕' : '!',
      tsMs,
      timeLabel: formatClock(tsMs)
    });
  }

  // 5. Optional rig-level decisions/*.tsv entries
  for (let i = 0; i < (Array.isArray(tsvDecisions) ? tsvDecisions : []).length; i++) {
    const d = tsvDecisions[i];
    if (!d || (!d.decision && !d.slice)) continue;
    const tsMs = parseTsvTimestamp(d.dateFile, d.time);
    pushEntry({
      id: d.id || `tsv-${d.dateFile || 'f'}-${d.time || i}-${i}`,
      source: 'tsv',
      rigId: inferRigSlug(d.rigId, ''),
      seatId: '',
      slice: d.slice || '',
      title: d.decision || d.slice,
      detail: d.outcome || d.reason || '',
      dateFile: d.dateFile || '',
      status: 'info',
      statusIcon: '',
      tsMs,
      timeLabel: d.time ? String(d.time).slice(0, 5) : formatClock(tsMs)
    });
  }

  // Scope filtering by rigFilter & sliceFilter
  const visSet = new Set(Array.isArray(visibleSlices) ? visibleSlices : []);
  const normSliceFilter = String(sliceFilter || 'all').toLowerCase();
  const filtered = entries.filter(item => {
    if (rigFilter && rigFilter !== 'all') {
      const rigMatch = (item.rigId && rigInScope(rigFilter, item.rigId)) ||
        (item.seatId && seatInRigScope(rigFilter, item.seatId)) ||
        (item.slice && visSet.has(item.slice));
      if (!rigMatch) return false;
    }
    if (normSliceFilter !== 'all') {
      if (!item.slice || !item.slice.toLowerCase().includes(normSliceFilter)) return false;
    }
    return true;
  });

  // Sort newest first; break ties by source priority (operator/auto > ai > qa > shift > tsv)
  const sourceRank = { operator: 0, auto: 1, ai: 2, qa: 3, shift: 4, tsv: 5 };
  filtered.sort((a, b) => (b.tsMs - a.tsMs) || ((sourceRank[a.source] ?? 9) - (sourceRank[b.source] ?? 9)));
  const sourceScoped = filterDecisionStreamBySource(filtered, sourceFilter).items;
  return sourceScoped.slice(0, Math.max(1, limit));
}
