/* [26.12] PROCESS EXCELLENCE - audit compliance of a project, per service (BIO / FRI / CSO), in place of the audit Google Sheet.
   Its own project dropdown. Sheets per service of that project:
     ACH Audit, RM & AM Audit, Reporting Time, Project Stats (RM), Rating by PM, Final Dashboard (RM), Escalations.
   Rows and fixed columns come from the CRM (centers, RM / AM, vendor, city head, counts, calling data); the team fills the audit
   columns; % and marks are calculated as in the audit sheet. Typed values are kept in table pe_data (sql_041).
   Who: Super Admin / Admin and Special logins with edit on "Process Excellence" fill everything; a Project Manager fills Rating by PM and
   Escalations of his projects; RM / AM see their own rows. */
const PE_SVC = { Biometric: 'BIO', Frisking: 'FRI', CSO: 'CSO (JCO)' };
const PE_SHEETS = ['ACH Audit', 'RM & AM Audit', 'Reporting Time', 'Project Stats', 'Rating by PM', 'Final Dashboard', 'Escalations'];
const PE_YN = ['Yes', 'No', 'N/A'];
const PE = { pc: '', svc: '', sheet: 'ACH Audit', data: {}, loaded: {}, loading: {}, q: '', page: 0, timers: {}, saving: 0, err: '' };
try { PE.pc = localStorage.getItem('ec_pe_pc') || ''; } catch (e) { }

const peMe = () => String((document.getElementById('uname') || {}).textContent || '').trim().toLowerCase();
const peKey = () => PE.pc + '|' + PE.svc;
const peD = sh => ((PE.data[peKey()] || {})[sh] || {});
const peVal = (sh, rk, k) => (peD(sh)[rk] || {})[k];
function peCanEdit(sheet) {
  if (['Super Admin', 'Admin'].includes(ROLE)) return true;
  if (ROLE === 'Special') return typeof spSheetEdit === 'function' && spSheetEdit('Process Excellence');
  if (ROLE === 'Project Manager') return ['Rating by PM', 'Escalations'].includes(sheet);
  return false;
}
function peWith(svc, fn) { const k = S.svc; S.svc = svc; try { return fn(); } finally { S.svc = k; } }

/* ---- data of the project, per service ---- */
function peBase(p, svc) {
  return peWith(svc, () => lst(p).map(c => {
    const x = calcCenter(p, c), a = asg(p, c.code, svc), v = vcOf(c);
    return { c, x, rm: String(a.rm || '').trim(), am: String(a.am || '').trim(), amId: a.amId || '', vendor: v.holder || v.vname || c.vc || '', vc: c.vc || '', vm: v.vm || '', ch: c.ch || '' };
  }));
}
const peUniq = a => [...new Set(a.filter(Boolean))];
function peGroup(base, keyOf) { const m = new Map(); base.forEach(b => { const k = keyOf(b); if (!m.has(k)) m.set(k, []); m.get(k).push(b); }); return m; }
const pePct = v => (v === '' || v === null || v === undefined || isNaN(v)) ? '' : Math.round(v * 1000) / 10 + '%';
const pePAvg = a => { const n = a.filter(v => v !== '' && v !== null && v !== undefined && !isNaN(v)); return n.length ? n.reduce((s, v) => s + v, 0) / n.length : ''; };
const pePDiv = (a, b) => b ? a / b : '';

