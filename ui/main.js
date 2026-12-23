import { loadContent } from '../engine/registry.js';
import { World } from '../engine/world.js';
import { View, loadSprites } from './view.js';
import { panels, esc } from './panels.js';

const $ = id => document.getElementById(id), KEY = 'mageschool.save', SPEEDS = [0, 1, 3, 8, 20], HOURS_PER_SECOND = 0.67;
const fetchJSON = async p => { const r = await fetch(p); if (!r.ok) throw new Error(`could not be loaded (${r.status})`); return r.json(); };
// Packs are read file by file, unless tools/bundle.mjs has packed them into one file for hosting.
const packed = document.querySelector('meta[name=bundle]')?.content, bundle = packed ? fetchJSON(packed) : null;
bundle?.catch(() => {});
const read = async p => { if (!bundle) return fetchJSON(p); const f = (await bundle).files[p]; if (!f) throw new Error('is missing'); return JSON.parse(JSON.stringify(f)); };
const imageURL = async p => bundle ? URL.createObjectURL(new Blob([Uint8Array.from(atob((await bundle).images[p]), c => c.charCodeAt(0))], { type: 'image/png' })) : p;
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } } };

const ui = { world: null, view: null, open: null, sel: null, cat: 'Living', topic: null, speed: 1, last: 1, sure: null, place: null, down: false, modals: [] };
const { views, questState, icon, topicName } = panels(ui);

// ---- saving ---------------------------------------------------------------
const pack = () => JSON.stringify({ game: 'mageschool', packs: ui.world.c.packs.map(p => p.id), state: ui.world.s });
const save = () => ui.world && !ui.world.s.over ? store.set(KEY, pack()) : false;

/** Lets a save survive packs that were added, changed or taken away. */
function mend(c, s) {
  s.objects = s.objects.filter(o => c.objects[o.type]); s.rooms = s.rooms.filter(r => c.rooms[r.type]);
  for (const t of Object.keys(c.topics)) s.topics[t] ||= { found: false, progress: 0, by: {} };
  for (const t of Object.keys(s.topics)) if (!c.topics[t]) delete s.topics[t];
  for (const r of Object.keys(c.resources)) s.res[r] ??= 0;
  for (const b of [s.orders, s.surplus]) for (const r of Object.keys(b)) if (!c.resources[r]) delete b[r];
  s.books = s.books.filter(b => !b.topic || c.topics[b.topic]); if (!c.topics[s.goal]) s.goal = null;
  s.pending = s.pending.filter(e => c.events[e.event]); s.candidates = s.candidates.filter(p => c.people[p.template]);
  s.people = s.people.filter(p => c.people[p.template]);
  for (const p of [...s.people, ...s.candidates]) {
    for (const bag of [p.know, p.peak]) for (const t of Object.keys(bag)) if (!c.topics[t]) delete bag[t];
    for (const n of Object.keys(p.needs)) if (!c.needs[n]) delete p.needs[n];
    for (const n of Object.values(c.needs)) if (!n.kinds || n.kinds.includes(p.kind)) p.needs[n.id] ??= 75;
    p.traits = p.traits.filter(t => c.traits[t]); if (!c.roles[p.role]) p.role = c.people[p.template].role;
    for (const [k, sl] of Object.entries(p.slots)) { if (!c.tasks[sl.task]) p.slots[k] = { topic: null, ...c.roles[p.role].day[k] }; if (!c.topics[sl.topic]) sl.topic = null; }
    if (p.draft && !c.topics[p.draft.topic]) p.draft = null;
    p.act = null; p.path = []; p.why = '';
  }
  return s;
}

