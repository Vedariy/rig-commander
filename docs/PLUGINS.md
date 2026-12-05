# RigCommander Plugin Host API v1 — Developer Guide

RigCommander exposes a strictly **opt-in, zero-dependency, local ESM Plugin Host (`apiVersion: 1`)** so you can extend the Command Deck with custom telemetry cards, HTTP routes, shift events, process recovery providers, or state vault adapters without forking the core codebase.

When no plugins are configured, the host performs **zero dynamic imports and adds `0ms` overhead**.

---

## 1. Quick Start (2-Minute Example)

### Step 1 — Create a local `.mjs` plugin

Save a file such as `~/.config/rig-commander/plugins/hello-monitor.mjs` (must be an **absolute local `.mjs` or `.js` path**):

```js
// ~/.config/rig-commander/plugins/hello-monitor.mjs
export default {
  id: 'hello-monitor',
  name: 'Hello Monitor',
  version: '1.0.0',
  apiVersion: 1,

  async register(ctx) {
    // 1. Register a namespaced HTTP route -> GET /api/plugins/hello-monitor/status
    ctx.routes.get('/status', async ({ json }) => {
      await json(200, {
        ok: true,
        readOnly: ctx.readOnly,
        uptimeSec: Math.round(process.uptime())
      });
    });

    // 2. Register a declarative UI card inside Fleet Health
    ctx.ui.registerSlot({
      slot: 'fleet-health-card',
      id: 'hello-card',
      title: 'Hello Monitor',
      titleRu: 'Монитор Hello',
      apiPath: '/status',
      async getData() {
        return {
          badge: 'ONLINE',
          tone: 'ok', // 'ok' | 'warn' | 'error' | 'info'
          summary: `Plugin active · Bridge uptime ${Math.round(process.uptime())}s`,
          items: [
            { label: 'Mode', value: ctx.readOnly ? 'Read-Only' : 'Interactive', status: 'ok' },
            { label: 'Node.js', value: process.version, status: 'idle' }
          ],
          footnote: 'Served via Plugin Host API v1'
        };
      }
    });
  }
};
```

### Step 2 — Register it in `~/.config/rig-commander/plugins.json`

Create `~/.config/rig-commander/plugins.json` (recommended permissions `chmod 600`) with an **absolute path** to your plugin:

```json
{
  "plugins": [
    {
      "entry": "/path/to/your/config/rig-commander/plugins/hello-monitor.mjs",
      "enabled": true
    }
  ]
}
```

> [!TIP]
> You can also pass a plain JSON array of absolute file paths (`["/abs/path/a.mjs"]`), or load plugins for a single run via the comma-separated environment variable:
> ```bash
> RIGCOMMANDER_PLUGINS="/abs/path/to/hello-monitor.mjs" npx rig-commander@latest --read-only
> ```

### Step 3 — Verify it loaded

Start RigCommander and inspect `GET http://127.0.0.1:7440/api/plugins`:

```bash
curl -s http://127.0.0.1:7440/api/plugins | node -e "console.log(JSON.stringify(JSON.parse(require('fs').readFileSync(0,'utf8')), null, 2))"
```

You should see `hello-monitor` under `plugins`, its card metadata under `uiSlots`, and the sanitized live card data under `slotData["hello-monitor:hello-card"]`.

---

## 2. Plugin Export Contract

Every plugin module must export an object (as `export default { ... }` or named `export const plugin = { ... }`):

| Field | Required | Rules |
| :--- | :---: | :--- |
| `id` | Yes | Lowercase slug matching `/^[a-z0-9][a-z0-9._-]{1,47}$/` (unique across loaded plugins) |
| `apiVersion` | Yes | Must equal `1` (`PLUGIN_API_VERSION`) |
| `register(ctx)` | Yes | `async` or sync function called once at startup with a frozen `ctx` object |
| `name` | No | Display name (max 80 chars; defaults to `id`) |
| `version` | No | SemVer string (max 32 chars; defaults to `'0.0.0'`) |

---

## 3. Host Context (`ctx`) Reference

`register(ctx)` receives a deeply frozen context object:

