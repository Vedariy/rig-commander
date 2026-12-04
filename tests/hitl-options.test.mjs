import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getHitlPromptPresentation,
  classifyTerminalScreen,
  extractDetectedTerminalModel,
  hasDirtyTerminalInputBox
} from '../openrig/assets/domain/prompt-parser.js';
import { renderInteractivePromptOptionsHtml } from '../openrig/assets/ui/inspector-view.js';
import { tDeck } from '../openrig/assets/domain/i18n.js';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const command = 'git -C /fixture/worktree apply /fixture/candidate.patch';
export const labels = [
  'Yes, run command',
  "Yes, and always allow in this conversation for commands that start with 'git -C /fixture/worktree...'",
  "Yes, and always allow for commands that start with 'git -C /fixture/worktree...' (Persist to settings.json)",
  'No, cancel'
];
export const screen = [
  'Requesting permission for:', command, 'Run this command?',
  '> 1. ' + labels[0],
  '  2. Yes, and always allow in this conversation',
  '     for commands that start with',
  "     'git -C /fixture/worktree...'",
  '  3. Yes, and always allow for commands that start with',
  "     'git -C /fixture/worktree...'",
  '     (Persist to',
  '     settings.json)',
  '  4. No, cancel',
  '↑/↓ Navigate · tab Amend · ctrl+g edit/expand command', 'esc to cancel'
].join('\n');

test('wrapped native four-option prompt retains every visible scope and ordinal', () => {
  const presentation = getHitlPromptPresentation(screen);
  assert.equal(presentation.fullCommand, command);
  assert.deepEqual(presentation.options.map(o => o.fullText), labels);
  assert.deepEqual(presentation.options.map(o => o.keyStroke), ['1 Enter', '2 Enter', '3 Enter', '4 Enter']);
  assert.equal(presentation.options[3].isCancel, true);
  assert.ok(presentation.options.slice(1, 3).every(o => !o.fullText.includes('candidate.patch')));
});

test('four full labels group safe one-time choices first and isolate persistent rules in disclosure', () => {
  for (const lang of ['en', 'ru']) {
    const td = (key, values) => tDeck(lang, key, values);
    const html = renderInteractivePromptOptionsHtml({ td, escapeHtml, getControlLockAttrs: () => '' }, 'qa@fixture', screen);
    const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
    assert.equal(buttons.length, 4);
    assert.match(html, /class="hitl-perm-disclosure"/);
    const expectedOrder = [0, 3, 1, 2]; // Option 1 (Allow Once), Option 4 (Cancel), then Options 2 & 3 (Always) inside disclosure
    buttons.forEach(([_all, attrs, body], pos) => {
      const origIdx = expectedOrder[pos];
      assert.ok(attrs.includes(`data-key="${origIdx + 1} Enter"`));
      assert.ok(body.includes(escapeHtml(labels[origIdx])), 'visible full native label ' + (origIdx + 1));
      const isAlways = origIdx === 1 || origIdx === 2;
      assert.equal(attrs.includes('data-confirm-always="true"'), isAlways);
      if (isAlways) {
        assert.ok(attrs.includes('data-confirm-label="' + escapeHtml(td('insp.hitlConfirmAlways') + ' ' + labels[origIdx]) + '"'));
      }
    });
    assert.ok(html.includes(td('insp.hitlTruncatedScopeNote')));
    assert.doesNotMatch(html, /Always \(dir\)|Всегда \(папка\)/);
  }
});

test('native option list has full-width wrapping rows on both approval surfaces', async () => {
  const css = await readFile(new URL('../openrig/assets/styles/deck.css', import.meta.url), 'utf8');
  assert.ok(/\.hitl-option-list\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/.test(css), 'one full-width grid column');
  const row = css.match(/\.ctrl-prompt-options \.hitl-option-list > \.key-pill\s*\{([^}]+)\}/)?.[1] || '';
  for (const rule of [/width:\s*100%/, /white-space:\s*normal\s*!important/, /overflow-wrap:\s*anywhere/, /text-overflow:\s*clip/, /max-height:\s*none/, /overflow:\s*visible/]) assert.match(row, rule);
});

