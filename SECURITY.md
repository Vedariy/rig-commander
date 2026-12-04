# Security Policy

RigCommander is designed from the ground up as a **local-first, zero-dependency** developer tool that runs adjacent to live terminal sessions, Git worktrees, and developer credentials. Security and explicit trust boundaries are treated as core product invariants.

## Supported Versions

Security fixes are released on the latest `3.x` minor line:

| Version | Supported |
| :--- | :--- |
| `3.26.x` (latest) | ✅ Yes |
| `< 3.26.0` | ❌ Upgrade to `npx rig-commander@latest` |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, report vulnerabilities privately via **[GitHub Private Vulnerability Reporting](https://github.com/Vedariy/rig-commander/security/advisories/new)**.

When reporting, please include:
1. Affected version (`rig-commander --version`) and OS (`macOS` / `Linux` / `WSL`).
2. Minimal reproduction steps or proof-of-concept request/command.
3. Expected boundary vs. observed behavior.

We acknowledge private reports within **48 hours** and aim to ship verified patches with regression tests rapidly.

---

## Core Security Architecture & Trust Boundaries

Full architectural verification links are published in the **[Operational & Security Passport](https://rig-commander.vercel.app/passport)**.

- **Zero Runtime Dependencies (`"dependencies": {}`):** Uses only Node.js (`>= 18`) built-in modules to eliminate third-party npm supply-chain transitive risk. Published via GitHub Actions OIDC with Sigstore provenance (`npm audit signatures`).
- **Loopback-Only Binding (`127.0.0.1`):** Never binds to `0.0.0.0` by default. Mutating routes enforce per-process session token authentication and strict `Origin` / `Host` validation against cross-site and DNS-rebinding requests.
- **Zero-Write Inspection Mode (`--read-only`):** Hard-disables all terminal keystroke dispatch and state-mutating HTTP endpoints (`403`) at the server router level.
- **Allowlisted Keystrokes & SHA-256 TOCTOU Guard:** Interactive HITL dispatch accepts only strictly allowlisted key sequences and verifies that the live terminal prompt digest has not drifted between UI render and operator click.
- **Default Live Capture Secret Redaction:** Masks common API keys, Bearer/JWT tokens, PEM/PGP blocks, URI credentials, and `.env` assignments before streaming terminal output to the local browser.

## Recommended Hardening for Sensitive Machines

If your default `tmux` server contains production SSH sessions or non-standard plaintext secrets:

1. **Preflight before capture (`0` `capture-pane` calls, `0` server):**
   ```bash
   npx rig-commander@latest --list-panes --tmux-socket agents
   ```
2. **Isolate agents onto a dedicated `tmux` socket without reading CLI session logs:**
   ```bash
   npx rig-commander@latest --read-only --no-session-logs --tmux-socket agents
   ```
3. **Kernel-level filesystem isolation (`sandbox-exec` on macOS / read-only Docker on Linux):**
   See **[Start Guide — OS Filesystem Isolation](https://rig-commander.vercel.app/guide#quickstart)** for copy-pasteable macOS Seatbelt (`sandbox-exec` denying `~/.ssh`, `~/.aws`, `~/.gnupg`) and Linux `--read-only --cap-drop=ALL` container commands.
