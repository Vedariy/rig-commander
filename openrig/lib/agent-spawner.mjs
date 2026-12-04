/**
 * Safe Isolated Worktree + TMUX Agent Spawner (Zero-Dependency Native ESM).
 *
 * Allows operators in Universal tmux mode (or alongside OpenRig) to launch a new
 * AI coding agent inside a dedicated Git worktree + detached tmux session in 1 click.
 *
 * Security invariants:
 * - Strict runtime binary allowlist (NEVER executes arbitrary shell strings).
 * - Always invokes `execFile(..., argv, { shell: false })`.
 * - Rejects OpenRig-reserved session prefixes (`rig-*`, `openrig-*`) so standalone
 *   spawns never collide with OpenRig-managed seats.
 * - Honors `--tmux-socket` and `--tmux-session` allowlist boundaries.
 * - Creates sibling worktrees under `<repoParent>/.rig-worktrees/<repoName>/<slug>`
 *   so the main checkout never gains untracked directories.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  buildTmuxArgs,
  matchesTmuxSessionFilter,
  parseTmuxSessionFilter,
  sanitizeTmuxSocketName
} from './universal-discovery.mjs';

const execFileAsync = promisify(execFile);

export const SPAWNABLE_RUNTIMES = Object.freeze([
  Object.freeze({ id: 'claude-code', bin: 'claude', label: 'Claude Code' }),
  Object.freeze({ id: 'codex', bin: 'codex', label: 'Codex CLI' }),
  Object.freeze({ id: 'gemini-cli', bin: 'gemini', label: 'Gemini CLI' }),
  Object.freeze({ id: 'opencode', bin: 'opencode', label: 'OpenCode' }),
  Object.freeze({ id: 'cursor-agent', bin: 'cursor-agent', label: 'Cursor Agent' }),
  Object.freeze({ id: 'aider', bin: 'aider', label: 'Aider' }),
  Object.freeze({ id: 'goose', bin: 'goose', label: 'Goose' }),
  Object.freeze({ id: 'kimi', bin: 'kimi', label: 'Kimi Code' }),
  Object.freeze({ id: 'grok', bin: 'grok', label: 'Grok Build' }),
  Object.freeze({ id: 'devin', bin: 'devin', label: 'Devin CLI' }),
  Object.freeze({ id: 'pi', bin: 'pi', label: 'Pi' })
]);

const RUNTIME_BY_ID = new Map(SPAWNABLE_RUNTIMES.map((r) => [r.id, r]));
const OPENRIG_RESERVED_RE = /^(?:rig|openrig)-/i;
const SAFE_BRANCH_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,63}$/;
const SAFE_OPENRIG_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const SAFE_MEMBER_ID_RE = /^[a-z0-9][a-z0-9_-]{0,35}$/;

export const OPENRIG_EDGE_KINDS = Object.freeze([
  'delegates_to',
  'collaborates_with',
  'escalates_to',
  'can_observe',
  'spawned_by'
]);
const OPENRIG_EDGE_KIND_SET = new Set(OPENRIG_EDGE_KINDS);

export function sanitizeSlug(raw, fallback = 'task') {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .slice(0, 36);
  return clean || fallback;
}

function isSafeAbsPath(p) {
  return (
    typeof p === 'string' &&
    p.length > 0 &&
    p.length <= 512 &&
    path.isAbsolute(p) &&
    !/[\0\r\n]/.test(p)
  );
}

function shellQuote(arg) {
  const s = String(arg ?? '');
  return /^[a-zA-Z0-9._/:=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * Fast, zero-subprocess PATH lookup to detect which allowlisted CLI binaries exist locally.
 */
export function detectInstalledRuntimes({ envPath = process.env.PATH || '', fsMod = fs } = {}) {
  const dirs = String(envPath).split(path.delimiter).filter(Boolean);
  const installed = [];
  for (const rt of SPAWNABLE_RUNTIMES) {
    let found = false;
    for (const dir of dirs) {
      const full = path.join(dir, rt.bin);
      try {
        fsMod.accessSync(full, fs.constants.X_OK);
        found = true;
        break;
      } catch {
        // continue searching PATH
      }
    }
    if (found) installed.push(rt.id);
  }
  return installed;
}

/**
 * Pure planner & validator: builds exact git + tmux argv arrays and a human-readable
 * preview command without mutating disk or tmux.
 */
