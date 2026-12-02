import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  boundedMapSet,
  getModelPricing,
  ingestTranscriptLine,
  summarizeTranscriptState,
  priceWindowUsage,
  createUsageReader
} from '../openrig/lib/usage-reader.mjs';
import {
  extractTsFromQitemId,
  isGanttSystemNoise,
  buildGanttItems,
  computeHistoryStats,
  computeHistoryFingerprint
} from '../openrig/lib/history-builder.mjs';
import {
  parseAgentsDoc,
  createSeatGuidanceReader
} from '../openrig/lib/seat-guidance.mjs';
import {
  parseAllowedTmuxKeys,
  createTmuxDispatcher
} from '../openrig/lib/tmux-dispatcher.mjs';

test('usage-reader: boundedMapSet LRU eviction, model pricing, JSONL ingest and incremental file reader', async () => {
  const m = new Map();
  boundedMapSet(m, 'a', 1, 2);
  boundedMapSet(m, 'b', 2, 2);
  boundedMapSet(m, 'c', 3, 2);
  assert.deepEqual([...m.keys()], ['b', 'c']);

  assert.equal(getModelPricing('claude-opus-4').tier, 'Tier 3');
  assert.equal(getModelPricing('deepseek-v3').tier, 'Tier 1');

  const nowMs = Date.parse('2026-12-02T12:00:00.000Z');
  const state = { codexTotals: null, codexSamples: [], claudeByMsgId: new Map(), lastModel: null, firstTsMs: null, lastTsMs: null };
  ingestTranscriptLine(JSON.stringify({
    timestamp: new Date(nowMs - 3600_000).toISOString(),
    message: { id: 'm1', model: 'claude-sonnet-4', usage: { input_tokens: 1000, cache_read_input_tokens: 4000, output_tokens: 500 } }
  }), state);
  const sum = summarizeTranscriptState(state, nowMs);
  assert.equal(sum.source, 'claude_jsonl');
  assert.equal(sum.uncachedInputTokens, 1000);
  assert.equal(sum.cachedInputTokens, 4000);
  assert.equal(sum.outputTokens, 500);

  const priced = priceWindowUsage(sum, getModelPricing('claude-sonnet-4'));
  assert.equal(priced.cachedPct, 80);
  assert.ok(priced.estUsd > 0);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-usage-mod-'));
  try {
    const fp = path.join(tmpDir, 'session.jsonl');
    await fs.writeFile(fp, JSON.stringify({
      timestamp: new Date(nowMs - 60_000).toISOString(),
      type: 'event_msg',
      payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 5000, cached_input_tokens: 3000, output_tokens: 1000 } } }
    }) + '\n', 'utf8');
    const reader = createUsageReader();
    const rep = await reader.buildSeatUsageReport([
      { canonicalSessionName: 'dev-coder@core', model: 'gpt-5-codex', contextUsage: { transcriptPath: fp } }
    ]);
    assert.equal(rep.seatUsage['dev-coder@core'].source, 'codex_jsonl');
    assert.equal(rep.fleetUsageSummary.seatCount, 1);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('history-builder: extracts qitem timestamps, filters noise, builds chains and computes deterministic fingerprint', () => {
  assert.equal(extractTsFromQitemId('qitem-20261202143000-abcd1234'), '2026-12-02T14:30:00Z');
  assert.equal(extractTsFromQitemId('custom-id'), '');

  assert.equal(isGanttSystemNoise({ qitemId: 'qitem-opgate-123' }), true);
  assert.equal(isGanttSystemNoise({ qitemId: 'qitem-1', tags: ['slice:auth'] }), false);

  const queue = [
    { qitemId: 'qitem-opgate-1', sourceSession: 'op@kernel', destinationSession: 'dev-owner@core', tsCreated: '2026-12-02T10:00:00Z', state: 'done' },
    { qitemId: 'qitem-20261202100000-aa', sourceSession: 'dev-owner@core', destinationSession: 'dev-coder@core', tsCreated: '2026-12-02T10:00:00Z', closedAt: '2026-12-02T10:30:00Z', state: 'done', tags: ['slice:auth-v2'], summary: 'Implement auth' },
    { qitemId: 'qitem-20261202103000-bb', sourceSession: 'dev-coder@core', destinationSession: 'dev-check@core', tsCreated: '2026-12-02T10:30:00Z', closedAt: '2026-12-02T11:00:00Z', state: 'done', tags: ['slice:auth-v2'], summary: 'QA auth' }
  ];

  const items = buildGanttItems(queue);
  assert.equal(items.length, 2);
  assert.equal(items[0].chain, 'slice:auth-v2');

  const stats = computeHistoryStats(queue);
  assert.equal(stats.coderStats['dev-coder@core'].avgRounds, 1);
  assert.equal(stats.sliceStats['auth-v2'].turns, 2);
  assert.equal(computeHistoryFingerprint(queue), computeHistoryFingerprint(queue));
  assert.equal(computeHistoryFingerprint([]), 'empty');
});

