// The simulation. No drawing, no page code, and no content: every number and
// name comes from the content registry, so this file also runs under Node.
import { curve, clamp, makeRandom, SLOTS } from './util.js';
import { Ground } from './map.js';
import { check, applyEffects } from './effects.js';
import { migrate } from './migrate.js';
import { BEHAVIOURS } from './behaviours.js';
import { Roster } from './roster.js';

export { SLOTS };

export class World {
  constructor(content, state) {
    this.c = content; this.s = migrate(state, content); this.random = makeRandom(state);
    this.listeners = []; this.memo = new Map();
    this.ground = new Ground(this);
  }

  static create(content, scenarioId, seed = (Math.random() * 1e9) | 0) {
    const sc = content.scenarios[scenarioId], s = {
      version: 4, scenario: scenarioId, seed, t: sc.startHour ?? 6, nextId: 1, res: {}, renown: sc.renown || 0,
      people: [], rooms: [], objects: [], topics: {}, books: [], goal: sc.goal || null, log: [], graves: [], departed: [],
      candidates: [], pending: [], cooldown: {}, flags: {}, buffs: [], done: {}, roles: {}, tags: {}, orders: { ...sc.orders }, surplus: {}, over: null, won: false,
    };
    const w = new World(content, s);
    for (const r of Object.keys(content.resources)) s.res[r] = sc.resources[r] || 0;
    for (const id of Object.keys(content.topics)) s.topics[id] = { found: sc.known.includes(id), progress: 0, by: {} };
    for (const r of sc.rooms) s.rooms.push({ id: s.nextId++, type: r.type, x: r.at[0], y: r.at[1] });
    for (const o of sc.objects) s.objects.push({ id: s.nextId++, type: o.type, x: o.at[0], y: o.at[1] });
    w.changedMap();
    for (const p of sc.people) w.addPerson(p.template, p);
    w.newCandidates();
    w.say(sc.opening, 'history');
    return w;
  }

  // ---- time -------------------------------------------------------------
  get hour() { return this.s.t % 24; }
  get day() { return Math.floor(this.s.t / 24); }
  get daysPerYear() { return this.c.rule.time.seasons.length; }
  get year() { return Math.floor(this.day / this.daysPerYear) + 1; }
  get season() { return this.c.rule.time.seasons[this.day % this.daysPerYear]; }
  age(p) { return (this.s.t / 24 - p.born) / this.daysPerYear; }
  get slot() {
    const h = this.hour;
    return SLOTS.find(k => { const [a, b] = this.c.rule.time.slots[k]; return a < b ? h >= a && h < b : h >= a || h < b; }) || null;
  }

  step(dt) {
    if (this.s.over) return;
    const before = this.day;
    this.s.t += dt;
    for (const p of [...this.s.people]) this.live(p, dt);
    if (this.day !== before) this.newDay();
  }

  // ---- telling the player -----------------------------------------------
  say(text, kind = 'note', extra = {}) {
    this.s.log.push({ t: this.s.t, text, kind, ...extra });
    if (this.s.log.length > 600) { const i = this.s.log.findIndex(l => l.kind !== 'history'); this.s.log.splice(i < 0 ? 0 : i, 1); }
    for (const f of this.listeners) f({ text, kind, ...extra });
  }

  // ---- lookups ----------------------------------------------------------
  person(id) { return this.s.people.find(p => p.id === id); }
  object(id) { return this.s.objects.find(o => o.id === id); }
  scholars() { return this.s.people.filter(p => p.kind === 'scholar'); }
  found(topic) { return !!this.s.topics[topic]?.found; }
  know(p, topic) { return p.know[topic] || 0; }
  bestKnower(topic) { let b = null; for (const p of this.s.people) if (this.know(p, topic) > (b ? this.know(b, topic) : 0)) b = p; return b; }
  held(topic) { const b = this.bestKnower(topic); return !!b && this.know(b, topic) >= this.c.rule.learning.heldAt; }
  /** Discovered once, but in no living head and on no shelf. */
  lost(topic) { return this.found(topic) && !this.book(topic) && !((b => b && this.know(b, topic) >= 10)(this.bestKnower(topic))); }
  book(topic) { return this.s.books.find(b => b.topic === topic); }
  shelfSpace() { return this.s.objects.reduce((n, o) => n + (this.c.objects[o.type].holds || 0), 0); }
  available(def) { return !def.needsTopic || this.found(def.needsTopic); }
  changedMap() { this.ground.rebuild(); this.memo.clear(); }

