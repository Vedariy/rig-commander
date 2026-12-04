/**
 * Incremental JSONL Transcript Token Usage Reader & FinOps Pricer.
 * Zero external dependencies — Node.js built-ins only.
 */
import fs from 'node:fs/promises';

export const MAX_TRANSCRIPT_CACHE = 100;

export function boundedMapSet(map, key, value, maxSize) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

export const MODEL_PRICING_PER_M = Object.freeze([
  { match: /opus/i, in: 15.0, cached: 1.5, out: 75.0, tier: 'Tier 3' },
  { match: /sonnet/i, in: 3.0, cached: 0.3, out: 15.0, tier: 'Tier 2' },
  { match: /haiku/i, in: 0.8, cached: 0.08, out: 4.0, tier: 'Tier 1' },
  { match: /gpt-6\.1-terra|terra|mini/i, in: 1.5, cached: 0.15, out: 6.0, tier: 'Tier 2' },
  { match: /gpt-6|gpt-5|codex|sol/i, in: 2.5, cached: 0.25, out: 15.0, tier: 'Tier 3' },
  { match: /glm|flash/i, in: 0.5, cached: 0.1, out: 2.0, tier: 'Tier 1' },
  { match: /deepseek|qwen/i, in: 0.28, cached: 0.03, out: 0.42, tier: 'Tier 1' }
]);

export function getModelPricing(modelName) {
  const m = String(modelName || '');
  return MODEL_PRICING_PER_M.find(p => p.match.test(m)) || { in: 2.0, cached: 0.2, out: 10.0, tier: 'Tier 2' };
}

