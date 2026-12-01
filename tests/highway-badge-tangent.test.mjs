import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAdaptiveEdgePath, placeEdgeBadgeRect } from '../openrig/assets/domain/topology-layout.js';
import { renderTopologyEdgesHtml } from '../openrig/assets/ui/topology-view.js';

const line = (x1, y1, x2, y2) => ({ p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const place = (route, options = {}) => placeEdgeBadgeRect({
  route,
  width: 100, height: 18, canvasWidth: 600, canvasHeight: 500, ...options
});
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} differs from ${b}`);

test('one rigid transform contains the plate and complete label on a diagonal highway', () => {
  const html = renderTopologyEdgesHtml({
    edges: [{ from: 'a', to: 'b', queueStatus: 'live', slice: 'review' }],
    nodeMap: { a: { id:'a', x:12, y:12 }, b: { id:'b', x:85, y:78 } },
    collapsedIdleIds: new Set(), currentRigFilter: 'all', cw: 800, ch: 550,
    boxSizes: {}, layoutResult: { tiers:{} }, deckLang:'en', shortSeat:x=>x, escapeHtml:String
  });
  assert.match(html, /<g [^>]*transform="[^"]*rotate\([^0][^)]*\)[^"]*"[^>]*>\s*<rect[^>]*edge-badge-bg[^>]*\/>\s*<text[^>]*edge-badge-text[^>]*>📨 review<\/text>\s*<\/g>/u);
});

test('straight, reverse and vertical labels use the upright direction and the route midpoint', () => {
  for (const [x1,y1,x2,y2,degrees] of [[100,100,400,100,0],[400,100,100,100,0],
    [100,100,400,400,45],[400,400,100,100,45],[200,70,200,430,90],[200,430,200,70,90]]) {
    const b = place(line(x1,y1,x2,y2));
    near(b.cx,(x1+x2)/2); near(b.cy,(y1+y2)/2); near(b.angle,degrees);
  }
  assert.equal(place(line(200,200,200,200)),null);
});

test('both S routes, obstacle detours and parallel lanes use their actual cubic and landing lead', () => {
  for (const [kind, cx2, cy2, extra] of [
    ['s-vertical',510,370,{}], ['s-horizontal',470,235,{}],
    ['avoid',530,100,{obstacles:[{cx:310,cy:100,hw:40,hh:20}]}],
    ['parallel',530,240,{parallelIndex:1}]
  ]) {
    const route = computeAdaptiveEdgePath({cx1:80,cy1:100,cx2,cy2,sz1:{hw:28,hh:18},sz2:{hw:28,hh:18},...extra});
    assert.equal(route.kind,kind);
    const {p1,c1,c2,p2Lead:end} = route;
    const b = place(route);
    for (const [key,actual] of [['x',b.cx],['y',b.cy]]) near(actual,(p1[key]+3*c1[key]+3*c2[key]+end[key])/8);
    const derivative = k => end[k]+c2[k]-c1[k]-p1[k];
    near(b.angle,Math.atan2(derivative('y'),derivative('x'))*180/Math.PI);
    if (kind.startsWith('s-')) assert.ok(Math.abs(b.angle-Math.atan2(cy2-100,cx2-80)*180/Math.PI)>8);
  }
});

test('a rotated tip clears a port by sliding along the route and stays inside the canvas', () => {
  const route = line(150,150,350,350);
  const b = place(route,{obstacles:[{cx:282,cy:282,hw:4,hh:4}]});
  assert.ok(b); assert.ok(Math.abs(b.cx-250)>10); near(b.cy,b.cx); near(b.angle,45);
  assert.equal(place(line(40,20,40,55),{canvasHeight:80}),null);
  assert.ok(place(line(25,85,25,215),{canvasWidth:50}));
  assert.equal(place(route,{obstacles:[{cx:250,cy:250,hw:150,hh:150}]}),null);
});

test('the rotated ends of an already placed badge exclude the next badge', () => {
  const vertical = place(line(250,170,250,330));
  const next = place(line(100,290,400,290),{obstacles:[vertical]});
  assert.ok(next); assert.ok(Math.abs(next.cx-250)>=70); near(next.cy,290);
});
