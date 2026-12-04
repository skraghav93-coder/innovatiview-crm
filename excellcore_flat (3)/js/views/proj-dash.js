/* [32] PROJECT DASHBOARD - the shareable project reports (Quick links), in the team's own sheet layout */
/* =====================================================================
   Five reports for the open project and service, one row per RM / AM / City / Vendor / ACH (City Head), Grand Total first:
     1. Calling Status (Operator Calling)   2. Mock Calling Status   3. Device Data (TV Data Download)
     4. Exam Day Calling                    5. City Wise Exam Day Calling
   Each can be copied (to paste in Excel / WhatsApp) or exported; "Export all" puts the five in one workbook.
   The person sees only the centers they can see (their own centers for RM / AM).
   ===================================================================== */
let PD = { day: 'all', open: { calling: true, mock: true, device: true, exam: true, city: true } };

const PD_POS = ['Going', 'Going to Different Center', 'No. Not available but confirmed', "Doesn't Know Where to Go"];   // counted as Selected
const PD_NEG = ['Denied to work', 'Language Barrier'];                                                                  // counted as Rejected
const pdYes = v => /^\s*yes\s*$/i.test(String(v ?? ''));
const pdFill = v => v !== undefined && v !== null && String(v).trim() !== '';
const pdN = v => +v || 0;
/* "06:45 AM" -> minutes after midnight, or null */
function pdMin(v) { const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/); if (!m) return null; let h = +m[1] % 12; if (m[3] && /p/i.test(m[3])) h += 12; if (!m[3] && +m[1] === 12) h = 12; return h * 60 + +m[2]; }
const pdSlot = (v, slots) => { const t = pdMin(v); if (t === null) return -1; return slots.findIndex(([a, b]) => t >= a && t < b); };
const PD_RT = [[6 * 60, 6 * 60 + 30, '06:00 AM to 06:30 AM'], [6 * 60 + 30, 7 * 60, '06:30 AM to 07:00 AM'], [7 * 60, 7 * 60 + 30, '07:00 AM to 07:30 AM']];
const PD_MOCK = [[9 * 60, 10 * 60, '09:00 - 10:00'], [10 * 60, 11 * 60, '10:00 - 11:00'], [11 * 60, 12 * 60, '11:00 - 12:00'], [12 * 60, 13 * 60, '12:00 - 01:00']];

/* the group a center belongs to: RM, AM, City, Vendor, ACH (City Head "Name - Mobile") */
function pdKey(p, c) {
  const a = asg(p, c.code), v = vcOf(c), [chn, chm] = typeof splitNN === 'function' ? splitNN(c.ch || '') : [c.ch || '', ''];
  return [a.rm || 'Unassigned', a.am || 'Unassigned', c.city || '', v.vname || v.holder || c.vc || '', chn ? (chm ? chn + ' - ' + chm : chn) : ''];
}
const PD_KEYH = ['RM Name', 'AM Name', 'City', 'Vendor', 'ACH Name & No'];

