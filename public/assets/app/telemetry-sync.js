// RigCommander SSE Telemetry Stream, Live Tmux Capture, Triage Strip & Provider Reservoirs.
// ===== SSE Push Stream (/api/events) + Deduplicated Live TMUX Stream (/api/capture/stream) (ADR-0016) =====
let telemetrySseSource = null;
let telemetrySseConnected = false;
let telemetrySseFailures = 0;
let telemetrySseRig = '';
let telemetrySseRetryMs = 2000;
let telemetrySseRetryTimer = null;
let sseRefreshDebounceTimer = null;

let tmuxStreamSource = null;
let tmuxStreamSeat = '';
let tmuxStreamConnected = false;
let tmuxStreamRetryTimer = null;

function updateLiveConnectionBadgeUi(hasLive, discoveryMode) {
  if (!IS_OFFLINE_DEMO) { updateStartupPresentation(); return; }
  if (IS_OFFLINE_DEMO) { syncDemoHeader(); return; }
  const badge = document.getElementById('liveConnectionBadge');
  if (!badge) return;
  const connSuffix = location.port ? `:${location.port}` : (location.protocol === 'https:' ? 'HTTPS' : ':7440');
  if (hasLive) {
    const modeBase = discoveryMode === 'universal' ? 'LIVE UNIVERSAL' : 'LIVE';
    const transportTag = telemetrySseConnected ? 'SSE' : 'API';
    badge.textContent = `● ${modeBase} ${transportTag} ${connSuffix}`;
    badge.classList.remove('offline');
  } else {
    badge.textContent = deckLang === 'en' ? `✨ DEMO SANDBOX ${connSuffix}` : `✨ ДЕМО-ПЕСОЧНИЦА ${connSuffix}`;
    badge.classList.add('offline');
  }
}

function updateTmuxStreamBadgeUi() {
  const inspBadge = document.getElementById('inspTmuxStreamBadge');
  const streamSeat = AGENTS.find(a => a.id === tmuxStreamSeat);
  const inspActive = Boolean(tmuxStreamConnected && tmuxStreamSeat === selectedAgentId && streamSeat && streamSeat.operationalState !== 'disconnected');
  if (inspBadge) {
    inspBadge.textContent = td('sse.streamLive');
    inspBadge.title = td('sse.streamTip');
    inspBadge.style.display = inspActive ? 'inline-flex' : 'none';
  }
  const modalTitle = document.getElementById('terminalModalTitle');
  if (modalTitle && modalSeatId) {
    const modalStreaming = Boolean(tmuxStreamConnected && tmuxStreamSeat === modalSeatId);
    const suffix = modalStreaming
      ? ` • ${td('sse.streamLive')}`
      : ` • ${deckLang === 'en' ? '80 lines' : '80 строк'}`;
    modalTitle.textContent = `🖥️ LIVE TMUX • ${modalSeatId}${suffix}`;
  }
}

function applyIncomingTmuxScreen(seatId, screenText) {
  const curAgent = AGENTS.find(x => x.id === seatId);
  if (curAgent?.operationalState === 'disconnected') return;
  const text = typeof screenText === 'string' && screenText.length > 0 ? screenText : '(Пустой экран терминала)';
  lastScreenBySeat[seatId] = text;
  recordSeatCaptureMeta(seatId, text);

  if (selectedAgentId === seatId) {
    liveScreenCapture = text;
    const box = document.getElementById('tmuxScreenBox');
    InspectorView.updateTerminalScreen(box, text);
    if (curAgent && curAgent.state === 'urgent') {
      const elDiag = document.getElementById('inspSeatDiagnosis');
      if (elDiag) {
        const diagHtml = InspectorView.renderSeatDiagnosisHtml(getInspectorViewDeps(), curAgent);
        if (elDiag.getAttribute('data-cache-key') !== diagHtml) {
          elDiag.innerHTML = diagHtml;
          elDiag.setAttribute('data-cache-key', diagHtml);
        }
      }
    }
    const promptOptsBar = document.getElementById('inspectorPromptOptionsBar');
    if (promptOptsBar) {
      const isReadOnlySwarm = Boolean(curAgent?.capabilities && curAgent.capabilities.canSendKeys === false && curAgent.capabilities.readOnlyBoard === true);
      const hasTopInline = Boolean(document.getElementById('inspDiagInlineHitl'));
      const nextOpts = (isReadOnlySwarm || hasTopInline) ? '' : renderInteractivePromptOptionsHtml(seatId, text, 'cmdSendStatus');
      InspectorView.updateInspectorPromptOptions(promptOptsBar, nextOpts);
    }
    if (IS_LIVE && curAgent && typeof detectLiveHitlPrompt === 'function') {
      const liveHitl = detectLiveHitlPrompt(text);
      if (liveHitl.blocked && (curAgent.state !== 'urgent' || (liveHitl.commandPreview && curAgent.needsInputCommand !== liveHitl.commandPreview))) {
        curAgent.state = 'urgent';
        curAgent.needsInputCount = 1;
        curAgent.needsInputReason = liveHitl.reason || 'permission_prompt';
        curAgent.needsInputCommand = liveHitl.commandPreview || curAgent.needsInputCommand || '';
        curAgent.activityLabel = `🚨 NEEDS INPUT (${curAgent.needsInputCommand || curAgent.needsInputReason})`;
        curAgent.isAnomaly = true;
        renderTriageStrip();
        renderWaitRadarAndDecisions();
        renderTopology();
      }
    }
    const quickKeysBar = document.getElementById('ctrlQuickKeysBar');
    if (quickKeysBar && curAgent) {
      const qHtml = renderHarnessQuickKeys(curAgent, 'cmdSendStatus');
      if (quickKeysBar.getAttribute('data-cache-key') !== qHtml) {
        quickKeysBar.innerHTML = qHtml;
        quickKeysBar.setAttribute('data-cache-key', qHtml);
      }
    }
  }

  if (modalSeatId === seatId) {
    updateModalScreen(seatId, text);
  }
}

function scheduleSseTelemetryRefresh() {
  if (sseRefreshDebounceTimer) return;
  sseRefreshDebounceTimer = setTimeout(() => {
    sseRefreshDebounceTimer = null;
    refreshTelemetryNow();
  }, 220);
}

function disconnectTelemetryStream() {
  if (telemetrySseRetryTimer) {
    clearTimeout(telemetrySseRetryTimer);
    telemetrySseRetryTimer = null;
  }
  if (telemetrySseSource) {
    try { telemetrySseSource.close(); } catch {}
    telemetrySseSource = null;
  }
  telemetrySseConnected = false;
}

function connectTelemetryStream(forceReconnect = false) {
  if (IS_OFFLINE_DEMO || !IS_LIVE || !startupTelemetryFresh || !startupPageActive || telemetrySseFailures >= 3 || typeof EventSource !== 'function') return;
  if (!forceReconnect && telemetrySseSource) return;
  disconnectTelemetryStream();

  const url = '/api/events';
  try {
    const es = new EventSource(url);
    telemetrySseSource = es;
    es.addEventListener('ready', () => {
      telemetrySseConnected = true;
      telemetrySseRetryMs = 2000; telemetrySseFailures = 0;
      updateLiveConnectionBadgeUi(Boolean(window.ONTOLOGY_SNAPSHOT && window.ONTOLOGY_SNAPSHOT.hasLiveDaemonData), window.LIVE_DISCOVERY_MODE);
    });
    es.addEventListener('telemetry', () => {
      telemetrySseConnected = true;
      scheduleSseTelemetryRefresh();
    });
    es.addEventListener('invalidate', () => {
      telemetrySseConnected = true;
      scheduleSseTelemetryRefresh();
    });
    es.addEventListener('shift_event', (event) => {
      telemetrySseConnected = true;
      try { if (JSON.parse(event.data || '{}').kind === 'resilience_wake') resilienceUi?.refresh(); } catch {}
      const dig = document.getElementById('shiftDigestModal');
      if (dig && dig.classList.contains('open')) refreshShiftDigestModal();
    });
    es.addEventListener('auto_consent_state', (event) => {
      telemetrySseConnected = true;
      try { autoConsentUi?.handleSseEvent('auto_consent_state', JSON.parse(event.data || '{}')); } catch {}
    });
    es.addEventListener('auto_consent_pending', (event) => {
      telemetrySseConnected = true;
      try { autoConsentUi?.handleSseEvent('auto_consent_pending', JSON.parse(event.data || '{}')); } catch {}
    });
    es.addEventListener('auto_consent_resolved', (event) => {
      telemetrySseConnected = true;
      try { autoConsentUi?.handleSseEvent('auto_consent_resolved', JSON.parse(event.data || '{}')); } catch {}
    });
    es.onerror = () => {
      telemetrySseFailures++; startupTelemetryFresh = false; startupUi?.offline();
      telemetrySseConnected = false;
      updateLiveConnectionBadgeUi(Boolean(window.ONTOLOGY_SNAPSHOT && window.ONTOLOGY_SNAPSHOT.hasLiveDaemonData), window.LIVE_DISCOVERY_MODE);
      try { es.close(); } catch {}
      if (telemetrySseSource === es) telemetrySseSource = null;
      if (!IS_LIVE || !startupPageActive || telemetrySseFailures >= 3) return;
      const waitMs = telemetrySseRetryMs;
      telemetrySseRetryMs = Math.min(15000, telemetrySseRetryMs * 2);
      if (telemetrySseRetryTimer) clearTimeout(telemetrySseRetryTimer);
      telemetrySseRetryTimer = setTimeout(() => {
        telemetrySseRetryTimer = null;
        refreshTelemetryNow(true);
      }, waitMs);
    };
  } catch {
    telemetrySseConnected = false;
  }
}

