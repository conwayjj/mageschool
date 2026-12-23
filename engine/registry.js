import { CONDITIONS, EFFECTS } from './effects.js';

// Loads content packs. The engine knows the KINDS of content below and nothing
// about any particular bed, spell or event: those all live in packs/.
export const KINDS = ['rules', 'resources', 'needs', 'topics', 'objects', 'rooms', 'tasks',
  'roles', 'traits', 'events', 'milestones', 'scenarios', 'people', 'tags', 'wear'];

const clone = o => JSON.parse(JSON.stringify(o));

function merge(base, over) {
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) merge(base[k], v);
    else base[k] = v;
  }
  return base;
}

/**
 * @param read  async path => parsed JSON (fetch in the browser, fs in tests)
 * @param packIds  packs in load order. Later packs win.
 */
export async function loadContent(read, packIds, root = 'packs') {
  const c = { packs: [], sprites: {}, problems: [] };
  for (const k of KINDS) c[k] = {};
  for (const packId of packIds) {
    const [info, index] = await Promise.all([read(`${root}/${packId}/pack.json`), read(`${root}/${packId}/index.json`)]);
    c.packs.push({ ...info, id: packId });
    for (const f of index.sprites || []) c.sprites[f.replace(/\.png$/, '')] = `${root}/${packId}/sprites/${f}`;
    const jobs = [];
    for (const kind of KINDS) for (const f of index[kind] || [])
      jobs.push(read(`${root}/${packId}/${kind}/${f}`).then(data => ({ kind, f, data }),
        e => { c.problems.push(`${packId}/${kind}/${f}: ${e.message}`); return null; }));
    for (const j of await Promise.all(jobs)) {
      if (!j) continue;
      const id = j.data.id || j.f.replace(/\.json$/, '');
      if (j.data.remove) { delete c[j.kind][id]; continue; }
      const file = `${packId}/${j.kind}/${j.f}`;
      if (j.data.patch) {
        if (!c[j.kind][id]) { c.problems.push(`${file}: patches "${id}", which no earlier pack defines`); continue; }
        const d = clone(j.data); delete d.patch;
        merge(c[j.kind][id], d);
      } else c[j.kind][id] = { ...clone(j.data), id, file };
    }
  }
  c.rule = {};
  for (const r of Object.values(c.rules)) merge(c.rule, clone(r));
  delete c.rule.id; delete c.rule.file;
  // A role that says nothing about part of the day rests then.
  for (const r of Object.values(c.roles)) for (const k of Object.keys(c.rule.time?.slots || {})) r.day[k] ||= { task: c.rule.time.resting };
  resolveLevels(c);
  c.problems.push(...validate(c));
  return c;
}

/** Content names knowledge levels ("basic", "advanced"); the engine counts in points. Plain numbers work too. */
function resolveLevels(c) {
  const ranks = c.rule.ranks || [];
  const at = (file, v) => {
    if (typeof v !== 'string') return v;
    const r = ranks.find(r => r.id === v); if (r) return r.at;
    c.problems.push(`${file}: unknown level "${v}" (choose from ${ranks.map(r => r.id).join(', ')})`); return 0;
  };
  const put = (file, o, k) => { if (o && k in o) o[k] = at(file, o[k]); };
  for (const t of Object.values(c.topics)) for (const r of t.requires || []) put(t.file, r, 'level');
  for (const t of Object.values(c.tasks)) put(t.file, t.skill, 'min');
  for (const e of [...Object.values(c.events), ...Object.values(c.milestones), ...Object.values(c.people)]) put(e.file, e.when?.mastery, 'level');
  for (const p of [...Object.values(c.people), ...Object.values(c.scenarios).flatMap(s => s.people.map(p => ({ ...p, file: s.file })))]) for (const k of Object.keys(p.knows || {})) p.knows[k] = Array.isArray(p.knows[k]) ? p.knows[k].map(v => at(p.file, v)) : at(p.file, p.knows[k]);
  for (const [o, ks] of [[c.rule.learning, ['heldAt', 'practiceCap']], [c.rule.teaching, ['masteryNeeded']], [c.rule.research, ['finderMastery', 'helperMastery']], [c.rule.books, ['masteryNeeded']], ...(c.rule.titles || []).map(t => [t, ['level']])]) for (const k of ks) put('rules', o, k);
}