/* ---- questions per service (as in the audit sheets) ---- */
const PE_ACH_Q = {
  Biometric: [['qsh', 'No. of shifts known'], ['qrt', 'Knows reporting date and time'], ['qdev', 'Knows the device (FPS / IRIS / Palm)'], ['qpt', 'Knows biometric point (At Entry / Inside)']],
  Frisking: [['qsh', 'No. of shifts known'], ['qrt', 'Knows reporting date and time'], ['qhh', 'Knows how HHMD and the enclosure work'], ['qpt', 'Knows frisking point (At Entry / Inside)']],
  CSO: [['qrt', 'Knows reporting date and time'], ['qhh', 'Knows how HHMD and the enclosure work'], ['qsh', 'No. of shifts known'], ['qgf', 'Knows how to fill the Google link form'], ['qdev', 'Knows the device (FPS / IRIS / Palm)'], ['qpt', 'Knows biometric point (At Entry / Inside)']]
};
const PE_ACH_STATED = {
  Biometric: ['RM Name stated by operator', 'Shift Count stated by operator', 'Reporting Time stated by operator', 'Biometric Location stated by operator', 'Biometric Service Type stated by operator'],
  Frisking: ['RM Name stated by supervisor', 'Shift Count stated by supervisor', 'HHMD and Frisking Process Awareness', 'Reporting Time stated by supervisor', 'Frisking Location stated by supervisor'],
  CSO: ['RM Name stated by CSO', 'HHMD Frisking Awareness', 'Reporting Time Awareness', 'Google Link Form Awareness', 'Reporting Time stated by CSO', 'Biometric Service stated by CSO', 'Biometric Location stated by CSO', 'Shift Count stated by CSO']
};
const PE_RMAM_CHK = {
  Biometric: ['Class Room Planner Shared', 'Group Created', 'AM saved Supervisor contact', 'AM saved City Head contact', 'Credentials shared to City Head', 'Interactive / Normal Video Shared', 'Correct CSR format shared', 'Hologram Info', 'RM saved City Head contact', 'RM shared video to City Head'],
  Frisking: ['Group Created', 'AM saved Head Guard contact', 'AM saved City Head contact', 'Interactive / Normal Video Shared', 'Material handover shared', 'Correct CSR format shared', 'RM saved City Head contact', 'RM shared video to City Head'],
  CSO: ['Group Created', 'AM saved JCO contact', 'AM saved City Head contact', 'Correct Training Video', 'Link shared in group', 'RM saved City Head contact', 'RM shared video to City Head']
};
const PE_BRIEF = ['Yes - brief was given by RM', 'No', 'Not connected'];
const PE_RATE = [['tm', 'Team Management'], ['pu', 'Punctuality'], ['ps', 'Problem Solving Skill'], ['vm', 'Vendor Management'], ['pc', 'Project Closure']];

/* reporting: on time or before the PM's time 100%, up to 15 min late 75%, 30 min 50%, 45 min 25%, later 0% */
const peMin = t => { const m = String(t || '').trim().match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i); if (!m) return null; let h = +m[1]; if (m[3]) { h = h % 12 + (/pm/i.test(m[3]) ? 12 : 0); } return h * 60 + +m[2]; };
function peRep(t, pm) { if (/on\s*time/i.test(String(t || ''))) return 1; const a = peMin(t), b = peMin(pm); if (a === null || b === null) return ''; const d = a - b; return d <= 0 ? 1 : d <= 15 ? .75 : d <= 30 ? .5 : d <= 45 ? .25 : 0; }