function disconnectTmuxStream() {
  if (tmuxStreamRetryTimer) {
    clearTimeout(tmuxStreamRetryTimer);
    tmuxStreamRetryTimer = null;
  }
  if (tmuxStreamSource) {
    try { tmuxStreamSource.close(); } catch {}
    tmuxStreamSource = null;
  }
  tmuxStreamConnected = false;
  tmuxStreamSeat = '';
  updateTmuxStreamBadgeUi();
}

function syncTmuxStream() {
  if (!IS_LIVE || !startupTelemetryFresh || !startupPageActive || typeof EventSource !== 'function' || document.visibilityState === 'hidden') {
    if (tmuxStreamSource) disconnectTmuxStream();
    return;
  }
  const targetSeat = modalSeatId || (autoFollow ? selectedAgentId : '');
  if (!targetSeat || !/^[a-zA-Z0-9._@-]{1,140}$/.test(targetSeat)) {
    if (tmuxStreamSource) disconnectTmuxStream();
    return;
  }
  if (tmuxStreamSource && tmuxStreamSeat === targetSeat) {
    updateTmuxStreamBadgeUi();
    return;
  }
  disconnectTmuxStream();
  tmuxStreamSeat = targetSeat;
  try {
    const es = new EventSource(`/api/capture/stream?seat=${encodeURIComponent(targetSeat)}&lines=80`);
    tmuxStreamSource = es;
    es.addEventListener('ready', () => {
      tmuxStreamConnected = true;
      updateTmuxStreamBadgeUi();
    });
    es.addEventListener('screen', (ev) => {
      tmuxStreamConnected = true;
      updateTmuxStreamBadgeUi();
      try {
        const payload = JSON.parse(ev.data || '{}');
        if (payload && payload.seat === tmuxStreamSeat && typeof payload.screen === 'string') {
          applyIncomingTmuxScreen(payload.seat, payload.screen);
        }
      } catch {}
    });
    es.onerror = () => {
      tmuxStreamConnected = false;
      updateTmuxStreamBadgeUi();
      try { es.close(); } catch {}
      if (tmuxStreamSource === es) tmuxStreamSource = null;
      if (!IS_LIVE || document.visibilityState === 'hidden') return;
      if (tmuxStreamRetryTimer) clearTimeout(tmuxStreamRetryTimer);
      tmuxStreamRetryTimer = setTimeout(() => {
        tmuxStreamRetryTimer = null;
        syncTmuxStream();
      }, 3500);
    };
  } catch {
    tmuxStreamConnected = false;
  }
}

window.addEventListener('beforeunload', () => {
  disconnectTelemetryStream();
  disconnectTmuxStream();
  autoConsentUi?.destroy();
});

let telemetryFetchInFlight = false;
let telemetryRequest = 0;
let telemetryConsecutiveFailures = 0;
let lastHistoryRev = '';
let lastCachedHistory = null;
let lastGuidanceRev = '';
let lastCachedGuidance = null;
let lastGitRadarRev = '';
let lastCachedGitRadar = null;
let hasDoneInitialCapture = false;

