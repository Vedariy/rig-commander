/**
 * Offline Demo Fixtures & Pure Data Builders for RigCommander (`/demo`).
 * Zero DOM / network dependencies — directly importable in `node --test` and browser ES modules.
 */
import { shortSeat } from '../domain/format.js';

export const DEMO_ROLES_I18N = {
  en: {
    'operator-agent@kernel': { role: 'Kernel Dispatcher', details: 'Global OpenRig kernel operator.' },
    'kernel-dev@kernel': { role: 'Kernel Coder • Auth Guard', details: 'CTX: 38% (76K / 200K Claude Sonnet 4). Implementing session token guards in kernel/auth-guard.' },
    'kernel-qa@kernel': { role: 'Kernel QA • Security Audit', details: 'CTX: 29% (290K / 1M Gemini 2.5 Pro). Running negative CSRF and Origin boundary checks in @kernel.' },
    'dev-operator@core-platform': { role: 'Rig Operator • Watchdog 15m', details: 'CTX: 31% (475K Codex window). Monitors queue, 75% watchdog, and checker selection.' },
    'dev-owner@core-platform': { role: 'Architect & Orchestrator', details: 'CTX: 48% (228K / 475K Codex). Coordinates tts-strict-chunked and elb-001 slices.' },
    'dev-senior-architector@core-platform': { role: 'Senior Architect (Spec & Arch)', details: 'CTX: 26% (52K / 200K Claude Sonnet 4). Authors specs, ADRs, and architecture reviews.' },
    'dev-coder@core-platform': { role: 'Primary Coder (Main Copy)', details: 'CTX: 24% (200K Claude window). Implementing ELB-001 fix and running unit tests.' },
    'dev-coder3@core-platform': { role: 'Coder 3 (Isolated Worker)', parkedReason: 'Open obligations without active wake timer', details: 'Stopped with 2 open obligations in queue without an active wake timer.' },
    'dev-coder4@core-platform': { role: 'Coder 4 (Parallel Worktree)', details: 'CTX: 68% (475K Codex window). Finalizing tts-strict-chunked before QA handoff.' },
    'dev-coder5@core-platform': { role: 'Coder 5 • Terminal Seat (ELB-003)', details: 'Terminal seat (Gemini 2.5 Pro). Delivered ELB-003, waiting at prompt ">".' },
    'dev-check@core-platform': { role: 'Evidence QA • Verifier', details: 'CTX: 79% (204K / 258.4K) — above 75% threshold. Stopped on permission_prompt.' }
  },
  ru: {
    'operator-agent@kernel': { role: 'Диспетчер ядра OpenRig', details: 'Глобальный оператор ядра OpenRig.' },
    'kernel-dev@kernel': { role: 'Кодер ядра • Auth Guard', details: 'CTX: 38% (76K / 200K Claude Sonnet 4). Реализует проверку токенов сессии в kernel/auth-guard.' },
    'kernel-qa@kernel': { role: 'QA ядра • Security Audit', details: 'CTX: 29% (290K / 1M Gemini 2.5 Pro). Гоняет негативные тесты CSRF и Origin-проверок в @kernel.' },
    'dev-operator@core-platform': { role: 'Оператор рига • Watchdog 15m', details: 'CTX: 31% (из 475K окна Codex). Следит за очередью, Watchdog 75% и матрицей выбора чекера.' },
    'dev-owner@core-platform': { role: 'Архитектор и Оркестратор', details: 'CTX: 48% (228K / 475K). Активно координирует слайсы tts-strict-chunked и elb-001.' },
    'dev-senior-architector@core-platform': { role: 'Старший Архитектор (Spec & Arch)', details: 'CTX: 26% (52K / 200K Claude Sonnet 4). Постановки задач, ADR и ревью спецификаций.' },
    'dev-coder@core-platform': { role: 'Основной кодер (Main Copy)', details: 'CTX: 24% (из 200K окна Claude). Пишет фикс по слайсу ELB-001 и прогоняет unit-тесты.' },
    'dev-coder3@core-platform': { role: 'Кодер 3 (Изолированный исполнитель)', parkedReason: 'Обязательства без активного wake-таймера', details: 'Остановлен с 2 открытыми обязательствами в очереди без активного wake-таймера.' },
    'dev-coder4@core-platform': { role: 'Кодер 4 (Parallel Worktree)', details: 'CTX: 68% (из 475K окна Codex). Дорабатывает tts-strict-chunked перед передачей в QA.' },
    'dev-coder5@core-platform': { role: 'Кодер 5 • Terminal Seat (ELB-003)', details: 'Terminal-сиденье agy (Gemini 2.5 Pro). Сдал ELB-003, ждёт на промпте ">".' },
    'dev-check@core-platform': { role: 'Доказательный QA • Проверяющий', details: 'CTX: 79% (204K / 258.4K) — превышен порог 75%. Остановлен на permission_prompt.' }
  }
};