export function buildSpawnPlan({
  runtime = 'claude-code',
  repoPath = '',
  taskName = '',
  sessionName = '',
  createWorktree = true,
  tmuxSocket = '',
  tmuxSessionFilter = []
} = {}) {
  const rt = RUNTIME_BY_ID.get(String(runtime || '').trim());
  if (!rt) {
    return { ok: false, status: 400, error: 'Unsupported or non-allowlisted agent runtime.' };
  }

  const absRepo = String(repoPath || '').trim();
  if (!isSafeAbsPath(absRepo)) {
    return { ok: false, status: 400, error: 'Repository path must be an absolute directory path.' };
  }

  const slug = sanitizeSlug(taskName, `${rt.bin}-task`);
  const repoBase = sanitizeSlug(path.basename(absRepo), 'repo');
  const rawSession = sessionName ? sanitizeSlug(sessionName, slug) : `${rt.bin}-${slug}`;
  const finalSession = rawSession.slice(0, 42);

  if (!finalSession || OPENRIG_RESERVED_RE.test(finalSession)) {
    return { ok: false, status: 400, error: 'Session name cannot use OpenRig-reserved prefixes (rig- / openrig-).' };
  }

  const allowedSessions = parseTmuxSessionFilter(tmuxSessionFilter);
  if (allowedSessions.length > 0 && !matchesTmuxSessionFilter(finalSession, allowedSessions)) {
    return {
      ok: false,
      status: 403,
      error: `Session "${finalSession}" is outside the active --tmux-session allowlist (${allowedSessions.join(', ')}).`
    };
  }

  const cleanSocket = sanitizeTmuxSocketName(tmuxSocket);
  const wantWorktree = Boolean(createWorktree);
  const branchName = `agent/${slug}`;
  if (!SAFE_BRANCH_RE.test(branchName) || branchName.includes('..')) {
    return { ok: false, status: 400, error: 'Invalid generated git branch name.' };
  }

  const worktreeBase = path.join(path.dirname(absRepo), '.rig-worktrees', repoBase);
  const worktreePath = path.join(worktreeBase, slug);
  const targetCwd = wantWorktree ? worktreePath : absRepo;

  const gitArgs = wantWorktree
    ? ['-C', absRepo, 'worktree', 'add', '-b', branchName, worktreePath]
    : null;
  const tmuxArgs = buildTmuxArgs(cleanSocket, [
    'new-session', '-d', '-s', finalSession, '-c', targetCwd, rt.bin
  ]);
  const tmuxAttachCommand = cleanSocket
    ? `tmux -L ${cleanSocket} attach -t ${finalSession}`
    : `tmux attach -t ${finalSession}`;

  const previewParts = [];
  if (gitArgs) {
    previewParts.push(`git ${gitArgs.map(shellQuote).join(' ')}`);
  }
  previewParts.push(`tmux ${tmuxArgs.map(shellQuote).join(' ')}`);

  return {
    ok: true,
    runtime: rt.id,
    runtimeLabel: rt.label,
    bin: rt.bin,
    repoPath: absRepo,
    slug,
    sessionName: finalSession,
    createWorktree: wantWorktree,
    branch: wantWorktree ? branchName : '',
    worktreeBase: wantWorktree ? worktreeBase : '',
    worktreePath: wantWorktree ? worktreePath : '',
    targetCwd,
    tmuxSocket: cleanSocket,
    gitArgs,
    tmuxArgs,
    tmuxAttachCommand,
    previewCommand: previewParts.join(' && ')
  };
}

/**
 * Executes a validated spawn plan using `execFile(..., { shell: false })`.
 */
