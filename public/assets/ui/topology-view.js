import { tDeck } from '../domain/i18n.js';
import { singleRigScope, seatInRigScope } from '../domain/rig-scope.js';
import { inferEpicGroups } from '../domain/shift-digest.js';
import { formatHitlWaitLabel } from '../domain/prompt-parser.js';
/** Topology views: explicit state/browser adapters plus pure geometry and markup builders. */
import { computeTopologyLayout, computeAnchoredPopoverRect, computeAdaptiveEdgePath, placeEdgeBadgeRect, classifyQuietRigClusters, classifyNodeActivityTier, estimateNodeBox } from '../domain/topology-layout.js';

function workingTaskCount(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function workingLabel(count, lang = 'en') {
  if (count === null) return lang === 'ru' ? 'Работает · число задач неизвестно' : 'Working · task count unknown';
  const taskWord = lang === 'ru'
    ? (count % 10 === 1 && count % 100 !== 11 ? 'задача' :
        count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'задачи' : 'задач')
    : (count === 1 ? 'task' : 'tasks');
  return `${lang === 'ru' ? 'Работает' : 'Working'} · ${count} ${taskWord}`;
}

function stateIndicatorKey(agent, deckLang = 'en') {
  if (agent.state === 'working') return `working:${deckLang}:${workingTaskCount(agent.assignedWorkCount) ?? ''}`;
  return `${deckLang}:${agent.state}:${agent.activityLabel}:${agent.shellExited ? 1 : 0}:${agent.assignedWorkCount ?? ''}`;
}

function renderWorkingCardIndicator(count) {
  return `<span class="heart-anim" aria-hidden="true">❤️</span><span class="working-count">${count ?? ''}</span>`;
}

export function renderStateIndicatorHtml(agent, { escapeHtml, deckLang = 'en', td }) {
  if (agent.operationalState === 'disconnected') return `<span>${tDeck(deckLang, 'insp.disconnected')}</span>`;
  if (agent.state === 'working') {
    const count = workingTaskCount(agent.assignedWorkCount);
    const label = count === null ? (deckLang === 'ru' ? 'Работает' : 'Working') : workingLabel(count, deckLang);
    return `<span class="heart-anim" aria-hidden="true">♥</span><span>${escapeHtml(label)}</span>`;
  }
  if (agent.state === 'idle') {
    return `<span class="zzz-anim" title="${escapeHtml(td ? td('demo.harnessSleeping') : 'Sleeping (idle)')}"><span>Z</span><span>z</span><span>z...</span></span>`;
  }
  if (agent.state === 'unknown') {
    return `<span title="${escapeHtml(agent.activityLabel || '')}">${deckLang === 'ru' ? 'Неизвестно' : 'Unknown'}</span>`;
  }
  if (agent.state === 'waiting') {
    return agent.shellExited
      ? `<span>⚠️ SHELL (${escapeHtml(agent.assignedWorkCount || 1)})</span>`
      : `<span>🟠 PARKED (${escapeHtml(agent.assignedWorkCount || 1)})</span>`;
  }
  if (agent.state === 'urgent') {
    return `<span class="urgent-status-dot" aria-hidden="true">●</span><span>${deckLang === 'en' ? 'NEEDS INPUT' : 'ЖДЁТ ВВОДА'}</span>`;
  }
  return `<span>${escapeHtml(agent.activityLabel || (deckLang === 'ru' ? 'Неизвестно' : 'Unknown'))}</span>`;
}

export function getNodeThermalFillGrad(ctxPct) {
  if (typeof ctxPct !== 'number' || !Number.isFinite(ctxPct) || ctxPct <= 0) return 'transparent';
  if (ctxPct >= 75) return 'linear-gradient(90deg, rgba(245, 158, 11, 0.20), rgba(245, 158, 11, 0.04))';
  if (ctxPct >= 65) return 'linear-gradient(90deg, rgba(251, 146, 60, 0.17), rgba(251, 146, 60, 0.04))';
  if (ctxPct >= 55) return 'linear-gradient(90deg, rgba(250, 204, 21, 0.12), rgba(250, 204, 21, 0.02))';
  if (ctxPct >= 40) return 'linear-gradient(90deg, rgba(56, 189, 248, 0.11), rgba(56, 189, 248, 0.02))';
  if (ctxPct >= 20) return 'linear-gradient(90deg, rgba(96, 165, 250, 0.10), rgba(96, 165, 250, 0.02))';
  return 'linear-gradient(90deg, rgba(167, 139, 250, 0.10), rgba(167, 139, 250, 0.02))';
}

export function getNodeCtxValText(agent, thermal, lang = 'en') {
  if (Number.isFinite(agent?.retainedCtxPct)) return `~${Math.min(100, Math.max(0, Math.round(agent.retainedCtxPct)))}%`;
  if (typeof agent?.ctxPct !== 'number' || !Number.isFinite(agent.ctxPct)) return '';
  const pct = Math.min(100, Math.max(0, Math.round(agent.ctxPct)));
  return thermal.tier === 'crit' ? `${pct}%!` : `${pct}%`;
}

export function getNodeCtxValClass(thermal, agent = null) {
  if (Number.isFinite(agent?.retainedCtxPct)) return 'node-ctx-val pill-retained';
  if (thermal.tier === 'crit') return 'node-ctx-val pill-crit';
  if (thermal.tier === 'warn') return 'node-ctx-val pill-warn';
  return 'node-ctx-val';
}

export function renderNodeMetaRowHtml(agent, thermal, { shortSeat, td, deckLang, escapeHtml }) {
  const tok = thermal && thermal.tokensShort ? thermal.tokensShort : '';
  const callsIn = Number(agent.callsIn) || 0;
  const callsOut = Number(agent.callsOut) || 0;
  const hasCalls = callsIn > 0 || callsOut > 0;
  const git = agent && agent.git;
  let gitAlertSpan = '';
  if (git && (git.unmergedCount > 0 || git.conflictFilesCount > 0)) {
    const peers = (git.conflictPeers || []).map(p => shortSeat(p)).join(', ');
    if (git.unmergedCount > 0) {
      const tip = td('git.unmergedBanner', { n: git.unmergedCount });
      gitAlertSpan = `<span class="node-meta-git-conflict" title="${escapeHtml(tip)}">🚨 ${escapeHtml(git.unmergedCount)}</span>`;
    } else {
      const tip = td('git.nodeConflictTip', { peers: peers || 'worktree' });
      gitAlertSpan = `<span class="node-meta-git-conflict" title="${escapeHtml(tip)}">⚔️ ${escapeHtml(git.conflictFilesCount)}</span>`;
    }
  }
  if (!tok && !hasCalls && !gitAlertSpan) return '';
  const tokTip = deckLang === 'en'
    ? `Context window used: ${tok}`
    : `Заполнение контекстного окна: ${tok}`;
  const callTip = deckLang === 'en'
    ? `Queue envelopes: ↓${callsIn} received / ↑${callsOut} sent`
    : `Передачи очереди: ↓${callsIn} получено / ↑${callsOut} отправлено`;
  const tokSpan = tok ? `<span class="node-meta-tokens" title="${escapeHtml(tokTip)}">${escapeHtml(tok)}</span>` : '';
  const callSpan = hasCalls ? `<span class="node-meta-traffic" title="${escapeHtml(callTip)}">↓${callsIn} ↑${callsOut}</span>` : '';
  return tokSpan + callSpan + gitAlertSpan;
}

export function renderNodeSpecMetaHtml(agent, burn, { deckLang, escapeHtml }) {
  const parts = [];
  const harness = String(agent.harness || '').trim();
  const model = agent.operationalState === 'disconnected' ? '' : String(agent.model || '').trim();
  if (harness) {
    parts.push(`<span class="spec-harness">${escapeHtml(harness)}</span>`);
  }
  if (model && model.toLowerCase() !== harness.toLowerCase()) {
    parts.push(`<span class="spec-model">${escapeHtml(model)}</span>`);
  }
  // Show real QA rework metric only (strip leading emoji/noise; never duplicate static role or ctx%)
  const rawRework = String(agent.reworkBadge || '').trim();
  if (rawRework && !/Spec\s*&\s*Arch|Watchdog/i.test(rawRework)) {
    const cleanRework = rawRework.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, '').trim();
    if (cleanRework) {
      const isWarn = (agent.reworkClass || '').includes('warn');
      parts.push(`<span class="spec-qa ${isWarn ? 'is-warn' : ''}">${escapeHtml(cleanRework)}</span>`);
    }
  }
  // Show ETA to 75% ONLY when backed by a real measured positive burn rate (no fabricated 20%/h fallback!)
  if (typeof agent.ctxPct === 'number' && agent.ctxPct >= 65 && agent.ctxPct < 75 && burn && typeof burn.perHour === 'number' && burn.perHour > 0.5) {
    const etaMin = Math.max(1, Math.round(((75 - agent.ctxPct) / burn.perHour) * 60));
    const etaLabel = deckLang === 'en' ? `~${etaMin}m to 75%` : `~${etaMin}м до 75%`;
    parts.push(`<span class="spec-eta" title="${escapeHtml(burn.label || '')}">${escapeHtml(etaLabel)}</span>`);
  }
  if (agent.schemaDrift) {
    parts.push(`<span class="spec-qa is-warn">⚠️ schema_drift</span>`);
  } else if (agent.providerDrift?.status === 'unverified_version') {
    parts.push(`<span class="spec-eta" title="unverified CLI version">unverified ver</span>`);
  }
  return parts.join('<span class="spec-sep">·</span>');
}

export function renderDormantFlagHtml(agent) {
  if (!agent || agent.state !== 'waiting') return '';
  const count = agent.assignedWorkCount || 1;
  return agent.shellExited ? `⚠️ ${count}` : `🟠 ${count}`;
}

export function intersectNodeBorder(cx, cy, hw, hh, vx, vy, pad) {
  const w = hw + pad;
  const h = hh + pad;
  const tx = Math.abs(vx) > 1e-5 ? w / Math.abs(vx) : 1e9;
  const ty = Math.abs(vy) > 1e-5 ? h / Math.abs(vy) : 1e9;
  const t = Math.min(tx, ty);
  return { x: cx + vx * t, y: cy + vy * t };
}

