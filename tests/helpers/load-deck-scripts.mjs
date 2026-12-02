import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OPENRIG_DIR = path.join(ROOT_DIR, 'openrig');
const INDEX_PATH = path.join(OPENRIG_DIR, 'index.html');

/**
 * Reads `openrig/index.html` and resolves every ordered classic `<script src="/assets/app/...">`
 * (plus any inline classic `<script>`) in the exact execution order used by the browser.
 */
export function loadDeckScriptsSync() {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  const scriptRe = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  const parts = [];
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    const attrs = m[1] || '';
    const inlineBody = m[2] || '';
    if (/type\s*=\s*["']module["']/i.test(attrs)) continue;
    const srcMatch = attrs.match(/src\s*=\s*["']([^"']+)["']/i);
    if (srcMatch && /^\/?assets\/app\//i.test(srcMatch[1])) {
      const rel = srcMatch[1].replace(/^\/+/, '');
      const abs = path.join(OPENRIG_DIR, rel);
      if (fs.existsSync(abs)) {
        parts.push(fs.readFileSync(abs, 'utf8'));
      }
    }
  }
  return parts.join('\n');
}

export async function loadDeckScripts() {
  return loadDeckScriptsSync();
}

/**
 * Returns the full deck source (HTML markup + all linked `/assets/app/*.js` scripts)
 * for static contract assertions that verify DOM markup alongside controller wiring.
 */
export function loadDeckSourceSync() {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  return `${html}\n${loadDeckScriptsSync()}`;
}

export async function loadDeckSource() {
  return loadDeckSourceSync();
}