/* ---- the five reports: cols = [group heading, column heading, value from the tally]; add() tallies one center ---- */
function pdDefs(p, sv) {
  const ns = Math.max(1, Math.min(3, +p.shifts || 1)), DN = (g, h, k, tot) => [[g, 'Done', a => a[k]], [g, 'Pending', a => Math.max(0, a[tot] - a[k])]];
  const calling = {
    id: 'calling', title: (sv === 'Biometric' ? 'Biometric' : sv) + ' Calling Status (Operator Calling)', keys: PD_KEYH,
    cols: [['', '#Center', a => a.centers], ['', '#Manpower', a => a.man],
      ...[['# Supervisor Received', 'supR'], ['# Supervisor Confirmed', 'supC'], ['Total Manpower List Received', 'names'], ['Mobile No. Received', 'mob'], ['Total Calling Done', 'done'], ['Selected', 'sel'], ['Rejected', 'rej']].map(([h, k]) => [sv + ' Calling Status', h, a => a[k]]),
      [sv + ' Calling Status', 'Manpower Pending', a => Math.max(0, a.man - a.sel)],
      ...CALLS.map(s => ['Calling Status', s, a => a.st[s] || 0]), ['Calling Status', 'Other', a => a.stOther],
      ['Person have Smartphone/App', 'Done', a => a.app], ['Person have Smartphone/App', 'Pending', a => Math.max(0, a.man - a.app)],
      ['Mode of Transport', 'Self Transport', a => a.mot.self], ['Mode of Transport', 'Public Transport', a => a.mot.pub], ['Mode of Transport', 'Arranged By Vendor', a => a.mot.ven],
      ...PD_RT.map(([, , l], i) => ['Reaching Time', l, a => a.rt[i] || 0]), ['Reaching Time', 'Other time', a => a.rtOther], ['Reaching Time', 'Pending', a => a.rtPend],
      ['SeqrView Status', 'SeqrView Onboard', a => a.onb], ['SeqrView Status', 'Not Onboarded', a => Math.max(0, a.mob - a.onb)], ['SeqrView Status', 'UnderAge', a => a.under], ['SeqrView Status', 'New Onboard', a => a.newob],
      ['Gender', 'Male', a => a.male], ['Gender', 'Female', a => a.female]],
    init: () => ({ man: 0, supR: 0, supC: 0, names: 0, mob: 0, done: 0, sel: 0, rej: 0, st: {}, stOther: 0, app: 0, mot: { self: 0, pub: 0, ven: 0 }, rt: [], rtOther: 0, rtPend: 0, onb: 0, under: 0, newob: 0, male: 0, female: 0 }),
    add(a, c, x, days, S_) {
      const st = S_.opc;
      days.forEach(d => { const dy = x.days[d]; if (!dy) return; a.man += dy.m;
        for (let n = 1; n <= dy.m; n++) {
          const r = st[`${c.code}|${d}|${n}`]; if (!r) continue;
          const b = bcsOf(r);
          if (r.name) { a.names++; if (n === 1) a.supR++; }
          if (n === 1 && PD_POS.includes(b)) a.supC++;
          if (last10(r.num).length === 10) { a.mob++; if (opOnb(r)) a.onb++; }
          if (b) { a.done++; if (CALLS.includes(b)) a.st[b] = (a.st[b] || 0) + 1; else a.stOther++; if (PD_POS.includes(b)) a.sel++; else if (PD_NEG.includes(b)) a.rej++; }
          if (pdYes(r.app)) a.app++;
          const m = String(r.mot || '').toLowerCase(); if (m.startsWith('self')) a.mot.self++; else if (m.startsWith('public')) a.mot.pub++; else if (m.includes('vendor')) a.mot.ven++;
          if (!pdFill(r.rt)) a.rtPend++; else { const i = pdSlot(r.rt, PD_RT); if (i < 0) a.rtOther++; else a.rt[i] = (a.rt[i] || 0) + 1; }
          const age = opAge(r); if (age && age < 18) a.under++;
          if (pdYes(r.newob) || pdYes(r.nonb)) a.newob++;
          const g = String(r.gen || '').toLowerCase(); if (g.startsWith('m')) a.male++; else if (g.startsWith('f')) a.female++;
        } });
    }
  };
  const mock = {
    id: 'mock', title: 'Mock Calling Status', keys: PD_KEYH,
    cols: [['', '#Centers', a => a.centers], ['', '#Opr', a => a.opr], ['', 'Devices', a => a.dev], ['', 'Mock Person Count', a => a.mp],
      ...PD_MOCK.map(([, , l], i) => ['Mock ETA', l, a => a.eta[i] || 0]), ['Mock ETA', 'Other time', a => a.etaOther],
      ...DN('Mock Attendance', '', 'ma', 'centers'), ...DN('Mock Report', '', 'mrp', 'centers'), ...DN('Biometric Counter Location Identify', '', 'bcl', 'centers'),
      ...DN('Location Photo Received', '', 'lpr', 'centers'), ...DN('WIFI Availability Status', '', 'wifi', 'centers'), ...DN('Mock Confirmed from CSUP / Observer', '', 'mcs', 'centers'),
      ...['Going', 'Wrong Number', 'Not Connected', 'Denied to work', 'Language Barrier', 'Switch off'].map(s => ['Mock Calling Confirmation Status', s, a => a.mcc[s.toLowerCase()] || 0])],
    init: () => ({ opr: 0, dev: 0, mp: 0, eta: [], etaOther: 0, ma: 0, mrp: 0, bcl: 0, lpr: 0, wifi: 0, mcs: 0, mcc: {} }),
    add(a, c, x, days, S_) {
      const r = S_.mock[c.code] || {}, t = S_.tv[c.code] || {};
      a.opr += x.all; a.dev += pdN(t.dev); if (pdFill(r.mpname)) a.mp++;
      if (pdFill(r.rtm)) { const i = pdSlot(r.rtm, PD_MOCK); if (i < 0) a.etaOther++; else a.eta[i] = (a.eta[i] || 0) + 1; }
      if (pdYes(r.ma)) a.ma++; if (pdYes(r.mrp)) a.mrp++; if (pdYes(r.bcl)) a.bcl++; if (pdYes(r.lpr)) a.lpr++; if (pdYes(r.wifi)) a.wifi++; if (pdFill(r.mcs)) a.mcs++;
      const m = String(r.mcc || '').trim().toLowerCase(); if (m) a.mcc[m === 'switched off' ? 'switch off' : m] = (a.mcc[m === 'switched off' ? 'switch off' : m] || 0) + 1;
    }
  };
  const device = {
    id: 'device', title: 'Device Data (TV Data Download)', keys: PD_KEYH,
    cols: [['', '#Centers', a => a.centers], ['', '# Devices', a => a.dev],
      ['Biometric (Device Data)', '# Devices Data Download', a => a.dd], ['Biometric (Device Data)', '# Pending Download', a => Math.max(0, a.dev - a.dd)],
      ['Biometric (Device Data)', '# Devices Transaction Done', a => a.trd], ['Biometric (Device Data)', '# Pending Transaction', a => Math.max(0, a.dev - a.trd)],
      ['Biometric (Device Data)', 'Less Than OP', a => a.less], ['Biometric (Device Data)', 'Unique Bio Device', a => a.ub], ['Biometric (Device Data)', 'Center with 0 DD', a => a.zero],
      ...DN('Training photos & Video Received', '', 'tph', 'centers').map((x, i) => [x[0], i ? 'Selfie Pending' : 'Selfie Received', x[2]]),
      ...DN('Training photos & Video Received', '', 'tvr', 'centers').map((x, i) => [x[0], i ? 'Video Pending' : 'Video Received', x[2]])],
    init: () => ({ dev: 0, dd: 0, trd: 0, less: 0, ub: 0, zero: 0, tph: 0, tvr: 0 }),
    add(a, c, x, days, S_) {
      const t = S_.tv[c.code] || {};
      a.dev += pdN(t.dev); a.dd += pdN(t.dd); a.trd += pdN(t.trd); a.ub += pdN(t.ub);
      if (pdFill(t.dd) && pdN(t.dd) < x.all) a.less++; if (!pdN(t.dd)) a.zero++;
      if (pdYes(t.tph) || (pdFill(t.tph) && !/^\s*no\s*$/i.test(t.tph))) a.tph++; if (pdYes(t.tvr) || (pdFill(t.tvr) && !/^\s*no\s*$/i.test(t.tvr))) a.tvr++;
    }
  };
  const examCols = [['', '#Centers', a => a.centers], ['', 'Manpower Required', a => a.man], ['', 'Manpower Reached', a => a.reached],
    ['Attendance', 'Completed', a => a.comp], ['Attendance', 'Partial', a => a.part], ['Attendance', 'Pending', a => a.pend]];
  const examAdd = (a, c, x, days, S_) => days.forEach(d => { const dy = x.days[d]; if (!dy) return; const r = S_.ex[`${c.code}|${d}`] || {};
    a.rows++; a.man += dy.m; a.reached += pdN(r.mpr);
    const b = bodOf({ ...r, m: dy.m }); if (b === 'Completed') a.comp++; else if (b === 'Partial') a.part++; else a.pend++;
    for (let s = 1; s <= ns; s++) if (pdFill(r['csr' + s])) a.csr[s] = (a.csr[s] || 0) + 1;
    if (pdFill(r.at1)) a.at1++; if (pdFill(r.at2)) a.at2++; });
  const exam = {
    id: 'exam', title: 'Exam Day Calling', keys: PD_KEYH,
    cols: [...examCols, ...Array.from({ length: ns }, (_, i) => i + 1).flatMap(s => [['CSR Shift ' + s, 'Done', a => a.csr[s] || 0], ['CSR Shift ' + s, 'Pending', a => Math.max(0, a.rows - (a.csr[s] || 0))]]),
      ['Manual Time 1st', 'Done', a => a.at1], ['Manual Time 1st', 'Pending', a => Math.max(0, a.rows - a.at1)], ['Manual Time Last', 'Done', a => a.at2], ['Manual Time Last', 'Pending', a => Math.max(0, a.rows - a.at2)]],
    init: () => ({ rows: 0, man: 0, reached: 0, comp: 0, part: 0, pend: 0, csr: {}, at1: 0, at2: 0 }), add: examAdd
  };
  const city = { id: 'city', title: 'City Wise Exam Day Calling', keys: ['City'], key: (p, c) => [c.city || ''], cols: examCols, init: exam.init, add: examAdd };
  return [calling, mock, device, exam, city];
}