export async function spawnIsolatedAgent(params = {}, {
  execFileFn = execFileAsync,
  fsMod = fs,
  tmuxBin = 'tmux',
  gitBin = 'git'
} = {}) {
  const plan = buildSpawnPlan(params);
  if (!plan.ok) return plan;

  // Verify repoPath exists and is a directory
  let stat;
  try {
    stat = fsMod.statSync(plan.repoPath);
  } catch {
    return { ok: false, status: 400, error: `Directory not found: ${plan.repoPath}` };
  }
  if (!stat.isDirectory()) {
    return { ok: false, status: 400, error: `Not a directory: ${plan.repoPath}` };
  }

  let effectiveCwd = plan.targetCwd;
  let effectiveRepoRoot = plan.repoPath;
  let worktreeCreated = false;

  if (plan.createWorktree) {
    // Resolve canonical git top-level root first
    try {
      const { stdout } = await execFileFn(gitBin, ['-C', plan.repoPath, 'rev-parse', '--show-toplevel'], {
        timeout: 6000,
        maxBuffer: 256 * 1024,
        shell: false
      });
      const root = String(stdout || '').trim();
      if (isSafeAbsPath(root)) effectiveRepoRoot = root;
    } catch {
      return {
        ok: false,
        status: 400,
        error: 'Target directory is not a Git repository (disable isolated worktree to launch directly).'
      };
    }

    const repoBase = sanitizeSlug(path.basename(effectiveRepoRoot), 'repo');
    const wtBase = path.join(path.dirname(effectiveRepoRoot), '.rig-worktrees', repoBase);
    const wtPath = path.join(wtBase, plan.slug);
    if (fsMod.existsSync(wtPath)) {
      return {
        ok: false,
        status: 409,
        error: `Worktree path already exists: ${wtPath}. Choose a different task name.`
      };
    }
    fsMod.mkdirSync(wtBase, { recursive: true, mode: 0o750 });
    try {
      await execFileFn(gitBin, ['-C', effectiveRepoRoot, 'worktree', 'add', '-b', plan.branch, wtPath], {
        timeout: 15000,
        maxBuffer: 1024 * 1024,
        shell: false
      });
      worktreeCreated = true;
      effectiveCwd = wtPath;
    } catch (err) {
      const detail = String(err?.stderr || err?.message || 'git worktree add failed').trim().slice(0, 220);
      return { ok: false, status: 409, error: `Git worktree failed: ${detail}` };
    }
  }

  const finalTmuxArgs = buildTmuxArgs(plan.tmuxSocket, [
    'new-session', '-d', '-s', plan.sessionName, '-c', effectiveCwd, plan.bin
  ]);
  try {
    await execFileFn(tmuxBin, finalTmuxArgs, {
      timeout: 8000,
      maxBuffer: 512 * 1024,
      shell: false
    });
  } catch (err) {
    const detail = String(err?.stderr || err?.message || 'tmux new-session failed').trim().slice(0, 220);
    return {
      ok: false,
      status: /duplicate session/i.test(detail) ? 409 : 500,
      error: `tmux launch failed: ${detail}`,
      worktreeCreated,
      worktreePath: worktreeCreated ? effectiveCwd : ''
    };
  }

  return {
    ok: true,
    status: 201,
    sessionName: plan.sessionName,
    runtime: plan.runtime,
    runtimeLabel: plan.runtimeLabel,
    bin: plan.bin,
    repoRoot: effectiveRepoRoot,
    cwd: effectiveCwd,
    branch: worktreeCreated ? plan.branch : '',
    worktreeCreated,
    worktreePath: worktreeCreated ? effectiveCwd : '',
    tmuxSocket: plan.tmuxSocket,
    tmuxAttachCommand: plan.tmuxAttachCommand,
    previewCommand: plan.previewCommand
  };
}

/**
 * Pure planner & validator for adding a native OpenRig seat (`rig add`) with
 * role, startup instructions (`startup.actions`), and pod-local topology edges.
 */
