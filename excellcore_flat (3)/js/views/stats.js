/* [15] STATS - Quick links: one report per sheet, grouped by RM / AM / Vendor / VM */
/* =====================================================================
   Quick links opens a popup with a separate report for each calling sheet
   (Operator Calling, Mock Calling, TV Data Download Calling, Exam day Calling),
   grouped by RM, AM, Vendor or VM. Calling statuses always come from the
   "Biometric Calling Status" column of the sheet (Biometric, Frisking and CSO
   alike), never from the AI Calling Status column.
   ===================================================================== */

let ST = { dim: 'rm', svc: '', sheet: 'Operator Calling' };   // what the popup is currently showing

const NONE_KEY = { id: '', label: 'Unassigned', sub: '' };
const STAT_KEYS = {
  rm:     (p, c) => { const n = asg(p, c.code).rm; return n ? { id: n, label: n, sub: '' } : NONE_KEY; },
  am:     (p, c) => { const n = asg(p, c.code).am; return n ? { id: n, label: n, sub: asg(p, c.code).rm ? 'RM: ' + asg(p, c.code).rm : '' } : NONE_KEY; },
  vendor: (p, c) => { if (!c.vc) return NONE_KEY; const v = vcOf(c); return { id: c.vc, label: v.holder || c.vc, sub: c.vc + (v.vname ? ' - ' + v.vname : '') }; },
  vm:     (p, c) => c.zm ? { id: c.zm, label: c.zm, sub: '' } : NONE_KEY
};
const STAT_DIMS = [['rm', 'RM wise'], ['am', 'AM wise'], ['vendor', 'Vendor wise'], ['vm', 'VM wise']];
const STAT_FIRST = { rm: 'Regional Manager', am: 'Area Manager', vendor: 'Vendor', vm: 'VM / ZM' };
const STAT_SHEETS = [['Operator Calling', 'Operator Calling'], ['Mock Calling', 'Mock Calling'], ['TV Data Download Calling', 'TV Data Download'], ['Exam day Calling', 'Exam day Calling']];
const stSheets = svc => STAT_SHEETS.filter(([t]) => (svc === 'Biometric' || !BIO_ONLY_TABS.includes(t)) && (typeof spSheet !== 'function' || spSheet(t)));
const YES = v => /^\s*yes\s*$/i.test(String(v || ''));
const FILLED = v => v !== undefined && v !== null && String(v).trim() !== '';
const num10 = v => last10(v).length === 10;