/* one report: rows per group, sorted, with the Grand Total */
function pdBuild(p, sv, def, days) {
  const S0 = S.svc; S.svc = sv;
  try {
    const O = db.opc || {}, sh = n => O[p.code + '|' + sv + '|' + n] || {};
    const S_ = { opc: sh('Operator Calling'), mock: sh('Mock Calling'), tv: sh('TV Data Download Calling'), ex: sh('Exam day Calling') };
    const g = new Map(), tot = { centers: 0, ...def.init() };
    lst(p).forEach(c => {
      const key = (def.key || pdKey)(p, c), id = key.join('\u0001'), x = calcCenter(p, c);
      let a = g.get(id); if (!a) { a = { key, centers: 0, ...def.init() }; g.set(id, a); }
      a.centers++; tot.centers++; def.add(a, c, x, days, S_); def.add(tot, c, x, days, S_);
    });
    const rows = [...g.values()].sort((a, b) => { for (let i = 0; i < a.key.length; i++) { const u = (a.key[i] === 'Unassigned') - (b.key[i] === 'Unassigned') || String(a.key[i]).localeCompare(String(b.key[i])); if (u) return u; } return 0; });
    return { rows, tot };
  } finally { S.svc = S0; }
}

/* ---- colours, like the team's sheet: each heading group its own dark colour; Done / good = green, Pending / bad = red ---- */
const PD_GROUP = ['#0B3B5B', '#1F5C5C', '#3D2A7A', '#7A1F4F', '#4A1E2E', '#8A4A00', '#4A0E1E', '#2B4A1E', '#5B3B0B', '#1E3A5F', '#3B1F5B', '#00494D'];
const PD_KEYC = '#0B1E3A', PD_GOOD = '#2E5E1E', PD_BAD = '#A30000', PD_NEGC = '#6B0F0F', PD_GOING = '#0E3B44', PD_MID = '#A86B00';
function pdSubColor(h, groupColor) {
  const t = String(h || '').toLowerCase();
  if (t === 'going') return PD_GOING;
  if (/pending|rejected|not onboarded|underage/.test(t)) return PD_BAD;
  if (['wrong number', 'not connected', 'denied to work', 'language barrier', 'switch off', "doesn't know where to go", 'other'].includes(t)) return PD_NEGC;
  if (/partial/.test(t)) return PD_MID;
  if (/^(done|completed|selected)$|received|confirmed|seqrview onboard|going to different|no\. not available/.test(t)) return PD_GOOD;
  return groupColor || PD_KEYC;
}
/* the colour of every column's group heading and of its own heading */
function pdColors(def) {
  const gc = {}; let i = 0; def.cols.forEach(([g]) => { if (g && !(g in gc)) gc[g] = PD_GROUP[i++ % PD_GROUP.length]; });
  return { group: g => g ? gc[g] : PD_KEYC, sub: c => c[0] ? pdSubColor(c[1], gc[c[0]]) : PD_KEYC };
}
const pdTh = (bg, extra = '') => `style="background:${bg};color:#fff;text-align:center;border:1px solid rgba(255,255,255,.25);white-space:normal;${extra}"`;

