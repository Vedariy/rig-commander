/**
 * Scoped Opt-In Auto-Consent UI Views & Explicit Controller.
 * Zero-build native ESM: pure markup builders (zero DOM coupling, zero inline JS handlers,
 * 100% escapeHtml + data-* delegation) + explicit event/timer controller.
 */
import { ActionFlightGuard } from '../domain/action-guard.js';
import { escapeHtml } from '../domain/format.js';
export { escapeHtml };
import {
  AUTO_CONSENT_LIMITS,
  AUTO_CONSENT_MODES,
  AUTO_CONSENT_PROFILES,
  AUTO_CONSENT_VETO_CODES,
  DEFAULT_AUTO_CONSENT_CONFIG,
  createSessionGrant,
  evaluateAutoConsentPrompt,
  isSessionGrantValid,
  resolveEffectiveConsentPolicy,
  sanitizeAutoConsentConfig,
  summarizeActiveAutoConsentScopes
} from '../domain/auto-consent-model.js';

export const AUTO_CONSENT_SWITCH_COOLDOWN_MS = 2500;

const array = (value) => (Array.isArray(value) ? value : []);

function inferRigId(seatId) {
  const s = String(seatId || '').trim();
  const at = s.lastIndexOf('@');
  return at > 0 && at < s.length - 1 ? s.slice(at + 1) : '';
}

function formatTtlShort(minutes, lang = 'en') {
  const m = Math.max(1, Math.round(Number(minutes) || 0));
  return lang === 'ru' ? `${m}м` : `${m}m`;
}

function formatClock(ts, lang = 'en') {
  if (!ts) return '';
  const ms = typeof ts === 'number' ? ts : Date.parse(ts);
  if (!Number.isFinite(ms)) return '';
  try {
    return new Date(ms).toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  } catch {
    return '';
  }
}

export function getProfileLabel(profile, td) {
  const map = {
    off: 'autoConsent.profileOff',
    inherit: 'autoConsent.profileInherit',
    manual_only: 'autoConsent.profileManualOnly',
    safe_readonly: 'autoConsent.profileSafeReadonly',
    trusted_dev: 'autoConsent.profileTrustedDev',
    sprint_all: 'autoConsent.profileSprintAll'
  };
  return td(map[profile] || 'autoConsent.profileOff');
}

export function getScopeLabel(scope, td) {
  if (scope === 'session') return td('autoConsent.scopeSession');
  if (scope === 'seat' || scope === 'agent') return td('autoConsent.scopeSeat');
  if (scope === 'project' || scope === 'rig') return td('autoConsent.scopeProject');
  return td('autoConsent.scopeGlobal');
}

export function getVetoLabel(vetoCode, fallbackReason = '', { td, ctxPct = null } = {}) {
  if (!vetoCode) return fallbackReason || '';
  if (String(vetoCode).startsWith('E-VETO-')) return td('autoConsent.vetoHardSafety');
  const map = {
    [AUTO_CONSENT_VETO_CODES.NO_SINGLE_ALLOW_OPTION]: 'autoConsent.vetoNoSingleAllow',
    [AUTO_CONSENT_VETO_CODES.NON_PERMISSION_QUESTION]: 'autoConsent.vetoNonPermission',
    [AUTO_CONSENT_VETO_CODES.CTX_OVERHEAT]: 'autoConsent.vetoCtxOverheat',
    [AUTO_CONSENT_VETO_CODES.PACKAGE_INSTALL_POLICY]: 'autoConsent.vetoPkgInstall',
    [AUTO_CONSENT_VETO_CODES.NETWORK_POLICY]: 'autoConsent.vetoNetwork',
    [AUTO_CONSENT_VETO_CODES.RETRY_LOOP]: 'autoConsent.vetoRetryLoop',
    [AUTO_CONSENT_VETO_CODES.RATE_CAP]: 'autoConsent.vetoRateCap',
    [AUTO_CONSENT_VETO_CODES.PROMPT_DRIFT]: 'autoConsent.vetoPromptDrift',
    [AUTO_CONSENT_VETO_CODES.MANUAL_ONLY]: 'autoConsent.vetoManualOnly',
    [AUTO_CONSENT_VETO_CODES.ADVISORY_S1_VETO]: 'autoConsent.vetoAdvisoryS1',
    [AUTO_CONSENT_VETO_CODES.OPERATOR_CANCELED]: 'autoConsent.toastCanceled',
    [AUTO_CONSENT_VETO_CODES.MASTER_PAUSED]: 'autoConsent.pausedBanner'
  };
  const key = map[vetoCode];
  if (key) {
    return td(key, { pct: ctxPct ?? 75 });
  }
  return fallbackReason || String(vetoCode);
}

function deriveStatus(config, stats, rawStatus) {
  if (config.masterPaused) return 'paused';
  if (!config.enabled) return 'disabled';
  if (rawStatus === 'capped' || stats.actionsLastHour >= config.maxActionsPerHour) return 'capped';
  return config.mode === AUTO_CONSENT_MODES.ARMED ? 'armed' : 'dry_run';
}

export function normalizeAutoConsentState(rawState = null, nowMs = Date.now()) {
  const src = rawState && typeof rawState === 'object' ? rawState : {};
  const config = sanitizeAutoConsentConfig(src.config || {}, DEFAULT_AUTO_CONSENT_CONFIG);
  const sessionGrants = array(src.sessionGrants).filter((g) => g && typeof g === 'object');
  const pendingApprovals = array(src.pendingApprovals).filter((p) => p && typeof p === 'object' && p.id);
  const recentRuns = array(src.recentRuns).filter((r) => r && typeof r === 'object');

  const rawStats = src.stats && typeof src.stats === 'object' ? src.stats : {};
  const actionsLastHour = Math.max(0, Math.floor(Number(rawStats.actionsLastHour || 0)));
  const stats = {
    approvedCount: Math.max(0, Math.floor(Number(rawStats.approvedCount || 0))),
    escalatedCount: Math.max(0, Math.floor(Number(rawStats.escalatedCount || 0))),
    canceledCount: Math.max(0, Math.floor(Number(rawStats.canceledCount || 0))),
    actionsLastHour,
    remainingHourlyQuota: rawStats.remainingHourlyQuota !== undefined
      ? Math.max(0, Math.floor(Number(rawStats.remainingHourlyQuota)))
      : Math.max(0, config.maxActionsPerHour - actionsLastHour)
  };

  const derivedSummary = summarizeActiveAutoConsentScopes(config, sessionGrants, nowMs);
  const rawSummary = src.activeSummary && typeof src.activeSummary === 'object' ? src.activeSummary : null;
  const activeSummary = rawSummary && !src.config
    ? { ...derivedSummary, ...rawSummary }
    : derivedSummary;

  return {
    status: deriveStatus(config, stats, src.status),
    config,
    sessionGrants,
    pendingApprovals,
    recentRuns,
    stats,
    activeSummary
  };
}

function getSeatEpochForDisplay(seat, sessionGrants) {
  if (seat && typeof seat === 'object') {
    const explicit = seat.seatSessionEpoch;
    if (explicit !== null && explicit !== undefined && String(explicit).trim()) {
      return String(explicit).trim();
    }
  }
  const seatId = typeof seat === 'string' ? seat : String(seat?.id || seat?.seatId || '').trim();
  if (!seatId) return null;
  const serverGrant = array(sessionGrants).find(
    (g) => g && g.scope === 'seat' && g.targetId === seatId && g.revoked !== true && g.seatSessionEpoch
  );
  return serverGrant ? String(serverGrant.seatSessionEpoch) : null;
}

function getActiveSessionGrants(sessionGrants, nowMs) {
  const out = [];
  for (const grant of array(sessionGrants)) {
    if (!grant || typeof grant !== 'object' || grant.revoked === true) continue;
    const check = isSessionGrantValid(grant, {
      rigId: grant.scope === 'rig' ? grant.targetId : inferRigId(grant.targetId),
      seatId: grant.scope === 'seat' ? grant.targetId : '',
      seatSessionEpoch: grant.scope === 'seat' ? grant.seatSessionEpoch : null,
      nowMs
    });
    if (!check.valid) continue;
    const remainingMin = Math.max(1, Math.ceil((check.effectiveExpiresAtMs - nowMs) / 60_000));
    const maxCap = grant.profile === AUTO_CONSENT_PROFILES.SPRINT_ALL
      ? AUTO_CONSENT_LIMITS.MAX_SPRINT_APPROVALS
      : AUTO_CONSENT_LIMITS.MAX_SESSION_APPROVALS;
    const effectiveMax = Math.min(Math.floor(Number(grant.maxApprovals) || 0), maxCap);
    out.push({
      grant,
      remainingMin,
      remainingApprovals: check.remainingApprovals,
      effectiveMax,
      effectiveExpiresAtMs: check.effectiveExpiresAtMs
    });
  }
  return out;
}

export function getAutoConsentTopButtonState(rawState, { td } = {}) {
  const state = normalizeAutoConsentState(rawState);
  const cfg = state.config;
  if (cfg.masterPaused) {
    return { stateKey: 'paused', toneClass: 'is-paused', text: td ? td('autoConsent.topStatePaused') : 'PAUSED' };
  }
  if (!cfg.enabled) {
    return { stateKey: 'off', toneClass: 'is-off', text: td ? td('autoConsent.topStateOff') : 'OFF' };
  }
  if (cfg.mode === AUTO_CONSENT_MODES.ARMED) {
    return { stateKey: 'armed', toneClass: 'is-armed', text: td ? td('autoConsent.topStateArmed') : 'ARMED' };
  }
  return { stateKey: 'dry_run', toneClass: 'is-dry', text: td ? td('autoConsent.topStateDryRun') : 'DRY-RUN' };
}

export function getAutoConsentModalBadge(rawState, td) {
  const state = normalizeAutoConsentState(rawState);
  const cfg = state.config;
  const quota = `${state.stats.actionsLastHour}/${cfg.maxActionsPerHour}/h`;
  if (cfg.masterPaused) {
    return { text: td('autoConsent.modalBadgePaused'), borderColor: '#ff0055', color: '#fda4af' };
  }
  if (!cfg.enabled) {
    return { text: td('autoConsent.modalBadgeDisabled'), borderColor: '#38bdf8', color: '#7dd3fc' };
  }
  if (state.status === 'capped') {
    return { text: td('autoConsent.modalBadgeCapped', { quota }), borderColor: '#ff0055', color: '#fda4af' };
  }
  if (cfg.mode === AUTO_CONSENT_MODES.ARMED) {
    return { text: td('autoConsent.modalBadgeArmed', { quota }), borderColor: '#f59e0b', color: '#fde68a' };
  }
  return { text: td('autoConsent.modalBadgeDryRun'), borderColor: '#38bdf8', color: '#bae6fd' };
}

/**
 * Top HUD active indicator & 1-click panic kill-switch.
 * Completely silent ('') when OFF and no scope/grant is active.
 */
