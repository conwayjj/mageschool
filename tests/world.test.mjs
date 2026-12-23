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
  const basic = workRate(w, pupil, clinic).rate; pupil.know.mending = 80; assert.ok(workRate(w, pupil, clinic).rate > basic * 1.7);
});
test('nobody reaches mastery in the hut, however long they study', async () => {
  const { w, pupil } = await pair(); w.s.res.coin = 500; w.build('objects', 'desk', 20, 17); for (const k of ['morning', 'afternoon']) pupil.slots[k] = { task: 'study', topic: 'mending' };
  while (w.year < 30 && !w.s.over) { while (w.s.pending.length) w.answer(w.c.events[w.s.pending[0].event].choices.length - 1); w.step(.25); }
  assert.ok(pupil.peak.mending >= 40 && pupil.peak.mending < 80, String(pupil.peak.mending));
});
test('a version 1 save is converted once, and nobody loses a trade they had', async () => {
  const w = await newWorld(3), s = JSON.parse(JSON.stringify(w.s)); s.version = 1; const [a, b] = s.people;
  a.know = { mending: 62, letters: 98 }; a.peak = { mending: 62, letters: 98 }; b.know = { mending: 16 }; b.peak = { mending: 20 };
  const n = new World(w.c, s), at = p => p.know; assert.equal(n.s.version, 4); assert.equal(n.rankName(at(a).letters), 'Advanced'); assert.equal(n.rankName(at(a).mending), 'Intermediate'); assert.equal(n.rankName(at(b).mending), 'Basic');
  const again = new World(w.c, JSON.parse(JSON.stringify(n.s))); assert.deepEqual(again.s.people[0].know, n.s.people[0].know);
});

