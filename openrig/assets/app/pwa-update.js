// RigCommander Mobile PWA Navigation, Live/Cloud QR Pairing & Self-Update Watcher.
// ===== Mobile PWA Bottom Navigation, QR Handoff & Live Remote Pairing Support =====
let currentMobileTab = 'map';
let deferredPwaPrompt = null;
let mobileQrSection = 'auto'; // 'auto' | 'live' | 'demo'
let mobileQrTargetMode = 'demo'; // 'demo' | 'landing' | 'share'
let mobileQrCustomUrl = '';
let liveRemoteStatus = null; // null | { ok, localPort, enabled, publicOrigin, isHttps, pairingUrl, pairingPin, pairingExpiresAt, pairedDeviceCount, remoteClient }
let liveRemoteError = '';

function isLiveQrActive() {
  if (!IS_LIVE) return false;
  return mobileQrSection === 'demo' ? false : true;
}

function resolveMobileQrUrl() {
  if (isLiveQrActive() && liveRemoteStatus && liveRemoteStatus.pairingUrl) {
    return liveRemoteStatus.pairingUrl;
  }
  const custom = String(mobileQrCustomUrl || '').trim();
  if (custom && /^https?:\/\//i.test(custom)) return custom;
  const isLoopback = /^(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])$/i.test(window.location.hostname || '');
  const baseOrigin = isLoopback ? 'https://rig-commander.vercel.app' : window.location.origin;
  const langParam = deckLang === 'ru' ? 'ru' : 'en';
  if (mobileQrTargetMode === 'landing') return `${baseOrigin}/?lang=${langParam}`;
  if (mobileQrTargetMode === 'share') return `${baseOrigin}/demo?track=share&source=qr&lang=${langParam}`;
  return `${baseOrigin}/demo?source=qr&lang=${langParam}`;
}

async function fetchLiveRemoteStatus() {
  if (!IS_LIVE) {
    liveRemoteStatus = null;
    return;
  }
  try {
    const res = await deckFetch('/api/remote/status', { cache: 'no-store' });
    if (res.status === 403) {
      // Accessed from an already-paired remote phone (local-only management boundary)
      liveRemoteStatus = { ok: true, remoteClient: true, publicOrigin: window.location.origin };
      liveRemoteError = '';
      return;
    }
    if (res.ok) {
      liveRemoteStatus = await res.json();
      liveRemoteError = '';
    }
  } catch {
    // Ignore when offline
  }
}

async function openMobileQrModal() {
  const modal = document.getElementById('mobileQrModal');
  if (modal) modal.classList.add('open');
  if (IS_LIVE) {
    if (mobileQrSection === 'auto') mobileQrSection = 'live';
    await fetchLiveRemoteStatus();
  } else {
    mobileQrSection = 'demo';
  }
  renderMobileQrModal();
}

function closeMobileQrModal() {
  const modal = document.getElementById('mobileQrModal');
  if (modal) modal.classList.remove('open');
}

function setMobileQrSection(sec) {
  mobileQrSection = sec === 'live' ? 'live' : 'demo';
  liveRemoteError = '';
  renderMobileQrModal();
}

function setMobileQrTarget(mode) {
  mobileQrTargetMode = mode === 'landing' ? 'landing' : (mode === 'share' ? 'share' : 'demo');
  mobileQrCustomUrl = '';
  renderMobileQrModal();
}

async function saveLiveRemotePublicUrl(rawVal) {
  const inputEl = document.getElementById('liveRemoteUrlInput');
  const val = rawVal !== undefined ? String(rawVal) : String((inputEl && inputEl.value) || '').trim();
  liveRemoteError = '';
  try {
    const { res, data } = await deckPostJson('/api/remote/config', { publicUrl: val });
    if (!res.ok || !data.ok) {
      liveRemoteError = (data && data.error) || 'Failed to save URL';
      renderMobileQrModal();
      return;
    }
    liveRemoteStatus = data;
    renderMobileQrModal();
    if (val && typeof showToast === 'function') showToast(td('qr.liveActivated'), false);
  } catch (err) {
    liveRemoteError = err.message || 'Network error';
    renderMobileQrModal();
  }
}

async function rotateLivePairingCode() {
  liveRemoteError = '';
  try {
    const { res, data } = await deckPostJson('/api/remote/pair', {});
    if (res.ok && data.ok) {
      liveRemoteStatus = data;
      renderMobileQrModal();
      if (typeof showToast === 'function') showToast(td('qr.liveRotated'), false);
    }
  } catch {}
}

async function revokeLiveRemoteDevices() {
  liveRemoteError = '';
  try {
    const { res, data } = await deckPostJson('/api/remote/revoke', {});
    if (res.ok && data.ok) {
      liveRemoteStatus = data;
      renderMobileQrModal();
      if (typeof showToast === 'function') showToast(td('qr.liveRevoked'), false);
    }
  } catch {}
}

