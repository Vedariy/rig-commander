import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { detectLiveHitlPrompt } from '../assets/domain/prompt-parser.js';

const execFileAsync = promisify(execFile);

const AGENT_CMD_RE = /(claude|codex|aider|gemini|agy|pi|opencode|goose|devin|cursor-agent|kimi|grok|amp)/i;
const SPINNER_RE = /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]|(?:Thinking|Reasoning|Running|Working|Searching|Executing)\.{0,3}\s*$/im;

export function sanitizeIdPart(raw, fallback = 'seat') {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return clean || fallback;
}

export function isValidTmuxTarget(target) {
  return /^(%\d+|[a-zA-Z0-9._-]+:\d+\.\d+)$/.test(String(target || ''));
}

export function sanitizeTmuxSocketName(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9._-]+$/.test(s) ? s : '';
}

export function buildTmuxArgs(socketName, args = []) {
  const cleanSocket = sanitizeTmuxSocketName(socketName);
  const rest = Array.isArray(args) ? args : [];
  return cleanSocket ? ['-L', cleanSocket, ...rest] : rest;
}

export function parseTmuxSessionFilter(raw) {
  if (Array.isArray(raw)) {
    return raw.flatMap(item => parseTmuxSessionFilter(item));
  }
  const str = String(raw || '').trim();
  if (!str) return [];
  return str
    .split(',')
    .map(p => p.trim())
    .filter(p => p && /^[a-zA-Z0-9._*-]+$/.test(p));
}

export function matchesTmuxSessionFilter(sessionName, filterList = []) {
  if (!Array.isArray(filterList) || filterList.length === 0) return true;
  const target = String(sessionName || '').trim();
  if (!target) return false;
  return filterList.some((pattern) => {
    if (pattern.endsWith('*')) {
      return target.startsWith(pattern.slice(0, -1));
    }
    return target === pattern || target.startsWith(`${pattern}-`) || target.startsWith(`${pattern}_`) || target.startsWith(`${pattern}:`);
  });
}

export function inferContextWindow(model = '', runtime = '') {
  const m = String(model || '').toLowerCase();
  const r = String(runtime || '').toLowerCase();
  if (/gemini|glm/i.test(m) || r === 'gemini-cli' || r === 'agy') return 1_000_000;
  if (/sol|gpt-6/i.test(m)) return 475_000;
  if (/gpt-5|codex|o[134]/i.test(m)) return 272_000;
  if (/claude|sonnet|opus|haiku/i.test(m) || r.includes('claude')) return 200_000;
  if (/deepseek/i.test(m)) return 258_400;
  return 200_000;
}

export function inferRuntimeFromPane(pane) {
  const hay = `${pane.command || ''} ${pane.title || ''}`.toLowerCase();
  if (/claude/.test(hay)) return 'claude-code';
  if (/codex/.test(hay)) return 'codex';
  if (/gemini/.test(hay)) return 'gemini-cli';
  if (/\bagy\b/.test(hay)) return 'agy';
  if (/aider/.test(hay)) return 'aider';
  if (/opencode/.test(hay)) return 'opencode';
  if (/cursor-agent/.test(hay)) return 'cursor-agent';
  if (/goose/.test(hay)) return 'goose';
  if (/devin/.test(hay)) return 'devin';
  if (/\bkimi\b/.test(hay)) return 'kimi';
  if (/\bgrok\b/.test(hay)) return 'grok';
  if (/\bamp\b/.test(hay)) return 'amp';
  if (/\bpi\b/.test(hay)) return 'pi';
  if (AGENT_CMD_RE.test(hay)) return 'terminal';
  return null;
}

/**
 * Returns true if a tmux pane is already managed by an OpenRig rig session
 * so additive universal discovery never duplicates OpenRig seats.
 */
export function isOpenRigManagedTmuxPane(pane, openRigNodes = []) {
  if (!pane || typeof pane !== 'object') return false;
  const sess = String(pane.sessionName || '').trim();
  if (/^rig-/i.test(sess) || /^openrig-/i.test(sess)) return true;
  const target = String(pane.target || pane.paneId || '').trim();
  for (const n of Array.isArray(openRigNodes) ? openRigNodes : []) {
    if (!n || typeof n !== 'object') continue;
    const nodeSess = String(n.tmuxSession || n.sessionName || '').trim();
    const nodeTarget = String(n.tmuxTarget || n.paneId || '').trim();
    const canon = String(n.canonicalSessionName || '').trim();
    if (nodeSess && sess && nodeSess === sess) return true;
    if (nodeTarget && target && nodeTarget === target) return true;
    if (canon && sess && canon.replace(/@/g, '-') === sess) return true;
  }
  return false;
}

