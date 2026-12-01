import test from 'node:test';
import assert from 'node:assert/strict';
import { getSeatContextualActions, resolveActionFromFinding } from '../openrig/assets/ontology/actions.js';
import { createResilienceController } from '../openrig/assets/ui/resilience-view.js';
import { buildDemoResilienceScenario } from '../openrig/assets/domain/resilience-model.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';
import { renderOntologyActionBtn } from '../openrig/assets/ui/inspector-view.js';

// Legacy action IDs stay compatible with stored evaluator verdicts; transport must be honest.
test('all shell restart entry points open a recovery plan instead of copying or sending Enter', () => {
  const seat = { id: 'dev-coder@demo-fleet', shellExited: true, harness: 'terminal', state: 'waiting', parkedData: { parked: true } };
  const actions = [
    ...getSeatContextualActions(seat),
    ...['wake_seat', 'nudge_queue'].map(kind => resolveActionFromFinding({ kind, seatTarget: seat.id }, seat))
  ];
  assert.equal(actions.length, 3);
  for (const action of actions) {
    assert.equal(action.id, 'copy_restart_shell');
    assert.equal(action.transport, 'resilience_modal');
    assert.equal(action.seatId, seat.id);
  }
});

function fixture({ demo = false, isLive = () => true } = {}) {
  const calls = [], listeners = new Map();
  const root = { innerHTML: '', addEventListener() {}, removeEventListener() {} };
  const modalRoot = { innerHTML: '', addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener() {} };
  const ui = createResilienceController({ root, modalRoot, demo, isLive, td: (key, vars) => tDeck('en', key, vars),
    getJson: async () => { calls.push(['GET']); return buildDemoResilienceScenario('recovered'); },
    postJson: async (endpoint, body) => {
      calls.push([endpoint, body]);
      if (endpoint.endsWith('/plan')) return { plan: { ...body, supported: true, targetSeats: [body.target], targetRigs: [],
        commandPreview: `rig seat launch ${body.target} --fresh --stop --json` }, planHash: 'seat-plan', expiresAt: new Date(Date.now() + 60_000).toISOString() };
      return { receipt: { status: 'unknown' } };
    }, copyCommand: () => assert.fail('restart must not use clipboard') });
  ui.setStatus(buildDemoResilienceScenario('recovered'));
  const click = async (action, extra = {}) => listeners.get('click')({ target: { closest: () => ({ dataset: { resilienceAction: action, ...extra } }) } });
  return { ui, modalRoot, calls, click };
}

test('opening a shell recovery reviews the exact seat; only separate confirmation executes it', async () => {
  const x = fixture();
  await x.ui.openSeatPlan('dev-coder@demo-fleet');
  assert.deepEqual(x.calls, [['/api/resilience/plan', { providerId: 'openrig', scope: 'seat', target: 'dev-coder@demo-fleet' }]]);
  assert.equal(x.ui.getState().phase, 'preview');
  assert.match(x.modalRoot.innerHTML, /new conversation/i);
  assert.match(x.modalRoot.innerHTML, /Cmd 📋/);
  assert.match(x.modalRoot.innerHTML, /dev-coder@demo-fleet/);
  await x.click('confirm', { planHash: 'seat-plan' });
  assert.deepEqual(x.calls[1], ['/api/resilience/resurrect', { providerId: 'openrig', scope: 'seat', target: 'dev-coder@demo-fleet', confirmed: true, planHash: 'seat-plan' }]);
  assert.equal(x.ui.getState().receipt.status, 'unknown');
});

test('offline seat preview names only the chosen seat and never calls live APIs', async () => {
  const x = fixture({ demo: true, isLive: () => false });
  await x.ui.openSeatPlan('dev-coder@demo-fleet');
  const plan = x.ui.getState().planResponse.plan;
  assert.deepEqual(plan.targetSeats, ['dev-coder@demo-fleet']);
  assert.deepEqual(plan.targetRigs, []);
  assert.match(plan.commandPreview, /^rig seat launch dev-coder@demo-fleet --fresh --stop/);
  x.ui.cancel();
  await x.click('confirm');
  assert.equal(x.ui.getState().phase, 'closed');
  assert.deepEqual(x.calls, []);
});

test('demo confirmation reports only the reviewed seat, never an unrelated fleet recovery', async () => {
  const x = fixture({ demo: true, isLive: () => false });
  await x.ui.openSeatPlan('dev-coder@demo-fleet');
  await x.click('confirm');
  assert.deepEqual(x.ui.getState().receipt.rigs, []);
  assert.deepEqual(x.ui.getState().receipt.seats, [{ target: 'dev-coder@demo-fleet', status: 'restored' }]);
  assert.deepEqual(x.calls, []);
});

test('restart labels and safety warning are localized; remaining command copies have an explicit Cmd suffix', () => {
  for (const lang of ['en', 'ru']) {
    const ctx = { deckLang: lang, td: (key, vars) => tDeck(lang, key, vars), escapeHtml: value => String(value), getControlLockAttrs: () => '' };
    const desc = getSeatContextualActions({ id: 'dev-coder@demo-fleet', shellExited: true })[0];
    const html = renderOntologyActionBtn(ctx, desc);
    assert.ok(html.includes(tDeck(lang, 'triage.restartShell')));
    assert.ok(html.includes(tDeck(lang, 'resilience.previewTitle')));
    const copy = renderOntologyActionBtn(ctx, { id: 'copy_restart_seat', transport: 'clipboard', payload: 'rig seat launch ...', label: 'Rotate Pi' });
    assert.match(copy, /Cmd 📋/);
    assert.notEqual(tDeck(lang, 'resilience.freshSeatWarning'), 'resilience.freshSeatWarning');
  }
});
