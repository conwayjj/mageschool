// Lists every file in every pack, and checks the content for mistakes.
//   node tools/build-index.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS, loadContent } from '../engine/registry.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export function indexPack(dir) {
  const list = (d, ext) => fs.existsSync(path.join(dir, d)) ? fs.readdirSync(path.join(dir, d)).filter(f => f.endsWith(ext)).sort() : [];
  const index = {};
  for (const k of KINDS) { const l = list(k, '.json'); if (l.length) index[k] = l; }
  const s = list('sprites', '.png'); if (s.length) index.sprites = s;
  return index;
}
export const packIds = () => fs.readdirSync(path.join(root, 'packs'), { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(root, 'packs', d.name, 'pack.json'))).map(d => d.name)
  .sort((a, b) => a === 'core' ? -1 : b === 'core' ? 1 : a.localeCompare(b));
export function buildIndexes() {
  for (const id of packIds()) fs.writeFileSync(path.join(root, 'packs', id, 'index.json'), JSON.stringify(indexPack(path.join(root, 'packs', id)), null, 1) + '\n');
  fs.writeFileSync(path.join(root, 'packs', 'packs.json'), JSON.stringify(packIds(), null, 1) + '\n');
}
export const readFile = async p => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildIndexes();
  let bad = 0;
  for (const set of [['core'], ...packIds().filter(p => p !== 'core').map(p => ['core', p])]) {
    const c = await loadContent(readFile, set);
    for (const p of c.problems) { console.error('  ' + p); bad++; }
    console.log(`${set.join(' + ')}: ${KINDS.reduce((n, k) => n + Object.keys(c[k]).length, 0)} content files, ${c.problems.length} problems`);
  }
  process.exitCode = bad ? 1 : 0;
}