/**
 * Pure additive merger that folds standalone non-OpenRig local tmux agent panes
 * alongside existing OpenRig rigs without duplicating seatIds, rigs, or tmux targets.
 */
export function mergeAdditiveUniversalFleet({
  existingNodes = [],
  existingRigs = [],
  universal = null,
  rigKey = 'all'
} = {}) {
  const addedNodes = [];
  const addedRigs = [];
  const addedTmuxTargets = new Map();
  if (!universal || !Array.isArray(universal.nodes) || universal.nodes.length === 0) {
    return { addedNodes, addedRigs, addedTmuxTargets };
  }

  const seenNodeIds = new Set(
    (Array.isArray(existingNodes) ? existingNodes : [])
      .map(n => n && n.canonicalSessionName)
      .filter(Boolean)
  );
  const seenRigIds = new Set(
    (Array.isArray(existingRigs) ? existingRigs : [])
      .map(r => r && (r.id || r.rigId || r.name))
      .filter(Boolean)
  );
  const openRigCwds = new Set(
    (Array.isArray(existingNodes) ? existingNodes : [])
      .map(n => n && n.cwd)
      .filter(Boolean)
  );
  const uTargets = universal.tmuxTargets instanceof Map ? universal.tmuxTargets : new Map();

  for (const un of universal.nodes) {
    if (!un || !un.canonicalSessionName) continue;
    if (seenNodeIds.has(un.canonicalSessionName)) continue;
    if (un.readOnlyTranscript && un.cwd && openRigCwds.has(un.cwd)) continue;
    const tmuxTarget = uTargets.get(un.canonicalSessionName) || '';
    const inferredSession = typeof un.tmuxAttachCommand === 'string'
      ? (un.tmuxAttachCommand.match(/-t\s+(\S+)/)?.[1] || '')
      : '';
    if (isOpenRigManagedTmuxPane({ sessionName: inferredSession, target: tmuxTarget }, existingNodes)) {
      continue;
    }
    if (rigKey !== 'all' && un.rigId !== rigKey) continue;

    seenNodeIds.add(un.canonicalSessionName);
    addedNodes.push({
      ...un,
      discoverySource: 'universal-additive'
    });
    if (tmuxTarget && isValidTmuxTarget(tmuxTarget)) {
      addedTmuxTargets.set(un.canonicalSessionName, tmuxTarget);
    }
  }

  const addedRigSet = new Set(addedNodes.map(n => n.rigId).filter(Boolean));
  for (const uRig of (Array.isArray(universal.availableRigs) ? universal.availableRigs : [])) {
    const rId = uRig && (uRig.id || uRig.name);
    if (!rId || !addedRigSet.has(rId) || seenRigIds.has(rId)) continue;
    seenRigIds.add(rId);
    addedRigs.push({
      ...uRig,
      discoverySource: 'universal-additive'
    });
  }

  return { addedNodes, addedRigs, addedTmuxTargets };
}

/**
 * Parses `tmux list-panes -a -F "#{session_name}\t#{window_index}\t#{pane_index}\t#{pane_id}\t#{pane_current_command}\t#{pane_current_path}\t#{pane_title}\t#{pane_active}"`
 */
export function parseTmuxPaneLines(stdout) {
  if (!stdout || typeof stdout !== 'string') return [];
  const panes = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 6) continue;
    const [sessionName, winIdx, paneIdx, paneId, command, cwd, title = '', active = '0'] = parts;
    const target = isValidTmuxTarget(paneId) ? paneId : `${sessionName}:${winIdx}.${paneIdx}`;
    if (!isValidTmuxTarget(target)) continue;
    panes.push({
      sessionName: sessionName || 'tmux',
      winIdx: winIdx || '0',
      paneIdx: paneIdx || '0',
      paneId: paneId || target,
      target,
      command: command || '',
      cwd: cwd || '',
      title: title || '',
      active: active === '1'
    });
  }
  return panes;
}

/**
 * Classifies a universal tmux pane screen capture + transcript age into OpenRig-compatible activityState.
 */
export function detectUniversalPaneState(screenText = '', transcriptAgeMs = Infinity) {
  const hitl = detectLiveHitlPrompt(screenText);
  const tail = String(screenText || '').split(/\r?\n/).slice(-10).join('\n');

  if (hitl.blocked) {
    return {
      display: 'needs-input',
      needsInput: {
        count: 1,
        reason: hitl.reason || 'permission_prompt',
        commandPreview: hitl.commandPreview || ''
      }
    };
  }

  if (SPINNER_RE.test(tail) || (Number.isFinite(transcriptAgeMs) && transcriptAgeMs < 20_000)) {
    return {
      display: 'working',
      needsInput: { count: 0, reason: '' }
    };
  }

  return {
    display: 'idle',
    needsInput: { count: 0, reason: '' }
  };
}