function stripRigSuffixFromText(text, agent) {
  const raw = String(text || '');
  const id = String((agent && agent.id) || '');
  const at = id.lastIndexOf('@');
  if (at <= 0) return raw;
  const rigSuffix = id.slice(at);
  return raw.includes(rigSuffix) ? raw.split(rigSuffix).join('') : raw;
}

export function renderNodeHitlPromptLineHtml(agent, { deckLang = 'en', escapeHtml }) {
  if (!agent || agent.state !== 'urgent') return '';
  const label = formatHitlWaitLabel(agent.needsInputReason, agent.needsInputCommand, deckLang);
  if (!label) return '';
  return `<div class="node-hitl-line" title="${escapeHtml(label)}"><span class="node-hitl-ico" aria-hidden="true">⚠️</span><span class="node-hitl-txt">${escapeHtml(label)}</span></div>`;
}

export function renderNodeCardHtml(agent, deps) {
  const { getContextThermal, selectedAgentId, currentRigFilter, collapsedIdleIds,
    hoveredAgentId, connectedNodeIds, layoutResult, computeBurn, deckLang,
    getNodeDisplayTitle, escapeHtml, td, buildThermalCurveSvgHtml } = deps;
  const thermal = getContextThermal(agent.ctxPct, agent.ctxWindowSize);
  if (Number.isFinite(agent.retainedCtxPct)) thermal.label = tDeck(deckLang, 'insp.retainedContext', { pct: agent.retainedCtxPct });
  const isSelected = agent.id === selectedAgentId;
  const isRigMatch = seatInRigScope(currentRigFilter, agent.id);
  const isHidden = collapsedIdleIds.has(agent.id) || !isRigMatch;
  const isDimmed = Boolean(hoveredAgentId && !connectedNodeIds.has(agent.id));
  const calmClass = agent.isAnomaly ? 'calm-anomaly' : 'calm-normal';
  const tier = layoutResult.tiers[agent.id] || 'active';
  const benchEdge = layoutResult.benchEdgeById[agent.id] || '';
  const stripRig = Boolean(singleRigScope(currentRigFilter) || (layoutResult.rigClusters && layoutResult.rigClusters.length >= 2));
  const rawDisplayTitle = getNodeDisplayTitle(agent);
  const displayTitle = stripRig ? stripRigSuffixFromText(rawDisplayTitle, agent) : rawDisplayTitle;
  const displayRole = stripRig ? stripRigSuffixFromText(agent.role, agent) : String(agent.role || '');
  const titleTip = agent.id || rawDisplayTitle;
  const ledClass =
    agent.state === 'urgent' ? 'led-urgent' :
    agent.state === 'working' ? 'led-working' :
    agent.state === 'waiting' ? 'led-waiting' : 'led-idle';

  const isWorking = agent.state === 'working';
  const count = isWorking ? workingTaskCount(agent.assignedWorkCount) : null;
  const workingTitle = isWorking ? escapeHtml(workingLabel(count, deckLang)) : '';
  const burn = computeBurn(agent, deckLang);
  // Dark Cockpit Color Discipline: RED = strictly P0 HITL only; P1 CTX overheat uses calm amber.
  const displayCtxColor = thermal.tier === 'crit' ? '#f59e0b' : thermal.color;
  const displayCtxGlow = thermal.tier === 'crit' ? 'rgba(245, 158, 11, 0.35)' : thermal.glow;

  return `
    <div class="agent-node state-${agent.state} ${calmClass} ${isSelected ? 'selected' : ''} ${isDimmed ? 'dimmed' : ''}"
         data-agent-id="${escapeHtml(agent.id)}"
         data-thermal-tier="${thermal.tier || 'none'}"
         data-activity-tier="${tier}"
         ${benchEdge ? `data-bench-edge="${escapeHtml(benchEdge)}"` : ''}
         style="left:${agent.x}%; top:${agent.y}%; ${isHidden ? 'display:none;' : ''} --ctx-color:${displayCtxColor}; --ctx-glow:${displayCtxGlow}; --ctx-fill-pct:${thermal.pct}%; --ctx-fill-grad:${getNodeThermalFillGrad(agent.ctxPct)};"
         onmouseenter="setHoverAgent(this.getAttribute('data-agent-id'))"
         onmouseleave="setHoverAgent(null)"
         onmousedown="selectAgent(this.getAttribute('data-agent-id'), event)"
         onclick="selectAgent(this.getAttribute('data-agent-id'), event)">
      <div class="node-top">
        <div class="node-identity">
          <div class="node-icon">${escapeHtml(agent.icon)}</div>
          <div class="node-title-wrap">
            <div class="node-name" title="${escapeHtml(titleTip)}">${escapeHtml(displayTitle)}</div>
            <div class="node-role">${escapeHtml(displayRole)}</div>
          </div>
        </div>
        <span class="node-dormant-flag" title="${escapeHtml(agent.activityLabel || '')}">${escapeHtml(renderDormantFlagHtml(agent))}</span>
        <span class="${getNodeCtxValClass(thermal, agent)}" title="${escapeHtml(thermal.label || '')}">${escapeHtml(getNodeCtxValText(agent, thermal, deckLang))}</span>
        <span class="status-led ${ledClass}" data-seat-id="${escapeHtml(agent.id)}" data-state-key="${escapeHtml(stateIndicatorKey(agent, deckLang))}"${isWorking ? ` role="img" aria-label="${workingTitle}" title="${workingTitle}"` : ''}${agent.state === 'urgent' ? ` role="button" title="${escapeHtml(td('node.urgentBadgeTip'))}" onmousedown="handleNodeLedMouseDown(event, this)" onclick="handleNodeLedClick(event, this)"` : ''}>${isWorking ? renderWorkingCardIndicator(count) : renderStateIndicatorHtml(agent, deps)}</span>
      </div>

      ${renderNodeHitlPromptLineHtml(agent, deps)}

      <div class="node-meta-row">${renderNodeMetaRowHtml(agent, thermal, deps)}</div>

      <div class="badge-row">${renderNodeSpecMetaHtml(agent, burn, deps)}</div>

      <div class="ctx-box">
        <div class="ctx-header">
          <span class="ctx-thermal-label" style="color:${displayCtxColor}; font-weight:700;">${thermal.label}</span>
          ${(agent.hasLivePane === false || /\(JSONL\)$/i.test(String(agent.role || '')))
            ? (agent.operationalState === 'disconnected' ? '' : '<span style="color:#64748b; font-size:10px;">JSONL</span>')
            : `<span style="color:#94a3b8;" title="${escapeHtml(td('demo.queueTraffic'))}">${escapeHtml(td('demo.queueTraffic'))}: 📥${agent.callsIn} / 📤${agent.callsOut}</span>`}
        </div>
        <div class="ctx-bar-bg">
          <div class="ctx-bar-fill" style="width:${thermal.pct}%; background:${displayCtxColor};"></div>
        </div>
      </div>

      <!-- Dedicated bottom thermal sparkline strip (in-flow below metrics, zero text overlap) -->
      <div class="node-bottom-meter" data-meter-layout="strip" style="position:relative; inset:auto; height:10px; margin-top:5px; border-radius:4px; overflow:hidden; background:rgba(15,23,42,0.55); border:1px solid rgba(148,163,184,0.12);">
        <div class="node-bottom-meter-fill" style="position:relative; inset:auto; width:100%; height:100%;">${typeof buildThermalCurveSvgHtml === 'function' ? buildThermalCurveSvgHtml() : ''}</div>
      </div>
    </div>
  `;
}

