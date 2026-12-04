# 🚀 Get Started with RigCommander in 60 Seconds

> **Interactive bilingual (EN / RU) web builder:** https://rig-commander.vercel.app/guide (also served locally at `http://127.0.0.1:7440/guide`).  
> **Zero-install browser preview:** https://rig-commander.vercel.app/demo

RigCommander is a **zero-dependency (`"dependencies": {}`), local-first Mission Control deck** for engineers running parallel AI coding agents across **`tmux`**, **Claude Code**, **Codex CLI**, **Gemini / Antigravity**, **Devin CLI**, **Aider**, **Pi**, and **OpenRig** fleets.

---

## 1. Prerequisites & Zero-Residue Guarantee

| Requirement | Details |
|---|---|
| **OS** | macOS or Linux (plus Windows via WSL2) |
| **Runtime** | **Node.js `>= 18.0.0`** (built-in ESM modules only — `0` runtime npm dependencies) |
| **Terminal Multiplexer** | **`tmux >= 3.0`** recommended for live 80-line screen capture & 1-click HITL approvals |
| **Orchestrator** | **Optional:** auto-connects to `OpenRig` (`127.0.0.1:7437`) if running; works standalone over plain `tmux` otherwise |
| **Zero Residue** | Stopping the CLI with `Ctrl+C` leaves **`0` background daemons** and **`0` system services**. In `--read-only` mode it writes **`0` bytes** to disk and **`0` keystrokes** to `tmux`. |

---

## 2. Choose Your 60-Second Path

