import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { stripAnsiAndRedact } from '../openrig/lib/ai-evaluator/redactor.mjs';
import { fetchSeatGitDiff } from '../openrig/lib/git-radar.mjs';
import { createUsageReader } from '../openrig/lib/usage-reader.mjs';
import { FleetResilienceService } from '../openrig/lib/resilience/index.mjs';
import { UniversalTmuxResilienceProvider } from '../openrig/lib/resilience/universal-tmux-provider.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

async function startLiveServer({ port, stateDir, extraArgs = [] }) {
  const child = spawn(process.execPath, [
    path.join(ROOT, 'openrig/server.mjs'),
    '--state-dir', stateDir,
    ...extraArgs
  ], {
    env: {
      ...process.env,
      PORT: String(port),
      RIGCOMMANDER_HOST: '127.0.0.1',
      RIGCOMMANDER_STATE_DIR: stateDir,
      RIGCOMMANDER_TMUX_SOCKET: 'nonexistent-test-sock-rc'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', d => { stdout += d.toString(); });
  child.stderr.on('data', d => { stderr += d.toString(); });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  let deckToken = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/`);
      if (res.ok) {
        const html = await res.text();
        const m = html.match(/<meta name="deck-token" content="([^"]+)">/);
        deckToken = m ? m[1] : '';
        if (deckToken) break;
      }
    } catch {}
    await new Promise(r => setTimeout(r, 80));
  }
  if (!deckToken) {
    child.kill('SIGKILL');
    throw new Error(`Live server failed to start on ${port}: ${stdout}\n${stderr}`);
  }
  return {
    baseUrl,
    deckToken,
    stop: async () => {
      if (!child.killed) child.kill('SIGTERM');
      await new Promise(resolve => {
        const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 1500);
        child.once('exit', () => { clearTimeout(t); resolve(); });
      });
    }
  };
}

test('Secret redactor masks AKIA, github_pat, JSON secrets, URI credentials, query tokens & orphan PEM tails', () => {
  const raw = [
    'AWS_KEY=AKIAIOSFODNN7EXAMPLE',
    'GH=github_pat_11ABCDEFGH0123456789_xyz9876543210',
    '{"password": "super-secret-value-123", "client_secret": "cs_9988776655"}',
    'postgres://admin:p4ssw0rd99@db.internal:5432/app',
    'https://cdn.example.com/file?token=secretTokenValue99&ok=1',
    'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7',
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/ABCDEFGHIJKLMN',
    '-----END RSA PRIVATE KEY-----'
  ].join('\n');

  const { text, redactionCount } = stripAnsiAndRedact(raw, { redactPaths: true });
  assert.ok(redactionCount >= 6, `Expected >= 6 redactions, got ${redactionCount}`);
  assert.equal(text.includes('AKIAIOSFODNN7EXAMPLE'), false);
  assert.equal(text.includes('github_pat_11ABCDEFGH'), false);
  assert.equal(text.includes('super-secret-value-123'), false);
  assert.equal(text.includes('cs_9988776655'), false);
  assert.equal(text.includes('p4ssw0rd99'), false);
  assert.equal(text.includes('secretTokenValue99'), false);
  assert.equal(text.includes('MIIEvQIBADAN'), false);
});

test('Whole-repo captureWorkspaceDiff strips sensitive .env file hunks even when file filter is empty', async () => {
  const diffOut = [
    'diff --git a/.env.local b/.env.local',
    '+++ b/.env.local',
    '+DB_PASSWORD=topsecretvalue123',
    'diff --git a/src/app.js b/src/app.js',
    '+++ b/src/app.js',
    '+export const ok = true;'
  ].join('\n');

  const res = await fetchSeatGitDiff({
    seatId: 'dev-coder@rig',
    cwd: '/tmp/fake-repo',
    file: '',
    execGitFn: async (_cwd, args) => {
      if (args[0] === 'rev-parse') return { ok: true, stdout: '/tmp/fake-repo\n' };
      if (args.includes('--stat')) return { ok: true, stdout: '2 files changed' };
      if (args.includes('--cached')) return { ok: true, stdout: '' };
      return { ok: true, stdout: diffOut };
    }
  });
  assert.equal(res.ok, true);
  assert.equal(res.diff.includes('topsecretvalue123'), false);
  assert.ok(res.diff.includes('Security Gate: sensitive secret/credential file'));
  assert.ok(res.diff.includes('export const ok = true;'));
});

test('Usage reader caps claudeByMsgId at 4000 without losing session totals and skips >256KB non-usage lines', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-usage-scale-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const logFile = path.join(dir, 'huge.jsonl');
  const lines = [];
  // 1. Huge 320KB non-usage tool-output line
  lines.push(JSON.stringify({ type: 'tool_result', data: 'x'.repeat(320 * 1024) }));
  // 2. 4,050 Claude usage messages (10 input + 5 output each)
  const baseTs = Date.now() - 10_000;
  for (let i = 0; i < 4050; i++) {
    lines.push(JSON.stringify({
      timestamp: new Date(baseTs + i).toISOString(),
      message: { id: `m-${i}`, model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5 } }
    }));
  }
  await fs.writeFile(logFile, lines.join('\n') + '\n', 'utf8');

  const cache = new Map();
  const { readTranscriptTokenUsage } = createUsageReader({ transcriptUsageCache: cache });
  const parsed = await readTranscriptTokenUsage(logFile);
  assert.ok(parsed);
  assert.equal(parsed.inputTokens, 40500, 'Evicted messages must still be preserved in exact session totals');
  assert.equal(parsed.outputTokens, 20250);
  assert.ok(cache.get(logFile).claudeByMsgId.size <= 4000, 'claudeByMsgId map must stay bounded at <= 4000');
});

test('FleetResilienceService observes and persists live manifests in Universal Mode (tmux without OpenRig)', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-uni-obs-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const prov = new UniversalTmuxResilienceProvider({
    execFileFn: async () => ({ stdout: '', stderr: '' })
  });
  const svc = new FleetResilienceService({ stateDir: dir, providers: [prov] });
  await svc.observeTelemetry({
    discoveryMode: 'universal',
    requestedRig: 'all',
    availableRigs: [],
    nodes: [
      { canonicalSessionName: 'claude-api@web', rigName: 'web', runtime: 'claude-code', cwd: '/work/web' }
    ]
  });
  const env = await svc.store.read();
  assert.ok(env && env.payload.rigs.length === 1, 'Universal mode seats must be persisted to resilience vault');
  assert.equal(env.payload.rigs[0].rigId, 'web');
});

test('Live HTTP server E2E: X-Deck-Token POST routes, evaluator/dry-run redaction, GET /pair interstitial, remote plugin setup 403 & manual HITL TOCTOU 409', async (t) => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-live-e2e-'));
  const port = 17440 + Math.floor(Math.random() * 4000);
  const srv = await startLiveServer({ port, stateDir });
  t.after(async () => {
    await srv.stop();
    await fs.rm(stateDir, { recursive: true, force: true });
  });

  const post = (pathname, body, headers = {}) => fetch(`${srv.baseUrl}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: srv.baseUrl,
      ...headers
    },
    body: JSON.stringify(body)
  });

  // 1. POST /api/evaluator/dry-run returns populated redactedCommand (fixes undefined bug)
  const dryRes = await post('/api/evaluator/dry-run', { command: 'curl -H "Authorization: Bearer secret1234567890" AKIAIOSFODNN7EXAMPLE' }, { 'X-Deck-Token': srv.deckToken });
  assert.equal(dryRes.status, 200);
  const dryJson = await dryRes.json();
  assert.equal(dryJson.ok, true);
  assert.equal(typeof dryJson.redactedCommand, 'string');
  assert.equal(dryJson.redactedCommand.includes('AKIAIOSFODNN7EXAMPLE'), false);
  assert.ok(dryJson.redactionCount >= 2);

  // 2. POST /api/shifts/rotate rejects without X-Deck-Token and succeeds with X-Deck-Token
  const rotNoTok = await post('/api/shifts/rotate', { nextLabel: 'Test Shift' });
  assert.equal(rotNoTok.status, 403);
  const rotOk = await post('/api/shifts/rotate', { nextLabel: 'Test Shift' }, { 'X-Deck-Token': srv.deckToken });
  assert.equal(rotOk.status, 200);
  assert.equal((await rotOk.json()).ok, true);

  // 3. Manual HITL TOCTOU: POST /api/send with mismatched expectedPromptHash returns 409 TOCTOU_PROMPT_DRIFT
  const driftRes = await post('/api/send', {
    seat: 'dev-check@core',
    type: 'key',
    text: '1 Enter',
    actionId: 'answer_prompt_option',
    expectedPromptHash: 'sha256:' + 'a'.repeat(64)
  }, { 'X-Deck-Token': srv.deckToken });
  assert.equal(driftRes.status, 409);
  const driftJson = await driftRes.json();
  assert.equal(driftJson.code, 'TOCTOU_PROMPT_DRIFT');

  // 4. GET /pair?code= renders non-mutating confirmation interstitial without burning one-time QR token
  const pubRes = await post('/api/remote/config', { publicUrl: 'https://test-host.tail1234.ts.net' }, { 'X-Deck-Token': srv.deckToken });
  assert.equal(pubRes.status, 200);
  const pubJson = await pubRes.json();
  const qrCode = new URL(pubJson.pairingUrl).searchParams.get('code');

  const getPair = await fetch(`${srv.baseUrl}/pair?code=${qrCode}`);
  assert.equal(getPair.status, 200);
  const pairHtml = await getPair.text();
  assert.ok(pairHtml.includes('method="POST"'), 'GET /pair must render POST confirmation form');
  assert.equal(getPair.headers.get('set-cookie'), null, 'GET /pair must NOT burn token or issue cookie');

  // Subsequent POST /pair with the same unburned QR token succeeds!
  const postPair = await fetch(`${srv.baseUrl}/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: qrCode })
  });
  assert.equal(postPair.status, 200);
  const sessionCookie = (postPair.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(sessionCookie.startsWith('rigcmd_session='));

  // 5. Paired remote session is blocked (403) from mutating /api/plugins/*/setup/*
  const remSetup = await fetch(`${srv.baseUrl}/api/plugins/rig-commander-pro/setup/vault`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://test-host.tail1234.ts.net',
      'X-Forwarded-For': '100.64.0.9',
      'X-Deck-Token': srv.deckToken,
      Cookie: sessionCookie
    },
    body: JSON.stringify({ type: 'webdav' })
  });
  assert.equal(remSetup.status, 403);
});
