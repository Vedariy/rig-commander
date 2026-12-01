import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTopologyEdgesHtml } from '../openrig/assets/ui/topology-view.js';

function render(nodes, cw = 800, ch = 500, label = 'streamer-guide-1b') {
  return renderTopologyEdgesHtml({ edges: Array.from({ length: 5 }, () => ({ from: 'source@fixture', to: 'target@fixture', slice: label, queueStatus: 'live', statusTooltip: 'Owner is reviewing the handoff' })), nodeMap: Object.fromEntries(nodes.map(n => [n.id, { ...n, x: n.cx / cw * 100, y: n.cy / ch * 100 }])), collapsedIdleIds: new Set(), currentRigFilter: 'all', cw, ch, boxSizes: Object.fromEntries(nodes.map(n => [n.id, { hw: n.hw, hh: n.hh }])), layoutResult: { tiers: {} }, deckLang: 'en', shortSeat: x => x, escapeHtml: x => String(x ?? '') });
}
function corners(cx, cy, hw, hh, angle = 0) {
  const a = angle * Math.PI / 180;
  return [[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]].map(([x,y]) => [
    cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)
  ]);
}

function separated(a, b, gap) {
  return [a,b].some(poly => poly.some(([x,y], i) => {
    const [nx,ny] = poly[(i+1)%4];
    const len = Math.hypot(nx-x,ny-y);
    const project = ([px,py]) => (px*(y-ny)+py*(nx-x))/len;
    const aa = a.map(project), bb = b.map(project);
    return Math.min(...aa)-Math.max(...bb)>=gap || Math.min(...bb)-Math.max(...aa)>=gap;
  }));
}

test('parallel long labels clear both cards, third cards, earlier labels and canvas or fall back to titles', () => {
  const node = (seat,cx,cy,hw,hh) => ({id:seat+'@fixture',cx,cy,hw,hh});
  for (const [cw,ch,nodes,minimum] of [
    [800,500,[node('source',300,200,168,33),node('target',400,290,168,33)],0],
    [700,400,[node('source',175,45,168,33),node('target',520,330,168,33),node('third',340,180,120,50)],2],
    [1200,700,[node('source',100,120,40,20),node('target',1090,520,40,20)],5]
  ]) {
    const html = render(nodes,cw,ch);
    const titles = [...html.matchAll(/<title>([^<]+)<\/title>/g)].map(match => match[1]);
    assert.equal(titles.length, 5);
    assert.ok(titles.every(title => title.includes('Owner is reviewing the handoff')));
    const boxes = nodes.map(n => corners(n.cx,n.cy,n.hw,n.hh));
    const badges = [...html.matchAll(/<g transform="translate\(([^ ]+) ([^)]+)\) rotate\(([^)]+)\)">\s*<rect[^>]* width="([^"]+)" height="([^"]+)"/g)];
    if (minimum === 0) {
      assert.equal(badges.length, 0);
      assert.ok(titles.every(title => title.includes('📨 streamer-guide-1b')), 'hidden labels retain both slice and status');
    }
    assert.ok(badges.length >= minimum);
    for (const [,cx,cy,angle,w,h] of badges) {
      const badge = corners(+cx,+cy,w/2,h/2,+angle);
      assert.ok(badge.every(([x,y])=>x>=0 && x<=cw && y>=0 && y<=ch));
      assert.ok(boxes.every(box=>separated(badge,box,10)),'rotated badge clears every obstacle');
      boxes.push(badge);
    }
  }
});
