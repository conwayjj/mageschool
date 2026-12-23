// The kinds of things a person can do. Each task file names one of these kinds
// and supplies the numbers. begin() finds a place, run() does a moment of it.
import { curve, clamp } from './util.js';

const place = (w, p, task, tag = task.at, bonus) => {
  if (!tag) return { to: [p.x, p.y] };
  const o = w.findObject(p, tag, task.id, bonus);
  if (o) return { obj: o.id, to: w.ground.spot(o) };
  const any = w.s.objects.some(o => w.c.objects[o.type].tags?.includes(tag));
  return { why: any ? `every ${tag} is taken` : `there is no ${tag}` };
};
/** An open bit of floor in a room, or of grass outside. */
function floorSpot(w, room, near) {
  const R = w.random, r = w.s.rooms.find(r => r.id === room);
  for (let i = 0; i < 12; i++) {
    const [rw, rh] = r ? w.c.rooms[r.type].size : [0, 0];
    const [x, y] = r ? [r.x + R.int(1, rw - 2), r.y + R.int(1, rh - 2)] : [clamp(near.x + R.int(-8, 8), 2, w.ground.w - 3), clamp(near.y + R.int(-7, 7), 3, w.ground.h - 3)];
    if (!w.ground.isWall(x, y) && w.ground.objectAt(x, y) < 0 && (r || w.ground.roomAt(x, y) < 0)) return [x, y];
  }
  return r ? [r.x + 1, r.y + 1] : w.c.rule.map.gate;
}
/** Outdoor errands start from the first building, so nobody drifts off into the woods. */
const home = w => { const r = w.s.rooms[0]; return r ? { x: r.x + (w.c.rooms[r.type].size[0] >> 1), y: r.y + w.c.rooms[r.type].size[1] } : { x: w.c.rule.map.gate[0], y: w.c.rule.map.gate[1] - 6 }; };
/** How much an hour of the clock achieves. Tunes the length of a career without touching the clock. */
const pace = w => w.c.rule.time.pace;
const roomOf = (w, p) => w.ground.roomAt(p.x, p.y);
const teachersIn = (w, room, not) => w.s.people.filter(t => t !== not && t.act?.at && w.c.tasks[t.act.task].kind === 'teach' && roomOf(w, t) === room);

/** Teachers in a room, or on their way to it, who know something this person could learn from them. */
const lessonsFor = (w, p, room) => w.s.people.some(t => t !== p && t.act && w.c.tasks[t.act.task].kind === 'teach' && (t.act.at ? roomOf(w, t) : t.act.room) === room && Object.keys(t.know).some(k => w.know(t, k) > w.know(p, k) + 2 && w.canLearn(p, k)));

export function teachSkill(w, p) {
  return teachRate(w, p).rate;
}

/** How fast someone learns here and now, with the reasons, so the player can see them. */
export function studyRate(w, p, topic, obj) {
  const L = w.c.rule.learning, m = w.know(p, topic), room = roomOf(w, p), parts = [];
  const f = (label, mult, detail) => { parts.push({ label, mult, detail }); return mult; };
  const age = f('Age', curve(w.c.rule.curves.learn, w.age(p)), `${Math.floor(w.age(p))} years old`);
  // Who or what are they learning from?
  const src = [];
  const b = w.book(topic), shelves = room >= 0 && w.roomHolds(room, 'shelf');
  if (b) src.push({ label: `Book by ${b.author}`, v: L.book[0] + L.book[1] * b.quality * (shelves ? 1 : L.farBook), cap: L.bookCap[0] + L.bookCap[1] * b.quality });
  for (const t of w.s.people) {
    if (t === p || !t.act?.at || roomOf(w, t) !== room || room < 0) continue;
    const k = w.know(t, topic); if (k <= m + 1 || w.c.tasks[t.act.task].asleep) continue;
    if (w.c.tasks[t.act.task].kind === 'teach') {
      const class_ = w.s.people.filter(q => q.act?.at && w.c.tasks[q.act.task].kind === 'study' && roomOf(w, q) === room).length;
      const size = w.c.rule.teaching.classSize + (w.c.objects[w.object(t.act.obj)?.type]?.students || 0);
      src.push({ label: `Taught by ${t.name}`, v: (L.teacher[0] + L.teacher[1] * teachSkill(w, t)) * Math.min(1, size / Math.max(1, class_)), cap: k });
    } else src.push({ label: `${t.name} is nearby to ask`, v: L.nearby, cap: k });
  }
  src.sort((a, b) => b.v - a.v);
  const live = src.filter(s => s.cap > m);
  if (live.length) f(live[0].label + (live[1] ? `, with ${live[1].label[0].toLowerCase() + live[1].label.slice(1)}` : ''), live[0].v + (live[1]?.v || 0) * L.second);
  else f(src.length ? 'Beyond the book already' : 'Working it out alone', L.alone);
  if (!obj) f('No desk', w.c.tasks.study.without ?? 0.5);
  const s = w.surroundings(room, 'study', obj);
  if (s.mult !== 1) f('Surroundings', s.mult, s.parts.map(x => x.label).join(', '));
  if (shelves && w.s.books.length > 1) f('Library', 1 + Math.min(L.libraryMax, (w.s.books.length - 1) * L.perBook), `${w.s.books.length} different books`);
  f('Talent', p.talent * w.trait(p, 'learn'), p.traits.map(t => w.c.traits[t]?.name).join(', '));
  if (p.loves.includes(w.c.topics[topic].field)) f('Loves this field', L.love);
  f('Spirits', w.spirit(p));
  const school = w.schoolMult('yield', 'study'); if (school !== 1) f('Magic at work in the school', school);
  void age;
  return { rate: parts.reduce((a, x) => a * x.mult, 1), parts };
}