/* ---- the sheets: rows [{key, f:{...}}] and columns [{k, h, t: fix|calc|yn|sel|text|num|time|date|dt, o, v(row)}] ---- */
function peSheet(p, svc, sheet) {
  const base = peBase(p, svc), pcode = (typeof pcodeOf === 'function' && pcodeOf(p, svc)) || p.code;
  const F = (k, h, v) => ({ k, h, t: 'fix', v: v || (r => r.f[k]) }), C = (k, h, v, isPct) => ({ k, h, t: 'calc', v, isPct }), I = (k, h, t, o) => ({ k, h, t, o });
  const rmsOf = b => peUniq(b.map(x => x.rm)).join(', ');
  if (sheet === 'ACH Audit') {
    const Q = PE_ACH_Q[svc] || PE_ACH_Q.Biometric, g = peGroup(base, b => [b.c.state, b.c.city, b.vc, b.ch].join('|'));
    const rows = [...g].map(([key, b]) => ({ key, f: { pc: pcode, state: b[0].c.state, city: b[0].c.city, vendor: b[0].vendor, vm: b[0].vm, ch: b[0].ch, rm: rmsOf(b), tc: b.length, tm: b.reduce((s, x) => s + (+x.x.all || 0), 0), shifts: +p.shifts || 1 } }));
    const kn = r => { const d = peD(sheet)[r.key] || {}; return Q.filter(([k]) => /^(yes|n\/a)$/i.test(d[k] || '')).length; };
    const pc_ = r => { const d = peD(sheet)[r.key] || {}, br = d.brief || ''; if (!br && !Q.some(([k]) => d[k])) return ''; if (/not connected/i.test(br)) return 1; return (kn(r) / Q.length * 50 + (/^yes/i.test(br) ? 50 : 0)) / 100; };
    return { rows, cols: [F('pc', 'Project Code'), F('state', 'State'), F('city', 'City'), F('vendor', 'Vendor Name'), F('vm', 'VM Name'), F('ch', 'City Head Name & No'), F('rm', 'RM Name'), F('tc', 'Total Center'), F('tm', 'Total Man'), F('shifts', 'No. of shifts'),
      I('brief', 'City Head knows RM - brief status', 'sel', PE_BRIEF), ...Q.map(([k, h]) => I(k, h, 'yn')), C('kn', 'Knowledge (questions)', r => { const d = peD(sheet)[r.key] || {}; return Q.some(([k]) => d[k]) ? kn(r) : ''; }), C('kp', '% Knowledge', pc_, 1),
      C('cd', 'Call Done Status', r => { const br = peVal(sheet, r.key, 'brief') || ''; return br && !/not connected/i.test(br) ? 'Done' : ''; }),
      I('rem', 'Remark', 'text'), I('aud', 'Auditor Name', 'text'), I('mode', 'Calling / Recording Mode', 'sel', ['Calling', 'Recording']), I('dur', 'Duration (seconds)', 'num'), I('rec', 'Recording URL', 'text'), I('rmc', 'RM Call Received', 'yn'),
      ...(PE_ACH_STATED[svc] || []).map((h, i) => I('st' + i, h, 'text'))], pctOf: pc_ };
  }
  if (sheet === 'RM & AM Audit') {
    const K = PE_RMAM_CHK[svc] || PE_RMAM_CHK.Biometric, g = peGroup(base, b => [b.rm, b.am, b.c.state, b.c.city, b.vc, b.ch].join('|'));
    const rows = [...g].map(([key, b]) => ({ key, f: { pc: pcode, rm: b[0].rm, am: b[0].am, amId: b[0].amId, state: b[0].c.state, city: b[0].c.city, vendor: b[0].vendor, ch: b[0].ch, n: b.length, mp: b.reduce((s, x) => s + (+x.x.all || 0), 0) } }));
    const fin = r => { const d = peD(sheet)[r.key] || {}; return K.some((_, i) => d['c' + i]) ? K.filter((_, i) => /^(yes|n\/a)$/i.test(d['c' + i] || '')).length : ''; };
    const fp = r => { const f = fin(r); return f === '' ? '' : f / K.length; };
    return { rows, cols: [F('pc', 'Project'), F('rm', 'RM Name'), F('am', 'AM Name'), F('amId', 'AM ID'), F('state', 'State'), F('city', 'City'), F('vendor', 'Vendor'), F('ch', 'ACH Name & No'), F('n', 'No of centers allotted'), F('mp', 'Manpower count'),
      ...(svc === 'Biometric' ? [I('loc', 'Biometric Location', 'text')] : []), ...K.map((h, i) => I('c' + i, h, 'yn')), C('fin', 'Final', fin), C('fp', 'Final %', fp, 1),
      I('rma', 'RM Allotment', 'text'), I('ama', 'AM Allotment', 'text'), I('rem', 'Remarks', 'text')], pctOf: fp };
  }
  if (sheet === 'Reporting Time') {
    const rms = peUniq(base.map(b => b.rm)).sort(), ams = [...peGroup(base.filter(b => b.am), b => b.am)].map(([am, b]) => ({ am, rm: peUniq(b.map(x => x.rm)).join(', ') })).sort((a, b) => a.am.localeCompare(b.am));
    const pm = () => peVal(sheet, '_set', 'pm') || '';
    const rows = [...rms.map(n => ({ key: 'RM|' + n, f: { role: 'RM', name: n, rm: n } })), ...ams.map(a => ({ key: 'AM|' + a.am, f: { role: 'AM', name: a.am, rm: a.rm, am: a.am } }))];
    const rp = r => peRep(peVal(sheet, r.key, 't'), pm());
    return { rows, settings: [['pm', 'Reporting time assigned by PM (e.g. 05:30)', 'time']], cols: [F('role', 'Role'), F('name', 'Name'), F('rm', 'RM'), C('pm', 'Assigned by PM', () => pm()), I('t', 'Reported at (HH:MM or "On time")', 'text'), C('rp', 'Reporting %', rp, 1), I('rem', 'Remarks', 'text')], rp };
  }
  if (sheet === 'Rating by PM') {
    const rows = peUniq(base.map(b => b.rm)).sort().map(n => ({ key: n, f: { rm: n } }));
    const tot = r => { const d = peD(sheet)[r.key] || {}; return PE_RATE.some(([k]) => d[k] !== undefined && d[k] !== '') ? PE_RATE.reduce((s, [k]) => s + (+d[k] || 0), 0) : ''; };
    return { rows, cols: [F('rm', 'RM Name'), ...PE_RATE.map(([k, h]) => I(k, h + ' (0-2)', 'num')), C('tot', 'Total (out of 10)', tot)], tot };
  }
  if (sheet === 'Project Stats') return peStats(p, svc, base, pcode, F, C, I);
  if (sheet === 'Final Dashboard') {
    const ach = peSheet(p, svc, 'ACH Audit'), ra = peSheet(p, svc, 'RM & AM Audit'), ps = peSheet(p, svc, 'Project Stats'), rt = peSheet(p, svc, 'Rating by PM');
    const has = (r, n) => String(r.f.rm || '').split(', ').map(s => s.toLowerCase()).includes(String(n).toLowerCase());
    const rows = peUniq(base.map(b => b.rm)).sort().map(n => {
      const a = pePAvg(ach.rows.filter(r => has(r, n)).map(ach.pctOf)), m = pePAvg(ra.rows.filter(r => has(r, n)).map(ra.pctOf)), s = (ps.rows.find(r => r.f.rm === n) || null), sm = s ? ps.marks(s) : '', rr = rt.rows.find(r => r.f.rm === n), rv = rr ? rt.tot(rr) : '';
      const tot = (a === '' ? 0 : a * 25) + (m === '' ? 0 : m * 25) + (sm === '' ? 0 : sm * 40) + (rv === '' ? 0 : rv);
      return { key: n, f: { pc: pcode, rm: n, a, m, sm, rv, tot, tc: base.filter(b => b.rm === n).length } };
    });
    const sorted = [...rows].sort((x, y) => y.f.tot - x.f.tot); rows.forEach(r => { r.f.rank = sorted.indexOf(r) + 1; });
    const n2 = v => v === '' ? '' : Math.round(v * 10) / 10;
    return { rows, cols: [F('pc', 'Project Code'), F('rm', 'RM Name'), C('a', 'ACH Audit %', r => r.f.a, 1), C('am', 'ACH Audit (25)', r => r.f.a === '' ? '' : n2(r.f.a * 25)), C('m', 'RM & AM Audit %', r => r.f.m, 1), C('mm', 'RM & AM Audit (25)', r => r.f.m === '' ? '' : n2(r.f.m * 25)),
      C('s', 'Project Stats %', r => r.f.sm, 1), C('sm2', 'Project Stats (40)', r => r.f.sm === '' ? '' : n2(r.f.sm * 40)), C('r', 'Rating by PM (10)', r => r.f.rv), C('tot', 'Total (100)', r => n2(r.f.tot)), C('rank', 'Ranking', r => r.f.rank), F('tc', 'Total Centers')] };
  }
  if (sheet === 'Escalations') {
    const d = peD(sheet), byCode = new Map(base.map(b => [String(b.c.code), b]));
    const rows = Object.keys(d).filter(k => k !== '_set').sort((a, b) => String((d[b] || {}).date || '').localeCompare(String((d[a] || {}).date || '')) || b.localeCompare(a)).map(k => ({ key: k, f: {} }));
    const cf = (k, h, fn) => C(k, h, r => { const b = byCode.get(String(peVal(sheet, r.key, 'cc') || '').trim()); return b ? fn(b) : ''; });
    const diff = r => { const a = Date.parse(peVal(sheet, r.key, 'ra') || ''), b = Date.parse(peVal(sheet, r.key, 'rv') || ''); if (isNaN(a) || isNaN(b)) return ''; const m = Math.round((b - a) / 60000); return Math.floor(m / 60) + 'h ' + String(Math.abs(m % 60)).padStart(2, '0') + 'm'; };
    return { rows, addable: true, cols: [I('date', 'Date of Escalation', 'date'), I('cc', 'Center Code', 'text'), cf('cn', 'Center Name', b => b.c.name || ''), cf('city', 'City', b => b.c.city || ''), cf('state', 'State', b => b.c.state || ''), cf('rm', 'RM Name', b => b.rm), cf('am', 'AM Name', b => b.am), cf('vn', 'Vendor Name', b => b.vendor), cf('vm', 'VM Name', b => b.vm),
      I('esc', 'Escalation', 'text'), I('by', 'Raised by', 'sel', ['Client', 'Center', 'PM', 'RM', 'AM', 'Vendor', 'CCTV', 'Other']), I('nm', 'Name', 'text'), I('rev', 'Revert', 'text'), I('ra', 'Raised at', 'dt'), I('rv', 'Reverted at', 'dt'), C('df', 'Difference', diff),
      I('type', 'Type of Issue', 'text'), I('acc', 'Accountability', 'sel', ['RM', 'AM', 'Vendor', 'PM', 'Client', 'Other']), I('st', 'Status', 'sel', ['Open', 'Closed']), I('rel', 'Escalation Related To', 'text'), I('act', 'Final Actionable', 'text')] };
  }
  return { rows: [], cols: [] };
}