const CRIMSON_EDGE_COLOR_RE = /^(?:#(?:ff0055|ff2a6d|ef4444|f43f5e|e11d48|ec4899|dc2626|ff1744)|rgba?\(\s*255\s*,\s*0\s*,\s*85\b)/i;
const CALM_ACTIVE_EDGE_COLOR = '#38bdf8';
const CALM_ACTIVE_EDGE_MARKER = 'arr-cyan';

export function isCrimsonEdgeStyle(color, marker) {
  const c = String(color || '').trim();
  const m = String(marker || '').trim().toLowerCase();
  return CRIMSON_EDGE_COLOR_RE.test(c) || m === 'arr-crimson' || m === 'arr-red';
}

export function isP0AnomalyEdge(edge, fromNode, toNode, statusKey) {
  if (!edge) return false;
  if (edge.isP0 || edge.urgent || edge.priority === 'P0' || edge.severity === 'p0_urgent') return true;
  const hasUrgentEndpoint = Boolean(
    (fromNode && fromNode.state === 'urgent') ||
    (toNode && toNode.state === 'urgent')
  );
  if (hasUrgentEndpoint) {
    return statusKey === 'blocked' || isCrimsonEdgeStyle(edge.color, edge.marker);
  }
  return false;
}

export function resolveEdgeVisualStyle(edge, fromNode, toNode, statusKey) {
  const isP0 = isP0AnomalyEdge(edge, fromNode, toNode, statusKey);
  const rawColor = String((edge && edge.color) || '').trim();
  const rawMarker = String((edge && edge.marker) || '').trim();
  if (isP0) {
    return {
      isP0: true,
      color: rawColor && isCrimsonEdgeStyle(rawColor, rawMarker) ? rawColor : '#ff0055',
      marker: rawMarker && isCrimsonEdgeStyle(rawColor, rawMarker) ? rawMarker : 'arr-crimson'
    };
  }
  if (isCrimsonEdgeStyle(rawColor, rawMarker)) {
    return {
      isP0: false,
      color: CALM_ACTIVE_EDGE_COLOR,
      marker: CALM_ACTIVE_EDGE_MARKER
    };
  }
  return {
    isP0: false,
    color: rawColor || CALM_ACTIVE_EDGE_COLOR,
    marker: rawMarker || CALM_ACTIVE_EDGE_MARKER
  };
}

export function renderTopologyEdgesHtml({
  edges: EDGES, nodeMap, collapsedIdleIds, currentRigFilter, cw, ch, boxSizes,
  layoutResult, hasSliceMatch, isEdgeInSlice, hoveredAgentId, selectedAgentId = null, deckLang, shortSeat, escapeHtml
}) {
  // Pre-compute visible node obstacle boxes and bidirectional/parallel edge lanes once per render
  const visibleNodeBoxes = [];
  for (const [id, node] of Object.entries(nodeMap || {})) {
    if (!node || collapsedIdleIds.has(id)) continue;
    if (!seatInRigScope(currentRigFilter, id)) continue;
    const sz = boxSizes[id] || { hw: 100, hh: 32 };
    visibleNodeBoxes.push({ id, cx: (node.x / 100) * cw, cy: (node.y / 100) * ch + (sz.cyOffset || 0), hw: sz.hw, hh: sz.hh });
  }

  const pairTotal = new Map();
  const visibleMask = EDGES.map(edge => {
    const n1 = nodeMap[edge.from];
    const n2 = nodeMap[edge.to];
    if (!n1 || !n2) return false;
    if (collapsedIdleIds.has(edge.from) || collapsedIdleIds.has(edge.to)) return false;
    if (!seatInRigScope(currentRigFilter, edge.from) || !seatInRigScope(currentRigFilter, edge.to)) return false;
    const pairKey = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
    pairTotal.set(pairKey, (pairTotal.get(pairKey) || 0) + 1);
    return true;
  });
  const pairSeen = new Map();

  const portBoxes = [];
  const routes = EDGES.map((edge, edgeIdx) => {
    if (!visibleMask[edgeIdx]) return null;
    const n1 = nodeMap[edge.from];
    const n2 = nodeMap[edge.to];

    const cx1 = (n1.x / 100) * cw;
    const cy1 = (n1.y / 100) * ch + (boxSizes[n1.id]?.cyOffset || 0);
    const cx2 = (n2.x / 100) * cw;
    const cy2 = (n2.y / 100) * ch + (boxSizes[n2.id]?.cyOffset || 0);

    const sz1 = boxSizes[n1.id] || { hw: 100, hh: 32 };
    const sz2 = boxSizes[n2.id] || { hw: 100, hh: 32 };

    const statusKey = edge.queueStatus || (edge.liveActive ? 'live' : 'ghost');
    const isLive = statusKey === 'live';
    const isQueuedStatic = statusKey === 'blocked' || statusKey === 'parked' || statusKey === 'held' || statusKey === 'pending';
    const isGhost = !isLive && !isQueuedStatic;

    const pairKey = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
    const totalForPair = pairTotal.get(pairKey) || 1;
    const idxInPair = pairSeen.get(pairKey) || 0;
    pairSeen.set(pairKey, idxInPair + 1);
    let parallelIndex = 0;
    if (totalForPair > 1) {
      const centered = idxInPair - (totalForPair - 1) / 2;
      // Normalize direction sign so A -> B and B -> A bow symmetrically to opposite sides
      const dirSign = edge.from < edge.to ? 1 : -1;
      parallelIndex = centered * 2 * dirSign;
    }

    const obstacles = visibleNodeBoxes.filter(b => b.id !== n1.id && b.id !== n2.id);
    const route = computeAdaptiveEdgePath({
      cx1, cy1, sz1,
      cx2, cy2, sz2,
      obstacles,
      parallelIndex,
      isGhost,
      padStart: 6,
      padEnd: 8
    });

    for (const port of [route.p1, route.p2]) portBoxes.push({ cx: port.x, cy: port.y, hw: 8, hh: 8 });
    return { route, statusKey, isLive, isQueuedStatic, isGhost };
  });

  const badgeObstacles = [...visibleNodeBoxes, ...portBoxes];
  return EDGES.map((edge, edgeIdx) => {
    if (!routes[edgeIdx]) return '';
    const { route, statusKey, isLive, isQueuedStatic, isGhost } = routes[edgeIdx];
    const { pathD, trunkPathD } = route;
    const n1 = nodeMap[edge.from], n2 = nodeMap[edge.to];
    const segClass = isLive ? 'is-live' : (isQueuedStatic ? `is-${statusKey}` : 'is-ghost');
    const isDormantGhost = isGhost &&
      (layoutResult.tiers[edge.from] === 'dormant' || layoutResult.tiers[edge.to] === 'dormant');
    const fromRig = String(n1?.rigId || (String(edge.from || '').includes('@') ? String(edge.from).split('@')[1] : '')).trim();
    const toRig = String(n2?.rigId || (String(edge.to || '').includes('@') ? String(edge.to).split('@')[1] : '')).trim();
    const isCrossRig = Boolean(fromRig && toRig && fromRig !== toRig);
    const trunkWidth = isLive
      ? Math.min(9, Math.max(4, Math.round(Math.log2(1 + (edge.calls || 1)) * 2.1)))
      : (isQueuedStatic ? (isCrossRig ? 2 : 2.6) : 2);
    const streamWidth = Math.min(4, Math.max(2, Math.round(trunkWidth * 0.45)));

    const isVisibleSlice = !hasSliceMatch || isEdgeInSlice(edge);
    const isHoveredMatch = !hoveredAgentId || edge.from === hoveredAgentId || edge.to === hoveredAgentId;
    const dimmedClass = (!isVisibleSlice || !isHoveredMatch) ? 'dimmed' : '';
    const hoverFocusClass = (hoveredAgentId && isHoveredMatch) ? 'hover-focus' : '';

    const visual = resolveEdgeVisualStyle(edge, n1, n2, statusKey);
    const edgeColor = visual.color;
    const edgeMarker = visual.marker;
    const isP0 = visual.isP0;
    const isUnselectedRoutine = Boolean(
      !isP0 && !hoveredAgentId && selectedAgentId && edge.from !== selectedAgentId && edge.to !== selectedAgentId
    );

    const showBadge = isLive || isQueuedStatic || (edge.calls && edge.calls > 0);
    const sliceLabel = edge.slice && edge.slice !== 'all' ? edge.slice : '';
    let badgeText = '';
    if (isLive) {
      if (isP0) {
        badgeText = sliceLabel ? `🚨 ${sliceLabel}` : '🚨 HITL';
      } else {
        badgeText = `📨 ${sliceLabel || (deckLang === 'en' ? 'Active' : 'В работе')}`;
      }
    } else if (isQueuedStatic) {
      const icon = edge.statusIcon || (statusKey === 'blocked' ? '🚧' : statusKey === 'parked' ? '🅿️' : statusKey === 'held' ? '⏸️' : '⏳');
      const fallbackWord = edge.statusLabel || statusKey;
      badgeText = sliceLabel ? `${icon} ${sliceLabel}` : `${icon} ${fallbackWord}`;
    } else {
      badgeText = `⚡ ${edge.calls} ${deckLang === 'en' ? 'calls' : 'выз.'}`;
    }
    const badgeWidth = Math.max(76, badgeText.length * 7.2 + 16);
    const badge = showBadge ? placeEdgeBadgeRect({
      route, width: badgeWidth, canvasWidth: cw, canvasHeight: ch, obstacles: badgeObstacles, horizontal: isP0
    }) : null;
    if (badge) badgeObstacles.push(badge);
    let tooltipText = edge.statusTooltip || `${badgeText} (${shortSeat(edge.from)} → ${shortSeat(edge.to)})`;

    if (showBadge && !badge && edge.statusTooltip && sliceLabel && !tooltipText.includes(sliceLabel)) {
      tooltipText = `${badgeText} — ${tooltipText}`;
    }

    return `
      <g class="edge-group ${segClass} ${isP0 ? 'is-p0-anomaly' : ''} ${isCrossRig ? 'is-cross-rig' : ''} ${isDormantGhost ? 'is-dormant-edge' : ''} ${dimmedClass} ${hoverFocusClass}" style="--edge-stroke:${edgeColor};" data-from="${escapeHtml(edge.from)}" data-to="${escapeHtml(edge.to)}" data-slice="${escapeHtml(edge.slice)}" data-edge-status="${escapeHtml(statusKey)}" data-edge-severity="${isP0 ? 'p0' : 'routine'}"${isUnselectedRoutine ? ' data-selected-dim="1"' : ''}${isCrossRig ? ' data-cross-rig="1"' : ''} onclick="selectEdge(${edgeIdx}, event)">
        <title>${escapeHtml(tooltipText)}</title>
        <path d="${pathD}" stroke="transparent" stroke-width="18" fill="none" style="pointer-events:stroke;" />
        <path d="${isLive ? (trunkPathD || pathD) : pathD}" class="edge-trunk" stroke="${isLive || isQueuedStatic ? edgeColor : '#334155'}" stroke-width="${trunkWidth}"${isQueuedStatic ? ` marker-end="url(#${edgeMarker || 'arr-amber'})"` : ''} />
        ${isLive ? `
          <path d="${pathD}" class="edge-stream live-active" stroke="${edgeColor}" stroke-width="${streamWidth}"
                style="--stream-speed:${edge.speed}; --edge-glow:${edgeColor};" marker-end="url(#${edgeMarker})" />
        ` : ''}
        ${badge ? `
          <g transform="translate(${badge.cx} ${badge.cy}) rotate(${badge.angle})">
            <rect x="${-badge.hw}" y="${-badge.hh}" width="${badge.width}" height="${badge.height}" rx="4" class="edge-badge-bg" />
            <text x="0" y="3.5" text-anchor="middle" class="edge-badge-text">${escapeHtml(badgeText)}</text>
          </g>
        ` : ''}
      </g>
    `;
  }).join('');
}

function renderQuietCollapseButton(rigId, { td, escapeHtml }, showRigName = false) {
  const tip = escapeHtml(td('graph.collapseQuietTip', { rig: rigId }));
  const rig = escapeHtml(rigId);
  return `<button xmlns="http://www.w3.org/1999/xhtml" type="button" class="quiet-collapse-btn" data-quiet-rig="${rig}" aria-expanded="true" aria-label="${tip}" title="${tip}" onclick="toggleQuietRigCluster(this.dataset.quietRig)">${showRigName ? '@' + rig + ' ' : ''}×</button>`;
}

export function renderRigSummaryChipsHtml(agents = [], { escapeHtml = s => String(s ?? ''), currentRigFilter, allLabel = '' } = {}) {
  const list = Array.isArray(agents) ? agents : [];
  const byRig = new Map();
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    const rawId = String(a.id || '');
    const rigId = String(a.rigId || (rawId.includes('@') ? rawId.split('@').pop() : 'default')).trim() || 'default';
    let bucket = byRig.get(rigId);
    if (!bucket) {
      bucket = [];
      byRig.set(rigId, bucket);
    }
    bucket.push(a);
  }
  if (byRig.size < 2) return '';
  const hasFilterContext = typeof currentRigFilter === 'string' && currentRigFilter.length > 0;
  const allChipHtml = hasFilterContext
    ? `<button type="button" class="rig-summary-chip${currentRigFilter === 'all' ? ' is-active' : ''}" data-rig-id="all" onclick="if(typeof focusRigCluster==='function')focusRigCluster('all')">${escapeHtml(allLabel || 'All')} <b>${list.length}</b></button>`
    : '';
  const rigEntries = Array.from(byRig.entries()).map(([rigId, seats]) => {
    const urgentCount = seats.filter(s => s.state === 'urgent').length;
    const warnCount = seats.filter(s => s.state !== 'urgent' && (
      s.state === 'waiting' ||
      (typeof s.ctxPct === 'number' && s.ctxPct >= 65) ||
      (s.git && (s.git.unmergedCount > 0 || s.git.conflictFilesCount > 0))
    )).length;
    return { rigId, seats, urgentCount, warnCount };
  }).sort((a, b) => (b.urgentCount - a.urgentCount) || (b.warnCount - a.warnCount) || (b.seats.length - a.seats.length));
  const rigChipsHtml = rigEntries.map(({ rigId, seats, urgentCount, warnCount }) => {
    const toneCls = urgentCount > 0 ? ' is-urgent' : warnCount > 0 ? ' is-warn' : '';
    const activeCls = hasFilterContext && currentRigFilter === rigId ? ' is-active' : '';
    const sigHtml = urgentCount > 0
      ? `<span class="rig-chip-sig">🔴 ${urgentCount}</span>`
      : warnCount > 0
        ? `<span class="rig-chip-sig">🟠 ${warnCount}</span>`
        : `<span class="rig-chip-sig is-ok">✓</span>`;
    const isSwarm = rigId.startsWith('swarm-');
    const escRig = escapeHtml(rigId);
    return `<button type="button" class="rig-summary-chip${toneCls}${activeCls}" data-rig-id="${escRig}" onclick="if(typeof focusRigCluster==='function')focusRigCluster(this.dataset.rigId)">${isSwarm ? '🐝 ' : ''}@${escRig} <b>${seats.length}</b> ${sigHtml}</button>`;
  }).join('');
  return allChipHtml + rigChipsHtml;
}

