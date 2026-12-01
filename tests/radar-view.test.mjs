import test from 'node:test';
import assert from 'node:assert/strict';
import { tDeck } from '../openrig/assets/domain/i18n.js';
import {
  splitSeatRig,
  formatRadarActorFlow,
  partitionRadarItems,
  renderWaitRadarListHtml
} from '../openrig/assets/ui/radar-view.js';

const tdFor = (lang) => (key, vars) => tDeck(lang, key, vars);

test('splitSeatRig and formatRadarActorFlow deduplicate shared @rig on handoff rows', () => {
  assert.deepEqual(splitSeatRig('dev-coder2@streamdonation-pwa'), {
    name: 'dev-coder2',
    rig: 'streamdonation-pwa'
  });
  assert.deepEqual(splitSeatRig('operator-agent (kernel)'), {
    name: 'operator-agent',
    rig: 'kernel'
  });
  assert.deepEqual(
    formatRadarActorFlow('dev-owner@streamdonation-pwa', 'dev-check-devin@streamdonation-pwa'),
    {
      fromLabel: 'dev-owner',
      toLabel: 'dev-check-devin',
      sharedRig: 'streamdonation-pwa'
    }
  );
  assert.deepEqual(
    formatRadarActorFlow('hermes-rigcom-lead', 'dev-owner@rig-commander'),
    {
      fromLabel: 'hermes-rigcom-lead',
      toLabel: 'dev-owner@rig-commander',
      sharedRig: ''
    }
  );
});

test('partitionRadarItems guarantees mathematically honest tab counts (All === Blockers + Tasks) and folds system signals', () => {
  const items = [
    { prio: 0, kind: 'hitl', category: 'blocker', seatId: 'a@r1' },
    { prio: 1.1, kind: 'shell', category: 'blocker', seatId: 'b@r1' },
    { prio: 1.5, category: 'task', seatId: 'c@r1' },
    { prio: 1.5, category: 'task', seatId: 'd@r1' },
    { prio: 2.8, category: 'system', seatId: 'e@r1' }
  ];
  const all = partitionRadarItems(items, 'all');
  assert.equal(all.counts.blockers, 2);
  assert.equal(all.counts.tasks, 2);
  assert.equal(all.counts.all, 4, 'All count must equal Blockers + Tasks without silent system-noise mismatch');
  assert.equal(all.counts.system, 1);
  assert.equal(all.activeItems.length, 4);
  assert.equal(all.systemSignals.length, 1);

  assert.equal(partitionRadarItems(items, 'blockers').activeItems.length, 2);
  assert.equal(partitionRadarItems(items, 'tasks').activeItems.length, 2);
});

test('renderWaitRadarListHtml groups 2+ SHELL crashes after P0 HITL, deduplicates task @rig, folds system signals, and escapes untrusted HTML (EN/RU)', () => {
  const renderActionBtn = (desc, opts = {}) =>
    `<button type="button" class="${opts.className || ''}" data-action="${desc.id}" data-seat="${desc.seatId}">${desc.label}</button>`;

  for (const lang of ['en', 'ru']) {
    const td = tdFor(lang);
    const items = [
      {
        prio: 0,
        kind: 'hitl',
        category: 'blocker',
        seatId: 'dev-check-devin@streamdonation-pwa',
        actionKind: 'tmux',
        needsInputReason: 'Requesting write access to /private/tmp',
        action: { id: 'open_live_terminal', seatId: 'dev-check-devin@streamdonation-pwa', label: td('radar.waitingHumanBtn') },
        color: '#ff0055',
        from: 'dev-check-devin@streamdonation-pwa',
        to: td('radar.toHuman'),
        slice: 'terminal gate',
        state: td('radar.waitingHumanState'),
        summary: 'Waiting on prompt'
      },
      {
        prio: 1.1,
        kind: 'shell',
        category: 'blocker',
        seatId: 'dev-coder2@streamdonation-pwa',
        actionKind: 'restart',
        action: { id: 'copy_restart_shell', seatId: 'dev-coder2@streamdonation-pwa', label: td('triage.restartShell') },
        color: '#f59e0b',
        from: 'dev-coder2@streamdonation-pwa',
        to: '⚠️ SHELL',
        slice: 'agent process exited',
        state: td('radar.shellExitedState'),
        summary: td('radar.shellCompactDesc')
      },
      {
        prio: 1.1,
        kind: 'shell',
        category: 'blocker',
        seatId: 'dev-operator@streamdonation-pwa',
        actionKind: 'restart',
        action: { id: 'copy_restart_shell', seatId: 'dev-operator@streamdonation-pwa', label: td('triage.restartShell') },
        color: '#f59e0b',
        from: 'dev-operator@streamdonation-pwa',
        to: '⚠️ SHELL',
        slice: 'agent process exited',
        state: td('radar.shellExitedState'),
        summary: td('radar.shellCompactDesc')
      },
      {
        prio: 1.5,
        category: 'task',
        seatId: 'dev-check-devin@streamdonation-pwa',
        color: '#00ff9d',
        from: 'dev-owner@streamdonation-pwa',
        to: 'dev-check-devin@streamdonation-pwa',
        slice: 'closeout-batch1',
        state: td('radar.inProgress'),
        summary: '<img src=x onerror="pwned=1"> Independent QA check'
      },
      {
        prio: 2.8,
        category: 'system',
        seatId: 'dev-owner@rig-commander',
        color: '#64748b',
        from: 'change-detector@external',
        to: 'dev-owner@rig-commander',
        slice: 'wake',
        state: td('radar.systemSig'),
        summary: 'undelivered-wake'
      }
    ];

    const res = renderWaitRadarListHtml(items, {
      filter: 'all',
      td,
      lang,
      renderActionBtn
    });

    assert.equal(res.counts.all, 4);
    assert.equal(res.counts.blockers, 3);
    assert.equal(res.counts.tasks, 1);
    assert.equal(res.counts.system, 1);
    assert.equal(res.shellGroupedCount, 2);

    // P0 HITL appears before grouped SHELL card, which appears before task card
    const p0Idx = res.html.indexOf('is-p0-alert');
    const shellIdx = res.html.indexOf('wait-shell-group');
    const taskIdx = res.html.indexOf('is-task-card');
    assert.ok(p0Idx >= 0 && shellIdx > p0Idx && taskIdx > shellIdx, 'Strict P0 -> SHELL group -> Task order');

    // Grouped SHELL card preserves per-seat restart actions without repeating raw CLI prose
    assert.equal((res.html.match(/class="wait-shell-row(?:"|\s)/g) || []).length, 2);
    assert.match(res.html, /data-action="copy_restart_shell" data-seat="dev-coder2@streamdonation-pwa"/);
    assert.match(res.html, /data-action="copy_restart_shell" data-seat="dev-operator@streamdonation-pwa"/);
    assert.doesNotMatch(res.html, /rig seat launch --fresh --stop/);

    // Same-rig deduplication on task flow
    assert.match(res.html, /<span class="wait-actor-name">dev-owner<\/span>[\s\S]*<span class="wait-actor-name is-target">dev-check-devin<\/span>/);
    assert.match(res.html, /@streamdonation-pwa/);

    // System signals folded into quiet disclosure
    assert.match(res.html, /class="wait-system-fold"/);
    assert.ok(res.html.includes(td('radar.systemSignalsFold', { n: 1 })));

    // Untrusted HTML in summary is escaped
    assert.doesNotMatch(res.html, /<img\s+src=x/);
    assert.match(res.html, /&lt;img src=x/);
  }
});