/** What would do this person, and the school, the most good to study now. */
export function pickTopic(w, p, room) {
  const L = w.c.rule.learning, target = w.frontier(), wants = [];
  const need = target ? w.needed(target) : new Map();
  const seen = new Set();
  for (const [t, lv] of need) if (w.know(p, t) < Math.min(L.max - 1, lv + L.margin) && w.canLearn(p, t)) { wants.push([t, 100 + (lv - w.know(p, t)) * 0.2 + (w.know(p, t) >= lv ? -60 : 0)]); seen.add(t); }
  for (const t of Object.keys(w.c.topics)) if (!seen.has(t) && w.know(p, t) < L.max - 1 && w.canLearn(p, t))
    wants.push([t, (p.loves.includes(w.c.topics[t].field) ? 30 : 10) + (need.has(t) ? 15 : 0) + (100 - w.know(p, t)) * 0.1]);
  if (!wants.length) return Object.keys(p.know).filter(t => w.found(t)).sort((a, b) => p.know[a] - p.know[b])[0] || null; // nothing new: reread the shakiest
  const teachers = room >= 0 ? teachersIn(w, room, p) : [];
  for (const x of wants) {
    if (p.act?.topic === x[0]) x[1] += 6;
    if (teachers.some(t => w.know(t, x[0]) > w.know(p, x[0]) + 2)) x[1] += 25;
  }
  return wants.sort((a, b) => b[1] - a[1])[0][0];
}

export function researchRate(w, p, topic, obj) {
  const parts = [], f = (label, mult, detail) => { parts.push({ label, mult, detail }); };
  const reqs = w.c.topics[topic].requires || [], room = obj ? w.ground.roomAt(obj.x, obj.y) : -1;
  f('Age', curve(w.c.rule.curves.research, w.age(p)), `${Math.floor(w.age(p))} years old`);
  const over = reqs.length ? reqs.reduce((n, r) => n + w.know(p, r.topic), 0) / reqs.length : 50;
  f('Grasp of the foundations', 0.6 + over / 80, w.rankName(over).toLowerCase() + ' on average');
  const s = w.surroundings(room, 'research', obj);
  f('Laboratory', s.mult, s.parts.map(x => x.label).join(', ') || 'bare');
  f('Talent', p.talent * w.trait(p, 'research'));
  const n = w.s.people.filter(q => q.act?.at && q.act.topic === topic && w.c.tasks[q.act.task].kind === 'research').length;
  if (n > 1) f('Many hands on one question', Math.pow(n, -0.35), `${n} researchers`);
  f('Spirits', w.spirit(p));
  const m = w.schoolMult('yield', 'research'); if (m !== 1) f('Magic at work in the school', m);
  return { rate: parts.reduce((a, x) => a * x.mult, 1), parts };
}

