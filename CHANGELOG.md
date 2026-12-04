# Changelog

All notable changes to **RigCommander** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [3.27.0] - 2026-12-05

### 1-Click Agent Spawner (OpenRig Seats + Isolated Git Worktree / tmux) & Expanded CLI Harness Discovery
- **1-Click `+ Agent` Spawner Modal (`openrig/lib/agent-spawner.mjs`, `openrig/server.mjs`, `openrig/index.html`, `openrig/assets/app/actions-console.js`):**
  - **Native OpenRig Seat Mode (`🧩 OpenRig Seat`):** Auto-discovers running OpenRig rigs, pods, and pod-local members (`GET /api/agents/spawn/context`), and adds new seats via the local OpenRig daemon (`POST /api/rigs/:rigId/pods/:podNamespace/members`, equivalent to `rig add`) with **role**, **startup instructions** (`startup.actions: [{ type: "send_text", phase: "after_ready", idempotent: false }]`), **pod-local topology edges** (`delegates_to`, `collaborates_with`, `escalates_to`, `can_observe`, `spawned_by`), and optional sibling Git worktrees (`<repoParent>/.rig-worktrees/<repo>/<id>`).
  - **Standalone `tmux` Mode (`🖥️ Standalone tmux`):** Launches an allowlisted CLI agent inside an isolated sibling Git worktree (`agent/<slug>`) + detached `tmux` session (`execFile(..., { shell: false })`), respecting `--tmux-socket` and `--tmux-session` isolation boundaries while blocking OpenRig-reserved `rig-*` prefixes, `--read-only` mutations (`403`), and remote mobile callers (`403`).
  - **Local `PATH` Availability Detection:** Zero-subprocess `PATH` scan marks installed CLI harnesses first with `✓` and renders uninstalled harnesses as visibly disabled (`cursor: not-allowed`) with hover explanations (`Not found on this machine`), alongside honest `Copy Cmd 📋` command previews and full offline `/demo` simulation.
- **Expanded Universal CLI Harness Support (`openrig/lib/universal-discovery.mjs`, `openrig/lib/resilience/universal-tmux-provider.mjs`, `landing/`, `README.md`):**
  - Added discovery, launch allowlist, and Crash-Cart support for **`OpenCode`**, **`Cursor Agent`**, **`Kimi Code`**, **`Grok Build`**, and **`Amp`** alongside Claude Code, Codex CLI, Gemini CLI, Aider, Goose, Devin CLI, and Pi.
  - Added dedicated regression suite `tests/agent-spawner.test.mjs` (`573 / 573 PASS` across `74` suites, `EXPOSURE_AUDIT_PASS`).

---

## [3.26.0] - 2026-12-04

### Two-Tier Cognitive Architecture, Thumb-Zone Mobile Pause & Read-Only HITL Clarity
- **Two-Tier Perceptual & Cognitive Hierarchy (`openrig/index.html`, `openrig/assets/ui/topology-view.js`, `openrig/assets/app/telemetry-sync.js`, `openrig/assets/styles/deck.css`):**
  - **Global Status & Safety Bar:** Focused the top HUD strictly on fleet risk and safety controls — urgent triage (`🔴 1 waiting · dev-check`), named secondary risk summary (`⚠ 1 CTX >75% (79%) · 1 shared worktree`), spend chip, calm `⌘K` without a duplicate red alert badge, `Auto-Consent: OFF`, and visually isolated `⏸ Pause`.
  - **Map Scope & 1-Click View Optics Bar (`.center-panel-header`):** Kept `[Calm]`, `[Density]`, and `[Hide Idle +N]` directly accessible in 1 click inside the map header alongside inline rig tabs ordered 1:1 with canvas clusters (`All · @core-platform · @kernel`), removing duplicate rig dropdowns, desktop `Hidden idle: N` bottom chrome, and collapsed epic-group controls while moving slice filtering into the Slice Swimlanes bar.
  - **Calm Working Nodes:** Subdued `.status-led.led-working` saturation so routine active seats stay calm while P0 `HITL` routes retain full visual priority.
- **Thumb-Zone Mobile `⏸ Pause` (`48px`) on `390×844` (`openrig/assets/app/actions-console.js`, `openrig/assets/styles/mobile.css`):**
  - Relocated mobile fleet/demo Pause into `#mobileBottomNav` as an isolated `48px` 4th control (`#btnMobileBottomPause`), freeing the top mobile bar to display both count and waiting seat (`🔴 1 waiting · dev-check`) without truncation.
- **Decision Queue Header & Worktree-Aware Option Styling (`openrig/assets/ui/inspector-view.js`, `openrig/assets/app/demo-bootstrap.js`):**
  - Surfaced `.hitl-queue-stepper.is-single-queue` (`📋 Decision queue · 1 | ⏳ 4m`) even for single-item queues, toned down Option 1's emerald styling to cautious slate-amber parity whenever a shared-worktree overlap is active above the command, and clarified per-button human consequences.
- **Zero `--read-only` HITL Confusion (`landing/index.html`, `openrig/assets/app/deck-core.js`, `openrig/server.mjs`):**
  - Added an inline 2-mode Hero launch switch (`🔍 Inspect only` vs `⚡ Full (1-click HITL)`), explicit mobile `🔒 Verify pkg →` CTA, and inside `--read-only` Decks a clickable `🔒 READ-ONLY · Cmd 📋` badge plus an inline `.hitl-readonly-copy-btn` (`Copy launch with HITL Cmd 📋`) that preserves `--tmux-socket` and `--tmux-session` flags.
- **Kernel-Level OS Sandbox Recipes (`landing/guide.html`, `landing/passport.html`):**
  - Documented native macOS `sandbox-exec` rules denying `~/.ssh`, `~/.aws`, and `~/.gnupg` alongside Linux/WSL read-only Docker (`--cap-drop=ALL --user 65534:65534`), with `568 / 568 PASS` automated verification (`EXPOSURE_AUDIT_PASS`).

---

## [3.25.0] - 2026-12-04

### UX, Dark Cockpit Ergonomics & Trust-Chain Clarity
- **Sprint 1 — Dark Cockpit Signal Discipline, Inline HITL Blast-Radius & `1280×720` Dual-Rig Fit:**
  - **2-Axis Dark Cockpit Top Bar (`openrig/assets/app/actions-console.js`, `openrig/assets/app/telemetry-sync.js`, `openrig/assets/styles/deck.css`):** Differentiated offline `/demo` simulation pause (`⏸ Pause (demo)` / `⏸ Пауза (демо)`) from live input hold, surfaced calm desktop `Auto-Consent: OFF` posture, named the single waiting agent directly in the `390×844` mobile triage pill (`🔴 dev-check`), and silenced nominal `0 blocking` / sub-90% topbar CTX chrome.
  - **Inline Worktree Overlap & Per-Button Action Effects (`openrig/assets/ui/inspector-view.js`, `openrig/assets/demo/demo-fixtures.js`):** Added an inline amber shared-worktree / file-overlap jump chip (`⚔️ Shared worktree · overlaps with dev-coder4 →`) directly above the HITL command preview, removed contradictory `(y)` suffixes on numbered CLI prompts, and embedded exact per-button click effects inside both **Allow once** (`1 Enter`) and **Cancel** (`3 Enter`) buttons across desktop and mobile.
  - **Side-by-Side Dual-Rig Fit on `1280×720` Laptops (`openrig/assets/domain/topology-layout.js`, `openrig/assets/ui/topology-view.js`):** Restricted Pass 2 multi-rig row promotion strictly to real geometry collisions (`overflowCount`, `overlapCount`, `edgeThroughCardCount`), keeping `@core-platform` and `@kernel` side-by-side above the fold on `1280×720` viewports; kept P0 `HITL` edge badges horizontal with obstacle clearance (`placeEdgeBadgeRect`), softened urgent frame pulse, muted unselected routine edges/labels, and kept compact selected graph cards sleek while Inspector displays full metadata.
  - **Crisp Editable Draft vs Active Reality in Scoped Auto-Consent (`openrig/assets/ui/auto-consent-view.js`):** Removed washed-out `opacity: 0.78` dimming and repetitive `(OFF in draft)` suffixes on unchecked switches, unified both draft cards under explicit draft framing (`Activate on save (draft)` / `Save Draft (Stays OFF)`), and styled pre-armed draft switches in crisp editable sky-blue.
- **Sprint 2 — Hero Verify-First CTA Inversion, Data-Access Scope Table & Scannable Passport:**
  - **Refined Hero Copy & Verify-Before-Run Hierarchy (`landing/index.html`):** Updated bilingual Hero headline (*"Work with a team of AI agents on one screen — with the full picture of state and actions"* / *«Работайте с командой ИИ-агентов на одном экране — с полной картиной состояния и действий»*), placed `🔒 Verify package & run →` alongside `▶ Launch Interactive Demo` above the unclipped copyable `npx` command with explicit OS-user read-permission boundary notes, raised mobile simulator touch targets to `46px`, and replaced the two-column pain prose with a structured 4-row comparison table.
  - **Explicit `--read-only --no-session-logs` Data-Access Scope Table (`landing/guide.html`):** Added an above-the-fold 4-row data-source & boundary matrix (`tmux`, `Files & writes`, `SSE redaction`, `OS UID / container boundary`), inline expected OIDC attestation fields (`Vedariy/rig-commander`, `publish.yml`), and container isolation guidance (`--cap-drop=ALL --user 65534`).
  - **3-Column Verifiable Security Passport (`landing/passport.html`):** Placed guarantee mode badges directly beneath guarantee titles and dedicated Column 3 (`Verify` / `Проверка`) to property-specific verification links (`567 / 567 PASS` across `73` test suites, `EXPOSURE_AUDIT_PASS`).

---

## [3.24.2] - 2026-12-04

### Security & Hardening
- **Authenticated Live Deck POST Routes & Evaluator Dry-Run Fix:**
  - `deckFetch()` (`openrig/assets/app/deck-core.js`) now automatically attaches `X-Deck-Token` on all mutating same-origin `/api/*` requests; migrated `/api/attach-terminal`, `/api/shifts/rotate`, and `/api/digest/telegram` to `deckPostJson()`.
  - Fixed `POST /api/evaluator/dry-run` (`openrig/lib/routes/guardrails.mjs`) returning `redactedCommand: undefined` by reading `{ text: redactedText }` from `stripAnsiAndRedact()`.
- **HITL TOCTOU Guard, Bare-Shell Barrier & Safer Recovery:**
  - Added `expectedPromptHash` verification (`409 TOCTOU_PROMPT_DRIFT`) across manual Deck clicks (`POST /api/send`) and Telegram HITL callbacks (`openrig/lib/telegram-bridge.mjs`, `openrig/server.mjs`, `openrig/assets/app/actions-console.js`).
  - Removed unsafe `tmux send-keys` fallback after `rig send --dangerously-interact` safety refusals (`409 INTERACT_REFUSED`) and added `409 BARE_SHELL_REFUSED` protection before injecting interactive messages.
  - Hardened `UniversalTmuxResilienceProvider` (`openrig/lib/resilience/universal-tmux-provider.mjs`) to never overwrite live running processes even when `scope === 'seat'` and to clear partial input lines (`C-u`) before relaunching allowlisted binaries.
- **Secret Redaction, Git Diff Gate, Pairing & Plugin Host Isolation:**
  - Expanded `stripAnsiAndRedact()` (`openrig/lib/ai-evaluator/redactor.mjs`) to mask AWS `AKIA`/`ASIA` keys, `github_pat_`, `glpat-`, `npm_`, `hf_`, `rk_live_`, `whsec_`, Telegram bot tokens, `Basic` auth headers, JSON secret fields, URI credentials, query token parameters, PGP blocks, and orphan PEM tails; added per-hunk `.env`/secret filtering to whole-repo `fetchSeatGitDiff()` (`openrig/lib/git-radar.mjs`).
  - Converted `GET /pair?code=` into a non-mutating HTML confirmation interstitial with per-IP `POST /pair` rate limiting (`429`), removed `0.0.0.0` from loopback hosts (`openrig/lib/remote-access.mjs`), stopped `openrig/sw.js` from caching `Cache-Control: no-store` responses, blocked paired remote sessions (`403`) from `/api/plugins/*/setup/*`, parsed `--state-dir` before store initialization, and added `fs.realpathSync` + transactional rollback + `ctx.resilience.resetVaultAdapter()` to `openrig/lib/plugin-host.mjs`.
  - Scrubbed remaining internal guidance defaults (`openrig/server.mjs` now loads optional `~/.config/rig-commander/seat-guidance.json`) and strengthened `scripts/audit-exposure.mjs`.

### Performance & Reliability
- **Subprocess & Memory Bounds at Scale:**
  - Eliminated N× rig-filter telemetry amplification (background refresher warms only `'all'`; side-effect engines fire strictly on `rigKey === 'all'`), parallelized universal `capture-pane` with bounded concurrency (`5`), capped `claudeByMsgId` at `4000` with exact evicted totals and streaming skip for `>256KB` non-usage JSONL lines (fixing an undefined `cu` reference caught by our new live HTTP E2E suite `tests/live-security-and-routes.test.mjs`), capped `swarm-discovery.mjs` JSON reads at `4 MiB`, tightened scrypt KDF bounds (`N <= 32768`, `r <= 8`, `p <= 2`) with non-blocking async `crypto.scrypt` in `SyncFolderVaultAdapter`, and enabled live manifest persistence for Universal Mode (`tmux` without OpenRig).

### UX & Onboarding Polish
- **Dark Cockpit Safety Ergonomics & Start Guide Clarity:**
  - Separated safe one-time HITL decisions (`1. Allow once` + `3. Cancel`) from persistent CLI rules (`2. Always allow`, now isolated inside a collapsed disclosure explaining CLI config storage) and hid keyboard hints on touch viewports.
  - Clarified top-bar input-lock state (`🔓 Input open` / `🔒 Input locked`), added calm fleet blocking summary (`0 blocking work`), uncoupled neutral FinOps spend (`$7.76`) from `Peak CTX`, removed duplicate Auto-Consent modal status badge and framed draft flags explicitly (`ON/OFF in draft`).
  - Restored Day-1 default-socket `npx rig-commander@3.24.2 --read-only --no-session-logs` in Hero with `1280×720` above-the-fold framing, updated Pro Waitlist copy, and split `/guide` Audit Track into 3 copyable steps with expected outputs + an `env -i` clean-env test-tmux command (`565 / 565 PASS` across `73` test suites, `EXPOSURE_AUDIT_PASS`).

---

## [3.24.1] - 2026-12-04

### Added
- **Zero-Capture Preflight CLI Flag (`--list-panes` / `--dry-run-discovery`) & 60-Second Get Started Suite:**
  - Added `listScopedTmuxPanes()` and `formatScopedTmuxPanesReport()` (`openrig/lib/universal-discovery.mjs`, `bin/cli.mjs`) to print visible `tmux` panes and excluded session counts in `~0.1s` with **`0 capture-pane` calls** and **`0` HTTP listeners**, strictly honoring `--tmux-socket` (never falling back to the default socket when a named socket has no server) and `--tmux-session`.
  - Added step-by-step onboarding documentation (`docs/GET_STARTED.md`, synced across `README.md`, `docs/USER_GUIDE.md`, `openrig/docs/user-guide/operator-guide.md`, and `skills/rig-commander-mission-control/SKILL.md`) plus the interactive bilingual **60-Second Start Guide** on `/guide` (`landing/guide.html`) featuring 3 situation tracks (`Zero-Trust Audit`, `Everyday tmux`, `OpenRig + Phone`), 2-step zero-execution Sigstore provenance check (`--ignore-scripts` + `npm audit signatures` + `dist.attestations`) separated from verified binary launch, progressive flag disclosure, a 15-second isolated `tmux` sandbox, and SSH loopback devbox port-forwarding.
- **Above-the-Fold Multi-Rig Summary Strip & Dark Cockpit Ergonomics:**
  - Added `renderRigSummaryChipsHtml()` (`openrig/assets/ui/topology-view.js`, `focusRigCluster()` in `openrig/assets/app/telemetry-sync.js`) rendering compact per-rig status chips (`@rig N 🔴/🟠/✓`) directly in `.center-panel-header` whenever `>= 2` rigs are active.
  - Polished Dark Cockpit graph calm, mobile `390×844` unclipped triage pill (`1 ждёт · seat`), self-explanatory HITL Option 2 CLI persistence labels, `Checks: 4/4` / `Проверки: 4/4` proof bar label, and symmetrical master-OFF project/seat inheritance disclosures in Scoped Auto-Consent (`tests/v313-security-ux.test.mjs`, **`560 / 560 PASS`** across **`72` test suites**, `EXPOSURE_AUDIT_PASS`).

---

## [3.24.0] - 2026-12-04

### Added
- **Local Service Recovery Provider (`launchd` / `systemd-user`, Slice 26):**
  - Added opt-in `LocalServiceResilienceProvider` (`openrig/lib/resilience/local-service-provider.mjs`) registered alongside OpenRig and Universal `tmux` in `openrig/server.mjs`: monitors and recovers user-level background services (`launchd` on macOS, `systemd --user` on Linux) plus optional loopback-only `healthUrl` probes from `~/.config/rig-commander/services.json` (mode `0600`), strictly gated by 2-step SHA-256 `planHash` confirmation via `RecoveryPolicyGate` (`tests/local-service-resilience.test.mjs`).
