// Makes dist/: the same game with every pack packed into one file, for web hosting.
//   node tools/bundle.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndexes } from './build-index.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), dist = path.join(root, 'dist');
buildIndexes();
const files = {}, images = {};
(function walk(d) {
  for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
    const p = `${d}/${e.name}`;
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.json')) files[p] = JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
    else if (p.endsWith('.png')) images[p] = fs.readFileSync(path.join(root, p)).toString('base64');
  }
})('packs');
for (const d of ['engine', 'ui']) fs.cpSync(path.join(root, d), path.join(dist, d), { recursive: true });
fs.writeFileSync(path.join(dist, 'bundle.json'), JSON.stringify({ files, images }));
fs.writeFileSync(path.join(dist, 'index.html'), fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace('<link rel="stylesheet" href="ui/style.css">', '<meta name="bundle" content="bundle.json">\n<link rel="stylesheet" href="ui/style.css">'));
console.log(`dist/ is ready: ${Object.keys(files).length} data files and ${Object.keys(images).length} sprites`);
