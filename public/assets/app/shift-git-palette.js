// RigCommander Edge X-Ray, Context Lineage, Git Diff, Shift Digest/Ledger & Command Palette.
// ===== Stage 4: Edge X-ray =====
let edgeXrayAnchor = null; // { x, y } in .canvas-wrap pixel coordinates

function computeEdgeFallbackAnchor(edge, wrapEl) {
  return TopologyView.computeEdgeFallbackAnchor(edge, wrapEl, AGENTS);
}

function positionEdgeXrayDrawer(edgeOverride = null) {
  TopologyView.positionEdgeXrayDrawer(document.getElementById('edgeXrayDrawer'), {
    edge: edgeOverride || (selectedEdgeIdx !== null ? EDGES[selectedEdgeIdx] : null),
    anchor: edgeXrayAnchor, agents: AGENTS
  });
}

function selectEdge(idx, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (selectedEdgeIdx === idx) {
    selectedEdgeIdx = null;
    edgeXrayAnchor = null;
  } else {
    selectedEdgeIdx = idx;
    const drawer = document.getElementById('edgeXrayDrawer');
    const wrapEl = drawer && drawer.parentElement;
    if (ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number' && wrapEl) {
      const rect = wrapEl.getBoundingClientRect();
      edgeXrayAnchor = {
        x: ev.clientX - rect.left + wrapEl.scrollLeft,
        y: ev.clientY - rect.top + wrapEl.scrollTop
      };
    } else {
      edgeXrayAnchor = computeEdgeFallbackAnchor(EDGES[idx], wrapEl);
    }
  }
  renderEdgeXray();
}

const expandedXrayEnvelopes = new Set();
const expandedQueueEnvelopes = new Set();

function toggleXrayEnvelope(envKey) {
  if (expandedXrayEnvelopes.has(envKey)) expandedXrayEnvelopes.delete(envKey);
  else expandedXrayEnvelopes.add(envKey);
  renderEdgeXray();
}

function toggleQueueEnvelope(envKey) {
  if (expandedQueueEnvelopes.has(envKey)) expandedQueueEnvelopes.delete(envKey);
  else expandedQueueEnvelopes.add(envKey);
  renderInspectorAndScorecards(false);
}

function closeEdgeXray() {
  selectedEdgeIdx = null;
  edgeXrayAnchor = null;
  renderEdgeXray();
}

function renderEdgeXray() {
  const drawer = document.getElementById('edgeXrayDrawer');
  if (!drawer) return;
  const edge = selectedEdgeIdx !== null ? EDGES[selectedEdgeIdx] : null;
  if (!edge || !inCurrentRig(edge.from) || !inCurrentRig(edge.to)) { drawer.style.display = 'none'; return; }
  drawer.innerHTML = TopologyView.renderEdgeXray(edge, {
    pairEnvelopes: PAIR_ENVELOPES, openQueue: LIVE_OPEN_QUEUE, expandedXrayEnvelopes,
    extractItemContextMeta, formatEnvelopeClock, ageLabel, shortSeat, escapeHtml, td,
    CMD_COPY_LABEL_HTML, renderContextBadgesHtml
  });
  drawer.style.display = 'block';
  positionEdgeXrayDrawer(edge);
}

// ===== Shared Context Lineage Badges & Modal =====
function renderContextBadgesHtml(meta) {
  return InspectorView.renderContextBadgesHtml(getInspectorViewDeps(), meta);
}

function closeContextLineageModal() {
  const overlay = document.getElementById('contextLineageModal');
  if (overlay) overlay.classList.remove('open');
}

// ===== Git / Worktree & Conflict Radar UI (L2 Inspector, L3 Diff Modal, Fleet Tab) =====
function renderFleetWorktreesTabHtml(radar) {
  return window.FleetAdvisorView && typeof window.FleetAdvisorView.renderFleetWorktreesTabHtml === 'function'
    ? window.FleetAdvisorView.renderFleetWorktreesTabHtml(radar, {
        lang: deckLang,
        td,
        currentRigFilter,
        inCurrentRig
      })
    : '';
}

function closeGitDiffModal() {
  const overlay = document.getElementById('gitDiffModal');
  if (overlay) overlay.classList.remove('open');
}

function renderGitDiffLinesHtml(diffText) {
  const lines = String(diffText || '').split('\n');
  return lines.map(line => {
    let cls = 'diff-line';
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git') || line.startsWith('# ===')) {
      cls += ' diff-meta';
    } else if (line.startsWith('@@')) {
      cls += ' diff-hunk';
    } else if (line.startsWith('+')) {
      cls += ' diff-add';
    } else if (line.startsWith('-')) {
      cls += ' diff-del';
    }
    return `<span class="${cls}">${escapeHtml(line)}</span>`;
  }).join('');
}

function buildDemoGitDiff(seatId, file = '') {
  const target = AGENTS.find(a => a.id === seatId);
  const g = target && target.git;
  const dirName = (g && g.dirName) || 'core-platform';
  const rel = String(file || '').trim();
  const isCoder4 = String(seatId).includes('coder4');
  const sampleDiff = isCoder4
    ? [
        'diff --git a/src/core/dispatcher.ts b/src/core/dispatcher.ts',
        'index 8a4f21c..d2b9104 100644',
        '--- a/src/core/dispatcher.ts',
        '+++ b/src/core/dispatcher.ts',
        '@@ -41,7 +41,11 @@ export async function dispatchChunk(req: ChunkRequest) {',
        '-  return sendLegacyChunk(req.payload);',
        '+  if (req.byteLength > STRICT_CHUNK_LIMIT) {',
        '+    throw new ChunkLimitError(req.byteLength, STRICT_CHUNK_LIMIT);',
        '+  }',
        '+  return sendStrictChunk(req.payload, { backoffMs: 250 });',
        ' }'
      ].join('\n')
    : [
        'diff --git a/src/core/dispatcher.ts b/src/core/dispatcher.ts',
        'index 8a4f21c..9e1c4a0 100644',
        '--- a/src/core/dispatcher.ts',
        '+++ b/src/core/dispatcher.ts',
        '@@ -39,8 +39,10 @@ export async function dispatchChunk(req: ChunkRequest) {',
        '   const traceId = ensureTraceId(req);',
        '-  return sendLegacyChunk(req.payload);',
        '+  // ELB-001: route through idempotent retry queue',
        '+  return retryQueue.enqueue(traceId, req.payload);',
        ' }'
      ].join('\n');
  return {
    ok: true,
    seatId,
    dirName,
    file: rel,
    truncated: false,
    redacted: false,
    stat: ` ${rel || 'src/core/dispatcher.ts'} | 7 +++++--\n 1 file changed, 5 insertions(+), 2 deletions(-)`,
    diff: sampleDiff
  };
}

