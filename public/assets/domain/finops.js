import { seatInRigScope, rigInScope } from './rig-scope.js';
import { shortSeat, rigFromSeat, toMs } from './format.js';
import { isQaSeat, isOwnerOrOpsSeat, cleanSliceName, inferEpicGroups } from './epics.js';
/**
 * FinOps Subscription vs PAYG API Comparison & Epic/Slice Cost Attribution Engine (Pure Domain Module).
 * Compares real amortized subscription cost against API-equivalent token spend
 * across selectable windows (24h, 7d, session) per exclusive model pool, and
 * attributes seat spend proportionally across Epics, Slices, and QA Rework Tax.
 */

export const BUDGET_WINDOWS = Object.freeze(['h24', 'd7', 'session']);

export const DEFAULT_BILLING_PLANS = Object.freeze({
  'codex-gpt': { mode: 'sub', monthlyUsd: 200, label: 'ChatGPT Pro / Codex' },
  'claude': { mode: 'sub', monthlyUsd: 100, label: 'Claude Max / Pro' },
  'fast-open': { mode: 'sub', monthlyUsd: 20, label: 'GLM / DeepSeek Plan' },
  'terminal-agy': { mode: 'sub', monthlyUsd: 20, label: 'Google AI / CLI Plan' },
  'other': { mode: 'payg', monthlyUsd: 0, label: 'Pay-As-You-Go API' }
});

export function sanitizeBillingPlans(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const result = {};
  for (const [poolId, def] of Object.entries(DEFAULT_BILLING_PLANS)) {
    const patch = src[poolId] && typeof src[poolId] === 'object' ? src[poolId] : {};
    const mode = patch.mode === 'sub' || patch.mode === 'payg' ? patch.mode : def.mode;
    const rawPrice = Number(patch.monthlyUsd);
    const monthlyUsd = Number.isFinite(rawPrice) && rawPrice >= 0 && rawPrice <= 10_000
      ? Math.round(rawPrice * 100) / 100
      : def.monthlyUsd;
    result[poolId] = {
      mode,
      monthlyUsd,
      label: def.label
    };
  }
  return result;
}

/**
 * Extracts token & API-equivalent USD metrics for the requested window ('h24' | 'd7' | 'session').
 * Gracefully falls back to full session usage when windowed breakdown is absent.
 */
export function getUsageForWindow(usage, windowKey = 'h24') {
  if (!usage || typeof usage !== 'object') {
    return {
      inputTokens: 0,
      uncachedInputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      cachedPct: 0,
      estUsd: 0,
      spanDays: 1
    };
  }
  const win = (usage.windows && typeof usage.windows === 'object') ? usage.windows[windowKey] : null;
  const src = (win && typeof win === 'object') ? win : usage;
  const uncached = Number(src.uncachedInputTokens) || 0;
  const cached = Number(src.cachedInputTokens) || 0;
  const output = Number(src.outputTokens) || 0;
  const totalInput = Number(src.inputTokens) || (uncached + cached);
  const totalTokens = Number(src.totalTokens) || (totalInput + output);
  const cachedPct = typeof src.cachedPct === 'number'
    ? src.cachedPct
    : (totalInput > 0 ? Math.round((cached / totalInput) * 100) : 0);
  const estUsd = Number(src.estUsd) || 0;
  const spanDays = Math.max(1, Number(usage.spanDays) || 1);

  return {
    inputTokens: totalInput,
    uncachedInputTokens: uncached,
    cachedInputTokens: cached,
    outputTokens: output,
    totalTokens,
    cachedPct,
    estUsd: Math.round(estUsd * 10000) / 10000,
    spanDays
  };
}

/**
 * Computes amortized subscription cost for the active comparison window.
 */
export function getWindowAmortizedPlanUsd(monthlyUsd, windowKey = 'h24', spanDays = 1) {
  const m = Number(monthlyUsd);
  if (!Number.isFinite(m) || m <= 0) return 0;
  if (windowKey === 'h24') return Math.round((m / 30) * 100) / 100;
  if (windowKey === 'd7') return Math.round((m * (7 / 30)) * 100) / 100;
  const effectiveDays = Math.min(30, Math.max(1, Number(spanDays) || 1));
  return Math.round((m * (effectiveDays / 30)) * 100) / 100;
}

