// How the player organises people: roles, tags, looks and places of their own.
// Packs supply the starting roles, tags and things to wear. A school's changes to
// them are kept in its save, so the pack files stay as they were.
import { SLOTS } from './util.js';

const copy = o => JSON.parse(JSON.stringify(o));

export const Roster = {
  // ---- roles: one timetable shared by everyone who holds it ---------------
  role(id) { return this.s.roles[id] || this.c.roles[id]; },
  roleList() { return Object.values({ ...this.c.roles, ...this.s.roles }).sort((a, b) => (a.order ?? 99) - (b.order ?? 99)); },
  holders(id) { return this.s.people.filter(p => p.role === id); },
  canDo(kind, task) { return kind === 'scholar' || !task.scholars; },
  canHold(p, role) { return role.kinds.includes(p.kind) && this.available(role); },

  setRole(p, id) { p.role = id; this.followRole(p); },
  /** Drops somebody's own changes, and goes back to the timetable of their role. */
  followRole(p) { p.own = {}; const r = this.role(p.role); for (const k of SLOTS) p.slots[k] = { topic: null, ...r.day[k] }; if (p.act) p.act.left = 0; },
  /** Changes one part of one person's day. The rest still follows their role. */
  setSlot(p, k, slot) {
    const r = this.role(p.role).day[k];
    p.slots[k] = { topic: null, ...slot };
    if (r.task === slot.task && (r.topic || null) === (slot.topic || null)) delete p.own[k]; else p.own[k] = true;
    if (p.act) p.act.left = 0;
  },
  /** Changes a role for everybody who holds it, except in hours they have been given of their own. */
  editRole(id, change) {
    const r = this.s.roles[id] ||= copy(this.c.roles[id]);
    Object.assign(r, change, { day: { ...r.day, ...change.day } });
    if (!change.day) return r;
    for (const p of [...this.s.people, ...this.s.candidates]) if (p.role === id) {
      for (const k of SLOTS) if (!p.own[k]) p.slots[k] = { topic: null, ...r.day[k] };
      if (p.act) p.act.left = 0;
    }
    return r;
  },
  newRole(like) {
    const id = `own-${this.s.nextId++}`, from = copy(this.role(like));
    delete from.file; delete from.needsTopic;
    return this.s.roles[id] = { ...from, id, name: 'New role', blurb: '', order: 100 + this.s.nextId };
  },
  /** A role made here disappears; one that came with a pack goes back to how it was. */
  dropRole(id) {
    const back = this.c.roles[id]; delete this.s.roles[id];
    for (const p of [...this.s.people, ...this.s.candidates]) if (p.role === id) {
      if (!back) { this.setRole(p, this.c.people[p.template].role); continue; }
      for (const k of SLOTS) if (!p.own[k]) p.slots[k] = { topic: null, ...back.day[k] };
      if (p.act) p.act.left = 0;
    }
  },

  // ---- tags: any label, given by hand or by a rule ------------------------
  tag(id) { const t = this.s.tags[id] || this.c.tags[id]; return t && !t.gone ? t : null; },
  /** In dressing order: where two tags disagree about a hat, the later one wins. */
  tagList() { return this.tagCache ||= Object.values({ ...this.c.tags, ...this.s.tags }).filter(t => !t.gone).sort((a, b) => (a.order ?? 50) - (b.order ?? 50)); },
  /** Whether a tag's rule covers somebody. Any one part of the rule is enough. */
  covered(p, t) {
    const a = t.auto; if (!a) return false;
    return !!(a.kinds?.includes(p.kind) || a.roles?.includes(p.role) || a.people?.includes(p.template) || (a.deeds && p.deeds.length >= a.deeds)
      || (a.level && (at => at !== undefined && Object.values(p.peak).some(v => v >= at))(this.c.rule.ranks.find(r => r.id === a.level)?.at)));
  },
  hasTag(p, t) { return p.tags.includes(t.id) || this.covered(p, t); },
  tagsOf(p) { return this.tagList().filter(t => this.hasTag(p, t)); },
  editTag(id, change) { const t = this.s.tags[id] ||= copy(this.c.tags[id]); Object.assign(t, change); this.tagCache = null; return t; },
  newTag(name = 'New tag') {
    const id = `own-${this.s.nextId++}`, order = Math.max(0, ...this.tagList().map(t => t.order ?? 50)) + 1, colors = this.c.rule.looks.robes;
    this.s.tags[id] = { id, name, color: colors[this.s.nextId % colors.length], order, auto: null, look: {} };
    this.tagCache = null; return this.s.tags[id];
  },
  dropTag(id) {
    if (this.c.tags[id]) this.s.tags[id] = { id, gone: true }; else delete this.s.tags[id];
    for (const p of [...this.s.people, ...this.s.candidates]) p.tags = p.tags.filter(t => t !== id);
    this.tagCache = null;
  },
  restoreTags() { for (const [id, t] of Object.entries(this.s.tags)) if (t.gone) delete this.s.tags[id]; this.tagCache = null; },
  /** Moves a tag one place earlier or later in the dressing order. */
  shiftTag(id, by) {
    const l = [...this.tagList()], i = l.findIndex(t => t.id === id), j = i + by; if (i < 0 || j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]]; l.forEach((t, n) => { if (t.order !== n * 10) this.editTag(t.id, { order: n * 10 }); });
  },
  giveTag(p, id) { if (!p.tags.includes(id)) p.tags.push(id); },
  takeTag(p, id) { p.tags = p.tags.filter(t => t !== id); },

  // ---- looks ---------------------------------------------------------------
  /** What somebody wears: their own colours, then each of their tags, then whatever was chosen for them alone. */
  lookOf(p) {
    const out = { ...p.look, wear: {} };
    for (const l of [...this.tagsOf(p).map(t => t.look), p.style]) if (l) {
      for (const k of ['robe', 'hair', 'skin']) if (l[k]) out[k] = l[k];
      if (l.hair) out.dyed = true;
      Object.assign(out.wear, l.wear);
    }
    for (const [slot, x] of Object.entries(out.wear)) if (x.id !== 'none' && !this.c.wear[x.id]) delete out.wear[slot];
    return out;
  },
  rename(p, name) {
    name = name.replace(/\s+/g, ' ').trim().slice(0, 40); if (!name || name === p.name) return;
    const old = p.name; p.name = name;
    for (const b of this.s.books) { if (b.author === old) b.author = name; if (b.before) b.before = b.before.map(n => n === old ? name : n); }
    for (const t of Object.values(this.s.topics)) if (t.finder === old) t.finder = name;
  },

  roomName(r) { return r.name || this.c.rooms[r.type].name; },
  /** An empty name goes back to what the building is. */
  renameRoom(r, name) { name = name.replace(/\s+/g, ' ').trim().slice(0, 40); if (name && name !== this.c.rooms[r.type].name) r.name = name; else delete r.name; },

  // ---- places: a bed, desk or lectern of one's own ---------------------------
  owners(objId) { return this.s.people.filter(p => Object.values(p.places).some(x => x.id === objId)); },
  /** The place somebody has among the objects with a tag. `by` is "you" when the player chose it. */
  placeFor(p, tag) {
    const fits = x => x && this.c.objects[this.object(x.id)?.type]?.tags?.includes(tag);
    return fits(p.places[tag]) ? p.places[tag] : Object.values(p.places).find(fits) || null;
  },
  /** Which of the assignable tags an object has, if any. */
  placeTag(o) { return Object.keys(this.c.rule.places).find(t => this.c.objects[o.type].tags?.includes(t)); },
  assign(p, tag, objId) {
    if (objId == null) { delete p.places[tag]; }
    else {
      const o = this.object(objId), seats = this.c.objects[o.type].seats || 1, had = this.owners(objId).filter(q => q !== p);
      // Whoever chose it for themselves makes way before anyone the player put there.
      had.sort((a, b) => (this.placeFor(a, tag)?.by === 'you') - (this.placeFor(b, tag)?.by === 'you'));
      while (had.length >= seats) this.vacate(had.shift(), objId);
      p.places[tag] = { id: objId, by: 'you' };
    }
    if (p.act) p.act.left = 0;
  },
  vacate(p, objId) { for (const [t, x] of Object.entries(p.places)) if (x.id === objId) delete p.places[t]; if (p.act?.obj === objId) { p.act.left = 0; p.act.obj = null; } },
};