| Property / Method | Description |
| :--- | :--- |
| `ctx.apiVersion` | Always `1` |
| `ctx.readOnly` | `true` when RigCommander was started with `--read-only` (all `POST` routes are also blocked with `403` at the router layer) |
| `ctx.stateDir` | Active state directory (`~/.config/rig-commander` or `--state-dir`) |
| `ctx.license` | Read-only snapshot `{ present, valid, tier, features, expiresAt, expired, maxHosts }` |
| `ctx.routes.get(subPath, handler)` | Registers `GET /api/plugins/<id><subPath>`. `subPath` must match `/^\/[a-zA-Z0-9/_-]{1,96}$/` |
| `ctx.routes.post(subPath, handler)` | Registers `POST /api/plugins/<id><subPath>` (inherits `Origin`, session token, JSON, `64KB` cap, and `--read-only` guards) |
| `ctx.ui.registerSlot(spec)` | Registers a declarative UI slot card (metadata + optional `getData()`) |
| `ctx.events.publishShiftEvent(ev)` | Appends a redacted event to Shift History and broadcasts it over live SSE |
| `ctx.resilience.registerProvider(provider)` | Registers a custom Crash-Cart recovery provider (Port 1) |
| `ctx.resilience.setVaultAdapter(adapter)` | Replaces the active resilience state vault adapter (Port 2) |
| `ctx.resilience.resetVaultAdapter()` | Restores the default built-in local vault adapter |

---

## 4. Declarative UI Slots

Plugins never inject raw HTML or arbitrary `<script>` into the Deck. Instead, you register declarative metadata and return a structured JSON object that the host sanitizes and renders natively.

### Allowed Slot Names
- `fleet-health-card` — card inside the **Fleet Health** panel
- `resilience-panel` — section inside **Crash-Cart / Recovery**
- `guardrails-tab` — section inside **Guardrails & Safety**
- `settings-panel` — section inside **Settings**

### `getData()` Payload Schema & Bounds
`getData()` runs with a strict **`500ms` timeout** per slot and is fault-isolated (errors or timeouts never break `/api/plugins`):

```json
{
  "badge": "SYNCED",
  "tone": "ok",
  "summary": "Optional 1-line summary (max 220 chars)",
  "items": [
    { "label": "Hosts", "value": "3 online", "status": "ok" },
    { "label": "Last Check", "value": "2s ago", "status": "idle" }
  ],
  "footnote": "Optional footer note (max 180 chars)"
}
```

- `badge`: string, max `32` chars
- `tone`: `'ok' | 'warn' | 'error' | 'info'`
- `items`: max `16` items; each `{ label (<=64), value (<=96), status: 'ok' | 'warn' | 'error' | 'idle' }`

---

## 5. Additional Examples

### Example A — Publishing Shift Events & Handling `POST` Safely

```js
export default {
  id: 'ci-webhook-watch',
  name: 'CI Gate Watcher',
  version: '1.0.0',
  apiVersion: 1,

  register(ctx) {
    let lastStatus = 'idle';

    ctx.routes.post('/notify', async ({ body, json }) => {
      // Note: core router already blocks POST with 403 in --read-only mode
      // and validates Origin + X-Deck-Token + application/json automatically.
      const branch = String(body?.branch || 'main').slice(0, 64);
      const passed = Boolean(body?.passed);
      lastStatus = passed ? `pass:${branch}` : `fail:${branch}`;

      ctx.events.publishShiftEvent({
        severity: passed ? 'info' : 'warn',
        rigId: String(body?.rigId || 'all'),
        key: `ci-${branch}`,
        title: passed ? `CI passed on ${branch}` : `CI failed on ${branch}`,
        detail: String(body?.summary || '').slice(0, 260)
      });

      await json(200, { ok: true, lastStatus });
    });

    ctx.ui.registerSlot({
      slot: 'guardrails-tab',
      id: 'ci-gate-card',
      title: 'CI Gate Watcher',
      titleRu: 'Статус CI-гейта',
      async getData() {
        return {
          badge: lastStatus.startsWith('fail') ? 'FAIL' : 'OK',
          tone: lastStatus.startsWith('fail') ? 'warn' : 'ok',
          summary: `Latest CI signal: ${lastStatus}`,
          items: []
        };
      }
    });
  }
};
```

### Example B — Custom Crash-Cart Recovery Provider (Port 1)

A provider registered via `ctx.resilience.registerProvider(provider)` must define a valid `id`, all 6 boolean `capabilities`, and all 6 async methods:

