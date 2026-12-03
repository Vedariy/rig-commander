/**
 * Pure zero-DOM Epic & Slice classification helpers.
 * Shared across shift-digest, finops, gantt-model, and topology-view without circular imports.
 */

export function isQaSeat(seatId) {
  return /(?:check|qa|verif|audit)/i.test(String(seatId || ''));
}

export function isOwnerOrOpsSeat(seatId) {
  return /(?:owner|operator|lead|dispatch|manager|orchestrat)/i.test(String(seatId || ''));
}

export function cleanSliceName(raw) {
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

/**
 * Localizes structured EpicFinOpsDetector findings (`finops.qa_tax`, `epics.stalled_shift`)
 * into English or Russian on the fly without refetching telemetry.
 */
export function localizeFindingForLang(finding, lang = 'en') {
  if (!finding || typeof finding !== 'object') return finding;
  const det = finding.detectorId;
  if (det !== 'finops.qa_tax' && det !== 'epics.stalled_shift') return finding;

  const en = lang !== 'ru';
  const m = finding.metrics || {};

  if (det === 'finops.qa_tax') {
    const slice = (Array.isArray(m.affectedSlices) && m.affectedSlices[0]) || finding.actionPlan?.params?.slice || '';
    const displayTitle = m.displayTitle || slice || 'slice';
    const epic = m.epic || 'general';
    const qaTaxUsd = Number(m.qaTaxUsd) || 0;
    const qaTaxPct = Number(m.qaTaxPct) || 0;
    const totalUsd = Number(m.totalUsd) || 0;
    const qaRounds = Number(m.qaRounds) || 0;
    const reworkLoops = Number(m.reworkLoops) || 0;
    const hasMeter = typeof m.hasMeter === 'boolean' ? m.hasMeter : (qaTaxUsd > 0 || totalUsd > 0);
    const isActive = typeof m.isActive === 'boolean' ? m.isActive : (finding.severity !== 'p3_info');

    const costPart = hasMeter && qaTaxUsd > 0
      ? (en ? `~$${qaTaxUsd.toFixed(2)} (${qaTaxPct}% of ~$${totalUsd.toFixed(2)})` : `~$${qaTaxUsd.toFixed(2)} (${qaTaxPct}% от ~$${totalUsd.toFixed(2)})`)
      : (en ? `${qaRounds} QA rnd / ${reworkLoops} rework` : `${qaRounds} раунд. QA / ${reworkLoops} возврат.`);

    const title = isActive
      ? (en ? `🔥 High QA rework tax on ${displayTitle}: ${costPart}` : `🔥 Высокий QA-налог по слайсу ${displayTitle}: ${costPart}`)
      : (en ? `📊 QA rework retrospective for ${displayTitle}: ${costPart}` : `📊 Ретроспектива QA-налога ${displayTitle}: ${costPart}`);

    const summary = hasMeter && qaTaxUsd > 0
      ? (en
          ? `Slice "${displayTitle}" (epic ${epic}) burned ~$${qaTaxUsd.toFixed(2)} (${qaTaxPct}%) on repeat QA rounds and post-QA fixes (${qaRounds} QA, ${reworkLoops} rework). Open Task Gantt to inspect bounce-backs.`
          : `Слайс «${displayTitle}» (эпик ${epic}) сжёг ~$${qaTaxUsd.toFixed(2)} (${qaTaxPct}%) на повторных проходах QA и доработках (${qaRounds} QA, ${reworkLoops} возврат.). Откройте Гант задач, чтобы проверить причину откатов.`)
      : (en
          ? `Slice "${displayTitle}" (epic ${epic}) went through ${qaRounds} QA rounds with ${reworkLoops} rework bounce-backs. Open Task Gantt to break the ping-pong loop.`
          : `Слайс «${displayTitle}» (эпик ${epic}) прошёл ${qaRounds} раундов QA с ${reworkLoops} возвратами на доработку. Откройте Гант, чтобы устранить цикл пинг-понга.`);

    const roiEstimate = hasMeter && qaTaxUsd > 0
      ? (en ? `−$${qaTaxUsd.toFixed(2)} rework` : `−$${qaTaxUsd.toFixed(2)} доработки`)
      : (en ? `−${reworkLoops} QA loops` : `−${reworkLoops} цикл. QA`);

    const actionPlan = finding.actionPlan
      ? {
          ...finding.actionPlan,
          label: en ? '📊 Inspect on Gantt' : '📊 Разобрать на Ганте'
        }
      : finding.actionPlan;

    return {
      ...finding,
      title,
      summary,
      metrics: { ...m, roiEstimate },
      actionPlan
    };
  }

  const epic = m.epic || finding.actionPlan?.params?.epic || 'epic';
  const shiftsSpan = Number(m.shiftsSpan) || 2;
  const progressPct = Number(m.progressPct) || 0;
  const completedCount = Number(m.completedCount) || 0;
  const totalSlices = Number(m.totalSlices) || 0;
  const remaining = typeof m.remainingSlices === 'number'
    ? m.remainingSlices
    : Math.max(0, totalSlices - completedCount);
  const estUsd = Number(m.estUsd) || 0;
  const hasMeter = typeof m.hasMeter === 'boolean' ? m.hasMeter : (estUsd > 0);
  const costSuffix = hasMeter && estUsd > 0 ? ` · ~$${estUsd.toFixed(2)}` : '';

  const title = en
    ? `⏸ Epic "${epic}" stalled across ${shiftsSpan} shifts (${progressPct}%${costSuffix})`
    : `⏸ Эпик «${epic}» завис на ${shiftsSpan} смены (${progressPct}%${costSuffix})`;

  const summary = en
    ? `Progress on epic "${epic}" has not advanced across ${shiftsSpan} shifts (${completedCount}/${totalSlices} done, ${progressPct}%). Open Shift Digest to clear blockers or rebalance slices.`
    : `За ${shiftsSpan} смены прогресс по эпику «${epic}» не сдвинулся (${completedCount}/${totalSlices} сдано, ${progressPct}%). Откройте Сводку смены, чтобы снять блокеры или перераспределить слайсы.`;

  const roiEstimate = en
    ? `Unblock epic (${remaining} sl.)`
    : `Разблокировка эпика (${remaining} сл.)`;

  const actionPlan = finding.actionPlan
    ? {
        ...finding.actionPlan,
        label: en ? '🌅 Open Shift Digest' : '🌅 Открыть Сводку смены'
      }
    : finding.actionPlan;

  return {
    ...finding,
    title,
    summary,
    metrics: { ...m, roiEstimate },
    actionPlan
  };
}
