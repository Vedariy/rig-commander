// RigCommander Demo Snapshot & Static Fixtures (Agents, Edges, Slice Lanes, Envelopes).
// Domain helpers (getContextThermal, computeBurn, formatTokensShort, parseInteractivePromptOptions,
// getAgentAudioProfile, GANTT_LONG_WAIT_MS, ganttChainColor, ganttRoleRank) are loaded from /assets/domain/index.js.

// Demo snapshot aligned with canonical Operational Ontology v2.0 (overwritten automatically when live daemon responds)
const AGENTS = [
  {
    id: 'operator-agent@kernel',
    shortName: 'kernel-operator',
    role: 'Диспетчер ядра OpenRig',
    icon: '🛰️',
    harness: 'codex',
    model: 'gpt-5-codex',
    ctxPct: 14,
    ctxWindowSize: 475000,
    ctxUsedTokens: 66500,
    state: 'idle',
    isAnomaly: false,
    activityLabel: '🔵 IDLE',
    callsIn: 20, callsOut: 24,
    reworkBadge: null,
    cwd: '~/.openrig/workspace',
    port: '—',
    x: 11, y: 14,
    usage: { model: 'gpt-5-codex', tier: 'tier3-frontier', source: 'demo', inputTokens: 185000, uncachedInputTokens: 32000, cachedInputTokens: 153000, outputTokens: 9400, totalTokens: 194400, cachedPct: 83, estUsd: 0.28 },
    details: 'Глобальный оператор ядра OpenRig.'
  },
  {
    id: 'kernel-dev@kernel',
    shortName: 'kernel-dev',
    role: 'Кодер ядра • Auth Guard',
    icon: '⚙️',
    harness: 'claude-code',
    model: 'claude-sonnet-4',
    ctxPct: 38,
    ctxWindowSize: 200000,
    ctxUsedTokens: 76000,
    state: 'working',
    isAnomaly: false,
    activityLabel: '🟢 WORKING (1)',
    assignedWorkCount: 1,
    callsIn: 8, callsOut: 6,
    reworkBadge: null,
    cwd: 'kernel/auth-guard',
    port: '—',
    x: 78, y: 24,
    usage: { model: 'claude-sonnet-4', tier: 'tier2-balanced', source: 'demo', inputTokens: 410000, uncachedInputTokens: 82000, cachedInputTokens: 328000, outputTokens: 24000, totalTokens: 434000, cachedPct: 80, estUsd: 0.74 },
    details: 'CTX: 38% (76K / 200K Claude Sonnet 4). Реализует проверку токенов сессии в kernel/auth-guard.'
  },
  {
    id: 'kernel-qa@kernel',
    shortName: 'kernel-qa',
    role: 'QA ядра • Security Audit',
    icon: '🧪',
    harness: 'gemini-cli',
    model: 'gemini-2.5-pro',
    ctxPct: 29,
    ctxWindowSize: 1000000,
    ctxUsedTokens: 290000,
    state: 'working',
    isAnomaly: false,
    activityLabel: '🟢 WORKING (1)',
    assignedWorkCount: 1,
    callsIn: 6, callsOut: 4,
    reworkBadge: null,
    cwd: 'kernel/auth-guard',
    port: '—',
    x: 78, y: 58,
    usage: { model: 'gemini-2.5-pro', tier: 'tier2-balanced', source: 'demo', inputTokens: 290000, uncachedInputTokens: 61000, cachedInputTokens: 229000, outputTokens: 16000, totalTokens: 306000, cachedPct: 79, estUsd: 0.39 },
    details: 'CTX: 29% (290K / 1M Gemini 2.5 Pro). Гоняет негативные тесты CSRF и Origin-проверок в @kernel.'
  },
  {
    id: 'dev-operator@core-platform',
    shortName: 'dev-operator',
    role: 'Оператор рига • Watchdog 15m',
    icon: '🧭',
    harness: 'codex',
    model: 'gpt-5-codex (medium*)',
    ctxPct: 31,
    ctxWindowSize: 475000,
    ctxUsedTokens: 147250,
    state: 'idle',
    isAnomaly: false,
    activityLabel: '⏳ HELD (1 с wake)',
    callsIn: 15, callsOut: 72,
    reworkBadge: 'CFG EFF: medium*',
    reworkClass: 'chip-rework-good',
    cwd: 'core-platform',
    port: '—',
    x: 89, y: 16,
    usage: { model: 'gpt-5-codex', tier: 'tier3-frontier', source: 'demo', inputTokens: 460000, uncachedInputTokens: 94000, cachedInputTokens: 366000, outputTokens: 21800, totalTokens: 481800, cachedPct: 80, estUsd: 0.72 },
    details: 'CTX: 31% (из 475K окна Codex). Следит за очередью, Watchdog 75% на dev-check и матрицей выбора чекера (S/M/L).'
  },
  {
    id: 'dev-owner@core-platform',
    shortName: 'dev-owner',
    role: 'Архитектор и Оркестратор',
    icon: '🏛️',
    harness: 'codex',
    model: 'gpt-5-codex',
    ctxPct: 48,
    ctxWindowSize: 475000,
    ctxUsedTokens: 228000,
    state: 'working',
    isAnomaly: true,
    activityLabel: '🟢 WORKING (2)',
    assignedWorkCount: 2,
    callsIn: 120, callsOut: 92,
    reworkBadge: '🎯 Принял ELB-001 & 002',
    cwd: 'core-platform',
    port: '4173 / 4176',
    x: 38, y: 22,
    usage: { model: 'gpt-5-codex', tier: 'tier3-frontier', source: 'demo', inputTokens: 1120000, uncachedInputTokens: 210000, cachedInputTokens: 910000, outputTokens: 54000, totalTokens: 1174000, cachedPct: 81, estUsd: 1.74 },
    details: 'CTX: 48% (228K / 475K в текущем Codex-рантайме). Активно координирует слайсы tts-strict-chunked и elb-001.'
  },
  {
    id: 'dev-senior-architector@core-platform',
    shortName: 'dev-senior-architect',
    role: 'Старший Архитектор (Spec & Arch)',
    icon: '📐',
    harness: 'claude-code',
    model: 'claude-sonnet-4',
    ctxPct: 26,
    ctxWindowSize: 200000,
    ctxUsedTokens: 52000,
    state: 'idle',
    isAnomaly: false,
    activityLabel: '🔵 IDLE',
    callsIn: 14, callsOut: 11,
    reworkBadge: '📐 Spec & ADR',
    reworkClass: 'chip-rework-good',
    cwd: 'core-platform',
    port: '—',
    x: 68, y: 12,
    usage: { model: 'claude-sonnet-4', tier: 'tier2-balanced', source: 'demo', inputTokens: 540000, uncachedInputTokens: 112000, cachedInputTokens: 428000, outputTokens: 34200, totalTokens: 574200, cachedPct: 79, estUsd: 0.98 },
    details: 'CTX: 26% (52K / 200K Claude Sonnet 4). Старший архитектор: постановки задач (docs/tasks), ADR архитектурных решений и валидация спецификаций.'
  },
  {
    id: 'dev-coder@core-platform',
    shortName: 'dev-coder',
    role: 'Основной кодер (Main Copy)',
    icon: '💻',
    harness: 'claude-code',
    model: 'claude-sonnet-4',
    ctxPct: 24,
    ctxWindowSize: 200000,
    ctxUsedTokens: 48000,
    state: 'working',
    isAnomaly: true,
    activityLabel: '🟢 WORKING (1)',
    assignedWorkCount: 1,
    callsIn: 25, callsOut: 14,
    returnCount: 2,
    reworkAvg: 1.8,
    firstPassPct: '55%',
    reworkHistory: [1, 2, 2, 1, 2],
    reworkBadge: '🪃 Avg: 1.8 кр (Норма)',
    reworkClass: 'chip-rework-good',
    cwd: 'core-platform',
    port: '4173 / 5199',
    x: 16, y: 55,
    usage: { model: 'claude-sonnet-4', tier: 'tier1-fast', source: 'demo', inputTokens: 690000, uncachedInputTokens: 140000, cachedInputTokens: 550000, outputTokens: 48500, totalTokens: 738500, cachedPct: 80, estUsd: 0.24 },
    details: 'CTX: 24% (из 200K окна Claude). Пишет фикс по слайсу ELB-001 и прогоняет unit-тесты.'
  },
  {
    id: 'dev-coder3@core-platform',
    shortName: 'dev-coder3',
    role: 'Кодер 3 (Изолированный исполнитель)',
    icon: '🔧',
    harness: 'claude-code',
    model: 'claude-opus-4',
    ctxPct: null,
    ctxWindowSize: null,
    state: 'waiting',
    isAnomaly: true,
    parkedData: { parked: true, openCount: 2, heldCount: 0, reason: 'Обязательства без активного wake-таймера' },
    parkedReason: 'Обязательства без активного wake-таймера',
    activityLabel: '🟠 PARKED (2)',
    assignedWorkCount: 2,
    callsIn: 10, callsOut: 12,
    returnCount: 2,
    reworkAvg: 2.3,
    firstPassPct: '33%',
    reworkHistory: [2, 4, 2],
    reworkBadge: '🪃 Avg: 2.3 кр',
    reworkClass: 'chip-rework-warn',
    cwd: 'core-platform-coder3',
    port: '4174 / 5200',
    x: 32, y: 44,
    details: 'Остановлен с 2 открытыми обязательствами в очереди без активного wake-таймера (требует внимания оператора).'
  },
  {
    id: 'dev-coder4@core-platform',
    shortName: 'dev-coder4',
    role: 'Кодер 4 (Parallel Worktree)',
    icon: '💻',
    harness: 'codex',
    model: 'gpt-5-codex',
    ctxPct: 68,
    ctxWindowSize: 475000,
    ctxUsedTokens: 323000,
    ctxHistory: [
      { t: Date.now() - 28 * 60000, pct: 52 },
      { t: Date.now() - 14 * 60000, pct: 61 },
      { t: Date.now(), pct: 68 }
    ],
    state: 'working',
    isAnomaly: true,
    activityLabel: '🟢 WORKING (1)',
    assignedWorkCount: 1,
    callsIn: 56, callsOut: 27,
    returnCount: 4,
    reworkAvg: 2.1,
    firstPassPct: '44%',
    reworkHistory: [2, 4, 3, 2, 1, 1],
    reworkBadge: '🪃 Avg: 2.1 кр',
    reworkClass: 'chip-rework-warn',
    cwd: 'core-platform-coder4',
    port: '4175 / 5201',
    x: 61, y: 52,
    usage: { model: 'gpt-5-codex', tier: 'tier3-frontier', source: 'demo', inputTokens: 1380000, uncachedInputTokens: 310000, cachedInputTokens: 1070000, outputTokens: 67200, totalTokens: 1447200, cachedPct: 78, estUsd: 2.26 },
    details: 'CTX: 68% (из 475K окна Codex). Активно дорабатывает tts-strict-chunked (d81fa52) перед повторной передачей в QA.'
  },
  {
    id: 'dev-coder5@core-platform',
    shortName: 'dev-coder5 (AGY)',
    role: 'Кодер 5 • Terminal Seat (ELB-003)',
    icon: '🚀',
    harness: 'gemini-cli',
    model: 'gemini-2.5-pro',
    ctxPct: null,
    ctxWindowSize: null,
    state: 'idle',
    isAnomaly: false,
    activityLabel: '🔵 IDLE',
    callsIn: 6, callsOut: 4,
    returnCount: 0,
    reworkAvg: 1.0,
    firstPassPct: '100%',
    reworkHistory: [1],
    reworkBadge: '✅ ELB-003 Сдан (d9c8f5d)',
    reworkClass: 'chip-rework-good',
    cwd: 'core-platform',
    port: '—',
    x: 84, y: 46,
    details: 'Terminal-сиденье agy (Gemini 2.5 Pro · medium). Завершил и сдал слайс ELB-003 (d9c8f5d, принят и задеплоен в dev f850705), сейчас ждёт на промпте ">".'
  },
  {
    id: 'dev-check@core-platform',
    shortName: 'dev-check (QA)',
    role: 'Доказательный QA • Проверяющий',
    icon: '🛡️',
    harness: 'codex',
    model: 'gpt-5-codex',
    ctxPct: 79,
    ctxWindowSize: 258400,
    ctxUsedTokens: 204136,
    ctxHistory: [
      { t: Date.now() - 25 * 60000, pct: 64 },
      { t: Date.now() - 10 * 60000, pct: 73 },
      { t: Date.now(), pct: 79 }
    ],
    state: 'urgent',
    isAnomaly: true,
    needsInputCount: 1,
    needsInputReason: 'permission_prompt',
    needsInputCommand: 'npx playwright test e2e/boundaries.spec.ts',
    activityLabel: '🚨 NEEDS INPUT (npx playwright test)',
    assignedWorkCount: 1,
    callsIn: 57, callsOut: 46,
    reworkBadge: '🔥 Watchdog 79% • HITL Ждёт',
    reworkClass: 'chip-rework-warn',
    cwd: 'core-platform',
    port: 'check-pw 4178',
    x: 47, y: 83,
    usage: { model: 'gpt-5-codex', tier: 'tier1-fast', source: 'demo', inputTokens: 890000, uncachedInputTokens: 215000, cachedInputTokens: 675000, outputTokens: 52100, totalTokens: 942100, cachedPct: 76, estUsd: 0.41 },
    details: 'CTX: 79% (204K / 258.4K) — превышен порог 75%. Остановлен на permission_prompt: ждёт подтверждения оператора.'
  }
];

