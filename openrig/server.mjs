#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';

// Ensure child CLI tools using `#!/usr/bin/env node` (e.g. `rig`) find the active Node binary
// even when RigCommander is started via absolute nvm/homebrew path (launchd, systemd, IDE).
const ACTIVE_NODE_BIN_DIR = path.dirname(process.execPath);
if (ACTIVE_NODE_BIN_DIR && !(process.env.PATH || '').split(path.delimiter).includes(ACTIVE_NODE_BIN_DIR)) {
  process.env.PATH = process.env.PATH ? `${ACTIVE_NODE_BIN_DIR}${path.delimiter}${process.env.PATH}` : ACTIVE_NODE_BIN_DIR;
}
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { FleetIntelligenceEngine } from './lib/fleet-intelligence/index.mjs';
import { ActionAuditLog, extractSeatBaseline } from './lib/action-audit.mjs';
import {
  discoverUniversalFleet,
  discoverRecentTranscripts,
  enrichTerminalSeatContextFromTranscripts,
  buildUniversalGanttItems,
  mergeAdditiveUniversalFleet,
  isValidTmuxTarget,
  buildTmuxArgs,
  sanitizeTmuxSocketName,
  parseTmuxSessionFilter,
  matchesTmuxSessionFilter
} from './lib/universal-discovery.mjs';
import { BudgetCircuitBreaker } from './lib/circuit-breaker.mjs';
import {
  TelegramHitlBridge,
  formatTelegramShiftSummary,
  formatTelegramEpicsSummary,
  formatTelegramFinopsSummary
} from './lib/telegram-bridge.mjs';
import { computeEpicSliceFinOps } from './assets/domain/finops.js';
import { buildShiftDigest, computeEpicShiftHistory, compareShiftRecords } from './assets/domain/shift-digest.js';
import { RemoteAccessGuard, buildLiveManifest, detectTailscaleServeUrl } from './lib/remote-access.mjs';
import { SelfUpdater, RESTART_FOR_UPDATE_EXIT_CODE, readInstalledVersion } from './lib/self-update.mjs';
import { AiEvaluatorService } from './lib/ai-evaluator/index.mjs';
import { ServerIdempotencyCache, buildSeatSendKey } from './assets/domain/action-guard.js';
import {
  SPAWNABLE_RUNTIMES,
  OPENRIG_EDGE_KINDS,
  detectInstalledRuntimes,
  buildSpawnPlan,
  spawnIsolatedAgent,
  buildOpenRigMemberPlan,
  spawnOpenRigMember
} from './lib/agent-spawner.mjs';
import { isPiHarness } from './assets/ontology/actions.js';
import { detectLiveHitlPrompt, detectTerminalIdleAtPrompt, classifyTerminalScreen, hasDirtyTerminalInputBox } from './assets/domain/prompt-parser.js';
import {
  extractItemContextMeta,
  extractContextArtifacts,
  buildSharedContextGraph,
  matchRelatedDecisions
} from './assets/domain/context-lineage.js';
import { collectFleetGitRadar } from './lib/git-radar.mjs';
import { ShiftHistoryStore } from './lib/shift-history.mjs';
import { ShiftLedgerStore } from './lib/shift-ledger.mjs';
import { SsePushHub, formatSseFrame } from './lib/sse-hub.mjs';
import { SafePlaybookEngine } from './lib/playbook-engine.mjs';
import { AutoConsentEngine, deriveSeatSessionEpoch, computePromptHash } from './lib/auto-consent-engine.mjs';
import { stripAnsiAndRedact } from './lib/ai-evaluator/redactor.mjs';
import { FleetResilienceService } from './lib/resilience/index.mjs';
import { OpenRigResilienceProvider } from './lib/resilience/openrig-provider.mjs';
import { UniversalTmuxResilienceProvider } from './lib/resilience/universal-tmux-provider.mjs';
import { LocalServiceResilienceProvider } from './lib/resilience/local-service-provider.mjs';
import { SyncFolderVaultAdapter } from './lib/resilience/sync-folder-vault.mjs';
import { registerResilienceRoutes } from './lib/routes/resilience.mjs';
import { registerTelemetryRoutes } from './lib/routes/telemetry.mjs';
import { registerGuardrailRoutes } from './lib/routes/guardrails.mjs';
import { registerPlaybookRoutes } from './lib/routes/playbooks.mjs';
import { registerAutoConsentRoutes } from './lib/routes/auto-consent.mjs';
import { registerGitShiftRoutes } from './lib/routes/git-shift.mjs';
import { boundedMapSet, getModelPricing, createUsageReader } from './lib/usage-reader.mjs';
import { EMPTY_HISTORY, extractTsFromQitemId, isGanttSystemNoise, buildGanttItems, computeHistoryStats, computeHistoryFingerprint } from './lib/history-builder.mjs';
import { createSeatGuidanceReader } from './lib/seat-guidance.mjs';
import { sleepMs, parseAllowedTmuxKeys, createTmuxDispatcher } from './lib/tmux-dispatcher.mjs';
import { ControlPlaneProbe, recordProbeLatency, probeControlPlane } from './lib/control-plane-probe.mjs';
import { discoverSwarmFleets } from './lib/swarm-discovery.mjs';
import { ProviderDriftGuard } from './lib/provider-drift-guard.mjs';
import { createPluginHost } from './lib/plugin-host.mjs';

function resolveReadOnlyMode(env = process.env, argv = process.argv) {
  const rawEnv = String((env && env.RIGCOMMANDER_READ_ONLY) || '').trim().toLowerCase();
  return rawEnv === '1' || rawEnv === 'true' || (Array.isArray(argv) && argv.includes('--read-only'));
}

function resolveNoSessionLogsMode(env = process.env, argv = process.argv) {
  const rawEnv = String((env && env.RIGCOMMANDER_NO_SESSION_LOGS) || '').trim().toLowerCase();
  return rawEnv === '1' || rawEnv === 'true' || (Array.isArray(argv) && argv.includes('--no-session-logs'));
}

function resolveRedactLiveCapture(env = process.env, argv = process.argv) {
  const rawEnv = String((env && env.RIGCOMMANDER_RAW_CAPTURE) || '').trim().toLowerCase();
  const rawOptOut = rawEnv === '1' || rawEnv === 'true' || (Array.isArray(argv) && argv.includes('--raw-capture'));
  return !rawOptOut;
}

function redactLiveCaptureScreen(rawScreen, { enabled = true } = {}) {
  const text = typeof rawScreen === 'string' ? rawScreen : '';
  if (!enabled || !text) return text;
  // Mask API keys, Bearer/JWT tokens, PEM blocks, .env secrets & SSH host IPs before sending
  // over /api/capture or /api/capture/stream SSE, while keeping local paths readable for the operator.
  return stripAnsiAndRedact(text, { redactPaths: false }).text;
}

function resolveTmuxSocket(env = process.env, argv = process.argv) {
  let raw = String((env && env.RIGCOMMANDER_TMUX_SOCKET) || '').trim();
  if (Array.isArray(argv)) {
    const idx = argv.findIndex(a => a === '--tmux-socket');
    if (idx !== -1 && argv[idx + 1]) raw = String(argv[idx + 1]).trim();
  }
  return sanitizeTmuxSocketName(raw);
}

function resolveTmuxSessionFilter(env = process.env, argv = process.argv) {
  let raw = String((env && env.RIGCOMMANDER_TMUX_SESSIONS) || '').trim();
  if (Array.isArray(argv)) {
    const idx = argv.findIndex(a => a === '--tmux-session' || a === '--tmux-sessions');
    if (idx !== -1 && argv[idx + 1]) raw = String(argv[idx + 1]).trim();
  }
  return parseTmuxSessionFilter(raw);
}

function isSeatAllowedByTmuxFilter(seatId, { filterList = TMUX_SESSION_FILTER, knownTargets = universalTmuxTargets } = {}) {
  if (!Array.isArray(filterList) || filterList.length === 0) return true;
  const s = String(seatId || '').trim();
  if (!s) return false;
  if (knownTargets && knownTargets.has(s)) return true;
  const base = s.split('@')[0];
  return matchesTmuxSessionFilter(base, filterList);
}

const READ_ONLY_MODE = resolveReadOnlyMode();
const NO_SESSION_LOGS_MODE = resolveNoSessionLogsMode();
const REDACT_LIVE_CAPTURE = resolveRedactLiveCapture();
const TMUX_SOCKET = resolveTmuxSocket();
const TMUX_SESSION_FILTER = resolveTmuxSessionFilter();
const _stateDirArgIdx = process.argv.indexOf('--state-dir');
const resolvedStateDir = (_stateDirArgIdx >= 0 && process.argv[_stateDirArgIdx + 1])
  ? String(process.argv[_stateDirArgIdx + 1]).trim()
  : (process.env.RIGCOMMANDER_STATE_DIR || process.env.RIG_COMMANDER_STATE_DIR || '');
const READ_ONLY_ERROR_BODY = Object.freeze({
  ok: false,
  code: 'READ_ONLY_MODE',
  error: 'RigCommander is running in --read-only mode (terminal writes and mutations are disabled)'
});

// Per-process secret: injected into index.html on load, required on /api/send.
const DECK_TOKEN = crypto.randomBytes(24).toString('hex');
const fleetIntelligence = new FleetIntelligenceEngine({ maxSnapshots: 30, evalThrottleMs: 3000 });
const providerDriftGuard = new ProviderDriftGuard();
let latestDriftFindings = [];
fleetIntelligence.registerDetector({
  id: 'provider-drift-guard',
  evaluate: () => (Array.isArray(latestDriftFindings) ? latestDriftFindings : [])
});
const shiftHistory = new ShiftHistoryStore({
  readOnly: READ_ONLY_MODE,
  ...(resolvedStateDir ? { filePath: path.join(resolvedStateDir, 'shift-events.jsonl') } : {})
});
const shiftLedger = new ShiftLedgerStore({
  readOnly: READ_ONLY_MODE,
  ...(resolvedStateDir ? { filePath: path.join(resolvedStateDir, 'shifts.jsonl') } : {})
});
const actionAudit = new ActionAuditLog({
  maxRecords: 100,
  onRecordChange: (entry) => {
    // Resilience records the provider's final receipt in shift history itself.
    if (entry.transport !== 'resilience') shiftHistory.recordOperatorAction(entry);
  }
});
const aiEvaluator = new AiEvaluatorService({
  ...(resolvedStateDir ? { configFile: path.join(resolvedStateDir, 'ai-evaluator.json') } : {})
});
const sendIdempotency = new ServerIdempotencyCache();
const latestSeatBaselines = new Map();
const universalTmuxTargets = new Map();
const terminalPromptProbeCache = new Map(); // seatId -> { ts, blocked, working, idleAtPrompt, reason, harness }
const TERMINAL_PROMPT_PROBE_ACTIVE_TTL_MS = 4000;
const TERMINAL_PROMPT_PROBE_TTL_MS = 10000;
const TERMINAL_PROMPT_PROBE_STALE_MAX_MS = 35000;
const TERMINAL_PROMPT_PROBE_CONCURRENCY = 3;
let terminalPromptProbeInFlight = null;
let latestFleetSnapshot = null;

async function captureSeatScreen(seat, lines = 38) {
  if (!isSeatAllowedByTmuxFilter(seat)) {
    return '[Blocked by --tmux-session allowlist: session is outside configured scope]';
  }
  const lineCount = Math.min(200, Math.max(10, Number(lines) || 38));
  const universalTarget = universalTmuxTargets.get(seat);
  const raw = universalTarget && isValidTmuxTarget(universalTarget)
    ? await safeTextExec(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['capture-pane', '-p', '-t', universalTarget, '-S', `-${lineCount}`]))
    : await safeTextExec(RIG_BIN, ['capture', seat, '--lines', String(lineCount)]);
  return redactLiveCaptureScreen(raw, { enabled: REDACT_LIVE_CAPTURE });
}

const sseHub = new SsePushHub({ captureFn: captureSeatScreen });

function broadcastAutoConsentSse(eventName, data, rigId = 'all') {
  if (!sseHub || sseHub.eventClients.size === 0) return 0;
  const frame = formatSseFrame(eventName, data, String(++sseHub.eventSeq));
  let sent = 0;
  for (const c of Array.from(sseHub.eventClients)) {
    if (c.rigKey === 'all' || !rigId || rigId === 'all' || rigId === c.rigKey) {
      if (c.res && !c.res.writableEnded && !c.res.destroyed) {
        try {
          c.res.write(frame);
          sent++;
        } catch {
          sseHub._removeEventClient(c);
        }
      } else {
        sseHub._removeEventClient(c);
      }
    }
  }
  return sent;
}

function schedulePostActionSseRefresh(seatId, reason = 'send') {
  sseHub.notifyInvalidated(reason, seatId);
  if (seatId) {
    setTimeout(() => { sseHub.triggerSeatCaptureNow(seatId); }, 120).unref();
    setTimeout(() => { sseHub.triggerSeatCaptureNow(seatId); }, 520).unref();
  }
}

const ARROW_TMUX_KEYS = new Set(['Up', 'Down', 'Left', 'Right']);

async function sendAllowedTmuxKeys(tmuxTarget, keyArgs) {
  if (keyArgs.length > 1 && keyArgs.some(k => ARROW_TMUX_KEYS.has(k))) {
    let output = '';
    for (let i = 0; i < keyArgs.length; i++) {
      if (i > 0) await sleepMs(55);
      output = await safeTextExec(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['send-keys', '-t', tmuxTarget, keyArgs[i]]));
    }
    return output;
  }
  return safeTextExec(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['send-keys', '-t', tmuxTarget, ...keyArgs]));
}

const BARE_OS_SHELL_RE = /^(?:-?(?:ba|z|da|k|c|tc|fi)?sh|login)$/i;

async function isPaneInBareShell(tmuxTarget) {
  if (!tmuxTarget) return false;
  const res = await execWithStatus(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['display-message', '-p', '-t', tmuxTarget, '#{pane_current_command}']), 2500);
  if (!res.ok || !res.stdout) return false;
  return BARE_OS_SHELL_RE.test(res.stdout.trim());
}

async function verifyManualHitlPromptUnchanged(seatId, { expectedPromptHash = null, expectedScreenTail = null } = {}) {
  const rawHash = typeof expectedPromptHash === 'string' ? expectedPromptHash.trim().toLowerCase() : '';
  const cleanHash = /^(?:sha256:)?[a-f0-9]{16,64}$/i.test(rawHash)
    ? (rawHash.startsWith('sha256:') ? rawHash : `sha256:${rawHash}`)
    : '';
  const hasTail = typeof expectedScreenTail === 'string' && expectedScreenTail.trim().length > 0;
  if (!cleanHash && !hasTail) return { ok: true, checked: false };
  const targetHash = cleanHash || computePromptHash(expectedScreenTail);
  const liveScreen = await captureSeatScreen(seatId, 48);
  const liveHitl = detectLiveHitlPrompt(liveScreen);
  const liveHash = computePromptHash(liveScreen);
  if (!liveHitl || liveHash !== targetHash) {
    return {
      ok: false,
      statusCode: 409,
      code: 'TOCTOU_PROMPT_DRIFT',
      error: 'Prompt changed or cleared before dispatch — refresh screen and confirm again.'
    };
  }
  return { ok: true, checked: true, liveHash };
}

