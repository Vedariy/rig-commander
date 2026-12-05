# Contributing to RigCommander

Thank you for your interest in contributing to **RigCommander**! This guide covers local setup, architectural invariants, and the pre-PR verification gate.

## Quick Local Setup (Zero Dependencies)

RigCommander requires **Node.js `>= 18`** (Node 20/22 LTS recommended) and uses **zero npm dependencies** — no `npm install` step is needed to run or test the project!

```bash
git clone https://github.com/Vedariy/rig-commander.git
cd rig-commander

# Launch the local Command Deck on http://127.0.0.1:7440
npm start

# Run the full zero-dependency unit & E2E test suite
npm test
```

## Core Engineering Invariants

Please review **[AGENTS.md](./AGENTS.md)**, **[openrig/docs/architecture.md](./openrig/docs/architecture.md)**, and **[docs/PLUGINS.md](./docs/PLUGINS.md)** (if building an opt-in local plugin) before opening a pull request:

1. **Zero npm Dependencies:** `"dependencies": {}` in `package.json` is a strict invariant. Use Node.js built-in ESM modules (`node:http`, `node:crypto`, `node:fs`, `node:test`, etc.) only.
2. **Zero-Build Frontend:** Pure ES modules in `openrig/assets/domain/` must remain free of `window`/`document` globals so they can be imported directly in `node --test`.
3. **Single Source of Truth:**
   - Edit only `openrig/` and `landing/`.
   - Never hand-edit generated mirrors in `public/`, `openrig/guide.html`, or `openrig/passport.html` — regenerate them deterministically via `npm run sync:public`.
4. **EN / RU Copy Parity:** Every user-facing string in `openrig/assets/domain/i18n.js` and `landing/*.html` must ship with matching English and Russian translations.
5. **Action Button Honesty:** Any UI button that copies a CLI command to the clipboard rather than executing an in-app action must carry an explicit `Cmd 📋` suffix.
6. **Idle-Silent & Offline-Safe Demo:** `0%` background CPU when no clients are connected; offline `/demo` must never fire live `/api/*` network requests.

## Mandatory Pre-PR Verification Gate

Every pull request must pass all three checks cleanly (`0` failures):

```bash
npm run sync:public
npm test
npm run audit:exposure
```

## Security Issues

If you discover a security boundary issue, please report it privately via **[SECURITY.md](./SECURITY.md)** rather than opening a public issue or pull request.