const EDGES = [
  // 1. Top Control Plane -> Owner & Architecture
  {
    from: 'operator-agent@kernel',
    to: 'dev-owner@core-platform',
    calls: 8,
    liveActive: false,
    freqLabel: '8 выз (Kernel ⇄ Owner)',
    slice: 'all',
    color: '#475569',
    marker: 'arr-cyan',
    speed: '1.1s'
  },
  {
    from: 'dev-operator@core-platform',
    to: 'dev-owner@core-platform',
    calls: 66,
    liveActive: false,
    freqLabel: '🧭 66 выз (Watchdog/Ops)',
    slice: 'all',
    color: '#38bdf8',
    marker: 'arr-cyan',
    speed: '1.1s'
  },
  {
    from: 'dev-owner@core-platform',
    to: 'dev-senior-architector@core-platform',
    calls: 1,
    liveActive: false,
    freqLabel: '📐 Arch Sync (Owner ⇄ Senior)',
    slice: 'all',
    color: '#a855f7',
    marker: 'arr-cyan',
    speed: '1.0s'
  },
  // 2. Dispatch: Owner / Operator -> All 4 Coders
  {
    from: 'dev-owner@core-platform',
    to: 'dev-coder@core-platform',
    calls: 25,
    liveActive: true,
    freqLabel: '⚡ 25 выз (Owner → coder • elb-001)',
    slice: 'elb-001',
    color: '#00f0ff',
    marker: 'arr-cyan',
    speed: '1.0s'
  },
  {
    from: 'dev-owner@core-platform',
    to: 'dev-coder3@core-platform',
    calls: 10,
    liveActive: false,
    freqLabel: '10 выз (Owner → coder3)',
    slice: 'editor-load-boundaries',
    color: '#475569',
    marker: 'arr-cyan',
    speed: '1.05s'
  },
  {
    from: 'dev-owner@core-platform',
    to: 'dev-coder4@core-platform',
    calls: 56,
    liveActive: true,
    freqLabel: '⚡ 56 выз (Owner → coder4 • active)',
    slice: 'tts-strict-chunked',
    color: '#00ff9d',
    marker: 'arr-emerald',
    speed: '0.85s'
  },
  {
    from: 'dev-operator@core-platform',
    to: 'dev-coder5@core-platform',
    calls: 6,
    liveActive: false,
    freqLabel: '6 выз (Ops → coder5)',
    slice: 'elb-003',
    color: '#475569',
    marker: 'arr-cyan',
    speed: '0.8s'
  },
  // 3. QA Handoff: All 4 Coders -> dev-check (QA)
  {
    from: 'dev-coder@core-platform',
    to: 'dev-check@core-platform',
    calls: 14,
    liveActive: false,
    freqLabel: '14 выз (coder → QA)',
    slice: 'elb-001',
    color: '#475569',
    marker: 'arr-cyan',
    speed: '1.1s'
  },
  {
    from: 'dev-coder3@core-platform',
    to: 'dev-check@core-platform',
    calls: 12,
    liveActive: false,
    freqLabel: '12 выз (coder3 → QA)',
    slice: 'editor-load-boundaries',
    color: '#475569',
    marker: 'arr-cyan',
    speed: '1.15s'
  },
  {
    from: 'dev-coder4@core-platform',
    to: 'dev-check@core-platform',
    calls: 27,
    liveActive: true,
    freqLabel: '⏳ 27 выз (coder4 → QA)',
    slice: 'tts-strict-chunked',
    color: '#f59e0b',
    marker: 'arr-amber',
    speed: '1.05s'
  },
  {
    from: 'dev-coder5@core-platform',
    to: 'dev-check@core-platform',
    calls: 4,
    liveActive: false,
    freqLabel: '4 выз (coder5 → QA)',
    slice: 'elb-003',
    color: '#475569',
    marker: 'arr-cyan',
    speed: '1.2s'
  },
  // 4. QA Verdict Highway: dev-check (QA) -> dev-owner
  {
    from: 'dev-check@core-platform',
    to: 'dev-owner@core-platform',
    calls: 46,
    liveActive: true,
    freqLabel: '🚨 46 выз (QA → Owner HITL Ждёт)',
    slice: 'all',
    color: '#ff0055',
    marker: 'arr-crimson',
    speed: '0.75s'
  },
  // 5. Second Active Project Cluster (@kernel): kernel-dev -> kernel-qa
  {
    from: 'kernel-dev@kernel',
    to: 'kernel-qa@kernel',
    calls: 6,
    liveActive: true,
    freqLabel: '📨 6 выз (kernel-dev → kernel-qa)',
    slice: 'auth-guard',
    color: '#38bdf8',
    marker: 'arr-cyan',
    speed: '1.15s'
  }
];

