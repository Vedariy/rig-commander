import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ShiftLedgerStore } from '../openrig/lib/shift-ledger.mjs';
import {
  formatDefaultShiftLabel,
  buildShiftRecord,
  computeEpicShiftHistory,
  compareShiftRecords
} from '../openrig/assets/domain/shift-digest.js';
import { groupGanttLanesByEpic, GANTT_GROUP_MODES } from '../openrig/assets/domain/gantt-model.js';
import { sanitizeDeckPrefs } from '../openrig/assets/domain/preferences.js';
import { renderSwimlanes } from '../openrig/assets/ui/topology-view.js';
import { renderShiftDigestModalHtml } from '../openrig/assets/ui/shift-digest-view.js';
import { buildDemoClosedShifts } from '../openrig/assets/demo/demo-fixtures.js';
import { escapeHtml } from '../openrig/assets/domain/format.js';

function makeTempLedgerPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-shift-ledger-'));
  return { dir, filePath: path.join(dir, 'shifts.jsonl') };
}

function sampleDigest({ completed = 1, active = 2, blocked = 1, elbPct = 50, corePct = 0 } = {}) {
  return {
    version: 2,
    nowIso: '2026-12-02T18:00:00.000Z',
    cutoffIso: '2026-12-02T10:00:00.000Z',
    rigFilter: 'all',
    kpis: {
      completedSlicesCount: completed,
      activeSlicesCount: active,
      blockedSlicesCount: blocked,
      epicsCount: 2,
      incidentsCount: 1,
      actionsCount: 2,
      verifiedActionsCount: 2,
      compactionsCount: 1,
      spendUsd: 5.25,
      totalTokens: 710000,
      spendSource: 'checkpoints'
    },
    epicRollups: [
      {
        epic: 'elb',
        rigIds: ['core-platform'],
        status: elbPct >= 100 ? 'done' : 'active',
        completedCount: elbPct >= 50 ? 1 : 0,
        activeCount: elbPct >= 100 ? 0 : 1,
        blockedCount: 0,
        totalSlices: 2,
        progressPct: elbPct,
        shiftEventsCount: 2,
        slices: [
          { slice: 'elb-003', displayTitle: 'ELB-003', status: elbPct >= 50 ? 'completed' : 'active', inShiftDelta: 'closed_in_shift', qaRounds: 1 },
          { slice: 'elb-004', displayTitle: 'ELB-004', status: 'active', inShiftDelta: 'continued_in_shift', qaRounds: 0 }
        ]
      },
      {
        epic: 'core-platform',
        rigIds: ['core-platform'],
        status: 'blocked',
        completedCount: corePct >= 50 ? 1 : 0,
        activeCount: 2,
        blockedCount: 1,
        totalSlices: 2,
        progressPct: corePct,
        shiftEventsCount: 1,
        slices: [
          { slice: 'pi-worker', displayTitle: 'pi-worker', status: 'blocked', inShiftDelta: 'continued_in_shift', qaRounds: 0 }
        ]
      }
    ],
    openAttentionNow: [],
    completedSlices: [],
    activeSlices: [],
    recentDecisions: [],
    timeline: []
  };
}

