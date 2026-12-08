// RigCommander Wait Radar, Decision Stream, Dynamic Agent Merge & Graph Layout Controls.
function shortSeat(id) {
  const raw = String(id || '');
  if (singleRigScope(currentRigFilter)) {
    if (inCurrentRig(raw) && raw.includes('@')) return raw.slice(0, raw.lastIndexOf('@'));
  }
  return raw.replace('@core-platform', '').replace('@kernel', ' (kernel)');
}

function formatRoleForRig(roleText) {
  const raw = String(roleText || '');
  if (singleRigScope(currentRigFilter)) {
    const keys = typeof currentRigFilter === 'string' ? [currentRigFilter] : currentRigFilter.keys;
    return keys.reduce((text, key) => text.split('@' + key).join(''), raw);
  }
  return raw;
}

function formatEnvelopeClock(iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const sameDay = d.toDateString() === new Date().toDateString();
  const loc = deckLang === 'en' ? 'en-US' : 'ru-RU';
  if (sameDay) {
    return d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  }
  return d.toLocaleString(loc, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

function initWidgetHints() {
  const pop = document.getElementById('widgetHintPopover');
  if (!pop) return;
  let activeTarget = null;
  const showFor = (btn) => {
    const key = btn.getAttribute('data-hint-key');
    const text = key ? td(key) : (btn.getAttribute('data-hint-text') || '');
    if (!text) return;
    activeTarget = btn;
    pop.textContent = text;
    pop.classList.add('visible');
    const r = btn.getBoundingClientRect();
    const pw = pop.offsetWidth || 280;
    const ph = pop.offsetHeight || 72;
    const margin = 10;
    let left = r.right - pw;
    if (left < margin) left = Math.min(window.innerWidth - pw - margin, r.left);
    if (left + pw > window.innerWidth - margin) left = window.innerWidth - pw - margin;
    let top = r.bottom + 8;
    if (top + ph > window.innerHeight - margin) {
      top = Math.max(margin, r.top - ph - 8);
    }
    pop.style.left = `${Math.max(margin, Math.round(left))}px`;
    pop.style.top = `${Math.max(margin, Math.round(top))}px`;
  };
  const hide = () => {
    activeTarget = null;
    pop.classList.remove('visible');
  };
  document.addEventListener('mouseover', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.widget-hint') : null;
    if (btn) showFor(btn);
    else if (activeTarget && (!e.target || !activeTarget.contains(e.target))) hide();
  });
  document.addEventListener('focusin', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.widget-hint') : null;
    if (btn) showFor(btn);
  });
  document.addEventListener('focusout', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('widget-hint')) hide();
  });
  document.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.widget-hint') : null;
    if (btn) {
      e.stopPropagation();
      if (activeTarget === btn && pop.classList.contains('visible')) hide();
      else showFor(btn);
    } else if (activeTarget) {
      hide();
    }
  });
}

