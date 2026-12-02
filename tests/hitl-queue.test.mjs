import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHitlQueue, getAdjacentHitlSeat, formatHitlWaitAge } from '../openrig/assets/domain/hitl-queue.js';
import { renderInteractivePromptOptionsHtml } from '../openrig/assets/ui/inspector-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';

const NOW = Date.parse('2026-12-02T17:00:00Z');
const agoMin = (m) => new Date(NOW - m * 60_000).toISOString();
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);

const SAMPLE_SCREEN = [
  'Do you want to run this command?',
  '$ npx playwright test e2e/auth.spec.ts',
  '1. Yes, allow once (y)',
  '2. Yes, always allow in this worktree',
  '3. No, cancel (esc)'
].join('\n');

test('buildHitlQueue prioritizes blocking blast radius then wait age, scopes by rig, and cycles cleanly', () => {
  const agents = [
    { id: 'dev-check@rig-a', shortName: 'dev-check', state: 'urgent', cwd: '/repo/a', lastActivityAt: agoMin(2) },
    { id: 'dev-coder@rig-a', shortName: 'dev-coder', state: 'urgent', cwd: '/repo/a', lastActivityAt: agoMin(9) },
    { id: 'dev-owner@rig-b', shortName: 'dev-owner', state: 'urgent', cwd: '/repo/b', lastActivityAt: agoMin(1) },
    { id: 'idle-seat@rig-a', shortName: 'idle-seat', state: 'idle', cwd: '/repo/a', lastActivityAt: agoMin(30) }
  ];
  const openQueue = [
    { sourceSession: 'dev-owner@rig-a', destinationSession: 'dev-check@rig-a' },
    { sourceSession: 'dev-qa2@rig-a', destinationSession: 'dev-check@rig-a' },
    { sourceSession: 'dev-lead@rig-b', destinationSession: 'dev-owner@rig-b' }
  ];

  const allQ = buildHitlQueue(agents, { openQueue, rigFilter: 'all', nowMs: NOW });
  assert.equal(allQ.total, 3);
  assert.deepEqual(
    allQ.items.map(i => i.seatId),
    ['dev-check@rig-a', 'dev-owner@rig-b', 'dev-coder@rig-a'],
    'seats blocking more peers rank first (2 > 1 > 0)'
  );
  assert.equal(getAdjacentHitlSeat(allQ, 'dev-check@rig-a', 1), 'dev-owner@rig-b');
  assert.equal(getAdjacentHitlSeat(allQ, 'dev-coder@rig-a', 1), 'dev-check@rig-a', 'wraps forward');
  assert.equal(getAdjacentHitlSeat(allQ, 'dev-check@rig-a', -1), 'dev-coder@rig-a', 'wraps backward');
  assert.equal(getAdjacentHitlSeat(allQ, 'idle-seat@rig-a', 1), 'dev-check@rig-a', 'non-HITL jumps to #1');

  const scopedA = buildHitlQueue(agents, { openQueue, rigFilter: 'rig-a', nowMs: NOW });
  assert.equal(scopedA.total, 2);
  assert.deepEqual(scopedA.items.map(i => i.seatId), ['dev-check@rig-a', 'dev-coder@rig-a']);

  assert.equal(formatHitlWaitAge(45_000, 'en'), '45s');
  assert.equal(formatHitlWaitAge(5 * 60_000, 'ru'), '5м');
  assert.equal(formatHitlWaitAge(90 * 60_000, 'ru'), '1ч 30м');
});

test('Slice 15 HITL Queue Stepper renders cleanly when 2+ urgent seats exist and stays silent for 1 seat', () => {
  const mkCtx = (agents, lang = 'ru') => ({
    agents,
    openQueue: [{ sourceSession: 'owner@rig', destinationSession: 'a@rig' }],
    currentRigFilter: 'all',
    deckLang: lang,
    td: (k, v) => tDeck(lang, k, v),
    escapeHtml,
    shortSeat: s => String(s || '').split('@')[0],
    getControlLockAttrs: () => ''
  });

  // Single urgent seat -> zero stepper clutter
  const singleHtml = renderInteractivePromptOptionsHtml(
    mkCtx([{ id: 'a@rig', shortName: 'a', state: 'urgent', cwd: 'core', lastActivityAt: agoMin(3) }], 'ru'),
    'a@rig',
    SAMPLE_SCREEN
  );
  assert.ok(!singleHtml.includes('class="hitl-queue-stepper"'));
  assert.ok(singleHtml.includes('Блокирует: 1'));

  // Two urgent seats -> renders 1 / 2 stepper + peer jump chip + prev/next buttons
  const multiHtml = renderInteractivePromptOptionsHtml(
    mkCtx([
      { id: 'a@rig', shortName: 'alpha', state: 'urgent', cwd: 'core', lastActivityAt: agoMin(3) },
      { id: 'b@rig', shortName: 'beta', state: 'urgent', cwd: 'core', lastActivityAt: agoMin(8) }
    ], 'ru'),
    'a@rig',
    SAMPLE_SCREEN
  );
  assert.ok(multiHtml.includes('class="hitl-queue-stepper"'));
  assert.ok(multiHtml.includes('HITL 1 / 2'));
  assert.ok(multiHtml.includes('stepHitlQueue(-1)'));
  assert.ok(multiHtml.includes('stepHitlQueue(1)'));
  assert.ok(multiHtml.includes('class="hitl-queue-seat-chip" data-seat="b@rig"'));
});
