import test from 'node:test';
import assert from 'node:assert/strict';
import { createStartupState, observeStartupTelemetry, observeStartupRecovery, markStartupOffline, makeStartupSnapshot, readStartupSnapshot, STARTUP_CACHE_LIMIT } from '../openrig/assets/domain/startup-model.js';
const now = Date.parse('2026-11-29T12:00:00Z');
const payload = { timestamp: new Date(now).toISOString(), discoveryMode: 'openrig', availableRigs: [{id:'actual',name:'actual',intentionallyStopped:true}], nodes: [{canonicalSessionName:'owner@actual',rigId:'actual',sessionStatus:'stopped',startupStatus:'ready',continuityState:'unverified',screen:'SECRET TERMINAL',cwd:'/private',resumeToken:'SECRET TOKEN',env:{key:'SECRET'}}] };
test('startup does not infer daemon, activity, history or recovery from a bridge reply',()=>{const s=createStartupState(now);assert.equal(s.rigs,null);assert.equal(s.stages.daemon.status,'pending');observeStartupTelemetry(s,payload,now);assert.equal(s.stages.bridge.status,'ok');assert.equal(s.stages.registry.status,'unknown');assert.equal(s.stages.daemon.status,'pending');assert.equal(s.stages.history.status,'pending');assert.equal(s.seats,1);markStartupOffline(s,now+100);assert.equal(s.phase,'stale');assert.equal(s.stages.daemon.status,'unknown');});
test('empty actual fleet stays empty; malformed reply cannot become live',()=>{const s=createStartupState(now);assert.throws(()=>observeStartupTelemetry(s,{},now));assert.equal(s.phase,'checking');observeStartupTelemetry(s,{nodes:[],availableRigs:[],startupObservation:{registry:{status:'ok'},discovery:{status:'ok'}}},now);assert.equal(s.seats,0);assert.equal(s.stages.registry.status,'ok');});
test('daemon-down and metadata failure remain separate from preview availability',()=>{const s=createStartupState(now);observeStartupRecovery(s,{providers:[{id:'openrig',observation:{daemonUp:false,checkpoints:'unknown',registryObserved:false},capabilities:{planPreview:true},report:{tier:'daemon_down'}}]},now);assert.equal(s.stages.daemon.status,'failed');assert.equal(s.stages.history.status,'unknown');assert.equal(s.stages.recovery.status,'ok');assert.equal(s.stages.recovery.reason,'previewAvailable');});
test('per-tab cache is bounded, same-origin, expires and stores only allowlisted metadata',()=>{const c=makeStartupSnapshot(payload,'http://local.test',now);const raw=JSON.stringify(c);assert.doesNotMatch(raw,/SECRET|TOKEN|screen|resumeToken|env|cwd/);assert.equal(c.seats[0].process,'stopped');assert.equal(c.seats[0].startup,'ready');assert.equal(c.seats[0].continuity,'unverified');assert.equal(readStartupSnapshot(raw,'http://other.test',now),null);assert.equal(readStartupSnapshot(raw,'http://local.test',now+25*3600000),null);assert.equal(readStartupSnapshot('x'.repeat(STARTUP_CACHE_LIMIT+1),'http://local.test',now),null);assert.equal(readStartupSnapshot(raw,'http://local.test',now).rigs[0].intentionallyStopped,true);assert.equal(makeStartupSnapshot({...payload,discoveryMode:'demo'},'http://local.test',now),null);});

import { FleetResilienceService } from '../openrig/lib/resilience/index.mjs';
test('reconcile reads only the existing attempt with explicit rig; mismatched receipts remain unknown', async()=>{
 const calls=[];let result={attemptId:'42',status:'partial',rigs:[{target:'actual',status:'partial'}]};
 const provider={capabilities:{receiptPolling:true},getReceipt:async(...args)=>{calls.push(args);return result;},executeRecover(){throw new Error('must never launch');}};
 const service={registry:{get:id=>id==='openrig'?provider:null}};
 const run=args=>FleetResilienceService.prototype.reconcileReceipt.call(service,args);
 assert.equal((await run({providerId:'openrig',target:'actual',attemptId:'42'})).status,'partial');assert.deepEqual(calls,[['42','actual']]);
 result={attemptId:'different',status:'restored'};assert.equal((await run({providerId:'openrig',target:'actual',attemptId:'42'})).status,'unknown');
 await assert.rejects(run({providerId:'openrig',target:'../bad',attemptId:'42'}));assert.equal(calls.length,2);
});
test('a cached checkpoint lookup failure never becomes a successful metadata check on a later status read',async()=>{
 let at=now,calls=0;const context={now:()=>at,checkpoints:new Map(),context:async()=>({input:{daemonUp:true,liveRigs:[{rigId:'actual',running:false}]},report:{rigReports:[{rigId:'actual'}]}})};
 const provider={id:'openrig',capabilities:{checkpoints:true},listCheckpoints:async()=>{calls++;throw new Error('unavailable');}};
 const first=await FleetResilienceService.prototype.providerStatus.call(context,provider,null,false);at++;
 const second=await FleetResilienceService.prototype.providerStatus.call(context,provider,null,false);
 assert.equal(calls,1);assert.equal(first.observation.checkpoints,'unknown');assert.equal(second.observation.checkpoints,'unknown');assert.equal(second.observation.checkpointsCheckedAt,first.observation.checkpointsCheckedAt);
});