async function refreshTelemetryNow(force = false) {
  if (IS_OFFLINE_DEMO) return;
  if ((telemetryFetchInFlight && !force) || !startupPageActive || document.visibilityState === 'hidden') return;
  telemetryFetchInFlight = true;
  const request = ++telemetryRequest;
  const startupFetch = startupRequest();
  let startupBridgeReplied = false;
  try {
    const qs = new URLSearchParams();
    if (lastHistoryRev && lastCachedHistory) qs.set('historyRev', lastHistoryRev);
    if (lastGuidanceRev && lastCachedGuidance) qs.set('guidanceRev', lastGuidanceRev);
    if (lastGitRadarRev && lastCachedGitRadar) qs.set('gitRadarRev', lastGitRadarRev);
    if (force) qs.set('force', '1');
    const qStr = qs.toString();
    const res = await deckFetch(`/api/telemetry${qStr ? `?${qStr}` : ''}`, { signal: startupFetch.signal, cache: 'no-store' });
    startupBridgeReplied = true;
    if (res.status === 401) {
      throw new Error('Telemetry authorization required');
    }
    if (!res.ok) throw new Error('Offline');
    const data = await res.json();
    if (request !== telemetryRequest) return;
    if (!Array.isArray(data.nodes) || !Array.isArray(data.availableRigs)) throw new Error('Invalid telemetry response');
    startupTelemetryFresh = true;
    startupUsageKnown = Object.values(data.seatUsage || {}).some(u => u && typeof u.totalTokens === 'number' && u.source !== 'none');
    startupUi?.telemetry(data);
    document.documentElement.dataset.startupReady = '1';
    syncReadOnlyModeUi(Boolean(data && data.readOnlyMode));
    if (data.historyUnchanged && lastCachedHistory) {
      data.history = lastCachedHistory;
    } else if (data.history) {
      lastCachedHistory = data.history;
      if (data.historyRev) lastHistoryRev = String(data.historyRev);
    }
    if (data.guidanceUnchanged && lastCachedGuidance) {
      data.seatGuidance = lastCachedGuidance;
    } else if (data.seatGuidance) {
      lastCachedGuidance = data.seatGuidance;
      if (data.guidanceRev) lastGuidanceRev = String(data.guidanceRev);
    }
    if (data.gitRadarUnchanged && lastCachedGitRadar) {
      data.gitRadar = lastCachedGitRadar;
    } else if (data.gitRadar) {
      lastCachedGitRadar = data.gitRadar;
      if (data.gitRadarRev) lastGitRadarRev = String(data.gitRadarRev);
    }
    const snapshot = buildOntologySnapshot(data, window.ONTOLOGY_SNAPSHOT);
    window.ONTOLOGY_SNAPSHOT = snapshot;
    window.LIVE_INTELLIGENCE = snapshot.intelligence;
    window.LIVE_SEAT_USAGE = data.seatUsage || {};
    window.LIVE_FLEET_USAGE = snapshot.fleetUsageSummary;
    window.LIVE_GIT_RADAR = snapshot.gitRadar || data.gitRadar || null;
    window.LIVE_SHIFT_META = data.shiftHistoryMeta || null;
    window.LIVE_SHIFT_LEDGER = data.shiftLedger || null;
    window.LIVE_SHIFT_DECISIONS = Array.isArray(data.shiftDecisionEvents) ? data.shiftDecisionEvents : [];
    window.LIVE_EVALUATOR_SUMMARY = data.evaluator || null;
    window.LIVE_TMUX_SOCKET = typeof data.tmuxSocket === 'string' ? data.tmuxSocket : '';
    window.LIVE_TMUX_SESSIONS = typeof data.tmuxSessions === 'string' ? data.tmuxSessions : '';
    if (typeof updateShiftDigestBadge === 'function') updateShiftDigestBadge();
    if (data.guardrails) {
      const prevPb = window.GUARDRAILS_STATE && window.GUARDRAILS_STATE.playbooks;
      window.GUARDRAILS_STATE = data.guardrails;
      if (window.GUARDRAILS_STATE.playbooks && !window.GUARDRAILS_STATE.playbooks.lastDryRun && prevPb && prevPb.lastDryRun) {
        window.GUARDRAILS_STATE.playbooks.lastDryRun = prevPb.lastDryRun;
      }
      updateGuardrailsBadge();
      const gm = document.getElementById('guardrailsModal');
      if (gm && gm.classList.contains('open') && activeGuardrailsTab === 'guardrails') renderGuardrailsModal();
    }
    if (data.evaluator && typeof syncEvaluatorTelemetry === 'function') {
      syncEvaluatorTelemetry(data.evaluator);
    }
    if (data.autoConsent) {
      autoConsentUi?.setState(data.autoConsent);
    }
    if (data.update && typeof syncAppUpdateState === 'function') {
      syncAppUpdateState(data.update);
    }

    window.LIVE_DISCOVERY_MODE = data.discoveryMode || 'none';
    const hasLiveDaemonData = snapshot.hasLiveDaemonData;
    updateLiveConnectionBadgeUi(hasLiveDaemonData, data.discoveryMode);

    if (Array.isArray(data.availableRigs)) applyRigCatalog(snapshot.rigs, snapshot.seats);

    const timeStr = new Date(snapshot.timestamp).toLocaleTimeString(deckLang === 'en' ? 'en-US' : 'ru-RU');
    const modeLabel = data.discoveryMode === 'universal' ? 'CLAUDE / CODEX / TMUX' : 'RIG DAEMON';
    document.getElementById('lastSyncSubtitle').textContent = td('hud.liveSub', { mode: modeLabel, time: timeStr });

    // Project canonical Ontology Seats & OccupantSessions onto topology AGENTS layout cards
    let workingCount = 0;
    let attnNodes = [];
    if (Array.isArray(data.nodes)) {
      if (Array.isArray(data.availableRigs) || (data.nodes.length > 0 && !hasPurgedSnapshotSeeds)) {
        hasPurgedSnapshotSeeds = true;
        const liveIds = new Set(Object.keys(snapshot.seatsById));
        const removedIds = new Set();
        for (let i = AGENTS.length - 1; i >= 0; i--) {
          if (!liveIds.has(AGENTS[i].id)) {
            removedIds.add(AGENTS[i].id);
            AGENTS.splice(i, 1);
          }
        }
        for (let i = EDGES.length - 1; i >= 0; i--) {
          if (removedIds.has(EDGES[i].from) || removedIds.has(EDGES[i].to)) {
            EDGES.splice(i, 1);
          }
        }
        if (removedIds.has(selectedAgentId)) {
          const seatPrefix = String(selectedAgentId).split('@')[0] + '@';
          const scopedSeats = snapshot.seats.filter(s => inCurrentRig(s.seatId));
          const liveMatch = scopedSeats.find(s => s.seatId.startsWith(seatPrefix) && s.operationalState !== 'disconnected' && !s.intentionallyStopped);
          const preferredLive = scopedSeats.find(s => s.state === 'urgent' && s.operationalState !== 'disconnected') ||
            scopedSeats.find(s => s.state === 'working' && s.operationalState !== 'disconnected') ||
            scopedSeats.find(s => s.operationalState !== 'disconnected' && !s.intentionallyStopped) ||
            (currentRigFilter === 'all' ? snapshot.seats[0] : scopedSeats[0]);
          selectedAgentId = (liveMatch && liveMatch.seatId) || (preferredLive && preferredLive.seatId) || '';
          hasDoneInitialCapture = true;
          if (selectedAgentId) fetchTerminalCapture(selectedAgentId, true);
        }
        const nl = document.getElementById('nodesLayer');
        if (nl && removedIds.size) nl.innerHTML = '';
      }
      for (const liveNode of data.nodes) {
        const target = ensureDynamicAgent(liveNode);
        if (!target) continue;
        const seat = snapshot.seatsById[target.id];
        const sess = snapshot.sessionsBySeatId[target.id];
        if (!seat || !sess) continue;

        // Project OccupantSession
        target.ctxPct = sess.ctxPct;
        target.retainedCtxPct = sess.retainedCtxPct;
        target.ctxWindowSize = sess.ctxWindowSize;
        target.ctxUsedTokens = sess.ctxUsedTokens;
        target.ctxSource = sess.ctxSource;
        target.ctxSampledAt = sess.ctxSampledAt;
        target.ctxHistory = sess.ctxHistory;
        target.lastSwapAt = sess.lastSwapAt;
        target.compactionsCount = sess.compactionsCount;
        target.recapSnippet = sess.recapSnippet;
        target.recapText = sess.recapText || '';
        target.usage = sess.usage;
        target.model = sess.model;
        if (sess.effort) target.effort = sess.effort;
        target.detectedHarness = liveNode.detectedHarness || null;
        target.detectedModel = liveNode.detectedModel || null;

        // Project Seat
        target.harness = seat.harness;
        target.state = seat.state;
        if (seat.operationalState === 'disconnected') {
          delete lastScreenBySeat[target.id];
          if (selectedAgentId === target.id) liveScreenCapture = '';
        }
        target.operationalState = seat.operationalState;
        target.lifecycleState = seat.lifecycleState;
        target.intentionallyStopped = Boolean(seat.intentionallyStopped);
        target.hasLivePane = seat.hasLivePane;
        target.activityLabel = seat.activityLabel;
        target.needsInputCount = seat.needsInputCount;
        target.needsInputReason = seat.needsInputReason;
        target.needsInputCommand = seat.needsInputCommand || '';
        target.parkedData = seat.parkedData;
        target.parkedReason = seat.parkedReason;
        target.shellExited = Boolean(seat.shellExited);
        target.isAnomaly = seat.isCalmVisible;
        target.assignedWorkCount = seat.assignedWorkCount;
        target.inProgressWorkCount = seat.inProgressWorkCount;
        target.pendingWorkCount = seat.pendingWorkCount;
        target.callsIn = seat.callsIn;
        target.callsOut = seat.callsOut;
        target.lastActivityAt = seat.lastActivityAt;
        target.tmuxAttachCommand = seat.tmuxAttachCommand;
        target.hasLivePane = seat.hasLivePane !== false;
        target.capabilities = seat.capabilities || liveNode.capabilities || null;
        target.swarmMeta = seat.swarmMeta || liveNode.swarmMeta || null;
        target.providerKind = seat.providerKind || liveNode.providerKind || '';
        target.schemaDrift = Boolean(seat.schemaDrift || liveNode.schemaDrift);
        target.providerDrift = seat.providerDrift || liveNode.providerDrift || null;
        target.git = seat.git || null;
        if (seat.guidance) target.guidance = seat.guidance;

        if (seat.state === 'urgent') attnNodes.push(target);
        if (seat.state === 'working') workingCount++;
      }
    }

    window.LIVE_CONTROL_PLANE = data.controlPlane || null;
    window.LIVE_PROVIDER_DRIFT = data.providerDrift || null;
    window.LIVE_SWARMS = Array.isArray(data.swarms) ? data.swarms : [];
    const openQueue = Array.isArray(data.activeQueue) ? data.activeQueue : [];
    LIVE_OPEN_QUEUE = openQueue;
    window.LIVE_RAW_NODES = Array.isArray(data.nodes) ? data.nodes : [];
    const wasLive = IS_LIVE;
    IS_LIVE = true;
    if (!AGENTS.some(a => a.id === selectedAgentId && inCurrentRig(a.id))) {
      const scopedAgents = AGENTS.filter(a => inCurrentRig(a.id));
      const liveAgents = scopedAgents.filter(a => a.operationalState !== 'disconnected' && !a.intentionallyStopped);
      const best = liveAgents.find(a => a.state === 'urgent') ||
        liveAgents.find(a => a.state === 'working') ||
        liveAgents[0] ||
        scopedAgents[0] ||
        AGENTS[0];
      selectedAgentId = best?.id || '';
    }
    if (!wasLive) resilienceUi?.refresh();
    if (resilienceUi && typeof resilienceUi.setControlPlane === 'function') {
      resilienceUi.setControlPlane(data.controlPlane || null);
    }
    liveServerVersion = typeof data.update?.currentVersion === 'string' ? data.update.currentVersion : '';
    syncStaleTabPill();
    if (typeof updatePaletteTriageBadge === 'function') updatePaletteTriageBadge();
    if (typeof syncDemoQuestVisibility === 'function') syncDemoQuestVisibility();
    if (data.history && data.history.pairEnvelopes) PAIR_ENVELOPES = data.history.pairEnvelopes;
    window.LIVE_GANTT = (data.history && Array.isArray(data.history.ganttItems)) ? data.history.ganttItems : [];

    // Update active queue envelopes (empty queue → empty list, no stale snapshot)
    {
      LIVE_QITEMS = openQueue.map(q => {
        const meta = typeof extractItemContextMeta === 'function' ? extractItemContextMeta(q) : {};
        const sliceTag = (q.tags || []).find(t => t.startsWith('slice:')) || (meta.project ? `project:${meta.project}` : 'project:core-platform');
        const isWorking = q.state === 'in-progress';
        return {
          id: q.qitemId,
          state: `${q.state} (${(q.pickup && q.pickup.state) || '—'})`,
          color: isWorking ? '#00ff9d' : '#f59e0b',
          fromId: q.sourceSession || '',
          toId: q.destinationSession || '',
          from: shortSeat(q.sourceSession || ''),
          to: shortSeat(q.destinationSession || ''),
          slice: sliceTag,
          ts: q.tsUpdated || q.tsCreated || q.updatedAt || q.createdAt || '',
          blockedOn: meta.blockedOn || '',
          blockedOnQitemId: meta.blockedOnQitemId || '',
          handedOffFrom: meta.handedOffFrom || '',
          handedOffTo: meta.handedOffTo || '',
          parent: meta.parent || '',
          project: meta.project || '',
          mission: meta.mission || '',
          gate: meta.gate || '',
          bodyContextRef: meta.bodyContextRef || '',
          evidenceRef: meta.evidenceRef || '',
          targetRepo: meta.targetRepo || '',
          summary: q.summary || q.title || q.subject || ''
        };
      });

      // Dynamically discover and register edges for active queue rows
      for (const q of openQueue) {
        if (q.sourceSession && q.destinationSession && q.sourceSession !== q.destinationSession) {
          const nodeA = AGENTS.find(a => a.id === q.sourceSession);
          const nodeB = AGENTS.find(a => a.id === q.destinationSession);
          if (nodeA && nodeB) {
            ensureEdge(q.sourceSession, q.destinationSession, 1, (q.tags && q.tags[0]) || 'all');
          }
        }
      }
    }

    // Dynamically discover edges from historical pair counts
    if (data.history && data.history.pairCounts) {
      for (const [pairKey, count] of Object.entries(data.history.pairCounts)) {
        if (typeof count !== 'number' || count <= 0) continue;
        const seats = pairKey.split(' <-> ').map(s => s.trim());
        if (seats.length === 2 && seats[0] !== seats[1]) {
          const nodeA = AGENTS.find(a => a.id === seats[0]);
          const nodeB = AGENTS.find(a => a.id === seats[1]);
          if (nodeA && nodeB) {
            ensureEdge(seats[0], seats[1], count);
          }
        }
      }
    }

    // Ensure structural topology highways exist for multi-seat rigs even when system noise crowds queue history
    syncStructuralRigEdges();

    // Register additive @mention edges discovered in native /swarm boards & multi-agent trees
    if (Array.isArray(data.swarmEdges)) {
      for (const se of data.swarmEdges) {
        if (se && se.from && se.to && se.from !== se.to) {
          const nodeA = AGENTS.find(a => a.id === se.from);
          const nodeB = AGENTS.find(a => a.id === se.to);
          if (nodeA && nodeB) {
            const ed = ensureEdge(se.from, se.to, se.calls || 1, se.slice || 'all', se.freqLabel || '', '#38bdf8');
            if (ed) ed.isSwarmEdge = true;
          }
        }
      }
    }

    // In Universal Mode (no OpenRig queue): clear demo-only slice swimlanes (positions are handled by computeTopologyLayout)
    if (data.discoveryMode === 'universal' && openQueue.length === 0) {
      SLICES_LANES = [];
      currentSliceFilter = 'all';
    }

    // Sync EDGES semantics strictly with live node states & activeQueue:
    // Only in-progress / actively-worked tasks animate green; blocked (🚧), parked (🅿️), held (⏸️), pending (⏳) stay static!
    const seatStatesById = Object.fromEntries(snapshot.seats.map(seat => [seat.seatId, seat.state]));
    const parkedSeatsById = Object.fromEntries(snapshot.seats.map(seat => [seat.seatId, Boolean(seat.parkedData?.parked)]));
    for (const edge of EDGES) {
      const destState = seatStatesById[edge.to];
      const directRows = openQueue.filter(q =>
        (q.sourceSession === edge.from && q.destinationSession === edge.to) ||
        (q.sourceSession === edge.to && q.destinationSession === edge.from)
      );
      const fromRig = edge.from.includes('@') ? edge.from.slice(edge.from.lastIndexOf('@')) : '';
      const toRig = edge.to.includes('@') ? edge.to.slice(edge.to.lastIndexOf('@')) : '';
      const isDispatchToWorkingCoder =
        fromRig && fromRig === toRig &&
        (/(^|-)(owner|operator)@/.test(edge.from)) &&
        /coder/i.test(edge.to) &&
        (destState === 'working' || (!destState && openQueue.some(q => q.destinationSession === edge.to && q.state === 'in-progress')));

      const classified = classifyEdgeQueueStatus(directRows, { seatStatesById, parkedSeatsById, isDispatchToWorkingCoder });
      edge.stalledInProgress = Boolean(classified.stalledInProgress);
      edge.queueStatus = classified.status;
      edge.liveActive = Boolean(classified.animated);
      edge.color = classified.color;
      edge.marker = classified.marker;
      edge.statusIcon = classified.icon;
      edge.statusLabel = deckLang === 'en' ? (classified.labelEn || classified.status) : (classified.labelRu || classified.status);
      if (classified.tag) edge.slice = classified.tag;
      // Align arrow direction with the authoritative queue row (source -> destination)
      if (classified.sourceSession && classified.destinationSession &&
          classified.sourceSession === edge.to && classified.destinationSession === edge.from) {
        edge.from = classified.sourceSession;
        edge.to = classified.destinationSession;
      }
      const stateMeta = classified.rowState
        ? `${classified.rowState}${classified.pickupState ? ` / ${classified.pickupState}` : ''}`
        : edge.statusLabel;
      edge.statusTooltip = classified.summary
        ? `${classified.icon} ${stateMeta.toUpperCase()} — ${classified.summary}`
        : `${classified.icon} ${stateMeta.toUpperCase()} (${shortSeat(edge.from)} → ${shortSeat(edge.to)})`;
    }

    // Update recent decisions from TSV
    if (Array.isArray(data.decisions)) {
      RECENT_DECISIONS = data.decisions.map(d => ({
        dateFile: d.dateFile,
        rigId: d.rigId,
        time: d.time,
        slice: d.slice,
        decision: d.decision,
        reason: d.reason,
        outcome: d.outcome
      }));
    }

    // Update coder rework stats, edge pairCounts & dynamic slice swimlanes from data.history
    if (data.history) {
      if (data.history.pairCounts) {
        for (const edge of EDGES) {
          const pairKey = [edge.from, edge.to].sort().join(' <-> ');
          if (typeof data.history.pairCounts[pairKey] === 'number' && data.history.pairCounts[pairKey] > 0) {
            edge.calls = data.history.pairCounts[pairKey];
            const prefix = edge.freqLabel.includes('•') ? edge.freqLabel.split('•').pop().trim() : 'Handoff';
            edge.freqLabel = `⚡ ${edge.calls} выз. • ${prefix}`;
          }
        }
      }

      if (data.history.coderStats) {
        for (const [coderId, cStat] of Object.entries(data.history.coderStats)) {
          const cNode = AGENTS.find(a => a.id === coderId);
          if (cNode && cStat) {
            cNode.reworkAvg = cStat.avgRounds;
            cNode.firstPassPct = cStat.firstPassPct;
            cNode.returnCount = cStat.returnCount || 0;
            cNode.sliceCount = cStat.sliceCount || 0;
            if (Array.isArray(cStat.recentRounds) && cStat.recentRounds.length > 0) {
              cNode.reworkHistory = cStat.recentRounds;
            }
            cNode.reworkBadge = `🪃 Avg: ${cStat.avgRounds} кр`;
            cNode.reworkClass = cStat.avgRounds > 2.0 ? 'chip-rework-warn' : 'chip-rework-good';
          }
        }
      }

      if (data.history.sliceStats) {
        const activeSliceSet = new Set(
          openQueue
            .map(q => ((q.tags || []).find(t => t.startsWith('slice:')) || '').replace('slice:', ''))
            .filter(Boolean)
        );
        const allSlices = Object.values(data.history.sliceStats);
        allSlices.sort((a, b) => {
          const aActive = activeSliceSet.has(a.slice) ? 1 : 0;
          const bActive = activeSliceSet.has(b.slice) ? 1 : 0;
          if (aActive !== bActive) return bActive - aActive;
          const aTs = String(a.lastTs || '');
          const bTs = String(b.lastTs || '');
          if (aTs !== bTs) return bTs.localeCompare(aTs);
          return (b.turns || 0) - (a.turns || 0);
        });
        const sliceEntries = allSlices.slice(0, 18);
        if (sliceEntries.length > 0) {
          SLICES_LANES = sliceEntries.map(s => {
            const openRow = openQueue.find(q => (q.tags || []).includes('slice:' + s.slice));
            const qaRounds = Math.max(1, s.checkRounds || 1);
            let currentStage = 4;
            let statusNote = deckLang === 'en' ? 'Accepted locally' : 'Принят локально';
            let color = '#38bdf8';

            if (openRow) {
              const summaryText = openRow.summary || '';
              const isAcceptedHandoff =
                /ПРИНЯТ|green|зелен/i.test(summaryText) ||
                ((openRow.sourceSession || '').startsWith('dev-check') && (openRow.destinationSession || '').startsWith('dev-owner'));

              if (isAcceptedHandoff) {
                currentStage = 4;
                statusNote = deckLang === 'en' ? 'Accepted by QA' : 'Принят QA (1-й круг)';
                color = '#10b981';
              } else if ((openRow.destinationSession || '').startsWith('dev-check')) {
                currentStage = 2;
                statusNote = deckLang === 'en' ? 'In QA check' : 'На проверке QA';
                color = '#f59e0b';
              } else if (
                (s.checkRounds >= 1) ||
                (openRow.tags || []).some(t => /fix/i.test(t)) ||
                /P[123]|вернуть|доработ|исправить/i.test(summaryText)
              ) {
                currentStage = 3;
                statusNote = deckLang === 'en' ? 'QA rework' : 'Доработка после QA';
                color = '#fbbf24';
              } else {
                currentStage = 1;
                statusNote = deckLang === 'en' ? 'In development' : 'В разработке';
                color = '#00f0ff';
              }
            } else if (/\b(?:deployed|merged|pushed)\b|выкачен/i.test(s.lastSummary || '')) {
              currentStage = 5;
              statusNote = deckLang === 'en' ? 'Deployed' : 'Выкачен';
              color = '#00ff9d';
            } else if (/запаркован|parked|hold/i.test(s.lastSummary || '')) {
              currentStage = 3;
              statusNote = deckLang === 'en' ? 'Parked / Review' : 'Parked / Сверка';
              color = '#94a3b8';
            }

            const inferredRigs = new Set(Array.isArray(s.rigs) ? s.rigs : []);
            for (const cid of Array.isArray(s.coders) ? s.coders : []) {
              const at = String(cid || '').lastIndexOf('@');
              if (at > 0) inferredRigs.add(String(cid).slice(at + 1));
            }
            if (openRow) {
              for (const sessId of [openRow.sourceSession, openRow.destinationSession]) {
                const at = String(sessId || '').lastIndexOf('@');
                if (at > 0) {
                  const rk = String(sessId).slice(at + 1);
                  if (rk && rk !== 'human' && rk !== 'external') inferredRigs.add(rk);
                }
              }
            }

            const firstCoder = Array.isArray(s.coders) && s.coders[0] ? s.coders[0] : '';
            const primaryCoder = firstCoder ? `💻 ${shortSeat(firstCoder)}` : '🧭 dev-pod';
            const padPx = `${Math.min(12, Math.max(6, 5 + Math.round((s.turns || 1) * 0.45)))}px`;
            const barPx = `${Math.min(10, Math.max(4, 3 + qaRounds * 2))}px`;

            return {
              id: s.slice,
              name: `🏷️ ${s.slice}`,
              coder: `${primaryCoder} • ${statusNote}`,
              coderIds: Array.isArray(s.coders) && s.coders.length > 0 ? s.coders : [],
              rigs: Array.from(inferredRigs),
              turns: s.turns || 1,
              qaRounds,
              color,
              padPx,
              barPx,
              currentStage
            };
          });
        }
      }
    }

    // Auto-heal stale slice filter if the selected slice rotated out of active swimlanes & edges
    if (currentSliceFilter !== 'all') {
      const stillInLanes = SLICES_LANES.some(l => l.id === currentSliceFilter);
      const matchesAnyEdge = EDGES.some(e => isEdgeInSlice(e));
      if (!stillInLanes && !matchesAnyEdge) {
        currentSliceFilter = 'all';
        updateActiveFilterLabel();
      }
    }
    renderFilterButtons();

    // Render Level 0: Top-3 Actionable Triage Strip (ADR-0006)
    renderTriageStrip();

    renderReservoirs();
    renderWaitRadarAndDecisions();
    renderTopology();
    renderSwimlanes();
    renderInspectorAndScorecards(false);
    renderEdgeXray();
    updateAlertsAndTitle();
    const selAgent = AGENTS.find(a => a.id === selectedAgentId);
    if (hasLiveDaemonData) {
      telemetryConsecutiveFailures = 0;
      connectTelemetryStream();
      syncTmuxStream();
    }
    const inspStreaming = Boolean(tmuxStreamConnected && tmuxStreamSeat === selectedAgentId);
    if (!hasDoneInitialCapture && selectedAgentId) {
      hasDoneInitialCapture = true;
      if (!inspStreaming) fetchTerminalCapture(selectedAgentId, true);
    } else if (!inspStreaming && autoFollow && selAgent && (selAgent.state === 'working' || selAgent.state === 'urgent')) {
      fetchTerminalCapture(selectedAgentId, true);
    }
    if (modalSeatId && !(tmuxStreamConnected && tmuxStreamSeat === modalSeatId)) fetchModalCapture();
    telemetryConsecutiveFailures = 0;
    updateStartupPresentation();
  } catch (err) {
    if (startupFetch.signal.aborted && startupFetch.controller.signal.reason !== 'timeout') return;
    if (startupBridgeReplied) console.error('RigCommander telemetry render/parse error:', err);
    telemetryConsecutiveFailures += 1;
    startupTelemetryFresh = false;
    startupUi?.offline(startupBridgeReplied ? 'telemetryUnavailable' : 'bridgeDown');
    disconnectTelemetryStream(); disconnectTmuxStream();
    updateStartupPresentation();
  } finally {
    startupFetch.done(); if (request === telemetryRequest) telemetryFetchInFlight = false;
  }
}

