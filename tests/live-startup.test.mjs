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

import { createStartupController } from '../openrig/assets/ui/startup-view.js';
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

test('startup details hold open for configured delay on initial live load, then auto-collapse cleanly', async () => {
  const detailsEl = { open: true };
  let clickHandler = null;
  const root = {
    innerHTML: '',
    dataset: {},
    querySelector: (sel) => (sel === 'details' ? detailsEl : null),
    addEventListener: (_ev, fn) => { clickHandler = fn; },
    removeEventListener: () => { clickHandler = null; }
  };
  const ui = createStartupController({
    root,
    td: (key, vars) => tDeck('ru', key, vars),
    origin: 'http://local.test',
    now: () => now,
    autoCollapseDelayMs: 40
  });
  ui.telemetry(payload);
  assert.ok(root.innerHTML.includes('<details open>'), 'details stay open during hold window');
  await new Promise(r => setTimeout(r, 70));
  assert.equal(detailsEl.open, false, 'details auto-collapse after delay');
  ui.telemetry(payload);
  assert.ok(!root.innerHTML.includes('<details open>'), 'subsequent telemetry keeps details collapsed');
  ui.dispose();
  assert.equal(clickHandler, null);
});