  /** School-wide effects of topics somebody living still commands, plus temporary ones. */
  schoolMult(type, task) {
    let m = 1;
    for (const t of Object.values(this.c.topics)) for (const e of t.effects || [])
      if (e.type === type && (!e.task || e.task === task) && this.found(t.id) && this.held(t.id)) m *= e.mult;
    for (const b of this.s.buffs) if (b.type === type && (!b.task || b.task === task)) m *= b.mult;
    return m;
  }
  extraYears() {
    let y = 0;
    for (const t of Object.values(this.c.topics)) for (const e of t.effects || []) if (e.type === 'lifespan' && this.found(t.id) && this.held(t.id)) y += e.add;
    return y;
  }
  /** What a person's own mastery adds to a skill, e.g. the art of teaching. */
  skillBonus(p, task) {
    let b = 0;
    for (const t of Object.values(this.c.topics)) for (const e of t.effects || []) if (e.type === 'skill' && e.task === task) b += e.add * this.know(p, t.id) / 100;
    return b;
  }
  trait(p, key) { return p.traits.reduce((m, t) => m * (this.c.traits[t]?.mods?.[key] ?? 1), 1); }

  mood(p) {
    let sum = 0, n = 0;
    for (const [id, v] of Object.entries(p.needs)) { const w = this.c.needs[id].weight ?? 1; sum += v * w; n += w; }
    return n ? sum / n : 100;
  }
  spirit(p) { const r = this.c.rule.mood; return r.floor + r.range * this.mood(p) / 100; }

  /** Everything standing in a room that helps with a task. Two of the same thing count once. */
  surroundings(roomId, task, self) {
    const key = `${roomId}/${task}/${roomId < 0 ? self?.id : ''}`;
    let hit = this.memo.get(key);
    if (hit) return hit;
    const seen = new Map();
    for (const o of this.s.objects) {
      if (roomId < 0 ? o !== self : this.ground.roomAt(o.x, o.y) !== roomId) continue;
      const def = this.c.objects[o.type];
      for (const b of def.boosts || []) if (b.task === task && !seen.has(o.type)) seen.set(o.type, { label: def.name, add: b.add });
    }
    const parts = [...seen.values()];
    hit = { parts, mult: 1 + parts.reduce((n, p) => n + p.add, 0) };
    this.memo.set(key, hit);
    return hit;
  }

  roomHolds(roomId, tag) {
    const key = `tag/${roomId}/${tag}`;
    if (!this.memo.has(key)) this.memo.set(key, this.s.objects.some(o => this.c.objects[o.type].tags?.includes(tag) && this.ground.roomAt(o.x, o.y) === roomId));
    return this.memo.get(key);
  }

  usersOf(id) { let n = 0; for (const p of this.s.people) if (p.act?.obj === id) n++; return n; }

  /** The best free object with a tag, judged by its surroundings and the walk. */
  findObject(p, tag, task, bonus) {
    let best = null, score = -1e9;
    const rule = this.c.rule.places[tag], own = this.placeFor(p, tag), taken = new Map(), kept = new Map();
    for (const q of this.s.people) if (q !== p) for (const x of Object.values(q.places)) { taken.set(x.id, (taken.get(x.id) || 0) + 1); if (x.by === 'you') kept.set(x.id, (kept.get(x.id) || 0) + 1); }
    if (own?.by === 'you') { // a place the player chose: anyone borrowing it gets up
      const o = this.object(own.id), seats = this.c.objects[o.type].seats || 1;
      if (p.act?.obj !== o.id) for (const q of this.s.people) if (this.usersOf(o.id) >= seats && q !== p && q.act?.obj === o.id && !Object.values(q.places).some(x => x.id === o.id)) { q.act.left = 0; q.act.obj = null; }
      if (p.act?.obj === o.id || this.usersOf(o.id) < seats) return o;
    }
    for (const o of this.s.objects) {
      const def = this.c.objects[o.type];
      if (!def.tags?.includes(tag)) continue;
      const mine = p.act?.obj === o.id, spoken = own?.id !== o.id && (taken.get(o.id) || 0) >= (def.seats || 1);
      // Only the player's word shuts others out. A bed somebody merely settled into can be borrowed, so a shortage is shared.
      if (spoken && (kept.get(o.id) || 0) >= (def.seats || 1) && !this.c.rule.places[this.placeTag(o)]?.share) continue;
      if (!mine && this.usersOf(o.id) >= (def.seats || 1)) continue;
      const room = this.ground.roomAt(o.x, o.y);
      const sc = (def.quality || 0) + this.surroundings(room, task, o).mult * 2 + (bonus ? bonus(room, o) : 0)
        - (Math.abs(o.x - p.x) + Math.abs(o.y - p.y)) * 0.03 + (mine ? 0.3 : 0) + (own?.id === o.id ? 0.5 : 0) - (spoken ? 0.5 : 0);
      if (sc > score) { score = sc; best = o; }
    }
    if (rule?.keep && best && own?.by !== 'you' && !(taken.get(best.id) >= (this.c.objects[best.type].seats || 1))) p.places[tag] = { id: best.id, by: 'self' }; // people settle into a bed, and keep it
    return best;
  }