function getFleetBlockerCounts() {
  const radarItems = typeof buildLiveRadar === 'function' ? buildLiveRadar() : [];
  const blockers = radarItems.filter(it => it && it.category === 'blocker');
  const p0Items = blockers.filter(it => it.prio === 0);
  const p1Items = blockers.filter(it => it.prio !== 0);
  let shell = 0;
  let parked = 0;
  let ctx = 0;
  let otherP1 = 0;
  for (const it of p1Items) {
    if (it.kind === 'shell') shell += 1;
    else if (it.kind === 'parked') parked += 1;
    else if (it.kind === 'ctx') ctx += 1;
    else otherP1 += 1;
  }
  const topP0Agent = AGENTS.find(a => a && a.state === 'urgent' && inCurrentRig(a.id)) || null;
  return {
    p0: p0Items.length,
    p1: p1Items.length,
    shell,
    parked,
    ctx,
    otherP1,
    totalBlockers: blockers.length,
    topP0Agent
  };
}

function formatFleetP1Summary(stats) {
  if (!stats || !stats.p1) return '';
  const parts = [];
  if (stats.shell > 0) parts.push(td('triage.shellShort', { count: stats.shell }));
  if (stats.parked > 0) parts.push(td('triage.parkedShort', { count: stats.parked }));
  if (stats.ctx > 0) parts.push(td('triage.p1Short', { count: stats.ctx }));
  if (stats.otherP1 > 0 || parts.length === 0) {
    parts.push(td('triage.p1GenericShort', { count: stats.otherP1 || stats.p1 }));
  }
  return parts.join(' · ');
}