/* ---- what each sheet's report counts. add(a, ...) runs per row; cols are [heading, value, kind] ('pct' columns are totalled from their parts) ---- */
const STAT_DEF = {
  'Operator Calling': {
    init: () => ({ man: 0, rec: 0, nums: 0, sup: 0, opr: 0, dup: 0, st: {}, other: 0, done: 0, under: 0, ageKnown: 0, sqo: 0, sqNot: 0, app: 0, selfie: 0, aadv: 0, tvw: 0 }),
    perCenter(a, p, c, x, ctx) {
      a.man += x.all;
      x.days.forEach((dy, d) => { for (let n = 1; n <= dy.m; n++) {
        const k = `${c.code}|${d}|${n}`, r = ctx.st[k]; if (!r) continue;
        if (r.name) { a.rec++; if (n === 1) a.sup++; else a.opr++; }   /* OP 1 is the Supervisor / Head Guard */
        if (num10(r.num)) a.nums++;
        if (ctx.dup.has(k)) a.dup++;
        const bs = bcsOf(r);
        if (bs) { a.done++; if (CALLS.includes(bs)) a.st[bs] = (a.st[bs] || 0) + 1; else a.other++; }
        const age = opAge(r); if (age) { a.ageKnown++; if (age < 18) a.under++; }
        if (opOnb(r)) a.sqo++; else if (/^(not onboarded|not in seqrview)$/i.test(String(r.sqst || ''))) a.sqNot++;
        if (YES(r.app)) a.app++; if (YES(r.selfie)) a.selfie++; if (r.aadv === 'Valid') a.aadv++; if (YES(r.tvw)) a.tvw++;
      } });
    },
    cols: () => [
      ['Manpower needed', a => a.man], ['Names filled', a => a.rec], ['Numbers filled', a => a.nums], ['Supervisors / Head guards', a => a.sup], ['Operators / Guards', a => a.opr],
      ['Pending to receive', a => mx0(a.man, a.rec)], ['Pending %', a => pct(mx0(a.man, a.rec), a.man), 'pct'],
      ['Duplicate numbers (rows)', a => a.dup],
      ...CALLS.map(s => [s, a => a.st[s] || 0]), ['Other status', a => a.other],
      ['Calling done', a => a.done], ['Calling pending', a => mx0(Math.max(a.rec, a.nums), a.done)], ['Calling done %', a => pct(a.done, Math.max(a.rec, a.nums)), 'pct'],
      ['Going %', a => pct(a.st.Going || 0, a.man), 'pct'],
      ['Underage (< 18)', a => a.under], ['Age not known', a => mx0(Math.max(a.rec, a.nums), a.ageKnown)],
      ['SeQRView onboarded', a => a.sqo], ['Onboarded %', a => pct(a.sqo, Math.max(a.rec, a.nums)), 'pct'], ['SeQRView not onboarded', a => a.sqNot],
      ['Has smartphone / app', a => a.app], ['Selfie received', a => a.selfie], ['Aadhar valid', a => a.aadv], ['Training video watched', a => a.tvw]]
  },
  'Mock Calling': {
    init: () => ({ mcc: 0, mccDone: 0, mat: 0, ma: 0, mrp: 0, fin: 0, ovm: 0, ovs: 0, mcs: 0, lpr: 0, wifi: 0, ci: 0, rmk: 0 }),
    perCenter(a, p, c, x, ctx) {
      const r = ctx.mk[c.code] || {}, m = String(r.mcc || '').trim();
      if (m) { a.mccDone++; if (m.toLowerCase() === 'going') a.mcc++; }
      if (r.mat === 'Delivered') a.mat++; if (YES(r.ma)) a.ma++; if (YES(r.mrp)) a.mrp++; if (YES(r.ovm)) a.ovm++; if (YES(r.ovs)) a.ovs++; if (mockFinal(r) === 'Yes') a.fin++;
      if (FILLED(r.mcs)) a.mcs++; if (YES(r.lpr)) a.lpr++; if (YES(r.wifi)) a.wifi++; if (FILLED(r.ci)) a.ci++; if (FILLED(r.rmk)) a.rmk++;
    },
    cols: () => [
      ['Mock calling done', a => a.mccDone], ['Mock calling pending', a => mx0(a.centers, a.mccDone)], ['Mock confirmed (Going)', a => a.mcc],
      ['Material delivered', a => a.mat], ['Mock done', a => a.ma], ['Mock pending', a => mx0(a.centers, a.ma)], ['Mock pending %', a => pct(mx0(a.centers, a.ma), a.centers), 'pct'],
      ['Mock CSR received (Mock Report)', a => a.mrp], ['Mock CSR pending', a => mx0(a.centers, a.mrp)], ['Final Mock: Yes', a => a.fin], ['Final Mock pending', a => mx0(a.centers, a.fin)],
      ['Mock confirmed by CSUP / Observer', a => a.mcs],
      ['OPS View mock report', a => a.ovm], ['OPS View selfie', a => a.ovs], ['Location photo received', a => a.lpr], ['WIFI available', a => a.wifi],
      ['Center issues', a => a.ci], ['Remock', a => a.rmk]]
  },
  'TV Data Download Calling': {
    init: () => ({ man: 0, dev: 0, dd: 0, tr: 0, ub: 0, less: 0, filled: 0, idr: 0, jkr: 0, tvr: 0 }),
    perCenter(a, p, c, x, ctx) {
      const t = ctx.tv[c.code] || {}; a.man += x.all;
      a.dev += NM(t.dev); a.dd += NM(t.dd); a.tr += NM(t.trd); a.ub += NM(t.ub);
      if (FILLED(t.dd)) { a.filled++; if (NM(t.dd) < x.all) a.less++; }
      if (YES(t.idr)) a.idr++; if (YES(t.jkr)) a.jkr++; if (FILLED(t.tvr)) a.tvr++;
    },
    cols: () => [
      ['Operators', a => a.man], ['Devices', a => a.dev], ['Data downloaded', a => a.dd], ['Download pending', a => mx0(a.dev, a.dd)],
      ['Transactions done', a => a.tr], ['Transactions pending', a => mx0(a.dev, a.tr)], ['Unique devices', a => a.ub],
      ['Centers not updated', a => mx0(a.centers, a.filled)], ['Centers download less than OP', a => a.less],
      ['ID received', a => a.idr], ['Jacket received', a => a.jkr], ['Training video received', a => a.tvr]]
  },
  'Exam day Calling': {
    init: () => ({ rows: 0, man: 0, reached: 0, comp: 0, part: 0, pend: 0, csor: 0, apc: 0, exs: 0, cih: 0, csr: 0 }),
    perCenter(a, p, c, x, ctx) {
      x.days.forEach((dy, d) => {
        const r = ctx.ex[`${c.code}|${d}`] || {}; a.rows++; a.man += dy.m; a.reached += NM(r.mpr);
        const b = bodOf({ ...r, m: dy.m }); if (b === 'Completed') a.comp++; else if (b === 'Partial') a.part++; else a.pend++;
        if (FILLED(r.csor)) a.csor++; if (FILLED(r.apc)) a.apc++; if (YES(r.exs)) a.exs++; if (FILLED(r.cih)) a.cih++;
        if (Object.keys(r).some(k => /^csr\d+$/.test(k) && FILLED(r[k]))) a.csr++;
      });
    },
    cols: () => [
      ['Center-days', a => a.rows], ['Manpower needed', a => a.man], ['Manpower reached', a => a.reached], ['Manpower short', a => mx0(a.man, a.reached)],
      ['Completed', a => a.comp], ['Partial', a => a.part], ['Pending', a => a.pend],
      ['CSO reached', a => a.csor], ['Principal confirmed', a => a.apc], ['CSR received', a => a.csr], ['CSR pending', a => mx0(a.rows, a.csr)],
      ['Exit selfie', a => a.exs], ['Issues highlighted', a => a.cih]]
  }
};