test('ShiftLedgerStore: readOnly mode performs zero disk writes and blocks rotation', async () => {
  const { dir, filePath } = makeTempLedgerPath();
  try {
    const store = new ShiftLedgerStore({ filePath, readOnly: true });
    assert.equal(store.loadSync(), 0);
    assert.equal(fs.existsSync(filePath), false);

    const res = await store.rotateShift({ nextLabel: 'Evening', digest: sampleDigest() });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'READ_ONLY_MODE');
    assert.equal(fs.existsSync(filePath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ShiftLedgerStore: persists 0600 JSONL, redacts secrets/paths, survives reload & corrupt lines', async () => {
  const { dir, filePath } = makeTempLedgerPath();
  try {
    const store = new ShiftLedgerStore({ filePath });
    store.loadSync();
    const res = await store.rotateShift({
      label: 'Morning /Users/alice/secret',
      nextLabel: 'Day Shift',
      note: 'Rotated with key sk-ant-api03-ABCDEF1234567890ABCDEF1234567890 and Bearer tok_1234567890abcdef',
      digest: sampleDigest(),
      nowMs: Date.parse('2026-12-02T18:00:00.000Z')
    });
    assert.equal(res.ok, true);
    assert.equal(fs.existsSync(filePath), true);

    const stat = fs.statSync(filePath);
    assert.equal(stat.mode & 0o777, 0o600);

    const raw = fs.readFileSync(filePath, 'utf8');
    assert.equal(raw.includes('sk-ant-api03-'), false, 'Anthropic key must be redacted');
    assert.equal(raw.includes('/Users/alice'), false, 'OS home path must be redacted');
    assert.equal(res.activeShift.label, 'Day Shift');

    // Append a corrupted trailing line and verify graceful reload
    fs.appendFileSync(filePath, '{corrupt json line\n', 'utf8');
    const reloaded = new ShiftLedgerStore({ filePath });
    assert.equal(reloaded.loadSync(), 1);
    assert.equal(reloaded.getActiveShift().label, 'Day Shift');
    assert.equal(reloaded.listShifts().length, 1);
    assert.ok(reloaded.getShiftById(res.closedShift.shiftId));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Domain shift ledger helpers: label, epic history (span + stalled), and shift comparison', () => {
  const lblRu = formatDefaultShiftLabel(new Date(2026, 11, 2, 14, 0, 0).getTime(), 'ru');
  const lblEn = formatDefaultShiftLabel(new Date(2026, 11, 2, 9, 0, 0).getTime(), 'en');
  assert.match(lblRu, /Дневная смена 02\.12/);
  assert.match(lblEn, /Morning Shift 02\.12/);

  const prevDigest = sampleDigest({ completed: 0, blocked: 2, elbPct: 0, corePct: 0 });
  const prevShift = buildShiftRecord({
    shiftId: 'shift-1',
    label: 'Утренняя смена',
    startedAt: '2026-12-02T02:00:00.000Z',
    endedAt: '2026-12-02T10:00:00.000Z',
    digest: prevDigest
  });
  const curDigest = sampleDigest({ completed: 1, blocked: 1, elbPct: 50, corePct: 0 });

  const hist = computeEpicShiftHistory([prevShift], curDigest);
  assert.equal(hist.elb.shiftsSpan, 2);
  assert.equal(hist.elb.progressDeltaPct, 50);
  assert.equal(hist.elb.stalled, false);
  assert.equal(hist['core-platform'].shiftsSpan, 2);
  assert.equal(hist['core-platform'].progressDeltaPct, 0);
  assert.equal(hist['core-platform'].stalled, true);

  const cmp = compareShiftRecords(curDigest, prevShift);
  assert.equal(cmp.completedDelta, 1);
  assert.equal(cmp.blockedDelta, -1);
  assert.equal(cmp.epicsAdvanced.length, 1);
  assert.equal(cmp.epicsAdvanced[0].epic, 'elb');
  assert.equal(cmp.epicsStalled.length, 1);
  assert.equal(cmp.epicsStalled[0].epic, 'core-platform');
});

test('Epic grouping in Gantt, Swimlanes, and Preferences', () => {
  assert.ok(GANTT_GROUP_MODES.includes('epic'));
  const prefs = sanitizeDeckPrefs({ ganttGroupBy: 'epic', swimlanesGroupByEpic: true });
  assert.equal(prefs.ganttGroupBy, 'epic');
  assert.equal(prefs.swimlanesGroupByEpic, true);

  const ganttGrouped = groupGanttLanesByEpic([
    { key: 'elb-001', label: 'elb-001', rigId: 'core-platform', spans: [{ slice: 'elb-001' }] },
    { key: 'elb-002', label: 'elb-002', rigId: 'core-platform', spans: [{ slice: 'elb-002' }] },
    { key: 'pi-worker', label: 'pi-worker', rigId: 'core-platform', spans: [{ slice: 'pi-worker' }] }
  ]);
  assert.equal(ganttGrouped.isEpicGrouping, true);
  assert.equal(ganttGrouped.multiRig, true);
  const epicKeys = ganttGrouped.groups.map(g => g.epic);
  assert.ok(epicKeys.includes('elb'), 'Shared prefix elb-* groups into elb epic');
  assert.ok(epicKeys.includes('core-platform'), 'Singleton falls back to rigId epic');

  const swimHtml = renderSwimlanes({
    visibleLanes: [
      { id: 'elb-001', name: 'elb-001', coder: 'dev-coder', turns: 4, qaRounds: 1, currentStage: 5, padPx: '0px', barPx: '100px', color: '#00ff9d', rigs: ['core-platform'] },
      { id: 'elb-002', name: 'elb-002', coder: 'dev-coder3', turns: 2, qaRounds: 0, currentStage: 2, padPx: '0px', barPx: '50px', color: '#38bdf8', rigs: ['core-platform'] }
    ],
    stageNames: ['Plan', 'Spec', 'Code', 'QA', 'Review', 'Done'],
    currentSliceFilter: 'all',
    escapeHtml,
    deckLang: 'ru',
    groupByEpic: true,
    epicHistory: { elb: { shiftsSpan: 3 } }
  });
  assert.ok(swimHtml.includes('swim-epic-group'));
  assert.ok(swimHtml.includes('📦 elb'));
  assert.ok(swimHtml.includes('1/2 · 50%'));
  assert.ok(swimHtml.includes('🕒 3 см.'));
});

test('ShiftDigestView renders ledger bar, rotate form, archived banner, comparison & epic trail', () => {
  const closed = buildDemoClosedShifts(Date.now(), 'ru');
  const curDigest = sampleDigest({ completed: 1, blocked: 1, elbPct: 50, corePct: 0 });
  curDigest.activeShift = { shiftId: 'shift-cur', label: 'Дневная смена 02.12', startedAt: curDigest.cutoffIso, status: 'open' };
  curDigest.recentShifts = closed;
  curDigest.epicHistory = computeEpicShiftHistory(closed, curDigest);
  curDigest.shiftComparison = compareShiftRecords(curDigest, closed[closed.length - 1]);

  const html = renderShiftDigestModalHtml(curDigest, {
    lang: 'ru',
    activeDigestWindow: 'shift',
    rotateFormOpen: true,
    readOnlyMode: false
  });
  assert.ok(html.includes('digest-shift-ledger-bar'));
  assert.ok(html.includes('digest-rotate-form'));
  assert.ok(html.includes('digest-compare-bar'));
  assert.ok(html.includes('digest-epic-shift-trail'));
  assert.ok(html.includes('digest-epic-stalled-pill'));

  const readOnlyHtml = renderShiftDigestModalHtml(curDigest, {
    lang: 'ru',
    rotateFormOpen: true,
    readOnlyMode: true
  });
  assert.equal(readOnlyHtml.includes('digest-rotate-btn'), false, 'Read-only mode hides rotate button');
  assert.equal(readOnlyHtml.includes('digest-rotate-form'), false, 'Read-only mode hides rotate form');

  const archivedDigest = {
    ...curDigest,
    viewingShift: { shiftId: closed[0].shiftId, label: closed[0].label, note: closed[0].note }
  };
  const archivedHtml = renderShiftDigestModalHtml(archivedDigest, {
    lang: 'ru',
    selectedShiftId: closed[0].shiftId
  });
  assert.ok(archivedHtml.includes('digest-archived-banner'));
  assert.ok(archivedHtml.includes('Ночная смена'));
});