function renderTriageStrip() {
  if (!IS_OFFLINE_DEMO && (!startupTelemetryFresh || !AGENTS.length)) { updateStartupPresentation(); return; }
  const container = document.getElementById('triageCardsContainer');
  const strip = document.getElementById('triageStrip');
  const badge = document.getElementById('triageBadge');
  if (!container || !strip || !badge) return;

  const candidates = [];
  const scopedAgents = AGENTS.filter(a => inCurrentRig(a.id));
  const scopedLanes = getVisibleSliceLanes();

  for (const a of scopedAgents) {
    const signal = getSeatTriageSignal(a);
    if (!signal) continue;
    if (signal.kind === 'input') {
      candidates.push({
        prio: signal.priority,
        type: 'p0-urgent',
        tag: 'P0 • INPUT',
        title: `🚨 ${getNodeDisplayTitle(a)}: ${td('triage.waitingHuman')}`,
        desc: typeof formatHitlWaitLabel === 'function'
          ? formatHitlWaitLabel(a.needsInputReason, a.needsInputCommand, deckLang)
          : (a.needsInputReason || td('triage.waitingDefault')),
        action: { id: 'open_live_terminal', transport: 'modal_terminal', seatId: a.id, payload: '', label: td('triage.screenBtn'), tone: 'urgent' },
        targetAgentId: a.id
      });
      continue;
    }
    if (signal.kind === 'shell') {
      candidates.push({
        prio: signal.priority,
        type: 'p1-hot',
        tag: 'P1 • SHELL',
        title: `${getNodeDisplayTitle(a)}: ${td('radar.shellExitedState')}`,
        desc: td('radar.shellExitedDesc'),
        action: { id: 'copy_restart_shell', transport: 'resilience_modal', seatId: a.id, payload: '', label: td('triage.restartShell'), tone: 'warn' },
        targetAgentId: a.id
      });
      continue;
    }
    const burn = computeBurn(a, deckLang);
    const isOver = a.ctxPct >= CONTEXT_CRIT_PCT;
    const burnRate = burn.perHour > 0 ? burn.perHour : 20;
    const etaMin = Math.max(1, Math.round(((CONTEXT_CRIT_PCT - a.ctxPct) / burnRate) * 60));
    const etaStr = isOver ? td('triage.ctxOver') : td('triage.ctxEta', { min: etaMin });
    const paceUnit = deckLang === 'en' ? 'h' : 'ч';
    const paceStr = typeof burn.perHour === 'number' && Number.isFinite(burn.perHour)
      ? (burn.perHour > 0.1 ? `+${burn.perHour.toFixed(1)}%/${paceUnit}` : `~0%/${paceUnit}`)
      : '';
    const ctxDesc = paceStr ? `${etaStr} • ${paceStr}` : etaStr;
    const isPi = isPiHarness(a);
    const action = isPi
      ? { id: 'copy_restart_seat', transport: 'clipboard', seatId: a.id, payload: buildSeatRelaunchCommand(a.id, 'context rotation'), label: td('radar.rotateBtn'), tone: 'warn' }
      : { id: 'compact_context', transport: 'tmux_raw', seatId: a.id, payload: '/compact', label: '⚡ /compact', tone: isOver ? 'critical' : 'warn' };
    candidates.push({
      prio: signal.priority,
      ctxPct: a.ctxPct,
      type: 'p1-hot',
      tag: isOver ? td('triage.critTag') : td('triage.ctxTag'),
      title: `🔥 ${getNodeDisplayTitle(a)}: CTX ${a.ctxPct}%`,
      desc: ctxDesc,
      action,
      targetAgentId: a.id
    });
  }

  // P2: Slices ready to push to origin/dev or accepted locally
  for (const lane of scopedLanes) {
    if (lane.currentStage === 4) {
      candidates.push({
        prio: 2,
        type: 'p2-release',
        tag: td('triage.releaseTag'),
        title: `🎯 ${lane.name}`,
        desc: td('triage.releaseDesc'),
        action: { id: 'copy_command', transport: 'clipboard', seatId: '', payload: 'git push origin dev', label: '🚀 Push dev', tone: 'default' },
        targetSliceId: lane.id
      });
    }
  }

  // P3: OpenRig native parked seats
  for (const a of scopedAgents) {
    if (a.parkedData && a.parkedData.parked) {
      candidates.push({
        prio: 3,
        type: 'p3-parked',
        tag: td('triage.parkedTag'),
        title: `🟠 ${getNodeDisplayTitle(a)}: ${td('triage.parkedTitle')}`,
        desc: a.parkedReason || td('triage.parkedDesc'),
        action: { id: 'focus_seat', transport: 'select_seat', seatId: a.id, payload: '', label: td('triage.inspectBtn'), tone: 'default' },
        targetAgentId: a.id
      });
    }
  }

  // Fleet Intelligence Recommendations (ADR-0009 Modular Monolith)
  if (window.LIVE_INTELLIGENCE && Array.isArray(window.LIVE_INTELLIGENCE.topRecommendations)) {
    const allIntel = Array.isArray(window.LIVE_INTELLIGENCE.allFindings) ? window.LIVE_INTELLIGENCE.allFindings : [];
    for (const rawRec of window.LIVE_INTELLIGENCE.topRecommendations) {
      const rec = typeof localizeFindingForLang === 'function' ? localizeFindingForLang(rawRec, deckLang) : rawRec;
      const prio = rec.severity === 'p0_urgent' ? 0.5 : rec.severity === 'p1_high' ? 1.2 : rec.severity === 'p2_medium' ? 2.2 : 3.2;
      const seatId = rec.actionPlan?.seatTarget || rec.metrics?.affectedSeats?.[0] || '';
      if (currentRigFilter !== 'all' && seatId && !inCurrentRig(seatId)) continue;
      const affected = Array.isArray(rec.metrics?.affectedSeats) ? rec.metrics.affectedSeats : [];
      if (currentRigFilter !== 'all' && !seatId && affected.length > 0 && !affected.some(inCurrentRig)) continue;
      const recRigIds = Array.isArray(rec.metrics?.rigIds) ? rec.metrics.rigIds : [];
      if (currentRigFilter !== 'all' && !seatId && affected.length === 0 && recRigIds.length > 0 && !recRigIds.some(r => rigInScope(currentRigFilter, r))) continue;
      const recSlice = rec.metrics?.affectedSlices?.[0] || rec.actionPlan?.params?.slice || rec.actionPlan?.sliceTarget || rec.metrics?.slice || '';
      if (currentRigFilter !== 'all' && recSlice && recRigIds.length === 0 && !scopedLanes.some(l => l.id === recSlice)) continue;
      const seatObj = AGENTS.find(x => x.id === seatId) || null;
      // The native CTX card already ranks this signal by the measured context level.
      if (rec.detectorId === 'quality.context_entropy' && seatObj && getSeatTriageSignal(seatObj)) continue;
      const baseAction = resolveActionFromFinding(rec.actionPlan, seatObj, deckLang) ||
        { id: 'focus_seat', transport: 'select_seat', seatId, payload: '', label: td('diag.inspectBtn'), tone: 'default' };
      const action = { ...baseAction, findingId: rec.id || '' };
      if (action.transport === 'select_seat') {
        action.label = td('diag.inspectBtn');
      }
      const seatFindingCount = seatId
        ? allIntel.filter(f => f && f.severity !== 'p3_info' && (f.actionPlan?.seatTarget === seatId || (f.metrics?.affectedSeats || []).includes(seatId))).length
        : 1;
      const sevShort = rec.severity === 'p0_urgent' ? 'P0' : rec.severity === 'p1_high' ? 'P1' : 'P2';
      const compactTitle = rec.shortTitle
        ? `${rec.severity === 'p0_urgent' ? '🚨' : (rec.severity === 'p1_high' ? '🟠' : '💡')} ${rec.shortTitle}`
        : rec.title;
      candidates.push({
        prio,
        type: rec.severity === 'p0_urgent' ? 'p0-urgent' : rec.severity === 'p1_high' ? 'p1-hot' : 'p2-release',
        tag: seatFindingCount > 1 ? `${sevShort} · ${seatFindingCount}` : sevShort,
        title: compactTitle,
        fullTitle: rec.title,
        desc: rec.summary || rec.metrics?.roiEstimate || '',
        action,
        targetAgentId: seatId || null,
        findingId: rec.id || ''
      });
    }
  }

  // Sort candidates by priority score & deduplicate per seat so one seat never eats 2 of 3 top triage slots
  candidates.sort((a, b) => a.prio - b.prio || (b.ctxPct || 0) - (a.ctxPct || 0));
  const dedupedCandidates = [];
  const seenCandidateSeats = new Set();
  for (const c of candidates) {
    if (c.targetAgentId) {
      if (seenCandidateSeats.has(c.targetAgentId)) continue;
      seenCandidateSeats.add(c.targetAgentId);
    }
    dedupedCandidates.push(c);
  }

  // If still fewer than 3, add active working queue row or working agent
  if (dedupedCandidates.length < 3) {
    for (const q of LIVE_OPEN_QUEUE) {
      if (q.state === 'in-progress') {
        if (!inCurrentRig(q.destinationSession)) continue;
        if (q.destinationSession && seenCandidateSeats.has(q.destinationSession)) continue;
        const sliceTag = ((q.tags || []).find(t => t.startsWith('slice:')) || '').replace('slice:', '') || 'task';
        if (q.destinationSession) seenCandidateSeats.add(q.destinationSession);
        dedupedCandidates.push({
          prio: 4,
          type: 'p2-release',
          tag: 'WORK',
          title: `🟢 ${shortSeat(q.destinationSession)}: ${sliceTag}`,
          desc: q.summary || 'Обработка задачи',
          action: { id: 'focus_seat', transport: 'select_seat', seatId: q.destinationSession || '', payload: '', label: td('triage.sessionBtn'), tone: 'default' },
          targetAgentId: q.destinationSession
        });
      }
    }
  }

  // Take top 3
  const top3 = dedupedCandidates.slice(0, 3);
  const healthScore = currentRigFilter === 'all' ? window.LIVE_INTELLIGENCE?.healthScore : null;
  const healthSuffix = typeof healthScore === 'number' ? ` • ${td('triage.health')}: ${healthScore}%` : '';

  const scores = Object.entries(window.LIVE_INTELLIGENCE?.rigHealthById || {});
  badge.title = td('triage.healthTip');
  if (currentRigFilter === 'all' && scores.length >= 2) {
    badge.title += '\n' + scores.map(([rig, score]) => `${rig}: ${score.healthScore}%`).join(' · ');
  }

  // Update strip alert status — synced 100% honestly with Radar blocker counts (P0 + P1 = Blockers)
  const blockerStats = getFleetBlockerCounts();
  const topP0Name = blockerStats.topP0Agent ? getNodeDisplayTitle(blockerStats.topP0Agent) : '';
  const p1Summary = formatFleetP1Summary(blockerStats);
  const desktopSummary = blockerStats.p0 > 0
    ? td('triage.awaitingShort', { count: blockerStats.p0 })
    : p1Summary;
  const shortTopP0 = blockerStats.topP0Agent
    ? String(blockerStats.topP0Agent.id || blockerStats.topP0Agent.shortName || '').split('@')[0].replace(/\s*\([^)]*\)\s*$/, '').trim()
    : '';
  const mobileSummary = blockerStats.p0 === 1 && shortTopP0
    ? `${td('triage.awaitingMobile', { count: 1 })} · ${shortTopP0}`
    : (blockerStats.p0 > 0 ? td('triage.awaitingMobile', { count: blockerStats.p0 }) : p1Summary);

  if (blockerStats.p0 > 0) {
    strip.classList.add('has-alert');
    badge.className = 'triage-badge alert-pulse';
    badge.style.borderColor = '';
    badge.style.color = '';
    badge.innerHTML = `🔴 <span class="triage-badge-counts"><span class="triage-badge-desktop">${escapeHtml(desktopSummary)}</span><span class="triage-badge-mobile">${escapeHtml(mobileSummary)}</span></span>${topP0Name ? `<span class="triage-badge-seat"> · ${escapeHtml(topP0Name)}</span>` : ''}`;
  } else if (blockerStats.p1 > 0) {
    strip.classList.remove('has-alert');
    badge.className = 'triage-badge';
    badge.style.borderColor = 'var(--amber)';
    badge.style.color = 'var(--amber)';
    badge.innerHTML = `⚠️ <span class="triage-badge-counts"><span class="triage-badge-desktop">${escapeHtml(desktopSummary)}</span><span class="triage-badge-mobile">${escapeHtml(mobileSummary)}</span></span><span class="triage-badge-seat">${escapeHtml(healthSuffix)}</span>`;
  } else {
    strip.classList.remove('has-alert');
    badge.className = 'triage-badge';
    badge.style.borderColor = 'var(--emerald)';
    badge.style.color = 'var(--emerald)';
    badge.innerHTML = `🟢 <span class="triage-badge-counts">${escapeHtml(td('triage.healthy'))}</span><span class="triage-badge-seat">${escapeHtml(healthSuffix)}</span>`;
  }
  const risksPill = document.getElementById('fleetRisksSummaryPill');
  if (risksPill) {
    let peakHotAgent = null;
    let peakHotPct = 0;
    const worktreeRiskAgents = [];
    for (const a of scopedAgents) {
      if (!a) continue;
      if (typeof a.ctxPct === 'number' && a.ctxPct >= CONTEXT_CRIT_PCT && a.ctxPct > peakHotPct) {
        peakHotPct = Math.round(a.ctxPct);
        peakHotAgent = a;
      }
      const g = a.git;
      if (g && (g.conflictFilesCount > 0 || g.unmergedCount > 0 || g.isSharedWriteHazard)) {
        worktreeRiskAgents.push(a);
      }
    }
    const wtCount = worktreeRiskAgents.length > 0 ? 1 : 0;
    const hasRisks = peakHotPct >= CONTEXT_CRIT_PCT || wtCount > 0;
    risksPill.hidden = !hasRisks;
    if (hasRisks) {
      const label = peakHotPct >= CONTEXT_CRIT_PCT && wtCount > 0
        ? td('hud.risksBoth', { pct: peakHotPct, n: wtCount })
        : peakHotPct >= CONTEXT_CRIT_PCT
          ? td('hud.risksCtxOnly', { pct: peakHotPct })
          : td('hud.risksWorktreeOnly', { n: wtCount });
      risksPill.textContent = `⚠ ${label}`;
      risksPill.title = td('hud.risksTip');
      const targetSeat = (worktreeRiskAgents[0] && worktreeRiskAgents[0].id) || (peakHotAgent && peakHotAgent.id) || '';
      risksPill.setAttribute('data-target-seat', targetSeat);
      risksPill.setAttribute('data-has-worktree', wtCount > 0 ? '1' : '0');
    }
  }
  const safetyPill = document.getElementById('fleetSafetySummaryPill');
  if (safetyPill) {
    const blockedPeers = new Set();
    for (const q of (LIVE_OPEN_QUEUE || [])) {
      if (!q || !q.sourceSession || !q.destinationSession || q.sourceSession === q.destinationSession) continue;
      const destAgent = scopedAgents.find(a => a && a.id === q.destinationSession);
      if (destAgent && destAgent.state === 'urgent') blockedPeers.add(q.sourceSession);
    }
    const blockingCount = blockedPeers.size;
    const isStale = !IS_OFFLINE_DEMO && !startupTelemetryFresh;
    const showSafetyException = blockingCount > 0 || isStale;
    safetyPill.hidden = !showSafetyException;
    safetyPill.classList.toggle('is-warn', showSafetyException);
    safetyPill.classList.toggle('is-calm', !showSafetyException);
    if (isStale) {
      safetyPill.textContent = `⚠ ${td('hud.fleetStale')}`;
    } else if (blockingCount > 0) {
      safetyPill.textContent = `⛔ ${td('hud.fleetBlockingSome', { n: blockingCount })}`;
    } else {
      safetyPill.textContent = '';
    }
  }
  if (typeof syncMobileRadarBadge === 'function') syncMobileRadarBadge();

  if (top3.length === 0) {
    container.innerHTML = `
      <div style="font-size:12px; color:#94a3b8; font-family:var(--font-mono); display:flex; align-items:center; gap:8px;">
        <span>${td('triage.allClear')}</span>
      </div>
    `;
  } else {
    container.innerHTML = top3.map(c => {
      const hoverTip = [c.fullTitle || c.title, c.desc].filter(Boolean).join('\n');
      return `
      <div class="triage-card ${c.type}" data-seat="${escapeHtml(c.targetAgentId || '')}" data-slice="${escapeHtml(c.targetSliceId || '')}" data-finding-id="${escapeHtml(c.findingId || '')}" onclick="if (this.getAttribute('data-seat')) focusSeatDiagnosis(this.getAttribute('data-seat'), this.getAttribute('data-finding-id') || ''); else if (this.getAttribute('data-slice')) setSliceFilter(this.getAttribute('data-slice'));" title="${escapeHtml(hoverTip)}">
        <div class="triage-card-info">
          <div class="triage-card-header">
            <span class="triage-card-tag">${escapeHtml(c.tag)}</span>
            <span class="triage-card-title">${escapeHtml(c.title)}</span>
          </div>
          <div class="triage-card-desc">${escapeHtml(c.desc)}</div>
        </div>
        <div class="triage-card-action" onclick="event.stopPropagation()">
          ${renderOntologyActionBtn(c.action, { className: 'triage-btn' })}
        </div>
      </div>
    `;
    }).join('');
  }
}