function onMobileQrCustomInput(val) {
  mobileQrCustomUrl = String(val || '').trim();
  const box = document.getElementById('mobileQrSvgBox');
  const linkEl = document.getElementById('mobileQrUrlText');
  const targetUrl = resolveMobileQrUrl();
  if (linkEl) linkEl.textContent = targetUrl;
  if (box && typeof renderQrSvg === 'function') {
    try {
      box.innerHTML = renderQrSvg(targetUrl, { size: 224, margin: 4 });
    } catch (err) {
      box.innerHTML = `<div style="color:#fda4af; font-size:11px; padding:16px;">${escapeHtml(err.message)}</div>`;
    }
  }
}

function copyMobileQrUrl() {
  const url = resolveMobileQrUrl();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).catch(() => {});
  }
  const st = document.getElementById('mobileQrStatus');
  if (st) st.textContent = td('qr.copied');
  if (typeof showToast === 'function') showToast(td('qr.copied'), false);
}

function renderMobileQrModal() {
  const body = document.getElementById('mobileQrModalBody');
  if (!body || typeof renderQrSvg !== 'function') return;

  const sectionTabsHtml = IS_LIVE ? `
    <div style="display:flex; justify-content:center; gap:6px; width:100%; margin-bottom:2px;">
      <button type="button" class="hud-segment-btn ${isLiveQrActive() ? 'active' : ''}" onclick="setMobileQrSection('live')">${escapeHtml(td('qr.tabLive'))}</button>
      <button type="button" class="hud-segment-btn ${!isLiveQrActive() ? 'active' : ''}" onclick="setMobileQrSection('demo')">${escapeHtml(td('qr.tabDemo'))}</button>
    </div>
  ` : '';

  // ===== LIVE RIGCOMMANDER PWA PAIRING MODE =====
  if (isLiveQrActive()) {
    const st = liveRemoteStatus || { localPort: location.port || 7440, enabled: false };
    const localPort = st.localPort || location.port || '7440';

    // Case 1: Opened on an already-paired remote phone itself
    if (st.remoteClient) {
      body.innerHTML = `
        <div style="display:flex; flex-direction:column; align-items:center; gap:12px; font-family:var(--font-mono);">
          ${sectionTabsHtml}
          <div style="width:100%; font-size:12px; color:#6ee7b7; background:rgba(0,255,157,0.09); border:1px solid rgba(0,255,157,0.35); border-radius:10px; padding:12px; line-height:1.5; text-align:center;">
            ${escapeHtml(td('qr.liveRemoteConnected'))}
          </div>
          <div style="width:100%; display:flex; flex-direction:column; gap:6px; font-size:11.5px; color:#cbd5e1; background:rgba(15,23,42,0.75); border:1px solid rgba(56,189,248,0.28); border-radius:10px; padding:10px 12px; line-height:1.5;">
            <div>🍏 ${escapeHtml(td('qr.iosStep'))}</div>
            <div>🤖 ${escapeHtml(td('qr.androidStep'))}</div>
          </div>
        </div>
      `;
      return;
    }

    // Case 2: Mac localhost with configured Public URL -> Show Live Pairing QR + 8-char iOS PIN
    if (st.enabled && st.publicOrigin) {
      const pairUrl = st.pairingUrl || st.publicOrigin;
      let qrSvg = '';
      try {
        qrSvg = renderQrSvg(pairUrl, { size: 224, margin: 4 });
      } catch (err) {
        qrSvg = `<div style="color:#fda4af; padding:16px;">${escapeHtml(err.message)}</div>`;
      }
      body.innerHTML = `
        <div style="display:flex; flex-direction:column; align-items:center; gap:11px; font-family:var(--font-mono);">
          ${sectionTabsHtml}
          <div style="font-size:12px; color:#cbd5e1; text-align:center; line-height:1.45;">
            ${escapeHtml(td('qr.liveScanHint'))}
          </div>
          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:8px; font-size:11px;">
            <span style="color:${st.isHttps ? '#6ee7b7' : '#fde68a'}; background:rgba(15,23,42,0.85); border:1px solid ${st.isHttps ? 'rgba(0,255,157,0.4)' : 'rgba(251,191,36,0.45)'}; border-radius:999px; padding:3px 10px;">
              ${st.isHttps ? '🔒 LIVE HTTPS' : '⚠️ HTTP'} · ${escapeHtml(st.publicOrigin)}
            </span>
            <span style="color:#7dd3fc; background:rgba(15,23,42,0.85); border:1px solid rgba(56,189,248,0.35); border-radius:999px; padding:3px 10px;">
              ${escapeHtml(td('qr.livePairedCount', { n: st.pairedDeviceCount || 0 }))}
            </span>
          </div>
          ${!st.isHttps ? `<div style="width:100%; font-size:11px; color:#fde68a; background:rgba(251,191,36,0.09); border:1px solid rgba(251,191,36,0.35); border-radius:8px; padding:8px 10px; line-height:1.45;">${escapeHtml(td('qr.liveHttpsWarn'))}</div>` : ''}
          <div id="mobileQrSvgBox" style="background:#ffffff; padding:10px; border-radius:16px; box-shadow:0 0 34px rgba(0,255,157,0.28), 0 12px 30px rgba(0,0,0,0.65); border:2px solid rgba(0,255,157,0.6); line-height:0;">
            ${qrSvg}
          </div>
          ${st.pairingPin ? `
            <div style="width:100%; background:rgba(15,23,42,0.85); border:1px solid rgba(0,255,157,0.32); border-radius:10px; padding:8px 12px; text-align:center;">
              <div style="font-size:10.5px; color:#94a3b8;">${escapeHtml(td('qr.livePinLabel'))}</div>
              <div style="font-size:20px; font-weight:800; letter-spacing:3px; color:#6ee7b7; margin:2px 0;">${escapeHtml(st.pairingPin)}</div>
              <div style="font-size:10.5px; color:#64748b; line-height:1.35;">${escapeHtml(td('qr.livePinHint'))}</div>
            </div>
          ` : ''}
          <div style="width:100%; display:flex; align-items:center; justify-content:space-between; gap:8px; background:rgba(15,23,42,0.85); border:1px solid rgba(56,189,248,0.28); border-radius:8px; padding:7px 10px;">
            <code id="mobileQrUrlText" style="font-size:11px; color:#67e8f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(pairUrl)}</code>
            <button type="button" class="action-pill" style="flex-shrink:0; border-color:var(--cyan); color:var(--cyan);" onclick="copyMobileQrUrl()">${escapeHtml(td('qr.copyUrl'))}</button>
          </div>
          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:8px; width:100%;">
            <button type="button" class="action-pill" style="border-color:rgba(0,255,157,0.45); color:#6ee7b7;" onclick="rotateLivePairingCode()">${escapeHtml(td('qr.liveRotateBtn'))}</button>
            <button type="button" class="action-pill" style="border-color:rgba(244,63,94,0.45); color:#fda4af;" onclick="revokeLiveRemoteDevices()">${escapeHtml(td('qr.liveRevokeBtn'))}</button>
            <button type="button" class="action-pill" style="border-color:rgba(148,163,184,0.35); color:#94a3b8;" onclick="saveLiveRemotePublicUrl('')">${escapeHtml(td('qr.liveClearBtn'))}</button>
          </div>
          <div style="width:100%; display:flex; flex-direction:column; gap:4px; font-size:11px; color:#94a3b8; background:rgba(15,23,42,0.6); border:1px solid rgba(148,163,184,0.18); border-radius:8px; padding:8px 10px;">
            <div>🍏 ${escapeHtml(td('qr.iosStep'))}</div>
            <div>🤖 ${escapeHtml(td('qr.androidStep'))}</div>
            <div style="color:#7dd3fc; margin-top:2px;">${escapeHtml(td('qr.liveDesktopInstall'))}</div>
          </div>
          <div id="mobileQrStatus" style="font-size:11px; color:#6ee7b7; min-height:14px;"></div>
        </div>
      `;
      return;
    }

    // Case 3: Mac localhost without configured Public URL yet -> 2-step HTTPS Tunnel Setup Wizard
    const tailscaleCmd = `tailscale serve https / http://127.0.0.1:${localPort}`;
    const cfCmd = `cloudflared tunnel --url http://127.0.0.1:${localPort}`;
    body.innerHTML = `
      <div style="display:flex; flex-direction:column; align-items:stretch; gap:11px; font-family:var(--font-mono);">
        ${sectionTabsHtml}
        <div style="font-size:12px; font-weight:700; color:#e2e8f0; text-align:center;">
          ${escapeHtml(td('qr.liveSetupTitle'))}
        </div>
        <div style="font-size:11.5px; color:#94a3b8; line-height:1.45;">
          ${escapeHtml(td('qr.liveSetupDesc'))}
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; background:rgba(15,23,42,0.78); border:1px solid rgba(56,189,248,0.28); border-radius:10px; padding:10px 12px;">
          <div style="font-size:11px; color:#6ee7b7; font-weight:700;">${escapeHtml(td('qr.liveOptTailscale'))}</div>
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; background:rgba(2,6,23,0.9); border:1px solid rgba(148,163,184,0.22); border-radius:7px; padding:7px 9px;">
            <code style="font-size:11px; color:#67e8f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(tailscaleCmd)}</code>
            <button type="button" class="env-copy-btn" data-cmd="${escapeHtml(tailscaleCmd)}" title="${escapeHtml(tailscaleCmd)}" onclick="copyCmd(this.getAttribute('data-cmd'))">${CMD_COPY_LABEL_HTML}</button>
          </div>
          <div style="font-size:11px; color:#7dd3fc; font-weight:700; margin-top:2px;">${escapeHtml(td('qr.liveOptCloudflare'))}</div>
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; background:rgba(2,6,23,0.9); border:1px solid rgba(148,163,184,0.22); border-radius:7px; padding:7px 9px;">
            <code style="font-size:11px; color:#67e8f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(cfCmd)}</code>
            <button type="button" class="env-copy-btn" data-cmd="${escapeHtml(cfCmd)}" title="${escapeHtml(cfCmd)}" onclick="copyCmd(this.getAttribute('data-cmd'))">${CMD_COPY_LABEL_HTML}</button>
          </div>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <input type="url" id="liveRemoteUrlInput" class="ctrl-input" style="flex:1; font-size:11.5px;" placeholder="${escapeHtml(td('qr.liveUrlPlaceholder'))}" onkeydown="if (event.key === 'Enter') saveLiveRemotePublicUrl()" />
          <button type="button" class="action-pill" style="flex-shrink:0; border-color:var(--emerald); color:#6ee7b7; font-weight:700;" onclick="saveLiveRemotePublicUrl()">${escapeHtml(td('qr.liveActivateBtn'))}</button>
        </div>
        ${liveRemoteError ? `<div style="font-size:11px; color:#fda4af; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.35); border-radius:8px; padding:7px 10px;">⚠️ ${escapeHtml(liveRemoteError)}</div>` : ''}
        <div style="font-size:11px; color:#7dd3fc; background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.28); border-radius:8px; padding:8px 10px; line-height:1.45;">
          ${escapeHtml(td('qr.liveDesktopInstall'))}
        </div>
        <div id="mobileQrStatus" style="font-size:11px; color:#6ee7b7; min-height:14px; text-align:center;"></div>
      </div>
    `;
    return;
  }

  // ===== CLOUD DEMO QR MODE (Vercel /demo or Demo tab) =====
  const isLoopback = /^(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])$/i.test(window.location.hostname || '');
  const targetUrl = resolveMobileQrUrl();
  let qrSvg = '';
  try {
    qrSvg = renderQrSvg(targetUrl, { size: 224, margin: 4 });
  } catch (err) {
    qrSvg = `<div style="color:#fda4af; padding:16px;">${escapeHtml(err.message)}</div>`;
  }

  body.innerHTML = `
    <div style="display:flex; flex-direction:column; align-items:center; gap:12px; font-family:var(--font-mono);">
      ${sectionTabsHtml}
      <div style="font-size:12px; color:#cbd5e1; text-align:center; line-height:1.45;">
        ${escapeHtml(td('qr.scanHint'))}
      </div>
      <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:6px;">
        <button type="button" class="hud-segment-btn ${!mobileQrCustomUrl && mobileQrTargetMode === 'demo' ? 'active' : ''}" onclick="setMobileQrTarget('demo')">${escapeHtml(td('qr.targetDemo'))}</button>
        <button type="button" class="hud-segment-btn ${!mobileQrCustomUrl && mobileQrTargetMode === 'landing' ? 'active' : ''}" onclick="setMobileQrTarget('landing')">${escapeHtml(td('qr.targetLanding'))}</button>
        <button type="button" class="hud-segment-btn ${!mobileQrCustomUrl && mobileQrTargetMode === 'share' ? 'active' : ''}" onclick="setMobileQrTarget('share')">${escapeHtml(td('qr.targetShare'))}</button>
      </div>
      <div id="mobileQrSvgBox" style="background:#ffffff; padding:10px; border-radius:16px; box-shadow:0 0 34px rgba(0,240,255,0.28), 0 12px 30px rgba(0,0,0,0.65); border:2px solid rgba(0,240,255,0.55); line-height:0;">
        ${qrSvg}
      </div>
      <div style="width:100%; display:flex; align-items:center; justify-content:space-between; gap:8px; background:rgba(15,23,42,0.85); border:1px solid rgba(56,189,248,0.28); border-radius:8px; padding:8px 10px;">
        <code id="mobileQrUrlText" style="font-size:11px; color:#67e8f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(targetUrl)}</code>
        <button type="button" class="action-pill" style="flex-shrink:0; border-color:var(--cyan); color:var(--cyan);" onclick="copyMobileQrUrl()">${escapeHtml(td('qr.copyUrl'))}</button>
      </div>
      <input type="url" id="mobileQrCustomInput" class="ctrl-input" style="width:100%; font-size:11.5px;" value="${escapeHtml(mobileQrCustomUrl)}" placeholder="${escapeHtml(td('qr.customPlaceholder'))}" oninput="onMobileQrCustomInput(this.value)" />
      ${isLoopback ? `<div style="width:100%; font-size:11px; color:#fde68a; background:rgba(251,191,36,0.08); border:1px solid rgba(251,191,36,0.3); border-radius:8px; padding:8px 10px; line-height:1.45;">💡 ${escapeHtml(td('qr.localNote'))}</div>` : ''}
      <div style="width:100%; display:flex; flex-direction:column; gap:4px; font-size:11px; color:#94a3b8; background:rgba(15,23,42,0.6); border:1px solid rgba(148,163,184,0.18); border-radius:8px; padding:8px 10px;">
        <div>🍏 ${escapeHtml(td('qr.iosStep'))}</div>
        <div>🤖 ${escapeHtml(td('qr.androidStep'))}</div>
      </div>
      <div id="mobileQrStatus" style="font-size:11px; color:#6ee7b7; min-height:14px;"></div>
    </div>
  `;
}