test('an HTTP error is not mislabeled a missing bridge',()=>{const s=createStartupState(now);markStartupOffline(s,now,'telemetryUnavailable');assert.equal(s.phase,'unavailable');assert.equal(s.stages.bridge.status,'ok');assert.equal(s.stages.daemon.status,'unknown');});

import { createStartupController, formatStartupPill } from '../openrig/assets/ui/startup-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';
test('retained metadata labels startup separately from history and localizes source enum values',()=>{
 for(const lang of ['en','ru']) {
  const root={innerHTML:'',dataset:{},querySelector:()=>null,addEventListener(){},removeEventListener(){}};
  const ui=createStartupController({root,td:(key,vars)=>tDeck(lang,key,vars),origin:'http://local.test',now:()=>now});
  ui.telemetry(payload);
  assert.ok(root.innerHTML.includes(lang==='ru'?'Готовность запуска':'Startup readiness'));
  assert.ok(root.innerHTML.includes(lang==='ru'?'Остановлен':'Stopped'));
  assert.ok(root.innerHTML.includes(lang==='ru'?'Не проверено':'Unverified'));
  assert.doesNotMatch(root.innerHTML,/: ready|: unverified|: stopped/);
 }
});

test('formatStartupPill produces concise Dark Cockpit pill labels & tones across all phases (EN/RU)', () => {
  for (const lang of ['en', 'ru']) {
    const td = (key, vars) => tDeck(lang, key, vars);
    assert.deepEqual(
      formatStartupPill({ phase: 'checking' }, { td, telemetryFresh: false }).tone,
      'checking'
    );
    const live = formatStartupPill({ phase: 'live', rigs: 7, seats: 32 }, { td, telemetryFresh: true });
    assert.equal(live.tone, 'live');
    assert.equal(live.label, 'Live · 7/32');
    assert.ok(live.title.includes('7') && live.title.includes('32'));

    const empty = formatStartupPill({ phase: 'live', rigs: 0, seats: 0 }, { td, telemetryFresh: true });
    assert.equal(empty.tone, 'empty');
    assert.equal(empty.label, 'Live · 0');

    assert.equal(formatStartupPill({ phase: 'stale' }, { td, telemetryFresh: false }).tone, 'stale');
    assert.equal(formatStartupPill({ phase: 'unavailable' }, { td, telemetryFresh: false }).tone, 'unavailable');
    assert.equal(formatStartupPill({ phase: 'offline' }, { td, telemetryFresh: false }).tone, 'offline');
  }
});

test('startup details and anchored popover hold open for configured delay on initial live load, auto-collapse, stay open offline, and toggle on pill click', async () => {
  const detailsEl = { open: true };
  const rootListeners = new Map();
  const triggerListeners = new Map();
  const triggerAttrs = new Map();
  let triggerFocused = false;
  const root = {
    innerHTML: '',
    hidden: false,
    dataset: {},
    querySelector: (sel) => (sel === 'details' ? detailsEl : null),
    contains: (target) => target === root,
    addEventListener: (ev, fn) => { rootListeners.set(ev, fn); },
    removeEventListener: (ev) => { rootListeners.delete(ev); }
  };
  const trigger = {
    setAttribute: (k, v) => { triggerAttrs.set(k, v); },
    contains: (target) => target === trigger,
    focus: () => { triggerFocused = true; },
    addEventListener: (ev, fn) => { triggerListeners.set(ev, fn); },
    removeEventListener: (ev) => { triggerListeners.delete(ev); }
  };
  const ui = createStartupController({
    root,
    trigger,
    td: (key, vars) => tDeck('ru', key, vars),
    origin: 'http://local.test',
    now: () => now,
    autoCollapseDelayMs: 40
  });
  assert.equal(ui.isPopoverOpen(), true, 'popover opens on cold boot');
  assert.equal(root.hidden, false);
  assert.equal(triggerAttrs.get('aria-expanded'), 'true');

  ui.telemetry(payload);
  assert.ok(root.innerHTML.includes('<details open>'), 'details stay open during hold window');
  assert.ok(root.innerHTML.includes('startup-demo-subtle'), 'offline demo demoted to subtle footer link when live');
  assert.equal(ui.isPopoverOpen(), true, 'popover remains open during 4s hold window');

  await new Promise(r => setTimeout(r, 70));
  assert.equal(detailsEl.open, false, 'details auto-collapse after delay');
  assert.equal(ui.isPopoverOpen(), false, 'popover auto-collapses into compact pill after delay');
  assert.equal(root.hidden, true);
  assert.equal(triggerAttrs.get('aria-expanded'), 'false');

  ui.telemetry(payload);
  assert.ok(!root.innerHTML.includes('<details open>'), 'subsequent telemetry keeps details collapsed');
  assert.equal(ui.isPopoverOpen(), false, 'subsequent telemetry keeps popover closed');

  // Toggle open via clicking the live pill trigger
  triggerListeners.get('click')({ stopPropagation() {} });
  assert.equal(ui.isPopoverOpen(), true, 'clicking pill opens popover on demand');
  assert.equal(root.hidden, false);
  assert.equal(triggerAttrs.get('aria-expanded'), 'true');

  // Close button restores focus to trigger
  await rootListeners.get('click')({ target: { closest: (sel) => (sel === '[data-startup]' ? { dataset: { startup: 'close' } } : null) } });
  assert.equal(ui.isPopoverOpen(), false);
  assert.equal(triggerFocused, true, 'close button restores focus to trigger');

  // Offline transition re-opens popover automatically and shows Cmd copy instruction
  ui.offline('bridgeDown');
  assert.equal(ui.isPopoverOpen(), true, 'offline/stale state keeps popover open automatically');
  assert.equal(root.hidden, false);
  assert.ok(root.innerHTML.includes('Cmd 📋 npx rig-commander'), 'explicit Cmd copy label preserved offline');

  ui.dispose();
  assert.equal(rootListeners.size, 0);
  assert.equal(triggerListeners.size, 0);
});