function getActiveBillingPlans() {
  if (billingPlans) return billingPlans;
  if (typeof sanitizeBillingPlans === 'function') {
    billingPlans = sanitizeBillingPlans({});
    return billingPlans;
  }
  return {};
}

function setBudgetWindow(winKey) {
  budgetWindow = (winKey === 'h24' || winKey === 'd7' || winKey === 'session') ? winKey : 'h24';
  persistDeckPref({ budgetWindow });
  renderReservoirs();
  const adv = document.getElementById('fleetAdvisorModal');
  if (adv && adv.classList.contains('open')) renderFleetAdvisorModal();
}

function setPoolBillingPlan(poolId, patch) {
  const cur = getActiveBillingPlans();
  const prev = cur[poolId] || { mode: 'payg', monthlyUsd: 0 };
  const merged = { ...cur, [poolId]: { ...prev, ...patch } };
  billingPlans = typeof sanitizeBillingPlans === 'function' ? sanitizeBillingPlans(merged) : merged;
  persistDeckPref({ billingPlans });
  renderReservoirs();
  const adv = document.getElementById('fleetAdvisorModal');
  if (adv && adv.classList.contains('open')) renderFleetAdvisorModal();
}

function renderReservoirs() {
  if (!IS_OFFLINE_DEMO && (!startupTelemetryFresh || !startupUsageKnown)) { const el = document.getElementById('reservoirsContainer'); if (el) el.textContent = td('startup.state.unknown'); updateStartupPresentation(); return; }
  const container = document.getElementById('reservoirsContainer');
  if (!container) return;

  const activePools = computeModelPools(AGENTS, currentRigFilter);

  const finops = typeof computeFleetFinOpsReport === 'function'
    ? computeFleetFinOpsReport({
        agents: AGENTS,
        rigFilter: currentRigFilter,
        billingPlans: getActiveBillingPlans(),
        windowKey: budgetWindow,
        classifyPoolFn: classifyModelPool,
        computePoolsFn: computeModelPools
      })
    : null;
  const finopsByPool = finops ? Object.fromEntries(finops.pools.map(p => [p.poolId, p])) : {};
  const winTag = budgetWindow === 'h24' ? td('finops.win24h') : (budgetWindow === 'd7' ? td('finops.win7d') : td('finops.winSession'));

  container.innerHTML = activePools.map(pool => {
    const seatListTip = escapeHtml(pool.seatNames.join(', '));
    const fp = finopsByPool[pool.id] || null;
    const planMode = (fp && fp.plan && fp.plan.mode) || 'payg';
    const winTokens = fp ? fp.totalTokens : pool.totalTokens;
    const winApiUsd = fp ? fp.apiEqUsd : pool.totalEstUsd;
    const ctxFillWidth = pool.hasValidCtx ? Math.min(100, pool.peakCtx) : 0;
    const ctxFillBg = pool.isOver
      ? '#f59e0b'
      : (pool.hasValidCtx && pool.peakCtx >= 65 ? 'linear-gradient(90deg, #3b82f6, #f59e0b)' : pool.color);
    const ctxRightText = pool.hasValidCtx ? `${pool.peakCtx}%` : td('pool.noMeter');

    const modePill = planMode === 'sub'
      ? `<span style="padding:0 4px; border-radius:3px; background:rgba(0,240,255,0.14); border:1px solid rgba(0,240,255,0.35); color:#67e8f9; font-size:9px; font-weight:800;">SUB</span>`
      : `<span style="padding:0 4px; border-radius:3px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.35); color:#fde68a; font-size:9px; font-weight:800;">API</span>`;

    const roiSuffix = (fp && planMode === 'sub' && fp.roiRatio !== null)
      ? `<span style="color:${fp.verdict === 'sub_wins' ? '#6ee7b7' : '#fbbf24'}; font-weight:800; font-size:9.5px;">${fp.roiRatio.toFixed(1)}×</span>`
      : '';

    const secondRowHtml = (pool.hasUsage || (fp && fp.hasUsage))
      ? `
      <div class="meter-row" title="${escapeHtml(pool.name)} • ${escapeHtml(winTag)} API-equiv ~$${winApiUsd.toFixed(2)}${fp && planMode === 'sub' ? ` vs SUB $${fp.subWindowUsd.toFixed(2)}` : ''}">
        <span class="meter-label" style="display:inline-flex; align-items:center; gap:4px;">${modePill}<span>${escapeHtml(winTag)}</span></span>
        <span style="flex:1; font-family:var(--font-mono); font-size:10px; color:#7dd3fc; text-align:right;">${formatTokensShort(winTokens)}</span>
        <span style="font-family:var(--font-mono); font-size:10.5px; font-weight:700; color:#fde68a; text-align:right;">~$${winApiUsd.toFixed(2)}</span>
        ${roiSuffix}
      </div>`
      : `
      <div class="meter-row" title="${escapeHtml(pool.name)}">
        <span class="meter-label" style="display:inline-flex; align-items:center; gap:4px;">${modePill}<span>${td('pool.avgCtx')}</span></span>
        <div class="meter-track">
          <div class="meter-fill" style="width: ${pool.hasValidCtx ? Math.min(100, pool.avgCtx) : 0}%; background: ${pool.color}; opacity: 0.85;"></div>
        </div>
        <span style="font-family:var(--font-mono); font-size:10.5px; color:${pool.hasValidCtx ? '#cbd5e1' : '#64748b'};">${pool.hasValidCtx ? pool.avgCtx + '%' : '—'}</span>
      </div>`;

    const isWarnPool = !pool.isOver && pool.hasValidCtx && pool.peakCtx >= 65;
    const tankTint = pool.isOver
      ? 'rgba(120, 53, 15, 0.28)'
      : isWarnPool
        ? 'rgba(245, 158, 11, 0.12)'
        : 'rgba(148, 163, 184, 0.05)';
    const tankAccent = pool.isOver
      ? '#f59e0b'
      : isWarnPool
        ? '#f59e0b'
        : 'rgba(100, 116, 139, 0.55)';
    const tankToneClass = pool.isOver ? ' is-crit' : (isWarnPool ? ' is-warn' : '');

    return `
    <div class="tank-card${tankToneClass}" onclick="openFleetAdvisorModal('budget')" title="Seats (${pool.seatCount}): ${seatListTip} • Click for SUB vs API Budget" style="cursor:pointer; --tank-color: ${tankAccent}; --tank-tint: ${tankTint}; --pool-fill: ${ctxFillWidth}%;">
      <div class="tank-top">
        <span>${pool.name}</span>
        <span style="color:${pool.activeCount > 0 ? '#6ee7b7' : '#cbd5e1'}; font-family:var(--font-mono); font-size:11px;">${pool.statusLabel}</span>
      </div>
      <div class="meter-row" title="Peak CTX ${escapeHtml(pool.name)}">
        <span class="meter-label">${td('pool.peakCtx')}</span>
        <div class="meter-track">
          <div class="meter-fill" style="width: ${ctxFillWidth}%; background: ${ctxFillBg};"></div>
        </div>
        <span style="color:${pool.isOver ? '#fde68a' : pool.hasValidCtx ? '#e2e8f0' : '#64748b'}; font-weight:${pool.isOver ? '800' : '600'}; font-family:var(--font-mono); font-size:10.5px;">${ctxRightText}</span>
      </div>
      ${secondRowHtml}
    </div>`;
  }).join('');

  // Sync compact inline FinOps pill (neutral spend) separately from Peak CTX thermal alert
  const pillBtn = document.getElementById('btnFinopsPill');
  const pillText = document.getElementById('finopsPillText');
  const ctxPill = document.getElementById('hudPeakCtxPill');
  if (pillText) {
    const totalUsd = activePools.reduce((sum, p) => {
      const fp = finopsByPool[p.id] || null;
      return sum + Number((fp ? fp.apiEqUsd : p.totalEstUsd) || 0);
    }, 0);
    const peakPoolCtx = activePools.reduce((mx, p) => (p.hasValidCtx ? Math.max(mx, Number(p.peakCtx) || 0) : mx), -1);
    pillText.innerHTML = `<span class="finops-desktop-txt">$${totalUsd.toFixed(2)} ▾</span><span class="finops-mobile-txt">$${totalUsd.toFixed(2)}</span>`;
    if (pillBtn) {
      pillBtn.title = td('finops.pillTip');
      pillBtn.classList.remove('is-crit', 'is-warn');
    }
    if (ctxPill) {
      // Dark Cockpit: keep 75–89% CTX thermal alerts on the agent card, Inspector & FinOps;
      // only interrupt the global top bar at >= 90% imminent compaction risk.
      const showCtxWarn = peakPoolCtx >= 90;
      ctxPill.hidden = !showCtxWarn;
      if (showCtxWarn) {
        ctxPill.textContent = `${td('pool.peakCtx')} ${peakPoolCtx}%`;
        ctxPill.classList.toggle('is-crit', peakPoolCtx >= 90);
        ctxPill.classList.remove('is-warn');
      }
    }
  }
}