async function executeSeatKeyAction(seatId, keyStroke, actionId = '', evalId = null, opts = {}) {
  if (READ_ONLY_MODE) {
    return { ok: false, code: 'READ_ONLY_MODE', error: READ_ONLY_ERROR_BODY.error };
  }
  if (!/^[a-zA-Z0-9._@-]+$/.test(String(seatId || ''))) {
    return { ok: false, error: 'Invalid seat identifier' };
  }
  const keyArgs = parseAllowedTmuxKeys(keyStroke);
  const baseline = latestSeatBaselines.get(seatId) || null;
  if (!keyArgs) {
    actionAudit.record({ actionId, evalId, seatId, type: 'key', payload: keyStroke, httpStatus: 400, ok: false, baseline });
    return { ok: false, error: 'Disallowed tmux keystroke' };
  }
  if (!isSeatAllowedByTmuxFilter(seatId)) {
    return { ok: false, code: 'TMUX_SCOPE_DENIED', error: 'Seat is outside --tmux-session allowlist' };
  }
  if (opts && (opts.expectedPromptHash || opts.expectedScreenTail)) {
    const check = await verifyManualHitlPromptUnchanged(seatId, opts);
    if (!check.ok) {
      actionAudit.record({ actionId, evalId, seatId, type: 'key', payload: keyStroke, httpStatus: 409, ok: false, baseline });
      return check;
    }
  }
  const universalTarget = universalTmuxTargets.get(seatId);
  const tmuxTarget = universalTarget && isValidTmuxTarget(universalTarget) ? universalTarget : seatId;
  autoConsent.cancelPending({ seatId, recordOperatorCancel: true });
  const output = await sendAllowedTmuxKeys(tmuxTarget, keyArgs);
  terminalPromptProbeCache.delete(seatId);
  invalidateTelemetryCache();
  const rec = actionAudit.record({ actionId, evalId, seatId, type: 'key', payload: keyStroke, httpStatus: 200, ok: true, baseline });
  schedulePostActionSseRefresh(seatId, 'key');
  return { ok: true, execId: rec.execId, output: (output || '').trim() };
}

/**
 * Pure helper: overlays live tmux prompt & idle probe results onto OpenRig daemon nodes.
 * 1) Catches terminal/agy/Gemini confirmation prompts where daemon still reports 'working'.
 * 2) Demotes false 'working' terminal seats (e.g. Antigravity CLI idle at empty prompt with 0 queue work) to 'idle'.
 */
// Observation provenance only: this key never authorizes or redirects terminal input.
function terminalProbeIdentity(node) {
  const identity = node?.identityVerdict;
  const e = identity?.evidence;
  if (identity?.verdict !== 'verified' || identity.nodeId !== node?.nodeId ||
      identity.sessionName !== node?.canonicalSessionName || !/^%\d+$/.test(e?.registeredPane || '') ||
      !Number.isSafeInteger(e?.observedPid) || e.observedPid < 1) return null;
  return JSON.stringify([node.nodeId, node.canonicalSessionName, node.runtime,
    node.handoverAt, e.registeredPane, e.observedPanePid, e.observedPid]);
}

function applyTerminalPromptProbes(nodes, probeResultsBySeat) {
  if (!Array.isArray(nodes) || !probeResultsBySeat) return nodes;
  return nodes.map(node => {
    const seatId = node && node.canonicalSessionName;
    if (!seatId) return node;
    const probe = probeResultsBySeat instanceof Map ? probeResultsBySeat.get(seatId) : probeResultsBySeat[seatId];
    if (!probe) return node;
    const identityKey = terminalProbeIdentity(node);
    if (probe.observationUnavailable || (probe.identityKey && probe.identityKey !== identityKey)) {
      return node.runtime === 'terminal' ? { ...node, detectedHarness: null, detectedModel: null } : node;
    }
    const curNeeds = (node.activityState && node.activityState.needsInput && node.activityState.needsInput.count) || 0;
    const curDisp = (node.activityState && node.activityState.display) || '';

    // Enrich terminal-hosted seats (e.g. Antigravity CLI) with detected harness & model when missing
    const enrichIdentity = (base) => {
      if (base.runtime !== 'terminal') return base;
      const current = identityKey && probe.identityKey === identityKey;
      const nextHarness = current && ['antigravity', 'claude-code', 'codex', 'devin', 'pi'].includes(probe.harness)
        ? probe.harness : null;
      const nextModel = current && typeof probe.detectedModel === 'string' && probe.detectedModel.trim()
        ? probe.detectedModel.trim() : null;
      // Screen observations replace earlier observations, never native fields.
      return { ...base, detectedHarness: nextHarness, detectedModel: nextModel };
    };

    if (probe.blocked) {
      if (curNeeds > 0 || curDisp === 'needs-input') {
        if (!probe.commandPreview) return enrichIdentity(node);
        return enrichIdentity({
          ...node,
          activityState: {
            ...(node.activityState || {}),
            needsInput: {
              ...(node.activityState?.needsInput || { count: Math.max(1, curNeeds) }),
              commandPreview: probe.commandPreview
            }
          }
        });
      }
      return enrichIdentity({
        ...node,
        activityState: {
          ...(node.activityState || {}),
          activity: 'waiting-human',
          display: 'needs-input',
          needsInput: {
            count: 1,
            reason: probe.reason || 'permission_prompt',
            commandPreview: probe.commandPreview || '',
            source: 'tmux-prompt-probe',
            harness: probe.harness || node.runtime || 'generic'
          }
        }
      });
    }

    if ((curNeeds > 0 || curDisp === 'needs-input') && !probe.blocked && (probe.idleAtPrompt || probe.working || probe.shellExited)) {
      const nextDisplay = probe.working ? 'working' : 'idle';
      const prevReason = (node.activityState && node.activityState.needsInput && node.activityState.needsInput.reason) || null;
      return enrichIdentity({
        ...node,
        ...(probe.shellExited ? { shellExited: true } : {}),
        needsAttention: false,
        arbitratedNeedsInput: false,
        activityState: {
          ...(node.activityState || {}),
          activity: probe.working ? 'working' : 'idle-at-prompt',
          display: nextDisplay,
          source: 'tmux-live-verify',
          needsInput: {
            count: 0,
            reason: null,
            clearedBy: 'tmux-live-verify',
            previousReason: prevReason
          }
        },
        agentActivity: node.agentActivity
          ? { ...node.agentActivity, state: probe.working ? 'running' : 'idle' }
          : node.agentActivity
      });
    }

    if (probe.working && curNeeds === 0 && curDisp === 'idle') {
      const hasWork = (Number(node.inProgressWorkCount) || 0) > 0 || (Number(node.assignedWorkCount) || 0) > 0;
      if (hasWork || node.runtime === 'terminal') {
        return enrichIdentity({
          ...node,
          activityState: {
            ...(node.activityState || {}),
            activity: 'working',
            display: 'working',
            source: 'tmux-work-probe'
          },
          agentActivity: node.agentActivity ? { ...node.agentActivity, state: 'running' } : node.agentActivity
        });
      }
    }

    if (probe.idleAtPrompt && node.runtime === 'terminal') {
      const hasWork = (Number(node.inProgressWorkCount) || 0) > 0 || (Number(node.assignedWorkCount) || 0) > 0;
      const looksWorking = curDisp === 'working' || curDisp === 'running' || (node.agentActivity && node.agentActivity.state === 'running');
      if (!hasWork && looksWorking && curNeeds === 0) {
        return enrichIdentity({
          ...node,
          activityState: {
            ...(node.activityState || {}),
            display: 'idle',
            source: 'tmux-idle-probe'
          },
          agentActivity: node.agentActivity ? { ...node.agentActivity, state: 'idle' } : node.agentActivity
        });
      }
    }

    if (probe.shellExited) {
      return enrichIdentity({
        ...node,
        shellExited: true
      });
    }

    return enrichIdentity(node);
  });
}

async function runWithConcurrency(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const cap = Math.max(1, Math.min(limit || 3, items.length));
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: cap }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await worker(items[idx], idx);
      }
    })
  );
  return results;
}

function refreshTerminalProbesBackground(staleCandidates) {
  if (!staleCandidates.length || terminalPromptProbeInFlight) return terminalPromptProbeInFlight;
  const runTs = Date.now();
  terminalPromptProbeInFlight = runWithConcurrency(staleCandidates, TERMINAL_PROMPT_PROBE_CONCURRENCY, async (n) => {
    const seatId = n.canonicalSessionName;
    try {
      const screen = await captureSeatScreen(seatId, 72);
      const verdict = classifyTerminalScreen(screen || '', n.runtime || n.harness || '');
      const entry = {
        ts: Date.now() || runTs,
        blocked: verdict.blocked,
        working: verdict.working,
        idleAtPrompt: verdict.idleAtPrompt,
        shellExited: Boolean(verdict.shellExited),
        reason: verdict.reason,
        commandPreview: verdict.commandPreview || '',
        harness: verdict.harness,
        detectedModel: verdict.detectedModel || '',
        identityKey: terminalProbeIdentity(n)
      };
      boundedMapSet(terminalPromptProbeCache, seatId, entry, MAX_GUIDANCE_CACHE);
    } catch {
      boundedMapSet(terminalPromptProbeCache, seatId, { ts: Date.now(), identityKey: terminalProbeIdentity(n), observationUnavailable: true }, MAX_GUIDANCE_CACHE);
    }
  }).finally(() => {
    terminalPromptProbeInFlight = null;
  });
  return terminalPromptProbeInFlight;
}

async function enrichOpenRigTerminalPrompts(nodes, { allowBackgroundSWR = true } = {}) {
  if (!Array.isArray(nodes) || nodes.length === 0) return nodes;
  const now = Date.now();
  const candidates = nodes
    .filter(n => {
      const id = n && n.canonicalSessionName;
      if (!id || id.includes('operator-human') || id.includes('queue-worker') || id.includes('context-guardian')) return false;
      const curNeeds = (n.activityState && n.activityState.needsInput && n.activityState.needsInput.count) || 0;
      const curDisp = (n.activityState && n.activityState.display) || '';
      const isClaimedNeedsInput = curNeeds > 0 || curDisp === 'needs-input';
      const isTerminalRuntime = n.runtime === 'terminal';
      const isActive = curDisp === 'working' || curDisp === 'running' || (n.agentActivity && n.agentActivity.state === 'running');
      const hasOpenWork = (Number(n.assignedWorkCount) || 0) > 0 || (Number(n.inProgressWorkCount) || 0) > 0;
      const isRunningSession = n.sessionStatus === 'running' || n.lifecycleState === 'running';
      return isClaimedNeedsInput || isTerminalRuntime || isActive || hasOpenWork || isRunningSession;
    })
    .sort((a, b) => {
      const score = n => {
        const d = (n.activityState && n.activityState.display) || '';
        const needs = ((n.activityState && n.activityState.needsInput && n.activityState.needsInput.count) || 0) > 0 || d === 'needs-input' ? 6 : 0;
        const act = (d === 'working' || d === 'running' || (n.agentActivity && n.agentActivity.state === 'running')) ? 4 : 0;
        const work = ((Number(n.inProgressWorkCount) || 0) > 0 || (Number(n.assignedWorkCount) || 0) > 0) ? 3 : 0;
        const term = n.runtime === 'terminal' ? 2 : 0;
        return needs + act + work + term;
      };
      return score(b) - score(a);
    })
    .slice(0, 16);

  if (candidates.length === 0) return nodes;

  const probeMap = new Map();
  const staleCandidates = [];
  let cachedCount = 0;
  for (const n of candidates) {
    const seatId = n.canonicalSessionName;
    const curDisp = (n.activityState && n.activityState.display) || '';
    const curNeeds = (n.activityState && n.activityState.needsInput && n.activityState.needsInput.count) || 0;
    const isHotSeat =
      curNeeds > 0 ||
      curDisp === 'needs-input' ||
      n.runtime === 'terminal' ||
      curDisp === 'working' ||
      curDisp === 'running' ||
      (n.agentActivity && n.agentActivity.state === 'running');
    const seatTtlMs = isHotSeat ? TERMINAL_PROMPT_PROBE_ACTIVE_TTL_MS : TERMINAL_PROMPT_PROBE_TTL_MS;
    const cached = terminalPromptProbeCache.get(seatId);
    if (cached && cached.identityKey !== terminalProbeIdentity(n)) {
      staleCandidates.push(n);
      probeMap.set(seatId, { observationUnavailable: true });
      continue;
    }
    if (cached && now - cached.ts < TERMINAL_PROMPT_PROBE_STALE_MAX_MS) {
      cachedCount++;
      if (cached.observationUnavailable || cached.blocked || cached.working || cached.idleAtPrompt || cached.shellExited || (n.runtime === 'terminal' && cached.harness)) {
        probeMap.set(seatId, cached);
      }
      if (now - cached.ts >= seatTtlMs) {
        staleCandidates.push(n);
      }
    } else {
      staleCandidates.push(n);
    }
  }

  if (staleCandidates.length > 0) {
    const bg = refreshTerminalProbesBackground(staleCandidates);
    // On cold start (no cached probes at all) and when caller opts out of SWR, wait; otherwise never block HTTP!
    if (!allowBackgroundSWR && cachedCount === 0 && bg) {
      await bg;
      for (const n of staleCandidates) {
        const entry = terminalPromptProbeCache.get(n.canonicalSessionName);
        if (entry && (entry.observationUnavailable || entry.blocked || entry.working || entry.idleAtPrompt || entry.shellExited || (n.runtime === 'terminal' && entry.harness))) {
          probeMap.set(n.canonicalSessionName, entry);
        }
      }
    }
  }

  return probeMap.size > 0 ? applyTerminalPromptProbes(nodes, probeMap) : nodes;
}

function formatTelegramFleetSummary(kind = 'status') {
  const snap = latestFleetSnapshot;
  const br = circuitBreaker.getState();
  if (!snap) return '💠 *RigCommander*\nNo live telemetry snapshot yet.';
  const nodes = snap.nodes || [];
  const urgent = nodes.filter(n => n.activityState && n.activityState.display === 'needs-input').length;
  const working = nodes.filter(n => n.activityState && (n.activityState.display === 'working' || n.activityState.display === 'running')).length;
  const usd = Number(snap.fleetUsageSummary && snap.fleetUsageSummary.totalEstUsd) || 0;
  const cachePct = Number(snap.fleetUsageSummary && snap.fleetUsageSummary.cachedPct) || 0;

  if (kind === 'finops') {
    const fin = computeEpicSliceFinOps({
      seatUsage: snap.seatUsage || {},
      ganttItems: (snap.history && snap.history.ganttItems) || [],
      openQueueItems: snap.activeQueue || [],
      rigFilter: 'all',
      windowKey: 'h24'
    });
    return formatTelegramFinopsSummary(fin, 'ru');
  }

  if (kind === 'shift' || kind === 'epics') {
    const nowMs = Date.now();
    const activeShift = shiftLedger ? shiftLedger.getActiveShift() : null;
    const recentShifts = shiftLedger ? shiftLedger.listShifts(12) : [];
    const startMs = activeShift && activeShift.startedAt ? (Date.parse(activeShift.startedAt) || 0) : 0;
    const sinceMs = startMs > 0 && startMs < nowMs ? startMs : 0;
    const cutoff = sinceMs || (nowMs - 8 * 3600_000);
    const events = shiftHistory.queryEvents({ sinceMs: cutoff, untilMs: nowMs, rigId: 'all', limit: 600 });
    const digest = buildShiftDigest({
      windowHours: 8,
      sinceMs,
      nowMs,
      rigFilter: 'all',
      events,
      ganttItems: (snap.history && snap.history.ganttItems) || [],
      activeQueue: snap.activeQueue || [],
      decisions: snap.decisions || [],
      nodes: snap.nodes || [],
      parkedSeats: snap.parkedSeats || {},
      seatUsage: snap.seatUsage || {},
      fleetUsageSummary: snap.fleetUsageSummary || {},
      gitRadar: snap.gitRadar || null,
      actionAudit: actionAudit.list(60),
      intelligence: snap.intelligence || null
    });
    digest.activeShift = activeShift;
    digest.epicHistory = computeEpicShiftHistory(recentShifts, digest);
    digest.shiftComparison = recentShifts.length > 0 ? compareShiftRecords(digest, recentShifts[0]) : null;
    return kind === 'epics'
      ? formatTelegramEpicsSummary(digest, 'ru')
      : formatTelegramShiftSummary(digest, 'ru');
  }

  if (kind === 'budget') {
    const rows = Object.entries(snap.seatUsage || {})
      .sort((a, b) => (b[1].estUsd || 0) - (a[1].estUsd || 0))
      .slice(0, 6)
      .map(([id, u]) => `• \`${id}\`: ~$${(u.estUsd || 0).toFixed(2)} (${u.cachedPct || 0}% cache)`);
    return [
      `💰 *RigCommander FinOps Budget*`,
      `• Session Total: *~$${usd.toFixed(2)}* (burn: $${br.burnUsdPerHour.toFixed(2)}/h, cache: ${cachePct}%)`,
      `• Circuit-Breaker: \`${br.status.toUpperCase()}\` (${br.config.mode})`,
      `• Limits: session $${br.config.maxSessionUsd} · seat $${br.config.maxSeatUsd} · $${br.config.maxUsdPerHour}/h`,
      ...(rows.length ? ['', ...rows] : [])
    ].join('\n');
  }

  return [
    `💠 *RigCommander Fleet Status* (${snap.discoveryMode || 'live'})`,
    `• Seats: *${nodes.length}* (🟢 working: ${working}, 🚨 HITL: ${urgent})`,
    `• Spend: *~$${usd.toFixed(2)}* ($${br.burnUsdPerHour.toFixed(2)}/h · ${cachePct}% cache)`,
    `• Guardrail: \`${br.status.toUpperCase()}\` (${br.config.mode})`
  ].join('\n');
}

