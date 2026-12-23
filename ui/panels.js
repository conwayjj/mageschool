// The panels, written as plain HTML strings. Anything clickable carries data-do.
import { studyRate, researchRate, bookQuality } from '../engine/behaviours.js';
import { SLOTS } from '../engine/world.js';
import { curve } from '../engine/util.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const r1 = n => Math.round(n * 10) / 10, years = n => { const y = n < 10 ? r1(n) : Math.round(n); return `${y} ${y === 1 ? 'year' : 'years'}`; }, pct = n => Math.max(0, Math.min(100, n)).toFixed(1);
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
const bar = (v, color, extra = '') => `<div class="m" style="--c:${color}">${extra}<i style="width:${pct(v)}%"></i></div>`;
const FIELD = f => `var(--${esc(f)},var(--sky))`;

export function panels(ui) {
  const w = () => ui.world, c = () => ui.world.c;
  const img = (n, cls = '') => `<img class="${cls}" src="${esc(c().sprites[n] || '')}" alt="">`;
  const icon = n => img(n, 'i');
  const head = (title, extra = '') => `<div class="hd"><h2>${title}</h2>${extra}<button class="x" data-do="close" aria-label="Close">×</button></div>`;
  const cost = d => Object.entries(d || {}).map(([r, n]) => `<span class="${w().s.res[r] < n ? 'warn' : ''}">${n} ${esc(c().resources[r].name.toLowerCase())}</span>`).join(', ') || 'Free';
  const face = (p, cls = 'port') => `<canvas class="${cls}" width="16" height="18" data-face="${p.id}"></canvas>`;
  const topicName = t => esc(c().topics[t].name);
  const reqText = t => list((c().topics[t].requires || []).map(r => `${w().rankName(r.level).toLowerCase()} ${topicName(r.topic)}`));
  const first = p => esc(p.name.split(' ')[0]);
  /** Five boxes, one for each level, filling from the left. */
  const levels = (v, color, peak = 0) => { const R = c().rule.ranks; return `<div class="lv" style="--c:${color}" role="img" aria-label="${esc(w().rankName(v))}">${R.map((r, i) => { const from = R[i - 1]?.at || 0, at = x => pct((x - from) / (r.at - from) * 100), mark = peak - v > 1 && peak > from && peak <= r.at; return `<span><i style="width:${at(v)}%"></i>${mark ? `<b style="left:${at(peak)}%"></b>` : ''}</span>`; }).join('')}</div>`; };
  const toNext = v => { const R = c().rule.ranks, i = w().rank(v) + 1; if (i >= R.length) return ''; const from = R[i - 1]?.at || 0; return `${Math.floor((v - from) / (R[i].at - from) * 100)}% to ${R[i].name.toLowerCase()}`; };
  const doing = p => { if (!p.act) return 'Standing about'; const t = c().tasks[p.act.task]; if (p.path.length && !t.wander) return `On the way to ${esc(t.name.toLowerCase())}`; return esc(t.verb) + (p.act.topic ? `: ${topicName(p.act.topic)}` : ''); };

  /** How far a book can take somebody on its own. */
  const reach = b => { const L = c().rule.learning.bookCap, W = w(), i = W.rank(L[0] + L[1] * b.quality); return i < 0 ? 'not even to basic' : `to ${c().rule.ranks[i].name.toLowerCase()}`; };

  /** Why the open question is, or is not, moving. */
  function questState() {
    const W = w(), t = W.frontier(); if (!t) return { t: null };
    const st = W.s.topics[t], total = W.researchHours(t), share = st.progress / total * 100;
    const on = W.s.people.filter(p => p.act?.topic === t && c().tasks[p.act.task].kind === 'research');
    const ready = W.scholars().filter(p => !W.missing(p, t).length), lab = c().topics[t].lab;
    let say, bad = false;
    if (on.length) say = `${list(on.slice(0, 2).map(p => esc(p.name.split(' ')[0])))}${on.length > 2 ? ` and ${on.length - 2} more` : ''} working on it`;
    else if (lab && !W.s.objects.some(o => c().objects[o.type].tags?.includes(lab))) { const o = Object.values(c().objects).filter(o => o.tags?.includes(lab)); say = `Needs a laboratory piece: ${list(o.slice(0, 2).map(o => esc(o.name.toLowerCase()))).replace(' and ', ' or ')}`; bad = true; }
    else if (ready.length) { const asks = ready.filter(p => SLOTS.some(k => c().tasks[p.slots[k].task]?.kind === 'research')); if (asks.length) say = `${esc(asks[0].name.split(' ')[0])} will return to it`; else { say = `${esc(ready[0].name.split(' ')[0])} is ready, but has no research hours`; bad = true; } }
    else {
      const gap = p => W.missing(p, t).reduce((n, r) => n + r.level - W.know(p, r.topic), 0), near = W.scholars().sort((a, b) => gap(a) - gap(b))[0];
      const m = near && W.missing(near, t)[0]; bad = true;
      say = m ? `${first(near)} is closest, but needs ${W.rankName(m.level).toLowerCase()} ${topicName(m.topic)}` : 'Nobody is ready';
    }
    return { t, share, say, bad };
  }

  const views = {
    build() {
      const W = w(), cats = {};
      for (const [kind, defs] of [['rooms', c().rooms], ['objects', c().objects]]) for (const d of Object.values(defs)) (cats[kind === 'rooms' ? 'Buildings' : d.category || 'Other'] ||= []).push([kind, d]);
      return head('Build') + `<div class="bd"><div class="chips">${Object.keys(cats).map(k => `<button data-do="cat" data-v="${esc(k)}" aria-pressed="${ui.cat === k}" class="${ui.cat === k ? 'go' : ''}">${esc(k)}</button>`).join('')}</div><div style="height:10px"></div>` +
        (cats[ui.cat] || []).sort((a, b) => W.available(b[1]) - W.available(a[1]) || (a[1].cost?.coin || 0) - (b[1].cost?.coin || 0)).map(([kind, d]) => {
          const ok = W.available(d), can = ok && W.canPay(d.cost);
          const good = [...Object.entries(d.provides || {}).map(([n, v]) => `${esc(c().needs[n].name)} ${v}`), ...(d.boosts || []).map(b => `${esc(c().tasks[b.task].name)} +${Math.round(b.add * 100)}%`)];
          return `<button class="item" data-do="place" data-kind="${kind}" data-v="${d.id}" ${can ? '' : 'disabled'}><span class="pic ${d.where === 'inside' ? 'in' : ''}">${kind === 'rooms' ? img(d.wall) : img(d.sprite)}</span>
          <span><strong>${esc(d.name)}</strong><p>${ok ? esc(d.blurb) : `Needs the discovery of ${topicName(d.needsTopic)}`}</p>${good.length ? `<p class="good">${good.join(', ')}</p>` : ''}${kind === 'rooms' ? `<p>${d.size[0] - 2} by ${d.size[1] - 2} inside${d.upkeep ? `, ${d.upkeep.coin} coin a season` : ''}</p>` : ''}</span><small class="gold">${cost(d.cost)}</small></button>`;
        }).join('') + '</div>';
    },

    people() {
      const W = w(), s = W.s, beds = s.objects.filter(o => c().objects[o.type].tags?.includes('bed')).length;
      const line = p => `<button class="item" data-do="person" data-v="${p.id}"><span class="pic">${face(p, '')}</span><span><strong>${esc(p.name)}</strong> <small class="soft">${esc(c().roles[p.role].name)}, ${Math.floor(W.age(p))}${W.frail(p) ? ' <span class="warn">frail</span>' : ''}</small><p>${doing(p)}</p></span><span style="width:64px">${bar(W.mood(p), W.mood(p) < 35 ? 'var(--rose)' : 'var(--leaf)')}</span></button>`;
      return head('People') + `<div class="bd"><p class="soft">${s.people.length} ${s.people.length === 1 ? 'person' : 'people'}, ${beds} ${beds === 1 ? 'bed' : 'beds'}. The bar shows spirits: low spirits slow every task.</p>
      ${s.people.slice().sort((a, b) => (a.kind > b.kind ? 1 : a.kind < b.kind ? -1 : W.age(b) - W.age(a))).map(line).join('')}
      <h3>At the gate this year</h3>${s.candidates.length ? s.candidates.map(p => {
        const t = c().people[p.template], knows = Object.entries(p.know).filter(k => W.rank(k[1]) >= 0);
        return `<div class="item"><span class="pic">${face(p, '')}</span><span><strong>${esc(p.name)}</strong> <small class="soft">${esc(t.name)}, ${Math.floor(W.age(p))}</small><p>${[p.kind === 'scholar' ? `${talent(p.talent)} mind` : '', ...p.traits.map(x => esc(c().traits[x].name)), p.loves.length ? `drawn to ${esc(p.loves[0])}` : '', p.wage ? `${p.wage} coin a season` : ''].filter(Boolean).join(', ')}</p>${knows.length ? `<p>Knows ${list(knows.map(([k, v]) => `${topicName(k)} (${W.rankName(v).toLowerCase()})`))}</p>` : ''}</span><button data-do="recruit" data-v="${p.id}" ${W.canPay(t.cost) ? '' : 'disabled'}>Take in<br><small>${cost(t.cost)}</small></button></div>`;
      }).join('') : '<p class="soft">Nobody is waiting. New faces arrive each spring.</p>'}</div>`;
    },

    person() {
      const W = w(), p = W.person(ui.sel?.id); if (!p) return null;
      const R = c().rule, age = W.age(p), exp = W.expectedAge(), sch = p.kind === 'scholar';
      const tasks = Object.values(c().tasks).filter(t => !t.hidden && (sch || !t.scholars) && W.available(t));
      const opt = (id, name, on) => `<option value="${esc(id)}" ${on ? 'selected' : ''}>${esc(name)}</option>`;
      const slot = k => { const s = p.slots[k], [a, b] = R.time.slots[k], pick = c().tasks[s.task].picksTopic;
        return `<label for="s-${k}"><strong>${k[0].toUpperCase() + k.slice(1)}</strong><br><small class="soft">${a} to ${b}</small></label><div class="row"><select id="s-${k}" data-change="slot" data-k="${k}">${['mind', 'work', undefined].map(g => `<optgroup label="${{ mind: 'Magic', work: 'Work' }[g] || 'Other'}">${tasks.filter(t => t.group === g).map(t => opt(t.id, t.name, t.id === s.task)).join('')}</optgroup>`).join('')}</select>${pick ? `<select aria-label="Topic" data-change="topic" data-k="${k}">${opt('', 'Choose for me', !s.topic)}${Object.keys(c().topics).filter(t => W.found(t)).map(t => opt(t, c().topics[t].name, t === s.topic)).join('')}</select>` : ''}</div>`; };
      let parts = [], total = null, label = '';
      if (p.act?.at && p.act.topic) { const k = c().tasks[p.act.task].kind, o = W.object(p.act.obj); if (k === 'study') { const q = studyRate(W, p, p.act.topic, o); parts = q.parts; total = q.rate; label = 'Learning speed'; } if (k === 'research') { const q = researchRate(W, p, p.act.topic, o); parts = q.parts; total = q.rate; label = 'Research speed'; } }
      const know = Object.keys(p.know).filter(t => p.know[t] >= 1).sort((a, b) => p.know[b] - p.know[a]);
      const role = Object.values(c().roles).filter(r => r.kinds.includes(p.kind) && W.available(r)).sort((a, b) => a.order - b.order);
      const same = SLOTS.every(k => p.slots[k].task === c().roles[p.role].day[k].task);
      const draft = p.draft ? `<p class="soft">Writing a book on ${topicName(p.draft.topic)}: ${Math.floor(p.draft.done / p.draft.hours * 100)}% done.</p>` : '';
      return head(esc(p.name)) + `<div class="bd"><div class="row">${face(p)}<div class="grow"><div>${esc(W.titleOf(p))}, ${Math.floor(age)} years old</div><div class="soft small">${sch ? `${talent(p.talent)} mind` : `${p.wage} coin a season`}${p.loves.length ? `, drawn to ${esc(p.loves[0])}` : ''}</div>
        <div class="chips" style="margin-top:6px">${p.traits.map(t => `<span class="chip" title="${esc(c().traits[t].blurb)}">${esc(c().traits[t].name)}</span>`).join('')}${W.frail(p) ? '<span class="chip warn">Growing frail</span>' : ''}</div></div></div>
      <div class="now"><strong>${doing(p)}</strong>${p.why ? `<div class="warn small">${esc(p.why)}</div>` : ''}${total != null ? `<div class="why"><span>${label}</span><b class="gold">${total.toFixed(2)}×</b>${parts.map(x => `<span class="soft">${esc(x.label)}${x.detail ? ` <span title="${esc(x.detail)}">(${esc(x.detail)})</span>` : ''}</span><b class="${x.mult < .8 ? 'warn' : x.mult > 1.1 ? 'good' : ''}">${x.mult.toFixed(2)}×</b>`).join('')}</div>` : ''}</div>${draft}
      ${sch ? `<h3>A lifetime</h3>${lifeCurve(R, age, exp)}` : ''}
      <h3>Needs</h3><div class="needs">${Object.entries(p.needs).map(([n, v]) => `${icon(c().needs[n].icon)}<div><span>${esc(c().needs[n].name)}</span>${bar(v, v < 25 ? 'var(--rose)' : v < 50 ? 'var(--gold)' : 'var(--leaf)')}</div><span class="soft">${Math.round(v)}</span>`).join('')}</div>
      <h3>Timetable</h3><div class="row" style="margin-bottom:10px"><label for="role" class="soft">Role</label><select id="role" data-change="role">${same ? '' : '<option selected value="">Own timetable</option>'}${role.map(r => opt(r.id, r.name, same && r.id === p.role)).join('')}</select></div><div class="slots">${SLOTS.map(slot).join('')}</div>
      ${know.length ? `<h3>Knowledge</h3><p class="soft small">Each box is a level, and each takes more training than the last. The white mark is the most they ever knew: unused knowledge fades.</p><div class="know">${know.map(t => { const fade = W.s.t - (p.fresh[t] ?? -1e9) > R.decay.graceDays * 24 && p.know[t] > (p.peak[t] || 0) * R.decay.floor + .1; return `<div><span>${topicName(t)}</span><strong>${esc(W.rankName(p.know[t]))}</strong>${levels(p.know[t], FIELD(c().topics[t].field), p.peak[t])}<small class="soft">${toNext(p.know[t])}</small>${fade ? '<small class="warn">fading</small>' : ''}</div>`; }).join('')}</div>` : ''}
      ${p.deeds.length ? `<h3>Remembered for</h3>${p.deeds.map(d => `<div>${esc(d)}</div>`).join('')}` : ''}
      ${!c().people[p.template].loyal ? `<p style="margin-top:22px"><button class="quiet" data-do="dismiss" data-v="${p.id}">${ui.sure === 'p' + p.id ? 'Yes, send them away' : 'Ask them to leave'}</button></p>` : ''}</div>`;
    },

    magic() {
      const W = w(), T = Object.values(c().topics), tiers = [...new Set(T.map(t => t.tier))].sort((a, b) => a - b), front = W.frontier(), pick = c().topics[ui.topic] || c().topics[front] || T[0];
      const state = t => W.lost(t.id) ? 'lost' : W.found(t.id) ? 'found' : '';
      const sub = t => { const st = W.s.topics[t.id]; if (W.lost(t.id)) return 'Lost'; if (st.found) { const b = W.bestKnower(t.id); return `${b ? `Best: ${W.rankName(W.know(b, t.id)).toLowerCase()}` : 'Only in a book'}${b && W.book(t.id) ? ', and a book' : ''}`; } return st.progress ? `${Math.floor(st.progress / W.researchHours(t.id) * 100)}% understood` : `Needs ${reqText(t.id) || 'nothing'}`; };
      const st = state(pick), need = pick.requires || [], best = W.bestKnower(pick.id), book = W.book(pick.id);
      const fx = (pick.effects || []).map(e => ({ yield: () => `${c().tasks[e.task].name} ${e.mult > 1 ? '+' : ''}${Math.round((e.mult - 1) * 100)}% for everyone, while someone here is at least ${W.rankName(c().rule.learning.heldAt).toLowerCase()}`, skill: () => `Better at this: ${c().tasks[e.task].name.toLowerCase()}`, lifespan: () => `Everyone lives ${e.add} years longer, while someone here is at least ${W.rankName(c().rule.learning.heldAt).toLowerCase()}` }[e.type]?.())).filter(Boolean);
      const opens = [...Object.values(c().objects), ...Object.values(c().rooms), ...Object.values(c().tasks)].filter(o => o.needsTopic === pick.id).map(o => o.name);
      return head('Magic') + `<div class="bd"><div class="tree" id="tree">${tiers.map(n => `<div class="col">${T.filter(t => t.tier === n).map(t => `<button class="topic ${state(t)} ${W.s.goal === t.id ? 'goal' : ''}" id="t-${t.id}" style="--f:${FIELD(t.field)}" data-do="topic" data-v="${t.id}" aria-pressed="${pick.id === t.id}"><strong>${esc(t.name)}</strong><small>${sub(t)}</small></button>`).join('')}</div>`).join('')}<svg id="links"></svg></div>
      <div class="now"><div class="row wrap"><h2 class="grow">${esc(pick.name)}</h2>${st === 'found' ? '' : W.s.goal === pick.id ? '<span class="gold">This is the school’s great question</span>' : `<button class="go" data-do="goal" data-v="${pick.id}">Make this our great question</button>`}</div>
      <p style="margin-top:8px">${esc(pick.blurb)}</p>
      ${need.length ? `<p><span class="soft">One person must hold all of this at once to research it:</span> ${reqText(pick.id)}.</p>` : ''}
      <p class="soft">${st === 'found' ? '' : `About ${years(W.researchHours(pick.id) / 40)} of full-time research for one person. `}</p>
      ${fx.length ? `<p class="good">${fx.map(esc).join('. ')}.</p>` : ''}${opens.length ? `<p class="good">Opens up: ${esc(list(opens))}.</p>` : ''}
      ${st === 'lost' ? '<p class="warn">Nobody living knows this, and there is no book. It can be recovered in half the time.</p>' : W.found(pick.id) ? `<p>${best ? `Best understood by ${esc(best.name)} (${W.rankName(W.know(best, pick.id)).toLowerCase()}). ` : ''}${book ? `The book by ${esc(book.author)} is ${quality(book.quality)}, and can take a reader ${reach(book)}.` : '<span class="warn">There is no book on it yet.</span>'}</p>` : ''}
      <h3>Years of ordinary study to reach each level</h3><div class="ladder">${c().rule.ranks.map((k, i) => { const n = W.s.people.filter(p => W.rank(W.know(p, pick.id)) === i); return `<div><strong>${esc(k.name)}</strong><span>${years(W.hoursTo(pick.id, i) / 40)}</span><small class="soft">${n.length ? esc(list(n.slice(0, 2).map(p => p.name.split(' ')[0]))) + (n.length > 2 ? ` and ${n.length - 2} more` : '') : 'nobody'}</small></div>`; }).join('')}</div><p class="soft small">Good teachers, books and rooms cut these times to a fraction. Studying alone multiplies them.</p>
      ${W.s.goal === pick.id && front && front !== pick.id ? `<p class="gold">The way there starts with ${topicName(front)}.</p>` : ''}</div></div>`;
    },

    library() {
      const W = w(), s = W.s, space = W.shelfSpace(), risk = Object.keys(c().topics).filter(t => W.found(t) && !W.lost(t)).map(t => ({ t, n: s.people.filter(p => W.rank(W.know(p, t)) >= 0).length, b: W.book(t) })).filter(x => !x.b).sort((a, b) => a.n - b.n);
      return head('Library') + `<div class="bd"><p class="soft">${s.books.length} ${s.books.length === 1 ? 'book' : 'books'}, shelf space for ${space}. A clearer book teaches faster and takes a reader further. Each writer builds on the last one's book.</p>
      ${s.books.map(b => `<div class="item" style="grid-template-columns:1fr 128px"><span><strong>${esc(b.title)}</strong><p>${esc(b.author)}, year ${b.year}${b.before?.length ? `. After ${esc(list([...new Set(b.before)]))}` : ''}</p></span><span>${b.topic ? `${bar(b.quality * 100, FIELD(c().topics[b.topic].field))}<small class="soft">${quality(b.quality)}, ${reach(b)}</small>` : '<small class="soft">a curiosity</small>'}</span></div>`).join('') || `<p>${space ? `The shelves are empty. Someone at the ${W.rankName(c().rule.books.masteryNeeded).toLowerCase()} level can write the first book.` : `Build a bookshelf, and someone at the ${W.rankName(c().rule.books.masteryNeeded).toLowerCase()} level can write the first book.`}</p>`}
      ${risk.length ? `<h3>Held only in memory</h3>${risk.map(x => { const p = W.bestKnower(x.t); return `<div class="item" style="grid-template-columns:1fr auto"><span><strong>${topicName(x.t)}</strong><p>${p ? `${esc(p.name)} knows it best (${W.rankName(W.know(p, x.t)).toLowerCase()})` : ''}</p></span><small class="${x.n < 2 ? 'warn' : 'soft'}">${x.n < 2 ? 'one death from lost' : `${x.n} know it`}</small></div>`; }).join('')}` : ''}</div>`;
    },

    stores() {
      const W = w(), s = W.s, coin = c().rule.money;
      return head('Stores') + `<div class="bd"><p class="soft">Wages and upkeep: ${Math.round(s.bill || 0)} coin each season.</p>${Object.values(c().resources).sort((a, b) => a.order - b.order).filter(r => r.id !== coin).map(r => `<div class="item" style="grid-template-columns:32px 1fr">${icon(r.icon)}<span><strong>${esc(r.name)}: ${Math.floor(s.res[r.id])}</strong><p>${esc(r.note)}</p>
        <span class="row wrap" style="margin-top:8px"><button data-do="buy" data-v="${r.id}" ${s.res[coin] < r.buy * 5 ? 'disabled' : ''}>Buy 5 for ${r1(r.buy * 5)}</button><button data-do="sell" data-v="${r.id}" ${s.res[r.id] < 5 ? 'disabled' : ''}>Sell 5 for ${r1(r.sell * 5)}</button></span>
        <span class="row wrap" style="margin-top:8px"><label class="small soft">Buy when below <input type="number" min="0" max="999" data-change="order" data-k="${r.id}" id="o-${r.id}" value="${s.orders[r.id] || ''}" placeholder="off" style="width:76px"></label><label class="small soft">Sell above <input type="number" min="0" max="9999" data-change="surplus" data-k="${r.id}" id="u-${r.id}" value="${s.surplus[r.id] ?? ''}" placeholder="off" style="width:76px"></label></span></span></div>`).join('')}</div>`;
    },

    chronicle() {
      const W = w(), s = W.s, year = t => Math.floor(t / 24 / W.daysPerYear) + 1, h = s.log.filter(l => l.kind === 'history' || l.kind === 'milestone').slice().reverse();
      let last = null;
      return head('Chronicle') + `<div class="bd"><p class="soft">Year ${W.year}. Renown ${Math.floor(s.renown)}. ${s.graves.length} ${s.graves.length === 1 ? 'grave' : 'graves'}.</p>${h.slice(0, 160).map(l => { const y = year(l.t), t = y !== last ? `<h3>Year ${y}</h3>` : ''; last = y; return `${t}<p style="margin-bottom:5px" class="${l.death || l.lost ? 'warn' : l.kind === 'milestone' ? 'gold' : ''}">${esc(l.text)}</p>`; }).join('')}</div>`;
    },

    menu() {
      return head('Menu') + `<div class="bd"><p>The school saves itself in this browser at every season.</p><button data-do="save">Save now</button><h3>Move a save</h3><p class="soft small">Copy this text somewhere safe, or paste one here and load it.</p><textarea id="savetext" rows="4" spellcheck="false" aria-label="Save text"></textarea><div class="row" style="margin-top:8px"><button data-do="export">Copy this school</button><button data-do="import">Load pasted school</button></div>
      <h3>Content packs</h3><p class="soft small">Everything in the game comes from these folders. Choose them when you start a school.</p>${c().packs.map(p => `<div><strong>${esc(p.name)}</strong> <small class="soft">${esc(p.version)}</small><p class="soft small">${esc(p.description)}</p></div>`).join('')}${c().problems.length ? `<h3 class="warn">Problems in the packs</h3>${c().problems.map(p => `<p class="small">${esc(p)}</p>`).join('')}` : ''}
      <h3>Start again</h3><button data-do="newgame">${ui.sure === 'new' ? 'Yes, leave this school' : 'Go to the title screen'}</button></div>`;
    },

    object() {
      const W = w(), o = W.object(ui.sel?.id); if (!o) return null; const d = c().objects[o.type], users = W.s.people.filter(p => p.act?.obj === o.id), back = W.refund(d), room = W.ground.roomAt(o.x, o.y);
      const helps = (d.boosts || []).map(b => `${c().tasks[b.task].name} +${Math.round(b.add * 100)}%`);
      return head(esc(d.name)) + `<div class="bd"><div class="row"><span class="pic in" style="width:84px;height:84px;display:grid;place-items:center;border-radius:4px">${img(d.sprite)}</span><p class="grow">${esc(d.blurb)}</p></div>
      ${helps.length ? `<p class="good" style="margin-top:12px">${room >= 0 ? 'Helps everyone in this room' : 'Helps whoever uses it'}: ${esc(list(helps))}.</p>` : ''}${users.length ? `<p style="margin-top:12px">In use by ${esc(list(users.map(p => p.name)))}.</p>` : ''}
      <div class="row wrap" style="margin-top:14px"><button data-do="move">Move it</button><button data-do="scrap">Sell for ${Object.entries(back).map(([r, n]) => `${n} ${esc(c().resources[r].name.toLowerCase())}`).join(', ')}</button></div></div>`;
    },
    room() {
      const W = w(), r = W.s.rooms.find(r => r.id === ui.sel?.id); if (!r) return null; const d = c().rooms[r.type];
      const lines = Object.values(c().tasks).filter(t => !t.hidden).map(t => ({ t, s: W.surroundings(r.id, t.id) })).filter(x => x.s.parts.length);
      return head(esc(d.name)) + `<div class="bd"><p>${esc(d.blurb)}</p><h3>What this room is good for</h3>${lines.length ? lines.map(({ t, s }) => `<div class="item" style="grid-template-columns:32px 1fr auto">${icon(t.icon)}<span><strong>${esc(t.name)}</strong><p>${esc(list(s.parts.map(p => p.label)))}</p></span><span class="good">+${Math.round((s.mult - 1) * 100)}%</span></div>`).join('') : '<p class="soft">Nothing in particular yet. Lamps, shelves and tools help everyone who works in the same room. Two different things help more than two of the same.</p>'}
      <p style="margin-top:18px"><button data-do="raze">Pull it down</button></p></div>`;
    },
    grave() { const g = w().s.graves[ui.sel?.id]; return g ? head(esc(g.name)) + `<div class="bd"><p>Died in year ${g.year}, aged ${g.age}.</p>${g.deeds.map(d => `<p>${esc(d)}.</p>`).join('') || '<p>Kept the school running, so that others could think.</p>'}</div>` : null; },
  };
  return { views, questState, face, icon, topicName };
}

