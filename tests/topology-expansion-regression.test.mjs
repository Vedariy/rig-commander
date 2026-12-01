import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderTopology, renderTopologyEdgesHtml } from '../openrig/assets/ui/topology-view.js';

function fixture(fresh = false, checkRig = 'fixture', names = ['owner', 'coder', 'check']) {
  const agents = names.map(name => ({ id: `${name}@${['check', 'operator'].includes(name) ? checkRig : 'fixture'}`, shortName: name, state: 'working', x: 50, y: 50, ctxPct: 20 }));
  const classList = { contains: () => false, toggle() {} };
  const nodes = agents.map(a => {
    const attrs = { 'data-agent-id': a.id, 'data-activity-tier': 'active' };
    return { offsetWidth: 336, offsetHeight: 66, style: { setProperty(k, v) { this[k] = v; } }, classList,
      getAttribute: k => attrs[k], setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; },
      querySelector: s => s === '.node-name' ? { textContent: a.shortName } : null };
  });
  let mounted = !fresh;
  const layer = { style: {}, set innerHTML(value) { mounted = true; }, parentElement: { clientWidth: 1352, clientHeight: 840, classList }, querySelectorAll: () => mounted ? nodes : [],
    querySelector: s => nodes.find(n => s.includes(n.getAttribute('data-agent-id'))) };
  const svgGroup = {};
  const deps = { doc: { body: { classList }, getElementById: id => id === 'nodesLayer' ? layer : id === 'svgEdgesGroup' ? svgGroup : null, querySelector: () => null },
    browser: { matchMedia: () => ({ matches: true }) }, viewState: {}, agents, edges: [], isEdgeInSlice: () => true,
    currentSliceFilter: 'all', currentRigFilter: 'all', graphLayoutMode: 'fixed', getNodeDisplayTitle: a => a.shortName,
    nodeLastActiveAt: new Map(), nowMs: 1000, TOPOLOGY_STAGE_COOLDOWN_MS: 0,
    getContextThermal: () => ({}), computeBurn: () => ({}), deckLang: 'en', escapeHtml: x => String(x ?? ''), td: x => x };
  return { deps, nodes, agents };
}
test('hover and selection do not scale detailed cards or translate standalone cards', () => {
  const css = readFileSync(new URL('../openrig/assets/styles/deck.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css.match(/^\s*\.agent-node:hover \{([^}]+)\}/m)[1], /scale\(/);
  assert.doesNotMatch(css.match(/^\s*\.agent-node.selected \{([^}]+)\}/m)[1], /scale\(/);
  assert.doesNotMatch(css.match(/body\.fleet-no-edges #nodesLayer \.agent-node:hover \{([^}]+)\}/)[1], /translateY\(/);
});
test('edge ports follow the actual center of a downward-expanded card', () => {
  const source = { id: 'owner@fixture', x: 50, y: 20 }, target = { id: 'coder@fixture', x: 50, y: 80 };
  const html = renderTopologyEdgesHtml({ edges: [{ from: source.id, to: target.id, slice: 'work', queueStatus: 'live' }],
    nodeMap: { [source.id]: source, [target.id]: target }, collapsedIdleIds: new Set(), currentRigFilter: 'all', cw: 1000, ch: 1000,
    boxSizes: { [source.id]: { hw: 100, hh: 70, cyOffset: 40 }, [target.id]: { hw: 100, hh: 30 } },
    layoutResult: { tiers: {} }, isEdgeInSlice: () => true, deckLang: 'en', shortSeat: x => x, escapeHtml: String });
  assert.match(html, /M 500\.0 316\.0 L/);
});

test('fresh compact mount records its real collapsed height for the CSS anchor', () => {
  const { deps, nodes } = fixture(true);
  renderTopology(deps);
  assert.equal(nodes[0].style['--node-anchor-half-height'], '33px');
  assert.equal(nodes[0].style['--node-collapsed-width'], '336px');
});
test('compact expansion preserves fractional CSS pixels instead of rounding the card width', () => {
  const { deps, nodes } = fixture();
  nodes[0].getBoundingClientRect = () => ({ width: 336.25, height: 66.5 });
  renderTopology(deps);
  assert.equal(nodes[0].style['--node-collapsed-width'], '336.25px');
  assert.equal(nodes[0].style['--node-anchor-half-height'], '33.25px');
});
test('compact hover and selected expansion preserve measured layout and collapsed top anchor', () => {
  for (const key of ['hoveredAgentId', 'selectedAgentId']) {
    const { deps, nodes, agents } = fixture();
    renderTopology(deps);
    const before = agents.map(a => ({ x: a.x, y: a.y }));
    nodes[0].offsetHeight = 220;
    deps[key] = agents[0].id;
    renderTopology(deps);
    assert.deepEqual(agents.map(a => ({ x: a.x, y: a.y })), before, key);
    assert.equal(nodes[0].style['--node-anchor-half-height'], '33px');
    assert.equal(nodes[0].style['--node-collapsed-width'], '336px');
  }
});

test('one active rig keeps distinct All and filtered titles with their measured compact widths', () => {
  const { deps, agents, nodes } = fixture();
  const agent = agents[2], node = nodes[2];
  const name = { textContent: 'check (QA)' };
  const widths = { 'check (QA)': 177.65625, check: 165.96875 };
  deps.getNodeDisplayTitle = a => a === agent && deps.currentRigFilter === 'all' ? 'check (QA)' : a.shortName;
  node.querySelector = selector => selector === '.node-name' ? name : null;
  node.getBoundingClientRect = () => deps.selectedAgentId === agent.id
    ? { width: 192, height: 152.9375 }
    : { width: widths[name.textContent], height: 95 };
  node.cloneNode = () => ({
    style: {}, classList: { remove() {} }, remove() {}, offsetWidth: 166, offsetHeight: 95,
    getBoundingClientRect: () => ({ width: widths[name.textContent], height: 95 })
  });
  node.parentElement = { appendChild() {} };

  renderTopology(deps);
  deps.selectedAgentId = agent.id;
  for (const [filter, title] of [['fixture', 'check'], ['all', 'check (QA)']]) {
    deps.currentRigFilter = filter;
    renderTopology(deps);
    assert.equal(name.textContent, title);
    assert.equal(node.style['--node-collapsed-width'], widths[title] + 'px');
    assert.equal(node.style['--node-anchor-half-height'], '47.5px');
    const cached = deps.viewState.collapsedNodeBoxes.get(agent.id);
    assert.deepEqual([cached.title, cached.width, cached.height], [title, widths[title], 95]);
  }
});

test('a returning rig is measured at its current tier before selection lays it out again', () => {
  const { deps, agents, nodes } = fixture(false, 'quality', ['owner', 'coder', 'check', 'operator']);
  const operator = agents[3], node = nodes[3];
  operator.state = 'idle';
  node.getBoundingClientRect = () => node.getAttribute('data-activity-tier') === 'dormant'
    ? { width: 105.75, height: 26.5 } : { width: 180.25, height: 64.25 };
  deps.currentRigFilter = 'fixture';
  renderTopology(deps);
  assert.equal(node.style.display, 'none');
  deps.currentRigFilter = 'all';
  renderTopology(deps);
  const firstPositions = agents.map(({ x, y }) => [x, y]);
  deps.selectedAgentId = agents[0].id;
  renderTopology(deps);
  assert.deepEqual(agents.map(({ x, y }) => [x, y]), firstPositions);
});