test('hovering startup popover pauses auto-hide, leaving resumes it, and holding >5s expands to full viewport height', async () => {
  const detailsEl = { open: true };
  const rootListeners = new Map();
  const root = {
    innerHTML: '',
    hidden: false,
    inert: false,
    dataset: {},
    querySelector: (sel) => (sel === 'details' ? detailsEl : null),
    addEventListener: (ev, fn) => { rootListeners.set(ev, fn); },
    removeEventListener: (ev) => { rootListeners.delete(ev); }
  };
  const ui = createStartupController({
    root,
    td: (key, vars) => tDeck('ru', key, vars),
    origin: 'http://local.test',
    now: () => now,
    autoCollapseDelayMs: 40,
    hoverExpandDelayMs: 55
  });

  ui.telemetry(payload);
  assert.equal(ui.isPopoverOpen(), true);

  // Hover enters during 40ms hold -> auto-hide pauses
  rootListeners.get('mouseenter')();
  await new Promise(r => setTimeout(r, 45));
  assert.equal(ui.isPopoverOpen(), true, 'hovering pauses auto-collapse');
  assert.equal(ui.isExpanded(), false, 'not yet expanded before hoverExpandDelayMs');

  // Keep hovering past 55ms -> expands to full height and pins
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ui.isExpanded(), true, 'holding hover past threshold expands to viewport height');
  assert.equal(root.dataset.expanded, 'true');

  // Mouse leaves after expansion -> stays open & readable until explicitly closed
  rootListeners.get('mouseleave')();
  await new Promise(r => setTimeout(r, 60));
  assert.equal(ui.isPopoverOpen(), true, 'expanded popover stays open after mouseleave');

  // Closing resets expanded state
  ui.closePopover();
  assert.equal(ui.isPopoverOpen(), false);
  assert.equal(ui.isExpanded(), false);
  assert.equal(root.dataset.expanded, 'false');
  assert.equal(root.inert, true);
  ui.dispose();

  // Separate check: brief hover then mouseleave before threshold resumes auto-collapse
  const root2Listeners = new Map();
  const root2 = {
    innerHTML: '',
    hidden: false,
    inert: false,
    dataset: {},
    querySelector: (sel) => (sel === 'details' ? detailsEl : null),
    addEventListener: (ev, fn) => { root2Listeners.set(ev, fn); },
    removeEventListener: (ev) => { root2Listeners.delete(ev); }
  };
  const ui2 = createStartupController({
    root: root2,
    td: (key, vars) => tDeck('ru', key, vars),
    origin: 'http://local.test',
    now: () => now,
    autoCollapseDelayMs: 35,
    hoverExpandDelayMs: 200
  });
  ui2.telemetry(payload);
  root2Listeners.get('mouseenter')();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(ui2.isPopoverOpen(), true, 'still open while hovered past autoCollapseDelayMs');
  root2Listeners.get('mouseleave')();
  await new Promise(r => setTimeout(r, 55));
  assert.equal(ui2.isPopoverOpen(), false, 'resumes auto-collapse smoothly after mouseleave');
  assert.equal(ui2.isExpanded(), false);
  ui2.dispose();
});