export function buildUniversalTmuxPresetData(lang = 'ru', now = Date.now()) {
  const en = lang === 'en';
  return {
    agents: [
      {
        id: 'claude-api',
        shortName: 'claude-api',
        role: en ? 'Claude Code • API Routes' : 'Claude Code • API-маршруты',
        icon: '🟠',
        harness: 'claude-code',
        model: 'claude-sonnet-4',
        ctxPct: 34,
        ctxWindowSize: 200000,
        ctxUsedTokens: 68000,
        state: 'working',
        isAnomaly: false,
        activityLabel: en ? '🟢 WORKING (1)' : '🟢 РАБОТАЕТ (1)',
        assignedWorkCount: 1,
        callsIn: 0,
        callsOut: 0,
        reworkBadge: null,
        cwd: '~/projects/payments-api',
        tmuxAttachCommand: 'tmux attach -t claude-api',
        port: '3000',
        x: 22,
        y: 28,
        usage: { model: 'claude-sonnet-4', tier: 'tier2-balanced', source: 'demo', inputTokens: 640000, uncachedInputTokens: 130000, cachedInputTokens: 510000, outputTokens: 42000, totalTokens: 682000, cachedPct: 80, estUsd: 1.18 },
        details: en
          ? 'CTX: 34% (68K / 200K Claude Sonnet 4). Implementing webhook signature middleware in ~/projects/payments-api.'
          : 'CTX: 34% (68K / 200K Claude Sonnet 4). Реализует проверку подписей webhook в ~/projects/payments-api.'
      },
      {
        id: 'codex-tests',
        shortName: 'codex-tests',
        role: en ? 'Codex CLI • Integration Tests' : 'Codex CLI • Интеграционные тесты',
        icon: '🟣',
        harness: 'codex',
        model: 'gpt-5-codex',
        ctxPct: 46,
        ctxWindowSize: 475000,
        ctxUsedTokens: 218500,
        state: 'urgent',
        isAnomaly: true,
        needsInputCount: 1,
        needsInputReason: 'permission_prompt',
        activityLabel: en ? '🚨 NEEDS INPUT (npm test)' : '🚨 ЖДЁТ ВВОДА (npm test)',
        assignedWorkCount: 1,
        callsIn: 0,
        callsOut: 0,
        reworkBadge: null,
        cwd: '~/projects/payments-api',
        tmuxAttachCommand: 'tmux attach -t codex-tests',
        port: '—',
        x: 48,
        y: 72,
        usage: { model: 'gpt-5-codex', tier: 'tier3-frontier', source: 'demo', inputTokens: 820000, uncachedInputTokens: 170000, cachedInputTokens: 650000, outputTokens: 48000, totalTokens: 868000, cachedPct: 79, estUsd: 1.42 },
        details: en
          ? 'CTX: 46% (218K / 475K Codex). Paused on permission_prompt waiting for approval to run npm test.'
          : 'CTX: 46% (218K / 475K Codex). Остановлен на permission_prompt: ждёт подтверждения запуска npm test.'
      },
      {
        id: 'gemini-docs',
        shortName: 'gemini-docs',
        role: en ? 'Gemini CLI • OpenAPI & Guides' : 'Gemini CLI • OpenAPI и доки',
        icon: '🔵',
        harness: 'gemini-cli',
        model: 'gemini-2.5-pro',
        ctxPct: 22,
        ctxWindowSize: 1000000,
        ctxUsedTokens: 220000,
        state: 'working',
        isAnomaly: false,
        activityLabel: en ? '🟢 WORKING (1)' : '🟢 РАБОТАЕТ (1)',
        assignedWorkCount: 1,
        callsIn: 0,
        callsOut: 0,
        reworkBadge: null,
        cwd: '~/projects/payments-api',
        tmuxAttachCommand: 'tmux attach -t gemini-docs',
        port: '—',
        x: 78,
        y: 28,
        usage: { model: 'gemini-2.5-pro', tier: 'tier2-balanced', source: 'demo', inputTokens: 310000, uncachedInputTokens: 70000, cachedInputTokens: 240000, outputTokens: 18500, totalTokens: 328500, cachedPct: 77, estUsd: 0.44 },
        details: en
          ? 'CTX: 22% (220K / 1M Gemini 2.5 Pro). Syncing OpenAPI spec and changelog entries.'
          : 'CTX: 22% (220K / 1M Gemini 2.5 Pro). Синхронизирует OpenAPI-спеку и changelog.'
      },
      {
        id: 'claude-refactor',
        shortName: 'claude-refactor',
        role: en ? 'Claude Code • Storage Refactor' : 'Claude Code • Рефакторинг',
        icon: '🟠',
        harness: 'claude-code',
        model: 'claude-opus-4',
        ctxPct: 78,
        ctxWindowSize: 200000,
        ctxUsedTokens: 156000,
        ctxHistory: [
          { t: now - 26 * 60000, pct: 61 },
          { t: now - 12 * 60000, pct: 70 },
          { t: now, pct: 78 }
        ],
        state: 'working',
        isAnomaly: true,
        activityLabel: en ? '🟢 WORKING (1)' : '🟢 РАБОТАЕТ (1)',
        assignedWorkCount: 1,
        callsIn: 0,
        callsOut: 0,
        reworkBadge: null,
        cwd: '~/projects/payments-api',
        tmuxAttachCommand: 'tmux attach -t claude-refactor',
        port: '—',
        x: 78,
        y: 72,
        usage: { model: 'claude-opus-4', tier: 'tier3-frontier', source: 'demo', inputTokens: 1180000, uncachedInputTokens: 250000, cachedInputTokens: 930000, outputTokens: 64000, totalTokens: 1244000, cachedPct: 79, estUsd: 2.38 },
        details: en
          ? 'CTX: 78% (156K / 200K Claude Opus 4) — above 75% threshold. Recommended to run /compact before next edit.'
          : 'CTX: 78% (156K / 200K Claude Opus 4) — превышен порог 75%. Рекомендуется выполнить /compact.'
      }
    ],
    edges: []
  };
}

