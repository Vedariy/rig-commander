/**
 * EpicFinOpsDetector (Slice 21):
 * Surfaces proactive Fleet Intelligence signals from Slices 19–20:
 *  1. High QA Rework Tax / repeated rework loops per slice (`finops.qa_tax`)
 *  2. Multi-shift stalled epics with zero progress across 2+ shifts (`epics.stalled_shift`)
 */
import { computeEpicSliceFinOps } from '../../../assets/domain/finops.js';
import { computeEpicShiftHistory } from '../../../assets/domain/shift-digest.js';

const MAX_QA_TAX_FINDINGS = 3;
const MAX_STALLED_EPIC_FINDINGS = 3;

export class EpicFinOpsDetector {
  id = 'finops.epic_shift';
  name = 'Детектор QA-налога и зависших эпиков';

  evaluate({
    nodes = [],
    activeQueue = [],
    recentQueue = [],
    seatUsage = {},
    closedShifts = [],
    rigId = 'all',
    nowMs = Date.now()
  } = {}) {
    const findings = [];
    const nowIso = new Date(nowMs).toISOString();

    const agents = (Array.isArray(nodes) ? nodes : [])
      .filter(n => n && (n.canonicalSessionName || n.id))
      .map(n => ({
        id: n.canonicalSessionName || n.id,
        usage: n.usage || null
      }));

    const finops = computeEpicSliceFinOps({
      agents,
      seatUsage: seatUsage && typeof seatUsage === 'object' ? seatUsage : {},
      ganttItems: Array.isArray(recentQueue) ? recentQueue : [],
      openQueueItems: Array.isArray(activeQueue) ? activeQueue : [],
      rigFilter: rigId || 'all',
      windowKey: 'h24',
      nowMs
    });

    // 1. High QA Rework Tax / repeated QA bounce-backs per slice
    const taxCandidates = Object.values(finops.bySlice || {})
      .filter(s => {
        if (!s) return false;
        const highDollarTax = s.hasMeter && ((s.qaTaxUsd >= 0.50 && s.qaTaxPct >= 30) || s.qaTaxUsd >= 2.00);
        const heavyRework = s.reworkLoops >= 2;
        return highDollarTax || heavyRework;
      })
      .sort((a, b) => {
        const aAct = a.status !== 'completed' ? 0 : 1;
        const bAct = b.status !== 'completed' ? 0 : 1;
        if (aAct !== bAct) return aAct - bAct;
        return (b.qaTaxUsd - a.qaTaxUsd) || (b.reworkLoops - a.reworkLoops) || (b.qaTaxPct - a.qaTaxPct);
      })
      .slice(0, MAX_QA_TAX_FINDINGS);

    for (const s of taxCandidates) {
      const isActive = s.status !== 'completed';
      const isSevere = isActive && ((s.hasMeter && s.qaTaxUsd >= 1.00 && s.qaTaxPct >= 35) || s.reworkLoops >= 3);
      const severity = isSevere ? 'p1_high' : (isActive ? 'p2_medium' : 'p3_info');
      const costPart = s.hasMeter && s.qaTaxUsd > 0
        ? `~$${s.qaTaxUsd.toFixed(2)} (${s.qaTaxPct}% от ~$${s.totalUsd.toFixed(2)})`
        : `${s.qaRounds} раунд. QA / ${s.reworkLoops} возврат.`;
      const title = isActive
        ? `🔥 Высокий QA-налог по слайсу ${s.displayTitle || s.slice}: ${costPart}`
        : `📊 Ретроспектива QA-налога ${s.displayTitle || s.slice}: ${costPart}`;
      const summary = s.hasMeter && s.qaTaxUsd > 0
        ? `Слайс «${s.displayTitle || s.slice}» (эпик ${s.epic}) сжёг ~$${s.qaTaxUsd.toFixed(2)} (${s.qaTaxPct}%) на повторных проходах QA и доработках (${s.qaRounds} QA, ${s.reworkLoops} возврат.). Откройте Гант задач, чтобы проверить причину откатов.`
        : `Слайс «${s.displayTitle || s.slice}» (эпик ${s.epic}) прошёл ${s.qaRounds} раундов QA с ${s.reworkLoops} возвратами на доработку. Откройте Гант, чтобы устранить цикл пинг-понга.`;

      findings.push({
        id: `finops-qa-tax-${s.slice}`,
        detectorId: 'finops.qa_tax',
        category: 'budget',
        severity,
        confidence: s.hasMeter ? 0.91 : 0.84,
        title,
        summary,
        metrics: {
          roiEstimate: s.hasMeter && s.qaTaxUsd > 0 ? `−$${s.qaTaxUsd.toFixed(2)} rework` : `−${s.reworkLoops} QA loops`,
          riskScore: isSevere ? 82 : (isActive ? 64 : 32),
          affectedSeats: [],
          affectedSlices: [s.slice],
          epic: s.epic,
          qaTaxUsd: s.qaTaxUsd,
          qaTaxPct: s.qaTaxPct,
          totalUsd: s.totalUsd,
          qaRounds: s.qaRounds,
          reworkLoops: s.reworkLoops
        },
        actionPlan: {
          actionId: `gantt-qatax-${s.slice}`,
          kind: 'open_gantt_slice',
          label: '📊 Разобрать на Ганте',
          commandPreview: '',
          params: { slice: s.slice },
          reversibility: 'fully_reversible',
          safetyLevel: 'safe_auto'
        },
        detectedAt: nowIso
      });
    }

    // 2. Multi-shift stalled epics (0% progress gain across 2+ shifts)
    if (Array.isArray(closedShifts) && closedShifts.length > 0 && finops.epics.length > 0) {
      const syntheticDigest = {
        cutoffIso: new Date(nowMs - 8 * 3600_000).toISOString(),
        nowIso,
        epicRollups: finops.epics.map(ep => ({
          epic: ep.epic,
          status: ep.blockedCount > 0 ? 'blocked' : (ep.activeCount > 0 ? 'active' : 'done'),
          completedCount: ep.completedCount,
          totalSlices: ep.totalSlices,
          progressPct: ep.progressPct
        }))
      };
      const epicHistory = computeEpicShiftHistory(closedShifts, syntheticDigest);

      const stalledCandidates = finops.epics
        .map(ep => ({ ep, hist: epicHistory[ep.epic] || null }))
        .filter(({ ep, hist }) => {
          if (!hist || !hist.stalled || hist.shiftsSpan < 2) return false;
          const isDone = ep.completedCount >= ep.totalSlices && ep.totalSlices > 0;
          return !isDone;
        })
        .sort((a, b) => (b.hist.shiftsSpan - a.hist.shiftsSpan) || (b.ep.totalUsd - a.ep.totalUsd) || a.ep.epic.localeCompare(b.ep.epic))
        .slice(0, MAX_STALLED_EPIC_FINDINGS);

      for (const { ep, hist } of stalledCandidates) {
        const isCriticalStall = hist.shiftsSpan >= 3;
        const costSuffix = ep.hasMeter && ep.totalUsd > 0 ? ` · ~$${ep.totalUsd.toFixed(2)}` : '';
        findings.push({
          id: `epic-stalled-${ep.epic}`,
          detectorId: 'epics.stalled_shift',
          category: 'ceremony',
          severity: isCriticalStall ? 'p1_high' : 'p2_medium',
          confidence: 0.92,
          title: `⏸ Эпик «${ep.epic}» завис на ${hist.shiftsSpan} смены (${ep.progressPct}%${costSuffix})`,
          summary: `За ${hist.shiftsSpan} смены прогресс по эпику «${ep.epic}» не сдвинулся (${ep.completedCount}/${ep.totalSlices} сдано, ${ep.progressPct}%). Откройте Сводку смены, чтобы снять блокеры или перераспределить слайсы.`,
          metrics: {
            roiEstimate: `Разблокировка эпика (${ep.totalSlices - ep.completedCount} сл.)`,
            riskScore: isCriticalStall ? 80 : 62,
            affectedSeats: [],
            affectedSlices: ep.slices.slice(0, 4).map(s => s.slice),
            epic: ep.epic,
            shiftsSpan: hist.shiftsSpan,
            progressPct: ep.progressPct,
            estUsd: ep.totalUsd,
            qaTaxUsd: ep.qaTaxUsd
          },
          actionPlan: {
            actionId: `digest-stalled-${ep.epic}`,
            kind: 'open_shift_digest',
            label: '🌅 Открыть Сводку смены',
            commandPreview: '',
            params: { epic: ep.epic },
            reversibility: 'fully_reversible',
            safetyLevel: 'safe_auto'
          },
          detectedAt: nowIso
        });
      }
    }

    return findings;
  }
}