function centerMobileCanvasOnSelectedNode() {
  const wrap = document.querySelector('#panelCenter .canvas-wrap');
  if (!wrap || wrap.scrollWidth <= wrap.clientWidth + 4) return;
  const target = wrap.querySelector('.agent-node.selected') || wrap.querySelector('.agent-node.state-urgent');
  if (!target) return;
  const wrapRect = wrap.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const targetCenterInContent = (targetRect.left - wrapRect.left) + wrap.scrollLeft + targetRect.width / 2;
  wrap.scrollLeft = Math.max(0, Math.min(wrap.scrollWidth - wrap.clientWidth, Math.round(targetCenterInContent - wrap.clientWidth / 2)));
}

function setMobileTab(tab, silent = false) {
  const next = (tab === 'radar' || tab === 'tmux') ? tab : 'map';
  currentMobileTab = next;
  document.body.classList.remove('mobile-tab-map', 'mobile-tab-radar', 'mobile-tab-tmux');
  document.body.classList.add(`mobile-tab-${next}`);
  document.querySelectorAll('#mobileBottomNav .mobile-nav-btn[data-mobile-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-mobile-tab') === next);
  });
  if (!silent) {
    if (next === 'map') {
      if (centerViewMode === 'gantt') renderGantt();
      else {
        renderTopology();
        requestAnimationFrame(centerMobileCanvasOnSelectedNode);
      }
    } else if (next === 'radar') {
      renderWaitRadarAndDecisions();
    } else if (next === 'tmux') {
      renderInspectorAndScorecards();
      fetchTerminalCapture(selectedAgentId);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function syncMobileRadarBadge() {
  const badge = document.getElementById('mobileRadarBadge');
  if (!badge) return;
  const stats = typeof getFleetBlockerCounts === 'function'
    ? getFleetBlockerCounts()
    : { p0: AGENTS.filter(a => a.state === 'urgent').length, p1: 0, totalBlockers: AGENTS.filter(a => a.state === 'urgent').length };
  const p0 = Number(stats.p0) || 0;
  const p1 = Number(stats.p1) || 0;
  const displayCount = p0 > 0 ? p0 : p1;
  if (displayCount > 0) {
    badge.textContent = String(displayCount > 9 ? '9+' : displayCount);
    badge.classList.add('show');
    badge.classList.toggle('is-warn', p0 === 0 && p1 > 0);
  } else {
    badge.classList.remove('show', 'is-warn');
  }
}

function triggerPwaInstall() {
  if (deferredPwaPrompt) {
    const promptEvt = deferredPwaPrompt;
    deferredPwaPrompt = null;
    promptEvt.prompt().catch(() => {});
    promptEvt.userChoice.then(choice => {
      if (choice && choice.outcome === 'accepted') {
        const btn = document.getElementById('btnPwaInstall');
        if (btn) btn.style.display = 'none';
        document.getElementById('triageToolsMenu')?.classList.remove('has-pwa-install');
        if (typeof showToast === 'function') showToast(td('pwa.installed'), false);
      }
    }).catch(() => {});
    return;
  }
  if (typeof showToast === 'function') {
    showToast(td('pwa.iosHint'), false);
  }
}

function initPwaSupport() {
  const isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const installBtn = document.getElementById('btnPwaInstall');
  const syncPwaToolsDot = (visible) => {
    document.getElementById('triageToolsMenu')?.classList.toggle('has-pwa-install', Boolean(visible));
  };
  if (installBtn && isIos && !isStandalone) {
    installBtn.style.display = 'inline-flex';
    syncPwaToolsDot(true);
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    if (installBtn && !isStandalone) {
      installBtn.style.display = 'inline-flex';
      syncPwaToolsDot(true);
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredPwaPrompt = null;
    if (installBtn) installBtn.style.display = 'none';
    syncPwaToolsDot(false);
  });

  if ('serviceWorker' in navigator) {
    const proto = window.location.protocol;
    const host = window.location.hostname;
    if (proto === 'https:' || host === '127.0.0.1' || host === 'localhost') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }
  syncMobileRadarBadge();
  setInterval(syncMobileRadarBadge, 4000);
  initWidgetHints();
  initAppUpdateWatcher();
}

// ===== Auto-Update Watcher (npmjs.org Release Check + 1-Click Self-Update) =====
function getEmbeddedAppVersion(fallback = '3.2.0') {
  const m = document.querySelector('meta[name="app-version"]');
  return (m && m.content) ? m.content.trim() : fallback;
}

let appUpdateState = {
  packageName: 'rig-commander',
  currentVersion: getEmbeddedAppVersion(),
  latestVersion: getEmbeddedAppVersion(),
  updateAvailable: false,
  installMode: 'web-demo',
  updateCommand: 'npx rig-commander@latest',
  state: 'idle',
  lastCheckedAt: null,
  lastError: '',
  releaseUrl: 'https://www.npmjs.com/package/rig-commander',
  progressLog: '',
  isRemote: false,
  simulated: false
};
let updateReconnectTimer = null;
let liveServerVersion = '';

function parseUiVersion(value) {
  const version = parseSemver(value);
  if (!version) return null;
  const [release, build] = value.trim().replace(/^v/, '').split('+');
  if (release !== version.normalized || version.pre.some(id => !id || /^0\d/.test(id))) return null;
  if (build && build.split('.').some(id => !id)) return null;
  return version;
}

function syncStaleTabPill() {
  const btn = document.getElementById('btnReloadStaleTab');
  const stale = IS_LIVE && isLoopbackEndpoint(location.origin) && !/^\/demo(?:\/|$)/.test(location.pathname) &&
    compareSemver(parseUiVersion(liveServerVersion), parseUiVersion(getEmbeddedAppVersion(''))) > 0;
  btn.style.display = stale ? 'inline-flex' : 'none';
  if (stale) btn.textContent = td('update.reloadTab', { ver: liveServerVersion });
}

function applySimulatedUpdateFromUrl() {
  try {
    const sim = new URLSearchParams(window.location.search).get('simulateUpdate');
    if (sim && typeof parseSemver === 'function' && parseSemver(sim)) {
      const cur = getEmbeddedAppVersion();
      const norm = parseSemver(sim).normalized;
      appUpdateState = {
        ...appUpdateState,
        currentVersion: cur,
        latestVersion: norm,
        updateAvailable: typeof isNewerVersion === 'function' ? isNewerVersion(norm, cur) : norm !== cur,
        releaseUrl: `https://www.npmjs.com/package/rig-commander/v/${norm}`,
        simulated: true
      };
      syncUpdateButtonUi();
      return true;
    }
  } catch {}
  return false;
}

function syncUpdateButtonUi() {
  const btn = document.getElementById('btnAppUpdate');
  const lbl = document.getElementById('btnAppUpdateLabel');
  if (!btn || !lbl) return;
  if (appUpdateState.updateAvailable && appUpdateState.latestVersion) {
    lbl.textContent = td('update.btn', { ver: appUpdateState.latestVersion });
    btn.style.display = 'inline-flex';
  } else {
    btn.style.display = 'none';
  }
}

function syncAppUpdateState(next) {
  if (!next || typeof next !== 'object') return;
  if (appUpdateState.simulated) {
    // Keep simulated update visible during QA verification while preserving real mode/remote flags
    appUpdateState = {
      ...appUpdateState,
      installMode: next.installMode || appUpdateState.installMode,
      updateCommand: next.updateCommand || appUpdateState.updateCommand,
      isRemote: Boolean(next.isRemote)
    };
    syncUpdateButtonUi();
    return;
  }
  appUpdateState = { ...appUpdateState, ...next };
  if (appUpdateState.currentVersion) {
    const brandEl = document.getElementById('deckBrandTitle');
    if (brandEl) brandEl.textContent = 'RIGCOMMANDER';
  }
  syncUpdateButtonUi();
  const modal = document.getElementById('updateModal');
  if (modal && modal.classList.contains('open')) renderUpdateModal();
}

function isLiveUpdateBridge() {
  return Boolean(IS_LIVE || getDeckToken());
}

async function checkBrowserNpmUpdate(force = false) {
  if (isLiveUpdateBridge()) {
    try {
      if (force) {
        const { res, data } = await deckPostJson('/api/update/check', {});
        if (res.ok && data) syncAppUpdateState(data);
      } else {
        const res = await deckFetch('/api/update/status', { cache: 'no-store' });
        if (res.ok) syncAppUpdateState(await res.json());
      }
    } catch {}
    return;
  }
  if (appUpdateState.simulated && !force) return;
  appUpdateState.state = 'checking';
  const modal = document.getElementById('updateModal');
  if (modal && modal.classList.contains('open')) renderUpdateModal();
  try {
    const res = await deckFetch('https://registry.npmjs.org/rig-commander/latest', {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    const norm = typeof normalizeNpmReleaseInfo === 'function'
      ? normalizeNpmReleaseInfo(payload, 'rig-commander')
      : { ok: Boolean(payload && payload.version), version: String((payload && payload.version) || ''), releaseUrl: 'https://www.npmjs.com/package/rig-commander' };
    if (norm.ok) {
      const cur = getEmbeddedAppVersion();
      const avail = typeof isNewerVersion === 'function' ? isNewerVersion(norm.version, cur) : false;
      appUpdateState = {
        ...appUpdateState,
        currentVersion: cur,
        latestVersion: norm.version,
        updateAvailable: avail,
        releaseUrl: norm.releaseUrl,
        state: 'idle',
        lastCheckedAt: new Date().toISOString(),
        lastError: '',
        simulated: false
      };
    }
  } catch (err) {
    appUpdateState.state = 'idle';
    appUpdateState.lastError = String((err && err.message) || err);
  }
  syncUpdateButtonUi();
  if (modal && modal.classList.contains('open')) renderUpdateModal();
}

function initAppUpdateWatcher() {
  const hasSim = applySimulatedUpdateFromUrl();
  if (isLiveUpdateBridge()) {
    checkBrowserNpmUpdate(false);
  } else if (!hasSim) {
    setTimeout(() => checkBrowserNpmUpdate(false), 1800);
    setInterval(() => { if (!isLiveUpdateBridge()) checkBrowserNpmUpdate(false); }, 30 * 60 * 1000);
  }
}

async function openUpdateModal() {
  const modal = document.getElementById('updateModal');
  if (modal) modal.classList.add('open');
  renderUpdateModal();
  if (isLiveUpdateBridge()) {
    await checkBrowserNpmUpdate(false);
    renderUpdateModal();
  }
}

function closeUpdateModal() {
  const modal = document.getElementById('updateModal');
  if (modal) modal.classList.remove('open');
}

async function applyRigCommanderUpdate() {
  if (!isLiveUpdateBridge()) {
    await refreshWebAppCache();
    return;
  }
  appUpdateState.state = 'updating';
  appUpdateState.lastError = '';
  appUpdateState.progressLog = td('update.applying');
  renderUpdateModal();
  try {
    const { res, data } = await deckPostJson('/api/update/apply', {});
    if (!res.ok || !data || !data.ok) {
      appUpdateState.state = 'error';
      appUpdateState.lastError = (data && data.error) || `HTTP ${res.status}`;
      renderUpdateModal();
      return;
    }
    appUpdateState = { ...appUpdateState, ...(data.status || {}), state: 'restarting' };
    renderUpdateModal();
    startUpdateReconnectPoll();
  } catch (err) {
    appUpdateState.state = 'error';
    appUpdateState.lastError = String((err && err.message) || err);
    renderUpdateModal();
  }
}

function startUpdateReconnectPoll() {
  if (updateReconnectTimer) clearInterval(updateReconnectTimer);
  let sawDown = false;
  let attempts = 0;
  updateReconnectTimer = setInterval(async () => {
    attempts += 1;
    try {
      const res = await deckFetch('/api/update/status', { cache: 'no-store' });
      if (res.ok) {
        const st = await res.json();
        if (sawDown || attempts >= 4 || (st.currentVersion && st.currentVersion !== appUpdateState.currentVersion)) {
          clearInterval(updateReconnectTimer);
          updateReconnectTimer = null;
          appUpdateState.progressLog = td('update.reconnected');
          renderUpdateModal();
          setTimeout(() => window.location.reload(), 600);
        }
      } else {
        sawDown = true;
      }
    } catch {
      sawDown = true;
    }
    if (attempts > 45) {
      clearInterval(updateReconnectTimer);
      updateReconnectTimer = null;
    }
  }, 1200);
}

async function refreshWebAppCache() {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.update().catch(() => {})));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith('rigcommander-pwa-')).map(k => caches.delete(k)));
    }
  } catch {}
  const url = new URL(window.location.href);
  url.searchParams.delete('simulateUpdate');
  url.searchParams.set('v', appUpdateState.latestVersion || String(Date.now()));
  window.location.replace(url.toString());
}