export const talent = t => t >= 1.35 ? 'Rare' : t >= 1.15 ? 'Brilliant' : t >= 1 ? 'Sharp' : t >= .88 ? 'Steady' : 'Slow';
export const quality = q => q >= .9 ? 'luminous' : q >= .75 ? 'very clear' : q >= .6 ? 'clear' : q >= .45 ? 'serviceable' : 'muddled';

/** Learning falls with age while teaching rises: the whole game in one picture. */
function lifeCurve(R, age, exp) {
  const W = 340, H = 112, top = 22, base = 88, max = 1.45, X = a => (a - 8) / 82 * W, Y = v => base - v / max * (base - top);
  const line = (k, col) => { let d = ''; for (let a = 8; a <= 90; a += 2) d += `${d ? 'L' : 'M'}${X(a).toFixed(1)} ${Y(curve(R.curves[k], a)).toFixed(1)}`; return `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.5"/>`; };
  const cx = X(Math.min(90, age)), ex = X(Math.min(90, exp));
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="Learning, research and teaching ability by age, now ${Math.floor(age)}"><rect x="${cx}" y="${top}" width="${Math.max(0, ex - cx)}" height="${base - top}" fill="#ffffff12"/>${line('learn', 'var(--leaf)')}${line('research', 'var(--gold)')}${line('teach', 'var(--sky)')}
  <line x1="${cx}" x2="${cx}" y1="${top - 4}" y2="${base}" stroke="#fff" stroke-width="2"/><text x="${Math.min(W - 40, Math.max(0, cx - 10))}" y="${base + 16}" style="fill:#fff">${Math.floor(age)}</text>${ex - cx > 34 ? `<text x="${ex - 8}" y="${base + 16}">${Math.round(exp)}</text>` : ''}
  <text x="0" y="12" style="fill:var(--leaf)">Learning</text><text x="66" y="12" style="fill:var(--gold)">Research</text><text x="134" y="12" style="fill:var(--sky)">Teaching</text></svg>`;
}
export { bookQuality };