async function openGitDiffModal(seatId, file = '') {
  const sid = String(seatId || '').trim();
  const relFile = String(file || '').trim();
  if (!sid) return;
  const overlay = document.getElementById('gitDiffModal');
  const bodyEl = document.getElementById('gitDiffModalBody');
  const titleEl = document.getElementById('gitDiffModalTitle');
  if (!overlay || !bodyEl) return;

  if (titleEl) {
    titleEl.textContent = `${td('git.modalTitle')} • ${shortSeat(sid)}${relFile ? ` • ${relFile}` : ''}`;
  }
  bodyEl.innerHTML = `<div style="font-family:var(--font-mono); font-size:12px; color:#94a3b8; padding:16px 4px;">⏳ ${escapeHtml(td('git.loadingDiff'))}</div>`;
  overlay.classList.add('open');

  try {
    let data = null;
    if (IS_LIVE) {
      const qs = new URLSearchParams({ seat: sid });
      if (relFile) qs.set('file', relFile);
      const res = await deckFetch(`/api/git/diff?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json && json.ok) data = json;
      else throw new Error((json && json.error) || `HTTP ${res.status}`);
    } else {
      data = buildDemoGitDiff(sid, relFile);
    }
    renderGitDiffModalContent(sid, relFile, data);
  } catch (err) {
    bodyEl.innerHTML = `<div style="font-family:var(--font-mono); font-size:12px; color:#fda4af; padding:12px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.35); border-radius:7px;">⚠️ ${escapeHtml(td('git.diffLoadFailed'))} ${escapeHtml(err.message || '')}</div>`;
  }
}

function renderGitDiffModalContent(seatId, activeFile, data) {
  const bodyEl = document.getElementById('gitDiffModalBody');
  if (!bodyEl) return;
  const agent = AGENTS.find(a => a.id === seatId);
  const g = (agent && agent.git) || (window.LIVE_GIT_RADAR && window.LIVE_GIT_RADAR.bySeatId && window.LIVE_GIT_RADAR.bySeatId[seatId]) || null;
  const conflictSet = new Set((g && g.conflictFiles) || []);
  const dirtyFiles = ((g && Array.isArray(g.files)) ? g.files.map(f => (typeof f === 'string' ? f : f && f.path)).filter(Boolean) : []).slice(0, 14);

  const fileChipsHtml = dirtyFiles.length > 0
    ? `<div class="git-file-pills" style="margin-bottom:10px;">
        <button type="button" class="git-file-pill ${!activeFile ? 'is-active' : ''}" data-seat="${escapeHtml(seatId)}" onclick="openGitDiffModal(this.getAttribute('data-seat'), '')">${escapeHtml(td('git.allFiles'))}</button>
        ${dirtyFiles.map(fp => {
          const isConf = conflictSet.has(fp);
          const isAct = activeFile === fp;
          return `<button type="button" class="git-file-pill ${isConf ? 'is-conflict' : ''} ${isAct ? 'is-active' : ''}" title="${escapeHtml(fp)}" data-seat="${escapeHtml(seatId)}" data-file="${escapeHtml(fp)}" onclick="openGitDiffModal(this.getAttribute('data-seat'), this.getAttribute('data-file'))">${isConf ? '⚔️ ' : ''}${escapeHtml(fp)}</button>`;
        }).join('')}
      </div>`
    : '';

  const notices = [];
  if (data.redacted) {
    notices.push(`<div class="git-conflict-banner is-warn" style="margin-bottom:8px;">${escapeHtml(td('git.redactedNote'))}</div>`);
  }
  if (data.truncated) {
    notices.push(`<div style="font-family:var(--font-mono); font-size:10.5px; color:#94a3b8; margin-bottom:8px;">ℹ️ ${escapeHtml(td('git.truncatedNote'))}</div>`);
  }

  const metaBar = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px; font-family:var(--font-mono); font-size:11px; color:#94a3b8;">
      <span>📂 <b style="color:#e2e8f0;">${escapeHtml(data.dirName || (g && g.dirName) || seatId)}</b>${g && g.branch ? ` • ⎇ <b style="color:#7dd3fc;">${escapeHtml(g.branch)}</b>` : ''}</span>
      ${data.file ? `<span style="color:#fde68a;">${escapeHtml(data.file)}</span>` : ''}
    </div>
  `;

  const statHtml = data.stat
    ? `<pre style="margin:0 0 10px 0; padding:8px 10px; border-radius:6px; background:rgba(15,23,42,0.72); border:1px solid rgba(56,189,248,0.18); font-family:var(--font-mono); font-size:10.5px; color:#94a3b8; overflow-x:auto;">${escapeHtml(data.stat)}</pre>`
    : '';

  const diffBody = data.diff && data.diff.trim()
    ? `<pre class="git-diff-pre">${renderGitDiffLinesHtml(data.diff)}</pre>`
    : `<div style="padding:18px; text-align:center; font-family:var(--font-mono); font-size:12px; color:#94a3b8; background:rgba(15,23,42,0.5); border-radius:8px;">${escapeHtml(td('git.emptyDiff'))}</div>`;

  bodyEl.innerHTML = `${metaBar}${fileChipsHtml}${notices.join('')}${statHtml}${diffBody}`;
}

// ===== Shift Catch-Up / Overnight Digest UI (Iteration 2 / ADR-0014) =====
const SHIFT_LAST_SEEN_KEY = 'rigcommander_last_seen_v1';
let shiftSessionPrevVisitMs = 0;
try {
  const prevSeen = Number(localStorage.getItem(SHIFT_LAST_SEEN_KEY) || 0);
  const nowInit = Date.now();
  if (Number.isFinite(prevSeen) && prevSeen > 0 && nowInit - prevSeen >= 10 * 60 * 1000 && nowInit - prevSeen <= 7 * 24 * 3600 * 1000) {
    shiftSessionPrevVisitMs = prevSeen;
  }
  localStorage.setItem(SHIFT_LAST_SEEN_KEY, String(nowInit));
} catch {}
window.addEventListener('beforeunload', () => {
  try { localStorage.setItem(SHIFT_LAST_SEEN_KEY, String(Date.now())); } catch {}
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    try { localStorage.setItem(SHIFT_LAST_SEEN_KEY, String(Date.now())); } catch {}
  }
});

let activeDigestWindow = 8; // 'visit' | 1 | 4 | 8 | 24
let activeDigestFilter = 'all'; // 'all' | 'critical' | 'operator_action' | 'git_alert' | 'ctx_event'
let lastLoadedShiftDigest = null;
let lastLoadedShiftMarkdown = '';

function updateShiftDigestBadge() {
  const badge = document.getElementById('btnShiftDigestBadge');
  if (!badge) return;
  const meta = window.LIVE_SHIFT_META;
  const crit = (meta && Number(meta.criticalLast1h)) || 0;
  if (crit > 0) {
    badge.textContent = String(crit > 99 ? '99+' : crit);
    badge.style.display = 'inline-flex';
  } else {
    badge.style.display = 'none';
  }
}

function closeShiftDigestModal() {
  const overlay = document.getElementById('shiftDigestModal');
  if (overlay) overlay.classList.remove('open');
}

let activeDigestShiftId = '';
let rotateShiftFormOpen = false;

function setShiftDigestWindow(win) {
  activeDigestShiftId = '';
  if (win === 'shift' || win === 'visit') activeDigestWindow = win;
  else activeDigestWindow = Number(win) || 8;
  refreshShiftDigestModal();
}

function selectShiftLedgerRecord(shiftId) {
  activeDigestShiftId = String(shiftId || '').trim();
  rotateShiftFormOpen = false;
  refreshShiftDigestModal();
}

function toggleRotateShiftForm(force) {
  if (IS_READ_ONLY_MODE) return;
  rotateShiftFormOpen = typeof force === 'boolean' ? force : !rotateShiftFormOpen;
  if (lastLoadedShiftDigest) renderShiftDigestModalContent(lastLoadedShiftDigest);
}

function ensureDemoShiftLedger() {
  if (!window.DEMO_SHIFT_LEDGER) {
    const now = Date.now();
    const closed = (window.DemoFixtures && typeof window.DemoFixtures.buildDemoClosedShifts === 'function')
      ? window.DemoFixtures.buildDemoClosedShifts(now, deckLang)
      : [];
    const labelFn = typeof formatDefaultShiftLabel === 'function' ? formatDefaultShiftLabel : (() => (deckLang === 'en' ? 'Active Shift' : 'Текущая смена'));
    window.DEMO_SHIFT_LEDGER = {
      activeShift: {
        shiftId: 'shift-demo-active',
        label: labelFn(now, deckLang),
        startedAt: new Date(now - 3 * 3600000).toISOString(),
        status: 'active',
        rigFilter: 'all',
        note: ''
      },
      closedShifts: closed
    };
  }
  return window.DEMO_SHIFT_LEDGER;
}

async function submitRotateShift() {
  if (IS_READ_ONLY_MODE) return;
  const labelEl = document.getElementById('shiftRotateNextLabel');
  const noteEl = document.getElementById('shiftRotateNote');
  const nextLabel = labelEl ? String(labelEl.value || '').trim() : '';
  const note = noteEl ? String(noteEl.value || '').trim() : '';
  try {
    if (IS_LIVE) {
      const res = await deckFetch('/api/shifts/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nextLabel,
          note,
          lang: deckLang,
          rigFilter: currentRigFilter || 'all'
        })
      });
      const json = await res.json();
      if (!res.ok || !json || !json.ok) {
        throw new Error((json && json.error) || `HTTP ${res.status}`);
      }
    } else {
      const ledger = ensureDemoShiftLedger();
      const now = Date.now();
      const curDigest = lastLoadedShiftDigest || (buildDemoShiftDigestPayload(8, 0) || {}).digest;
      if (curDigest && typeof buildShiftRecord === 'function') {
        const closedRec = buildShiftRecord({
          shiftId: ledger.activeShift.shiftId,
          label: ledger.activeShift.label,
          startedAt: ledger.activeShift.startedAt,
          endedAt: new Date(now).toISOString(),
          note,
          rigFilter: currentRigFilter || 'all',
          digest: curDigest
        });
        ledger.closedShifts.push(closedRec);
      }
      const labelFn = typeof formatDefaultShiftLabel === 'function' ? formatDefaultShiftLabel : (() => (deckLang === 'en' ? 'New Shift' : 'Новая смена'));
      ledger.activeShift = {
        shiftId: `shift-demo-${now}`,
        label: nextLabel || labelFn(now, deckLang),
        startedAt: new Date(now).toISOString(),
        status: 'active',
        rigFilter: currentRigFilter || 'all',
        note: ''
      };
    }
    rotateShiftFormOpen = false;
    activeDigestShiftId = '';
    activeDigestWindow = 'shift';
    if (typeof showToast === 'function') showToast(td('digest.rotateDone'));
    await refreshShiftDigestModal();
  } catch (err) {
    if (typeof showToast === 'function') showToast(`⚠️ ${err.message || 'Shift rotation failed'}`);
  }
}