function ageLabel(iso) {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (!isFinite(mins)) return '';
  if (mins < 60) return `${mins}м`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}ч ${mins % 60}м`;
  return `${Math.floor(h / 24)}д ${h % 24}ч`;
}

function ensureEdge(from, to, calls = 0, slice = 'all', freqLabel = null, color = '#475569') {
  if (!from || !to || from === to) return null;
  const exists = EDGES.find(e => (e.from === from && e.to === to) || (e.from === to && e.to === from));
  if (exists) {
    if (calls > 0) exists.calls = Math.max(exists.calls || 0, calls);
    return exists;
  }
  const newEdge = {
    from: from,
    to: to,
    calls: calls,
    liveActive: false,
    freqLabel: freqLabel || `${calls || 0} выз (${shortSeat(from)} ⇄ ${shortSeat(to)})`,
    slice: slice,
    color: color,
    marker: 'arr-cyan',
    speed: '1.0s'
  };
  EDGES.push(newEdge);
  return newEdge;
}

function ensureDynamicAgent(liveNode) {
  if (!shouldIncludeLiveNode(liveNode)) return null;
  const id = liveNode.canonicalSessionName;

  let agent = AGENTS.find(a => a.id === id);
  if (agent) return agent;

  const en = deckLang === 'en';
  const shortName = id.replace('@core-platform', '').replace('@kernel', ' (kernel)');
  let icon = '🤖';
  let role = liveNode.resolvedSpecName
    ? (en ? `Agent: ${liveNode.resolvedSpecName}` : `Агент: ${liveNode.resolvedSpecName}`)
    : (en ? 'OpenRig Agent' : 'Агент OpenRig');
  let defaultX = 50;
  let defaultY = 44;

  if (id.includes('senior') || id.includes('architector') || id.includes('architect')) {
    icon = '📐';
    role = en ? 'Senior Architect (Spec & Arch)' : 'Старший Архитектор (Spec & Arch)';
    defaultX = 60;
    defaultY = 12;
  } else if (id.includes('owner')) {
    icon = '🏛️';
    role = en ? 'Architect & Orchestrator' : 'Архитектор и Оркестратор';
    defaultX = 36;
    defaultY = 22;
  } else if (id.includes('check') || id.includes('qa')) {
    icon = '🛡️';
    role = en ? 'Evidence QA' : 'Доказательный QA';
    const existingCheckers = AGENTS.filter(a => a.id.includes('check') || a.id.includes('qa'));
    const checkerSlots = [36, 66, 18];
    defaultX = checkerSlots[existingCheckers.length] ?? 50;
    defaultY = 86;
  } else if (id.includes('operator')) {
    icon = '🧭';
    role = en ? 'Rig Operator' : 'Оператор рига';
    defaultX = id.includes('kernel') ? 13 : 86;
    defaultY = id.includes('kernel') ? 14 : 20;
  } else if (id.includes('coder')) {
    icon = '💻';
    role = en ? `Coder (${shortName})` : `Кодер (${shortName})`;
    // Balanced 2-tier coder distribution (y=46% and y=66%) well above QA row (y=86%)
    const tier2Coders = AGENTS.filter(a => Math.abs(a.y - 46) < 6 && /coder/i.test(a.id));
    const tier3Coders = AGENTS.filter(a => Math.abs(a.y - 66) < 6 && /coder/i.test(a.id));
    if (tier2Coders.length < 4) {
      const slotX = [13, 37, 63, 87];
      defaultY = 46;
      defaultX = slotX[tier2Coders.length] || 87;
    } else {
      const slotX = [24, 50, 76];
      defaultY = 66;
      defaultX = slotX[tier3Coders.length] || 24;
    }
  } else if (liveNode.runtime === 'claude-code' || /claude/i.test(id)) {
    icon = '🟠';
    role = liveNode.resolvedSpecName || 'Claude Code';
    const idx = AGENTS.length;
    defaultX = [16, 39, 62, 84][idx % 4] || 50;
    defaultY = [24, 52, 78][Math.floor(idx / 4) % 3] || 52;
  } else if (liveNode.runtime === 'codex' || /codex/i.test(id)) {
    icon = '🟣';
    role = liveNode.resolvedSpecName || 'Codex CLI';
    const idx = AGENTS.length;
    defaultX = [16, 39, 62, 84][idx % 4] || 50;
    defaultY = [24, 52, 78][Math.floor(idx / 4) % 3] || 52;
  } else {
    icon = '💻';
    role = liveNode.resolvedSpecName || (deckLang === 'en' ? `Local Agent (${shortName})` : `Локальный агент (${shortName})`);
    const idx = AGENTS.length;
    defaultX = [16, 39, 62, 84][idx % 4] || 50;
    defaultY = [24, 52, 78][Math.floor(idx / 4) % 3] || 52;
  }

  // Safe collision avoidance if any edge-case coordinate overlap occurs (bounded to prevent infinite loop on large fleets)
  let collisionAttempts = 0;
  while (collisionAttempts++ < 64 && AGENTS.some(a => Math.abs(a.x - defaultX) < 14 && Math.abs(a.y - defaultY) < 12)) {
    defaultX = (defaultX + 20) % 86;
    if (defaultX < 14) {
      defaultX = 20;
      defaultY = (defaultY + 14) % 82;
    }
  }

  const modelName = (liveNode.modelObservation && liveNode.modelObservation.model) ||
                    liveNode.model ||
                    (liveNode.runtime === 'terminal' ? 'terminal' : (liveNode.runtime === 'codex' ? 'gpt-5-codex' : 'gpt-5'));

  agent = {
    id: id,
    shortName: shortName,
    role: role,
    icon: icon,
    harness: liveNode.runtime || 'codex',
    model: modelName,
    ctxPct: liveNode.contextUsage?.usedPercentage ?? null,
    ctxWindowSize: (liveNode.contextUsage && liveNode.contextUsage.contextWindowSize) || 475000,
    state: 'idle',
    isAnomaly: false,
    activityLabel: '🔵 IDLE',
    callsIn: 0,
    callsOut: 0,
    reworkBadge: null,
    reworkClass: 'chip-rework-good',
    cwd: liveNode.cwd ? liveNode.cwd.split('/').pop() : 'core-platform',
    port: '—',
    x: defaultX,
    y: defaultY,
    details: `Динамически обнаруженный узел ${id}. Рантайм: ${liveNode.runtime || 'codex'}, модель: ${modelName}.`
  };

  AGENTS.push(agent);

  const rigSuffix = id.includes('@') ? id.slice(id.lastIndexOf('@')) : '';
  if ((id.includes('senior') || id.includes('architector') || id.includes('architect')) && rigSuffix) {
    const rigOwner = AGENTS.find(a => a.id === `dev-owner${rigSuffix}` || (a.id.endsWith(rigSuffix) && a.id.includes('owner')));
    if (rigOwner) {
      ensureEdge(rigOwner.id, id, 0, 'all', '📐 Arch Sync (Owner ⇄ Senior)', '#a855f7');
    }
  }

  return agent;
}

function syncStructuralRigEdges() {
  const byRig = new Map();
  for (const a of AGENTS) {
    const at = a.id.lastIndexOf('@');
    const rig = at > 0 ? a.id.slice(at + 1) : 'default';
    if (!byRig.has(rig)) byRig.set(rig, []);
    byRig.get(rig).push(a);
  }

  const kernelOp = AGENTS.find(a => a.id === 'operator-agent@kernel');

  for (const [rig, seats] of byRig.entries()) {
    if (seats.length < 2) continue;
    const owner = seats.find(s => /(^|-)owner@/.test(s.id)) || seats.find(s => /(^|-)lead@/.test(s.id));
    const ops = seats.filter(s => /(^|-)operator@/.test(s.id));
    const seniors = seats.filter(s => /(senior|architect)/i.test(s.id));
    const coders = seats.filter(s => /coder/i.test(s.id));
    const checkers = seats.filter(s => /(check|qa)/i.test(s.id));

    if (owner) {
      if (kernelOp && rig !== 'kernel') {
        ensureEdge(kernelOp.id, owner.id, 0, 'all', 'Kernel ⇄ Owner', '#475569');
      }
      for (const op of ops) {
        ensureEdge(op.id, owner.id, 0, 'all', 'Ops ⇄ Owner', '#38bdf8');
      }
      for (const sr of seniors) {
        ensureEdge(owner.id, sr.id, 0, 'all', 'Arch Sync', '#a855f7');
      }
      for (const c of coders) {
        ensureEdge(owner.id, c.id, 0, 'all', 'Dispatch', '#475569');
      }
      for (const qa of checkers) {
        ensureEdge(qa.id, owner.id, 0, 'all', 'QA Verdict', '#475569');
      }
    }
    const primaryQa = checkers[0];
    if (primaryQa) {
      for (const c of coders) {
        ensureEdge(c.id, primaryQa.id, 0, 'all', 'QA Handoff', '#475569');
      }
    }
  }
}

let currentRadarFilter = 'all'; // 'all' | 'blockers' | 'tasks'

function setRadarFilter(tab) {
  currentRadarFilter = tab;
  persistDeckPref({ radarFilter: tab });
  document.querySelectorAll('#radarFilterBar .radar-tab').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-radar-tab') === tab);
  });
  renderWaitRadarAndDecisions();
}

function focusFromRadar(seatId, actionKind) {
  if (!seatId) return;
  const target = AGENTS.find(a => a.id === seatId || a.shortName === seatId || a.id.startsWith(seatId + '@'));
  const resolvedId = target ? target.id : seatId;
  selectAgent(resolvedId);
  if (actionKind === 'tmux' && typeof openTerminalModal === 'function') {
    openTerminalModal(resolvedId);
  } else if (actionKind === 'compact' && typeof sendTerminalRaw === 'function') {
    sendTerminalRaw(resolvedId, '/compact');
  } else if (typeof window !== 'undefined' && window.innerWidth <= 768 && typeof setMobileTab === 'function') {
    setMobileTab('tmux');
  }
}

function resolveSeatIdByShort(shortOrId) {
  if (!shortOrId) return null;
  const clean = String(shortOrId).replace(/^[^\w-]+/, '').trim();
  const exact = AGENTS.find(a => a.id === shortOrId || a.id === clean);
  if (exact) return inCurrentRig(exact.id) ? exact.id : null;
  const hits = AGENTS.filter(a => inCurrentRig(a.id) && (a.shortName === shortOrId || a.shortName === clean || a.id.startsWith(clean + '@')));
  return hits.length === 1 ? hits[0].id : null;
}

function buildLiveRadar() {
  const items = [];
  const rigAgents = AGENTS.filter(a => inCurrentRig(a.id));

  // P0: agents waiting for a human (needsInput / needsAttention)
  for (const a of rigAgents) {
    if (a.state === 'urgent') {
      const waitLabel = typeof formatHitlWaitLabel === 'function'
        ? formatHitlWaitLabel(a.needsInputReason, a.needsInputCommand, deckLang)
        : (a.needsInputReason || '');
      items.push({
        prio: 0, kind: 'hitl', category: 'blocker', seatId: a.id, actionKind: 'tmux',
        needsInputReason: a.needsInputReason || '',
        needsInputCommand: a.needsInputCommand || '',
        action: { id: 'open_live_terminal', transport: 'modal_terminal', seatId: a.id, payload: '', label: td('radar.waitingHumanBtn'), title: td('radar.waitingHumanBtn'), tone: 'urgent' },
        color: '#ff0055', from: getNodeDisplayTitle(a), to: td('radar.toHuman'),
        slice: 'terminal gate', state: td('radar.waitingHumanState'),
        summary: waitLabel || td('radar.waitingHumanDesc', { reason: '' })
      });
    }
  }

  // P1.5: context overheating >= 65% (unified with Ontology Action Registry + Pi guard; calm amber, never crimson)
  for (const a of rigAgents) {
    if (a.hasLivePane === false || /\(JSONL\)$/i.test(String(a.role || ''))) continue;
    if (typeof a.ctxPct === 'number' && a.ctxPct >= CONTEXT_WARN_PCT) {
      const burn = computeBurn(a, deckLang);
      const isCrit = a.ctxPct >= CONTEXT_CRIT_PCT;
      const isPi = isPiHarness(a);
      const ctxAction = isPi
        ? { id: 'copy_restart_seat', transport: 'clipboard', seatId: a.id, payload: buildSeatRelaunchCommand(a.id, 'context rotation'), label: td('radar.rotateBtn'), title: buildSeatRelaunchCommand(a.id, 'context rotation'), tone: 'warn' }
        : { id: 'compact_context', transport: 'tmux_raw', seatId: a.id, payload: '/compact', label: td('radar.compactBtn'), title: `/compact → ${a.id}`, tone: 'warn' };
      items.push({
        prio: isCrit ? 0.8 : 2.1,
        kind: 'ctx',
        category: isCrit ? 'blocker' : 'task',
        seatId: a.id,
        actionKind: isPi ? 'restart' : 'compact',
        action: ctxAction,
        color: '#f59e0b',
        from: getNodeDisplayTitle(a), to: td('radar.toRotation'),
        slice: `CTX ${a.ctxPct}%`, state: isCrit ? td('radar.ctxOverState') : td('radar.ctxWarnState'),
        summary: `CTX ${a.ctxPct}%${a.ctxUsedTokens && a.ctxWindowSize ? ` (${Math.round(a.ctxUsedTokens / 1000)}K / ${Math.round(a.ctxWindowSize / 1000)}K tok)` : ''}. ${burn.label}`
      });
    }
  }

  // P1.2: OpenRig native parked seats (or snapshot PARKED seats) — distinguish bare OS shell exit vs live parked agent
  for (const a of rigAgents) {
    const isParked = (a.parkedData && a.parkedData.parked) || (a.activityLabel || '').includes('PARKED');
    if (isParked || a.shellExited) {
      const isShell = Boolean(a.shellExited);
      items.push({
        prio: 1.1, kind: isShell ? 'shell' : 'parked', category: 'blocker', seatId: a.id, actionKind: isShell ? 'restart' : 'focus',
        action: isShell
          ? { id: 'copy_restart_shell', transport: 'resilience_modal', seatId: a.id, payload: '', label: td('triage.restartShell'), title: td('resilience.previewTitle'), tone: 'warn' }
          : { id: 'wake_parked_seat', transport: 'tmux_key', seatId: a.id, payload: 'Enter', label: td('radar.wakeBtn'), title: td('radar.wakeBtn'), tone: 'warn' },
        color: '#f59e0b', from: getNodeDisplayTitle(a), to: isShell ? '⚠️ SHELL' : '⏸️ HOLD / PARK',
        slice: isShell ? 'agent process exited' : 'parked: no live wake',
        state: isShell ? td('radar.shellExitedState') : td('radar.parkedState'),
        summary: isShell ? `${td('radar.shellCompactDesc')}${a.parkedReason ? ' ' + a.parkedReason : ''}` : (a.parkedReason || a.details || td('triage.parkedDesc'))
      });
    }
  }

  // P1.5: live queue rows (or demo snapshot LIVE_QITEMS when offline)
  const queueSource = IS_LIVE ? LIVE_OPEN_QUEUE : LIVE_QITEMS.map(q => ({
    sourceSession: resolveSeatIdByShort(q.from) || q.from,
    destinationSession: resolveSeatIdByShort(q.to) || q.to,
    state: String(q.state || '').includes('in-progress') ? 'in-progress' : 'pending',
    tags: [`slice:${q.slice || 'all'}`],
    summary: q.summary || ''
  }));

  for (const q of queueSource) {
    const src = String(q.sourceSession || '');
    const dst = String(q.destinationSession || '');
    if (currentRigFilter !== 'all' && !inCurrentRig(src) && !inCurrentRig(dst)) {
      continue;
    }
    const isSystemNoise = src.includes('change-detector') || src.includes('@external') || String(q.summary || '').includes('undelivered-wake');
    const sliceTag = ((q.tags || []).find(t => t.startsWith('slice:')) || '').replace('slice:', '') || '—';
    const inProg = q.state === 'in-progress';
    const age = ageLabel(q.updatedAt || q.createdAt);
    const targetSeatId = resolveSeatIdByShort(dst) || resolveSeatIdByShort(src);
    items.push({
      prio: isSystemNoise ? 2.8 : 1.5,
      category: isSystemNoise ? 'system' : 'task',
      seatId: targetSeatId,
      actionKind: 'focus',
      actionLabel: '',
      color: isSystemNoise ? '#64748b' : (inProg ? '#00ff9d' : '#f59e0b'),
      from: shortSeat(src), to: shortSeat(dst),
      slice: sliceTag,
      state: `${isSystemNoise ? td('radar.systemSig') : (inProg ? td('radar.inProgress') : td('radar.pending'))}${age ? ` • ${age}` : ''}`,
      summary: String(q.summary || '')
    });
  }

  // P3: working without a queue row (card click already focuses seat; skip redundant Focus button)
  for (const a of rigAgents) {
    if (a.state === 'working' && !LIVE_OPEN_QUEUE.some(q => q.destinationSession === a.id || q.sourceSession === a.id)) {
      items.push({
        prio: 3, category: 'task', seatId: a.id, actionKind: 'focus', actionLabel: '',
        color: '#00f0ff', from: getNodeDisplayTitle(a), to: td('radar.workingTerminal'),
        slice: 'active', state: td('radar.workingState'),
        summary: td('radar.workingSummary', { last: a.lastActivityAt ? ` (${new Date(a.lastActivityAt).toLocaleTimeString(deckLang === 'en' ? 'en-US' : 'ru-RU')})` : '' })
      });
    }
  }
  const sorted = items.sort((x, y) => x.prio - y.prio);
  if (typeof InspectorView !== 'undefined' && typeof InspectorView.dedupeRadarItemsByAgent === 'function') {
    return InspectorView.dedupeRadarItemsByAgent(sorted);
  }
  // Fallback inline agent deduplication when InspectorView module is not attached
  const deduped = [];
  const seenBySeat = new Map();
  for (const it of sorted) {
    const sid = String(it.seatId || '').trim();
    if (!sid) { deduped.push(it); continue; }
    const primary = seenBySeat.get(sid);
    if (!primary) {
      const entry = { ...it, secondaryChips: [] };
      seenBySeat.set(sid, entry);
      deduped.push(entry);
    } else if (/^CTX\s+\d+%/i.test(String(it.slice || '').trim())) {
      const lbl = `⚠️ ${it.slice}`;
      if (!primary.secondaryChips.some(c => c.label === lbl)) primary.secondaryChips.push({ label: lbl, tone: 'amber' });
    }
  }
  return deduped;
}

const expandedRadarDescs = new Set();
let currentDecisionStreamFilter = 'all';
let decisionsShowAll = false;
let armedRadarBatchId = '';
let armedRadarBatchTimer = null;
let busyRadarBatchId = '';
let lastRadarBatchPlans = [];

function setDecisionStreamFilter(src) {
  currentDecisionStreamFilter = String(src || 'all');
  decisionsShowAll = false;
  renderWaitRadarAndDecisions();
}

function toggleDecisionsShowAll() {
  decisionsShowAll = !decisionsShowAll;
  renderWaitRadarAndDecisions();
}

async function runRadarBatchAction(planId) {
  const plan = lastRadarBatchPlans.find(p => p.id === planId);
  if (!plan) return;
  if (plan.disabled) {
    const msg = plan.disabledReason === 'read_only'
      ? td('radar.batchBlockedReadOnly')
      : td('radar.batchBlockedPaused');
    if (typeof showToast === 'function') showToast(msg, false);
    return;
  }
  if (plan.transport === 'hygiene_modal') {
    if (resilienceUi && typeof resilienceUi.openHygienePlan === 'function') {
      resilienceUi.openHygienePlan();
    }
    return;
  }
  // 2-step confirmation guard for multi-seat write batches
  if (armedRadarBatchId !== plan.id) {
    armedRadarBatchId = plan.id;
    if (armedRadarBatchTimer) clearTimeout(armedRadarBatchTimer);
    armedRadarBatchTimer = setTimeout(() => {
      if (armedRadarBatchId === plan.id) {
        armedRadarBatchId = '';
        renderWaitRadarAndDecisions();
      }
    }, 5000);
    renderWaitRadarAndDecisions();
    return;
  }
  if (armedRadarBatchTimer) clearTimeout(armedRadarBatchTimer);
  armedRadarBatchId = '';
  busyRadarBatchId = plan.id;
  renderWaitRadarAndDecisions();
  try {
    const runner = typeof executeBatchActionPlan === 'function' ? executeBatchActionPlan : null;
    if (!runner) return;
    const summary = await runner(plan, {
      dispatchSeat: (seatId, p) => p.transport === 'tmux_key'
        ? sendTerminalKey(seatId, p.payload, 'cmdSendStatus', p.actionId)
        : sendTerminalRaw(seatId, p.payload, 'cmdSendStatus', p.actionId),
      openHygienePlan: () => resilienceUi?.openHygienePlan?.()
    });
    const label = plan.id === 'batch_compact_ctx' ? '/compact' : 'Enter';
    if (typeof showToast === 'function') {
      showToast(td('radar.batchDoneToast', { action: label, ok: summary.succeeded, total: summary.attempted }), summary.ok);
    }
  } finally {
    busyRadarBatchId = '';
    renderWaitRadarAndDecisions();
  }
}

function toggleRadarDesc(descKey) {
  if (expandedRadarDescs.has(descKey)) expandedRadarDescs.delete(descKey);
  else expandedRadarDescs.add(descKey);
  renderWaitRadarAndDecisions();
}

function toggleRadarGroup(groupKey) {
  if (expandedRadarGroups.has(groupKey)) expandedRadarGroups.delete(groupKey);
  else expandedRadarGroups.add(groupKey);
  renderWaitRadarAndDecisions();
}

function renderWaitRadarAndDecisions() {
  const scopedDecisions = RECENT_DECISIONS.filter(d => currentRigFilter === 'all' || rigInScope(currentRigFilter, d.rigId) ||
    getVisibleSliceLanes().some(l => l.id === d.slice));
  const waitContainer = document.getElementById('waitListContainer');
  const source = buildLiveRadar();
  const sliceFiltered = source.filter(q =>
    currentSliceFilter === 'all' || (q.slice && q.slice.toLowerCase().includes(currentSliceFilter)) || q.prio < 1.2
  );

  const isFlatNoEdges = Boolean(document.body?.classList?.contains('fleet-no-edges') || (Array.isArray(EDGES) && EDGES.length === 0));
  const rendered = typeof RadarView !== 'undefined' && typeof RadarView.renderWaitRadarListHtml === 'function'
    ? RadarView.renderWaitRadarListHtml(sliceFiltered, {
        filter: currentRadarFilter,
        td,
        lang: deckLang,
        selectedAgentId,
        expandedRadarGroups,
        expandedRadarDescs,
        isFlatNoEdges,
        renderActionBtn: renderOntologyActionBtn,
        agents: AGENTS,
        batchContext: {
          readOnly: Boolean(IS_READ_ONLY_MODE),
          paused: Boolean(fleetSafetyPaused)
        },
        armedBatchId: armedRadarBatchId,
        busyBatchId: busyRadarBatchId
      })
    : {
        html: '',
        counts: { all: sliceFiltered.length, blockers: 0, tasks: 0, system: 0 },
        badgeText: `${sliceFiltered.length} ${td('radar.inLoop')}`,
        batchPlans: []
      };
  lastRadarBatchPlans = Array.isArray(rendered.batchPlans) ? rendered.batchPlans : [];

  const tabAll = document.querySelector('#radarFilterBar [data-radar-tab="all"]');
  const tabBlk = document.querySelector('#radarFilterBar [data-radar-tab="blockers"]');
  const tabTsk = document.querySelector('#radarFilterBar [data-radar-tab="tasks"]');
  if (tabAll) tabAll.textContent = `${td('radar.all')} (${rendered.counts.all})`;
  if (tabBlk) tabBlk.textContent = `${td('radar.blockers')} (${rendered.counts.blockers})`;
  if (tabTsk) tabTsk.textContent = `${td('radar.tasks')} (${rendered.counts.tasks})`;

  const countBadge = document.getElementById('waitCountBadge');
  if (countBadge) countBadge.textContent = rendered.badgeText;

  if (waitContainer && waitContainer.__lastHtml !== rendered.html) {
    waitContainer.innerHTML = rendered.html;
    waitContainer.__lastHtml = rendered.html;
  }

  const decContainer = document.getElementById('decisionsListContainer');
  const unifiedDecisions = typeof buildUnifiedDecisionStream === 'function'
    ? buildUnifiedDecisionStream({
        actionAudit: (window.ONTOLOGY_SNAPSHOT && window.ONTOLOGY_SNAPSHOT.actionRecords) || [],
        shiftEvents: IS_OFFLINE_DEMO ? (window.DEMO_SHIFT_EVENTS || []) : (window.LIVE_SHIFT_DECISIONS || []),
        queueItems: LIVE_QITEMS || [],
        ganttItems: window.LIVE_GANTT || [],
        evaluations: (window.LIVE_EVALUATOR_SUMMARY && window.LIVE_EVALUATOR_SUMMARY.latestByKey) || [],
        tsvDecisions: RECENT_DECISIONS || [],
        rigFilter: currentRigFilter,
        sliceFilter: currentSliceFilter,
        visibleSlices: getVisibleSliceLanes().map(l => l.id),
        lang: deckLang,
        limit: 24
      })
    : scopedDecisions;
  const nextDecHtml = typeof RadarView !== 'undefined' && typeof RadarView.renderDecisionStreamHtml === 'function'
    ? RadarView.renderDecisionStreamHtml(unifiedDecisions, {
        td,
        collapsed: Boolean(window.__decisionsDrawerCollapsed),
        limit: 5,
        sourceFilter: currentDecisionStreamFilter,
        showAll: decisionsShowAll
      })
    : '';
  if (decContainer && decContainer.__lastHtml !== nextDecHtml) {
    decContainer.innerHTML = nextDecHtml;
    decContainer.__lastHtml = nextDecHtml;
  }
}

function applyHoverClasses() {
  const activeEdges = EDGES.filter(e =>
    isEdgeInSlice(e) &&
    (!hoveredAgentId || e.from === hoveredAgentId || e.to === hoveredAgentId)
  );
  const connectedNodeIds = new Set();
  if (hoveredAgentId) {
    connectedNodeIds.add(hoveredAgentId);
    activeEdges.forEach(e => { connectedNodeIds.add(e.from); connectedNodeIds.add(e.to); });
  } else if (currentSliceFilter !== 'all') {
    activeEdges.forEach(e => { connectedNodeIds.add(e.from); connectedNodeIds.add(e.to); });
  }

  const hasSliceMatch = currentSliceFilter !== 'all' && activeEdges.length > 0;
  const shouldDimByContext = Boolean(hoveredAgentId || hasSliceMatch);

  document.querySelectorAll('#nodesLayer .agent-node').forEach(el => {
    const id = el.getAttribute('data-agent-id');
    const isDimmed = Boolean(shouldDimByContext && !connectedNodeIds.has(id));
    el.classList.toggle('dimmed', isDimmed);
    el.classList.toggle('selected', id === selectedAgentId);
  });

  document.querySelectorAll('#svgEdgesGroup .edge-group').forEach(el => {
    const from = el.getAttribute('data-from');
    const to = el.getAttribute('data-to');
    const slice = el.getAttribute('data-slice');
    const isVisibleSlice = !hasSliceMatch || isEdgeInSlice({ from, to, slice });
    const isHoveredMatch = !hoveredAgentId || from === hoveredAgentId || to === hoveredAgentId;
    el.classList.toggle('dimmed', !isVisibleSlice || !isHoveredMatch);
    el.classList.toggle('hover-focus', Boolean(hoveredAgentId && isHoveredMatch));
  });
}

function renderStateIndicatorHtml(agent) {
  return TopologyView.renderStateIndicatorHtml(agent, { escapeHtml, deckLang, td });
}

function updateGraphLayoutSwitchUi() {
  const sw = document.getElementById('graphLayoutSwitch');
  const bDyn = document.getElementById('btnLayoutDynamic');
  const bFix = document.getElementById('btnLayoutFixed');
  if (sw) sw.style.display = centerViewMode === 'gantt' ? 'none' : '';
  if (bDyn) {
    bDyn.classList.toggle('active', graphLayoutMode === 'dynamic');
    bDyn.textContent = td('graph.layoutDynamic');
    bDyn.title = td('graph.layoutDynamicTip');
  }
  if (bFix) {
    bFix.classList.toggle('active', graphLayoutMode === 'fixed');
    bFix.textContent = td('graph.layoutFixed');
    bFix.title = td('graph.layoutFixedTip');
  }
}

function setGraphLayoutMode(mode, skipPersist = false) {
  const nextMode = mode === 'fixed' ? 'fixed' : 'dynamic';
  if (graphLayoutMode === nextMode && !skipPersist) {
    updateGraphLayoutSwitchUi();
    return;
  }
  graphLayoutMode = nextMode;
  if (!skipPersist) {
    persistDeckPref({ graphLayout: graphLayoutMode });
  }
  updateGraphLayoutSwitchUi();
  if (centerViewMode !== 'gantt') {
    renderTopology();
  }
}