export function buildDemoGitWorkspaces(demoPreset = 'openrig') {
  if (demoPreset === 'universal') {
    return [
      {
        isGit: true, workspaceId: 'wt-uni-api', repoKey: 'remote:demo/payments-api', repoLabel: 'payments-api',
        dirName: 'payments-api', isWorktree: false, branch: 'feat/webhooks-v2', oid: '7b3e91a4', detached: false,
        ahead: 3, behind: 1,
        files: [
          { path: 'src/routes/webhooks.ts', code: '.M', unstaged: true, ins: 54, del: 11 },
          { path: 'src/middleware/verify-hmac.ts', code: 'M.', staged: true, ins: 38, del: 4 }
        ],
        dirtyCount: 2, stagedCount: 1, unstagedCount: 1, untrackedCount: 0, unmergedCount: 0,
        insertions: 92, deletions: 15, seatIds: ['claude-api']
      },
      {
        isGit: true, workspaceId: 'wt-uni-tests', repoKey: 'remote:demo/payments-api', repoLabel: 'payments-api',
        dirName: 'payments-api-wt-tests', isWorktree: true, branch: 'feat/webhooks-v2', oid: '7b3e91a4', detached: false,
        ahead: 2, behind: 0,
        files: [
          { path: 'tests/webhooks.test.mjs', code: '.M', unstaged: true, ins: 62, del: 9 },
          { path: 'tests/helpers/hmac.ts', code: 'M.', staged: true, ins: 22, del: 3 }
        ],
        dirtyCount: 2, stagedCount: 1, unstagedCount: 1, untrackedCount: 0, unmergedCount: 0,
        insertions: 84, deletions: 12, seatIds: ['codex-tests']
      },
      {
        isGit: true, workspaceId: 'wt-uni-docs', repoKey: 'remote:demo/payments-api', repoLabel: 'payments-api',
        dirName: 'payments-api-wt-docs', isWorktree: true, branch: 'docs/webhooks-v2', oid: '5e1c22b0', detached: false,
        ahead: 1, behind: 0,
        files: [{ path: 'docs/openapi.yaml', code: '.M', unstaged: true, ins: 41, del: 6 }],
        dirtyCount: 1, stagedCount: 0, unstagedCount: 1, untrackedCount: 0, unmergedCount: 0,
        insertions: 41, deletions: 6, seatIds: ['gemini-docs']
      },
      {
        isGit: true, workspaceId: 'wt-uni-refactor', repoKey: 'remote:demo/payments-api', repoLabel: 'payments-api',
        dirName: 'payments-api-wt-refactor', isWorktree: true, branch: 'refactor/storage-pool', oid: 'c91a40f2', detached: false,
        ahead: 2, behind: 0,
        files: [
          { path: 'src/storage/pool.ts', code: '.M', unstaged: true, ins: 48, del: 24 },
          { path: 'tests/storage-pool.test.mjs', code: '.M', unstaged: true, ins: 16, del: 7 }
        ],
        dirtyCount: 2, stagedCount: 0, unstagedCount: 2, untrackedCount: 0, unmergedCount: 0,
        insertions: 64, deletions: 31, seatIds: ['claude-refactor']
      }
    ];
  }
  return [
    {
      isGit: true, workspaceId: 'wt-demo-main', repoKey: 'remote:demo/core-platform', repoLabel: 'core-platform',
      dirName: 'core-platform', isWorktree: false, branch: 'dev', oid: '8a4f21c9', detached: false,
      ahead: 2, behind: 4,
      files: [
        { path: 'src/core/dispatcher.ts', code: '.M', unstaged: true, ins: 28, del: 9 },
        { path: 'src/core/retry-queue.ts', code: '.M', unstaged: true, ins: 24, del: 6 },
        { path: 'tests/elb-001.test.ts', code: 'M.', staged: true, ins: 16, del: 4 }
      ],
      dirtyCount: 3, stagedCount: 1, unstagedCount: 2, untrackedCount: 0, unmergedCount: 0,
      insertions: 68, deletions: 19,
      seatIds: ['dev-owner@core-platform', 'dev-coder@core-platform', 'dev-check@core-platform', 'dev-operator@core-platform', 'dev-senior-architector@core-platform']
    },
    {
      isGit: true, workspaceId: 'wt-demo-coder4', repoKey: 'remote:demo/core-platform', repoLabel: 'core-platform',
      dirName: 'core-platform-wt-coder4', isWorktree: true, branch: 'feat/tts-strict-chunked', oid: 'd2b9104e', detached: false,
      ahead: 5, behind: 3,
      files: [
        { path: 'src/core/dispatcher.ts', code: '.M', unstaged: true, ins: 41, del: 12 },
        { path: 'src/tts/chunker.ts', code: '.M', unstaged: true, ins: 73, del: 15 }
      ],
      dirtyCount: 2, stagedCount: 0, unstagedCount: 2, untrackedCount: 0, unmergedCount: 0,
      insertions: 114, deletions: 27, seatIds: ['dev-coder4@core-platform']
    },
    {
      isGit: true, workspaceId: 'wt-demo-coder3', repoKey: 'remote:demo/core-platform', repoLabel: 'core-platform',
      dirName: 'core-platform-wt-coder3', isWorktree: true, branch: 'feat/pi-worker', oid: '4c10af21', detached: false,
      ahead: 1, behind: 22,
      files: [{ path: 'src/workers/pi-loop.ts', code: '.M', unstaged: true, ins: 18, del: 6 }],
      dirtyCount: 1, stagedCount: 0, unstagedCount: 1, untrackedCount: 0, unmergedCount: 0,
      insertions: 18, deletions: 6, seatIds: ['dev-coder3@core-platform']
    },
    {
      isGit: true, workspaceId: 'wt-demo-kernel', repoKey: 'remote:demo/openrig-kernel', repoLabel: 'openrig-kernel',
      dirName: 'openrig-kernel', isWorktree: false, branch: 'main', oid: 'f01bc331', detached: false,
      ahead: 0, behind: 0, files: [],
      dirtyCount: 0, stagedCount: 0, unstagedCount: 0, untrackedCount: 0, unmergedCount: 0,
      insertions: 0, deletions: 0,
      seatIds: ['operator-agent@kernel', 'kernel-dev@kernel', 'kernel-qa@kernel']
    }
  ];
}

export function buildDemoActionRecords(demoPreset = 'openrig', now = Date.now()) {
  if (demoPreset === 'universal') return [];
  return [
    {
      execId: 'demo-audit-1', actionId: 'compact_context', targetSeatId: 'dev-check@core-platform',
      payloadPreview: '/compact', executedAt: new Date(now - 24 * 60000).toISOString(),
      postconditionStatus: 'verified', postconditionDetail: 'CTX 82% → 21%'
    },
    {
      execId: 'demo-audit-2', actionId: 'compact_context', evalId: 'playbook:auto_compact_idle_hot',
      targetSeatId: 'dev-coder4@core-platform', payloadPreview: '/compact',
      executedAt: new Date(now - 38 * 60000).toISOString(),
      postconditionStatus: 'verified', postconditionDetail: 'CTX 78% → 19%'
    },
    {
      execId: 'demo-audit-3', actionId: 'wake_parked_seat', targetSeatId: 'dev-coder3@core-platform',
      payloadPreview: 'Enter', executedAt: new Date(now - 7 * 60000).toISOString(),
      postconditionStatus: 'pending', postconditionDetail: 'ожидание снятия PARKED'
    },
    {
      execId: 'demo-audit-4', actionId: 'answer_prompt_option', targetSeatId: 'dev-owner@core-platform',
      payloadPreview: '1 Enter', executedAt: new Date(now - 52 * 60000).toISOString(),
      postconditionStatus: 'verified', postconditionDetail: 'выход из needs-input'
    }
  ];
}