/** Cross-checks every reference so a typo in a mod is reported by file name. */
export function validate(c) {
  const out = [];
  const need = (file, kind, id) => { if (id != null && !c[kind][id]) out.push(`${file}: unknown ${kind.replace(/s$/, '')} "${id}"`); };
  const sprite = (file, s) => { if (s && !c.sprites[s]) out.push(`${file}: missing sprite "${s}.png"`); };
  const bag = (file, b) => { for (const r of Object.keys(b || {})) need(file, 'resources', r); };
  const tags = new Set(Object.values(c.objects).flatMap(o => o.tags || []));
  const tag = (file, t) => { if (t && !tags.has(t)) out.push(`${file}: no object has the tag "${t}"`); };
  const conditions = (file, when) => { for (const k of Object.keys(when || {})) if (!CONDITIONS[k]) out.push(`${file}: unknown condition "${k}" (choose from ${Object.keys(CONDITIONS).join(', ')})`); };
  for (const p of Object.values(c.people)) { need(p.file, 'roles', p.role); bag(p.file, p.cost); conditions(p.file, p.when); for (const t of Object.keys(p.knows || {})) need(p.file, 'topics', t); }
  for (const t of Object.values(c.topics)) {
    for (const r of t.requires || []) need(t.file, 'topics', r.topic);
    tag(t.file, t.lab);
    if (!(t.depth > 0)) out.push(`${t.file}: "depth" must be a number of study hours above 0`);
  }
  for (const o of [...Object.values(c.objects), ...Object.values(c.rooms)]) {
    bag(o.file, o.cost); bag(o.file, o.upkeep); need(o.file, 'topics', o.needsTopic); sprite(o.file, o.sprite);
    if (!(o.size?.length === 2)) out.push(`${o.file}: "size" must be [width, height] in tiles`);
    for (const n of Object.keys(o.provides || {})) need(o.file, 'needs', n);
    for (const b of o.boosts || []) need(o.file, 'tasks', b.task);
  }
  for (const t of Object.values(c.tasks)) {
    bag(t.file, t.gives); bag(t.file, t.uses); need(t.file, 'topics', t.skill?.topic); need(t.file, 'needs', t.need);
    tag(t.file, t.at); sprite(t.file, t.icon);
  }
  for (const t of Object.values(c.tasks)) for (const h of t.helps || []) need(t.file, 'topics', h.topic);
  for (const r of Object.values(c.roles)) for (const s of Object.values(r.day)) need(r.file, 'tasks', s.task);
  for (const r of [...Object.values(c.resources), ...Object.values(c.needs)]) sprite(r.file, r.icon);
  for (const e of [...Object.values(c.events), ...Object.values(c.milestones)]) {
    const effects = [...(e.effects || []), ...(e.choices || []).flatMap(x => [...(x.effects || []), ...(x.gamble?.win || []), ...(x.gamble?.lose || [])])];
    for (const f of effects) {
      need(e.file, 'resources', f.res); need(e.file, 'topics', f.topic); need(e.file, 'tasks', f.task); need(e.file, 'needs', f.need); need(e.file, 'people', f.template);
      if (!EFFECTS[f.type]) out.push(`${e.file}: unknown effect "${f.type}" (choose from ${Object.keys(EFFECTS).join(', ')})`);
    }
    for (const x of e.choices || []) bag(e.file, x.cost);
    conditions(e.file, e.when);
  }
  for (const s of Object.values(c.scenarios)) {
    for (const o of s.objects) need(s.file, 'objects', o.type);
    for (const o of s.rooms) need(s.file, 'rooms', o.type);
    for (const t of s.known) need(s.file, 'topics', t);
    bag(s.file, s.resources); need(s.file, 'topics', s.goal);
  }
  const slots = c.rule.looks?.slots || [];
  for (const x of Object.values(c.wear)) {
    if (!x.sprite) out.push(`${x.file}: "sprite" is missing`); sprite(x.file, x.sprite);
    if (!slots.some(s => s.id === x.slot)) out.push(`${x.file}: unknown slot "${x.slot}" (choose from ${slots.map(s => s.id).join(', ')})`);
  }
  for (const t of Object.values(c.tags)) {
    for (const r of t.auto?.roles || []) need(t.file, 'roles', r);
    for (const r of t.auto?.people || []) need(t.file, 'people', r);
    if (t.auto?.level && !c.rule.ranks.some(r => r.id === t.auto.level)) out.push(`${t.file}: unknown level "${t.auto.level}"`);
    for (const [slot, x] of Object.entries(t.look?.wear || {})) { if (x.id !== 'none') need(t.file, 'wear', x.id); if (!slots.some(s => s.id === slot)) out.push(`${t.file}: unknown slot "${slot}"`); }
  }
  for (const t of Object.keys(c.rule.places || {})) tag('rules', t);
  return out;
}