const telegramBridge = new TelegramHitlBridge({
  onExecuteAction: ({ seatId, keyStroke, actionId, expectedPromptHash }) =>
    READ_ONLY_MODE
      ? Promise.resolve({ ok: false, code: 'READ_ONLY_MODE', error: READ_ONLY_ERROR_BODY.error })
      : executeSeatKeyAction(seatId, keyStroke, actionId, null, { expectedPromptHash }),
  getFleetSummary: (kind) => formatTelegramFleetSummary(kind),
  onBreakerModeToggle: (mode) => (READ_ONLY_MODE ? circuitBreaker.getState() : circuitBreaker.updateConfig({ mode })),
  onPauseAutoConsent: () => (READ_ONLY_MODE ? { ok: false, code: 'READ_ONLY_MODE' } : autoConsent.pauseAll(true))
});

const circuitBreaker = new BudgetCircuitBreaker(
  {
    mode: (!READ_ONLY_MODE && process.env.RIG_BREAKER_MODE === 'auto_stop') ? 'auto_stop' : 'alert_only',
    maxSessionUsd: process.env.RIG_MAX_SESSION_USD ? Number(process.env.RIG_MAX_SESSION_USD) : undefined,
    maxSeatUsd: process.env.RIG_MAX_SEAT_USD ? Number(process.env.RIG_MAX_SEAT_USD) : undefined,
    maxUsdPerHour: process.env.RIG_MAX_USD_PER_HOUR ? Number(process.env.RIG_MAX_USD_PER_HOUR) : undefined,
    maxQaRounds: process.env.RIG_MAX_QA_ROUNDS ? Number(process.env.RIG_MAX_QA_ROUNDS) : undefined
  },
  {
    onAutoInterrupt: async (seatId) => {
      if (READ_ONLY_MODE) return false;
      const res = await executeSeatKeyAction(seatId, 'C-c', 'circuit_breaker_interrupt');
      return Boolean(res && res.ok);
    },
    onTrip: async (trip) => {
      if (READ_ONLY_MODE) return;
      await telegramBridge.notifyCircuitBreakerTrip(trip);
    }
  }
);

async function executePlaybookRawAction(cand) {
  if (READ_ONLY_MODE) {
    return { ok: false, code: 'READ_ONLY_MODE', detail: READ_ONLY_ERROR_BODY.error };
  }
  const seat = String((cand && cand.seatId) || '').trim();
  const cleanText = String((cand && cand.payload) || '').replace(/[\r\n]+/g, ' ').trim();
  if (!/^[a-zA-Z0-9._@-]+$/.test(seat) || !cleanText) {
    return { ok: false, detail: 'Invalid seat or payload' };
  }
  const baseline = latestSeatBaselines.get(seat) || null;
  const universalTarget = universalTmuxTargets.get(seat) || null;
  const rawRes = await dispatchRawCommand({ seat, cleanText, universalTarget });
  const evalId = `playbook:${cand.ruleId}`;
  if (!rawRes.ok) {
    actionAudit.record({
      actionId: cand.actionId,
      evalId,
      seatId: seat,
      type: 'raw',
      payload: cleanText,
      httpStatus: rawRes.statusCode || 409,
      ok: false,
      baseline
    });
    return { ok: false, detail: rawRes.error || `Rejected (${rawRes.statusCode || 409})` };
  }
  terminalPromptProbeCache.delete(seat);
  invalidateTelemetryCache();
  actionAudit.record({
    actionId: cand.actionId,
    evalId,
    seatId: seat,
    type: 'raw',
    payload: cleanText,
    httpStatus: 200,
    ok: true,
    baseline
  });
  schedulePostActionSseRefresh(seat, 'playbook');
  shiftHistory.recordGuardrailEvent({
    severity: 'info',
    rigId: 'all',
    seatId: seat,
    key: `playbook:${cand.ruleId}:${seat}:${Date.now()}`,
    title: `Playbook ${cand.ruleId} -> ${seat}`,
    detail: cand.reason || cleanText,
    meta: { ruleId: cand.ruleId, actionId: cand.actionId, via: rawRes.via || 'raw' }
  });
  return { ok: true, detail: `${cleanText.slice(0, 48)} (${rawRes.via || 'raw'})` };
}

const playbookEngine = new SafePlaybookEngine({
  ...(READ_ONLY_MODE
    ? { configPath: null, initialConfig: { enabled: false, mode: 'dry_run' } }
    : (resolvedStateDir ? { configPath: path.join(resolvedStateDir, 'playbooks.json') } : {})),
  onCompact: (cand) => executePlaybookRawAction(cand),
  onWake: async (cand) => {
    const res = await executeSeatKeyAction(cand.seatId, 'Enter', 'wake_parked_seat', `playbook:${cand.ruleId}`);
    if (res && res.ok) {
      shiftHistory.recordGuardrailEvent({
        severity: 'info',
        rigId: 'all',
        seatId: cand.seatId,
        key: `playbook:${cand.ruleId}:${cand.seatId}:${Date.now()}`,
        title: `Playbook wake -> ${cand.seatId}`,
        detail: cand.reason || 'Woke stale PARKED seat',
        meta: { ruleId: cand.ruleId, actionId: cand.actionId }
      });
    }
    return { ok: Boolean(res && res.ok), detail: (res && res.ok) ? 'Sent Enter (wake)' : ((res && res.error) || 'Wake failed') };
  },
  onNudge: (cand) => executePlaybookRawAction(cand),
  onNotify: async (cand) => {
    const isEpicQa = cand.ruleId === 'auto_notify_epic_qa_tax';
    const ev = {
      severity: isEpicQa ? (cand.severity || 'warn') : 'critical',
      rigId: 'all',
      seatId: cand.seatId || null,
      key: `${isEpicQa ? 'playbook_epic' : 'playbook_sa'}:${cand.cooldownKey || cand.seatId}:${Date.now()}`,
      title: isEpicQa
        ? `📦 Epic & QA Alert (${cand.seatId || 'fleet'})`
        : `🚨 Critical SA (${cand.seatId || 'fleet'})`,
      detail: cand.reason || (isEpicQa ? 'Epic QA rework tax / stall alert' : 'Critical situational awareness alert'),
      meta: { ruleId: cand.ruleId, source: 'playbook' }
    };
    shiftHistory.recordGuardrailEvent(ev);
    sseHub.publishShiftEvent(ev);
    if (!READ_ONLY_MODE && cand.notifyTelegram && telegramBridge.isConfigured()) {
      if (isEpicQa && cand.finding && typeof telegramBridge.notifyEpicAlert === 'function') {
        await telegramBridge.notifyEpicAlert(cand.finding).catch(() => {});
      } else {
        await telegramBridge.notifyCircuitBreakerTrip({
          rule: cand.ruleId,
          seatId: cand.seatId || 'fleet',
          severity: isEpicQa ? 'P1' : 'P0',
          title: isEpicQa ? `📦 Epic & QA Alert: ${cand.seatId || 'fleet'}` : `🚨 Critical SA: ${cand.seatId || 'fleet'}`,
          detail: cand.reason || (isEpicQa ? 'Epic QA rework tax / stall alert escalated' : 'Critical SA alert escalated'),
          mode: 'alert_only',
          actionTaken: 'escalated'
        }).catch(() => {});
      }
    }
    return {
      ok: true,
      detail: 'Escalated to Shift History + SSE' + (!READ_ONLY_MODE && cand.notifyTelegram && telegramBridge.isConfigured() ? ' + Telegram' : '')
    };
  }
});

function tokenMatches(got) {
  const a = Buffer.from(String(got || ''));
  const b = Buffer.from(DECK_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(zlib.gzip);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INSTALL_ROOT = path.resolve(__dirname, '..');
const APP_VERSION = readInstalledVersion(INSTALL_ROOT, '3.2.0');
const PORT = Number(process.env.PORT || process.env.RIGCOMMANDER_PORT || 7440);
const BIND_HOST = process.env.RIGCOMMANDER_HOST || '127.0.0.1';
const remoteAccess = new RemoteAccessGuard({
  port: PORT,
  publicUrl: process.env.RIGCOMMANDER_PUBLIC_URL || '',
  readOnly: READ_ONLY_MODE,
  ...(resolvedStateDir ? { stateFile: path.join(resolvedStateDir, 'remote-sessions.json') } : {})
});
const selfUpdater = new SelfUpdater({
  currentVersion: APP_VERSION,
  installRoot: INSTALL_ROOT,
  readOnly: READ_ONLY_MODE,
  onRestart: ({ installMode }) => {
    const finishExit = () => {
      if (process.env.RIGCOMMANDER_SUPERVISED === '1') {
        process.exit(RESTART_FOR_UPDATE_EXIT_CODE);
        return;
      }
      try {
        if (installMode === 'npx-cache') {
          const npxArgs = ['--yes', 'rig-commander@latest', '--no-open', '-p', String(PORT), '--host', BIND_HOST];
          if (READ_ONLY_MODE) npxArgs.push('--read-only');
          if (NO_SESSION_LOGS_MODE) npxArgs.push('--no-session-logs');
          if (!REDACT_LIVE_CAPTURE) npxArgs.push('--raw-capture');
          if (TMUX_SOCKET) npxArgs.push('--tmux-socket', TMUX_SOCKET);
          if (TMUX_SESSION_FILTER.length > 0) npxArgs.push('--tmux-session', TMUX_SESSION_FILTER.join(','));
          const child = spawn('npx', npxArgs, { detached: true, stdio: 'ignore', env: process.env });
          child.unref();
        } else {
          const respawnArgs = [fileURLToPath(import.meta.url)];
          if (READ_ONLY_MODE) respawnArgs.push('--read-only');
          if (NO_SESSION_LOGS_MODE) respawnArgs.push('--no-session-logs');
          if (!REDACT_LIVE_CAPTURE) respawnArgs.push('--raw-capture');
          if (TMUX_SOCKET) respawnArgs.push('--tmux-socket', TMUX_SOCKET);
          if (TMUX_SESSION_FILTER.length > 0) respawnArgs.push('--tmux-session', TMUX_SESSION_FILTER.join(','));
          const child = spawn(process.execPath, respawnArgs, {
            detached: true,
            stdio: 'ignore',
            env: process.env
          });
          child.unref();
        }
      } catch {
        // ignore detached respawn error
      }
      process.exit(0);
    };
    try {
      server.close(finishExit);
      setTimeout(finishExit, 1500).unref();
    } catch {
      finishExit();
    }
  }
});
const RIG_BIN = process.env.RIG_BIN || (process.env.HOME ? path.join(process.env.HOME, '.local/bin/rig') : 'rig');
const TMUX_BIN = process.env.TMUX_BIN || 'tmux';
function resolveOpenRigDaemonUrl() {
  if (process.env.OPENRIG_DAEMON_URL) return String(process.env.OPENRIG_DAEMON_URL).replace(/\/+$/, '');
  const openrigDir = path.join(os.homedir(), '.openrig');
  for (const fname of ['config.json', 'daemon.json']) {
    try {
      const parsed = JSON.parse(readFileSync(path.join(openrigDir, fname), 'utf8'));
      const port = Number(parsed?.daemon?.port ?? parsed?.daemonPort ?? parsed?.port);
      if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
        return `http://127.0.0.1:${port}`;
      }
    } catch {
      // ignore missing/unreadable file
    }
  }
  return 'http://127.0.0.1:7437';
}
const DAEMON_URL = resolveOpenRigDaemonUrl();
const DECISIONS_DIR = process.env.OPENRIG_DECISIONS_DIR || path.join(process.cwd(), 'decisions');
const RIGS_TOPOLOGY_DIR = process.env.OPENRIG_TOPOLOGY_DIR || (process.env.HOME ? path.join(process.env.HOME, '.openrig/topology/rigs') : path.join(process.cwd(), '.openrig/topology/rigs'));

function loadLocalSeatGuidance() {
  try {
    const stateDir = process.env.RIG_COMMANDER_STATE_DIR || path.join(process.env.HOME || os.homedir(), '.config', 'rig-commander');
    const p = path.join(stateDir, 'seat-guidance.json');
    if (!fs.existsSync(p)) return {};
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const DEFAULT_SEAT_GUIDANCE = loadLocalSeatGuidance();

const seatGuidanceCache = new Map();
const transcriptUsageCache = new Map();
const MAX_GUIDANCE_CACHE = 200;
const MAX_TRANSCRIPT_CACHE = 100;

const { readTranscriptTokenUsage, buildSeatUsageReport } = createUsageReader({
  transcriptUsageCache,
  maxCacheSize: MAX_TRANSCRIPT_CACHE
});
const { resolveSeatGuidance, readRecentDecisions } = createSeatGuidanceReader({
  seatGuidanceCache,
  defaultSeatGuidance: DEFAULT_SEAT_GUIDANCE,
  decisionsDir: DECISIONS_DIR,
  maxGuidanceCache: MAX_GUIDANCE_CACHE
});

async function sendJson(req, res, statusCode, data) {
  const jsonStr = JSON.stringify(data);
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (acceptEncoding.includes('gzip')) {
    try {
      const gzipped = await gzipAsync(Buffer.from(jsonStr));
      res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'gzip',
        'Cache-Control': 'no-store'
      });
      res.end(gzipped);
      return;
    } catch {}
  }
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(jsonStr);
}

async function readSeatCompactions() {
  const result = {};
  try {
    const rigs = await fs.readdir(RIGS_TOPOLOGY_DIR);
    for (const rigName of rigs) {
      if (rigName.startsWith('.')) continue;
      const seatsDir = path.join(RIGS_TOPOLOGY_DIR, rigName, 'seats');
      try {
        const seats = await fs.readdir(seatsDir);
        for (const seatName of seats) {
          if (seatName.startsWith('.')) continue;
          const fullSeatId = `${seatName}@${rigName}`;
          const seatPath = path.join(seatsDir, seatName);
          try {
            const files = await fs.readdir(seatPath);
            let count = 0;
            let recapSnippet = '';
            let recapText = '';
            if (files.includes('recap-superseded')) {
              try {
                const sup = await fs.readdir(path.join(seatPath, 'recap-superseded'));
                count += sup.filter(f => !f.startsWith('.')).length;
              } catch {}
            }
            if (files.includes('RECAP.md')) {
              count += 1;
              try {
                const content = await fs.readFile(path.join(seatPath, 'RECAP.md'), 'utf-8');
                const firstLine = content.split('\n').find(l => l.trim().length > 0 && !l.startsWith('#')) || '';
                recapSnippet = firstLine.slice(0, 160);
                recapText = content.trim().slice(0, 2400);
              } catch {}
            }
            result[fullSeatId] = {
              compactionsCount: count,
              recapSnippet: recapSnippet,
              recapText: recapText
            };
          } catch {}
        }
      } catch {}
    }
  } catch {}
  return result;
}

let cachedRigs = { ts: 0, data: [] };
let rigsRefreshInFlight = null;
async function getRunningRigs() {
  const now = Date.now();
  const hasData = Array.isArray(cachedRigs.data) && cachedRigs.data.length > 0;
  if (hasData && now - cachedRigs.ts < 15000) {
    return cachedRigs.data;
  }
  const trigger = () => {
    if (!rigsRefreshInFlight) {
      rigsRefreshInFlight = safeJsonExec(RIG_BIN, ['ps', '--json'])
        .then(rigs => {
          if (Array.isArray(rigs) && rigs.length > 0) {
            cachedRigs = { ts: Date.now(), data: rigs };
          }
          return cachedRigs.data || [];
        })
        .finally(() => { rigsRefreshInFlight = null; });
    }
    return rigsRefreshInFlight;
  };
  if (hasData) {
    void trigger(); // stale-while-revalidate
    return cachedRigs.data;
  }
  return trigger();
}

const cachedParkedByKey = new Map(); // rigNamesKey -> { ts, data }
const parkedRefreshInFlight = new Map();
async function getParkedForRigs(rigs) {
  if (!Array.isArray(rigs) || rigs.length === 0) return [];
  const rigNames = rigs.map(r => r.name || r.rigName).filter(Boolean);
  const key = rigNames.slice().sort().join(',');
  const cached = cachedParkedByKey.get(key);
  const now = Date.now();
  if (cached && now - cached.ts < 10000) {
    return cached.data;
  }
  const trigger = () => {
    if (!parkedRefreshInFlight.has(key)) {
      const p = runWithConcurrency(rigNames, 2, (name) =>
        safeJsonExec(RIG_BIN, ['parked', '--rig', name, '--json'])
      )
        .then(data => {
          boundedMapSet(cachedParkedByKey, key, { ts: Date.now(), data }, 20);
          return data;
        })
        .finally(() => { parkedRefreshInFlight.delete(key); });
      parkedRefreshInFlight.set(key, p);
    }
    return parkedRefreshInFlight.get(key);
  };
  if (cached) {
    void trigger(); // stale-while-revalidate: never stall HTTP 1s for rig parked
    return cached.data;
  }
  return trigger();
}

let cachedCompactions = { ts: 0, data: null };
let compactionsRefreshInFlight = null;
async function getSeatCompactionsCached() {
  const now = Date.now();
  if (cachedCompactions.data && now - cachedCompactions.ts < 15000) {
    return cachedCompactions.data;
  }
  const trigger = () => {
    if (!compactionsRefreshInFlight) {
      compactionsRefreshInFlight = readSeatCompactions()
        .then(data => {
          cachedCompactions = { ts: Date.now(), data };
          return data;
        })
        .finally(() => { compactionsRefreshInFlight = null; });
    }
    return compactionsRefreshInFlight;
  };
  if (cachedCompactions.data) {
    void trigger();
    return cachedCompactions.data;
  }
  return trigger();
}

let cachedDecisions = { ts: 0, data: null };
let decisionsRefreshInFlight = null;
async function getRecentDecisionsCached(limit = 15, nodes = []) {
  const now = Date.now();
  if (cachedDecisions.data && now - cachedDecisions.ts < 15000) {
    return cachedDecisions.data;
  }
  const trigger = () => {
    if (!decisionsRefreshInFlight) {
      decisionsRefreshInFlight = readRecentDecisions(limit, nodes)
        .then(data => {
          cachedDecisions = { ts: Date.now(), data };
          return data;
        })
        .finally(() => { decisionsRefreshInFlight = null; });
    }
    return decisionsRefreshInFlight;
  };
  if (cachedDecisions.data) {
    void trigger();
    return cachedDecisions.data;
  }
  return trigger();
}

async function fetchDaemonJson(endpoint) {
  const startedAt = Date.now();
  try {
    const res = await fetch(`${resolveOpenRigDaemonUrl()}${endpoint}`, { signal: AbortSignal.timeout(4000) });
    recordProbeLatency({ endpoint, durationMs: Date.now() - startedAt, ok: res.ok, tsMs: Date.now() });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    recordProbeLatency({ endpoint, durationMs: Date.now() - startedAt, ok: false, tsMs: Date.now() });
    return null;
  }
}

async function safeJsonExec(bin, args) {
  try {
    const { stdout } = await execFileAsync(bin, args, { timeout: 10000, maxBuffer: 15 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch {
    return [];
  }
}

async function safeTextExec(bin, args) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 8000, maxBuffer: 5 * 1024 * 1024 });
    return stdout || stderr || '';
  } catch (err) {
    return (err && err.stdout) || (err && err.stderr) || (err && err.message) || '';
  }
}