/* two header rows: group headings (merged) over column headings */
function pdHeads(def) {
  const top = [], sub = [];
  def.keys.forEach(k => { top.push([k, 1, true]); sub.push(null); });
  def.cols.forEach(([gname, h]) => { const last = top[top.length - 1]; if (gname && last && !last[2] && last[0] === gname) last[1]++; else top.push([gname, 1, !gname]); sub.push(h); });
  return { top, sub };
}
function pdTable(def, data) {
  const { top, sub } = pdHeads(def), nk = def.keys.length, val = (a, f) => { const v = f(a); return typeof v === 'number' ? v.toLocaleString('en-IN') : esc(v ?? ''); };
  const C = pdColors(def);
  const th1 = top.map(([t, span, whole], i) => whole && !t ? `<th rowspan="2" ${pdTh(PD_KEYC)}>${esc(def.cols[i - nk] ? def.cols[i - nk][1] : '')}</th>` : whole ? `<th rowspan="2" ${pdTh(PD_KEYC, 'text-align:left')}>${esc(t)}</th>` : `<th colspan="${span}" ${pdTh(C.group(t))}>${esc(t)}</th>`).join('');
  const th2 = def.cols.map(c => c[0] ? `<th ${pdTh(C.sub(c))}>${esc(c[1])}</th>` : '').join('');
  const tr = (a, cls, keyCells) => `<tr class="${cls}">${keyCells}${def.cols.map(([, , f]) => `<td class="num">${val(a, f)}</td>`).join('')}</tr>`;
  return `<div class="tw"><table class="stat nofilter"><thead><tr>${th1}</tr><tr>${th2}</tr></thead><tbody>
    ${tr(data.tot, 'tot', `<td colspan="${nk}"><b>Grand Total</b></td>`)}
    ${data.rows.map(a => tr(a, '', a.key.map(k => `<td>${esc(k)}</td>`).join(''))).join('')}</tbody></table></div>`;
}
/* rows of plain values (copy / export): group row, heading row, Grand Total, data rows */
function pdAoa(def, data) {
  const nk = def.keys.length, num = (a, f) => { const v = f(a); return v ?? ''; };
  return [[...def.keys.map(() => ''), ...def.cols.map(c => c[0])], [...def.keys, ...def.cols.map(c => c[1])],
    ['Grand Total', ...Array(nk - 1).fill(''), ...def.cols.map(c => num(data.tot, c[2]))], ...data.rows.map(a => [...a.key, ...def.cols.map(c => num(a, c[2]))])];
}

