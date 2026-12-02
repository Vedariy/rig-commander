import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  parseTmuxPaneLines,
  detectUniversalPaneState,
  discoverUniversalFleet,
  discoverRecentTranscripts,
  buildUniversalGanttItems,
  inferRuntimeFromPane,
  inferContextWindow,
  isOpenRigManagedTmuxPane,
  mergeAdditiveUniversalFleet,
  isValidTmuxTarget
} from '../openrig/lib/universal-discovery.mjs';

test('parseTmuxPaneLines extracts panes and validates tmux target format', () => {
  const sample = [
    'dev-work\t0\t0\t%12\tclaude\t/tmp/demo-repo\tClaude Code\t1',
    'dev-work\t0\t1\t%13\tzsh\t/tmp/demo-repo\tzsh\t0',
    'bad-inject\t0\t0\t;rm -rf /\tcodex\t/tmp/x\tcodex\t0'
  ].join('\n');

  const panes = parseTmuxPaneLines(sample);
  assert.equal(panes.length, 3);
  assert.equal(panes[0].target, '%12');
  assert.equal(panes[0].command, 'claude');
  assert.equal(panes[2].target, 'bad-inject:0.0');
  assert.equal(isValidTmuxTarget('%12'), true);
  assert.equal(isValidTmuxTarget('bad;cmd'), false);
});

test('detectUniversalPaneState recognizes HITL numbered menu, active spinner, and idle state', () => {
  const hitl = detectUniversalPaneState(
    'Allow running pytest?\n› 1. Yes, allow once (y)\n  2. Always allow\n  3. No, cancel (esc)',
    60_000
  );
  assert.equal(hitl.display, 'needs-input');
  assert.equal(hitl.needsInput.count, 1);

  const working = detectUniversalPaneState('⠋ Thinking through refactor...', 60_000);
  assert.equal(working.display, 'working');

  const recentFile = detectUniversalPaneState('› ', 5_000);
  assert.equal(recentFile.display, 'working');

  const idle = detectUniversalPaneState('nothing to commit, working tree clean\n› ', 120_000);
  assert.equal(idle.display, 'idle');
});

test('discoverUniversalFleet matches tmux panes to Claude/Codex JSONL and includes standalone transcripts', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-univ-'));
  const claudeDir = path.join(root, 'claude', '-tmp-web-app');
  const codexDir = path.join(root, 'codex', '2026', '11', '21');
  await fs.mkdir(claudeDir, { recursive: true });
  await fs.mkdir(codexDir, { recursive: true });

  const claudeFile = path.join(claudeDir, 'session-1.jsonl');
  await fs.writeFile(claudeFile, [
    JSON.stringify({
      type: 'assistant',
      cwd: '/tmp/web-app',
      message: {
        id: 'm1',
        model: 'claude-sonnet-4',
        usage: { input_tokens: 20_000, cache_read_input_tokens: 60_000, output_tokens: 1_500 }
      }
    })
  ].join('\n') + '\n');

  const codexFile = path.join(codexDir, 'rollout-1.jsonl');
  await fs.writeFile(codexFile, [
    JSON.stringify({ type: 'session_meta', payload: { cwd: '/tmp/api-service', model: 'gpt-6.2-sol' } }),
    JSON.stringify({
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: { last_token_usage: { input_tokens: 142_500, cached_input_tokens: 90_000, output_tokens: 4_000 } }
      }
    })
  ].join('\n') + '\n');

  const mockExecTmux = async (args) => {
    if (args[0] === 'list-panes') {
      return 'swarm\t0\t0\t%7\tclaude\t/tmp/web-app\tClaude Code\t1\n';
    }
    if (args[0] === 'capture-pane') {
      return 'Run migration?\n› 1. Yes, allow once (y)\n  2. No, cancel (esc)\n';
    }
    return '';
  };

  const result = await discoverUniversalFleet({
    claudeDir: path.join(root, 'claude'),
    codexDir: path.join(root, 'codex'),
    execTmux: mockExecTmux
  });

  assert.equal(result.nodes.length, 2);
  const tmuxClaude = result.nodes.find(n => n.runtime === 'claude-code');
  const standaloneCodex = result.nodes.find(n => n.runtime === 'codex');

  assert.ok(tmuxClaude, 'should discover tmux-backed Claude seat');
  assert.equal(tmuxClaude.activityState.display, 'needs-input');
  assert.equal(tmuxClaude.contextUsage.usedPercentage, 40);
  assert.equal(tmuxClaude.contextUsage.transcriptPath, claudeFile);
  assert.equal(result.tmuxTargets.get(tmuxClaude.canonicalSessionName), '%7');

  assert.ok(standaloneCodex, 'should discover standalone Codex JSONL seat');
  assert.equal(standaloneCodex.model, 'gpt-6.2-sol');
  assert.equal(standaloneCodex.contextUsage.usedPercentage, 30);
  assert.equal(standaloneCodex.contextUsage.transcriptPath, codexFile);

  assert.equal(result.availableRigs.length, 2);

  const gantt = buildUniversalGanttItems(result.nodes);
  assert.equal(gantt.length, 2, 'Universal Mode must synthesize Gantt bars for discovered sessions');
  assert.ok(gantt.every(it => it.to && it.createdAt && it.chain.startsWith('session:')));

  await fs.rm(root, { recursive: true, force: true });
});