  // ---- the magic itself ---------------------------------------------------
  /** The next open question on the way to a goal: the first undiscovered topic whose foundations are all known. */
  frontier(goal = this.s.goal, seen = new Set()) {
    if (!goal || seen.has(goal)) return null;
    seen.add(goal);
    for (const r of this.c.topics[goal].requires || []) if (!this.found(r.topic) || this.lost(r.topic)) { const f = this.frontier(r.topic, seen); if (f) return f; }
    return this.found(goal) && !this.lost(goal) ? null : goal;
  }
  /** Nobody is up, so nothing will happen until somebody is. */
  allAsleep() { return this.s.people.length > 0 && this.s.people.every(p => p.act?.at && this.c.tasks[p.act.task].asleep); }
  /** Whether the school can see a topic: it has been discovered, or everything it rests on has. */
  inSight(topic) { return !this.c.rule.research.hideDistant || this.found(topic) || (this.c.topics[topic].requires || []).every(r => this.found(r.topic)); }
  /** A school from before distant magic was hidden may be aiming at something it can no longer see. */
  nearGoal() { if (this.s.goal && !this.inSight(this.s.goal)) this.s.goal = this.frontier(); }
  /** Lost magic is half remembered, so it is quicker to win back. */
  researchHours(topic) { return this.c.topics[topic].research * (this.found(topic) ? this.c.rule.research.rediscovery : 1); }
  missing(p, topic) { return (this.c.topics[topic].requires || []).filter(r => this.know(p, r.topic) < r.level); }

  /** Levels somebody must reach to work on a topic, following the chain of foundations down. */
  needed(topic, out = new Map(), scale = 1) {
    for (const r of this.c.topics[topic].requires || []) {
      const lv = r.level * scale;
      if (lv > (out.get(r.topic) || 0)) out.set(r.topic, lv);
      this.needed(r.topic, out, this.c.rule.learning.foundation);
    }
    return out;
  }
  canLearn(p, topic) {
    const def = this.c.topics[topic];
    if (!this.found(topic)) return false;
    if ((def.requires || []).some(r => this.know(p, r.topic) < r.level * this.c.rule.learning.foundation)) return false;
    if (def.common || this.know(p, topic) > 0 || this.book(topic)) return true;
    const b = this.bestKnower(topic);
    return !!b && b !== p && this.know(b, topic) >= 10;
  }

  discover(topic, finisher) {
    const st = this.s.topics[topic], def = this.c.topics[topic], again = st.found, r = this.c.rule.research;
    const total = Object.values(st.by).reduce((a, b) => a + b, 0) || 1;
    const team = this.s.people.filter(p => p === finisher || (st.by[p.id] || 0) / total >= r.creditShare);
    st.found = true; st.progress = 0; st.by = {}; st.year = this.year; st.finder = finisher.name;
    for (const p of team) {
      p.know[topic] = Math.max(this.know(p, topic), p === finisher ? r.finderMastery : r.helperMastery);
      p.peak[topic] = Math.max(p.peak[topic] || 0, p.know[topic]); p.fresh[topic] = this.s.t;
      p.deeds.push(`${again ? 'Recovered' : 'Discovered'} ${def.name}`);
    }
    if (!again) this.s.renown += def.renown ?? def.tier * 10;
    this.memo.clear();
    this.say(`${finisher.name} has ${again ? 'recovered' : 'discovered'} ${def.name}.`, 'history', { topic, big: true, by: team.map(p => p.name) });
    if (def.wins && !this.s.won) { this.s.won = true; this.say(def.ending, 'history', { victory: true }); }
    if (this.s.goal === topic) this.s.goal = null;
  }