function pdDays(p) { const n = Math.max(1, +projDays(p) || 1); return PD.day === 'all' ? Array.from({ length: n }, (_, i) => i) : [+PD.day]; }
function vProjDash() {
  const p = getP(S.pid);
  const head = `<h2>Project Dashboard</h2>${p ? svcBar(p) : ''}`;
  if (!p) return head + `<div class="card"><div class="row">${pSel(db.projects, "S.pid=this.value;render()")}</div><div class="empty">Select a project.</div></div>`;
  const sv = curSvc(p), dl = Array.from({ length: Math.max(1, +projDays(p) || 1) }, (_, i) => i), days = pdDays(p), defs = pdDefs(p, sv);
  const daySel = `<select onchange="PD.day=this.value;render()"><option value="all" ${PD.day === 'all' ? 'selected' : ''}>All exam dates</option>${dl.map((d, i) => `<option value="${i}" ${String(PD.day) === String(i) ? 'selected' : ''}>${esc(dayLbl(p, i))}</option>`).join('')}</select>`;
  const bar = `<div class="card"><div class="row" style="flex-wrap:wrap;gap:8px">${pSel(db.projects, "S.pid=this.value;PD.day='all';render()")}${daySel}
    <button class="btn or" onclick="pdExport()">Export all to Excel</button><button class="btn ghost" onclick="quickLinks('stats')">RM / AM detail reports</button></div>
    <p class="muted" style="margin:8px 0 0">${esc(projTitle(p))} · ${esc(sv)} · ${PD.day === 'all' ? 'all exam dates' : 'exam date ' + esc(dayLbl(p, +PD.day))}. One row per RM / AM / City / Vendor / ACH (City Head). Calling statuses come from the ${esc(sv)} Calling Status column. Use <b>Copy</b> to paste a report into Excel or WhatsApp.</p></div>`;
  const secs = defs.filter(d => d.id !== 'device' || sv === 'Biometric').map(d => {
    const open = PD.open[d.id] !== false, data = open ? pdBuild(p, sv, d, days) : null;
    return `<div class="card"><div class="row" style="justify-content:space-between;cursor:pointer" onclick="PD.open['${d.id}']=${!open};render()"><h3 style="margin:0">${open ? '▾' : '▸'} ${esc(d.title)}</h3>
      <span onclick="event.stopPropagation()"><button class="btn ghost sm" onclick="pdCopy('${d.id}')">Copy</button> <button class="btn ghost sm" onclick="pdExport('${d.id}')">Excel</button></span></div>
      ${open ? (data.rows.length ? pdTable(d, data) : '<div class="empty">No centers for this service yet.</div>') : ''}</div>`;
  }).join('');
  return head + bar + secs;
}