/**
 * Reads lightweight head+tail metadata (cwd, model, last context tokens) from a Claude/Codex JSONL file.
 */
export async function inspectTranscriptMetadata(filePath, runtimeHint = '') {
  let fh = null;
  try {
    const stat = await fs.stat(filePath);
    fh = await fs.open(filePath, 'r');
    const headLen = Math.min(stat.size, 16 * 1024);
    const tailLen = Math.min(stat.size, 32 * 1024);
    const headBuf = Buffer.allocUnsafe(headLen);
    await fh.read(headBuf, 0, headLen, 0);

    let tailText = '';
    if (stat.size > headLen) {
      const tailBuf = Buffer.allocUnsafe(tailLen);
      await fh.read(tailBuf, 0, tailLen, Math.max(0, stat.size - tailLen));
      tailText = tailBuf.toString('utf-8');
    } else {
      tailText = headBuf.toString('utf-8');
    }

    const headText = headBuf.toString('utf-8');
    let cwd = '';
    let model = '';
    let firstTsMs = null;
    let lastContextTokens = null;
    let runtime = runtimeHint || 'terminal';

    for (const line of headText.split('\n')) {
      if (!line.trim().startsWith('{')) continue;
      try {
        const obj = JSON.parse(line);
        if (firstTsMs === null && typeof obj.timestamp === 'string') {
          const parsedTs = Date.parse(obj.timestamp);
          if (Number.isFinite(parsedTs)) firstTsMs = parsedTs;
        }
        if (!cwd && typeof obj.cwd === 'string') cwd = obj.cwd;
        if (!cwd && obj.payload && typeof obj.payload.cwd === 'string') cwd = obj.payload.cwd;
        if (!model && obj.message && typeof obj.message.model === 'string') model = obj.message.model;
        if (!model && obj.payload && typeof obj.payload.model === 'string') model = obj.payload.model;
        if (obj.type === 'session_meta' || obj.type === 'event_msg') runtime = 'codex';
        if (obj.type === 'assistant' && obj.message && obj.message.usage) runtime = 'claude-code';
      } catch {
        // ignore partial head line
      }
    }

    const tailLines = tailText.split('\n');
    for (let i = tailLines.length - 1; i >= 0; i--) {
      const line = tailLines[i].trim();
      if (!line.startsWith('{')) continue;
      try {
        const obj = JSON.parse(line);
        if (!cwd && typeof obj.cwd === 'string') cwd = obj.cwd;
        if (obj.type === 'assistant' && obj.message && obj.message.usage) {
          const u = obj.message.usage;
          if (!model && typeof obj.message.model === 'string') model = obj.message.model;
          const totalIn =
            (Number(u.input_tokens) || 0) +
            (Number(u.cache_creation_input_tokens) || 0) +
            (Number(u.cache_read_input_tokens) || 0);
          if (totalIn > 0 && lastContextTokens === null) {
            lastContextTokens = totalIn;
          }
          runtime = 'claude-code';
        } else if (obj.type === 'event_msg' && obj.payload && obj.payload.type === 'token_count') {
          const info = obj.payload.info || {};
          const lastU = info.last_token_usage || info.total_token_usage;
          if (lastU && lastContextTokens === null) {
            const inp = Number(lastU.input_tokens) || 0;
            if (inp > 0) lastContextTokens = inp;
          }
          if (!model && typeof obj.payload.model === 'string') model = obj.payload.model;
          runtime = 'codex';
        }
        if (model && lastContextTokens !== null && cwd) break;
      } catch {
        // ignore partial tail line
      }
    }

    const ctxWindow = inferContextWindow(model, runtime);
    const usedPercentage =
      typeof lastContextTokens === 'number' && ctxWindow > 0
        ? Math.min(100, Math.round((lastContextTokens / ctxWindow) * 100))
        : null;

    return {
      filePath,
      firstTsMs: firstTsMs || Math.max(0, stat.mtimeMs - 30 * 60_000),
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      runtime,
      cwd,
      model: model || (runtime === 'claude-code' ? 'claude-sonnet-4' : runtime === 'codex' ? 'codex' : 'terminal'),
      usedTokens: lastContextTokens,
      contextWindowSize: ctxWindow,
      usedPercentage
    };
  } catch {
    return null;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

async function collectJsonlFiles(dir, maxDepth, maxAgeMs, nowMs, out, depth = 0) {
  if (depth > maxDepth || out.length >= 80) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (out.length >= 80) break;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      await collectJsonlFiles(full, maxDepth, maxAgeMs, nowMs, out, depth + 1);
    } else if (ent.isFile() && ent.name.endsWith('.jsonl')) {
      try {
        const st = await fs.stat(full);
        if (nowMs - st.mtimeMs <= maxAgeMs && st.size > 0) {
          out.push({ filePath: full, mtimeMs: st.mtimeMs });
        }
      } catch {
        // skip unreadable
      }
    }
  }
}