  // ---- people -------------------------------------------------------------
  makePerson(template, over = {}) {
    const R = this.random, tp = this.c.people[template], names = this.c.rule.names, looks = this.c.rule.looks;
    const pool = names.first.filter(n => !this.s.people.some(p => p.name.startsWith(n + ' ')) && !this.s.candidates.some(p => p.name.startsWith(n + ' ')));
    const age = over.age ?? R.range(...tp.age);
    const p = {
      id: 0, template, kind: tp.kind, title: tp.name, name: over.name || `${R.pick(pool.length ? pool : names.first)} ${R.pick(names.last)}`,
      born: this.s.t / 24 - age * this.daysPerYear, lifespan: 0,
      talent: over.talent ?? clamp((tp.talent[0] + tp.talent[1]) / 2 + R.normal() * (tp.talent[1] - tp.talent[0]) / 4 + Math.min(0.12, this.s.renown / 1500), 0.6, 1.6),
      traits: over.traits || [], loves: over.loves || [], know: {}, peak: {}, fresh: {}, needs: {}, role: null, slots: {}, own: {}, tags: [], places: {}, style: over.style || {},
      wage: tp.wage || 0, look: over.look || { robe: R.pick(looks.robes), skin: R.pick(looks.skins), hair: R.pick(looks.hairs) },
      x: 0, y: 0, path: [], move: 0, act: null, low: 0, draft: null, deeds: [], joined: this.year, why: '',
    };
    if (!over.traits) { const all = Object.values(this.c.traits).filter(t => !t.kinds || t.kinds.includes(tp.kind)); const t = R.pick(all); p.traits.push(t.id); if (R() < 0.35) { const u = R.pick(all); if (u !== t && !(u.not || []).includes(t.id) && !(t.not || []).includes(u.id)) p.traits.push(u.id); } }
    if (!over.loves && tp.kind === 'scholar') p.loves.push(R.pick([...new Set(Object.values(this.c.topics).map(t => t.field))]));
    const L = this.c.rule.life;
    p.lifespan = over.lifespan ?? Math.max(age + 4, L.span + R.normal() * L.spread) + p.traits.reduce((n, t) => n + (this.c.traits[t]?.years || 0), 0);
    for (const [k, v] of Object.entries({ ...tp.knows, ...over.knows })) if (this.found(k)) { p.know[k] = p.peak[k] = Array.isArray(v) ? R.range(...v) : v; }
    for (const n of Object.values(this.c.needs)) if (!n.kinds || n.kinds.includes(p.kind)) p.needs[n.id] = 75;
    this.setRole(p, over.role || tp.role);
    return p;
  }
  addPerson(template, over = {}) { return this.welcome(this.makePerson(template, over), over.at); }
  welcome(p, at) {
    p.id = this.s.nextId++; [p.x, p.y] = at || this.c.rule.map.gate; p.path = []; p.act = null; p.joined = this.year;
    this.s.people.push(p); return p;
  }

  /** Titles are earned: by age, and by how many topics someone has mastered. */
  titleOf(p) {
    if (p.kind !== 'scholar') return p.title;
    const a = this.age(p), n = level => Object.values(p.peak).filter(v => v >= level).length;
    return (this.c.rule.titles || []).find(t => a >= t.minAge && n(t.level) >= t.topics)?.name || p.title;
  }
  expectedAge() { return this.c.rule.life.span + this.extraYears(); }
  yearsLeft(p) { return p.lifespan + this.extraYears() - this.age(p); }
  frail(p) { return this.yearsLeft(p) < this.c.rule.life.frailYears; }