export function renderRigClustersHtml(clusters, { cw, ch, escapeHtml, td, collapsibleRigIds }) {
  if (!clusters || clusters.length < 2) return '';
  return clusters.map(c => {
    const x = c.xPct * cw / 100, y = c.yPct * ch / 100;
    const w = c.wPct * cw / 100, h = c.hPct * ch / 100;
    const isSwarm = String(c.rigId || '').startsWith('swarm-');
    const label = `${isSwarm ? '🐝 SWARM · ' : ''}@${c.rigId} · ${c.count}`;
    let toggle = '';
    if (collapsibleRigIds?.has(c.rigId)) {
      toggle = `<foreignObject x="${x + w - 32}" y="${y + 2}" width="30" height="29">${renderQuietCollapseButton(c.rigId, { td, escapeHtml })}</foreignObject>`;
    }
    return `<g class="rig-cluster-zone${isSwarm ? ' is-swarm-cluster' : ''}" data-rig-id="${escapeHtml(c.rigId)}"><title>${escapeHtml(label)}</title><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/><text x="${x + 12}" y="${y + 21}">${escapeHtml(label)}</text>${toggle}</g>`;
  }).join('');
}

export function renderQuietClustersPillHtml(minimizedClusters = [], { td, escapeHtml }) {
  const clusters = Array.isArray(minimizedClusters) ? minimizedClusters : [];
  if (clusters.length === 0) return '';
  const totalParked = clusters.reduce((sum, c) => sum + (c.parkedCount > 0 ? (c.parkedWorkCount > 0 ? c.parkedWorkCount : c.parkedCount) : 0), 0);
  const chips = clusters.map(c => {
    const isSwarm = String(c.rigId || '').startsWith('swarm-');
    const parkedBadge = c.parkedCount > 0
      ? `<span class="quiet-parked-badge">🟠 ${escapeHtml(c.parkedWorkCount > 0 ? c.parkedWorkCount : c.parkedCount)}</span>`
      : `<span class="quiet-cluster-count">${escapeHtml(c.count)}</span>`;
    return `<button type="button" class="quiet-cluster-chip" aria-expanded="false" data-quiet-rig="${escapeHtml(c.rigId)}" title="${escapeHtml(td('graph.expandQuietTip', { rig: c.rigId }))}" onclick="toggleQuietRigCluster(this.dataset.quietRig)">${isSwarm ? '🐝 ' : ''}@${escapeHtml(c.rigId)} · ${parkedBadge}</button>`;
  }).join('');
  const parkedSummary = totalParked > 0 ? `<span class="quiet-parked-summary">🟠 ${escapeHtml(totalParked)}</span>` : '';
  return `<details class="quiet-clusters-popover"><summary class="quiet-clusters-trigger"><span class="quiet-clusters-label">${escapeHtml(td('graph.quietClustersLabel', { count: clusters.length }))}</span>${parkedSummary}<span class="quiet-trigger-caret" aria-hidden="true">▴</span></summary><div class="quiet-clusters-menu"><div class="quiet-clusters-menu-list">${chips}</div><div class="quiet-clusters-menu-footer"><button type="button" class="quiet-expand-btn" onclick="expandAllQuietRigs()">${escapeHtml(td('graph.expandAllQuiet'))}</button></div></div></details>`;
}

// A selected or hovered card has an explicit width and extra rows. On a cache
// miss, measure its collapsed presentation without disturbing the live card.
function measureCompactBox(el, expanded, title, tier) {
  if (el.offsetWidth <= 30 || el.offsetHeight <= 16) return null;
  const probe = expanded ? el.cloneNode?.(true) : null;
  if (expanded && !probe) return null;
  if (probe) {
    probe.classList.remove('selected');
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    el.parentElement.appendChild(probe);
  }
  try {
    const node = probe || el;
    const rect = node.getBoundingClientRect?.();
    return { width: rect?.width || node.offsetWidth, height: rect?.height || node.offsetHeight,
      title, tier, detailed: false };
  } finally {
    probe?.remove();
  }
}