/**
 * Scans ~/.claude/projects and ~/.codex/sessions for recent active JSONL transcripts.
 * Default window is 7 days so FinOps 24h/7d comparisons and Share Cards immediately populate
 * even if the user ran Claude Code or Codex yesterday.
 */
export async function discoverRecentTranscripts({
  claudeDir = path.join(os.homedir(), '.claude', 'projects'),
  codexDir = path.join(os.homedir(), '.codex', 'sessions'),
  maxAgeMs = 7 * 24 * 3600 * 1000,
  nowMs = Date.now(),
  limit = 16
} = {}) {
  const candidates = [];
  await Promise.all([
    collectJsonlFiles(claudeDir, 2, maxAgeMs, nowMs, candidates, 0).then(() => {}),
    collectJsonlFiles(codexDir, 4, maxAgeMs, nowMs, candidates, 0).then(() => {})
  ]);
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const top = candidates.slice(0, limit);
  const metas = await Promise.all(
    top.map(c => {
      const hint = c.filePath.startsWith(claudeDir) ? 'claude-code' : 'codex';
      return inspectTranscriptMetadata(c.filePath, hint);
    })
  );
  return metas.filter(Boolean);
}

/**
 * Discovers local AI coding agents via plain tmux panes + Claude Code / Codex JSONL transcripts.
 * Returns OpenRig-compatible { availableRigs, nodes, tmuxTargets } so the entire Ontology,
 * FinOps, HITL prompt parser, and Action Audit pipeline works identically without OpenRig!
 */
