import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOntologySnapshot } from '../openrig/assets/ontology/snapshot.js';
import { renderCurrentTaskHtml, renderWarningSignsHtml } from '../openrig/assets/ui/inspector-view.js';
import { renderStateIndicatorHtml } from '../openrig/assets/ui/topology-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';

const now = Date.UTC(2026, 10, 30, 5);
const id = 'reviewer@fixture';
function observe(lifecycle, activity, overrides = {}, payload = {}, prev = null) {
  const node = { canonicalSessionName: id, lifecycleState: lifecycle, agentActivity: { state: activity },
    contextUsage: { source: 'transcript', sampledAt: new Date(now).toISOString(), usedPercentage: 0 },
    ...overrides };
  const snapshot = buildOntologySnapshot({nodes:[node], ...payload}, prev, now);
  return {snapshot, agent:{id,...snapshot.seats[0],...snapshot.sessionsBySeatId[id]}};
}
for (const lang of ['en','ru']) test('Inspector lifecycle, task and warning evidence in '+lang, () => {
  const view = ({snapshot,agent}) => {
    const ctx = {deckLang:lang,td:(k,v)=>tDeck(lang,k,v),isLive:true,ontologySnapshot:snapshot,
      escapeHtml:String,shortSeat:String,lastScreenBySeat:{},liveScreenCapture:'',
      queueItems:[],liveIntel:{allFindings:[]},ageLabel:String};
    return [renderStateIndicatorHtml(agent,ctx),renderCurrentTaskHtml(ctx,agent),renderWarningSignsHtml(ctx,agent)];
  };
  const offline = observe('detached','working',{sessionStatus:'stopped',activityState:{display:'working'}});
  assert.equal(offline.agent.hasLivePane,false);
  const [status,task,warning] = view(offline);
  assert.match(status,/Disconnected|Отключ/);assert.doesNotMatch(task,/Waiting for work|Ожидает задачу|WORKING IN TERMINAL/);
  assert.doesNotMatch(warning,/nominal|штатно/);
  const unknown=view(observe('running','unknown'));
  assert.doesNotMatch(unknown[0],/Disconnected|Отключ/);
  assert.match(unknown[1],/unknown|неизвестна/i);
  const idle = observe('running','idle',{}, {}, offline.snapshot);
  assert.equal(idle.agent.hasLivePane,true);assert.match(view(idle)[1],/Waiting for work|Ожидает задачу/);
  assert.match(view(observe('running','working'))[1],/WORKING IN TERMINAL|РАБОТАЕТ В ТЕРМИНАЛЕ/);
  assert.match(view(observe('running','unknown',{activityState:{needsInput:{count:1,reason:'fixture-input'}}}))[1],/fixture-input|^$/);
  assert.match(view(observe('running','idle',{}, {parkedSeats:{[id]:{heldCount:2,unhealthyHeldCount:0}}}))[1],/Held work items: 2|Задач на удержании: 2/);
  const row={qitemId:'held',state:'in-progress',sourceSession:'owner@fixture',destinationSession:id,summary:'Retained work item'};
  assert.match(view(observe('detached','unknown',{}, {activeQueue:[row]}))[1],/Retained work item/);
});

test('retained samples stay distinct from live context and cannot create a live critical finding', () => {
  for (const [lifecycle,age] of [['detached',0],['running',3600000]]) {
    const {agent,snapshot}=observe(lifecycle,'unknown',{contextUsage:{source:'transcript',usedPercentage:79,sampledAt:new Date(now-age).toISOString()}});
    assert.equal(agent.retainedCtxPct,79);assert.equal(agent.ctxPct,null);
    assert.equal(snapshot.situations.some(s=>s.category==='context'),false);
  }
  const zero=observe('running','idle').agent;
  assert.equal(zero.ctxPct,0);assert.equal(zero.retainedCtxPct,null);
  assert.equal(observe('running','idle',{contextUsage:null}).agent.ctxPct,null);
});

test('exited recoverable intentionallyStopped seat is classified disconnected with retained context', () => {
  const stopped = observe('recoverable', 'unknown', {
    sessionStatus: 'exited',
    intentionallyStopped: true,
    contextUsage: { source: 'transcript', usedPercentage: 4, sampledAt: new Date(now).toISOString() }
  });
  assert.equal(stopped.agent.operationalState, 'disconnected');
  assert.equal(stopped.agent.hasLivePane, false);
  assert.equal(stopped.agent.intentionallyStopped, true);
  assert.equal(stopped.agent.ctxPct, null);
  assert.equal(stopped.agent.retainedCtxPct, 4);
});
