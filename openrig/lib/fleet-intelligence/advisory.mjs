/**
 * Advisory Engine: Deduplicates, scores, and ranks intelligence findings.
 * Compiles composite FleetIntelligenceReport with severity-capped health score,
 * transparent scoreBreakdown, and actionable Top-3 recommendations.
 */

export const HEALTH_WEIGHTS = {
  p0: { perItem: 22, cap: 55 },
  p1: { perItem: 10, cap: 30 },
  p2: { perItem: 3, cap: 15 },
  p3: { perItem: 1, cap: 5 }
};

export function computeHealthScore(counts = {}) {
  const p0 = Math.max(0, Number(counts.p0) || 0);
  const p1 = Math.max(0, Number(counts.p1) || 0);
  const p2 = Math.max(0, Number(counts.p2) || 0);
  const p3 = Math.max(0, Number(counts.p3) || 0);

  const p0Penalty = Math.min(HEALTH_WEIGHTS.p0.cap, p0 * HEALTH_WEIGHTS.p0.perItem);
  const p1Penalty = Math.min(HEALTH_WEIGHTS.p1.cap, p1 * HEALTH_WEIGHTS.p1.perItem);
  const p2Penalty = Math.min(HEALTH_WEIGHTS.p2.cap, p2 * HEALTH_WEIGHTS.p2.perItem);
  const p3Penalty = Math.min(HEALTH_WEIGHTS.p3.cap, p3 * HEALTH_WEIGHTS.p3.perItem);
  const totalPenalty = Math.min(85, p0Penalty + p1Penalty + p2Penalty + p3Penalty);
  const healthScore = Math.max(15, Math.min(100, 100 - totalPenalty));

  return {
    healthScore,
    scoreBreakdown: {
      base: 100,
      p0Penalty,
      p1Penalty,
      p2Penalty,
      p3Penalty,
      totalPenalty
    }
  };
}

function severityCounts(findings) {
  return {
    p0: findings.filter(f => f.severity === 'p0_urgent').length,
    p1: findings.filter(f => f.severity === 'p1_high').length,
    p2: findings.filter(f => f.severity === 'p2_medium').length,
    p3: findings.filter(f => f.severity === 'p3_info').length
  };
}

function healthByRig(findings, rigId) {
  const groups = new Map();
  for (const finding of findings) {
    const rigs = new Set();
    const { affectedSeats = [], affectedSlices = [], rigIds = [] } = finding.metrics || {};
    for (const r of (Array.isArray(rigIds) ? rigIds : [])) {
      if (r) rigs.add(r);
    }
    for (const target of [...(Array.isArray(affectedSeats) ? affectedSeats : []), ...(Array.isArray(affectedSlices) ? affectedSlices : [])]) {
      const suffix = typeof target === 'string' && target.match(/@([^@\s]+)$/);
      if (suffix) rigs.add(suffix[1]);
    }
    if (!rigs.size && rigId && rigId !== 'all') rigs.add(rigId);
    for (const rig of rigs) {
      if (!groups.has(rig)) groups.set(rig, []);
      groups.get(rig).push(finding);
    }
  }
  return Object.fromEntries(Array.from(groups, ([rig, group]) => {
    const counts = severityCounts(group);
    const { healthScore } = computeHealthScore(counts);
    return [rig, { healthScore, p0: counts.p0, p1: counts.p1, p2: counts.p2 }];
  }));
}

export function compileAdvisoryReport(findings = [], rigId = 'all') {
  // 1. Deduplicate findings by target seat / slice / epic and detector ID
  const dedupMap = new Map();
  for (const f of findings) {
    const sliceOrEpic = f.detectorId === 'epics.stalled_shift'
      ? (f.metrics?.epic || f.id || 'all')
      : (f.metrics?.affectedSlices?.[0] || f.metrics?.epic || f.id || 'all');
    const key = `${f.detectorId}:${f.metrics?.affectedSeats?.[0] || 'all'}:${sliceOrEpic}`;
    if (!dedupMap.has(key)) {
      dedupMap.set(key, f);
    } else {
      // Keep higher confidence
      const existing = dedupMap.get(key);
      if (f.confidence > existing.confidence) {
        dedupMap.set(key, f);
      }
    }
  }

  const deduped = Array.from(dedupMap.values());

  // 2. Rank findings: P0 > P1 > P2 > P3, then by riskScore descending
  const severityOrder = { p0_urgent: 0, p1_high: 1, p2_medium: 2, p3_info: 3 };
  deduped.sort((a, b) => {
    const sevA = severityOrder[a.severity] ?? 9;
    const sevB = severityOrder[b.severity] ?? 9;
    if (sevA !== sevB) return sevA - sevB;
    return (b.metrics?.riskScore || 0) - (a.metrics?.riskScore || 0);
  });

  // 3. Compute Composite Fleet Health Score (0 - 100) with severity caps
  // Low/medium retrospective findings can NEVER falsely drag a healthy fleet into Critical Risk.
  const counts = { total: deduped.length, ...severityCounts(deduped) };
  const { healthScore, scoreBreakdown } = computeHealthScore(counts);

  // 4. Extract Top-3 high-impact live recommendations for the top strip (exclude pure P3 retro info)
  // Prefer seat diversity so one agent doesn't eat 2 of 3 top triage cards (Inspector shows ALL findings for that seat).
  const liveCandidates = deduped.filter(x => x.severity !== 'p3_info');
  const topRecommendations = [];
  const seenSeats = new Set();
  const deferred = [];
  for (const item of liveCandidates) {
    const seat = item.actionPlan?.seatTarget || item.metrics?.affectedSeats?.[0] || '';
    if (seat && seenSeats.has(seat)) {
      deferred.push(item);
      continue;
    }
    if (seat) seenSeats.add(seat);
    topRecommendations.push(item);
    if (topRecommendations.length >= 3) break;
  }
  for (const item of deferred) {
    if (topRecommendations.length >= 3) break;
    topRecommendations.push(item);
  }

  return {
    generatedAt: new Date().toISOString(),
    rigId,
    healthScore,
    scoreBreakdown,
    rigHealthById: healthByRig(deduped, rigId),
    topRecommendations,
    allFindings: deduped,
    counts
  };
}
