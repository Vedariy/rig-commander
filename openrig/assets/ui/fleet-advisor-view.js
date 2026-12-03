/**
 * Pure zero-DOM Fleet Health & Advisor Modal UI view builders.
 * Directly importable in `node --test` and browser ES modules.
 */
import { escapeHtml, shortSeat, toMs } from '../domain/format.js';
import { getContextThermal, formatTokensShort } from '../domain/thermal.js';
import { tDeck } from '../domain/i18n.js';
import { computeEpicSliceFinOps as defaultComputeEpicSliceFinOps } from '../domain/finops.js';
import { localizeFindingForLang } from '../domain/epics.js';
import { buildDemoVaultSummary } from '../domain/resilience-model.js';
import { renderVaultInventoryCardHtml, renderPluginSlotsHtml } from './resilience-view.js';

export function renderFleetWorktreesTabHtml(radar, ctx = {}) {
  const {
    lang = 'ru',
    td = (key, vars) => tDeck(lang, key, vars),
    currentRigFilter = 'all',
    inCurrentRig = () => true
  } = ctx;

  const en = lang === 'en';
  const allWorkspaces = (radar && Array.isArray(radar.workspaces)) ? radar.workspaces : [];
  const inRig = (seatIds = []) => currentRigFilter === 'all' || seatIds.some(inCurrentRig);
  const workspaces = allWorkspaces.filter(w => inRig(w.seatIds));
  const conflicts = ((radar && Array.isArray(radar.conflicts)) ? radar.conflicts : [])
    .filter(c => currentRigFilter === 'all' || (c.workspaces || []).some(w => inRig(w.seatIds)));
  const sharedHazards = ((radar && Array.isArray(radar.sharedWriteHazards)) ? radar.sharedWriteHazards : [])
    .filter(w => inRig(w.allSeatIds || w.activeSeatIds || []));

  const kpis = {
    workspaces: workspaces.length,
    worktrees: workspaces.filter(w => w.isWorktree).length,
    dirty: workspaces.filter(w => w.dirtyCount > 0).length,
    conflicts: conflicts.length,
    unmerged: workspaces.filter(w => w.unmergedCount > 0).length,
    ins: workspaces.reduce((s, w) => s + (w.insertions || 0), 0),
    del: workspaces.reduce((s, w) => s + (w.deletions || 0), 0)
  };

  const kpiHtml = `
    <div class="git-radar-kpi-grid">
      <div class="git-radar-kpi">
        <div style="font-size:10px; color:#94a3b8;">${en ? 'WORKSPACES / WT' : 'КОПИИ / WORKTREE'}</div>
        <div style="font-size:17px; font-weight:800; color:#e2e8f0; margin-top:2px;">${kpis.workspaces} <span style="font-size:11px; color:#6ee7b7;">(${kpis.worktrees} wt)</span></div>
      </div>
      <div class="git-radar-kpi">
        <div style="font-size:10px; color:#94a3b8;">${en ? 'DIRTY REPOS' : 'ИЗМЕНЁННЫЕ'}</div>
        <div style="font-size:17px; font-weight:800; color:#7dd3fc; margin-top:2px;">${kpis.dirty} / ${kpis.workspaces}</div>
      </div>
      <div class="git-radar-kpi ${kpis.conflicts > 0 ? 'is-danger' : ''}">
        <div style="font-size:10px; color:#94a3b8;">${en ? 'FILE OVERLAPS' : 'ПЕРЕСЕЧЕНИЯ'}</div>
        <div style="font-size:17px; font-weight:800; color:${kpis.conflicts > 0 ? '#fda4af' : '#6ee7b7'}; margin-top:2px;">${kpis.conflicts}</div>
      </div>
      <div class="git-radar-kpi ${kpis.unmerged > 0 ? 'is-danger' : ''}">
        <div style="font-size:10px; color:#94a3b8;">UNMERGED</div>
        <div style="font-size:17px; font-weight:800; color:${kpis.unmerged > 0 ? '#fda4af' : '#6ee7b7'}; margin-top:2px;">${kpis.unmerged}</div>
      </div>
      <div class="git-radar-kpi">
        <div style="font-size:10px; color:#94a3b8;">${en ? 'TOTAL DIFF' : 'СУММА DIFF'}</div>
        <div style="font-size:15px; font-weight:800; margin-top:4px;"><span style="color:#86efac;">+${kpis.ins}</span> <span style="color:#fda4af;">-${kpis.del}</span></div>
      </div>
    </div>
  `;

  const conflictsSection = `
    <div style="font-family:var(--font-mono); font-size:11px; font-weight:800; color:${conflicts.length > 0 ? '#fda4af' : '#6ee7b7'}; margin-bottom:6px;">
      ${escapeHtml(td('git.conflictsTitle'))}
    </div>
    ${conflicts.length === 0
      ? `<div style="padding:10px 12px; font-family:var(--font-mono); font-size:11.5px; color:#86efac; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28); border-radius:7px; margin-bottom:14px;">${escapeHtml(td('git.noConflicts'))}</div>`
      : `<div style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
          ${conflicts.map(c => {
            const cFile = c.filePath || c.file || '';
            const isHigh = c.severity === 'high' || c.severity === 'p1_high';
            return `
            <div class="git-radar-conflict-card">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                <span style="font-size:12px; font-weight:800; color:#fecdd3;">⚔️ ${escapeHtml(cFile)}</span>
                <span class="git-badge" style="border-color:${isHigh ? 'rgba(244,63,94,0.6)' : 'rgba(245,158,11,0.5)'}; color:${isHigh ? '#fda4af' : '#fde68a'};">${isHigh ? 'P1 LIVE OVERLAP' : 'P2 OVERLAP'}</span>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                ${(c.workspaces || []).map(w => {
                  const seatTarget = (w.seatIds && w.seatIds[0]) || '';
                  const seatLabels = (w.seatIds || []).map(shortSeat).join(', ');
                  return `
                    <span style="display:inline-flex; align-items:center; gap:5px; padding:3px 7px; border-radius:5px; background:rgba(2,6,23,0.75); border:1px solid rgba(251,113,133,0.35); font-size:10.5px; color:#e2e8f0;">
                      <span style="color:#7dd3fc;">${escapeHtml(w.dirName)}</span>
                      <span style="color:#94a3b8;">(${escapeHtml(w.branch || 'detached')})</span>
                      <span style="color:#fde68a;">${escapeHtml(seatLabels)}</span>
                      ${seatTarget ? `<button type="button" class="action-pill" style="padding:1px 6px; font-size:9.5px; white-space:nowrap;" data-seat="${escapeHtml(seatTarget)}" data-file="${escapeHtml(cFile)}" onclick="openGitDiffModal(this.getAttribute('data-seat'), this.getAttribute('data-file'))">${escapeHtml(td('git.diffBtn'))}</button>` : ''}
                    </span>
                  `;
                }).join('')}
              </div>
            </div>
          `;
          }).join('')}
        </div>`
    }
  `;

  const hazardsSection = sharedHazards.length > 0
    ? `<div style="display:flex; flex-direction:column; gap:6px; margin-bottom:14px;">
        ${sharedHazards.map(w => `
          <div class="git-conflict-banner is-warn" style="font-family:var(--font-mono); font-size:11px;">
            ${escapeHtml(td('git.sharedHazard'))}: <b>${escapeHtml(w.dirName)}</b> (${escapeHtml((w.activeSeatIds || []).map(shortSeat).join(', '))})
          </div>
        `).join('')}
      </div>`
    : '';

  const tableSection = workspaces.length === 0
    ? `<div style="padding:20px; text-align:center; font-family:var(--font-mono); font-size:12px; color:#94a3b8; background:rgba(15,23,42,0.5); border-radius:8px;">${escapeHtml(td('git.noWorkspaces'))}</div>`
    : `
      <div style="font-family:var(--font-mono); font-size:11px; font-weight:800; color:#7dd3fc; margin-bottom:6px;">
        ${escapeHtml(td('git.workspacesTitle'))}
      </div>
      <table class="fleet-table">
        <thead>
          <tr>
            <th>${en ? 'WORKSPACE' : 'КОПИЯ'}</th>
            <th>${en ? 'BRANCH / DRIFT' : 'ВЕТКА / ДРЕЙФ'}</th>
            <th>${en ? 'TYPE' : 'ТИП'}</th>
            <th>${en ? 'SEATS' : 'СИДЕНЬЯ'}</th>
            <th>${en ? 'DIRTY / DIFF' : 'ИЗМЕНЕНИЯ'}</th>
            <th>${en ? 'ACTIONS' : 'ДЕЙСТВИЯ'}</th>
          </tr>
        </thead>
        <tbody>
          ${workspaces.map(w => {
            const primarySeat = (w.seatIds && w.seatIds[0]) || '';
            const branchText = w.detached ? `detached @${String(w.oid || '').slice(0, 7)}` : (w.branch || 'detached');
            const driftText = [w.ahead > 0 ? `↑${w.ahead}` : '', w.behind > 0 ? `↓${w.behind}` : ''].filter(Boolean).join(' ') || '—';
            const typeCell = w.isSharedCheckout
              ? `<span class="git-badge is-shared">👥 ${escapeHtml(td('git.sharedBadge', { n: w.seatIds.length }))}</span>`
              : w.isWorktree
                ? `<span class="git-badge is-worktree">🌿 ${escapeHtml(td('git.worktreeBadge'))}</span>`
                : `<span class="git-badge">${escapeHtml(td('git.cloneBadge'))}</span>`;
            const seatsHtml = (w.seatIds || []).map(sid => `
              <button type="button" class="git-file-pill" data-seat="${escapeHtml(sid)}" onclick="selectAgent(this.getAttribute('data-seat')); closeFleetAdvisorModal();">${escapeHtml(shortSeat(sid))}</button>
            `).join(' ');
            const dirtyCell = w.dirtyCount === 0
              ? `<span style="color:#6ee7b7;">✓ ${escapeHtml(td('git.clean'))}</span>`
              : `<span>${escapeHtml(td('git.dirtyFiles', { n: w.dirtyCount }))}</span>${w.insertions || w.deletions ? ` <span style="color:#86efac;">+${w.insertions}</span>/<span style="color:#fda4af;">-${w.deletions}</span>` : ''}${w.unmergedCount > 0 ? ` <span style="color:#fda4af; font-weight:800;">🚨${w.unmergedCount}</span>` : ''}`;
            return `
              <tr>
                <td style="font-weight:700; color:#e2e8f0;">
                  <div>${escapeHtml(w.dirName)}</div>
                  <div style="font-size:9.5px; color:#64748b;">${escapeHtml(w.repoKey || '')}</div>
                </td>
                <td>
                  <div style="color:#7dd3fc; font-weight:700;">⎇ ${escapeHtml(branchText)}</div>
                  <div style="font-size:10px; color:${w.behind >= 15 ? '#fdba74' : '#94a3b8'};">${escapeHtml(driftText)}</div>
                </td>
                <td>${typeCell}</td>
                <td><div style="display:flex; flex-wrap:wrap; gap:4px;">${seatsHtml}</div></td>
                <td>${dirtyCell}</td>
                <td>
                  ${primarySeat ? `<button type="button" class="action-pill" style="font-size:10px; white-space:nowrap;" data-seat="${escapeHtml(primarySeat)}" onclick="openGitDiffModal(this.getAttribute('data-seat'), '')">${escapeHtml(td('git.diffBtn'))}</button>` : '—'}
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;

  return `${kpiHtml}${conflictsSection}${hazardsSection}${tableSection}`;
}

