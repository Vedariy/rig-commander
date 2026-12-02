/**
 * Pure zero-DOM Epic & Slice classification helpers.
 * Shared across shift-digest, finops, gantt-model, and topology-view without circular imports.
 */

export function isQaSeat(seatId) {
  return /(?:check|qa|verif|audit)/i.test(String(seatId || ''));
}

export function isOwnerOrOpsSeat(seatId) {
  return /(?:owner|operator|lead|dispatch|manager|orchestrat)/i.test(String(seatId || ''));
}

export function cleanSliceName(raw) {
  const name = String(raw || '').replace(/^slice:/i, '').trim();
  if (!name || name === 'noise' || name === 'general' || /^q:qitem-recovery-/i.test(name) || /stuck-sweep|change-detector|opgate/i.test(name)) {
    return '';
  }
  return name;
}

const TECHNICAL_EPIC_PREFIXES = new Set(['q', 'qitem', 'q:qitem', 'slice', 'task', 'item', 'chain', 'job', 'work', 'run', 'auto']);

function extractEpicTokens(sliceName) {
  const raw = String(sliceName || '').trim().toLowerCase();
  if (!raw || /^q:qitem[-_]/i.test(raw) || /^qitem[-_]/i.test(raw)) return [];
  const tokens = raw.split(/[-_/]+/).filter(Boolean);
  if (tokens.length === 0 || TECHNICAL_EPIC_PREFIXES.has(tokens[0]) || /^\d+$/.test(tokens[0])) {
    return [];
  }
  return tokens;
}

/**
 * Pure 2-pass Epic grouping for slices:
 * 1. Explicit `epic` / `mission` metadata wins.
 * 2. Pass A: Shared 2-token prefix (e.g. `trex-pay-*` across >=2 slices).
 * 3. Pass B: Among remaining slices only, shared 1-token prefix (`ux-*`, `elb-*` across >=2 slices).
 * 4. Fallback: `project` / `rigId` so singletons & raw `q:qitem-*` IDs never create noisy groups.
 */
export function inferEpicGroups(sliceEntries = []) {
  const list = Array.isArray(sliceEntries) ? sliceEntries : [];
  const resolved = new Array(list.length).fill(null);
  const p2Counts = new Map();

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s) continue;
    const explicit = String(s.explicitEpic || '').trim();
    if (explicit && !/^(default|none|general)$/i.test(explicit)) {
      resolved[i] = explicit;
      continue;
    }
    const tokens = extractEpicTokens(s.slice);
    if (tokens.length >= 3 && !/^\d+$/.test(tokens[1])) {
      const p2 = `${tokens[0]}-${tokens[1]}`;
      p2Counts.set(p2, (p2Counts.get(p2) || 0) + 1);
    }
  }

  const p1Counts = new Map();
  for (let i = 0; i < list.length; i++) {
    if (resolved[i]) continue;
    const s = list[i];
    if (!s) continue;
    const tokens = extractEpicTokens(s.slice);
    if (tokens.length >= 3 && !/^\d+$/.test(tokens[1])) {
      const p2 = `${tokens[0]}-${tokens[1]}`;
      if ((p2Counts.get(p2) || 0) >= 2) {
        resolved[i] = p2;
        continue;
      }
    }
    if (tokens.length >= 2) {
      const p1 = tokens[0];
      p1Counts.set(p1, (p1Counts.get(p1) || 0) + 1);
    }
  }

  return list.map((s, i) => {
    if (resolved[i]) return { ...s, epic: resolved[i] };
    const tokens = extractEpicTokens(s && s.slice);
    if (tokens.length >= 2) {
      const p1 = tokens[0];
      if ((p1Counts.get(p1) || 0) >= 2) return { ...s, epic: p1 };
    }
    const fallback = String((s && (s.project || s.rigId)) || (tokens[0] || 'general')).trim();
    return { ...s, epic: fallback || 'general' };
  });
}
