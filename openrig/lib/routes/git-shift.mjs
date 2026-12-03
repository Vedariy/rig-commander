import { fetchSeatGitDiff } from '../git-radar.mjs';
import {
  buildShiftDigest,
  formatShiftDigestMarkdown,
  computeEpicShiftHistory,
  compareShiftRecords
} from '../../assets/domain/shift-digest.js';

import { buildRigScope, reconcileRigSelection } from '../../assets/domain/rig-scope.js';
import { formatTelegramShiftSummary } from '../telegram-bridge.mjs';

const GIT_DIFF_CACHE_TTL_MS = 5000;

export function registerGitShiftRoutes({ get, post }, {
  getPort, remoteAccess, selfUpdater, getFleetSnapshot, boundedMapSet, getTelemetryBundle, shiftHistory, shiftLedger, sseHub, actionAudit, telegramBridge = null, readOnlyMode = false
}) {
  const gitDiffCache = new Map();

  get('/api/git/diff', async ({ url, json }) => {
    const seatId = String(url.searchParams.get('seat') || '').trim();
    const file = String(url.searchParams.get('file') || '').trim();
    if (!seatId || !/^[a-zA-Z0-9._@-]{2,140}$/.test(seatId)) {
      await json(400, { ok: false, error: 'Invalid seat identifier' });
      return;
    }
    const cacheKey = `${seatId}|${file}`;
    const cached = gitDiffCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < GIT_DIFF_CACHE_TTL_MS) {
      await json(200, { ...cached.payload, cached: true });
      return;
    }
    const snap = getFleetSnapshot() || {};
    const nodes = Array.isArray(snap.nodes) ? snap.nodes : [];
    const node = nodes.find(n => (n.canonicalSessionName || n.logicalId) === seatId) || null;
    if (!node || !node.cwd) {
      await json(404, { ok: false, error: `Workspace path unavailable for ${seatId}` });
      return;
    }
    const detail = await fetchSeatGitDiff({ seatId, cwd: node.cwd, file });
    if (detail.ok) {
      boundedMapSet(gitDiffCache, cacheKey, { ts: Date.now(), payload: detail }, 60);
    }
    await json(detail.statusCode || (detail.ok ? 200 : 400), detail);
  });

  async function digest({ url, json }) {
    const subset = url.searchParams.get('scope') === 'selected';
    const requestedRig = subset ? 'all' : url.searchParams.get('rig') || 'all';
    const rawHours = Number(url.searchParams.get('hours'));
    const windowHours = Number.isFinite(rawHours) && rawHours > 0 ? Math.min(168, Math.max(0.25, rawHours)) : 8;
    const rawSinceMs = Number(url.searchParams.get('sinceMs'));
    const useActiveShift = url.searchParams.get('window') === 'shift';
    const requestedShiftId = String(url.searchParams.get('shiftId') || '').trim();
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ru';
    const nowMs = Date.now();

    const activeShift = shiftLedger ? shiftLedger.getActiveShift() : null;
    const recentShifts = shiftLedger ? shiftLedger.listShifts(12) : [];

    // View an archived closed shift directly when ?shiftId=<id> is requested
    if (requestedShiftId && shiftLedger) {
      const archived = shiftLedger.getShiftById(requestedShiftId);
      if (!archived) {
        await json(404, { ok: false, error: `Shift ${requestedShiftId} not found` });
        return;
      }
      const startMs = Date.parse(archived.startedAt) || (nowMs - 8 * 3600_000);
      const endMs = Date.parse(archived.endedAt) || nowMs;
      const archivedEvents = shiftHistory.queryEvents({ sinceMs: startMs, untilMs: endMs, rigId: requestedRig, limit: 400 })
        .filter(e => e.kind !== 'checkpoint');
      const archivedDigest = {
        windowHours: archived.durationHours || Math.max(0.1, Math.round(((endMs - startMs) / 3600_000) * 10) / 10),
        usedSinceVisit: false,
        rigFilter: archived.rigFilter || 'all',
        cutoffIso: archived.startedAt,
        nowIso: archived.endedAt,
        healthScore: null,
        kpis: archived.kpis || {},
        openAttentionNow: [],
        epicRollups: archived.epics || [],
        completedSlices: (archived.epics || []).flatMap(ep => (ep.slices || []).filter(s => s.status === 'completed')),
        activeSlices: (archived.epics || []).flatMap(ep => (ep.slices || []).filter(s => s.status !== 'completed')),
        blockedSlices: (archived.epics || []).flatMap(ep => (ep.slices || []).filter(s => s.status === 'blocked')),
        recentDecisions: [],
        timeline: archivedEvents.slice(0, 60),
        historyMeta: shiftHistory.getSummaryMeta(),
        viewingShift: archived,
        activeShift,
        recentShifts,
        epicHistory: computeEpicShiftHistory(recentShifts, null),
        shiftComparison: null
      };
      const markdown = formatShiftDigestMarkdown(archivedDigest, lang);
      await json(200, { ok: true, digest: archivedDigest, markdown });
      return;
    }

    let sinceMs = Number.isFinite(rawSinceMs) && rawSinceMs > 0 ? rawSinceMs : 0;
    if (useActiveShift && activeShift && activeShift.startedAt) {
      const actStart = Date.parse(activeShift.startedAt);
      if (Number.isFinite(actStart) && actStart > 0 && actStart < nowMs) {
        sinceMs = actStart;
      }
    }
    const effectiveCutoff = sinceMs > 0 && sinceMs < nowMs ? sinceMs : (nowMs - windowHours * 3600 * 1000);

    const bundle = await getTelemetryBundle(requestedRig, { forceRefresh: false });
    const snap = (bundle && bundle.payload) || getFleetSnapshot() || {};
    let scope = requestedRig;
    if (subset) {
      const rigs = (snap.availableRigs || []).map(r => ({ rigId: r.id || r.rigId || r.name, name: r.name || r.rigName || r.id }));
      const selection = reconcileRigSelection(url.searchParams.getAll('rigId'), rigs);
      const seats = (snap.nodes || []).map(n => ({ seatId: n.canonicalSessionName, rigId: n.rigId }));
      scope = buildRigScope(selection, rigs, seats);
    }
    const events = shiftHistory.queryEvents({ sinceMs: effectiveCutoff, untilMs: nowMs, rigId: scope, limit: 1000 });
    const digest = buildShiftDigest({
      windowHours,
      sinceMs,
      nowMs,
      rigFilter: scope,
      events,
      ganttItems: (snap.history && snap.history.ganttItems) || [],
      activeQueue: snap.activeQueue || [],
      decisions: snap.decisions || [],
      nodes: snap.nodes || [],
      parkedSeats: snap.parkedSeats || {},
      seatUsage: snap.seatUsage || {},
      fleetUsageSummary: snap.fleetUsageSummary || {},
      gitRadar: snap.gitRadar || null,
      actionAudit: actionAudit.list(100),
      intelligence: snap.intelligence || null,
      historyMeta: shiftHistory.getSummaryMeta()
    });
    digest.activeShift = activeShift;
    digest.recentShifts = recentShifts;
    digest.viewingShift = null;
    digest.epicHistory = computeEpicShiftHistory(recentShifts, digest);
    digest.shiftComparison = recentShifts.length > 0 ? compareShiftRecords(digest, recentShifts[0]) : null;
    const markdown = formatShiftDigestMarkdown(digest, lang);
    await json(200, { ok: true, digest, markdown });
  }

  get('/api/digest', digest);
  get('/api/shift/digest', digest);

  post('/api/digest/telegram', async ({ body, json }) => {
    if (readOnlyMode) {
      await json(403, { ok: false, code: 'READ_ONLY_MODE', error: 'Telegram delivery is disabled in --read-only mode.' });
      return;
    }
    if (!telegramBridge || !telegramBridge.isConfigured()) {
      await json(400, { ok: false, code: 'TELEGRAM_NOT_CONFIGURED', error: 'Configure Telegram Bot Token & Chat ID in Guardrails first.' });
      return;
    }
    const lang = body && body.lang === 'en' ? 'en' : 'ru';
    const rawHours = Number(body && body.hours);
    const windowHours = Number.isFinite(rawHours) && rawHours > 0 ? Math.min(168, Math.max(0.25, rawHours)) : 8;
    const useActiveShift = Boolean(body && body.window === 'shift');
    const requestedShiftId = String((body && body.shiftId) || '').trim();
    const nowMs = Date.now();
    const activeShift = shiftLedger ? shiftLedger.getActiveShift() : null;
    const recentShifts = shiftLedger ? shiftLedger.listShifts(12) : [];

    let targetDigest = null;
    if (requestedShiftId && shiftLedger) {
      const archived = shiftLedger.getShiftById(requestedShiftId);
      if (!archived) {
        await json(404, { ok: false, error: `Shift ${requestedShiftId} not found` });
        return;
      }
      targetDigest = {
        windowHours: archived.durationHours || 8,
        kpis: archived.kpis || {},
        epicRollups: archived.epics || [],
        openAttentionNow: [],
        viewingShift: archived,
        activeShift,
        epicHistory: computeEpicShiftHistory(recentShifts, null),
        shiftComparison: null
      };
    } else {
      let sinceMs = 0;
      if (useActiveShift && activeShift && activeShift.startedAt) {
        const actStart = Date.parse(activeShift.startedAt);
        if (Number.isFinite(actStart) && actStart > 0 && actStart < nowMs) sinceMs = actStart;
      }
      const cutoff = sinceMs || (nowMs - windowHours * 3600_000);
      const bundle = await getTelemetryBundle('all', { forceRefresh: false });
      const snap = (bundle && bundle.payload) || getFleetSnapshot() || {};
      const events = shiftHistory.queryEvents({ sinceMs: cutoff, untilMs: nowMs, rigId: 'all', limit: 600 });
      targetDigest = buildShiftDigest({
        windowHours,
        sinceMs,
        nowMs,
        rigFilter: 'all',
        events,
        ganttItems: (snap.history && snap.history.ganttItems) || [],
        activeQueue: snap.activeQueue || [],
        decisions: snap.decisions || [],
        nodes: snap.nodes || [],
        parkedSeats: snap.parkedSeats || {},
        seatUsage: snap.seatUsage || {},
        fleetUsageSummary: snap.fleetUsageSummary || {},
        gitRadar: snap.gitRadar || null,
        actionAudit: actionAudit.list(60),
        intelligence: snap.intelligence || null
      });
      targetDigest.activeShift = activeShift;
      targetDigest.epicHistory = computeEpicShiftHistory(recentShifts, targetDigest);
      targetDigest.shiftComparison = recentShifts.length > 0 ? compareShiftRecords(targetDigest, recentShifts[0]) : null;
    }

    const msgText = formatTelegramShiftSummary(targetDigest, lang);
    const sent = await telegramBridge.sendText(msgText, { parse_mode: 'Markdown' });
    await json(sent && sent.ok ? 200 : 500, {
      ok: Boolean(sent && sent.ok),
      messageId: sent && sent.messageId,
      shiftLabel: (targetDigest.viewingShift && targetDigest.viewingShift.label) || (activeShift && activeShift.label) || ''
    });
  });

  get('/api/shifts', async ({ url, json }) => {
    const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    if (!shiftLedger) {
      await json(200, { ok: true, activeShift: null, shifts: [], meta: null });
      return;
    }
    await json(200, {
      ok: true,
      activeShift: shiftLedger.getActiveShift(),
      shifts: shiftLedger.listShifts(limit),
      meta: shiftLedger.getSummaryMeta()
    });
  });

  post('/api/shifts/rotate', async ({ body, json }) => {
    if (!shiftLedger) {
      await json(503, { ok: false, error: 'Shift ledger unavailable' });
      return;
    }
    const nowMs = Date.now();
    const lang = body && body.lang === 'en' ? 'en' : 'ru';
    const curShift = shiftLedger.getActiveShift();
    const startMs = Date.parse(curShift.startedAt) || (nowMs - 8 * 3600_000);
    const bundle = await getTelemetryBundle('all', { forceRefresh: false });
    const snap = (bundle && bundle.payload) || getFleetSnapshot() || {};
    const events = shiftHistory.queryEvents({ sinceMs: startMs, untilMs: nowMs, rigId: 'all', limit: 1000 });
    const closingDigest = buildShiftDigest({
      windowHours: Math.max(0.25, (nowMs - startMs) / 3600_000),
      sinceMs: startMs,
      nowMs,
      rigFilter: 'all',
      events,
      ganttItems: (snap.history && snap.history.ganttItems) || [],
      activeQueue: snap.activeQueue || [],
      decisions: snap.decisions || [],
      nodes: snap.nodes || [],
      parkedSeats: snap.parkedSeats || {},
      seatUsage: snap.seatUsage || {},
      fleetUsageSummary: snap.fleetUsageSummary || {},
      gitRadar: snap.gitRadar || null,
      actionAudit: actionAudit.list(100),
      intelligence: snap.intelligence || null,
      historyMeta: shiftHistory.getSummaryMeta()
    });
    const out = await shiftLedger.rotateShift({
      label: body && body.label,
      nextLabel: body && body.nextLabel,
      note: body && body.note,
      closedBy: 'manual',
      digest: closingDigest,
      lang,
      nowMs
    });
    if (!out.ok) {
      await json(out.code === 'READ_ONLY_MODE' ? 403 : 400, out);
      return;
    }
    const ev = {
      kind: 'slice_milestone',
      severity: 'info',
      rigId: 'all',
      seatId: null,
      title: `Shift closed: ${out.closedShift.label}`,
      detail: `${out.closedShift.kpis.completedSlicesCount} closed · ${out.closedShift.kpis.epicsCount} epics · next: ${out.activeShift.label}`,
      meta: { shiftId: out.closedShift.shiftId, nextShiftId: out.activeShift.shiftId, milestone: 'shift_rotated' }
    };
    shiftHistory.recordGuardrailEvent(ev);
    if (sseHub && typeof sseHub.publishShiftEvent === 'function') {
      sseHub.publishShiftEvent(ev);
    }
    await json(200, {
      ok: true,
      closedShift: out.closedShift,
      activeShift: out.activeShift,
      shifts: shiftLedger.listShifts(12)
    });
  });

  get('/api/history/events', async ({ url, json }) => {
    const requestedRig = url.searchParams.get('rig') || 'all';
    const rawHours = Number(url.searchParams.get('hours'));
    const windowHours = Number.isFinite(rawHours) && rawHours > 0 ? Math.min(168, Math.max(0.25, rawHours)) : 24;
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 100));
    const sinceMs = Date.now() - windowHours * 3600 * 1000;
    const events = shiftHistory.queryEvents({ sinceMs, rigId: requestedRig, limit });
    await json(200, { ok: true, events, meta: shiftHistory.getSummaryMeta() });
  });

  get('/api/remote/status', async ({ json }) => {
    await json(200, { ok: true, localPort: getPort(), ...remoteAccess.getStatus() });
  });

  post('/api/remote/config', async ({ body, json }) => {
    const out = remoteAccess.setPublicUrl(body.publicUrl || '');
    if (!out.ok) {
      await json(400, { ok: false, error: out.error });
      return;
    }
    await json(200, { ok: true, localPort: getPort(), ...out.status });
  });

  post('/api/remote/pair', async ({ json }) => {
    remoteAccess.mintPairingCode();
    await json(200, { ok: true, localPort: getPort(), ...remoteAccess.getStatus() });
  });

  post('/api/remote/revoke', async ({ json }) => {
    const st = remoteAccess.revokeAllSessions();
    await json(200, { ok: true, localPort: getPort(), ...st });
  });

  get('/api/update/status', async ({ isRemote, json }) => {
    await json(200, { ok: true, isRemote, ...selfUpdater.getStatus() });
  });

  post('/api/update/check', async ({ json }) => {
    const st = await selfUpdater.check({ force: true });
    await json(200, { ok: true, ...st });
  });

  post('/api/update/apply', async ({ json }) => {
    const out = await selfUpdater.applyUpdate();
    await json(out.ok ? 200 : 500, out);
  });
}
