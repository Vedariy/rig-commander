import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inferRuntimeFromPane } from '../openrig/lib/universal-discovery.mjs';
import { RUNTIME_LAUNCH_BINS } from '../openrig/lib/resilience/universal-tmux-provider.mjs';
import {
  SPAWNABLE_RUNTIMES,
  OPENRIG_EDGE_KINDS,
  buildSpawnPlan,
  spawnIsolatedAgent,
  buildOpenRigMemberPlan,
  spawnOpenRigMember
} from '../openrig/lib/agent-spawner.mjs';
import { tDeck } from '../openrig/assets/domain/i18n.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Universal discovery & launch bins recognize OpenCode, Cursor Agent, Kimi, Grok, Amp & core CLIs', () => {
  const cases = [
    [{ command: 'opencode', title: 'opencode' }, 'opencode'],
    [{ command: 'cursor-agent', title: 'cursor-agent' }, 'cursor-agent'],
    [{ command: 'kimi', title: 'kimi code' }, 'kimi'],
    [{ command: 'grok', title: 'grok build' }, 'grok'],
    [{ command: 'amp', title: 'amp' }, 'amp'],
    [{ command: 'goose', title: 'goose session' }, 'goose'],
    [{ command: 'aider', title: 'aider' }, 'aider'],
    [{ command: 'claude', title: 'claude' }, 'claude-code'],
    [{ command: 'codex', title: 'codex' }, 'codex'],
    [{ command: 'gemini', title: 'gemini' }, 'gemini-cli']
  ];
  for (const [pane, expected] of cases) {
    assert.equal(inferRuntimeFromPane(pane), expected, `Expected ${expected} for ${pane.command}`);
    assert.ok(RUNTIME_LAUNCH_BINS[expected], `RUNTIME_LAUNCH_BINS must include ${expected}`);
  }
  const spawnIds = new Set(SPAWNABLE_RUNTIMES.map((r) => r.id));
  for (const id of ['claude-code', 'codex', 'gemini-cli', 'opencode', 'cursor-agent', 'aider', 'goose', 'kimi', 'grok', 'devin', 'pi']) {
    assert.ok(spawnIds.has(id), `SPAWNABLE_RUNTIMES must include ${id}`);
  }
});