test('discoverUniversalFleet returns an empty fleet for stale standalone JSONL without live tmux panes', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-stale-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-11-28T12:00:00Z');
  const claudeDir = path.join(root, 'claude');
  const codexDir = path.join(root, 'codex');
  await fs.mkdir(claudeDir);
  await fs.mkdir(codexDir);
  const fixtures = [
    [path.join(claudeDir, 'session.jsonl'), { type: 'assistant', cwd: '/fixture/web', message: { model: 'claude-sonnet-4', usage: { input_tokens: 1000 } } }],
    [path.join(codexDir, 'rollout.jsonl'), { type: 'session_meta', payload: { cwd: '/fixture/api', model: 'codex' } }]
  ];
  for (const [file, record] of fixtures) {
    await fs.writeFile(file, JSON.stringify(record) + '\n');
    const mtime = new Date(nowMs - 5 * 60_000 - 1);
    await fs.utimes(file, mtime, mtime);
  }

  const result = await discoverUniversalFleet({
    claudeDir, codexDir, nowMs,
    execTmux: async () => ''
  });

  assert.deepEqual(result.nodes, [], 'Stale transcripts must not become live Universal agents');
  assert.deepEqual(result.availableRigs, [], 'No phantom rigs should prevent the empty state');
  assert.equal(result.tmuxTargets.size, 0);
});

test('standalone freshness boundary preserves recent activity for both runtimes', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-freshness-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-11-28T12:00:00Z');
  for (const runtime of ['claude-code', 'codex']) {
    const claudeDir = path.join(root, runtime, 'claude');
    const codexDir = path.join(root, runtime, 'codex');
    await fs.mkdir(claudeDir, { recursive: true });
    await fs.mkdir(codexDir, { recursive: true });
    const file = path.join(runtime === 'codex' ? codexDir : claudeDir, 'session.jsonl');
    const record = runtime === 'codex'
      ? { type: 'session_meta', payload: { cwd: '/fixture/repo', model: 'codex' } }
      : { type: 'assistant', cwd: '/fixture/repo', message: { model: 'claude-sonnet-4', usage: { input_tokens: 1000 } } };
    await fs.writeFile(file, JSON.stringify(record) + '\n');
    for (const [ageMs, expectedState] of [[5_000, 'working'], [20_000, 'idle'], [299_999, 'idle'], [300_000, 'idle'], [300_001, null]]) {
      await t.test(`${runtime}: age ${ageMs}ms`, async () => {
        const mtime = new Date(nowMs - ageMs);
        await fs.utimes(file, mtime, mtime);
        const result = await discoverUniversalFleet({ claudeDir, codexDir, nowMs, execTmux: async () => '' });
        assert.equal(result.nodes.length, expectedState ? 1 : 0);
        assert.equal(result.availableRigs.length, expectedState ? 1 : 0);
        assert.equal(result.tmuxTargets.size, 0);
        if (expectedState) {
          const node = result.nodes[0];
          assert.equal(node.runtime, runtime);
          assert.equal(node.hasLivePane, false);
          assert.equal(node.activityState.display, expectedState);
          assert.equal(node.assignedWorkCount, expectedState === 'working' ? 1 : 0);
          assert.equal(result.availableRigs[0].runningCount, node.assignedWorkCount);
        }
      });
    }
  }
});