export async function discoverUniversalFleet({
  tmuxBin = 'tmux',
  tmuxSocket = '',
  tmuxSessionFilter = [],
  claudeDir = path.join(os.homedir(), '.claude', 'projects'),
  codexDir = path.join(os.homedir(), '.codex', 'sessions'),
  maxAgeMs = 7 * 24 * 3600 * 1000,
  nowMs = Date.now(),
  execTmux = null,
  readSessionLogs = true
} = {}) {
  const cleanSocket = sanitizeTmuxSocketName(tmuxSocket);
  const allowedSessions = parseTmuxSessionFilter(tmuxSessionFilter);
  let tmuxObserved = false;
  const runTmux = execTmux
    ? async (args) => { const out = await execTmux(buildTmuxArgs(cleanSocket, args)); tmuxObserved = true; return out; }
    : (async (args) => {
        try {
          const { stdout } = await execFileAsync(tmuxBin, buildTmuxArgs(cleanSocket, args), { timeout: 3000, maxBuffer: 2 * 1024 * 1024 });
          tmuxObserved = true; return stdout || '';
        } catch {
          return '';
        }
      });

  const [panesRaw, transcripts] = await Promise.all([
    runTmux([
      'list-panes', '-a', '-F',
      '#{session_name}\t#{window_index}\t#{pane_index}\t#{pane_id}\t#{pane_current_command}\t#{pane_current_path}\t#{pane_title}\t#{pane_active}'
    ]),
    readSessionLogs
      ? discoverRecentTranscripts({ claudeDir, codexDir, maxAgeMs, nowMs })
      : Promise.resolve([])
  ]);

  const panes = parseTmuxPaneLines(panesRaw).filter(p => matchesTmuxSessionFilter(p.sessionName, allowedSessions));
  const matchedTranscriptPaths = new Set();
  const nodes = [];
  const tmuxTargets = new Map();
  const usedSeatIds = new Set();
  const rigCounts = new Map();

  const registerRig = (rigName, isWorking) => {
    const cur = rigCounts.get(rigName) || { nodeCount: 0, runningCount: 0 };
    cur.nodeCount += 1;
    if (isWorking) cur.runningCount += 1;
    rigCounts.set(rigName, cur);
  };

  // 1. Match tmux panes running AI agents (or sharing CWD with an active Claude/Codex transcript)
  const matchedPanes = [];
  for (const pane of panes) {
    const inferredRuntime = inferRuntimeFromPane(pane);
    const matchingTr = transcripts.find(tr =>
      !matchedTranscriptPaths.has(tr.filePath) &&
      tr.cwd && pane.cwd &&
      (pane.cwd === tr.cwd || pane.cwd.startsWith(tr.cwd + path.sep) || tr.cwd.startsWith(pane.cwd + path.sep))
    );

    if (!inferredRuntime && !matchingTr) continue;
    if (matchingTr) matchedTranscriptPaths.add(matchingTr.filePath);

    const runtime = (matchingTr && matchingTr.runtime) || inferredRuntime || 'terminal';
    const rigName = sanitizeIdPart(path.basename(pane.cwd || pane.sessionName || 'local-tmux'), 'local-tmux');
    const cleanSess = sanitizeIdPart(pane.sessionName, 'pane');
    const baseSeat = (pane.winIdx === '0' && pane.paneIdx === '0')
      ? cleanSess.slice(0, 26)
      : sanitizeIdPart(`${cleanSess.slice(0, 20)}-${pane.winIdx}-${pane.paneIdx}`, 'pane');
    let seatId = `${baseSeat}@${rigName}`;
    let suffix = 2;
    while (usedSeatIds.has(seatId)) {
      seatId = `${baseSeat}-${suffix++}@${rigName}`;
    }
    usedSeatIds.add(seatId);
    matchedPanes.push({ pane, matchingTr, runtime, rigName, seatId });
  }

  // Bounded parallel capture-pane worker pool (prevents 30–50 pane serial subprocess stalls)
  const CAPTURE_CONCURRENCY = 5;
  const capturedScreens = new Array(matchedPanes.length).fill('');
  let captureIdx = 0;
  const captureWorker = async () => {
    while (captureIdx < matchedPanes.length) {
      const i = captureIdx++;
      capturedScreens[i] = await runTmux(['capture-pane', '-p', '-t', matchedPanes[i].pane.target, '-S', '-30']);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CAPTURE_CONCURRENCY, matchedPanes.length) }, captureWorker));

  for (let i = 0; i < matchedPanes.length; i++) {
    const { pane, matchingTr, runtime, rigName, seatId } = matchedPanes[i];
    const screenText = capturedScreens[i];
    const trAgeMs = matchingTr ? Math.max(0, nowMs - matchingTr.mtimeMs) : Infinity;
    const actState = detectUniversalPaneState(screenText, trAgeMs);
    const model = (matchingTr && matchingTr.model) || (runtime === 'claude-code' ? 'claude-sonnet-4' : runtime === 'codex' ? 'codex' : pane.command || 'terminal');

    tmuxTargets.set(seatId, pane.target);
    registerRig(rigName, actState.display === 'working');

    nodes.push({
      canonicalSessionName: seatId,
      rigId: rigName,
      runtime,
      nodeKind: 'agent',
      resolvedSpecName: `${runtime} (tmux)`,
      cwd: pane.cwd || rigName,
      model,
      modelObservation: { model },
      activityState: actState,
      assignedWorkCount: actState.display === 'working' ? 1 : 0,
      firstActivityAt: new Date(matchingTr ? matchingTr.firstTsMs : nowMs - 15 * 60_000).toISOString(),
      lastActivityAt: new Date(matchingTr ? matchingTr.mtimeMs : nowMs).toISOString(),
      tmuxAttachCommand: cleanSocket ? `tmux -L ${cleanSocket} attach -t ${pane.sessionName}` : `tmux attach -t ${pane.sessionName}`,
      contextUsage: matchingTr ? {
        usedPercentage: matchingTr.usedPercentage,
        usedTokens: matchingTr.usedTokens,
        contextWindowSize: matchingTr.contextWindowSize,
        transcriptPath: matchingTr.filePath,
        source: 'universal-jsonl',
        sampledAt: new Date(matchingTr.mtimeMs).toISOString()
      } : null
    });
  }

  // 2. Standalone recent Claude Code / Codex JSONL sessions (even when not inside tmux!)
  const seenStandaloneByDir = new Set();
  for (const tr of transcripts) {
    if (matchedTranscriptPaths.has(tr.filePath)) continue;
    // Without a live pane, an old transcript is history, not evidence of a live agent.
    const ageMs = Math.max(0, nowMs - tr.mtimeMs);
    if (ageMs > 5 * 60_000) continue;
    let rawRepo = tr.cwd ? path.basename(tr.cwd) : path.basename(path.dirname(tr.filePath));
    if (!tr.cwd && /^\d{2}$/.test(rawRepo)) {
      const parentMonth = path.basename(path.dirname(path.dirname(tr.filePath)));
      rawRepo = /^\d{2}$/.test(parentMonth) ? `${parentMonth}-${rawRepo}` : `day-${rawRepo}`;
    }
    const repoName = sanitizeIdPart(rawRepo, 'local');
    const dedupKey = `${tr.runtime}:${repoName}`;
    if (seenStandaloneByDir.has(dedupKey)) continue;
    seenStandaloneByDir.add(dedupKey);

    const rigName = tr.runtime === 'claude-code' ? 'claude-local' : 'codex-local';
    const baseSeat = sanitizeIdPart(`${tr.runtime === 'claude-code' ? 'claude' : 'codex'}-${repoName}`, 'session');
    let seatId = `${baseSeat}@${rigName}`;
    let suffix = 2;
    while (usedSeatIds.has(seatId)) {
      seatId = `${baseSeat}-${suffix++}@${rigName}`;
    }
    usedSeatIds.add(seatId);

    const isWorking = ageMs < 20_000;
    registerRig(rigName, isWorking);

    nodes.push({
      canonicalSessionName: seatId,
      rigId: rigName,
      runtime: tr.runtime,
      nodeKind: 'agent',
      hasLivePane: false,
      readOnlyTranscript: true,
      resolvedSpecName: `${tr.runtime} (JSONL)`,
      cwd: tr.cwd || repoName,
      model: tr.model,
      modelObservation: { model: tr.model },
      activityState: {
        display: isWorking ? 'working' : 'idle',
        needsInput: { count: 0, reason: '' }
      },
      assignedWorkCount: isWorking ? 1 : 0,
      firstActivityAt: new Date(tr.firstTsMs).toISOString(),
      lastActivityAt: new Date(tr.mtimeMs).toISOString(),
      tmuxAttachCommand: `ls -la ${tr.filePath}`,
      contextUsage: {
        usedPercentage: tr.usedPercentage,
        usedTokens: tr.usedTokens,
        contextWindowSize: tr.contextWindowSize,
        transcriptPath: tr.filePath,
        source: 'universal-jsonl',
        sampledAt: new Date(tr.mtimeMs).toISOString()
      }
    });
  }

  const availableRigs = Array.from(rigCounts.entries()).map(([name, c]) => ({
    id: name,
    name,
    status: c.runningCount > 0 ? 'running' : 'idle',
    nodeCount: c.nodeCount,
    runningCount: c.runningCount,
    activeCount: c.runningCount,
    hasWorkCount: c.runningCount
  }));

  return { availableRigs, nodes, tmuxTargets, observation: { status: tmuxObserved ? 'ok' : nodes.length ? 'ok' : 'unknown', source: tmuxObserved ? 'tmux' : nodes.length ? 'transcript' : 'unavailable', checkedAt: new Date(nowMs).toISOString() } };
}

