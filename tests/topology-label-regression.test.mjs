import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTopologyEdgesHtml } from '../openrig/assets/ui/topology-view.js';

function render(nodes, cw = 800, ch = 500, label = 'streamer-guide-1b') {
  return renderTopologyEdgesHtml({ edges: Array.from({ length: 5 }, () => ({ from: 'source@fixture', to: 'target@fixture', slice: label, queueStatus: 'live' })), nodeMap: Object.fromEntries(nodes.map(n => [n.id, { ...n, x: n.cx / cw * 100, y: n.cy / ch * 100 }])), collapsedIdleIds: new Set(), currentRigFilter: 'all', cw, ch, boxSizes: Object.fromEntries(nodes.map(n => [n.id, { hw: n.hw, hh: n.hh }])), layoutResult: { tiers: {} }, deckLang: 'en', shortSeat: x => x, escapeHtml: x => String(x ?? '') });
}
function badges(html) {
  return [...html.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]+edge-badge-bg/g)].map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
}
test('parallel long edge badges clear both endpoint cards, third cards and canvas bounds', () => {
  for (const [cw, ch, nodes] of [[800, 500, [{ id: 'source@fixture', cx: 300, cy: 200, hw: 168, hh: 33 }, { id: 'target@fixture', cx: 400, cy: 290, hw: 168, hh: 33 }]], [700, 400, [{ id: 'source@fixture', cx: 175, cy: 45, hw: 168, hh: 33 }, { id: 'target@fixture', cx: 520, cy: 330, hw: 168, hh: 33 }, { id: 'third@fixture', cx: 340, cy: 180, hw: 120, hh: 50 }]]]) {
    const rects = badges(render(nodes, cw, ch));
    assert.equal(rects.length, 5);
    for (const r of rects) {
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= cw && r.y + r.h <= ch, JSON.stringify(r));
      for (const n of nodes) assert.ok(r.x + r.w <= n.cx - n.hw - 10 || r.x >= n.cx + n.hw + 10 || r.y + r.h <= n.cy - n.hh - 10 || r.y >= n.cy + n.hh + 10, `badge overlaps ${n.id}: ${JSON.stringify(r)}`);
    }
  }
});