/** What somebody brings to a job wherever they do it: knowledge, talent, temperament and age. */
export function jobSkill(w, p, task) {
  const parts = [], f = (label, mult, detail) => { parts.push({ label, mult, detail }); };
  const level = t => w.rankName(w.know(p, t)).toLowerCase(), name = t => w.c.topics[t].name;
  if (task.skill) f(name(task.skill.topic), 0.6 + 1.1 * w.know(p, task.skill.topic) / 100, level(task.skill.topic));
  for (const h of task.helps || []) if (w.found(h.topic)) {
    const k = w.know(p, h.topic); f(k >= 1 ? name(h.topic) : `${name(h.topic)} would help`, 1 + h.add * k / 100, k >= 1 ? level(h.topic) : '');
  }
  const own = (p.kind === 'staff' ? p.talent : 1) * w.trait(p, 'work');
  if (Math.abs(own - 1) > 0.005) f('Talent', own, p.traits.filter(t => w.c.traits[t]?.mods?.work).map(t => w.c.traits[t].name).join(', '));
  f('Age', curve(w.c.rule.curves.work, w.age(p)), `${Math.floor(w.age(p))} years old`);
  return { rate: parts.reduce((a, x) => a * x.mult, 1), parts };
}
/** How fast somebody works here and now, with the reasons. */
export function workRate(w, p, task) {
  const { parts } = jobSkill(w, p, task), f = (label, mult, detail) => { parts.push({ label, mult, detail }); };
  const o = w.object(p.act?.obj), s = w.surroundings(o ? w.ground.roomAt(o.x, o.y) : -1, task.id, o);
  if (s.mult !== 1) f('Surroundings', s.mult, s.parts.map(x => x.label).join(', '));
  f('Spirits', w.spirit(p));
  const m = w.schoolMult('yield', task.id); if (m !== 1) f('Magic at work in the school', m);
  return { rate: parts.reduce((a, x) => a * x.mult, 1), parts };
}
/** What a job makes and uses in an hour at a given rate. */
export function hourly(w, task, rate) {
  const short = Object.entries(task.uses || {}).filter(([r]) => w.s.res[r] < 0.05).map(([r]) => r), slow = short.length ? task.without ?? 0 : 1, by = (bag, m) => Object.fromEntries(Object.entries(bag || {}).map(([r, n]) => [r, n * m * pace(w).work]));
  return { gives: by(task.gives, rate * slow), uses: short.length ? {} : by(task.uses, task.usesScale ? rate : 1), short, slow };
}

/** How well a lesson is taught, with the reasons. */
export function teachRate(w, p) {
  const parts = [], f = (label, mult, detail) => { parts.push({ label, mult, detail }); }, base = w.c.rule.teaching.base, art = w.skillBonus(p, 'teach');
  f('Age and experience', curve(w.c.rule.curves.teach, w.age(p)), `${Math.floor(w.age(p))} years old`);
  const from = Object.values(w.c.topics).filter(t => w.found(t.id) && t.effects?.some(e => e.type === 'skill' && e.task === 'teach'));
  f(from.map(t => w.know(p, t.id) >= 1 ? `${t.name} (${w.rankName(w.know(p, t.id)).toLowerCase()})` : `${t.name} would help`).join(', ') || 'Untrained as a teacher', base + art);
  const t = w.trait(p, 'teach'); if (t !== 1) f('Temperament', t, p.traits.filter(x => w.c.traits[x]?.mods?.teach).map(x => w.c.traits[x].name).join(', '));
  const s = w.surroundings(roomOf(w, p), 'teach'); if (s.mult !== 1) f('Surroundings', s.mult, s.parts.map(x => x.label).join(', '));
  return { rate: parts.reduce((a, x) => a * x.mult, 1), parts };
}
export const pupilsOf = (w, p) => w.s.people.filter(q => q !== p && q.act?.at && q.act.topic && w.c.tasks[q.act.task].kind === 'study' && roomOf(w, q) === roomOf(w, p) && w.know(p, q.act.topic) > w.know(q, q.act.topic));

/** How fast somebody writes, with the reasons. How good the book is depends on what they know: see bookQuality. */
export function writeRate(w, p) {
  const parts = [], f = (label, mult, detail) => { parts.push({ label, mult, detail }); }, o = w.object(p.act?.obj);
  const t = w.trait(p, 'write'); if (t !== 1) f('Temperament', t, p.traits.filter(x => w.c.traits[x]?.mods?.write).map(x => w.c.traits[x].name).join(', '));
  const s = w.surroundings(o ? w.ground.roomAt(o.x, o.y) : -1, 'write', o); if (s.mult !== 1) f('Surroundings', s.mult, s.parts.map(x => x.label).join(', '));
  f('Spirits', w.spirit(p));
  const m = w.schoolMult('yield', 'write'); if (m !== 1) f('Magic at work in the school', m);
  return { rate: parts.reduce((a, x) => a * x.mult, 1), parts };
}