test('buildSpawnPlan enforces allowlist, OpenRig prefix exclusion, tmux-session filter & sibling worktree path', () => {
  // Non-allowlisted runtime rejected
  const badRt = buildSpawnPlan({ runtime: 'bash -c rm -rf /', repoPath: '/tmp/my-app', taskName: 'test' });
  assert.equal(badRt.ok, false);
  assert.equal(badRt.status, 400);

  // Relative repoPath rejected
  const relPath = buildSpawnPlan({ runtime: 'opencode', repoPath: 'relative/path', taskName: 'feat' });
  assert.equal(relPath.ok, false);
  assert.equal(relPath.status, 400);

  // OpenRig-reserved session prefix rejected
  const rigPref = buildSpawnPlan({ runtime: 'codex', repoPath: '/tmp/my-app', sessionName: 'rig-core-1' });
  assert.equal(rigPref.ok, false);
  assert.equal(rigPref.status, 400);

  // --tmux-session allowlist enforced
  const blockedByFilter = buildSpawnPlan({
    runtime: 'claude-code',
    repoPath: '/tmp/my-app',
    taskName: 'auth-fix',
    tmuxSessionFilter: ['ai-*']
  });
  assert.equal(blockedByFilter.ok, false);
  assert.equal(blockedByFilter.status, 403);

  // Valid isolated worktree plan with --tmux-socket agents
  const plan = buildSpawnPlan({
    runtime: 'opencode',
    repoPath: '/tmp/workspace/payments-api',
    taskName: 'Fix Auth Refresh!!',
    createWorktree: true,
    tmuxSocket: 'agents'
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.slug, 'fix-auth-refresh');
  assert.equal(plan.branch, 'agent/fix-auth-refresh');
  assert.equal(plan.sessionName, 'opencode-fix-auth-refresh');
  assert.equal(plan.worktreePath, '/tmp/workspace/.rig-worktrees/payments-api/fix-auth-refresh');
  assert.deepEqual(plan.tmuxArgs, [
    '-L', 'agents', 'new-session', '-d', '-s', 'opencode-fix-auth-refresh',
    '-c', '/tmp/workspace/.rig-worktrees/payments-api/fix-auth-refresh', 'opencode'
  ]);
  assert.match(plan.previewCommand, /git -C \/tmp\/workspace\/payments-api worktree add -b agent\/fix-auth-refresh/);
  assert.match(plan.previewCommand, /tmux -L agents new-session -d -s opencode-fix-auth-refresh/);
});

test('spawnIsolatedAgent executes git worktree add + tmux new-session with shell:false and guards collisions', async () => {
  const calls = [];
  const fakeExec = async (bin, args, opts) => {
    assert.equal(opts.shell, false, 'Must NEVER invoke shell:true');
    calls.push({ bin, args });
    if (bin === 'git' && args.includes('--show-toplevel')) {
      return { stdout: '/tmp/workspace/payments-api\n', stderr: '' };
    }
    return { stdout: '', stderr: '' };
  };
  const createdDirs = [];
  const fakeFs = {
    statSync: () => ({ isDirectory: () => true }),
    existsSync: () => false,
    mkdirSync: (p, opts) => createdDirs.push({ p, opts })
  };

  const res = await spawnIsolatedAgent({
    runtime: 'cursor-agent',
    repoPath: '/tmp/workspace/payments-api',
    taskName: 'stripe-webhook',
    createWorktree: true,
    tmuxSocket: 'agents'
  }, { execFileFn: fakeExec, fsMod: fakeFs });

  assert.equal(res.ok, true);
  assert.equal(res.status, 201);
  assert.equal(res.worktreeCreated, true);
  assert.equal(res.branch, 'agent/stripe-webhook');
  assert.equal(res.sessionName, 'cursor-agent-stripe-webhook');
  assert.equal(createdDirs.length, 1);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].bin, 'git');
  assert.deepEqual(calls[1].args.slice(0, 5), ['-C', '/tmp/workspace/payments-api', 'worktree', 'add', '-b']);
  assert.equal(calls[2].bin, 'tmux');
  assert.equal(calls[2].args[calls[2].args.length - 1], 'cursor-agent');

  // Existing worktree directory returns 409 without overwriting
  const collision = await spawnIsolatedAgent({
    runtime: 'cursor-agent',
    repoPath: '/tmp/workspace/payments-api',
    taskName: 'stripe-webhook',
    createWorktree: true
  }, {
    execFileFn: fakeExec,
    fsMod: { ...fakeFs, existsSync: () => true }
  });
  assert.equal(collision.ok, false);
  assert.equal(collision.status, 409);
});

test('Deck UI & server enforce +Agent modal, EN/RU parity, Cmd 📋 honesty, and local-only spawn guard', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'openrig/index.html'), 'utf8');
  const serverMjs = fs.readFileSync(path.join(ROOT, 'openrig/server.mjs'), 'utf8');
  assert.match(indexHtml, /id="btnSpawnAgent"/);
  assert.match(indexHtml, /id="spawnAgentModal"/);
  assert.match(serverMjs, /\/api\/agents\/spawn\/context/);
  assert.match(serverMjs, /\/api\/agents\/spawn/);
  assert.match(serverMjs, /isRemote && url\.pathname === '\/api\/agents\/spawn'/);

  assert.equal(tDeck('en', 'spawn.copyCmdBtn'), 'Copy Cmd 📋');
  assert.equal(tDeck('ru', 'spawn.copyCmdBtn'), 'Копировать Cmd 📋');
  assert.equal(tDeck('en', 'spawn.btn'), '+ Agent');
  assert.equal(tDeck('ru', 'spawn.btn'), '+ Агент');
  assert.match(tDeck('en', 'spawn.notFoundTip', { bin: 'kimi' }), /Not found on this machine.*kimi/);
  assert.match(tDeck('ru', 'spawn.notFoundTip', { bin: 'kimi' }), /Не найден на текущей машине.*kimi/);
});