function setHoverAgent(id) {
  if (hoveredAgentId === id) return;
  hoveredAgentId = id;
  applyHoverClasses();
}

function handleNodeLedMouseDown(ev, ledEl) {
  if (!ledEl || !ledEl.classList.contains('led-urgent')) return;
  if (ev && ev.stopPropagation) ev.stopPropagation();
}

function handleNodeLedClick(ev, ledEl) {
  if (!ledEl || !ledEl.classList.contains('led-urgent')) return;
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const seatId = ledEl.getAttribute('data-seat-id') || (ledEl.closest('.agent-node') && ledEl.closest('.agent-node').getAttribute('data-agent-id'));
  if (!seatId) return;
  selectAgent(seatId);
  openTerminalModal(seatId);
}

function selectAgent(id, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (!acceptScopedSeat(id)) return;
  const changed = selectedAgentId !== id;
  if (changed) {
    liveScreenCapture = lastScreenBySeat[id] || '';
    pendingNewGuardSeat = '';
    inspectorTruthOpen = false;
  }
  selectedAgentId = id;
  if (changed && calmMode && !singleRigScope(currentRigFilter)) renderTopology();
  persistDeckPref({ selectedAgentId: id });
  applyHoverClasses();
  if (changed) renderWaitRadarAndDecisions();
  renderInspectorAndScorecards(true);
  if (changed) {
    if (IS_LIVE) syncTmuxStream();
    if (!(tmuxStreamConnected && tmuxStreamSeat === id)) fetchTerminalCapture(id);
  }
}