  die(p) {
    const s = this.s, age = Math.floor(this.age(p));
    s.people.splice(s.people.indexOf(p), 1);
    let lostWork = 0;
    for (const [id, st] of Object.entries(s.topics)) if (st.by[p.id]) {
      const gone = Math.min(st.progress, st.by[p.id] * (1 - this.keptNotes()));
      st.progress -= gone; st.by[p.id] = 0; if (gone / this.researchHours(id) > 0.03) lostWork = gone;
    }
    const g = this.c.rule.map.graveyard, n = s.graves.length;
    s.graves.push({ x: g.x + (n % g.columns) * 2, y: g.y + Math.floor(n / g.columns) % g.rows * 2, name: p.name, age, year: this.year, deeds: p.deeds.slice(0, 12), kind: p.kind });
    this.memo.clear();
    const lost = Object.keys(p.know).filter(t => this.lost(t));
    this.say(`${p.name} has died, aged ${age}.${p.deeds.length ? ` Remembered for this: ${p.deeds.at(-1).toLowerCase()}.` : ''}`, 'history', { death: true, big: true, lost, lostWork });
    for (const t of lost) this.say(`${this.c.topics[t].name} died with ${p.name}. No one else knew it, and it was never written down.`, 'history', { lost: t });
    if (!this.scholars().length) { s.over = { year: this.year }; this.say('The last scholar is gone, and the school stands empty.', 'history', { over: true }); }
  }
  keptNotes() { let k = this.c.rule.research.notesKept; const seen = new Set(); for (const o of this.s.objects) { const d = this.c.objects[o.type]; if (d.keepsNotes && !seen.has(o.type)) { seen.add(o.type); k += d.keepsNotes; } } return Math.min(1, k); }

  leave(p, why) {
    this.s.people.splice(this.s.people.indexOf(p), 1); this.memo.clear();
    this.s.departed.push({ name: p.name, year: this.year });
    this.say(`${p.name} has left the school. ${why}`, 'history');
    if (!this.scholars().length) { this.s.over = { year: this.year }; this.say('No scholar remains, and the school stands empty.', 'history', { over: true }); }
  }

  // ---- one person, one moment ---------------------------------------------
  live(p, dt) {
    const asleep = p.act?.at && this.c.tasks[p.act.task].asleep;
    for (const id in p.needs) {
      const n = this.c.needs[id];
      p.needs[id] = clamp(p.needs[id] - n.drain * dt * (asleep ? n.asleep ?? 1 : 1) * this.trait(p, 'drain.' + id), 0, 100);
    }
    if (!p.act || p.act.left <= 0 || p.act.slot !== this.slot) this.decide(p);
    if (p.path.length) {
      const L = this.c.rule.life; p.move += dt * (p.act && this.c.tasks[p.act.task].need ? L.hurry : L.walk); // nobody dawdles on the way to bed or supper
      while (p.move >= 1 && p.path.length) { [p.x, p.y] = p.path.shift(); p.move--; }
      if (p.path.length) { if (!p.act || !this.c.tasks[p.act.task].wander || p.act.obj) return; }
      else p.move = 0;
    }
    if (!p.act) return;
    p.act.at = true; p.act.left -= dt;
    BEHAVIOURS[this.c.tasks[p.act.task].kind].run(this, p, this.c.tasks[p.act.task], dt);
  }