test('OpenRig seat planner & executor build exact rig add member fragment with startup instructions & pod-local edges', async () => {
  assert.deepEqual(OPENRIG_EDGE_KINDS, ['delegates_to', 'collaborates_with', 'escalates_to', 'can_observe', 'spawned_by']);

  // Invalid edge kind rejected
  const badEdge = buildOpenRigMemberPlan({
    rigId: 'rig-1',
    podNamespace: 'dev',
    memberId: 'coder-auth',
    runtime: 'claude-code',
    peerMemberId: 'owner',
    edgeKind: 'invalid_kind'
  });
  assert.equal(badEdge.ok, false);
  assert.equal(badEdge.status, 400);

  // Self-loop edge rejected
  const selfEdge = buildOpenRigMemberPlan({
    rigId: 'rig-1',
    podNamespace: 'dev',
    memberId: 'coder-auth',
    runtime: 'codex',
    peerMemberId: 'coder-auth',
    edgeKind: 'delegates_to'
  });
  assert.equal(selfEdge.ok, false);

  // Valid delegates_to + startup.actions send_text + isolated worktree
  const plan = buildOpenRigMemberPlan({
    rigId: '01KTEST',
    rigName: 'core-platform',
    podNamespace: 'dev',
    memberId: 'coder-auth',
    role: 'Auth Specialist',
    runtime: 'codex',
    repoPath: '/tmp/ws/core-platform',
    createWorktree: true,
    instructions: 'Fix refresh token race condition and run npm test',
    peerMemberId: 'owner',
    edgeKind: 'delegates_to'
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.logicalId, 'dev.coder-auth');
  assert.deepEqual(plan.edges, [{ from: 'owner', to: 'coder-auth', kind: 'delegates_to' }]);
  assert.deepEqual(plan.member.startup, {
    actions: [{ type: 'send_text', value: 'Fix refresh token race condition and run npm test', phase: 'after_ready', idempotent: false }]
  });

  // escalates_to reverses edge direction (new -> peer)
  const escPlan = buildOpenRigMemberPlan({
    rigId: '01KTEST',
    podNamespace: 'dev',
    memberId: 'qa-sec',
    runtime: 'claude-code',
    peerMemberId: 'owner',
    edgeKind: 'escalates_to'
  });
  assert.deepEqual(escPlan.edges, [{ from: 'qa-sec', to: 'owner', kind: 'escalates_to' }]);

  // Live POST execution against mocked OpenRig daemon HTTP API
  let postedUrl = '';
  let postedBody = null;
  const fakeFetch = async (url, init) => {
    postedUrl = url;
    postedBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 201,
      json: async () => ({ ok: true, result: { node: { canonicalSessionName: 'dev-coder-auth@core-platform', status: 'launched' } } })
    };
  };
  const res = await spawnOpenRigMember({
    rigId: '01KTEST',
    rigName: 'core-platform',
    podNamespace: 'dev',
    memberId: 'coder-auth',
    role: 'Auth Specialist',
    runtime: 'codex',
    instructions: 'Fix auth.ts',
    peerMemberId: 'owner',
    edgeKind: 'delegates_to'
  }, { daemonUrl: 'http://127.0.0.1:7437', fetchFn: fakeFetch });

  assert.equal(res.ok, true);
  assert.equal(res.status, 201);
  assert.equal(postedUrl, 'http://127.0.0.1:7437/api/rigs/01KTEST/pods/dev/members');
  assert.equal(postedBody.member.id, 'coder-auth');
  assert.equal(postedBody.member.startup.actions[0].type, 'send_text');
  assert.deepEqual(postedBody.edges, [{ from: 'owner', to: 'coder-auth', kind: 'delegates_to' }]);
});
