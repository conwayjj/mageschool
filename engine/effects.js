// The small vocabulary that events, milestones and scenarios are written in.
// Add an entry here and every pack can use it.
const range = (v, r) => (r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max);

export const CONDITIONS = {
  year: (w, r) => range(w.year, r),
  renown: (w, r) => range(w.s.renown, r),
  people: (w, r) => range(w.s.people.length, r),
  scholars: (w, r) => range(w.scholars().length, r),
  staff: (w, r) => range(w.s.people.length - w.scholars().length, r),
  books: (w, r) => range(w.s.books.length, r),
  deaths: (w, r) => range(w.s.graves.length, r),
  rooms: (w, r) => range(w.s.rooms.length, r),
  discoveries: (w, r) => range(Object.values(w.s.topics).filter(t => t.finder).length, r),
  resources: (w, r) => Object.entries(r).every(([k, v]) => range(w.s.res[k], v)),
  objects: (w, r) => Object.entries(r).every(([k, v]) => w.s.objects.filter(o => o.type === k).length >= v),
  tags: (w, r) => Object.entries(r).every(([k, v]) => w.s.objects.filter(o => w.c.objects[o.type].tags?.includes(k)).length >= v),
  found: (w, r) => [].concat(r).every(t => w.found(t)),
  notFound: (w, r) => [].concat(r).every(t => !w.found(t)),
  hasGoal: (w, r) => !!w.s.goal === r,
  mastery: (w, r) => w.s.people.filter(p => (p.know[r.topic] || 0) >= r.level).length >= (r.people || 1),
  season: (w, r) => [].concat(r).includes(w.season.id),
  flag: (w, r) => !!w.s.flags[r],
  notFlag: (w, r) => !w.s.flags[r],
};
export function check(w, when) {
  return Object.entries(when || {}).every(([k, v]) => { if (!CONDITIONS[k]) throw new Error(`Unknown condition "${k}"`); return CONDITIONS[k](w, v); });
}

const targets = (w, e, who) => e.to === 'subject' ? (who ? [who] : []) : e.to === 'scholars' ? w.scholars() : [...w.s.people];
export const EFFECTS = {
  give: (w, e) => { w.s.res[e.res] = Math.max(0, w.s.res[e.res] + e.amount); },
  renown: (w, e) => { w.s.renown = Math.max(0, w.s.renown + e.amount); },
  need: (w, e, who) => { for (const p of targets(w, e, who)) if (p.needs[e.need] !== undefined) p.needs[e.need] = Math.max(0, Math.min(100, p.needs[e.need] + e.amount)); },
  learn: (w, e, who) => { for (const p of targets(w, e, who)) if (w.found(e.topic)) w.learn(p, e.topic, e.amount); },
  years: (w, e, who) => { for (const p of targets(w, e, who)) p.lifespan += e.amount; },
  buff: (w, e) => { w.s.buffs.push({ type: 'yield', task: e.task, mult: e.mult, until: w.s.t + e.days * 24, label: e.label }); },
  // Hours of progress on the open question. Never enough to finish it alone.
  insight: (w, e) => { const t = w.frontier(); if (t) w.s.topics[t].progress = Math.max(0, Math.min(w.researchHours(t) * 0.95, w.s.topics[t].progress + e.hours)); },
  book: (w, e) => { if (!w.s.books.some(b => b.title === e.title)) w.s.books.push({ topic: null, title: e.title, author: e.author || 'unknown', quality: 0.5, year: w.year, editions: 1 }); },
  join: (w, e) => { const p = w.addPerson(e.template, e.person || {}); w.say(`${p.name} has joined the school.`, 'history'); },
  leave: (w, e, who) => { if (who && w.scholars().length > 1) w.leave(who, e.text || ''); },
  flag: (w, e) => { w.s.flags[e.name] = e.value ?? true; },
};
export function applyEffects(w, list, who) {
  for (const e of list || []) { if (!EFFECTS[e.type]) throw new Error(`Unknown effect "${e.type}"`); EFFECTS[e.type](w, e, who); }
}