- **Terminal-Runtime `cwd` JSONL Context Fallback (Slice 31):**
  - Added `enrichTerminalSeatContextFromTranscripts()` (`openrig/lib/universal-discovery.mjs`) with a 15s TTL cache in `openrig/server.mjs` so OpenRig seats running under `terminal` runtime receive live context-window usage (`source: 'cwd_jsonl_fallback'`), guarded by anti-collision (skips ambiguous shared worktrees), incompatible-harness filtering, and `--no-session-logs` compliance.
- **Opt-In Plugin Host API v1, Offline Ed25519 Verifier & Declarative UI Slots:**
  - Added zero-dependency opt-in `Plugin Host API v1` (`openrig/lib/plugin-host.mjs`, `GET /api/plugins`, `RIGCOMMANDER_PLUGINS` / `plugins.json`) exposing hexagonal extension ports (`registerProvider`, `setVaultAdapter`, namespaced `/api/plugins/<id>/*` routes, `events.publishShiftEvent`, and declarative `ui.registerSlot` with fault/timeout isolation) with `0ms` overhead when no plugins are configured.
  - Added air-gap compatible offline `Ed25519` license verifier (`openrig/lib/license-verifier.mjs`) using Node.js built-in `node:crypto` (`0` outbound calls).
  - Added XSS-safe declarative `uiSlots` renderer (`renderPluginSlotsHtml` in `openrig/assets/ui/resilience-view.js`, wired into Crash-Cart Probe and live Fleet Health via `openrig/assets/ui/fleet-advisor-view.js` & `openrig/assets/app/fleet-modals.js`, silent in `/demo` and when `0` plugins are installed) (`tests/plugin-host-and-terminal-fallback.test.mjs`, **`557 / 557 PASS`** across **`72` test suites**, `EXPOSURE_AUDIT_PASS`).

---

## [3.23.0] - 2026-12-03

### Added
- **⌘K Palette 2.0 & Epics / Shift Share Card (Slice 22):**
  - Extended `⌘K` Command Palette (`openrig/assets/domain/command-palette.js`, `openrig/assets/app/shift-git-palette.js`) with `!` findings scope, searchable **Epics** and **Named Shifts** groups, direct Gantt epic jump (`openEpicOnGantt`), and finding-action routing.
  - Added `📦 Epics & QA` mode and `🌅 Shift` window to the `1200×630` Share Card (`openrig/assets/domain/share-card.js`) with strict anonymization of epic, slice, and shift names when Privacy Mode is active, plus full EN/RU localization and multi-epic/multi-slice deduplication for `EpicFinOpsDetector`.
- **E2EE Multi-Host Vault Visibility & BFF (Slice 23):**
  - Added `GET /api/resilience/vault` (`openrig/lib/routes/resilience.mjs`, `openrig/lib/resilience/index.mjs`) and pure host-partition summary helpers (`summarizeVaultHosts`, `buildDemoVaultSummary` in `openrig/assets/domain/resilience-model.js`), exposing adapter mode (`local-fs` vs `sync-folder` AES-256-GCM E2EE), Lamport clocks, local/remote hosts, and skipped-partition warnings.
  - Embedded the live Multi-Host Vault Inventory card (`renderVaultInventoryCardHtml`) inside Fleet Health and the Crash-Cart Probe modal (`openrig/assets/ui/resilience-view.js`, `openrig/assets/ui/fleet-advisor-view.js`).
- **Auto-Consent `advisoryS1VetoOnly` & Safe Playbooks Epic/QA Alert Rule (Slice 24):**
  - Added optional per-scope/default `advisoryS1VetoOnly` flag (`VETO_ADVISORY_S1`, ADR-0019) in `openrig/assets/domain/auto-consent-model.js`, `openrig/lib/auto-consent-engine.mjs`, `openrig/server.mjs`, and `openrig/assets/ui/auto-consent-view.js`: consults Tier-1 System 1 strictly **after** deterministic L0 Hard Safety Vetoes pass (veto-only, never weakens L0, bounded 1.5s timeout, re-checked before TOCTOU critical section).
  - Added 5th read-only Safe Playbook rule `auto_notify_epic_qa_tax` (`openrig/assets/domain/playbooks-model.js`, `openrig/lib/playbook-engine.mjs`, `openrig/assets/ui/guardrails-view.js`) escalating active slices with high QA Rework Tax (`≥ minQaTaxPct`) and multi-shift stalled epics (`2+` shifts) to Shift History, SSE, and optional Telegram with 0 tmux writes and 0 write-quota consumption.
- **Public Showcase & Three-Tier Docs Sync (Slice 25):**
  - Synchronized `landing/index.html`, `landing/guide.html`, `landing/passport.html`, `landing/llms.txt`, `landing/llms-full.txt`, `README.md`, and `openrig/docs/architecture.md` with Slices 15–24 capabilities, honest default-plaintext + opt-in AES-256-GCM vault posture, and **`549 / 549 PASS`** across **`70` test suites** (`1 225 = 1 225` EN/RU keys, `EXPOSURE_AUDIT_PASS`).

### Fixed
- Mapped local `/demo` & `/demo/` cleanly to `index.html` without injecting `DECK_TOKEN` (`openrig/server.mjs`), auto-prepended Node's bin directory to `process.env.PATH` for child `rig` invocations, separated `savedRigSelection` from live filtered `rigSelection` (preventing transient empty polls or `/demo` visits from wiping selected rigs), and added explicit `--read-only` / offline HITL banners with `:disabled` visual feedback and `data-guard-blocked` click protection.

---

## [3.22.0] - 2026-12-03

### Added
- **Proactive QA-Tax & Stalled-Epic Detectors (`EpicFinOpsDetector`, Slice 21):**
  - Added `openrig/lib/fleet-intelligence/detectors/epic-finops.mjs` registered in `FleetIntelligenceEngine` (`finops.qa_tax` for active slices burning `≥ $0.50 & ≥ 30%` QA rework tax or `≥ 2` rework loops, with retrospective closed slices capped at `p3_info`, and `epics.stalled_shift` for epics showing zero progress across `2+` / `3+` shifts).
  - Wired `open_shift_digest` ontology action (`openrig/assets/ontology/actions.js`, `openrig/assets/app/gantt-inspector.js`) and real-math demo QA-tax detection in `/demo` (`openrig/assets/app/demo-bootstrap.js`).
- **Telegram `/shift`, `/epics`, `/finops` Commands & One-Click Shift Digest Delivery:**
  - Extended `TelegramHitlBridge` (`openrig/lib/telegram-bridge.mjs`) with Markdown-safe formatters (`formatTelegramShiftSummary`, `formatTelegramEpicsSummary`, `formatTelegramFinopsSummary`), authorized `/shift`, `/epics`, `/finops` commands, and 60-minute deduplicated `notifyEpicAlert()` for `p1_high` stalled-epic and QA-tax alerts (disabled in `--read-only`).
  - Added `POST /api/digest/telegram` (`openrig/lib/routes/git-shift.mjs`, `403 READ_ONLY_MODE` guarded) and the `✈️ Telegram` button in the Shift Digest modal (`1 193 = 1 193` EN/RU i18n keys, **`538 / 538 PASS`** across `70` test suites).

### Fixed
- Escaped `<seat>` in `guard.tgCommands` inside `openrig/assets/ui/guardrails-view.js` so `/stop <seat>` renders intact.

---

## [3.21.0] - 2026-12-02

### Added
- **Per-Epic & Per-Slice FinOps Cost Attribution & QA Rework Tax (Slice 20):**
  - Added pure time-weighted cost attribution engine `computeEpicSliceFinOps()` (`openrig/assets/domain/finops.js`) and shared zero-dep epic helpers (`openrig/assets/domain/epics.js`), enforcing strict spend conservation (`attributedUsd + unattributedUsd === fleetApiEqUsd`) and honest `—` rendering for unmetered seats.
  - Separated slice & epic API-equivalent spend into **Build**, **1st-Pass QA**, and **QA Rework Tax** (`2+` QA rounds and post-QA fix loops), computing **First-Pass QA Rate** and identifying the top QA-tax slice.
  - Added the **Epic & Slice Economics** panel (`All` / `🔥 With QA tax` filter, 3 KPIs, top QA-tax callout, 3-segment cost bars, and slice-to-Gantt jumps) inside Fleet Advisor → FinOps (`openrig/assets/ui/fleet-advisor-view.js`).
  - Enriched Shift Digest cards and EN/RU Markdown handoff exports (`openrig/assets/domain/shift-digest.js`, `openrig/assets/ui/shift-digest-view.js`) with per-epic and per-slice cost & QA-tax chips (`1 189 = 1 189` EN/RU i18n keys).

### Refactored
- **Modularized `openrig/index.html` (`9 714` → `700` lines, −92.8%):**
  - Split the monolithic inline `<script>` into 12 focused zero-build application modules under `openrig/assets/app/` (`demo-seed.js`, `deck-core.js`, `radar-topology.js`, `gantt-inspector.js`, `telemetry-sync.js`, `actions-console.js`, `fleet-modals.js`, `guardrails-controller.js`, `shift-git-palette.js`, `shell-ux.js`, `demo-bootstrap.js`, `pwa-update.js`) with shared test loader `tests/helpers/load-deck-scripts.mjs` and **`534 / 534 PASS`** across `69` test suites (`tests/finops-epics.test.mjs`).

---

## [3.20.0] - 2026-12-02

### Added
- **Named Shifts Ledger & Persistent Shift Snapshots (`shifts.jsonl`, Slice 19):**
  - Added zero-dependency `ShiftLedgerStore` (`openrig/lib/shift-ledger.mjs`) persisting named closed shifts and the active open shift to `~/.config/rig-commander/shifts.jsonl` (mode `0600`, atomic temp + rename, secret/OS-path redaction, **0 disk writes in `--read-only`**).
  - Added `GET /api/shifts`, `POST /api/shifts/rotate`, and enhanced `GET /api/digest` with `?window=shift` (since active shift start) and `?shiftId=<id>` (archived shift view), plus in-memory demo shift rotation and pre-populated demo history (`buildDemoClosedShifts`).
- **Shift-over-Shift Comparison & Multi-Shift Epic Trail:**
  - Added pure domain helpers `formatDefaultShiftLabel`, `buildShiftRecord`, `computeEpicShiftHistory`, and `compareShiftRecords` (`openrig/assets/domain/shift-digest.js`).
  - Enhanced the Shift Digest modal (`openrig/assets/ui/shift-digest-view.js`) with a shift switcher dropdown, inline `Close & start new shift` rotation form (hidden in `--read-only`), `vs previous shift` comparison bar (`completed`, `blocked`, advanced & stalled epics), and per-epic multi-shift trail (`🕒 N shifts` + `STALLED` badge).
- **Epic Grouping in Gantt & Slice Swimlanes:**
  - Added `By Epic` (`По эпикам`) 3rd grouping mode to the Gantt toolbar (`groupGanttLanesByEpic` in `openrig/assets/domain/gantt-model.js` and `openrig/assets/ui/gantt-view.js`) showing epic progress (`N sl · M sp · X%`) with collapsible swarm groups.
  - Added `📦 By Epic` / `Flat` toggle to Slice Swimlanes (`openrig/assets/ui/topology-view.js`) displaying epic progress (`done/total · pct%`) and multi-shift span counters (`🕒 N sh.`), persisted in `preferences.js` with full EN/RU parity (`1 171 = 1 171` keys) and **`530 / 530 PASS`** across `68` test suites (`tests/shift-ledger.test.mjs`).

---

## [3.19.1] - 2026-12-02

### Security & Accuracy Fixes
- **Strict `--read-only` Zero-Network Guarantee for `SelfUpdater`:**
  - Passed `readOnly: READ_ONLY_MODE` to `SelfUpdater` and gated background `selfUpdater.check()` timers in `openrig/server.mjs` behind `if (!READ_ONLY_MODE)`. In `--read-only` mode, `SelfUpdater.check()` now performs **0** outbound `fetch()` calls to `registry.npmjs.org` and `applyUpdate()` returns `READ_ONLY_MODE`.
- **Fleet Advisor XSS Hardening, Honest WWR Metrics & EN/RU Parity:**
  - Eliminated inline JS string interpolation (`selectAgent('${id}')`, `setFleetCategoryFilter`, `setPoolBillingPlan`) in favor of escaped `data-*` attributes and wrapped all telemetry fields (`shortName`, `harness`, `model`, `role`, `firstPassPct`) in `escapeHtml()`.
  - Replaced synthetic hardcoded Topology WWR estimates (`1.9` / `~18m`) with real wait/work latency measurements computed from Gantt spans and open queue timestamps (or honest `—` / `NO SAMPLES` when unmeasured), and localized Quality, Topology, and dynamic seat role labels across EN & RU (`1 148 = 1 148` keys).

### Architectural Refactoring & Test Coverage
- **Shared Domain Utilities:** Consolidated `escapeHtml`, `shortSeat`, `rigFromSeat`, and `toMs` into zero-DOM `openrig/assets/domain/format.js`, removing duplicate definitions across domain, UI, and backend modules.
- **Modularized Frontend & Demo Fixtures (`openrig/index.html` −1 620 lines):** Extracted `openrig/assets/ui/fleet-advisor-view.js`, `openrig/assets/ui/shift-digest-view.js`, and `openrig/assets/demo/demo-fixtures.js` with direct unit tests (`tests/extracted-views.test.mjs`).
- **Modularized Zero-Build CSS (`openrig/assets/styles/deck.css` −2 929 lines):** Split auxiliary modal styles into `modals.css` and all `≤ 768px` mobile PWA breakpoints into `mobile.css` (precached in `sw.js`), removing `15` dead duplicate selector blocks, `109` overridden declarations, and `44` redundant `!important` flags with pixel-diff verification.
- **Modularized Backend (`openrig/server.mjs` −928 lines):** Extracted `openrig/lib/usage-reader.mjs`, `openrig/lib/history-builder.mjs`, `openrig/lib/seat-guidance.mjs`, and `openrig/lib/tmux-dispatcher.mjs` while preserving 100% public re-export compatibility, expanding automated test coverage to **`525 / 525 PASS`** across `67` test suites (`tests/inspector-model.test.mjs`, `tests/extracted-views.test.mjs`, `tests/server-modules.test.mjs`).

---

## [3.19.0] - 2026-12-02

### Added & Improved
- **Unified HITL Queue Stepper (`1 / N`, Slice 15):**
  - Added pure HITL priority queue (`openrig/assets/domain/hitl-queue.js`) sorting pending approvals by downstream blast radius (`blockingCount`), wait age, and seat identifier.
  - Added compact `🔴 HITL 1 / N` stepper bar inside the Inspector with `◀ / ▶` navigation, peer jump chips, `Alt+[` / `Alt+]` keyboard shortcuts, and a folded duplicate HITL verdict summary (`<details class="insp-hitl-verdict-fold">`) to clear multi-seat approvals in seconds without bouncing back to the Radar.
- **Universal Tmux Crash-Cart Recovery (`UniversalTmuxResilienceProvider`, ADR-0018 Port 1, Slice 16):**
  - Implemented capability-negotiated `ProcessRecoveryProvider` (`id: 'universal-tmux'`) alongside `OpenRigResilienceProvider` in `FleetResilienceService` to plan and execute 2-step SHA-256 `planHash`-confirmed Crash-Cart recovery for standalone non-OpenRig tmux agents (both shell-exited panes and disappeared sessions).
  - Enforced strict runtime binary allowlist (`RUNTIME_LAUNCH_BINS`), `execFile(..., { shell: false })`, `--tmux-socket` / `--tmux-session` isolation, and automatic `rig-*` session exclusion.
- **Zero-Dep Encrypted State Vault (`AES-256-GCM + scrypt + AAD`, ADR-0018 Port 2, Slice 17):**
  - Added zero-dependency `StateCryptoCodec` (`openrig/lib/resilience/state-crypto.mjs`) using Node.js built-in `node:crypto` (`AES-256-GCM` + `scrypt` key derivation + authenticated AAD binding `schemaVersion|bundleType|hostId|lamportClock` + post-decrypt SHA-256 verification + DoS bounds on `scrypt` parameters).
  - Added `SyncFolderVaultAdapter` (`id: 'sync-folder-e2ee'`, `openrig/lib/resilience/sync-folder-vault.mjs`) with atomic `0600` per-host partitions (`hosts/<hostId>/fleet-manifest.v1.json`) and strict plaintext downgrade protection (activated via `RIGCOMMANDER_VAULT_PASSPHRASE` + optional `RIGCOMMANDER_VAULT_DIR`).
- **Shift Handover 2.0 — Epics & Slices Correlated with Shifts (Slice 18):**
  - Added 2-pass `inferEpicGroups()` (`explicit epic/mission` → shared 2-token prefix → shared 1-token prefix among remaining slices → `project`/`rigId` fallback) and human-readable `displayTitle` fallback for untagged `q:qitem-*` work items.
  - Enhanced `diffTelemetrySnapshots()` to persist `slice_milestone` transitions (`started`, `qa`, `blocked`, `closed`) into `shift-events.jsonl`, and `buildShiftDigest()` to fuse `ganttItems` + `activeQueue` into shift-correlated `epicRollups[]` (`progressPct`, `inShiftDelta`: `closed_in_shift` / `started_in_shift` / `continued_in_shift`, `qaRounds`, `shiftEventsCount`).
  - Upgraded the Shift Digest modal and EN/RU Markdown export with interactive Epic/Slice cards, shift-correlation badges, `🔍 Events` timeline cross-filtering, and a `🎯 Slices` filter chip.