/**
 * Projects a window's API spend onto a 30-day monthly run-rate for apples-to-apples plan comparison.
 */
export function projectMonthlyApiUsd(apiEqUsd, windowKey = 'h24', spanDays = 1) {
  const v = Number(apiEqUsd) || 0;
  if (v <= 0) return 0;
  if (windowKey === 'h24') return Math.round(v * 30 * 100) / 100;
  if (windowKey === 'd7') return Math.round(v * (30 / 7) * 100) / 100;
  const effectiveDays = Math.min(30, Math.max(1, Number(spanDays) || 1));
  return Math.round(v * (30 / effectiveDays) * 100) / 100;
}

export function evaluatePoolBilling({ pool, agents = [], plan = null, windowKey = 'h24' }) {
  const safePlan = plan && typeof plan === 'object'
    ? plan
    : (DEFAULT_BILLING_PLANS[pool && pool.id] || DEFAULT_BILLING_PLANS.other);

  let totalTokens = 0;
  let totalInput = 0;
  let totalCached = 0;
  let totalOutput = 0;
  let apiEqUsd = 0;
  let maxSpanDays = 1;
  let hasUsage = false;

  for (const a of agents) {
    if (!a || !a.usage) continue;
    const w = getUsageForWindow(a.usage, windowKey);
    if (w.totalTokens > 0 || (a.usage.totalTokens || 0) > 0) hasUsage = true;
    totalTokens += w.totalTokens;
    totalInput += w.inputTokens;
    totalCached += w.cachedInputTokens;
    totalOutput += w.outputTokens;
    apiEqUsd += w.estUsd;
    if (w.spanDays > maxSpanDays) maxSpanDays = w.spanDays;
  }

  apiEqUsd = Math.round(apiEqUsd * 100) / 100;
  const subWindowUsd = getWindowAmortizedPlanUsd(safePlan.monthlyUsd, windowKey, maxSpanDays);
  const actualUsd = safePlan.mode === 'sub' ? subWindowUsd : apiEqUsd;
  const paygCashUsd = safePlan.mode === 'payg' ? apiEqUsd : 0;
  const subShareUsd = safePlan.mode === 'sub' ? subWindowUsd : 0;
  const savingsVsApiUsd = Math.round((apiEqUsd - actualUsd) * 100) / 100;
  const roiRatio = subWindowUsd > 0 ? Math.round((apiEqUsd / subWindowUsd) * 10) / 10 : null;
  const projectedMonthlyApiUsd = projectMonthlyApiUsd(apiEqUsd, windowKey, maxSpanDays);
  const cachedPct = totalInput > 0 ? Math.round((totalCached / totalInput) * 100) : 0;

  let verdict = 'no_meter';
  if (hasUsage) {
    if (safePlan.mode === 'sub') {
      verdict = apiEqUsd >= subWindowUsd ? 'sub_wins' : 'sub_underused';
    } else {
      verdict = (safePlan.monthlyUsd > 0 && apiEqUsd > subWindowUsd) ? 'switch_to_sub' : 'payg_optimal';
    }
  }

  return {
    poolId: pool.id,
    poolName: pool.name,
    color: pool.color,
    seatNames: pool.seatNames || [],
    seatCount: pool.seatCount || agents.length,
    plan: safePlan,
    windowKey,
    spanDays: maxSpanDays,
    hasUsage,
    totalTokens,
    totalInput,
    totalCached,
    totalOutput,
    cachedPct,
    apiEqUsd,
    subWindowUsd,
    actualUsd: Math.round(actualUsd * 100) / 100,
    paygCashUsd: Math.round(paygCashUsd * 100) / 100,
    subShareUsd: Math.round(subShareUsd * 100) / 100,
    savingsVsApiUsd,
    roiRatio,
    projectedMonthlyApiUsd,
    verdict
  };
}

