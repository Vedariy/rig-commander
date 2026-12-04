# 💠 RigCommander — Operator User Guide

> **Step-by-step 60-Second Onboarding:** **[docs/GET_STARTED.md](./GET_STARTED.md)** (Zero-Trust Audit, Everyday `tmux`, 15s Sandbox, OpenRig & Remote SSH Devbox).  
> **Interactive bilingual (EN / RU) web version:** https://rig-commander.vercel.app/guide (also served locally at `http://127.0.0.1:7440/guide`).

RigCommander is a zero-dependency, local-first Mission Control deck for engineers running parallel AI coding agents across **OpenRig**, **Claude Code**, **Codex CLI**, **Gemini / Antigravity**, **Devin CLI**, **Pi**, and plain **`tmux`** sessions.

---

## 1. Quick Start & Discovery Modes

```bash
# Safe zero-write first launch (0 terminal writes, 0 disk writes, 0 outbound calls):
npx rig-commander@latest --read-only

# Full interactive Mission Control deck:
npx rig-commander@latest
```

Open `http://127.0.0.1:7440`.

- **OpenRig Native Mode (automatic):** When local `rig daemon` (`127.0.0.1:7437`) is running, RigCommander reads live rig nodes, queue envelopes, `decisions/*.tsv`, parked obligations, recaps, and live `tmux` screens every 4 seconds (plus safe working-directory JSONL context fallback for `terminal`-runtime seats).
- **Universal Mode (`--universal` or automatic fallback) & Additive Swarm Discovery:** Scans local `tmux` panes running `claude` / `codex` / `aider` / `gemini` / `devin` and tails local transcripts, while additively surfacing read-only Antigravity `/swarm`, Claude Teams, and Codex subagent topologies (terminal writes stay disabled on non-tmux seats).

### CLI Options

| Flag | Description |
|---|---|
| `--read-only` | Zero-write inspection mode: disables all `tmux` keystrokes, restarts, and disk mutations |
| `--no-session-logs` | Skip `~/.claude/` and `~/.codex/` JSONL transcripts completely (`tmux` panes only) |
| `--tmux-socket <name>` | Isolate discovery & capture strictly to a dedicated `tmux -L <name>` server socket |
| `--tmux-session <list>` | Allowlist comma-separated `tmux` session names/prefixes (e.g. `ai,codex-*`) |
| `--list-panes` | Preflight dry-run: print matching `tmux` panes (`0 capture-pane`, `0` server) and exit |
| `--raw-capture` | Disable default server-side secret redaction on the live `/api/capture` SSE stream |
| `-p, --port <number>` | Telemetry bridge port (default: `7440`) |
| `--universal` | Force Universal `tmux` + JSONL discovery without OpenRig |
| `--public-url <https://...>` | Pre-configure HTTPS origin for paired Live Mobile PWA & QR code |
| `--host <address>` | Bind host interface (default: `127.0.0.1`) |
| `--no-open` | Do not auto-open browser tab on startup |
| `-v, --version` / `-h, --help` | Print version or CLI usage |

---

## 2. Reading the Deck in 5 Seconds (SA-DSS L0 → L3)

- **L0 — Top Triage Strip & HITL Stepper:** Fleet Health % (opens **Health & Action Plan** with Multi-Host Vault inventory), `1 / N` HITL Queue Stepper (`Alt+[` / `Alt+]`), Named Shifts & Digest, **Fleet Advisor** (FinOps + Epic Economics), **Guardrails / TG** (Circuit-Breaker, Auto-Consent, Safe Playbooks, AI Evaluator), **Share Card**, **Phone QR**, **Guide**, **Passport**, and **EN / RU**.
- **L1 — HUD, Model Pools & Center Canvas:**
  - **Call Highways Graph (`[Dynamic | Fixed]`):** `Dynamic` spotlights active & communicating seats while docking sleeping seats on the bottom bench; `Fixed` keeps stable role-tiered positions. 6-band Inferno/Plasma context rail (`violet → blue → sky → yellow → orange ≥65% → red ≥75%`).
  - **Operational Task Gantt (`G`):** non-overlapping sub-lane bars, `[By Agent | By Slice]` grouping, `[📊 Timeline | 🔀 Handoff Flow]` chronological sequence view, Wait-vs-Work KPI strip with clickable `🔥 Top delay`, `30m / 1h / 6h / 24h` + `1× / 2× / 4×` zoom, and bottom **Span Inspector**.