async function execWithStatus(bin, args, timeoutMs = 20000) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: timeoutMs, maxBuffer: 5 * 1024 * 1024 });
    const output = (stdout || stderr || '').trim();
    return { ok: true, code: 0, stdout: stdout || '', stderr: stderr || '', output };
  } catch (err) {
    const stdout = (err && err.stdout) || '';
    const stderr = (err && err.stderr) || '';
    const output = (stdout || stderr || (err && err.message) || 'Command failed').trim();
    return { ok: false, code: typeof err?.code === 'number' ? err.code : 1, stdout, stderr, output };
  }
}

const { dispatchRawCommand } = createTmuxDispatcher({
  readOnly: READ_ONLY_MODE,
  readOnlyErrorBody: READ_ONLY_ERROR_BODY,
  tmuxSocket: TMUX_SOCKET,
  defaultExecFn: execWithStatus,
  defaultCaptureScreenFn: (s) => captureSeatScreen(s, 36),
  defaultRigBin: RIG_BIN,
  defaultTmuxBin: TMUX_BIN
});

let cachedHistory = { ts: 0, rev: '', data: null, rawQueue: [] };
let historyRefreshInFlight = null;
const queueItemDetailCache = new Map(); // qitemId -> { ts, payload }
const QUEUE_ITEM_DETAIL_TTL_MS = 8000;

async function getHistoryStats({ allowBackgroundSWR = true } = {}) {
  const now = Date.now();
  if (cachedHistory.data && now - cachedHistory.ts < 25000) {
    return { data: cachedHistory.data, rev: cachedHistory.rev };
  }
  const trigger = () => {
    if (!historyRefreshInFlight) {
      historyRefreshInFlight = safeJsonExec(RIG_BIN, ['queue', 'list', '-a', '-A', '--limit', '2500', '--json'])
        .then(allQueue => {
          const list = Array.isArray(allQueue) ? allQueue : [];
          const fp = computeHistoryFingerprint(list);
          if (cachedHistory.data && cachedHistory.rev === fp) {
            cachedHistory.ts = Date.now();
            return { data: cachedHistory.data, rev: cachedHistory.rev };
          }
          const data = computeHistoryStats(list);
          cachedHistory = { ts: Date.now(), rev: fp, data, rawQueue: list };
          return { data, rev: fp };
        })
        .finally(() => { historyRefreshInFlight = null; });
    }
    return historyRefreshInFlight;
  };
  if (cachedHistory.data && allowBackgroundSWR) {
    void trigger(); // stale-while-revalidate: never stall HTTP 4.4s on 2500-row history!
    return { data: cachedHistory.data, rev: cachedHistory.rev };
  }
  return trigger();
}

const telemetryCacheByRig = new Map(); // rigKey -> { ts, payload, historyRev, guidanceRev, gitRadarRev, variants }
const telemetryInFlightByRig = new Map();
const TELEMETRY_FRESH_TTL_MS = 2200;
const TELEMETRY_SWR_MAX_MS = 12000;
const GIT_RADAR_FRESH_TTL_MS = 12000;
const GIT_RADAR_SWR_MAX_MS = 60000;
const gitRadarCacheByKey = new Map(); // rigKey -> { ts, rev, data }
const gitRadarInFlightByKey = new Map();
const EMPTY_GIT_RADAR = {
  workspaces: [],
  bySeatId: {},
  conflicts: [],
  sharedWriteHazards: [],
  staleWorkspaces: [],
  unmergedWorkspaces: [],
  kpis: {
    totalWorkspaces: 0,
    dirtyWorkspaces: 0,
    totalDirtyFiles: 0,
    totalInsertions: 0,
    totalDeletions: 0,
    conflictFileCount: 0,
    highConflictCount: 0,
    unmergedCount: 0,
    sharedHazardCount: 0,
    staleBehindCount: 0
  },
  rev: 'git:empty',
  sampledAt: null
};
const staticAssetCache = new Map(); // filePath -> { mtimeMs, raw, gzip }
const STATIC_GZIP_EXTS = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.svg', '.md', '.txt']);
let lastTelemetryClientAt = 0;

function getGitRadarCached(rigKey, nodes, { forceRefresh = false } = {}) {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return Promise.resolve({ rev: EMPTY_GIT_RADAR.rev, data: EMPTY_GIT_RADAR });
  }
  const key = rigKey || 'all';
  const now = Date.now();
  const cached = gitRadarCacheByKey.get(key);
  if (!forceRefresh && cached && now - cached.ts < GIT_RADAR_FRESH_TTL_MS) {
    return Promise.resolve(cached);
  }
  const trigger = () => {
    if (!gitRadarInFlightByKey.has(key)) {
      const p = collectFleetGitRadar(nodes)
        .then(radar => {
          const entry = { ts: Date.now(), rev: radar.rev || 'git:empty', data: radar };
          boundedMapSet(gitRadarCacheByKey, key, entry, 12);
          return entry;
        })
        .catch(() => cached || { ts: Date.now(), rev: EMPTY_GIT_RADAR.rev, data: EMPTY_GIT_RADAR })
        .finally(() => { gitRadarInFlightByKey.delete(key); });
      gitRadarInFlightByKey.set(key, p);
    }
    return gitRadarInFlightByKey.get(key);
  };
  if (!forceRefresh && cached && now - cached.ts < GIT_RADAR_SWR_MAX_MS) {
    void trigger();
    return Promise.resolve(cached);
  }
  return trigger();
}

function invalidateTelemetryCache() {
  telemetryCacheByRig.clear();
  cachedParkedByKey.clear();
}

async function serializeTelemetryVariant(obj) {
  const json = JSON.stringify(obj);
  const gzip = await gzipAsync(Buffer.from(json, 'utf8')).catch(() => null);
  return { json, gzip };
}

const TERMINAL_FALLBACK_TRANSCRIPT_TTL_MS = 15_000;
let terminalFallbackTranscriptCache = { ts: 0, items: [] };

async function getRecentTranscriptsForFallback() {
  if (NO_SESSION_LOGS_MODE) return [];
  const now = Date.now();
  if (now - terminalFallbackTranscriptCache.ts < TERMINAL_FALLBACK_TRANSCRIPT_TTL_MS) {
    return terminalFallbackTranscriptCache.items;
  }
  try {
    const items = await discoverRecentTranscripts({ maxAgeMs: 24 * 3600_000, nowMs: now, limit: 24 });
    terminalFallbackTranscriptCache = { ts: now, items };
    return items;
  } catch {
    return terminalFallbackTranscriptCache.items;
  }
}