/* Project Stats, RM-wise. From the CRM: centers, operators, calling status, Aadhaar, selfie, age, Final Mock, CSR; reporting from Reporting Time.
   Counts the CRM does not hold (device data, chatbot, uniform ...) are typed per RM; a blank one is left out of the RM Marks. */
function peStats(p, svc, base, pcode, F, C, I) {
  const O = db.opc || {}, op = O[p.code + '|' + svc + '|Operator Calling'] || {}, mk = O[p.code + '|' + svc + '|Mock Calling'] || {}, ex = O[p.code + '|' + svc + '|Exam day Calling'] || {};
  const rt = peSheet(p, svc, 'Reporting Time'), sh = 'Project Stats', ok = new Set(['Going', 'No. Not available but confirmed']);
  const man = { Biometric: [['dd', 'Centers DD done < OP'], ['prof', 'Centers profile created'], ['tr', 'Transactions done < OP'], ['mat', 'No. of centers matched'], ['pres', 'Present candidates'], ['miss', 'Missed candidates']],
    Frisking: [['chat', 'Chatbot responses'], ['uni', 'Centers where guards are in uniform'], ['enc', 'Enclosure image received'], ['mh', 'Material handover photo received centers'], ['less', 'Centers where guards are less than required']],
    CSO: [['grad', 'Manpower with graduation'], ['gf', 'Responses on the Google form link']] }[svc] || [];
  const rows = peUniq(base.map(b => b.rm)).sort().map(n => {
    const B = base.filter(b => b.rm === n); let tcAll = 0, toAll = 0, conf = 0, photo = 0, aad = 0, age30 = 0, shiftC = 0, csr = 0, mock = 0;
    B.forEach(b => {
      if (mockFinal(mk[b.c.code] || {}) === 'Yes') mock++;
      b.x.days.forEach((dy, d) => {
        const m = +dy.m || 0; if (!(m > 0)) return; tcAll++; toAll += m;
        const s = Array.isArray(dy.s) && dy.s.length ? dy.s.filter(v => +v > 0).length : 1; shiftC += s;
        const e = ex[b.c.code + '|' + d] || {}; for (let i = 1; i <= Math.max(3, +p.shifts || 1); i++) if (/proper|sign\s*&\s*number/i.test(e['csr' + i] || '')) csr++;
        for (let k = 1; k <= m; k++) { const o = op[b.c.code + '|' + d + '|' + k] || {}; if (ok.has(o.bcs)) conf++; if (/^yes$/i.test(o.selfie || '')) photo++;
          if (svc === 'Frisking' ? String(o.aad || '').trim() : /^valid$/i.test(o.aadv || '')) aad++; if (+o.age >= 30) age30++; }
      });
    });
    const rr = rt.rows.find(r => r.key === 'RM|' + n), amr = rt.rows.filter(r => r.f.role === 'AM' && String(r.f.rm).split(', ').includes(n)).map(rt.rp);
    return { key: n, f: { pc: pcode, rm: n, maxC: B.length, maxOp: B.reduce((s, b) => s + (+b.x.all || 0), 0), tcAll, toAll, conf, photo, aad, age30, shiftC, csr, mock, rep: rr ? rt.rp(rr) : '', amn: amr.length, amp: pePAvg(amr) } };
  });
  const v = (r, k) => { const x = peVal(sh, r.key, k); return x === undefined || x === null || String(x).trim() === '' ? null : +x || 0; };
  const parts = r => { const f = r.f, out = [pePDiv(f.conf, f.toAll), pePDiv(f.aad, f.toAll)];
    if (svc === 'Biometric') { out.push(pePDiv(f.photo, f.toAll), pePDiv(f.mock, f.maxC)); const dd = v(r, 'dd'), pr = v(r, 'prof'), tr = v(r, 'tr'), mt = v(r, 'mat'), ms = v(r, 'miss');
      out.push(dd === null ? '' : 1 - pePDiv(dd, f.maxC), pr === null ? '' : pePDiv(pr, f.shiftC), tr === null ? '' : 1 - pePDiv(tr, f.maxC), f.rep, f.amp, pePDiv(f.csr, f.shiftC), mt === null ? '' : pePDiv(mt, f.shiftC));
      if (ms !== null) { const all = rows.reduce((s, x) => s + (v(x, 'miss') || 0), 0); out.push(all ? 1 - ms / all : 1); } }
    else if (svc === 'Frisking') { out.push(pePDiv(f.mock, f.maxC)); const ch = v(r, 'chat'), un = v(r, 'uni'), en = v(r, 'enc'), mh = v(r, 'mh'), ls = v(r, 'less');
      out.push(ch === null ? '' : pePDiv(ch, f.toAll), f.rep, f.amp, un === null ? '' : pePDiv(un, f.tcAll), en === null ? '' : pePDiv(en, f.tcAll), mh === null ? '' : pePDiv(mh, f.tcAll), ls === null ? '' : pePDiv(f.tcAll - ls, f.tcAll), pePDiv(f.csr, f.tcAll)); }
    else { const gr = v(r, 'grad'), gf = v(r, 'gf'); out.push(gr === null ? '' : pePDiv(gr, f.toAll), pePDiv(f.age30, f.toAll), f.rep, f.amp, gf === null ? '' : pePDiv(gf, f.maxOp)); }
    return out; };
  const marks = r => pePAvg(parts(r));
  const ranked = [...rows].sort((a, b) => (marks(b) || 0) - (marks(a) || 0));
  const fx = (k, h) => F(k, h), P2 = (k, h, num, den) => C(k, h, r => pePDiv(r.f[num], typeof den === 'function' ? den(r) : r.f[den]), 1);
  const cols = [fx('pc', 'Project Code'), fx('rm', 'RM Name'), fx('maxC', 'Max centers'), fx('maxOp', 'Max Opr Count'), fx('tcAll', 'Total Centers All Day'), fx('toAll', 'Total Opr All Day'),
    fx('conf', 'Manpower Confirmed'), P2('confp', 'Manpower Confirmed %', 'conf', 'toAll'), fx('aad', 'Aadhaar no. received'), P2('aadp', '% Aadhaar received', 'aad', 'toAll')];
  if (svc === 'Biometric') cols.push(fx('photo', 'OP Photo Received'), P2('php', 'OP Photo %', 'photo', 'toAll'), fx('mock', 'No. of mock done'), P2('mkp', '% of mock done', 'mock', 'maxC'), fx('shiftC', 'Total centers in all shifts'));
  if (svc === 'Frisking') cols.push(fx('mock', 'No. of mock done'), P2('mkp', '% of mock done', 'mock', 'maxC'));
  if (svc === 'CSO') cols.push(fx('age30', 'JCOs 30 years or above'), P2('a3p', '% JCOs 30 years or above', 'age30', 'toAll'));
  cols.push(...man.map(([k, h]) => I(k, h, 'num')), C('rep', 'RM Reporting %', r => r.f.rep, 1), fx('amn', "No. of AM's allotted"), C('amp', "% of AM's reported on time", r => r.f.amp, 1));
  if (svc !== 'CSO') cols.push(fx('csr', 'No. of proper CSR received'), C('csrp', '% of proper CSR received', r => svc === 'Biometric' ? pePDiv(r.f.csr, r.f.shiftC) : pePDiv(r.f.csr, r.f.tcAll), 1));
  cols.push(C('marks', 'RM Marks', marks, 1), C('rank', 'Ranking', r => marks(r) === '' ? '' : ranked.indexOf(r) + 1));
  return { rows, cols, marks };
}