---

## [3.18.0] - 2026-12-02

### Added & Improved
- **Mobile PWA 2.0 (`390×844` Ergonomics & Reliability):**
  - Fixed blank black `Triage` tab on mobile by overriding desktop `.main-layout.left-collapsed #panelLeft` rules, restored `#centerBottomBar` below `.canvas-wrap`, centered the horizontal map scroll on the selected/HITL seat (`centerMobileCanvasOnSelectedNode`), synced `#mobileRadarBadge` to P0 crimson / P1-only amber (`.is-warn`), and raised mobile touch targets (`48 px` HITL buttons, `40 px` lens tabs, `≥ 36 px` topbar/radar/map controls).
- **Gantt 2.0 & Multi-Rig Dark Cockpit Clarity (`G`):**
  - Added instant search (`#ganttSearchInput`), topbar slice sync, `⚡ Active only` filter, `→ NOW` jump, Critical Path highlight (`kpis.criticalPath`, `data-critical-path="1"`), clickable agent lane labels, and `🗺️ On map` pivot from the span detail drawer.
  - Added collapsible multi-rig `@rig` headers prioritizing product delivery rigs first, `@kernel` second, and folding `🐝 SWARM` clusters by default in `ALL RIGS` view (auto-expanding on search, focus, selection, or 1 click).
  - Rendered pre-window ongoing spans (`data-full-window="1"`) as calm translucent dashed glass with `← ` indicators, stripped redundant `@rig` suffixes inside rig sections, widened left labels to `216 px` to prevent `🪃N` overlap, and added crisp `.g-bar-label` stroke halos for contrast on every hue.
- **Unified Decision Stream Filters & Safe Batch Ontology Actions:**
  - Added source filter chips (`All`, `Operator`, `Auto`, `QA`, `AI`) with accurate counts, `Show all (N)` / `Collapse` toggle, and 1-click `Policy ↗` / `AI ↗` deep links directly on `AUTO` and `AI VETO` decision cards.
  - Added pure batch ontology planner & sequential executor (`openrig/assets/domain/batch-actions.js`) for homogeneous Wait Radar alerts: `🩺 Plan (N)` interactive recovery modal on grouped `SHELL` crashes plus 2-step confirmed (`⚠️ Confirm (N)?`, 5 s) `/compact all` and `Wake all` batch bars honoring `--read-only`, Input Lock, and per-seat `ActionAuditLog` verification.
- **Public Showcase & Laptop `1280×720` Polish:**
  - Added 1-click `+ --tmux-socket agents` toggle directly beside the hero `npx` command with explicit read-boundary caption and `Verify Sigstore →` link (`#verify-sigstore`), plus full-width non-clipping quickstart command in `/guide`.
  - Fixed `1280×720` multi-rig cluster height estimation (per-row heights + active card bottom clearance above dormant bench), added inline `2× / 5s` badge on broad HITL options + inline blocking impact above HITL buttons, deduplicated the Auto-Consent `OFF` banner, and achieved `0` tiny targets across desktop & laptop captures.
- **Multi-Vendor Discovery & Provider Contracts (`iter12`):**
  - Expanded first-class runtime recognition (`gemini-cli`, `agy`, `aider`, `opencode`, `goose`, `devin`, `claude-code`, `codex`, `pi`) and added additive non-OpenRig tmux pane discovery alongside OpenRig rigs (`mergeAdditiveUniversalFleet`, opt-out via `RIGCOMMANDER_DISABLE_ADDITIVE_TMUX=1`) with automatic deduplication of OpenRig-managed sessions.
  - Extended `openrig/lib/provider-contracts.json` and `npm run verify:providers` to 7 providers (adding optional contracts for `gemini-cli`, `aider`, and `opencode`) and surfaced a collapsible Multi-Vendor Provider Contracts matrix in Fleet Advisor → Health.

---

## [3.17.0] - 2026-12-02

### Added & Improved
- **Dark Cockpit Gantt & Route X-Ray (`openrig/assets/ui/gantt-view.js`, `openrig/assets/ui/topology-view.js`, `openrig/assets/styles/deck.css`):**
  - Tagged timeline spans (`data-span-state="open|anomaly|done"`) and handoff sequence steps (`data-step-state`) so completed normal work rests calmly (`fill-opacity: 0.46` / `opacity: 0.78`) and illuminates on hover/selection while `LIVE`, long waits, and QA bounces stand out immediately.
  - Recolored the `NOW` timeline marker from P0 crimson (`#ff2a6d`) to calm cyan (`rgba(0,240,255,0.68)` / `#7dd3fc`), hid the KPI legend when the window is empty, and aligned the wait/work ratio track colors with the legend.
  - Refreshed the Route X-Ray drawer with calm slate glass chrome and distinct semantic card styling (`is-live`, `is-blocked`, `is-done`) using clean `●` indicators.
- **Dark Cockpit Modals & Mobile PWA Ergonomics (`openrig/assets/styles/deck.css`, `openrig/index.html`):**
  - Unified all tool modals (`Fleet Advisor`, `Guardrails / Auto-Consent / Playbooks / AI Evaluator`, `Shift Digest`, `Context Lineage`, `Share Card`, `Mobile QR`, `Git Diff`, `Terminal`, and `⌘K` Command Palette) on calm slate glass chrome with neutral `#f1f5f9` headings (reserving color for live statuses and alerts).
  - Hardened mobile `390×844` responsiveness: bottom-sheet modal layout with safe-area padding, single-row horizontally scrollable Gantt toolbar and Guardrails tab bar, hidden mobile Gantt legend (`≤ 640 px`), stacked Fleet summary bar, and non-clipping center header (`≤ 520 px`).
- **HITL-First Inspector Priority & Honest Live Cockpit Fixes (`openrig/assets/ui/inspector-view.js`, `openrig/assets/domain/inspector-model.js`, `openrig/assets/domain/decision-stream.js`, `openrig/assets/ui/radar-view.js`, `openrig/index.html`):**
  - Promoted active HITL prompt commands, action buttons (`1 / 2 / 3`), and 5-second double-click safety notes to the top of the Inspector (`is-hitl-priority`) above the `CTX` strip and verdict card so all HITL decisions stay 100% above the fold on `1280×720` laptops and `390×844` phones.
  - Removed duplicate `CTX` from the red P0 topbar badge and split P1 blocker counts honestly into `SHELL`, `PARKED`, and `CTX` (so `2 SHELL` crashes never display as `2 CTX`).
  - Added an explicit neutral **`idle`** lifecycle state (`Idle` / `Простаивает`) instead of amber `Waiting on dependency` on healthy idle seats, collapsed P2-only idle verdicts to a single calm row, scoped fleet storm hints strictly to affected seats across all branches, removed the dangling leading dot on wrapped role subtitles, and bumped the `✓ 4/4 OK ▾` hit target to `24 px` desktop / `32 px` mobile.
  - Kept selected dormant bench capsules compact (`24 px`) so selecting a dormant seat never overlaps neighboring bench nodes (while hover still previews metadata).
  - Tagged playbook actions (`evalId: "playbook:..."`) as **`AUTO`** in the Unified Decision Stream, wired `/demo` to fuse `OPERATOR` + `AUTO` + `DEMO_SHIFT_EVENTS`, removed redundant `[BLOCKED]`/`[QA]` bracket prefixes so slice titles stay readable, and separated cross-rig `@rig` labels cleanly in Wait Radar cards.

### Fixed & Verified
- Refreshed Landing (`landing/index.html`), Public Passport (`landing/passport.html`), Agent Skill (`SKILL.md`), and PWA Service Worker cache (`rigcommander-pwa-v3.17.0`).
- Expanded automated test suite to **491 / 491 passing tests** across **60 test suites** (`npm test`) with `npm run audit:exposure` passing cleanly.

---

## [3.16.0] - 2026-12-01

### Added & Improved
- **Operational Ontology v2.3 (`openrig/assets/ontology/*`, `openrig/server.mjs`):**
  - Expanded the canonical operational twin to **10 object types** and **12 guarded action categories**, adding normalized `DecisionRecord` (with `rigId`-scoped `getDecisionsForScope`), `ControlPlaneState` & `guardrails`, and `evaluationRecords`.
  - Enforced `canWriteBack` guards directly inside ontology preconditions so disconnected seats (`hasLivePane === false`) and read-only Swarm workers emit zero write-back actions on every surface.
  - Promoted `shellExited` (`P1`) and `schemaDrift` (`P2`) to first-class deduplicated situations, added `isDevinHarness()` + canonical `buildAdjustPromptScopeAction()`, and added a dedicated **`devin` (`🔷 DEVIN (SWE)`)** FinOps model pool.
- **Unified Operational Decision Stream (`openrig/assets/domain/decision-stream.js`, `openrig/assets/ui/radar-view.js`, `openrig/server.mjs`):**
  - Replaced the static `decisions/*.tsv`-only block with a live, deduplicated, chronologically sorted **Decisions Log** fusing all 5 real decision sources with explicit origin badges (`OPERATOR`, `AUTO`, `QA / GATE`, `AI VETO`, `SHIFT`, `TSV`) and direct click-through to queue `Context Lineage` or seat focus.
  - Upgraded `readRecentDecisions` to traverse up from nested worktree directories (`cwd`, `..`, `../..`, and parent rig workspaces) with per-rig attribution, and added a zero-I/O `shiftDecisionEvents` telemetry slice so decisions persist cleanly across restarts while filtering out telemetry checkpoints and noisy alerts.
- **Dark Cockpit Seat Inspector (`openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`):**
  - Eliminated duplicate `@rig` labels in the inspector header and collapsed the 4-chip green proof bar into a calm inline **`✓ 4/4 OK ▾`** / **`✓ 4/4 в норме ▾`** pill when all checks are healthy (auto-expanding all 4 chips on any `warn`/`fail` or click).
  - Reclaimed ~180–220 px of vertical height for live `TMUX` on healthy seats by hiding empty `0%` context bars on seats without token metrics, compacting nominal `"Do not intervene"` verdicts, omitting `"0 warnings"` nominal banners, quieting idle AI Evaluator triggers, and scoping fleet-wide hints to affected seats.
- **Dark Cockpit Topology Graph (`openrig/assets/ui/topology-view.js`, `openrig/index.html`, `openrig/assets/styles/deck.css`):**
  - Hid the redundant green `ALL HIGHWAYS` label in default mode (showing `#activeFilterLabel` strictly as a clickable reset chip when a slice filter is active) and locked the center header to a clean single row.
  - Suppressed resting floating `Zzz...` balloons on idle cards until hovered/selected so attention stays on `working`, `urgent`, `parked`, and `shellExited` seats.
  - Tagged cross-rig static edges (`is-cross-rig`) and calmed non-P0 resting static edges/badges at rest while illuminating them to 100% contrast on hover/selection Spotlight.

### Fixed & Verified
- Fixed a live initialization `ReferenceError` in the left-rail decision stream wiring (`LIVE_QITEMS` / `window.LIVE_GANTT`) and added a real `openrig/index.html` VM regression test plus render-error console diagnostics.
- Updated Public Passport (`landing/passport.html`), Landing (`landing/index.html`), Agent Skill (`SKILL.md`), and PWA Service Worker cache (`rigcommander-pwa-v3.16.0`).
- Expanded automated test suite to **485 / 485 passing tests** across **60 test suites** (`npm test`) with `npm run audit:exposure` passing cleanly.

---

## [3.15.2] - 2026-12-01

### Added & Improved
- **Devin CLI Scope Stepper & Multi-Harness Idle / Model Parity (`openrig/assets/domain/prompt-parser.js`, `openrig/assets/ui/inspector-view.js`, `openrig/server.mjs`):**
  - Added live permission-scope extraction (`← ◼◼ → <scope>` and `←→ 1-2 scope`) and a compact `.hitl-scope-stepper` control strip (`← Narrower` / `Wider →` · `← Уже` / `Шире →`) above arrow-navigated HITL options, dispatching `Left` / `Right` (`adjust_prompt_scope`) with fast step responsiveness while retaining the 5-second double-click safety guard on session-scoped `Allow` grants.
  - Added full Devin CLI idle/autonomous terminal screen classification (`❭ Ask Devin to build features...`, `SWE-2 High · autonomous`, `ctrl+o to expand edits`), live model detection (`SWE-2 High`), and clean-vs-dirty input box detection.
- **Consolidated `36 px` Bottom Dock & Compact Retained-Context Badges (`openrig/assets/ui/topology-view.js`, `openrig/index.html`, `openrig/assets/styles/deck.css`):**
  - Unified `Quiet Clusters` (now an upward-opening popover with escaped rig chips and one-click `Expand all`) and collapsible `Slice Swimlanes` into a single `36 px` `#centerBottomBar` dock to maximize graph canvas height.
  - Replaced verbose retained-context text on compact topology node cards with concise `~pct%` `.pill-retained` badges paired with full localized hover tooltips.
- **Thermal Curve Embedded in `/compact` Controls (`openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`):**
  - Embedded each seat's live exponential context thermal curve directly inside `compact_context` and `manual_compact` buttons, clipped horizontally to the seat's current context fill percentage.

### Fixed & Verified
- Updated Architecture & Security Passport (`landing/passport.html`, `public/passport/index.html`, `openrig/passport.html`) and PWA Service Worker cache version (`rigcommander-pwa-v3.15.2`).
- Expanded automated test suite to **478 / 478 passing tests** across **59 test suites** (`npm test`) with `npm run audit:exposure` passing cleanly.

---

## [3.15.1] - 2026-12-01

### Added & Improved
- **Dark Cockpit Wait Radar (`openrig/assets/ui/radar-view.js`, `tests/radar-view.test.mjs`):**
  - Extracted the Wait Radar list into a pure zero-dependency ESM view module with full EN/RU localization parity and XSS escaping.
  - Grouped 2+ crashed `SHELL` seats into one compact amber card (`Exited to shell · N` / `Вышли в shell · N`) with full readable seat names and compact 1-click per-seat restart controls (~4× height reduction).
  - Upgraded `CTX` warning cards (`65%+`) to compact Dark Cockpit alerts and deduplicated shared `@rig` labels on same-rig task handoff rows (`dev-owner → dev-check-devin` + single `@rig` chip).
  - Fixed tab counter math (`All === Blockers + Tasks`) by folding low-priority system signals (`undelivered-wake`, `change-detector`) into a quiet collapsible disclosure at the bottom of the list.

### Fixed & Verified
- Updated PWA Service Worker cache version (`rigcommander-pwa-v3.15.1`).
- Expanded automated test suite to **472 / 472 passing tests** (`npm test`) with `npm run audit:exposure` passing cleanly.

---

## [3.15.0] - 2026-12-01

### Added & Improved
- **3-Lens Seat Inspector (Variant A+):**
  - Pinned seat header with 4-step proof bar (`Seat · Process · Session · Freshness`), seat back-stack breadcrumb navigation, and 3 always-discoverable lenses (`Agent` / `Obligations` / `QA`) so queue length never buries QA scorecards or terminal controls.
  - Added **Executive Synthesis Verdict** (`Now · Team Impact / Blast Radius · Decision`), including explicit *"Do not intervene"* guidance during active hot-context work and honest parked-inbound summaries.
  - Lowered contextual `⚡ /compact` readiness to `50%` and placed an inline `⚡ /compact` trigger directly on the top context strip (disabled on Pi and read-only Swarm seats).
  - Added HITL snapshot freshness & shift guards, `/new` and `/clear` inline continuity confirmation, scoped queue filters (`This Seat` / `Rig` / `Fleet` + `Blocked only`), honest card click behavior (never copies CLI on card body), and sample-size confidence labeling in QA scorecards.
- **Tiered AI Evaluator v2 UI (`Guardrails → AI Evaluator`):**
  - Redesigned the Advisory-Only AI Evaluator configuration with a live decision-chain bar (`Tier 0 Vetoes → Playbooks → S1 → S2 → HITL`), 5 one-click hardware/subscription profiles, visual `System 1 → Entropy Escalation Gate → System 2` pipeline with collapsible endpoint drawers, runtime Fail-Closed privacy boundary conflict banner, and an interactive **Dry-Run Pipeline Check** (`0 tmux writes`) showing route and secret redaction.
  - Achieved full EN/RU localization parity across all evaluator form labels, profile badges, and local-cost indicators.
- **Live-First Startup Flow & Honest Lifecycle Separation:**
  - Replaced premature sample seeding on live entry with a 7-stage diagnostic startup strip (`Browser → Bridge → Daemon → Discovery → Registry → History → Recovery`), per-tab allowlisted metadata retention, and automatic 4-second collapse once live telemetry connects.
  - Separated `disconnected` / `detached` / `exited` / `recoverable` / `intentionallyStopped` seats from live panes (`hasLivePane: false`), displaying historical context as retained samples without triggering live critical alerts, and prioritizing live connected seats for default initial selection.