export function renderTopology(deps) {
  const { doc, browser, viewState, agents: AGENTS, edges: EDGES, isEdgeInSlice,
    hoveredAgentId, currentSliceFilter, currentRigFilter, hideIdleNodes, selectedAgentId,
    getNodeDisplayTitle, escapeHtml, td, nodeLastActiveAt, nowMs, TOPOLOGY_STAGE_COOLDOWN_MS,
    graphLayoutMode, getContextThermal, computeBurn, deckLang,
    calmMode = false, expandedQuietRigs = null } = deps;
  const nodesLayer = doc.getElementById('nodesLayer');
  const svgGroup = doc.getElementById('svgEdgesGroup');
  const nodeMap = Object.fromEntries(AGENTS.map(a => [a.id, a]));

  const scopedEdges = EDGES.filter(e => seatInRigScope(currentRigFilter, e.from) && seatInRigScope(currentRigFilter, e.to));
  const activeEdges = scopedEdges.filter(e =>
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

  const activeEndpointIds = new Set();
  scopedEdges.forEach(e => {
    const st = String(e.queueStatus || (e.liveActive ? 'live' : 'ghost')).toLowerCase();
    if (st !== 'ghost') {
      activeEndpointIds.add(e.from);
      activeEndpointIds.add(e.to);
    }
  });

  const collapsedIdleIds = new Set();
  const collapsedIdleNames = [];
  if (hideIdleNodes) {
    AGENTS.forEach(a => {
      if (!seatInRigScope(currentRigFilter, a.id)) return;
      const isHotCtx = typeof a.ctxPct === 'number' && a.ctxPct >= 75;
      const isPureIdle = a.state === 'idle' && !a.isAnomaly && !isHotCtx && a.id !== selectedAgentId && !activeEndpointIds.has(a.id);
      if (isPureIdle) {
        collapsedIdleIds.add(a.id);
        collapsedIdleNames.push(getNodeDisplayTitle(a));
      }
    });
  }

  const idlePill = doc.getElementById('idleCollapsedPill');
  if (idlePill) {
    if (collapsedIdleIds.size > 0) {
      const preview = collapsedIdleNames.slice(0, 3).join(', ') + (collapsedIdleNames.length > 3 ? ` +${collapsedIdleNames.length - 3}` : '');
      idlePill.innerHTML = `<span>${escapeHtml(td('demo.hiddenSleepers', { count: collapsedIdleIds.size, preview }))}</span><span style="color:var(--cyan); font-weight:700;">${escapeHtml(td('demo.showSleepers'))}</span>`;
      idlePill.classList.add('visible');
    } else {
      idlePill.classList.remove('visible');
    }
  }
  const hideIdleBtn = doc.getElementById('btnHideIdle');
  const hideIdleCntEl = doc.getElementById('btnHideIdleCount');
  if (hideIdleCntEl) {
    if (collapsedIdleIds.size > 0) {
      hideIdleCntEl.textContent = td('hud.idleChipShort', { n: collapsedIdleIds.size });
      hideIdleCntEl.hidden = false;
    } else {
      hideIdleCntEl.textContent = '';
      hideIdleCntEl.hidden = true;
    }
  }
  if (hideIdleBtn) {
    hideIdleBtn.classList.toggle('has-idle-count', collapsedIdleIds.size > 0);
  }

  // Compute Adaptive (Dynamic Stage + Dormant Bench) or Fixed Role-Tiered layout in real canvas pixels
  const wrapEl = nodesLayer.parentElement;
  const minWidth = browser.getComputedStyle ? Number.parseFloat(browser.getComputedStyle(nodesLayer).minWidth) || 0 : 0;
  let cw = Math.max(wrapEl?.clientWidth || nodesLayer.clientWidth || 1000, minWidth);
  let ch = wrapEl?.clientHeight || nodesLayer.clientHeight || 510;
  const isDetailed = doc.body.classList.contains('density-detailed');
  const baseVisibleAgents = AGENTS.filter(a => {
    const isRigMatch = seatInRigScope(currentRigFilter, a.id);
    return isRigMatch && !collapsedIdleIds.has(a.id);
  });

  const recentActiveIds = new Set();
  if (viewState.hasInitialLayout) {
    for (const a of baseVisibleAgents) {
      if (a.state === 'working' || a.state === 'urgent' || activeEndpointIds.has(a.id)) {
        nodeLastActiveAt.set(a.id, nowMs);
      }
      const lastAt = nodeLastActiveAt.get(a.id);
      if (typeof lastAt === 'number' && (nowMs - lastAt) <= TOPOLOGY_STAGE_COOLDOWN_MS) {
        recentActiveIds.add(a.id);
      }
    }
  }

  const quietRes = (!singleRigScope(currentRigFilter) && calmMode)
    ? classifyQuietRigClusters(baseVisibleAgents, scopedEdges, {
        recentActiveIds,
        useHysteresis: graphLayoutMode === 'dynamic',
        selectedAgentId,
        expandedQuietRigs,
        calmMode: true,
        includeParked: true
      })
    : { visibleAgents: baseVisibleAgents, minimizedClusters: [], minimizedAgentIds: new Set() };

  const visibleAgents = quietRes.visibleAgents;
  const hiddenNodeIds = new Set(collapsedIdleIds);
  for (const id of quietRes.minimizedAgentIds) hiddenNodeIds.add(id);

  const quietPill = doc.getElementById('quietClustersPill');
  if (quietPill) {
    const qHtml = renderQuietClustersPillHtml(quietRes.minimizedClusters, { td, escapeHtml });
    if (quietPill.__lastHtml !== qHtml) {
      const wasOpen = Boolean(quietPill.querySelector?.('details.quiet-clusters-popover')?.open);
      quietPill.innerHTML = qHtml;
      if (wasOpen) {
        const nextDetails = quietPill.querySelector?.('details.quiet-clusters-popover');
        if (nextDetails) nextDetails.open = true;
      }
      quietPill.__lastHtml = qHtml;
    }
    quietPill.classList.toggle('visible', quietRes.minimizedClusters.length > 0);
  }

  const { tiers: visibleTiers, activeNodes } = classifyNodeActivityTier(visibleAgents, scopedEdges, {
    recentActiveIds, useHysteresis: graphLayoutMode === 'dynamic'
  });
  const activeRigIds = new Set();
  for (const agent of activeNodes) {
    const id = String(agent.id || '');
    activeRigIds.add(id.includes('@') ? id.slice(id.lastIndexOf('@') + 1) : 'local');
  }
  const useCompactClusterTitle = !singleRigScope(currentRigFilter) && activeRigIds.size >= 2;
  const resolveCardTitle = (agent) => {
    const base = getNodeDisplayTitle(agent);
    if (!useCompactClusterTitle || !agent || !agent.id) return base;
    const raw = String(agent.id);
    const at = raw.lastIndexOf('@');
    return at > 0 ? raw.slice(0, at) : base;
  };
  const renderDeps = useCompactClusterTitle ? { ...deps, getNodeDisplayTitle: resolveCardTitle } : deps;

  const measuredBoxes = {};
  const collapsedBoxes = viewState.collapsedNodeBoxes ||= new Map();
  for (const id of collapsedBoxes.keys()) if (!nodeMap[id]) collapsedBoxes.delete(id);
  const visibleById = new Map(visibleAgents.map(a => [a.id, a]));
  const densityChanged = viewState.lastDetailed !== undefined && viewState.lastDetailed !== isDetailed;
  viewState.lastDetailed = isDetailed;
  if (!densityChanged || !isDetailed) {
    nodesLayer.querySelectorAll('.agent-node').forEach(domEl => {
      const aid = domEl.getAttribute('data-agent-id');
      const ag = visibleById.get(aid);
      if (!ag) return;
      // Returning rigs need their real compact boxes for this layout pass.
      if (domEl.style.display === 'none') domEl.style.display = '';
      const nameEl = domEl.querySelector('.node-name');
      const expectedTitle = resolveCardTitle(ag);
      if (nameEl && nameEl.textContent !== expectedTitle) {
        if (isDetailed) return;
        nameEl.textContent = expectedTitle;
      }
      const tier = visibleTiers[aid];
      if (domEl.getAttribute('data-activity-tier') !== tier) domEl.setAttribute('data-activity-tier', tier);
      const expanded = !isDetailed && (aid === hoveredAgentId || aid === selectedAgentId ||
        domEl.classList.contains('selected') || domEl.matches?.(':hover'));
      const cached = collapsedBoxes.get(aid);
      if (!isDetailed) {
        const box = expanded && cached?.title === expectedTitle && cached.tier === tier
          ? cached : measureCompactBox(domEl, expanded, expectedTitle, tier);
        if (box) {
          measuredBoxes[aid] = box;
          collapsedBoxes.set(aid, box);
        }
      } else if (domEl.offsetWidth > 30 && domEl.offsetHeight > 16) {
        measuredBoxes[aid] = {
          width: domEl.offsetWidth,
          height: domEl.offsetHeight,
          title: expectedTitle,
          tier,
          detailed: true
        };
      }
    });
  }

  const baseCw = cw;
  const baseCh = ch;
  const bottomReservePx = 0;
  const layoutResult = (typeof computeTopologyLayout === 'function')
    ? computeTopologyLayout({
        agents: visibleAgents.map(a => ({ ...a, displayTitle: resolveCardTitle(a) })),
        edges: scopedEdges,
        mode: graphLayoutMode,
        canvasWidth: cw,
        canvasHeight: ch,
        detailed: isDetailed,
        measuredBoxes,
        recentActiveIds,
        bottomReservePx
      })
    : { positions: {}, tiers: {}, benchEdgeById: {}, benchSeparatorY: null, activeCount: visibleAgents.length, dormantCount: 0 };

  const clustered = layoutResult.rigClusters?.length >= 2;
  // A map with fewer than two active rigs has no zone headers to host the toggles.
  const foldControls = doc.getElementById('quietFoldControls');
  if (foldControls) {
    const html = clustered ? '' : Array.from(quietRes.collapsibleRigIds || [],
      rigId => renderQuietCollapseButton(rigId, { td, escapeHtml }, true)).join('');
    if (foldControls.__lastHtml !== html) {
      foldControls.innerHTML = html;
      foldControls.__lastHtml = html;
    }
  }
  const svgEl = doc.getElementById('topologySvg');
  const isNoEdgesFleet = EDGES.length === 0 && visibleAgents.length > 0;
  doc.body?.classList?.toggle('fleet-no-edges', isNoEdgesFleet);
  const centerTitleEl = doc.getElementById('centerPanelTitle');
  const graphBtnEl = doc.getElementById('btnViewGraph');
  const leftTitleEl = doc.querySelector('#panelLeft .panel-header > span:first-child');
  if (leftTitleEl) {
    leftTitleEl.textContent = isNoEdgesFleet ? td('radar.titleTriage') : td('radar.title');
  }
  if (graphBtnEl) {
    graphBtnEl.textContent = isNoEdgesFleet ? td('center.btnPanes') : td('center.btnGraph');
  }
  if (centerTitleEl && (!graphBtnEl || graphBtnEl.classList?.contains('active'))) {
    centerTitleEl.textContent = isNoEdgesFleet ? td('center.panesTitle') : td('center.graphTitle');
  }
  const rigSumBarEl = doc.getElementById('centerRigSummaryBar');
  if (rigSumBarEl) {
    const distinctRigCount = new Set(AGENTS.map(a => String(a.rigId || (String(a.id || '').includes('@') ? String(a.id).split('@').pop() : 'default')).trim() || 'default')).size;
    const showRigSum = distinctRigCount >= 2 && !isNoEdgesFleet && (!graphBtnEl || graphBtnEl.classList?.contains('active'));
    const sumHtml = showRigSum ? renderRigSummaryChipsHtml(AGENTS, { escapeHtml, currentRigFilter, allLabel: td('rig.allShort') }) : '';
    if (rigSumBarEl.__lastHtml !== sumHtml) {
      rigSumBarEl.innerHTML = sumHtml;
      rigSumBarEl.__lastHtml = sumHtml;
    }
    const hdrEl = rigSumBarEl.closest ? rigSumBarEl.closest('.center-panel-header') : null;
    if (hdrEl && hdrEl.classList) {
      hdrEl.classList.toggle('has-inline-rig-tabs', Boolean(showRigSum));
    }
  }
  cw = layoutResult.canvasWidth || cw;
  ch = layoutResult.canvasHeight || ch;
  const needsCanvasScroll = !isNoEdgesFleet && (clustered || cw > baseCw + 1 || ch > baseCh + 1);
  if (wrapEl) {
    wrapEl.classList.toggle('has-rig-clusters', clustered && !isNoEdgesFleet);
    wrapEl.classList.toggle('has-canvas-scroll', needsCanvasScroll);
  }
  nodesLayer.style.width = needsCanvasScroll ? `${cw}px` : '';
  nodesLayer.style.height = needsCanvasScroll ? `${ch}px` : '';
  if (svgEl) {
    svgEl.style.width = needsCanvasScroll ? `${cw}px` : '';
    svgEl.style.height = needsCanvasScroll ? `${ch}px` : '';
    let zones = doc.getElementById('rigClusterZones');
    if (!zones && clustered) {
      zones = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
      zones.id = 'rigClusterZones';
      svgEl.insertBefore(zones, svgGroup);
    }
    if (zones) {
      const html = renderRigClustersHtml(layoutResult.rigClusters, { cw, ch, escapeHtml, td, collapsibleRigIds: quietRes.collapsibleRigIds });
      if (zones.__lastHtml !== html) { zones.innerHTML = html; zones.__lastHtml = html; }
    }
  }

  const benchDiv = doc.getElementById('dormantBenchDivider');
  const benchLbl = doc.getElementById('dormantBenchLabel');
  if (benchDiv) {
    if (layoutResult.benchSeparatorY != null && layoutResult.dormantCount > 0) {
      benchDiv.style.top = needsCanvasScroll
        ? `${Math.round((layoutResult.benchSeparatorY / 100) * ch)}px`
        : `${layoutResult.benchSeparatorY}%`;
      benchDiv.style.width = needsCanvasScroll ? `${cw}px` : '';
      if (benchLbl) benchLbl.textContent = `${td('graph.dormantBench')} · ${layoutResult.dormantCount}`;
      benchDiv.classList.add('visible');
    } else {
      benchDiv.style.width = '';
      benchDiv.classList.remove('visible');
    }
  }

  const targetPositions = {};
  const startPositions = {};
  let maxPosDelta = 0;
  for (const a of visibleAgents) {
    const pos = layoutResult.positions[a.id];
    if (pos) {
      startPositions[a.id] = { x: a.x, y: a.y };
      targetPositions[a.id] = { x: pos.x, y: pos.y };
      const d = Math.hypot(pos.x - a.x, pos.y - a.y);
      if (d > maxPosDelta) maxPosDelta = d;
    }
  }

  const prefersReducedMotion = Boolean(
    browser.matchMedia && browser.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const shouldAnimateLayout = Boolean(
    viewState.hasInitialLayout &&
    !clustered && !viewState.clustered &&
    !prefersReducedMotion &&
    maxPosDelta >= 0.8 &&
    nodesLayer.querySelectorAll('.agent-node').length === AGENTS.length
  );

  if (!shouldAnimateLayout) {
    for (const a of visibleAgents) {
      if (targetPositions[a.id]) {
        a.x = targetPositions[a.id].x;
        a.y = targetPositions[a.id].y;
      }
    }
  }
  if (visibleAgents.length > 0) {
    viewState.hasInitialLayout = true;
  }
  viewState.clustered = clustered;

  const hasSliceMatch = currentSliceFilter !== 'all' && activeEdges.length > 0;
  const shouldDimByContext = Boolean(hoveredAgentId || hasSliceMatch);
  const existingNodes = nodesLayer.querySelectorAll('.agent-node');
  const allNodesMatch = existingNodes.length === AGENTS.length &&
    AGENTS.every(a => nodesLayer.querySelector(`.agent-node[data-agent-id="${a.id}"]`));
  if (allNodesMatch) {
    // Update in-place without recreating DOM nodes so animations (heart / Zzz...) and clicks are never interrupted!
    AGENTS.forEach(agent => {
      const el = nodesLayer.querySelector(`.agent-node[data-agent-id="${agent.id}"]`);
      if (!el) return;
      const isRigMatch = seatInRigScope(currentRigFilter, agent.id);
      const isHidden = hiddenNodeIds.has(agent.id) || !isRigMatch;
      el.style.display = isHidden ? 'none' : '';
      if (isHidden) return;
      const thermal = getContextThermal(agent.ctxPct, agent.ctxWindowSize);
      if (Number.isFinite(agent.retainedCtxPct)) thermal.label = tDeck(deckLang, 'insp.retainedContext', { pct: agent.retainedCtxPct });
      const isSelected = agent.id === selectedAgentId;
      const isDimmed = Boolean(shouldDimByContext && !connectedNodeIds.has(agent.id));
      const calmClass = agent.isAnomaly ? 'calm-anomaly' : 'calm-normal';
      const tier = layoutResult.tiers[agent.id] || 'active';
      const benchEdge = layoutResult.benchEdgeById[agent.id] || '';
      const ledClass =
        agent.state === 'urgent' ? 'led-urgent' :
        agent.state === 'working' ? 'led-working' :
        agent.state === 'waiting' ? 'led-waiting' : 'led-idle';

      el.className = `agent-node state-${agent.state} ${calmClass} ${isSelected ? 'selected' : ''} ${isDimmed ? 'dimmed' : ''}`;
      el.setAttribute('data-thermal-tier', thermal.tier || 'none');
      el.setAttribute('data-activity-tier', tier);
      if (benchEdge) el.setAttribute('data-bench-edge', benchEdge);
      else el.removeAttribute('data-bench-edge');
      el.style.left = `${agent.x}%`;
      el.style.top = `${agent.y}%`;
      const displayCtxColor = thermal.tier === 'crit' ? '#f59e0b' : thermal.color;
      const displayCtxGlow = thermal.tier === 'crit' ? 'rgba(245, 158, 11, 0.35)' : thermal.glow;
      el.style.setProperty('--ctx-color', displayCtxColor);
      el.style.setProperty('--ctx-glow', displayCtxGlow);
      el.style.setProperty('--ctx-fill-pct', `${thermal.pct}%`);
      el.style.setProperty('--ctx-fill-grad', getNodeThermalFillGrad(agent.ctxPct));

      const ledEl = el.querySelector('.status-led');
      if (ledEl) {
        ledEl.className = `status-led ${ledClass}`;
        const ledKey = stateIndicatorKey(agent, deckLang);
        if (ledEl.getAttribute('data-state-key') !== ledKey) {
          if (agent.state === 'working') {
            const count = workingTaskCount(agent.assignedWorkCount);
            const title = workingLabel(count, deckLang);
            ledEl.setAttribute('role', 'img');
            ledEl.setAttribute('title', title);
            ledEl.setAttribute('aria-label', title);
            const numberEl = ledEl.querySelector('.working-count');
            if (numberEl) {
              const text = String(count ?? '');
              if (numberEl.textContent !== text) numberEl.textContent = text;
            } else {
              ledEl.innerHTML = renderWorkingCardIndicator(count);
            }
          } else {
            ledEl.removeAttribute('aria-label');
            if (agent.state === 'urgent') {
              ledEl.setAttribute('role', 'button');
              ledEl.setAttribute('title', td('node.urgentBadgeTip'));
            } else {
              ledEl.removeAttribute('role');
              ledEl.removeAttribute('title');
            }
            ledEl.innerHTML = renderStateIndicatorHtml(agent, deps);
          }
          ledEl.setAttribute('data-state-key', ledKey);
        }
      }

      const dormantFlagEl = el.querySelector('.node-dormant-flag');
      if (dormantFlagEl) {
        const nextFlag = renderDormantFlagHtml(agent);
        if (dormantFlagEl.textContent !== nextFlag) {
          dormantFlagEl.textContent = nextFlag;
          dormantFlagEl.title = agent.activityLabel || '';
        }
      }

      const stripRigInCard = Boolean(singleRigScope(currentRigFilter) || clustered);
      const nameEl = el.querySelector('.node-name');
      if (nameEl) {
        const baseTitle = resolveCardTitle(agent);
        const nextTitle = stripRigInCard ? stripRigSuffixFromText(baseTitle, agent) : baseTitle;
        if (nameEl.textContent !== nextTitle) {
          nameEl.textContent = nextTitle;
        }
        nameEl.title = agent.id || baseTitle;
      }
      const roleEl = el.querySelector('.node-role');
      if (roleEl) {
        const nextRole = stripRigInCard ? stripRigSuffixFromText(agent.role, agent) : String(agent.role || '');
        if (roleEl.textContent !== nextRole) {
          roleEl.textContent = nextRole;
        }
      }

      const burn = computeBurn(agent, deckLang);
      const badgeRowEl = el.querySelector('.badge-row');
      if (badgeRowEl) {
        const nextSpecHtml = renderNodeSpecMetaHtml(agent, burn, deps);
        if (badgeRowEl.innerHTML !== nextSpecHtml) {
          badgeRowEl.innerHTML = nextSpecHtml;
        }
      }

      const ctxLabelEl = el.querySelector('.ctx-thermal-label');
      if (ctxLabelEl) {
        ctxLabelEl.textContent = thermal.label;
        ctxLabelEl.style.color = displayCtxColor;
      }

      const fillEl = el.querySelector('.ctx-bar-fill');
      if (fillEl) {
        fillEl.style.width = `${thermal.pct}%`;
        fillEl.style.background = displayCtxColor;
      }

      // Update integrated compact telemetry (Row 1 % + Row 2 tokens/traffic) in-place
      const ctxValEl = el.querySelector('.node-ctx-val');
      if (ctxValEl) {
        ctxValEl.className = getNodeCtxValClass(thermal, agent);
        const nextCtxTxt = getNodeCtxValText(agent, thermal, deckLang);
        if (ctxValEl.textContent !== nextCtxTxt) ctxValEl.textContent = nextCtxTxt;
        ctxValEl.title = thermal.label || '';
      }
      const metaRowEl = el.querySelector('.node-meta-row');
      if (metaRowEl) {
        const nextMetaHtml = renderNodeMetaRowHtml(agent, thermal, deps);
        if (metaRowEl.innerHTML !== nextMetaHtml) metaRowEl.innerHTML = nextMetaHtml;
      }
    });
  } else {
    nodesLayer.innerHTML = AGENTS.map(agent => renderNodeCardHtml(agent, { ...renderDeps, collapsedIdleIds: hiddenNodeIds, connectedNodeIds, layoutResult })).join('');
  }

  // Sync SVG viewBox with actual pixel canvas dimensions so 1 SVG unit = 1px
  // and clip every route segment to the exact outer border of each block along the center-to-center ray.
  if (svgEl) svgEl.setAttribute('viewBox', `0 0 ${cw} ${ch}`);

  // Measure DOM node boxes ONCE before drawing / animating to prevent Forced Synchronous Layout inside rAF!
  // Include outer glow/selection halo buffer so edge splines anchor cleanly outside borders & metric text.
  const cachedDomById = new Map();
  const cachedBoxSizes = {};
  nodesLayer.querySelectorAll('.agent-node').forEach(domEl => {
    const aid = domEl.getAttribute('data-agent-id');
    if (!aid) return;
    cachedDomById.set(aid, domEl);
    if (!isDetailed) {
      const expanded = aid === hoveredAgentId || aid === selectedAgentId ||
        domEl.classList.contains('selected') || domEl.matches?.(':hover');
      const tier = layoutResult.tiers[aid] || 'active';
      const title = resolveCardTitle(nodeMap[aid]);
      const cached = collapsedBoxes.get(aid);
      const box = expanded && cached?.title === title && cached.tier === tier
        ? cached : measureCompactBox(domEl, expanded, title, tier);
      if (box) collapsedBoxes.set(aid, box);
      const collapsed = box || estimateNodeBox(nodeMap[aid], tier);
      domEl.style.setProperty('--node-anchor-half-height', `${collapsed.height / 2}px`);
      domEl.style.setProperty('--node-collapsed-width', `${collapsed.width}px`);
    }
    const haloPad = domEl.classList.contains('selected') ? 7 : 2;
    const bounds = domEl.getBoundingClientRect?.();
    const width = bounds?.width || domEl.offsetWidth;
    const height = bounds?.height || domEl.offsetHeight;
    cachedBoxSizes[aid] = {
      hw: (width ? width / 2 : 80) + haloPad,
      hh: (height ? height / 2 : 18) + haloPad,
      cyOffset: !isDetailed ? (height - (collapsedBoxes.get(aid)?.height || height)) / 2 : 0
    };
  });

  const drawTopologyEdgesNow = (boxSizes = cachedBoxSizes) => {
    const nextEdgesHtml = renderTopologyEdgesHtml({ ...deps, nodeMap, collapsedIdleIds: hiddenNodeIds,
      cw, ch, boxSizes, layoutResult, hasSliceMatch, selectedAgentId });
    if (svgGroup.__lastHtml !== nextEdgesHtml) {
      svgGroup.innerHTML = nextEdgesHtml;
      svgGroup.__lastHtml = nextEdgesHtml;
    }
  };

  if (viewState.tweenRaf) {
    browser.cancelAnimationFrame(viewState.tweenRaf);
    viewState.tweenRaf = null;
  }

  if (shouldAnimateLayout) {
    const animDuration = 280;
    const t0 = browser.performance.now();
    const stepTween = (now) => {
      const p = Math.min(1, (now - t0) / animDuration);
      const ease = 1 - Math.pow(1 - p, 3);
      for (const a of visibleAgents) {
        const st = startPositions[a.id];
        const tg = targetPositions[a.id];
        if (!st || !tg) continue;
        a.x = st.x + (tg.x - st.x) * ease;
        a.y = st.y + (tg.y - st.y) * ease;
        const domEl = cachedDomById.get(a.id);
        if (domEl) {
          domEl.style.left = `${a.x}%`;
          domEl.style.top = `${a.y}%`;
        }
      }
      drawTopologyEdgesNow(cachedBoxSizes);
      if (p < 1) {
        viewState.tweenRaf = browser.requestAnimationFrame(stepTween);
      } else {
        viewState.tweenRaf = null;
      }
    };
    viewState.tweenRaf = browser.requestAnimationFrame(stepTween);
  } else {
    drawTopologyEdgesNow(cachedBoxSizes);
  }
}

export function renderSwimlanes({ visibleLanes, stageNames: STAGE_NAMES, currentSliceFilter, escapeHtml, deckLang = 'en', groupByEpic = false, epicHistory = null }) {
  const renderRow = (lane) => {
    const isSelectedSlice = currentSliceFilter === lane.id;
    const stagesHtml = STAGE_NAMES.map((stName, idx) => {
      let cls = '';
      let icon = '';
      if (idx < lane.currentStage) {
        cls = 'done';
        icon = '✓ ';
      } else if (idx === lane.currentStage) {
        cls = 'current';
        icon = '🟢 ';
      }
      return `<div class="stage-cell ${cls}" title="${escapeHtml(stName)}">${icon}${escapeHtml(stName)}</div>`;
    }).join('');

    const callsLabel = deckLang === 'en' ? 'calls' : 'выз.';
    const roundsLabel = deckLang === 'en' ? 'rounds' : 'кр.';
    const metricsSummary = `${lane.coder} • ${lane.turns} ${callsLabel} • QA: ${lane.qaRounds} ${roundsLabel}`;
    return `
      <div class="swimlane-row"
           style="--lane-pad:${lane.padPx}; --lane-bar:${lane.barPx}; --lane-color:${lane.color}; ${isSelectedSlice ? 'border-color:var(--cyan); box-shadow:0 0 12px rgba(0,240,255,0.28);' : ''}"
           data-slice="${escapeHtml(lane.id === currentSliceFilter ? 'all' : lane.id)}" onclick="setSliceFilter(this.getAttribute('data-slice'))">
        <div class="lane-info">
          <div class="lane-name" title="${escapeHtml(lane.name)}">${escapeHtml(lane.name)}</div>
          <div class="lane-metrics" title="${escapeHtml(metricsSummary)}">
            ${escapeHtml(lane.coder)} • ⚡ <b>${lane.turns} ${callsLabel}</b> • 🪃 <b>QA: ${lane.qaRounds} ${roundsLabel}</b>
          </div>
        </div>
        <div class="stages-track">${stagesHtml}</div>
      </div>
    `;
  };

  if (!groupByEpic) {
    return (Array.isArray(visibleLanes) ? visibleLanes : []).map(renderRow).join('');
  }

  const totalStages = Math.max(1, Array.isArray(STAGE_NAMES) ? STAGE_NAMES.length : 6);
  const annotated = inferEpicGroups((Array.isArray(visibleLanes) ? visibleLanes : []).map(lane => ({
    lane,
    slice: String(lane.id || lane.name || '').replace(/^slice:/i, '').trim(),
    explicitEpic: lane.epic || lane.mission || '',
    project: lane.project || '',
    rigId: (Array.isArray(lane.rigs) && lane.rigs[0]) || 'local'
  })));
  const byEpic = new Map();
  for (const item of annotated) {
    const key = item.epic || 'general';
    if (!byEpic.has(key)) byEpic.set(key, []);
    byEpic.get(key).push(item.lane);
  }
  const shiftUnit = deckLang === 'en' ? 'sh.' : 'см.';
  return [...byEpic.entries()].map(([epicName, lanes]) => {
    const doneCnt = lanes.filter(l => (Number(l.currentStage) || 0) >= totalStages - 1).length;
    const pct = lanes.length > 0 ? Math.round((doneCnt / lanes.length) * 100) : 0;
    const hist = epicHistory && epicHistory[epicName];
    const spanBadge = hist && hist.shiftsSpan >= 2
      ? `<span class="swim-epic-shifts">🕒 ${hist.shiftsSpan} ${shiftUnit}</span>`
      : '';
    return `
      <div class="swim-epic-group" data-epic="${escapeHtml(epicName)}">
        <div class="swim-epic-header">
          <span class="swim-epic-title">📦 ${escapeHtml(epicName)}</span>
          <span class="swim-epic-meta">${doneCnt}/${lanes.length} · ${pct}%</span>
          ${spanBadge}
        </div>
        ${lanes.map(renderRow).join('')}
      </div>
    `;
  }).join('');
}

export function renderSwimlanesSummaryChips({ visibleLanes, stageNames: STAGE_NAMES, currentSliceFilter, escapeHtml }) {
  const totalStages = Math.max(1, Array.isArray(STAGE_NAMES) ? STAGE_NAMES.length : 6);
  return (Array.isArray(visibleLanes) ? visibleLanes : []).map(lane => {
    const isSelected = currentSliceFilter === lane.id;
    const stageIdx = Math.max(0, Math.min(totalStages - 1, Number(lane.currentStage) || 0));
    const stageLabel = (Array.isArray(STAGE_NAMES) && STAGE_NAMES[stageIdx]) ? STAGE_NAMES[stageIdx] : `${stageIdx + 1}/${totalStages}`;
    const cleanName = String(lane.name || lane.id || '').replace(/^[^\p{L}\p{N}]+/u, '').trim() || String(lane.id || '');
    const tip = `${cleanName} — ${stageLabel} (${lane.turns || 0} / QA: ${lane.qaRounds || 0})`;
    return `<button type="button" class="swim-chip${isSelected ? ' active' : ''}" style="--chip-color:${escapeHtml(lane.color || '#00f0ff')};" data-slice="${escapeHtml(lane.id === currentSliceFilter ? 'all' : lane.id)}" title="${escapeHtml(tip)}" onclick="event.stopPropagation(); setSliceFilter(this.getAttribute('data-slice'))"><span class="swim-chip-dot"></span><span class="swim-chip-name">${escapeHtml(cleanName)}</span><span class="swim-chip-step">${stageIdx + 1}/${totalStages}</span></button>`;
  }).join('');
}

export function computeEdgeFallbackAnchor(edge, wrapEl, agents) {
  if (!edge || !wrapEl) return null;
  const cw = wrapEl.scrollWidth || wrapEl.clientWidth || 0;
  const ch = wrapEl.scrollHeight || wrapEl.clientHeight || 0;
  if (!cw || !ch) return null;
  const fromNode = agents.find(a => a.id === edge.from);
  const toNode = agents.find(a => a.id === edge.to);
  if (fromNode && toNode && [fromNode.x, fromNode.y, toNode.x, toNode.y].every(Number.isFinite)) {
    return {
      x: Math.max(0, Math.min(cw, (((fromNode.x + toNode.x) / 2) / 100) * cw)),
      y: Math.max(0, Math.min(ch, (((fromNode.y + toNode.y) / 2) / 100) * ch))
    };
  }
  return { x: cw / 2, y: ch / 2 };
}

export function positionEdgeXrayDrawer(drawer, { edge, anchor: cursorAnchor, agents }) {
  if (!drawer || drawer.style.display === 'none') return;
  const wrapEl = drawer.parentElement;
  if (!wrapEl) return;
  const anchor = cursorAnchor || computeEdgeFallbackAnchor(edge, wrapEl, agents);
  if (!anchor) return;
  const cw = wrapEl.clientWidth || 0;
  const ch = wrapEl.clientHeight || 0;
  const pw = drawer.offsetWidth || 340;
  const ph = drawer.offsetHeight || 220;
  const scrollLeft = wrapEl.scrollLeft || 0;
  const scrollTop = wrapEl.scrollTop || 0;
  const pos = typeof computeAnchoredPopoverRect === 'function'
    ? computeAnchoredPopoverRect({
        anchorX: anchor.x - scrollLeft,
        anchorY: anchor.y - scrollTop,
        containerW: cw,
        containerH: ch,
        popoverW: pw,
        popoverH: ph,
        pad: 12,
        offset: 16
      })
    : { left: 12, top: 12, placement: 'clamped' };
  drawer.style.left = `${pos.left + scrollLeft}px`;
  drawer.style.top = `${pos.top + scrollTop}px`;
  drawer.style.right = 'auto';
  drawer.setAttribute('data-placement', pos.placement);
}

export function renderEdgeXray(edge, {
  pairEnvelopes: PAIR_ENVELOPES, openQueue: LIVE_OPEN_QUEUE, expandedXrayEnvelopes,
  extractItemContextMeta, formatEnvelopeClock, ageLabel, shortSeat, escapeHtml, td,
  CMD_COPY_LABEL_HTML, renderContextBadgesHtml
}) {
  if (!edge) return '';
  const key = [edge.from, edge.to].sort().join(' <-> ');
  const histEnvs = Array.isArray(PAIR_ENVELOPES[key]) ? PAIR_ENVELOPES[key] : [];
  const openRows = LIVE_OPEN_QUEUE.filter(q =>
    (q.sourceSession === edge.from && q.destinationSession === edge.to) ||
    (q.sourceSession === edge.to && q.destinationSession === edge.from)
  );

  // 1. Merge & deduplicate live + history envelopes by qitemId (live never duplicates into history!)
  const byId = new Map();
  for (const h of histEnvs) {
    const id = h.id || `${h.from}|${h.to}|${h.slice}|${h.state}|${h.updatedAt}`;
    byId.set(id, {
      id: h.id || '',
      from: h.from || '',
      to: h.to || '',
      slice: h.slice || '',
      state: h.state || 'done',
      summary: h.summary || '',
      createdAt: h.createdAt || '',
      updatedAt: h.updatedAt || h.createdAt || '',
      blockedOn: h.blockedOn || '',
      blockedOnQitemId: h.blockedOnQitemId || '',
      handedOffFrom: h.handedOffFrom || '',
      handedOffTo: h.handedOffTo || '',
      parent: h.parent || '',
      project: h.project || '',
      mission: h.mission || '',
      gate: h.gate || '',
      bodyContextRef: h.bodyContextRef || '',
      evidenceRef: h.evidenceRef || '',
      targetRepo: h.targetRepo || '',
      isLive: false
    });
  }
  for (const q of openRows) {
    const id = q.qitemId || q.id || '';
    const prev = id ? byId.get(id) : null;
    const meta = typeof extractItemContextMeta === 'function' ? extractItemContextMeta(q) : {};
    const slice = meta.slice || (prev && prev.slice) || '';
    const ts = q.tsUpdated || q.tsCreated || q.updatedAt || q.createdAt || (prev && prev.updatedAt) || '';
    byId.set(id || `live-${Math.random()}`, {
      id,
      from: q.sourceSession || (prev && prev.from) || '',
      to: q.destinationSession || (prev && prev.to) || '',
      slice,
      state: q.state || 'in-progress',
      summary: q.summary || q.title || q.subject || (prev && prev.summary) || '',
      createdAt: q.tsCreated || q.createdAt || (prev && prev.createdAt) || ts,
      updatedAt: ts,
      blockedOn: meta.blockedOn || (prev && prev.blockedOn) || '',
      blockedOnQitemId: meta.blockedOnQitemId || (prev && prev.blockedOnQitemId) || '',
      handedOffFrom: meta.handedOffFrom || (prev && prev.handedOffFrom) || '',
      handedOffTo: meta.handedOffTo || (prev && prev.handedOffTo) || '',
      parent: meta.parent || (prev && prev.parent) || '',
      project: meta.project || (prev && prev.project) || '',
      mission: meta.mission || (prev && prev.mission) || '',
      gate: meta.gate || (prev && prev.gate) || '',
      bodyContextRef: meta.bodyContextRef || (prev && prev.bodyContextRef) || '',
      evidenceRef: meta.evidenceRef || (prev && prev.evidenceRef) || '',
      targetRepo: meta.targetRepo || (prev && prev.targetRepo) || '',
      isLive: true
    });
  }

  // 2. Pack history inside each logical envelope (grouped by slice when present, else by id)
  const groupsMap = new Map();
  for (const ev of byId.values()) {
    const gKey = ev.slice ? `slice:${ev.slice}` : `id:${ev.id}`;
    if (!groupsMap.has(gKey)) groupsMap.set(gKey, { key: gKey, slice: ev.slice, events: [] });
    groupsMap.get(gKey).events.push(ev);
  }

  const envelopes = Array.from(groupsMap.values()).map(g => {
    g.events.sort((a, b) => {
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      return (Date.parse(b.updatedAt || b.createdAt || 0) || 0) - (Date.parse(a.updatedAt || a.createdAt || 0) || 0);
    });
    g.lead = g.events[0];
    g.hasLive = g.events.some(e => e.isLive);
    g.latestTs = Math.max(...g.events.map(e => Date.parse(e.updatedAt || e.createdAt || 0) || 0));
    return g;
  }).sort((a, b) => {
    if (a.hasLive !== b.hasLive) return a.hasLive ? -1 : 1;
    return b.latestTs - a.latestTs;
  });

  const stateColor = (st, live) =>
    live || st === 'in-progress' ? '#34d399' :
    st === 'canceled' ? '#fda4af' :
    st === 'blocked' ? '#fb923c' :
    st === 'pending' ? '#fbbf24' : '#64748b';

  const cardStateClass = (st, live) =>
    live || st === 'in-progress' ? 'is-live' :
    (st === 'blocked' || st === 'pending' || st === 'canceled') ? 'is-blocked' : 'is-done';

  const cardsHtml = envelopes.map(env => {
    const lead = env.lead;
    const hasHistory = env.events.length > 1;
    const isExpanded = hasHistory && expandedXrayEnvelopes.has(env.key);
    const leadTs = formatEnvelopeClock(lead.updatedAt || lead.createdAt);
    const leadAge = ageLabel(lead.updatedAt || lead.createdAt);
    const leadShortId = String(lead.id || '').slice(-8);
    const leadSummary = lead.summary || td('xray.emptySummary', { id: leadShortId || '—' });
    const cardState = cardStateClass(lead.state, env.hasLive);
    const isQuietDone = cardState === 'is-done';

    const timelineHtml = isExpanded ? `
      <div class="env-history-timeline">
        ${env.events.map(ev => {
          const c = stateColor(ev.state, ev.isLive);
          const ts = formatEnvelopeClock(ev.updatedAt || ev.createdAt);
          const age = ageLabel(ev.updatedAt || ev.createdAt);
          const sid = String(ev.id || '').slice(-8);
          return `
            <div class="env-history-row">
              <div class="env-history-row-head">
                <span style="color:#e2e8f0; font-weight:700;">${escapeHtml(shortSeat(ev.from))} ▶ ${escapeHtml(shortSeat(ev.to))}</span>
                <span style="display:flex; align-items:center; gap:5px;">
                  <span style="color:${c}; font-weight:700;">${ev.isLive ? '● ' : ''}${escapeHtml(ev.state)}</span>
                  ${ts ? `<span style="color:#94a3b8;">${escapeHtml(ts)}${age ? ` · ${escapeHtml(age)}` : ''}</span>` : ''}
                  ${ev.id ? `<button type="button" class="env-copy-btn" title="rig queue show ${escapeHtml(ev.id)} --full" data-cmd="${escapeHtml('rig queue show ' + ev.id + ' --full')}" onclick="event.stopPropagation(); copyCmd(this.getAttribute('data-cmd'))">${CMD_COPY_LABEL_HTML}</button>` : ''}
                </span>
              </div>
              <div style="font-size:11px; color:#cbd5e1; line-height:1.35;">${escapeHtml(ev.summary || td('xray.emptySummary', { id: sid || '—' })).slice(0, 260)}</div>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    return `
      <div class="insp-stat xray-env-card ${cardState}" data-xray-state="${cardState}" style="border-left-color:${stateColor(lead.state, env.hasLive)};${hasHistory ? ' cursor:pointer;' : ''}"${hasHistory ? ` data-env-key="${escapeHtml(env.key)}" onclick="event.stopPropagation(); toggleXrayEnvelope(this.getAttribute('data-env-key'))" title="${escapeHtml(td('xray.historyHint'))}"` : ''}>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-family:var(--font-mono); font-size:10.5px; font-weight:700; flex-wrap:wrap;">
          <span style="color:${isQuietDone ? '#cbd5e1' : '#7dd3fc'};">${escapeHtml(shortSeat(lead.from))} ▶ ${escapeHtml(shortSeat(lead.to))}</span>
          <span style="display:flex; align-items:center; gap:5px;">
            <span style="color:${stateColor(lead.state, env.hasLive)};">${env.hasLive ? '● ' : ''}${escapeHtml(lead.state)}</span>
            ${leadTs ? `<span style="color:#94a3b8; font-weight:500;">${escapeHtml(leadTs)}${leadAge ? ` · ${escapeHtml(leadAge)}` : ''}</span>` : ''}
          </span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:4px; flex-wrap:wrap;">
          <span style="font-family:var(--font-mono); font-size:10.5px; color:${isQuietDone ? '#94a3b8' : '#fde68a'};">
            ${env.slice ? `🏷️ ${escapeHtml(env.slice)}` : `📨 #${escapeHtml(leadShortId || 'qitem')}`}
          </span>
          <span style="display:flex; align-items:center; gap:5px;">
            ${hasHistory ? `<span class="env-history-toggle ${isExpanded ? 'open' : ''}">📜 ${td('xray.eventsCount', { n: env.events.length })} ${isExpanded ? '▴' : '▾'}</span>` : ''}
            ${lead.id ? `<button type="button" class="env-copy-btn" style="border-color:rgba(56,189,248,0.34); color:#7dd3fc;" title="${escapeHtml(td('ctx.openTip'))}" data-qid="${escapeHtml(lead.id)}" onclick="event.stopPropagation(); openQueueItemContext(this.getAttribute('data-qid'))">${escapeHtml(td('ctx.openBtn'))}</button>` : ''}
            ${lead.id ? `<button type="button" class="env-copy-btn" title="rig queue show ${escapeHtml(lead.id)} --full" data-cmd="${escapeHtml('rig queue show ' + lead.id + ' --full')}" onclick="event.stopPropagation(); copyCmd(this.getAttribute('data-cmd'))">${CMD_COPY_LABEL_HTML}</button>` : ''}
          </span>
        </div>
        ${renderContextBadgesHtml(lead)}
        <div style="font-size:11.5px; color:${isQuietDone ? '#94a3b8' : '#cbd5e1'}; line-height:1.38; margin-top:4px;">${escapeHtml(leadSummary).slice(0, 320)}</div>
        ${timelineHtml}
      </div>
    `;
  }).join('');

  const hasAnyLive = Boolean(edge.liveActive) || envelopes.some(e => e.hasLive);
  return `
    <div class="xray-head">
      <span class="xray-head-title">${td('xray.title')}</span>
      <span style="display:flex; align-items:center; gap:6px;">
        <button type="button" class="widget-hint" data-hint-key="hint.xray" aria-label="Info">?</button>
        <button type="button" class="action-pill xray-close-btn" onclick="closeEdgeXray()">✕</button>
      </span>
    </div>
    <div class="xray-subhead">
      <span>${escapeHtml(shortSeat(edge.from))} ⇄ ${escapeHtml(shortSeat(edge.to))}</span>
      <span style="color:#64748b;">•</span>
      <span>${td('xray.totalCalls')} <b style="color:${hasAnyLive ? '#6ee7b7' : '#e2e8f0'}">${edge.calls || 0}</b></span>
    </div>
    ${envelopes.length ? cardsHtml : `<div style="font-size:11.5px; color:#94a3b8; margin-top:6px;">${td('xray.noHistory')}</div>`}
  `;
}