async function assembleTelemetryBundle(requestedRig = 'all', { forceGit = false } = {}) {
  const rigKey = requestedRig || 'all';
  const [allRigs, registryRows] = await Promise.all([getRunningRigs(), fetchDaemonJson('/api/rigs')]);
  const registryCheckedAt = new Date().toISOString();
  const registeredRigs = Array.isArray(registryRows) ? registryRows.filter(r => r && (r.id || r.rigId)).map(r => ({
    ...r, rigId: r.id || r.rigId, name: r.name || r.rigName || r.id,
    rigName: r.name || r.rigName || r.id, status: r.lifecycleState || r.status || 'unknown'
  })) : allRigs;

  const targetRigs = (rigKey === 'all')
    ? registeredRigs
    : registeredRigs.filter(r => r.rigId === rigKey || r.name === rigKey || r.rigName === rigKey);

  let effectiveRigs = targetRigs;

  const forceUniversal = process.env.RIGCOMMANDER_FORCE_UNIVERSAL === '1';
  const nodesPromises = forceUniversal ? [] : effectiveRigs.map(r => fetchDaemonJson(`/api/rigs/${r.rigId}/nodes`));

  const [
    nodesArrays,
    parkedArrays,
    activeQueue,
    historyBundle,
    seatCompactions
  ] = await Promise.all([
    Promise.all(nodesPromises),
    forceUniversal ? Promise.resolve([]) : getParkedForRigs(effectiveRigs),
    forceUniversal ? Promise.resolve([]) : safeJsonExec(RIG_BIN, ['queue', 'list', '-A', '--json']),
    forceUniversal ? Promise.resolve({ data: EMPTY_HISTORY, rev: 'empty' }) : getHistoryStats({ allowBackgroundSWR: true }),
    forceUniversal ? Promise.resolve({}) : getSeatCompactionsCached()
  ]);

  const history = (historyBundle && historyBundle.data) || EMPTY_HISTORY;
  const historyRev = (historyBundle && historyBundle.rev) || 'empty';

  let nodes = nodesArrays.flatMap(arr => Array.isArray(arr) ? arr : []);
  let discoveryMode = nodes.length > 0 ? 'openrig' : 'none';
  let discoveryObservation = null;
  let resolvedAvailableRigs = forceUniversal ? [] : registeredRigs.map(r => ({
    id: r.rigId,
    name: r.name || r.rigName,
    status: r.status,
    intentionallyStopped: r.intentionallyStopped === true,
    startupStatus: r.startupStatus || null,
    continuityState: r.continuityState || null,
    nodeCount: r.nodeCount,
    runningCount: r.runningCount,
    activeCount: r.activeCount,
    hasWorkCount: r.hasWorkCount
  }));

  let resolvedHistory = history || EMPTY_HISTORY;
  let resolvedHistoryRev = historyRev;
  if (nodes.length === 0) {
    const universal = await discoverUniversalFleet({
      tmuxBin: TMUX_BIN,
      tmuxSocket: TMUX_SOCKET,
      tmuxSessionFilter: TMUX_SESSION_FILTER,
      readSessionLogs: !NO_SESSION_LOGS_MODE
    });
    discoveryObservation = universal.observation || null;
    if (universal.nodes.length > 0) {
      discoveryMode = 'universal';
      universalTmuxTargets.clear();
      for (const [seatId, target] of universal.tmuxTargets.entries()) {
        if (isValidTmuxTarget(target)) {
          boundedMapSet(universalTmuxTargets, seatId, target, MAX_GUIDANCE_CACHE);
        }
      }
      resolvedAvailableRigs = universal.availableRigs;
      if (typeof universalTmuxProvider?.observeNodes === 'function') {
        universalTmuxProvider.observeNodes(universal.nodes, universal.tmuxTargets);
      }
      nodes = (rigKey === 'all')
        ? universal.nodes
        : universal.nodes.filter(n => n.rigId === rigKey);
      if (!Array.isArray(resolvedHistory.ganttItems) || resolvedHistory.ganttItems.length === 0) {
        resolvedHistory = {
          ...resolvedHistory,
          ganttItems: buildUniversalGanttItems(nodes)
        };
        resolvedHistoryRev = `univ:${resolvedHistory.ganttItems.length}`;
      }
    }
  }

  if (discoveryMode === 'openrig' && nodes.length > 0) {
    nodes = await enrichOpenRigTerminalPrompts(nodes, { allowBackgroundSWR: true });
    // Slice 31: honest cwd-based JSONL context fallback for terminal-runtime OpenRig seats
    if (!NO_SESSION_LOGS_MODE && nodes.some(n => n && n.runtime === 'terminal' && typeof n.contextUsage?.usedPercentage !== 'number' && n.cwd)) {
      const recentTr = await getRecentTranscriptsForFallback();
      nodes = enrichTerminalSeatContextFromTranscripts(nodes, recentTr);
    }
    // Additive non-OpenRig local tmux agent discovery (Claude/Codex/Gemini/Aider/OpenCode/Goose/Devin)
    if (process.env.RIGCOMMANDER_DISABLE_ADDITIVE_TMUX !== '1') {
      const additiveUniversal = await discoverUniversalFleet({
        tmuxBin: TMUX_BIN,
        tmuxSocket: TMUX_SOCKET,
        tmuxSessionFilter: TMUX_SESSION_FILTER,
        readSessionLogs: false
      }).catch(() => null);
      if (additiveUniversal && additiveUniversal.nodes.length > 0) {
        const merged = mergeAdditiveUniversalFleet({
          existingNodes: nodes,
          existingRigs: resolvedAvailableRigs,
          universal: additiveUniversal,
          rigKey
        });
        for (const r of merged.addedRigs) resolvedAvailableRigs.push(r);
        for (const n of merged.addedNodes) nodes.push(n);
        for (const [seatId, target] of merged.addedTmuxTargets.entries()) {
          boundedMapSet(universalTmuxTargets, seatId, target, MAX_GUIDANCE_CACHE);
        }
        if (merged.addedNodes.length > 0) {
          if (typeof universalTmuxProvider?.observeNodes === 'function') {
            universalTmuxProvider.observeNodes(merged.addedNodes, merged.addedTmuxTargets);
          }
          const extraGantt = buildUniversalGanttItems(merged.addedNodes);
          if (extraGantt.length > 0) {
            resolvedHistory = {
              ...resolvedHistory,
              ganttItems: [...(Array.isArray(resolvedHistory.ganttItems) ? resolvedHistory.ganttItems : []), ...extraGantt]
            };
          }
        }
      }
    }
  }

  // Additive multi-vendor swarm discovery (Antigravity /swarm, Claude Teams, Codex subagents)
  const disableSwarm = process.env.RIGCOMMANDER_DISABLE_SWARM === '1' || NO_SESSION_LOGS_MODE;
  const [swarmBundle] = await Promise.all([
    disableSwarm
      ? Promise.resolve(null)
      : discoverSwarmFleets({ driftGuard: providerDriftGuard, includeKilled: false }).catch(() => null),
    providerDriftGuard.probeAllProviders().catch(() => null)
  ]);

  let resolvedSwarms = [];
  let resolvedSwarmEdges = [];
  let rawGitWorktreeNodes = [];
  const driftFindings = [];

  if (swarmBundle) {
    const matchesRig = item => {
      if (rigKey === 'all') return true;
      const itemRig = item?.rigId || (typeof item?.canonicalSessionName === 'string' && item.canonicalSessionName.includes('@') ? item.canonicalSessionName.split('@').pop() : '');
      return itemRig === rigKey;
    };
    const seenNodeIds = new Set(nodes.map(n => n && n.canonicalSessionName).filter(Boolean));
    const seenRigIds = new Set(resolvedAvailableRigs.map(r => r && (r.id || r.rigId || r.name)).filter(Boolean));

    for (const sRig of (swarmBundle.availableRigs || [])) {
      const rId = sRig?.id || sRig?.rigId || sRig?.name;
      if (rId && !seenRigIds.has(rId)) {
        seenRigIds.add(rId);
        resolvedAvailableRigs.push(sRig);
      }
    }
    const matchingSwarmNodes = (swarmBundle.nodes || []).filter(matchesRig);
    for (const sn of matchingSwarmNodes) {
      if (sn && sn.canonicalSessionName && !seenNodeIds.has(sn.canonicalSessionName)) {
        seenNodeIds.add(sn.canonicalSessionName);
        nodes.push(sn);
      }
    }
    if (discoveryMode === 'none' && matchingSwarmNodes.length > 0) {
      discoveryMode = 'swarm';
    }
    resolvedSwarms = (swarmBundle.swarms || []).filter(s => rigKey === 'all' || s?.rig?.id === rigKey || s?.rigId === rigKey);
    resolvedSwarmEdges = (swarmBundle.edges || []).filter(e => {
      if (rigKey === 'all') return true;
      return seenNodeIds.has(e?.from) || seenNodeIds.has(e?.to);
    });
    if (Array.isArray(swarmBundle.ganttItems) && swarmBundle.ganttItems.length > 0) {
      const swarmGantt = swarmBundle.ganttItems.filter(it => rigKey === 'all' || it?.rigId === rigKey || seenNodeIds.has(it?.from) || seenNodeIds.has(it?.to));
      if (swarmGantt.length > 0) {
        resolvedHistory = {
          ...resolvedHistory,
          ganttItems: [...(Array.isArray(resolvedHistory.ganttItems) ? resolvedHistory.ganttItems : []), ...swarmGantt]
        };
        resolvedHistoryRev = `${resolvedHistoryRev}:sw${swarmBundle.stats?.clusterCount || 0}`;
      }
    }
    rawGitWorktreeNodes = (swarmBundle.gitWorktrees || []).filter(matchesRig);
    if (Array.isArray(swarmBundle.driftFindings)) driftFindings.push(...swarmBundle.driftFindings);
  }
  const driftStatus = providerDriftGuard.getStatus();
  if (Array.isArray(driftStatus?.findings) && driftStatus.findings.length > 0) {
    const seenDriftIds = new Set(driftFindings.map(f => f && f.id).filter(Boolean));
    for (const f of driftStatus.findings) {
      if (f && f.id && !seenDriftIds.has(f.id)) driftFindings.push(f);
    }
  }
  latestDriftFindings = driftFindings;

  const gitRadarNodes = rawGitWorktreeNodes.length > 0 ? [...nodes, ...rawGitWorktreeNodes] : nodes;
  const openrigHome = process.env.OPENRIG_HOME || undefined;
  const shouldProbeHealthz = discoveryMode === 'openrig' || (!forceUniversal && effectiveRigs.length > 0);

  const [decisions, usageReport, gitRadarBundle, controlPlaneData] = await Promise.all([
    getRecentDecisionsCached(15, nodes),
    buildSeatUsageReport(nodes),
    getGitRadarCached(rigKey, gitRadarNodes, { forceRefresh: forceGit }),
    probeControlPlane({
      openrigHome,
      activeQueue: Array.isArray(activeQueue) ? activeQueue : [],
      nodes,
      nowMs: Date.now(),
      daemonUrl: resolveOpenRigDaemonUrl(),
      fetchFn: typeof fetch === 'function' ? fetch : null,
      probeHealthz: shouldProbeHealthz
    }).catch(() => null)
  ]);

  const guidanceMap = Object.assign({}, DEFAULT_SEAT_GUIDANCE);
  for (const node of nodes) {
    const seatName = node.canonicalSessionName || node.logicalId;
    if (seatName && !guidanceMap[seatName]) {
      guidanceMap[seatName] = await resolveSeatGuidance(seatName, node);
    }
  }
  const guidanceRev = 'g:' + crypto
    .createHash('sha1')
    .update(Object.keys(guidanceMap).sort().join('|'))
    .digest('hex')
    .slice(0, 12);

  const parkedSeats = {};
  for (const p of parkedArrays) {
    if (p && p.rig && Array.isArray(p.rig.seats)) {
      for (const s of p.rig.seats) {
        if (s.sessionName) {
          parkedSeats[s.sessionName] = {
            parked: s.parked === true,
            reason: s.reason || '',
            heldCount: (s.obligations && s.obligations.heldCount) || 0,
            openCount: (s.obligations && s.obligations.openCount) || 0,
            unhealthyHeldCount: (s.obligations && s.obligations.unhealthyHeldCount) || 0
          };
        }
      }
    }
  }

  for (const node of nodes) {
    const seatId = node && node.canonicalSessionName;
    if (seatId) {
      boundedMapSet(latestSeatBaselines, seatId, extractSeatBaseline(node, parkedSeats[seatId] || null), MAX_GUIDANCE_CACHE);
    }
  }
  actionAudit.reconcileWithTelemetry(nodes, parkedSeats);

  const payload = {
    timestamp: new Date().toISOString(),
    requestedRig: rigKey,
    discoveryMode,
    startupObservation: {
      registry: { status: Array.isArray(registryRows) ? 'ok' : 'unknown', checkedAt: registryCheckedAt },
      discovery: discoveryMode === 'openrig' && nodesArrays.every(Array.isArray)
        ? { status: 'ok', source: 'openrig', checkedAt: new Date().toISOString() }
        : discoveryObservation || { status: 'unknown', source: discoveryMode, checkedAt: new Date().toISOString() }
    },
    readOnlyMode: Boolean(READ_ONLY_MODE),
    tmuxSocket: TMUX_SOCKET || '',
    tmuxSessions: Array.isArray(TMUX_SESSION_FILTER) && TMUX_SESSION_FILTER.length > 0 ? TMUX_SESSION_FILTER.join(',') : '',
    historyRev: resolvedHistoryRev,
    guidanceRev,
    gitRadarRev: (gitRadarBundle && gitRadarBundle.rev) || EMPTY_GIT_RADAR.rev,
    availableRigs: resolvedAvailableRigs,
    nodes,
    activeQueue: Array.isArray(activeQueue) ? activeQueue : [],
    decisions,
    history: resolvedHistory,
    parkedSeats,
    seatCompactions: seatCompactions || {},
    seatGuidance: guidanceMap,
    seatUsage: usageReport.seatUsage,
    fleetUsageSummary: usageReport.fleetUsageSummary,
    gitRadar: (gitRadarBundle && gitRadarBundle.data) || EMPTY_GIT_RADAR,
    actionAudit: actionAudit.list(30),
    guardrails: {
      breaker: circuitBreaker.getState(),
      telegram: telegramBridge.getStatus(),
      playbooks: playbookEngine.getState()
    },
    autoConsent: autoConsent.getState(),
    update: selfUpdater.getStatus(),
    evaluator: aiEvaluator.getTelemetrySummary(),
    controlPlane: controlPlaneData || null,
    swarms: resolvedSwarms,
    swarmEdges: resolvedSwarmEdges,
    providerDrift: driftStatus || null,
    intelligence: null
  };

  const closedShiftsForEval = shiftLedger ? shiftLedger.listShifts(12) : [];
  fleetIntelligence.ingestSnapshot({ ...payload, closedShifts: closedShiftsForEval });
  payload.intelligence = fleetIntelligence.getLatestReport(rigKey);
  if (rigKey === 'all') {
    const newShiftEvents = shiftHistory.ingestTelemetry(payload);
    for (const ev of newShiftEvents) {
      if (ev && ev.kind !== 'checkpoint') {
        sseHub.publishShiftEvent(ev);
      }
    }
  }
  payload.shiftHistoryMeta = shiftHistory.getSummaryMeta();
  payload.shiftLedger = shiftLedger ? {
    activeShift: shiftLedger.getActiveShift(),
    recentShifts: closedShiftsForEval.slice(0, 8).map(s => ({
      shiftId: s.shiftId,
      label: s.label,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      note: s.note || '',
      kpis: s.kpis || {}
    }))
  } : null;
  const shiftDecisionCutoff = Date.now() - 48 * 3600 * 1000;
  payload.shiftDecisionEvents = shiftHistory.events
    .filter(ev => ev && ev.tsMs >= shiftDecisionCutoff && ev.kind !== 'checkpoint' && ev.kind !== 'seat_state')
    .slice(-30)
    .reverse();
  latestFleetSnapshot = payload;
  if (!READ_ONLY_MODE && (sseHub.hasActiveSubscribers() || Date.now() - lastTelemetryClientAt < 25000)) {
    void resilience.observeTelemetry(payload).catch(err => console.warn('Resilience observation failed:', err.code || err.name));
  }
  sseHub.publishTelemetryBundle(rigKey, payload);

  if (rigKey === 'all') setImmediate(async () => {
    try {
      const prevEventsLen = (circuitBreaker.getState().events || []).length;
      await circuitBreaker.evaluate({
        nodes,
        seatUsage: usageReport.seatUsage,
        fleetUsageSummary: usageReport.fleetUsageSummary,
        sliceStats: (history && history.sliceStats) || {}
      });
      const nextBreaker = circuitBreaker.getState();
      const nextEvents = nextBreaker.events || [];
      if (nextEvents.length > prevEventsLen) {
        const latestTrip = nextEvents[0];
        if (latestTrip) {
          shiftHistory.recordGuardrailEvent({
            severity: 'critical',
            rigId: 'all',
            seatId: latestTrip.seatId || null,
            key: `breaker:${latestTrip.ts || Date.now()}`,
            title: `Budget Circuit-Breaker: ${latestTrip.reason || latestTrip.rule || 'tripped'}`,
            detail: latestTrip.detail || latestTrip.actionTaken || 'Guardrail triggered.',
            meta: { rule: latestTrip.rule || null, armed: Boolean(nextBreaker.armed) }
          });
        }
      }
    } catch {
      // non-blocking breaker error
    }
    if (!READ_ONLY_MODE) {
      try {
        await playbookEngine.evaluateAndRun({
          nodes,
          parkedSeats,
          activeQueue,
          gitRadar: payload.gitRadar,
          intelligence: payload.intelligence || null,
          actionAudit: actionAudit.list(40),
          breakerState: circuitBreaker.getState()
        });
      } catch {
        // non-blocking playbook error
      }
    }
    const hasActiveClient = sseHub.hasActiveSubscribers() || Date.now() - lastTelemetryClientAt < 25000;
    const autoConsentActive = !READ_ONLY_MODE && hasActiveClient && autoConsent.isObservingActive();
    const allowTelegramNotify = !READ_ONLY_MODE && telegramBridge.isConfigured();
    if (allowTelegramNotify && payload.intelligence && Array.isArray(payload.intelligence.allFindings)) {
      for (const f of payload.intelligence.allFindings) {
        if (f && f.severity === 'p1_high' && (f.detectorId === 'finops.qa_tax' || f.detectorId === 'epics.stalled_shift')) {
          try {
            await telegramBridge.notifyEpicAlert(f);
          } catch {
            // non-blocking alert notification failure
          }
        }
      }
    }
    if (allowTelegramNotify || aiEvaluator.canAutoRunLocalS1() || autoConsentActive) {
      const liveBreaker = circuitBreaker.getState();
      const liveConflicts = payload.gitRadar
        ? {
            conflicts: payload.gitRadar.conflicts || [],
            unmergedWorkspaces: payload.gitRadar.unmergedWorkspaces || []
          }
        : null;
      if (autoConsentActive) {
        autoConsent.reconcileSeatStates(nodes);
      }
      for (const n of nodes) {
        if (n?.capabilities?.canCaptureTmux === false) continue;
        const disp = (n && n.activityState && n.activityState.display) || '';
        const needsCount = (n && n.activityState && n.activityState.needsInput && n.activityState.needsInput.count) || 0;
        if ((disp === 'needs-input' || needsCount > 0) && n.canonicalSessionName) {
          try {
            const scr = await captureSeatScreen(n.canonicalSessionName, 64);
            if (autoConsentActive) {
              await autoConsent.observeSeat({
                seat: n,
                seatId: n.canonicalSessionName,
                rigId: n.rigName || n.rigId || '',
                screenText: scr,
                breakerState: liveBreaker,
                gitConflicts: liveConflicts
              });
            }
            if (allowTelegramNotify) {
              await telegramBridge.notifyHitlPrompt(n.canonicalSessionName, scr);
            }
            if (aiEvaluator.canAutoRunLocalS1()) {
              await aiEvaluator.runEvaluation({
                scope: 'seat',
                targetId: n.canonicalSessionName,
                requestedTier: 'auto',
                seat: n,
                nodes,
                openQueue: activeQueue,
                findings: (payload.intelligence && payload.intelligence.allFindings) || [],
                screenText: scr,
                auditRecords: actionAudit.list(15, n.canonicalSessionName),
                lang: 'ru'
              });
            }
          } catch {
            // ignore capture/auto-consent/telegram/evaluator transient failure
          }
        }
      }
    }
  });

  const bundle = {
    ts: Date.now(),
    payload,
    historyRev: resolvedHistoryRev,
    guidanceRev,
    gitRadarRev: payload.gitRadarRev,
    variants: new Map() // variantKey -> Promise<{ json, gzip }>
  };
  boundedMapSet(telemetryCacheByRig, rigKey, bundle, 12);
  return bundle;
}