function aggStats(p, svc, dim, sheet) {
  const S0 = S.svc; S.svc = svc;
  try {
    const O = db.opc || {}, sh = n => O[p.code + '|' + svc + '|' + n] || {}, def = STAT_DEF[sheet];
    const ctx = { st: sh('Operator Calling'), mk: sh('Mock Calling'), tv: sh('TV Data Download Calling'), ex: sh('Exam day Calling'),
      dup: sheet === 'Operator Calling' ? statDups(p, svc) : new Set() };
    const g = new Map();
    lst(p).forEach(c => {
      const k = STAT_KEYS[dim](p, c);
      let a = g.get(k.id);
      if (!a) { a = { label: k.label, sub: k.sub, centers: 0, ams: new Set(), ...def.init() }; g.set(k.id, a); }
      a.centers++; const am = asg(p, c.code).am; if (am) a.ams.add(am);
      def.perCenter(a, p, c, calcCenter(p, c), ctx);
    });
    return [...g.values()].sort((a, b) => (a.label === 'Unassigned') - (b.label === 'Unassigned') || String(a.label).localeCompare(b.label));
  } finally { S.svc = S0; }
}

/* rows whose operator number (or SeQRView number) is also on another row for the same exam date: same rule as the red marking on the sheet */
function statDups(p, svc) {
  const st = (db.opc || {})[p.code + '|' + svc + '|Operator Calling'] || {}, seen = new Map(), out = new Set();
  Object.keys(st).forEach(k => { const r = st[k] || {}, d = k.split('|')[1];
    ['num', 'sqn'].forEach(f => { const n = last10(r[f]); if (n.length !== 10) return; const key = d + '|' + n; if (!seen.has(key)) seen.set(key, new Set()); seen.get(key).add(k); }); });
  seen.forEach(v => { if (v.size > 1) v.forEach(k => out.add(k)); });
  return out;
}

