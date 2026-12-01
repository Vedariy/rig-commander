import test from 'node:test';
import assert from 'node:assert/strict';
import { getHitlPromptPresentation } from '../openrig/assets/domain/prompt-parser.js';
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

test('four full labels render in native order with separately scoped second confirmations', () => {
  for (const lang of ['en', 'ru']) {
    const td = (key, values) => tDeck(lang, key, values);
    const html = renderInteractivePromptOptionsHtml({ td, escapeHtml, getControlLockAttrs: () => '' }, 'qa@fixture', screen);
    const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
    assert.equal(buttons.length, 4);
    buttons.forEach(([all, attrs, body], i) => {
      assert.ok(attrs.includes(`data-key="${i + 1} Enter"`));
      assert.ok(body.includes(escapeHtml(labels[i])), 'visible full native label ' + (i + 1));
      assert.equal(attrs.includes('data-confirm-always="true"'), i === 1 || i === 2);
      if (i === 1 || i === 2) {
        assert.ok(attrs.includes('data-confirm-label="' + escapeHtml(td('insp.hitlConfirmAlways') + ' ' + labels[i]) + '"'));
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

test('native dispatch keeps 2 and 3 independently gated, timeout restores labels and 4 cancels directly (isolated VM)', async () => {
  const index = await readFile(new URL('../openrig/index.html', import.meta.url), 'utf8');
  const code = index.slice(index.indexOf('    function disarmAlwaysConfirmBtn('), index.indexOf('    function getControlLockAttrs('));
  const sent = [];
  const timers = [];
  const sandbox = { setTimeout: fn => (timers.push(fn), timers.length), clearTimeout() {}, sendTerminalKey: (...args) => sent.push(args) };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const html = renderInteractivePromptOptionsHtml({ td: key => tDeck('en', key), escapeHtml, getControlLockAttrs: () => '' }, 'qa@fixture', screen);
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, body]) => {
    const data = new Map([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')]));
    return { innerHTML: body, disabled: false, getAttribute: k => data.get(k), setAttribute: (k, v) => data.set(k, v), removeAttribute: k => data.delete(k), classList: { add() {}, remove() {} } };
  });
  for (const i of [1, 2]) {
    const before = sent.length;
    sandbox.triggerPromptOption(buttons[i]);
    assert.equal(sent.length, before);
    assert.equal(buttons[i].textContent, tDeck('en', 'insp.hitlConfirmAlways') + ' ' + labels[i]);
    timers.at(-1)();
    assert.ok(buttons[i].innerHTML.includes(escapeHtml(labels[i])));
    sandbox.triggerPromptOption(buttons[i]);
    assert.equal(sent.length, before);
    sandbox.triggerPromptOption(buttons[i]);
    assert.equal(sent.at(-1)[1], `${i + 1} Enter`);
  }
  sandbox.triggerPromptOption(buttons[3]);
  assert.equal(sent.at(-1)[1], '4 Enter');
  assert.equal(sent.length, 3);
});
