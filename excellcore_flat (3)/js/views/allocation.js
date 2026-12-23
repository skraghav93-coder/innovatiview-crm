/* [33] RM / AM ALLOCATION - slots for OP List (Biometric), Guard List (Frisking) and CSO List (CSO) */
/* =====================================================================
   The PM allocates the centers of a service in two approved steps:
     1. RM allocation: how many RMs are available -> slots RM1, RM2 ... with about the same number of centers each.
        Whole cities (state + city) are kept with one RM; a city is split only when there is no other way to balance.
     2. AM allocation: how many centers one AM handles -> slots AM1, AM2 ... under each RM (numbered from 1 per RM).
        Whole vendor + city groups are kept with one AM; split only when there is no other way.
   A slot is a placeholder until a person is named: the PM names the RM slots, each RM names the AM slots under him
   (Super Admin / Admin can do both). Naming a slot puts that person on every center of the slot, which also gives his
   login access to them. The PM can move centers between slots afterwards (Center allocation).
   Stored on each center's assignment (center_assignments.extra): rmSlot 'RM2', amSlot 'AM1'; the person in rm / am as before.
   ===================================================================== */
let ALC = null;   // the open allocation: { p, svc, title, tab, nrm, perAm, rmPlan, amPlan, okRM, rmNames, f }

const alcCanPlan = (p, svc) => ['Super Admin', 'Admin'].includes(ROLE) || (ROLE === 'Project Manager' && svcAllowed(p, svc));
const alcEmpName = id => (db.employees.find(e => e.id === id) || {}).name || '';
const alcNum = s => +String(s || '').replace(/\D/g, '') || 0;
const alcSortSlots = a => [...new Set(a.filter(Boolean))].sort((x, y) => alcNum(x) - alcNum(y));

/* the centers of the service with what is needed to allocate them */
function alcCenters(p, svc) {
  const S0 = S.svc; S.svc = svc;
  try {
    const m = asgMap(p, svc);
    return lst(p).map(c => { const a = m[c.code] || {}, v = vcOf(c);
      return { code: c.code, state: c.state || '', city: c.city || '', vc: c.vc || '', vendor: v.vname || v.holder || c.vc || '', pin: String(c.pin || c.pincode || ''),
        rmSlot: a.rmSlot || '', amSlot: a.amSlot || '', rm: a.rm || '', am: a.am || '' }; });
  } finally { S.svc = S0; }
}

/* Spread groups of centers over n slots: about the same number each; a whole group goes to one slot when it fits
   (up to 15% over the average), otherwise it is split, its centers in PIN / center code order so each part stays together. */