test('stale JSONL remains available as history and metadata for a live tmux pane', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-live-history-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-11-28T12:00:00Z');
  const claudeDir = path.join(root, 'claude');
  const codexDir = path.join(root, 'codex');
  await fs.mkdir(claudeDir);
  const file = path.join(claudeDir, 'session.jsonl');
  await fs.writeFile(file, JSON.stringify({
    type: 'assistant', cwd: '/fixture/repo',
    message: { model: 'claude-sonnet-4', usage: { input_tokens: 80_000 } }
  }) + '\n');
  const mtime = new Date(nowMs - 24 * 60 * 60_000);
  await fs.utimes(file, mtime, mtime);

  const history = await discoverRecentTranscripts({ claudeDir, codexDir, nowMs });
  assert.deepEqual(history.map(tr => tr.filePath), [file], 'Seven-day transcript discovery must not be narrowed');
  const result = await discoverUniversalFleet({
    claudeDir, codexDir, nowMs,
    execTmux: async (args) => args[0] === 'list-panes'
      ? 'live\t0\t0\t%9\tclaude\t/fixture/repo\tClaude Code\t1\n'
      : '› '
  });
  assert.equal(result.nodes.length, 1);
  const node = result.nodes[0];
  assert.equal(result.tmuxTargets.get(node.canonicalSessionName), '%9');
  assert.equal(node.contextUsage.transcriptPath, file);
  assert.equal(node.contextUsage.usedTokens, 80_000);
  assert.equal(node.activityState.display, 'idle');
  assert.equal(result.availableRigs[0].nodeCount, 1);
});

test('Slice 14 multi-vendor runtime inference and additive merge alongside OpenRig deduplicates managed sessions cleanly', () => {
  assert.equal(inferRuntimeFromPane({ command: 'gemini', title: '' }), 'gemini-cli');
  assert.equal(inferRuntimeFromPane({ command: 'aider', title: '' }), 'aider');
  assert.equal(inferRuntimeFromPane({ command: 'opencode', title: '' }), 'opencode');
  assert.equal(inferRuntimeFromPane({ command: 'goose', title: '' }), 'goose');
  assert.equal(inferRuntimeFromPane({ command: 'devin', title: '' }), 'devin');
  assert.equal(inferRuntimeFromPane({ command: 'agy', title: '' }), 'agy');
  assert.equal(inferContextWindow('custom', 'gemini-cli'), 1_000_000);

  const openRigNodes = [
    { canonicalSessionName: 'dev-coder@core-platform', rigId: 'core-platform', tmuxSession: 'rig-core-platform-dev-coder', tmuxTarget: '%1', cwd: '/work/core' }
  ];
  const openRigRigs = [{ id: 'core-platform', name: 'core-platform', nodeCount: 1 }];

  assert.equal(isOpenRigManagedTmuxPane({ sessionName: 'rig-core-platform-dev-coder', target: '%1' }, openRigNodes), true);
  assert.equal(isOpenRigManagedTmuxPane({ sessionName: 'solo-gemini', target: '%22' }, openRigNodes), false);

  const universal = {
    nodes: [
      { canonicalSessionName: 'rig-core-platform-dev-coder@core', rigId: 'core', runtime: 'claude-code', tmuxAttachCommand: 'tmux attach -t rig-core-platform-dev-coder', cwd: '/work/core' },
      { canonicalSessionName: 'solo-gemini@playground', rigId: 'playground', runtime: 'gemini-cli', tmuxAttachCommand: 'tmux attach -t solo-gemini', cwd: '/work/playground' },
      { canonicalSessionName: 'claude-core@claude-local', rigId: 'claude-local', runtime: 'claude-code', readOnlyTranscript: true, cwd: '/work/core' }
    ],
    availableRigs: [
      { id: 'core', name: 'core', nodeCount: 1 },
      { id: 'playground', name: 'playground', nodeCount: 1 },
      { id: 'claude-local', name: 'claude-local', nodeCount: 1 }
    ],
    tmuxTargets: new Map([
      ['rig-core-platform-dev-coder@core', '%1'],
      ['solo-gemini@playground', '%22']
    ])
  };

  const merged = mergeAdditiveUniversalFleet({
    existingNodes: openRigNodes,
    existingRigs: openRigRigs,
    universal,
    rigKey: 'all'
  });

  assert.equal(merged.addedNodes.length, 1, 'OpenRig-managed pane and overlapping standalone JSONL are excluded; standalone gemini pane is merged');
  assert.equal(merged.addedNodes[0].canonicalSessionName, 'solo-gemini@playground');
  assert.equal(merged.addedNodes[0].discoverySource, 'universal-additive');
  assert.equal(merged.addedRigs.length, 1);
  assert.equal(merged.addedRigs[0].id, 'playground');
  assert.equal(merged.addedTmuxTargets.get('solo-gemini@playground'), '%22');
});
