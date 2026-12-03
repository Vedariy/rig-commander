import { getLiveHitlOptions, getHitlPromptPresentation } from '../domain/prompt-parser.js';

export const CONTEXT_COMPACT_READY_PCT = 50;
export const CONTEXT_WARN_PCT = 65;
export const CONTEXT_CRIT_PCT = 75;

export function getSeatTriageSignal(seat) {
  if (seat.state === 'urgent') return { kind: 'input', priority: 0 };
  if (seat.shellExited) return { kind: 'shell', priority: 0.4 };
  if (typeof seat.ctxPct === 'number' && seat.ctxPct >= CONTEXT_WARN_PCT) {
    return { kind: 'context', priority: seat.ctxPct >= CONTEXT_CRIT_PCT ? 0.9 : 1.4 };
  }
  return null;
}

export function buildSeatRelaunchCommand(seatId, reason = 'shell exited') {
  const safeSeat = String(seatId || '').trim();
  const safeReason = String(reason || 'relaunch').replace(/["\\]/g, '').trim() || 'relaunch';
  return `rig seat launch ${safeSeat} --fresh --stop --reason "${safeReason}"`;
}

export function isPiHarness(seat) {
  if (!seat) return false;
  const harness = String(seat.harness || seat.runtime || '').toLowerCase().trim();
  const model = String(seat.model || '').toLowerCase().trim();
  if (harness) {
    return harness === 'pi' || /(?:^|[^a-z])pi(?:[^a-z]|$)/.test(harness) || harness.includes('deepseek');
  }
  if (model) {
    return model.includes('deepseek');
  }
  return false;
}

export function isDevinHarness(seat) {
  if (!seat) return false;
  const harness = String(seat.harness || seat.runtime || seat.detectedHarness || '').toLowerCase().trim();
  const model = String(seat.model || '').toLowerCase().trim();
  return harness.includes('devin') || /\bswe-\d/i.test(model);
}

function buildSeatContext(seat, screenText = '') {
  const id = String((seat && seat.id) || '');
  const harness = String((seat && (seat.harness || seat.runtime || seat.detectedHarness)) || '').toLowerCase();
  const isPi = isPiHarness(seat);
  const isDevin = isDevinHarness(seat);
  const isClaude = harness.includes('claude');
  const isCodex = harness.includes('codex');
  const isAgy = harness.includes('terminal') || harness.includes('agy') || harness.includes('antigravity') || harness.includes('gemini');
  const isDisconnected = Boolean(
    seat && (seat.operationalState === 'disconnected' || seat.hasLivePane === false)
  );
  const isReadOnlySwarm = Boolean(
    seat && seat.capabilities && (seat.capabilities.canSendKeys === false || seat.capabilities.readOnlyBoard === true)
  );
  const canWriteBack = !isDisconnected && !isReadOnlySwarm;
  const parsedOptions = getLiveHitlOptions(screenText);
  const hasParsedOptions = parsedOptions.length >= 2;
  const presentation = hasParsedOptions ? getHitlPromptPresentation(screenText) : null;
  const scopeControl = presentation && presentation.scopeControl ? presentation.scopeControl : null;
  const isUrgent = Boolean(seat && seat.state === 'urgent');
  const isWorking = Boolean(seat && seat.state === 'working');
  const ctxPct = seat && typeof seat.ctxPct === 'number' ? seat.ctxPct : null;
  const isCompactReady = ctxPct !== null && ctxPct >= CONTEXT_COMPACT_READY_PCT;
  const isHotCtx = ctxPct !== null && ctxPct >= CONTEXT_WARN_PCT;
  const isCritCtx = ctxPct !== null && ctxPct >= CONTEXT_CRIT_PCT;
  const isParked = Boolean(
    seat && ((seat.parkedData && seat.parkedData.parked) || String(seat.activityLabel || '').includes('PARKED'))
  );
  const isShellExited = Boolean(seat && seat.shellExited);
  return {
    seat,
    id,
    harness,
    isPi,
    isDevin,
    isClaude,
    isCodex,
    isAgy,
    isDisconnected,
    isReadOnlySwarm,
    canWriteBack,
    parsedOptions,
    hasParsedOptions,
    scopeControl,
    isUrgent,
    isWorking,
    ctxPct,
    isCompactReady,
    isHotCtx,
    isCritCtx,
    isParked,
    isShellExited
  };
}

/**
 * Canonical declarative Action Registry (Operational Ontology v2.3).
 * Every write-back or navigation action declares its own precondition, transport,
 * reversibility, and UI descriptor so all UI surfaces stay 100% consistent.
 */
export const NUDGE_QUEUE_PROMPTS = {
  ru: 'Проверь открытую очередь (`rig queue list --owned`): возьми актуальные задачи в работу, а устаревшие или служебные stuck-sweep/HELD закрой.',
  en: 'Check your open queue (`rig queue list --owned`): pick up active tasks or close stale/duplicate stuck-sweep and HELD items.'
};

export function buildNudgeQueueAction(seatId, lang = 'ru', overrides = {}) {
  const id = String(seatId || '').trim();
  const isEn = String(lang || '').toLowerCase() === 'en';
  return {
    id: 'nudge_queue',
    transport: 'tmux_raw',
    seatId: id,
    payload: overrides.payload || (isEn ? NUDGE_QUEUE_PROMPTS.en : NUDGE_QUEUE_PROMPTS.ru),
    label: overrides.label || (isEn ? '📨 Process queue' : '📨 Разобрать очередь'),
    title: overrides.title || (isEn
      ? `Send explicit queue-review prompt (rig queue list --owned) to ${id}`
      : `Отправить явный промпт разбора очереди (rig queue list --owned) в ${id}`),
    tone: overrides.tone || 'proceed'
  };
}
export function buildAdjustPromptScopeAction(seatId, direction = 'prev', lang = 'ru') {
  const id = String(seatId || '').trim();
  const isNext = direction === 'next' || direction === 'Right';
  const isEn = String(lang || '').toLowerCase() === 'en';
  return {
    id: 'adjust_prompt_scope',
    transport: 'tmux_key',
    reversibility: 'fully_reversible',
    seatId: id,
    payload: isNext ? 'Right' : 'Left',
    label: isNext ? (isEn ? 'Wider →' : 'Шире →') : (isEn ? '← Narrower' : '← Уже'),
    title: isEn
      ? 'Step permission scope in terminal before confirming (← / →)'
      : 'Переключить область разрешения в терминале перед подтверждением (← / →)',
    tone: 'default'
  };
}
export const ACTION_DEFINITIONS = [
  {
    id: 'proceed_prompt',
    transport: 'tmux_key',
    reversibility: 'manual_undo',
    precondition: (ctx) => ctx.isUrgent && !ctx.hasParsedOptions && !ctx.isPi,
    buildDescriptor: (ctx) => ({
      id: 'proceed_prompt',
      transport: 'tmux_key',
      seatId: ctx.id,
      payload: '1 Enter',
      label: '✅ 1 (Proceed)',
      title: 'Подтвердить вариант 1 в терминале',
      tone: 'proceed'
    })
  },
  {
    id: 'confirm_yes',
    transport: 'tmux_key',
    reversibility: 'manual_undo',
    precondition: (ctx) => ctx.isUrgent && !ctx.hasParsedOptions,
    buildDescriptor: (ctx) => ({
      id: 'confirm_yes',
      transport: 'tmux_key',
      seatId: ctx.id,
      payload: 'y Enter',
      label: 'y (Yes)',
      title: 'Отправить y + Enter в терминал',
      tone: 'default'
    })
  },
  {
    id: 'cancel_prompt',
    transport: 'tmux_key',
    reversibility: 'fully_reversible',
    precondition: (ctx) => ctx.isUrgent || ctx.hasParsedOptions,
    buildDescriptor: (ctx) => ({
      id: 'cancel_prompt',
      transport: 'tmux_key',
      seatId: ctx.id,
      payload: 'Escape',
      label: '❌ Esc',
      title: 'Отменить интерактивный запрос (Escape)',
      tone: 'cancel'
    })
  },
  {
    id: 'interrupt_execution',
    transport: 'tmux_key',
    reversibility: 'manual_undo',
    precondition: (ctx) => ctx.isWorking || ctx.isUrgent,
    buildDescriptor: (ctx) => ({
      id: 'interrupt_execution',
      transport: 'tmux_key',
      seatId: ctx.id,
      payload: 'C-c',
      label: '🛑 Ctrl+C',
      title: 'Прервать текущую операцию (Ctrl+C)',
      tone: 'default'
    })
  },
  {
    id: 'compact_context',
    transport: 'tmux_raw',
    reversibility: 'checkpointed',
    precondition: (ctx) => ctx.isCompactReady && !ctx.isPi && !ctx.isShellExited,
    buildDescriptor: (ctx) => ({
      id: 'compact_context',
      transport: 'tmux_raw',
      seatId: ctx.id,
      payload: '/compact',
      ctxPct: ctx.ctxPct,
      label: `⚡ /compact (${ctx.ctxPct}%)`,
      title: `Контекст ${ctx.ctxPct}% — запустить сжатие сессии`,
      tone: ctx.isCritCtx ? 'critical' : (ctx.isHotCtx ? 'warn' : 'default')
    })
  },
  {
    id: 'copy_restart_seat',
    transport: 'clipboard',
    reversibility: 'checkpointed',
    precondition: (ctx) => ctx.isHotCtx && ctx.isPi,
    buildDescriptor: (ctx) => {
      const cmd = buildSeatRelaunchCommand(ctx.id, 'context rotation');
      return {
        id: 'copy_restart_seat',
        transport: 'clipboard',
        seatId: ctx.id,
        payload: cmd,
        label: `🔄 Ротация (${ctx.ctxPct}%)`,
        title: `Харнес Pi не поддерживает /compact — скопировать ${cmd}`,
        tone: ctx.isCritCtx ? 'critical' : 'warn'
      };
    }
  },
  {
    id: 'wake_parked_seat',
    transport: 'tmux_key',
    reversibility: 'fully_reversible',
    precondition: (ctx) => ctx.isParked && !ctx.isShellExited && !ctx.isUrgent && !ctx.hasParsedOptions,
    buildDescriptor: (ctx) => ({
      id: 'wake_parked_seat',
      transport: 'tmux_key',
      seatId: ctx.id,
      payload: 'Enter',
      label: '⚡ Разбудить (Enter)',
      title: 'Отправить Enter в запаркованное сиденье',
      tone: 'warn'
    })
  },
  {
    id: 'copy_restart_shell',
    transport: 'resilience_modal',
    reversibility: 'checkpointed',
    precondition: (ctx) => ctx.isShellExited,
    buildDescriptor: (ctx) => {
      const cmd = buildSeatRelaunchCommand(ctx.id, 'shell exited');
      return {
        id: 'copy_restart_shell',
        transport: 'resilience_modal',
        seatId: ctx.id,
        payload: cmd,
        label: '🔄 Restart (shell)',
        title: `Агент вышел в shell — перезапустить: ${cmd}`,
        tone: 'warn'
      };
    }
  }
];

/**
 * Returns only the contextual actions justified by the seat's current state.
 * For a healthy idle seat (ctxPct < 65, not urgent/working/parked), returns [].
 */
export function getSeatContextualActions(seat, screenText = '') {
  if (!seat || !seat.id) return [];
  const ctx = buildSeatContext(seat, screenText);
  if (!ctx.canWriteBack) return [];
  const actions = [];
  for (const def of ACTION_DEFINITIONS) {
    if (def.precondition(ctx)) {
      actions.push(def.buildDescriptor(ctx));
    }
  }
  return actions;
}

/**
 * Returns manual harness slash/key commands shown inside the collapsed disclosure drawer.
 */
export function getManualHarnessActions(seat) {
  if (!seat || !seat.id) return [];
  const ctx = buildSeatContext(seat, '');
  if (!ctx.canWriteBack || ctx.isShellExited) return [];
  const id = ctx.id;
  if (ctx.isPi) {
    return [
      { id: 'manual_enter', transport: 'tmux_key', seatId: id, payload: 'Enter', label: '⏎ Enter', tone: 'default' }
    ];
  }
  if (ctx.isDevin) {
    return [
      { id: 'manual_compact', transport: 'tmux_raw', seatId: id, payload: '/compact', ctxPct: ctx.ctxPct, label: '⚡ /compact', tone: 'default' },
      { id: 'manual_enter', transport: 'tmux_key', seatId: id, payload: 'Enter', label: '⏎ Enter', tone: 'default' }
    ];
  }
  if (ctx.isClaude) {
    return [
      { id: 'manual_compact', transport: 'tmux_raw', seatId: id, payload: '/compact', ctxPct: ctx.ctxPct, label: '⚡ /compact', tone: 'default' },
      { id: 'manual_clear', transport: 'tmux_raw', seatId: id, payload: '/clear', label: '🧹 /clear', tone: 'default' },
      { id: 'manual_cost', transport: 'tmux_raw', seatId: id, payload: '/cost', label: '💰 /cost', tone: 'default' },
      { id: 'manual_enter', transport: 'tmux_key', seatId: id, payload: 'Enter', label: '⏎ Enter', tone: 'default' }
    ];
  }
  if (ctx.isAgy) {
    return [
      { id: 'manual_compact', transport: 'tmux_raw', seatId: id, payload: '/compact', ctxPct: ctx.ctxPct, label: '⚡ /compact', tone: 'default' },
      { id: 'manual_effort', transport: 'tmux_raw', seatId: id, payload: '/effort high', label: '⚙️ /effort', tone: 'default' },
      { id: 'manual_enter', transport: 'tmux_key', seatId: id, payload: 'Enter', label: '⏎ Enter', tone: 'default' }
    ];
  }
  return [
    { id: 'manual_compact', transport: 'tmux_raw', seatId: id, payload: '/compact', ctxPct: ctx.ctxPct, label: '⚡ /compact', tone: 'default' },
    { id: 'manual_new', transport: 'tmux_raw', seatId: id, payload: '/new', label: '🆕 /new', tone: 'default' },
    { id: 'manual_enter', transport: 'tmux_key', seatId: id, payload: 'Enter', label: '⏎ Enter', tone: 'default' }
  ];
}

/**
 * Maps a FleetIntelligence actionPlan into a canonical Ontology Action descriptor,
 * enforcing the Pi harness guard consistently across Triage Strip and Fleet Advisor.
 */
export function resolveActionFromFinding(actionPlan, seat = null, lang = '') {
  if (!actionPlan) return null;
  const effectiveLang = lang || actionPlan.lang || '';
  const isEn = effectiveLang === 'en';
  const seatId = actionPlan.seatTarget || (seat && seat.id) || '';
  const targetSeat = seat || (seatId ? { id: seatId, harness: '' } : null);

  if (actionPlan.kind === 'open_hygiene_crash_cart') {
    return {
      id: 'open_hygiene_plan',
      transport: 'hygiene_modal',
      seatId: '',
      payload: '',
      label: actionPlan.label || '🩺 Hygiene Plan',
      title: 'Открыть план очистки очереди и логов / Open Control-Plane Hygiene Plan',
      tone: 'warn'
    };
  }

  if (actionPlan.kind === 'compact_seat' && seatId) {
    if (isPiHarness(targetSeat)) {
      const cmd = buildSeatRelaunchCommand(seatId, 'context rotation');
      return {
        id: 'copy_restart_seat',
        transport: 'clipboard',
        seatId,
        payload: cmd,
        label: actionPlan.label || '🔄 Ротация Pi',
        title: `Харнес Pi не поддерживает /compact — скопировать ${cmd}`,
        tone: 'warn'
      };
    }
    return {
      id: 'compact_context',
      transport: 'tmux_raw',
      seatId,
      payload: '/compact',
      label: actionPlan.label || '⚡ /compact',
      title: `Отправить /compact в ${seatId}`,
      tone: 'proceed'
    };
  }

  if (actionPlan.kind === 'open_modal' && seatId) {
    return {
      id: 'open_live_terminal',
      transport: 'modal_terminal',
      seatId,
      payload: '',
      label: actionPlan.label || '📺 Экран',
      title: actionPlan.commandPreview || `Открыть живой экран tmux для ${seatId}`,
      tone: 'proceed'
    };
  }

  if (actionPlan.kind === 'wake_seat' && seatId) {
    if (targetSeat && targetSeat.state === 'urgent') {
      return {
        id: 'open_live_terminal',
        transport: 'modal_terminal',
        seatId,
        payload: '',
        label: actionPlan.label || '🚨 Ответить на запрос (HITL)',
        title: actionPlan.commandPreview || `Узел ждёт HITL — открыть живой экран ${seatId} вместо слепого Enter`,
        tone: 'proceed'
      };
    }
    if (targetSeat && targetSeat.shellExited) {
      const cmd = buildSeatRelaunchCommand(seatId, 'shell exited');
      return {
        id: 'copy_restart_shell',
        transport: 'resilience_modal',
        seatId,
        payload: cmd,
        label: '🔄 Restart (shell)',
        title: `Агент вышел в shell — открыть план перезапуска: ${cmd}`,
        tone: 'warn'
      };
    }
    return {
      id: 'wake_parked_seat',
      transport: 'tmux_key',
      seatId,
      payload: 'Enter',
      label: actionPlan.label || '⚡ Разбудить (Enter)',
      title: actionPlan.commandPreview || `Отправить Enter в запаркованное сиденье ${seatId}`,
      tone: 'warn'
    };
  }

  if (actionPlan.kind === 'nudge_queue' && seatId) {
    if (targetSeat && targetSeat.shellExited) {
      const cmd = buildSeatRelaunchCommand(seatId, 'shell exited');
      return {
        id: 'copy_restart_shell',
        transport: 'resilience_modal',
        seatId,
        payload: cmd,
        label: '🔄 Restart (shell)',
        title: `Агент вышел в shell — открыть план перезапуска: ${cmd}`,
        tone: 'warn'
      };
    }
    return buildNudgeQueueAction(seatId, actionPlan.lang || 'ru', {
      label: actionPlan.label,
      title: actionPlan.commandPreview
    });
  }

  if (actionPlan.kind === 'open_git_diff' && seatId) {
    const file = String(actionPlan.file || '').trim();
    return {
      id: 'open_git_diff',
      transport: 'git_diff',
      seatId,
      payload: file,
      label: actionPlan.label || '📄 Diff',
      title: file ? `Открыть git diff для ${file} (${seatId})` : `Открыть git diff для ${seatId}`,
      tone: 'proceed'
    };
  }

  if (actionPlan.kind === 'open_gantt_slice') {
    const slice = (actionPlan.params && actionPlan.params.slice) || '';
    const defaultLbl = isEn ? '📊 Inspect on Gantt' : '📊 Разобрать на Ганте';
    const cleanLbl = effectiveLang && (actionPlan.label === '📊 Разобрать на Ганте' || actionPlan.label === '📊 Inspect on Gantt')
      ? defaultLbl
      : (actionPlan.label || defaultLbl);
    return {
      id: 'open_gantt_slice',
      transport: 'gantt_slice',
      seatId,
      payload: slice,
      label: cleanLbl,
      title: slice
        ? (isEn ? `Open slice ${slice} on Task Gantt` : `Открыть слайс ${slice} на Ганте задач`)
        : (isEn ? 'Open Task Gantt' : 'Открыть Гант задач'),
      tone: 'proceed'
    };
  }

  if (actionPlan.kind === 'open_shift_digest') {
    const epic = (actionPlan.params && actionPlan.params.epic) || '';
    const defaultLbl = isEn ? '🌅 Open Shift Digest' : '🌅 Открыть Сводку смены';
    const cleanLbl = effectiveLang && (actionPlan.label === '🌅 Открыть Сводку смены' || actionPlan.label === '🌅 Open Shift Digest')
      ? defaultLbl
      : (actionPlan.label || defaultLbl);
    return {
      id: 'open_shift_digest',
      transport: 'shift_digest',
      seatId,
      payload: epic,
      label: cleanLbl,
      title: epic
        ? (isEn ? `Open Shift Digest for epic ${epic}` : `Открыть Сводку смены по эпику ${epic}`)
        : (isEn ? 'Open Shift Digest' : 'Открыть Сводку смены'),
      tone: 'proceed'
    };
  }

  if (actionPlan.kind === 'select_seat' && seatId) {
    return {
      id: 'focus_seat',
      transport: 'select_seat',
      seatId,
      payload: '',
      label: actionPlan.label || '🔍 Осмотреть',
      title: actionPlan.commandPreview || `Перейти к инспектору ${seatId}`,
      tone: 'default'
    };
  }

  if (!actionPlan.commandPreview && seatId) {
    return {
      id: 'focus_seat',
      transport: 'select_seat',
      seatId,
      payload: '',
      label: actionPlan.label || '🔍 Осмотреть',
      title: `Перейти к инспектору ${seatId}`,
      tone: 'default'
    };
  }

  return {
    id: 'copy_command',
    transport: 'clipboard',
    seatId,
    payload: actionPlan.commandPreview || '',
    label: actionPlan.label || '⚡ Применить',
    title: actionPlan.commandPreview || 'Скопировать команду в буфер обмена',
    tone: 'proceed'
  };
}