function setSliceFilter(slice) {
  currentSliceFilter = slice;
  updateActiveFilterLabel();

  renderFilterButtons();
  renderWaitRadarAndDecisions();
  renderTopology();
  renderSwimlanes();
}

function toggleCalmMode(skipPersist = false) {
  calmMode = !calmMode;
  expandedQuietRigs.clear();
  document.body.classList.toggle('calm-mode', calmMode);
  if (!skipPersist) persistDeckPref({ calmMode });
  document.getElementById('btnCalmMode')?.setAttribute('aria-pressed', String(calmMode));
  renderTopology();
  if (typeof renderDemoQuest === 'function') renderDemoQuest();
}

function toggleQuietRigCluster(rigId) {
  if (!rigId) return;
  if (expandedQuietRigs.has(rigId)) expandedQuietRigs.delete(rigId);
  else expandedQuietRigs.add(rigId);
  renderTopology();
}

function focusTopFleetRisk() {
  const pill = document.getElementById('fleetRisksSummaryPill');
  const seatId = pill ? pill.getAttribute('data-target-seat') : '';
  const hasWt = pill && pill.getAttribute('data-has-worktree') === '1';
  if (seatId && typeof selectAgent === 'function') {
    selectAgent(seatId);
    if (typeof window !== 'undefined' && window.innerWidth <= 768 && typeof setMobileTab === 'function') {
      setMobileTab('tmux');
    }
    if (hasWt) {
      const wtEl = document.getElementById('inspGitWorktree');
      if (wtEl && typeof wtEl.scrollIntoView === 'function') wtEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  } else if (typeof openFleetAdvisorModal === 'function') {
    openFleetAdvisorModal('findings');
  }
}

function focusRigCluster(rigId) {
  if (!rigId) return;
  if (rigId === 'all') {
    if (typeof onRigFilterChange === 'function') onRigFilterChange('all');
    return;
  }
  if (typeof onRigFilterChange === 'function' && typeof currentRigFilter === 'string') {
    const nextScope = currentRigFilter === rigId ? 'all' : rigId;
    onRigFilterChange(nextScope);
    if (nextScope === 'all') return;
  }
  if (calmMode && !expandedQuietRigs.has(rigId)) {
    expandedQuietRigs.add(rigId);
    renderTopology();
  }
  const rigSeats = AGENTS.filter(a => {
    const r = a.rigId || (String(a.id || '').includes('@') ? String(a.id).split('@').pop() : 'default');
    return r === rigId;
  });
  if (rigSeats.length > 0) {
    const pick = rigSeats.find(a => a.state === 'urgent')
      || rigSeats.find(a => a.state === 'waiting')
      || rigSeats.slice().sort((a, b) => (Number(b.ctxPct) || 0) - (Number(a.ctxPct) || 0))[0];
    if (pick) selectAgent(pick.id);
  }
  const esc = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(rigId) : rigId.replace(/["\\]/g, '\\$&');
  const zoneEl = document.querySelector(`#rigClusterZones [data-rig-id="${esc}"]`);
  if (zoneEl && typeof zoneEl.scrollIntoView === 'function') {
    zoneEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }
}

function expandAllQuietRigs() {
  for (const chip of document.querySelectorAll('#quietClustersPill [data-quiet-rig]')) {
    expandedQuietRigs.add(chip.dataset.quietRig);
  }
  renderTopology();
}

function toggleHideIdle() {
  hideIdleNodes = !hideIdleNodes;
  persistDeckPref({ hideIdleNodes });
  document.getElementById('btnHideIdle')?.setAttribute('aria-pressed', String(hideIdleNodes));
  renderTopology();
}

function copyCmd(cmd) {
  navigator.clipboard.writeText(cmd);
  const t = document.getElementById('copyToast');
  renderCopiedCommandFeedback(t, cmd);
  t.style.display = 'block';
  setTimeout(() => { t.style.display = 'none'; }, 2200);
}

async function attachSeatInTerminal(seatId, fallbackCmd) {
  if (!seatId) return;
  // In static /demo or read-only mode, open the built-in interactive 80-line live terminal modal directly.
  if (!IS_LIVE || IS_READ_ONLY_MODE) {
    openTerminalModal(seatId);
    return;
  }
  try {
    const { res, data } = await deckPostJson('/api/attach-terminal', { seat: seatId }, { skipEndpointGuard: true });
    if (res.ok && data && data.launched) {
      const t = document.getElementById('copyToast');
      if (t) {
        t.textContent = deckLang === 'en'
          ? `🖥️ Opened terminal: ${data.command || fallbackCmd || seatId}`
          : `🖥️ Открыт терминал: ${data.command || fallbackCmd || seatId}`;
        t.style.display = 'block';
        setTimeout(() => { t.style.display = 'none'; }, 2600);
      }
      return;
    }
  } catch {
    // Fallback to built-in interactive terminal modal
  }
  openTerminalModal(seatId);
}

function renderCopiedCommandFeedback(el, cmd) {
  el.textContent = `${td('advisor.copied')} ${cmd}`;
  el.copiedCommandFeedback = { cmd, text: el.textContent };
}

