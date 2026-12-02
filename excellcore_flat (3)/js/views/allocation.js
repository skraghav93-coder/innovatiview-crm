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
function alcPack(groups, n) {
  const total = groups.reduce((s, g) => s + g.items.length, 0), target = Math.ceil(total / n), cap = Math.ceil(target * 1.15);
  const bins = Array.from({ length: n }, () => ({ n: 0, parts: [] }));
  [...groups].sort((a, b) => b.items.length - a.items.length || a.key.localeCompare(b.key)).forEach(g => {
    const items = [...g.items].sort((a, b) => a.pin.localeCompare(b.pin) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true })), sz = items.length;
    const fit = bins.filter(b => b.n + sz <= cap).sort((a, b) => a.n - b.n)[0];
    if (fit) { fit.parts.push({ key: g.key, items, split: false }); fit.n += sz; return; }
    let rest = items; const order = [...bins].sort((a, b) => a.n - b.n);
    order.forEach((b, i) => { if (!rest.length) return; const take = i === order.length - 1 ? rest.length : Math.max(0, Math.min(rest.length, target - b.n)); if (!take) return;
      b.parts.push({ key: g.key, items: rest.slice(0, take), split: true }); b.n += take; rest = rest.slice(take); });
    if (rest.length) { order[0].parts.push({ key: g.key, items: rest, split: true }); order[0].n += rest.length; }
  });
  return { bins, target };
}
const alcGroup = (list, f) => { const m = new Map(); list.forEach(c => { const k = f(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); }); return [...m].map(([key, items]) => ({ key, items })); };
/* the person most of a slot's centers already had: carried over as the slot's name */
const alcMost = (items, f) => { const c = {}; items.forEach(x => { const v = f(x); if (v) c[v] = (c[v] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };

function alcPlanRM() {
  const C = alcCenters(ALC.p, ALC.svc), n = Math.max(1, Math.min(60, Math.round(+ALC.nrm || 1)));
  const r = alcPack(alcGroup(C, c => c.city + (c.state ? ', ' + c.state : '')), n);
  ALC.rmPlan = r; ALC.cs = C;
  r.bins.forEach((b, i) => { const s = 'RM' + (i + 1); b.slot = s; b.parts.forEach(pt => pt.items.forEach(c => { c.newRm = s; }));
    if (!(s in ALC.rmNames)) ALC.rmNames[s] = alcMost(b.parts.flatMap(pt => pt.items), c => c.rm); });
}
function alcPlanAM() {
  const per = Math.max(1, Math.round(+ALC.perAm || 12)); ALC.amPlan = [];
  ALC.rmPlan.bins.forEach(b => {
    const mine = b.parts.flatMap(pt => pt.items), na = Math.max(1, Math.ceil(mine.length / per));
    const r = alcPack(alcGroup(mine, c => c.vendor + ' · ' + c.city), na);
    r.bins.forEach((a, i) => { a.slot = 'AM' + (i + 1); a.parts.forEach(pt => pt.items.forEach(c => { c.newAm = a.slot; })); a.name = alcMost(a.parts.flatMap(pt => pt.items), c => c.am); });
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
const alcTag = pt => `<span class="tag ${pt.split ? 'amber' : 'green'}" style="margin:2px">${esc(pt.key)} ${pt.items.length}${pt.split ? ' · split' : ''}</span>`;
const alcSel = (list, cur, on, blank) => `<select onchange="${on}"><option value="">${esc(blank)}</option>${list.map(e => `<option value="${esc(e.id)}" ${e.id === cur ? 'selected' : ''}>${esc(e.name)}${isSrAM(e.role) ? ' (Sr AM)' : ''}</option>`).join('')}</select>`;

function alcPlanHtml() {
  const r = ALC.rmPlan, total = ALC.cs.length, splitCities = new Set(r.bins.flatMap(b => b.parts.filter(pt => pt.split).map(pt => pt.key))).size;
  let h = `<div class="card"><h3 style="margin:0 0 6px">1 · RM allocation ${ALC.okRM ? '<span class="tag green">approved</span>' : '<span class="tag">preview</span>'}</h3>
    <div class="row" style="gap:8px;align-items:center"><label class="muted">Available RMs</label><input type="number" min="1" max="60" style="width:80px" value="${ALC.nrm}" ${ALC.okRM ? 'disabled' : ''} onchange="ALC.nrm=this.value;ALC.rmNames={};alcPlanRM();alcRedraw()">
    <span class="muted">${total} centers · about ${r.target} per RM (can vary). Cities are kept with one RM; ${splitCities ? `<b>${splitCities} city split</b> (no other way to balance)` : 'no city split'}.</span></div>
    <div class="tw"><table><thead><tr><th>RM slot</th><th>RM (optional now, PM names it)</th><th>Cities (centers)</th><th class="num">Centers</th></tr></thead><tbody>${r.bins.map(b => `<tr><td><b>${b.slot}</b></td>
      <td>${alcSel(rmEmps(), ALC.rmNames[b.slot], `ALC.rmNames['${b.slot}']=this.value`, '— not known yet —')}</td><td>${b.parts.map(alcTag).join('')}</td><td class="num">${b.n}</td></tr>`).join('')}</tbody></table></div>
    <div class="row" style="justify-content:flex-end;margin-top:8px">${ALC.okRM ? `<button class="btn ghost" onclick="ALC.okRM=false;ALC.amPlan=null;alcRedraw()">Change RM allocation</button>` : `<button class="btn or" onclick="ALC.okRM=true;alcPlanAM();alcRedraw()">Approve RM allocation</button>`}</div></div>`;
  if (ALC.okRM) {
    const amN = ALC.amPlan.reduce((s, x) => s + x.bins.length, 0), sv = ALC.amPlan.reduce((s, x) => s + x.bins.reduce((t, a) => t + a.parts.filter(pt => pt.split).length, 0), 0);
    h += `<div class="card"><h3 style="margin:0 0 6px">2 · AM allocation <span class="tag">preview</span></h3>
      <div class="row" style="gap:8px;align-items:center"><label class="muted">Centers per AM</label><input type="number" min="1" max="200" style="width:80px" value="${ALC.perAm}" onchange="ALC.perAm=this.value;alcPlanAM();alcRedraw()">
      <span class="muted">${amN} AMs in all. Vendor + city groups are kept with one AM; ${sv ? `<b>${sv} part(s) split</b> (no other way)` : 'no vendor + city split'}. AM numbers start at 1 under each RM; each RM names his AMs later.</span></div>
      <div class="tw"><table><thead><tr><th>RM</th><th>AM slot</th><th>Vendor + city (centers)</th><th class="num">Centers</th></tr></thead><tbody>${ALC.amPlan.map(x => x.bins.map((a, i) => `<tr${i ? '' : ' style="border-top:2px solid var(--line-2)"'}>
        <td>${i ? '' : `<b>${x.rm}</b>${ALC.rmNames[x.rm] ? ' · ' + esc(alcEmpName(ALC.rmNames[x.rm])) : ''} <small class="muted">(${x.bins.length} AMs)</small>`}</td><td>${a.slot}${a.name ? ' · ' + esc(alcEmpName(a.name)) : ''}</td><td>${a.parts.map(alcTag).join('')}</td><td class="num">${a.n}</td></tr>`).join('')).join('')}</tbody></table></div>
      <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn or" onclick="alcApply()">Approve AM allocation and save</button></div></div>`;
  }
  return h;
}

/* save the approved plan on every center of the service */
function alcApply() {
  const { p, svc } = ALC, pa = asgMapW(p, svc), n = ALC.cs.length;
  if (!confirm(`Save this allocation for ${n} ${svc} centers?\n\nEvery center gets its RM slot and AM slot. Centers keep a person only where the slot has one (people who already had most of a slot's centers were kept as its name).`)) return;
  const amName = {}; ALC.amPlan.forEach(x => x.bins.forEach(a => { amName[x.rm + '|' + a.slot] = a.name || ''; }));
  ALC.cs.forEach(c => {
    const a = (pa[c.code] = pa[c.code] || {}), rmP = ALC.rmNames[c.newRm] || '', amP = amName[c.newRm + '|' + c.newAm] || '';
    a.rmSlot = c.newRm; a.amSlot = c.newAm;
    if (rmP) { a.rm = rmP; delete a.rmN; } else { delete a.rm; delete a.rmN; }
    if (amP) { a.am = amP; a.amId = amP; } else { delete a.am; delete a.amId; }
  });
  save(); DATA_REV++;
  toast(`Allocation saved: ${ALC.rmPlan.bins.length} RM slots and ${Object.keys(amName).length} AM slots on ${n} centers.`);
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
  return `<p class="muted" style="margin:0 0 8px">The PM names the RM slots; each RM names the AM slots under him. A name is put on every center of the slot. Yellow = not named yet.${free ? ` <b>${free} center(s) have no RM slot</b> (see Center allocation).` : ''}</p>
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

/* ---- center allocation: every center with its slots; the PM moves centers (one by one, or all the filtered ones) ---- */
function alcCentersHtml() {
  const C = alcCenters(ALC.p, ALC.svc), f = ALC.f, canMove = alcCanPlan(ALC.p, ALC.svc);
  const rms = alcSortSlots(C.map(c => c.rmSlot)), ams = alcSortSlots(C.map(c => c.amSlot)), u = k => [...new Set(C.map(c => c[k]).filter(Boolean))].sort();
  const sel = (k, list, all, lab) => `<select onchange="ALC.f.${k}=this.value;ALC.page=0;alcRedraw()"><option value="">${all}</option>${list.map(v => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(lab ? lab(v) : v)}</option>`).join('')}</select>`;
  const lab = s => { const it = C.filter(c => c.rmSlot === s); const nm = alcEmpName(alcMost(it, c => c.rm)); return s + (nm ? ' · ' + nm : ''); };
  const L = C.filter(c => (!f.rm || (f.rm === '-' ? !c.rmSlot : c.rmSlot === f.rm)) && (!f.am || c.amSlot === f.am) && (!f.city || c.city === f.city) && (!f.vendor || c.vendor === f.vendor));
  const per = 200, pages = Math.max(1, Math.ceil(L.length / per)), pg = Math.min(ALC.page || 0, pages - 1), show = L.slice(pg * per, pg * per + per);
  const slotSel = (c, k, list) => `<select onchange="alcMove(['${esc(c.code)}'],'${k}',this.value)"><option value="">—</option>${list.map(s => `<option ${c[k] === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  const amList = Array.from({ length: Math.max(ams.length, 1) + 1 }, (_, i) => 'AM' + (i + 1)), rmList = Array.from({ length: rms.length + 1 }, (_, i) => 'RM' + (i + 1));
  return `<div class="row" style="flex-wrap:wrap;gap:8px;align-items:center">${sel('rm', ['-', ...rms], 'All RM slots', v => v === '-' ? 'No RM slot' : lab(v))}${sel('am', ams, 'All AM slots')}${sel('city', u('city'), 'All cities')}${sel('vendor', u('vendor'), 'All vendors')}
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
  const C = alcCenters(ALC.p, ALC.svc), aoa = [['Center', 'State', 'City', 'Vendor', 'RM slot', 'RM', 'AM slot', 'AM']];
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
