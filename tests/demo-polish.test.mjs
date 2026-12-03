import * as rigScope from '../openrig/assets/domain/rig-scope.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { tDeck } from '../openrig/assets/domain/i18n.js';
import { loadDeckPrefs, saveDeckPrefs, sanitizeBillingPlans, PREFS_STORAGE_KEY } from '../openrig/assets/domain/index.js';
import * as GanttView from '../openrig/assets/ui/gantt-view.js';
import * as DemoFixtures from '../openrig/assets/demo/demo-fixtures.js';
import { buildSeatRelaunchCommand } from '../openrig/assets/ontology/actions.js';
import { loadDeckScripts, loadDeckSource } from './helpers/load-deck-scripts.mjs';
const html = await loadDeckSource();
const script = await loadDeckScripts();
function fixture(pathname = '/demo', stored = null) {
 const calls=[], values=new Map(stored ? [[PREFS_STORAGE_KEY,JSON.stringify(stored)]] : []);
 const context={ ...rigScope, console, location:{pathname,search:'',protocol:'http:',port:'7440',hostname:'127.0.0.1'}, navigator:{language:'en'},
  localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},sessionStorage:{getItem:()=>null},
  document:{addEventListener(){},getElementById(){return null;},querySelector(){return null;},querySelectorAll(){return[];},body:{classList:{toggle(){},contains(){return false;}}}},
  addEventListener(){},requestAnimationFrame(){},setTimeout(){},clearTimeout(){},tDeck,loadDeckPrefs,saveDeckPrefs,sanitizeBillingPlans,PREFS_STORAGE_KEY,GanttView,DemoFixtures,
  fetch:async(...args)=>{calls.push(args);return {ok:true};} };
 context.window=context;vm.createContext(context);vm.runInContext(script,context);
 return {context,calls,run:code=>vm.runInContext(code,context)};
}
test('shell restart buttons and persisted evaluator actions open a seat plan without copying',()=>{
 const f=fixture(), plans=[];
 f.context.recordSeatPlan=id=>plans.push(id);
 f.context.buildSeatRelaunchCommand=buildSeatRelaunchCommand;
 f.context.failClipboard=()=>assert.fail('restart copied a command');
 f.run('resilienceUi={openSeatPlan:recordSeatPlan};copyCmd=failClipboard');
 const attrs={'data-action-id':'copy_restart_shell','data-transport':'resilience_modal','data-seat':'dev-coder@demo-fleet'};
 f.context.restartButton={getAttribute:key=>attrs[key]||''};
 f.run('dispatchOntologyAction(restartButton)');
 f.run("triggerEvalSuggestedAction('copy_restart_shell','dev-coder@demo-fleet')");
 assert.deepEqual(plans,['dev-coder@demo-fleet','dev-coder@demo-fleet']);
 assert.equal(f.calls.length,0);
});
test('ordinary demo enables simulated recovery without an initial outage banner',()=>{
 const f=fixture();let options;
 f.context.URLSearchParams=URLSearchParams;
 f.context.ResilienceView={createResilienceController:opts=>{options=opts;return {refresh(){}};}};
 f.run('initResilienceUi()');
 assert.equal(options.demo,true);
 assert.equal(options.demoOutage,false);
 assert.equal(options.isLive(),false);
 assert.equal(f.calls.length,0);
});
test('sandbox resource boundary rejects APIs and remote discovery before native fetch; live keeps transport', async()=>{
 const demo=fixture();
 for(const url of ['/api/capture?seat=demo','/api/events','/api/resilience/status','/api/update/status','https://registry.npmjs.org/rig-commander/latest']) await assert.rejects(demo.run(`deckFetch(${JSON.stringify(url)})`),/Offline sandbox/);
 assert.equal(demo.calls.length,0);
 const live=fixture('/');await live.run("deckFetch('/api/telemetry')");assert.equal(live.calls[0][0],'/api/telemetry');
});
test('demo fresh defaults select QA, dynamic, collapsed lanes and hidden sleepers; explicit toggles survive',()=>{
 const demo=fixture();demo.run('restoreDeckPreferences()');
 assert.equal(demo.run('selectedAgentId'),'dev-check@core-platform');assert.equal(demo.run('graphLayoutMode'),'dynamic');assert.equal(demo.run('hideIdleNodes'),true);
 const prefs=fixture('/demo',{graphLayout:'fixed',hideIdleNodes:false,swimlanesCollapsed:false,selectedAgentId:'dev-coder@core-platform'});prefs.run('restoreDeckPreferences()');
 assert.equal(prefs.run('selectedAgentId'),'dev-coder@core-platform');assert.equal(prefs.run('graphLayoutMode'),'fixed');assert.equal(prefs.run('hideIdleNodes'),false);
});
test('localized fixture data and authentic harness pairs, including terminal prompt, survive language round-trip',()=>{
 const f=fixture();
 f.run("deckLang='en';localizeDemoData('en')");
 const data=f.run('JSON.stringify({agents:AGENTS,queue:LIVE_QITEMS,decisions:RECENT_DECISIONS,lanes:SLICES_LANES,envelopes:PAIR_ENVELOPES})');
 assert.doesNotMatch(data,/[А-Яа-яЁё]/);
 const agents=JSON.parse(f.run('JSON.stringify(AGENTS)'));
 for(const a of agents){if(a.harness==='claude-code')assert.match(a.model,/^claude-/);if(a.harness==='codex')assert.match(a.model,/^gpt-/);if(a.harness==='gemini-cli')assert.match(a.model,/^gemini-/);}
 assert.match(f.run("getDemoTerminalCapture('dev-check@core-platform')"),/1\. Yes, allow once/);
 f.run("deckLang='ru';localizeDemoData('ru')");assert.match(f.run("getDemoTerminalCapture('dev-check@core-platform')"),/1\. Да, разрешить один раз/);
 f.run("deckLang='en';localizeDemoData('en')");assert.doesNotMatch(f.run("getDemoTerminalCapture('dev-coder3@core-platform')"),/[А-Яа-яЁё]/);
});