test('seat-guidance: parses workspace AGENTS.md sections and reads decisions TSV files', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-guidance-mod-'));
  try {
    await fs.writeFile(path.join(tmpDir, 'AGENTS.md'), [
      '## dev-coder',
      'Обязанности:',
      '- Ship clean slices',
      'Границы:',
      '- Never force push'
    ].join('\n'), 'utf8');

    const decDir = path.join(tmpDir, 'decisions');
    await fs.mkdir(decDir, { recursive: true });
    await fs.writeFile(path.join(decDir, '2026-12-02.tsv'), [
      'время\tслайс\tрешение\tпричина\tдоказательство\tитог',
      '12:00\tauth-v2\tUse strict AAD\tSecurity audit\t521 pass\taccepted'
    ].join('\n'), 'utf8');

    const parsed = await parseAgentsDoc(path.join(tmpDir, 'AGENTS.md'));
    assert.deepEqual(parsed['dev-coder'].duties, ['Ship clean slices']);
    assert.deepEqual(parsed['dev-coder'].boundaries, ['Never force push']);

    const reader = createSeatGuidanceReader({ decisionsDir: decDir });
    const g = await reader.resolveSeatGuidance('dev-coder@core', { cwd: tmpDir, runtime: 'codex', model: 'gpt-5' });
    assert.deepEqual(g.duties, ['Ship clean slices']);
    assert.deepEqual(g.boundaries, ['Never force push']);

    const decs = await reader.readRecentDecisions(5, [{ canonicalSessionName: 'dev-coder@core', cwd: tmpDir }]);
    assert.equal(decs.length, 1);
    assert.equal(decs[0].slice, 'auth-v2');
    assert.equal(decs[0].decision, 'Use strict AAD');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('tmux-dispatcher: validates strict key allowlist and enforces read-only + bare-shell vetoes', async () => {
  assert.deepEqual(parseAllowedTmuxKeys('1 Enter'), ['1', 'Enter']);
  assert.equal(parseAllowedTmuxKeys('-t evil Enter'), null);
  assert.equal(parseAllowedTmuxKeys('0 Enter'), null);
  assert.deepEqual(parseAllowedTmuxKeys('C-c'), ['C-c']);

  const roDisp = createTmuxDispatcher({ readOnly: true });
  const roRes = await roDisp.dispatchRawCommand({ seat: 'dev-coder@core', cleanText: '/compact' });
  assert.equal(roRes.ok, false);
  assert.equal(roRes.statusCode, 403);
  assert.equal(roRes.code, 'READ_ONLY_MODE');

  const disp = createTmuxDispatcher({
    readOnly: false,
    defaultExecFn: async () => ({ ok: false, output: 'refusing: agent is running behind a wrapper' }),
    defaultCaptureScreenFn: async () => 'user@host:~/repo % '
  });
  const shellVeto = await disp.dispatchRawCommand({ seat: 'dev-coder@core', cleanText: '/compact' });
  assert.equal(shellVeto.ok, false);
  assert.equal(shellVeto.statusCode, 409);
  assert.match(shellVeto.error, /bare OS shell/);
});
