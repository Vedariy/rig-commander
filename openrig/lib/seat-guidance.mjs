/**
 * Workspace AGENTS.md Guidance & Recent Decisions TSV Reader.
 * Zero external dependencies — Node.js built-ins only.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { boundedMapSet } from './usage-reader.mjs';

export const MAX_GUIDANCE_CACHE = 200;

export async function parseAgentsDoc(filePath) {
  try {
    const text = await fs.readFile(filePath, 'utf-8');
    const lines = text.split('\n');
    const sections = {};
    let curRole = null;
    let curType = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      const hMatch = line.match(/^##+\s+(.+)$/i);
      if (hMatch) {
        curRole = hMatch[1].toLowerCase();
        sections[curRole] = sections[curRole] || { duties: [], boundaries: [] };
        curType = 'duties';
        continue;
      }
      if (line.includes('Границы') || line.includes('Запрещено') || line.includes('Нельзя') || line.includes('boundaries')) {
        curType = 'boundaries';
      } else if (line.includes('Обязанности') || line.includes('duties')) {
        curType = 'duties';
      }
      if (line.startsWith('- ') || line.startsWith('* ')) {
        const item = line.replace(/^[-*]\s+/, '').trim();
        if (curRole && curType && item) {
          sections[curRole][curType].push(item);
        }
      }
    }
    return sections;
  } catch {
    return null;
  }
}

export function createSeatGuidanceReader({
  seatGuidanceCache = new Map(),
  defaultSeatGuidance = {},
  decisionsDir = '',
  maxGuidanceCache = MAX_GUIDANCE_CACHE
} = {}) {
  async function resolveSeatGuidance(seatId, liveNode) {
    if (defaultSeatGuidance[seatId]) {
      return defaultSeatGuidance[seatId];
    }
    if (seatGuidanceCache.has(seatId)) {
      return seatGuidanceCache.get(seatId);
    }

    const shortName = seatId.split('@')[0];
    const modelName = (liveNode && liveNode.modelObservation && liveNode.modelObservation.model) ||
                      (liveNode && liveNode.model) || 'unknown';
    const harnessName = (liveNode && liveNode.runtime) || 'terminal';

    let docDuties = [];
    let docBoundaries = [];
    if (liveNode && liveNode.cwd) {
      const candidates = [
        path.join(liveNode.cwd, 'AGENTS.md'),
        path.join(liveNode.cwd, 'CULTURE.md'),
        path.join(liveNode.cwd, 'docs', 'AGENTS.md')
      ];
      for (const cPath of candidates) {
        const parsed = await parseAgentsDoc(cPath);
        if (parsed) {
          for (const [key, sec] of Object.entries(parsed)) {
            if (key.includes(shortName.toLowerCase()) ||
                (shortName.includes('coder') && key.includes('кодер')) ||
                (shortName.includes('check') && key.includes('check')) ||
                (shortName.includes('owner') && (key.includes('owner') || key.includes('архитектор')))) {
              docDuties = sec.duties;
              docBoundaries = sec.boundaries;
              break;
            }
          }
          if (docDuties.length || docBoundaries.length) break;
        }
      }
    }

    let roleName = shortName;
    const duties = docDuties.length ? [...docDuties] : [];
    const boundaries = docBoundaries.length ? [...docBoundaries] : [];

    if (shortName.includes('owner') || shortName.includes('architect')) {
      roleName = 'Архитектор и Оркестратор';
      if (!duties.length) duties.push('Оркестрация и ведение задач через очередь rig queue', 'Приёмка готовых кандидатов', 'Контроль архитектурной целостности');
      if (!boundaries.length) boundaries.push('Запрещён push без зелёных тестов и проверки', 'Действует в рамках согласованных постановок');
    } else if (shortName.includes('check') || shortName.includes('qa')) {
      roleName = 'Доказательный QA • Проверяющий';
      if (!duties.length) duties.push('Доказательная независимая проверка гипотез', 'Негативный контроль и проверка граничных условий', 'Воспроизведение находок падающими тестами');
      if (!boundaries.length) boundaries.push('Не правит код слайса сам — только findings', 'Одиночные команды без неконтролируемых конвейеров');
    } else if (shortName.includes('coder')) {
      roleName = `Кодер (${shortName})`;
      if (!duties.length) duties.push('Реализация задач строго по постановке', 'Локальные точечные тесты перед сдачей', 'Handoff на проверяющего');
      if (!boundaries.length) boundaries.push('Не коммитит напрямую в прод-ветку', 'Не трогает секреты и файлы вне рабочей директории');
    } else if (shortName.includes('operator')) {
      roleName = 'Оператор рига';
      if (!duties.length) duties.push('Мониторинг очереди и здоровья агентов', 'Контроль context usage и триаж ситуаций', 'Сверка зависших обязательств (parked seats)');
      if (!boundaries.length) boundaries.push('Только чтение и координация: не пишет продуктовый код');
    } else {
      if (!duties.length) duties.push('Штатные обязанности агента OpenRig');
      if (!boundaries.length) boundaries.push('Действует в рамках прав своего воркспейса');
    }

    const result = {
      roleName,
      specRef: `rig/${shortName}`,
      duties,
      boundaries,
      harness: `${harnessName} (${modelName})`,
      profile: 'active-session',
      fallbackRoute: 'OpenRig daemon auto-rotation'
    };

    boundedMapSet(seatGuidanceCache, seatId, result, maxGuidanceCache);
    return result;
  }

  async function readRecentDecisions(limit = 12, nodes = []) {
    try {
      const candidateDirs = [];
      const seenDirs = new Set();
      const pushCandidate = (dir, rigId = '') => {
        if (!dir || seenDirs.has(dir)) return;
        seenDirs.add(dir);
        candidateDirs.push({ dir, rigId });
      };

      if (process.env.OPENRIG_DECISIONS_DIR) {
        pushCandidate(process.env.OPENRIG_DECISIONS_DIR, '');
      } else {
        const labRoot = process.env.HOME ? path.join(process.env.HOME, 'openrig-lab') : '';
        for (const n of nodes) {
          if (!n) continue;
          const inferredRig = String(n.canonicalSessionName || '').includes('@')
            ? String(n.canonicalSessionName).split('@')[1]
            : (n.rigId || '');
          const probeDirs = [];
          if (n.cwd) {
            probeDirs.push(path.join(n.cwd, 'decisions'));
            const parent1 = path.dirname(n.cwd);
            if (parent1 && parent1 !== n.cwd) {
              probeDirs.push(path.join(parent1, 'decisions'));
              const parent2 = path.dirname(parent1);
              if (parent2 && parent2 !== parent1) {
                probeDirs.push(path.join(parent2, 'decisions'));
              }
            }
          }
          if (labRoot && inferredRig && /^[a-zA-Z0-9._-]+$/.test(inferredRig)) {
            probeDirs.push(path.join(labRoot, inferredRig, 'decisions'));
          }
          for (const candidate of probeDirs) {
            if (seenDirs.has(candidate)) continue;
            try {
              const st = await fs.stat(candidate);
              if (st.isDirectory()) {
                pushCandidate(candidate, inferredRig);
              }
            } catch {
              // ignore non-existent candidate dir
            }
          }
        }
        if (candidateDirs.length === 0 && decisionsDir) {
          pushCandidate(decisionsDir, '');
        }
      }

      const rows = [];
      for (const { dir: decDir, rigId } of candidateDirs) {
        let files = [];
        try {
          files = (await fs.readdir(decDir))
            .filter(f => f.endsWith('.tsv'))
            .sort()
            .reverse();
        } catch {
          continue;
        }
        for (const file of files.slice(0, 2)) {
          const content = await fs.readFile(path.join(decDir, file), 'utf-8');
          const lines = content.trim().split('\n').reverse();
          for (const line of lines) {
            if (!line.trim() || line.startsWith('время\t')) continue;
            const cols = line.split('\t');
            if (cols.length >= 4) {
              rows.push({
                rigId,
                dateFile: file.replace('.tsv', ''),
                time: cols[0] || '',
                slice: cols[1] || '',
                decision: cols[2] || '',
                reason: cols[3] || '',
                evidence: cols[4] || '',
                outcome: cols[5] || ''
              });
              if (rows.length >= limit) return rows;
            }
          }
        }
      }
      return rows;
    } catch {
      return [];
    }
  }

  return { resolveSeatGuidance, readRecentDecisions };
}