  decide(p) {
    const slot = this.slot, order = [], resting = !!slot && !!this.c.tasks[p.slots[slot].task]?.asleep;
    // In hours set aside for sleep people stay in bed. The well rested get up a little early, in time for breakfast.
    const T = this.c.rule.time, rising = resting && (T.slots[slot][1] - this.hour + 24) % 24 <= T.rise;
    p.why = '';
    // The body speaks first, then the timetable, then rest.
    for (const t of Object.values(this.c.tasks)) {
      if (t.kind !== 'need') continue;
      const v = p.needs[t.need];
      if (v === undefined) continue;
      const doing = p.act?.task === t.id, until = t.until ?? 95;
      if (v < t.urgent) order.push([v - 100, { task: t.id }]);
      else if (t.asleep) { if (resting ? v < until || !rising : doing && v < 60) order.push([-20, { task: t.id }]); }
      else if (t.serves) { if (v < t.below) order.push([-10, { task: t.id }]); }
      else if (!resting && (v < t.below || (doing && v < until))) order.push([v, { task: t.id }]);
    }
    order.sort((a, b) => a[0] - b[0]);
    const plans = order.map(o => o[1]);
    if (slot && !resting) plans.push(p.slots[slot]);
    plans.push({ task: this.c.rule.life.idle });
    let first = true;
    for (const plan of plans) {
      const task = this.c.tasks[plan.task]; if (!task) continue;
      const got = this.available(task) ? BEHAVIOURS[task.kind].begin(this, p, task, plan) : { why: `Needs ${this.c.topics[task.needsTopic].name}` };
      if (!got.why) {
        const path = this.ground.path(p.x, p.y, ...got.to);
        if (path) { p.act = { task: task.id, left: got.left ?? 2, slot, obj: got.obj ?? null, topic: got.topic ?? null, room: this.ground.roomAt(...got.to), at: false }; p.path = path; if (!path.length) p.move = 0; return; }
        got.why = 'Cannot find a way there';
      }
      if (task.otherwise && !plans.some(q => q.task === task.otherwise)) plans.splice(plans.indexOf(plan) + 1, 0, { task: task.otherwise });
      if (first || plan === p.slots[slot]) p.why ||= `${task.name}: ${got.why}`;
      first = false;
    }
    p.act = null; p.path = [];
  }

  touch(p, topic) { p.fresh[topic] = this.s.t; }
  /** The level a score has reached, as a place in rule.ranks. -1 is a beginner. */
  rank(points) { let i = -1; for (const r of this.c.rule.ranks) if (points >= r.at) i++; return i; }
  rankName(points) { return this.c.rule.ranks[this.rank(points)]?.name || 'Beginner'; }
  /** Points gained per hour of ordinary study: each level takes more training than the one before. */
  pointsPerHour(topic, points) {
    const R = this.c.rule.ranks, i = Math.min(R.length - 1, this.rank(points) + 1);
    return (R[i].at - (R[i - 1]?.at || 0)) / (this.c.topics[topic].depth * R[i].effort);
  }
  /** Hours of ordinary study from nothing to a level. */
  hoursTo(topic, rank) { return this.c.rule.ranks.slice(0, rank + 1).reduce((n, r) => n + r.effort, 0) * this.c.topics[topic].depth; }

  /** Learning, measured in hours of ordinary study. */
  learn(p, topic, hours) {
    const before = this.rank(p.peak[topic] || 0);
    p.know[topic] = clamp(this.know(p, topic) + hours * this.pointsPerHour(topic, this.know(p, topic)), 0, this.c.rule.learning.max);
    if (p.know[topic] > (p.peak[topic] || 0)) p.peak[topic] = p.know[topic];
    this.touch(p, topic);
    const now = this.rank(p.peak[topic] || 0);
    if (now > before) this.rise(p, topic, now);
  }
  rise(p, topic, rank) {
    const R = this.c.rule.ranks, name = this.c.topics[topic].name;
    if (rank >= R.length - 2) {
      const what = rank === R.length - 1 ? `transcended ${name}` : `become a master of ${name}`;
      p.deeds.push(what[0].toUpperCase() + what.slice(1)); this.s.renown += rank === R.length - 1 ? 15 : 3;
      this.say(`${p.name} has ${what}.`, 'history', { rank });
    } else if (this.scholars().length <= 4 || rank === R.length - 3) this.say(`${p.name} has reached the ${R[rank].name.toLowerCase()} level in ${name}.`);
    this.checkMilestones();
  }

  // ---- stores -------------------------------------------------------------
  canPay(cost) { return Object.entries(cost || {}).every(([r, n]) => this.s.res[r] >= n); }
  pay(cost, sign = -1) { for (const [r, n] of Object.entries(cost || {})) this.s.res[r] = Math.max(0, this.s.res[r] + sign * n); }
  buy(res, n) { const d = this.c.resources[res], coin = this.c.rule.money, cost = d.buy * n; if (!d.buy || this.s.res[coin] < cost) return false; this.s.res[coin] -= cost; this.s.res[res] += n; return true; }
  sell(res, n) { const d = this.c.resources[res]; n = Math.min(n, Math.floor(this.s.res[res])); if (!d.sell || n <= 0) return false; this.s.res[res] -= n; this.s.res[this.c.rule.money] += d.sell * n; return true; }

