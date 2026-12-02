import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRigPicker } from '../openrig/assets/ui/rig-picker.js';

import { loadDeckScriptsSync } from './helpers/load-deck-scripts.mjs';

// Exercise the actual ordinary-entry reset before the actual picker initializer.
// The full intercepted Chromium fixture covers real DOM mounting and telemetry.
test('ordinary live startup clears sample fleet without destroying the rig picker', () => {
  const script = loadDeckScriptsSync();
  const match = script.match(/if \(!IS_OFFLINE_DEMO\) \{\n  AGENTS\.length = 0;[\s\S]*?\n\}/);
  assert.ok(match, 'ordinary-entry initialization exists');
  const button = { onclick: null };
  const group = { addEventListener() {} };
  let intact = true;
  const root = {
    querySelector(selector) { return intact ? selector === 'button' ? button : group : null; },
    replaceChildren() { intact = false; },
    addEventListener() {},
  };
  const globals = {
    IS_OFFLINE_DEMO: false,
    AGENTS: [{}], EDGES: [{}], LIVE_QITEMS: [{}], RECENT_DECISIONS: [{}], SLICES_LANES: [{}],
    PAIR_ENVELOPES: { sample: [{}] }, selectedAgentId: 'sample@demo',
    document: { getElementById: id => id === 'rigFilterSelect' ? root : null },
    Option: class Option {},
  };
  vm.runInNewContext(match[0], globals);
  for (const key of ['AGENTS', 'EDGES', 'LIVE_QITEMS', 'RECENT_DECISIONS', 'SLICES_LANES']) assert.equal(globals[key].length, 0, key);
  assert.equal(Object.keys(globals.PAIR_ENVELOPES).length, 0);
  assert.equal(globals.selectedAgentId, '');
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  try {
    globalThis.document = { addEventListener() {} };
    globalThis.window = { addEventListener() {} };
    createRigPicker(root, () => {});
    assert.equal(typeof button.onclick, 'function', 'picker initializer binds the preserved trigger');
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});
