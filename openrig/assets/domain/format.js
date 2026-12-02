/**
 * Shared pure zero-DOM formatting and escaping utilities for RigCommander.
 * Safe to import from Node.js backend modules, domain models, UI views, and unit tests.
 */

const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
});

/**
 * Escapes untrusted strings for safe HTML text and quoted attribute interpolation.
 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch] || ch);
}

/**
 * Strips the `@rig` suffix from a canonical seat identifier (e.g. `dev-coder@core` -> `dev-coder`).
 */
export function shortSeat(seatId) {
  const s = String(seatId || '').trim();
  const at = s.indexOf('@');
  return at > 0 ? s.slice(0, at) : s;
}

/**
 * Extracts the rig identifier from a canonical seat identifier (e.g. `dev-coder@core` -> `core`).
 */
export function rigFromSeat(seatId) {
  const s = String(seatId || '').trim();
  const at = s.indexOf('@');
  return at > 0 ? s.slice(at + 1) : '';
}

/**
 * Parses a numeric epoch timestamp or ISO date string to milliseconds; returns `0` when invalid.
 */
export function toMs(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (!val) return 0;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}