  // ---- building -----------------------------------------------------------
  build(kind, type, x, y) {
    const def = this.c[kind][type];
    const why = !this.available(def) ? `Needs ${this.c.topics[def.needsTopic].name}` : !this.canPay(def.cost) ? 'You cannot afford this yet' : this.ground.whyNot(kind, type, x, y);
    if (why) return why;
    this.pay(def.cost);
    this.s[kind].push({ id: this.s.nextId++, type, x, y });
    this.changedMap(); this.checkMilestones();
    return null;
  }
  moveObject(o, x, y) {
    const i = this.s.objects.indexOf(o); this.s.objects.splice(i, 1);
    const why = this.ground.whyNot('objects', o.type, x, y);
    if (!why) { o.x = x; o.y = y; }
    this.s.objects.splice(i, 0, o); this.changedMap(); this.wake(o.id);
    return why;
  }
  wake(objId) { for (const p of this.s.people) if (p.act?.obj === objId) p.act.left = 0, p.act.obj = null; }
  refund(def) { return Object.fromEntries(Object.entries(def.cost || {}).map(([r, n]) => [r, Math.floor(n * this.c.rule.refund)])); }
  removeObject(o) {
    this.pay(this.refund(this.c.objects[o.type]), 1); this.s.objects.splice(this.s.objects.indexOf(o), 1);
    this.wake(o.id); for (const p of this.s.people) this.vacate(p, o.id); this.changedMap();
  }
  removeRoom(r) {
    if (this.s.objects.some(o => this.ground.roomAt(o.x, o.y) === r.id)) return 'Empty the building first';
    if (this.s.rooms.length === 1) return 'The school needs a roof';
    this.pay(this.refund(this.c.rooms[r.type]), 1); this.s.rooms.splice(this.s.rooms.indexOf(r), 1); this.changedMap(); return null;
  }

  // ---- each morning ---------------------------------------------------------
  newDay() {
    const s = this.s, R = this.random, coin = this.c.rule.money;
    this.memo.clear();
    s.buffs = s.buffs.filter(b => b.until > s.t);
    const D = this.c.rule.decay;
    for (const p of [...s.people]) {
      const f = D.perDay * curve(D.byAge, this.age(p)) * this.trait(p, 'forget');
      for (const t in p.know) if (s.t - (p.fresh[t] ?? -1e9) > D.graceDays * 24)
        p.know[t] = Math.max((p.peak[t] || 0) * D.floor, p.know[t] - f * (0.5 + p.know[t] / 100) / Math.sqrt(this.c.rule.ranks[Math.max(0, this.rank(p.know[t]))].effort));
      if (p.needs.food !== undefined && p.needs.food <= 1) p.lifespan -= this.c.rule.life.starving;
      if (this.yearsLeft(p) <= 0) { this.die(p); continue; }
      if (!p.warned && this.frail(p)) { p.warned = true; this.say(`${p.name} is growing frail. What they know should be taught or written down soon.`, 'warn', { person: p.id }); }
      p.low = !this.c.people[p.template].loyal && this.mood(p) < this.c.rule.mood.leaveBelow ? p.low + 1 : 0;
      if (p.low === 2) this.say(`${p.name} is miserable, and is thinking of leaving.`, 'warn', { person: p.id });
      if (p.low >= this.c.rule.mood.leaveAfterDays && this.scholars().length > (p.kind === 'scholar' ? 1 : 0)) this.leave(p, 'Life here had become too hard.');
    }
    if (s.over) return;
    // Bills, then standing orders.
    let bill = 0;
    for (const p of s.people) bill += p.wage;
    for (const o of [...s.rooms.map(r => this.c.rooms[r.type]), ...s.objects.map(o => this.c.objects[o.type])]) bill += o.upkeep?.[coin] || 0;
    if (s.res[coin] < bill) {
      s.res[coin] = 0; s.unpaid = (s.unpaid || 0) + 1;
      this.say('There was not enough coin for wages and upkeep.', 'warn');
      if (s.unpaid >= 3) { const h = s.people.find(p => p.wage); if (h) this.leave(h, 'Nobody had paid them.'); }
    } else { s.res[coin] -= bill; s.unpaid = 0; }
    s.bill = bill;
    for (const [r, n] of Object.entries(s.orders)) { const d = this.c.resources[r], want = Math.min(Math.ceil(n - s.res[r]), Math.floor(s.res[coin] / (d.buy || 1e9))); if (n && want > 0) this.buy(r, want); }
    for (const [r, n] of Object.entries(s.surplus)) if (n != null && s.res[r] > n) this.sell(r, Math.floor(s.res[r] - n));
    if (this.day % this.daysPerYear === 0) this.newCandidates();
    // Chance.
    const E = this.c.rule.events;
    if (!s.pending.length && this.day >= E.quietDays && R() < E.perDay) {
      const pool = Object.values(this.c.events).filter(e => (s.cooldown[e.id] ?? -1) < this.day && check(this, e.when) && (!e.subject || this.subject(e)));
      let n = R() * pool.reduce((a, e) => a + (e.weight || 1), 0);
      const e = pool.find(e => (n -= e.weight || 1) <= 0);
      if (e) this.fire(e);
    }
    this.checkMilestones();
  }

