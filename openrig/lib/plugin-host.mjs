/**
 * RigCommander Plugin Host API v1 (Zero-Dependency Native ESM, Strictly Opt-In).
 *
 * Clean Open-Core extension host exposing the hexagonal ports already built into
 * RigCommander MIT Core without polluting MIT Core with proprietary code:
 *   - Port 1: `ctx.resilience.registerProvider(provider)` (ProcessProviderRegistry)
 *   - Port 2: `ctx.resilience.setVaultAdapter(adapter)` (assertValidStateVaultAdapter)
 *   - BFF:    `ctx.routes.get/post(subpath, handler)` (strictly namespaced `/api/plugins/<id>/...`)
 *   - UI:     `ctx.ui.registerSlot({ slot, id, title, titleRu, apiPath })` (declarative metadata only)
 *   - Events: `ctx.events.publishShiftEvent(ev)` (ShiftHistory + SSE)
 *
 * Safety invariants:
 * - Zero dynamic imports & 0ms overhead when no plugins are configured.
 * - Accepts ONLY explicit local absolute `.mjs` / `.js` paths (no `..`, no `http:`, no `data:`).
 * - Plugin routes cannot shadow core routes (strict `/api/plugins/<pluginId>/` namespace).
 * - Fault isolation: invalid or throwing plugins record sanitized status errors without crashing core.
 * - `--read-only` is propagated to `ctx.readOnly` and enforced by server.mjs on all POST routes.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertValidStateVaultAdapter } from './resilience/vault-interface.mjs';
import { loadLocalLicense } from './license-verifier.mjs';

export const PLUGIN_API_VERSION = 1;
export const MAX_PLUGINS = 16;
export const SAFE_PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,47}$/;
export const SAFE_PLUGIN_SUBPATH_RE = /^\/[a-zA-Z0-9/_-]{1,96}$/;
export const ALLOWED_UI_SLOTS = Object.freeze([
  'guardrails-tab',
  'fleet-health-card',
  'resilience-panel',
  'settings-panel'
]);
const ALLOWED_SLOT_TONES = new Set(['ok', 'warn', 'error', 'info']);
const ALLOWED_ITEM_STATUSES = new Set(['ok', 'warn', 'error', 'idle']);

export function sanitizePluginSlotPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const badge = typeof raw.badge === 'string' ? raw.badge.trim().slice(0, 32) : '';
  const tone = ALLOWED_SLOT_TONES.has(raw.tone) ? raw.tone : 'info';
  const summary = typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 220) : '';
  const footnote = typeof raw.footnote === 'string' ? raw.footnote.trim().slice(0, 180) : '';
  const items = Array.isArray(raw.items)
    ? raw.items.slice(0, 16)
        .filter(it => it && typeof it === 'object' && !Array.isArray(it))
        .map(it => ({
          label: String(it.label ?? '').trim().slice(0, 64),
          value: String(it.value ?? '').trim().slice(0, 96),
          status: ALLOWED_ITEM_STATUSES.has(it.status) ? it.status : 'idle'
        }))
        .filter(it => it.label || it.value)
    : [];
  return { badge, tone, summary, items, footnote };
}

function resolveDefaultPluginsConfigPath(stateDir) {
  const dir = stateDir || path.join(process.env.HOME || os.homedir(), '.config', 'rig-commander');
  return path.join(dir, 'plugins.json');
}

export function isSafeLocalPluginPath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const s = rawPath.trim();
  if (!s || s.length > 512) return false;
  if (/[\0\r\n]/.test(s)) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return false; // reject file:, http:, data:, etc.
  if (!path.isAbsolute(s)) return false;
  const segments = s.split(path.sep);
  if (segments.includes('..')) return false;
  const ext = path.extname(s).toLowerCase();
  return ext === '.mjs' || ext === '.js';
}

export function resolveConfiguredPluginSpecs({
  envPlugins = '',
  configPath = null
} = {}) {
  const rawEntries = [];
  if (typeof envPlugins === 'string' && envPlugins.trim()) {
    for (const part of envPlugins.split(',')) {
      const trimmed = part.trim();
      if (trimmed) rawEntries.push(trimmed);
    }
  }
  if (configPath) {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.plugins) ? parsed.plugins : []);
        for (const item of list) {
          if (typeof item === 'string' && item.trim()) {
            rawEntries.push(item.trim());
          } else if (item && typeof item === 'object' && item.enabled !== false && typeof item.entry === 'string' && item.entry.trim()) {
            rawEntries.push(item.entry.trim());
          }
        }
      }
    } catch {
      return { paths: [], configWarning: 'corrupt_plugins_config' };
    }
  }

  const dedup = [];
  const seen = new Set();
  let rejectedCount = 0;
  for (const entry of rawEntries) {
    if (!isSafeLocalPluginPath(entry)) {
      rejectedCount += 1;
      continue;
    }
    const normalized = path.resolve(entry);
    if (seen.has(normalized)) continue;
    if (dedup.length >= MAX_PLUGINS) {
      rejectedCount += 1;
      continue;
    }
    seen.add(normalized);
    dedup.push(normalized);
  }
  return {
    paths: dedup,
    configWarning: rejectedCount > 0 ? `rejected_invalid_plugins:${rejectedCount}` : null
  };
}

export function createPluginHost({
  stateDir = undefined,
  pluginsConfigPath = undefined,
  envPlugins = '',
  licensePath = undefined,
  licensePublicKeyPem = '',
  readOnly = false,
  resilience = null,
  routeRegistry = null,
  sseHub = null,
  shiftHistory = null,
  importModule = (specifier) => import(specifier)
} = {}) {
  const configPath = pluginsConfigPath === null
    ? null
    : (pluginsConfigPath || resolveDefaultPluginsConfigPath(stateDir));

  const loadedPlugins = new Map(); // pluginId -> metadata
  const uiSlots = [];
  const slotDataResolvers = new Map(); // `${pluginId}:${slotId}` -> () => Promise<payload>
  const errors = [];
  let configWarning = null;

  function getLicenseSnapshot() {
    const lic = loadLocalLicense({
      licensePath,
      stateDir,
      publicKeyPem: licensePublicKeyPem
    });
    return Object.freeze({
      present: lic.present,
      valid: lic.valid,
      tier: lic.tier,
      features: Object.freeze([...lic.features]),
      expiresAt: lic.expiresAt,
      expired: lic.expired,
      maxHosts: lic.maxHosts
    });
  }

  async function registerPluginObject(pluginObj, sourceLabel = 'inline') {
    if (!pluginObj || typeof pluginObj !== 'object') {
      errors.push({ source: sourceLabel, code: 'invalid_plugin_export' });
      return { ok: false, error: 'invalid_plugin_export' };
    }
    const id = String(pluginObj.id || '').trim();
    const version = String(pluginObj.version || '0.0.0').trim().slice(0, 32);
    const apiVersion = Number(pluginObj.apiVersion);
    if (!SAFE_PLUGIN_ID_RE.test(id)) {
      errors.push({ source: sourceLabel, code: 'invalid_plugin_id' });
      return { ok: false, error: 'invalid_plugin_id' };
    }
    if (apiVersion !== PLUGIN_API_VERSION) {
      errors.push({ id, code: 'unsupported_api_version', apiVersion });
      return { ok: false, error: 'unsupported_api_version' };
    }
    if (typeof pluginObj.register !== 'function') {
      errors.push({ id, code: 'missing_register_fn' });
      return { ok: false, error: 'missing_register_fn' };
    }
    if (loadedPlugins.has(id)) {
      errors.push({ id, code: 'duplicate_plugin_id' });
      return { ok: false, error: 'duplicate_plugin_id' };
    }

    const registeredCapabilities = {
      providers: [],
      vaultAdapter: null,
      routes: [],
      uiSlots: []
    };

    const registerNamespacedRoute = (method, subPath, handler) => {
      if (!routeRegistry || typeof routeRegistry[method] !== 'function') {
        throw new Error('route_registry_unavailable');
      }
      if (typeof subPath !== 'string' || !SAFE_PLUGIN_SUBPATH_RE.test(subPath) || subPath.includes('..')) {
        throw new TypeError(`Invalid plugin route subpath: ${subPath}`);
      }
      if (typeof handler !== 'function') {
        throw new TypeError('Route handler must be a function');
      }
      const fullPath = `/api/plugins/${id}${subPath}`;
      routeRegistry[method](fullPath, handler);
      registeredCapabilities.routes.push(`${method.toUpperCase()} ${fullPath}`);
      return fullPath;
    };

    const defaultVaultAdapter = resilience?.store?.vault || null;
    const ctx = Object.freeze({
      apiVersion: PLUGIN_API_VERSION,
      readOnly: Boolean(readOnly),
      stateDir: stateDir || path.join(process.env.HOME || os.homedir(), '.config', 'rig-commander'),
      license: getLicenseSnapshot(),
      resilience: Object.freeze({
        registerProvider(provider) {
          if (!resilience?.registry) throw new Error('resilience_unavailable');
          resilience.registry.register(provider);
          registeredCapabilities.providers.push(provider.id);
        },
        setVaultAdapter(adapter) {
          if (!resilience?.store) throw new Error('resilience_store_unavailable');
          assertValidStateVaultAdapter(adapter);
          resilience.store.vault = adapter;
          registeredCapabilities.vaultAdapter = adapter.id;
        },
        resetVaultAdapter() {
          if (!resilience?.store || !defaultVaultAdapter) return;
          resilience.store.vault = defaultVaultAdapter;
          registeredCapabilities.vaultAdapter = null;
        }
      }),
      routes: Object.freeze({
        get: (subPath, handler) => registerNamespacedRoute('get', subPath, handler),
        post: (subPath, handler) => registerNamespacedRoute('post', subPath, handler)
      }),
      ui: Object.freeze({
        registerSlot(spec) {
          if (!spec || typeof spec !== 'object') throw new TypeError('Invalid UI slot spec');
          const slot = String(spec.slot || '').trim();
          const slotId = String(spec.id || '').trim();
          if (!ALLOWED_UI_SLOTS.includes(slot) || !SAFE_PLUGIN_ID_RE.test(slotId)) {
            throw new TypeError('Unsupported UI slot or invalid slot id');
          }
          const apiPath = typeof spec.apiPath === 'string' && SAFE_PLUGIN_SUBPATH_RE.test(spec.apiPath)
            ? `/api/plugins/${id}${spec.apiPath}`
            : null;
          const desc = {
            pluginId: id,
            slot,
            id: slotId,
            title: String(spec.title || slotId).trim().slice(0, 64),
            titleRu: String(spec.titleRu || spec.title || slotId).trim().slice(0, 64),
            apiPath
          };
          uiSlots.push(desc);
          if (typeof spec.getData === 'function') {
            slotDataResolvers.set(`${id}:${slotId}`, spec.getData);
          }
          registeredCapabilities.uiSlots.push(desc.id);
          return desc;
        }
      }),
      events: Object.freeze({
        publishShiftEvent(ev) {
          if (!ev || typeof ev !== 'object') return;
          const safeEv = {
            severity: ['info', 'warn', 'critical'].includes(ev.severity) ? ev.severity : 'info',
            rigId: String(ev.rigId || 'all').slice(0, 64),
            seatId: ev.seatId ? String(ev.seatId).slice(0, 128) : null,
            key: `plugin:${id}:${String(ev.key || Date.now()).slice(0, 80)}`,
            title: String(ev.title || id).slice(0, 140),
            detail: String(ev.detail || '').slice(0, 260),
            meta: { pluginId: id, source: 'plugin' }
          };
          if (shiftHistory && typeof shiftHistory.recordGuardrailEvent === 'function') {
            shiftHistory.recordGuardrailEvent(safeEv);
          }
          if (sseHub && typeof sseHub.publishShiftEvent === 'function') {
            sseHub.publishShiftEvent(safeEv);
          }
        }
      })
    });

    const uiSlotsBeforeLen = uiSlots.length;
    const slotResolversSnapshot = new Map(slotDataResolvers);
    const prevVaultAdapter = resilience?.store?.vault || null;

    try {
      await pluginObj.register(ctx);
      const record = {
        id,
        version,
        apiVersion: PLUGIN_API_VERSION,
        name: String(pluginObj.name || id).trim().slice(0, 80),
        capabilities: registeredCapabilities
      };
      loadedPlugins.set(id, record);
      return { ok: true, plugin: record };
    } catch (err) {
      // Transactional rollback on partial plugin registration failure
      uiSlots.length = uiSlotsBeforeLen;
      slotDataResolvers.clear();
      for (const [k, v] of slotResolversSnapshot.entries()) slotDataResolvers.set(k, v);
      if (prevVaultAdapter && resilience?.store) {
        resilience.store.vault = prevVaultAdapter;
      }
      errors.push({ id, code: 'plugin_register_failed', detail: String(err?.message || 'error').slice(0, 120) });
      return { ok: false, error: 'plugin_register_failed' };
    }
  }

  async function loadConfiguredPlugins() {
    const resolved = resolveConfiguredPluginSpecs({ envPlugins, configPath });
    configWarning = resolved.configWarning;
    if (resolved.paths.length === 0) {
      return getStatus();
    }
    for (const filePath of resolved.paths) {
      const label = path.basename(filePath);
      try {
        let canonicalPath = filePath;
        try {
          canonicalPath = fs.realpathSync(filePath);
        } catch {
          errors.push({ id: label, code: 'plugin_path_unresolved', detail: 'Plugin entry path does not exist or cannot be resolved' });
          continue;
        }
        if (!isSafeLocalPluginPath(canonicalPath)) {
          errors.push({ id: label, code: 'unsafe_plugin_realpath', detail: 'Resolved symlink target is outside safe local module rules' });
          continue;
        }
        const mod = await importModule(pathToFileURL(canonicalPath).href);
        const pluginObj = mod?.default || mod?.plugin || mod;
        await registerPluginObject(pluginObj, label);
      } catch (err) {
        errors.push({ source: label, code: 'plugin_import_failed', detail: String(err?.message || 'import_error').slice(0, 120) });
      }
    }
    return getStatus();
  }

  function getStatus() {
    return {
      apiVersion: PLUGIN_API_VERSION,
      readOnly: Boolean(readOnly),
      license: getLicenseSnapshot(),
      plugins: Array.from(loadedPlugins.values()),
      uiSlots: uiSlots.slice(),
      errors: errors.slice(0, 16),
      ...(configWarning ? { warning: configWarning } : {})
    };
  }

  async function getStatusAsync({ slotTimeoutMs = 500 } = {}) {
    const base = getStatus();
    const slotData = Object.create(null);
    if (slotDataResolvers.size > 0) {
      await Promise.all(
        Array.from(slotDataResolvers.entries()).map(async ([key, fn]) => {
          let timer = null;
          try {
            const timeout = new Promise((resolve) => {
              timer = setTimeout(() => resolve(null), slotTimeoutMs);
              if (timer && typeof timer.unref === 'function') timer.unref();
            });
            const raw = await Promise.race([Promise.resolve(fn()), timeout]);
            const clean = sanitizePluginSlotPayload(raw);
            if (clean) slotData[key] = clean;
          } catch {
            // fault-isolated: broken slot data never breaks /api/plugins
          } finally {
            if (timer) clearTimeout(timer);
          }
        })
      );
    }
    return { ...base, slotData };
  }

  return {
    registerPluginObject,
    loadConfiguredPlugins,
    getStatus,
    getStatusAsync
  };
}