function getTelemetryBundle(requestedRig = 'all', { forceRefresh = false } = {}) {
  const rigKey = requestedRig || 'all';
  const cached = telemetryCacheByRig.get(rigKey);
  const now = Date.now();

  if (!forceRefresh && cached && now - cached.ts < TELEMETRY_FRESH_TTL_MS) {
    return Promise.resolve(cached);
  }

  const trigger = () => {
    if (!telemetryInFlightByRig.has(rigKey)) {
      const p = assembleTelemetryBundle(rigKey, { forceGit: forceRefresh })
        .finally(() => { telemetryInFlightByRig.delete(rigKey); });
      telemetryInFlightByRig.set(rigKey, p);
    }
    return telemetryInFlightByRig.get(rigKey);
  };

  if (!forceRefresh && cached && now - cached.ts < TELEMETRY_SWR_MAX_MS) {
    void trigger(); // Stale-while-revalidate: serve instant warm snapshot while refreshing once in background
    return Promise.resolve(cached);
  }

  return trigger();
}

async function getSerializedTelemetryVariant(bundle, { skipHistory = false, skipGuidance = false, skipGitRadar = false } = {}) {
  const key = `${skipHistory ? 'nh' : 'h'}:${skipGuidance ? 'ng' : 'g'}:${skipGitRadar ? 'nr' : 'r'}`;
  if (!bundle.variants.has(key)) {
    const obj = (!skipHistory && !skipGuidance && !skipGitRadar)
      ? bundle.payload
      : {
          ...bundle.payload,
          ...(skipHistory ? { history: undefined, historyUnchanged: true } : {}),
          ...(skipGuidance ? { seatGuidance: undefined, guidanceUnchanged: true } : {}),
          ...(skipGitRadar ? { gitRadar: undefined, gitRadarUnchanged: true } : {})
        };
    bundle.variants.set(key, serializeTelemetryVariant(obj));
  }
  return bundle.variants.get(key);
}

async function fetchQueueItemContextDetail(qitemId, { execFn = execWithStatus, rigBin = RIG_BIN } = {}) {
  const safeId = String(qitemId || '').trim();
  if (!safeId || !/^[a-zA-Z0-9._:-]{3,120}$/.test(safeId)) {
    return { ok: false, statusCode: 400, error: 'Invalid qitem identifier' };
  }
  const cached = queueItemDetailCache.get(safeId);
  if (cached && Date.now() - cached.ts < QUEUE_ITEM_DETAIL_TTL_MS) {
    return { ok: true, statusCode: 200, ...cached.payload, cached: true };
  }

  let rawItem = null;
  const res = await execFn(rigBin, ['queue', 'show', safeId, '--full', '--json'], 12000);
  if (res.ok && res.stdout) {
    try {
      const parsed = JSON.parse(res.stdout);
      rawItem = Array.isArray(parsed) ? (parsed[0] || null) : parsed;
    } catch {
      rawItem = null;
    }
  }

  const combinedQueue = [
    ...(Array.isArray(cachedHistory.rawQueue) ? cachedHistory.rawQueue : []),
    ...(Array.isArray(latestFleetSnapshot?.activeQueue) ? latestFleetSnapshot.activeQueue : [])
  ];
  if (!rawItem) {
    rawItem = combinedQueue.find(q => (q && (q.qitemId || q.id)) === safeId) || null;
  }
  if (!rawItem) {
    return { ok: false, statusCode: 404, error: `Queue item ${safeId} not found` };
  }

  const item = extractItemContextMeta(rawItem);
  const graph = buildSharedContextGraph([...combinedQueue, rawItem]);
  const lineage = graph.getLineage(item);
  const artifacts = extractContextArtifacts(`${item.summary}\n${item.body}\n${item.resolution}`, {
    selfId: item.id,
    evidenceRef: item.evidenceRef
  });
  const relatedDecisions = matchRelatedDecisions(latestFleetSnapshot?.decisions || [], item);

  const payload = { item, artifacts, lineage, relatedDecisions };
  boundedMapSet(queueItemDetailCache, safeId, { ts: Date.now(), payload }, 80);
  return { ok: true, statusCode: 200, ...payload, cached: false };
}

async function sendToSeat({ req, json, body: payload }) {
  if (READ_ONLY_MODE) {
    await json(403, READ_ONLY_ERROR_BODY);
    return;
  }
  const seat = String(payload.seat || '').trim();
  const text = String(payload.text || '');
  const type = String(payload.type || 'msg').trim(); // 'msg' | 'raw' | 'key' | 'interact'
  const actionId = String(payload.actionId || '').trim();
  const evalId = String(payload.evalId || '').trim() || null;
  const baseline = latestSeatBaselines.get(seat) || null;

  if (!/^[a-zA-Z0-9._@-]+$/.test(seat)) {
    await json(400, { ok: false, error: 'Invalid seat identifier' });
    return;
  }
  if (!isSeatAllowedByTmuxFilter(seat)) {
    await json(403, { ok: false, code: 'TMUX_SCOPE_DENIED', error: 'Seat is outside --tmux-session allowlist' });
    return;
  }

  // Server-side duplicate-dispatch / double-click idempotency guard
  const idempotencyKey = String(req.headers['x-idempotency-key'] || payload.idempotencyKey || '').trim();
  const isScopeStep = type === 'key' && (text === 'Left' || text === 'Right' || actionId === 'adjust_prompt_scope');
  const semanticKey = buildSeatSendKey(seat, type, text);
  const idem = sendIdempotency.begin({
    idempotencyKey,
    seatId: seat,
    semanticKey,
    semanticTtlMs: isScopeStep ? 160 : null
  });
  if (idem.action === 'replay') {
    await json(idem.status, idem.body);
    return;
  }
  if (idem.action === 'reject') {
    await json(idem.status, { ok: false, deduplicated: true, error: idem.reason });
    return;
  }

  // Cancel any pending/in-flight auto-consent timer immediately before manual dispatch
  autoConsent.cancelPending({ seatId: seat, recordOperatorCancel: true });

  const universalTarget = universalTmuxTargets.get(seat);
  const tmuxTarget = universalTarget && isValidTmuxTarget(universalTarget) ? universalTarget : seat;

  let output = '';
  try {
    if (type === 'key') {
      // Specific tmux keystrokes validated against strict allowlist (prevents flag injection)
      const keyArgs = parseAllowedTmuxKeys(text);
      if (!keyArgs) {
        actionAudit.record({ actionId, seatId: seat, type, payload: text, httpStatus: 400, ok: false, baseline });
        const errBody = { ok: false, error: 'Disallowed tmux keystroke' };
        idem.complete(400, errBody);
        await json(400, errBody);
        return;
      }
      if (payload.expectedPromptHash || payload.expectedScreenTail) {
        const toctou = await verifyManualHitlPromptUnchanged(seat, {
          expectedPromptHash: payload.expectedPromptHash,
          expectedScreenTail: payload.expectedScreenTail
        });
        if (!toctou.ok) {
          actionAudit.record({ actionId, evalId, seatId: seat, type, payload: text, httpStatus: 409, ok: false, baseline });
          idem.complete(409, toctou);
          await json(409, toctou);
          return;
        }
      }
      output = await sendAllowedTmuxKeys(tmuxTarget, keyArgs);
      terminalPromptProbeCache.delete(seat);
    } else if (type === 'raw') {
      // Harness-aware hygiene and deduplication:
      // 1. Normalize and deduplicate repeated slash commands (e.g. /compact/compact -> /compact)
      let cleanText = text.trim();
      cleanText = cleanText.replace(/(\/[a-zA-Z0-9_-]+)\1+/g, '$1');

      // 2. Pi harness guard: Pi (DeepSeek) does not support slash commands (check actual runtime/model, not seat name)
      const targetNode = (latestFleetSnapshot?.nodes || []).find(n => n && n.canonicalSessionName === seat) || null;
      const isPiSeat = targetNode
        ? isPiHarness({ id: seat, harness: targetNode.runtime || targetNode.harness || '', model: targetNode.model || '' })
        : /(?:^|[-_@])pi(?:[-_@]|$)/i.test(seat);
      if (isPiSeat && cleanText.startsWith('/compact')) {
        actionAudit.record({ actionId, seatId: seat, type, payload: cleanText, httpStatus: 400, ok: false, baseline });
        const errBody = { ok: false, error: 'Харнес Pi (DeepSeek) не поддерживает команду /compact. Используйте ротацию сиденья.' };
        idem.complete(400, errBody);
        await json(400, errBody);
        return;
      }

      // 3. Deliver cleanly via native `rig send --raw` (two-step paste + input-box guard)
      //    for OpenRig seats, or paced TUI-safe tmux sequence for standalone universal panes.
      const rawRes = await dispatchRawCommand({
        seat,
        cleanText,
        universalTarget: universalTarget && isValidTmuxTarget(universalTarget) ? universalTarget : null
      });
      if (!rawRes.ok) {
        actionAudit.record({ actionId, evalId, seatId: seat, type, payload: cleanText, httpStatus: rawRes.statusCode, ok: false, baseline });
        const errBody = { ok: false, error: rawRes.error };
        idem.complete(rawRes.statusCode, errBody);
        await json(rawRes.statusCode, errBody);
        return;
      }
      output = rawRes.output;
    } else if (type === 'interact') {
      if (universalTarget) {
        if (await isPaneInBareShell(tmuxTarget)) {
          actionAudit.record({ actionId, evalId, seatId: seat, type, payload: text, httpStatus: 409, ok: false, baseline });
          const errBody = { ok: false, code: 'BARE_SHELL_REFUSED', error: 'Target pane is at a bare OS shell — refusing to send prompt text as a shell command.' };
          idem.complete(409, errBody);
          await json(409, errBody);
          return;
        }
        await safeTextExec(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['send-keys', '-t', tmuxTarget, '-l', text]));
        output = await safeTextExec(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['send-keys', '-t', tmuxTarget, 'Enter']));
      } else {
        output = await safeTextExec(RIG_BIN, [
          'send',
          '--dangerously-interact',
          '--reason', 'Dashboard interactive prompt answer',
          seat,
          text
        ]);
        if (!output || /\b(?:Error|refused)\b/i.test(output)) {
          actionAudit.record({ actionId, evalId, seatId: seat, type, payload: text, httpStatus: 409, ok: false, baseline });
          const errBody = { ok: false, code: 'INTERACT_REFUSED', error: (output || 'OpenRig refused interactive send (target process unverified or exited to shell).').trim().slice(0, 220) };
          idem.complete(409, errBody);
          await json(409, errBody);
          return;
        }
      }
    } else {
      // Standard rig send (or direct tmux send-keys for universal standalone tmux panes)
      if (universalTarget) {
        if (await isPaneInBareShell(tmuxTarget)) {
          actionAudit.record({ actionId, evalId, seatId: seat, type, payload: text, httpStatus: 409, ok: false, baseline });
          const errBody = { ok: false, code: 'BARE_SHELL_REFUSED', error: 'Target pane is at a bare OS shell — refusing to send message as a shell command.' };
          idem.complete(409, errBody);
          await json(409, errBody);
          return;
        }
        await safeTextExec(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['send-keys', '-t', tmuxTarget, '-l', text]));
        output = await safeTextExec(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['send-keys', '-t', tmuxTarget, 'Enter']));
      } else {
        output = await safeTextExec(RIG_BIN, ['send', seat, text]);
      }
    }

    const auditRec = actionAudit.record({ actionId, evalId, seatId: seat, type, payload: text, httpStatus: 200, ok: true, baseline });
    aiEvaluator.invalidateSeat(seat);
    terminalPromptProbeCache.delete(seat);
    invalidateTelemetryCache();
    schedulePostActionSseRefresh(seat, 'send');
    const okBody = { ok: true, execId: auditRec.execId, seat, type, text, output: (output || '').trim() };
    idem.complete(200, okBody);
    await json(200, okBody);
  } catch (innerErr) {
    idem.abort();
    throw innerErr;
  }
}

const apiRoutes = new Map();
const registry = {
  get: (path, handler) => apiRoutes.set(path, { method: 'GET', handler }),
  post: (path, handler) => apiRoutes.set(path, { method: 'POST', handler })
};
const getFleetSnapshot = () => latestFleetSnapshot;
const getPort = () => server.address()?.port || PORT;
const guardrailStatus = ({ json }) => json(200, {
  timestamp: new Date().toISOString(),
  breaker: circuitBreaker.getState(),
  telegram: telegramBridge.getStatus(),
  playbooks: playbookEngine.getState()
});

// resolvedStateDir is parsed early near top-of-file so all stateful stores honor --state-dir.

const seatPaneEpochCache = new Map();
async function resolveLiveSeatSessionEpoch(seatId, seatNode = null, { fresh = false } = {}) {
  const node = seatNode || (latestFleetSnapshot?.nodes || []).find(
    n => n && (n.canonicalSessionName || n.seatId || n.id) === seatId
  ) || null;
  if (seatId && /^[a-zA-Z0-9._@-]+$/.test(seatId)) {
    const universalTarget = universalTmuxTargets.get(seatId);
    const hasLiveTarget = Boolean((universalTarget && isValidTmuxTarget(universalTarget)) || node);
    if (hasLiveTarget) {
      const cached = seatPaneEpochCache.get(seatId);
      if (!fresh && cached && Date.now() - cached.ts < 3000) {
        return cached.epoch;
      }
      const tmuxTarget = universalTarget && isValidTmuxTarget(universalTarget) ? universalTarget : seatId;
      const res = await execWithStatus(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['display-message', '-p', '-t', tmuxTarget, '#{pane_id}:#{pane_pid}']), 3000);
      const out = (res.ok && res.stdout) ? res.stdout.trim() : '';
      if (/^%\d+:\d+$/.test(out)) {
        const epoch = `tmux:${out}`;
        boundedMapSet(seatPaneEpochCache, seatId, { ts: Date.now(), epoch }, MAX_GUIDANCE_CACHE);
        return epoch;
      }
    }
  }
  return deriveSeatSessionEpoch(node);
}