test('real demo send fallback localizes status and toast through language round trips without transport',async()=>{
 const f=fixture(), status={textContent:''}, toast={textContent:'',style:{}};
 Object.assign(f.context,{DEFAULT_ACTION_COOLDOWN_MS:1800,DEFAULT_DESTRUCTIVE_COOLDOWN_MS:2200});
 f.context.document.documentElement={};
 f.context.document.getElementById=id=>id==='cmdSendStatus'?status:id==='copyToast'?toast:null;
 f.run(`rebuildDemoIntelligence=renderTriageStrip=renderReservoirs=renderWaitRadarAndDecisions=renderTopology=renderInspectorAndScorecards=fetchTerminalCapture=markDemoQuestStep=updateGraphLayoutSwitchUi=updateActiveFilterLabel=syncDemoHeader=()=>{}`);
 for(const [action,text,type] of [['answer_prompt_option','1 Enter','key'],['cancel_prompt','Escape','key'],['wake_parked_seat','Enter','key'],['interrupt_execution','C-c','key'],['compact_context','/compact','raw'],['send_command','hello','raw']]){
  f.run("deckLang='en';localizeDemoData('en')");
  const result=await f.run(`executeApiSend('dev-check@core-platform',${JSON.stringify(text)},${JSON.stringify(type)},'cmdSendStatus',${JSON.stringify(action)})`);
  assert.equal(result.ok,true);assert.equal(result.demo,true);assert.equal(f.calls.length,0);
  assert.match(status.textContent,/Applied .*Postcondition verified/);assert.doesNotMatch(status.textContent+toast.textContent,/[А-Яа-яЁё]/);
  f.run("setDeckLang('ru',true)");assert.match(status.textContent,/Применено .*Результат проверен/);
  if(action!=='compact_context')assert.match(toast.textContent,/[А-Яа-яЁё]/);
  f.run("setDeckLang('en',true)");assert.doesNotMatch(status.textContent+toast.textContent,/[А-Яа-яЁё]/);
 }
 status.textContent='';toast.textContent='Another operation';
 f.run("setDeckLang('ru',true)");assert.equal(status.textContent,'');assert.equal(toast.textContent,'Another operation');
 f.run("renderDemoQuestFeedback(document.getElementById('copyToast'),'budget',3);setDeckLang('en',true)");
 assert.doesNotMatch(toast.textContent,/[А-Яа-яЁё]/);assert.match(toast.textContent,/Mission progress \(3\/3\)/);
 f.run("setDeckLang('ru',true)");assert.match(toast.textContent,/Прогресс квеста \(3\/3\)/);
});

