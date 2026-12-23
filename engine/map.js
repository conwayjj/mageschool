// The ground: which tiles are wall, door or floor, and how people walk across it.
export class Ground {
  constructor(world) { this.world = world; this.w = world.c.rule.map.width; this.h = world.c.rule.map.height; this.rebuild(); }

  rebuild() {
    const { w, h, world } = this, { rooms, objects } = world.s;
    this.cost = new Uint8Array(w * h).fill(2);
    this.room = new Int32Array(w * h).fill(-1);
    this.object = new Int32Array(w * h).fill(-1);
    for (const r of rooms) {
      const def = world.c.rooms[r.type], [rw, rh] = def.size, door = this.doorOf(r);
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
        const i = (r.y + y) * w + r.x + x, edge = x === 0 || y === 0 || x === rw - 1 || y === rh - 1;
        this.room[i] = r.id;
        this.cost[i] = edge ? (r.x + x === door[0] && r.y + y === door[1] ? 1 : 0) : 1;
      }
    }
    for (const o of objects) {
      const def = world.c.objects[o.type], [ow, oh] = def.size;
      for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
        const i = (o.y + y) * w + o.x + x;
        if (!def.flat) { this.object[i] = o.id; if (this.cost[i]) this.cost[i] = 9; }
      }
    }
  }
  doorOf(r) { const [rw, rh] = this.world.c.rooms[r.type].size; return [r.x + (rw >> 1), r.y + rh - 1]; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  roomAt(x, y) { return this.inside(x, y) ? this.room[y * this.w + x] : -1; }
  objectAt(x, y) { return this.inside(x, y) ? this.object[y * this.w + x] : -1; }
  isWall(x, y) { return !this.inside(x, y) || this.cost[y * this.w + x] === 0; }

  /** Where someone stands to use an object. */
  spot(o) {
    const [dx, dy] = this.world.c.objects[o.type].use || [0, 0];
    return this.isWall(o.x + dx, o.y + dy) ? [o.x, o.y] : [o.x + dx, o.y + dy];
  }

  /** Cheapest path, as a list of tiles after the start. Furniture is slow to squeeze past, never a dead end. */
  path(sx, sy, tx, ty) {
    const { w, h, cost } = this, start = sy * w + sx, goal = ty * w + tx;
    if (start === goal) return [];
    const dist = new Int32Array(w * h).fill(1 << 30), prev = new Int32Array(w * h).fill(-1);
    const buckets = [[goal]]; dist[goal] = 0;
    for (let d = 0; d < buckets.length; d++) for (const i of buckets[d] || []) {
      if (dist[i] !== d) continue;
      if (i === start) { d = buckets.length; break; }
      const x = i % w, y = (i / w) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx, step = cost[n] || (n === start ? 1 : 0);
        if (!step || d + step >= dist[n]) continue;
        dist[n] = d + step; prev[n] = i; (buckets[d + step] ||= []).push(n);
      }
    }
    if (prev[start] < 0) return null;
    const out = [];
    for (let i = prev[start]; i >= 0; i = prev[i]) out.push([i % w, (i / w) | 0]);
    return out;
  }

  /** Null when the thing fits, otherwise the reason it does not. */
  whyNot(kind, type, x, y) {
    const def = this.world.c[kind][type], [dw, dh] = def.size;
    for (let j = 0; j < dh; j++) for (let i = 0; i < dw; i++) {
      const tx = x + i, ty = y + j;
      if (!this.inside(tx, ty) || (kind === 'rooms' && ty + 1 >= this.h)) return 'Outside the grounds';
      if (kind === 'rooms') {
        if (this.roomAt(tx, ty) >= 0) return 'Another building is in the way';
        if (this.world.s.objects.some(o => this.covers(o, tx, ty))) return 'Something is standing there';
        if (this.world.s.graves.some(g => g.x === tx && g.y === ty)) return 'Let the dead rest';
      } else {
        if (this.isWall(tx, ty)) return 'A wall is in the way';
        const indoors = this.roomAt(tx, ty) >= 0;
        if (def.where === 'inside' && !indoors) return 'This belongs indoors';
        if (def.where === 'outside' && indoors) return 'This belongs outdoors';
        if (this.world.s.objects.some(o => !!this.world.c.objects[o.type].flat === !!def.flat && this.covers(o, tx, ty))) return 'Something is standing there';
        if (this.world.s.rooms.some(r => { const d = this.doorOf(r); return d[0] === tx && (d[1] === ty || d[1] + 1 === ty); }) && !def.flat) return 'That would block a door';
        if (this.world.s.graves.some(g => g.x === tx && g.y === ty)) return 'Let the dead rest';
      }
    }
    if (kind === 'rooms') { // leave the doorway of this and every other building clear
      const door = [x + (dw >> 1), y + dh];
      if (this.roomAt(...door) >= 0 || this.objectAt(...door) >= 0) return 'The door would be blocked';
      for (const r of this.world.s.rooms) { const d = this.doorOf(r); if (d[0] >= x && d[0] < x + dw && d[1] + 1 >= y && d[1] + 1 < y + dh) return 'That would block a door'; }
    }
    return null;
  }
  covers(o, x, y) { const [w, h] = this.world.c.objects[o.type].size; return x >= o.x && x < o.x + w && y >= o.y && y < o.y + h; }
}