// ---- starting -------------------------------------------------------------
async function start(packIds, saved) {
  $('title').innerHTML = '<div class="card"><h1>MageSchool</h1><p>Unpacking the library</p></div>'; $('title').hidden = false;
  const c = await loadContent(read, packIds);
  for (const [n, p] of Object.entries(c.sprites)) c.sprites[n] = await imageURL(p);
  const sprites = await loadSprites(c);
  if (c.problems.length) console.warn('Content problems:\n' + c.problems.join('\n'));
  ui.world = saved ? new World(c, mend(c, saved)) : World.create(c, Object.keys(c.scenarios)[0]);
  ui.world.listeners.push(heard);
  if (ui.view) ui.view.sprites = sprites, ui.view.people.clear(); else ui.view = new View($('land'), sprites);
  ui.view.setWorld(ui.world); ui.view.key = '';
  const r = ui.world.s.rooms[0], d = r && c.rooms[r.type].size; if (r) { ui.view.cx = (r.x + d[0] / 2) * 16; ui.view.cy = (r.y + d[1] / 2 + 1) * 16; }
  ui.modals = []; ui.open = null; ui.sel = null; ui.place = null; ui.view.selected = null; ui.view.ghost = null; ui.speed = saved ? 0 : 1; ui.day = ui.world.day;
  for (const id of ['top', 'bar']) $(id).hidden = false; $('title').hidden = true; $('modal').hidden = true; $('toasts').innerHTML = '';
  if (!saved) ui.modals.push({ title: c.scenarios[ui.world.s.scenario].name, text: 'Every great magic takes longer to reach than one person has. A scholar must first learn everything the last one knew, and only then has the years that are left to go a little further. You will not finish the Work with these two people. Build the place where somebody will.', art: 'person-hat', buttons: [['Begin', () => {}]] });
  draw(true);
}

async function title() {
  ui.world = null; for (const id of ['top', 'bar', 'panel', 'hint', 'modal']) $(id).hidden = true;
  const all = await read('packs/packs.json').catch(() => ['core']), info = await Promise.all(all.map(id => read(`packs/${id}/pack.json`).then(p => ({ ...p, id }), () => null)));
  let old = null; try { old = JSON.parse(store.get(KEY)); } catch { /* no usable save */ }
  const mods = info.filter(p => p && p.id !== 'core');
  $('title').hidden = false;
  $('title').innerHTML = `<div class="card"><h1>MageSchool</h1><p>The Work is longer than a life.</p>${old?.state ? `<button class="go" id="go-on">Continue, year ${Math.floor(old.state.t / 96) + 1}</button>` : ''}<button class="${old?.state ? '' : 'go'}" id="go-new">Found a new school${old?.state ? ', replacing the old one' : ''}</button>
    ${mods.length ? `<h3>Extra content</h3>${mods.map(p => `<label class="check"><input type="checkbox" id="mod-${esc(p.id)}" data-pack="${esc(p.id)}"><span><strong>${esc(p.name)}</strong><br><small class="soft">${esc(p.description)}</small></span></label>`).join('')}` : ''}</div>`;
  if (old?.state) $('go-on').onclick = () => start(old.packs.filter(p => all.includes(p)), old.state).catch(fail);
  $('go-new').onclick = () => start(['core', ...[...document.querySelectorAll('[data-pack]:checked')].map(e => e.dataset.pack)]).then(save).catch(fail);
}
function fail(e) { console.error(e); $('title').hidden = false; $('title').innerHTML = `<div class="card"><h2>The school could not open</h2><p>${esc(e.message)}</p><button id="again">Back to the title screen</button></div>`; $('again').onclick = title; }

// ---- news -----------------------------------------------------------------
function heard(n) {
  if (n.kind === 'event') return;
  if (n.topic) {
    const t = ui.world.c.topics[n.topic], p = ui.world.s.people.find(p => p.name === n.by[0]); if (p) ui.view.burst(p.x, p.y);
    ui.modals.push({ title: t.name, text: n.text, more: `${t.blurb} Only ${n.by.length > 1 ? 'those who worked on it know' : `${n.by[0]} knows`} it so far. Teach it, or write it down.`, art: 'need-wonder', buttons: [['Choose the next question', () => show('magic', true)], ['Carry on', () => {}]] });
  } else if (n.victory) ui.modals.push({ title: 'The Work is done', text: n.text, art: 'person-hat', buttons: [['Read the chronicle', () => show('chronicle', true)], ['Carry on', () => {}]] });
  else if (n.over) ui.modals.push({ title: 'An empty school', text: n.text, more: `It lasted ${ui.world.year} years.`, art: 'grave', buttons: [['Read the chronicle', () => show('chronicle', true)], ['Back to the title screen', () => { store.set(KEY, 'null'); title(); }]] });
  else if (n.death) ui.modals.push({ title: 'A death at the school', text: n.text, more: [n.lost?.length ? `Lost with them: ${n.lost.map(t => ui.world.c.topics[t].name).join(', ')}.` : '', n.lostWork ? 'Some of their unfinished research went with them.' : ''].join(' ').trim(), art: 'grave', buttons: [['Carry on', () => {}]] });
  else toast(n.title ? `${n.title}: ${n.text}` : n.text, n.kind);
}
function toast(text, kind = 'note') {
  const d = document.createElement('div'); d.className = kind; d.textContent = text; $('toasts').append(d);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove(); setTimeout(() => d.remove(), kind === 'note' ? 6000 : 9000);
}