/* ---- saved values ---- */
async function peLoad(pc, svc) {
  const k = pc + '|' + svc; if (PE.loaded[k] || PE.loading[k]) return; PE.loading[k] = true; PE.err = '';
  try {
    const out = {}; let from = 0;
    for (;;) { const { data, error } = await sb.from('pe_data').select('sheet,row_key,data').eq('project_code', pc).eq('service', svc).range(from, from + 999);
      if (error) throw error; (data || []).forEach(r => { (out[r.sheet] = out[r.sheet] || {})[r.row_key] = r.data || {}; }); if (!data || data.length < 1000) break; from += 1000; }
    PE.data[k] = out; PE.loaded[k] = true;
  } catch (e) { PE.err = /pe_data/.test(e.message || '') ? 'Run supabase/sql_041_process_excellence.sql first.' : (e.message || String(e)); PE.data[k] = PE.data[k] || {}; }
  finally { PE.loading[k] = false; if (S.view === 'pe') render(); }
}
function peSet(sheet, rk, k, val) {
  if (!peCanEdit(sheet)) return toast('Your login cannot change this sheet.', true);
  const key = peKey(), D = (PE.data[key] = PE.data[key] || {}), R = ((D[sheet] = D[sheet] || {})[rk] = D[sheet][rk] || {});
  if (val === '' || val === null) delete R[k]; else R[k] = val;
  const tk = key + '|' + sheet + '|' + rk; clearTimeout(PE.timers[tk]);
  PE.timers[tk] = setTimeout(() => peSave(PE.pc, PE.svc, sheet, rk, { ...R }), 500);
  peDraw();
}
const peSetEl = el => peSet(PE.sheet, el.dataset.rk, el.dataset.k, el.value);
async function peSave(pc, svc, sheet, rk, data) {
  PE.saving++; peStatus();
  const { error } = await sb.from('pe_data').upsert({ project_code: pc, service: svc, sheet, row_key: rk, data, updated_by_name: String((document.getElementById('uname') || {}).textContent || ''), updated_at: new Date().toISOString() });
  PE.saving--; if (error) { PE.err = 'Not saved: ' + error.message; toast(PE.err, true); } peStatus();
}
function peStatus() { const e = document.getElementById('pe_st'); if (e) e.textContent = PE.saving ? 'Saving...' : PE.err ? '' : 'All changes saved'; }
function peAddRow() { const k = 'e' + Date.now(); peSet('Escalations', k, 'date', new Date().toISOString().slice(0, 10)); PE.page = 0; }
function peDelRow(k) { if (!confirm('Delete this escalation?')) return; const D = peD('Escalations'); delete D[k]; sb.from('pe_data').delete().match({ project_code: PE.pc, service: PE.svc, sheet: 'Escalations', row_key: k }).then(({ error }) => { if (error) toast('Not deleted: ' + error.message, true); }); peDraw(); }