test('working heart actually runs the existing pulse keyframes, with reduced motion override', async () => {
  const css = await readFile(new URL('../openrig/assets/styles/deck.css', import.meta.url), 'utf8');
  assert.ok(/\.heart-anim\s*\{[^}]*animation:\s*heartbeat-pulse\s/.test(css), 'heart pulse must be attached');
  assert.ok(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.heart-anim\s*\{\s*animation:\s*none;/.test(css));
});

function confirmationFixture(lang = 'en', customScreen = screen) {
  const sent = [], timers = new Map(), observers = new Set();
  let now = 10000, nextTimer = 0;
  const td = (key, values) => tDeck(lang, key, values);
  class MutationObserver {
    constructor(callback) { this.callback = callback; }
    observe() { observers.add(this); }
    disconnect() { observers.delete(this); }
  }
  const sandbox = {
    td, MutationObserver, Date: { now: () => now },
    setTimeout(fn, delay) { timers.set(++nextTimer, { fn, at: now + delay }); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
    sendTerminalKey(seat, key, status, action) { sent.push([seat, key, status, action]); }
  };
  vm.runInNewContext(handlerCode, sandbox);
  const html = renderInteractivePromptOptionsHtml({ td, escapeHtml, getControlLockAttrs: () => '' }, 'qa@fixture', customScreen);
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, body]) => {
    const data = new Map([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')]));
    const chip = { textContent: '', hidden: true };
    return { innerHTML: body, isConnected: true, disabled: false, chip,
      parentElement: {}, classList: { add() {}, remove() {} },
      getAttribute: k => data.get(k) ?? null, setAttribute: (k, v) => data.set(k, v), removeAttribute: k => data.delete(k),
      querySelector: () => chip, getClientRects() { return this.closed ? [] : [{}]; },
      closest() { return this.closed ? {} : null; }
    };
  }).sort((a, b) => parseInt(a.getAttribute('data-key') || '99', 10) - parseInt(b.getAttribute('data-key') || '99', 10));
  const advance = (ms, deliver = true) => {
    const end = now + ms;
    if (deliver) {
      while (timers.size) {
        const [id, task] = [...timers].sort((a,b) => a[1].at-b[1].at)[0];
        if (task.at > end) break;
        now = Math.max(now, task.at);
        timers.delete(id);
        task.fn();
      }
    }
    now = end;
  };
  return { buttons, sent, timers, observers, advance, click: btn => sandbox.triggerPromptOption(btn),
    arm: btn => sandbox.armAlwaysConfirmBtn(btn), mutate: () => [...observers].forEach(o=>o.callback()) };
}
import { loadDeckScripts } from './helpers/load-deck-scripts.mjs';
const deckScript = await loadDeckScripts();
const handlerCode = deckScript.slice(deckScript.indexOf('function disarmAlwaysConfirmBtn('), deckScript.indexOf('function getControlLockAttrs('));

for (const lang of ['en', 'ru']) {
  test(lang + ' confirmation shows five deadline-based ticks, then restores the native option', () => {
    const f = confirmationFixture(lang), btn = f.buttons[1], original = btn.innerHTML, title = btn.getAttribute('title');
    f.click(btn);
    for (let seconds = 5; seconds > 0; seconds--) {
      assert.equal(btn.chip.hidden, false);
      assert.equal(btn.chip.textContent, tDeck(lang, 'insp.hitlConfirmWindow', { n: seconds }));
      assert.ok(btn.getAttribute('title').includes(labels[1]));
      assert.equal(btn.innerHTML, original);
      assert.equal(f.timers.size, 1);
      f.arm(btn); // A refresh cannot extend an existing window.
      f.advance(1000);
    }
    assert.equal(btn.chip.hidden, true);
    assert.equal(btn.getAttribute('title'), title);
    assert.equal(btn.getAttribute('data-confirm-armed'), null);
    assert.equal(f.timers.size + f.observers.size + f.sent.length, 0);
    f.click(btn); assert.equal(f.sent.length, 0);
  });
}
test('immediate and last-millisecond confirmation, exact expiry and throttled late clicks', () => {
  for (const elapsed of [0, 4999, 5000, 7900]) {
    const f = confirmationFixture(), btn = f.buttons[2];
    f.click(btn); assert.equal(f.sent.length, 0);
    f.advance(elapsed, false);
    f.click(btn);
    if (elapsed < 5000) {
      assert.deepEqual(f.sent, [['qa@fixture','3 Enter','cmdSendStatus','answer_prompt_option']]);
      assert.equal(f.timers.size + f.observers.size, 0);
      f.click(btn); assert.equal(f.sent.length, 1);
    } else {
      assert.equal(f.sent.length, 0);
      assert.match(btn.chip.textContent, /5/);
      assert.equal(f.timers.size, 1);
      f.advance(5000);
      assert.equal(f.sent.length + f.timers.size + f.observers.size, 0);
    }
  }
});
test('late tick uses the remaining time; broad options arm independently; once and cancel send immediately', () => {
  const f = confirmationFixture(), [once, conversation, persisted, cancel] = f.buttons;
  f.click(once); f.click(conversation); f.advance(2400, false); f.advance(0);
  assert.match(conversation.chip.textContent, /3/);
  f.click(persisted); assert.match(persisted.chip.textContent, /5/); assert.equal(f.timers.size, 2);
  f.click(conversation); assert.equal(f.timers.size, 1);
  f.click(persisted); f.click(cancel);
  assert.deepEqual(f.sent.map(s=>s[1]), ['1 Enter','2 Enter','3 Enter','4 Enter']);
  assert.equal(f.timers.size + f.observers.size, 0);
});
test('removed, hidden or stale options lose their timers without sending', () => {
  for (const change of [b=>{b.isConnected=false;}, b=>{b.closed=true;}, b=>{b.disabled=true;}, b=>b.setAttribute('data-key','4 Enter')]) {
    const f=confirmationFixture(), btn=f.buttons[1];
    f.click(btn); change(btn); f.mutate();
    assert.equal(btn.getAttribute('data-confirm-armed'), null);
    assert.equal(f.timers.size + f.observers.size + f.sent.length, 0);
  }
  const f=confirmationFixture(), btn=f.buttons[1];
  f.click(btn); btn.isConnected=false; f.click(btn);
  assert.equal(f.sent.length + f.timers.size, 0);
});

test('Devin CLI unnumbered arrow-navigated permission prompts (wide & narrow wrapped) are detected as HITL with cursor-accurate keystrokes', () => {
  const devinWide = [
    ' ✗ mkdir -p /private/tmp/qa-sandbox && git clone -q repo',
    '',
    ' Sandbox needs write scope for the new QA dir — requesting it.',
    '',
    ' ⏺ Requesting write access to /private/tmp/qa-sandbox',
    '',
    '❭ Allow                                                          ← ◼◼ → Session  Write(/private/tmp)',
    '  Yes, and allow all `mkdir` commands to run outside the sandbox                 (Save to global config.json)',
    '  Deny',
    '',
    '↑↓ select · ←→ 1-2 scope · ↵ confirm · esc cancel'
  ].join('\n');

  const devinNarrow = [
    ' ⏺ Requesting write access to /private/tmp/qa-sandbox',
    '',
    '› Allow',
    '  ← ■■ → Session  Write(/private/tmp)',
    '  Yes, and allow all `mkdir` commands to run',
    '  outside the sandbox                 (Save to',
    '  global config.json)',
    '  Deny',
    '',
    '↑↓ select · ←→ 1-2 scope · ↵ confirm · esc',
    'cancel'
  ].join('\n');

  for (const sample of [devinWide, devinNarrow]) {
    const cls = classifyTerminalScreen(sample, 'devin-swe2');
    assert.equal(cls.state, 'needs-input');
    assert.equal(cls.blocked, true);
    assert.equal(cls.harness, 'devin');
    assert.equal(cls.options.length, 3);
    assert.deepEqual(cls.options.map(o => o.keyStroke), ['Enter', 'Down Enter', 'Escape']);
    assert.deepEqual(cls.options.map(o => o.badge), ['↵', '↓↵', 'Esc']);
    assert.equal(cls.options[0].isPrimary, true);
    assert.equal(cls.options[2].isCancel, true);

    const pres = getHitlPromptPresentation(sample);
    assert.equal(pres.fullCommand, 'Requesting write access to /private/tmp/qa-sandbox');
    assert.match(pres.options[0].fullText, /^Allow\b.*Session Write\(\/private\/tmp\)$/);
    assert.match(pres.options[1].fullText, /Yes, and allow all `mkdir` commands.*global config\.json\)$/);
    assert.equal(pres.options[2].fullText, 'Deny');

    const html = renderInteractivePromptOptionsHtml({ td: (k, v) => tDeck('ru', k, v), escapeHtml, getControlLockAttrs: () => '' }, 'dev-check-devin@fixture', sample);
    assert.match(html, /data-key="Enter"/);
    assert.match(html, /data-key="Down Enter"[^>]*data-confirm-always="true"/);
    assert.match(html, /data-key="Escape"/);
    assert.match(html, /<b>↵<\/b>/);
    assert.doesNotMatch(html, /<b>↵\.<\/b>/, 'non-numeric keystroke badges must not get an awkward trailing dot');
  }

  // Cursor moved to option 2 -> option 1 becomes Up Enter, option 2 becomes Enter
  const devinCursorOnSecond = devinWide
    .replace('❭ Allow', '  Allow')
    .replace('  Yes, and allow all', '❭ Yes, and allow all');
  const shifted = classifyTerminalScreen(devinCursorOnSecond, 'devin-swe2');
  assert.equal(shifted.blocked, true);
  assert.deepEqual(shifted.options.map(o => o.keyStroke), ['Up Enter', 'Enter', 'Escape']);
});