export function renderFleetAdvisorModalView(ctx = {}) {
  const {
    lang = 'ru',
    td = (key, vars) => tDeck(lang, key, vars),
    intel = { healthScore: 85, counts: { total: 0, p0: 0, p1: 0, p2: 0, p3: 0 }, allFindings: [], topRecommendations: [] },
    agents = [],
    currentRigFilter = 'all',
    inCurrentRig = () => true,
    findingInCurrentRig = () => true,
    activeFleetView = 'health',
    activeFleetTab = 'findings',
    fleetCategoryFilter = 'all',
    budgetWindow = 'h24',
    finopsOnlyQaTax = false,
    contextCritPct = 85,
    isOfflineDemo = false,
    liveProviderDrift = null,
    liveResilienceStatus = null,
    livePluginsStatus = null,
    liveGitRadar = null,
    ganttSpans = [],
    openQueueItems = [],
    billingPlans = {},
    resolveActionFromFinding = () => null,
    renderOntologyActionBtn = () => '',
    isPiHarness = () => false,
    buildSeatRelaunchCommand = () => '',
    computeFleetFinOpsReport = null,
    computeEpicSliceFinOps = defaultComputeEpicSliceFinOps,
    getUsageForWindow = null,
    classifyModelPool = null,
    computeModelPools = null,
    nowMs = Date.now()
  } = ctx;

  const findings = (intel.allFindings || []).filter(findingInCurrentRig).map(f => localizeFindingForLang(f, lang));
  const scopedAgents = agents.filter(a => inCurrentRig(a.id));
  const counts = currentRigFilter === 'all' ? intel.counts : findings.reduce((out, finding) => {
    const level = String(finding.severity).split('_')[0];
    out[level] = (out[level] || 0) + 1;
    return out;
  }, {});
  const score = currentRigFilter === 'all' ? intel.healthScore : null;
  const scoreText = typeof score === 'number' ? score + '%' : '—';
  const scoreColor = score == null ? '#94a3b8' : score >= 80 ? '#00ff9d' : score >= 60 ? '#f59e0b' : '#ff0055';
  const scoreLabel = score == null ? '' : score >= 80 ? td('advisor.stable') : score >= 60 ? td('advisor.warn') : td('advisor.crit');
  const isHealthView = activeFleetView === 'health';

  const p0Count = counts?.p0 || 0;
  const p1Count = counts?.p1 || 0;
  const p2Count = counts?.p2 || 0;
  const p3Count = counts?.p3 || 0;
  const bd = intel.scoreBreakdown || {
    base: 100,
    p0Penalty: Math.min(55, p0Count * 22),
    p1Penalty: Math.min(30, p1Count * 10),
    p2Penalty: Math.min(15, p2Count * 3),
    p3Penalty: Math.min(5, p3Count * 1)
  };

  let summaryHtml = `
    <div class="fleet-summary-bar">
      <div class="fleet-gauge-box">
        <div style="font-size:11px; font-family:var(--font-mono); color:#94a3b8; font-weight:700; margin-bottom:4px;">
          ${escapeHtml(td('advisor.healthIndex'))}
        </div>
        <div class="fleet-gauge-val" style="color:${scoreColor}; text-shadow:0 0 18px ${scoreColor};">
          ${escapeHtml(scoreText)}
        </div>
        <div style="font-size:11px; font-family:var(--font-mono); color:${scoreColor}; font-weight:700; margin-top:4px;">
          ${escapeHtml(scoreLabel)}
        </div>
      </div>
      <div class="fleet-kpis-grid">
        <div class="fleet-kpi-item">
          <span class="fleet-kpi-label">${escapeHtml(td('advisor.totalAnomalies'))}</span>
          <span class="fleet-kpi-val" style="color:${findings.length > 0 ? 'var(--cyan)' : '#00ff9d'}">${findings.length}</span>
        </div>
        <div class="fleet-kpi-item">
          <span class="fleet-kpi-label">P0 CRITICAL</span>
          <span class="fleet-kpi-val" style="color:${p0Count > 0 ? '#ff0055' : '#64748b'}">${p0Count}</span>
        </div>
        <div class="fleet-kpi-item">
          <span class="fleet-kpi-label">P1 HIGH</span>
          <span class="fleet-kpi-val" style="color:${p1Count > 0 ? '#f59e0b' : '#64748b'}">${p1Count}</span>
        </div>
        <div class="fleet-kpi-item">
          <span class="fleet-kpi-label">P2 MEDIUM</span>
          <span class="fleet-kpi-val" style="color:${p2Count > 0 ? '#00f0ff' : '#64748b'}">${p2Count}</span>
        </div>
        <div class="fleet-kpi-item">
          <span class="fleet-kpi-label">P3 INFO</span>
          <span class="fleet-kpi-val" style="color:#94a3b8">${p3Count}</span>
        </div>
        <div class="fleet-kpi-item">
          <span class="fleet-kpi-label">${escapeHtml(td('advisor.activeSeats'))}</span>
          <span class="fleet-kpi-val">${scopedAgents.length} ${escapeHtml(td('advisor.seatsUnit'))}</span>
        </div>
      </div>
      <div class="fleet-score-breakdown" ${currentRigFilter === 'all' ? '' : 'style="display:none"'}>
        <span style="font-weight:700; color:#e2e8f0;">${escapeHtml(td('advisor.breakdownLabel'))}</span>
        <span class="fleet-score-chip">100%</span>
        <span class="fleet-score-chip ${bd.p0Penalty > 0 ? 'has-penalty-p0' : ''}">−${bd.p0Penalty} (P0)</span>
        <span class="fleet-score-chip ${bd.p1Penalty > 0 ? 'has-penalty-p1' : ''}">−${bd.p1Penalty} (P1)</span>
        <span class="fleet-score-chip ${bd.p2Penalty > 0 ? 'has-penalty-p2' : ''}">−${bd.p2Penalty} (P2, ${escapeHtml(td('advisor.breakdownCap'))} −15)</span>
        <span class="fleet-score-chip ${bd.p3Penalty > 0 ? 'has-penalty-p3' : ''}">−${bd.p3Penalty} (P3, ${escapeHtml(td('advisor.breakdownCap'))} −5)</span>
        <span style="font-weight:800; color:${scoreColor};">= ${escapeHtml(scoreText)}</span>
      </div>
    </div>
  `;

  const urgentFindings = findings.filter(f => f.severity === 'p0_urgent' || f.severity === 'p1_high');
  const playbookSteps = [];
  const seenStepKeys = new Set();

  for (const f of urgentFindings) {
    const seatId = f.actionPlan?.seatTarget || f.metrics?.affectedSeats?.[0] || '';
    const seatObj = seatId ? (agents.find(x => x.id === seatId) || null) : null;
    const resolvedDesc = f.actionPlan ? resolveActionFromFinding(f.actionPlan, seatObj, lang) : null;
    const stepTarget = seatId
      || (f.detectorId === 'epics.stalled_shift' ? f.metrics?.epic : '')
      || f.metrics?.affectedSlices?.[0]
      || f.metrics?.epic
      || f.id
      || 'fleet';
    const stepKey = `${f.detectorId || f.id}:${stepTarget}`;
    if (seenStepKeys.has(stepKey)) continue;
    seenStepKeys.add(stepKey);
    playbookSteps.push({
      severity: f.severity,
      impactPts: f.severity === 'p0_urgent' ? 22 : 10,
      title: f.title,
      desc: f.summary,
      actionDesc: resolvedDesc
    });
  }

  for (const a of scopedAgents) {
    if (a.state === 'urgent' && !playbookSteps.some(s => s.actionDesc?.seatId === a.id && s.severity === 'p0_urgent')) {
      playbookSteps.unshift({
        severity: 'p0_urgent',
        impactPts: 22,
        title: `🚨 ${a.shortName}: ${td('triage.waitingHuman')}`,
        desc: a.needsInputReason || td('triage.waitingDefault'),
        actionDesc: { id: 'open_live_terminal', transport: 'modal_terminal', seatId: a.id, payload: '', label: td('radar.waitingHumanBtn'), tone: 'proceed' }
      });
    } else if (a.hasLivePane !== false && !/\(JSONL\)$/i.test(String(a.role || '')) && typeof a.ctxPct === 'number' && a.ctxPct >= contextCritPct && !playbookSteps.some(s => s.actionDesc?.seatId === a.id && s.actionDesc?.id === 'compact_context')) {
      const isPi = isPiHarness(a);
      playbookSteps.push({
        severity: 'p1_high',
        impactPts: 10,
        title: `🔥 ${a.shortName}: CTX ${a.ctxPct}%`,
        desc: td('triage.ctxOver'),
        actionDesc: isPi
          ? { id: 'copy_restart_seat', transport: 'clipboard', seatId: a.id, payload: buildSeatRelaunchCommand(a.id, 'context rotation'), label: td('radar.rotateBtn'), tone: 'warn' }
          : { id: 'compact_context', transport: 'tmux_raw', seatId: a.id, payload: '/compact', label: td('radar.compactBtn'), tone: 'critical' }
      });
    }
  }

  const topSliceFinding = findings.find(f => f.actionPlan?.kind === 'open_gantt_slice' && f.actionPlan?.params?.slice);
  const topSliceName = topSliceFinding?.actionPlan?.params?.slice || '';

  let actionPlanHtml = '';
  if (playbookSteps.length > 0) {
    const stepRowsHtml = playbookSteps.slice(0, 4).map((step, i) => {
      const isP0 = step.severity === 'p0_urgent';
      const pillColor = isP0 ? '#ff0055' : '#f59e0b';
      const pillText = isP0 ? 'P0' : 'P1';
      const btnHtml = step.actionDesc
        ? renderOntologyActionBtn(step.actionDesc, { className: 'action-pill key-proceed', style: 'font-weight:700; white-space:nowrap;', closeModal: 'fleet' })
        : '';
      return `
        <div class="fleet-action-step">
          <div class="fleet-action-step-meta">
            <div class="fleet-action-step-top">
              <span style="color:${pillColor}; border:1px solid ${pillColor}; border-radius:4px; padding:1px 6px; font-size:10px;">#${i + 1} ${pillText}</span>
              <span>${escapeHtml(step.title)}</span>
              <span style="color:#00ff9d; font-size:10.5px; font-weight:700;">${escapeHtml(td('advisor.stepImpact', { pts: step.impactPts }))}</span>
            </div>
            <div class="fleet-action-step-sub">${escapeHtml(step.desc)}</div>
          </div>
          ${btnHtml}
        </div>
      `;
    }).join('');

    actionPlanHtml = `
      <div class="fleet-action-plan is-alert" id="fleetActionPlanBanner">
        <div class="fleet-action-plan-head">
          <div class="fleet-action-plan-title" style="color:${p0Count > 0 ? '#fda4af' : '#fde68a'};">${escapeHtml(td('advisor.actionPlanTitle'))}</div>
          <div class="fleet-action-plan-desc">${escapeHtml(td('advisor.actionPlanDesc'))}</div>
        </div>
        <div class="fleet-action-steps">${stepRowsHtml}</div>
      </div>
    `;
  } else {
    actionPlanHtml = `
      <div class="fleet-action-plan is-clear" id="fleetActionPlanBanner">
        <div class="fleet-action-plan-head">
          <div class="fleet-action-plan-title" style="color:#6ee7b7;">${escapeHtml(td('advisor.allClearTitle'))}</div>
          <div class="fleet-action-plan-desc">${escapeHtml(td('advisor.allClearDesc'))}</div>
        </div>
        <div class="fleet-action-quick-row">
          <button type="button" class="action-pill key-proceed" style="font-weight:700;" data-slice="${escapeHtml(topSliceName)}" onclick="openSliceOnGantt(this.getAttribute('data-slice')); closeFleetAdvisorModal();">${escapeHtml(td('advisor.ctaOpenGantt'))}</button>
          <button type="button" class="action-pill" onclick="setFleetAdvisorTab('budget')">${escapeHtml(td('advisor.ctaOpenBudget'))}</button>
          <button type="button" class="action-pill" onclick="closeFleetAdvisorModal(); openGuardrailsModal();">${escapeHtml(td('advisor.ctaOpenGuardrails'))}</button>
        </div>
      </div>
    `;
  }

  summaryHtml += actionPlanHtml;

  const driftObj = liveProviderDrift || (isOfflineDemo ? {
    providers: {
      openrig: { providerId: 'openrig', version: '0.7.24', testedVersionRange: '>=0.7.0 <0.9.0', status: 'verified' },
      codex: { providerId: 'codex', version: '0.172.0', testedVersionRange: '>=0.150.0 <0.200.0', status: 'verified' },
      'claude-code': { providerId: 'claude-code', version: '2.1.0', testedVersionRange: '>=1.0.0 <3.0.0', status: 'verified' },
      agy: { providerId: 'agy', version: '1.5.22', testedVersionRange: '>=1.4.0 <2.0.0', status: 'verified' }
    },
    findings: []
  } : null);
  if (isHealthView && driftObj && driftObj.providers && Object.keys(driftObj.providers).length > 0) {
    const provList = Object.values(driftObj.providers);
    const driftByProvider = new Set((driftObj.findings || []).map(f => f?.metrics?.providerId).filter(Boolean));
    const installedCount = provList.filter(p => p && p.status !== 'not_installed').length;
    const verifiedCount = provList.filter(p => p && p.status === 'verified' && !driftByProvider.has(p.providerId)).length;
    const hasAnyIssue = driftByProvider.size > 0 || provList.some(p => p && p.status === 'unverified_version');
    const rowsHtml = provList.map(p => {
      const hasDrift = driftByProvider.has(p.providerId);
      const tone = hasDrift ? 'is-drift' : (p.status === 'verified' ? 'is-ok' : (p.status === 'unverified_version' ? 'is-warn' : 'is-absent'));
      const stLabel = hasDrift
        ? td('advisor.providerDrift')
        : (p.status === 'verified' ? td('advisor.providerVerified') : (p.status === 'unverified_version' ? td('advisor.providerUnverified') : td('advisor.providerAbsent')));
      const verTxt = p.version ? `v${p.version}` : '—';
      return `
        <div class="provider-contract-row ${tone}">
          <span class="provider-contract-id">${escapeHtml(p.providerId)}</span>
          <span class="provider-contract-ver">${escapeHtml(verTxt)}</span>
          <span class="provider-contract-range">${escapeHtml(p.testedVersionRange || '*')}</span>
          <span class="provider-contract-badge ${tone}">${escapeHtml(stLabel)}</span>
        </div>`;
    }).join('');
    summaryHtml += `
      <details class="provider-contracts-card"${hasAnyIssue ? ' open' : ''}>
        <summary class="provider-contracts-summary">
          <span>${escapeHtml(td('advisor.providersTitle'))}</span>
          <span class="provider-contracts-meta">${escapeHtml(td('advisor.providersMeta', { installed: installedCount, verified: verifiedCount }))}</span>
        </summary>
        <div class="provider-contracts-list">${rowsHtml}</div>
      </details>`;
  }

  const vaultObj = isOfflineDemo
    ? ((liveResilienceStatus && liveResilienceStatus.vault && liveResilienceStatus.vault.encrypted) ? liveResilienceStatus.vault : buildDemoVaultSummary(nowMs))
    : ((liveResilienceStatus && liveResilienceStatus.vault) || null);
  if (isHealthView && vaultObj) {
    summaryHtml += renderVaultInventoryCardHtml(vaultObj, { td, lang, nowMs });
  }
  if (isHealthView && livePluginsStatus && Array.isArray(livePluginsStatus.uiSlots) && livePluginsStatus.uiSlots.length > 0) {
    summaryHtml += renderPluginSlotsHtml(livePluginsStatus.uiSlots, livePluginsStatus.slotData, { slotName: 'fleet-health-card', lang });
  }

  const gitConflictBadge = ((liveGitRadar && liveGitRadar.conflicts && liveGitRadar.conflicts.length) || 0)
    + ((liveGitRadar && liveGitRadar.unmergedWorkspaces && liveGitRadar.unmergedWorkspaces.length) || 0);
  const tabsHtml = `
    <div class="fleet-tabs">
      <button type="button" class="fleet-tab-btn ${activeFleetTab === 'findings' ? 'active' : ''}" onclick="setFleetAdvisorTab('findings')">
        ${escapeHtml(td('advisor.tabFindings'))} (${findings.length})
      </button>
      <button type="button" class="fleet-tab-btn ${activeFleetTab === 'quality' ? 'active' : ''}" onclick="setFleetAdvisorTab('quality')">
        ${escapeHtml(td('advisor.tabQuality'))}
      </button>
      <button type="button" class="fleet-tab-btn ${activeFleetTab === 'budget' ? 'active' : ''}" onclick="setFleetAdvisorTab('budget')">
        ${escapeHtml(td('advisor.tabBudget'))}
      </button>
      <button type="button" class="fleet-tab-btn ${activeFleetTab === 'topology' ? 'active' : ''}" onclick="setFleetAdvisorTab('topology')">
        ${escapeHtml(td('advisor.tabTopology'))}
      </button>
      <button type="button" class="fleet-tab-btn ${activeFleetTab === 'worktrees' ? 'active' : ''}" onclick="setFleetAdvisorTab('worktrees')">
        ${escapeHtml(td('git.tabWorktrees'))}${gitConflictBadge > 0 ? ` <span style="color:#fda4af; font-weight:800;">(${gitConflictBadge})</span>` : ''}
      </button>
    </div>
  `;

  let tabContentHtml = '';

  if (activeFleetTab === 'findings') {
    const categories = [
      { id: 'all', label: `${td('advisor.catAll')} (${findings.length})` },
      { id: 'quality', label: `${td('advisor.catQuality')} (${findings.filter(f => f.category === 'quality').length})` },
      { id: 'budget', label: `${td('advisor.catBudget')} (${findings.filter(f => f.category === 'budget').length})` },
      { id: 'topology', label: `${td('advisor.catTopology')} (${findings.filter(f => f.category === 'topology').length})` },
      { id: 'ceremony', label: `${td('advisor.catCeremony')} (${findings.filter(f => f.category === 'ceremony').length})` }
    ];

    const filterPills = `
      <div style="display:flex; gap:6px; margin-bottom:10px; flex-wrap:wrap;">
        ${categories.map(c => `
          <button type="button" class="action-pill ${fleetCategoryFilter === c.id ? 'active' : ''}" data-cat="${escapeHtml(c.id)}" onclick="setFleetCategoryFilter(this.getAttribute('data-cat'))" style="${fleetCategoryFilter === c.id ? 'border-color:var(--cyan); color:var(--cyan); background:rgba(0,240,255,0.15);' : ''}">
            ${escapeHtml(c.label)}
          </button>
        `).join('')}
      </div>
    `;

    const visibleFindings = fleetCategoryFilter === 'all'
      ? findings
      : findings.filter(f => f.category === fleetCategoryFilter);

    if (visibleFindings.length === 0) {
      tabContentHtml = filterPills + `
        <div style="padding:28px; text-align:center; color:#94a3b8; font-family:var(--font-mono); background:rgba(15,23,42,0.5); border-radius:8px;">
          ${escapeHtml(td('advisor.noFindings'))}
        </div>
      `;
    } else {
      const cardsHtml = visibleFindings.map(f => {
        const sevClass = f.severity;
        const sevLabel = f.severity === 'p0_urgent'
          ? td('advisor.sevP0')
          : f.severity === 'p1_high'
            ? td('advisor.sevP1')
            : f.severity === 'p2_medium'
              ? td('advisor.sevP2')
              : td('advisor.sevP3');
        const action = f.actionPlan;
        let actionBtn = '';
        if (action) {
          const targetSeatObj = agents.find(x => x.id === (action.seatTarget || f.metrics?.affectedSeats?.[0])) || null;
          const resolvedDesc = resolveActionFromFinding(action, targetSeatObj, lang);
          const cmdHtml = action.commandPreview
            ? `<span style="font-family:var(--font-mono); font-size:11px; color:#64748b;">
                ${escapeHtml(td('advisor.cmdLabel'))} <code style="color:#7dd3fc; background:rgba(0,0,0,0.4); padding:2px 6px; border-radius:4px;">${escapeHtml(action.commandPreview)}</code>
              </span>`
            : '';
          actionBtn = `
            <div style="display:flex; align-items:center; gap:8px; margin-top:6px; flex-wrap:wrap;">
              ${renderOntologyActionBtn(resolvedDesc, { className: 'action-pill key-proceed', style: 'font-weight:700;', closeModal: 'fleet' })}
              ${cmdHtml}
            </div>
          `;
        }

        return `
          <div class="finding-card ${escapeHtml(sevClass)}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span style="font-family:var(--font-mono); font-size:11px; font-weight:700; color:${sevClass === 'p0_urgent' ? '#ff0055' : sevClass === 'p1_high' ? '#f59e0b' : sevClass === 'p2_medium' ? '#00f0ff' : '#94a3b8'};">
                ${escapeHtml(sevLabel)} • ${escapeHtml(String(f.category || '').toUpperCase())}
              </span>
              ${f.metrics?.roiEstimate ? `<span style="font-family:var(--font-mono); font-size:11px; color:#00ff9d; font-weight:600;">🎯 ROI: ${escapeHtml(f.metrics.roiEstimate)}</span>` : ''}
            </div>
            <div style="font-family:var(--font-mono); font-size:13px; font-weight:700; color:#fff;">
              ${escapeHtml(f.title)}
            </div>
            <div style="font-size:12px; color:#cbd5e1; line-height:1.45;">
              ${escapeHtml(f.summary)}
            </div>
            ${actionBtn}
          </div>
        `;
      }).join('');

      tabContentHtml = filterPills + `<div style="display:flex; flex-direction:column; gap:10px;">${cardsHtml}</div>`;
    }
  } else if (activeFleetTab === 'quality') {
    const coders = scopedAgents.filter(a => a.reworkHistory || a.id.includes('coder'));
    tabContentHtml = `
      <div style="font-size:12px; color:#94a3b8; margin-bottom:8px; font-family:var(--font-mono);">
        ${escapeHtml(td('advisor.qualityDesc'))}
      </div>
      <table class="fleet-table">
        <thead>
          <tr>
            <th>${escapeHtml(td('advisor.colSeat'))}</th>
            <th>${escapeHtml(td('advisor.colHarness'))}</th>
            <th>${escapeHtml(td('advisor.colCtx'))}</th>
            <th>${escapeHtml(td('advisor.colAvgQa'))}</th>
            <th>${escapeHtml(td('advisor.colFirstPass'))}</th>
            <th>${escapeHtml(td('advisor.colSlices'))}</th>
            <th>${escapeHtml(td('advisor.colRisk'))}</th>
          </tr>
        </thead>
        <tbody>
          ${coders.map(c => {
            const thermal = getContextThermal(c.ctxPct, c.ctxWindowSize);
            const isRisk = (c.ctxPct || 0) >= 65 || (c.reworkAvg && c.reworkAvg > 2.0);
            const qaAvgText = c.reworkAvg ? `${Number(c.reworkAvg).toFixed(1)} ${td('advisor.unitRounds')}` : `1.0 ${td('advisor.unitRounds')}`;
            return `
              <tr>
                <td style="font-weight:700; color:var(--cyan); cursor:pointer;" data-seat="${escapeHtml(c.id)}" onclick="selectAgent(this.getAttribute('data-seat')); closeFleetAdvisorModal();">
                  ${escapeHtml(c.shortName || shortSeat(c.id))}
                </td>
                <td>${escapeHtml(c.harness || 'codex')} • <span style="color:#94a3b8;">${escapeHtml(c.model || 'default')}</span></td>
                <td style="color:${thermal.color}; font-weight:700;">${c.ctxPct ? `${c.ctxPct}%` : '—'}</td>
                <td style="color:${(c.reworkAvg || 1) > 2 ? '#f59e0b' : '#00ff9d'};">${escapeHtml(qaAvgText)}</td>
                <td>${escapeHtml(c.firstPassPct || '100%')}</td>
                <td>${c.reworkHistory ? c.reworkHistory.length : 0} ${escapeHtml(td('advisor.unitItems'))}</td>
                <td>
                  <span class="action-pill" style="font-size:10.5px; border-color:${isRisk ? '#f59e0b' : '#00ff9d'}; color:${isRisk ? '#f59e0b' : '#00ff9d'};">
                    ${escapeHtml(isRisk ? td('advisor.riskWarn') : td('advisor.riskOk'))}
                  </span>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  } else if (activeFleetTab === 'budget') {
    const finops = typeof computeFleetFinOpsReport === 'function'
      ? computeFleetFinOpsReport({
          agents,
          rigFilter: currentRigFilter,
          billingPlans,
          windowKey: budgetWindow,
          classifyPoolFn: classifyModelPool,
          computePoolsFn: computeModelPools
        })
      : null;

    const totals = finops ? finops.totals : { apiEqUsd: 0, subShareUsd: 0, paygCashUsd: 0, actualUsd: 0, savingsVsApiUsd: 0, savingsPct: 0, totalTokens: 0, totalOutput: 0, cachedPct: 0, monthlySubCommitUsd: 0, projectedMonthlyApiUsd: 0 };
    const winLabel = budgetWindow === 'h24' ? td('finops.win24h') : (budgetWindow === 'd7' ? td('finops.win7d') : td('finops.winSession'));
    const savingsPositive = totals.savingsVsApiUsd >= 0;

    const winBtnsHtml = `
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-bottom:10px;">
        <div style="font-size:12px; color:#94a3b8; font-family:var(--font-mono);">${escapeHtml(td('advisor.budgetDesc'))}</div>
        <div style="display:inline-flex; align-items:center; gap:5px; font-family:var(--font-mono); font-size:11px;">
          <span style="color:#94a3b8;">${escapeHtml(td('finops.windowLabel'))}</span>
          ${[['h24', td('finops.win24h')], ['d7', td('finops.win7d')], ['session', td('finops.winSession')]].map(([wk, lbl]) => `
            <button type="button" class="hud-segment-btn ${budgetWindow === wk ? 'active' : ''}" data-budget-window="${wk}" onclick="setBudgetWindow('${wk}')">${escapeHtml(lbl)}</button>
          `).join('')}
          <button type="button" class="action-pill" style="margin-left:6px; border-color:rgba(168,85,247,0.55); color:#e9d5ff;" onclick="closeFleetAdvisorModal(); openShareCardModal()">📸 ${escapeHtml(td('share.btn'))}</button>
        </div>
      </div>
    `;

    const kpiCardsHtml = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(175px, 1fr)); gap:8px; margin-bottom:12px; font-family:var(--font-mono);">
        <div style="background:rgba(15,23,42,0.78); border:1px solid rgba(56,189,248,0.28); border-radius:8px; padding:9px 11px;">
          <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('finops.kpiActual'))} (${escapeHtml(winLabel)})</div>
          <div style="font-size:17px; font-weight:800; color:#e2e8f0; margin:2px 0;">$${totals.actualUsd.toFixed(2)}</div>
          <div style="font-size:10px; color:#64748b;">SUB $${totals.subShareUsd.toFixed(2)} + PAYG $${totals.paygCashUsd.toFixed(2)}</div>
        </div>
        <div style="background:rgba(15,23,42,0.78); border:1px solid rgba(251,191,36,0.3); border-radius:8px; padding:9px 11px;">
          <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('finops.kpiApiEq'))} (${escapeHtml(winLabel)})</div>
          <div style="font-size:17px; font-weight:800; color:#fde68a; margin:2px 0;">~$${totals.apiEqUsd.toFixed(2)}</div>
          <div style="font-size:10px; color:#7dd3fc;">${escapeHtml(td('finops.projMonth', { mo: totals.projectedMonthlyApiUsd.toFixed(0) }))} • ${formatTokensShort(totals.totalTokens)} (${totals.cachedPct}% ${escapeHtml(td('advisor.cache').replace(':', ''))})</div>
        </div>
        <div style="background:rgba(15,23,42,0.78); border:1px solid ${savingsPositive ? 'rgba(0,255,157,0.35)' : 'rgba(249,115,22,0.4)'}; border-radius:8px; padding:9px 11px;">
          <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('finops.kpiSavings'))}</div>
          <div style="font-size:17px; font-weight:800; color:${savingsPositive ? '#6ee7b7' : '#fdba74'}; margin:2px 0;">${savingsPositive ? '+' : '−'}$${Math.abs(totals.savingsVsApiUsd).toFixed(2)}</div>
          <div style="font-size:10px; color:${savingsPositive ? '#6ee7b7' : '#fdba74'};">${escapeHtml(savingsPositive ? td('finops.savedPct', { pct: Math.max(0, totals.savingsPct) }) : td('finops.overpaidPct'))}</div>
        </div>
        <div style="background:rgba(15,23,42,0.78); border:1px solid rgba(168,85,247,0.3); border-radius:8px; padding:9px 11px;">
          <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('finops.kpiPayg'))}</div>
          <div style="font-size:17px; font-weight:800; color:${totals.paygCashUsd > 0 ? '#fda4af' : '#6ee7b7'}; margin:2px 0;">$${totals.paygCashUsd.toFixed(2)}</div>
          <div style="font-size:10px; color:#94a3b8;">${escapeHtml(td('finops.paygSub'))} • SUB $${totals.monthlySubCommitUsd.toFixed(0)}/mo</div>
        </div>
      </div>
    `;

    const formatVerdictHtml = (p) => {
      if (p.verdict === 'sub_wins') {
        return `<span class="action-pill" style="font-size:10.5px; border-color:#00ff9d; color:#6ee7b7;">${escapeHtml(td('finops.subWins', { roi: (p.roiRatio || 0).toFixed(1), saved: Math.max(0, p.savingsVsApiUsd).toFixed(2) }))}</span>`;
      }
      if (p.verdict === 'sub_underused') {
        return `<span class="action-pill" style="font-size:10.5px; border-color:#f59e0b; color:#fde68a;">${escapeHtml(td('finops.subUnderused', { diff: Math.abs(p.savingsVsApiUsd).toFixed(2) }))}</span>`;
      }
      if (p.verdict === 'switch_to_sub') {
        const potential = Math.max(0, p.apiEqUsd - p.subWindowUsd);
        return `<span class="action-pill" style="font-size:10.5px; border-color:#38bdf8; color:#7dd3fc;">${escapeHtml(td('finops.switchToSub', { saved: potential.toFixed(2) }))}</span>`;
      }
      if (p.verdict === 'payg_optimal') {
        return `<span class="action-pill" style="font-size:10.5px; border-color:#6ee7b7; color:#6ee7b7;">${escapeHtml(td('finops.paygOptimal'))}</span>`;
      }
      return `<span style="color:#64748b; font-size:11px;">${escapeHtml(td('finops.noMeter'))}</span>`;
    };

    const poolsTableHtml = finops ? `
      <table class="fleet-table" style="margin-bottom:14px;">
        <thead>
          <tr>
            <th>${escapeHtml(td('advisor.colPool'))}</th>
            <th>${escapeHtml(td('advisor.colPoolSeats'))}</th>
            <th>${escapeHtml(td('finops.colBilling'))}</th>
            <th>${escapeHtml(td('finops.colMonthly'))}</th>
            <th>${escapeHtml(td('finops.colSubShare'))} (${escapeHtml(winLabel)})</th>
            <th>${escapeHtml(td('finops.colApiEq'))} (${escapeHtml(winLabel)})</th>
            <th>${escapeHtml(td('finops.colVerdict'))}</th>
          </tr>
        </thead>
        <tbody>
          ${finops.pools.map(p => `
            <tr data-finops-pool="${escapeHtml(p.poolId)}">
              <td style="font-weight:700; color:${p.color};">${escapeHtml(p.poolName)}</td>
              <td style="color:#cbd5e1; font-size:11px;">${escapeHtml(p.seatNames.join(', '))}</td>
              <td>
                <div style="display:inline-flex; gap:3px; background:rgba(2,6,23,0.75); border:1px solid rgba(56,189,248,0.22); border-radius:5px; padding:2px;">
                  <button type="button" class="hud-segment-btn ${p.plan.mode === 'sub' ? 'active' : ''}" style="padding:2px 6px; font-size:10px;" data-pool="${escapeHtml(p.poolId)}" onclick="setPoolBillingPlan(this.getAttribute('data-pool'), { mode: 'sub' })">SUB</button>
                  <button type="button" class="hud-segment-btn ${p.plan.mode === 'payg' ? 'active' : ''}" style="padding:2px 6px; font-size:10px;" data-pool="${escapeHtml(p.poolId)}" onclick="setPoolBillingPlan(this.getAttribute('data-pool'), { mode: 'payg' })">PAYG</button>
                </div>
              </td>
              <td>
                <input type="number" min="0" max="10000" step="5" value="${p.plan.monthlyUsd}"
                       data-pool="${escapeHtml(p.poolId)}"
                       onchange="setPoolBillingPlan(this.getAttribute('data-pool'), { monthlyUsd: Number(this.value) })"
                       style="width:72px; background:#020617; color:#e2e8f0; border:1px solid rgba(56,189,248,0.3); border-radius:4px; padding:3px 6px; font-family:var(--font-mono); font-size:11px;" />
              </td>
              <td style="font-family:var(--font-mono); color:${p.plan.mode === 'sub' ? '#7dd3fc' : '#64748b'};">
                $${p.subWindowUsd.toFixed(2)}
              </td>
              <td style="font-family:var(--font-mono);">
                <b style="color:#fde68a;">~$${p.apiEqUsd.toFixed(2)}</b>
                ${p.hasUsage ? `<div style="font-size:9.5px; color:#64748b;">~${p.projectedMonthlyApiUsd.toFixed(0)}/mo</div>` : ''}
              </td>
              <td>${formatVerdictHtml(p)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : '';

    const scopedSeatRows = agents
      .filter(a => a && a.usage && inCurrentRig(a.id))
      .map(a => {
        const w = typeof getUsageForWindow === 'function' ? getUsageForWindow(a.usage, budgetWindow) : a.usage;
        const pid = typeof classifyModelPool === 'function' ? classifyModelPool(a) : 'other';
        const pMode = (billingPlans[pid] && billingPlans[pid].mode) || 'payg';
        return { seatId: a.id, model: a.usage.model || a.model || 'unknown', tier: a.usage.tier || 'Tier 2', planMode: pMode, ...w };
      })
      .sort((a, b) => (b.estUsd || 0) - (a.estUsd || 0));

    const seatsTableHtml = scopedSeatRows.length > 0 ? `
      <table class="fleet-table">
        <thead>
          <tr>
            <th>${escapeHtml(td('advisor.colSeat'))}</th>
            <th>${escapeHtml(td('advisor.colHarness'))}</th>
            <th>PLAN</th>
            <th>UNCACHED IN</th>
            <th>CACHED IN</th>
            <th>OUTPUT</th>
            <th>TOTAL TOK</th>
            <th>API EQ $</th>
            <th>PAYG CASH $</th>
          </tr>
        </thead>
        <tbody>
          ${scopedSeatRows.map(u => `
            <tr>
              <td style="font-weight:700; color:#e2e8f0;">${escapeHtml(shortSeat(u.seatId))}</td>
              <td style="font-size:11px; color:#cbd5e1;">${escapeHtml(u.model)} <span style="color:#64748b;">(${escapeHtml(u.tier)})</span></td>
              <td><span style="font-family:var(--font-mono); font-size:10px; font-weight:800; color:${u.planMode === 'sub' ? '#67e8f9' : '#fde68a'};">${escapeHtml(u.planMode.toUpperCase())}</span></td>
              <td>${formatTokensShort(u.uncachedInputTokens)}</td>
              <td style="color:#6ee7b7;">${formatTokensShort(u.cachedInputTokens)} (${u.cachedPct}%)</td>
              <td>${formatTokensShort(u.outputTokens)}</td>
              <td style="font-weight:700; color:#7dd3fc;">${formatTokensShort(u.totalTokens)}</td>
              <td style="font-weight:800; color:#fde68a;">~$${u.estUsd.toFixed(2)}</td>
              <td style="font-weight:800; color:${u.planMode === 'payg' && u.estUsd > 0 ? '#fda4af' : '#6ee7b7'};">${u.planMode === 'sub' ? '$0.00' : `$${u.estUsd.toFixed(2)}`}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : '';

    const epicFin = typeof computeEpicSliceFinOps === 'function'
      ? computeEpicSliceFinOps({
          agents,
          ganttItems: ganttSpans,
          openQueueItems,
          rigFilter: currentRigFilter,
          windowKey: budgetWindow,
          nowMs
        })
      : null;

    let epicsEconomicsHtml = '';
    if (epicFin) {
      const et = epicFin.totals;
      const allEpics = Array.isArray(epicFin.epics) ? epicFin.epics : [];
      const taxEpics = allEpics.filter(ep => ep.qaTaxUsd > 0 || ep.reworkLoopsTotal > 0);
      const shownEpics = finopsOnlyQaTax ? taxEpics : allEpics;
      const topTax = et.highestTaxSlice;
      const firstPassText = et.firstPassRatePct === null ? '—' : `${et.firstPassRatePct}%`;
      const firstPassSub = et.qaMeasuredSlicesCount > 0
        ? td('finops.kpiFirstPassSub', { ok: et.firstPassSlicesCount, total: et.qaMeasuredSlicesCount })
        : td('finops.kpiFirstPassNone');

      const topTaxBannerHtml = topTax && (topTax.qaTaxUsd > 0 || topTax.reworkLoops > 0) ? `
        <div class="finops-top-tax-banner">
          <span>🔥 ${escapeHtml(td('finops.topTaxCallout', {
            slice: topTax.displayTitle || topTax.slice,
            tax: topTax.qaTaxUsd.toFixed(2),
            pct: topTax.qaTaxPct,
            total: topTax.totalUsd.toFixed(2)
          }))}</span>
          <button type="button" class="action-pill" style="padding:1px 7px; font-size:10px; white-space:nowrap;" data-slice="${escapeHtml(topTax.slice)}" onclick="closeFleetAdvisorModal(); openSliceOnGantt(this.getAttribute('data-slice'))">${escapeHtml(td('digest.openGantt'))}</button>
        </div>
      ` : '';

      const epicCardsHtml = shownEpics.length === 0
        ? `<div class="finops-epics-empty">${escapeHtml(td('finops.epicsEmpty'))}</div>`
        : shownEpics.map(ep => {
            const totalForBar = ep.totalUsd > 0 ? ep.totalUsd : 0;
            const buildPct = totalForBar > 0 ? Math.round((ep.buildUsd / totalForBar) * 100) : 0;
            const qa1Pct = totalForBar > 0 ? Math.round((ep.firstPassQaUsd / totalForBar) * 100) : 0;
            const taxPct = totalForBar > 0 ? Math.max(0, 100 - buildPct - qa1Pct) : 0;
            const costText = ep.hasMeter ? `~$${ep.totalUsd.toFixed(2)}` : '—';
            const sliceRowsHtml = (ep.slices || []).slice(0, 8).map(s => {
              const sIcon = s.status === 'completed' ? '✅' : (s.status === 'blocked' ? '🔴' : (s.status === 'in_qa' ? '🟣' : '🟢'));
              const sCost = s.hasMeter ? `~$${s.totalUsd.toFixed(2)}` : '—';
              const sTaxPill = s.qaTaxUsd > 0
                ? `<span class="finops-qatax-pill">${escapeHtml(td('finops.qaTaxBadge', { usd: s.qaTaxUsd.toFixed(2), pct: s.qaTaxPct }))}</span>`
                : (s.passedFirstTry ? `<span class="finops-firstpass-pill">${escapeHtml(td('finops.firstPassBadge'))}</span>` : '');
              return `
                <div class="finops-slice-row">
                  <div class="finops-slice-main">
                    <span class="finops-slice-name" title="${escapeHtml(s.slice)}">${sIcon} ${escapeHtml(s.displayTitle || s.slice)}</span>
                    ${s.qaRounds > 0 ? `<span class="digest-slice-qa">🪃${s.qaRounds}</span>` : ''}
                    ${sTaxPill}
                    ${s.seats && s.seats.length ? `<span class="finops-slice-seats">${escapeHtml(s.seats.join(', '))}</span>` : ''}
                  </div>
                  <div class="finops-slice-right">
                    <span class="finops-slice-cost">${escapeHtml(sCost)}</span>
                    <button type="button" class="action-pill" style="padding:1px 6px; font-size:9.5px;" data-slice="${escapeHtml(s.slice)}" onclick="closeFleetAdvisorModal(); openSliceOnGantt(this.getAttribute('data-slice'))">${escapeHtml(td('digest.openGantt'))}</button>
                  </div>
                </div>
              `;
            }).join('');

            return `
              <div class="finops-epic-card${ep.qaTaxPct >= 30 ? ' is-high-tax' : ''}">
                <div class="finops-epic-head">
                  <span class="finops-epic-title">📦 ${escapeHtml(ep.epic)}</span>
                  <span class="finops-epic-progress">${ep.completedCount}/${ep.totalSlices} · ${ep.progressPct}%</span>
                  <span class="finops-epic-cost">${escapeHtml(costText)}</span>
                  ${ep.qaTaxUsd > 0 ? `<span class="finops-qatax-pill">${escapeHtml(td('finops.qaTaxBadge', { usd: ep.qaTaxUsd.toFixed(2), pct: ep.qaTaxPct }))}</span>` : ''}
                  ${ep.firstPassRatePct !== null ? `<span class="finops-firstpass-pill">🎯 ${ep.firstPassRatePct}%</span>` : ''}
                </div>
                ${totalForBar > 0 ? `
                  <div class="finops-cost-bar" title="${escapeHtml(`${td('finops.legendBuild')}: $${ep.buildUsd.toFixed(2)} · ${td('finops.legendFirstQa')}: $${ep.firstPassQaUsd.toFixed(2)} · ${td('finops.legendQaTax')}: $${ep.qaTaxUsd.toFixed(2)}`)}">
                    <span class="seg-build" style="width:${buildPct}%"></span>
                    <span class="seg-qa1" style="width:${qa1Pct}%"></span>
                    <span class="seg-tax" style="width:${taxPct}%"></span>
                  </div>
                  <div class="finops-cost-legend">
                    <span><i class="dot-build"></i>${escapeHtml(td('finops.legendBuild'))} $${ep.buildUsd.toFixed(2)}</span>
                    <span><i class="dot-qa1"></i>${escapeHtml(td('finops.legendFirstQa'))} $${ep.firstPassQaUsd.toFixed(2)}</span>
                    <span class="${ep.qaTaxUsd > 0 ? 'is-tax' : ''}"><i class="dot-tax"></i>${escapeHtml(td('finops.legendQaTax'))} $${ep.qaTaxUsd.toFixed(2)}</span>
                  </div>
                ` : ''}
                <div class="finops-epic-slices">${sliceRowsHtml}</div>
              </div>
            `;
          }).join('');

      epicsEconomicsHtml = `
        <div class="finops-epics-section">
          <div class="finops-epics-header">
            <span class="finops-epics-title">${escapeHtml(td('finops.epicsTitle'))}</span>
            <div style="display:inline-flex; gap:4px; flex-wrap:wrap;">
              <button type="button" class="hud-segment-btn ${!finopsOnlyQaTax ? 'active' : ''}" onclick="setFinopsOnlyQaTax(false)">${escapeHtml(td('finops.epicsFilterAll', { n: allEpics.length }))}</button>
              <button type="button" class="hud-segment-btn ${finopsOnlyQaTax ? 'active' : ''}" onclick="setFinopsOnlyQaTax(true)">${escapeHtml(td('finops.epicsFilterTax', { n: taxEpics.length }))}</button>
            </div>
          </div>
          <div class="finops-epics-kpis">
            <div class="finops-epics-kpi">
              <div class="finops-epics-kpi-lbl">${escapeHtml(td('finops.kpiAttributed'))}</div>
              <div class="finops-epics-kpi-val" style="color:#7dd3fc;">~$${et.attributedUsd.toFixed(2)}</div>
              <div class="finops-epics-kpi-sub">${escapeHtml(td('finops.kpiUnattributed', { usd: et.unattributedUsd.toFixed(2) }))}</div>
            </div>
            <div class="finops-epics-kpi${et.qaTaxUsd > 0 ? ' is-tax' : ''}">
              <div class="finops-epics-kpi-lbl">${escapeHtml(td('finops.kpiQaTax'))}</div>
              <div class="finops-epics-kpi-val" style="color:${et.qaTaxUsd > 0 ? '#fda4af' : '#6ee7b7'};">~$${et.qaTaxUsd.toFixed(2)}</div>
              <div class="finops-epics-kpi-sub">${escapeHtml(td('finops.kpiQaTaxSub', { pct: et.qaTaxPct, loops: et.totalReworkLoops }))}</div>
            </div>
            <div class="finops-epics-kpi">
              <div class="finops-epics-kpi-lbl">${escapeHtml(td('finops.kpiFirstPass'))}</div>
              <div class="finops-epics-kpi-val" style="color:${et.firstPassRatePct === null ? '#94a3b8' : (et.firstPassRatePct >= 75 ? '#6ee7b7' : '#fde68a')};">${escapeHtml(firstPassText)}</div>
              <div class="finops-epics-kpi-sub">${escapeHtml(firstPassSub)}</div>
            </div>
          </div>
          ${topTaxBannerHtml}
          <div class="finops-epics-list">${epicCardsHtml}</div>
          <div class="finops-epics-footnote">${escapeHtml(td('finops.epicsFootnote'))}</div>
        </div>
      `;
    }

    tabContentHtml = `${winBtnsHtml}${kpiCardsHtml}${poolsTableHtml}${epicsEconomicsHtml}${seatsTableHtml}`;
  } else if (activeFleetTab === 'topology') {
    const seatLatencyStats = new Map();
    const ensureTopoStat = (sid) => {
      if (!seatLatencyStats.has(sid)) seatLatencyStats.set(sid, { waitMs: 0, workMs: 0, samples: 0, openCount: 0 });
      return seatLatencyStats.get(sid);
    };
    for (const item of (Array.isArray(ganttSpans) ? ganttSpans : [])) {
      const sid = item && (item.to || item.destinationSession);
      if (!sid) continue;
      const st = ensureTopoStat(sid);
      const cMs = toMs(item.createdAt || item.ts);
      const clMs = toMs(item.claimedAt);
      const eMs = toMs(item.endAt || item.updatedAt);
      if (cMs > 0) {
        const waitEnd = clMs > cMs ? clMs : (eMs > cMs ? eMs : nowMs);
        const waitSpan = Math.min(24 * 3600000, Math.max(0, waitEnd - cMs));
        if (clMs > cMs) {
          st.waitMs += waitSpan;
          st.samples += 1;
          if (eMs > clMs) st.workMs += Math.min(24 * 3600000, eMs - clMs);
        } else if (eMs > cMs) {
          st.workMs += Math.min(24 * 3600000, eMs - cMs);
          st.samples += 1;
        }
      }
    }
    for (const q of (Array.isArray(openQueueItems) ? openQueueItems : [])) {
      const sid = q && (q.destinationSession || q.to);
      if (!sid) continue;
      const st = ensureTopoStat(sid);
      st.openCount += 1;
      const cMs = toMs(q.tsCreated || q.createdAt);
      if (cMs > 0 && cMs <= nowMs) {
        st.waitMs += Math.min(24 * 3600000, nowMs - cMs);
        st.samples += 1;
      }
    }

    tabContentHtml = `
      <div style="font-size:12px; color:#94a3b8; margin-bottom:8px; font-family:var(--font-mono);">
        ${escapeHtml(td('advisor.topologyDesc'))}
      </div>
      <table class="fleet-table">
        <thead>
          <tr>
            <th>${escapeHtml(td('advisor.colSeat'))}</th>
            <th>${escapeHtml(td('advisor.colRole'))}</th>
            <th>${escapeHtml(td('advisor.colInWork'))}</th>
            <th>${escapeHtml(td('advisor.colInQueue'))}</th>
            <th>${escapeHtml(td('advisor.colAvgWait'))}</th>
            <th>${escapeHtml(td('advisor.colWwr'))}</th>
            <th>${escapeHtml(td('advisor.colTopoDiag'))}</th>
          </tr>
        </thead>
        <tbody>
          ${scopedAgents.map(a => {
            const st = seatLatencyStats.get(a.id) || { waitMs: 0, workMs: 0, samples: 0, openCount: 0 };
            const hasSamples = st.samples > 0;
            const avgWaitMin = hasSamples ? Math.round(st.waitMs / st.samples / 60000) : null;
            const avgWaitText = !hasSamples ? '—' : (avgWaitMin < 1 ? `<1 ${td('advisor.unitMin')}` : `${avgWaitMin} ${td('advisor.unitMin')}`);
            const wwrNum = !hasSamples
              ? null
              : (st.workMs > 0 ? Math.min(9.9, st.waitMs / st.workMs) : (st.waitMs > 0 ? 9.9 : 0));
            const wwrVal = wwrNum === null ? '—' : wwrNum.toFixed(2);
            const wwrColor = wwrNum === null ? '#64748b' : (wwrNum >= 1.8 ? '#ff0055' : wwrNum >= 1.2 ? '#f59e0b' : '#00ff9d');
            const diagText = wwrNum === null
              ? td('advisor.topoNoData')
              : (wwrNum >= 1.8 ? td('advisor.topoBottleneck') : wwrNum >= 1.2 ? td('advisor.topoModerate') : td('advisor.topoBalanced'));
            const inWork = Number(a.assignedWorkCount || st.openCount || 0);
            const callsIn = Number(a.callsIn || 0);
            return `
              <tr>
                <td style="font-weight:700; color:var(--cyan); cursor:pointer;" data-seat="${escapeHtml(a.id)}" onclick="selectAgent(this.getAttribute('data-seat')); closeFleetAdvisorModal();">
                  ${escapeHtml(a.shortName || shortSeat(a.id))}
                </td>
                <td>${escapeHtml(a.role || 'implementer')}</td>
                <td>${inWork} ${escapeHtml(td('advisor.unitItems'))}</td>
                <td>${callsIn} ${escapeHtml(td('advisor.unitCalls'))}</td>
                <td>${escapeHtml(avgWaitText)}</td>
                <td style="font-weight:700; color:${wwrColor};">${escapeHtml(wwrVal)}</td>
                <td>
                  <span class="action-pill" style="font-size:10.5px; border-color:${wwrColor}; color:${wwrColor};">
                    ${escapeHtml(diagText)}
                  </span>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  } else if (activeFleetTab === 'worktrees') {
    tabContentHtml = renderFleetWorktreesTabHtml(liveGitRadar, { lang, td, currentRigFilter, inCurrentRig });
  }

  let html = '';
  if (isHealthView) {
    const jumpBarHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px; padding-top:12px; border-top:1px solid rgba(56,189,248,0.18);">
        <button type="button" class="action-pill" style="border-color:rgba(0,240,255,0.45); color:var(--cyan); font-weight:700;" onclick="setFleetAdvisorView('advisor')">
          ${escapeHtml(td('advisor.openAnalyticsCta'))}
        </button>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="action-pill" onclick="setFleetAdvisorTab('quality')">${escapeHtml(td('advisor.tabQuality'))}</button>
          <button type="button" class="action-pill" onclick="setFleetAdvisorTab('budget')">${escapeHtml(td('advisor.tabBudget'))}</button>
          <button type="button" class="action-pill" onclick="setFleetAdvisorTab('worktrees')">${escapeHtml(td('git.tabWorktrees'))}${gitConflictBadge > 0 ? ` (${gitConflictBadge})` : ''}</button>
        </div>
      </div>
    `;
    html = summaryHtml + jumpBarHtml;
  } else {
    html = tabsHtml + tabContentHtml;
  }

  return { html, scoreText, scoreColor, scoreLabel, isHealthView };
}