export function renderAutoConsentHudPillHtml(rawState, { td, lang = 'en', nowMs = Date.now(), busy = false } = {}) {
  if (!rawState) return '';
  const state = normalizeAutoConsentState(rawState, nowMs);
  const { config: cfg, activeSummary: summary, stats, pendingApprovals } = state;

  const showPaused = Boolean(cfg.masterPaused && (cfg.enabled || summary.totalActiveScopes > 0));
  const showActive = Boolean(summary.hasActiveScopes || pendingApprovals.length > 0);
  if (!showPaused && !showActive) return '';

  const disabledAttr = busy ? ' disabled' : '';

  if (showPaused) {
    return `<div class="ac-hud-pill is-paused" role="status" aria-live="polite">` +
      `<button type="button" class="ac-hud-status-btn" data-auto-consent-action="open-tab">${escapeHtml(td('autoConsent.hudPaused'))}</button>` +
      `<button type="button" class="ac-hud-ctrl-btn is-resume" data-auto-consent-action="resume-all"${disabledAttr}>${escapeHtml(td('autoConsent.resumeAllBtn'))}</button>` +
      `</div>`;
  }

  const scopeCount = Math.max(1, summary.totalActiveScopes);
  const scopesText = td('autoConsent.scopeCount', { n: scopeCount });
  const isDryRun = cfg.mode !== AUTO_CONSENT_MODES.ARMED;

  let statusLabel;
  if (isDryRun) {
    statusLabel = td('autoConsent.hudDryRun', { scopes: scopesText });
  } else if (summary.shortestSessionRemainingMin !== null && summary.shortestSessionRemainingMin !== undefined) {
    statusLabel = td('autoConsent.hudActive', {
      scopes: scopesText,
      ttl: formatTtlShort(summary.shortestSessionRemainingMin, lang),
      count: stats.approvedCount
    });
  } else {
    statusLabel = td('autoConsent.hudActiveNoTtl', {
      scopes: scopesText,
      count: stats.approvedCount
    });
  }

  const hasPending = pendingApprovals.length > 0;
  const isCapped = state.status === 'capped';
  const toneClass = [
    isDryRun ? 'is-dry-run' : 'is-armed',
    hasPending ? 'is-pending' : '',
    isCapped ? 'is-capped' : ''
  ].filter(Boolean).join(' ');
  const stopClass = `ac-hud-ctrl-btn is-pause${hasPending || isCapped ? ' is-pending' : ''}`;
  return `<div class="ac-hud-pill ${toneClass}" role="status" aria-live="polite">` +
    `<button type="button" class="ac-hud-status-btn" data-auto-consent-action="open-tab">${escapeHtml(statusLabel)}</button>` +
    `<button type="button" class="${stopClass}" data-auto-consent-action="pause-all">${escapeHtml(td('autoConsent.pauseAllBtn'))}</button>` +
    `</div>`;
}

/**
 * Live 3-second Grace-Window countdown cancel toast.
 * Displays seat, redacted command preview, scope/profile badge, live countdown, and [Cancel].
 */
export function renderPendingConsentToastHtml(
  pendingInput,
  { td, nowMs = Date.now(), shortSeat = (s) => s, busy = false } = {}
) {
  const list = Array.isArray(pendingInput)
    ? pendingInput.filter((p) => p && typeof p === 'object' && p.id)
    : (pendingInput && typeof pendingInput === 'object' && pendingInput.id ? [pendingInput] : []);
  if (!list.length) return '';

  const cards = list.map((item) => {
    const graceMs = Math.max(
      AUTO_CONSENT_LIMITS.MIN_GRACE_MS,
      Number(item.graceWindowMs) || AUTO_CONSENT_LIMITS.DEFAULT_GRACE_MS
    );
    const fireAtMs = Number(item.fireAtMs) || (nowMs + graceMs);
    const remMs = Math.max(0, fireAtMs - nowMs);
    const remSec = remMs > 0 ? Math.max(1, Math.ceil(remMs / 1000)) : 0;
    const pct = Math.max(0, Math.min(100, Math.round((remMs / graceMs) * 100)));
    const seatLabel = shortSeat(item.seatId || '');
    const scopeLabel = getScopeLabel(item.sourceScope || 'session', td);
    const profileLabel = getProfileLabel(item.matchedProfile || AUTO_CONSENT_PROFILES.TRUSTED_DEV, td);
    const preview = String(item.commandPreview || 'Option 1 (Allow Once)').trim();

    return `<div class="ac-pending-toast" role="alert" data-pending-id="${escapeHtml(item.id)}">` +
      `<div class="ac-toast-head">` +
        `<div class="ac-toast-title">${escapeHtml(td('autoConsent.toastTitle', { sec: remSec }))}</div>` +
        `<button type="button" class="ac-toast-cancel-btn" data-auto-consent-action="cancel-pending" data-pending-id="${escapeHtml(item.id)}" data-seat="${escapeHtml(item.seatId || '')}"${busy ? ' disabled' : ''}>${escapeHtml(td('autoConsent.toastCancelBtn'))}</button>` +
      `</div>` +
      `<div class="ac-toast-meta">` +
        `<span class="ac-scope-chip is-seat">${escapeHtml(seatLabel)}</span>` +
        `<span class="ac-scope-chip is-scope">${escapeHtml(scopeLabel)}</span>` +
        `<span class="ac-scope-chip is-profile">${escapeHtml(profileLabel)}</span>` +
      `</div>` +
      `<code class="ac-toast-cmd">${escapeHtml(preview)}</code>` +
      `<div class="ac-toast-progress"><div class="ac-toast-progress-fill" style="width:${pct}%;"></div></div>` +
    `</div>`;
  }).join('');

  return `<div class="ac-toast-stack">${cards}</div>`;
}

/**
 * Pure form reader for the Guardrails Auto-Consent settings section.
 */
export function readAutoConsentSettingsForm(root) {
  const byId = (id) => {
    if (!root) return null;
    if (typeof root.getElementById === 'function') {
      const found = root.getElementById(id);
      if (found) return found;
    }
    if (typeof root.querySelector === 'function') {
      return root.querySelector(`#${id}`);
    }
    return null;
  };
  const chk = (id, fallback = false) => {
    const el = byId(id);
    return el ? Boolean(el.checked) : fallback;
  };
  const val = (id, fallback = '') => {
    const el = byId(id);
    return el && el.value !== undefined && el.value !== null ? String(el.value) : fallback;
  };
  const num = (id, fallback) => {
    const rawStr = val(id, '').trim();
    if (!rawStr) return fallback;
    const raw = Number(rawStr);
    return Number.isFinite(raw) ? raw : fallback;
  };

  return {
    enabled: chk('acMasterEnable', false),
    mode: val('acModeSelect', AUTO_CONSENT_MODES.DRY_RUN) === AUTO_CONSENT_MODES.ARMED
      ? AUTO_CONSENT_MODES.ARMED
      : AUTO_CONSENT_MODES.DRY_RUN,
    graceWindowMs: num('acGraceWindowSelect', AUTO_CONSENT_LIMITS.DEFAULT_GRACE_MS),
    defaults: {
      pauseOnCtxOverheat: chk('acPauseCtxCheck', true),
      ctxPauseThresholdPct: num('acCtxThresholdInput', AUTO_CONSENT_LIMITS.DEFAULT_CTX_THRESHOLD_PCT),
      allowPackageInstall: chk('acAllowPkgCheck', false),
      allowReadOnlyNetwork: chk('acAllowNetCheck', false),
      advisoryS1VetoOnly: chk('acAdvisoryS1Check', false)
    }
  };
}

/**
 * Guardrails Modal `⚡ Auto-Consent` Tab pure markup builder.
 */