```js
export default {
  id: 'docker-compose-recovery',
  name: 'Docker Compose Recovery',
  version: '1.0.0',
  apiVersion: 1,

  register(ctx) {
    ctx.resilience.registerProvider({
      id: 'docker-compose',
      kind: 'service',
      capabilities: {
        daemonProbe: true,
        checkpoints: false,
        fleetRecover: false,
        unitRecover: true,
        planPreview: true,
        receiptPolling: false
      },

      async probe() {
        return { ok: true, providerId: 'docker-compose', rigs: [], seats: [] };
      },
      async listCheckpoints() { return []; },
      async createCheckpoint() { return { ok: false, error: 'unsupported' }; },
      async planRecover(req) {
        return {
          ok: true,
          providerId: 'docker-compose',
          target: req?.target || 'dev-stack',
          command: 'docker compose up -d',
          units: [req?.target || 'dev-stack']
        };
      },
      async executeRecover(plan) {
        if (ctx.readOnly) return { status: 'failed', reason: 'read_only_mode' };
        // Run allowlisted execFile(..., { shell: false }) here
        return { status: 'restored', target: plan.target };
      },
      async getReceipt() { return null; }
    });
  }
};
```

### Example C — Custom State Vault Adapter (Port 2)

A vault adapter registered via `ctx.resilience.setVaultAdapter(adapter)` must define `id`, all 4 boolean `capabilities` (`read`, `write`, `list`, `encrypted`), and 4 async methods (`read`, `write`, `list`, `health`):

```js
export default {
  id: 'memory-vault-example',
  name: 'In-Memory Vault Example',
  version: '1.0.0',
  apiVersion: 1,

  register(ctx) {
    const store = new Map();

    ctx.resilience.setVaultAdapter({
      id: 'memory-vault',
      capabilities: { read: true, write: true, list: true, encrypted: false },

      async read(key) { return store.get(key) ?? null; },
      async write(key, envelope) { store.set(key, envelope); return envelope; },
      async list(prefix = 'hosts/') {
        return Array.from(store.keys()).filter((k) => k.startsWith(prefix)).sort();
      },
      async health() {
        return { adapterId: 'memory-vault', healthy: true, encrypted: false };
      }
    });

    // Optional: call ctx.resilience.resetVaultAdapter() if your plugin disables itself at runtime.
  }
};
```

---

## 6. Security Boundaries & Fault Isolation

The Plugin Host enforces strict invariants automatically:

1. **Local Files Only:** Only explicit absolute local `.mjs` / `.js` paths are accepted. `..` traversal, `http://`, `https://`, `file://`, and `data:` specifiers are rejected. Symlinks are resolved via `fs.realpathSync` and re-validated before import.
2. **Hard Limit:** At most `16` plugins (`MAX_PLUGINS`) are loaded per process.
3. **Route Namespacing:** Plugin routes are mounted strictly under `/api/plugins/<pluginId>/*` and can never shadow core `/api/*` endpoints.
4. **Automatic Auth & `--read-only`:** All `POST` plugin routes automatically inherit loopback/Origin checks, session token auth, `64 KB` JSON caps, and `--read-only` (`403`).
5. **Local-Host Setup Fence:** Any route matching `/api/plugins/<id>/setup/*` is automatically blocked (`403`) for paired remote mobile PWA sessions — credentials, vaults, and host setup can only be configured locally on the host machine.
6. **Transactional Rollback:** If `register(ctx)` throws partway through, registered UI slots and vault adapter overrides are rolled back cleanly and the error is recorded under `GET /api/plugins` (`errors[]`) without crashing the bridge.

---

## 7. Testing Your Plugin Locally

You can unit-test your plugin directly against `createPluginHost` with Node's built-in test runner (`0` external deps):

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginHost } from './openrig/lib/plugin-host.mjs';
import myPlugin from './my-plugin.mjs';

test('myPlugin registers slot and returns sanitized data', async () => {
  const routes = new Map();
  const host = createPluginHost({
    pluginsConfigPath: null,
    routeRegistry: {
      get: (p, h) => routes.set(`GET ${p}`, h),
      post: (p, h) => routes.set(`POST ${p}`, h)
    }
  });

  const reg = await host.registerPluginObject(myPlugin);
  assert.equal(reg.ok, true);

  const status = await host.getStatusAsync();
  assert.equal(status.plugins.length, 1);
  assert.equal(status.errors.length, 0);
});
```