let LIVE_QITEMS = [
  {
    id: 'push-dev-f850705',
    state: 'deployed → origin/dev',
    color: '#00ff9d',
    from: '🏛️ dev-owner',
    to: '🚀 origin/dev',
    slice: 'slice:push-dev (f850705)',
    summary: '21:42 MSK: git push baf4d7e..f850705 (13 коммитов deployed: strict-chunked, alert-voice-mark, ELB-001..003)'
  },
  {
    id: 'qitem-20261104180357-e6731419',
    state: 'deployed (d9c8f5d)',
    color: '#00ff9d',
    from: '🚀 dev-coder5 (AGY)',
    to: '🏛️ dev-owner',
    slice: 'slice:ELB-003 (d9c8f5d)',
    summary: 'ELB-003: независимая QA + 24/24 owner-widgets.spec.ts, 1277 unit, 99 e2e зелёные; принят и задеплоен'
  },
  {
    id: 'qitem-20261104163507-20bcf00e',
    state: 'deployed (0158ecc)',
    color: '#00ff9d',
    from: '🛡️ dev-check',
    to: '🏛️ dev-owner',
    slice: 'slice:ELB-001 & ELB-002',
    summary: 'ELB-001 (0158ecc) + ELB-002 (51444e8): приняты и выкачены в origin/dev; открытых строк в очереди: 0'
  }
];