export function buildOpenRigMemberPlan({
  rigId = '',
  rigName = '',
  podNamespace = 'dev',
  memberId = '',
  role = '',
  label = '',
  runtime = 'claude-code',
  repoPath = '',
  createWorktree = false,
  instructions = '',
  peerMemberId = '',
  edgeKind = 'delegates_to'
} = {}) {
  const cleanRigId = String(rigId || '').trim();
  const cleanRigName = String(rigName || cleanRigId).trim();
  if (!cleanRigId || !SAFE_OPENRIG_ID_RE.test(cleanRigId)) {
    return { ok: false, status: 400, error: 'Valid target OpenRig rigId is required.' };
  }
  const cleanPod = sanitizeSlug(podNamespace, '').replace(/\./g, '-');
  if (!cleanPod || !SAFE_MEMBER_ID_RE.test(cleanPod)) {
    return { ok: false, status: 400, error: 'Valid target pod namespace is required.' };
  }
  const cleanMemberId = sanitizeSlug(memberId, '').replace(/\./g, '-');
  if (!cleanMemberId || !SAFE_MEMBER_ID_RE.test(cleanMemberId)) {
    return { ok: false, status: 400, error: 'Member ID must contain lowercase letters, digits, hyphens, or underscores.' };
  }
  const rt = RUNTIME_BY_ID.get(String(runtime || '').trim());
  if (!rt) {
    return { ok: false, status: 400, error: 'Unsupported or non-allowlisted agent runtime.' };
  }

  const absRepo = String(repoPath || '').trim();
  const wantWorktree = Boolean(createWorktree);
  if (wantWorktree && !isSafeAbsPath(absRepo)) {
    return { ok: false, status: 400, error: 'Absolute repository path is required to create an isolated Git worktree.' };
  }
  if (absRepo && !isSafeAbsPath(absRepo)) {
    return { ok: false, status: 400, error: 'Working directory must be an absolute path.' };
  }

  const cleanRole = String(role || '').replace(/[\0\r\n]+/g, ' ').trim().slice(0, 180);
  const cleanLabel = String(label || '').replace(/[\0\r\n]+/g, ' ').trim().slice(0, 80);
  const cleanInstructions = String(instructions || '').replace(/\0/g, '').trim().slice(0, 2000);
  const cleanPeer = String(peerMemberId || '').trim();
  const cleanEdgeKind = String(edgeKind || 'delegates_to').trim();

  const edges = [];
  if (cleanPeer) {
    if (!SAFE_MEMBER_ID_RE.test(cleanPeer)) {
      return { ok: false, status: 400, error: 'Invalid pod-local peer member ID for topology edge.' };
    }
    if (cleanPeer === cleanMemberId) {
      return { ok: false, status: 400, error: 'Topology edge peer cannot be the same as the new member ID.' };
    }
    if (!OPENRIG_EDGE_KIND_SET.has(cleanEdgeKind)) {
      return {
        ok: false,
        status: 400,
        error: `Edge kind must be one of: ${OPENRIG_EDGE_KINDS.join(', ')}.`
      };
    }
    const reversed = cleanEdgeKind === 'escalates_to' || cleanEdgeKind === 'spawned_by';
    edges.push({
      from: reversed ? cleanMemberId : cleanPeer,
      to: reversed ? cleanPeer : cleanMemberId,
      kind: cleanEdgeKind
    });
  }

  const branchName = `agent/${cleanMemberId}`;
  const repoBase = absRepo ? sanitizeSlug(path.basename(absRepo), 'repo') : 'repo';
  const worktreeBase = wantWorktree && absRepo ? path.join(path.dirname(absRepo), '.rig-worktrees', repoBase) : '';
  const worktreePath = wantWorktree && worktreeBase ? path.join(worktreeBase, cleanMemberId) : '';
  const targetCwd = wantWorktree ? worktreePath : absRepo;

  const member = {
    id: cleanMemberId,
    runtime: rt.id
  };
  if (cleanLabel) member.label = cleanLabel;
  if (cleanRole) member.role = cleanRole;
  if (targetCwd) member.cwd = targetCwd;
  if (cleanInstructions) {
    member.startup = {
      actions: [
        {
          type: 'send_text',
          value: cleanInstructions,
          phase: 'after_ready',
          idempotent: false
        }
      ]
    };
  }

  const fragment = edges.length > 0 ? { member, edges } : { member };
  const gitArgs = wantWorktree && absRepo
    ? ['-C', absRepo, 'worktree', 'add', '-b', branchName, worktreePath]
    : null;
  const previewParts = [];
  if (gitArgs) {
    previewParts.push(`git ${gitArgs.map(shellQuote).join(' ')}`);
  }
  previewParts.push(`rig add ${shellQuote(cleanRigName)} ${shellQuote(cleanPod)} ./${cleanMemberId}.member.json --json`);

  return {
    ok: true,
    mode: 'openrig',
    rigId: cleanRigId,
    rigName: cleanRigName,
    podNamespace: cleanPod,
    memberId: cleanMemberId,
    logicalId: `${cleanPod}.${cleanMemberId}`,
    sessionName: `${cleanPod}-${cleanMemberId}@${cleanRigName}`,
    runtime: rt.id,
    runtimeLabel: rt.label,
    bin: rt.bin,
    repoPath: absRepo,
    createWorktree: wantWorktree,
    branch: wantWorktree ? branchName : '',
    worktreePath,
    targetCwd,
    member,
    edges,
    fragment,
    gitArgs,
    previewCommand: previewParts.join(' && ')
  };
}

/**
 * Adds a validated native OpenRig seat (with role, startup instructions & topology edges)
 * via the local OpenRig daemon HTTP API (`POST /api/rigs/:rigId/pods/:pod/members`).
 */