async function executeAutoConsentOptionOne({
  seatId, rigId, keyStroke, evalId, commandPreview, matchedProfile, sourceScope, grantId, promptHash
}) {
  if (READ_ONLY_MODE) {
    return { ok: false, code: 'READ_ONLY_MODE', error: READ_ONLY_ERROR_BODY.error };
  }
  if (keyStroke !== '1 Enter') {
    return { ok: false, error: 'Auto-consent strictly permits Option 1 ("1 Enter") only' };
  }
  if (!/^[a-zA-Z0-9._@-]+$/.test(String(seatId || ''))) {
    return { ok: false, error: 'Invalid seat identifier' };
  }

  // Share per-seat single-flight lock & 1.5s semantic dedupe with /api/send
  const semanticKey = buildSeatSendKey(seatId, 'key', '1 Enter');
  const idem = sendIdempotency.begin({ seatId, semanticKey });
  if (idem.action !== 'proceed') {
    return {
      ok: false,
      deduplicated: true,
      auditRecorded: true,
      shiftRecorded: true,
      error: idem.reason || `Another command to ${seatId} is already in flight`
    };
  }

  try {
    const baseline = latestSeatBaselines.get(seatId) || null;
    const universalTarget = universalTmuxTargets.get(seatId);
    const tmuxTarget = universalTarget && isValidTmuxTarget(universalTarget) ? universalTarget : seatId;
    const sendRes = await execWithStatus(TMUX_BIN, buildTmuxArgs(TMUX_SOCKET, ['send-keys', '-t', tmuxTarget, '1', 'Enter']), 8000);
    const ok = Boolean(sendRes && sendRes.ok);
    const safePreview = stripAnsiAndRedact(String(commandPreview || ''), { redactPaths: true }).text
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 96);
    const safeErr = ok
      ? ''
      : stripAnsiAndRedact(String((sendRes && sendRes.output) || 'tmux send-keys failed'), { redactPaths: true }).text
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, 140);
    const rec = actionAudit.record({
      actionId: 'answer_prompt_option',
      evalId: evalId || `auto_consent:${matchedProfile || 'policy'}:${sourceScope || 'scope'}`,
      seatId,
      type: 'auto_consent',
      payload: `1 Enter${safePreview ? ` (${safePreview})` : ''}`,
      httpStatus: ok ? 200 : 502,
      ok,
      baseline
    });
    shiftHistory.recordGuardrailEvent({
      severity: ok ? 'info' : 'warn',
      rigId: rigId || 'all',
      seatId,
      key: `auto_consent:${seatId}:${String(promptHash || '').slice(0, 18)}:${Date.now()}`,
      title: `Auto-Consent (${matchedProfile || 'policy'}/${sourceScope || 'scope'}) → ${seatId}`,
      detail: ok
        ? `Dispatched 1 Enter${safePreview ? `: ${safePreview}` : ''}`
        : `Dispatch failed: ${safeErr || 'tmux error'}`,
      meta: {
        profile: matchedProfile || null,
        sourceScope: sourceScope || null,
        grantId: grantId || null,
        promptHash: String(promptHash || '').slice(0, 23),
        keyStroke: '1 Enter',
        execId: rec.execId
      }
    });
    if (ok) {
      terminalPromptProbeCache.delete(seatId);
      aiEvaluator.invalidateSeat(seatId);
      invalidateTelemetryCache();
      schedulePostActionSseRefresh(seatId, 'auto_consent');
      idem.complete(200, { ok: true, execId: rec.execId });
    } else {
      idem.abort();
    }
    return {
      ok,
      execId: rec.execId,
      auditRecorded: true,
      shiftRecorded: true,
      output: (sendRes && sendRes.output) || '',
      error: ok ? undefined : (safeErr || 'tmux send-keys failed')
    };
  } catch (err) {
    idem.abort();
    throw err;
  }
}

const autoConsent = new AutoConsentEngine({
  ...(READ_ONLY_MODE
    ? { configPath: null, initialConfig: { enabled: false, mode: 'dry_run', masterPaused: false } }
    : { stateDir: resolvedStateDir }),
  captureSeatScreen: (seatId, lines = 64) => captureSeatScreen(seatId, lines),
  getSeatSessionEpoch: (seatId, seatNode, opts) => resolveLiveSeatSessionEpoch(seatId, seatNode, opts),
  getLiveContext: async (seatId) => {
    const snap = latestFleetSnapshot || {};
    const node = (snap.nodes || []).find(n => n && (n.canonicalSessionName || n.seatId || n.id) === seatId) || null;
    const epoch = await resolveLiveSeatSessionEpoch(seatId, node, { fresh: true });
    return {
      seat: node,
      breakerState: circuitBreaker.getState(),
      gitConflicts: snap.gitRadar
        ? {
            conflicts: snap.gitRadar.conflicts || [],
            unmergedWorkspaces: snap.gitRadar.unmergedWorkspaces || []
          }
        : null,
      seatSessionEpoch: epoch
    };
  },
  dispatchOptionOne: (args) => executeAutoConsentOptionOne(args),
  advisoryS1Checker: async ({ seat, seatId, screenText }) => {
    const s1Cfg = aiEvaluator.config && aiEvaluator.config.system1;
    if (!s1Cfg || !s1Cfg.enabled || s1Cfg.dialect === 'disabled') {
      return { veto: false, skipped: true, reason: 's1_disabled' };
    }
    const snap = latestFleetSnapshot || {};
    const verdict = await aiEvaluator.runEvaluation({
      scope: 'seat',
      targetId: seatId,
      requestedTier: 'system1',
      seat: seat || null,
      nodes: Array.isArray(snap.nodes) ? snap.nodes : [],
      openQueue: Array.isArray(snap.activeQueue) ? snap.activeQueue : [],
      findings: (snap.intelligence && Array.isArray(snap.intelligence.allFindings)) ? snap.intelligence.allFindings : [],
      screenText: screenText || '',
      auditRecords: actionAudit.list(15, seatId),
      lang: 'en'
    });
    if (!verdict || typeof verdict !== 'object') {
      return { veto: false, degraded: true };
    }
    const risk = String(verdict.riskLevel || '').toLowerCase();
    const injProb = Number(verdict.s1Signals?.promptInjectionProb || 0);
    const shouldVeto = Boolean(
      verdict.vetoedByExpert === true ||
      risk === 'block' ||
      risk === 'high' ||
      risk === 'critical' ||
      (Number.isFinite(injProb) && injProb >= 0.7)
    );
    return {
      veto: shouldVeto,
      riskLevel: risk || null,
      promptInjectionProb: Number.isFinite(injProb) ? injProb : 0,
      model: s1Cfg.model || s1Cfg.dialect || null,
      reason: verdict.headline || verdict.rootCause || ''
    };
  },
  actionAudit,
  shiftHistory,
  onEvent: (eventName, data, rigId) => {
    invalidateTelemetryCache();
    broadcastAutoConsentSse(eventName, data, rigId);
  }
});

if (READ_ONLY_MODE) {
  const baseGetState = autoConsent.getState.bind(autoConsent);
  autoConsent.isObservingActive = () => false;
  autoConsent.observeSeat = async () => ({ decision: 'skipped', reason: 'read_only_mode' });
  autoConsent.getState = (nowMs) => {
    const st = baseGetState(nowMs);
    return {
      ...st,
      status: 'disabled',
      readOnlyMode: true,
      config: { ...st.config, enabled: false, mode: 'dry_run' },
      sessionGrants: [],
      pendingApprovals: [],
      activeSummary: {
        ...(st.activeSummary || {}),
        hasActiveScopes: false,
        activeProjectCount: 0,
        activeSeatCount: 0,
        activeSessionGrantCount: 0
      }
    };
  };
}

const universalTmuxProvider = new UniversalTmuxResilienceProvider({
  tmuxBin: TMUX_BIN,
  tmuxSocket: TMUX_SOCKET,
  tmuxSessionFilter: TMUX_SESSION_FILTER
});

const localServiceProvider = new LocalServiceResilienceProvider({
  stateDir: resolvedStateDir,
  ...(process.env.RIGCOMMANDER_SERVICES_CONFIG ? { configPath: String(process.env.RIGCOMMANDER_SERVICES_CONFIG).trim() } : {})
});

const configuredVaultPassphrase = String(process.env.RIGCOMMANDER_VAULT_PASSPHRASE || '');
const configuredVaultDir = String(process.env.RIGCOMMANDER_VAULT_DIR || '').trim();
const configuredStateVault = configuredVaultPassphrase.trim().length >= 8
  ? new SyncFolderVaultAdapter({
      baseDir: configuredVaultDir || resolvedStateDir,
      passphrase: configuredVaultPassphrase,
      allowPlaintextMigration: process.env.RIGCOMMANDER_VAULT_ALLOW_MIGRATION === '1'
    })
  : undefined;

const resilience = new FleetResilienceService({
  stateDir: resolvedStateDir,
  ...(configuredStateVault ? { vault: configuredStateVault } : {}),
  openrigHome: process.env.OPENRIG_HOME || undefined,
  rigBin: RIG_BIN,
  readOnly: READ_ONLY_MODE,
  providers: [
    new OpenRigResilienceProvider({ rigBin: RIG_BIN, daemonUrl: () => resolveOpenRigDaemonUrl() }),
    universalTmuxProvider,
    localServiceProvider
  ],
  actionAudit, shiftHistory,
  notify: async advisory => {
    sseHub.publishShiftEvent(advisory);
    if (!READ_ONLY_MODE && telegramBridge.isConfigured()) {
      await telegramBridge.sendText(
        'Fleet status after wake / Состояние флота после пробуждения: ' + advisory.tier
      );
    }
  }
});
registerResilienceRoutes(registry, resilience, {
  getPluginsStatus: () => (pluginHost.getStatus().uiSlots.length > 0 ? pluginHost.getStatusAsync() : null)
});
registerTelemetryRoutes(registry, {
  getTelemetryBundle, getSerializedTelemetryVariant, fleetIntelligence, fetchQueueItemContextDetail,
  sseHub, captureSeatScreen, markTelemetryClient: () => { lastTelemetryClientAt = Date.now(); }
});
registerGuardrailRoutes(registry, {
  guardrailStatus, actionAudit, circuitBreaker, telegramBridge, aiEvaluator, getFleetSnapshot, captureSeatScreen
});
registerPlaybookRoutes(registry, { guardrailStatus, playbookEngine, sseHub, getFleetSnapshot, actionAudit, circuitBreaker });
registerAutoConsentRoutes(registry, { autoConsent, invalidateTelemetryCache });
registerGitShiftRoutes(registry, {
  getPort, remoteAccess, selfUpdater, getFleetSnapshot, boundedMapSet, getTelemetryBundle, shiftHistory, shiftLedger, sseHub, actionAudit, telegramBridge, readOnlyMode: READ_ONLY_MODE
});

const pluginHost = createPluginHost({
  stateDir: resolvedStateDir,
  envPlugins: process.env.RIGCOMMANDER_PLUGINS || '',
  licensePublicKeyPem: process.env.RIGCOMMANDER_LICENSE_PUBKEY_PEM || '',
  readOnly: READ_ONLY_MODE,
  resilience,
  routeRegistry: registry,
  sseHub,
  shiftHistory
});
registry.get('/api/plugins', async ({ json }) => {
  await json(200, { ok: true, ...(await pluginHost.getStatusAsync()) });
});
async function attachSeatTerminal({ isRemote, json, body: payload }) {
  if (READ_ONLY_MODE) {
    await json(403, READ_ONLY_ERROR_BODY);
    return;
  }
  if (isRemote) {
    await json(403, { ok: false, code: 'LOCAL_ONLY', error: 'Local terminal attach is only available on the host machine.' });
    return;
  }
  const seat = String(payload.seat || '').trim();
  if (!/^[a-zA-Z0-9._@-]+$/.test(seat)) {
    await json(400, { ok: false, error: 'Invalid seat identifier' });
    return;
  }
  if (!isSeatAllowedByTmuxFilter(seat)) {
    await json(403, { ok: false, code: 'TMUX_SCOPE_DENIED', error: 'Seat is outside --tmux-session allowlist' });
    return;
  }
  const universalTarget = universalTmuxTargets.get(seat);
  const rawTarget = universalTarget && isValidTmuxTarget(universalTarget) ? universalTarget : seat;
  const sessionTarget = rawTarget.includes(':') ? rawTarget.split(':')[0] : rawTarget;
  if (!/^[a-zA-Z0-9._:@%-]+$/.test(sessionTarget)) {
    await json(400, { ok: false, error: 'Invalid tmux session target' });
    return;
  }
  const tmuxArgs = buildTmuxArgs(TMUX_SOCKET, ['attach-session', '-t', sessionTarget]);
  const cmdDisplay = ['tmux', ...tmuxArgs].join(' ');

  try {
    if (process.platform === 'darwin') {
      const useITerm = String(process.env.TERM_PROGRAM || '') === 'iTerm.app';
      const escapedCmd = cmdDisplay.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const script = useITerm
        ? `tell application "iTerm" to create window with default profile command "${escapedCmd}"\ntell application "iTerm" to activate`
        : `tell application "Terminal" to do script "${escapedCmd}"\ntell application "Terminal" to activate`;
      await safeTextExec('osascript', ['-e', script], 6000);
      await json(200, { ok: true, launched: true, platform: 'darwin', command: cmdDisplay });
      return;
    }
    if (process.platform === 'linux') {
      const termCmds = [
        ['x-terminal-emulator', ['-e', 'tmux', ...tmuxArgs]],
        ['gnome-terminal', ['--', 'tmux', ...tmuxArgs]]
      ];
      for (const [bin, args] of termCmds) {
        try {
          const child = spawn(bin, args, { detached: true, stdio: 'ignore' });
          child.unref();
          await json(200, { ok: true, launched: true, platform: 'linux', command: cmdDisplay });
          return;
        } catch {
          // try next terminal emulator
        }
      }
    }
    await json(200, { ok: false, launched: false, command: cmdDisplay, error: 'No desktop terminal emulator available' });
  } catch (err) {
    await json(200, { ok: false, launched: false, command: cmdDisplay, error: err?.message || 'Terminal launch failed' });
  }
}

registry.post('/api/send', sendToSeat);
registry.post('/api/attach-terminal', attachSeatTerminal);

registry.get('/api/agents/spawn/context', async ({ json }) => {
  const repoSet = new Set();
  const cachedEntry = telemetryCacheByRig.get('all');
  const cachedAll = cachedEntry?.payload || cachedEntry;
  for (const n of Array.isArray(cachedAll?.nodes) ? cachedAll.nodes : []) {
    const cwd = String(n?.cwd || '').trim();
    if (cwd && path.isAbsolute(cwd)) repoSet.add(cwd);
  }
  const procCwd = process.cwd();
  if (procCwd && path.isAbsolute(procCwd)) repoSet.add(procCwd);
  const suggestedRepos = Array.from(repoSet).slice(0, 12);

  // Discover active OpenRig rigs, pods & pod-local members when daemon is reachable
  let openrigRigs = [];
  try {
    const rawRigs = await fetchDaemonJson('/api/rigs');
    if (Array.isArray(rawRigs) && rawRigs.length > 0) {
      const rigsWithNodes = await Promise.all(
        rawRigs
          .filter(r => r && (r.id || r.rigId) && r.lifecycleState !== 'archived')
          .slice(0, 16)
          .map(async (r) => {
            const rigId = String(r.id || r.rigId);
            const name = String(r.name || r.rigName || rigId);
            const rawNodes = await fetchDaemonJson(`/api/rigs/${encodeURIComponent(rigId)}/nodes`);
            const podsMap = new Map();
            let defaultCwd = '';
            for (const n of Array.isArray(rawNodes) ? rawNodes : []) {
              const lid = String(n?.logicalId || '').trim();
              if (!lid || !lid.includes('.')) continue;
              const dot = lid.indexOf('.');
              const podNs = lid.slice(0, dot);
              const memberId = lid.slice(dot + 1);
              if (!podsMap.has(podNs)) podsMap.set(podNs, []);
              podsMap.get(podNs).push({
                id: memberId,
                logicalId: lid,
                session: String(n?.canonicalSessionName || `${podNs}-${memberId}@${name}`)
              });
              if (!defaultCwd && n?.cwd && path.isAbsolute(n.cwd)) defaultCwd = n.cwd;
            }
            const pods = Array.from(podsMap.entries()).map(([namespace, members]) => ({ namespace, members }));
            return { rigId, name, defaultCwd, pods };
          })
      );
      openrigRigs = rigsWithNodes.filter(r => r.pods.length > 0);
    }
  } catch {
    openrigRigs = [];
  }

  await json(200, {
    ok: true,
    runtimes: SPAWNABLE_RUNTIMES,
    installedRuntimes: detectInstalledRuntimes(),
    openrigAvailable: openrigRigs.length > 0,
    openrigRigs,
    openrigEdgeKinds: OPENRIG_EDGE_KINDS,
    suggestedRepos,
    defaultRepo: suggestedRepos[0] || procCwd || '',
    tmuxSocket: TMUX_SOCKET || '',
    tmuxSessions: TMUX_SESSION_FILTER,
    readOnlyMode: READ_ONLY_MODE
  });
});