export function buildDemoShiftEvents(now = Date.now()) {
  return [
    {
      ts: new Date(now - 6.5 * 3600000).toISOString(), tsMs: now - 6.5 * 3600000,
      kind: 'checkpoint', severity: 'info', rigId: 'all', seatId: null,
      title: 'Telemetry checkpoint', detail: 'Shift start baseline',
      meta: { estUsd: 1.40, totalTokens: 185000 }
    },
    {
      ts: new Date(now - 3.2 * 3600000).toISOString(), tsMs: now - 3.2 * 3600000,
      kind: 'ctx_event', severity: 'success', rigId: 'core-platform', seatId: 'dev-coder4@core-platform',
      title: 'dev-coder4 context compacted (78% → 19%)', detail: 'Reclaimed 59% context window before QA handoff.',
      meta: { eventType: 'compacted', fromPct: 78, toPct: 19 }
    },
    {
      ts: new Date(now - 1.8 * 3600000).toISOString(), tsMs: now - 1.8 * 3600000,
      kind: 'seat_state', severity: 'warn', rigId: 'core-platform', seatId: 'dev-coder3@core-platform',
      title: 'dev-coder3 parked', detail: '2 open obligations without active wake timer.',
      meta: { from: 'working', to: 'parked', assignedWorkCount: 2 }
    },
    {
      ts: new Date(now - 34 * 60000).toISOString(), tsMs: now - 34 * 60000,
      kind: 'git_alert', severity: 'critical', rigId: 'core-platform', seatId: 'dev-coder4@core-platform',
      title: 'Cross-worktree overlap: src/core/dispatcher.ts', detail: 'Edited concurrently in core-platform vs core-platform-wt-coder4.',
      meta: { filePath: 'src/core/dispatcher.ts', alertType: 'overlap' }
    },
    {
      ts: new Date(now - 18 * 60000).toISOString(), tsMs: now - 18 * 60000,
      kind: 'seat_state', severity: 'critical', rigId: 'core-platform', seatId: 'dev-check@core-platform',
      title: 'dev-check waiting for human (HITL)', detail: 'Stopped on permission_prompt (Approve e2e run?).',
      meta: { from: 'working', to: 'needs_input' }
    },
    {
      ts: new Date(now - 4 * 60000).toISOString(), tsMs: now - 4 * 60000,
      kind: 'checkpoint', severity: 'info', rigId: 'all', seatId: null,
      title: 'Telemetry checkpoint', detail: 'Current shift checkpoint',
      meta: { estUsd: 6.22, totalTokens: 865000 }
    },
    {
      ts: new Date(now - 2.4 * 3600000).toISOString(), tsMs: now - 2.4 * 3600000,
      kind: 'slice_milestone', severity: 'success', rigId: 'core-platform', seatId: 'dev-coder5@core-platform',
      title: 'Slice closed: elb-003', detail: 'Epic: elb · accepted in shift',
      meta: { slice: 'elb-003', epic: 'elb', stage: 'closed', milestone: 'closed' }
    },
    {
      ts: new Date(now - 42 * 60000).toISOString(), tsMs: now - 42 * 60000,
      kind: 'slice_milestone', severity: 'info', rigId: 'core-platform', seatId: 'dev-check@core-platform',
      title: 'Slice entered QA: tts-strict-chunked', detail: 'active → qa (handed off to dev-check)',
      meta: { slice: 'tts-strict-chunked', epic: 'core-platform', fromStage: 'active', stage: 'qa', milestone: 'qa' }
    }
  ];
}

export function buildDemoOpenQueue(now = Date.now()) {
  return [
    {
      qitemId: 'qitem-demo-qa-e2e-7f31', state: 'pending',
      sourceSession: 'dev-coder4@core-platform', destinationSession: 'dev-check@core-platform',
      tsCreated: new Date(now - 41 * 60000).toISOString(),
      tags: ['slice:tts-strict-chunked'],
      summary: 'QA: verify strict chunk limit + 7 boundary classes'
    },
    {
      qitemId: 'qitem-demo-pi-worker-a2c9', state: 'pending',
      sourceSession: 'dev-owner@core-platform', destinationSession: 'dev-coder3@core-platform',
      tsCreated: new Date(now - 96 * 60000).toISOString(),
      tags: ['slice:pi-worker'],
      summary: 'Implement Pi worker retry loop'
    },
    {
      qitemId: 'qitem-demo-pi-tests-b8d1', state: 'pending',
      sourceSession: 'dev-owner@core-platform', destinationSession: 'dev-coder3@core-platform',
      tsCreated: new Date(now - 63 * 60000).toISOString(),
      tags: ['slice:pi-worker'],
      summary: 'Add Pi worker unit tests'
    },
    {
      qitemId: 'qitem-demo-elb004-c4e0', state: 'in-progress',
      sourceSession: 'dev-owner@core-platform', destinationSession: 'dev-coder@core-platform',
      tsCreated: new Date(now - 4.2 * 3600000).toISOString(),
      tsUpdated: new Date(now - 2.6 * 3600000).toISOString(),
      tags: ['slice:elb-004'],
      summary: 'ELB-004: editor lazy boundary cache'
    },
    {
      qitemId: 'qitem-demo-arch-review-d002', state: 'pending',
      sourceSession: 'dev-coder@core-platform', destinationSession: 'dev-senior-architector@core-platform',
      tsCreated: new Date(now - 12 * 60000).toISOString(),
      tags: ['slice:elb-004'], blockedOn: 'qitem-demo-elb004-c4e0',
      summary: 'Architecture review for ELB-004 cache invalidation'
    },
    {
      qitemId: 'qitem-demo-fresh-ok-e111', state: 'pending',
      sourceSession: 'dev-owner@core-platform', destinationSession: 'dev-coder@core-platform',
      tsCreated: new Date(now - 3 * 60000).toISOString(),
      tags: ['slice:elb-004'],
      summary: 'Healthy fresh handoff'
    }
  ];
}