function alcPack(groups, n, pins) {
  const total = groups.reduce((s, g) => s + g.items.length, 0), target = Math.ceil(total / n), cap = Math.ceil(target * 1.15);
  const bins = Array.from({ length: n }, () => ({ n: 0, parts: [] }));
  /* groups the PM moved by hand go first, whole, to the slot he chose; the rest is balanced around them */
  const pinned = groups.filter(g => pins && pins[g.key] !== undefined && pins[g.key] < n);
  pinned.forEach(g => { const b = bins[pins[g.key]]; b.parts.push({ key: g.key, items: g.items, split: false, moved: true }); b.n += g.items.length; });
  groups = groups.filter(g => !pinned.includes(g));
  [...groups].sort((a, b) => b.items.length - a.items.length || a.key.localeCompare(b.key)).forEach(g => {
    const items = [...g.items].sort((a, b) => a.pin.localeCompare(b.pin) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true })), sz = items.length;
    const fit = bins.filter(b => b.n + sz <= cap).sort((a, b) => a.n - b.n)[0];
    if (fit) { fit.parts.push({ key: g.key, items, split: false }); fit.n += sz; return; }
    /* still whole if the lightest slot ends up at most 30% over the average: better than cutting off a small piece */
    const light = [...bins].sort((a, b) => a.n - b.n)[0];
    if (light.n + sz <= Math.ceil(target * 1.3)) { light.parts.push({ key: g.key, items, split: false }); light.n += sz; return; }
    /* no slot can take it whole: as few pieces as possible, filling the slots with the most room first (up to 15% over the average) */
    let rest = items; const order = [...bins].sort((a, b) => a.n - b.n);
    for (const b of order) { if (!rest.length) break; let take = Math.min(rest.length, Math.max(0, cap - b.n)); if (!take) continue;
      if (rest.length - take <= 2) take = rest.length;   // never leave a piece of 1-2 centers behind
      b.parts.push({ key: g.key, items: rest.slice(0, take), split: true }); b.n += take; rest = rest.slice(take); }
    if (rest.length) { order[0].parts.push({ key: g.key, items: rest, split: true }); order[0].n += rest.length; }
  });
  return { bins, target };
}
const alcGroup = (list, f) => { const m = new Map(); list.forEach(c => { const k = f(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); }); return [...m].map(([key, items]) => ({ key, items })); };
/* the person most of a slot's centers already had: carried over as the slot's name */
const alcMost = (items, f) => { const c = {}; items.forEach(x => { const v = f(x); if (v) c[v] = (c[v] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };

/* a person carried over from before goes to one slot only: the slot where he has the most centers */
function alcCarry(bins, f, names, prefix) {
  const cand = [];
  bins.forEach((b, i) => { const c = {}; b.parts.forEach(pt => pt.items.forEach(x => { const v = x[f]; if (v) c[v] = (c[v] || 0) + 1; })); Object.entries(c).forEach(([id, n]) => cand.push({ i, id, n })); });
  const usedSlot = new Set(Object.keys(names).filter(k => names[k]).map(k => +k.slice(prefix.length) - 1)), usedId = new Set(Object.values(names).filter(Boolean));
  cand.sort((a, b) => b.n - a.n).forEach(x => { const s = prefix + (x.i + 1); if (s in names || usedSlot.has(x.i) || usedId.has(x.id)) return; names[s] = x.id; usedSlot.add(x.i); usedId.add(x.id); });
  bins.forEach((b, i) => { const s = prefix + (i + 1); if (!(s in names)) names[s] = ''; });
}
function alcPlanRM() {
  ALC.saved = false;
  const C = alcCenters(ALC.p, ALC.svc), n = Math.max(1, Math.min(60, Math.round(+ALC.nrm || 1)));
  const r = alcPack(alcGroup(C, c => c.city + (c.state ? ', ' + c.state : '')), n, ALC.pinRm);
  ALC.rmPlan = r; ALC.cs = C;
  r.bins.forEach((b, i) => { const s = 'RM' + (i + 1); b.slot = s; b.parts.forEach(pt => pt.items.forEach(c => { c.newRm = s; })); });
  alcCarry(r.bins, 'rm', ALC.rmNames, 'RM');
}
function alcPlanAM() {
  ALC.saved = false;
  const per = Math.max(1, Math.round(+ALC.perAm || 12)); ALC.amPlan = [];
  ALC.rmPlan.bins.forEach(b => {
    const mine = b.parts.flatMap(pt => pt.items), na = Math.max(1, Math.ceil(mine.length / per));
    const r = alcPack(alcGroup(mine, c => c.vendor + ' · ' + c.city), na, (ALC.pinAm || {})[b.slot]);
    const nm = {}; alcCarry(r.bins, 'am', nm, 'AM');
    r.bins.forEach((a, i) => { a.slot = 'AM' + (i + 1); a.parts.forEach(pt => pt.items.forEach(c => { c.newAm = a.slot; })); a.name = nm[a.slot] || ''; });
    ALC.amPlan.push({ rm: b.slot, bins: r.bins });
  });
}

/* ---- the window ---- */
function alcOpen(svc, title, tab) {
  const p = getP(S.pid); if (!p) return toast('Select a project first.', true);
  ALC = { p, svc, title, tab: tab || (alcCanPlan(p, svc) ? 'plan' : 'slots'), nrm: 3, perAm: 12, okRM: false, rmNames: {}, f: {}, page: 0 };
  const C = alcCenters(p, svc), have = alcSortSlots(C.map(c => c.rmSlot));
  if (have.length) ALC.nrm = have.length;
  if (ALC.tab === 'plan') alcPlanRM();
  openModal(`RM / AM allocation - ${title} (${svc})`, alcHtml(), `<button class="btn" onclick="ALC=null;closeModal();render()">Close</button>`, true);
}
const alcRedraw = () => { const b = $('#mb'); if (b && ALC) b.innerHTML = alcHtml(); };
function alcTab(t) { ALC.tab = t; if (t === 'plan' && !ALC.rmPlan) alcPlanRM(); alcRedraw(); }

function alcHtml() {
  const canPlan = alcCanPlan(ALC.p, ALC.svc), tabs = [...(canPlan ? [['plan', 'Allocate']] : []), ['slots', 'Name the slots'], ['centers', 'Center allocation']];
  const bar = `<div class="seg" style="margin-bottom:10px">${tabs.map(([k, l]) => `<button class="${ALC.tab === k ? 'on' : ''}" onclick="alcTab('${k}')">${l}</button>`).join('')}</div>`;
  return bar + (ALC.tab === 'plan' ? alcPlanHtml() : ALC.tab === 'slots' ? alcSlotsHtml() : alcCentersHtml());
}
const alcTag = (pt, lvl, rm) => `<span class="tag ${pt.split ? 'amber' : 'green'}" style="margin:2px;cursor:pointer;${ALC.pick && ALC.pick.key === pt.key && ALC.pick.rm === (rm || '') ? 'outline:2px solid var(--brand);' : ''}" title="Drag to another ${lvl === 'am' ? 'AM' : 'RM'} (or click, then pick one)" draggable="true" ondragstart="ALC.pick={lvl:'${lvl}',rm:'${esc(rm || '')}',key:${JSON.stringify(pt.key).replace(/"/g, '&quot;')}};event.dataTransfer.setData('text/plain','x');event.dataTransfer.effectAllowed='move'" onclick="alcPickTag('${lvl}','${esc(rm || '')}',${JSON.stringify(pt.key).replace(/"/g, '&quot;')})">${esc(pt.key)} ${pt.items.length}${pt.split ? ' · split' : ''}${pt.moved ? ' · moved' : ''}</span>`;
/* dropped on a slot row: move the dragged city (RM step) or vendor + city (AM step, same RM only) there, whole */
function alcDrop(lvl, rm, i) { const pk = ALC.pick; if (!pk || pk.lvl !== lvl || (lvl === 'am' && pk.rm !== rm)) { ALC.pick = null; return alcRedraw(); } alcMoveTo(i); }
function alcPickTag(lvl, rm, key) { ALC.pick = ALC.pick && ALC.pick.key === key && ALC.pick.rm === rm ? null : { lvl, rm, key }; alcRedraw(); }
/* move the picked city (step 1) or vendor + city (step 2, within its RM) to slot number i, whole */
/* only the picked group moves; everything else stays where it is (the move is also remembered if the plan is made again) */
function alcShift(bins, key, to) {
  const items = [];
  bins.forEach(b => { b.parts = b.parts.filter(pt => { if (pt.key !== key) return true; items.push(...pt.items); b.n -= pt.items.length; return false; }); });
  bins[to].parts.push({ key, items, split: false, moved: true }); bins[to].n += items.length;
}
function alcMoveTo(i) {
  const pk = ALC.pick; if (!pk) return;
  if (pk.lvl === 'rm') {
    ALC.pinRm = { ...(ALC.pinRm || {}), [pk.key]: i }; alcShift(ALC.rmPlan.bins, pk.key, i);
    ALC.rmPlan.bins.forEach(b => b.parts.forEach(pt => pt.items.forEach(c => { c.newRm = b.slot; })));
  } else {
    ALC.pinAm = ALC.pinAm || {}; ALC.pinAm[pk.rm] = { ...(ALC.pinAm[pk.rm] || {}), [pk.key]: i };
    const x = ALC.amPlan.find(y => y.rm === pk.rm); alcShift(x.bins, pk.key, i);
    x.bins.forEach(a => a.parts.forEach(pt => pt.items.forEach(c => { c.newAm = a.slot; })));
  }
  ALC.pick = null; alcRedraw();
}
function alcMoveBar(lvl) {
  const pk = ALC.pick; if (!pk || pk.lvl !== lvl) return '';
  const slots = lvl === 'rm' ? ALC.rmPlan.bins.map(b => b.slot) : ((ALC.amPlan || []).find(x => x.rm === pk.rm) || { bins: [] }).bins.map(a => a.slot);
  return `<div class="row" style="gap:6px;align-items:center;margin:8px 0;padding:8px 10px;border:1px dashed var(--line-2);border-radius:10px"><span>Move <b>${esc(pk.key)}</b>${lvl === 'am' ? ' (under ' + esc(pk.rm) + ')' : ''} whole to</span>
    ${slots.map((s, i) => `<button class="btn ghost sm" onclick="alcMoveTo(${i})">${s}</button>`).join('')}<button class="btn ghost sm" onclick="ALC.pick=null;alcRedraw()">Cancel</button></div>`;
}
const alcSel = (list, cur, on, blank) => `<select onchange="${on}"><option value="">${esc(blank)}</option>${list.map(e => `<option value="${esc(e.id)}" ${e.id === cur ? 'selected' : ''}>${esc(e.name)}${isSrAM(e.role) ? ' (Sr AM)' : ''}</option>`).join('')}</select>`;

function alcPlanHtml() {
  const r = ALC.rmPlan, total = ALC.cs.length, splitCities = new Set(r.bins.flatMap(b => b.parts.filter(pt => pt.split).map(pt => pt.key))).size;
  let h = `<div class="card"><h3 style="margin:0 0 6px">1 · RM allocation ${ALC.okRM ? '<span class="tag green">approved</span>' : '<span class="tag">preview</span>'}</h3>
    <div class="row" style="gap:8px;align-items:center"><label class="muted">Available RMs</label><input type="number" min="1" max="60" style="width:80px" value="${ALC.nrm}" ${ALC.okRM ? 'disabled' : ''} onchange="ALC.nrm=this.value;ALC.rmNames={};ALC.pick=null;alcPlanRM();alcRedraw()">
    <span class="muted">${total} centers · about ${r.target} per RM (can vary). Cities are kept with one RM; ${splitCities ? `<b>${splitCities} city split</b> (no other way to balance)` : 'no city split'}.</span></div>
    <div class="tw"><table><thead><tr><th>RM slot</th><th>RM (optional now, PM names it)</th><th class="num">Centers</th><th>Cities (centers)</th></tr></thead><tbody>${r.bins.map((b, bi) => `<tr ${ALC.okRM ? '' : `ondragover="event.preventDefault();this.style.background='var(--chip)'" ondragleave="this.style.background=''" ondrop="event.preventDefault();this.style.background='';alcDrop('rm','',${bi})"`}><td><b>${b.slot}</b></td>
      <td>${alcSel(rmEmps(), ALC.rmNames[b.slot], `ALC.rmNames['${b.slot}']=this.value`, '— not known yet —')}</td><td class="num"><b>${b.n}</b></td><td style="white-space:normal;min-width:420px">${b.parts.map(pt => ALC.okRM ? alcTag(pt, 'rm').replace('cursor:pointer;', '').replace(/onclick="[^"]*"/, '') : alcTag(pt, 'rm')).join('')}</td></tr>`).join('')}</tbody></table></div>
    ${ALC.okRM ? '' : alcMoveBar('rm')}${ALC.okRM ? '' : '<p class="muted" style="margin:6px 0 0">Drag a city onto another RM row (or click it, then pick the RM) to move it whole. Moved cities stay where you put them when you change the number of RMs.</p>'}
    <div class="row" style="justify-content:flex-end;margin-top:8px">${ALC.okRM ? `<button class="btn ghost" onclick="ALC.okRM=false;ALC.amPlan=null;ALC.pick=null;alcRedraw()">Change RM allocation</button>` : `<button class="btn or" onclick="ALC.okRM=true;alcPlanAM();alcRedraw()">Approve RM allocation</button>`}</div></div>`;
  if (ALC.okRM) {
    const amN = ALC.amPlan.reduce((s, x) => s + x.bins.length, 0), sv = ALC.amPlan.reduce((s, x) => s + x.bins.reduce((t, a) => t + a.parts.filter(pt => pt.split).length, 0), 0);
    h += `<div class="card"><h3 style="margin:0 0 6px">2 · AM allocation <span class="tag">preview</span></h3>
      <div class="row" style="gap:8px;align-items:center"><label class="muted">Centers per AM</label><input type="number" min="1" max="200" style="width:80px" value="${ALC.perAm}" onchange="ALC.perAm=this.value;ALC.pinAm={};ALC.pick=null;alcPlanAM();alcRedraw()">
      <span class="muted">${amN} AMs in all. Vendor + city groups are kept with one AM; ${sv ? `<b>${sv} part(s) split</b> (no other way)` : 'no vendor + city split'}. AM numbers start at 1 under each RM; each RM names his AMs later.</span></div>
      <div class="tw"><table><thead><tr><th>RM</th><th>AM slot</th><th class="num">Centers</th><th>Vendor + city (centers)</th></tr></thead><tbody>${ALC.amPlan.map(x => x.bins.map((a, i) => `<tr${i ? '' : ' style="border-top:2px solid var(--line-2)"'} ondragover="if(ALC.pick&&ALC.pick.rm==='${x.rm}'){event.preventDefault();this.style.background='var(--chip)'}" ondragleave="this.style.background=''" ondrop="event.preventDefault();this.style.background='';alcDrop('am','${x.rm}',${i})">
        <td>${i ? '' : `<b>${x.rm}</b>${ALC.rmNames[x.rm] ? ' · ' + esc(alcEmpName(ALC.rmNames[x.rm])) : ''} <small class="muted">(${x.bins.length} AMs)</small>`}</td><td>${a.slot}${a.name ? ' · ' + esc(alcEmpName(a.name)) : ''}</td><td class="num"><b>${a.n}</b></td><td style="white-space:normal;min-width:420px">${a.parts.map(pt => alcTag(pt, 'am', x.rm)).join('')}${a.n ? '' : '<small class="muted">empty: dropped when saved, the other AMs are numbered again</small>'}</td></tr>`).join('')).join('')}</tbody></table></div>
      ${alcMoveBar('am')}<p class="muted" style="margin:6px 0 0">Drag a vendor + city onto another AM row of the same RM (or click it, then pick the AM) to move it whole.</p>
      <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn or" onclick="alcApply()">Approve AM allocation and save</button></div></div>`;
  }
  return h;
}

/* save the approved plan on every center of the service */
function alcApply() {
  const { p, svc } = ALC, pa = asgMapW(p, svc), n = ALC.cs.length;
  if (!confirm(`Save this allocation for ${n} ${svc} centers?\n\nEvery center gets its RM slot and AM slot. Centers keep a person only where the slot has one (people who already had most of a slot's centers were kept as its name).`)) return;
  /* slots left empty by moves are dropped and the rest numbered again from 1 (RM1.., and AM1.. under each RM) */
  const rmMap = {}, amMap = {}; let ri = 0;
  ALC.rmPlan.bins.forEach(b => { if (b.n > 0) rmMap[b.slot] = 'RM' + (++ri); });
  ALC.amPlan.forEach(x => { let ai = 0; x.bins.forEach(a => { if (a.n > 0) amMap[x.rm + '|' + a.slot] = 'AM' + (++ai); }); });
  const rmNames = {}; Object.entries(rmMap).forEach(([o, nw]) => { rmNames[nw] = ALC.rmNames[o] || ''; });
  const amName = {}; ALC.amPlan.forEach(x => x.bins.forEach(a => { if (amMap[x.rm + '|' + a.slot]) amName[rmMap[x.rm] + '|' + amMap[x.rm + '|' + a.slot]] = a.name || ''; }));
  ALC.cs.forEach(c => { const am = amMap[c.newRm + '|' + c.newAm]; c.newRm = rmMap[c.newRm] || c.newRm; c.newAm = am || c.newAm; });
  ALC.rmNames = rmNames;
  ALC.cs.forEach(c => {
    const a = (pa[c.code] = pa[c.code] || {}), rmP = ALC.rmNames[c.newRm] || '', amP = amName[c.newRm + '|' + c.newAm] || '';
    a.rmSlot = c.newRm; a.amSlot = c.newAm;
    if (rmP) { a.rm = rmP; delete a.rmN; } else { delete a.rm; delete a.rmN; }
    if (amP) { a.am = amP; a.amId = amP; } else { delete a.am; delete a.amId; }
  });
  save(); DATA_REV++; ALC.saved = true;
  toast(`Allocation saved: ${Object.keys(rmMap).length} RM slots and ${Object.keys(amName).length} AM slots on ${n} centers.`);
  ALC.tab = 'slots'; alcRedraw();
}

/* ---- naming the slots: PM -> RM slots, the RM -> his AM slots ---- */
function alcSlots() {
  const C = alcCenters(ALC.p, ALC.svc), out = [];
  alcSortSlots(C.map(c => c.rmSlot)).forEach(rs => {
    const mine = C.filter(c => c.rmSlot === rs), ams = alcSortSlots(mine.map(c => c.amSlot));
    out.push({ rs, n: mine.length, rm: alcMost(mine, c => c.rm), mixedRm: new Set(mine.map(c => c.rm)).size > 1,
      ams: ams.map(s => { const it = mine.filter(c => c.amSlot === s); return { s, n: it.length, am: alcMost(it, c => c.am), mixed: new Set(it.map(c => c.am)).size > 1 }; }),
      noAm: mine.filter(c => !c.amSlot).length });
  });
  return { list: out, free: C.filter(c => !c.rmSlot).length };
}
function alcSlotsHtml() {
  const { list, free } = alcSlots(), canRM = alcCanPlan(ALC.p, ALC.svc);
  if (!list.length) return `<div class="empty">No slots yet for ${esc(ALC.svc)}.${canRM ? ' Use <b>Allocate</b> first.' : ' The PM allocates RM / AM first.'}</div>`;
  const canAM = x => canRM || (ROLE === 'RM' && !!MY_ID && x.rm === MY_ID);
  return `<div class="row" style="gap:8px;margin:0 0 8px;flex-wrap:wrap"><button class="btn ghost sm" onclick="alcTplNames()">Template (fill RM / AM names)</button><input type="file" id="alc_nf" accept=".xlsx,.xls,.csv" style="width:auto"><button class="btn or sm" onclick="alcUpNames()">Upload names</button></div>
    <p class="muted" style="margin:0 0 8px">The PM names the RM slots; each RM names the AM slots under him. A name is put on every center of the slot. Yellow = not named yet.${free ? ` <b>${free} center(s) have no RM slot</b> (see Center allocation).` : ''}</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px">${list.map(x => `<div class="card" style="margin:0">
      <div class="row" style="justify-content:space-between"><b>${x.rs}</b><span class="muted">${x.n} centers</span></div>
      <div class="row" style="gap:6px;align-items:center;margin-top:6px"><span style="width:44px">RM</span>${canRM ? alcSel(rmEmps(), x.rm, `alcName('rm','${x.rs}','',this.value)`, '— not known yet —') : `<span class="tag ${x.rm ? 'green' : 'amber'}">${esc(alcEmpName(x.rm) || x.rs)}</span>`}${x.mixedRm ? ' <small class="muted">mixed</small>' : ''}</div>
      ${x.ams.map(a => `<div class="row" style="gap:6px;align-items:center;margin-top:4px"><span style="width:44px">${a.s}</span>${canAM(x) ? alcSel(amEmps(), a.am, `alcName('am','${x.rs}','${a.s}',this.value)`, '— not known yet —') : `<span class="tag ${a.am ? 'green' : 'amber'}">${esc(alcEmpName(a.am) || a.s)}</span>`}<small class="muted">${a.n}${a.mixed ? ' · mixed' : ''}</small></div>`).join('')}
      ${x.noAm ? `<div class="muted" style="margin-top:4px">${x.noAm} center(s) without an AM slot</div>` : ''}</div>`).join('')}</div>`;
}
function alcName(f, rs, as, id) {
  const pa = asgMapW(ALC.p, ALC.svc); let n = 0;
  Object.keys(pa).forEach(code => { const a = pa[code]; if (!a || a.rmSlot !== rs || (f === 'am' && a.amSlot !== as)) return;
    if (f === 'rm') { if (id) { a.rm = id; delete a.rmN; } else { delete a.rm; delete a.rmN; } } else { if (!canAssign('am', a)) return; if (id) { a.am = id; a.amId = id; } else { delete a.am; delete a.amId; } } n++; });
  save(); DATA_REV++; toast(`${f === 'rm' ? rs : rs + ' ' + as}: ${id ? alcEmpName(id) : 'name removed'} on ${n} center(s).`); alcRedraw();
}

/* [37] bulk naming: a template with one row per AM slot (RM1 / AM1 ... until a name is filled), with its vendors and cities;
   the PM / RM fills the names (or Emp IDs) and uploads it. Only rows whose name changed are applied; the usual rights apply. */
function alcTplNames() {
  const C = alcCenters(ALC.p, ALC.svc), aoa = [['RM Slot', 'RM Name (or Emp ID)', 'AM Slot', 'AM Name (or Emp ID)', 'Vendor(s)', 'City(s)', 'State(s)', 'Centers']];
  alcSortSlots(C.map(c => c.rmSlot)).forEach(rs => { const mine = C.filter(c => c.rmSlot === rs), rmN = alcEmpName(alcMost(mine, c => c.rm)) || rs;
    const ams = alcSortSlots(mine.map(c => c.amSlot)); (ams.length ? ams : ['']).forEach(as => { const it = as ? mine.filter(c => c.amSlot === as) : mine, u = k => [...new Set(it.map(c => c[k]).filter(Boolean))].sort().join(', ');
      aoa.push([rs, rmN, as, as ? (alcEmpName(alcMost(it, c => c.am)) || as) : '', u('vendor'), u('city'), u('state'), it.length]); }); });
  if (aoa.length === 1) return toast('No slots yet: use Allocate first.', true);
  const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [{ wch: 9 }, { wch: 26 }, { wch: 9 }, { wch: 26 }, { wch: 40 }, { wch: 30 }, { wch: 20 }, { wch: 9 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Names'); XLSX.writeFile(wb, `${ALC.p.code.replace(/[\\/]/g, '_')}_${ALC.svc}_RM_AM_names.xlsx`);
}
function alcUpNames() {
  const f = $('#alc_nf').files[0]; if (!f) return toast('Choose the filled template first.', true);
  const rd = new FileReader(); rd.onload = ev => {
    let rows; try { const wb = xlRead(ev.target.result); rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' }); } catch (e) { return toast('Could not read the file.', true); }
    const g = (r, re) => { const k = Object.keys(r).find(x => re.test(x)); return k ? String(r[k]).trim() : ''; };
    const slotRe = /^(RM|AM)\s*\d+$/i, done = [], miss = [], rmDone = new Set();
    rows.forEach(r => { const rs = g(r, /^rm\s*slot/i), as = g(r, /^am\s*slot/i), rn = g(r, /^rm\s*name/i), an = g(r, /^am\s*name/i); if (!rs) return;
      if (rn && !slotRe.test(rn) && !rmDone.has(rs) && alcCanPlan(ALC.p, ALC.svc)) { const m = empMatch(rmEmps(), rn); if (m.e) { alcName('rm', rs, '', m.e.id); done.push(rs + ': ' + m.e.name); rmDone.add(rs); } else if (!m.skip) miss.push(rs + ': ' + rn); }
      if (as && an && !slotRe.test(an)) { const m = empMatch(amEmps(), an); if (m.e) { alcName('am', rs, as, m.e.id); done.push(rs + ' ' + as + ': ' + m.e.name); } else if (!m.skip) miss.push(rs + ' ' + as + ': ' + an); } });
    $('#alc_nf').value = ''; alcRedraw();
    openModal('Names uploaded', `<p>${done.length} slot name(s) applied.</p>${miss.length ? `<p><b>${miss.length} name(s) not found in People DB</b> (nothing changed for them):</p><ul>${miss.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, '<button class="btn or" onclick="closeModal()">OK</button>');
  }; rd.readAsArrayBuffer(f);
}

/* ---- center allocation: every center with its slots; the PM moves centers (one by one, or all the filtered ones) ---- */
/* while a plan is open and not saved yet, Center allocation shows that plan (marked as preview) rather than what is saved */
function alcPreviewCenters() {
  if (!ALC.rmPlan || ALC.saved) return null;
  const amName = {}; (ALC.okRM && ALC.amPlan || []).forEach(x => x.bins.forEach(a => { amName[x.rm + '|' + a.slot] = a.name || ''; }));
  return ALC.cs.map(c => ({ ...c, rmSlot: c.newRm || '', rm: ALC.rmNames[c.newRm] || '', amSlot: ALC.okRM ? (c.newAm || '') : '', am: ALC.okRM ? (amName[c.newRm + '|' + c.newAm] || '') : '' }));
}
function alcCentersHtml() {
  const PV = alcPreviewCenters(), C = PV || alcCenters(ALC.p, ALC.svc), f = ALC.f, canMove = !PV && alcCanPlan(ALC.p, ALC.svc);
  const rms = alcSortSlots(C.map(c => c.rmSlot)), ams = alcSortSlots(C.map(c => c.amSlot)), u = k => [...new Set(C.map(c => c[k]).filter(Boolean))].sort();
  const sel = (k, list, all, lab) => `<select onchange="ALC.f.${k}=this.value;ALC.page=0;alcRedraw()"><option value="">${all}</option>${list.map(v => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(lab ? lab(v) : v)}</option>`).join('')}</select>`;
  const lab = s => { const it = C.filter(c => c.rmSlot === s); const nm = alcEmpName(alcMost(it, c => c.rm)); return s + (nm ? ' · ' + nm : ''); };
  const L = C.filter(c => (!f.rm || (f.rm === '-' ? !c.rmSlot : c.rmSlot === f.rm)) && (!f.am || c.amSlot === f.am) && (!f.city || c.city === f.city) && (!f.vendor || c.vendor === f.vendor));
  const per = 200, pages = Math.max(1, Math.ceil(L.length / per)), pg = Math.min(ALC.page || 0, pages - 1), show = L.slice(pg * per, pg * per + per);
  const slotSel = (c, k, list) => `<select onchange="alcMove(['${esc(c.code)}'],'${k}',this.value)"><option value="">—</option>${list.map(s => `<option ${c[k] === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  const amList = Array.from({ length: Math.max(ams.length, 1) + 1 }, (_, i) => 'AM' + (i + 1)), rmList = Array.from({ length: rms.length + 1 }, (_, i) => 'RM' + (i + 1));
  const banner = PV ? `<div class="card" style="margin:0 0 8px;border-color:var(--warn,#d68c00)"><b>Preview: not saved yet.</b> This is the plan from <b>Allocate</b>${ALC.okRM ? '' : ' (RM step only; AM slots appear after you approve the RM allocation)'}. It is saved with <b>Approve AM allocation and save</b>; until then the sheets keep the earlier allocation. Move cities / vendors by dragging them in <b>Allocate</b>.</div>` : '';
  return banner + `<div class="row" style="flex-wrap:wrap;gap:8px;align-items:center">${sel('rm', ['-', ...rms], 'All RM slots', v => v === '-' ? 'No RM slot' : lab(v))}${sel('am', ams, 'All AM slots')}${sel('city', u('city'), 'All cities')}${sel('vendor', u('vendor'), 'All vendors')}
      <span class="muted">${L.length} center(s)</span><button class="btn ghost sm" onclick="alcExport()">Export</button></div>
    ${canMove && L.length ? `<div class="row" style="gap:6px;align-items:center;margin-top:8px"><span class="muted">Move these ${L.length} centers to</span>
      <select id="alc_mrm"><option value="">RM slot…</option>${rmList.map(s => `<option>${s}</option>`).join('')}</select><select id="alc_mam"><option value="">AM slot…</option>${amList.map(s => `<option>${s}</option>`).join('')}</select>
      <button class="btn ghost sm" onclick="alcMoveFiltered()">Move</button><small class="muted">The people of the new slots are put on them.</small></div>` : ''}
    <div class="tw" style="margin-top:8px"><table><thead><tr><th>Center</th><th>City</th><th>Vendor</th><th>RM slot</th><th>RM</th><th>AM slot</th><th>AM</th></tr></thead><tbody>${show.map(c => `<tr><td>${esc(c.code)}</td><td>${esc(c.city)}</td><td>${esc(c.vendor)}</td>
      <td>${canMove ? slotSel(c, 'rmSlot', rmList) : esc(c.rmSlot)}</td><td>${esc(alcEmpName(c.rm))}</td><td>${canMove ? slotSel(c, 'amSlot', amList) : esc(c.amSlot)}</td><td>${esc(alcEmpName(c.am))}</td></tr>`).join('')}</tbody></table></div>
    ${pages > 1 ? `<div class="row" style="justify-content:flex-end;gap:6px;margin-top:6px"><button class="btn ghost sm" ${pg ? '' : 'disabled'} onclick="ALC.page=${pg - 1};alcRedraw()">Previous</button><span class="muted">Page ${pg + 1} of ${pages}</span><button class="btn ghost sm" ${pg + 1 < pages ? '' : 'disabled'} onclick="ALC.page=${pg + 1};alcRedraw()">Next</button></div>` : ''}`;
}
/* move centers to a slot: they take the person the slot already has (RM: any center of the slot; AM: same RM slot + AM slot) */
function alcMove(codes, k, slot) {
  if (!alcCanPlan(ALC.p, ALC.svc)) return toast('Only the PM moves centers between slots.', true);
  const pa = asgMapW(ALC.p, ALC.svc), all = Object.values(pa);
  codes.forEach(code => {
    const a = (pa[code] = pa[code] || {});
    if (k === 'rmSlot') { if (!slot) { delete a.rmSlot; delete a.rm; return; } a.rmSlot = slot; const who = alcMost(all.filter(x => x && x !== a && x.rmSlot === slot), x => x.rm); if (who) { a.rm = who; delete a.rmN; } else delete a.rm;
      const am = alcMost(all.filter(x => x && x !== a && x.rmSlot === slot && x.amSlot === a.amSlot), x => x.am); if (am) { a.am = am; a.amId = am; } else { delete a.am; delete a.amId; } }
    else { if (!slot) { delete a.amSlot; delete a.am; delete a.amId; return; } a.amSlot = slot; const am = alcMost(all.filter(x => x && x !== a && x.rmSlot === a.rmSlot && x.amSlot === slot), x => x.am); if (am) { a.am = am; a.amId = am; } else { delete a.am; delete a.amId; } }
  });
  save(); DATA_REV++; alcRedraw();
}
function alcMoveFiltered() {
  const rs = ($('#alc_mrm') || {}).value, as = ($('#alc_mam') || {}).value; if (!rs && !as) return toast('Pick an RM slot and / or an AM slot.', true);
  const C = alcCenters(ALC.p, ALC.svc), f = ALC.f, L = C.filter(c => (!f.rm || (f.rm === '-' ? !c.rmSlot : c.rmSlot === f.rm)) && (!f.am || c.amSlot === f.am) && (!f.city || c.city === f.city) && (!f.vendor || c.vendor === f.vendor)).map(c => c.code);
  if (!confirm(`Move ${L.length} center(s) to ${[rs, as].filter(Boolean).join(' / ')}?`)) return;
  if (rs) alcMove(L, 'rmSlot', rs); if (as) alcMove(L, 'amSlot', as);
  toast(`${L.length} center(s) moved.`);
}
function alcExport() {
  const C = alcPreviewCenters() || alcCenters(ALC.p, ALC.svc), aoa = [['Center', 'State', 'City', 'Vendor', 'RM slot', 'RM', 'AM slot', 'AM']];
  C.forEach(c => aoa.push([c.code, c.state, c.city, c.vendor, c.rmSlot, alcEmpName(c.rm), c.amSlot, alcEmpName(c.am)]));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Allocation');
  XLSX.writeFile(wb, `${ALC.p.code.replace(/[\\/]/g, '_')}_${ALC.svc}_RM_AM_allocation.xlsx`);
}

/* ---- the RM / AM cells of an OP / Guard / CSO List row: slot names (or people) joined with "/", centers in brackets ---- */
function grpSlotCell(f, r, p) {
  const m = asgMap(p || GRPC.p, r.svc), parts = new Map();
  r.centers.forEach(c => { const a = m[c.code] || {};
    const key = f === 'rm' ? (a.rm ? 'p:' + a.rm : a.rmSlot ? 's:' + a.rmSlot : a.rmN ? 'n:' + a.rmN : '')
      : (a.am ? 'p:' + a.am : a.amSlot ? 's:' + (a.rmSlot || '') + ' ' + a.amSlot : '');
    parts.set(key, (parts.get(key) || 0) + 1); });
  const multi = parts.size > 1, rmSlots = new Set(r.centers.map(c => (m[c.code] || {}).rmSlot).filter(Boolean)).size > 1;
  return [...parts].sort((a, b) => (a[0] === '') - (b[0] === '') || b[1] - a[1]).map(([k, n]) => {
    const t = k.slice(0, 2), v = k.slice(2), label = !k ? 'Unassigned' : t === 'p:' ? alcEmpName(v) || v : t === 'n:' ? v : (f === 'am' && !rmSlots ? v.split(' ').pop() : v.trim());
    return `<span class="tag ${!k ? 'red' : t === 's:' ? 'amber' : 'green'}" style="white-space:nowrap">${esc(label)}${multi ? ' (' + n + ')' : ''}</span>`; }).join(' / ');
}
const grpSlotText = (f, r, p) => grpSlotCell(f, r, p).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');
