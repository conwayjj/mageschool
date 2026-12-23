import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../engine/world.js';
import { BEHAVIOURS, workRate, studyRate, bookQuality, teachSkill, researchRate } from '../engine/behaviours.js';
import { newWorld, play } from './bot.mjs';

const pair = async () => { const w = await newWorld(5), [master, pupil] = w.s.people; return { w, master, pupil }; };
const sit = (w, p, task, extra = {}) => { p.x = 21; p.y = 17; p.path = []; p.act = { task, at: true, left: 9, slot: w.slot, obj: null, topic: null, ...extra }; };

test('a desk, a book, a shelf and a teacher each make study faster', async () => {
  const { w, master, pupil } = await pair(); w.s.res.coin = 1000;
  sit(w, pupil, 'study', { topic: 'herblore' }); sit(w, master, 'sleep'); const rate = () => studyRate(w, pupil, 'herblore', w.object(pupil.act.obj)).rate;
  const alone = rate(); assert.equal(w.build('objects', 'desk', 20, 17), null); pupil.act.obj = w.s.objects.at(-1).id; const desk = rate();
  w.s.books.push({ topic: 'herblore', title: 't', author: 'x', quality: .5, year: 1 }); const book = rate();
  assert.equal(w.build('objects', 'shelf', 20, 16), null); const shelf = rate(); sit(w, master, 'teach'); const taught = rate();
  assert.ok(alone < desk && desk < book && book < shelf && shelf < taught, [alone, desk, book, shelf, taught].join(' < ')); assert.ok(taught > alone * 5);
});
test('the young learn best, and the old teach best', async () => {
  const { w, pupil } = await pair(); sit(w, pupil, 'study', { topic: 'herblore' });
  const at = a => { pupil.born = w.s.t / 24 - a * 4; return [studyRate(w, pupil, 'herblore', null).rate, teachSkill(w, pupil)]; };
  const [young, old] = [at(16), at(65)]; assert.ok(young[0] > old[0] * 3); assert.ok(old[1] > young[1] * 2);
});
test('unused knowledge fades, but never entirely', async () => {
  const { w, master } = await pair(); master.lifespan = 500; master.know.letters = master.peak.letters = 55; const s = master.know.letters;
  for (let i = 0; i < 40; i++) { w.s.t += 24; w.newDay(); w.s.pending = []; } assert.ok(master.know.letters < s - 3);
  for (let i = 0; i < 1500; i++) { w.s.t += 24; master.lifespan = 5000; w.newDay(); w.s.pending = []; } assert.ok(Math.abs(master.know.letters - 22) < 1e-6);
});
test('magic held by one person dies with them, unless it was written down', async () => {
  const { w, master, pupil } = await pair(); w.discover('kindling', master); assert.ok(!w.lost('kindling'));
  const b = { topic: 'kindling', title: 't', author: master.name, quality: .5, year: 1 }; w.die(master); assert.ok(w.lost('kindling')); assert.ok(!w.canLearn(pupil, 'kindling'));
  assert.equal(w.frontier('kindling'), 'kindling', 'lost magic can be researched again'); w.s.books.push(b); pupil.know.letters = 50; assert.ok(!w.lost('kindling')); assert.ok(w.canLearn(pupil, 'kindling'));
});
test('part of a dead researcher\'s unfinished work is lost', async () => {
  const { w, master } = await pair(); w.s.topics.kindling.progress = 30; w.s.topics.kindling.by[master.id] = 30; w.die(master); assert.ok(Math.abs(w.s.topics.kindling.progress - 12) < 1e-9);
});
test('each author improves on the last book', async () => {
  const { w, master } = await pair(); master.know.herblore = 90; const first = bookQuality(w, master, 'herblore'); w.s.books.push({ topic: 'herblore', quality: first, author: 'x' }); assert.ok(bookQuality(w, master, 'herblore') > first);
});
test('laboratory equipment speeds research, and duplicates do not', async () => {
  const { w, master } = await pair(); w.s.res = { ...w.s.res, coin: 9999, reagents: 99 }; for (const t of ['kindling', 'warding']) w.discover(t, master);
  w.build('objects', 'desk', 20, 17); const d = w.s.objects.at(-1); sit(w, master, 'research', { topic: 'alchemy', obj: d.id }); const rate = () => researchRate(w, master, 'alchemy', d).rate;
  const bare = rate(); assert.equal(w.build('objects', 'crystals', 20, 16), null); const one = rate(); assert.equal(w.build('objects', 'crystals', 21, 16), null); assert.ok(one > bare); assert.equal(rate(), one);
});
test('nobody can be walled in', async () => {
  const { w } = await pair(); w.s.res.coin = 9999; for (let y = 14; y < 19; y++) for (let x = 20; x < 26; x++) w.build('objects', 'lamp', x, y);
  for (const p of w.s.people) assert.ok(w.ground.path(p.x, p.y, ...w.c.rule.map.gate)); assert.ok(w.ground.path(20, 14, ...w.c.rule.map.gate));
});
test('a save picks up exactly where it left off', async () => {
  const a = await newWorld(9); play(a, 6); const b = new World(a.c, JSON.parse(JSON.stringify(a.s))); play(a, 3); play(b, 3); assert.deepEqual(JSON.parse(JSON.stringify(b.s)), JSON.parse(JSON.stringify(a.s)));
});
test('a school left almost alone survives its first ten years', async () => {
  for (const seed of [1, 2, 3, 4]) { const w = await newWorld(seed); w.chooseGoal('kindling'); while (w.year < 11 && !w.s.over) { while (w.s.pending.length) w.answer(w.c.events[w.s.pending[0].event].choices.length - 1); w.step(.2); } assert.ok(!w.s.over, `seed ${seed}`); assert.ok(w.mood(w.s.people[0]) > 30, `seed ${seed}: ${w.mood(w.s.people[0])}`); }
});
test('a well-run school keeps discovering across generations, with sound numbers', async () => {
  const w = await newWorld(1); play(w, 80); const found = Object.values(w.s.topics).filter(t => t.finder).length; assert.ok(found >= 7, `${found} discoveries`); assert.ok(w.s.graves.length > 0);
  JSON.stringify(w.s, (k, v) => { if (typeof v === 'number') assert.ok(Number.isFinite(v), k); return v; }); for (const [r, n] of Object.entries(w.s.res)) assert.ok(n >= 0, r);
});
test('each level takes more training than the last', async () => {
  const { w } = await pair(); const h = w.c.rule.ranks.map((_, i) => w.hoursTo('mending', i)), steps = h.map((x, i) => x - (h[i - 1] || 0));
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1]);
  assert.ok(h[0] / 40 >= 1 && h[0] / 40 <= 2, 'basic takes a year or two'); assert.ok(h[3] / 40 > 10, 'mastery takes decades of ordinary study');
});
test('basic mending is enough to run the clinic, and a master heals far more', async () => {
  const { w, pupil } = await pair(), clinic = w.c.tasks.clinic, begin = () => BEHAVIOURS.work.begin(w, pupil, clinic).why;
  pupil.know.mending = 19; assert.match(begin(), /basic Mending/); pupil.know.mending = 20; assert.equal(begin(), undefined);
  const basic = workRate(w, pupil, clinic); pupil.know.mending = 80; assert.ok(workRate(w, pupil, clinic) > basic * 1.7);
});
test('nobody reaches mastery in the hut, however long they study', async () => {
  const { w, pupil } = await pair(); w.s.res.coin = 500; w.build('objects', 'desk', 20, 17); for (const k of ['morning', 'afternoon']) pupil.slots[k] = { task: 'study', topic: 'mending' };
  while (w.year < 30 && !w.s.over) { while (w.s.pending.length) w.answer(w.c.events[w.s.pending[0].event].choices.length - 1); w.step(.25); }
  assert.ok(pupil.peak.mending >= 40 && pupil.peak.mending < 80, String(pupil.peak.mending));
});
test('a version 1 save is converted once, and nobody loses a trade they had', async () => {
  const w = await newWorld(3), s = JSON.parse(JSON.stringify(w.s)); s.version = 1; const [a, b] = s.people;
  a.know = { mending: 62, letters: 98 }; a.peak = { mending: 62, letters: 98 }; b.know = { mending: 16 }; b.peak = { mending: 20 };
  const n = new World(w.c, s), at = p => p.know; assert.equal(n.s.version, 2); assert.equal(n.rankName(at(a).letters), 'Advanced'); assert.equal(n.rankName(at(a).mending), 'Intermediate'); assert.equal(n.rankName(at(b).mending), 'Basic');
  const again = new World(w.c, JSON.parse(JSON.stringify(n.s))); assert.deepEqual(again.s.people[0].know, n.s.people[0].know);
});