test('copy command stays clipboard-only and its active toast follows EN/RU language changes',()=>{
 const f=fixture(), writes=[], toast={textContent:'',style:{}};
 f.context.navigator.clipboard={writeText:cmd=>{writes.push(cmd);return Promise.resolve();}};
 f.context.document.documentElement={};f.context.document.getElementById=id=>id==='copyToast'?toast:null;
 f.run('updateGraphLayoutSwitchUi=updateActiveFilterLabel=syncDemoHeader=()=>{}');
 for(const lang of ['en','ru']){
  f.run(`setDeckLang('${lang}',true);copyCmd('npx rig-commander@latest')`);
  assert.equal(toast.textContent,(lang==='en'?'Copied: ':'Скопировано: ')+'npx rig-commander@latest');
  f.run(`setDeckLang('${lang==='en'?'ru':'en'}',true)`);
  assert.equal(toast.textContent,(lang==='en'?'Скопировано: ':'Copied: ')+'npx rig-commander@latest');
 }
 assert.deepEqual(writes,['npx rig-commander@latest','npx rig-commander@latest']);assert.equal(f.calls.length,0);
 toast.textContent='Another operation';f.run("setDeckLang('en',true)");assert.equal(toast.textContent,'Another operation');
});

test('Slice 8 Dark Cockpit modals use calm slate glass chrome and responsive mobile bottom-sheet / toolbar rules',async ()=>{
 const css=(await Promise.all(['deck.css','modals.css','mobile.css'].map(f=>fs.readFile(new URL(`../openrig/assets/styles/${f}`,import.meta.url),'utf8')))).join('\n');
 assert.match(css,/\.modal-fleet-card\s*\{[^}]*border:\s*1px solid rgba\(148,\s*163,\s*184,\s*0\.28\);/);
 assert.match(css,/\.modal-terminal-card\s*\{[^}]*border:\s*1px solid rgba\(148,\s*163,\s*184,\s*0\.28\);/);
 assert.match(css,/\.palette-card\s*\{[^}]*border:\s*1px solid rgba\(148,\s*163,\s*184,\s*0\.28\);/);
 assert.match(css,/\/\* Slice 8: Mobile PWA \(390x844\) Dark Cockpit Ergonomics \*\/[\s\S]*?\.gantt-toolbar\s*\{[^}]*overflow-x:\s*auto;/);
 assert.match(css,/\.modal-fleet-card,\s*\n\s*\.modal-terminal-card\s*\{[^}]*border-radius:\s*12px 12px 0 0;/);
 assert.match(css,/@media \(max-width: 640px\)\s*\{[\s\S]*?\.gantt-kpi-legend\s*\{\s*display:\s*none;\s*\}/);
 assert.match(css,/@media \(max-width: 520px\)\s*\{[\s\S]*?\.center-panel-title\s*\{\s*display:\s*none;\s*\}/);
 assert.doesNotMatch(html,/id="modalFleetHeaderTitle"[^>]*color:var\(--cyan\)/);
 assert.doesNotMatch(html,/id="guardrailsModalTitle"[^>]*color:#6ee7b7/);
});

test('Slice 10 Mobile PWA 2.0 overrides desktop collapsed rails, restores bottom dock order, syncs P0/P1 badge, and enforces >=36px/48px touch targets',async ()=>{
 const css=(await Promise.all(['deck.css','mobile.css'].map(f=>fs.readFile(new URL(`../openrig/assets/styles/${f}`,import.meta.url),'utf8')))).join('\n');
 assert.match(css,/body\.mobile-tab-radar \.main-layout #panelLeft\s*\{\s*display:\s*flex !important;/);
 assert.match(css,/body\.mobile-tab-tmux \.main-layout #panelRight\s*\{\s*display:\s*flex !important;/);
 assert.match(css,/body\.demo-mode #centerBottomBar\s*\{\s*order:\s*3;\s*\}/);
 assert.match(css,/\.diag-inline-hitl \.hitl-opt-btn\s*\{[^}]*min-height:\s*48px;/);
 assert.match(css,/\.mobile-nav-badge\.is-warn\s*\{/);
 assert.match(html,/function centerMobileCanvasOnSelectedNode\(\)/);
 assert.match(html,/badge\.classList\.toggle\('is-warn',\s*p0 === 0 && p1 > 0\)/);
});

test('Slice 13 panel polish: hero --tmux-socket toggle, guide verify link, deduplicated Auto-Consent OFF banner, inline 2x/5s badge, and >=24/28px desktop targets',async ()=>{
 const landing=await fs.readFile(new URL('../landing/index.html',import.meta.url),'utf8');
 const guide=await fs.readFile(new URL('../landing/guide.html',import.meta.url),'utf8');
 const css=await fs.readFile(new URL('../openrig/assets/styles/deck.css',import.meta.url),'utf8');
 const insp=await fs.readFile(new URL('../openrig/assets/ui/inspector-view.js',import.meta.url),'utf8');
 const ac=await fs.readFile(new URL('../openrig/assets/ui/auto-consent-view.js',import.meta.url),'utf8');
 assert.match(landing,/id="heroSocketToggle"[^>]*onclick="toggleHeroSocket\(\)"/);
 assert.match(landing,/--tmux-socket agents/);
 assert.match(guide,/id="verify-sigstore"/);
 assert.match(guide,/href="#verify-sigstore"/);
 assert.match(insp,/class="hitl-always-badge"/);
 assert.match(ac,/class="ac-effective-bar"[^>]*><div class="ac-effective-main"/);
 assert.match(css,/\.header-view-capsule \.header-icon\s*\{[^}]*width:\s*28px;\s*height:\s*28px;/);
 assert.match(css,/\.topbar-brand-desktop \.live-dot\s*\{[^}]*min-height:\s*24px;/);
});

test('Slice 22 /demo controllers: ⌘K ! scope jumps to By Epic Gantt and Share Card Epics/Shift mode renders with 0 network calls',async ()=>{
 const RigDomain = await import('../openrig/assets/domain/index.js');
 const RigOntology = await import('../openrig/assets/ontology/index.js');
 const f = fixture('/demo');
 Object.assign(f.context, RigDomain, RigOntology);
 const dom = {
  commandPalette: { classList: { add(){}, remove(){}, contains(){ return true; } } },
  paletteInput: { value: '', placeholder: '', focus(){}, setSelectionRange(){} },
  paletteResults: { innerHTML: '', querySelector(){ return null; }, querySelectorAll(){ return []; } },
  paletteScopeBar: { innerHTML: '' },
  paletteScopeChip: { textContent: '', style: {} },
  paletteFooter: { innerHTML: '' },
  shareCardModal: { classList: { add(){}, remove(){}, contains(){ return true; } } },
  shareCardModalBody: { innerHTML: '' },
  copyToast: { textContent: '', style: {} }
 };
 f.context.document.getElementById = id => dom[id] || null;
 f.run(`deckLang='en'; localizeDemoData('en'); rebuildDemoIntelligence(); renderGantt=()=>{}; renderTopology=()=>{}; syncGanttControlsUi=()=>{}; updateGraphLayoutSwitchUi=()=>{}`);
 f.run(`openCommandPalette('!')`);
 assert.match(dom.paletteScopeBar.innerHTML, /Epics &amp; shifts/);
 assert.match(dom.paletteResults.innerHTML, /Epic:/);
 assert.match(dom.paletteResults.innerHTML, /Active shift:/);
 const epicIdx = f.run(`paletteResults.findIndex(i => i.action && i.action.type === 'gantt_epic')`);
 assert.ok(epicIdx >= 0, 'demo palette must include at least one Epic item');
 f.run(`executePaletteItem(${epicIdx})`);
 assert.equal(f.run('centerViewMode'), 'gantt');
 assert.equal(f.run('ganttGroupBy'), 'epic');
 assert.ok(String(f.run('ganttSearchQuery')).length > 0);

 f.run(`openShareCardModal('epics'); setShareWindow('shift'); toggleShareAnonymize()`);
 assert.match(dom.shareCardModalBody.innerHTML, /EPIC DELIVERY &amp; QA TAX/);
 assert.match(dom.shareCardModalBody.innerHTML, /btnShareModeEpics/);
 assert.equal(f.calls.length, 0, 'simulated /demo palette and share card controls must issue 0 live fetch requests');
});

test('selected rigs survive transient empty/fallback telemetry polls and same-origin /demo visits without localStorage wipe',()=>{
 // 1. Live mode: saved selection survives empty poll and transient fallback catalog, then auto-restores
 const live = fixture('/', { rigFilter: ['streamdonation-pwa', 'rig-commander', 'kernel'] });
 live.run(`restoreDeckPreferences(); renderTriageStrip=renderReservoirs=renderWaitRadarAndDecisions=renderTopology=renderSwimlanes=renderInspectorAndScorecards=renderEdgeXray=updatePaletteTriageBadge=syncTmuxStream=()=>{} `);
 const fullRigs = [
  { rigId: 'streamdonation-pwa', name: 'streamdonation-pwa' },
  { rigId: 'rig-commander', name: 'rig-commander' },
  { rigId: 'kernel', name: 'kernel' },
  { rigId: 'stand-qwen', name: 'stand-qwen' }
 ];
 live.context.__fullRigs = fullRigs;
 live.run(`applyRigCatalog(__fullRigs, [])`);
 assert.deepEqual(JSON.parse(live.run('JSON.stringify(rigSelection)')), ['streamdonation-pwa', 'rig-commander', 'kernel']);

 // Transient empty poll (daemon reconnect)
 live.run(`applyRigCatalog([], [])`);
 assert.deepEqual(JSON.parse(live.context.localStorage.getItem(PREFS_STORAGE_KEY)).rigFilter, ['streamdonation-pwa', 'rig-commander', 'kernel']);

 // Transient universal fallback poll (none of the OpenRig rigs present)
 live.run(`applyRigCatalog([{ rigId: 'standalone-tmux', name: 'standalone-tmux' }], [])`);
 assert.deepEqual(JSON.parse(live.context.localStorage.getItem(PREFS_STORAGE_KEY)).rigFilter, ['streamdonation-pwa', 'rig-commander', 'kernel'], 'transient fallback poll must never overwrite saved rigFilter');

 // Real rigs return -> exact 3 selected rigs automatically restored
 live.run(`applyRigCatalog(__fullRigs, [])`);
 assert.deepEqual(JSON.parse(live.run('JSON.stringify(rigSelection)')), ['streamdonation-pwa', 'rig-commander', 'kernel']);

 // 2. Same-origin /demo visit must NEVER wipe live rigFilter in localStorage and must show demo rigs cleanly
 const demo = fixture('/demo', { rigFilter: ['streamdonation-pwa', 'rig-commander', 'kernel'] });
 demo.run(`restoreDeckPreferences(); applyRigCatalog([{ rigId: 'core-platform', name: 'core-platform' }], [])`);
 assert.equal(demo.run('rigSelection'), 'all', '/demo starts with all demo rigs visible instead of blank []');
 assert.deepEqual(JSON.parse(demo.context.localStorage.getItem(PREFS_STORAGE_KEY)).rigFilter, ['streamdonation-pwa', 'rig-commander', 'kernel'], '/demo must not wipe live rigFilter in localStorage');
});
