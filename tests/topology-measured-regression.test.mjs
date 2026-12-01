import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTopologyLayout } from '../openrig/assets/domain/topology-layout.js';

const names = ['dev-owner', 'senior-architector', 'operator', 'coder', 'coder2', 'coder3', 'coder4', 'coder5', 'check', 'check-argon'];
const agents = names.map(name => ({ id: `${name}@fixture`, displayTitle: name, state: 'working', ctxPct: 82, ctxWindowSize: 475000, callsIn: 380, callsOut: 331 }));
const measuredBoxes = Object.fromEntries(agents.map(a => [a.id, { width: 336, height: 66, tier: 'active', detailed: false }]));
test('fixed mode also reserves measured dormant card sizes without shrinking its active envelope', () => {
  const dormantMeasurements = Object.fromEntries(agents.map(a => [a.id, { ...measuredBoxes[a.id], tier: 'dormant' }]));
  const options = { agents: agents.map(a => ({ ...a, state: 'waiting' })), mode: 'fixed', canvasWidth: 1352, canvasHeight: 840, measuredBoxes: dormantMeasurements };
  const dormant = computeTopologyLayout(options);
  const active = computeTopologyLayout({ ...options, agents, measuredBoxes });
  assert.deepEqual(dormant.positions, active.positions);
});
test('fixed role-grid respects actual card rectangles and remains stable on activity/queue changes', () => {
  const options = { agents, mode: 'fixed', canvasWidth: 1352, canvasHeight: 840, measuredBoxes };
  const result = computeTopologyLayout(options);
  const rects = agents.map(a => {
    const p = result.positions[a.id];
    const x = p.x * result.canvasWidth / 100, y = p.y * result.canvasHeight / 100;
    assert.ok(x >= 168 && x <= result.canvasWidth - 168, `${a.id} clips at ${x - 168}`);
    assert.ok(y >= 33 && y <= result.canvasHeight - 33, `${a.id} clips vertically`);
    return { x, y };
  });
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    assert.ok(Math.abs(rects[i].x - rects[j].x) >= 336 || Math.abs(rects[i].y - rects[j].y) >= 66, `${i}/${j} overlap`);
  }
  const changed = computeTopologyLayout({ ...options, agents: agents.map(a => ({ ...a, state: 'idle' })), edges: [{ from: agents[0].id, to: agents[1].id, queueStatus: 'pending' }] });
  assert.deepEqual(changed.positions, result.positions);
});