test('editing a role changes everyone who holds it, except hours they were given of their own', async () => {
  const { w, master, pupil } = await pair(), extra = w.addPerson('apprentice'); w.setRole(pupil, 'student'); w.setRole(extra, 'student'); w.setSlot(extra, 'evening', { task: 'forage' });
  w.editRole('student', { day: { morning: { task: 'write' }, afternoon: { task: 'study', topic: 'mending' }, evening: { task: 'study' } } });
  assert.equal(pupil.slots.morning.task, 'write'); assert.equal(pupil.slots.afternoon.topic, 'mending'); assert.equal(pupil.slots.evening.task, 'study'); assert.equal(extra.slots.morning.task, 'write'); assert.equal(extra.slots.evening.task, 'forage');
  assert.equal(master.slots.morning.task, 'clinic'); assert.equal(w.c.roles.student.day.morning.task, 'study', 'the pack is untouched');
  w.followRole(extra); assert.equal(extra.slots.evening.task, 'study'); w.dropRole('student'); assert.equal(pupil.slots.morning.task, 'study');
  const own = w.newRole('healer'); w.setRole(pupil, own.id); w.dropRole(own.id); assert.equal(pupil.role, 'apprentice');
});
test('tags follow their rule, dress people in order, and give way to personal choices', async () => {
  const { w, master, pupil } = await pair(), wearing = p => w.lookOf(p).wear.hat?.id;
  assert.equal(wearing(master), 'pointed-hat'); assert.equal(wearing(pupil), undefined); assert.equal(w.lookOf(pupil).robe, w.c.tags.students.look.robe);
  const cook = w.addPerson('cook'); assert.equal(wearing(cook), 'chefs-hat'); w.setRole(cook, 'gardener'); assert.equal(wearing(cook), 'soft-cap');
  const house = w.newTag('House Owl'); w.editTag(house.id, { look: { robe: '#112233', wear: { neck: { id: 'scarf' } } } }); w.giveTag(pupil, house.id); assert.equal(w.lookOf(pupil).robe, '#112233'); assert.equal(w.lookOf(pupil).wear.neck.id, 'scarf');
  while (w.tagList()[0].id !== house.id) w.shiftTag(house.id, -1); assert.equal(w.lookOf(pupil).robe, w.c.tags.students.look.robe);
  pupil.style = { robe: '#445566', wear: { neck: { id: 'none' } } }; assert.equal(w.lookOf(pupil).robe, '#445566'); assert.equal(w.lookOf(pupil).wear.neck.id, 'none');
  w.dropTag(house.id); assert.deepEqual(pupil.tags, []); w.dropTag('students'); assert.ok(!w.tag('students')); w.restoreTags(); assert.ok(w.tag('students'));
});
test('people keep the same bed every night, and an assigned bed is theirs alone', async () => {
  const { w, master, pupil } = await pair(), [a, b] = w.s.objects.filter(o => o.type === 'pallet'); w.s.goal = null; const nights = new Map();
  const live = days => { const end = w.s.t + days * 24; while (w.s.t < end) { w.s.pending = []; w.step(.1); for (const p of w.s.people) if (p.act?.at && p.act.task === 'sleep') nights.set(p, (nights.get(p) || new Set()).add(p.act.obj)); } };
  live(8); assert.equal(nights.get(master).size, 1); assert.equal(nights.get(pupil).size, 1); assert.notDeepEqual([...nights.get(master)], [...nights.get(pupil)]);
  const his = pupil.places.bed.id, other = his === a.id ? b.id : a.id; w.assign(pupil, 'bed', other); assert.equal(w.owners(other).length, 1); nights.clear(); live(8);
  assert.deepEqual([...nights.get(pupil)], [other]); assert.ok(!nights.get(master).has(other)); w.removeObject(w.object(other)); assert.equal(pupil.places.bed, undefined);
});
test('a borrowed desk is given back when its owner arrives', async () => {
  const { w, master, pupil } = await pair(); w.s.res.coin = 500; w.build('objects', 'desk', 20, 17); const d = w.s.objects.at(-1); w.s.t = 13;
  const sitAt = p => { p.needs = Object.fromEntries(Object.keys(p.needs).map(k => [k, 90])); w.setSlot(p, 'afternoon', { task: 'study', topic: 'letters' }); w.decide(p); };
  w.assign(master, 'desk', d.id); sitAt(pupil); assert.equal(pupil.act.obj, d.id, 'free to borrow'); sitAt(master); assert.equal(master.act.obj, d.id); assert.notEqual(pupil.act.obj, d.id);
});
test('renaming somebody keeps their books and discoveries theirs', async () => {
  const { w, master } = await pair(); w.discover('kindling', master); w.s.books.push({ topic: 'letters', author: master.name, quality: .4, before: [] }); w.rename(master, '  Morgan   Vale '); assert.equal(master.name, 'Morgan Vale'); assert.equal(w.book('letters').author, 'Morgan Vale'); assert.equal(w.s.topics.kindling.finder, 'Morgan Vale'); w.rename(master, '  '); assert.equal(master.name, 'Morgan Vale');
});
test('a version 2 save keeps every timetable as it was', async () => {
  const w = await newWorld(3), s = JSON.parse(JSON.stringify(w.s)); s.version = 2; delete s.roles; delete s.tags; for (const p of [...s.people, ...s.candidates]) delete p.slots.night; for (const p of [...s.people, ...s.candidates]) for (const k of ['own', 'tags', 'places', 'style']) delete p[k];
  s.people[1].slots.evening = { task: 'relax', topic: null }; const n = new World(w.c, s); assert.deepEqual(n.s.people[1].own, { evening: true }); assert.equal(n.s.people[1].slots.night.task, "sleep"); n.editRole('apprentice', { day: { ...w.c.roles.apprentice.day, evening: { task: 'forage' } } }); assert.equal(n.s.people[1].slots.evening.task, 'relax'); play(n, 1);
});
test('a building can be renamed, and an empty name puts the old one back', async () => {
  const { w } = await pair(), r = w.s.rooms[0], was = w.roomName(r); w.renameRoom(r, '  Owl   Tower '); assert.equal(w.roomName(r), 'Owl Tower'); assert.equal(new World(w.c, JSON.parse(JSON.stringify(w.s))).roomName(w.s.rooms[0]), 'Owl Tower'); w.renameRoom(r, ' '); assert.equal(w.roomName(r), was); assert.ok(!('name' in r));
});
test('only magic the school could start on is in sight, and each discovery reveals more', async () => {
  const { w, master } = await pair(), seen = () => Object.keys(w.c.topics).filter(t => w.inSight(t)).sort();
  assert.deepEqual(seen(), ['herblore', 'kindling', 'letters', 'mending', 'pedagogy']); w.s.goal = 'undying'; w.nearGoal(); assert.ok(seen().includes(w.s.goal), 'an old distant goal becomes the next step');
  w.discover('kindling', master); assert.ok(w.inSight('alchemy') && !w.inSight('transmutation'));
  while (Object.keys(w.c.topics).some(t => !w.found(t))) { const next = seen().find(t => !w.found(t)); assert.ok(next, 'there is always something to look into'); w.discover(next, master); }
});
test('teachers and students spend most of a lesson together, not on the way to it', async () => {
  const w = await newWorld(1); play(w, 30); let due = 0, kept = 0;
  const step = w.step.bind(w), kind = p => p.act?.at && w.c.tasks[p.act.task].kind;
  w.step = dt => { step(dt); if (!w.slot) return; for (const p of w.s.people) { if (w.c.tasks[p.slots[w.slot].task].kind === 'teach') { due++; if (kind(p) === 'teach') kept++; } } };
  play(w, 6); assert.ok(kept / due > 0.6, `teachers kept ${(kept / due * 100).toFixed(0)}% of their hours`);
});
test('the whole school sleeps through the night, and a night worker sleeps by day', async () => {
  const w = await newWorld(1); play(w, 20); let night = 0, all = 0;
  const step = w.step.bind(w); w.step = dt => { step(dt); const h = Math.floor(w.hour); if (h >= 23 || h < 5) { night++; if (w.allAsleep()) all++; } }; play(w, 3);
  assert.ok(all / night > 0.6, `everyone asleep for ${(all / night * 100).toFixed(0)}% of the night`);
  const p = w.scholars()[0]; w.setSlot(p, 'night', { task: 'study' }); w.setSlot(p, 'morning', { task: 'sleep' }); let studied = 0, slept = 0;
  for (let i = 0; i < 24 * 4 * 10; i++) { w.s.pending = []; step(.1); if (p.act?.at && w.slot === 'night' && p.act.task === 'study') studied++; if (p.act?.at && w.slot === 'morning' && p.act.task === 'sleep') slept++; }
  assert.ok(studied > 150 && slept > 100, `${studied} ${slept}`);
});
test('knowledge that suits a job makes it go faster, and the job teaches a little of it', async () => {
  const { w, master, pupil } = await pair(); w.discover('kindling', master); const rate = t => workRate(w, pupil, w.c.tasks[t]).rate;
  for (const [task, topic] of [['cook', 'kindling'], ['farm', 'herblore'], ['forage', 'herblore'], ['papermaking', 'letters'], ['clinic', 'herblore']]) { pupil.know = {}; const before = rate(task); pupil.know[topic] = 60; assert.ok(rate(task) > before * 1.1, task); }
  const { parts, rate: total } = workRate(w, pupil, w.c.tasks.cook); assert.ok(Math.abs(parts.reduce((a, x) => a * x.mult, 1) - total) < 1e-9);
  assert.ok(!workRate(w, pupil, w.c.tasks.farm).parts.some(x => /Weather/.test(x.label)), 'undiscovered magic is not given away');
  const g = w.addPerson('gardener'); g.know.herblore = g.peak.herblore = 5; for (let i = 0; i < 24 * 80 * 5; i++) { w.s.pending = []; w.s.res.produce = 99; g.needs = Object.fromEntries(Object.keys(g.needs).map(k => [k, 80])); w.step(.2); if (!w.s.people.includes(g)) break; }
  assert.ok(g.peak.herblore > 12 && g.peak.herblore <= w.c.rule.learning.jobCap + 1, String(g.peak.herblore));
});