async function pdCopy(id) {
  const p = getP(S.pid), sv = curSvc(p), d = pdDefs(p, sv).find(x => x.id === id), aoa = pdAoa(d, pdBuild(p, sv, d, pdDays(p)));
  const tsv = [d.title + ' - ' + projTitle(p) + ' - ' + sv, ...aoa.map(r => r.map(v => String(v).replace(/[\t\n]/g, ' ')).join('\t'))].join('\n');
  // with the colours for Excel / Google Sheets (HTML), and as plain text for WhatsApp
  const C = pdColors(d), nk = d.keys.length, cell = (v, bg, tag = 'td') => `<${tag} style="${bg ? `background:${bg};color:#fff;font-weight:bold;` : ''}border:1px solid #999;text-align:center">${esc(v)}</${tag}>`;
  const html = `<table><tr>${aoa[0].map((g, i) => cell(i < nk ? '' : g, i < nk ? PD_KEYC : C.group(d.cols[i - nk][0]))).join('')}</tr><tr>${aoa[1].map((h, i) => cell(h, i < nk ? PD_KEYC : C.sub(d.cols[i - nk]))).join('')}</tr>`
    + aoa.slice(2).map((r, j) => `<tr>${r.map(v => j === 0 ? cell(v, PD_KEYC) : cell(v)).join('')}</tr>`).join('') + '</table>';
  try {
    if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([tsv], { type: 'text/plain' }) })]);
    else await navigator.clipboard.writeText(tsv);
    toast('Copied with colours. Paste it into Excel or Google Sheets (plain text in WhatsApp).');
  } catch (e) { try { await navigator.clipboard.writeText(tsv); toast('Copied (without colours).'); } catch (x) { toast('Could not copy here; use Excel instead.', true); } }
}
/* Excel with the colours: ExcelJS (loaded the first time it is needed); if it cannot load, a plain export without colours */
let PD_XJS = null;
function pdLoadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return PD_XJS || (PD_XJS = new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
    sc.onload = () => res(window.ExcelJS); sc.onerror = () => { PD_XJS = null; rej(new Error('ExcelJS did not load')); }; document.head.appendChild(sc); }));
}
async function pdExport(id) {
  const p = getP(S.pid), sv = curSvc(p), days = pdDays(p), defs = pdDefs(p, sv).filter(d => (id ? d.id === id : true) && (d.id !== 'device' || sv === 'Biometric'));
  const file = `${p.code.replace(/[\\/]/g, '_')}_${sv}_Project_Dashboard${PD.day === 'all' ? '' : '_D' + (+PD.day + 1)}.xlsx`;
  let X; try { X = await pdLoadExcelJS(); } catch (e) { toast('Exported without colours (the colour library could not load).', true); return pdExportPlain(defs, file, days); }
  const wb = new X.Workbook(), fill = c => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + c.slice(1) } }), white = { color: { argb: 'FFFFFFFF' }, bold: true }, thin = { style: 'thin', color: { argb: 'FFBFBFBF' } }, box = { top: thin, left: thin, bottom: thin, right: thin };
  defs.forEach(d => {
    const aoa = pdAoa(d, pdBuild(p, sv, d, days)), C = pdColors(d), nk = d.keys.length, ws = wb.addWorksheet(d.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), { views: [{ state: 'frozen', xSplit: nk, ySplit: 3 }] });
    aoa.forEach(r => ws.addRow(r));
    for (let c = 1; c <= aoa[0].length; c++) {
      const col = d.cols[c - 1 - nk], g = c <= nk ? PD_KEYC : C.group(col[0]), h = c <= nk ? PD_KEYC : C.sub(col);
      [[1, g], [2, h], [3, PD_KEYC]].forEach(([r, bg]) => { const cell = ws.getCell(r, c); cell.fill = fill(bg); cell.font = white; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = box; });
      for (let r = 4; r <= aoa.length; r++) { const cell = ws.getCell(r, c); cell.border = box; if (c > nk) cell.alignment = { horizontal: 'center' }; }
      ws.getColumn(c).width = c <= nk ? 22 : Math.max(9, Math.min(18, String(aoa[1][c - 1] || '').length + 2));
    }
    ws.getRow(1).height = 32; ws.getRow(2).height = 42;
    let i = 0; while (i < d.cols.length) { let j = i; while (j + 1 < d.cols.length && d.cols[j + 1][0] && d.cols[j + 1][0] === d.cols[i][0]) j++; if (d.cols[i][0] && j > i) ws.mergeCells(1, nk + i + 1, 1, nk + j + 1); else if (!d.cols[i][0]) ws.mergeCells(1, nk + i + 1, 2, nk + i + 1); i = j + 1; }
    d.keys.forEach((k, i) => { ws.getCell(1, i + 1).value = k; }); d.cols.forEach((c, i) => { if (!c[0]) ws.getCell(1, nk + i + 1).value = c[1]; });   // merged cells keep the top value
    for (let k = 1; k <= nk; k++) ws.mergeCells(1, k, 2, k);
    ws.mergeCells(3, 1, 3, nk);
  });
  const buf = await wb.xlsx.writeBuffer(), url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), a = document.createElement('a');
  a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function pdExportPlain(defs, file, days) {
  const p = getP(S.pid), sv = curSvc(p), wb = XLSX.utils.book_new();
  defs.forEach(d => {
    const aoa = pdAoa(d, pdBuild(p, sv, d, days)), nk = d.keys.length, merges = [];
    d.keys.forEach((k, i) => { aoa[0][i] = k; }); d.cols.forEach((c, i) => { if (!c[0]) { aoa[0][nk + i] = c[1]; merges.push({ s: { r: 0, c: nk + i }, e: { r: 1, c: nk + i } }); } });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // merge each group heading over its columns, and each key heading over its two header rows
    let i = 0; while (i < d.cols.length) { let j = i; while (j + 1 < d.cols.length && d.cols[j + 1][0] && d.cols[j + 1][0] === d.cols[i][0]) j++; if (d.cols[i][0] && j > i) merges.push({ s: { r: 0, c: nk + i }, e: { r: 0, c: nk + j } }); i = j + 1; }
    d.keys.forEach((_, k) => merges.push({ s: { r: 0, c: k }, e: { r: 1, c: k } }));
    ws['!merges'] = merges; XLSX.utils.book_append_sheet(wb, ws, d.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  });
  XLSX.writeFile(wb, file);
}