export function renderAutoConsentTabHtml({
  state: rawState = null,
  rigs = [],
  agents = [],
  td,
  deckLang = 'en',
  shortSeat = (s) => s,
  nowMs = Date.now(),
  statusMessage = '',
  demoTrack = false,
  busy = false,
  controlCooldowns = null
} = {}) {
  const en = deckLang === 'en';
  const state = normalizeAutoConsentState(rawState, nowMs);
  const { config: cfg, sessionGrants, recentRuns, stats, activeSummary } = state;
  const activeGrants = getActiveSessionGrants(sessionGrants, nowMs);
  const disabledAttr = busy ? ' disabled' : '';

  const rigSet = new Set();
  for (const r of array(rigs)) {
    const id = typeof r === 'string' ? r : String(r?.name || r?.id || '').trim();
    if (id) rigSet.add(id);
  }
  for (const a of array(agents)) {
    const rig = inferRigId(a?.id || a?.seatId || a?.canonicalSessionName);
    if (rig) rigSet.add(rig);
  }
  for (const key of Object.keys(cfg.projects || {})) {
    if (key) rigSet.add(key);
  }
  const rigList = Array.from(rigSet);

  const seatMap = new Map();
  for (const a of array(agents)) {
    const id = String(a?.id || a?.seatId || a?.canonicalSessionName || '').trim();
    if (!id) continue;
    seatMap.set(id, a);
  }
  for (const key of Object.keys(cfg.seats || {})) {
    if (key && !seatMap.has(key)) {
      seatMap.set(key, { id: key, shortName: shortSeat(key), harness: '', ctxPct: null });
    }
  }
  const seatList = Array.from(seatMap.values());

  const projectRowsHtml = rigList.length === 0
    ? `<div class="ac-empty-note">${escapeHtml(en ? 'No projects discovered yet.' : 'Проекты ещё не обнаружены.')}</div>`
    : rigList.map((rigId) => {
        const currentProfile = cfg.projects?.[rigId]?.profile || AUTO_CONSENT_PROFILES.OFF;
        const opts = [
          AUTO_CONSENT_PROFILES.OFF,
          AUTO_CONSENT_PROFILES.MANUAL_ONLY,
          AUTO_CONSENT_PROFILES.SAFE_READONLY,
          AUTO_CONSENT_PROFILES.TRUSTED_DEV
        ].map((p) => `<option value="${escapeHtml(p)}"${currentProfile === p ? ' selected' : ''}>${escapeHtml(getProfileLabel(p, td))}</option>`).join('');
        const grantBtnHtml = cfg.enabled
          ? `<button type="button" class="action-pill ac-mini-btn" data-auto-consent-action="grant-session" data-scope="rig" data-target="${escapeHtml(rigId)}" data-profile="trusted_dev" data-ttl-min="60"${disabledAttr}>${escapeHtml(td('autoConsent.grantSessionBtn'))}</button>`
          : '';
        return `<div class="ac-policy-row">` +
          `<div class="ac-policy-target"><span class="ac-scope-chip is-scope">${escapeHtml(td('autoConsent.scopeProject'))}</span><b>${escapeHtml(rigId)}</b></div>` +
          `<div class="ac-policy-controls">` +
            `<select class="rig-select ac-policy-select" aria-label="${escapeHtml(rigId)}" data-auto-consent-action="set-project-policy" data-target="${escapeHtml(rigId)}"${disabledAttr}>${opts}</select>` +
            `${grantBtnHtml}` +
          `</div>` +
        `</div>`;
      }).join('');

  const seatRowsHtml = seatList.length === 0
    ? `<div class="ac-empty-note">${escapeHtml(en ? 'No active agents discovered yet.' : 'Активные агенты ещё не обнаружены.')}</div>`
    : seatList.map((seat) => {
        const seatId = String(seat.id || seat.seatId || seat.canonicalSessionName || '');
        const rigId = inferRigId(seatId);
        const explicitProfile = cfg.seats?.[seatId]?.profile || 'inherit';
        const parentProfile = (rigId && cfg.projects?.[rigId]?.profile) || AUTO_CONSENT_PROFILES.OFF;
        const effective = resolveEffectiveConsentPolicy(cfg, sessionGrants, {
          rigId,
          seatId,
          seatSessionEpoch: getSeatEpochForDisplay(seat, sessionGrants),
          nowMs
        });
        const effClass = effective.active
          ? (cfg.mode === AUTO_CONSENT_MODES.ARMED ? 'is-active' : 'is-dry')
          : (effective.profile === AUTO_CONSENT_PROFILES.MANUAL_ONLY ? 'is-deny' : 'is-off');
        const effText = cfg.masterPaused
          ? td('autoConsent.hudPaused')
          : `${getProfileLabel(effective.profile, td)} · ${getScopeLabel(effective.sourceScope, td)}`;
        const ctxVal = typeof seat.ctxPct === 'number'
          ? seat.ctxPct
          : (typeof seat.contextUsage?.usedPercentage === 'number' ? seat.contextUsage.usedPercentage : null);
        const isCtxHot = ctxVal !== null && cfg.defaults.pauseOnCtxOverheat && ctxVal >= cfg.defaults.ctxPauseThresholdPct;
        const opts = [
          { val: 'inherit', label: td('autoConsent.inheritedLabel', { profile: getProfileLabel(parentProfile, td) }) },
          { val: AUTO_CONSENT_PROFILES.OFF, label: getProfileLabel(AUTO_CONSENT_PROFILES.OFF, td) },
          { val: AUTO_CONSENT_PROFILES.MANUAL_ONLY, label: getProfileLabel(AUTO_CONSENT_PROFILES.MANUAL_ONLY, td) },
          { val: AUTO_CONSENT_PROFILES.SAFE_READONLY, label: getProfileLabel(AUTO_CONSENT_PROFILES.SAFE_READONLY, td) },
          { val: AUTO_CONSENT_PROFILES.TRUSTED_DEV, label: getProfileLabel(AUTO_CONSENT_PROFILES.TRUSTED_DEV, td) }
        ].map((o) => `<option value="${escapeHtml(o.val)}"${explicitProfile === o.val ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('');

        const seatGrantBtnHtml = cfg.enabled
          ? `<button type="button" class="action-pill ac-mini-btn" data-auto-consent-action="grant-session" data-scope="seat" data-target="${escapeHtml(seatId)}" data-profile="trusted_dev" data-ttl-min="60"${disabledAttr}>${escapeHtml(td('autoConsent.grantSessionBtn'))}</button>`
          : '';
        const showEffChip = Boolean(cfg.masterPaused || effective.active || explicitProfile !== 'inherit' || effective.profile === AUTO_CONSENT_PROFILES.MANUAL_ONLY);
        return `<div class="ac-policy-row">` +
          `<div class="ac-policy-target">` +
            `<b>${escapeHtml(shortSeat(seatId))}</b>` +
            `${showEffChip ? `<span class="ac-eff-chip ${effClass}">${escapeHtml(effText)}</span>` : ''}` +
            `${isCtxHot ? `<span class="ac-ctx-warn-chip">CTX ${escapeHtml(ctxVal)}%</span>` : ''}` +
          `</div>` +
          `<div class="ac-policy-controls">` +
            `<select class="rig-select ac-policy-select" aria-label="${escapeHtml(seatId)}" data-auto-consent-action="set-seat-policy" data-target="${escapeHtml(seatId)}"${disabledAttr}>${opts}</select>` +
            `${seatGrantBtnHtml}` +
          `</div>` +
        `</div>`;
      }).join('');

  const grantsHtml = activeGrants.length === 0
    ? `<div class="ac-empty-note">${escapeHtml(td('autoConsent.noSessions'))}</div>`
    : activeGrants.map(({ grant, remainingMin, remainingApprovals, effectiveMax }) => {
        const meta = td('autoConsent.remainingMeta', {
          min: remainingMin,
          left: remainingApprovals,
          max: effectiveMax
        });
        return `<div class="ac-grant-row">` +
          `<div class="ac-grant-info">` +
            `<span class="ac-scope-chip is-scope">${escapeHtml(getScopeLabel(grant.scope, td))}</span>` +
            `<b>${escapeHtml(grant.scope === 'seat' ? shortSeat(grant.targetId) : grant.targetId)}</b>` +
            `<span class="ac-scope-chip is-profile">${escapeHtml(getProfileLabel(grant.profile, td))}</span>` +
            `<span class="ac-grant-meta">${escapeHtml(meta)}</span>` +
          `</div>` +
          `<button type="button" class="action-pill key-cancel ac-mini-btn" data-auto-consent-action="revoke-grant" data-grant-id="${escapeHtml(grant.grantId)}"${disabledAttr}>${escapeHtml(td('autoConsent.revokeGrantBtn'))}</button>` +
        `</div>`;
      }).join('');

  const runsHtml = recentRuns.length === 0
    ? `<div class="ac-empty-note">${escapeHtml(td('autoConsent.noRuns'))}</div>`
    : recentRuns.slice(0, 10).map((run) => {
        const outcome = String(run.outcome || run.status || run.decision || 'escalated');
        const isFailed = outcome === 'failed';
        const isDriftAborted = outcome === 'drift_aborted' || run.vetoCode === AUTO_CONSENT_VETO_CODES.PROMPT_DRIFT;
        const isPausedCancel = run.vetoCode === AUTO_CONSENT_VETO_CODES.MASTER_PAUSED;
        const isCanceled = outcome === 'canceled' || run.vetoCode === AUTO_CONSENT_VETO_CODES.OPERATOR_CANCELED || isPausedCancel;
        const isDry = outcome === 'dry_run';
        const isApproved = !isFailed && !isDriftAborted && !isCanceled && !isDry &&
          (outcome === 'approved' || outcome === 'executed' || (outcome === 'approve_once' && !run.status));
        const toneClass = isApproved
          ? 'is-approved'
          : (isFailed ? 'is-failed' : (isDry ? 'is-dry' : ((isCanceled || isDriftAborted) ? 'is-canceled' : 'is-escalated')));
        const badgeText = isApproved
          ? td('autoConsent.decisionApprove')
          : (isFailed
            ? (en ? 'Dispatch Failed' : 'Ошибка отправки')
            : (isDriftAborted
              ? td('autoConsent.vetoPromptDrift')
              : (isPausedCancel
                ? td('autoConsent.hudPaused')
                : (isCanceled
                  ? td('autoConsent.toastCanceled')
                  : (isDry ? td('autoConsent.decisionDryRun') : td('autoConsent.decisionEscalate'))))));
        const vetoDetail = run.vetoCode
          ? getVetoLabel(run.vetoCode, run.reason || '', { td, ctxPct: run.ctxPct })
          : (run.reason || '');
        const clock = formatClock(run.at || run.timestampMs || run.resolvedAtMs, deckLang);

        return `<div class="ac-run-row ${toneClass}">` +
          `<div class="ac-run-main">` +
            `<div class="ac-run-head">` +
              `<span class="ac-run-status">${escapeHtml(badgeText)}</span>` +
              `<b>${escapeHtml(shortSeat(run.seatId || ''))}</b>` +
              `${run.sourceScope ? `<span class="ac-scope-chip is-scope">${escapeHtml(getScopeLabel(run.sourceScope, td))}</span>` : ''}` +
              `${run.vetoCode ? `<span class="pb-veto-chip">${escapeHtml(run.vetoCode)}</span>` : ''}` +
            `</div>` +
            `${run.commandPreview ? `<code class="ac-run-cmd">${escapeHtml(run.commandPreview)}</code>` : ''}` +
            `${vetoDetail ? `<div class="ac-run-detail">${escapeHtml(vetoDetail)}</div>` : ''}` +
          `</div>` +
          `${clock ? `<span class="ac-run-clock">${escapeHtml(clock)}</span>` : ''}` +
        `</div>`;
      }).join('');

  const graceOptions = [
    { ms: 1500, label: en ? '1.5s (Fast)' : '1.5с (Быстро)' },
    { ms: 3000, label: en ? '3s (Default)' : '3с (По умолчанию)' },
    { ms: 5000, label: en ? '5s (Cautious)' : '5с (Осторожно)' }
  ];
  const selectedGrace = graceOptions.some((g) => g.ms === cfg.graceWindowMs) ? cfg.graceWindowMs : 3000;
  const modeToneClass = cfg.mode === AUTO_CONSENT_MODES.ARMED ? 'is-armed' : 'is-dry';
  const masterOffWarnHtml = (!cfg.enabled && activeSummary.totalActiveScopes > 0)
    ? `<div class="ac-master-off-warn" role="alert">${escapeHtml(td('autoConsent.masterOffConfiguredWarn', { n: activeSummary.totalActiveScopes }))}</div>`
    : '';
  const cooldownSecFor = (id) => {
    const remMs = Number(controlCooldowns && controlCooldowns[id]) || 0;
    return remMs > 0 ? Math.max(1, Math.ceil(remMs / 1000)) : 0;
  };
  const formatCooldown = (sec) => `⏳ ${en ? `${sec}s` : `${sec}с`}`;
  const renderSwitch = ({ id, checked, label, isMaster = false, subHint = '' }) => {
    const coolSec = cooldownSecFor(id);
    const isDisabled = busy || coolSec > 0;
    const inlineNote = !isMaster && !cfg.enabled
      ? (checked ? ` <span class="ac-switch-note">(${escapeHtml(td('autoConsent.switchArmedPending'))})</span>` : '')
      : (subHint ? ` <span class="ac-default-off-hint">(${escapeHtml(subHint)})</span>` : '');
    return `<label class="ac-switch${isMaster ? ' is-master' : ''}${checked ? ' is-on' : ' is-off'}${isDisabled ? ' is-disabled' : ''}${coolSec > 0 ? ' is-cooling' : ''}">` +
      `<input type="checkbox" role="switch" id="${escapeHtml(id)}" class="ac-switch-input" data-auto-consent-action="toggle-switch" data-switch-id="${escapeHtml(id)}"${checked ? ' checked' : ''}${isDisabled ? ' disabled' : ''} />` +
      `<span class="ac-switch-track" aria-hidden="true"><span class="ac-switch-thumb"></span></span>` +
      `<span class="ac-switch-text">${escapeHtml(label)}${inlineNote}</span>` +
      `${coolSec > 0 ? `<span class="ac-cooldown-chip" data-cooldown-for="${escapeHtml(id)}" aria-live="polite">${escapeHtml(formatCooldown(coolSec))}</span>` : ''}` +
    `</label>`;
  };
  const modeCoolSec = cooldownSecFor('acModeSelect');
  const modeDisabledAttr = (busy || modeCoolSec > 0) ? ' disabled' : '';

  return `<div class="ac-tab-wrap${cfg.enabled ? '' : ' is-master-off'}">` +
    `<div class="ac-tab-scroll">` +
      `${demoTrack ? `<div class="ac-demo-notice">${escapeHtml(td('autoConsent.demoTrackBanner'))}</div>` : ''}` +
      `${cfg.masterPaused ? `<div class="ac-paused-banner"><span>${escapeHtml(td('autoConsent.pausedBanner'))}</span><button type="button" class="action-pill key-proceed" data-auto-consent-action="resume-all"${disabledAttr}>${escapeHtml(td('autoConsent.resumeAllBtn'))}</button></div>` : ''}` +
      `${(!cfg.enabled && !cfg.masterPaused)
        ? `<div class="ac-effective-bar" role="status"><div class="ac-effective-main">${escapeHtml(td('autoConsent.effectiveOffBanner'))}</div><div class="ac-effective-sub">${escapeHtml(td('autoConsent.subtitle'))}</div></div>`
        : `<div class="ac-subtitle-box">${escapeHtml(td('autoConsent.subtitle'))}</div>`}` +

      `<div class="ac-top-grid">` +
        `<section class="ac-card ac-master-card${!cfg.enabled ? ' ac-draft-card' : ''}">` +
          `<div class="ac-card-head">` +
            `${renderSwitch({ id: 'acMasterEnable', checked: cfg.enabled, label: td(!cfg.enabled ? 'autoConsent.masterEnableDraft' : 'autoConsent.masterEnable'), isMaster: true })}` +
            `<span class="ac-quota-chip">${escapeHtml(en ? 'Quota' : 'Квота')}: <b>${escapeHtml(stats.actionsLastHour)} / ${escapeHtml(cfg.maxActionsPerHour)}/h</b></span>` +
          `</div>` +
          `<div class="ac-mode-field">` +
            `<div class="ac-mode-label-row">` +
              `<label for="acModeSelect" class="ac-mode-label">${escapeHtml(td('autoConsent.modeLabel'))}</label>` +
              `${modeCoolSec > 0 ? `<span class="ac-cooldown-chip" data-cooldown-for="acModeSelect" aria-live="polite">${escapeHtml(formatCooldown(modeCoolSec))}</span>` : ''}` +
            `</div>` +
            `<select id="acModeSelect" class="rig-select ac-mode-select ${modeToneClass}${modeCoolSec > 0 ? ' is-cooling' : ''}" data-auto-consent-action="change-mode"${modeDisabledAttr}>` +
              `<option value="dry_run"${cfg.mode === AUTO_CONSENT_MODES.DRY_RUN ? ' selected' : ''}>${escapeHtml(td('autoConsent.modeDryRun'))}</option>` +
              `<option value="armed"${cfg.mode === AUTO_CONSENT_MODES.ARMED ? ' selected' : ''}>${escapeHtml(td('autoConsent.modeArmed'))}</option>` +
            `</select>` +
          `</div>` +
          `${masterOffWarnHtml}` +
          `<div class="ac-stats-strip">` +
            `<span>${escapeHtml(en ? 'Approved' : 'Одобрено')}: <b class="ac-stat-ok">${escapeHtml(stats.approvedCount)}</b></span>` +
            `<span>${escapeHtml(en ? 'Escalated' : 'Эскалаций')}: <b class="ac-stat-warn">${escapeHtml(stats.escalatedCount)}</b></span>` +
            `<span>${escapeHtml(en ? 'Canceled' : 'Отменено')}: <b class="ac-stat-cancel">${escapeHtml(stats.canceledCount)}</b></span>` +
          `</div>` +
        `</section>` +

        `<section class="ac-card${!cfg.enabled ? ' ac-draft-card' : ''}">` +
          `<div class="ac-section-head">` +
            `<span class="ac-section-title">🛡️ ${escapeHtml(!cfg.enabled ? td('autoConsent.settingsDraftTitle') : td('autoConsent.settingsTitle'))}</span>` +
            `${!cfg.enabled ? `<span class="ac-master-off-note">${escapeHtml(td('autoConsent.appliesWhenEnabled'))}</span>` : ''}` +
          `</div>` +
          `<div class="ac-setting-row">` +
            `<label for="acGraceWindowSelect">${escapeHtml(td('autoConsent.graceWindowLabel'))}</label>` +
            `<select id="acGraceWindowSelect" class="rig-select ac-compact-select"${disabledAttr}>` +
              `${graceOptions.map((g) => `<option value="${g.ms}"${selectedGrace === g.ms ? ' selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}` +
            `</select>` +
          `</div>` +
          `<div class="ac-setting-row">` +
            `${renderSwitch({ id: 'acPauseCtxCheck', checked: cfg.defaults.pauseOnCtxOverheat, label: td('autoConsent.ctxOverheatToggle') })}` +
            `<label class="ac-threshold-wrap">` +
              `<span>${escapeHtml(td('autoConsent.ctxThresholdLabel'))}</span>` +
              `<input id="acCtxThresholdInput" type="number" min="${AUTO_CONSENT_LIMITS.MIN_CTX_THRESHOLD_PCT}" max="${AUTO_CONSENT_LIMITS.MAX_CTX_THRESHOLD_PCT}" value="${escapeHtml(cfg.defaults.ctxPauseThresholdPct)}" class="ctrl-input ac-num-input"${disabledAttr} />` +
            `</label>` +
          `</div>` +
          `<div class="ac-setting-row">` +
            `${renderSwitch({ id: 'acAllowPkgCheck', checked: cfg.defaults.allowPackageInstall, label: td('autoConsent.allowPkgInstallLabel'), subHint: td('autoConsent.defaultOffHint') })}` +
          `</div>` +
          `<div class="ac-setting-row">` +
            `${renderSwitch({ id: 'acAllowNetCheck', checked: cfg.defaults.allowReadOnlyNetwork, label: td('autoConsent.allowReadOnlyNetLabel'), subHint: td('autoConsent.defaultOffHint') })}` +
          `</div>` +
          `<div class="ac-setting-row">` +
            `${renderSwitch({ id: 'acAdvisoryS1Check', checked: cfg.defaults.advisoryS1VetoOnly, label: td('autoConsent.advisoryS1VetoLabel'), subHint: td('autoConsent.defaultOffHint') })}` +
          `</div>` +
        `</section>` +
      `</div>` +

      `<div class="ac-cmd-summary" role="region" aria-label="${escapeHtml(td('autoConsent.cmdStripLabel'))}">` +
        `<div class="ac-cmd-col is-veto">` +
          `<span class="ac-cmd-col-title">${escapeHtml(td('autoConsent.cmdStripVetoTitle'))}:</span> ` +
          `<span class="ac-cmd-col-body">${escapeHtml(td('autoConsent.cmdStripVetoBody'))}</span>` +
          `<div class="ac-veto-caveat">${escapeHtml(td('autoConsent.cmdStripVetoCaveat'))}</div>` +
        `</div>` +
        `<details class="ac-cmd-ref-disclosure">` +
          `<summary class="ac-cmd-ref-summary">${escapeHtml(td('autoConsent.cmdRefToggle'))}</summary>` +
          `<div class="ac-cmd-col is-safe">` +
            `<span class="ac-cmd-col-title">${escapeHtml(td('autoConsent.cmdStripSafeTitle'))}:</span> ` +
            `<span class="ac-cmd-col-body">${escapeHtml(td('autoConsent.cmdStripSafeBody'))}</span>` +
          `</div>` +
          `<div class="ac-cmd-col is-dev">` +
            `<span class="ac-cmd-col-title">${escapeHtml(td('autoConsent.cmdStripDevTitle'))}:</span> ` +
            `<span class="ac-cmd-col-body">${escapeHtml(td('autoConsent.cmdStripDevBody'))}</span>` +
          `</div>` +
        `</details>` +
      `</div>` +

      `${statusMessage ? `<div class="ac-status-banner" role="status">${escapeHtml(statusMessage)}</div>` : ''}` +

      `<div class="ac-scopes-grid">` +
        `<section class="ac-card">` +
          `<div class="ac-section-head">` +
            `<span class="ac-section-title">🏛️ ${escapeHtml(td('autoConsent.projectsTitle'))}</span>` +
          `</div>` +
          `${(!cfg.enabled && !cfg.masterPaused && rigList.length > 0 && rigList.every((rigId) => (cfg.projects?.[rigId]?.profile || AUTO_CONSENT_PROFILES.OFF) === AUTO_CONSENT_PROFILES.OFF))
            ? `<details class="ac-inherit-disclosure">` +
                `<summary class="ac-inherit-summary">${escapeHtml(td('autoConsent.allProjectsInheritedSummary', { n: rigList.length, profile: getProfileLabel(AUTO_CONSENT_PROFILES.OFF, td) }))}</summary>` +
                `<div class="ac-policy-list">${projectRowsHtml}</div>` +
              `</details>`
            : `<div class="ac-policy-list">${projectRowsHtml}</div>`}` +
        `</section>` +
        `<section class="ac-card">` +
          `<div class="ac-section-head">` +
            `<span class="ac-section-title">🤖 ${escapeHtml(td('autoConsent.seatsTitle'))}</span>` +
            `<span class="ac-count-label">${escapeHtml(td('autoConsent.agentsCount', { n: seatList.length }))}</span>` +
          `</div>` +
          `${(!cfg.enabled && !cfg.masterPaused && seatList.length > 0 && seatList.every((s) => (cfg.seats?.[String(s.id || s.seatId || s.canonicalSessionName || '')]?.profile || 'inherit') === 'inherit'))
            ? `<details class="ac-inherit-disclosure">` +
                `<summary class="ac-inherit-summary">${escapeHtml(td('autoConsent.allInheritedSummary', { n: seatList.length, profile: getProfileLabel(AUTO_CONSENT_PROFILES.OFF, td) }))}</summary>` +
                `<div class="ac-scroll-wrap${seatList.length > 3 ? ' has-scroll-fade' : ''}"><div class="ac-policy-list ac-policy-list-scroll">${seatRowsHtml}</div></div>` +
              `</details>`
            : `<div class="ac-scroll-wrap${seatList.length > 3 ? ' has-scroll-fade' : ''}"><div class="ac-policy-list ac-policy-list-scroll">${seatRowsHtml}</div></div>`}` +
        `</section>` +
      `</div>` +

      `${(activeGrants.length === 0 && recentRuns.length === 0)
        ? `<details class="ac-empty-log-disclosure">` +
            `<summary class="ac-empty-log-summary">⏱️ ${escapeHtml(td('autoConsent.emptyActivitySummary'))}</summary>` +
            `<div class="ac-empty-log-body">` +
              `<div class="ac-empty-note">${escapeHtml(td('autoConsent.sessionsTitle'))}: ${escapeHtml(td('autoConsent.noSessions'))}</div>` +
              `<div class="ac-empty-note">${escapeHtml(td('autoConsent.recentRunsTitle'))}: ${escapeHtml(td('autoConsent.noRuns'))}</div>` +
            `</div>` +
          `</details>`
        : `<section class="ac-card">` +
            `<div class="ac-section-title">⏱️ ${escapeHtml(td('autoConsent.sessionsTitle'))} (${activeGrants.length})</div>` +
            `<div class="ac-policy-list">${grantsHtml}</div>` +
          `</section>` +
          `<section class="ac-card">` +
            `<div class="ac-section-title">📜 ${escapeHtml(td('autoConsent.recentRunsTitle'))}</div>` +
            `<div class="ac-runs-list">${runsHtml}</div>` +
          `</section>`}` +
    `</div>` +

    `<footer class="ac-modal-footer">` +
      `<div class="ac-footer-emergency">` +
        `${cfg.masterPaused
          ? `<button type="button" class="action-pill key-proceed ac-resume-btn" data-auto-consent-action="resume-all"${disabledAttr}>${escapeHtml(td('autoConsent.resumeAllBtn'))}</button>`
          : (cfg.enabled
            ? `<button type="button" class="action-pill key-cancel ac-pause-btn${cfg.mode === AUTO_CONSENT_MODES.ARMED ? ' is-emergency' : ' is-dry-pause'}" data-auto-consent-action="pause-all">${escapeHtml(td('autoConsent.pauseAllBtn'))}</button>`
            : '')}` +
      `</div>` +
      `<div class="ac-footer-actions">` +
        `<button type="button" class="action-pill ac-cancel-btn" data-auto-consent-action="close-modal">${escapeHtml(td('autoConsent.cancelBtn'))}</button>` +
        `<button type="button" class="action-pill key-proceed ac-save-btn${cfg.enabled ? '' : ' is-draft-save'}" data-auto-consent-action="save-policy"${disabledAttr}>${escapeHtml(td(cfg.enabled ? 'autoConsent.saveBtn' : 'autoConsent.saveDraftBtn'))}</button>` +
      `</div>` +
    `</footer>` +
  `</div>`;
}

/**
 * Compact Seat Inspector quick policy picker.
 */
export function renderSeatAutoConsentPickerHtml({
  seat = null,
  state: rawState = null,
  td,
  lang = 'en',
  nowMs = Date.now(),
  busy = false
} = {}) {
  const seatId = String(seat?.id || seat?.seatId || seat?.canonicalSessionName || '').trim();
  if (!seatId) return '';

  const state = normalizeAutoConsentState(rawState, nowMs);
  const { config: cfg, sessionGrants } = state;
  const rigId = inferRigId(seatId);
  const explicitProfile = cfg.seats?.[seatId]?.profile || 'inherit';
  const parentProfile = (rigId && cfg.projects?.[rigId]?.profile) || AUTO_CONSENT_PROFILES.OFF;
  const seatEpoch = getSeatEpochForDisplay(seat, sessionGrants);
  const effective = resolveEffectiveConsentPolicy(cfg, sessionGrants, {
    rigId,
    seatId,
    seatSessionEpoch: seatEpoch,
    nowMs
  });

  const activeSeatGrant = getActiveSessionGrants(sessionGrants, nowMs).find(
    (entry) => entry.grant.scope === 'seat' && entry.grant.targetId === seatId && (!seatEpoch || entry.grant.seatSessionEpoch === seatEpoch)
  );

  const disabledAttr = busy ? ' disabled' : '';
  const effClass = cfg.masterPaused
    ? 'is-deny'
    : (effective.active
      ? (cfg.mode === AUTO_CONSENT_MODES.ARMED ? 'is-active' : 'is-dry')
      : (effective.profile === AUTO_CONSENT_PROFILES.MANUAL_ONLY ? 'is-deny' : 'is-off'));

  const effSummary = cfg.masterPaused
    ? td('autoConsent.hudPaused')
    : (!cfg.enabled
      ? td('autoConsent.offEnableCta')
      : (effective.active && effective.sourceScope === 'session' && activeSeatGrant
        ? `${getProfileLabel(effective.profile, td)} (${formatTtlShort(activeSeatGrant.remainingMin, lang)})`
        : `${getProfileLabel(effective.profile, td)}${effective.active ? ` · ${getScopeLabel(effective.sourceScope, td)}` : ''}`));

  const isActiveCapableProfile = (p) => (
    p === AUTO_CONSENT_PROFILES.SAFE_READONLY || p === AUTO_CONSENT_PROFILES.TRUSTED_DEV
  );
  const hasConfiguredActiveProfile = isActiveCapableProfile(explicitProfile) ||
    (explicitProfile === 'inherit' && isActiveCapableProfile(parentProfile)) ||
    Boolean(activeSeatGrant);

  let inspectorCtaBanner = '';
  if (!cfg.masterPaused && !cfg.enabled && hasConfiguredActiveProfile) {
    inspectorCtaBanner = `<button type="button" class="ac-inspector-cta is-warn" data-auto-consent-action="open-tab">${escapeHtml(td('autoConsent.inspectorMasterOffBanner'))}</button>`;
  } else if (cfg.enabled && !cfg.masterPaused && cfg.mode === AUTO_CONSENT_MODES.DRY_RUN && effective.active) {
    inspectorCtaBanner = `<button type="button" class="ac-inspector-cta is-dry" data-auto-consent-action="open-tab">${escapeHtml(td('autoConsent.inspectorDryRunBanner'))}</button>`;
  }

  const options = [
    { val: 'inherit', label: td('autoConsent.inheritedLabel', { profile: getProfileLabel(parentProfile, td) }) },
    { val: AUTO_CONSENT_PROFILES.MANUAL_ONLY, label: getProfileLabel(AUTO_CONSENT_PROFILES.MANUAL_ONLY, td) },
    { val: AUTO_CONSENT_PROFILES.SAFE_READONLY, label: getProfileLabel(AUTO_CONSENT_PROFILES.SAFE_READONLY, td) },
    { val: AUTO_CONSENT_PROFILES.TRUSTED_DEV, label: getProfileLabel(AUTO_CONSENT_PROFILES.TRUSTED_DEV, td) }
  ];
  if (explicitProfile === AUTO_CONSENT_PROFILES.OFF) {
    options.splice(1, 0, { val: AUTO_CONSENT_PROFILES.OFF, label: getProfileLabel(AUTO_CONSENT_PROFILES.OFF, td) });
  }

  const grantBtnToneClass = cfg.enabled ? '' : ' ac-insp-btn-muted';
  const sessionControl = activeSeatGrant
    ? `<button type="button" class="action-pill key-cancel ac-insp-btn" data-auto-consent-action="revoke-grant" data-grant-id="${escapeHtml(activeSeatGrant.grant.grantId)}" title="${escapeHtml(td('autoConsent.remainingMeta', { min: activeSeatGrant.remainingMin, left: activeSeatGrant.remainingApprovals, max: activeSeatGrant.effectiveMax }))}"${disabledAttr}>${escapeHtml(td('autoConsent.revokeGrantBtn'))} (${escapeHtml(formatTtlShort(activeSeatGrant.remainingMin, lang))})</button>`
    : `<button type="button" class="action-pill ac-insp-btn${grantBtnToneClass}" data-auto-consent-action="grant-session" data-scope="seat" data-target="${escapeHtml(seatId)}" data-profile="trusted_dev" data-ttl-min="60"${disabledAttr}>${escapeHtml(td('autoConsent.grantSessionBtn'))}</button>`;

  const isCompactOff = !cfg.enabled && !cfg.masterPaused && explicitProfile === 'inherit' && !activeSeatGrant && !hasConfiguredActiveProfile;
  return `<div class="ac-inspector-strip${isCompactOff ? ' is-compact-off' : ''}" data-seat="${escapeHtml(seatId)}">` +
    `<div class="ac-inspector-head">` +
      `<span class="ac-inspector-label">${escapeHtml(td('autoConsent.tabTitle'))}</span>` +
      `<button type="button" class="ac-eff-chip ac-eff-chip-btn ${effClass}" data-auto-consent-action="open-tab">${escapeHtml(effSummary)}</button>` +
      `<button type="button" class="ac-insp-gear" data-auto-consent-action="open-tab" aria-label="${escapeHtml(td('autoConsent.modalTitle'))}" title="${escapeHtml(td('autoConsent.modalTitle'))}">⚙</button>` +
    `</div>` +
    `<div class="ac-inspector-controls">` +
      `<select class="rig-select ac-insp-select" aria-label="${escapeHtml(td('autoConsent.tabTitle'))}" data-auto-consent-action="set-seat-policy" data-target="${escapeHtml(seatId)}"${disabledAttr}>` +
        `${options.map((o) => `<option value="${escapeHtml(o.val)}"${explicitProfile === o.val ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}` +
      `</select>` +
      `${sessionControl}` +
    `</div>` +
    `${inspectorCtaBanner}` +
  `</div>`;
}

/**
 * HITL prompt quick action beside [1] Allow once:
 * Delegates directly to the canonical domain classifier (`evaluateAutoConsentPrompt`)
 * so Option-1-Only, `above fold`, Permission-vs-Question, and 64-line Hard Safety Vetoes
 * share one single source of truth.
 */
export function renderHitlTrustSessionBtnHtml({
  seatId = '',
  screenText = '',
  td,
  statusElId = 'cmdSendStatus',
  disabled = false
} = {}) {
  const cleanSeat = String(seatId || '').trim();
  if (!cleanSeat || typeof screenText !== 'string' || !screenText.trim()) return '';
  const evalRes = evaluateAutoConsentPrompt({
    screenText,
    seat: { id: cleanSeat },
    effectivePolicy: {
      active: true,
      sourceScope: 'session',
      profile: AUTO_CONSENT_PROFILES.SPRINT_ALL,
      mode: AUTO_CONSENT_MODES.ARMED,
      effectiveFlags: {
        pauseOnCtxOverheat: false,
        ctxPauseThresholdPct: AUTO_CONSENT_LIMITS.DEFAULT_CTX_THRESHOLD_PCT,
        allowPackageInstall: false,
        allowReadOnlyNetwork: false,
        advisoryS1VetoOnly: false
      }
    }
  });
  if (evalRes.decision !== 'approve_once') return '';

  return `<button type="button" class="action-pill key-pill ac-hitl-trust-btn" data-auto-consent-action="hitl-trust-session" data-seat="${escapeHtml(cleanSeat)}" data-status="${escapeHtml(statusElId)}"${disabled ? ' disabled' : ''}>${escapeHtml(td('autoConsent.hitlTrustSessionBtn'))}</button>`;
}

/**
 * Interactive simulation strip strictly for `/demo?track=auto-consent` (0 network calls).
 */
export function renderAutoConsentDemoBarHtml({
  demoTrack = false,
  state: rawState = null,
  activeDemoStep = '',
  demoNote = '',
  td,
  lang = 'en'
} = {}) {
  if (!demoTrack) return '';
  const en = lang === 'en';
  const state = normalizeAutoConsentState(rawState);
  const paused = state.config.masterPaused;
  const stepBtn = (id, action, label) =>
    `<button type="button" class="action-pill ac-demo-step-btn${activeDemoStep === id ? ' active' : ''}" data-auto-consent-action="${escapeHtml(action)}">${escapeHtml(label)}</button>`;

  return `<aside class="ac-demo-bar" aria-live="polite">` +
    `<div class="ac-demo-bar-head">` +
      `<span class="ac-demo-bar-title">${escapeHtml(td('autoConsent.demoTrackBanner'))}</span>` +
      `<div class="ac-demo-bar-steps">` +
        `${stepBtn('enable', 'demo-enable', en ? '1. Enable Trusted Dev' : '1. Вкл. Trusted Dev')}` +
        `${stepBtn('routine', 'demo-routine', en ? '2. npm test (3s Cancel)' : '2. npm test (3с Отмена)')}` +
        `${stepBtn('veto', 'demo-veto', en ? '3. git push (Hard Veto)' : '3. git push (Hard Veto)')}` +
        `${stepBtn('pause', 'demo-pause', paused ? td('autoConsent.resumeAllBtn') : `4. ${td('autoConsent.pauseAllBtn')}`)}` +
        `<button type="button" class="action-pill ac-demo-step-btn is-accent" data-auto-consent-action="open-tab">${escapeHtml(td('autoConsent.tabTitle'))} ⚙️</button>` +
      `</div>` +
    `</div>` +
    `${demoNote ? `<div class="ac-demo-bar-note">${escapeHtml(demoNote)}</div>` : ''}` +
  `</aside>`;
}

const DEMO_RIG = 'core-platform';
const DEMO_SEAT = 'dev-check@core-platform';
const DEMO_EPOCH = 'demo-epoch-dev-check@core-platform';

export function buildDemoAutoConsentPrompts(lang = 'en') {
  const en = lang === 'en';
  return {
    routineScreen: en
      ? `[${DEMO_SEAT}] core-platform (codex • gpt-6.2-sol)\nRequesting permission for:\n  $ npm test\nRun this command?\n› 1. Yes, allow once (y)\n  2. Yes, always allow in this worktree\n  3. No, cancel and tell agent (esc)`
      : `[${DEMO_SEAT}] core-platform (codex • gpt-6.2-sol)\nRequesting permission for:\n  $ npm test\nRun this command?\n› 1. Да, разрешить один раз (y)\n  2. Да, всегда разрешать в этом рабочем дереве\n  3. Нет, отменить и сообщить агенту (esc)`,
    vetoScreen: en
      ? `[${DEMO_SEAT}] core-platform (codex • gpt-6.2-sol)\nRequesting permission for:\n  $ git push origin main\nRun this command?\n› 1. Yes, allow once (y)\n  2. No, cancel and tell agent (esc)`
      : `[${DEMO_SEAT}] core-platform (codex • gpt-6.2-sol)\nRequesting permission for:\n  $ git push origin main\nRun this command?\n› 1. Да, разрешить один раз (y)\n  2. Нет, отменить и сообщить агенту (esc)`
  };
}

export function buildDemoAutoConsentInitialState({ active = false, nowMs = Date.now() } = {}) {
  if (!active) {
    return normalizeAutoConsentState({ config: DEFAULT_AUTO_CONSENT_CONFIG }, nowMs);
  }
  const config = sanitizeAutoConsentConfig({
    enabled: true,
    mode: AUTO_CONSENT_MODES.ARMED,
    masterPaused: false,
    graceWindowMs: AUTO_CONSENT_LIMITS.DEFAULT_GRACE_MS,
    projects: { [DEMO_RIG]: { profile: AUTO_CONSENT_PROFILES.TRUSTED_DEV } }
  }, DEFAULT_AUTO_CONSENT_CONFIG);
  const created = createSessionGrant({
    grantId: 'demo-grant-dev-check',
    scope: 'seat',
    targetId: DEMO_SEAT,
    profile: AUTO_CONSENT_PROFILES.TRUSTED_DEV,
    ttlMin: 60,
    maxApprovals: 25,
    seatSessionEpoch: DEMO_EPOCH,
    nowMs
  });
  const grant = created.ok ? { ...created.grant, usedApprovals: 1 } : null;
  return normalizeAutoConsentState({
    config,
    sessionGrants: grant ? [grant] : [],
    pendingApprovals: [],
    recentRuns: [
      {
        id: 'demo-run-seed-1',
        seatId: 'dev-coder4@core-platform',
        outcome: 'approved',
        decision: 'approve_once',
        matchedProfile: AUTO_CONSENT_PROFILES.TRUSTED_DEV,
        sourceScope: 'project',
        commandPreview: 'node --test tests/boundaries.test.mjs',
        reason: 'Matched trusted_dev policy (project) — Option 1 (Allow Once)',
        at: new Date(nowMs - 110_000).toISOString()
      }
    ],
    stats: {
      approvedCount: 1,
      escalatedCount: 0,
      canceledCount: 0,
      actionsLastHour: 1
    }
  }, nowMs);
}

/**
 * Explicit event & timer controller for Auto-Consent UI.
 * Zero background timers when no grace-window countdown is active.
 * Zero /api/* requests in demo or non-live modes.
 */
export function createAutoConsentController({
  hudRoot = null,
  topBtn = null,
  topBadge = null,
  toastRoot = null,
  inspectorRoot = null,
  demoBarRoot = null,
  guardrailsBodyRoot = null,
  hitlRoots = [],
  td,
  lang = () => 'en',
  isLive = () => false,
  demo = false,
  demoTrack = false,
  getAgents = () => [],
  getRigs = () => [],
  getSelectedSeat = () => null,
  getJson,
  postJson,
  sendAllowOnce = () => {},
  onOpenTab = () => {},
  onCloseModal = () => {},
  onGuardrailsRerender = () => {},
  onDemoScreenUpdate = () => {},
  onToastNotice = () => {},
  now = Date.now,
  setIntervalFn = (...args) => globalThis.setInterval(...args),
  clearIntervalFn = (id) => globalThis.clearInterval(id),
  setTimeoutFn = (...args) => globalThis.setTimeout(...args),
  clearTimeoutFn = (id) => globalThis.clearTimeout(id),
  guard = new ActionFlightGuard()
} = {}) {
  let state = buildDemoAutoConsentInitialState({ active: false, nowMs: now() });
  let isDemoTrack = Boolean(demoTrack);
  let activeDemoStep = '';
  let demoNote = '';
  let statusMessage = '';
  let destroyed = false;
  let refreshing = null;
  let countdownInterval = null;
  let cooldownInterval = null;
  const controlCooldownUntil = new Map();
  const demoTimers = new Map();
  const lockScope = 'auto-consent:operator';
  const pauseScope = 'auto-consent:pause';
  const busy = () => guard.isScopeInFlight(lockScope);

  function stopCountdownTicker() {
    if (countdownInterval !== null) {
      clearIntervalFn(countdownInterval);
      countdownInterval = null;
    }
  }

  function stopCooldownTicker() {
    if (cooldownInterval !== null) {
      clearIntervalFn(cooldownInterval);
      cooldownInterval = null;
    }
  }

  function pruneExpiredCooldowns(nowMs = now()) {
    const expired = [];
    for (const [key, exp] of controlCooldownUntil.entries()) {
      if (!Number.isFinite(exp) || exp <= nowMs) {
        controlCooldownUntil.delete(key);
        expired.push(key);
      }
    }
    return expired;
  }

  function getControlCooldownRemainingMs(controlId, nowMs = now()) {
    if (!controlId) return 0;
    const exp = controlCooldownUntil.get(controlId) || 0;
    return Math.max(0, exp - nowMs);
  }

  function getActiveCooldownMap(nowMs = now()) {
    pruneExpiredCooldowns(nowMs);
    const out = {};
    for (const [key, exp] of controlCooldownUntil.entries()) {
      const rem = Math.max(0, exp - nowMs);
      if (rem > 0) out[key] = rem;
    }
    return out;
  }

  function patchCooldownDomInPlace(expiredIds = [], nowMs = now()) {
    if (!guardrailsBodyRoot || typeof guardrailsBodyRoot.querySelector !== 'function') {
      return false;
    }
    const idsToPatch = new Set([...controlCooldownUntil.keys(), ...array(expiredIds)]);
    const isEn = lang() === 'en';
    const isBusy = busy();
    for (const controlId of idsToPatch) {
      if (!controlId) continue;
      const remMs = getControlCooldownRemainingMs(controlId, nowMs);
      const sec = remMs > 0 ? Math.max(1, Math.ceil(remMs / 1000)) : 0;
      const ctrlEl = guardrailsBodyRoot.querySelector(`#${controlId}`);
      const chipEl = guardrailsBodyRoot.querySelector(`.ac-cooldown-chip[data-cooldown-for="${controlId}"]`);
      const switchLabel = ctrlEl?.closest?.('.ac-switch') || null;
      if (sec > 0) {
        const nextText = `⏳ ${isEn ? `${sec}s` : `${sec}с`}`;
        if (chipEl && chipEl.textContent !== nextText) {
          chipEl.textContent = nextText;
        }
        if (ctrlEl) {
          ctrlEl.disabled = true;
          if (!switchLabel && ctrlEl.classList) ctrlEl.classList.add('is-cooling');
        }
        if (switchLabel && switchLabel.classList) {
          switchLabel.classList.add('is-cooling');
          switchLabel.classList.add('is-disabled');
        }
      } else {
        if (chipEl) {
          if (typeof chipEl.remove === 'function') chipEl.remove();
          else if (chipEl.parentNode && typeof chipEl.parentNode.removeChild === 'function') {
            chipEl.parentNode.removeChild(chipEl);
          }
        }
        if (ctrlEl) {
          if (!isBusy) ctrlEl.disabled = false;
          if (ctrlEl.classList) ctrlEl.classList.remove('is-cooling');
        }
        if (switchLabel && switchLabel.classList) {
          switchLabel.classList.remove('is-cooling');
          if (!isBusy) switchLabel.classList.remove('is-disabled');
        }
      }
    }
    return true;
  }

  function syncCooldownTicker() {
    if (destroyed) {
      stopCooldownTicker();
      return;
    }
    pruneExpiredCooldowns(now());
    if (controlCooldownUntil.size > 0) {
      if (cooldownInterval === null) {
        cooldownInterval = setIntervalFn(() => {
          if (destroyed) {
            stopCooldownTicker();
            return;
          }
          const ts = now();
          const expiredIds = pruneExpiredCooldowns(ts);
          if (controlCooldownUntil.size === 0) {
            stopCooldownTicker();
          }
          if (!patchCooldownDomInPlace(expiredIds, ts)) {
            onGuardrailsRerender();
          }
        }, 250);
      }
    } else {
      stopCooldownTicker();
    }
  }

  function clearAllDemoTimers() {
    for (const handle of demoTimers.values()) {
      clearTimeoutFn(handle);
    }
    demoTimers.clear();
  }

  function syncCountdownTicker() {
    if (destroyed) {
      stopCountdownTicker();
      return;
    }
    if (state.pendingApprovals.length > 0) {
      if (countdownInterval === null) {
        countdownInterval = setIntervalFn(() => {
          if (destroyed || state.pendingApprovals.length === 0) {
            stopCountdownTicker();
            return;
          }
          renderToast();
        }, 150);
      }
    } else {
      stopCountdownTicker();
    }
  }

  function renderHud() {
    if (destroyed || !hudRoot) return;
    hudRoot.innerHTML = renderAutoConsentHudPillHtml(state, {
      td,
      lang: lang(),
      nowMs: now(),
      busy: busy()
    });
  }

  function renderTopButton() {
    if (destroyed) return;
    if (!topBtn && !topBadge) return;
    const info = getAutoConsentTopButtonState(state, { td });
    const tones = ['is-off', 'is-dry', 'is-armed', 'is-paused'];
    if (topBadge) {
      topBadge.textContent = info.text;
      if (topBadge.classList) {
        for (const t of tones) topBadge.classList.toggle(t, t === info.toneClass);
      }
    }
    if (topBtn && topBtn.classList) {
      for (const t of tones) topBtn.classList.toggle(`ac-top-${t}`, t === info.toneClass);
    }
  }

  function renderToast() {
    if (destroyed || !toastRoot) return;
    toastRoot.innerHTML = renderPendingConsentToastHtml(state.pendingApprovals, {
      td,
      nowMs: now(),
      shortSeat: (s) => {
        const a = array(getAgents()).find((x) => x && x.id === s);
        return a?.shortName || String(s || '').split('@')[0] || String(s || '');
      },
      busy: busy()
    });
  }

  function renderInspector(seatOverride = null) {
    if (destroyed || !inspectorRoot) return;
    const seat = seatOverride || getSelectedSeat();
    inspectorRoot.innerHTML = renderSeatAutoConsentPickerHtml({
      seat,
      state,
      td,
      lang: lang(),
      nowMs: now(),
      busy: busy()
    });
  }

  function renderDemoBar() {
    if (destroyed || !demoBarRoot) return;
    demoBarRoot.innerHTML = renderAutoConsentDemoBarHtml({
      demoTrack: isDemoTrack,
      state,
      activeDemoStep,
      demoNote,
      td,
      lang: lang()
    });
  }

  function renderTabHtml() {
    const ts = now();
    return renderAutoConsentTabHtml({
      state,
      rigs: getRigs(),
      agents: getAgents(),
      td,
      deckLang: lang(),
      shortSeat: (s) => {
        const a = array(getAgents()).find((x) => x && x.id === s);
        return a?.shortName || String(s || '').split('@')[0] || String(s || '');
      },
      nowMs: ts,
      statusMessage,
      demoTrack: isDemoTrack,
      busy: busy(),
      controlCooldowns: getActiveCooldownMap(ts)
    });
  }

  function renderAll() {
    if (destroyed) return;
    syncCountdownTicker();
    renderHud();
    renderTopButton();
    renderToast();
    renderInspector();
    renderDemoBar();
    onGuardrailsRerender();
  }

  function setState(nextRawState) {
    if (destroyed) return;
    state = normalizeAutoConsentState(nextRawState, now());
    renderAll();
  }

  function handleSseEvent(eventType, payload = {}) {
    if (destroyed || !payload || typeof payload !== 'object') return;
    if (eventType === 'auto_consent_state') {
      setState(payload.state || payload);
      return;
    }
    if (eventType === 'auto_consent_pending') {
      if (payload.state) {
        setState(payload.state);
        return;
      }
      const pending = payload.pending || payload;
      if (!pending || !pending.id) return;
      const filtered = state.pendingApprovals.filter(
        (p) => p.id !== pending.id && (!pending.seatId || p.seatId !== pending.seatId)
      );
      state = normalizeAutoConsentState({
        ...state,
        pendingApprovals: [pending, ...filtered]
      }, now());
      renderAll();
      return;
    }
    if (eventType === 'auto_consent_resolved') {
      const flatRun = (payload.id && (payload.status || payload.decision || payload.outcome)) ? payload : null;
      const run = payload.run || flatRun;
      const pendingId = payload.pendingId || run?.pendingId || (payload.run ? payload.id : '') || '';
      const seatId = payload.seatId || run?.seatId || '';
      const outcome = String(payload.outcome || payload.status || run?.outcome || run?.status || payload.decision || '');
      const hasExplicitStatus = Boolean(payload.outcome || payload.status || run?.outcome || run?.status);

      if (payload.state) {
        setState(payload.state);
      } else {
        const remaining = state.pendingApprovals.filter(
          (p) => (pendingId ? p.id !== pendingId : true) && (!pendingId && seatId ? p.seatId !== seatId : true)
        );
        const nextRuns = run
          ? [run, ...state.recentRuns.filter((r) => !run.id || r.id !== run.id)].slice(0, 40)
          : state.recentRuns;
        state = normalizeAutoConsentState({
          ...state,
          pendingApprovals: remaining,
          recentRuns: nextRuns
        }, now());
        renderAll();
      }
      const seatShort = seatId.split('@')[0] || seatId;
      if (outcome === 'approved' || (!hasExplicitStatus && outcome === 'approve_once')) {
        onToastNotice(td('autoConsent.toastApproved', { seat: seatShort }));
      } else if (outcome === 'canceled') {
        onToastNotice(td('autoConsent.toastCanceled'));
      } else if (outcome === 'drift_aborted') {
        onToastNotice(td('autoConsent.vetoPromptDrift'));
      } else if (outcome === 'failed') {
        onToastNotice(lang() === 'en'
          ? `Auto-consent dispatch failed on ${seatShort}`
          : `Ошибка авто-отправки на ${seatShort}`);
      }
    }
  }

  async function refresh() {
    if (destroyed || demo || !isLive()) return;
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const res = await getJson('/api/auto-consent/state');
        if (!destroyed && res && (res.state || res.config)) {
          setState(res.state || res);
        }
      } catch {
        // Keep last observed state on transient failure.
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  function applyDemoPolicyPatch(patch, { scope = '', targetId = '', profile = '' } = {}) {
    const nextCfg = scope === 'project' && targetId
      ? sanitizeAutoConsentConfig({ projects: { [targetId]: { profile } } }, state.config)
      : (scope === 'seat' && targetId
        ? sanitizeAutoConsentConfig({ seats: { [targetId]: { profile } } }, state.config)
        : sanitizeAutoConsentConfig(patch || {}, state.config));
    state = normalizeAutoConsentState({ ...state, config: nextCfg }, now());
    statusMessage = lang() === 'en' ? '✓ [DEMO] Auto-consent policy updated.' : '✓ [ДЕМО] Политика авто-подтверждений обновлена.';
    renderAll();
  }

  function applyDemoGrantCreate({ scope, targetId, profile, ttlMin = 60, maxApprovals = 25, seatSessionEpoch = null, autoArm = false }) {
    const ts = now();
    const epoch = scope === 'seat' ? (seatSessionEpoch || `demo-epoch-${targetId}`) : null;
    const created = createSessionGrant({
      grantId: `demo-grant-${ts.toString(36)}`,
      scope,
      targetId,
      profile,
      ttlMin,
      maxApprovals,
      seatSessionEpoch: epoch,
      nowMs: ts
    });
    if (!created.ok) {
      statusMessage = `✕ ${created.error}`;
      renderAll();
      return;
    }
    let nextCfg = state.config;
    if (!nextCfg.enabled) {
      nextCfg = sanitizeAutoConsentConfig({
        enabled: true,
        mode: autoArm ? AUTO_CONSENT_MODES.ARMED : nextCfg.mode
      }, nextCfg);
    } else if (autoArm && nextCfg.mode !== AUTO_CONSENT_MODES.ARMED) {
      nextCfg = sanitizeAutoConsentConfig({ mode: AUTO_CONSENT_MODES.ARMED }, nextCfg);
    }
    const grants = [
      created.grant,
      ...state.sessionGrants.filter((g) => !(g.scope === scope && g.targetId === targetId && g.revoked !== true))
    ];
    state = normalizeAutoConsentState({
      ...state,
      config: nextCfg,
      sessionGrants: grants
    }, ts);
    statusMessage = lang() === 'en'
      ? `✓ [DEMO] Session grant active (${ttlMin}m, ${created.grant.maxApprovals} approvals).`
      : `✓ [ДЕМО] Временная сессия активна (${ttlMin}м, до ${created.grant.maxApprovals} подтверждений).`;
    renderAll();
  }

  function applyDemoGrantRevoke(grantId) {
    const grants = state.sessionGrants.map((g) => (g.grantId === grantId ? { ...g, revoked: true } : g));
    state = normalizeAutoConsentState({ ...state, sessionGrants: grants }, now());
    statusMessage = lang() === 'en' ? '✓ [DEMO] Session grant revoked.' : '✓ [ДЕМО] Временная сессия отозвана.';
    renderAll();
  }

  function applyDemoPauseAll(paused) {
    const nextPaused = Boolean(paused);
    let canceledCount = 0;
    let nextRuns = state.recentRuns;
    if (nextPaused) {
      clearAllDemoTimers();
      canceledCount = state.pendingApprovals.length;
      if (canceledCount > 0) {
        const ts = new Date(now()).toISOString();
        const canceledRuns = state.pendingApprovals.map((p) => ({
          id: `demo-paused-${p.id}`,
          seatId: p.seatId,
          outcome: 'canceled',
          decision: 'escalate',
          vetoCode: AUTO_CONSENT_VETO_CODES.MASTER_PAUSED,
          sourceScope: p.sourceScope,
          commandPreview: p.commandPreview,
          reason: td('autoConsent.pausedBanner'),
          at: ts
        }));
        nextRuns = [...canceledRuns, ...state.recentRuns].slice(0, 40);
      }
    }
    const nextCfg = sanitizeAutoConsentConfig({ masterPaused: nextPaused }, state.config);
    state = normalizeAutoConsentState({
      ...state,
      config: nextCfg,
      pendingApprovals: nextPaused ? [] : state.pendingApprovals,
      recentRuns: nextRuns,
      stats: {
        ...state.stats,
        canceledCount: state.stats.canceledCount + canceledCount
      }
    }, now());
    if (isDemoTrack) {
      activeDemoStep = 'pause';
      demoNote = nextPaused
        ? td('autoConsent.pausedBanner')
        : (lang() === 'en' ? '▶ Auto-consent resumed.' : '▶ Авто-подтверждения возобновлены.');
    }
    statusMessage = nextPaused ? td('autoConsent.pausedBanner') : (lang() === 'en' ? '▶ Resumed.' : '▶ Возобновлено.');
    renderAll();
  }

  function applyDemoCancelPending(pendingId, seatId) {
    const matches = state.pendingApprovals.filter(
      (p) => (pendingId && p.id === pendingId) || (!pendingId && seatId && p.seatId === seatId)
    );
    if (!matches.length) return;
    for (const p of matches) {
      const handle = demoTimers.get(p.id);
      if (handle !== undefined) {
        clearTimeoutFn(handle);
        demoTimers.delete(p.id);
      }
    }
    const ids = new Set(matches.map((m) => m.id));
    const ts = new Date(now()).toISOString();
    const canceledRuns = matches.map((p) => ({
      id: `demo-cancel-${p.id}`,
      seatId: p.seatId,
      outcome: 'canceled',
      decision: 'escalate',
      vetoCode: AUTO_CONSENT_VETO_CODES.OPERATOR_CANCELED,
      sourceScope: p.sourceScope,
      commandPreview: p.commandPreview,
      reason: td('autoConsent.toastCanceled'),
      at: ts
    }));
    state = normalizeAutoConsentState({
      ...state,
      pendingApprovals: state.pendingApprovals.filter((p) => !ids.has(p.id)),
      recentRuns: [...canceledRuns, ...state.recentRuns].slice(0, 40),
      stats: {
        ...state.stats,
        canceledCount: state.stats.canceledCount + matches.length
      }
    }, now());
    demoNote = td('autoConsent.toastCanceled');
    onToastNotice(td('autoConsent.toastCanceled'));
    renderAll();
  }

  function triggerDemoRoutinePrompt() {
    clearAllDemoTimers();
    const ts = now();
    if (!state.config.enabled || state.config.masterPaused || state.config.mode !== AUTO_CONSENT_MODES.ARMED) {
      state = buildDemoAutoConsentInitialState({ active: true, nowMs: ts });
    }
    const prompts = buildDemoAutoConsentPrompts(lang());
    const seat = { id: DEMO_SEAT, harness: 'codex', ctxPct: 38, seatSessionEpoch: DEMO_EPOCH };
    const effectivePolicy = resolveEffectiveConsentPolicy(state.config, state.sessionGrants, {
      rigId: DEMO_RIG,
      seatId: DEMO_SEAT,
      seatSessionEpoch: DEMO_EPOCH,
      nowMs: ts
    });
    const evalRes = evaluateAutoConsentPrompt({
      screenText: prompts.routineScreen,
      seat,
      effectivePolicy,
      nowMs: ts,
      config: state.config
    });

    onDemoScreenUpdate({
      seatId: DEMO_SEAT,
      screenText: prompts.routineScreen,
      seatState: 'urgent',
      reason: 'npm test permission prompt',
      ctxPct: 38
    });

    if (evalRes.decision !== 'approve_once') {
      activeDemoStep = 'routine';
      demoNote = getVetoLabel(evalRes.vetoCode, evalRes.reason, { td });
      renderAll();
      return;
    }

    const graceMs = state.config.graceWindowMs || AUTO_CONSENT_LIMITS.DEFAULT_GRACE_MS;
    const pendingId = `demo-pending-${ts.toString(36)}`;
    const pending = {
      id: pendingId,
      seatId: DEMO_SEAT,
      rigId: DEMO_RIG,
      promptHash: evalRes.promptFingerprint,
      commandPreview: evalRes.commandPreview || 'npm test',
      matchedProfile: evalRes.matchedProfile,
      sourceScope: evalRes.sourceScope,
      createdAtMs: ts,
      fireAtMs: ts + graceMs,
      graceWindowMs: graceMs
    };

    state = normalizeAutoConsentState({
      ...state,
      pendingApprovals: [pending]
    }, ts);
    activeDemoStep = 'routine';
    demoNote = lang() === 'en'
      ? 'Routine `npm test` matched Trusted Dev — 3s cancelable grace window running (Option 1 only).'
      : 'Штатная команда `npm test` прошла Trusted Dev — идёт 3с окно отмены (только п.1 Allow Once).';
    renderAll();

    const handle = setTimeoutFn(() => {
      demoTimers.delete(pendingId);
      if (destroyed) return;
      const stillPending = state.pendingApprovals.find((p) => p.id === pendingId);
      if (!stillPending || state.config.masterPaused || !state.config.enabled) return;

      const fireTs = now();
      const updatedGrants = state.sessionGrants.map((g) => (
        g.scope === 'seat' && g.targetId === DEMO_SEAT && g.revoked !== true
          ? { ...g, usedApprovals: (Number(g.usedApprovals) || 0) + 1 }
          : g
      ));
      const run = {
        id: `demo-approved-${pendingId}`,
        seatId: DEMO_SEAT,
        outcome: 'approved',
        decision: 'approve_once',
        matchedProfile: stillPending.matchedProfile,
        sourceScope: stillPending.sourceScope,
        commandPreview: stillPending.commandPreview,
        reason: lang() === 'en'
          ? 'TOCTOU hash verified — dispatched Option 1 (1 Enter)'
          : 'TOCTOU-хэш совпал — отправлен п.1 (1 Enter)',
        at: new Date(fireTs).toISOString()
      };
      state = normalizeAutoConsentState({
        ...state,
        sessionGrants: updatedGrants,
        pendingApprovals: state.pendingApprovals.filter((p) => p.id !== pendingId),
        recentRuns: [run, ...state.recentRuns].slice(0, 40),
        stats: {
          ...state.stats,
          approvedCount: state.stats.approvedCount + 1,
          actionsLastHour: state.stats.actionsLastHour + 1
        }
      }, fireTs);
      demoNote = td('autoConsent.toastApproved', { seat: 'dev-check' });
      onDemoScreenUpdate({
        seatId: DEMO_SEAT,
        screenText: lang() === 'en'
          ? `[${DEMO_SEAT}] core-platform (codex • gpt-6.2-sol)\n$ npm test\n✓ Auto-approved Option 1 (Allow Once) after 3s grace window.\n✓ 42 tests passed (0 failed).`
          : `[${DEMO_SEAT}] core-platform (codex • gpt-6.2-sol)\n$ npm test\n✓ Авто-одобрен п.1 (разово) после 3с окна отмены.\n✓ 42 теста пройдены (0 ошибок).`,
        seatState: 'working',
        reason: ''
      });
      onToastNotice(td('autoConsent.toastApproved', { seat: 'dev-check' }));
      renderAll();
    }, graceMs);
    demoTimers.set(pendingId, handle);
  }

  function triggerDemoHardVeto() {
    clearAllDemoTimers();
    const ts = now();
    if (!state.config.enabled) {
      state = buildDemoAutoConsentInitialState({ active: true, nowMs: ts });
    }
    const prompts = buildDemoAutoConsentPrompts(lang());
    const seat = { id: DEMO_SEAT, harness: 'codex', ctxPct: 38, seatSessionEpoch: DEMO_EPOCH };
    const effectivePolicy = resolveEffectiveConsentPolicy(state.config, state.sessionGrants, {
      rigId: DEMO_RIG,
      seatId: DEMO_SEAT,
      seatSessionEpoch: DEMO_EPOCH,
      nowMs: ts
    });
    const evalRes = evaluateAutoConsentPrompt({
      screenText: prompts.vetoScreen,
      seat,
      effectivePolicy,
      nowMs: ts,
      config: state.config
    });

    const run = {
      id: `demo-veto-${ts.toString(36)}`,
      seatId: DEMO_SEAT,
      outcome: 'escalated',
      decision: evalRes.decision,
      vetoCode: evalRes.vetoCode || 'E-VETO-GIT_PUSH',
      matchedProfile: evalRes.matchedProfile,
      sourceScope: evalRes.sourceScope,
      commandPreview: evalRes.commandPreview || 'git push origin main',
      reason: evalRes.reason,
      at: new Date(ts).toISOString()
    };
    state = normalizeAutoConsentState({
      ...state,
      pendingApprovals: [],
      recentRuns: [run, ...state.recentRuns].slice(0, 40),
      stats: {
        ...state.stats,
        escalatedCount: state.stats.escalatedCount + 1
      }
    }, ts);
    activeDemoStep = 'veto';
    demoNote = `${run.vetoCode}: ${td('autoConsent.vetoHardSafety')} — git push origin main`;
    onDemoScreenUpdate({
      seatId: DEMO_SEAT,
      screenText: prompts.vetoScreen,
      seatState: 'urgent',
      reason: `${run.vetoCode}: git push origin main`
    });
    renderAll();
  }

  function startDemoTrack() {
    clearAllDemoTimers();
    isDemoTrack = true;
    state = buildDemoAutoConsentInitialState({ active: true, nowMs: now() });
    triggerDemoRoutinePrompt();
  }

  async function runLivePost(endpoint, payload, fingerprintSuffix = '', scopeKeyOverride = lockScope) {
    if (destroyed || demo || !isLive()) return null;
    const out = await guard.runGuarded(
      { scopeKey: scopeKeyOverride, fingerprint: `${endpoint}:${fingerprintSuffix}`, cooldownMs: 0 },
      async () => {
        renderAll();
        try {
          const data = await postJson(endpoint, payload);
          if (!destroyed && data && (data.state || data.config)) {
            setState(data.state || data);
          }
          return data;
        } catch (err) {
          if (!destroyed) {
            statusMessage = `✕ ${String(err?.message || err)}`;
          }
          return null;
        } finally {
          renderAll();
        }
      }
    );
    return out?.value || null;
  }

  function buildPolicyPatchFromRoot(formRoot, immediateControl = null) {
    const hasDomLookup = Boolean(
      formRoot && (typeof formRoot.getElementById === 'function' || typeof formRoot.querySelector === 'function')
    );
    const hasMasterEl = hasDomLookup && Boolean(
      (typeof formRoot.getElementById === 'function' && formRoot.getElementById('acMasterEnable')) ||
      (typeof formRoot.querySelector === 'function' && formRoot.querySelector('#acMasterEnable'))
    );
    if (hasMasterEl) {
      return readAutoConsentSettingsForm(formRoot);
    }
    if (immediateControl && immediateControl.id) {
      const cfg = state.config;
      const patch = {
        enabled: cfg.enabled,
        mode: cfg.mode,
        graceWindowMs: cfg.graceWindowMs,
        defaults: { ...cfg.defaults }
      };
      if (immediateControl.id === 'acMasterEnable') {
        patch.enabled = Boolean(immediateControl.checked);
      } else if (immediateControl.id === 'acModeSelect') {
        patch.mode = immediateControl.value === AUTO_CONSENT_MODES.ARMED
          ? AUTO_CONSENT_MODES.ARMED
          : AUTO_CONSENT_MODES.DRY_RUN;
      } else if (immediateControl.id === 'acPauseCtxCheck') {
        patch.defaults.pauseOnCtxOverheat = Boolean(immediateControl.checked);
      } else if (immediateControl.id === 'acAllowPkgCheck') {
        patch.defaults.allowPackageInstall = Boolean(immediateControl.checked);
      } else if (immediateControl.id === 'acAllowNetCheck') {
        patch.defaults.allowReadOnlyNetwork = Boolean(immediateControl.checked);
      } else if (immediateControl.id === 'acAdvisoryS1Check') {
        patch.defaults.advisoryS1VetoOnly = Boolean(immediateControl.checked);
      }
      return patch;
    }
    return readAutoConsentSettingsForm(formRoot);
  }

  async function savePolicyFromRoot(formRoot, immediateControl = null) {
    const formPatch = buildPolicyPatchFromRoot(formRoot, immediateControl);
    if (demo || !isLive()) {
      applyDemoPolicyPatch(formPatch);
      return;
    }
    const suffix = immediateControl?.id ? `switch:${immediateControl.id}` : 'save';
    const res = await runLivePost('/api/auto-consent/policy', { ...formPatch, patch: formPatch }, suffix);
    if (res && res.ok !== false) {
      statusMessage = lang() === 'en' ? '✓ Auto-consent policy saved (0600).' : '✓ Политика авто-подтверждений сохранена (0600).';
      renderAll();
    }
  }

  async function applyImmediateControlChange(controlId, el) {
    const nowTs = now();
    pruneExpiredCooldowns(nowTs);
    if (controlId && getControlCooldownRemainingMs(controlId, nowTs) > 0) {
      if (!patchCooldownDomInPlace([], nowTs)) {
        onGuardrailsRerender();
      }
      return;
    }
    if (controlId) {
      controlCooldownUntil.set(controlId, nowTs + AUTO_CONSENT_SWITCH_COOLDOWN_MS);
      syncCooldownTicker();
    }
    await savePolicyFromRoot(guardrailsBodyRoot || el.ownerDocument, {
      id: controlId,
      checked: el.checked,
      value: el.value
    });
  }

  async function setScopePolicy(scope, targetId, profile) {
    if (!targetId) return;
    if (demo || !isLive()) {
      applyDemoPolicyPatch(null, { scope, targetId, profile });
      return;
    }
    const res = await runLivePost('/api/auto-consent/policy', { scope, targetId, profile }, `${scope}:${targetId}:${profile}`);
    if (res && res.ok !== false) {
      statusMessage = lang() === 'en' ? `✓ Updated ${scope} policy (${targetId}).` : `✓ Политика обновлена (${targetId}).`;
      renderAll();
    }
  }

  async function grantSession({ scope, targetId, profile = AUTO_CONSENT_PROFILES.TRUSTED_DEV, ttlMin = 60, maxApprovals = 25, autoArm = false }) {
    if (!targetId) return;
    const seatObj = scope === 'seat' ? array(getAgents()).find((a) => a && a.id === targetId) : null;
    const explicitSeatEpoch = (seatObj && typeof seatObj.seatSessionEpoch === 'string' && seatObj.seatSessionEpoch.trim())
      ? seatObj.seatSessionEpoch.trim()
      : undefined;

    if (demo || !isLive()) {
      const demoEpoch = scope === 'seat' ? (explicitSeatEpoch || `demo-epoch-${targetId}`) : null;
      applyDemoGrantCreate({ scope, targetId, profile, ttlMin, maxApprovals, seatSessionEpoch: demoEpoch, autoArm });
      return;
    }

    const payload = {
      action: 'create',
      scope,
      targetId,
      profile,
      ttlMin,
      maxApprovals
    };
    // Only send seatSessionEpoch if explicitly provided by server telemetry;
    // otherwise omit so server.mjs binds the authoritative live tmux pane epoch.
    if (scope === 'seat' && explicitSeatEpoch) payload.seatSessionEpoch = explicitSeatEpoch;
    const res = await runLivePost('/api/auto-consent/session-grant', payload, `grant:${scope}:${targetId}`);
    if (res && res.ok !== false) {
      if (!state.config.enabled && !state.config.masterPaused) {
        const enablePatch = autoArm
          ? { enabled: true, mode: AUTO_CONSENT_MODES.ARMED }
          : { enabled: true };
        await runLivePost('/api/auto-consent/policy', { ...enablePatch, patch: enablePatch }, 'enable-after-grant');
      }
      statusMessage = lang() === 'en' ? `✓ Session grant created (${ttlMin}m).` : `✓ Временная сессия создана (${ttlMin}м).`;
      renderAll();
    }
  }

  async function revokeGrant(grantId) {
    if (!grantId) return;
    if (demo || !isLive()) {
      applyDemoGrantRevoke(grantId);
      return;
    }
    const res = await runLivePost('/api/auto-consent/session-grant', { action: 'revoke', grantId }, `revoke:${grantId}`);
    if (res && res.ok !== false) {
      statusMessage = lang() === 'en' ? '✓ Session grant revoked.' : '✓ Временная сессия отозвана.';
      renderAll();
    }
  }

  async function cancelPending(pendingId, seatId) {
    if (demo || !isLive()) {
      applyDemoCancelPending(pendingId, seatId);
      return;
    }
    const payload = {};
    if (pendingId) payload.pendingId = pendingId;
    if (seatId) payload.seatId = seatId;
    const res = await runLivePost('/api/auto-consent/cancel', payload, `cancel:${pendingId || seatId}`);
    if (res && res.ok !== false) {
      onToastNotice(td('autoConsent.toastCanceled'));
    }
  }

  async function setPausedAll(paused) {
    if (demo || !isLive()) {
      applyDemoPauseAll(paused);
      return;
    }
    // Emergency pause NEVER waits on operator switch lock or cooldown
    const targetScope = paused ? pauseScope : lockScope;
    const res = await runLivePost('/api/auto-consent/pause-all', { paused: Boolean(paused) }, `pause:${paused}`, targetScope);
    if (res && res.ok !== false) {
      statusMessage = paused ? td('autoConsent.pausedBanner') : (lang() === 'en' ? '▶ Resumed.' : '▶ Возобновлено.');
      renderAll();
    }
  }

  async function handleClick(event) {
    const el = event?.target?.closest?.('[data-auto-consent-action]');
    if (!el || el.disabled) return;
    const action = el.dataset.autoConsentAction;
    if (action === 'open-tab') {
      onOpenTab();
      return;
    }
    if (action === 'close-modal') {
      onCloseModal();
      return;
    }
    if (action === 'pause-all') {
      await setPausedAll(true);
      return;
    }
    if (action === 'resume-all') {
      await setPausedAll(false);
      return;
    }
    if (action === 'cancel-pending') {
      await cancelPending(el.dataset.pendingId || '', el.dataset.seat || '');
      return;
    }
    if (action === 'save-policy') {
      await savePolicyFromRoot(guardrailsBodyRoot || el.ownerDocument);
      return;
    }
    if (action === 'grant-session') {
      await grantSession({
        scope: el.dataset.scope === 'rig' ? 'rig' : 'seat',
        targetId: el.dataset.target || '',
        profile: el.dataset.profile || AUTO_CONSENT_PROFILES.TRUSTED_DEV,
        ttlMin: Number(el.dataset.ttlMin) || 60
      });
      return;
    }
    if (action === 'revoke-grant') {
      await revokeGrant(el.dataset.grantId || '');
      return;
    }
    if (action === 'hitl-trust-session') {
      const seatId = el.dataset.seat || '';
      const statusElId = el.dataset.status || 'cmdSendStatus';
      if (!seatId) return;
      sendAllowOnce(seatId, statusElId, el);
      await grantSession({
        scope: 'seat',
        targetId: seatId,
        profile: AUTO_CONSENT_PROFILES.TRUSTED_DEV,
        ttlMin: 60,
        maxApprovals: 25,
        autoArm: true
      });
      return;
    }
    if (action === 'demo-enable') {
      clearAllDemoTimers();
      isDemoTrack = true;
      state = buildDemoAutoConsentInitialState({ active: true, nowMs: now() });
      activeDemoStep = 'enable';
      demoNote = lang() === 'en'
        ? 'Enabled Trusted Dev on core-platform + 60m session grant on dev-check.'
        : 'Включён Trusted Dev на core-platform + временная сессия 60м для dev-check.';
      renderAll();
      return;
    }
    if (action === 'demo-routine') {
      triggerDemoRoutinePrompt();
      return;
    }
    if (action === 'demo-veto') {
      triggerDemoHardVeto();
      return;
    }
    if (action === 'demo-pause') {
      applyDemoPauseAll(!state.config.masterPaused);
    }
  }

  async function handleChange(event) {
    const el = event?.target?.closest?.('[data-auto-consent-action]');
    if (!el || el.disabled) return;
    const action = el.dataset.autoConsentAction;
    if (action === 'set-project-policy') {
      await setScopePolicy('project', el.dataset.target || '', el.value);
    } else if (action === 'set-seat-policy') {
      await setScopePolicy('seat', el.dataset.target || '', el.value);
    } else if (action === 'toggle-switch') {
      const switchId = el.dataset.switchId || el.id || '';
      await applyImmediateControlChange(switchId, el);
    } else if (action === 'change-mode') {
      const isArmed = el.value === AUTO_CONSENT_MODES.ARMED;
      if (el.classList) {
        el.classList.toggle('is-armed', isArmed);
        el.classList.toggle('is-dry', !isArmed);
      }
      await applyImmediateControlChange(el.id || 'acModeSelect', el);
    }
  }

  const clickTargets = [hudRoot, toastRoot, inspectorRoot, demoBarRoot, guardrailsBodyRoot, ...array(hitlRoots)].filter(Boolean);
  const changeTargets = [inspectorRoot, guardrailsBodyRoot].filter(Boolean);
  for (const t of clickTargets) t.addEventListener('click', handleClick);
  for (const t of changeTargets) t.addEventListener('change', handleChange);

  renderAll();

  return {
    refresh,
    setState,
    getState: () => state,
    isBusy: busy,
    handleSseEvent,
    renderAll,
    renderHud,
    renderTopButton,
    renderToast,
    renderInspector,
    renderDemoBar,
    renderTabHtml,
    startDemoTrack,
    triggerDemoRoutinePrompt,
    triggerDemoHardVeto,
    destroy() {
      destroyed = true;
      stopCountdownTicker();
      stopCooldownTicker();
      controlCooldownUntil.clear();
      clearAllDemoTimers();
      for (const t of clickTargets) t.removeEventListener('click', handleClick);
      for (const t of changeTargets) t.removeEventListener('change', handleChange);
    }
  };
}