/**
 * Synthesizes clean Task Gantt session bars for Universal Mode fleets (where no OpenRig queue exists)
 * so the Task Gantt view (G) and Share Card Mini Gantt show real local session timelines.
 */
export function buildUniversalGanttItems(nodes = [], nowMs = Date.now()) {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];
  const items = [];
  for (const n of nodes) {
    const seatId = n && n.canonicalSessionName;
    if (!seatId) continue;
    const endMs = Date.parse(n.lastActivityAt || '') || nowMs;
    const rawStart = Date.parse(n.firstActivityAt || '') || (endMs - 20 * 60_000);
    const startMs = Math.min(rawStart, endMs - 60_000);
    const isWorking = n.activityState && (n.activityState.display === 'working' || n.activityState.display === 'needs-input');
    const repoTag = sanitizeIdPart(path.basename(n.cwd || n.rigId || 'session'), 'session');
    items.push({
      id: `univ-${seatId}`,
      from: n.rigId || 'local',
      to: seatId,
      chain: `session:${repoTag}`,
      slice: `session:${repoTag}`,
      summary: `${n.model || n.runtime || 'agent'} · ${repoTag}`,
      state: isWorking ? 'in-progress' : 'done',
      createdAt: new Date(startMs).toISOString(),
      claimedAt: new Date(startMs).toISOString(),
      endAt: isWorking ? null : new Date(endMs).toISOString()
    });
  }
  return items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

function normalizeCwdKey(cwd) {
  const s = String(cwd || '').trim();
  if (!s || !path.isAbsolute(s)) return '';
  return s.replace(/\/+$/, '') || '/';
}

function inferExpectedJsonlRuntime(node) {
  const hay = [
    node?.detectedHarness,
    node?.detectedModel,
    node?.modelObservation?.model,
    node?.model,
    node?.harness
  ].filter(Boolean).join(' ').toLowerCase();
  if (!hay) return null; // unknown -> allow unambiguous Claude or Codex JSONL
  if (/(?:gemini|argon|neon|helium|antigravity|agy|devin|swe-2|aider|pi\b)/i.test(hay)) {
    return 'incompatible'; // never attach Claude/Codex JSONL to non-Claude/Codex harness
  }
  if (/(?:claude|opus|sonnet|haiku|anthropic)/i.test(hay)) return 'claude-code';
  if (/(?:codex|gpt-|o1|o3|o4)/i.test(hay)) return 'codex';
  return null;
}