function renderUpdateModal() {
  const body = document.getElementById('updateModalBody');
  if (!body) return;
  const st = appUpdateState;
  const liveBridge = isLiveUpdateBridge();
  const isBusy = st.state === 'updating' || st.state === 'restarting';
  const npxCmd = 'npx rig-commander@latest';
  const globalCmd = 'npm install -g rig-commander@latest';
  const manualCmd = liveBridge ? (st.updateCommand || npxCmd) : npxCmd;
  const canApplyLocal = liveBridge && !st.isRemote;

  body.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:12px; font-family:var(--font-mono);">
      <div style="font-size:12px; color:#cbd5e1; line-height:1.45;">
        ${escapeHtml(st.updateAvailable ? td('update.available') : td('update.upToDate'))}
      </div>
      <div style="display:grid; grid-template-columns:1fr auto 1fr; align-items:center; gap:10px; background:rgba(15,23,42,0.85); border:1px solid rgba(56,189,248,0.28); border-radius:10px; padding:12px;">
        <div style="text-align:center;">
          <div style="font-size:10px; color:#94a3b8; text-transform:uppercase;">${escapeHtml(td('update.currentVer'))}</div>
          <div style="font-size:18px; font-weight:800; color:#e2e8f0; margin-top:2px;">v${escapeHtml(st.currentVersion)}</div>
        </div>
        <div style="font-size:18px; color:#6ee7b7; font-weight:800;">→</div>
        <div style="text-align:center;">
          <div style="font-size:10px; color:#94a3b8; text-transform:uppercase;">${escapeHtml(td('update.latestVer'))}</div>
          <div style="font-size:18px; font-weight:800; color:${st.updateAvailable ? '#00ff9d' : '#7dd3fc'}; margin-top:2px;">v${escapeHtml(st.latestVersion || st.currentVersion)}</div>
        </div>
      </div>

      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:11px; color:#94a3b8;">
        <span>${escapeHtml(td('update.modeLabel'))} <strong style="color:#7dd3fc;">${escapeHtml(liveBridge ? st.installMode : 'Web PWA / Demo')}</strong></span>
        <a href="${escapeHtml(st.releaseUrl || 'https://www.npmjs.com/package/rig-commander')}" target="_blank" rel="noopener" style="color:#67e8f9; text-decoration:none;">${escapeHtml(td('update.viewNpm'))}</a>
      </div>

      ${st.state === 'updating' ? `<div style="font-size:11.5px; color:#fde68a; background:rgba(251,191,36,0.1); border:1px solid rgba(251,191,36,0.38); border-radius:8px; padding:10px;">${escapeHtml(td('update.applying'))}</div>` : ''}
      ${st.state === 'restarting' ? `<div style="font-size:11.5px; color:#6ee7b7; background:rgba(0,255,157,0.1); border:1px solid rgba(0,255,157,0.38); border-radius:8px; padding:10px;">${escapeHtml(td('update.restarting'))}</div>` : ''}
      ${st.lastError ? `<div style="font-size:11px; color:#fda4af; background:rgba(244,63,94,0.12); border:1px solid rgba(244,63,94,0.38); border-radius:8px; padding:9px 10px; white-space:pre-wrap; word-break:break-word;">⚠️ ${escapeHtml(st.lastError)}</div>` : ''}
      ${st.progressLog && st.state !== 'idle' ? `<pre style="margin:0; font-size:10.5px; color:#94a3b8; background:rgba(2,6,23,0.88); border:1px solid rgba(148,163,184,0.2); border-radius:8px; padding:8px 10px; max-height:110px; overflow:auto; white-space:pre-wrap;">${escapeHtml(st.progressLog)}</pre>` : ''}

      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        ${canApplyLocal ? `
          <button type="button" id="btnApplyLiveUpdate" class="action-pill" ${isBusy ? 'disabled' : ''} style="flex:1; justify-content:center; padding:9px 14px; font-weight:800; border-color:var(--emerald); background:rgba(0,255,157,0.16); color:#6ee7b7;" onclick="applyRigCommanderUpdate()">
            ${escapeHtml(td('update.applyBtn'))}
          </button>
        ` : (!liveBridge ? `
          <button type="button" id="btnReloadWebUpdate" class="action-pill" style="flex:1; justify-content:center; padding:9px 14px; font-weight:800; border-color:var(--emerald); background:rgba(0,255,157,0.16); color:#6ee7b7;" onclick="refreshWebAppCache()">
            ${escapeHtml(td('update.reloadWebBtn'))}
          </button>
          <a class="action-pill" href="http://127.0.0.1:7440/?track=update" target="_blank" rel="noopener" style="text-decoration:none; border-color:rgba(0,240,255,0.45); color:#67e8f9; padding:9px 12px;">
            ${escapeHtml(td('update.openLocalBtn'))}
          </a>
        ` : `
          <div style="width:100%; font-size:11px; color:#fde68a; background:rgba(251,191,36,0.08); border:1px solid rgba(251,191,36,0.3); border-radius:8px; padding:8px 10px; line-height:1.45;">
            ${escapeHtml(td('update.remoteOnlyHint'))}
          </div>
        `)}
        <button type="button" class="action-pill" ${isBusy ? 'disabled' : ''} style="border-color:rgba(148,163,184,0.35); color:#cbd5e1;" onclick="checkBrowserNpmUpdate(true)">
          ${escapeHtml(td('update.checkBtn'))}
        </button>
      </div>

      <div style="display:flex; flex-direction:column; gap:6px; background:rgba(15,23,42,0.7); border:1px solid rgba(148,163,184,0.18); border-radius:9px; padding:9px 11px;">
        <div style="font-size:10.5px; color:#94a3b8;">${escapeHtml(td('update.manualHint'))}</div>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; background:rgba(2,6,23,0.9); border:1px solid rgba(56,189,248,0.22); border-radius:7px; padding:6px 9px;">
          <code style="font-size:11px; color:#67e8f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(manualCmd)}</code>
          <button type="button" class="env-copy-btn" data-cmd="${escapeHtml(manualCmd)}" title="${escapeHtml(manualCmd)}" onclick="copyCmd(this.getAttribute('data-cmd'))">${CMD_COPY_LABEL_HTML}</button>
        </div>
        ${manualCmd !== globalCmd ? `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; background:rgba(2,6,23,0.9); border:1px solid rgba(56,189,248,0.22); border-radius:7px; padding:6px 9px;">
            <code style="font-size:11px; color:#67e8f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(globalCmd)}</code>
            <button type="button" class="env-copy-btn" data-cmd="${escapeHtml(globalCmd)}" title="${escapeHtml(globalCmd)}" onclick="copyCmd(this.getAttribute('data-cmd'))">${CMD_COPY_LABEL_HTML}</button>
          </div>
        ` : ''}
      </div>
    </div>
  `;
}