function statCols(dim, sheet) {
  const c = [[STAT_FIRST[dim], a => `<b>${esc(a.label)}</b>${a.sub ? `<small>${esc(a.sub)}</small>` : ''}`, null, a => a.label]];
  c.push(['Centers', a => a.centers]);
  if (dim === 'rm') c.push(['AMs', a => a.ams.size, 'nosum']);
  return c.concat(STAT_DEF[sheet].cols());
}

/* totals row: counts are added up; % columns are worked out again from the added-up parts */
function statTotal(rows, sheet) {
  if (!rows.length) return null;
  const t = { label: 'Total', sub: '', ams: new Set(), st: {} };
  rows.forEach(a => Object.keys(a).forEach(k => {
    if (k === 'st') Object.keys(a.st).forEach(s => { t.st[s] = (t.st[s] || 0) + a.st[s]; });
    else if (typeof a[k] === 'number') t[k] = (t[k] || 0) + a[k];
  }));
  return t;
}

function statsHtml() {
  const p = getP(S.pid), sheets = stSheets(ST.svc);
  if (!sheets.some(([t]) => t === ST.sheet)) ST.sheet = (sheets[0] || STAT_SHEETS[0])[0];
  const cols = statCols(ST.dim, ST.sheet), rows = aggStats(p, ST.svc, ST.dim, ST.sheet), tot = statTotal(rows, ST.sheet);
  const seg = (list, cur, fn) => `<div class="seg" style="margin:0 8px 8px 0;display:inline-flex">${list.map(([k, l]) => `<button class="${cur === k ? 'on' : ''}" onclick="${fn}('${esc(k)}')">${esc(l)}</button>`).join('')}</div>`;
  const svcs = (p.services || []).slice();
  const head = `<p class="muted" style="margin:0 0 10px">${esc(projTitle(p))} - ${esc(ST.svc)} - ${esc(ST.sheet)}.${ST.sheet === 'Operator Calling' ? ' Calling statuses are counted from the Biometric Calling Status column (not AI Calling Status). <span id="st_sq">' + esc(ST_SQ.msg || '') + '</span>' : ''}</p>`;
  const bars = (svcs.length > 1 ? seg(svcs.map(s => [s, s]), ST.svc, 'statsSvc') : '') + seg(sheets, ST.sheet, 'statsSheet') + seg(STAT_DIMS, ST.dim, 'statsDim');
  if (!rows.length) return bars + head + '<div class="empty">No centers uploaded for this service yet.</div>';
  const cell = (f, a, kind) => kind === 'nosum' && a.label === 'Total' && !a.sub ? '' : f(a);
  return bars + head + `<div class="tw"><table class="stat"><thead><tr>${cols.map(([h], i) => `<th class="${i ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(a =>
    `<tr>${cols.map(([h, f, kind], i) => `<td class="${i ? 'num' : ''}">${cell(f, a, kind)}</td>`).join('')}</tr>`).join('')}</tbody><tfoot><tr>${cols.map(([h, f, kind], i) => `<td class="${i ? 'num' : ''}"><b>${i ? cell(f, tot, kind) : 'Total'}</b></td>`).join('')}</tr></tfoot></table></div>`;
}

function statsRefresh() { const b = $('#mb'); if (b && $('#ov').classList.contains('show') && ST.open && $('#mt').textContent === 'Reports') b.innerHTML = statsHtml(); }
function statsSheet(t) { ST.sheet = t; statsRefresh(); statsSqCheck(); }
function statsDim(d) { ST.dim = d; statsRefresh(); }
function statsSvc(s) { ST.svc = s; statsRefresh(); statsSqCheck(); }

/* Opening the Operator Calling report checks every operator number of the sheet in SeQRView in the background
   (numbers checked in the last 5 minutes are skipped), so "SeQRView onboarded" covers the whole sheet, not only the rows that were on screen. */
let ST_SQ = { run: '', msg: '' };
async function statsSqCheck() {
  const p = getP(S.pid); if (!p || ST.sheet !== 'Operator Calling' || typeof sqLookup !== 'function') return;
  const sk = p.code + '|' + ST.svc + '|Operator Calling'; if (ST_SQ.run === sk) return;
  const st = (db.opc || {})[sk] || {}, rows = Object.keys(st).map(k => ({ k, ...st[k] })).filter(r => num10(r.num) || num10(r.sqn));
  if (!rows.length) return;
  if (['Super Admin', 'Admin', 'Project Manager'].includes(ROLE)) { ST_SQ.msg = 'SeQRView counts are the values saved in the database (the server checks every row; press "Check all in SeQRView" on Operator Calling to bring it up to date now).'; const e = $('#st_sq'); if (e) e.textContent = ST_SQ.msg; return; }
  ST_SQ = { run: sk, msg: '' }; const show = m => { ST_SQ.msg = m; const e = $('#st_sq'); if (e) e.textContent = m; };
  try {
    for (let i = 0; i < rows.length; i += 100) {
      show(`Checking SeQRView: ${Math.min(i + 100, rows.length)} of ${rows.length}...`);
      while (SQBUSY) await new Promise(r => setTimeout(r, 300));
      await sqLookup(rows.slice(i, i + 100).map(r => ({ ...r, ...(st[r.k] || {}) })), true, sk);
      if (SQFAIL) break;
      if ((i / 100) % 5 === 4) statsRefresh();
    }
    show(SQFAIL ? 'SeQRView is not answering; onboarded count may be short.' : `SeQRView checked for all ${rows.length} numbers.`);
  } finally { ST_SQ.run = ''; statsRefresh(); }
}

function statsModal(dim, svc, sheet) {
  const p = getP(S.pid); if (!p) return toast('Select a project first.', true);
  ST = { dim, svc: svc || curSvc(p), sheet: sheet || (OTABS.includes(S.otab) && STAT_DEF[S.otab] ? S.otab : 'Operator Calling'), open: true };
  openModal('Reports', statsHtml(), `<button class="btn ghost" onclick="statsExport()">Export to Excel</button><button class="btn ghost" onclick="statsExport(true)">Export all sheets</button><button class="btn" onclick="ST.open=false;closeModal()">Close</button>`, true);
  statsSqCheck();
}

// Entry point used by the "Quick links" buttons: 'ops' = Operations sheets (RM wise), 'vendor' = Vendor sheets (Vendor wise)
/* Quick links on the Operations sheets opens the Project Dashboard (the shareable reports); 'stats' opens the RM / AM detail reports, 'vendor' the vendor-wise ones */
function quickLinks(kind, svc) { if (kind === 'ops') return go('pdash'); statsModal(kind === 'stats' ? 'rm' : 'vendor', svc); }

function statsAoa(p, dim, sheet) {
  const cols = statCols(dim, sheet), rows = aggStats(p, ST.svc, dim, sheet), tot = statTotal(rows, sheet);
  const strip = v => String(v).replace(/<[^>]*>/g, ''), val = (a, [h, f, kind, plain], i) => i === 0 ? (plain ? plain(a) : strip(f(a))) : (kind === 'nosum' && a === tot ? '' : strip(f(a)));
  const aoa = [cols.map(c => c[0]), ...rows.map(a => cols.map((c, i) => val(a, c, i)))];
  if (tot) aoa.push(cols.map((c, i) => i === 0 ? 'Total' : val(tot, c, i)));
  return aoa;
}
function statsExport(all) {
  const p = getP(S.pid), wb = XLSX.utils.book_new();
  (all ? stSheets(ST.svc).map(s => s[0]) : [ST.sheet]).forEach(sh => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statsAoa(p, ST.dim, sh)), sh.slice(0, 31)));
  XLSX.writeFile(wb, `${p.code}_${ST.svc}_${all ? 'All_sheets' : ST.sheet.replace(/ /g, '_')}_${ST.dim}.xlsx`);
}