/**
 * Pure `cwd`-based JSONL context fallback for `terminal`-runtime OpenRig seats
 * whose daemon reports unknown/missing `contextUsage` (Slice 31).
 *
 * Truthfulness & anti-collision guarantees:
 * - Never overwrites seats that already have a numeric `contextUsage.usedPercentage`.
 * - Never steals a `transcriptPath` already claimed by another seat.
 * - Never attaches Claude/Codex JSONL to incompatible harnesses (Gemini / Agy / Devin / Pi).
 * - If 2+ unmatched terminal seats share the exact same `(cwd, runtimeHint)` bucket,
 *   leaves them untouched (`unknown`) rather than guessing.
 */
export function enrichTerminalSeatContextFromTranscripts(
  nodes = [],
  transcripts = [],
  { nowMs = Date.now(), maxAgeMs = 24 * 3600_000 } = {}
) {
  if (!Array.isArray(nodes) || nodes.length === 0 || !Array.isArray(transcripts) || transcripts.length === 0) {
    return Array.isArray(nodes) ? nodes : [];
  }

  const claimedPaths = new Set();
  for (const n of nodes) {
    const p = n?.contextUsage?.transcriptPath;
    if (typeof p === 'string' && p.trim()) claimedPaths.add(p.trim());
  }

  // Identify eligible terminal seats lacking numeric contextUsage
  const eligibleIndices = [];
  const bucketCounts = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n || n.runtime !== 'terminal') continue;
    if (n.readOnlyTranscript || n.hasLivePane === false || n.intentionallyStopped === true) continue;
    if (typeof n.contextUsage?.usedPercentage === 'number' && Number.isFinite(n.contextUsage.usedPercentage)) continue;
    const cwdKey = normalizeCwdKey(n.cwd);
    if (!cwdKey) continue;
    const expectedRt = inferExpectedJsonlRuntime(n);
    if (expectedRt === 'incompatible') continue;
    const bucketKey = `${cwdKey}::${expectedRt || 'any'}`;
    bucketCounts.set(bucketKey, (bucketCounts.get(bucketKey) || 0) + 1);
    eligibleIndices.push({ idx: i, cwdKey, expectedRt, bucketKey });
  }

  if (eligibleIndices.length === 0) return nodes;

  const usableTranscripts = transcripts
    .filter(t => t && typeof t.filePath === 'string' && !claimedPaths.has(t.filePath)
      && typeof t.usedPercentage === 'number' && Number.isFinite(t.usedPercentage)
      && normalizeCwdKey(t.cwd)
      && (nowMs - (Number(t.mtimeMs) || 0)) <= maxAgeMs)
    .sort((a, b) => (Number(b.mtimeMs) || 0) - (Number(a.mtimeMs) || 0));

  if (usableTranscripts.length === 0) return nodes;

  const usedHere = new Set();
  const next = nodes.slice();

  for (const cand of eligibleIndices) {
    // Ambiguity guard: never guess when multiple unmatched seats share the same cwd+harness bucket
    if ((bucketCounts.get(cand.bucketKey) || 0) > 1) continue;
    const node = next[cand.idx];
    const startedMs = Date.parse(node.startedAt || node.sessionStartedAt || '') || 0;

    const matching = usableTranscripts.filter(t => {
      if (usedHere.has(t.filePath)) return false;
      if (normalizeCwdKey(t.cwd) !== cand.cwdKey) return false;
      if (cand.expectedRt && t.runtime !== cand.expectedRt) return false;
      return true;
    });
    if (matching.length === 0) continue;

    // Prefer transcript modified after session start (with 60s skew), else most recent in window
    const best = (startedMs > 0
      ? matching.find(t => (Number(t.mtimeMs) || 0) >= startedMs - 60_000)
      : null) || matching[0];
    if (!best) continue;

    usedHere.add(best.filePath);
    next[cand.idx] = {
      ...node,
      contextUsage: {
        ...(node.contextUsage || {}),
        status: 'estimated',
        source: 'cwd_jsonl_fallback',
        transcriptPath: best.filePath,
        usedTokens: best.usedTokens,
        contextWindowSize: best.contextWindowSize,
        usedPercentage: best.usedPercentage,
        observedAt: new Date(best.mtimeMs || nowMs).toISOString()
      }
    };
  }

  return next;
}