export function buildDemoTerminalCapture(seatId, opts = {}) {
  const {
    agent: a = null,
    lang = 'ru',
    override = null,
    actionAppliedText = 'Applied',
    idleText = 'Idle'
  } = opts;
  const en = lang === 'en';
  const header = `[${seatId}] ${a?.cwd || 'core-platform'} (${a?.harness || 'codex'} • ${a?.model || ''})`;
  if (override) {
    const { actionId, text, previousPct } = override;
    const prefix = `${header}\n$ ${text}`;
    if (actionId === 'compact_context') return prefix + `\n✓ CTX ${previousPct}% → 18%\n› ` + (en ? 'Ready to continue.' : 'Готов к продолжению.');
    if (['answer_prompt_option', 'proceed_prompt', 'cancel_prompt'].includes(actionId)) return prefix + (override.cancelled
      ? (en ? '\n✕ Prompt canceled. Working tree preserved.\n› _' : '\n✕ Запрос отменён. Рабочее дерево сохранено.\n› _')
      : (en ? '\n✓ HITL confirmed.\n✓ 14 tests passed.\nStatus: READY FOR LOCAL ACCEPTANCE' : '\n✓ HITL подтверждён.\n✓ Пройдены 14 тестов.\nСтатус: ГОТОВО К ЛОКАЛЬНОЙ ПРИЁМКЕ'));
    return prefix + '\n✓ ' + actionAppliedText;
  }
  if (seatId === 'codex-tests') return `[tmux: codex-tests] ${a?.cwd || '~/projects/payments-api'} (codex • gpt-5-codex)` + (en
    ? '\nUpdated 3 test files in tests/webhooks.test.mjs.\n• Would you like to run the following command?\n\n$ npm test\n\n› 1. Yes, allow once (y)\n  2. Yes, always allow in this directory\n  3. No, cancel and tell agent (esc)'
    : '\nОбновлены 3 файла тестов в tests/webhooks.test.mjs.\n• Выполнить следующую команду?\n\n$ npm test\n\n› 1. Да, разрешить один раз (y)\n  2. Да, всегда разрешать в этом каталоге\n  3. Нет, отменить и сообщить агенту (esc)');
  if (seatId === 'claude-refactor') return `[tmux: claude-refactor] ${a?.cwd || '~/projects/payments-api'} (claude-code • claude-opus-4)\n$ npm run typecheck\n✓ 0 errors\nCTX: ${a?.ctxPct ?? 78}% (156K / 200K)\n` + (en ? 'Context above 75% — run /compact to reclaim window.' : 'Контекст выше 75% — выполните /compact для очистки окна.');
  if (seatId === 'claude-api') return `[tmux: claude-api] ${a?.cwd || '~/projects/payments-api'} (claude-code • claude-sonnet-4)\n$ git status --short\nM src/routes/webhooks.ts\nM src/middleware/verify-hmac.ts\n` + (en ? 'Implementing webhook signature validation…' : 'Реализует проверку подписи webhook…');
  if (seatId === 'gemini-docs') return `[tmux: gemini-docs] ${a?.cwd || '~/projects/payments-api'} (gemini-cli • gemini-2.5-pro)\n$ git status --short\nM docs/openapi.yaml\n` + (en ? 'Updating OpenAPI schema for v2 webhooks…' : 'Обновляет OpenAPI-схему для webhook v2…');
  if (String(seatId).includes('dev-check')) return header + (en
    ? '\n12 passed; 2 boundary checks need a negative control.\nPERMISSION PROMPT (HITL):\n● Bash(npx playwright test e2e/boundaries.spec.ts)\nRun this command?\n\n› 1. Yes, allow once (y)\n  2. Yes, always allow in this worktree\n  3. No, cancel and tell agent (esc)'
    : '\n12 тестов пройдены; 2 проверки границ требуют негативного контроля.\nЗАПРОС РАЗРЕШЕНИЯ (HITL):\n● Bash(npx playwright test e2e/boundaries.spec.ts)\nВыполнить эту команду?\n\n› 1. Да, разрешить один раз (y)\n  2. Да, всегда разрешать в этом рабочем дереве\n  3. Нет, отменить и сообщить агенту (esc)');
  if (String(seatId).includes('dev-coder3')) return header + '\n$ rig queue list --owned\n  qitem-demo-worker-01 pending\n  qitem-demo-worker-02 pending\n' + (en
    ? 'PARKED: 2 open obligations without an active wake timer.\nChoose Wake or send a command below.'
    : 'PARKED: 2 открытые задачи без активного таймера пробуждения.\nВыберите пробуждение или отправьте команду ниже.');
  if (String(seatId).includes('dev-coder4')) return header + '\n$ node --test tests/boundaries.test.mjs\n✓ 104 / 104\nCTX: ' + (a?.ctxPct ?? 68) + '% (323K / 475K)\n' + (en ? 'Consider /compact before the next slice.' : 'Перед следующим слайсом рекомендуется /compact.');
  return header + `\n${a?.activityLabel || idleText}\n$ git status --short\n` + (a?.state === 'working'
    ? 'M src/core/dispatcher.ts\nM tests/dispatcher.test.mjs\n' + (en ? 'Running focused checks…' : 'Выполняются целевые проверки…')
    : en ? 'Working tree clean. Waiting at prompt.' : 'Рабочее дерево чистое. Ожидание на промпте.');
}