export function parseLineTimestampMs(obj) {
  const raw = (obj && (obj.timestamp || (obj.payload && obj.payload.timestamp))) || null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw > 1e12 ? raw : raw * 1000;
  if (typeof raw === 'string' && raw) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

export function ingestTranscriptLine(line, state) {
  if (!line) return;
  if (!line.includes('token_count') && !line.includes('"usage"')) return;
  try {
    const obj = JSON.parse(line);
    const tsMs = parseLineTimestampMs(obj);
    if (tsMs) {
      if (!state.firstTsMs || tsMs < state.firstTsMs) state.firstTsMs = tsMs;
      if (!state.lastTsMs || tsMs > state.lastTsMs) state.lastTsMs = tsMs;
    }
    if (obj.type === 'event_msg' && obj.payload && obj.payload.type === 'token_count' && obj.payload.info && obj.payload.info.total_token_usage) {
      const tot = obj.payload.info.total_token_usage;
      state.codexTotals = tot;
      if (tsMs) {
        const sample = {
          t: tsMs,
          in: Number(tot.input_tokens) || 0,
          cached: Number(tot.cached_input_tokens) || 0,
          out: Number(tot.output_tokens) || 0
        };
        const samples = state.codexSamples;
        const prev = samples[samples.length - 1];
        if (!prev || tsMs - prev.t >= 300_000) {
          samples.push(sample);
          if (samples.length > 400) samples.shift();
        } else {
          samples[samples.length - 1] = sample;
        }
      }
    } else if (obj.message && obj.message.usage) {
      const msgId = obj.message.id || `line-${state.claudeByMsgId.size}`;
      if (obj.message.model) state.lastModel = obj.message.model;
      state.claudeByMsgId.set(msgId, { ...obj.message.usage, _tsMs: tsMs });
      // Bound map growth on multi-day shifts while preserving exact session totals
      if (state.claudeByMsgId.size > 4000) {
        const oldestKey = state.claudeByMsgId.keys().next().value;
        if (oldestKey !== undefined) {
          const evicted = state.claudeByMsgId.get(oldestKey);
          state.claudeByMsgId.delete(oldestKey);
          if (evicted) {
            if (!state.claudeEvictedTotals) state.claudeEvictedTotals = { uncached: 0, cached: 0, output: 0 };
            state.claudeEvictedTotals.uncached += (Number(evicted.input_tokens) || 0) + (Number(evicted.cache_creation_input_tokens) || 0);
            state.claudeEvictedTotals.cached += Number(evicted.cache_read_input_tokens) || 0;
            state.claudeEvictedTotals.output += Number(evicted.output_tokens) || 0;
          }
        }
      }
    }
  } catch {
    // ignore malformed JSONL line
  }
}

export function computeCodexWindowDelta(totals, samples, cutoffMs) {
  const curIn = Number(totals.input_tokens) || 0;
  const curCached = Number(totals.cached_input_tokens) || 0;
  const curOut = Number(totals.output_tokens) || 0;
  if (!Array.isArray(samples) || samples.length === 0) {
    const uncached = Math.max(0, curIn - curCached);
    return { inputTokens: curIn, uncachedInputTokens: uncached, cachedInputTokens: curCached, outputTokens: curOut, totalTokens: curIn + curOut };
  }
  const latest = samples[samples.length - 1];
  if (latest.t < cutoffMs) {
    return { inputTokens: 0, uncachedInputTokens: 0, cachedInputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }
  let base = null;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (samples[i].t < cutoffMs) {
      base = samples[i];
      break;
    }
  }
  const dIn = base ? Math.max(0, curIn - base.in) : curIn;
  const dCached = base ? Math.max(0, Math.min(dIn, curCached - base.cached)) : curCached;
  const dUncached = Math.max(0, dIn - dCached);
  const dOut = base ? Math.max(0, curOut - base.out) : curOut;
  return { inputTokens: dIn, uncachedInputTokens: dUncached, cachedInputTokens: dCached, outputTokens: dOut, totalTokens: dIn + dOut };
}

export function summarizeTranscriptState(state, nowMs = Date.now()) {
  const cut24h = nowMs - 86_400_000;
  const cut7d = nowMs - 7 * 86_400_000;
  const spanDays = (state.firstTsMs && state.lastTsMs && state.lastTsMs > state.firstTsMs)
    ? Math.max(1, Math.round(((state.lastTsMs - state.firstTsMs) / 86_400_000) * 10) / 10)
    : 1;

  if (state.codexTotals) {
    const totalInput = Number(state.codexTotals.input_tokens) || 0;
    const cachedInput = Number(state.codexTotals.cached_input_tokens) || 0;
    const uncachedInput = Math.max(0, totalInput - cachedInput);
    const output = Number(state.codexTotals.output_tokens) || 0;
    const sessionWin = { inputTokens: totalInput, uncachedInputTokens: uncachedInput, cachedInputTokens: cachedInput, outputTokens: output, totalTokens: totalInput + output };
    return {
      source: 'codex_jsonl',
      model: state.lastModel,
      ...sessionWin,
      spanDays,
      windows: {
        h24: computeCodexWindowDelta(state.codexTotals, state.codexSamples, cut24h),
        d7: computeCodexWindowDelta(state.codexTotals, state.codexSamples, cut7d),
        session: sessionWin
      }
    };
  }
  if (state.claudeByMsgId.size > 0 || state.claudeEvictedTotals) {
    const ev = state.claudeEvictedTotals || { uncached: 0, cached: 0, output: 0 };
    const sumClaude = (minTs) => {
      let uncachedInput = minTs === 0 ? ev.uncached : 0;
      let cachedInput = minTs === 0 ? ev.cached : 0;
      let output = minTs === 0 ? ev.output : 0;
      for (const u of state.claudeByMsgId.values()) {
        if (minTs > 0 && u._tsMs && u._tsMs < minTs) continue;
        uncachedInput += (Number(u.input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0);
        cachedInput += Number(u.cache_read_input_tokens) || 0;
        output += Number(u.output_tokens) || 0;
      }
      const totalInput = uncachedInput + cachedInput;
      return { inputTokens: totalInput, uncachedInputTokens: uncachedInput, cachedInputTokens: cachedInput, outputTokens: output, totalTokens: totalInput + output };
    };
    const sessionWin = sumClaude(0);
    return {
      source: 'claude_jsonl',
      model: state.lastModel,
      ...sessionWin,
      spanDays,
      windows: {
        h24: sumClaude(cut24h),
        d7: sumClaude(cut7d),
        session: sessionWin
      }
    };
  }
  return null;
}

export function priceWindowUsage(win, pricing) {
  const uncached = Number(win && win.uncachedInputTokens) || 0;
  const cached = Number(win && win.cachedInputTokens) || 0;
  const output = Number(win && win.outputTokens) || 0;
  const totalInput = uncached + cached;
  const totalTokens = totalInput + output;
  const cachedPct = totalInput > 0 ? Math.round((cached / totalInput) * 100) : 0;
  const estUsd = (uncached / 1e6) * pricing.in + (cached / 1e6) * pricing.cached + (output / 1e6) * pricing.out;
  return {
    inputTokens: totalInput,
    uncachedInputTokens: uncached,
    cachedInputTokens: cached,
    outputTokens: output,
    totalTokens,
    cachedPct,
    estUsd: Number(estUsd.toFixed(4))
  };
}

export function createUsageReader({ transcriptUsageCache = new Map(), maxCacheSize = MAX_TRANSCRIPT_CACHE } = {}) {
  async function readTranscriptTokenUsage(transcriptPath, nowMs = Date.now()) {
    if (!transcriptPath) return null;
    let fh = null;
    try {
      const stat = await fs.stat(transcriptPath);
      const cached = transcriptUsageCache.get(transcriptPath);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        return cached.data;
      }

      const canResume = Boolean(cached && stat.size >= cached.size && cached.offset <= stat.size);
      const state = canResume
        ? {
            codexTotals: cached.codexTotals,
            codexSamples: Array.isArray(cached.codexSamples) ? cached.codexSamples : [],
            claudeByMsgId: cached.claudeByMsgId,
            claudeEvictedTotals: cached.claudeEvictedTotals || null,
            lastModel: cached.lastModel,
            firstTsMs: cached.firstTsMs || null,
            lastTsMs: cached.lastTsMs || null
          }
        : {
            codexTotals: null,
            codexSamples: [],
            claudeByMsgId: new Map(),
            claudeEvictedTotals: null,
            lastModel: null,
            firstTsMs: null,
            lastTsMs: null
          };
      let readOffset = canResume ? cached.offset : 0;
      const bytesToRead = stat.size - readOffset;

      let tailLine = '';
      if (bytesToRead > 0) {
        const CHUNK_BYTES = 2 * 1024 * 1024;
        const MAX_JSONL_LINE_BYTES = 256 * 1024;
        fh = await fs.open(transcriptPath, 'r');
        const chunkBuf = Buffer.allocUnsafe(Math.min(bytesToRead, CHUNK_BYTES));
        let pos = readOffset;
        let remaining = bytesToRead;
        let remainder = Buffer.alloc(0);
        let skippingOversizedLine = false;

        while (remaining > 0) {
          const toRead = Math.min(remaining, chunkBuf.length);
          const { bytesRead } = await fh.read(chunkBuf, 0, toRead, pos);
          if (bytesRead <= 0) break;
          pos += bytesRead;
          remaining -= bytesRead;

          let slice = chunkBuf.subarray(0, bytesRead);
          if (skippingOversizedLine) {
            const nextNl = slice.indexOf(0x0a);
            if (nextNl === -1) {
              readOffset += bytesRead;
              continue;
            }
            readOffset += nextNl + 1;
            slice = slice.subarray(nextNl + 1);
            skippingOversizedLine = false;
            if (slice.length === 0) continue;
          }

          const combined = remainder.length > 0 ? Buffer.concat([remainder, slice]) : slice;
          const lastNl = combined.lastIndexOf(0x0a);
          if (lastNl !== -1) {
            const completeText = combined.subarray(0, lastNl + 1).toString('utf-8');
            for (const line of completeText.split('\n')) {
              if (line.length <= MAX_JSONL_LINE_BYTES || line.includes('"usage"') || line.includes('"token_count"')) {
                ingestTranscriptLine(line, state);
              }
            }
            readOffset += lastNl + 1;
            const after = combined.subarray(lastNl + 1);
            if (after.length > MAX_JSONL_LINE_BYTES && !after.includes('"usage"') && !after.includes('"token_count"')) {
              readOffset += after.length;
              remainder = Buffer.alloc(0);
              skippingOversizedLine = true;
            } else {
              remainder = Buffer.from(after);
            }
          } else if (combined.length > MAX_JSONL_LINE_BYTES && !combined.includes('"usage"') && !combined.includes('"token_count"')) {
            // Avoid O(N^2) Buffer.concat on giant base64 screenshot / DOM dump lines
            readOffset += combined.length;
            remainder = Buffer.alloc(0);
            skippingOversizedLine = true;
          } else {
            remainder = Buffer.from(combined);
          }
        }
        if (remainder.length > 0) {
          tailLine = remainder.toString('utf-8').trim();
        }
      }

      let data;
      if (tailLine && (tailLine.length <= 256 * 1024 || tailLine.includes('"usage"') || tailLine.includes('"token_count"'))) {
        const snapState = {
          codexTotals: state.codexTotals,
          codexSamples: state.codexSamples.slice(),
          claudeByMsgId: new Map(state.claudeByMsgId),
          claudeEvictedTotals: state.claudeEvictedTotals ? { ...state.claudeEvictedTotals } : null,
          lastModel: state.lastModel,
          firstTsMs: state.firstTsMs,
          lastTsMs: state.lastTsMs
        };
        ingestTranscriptLine(tailLine, snapState);
        data = summarizeTranscriptState(snapState, nowMs);
      } else {
        data = summarizeTranscriptState(state, nowMs);
      }

      boundedMapSet(transcriptUsageCache, transcriptPath, {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        offset: readOffset,
        codexTotals: state.codexTotals,
        codexSamples: state.codexSamples,
        claudeByMsgId: state.claudeByMsgId,
        claudeEvictedTotals: state.claudeEvictedTotals,
        lastModel: state.lastModel,
        firstTsMs: state.firstTsMs,
        lastTsMs: state.lastTsMs,
        data
      }, maxCacheSize);
      return data;
    } catch {
      return null;
    } finally {
      if (fh) await fh.close().catch(() => {});
    }
  }

  async function buildSeatUsageReport(nodes) {
    const seatUsage = {};
    let totalUncached = 0;
    let totalCached = 0;
    let totalOutput = 0;
    let totalUsd = 0;
    const fleetWinAcc = {
      h24: { uncached: 0, cached: 0, output: 0, usd: 0 },
      d7: { uncached: 0, cached: 0, output: 0, usd: 0 },
      session: { uncached: 0, cached: 0, output: 0, usd: 0 }
    };

    const inFlightByPath = new Map();
    const readDeduplicated = (p) => {
      if (!p) return Promise.resolve(null);
      let pr = inFlightByPath.get(p);
      if (!pr) {
        pr = readTranscriptTokenUsage(p);
        inFlightByPath.set(p, pr);
      }
      return pr;
    };

    const nodeList = Array.isArray(nodes) ? nodes : [];
    const parsedByIdx = new Array(nodeList.length).fill(null);
    let readCursor = 0;
    const IO_CONCURRENCY = 4;
    const ioWorker = async () => {
      while (readCursor < nodeList.length) {
        const idx = readCursor++;
        const tp = nodeList[idx]?.contextUsage?.transcriptPath;
        if (tp) parsedByIdx[idx] = await readDeduplicated(tp);
      }
    };
    await Promise.all(Array.from({ length: Math.min(IO_CONCURRENCY, nodeList.length) }, ioWorker));

    for (let idx = 0; idx < nodeList.length; idx++) {
      const node = nodeList[idx];
      const seatId = node.canonicalSessionName || node.logicalId;
      if (!seatId) continue;
      const cu = node.contextUsage || null;
      const parsed = parsedByIdx[idx];
      const modelName = (node.modelObservation && node.modelObservation.model) || node.model || (parsed && parsed.model) || '';
      const pricing = getModelPricing(modelName);

      let uncached = 0;
      let cached = 0;
      let output = 0;
      let source = 'none';
      let spanDays = 1;
      let rawWindows = null;

      if (parsed) {
        uncached = parsed.uncachedInputTokens;
        cached = parsed.cachedInputTokens;
        output = parsed.outputTokens;
        source = parsed.source;
        spanDays = parsed.spanDays || 1;
        rawWindows = parsed.windows || null;
      } else if (cu && (typeof cu.totalInputTokens === 'number' || typeof cu.totalOutputTokens === 'number')) {
        uncached = Number(cu.totalInputTokens) || 0;
        output = Number(cu.totalOutputTokens) || 0;
        source = 'daemon_ctx';
      } else {
        continue;
      }

      const sessionPriced = priceWindowUsage({ uncachedInputTokens: uncached, cachedInputTokens: cached, outputTokens: output }, pricing);
      const h24Priced = rawWindows ? priceWindowUsage(rawWindows.h24, pricing) : sessionPriced;
      const d7Priced = rawWindows ? priceWindowUsage(rawWindows.d7, pricing) : sessionPriced;

      const profStr = `${node.codexConfigProfile || ''} ${node.profile || ''}`.toLowerCase();
      const inferredBillingMode = /(payg|direct|api-key|metered)/i.test(profStr) ? 'payg' : 'sub';

      seatUsage[seatId] = {
        model: modelName || 'unknown',
        tier: pricing.tier,
        source,
        spanDays,
        inferredBillingMode,
        ...sessionPriced,
        windows: {
          h24: h24Priced,
          d7: d7Priced,
          session: sessionPriced
        }
      };

      totalUncached += uncached;
      totalCached += cached;
      totalOutput += output;
      totalUsd += sessionPriced.estUsd;
      for (const [wk, wObj] of [['h24', h24Priced], ['d7', d7Priced], ['session', sessionPriced]]) {
        fleetWinAcc[wk].uncached += wObj.uncachedInputTokens;
        fleetWinAcc[wk].cached += wObj.cachedInputTokens;
        fleetWinAcc[wk].output += wObj.outputTokens;
        fleetWinAcc[wk].usd += wObj.estUsd;
      }
    }

    const summarizeFleetWin = (a) => {
      const inp = a.uncached + a.cached;
      return {
        totalTokens: inp + a.output,
        totalInputTokens: inp,
        totalUncachedInputTokens: a.uncached,
        totalCachedInputTokens: a.cached,
        totalOutputTokens: a.output,
        cachedPct: inp > 0 ? Math.round((a.cached / inp) * 100) : 0,
        totalEstUsd: Number(a.usd.toFixed(2))
      };
    };

    const totalInput = totalUncached + totalCached;
    const fleetUsageSummary = {
      totalTokens: totalInput + totalOutput,
      totalInputTokens: totalInput,
      totalUncachedInputTokens: totalUncached,
      totalCachedInputTokens: totalCached,
      totalOutputTokens: totalOutput,
      cachedPct: totalInput > 0 ? Math.round((totalCached / totalInput) * 100) : 0,
      totalEstUsd: Number(totalUsd.toFixed(2)),
      seatCount: Object.keys(seatUsage).length,
      windows: {
        h24: summarizeFleetWin(fleetWinAcc.h24),
        d7: summarizeFleetWin(fleetWinAcc.d7),
        session: summarizeFleetWin(fleetWinAcc.session)
      }
    };

    return { seatUsage, fleetUsageSummary };
  }

  return { readTranscriptTokenUsage, buildSeatUsageReport };
}