let RECENT_DECISIONS = [
  {
    time: '21:42 MSK',
    slice: 'push-dev',
    decision: 'git pull --rebase + git push: baf4d7e..f850705 dev→origin/dev (13 коммитов deployed)',
    reason: 'Owner авторизовал штатный цикл; pre-push acceptance gate зелёный',
    outcome: 'Деплой на dev выполнен'
  },
  {
    time: '21:24 MSK',
    slice: 'ELB-003',
    decision: 'Принять код d9c8f5d и приёмку f850705 + 24/24 owner-widgets.spec.ts',
    reason: '1277 unit, 99 e2e, lint/tsc/DEV/PRD зелёные; acceptance match',
    outcome: 'Принято и вошло в push-dev'
  },
  {
    time: '19:41 MSK',
    slice: 'ELB-001',
    decision: 'Принять локально код 0158ecc и приёмку cea5886 с ADR-0010',
    reason: 'Независимая QA закрыла обе гонки, 1253 unit и 98 PRD e2e зелёные',
    outcome: 'Вошло в push-dev'
  },
  {
    time: '19:41 MSK',
    slice: 'ELB-002',
    decision: 'Принять локально код 51444e8 и приёмку 846a5b5',
    reason: 'QA 5/5 journey + негативный контроль, owner 2/2 journey и 107 unit',
    outcome: 'Вошло в push-dev'
  },
  {
    time: '19:27 MSK',
    slice: 'tts-strict-chunked',
    decision: 'Принять локально d81fa52 и b7d8f40',
    reason: '104/104 independent probes, mutant 6 red then restored, 216 suite',
    outcome: 'Вошло в push-dev'
  }
];