const TMUX_LIST_PANES_FMT = '#{session_name}\t#{window_index}\t#{pane_index}\t#{pane_id}\t#{pane_current_command}\t#{pane_current_path}\t#{pane_title}\t#{pane_active}';

/**
 * Zero-capture preflight inspection (`--list-panes`):
 * Lists which local tmux panes match the requested `--tmux-socket` and `--tmux-session`
 * filters WITHOUT calling `capture-pane`, reading `~/.claude` / `~/.codex`, writing files,
 * or starting an HTTP server. Never falls back to the default tmux socket when a named
 * `--tmux-socket` is absent.
 */
export async function listScopedTmuxPanes({
  tmuxSocket = '',
  tmuxSessions = '',
  tmuxBin = 'tmux',
  execFileFn = execFileAsync
} = {}) {
  const cleanSocket = sanitizeTmuxSocketName(tmuxSocket);
  const requestedSocketInvalid = Boolean(String(tmuxSocket || '').trim() && !cleanSocket);
  const sessionFilter = parseTmuxSessionFilter(tmuxSessions);

  if (requestedSocketInvalid) {
    return {
      ok: false,
      error: 'invalid_tmux_socket_name',
      socket: String(tmuxSocket || '').trim(),
      sessionFilter,
      serverRunning: false,
      matched: [],
      excludedCount: 0
    };
  }

  const args = buildTmuxArgs(cleanSocket, ['list-panes', '-a', '-F', TMUX_LIST_PANES_FMT]);
  let stdout = '';
  try {
    const res = await execFileFn(tmuxBin, args, { shell: false, timeout: 4000, maxBuffer: 512 * 1024 });
    stdout = String(res?.stdout || '');
  } catch {
    // Never fall back to the default socket when a specific socket has no running server!
    return {
      ok: true,
      socket: cleanSocket || 'default',
      sessionFilter,
      serverRunning: false,
      matched: [],
      excludedCount: 0
    };
  }

  const allPanes = parseTmuxPaneLines(stdout);
  const matched = [];
  let excludedCount = 0;

  for (const p of allPanes) {
    if (!matchesTmuxSessionFilter(p.sessionName, sessionFilter)) {
      excludedCount++;
      continue;
    }
    matched.push({
      target: p.target,
      sessionName: p.sessionName,
      windowPane: `${p.winIdx}.${p.paneIdx}`,
      command: p.command,
      runtime: inferRuntimeFromPane(p) || 'shell',
      cwd: p.cwd
    });
  }

  return {
    ok: true,
    socket: cleanSocket || 'default',
    sessionFilter,
    serverRunning: true,
    matched,
    excludedCount
  };
}

export function formatScopedTmuxPanesReport(report) {
  const sockDesc = report.socket === 'default' ? 'default tmux socket' : `isolated socket (-L ${report.socket})`;
  const filterDesc = report.sessionFilter?.length ? report.sessionFilter.join(', ') : 'all sessions on socket';
  const lines = [
    `💠 RigCommander Preflight (--list-panes) · 0 capture-pane · 0 disk writes · 0 network`,
    `   Scope:   ${sockDesc} | filter: ${filterDesc}`
  ];
  if (!report.ok) {
    lines.push(`   Result:  ERROR (${report.error})`);
    return lines.join('\n');
  }
  if (!report.serverRunning) {
    lines.push(`   Result:  0 panes (no tmux server running on ${sockDesc}; never falls back to default socket)`);
    if (report.socket && report.socket !== 'default') {
      lines.push(`   Tip:     If your agents run in regular tmux, retry without --tmux-socket ${report.socket}:`);
      lines.push(`            npx rig-commander --list-panes`);
    }
    return lines.join('\n');
  }
  lines.push(`   Result:  ${report.matched.length} visible pane(s), ${report.excludedCount} excluded by filter`);
  if (report.matched.length === 0 && report.socket && report.socket !== 'default') {
    lines.push(`   Tip:     Socket -L ${report.socket} has 0 matching panes (default tmux socket is isolated).`);
    lines.push(`            To inspect regular tmux sessions instead, run without --tmux-socket ${report.socket}.`);
  }
  if (report.matched.length > 0) {
    lines.push('   ------------------------------------------------------------------------');
    lines.push('   TARGET   SESSION             RUNTIME        COMMAND      WORKDIR');
    for (const m of report.matched) {
      const t = String(m.target).padEnd(8).slice(0, 8);
      const s = String(m.sessionName).padEnd(19).slice(0, 19);
      const r = String(m.runtime).padEnd(14).slice(0, 14);
      const c = String(m.command).padEnd(12).slice(0, 12);
      lines.push(`   ${t} ${s} ${r} ${c} ${m.cwd || ''}`);
    }
  }
  return lines.join('\n');
}
