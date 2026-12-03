/**
 * ADR-0018 Port 1: LocalServiceResilienceProvider (Zero-Dependency Native ESM).
 *
 * Capability-negotiated ProcessRecoveryProvider for operator-registered background
 * local services & tunnels (`launchd` on macOS, `systemd --user` on Linux), such as
 * local System 1 inference servers (Ollama / MLX / Laya / Infinity) or HTTPS tunnels
 * (`cloudflared` / `tailscale serve`).
 *
 * Safety invariants:
 * - Strictly opt-in: 0 configured services => 0 subprocess/HTTP calls (idle-silent).
 * - Strict unit-name & manager allowlist (`launchd` | `systemd-user`, zero shell strings).
 * - Always invokes `execFile(bin, argv, { shell: false })`.
 * - Optional HTTP healthchecks are restricted strictly to loopback (`127.0.0.1` / `localhost` / `[::1]`).
 * - Executes ONLY through RecoveryPolicyGate 2-step SHA-256 `planHash` confirmation.
 * - Re-probes every restarted unit to return honest receipts (`restored` | `partial` | `failed` | `unknown`).
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PolicyError } from './policy-gate.mjs';
import {
  normalizeRestoreReceipt,
  sanitizeLocalServicesConfig,
  validateResilienceTarget
} from '../../assets/domain/resilience-model.js';

const runFile = promisify(execFile);

function resolveDefaultServicesConfigPath(stateDir) {
  const dir = stateDir || path.join(process.env.HOME || os.homedir(), '.config', 'rig-commander');
  return path.join(dir, 'services.json');
}

function resolveUserUid(explicitUid) {
  if (Number.isInteger(explicitUid) && explicitUid >= 0) return explicitUid;
  if (typeof process.getuid === 'function') {
    const u = process.getuid();
    if (Number.isInteger(u) && u >= 0) return u;
  }
  return 501;
}

function quoteArg(arg) {
  return /[\s"']/.test(arg) ? JSON.stringify(arg) : arg;
}

export class LocalServiceResilienceProvider {
  id = 'local-service';
  kind = 'service';
  capabilities = Object.freeze({
    daemonProbe: true,
    checkpoints: false,
    fleetRecover: true,
    unitRecover: true,
    planPreview: true,
    receiptPolling: false
  });

  constructor({
    configPath = undefined,
    stateDir = undefined,
    services = null,
    platform = process.platform,
    uid = undefined,
    launchctlBin = 'launchctl',
    systemctlBin = 'systemctl',
    execFileFn = runFile,
    fetchImpl = fetch,
    healthTimeoutMs = 2000
  } = {}) {
    this.configPath = configPath === null
      ? null
      : (configPath || resolveDefaultServicesConfigPath(stateDir));
    this.platform = platform;
    this.uid = resolveUserUid(uid);
    this.launchctlBin = launchctlBin;
    this.systemctlBin = systemctlBin;
    this.execFileFn = execFileFn;
    this.fetchImpl = fetchImpl;
    this.healthTimeoutMs = Number.isFinite(Number(healthTimeoutMs)) && Number(healthTimeoutMs) > 0
      ? Math.min(10_000, Math.round(Number(healthTimeoutMs)))
      : 2000;
    this.staticServices = Array.isArray(services)
      ? sanitizeLocalServicesConfig(services, { platform }).services
      : null;
    this.lastConfigWarning = null;
  }

  loadServices() {
    if (this.staticServices !== null) {
      return this.staticServices;
    }
    if (!this.configPath) return [];
    try {
      if (!fs.existsSync(this.configPath)) {
        this.lastConfigWarning = null;
        return [];
      }
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      const { services, rejectedCount } = sanitizeLocalServicesConfig(raw, { platform: this.platform });
      this.lastConfigWarning = rejectedCount > 0 ? `rejected_invalid_services:${rejectedCount}` : null;
      return services;
    } catch {
      this.lastConfigWarning = 'corrupt_services_config';
      return [];
    }
  }

  _buildRestartInvocation(service) {
    if (service.manager === 'launchd') {
      return {
        bin: this.launchctlBin,
        argv: ['kickstart', '-k', `gui/${this.uid}/${service.unit}`]
      };
    }
    return {
      bin: this.systemctlBin,
      argv: ['--user', 'restart', service.unit]
    };
  }

  _formatInvocation(inv) {
    return `${inv.bin} ${inv.argv.map(quoteArg).join(' ')}`;
  }

  async _probeManagerActive(service) {
    try {
      if (service.manager === 'launchd') {
        const { stdout } = await this.execFileFn(
          this.launchctlBin,
          ['print', `gui/${this.uid}/${service.unit}`],
          { timeout: 5000, maxBuffer: 512 * 1024, shell: false }
        );
        const text = String(stdout || '');
        if (/\bstate\s*=\s*running\b/i.test(text)) return true;
        if (/\bpid\s*=\s*[1-9]\d*\b/i.test(text) && !/\bstate\s*=\s*(?:not running|stopped|exited)\b/i.test(text)) {
          return true;
        }
        return false;
      }
      const { stdout } = await this.execFileFn(
        this.systemctlBin,
        ['--user', 'is-active', service.unit],
        { timeout: 5000, maxBuffer: 64 * 1024, shell: false }
      );
      return String(stdout || '').trim().toLowerCase() === 'active';
    } catch {
      return false;
    }
  }

  async _probeHealthUrl(service) {
    if (!service.healthUrl) return true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.healthTimeoutMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    try {
      const res = await this.fetchImpl(service.healthUrl, {
        method: 'GET',
        signal: controller.signal
      });
      return Boolean(res && res.ok);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async _probeService(service) {
    const managerActive = await this._probeManagerActive(service);
    if (!managerActive) {
      return { running: false, managerActive: false, healthOk: service.healthUrl ? false : null };
    }
    const healthOk = await this._probeHealthUrl(service);
    return {
      running: Boolean(managerActive && healthOk),
      managerActive,
      healthOk: service.healthUrl ? healthOk : null
    };
  }

  async probe() {
    const services = this.loadServices();
    if (services.length === 0) {
      return { daemonUp: true, liveRigs: [], liveNodes: [] };
    }

    const results = new Array(services.length);
    let cursor = 0;
    const concurrency = Math.min(4, services.length);
    const worker = async () => {
      while (cursor < services.length) {
        const idx = cursor++;
        const svc = services[idx];
        const st = await this._probeService(svc);
        results[idx] = {
          rigId: svc.id,
          label: svc.label,
          manager: svc.manager,
          unit: svc.unit,
          running: st.running,
          intentionallyStopped: svc.intentionallyStopped,
          state: st.running ? 'running' : 'stopped'
        };
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    return { daemonUp: true, liveRigs: results, liveNodes: [] };
  }

  async listCheckpoints() {
    return [];
  }

  async createCheckpoint() {
    throw new PolicyError(400, 'checkpoints_unsupported');
  }

  async getReceipt() {
    return normalizeRestoreReceipt({ status: 'unknown' });
  }

  _selectTargets(request, services, report = null) {
    if (!validateResilienceTarget({ providerId: this.id, scope: request.scope, target: request.target })) {
      throw new PolicyError(400, 'invalid_target');
    }
    if (request.scope === 'seat') {
      throw new PolicyError(400, 'unsupported_operation');
    }
    if (request.scope === 'rig') {
      const found = services.find(s => s.id === request.target);
      if (!found) throw new PolicyError(400, 'unknown_service');
      if (found.intentionallyStopped) throw new PolicyError(400, 'intentionally_stopped');
      return [found];
    }
    const offlineSet = new Set(Array.isArray(report?.offlineRigs) ? report.offlineRigs : []);
    const candidates = services.filter(s => !s.intentionallyStopped && (offlineSet.size === 0 || offlineSet.has(s.id)));
    if (!candidates.length) {
      throw new PolicyError(400, 'nothing_to_recover');
    }
    return candidates;
  }

  commandPreview(request) {
    const services = this.loadServices();
    try {
      const targets = this._selectTargets(request, services, null);
      return targets.map(s => this._formatInvocation(this._buildRestartInvocation(s))).join(' && ');
    } catch {
      return this.platform === 'darwin'
        ? `${this.launchctlBin} kickstart -k gui/${this.uid}/<unit>`
        : `${this.systemctlBin} --user restart <unit>`;
    }
  }

  async planRecover(request) {
    const services = this.loadServices();
    if (!services.length) {
      throw new PolicyError(400, 'nothing_to_recover');
    }
    let targets;
    if (request.scope === 'fleet' && request.report && Array.isArray(request.report.offlineRigs) && request.report.offlineRigs.length === 0) {
      throw new PolicyError(400, 'nothing_to_recover');
    }
    targets = this._selectTargets(request, services, request.report || null);
    const commandPreview = targets
      .map(s => this._formatInvocation(this._buildRestartInvocation(s)))
      .join(' && ');
    const warnings = [];
    if (targets.some(s => s.healthUrl)) {
      warnings.push('Restarted service health will be verified against its configured loopback health URL.');
    }
    return {
      commandPreview,
      warnings,
      stepsCount: targets.length
    };
  }

  async executeRecover(request) {
    const services = this.loadServices();
    const targetIds = request.scope === 'rig'
      ? [request.target]
      : (Array.isArray(request.plan?.targetRigs) && request.plan.targetRigs.length > 0
          ? request.plan.targetRigs
          : services.filter(s => !s.intentionallyStopped).map(s => s.id));
    const targets = targetIds
      .map(id => services.find(s => s.id === id))
      .filter(s => s && !s.intentionallyStopped);

    if (!targets.length) {
      return normalizeRestoreReceipt({ status: 'failed', rigs: [], detail: 'no_target_services' });
    }

    const rigs = [];
    for (const svc of targets) {
      const inv = this._buildRestartInvocation(svc);
      let execOk = false;
      try {
        await this.execFileFn(inv.bin, inv.argv, { timeout: 15_000, maxBuffer: 512 * 1024, shell: false });
        execOk = true;
      } catch {
        execOk = false;
      }
      if (!execOk) {
        rigs.push({ target: svc.id, status: 'failed' });
        continue;
      }
      try {
        const verify = await this._probeService(svc);
        rigs.push({ target: svc.id, status: verify.running ? 'restored' : 'failed' });
      } catch {
        rigs.push({ target: svc.id, status: 'unknown' });
      }
    }

    const allRestored = rigs.every(r => r.status === 'restored');
    const anyRestored = rigs.some(r => r.status === 'restored');
    const anyUnknown = rigs.some(r => r.status === 'unknown');
    const status = allRestored
      ? 'restored'
      : anyRestored
        ? 'partial'
        : anyUnknown
          ? 'unknown'
          : 'failed';

    return normalizeRestoreReceipt({ status, rigs });
  }
}