| Your Situation | Recommended Path |
|---|---|
| 🔒 **Evaluating on a work laptop** (adjacent prod SSH panes, strict security review) | **[Track A — Zero-Trust Verified Audit](#track-a--zero-trust-verified-audit-work-laptop)** |
| ⚡ **Running Claude Code / Codex / Gemini / Aider in `tmux`** (no OpenRig) | **[Track B — Everyday `tmux` Mission Control](#track-b--everyday-tmux-no-openrig-required)** |
| 🧪 **No agents running right now** (want to see live discovery in 15 seconds) | **[Track C — 15-Second Isolated Sandbox](#track-c--15-second-sandbox-0-agents-running-yet)** |
| 🧠 **Running an OpenRig multi-agent fleet** (queues, slices, epics, phone PWA) | **[Track D — OpenRig Native Fleet & Phone PWA](#track-d--openrig-native-fleet--mobile-pwa)** |
| 🖥️ **Agents run on a remote Linux devbox / VPS** over SSH | **[Track E — Remote SSH Devbox (`127.0.0.1` Tunnel)](#track-e--remote-ssh-devbox-loopback-tunnel)** |

---

## Track A — Zero-Trust Verified Audit (Work Laptop)

When evaluating a new CLI tool next to active work repositories and SSH sessions, separate **package verification** from **first execution**:

### Step 1 — Download without lifecycle scripts & verify npm Sigstore provenance (`0` code execution)

```bash
RIG_AUDIT_DIR=$(mktemp -d) && cd "$RIG_AUDIT_DIR"
npm init -y >/dev/null
npm install --ignore-scripts rig-commander@latest
npm audit signatures
npm view rig-commander@latest dist.attestations
```

**What to verify before running:**
- `npm audit signatures` reports **`1 package`** (`0` transitive dependencies) with **verified registry signatures** and **verified provenance attestations**.
- `dist.attestations` points to `https://github.com/Vedariy/rig-commander` built via GitHub Actions OIDC (`.github/workflows/release.yml`).

### Step 2 — Preflight visible `tmux` panes (`0 capture-pane`) & launch the verified binary

Run the **exact binary you just verified** (no second `npx` network resolution):

```bash
# 1. Dry-run scope check: lists matching panes only (0 screen reads, 0 HTTP server) and exits:
./node_modules/.bin/rig-commander --list-panes --tmux-socket agents

# 2. Launch read-only bridge strictly on isolated socket "agents" without reading ~/.claude or ~/.codex:
./node_modules/.bin/rig-commander --read-only --no-session-logs --tmux-socket agents
```

Open **`http://127.0.0.1:7440`**.
- If socket `agents` has no `tmux` server yet, RigCommander prints `No tmux server on socket -L agents — never falls back to default socket` and **never** touches your default `tmux` socket or prod SSH panes.

---

## Track B — Everyday `tmux` (No OpenRig Required)

Already running `claude`, `codex`, `gemini`, `devin`, or `aider` inside `tmux`?

```bash
# 1. Optional 0.1s preflight — confirm which sessions will be visible (exclude prod-ssh panes):
npx rig-commander@latest --list-panes --tmux-session "ai,claude-*,codex-*"

# 2. Safe read-only first look (0 terminal writes, all POST routes return 403):
npx rig-commander@latest --read-only --tmux-session "ai,claude-*,codex-*"

# 3. Full interactive deck (1-click HITL approvals, /compact, live CTX% & FinOps):
npx rig-commander@latest --tmux-session "ai,claude-*,codex-*"
```

**What you get immediately on `http://127.0.0.1:7440`:**
- **Wait Radar (`L2`):** P0 `NEEDS INPUT` prompts and P1 `CTX >= 75%` overheating alerts sorted to the top.
- **1-Click HITL Gate (`L3`):** Parsed terminal options (`1. Allow once (y)`, `2. Always allow...`, `3. Cancel (esc)`) with flight guards and postcondition verification.
- **Context Thermal & FinOps:** Live token window utilization (`CTX%`), burn rate (`%/h`), inline `⚡ /compact`, and `SUB vs PAYG` cost tracking from local JSONL transcripts (pass `--no-session-logs` anytime to skip transcript files).
- **Additive Read-Only Swarm View:** Automatically visualizes local Antigravity `/swarm`, Claude Teams, and Codex subagent boards alongside `tmux` panes (terminal writes stay disabled on non-`tmux` nodes).

---

## Track C — 15-Second Sandbox (`0` Agents Running Yet)

Want to test live `tmux` discovery without touching your existing sessions? Spin up an isolated socket in 3 commands:

```bash
# 1. Create an isolated tmux session on dedicated socket "agents":
tmux -L agents new -d -s demo-coder 'sh -c "printf \"● Bash(npm test)\n1. Yes, allow once (y)\n2. No, cancel (esc)\n\"; sleep 600"'

# 2. Verify preflight sees exactly 1 pane on socket "agents":
npx rig-commander@latest --list-panes --tmux-socket agents

# 3. Launch RigCommander scoped to socket "agents":
npx rig-commander@latest --read-only --no-session-logs --tmux-socket agents
```

Open **`http://127.0.0.1:7440`** — you will see `demo-coder` flagged with a parsed HITL prompt!  
When finished, press `Ctrl+C` and clean up the test socket completely:

```bash
tmux -L agents kill-server
```

---

## Track D — OpenRig Native Fleet & Mobile PWA

When local `rig daemon` (`127.0.0.1:7437`) is running, RigCommander switches to **OpenRig Native Mode** automatically:

```bash
npx rig-commander@latest
```

- **Full Topology & Queues:** Reads rig clusters, live queue envelopes, `decisions/*.tsv`, parked obligations, `RECAP.md` checkpoints, and Git worktree overlap warnings every 4 seconds.
- **Paired Live Phone PWA (iPhone / Android):**
  1. Expose loopback port `7440` over your private HTTPS tunnel:
     ```bash
     tailscale serve https / http://127.0.0.1:7440
     # or: cloudflared tunnel --url http://127.0.0.1:7440
     ```
  2. Click the **Phone QR** icon in the top bar on your Mac, scan with your phone camera, and enter the single-use 8-character PIN.
  3. Revoke paired phones anytime in 1 click (`~/.config/rig-commander/remote-sessions.json`, mode `0600`).

---

## Track E — Remote SSH Devbox (Loopback Tunnel)

Running your AI agent fleet on a remote Linux workstation or cloud VM? **Keep RigCommander bound to `127.0.0.1` on the server** (never `-H 0.0.0.0` on untrusted networks) and forward the port over SSH:

```bash
# On the remote Linux devbox:
npx rig-commander@latest --no-open

# On your local Mac/Linux laptop:
ssh -N -L 7440:127.0.0.1:7440 user@your-devbox
```

Then open **`http://127.0.0.1:7440`** in your local laptop browser — full SSE streaming, `Origin`/session protection, and zero public ports.

---

## 3. Your First 3 Minutes in the Deck

1. **5-Second Fleet Triage (Top Bar):**
   - **Red pill (`🔴 1 awaiting input · seat`)** → click it (or press `Alt+]`) to jump straight to the blocking HITL prompt.
   - **Multi-Rig Summary Chips (`@core-platform 8 🔴 1`)** → click any rig chip above the graph to focus its highest-priority seat.
   - **Lock Input (`🔒 Lock Input` / `Shift+Space`)** → instant operator hold that pauses Auto-Consent and blocks outgoing terminal sends from the deck.
2. **Answering a Terminal Prompt Safely (Right Inspector):**
   - **`✓ 1. Allow once (y)`** dispatches the single allowlisted keystroke for **this command only**, then verifies in **Action Audit** that the prompt cleared.
   - **`▸ 2. Always allow... (2× click · saves in CLI)`** requires a second confirmation click within 5 seconds because the **underlying CLI** saves a persistent rule in its own config (`.claude/settings.local.json` in Claude Code; `~/.codex/config.toml` or worktree approval in Codex CLI). RigCommander itself stores **zero** persistent allow rules unless you explicitly configure **Scoped Auto-Consent**.
3. **Cooling Context & Inspecting Flow:**
   - When a seat crosses `CTX >= 50–75%`, click inline **`⚡ /compact`** (clears dirty input line with `C-u`, sends `/compact`, and verifies the context drop).
   - Press **`G`** to switch between the **Call Highways Graph** and **Task Gantt / Handoff Flow** (`By Agent`, `By Slice`, `By Epic`).
   - Press **`⌘K` / `Ctrl+K`** to jump to any seat, slice, epic, named shift, or `!` anomaly.

---

## 4. Exact Data, Privacy & Storage Boundaries

- **Network:** Binds strictly to `127.0.0.1:7440` by default (`0` cloud telemetry, `0` analytics, `0` outbound calls unless you explicitly configure Telegram HITL or a remote AI Evaluator endpoint).
- **Live Screen Redaction:** API keys (`sk-*`, `ghp_*`, `AKIA*`, `xoxb-*`), Bearer/JWT tokens, PEM private keys, and `.env` `SECRET=/PASSWORD=/TOKEN=` values are masked on the server **before** `/api/capture` or SSE reaches the browser. Use `--tmux-socket` or `--tmux-session` to isolate panes that print raw keyless passwords.
- **Local Files (`~/.config/rig-commander/`, mode `0600`):**
  - Created **only** in interactive mode (never in `--read-only`).
  - Stores redacted shift metrics (`shifts.jsonl`), circuit-breaker/auto-consent settings, and crash-cart manifests — **never** raw terminal scrollback.
  - Optional `AES-256-GCM` E2EE multi-host vault via `RIGCOMMANDER_VAULT_DIR` + `RIGCOMMANDER_VAULT_PASSPHRASE`.

---

## 5. Troubleshooting & Clean Uninstall

| Symptom | Cause & Fix |
|---|---|
| **Deck shows 0 seats with `--tmux-socket agents`** | Named socket `agents` has no `tmux` server yet (RigCommander never falls back to the default socket). Start agents with `tmux -L agents new -s work 'claude'` or omit `--tmux-socket` to inspect your default socket. |
| **`EADDRINUSE 127.0.0.1:7440`** | Another local instance is already using port `7440`. Pass `-p 7450` (`npx rig-commander@latest -p 7450`). |
| **`403 Forbidden` when clicking HITL or `/compact`** | Deck was started with `--read-only` (or `🔒 Lock Input` is active). Restart without `--read-only` when ready for interactive control. |
| **Headless SSH / WSL2 tries to open a browser** | Pass `--no-open` (`npx rig-commander@latest --no-open`). |

**Clean Uninstall (`0` residue):**
1. Stop the CLI process with `Ctrl+C`.
2. If you used an ephemeral audit folder: `rm -rf "$RIG_AUDIT_DIR"`.
3. If you ran interactive mode and want to remove local settings/shift history: `rm -rf ~/.config/rig-commander`.

---

## Next Steps

- 📖 **[Operator User Guide (`docs/USER_GUIDE.md`)](./USER_GUIDE.md)** — full CLI flags table, keyboard shortcuts, Crash-Cart recovery, FinOps & Telegram HITL.
- 🧭 **[OpenRig L3 Playbook (`openrig/docs/openrig-playbook.md`)](../openrig/docs/openrig-playbook.md)** — multi-agent queue orchestration, `discover/adopt`, `fork`, and Top 7 anti-patterns.
- 🛡️ **[Architecture & Security Passport](https://rig-commander.vercel.app/passport)** — C4 trust boundaries, CSRF/DNS-rebinding defenses, and `560 / 560` test matrix.