- **Dark Cockpit Single-Row `48 px` Command Bar & Unified Exception Slot:**
  - Consolidated the multi-bar top chrome (`~210 px`, 22+ competing controls) into a single `48 px` 3-zone Dark Cockpit bar (System Truth & Exceptions · Command Palette `⌘K` + Perceptual View Capsule · Safety & Tools Menu).
  - Enforced pre-attentive color hygiene: eliminated false-red signals on the historical Shift Catch-Up counter, idle Auto-Consent `Stop Auto` button, and normal Guardrails state, reserving crimson strictly for active P0 HITL, active countdown/capped auto-consent, offline bridge, and tripped circuit breakers.
  - Converted the permanent 7-stage startup banner into an anchored opaque slide-left drawer triggered by `[● Live · rigs/seats ▾]`, with a 4-second live hold, hover-to-pause, >5-second hover expansion to viewport height, and 3-second smooth slide-out with zero vertical layout shift on the graph.
  - Routed partial rig outages (`rig_down`), control-plane queue hygiene, and tripped Circuit-Breaker alerts (`🛡️ TRIPPED` / `🛡️ СТОП-КРАН`) into a unified topbar Exception Slot, keeping a full-width outage bar strictly for `daemon_down`.
- **Devin CLI Arrow-Navigated HITL Detection & Paced Tmux Delivery:**
  - Extended live terminal HITL prompt parsing to recognize Devin CLI's unnumbered cursor-navigated permission dialogs (`❭ Allow / Yes, and allow all ... / Deny` + `↑↓ select · ←→ 1-2 scope · ↵ confirm · esc cancel`, wide and narrow wrapped panes) and `Requesting write/read/shell access` headers.
  - Generated cursor-relative keystrokes (`Enter`, paced `Down Enter` / `Up Enter`, and drift-safe `Escape`), guarded `config.json` persistence with 2-click confirmation, and kept Auto-Consent conservative (escalating Devin CLI sandbox scope changes to human P0 HITL).
- **Fleet Multi-Rig Picker, Unified Header Icons & Graph Polish:**
  - Replaced single-rig `<select>` with a checkbox-based **Multi-Rig Selector** (`All Rigs` / explicit subset / empty scope) using a native popover with keyboard navigation, outside-click preservation, and union filtering across Graph, Gantt, Wait Radar, and Inspector.
  - Relocated the floating bottom tool dock into compact unified inline header action icons with responsive Tools overflow.
  - Aligned call highway badges along the local Bezier curve tangent with collision clearance, introduced compact beating-heart working badges (`❤️ N`) with full localized `aria-label` tooltips, added bounded second-click confirmation countdowns on risky HITL actions, preserved downward-anchored compact card expansion across rig filter changes, and preserved honest observed harness/model labels on terminal seats.

### Fixed & Verified
- Updated PWA Service Worker cache version (`rigcommander-pwa-v3.15.0`) and aligned `network-first` static asset comments.
- Trimmed `skills/rig-commander-mission-control/references/operator-runbook.md` within the 200-line progressive-disclosure budget.
- Expanded automated test suite to **469 / 469 passing tests** (`npm test`) with `npm run audit:exposure` passing cleanly.

---

## [3.14.4] - 2026-11-28

### Added & Improved
- **Uniform Monochrome SVG Floating Tool Dock (`openrig/index.html`, `openrig/assets/styles/deck.css`):**
  - Replaced mixed emojis in the draggable floating tool dock with a unified `18×18` stroke-`1.8` monochrome SVG icon set matching the Calm Focus lotus, with live `.is-active` cyan state highlighting for `CALM`, `Audio`, `Compact`, `Idle`, and `Fullscreen`.
- **Plain-Language Topbar Safety Controls (`openrig/assets/domain/i18n.js`, `openrig/index.html`):**
  - Eliminated duplicate "Pause" buttons in the topbar: Auto-Approve now reads `⚡ Auto-Approve: {n} rules · {count} [⏸ Stop Auto]` / `⚡ Авто-ответы: {n} правил · {count} [⏸ Стоп авто]`, while the global kill-switch is clearly distinguished as `🔒 Lock Input` / `🔒 Блок ввода`.
- **Outer-Edge Sidebar Arrows & Compact Scope Selectors (`openrig/assets/styles/deck.css`):**
  - Pinned left/right Wait Radar & Inspector collapse arrows to the outer left/right screen edges (`left: 0` / `right: 0`) and constrained the inline `All Rigs` / `All Flows` dropdowns in the canvas header so they never clip against view toggles.

### Fixed (Bugfixes & Regressions)
- **Action Button Honesty in Fleet Health Action Plan (`openrig/assets/ontology/actions.js`, `openrig/assets/ui/resilience-view.js`, `openrig/index.html`):**
  - Wired `Hygiene Crash-Cart` and `Clean Zombie Queue` buttons to open the real interactive 2-step Hygiene Plan modal (`transport: 'hygiene_modal'`) instead of copying a read-only CLI command to the clipboard.
  - Raised the `openrig.sqlite` P0 degradation threshold from `100 MB` to `512 MB` (`openrig/assets/domain/control-plane-model.js`) so normal active SQLite history no longer falsely craters Fleet Health into `CRITICAL RISK` without an actionable 1-click fix.
  - Documented the **Action Button Honesty Rule** as a hard UX invariant in `AGENTS.md`.

---

## [3.14.3] - 2026-11-28

### Added & Improved
- **Uncluttered Only-Graph Landing Hero & Synchronized Dual-Mode Switcher (`landing/index.html`):**
  - Updated H1 & subtitle (EN/RU) to frame the full multi-agent CLI fleet value proposition across any terminal/tmux CLI agent (Claude Code, Codex, Gemini, OpenCode, Aider, Swarms & more).
  - Replaced stacked preview cards with a real curved-highway inline SVG Topology Graph (`@core-platform · 5` + `@kernel · 2`) matching `/demo` 1-to-1, with Wait Radar (`2 · RADAR`) and Inspector (`P0 · INSPECTOR`) tucked into collapsible side edge handles by default and expanding on click or node selection.
  - Added interactive `Fleet (OpenRig)` (`Graph | Gantt`) ⇄ `Plain tmux` (`Panes | Gantt`) toggle directly in the hero preview header.
- **Multi-Project Clustering in `/demo` & Clickable Home Navigation (`openrig/index.html`, `openrig/assets/domain/topology-layout.js`, `openrig/assets/styles/deck.css`):**
  - Added 2 active working agents in `@kernel` (`kernel-dev` → `auth-guard` → `kernel-qa`) alongside `@core-platform · 5` to showcase live multi-project clustering, with urgent (P0 HITL) clusters prioritized on Row 0 on compact `1280×720` screens.
  - Made `💠 RIGCOMMANDER` (and mobile `💠 RigCmd`) in `/demo` a clickable `<a href="/">` link back to the landing page.
