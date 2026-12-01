import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRigScope, reconcileRigSelection, seatInRigScope } from '../openrig/assets/domain/rig-scope.js';
import { loadDeckPrefs, saveDeckPrefs } from '../openrig/assets/domain/preferences.js';
import { normalizeGanttSpans } from '../openrig/assets/domain/gantt-model.js';
import { computeModelPools } from '../openrig/assets/ontology/snapshot.js';
import { buildShareCardModel } from '../openrig/assets/domain/share-card.js';
import { registerGitShiftRoutes } from '../openrig/lib/routes/git-shift.mjs';
import { ShiftHistoryStore } from '../openrig/lib/shift-history.mjs';

const rigs = ['East', 'West', 'South'].map((name, i) => ({ rigId: 'id-' + i, name }));
const seats = rigs.map((r, i) => ({ seatId: 'check@unit-' + i, rigId: r.rigId }));
const agents = seats.map(({seatId}, i) => ({ id: seatId, shortName: 'check', state: 'working',
  model: 'codex', ctxPct: 10 + i, usage: { totalTokens: 100 * (i + 1), estUsd: i + 1 } }));
const some = ['id-0', 'id-2'];

test('saved names migrate to IDs, unrelated preferences survive, and an explicit selection follows removals only', () => {
  const values = new Map();
  const store = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  saveDeckPrefs(store, { rigFilter: 'East', calmMode: true });
  assert.deepEqual(reconcileRigSelection(loadDeckPrefs(store).rigFilter, rigs), ['id-0']);
  for (const selection of [some, [], 'all']) {
    saveDeckPrefs(store, { rigFilter: selection });
    assert.deepEqual(loadDeckPrefs(store).rigFilter, selection);
    assert.equal(loadDeckPrefs(store).calmMode, true);
  }
  const renamed = [{...rigs[2], name:'New label'}, {rigId:'new', name:'East'}];
  assert.deepEqual(reconcileRigSelection(some, renamed), ['id-2']);
  assert.deepEqual(reconcileRigSelection([], renamed), []);
  assert.equal(reconcileRigSelection('all', renamed), 'all');
});

test('stable IDs scope Gantt destinations, model pool spend, share counts and seat lookups', () => {
  const nowMs = Date.now();
  const items = seats.map(({seatId}, i) => ({ id:'q'+i, from:seatId, to:seatId,
    slice:'fixture', createdAt:new Date(nowMs-4000).toISOString(), endAt:new Date(nowMs-100).toISOString() }));
  for (const [selection, ids, tokens] of [[some,[0,2],400],[[],[],0],['all',[0,1,2],600]]) {
    const scope = buildRigScope(selection, rigs, seats);
    const visible = ids.map(i => seats[i].seatId);
    assert.deepEqual(agents.filter(a=>seatInRigScope(scope,a.id)).map(a=>a.id), visible);
    const model = normalizeGanttSpans(items, { rigFilter:scope, nowMs });
    assert.deepEqual(model.spans.map(s=>s.to).sort(), [...visible].sort());
    assert.equal(computeModelPools(agents, scope).reduce((n,p)=>n+p.totalTokens,0),tokens);
    assert.equal(buildShareCardModel({agents, rigFilter:scope, ganttItems:items, nowMs}).seatCount,visible.length);
  }
});

test('digest uses fleet acquisition and filters repeated IDs before limiting history or summing scoped metrics', async () => {
  const endpoints = {}, acquisitions = [];
  const now = Date.now();
  const store = new ShiftHistoryStore();
  store.events = [0,2,1].map(i=>({ tsMs:now-300+i, rigId:rigs[i].rigId, seatId:seats[i].seatId, kind:'signal', title:rigs[i].name }));
  const snapshot = { availableRigs:rigs, nodes:seats.map(s=>({canonicalSessionName:s.seatId,rigId:s.rigId})),
    activeQueue:seats.map(s=>({sourceSession:s.seatId,destinationSession:s.seatId})),
    seatUsage:Object.fromEntries(agents.map(a=>[a.id,a.usage])), intelligence:{healthScore:99}, fleetUsageSummary:{totalTokens:99999} };
  registerGitShiftRoutes({get:(k,cb)=>{endpoints[k]=cb;}, post(){}}, {getTelemetryBundle:async rig=>{
    acquisitions.push(rig);return { payload:snapshot };
  },shiftHistory:store, actionAudit:{list:()=>[]}});
  for (const [query,count,expectedTokens] of [['scope=selected&rigId=id-0&rigId=id-2',2,400],['scope=selected',0,0]]) {
    let result;
    await endpoints['/api/digest']({url:new URL('http://fixture/api/digest?'+query),json:(_,data)=>{result=data.digest;}});
    assert.equal(result.kpis.openQueueCount,count);
    assert.equal(result.timeline.length,count);
    assert.equal(result.kpis.totalTokens,expectedTokens);
    assert.equal(result.healthScore,null);
  }
  assert.deepEqual(acquisitions,['all','all']);
  assert.equal(store.queryEvents({rigId:buildRigScope(some,rigs,seats),limit:1})[0].rigId,'id-2');
});
