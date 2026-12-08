const NUMBERED_OPT_RE = /^\s*(?:[›❯>*•]\s*)?(\d{1,2})[.)]\s+(.+?)\s*$/;
const UNNUMBERED_CURSOR_OPT_RE = /^\s*[❭›❯>▸]\s+(.+?)\s*$/;
const HITL_CONFIRM_OPT_RE = /^(?:yes\b|no,?\s*(?:cancel|and tell)|allow\b|always allow|deny\b|reject\b|approve\b|cancel\b|continue\b|persist\b|разрешить|отмен)/i;
const HITL_CANCEL_OPT_RE = /\(esc\)|cancel|no,\s+and\s+tell|deny\b|reject\b|отмен/i;

// Unambiguous interactive confirmation/selection dialog footers across Antigravity/Gemini, Claude Code, Codex, Devin CLI, Pi.
// NOTE: bare "esc to cancel" is intentionally excluded here because Antigravity/Gemini CLI prints it while actively streaming.
const HITL_STRONG_NAV_RE = /(?:↑\/↓\s*navigate|↑↓\s*to\s*navigate|↑↓\s*select\b|←→\s*1-2\s*scope|↵\s*confirm\s*[·•|]\s*esc\s+(?:to\s+)?cancel|tab\s+amend|tab\s+to\s+amend|ctrl\+g\s+ed|enter\s+to\s+(?:confirm|select)|press\s+enter\s+to\s+(?:confirm|select)|use\s+arrow\s+keys|space\s+to\s+select|select\s+an\s+option|esc\s+to\s+cancel\s*[·•|]\s*tab)/i;
const HITL_WEAK_CANCEL_RE = /(?:esc\s+to\s+cancel|press\s+esc\s+to\s+cancel)/i;
const HITL_HEADER_RE = /(?:requesting\s+permission\s+for:|requesting\s+(?:write|read|exec|shell|command|sandbox|file|network|tool)?\s*(?:access|permission)\b|run\s+this\s+command\?|allow\s+this\s+(?:command|tool|action)\?|allow\s+running\b|do\s+you\s+want\s+to\s+(?:proceed|run|allow|continue|make\s+this\s+edit|create|delete)\??|would\s+you\s+like\s+to\s+(?:run|allow|proceed)|permission\s+prompt|waiting\s+for\s+(?:human|approval)|persist\s+to\s+settings\.json|approve\?\s*\(y\/n\)|\[y\/n\]|\(y\/n\)\s*$)/i;
const HITL_BOTTOM_YN_RE = /(?:\[Y\/n\]|\[y\/N\]|\(y\/n\)|run\s+this\s+command\?|allow\s+this\s+command\?|do\s+you\s+want\s+to\s+proceed\?)\s*$/i;