let SLICES_LANES = [
  {
    id: 'pre-push-e2e-gate',
    name: '🚧 pre-push-e2e-gate',
    coder: '🔧 coder3 • Доработка после QA',
    coderIds: ['dev-coder3@core-platform'],
    turns: 7,
    qaRounds: 2,
    color: '#fbbf24',
    padPx: '8px',
    barPx: '7px',
    currentStage: 3
  },
  {
    id: 'passport-legend-titles',
    name: '🏷️ passport-legend-titles',
    coder: '🧭 dev-operator • Принят локально',
    coderIds: ['dev-operator@core-platform'],
    turns: 4,
    qaRounds: 1,
    color: '#38bdf8',
    padPx: '7px',
    barPx: '5px',
    currentStage: 4
  },
  {
    id: 'docs-commit-guard',
    name: '🛡️ docs-commit-guard',
    coder: '💻 dev-coder • Принят локально (87a74b6)',
    coderIds: ['dev-coder@core-platform'],
    turns: 4,
    qaRounds: 1,
    color: '#38bdf8',
    padPx: '7px',
    barPx: '5px',
    currentStage: 4
  },
  {
    id: 'editor-load-boundaries',
    name: '🚀 editor-load-boundaries (ELB-002/003)',
    coder: '🔧 coder3 / 🚀 coder5 • Deployed → dev',
    coderIds: ['dev-coder3@core-platform', 'dev-coder5@core-platform'],
    turns: 12,
    qaRounds: 2,
    color: '#00ff9d',
    padPx: '9px',
    barPx: '7px',
    currentStage: 5
  },
  {
    id: 'elb-001',
    name: '🎯 elb-001 (preset-late-load)',
    coder: '💻 dev-coder • Deployed → dev',
    coderIds: ['dev-coder@core-platform'],
    turns: 8,
    qaRounds: 1,
    color: '#00ff9d',
    padPx: '7px',
    barPx: '5px',
    currentStage: 5
  },
  {
    id: 'tts-strict-chunked',
    name: '🔊 tts-strict-chunked',
    coder: '⚡ coder4 • Deployed → dev',
    coderIds: ['dev-coder4@core-platform'],
    turns: 15,
    qaRounds: 2,
    color: '#00ff9d',
    padPx: '10px',
    barPx: '8px',
    currentStage: 5
  }
];