let activeDigestSliceFilter = '';
function setShiftDigestFilter(filterKey) {
  activeDigestFilter = filterKey || 'all';
  if (lastLoadedShiftDigest) renderShiftDigestModalContent(lastLoadedShiftDigest);
}

function setShiftDigestSliceFilter(sliceName) {
  const clean = String(sliceName || '').trim();
  activeDigestSliceFilter = activeDigestSliceFilter === clean ? '' : clean;
  if (lastLoadedShiftDigest) renderShiftDigestModalContent(lastLoadedShiftDigest);
}

function copyShiftDigestMarkdown() {
  const md = lastLoadedShiftMarkdown || (typeof formatShiftDigestMarkdown === 'function' && lastLoadedShiftDigest ? formatShiftDigestMarkdown(lastLoadedShiftDigest, deckLang) : '');
  if (!md) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(md).then(() => {
      if (typeof showToast === 'function') showToast(td('digest.copiedMd'));
    }).catch(() => copyCmd(md));
  } else {
    copyCmd(md);
  }
}

async function sendShiftDigestToTelegram() {
  if (IS_READ_ONLY_MODE) return;
  if (!IS_LIVE) {
    if (typeof showToast === 'function') showToast(td('digest.sentTgDemo'));
    return;
  }
  const btn = document.getElementById('btnSendDigestTelegram');
  if (btn) btn.disabled = true;
  try {
    const res = await deckFetch('/api/digest/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lang: deckLang,
        window: activeDigestWindow === 'shift' ? 'shift' : undefined,
        hours: typeof activeDigestWindow === 'number' ? activeDigestWindow : 8,
        shiftId: activeDigestShiftId || ''
      })
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json && json.ok) {
      if (typeof showToast === 'function') showToast(td('digest.sentTgOk'));
    } else if (json && json.code === 'TELEGRAM_NOT_CONFIGURED') {
      if (typeof showToast === 'function') showToast(td('digest.sentTgNotCfg'));
      closeShiftDigestModal();
      if (typeof openGuardrailsModal === 'function') openGuardrailsModal('telegram');
    } else {
      if (typeof showToast === 'function') showToast(`⚠️ ${(json && json.error) || `HTTP ${res.status}`}`);
    }
  } catch (err) {
    if (typeof showToast === 'function') showToast(`⚠️ ${err.message || 'Telegram send failed'}`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function dispatchShiftAttentionAction(transport, seatId, payload) {
  closeShiftDigestModal();
  if (transport === 'modal_terminal' && seatId) {
    selectAgent(seatId);
    openTerminalModal(seatId);
  } else if (transport === 'git_diff' && seatId) {
    openGitDiffModal(seatId, payload || '');
  } else if (seatId) {
    selectAgent(seatId);
  }
}

function buildDemoShiftDigestPayload(windowHours, sinceMs, shiftId = '') {
  if (typeof buildShiftDigest !== 'function') return null;
  const ledger = ensureDemoShiftLedger();
  const closedShifts = Array.isArray(ledger.closedShifts) ? ledger.closedShifts : [];
  const recentShifts = [...closedShifts].reverse().slice(0, 12).map(s => ({
    shiftId: s.shiftId,
    label: s.label,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    note: s.note || '',
    kpis: s.kpis || {}
  }));

  if (shiftId) {
    const archived = closedShifts.find(s => s.shiftId === shiftId);
    if (archived) {
      const archivedEpics = Array.isArray(archived.epics) ? archived.epics : (archived.epicRollups || []);
      const archivedDigest = {
        version: 2,
        nowIso: archived.endedAt,
        cutoffIso: archived.startedAt,
        windowHours: Math.max(0.25, Math.round((((Date.parse(archived.endedAt) || 0) - (Date.parse(archived.startedAt) || 0)) / 3600000) * 10) / 10),
        rigFilter: archived.rigFilter || 'all',
        kpis: archived.kpis || {},
        openAttentionNow: archived.openAttentionNow || [],
        completedSlices: archived.completedSlices || [],
        activeSlices: archived.activeSlices || [],
        epicRollups: archivedEpics,
        recentDecisions: archived.recentDecisions || [],
        timeline: [],
        historyMeta: { fileName: 'shifts.jsonl', totalStored: closedShifts.length },
        activeShift: ledger.activeShift,
        recentShifts,
        viewingShift: {
          shiftId: archived.shiftId,
          label: archived.label,
          startedAt: archived.startedAt,
          endedAt: archived.endedAt,
          note: archived.note || ''
        },
        epicHistory: {},
        shiftComparison: null
      };
      archivedDigest.epicHistory = typeof computeEpicShiftHistory === 'function'
        ? computeEpicShiftHistory(closedShifts.filter(s => s.shiftId !== archived.shiftId && (Date.parse(s.startedAt) || 0) < (Date.parse(archived.startedAt) || 0)), archivedDigest)
        : {};
      const markdown = typeof formatShiftDigestMarkdown === 'function' ? formatShiftDigestMarkdown(archivedDigest, deckLang) : '';
      return { ok: true, digest: archivedDigest, markdown };
    }
  }

  const snap = window.ONTOLOGY_SNAPSHOT || {};
  const demoNodes = AGENTS.map(a => ({
    canonicalSessionName: a.id,
    rigId: a.id.includes('@') ? a.id.split('@')[1] : 'core-platform',
    activityState: {
      display: a.state === 'urgent' ? 'needs-input' : (a.state === 'working' ? 'working' : 'idle'),
      needsInput: a.state === 'urgent' ? { count: 1, reason: a.needsInputReason || 'permission_prompt' } : { count: 0 },
      shellExited: Boolean(a.shellExited)
    },
    contextUsage: typeof a.ctxPct === 'number' ? { usedPercentage: a.ctxPct } : null,
    parkedData: a.parkedData || null,
    assignedWorkCount: a.assignedWorkCount || 0,
    usage: a.usage || null
  }));
  const effectiveSinceMs = activeDigestWindow === 'shift' && ledger.activeShift && ledger.activeShift.startedAt
    ? (Date.parse(ledger.activeShift.startedAt) || sinceMs)
    : sinceMs;
  const digest = buildShiftDigest({
    windowHours,
    sinceMs: effectiveSinceMs,
    nowMs: Date.now(),
    rigFilter: currentRigFilter,
    events: Array.isArray(window.DEMO_SHIFT_EVENTS) ? window.DEMO_SHIFT_EVENTS : [],
    ganttItems: typeof getGanttItems === 'function' ? getGanttItems() : (Array.isArray(window.LIVE_GANTT) ? window.LIVE_GANTT : []),
    activeQueue: Array.isArray(window.DEMO_OPEN_QUEUE) ? window.DEMO_OPEN_QUEUE : (Array.isArray(LIVE_OPEN_QUEUE) ? LIVE_OPEN_QUEUE : []),
    decisions: Array.isArray(RECENT_DECISIONS) ? RECENT_DECISIONS : [],
    nodes: demoNodes,
    seatUsage: window.LIVE_SEAT_USAGE || {},
    fleetUsageSummary: window.LIVE_FLEET_USAGE || {},
    gitRadar: window.LIVE_GIT_RADAR || null,
    actionAudit: Array.isArray(snap.actionRecords) ? snap.actionRecords : [],
    intelligence: window.LIVE_INTELLIGENCE || null,
    historyMeta: {
      fileName: 'shift-events.jsonl',
      totalStored: (window.DEMO_SHIFT_EVENTS || []).length
    }
  });
  digest.activeShift = ledger.activeShift;
  digest.recentShifts = recentShifts;
  digest.viewingShift = null;
  digest.epicHistory = typeof computeEpicShiftHistory === 'function'
    ? computeEpicShiftHistory(closedShifts, digest)
    : {};
  const prevShift = closedShifts.length > 0 ? closedShifts[closedShifts.length - 1] : null;
  digest.shiftComparison = (prevShift && typeof compareShiftRecords === 'function')
    ? compareShiftRecords(digest, prevShift)
    : null;
  const markdown = typeof formatShiftDigestMarkdown === 'function' ? formatShiftDigestMarkdown(digest, deckLang) : '';
  return { ok: true, digest, markdown };
}

async function openShiftDigestModal(windowOpt = null) {
  rotateShiftFormOpen = false;
  activeDigestShiftId = '';
  if (windowOpt !== null && windowOpt !== undefined) {
    activeDigestWindow = (windowOpt === 'visit' || windowOpt === 'shift') ? windowOpt : (Number(windowOpt) || 8);
  } else if (shiftSessionPrevVisitMs > 0) {
    activeDigestWindow = 'visit';
  }
  const overlay = document.getElementById('shiftDigestModal');
  if (overlay) overlay.classList.add('open');
  await refreshShiftDigestModal();
}

let digestRequest = 0;
async function refreshShiftDigestModal() {
  const request = ++digestRequest;
  const bodyEl = document.getElementById('shiftDigestModalBody');
  if (!bodyEl) return;
  bodyEl.innerHTML = `<div style="font-family:var(--font-mono); font-size:12px; color:#94a3b8; padding:18px 4px;">⏳ ${escapeHtml(td('digest.loading'))}</div>`;

  const useVisit = activeDigestWindow === 'visit' && shiftSessionPrevVisitMs > 0;
  const useShift = activeDigestWindow === 'shift';
  const hours = (useVisit || useShift) ? 8 : (Number(activeDigestWindow) || 8);
  const sinceMs = useVisit ? shiftSessionPrevVisitMs : 0;

  try {
    let data = null;
    if (IS_LIVE) {
      const qs = new URLSearchParams({ hours: String(hours), lang: deckLang });
      if (rigSelection !== 'all') {
        qs.set('scope', 'selected');
        for (const id of rigSelection) qs.append('rigId', id);
      }
      if (activeDigestShiftId) qs.set('shiftId', activeDigestShiftId);
      else if (useShift) qs.set('window', 'shift');
      else if (sinceMs > 0) qs.set('sinceMs', String(sinceMs));
      const res = await deckFetch(`/api/digest?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json && json.ok && json.digest) data = json;
      else throw new Error((json && json.error) || `HTTP ${res.status}`);
    } else {
      data = buildDemoShiftDigestPayload(hours, sinceMs, activeDigestShiftId);
    }
    if (request !== digestRequest) return;
    if (!data || !data.digest) throw new Error('Digest unavailable');
    lastLoadedShiftDigest = data.digest;
    lastLoadedShiftMarkdown = data.markdown || '';
    if (data.digest.epicHistory && !activeDigestShiftId) {
      window.LIVE_EPIC_HISTORY = data.digest.epicHistory;
      if (swimlanesGroupByEpic) renderSwimlanes();
    }
    renderShiftDigestModalContent(data.digest);
  } catch (err) {
    if (request !== digestRequest) return;
    bodyEl.innerHTML = `<div style="font-family:var(--font-mono); font-size:12px; color:#fda4af; padding:12px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.35); border-radius:7px;">⚠️ ${escapeHtml(err.message || 'Failed to load shift digest')}</div>`;
  }
}

function renderShiftDigestModalContent(digest) {
  const bodyEl = document.getElementById('shiftDigestModalBody');
  if (!bodyEl || !digest) return;
  if (window.ShiftDigestView && typeof window.ShiftDigestView.renderShiftDigestModalHtml === 'function') {
    bodyEl.innerHTML = window.ShiftDigestView.renderShiftDigestModalHtml(digest, {
      lang: deckLang,
      td,
      activeDigestWindow,
      activeDigestFilter,
      activeDigestSliceFilter,
      shiftSessionPrevVisitMs,
      fallbackHistoryMeta: window.LIVE_SHIFT_META || null,
      selectedShiftId: activeDigestShiftId,
      rotateFormOpen: rotateShiftFormOpen,
      readOnlyMode: Boolean(IS_READ_ONLY_MODE)
    });
  }
}

// ===== Command Palette (⌘K) + Safe Queue Triage (Iteration 3 / ADR-0015) =====
const PALETTE_RECENT_KEY = 'rigcommander_palette_recent_v1';
const PALETTE_ARM_TTL_MS = 6000;
let paletteQuery = '';
let paletteResults = [];
let paletteActiveIdx = 0;
let paletteArmed = null; // { id, at }
let paletteRecent = [];
let paletteIndexCache = null;
try {
  const rawRecent = JSON.parse(localStorage.getItem(PALETTE_RECENT_KEY) || '[]');
  paletteRecent = Array.isArray(rawRecent) ? rawRecent.filter(x => typeof x === 'string').slice(0, 8) : [];
} catch {}

function getPaletteSeatSummaries() {
  return AGENTS.map(a => ({
    id: a.id,
    state: a.state,
    shellExited: Boolean(a.shellExited),
    parked: Boolean(a.parkedData && a.parkedData.parked),
    needsInputCount: a.needsInputCount || 0,
    ctxPct: typeof a.ctxPct === 'number' ? a.ctxPct : null,
    role: typeof formatRoleForRig === 'function' ? formatRoleForRig(a.role || '') : (a.role || ''),
    icon: a.icon || '🤖',
    harness: a.harness || '',
    model: a.model || ''
  })).filter(s => inCurrentRig(s.id));
}

function getPaletteOpenQueue() {
  if (IS_LIVE) return Array.isArray(LIVE_OPEN_QUEUE) ? LIVE_OPEN_QUEUE : [];
  return Array.isArray(window.DEMO_OPEN_QUEUE) ? window.DEMO_OPEN_QUEUE : [];
}

function computeQueueTriageNow() {
  if (typeof triageQueueItems !== 'function') return null;
  // Triage must know ALL fleet seats, including infra/kernel seats hidden from the graph,
  // otherwise items addressed to them are falsely reported as "orphaned".
  const seatMap = new Map();
  const rawNodes = IS_LIVE && Array.isArray(window.LIVE_RAW_NODES) ? window.LIVE_RAW_NODES : [];
  for (const n of rawNodes) {
    const id = n && n.canonicalSessionName;
    if (!id) continue;
    const disp = (n.activityState && n.activityState.display) || '';
    seatMap.set(id, {
      id,
      state: disp === 'needs-input' ? 'urgent' : (disp === 'working' || disp === 'running' ? 'working' : 'idle'),
      shellExited: false,
      parked: false,
      needsInputCount: (n.activityState && n.activityState.needsInput && n.activityState.needsInput.count) || 0,
      sessionStatus: n.sessionStatus || '',
      intentionallyStopped: Boolean(n.intentionallyStopped)
    });
  }
  for (const a of AGENTS) {
    const base = seatMap.get(a.id) || {};
    seatMap.set(a.id, {
      ...base,
      id: a.id,
      state: a.state,
      shellExited: Boolean(a.shellExited),
      parked: Boolean(a.parkedData && a.parkedData.parked),
      needsInputCount: a.needsInputCount || 0
    });
  }
  return triageQueueItems({
    openQueue: getPaletteOpenQueue(),
    seats: Array.from(seatMap.values()),
    nowMs: Date.now(),
    lang: deckLang,
    rigFilter: currentRigFilter
  });
}

function updatePaletteTriageBadge(triage) {
  const badge = document.getElementById('btnPaletteTriageBadge');
  if (!badge) return;
  const tri = triage || computeQueueTriageNow();
  const p0 = tri ? Number(tri.counts.p0 || 0) : 0;
  const p1 = tri ? Number(tri.counts.p1 || 0) : 0;
  const urgent = p0 + p1;
  if (urgent > 0) {
    badge.textContent = String(urgent > 99 ? '99+' : urgent);
    badge.style.display = 'inline-flex';
    badge.classList.toggle('is-p0', p0 > 0);
    badge.classList.toggle('is-p1', p0 === 0 && p1 > 0);
    badge.title = td('palette.triageBadgeTip', { n: urgent }) + (tri.noiseCount ? ` • ${td('palette.noiseHidden', { n: tri.noiseCount })}` : '');
  } else {
    badge.style.display = 'none';
    badge.classList.remove('is-p0', 'is-p1');
  }
}

function buildPaletteIndexNow() {
  if (typeof buildPaletteIndex !== 'function') return [];
  const triage = computeQueueTriageNow();
  updatePaletteTriageBadge(triage);
  const allGantt = typeof getGanttItems === 'function' ? getGanttItems() : [];
  const ganttSlices = allGantt
    .filter(it => it && inCurrentRig(it.to || it.destinationSession))
    .map(it => String((it && (it.slice || it.chain)) || '').replace(/^slice:/, '').trim())
    .filter(s => s && !/^q:|stuck-sweep|change-detector|opgate/i.test(s));
  const slices = Array.from(new Set(ganttSlices));

  let epics = [];
  if (typeof computeEpicSliceFinOps === 'function') {
    const fin = computeEpicSliceFinOps({
      agents: AGENTS,
      seatUsage: window.LIVE_SEAT_USAGE || null,
      ganttItems: allGantt,
      openQueueItems: getPaletteOpenQueue(),
      rigFilter: currentRigFilter,
      windowKey: typeof budgetWindow === 'string' ? budgetWindow : 'h24'
    });
    const histMap = (lastLoadedShiftDigest && lastLoadedShiftDigest.epicHistory) || window.LIVE_EPIC_HISTORY || {};
    epics = (fin && Array.isArray(fin.epics) ? fin.epics : []).map(ep => {
      const h = histMap[ep.epic] || null;
      return h ? { ...ep, shiftsSpan: h.shiftsSpan || 0, stalled: Boolean(h.stalled) } : ep;
    });
  }

  let shifts = null;
  if (IS_LIVE) {
    const liveLedger = window.LIVE_SHIFT_LEDGER || null;
    const fallbackActive = (lastLoadedShiftDigest && lastLoadedShiftDigest.activeShift) || (window.LIVE_SHIFT_META && window.LIVE_SHIFT_META.activeShift) || null;
    const fallbackRecent = (lastLoadedShiftDigest && Array.isArray(lastLoadedShiftDigest.recentShifts)) ? lastLoadedShiftDigest.recentShifts : [];
    const activeShift = (liveLedger && liveLedger.activeShift) || fallbackActive;
    const recentShifts = (liveLedger && Array.isArray(liveLedger.recentShifts)) ? liveLedger.recentShifts : fallbackRecent;
    const tgConfigured = Boolean(window.GUARDRAILS_STATE && window.GUARDRAILS_STATE.telegram && window.GUARDRAILS_STATE.telegram.configured);
    if (activeShift || recentShifts.length > 0) {
      shifts = {
        activeShift,
        recentShifts,
        canRotate: !IS_READ_ONLY_MODE,
        canSendTelegram: !IS_READ_ONLY_MODE && tgConfigured
      };
    }
  } else {
    const demoLedger = ensureDemoShiftLedger();
    const closed = Array.isArray(demoLedger.closedShifts) ? demoLedger.closedShifts : [];
    shifts = {
      activeShift: demoLedger.activeShift || null,
      recentShifts: [...closed].reverse().slice(0, 8),
      canRotate: !IS_READ_ONLY_MODE,
      canSendTelegram: !IS_READ_ONLY_MODE
    };
  }

  const intel = window.LIVE_INTELLIGENCE || {};
  const findings = Array.isArray(intel.allFindings) ? intel.allFindings : (Array.isArray(intel.findings) ? intel.findings : []);
  return buildPaletteIndex({
    seats: getPaletteSeatSummaries(),
    triage,
    slices,
    epics,
    shifts,
    findings: findings.filter(findingInCurrentRig),
    lang: deckLang,
    isLive: IS_LIVE
  });
}

function openCommandPalette(initialQuery = '') {
  const overlay = document.getElementById('commandPalette');
  const input = document.getElementById('paletteInput');
  if (!overlay || !input) return;
  paletteIndexCache = buildPaletteIndexNow();
  paletteQuery = String(initialQuery || '');
  paletteActiveIdx = 0;
  paletteArmed = null;
  input.value = paletteQuery;
  input.placeholder = td('palette.placeholder');
  overlay.classList.add('open');
  renderCommandPalette();
  setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 0);
}

function closeCommandPalette() {
  const overlay = document.getElementById('commandPalette');
  if (!overlay || !overlay.classList.contains('open')) return;
  overlay.classList.remove('open');
  paletteArmed = null;
}

function onPaletteInput(val) {
  paletteQuery = String(val || '');
  paletteActiveIdx = 0;
  paletteArmed = null;
  renderCommandPalette();
}

function setPaletteScope(prefix) {
  const input = document.getElementById('paletteInput');
  const parsed = typeof parsePaletteQuery === 'function' ? parsePaletteQuery(paletteQuery) : { text: paletteQuery };
  paletteQuery = `${prefix}${parsed.text ? parsed.text : ''}`;
  if (input) { input.value = paletteQuery; input.focus(); }
  paletteActiveIdx = 0;
  paletteArmed = null;
  renderCommandPalette();
}

function highlightPaletteTitle(title, indices) {
  const str = String(title || '');
  if (!Array.isArray(indices) || indices.length === 0) return escapeHtml(str);
  const set = new Set(indices);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = escapeHtml(str.charAt(i));
    out += set.has(i) ? `<mark>${ch}</mark>` : ch;
  }
  return out;
}

function renderCommandPalette() {
  const resultsEl = document.getElementById('paletteResults');
  const scopeBar = document.getElementById('paletteScopeBar');
  const scopeChip = document.getElementById('paletteScopeChip');
  const footer = document.getElementById('paletteFooter');
  if (!resultsEl) return;
  const items = paletteIndexCache || [];
  paletteResults = typeof rankPaletteItems === 'function'
    ? rankPaletteItems(items, paletteQuery, { limit: 40, recentIds: paletteRecent })
    : [];
  if (paletteActiveIdx >= paletteResults.length) paletteActiveIdx = Math.max(0, paletteResults.length - 1);

  const parsed = typeof parsePaletteQuery === 'function' ? parsePaletteQuery(paletteQuery) : { scope: 'all' };
  const scopes = [
    ['', 'all', td('palette.scopeAll')],
    ['>', 'action', td('palette.scopeActions')],
    ['@', 'seat', td('palette.scopeSeats')],
    ['#', 'queue', td('palette.scopeQueue')],
    ['!', 'epic', td('palette.scopeEpics')],
    ['/', 'nav', td('palette.scopeNav')]
  ];
  if (scopeBar) {
    scopeBar.innerHTML = scopes.map(([pfx, sc, lbl]) => {
      const count = sc === 'all' ? items.length : items.filter(i => i.kind === sc).length;
      return `<button type="button" class="palette-scope-btn ${parsed.scope === sc ? 'active' : ''}" data-scope="${sc}" onclick="setPaletteScope('${pfx}')"><b>${pfx || '∗'}</b> ${escapeHtml(lbl)} <span>${count}</span></button>`;
    }).join('');
  }
  if (scopeChip) {
    scopeChip.textContent = parsed.scope === 'all' ? '' : parsed.scope.toUpperCase();
    scopeChip.style.display = parsed.scope === 'all' ? 'none' : 'inline-flex';
  }

  if (paletteResults.length === 0) {
    const emptyQueue = parsed.scope === 'queue';
    resultsEl.innerHTML = `<div class="palette-empty">${escapeHtml(emptyQueue ? td('palette.queueClean') : td('palette.noResults'))}</div>`;
  } else {
    const groupLabels = {
      triage: td('palette.groupTriage'),
      queue: td('palette.groupQueue'),
      actions: td('palette.groupActions'),
      epics: td('palette.groupEpics'),
      shifts: td('palette.groupShifts'),
      seats: td('palette.groupSeats'),
      findings: td('palette.groupFindings'),
      slices: td('palette.groupSlices'),
      navigate: td('palette.groupNav')
    };
    const showGroups = !parsed.text;
    let lastGroup = '';
    resultsEl.innerHTML = paletteResults.map((it, idx) => {
      const isActive = idx === paletteActiveIdx;
      const isArmed = paletteArmed && paletteArmed.id === it.id && Date.now() - paletteArmed.at < PALETTE_ARM_TTL_MS;
      let header = '';
      if (showGroups && it.group !== lastGroup) {
        lastGroup = it.group;
        header = `<div class="palette-group-label">${escapeHtml(groupLabels[it.group] || it.group)}</div>`;
      }
      const sevCls = it.severity ? ` sev-${it.severity}` : '';
      const riskBadge = it.risk === 'write'
        ? `<span class="palette-risk-badge" title="${escapeHtml(td('palette.writeTip'))}">✍ ${escapeHtml(td('palette.writeBadge'))}</span>`
        : '';
      const recentBadge = !parsed.text && paletteRecent.includes(it.id) ? `<span class="palette-recent-badge">↺</span>` : '';
      return `${header}
        <div class="palette-item${isActive ? ' active' : ''}${isArmed ? ' armed' : ''}${sevCls}" role="option" aria-selected="${isActive}" data-idx="${idx}" data-id="${escapeHtml(it.id)}"
             onmousemove="setPaletteActive(${idx}, true)" onclick="executePaletteItem(${idx}, event)">
          <span class="palette-item-ico">${escapeHtml(it.icon || '•')}</span>
          <div class="palette-item-main">
            <div class="palette-item-title">${highlightPaletteTitle(it.title, it.matchIndices)}</div>
            ${isArmed
              ? `<div class="palette-item-sub palette-armed-sub">${escapeHtml(td('palette.confirmHint', { seat: shortSeat(it.action.seatId || '') || it.targetLabel || 'target' }))}</div>`
              : (it.subtitle ? `<div class="palette-item-sub">${escapeHtml(it.subtitle)}</div>` : '')}
          </div>
          ${recentBadge}${riskBadge}
        </div>`;
    }).join('');
    const activeEl = resultsEl.querySelector('.palette-item.active');
    if (activeEl && activeEl.scrollIntoView) activeEl.scrollIntoView({ block: 'nearest' });
  }

  if (footer) {
    footer.innerHTML = `
      <span><kbd>↑</kbd><kbd>↓</kbd> ${escapeHtml(td('palette.kbNav'))}</span>
      <span><kbd>↵</kbd> ${escapeHtml(td('palette.kbRun'))}</span>
      <span><kbd>⇧↵</kbd> ${escapeHtml(td('palette.kbSeat'))}</span>
      <span><kbd>Esc</kbd> ${escapeHtml(td('palette.kbClose'))}</span>
      <span style="margin-left:auto; color:#64748b;">${escapeHtml(td('palette.safeNote'))}</span>
    `;
  }
}

function setPaletteActive(idx, fromMouse = false) {
  if (idx === paletteActiveIdx) return;
  paletteActiveIdx = Math.max(0, Math.min(paletteResults.length - 1, idx));
  if (!fromMouse) paletteArmed = null;
  const resultsEl = document.getElementById('paletteResults');
  if (!resultsEl) return;
  resultsEl.querySelectorAll('.palette-item').forEach(el => {
    const on = Number(el.getAttribute('data-idx')) === paletteActiveIdx;
    el.classList.toggle('active', on);
    el.setAttribute('aria-selected', String(on));
    if (on && !fromMouse && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  });
}

function onPaletteKeydown(e) {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    setPaletteActive(paletteActiveIdx + 1 >= paletteResults.length ? 0 : paletteActiveIdx + 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setPaletteActive(paletteActiveIdx - 1 < 0 ? paletteResults.length - 1 : paletteActiveIdx - 1);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (e.shiftKey) {
      const it = paletteResults[paletteActiveIdx];
      if (it && it.action && it.action.seatId) {
        rememberPaletteItem(it.id);
        closeCommandPalette();
        selectAgent(it.action.seatId);
      }
      return;
    }
    executePaletteItem(paletteActiveIdx, e);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (paletteArmed) {
      paletteArmed = null;
      renderCommandPalette();
    } else {
      closeCommandPalette();
    }
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const order = ['', '>', '@', '#', '!', '/'];
    const parsed = typeof parsePaletteQuery === 'function' ? parsePaletteQuery(paletteQuery) : { scope: 'all' };
    const curIdx = Math.max(0, ['all', 'action', 'seat', 'queue', 'epic', 'nav'].indexOf(parsed.scope));
    const nextIdx = (curIdx + (e.shiftKey ? order.length - 1 : 1)) % order.length;
    setPaletteScope(order[nextIdx]);
  }
}

function rememberPaletteItem(id) {
  if (typeof pushRecentPaletteId !== 'function') return;
  paletteRecent = pushRecentPaletteId(paletteRecent, id);
  try { localStorage.setItem(PALETTE_RECENT_KEY, JSON.stringify(paletteRecent)); } catch {}
}

function executePaletteItem(idx, ev) {
  const it = paletteResults[idx];
  if (!it || !it.action) return;
  if (ev && ev.stopPropagation) ev.stopPropagation();
  paletteActiveIdx = idx;

  // Two-step confirmation for any write-back action (no single-keystroke terminal writes)
  if (it.risk === 'write') {
    const armedValid = paletteArmed && paletteArmed.id === it.id && Date.now() - paletteArmed.at < PALETTE_ARM_TTL_MS;
    if (!armedValid) {
      paletteArmed = { id: it.id, at: Date.now() };
      renderCommandPalette();
      setTimeout(() => {
        if (paletteArmed && paletteArmed.id === it.id && Date.now() - paletteArmed.at >= PALETTE_ARM_TTL_MS) {
          paletteArmed = null;
          const pal = document.getElementById('commandPalette');
          if (pal && pal.classList.contains('open')) renderCommandPalette();
        }
      }, PALETTE_ARM_TTL_MS + 50);
      return;
    }
  }
  paletteArmed = null;
  rememberPaletteItem(it.id);
  const { type, seatId, payload } = it.action;

  if (type === 'open_view' && payload === 'queue_triage') {
    setPaletteScope('#');
    return;
  }
  closeCommandPalette();

  if (type === 'focus_seat' && seatId) {
    selectAgent(seatId);
  } else if (type === 'open_screen' && seatId) {
    selectAgent(seatId);
    openTerminalModal(seatId);
  } else if (type === 'open_context' && payload) {
    openQueueItemContext(payload);
  } else if (type === 'clipboard' && payload) {
    copyCmd(payload);
  } else if (type === 'gantt_slice') {
    openSliceOnGantt(payload || '');
  } else if (type === 'gantt_epic') {
    if (typeof openEpicOnGantt === 'function') openEpicOnGantt(payload || '');
  } else if (type === 'shift_digest') {
    openShiftDigestModal('shift');
  } else if (type === 'shift_record' && payload) {
    openShiftRecordFromPalette(payload);
  } else if (type === 'shift_rotate_form') {
    openShiftRotateFromPalette();
  } else if (type === 'shift_telegram') {
    sendShiftDigestToTelegram();
  } else if (type === 'nudge_queue' && seatId) {
    selectAgent(seatId);
    const desc = buildNudgeQueueAction(seatId, deckLang);
    sendTerminalRaw(seatId, desc.payload, 'cmdSendStatus', 'nudge_queue');
  } else if (type === 'compact_context' && seatId) {
    selectAgent(seatId);
    triggerEvalSuggestedAction('compact_context', seatId);
  } else if (type === 'open_view') {
    runPaletteView(payload);
  }
}

async function openShiftRecordFromPalette(shiftId) {
  const clean = String(shiftId || '').trim();
  if (!clean) return openShiftDigestModal('shift');
  rotateShiftFormOpen = false;
  activeDigestShiftId = clean;
  const overlay = document.getElementById('shiftDigestModal');
  if (overlay) overlay.classList.add('open');
  await refreshShiftDigestModal();
}

async function openShiftRotateFromPalette() {
  if (IS_READ_ONLY_MODE) return openShiftDigestModal('shift');
  activeDigestShiftId = '';
  activeDigestWindow = 'shift';
  rotateShiftFormOpen = true;
  const overlay = document.getElementById('shiftDigestModal');
  if (overlay) overlay.classList.add('open');
  await refreshShiftDigestModal();
}

function runPaletteView(view) {
  if (view === 'digest') openShiftDigestModal();
  else if (view === 'advisor') openFleetAdvisorModal('findings');
  else if (view === 'health') openFleetAdvisorModal('health');
  else if (view === 'worktrees') openFleetAdvisorModal('worktrees');
  else if (view === 'budget') openFleetAdvisorModal('budget');
  else if (view === 'finops_epics') {
    openFleetAdvisorModal('budget');
    setTimeout(() => {
      const sec = document.getElementById('finopsEpicsSection');
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  } else if (view === 'share_epics') {
    if (typeof openShareCardModal === 'function') openShareCardModal('epics');
  } else if (view === 'gantt') setCenterView(centerViewMode === 'gantt' ? 'graph' : 'gantt');
  else if (view === 'guardrails') openGuardrailsModal();
  else if (view === 'calm') toggleCalmMode();
  else if (view === 'refresh') refreshTelemetryNow(true);
  else if (view === 'lang') setDeckLang(deckLang === 'en' ? 'ru' : 'en');
  else if (view === 'tour') toggleSaTour();
}

function buildDemoContextDetail(qitemId) {
  const allDemo = [
    ...LIVE_QITEMS.map(q => ({
      qitemId: q.id,
      sourceSession: q.fromId || q.from,
      destinationSession: q.toId || q.to,
      state: q.state || 'done',
      tags: [q.slice ? (q.slice.startsWith('slice:') ? q.slice : `slice:${q.slice}`) : 'slice:demo', 'project:core-platform', 'body-context:packs/architecture-v2'],
      summary: q.summary || '',
      evidenceRef: 'docs/tasks/qa/PROOF.md',
      body: `${q.summary || ''}\n\nShared context references:\n- Spec: docs/tasks/pre-push-e2e-gate.md\n- Architecture: ADR-0012\n- Proof: docs/tasks/qa/PROOF.md\n- Candidate commit: 6512c14`
    })),
    ...Object.values(PAIR_ENVELOPES).flat().map(e => ({
      qitemId: e.id,
      sourceSession: e.from,
      destinationSession: e.to,
      state: e.state || 'done',
      tags: [e.slice ? `slice:${e.slice}` : 'slice:demo', 'project:core-platform', 'gate:qa', 'body-context:packs/qa-boundaries'],
      summary: e.summary || '',
      evidenceRef: 'docs/tasks/qa/PROOF.md',
      body: `${e.summary || ''}\n\nTransferred artifacts:\n- Spec: docs/tasks/${e.slice || 'slice'}.md\n- Architecture: ADR-0012\n- Evidence: docs/tasks/qa/PROOF.md`
    })),
    ...(Array.isArray(window.DEMO_OPEN_QUEUE) ? window.DEMO_OPEN_QUEUE : []).map(q => ({
      ...q,
      tags: [...(q.tags || []), 'project:core-platform'],
      body: `${q.summary || ''}\n\nShared context references:\n- Spec: docs/tasks/${((q.tags || [])[0] || 'slice:demo').replace('slice:', '')}.md\n- Architecture: ADR-0015`
    }))
  ];
  const hit = allDemo.find(r => r.qitemId === qitemId) || allDemo[0];
  const item = typeof extractItemContextMeta === 'function' ? extractItemContextMeta(hit) : hit;
  const graph = typeof buildSharedContextGraph === 'function' ? buildSharedContextGraph(allDemo) : null;
  const lineage = graph ? graph.getLineage(item) : { ancestors: [], descendants: [], blocker: null, dependents: [], parentRef: null, siblings: [], driftSignals: [] };
  const artifacts = typeof extractContextArtifacts === 'function'
    ? extractContextArtifacts(`${item.summary}\n${item.body}`, { selfId: item.id, evidenceRef: item.evidenceRef })
    : { docs: [], adrs: [], commits: [], linkedQitems: [], mentionedSeats: [] };
  const relatedDecisions = typeof matchRelatedDecisions === 'function'
    ? matchRelatedDecisions(RECENT_DECISIONS, item)
    : [];
  return { ok: true, item, artifacts, lineage, relatedDecisions };
}

async function openQueueItemContext(qitemId) {
  const id = String(qitemId || '').trim();
  if (!id) return;
  const overlay = document.getElementById('contextLineageModal');
  const bodyEl = document.getElementById('contextLineageModalBody');
  const titleEl = document.getElementById('contextLineageModalTitle');
  if (!overlay || !bodyEl) return;
  if (titleEl) titleEl.textContent = `${td('ctx.modalTitle')} • ${id.slice(-12)}`;
  bodyEl.innerHTML = `<div style="font-family:var(--font-mono); font-size:12px; color:#94a3b8; padding:16px 4px;">⏳ ${escapeHtml(td('ctx.loading'))}</div>`;
  overlay.classList.add('open');

  try {
    let data = null;
    if (IS_LIVE) {
      const res = await deckFetch(`/api/queue/item?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json && json.ok) data = json;
      else throw new Error((json && json.error) || `HTTP ${res.status}`);
    } else {
      data = buildDemoContextDetail(id);
    }
    renderContextLineageModal(data);
  } catch (err) {
    bodyEl.innerHTML = `<div style="font-family:var(--font-mono); font-size:12px; color:#fda4af; padding:12px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.35); border-radius:7px;">⚠️ ${escapeHtml(td('ctx.loadFailed'))} ${escapeHtml(err.message || '')}</div>`;
  }
}

function renderContextLineageModal(data) {
  const body = document.getElementById('contextLineageModalBody');
  if (body && data && data.item) body.innerHTML = InspectorView.renderContextLineageHtml(getInspectorViewDeps(), data);
}

