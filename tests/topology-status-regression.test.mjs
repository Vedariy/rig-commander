import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderStateIndicatorHtml } from '../openrig/assets/ui/topology-view.js';
import { classifySeatOperationalState } from '../openrig/assets/ontology/snapshot.js';

const escapeHtml = value => String(value ?? '');
test('unknown or absent telemetry never renders sleeping; known idle still does', () => {
  for (const liveNode of [{ agentActivity: { state: 'unknown' } }, {}, { activityState: { display: 'unrecognized' } }]) {
    const state = classifySeatOperationalState(liveNode, null, null);
    assert.equal(state.state, 'unknown');
    const html = renderStateIndicatorHtml(state, { escapeHtml });
    assert.ok(!html.includes('zzz-anim'));
    assert.ok(!html.includes('IDLE'));
  }
  const idle = classifySeatOperationalState({ agentActivity: { state: 'idle' } }, null, null);
  assert.match(renderStateIndicatorHtml(idle, { escapeHtml }), /zzz-anim/);
});
test('held work is not evidence that an unknown harness is sleeping', () => {
  const state = classifySeatOperationalState({ agentActivity: { state: 'unknown' } }, { heldCount: 1, unhealthyHeldCount: 0 }, null);
  assert.equal(state.state, 'unknown');
  assert.ok(!renderStateIndicatorHtml(state, { escapeHtml }).includes('zzz-anim'));
});
test('missing or invalid task count is not invented as zero tasks', () => {
  for (const count of [undefined, null, -1, NaN, 'unknown']) {
    const html = renderStateIndicatorHtml({ state: 'working', assignedWorkCount: count }, { escapeHtml, deckLang: 'en' });
    assert.ok(html.includes('Working'));
    assert.ok(!html.includes('0 tasks'), html);
  }
});
test('working nodes show a beating heart and explicit localized task counts', () => {
  for (const id of ['coder@fixture', 'standalone']) {
    for (const [count, ru, en] of [[0, '0 задач', '0 tasks'], [1, '1 задача', '1 task'], [2, '2 задачи', '2 tasks'], [5, '5 задач', '5 tasks'], [11, '11 задач', '11 tasks'], [21, '21 задача', '21 tasks'], [22, '22 задачи', '22 tasks']]) {
      for (const [deckLang, label] of [['en', `Working · ${en}`], ['ru', `Работает · ${ru}`]]) {
        const html = renderStateIndicatorHtml({ id, state: 'working', assignedWorkCount: count }, { escapeHtml, deckLang });
        assert.match(html, /[♥❤]/u);
        assert.match(html, /class="heart-anim"/);
        const css = readFileSync(new URL('../openrig/assets/styles/deck.css', import.meta.url), 'utf8');
        assert.match(css, /\.heart-anim\s*\{[^}]*animation:\s*heartbeat-pulse[^;]*infinite/s);
        assert.ok(html.includes(label), html);
        assert.ok(!html.includes('>●<'));
      }
    }
  }
});