export function computeFleetFinOpsReport({
  agents = [],
  rigFilter = 'all',
  billingPlans = {},
  windowKey = 'h24',
  classifyPoolFn,
  computePoolsFn
}) {
  const safeWindow = BUDGET_WINDOWS.includes(windowKey) ? windowKey : 'h24';
  const plans = sanitizeBillingPlans(billingPlans);
  const scopedAgents = (Array.isArray(agents) ? agents : []).filter(a => {
    if (!a || !a.id) return false;
    return seatInRigScope(rigFilter, a.id);
  });

  const basePools = typeof computePoolsFn === 'function' ? computePoolsFn(agents, rigFilter) : [];
  const agentsByPool = new Map();
  for (const a of scopedAgents) {
    const pid = typeof classifyPoolFn === 'function' ? classifyPoolFn(a) : 'other';
    if (!agentsByPool.has(pid)) agentsByPool.set(pid, []);
    agentsByPool.get(pid).push(a);
  }

  const pools = basePools.map(pool =>
    evaluatePoolBilling({
      pool,
      agents: agentsByPool.get(pool.id) || [],
      plan: plans[pool.id] || DEFAULT_BILLING_PLANS.other,
      windowKey: safeWindow
    })
  );

  let apiEqUsd = 0;
  let subShareUsd = 0;
  let paygCashUsd = 0;
  let actualUsd = 0;
  let totalTokens = 0;
  let totalInput = 0;
  let totalCached = 0;
  let totalOutput = 0;
  let monthlySubCommitUsd = 0;
  let projectedMonthlyApiUsd = 0;
  let maxSpanDays = 1;

  for (const p of pools) {
    apiEqUsd += p.apiEqUsd;
    subShareUsd += p.subShareUsd;
    paygCashUsd += p.paygCashUsd;
    actualUsd += p.actualUsd;
    totalTokens += p.totalTokens;
    totalInput += p.totalInput;
    totalCached += p.totalCached;
    totalOutput += p.totalOutput;
    if (p.plan.mode === 'sub') monthlySubCommitUsd += p.plan.monthlyUsd;
    projectedMonthlyApiUsd += p.projectedMonthlyApiUsd;
    if (p.spanDays > maxSpanDays) maxSpanDays = p.spanDays;
  }

  apiEqUsd = Math.round(apiEqUsd * 100) / 100;
  subShareUsd = Math.round(subShareUsd * 100) / 100;
  paygCashUsd = Math.round(paygCashUsd * 100) / 100;
  actualUsd = Math.round(actualUsd * 100) / 100;
  const savingsVsApiUsd = Math.round((apiEqUsd - actualUsd) * 100) / 100;
  const savingsPct = apiEqUsd > 0 ? Math.round((savingsVsApiUsd / apiEqUsd) * 100) : 0;
  const cachedPct = totalInput > 0 ? Math.round((totalCached / totalInput) * 100) : 0;
  const effectiveWindowDays = safeWindow === 'h24' ? 1 : (safeWindow === 'd7' ? 7 : Math.min(30, Math.max(1, maxSpanDays)));
  const projectedMonthlySavingsUsd = Math.round((savingsVsApiUsd * (30 / effectiveWindowDays)) * 100) / 100;

  return {
    windowKey: safeWindow,
    plans,
    pools,
    totals: {
      apiEqUsd,
      subShareUsd,
      paygCashUsd,
      actualUsd,
      savingsVsApiUsd,
      savingsPct,
      totalTokens,
      totalOutput,
      cachedPct,
      spanDays: maxSpanDays,
      effectiveWindowDays,
      monthlySubCommitUsd: Math.round(monthlySubCommitUsd * 100) / 100,
      projectedMonthlyApiUsd: Math.round(projectedMonthlyApiUsd * 100) / 100,
      projectedMonthlySavingsUsd
    }
  };
}

