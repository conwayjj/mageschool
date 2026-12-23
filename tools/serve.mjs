// A small local server. It re-reads the packs folder on every load, so a new
// file dropped into a pack shows up when you refresh the page.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexPack, packIds } from './build-index.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), port = Number(process.env.PORT) || 5173;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
http.createServer((q, r) => {
  const url = decodeURIComponent(q.url.split('?')[0]), send = (type, body) => { r.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); r.end(body); };
  const pack = url.match(/^\/packs\/([\w-]+)\/index\.json$/);
  if (url === '/packs/packs.json') return send(types['.json'], JSON.stringify(packIds()));
  if (pack && packIds().includes(pack[1])) return send(types['.json'], JSON.stringify(indexPack(path.join(root, 'packs', pack[1]))));
  const file = path.join(root, url === '/' ? 'index.html' : url);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { r.writeHead(404); return r.end('Not found'); }
  send(types[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`MageSchool is running at http://localhost:${port}`));