- **L2 — Wait Radar & Route X-Ray:** Who waits for whom and why, plus expandable queue envelope timelines on any highway.
- **L3 — 3-Lens Inspector (`Agent` / `Obligations` / `QA`):** Pinned 4-step proof bar, 2-second Executive Verdict, live `tmux` screen (`AUTO-FOLLOW`), parsed 1-click HITL pills, double-send & flight-guarded controls, and postcondition-verified **Action Audit**.

---

## 3. Operational Playbooks & Crash-Cart Recovery

1. **Unblock a Terminal Prompt (P0 HITL):** Click the red alert card (or step via `Alt+]`) → click the parsed option pill (`1 Enter` / `Yes`) in the Inspector or Telegram → confirm `✅ Verified` in **Action Audit**.
2. **Cool Down Overheated Context (`CTX ≥ 50–75%`):** Click inline `🗜️ /compact` on Codex / Claude seats (clears dirty input via `C-u` and verifies context drop). For runtimes without `/compact`, use the explicit `Cmd 📋` button to copy `rig restart`.
3. **2-Step Crash-Cart Recovery & Queue Hygiene:**
   - Covers **OpenRig** fleets, standalone **`tmux`** sessions, and opt-in **`launchd` / `systemd --user`** local services (`~/.config/rig-commander/services.json`, mode `0600`, with optional loopback health URL).
   - Preview exact commands, targets, and warnings before confirming with a single-use SHA-256 plan hash; intentionally stopped rigs are protected.
   - **Multi-Host Vault:** Local `0600` plaintext by default; set `RIGCOMMANDER_VAULT_DIR` + `RIGCOMMANDER_VAULT_PASSPHRASE` to enable zero-dependency `AES-256-GCM` E2EE sync across machines with per-host partitions and Lamport clocks.

---

## 4. FinOps, Scoped Auto-Consent, Safe Playbooks & Telegram HITL

- **Per-Epic & Per-Slice FinOps:** Open **Fleet Advisor → FinOps** to compare `SUB` vs `PAYG` spend and separate **Build**, **1st-Pass QA**, and **QA Rework Tax** across epics and slices.
- **Scoped Opt-In Auto-Consent & Safe Playbooks:** Off by default. Configure per-project/per-seat rules with a 3-second cancel countdown, SHA-256 TOCTOU screen re-verification, hard destructive-command vetoes, optional System 1 advisory veto-only check, and 5 opt-in Safe Playbooks (including read-only QA-tax and stalled-epic escalations).
- **Advisory-Only AI Evaluator v2:** Opt-in local or remote triage advisor (`Localhost Only` default privacy mode, secret redaction, built-in Dry-Run Pipeline Check with 0 `tmux` writes).
- **Telegram HITL Bridge:** Configure Bot Token + authorized Chat ID in **Guardrails / TG** to approve HITL prompts and run `/status`, `/budget`, `/shift`, `/epics`, `/finops`, `/pause_auto`, or `/stop <seat>`.

---

## 5. Installing Live RigCommander as a PWA (Mac + Phone)

1. **Desktop Mac PWA:** Open `http://127.0.0.1:7440` → click **Install App** in Chrome/Edge, or **File → Add to Dock…** in Safari.
2. **Mobile Live PWA (iPhone / Android):** Expose `127.0.0.1:7440` over a private HTTPS tunnel (`tailscale serve https / http://127.0.0.1:7440` or `cloudflared tunnel --url http://127.0.0.1:7440`), click **Phone QR** on your Mac, scan with your phone camera, and enter the single-use 8-character PIN on first Home Screen launch. Click **Revoke Phones** anytime (`~/.config/rig-commander/remote-sessions.json`, mode `0600`).

---

## 6. Keyboard Shortcuts & Share Card

| Key | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Command Palette 2.0 (jump to seats, epics, shifts, or `!` findings) |
| `Alt+[` / `Alt+]` | Cycle pending HITL approvals (`1 / N` stepper) |
| `G` | Toggle Call Highways Graph ⇄ Task Gantt |
| `[` / `]` | Toggle Left Wait Radar / Right Inspector |
| `\` | Zen Canvas Mode (hide both sidebars) |
| `D` | Toggle Card Density (Compact / Detailed) |
| `F` | Toggle Fullscreen |
| `?` / `Esc` | Interactive Tour / Close modal |

Click the **Camera** icon in the top strip to export a `1200×630` PNG **Shift / Epics & QA Share Card** (anonymized by default in live mode).