registry.post('/api/agents/spawn', async ({ body, json }) => {
  if (body?.mode === 'openrig') {
    const orPayload = {
      rigId: body?.rigId,
      rigName: body?.rigName,
      podNamespace: body?.podNamespace,
      memberId: body?.memberId || body?.taskName,
      role: body?.role,
      label: body?.label,
      runtime: body?.runtime,
      repoPath: body?.repoPath,
      createWorktree: Boolean(body?.createWorktree),
      instructions: body?.instructions,
      peerMemberId: body?.peerMemberId,
      edgeKind: body?.edgeKind
    };
    if (body?.dryRun === true) {
      const plan = buildOpenRigMemberPlan(orPayload);
      return json(plan.ok ? 200 : (plan.status || 400), plan);
    }
    const result = await spawnOpenRigMember(orPayload, { daemonUrl: OPENRIG_DAEMON_URL });
    if (result.ok) {
      telemetryCacheByRig.clear();
      if (typeof sseHub?.notifyFleetChanged === 'function') sseHub.notifyFleetChanged();
    }
    return json(result.ok ? 201 : (result.status || 400), result);
  }

  const payload = {
    runtime: body?.runtime,
    repoPath: body?.repoPath,
    taskName: body?.taskName,
    sessionName: body?.sessionName,
    createWorktree: body?.createWorktree !== false,
    tmuxSocket: TMUX_SOCKET || '',
    tmuxSessionFilter: TMUX_SESSION_FILTER
  };
  if (body?.dryRun === true) {
    const plan = buildSpawnPlan(payload);
    return json(plan.ok ? 200 : (plan.status || 400), plan);
  }
  const result = await spawnIsolatedAgent(payload, { tmuxBin: TMUX_BIN });
  if (result.ok) {
    telemetryCacheByRig.clear();
    if (typeof sseHub?.notifyFleetChanged === 'function') sseHub.notifyFleetChanged();
  }
  return json(result.ok ? 201 : (result.status || 400), result);
});

async function dispatchApi(req, res, url, isRemote) {
  const route = apiRoutes.get(url.pathname);
  const json = (code, data) => sendJson(req, res, code, data);
  const deny = (code, error) => json(code, { ok: false, error });
  const method = String(req.method || 'GET').toUpperCase();
  if (READ_ONLY_MODE && (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE')) {
    return json(403, READ_ONLY_ERROR_BODY);
  }
  const remoteSettings = url.pathname.startsWith('/api/remote/');
  if (isRemote && remoteSettings) {
    return deny(403, 'Remote pairing settings can only be managed locally on the host machine.');
  }
  const updateAction = route?.method === 'POST' && url.pathname.startsWith('/api/update/');
  if (isRemote && updateAction) {
    return deny(403, 'Updates can only be triggered locally on the host machine.');
  }
  const pluginSetupAction = /^\/api\/plugins\/[^/]+\/setup(?:\/|$)/.test(url.pathname);
  if (isRemote && pluginSetupAction) {
    return deny(403, 'Plugin credentials, vaults, and SSH host setup can only be managed locally on the host machine.');
  }
  if (isRemote && url.pathname === '/api/agents/spawn') {
    return deny(403, 'Spawning new local worktrees and tmux sessions is restricted to the local host machine.');
  }
  if (!route) return deny(404, 'Not found');
  if (req.method !== route.method) return deny(405, 'Method not allowed');

  const context = { req, res, url, isRemote, json };
  try {
    if (req.method === 'POST') {
      if (!remoteAccess.isAllowedOrigin(req.headers.origin)) return deny(403, 'Forbidden origin');
      if (!tokenMatches(req.headers['x-deck-token'])) return deny(403, 'Bad or missing deck token');
      const [mediaType] = String(req.headers['content-type'] || '').split(';');
      if (mediaType.trim().toLowerCase() !== 'application/json') return deny(415, 'JSON only');

      const limit = remoteSettings ? 16 * 1024 : 64 * 1024;
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        // The same reader consumes the rest of a rejected request so the connection can be reused.
        if (bytes > limit) continue;
        bytes += chunk.length;
        if (bytes > limit) {
          chunks.length = 0;
          await deny(413, 'Payload too large');
          continue;
        }
        // Update actions have no input fields. Drain and bound their bodies without interpreting them.
        if (!updateAction) chunks.push(chunk);
      }
      if (bytes > limit) return;
      if (!updateAction) {
        try { context.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
        catch (error) {
          if (url.pathname.startsWith('/api/resilience/') || url.pathname.startsWith('/api/auto-consent/')) {
            return deny(400, 'invalid_json');
          }
          throw error;
        }
      }
    }
    await route.handler(context);
  } catch (err) {
    if (!res.destroyed && !res.headersSent) await deny(remoteSettings ? 400 : 500, err.message);
  }
}

const pairRateByIp = new Map();
function checkPairIpRateLimit(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const rec = pairRateByIp.get(ip);
  if (!rec || now - rec.windowStart > 60_000) {
    pairRateByIp.set(ip, { windowStart: now, count: 1 });
    if (pairRateByIp.size > 256) pairRateByIp.delete(pairRateByIp.keys().next().value);
    return true;
  }
  rec.count += 1;
  return rec.count <= 10;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const isRemote = remoteAccess.isRemoteRequest(req);

  // 0.1 Dynamic Live PWA Manifest (always points to Live Deck "/" instead of static "/demo")
  if (url.pathname === '/manifest.webmanifest' && req.method === 'GET') {
    const manifestJson = JSON.stringify(buildLiveManifest(), null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(manifestJson);
    return;
  }

  // 0.2 Public pairing endpoint: exchanges one-time QR token or 8-char PIN for HttpOnly session cookie
  if (url.pathname === '/pair') {
    if (READ_ONLY_MODE) {
      await sendJson(req, res, 403, READ_ONLY_ERROR_BODY);
      return;
    }
    if (req.method === 'GET') {
      // Non-mutating interstitial prevents link previews/scanners from burning one-time QR tokens on GET.
      const code = String(url.searchParams.get('code') || '').trim();
      const hasValid = code && remoteAccess.peekPairingCode(code);
      res.writeHead(hasValid ? 200 : 401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(remoteAccess.renderPairRequiredHtml(hasValid ? { prefillCode: code } : { error: code ? 'Invalid or expired pairing code.' : '' }));
      return;
    }
    if (req.method === 'POST') {
      if (!checkPairIpRateLimit(req)) {
        await sendJson(req, res, 429, { ok: false, error: 'Too many pairing attempts. Wait 60s and retry.' });
        return;
      }
      let bodyStr = '';
      let tooLarge = false;
      req.on('data', chunk => {
        if (tooLarge) return;
        bodyStr += chunk;
        if (bodyStr.length > 8 * 1024) {
          tooLarge = true;
          sendJson(req, res, 413, { ok: false, error: 'Payload too large' }).catch(() => {});
          req.resume();
        }
      });
      req.on('end', async () => {
        if (tooLarge) return;
        const ctype = String(req.headers['content-type'] || '').toLowerCase();
        let code = '';
        const isJson = ctype.includes('application/json');
        if (isJson) {
          try {
            code = String((JSON.parse(bodyStr || '{}')).code || '');
          } catch {
            code = '';
          }
        } else {
          code = String(new URLSearchParams(bodyStr).get('code') || '');
        }
        const result = remoteAccess.consumePairingCode(code, {
          secure: remoteAccess.isHttpsRequest(req),
          userAgent: req.headers['user-agent'] || ''
        });
        if (result.ok) {
          if (isJson) {
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Set-Cookie': result.cookieHeader,
              'Cache-Control': 'no-store'
            });
            res.end(JSON.stringify({ ok: true, redirect: '/?source=qr' }));
          } else {
            res.writeHead(302, {
              Location: '/?source=qr',
              'Set-Cookie': result.cookieHeader,
              'Cache-Control': 'no-store'
            });
            res.end();
          }
          return;
        }
        if (isJson) {
          await sendJson(req, res, 401, { ok: false, error: result.error });
        } else {
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(remoteAccess.renderPairRequiredHtml({ error: result.error }));
        }
      });
      return;
    }
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
    return;
  }

  // 0.3 Remote access gate: unpaired remote clients can only fetch PWA metadata/icons (/sw.js, /assets/icons/*)
  const isPublicPwaAsset =
    req.method === 'GET' &&
    (url.pathname === '/sw.js' || url.pathname.startsWith('/assets/icons/'));
  if (isRemote && !isPublicPwaAsset && !remoteAccess.isAuthenticatedRequest(req)) {
    if (url.pathname.startsWith('/api/')) {
      await sendJson(req, res, 401, { ok: false, error: 'Device pairing required' });
      return;
    }
    res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(remoteAccess.renderPairRequiredHtml());
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    await dispatchApi(req, res, url, isRemote);
    return;
  }

  // 3. Static files (strictly contained within __dirname, safe extensions only)
  const staticTarget = resolveSafeStaticPath(__dirname, url.pathname);
  if (!staticTarget) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  const { resolved: filePath, rel: safeRel, ext } = staticTarget;
  const isDemoRoute = url.pathname === '/demo' || url.pathname === '/demo/';
  try {
    const stat = await fs.stat(filePath);
    const cacheKey = safeRel === 'index.html' ? `${filePath}:${isDemoRoute ? 'demo' : DECK_TOKEN}` : filePath;
    let entry = staticAssetCache.get(cacheKey);
    if (!entry || entry.mtimeMs !== stat.mtimeMs) {
      let raw = await fs.readFile(filePath);
      if (safeRel === 'index.html') {
        let html = raw.toString('utf-8');
        html = html.replace(/<meta\s+name="app-version"\s+content="[^"]*"\s*\/?>/i, `<meta name="app-version" content="${APP_VERSION}" />`);
        if (!isDemoRoute) {
          html = html.replace('<head>', `<head>\n  <meta name="deck-token" content="${DECK_TOKEN}">`);
        }
        raw = Buffer.from(html);
      }
      const gzip = STATIC_GZIP_EXTS.has(ext) && raw.length >= 1024
        ? await gzipAsync(raw).catch(() => null)
        : null;
      entry = { mtimeMs: stat.mtimeMs, raw, gzip };
      boundedMapSet(staticAssetCache, cacheKey, entry, 60);
    }
    const mime =
      ext === '.html' ? 'text/html; charset=utf-8' :
      ext === '.css' ? 'text/css; charset=utf-8' :
      ext === '.md' ? 'text/markdown; charset=utf-8' :
      ext === '.js' ? 'text/javascript; charset=utf-8' :
      ext === '.json' ? 'application/json; charset=utf-8' :
      ext === '.webmanifest' ? 'application/manifest+json; charset=utf-8' :
      ext === '.svg' ? 'image/svg+xml' :
      ext === '.png' ? 'image/png' :
      'text/plain; charset=utf-8';
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (entry.gzip && acceptEncoding.includes('gzip')) {
      res.writeHead(200, { 'Content-Type': mime, 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store' });
      res.end(entry.gzip);
      return;
    }
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
    res.end(entry.raw);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

const ALLOWED_STATIC_EXTS = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.svg', '.png', '.ico', '.md', '.txt']);

function resolveSafeStaticPath(baseDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(pathname || '/'));
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const rel =
    (decoded === '/' || decoded === '/demo' || decoded === '/demo/') ? 'index.html' :
    (decoded === '/passport' || decoded === '/passport/') ? 'passport.html' :
    (decoded === '/guide' || decoded === '/guide/') ? 'guide.html' :
    decoded.replace(/^\/+/, '');
  const segments = rel.split(/[\\/]+/);
  if (segments.some(s => s === '' || s === '.' || s === '..' || s.startsWith('.'))) {
    return null;
  }
  const baseResolved = path.resolve(baseDir);
  const resolved = path.resolve(baseResolved, rel);
  const rootPrefix = baseResolved.endsWith(path.sep) ? baseResolved : baseResolved + path.sep;
  if (!resolved.startsWith(rootPrefix)) return null;
  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_STATIC_EXTS.has(ext)) return null;
  return { resolved, rel, ext };
}

server.on('listening', () => { remoteAccess.port = getPort(); });
server.on('close', () => { autoConsent.dispose(); });

export {
  server, resilience, autoConsent, pluginHost,
  READ_ONLY_MODE,
  NO_SESSION_LOGS_MODE,
  REDACT_LIVE_CAPTURE,
  TMUX_SOCKET,
  TMUX_SESSION_FILTER,
  READ_ONLY_ERROR_BODY,
  resolveReadOnlyMode,
  resolveNoSessionLogsMode,
  resolveRedactLiveCapture,
  resolveTmuxSocket,
  resolveTmuxSessionFilter,
  isSeatAllowedByTmuxFilter,
  redactLiveCaptureScreen,
  buildGanttItems,
  isGanttSystemNoise,
  computeHistoryStats,
  extractTsFromQitemId,
  readTranscriptTokenUsage,
  buildSeatUsageReport,
  getModelPricing,
  boundedMapSet,
  parseAllowedTmuxKeys,
  resolveSafeStaticPath,
  applyTerminalPromptProbes,
  dispatchRawCommand,
  fetchQueueItemContextDetail,
  runWithConcurrency,
  computeHistoryFingerprint,
  buildLiveManifest,
  transcriptUsageCache,
  seatGuidanceCache
};

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  shiftHistory.loadSync();
  shiftLedger.loadSync();
  void pluginHost.loadConfiguredPlugins().catch(() => {});
  if (!READ_ONLY_MODE && telegramBridge.isConfigured()) {
    telegramBridge.startPolling();
  }
  server.listen(PORT, BIND_HOST, () => {
    console.log(`💠 RigCommander // Neural Command Deck v${APP_VERSION} at http://${BIND_HOST}:${getPort()}${READ_ONLY_MODE ? ' [READ-ONLY]' : ''}`);
    // Warm the initial telemetry snapshot in background so first browser load is instant
    setTimeout(() => {
      void getTelemetryBundle('all', { forceRefresh: true }).catch(() => {});
    }, 150).unref();
    // Keep telemetry warm strictly while at least one SSE subscriber is open OR a client polled within 25s (zero idle CPU!).
    // Warm only canonical 'all' snapshot once per tick (eliminates N*rig subprocess amplification).
    setInterval(() => {
      if (sseHub.hasActiveSubscribers() || Date.now() - lastTelemetryClientAt < 25000) {
        void resilience.checkWallClockJump().catch(err => console.warn('Resilience advisory failed:', err.code || err.name));
        void getTelemetryBundle('all', { forceRefresh: false }).catch(() => {});
      }
    }, 2600).unref();
    if (!READ_ONLY_MODE) {
      setTimeout(() => {
        selfUpdater.check().then(st => {
          if (st && st.updateAvailable) {
            console.log(`⬆️  Update available on npmjs: v${st.currentVersion} -> v${st.latestVersion} (click Update in the deck)`);
          }
        }).catch(() => {});
      }, 2500).unref();
      setInterval(() => {
        selfUpdater.check().catch(() => {});
      }, 30 * 60 * 1000).unref();
    }
    if (remoteAccess.getStatus().enabled) {
      console.log(`📱 Live Mobile PWA pairing active: ${remoteAccess.getStatus().publicOrigin}`);
    } else if (!READ_ONLY_MODE) {
      detectTailscaleServeUrl(getPort()).then(tsUrl => {
        if (tsUrl && !remoteAccess.getStatus().enabled) {
          const out = remoteAccess.setPublicUrl(tsUrl);
          if (out.ok) {
            console.log(`📱 Auto-detected Tailscale Serve HTTPS for Live Mobile PWA: ${tsUrl}`);
          }
        }
      }).catch(() => {});
    }
    if (!READ_ONLY_MODE && telegramBridge.isConfigured()) {
      console.log('📱 Telegram HITL bridge active (authorized chat polling)');
    }
  });
}
