/**
 * TUI-Safe TMUX Key & Raw Command Dispatcher.
 * Enforces allowlisted tmux keys, read-only guard, bare-shell/HITL/dirty-input vetoes.
 */
import { classifyTerminalScreen, hasDirtyTerminalInputBox } from '../assets/domain/prompt-parser.js';
import { buildTmuxArgs } from './universal-discovery.mjs';

const WRAPPER_REFUSAL_RE = /behind a wrapper|could not verify its expected .* agent/i;
const STALE_PROMPT_REFUSAL_RE = /is at an interactive prompt\b[^.\n]*(?:pane unrecognized|permission_request_unverified|PermissionPromptConfirmed|stale)/i;
const DEFAULT_ALLOWED_TMUX_KEY_RE = /^([1-9]|[a-zA-Z]|Enter|Escape|Tab|Space|BSpace|Up|Down|Left|Right|C-c|C-u|C-d|C-z|C-l)$/;

export function sleepMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function parseAllowedTmuxKeys(text, allowedKeyRe = DEFAULT_ALLOWED_TMUX_KEY_RE) {
  const keys = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (keys.length === 0 || keys.length > 6) return null;
  for (const k of keys) {
    if (k.startsWith('-') || !allowedKeyRe.test(k)) return null;
  }
  return keys;
}

export async function sendPacedTmuxRaw({ target, cleanText, execFn, waitFn = sleepMs, tmuxBin = 'tmux', tmuxSocket = '' }) {
  const escRes = await execFn(tmuxBin, buildTmuxArgs(tmuxSocket, ['send-keys', '-t', target, 'Escape']), 8000);
  if (!escRes.ok) {
    return { ok: false, statusCode: 409, output: escRes.output, error: escRes.output || 'tmux target unavailable' };
  }
  await waitFn(80);
  await execFn(tmuxBin, buildTmuxArgs(tmuxSocket, ['send-keys', '-t', target, 'C-e']), 8000);
  await execFn(tmuxBin, buildTmuxArgs(tmuxSocket, ['send-keys', '-t', target, 'C-u']), 8000);
  await waitFn(80);
  const literalRes = await execFn(tmuxBin, buildTmuxArgs(tmuxSocket, ['send-keys', '-t', target, '-l', cleanText]), 8000);
  if (!literalRes.ok) {
    return { ok: false, statusCode: 409, output: literalRes.output, error: literalRes.output || 'tmux literal send failed' };
  }
  await waitFn(cleanText.startsWith('/') ? 320 : 240);
  const enterRes = await execFn(tmuxBin, buildTmuxArgs(tmuxSocket, ['send-keys', '-t', target, 'Enter']), 8000);
  if (!enterRes.ok) {
    return { ok: false, statusCode: 409, output: enterRes.output, error: enterRes.output || 'tmux Enter send failed' };
  }
  return { ok: true, statusCode: 200, output: enterRes.output };
}

export function createTmuxDispatcher({
  readOnly = false,
  readOnlyErrorBody = { error: 'Read-only mode blocks terminal writes.' },
  tmuxSocket = '',
  defaultExecFn,
  defaultCaptureScreenFn,
  defaultRigBin = 'rig',
  defaultTmuxBin = 'tmux'
} = {}) {
  async function dispatchRawCommand({
    seat,
    cleanText,
    universalTarget = null,
    execFn = defaultExecFn,
    waitFn = sleepMs,
    captureScreenFn = defaultCaptureScreenFn,
    rigBin = defaultRigBin,
    tmuxBin = defaultTmuxBin
  }) {
    if (readOnly) {
      return {
        ok: false,
        statusCode: 403,
        code: 'READ_ONLY_MODE',
        output: '',
        error: readOnlyErrorBody.error
      };
    }
    if (!universalTarget) {
      const res = await execFn(rigBin, ['send', '--raw', seat, cleanText], 20000);
      if (res.ok) {
        return { ok: true, statusCode: 200, output: res.output, via: 'rig_raw' };
      }
      if (WRAPPER_REFUSAL_RE.test(res.output || '')) {
        const screen = await Promise.resolve(captureScreenFn(seat)).catch(() => '');
        const verdict = classifyTerminalScreen(screen || '');
        if (String(screen || '').trim() && !verdict.shellExited && !verdict.blocked) {
          const fb = await sendPacedTmuxRaw({ target: seat, cleanText, execFn, waitFn, tmuxBin, tmuxSocket });
          return { ...fb, via: 'tmux_wrapper_fallback' };
        }
        const guardReason = verdict.shellExited
          ? 'Live screen shows a bare OS shell (agent exited) — refusing to send prompt.'
          : verdict.blocked
            ? 'Live screen shows an active HITL permission prompt — resolve it first.'
            : res.output;
        return { ok: false, statusCode: 409, output: res.output, error: guardReason || res.output };
      }
      if (STALE_PROMPT_REFUSAL_RE.test(res.output || '')) {
        const screen = await Promise.resolve(captureScreenFn(seat)).catch(() => '');
        const verdict = classifyTerminalScreen(screen || '');
        if (String(screen || '').trim() && verdict.idleAtPrompt && !verdict.blocked && !verdict.shellExited && !verdict.working) {
          if (hasDirtyTerminalInputBox(screen)) {
            return {
              ok: false,
              statusCode: 409,
              output: res.output,
              error: `Input box on ${seat} already contains unsent text — clear it in tmux before sending ${cleanText}.`
            };
          }
          const fb = await sendPacedTmuxRaw({ target: seat, cleanText, execFn, waitFn, tmuxBin, tmuxSocket });
          return { ...fb, via: 'tmux_verified_idle_fallback' };
        }
        const guardReason = verdict.shellExited
          ? 'Live screen shows a bare OS shell (agent exited) — refusing to send prompt.'
          : verdict.blocked
            ? 'Live screen shows an active HITL permission prompt — resolve it first.'
            : res.output;
        return { ok: false, statusCode: 409, output: res.output, error: guardReason || res.output };
      }
      return {
        ok: false,
        statusCode: 409,
        output: res.output,
        error: res.output || `rig send --raw failed for ${seat}`
      };
    }

    const res = await sendPacedTmuxRaw({ target: universalTarget, cleanText, execFn, waitFn, tmuxBin, tmuxSocket });
    return { ...res, via: 'tmux_universal' };
  }

  return { dispatchRawCommand };
}
