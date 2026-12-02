import test from 'node:test';
import assert from 'node:assert/strict';
import { planRadarBatchActions, executeBatchActionPlan } from '../openrig/assets/domain/batch-actions.js';
import { renderWaitRadarListHtml } from '../openrig/assets/ui/radar-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';

const mkCtxItem = (seatId, transport = 'tmux_raw', actionId = 'compact_context') => ({
  prio: 0.8,
  kind: 'ctx',
  category: 'blocker',
  seatId,
  from: seatId,
  slice: 'CTX 78%',
  state: 'overheat',
  summary: 'CTX 78%',
  action: { id: actionId, transport, seatId, payload: '/compact', label: '/compact' }
});

const mkParkedItem = (seatId) => ({
  prio: 1.1,
  kind: 'parked',
  category: 'blocker',
  seatId,
  from: seatId,
  slice: 'parked',
  state: 'PARKED',
  summary: 'No live wake',
  action: { id: 'wake_parked_seat', transport: 'tmux_key', seatId, payload: 'Enter', label: 'Wake' }
});

const mkShellItem = (seatId) => ({
  prio: 1.1,
  kind: 'shell',
  category: 'blocker',
  seatId,
  from: seatId,
  slice: 'shell',
  state: 'SHELL',
  summary: 'Exited to shell',
  action: { id: 'copy_restart_shell', transport: 'resilience_modal', seatId, payload: '', label: 'Restart' }
});

test('planRadarBatchActions groups 2+ homogeneous seats, deduplicates seats, skips Pi clipboard actions, and respects safety guards', () => {
  // Single seat per category produces no batch actions
  assert.deepEqual(planRadarBatchActions([mkCtxItem('a@rig'), mkParkedItem('b@rig'), mkShellItem('c@rig')]), []);

  const items = [
    mkCtxItem('coder1@rig'),
    mkCtxItem('coder1@rig'), // duplicate seat must be deduplicated
    mkCtxItem('coder2@rig'),
    mkCtxItem('pi-agent@rig', 'clipboard', 'copy_restart_seat'), // Pi rotation is excluded from tmux /compact batch
    mkParkedItem('park1@rig'),
    mkParkedItem('park2@rig'),
    mkShellItem('sh1@rig'),
    mkShellItem('sh2@rig')
  ];

  const plans = planRadarBatchActions(items);
  assert.equal(plans.length, 3);
  assert.deepEqual(plans.map(p => p.id), ['batch_compact_ctx', 'batch_wake_parked', 'batch_hygiene_shells']);
  assert.deepEqual(plans[0].seatIds, ['coder1@rig', 'coder2@rig']);
  assert.equal(plans[0].disabled, false);

  // --read-only disables write batches but keeps interactive Hygiene modal enabled
  const roPlans = planRadarBatchActions(items, { readOnly: true });
  assert.equal(roPlans.find(p => p.id === 'batch_compact_ctx').disabled, true);
  assert.equal(roPlans.find(p => p.id === 'batch_compact_ctx').disabledReason, 'read_only');
  assert.equal(roPlans.find(p => p.id === 'batch_wake_parked').disabled, true);
  assert.equal(roPlans.find(p => p.id === 'batch_hygiene_shells').disabled, false);

  // Fleet safety pause disables write batches with reason='paused'
  const pausedPlans = planRadarBatchActions(items, { paused: true });
  assert.equal(pausedPlans.find(p => p.id === 'batch_compact_ctx').disabledReason, 'paused');
});

test('executeBatchActionPlan dispatches seats sequentially, aggregates partial failures, blocks disabled plans, and opens hygiene modal', async () => {
  const plans = planRadarBatchActions([
    mkCtxItem('coder1@rig'),
    mkCtxItem('coder2@rig'),
    mkShellItem('sh1@rig'),
    mkShellItem('sh2@rig')
  ]);

  const seen = [];
  const res = await executeBatchActionPlan(plans[0], {
    dispatchSeat: async (seatId, plan) => {
      seen.push(`${seatId}:${plan.payload}`);
      return seatId === 'coder1@rig' ? { ok: true } : { ok: false, error: 'busy' };
    }
  });
  assert.deepEqual(seen, ['coder1@rig:/compact', 'coder2@rig:/compact']);
  assert.equal(res.attempted, 2);
  assert.equal(res.succeeded, 1);
  assert.equal(res.failed, 1);
  assert.equal(res.ok, false);

  let modalOpened = false;
  const modalRes = await executeBatchActionPlan(plans[1], {
    openHygienePlan: () => { modalOpened = true; }
  });
  assert.equal(modalOpened, true);
  assert.equal(modalRes.ok, true);
  assert.equal(modalRes.modalOpened, true);

  const roPlan = planRadarBatchActions([mkCtxItem('a@r'), mkCtxItem('b@r')], { readOnly: true })[0];
  const blockedRes = await executeBatchActionPlan(roPlan, {
    dispatchSeat: async () => { throw new Error('should not be called'); }
  });
  assert.equal(blockedRes.blocked, true);
  assert.equal(blockedRes.reason, 'read_only');
});

test('renderWaitRadarListHtml renders batch bar, 2-step confirm arm state, and SHELL recovery plan button in EN & RU', () => {
  const items = [
    mkCtxItem('coder1@rig'),
    mkCtxItem('coder2@rig'),
    mkShellItem('sh1@rig'),
    mkShellItem('sh2@rig')
  ];
  for (const lang of ['en', 'ru']) {
    const td = (k, v) => tDeck(lang, k, v);
    const base = renderWaitRadarListHtml(items, { td, lang });
    assert.ok(base.html.includes('id="radarBatchBar"'));
    assert.ok(base.html.includes(td('radar.batchCompact', { n: 2 })));
    assert.ok(base.html.includes('data-batch-id="batch_hygiene_shells"'));
    assert.ok(base.html.includes(td('radar.batchShellPlan', { n: 2 })));
    assert.equal(base.batchPlans.length, 2);

    const armed = renderWaitRadarListHtml(items, { td, lang, armedBatchId: 'batch_compact_ctx' });
    assert.ok(armed.html.includes('class="radar-batch-btn is-armed"'));
    assert.ok(armed.html.includes(td('radar.batchConfirm', { n: 2 })));

    const ro = renderWaitRadarListHtml(items, { td, lang, batchContext: { readOnly: true } });
    assert.ok(ro.html.includes('data-batch-id="batch_compact_ctx" disabled'));
    assert.ok(ro.html.includes(td('radar.batchBlockedReadOnly')));
  }
});
