// Brings saves from older versions up to date.
import { curve, SLOTS } from './util.js';

// Version 1 had one easy scale of 0 to 100. Version 2 has five levels of rising cost, so old scores shrink:
// what let someone start a kind of work or research before still does.
const V1_KNOWLEDGE = [[0, 0], [15, 20], [30, 24], [50, 40], [65, 44], [80, 60], [100, 64]];

export function migrate(s, c) {
  if (s.version < 2) {
    for (const p of [...s.people, ...s.candidates]) for (const bag of [p.know, p.peak]) for (const t of Object.keys(bag)) bag[t] = curve(V1_KNOWLEDGE, bag[t]);
    s.version = 2;
  }
  // Version 3 added roles, tags, looks and places that the player can change.
  if (s.version < 3) {
    s.roles = {}; s.tags = {};
    for (const p of [...s.people, ...s.candidates]) {
      const day = c.roles[p.role]?.day; p.own = {}; p.tags = []; p.places = {}; p.style = {};
      if (day) for (const k of SLOTS) if (p.slots[k] && (p.slots[k].task !== day[k].task || (p.slots[k].topic || null) !== (day[k].topic || null))) p.own[k] = true;
    }
    s.version = 3;
  }
  // Version 4 added the night to the timetable.
  if (s.version < 4) {
    const rest = () => ({ task: c.rule.time.resting, topic: null });
    for (const p of [...s.people, ...s.candidates]) p.slots.night ||= rest();
    for (const r of Object.values(s.roles)) r.day.night ||= rest();
    s.version = 4;
  }
  return s;
}