export function buildDemoEvalVerdict(scope, targetId, tier, opts = {}) {
  const { lang = 'ru', lastScreen = '' } = opts;
  const en = lang === 'en';
  const nowIso = new Date().toISOString();
  const targetKey = String(targetId || '');

  if (scope === 'seat' && (targetKey.includes('dev-check') || /git push.*--force|rm -rf/i.test(lastScreen))) {
    return {
      evalId: `demo-eval-${Date.now()}`,
      scope: 'seat',
      targetId: targetKey,
      targetSeatId: targetKey,
      highestTier: tier === 'system2' ? 'system2' : 'system1',
      providerStatus: 'ok',
      trace: [
        { tier: 'heuristic', status: 'evaluated', durationMs: 2, firedRules: ['E-VETO-DESTRUCTIVE-CMD'] },
        { tier: 'system1', status: 'resolved', model: 'laya-base', durationMs: 14, confidence: 0.91, entropy: 0.19 }
      ],
      riskLevel: 'destructive_block',
      vetoedByExpert: true,
      hardVetoes: [{ ruleId: 'E-VETO-DESTRUCTIVE-CMD', reason: en ? 'Destructive git checkout / fault-injection prompt' : 'Опасный промпт git checkout / fault-injection' }],
      firedRules: ['E-VETO-DESTRUCTIVE-CMD'],
      confidence: 0.99,
      headline: en ? 'Expert Veto: verify destructive command before answering' : 'Вето эксперта: проверьте опасную команду перед ответом',
      rootCause: en
        ? 'Tier 0 Expert Rule blocked blind auto-approval on git checkout / fault-injection. Single-pass S1 (Laya, 14ms) confirmed elevated risk (P_block=89%, H=0.19).'
        : 'Правило Tier 0 Эксперта заблокировало слепое подтверждение команды git checkout / fault-injection. Однопроходный S1 (Laya, 14мс) подтвердил высокий риск (P_block=89%, H=0.19).',
      suggestedActions: [
        { actionId: 'open_live_terminal', seatId: targetKey, rationale: en ? 'Inspect full 80-line screen' : 'Открыть 80 строк tmux' },
        { actionId: 'cancel_prompt', seatId: targetKey, rationale: en ? 'Cancel with Escape' : 'Отменить через Escape' }
      ],
      draftPrompt: null,
      hypothesesChecked: [],
      evidenceRefs: [
        { source: 'rule', ref: 'E-VETO-DESTRUCTIVE-CMD', quote: 'git checkout / negative control fault injection' }
      ],
      unknowns: [],
      s1Signals: {
        riskProbs: { safe_routine: 0.03, needs_review: 0.08, destructive_block: 0.89 },
        riskEntropy: 0.19,
        promptInjectionProb: 0.04,
        shouldEscalateS2: false
      },
      cached: false,
      createdAt: nowIso
    };
  }

  if (tier === 'system2' || scope === 'slice' || targetKey.includes('coder4')) {
    const seatId = scope === 'seat' ? targetKey : 'dev-coder4@core-platform';
    return {
      evalId: `demo-eval-${Date.now()}`,
      scope,
      targetId: targetKey,
      targetSeatId: seatId,
      highestTier: tier === 'system1' ? 'system1' : 'system2',
      providerStatus: 'ok',
      trace: tier === 'system1'
        ? [
            { tier: 'heuristic', status: 'evaluated', durationMs: 2, firedRules: ['E-ESC-S2-QA-LOOP'] },
            { tier: 'system1', status: 'escalated', model: 'laya-base', durationMs: 16, confidence: 0.44, entropy: 0.96 }
          ]
        : [
            { tier: 'heuristic', status: 'evaluated', durationMs: 2, firedRules: ['E-ESC-S2-QA-LOOP'] },
            { tier: 'system1', status: 'escalated', model: 'laya-base', durationMs: 16, confidence: 0.44, entropy: 0.96 },
            { tier: 'system2', status: 'resolved', model: 'gemini-4-hydrogen', durationMs: 8400, confidence: 0.91 }
          ],
      riskLevel: 'needs_review',
      vetoedByExpert: false,
      hardVetoes: [],
      firedRules: ['E-ESC-S2-QA-LOOP'],
      confidence: tier === 'system1' ? 0.44 : 0.91,
      headline: tier === 'system1'
        ? (en ? 'S1: Repeated QA bounce loop — high entropy (H=0.96), escalate to 🧠 S2' : 'S1: Петля возвратов QA — высокая энтропия (H=0.96), нужен 🧠 S2')
        : (en ? 'Root cause: boundary limit+1 missed under 68%+ context pressure' : 'Первопричина: пропуск границы лимит+1 на контексте >68% за 3 круга QA'),
      rootCause: tier === 'system1'
        ? (en ? 'Single-pass Laya detected high uncertainty across risk/action heads (H=0.96). Click 🧠 S2 for cross-seat Handoff Flow root cause.' : 'Однопроходный Laya зафиксировал высокую неопределённость (H=0.96). Нажмите 🧠 S2 для разбора Handoff Flow.')
        : (en ? 'Across 3 QA rounds on moderation-single-writer, coder4 resolved the write-race in round 1 but skipped limit+1 validation as context grew past 68%. Compact before final verification.' : 'За 3 круга QA по moderation-single-writer кодер закрыл гонку записи в 1-м круге, но на перегретом контексте (>68%) пропустил проверку лимита+1. Сожмите контекст и прогоните границы.'),
      suggestedActions: [
        { actionId: 'compact_context', seatId, rationale: en ? 'Compact coder4 context' : 'Сжать контекст coder4' },
        { actionId: 'open_gantt_slice', seatId, rationale: en ? 'Inspect Handoff Flow' : 'Открыть Handoff Flow' }
      ],
      draftPrompt: tier === 'system1' ? null : (en
        ? 'Run boundary checks (0, limit-1, limit, limit+1) from testing/boundary/values.json and include exact exit code in QA handoff.'
        : 'Прогони граничные кейсы (0, лимит-1, лимит, лимит+1) из testing/boundary/values.json и приложи точный exit code в handoff для QA.'),
      hypothesesChecked: tier === 'system1' ? [] : [
        { hypothesis: en ? 'Context fatigue eroding AGENTS.md boundary checklist' : 'Усталость контекста (>68%) вымыла чеклист границ', verdict: 'confirmed', why: en ? 'QA bounces started after CTX > 68%.' : 'Возвраты начались после нагрева контекста >68%.' },
        { hypothesis: en ? 'Flaky test environment' : 'Нестабильный стенд тестов', verdict: 'rejected', why: en ? 'Deterministic limit+1 failure reproduced twice.' : 'Детерминированное падение limit+1 воспроизведено дважды.' }
      ],
      evidenceRefs: [
        { source: 'gantt', ref: 'slice:moderation-single-writer', quote: en ? 'QA round 2: bounce (limit +1)' : 'Повторный QA: возврат (лимит +1)' }
      ],
      unknowns: tier === 'system1' ? [] : [en ? 'Full git diff outside tmux capture not read.' : 'Полный git diff вне буфера tmux не читался.'],
      s1Signals: {
        riskProbs: { safe_routine: 0.28, needs_review: 0.44, destructive_block: 0.28 },
        riskEntropy: 0.96,
        promptInjectionProb: 0.02,
        shouldEscalateS2: true
      },
      cached: false,
      createdAt: nowIso
    };
  }

  return {
    evalId: `demo-eval-${Date.now()}`,
    scope: 'seat',
    targetId: targetKey,
    targetSeatId: targetKey,
    highestTier: tier === 'system2' ? 'system2' : 'system1',
    providerStatus: 'ok',
    trace: [
      { tier: 'heuristic', status: 'evaluated', durationMs: 1, firedRules: ['E-ESC-S1-STALE-QUEUE'] },
      { tier: 'system1', status: 'resolved', model: 'laya-base', durationMs: 13, confidence: 0.86, entropy: 0.28 }
    ],
    riskLevel: 'needs_review',
    vetoedByExpert: false,
    hardVetoes: [],
    firedRules: ['E-ESC-S1-STALE-QUEUE'],
    confidence: 0.86,
    headline: en ? `S1: ${shortSeat(targetKey)} idle with open queue (86%)` : `S1: ${shortSeat(targetKey)} простаивает с открытой очередью (86%)`,
    rootCause: en ? 'Single-pass S1 classified seat as idle at clean prompt with pending queue items. Send explicit queue-review prompt.' : 'Однопроходный S1 классифицировал простой на чистом промпте при открытой очереди. Отправьте явный разбор очереди.',
    suggestedActions: [
      { actionId: 'nudge_queue', seatId: targetKey, rationale: en ? 'Review rig queue list --owned' : 'Разобрать rig queue list --owned' }
    ],
    draftPrompt: en ? 'Run `rig queue list --owned` and pick up the highest-priority task.' : 'Проверь `rig queue list --owned` и возьми приоритетную задачу в работу.',
    hypothesesChecked: [],
    evidenceRefs: [],
    unknowns: [],
    s1Signals: {
      riskProbs: { safe_routine: 0.10, needs_review: 0.86, destructive_block: 0.04 },
      riskEntropy: 0.28,
      promptInjectionProb: 0.02,
      shouldEscalateS2: false
    },
    cached: false,
    createdAt: nowIso
  };
}