- **Floating Draggable Icon Tool Dock & 7-Group Human Factors Taxonomy (`openrig/index.html`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`):**
  - Added a Photoshop/Figma-style draggable, flippable (`⇄`), collapsible floating icon toolbar (`38×38px` controls, persisted in `localStorage`) with a minimal inline SVG lotus icon for `Calm Focus`, and grouped both the `Tools` menu and floating dock by Human Factors categories (Perceptual Load, Cognitive Load, SA/DSS, Scope, Settings & Guardrails, Learn & Docs, General Control).
  - Promoted Rig & Flow scope selectors (`#rigFilterSelect`, `#sliceFilterSelect`) directly into the center canvas header next to `Call Highways`, and restored centered left/right collapse edge arrows on Wait Radar and Inspector borders.
- **Real Actionable `Attach` Button (`openrig/server.mjs`, `openrig/assets/ui/inspector-view.js`, `openrig/index.html`):**
  - Replaced passive clipboard copy on `Attach` with a local-only guarded `POST /api/attach-terminal` route (opens Terminal.app / iTerm2 on macOS or Linux terminal emulator attached to the validated `tmux` session) and automatic fallback to the built-in 80-line interactive Live Terminal modal in `/demo`, `--read-only`, or remote sessions.
- **Resurrect & Control-Plane Hygiene Ergonomics (`openrig/lib/resilience/*`, `openrig/assets/ui/resilience-view.js`, `openrig/lib/routes/resilience.mjs`):**
  - Added **Forget rig (`Dismiss`)** button + `POST /api/resilience/dismiss` endpoint to remove unrecoverable/obsolete rigs from the Resilience Vault.
  - Auto-extracted allowlisted `rig seat launch <seat> --fresh` hints from OpenRig recovery errors into a 1-click button inside the Resurrect modal (no terminal switch needed), and surfaced sanitized CLI failure diagnostics (`receipt.detail`) directly in the modal.
  - Made Resurrect and Hygiene banners compact & collapsible by default, and hid the Hygiene banner completely when zero actionable items remain (`opgateOlderThan24h === 0` and `daemon.log <= 50 MB`).
  - Added dynamic OpenRig daemon port resolution (`~/.openrig/config.json` / `daemon.json`) instead of hardcoding `:7437`.

### Fixed (Bugfixes & Regressions)
- **P0 Browser Freeze (`Page Unresponsive`) on Large Fleets (`openrig/index.html`):** Bounded the fallback coordinate collision-avoidance `while` loop in `ensureDynamicAgent` (`collisionAttempts < 64`) that previously spun infinitely once a fleet exceeded ~24 nodes across multiple live rigs.
- **Resurrect Blackout Detection After Reboot (`openrig/lib/resilience/openrig-provider.mjs`):** Fixed `probe()` rejecting `rig crash-cart --json` verdicts with `state: "unverified"` and `evidence.pidState: "dead (...)"` (plus added `rig status --json` stale/stopped fallback) so stopped rigs immediately appear in Resurrect after machine reboot.
- **Resurrect Fleet & Kernel Recovery (`openrig/lib/resilience/openrig-provider.mjs`):** Fixed `unverified_stop_exclusion` blocking fleet recovery when the Vault holds an intentionally stopped rig (now uses explicit `rig start --rigs <recoverable...> --json` excluding stopped rigs and `kernel`), and mapped `kernel` recovery to `rig up kernel --existing`.
- **HITL Option-to-Button Mapping Regression (`openrig/assets/ui/inspector-view.js`):** Removed the blind `opt.badge === '2'` heuristic that mislabeled arbitrary option #2 prompts as `Always (dir)`, preserved explicit `1. / 2. / 3.` terminal option badges on all HITL buttons, and deduplicated repeated command lines in `.hitl-term-context`.
- **False Alerts from Closed Standalone JSONL Logs (`openrig/lib/universal-discovery.mjs`, `openrig/lib/fleet-intelligence/detectors/context-entropy.mjs`, `openrig/assets/ontology/snapshot.js`, `openrig/assets/ui/topology-view.js`, `openrig/index.html`):** Marked standalone JSONL transcripts with `hasLivePane: false` so archived sessions no longer trigger false `CTX 100%` alarms, `/compact` buttons, tab-title `🔥 [COMPACT]` alerts, `Error: Daemon not running` terminal captures, or overlapping OpenRig queue counters.
- **Topbar & Radar Consistency (`openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`):** Deduplicated the redundant topbar Auto-Consent button when the live Auto-Consent HUD pill is active, and unified the Wait Radar header (`РАДАР ОЖИДАНИЯ` / `WAIT RADAR`) across OpenRig and Universal modes.

---

## [3.14.2] - 2026-11-27

### Fixed & Improved
- **Coordinated Fleet Topology as Default `/demo` Showcase (`openrig/index.html`, `openrig/assets/domain/i18n.js`, `openrig/assets/styles/deck.css`):**
  - Switched the default `/demo` preset to `Fleet (OpenRig)` / `Флот (OpenRig)` with the left Radar collapsed on first visit so visitors immediately see the full multi-agent call-highway topology, bottleneck highlighting (`dev-check (QA)` HITL + `79%` CTX), dormant bench, quiet clusters, and cross-seat Git worktree overlap in one glance.
  - Made the top-bar mode switcher (`Fleet (OpenRig)` | `Plain tmux` / `Флот (OpenRig)` | `Обычный tmux`) visibly highlighted and self-explanatory, keeping `?preset=universal` / `?preset=tmux` directly accessible.
- **Explicit Universal TMUX Framing on Landing Hero (`landing/index.html`):**
  - Added a clear mode kicker above the landing hero simulator (`CASE 1: UNIVERSAL TMUX` / `КЕЙС 1: UNIVERSAL TMUX (БЕЗ ФРЕЙМВОРКОВ)`) paired with a direct link to the coordinated Fleet Graph in `/demo`.
  - Replaced the working `gemini-docs` card in the hero Wait Radar with `+ 2 running normally` and aligned the mobile `390×844` hero preview buttons 1-to-1 with `/demo` (vertical Cancel + dashed de-escalated `▸ Always (dir)`).

---

## [3.14.1] - 2026-11-27

### Fixed & Improved
- **Unified Terminal Disclosure & Distinct HITL Hierarchy (`openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`, `openrig/index.html`, `openrig/assets/domain/i18n.js`):**
  - Merged duplicate `80 lines TMUX` and `Raw TMUX & manual keys` triggers into one unified `Terminal (80 lines) & manual keys` disclosure hosting inline capture, manual keys, and full 80-line modal expand — freeing ~100px vertically so `⚡ Auto-Consent` stays above the fold on `1280×720` laptops.
  - Separated Option 2 (`▸ Always (dir)`) into a compact lower-weight inline row alongside its high-contrast scope note so safe 1-time Allow, Cancel, and persistent Always rules have unmistakable visual hierarchy.
  - Removed visual echo on `/demo` (double `P0` prefix in Triage card, duplicate `HITL waiting` sub-badge on `codex-tests`, truncated `claude-refactor` role), lifted dark-mode contrast on secondary metadata, separated `⏸ Hold Sends` / `⏸ Пауза ввода` into a cool slate control (zero amber collision with FinOps telemetry), and aligned mobile hold label (`Пауза` / `Hold`).
- **Auto-Consent Effective-vs-Draft Clarity & Compact Empty Logs (`openrig/assets/ui/auto-consent-view.js`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`):**
  - Added an explicit 1-line `Active now: OFF (0 automated sends) · Settings below are a staged draft` banner, styled draft switches with dashed muted tracks and explicit `(draft · inactive while OFF)` wording, collapsed empty ephemeral session grants & audit logs into one compact disclosure (`0 temporary sessions · 0 audit decisions`), and added an explicit `Cancel` button beside `Save Draft (Keep OFF)`.
- **Landing, Guide & Passport Trust Polish (`landing/index.html`, `landing/guide.html`, `landing/passport.html`):**
  - Linked `--tmux-socket` isolation directly under the hero CLI command, tightened mobile `390×844` hero preview spacing so all buttons fit cleanly above the fold, and replaced Russian copy calques (`по сиденьям` → `по агентам и сессиям`, `автономные рои` → `4–8 параллельных агентов в tmux`).
  - Removed duplicate sidebar links in `/guide`, documented honest regex secret-redaction boundaries with a direct link to the public test suite, made `379/379 PASS` in `/passport` a direct link to GitHub Actions CI, and renamed the right trust-boundary column to `Mode / Verification`.

---

## [3.14.0] - 2026-11-27

### Added
- **Strict TMUX Socket & Session Allowlist Isolation (`bin/cli.mjs`, `openrig/server.mjs`, `openrig/lib/universal-discovery.mjs`):**
  - Added `--tmux-socket <name>` (`RIGCOMMANDER_TMUX_SOCKET`) to restrict every `tmux` discovery, capture, and send invocation to a dedicated isolated server socket (`tmux -L <name>`), validated against safe socket identifiers.
  - Added `--tmux-session <prefix[,prefix]>` (`RIGCOMMANDER_TMUX_SESSIONS`) allowlist filtering: non-matching sessions (such as adjacent production SSH or `.env` panes) are excluded before `capture-pane` is ever invoked, and direct capture/send routes reject out-of-scope seats with `403` (`TMUX_SCOPE_DENIED`).
  - Documented `--tmux-socket` & `--tmux-session` isolation across `--help`, `/guide`, `/passport`, and `llms.txt`, and restored inline visibility for the 30-second Sigstore verification one-liner in `/guide`.

### Fixed & Improved
- **Exception-Only Dark Cockpit Triage & Borderless Tonal Inspector (`openrig/index.html`, `openrig/assets/ui/topology-view.js`, `openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`):**
  - Renamed the left panel to `TRIAGE` / `ТРИАЖ` in flat `tmux / Universal` mode and folded healthy working panes into a single quiet summary line (`+ N running normally`) to eliminate 4× screen duplication while keeping blockers front and center.
  - Renamed global `⏸ Pause` to explicit `⏸ Hold Sends` / `⏸ Пауза ввода`, echoed the exact command name inside the primary green Allow Once button (`✓ 1. Allow npm test once (y)`), flattened nested Inspector borders into a calm tonal surface, and compacted `80 lines TMUX` + `AI Risk: OFF` into a single borderless utility row.
- **Mobile `390×844` Hero CLI Wrap & Honest Auto-Consent Modal (`landing/index.html`, `landing/passport.html`, `openrig/assets/ui/auto-consent-view.js`, `openrig/assets/styles/deck.css`):**
  - Fixed mobile hero CLI truncation by wrapping `npx rig-commander@3.14.0 --read-only --no-session-logs` cleanly across lines above a full-width Copy button on `<= 640px` viewports, and aligned mobile hero preview buttons 1-to-1 with `/demo`.
  - Replaced bright cyan switches and bordered status pills in master-OFF Auto-Consent with calm monochrome switch states, renamed the `Safe Read-Only` profile legend honestly to `Read-Only & Local Tests`, and collapsed identical inherited OFF agent rows into a `<details>` disclosure so `Active Ephemeral Session Grants` is never clipped.
  - Flattened static condition badges in `/passport` (`BY DEFAULT`, `WITH --read-only`, `SIGSTORE`) into crisp unbordered labels.

---

## [3.13.2] - 2026-11-27

### Fixed & Improved
- **Landing Hero Parity & `1280×720` Above-the-Fold Fit (`landing/index.html`, `landing/guide.html`):**
  - Unified the primary copyable CLI command across `/` and `/guide` to `npx rig-commander@3.13.2 --read-only --no-session-logs`, replaced the dim clipboard emoji with an explicit bordered `Copy` / `Копировать` button, and wrapped `--read-only` in `white-space: nowrap` so the flag never splits across lines.
  - Replaced the tall hero diamond mockup with a compact 2×2 `TMUX Panes` preview (`claude-api`, `codex-tests`, `gemini-docs`, `claude-refactor`) matching `/demo` 1-to-1 and labeled `PREVIEW` / `ПРИМЕР`, keeping the P0 node and all 3 HITL buttons cleanly above the fold on `1280×720`.
  - Folded the 14-line Sigstore `mktemp` verification snippet on `/guide` into a clean collapsible `<details>` disclosure and unified the static-site header CTA (`Live Demo →`).
- **Dark Cockpit Header Isolation, Triage Calm & Compact Inspector (`openrig/index.html`, `openrig/assets/ui/topology-view.js`, `openrig/assets/ui/inspector-view.js`, `openrig/assets/ui/auto-consent-view.js`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`):**
  - Hid inactive (`OFF`) Auto-Consent from the desktop/laptop/mobile top bar (surfaces when active/paused), isolated `⏸ Pause` with dedicated visual spacing, and collapsed the unconfigured Inspector Auto-Consent block into a 1-line row (`Auto-Consent · Off · Configure`), reclaiming ~70px so the entire Inspector fits cleanly on `1280×720`.
  - Collapsed the 4-badge Wait Radar P0/P1 alert stack into a 2-line aviation-grade triage card, renamed the center tab button to `PANES` / `ПАНЕЛИ` when rendering flat `tmux` panes, allowed 2-line role wrap on cards (zero truncation), and reduced decorative emoji noise.
- **Auto-Consent Modal Semantic Switch Clarity (`openrig/assets/ui/auto-consent-view.js`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`):**
  - Renamed the modal status badge to `AUTO-CONSENT OFF` / `АВТО-СОГЛАСИЕ ВЫКЛ`, replaced blanket opacity dimming with distinct semantic ON-armed (muted cyan + `ON (armed)` pill) vs OFF (graphite + `OFF` pill) states, elevated `Save Policy` to a primary button, and documented the wrapper-script boundary caveat inside Hard Vetoes.

---

## [3.13.1] - 2026-11-27

### Fixed & Improved
- **Inspector HITL De-Duplication & Safety (`openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`, `openrig/index.html`):**
  - Removed `🛑 Ctrl+C` from the Inspector header next to safe `📋 Attach` to eliminate accidental-SIGINT risk and duplicate controls; collapsed the redundant raw `🖥️ TMUX` block by default when an inline P0 HITL prompt card is active (`<details class="insp-raw-tmux-disclosure">`), freeing ~260px on `1280×720` laptops.
  - Replaced competing cyan+red double borders on selected urgent cards with a calm elevated dark-crimson surface, dropped redundant `"working"` text on 1-line routine radar rows so `gemini-docs` never truncates on `1280×720`, and shortened `AI Risk: OFF` for clean chevron spacing.
- **Mobile Header Clarity & Auto-Consent Modal (`openrig/assets/ui/auto-consent-view.js`, `openrig/assets/styles/deck.css`):**
  - Hid inactive (`OFF`) Auto-Consent from the `390×844` mobile top bar (remains accessible in Tools and surfaces in the bar when active), giving `⏸ Pause` a full readable label and touch target.
  - Replaced the card-like 3-column legend and defensive `(NOT BUTTONS)` caption in Auto-Consent with a flat inline text legend + dedicated veto strip, truly desaturated sub-switch thumbs when global Auto-Consent is OFF, and added an explicit `"Applies when enabled"` note.
- **Landing Hero, Guide & Passport Polish (`landing/index.html`, `landing/guide.html`, `landing/passport.html`):**
  - Hid the duplicate navbar `Live Demo →` button while the primary Hero CTA is visible above the fold, synced the desktop hero simulator button order with `/demo` (`Allow once → Cancel → Always`), and tightened hero height for `1280×720`.
  - Updated `/guide` primary copyable zero-write inspection command to `npx rig-commander@3.13.1 --read-only --no-session-logs` and calmed inline code badges; added an above-the-fold maintainer/source/security bar and per-process session token detail to `/passport`.

---

## [3.13.0] - 2026-11-27

### Added
- **Live Server-Side Secret Redaction on `/api/capture` & `/api/capture/stream` SSE (`openrig/server.mjs`):**
  - Enabled automatic redaction of API keys, Bearer/JWT tokens, PEM private keys, `.env` secret assignments, and SSH host IPs before live terminal output reaches the browser over SSE (`redactLiveCaptureScreen`), while keeping workspace paths readable for the local operator. Opt out via `--raw-capture` / `RIGCOMMANDER_RAW_CAPTURE=1`.
- **Strict `--no-session-logs` Opt-Out Flag (`bin/cli.mjs`, `openrig/server.mjs`, `openrig/lib/universal-discovery.mjs`):**
  - Added `--no-session-logs` (and `RIGCOMMANDER_NO_SESSION_LOGS=1`) so operators can completely skip reading `~/.claude/` and `~/.codex/` transcripts and restrict discovery strictly to live local `tmux` panes.
- **Global Fleet Safety Pause (`⏸ Pause` / `Shift+Space`) & Header `🛑 Ctrl+C` (`openrig/index.html`, `openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`):**
  - Added a visible `⏸ Pause` toggle in the top bar (desktop, laptop & mobile) that pauses Auto-Consent and locks terminal sends until resumed, plus a compact `🛑 Ctrl+C` button in the Inspector header above the fold.

### Changed
- **Adaptive Standalone TMUX Panes Grid & Wide Decision Inspector (`openrig/assets/ui/topology-view.js`, `openrig/assets/styles/deck.css`, `openrig/index.html`):**
  - When a fleet has 0 call-highway edges (`tmux / Universal` mode), the center canvas automatically switches from an empty 2D graph void to a structured 2-column `TMUX PANES` grid, hiding unused graph/layout toggles and expanding the Decision Inspector (`+90–100px`) so Git Worktree and live TMUX preview stay above the fold.
  - Collapsed routine healthy working agents in Wait Radar into quiet 1-line rows (`Management-by-Exception`), deduplicated the P0 HITL Inspector header, vertically separated `Always (dir)` below `Cancel (esc)` with a dashed divider, labeled optional `🧠 AI Risk · OFF (opt-in)` honestly, and removed synthetic queue-envelope counts on standalone `tmux` demo panes.
- **Auto-Consent Modal & Public Docs Clarity (`openrig/assets/ui/auto-consent-view.js`, `landing/index.html`, `landing/guide.html`, `landing/passport.html`):**
  - Dimmed dependent Auto-Consent controls & desaturated active sub-toggles when the global master switch is OFF, labeled the 3-column profile strip explicitly as a flat read-only reference, and expanded the agents policy viewport so all 4 agents fit without clipping.
  - Removed landing hero neon glow, eyebrow pill, and nested CTA badge so the interactive preview lifts into `1280×720` / `1440×900` viewports; replaced jargon in `/passport` intro, added a dedicated C4 row for Live TMUX SSE redaction & `--no-session-logs`, and documented maintainer/security contact channels.

---

## [3.12.2] - 2026-11-27

### Fixed & Improved
- **Live 3-Line Terminal Context Directly Inside P0 HITL Card (`openrig/assets/domain/prompt-parser.js`, `openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`):**
  - Extracted up to 3 redacted terminal context lines directly before the active prompt menu (`extractPromptContextLines`) and rendered them inline above the primary Allow Once button so operators on `1280×720` laptop and `390×844` mobile see live terminal context before approving without scrolling.
  - Collapsed redundant nested yellow frame inside `.diag-inline-hitl` and hid the duplicate `#panelRight > .panel-header` on mobile (`<= 768px`) to reclaim vertical space above the fold.
- **No False Button Affordance in Wait Radar & Clean Card Wrapping (`openrig/index.html`, `landing/index.html`, `landing/passport.html`):**
  - Removed the non-interactive `→ Selected right` pseudo-button in Wait Radar in favor of crisp `.wait-card.is-selected-card` border highlighting so active cards never mimic mutating `/compact` buttons.
  - Enforced `overflow-wrap: anywhere` / `white-space: normal` on `.sec-guarantee-desc code` and `.guarantees-table code` and linked the `SIGSTORE PROVENANCE` card directly to the copyable `/guide#quickstart` 1-liner, eliminating card border overflow on desktop.

---

## [3.12.1] - 2026-11-27

### Fixed & Improved
- **Reproducible Pre-Run Supply-Chain Verification & Honest `npx` Boundary (`landing/guide.html`, `landing/passport.html`, `landing/index.html`, `landing/llms*.txt`):**
  - Replaced ambiguous `npm audit signatures` snippet with a self-contained clean-temp-directory command (`npm install --ignore-scripts rig-commander@3.12.1 && npm audit signatures`) plus expected attestation output, distinct copy button labels, and collapsed interactive mode disclosure on `/guide`.
  - Moved the C4 Trust Boundaries & Security Guarantees table above the KPI cards on `/passport`, explicitly separated `npx` package fetch from running-process zero-network guarantees, and synced the test-suite badge (`44` suites).
  - Removed competing navbar glow on `landing/index.html` and aligned mobile hero preview button order (`Cancel (esc)` left, `Always (dir)` right) with `/demo`.
- **Clearer Fleet Status & HITL Ergonomics on Desktop, Laptop & Mobile (`openrig/index.html`, `openrig/assets/ui/inspector-view.js`, `openrig/assets/domain/i18n.js`, `openrig/assets/styles/deck.css`):**
  - Replaced raw `1 P0 · 1 P1` header counts with human-readable status (`1 awaiting input · 1 CTX` / `1 ждёт ответа · 1 CTX`), surfaced a compact `Auto: OFF` / `Авто: ВЫКЛ` pill on mobile (`390×844`), labeled local seat health explicitly (`Seat: nominal` / `Узел: штатно`), shortened single-run primary CTA to stay single-line on `1280×720`, and styled `Always (dir)` as a lower-emphasis ghost button with explicit CLI folder-rule scope & revocation note.

---

## [3.12.0] - 2026-11-27

### Added
- **Control-Plane Watchdog & 2-Step Queue Hygiene (`openrig/assets/domain/control-plane-model.js`, `openrig/lib/control-plane-probe.mjs`, `openrig/lib/fleet-intelligence/detectors/control-plane-hygiene.mjs`, `openrig/lib/resilience/hygiene-gate.mjs`, `openrig/assets/ui/resilience-view.js`):**
  - Monitors OpenRig daemon probe latencies (avg/p95/consecutive slow probes), bounded `<= 32KB` `mtimeMs`-cached `daemon.log` tail error patterns, `openrig.sqlite` size, `qitem-opgate-*` age buckets (`24h`/`72h`/`168h`), detached target seats, and `stale_runtime_hook` (`DAEMON_DEGRADED`, `QUEUE_ZOMBIE_STORM`, `BROKEN_ESCALATION_ROUTE`).
  - Added 2-step `/api/resilience/hygiene/{plan,execute}` Crash-Cart preview/confirm workflow (`5`-min single-use SHA-256 `planHash`, `X-Idempotency-Key` deduplication, `crossRigWarning`, official `rig queue update --state done --closure-reason canceled` previews, safe copy-and-truncate `daemon.log` rotation, `--read-only` enforcement, and honest `cleaned`/`partial`/`failed`/`unknown` receipts).
- **Additive Multi-Vendor Swarm Discovery & Provider Drift Guard (`openrig/assets/domain/swarm-model.js`, `openrig/lib/swarm-discovery.mjs`, `openrig/lib/provider-contracts.json`, `openrig/lib/provider-drift-guard.mjs`, `scripts/verify-providers.mjs`):**
  - Read-only additive discovery of native Antigravity `/swarm`, Claude Teams, and Codex subagents alongside OpenRig & `tmux` (`🐝 SWARM · @swarm-*` clusters, `@mention` Call Highways edges, Swarm Gantt items, redacted `boardTail` in Inspector, strict `capabilities.canSendKeys: false` write/tmux disablement, and hard `VETO_NON_TMUX_SEAT` in `AutoConsentEngine`).
  - Two-contour Provider Drift Guard verifying CLI version ranges & JSON/JSONL contracts (`npm run verify:providers -- --json`), surfacing `SCHEMA DRIFT` / `UNVERIFIED VER` pills and showing `unknown (schema_drift)` instead of `0` on incompatible outputs.

### Fixed
- **HITL Inspector Deduplication & Credibility Alignment (`openrig/assets/ui/inspector-view.js`, `openrig/assets/domain/{prompt-parser,i18n}.js`, `openrig/index.html`, `landing/{index,guide,passport}.html`, `landing/llms*.txt`):**
  - Deduplicated bottom `#inspectorPromptOptionsBar` whenever top P0 `#inspDiagInlineHitl` is active across full render, `fetchTerminalCapture`, and `applyIncomingTmuxScreen`.
  - Replaced truncated `Always in repo...` with untruncated `Always (dir)` / `Всегда (папка)`, updated `codex-tests` capture to authentic Codex `$ npm test`, fixed multi-line `$ <cmd>` prompt extraction in `prompt-parser.js`, and aligned landing `0% CPU (no tabs)` / `tmux (or OpenRig)` phrasing.
- **Test Verification:** Expanded automated test coverage to **`372 / 372 PASS` across `44` test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS` and `verify:providers` `ok: true`.

---

## [3.11.0] - 2026-11-27

### Added
- **Default `tmux / Universal` `/demo` Mode & Native Mobile P0 Preview (`openrig/index.html`, `landing/index.html`):**
  - Switched `/demo` default preset to **`tmux / Universal`** (4 standalone `tmux` sessions led by `codex-tests` P0 `npm test` in `~/projects/payments-api`, zero OpenRig jargon, `0` `/api/*` calls), while keeping `OpenRig Pod` 1 click away (`?preset=openrig` / switcher).
  - Replaced desktop chrome frames on narrow mobile (`<= 640px`) on the landing hero with a crisp native mobile P0 HITL preview card and unified the landing hero preview bar with the real `/demo` cockpit (left-aligned monospace terminal log, synchronized mini-bar, zero fake macOS traffic dots or phantom toolbar buttons).
- **Explicit Pre-Run Verification & TOCTOU / Redaction Disclosure (`landing/guide.html`, `landing/passport.html`, `landing/index.html`, `landing/llms*.txt`):**
  - Updated `/guide` quickstart callout to **`✓ READ-ONLY INSPECTION (ZERO TERMINAL WRITES)`** / **`✓ ОСМОТР БЕЗ ЗАПИСИ В ТЕРМИНАЛ`** with an explicit 3-bullet Reads/Writes/30s `npm audit signatures` + `dist.attestations` verification block.
  - Added accurate distinction between strictly allowlisted quick-action keys and explicit collapsed manual operator commands (hard-blocked under `--read-only`), plus factual SHA-256 TOCTOU prompt-drift abort & secret-redaction disclosures.

### Fixed & Improved
- **HITL Fat-Finger Safety & Anti-Misclick Guard (`openrig/assets/ui/inspector-view.js`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`, `tests/inspector-view.test.mjs`):**
  - Rendered **`1. Yes, allow once (y)`** as the sole full-width emerald primary button above a `16px` safety gap, separating **`Cancel (esc)`** and **`Always in folder...`** below with a **4s 2-step inline confirmation guard** before Option `2` can dispatch.
  - Added an explicit destination + scope mono header line above the command box, upgraded 80-line TMUX & AI Risk disclosures to pill affordances with `›` chevrons, removed the duplicate header `Screen` trigger, hid desktop `Copy attach` on mobile, and tucked manual command input inside a collapsed `<details>` disclosure.
- **54px Single-Row Chrome, Strict `Red = P0 Only` Discipline & De-Noised Modal (`openrig/index.html`, `openrig/assets/ui/{auto-consent-view,topology-view}.js`, `tests/{auto-consent-view,topology-view}.test.mjs`):**
  - Collapsed desktop/laptop `/demo` top chrome into one **`54px`** row (`<= 24` interactive targets above fold, `0` tiny targets; `50px` mobile bar), consolidated multi-signal agents into one Wait Radar card per agent, restricted crimson styling strictly to P0 HITL blockers (P1 context heat & non-P0 worktree overlap chips amber), raised `#acCtxThresholdInput` (`76×32px`) and OpenRig swimlane toggle (`32×32px`), removed redundant switch pills & `Session +60m` clutter when global Auto-Consent is OFF, and aligned the unified Guardrails modal header + sticky footer.
- **Test Verification:** Expanded automated test coverage to **`355 / 355 PASS` across `41` test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.10.0] - 2026-11-27

### Added
- **Universal `tmux` Demo Preset (`openrig/index.html`, `openrig/assets/domain/i18n.js`):**
  - Added an explicit **`tmux / Universal` | `OpenRig Pod`** preset toggle inside the offline `/demo` header. Switching to `tmux / Universal` renders 4 standalone `tmux` sessions (`claude-api`, `codex-tests` HITL `npm test`, `gemini-docs`, `claude-refactor` CTX `78%`) with zero OpenRig jargon and `0` live `/api/*` requests.
- **Triage-First Mobile `/demo` (`390×844`, `openrig/assets/styles/deck.css`, `openrig/index.html`):**
  - Mobile `/demo` now opens directly onto the active P0 HITL triage card (`dev-check (QA)`) beneath a single `50px` top bar (`Brand + P0/P1 badge + Tools + EN|RU`) with thumb-friendly `44px` Option 1/2/3 HITL buttons above the fold, `0px` horizontal overflow, and a 3-tab bottom bar (`Triage`, `Map`, `Inspector`).
- **Trust & Supply-Chain Transparency (`landing/index.html`, `landing/passport.html`, `landing/guide.html`, `landing/llms*.txt`):**
  - Unified pinned `npx rig-commander@{{APP_VERSION}} --read-only` as the primary first-run command across `/`, `/guide`, `/passport`, and `llms*.txt`, added an explicit **Local HTTP→TMUX CSRF & DNS-Rebinding Protection** row and **Verified Supply Chain & 30-Second Audit** (npm Sigstore provenance via GitHub Actions OIDC, `0` runtime dependencies, pinned source tags) to `/` and `/passport`.

### Fixed & Improved
- **Collapsed Desktop/Laptop `/demo` Chrome (`216px → 85px`) & Inline HITL Above Fold (`openrig/index.html`, `openrig/assets/styles/deck.css`, `openrig/assets/ui/inspector-view.js`, `tests/inspector-view.test.mjs`):**
  - Replaced the bulky 3-card FinOps header strip with a compact inline FinOps & Peak CTX popover pill (`⚡ $6.63 · CTX 79% ▾`), harmonized P0/P1 counts across top bar, Wait Radar, and mobile tabs, replaced scattered `16×16px` `?` badges with a single `28×28` `?` shortcuts popover, and cut above-the-fold controls with `0` tiny targets.
  - All 3 inline HITL Option 1/2/3 buttons finish cleanly above the `1280×720` fold (`582px <= 720px`) with the redundant red `🚨 Resolve HITL prompt` CTA replaced by a muted `📺 Open 80-line TMUX screen` link.
- **Dark Cockpit Topology Calm & Auto-Consent Modal Isolation (`openrig/assets/ui/{topology-view,auto-consent-view}.js`, `tests/{topology-view,auto-consent-view}.test.mjs`):**
  - Placed node context thermal sparklines into a dedicated in-flow row cleanly below `↓57 ↑46` metrics (`0` overlap), recolored routine `Active` / `В работе` edges to calm cyan while reserving crimson strictly for P0 HITL edges.
  - Polished the Auto-Consent modal: fixed RU heading (`Политики агентов`), added a 3-column **Allowed vs Hard-Vetoed Commands** summary strip (EN & RU), separated the `💾 Save Policy` footer from `⏸ PAUSE` (hidden when OFF, emergency style when ARMED), added a `max-height: 240px` scrollable agents list, switched Dry-Run mode styling to calm cyan, and enforced `inert` + `aria-hidden="true"` on background panels while the modal is open.
- **Unified `56px` Sticky Site Header & `1280×720` Hero (`landing/{index,guide,passport}.html`, `tests/ai-discovery.test.mjs`):**
  - Replaced the floating pill navbar on `/` with a unified `56px` sticky header matching `/guide` and `/passport` (`0` `fixedOverlayOverlaps`, `0px` horizontal overflow across `1440×900`, `1280×720`, `390×844` in EN & RU), tightened hero spacing so interactive simulator cards render above the `1280×720` fold, raised `.lang-btn` touch targets to `>= 36×36px`, and replaced `Cmd ⧉` on `/guide` with explicit `Copy` / `Копировать` labels.
- **Test Verification:** Expanded automated test coverage to **`353 / 353 PASS` across `41` test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.9.0] - 2026-11-26

### Added
- **Strict `--read-only` Zero-Write Inspection Mode (`bin/cli.mjs`, `openrig/server.mjs`, `openrig/lib/remote-access.mjs`, `openrig/lib/shift-history.mjs`, `tests/read-only-mode.test.mjs`):**
  - Added `--read-only` CLI flag (`RIGCOMMANDER_READ_ONLY=1`) enforcing a centralized `403 READ_ONLY_MODE` write-block gate across all mutating `/api/*` endpoints and `/pair` (including `GET /pair?code=`), preventing disk writes on `--public-url` startup, disabling Auto-Consent dispatches, Telegram wake egress, playbook mutations, and shift-history disk queues while keeping all live read-only observation & SSE endpoints 100% functional.
  - Surfaced a dedicated `🔒 READ-ONLY` badge in the top HUD when `telemetry.readOnlyMode` is active and documented `--read-only` across the CLI, `/guide`, `/passport`, `llms*.txt`, and the Tier-1 Agent Skill (`skills/rig-commander-mission-control/`).
- **Security Guarantees Strip, Universal Comparison Table & Inline HITL Preview (`landing/index.html`, `landing/passport.html`, `openrig/assets/ui/inspector-view.js`):**
  - Added an at-a-glance bilingual Security & Privacy Guarantees table on both the landing page and `/passport`, plus a 3-column **Raw tmux vs Cloud Tracing (LangSmith/Langfuse) vs RigCommander** comparison table.
  - Added inline parsed command previews and allowlisted Option 1/2/3 HITL actions directly inside the Seat Inspector diagnosis card above the fold for `NEEDS INPUT` nodes.

### Fixed & Improved
- **Mobile Landing (`390×844`), Laptop Header (`1280×720`), Zero-External-Font Load & Guide/Passport Parity (`landing/{index,guide,passport}.html`, `openrig/index.html`, `tests/ai-discovery.test.mjs`):**
  - Removed all external `fonts.googleapis.com` / `fonts.gstatic.com` stylesheet links across landing, guide, passport, and deck (eliminating CORS errors and slow font stalls with local zero-network UI + mono font stacks).
  - Eliminated `230px` mobile horizontal overflow on `/` (`0px` overflow at `390×844` across header, hero, and wrapped footer), hid the Phone QR CTA on mobile viewports, fixed single-row `1280×720` headers with `>= 32px` nav targets, synced `v{{APP_VERSION}}` badges across the hero & preview, simplified hero copy in plain EN/RU, standardized `EN | RU` toggle order across all surfaces, moved `/guide` Quickstart above the fold ahead of section #10 Recovery, and completed RU localization & contrast upgrades on `/passport`.
- **Detailed-Card Vertical Overlap, `1280×720` Ergonomics & Dark Cockpit Calm (`openrig/assets/domain/topology-layout.js`, `openrig/assets/ui/{topology-view,auto-consent-view}.js`, `openrig/assets/styles/deck.css`, `openrig/index.html`):**
  - Fixed vertical card overlap in `DETAILED` (`!compact`) mode across multi-rig clusters (accurate detailed card heights + `enforceHardClearance` post-pass) and eliminated `1280×720` node-border & spline-over-metric collisions.
  - Collapsed the `/demo` Mini-Quest dock by default (still accessible via `🎯 10s Mission`), raised critical operational Fitts targets, fixed `1280×720` P2 triage card right-edge clipping and duplicate P1 ETA text, muted routine node neon glow and replaced decorative heart badges with calm status dots, kept `#btnAutoConsentTop` directly accessible, and moved `#autoConsentInspectorRoot` below the primary node header/diagnosis card.
- **Test Verification:** Expanded automated test coverage to **`349 / 349 PASS` across `41` test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.8.1] - 2026-11-26

### Added
- **Public Tier-1 Agent Skill (`skills/rig-commander-mission-control/SKILL.md`, `references/{operator-runbook,safety-boundaries}.md`, `scripts/audit-exposure.mjs`, `tests/agent-skill.test.mjs`, `README.md`):**
  - Published `agentskills.io` / `npx skills add Vedariy/rig-commander` standard skill package (excluded from npm CLI tarball) with verified CLI flags, L0–L3 triage loop, 2-step Crash-Cart recovery, fail-closed Auto-Consent guidance, and permanent Tier-1 exposure audit coverage in `scripts/audit-exposure.mjs`.

### Fixed & Improved
- **Auto-Consent Ergonomics, Safe Test-Log Redirects & Scoped Worktree Conflicts (`openrig/assets/domain/auto-consent-model.js`, `openrig/assets/ui/auto-consent-view.js`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`, `openrig/index.html`, `openrig/server.mjs`):**
  - Replaced native modal checkboxes with accessible tactile pill toggle switches (`role="switch"`) featuring immediate apply, a 2.5s per-control cooldown updated in-place (preserving sibling focus/inputs and `0%` idle CPU), and an unblocked instant `⏸ PAUSE` kill-switch bypass.
  - Added a direct top-bar `#btnAutoConsentTop` button with live localized status badge, localized Guardrails modal status badge, clickable Seat Inspector `Off → Enable` chip, inline master-OFF & Dry-Run CTAs, and uniform 2-row project policy cards.
  - Allowed safe single trailing `.log`/`.txt`/`.out` redirection (with optional `2>&1`) on recognized read-only/test/lint/build commands strictly inside `trusted_dev` while keeping `safe_readonly` zero-metacharacter and blocking traversal/dotfile/system/secret paths.
  - Fixed `hasWorktreeConflictForSeat` to scope against real `gitRadar.workspaces[].seatIds` & `unmergedWorkspaces`, ignore non-unmerged `AGENTS.md`/`CLAUDE.md` overlays, and permit single read-only/test commands on non-unmerged code overlaps while still escalating hard merge conflicts and mutating edits/commits.
- **Test Verification:** Expanded automated test coverage to **`333 / 333 PASS` across `40` test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.8.0] - 2026-11-26

### Added
- **Iteration 10 — Scoped Opt-In Auto-Consent Policy Engine (Pure Domain, `openrig/assets/domain/auto-consent-model.js`, `openrig/lib/ai-evaluator/expert-rules.mjs`, `openrig/assets/domain/i18n.js`):**
  - Added a pure, zero-DOM Auto-Consent policy domain sharing destructive command vetoes and the read-only classifier with `expert-rules.mjs`, plus 61 matching EN/RU localization keys.
  - Enforced fail-closed `OFF / dry_run` defaults, 4-level scope inheritance (`masterPaused > SessionGrant > Agent > Project > Global`) with `manual_only` deny-wins precedence, the Option-1-Only gate, the Permission-vs-Question gate, context-overheat auto-pause, and conservative `trusted_dev` escalation for package installs and external network access by default.
- **Runtime Engine, TOCTOU Grace Window & Kill-Switch (`openrig/lib/auto-consent-engine.mjs`, `openrig/lib/routes/auto-consent.mjs`, `openrig/lib/telegram-bridge.mjs`, `openrig/server.mjs`):**
  - Added the runtime Auto-Consent engine with a configurable 3s countdown grace window, live TMUX re-capture and `sha256` `promptHash` drift verification, live `tmux:%pane:pid` epoch binding, atomic synchronous quota/rate reservation, `0600` local policy persistence (with strictly RAM-only session grants), and `0%` idle CPU.
  - Added SSE push events (`auto_consent_state`, `auto_consent_pending`, `auto_consent_resolved`), authenticated `/api/auto-consent/*` endpoints sharing single-flight send locking with manual `/api/send`, and the authorized Telegram `/pause_auto` kill-switch.
- **Modular Deck UI, Offline `/demo?track=auto-consent` & Tier-1 Operator Guide (`openrig/assets/ui/auto-consent-view.js`, `openrig/assets/styles/deck.css`, `openrig/index.html`, `landing/guide.html`):**
  - Added the active HUD Auto-Consent status pill with 1-click `⏸ PAUSE`, a 3s cancelable countdown toast, the Guardrails `⚡ Auto-Consent` settings & redacted audit tab, Seat Inspector policy picker, and HITL `⚡ Allow + Trust Session 60m` action.
  - Added an interactive offline `/demo?track=auto-consent` tour firing `0` live `/api/*` requests and a bilingual EN/RU Tier-1 Auto-Consent operator guide section in `landing/guide.html`.
- **Test Verification:** Expanded automated test coverage to **`322 / 322 PASS` across 39 test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.7.0] - 2026-11-26

### Added
- **Offline `/demo` First-Impression Polish & Bilingual Sandbox Parity (`openrig/index.html`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/i18n.js`, `openrig/assets/ui/topology-view.js`):**
  - Replaced alarmist offline indicators with a calm sandbox badge and direct Back-to-site link (`#demoBackLink`), non-overlapping Mini-Quest placement, collapsed swimlanes by default, default `dev-check` QA selection in Dynamic layout with hidden sleepers, and a compact triage tools drawer (including separated mobile triage controls).
  - Upgraded offline fixtures with realistic multi-harness agent pairings, full EN/RU localization across live language round-trips (including sandbox send fallbacks and clipboard-only `Cmd` toasts), and strict client-side enforcement firing `0` live API or remote discovery calls.
- **Landing AI-Bot / GEO Discovery & Structured Metadata (`landing/llms.txt`, `landing/llms-full.txt`, `landing/robots.txt`, `landing/sitemap.xml`, `landing/{index,guide,passport}.html`, `vercel.json`, `scripts/sync-public.mjs`, `scripts/audit-exposure.mjs`):**
  - Published bilingual `llms.txt` and `llms-full.txt` operator references, an Open-All `robots.txt` excluding the duplicate `/deck` alias, and a canonical 6-URL `sitemap.xml`.
  - Added `Schema.org` JSON-LD (`SoftwareApplication`/`SoftwareSourceCode`, `HowTo`, `FAQPage`, `TechArticle`, `WebSite`), canonical links, `<noscript>` quickstart fallback, and `vercel.json` discovery headers (`Link` alternate to `/llms.txt`, UTF-8 text/XML `Content-Type`, and `X-Robots-Tag: noindex, follow` scoped strictly to `/deck`).
  - Added deterministic `{{APP_VERSION}}` version synchronization in `scripts/sync-public.mjs` and expanded Tier-1 `npm run audit:exposure` checks across `llms.txt` and `llms-full.txt`.
- **CALM: ON Quiet-Cluster Auto-Minimization Dock & Multi-Rig HUD Top Clearance (`openrig/assets/domain/topology-layout.js`, `openrig/assets/ui/topology-view.js`, `openrig/assets/styles/deck.css`, `openrig/index.html`):**
  - Added `classifyQuietRigClusters()` and the docked `#quietClustersPill` bar so quiet and parked-only rig clusters auto-minimize in `CALM: ON` multi-rig view with clickable per-rig expand chips and preserved parked work-count badges, while always keeping active, urgent, hot-context, shell-exited, and selected rigs visible and never blanking the canvas.
  - Added multi-rig top-HUD clearance (`padTop = 36`) so top-row rig cluster headers never collide with floating HUD controls.

### Fixed
- **Guardrails Modal Input Width & Telegram Status Pill (`openrig/assets/styles/deck.css`, `openrig/assets/ui/guardrails-view.js`):**
  - Fixed `.ctrl-input` width collapse inside Guardrails configuration rows and kept the Telegram bridge status pill cleanly on a single line.
- **Live TMUX Verification of Daemon `needs-input` & Narrow Codex Ready Footer (`openrig/server.mjs`, `openrig/assets/domain/prompt-parser.js`):**
  - Live-verified daemon-reported `needs-input` states against actual `tmux` pane capture so stale `permission_request_unverified` projections clear automatically when the agent is idle at prompt, and detected narrow-pane wrapped Codex `Ready` footers.
- **Live-Verified Idle Fallback on Stale OpenRig Send Refusals (`openrig/server.mjs`, `openrig/assets/domain/prompt-parser.js`):**
  - Added `hasDirtyTerminalInputBox()` unsent-draft protection and a live-screen-verified idle fallback when OpenRig refuses `rig send` due to a stale interactive-prompt projection, while strictly returning `409` whenever unsent draft text, a real HITL prompt, or a bare OS shell is detected.
- **Test Verification:** Expanded automated test coverage to **`275 / 275 PASS` across 36 test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.6.0] - 2026-11-26

### Added
- **Lean MIT Fleet Resilience & 3-Port Extension Boundary (`openrig/assets/domain/resilience-model.js`, `openrig/lib/resilience/*`, `openrig/lib/routes/resilience.mjs`):**
  - Added pure advisory outage classification (`healthy`, `seat_exited`, `rig_down`, `daemon_down`), OpenRig SQLite UTC snapshot table parsing (`parseSnapshotTable`), sleep/wake wall-clock jump detection, per-host manifest envelope merging (Lamport clock + SHA-256 deterministic tie-breaker), and 2-step plan/receipt models.
  - Added thin, extensible `ProcessRecoveryProvider` & `StateVaultAdapter` interfaces alongside `OpenRigResilienceProvider` and atomic `0600` `LocalFsVaultAdapter` (`hosts/<hostId>/` partitions, optional `--state-dir` / `RIGCOMMANDER_STATE_DIR`).
  - Added centralized `RecoveryPolicyGate` enforcing strict 2-step human confirmation via single-use SHA-256 `planHash` (5-minute TTL, TOCTOU pre-execute revalidation, per-target `409` single-flight mutex, intentional-stop protection, honest `restored | partial | failed | unknown` receipts, and zero silent auto-resurrection).
  - Wired `/api/resilience/{status,plan,resurrect,snapshot}` routes and non-destructive sleep/wake SSE + Telegram advisories in `openrig/server.mjs` while keeping `0%` idle CPU and `"dependencies": {}`.
- **Capability-Driven Crash-Cart & WakeUp Modular UI + Offline Tour (`openrig/assets/ui/resilience-view.js`, `openrig/assets/styles/deck.css`, `openrig/index.html`, `landing/guide.html`):**
  - Added capability-gated Crash-Cart banner (hidden when healthy, collapsible on `rig_down`, always expanded on `daemon_down`), truthful Local Vault / snapshot freshness badges, 2-step Plan Preview modal with exact command preview & clipboard fallback, and offline `/demo?track=resilience` simulation firing zero live API calls.
  - Added Tier-1 EN/RU operator recovery section to `landing/guide.html`.

### Fixed
- **Handoff Lineage Chip Routing (`openrig/assets/ui/inspector-view.js`):**
  - Routed `handedOffFrom` / `handedOffTo` chips by reference type so seat addresses (`dev-check@rig-commander`) render cleanly as clickable `↘ dev-check` seat selectors instead of sliced suffixes (`↘ ommander`), while `qitem-*` IDs open queue lineage details.
- **Test Verification:** Expanded automated test coverage to **`262 / 262 PASS` across 34 test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.5.1] - 2026-11-26

### Fixed
- **Cubic Bezier Arrowhead Alignment & Fixed-Scale Notched Markers (`openrig/assets/domain/topology-layout.js`, `openrig/assets/ui/topology-view.js`, `openrig/index.html`):**
  - Added a collinear straight landing runway (`p2Lead → p2`, 11–16 px) to orthogonal S-curves and obstacle/parallel Bezier paths so incoming live streams align 100% with the arrowhead axis instead of entering at a sideways angle.
  - Trimmed wide translucent `.edge-trunk` paths (`trunkPathD`) back into the arrow notch and capped live `trunkWidth <= 9 px` so thick trunks never protrude past arrowheads.
  - Switched all SVG `<marker id="arr-*">` definitions to `markerUnits="userSpaceOnUse"` (`18×18` notched silhouette) so arrowheads stay crisp and proportional across all traffic volumes (`223 / 223 PASS`, `EXPOSURE_AUDIT_PASS`).

---

## [3.5.0] - 2026-11-26

### Added
- **Zero-Build UI & BFF Modularization — Phase 2 (`openrig/assets/ui/topology-view.js`, `openrig/assets/ui/inspector-view.js`, `openrig/lib/routes/{telemetry,guardrails,playbooks,git-shift}.mjs`):**
  - Completed full extraction of Topology / Swimlanes / Route X-Ray and Seat Inspector / Diagnosis / Live TMUX modal renderers out of `openrig/index.html` (~2,700 lines extracted across Iteration 6) into zero-dependency native ES modules with dedicated unit test suites.
  - Extracted BFF API routes into four focused route registries (`telemetry`, `guardrails`, `playbooks`, `git-shift`) with real loopback HTTP integration tests and safe HTTP keep-alive drain handling after `413` oversized bodies.
- **Multi-Rig Spatial Clustering, Variable-Width Shelf Packing & Adaptive Cubic Bezier Highways (`openrig/assets/domain/topology-layout.js`, `openrig/assets/ui/topology-view.js`):**
  - Partitioned active multi-rig fleets into labeled spatial cluster zones (`@<rig> · N`) stripping redundant `@<rig>` suffixes from both card titles and role subtitles inside zones while preserving full seat IDs in tooltips.
  - Added **Variable-Width Shelf Packing** with per-row optimal heights and a sub-millisecond deterministic readability scorer (`evaluateClusterReadability`) that automatically wraps wide/dense pods onto full-width rows with zero horizontal overflow or card-border escapes.
  - Added **Adaptive Cubic Bezier Edge Routing (`computeAdaptiveEdgePath`)**: strict straight lines on clean axes and unobstructed ghost links, smooth 90°-port orthogonal S-curves on active diagonals, normal-vector detour around obstacle cards, symmetric dual-lane separation for bidirectional `A ↔ B` pairs, and exact on-curve `B(0.5)` badge anchors.
  - Added Dynamic `[1, 3, 1]` upward middle-apex arch preservation and scroll-aware Route X-Ray viewport clamping.
- **Zero-Blind-Click HITL Command Preview & Modal Scroll Fidelity (`openrig/assets/domain/prompt-parser.js`, `openrig/assets/ui/inspector-view.js`, `openrig/index.html`):**
  - Surfaced exact redacted command previews on HITL confirmation buttons (Antigravity, Codex, Claude, `[Y/n]`), forced bottom-scroll alignment on modal open while preserving user scrollback/drafts/focus during live SSE refreshes, and verified desktop/mobile modal flows.
- **Honest Highway Semantics, Shell-Exit Triage Priority, Per-Rig Health & Stale-Tab Pill (`openrig/assets/domain/edge-state.js`, `openrig/assets/ontology/actions.js`, `openrig/lib/fleet-intelligence/advisory.mjs`):**
  - Eliminated fake green animated arrows between idle/parked seats; resting high-volume pairs render thin static trunks while live work streams honestly.
  - Prioritized bare-shell exits (`⚠ SHELL`) ahead of moderate context warnings in the Top-3 Triage Strip, exposed per-rig health score breakdowns (`rigHealthById`), and added a 1-click reload pill when a browser tab falls behind a restarted bridge version.
- **Compact & Collapsible Slice Swimlanes (`openrig/assets/ui/topology-view.js`, `openrig/assets/styles/deck.css`, `openrig/assets/domain/preferences.js`):**
  - Compacted desktop swimlane rows (~41 px single-line stages with EN/RU labels) and added a persistent 1-click collapse toggle (`swimlanesCollapsed`) turning the section into a 33 px inline-chip summary strip (`● slice · 5/6`) that reclaims ~180 px of vertical canvas height.

### Fixed
- **Runtime-Driven Pi Guard & Real OpenRig CLI Relaunch Command (`openrig/assets/ontology/actions.js`, `openrig/server.mjs`, `openrig/lib/fleet-intelligence/detectors/context-entropy.mjs`):**
  - Removed legacy `coder3` seat-name hardcodes across UI actions, `/api/send` `/compact` guard, and `ContextEntropyDetector` so Codex/Claude seats named `dev-coder3` get native `⚡ /compact` while genuine `runtime: 'pi'` seats remain protected.
  - Replaced non-existent `rig restart <seat>` clipboard payloads everywhere with the verified OpenRig CLI command `rig seat launch <seat> --fresh --stop --reason "..."`.
- **Docked Idle-Collapsed Bar & Live SSE Reconnect Debounce (`openrig/index.html`, `openrig/assets/styles/deck.css`):**
  - Docked `#idleCollapsedPill` cleanly below the topology canvas so hidden-sleeper summaries never overlap bottom cards or scrolled clusters.
  - Debounced transient `/api/telemetry` fetch blips while `LIVE SSE` is connected so the header no longer flashes a false `SNAPSHOT MODE` banner.
- **Test Verification:** Expanded automated test coverage to **`223 / 223 PASS` across 31 test suites** (`npm test`) with `EXPOSURE_AUDIT_PASS`.

---

## [3.4.0] - 2026-11-25

### Added
- **Opt-In Safe Playbook Automation & Critical SA Desktop Notifications (`openrig/assets/domain/playbooks-model.js`, `openrig/lib/playbook-engine.mjs`, `openrig/server.mjs`, `openrig/index.html`):**
  - Added strictly allowlisted Safe Playbook Automation (`auto_compact_idle_hot`, `auto_wake_parked`, `auto_nudge_stalled_queue`, read-only `auto_notify_critical_sa`) defaulting to `enabled: false` + `mode: 'dry_run'` with 8 non-overridable Hard Safety Vetoes, `0600` local persistence, sliding hourly rate caps, Dry-Run preview, Guardrails `🤖 Playbooks` tab, and `/demo?track=playbooks`.
  - Added opt-in browser Desktop Notifications for P0/P1 critical SA events (click-to-focus) and live dynamic SVG Favicon badges reflecting active alert severity & counts.
- **Zero-Build UI Modularization — Phase 1 (`openrig/assets/ui/guardrails-view.js`, `openrig/assets/ui/gantt-view.js`):**
  - Extracted Guardrails / Playbooks / AI Evaluator modal renderers and Task Gantt / Handoff Sequence / Span Detail views from `openrig/index.html` into native ES modules (−873 lines from `openrig/index.html`) with dedicated unit test suites (`158 / 158 PASS` across 27 suites).

### Fixed
- **Anti-Vertical-Collinearity Topology Layout (`openrig/assets/domain/topology-layout.js`):**
  - Prevented 3-tier `[1, 1, 1]` and mixed `[1, 3, 1]` topologies from collapsing onto a single vertical center line where `owner → check` routes sliced through middle cards; unified wide Command-apex triangle geometry across Dynamic and Fixed modes.
- **Live-UX, Antigravity CLI (`agy`) & Rig-Filter Scoping (`openrig/assets/domain/prompt-parser.js`, `openrig/server.mjs`, `openrig/index.html`, `openrig/assets/styles/deck.css`):**
  - Added `getLiveHitlOptions()` backed by `detectLiveHitlPrompt()` so normal Markdown numbered lists on idle agents never render bogus `⚡ PROMPT OPTIONS` buttons, hijack operator chat input into raw keystrokes, or falsely escalate Tier 0 AI Evaluator / Telegram HITL payloads.
  - Added active background-task detection (`○ Running`, `● [HH:MM:SS] ... running`) and terminal model extraction (`agy • Gemini 4 Neon (xhigh)`) for terminal-hosted Antigravity CLI seats.
  - Scoped Top-3 Triage Strip, Slice Filter Chips, and Slice Swimlanes strictly to the selected rig (`sliceStats.rigs`), eliminated left Wait Radar header mid-character clipping in EN/RU, and synced the Command Deck version badge dynamically.

---

## [3.3.0] - 2026-11-25

### Added
- **SSE Push Stream & Deduplicated Live TMUX Streaming (`openrig/lib/sse-hub.mjs`, `openrig/server.mjs`, `openrig/index.html`, ADR-0016):**
  - Added zero-dependency `SsePushHub` serving `GET /api/events` (SHA-1 telemetry delta push, `18s` heartbeat, `MAX_SSE_CLIENTS = 32`, `0%` idle CPU) and `GET /api/capture/stream` (shared per-seat 80-line TMUX watcher across tabs with adaptive `650ms -> 1500ms` backoff and immediate post-`/api/send` re-capture at `120ms` / `520ms`).
  - Added `● LIVE SSE` connection badge, `⚡ STREAM` / `⚡ ПОТОК` pill in Inspector & Live TMUX modal, instant cached-screen hydration on modal open, slowed fallback polling when SSE is live, and zero `EventSource` requests on offline `/demo`.
- **OpenRig L3 Playbook & Three-Tier Documentation Hygiene (`openrig/docs/openrig-playbook.md`, `landing/guide.html`, `landing/passport.html`, `AGENTS.md`, `scripts/audit-exposure.mjs`):**
  - Added sanitized OpenRig Playbook (`@openrig/cli` L0–L3 model, honest recovery statuses, `rig send` vs `rig queue`, 10 advanced flows, Top 7 anti-patterns) as Markdown and bilingual RU/EN Section 9 `#openrig-playbook` in User Guide.
  - Upgraded `/passport` to a 100% bilingual executive Architecture & Security Passport (`125 / 125 PASS`), generalized `openrig/docs/architecture.md`, isolated internal R&D blueprints in gitignored `.private-docs/`, excluded `openrig/docs/**` from the npm tarball, and added `npm run audit:exposure`.
- **`⌘K` Command Palette, Safe Queue Triage & Anti-Collinear Graph Layout (`openrig/assets/domain/command-palette.js`, `openrig/assets/domain/topology-layout.js`, ADR-0015):**
  - Added fuzzy-scored `⌘K` Command Palette with scoped queries (`seat:`, `slice:`, `queue:`, `act:`), MRU ranking, and deduplicated Safe Queue Triage (noise filtering, hidden infra seat resolution, stale `PARKED` handling).
  - Hardened Dynamic & Fixed graph layout with anti-collinear arch staggering for `3+` node rows and full-segment edge-through-node repulsion.
- **Shift Catch-Up / Overnight Digest (`openrig/lib/shift-history.mjs`, `openrig/assets/domain/shift-digest.js`, ADR-0014):**
  - Added edge-triggered snapshot diffing and `0600` append-only JSONL history (`~/.config/rig-commander/shift-events.jsonl`) with secret/path redaction, corrupt-line resilience, and EN/RU Markdown shift digest export.
- **Git Worktree & Conflict Radar (`openrig/lib/git-radar.mjs`, `openrig/assets/domain/git-radar.js`, ADR-0013):**
  - Added out-of-band Git worktree scanner detecting dirty files, branch ahead/behind status, and cross-seat file-overlap conflicts with inline diff modal inspection.
- **Full-Stack Performance & Memory Optimization (`openrig/server.mjs`, `ring-buffer.mjs`, `deck.css`, `openrig/index.html`):**
  - **Single-Flight + Stale-While-Revalidate `/api/telemetry` & Incremental `historyRev`/`guidanceRev`:** coalesces concurrent clients, pre-warms telemetry on startup, moves heavy OpenRig CLI scans (`rig queue list -a`, `rig parked`, `rig capture`) off the HTTP critical path with bounded concurrency (`3`) and tiered prompt probe TTLs (`4s` active/terminal, `10s` resting), and serves `~31 KB` gzipped incremental updates (`7–15 ms`, **84×–111× faster**, **-83% traffic**) with full SHA-1 queue fingerprinting and immediate cache invalidation on all write-back actions (`?force=1` on manual refresh & post-send reconciliation).
  - **Bounded `TelemetryRingBuffer` (`maxSnapshots = 30`, slim snapshots) & Chunked `2 MB` JSONL Reader:** slashes 20-minute V8 Heap retention from `+182 MB` to `<3 MB` and avoids single-buffer memory spikes on 100 MB+ transcripts; adds `gzip` compression + mtime caching for static HTML/CSS/JS assets (`-75%` initial transfer).
  - **Zero-Thrash Dark Cockpit Rendering:** converted `@keyframes zzz-float` and `heartbeat-pulse` to GPU compositor-only transforms (removing animated `text-shadow` & `backdrop-filter` from tiny `.status-led` pills — dropping idle layouts from `1,198 → 6` per 10s, **200× fewer layouts**), stepped `.edge-stream` (`steps(22)`), eliminated Forced Synchronous Layout in `stepTween()`, pre-indexed Gantt rows `O(M)` and capped default `#queuePacketsList` to 24 prioritized rows (`1,537 → 381` DOM nodes), and added visibility-aware polling (`4s` visible / `16s` hidden).
- **Shared Context Lineage, Live Envelope Inspector & S2 Context Enrichment (`openrig/assets/domain/context-lineage.js`, `openrig/server.mjs`, `openrig/index.html`):**
  - Pure zero-DOM lineage engine (`extractItemContextMeta`, `extractContextArtifacts`, `buildSharedContextGraph`, `getContextDriftSignals`, `matchRelatedDecisions`) parsing OpenRig scope metadata (`blockedOn`, `handedOffFrom`/`handedOffTo`, `parent`, `project`, `mission`, `gate`, `body-context:*`, `evidenceRef`, `targetRepo`) and extracting spec/ADR paths, commit SHAs, and cross-referenced `qitem-*` links.
  - Lazy read-only `GET /api/queue/item?id=<qitemId>` endpoint (8s cache, strict `qitem-*` validation) fetching full transferred envelope bodies via `rig queue show <id> --full --json`, plus full `RECAP.md` exposure (`recapText`) in Node Inspector → Memory tab.
  - Interactive **`#contextLineageModal`** (`📄 Context` buttons in Edge X-Ray, Gantt Span Detail, and Active Queue Envelopes) displaying scope chips, `body-context` drift alerts, clickable blockers/dependents/lineage chain, related `decisions.md` entries, extracted artifacts, and full transferred body; also enriches AI Evaluator System 2 redacted bundles with `recapExcerpt`, queue context metadata, and `relatedDecisions`.
- **Non-Linear Exponential Thermal Curve, Anchored Route X-Ray & Persistent Node Focus Ring (`thermal.js`, `topology-layout.js`, `deck.css`, `openrig/index.html`):**
  - Replaced flat bottom context rail with a bottom-anchored exponential SVG thermal wedge (`0..35%` flat baseline, `k=1.3` smooth rise beneath card text and above card background) so context pressure reads intuitively at a glance.
  - Anchored Edge X-Ray popover (`computeAnchoredPopoverRect`) directly beside the clicked highway badge with automatic vertical flip, horizontal edge clamping, and empty-canvas click dismissal.
  - Added a persistent external cyan selection ring (`.agent-node.selected`) and paired Inspector header pill (`◎ <NODE>`) that remain clearly visible regardless of node state (`working`/`waiting`/`urgent`/`dormant`).
- **Safe `rig send --raw` Delivery with Screen-Verified Wrapper Fallback & Paced TUI Guard (`openrig/server.mjs`):**
  - `dispatchRawCommand` sends OpenRig raw commands via native `rig send --raw` (preventing Codex `/compact` slash-autocomplete collision) and returns `409` on real dirty-input/HITL refusals.
  - When OpenRig refuses solely due to a foreground shell wrapper (`behind a wrapper`), verifies the live screen with `classifyTerminalScreen()` — strictly refusing bare OS shells (`shellExited`) or HITL prompts with `409`, and otherwise delivering via paced TUI-safe `tmux` sequence (`Escape → C-e → C-u → -l → Enter`).
- **Landing v3.2 Update (`landing/index.html`, `landing/passport.html`):**
  - Expanded Landing Bento Grid to 4 symmetric rows (8 tiles) showcasing **3-Tier AI Evaluator** (`/demo?track=evaluator`) and **Shared Context Lineage**, refreshed EN/RU copy and Passport v3.2 matrix to **106 / 106 PASS across 20 test suites** and **16 pure domain modules**.
- **3-Tier Cognitive AI Evaluator (`Heuristic + Symbolic Expert ➔ Non-Generative System 1 ➔ Deliberative System 2`, ADR-0012, Ontology v2.2):**
  - **Tier 0 (`openrig/lib/ai-evaluator/expert-rules.mjs`):** continuous Heuristic Signal Scorer (`U0` epistemic uncertainty) + Symbolic Expert Rule Table (`E-VETO-*`, `E-RES-*`, `E-ESC-*`) with non-overridable **Hard Safety Vetoes** (`rm -rf`, `git push --force`, SQL DDL, `shellExited`, `Pi /compact`) and closed-loop anti-repeat feedback from `ActionAuditLog` (`unchanged` records).
  - **Tier 1 `System1Port` (`openrig/lib/ai-evaluator/s1-adapters.mjs`):** zero-prose, single-pass probabilistic decision tensor (`choice` + `noul` heads + normalized Shannon Entropy `H_norm` escalation gate) with unified `/v1/systemone` wire protocol (**TypeSafe AI Jev**, local Apache-2.0 **Laya**, local ~15ms CPU **Von**), plus **GLiClass-Modern-v3.0** (`Infinity`/`TEI`), **EmbeddingGemma-300M / Qwen3-Embedding-0.6B** cosine prototype router, and optional fast enum fallback (**GLM-4.7-Flash** / **GPT-6 Luna**).
  - **Tier 2 `System2Port` (`openrig/lib/ai-evaluator/s2-adapters.mjs`):** independent deliberative reasoner slot supporting **Gemini 4 Hydrogen / Carbon** (`thinkingConfig.thinkingLevel`), **GLM-5.3** (`thinking.type`), **GPT-6.2 Sol / Astra** (`reasoning_effort`), **Claude 5.5 Sonnet / Fable 5.2**, and local Apple Silicon MLX/Ollama (**Qwen3.8-27B**, **Qwen3.6-35B-A3B MoE**, **Qwen3.5-9B**, **Liquid LFM2.5**) with `<think>` stripping and `verifyEvidenceGrounding`.
  - **Security & Dark Cockpit UI:** `SecretRedactor` + per-call nonce `<UNTRUSTED_TELEMETRY_DATA>`, default `local_only` privacy mode, `0600` config persistence (`~/.config/rig-commander/ai-evaluator.json`), strictly Advisory-Only (zero auto-execute), inline `⚡ S1` / `🧠 S2` controls in Node Inspector, Live TMUX modal, Task Gantt Span Detail, Hardware/Subscription Slot Configurator tab, and offline `/demo?track=evaluator` showcase.
- **Operational Ontology v2.1, Architectural Passport v3.2 & ADRs 0010–0011:**
  - Canonicalized `nudge_queue` (`buildNudgeQueueAction` + `resolveActionFromFinding` + `shellExited` protection) inside `openrig/assets/ontology/actions.js` and added explicit `nudge_queue` inference & postcondition verification in `openrig/lib/action-audit.mjs`.
  - Upgraded `openrig/docs/operational-ontology.md` to **v2.1** (covering `shellExited`, `activityTier` with 12s hysteresis, 6-band Inferno/Plasma thermal spectrum, `subRow` bin-packing, `isNoise`, `HandoffSequence`, `SeatDiagnosis`, `ActionFlightGuard` / `ServerIdempotencyCache`, and 10 canonical actions).
  - Added `openrig/docs/adr/0010-control-plane-idempotency-remote-pwa-and-self-update.md` and `openrig/docs/adr/0011-adaptive-graph-seat-diagnosis-and-sublane-gantt.md` and registered them in `openrig/docs/adr/README.md`.
  - Upgraded `/passport` (`landing/passport.html`) to **Passport v3.2** (exact **88 / 88 PASS** across **18** test suites, all **14** pure `assets/domain/*` modules, **6** Fleet Intelligence detectors, Remote PWA + `409` idempotency controls) and refreshed `/guide` (`landing/guide.html`) + `docs/USER_GUIDE.md` to **v3.2**.
- **Operational Task Gantt & Chronological Handoff Flow (`openrig/assets/domain/gantt-model.js`, `openrig/index.html`, `deck.css`):**
  - **Sub-lane interval bin packing (`packLaneIntervals`):** concurrent tasks on the same agent or slice expand cleanly into non-overlapping sub-rows (eliminating smashed overlapping labels).
  - **Dual Timeline Grouping (`[By Agent | By Slice]`):** switch between agent utilization/concurrency and per-slice Trace Waterfall with QA bounce-back counters.
  - **Chronological Handoff Flow (`[📊 Timeline | 🔀 Handoff Flow]`):** lightweight sequence trace scoped strictly to the 2–5 agents participating in the selected slice, annotating every handoff with wait duration, work duration, and QA bounce-back arrows (`🪃`).
  - **Wait-vs-Work KPI Strip, Signal/Noise Filter & Interactive Span Inspector:** hides `Wake escalation` / `recovery-for` / `stuck-sweep` noise by default with 1-click toggle, surfaces Wait % vs Work % and a clickable `🔥 Top delay` chip, adds `30m/1h/6h/24h` + `1×/2×/4×` zoom, instant hover popover, and bottom Span Detail drawer (`Open Flow`, `Seat`, `Screen`, `rig queue show`).
- **Dual Graph Layout Modes (`Dynamic` vs `Fixed`) & Ultra-Compact Dormant Nodes (`openrig/assets/domain/topology-layout.js`, `deck.css`, `openrig/index.html`):**
  - Added pure pixel-aware topology layout engine (`computeTopologyLayout`) with a header switcher (`[Dynamic | Fixed]` / `[Динам | Фикс]`) persisted in `rigcommander_prefs_v1.graphLayout`.
  - **Dynamic mode (default):** gives working, urgent, and actively communicating nodes the upper Active Stage with guaranteed collision & edge-badge clearance (`≥130px` clear span) plus 12s stage hysteresis and 60fps lockstep node+edge glide transitions, while docking sleeping/non-communicating nodes into a compact bottom bench (`DORMANT · N`).
  - **Fixed mode:** preserves deterministic role-tiered coordinates invariant to `idle ↔ working` transitions while enforcing pixel-aware collision-free spacing (preventing `dev-owner` / `dev-senior-architect` crowding).
  - **Ultra-compact dormant capsules (both modes):** shrinks idle/non-communicating nodes to single-row untruncated pills (`min-width: 0`, inline `🟠`/`⚠️` flag, 2px thermal rail, quiet `opacity: 0.14` ghost web) with edge-aware hover expansion so bottom/side cards never clip.
- **Auto-Update & npmjs Release Watcher:**
  - Shared zero-dependency SemVer & npmjs release module (`openrig/assets/domain/semver.js`) and server-side `SelfUpdater` (`openrig/lib/self-update.mjs`) polling `https://registry.npmjs.org/rig-commander/latest` (30-min cache + manual check).
  - Live RigCommander `⬆ Update vX.Y.Z` button + modal (`#updateModal`) with safe 1-click self-update per install mode (`global-npm`, `npx-cache`, `git-checkout`), graceful supervisor restart (`exit 75` in `bin/cli.mjs`), and automatic browser reconnect.
  - Dismissible website release notice (`✨ New vX.Y.Z`) on the landing page with `localStorage` persistence per version.
- **Control-Primitive Double-Click & Idempotency Guard (`openrig/assets/domain/action-guard.js`):**
  - Client-side `ActionFlightGuard` with exclusive per-seat in-flight locks, post-send cooldowns (`1.8s`–`2.2s`), DOM lock synchronization (`disabled`, `aria-busy`, `data-ctrl-busy="1"`) that survives 4s telemetry re-renders, and form input preservation on blocked retries.
  - Server-side `ServerIdempotencyCache` on `POST /api/send` supporting `X-Idempotency-Key` replay (30s TTL) and `409 Conflict` suppression of concurrent or rapid semantic duplicate commands (`1.5s`).
- **Changelog:** Added `CHANGELOG.md` linked from `README.md`, npm package, and `/guide`.

### Changed
- **Actionable Seat Diagnosis in Node Inspector, Clean Triage Cards & Noise-Free `BottleneckDetector`:**
  - Added `#inspSeatDiagnosis` (**Диагноз и что исправить** / **Diagnosis & What to Fix**) at the top of the Node Inspector showing the full active finding, exact waiting queue items (`slice`, sender, summary), plain-language remediation steps, and 1-click fixes (including **`📨 Разобрать очередь`** sending an explicit queue-review prompt for idle prompts where bare `Enter` fails, **`📊 Гант`**, and **`Cmd`**).
  - Compacted Top-3 Triage Strip cards (`P0`/`P1`/`P2` pills + seat-first `shortTitle` so headlines never truncate to 1 character), deduplicated per-seat slots in both `advisory.mjs` and `renderTriageStrip`, auto-expanded collapsed Inspector on click, and added spotlight focus highlight.
  - Hardened `computeQueueKinetics` and `BottleneckDetector`: deduplicated `activeQueue` + `recentQueue` by `qitemId`, separated real pending tasks from `stuck-sweep`/`undelivered-wake` system noise (downgrading pure sweep noise to `p2_medium` cleanup instead of false `p0_urgent`), and fixed broken `WWR = 1` copy.
- **Single-Card Graph Node Telemetry, Clean Hover Meta & 6-Band Thermal Spectrum (`thermal.js`, `deck.css`, `openrig/index.html`):**
  - Removed the dangling external neon `.node-bottom-badge` pill below graph nodes and integrated all telemetry cleanly inside one unified Dark-Cockpit card (Row 1: seat name + tabular context %; Row 2: quiet `K/K` token quota + `↓in ↑out` queue envelope traffic with tooltips; 3px progressive 6-band thermal rail via `clip-path`).
  - Replaced legacy 4-chip rainbow hover bar with a calm single-line typographic spec footer (`codex · gpt-6.2-sol`), fixed hardcoded bogus `Spec & Arch` badge on dynamic seats, removed duplicate `ctx%` thermal pill & fabricated `20%/h` idle ETA, and capped compact hover width (`max-width: 256px`).
  - Calibrated `getContextThermal()` to a 6-band Inferno/Plasma spectrum (`violet → blue → sky → yellow → orange ≥65% → red ≥75%`) with zero green conflict against `WORKING` (`#00ff9d`), calm slate borders below 65%, and removal of noisy `live` / `• live` placeholders on seats without token readers.
- **Focused Health & Action Plan vs Fleet Advisor Split:** Clicking the top-left Health / Attention badge now opens a dedicated **Health & Action Plan** triage view (score gauge, penalty breakdown, and 1-click resolution steps), while clicking **Fleet Advisor** opens the 4 analytical tabs (Findings, QA Quality Radar, Budget & Pools, Topology WWR) at full modal height, with a 1-click switcher in the modal header.

---

## [3.2.0] - 2026-11-24

### Added
- **Live RigCommander Desktop & Mobile PWA (`openrig/lib/remote-access.mjs`):**
  - Dynamic live `GET /manifest.webmanifest` served by `openrig/server.mjs` targeting `/?source=pwa` (real live deck instead of `/demo`).
  - CLI flags `--public-url <https://...>` and `--host <address>`, plus auto-detection of `tailscale serve status --json`.
  - Cryptographic remote phone pairing: single-use 192-bit QR token + 8-character iOS Home Screen PIN (brute-force wipe after 5 bad attempts, `timingSafeEqual`), `HttpOnly; SameSite=Lax; Secure` 30-day session cookie, SHA-256-only persistence (`~/.config/rig-commander/remote-sessions.json`, mode `0600`), 3-layer origin + cookie + `DECK_TOKEN` enforcement, and 1-click device revoke.
  - Upgraded `Phone QR` modal with 2-step HTTPS tunnel wizard (`tailscale serve` / `cloudflared tunnel`) and live QR/PIN activation without server restart.
- **Bilingual Operator User Guide (`/guide` & `docs/USER_GUIDE.md`):**
  - Standalone responsive EN/RU manual served at `/guide` (local + web), linked from the deck Triage Strip, Landing navbar, Project Passport, and README.
- **Multi-Harness Realtime Screen Classifier (`classifyTerminalScreen()`):**
  - Detects narrow-pane wrapped Antigravity / Codex / Claude HITL menus, all 256 Unicode Braille active spinners (`\u2801`–`\u28FF`), and bare OS shell exits (`shellExited: true` → offers `rig restart` instead of `Wake Enter`).
- **UI Ergonomics & SA-DSS Polish:**
  - Contextual `(?)` help popovers on all 9 widgets.
  - Packed expandable envelope history with timestamps (`tsUpdated` / `tsCreated` / `qitemId`, up to 20 pair envelopes).
  - Unified `Cmd` + clipboard icon buttons across all CLI copy controls.
  - Automatic stripping of `@<rig>` suffix when filtered to a single rig.
  - Internal node thermal context fill, pool reservoir fill, swimlane progress rails, and strict non-overlapping status pills above graph nodes.
- **Mobile PWA Ergonomics & Fleet Advisor Playbook:**
  - 5-tab mobile bottom dock (`<= 768px`), zero-dependency local SVG QR generator (`openrig/assets/domain/qr.js`), severity-capped Fleet Advisor Health Score (`advisory.mjs`), `LiveBlockerDetector`, Top-5 `CeremonyAmplifierDetector`, and 1-click Action Plan Playbook.

### Changed
- Removed `<link rel="manifest">` from marketing pages (`landing/index.html`, `landing/passport.html`, `landing/guide.html`) so browsers install the live RigCommander app rather than the static website.
- Fixed stale `currentSliceFilter` ghost/dim graph states with auto-healing and clickable reset chip.

---

## [3.1.1] - 2026-11-22

### Added
- **1200×630 Share Card PNG Export (`openrig/assets/domain/share-card.js`):** Zero-dependency SVG→Canvas PNG shift receipt with Mini Task Gantt, Prompt Cache Hit %, SUB vs PAYG ROI, and default privacy anonymization in live mode.
- **10-Second Interactive Demo Mission (`openrig/assets/domain/quest.js`):** Non-blocking 3-step first-contact onboarding mission on `/demo`.
- **FinOps Window Switcher (`openrig/assets/domain/finops.js`):** `24h / 7d / session` SUB vs PAYG amortization and ROI comparison.
- **Persistent Operator Preferences (`openrig/assets/domain/preferences.js`):** Saves rig filter, CALM mode, idle visibility, density, radar tabs, and billing plans in `localStorage`.
- **OpenGraph & Twitter Social Cards** + 22s Landing Demo Video + 7-day Universal Mode grid & Gantt + terminal idle-at-prompt probe.

### Fixed
- Normalized `package.json` `bin` paths for npm v12 compatibility.

---

## [3.1.0] - 2026-11-21

### Added
- **Initial Public Release of RigCommander Neural Command Deck:**
  - Zero-dependency local BFF (`openrig/server.mjs`) and CLI (`npx rig-commander@latest`).
  - Dual discovery: native OpenRig daemon (`:7437`) + Universal Auto-Discovery for standalone `tmux` panes (Claude Code, Codex CLI, Aider, Gemini) and `~/.claude` / `~/.codex` JSONL transcripts.
  - Live Neural Call Highways Graph ⇄ Task Gantt (`G`), Slice Swimlanes, Wait Radar, Decisions Log, and 80-line Live TMUX capture with clickable parsed HITL prompts and WebAudio alerts.
  - **Operational Ontology v2.0:** 7 canonical object types, reason-driven Action Registry (0 write-back clutter on healthy idle seats), and `ActionAuditLog` with automatic `postcondition` verification.
  - **Guardrails:** Budget Circuit-Breaker (`alert_only` / `auto_stop` via `Ctrl+C`) and Telegram HITL Bridge (single-use nonces, authorized chat enforcement, `/status`, `/budget`, `/stop`, `/arm_breaker`).
  - Full bilingual **EN / RU** interface, Project Passport (`/passport`) with C4 diagrams, and hardened localhost security (`DECK_TOKEN`, strict `Origin`, allowlisted `tmux` keystrokes, anti-traversal static serving).
