/**
 * ADR-0018 Port 1: UniversalTmuxResilienceProvider (Zero-Dependency Native ESM).
 *
 * Capability-negotiated ProcessRecoveryProvider for standalone non-OpenRig tmux
 * agent sessions (Claude Code, Codex, Gemini CLI, Aider, OpenCode, Goose, Devin, Agy, Pi).
 *
 * Safety invariants:
 * - Strict runtime binary allowlist (NEVER executes arbitrary shell strings).
 * - Always invokes `execFile(tmuxBin, argv, { shell: false })`.
 * - Honors `--tmux-socket` and `--tmux-session` isolation boundaries.
 * - Excludes OpenRig-managed `rig-*` / `openrig-*` sessions to avoid overlap with OpenRigResilienceProvider.
 * - Returns honest receipts (`restored` | `partial` | `failed` | `unknown`).
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { PolicyError } from './policy-gate.mjs';
import {
  normalizeRestoreReceipt,
  SAFE_RIG_NAME_RE,
  validateResilienceTarget
} from '../../assets/domain/resilience-model.js';
import {
  buildTmuxArgs,
  inferRuntimeFromPane,
  isValidTmuxTarget,
  matchesTmuxSessionFilter,
  parseTmuxPaneLines,
  parseTmuxSessionFilter,
  sanitizeIdPart,
  sanitizeTmuxSocketName
} from '../universal-discovery.mjs';

const runFile = promisify(execFile);

export const RUNTIME_LAUNCH_BINS = Object.freeze({
  'claude-code': 'claude',
  codex: 'codex',
  'gemini-cli': 'gemini',
  aider: 'aider',
  opencode: 'opencode',
  'cursor-agent': 'cursor-agent',
  goose: 'goose',
  devin: 'devin',
  kimi: 'kimi',
  grok: 'grok',
  amp: 'amp',
  agy: 'agy',
  pi: 'pi'
});

const BARE_SHELL_RE = /^(?:zsh|bash|sh|fish|dash|tcsh|csh|ksh|login|-zsh|-bash|-sh)$/i;
const OPENRIG_SESSION_RE = /^(?:rig|openrig)-/i;
const MAX_KNOWN_SESSIONS = 64;

function isSafeSessionName(name) {
  return typeof name === 'string' && SAFE_RIG_NAME_RE.test(name) && !OPENRIG_SESSION_RE.test(name);
}

function isSafeAbsDir(dir) {
  return typeof dir === 'string' && dir.length > 0 && dir.length <= 512 && path.isAbsolute(dir) && !/[\0\r\n]/.test(dir);
}

function quoteArg(arg) {
  return /[\s"']/.test(arg) ? JSON.stringify(arg) : arg;
}

export class UniversalTmuxResilienceProvider {
  id = 'universal-tmux';
  kind = 'terminal';
  capabilities = Object.freeze({
    daemonProbe: true,
    checkpoints: false,
    fleetRecover: true,
    unitRecover: true,
    planPreview: true,
    receiptPolling: false
  });

  constructor({
    execFileFn = runFile,
    tmuxBin = 'tmux',
    tmuxSocket = '',
    tmuxSessionFilter = [],
    knownSessions = []
  } = {}) {
    this.execFileFn = execFileFn;
    this.tmuxBin = tmuxBin;
    this.tmuxSocket = sanitizeTmuxSocketName(tmuxSocket);
    this.allowedSessions = parseTmuxSessionFilter(tmuxSessionFilter);
    this.knownSessions = new Map();
    for (const s of Array.isArray(knownSessions) ? knownSessions : []) {
      this._rememberSession(s);
    }
  }

  _rememberSession(entry) {
    if (!entry || typeof entry !== 'object') return;
    const seatId = String(entry.seatId || '').trim();
    const rigId = String(entry.rigId || '').trim();
    const sessionName = String(entry.sessionName || '').trim();
    const runtime = String(entry.runtime || '').trim();
    if (!seatId || !SAFE_RIG_NAME_RE.test(rigId) || !isSafeSessionName(sessionName)) return;
    if (!Object.prototype.hasOwnProperty.call(RUNTIME_LAUNCH_BINS, runtime)) return;
    const target = isValidTmuxTarget(entry.target) ? entry.target : '';
    const cwd = isSafeAbsDir(entry.cwd) ? entry.cwd : '';
    if (this.knownSessions.has(seatId)) this.knownSessions.delete(seatId);
    this.knownSessions.set(seatId, { seatId, rigId, sessionName, target, runtime, cwd });
    while (this.knownSessions.size > MAX_KNOWN_SESSIONS) {
      this.knownSessions.delete(this.knownSessions.keys().next().value);
    }
  }

  /**
   * Feeds standalone universal/additive nodes observed during live telemetry refresh
   * so Crash-Cart knows how to resurrect them if their agent exits to shell or tmux dies.
   */
  observeNodes(nodes = [], tmuxTargets = null) {
    const targetMap = tmuxTargets instanceof Map ? tmuxTargets : new Map();
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || n.readOnlyTranscript || n.hasLivePane === false) continue;
      const seatId = String(n.canonicalSessionName || '').trim();
      const rigId = String(n.rigId || seatId.split('@')[1] || '').trim();
      const runtime = String(n.runtime || '').trim();
      const attachCmd = String(n.tmuxAttachCommand || '');
      const sessionMatch = attachCmd.match(/-t\s+([A-Za-z0-9_.-]+)/);
      const sessionName = sessionMatch ? sessionMatch[1] : sanitizeIdPart(seatId.split('@')[0], '');
      const target = targetMap.get(seatId) || '';
      this._rememberSession({ seatId, rigId, sessionName, target, runtime, cwd: n.cwd || '' });
    }
  }

  runTmux(args, timeout = 8000) {
    const argv = buildTmuxArgs(this.tmuxSocket, args);
    return this.execFileFn(this.tmuxBin, argv, { timeout, maxBuffer: 1024 * 1024, shell: false });
  }

  async _listLivePanes() {
    const { stdout } = await this.runTmux([
      'list-panes', '-a', '-F',
      '#{session_name}\t#{window_index}\t#{pane_index}\t#{pane_id}\t#{pane_current_command}\t#{pane_current_path}\t#{pane_title}\t#{pane_active}'
    ]);
    return parseTmuxPaneLines(stdout)
      .filter(p => !OPENRIG_SESSION_RE.test(p.sessionName))
      .filter(p => matchesTmuxSessionFilter(p.sessionName, this.allowedSessions));
  }

  async probe() {
    let panes = [];
    let tmuxUp = true;
    try {
      panes = await this._listLivePanes();
    } catch (err) {
      const msg = `${err?.stderr || ''}\n${err?.stdout || ''}\n${err?.message || ''}`;
      if (/no server running|failed to connect|no such file/i.test(msg)) {
        tmuxUp = false;
      } else {
        throw new Error('tmux_probe_unavailable');
      }
    }

    // Update knownSessions with any newly observed standalone agent panes
    const panesByTarget = new Map();
    const panesBySession = new Map();
    for (const p of panes) {
      panesByTarget.set(p.target, p);
      if (!panesBySession.has(p.sessionName)) panesBySession.set(p.sessionName, []);
      panesBySession.get(p.sessionName).push(p);

      const rt = inferRuntimeFromPane(p);
      if (rt && Object.prototype.hasOwnProperty.call(RUNTIME_LAUNCH_BINS, rt)) {
        const rigId = sanitizeIdPart(path.basename(p.cwd || p.sessionName || 'local-tmux'), 'local-tmux');
        const baseSeat = (p.winIdx === '0' && p.paneIdx === '0')
          ? sanitizeIdPart(p.sessionName, 'pane').slice(0, 26)
          : sanitizeIdPart(`${p.sessionName.slice(0, 20)}-${p.winIdx}-${p.paneIdx}`, 'pane');
        const seatId = `${baseSeat}@${rigId}`;
        this._rememberSession({
          seatId,
          rigId,
          sessionName: p.sessionName,
          target: p.target,
          runtime: rt,
          cwd: p.cwd
        });
      }
    }

    if (!tmuxUp) {
      const offlineRigIds = [...new Set([...this.knownSessions.values()].map(s => s.rigId))];
      if (offlineRigIds.length === 0) {
        return { daemonUp: true, liveRigs: [], liveNodes: [] };
      }
      return {
        daemonUp: false,
        crashCart: { state: 'down' },
        liveRigs: offlineRigIds.map(rigId => ({ rigId, running: false })),
        liveNodes: []
      };
    }

    const rigOnlineMap = new Map();
    const liveNodes = [];
    for (const s of this.knownSessions.values()) {
      const pane = (s.target && panesByTarget.get(s.target)) ||
        (panesBySession.get(s.sessionName) || [])[0] ||
        null;
      if (pane) {
        s.target = pane.target;
        const curCmd = String(pane.command || '').trim();
        const inferred = inferRuntimeFromPane(pane);
        const shellExited = !inferred && BARE_SHELL_RE.test(curCmd);
        rigOnlineMap.set(s.rigId, true);
        liveNodes.push({
          canonicalSessionName: s.seatId,
          rigName: s.rigId,
          rigId: s.rigId,
          runtime: s.runtime,
          shellExited,
          state: shellExited ? 'exited' : 'running',
          tmuxTarget: pane.target,
          sessionName: s.sessionName
        });
      } else {
        if (!rigOnlineMap.has(s.rigId)) rigOnlineMap.set(s.rigId, false);
      }
    }

    const liveRigs = [...rigOnlineMap.entries()].map(([rigId, running]) => ({ rigId, running }));
    return { daemonUp: true, liveRigs, liveNodes };
  }

  async listCheckpoints() {
    return [];
  }

  async createCheckpoint() {
    throw new PolicyError(400, 'checkpoints_unsupported');
  }

  _buildStepsForRequest(request, livePanes = []) {
    if (!validateResilienceTarget({ providerId: this.id, scope: request.scope, target: request.target })) {
      throw new PolicyError(400, 'invalid_target');
    }
    const panesByTarget = new Map(livePanes.map(p => [p.target, p]));
    const panesBySession = new Map();
    for (const p of livePanes) {
      if (!panesBySession.has(p.sessionName)) panesBySession.set(p.sessionName, p);
    }

    let targets = [];
    if (request.scope === 'seat') {
      const found = this.knownSessions.get(request.target);
      if (!found) throw new PolicyError(400, 'seat_unavailable');
      targets = [found];
    } else if (request.scope === 'rig') {
      targets = [...this.knownSessions.values()].filter(s => s.rigId === request.target);
      if (!targets.length) throw new PolicyError(400, 'unknown_rig');
    } else {
      targets = [...this.knownSessions.values()];
    }

    const steps = [];
    for (const s of targets) {
      const bin = RUNTIME_LAUNCH_BINS[s.runtime];
      if (!bin) continue;
      const livePane = (s.target && panesByTarget.get(s.target)) || panesBySession.get(s.sessionName) || null;
      if (livePane) {
        const inferred = inferRuntimeFromPane(livePane);
        const shellExited = !inferred && BARE_SHELL_RE.test(String(livePane.command || '').trim());
        // Never type a binary name into an active running agent (even on single-seat scope).
        if (!shellExited) continue;
        steps.push({
          seatId: s.seatId,
          rigId: s.rigId,
          mode: 'send-keys',
          argv: ['send-keys', '-t', livePane.target, 'C-u', bin, 'Enter']
        });
      } else {
        const args = ['new-session', '-d', '-s', s.sessionName];
        if (isSafeAbsDir(s.cwd)) args.push('-c', s.cwd);
        args.push(bin);
        steps.push({
          seatId: s.seatId,
          rigId: s.rigId,
          mode: 'new-session',
          argv: args
        });
      }
    }
    return steps;
  }

  _formatStepsPreview(steps) {
    if (!steps.length) return this.tmuxSocket ? `tmux -L ${this.tmuxSocket} list-panes -a` : 'tmux list-panes -a';
    const prefix = this.tmuxSocket ? `${this.tmuxBin} -L ${this.tmuxSocket}` : this.tmuxBin;
    return steps
      .map(st => `${prefix} ${st.argv.map(quoteArg).join(' ')}`)
      .join(' && ');
  }

  commandPreview(request) {
    try {
      const steps = this._buildStepsForRequest(request, []);
      return this._formatStepsPreview(steps);
    } catch {
      return this.tmuxSocket ? `${this.tmuxBin} -L ${this.tmuxSocket} new-session -d` : `${this.tmuxBin} new-session -d`;
    }
  }

  async planRecover(request) {
    let livePanes = [];
    try { livePanes = await this._listLivePanes(); } catch {}
    const steps = this._buildStepsForRequest(request, livePanes);
    if (!steps.length) {
      throw new PolicyError(400, 'nothing_to_recover');
    }
    return {
      commandPreview: this._formatStepsPreview(steps),
      stepsCount: steps.length
    };
  }

  async executeRecover(request) {
    let livePanes = [];
    try { livePanes = await this._listLivePanes(); } catch {}
    let steps;
    try {
      steps = this._buildStepsForRequest(request, livePanes);
    } catch {
      return normalizeRestoreReceipt({ status: 'failed' });
    }
    if (!steps.length) {
      return normalizeRestoreReceipt({ status: 'failed' });
    }

    const seats = [];
    const rigStatusMap = new Map();
    for (const st of steps) {
      let ok = false;
      try {
        await this.runTmux(st.argv, 15_000);
        ok = true;
      } catch {
        ok = false;
      }
      const seatStatus = ok ? 'restored' : 'failed';
      seats.push({ seatId: st.seatId, status: seatStatus });
      const prev = rigStatusMap.get(st.rigId);
      if (!prev) rigStatusMap.set(st.rigId, seatStatus);
      else if (prev !== seatStatus) rigStatusMap.set(st.rigId, 'partial');
    }

    const rigs = [...rigStatusMap.entries()].map(([target, status]) => ({ target, status }));
    const allOk = seats.length > 0 && seats.every(s => s.status === 'restored');
    const allFail = seats.length > 0 && seats.every(s => s.status === 'failed');
    const overall = allOk ? 'restored' : (allFail ? 'failed' : 'partial');
    return normalizeRestoreReceipt({ status: overall, rigs, seats });
  }

  async getReceipt() {
    return normalizeRestoreReceipt({ status: 'unknown' });
  }
}
