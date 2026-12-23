// Draws the grounds. Sprites come from the content packs, one PNG each.
import { curve } from '../engine/util.js';
const T = 16;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export async function loadSprites(content) {
  const out = {};
  await Promise.all(Object.entries(content.sprites).map(([name, url]) => new Promise(done => {
    const i = new Image(); i.onload = () => { out[name] = i; done(); }; i.onerror = () => { content.problems.push(`${url} could not be loaded`); done(); }; i.src = url;
  })));
  return out;
}
/** A repeatable random number for each tile. */
const scatter = (x, y) => { let n = Math.imul(x + 11, 374761393) + Math.imul(y + 7, 668265263); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export class View {
  constructor(canvas, sprites) {
    this.canvas = canvas; this.g = canvas.getContext('2d'); this.sprites = sprites; this.people = new Map(); this.tints = new Map();
    this.zoom = 3; this.cx = 23.5 * T; this.cy = 18 * T; this.ghost = null; this.selected = null; this.sparks = [];
    this.dark = sheet(1, 1); new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
  }
  resize() {
    const r = this.canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.max(1, r.width * d); this.canvas.height = Math.max(1, r.height * d); this.dpr = d;
    if (!this.sized && r.width) { this.sized = true; this.zoom = r.width < 700 ? 2 : 3; }
  }
  setWorld(w) { this.w = w; this.key = ''; this.scenery = null; }
  scale() { return this.zoom * this.dpr; }
  origin() {
    const z = this.scale(), W = this.w.ground.w * T, H = this.w.ground.h * T, vw = this.canvas.width / z, vh = this.canvas.height / z;
    // Keep the grounds on screen, or centred when the window is larger than they are.
    this.cx = vw >= W ? W / 2 : Math.max(vw / 2, Math.min(W - vw / 2, this.cx));
    this.cy = vh >= H ? H / 2 : Math.max(vh / 2, Math.min(H - vh / 2, this.cy));
    return [Math.round((vw / 2 - this.cx) * z), Math.round((vh / 2 - this.cy) * z)];
  }
  toTile(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect(), [ox, oy] = this.origin(), z = this.scale();
    return [((clientX - r.left) * this.dpr - ox) / z / T, ((clientY - r.top) * this.dpr - oy) / z / T];
  }
  pan(dx, dy) { this.cx -= dx / this.zoom; this.cy -= dy / this.zoom; }
  zoomBy(n) { this.zoom = Math.max(1, Math.min(6, this.zoom + n)); }

  // Trees and rocks: the same every time for the same school.
  makeScenery() {
    const { w, h } = this.w.ground, out = [], gate = this.w.c.rule.map.gate, yard = this.w.c.rule.map.graveyard;
    for (let y = 0; y <= h; y++) for (let x = 0; x < w; x++) {
      const edge = Math.min(x, w - 1 - x, y, h - y), r = scatter(y + 77, x);
      if (Math.abs(x - gate[0]) < 3 && y > h - 5) continue;
      if (x > yard.x - 2 && y > yard.y - 2 && x < w - 2) continue;
      if ((x + y) % 2 === 0 && r < (edge < 1 ? .95 : edge < 2 ? .6 : edge < 4 ? .16 : .012)) out.push({ s: 'tree', x, y });
      else if (r > .994) out.push({ s: 'rock', x, y });
    }
    return out;
  }
  blocked(x, y) { const g = this.w.ground; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (g.roomAt(x + i, y + j) >= 0 || g.objectAt(x + i, y + j) >= 0) return true; return false; }

  // Everything that only changes when something is built, or with the season.
  bake() {
    const w = this.w, { s, c } = w, season = w.season.id, key = season + JSON.stringify([s.rooms, s.objects.filter(o => c.objects[o.type].flat)]);
    if (key === this.key) return; this.key = key;
    const W = w.ground.w, H = w.ground.h, base = this.base = sheet(W * T, H * T), g = base.getContext('2d'), sp = this.sprites;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const n = scatter(x, y), v = n < .62 ? 0 : n < .95 ? 1 : 2;
      g.drawImage(sp[`grass-${season}-${v}`] || sp['grass-summer-0'], x * T, y * T);
    }
    const dirt = (x, y) => { if (w.ground.roomAt(x, y) < 0) g.drawImage(sp.dirt, x * T, y * T); };
    const [gx, gy] = c.rule.map.gate; // a trodden path from the gate to each door
    for (const r of s.rooms) { const [dx, dy] = w.ground.doorOf(r); for (const [x, y] of w.ground.path(gx, gy, dx, dy) || []) dirt(x, y); dirt(dx, dy + 1); }
    for (let y = gy; y < H; y++) dirt(gx, y);
    for (const o of s.objects) { const d = c.objects[o.type]; if (d.flat && d.where !== 'inside') this.stamp(g, d, o); }
    for (const r of s.rooms) this.room(g, r);
    for (const o of s.objects) { const d = c.objects[o.type]; if (d.flat && d.where === 'inside') this.stamp(g, d, o); }
    this.scenery ||= this.makeScenery();
    this.trees = this.scenery.filter(t => !this.blocked(t.x, t.y));
  }
  room(g, r, type = r.type) {
    const d = this.w.c.rooms[type], [rw, rh] = d.size, sp = this.sprites, X = r.x * T, Y = r.y * T, cap = sp[d.wall + '-cap'], door = r.x + (rw >> 1);
    const R = X + rw * T, B = Y + rh * T, L = 7; // walls fill a whole tile but are drawn thinner than that
    g.fillStyle = 'rgba(30,16,50,.25)'; g.fillRect(X + 3, B, rw * T, 4);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) g.drawImage(sp[y ? d.floor : d.wall], X + x * T, Y + y * T);
    g.fillStyle = 'rgba(40,20,60,.22)'; g.fillRect(X, Y + T, rw * T, 4); g.fillStyle = 'rgba(40,20,60,.16)'; g.fillRect(X + L, Y + T, 3, (rh - 1) * T);
    for (let y = 0; y < rh; y++) { g.drawImage(cap, 0, 2, L, 14, X, Y + y * T, L, T); g.drawImage(cap, 0, 2, L, 14, R - L, Y + y * T, L, T); }
    for (let x = 0; x < rw; x++) { g.drawImage(cap, 0, 0, T, 8, X + x * T, Y - 8, T, 8); if (r.x + x !== door) g.drawImage(cap, 0, 0, T, L, X + x * T, B - L, T, L); }
    g.drawImage(sp.doormat, door * T, B - T); g.fillStyle = '#2e2033'; g.fillRect(door * T - 1, B - L, 1, L); g.fillRect((door + 1) * T, B - L, 1, L);
    g.strokeStyle = '#2e2033'; g.lineWidth = 1; g.strokeRect(X + .5, Y - 7.5, rw * T - 1, rh * T + 7);
  }
  stamp(g, d, o) { const i = this.sprites[d.sprite]; if (i) g.drawImage(i, o.x * T + (d.size[0] * T - i.width >> 1), (o.y + d.size[1]) * T - i.height); }

  /** Colours a sprite: grey pixels take the colour, and anything already coloured stays as it was drawn. */
  tinted(name, tint) {
    const img = this.sprites[name]; if (!img || !tint) return img;
    const key = name + tint, hit = this.tints.get(key); if (hit) return hit;
    const l = sheet(img.width, img.height), q = l.getContext('2d'); q.drawImage(img, 0, 0);
    const d = q.getImageData(0, 0, l.width, l.height), n = parseInt(tint.slice(1), 16), rgb = [n >> 16, n >> 8 & 255, n & 255];
    for (let i = 0; i < d.data.length; i += 4) if (d.data[i] === d.data[i + 1] && d.data[i] === d.data[i + 2]) for (let k = 0; k < 3; k++) d.data[i + k] = d.data[i + k] * rgb[k] / 255;
    q.putImageData(d, 0, 0); if (this.tints.size > 400) this.tints.clear(); this.tints.set(key, l); return l;
  }
  /** Everything that decides how somebody is drawn. */
  dress(p) {
    const age = this.w.age(p), look = this.w.lookOf(p);
    if (!look.dyed) look.hair = age > 66 ? '#f2f0f6' : age > 58 ? '#b9b4c4' : look.hair;
    if (!look.wear.beard && age > 66 && p.id % 2 && this.w.c.wear.beard) look.wear.beard = { id: 'beard' };
    return look;
  }
  /** Changes whenever a portrait would look different. */
  lookKey(p) { return JSON.stringify(this.dress(p)); }
  /** A person's sprite sheet: layers, tinted by their colours, with what they wear on top. */
  body(p) {
    const look = this.dress(p), key = JSON.stringify(look);
    let c = this.people.get(key); if (c) return c;
    c = sheet(48, 96); const g = c.getContext('2d'); // 8 empty rows above each pose leave room for a hat
    const layer = (n, tint) => { const l = this.tinted(n, tint); if (l) for (let r = 0; r < 3; r++) g.drawImage(l, 0, r * 24, 48, 24, 0, r * 32 + 8, 48, 24); };
    layer('person-robe', look.robe); layer('person-skin', look.skin); layer('person-hair', look.hair); layer('person-line');
    for (const slot of this.w.c.rule.looks.slots) {
      const x = look.wear[slot.id], d = x && this.w.c.wear[x.id]; if (!d) continue;
      const pick = x.color || d.color, tint = pick === 'robe' || pick === 'hair' ? look[pick] : pick, img = this.sprites[d.sprite]; if (!img) continue;
      if (img.width >= 48) layer(d.sprite, tint); // drawn for every direction and step
      else for (let r = 0; r < 3; r++) for (let f = 0; f < 3; f++) g.drawImage(this.tinted(d.sprite, tint), f * 16, r * 32 + (f === 1 ? 0 : 1) + (d.y || 0)); // one picture, sitting on the head
    }
    if (this.people.size > 200) this.people.clear();
    this.people.set(key, c); return c;
  }

  /** Where someone is right now, between tiles, and which way they face. */
  pose(p) {
    let x = p.x, y = p.y, row = 0, flip = false, walk = false;
    if (p.path.length) {
      const [nx, ny] = p.path[0], f = Math.min(1, p.move); walk = true;
      row = ny < y ? 1 : ny > y ? 0 : 2; flip = nx < x; x += (nx - x) * f; y += (ny - y) * f;
    } else if (p.act?.obj) { const o = this.w.object(p.act.obj); if (o && this.w.c.objects[o.type].use) row = 1; }
    else if (p.act && this.w.c.tasks[p.act.task].wander) flip = p.id % 2 === 1, row = p.id % 3 ? 0 : 2;
    return { x, y, row, flip, walk };
  }
  hatted(p) { const h = this.w.lookOf(p).wear.hat; return h && h.id !== 'none'; }
  drawPerson(g, p, time) {
    const w = this.w, q = this.pose(p), sheet_ = this.body(p), task = p.act && w.c.tasks[p.act.task], asleep = p.act?.at && task.asleep;
    const small = w.age(p) < 14 ? 3 : 0, X = Math.round(q.x * T), Y = Math.round(q.y * T) + 15 - 24;
    if (asleep) {
      const o = w.object(p.act.obj), d = o && w.c.objects[o.type];
      const bx = o ? o.x * T + (d.size[0] * T - 16) / 2 : X, by = o ? (o.y + d.size[1]) * T - 34 + 3 : Y + 8;
      g.drawImage(sheet_, 16, 9, 16, 11, bx, by, 16, 11);
      if (!o) { g.fillStyle = '#7a6a8c'; g.fillRect(X + 2, Y + 18, 12, 9); g.fillStyle = '#94849f'; g.fillRect(X + 2, Y + 18, 12, 2); }
      return { x: bx + 8, y: by - 2 };
    }
    const f = q.walk && !still ? [0, 1, 2, 1][Math.floor(time / 120 + p.id) % 4] : 1;
    g.fillStyle = 'rgba(30,16,50,.28)'; g.fillRect(X + 3, Y + 21, 10, 2);
    g.save(); g.translate(X + (q.flip ? 16 : 0), 0); if (q.flip) g.scale(-1, 1);
    if (small) { g.drawImage(sheet_, f * 16, q.row * 32, 16, 22, 0, Y - 8 + small, 16, 22); g.drawImage(sheet_, f * 16, q.row * 32 + 22 + small, 16, 10 - small, 0, Y + 14 + small, 16, 10 - small); }
    else g.drawImage(sheet_, f * 16, q.row * 32, 16, 32, 0, Y - 8, 16, 32);
    g.restore();
    return { x: X + 8, y: Y + small - (this.hatted(p) ? 8 : 1) };
  }

  /** `speed` is how many hours of the school's day pass each second. */
  draw(time, speed) {
    const w = this.w; if (!w) return; this.bake();
    const g = this.g, z = this.scale(), [ox, oy] = this.origin(), sp = this.sprites, c = w.c;
    g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = false; g.fillStyle = '#35523a'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(z, 0, 0, z, ox, oy); g.drawImage(this.base, 0, 0);
    const list = [];
    for (const o of w.s.objects) { const d = c.objects[o.type]; if (!d.flat) list.push([(o.y + d.size[1]) * T - 3, () => this.stamp(g, d, o)]); }
    const tree = sp['tree-' + w.season.id] || sp['tree-summer'];
    for (const t of this.trees) list.push([t.y * T + 12, () => t.s === 'tree' ? g.drawImage(tree, t.x * T - 8, t.y * T + 14 - tree.height) : g.drawImage(sp.rock, t.x * T, t.y * T)]);
    for (const v of w.s.graves) list.push([v.y * T + 14, () => g.drawImage(sp.grave, v.x * T, v.y * T - 5)]);
    const gate = c.rule.map.gate; list.push([gate[1] * T + 14, () => g.drawImage(sp.sign, (gate[0] + 1) * T + 2, gate[1] * T - 6)]);
    const heads = [];
    for (const p of w.s.people) { const asleep = p.act?.at && c.tasks[p.act.task].asleep, q = this.pose(p), o = asleep && w.object(p.act.obj); list.push([(o ? o.y + 2 : q.y + 1) * T + (o ? 1 : 0), () => heads.push([p, this.drawPerson(g, p, time)])]); }
    list.sort((a, b) => a[0] - b[0]); for (const [, f] of list) f();

    this.night(speed);
    g.setTransform(z, 0, 0, z, ox, oy);
    for (const [p, at] of heads) this.bubble(p, at, time, speed);
    if (this.selected) this.outlineSelected(heads);
    if (this.ghost) this.drawGhost();
    this.drawSparks(time);
  }
  outlineSelected(heads) {
    const g = this.g, s = this.selected; g.strokeStyle = '#fff'; g.lineWidth = 1;
    if (s.kind === 'object') { const o = this.w.object(s.id); if (!o) return; const [a, b] = this.w.c.objects[o.type].size; g.strokeRect(o.x * T - .5, o.y * T - .5, a * T + 1, b * T + 1); }
    if (s.kind === 'room') { const r = this.w.s.rooms.find(r => r.id === s.id); if (!r) return; const [a, b] = this.w.c.rooms[r.type].size; g.strokeRect(r.x * T - .5, r.y * T - 8.5, a * T + 1, b * T + 9); }
    if (s.kind === 'person') { const h = heads.find(h => h[0].id === s.id); if (!h) return;
      g.strokeStyle = '#ffd34a'; for (const pl of Object.values(h[0].places)) { const o = this.w.object(pl.id); if (o) { const [a, b] = this.w.c.objects[o.type].size; g.strokeRect(o.x * T - .5, o.y * T - .5, a * T + 1, b * T + 1); } } const { x, y } = h[1]; g.fillStyle = '#ffd34a'; const b = y - 17; g.fillRect(x - 3, b, 6, 1); g.fillRect(x - 2, b + 1, 4, 1); g.fillRect(x - 1, b + 2, 2, 1); }
  }
  bubble(p, at, time, speed) {
    const g = this.g, t = p.act && this.w.c.tasks[p.act.task]; if (!t || !p.act.at || (p.path.length && !t.wander) || t.id === this.w.c.rule.life.idle) return;
    const i = this.sprites[t.icon]; if (!i) return;
    const y = Math.round(at.y - 13 + (still || speed > 3 ? 0 : Math.sin(time / 500 + p.id) * .8));
    g.fillStyle = '#fffaf0'; g.fillRect(at.x - 6, y, 12, 11); g.fillRect(at.x - 7, y + 1, 14, 9); g.fillRect(at.x - 1, y + 11, 2, 2);
    g.imageSmoothingEnabled = true; g.drawImage(i, at.x - 5, y + .5, 10, 10); g.imageSmoothingEnabled = false;
  }
  night(speed) {
    const h = this.w.hour, a = speed > 3 ? .12 : curve([[0, .52], [5, .5], [7, 0], [17.5, 0], [21, .45], [24, .52]], h); if (a < .02) return;
    const z = this.scale(), [ox, oy] = this.origin(), W = Math.ceil(this.canvas.width / z) + 2, H = Math.ceil(this.canvas.height / z) + 2, d = this.dark;
    if (d.width !== W || d.height !== H) { d.width = W; d.height = H; }
    const g = d.getContext('2d'), sx = Math.floor(-ox / z), sy = Math.floor(-oy / z);
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H); g.fillStyle = `rgba(34,22,84,${a})`; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'destination-out';
    const glow = (x, y, r, k) => { const q = g.createRadialGradient(x - sx, y - sy, 2, x - sx, y - sy, r); q.addColorStop(0, `rgba(0,0,0,${k})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - sx - r, y - sy - r, r * 2, r * 2); };
    for (const o of this.w.s.objects) { const t = this.w.c.objects[o.type], r = t.glow; if (r) glow((o.x + t.size[0] / 2) * T, (o.y + .3) * T, r, .95); }
    for (const p of this.w.s.people) if (p.act?.at && ['study', 'write', 'research'].includes(this.w.c.tasks[p.act.task].kind)) glow(p.x * T + 8, p.y * T, 30, .7);
    this.g.setTransform(z, 0, 0, z, ox, oy); this.g.drawImage(d, sx, sy);
  }
  drawGhost() {
    const { kind, type, x, y, why } = this.ghost, g = this.g, d = this.w.c[kind][type], [a, b] = d.size;
    g.globalAlpha = .72; if (kind === 'rooms') this.room(g, { x, y, type }); else this.stamp(g, d, { x, y }); g.globalAlpha = 1;
    g.fillStyle = why ? 'rgba(232,80,90,.38)' : 'rgba(120,230,150,.28)'; g.fillRect(x * T, y * T, a * T, b * T);
    g.strokeStyle = why ? '#ff8a94' : '#c8ffd6'; g.lineWidth = 1; g.strokeRect(x * T + .5, y * T + .5, a * T - 1, b * T - 1);
    if (kind === 'objects' && d.use && !d.flat) { g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect((x + d.use[0]) * T + 4, (y + d.use[1]) * T + 4, 8, 8); }
  }
  burst(x, y) { if (still) return; const t = performance.now(); for (let i = 0; i < 46; i++) { const a = Math.random() * 6.3, v = 12 + Math.random() * 40; this.sparks.push({ x: x * T + 8, y: y * T, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 16, t, c: ['#ffd34a', '#f29ab8', '#7fd0d8', '#fff', '#c79ad8'][i % 5] }); } }
  drawSparks(time) { this.sparks = this.sparks.filter(s => time - s.t < 1500); for (const s of this.sparks) { const d = Math.max(0, (time - s.t) / 1000); this.g.globalAlpha = Math.max(0, 1 - d / 1.5); this.g.fillStyle = s.c; this.g.fillRect(Math.round(s.x + s.vx * d), Math.round(s.y + s.vy * d + 22 * d * d), 2, 2); } this.g.globalAlpha = 1; }

  /** What is under the pointer: people first, then things, then buildings. */
  pick(tx, ty) {
    let best = null, bd = 1.1;
    for (const p of this.w.s.people) {
      const q = this.pose(p), o = p.act?.at && this.w.c.tasks[p.act.task].asleep && this.w.object(p.act.obj);
      const d = o ? Math.hypot(o.x + .5 - tx, o.y + .3 - ty) * 1.3 : Math.hypot(q.x + .5 - tx, (q.y + .2 - ty) * .75); if (d < bd) { bd = d; best = { kind: 'person', id: p.id }; } }
    if (best) return best;
    const x = Math.floor(tx), y = Math.floor(ty), grave = this.w.s.graves.findIndex(v => v.x === x && (v.y === y || v.y - 1 === y));
    if (grave >= 0) return { kind: 'grave', id: grave };
    const objs = this.w.s.objects.filter(o => this.w.ground.covers(o, x, y)), top = objs.find(o => !this.w.c.objects[o.type].flat) || objs[0];
    if (top) return { kind: 'object', id: top.id };
    const r = this.w.ground.roomAt(x, y); return r >= 0 ? { kind: 'room', id: r } : null;
  }
}