function roundUsd(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function spanMatchesRig(rigFilter, rigId, seatA, seatB) {
  if (!rigFilter || rigFilter === 'all') return true;
  return rigInScope(rigFilter, rigId) || seatInRigScope(rigFilter, seatA) || seatInRigScope(rigFilter, seatB);
}

/**
 * Time-weighted proportional FinOps attribution across Epics and Slices, with honest
 * separation between Base Build, First-Pass QA, and QA Rework Tax (2+ QA rounds and
 * post-QA fix loops).
 *
 * Conservation invariant: attributedUsd + unattributedUsd === fleetApiEqUsd (within rounding).
 */
export function computeEpicSliceFinOps({
  agents = [],
  seatUsage = null,
  ganttItems = [],
  openQueueItems = [],
  rigFilter = 'all',
  windowKey = 'h24',
  cutoffMs = 0,
  nowMs = Date.now()
} = {}) {
  const safeWindow = BUDGET_WINDOWS.includes(windowKey) ? windowKey : 'h24';
  const effectiveCutoffMs = cutoffMs > 0
    ? cutoffMs
    : (safeWindow === 'h24' ? nowMs - 86_400_000 : (safeWindow === 'd7' ? nowMs - 7 * 86_400_000 : 0));

  // 1. Collect per-seat measured API-equivalent USD & tokens within window & rigFilter
  const seatSpendMap = new Map();
  const registerSeatUsage = (seatId, usageObj) => {
    if (!seatId || !usageObj || typeof usageObj !== 'object') return;
    if (rigFilter !== 'all' && !seatInRigScope(rigFilter, seatId)) return;
    const w = getUsageForWindow(usageObj, safeWindow);
    const hasMeter = w.estUsd > 0 || w.totalTokens > 0 || (Number(usageObj.totalTokens) || 0) > 0;
    const prev = seatSpendMap.get(seatId);
    if (!prev || w.estUsd > prev.estUsd || w.totalTokens > prev.totalTokens) {
      seatSpendMap.set(seatId, {
        seatId,
        estUsd: w.estUsd,
        totalTokens: w.totalTokens,
        hasMeter
      });
    }
  };

  for (const a of (Array.isArray(agents) ? agents : [])) {
    if (a && a.id && a.usage) registerSeatUsage(a.id, a.usage);
  }
  if (seatUsage && typeof seatUsage === 'object') {
    for (const [sid, u] of Object.entries(seatUsage)) {
      registerSeatUsage(sid, u);
    }
  }

  let fleetApiEqUsdRaw = 0;
  let fleetTotalTokens = 0;
  for (const s of seatSpendMap.values()) {
    fleetApiEqUsdRaw += s.estUsd;
    fleetTotalTokens += s.totalTokens;
  }

  // 2. Collect deduplicated spans from ganttItems + openQueueItems within window & rig
  const seenItemIds = new Set();
  const spans = [];
  const ingestSpan = (raw, fromActiveQueue = false, orderIdx = 0) => {
    if (!raw || typeof raw !== 'object') return;
    const seatFrom = String(raw.from || raw.sourceSession || '').trim();
    const seatTo = String(raw.to || raw.destinationSession || '').trim();
    const execSeat = seatTo || seatFrom;
    const rigId = String(raw.rigId || rigFromSeat(seatTo) || rigFromSeat(seatFrom) || 'local').trim();
    if (!spanMatchesRig(rigFilter, rigId, seatFrom, seatTo)) return;

    const itemId = String(raw.qitemId || raw.id || '').trim();
    if (itemId && seenItemIds.has(itemId)) return;
    if (itemId) seenItemIds.add(itemId);

    const createdMs = toMs(raw.createdAt || raw.tsCreated || raw.ts);
    const claimedMs = toMs(raw.claimedAt);
    const endMs = toMs(raw.endAt || raw.tsUpdated || raw.updatedAt);
    const state = String(raw.state || '').toLowerCase();
    const isClosed = state === 'done' || state === 'closed' || state === 'accepted' || state === 'completed';

    if (!fromActiveQueue && isClosed && effectiveCutoffMs > 0) {
      const refEnd = endMs || claimedMs || createdMs;
      if (refEnd > 0 && refEnd < effectiveCutoffMs) return;
    }

    const rawSliceTag = raw.slice
      || (Array.isArray(raw.tags) ? (raw.tags.find(t => String(t).startsWith('slice:')) || '') : '')
      || raw.chain
      || '';
    const slice = cleanSliceName(rawSliceTag);
    if (!slice) return;

    const workStartMs = claimedMs || createdMs;
    const effectiveEndMs = endMs || (isClosed ? workStartMs : nowMs);
    let workMin = 10;
    if (workStartMs > 0 && effectiveEndMs >= workStartMs) {
      workMin = Math.max(1, Math.min(240, (effectiveEndMs - workStartMs) / 60_000));
    }

    spans.push({
      slice,
      explicitEpic: String(raw.epic || raw.mission || '').trim(),
      project: String(raw.project || '').trim(),
      rigId,
      execSeat,
      seatFrom,
      seatTo,
      state,
      isClosed,
      isBlocked: state === 'blocked',
      isQa: isQaSeat(execSeat),
      isOwnerOrOps: isOwnerOrOpsSeat(execSeat),
      fromActiveQueue,
      createdMs,
      claimedMs,
      endMs: effectiveEndMs,
      sortTs: createdMs || claimedMs || effectiveEndMs || orderIdx,
      orderIdx,
      workMin,
      summary: String(raw.summary || '').trim().slice(0, 140)
    });
  };

  let idxCounter = 0;
  for (const raw of (Array.isArray(ganttItems) ? ganttItems : [])) ingestSpan(raw, false, idxCounter++);
  for (const raw of (Array.isArray(openQueueItems) ? openQueueItems : [])) ingestSpan(raw, true, idxCounter++);

  // 3. Compute total weighted work per seat so each seat's spend is conserved across its spans
  const seatTotalWeight = new Map();
  for (const sp of spans) {
    if (!sp.execSeat) continue;
    seatTotalWeight.set(sp.execSeat, (seatTotalWeight.get(sp.execSeat) || 0) + sp.workMin);
  }

  for (const sp of spans) {
    const seatMeter = sp.execSeat ? seatSpendMap.get(sp.execSeat) : null;
    const totW = sp.execSeat ? (seatTotalWeight.get(sp.execSeat) || 0) : 0;
    if (seatMeter && seatMeter.hasMeter && totW > 0) {
      const share = sp.workMin / totW;
      sp.estUsd = seatMeter.estUsd * share;
      sp.tokens = Math.round(seatMeter.totalTokens * share);
      sp.hasMeter = true;
    } else {
      sp.estUsd = 0;
      sp.tokens = 0;
      sp.hasMeter = false;
    }
  }

  // 4. Group spans by slice and classify Build vs 1st-Pass QA vs QA Rework Tax
  const sliceMap = new Map();
  for (const sp of spans) {
    if (!sliceMap.has(sp.slice)) {
      sliceMap.set(sp.slice, {
        slice: sp.slice,
        explicitEpic: sp.explicitEpic,
        project: sp.project,
        rigId: sp.rigId,
        spans: [],
        seats: new Set(),
        doneCount: 0,
        openCount: 0,
        blockedCount: 0,
        inQaNow: false,
        latestTs: 0,
        latestSummary: ''
      });
    }
    const entry = sliceMap.get(sp.slice);
    if (!entry.explicitEpic && sp.explicitEpic) entry.explicitEpic = sp.explicitEpic;
    if (!entry.project && sp.project) entry.project = sp.project;
    if ((!entry.rigId || entry.rigId === 'local') && sp.rigId) entry.rigId = sp.rigId;
    entry.spans.push(sp);
    if (sp.execSeat) entry.seats.add(shortSeat(sp.execSeat));
    if (sp.isClosed) entry.doneCount += 1;
    else if (sp.isBlocked) entry.blockedCount += 1;
    else {
      entry.openCount += 1;
      if (sp.isQa) entry.inQaNow = true;
    }
    if (sp.sortTs >= entry.latestTs) {
      entry.latestTs = sp.sortTs;
      if (sp.summary) entry.latestSummary = sp.summary;
    }
  }

  const annotatedSlices = inferEpicGroups([...sliceMap.values()]);
  const sliceResults = [];
  const bySlice = {};

  for (const entry of annotatedSlices) {
    entry.spans.sort((a, b) => (a.sortTs - b.sortTs) || (a.orderIdx - b.orderIdx));
    const qaIndices = [];
    for (let i = 0; i < entry.spans.length; i++) {
      if (entry.spans[i].isQa) qaIndices.push(i);
    }

    const firstQaIdx = qaIndices.length > 0 ? qaIndices[0] : -1;
    const lastQaIdx = qaIndices.length > 0 ? qaIndices[qaIndices.length - 1] : -1;

    let buildUsdRaw = 0;
    let firstPassQaUsdRaw = 0;
    let qaTaxUsdRaw = 0;
    let totalTokens = 0;
    let workMinutesRaw = 0;
    let hasMeter = false;
    let postLastQaCoderFix = false;

    for (let i = 0; i < entry.spans.length; i++) {
      const sp = entry.spans[i];
      if (sp.hasMeter) hasMeter = true;
      totalTokens += sp.tokens;
      workMinutesRaw += sp.workMin;

      let bucket = 'build';
      if (firstQaIdx >= 0) {
        if (i < firstQaIdx) {
          bucket = 'build';
        } else if (i === firstQaIdx) {
          bucket = 'first_pass_qa';
        } else if (i <= lastQaIdx) {
          bucket = 'qa_tax';
        } else if (!sp.isOwnerOrOps) {
          bucket = 'qa_tax';
          postLastQaCoderFix = true;
        } else {
          bucket = 'build';
        }
      }

      if (bucket === 'first_pass_qa') firstPassQaUsdRaw += sp.estUsd;
      else if (bucket === 'qa_tax') qaTaxUsdRaw += sp.estUsd;
      else buildUsdRaw += sp.estUsd;
    }

    const totalUsdRaw = buildUsdRaw + firstPassQaUsdRaw + qaTaxUsdRaw;
    const qaRounds = qaIndices.length;
    const reworkLoops = Math.max(0, qaRounds - 1) + (postLastQaCoderFix ? 1 : 0);
    const status = entry.blockedCount > 0
      ? 'blocked'
      : (entry.openCount > 0 ? (entry.inQaNow ? 'in_qa' : 'active') : (entry.doneCount > 0 ? 'completed' : 'active'));
    const isRawQitem = /^q:qitem-/i.test(entry.slice);
    const displayTitle = isRawQitem && entry.latestSummary
      ? entry.latestSummary.slice(0, 68)
      : entry.slice;

    const sliceObj = {
      slice: entry.slice,
      displayTitle,
      epic: entry.epic || 'general',
      rigId: entry.rigId || 'local',
      status,
      hasMeter,
      totalUsd: roundUsd(totalUsdRaw),
      buildUsd: roundUsd(buildUsdRaw),
      firstPassQaUsd: roundUsd(firstPassQaUsdRaw),
      qaTaxUsd: roundUsd(qaTaxUsdRaw),
      qaTaxPct: totalUsdRaw > 0 ? Math.round((qaTaxUsdRaw / totalUsdRaw) * 100) : 0,
      _rawTotalUsd: totalUsdRaw,
      _rawBuildUsd: buildUsdRaw,
      _rawFirstPassQaUsd: firstPassQaUsdRaw,
      _rawQaTaxUsd: qaTaxUsdRaw,
      totalTokens,
      qaRounds,
      reworkLoops,
      passedFirstTry: qaRounds >= 1 && reworkLoops === 0 && !postLastQaCoderFix,
      spanCount: entry.spans.length,
      workMinutes: Math.round(workMinutesRaw),
      seats: [...entry.seats].slice(0, 6),
      latestSummary: entry.latestSummary
    };

    sliceResults.push(sliceObj);
    bySlice[sliceObj.slice] = sliceObj;
  }

  // 5. Roll up slices into Epics
  const epicMap = new Map();
  for (const s of sliceResults) {
    if (!epicMap.has(s.epic)) {
      epicMap.set(s.epic, {
        epic: s.epic,
        rigIds: new Set(),
        slices: [],
        completedCount: 0,
        activeCount: 0,
        blockedCount: 0,
        hasMeter: false,
        rawTotalUsd: 0,
        rawBuildUsd: 0,
        rawFirstPassQaUsd: 0,
        rawQaTaxUsd: 0,
        totalTokens: 0,
        qaRoundsTotal: 0,
        reworkLoopsTotal: 0,
        qaMeasuredSlicesCount: 0,
        firstPassSlicesCount: 0
      });
    }
    const ep = epicMap.get(s.epic);
    if (s.rigId) ep.rigIds.add(s.rigId);
    ep.slices.push(s);
    if (s.status === 'completed') ep.completedCount += 1;
    else if (s.status === 'blocked') ep.blockedCount += 1;
    else ep.activeCount += 1;
    if (s.hasMeter) ep.hasMeter = true;
    ep.rawTotalUsd += s._rawTotalUsd;
    ep.rawBuildUsd += s._rawBuildUsd;
    ep.rawFirstPassQaUsd += s._rawFirstPassQaUsd;
    ep.rawQaTaxUsd += s._rawQaTaxUsd;
    ep.totalTokens += s.totalTokens;
    ep.qaRoundsTotal += s.qaRounds;
    ep.reworkLoopsTotal += s.reworkLoops;
    if (s.qaRounds >= 1) {
      ep.qaMeasuredSlicesCount += 1;
      if (s.passedFirstTry) ep.firstPassSlicesCount += 1;
    }
  }

  const byEpic = {};
  const epics = [...epicMap.values()].map(ep => {
    const totalSlices = ep.slices.length;
    const progressPct = totalSlices > 0 ? Math.round((ep.completedCount / totalSlices) * 100) : 0;
    const cleanSlices = ep.slices
      .slice()
      .sort((a, b) => (b._rawTotalUsd - a._rawTotalUsd) || (b._rawQaTaxUsd - a._rawQaTaxUsd) || (b.reworkLoops - a.reworkLoops) || a.slice.localeCompare(b.slice))
      .map(({ _rawTotalUsd, _rawBuildUsd, _rawFirstPassQaUsd, _rawQaTaxUsd, ...pub }) => pub);
    const obj = {
      epic: ep.epic,
      rigIds: [...ep.rigIds],
      totalSlices,
      completedCount: ep.completedCount,
      activeCount: ep.activeCount,
      blockedCount: ep.blockedCount,
      progressPct,
      hasMeter: ep.hasMeter,
      totalUsd: roundUsd(ep.rawTotalUsd),
      buildUsd: roundUsd(ep.rawBuildUsd),
      firstPassQaUsd: roundUsd(ep.rawFirstPassQaUsd),
      qaTaxUsd: roundUsd(ep.rawQaTaxUsd),
      qaTaxPct: ep.rawTotalUsd > 0 ? Math.round((ep.rawQaTaxUsd / ep.rawTotalUsd) * 100) : 0,
      totalTokens: ep.totalTokens,
      qaRoundsTotal: ep.qaRoundsTotal,
      reworkLoopsTotal: ep.reworkLoopsTotal,
      qaMeasuredSlicesCount: ep.qaMeasuredSlicesCount,
      firstPassSlicesCount: ep.firstPassSlicesCount,
      firstPassRatePct: ep.qaMeasuredSlicesCount > 0 ? Math.round((ep.firstPassSlicesCount / ep.qaMeasuredSlicesCount) * 100) : null,
      avgUsdPerSlice: totalSlices > 0 && ep.hasMeter ? roundUsd(ep.rawTotalUsd / totalSlices) : null,
      slices: cleanSlices
    };
    byEpic[obj.epic] = obj;
    return obj;
  }).sort((a, b) => (b.totalUsd - a.totalUsd) || (b.qaTaxUsd - a.qaTaxUsd) || (b.totalSlices - a.totalSlices) || a.epic.localeCompare(b.epic));

  // Strip internal raw fields from bySlice map
  for (const key of Object.keys(bySlice)) {
    const { _rawTotalUsd, _rawBuildUsd, _rawFirstPassQaUsd, _rawQaTaxUsd, ...pub } = bySlice[key];
    bySlice[key] = pub;
  }

  let attributedUsdRaw = 0;
  let buildUsdRaw = 0;
  let firstPassQaUsdRaw = 0;
  let qaTaxUsdRaw = 0;
  let attributedTokens = 0;
  let qaMeasuredSlicesCount = 0;
  let firstPassSlicesCount = 0;
  let totalQaRounds = 0;
  let totalReworkLoops = 0;

  for (const s of sliceResults) {
    attributedUsdRaw += s._rawTotalUsd;
    buildUsdRaw += s._rawBuildUsd;
    firstPassQaUsdRaw += s._rawFirstPassQaUsd;
    qaTaxUsdRaw += s._rawQaTaxUsd;
    attributedTokens += s.totalTokens;
    totalQaRounds += s.qaRounds;
    totalReworkLoops += s.reworkLoops;
    if (s.qaRounds >= 1) {
      qaMeasuredSlicesCount += 1;
      if (s.passedFirstTry) firstPassSlicesCount += 1;
    }
  }

  const fleetApiEqUsd = roundUsd(fleetApiEqUsdRaw);
  const attributedUsd = roundUsd(attributedUsdRaw);
  const unattributedUsd = roundUsd(Math.max(0, fleetApiEqUsdRaw - attributedUsdRaw));
  const qaTaxUsd = roundUsd(qaTaxUsdRaw);
  const qaTaxPct = attributedUsdRaw > 0 ? Math.round((qaTaxUsdRaw / attributedUsdRaw) * 100) : 0;

  const mostExpensiveEpic = epics.length > 0 && epics[0].totalUsd > 0
    ? { epic: epics[0].epic, totalUsd: epics[0].totalUsd, qaTaxUsd: epics[0].qaTaxUsd, qaTaxPct: epics[0].qaTaxPct }
    : null;

  const taxSorted = Object.values(bySlice)
    .filter(s => s.qaTaxUsd > 0 || s.reworkLoops > 0)
    .sort((a, b) => (b.qaTaxUsd - a.qaTaxUsd) || (b.reworkLoops - a.reworkLoops));
  const highestTaxSlice = taxSorted.length > 0
    ? {
        slice: taxSorted[0].slice,
        displayTitle: taxSorted[0].displayTitle,
        epic: taxSorted[0].epic,
        totalUsd: taxSorted[0].totalUsd,
        qaTaxUsd: taxSorted[0].qaTaxUsd,
        qaTaxPct: taxSorted[0].qaTaxPct,
        qaRounds: taxSorted[0].qaRounds,
        reworkLoops: taxSorted[0].reworkLoops
      }
    : null;

  return {
    windowKey: safeWindow,
    attribution: 'weighted_spans',
    totals: {
      fleetApiEqUsd,
      attributedUsd,
      unattributedUsd,
      buildUsd: roundUsd(buildUsdRaw),
      firstPassQaUsd: roundUsd(firstPassQaUsdRaw),
      qaTaxUsd,
      qaTaxPct,
      totalTokens: attributedTokens,
      fleetTotalTokens,
      epicsCount: epics.length,
      slicesCount: sliceResults.length,
      qaMeasuredSlicesCount,
      firstPassSlicesCount,
      firstPassRatePct: qaMeasuredSlicesCount > 0 ? Math.round((firstPassSlicesCount / qaMeasuredSlicesCount) * 100) : null,
      totalQaRounds,
      totalReworkLoops,
      mostExpensiveEpic,
      highestTaxSlice
    },
    epics,
    byEpic,
    bySlice
  };
}