export async function spawnOpenRigMember(params = {}, {
  daemonUrl = 'http://127.0.0.1:7437',
  fetchFn = globalThis.fetch,
  execFileFn = execFileAsync,
  fsMod = fs,
  gitBin = 'git'
} = {}) {
  const plan = buildOpenRigMemberPlan(params);
  if (!plan.ok) return plan;

  let effectiveCwd = plan.targetCwd;
  let effectiveRepoRoot = plan.repoPath;
  let worktreeCreated = false;

  if (plan.createWorktree && plan.repoPath) {
    let stat;
    try {
      stat = fsMod.statSync(plan.repoPath);
    } catch {
      return { ok: false, status: 400, error: `Directory not found: ${plan.repoPath}` };
    }
    if (!stat.isDirectory()) {
      return { ok: false, status: 400, error: `Not a directory: ${plan.repoPath}` };
    }
    try {
      const { stdout } = await execFileFn(gitBin, ['-C', plan.repoPath, 'rev-parse', '--show-toplevel'], {
        timeout: 6000,
        maxBuffer: 256 * 1024,
        shell: false
      });
      const root = String(stdout || '').trim();
      if (isSafeAbsPath(root)) effectiveRepoRoot = root;
    } catch {
      return { ok: false, status: 400, error: 'Target directory is not a Git repository.' };
    }
    const repoBase = sanitizeSlug(path.basename(effectiveRepoRoot), 'repo');
    const wtBase = path.join(path.dirname(effectiveRepoRoot), '.rig-worktrees', repoBase);
    const wtPath = path.join(wtBase, plan.memberId);
    if (fsMod.existsSync(wtPath)) {
      return { ok: false, status: 409, error: `Worktree path already exists: ${wtPath}. Choose a different member ID.` };
    }
    fsMod.mkdirSync(wtBase, { recursive: true, mode: 0o750 });
    try {
      await execFileFn(gitBin, ['-C', effectiveRepoRoot, 'worktree', 'add', '-b', plan.branch, wtPath], {
        timeout: 15000,
        maxBuffer: 1024 * 1024,
        shell: false
      });
      worktreeCreated = true;
      effectiveCwd = wtPath;
    } catch (err) {
      const detail = String(err?.stderr || err?.message || 'git worktree add failed').trim().slice(0, 220);
      return { ok: false, status: 409, error: `Git worktree failed: ${detail}` };
    }
  }

  const memberPayload = { ...plan.member };
  if (effectiveCwd) memberPayload.cwd = effectiveCwd;
  const body = { member: memberPayload };
  if (plan.edges.length > 0) body.edges = plan.edges;

  const base = String(daemonUrl || 'http://127.0.0.1:7437').replace(/\/+$/, '');
  const endpoint = `${base}/api/rigs/${encodeURIComponent(plan.rigId)}/pods/${encodeURIComponent(plan.podNamespace)}/members`;

  let res;
  let data = {};
  try {
    res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout ? AbortSignal.timeout(60_000) : undefined
    });
    data = await res.json().catch(() => ({}));
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: `OpenRig daemon unreachable (${err?.message || 'network error'}).`,
      worktreeCreated,
      worktreePath: worktreeCreated ? effectiveCwd : ''
    };
  }

  if (!res.ok || data.ok === false) {
    const errMsg = Array.isArray(data.errors) && data.errors.length
      ? data.errors.join('; ')
      : (data.message || data.error || `OpenRig daemon HTTP ${res.status}`);
    return {
      ok: false,
      status: res.status >= 400 ? res.status : 400,
      code: data.code || 'openrig_add_failed',
      error: errMsg,
      worktreeCreated,
      worktreePath: worktreeCreated ? effectiveCwd : ''
    };
  }

  return {
    ok: true,
    status: 201,
    mode: 'openrig',
    rigId: plan.rigId,
    rigName: plan.rigName,
    podNamespace: plan.podNamespace,
    memberId: plan.memberId,
    logicalId: plan.logicalId,
    sessionName: data?.result?.node?.canonicalSessionName || plan.sessionName,
    runtime: plan.runtime,
    runtimeLabel: plan.runtimeLabel,
    cwd: effectiveCwd,
    branch: worktreeCreated ? plan.branch : '',
    worktreeCreated,
    worktreePath: worktreeCreated ? effectiveCwd : '',
    edges: plan.edges,
    previewCommand: plan.previewCommand,
    daemonResult: data?.result || data
  };
}