// ---- drawing the page -------------------------------------------------------
const setHTML = (el, html) => { if (el._h === html) return false; el._h = html; el.innerHTML = html; return true; };
function show(name, keep) { ui.open = ui.open === name && !keep ? null : name; if (!['person', 'object', 'room', 'grave'].includes(name)) { ui.sel = null; ui.view.selected = null; } ui.sure = null; stopPlacing(); $('panel')._h = null; draw(true); $('panel').querySelector('.bd')?.scrollTo(0, 0); }
function select(sel) { ui.sel = sel; ui.view.selected = sel; ui.open = sel ? sel.kind : null; ui.sure = null; $('panel')._h = null; draw(true); }

function draw(force) {
  const w = ui.world; if (!w) return;
  modal();
  if (!force && ui.down) return;
  const s = w.s, h = Math.floor(w.hour);
  setHTML($('top'), `<div class="when">${esc(w.season.name)}, year ${w.year}<small>${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}</small></div><div class="stores">${Object.values(w.c.resources).sort((a, b) => a.order - b.order).filter(r => r.id !== 'reagents' || s.res[r.id] >= 1 || w.found('alchemy')).map(r => `<button data-do="tab" data-v="stores" title="${esc(r.name)}" aria-label="${esc(r.name)} ${Math.floor(s.res[r.id])}">${icon(r.icon)}<span class="${s.res[r.id] < 3 ? 'low' : ''}">${Math.floor(s.res[r.id])}</span></button>`).join('')}</div>
    <div class="speed" role="group" aria-label="Speed">${SPEEDS.map(v => `<button data-do="speed" data-v="${v}" aria-pressed="${ui.speed === v}" aria-label="${v ? `Speed ${v}` : 'Pause'}">${v ? v + '×' : '❚❚'}</button>`).join('')}</div>`);
  const q = questState();
  setHTML($('bar'), `<div class="tabs">${[['build', 'Build'], ['people', 'People'], ['magic', 'Magic'], ['library', 'Library'], ['chronicle', 'Chronicle'], ['menu', 'Menu']].map(([k, n]) => `<button data-do="tab" data-v="${k}" aria-pressed="${ui.open === k}">${n}</button>`).join('')}</div>
    <div id="quest">${q.t ? `<div><strong>${topicName(q.t)}</strong><small class="${q.bad ? 'warn' : ''}">${q.say}</small></div><div class="m" style="--c:var(--gold)" title="${Math.floor(q.share)}% understood"><i style="width:${q.share.toFixed(1)}%"></i></div>` : `<div><small>${s.won ? 'The Work is done.' : 'The school has no question to pursue.'}</small></div>${s.won ? '' : '<button class="go" data-do="tab" data-v="magic">Choose one</button>'}`}</div>`);
  const next = w.milestones().find(m => !s.done[m.id]);
  $('hint').hidden = !!ui.open && innerWidth < 1100 || (!next && !ui.place);
  setHTML($('hint'), ui.place ? `<strong>${ui.place.move ? 'Moving' : 'Placing'}: ${esc(w.c[ui.place.kind][ui.place.type].name)}</strong>${ui.view.ghost?.why ? esc(ui.view.ghost.why) : 'Click a spot to put it there.'}<br><button data-do="stopplace">Done</button>` : next ? `<strong>${esc(next.name)}</strong>${esc(next.hint)}` : '');
  panel(force);
}
function panel(force) {
  const el = $('panel'), a = document.activeElement;
  if (!ui.open) { el.hidden = true; el._h = null; return; }
  if (!force && el.contains(a) && /SELECT|INPUT|TEXTAREA/.test(a.tagName)) return;
  const html = views[ui.open]?.(); if (!html) { ui.open = null; ui.sel = null; ui.view.selected = null; el.hidden = true; return; }
  el.hidden = false; el.classList.toggle('wide', ui.open === 'magic');
  const y = el.querySelector('.bd')?.scrollTop || 0, x = $('tree')?.scrollLeft || 0, focus = el.contains(a) && a.dataset ? [a.dataset.do, a.dataset.v, a.id] : null, text = $('savetext')?.value;
  if (!setHTML(el, html)) return faces(el);
  const bd = el.querySelector('.bd'); if (bd) bd.scrollTop = y; if ($('tree')) { $('tree').scrollLeft = x; links(); } if (text && $('savetext')) $('savetext').value = text;
  if (focus) [...el.querySelectorAll('button,select,input')].find(e => focus[2] ? e.id === focus[2] : e.dataset.do === focus[0] && e.dataset.v === focus[1])?.focus({ preventScroll: true });
  faces(el);
}
function faces(el) { for (const c of el.querySelectorAll('[data-face]')) { const id = +c.dataset.face, p = ui.world.person(id) || ui.world.s.candidates.find(p => p.id === id); if (!p || c._d) continue; c._d = 1; const g = c.getContext('2d'); g.clearRect(0, 0, 16, 18); g.drawImage(ui.view.body(p), 16, 4, 16, 18, 0, 0, 16, 18); } }
function links() {
  const box = $('tree'), svg = $('links'), b = box.getBoundingClientRect(); let d = '';
  svg.setAttribute('width', box.scrollWidth); svg.setAttribute('height', box.scrollHeight);
  for (const t of Object.values(ui.world.c.topics)) for (const r of t.requires || []) {
    const A = $('t-' + r.topic)?.getBoundingClientRect(), B = $('t-' + t.id)?.getBoundingClientRect(); if (!A || !B) continue;
    const X = v => v - b.left + box.scrollLeft, Y = v => v - b.top, hot = ui.topic === t.id || ui.topic === r.topic;
    const y1 = Y(A.top + A.height / 2), y2 = Y(B.top + B.height / 2), same = Math.abs(A.left - B.left) < 5, x1 = X(same ? A.left : A.right), x2 = X(B.left);
    d += `<path d="M${x1} ${y1}C${x1 + (same ? -16 : 20)} ${y1} ${x2 - (same ? 16 : 20)} ${y2} ${x2} ${y2}" fill="none" stroke="${hot ? '#ffd34a' : '#8a6a98'}" stroke-width="${hot ? 3 : 1.5}"/>`;
  }
  svg.innerHTML = d;
}
function modal() {
  const el = $('modal'), w = ui.world, ev = w.s.pending[0];
  if (!ui.modals.length && ev) {
    const e = w.c.events[ev.event];
    ui.modals.push({ title: e.name, text: ev.text, event: true, buttons: e.choices.map((ch, i) => [ch.label, () => w.answer(i), ch.cost && !w.canPay(ch.cost)]) });
  }
  const m = ui.modals[0];
  if (!m) { if (!el.hidden) { el.hidden = true; ui.shown = null; $('land').focus({ preventScroll: true }); } return; }
  if (ui.shown === m) return; ui.shown = m; el.hidden = false;
  el.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-labelledby="mt">${m.art && w.c.sprites[m.art] ? `<img class="big" src="${esc(w.c.sprites[m.art])}" alt="">` : ''}<h2 id="mt">${esc(m.title)}</h2><p>${esc(m.text)}</p>${m.more ? `<p class="soft">${esc(m.more)}</p>` : ''}${m.buttons.map(([l, , off], i) => `<button data-i="${i}" ${off ? 'disabled' : ''} class="${!m.event && i === 0 ? 'go' : ''}">${esc(l)}</button>`).join('')}</div>`;
  el.querySelector('button:not(:disabled)')?.focus();
}
$('modal').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b || !ui.modals.length) return; const m = ui.modals.shift(); ui.shown = null; m.buttons[b.dataset.i][1](); if (ui.world) draw(true); });

// ---- what buttons do ----------------------------------------------------------
const acts = {
  close: () => select(null), tab: v => show(v), cat: v => { ui.cat = v; draw(true); $('panel').querySelector('.bd').scrollTop = 0; },
  speed: v => { ui.speed = +v; if (+v) ui.last = +v; draw(true); },
  place: (v, b) => { stopPlacing(); const kind = b.dataset.kind; ui.place = { kind, type: v }; $('land').classList.add('placing'); ghostAt(Math.round(ui.view.cx / 16), Math.round(ui.view.cy / 16)); if (innerWidth <= 800) ui.open = null; draw(true); },
  stopplace: () => { stopPlacing(); draw(true); },
  person: v => { select({ kind: 'person', id: +v }); $('panel').querySelector('.bd').scrollTop = 0; const p = ui.world.person(+v); if (p) { ui.view.cx = p.x * 16; ui.view.cy = p.y * 16; } },
  recruit: v => { const p = ui.world.recruit(+v); if (p) toast(`${p.name} is walking up from the gate.`); draw(true); },
  dismiss: v => { if (ui.sure !== 'p' + v) { ui.sure = 'p' + v; return draw(true); } const p = ui.world.person(+v); if (p.kind === 'scholar' && ui.world.scholars().length === 1) return toast('A school needs at least one scholar.', 'warn'); ui.world.leave(p, 'They were asked to go.'); select(null); },
  topic: v => { ui.topic = v; draw(true); }, goal: v => { ui.world.chooseGoal(v); draw(true); },
  buy: v => { ui.world.buy(v, 5); draw(true); }, sell: v => { ui.world.sell(v, 5); draw(true); },
  move: () => { const o = ui.world.object(ui.sel.id); stopPlacing(); ui.place = { kind: 'objects', type: o.type, move: o.id }; $('land').classList.add('placing'); ghostAt(o.x, o.y); if (innerWidth <= 800) ui.open = null; draw(true); },
  scrap: () => { ui.world.removeObject(ui.world.object(ui.sel.id)); select(null); },
  raze: () => { const why = ui.world.removeRoom(ui.world.s.rooms.find(r => r.id === ui.sel.id)); if (why) toast(why, 'warn'); else select(null); },
  save: () => toast(save() ? 'Saved.' : 'This browser would not store the save. Copy it instead.'),
  export: () => { const t = pack(); $('savetext').value = t; (navigator.clipboard?.writeText(t) || Promise.reject()).then(() => toast('Copied.'), () => { $('savetext').select(); toast('Select the text and copy it.'); }); },
  import: () => { try { const d = JSON.parse($('savetext').value); if (d.game !== 'mageschool' || !d.state?.people) throw 0; start(d.packs, d.state).then(save).catch(fail); } catch { toast('That does not look like a MageSchool save.', 'warn'); } },
  newgame: () => { if (ui.sure !== 'new') { ui.sure = 'new'; return draw(true); } save(); ui.sure = null; title(); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b && ui.world) acts[b.dataset.do](b.dataset.v, b); });
document.addEventListener('change', e => {
  const k = e.target.dataset.change, v = e.target.value, w = ui.world; if (!k || !w) return; const p = w.person(ui.sel?.id), slot = e.target.dataset.k;
  if (k === 'role' && v) w.setRole(p, v);
  if (k === 'slot') { p.slots[slot] = { task: v, topic: null }; if (p.act) p.act.left = 0; }
  if (k === 'topic') { p.slots[slot].topic = v || null; if (p.act) p.act.left = 0; }
  if (k === 'order') w.s.orders[slot] = Math.max(0, +v || 0);
  if (k === 'surplus') { if (v === '') delete w.s.surplus[slot]; else w.s.surplus[slot] = Math.max(0, +v || 0); }
  if (e.target.tagName === 'SELECT') e.target.blur(); draw(true);
});
addEventListener('pointerdown', () => { ui.down = true; }, true); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => setTimeout(() => { ui.down = false; }, 0), true);

// ---- the grounds -----------------------------------------------------------------
function stopPlacing() { ui.place = null; if (ui.view) ui.view.ghost = null; $('land').classList.remove('placing'); }
function ghostAt(tx, ty) {
  const { kind, type, move } = ui.place, [a, b] = ui.world.c[kind][type].size, x = Math.floor(tx - (a - 1) / 2), y = Math.floor(ty - (b - 1) / 2);
  if (ui.view.ghost?.x === x && ui.view.ghost.y === y && ui.view.ghost.type === type) return;
  let why; if (move) { const w = ui.world, o = w.object(move), i = w.s.objects.indexOf(o); w.s.objects.splice(i, 1); why = w.ground.whyNot(kind, type, x, y); w.s.objects.splice(i, 0, o); } else why = ui.world.ground.whyNot(kind, type, x, y);
  ui.view.ghost = { kind, type, x, y, why };
}
function drop() {
  const { kind, type, move } = ui.place, g = ui.view.ghost, w = ui.world;
  const why = move ? w.moveObject(w.object(move), g.x, g.y) : w.build(kind, type, g.x, g.y);
  if (why) { g.why = why; toast(why, 'warn'); } else if (move || kind === 'rooms' || !w.canPay(w.c[kind][type].cost)) stopPlacing(); else { ui.view.ghost = { ...g, why: w.ground.whyNot(kind, type, g.x, g.y) }; }
  draw(true);
}
const land = $('land'), touches = new Map(); let drag = null, pinch = 0;
land.addEventListener('pointerdown', e => { if (!ui.world) return; land.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } drag = { x: e.clientX, y: e.clientY, far: touches.size > 1 }; if (ui.place) ghostAt(...ui.view.toTile(e.clientX, e.clientY)); });
land.addEventListener('pointermove', e => {
  if (!ui.world) return;
  if (ui.place && (e.pointerType === 'mouse' || touches.size === 1)) ghostAt(...ui.view.toTile(e.clientX, e.clientY));
  if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (Math.abs(d - pinch) > 60) { ui.view.zoomBy(Math.sign(d - pinch)); pinch = d; } return; }
  if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.far && Math.hypot(dx, dy) < 7) return;
  if (ui.place && e.pointerType !== 'mouse') return; drag.far = true; drag.x = e.clientX; drag.y = e.clientY; ui.view.pan(dx, dy);
});
const lift = e => { const was = drag; touches.delete(e.pointerId); if (touches.size) return; drag = null; if (!was || was.far || e.type === 'pointercancel' || !ui.world) return; const t = ui.view.toTile(e.clientX, e.clientY); if (ui.place) { ghostAt(...t); drop(); } else select(ui.view.pick(...t)); };
land.addEventListener('pointerup', lift); land.addEventListener('pointercancel', lift);
land.addEventListener('wheel', e => { e.preventDefault(); if (!ui.world) return; ui.wheel = (ui.wheel || 0) + e.deltaY; if (Math.abs(ui.wheel) > 60) { ui.view.zoomBy(-Math.sign(ui.wheel)); ui.wheel = 0; } }, { passive: false });
addEventListener('keydown', e => {
  if (!ui.world || /SELECT|INPUT|TEXTAREA/.test(e.target.tagName) || ui.modals.length) return;
  const step = 48, k = e.key;
  if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); acts.speed(ui.speed ? 0 : ui.last); }
  else if (k === 'Escape') { if (ui.place) acts.stopplace(); else select(null); }
  else if (k >= '1' && k <= '4') acts.speed(SPEEDS[k]);
  else if (k === '+' || k === '=') ui.view.zoomBy(1); else if (k === '-') ui.view.zoomBy(-1);
  else if (ui.place && k.startsWith('Arrow')) { e.preventDefault(); const g = ui.view.ghost, [a, b] = ui.world.c[g.kind][g.type].size, d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k]; ghostAt(g.x + d[0] + (a - 1) / 2, g.y + d[1] + (b - 1) / 2); draw(true); }
  else if (ui.place && k === 'Enter' && e.target.tagName !== 'BUTTON') drop();
  else if (k === 'ArrowLeft' || k === 'a') ui.view.pan(step, 0); else if (k === 'ArrowRight' || k === 'd') ui.view.pan(-step, 0); else if (k === 'ArrowUp' || k === 'w') ui.view.pan(0, step); else if (k === 'ArrowDown' || k === 's') ui.view.pan(0, -step);
});

// ---- the clock ----------------------------------------------------------------------
let then = performance.now(), page = 0;
function frame(now) {
  requestAnimationFrame(frame); const real = Math.min(0.1, (now - then) / 1000); then = now; const w = ui.world; if (!w) return;
  if (ui.speed && !ui.modals.length && !w.s.pending.length && !w.s.over) { let h = real * HOURS_PER_SECOND * ui.speed; while (h > 0 && !ui.modals.length && !w.s.pending.length) { const d = Math.min(0.1, h); w.step(d); h -= d; } }
  if (w.day !== ui.day) { ui.day = w.day; save(); }
  ui.view.draw(now, ui.modals.length ? 0 : ui.speed);
  if (now - page > 250) { page = now; draw(); }
}
addEventListener('pagehide', save); document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
window.claude?.hot?.snapshot?.(() => ui.world ? { save: pack() } : {});
window.mageschool = ui; // for tinkering from the console
requestAnimationFrame(frame);
const kept = window.claude?.hot?.data?.save;
if (kept) { const d = JSON.parse(kept); start(d.packs, d.state).catch(fail); } else title().catch(fail);
