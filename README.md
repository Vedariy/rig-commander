<div align="center">

# 💠 RigCommander

**Work with a team of AI agents on one screen — with the full picture of state and actions.**

Instantly shows which `tmux` coding agent is waiting for approval, the exact command it wants to run, where Git worktrees overlap, and where context or spend is heating up — **100% locally on `127.0.0.1`** with **zero npm dependencies**.

[![npm version](https://img.shields.io/npm/v/rig-commander?color=0ea5e9&label=npm)](https://www.npmjs.com/package/rig-commander)
[![CI](https://github.com/Vedariy/rig-commander/actions/workflows/ci.yml/badge.svg)](https://github.com/Vedariy/rig-commander/actions/workflows/ci.yml)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-10b981)](./package.json)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-38bdf8)](./package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-a855f7)](./LICENSE)

**[▶ Live Browser Demo (0 install)](https://rig-commander.vercel.app/demo)** · **[📘 60s Start Guide](https://rig-commander.vercel.app/guide)** · **[🛡️ Security Passport](https://rig-commander.vercel.app/passport)** · **[🔌 Plugin API](./docs/PLUGINS.md)** · **[📖 OpenRig Playbook](./openrig/docs/openrig-playbook.md)** · **[📝 Changelog](./CHANGELOG.md)**

</div>

<p align="center">
  <a href="https://rig-commander.vercel.app/demo">
    <img src="https://raw.githubusercontent.com/Vedariy/rig-commander/main/.github/assets/hero-deck-v326.png" alt="RigCommander Neural Command Deck — Multi-rig topology, HITL decision queue, and shared git worktree conflict guard" width="100%" />
  </a>
</p>

---

## ⚡ Quick Start (60 Seconds)

Works out of the box with **Claude Code**, **Codex CLI**, **Gemini CLI**, **OpenCode**, **Cursor Agent**, **Aider**, **Goose**, **Kimi Code**, **Grok Build**, **Devin CLI**, **Pi**, standalone **`tmux`** panes, and coordinated **OpenRig** fleets — no YAML setup, cloud account, or SDK wrappers required. You can also spawn a new agent inside an isolated Git worktree + `tmux` session in 1 click via **`+ Agent`** right inside the Deck.

```bash
# 🔍 1. Safe Inspect Mode (0 terminal writes, 0 disk writes, skips ~/.claude & ~/.codex logs)
npx rig-commander@latest --read-only --no-session-logs

# ⚡ 2. Full Interactive Mode (enables allowlisted 1-click HITL replies & /compact on 127.0.0.1)
npx rig-commander@latest

# 🎯 Optional: preflight matched panes with 0 capture-pane calls, or isolate to a dedicated tmux socket
npx rig-commander@latest --list-panes --tmux-socket agents
npx rig-commander@latest --tmux-socket agents
```

Then open **`http://127.0.0.1:7440`**.

> [!TIP]
> **Running on a work laptop near production SSH keys?** Follow the 3-step zero-script verification flow (`npm install --ignore-scripts` + `npm audit signatures` + `--tmux-socket agents` + native macOS `sandbox-exec` / Linux read-only Docker) in **[docs/GET_STARTED.md](./docs/GET_STARTED.md)** or the interactive **[Web Start Guide](https://rig-commander.vercel.app/guide)**.

---

## Why RigCommander?

When you run 4–12 AI coding agents in parallel across `tmux` windows, your bottleneck shifts from *writing code* to **situational awareness and safe supervision**:

| Everyday Pain | Plain `tmux` Windows | Cloud Tracing Dashboards | **RigCommander (`127.0.0.1`)** |
| :--- | :--- | :--- | :--- |
| **Hidden permission prompts** | Cycling panes one by one to find who stalled | No live terminal prompt control | **Prioritized HITL Queue (`1 / N`)** with exact command & blast radius |
| **Silent Git collisions** | Discovered only when `git merge` or tests break | Blind to local uncommitted worktrees | **Live Git Worktree Radar** flags cross-agent file overlaps *before* you click Allow |
| **Context rot (`>75% CTX`)** | Noticed after reasoning degrades or loops | Post-mortem token charts | **Live Context Thermal Bar** + 1-click `⚡ /compact` with verified drop |
| **Security & setup friction** | Zero setup, zero overview | Cloud keys, SDK hooks, outbound logs | **`0` npm deps, `0` cloud calls**, starts in 1 command (`--read-only` ready) |

---

## ✨ Core Capabilities

- **Two-Tier Calm Cockpit & 1-Click View Optics:** Separates global fleet risk & safety controls (`⏸ Pause`, `Auto-Consent: OFF`, `⌘K`) from 1-click canvas optics (`Calm`, `Compact Density`, `Hide Idle +N`, inline `@rig` tabs) so normal work stays quiet and anomalies stand out immediately.
- **Prioritized HITL Decision Queue (`Alt+[` / `Alt+]`):** Parses numbered CLI confirmation prompts across Claude Code, Codex, and `tmux`, surfaces shared-worktree hazards inline, separates one-time approvals from persistent CLI rules, and verifies postconditions automatically.
- **Live Topology Graph ⇄ Task Gantt Timeline (`G`):** Switch instantly between real-time multi-project call highways and chronological task handoffs (`By Agent` / `By Slice` / `By Epic`) with QA bounce-back tracking.
- **Git Worktree & Conflict Radar:** Detects dirty checkouts, `ahead/behind` branch drift, and cross-seat file overlaps across parallel agents before you approve destructive or conflicting test runs.
- **Context Thermal Guard & Per-Epic FinOps (`SUB vs PAYG`):** Tracks live context window fill, burn pace, prompt-cache hit rate, subscription vs API spend, and QA rework tax per task slice.
- **Thumb-Zone Mobile Deck (`390×844`):** Full triage, inspector, and `48px` bottom-docked input pause from your phone over Tailscale Serve or Cloudflare Tunnel (single-use QR + PIN, 1-click revoke).

<table>
  <tr>
    <td width="68%" valign="top">
      <b>📊 Task Gantt &amp; Handoff Timeline (<code>G</code>)</b><br/>
      <sub>Inspect critical-path delays, parallel sub-lanes, and QA rework loops across slices and epics.</sub><br/><br/>
      <img src="https://raw.githubusercontent.com/Vedariy/rig-commander/main/.github/assets/gantt-handoffs-v326.png" alt="RigCommander Task Gantt Timeline" width="100%" />
    </td>
    <td width="32%" valign="top">
      <b>📱 Mobile Triage &amp; HITL</b><br/>
      <sub>48px thumb-zone Pause &amp; full prompt context on 390×844.</sub><br/><br/>
      <img src="https://raw.githubusercontent.com/Vedariy/rig-commander/main/.github/assets/mobile-deck-v326.png" alt="RigCommander Mobile PWA" width="100%" />
    </td>
  </tr>
</table>

<details>
<summary><b>🔧 Full Engineering &amp; Fleet Operations Catalog (Auto-Consent, AI Evaluator, Crash-Cart, E2EE Vault, Plugins)</b></summary>
<br/>

- **Universal + OpenRig Hybrid Discovery (`0%` Idle CPU):** Connects natively to an OpenRig daemon (`:7437`) when present and automatically merges standalone `tmux` panes + incremental `~/.claude` / `~/.codex` session metadata via delta-deduplicated SSE streams.
- **Scoped Opt-In Auto-Consent:** `OFF` by default. Supports `Global → Project → Seat → RAM-only 60m Session` scopes, a 3-second cancel countdown, deterministic hard safety vetoes (`rm -rf`, `git push`, `.env`/`.ssh`, `sudo`, SQL DDL), and SHA-256 TOCTOU prompt-drift aborts.
- **Opt-In Advisory-Only AI Evaluator:** Optional local or configured `System 1 → System 2` risk triage with built-in Dry-Run check (`0` `tmux` writes) and automatic secret redaction — strictly advisory, never auto-executes commands.
- **2-Step Crash-Cart Recovery & Named Shifts:** SHA-256 plan-confirmed recovery for exited `tmux` panes and OpenRig fleets, persistent `0600` shift ledger (`shifts.jsonl`), overnight catch-up digests, and anonymized `1200×630` PNG Share Cards.
- **Opt-In AES-256-GCM Multi-Host Vault & Telegram Bridge:** Encrypted folder-sync vault (`RIGCOMMANDER_VAULT_DIR` + `RIGCOMMANDER_VAULT_PASSPHRASE`) for multi-machine fleet visibility, plus optional outbound-only Telegram notifications and HITL callbacks.
- **Built-In OpenRig L3 Playbook & Plugin Host API v1:** Full bilingual operational reference (`@openrig/cli` patterns & anti-patterns) and opt-in local `.mjs` plugin slots (`~/.config/rig-commander/plugins.json`) — see **[docs/PLUGINS.md](./docs/PLUGINS.md)** for the full API reference and copy-pasteable examples.

</details>

---

## 🛡️ Security & Local-First Trust Architecture

```mermaid
flowchart LR
  subgraph Host["Your Machine (macOS / Linux / WSL)"]
    Panes["tmux Panes & Harnesses\n(Claude · Codex · Gemini · OpenRig)"]
    Bridge["RigCommander Bridge\n127.0.0.1:7440 · 0 npm deps"]
    Browser["Local Browser Deck\nPer-process session token"]
    Panes <-->|"Read-only capture\nor allowlisted keys"| Bridge
    Bridge <-->|"Loopback HTTP + SSE\n(Secret-redacted)"| Browser
  end
```

| Guarantee | Default Enforcement | How to Verify |
| :--- | :--- | :--- |
| **Zero Cloud / Zero Telemetry** | Binds strictly to `127.0.0.1`; `0` analytics, `0` outbound network calls by default | [Security Passport](https://rig-commander.vercel.app/passport) |
| **Zero Supply-Chain Bloat** | `"dependencies": {}` in [`package.json`](./package.json) + GitHub OIDC Sigstore provenance | `npm audit signatures` |
| **Hard Read-Only Mode** | `--read-only` rejects every mutating HTTP route (`403`) and sends `0` `tmux` keys | [`tests/read-only-mode.test.mjs`](./tests/read-only-mode.test.mjs) |
| **Pane & Socket Isolation** | `--tmux-socket <name>` & `--tmux-session <list>` filter before `capture-pane` (never falls back to default socket) | `npx rig-commander --list-panes` |
| **TOCTOU Drift Protection** | Re-verifies terminal prompt SHA-256 digest before dispatching manual or timed approvals | [SECURITY.md](./SECURITY.md) |

---

## 🤖 Agent Skill (`SKILL.md`) & Mobile PWA

### Install the Agent Skill
Equip **Claude Code**, **Codex CLI**, **Cursor**, **GitHub Copilot**, or **Gemini CLI** with the official [RigCommander Mission Control Skill](./skills/rig-commander-mission-control/SKILL.md):

```bash
npx skills add Vedariy/rig-commander
```

### Live Desktop & Phone PWA
- **Desktop Dock App:** Open `http://127.0.0.1:7440` → Chrome/Edge **Install App** or Safari **File → Add to Dock…**.
- **Paired Phone PWA:** Tunnel `127.0.0.1:7440` over `tailscale serve` or `cloudflared tunnel`, then pass `--public-url https://...` to pair via single-use QR + 8-char PIN (`HttpOnly; Secure` cookie, instant revoke). Step-by-step guide: **[docs/USER_GUIDE.md](./docs/USER_GUIDE.md)**.

### Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | Command Palette 2.0 (jump to seats, slices, epics, shifts & `!` findings) |
| `Alt+[` / `Alt+]` | Step through prioritized `1 / N` HITL Decision Queue |
| `G` | Toggle Topology Graph ⇄ Task Gantt Timeline (`By Agent` / `By Slice` / `By Epic`) |
| `[` / `]` / `\` | Toggle Left Wait Radar / Right Inspector / Zen Canvas Mode |
| `D` / `F` | Toggle Compact vs Detailed node cards / Fullscreen |
| `Shift+Space` | Instant Fleet Input Lock / Demo Pause |

---

## 🧪 Local Development & Verification

Zero dependencies, zero build step — clone and run immediately on Node.js `>= 18`:

```bash
npm start                # Launch local Command Deck on http://127.0.0.1:7440
npm test                 # Run all 573 automated tests across 74 suites (node:test, 0 deps)
npm run sync:public      # Sync openrig/ + landing/ -> public/ showcase mirror
npm run audit:exposure   # Enforce privacy & 3-tier documentation boundaries
npm run verify:providers # Verify CLI harness version & schema contracts
```

Contributions and bug reports are welcome — please read **[CONTRIBUTING.md](./CONTRIBUTING.md)** and **[SECURITY.md](./SECURITY.md)**.

## 📄 License

[MIT](./LICENSE) © RigCommander Contributors