/* ---- screen ---- */
function peRowsFor(def) {
  let rows = def.rows; const me = peMe();
  if (ROLE === 'RM') rows = rows.filter(r => !r.f.rm || String(r.f.rm).toLowerCase().split(', ').includes(me) || (PE.sheet === 'Escalations'));
  if (ROLE === 'AM') rows = rows.filter(r => r.f.am ? String(r.f.am).toLowerCase() === me : false);
  const q = PE.q.trim().toLowerCase(); if (q) rows = rows.filter(r => def.cols.some(c => String(peCell(def, r, c)).toLowerCase().includes(q)));
  return rows;
}
function peCell(def, r, c) { if (c.t === 'fix' || c.t === 'calc') { const v = c.v(r); return c.isPct ? pePct(v) : v ?? ''; } return peVal(PE.sheet, r.key, c.k) ?? ''; }
function peInput(r, c) {
  const v = peVal(PE.sheet, r.key, c.k) ?? '', a = `data-rk="${esc(r.key)}" data-k="${c.k}" onchange="peSetEl(this)"`;
  if (c.t === 'yn' || c.t === 'sel') return `<select ${a}><option value=""></option>${(c.t === 'yn' ? PE_YN : c.o).map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  const type = { num: 'number', date: 'date', dt: 'datetime-local', time: 'text' }[c.t] || 'text';
  return `<input type="${type}" value="${esc(v)}" ${a} style="min-width:${c.t === 'num' ? 70 : c.t === 'text' ? 140 : 120}px">`;
}
function peDraw() {
  const box = document.getElementById('pe_tbl'); if (!box) return;
  const p = getP(PE.pc); if (!p) return;
  let def; try { def = peSheet(p, PE.svc, PE.sheet); } catch (e) { box.innerHTML = `<div class="empty">Could not build ${esc(PE.sheet)}: ${esc(e.message)}</div>`; return; }
  const ed = peCanEdit(PE.sheet), rows = peRowsFor(def), per = 100, pages = Math.max(1, Math.ceil(rows.length / per)); if (PE.page >= pages) PE.page = pages - 1;
  const set = (def.settings || []).map(([k, l]) => `<label style="display:inline-flex;gap:6px;align-items:center;margin-right:12px">${esc(l)} ${ed ? `<input value="${esc(peVal(PE.sheet, '_set', k) || '')}" style="width:90px" data-rk="_set" data-k="${k}" onchange="peSetEl(this)">` : `<b>${esc(peVal(PE.sheet, '_set', k) || '-')}</b>`}</label>`).join('');
  const body = rows.slice(PE.page * per, PE.page * per + per).map(r => `<tr>${def.cols.map(c => `<td data-label="${esc(c.h)}">${(c.t === 'fix' || c.t === 'calc' || !ed) ? esc(String(peCell(def, r, c))) : peInput(r, c)}</td>`).join('')}${def.addable && ed ? `<td><button class="btn ghost sm" data-rk="${esc(r.key)}" onclick="peDelRow(this.dataset.rk)">Delete</button></td>` : ''}</tr>`).join('');
  box.innerHTML = `${set ? `<div class="card" style="padding:10px 12px;margin:0 0 8px">${set}</div>` : ''}
    <div class="tw" style="max-height:64vh;overflow:auto"><table><thead><tr>${def.cols.map(c => `<th title="${c.t === 'calc' ? 'Calculated' : c.t === 'fix' ? 'From the CRM' : 'Typed'}">${esc(c.h)}</th>`).join('')}${def.addable && ed ? '<th></th>' : ''}</tr></thead>
    <tbody>${body || `<tr><td colspan="${def.cols.length + 1}"><div class="empty">${def.addable ? 'No escalations yet.' : 'No rows: this service has no centers (or RM / AM) in this project yet.'}</div></td></tr>`}</tbody></table></div>
    <div class="row" style="gap:10px;align-items:center;margin-top:8px"><button class="btn ghost sm" onclick="PE.page=Math.max(0,PE.page-1);peDraw()">Prev</button><span>Page ${PE.page + 1} of ${pages} · ${rows.length} rows</span><button class="btn ghost sm" onclick="PE.page=Math.min(${pages - 1},PE.page+1);peDraw()">Next</button></div>`;
}
function peExcel() {
  const p = getP(PE.pc); if (!p) return; const def = peSheet(p, PE.svc, PE.sheet), rows = peRowsFor(def);
  const ws = XLSX.utils.aoa_to_sheet([def.cols.map(c => c.h), ...rows.map(r => def.cols.map(c => peCell(def, r, c)))]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, PE.sheet.slice(0, 30)); XLSX.writeFile(wb, fsafe(p.code + '_' + PE_SVC[PE.svc] + '_' + PE.sheet) + '.xlsx');
}
function pePick(k, v) { if (k === 'pc') { PE.pc = v; try { localStorage.setItem('ec_pe_pc', v); } catch (e) { } PE.svc = ''; } if (k === 'svc') PE.svc = v; if (k === 'sheet') PE.sheet = v; PE.page = 0; render(); }
function vPE() {
  const list = (db.projects || []).filter(p => (p.services || []).length).sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')));
  if (!list.find(p => p.code === PE.pc)) PE.pc = (list[0] || {}).code || '';
  const p = getP(PE.pc), svcs = p ? (p.services || []).filter(s => PE_SVC[s]) : []; if (!svcs.includes(PE.svc)) PE.svc = svcs[0] || '';
  const head = `<h2>Process Excellence</h2><p class="lead">Audit compliance per project and service. Rows come from the CRM; the audit team fills the audit columns; %, marks and ranks are calculated.</p>
    <div class="card" style="padding:12px"><div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">
      <label>Project <select onchange="pePick('pc',this.value)" style="min-width:280px">${list.map(x => `<option value="${esc(x.code)}" ${x.code === PE.pc ? 'selected' : ''}>${esc(projTitle(x))}</option>`).join('')}</select></label>
      <div class="seg">${svcs.map(s => `<button class="${s === PE.svc ? 'on' : ''}" onclick="pePick('svc','${s}')">${PE_SVC[s]}</button>`).join('')}</div>
      <span id="pe_st" class="muted" style="font-size:12.5px"></span></div>
      <div class="seg" style="margin-top:10px;flex-wrap:wrap">${PE_SHEETS.map(s => `<button class="${s === PE.sheet ? 'on' : ''}" onclick="pePick('sheet','${s}')">${s}</button>`).join('')}</div></div>`;
  if (!p) return head + '<div class="empty">No project with services yet.</div>';
  if (typeof SBX !== 'undefined' && SBX.projReady && !SBX.projReady(PE.pc)) { SBX.loadProject(PE.pc).then(() => { if (S.view === 'pe') render(); }); return head + '<div class="empty">Loading the project...</div>'; }
  const k = peKey(); if (!PE.loaded[k]) { peLoad(PE.pc, PE.svc); if (!PE.err) return head + '<div class="empty">Loading the audit data...</div>'; }
  setTimeout(() => { peDraw(); peStatus(); }, 0);
  const def = PE.sheet === 'Escalations' && peCanEdit('Escalations');
  return head + `${PE.err ? `<div class="card" style="color:var(--err)">${esc(PE.err)}</div>` : ''}
    <div class="row" style="gap:8px;align-items:center;margin:10px 0"><b>${esc(PE.sheet)} - ${PE_SVC[PE.svc]}</b>
      <input placeholder="Search" value="${esc(PE.q)}" oninput="PE.q=this.value;PE.page=0;peDraw()" style="width:220px">
      ${def ? '<button class="btn or sm" onclick="peAddRow()">+ Escalation</button>' : ''}<button class="btn ghost sm" onclick="peExcel()">Download Excel</button>
      ${peCanEdit(PE.sheet) ? '' : '<span class="muted" style="font-size:12.5px">View only</span>'}</div><div id="pe_tbl"></div>`;
}