/** How good a book this person would write, given what is already on the shelf to improve on. */
export function bookQuality(w, p, topic) {
  const B = w.c.rule.books, old = w.book(topic);
  return clamp(B.base + B.mastery * w.know(p, topic) / 100 + w.skillBonus(p, 'write') + (old ? B.revise * old.quality : 0) - B.perTier * (w.c.topics[topic].tier - 1), 0.05, 1) * Math.min(1, w.trait(p, 'write'));
}
export function pickBook(w, p) {
  let best = null, gain = w.c.rule.books.worthwhile;
  const full = w.s.books.length >= w.shelfSpace();
  for (const t of Object.keys(p.know)) {
    if (p.know[t] < w.c.rule.books.masteryNeeded || !w.found(t)) continue;
    const old = w.book(t); if (!old && full) continue;
    const g = bookQuality(w, p, t) - (old ? old.quality : 0) + (old ? 0 : 0.3) + (w.c.topics[t].tier * 0.02);
    if (g > gain + (old ? w.c.topics[t].tier * 0.02 : 0)) { gain = g; best = t; }
  }
  return best;
}

export const BEHAVIOURS = {
  need: {
    begin(w, p, task) {
      let extra = {};
      if (task.serves) { const s = task.serves.find(s => w.s.res[s.res] >= 1); if (!s) return { why: `there is no food left` }; extra = { left: task.hours }; }
      const got = place(w, p, task);
      if (!got.why) return { left: 1, ...got, ...extra };
      if (!task.bare) return got;
      const indoors = w.s.rooms[0]?.id ?? -1, here = roomOf(w, p);
      return { left: 1, to: task.wander ? floorSpot(w, -1, home(w)) : here >= 0 ? [p.x, p.y] : floorSpot(w, indoors), ...extra };
    },
    run(w, p, task, dt) {
      const o = w.object(p.act.obj), def = o && w.c.objects[o.type];
      const room = roomOf(w, p), indoors = room >= 0;
      if (task.serves) {
        if (p.act.left > 0) return;
        const s = task.serves.find(s => w.s.res[s.res] >= 1); if (!s) return;
        w.s.res[s.res] -= 1;
        for (const [n, v] of Object.entries(s.gives)) if (n in p.needs) p.needs[n] = clamp(p.needs[n] + v, 0, 100);
        for (const [n, v] of Object.entries(def?.provides || {})) if (n in p.needs) p.needs[n] = clamp(p.needs[n] + v, 0, 100);
        return;
      }
      const gives = def?.provides || task.bare, m = w.surroundings(room, task.id, o).mult;
      for (const [n, v] of Object.entries(gives)) if (n in p.needs && (indoors || n !== 'shelter')) p.needs[n] = clamp(p.needs[n] + v * m * dt, 0, 100);
    },
  },

  work: {
    begin(w, p, task) {
      if (task.skill && w.know(p, task.skill.topic) < task.skill.min) return { why: `needs ${w.rankName(task.skill.min).toLowerCase()} ${w.c.topics[task.skill.topic].name}` };
      if (task.without === undefined && Object.keys(task.uses || {}).some(r => w.s.res[r] < 1)) return { why: `out of ${Object.keys(task.uses).filter(r => w.s.res[r] < 1).map(r => w.c.resources[r].name.toLowerCase()).join(' and ')}` };
      if (task.wander) { const o = p.act?.task === task.id && p.act.left > 0 ? [p.x, p.y] : floorSpot(w, -1, home(w)); return { to: o, left: 1.5 }; }
      return place(w, p, task);
    },
    run(w, p, task, dt) {
      let m = workRate(w, p, task).rate; const did = dt * pace(w).work;
      const uses = Object.entries(task.uses || {});
      const short = uses.some(([r, n]) => w.s.res[r] < n * did);
      if (short) { if (task.without === undefined) { p.act.left = 0; return; } m *= task.without; }
      else for (const [r, n] of uses) w.s.res[r] -= n * did * (task.usesScale ? m : 1);
      for (const [r, n] of Object.entries(task.gives || {})) w.s.res[r] = Math.max(0, w.s.res[r] + n * m * did);
      if (task.renown) w.s.renown += task.renown * m * did;
      if (task.skill) { const t = task.skill.topic, L = w.c.rule.learning; w.touch(p, t); if (w.know(p, t) < L.practiceCap) w.learn(p, t, L.practice * dt * pace(w).learn); }
      // Work also teaches a little of whatever makes it easier, though never enough to make a scholar.
      for (const { topic: t } of task.helps || []) { const L = w.c.rule.learning; if (w.know(p, t) >= 1) w.touch(p, t); if (w.know(p, t) < L.jobCap && w.canLearn(p, t)) w.learn(p, t, L.practice * dt * pace(w).learn / task.helps.length); }
      for (const [n, v] of Object.entries(task.feeds || {})) if (n in p.needs) p.needs[n] = clamp(p.needs[n] + v * dt, 0, 100);
    },
  },

  study: {
    begin(w, p, task, plan) {
      const got = place(w, p, task, task.at, room => room >= 0 && lessonsFor(w, p, room) ? 2.5 : 0);
      let to = got.to, obj = got.obj;
      if (got.why) { const t = w.s.people.find(t => t !== p && t.act && w.c.tasks[t.act.task].kind === 'teach'); to = floorSpot(w, t ? (r => r >= 0 ? r : w.s.rooms[0].id)(roomOf(w, t)) : w.s.rooms[0].id); if (p.act?.task === 'study' && p.act.obj == null && roomOf(w, p) >= 0) to = [p.x, p.y]; }
      const topic = plan.topic && w.canLearn(p, plan.topic) ? plan.topic : pickTopic(w, p, w.ground.roomAt(...to));
      if (!topic) return { why: 'nothing left here to learn' };
      return { to, obj, topic, left: 1.5 };
    },
    run(w, p, task, dt) {
      const t = p.act.topic, { rate } = studyRate(w, p, t, w.object(p.act.obj));
      w.learn(p, t, rate * dt * pace(w).learn);
      const love = p.loves.includes(w.c.topics[t].field) ? w.c.rule.learning.loveJoy : 1;
      for (const [n, v] of Object.entries(task.feeds || {})) if (n in p.needs) p.needs[n] = clamp(p.needs[n] + v * love * dt, 0, 100);
    },
  },

  teach: {
    begin(w, p, task) {
      // A lesson under way goes on where it is.
      if (p.act?.task === task.id && p.act.at && w.s.people.some(q => q !== p && q.act && w.c.tasks[q.act.task].kind === 'study' && (q.act.at ? roomOf(w, q) : q.act.room) === roomOf(w, p) && q.slots[w.slot]) && !w.placeFor(p, task.at)) return { to: [p.x, p.y], obj: p.act.obj };
      if (!Object.keys(p.know).some(t => p.know[t] >= w.c.rule.teaching.masteryNeeded)) return { why: 'knows too little to teach' };
      const students = w.s.people.filter(q => q !== p && q.slots[w.slot] && w.c.tasks[q.slots[w.slot].task]?.kind === 'study');
      if (!students.length) return { why: 'nobody is studying at this hour' };
      if (!students.some(q => Object.keys(p.know).some(t => p.know[t] > w.know(q, t) + 3 && w.canLearn(q, t)))) return { why: 'has nothing left to teach these students' };
      const seats = room => Math.min(students.length, w.s.objects.filter(o => w.c.objects[o.type].tags?.includes('desk') && w.ground.roomAt(o.x, o.y) === room).length);
      const others = room => w.s.people.filter(q => q !== p && q.act && w.c.tasks[q.act.task].kind === 'teach' && roomOf(w, q) === room).length;
      const value = room => room < 0 ? -9 : seats(room) * w.surroundings(room, 'study').mult + w.surroundings(room, 'teach').mult - others(room) * 2;
      const lectern = place(w, p, task, task.at, value);
      if (!lectern.why && w.placeFor(p, task.at)?.id === lectern.obj) return lectern;
      let best = w.s.rooms[0].id, bv = -1e9;
      for (const r of w.s.rooms) { const v = value(r.id); if (v > bv) { bv = v; best = r.id; } }
      if (!lectern.why && value(w.ground.roomAt(...lectern.to)) >= bv - 0.5) return lectern;
      return { to: p.act?.task === task.id && roomOf(w, p) === best ? [p.x, p.y] : floorSpot(w, best) };
    },
    run(w, p, task, dt) {
      const room = roomOf(w, p); let pupils = 0;
      for (const q of w.s.people) if (q !== p && q.act?.at && q.act.topic && w.c.tasks[q.act.task].kind === 'study' && roomOf(w, q) === room && w.know(p, q.act.topic) > w.know(q, q.act.topic)) {
        pupils++; w.touch(p, q.act.topic); p.act.topic = q.act.topic;
        const k = w.know(p, q.act.topic); if (k < p.peak[q.act.topic]) w.learn(p, q.act.topic, w.c.rule.learning.practice * dt * pace(w).learn);
      }
      if (pupils) for (const [n, v] of Object.entries(task.feeds || {})) if (n in p.needs) p.needs[n] = clamp(p.needs[n] + v * dt, 0, 100);
    },
  },

  research: {
    begin(w, p, task) {
      const topic = w.frontier();
      if (!topic) return { why: 'choose a question for the school to pursue' };
      const miss = w.missing(p, topic);
      if (miss.length) return { why: `not ready: ${miss.map(r => `needs ${w.rankName(r.level).toLowerCase()} ${w.c.topics[r.topic].name}`).join(', ')}` };
      const got = place(w, p, task, w.c.topics[topic].lab || task.at);
      return got.why ? got : { ...got, topic };
    },
    run(w, p, task, dt) {
      const t = p.act.topic, st = w.s.topics[t];
      if (st.found && !w.lost(t)) { p.act.left = 0; return; }
      const gain = researchRate(w, p, t, w.object(p.act.obj)).rate * dt * pace(w).research;
      st.progress += gain; st.by[p.id] = (st.by[p.id] || 0) + gain;
      const reqs = w.c.topics[t].requires || []; // working at the edge deepens the ground beneath it
      for (const r of reqs) if (w.know(p, r.topic) < w.c.rule.learning.practiceCap) w.learn(p, r.topic, w.c.rule.learning.practice * dt * pace(w).learn / reqs.length); else w.touch(p, r.topic);
      for (const [n, v] of Object.entries(task.feeds || {})) if (n in p.needs) p.needs[n] = clamp(p.needs[n] + v * dt, 0, 100);
      if (st.progress >= w.researchHours(t)) { w.discover(t, p); p.act.left = 0; }
    },
  },

  write: {
    begin(w, p, task, plan) {
      const B = w.c.rule.books;
      if (task.skill && w.know(p, task.skill.topic) < task.skill.min) return { why: `needs ${w.rankName(task.skill.min).toLowerCase()} ${w.c.topics[task.skill.topic].name}` };
      if (p.draft && w.know(p, p.draft.topic) < 20) p.draft = null;
      if (!p.draft) {
        const topic = plan.topic && w.know(p, plan.topic) >= B.masteryNeeded ? plan.topic : pickBook(w, p);
        if (!topic) return { why: !w.shelfSpace() ? 'there is no bookshelf' : w.s.books.length >= w.shelfSpace() ? 'the shelves are full' : `nothing to add yet (first reach ${w.rankName(B.masteryNeeded).toLowerCase()} in something)` };
        if (!w.canPay(B.cost)) return { why: `needs ${Object.entries(B.cost).map(([r, n]) => `${n} ${w.c.resources[r].name.toLowerCase()}`).join(', ')}` };
        const got = place(w, p, task); if (got.why) return got;
        w.pay(B.cost); p.draft = { topic, done: 0, hours: B.hours + B.perDepth * w.c.topics[topic].depth };
        return { ...got, topic };
      }
      const got = place(w, p, task);
      return got.why ? got : { ...got, topic: p.draft.topic };
    },
    run(w, p, task, dt) {
      const d = p.draft; if (!d) { p.act.left = 0; return; }
      d.done += dt * pace(w).work * writeRate(w, p).rate;
      w.touch(p, d.topic);
      for (const [n, v] of Object.entries(task.feeds || {})) if (n in p.needs) p.needs[n] = clamp(p.needs[n] + v * dt, 0, 100);
      if (d.done < d.hours) return;
      const q = bookQuality(w, p, d.topic), old = w.book(d.topic), name = w.c.topics[d.topic].name;
      p.draft = null; p.act.left = 0;
      if (old && old.quality >= q) return;
      const titles = w.c.rule.books.titles, title = w.random.pick(titles).replace('{topic}', name);
      const b = { topic: d.topic, title, author: p.name, quality: q, year: w.year, editions: (old?.editions || 0) + 1, before: old ? [...(old.before || []), old.author].slice(-6) : [] };
      if (old) w.s.books[w.s.books.indexOf(old)] = b; else w.s.books.push(b);
      p.deeds.push(`Wrote "${title}"`); w.s.renown += 1;
      w.say(old ? `${p.name} has finished "${title}", a clearer book than ${old.author === p.name ? 'their last' : old.author + "'s"}.` : `${p.name} has finished "${title}", the school's first book on ${name}.`, 'history', { book: d.topic });
      w.checkMilestones();
    },
  },
};