test('Devin CLI scope stepper extracts slider/scope, renders Left/Right buttons, and dispatches adjust_prompt_scope', () => {
  const standardPres = getHitlPromptPresentation(screen);
  assert.equal(standardPres.scopeControl, null);

  const devinPrompt = [
    ' ⏺ Requesting write access to /private/tmp/qa-sandbox',
    '',
    '❭ Allow                                                          ← ◼◼ → Session  Write(/private/tmp)',
    '  Yes, and allow all `mkdir` commands to run outside the sandbox                 (Save to global config.json)',
    '  Deny',
    '',
    '↑↓ select · ←→ 1-2 scope · ↵ confirm · esc cancel'
  ].join('\n');

  const pres = getHitlPromptPresentation(devinPrompt);
  assert.deepEqual(pres.scopeControl, {
    hasScopeToggle: true,
    slider: '◼◼',
    currentScope: 'Session Write(/private/tmp)',
    prevKey: 'Left',
    nextKey: 'Right'
  });
  assert.equal(pres.options[0].fullText, 'Allow · Session Write(/private/tmp)');

  for (const lang of ['en', 'ru']) {
    const td = (k, v) => tDeck(lang, k, v);
    const html = renderInteractivePromptOptionsHtml({ td, escapeHtml, getControlLockAttrs: () => '' }, 'dev-check-devin@fixture', devinPrompt);
    assert.match(html, /class="hitl-scope-stepper"/);
    assert.ok(html.includes(td('insp.hitlScopeLabel')));
    assert.ok(html.includes(td('insp.hitlScopePrev')));
    assert.ok(html.includes(td('insp.hitlScopeNext')));
    assert.match(html, /data-key="Left"[^>]*data-action-override="adjust_prompt_scope"/);
    assert.match(html, /data-key="Right"[^>]*data-action-override="adjust_prompt_scope"/);

    const f = confirmationFixture(lang, devinPrompt);
    const leftBtn = f.buttons.find(b => b.getAttribute('data-key') === 'Left');
    const rightBtn = f.buttons.find(b => b.getAttribute('data-key') === 'Right');
    const enterBtn = f.buttons.find(b => b.getAttribute('data-key') === 'Enter');
    const cancelBtn = f.buttons.find(b => b.getAttribute('data-key') === 'Escape');
    assert.ok(leftBtn && rightBtn && enterBtn && cancelBtn);
    f.click(leftBtn);
    f.click(rightBtn);
    // Session-scoped Allow arms 5s double-confirm on 1st click and confirms on 2nd click
    f.click(enterBtn);
    assert.equal(f.sent.length, 2);
    f.click(enterBtn);
    f.click(cancelBtn);
    assert.deepEqual(f.sent, [
      ['qa@fixture', 'Left', 'cmdSendStatus', 'adjust_prompt_scope'],
      ['qa@fixture', 'Right', 'cmdSendStatus', 'adjust_prompt_scope'],
      ['qa@fixture', 'Enter', 'cmdSendStatus', 'answer_prompt_option'],
      ['qa@fixture', 'Escape', 'cmdSendStatus', 'answer_prompt_option']
    ]);
  }
});

test('Devin CLI idle/autonomous screen detects harness, model, idle state, and clean vs dirty input box', () => {
  const devinIdle = [
    ' ✓ Completed QA checks for batch 1.',
    '',
    '❭ Ask Devin to build features, fix bugs, or work on your code',
    '───────────────────────────────────────────────────────────────',
    'SWE-2 High · autonomous                  ctrl+o to expand edits'
  ].join('\n');

  const cls = classifyTerminalScreen(devinIdle, '');
  assert.equal(cls.harness, 'devin');
  assert.equal(cls.state, 'idle');
  assert.equal(cls.blocked, false);
  assert.equal(extractDetectedTerminalModel(devinIdle), 'SWE-2 High');
  assert.equal(hasDirtyTerminalInputBox(devinIdle), false);

  const devinDirty = devinIdle.replace(
    '❭ Ask Devin to build features, fix bugs, or work on your code',
    '❭ run final verification on staging'
  );
  assert.equal(hasDirtyTerminalInputBox(devinDirty), true);
});