// Covers ALL Unicode Braille spinner glyphs (U+2801..U+28FF, incl. ⠋..⠏ and ⣟⣯⣷⣾⣽⣻⢿⡿) + active streaming & Antigravity CLI task markers
const ACTIVE_TERMINAL_WORK_RE = /(?:[\u2801-\u28FF]\s+\S|esc\s+to\s+interrupt|ctrl\+c\s+to\s+(?:interrupt|stop|cancel)|(?:thinking|reasoning|generating|streaming|searching|evaluating)\.{2,3}|running\s+\d+\s+test|working\s*\(\d+|⏳\s*running|[○●]\s+running\b|●\s*\[\d{2}:\d{2}:\d{2}\][^\n]*\brunning\b)/i;
const IDLE_FOOTER_MARKER_RE = /(?:^\?\s*for\s+shortcuts\b|^>\s*accept-edits\s+mode\b|shift\+tab\s+to\s+cycle|bypass\s+permissions\s+on\b|auto-accept\s+edits\s+on\b|enter\s+to\s+send\b.*shortcuts|type\s+your\s+message|ask\s+codex\s+to\s+do\s+anything|ask\s+devin\s+to\s+build\s+features|ctrl\+o\s+to\s+expand\s+edits|\bswe-\d+(?:\.\d+)?(?:\s+\w+)?\s*[·•]\s*(?:autonomous|interactive)\b|ask\s+anything|send\s+a\s+message|[·•]\s*Ready\s*[·•])/i;
const IDLE_BARE_PROMPT_RE = /^\s*[❭›❯>▸]\s*(?:$|try\s+"|\/help\b|accept-edits\b|ask\s+codex\b|ask\s+devin\b)/i;
// Bare OS shell prompts (zsh/bash/sh) indicating the AI agent process exited back to shell
const SHELL_EXIT_PROMPT_RE = /^(?:[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\s+\S.*[%$#]|(?:sh|bash|zsh)-\d+\.\d+[$%#]|-[a-zA-Z0-9._-]+\s+\S+\s*[%$#]?|[~\/][^\s]*\s*[%$])\s*$/;

function formatParsedOption(item) {
  const txt = String(item.text || '').replace(/\s+/g, ' ').trim();
  return {
    keyStroke: `${item.num} Enter`,
    badge: String(item.num),
    fullText: txt,
    shortLabel: txt.length > 44 ? txt.slice(0, 42) + '…' : txt,
    isCancel: HITL_CANCEL_OPT_RE.test(txt),
    isPrimary: item.num === 1
  };
}

export function parseInteractivePromptOptions(screenText) {
  if (!screenText || typeof screenText !== 'string') return [];
  const tailLines = screenText.split(/\r?\n/).slice(-64);
  const bottom6 = tailLines.filter(l => l.trim()).slice(-6).join('\n');
  const hasStrongNav = HITL_STRONG_NAV_RE.test(bottom6);

  // 1. Multi-line numbered selector (Codex / Claude Code / Antigravity / Gemini CLI)
  // Keep all visible continuation lines; long scopes can wrap across many rows.
  const candidates = [];
  for (let idx = 0; idx < tailLines.length; idx++) {
    const m = tailLines[idx].match(NUMBERED_OPT_RE);
    if (m) {
      let text = m[2].trim();
      for (let look = 1; idx + look < tailLines.length; look++) {
        const nextLine = tailLines[idx + look].trim();
        if (!nextLine || NUMBERED_OPT_RE.test(nextLine) || HITL_STRONG_NAV_RE.test(nextLine) || HITL_WEAK_CANCEL_RE.test(nextLine) || /^[─━─-]{4,}$/.test(nextLine)) {
          break;
        }
        text += ' ' + nextLine;
      }
      candidates.push({ num: Number(m[1]), text, lineIdx: idx });
    }
  }

  // 1a. Standard full sequence starting at 1..N
  const lastOneIdx = candidates.map(c => c.num).lastIndexOf(1);
  if (lastOneIdx !== -1) {
    const seq = [];
    let expected = 1;
    for (let i = lastOneIdx; i < candidates.length && expected <= 9; i++) {
      if (candidates[i].num === expected) {
        seq.push(candidates[i]);
        expected++;
      }
    }
    if (seq.length >= 2) {
      return seq.map(formatParsedOption);
    }
  }

  // 1b. Narrow-pane wrapped fallback: options 1..k-1 scrolled above viewport, leaving consecutive tail k..N
  // (e.g. "3. Yes, and always allow ... (Persist to settings.json)" + "4. No, cancel" above "↑/↓ Navigate · tab Amend")
  if (candidates.length >= 2) {
    const tailSeq = [candidates[candidates.length - 1]];
    for (let i = candidates.length - 2; i >= 0; i--) {
      if (candidates[i].num === tailSeq[0].num - 1) {
        tailSeq.unshift(candidates[i]);
      } else if (candidates[i].num < tailSeq[0].num) {
        break;
      }
    }
    const looksLikeHitlTail = tailSeq.length >= 2 &&
      tailSeq[0].num >= 2 &&
      tailSeq[tailSeq.length - 1].num <= 9 &&
      (hasStrongNav || tailSeq.some(c => HITL_CONFIRM_OPT_RE.test(c.text) || HITL_CANCEL_OPT_RE.test(c.text)));

    if (looksLikeHitlTail) {
      const mapped = tailSeq.map(formatParsedOption);
      if (hasStrongNav) {
        // Prepend direct key [1] shortcut so operator can approve option 1 even when narrow pane scrolled it off top
        mapped.unshift({
          keyStroke: '1 Enter',
          badge: '1',
          fullText: 'Yes, allow once (option 1 above fold)',
          shortLabel: 'Yes, allow once (1)',
          isCancel: false,
          isPrimary: true
        });
      }
      return mapped;
    }
  }

  // 2. Inline bracketed prompt fallback: "[1] Yes  [2] Always  [n] Cancel"
  const nonEmptyTail = tailLines.filter(l => l.trim()).slice(-5).join(' ');
  const inlineMatches = [...nonEmptyTail.matchAll(/\[([1-9a-zA-Z])\]\s*([^[\]\n]{2,36})/g)];
  if (inlineMatches.length >= 2) {
    return inlineMatches.map((m, idx) => {
      const k = m[1];
      const txt = m[2].trim();
      return {
        keyStroke: `${k} Enter`,
        badge: k,
        fullText: txt,
        shortLabel: txt.length > 36 ? txt.slice(0, 34) + '…' : txt,
        isCancel: /^(n|esc|q)$/i.test(k) || /cancel|отмен/i.test(txt),
        isPrimary: idx === 0
      };
    });
  }

  // 3. Unnumbered arrow-navigated confirmation menu (Devin CLI: "❭ Allow ... / Yes, and allow all ... / Deny" + "↑↓ select · ... · ↵ confirm · esc cancel")
  const hasHeaderInTail = HITL_HEADER_RE.test(tailLines.slice(-20).join('\n'));
  if (hasStrongNav || hasHeaderInTail) {
    let navIdx = -1;
    for (let i = tailLines.length - 1; i >= Math.max(0, tailLines.length - 8); i--) {
      if (HITL_STRONG_NAV_RE.test(tailLines[i])) {
        navIdx = i;
        break;
      }
    }
    let menuEnd = navIdx >= 0 ? navIdx : tailLines.length;
    while (menuEnd > 0 && !tailLines[menuEnd - 1].trim()) menuEnd--;
    let menuStart = menuEnd;
    for (let i = menuEnd - 1; i >= Math.max(0, menuEnd - 18); i--) {
      const trimmed = tailLines[i].trim();
      if (!trimmed || /^[─━─═-]{4,}$/.test(trimmed) || HITL_HEADER_RE.test(trimmed)) break;
      menuStart = i;
    }
    const block = tailLines.slice(menuStart, menuEnd);
    const items = [];
    let selectedIdx = -1;
    for (const rawLine of block) {
      const trimmed = rawLine.trim();
      if (!trimmed || HITL_STRONG_NAV_RE.test(trimmed)) continue;
      const curMatch = rawLine.match(UNNUMBERED_CURSOR_OPT_RE);
      if (curMatch) {
        selectedIdx = items.length;
        items.push({ text: curMatch[1].trim(), selected: true });
      } else if (HITL_CONFIRM_OPT_RE.test(trimmed)) {
        items.push({ text: trimmed, selected: false });
      } else if (items.length > 0) {
        items[items.length - 1].text += ' ' + trimmed;
      }
    }
    const hasAllow = items.some(it => HITL_CONFIRM_OPT_RE.test(it.text) && !HITL_CANCEL_OPT_RE.test(it.text));
    const hasCancel = items.some(it => HITL_CANCEL_OPT_RE.test(it.text));
    const supportsEscCancel = /esc\s+(?:to\s+)?cancel/i.test(bottom6);
    if (items.length >= 2 && selectedIdx >= 0 && hasAllow && hasCancel) {
      return items.map((it, idx) => {
        const txt = String(it.text || '').replace(/\s+/g, ' ').trim();
        const isCancel = HITL_CANCEL_OPT_RE.test(txt);
        const delta = idx - selectedIdx;
        let keyStroke = 'Enter';
        let badge = '↵';
        if (isCancel && supportsEscCancel) {
          keyStroke = 'Escape';
          badge = 'Esc';
        } else if (delta > 0 && delta <= 4) {
          keyStroke = `${Array(delta).fill('Down').join(' ')} Enter`;
          badge = `${'↓'.repeat(delta)}↵`;
        } else if (delta < 0 && delta >= -4) {
          keyStroke = `${Array(-delta).fill('Up').join(' ')} Enter`;
          badge = `${'↑'.repeat(-delta)}↵`;
        }
        return {
          keyStroke,
          badge,
          fullText: txt,
          shortLabel: txt.length > 44 ? txt.slice(0, 42) + '…' : txt,
          isCancel,
          isPrimary: idx === 0 && !isCancel
        };
      });
    }
  }

  return [];
}

/**
 * High-precision detector for an active, blocking interactive confirmation prompt
 * at the bottom of a tmux screen (Antigravity/agy, Claude Code, Codex CLI, Gemini, Pi).
 * Handles narrow split panes where long wrapped commands push options 1..2 above viewport,
 * while strictly rejecting normal markdown lists, stale scrollback, and active spinners with bare "esc to cancel".
 */
function extractSafeCommandSnippet(screenText) {
  const raw = currentPromptCommand(screenText);
  if (!raw) return '';
  const safe = safePromptText(raw).replace(/\s+/g, ' ').trim();
  const chars = Array.from(safe);
  return chars.length > 76 ? chars.slice(0, 75).join('') + '…' : safe;
}

/**
 * Formats a human-readable, secret-safe single-line explanation of why an agent
 * is waiting on HITL input — never leaks raw internal enum `permission_prompt`.
 */
export function formatHitlWaitLabel(reason = '', commandPreview = '', lang = 'en') {
  const en = lang === 'en';
  const cmd = String(commandPreview || '').replace(/\s+/g, ' ').trim();
  if (cmd) {
    if (/^(?:requesting\s+|allow\s+|do\s+you\s+want\s+to\s+)/i.test(cmd) || /\?$/.test(cmd)) {
      return cmd;
    }
    return en ? `Waiting to run: ${cmd}` : `Ждёт разрешения: ${cmd}`;
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason || /^(?:permission_prompt|interactive_prompt|approval_prompt|needs_input|hitl)$/i.test(cleanReason)) {
    return en ? 'Waiting for permission in terminal' : 'Ждёт разрешения в терминале';
  }
  const menuMatch = cleanReason.match(/^menu\s*\((\d+)\s+options?\)$/i);
  if (menuMatch) {
    const n = Number(menuMatch[1]);
    if (en) return `Waiting for choice (${n} options)`;
    const word = n % 10 === 1 && n % 100 !== 11 ? 'вариант' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'варианта' : 'вариантов');
    return `Ждёт выбора (${n} ${word})`;
  }
  return cleanReason;
}

export function detectLiveHitlPrompt(screenText) {
  if (!screenText || typeof screenText !== 'string') {
    return { blocked: false, reason: '', commandPreview: '', options: [] };
  }
  return detectPlainHitlPrompt(stripTerminalFormatting(screenText));
}

function detectPlainHitlPrompt(screenText) {
  const nonEmpty = screenText.split(/\r?\n/).map(l => l.trimEnd()).filter(l => l.trim().length > 0);
  if (nonEmpty.length === 0) {
    return { blocked: false, reason: '', commandPreview: '', options: [] };
  }

  const tail = nonEmpty.slice(-48);
  // A completed menu can still be in the last few lines above the next empty input.
  const lastInput = tail.findLastIndex(line => IDLE_BARE_PROMPT_RE.test(line.trim()));
  if (lastInput >= 0 && tail.slice(lastInput + 1).every(line =>
    IDLE_FOOTER_MARKER_RE.test(line.trim()) || /^\s*[-─━═]+\s*$/.test(line))) {
    return { blocked: false, reason: '', commandPreview: '', options: [] };
  }
  const tailText = tail.join('\n');
  const bottom5 = tail.slice(-5).join('\n');
  const bottom3 = tail.slice(-3).join('\n');

  const options = parseInteractivePromptOptions(tailText);
  const hasStrongNav = HITL_STRONG_NAV_RE.test(bottom5);
  const hasWeakCancel = HITL_WEAK_CANCEL_RE.test(bottom5);
  const hasPromptHeader = HITL_HEADER_RE.test(tail.slice(-32).join('\n'));
  const hasConfirmOpt = options.some(o => HITL_CONFIRM_OPT_RE.test(o.fullText || '') || o.isCancel);

  // Rule 1: Unambiguous interactive dialog footer at bottom of viewport (e.g. "↑/↓ Navigate · tab Amend")
  // Never printed while idle or actively streaming; guarantees detection even on narrow 28-col panes.
  if (hasStrongNav) {
    return {
      blocked: true,
      reason: 'permission_prompt',
      commandPreview: extractSafeCommandSnippet(tailText),
      options
    };
  }

  // Locate the last option line in tail so scrolled-up historical menus never false-trigger
  let lastOptionIdx = -1;
  if (options.length >= 2) {
    const lastOpt = options[options.length - 1];
    if (/^\d+$/.test(lastOpt.badge)) {
      const numRe = new RegExp(`^\\s*(?:[›❯>*•]\\s*)?${lastOpt.badge}[.)]\\s+`);
      for (let i = tail.length - 1; i >= 0; i--) {
        if (numRe.test(tail[i])) {
          lastOptionIdx = i;
          break;
        }
      }
    } else {
      const headToken = String(lastOpt.fullText || '').slice(0, 24).toLowerCase();
      for (let i = tail.length - 1; i >= 0; i--) {
        const cleaned = tail[i].replace(/^\s*[❭›❯>▸]\s*/, '').trim().toLowerCase();
        if (headToken && cleaned.startsWith(headToken)) {
          lastOptionIdx = i;
          break;
        }
      }
    }
    if (lastOptionIdx === -1 && /\[[1-9a-zA-Z]\]/.test(bottom5)) {
      lastOptionIdx = tail.length - 1;
    }
  }
  const nearBottom = lastOptionIdx !== -1 && (tail.length - 1 - lastOptionIdx) <= 7;

  if (options.length >= 2 && nearBottom && (hasPromptHeader || hasConfirmOpt || hasWeakCancel)) {
    return {
      blocked: true,
      reason: hasPromptHeader ? 'permission_prompt' : `menu (${options.length} options)`,
      commandPreview: extractSafeCommandSnippet(tailText),
      options
    };
  }

  // Reject bare "esc to cancel" when an active braille spinner / streaming marker is at the bottom
  const bottomSpinner = ACTIVE_TERMINAL_WORK_RE.test(tail.slice(-8).join('\n'));
  if (hasPromptHeader && hasWeakCancel && !bottomSpinner) {
    return { blocked: true, reason: 'permission_prompt', commandPreview: extractSafeCommandSnippet(tailText), options };
  }

  if (HITL_BOTTOM_YN_RE.test(bottom3)) {
    return { blocked: true, reason: 'permission_prompt', commandPreview: extractSafeCommandSnippet(tailText), options };
  }

  return { blocked: false, reason: '', commandPreview: '', options: [] };
}

/**
 * Returns parsed interactive quick-answer options ONLY when a genuine blocking
 * HITL prompt is currently active at the bottom of the screen.
 * Rejects normal assistant Markdown numbered lists ("1. ... 2. ... 3. ...") and
 * stale scrolled-up menus so idle agents never show bogus prompt buttons.
 */
export function getLiveHitlOptions(screenText) {
  const hitl = detectLiveHitlPrompt(screenText);
  return hitl.blocked && Array.isArray(hitl.options) ? hitl.options : [];
}

// The evaluator redactor is Node-only. For this browser view, suppress a whole sensitive
// field before shortening it: a wrapped or quoted credential must not leave a visible suffix.
const SENSITIVE_PROMPT_PATTERNS = [
  /\b(?:bearer|basic|authorization|proxy-authorization|cookie|set-cookie)\s*[:=\s]/i,
  /(?:api[-_]?key|access[-_]?key|private[-_]?key|auth[-_]?key|token|secret|passwd|password|credential|signature)[\w-]*["']?\s*[:=]/i,
  /--[\w-]*(?:key|token|secret|pass(?:word|wd)?|credential|auth|cookie|user)(?:[=\s]|$)/i,
  /\b(?:curl|wget)\b.*\s-(?:u|b)\s*\S|:\/\/[^/\s@]+:[^/\s@]*@/i,
  /-----BEGIN [^-]*PRIVATE KEY|\b(?:sk[-_](?:proj[-_]|live[-_]|test[-_])?[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]+|AIza[\w-]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[\w-]+|ts_[\w-]{16,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/
];

function stripTerminalFormatting(text) {
  return text
    .replace(/(?:\x1b\]|\x9d)[^\x07\x1b]*(?:\x07|\x1b\\|$)/g, '')
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '');
}

function safePromptText(text) {
  if (!SENSITIVE_PROMPT_PATTERNS.some(pattern => pattern.test(text))) return text;
  // Keep the executable identifiable when credentials in its arguments must be hidden.
  const command = text.match(/^([a-z][a-z0-9.-]{0,31})\s/i);
  return command && !SENSITIVE_PROMPT_PATTERNS.some(pattern => pattern.test(command[0]))
    ? command[1] + ' [REDACTED]' : '[REDACTED]';
}

function findPromptMenuStartIndex(lines) {
  let end = lines.findLastIndex(line => NUMBERED_OPT_RE.exec(line)?.[1] === '1');
  if (end >= 0) return end;
  end = lines.findIndex(line => NUMBERED_OPT_RE.test(line) || /^\[[1-9a-z]\]/i.test(line));
  if (end >= 0) return end;
  const cursorIdx = lines.findLastIndex(line => {
    const m = line.match(UNNUMBERED_CURSOR_OPT_RE);
    return Boolean(m && (HITL_CONFIRM_OPT_RE.test(m[1]) || HITL_CANCEL_OPT_RE.test(m[1])));
  });
  if (cursorIdx >= 0) {
    let start = cursorIdx;
    while (start > 0 && (HITL_CONFIRM_OPT_RE.test(lines[start - 1]) || HITL_CANCEL_OPT_RE.test(lines[start - 1])) && !HITL_HEADER_RE.test(lines[start - 1])) {
      start--;
    }
    return start;
  }
  return lines.length;
}

function currentPromptCommand(screen) {
  const lines = screen.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(-48);
  const last = lines.at(-1);
  if (!last) return '';
  if (/(?:\[y\/n\]|\(y\/n\))\s*$/i.test(last)) return last;

  // Work backwards from the current menu; never pick a command from an older exchange.
  const end = findPromptMenuStartIndex(lines);
  let question = '';
  let shellFallback = '';
  for (let i = end - 1; i >= Math.max(0, end - 12); i--) {
    const line = lines[i];
    if (NUMBERED_OPT_RE.test(line) || HITL_STRONG_NAV_RE.test(line) || IDLE_BARE_PROMPT_RE.test(line)) break;
    const bash = line.match(/^(?:[●⏺]\s*)?Bash\((.+)\)$/i);
    if (bash) return bash[1];
    const devinReq = line.match(/^(?:[●⏺]\s*)?(Requesting\s+(?:write|read|exec|shell|command|sandbox|file|network|tool)?\s*(?:access|permission)\b.+)$/i);
    if (devinReq && !/^requesting\s+permission\s+for:/i.test(devinReq[1])) return devinReq[1];
    if (!shellFallback && /^\$\s+(.+)$/.test(line)) {
      const joined = [];
      for (const part of lines.slice(i, end)) {
        if (/^(?:run this command\?|justification:|reason:)/i.test(part)) break;
        if (!/^[-─━]+$/.test(part)) joined.push(part);
      }
      shellFallback = joined.join(' ').replace(/^\$\s+/, '');
      continue;
    }
    if (/^(?:requesting permission for:|would you like to run\b|выполнить следующую команду\b)/i.test(line)) {
      const inline = line.match(/^requesting permission for:\s*(.+)/i);
      const promptBody = lines.slice(i + 1, end);
      const shellLine = promptBody.findIndex(part => /^\$\s/.test(part));
      const commandLines = [];
      for (const part of promptBody.slice(Math.max(0, shellLine))) {
        if (/^(?:run this command\?|justification:|reason:)/i.test(part)) break;
        if (!/^[-─━]+$/.test(part)) commandLines.push(part);
      }
      const command = inline?.[1] || commandLines.join(' ');
      return command.replace(/^\$\s+/, '') || shellFallback || line;
    }
    if (/^(?:allow\b.*\?|do you want to\b.*\?|run this command\?)$/i.test(line)) {
      if (question || shellFallback) break;
      question = line;
      if (!/^(?:allow this (?:command|tool|action)|do you want to proceed|run this command)\?$/i.test(line)) return line;
    }
  }
  return shellFallback || question;
}

function extractPromptContextLines(screen, maxLines = 3) {
  const lines = screen.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(-48);
  if (!lines.length) return [];
  const end = findPromptMenuStartIndex(lines);
  const picked = [];
  for (let i = end - 1; i >= Math.max(0, end - 10) && picked.length < maxLines; i--) {
    const line = lines[i];
    if (NUMBERED_OPT_RE.test(line) || HITL_STRONG_NAV_RE.test(line) || IDLE_BARE_PROMPT_RE.test(line)) break;
    if (/^[-─━=]+$/.test(line) || /^\[(?:tmux:\s*)?[^\]]+\]\s*/i.test(line)) continue;
    const sanitized = safePromptText(line);
    const chars = Array.from(sanitized);
    picked.push(chars.length > 96 ? chars.slice(0, 95).join('') + '…' : sanitized);
  }
  return picked.reverse();
}

const SCOPE_SLIDER_RE = /←\s*([◼■▪◻□▫]+)\s*→\s*(.+)$/;
const SCOPE_FOOTER_RE = /←→\s*(?:1-\d+\s*)?scope\b/i;

function extractPromptScopeControl(screen, rawOptions = []) {
  const hasFooterHint = SCOPE_FOOTER_RE.test(screen.split(/\r?\n/).slice(-8).join('\n'));
  for (const opt of rawOptions) {
    const m = String(opt?.fullText || '').match(SCOPE_SLIDER_RE);
    if (m) {
      return {
        hasScopeToggle: true,
        slider: m[1].trim(),
        currentScope: safePromptText(m[2].replace(/\s+/g, ' ').trim()),
        prevKey: 'Left',
        nextKey: 'Right'
      };
    }
  }
  if (hasFooterHint) {
    return {
      hasScopeToggle: true,
      slider: '',
      currentScope: '',
      prevKey: 'Left',
      nextKey: 'Right'
    };
  }
  return null;
}

/** Presentation data for both approval surfaces. Only sanitized text reaches their tooltips. */
export function getHitlPromptPresentation(screenText) {
  const screen = typeof screenText === 'string' ? stripTerminalFormatting(screenText) : '';
  const hitl = detectPlainHitlPrompt(screen);
  if (!hitl.blocked) return { preview: '', fullCommand: '', options: [], contextLines: [], scopeControl: null };
  const fullCommand = safePromptText(currentPromptCommand(screen));
  const characters = Array.from(fullCommand);
  const preview = characters.length > 180 ? characters.slice(0, 179).join('') + '…' : fullCommand;
  const scopeControl = extractPromptScopeControl(screen, hitl.options);
  const options = hitl.options.map(opt => {
    const cleanedSliderText = String(opt.fullText || '').replace(/\s*←\s*[◼■▪◻□▫]+\s*→\s*/g, ' · ');
    const fullText = safePromptText(cleanedSliderText);
    const shortLabel = fullText.length > 44 ? fullText.slice(0, 42) + '…' : fullText;
    return fullText === opt.fullText ? opt : { ...opt, fullText, shortLabel };
  });
  const contextLines = extractPromptContextLines(screen, 3);
  return { preview, fullCommand, options, contextLines, scopeControl };
}

export function extractHitlCommandPreview(screenText) {
  return getHitlPromptPresentation(screenText).preview;
}

/**
 * Best-effort model extraction from live terminal banners/footers for terminal-hosted
 * agents (e.g. Antigravity CLI "accept-edits · Gemini 4 Neon · xhigh", Codex, Claude).
 */
export function extractDetectedTerminalModel(screenText) {
  if (!screenText || typeof screenText !== 'string') return '';
  const nonEmpty = screenText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const sample = nonEmpty.slice(-36).join('\n');

  // Antigravity CLI footer: "accept-edits · Gemini 4 Neon · xhigh"
  const agyFooter = sample.match(/(?:accept-edits|auto-edit|plan|default)\s*[·•]\s*([A-Za-z0-9][A-Za-z0-9 ._-]{2,36}?)(?:\s*[·•]\s*(xhigh|high|medium|low))?(?:\s*[·•]|\s*$)/im);
  if (agyFooter && agyFooter[1]) {
    const base = agyFooter[1].trim();
    const eff = agyFooter[2] ? ` (${agyFooter[2].trim()})` : '';
    return `${base}${eff}`;
  }

  // Antigravity CLI header banner: "Gemini 4 Neon (XHigh)"
  const agyBanner = sample.match(/\b(Gemini\s+\d+(?:\.\d+)?(?:\s+[A-Za-z0-9-]+){0,3}(?:\s*\((?:XHigh|High|Medium|Low|Pro|Flash)\))?)/i);
  if (agyBanner && agyBanner[1]) return agyBanner[1].trim();

  // Codex footer: "GPT-6.1-Sol high · ..."
  const codexFooter = sample.match(/\b(GPT-[0-9][A-Za-z0-9.-]*(?:\s+(?:xhigh|high|medium|low))?)\b/i);
  if (codexFooter && codexFooter[1]) return codexFooter[1].trim();

  // Claude Code footer/banner: "Claude Opus 4.6" / "Sonnet 4.5"
  const claudeBanner = sample.match(/\b(Claude\s+(?:Opus|Sonnet|Haiku)\s+\d+(?:\.\d+)?)\b/i);
  if (claudeBanner && claudeBanner[1]) return claudeBanner[1].trim();

  // Devin CLI footer: "SWE-2 High · autonomous"
  const devinFooter = sample.match(/\b(SWE-\d+(?:\.\d+)?(?:\s+(?:High|Medium|Low|Pro|Mini))?)\b/i);
  if (devinFooter && devinFooter[1]) return devinFooter[1].trim();

  return '';
}

/**
 * Detects whether an idle agent prompt line (❭ / › / ❯ / >) currently holds unsent typed text
 * (as opposed to an empty input or built-in placeholder like "Ask Codex to do anything").
 */
export function hasDirtyTerminalInputBox(screenText) {
  if (!screenText || typeof screenText !== 'string') return false;
  const nonEmpty = stripTerminalFormatting(screenText)
    .split(/\r?\n/)
    .map(l => l.trimEnd())
    .filter(l => l.trim().length > 0);
  const tail10 = nonEmpty.slice(-10);
  for (let i = tail10.length - 1; i >= 0; i--) {
    const line = tail10[i];
    if (IDLE_FOOTER_MARKER_RE.test(line.trim())) continue;
    const m = line.match(/^\s*[❭›❯>▸]\s*(.*)$/);
    if (!m) continue;
    if (IDLE_BARE_PROMPT_RE.test(line)) return false;
    const content = m[1].trim();
    if (!content) return false;
    if (/^(?:ask\s+codex\b|ask\s+devin\b|ask\s+anything\b|type\s+your\s+message\b|send\s+a\s+message\b|try\s+"|\/help\b|accept-edits\b)/i.test(content)) {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * High-precision detector for a terminal AI agent (Antigravity/agy, Claude Code, Codex, Gemini)
 * sitting idle at its empty input prompt — prevents OpenRig terminal-motion false 'working' states.
 * Never returns idle when a live HITL prompt or active spinner/working marker is visible.
 */
export function detectTerminalIdleAtPrompt(screenText) {
  if (!screenText || typeof screenText !== 'string') {
    return { idle: false, reason: '' };
  }
  if (detectLiveHitlPrompt(screenText).blocked) {
    return { idle: false, reason: '' };
  }
  const nonEmpty = screenText.split(/\r?\n/).map(l => l.trimEnd()).filter(l => l.trim().length > 0);
  if (nonEmpty.length === 0) {
    return { idle: false, reason: '' };
  }

  const tail12 = nonEmpty.slice(-12);
  const tail12Text = tail12.join('\n');
  if (ACTIVE_TERMINAL_WORK_RE.test(tail12Text)) {
    return { idle: false, reason: '' };
  }

  const bottom6 = nonEmpty.slice(-6);
  const hasFooterMarker = bottom6.some(l => IDLE_FOOTER_MARKER_RE.test(l.trim()));
  const hasBarePrompt = bottom6.some(l => IDLE_BARE_PROMPT_RE.test(l));

  if (hasFooterMarker || hasBarePrompt) {
    return { idle: true, reason: 'idle_at_prompt' };
  }

  return { idle: false, reason: '' };
}

/**
 * Unified multi-harness screen state classifier (Antigravity/Gemini CLI, Claude Code, Codex CLI, Pi).
 * Produces one canonical verdict ('needs-input' | 'working' | 'idle' | 'unknown') + detected harness profile.
 */
export function classifyTerminalScreen(screenText, hint = '') {
  const raw = typeof screenText === 'string' ? screenText : '';
  const lowerHint = String(hint || '').toLowerCase();

  let harness = 'generic';
  if (/antigravity cli|accept-edits mode|gemini \d|tab amend/i.test(raw) || lowerHint.includes('agy')) {
    harness = 'antigravity';
  } else if (/←\s*[◼■▪◻□▫]+\s*→|↑↓\s*select\s*[·•]\s*←→|save to global config\.json|ask devin to build features|\bswe-\d+(?:\.\d+)?(?:\s+\w+)?\s*[·•]\s*(?:autonomous|interactive)\b|app\.devin\.ai/i.test(raw) || lowerHint.includes('devin')) {
    harness = 'devin';
  } else if (/ask codex to do anything|tell codex what to do/i.test(raw) || lowerHint.includes('codex')) {
    harness = 'codex';
  } else if (/claude code|bypass permissions|auto-accept edits/i.test(raw) || lowerHint.includes('claude')) {
    harness = 'claude-code';
  } else if (lowerHint.includes('pi')) {
    harness = 'pi';
  }

  const detectedModel = extractDetectedTerminalModel(raw);

  const hitl = detectLiveHitlPrompt(raw);
  if (hitl.blocked) {
    return {
      state: 'needs-input',
      harness,
      detectedModel,
      blocked: true,
      working: false,
      idleAtPrompt: false,
      shellExited: false,
      reason: hitl.reason || 'permission_prompt',
      commandPreview: hitl.commandPreview || '',
      options: hitl.options || []
    };
  }

  const nonEmpty = raw.split(/\r?\n/).map(l => l.trimEnd()).filter(l => l.trim().length > 0);
  const tail12Text = nonEmpty.slice(-12).join('\n');
  const bottom4Text = nonEmpty.slice(-4).join('\n');
  const isActivelyWorking = ACTIVE_TERMINAL_WORK_RE.test(tail12Text) || HITL_WEAK_CANCEL_RE.test(bottom4Text);
  if (isActivelyWorking) {
    return {
      state: 'working',
      harness,
      detectedModel,
      blocked: false,
      working: true,
      idleAtPrompt: false,
      shellExited: false,
      reason: 'active_spinner',
      options: []
    };
  }

  const idleRes = detectTerminalIdleAtPrompt(raw);
  if (idleRes.idle) {
    return {
      state: 'idle',
      harness,
      detectedModel,
      blocked: false,
      working: false,
      idleAtPrompt: true,
      shellExited: false,
      reason: idleRes.reason || 'idle_at_prompt',
      options: []
    };
  }

  // Detect exited agent sitting at a bare OS shell prompt (zsh %, sh-3.2$, bash-5.2$)
  const bottom3Lines = nonEmpty.slice(-3).map(l => l.trim());
  const lastLine = bottom3Lines[bottom3Lines.length - 1] || '';
  const looksLikeBareShell = lastLine && (
    SHELL_EXIT_PROMPT_RE.test(lastLine) ||
    (lastLine === '%' && bottom3Lines.some(l => /@|\.[a-z]+/i.test(l))) ||
    (/[%$]\s*$/.test(lastLine) && bottom3Lines.some(l => /^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+/.test(l)))
  );
  if (looksLikeBareShell) {
    return {
      state: 'shell-exited',
      harness,
      detectedModel,
      blocked: false,
      working: false,
      idleAtPrompt: false,
      shellExited: true,
      reason: 'shell_exited',
      options: []
    };
  }

  return {
    state: 'unknown',
    harness,
    detectedModel,
    blocked: false,
    working: false,
    idleAtPrompt: false,
    shellExited: false,
    reason: '',
    options: []
  };
}
