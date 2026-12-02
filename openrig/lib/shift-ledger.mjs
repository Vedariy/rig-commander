/**
 * Persistent Named Shifts Ledger (`shifts.jsonl`, Slice 19).
 *
 * - Default path: ~/.config/rig-commander/shifts.jsonl (mode 0600, dir 0700).
 * - Redacts secrets & OS home paths before persisting via SecretRedactor.
 * - Strictly respects `readOnly: true` (0 disk writes in --read-only mode).
 * - Atomic temp + rename persistence with bounded retention (last 60 shifts).
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildShiftRecord, formatDefaultShiftLabel } from '../assets/domain/shift-digest.js';
import { stripAnsiAndRedact } from './ai-evaluator/redactor.mjs';

const DEFAULT_MAX_SHIFTS = 60;

export function resolveDefaultShiftLedgerPath() {
  if (process.env.RIGCOMMANDER_SHIFTS_FILE) {
    return path.resolve(process.env.RIGCOMMANDER_SHIFTS_FILE);
  }
  const home = process.env.HOME || os.homedir();
  return path.join(home, '.config', 'rig-commander', 'shifts.jsonl');
}

function redactClean(str, maxLen = 160) {
  const raw = String(str || '').trim().slice(0, maxLen * 2);
  if (!raw) return '';
  const { text } = stripAnsiAndRedact(raw, { redactPaths: true });
  return text.replace(/[\r\n]+/g, ' ').slice(0, maxLen);
}

function makeShiftId(nowMs = Date.now()) {
  const stamp = new Date(nowMs).toISOString().replace(/[-:T.]/g, '').slice(0, 14);
  const rand = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return `shift-${stamp}-${rand}`;
}

export class ShiftLedgerStore {
  constructor(options = {}) {
    this.filePath = options.filePath || resolveDefaultShiftLedgerPath();
    this.readOnly = Boolean(options.readOnly);
    this.maxShifts = Math.max(5, Number(options.maxShifts) || DEFAULT_MAX_SHIFTS);
    this.shifts = []; // closed shifts, oldest -> newest
    this.activeShift = null;
    this.loaded = false;
  }

  _ensureActiveShift(nowMs = Date.now(), lang = 'ru') {
    if (this.activeShift) return this.activeShift;
    const lastClosed = this.shifts.length > 0 ? this.shifts[this.shifts.length - 1] : null;
    const startMs = lastClosed && Date.parse(lastClosed.endedAt)
      ? Date.parse(lastClosed.endedAt)
      : nowMs - 8 * 3600_000;
    this.activeShift = {
      shiftId: makeShiftId(startMs),
      label: formatDefaultShiftLabel(startMs, lang),
      startedAt: new Date(startMs).toISOString(),
      status: 'open'
    };
    return this.activeShift;
  }

  loadSync() {
    this.loaded = true;
    const closed = [];
    let openState = null;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        for (const line of raw.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const obj = JSON.parse(trimmed);
            if (!obj || typeof obj !== 'object') continue;
            if (obj.recordType === 'active_shift' && obj.shiftId && obj.startedAt) {
              openState = {
                shiftId: String(obj.shiftId),
                label: String(obj.label || ''),
                startedAt: String(obj.startedAt),
                status: 'open'
              };
            } else if (obj.shiftId && obj.status === 'closed') {
              closed.push(obj);
            }
          } catch {
            // ignore partial/corrupt JSONL line safely
          }
        }
      }
    } catch {
      // start with clean in-memory state if unreadable
    }
    this.shifts = closed.slice(-this.maxShifts);
    this.activeShift = openState;
    this._ensureActiveShift();
    return this.shifts.length;
  }

  getActiveShift() {
    return { ...this._ensureActiveShift() };
  }

  listShifts(limit = 20) {
    const cap = Math.max(1, Math.min(this.maxShifts, Number(limit) || 20));
    return this.shifts.slice(-cap).reverse();
  }

  getShiftById(shiftId) {
    const id = String(shiftId || '').trim();
    if (!id) return null;
    return this.shifts.find(s => s.shiftId === id) || null;
  }

  getSummaryMeta() {
    return {
      fileName: path.basename(this.filePath),
      totalShifts: this.shifts.length,
      activeShift: this.getActiveShift()
    };
  }

  async _persistAtomic() {
    if (this.readOnly) return;
    const dir = path.dirname(this.filePath);
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    const lines = this.shifts.slice(-this.maxShifts).map(s => JSON.stringify(s));
    if (this.activeShift) {
      lines.push(JSON.stringify({ recordType: 'active_shift', ...this.activeShift }));
    }
    const payload = lines.join('\n') + '\n';
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    await fsp.writeFile(tmpPath, payload, { mode: 0o600, encoding: 'utf8' });
    await fsp.rename(tmpPath, this.filePath);
    try { await fsp.chmod(this.filePath, 0o600); } catch {}
  }

  async rotateShift({ label = '', nextLabel = '', note = '', closedBy = 'manual', digest = null, lang = 'ru', nowMs = Date.now() } = {}) {
    if (this.readOnly) {
      return { ok: false, code: 'READ_ONLY_MODE', error: 'Shift rotation is disabled in --read-only mode.' };
    }
    const cur = this._ensureActiveShift(nowMs, lang);
    const closedRaw = buildShiftRecord({
      shiftId: cur.shiftId,
      label: redactClean(label || cur.label, 96) || formatDefaultShiftLabel(Date.parse(cur.startedAt) || nowMs, lang),
      startedAt: cur.startedAt,
      endedAt: new Date(nowMs).toISOString(),
      closedBy,
      note: redactClean(note, 280),
      digest,
      lang
    });
    // Ensure epic/slice titles inside persisted record are redacted of any secrets/OS paths
    closedRaw.epics = (closedRaw.epics || []).map(ep => ({
      ...ep,
      epic: redactClean(ep.epic, 80),
      slices: (ep.slices || []).map(s => ({
        ...s,
        slice: redactClean(s.slice, 96),
        displayTitle: redactClean(s.displayTitle, 96)
      }))
    }));

    this.shifts.push(closedRaw);
    if (this.shifts.length > this.maxShifts) {
      this.shifts = this.shifts.slice(-this.maxShifts);
    }

    const nextStartIso = new Date(nowMs).toISOString();
    this.activeShift = {
      shiftId: makeShiftId(nowMs + 1),
      label: redactClean(nextLabel, 96) || formatDefaultShiftLabel(nowMs, lang),
      startedAt: nextStartIso,
      status: 'open'
    };

    await this._persistAtomic();
    return {
      ok: true,
      closedShift: closedRaw,
      activeShift: { ...this.activeShift }
    };
  }
}