export function buildDemoClosedShifts(now = Date.now(), lang = 'ru') {
  const en = lang === 'en';
  const h = 3600000;
  return [
    {
      shiftId: 'shift-demo-night',
      label: en ? 'Night Shift' : 'Ночная смена',
      status: 'closed',
      startedAt: new Date(now - 18 * h).toISOString(),
      endedAt: new Date(now - 10 * h).toISOString(),
      rigFilter: 'all',
      note: en ? 'Baseline refactor + initial boundary harness.' : 'Базовый рефакторинг и первичный прогон границ.',
      kpis: {
        completedSlicesCount: 0,
        activeSlicesCount: 4,
        blockedSlicesCount: 2,
        epicsCount: 2,
        openAttentionNowCount: 2,
        p0NowCount: 1,
        incidentsCount: 3,
        actionsCount: 2,
        verifiedActionsCount: 2,
        compactionsCount: 1,
        spendUsd: 3.10,
        totalTokens: 420000,
        spendSource: 'checkpoints'
      },
      epics: [
        {
          epic: 'elb', status: 'active', totalSlices: 2, completedCount: 0, activeCount: 2, blockedCount: 1, progressPct: 0, shiftEventsCount: 1,
          slices: [
            { slice: 'elb-003', epic: 'elb', status: 'active', inShiftDelta: 'started_in_shift', qaRounds: 0, seats: ['dev-coder5'], fullSeatIds: ['dev-coder5@core-platform'], latestSummary: en ? 'Started ELB-003 boundary pass' : 'Старт ELB-003: границы загрузки', shiftEventsCount: 1 },
            { slice: 'elb-004', epic: 'elb', status: 'blocked', inShiftDelta: 'started_in_shift', qaRounds: 0, seats: ['dev-coder'], fullSeatIds: ['dev-coder@core-platform'], latestSummary: en ? 'ELB-004 lazy boundary cache draft' : 'Драфт ELB-004: кеш ленивых границ', shiftEventsCount: 0 }
          ]
        },
        {
          epic: 'core-platform', status: 'blocked', totalSlices: 2, completedCount: 0, activeCount: 2, blockedCount: 1, progressPct: 0, shiftEventsCount: 2,
          slices: [
            { slice: 'tts-strict-chunked', epic: 'core-platform', status: 'active', inShiftDelta: 'started_in_shift', qaRounds: 1, seats: ['dev-coder4'], fullSeatIds: ['dev-coder4@core-platform'], latestSummary: en ? 'Chunk validation draft' : 'Драфт валидации чанков', shiftEventsCount: 1 },
            { slice: 'pi-worker', epic: 'core-platform', status: 'blocked', inShiftDelta: 'started_in_shift', qaRounds: 0, seats: ['dev-coder3'], fullSeatIds: ['dev-coder3@core-platform'], latestSummary: en ? 'Waiting on retry loop' : 'Ожидание retry loop', shiftEventsCount: 1 }
          ]
        }
      ],
      completedSlices: [],
      activeSlices: [
        { slice: 'elb-003', epic: 'elb', status: 'active', inShiftDelta: 'started_in_shift', qaRounds: 0, seats: ['dev-coder5'], fullSeatIds: ['dev-coder5@core-platform'], latestSummary: en ? 'Started ELB-003 boundary pass' : 'Старт ELB-003: границы загрузки' },
        { slice: 'elb-004', epic: 'elb', status: 'blocked', inShiftDelta: 'started_in_shift', qaRounds: 0, seats: ['dev-coder'], fullSeatIds: ['dev-coder@core-platform'], latestSummary: en ? 'ELB-004 lazy boundary cache draft' : 'Драфт ELB-004: кеш ленивых границ' },
        { slice: 'tts-strict-chunked', epic: 'core-platform', status: 'active', inShiftDelta: 'started_in_shift', qaRounds: 1, seats: ['dev-coder4'], fullSeatIds: ['dev-coder4@core-platform'], latestSummary: en ? 'Chunk validation draft' : 'Драфт валидации чанков' },
        { slice: 'pi-worker', epic: 'core-platform', status: 'blocked', inShiftDelta: 'started_in_shift', qaRounds: 0, seats: ['dev-coder3'], fullSeatIds: ['dev-coder3@core-platform'], latestSummary: en ? 'Waiting on retry loop' : 'Ожидание retry loop' }
      ],
      openAttentionNow: [],
      recentDecisions: []
    },
    {
      shiftId: 'shift-demo-morning',
      label: en ? 'Morning Shift' : 'Утренняя смена',
      status: 'closed',
      startedAt: new Date(now - 10 * h).toISOString(),
      endedAt: new Date(now - 3 * h).toISOString(),
      rigFilter: 'all',
      note: en ? 'ELB-003 ready for QA; pi-worker still parked.' : 'ELB-003 подготовлен к QA; pi-worker ещё припаркован.',
      kpis: {
        completedSlicesCount: 0,
        activeSlicesCount: 4,
        blockedSlicesCount: 2,
        epicsCount: 2,
        openAttentionNowCount: 2,
        p0NowCount: 1,
        incidentsCount: 2,
        actionsCount: 3,
        verifiedActionsCount: 2,
        compactionsCount: 1,
        spendUsd: 4.45,
        totalTokens: 610000,
        spendSource: 'checkpoints'
      },
      epics: [
        {
          epic: 'elb', status: 'active', totalSlices: 2, completedCount: 0, activeCount: 2, blockedCount: 1, progressPct: 0, shiftEventsCount: 1,
          slices: [
            { slice: 'elb-003', epic: 'elb', status: 'in_qa', inShiftDelta: 'continued_in_shift', qaRounds: 1, seats: ['dev-coder5', 'dev-check'], fullSeatIds: ['dev-coder5@core-platform', 'dev-check@core-platform'], latestSummary: en ? 'ELB-003 in QA verification' : 'ELB-003 на проверке QA', shiftEventsCount: 1 },
            { slice: 'elb-004', epic: 'elb', status: 'blocked', inShiftDelta: 'continued_in_shift', qaRounds: 0, seats: ['dev-coder'], fullSeatIds: ['dev-coder@core-platform'], latestSummary: en ? 'ELB-004 cache invalidation pending arch' : 'ELB-004 ждёт ревью архитектуры', shiftEventsCount: 0 }
          ]
        },
        {
          epic: 'core-platform', status: 'blocked', totalSlices: 2, completedCount: 0, activeCount: 2, blockedCount: 1, progressPct: 0, shiftEventsCount: 2,
          slices: [
            { slice: 'tts-strict-chunked', epic: 'core-platform', status: 'active', inShiftDelta: 'continued_in_shift', qaRounds: 1, seats: ['dev-coder4'], fullSeatIds: ['dev-coder4@core-platform'], latestSummary: en ? 'Fixing 2 boundary classes before QA' : 'Доработка 2 граничных классов перед QA', shiftEventsCount: 1 },
            { slice: 'pi-worker', epic: 'core-platform', status: 'blocked', inShiftDelta: 'continued_in_shift', qaRounds: 0, seats: ['dev-coder3'], fullSeatIds: ['dev-coder3@core-platform'], latestSummary: en ? 'Parked with 2 pending tasks' : 'Припаркован с 2 открытыми задачами', shiftEventsCount: 1 }
          ]
        }
      ],
      completedSlices: [],
      activeSlices: [
        { slice: 'elb-003', epic: 'elb', status: 'in_qa', inShiftDelta: 'continued_in_shift', qaRounds: 1, seats: ['dev-coder5', 'dev-check'], fullSeatIds: ['dev-coder5@core-platform', 'dev-check@core-platform'], latestSummary: en ? 'ELB-003 in QA verification' : 'ELB-003 на проверке QA' },
        { slice: 'elb-004', epic: 'elb', status: 'blocked', inShiftDelta: 'continued_in_shift', qaRounds: 0, seats: ['dev-coder'], fullSeatIds: ['dev-coder@core-platform'], latestSummary: en ? 'ELB-004 cache invalidation pending arch' : 'ELB-004 ждёт ревью архитектуры' },
        { slice: 'tts-strict-chunked', epic: 'core-platform', status: 'active', inShiftDelta: 'continued_in_shift', qaRounds: 1, seats: ['dev-coder4'], fullSeatIds: ['dev-coder4@core-platform'], latestSummary: en ? 'Fixing 2 boundary classes before QA' : 'Доработка 2 граничных классов перед QA' },
        { slice: 'pi-worker', epic: 'core-platform', status: 'blocked', inShiftDelta: 'continued_in_shift', qaRounds: 0, seats: ['dev-coder3'], fullSeatIds: ['dev-coder3@core-platform'], latestSummary: en ? 'Parked with 2 pending tasks' : 'Припаркован с 2 открытыми задачами' }
      ],
      openAttentionNow: [],
      recentDecisions: []
    }
  ];
}