  subject(e) {
    const ok = this.s.people.filter(p => (!e.subject.kind || p.kind === e.subject.kind) && (!e.subject.minAge || this.age(p) >= e.subject.minAge) && (!e.subject.maxAge || this.age(p) <= e.subject.maxAge));
    return ok.length ? this.random.pick(ok) : null;
  }
  fire(e) {
    const who = e.subject ? this.subject(e) : null;
    this.s.cooldown[e.id] = e.once ? 1e9 : this.day + (e.cooldownYears || 3) * this.daysPerYear;
    const text = e.text.replaceAll('{name}', who?.name || '');
    if (e.choices) { this.s.pending.push({ event: e.id, text, who: who?.id }); for (const f of this.listeners) f({ kind: 'event' }); }
    else { applyEffects(this, e.effects, who); this.say(text, e.tone || 'note', { title: e.name }); }
  }
  /** The player's answer to the first waiting event. */
  answer(i) {
    const q = this.s.pending[0], e = this.c.events[q.event], ch = e.choices[i], who = this.person(q.who);
    if (ch.cost && !this.canPay(ch.cost)) return null;
    this.s.pending.shift(); this.pay(ch.cost);
    applyEffects(this, ch.effects, who);
    let result = ch.result || '';
    if (ch.gamble) { const win = this.random() < ch.gamble.chance; applyEffects(this, win ? ch.gamble.win : ch.gamble.lose, who); result = win ? ch.gamble.winText : ch.gamble.loseText; }
    result = result.replaceAll('{name}', who?.name || '');
    if (result) this.say(result, 'note', { title: e.name });
    return result;
  }

  checkMilestones() {
    for (const m of this.milestones()) if (!this.s.done[m.id] && check(this, m.when)) {
      this.s.done[m.id] = this.year; applyEffects(this, m.effects, null);
      this.say(`${m.name}. ${m.praise || ''}`.trim(), 'milestone', { milestone: m.id });
    }
  }
  milestones() { return Object.values(this.c.milestones).sort((a, b) => a.order - b.order); }

  // ---- newcomers ------------------------------------------------------------
  newCandidates() {
    this.s.candidates = [];
    const pool = Object.values(this.c.people).filter(t => !t.special && check(this, t.when));
    for (const t of pool) for (let i = 0; i < (t.perYear || 1); i++) { const p = this.makePerson(t.id); p.id = this.s.nextId++; this.s.candidates.push(p); }
  }
  recruit(id) {
    const i = this.s.candidates.findIndex(p => p.id === id), p = this.s.candidates[i], t = p && this.c.people[p.template];
    if (!p || !this.canPay(t.cost)) return null;
    this.pay(t.cost); this.s.candidates.splice(i, 1); this.welcome(p);
    this.say(`${p.name} has joined the school${p.kind === 'scholar' ? ` as ${/^[aeiou]/i.test(t.name) ? 'an' : 'a'} ${t.name.toLowerCase()}` : ''}.`, 'history');
    this.checkMilestones();
    return p;
  }
  chooseGoal(topic) { this.s.goal = topic; for (const p of this.s.people) if (p.act) p.act.left = Math.min(p.act.left, 0.2); this.checkMilestones(); }
}
Object.assign(World.prototype, Roster);