const STAGE_NAMES_RU = [
  '1. Spec',
  '2. Код',
  '3. QA',
  '4. Фикс',
  '5. Принят',
  '6. Push'
];
const STAGE_NAMES_EN = [
  '1. Spec',
  '2. Code',
  '3. QA',
  '4. Fix',
  '5. Accepted',
  '6. Push'
];
function getStageNames() {
  return deckLang === 'en' ? STAGE_NAMES_EN : STAGE_NAMES_RU;
}

let selectedAgentId = 'dev-check@core-platform';
let hasPurgedSnapshotSeeds = false;
let LIVE_OPEN_QUEUE = [];
let PAIR_ENVELOPES = {
  'dev-coder3@core-platform <-> dev-owner@core-platform': [
    { id: 'q-elb002-01', from: 'dev-owner@core-platform', to: 'dev-coder3@core-platform', state: 'done', slice: 'editor-load-boundaries', summary: 'Постановка ELB-002: изолировать загрузчик баундов через fallback-фасад', updatedAt: '19:15 MSK' },
    { id: 'q-elb002-02', from: 'dev-coder3@core-platform', to: 'dev-owner@core-platform', state: 'done', slice: 'editor-load-boundaries', summary: 'Сдан драфт ELB-002 (коммит 51444e8), 5/5 e2e-сценариев пройдены', updatedAt: '19:28 MSK' }
  ],
  'dev-coder4@core-platform <-> dev-owner@core-platform': [
    { id: 'q-tts-01', from: 'dev-owner@core-platform', to: 'dev-coder4@core-platform', state: 'done', slice: 'tts-strict-chunked', summary: 'Постановка tts-strict-chunked: буферизация чанков и строгая валидация аудио', updatedAt: '19:10 MSK' },
    { id: 'q-tts-02', from: 'dev-coder4@core-platform', to: 'dev-owner@core-platform', state: 'done', slice: 'tts-strict-chunked', summary: 'Сдан слайс tts-strict-chunked (d81fa52), готов к QA', updatedAt: '19:25 MSK' }
  ],
  'dev-coder@core-platform <-> dev-owner@core-platform': [
    { id: 'q-elb001-01', from: 'dev-owner@core-platform', to: 'dev-coder@core-platform', state: 'done', slice: 'elb-001', summary: 'Постановка ELB-001: рефакторинг границы загрузки редактора', updatedAt: '18:40 MSK' },
    { id: 'q-elb001-02', from: 'dev-coder@core-platform', to: 'dev-owner@core-platform', state: 'done', slice: 'elb-001', summary: 'Сдан слайс ELB-001 (0158ecc), закрыт с 1-го круга QA', updatedAt: '19:02 MSK' }
  ],
  'dev-check@core-platform <-> dev-coder4@core-platform': [
    { id: 'q-qa-01', from: 'dev-coder4@core-platform', to: 'dev-check@core-platform', state: 'done', slice: 'tts-strict-chunked', summary: 'Передача на независимый QA: проверка мутационных тестов и 7 классов границ', updatedAt: '19:26 MSK' },
    { id: 'q-qa-02', from: 'dev-check@core-platform', to: 'dev-coder4@core-platform', state: 'done', slice: 'tts-strict-chunked', summary: 'QA вердикт: PASSED 104/104 probes, мутант 6 подтверждён', updatedAt: '19:32 MSK' }
  ],
  'dev-check@core-platform <-> dev-owner@core-platform': [
    { id: 'q-qao-01', from: 'dev-check@core-platform', to: 'dev-owner@core-platform', state: 'done', slice: 'tts-strict-chunked', summary: 'Приёмка QA: tts-strict-chunked (d81fa52) готов к деплою в dev', updatedAt: '19:33 MSK' }
  ]
};
