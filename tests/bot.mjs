// A tireless, fairly sensible headmaster, used to check that the game can be played and finished.
import { World } from '../engine/world.js';
import { pickBook } from '../engine/behaviours.js';
import { loadContent } from '../engine/registry.js';
import { readFile } from '../tools/build-index.mjs';

export async function newWorld(seed, packs = ['core']) { return World.create(await loadContent(readFile, packs), 'hut', seed); }

export function manage(w, plan) {
  const s = w.s, coin = () => s.res.coin, count = t => s.objects.filter(o => o.type === t).length;
  while (s.pending.length) { const e = w.c.events[s.pending[0].event]; let i = 0; while (i < e.choices.length - 1 && !w.canPay(e.choices[i].cost)) i++; w.answer(i); }
  if (!s.goal && !s.won) w.chooseGoal((plan || ['kindling', 'pedagogy', 'alchemy', 'redaction', 'undying']).find(t => !w.found(t)));
  const place = (type, keep = 0, room) => {
    const d = w.c.objects[type];
    if (!w.available(d) || coin() < (d.cost.coin || 0) + keep) return false;
    for (const [r, n] of Object.entries(d.cost)) if (r !== 'coin' && s.res[r] < n) return false;
    const spots = d.where === 'outside' ? null : s.rooms.filter(r => !room || r.type === room);
    if (spots) { for (const r of spots) { const [rw, rh] = w.c.rooms[r.type].size; for (let y = r.y + 1; y < r.y + rh - 1; y += 2) for (let x = r.x + 1; x < r.x + rw - 1; x++) if (!w.build('objects', type, x, y)) return true; } }
    else for (let y = 14; y < 32; y += 3) for (let x = 28; x < 46; x++) if (!w.build('objects', type, x, y)) return true;
    return false;
  };
  const room = (type, keep = 0) => {
    const d = w.c.rooms[type]; if (!w.available(d) || coin() < d.cost.coin + keep) return false;
    for (let y = 1; y < 28; y++) for (let x = 1; x < 40; x++) if (!w.build('rooms', type, x, y)) return true;
    return false;
  };
  const has = t => s.rooms.some(r => r.type === t), n = s.people.length, sch = w.scholars();
  if (!count('desk')) place('desk'); else if (!count('shelf')) place('shelf');
  else if (!has('cottage')) room('cottage', 20);
  else {
    if (count('desk') < Math.min(16, sch.length)) place('desk', 10);
    if (w.shelfSpace() <= s.books.length + 1) place(w.found('pedagogy') ? 'bookcase' : 'shelf', 10);
    if (count('garden') < 1 + s.people.filter(p => p.role === 'gardener').length) place('garden', 5);
    if (!count('lamp')) place('lamp', 20); if (!count('herbrack')) place('herbrack', 30); if (!count('gameboard')) place('gameboard', 20);
    if (count('pallet') + count('bed') < n) place('bed', 10) || (coin() > 200 && room('cottage', 40));
    if (!has('schoolroom') && n >= 4) room('schoolroom', 60);
    if (has('schoolroom')) { if (!count('lectern')) place('lectern', 30, 'schoolroom'); if (!count('blackboard')) place('blackboard', 30, 'schoolroom'); }
    if (!has('laboratory')) room('laboratory', 60); else { for (const o of ['alembic', 'crystals', 'specimens', 'orrery', 'archive']) if (!count(o)) place(o, 40, 'laboratory'); }
    const lab = w.frontier() && w.c.topics[w.frontier()].lab;
    if (lab && !s.objects.some(o => w.c.objects[o.type].tags?.includes(lab))) { const t = lab === 'lab' ? 'alembic' : 'orrery'; while (s.res.reagents < (w.c.objects[t].cost.reagents || 0) && w.available(w.c.objects[t]) && w.buy('reagents', 1)); place(t); }
    if (count('clinic') < 2) place('clinic', 60); if (w.available(w.c.objects.charmbench) && count('charmbench') < 2) place('charmbench', 60);
    if (coin() > 900) { room('house', 100); }
  }
  // Newcomers: keep a line of the young coming.
  const staff = s.people.filter(p => p.kind === 'staff'), beds = count('pallet') + count('bed');
  for (const c of [...s.candidates]) {
    const cost = w.c.people[c.template].cost.coin, late = s.people.length >= 22;
    if (late) break;
    if (c.kind === 'scholar' && w.age(c) < 22 && coin() > cost + 40 + 12 * n && beds >= s.people.length && sch.length < 5 + s.renown / 14) w.recruit(c.id);
    if (c.kind === 'staff' && coin() > 60 + 15 * n && staff.length < Math.floor(n / 3.5) && !staff.some(p => p.role === c.role && staff.length < 2)) w.recruit(c.id);
  }
  // Timetables by age and ability.
  const T = w.frontier(), order = sch.slice().sort((a, b) => w.age(b) - w.age(a));
  let teachers = 0, authors = 0, healers = 0, charm = 0, distil = 0;
  const wantHeal = sch.length < 5 ? 1 : 2;
  const set = (p, r) => { if (p.role !== r) w.setRole(p, r); };
  const spare = coin() > 500;
  for (const p of order) {
    const a = w.age(p);
    if (s.day < 0) break;
    if (sch.length <= 2) { if (p === order[0]) set(p, w.frail(p) || s.res.coin > 150 && !s.books.length ? 'author' : 'founder'); else set(p, 'apprentice'); continue; }
    if (a > 32 && authors < 1 + (sch.length > 9) && p.know.letters >= 20 && (p.draft || pickBook(w, p))) { authors++; set(p, 'author'); }
    else if (a > 40 && teachers < 1 + (sch.length > 10)) { teachers++; set(p, 'teacher'); }
    else if (w.know(p, 'warding') >= 30 && charm < 1 + (sch.length > 7) && count('charmbench') > charm && a > 24 && T && w.missing(p, T).length) { charm++; set(p, 'charmwright'); }
    else if (w.know(p, 'mending') >= 20 && healers < wantHeal && a > 20 && (!spare)) { healers++; set(p, 'healer'); }
    else if (w.know(p, 'alchemy') >= 30 && !distil && s.res.reagents < 15 && a > 24 && count('alembic')) { distil++; set(p, 'distiller'); }
    else if (T && !w.missing(p, T).length) set(p, 'researcher');
    else set(p, 'student');
  }
  if (s.res.produce > 40 && s.res.meals > 30) s.surplus.produce = 50;
  if (s.res.herbs > 80) s.surplus.herbs = 60;
  // Somebody must always be learning the trade that pays the bills.
  const menders = sch.filter(p => w.know(p, 'mending') >= 20 && w.age(p) < 60).length;
  if (menders < 3) for (const p of sch.filter(p => w.age(p) < 45 && p.role === 'student' && w.know(p, 'mending') < 20).slice(-2)) p.slots.morning.topic = w.know(p, 'herblore') < 14 ? 'herblore' : 'mending';
  s.orders.produce = 6 + 3 * n; s.orders.herbs = 6; s.orders.paper = 8; if (n > 6) s.orders.meals = 6;
}
export function play(w, years, dt = 0.2, each, plan) {
  const end = w.s.t + years * 96;
  let d = -1;
  while (w.s.t < end && !w.s.over) { if (w.day !== d) { d = w.day; manage(w, plan); each?.(w); } w.step(dt); }
  return w;
}
