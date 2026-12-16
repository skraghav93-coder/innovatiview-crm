/* [26.12] PROCESS EXCELLENCE - audit compliance of a project, per service (BIO / FRI / CSO), in place of the audit Google Sheet.
   Its own project dropdown. Sheets per service of that project:
     ACH Audit, RM & AM Audit, Reporting Time, Project Stats (RM), Rating by PM, Final Dashboard (RM), Escalations.
   Rows and fixed columns come from the CRM (centers, RM / AM, vendor, city head, counts, calling data); the team fills the audit
   columns; % and marks are calculated as in the audit sheet. Each sheet has its own table (sql_042, list in pe_columns) holding the whole row; typed changes go to change_log (edit history).
   Who: Super Admin / Admin and Special logins with edit on "Process Excellence" fill everything; a Project Manager fills Rating by PM and
   Escalations of his projects; RM / AM see their own rows. */
const PE_SVC = { Biometric: 'BIO', Frisking: 'FRI', CSO: 'CSO (JCO)' };
const PE_SHEETS = ['ACH Audit', 'RM & AM Audit', 'Selfie Audit', 'Reporting Time', 'Project Stats', 'Project Stats (VM)', 'Project Stats (AM)', 'Rating by PM', 'Final Dashboard', 'Vendor Score', 'VM Score', 'AM Score', 'PM Score', 'Escalations'];
const PE_SELFIE_NAME = { Biometric: 'Selfie Biometric Audit', Frisking: 'Frisking Audit', CSO: 'CSO Audit' };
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
    return { c, x, rm: String(a.rm || '').trim(), am: String(a.am || '').trim(), amId: a.amId || '', vendor: v.holder || v.vname || c.vc || '', vc: c.vc || '', vm: v.vm || '', ch: peAchOf(p.code, svc, c.code) };
  }));
}
/* ACH Name & No: the copy taken by "Refresh ACH from CRM" (pe_ach, sql_046), not the live center list */
const peAchOf = (pc, svc, code) => { const A = (PE.ach || {})[pc + '|' + svc]; return A && A.map[code] !== undefined ? A.map[code] : ''; };
const peUniq = a => [...new Set(a.filter(Boolean))];
/* rows are kept by employee ID (People DB) when the name matches one person, so a renamed person keeps his typed values */
function peId(name) { const n = String(name || '').trim().toLowerCase(); if (!n) return ''; const e = (db.employees || []).filter(x => String(x.name || '').trim().toLowerCase() === n); return e.length === 1 && e[0].id ? String(e[0].id) : String(name).trim(); }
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
    const rows = [...g].map(([lk, b]) => ({ key: [peId(b[0].rm), b[0].amId || b[0].am, b[0].c.state, b[0].c.city, b[0].vc, b[0].ch].join('|'), lk, f: { pc: pcode, rm: b[0].rm, am: b[0].am, amId: b[0].amId, state: b[0].c.state, city: b[0].c.city, vendor: b[0].vendor, ch: b[0].ch, n: b.length, mp: b.reduce((s, x) => s + (+x.x.all || 0), 0) } }));
    const fin = r => { const d = peD(sheet)[r.key] || {}; return K.some((_, i) => d['c' + i]) ? K.filter((_, i) => /^(yes|n\/a)$/i.test(d['c' + i] || '')).length : ''; };
    const fp = r => { const f = fin(r); return f === '' ? '' : f / K.length; };
    return { rows, cols: [F('pc', 'Project'), F('rm', 'RM Name'), F('am', 'AM Name'), F('amId', 'AM ID'), F('state', 'State'), F('city', 'City'), F('vendor', 'Vendor'), F('ch', 'ACH Name & No'), F('n', 'No of centers allotted'), F('mp', 'Manpower count'),
      ...(svc === 'Biometric' ? [I('loc', 'Biometric Location', 'text')] : []), ...K.map((h, i) => I('c' + i, h, 'yn')), C('fin', 'Final', fin), C('fp', 'Final %', fp, 1),
      I('rma', 'RM Allotment', 'text'), I('ama', 'AM Allotment', 'text'), I('rem', 'Remarks', 'text')], pctOf: fp };
  }
  if (sheet === 'Reporting Time') {
    const rms = peUniq(base.map(b => b.rm)).sort(), ams = [...peGroup(base.filter(b => b.am), b => b.am)].map(([am, b]) => ({ am, rm: peUniq(b.map(x => x.rm)).join(', ') })).sort((a, b) => a.am.localeCompare(b.am));
    const pm = () => peVal(sheet, '_set', 'pm') || '';
    const vms = peUniq(base.map(b => b.vm)).sort();
    const amId = new Map(base.map(b => [b.am, b.amId]));
    const rows = [...rms.map(n => ({ key: 'RM|' + peId(n), lk: 'RM|' + n, f: { role: 'RM', name: n, rm: n } })), ...ams.map(a => ({ key: 'AM|' + (amId.get(a.am) || a.am), lk: 'AM|' + a.am, f: { role: 'AM', name: a.am, rm: a.rm, am: a.am } })), ...vms.map(n => ({ key: 'VM|' + peId(n), lk: 'VM|' + n, f: { role: 'VM', name: n, vm: n } }))];
    const rp = r => peRep(peVal(sheet, r.key, 't'), pm());
    return { rows, settings: [['pm', 'Reporting time assigned by PM (e.g. 05:30)', 'time']], cols: [F('role', 'Role'), F('name', 'Name'), F('rm', 'RM'), C('pm', 'Assigned by PM', () => pm()), I('t', 'Reported at (HH:MM or "On time")', 'text'), C('rp', 'Reporting %', rp, 1), I('rem', 'Remarks', 'text')], rp };
  }
  if (sheet === 'Rating by PM') {
    const rows = peUniq(base.map(b => b.rm)).sort().map(n => ({ key: peId(n), lk: n, f: { rm: n } }));
    const tot = r => { const d = peD(sheet)[r.key] || {}; return PE_RATE.some(([k]) => d[k] !== undefined && d[k] !== '') ? PE_RATE.reduce((s, [k]) => s + (+d[k] || 0), 0) : ''; };
    return { rows, cols: [F('rm', 'RM Name'), ...PE_RATE.map(([k, h]) => I(k, h + ' (0-2)', 'num')), C('tot', 'Total (out of 10)', tot)], tot };
  }
  if (sheet === 'Project Stats') return peStats(p, svc, base, pcode, F, C, I);
  if (sheet === 'Selfie Audit') return peSelfie(p, svc, base, pcode, F, C, I);
  if (['Project Stats (VM)', 'Project Stats (AM)', 'Vendor Score', 'VM Score', 'AM Score', 'PM Score'].includes(sheet)) return peScores(p, svc, base, pcode, F, C, I, sheet);
  if (sheet === 'Final Dashboard') {
    const ach = peSheet(p, svc, 'ACH Audit'), ra = peSheet(p, svc, 'RM & AM Audit'), ps = peSheet(p, svc, 'Project Stats'), rt = peSheet(p, svc, 'Rating by PM');
    const has = (r, n) => String(r.f.rm || '').split(', ').map(s => s.toLowerCase()).includes(String(n).toLowerCase());
    const rows = peUniq(base.map(b => b.rm)).sort().map(n => {
      const a = pePAvg(ach.rows.filter(r => has(r, n)).map(ach.pctOf)), m = pePAvg(ra.rows.filter(r => has(r, n)).map(ra.pctOf)), s = (ps.rows.find(r => r.f.rm === n) || null), sm = s ? ps.marks(s) : '', rr = rt.rows.find(r => r.f.rm === n), rv = rr ? rt.tot(rr) : '';
      const tot = (a === '' ? 0 : a * 25) + (m === '' ? 0 : m * 25) + (sm === '' ? 0 : sm * 40) + (rv === '' ? 0 : rv);
      return { key: peId(n), lk: n, f: { pc: pcode, rm: n, a, m, sm, rv, tot, tc: base.filter(b => b.rm === n).length } };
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
    const B = base.filter(b => b.rm === n), K = peCount(p, svc, B, op, mk, ex);
    const rr = rt.rows.find(r => r.f.role === 'RM' && r.f.name === n), amr = rt.rows.filter(r => r.f.role === 'AM' && String(r.f.rm).split(', ').includes(n)).map(rt.rp);
    return { key: peId(n), lk: n, f: { pc: pcode, rm: n, ...K, rep: rr ? rt.rp(rr) : '', amn: amr.length, amp: pePAvg(amr) } };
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


/* counts of a set of centers (an RM's, a vendor's, an AM's): from Operator Calling, Mock Calling (Final Mock) and Exam day Calling (CSR) */
function peCount(p, svc, B, op, mk, ex) {
  const ok = new Set(['Going', 'No. Not available but confirmed']); let tcAll = 0, toAll = 0, conf = 0, photo = 0, aad = 0, age30 = 0, shiftC = 0, csr = 0, mock = 0;
  B.forEach(b => {
    if (mockFinal(mk[b.c.code] || {}) === 'Yes') mock++;
    b.x.days.forEach((dy, d) => {
      const m = +dy.m || 0; if (!(m > 0)) return; tcAll++; toAll += m;
      shiftC += Array.isArray(dy.s) && dy.s.length ? dy.s.filter(v => +v > 0).length : 1;
      const e = ex[b.c.code + '|' + d] || {}; for (let i = 1; i <= Math.max(3, +p.shifts || 1); i++) if (/proper|sign\s*&\s*number/i.test(e['csr' + i] || '')) csr++;
      for (let k = 1; k <= m; k++) { const o = op[b.c.code + '|' + d + '|' + k] || {}; if (ok.has(o.bcs)) conf++; if (/^yes$/i.test(o.selfie || '')) photo++;
        if (svc === 'Frisking' ? String(o.aad || '').trim() : /^valid$/i.test(o.aadv || '')) aad++; if (+o.age >= 30) age30++; }
    });
  });
  return { maxC: B.length, maxOp: B.reduce((s, b) => s + (+b.x.all || 0), 0), tcAll, toAll, conf, photo, aad, age30, shiftC, csr, mock };
}
const peOpc = (p, svc, sh) => ((db.opc || {})[p.code + '|' + svc + '|' + sh] || {});

/* Selfie Biometric Audit / Frisking Audit / CSO Audit: one row per center and exam date with manpower that day. Required and reached come from the CRM
   (Exam day Calling); the auditor fills geo-tag time, selfie, counts, remarks, exit selfie. Proper = reached - improper; exit selfie count = required when completed. */
function peSelfie(p, svc, base, pcode, F, C, I) {
  const ex = peOpc(p, svc, 'Exam day Calling'), op = peOpc(p, svc, 'Operator Calling'), sh = 'Selfie Audit', fr = svc === 'Frisking', cso = svc === 'CSO', rows = [];
  base.forEach(b => b.x.days.forEach((dy, d) => {
    const m = +dy.m || 0; if (!(m > 0)) return; const e = ex[b.c.code + '|' + d] || {}, sup = op[b.c.code + '|' + d + '|1'] || {};
    const shifts = Array.isArray(dy.s) && dy.s.length ? dy.s.map((v, i) => +v > 0 ? 'S' + (i + 1) : '').filter(Boolean).join('') : '';
    rows.push({ key: b.c.code + '|' + sheetDayIso(p, d), lk: b.c.code + '|' + d, f: { pc: pcode, client: b.c.client || '', code: b.c.code, name: b.c.name || '', city: b.c.city || '', state: b.c.state || '', rm: b.rm, am: b.am, vendor: b.vendor, vm: b.vm, ch: b.ch,
      req: m, male: dy.male, female: dy.female, bag: dy.bag || 0, reached: fr ? ((+e.mrf || 0) + (+e.frf || 0) + (+e.cb || 0)) || '' : cso ? e.csor || '' : e.mpr || '', date: dayLbl(p, d), shifts,
      vc: typeof vcoName === 'function' ? vcoName(b.c) : '', sup: [sup.name, sup.num].filter(Boolean).join('-'), exs: e.exs || '' } });
  }));
  const proper = r => { const a = peVal(sh, r.key, 'rc'), bb = peVal(sh, r.key, 'ic'); return a === undefined || a === '' ? '' : (+a || 0) - (+bb || 0); };
  const exitC = r => { const v = peVal(sh, r.key, 'ex') || ''; return /^completed$/i.test(v) || (cso && /early exit/i.test(v)) ? r.f.req : ''; };
  return { rows, title: PE_SELFIE_NAME[svc], cols: [F('client', 'Client Code'), F('code', 'Center Code'), F('name', 'Center Name'), F('city', 'City'), F('state', 'State'), F('rm', 'RM Name'), F('am', 'AM Name'), F('vendor', 'Vendor Name'), F('vm', 'VM Name'), F('ch', 'ACH Name & No'),
    ...(fr ? [F('male', '# Guard (M)'), F('female', '# Guard (F)'), F('bag', 'Crowd / Baggage')] : []), F('req', fr ? 'Total Guards Required' : cso ? 'Total CSO Required' : 'Total Bio OP Required'), F('reached', 'Manpower Reached (Exam day Calling)'),
    F('date', 'Exam Date'), F('shifts', 'Shifts'), I('gt', 'Geo-Tag Time', 'text'), I('gs', 'Geo Tagging Selfie', 'sel', ['Received', 'Not Received', 'Partial']), I('rc', 'Manpower Reached Count', 'num'), I('ic', 'Improper Manpower Count', 'num'), C('pr', 'Proper Manpower Count', proper),
    ...(fr ? [I('q', 'Quality of Guards', 'sel', ['Good', 'Average', 'Poor']), I('gc', 'Guards Criteria', 'sel', ['Met', 'Not Met']), I('iss', 'Issues', 'text')] : cso ? [I('age', 'Age Criteria', 'sel', ['Met', 'Not Met']), I('gr', 'Groomed / Not Groomed', 'sel', ['Groomed', 'Not Groomed'])] : []),
    I('rem', 'Remarks', 'text'), I('orem', 'Other Remarks', 'text'), I('aud', 'Auditor Name & Contact', 'text'), F('exs', 'Exit Selfie (Exam day Calling)'), I('ex', 'Exit Selfie', 'sel', ['Completed', 'Early Exit', 'Not Received']), C('exc', 'Exit Selfie Count', exitC),
    F('vc', 'VC'), F('sup', fr ? 'Head Guard Name & Number' : cso ? 'JCO Name & No' : 'Supervisor Name & Number')] };
}

/* Project Stats per VM (vendor, city), per AM; Vendor, VM, AM and PM scores - weights as in the audit sheet */
function peScores(p, svc, base, pcode, F, C, I, sheet) {
  const op = peOpc(p, svc, 'Operator Calling'), mk = peOpc(p, svc, 'Mock Calling'), ex = peOpc(p, svc, 'Exam day Calling'), rt = peSheet(p, svc, 'Reporting Time'), ach = peSheet(p, svc, 'ACH Audit'), ra = peSheet(p, svc, 'RM & AM Audit');
  const n1 = v => v === '' ? '' : Math.round(v * 10) / 10, pmT = peVal('Reporting Time', '_set', 'pm') || '';
  const vmSheet = 'Project Stats (VM)', amSheet = 'Project Stats (AM)';
  const tv = (sh, r, k) => { const x = peVal(sh, r.key, k); return x === undefined || x === null || String(x).trim() === '' ? null : +x || 0; };
  /* Project Stats (VM): per VM + state + city + vendor + ACH */
  const vmRows = () => [...peGroup(base, b => [b.vm, b.c.state, b.c.city, b.vc, b.ch].join('|'))].map(([lk, B]) => ({ key: [peId(B[0].vm), B[0].c.state, B[0].c.city, B[0].vc, B[0].ch].join('|'), lk, f: { pc: pcode, vm: B[0].vm, state: B[0].c.state, city: B[0].c.city, vendor: B[0].vendor, vc: B[0].vc, ch: B[0].ch, zm: peUniq(B.map(b => b.c.zm)).join(', '), ...peCount(p, svc, B, op, mk, ex) } }));
  const vmPre = r => { const f = r.f, dd = tv(vmSheet, r, 'dd'), pr = tv(vmSheet, r, 'prof'), tr = tv(vmSheet, r, 'tr'), vr = rt.rows.find(x => x.f.role === 'VM' && x.f.name === f.vm);
    return pePAvg([pePDiv(f.conf, f.toAll), svc === 'Biometric' ? pePDiv(f.photo, f.toAll) : '', pePDiv(f.aad, f.toAll), pePDiv(f.mock, f.maxC), dd === null ? '' : 1 - pePDiv(dd, f.maxC), pr === null ? '' : pePDiv(pr, f.maxC), tr === null ? '' : 1 - pePDiv(tr, f.maxC), vr ? rt.rp(vr) : '']); };
  const vmAch = r => pePAvg(ach.rows.filter(a => a.f.state === r.f.state && a.f.city === r.f.city && a.f.vendor === r.f.vendor).map(ach.pctOf));
  const vmPost = r => { const f = r.f, mr = tv(vmSheet, r, 'mrev'), rr = tv(vmSheet, r, 'rate'), mt = tv(vmSheet, r, 'mat');
    return pePAvg([pePDiv(f.csr, svc === 'Biometric' ? f.shiftC : f.tcAll), mt === null ? '' : pePDiv(mt, f.shiftC), mr === null ? '' : mr / 100, rr === null ? '' : rr / 100]); };
  const vmTotal = r => pePAvg([vmPre(r), vmPost(r)]);
  if (sheet === vmSheet) {
    const rows = vmRows(), ranked = [...rows].sort((a, b) => (vmTotal(b) || 0) - (vmTotal(a) || 0)), P = (k, h, fn) => C(k, h, fn, 1);
    return { rows, cols: [F('pc', 'Project Code'), F('vm', 'VM Name'), F('state', 'State'), F('city', 'City'), F('vendor', 'Vendor'), F('vc', 'Vendor Code'), F('ch', 'ACH Name & No'), F('maxC', 'Max centers'), F('maxOp', 'Max Opr Count'), F('tcAll', 'Total Centers All Day'), F('toAll', 'Total Opr All Day'),
      F('conf', 'Manpower Confirmed'), P('cp', 'Manpower Confirmed %', r => pePDiv(r.f.conf, r.f.toAll)), F('aad', 'Aadhaar received'), P('ap', '% Aadhaar', r => pePDiv(r.f.aad, r.f.toAll)), F('mock', 'Mock done'), P('mp', '% Mock', r => pePDiv(r.f.mock, r.f.maxC)),
      ...(svc === 'Biometric' ? [I('dd', 'Centers DD done < OP', 'num'), I('prof', 'Centers profile created', 'num'), I('tr', 'Transactions done < OP', 'num')] : []),
      P('vrep', 'VM Reporting %', r => { const v = rt.rows.find(x => x.f.role === 'VM' && x.f.name === r.f.vm); return v ? rt.rp(v) : ''; }), P('pre', 'PRE EXAM %', vmPre),
      F('csr', 'Proper CSR received'), ...(svc === 'Biometric' ? [I('mat', 'No. of centers matched', 'num')] : []), I('mrev', 'Material Reverse After Exam %', 'num'), I('rate', 'RM Vendor Rating %', 'num'), P('post', 'POST EXAM %', vmPost),
      P('ach', 'ACH Audit %', vmAch), P('tot', 'VM Total Marks', vmTotal), C('rank', 'Rank', r => vmTotal(r) === '' ? '' : ranked.indexOf(r) + 1)], vmPre, vmPost, vmAch };
  }
  if (sheet === 'Vendor Score') {
    const V = vmRows(), g = peGroup(V, r => r.f.vc + '|' + r.f.state + '|' + r.f.city);
    const rows = [...g].map(([key, R]) => { const pre = pePAvg(R.map(vmPre)), post = pePAvg(R.map(vmPost)), a = pePAvg(R.map(vmAch)), rr = pePAvg(R.map(r => { const x = tv(vmSheet, r, 'rate'); return x === null ? '' : x / 100; }));
      const tot = [[pre, 25], [post, 40], [a, 25], [rr, 10]].reduce((s, [v, w]) => s + (v === '' ? 0 : v * w), 0);
      return { key, f: { pc: pcode, zm: R[0].f.zm, vc: R[0].f.vc, vendor: R[0].f.vendor, state: R[0].f.state, city: R[0].f.city, tc: R.reduce((s, r) => s + r.f.maxC, 0), mp: R.reduce((s, r) => s + r.f.maxOp, 0), pre, post, a, rr, tot } }; });
    return { rows, cols: [F('pc', 'Project Name'), F('zm', 'ZM'), F('vc', 'Vendor Code'), F('vendor', 'Vendor Name'), F('state', 'State'), F('city', 'City'), F('tc', 'Total centers'), F('mp', 'Manpower count'),
      C('prem', 'PRE EXAM MARKS (25)', r => r.f.pre === '' ? '' : n1(r.f.pre * 25)), C('prep', 'PRE EXAM %', r => r.f.pre, 1), C('postm', 'POST EXAM MARKS (40)', r => r.f.post === '' ? '' : n1(r.f.post * 40)), C('postp', 'POST EXAM %', r => r.f.post, 1),
      C('achm', 'ACH AUDIT MARKS (25)', r => r.f.a === '' ? '' : n1(r.f.a * 25)), C('achp', 'ACH AUDIT %', r => r.f.a, 1), C('rrm', 'Ratings by RM (10)', r => r.f.rr === '' ? '' : n1(r.f.rr * 10)), C('rrp', 'Ratings by RM %', r => r.f.rr, 1), C('tot', 'Final Score (100)', r => n1(r.f.tot))] };
  }
  if (sheet === 'VM Score') {
    const V = vmRows(), g = peGroup(V, r => r.f.vm), sh = 'VM Score';
    const rows = [...g].map(([vm, R]) => ({ key: peId(vm), lk: vm, f: { pc: pcode, vm, zm: peUniq(R.map(r => r.f.zm)).join(', '), tc: R.reduce((s, r) => s + r.f.maxC, 0), mp: R.reduce((s, r) => s + r.f.maxOp, 0), pre: pePAvg(R.map(vmPre)), post: pePAvg(R.map(vmPost)) } }));
    const cl = r => { const x = tv(sh, r, 'cl'); return x === null ? '' : x / 100; }, pm = r => tv(sh, r, 'pm');
    const tot = r => [[r.f.pre, 25], [r.f.post, 25], [cl(r), 40]].reduce((s, [v, w]) => s + (v === '' ? 0 : v * w), 0) + (pm(r) || 0);
    return { rows, cols: [F('pc', 'Project Name'), F('vm', 'VM Name'), F('zm', 'ZM'), F('tc', 'Total centers'), F('mp', 'Manpower count'), C('prep', 'PRE EXAM %', r => r.f.pre, 1), C('prem', 'PRE EXAM MARKS (25)', r => r.f.pre === '' ? '' : n1(r.f.pre * 25)),
      C('postp', 'POST EXAM %', r => r.f.post, 1), C('postm', 'POST EXAM MARKS (25)', r => r.f.post === '' ? '' : n1(r.f.post * 25)), I('cl', 'Project Closure %', 'num'), C('clm', 'Project Closure Marks (40)', r => cl(r) === '' ? '' : n1(cl(r) * 40)),
      I('pm', 'PM Marks (out of 10)', 'num'), C('tot', 'Final Marks (100)', r => n1(tot(r))), C('totp', 'Final %', r => tot(r) / 100, 1)] };
  }
  /* AM: Project Stats per RM + AM, AM Score = RM & AM Audit 30% + Project Stats 70% */
  const amRows = () => [...peGroup(base.filter(b => b.am), b => b.rm + '|' + b.am)].map(([lk, B]) => ({ key: peId(B[0].rm) + '|' + (B[0].amId || B[0].am), lk, f: { pc: pcode, rm: B[0].rm, am: B[0].am, amId: B[0].amId, ...peCount(p, svc, B, op, mk, ex) } }));
  const amRep = r => { const v = rt.rows.find(x => x.f.role === 'AM' && x.f.name === r.f.am); return v ? rt.rp(v) : ''; };
  const amMarks = r => { const f = r.f; return pePAvg([pePDiv(f.conf, f.toAll), svc === 'Biometric' ? pePDiv(f.photo, f.toAll) : '', pePDiv(f.aad, f.toAll), pePDiv(f.mock, f.maxC), amRep(r), svc !== 'CSO' ? pePDiv(f.csr, svc === 'Biometric' ? f.shiftC : f.tcAll) : '']); };
  if (sheet === amSheet) {
    const rows = amRows(), ranked = [...rows].sort((a, b) => (amMarks(b) || 0) - (amMarks(a) || 0)), P = (k, h, fn) => C(k, h, fn, 1);
    return { rows, cols: [F('pc', 'Project Code'), F('rm', 'RM Name'), F('am', 'AM Name'), F('amId', 'AM ID'), F('maxC', 'Max centers'), F('maxOp', 'Max Opr Count'), F('tcAll', 'Total Centers All Day'), F('toAll', 'Total Opr All Day'),
      F('conf', 'Manpower Confirmed'), P('cp', 'Manpower Confirmed %', r => pePDiv(r.f.conf, r.f.toAll)), ...(svc === 'Biometric' ? [F('photo', 'OP Photo Received'), P('php', 'OP Photo %', r => pePDiv(r.f.photo, r.f.toAll))] : []),
      F('aad', 'Aadhaar received'), P('ap', '% Aadhaar', r => pePDiv(r.f.aad, r.f.toAll)), F('mock', 'Mock done'), P('mp', '% Mock', r => pePDiv(r.f.mock, r.f.maxC)), P('rep', "AM Reporting %", amRep),
      ...(svc !== 'CSO' ? [F('csr', 'Proper CSR received'), P('csrp', '% proper CSR', r => pePDiv(r.f.csr, svc === 'Biometric' ? r.f.shiftC : r.f.tcAll))] : []), P('marks', 'AM Marks', amMarks), C('rank', 'Ranking', r => amMarks(r) === '' ? '' : ranked.indexOf(r) + 1)], amMarks };
  }
  if (sheet === 'AM Score') {
    const sh = 'AM Score', rows = amRows();
    const au = r => pePAvg(ra.rows.filter(x => x.f.rm === r.f.rm && x.f.am === r.f.am).map(ra.pctOf)), fin = r => { const a = au(r), m = amMarks(r); return a === '' && m === '' ? '' : (a === '' ? 0 : a * 30) + (m === '' ? 0 : m * 70); };
    return { rows, cols: [F('pc', 'Project Code'), F('rm', 'RM Name'), F('am', 'AM Name'), F('amId', 'AM ID'), F('maxC', 'Total centers'), F('maxOp', 'Manpower count'),
      C('au', 'RM & AM Audit %', au, 1), C('ms', 'Project Stats %', amMarks, 1), C('aum', 'RM & AM Audit (30)', r => au(r) === '' ? '' : n1(au(r) * 30)), C('msm', 'Project Stats (70)', r => amMarks(r) === '' ? '' : n1(amMarks(r) * 70)),
      C('fin', 'Final Score (100)', r => fin(r) === '' ? '' : n1(fin(r))), I('ass', 'AM Assessment %', 'num'), I('ld', 'L&D Score', 'num'), I('tr', 'Trainer', 'text')] };
  }
  if (sheet === 'PM Score') {
    /* Project Stats (PM): one row for this project and service. Pre exam 45 (10 checks x 3 + Tech Audit 10 + Vendor Coordination 5), RM Performance 25
       (RM Project Stats average x 20 + client escalations resolved x 5), Post exam 30 (6 checks x 5). Yes / Not Required = full marks, No = 0. */
    const sh = 'PM Score', PRE = ['Dimension check', 'Material requirement confirmed to SCM', 'IT asset request', 'SOW shared with RMs', 'Training videos shared', 'Informed RM for CSR hard copies', 'Mock day CSR', 'Exam day CSR', 'List shared with Delivery', 'Hotel booking before 4 PM'];
    const POST = ['Google sheet, RM / AM checklist verified', 'Punctuality', 'Selfies', 'CSR (soft copies)', 'CSR (hard copies)', 'Feedback to low performer RMs'];
    const yn = ['Yes', 'No', 'Not Required'], mk_ = (v, w) => v === 'Yes' || v === 'Not Required' ? w : v === 'No' ? 0 : '';
    const ps = peSheet(p, svc, 'Project Stats'), rmAvg = pePAvg(ps.rows.map(ps.marks)), esc_ = Object.entries(peD('Escalations')).filter(([k]) => k !== '_set').map(([, d]) => d).filter(d => d.st);
    const escPct = esc_.length ? esc_.filter(d => d.st === 'Closed').length / esc_.length : '';
    const pm = (getP(p.code).pmBy || {})[svc]; const pmName = Array.isArray(pm) ? pm.map(id => (db.employees.find(e => e.id === id) || {}).name || id).join(', ') : (p.pm || []).map(id => (db.employees.find(e => e.id === id) || {}).name || id).join(', ');
    const rows = [{ key: 'pm', f: { pc: pcode, svc: PE_SVC[svc], pm: pmName, tc: base.length, rmAvg, escPct } }];
    const pre = r => { const d = peD(sh)[r.key] || {}; const a = PRE.map((_, i) => mk_(d['a' + i], 3)), t = tv(sh, r, 'tech'), vc = tv(sh, r, 'vcm'); return a.reduce((s, v) => s + (v || 0), 0) + (t || 0) + (vc === null ? 5 : vc / 100 * 5); };
    const post = r => { const d = peD(sh)[r.key] || {}; return POST.map((_, i) => mk_(d['b' + i], 5)).reduce((s, v) => s + (v || 0), 0); };
    const rmp = r => (r.f.rmAvg === '' ? 0 : r.f.rmAvg * 20) + (r.f.escPct === '' ? 5 : r.f.escPct * 5);
    return { rows, cols: [F('pc', 'Project Code'), F('svc', 'Service'), F('pm', 'PM Name'), F('tc', 'Total Centers'), ...PRE.map((h, i) => I('a' + i, h + ' (3)', 'sel', yn)), I('tech', 'Tech Audit (out of 10)', 'num'), I('vcm', 'Vendor Coordination & Management %', 'num'),
      C('pre', 'Pre Exam (45)', r => n1(pre(r))), C('rmavg', 'RM Project Stats average', r => r.f.rmAvg, 1), C('escp', 'Client escalations closed %', r => r.f.escPct, 1), C('rmp', 'RM Performance (25)', r => n1(rmp(r))),
      ...POST.map((h, i) => I('b' + i, h + ' (5)', 'sel', yn)), C('post', 'Post Exam (30)', r => n1(post(r))), C('tot', 'Total (100)', r => n1(pre(r) + rmp(r) + post(r)))] };
  }
  return { rows: [], cols: [] };
}

/* ---- saved values: one table per sheet (sql_042), column list in pe_columns ----
   Typed values are written cell by cell (with the row's CRM values and calculations). The CRM and calculated values of every
   sheet are written again while an editor works (only rows that changed), so each table holds the sheet as seen on screen.
   Typed values are never written by that refresh, so two people auditing at once cannot overwrite each other. */
PE.cat = null; PE.last = {}; PE.meta = {}; PE.dirty = {}; PE.ach = {};
async function peCat() {
  if (PE.cat) return PE.cat;
  const { data, error } = await sb.from('pe_columns').select('tbl,sheet,service,k,col,label,kind,is_pct,typ').range(0, 4999);
  if (error) throw error; if (!(data || []).length) throw new Error('pe_columns is empty');
  const c = {}; data.forEach(r => { const x = ((c[r.sheet] = c[r.sheet] || {})[r.service] = c[r.sheet][r.service] || { tbl: r.tbl, kinds: {} }); ((x.kinds[r.kind] = x.kinds[r.kind] || {})[r.k] = r); });
  return (PE.cat = c);
}
const peTbl = sh => { const x = PE.cat && PE.cat[sh]; return x ? (Object.values(x)[0] || {}).tbl : ''; };
const peCv = (v, typ) => {
  if (v === '' || v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return [null];
  if (typ === 'numeric') { if (typeof v === 'number') return [Math.round(v * 10000) / 10000]; const t = String(v).trim(); return /^-?\d+(\.\d+)?%?$/.test(t) ? [parseFloat(t)] : [null, String(v)]; }
  if (typ === 'date') { const t = String(v).trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return [t]; const d = new Date(t); return isNaN(d) ? [null, t] : [d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')]; }
  if (typ === 'timestamp') { const t = String(v).trim(); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(t) ? [t.length === 16 ? t + ':00' : t] : [null, t]; }
  return [String(v)];
};
const peBack = (v, typ) => v === null || v === undefined ? undefined : typ === 'timestamp' ? String(v).replace(' ', 'T').slice(0, 16) : typ === 'date' ? String(v).slice(0, 10) : v;
/* the table row of a sheet row: CRM + calculated columns, and the typed ones when asked (inputs: true, or a list of keys) */
function peRowObj(sh, svc, def, r, inputs) {
  const K = ((PE.cat[sh] || {})[svc] || {}).kinds || {}, o = {}, ex = {};
  if (r.key === '_set') { Object.values(K.set || {}).forEach(e => { if (inputs === true || (inputs || []).includes(e.k)) { const [v, x] = peCv(peVal(sh, '_set', e.k), e.typ); o[e.col] = v; if (x !== undefined) ex[e.col] = x; } }); return { o, ex }; }
  def.cols.forEach(c => {
    if (c.t === 'fix' || c.t === 'calc') { const e = (K[c.t] || {})[c.k]; if (!e) return; let v = c.v(r); if (c.isPct && typeof v === 'number') v = v * 100; const [y] = peCv(v, e.typ); o[e.col] = y; return; }
    const e = (K.input || {})[c.k]; if (!e || !(inputs === true || (inputs || []).includes(c.k))) return; const [v, x] = peCv(peVal(sh, r.key, c.k), e.typ); o[e.col] = v; if (x !== undefined) ex[e.col] = x;
  });
  return { o, ex };
}
const peWho = () => String((document.getElementById('uname') || {}).textContent || '').trim();
async function peUp(tbl, rows) {
  for (let i = 0; i < rows.length; i += 400) { const { error } = await sb.from(tbl).upsert(rows.slice(i, i + 400), { onConflict: 'project_code,service,row_key' }); if (error) throw error; }
}
async function peLoad(pc, svc) {
  const k = pc + '|' + svc; if (PE.loaded[k] || PE.loading[k]) return; PE.loading[k] = true; PE.err = '';
  try {
    await peCat(); const out = {}, sheets = Object.keys(PE.cat); let any = 0;
    await Promise.all(sheets.map(async sh => {
      const E = (PE.cat[sh] || {})[svc]; if (!E) return; const tbl = E.tbl, L = (PE.last[k + '|' + tbl] = {}), M = (PE.meta[k + '|' + tbl] = { at: '', by: '' });
      const fc = [...Object.values(E.kinds.fix || {}), ...Object.values(E.kinds.calc || {})];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from(tbl).select('*').eq('project_code', pc).eq('service', svc).range(from, from + 999); if (error) throw error;
        (data || []).forEach(row => {
          any++; const d = {}, ex = row.extra || {};
          Object.values(row.row_key === '_set' ? (E.kinds.set || {}) : (E.kinds.input || {})).forEach(e => { const v = row[e.col] ?? ex[e.col]; const b = peBack(v, e.typ); if (b !== undefined && b !== '') d[e.k] = b; });
          (out[sh] = out[sh] || {})[row.row_key] = d;
          if (row.row_key !== '_set') L[row.row_key] = JSON.stringify(fc.map(e => row[e.col] ?? null));
          if ((row.snapshot_at || '') > M.at) { M.at = row.snapshot_at; M.by = row.snapshot_by_name || ''; }
        });
        if (!data || data.length < 1000) break;
      }
    }));
    await peAchLoad(pc, svc);
    PE.data[k] = out; PE.loaded[k] = true;
    if (!PE.ach[k].n && peCanEdit('ACH Audit')) await peAchRefresh(true);   // first copy of the ACH names, taken once
    if (!any && peCanEdit('ACH Audit')) await peMove(pc, svc);
  } catch (e) { PE.err = /pe_columns|pe_[a-z_]+|does not exist|schema cache|is empty/i.test(e.message || '') ? 'Run supabase/sql_042_pe_sheet_tables.sql first (' + (e.message || e) + ').' : (e.message || String(e)); PE.data[k] = PE.data[k] || {}; }
  finally { PE.loading[k] = false; if (S.view === 'pe') { render(); if (PE.loaded[k]) peSyncLater(400); } }
}
async function peAchLoad(pc, svc) {
  const A = (PE.ach[pc + '|' + svc] = { map: {}, at: '', by: '', n: 0 });
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('pe_ach').select('center_code,ach,refreshed_at,refreshed_by_name').eq('project_code', pc).eq('service', svc).range(from, from + 999);
    if (error) throw new Error(/pe_ach|does not exist|schema cache/i.test(error.message) ? 'Run supabase/sql_046_pe_ach.sql first (ACH Name & No).' : error.message);
    (data || []).forEach(r => { A.map[r.center_code] = r.ach || ''; A.n++; if ((r.refreshed_at || '') > A.at) { A.at = r.refreshed_at; A.by = r.refreshed_by_name || ''; } });
    if (!data || data.length < 1000) break;
  }
}
/* "Refresh ACH from CRM": copies the center list's ACH Name & No now. Where an ACH changed, the values typed in ACH Audit,
   RM & AM Audit and Project Stats (VM) move to the row of the new ACH (those rows are grouped by ACH). */
async function peAchRefresh(first) {
  const pc = PE.pc, svc = PE.svc, k = pc + '|' + svc, p = getP(pc); if (!p || !peCanEdit('ACH Audit')) return;
  const A = PE.ach[k] || { map: {} }, now = new Date().toISOString(), by = peWho();
  const L = peWith(svc, () => lst(p)), next = {}; L.forEach(c => next[c.code] = String(c.ch || '').trim());
  const moves = new Map(); if (!first) L.forEach(c => { const o = A.map[c.code]; if (o !== undefined && o !== next[c.code]) { const vc = c.vc || '', t = [c.state, c.city, vc].join('|'); moves.set(t + '|' + o, t + '|' + next[c.code]); } });
  if (!first && !moves.size && Object.keys(next).every(c => A.map[c] === next[c])) { toast('ACH names are already up to date.'); }
  PE.saving++; peStatus();
  try {
    const rows = Object.entries(next).map(([code, ach]) => ({ project_code: pc, service: svc, center_code: code, ach, refreshed_at: now, refreshed_by_name: by }));
    for (let i = 0; i < rows.length; i += 500) { const { error } = await sb.from('pe_ach').upsert(rows.slice(i, i + 500), { onConflict: 'project_code,service,center_code' }); if (error) throw error; }
    PE.ach[k] = { map: next, at: now, by, n: rows.length };
    let moved = 0;
    for (const sh of ['ACH Audit', 'RM & AM Audit', 'Project Stats (VM)']) {
      const D = peD(sh), tbl = peTbl(sh);
      for (const rk of Object.keys(D)) {
        const seg = rk.split('|'); if (seg.length < 4) continue; const tail = seg.slice(-4).join('|'), to = moves.get(tail); if (!to) continue;
        const nk = [...seg.slice(0, -4), to].join('|'); if (D[nk] && Object.keys(D[nk]).length) continue;   // the new row already has its own values
        D[nk] = D[rk]; delete D[rk]; moved++;
        const tk = k + '|' + sh + '|' + nk; PE.dirty[tk] = new Set(Object.keys(D[nk])); await peSave(pc, svc, sh, nk, tk);
        if (tbl) { await sb.from(tbl).delete().eq('project_code', pc).eq('service', svc).eq('row_key', rk); delete (PE.last[k + '|' + tbl] || {})[rk]; }
      }
    }
    if (!first) toast(`ACH Name & No refreshed from the CRM (${rows.length} centers${moved ? `, typed values of ${moved} rows moved to the new ACH` : ''}).`);
  } catch (e) { PE.err = 'ACH not refreshed: ' + (e.message || e); toast(PE.err, true); }
  PE.saving--; peStatus(); if (!first) { peDraw(); peSyncLater(500); }
}

/* first open after sql_042: values typed in the old single table (pe_data) move to the sheet tables, matched to the new row keys */
async function peMove(pc, svc) {
  const old = {}; let n = 0;
  for (let from = 0; ; from += 1000) { const { data, error } = await sb.from('pe_data').select('sheet,row_key,data').eq('project_code', pc).eq('service', svc).range(from, from + 999);
    if (error) return; (data || []).forEach(r => { (old[r.sheet] = old[r.sheet] || {})[r.row_key] = r.data || {}; n++; }); if (!data || data.length < 1000) break; }
  if (!n) return; const k = pc + '|' + svc, p = getP(pc); PE.data[k] = old;
  const nw = {}; Object.keys(PE.cat).forEach(sh => { const O = old[sh] || {}; if (!Object.keys(O).length) return; const D = (nw[sh] = {});
    if (O._set) D._set = O._set; if (sh === 'Escalations') { Object.assign(D, O); return; }
    peSheet(p, svc, sh).rows.forEach(r => { const v = O[r.lk || r.key] || O[r.key]; if (v) D[r.key] = v; }); });
  PE.data[k] = nw; const by = peWho(), now = new Date().toISOString();
  for (const sh of Object.keys(nw)) {
    const E = PE.cat[sh][svc]; if (!E) continue; const def = peSheet(p, svc, sh), rows = [...def.rows.filter(r => nw[sh][r.key]), ...(nw[sh]._set ? [{ key: '_set', f: {} }] : [])];
    const up = rows.map(r => { const { o, ex } = peRowObj(sh, svc, def, r, true); return { project_code: pc, service: svc, row_key: r.key, ...o, extra: ex, snapshot_at: now, snapshot_by_name: by, updated_by_name: by, updated_at: now }; });
    const a = up.filter(x => x.row_key !== '_set'), b = up.filter(x => x.row_key === '_set'); if (a.length) await peUp(E.tbl, a); if (b.length) await peUp(E.tbl, b);
  }
  toast('Process Excellence: values moved to the new sheet tables.');
}
/* refresh the CRM and calculated columns of the sheets this login may write (only rows that changed) */
async function peSync(force) {
  const pc = PE.pc, svc = PE.svc, k = pc + '|' + svc, p = getP(pc); if (!p || !PE.cat || !PE.loaded[k] || PE.syncing) return; PE.syncing = 1; PE.saving++; peStatus();
  const by = peWho(), now = new Date().toISOString(); let n = 0;
  try {
    for (const sh of Object.keys(PE.cat)) {
      if (!peCanEdit(sh)) continue; const E = PE.cat[sh][svc]; if (!E) continue; const L = (PE.last[k + '|' + E.tbl] = PE.last[k + '|' + E.tbl] || {});
      const def = peSheet(p, svc, sh), fc = [...Object.values(E.kinds.fix || {}), ...Object.values(E.kinds.calc || {})], up = [], keep = new Set();
      def.rows.forEach(r => { keep.add(r.key); const { o } = peRowObj(sh, svc, def, r, false), sig = JSON.stringify(fc.map(e => o[e.col] ?? null));
        if (force || L[r.key] !== sig) { up.push({ project_code: pc, service: svc, row_key: r.key, ...o, snapshot_at: now, snapshot_by_name: by }); L[r.key] = sig; } });
      if (up.length) { await peUp(E.tbl, up); n += up.length; PE.meta[k + '|' + E.tbl] = { at: now, by }; }
      /* rows no longer in the CRM (center removed, RM changed) and with nothing typed are removed from the table */
      const gone = Object.keys(L).filter(rk => !keep.has(rk) && rk !== '_set' && sh !== 'Escalations' && !Object.keys(peD(sh)[rk] || {}).length);
      for (let i = 0; i < gone.length; i += 200) { const { error } = await sb.from(E.tbl).delete().eq('project_code', pc).eq('service', svc).in('row_key', gone.slice(i, i + 200)); if (!error) gone.slice(i, i + 200).forEach(rk => delete L[rk]); }
    }
    PE.err = '';
  } catch (e) { PE.err = 'Not saved to the tables: ' + (e.message || e); toast(PE.err, true); }
  finally { PE.syncing = 0; PE.saving--; peStatus(); }
  return n;
}
function peSyncLater(ms) { clearTimeout(PE.syncT); PE.syncT = setTimeout(() => peSync(), ms || 5000); }
async function peSyncNow() { const n = await peSync(true); if (!PE.err) toast('Saved ' + (n || 0) + ' rows to the sheet tables.'); peDraw(); peStatus(); }
function peSet(sheet, rk, k, val) {
  if (!peCanEdit(sheet)) return toast('Your login cannot change this sheet.', true);
  const key = peKey(), D = (PE.data[key] = PE.data[key] || {}), R = ((D[sheet] = D[sheet] || {})[rk] = D[sheet][rk] || {});
  if (val === '' || val === null) delete R[k]; else R[k] = val;
  const tk = key + '|' + sheet + '|' + rk; (PE.dirty[tk] = PE.dirty[tk] || new Set()).add(k); clearTimeout(PE.timers[tk]);
  PE.timers[tk] = setTimeout(() => peSave(PE.pc, PE.svc, sheet, rk, tk), 500);
  peDraw();
}
const peSetEl = el => peSet(PE.sheet, el.dataset.rk, el.dataset.k, el.value);
/* a typed value: written with its row (CRM + calculated columns); the history trigger logs the change */
async function peSave(pc, svc, sheet, rk, tk) {
  const ks = [...(PE.dirty[tk] || [])]; delete PE.dirty[tk]; if (!ks.length) return;
  PE.saving++; peStatus();
  try {
    const p = getP(pc), E = PE.cat[sheet][svc], def = peSheet(p, svc, sheet), r = rk === '_set' ? { key: '_set', f: {} } : def.rows.find(x => x.key === rk) || { key: rk, f: {} };
    const { o, ex } = peRowObj(sheet, svc, def, r, ks), by = peWho(), now = new Date().toISOString(), row = { project_code: pc, service: svc, row_key: rk, ...o, updated_by_name: by, updated_at: now };
    const exCols = Object.values(rk === '_set' ? E.kinds.set || {} : E.kinds.input || {}).map(e => e.col);
    if (exCols.length) { const all = {}; Object.values(rk === '_set' ? E.kinds.set || {} : E.kinds.input || {}).forEach(e => { const [, x] = peCv(peVal(sheet, rk, e.k), e.typ); if (x !== undefined) all[e.col] = x; }); row.extra = all; }
    await peUp(E.tbl, [row]); peSyncLater();
  } catch (e) { PE.err = 'Not saved: ' + (e.message || e); toast(PE.err, true); }
  PE.saving--; peStatus();
}
function peStatus() {
  const e = document.getElementById('pe_st'); if (!e) return; const m = PE.meta[peKey() + '|' + peTbl(PE.sheet)] || {};
  e.textContent = PE.saving ? 'Saving...' : PE.err ? '' : 'All changes saved' + (m.at ? ' · sheet table updated ' + new Date(m.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) + (m.by ? ' by ' + m.by : '') : '');
}
function peAddRow() { const k = 'e' + Date.now(); peSet('Escalations', k, 'date', new Date().toISOString().slice(0, 10)); PE.page = 0; }
function peDelRow(k) {
  if (!confirm('Delete this escalation?')) return; const D = peD('Escalations'); delete D[k];
  sb.from(peTbl('Escalations')).delete().match({ project_code: PE.pc, service: PE.svc, row_key: k }).then(({ error }) => { if (error) toast('Not deleted: ' + error.message, true); else delete (PE.last[peKey() + '|' + peTbl('Escalations')] || {})[k]; });
  peDraw();
}
/* edit history: right-click a cell (or "History" of a setting) */
async function peHist(rk, label) {
  openModal('History - ' + (label || 'whole row'), '<p class="muted">Loading...</p>');
  const { data, error } = await sb.rpc('pe_cell_history', { p_table: peTbl(PE.sheet), p_project: PE.pc, p_service: PE.svc, p_row_key: rk, p_label: label || null });
  if (error) { $('#mb').innerHTML = `<p>${esc(/pe_cell_history|does not exist/i.test(error.message) ? 'Run supabase/sql_042_pe_sheet_tables.sql to switch history on.' : error.message)}</p>`; return; }
  $('#mb').innerHTML = `<p class="muted">${esc(PE_SVC[PE.svc] + ' · ' + (PE.sheet === 'Selfie Audit' ? PE_SELFIE_NAME[PE.svc] || PE.sheet : PE.sheet) + ' · ' + rk.split('|').join(' / '))}</p>` + ((data || []).length ? `<div class="tw" style="max-height:380px"><table><thead><tr><th>When</th><th>Who</th>${label ? '' : '<th>Column</th>'}<th>From</th><th>To</th></tr></thead><tbody>${
    data.map(x => `<tr><td>${esc(new Date(x.at).toLocaleString('en-IN'))}</td><td>${esc(x.actor_name || x.actor_email || 'system')}</td>${label ? '' : `<td>${esc(x.field || '')}</td>`}<td>${esc(x.old_value ?? '')}</td><td>${esc(x.new_value ?? (x.action === 'deleted' ? '(row deleted)' : ''))}</td></tr>`).join('')}</tbody></table></div>` : '<p>No changes recorded yet.</p>');
}
document.addEventListener('contextmenu', e => {
  const td = e.target.closest && e.target.closest('#pe_tbl td[data-label]'); if (!td) return; const tr = td.closest('tr[data-rk]'); if (!tr) return;
  e.preventDefault(); const old = $('#ctxm'); if (old) old.remove();
  const typed = td.dataset.t === 'in', m = document.createElement('div'); m.id = 'ctxm'; m.className = 'card';
  m.style.cssText = `position:fixed;z-index:999;left:${e.clientX}px;top:${e.clientY}px;padding:4px;min-width:220px;box-shadow:0 6px 20px rgba(0,0,0,.18)`;
  m.innerHTML = `<button class="btn ghost sm" style="display:block;width:100%;text-align:left">${typed ? 'History of "' + esc(td.dataset.label) + '"' : esc(td.dataset.label) + ': ' + (td.dataset.t === 'calc' ? 'calculated' : 'from the CRM') + ', no typed history'}</button><button class="btn ghost sm" style="display:block;width:100%;text-align:left">History of this row</button>`;
  const [a, b] = m.querySelectorAll('button'); a.onclick = () => { m.remove(); if (typed) peHist(tr.dataset.rk, td.dataset.label); }; b.onclick = () => { m.remove(); peHist(tr.dataset.rk, null); };
  document.body.appendChild(m);
});

/* ---- screen ---- */
function peRowsFor(def) {
  let rows = def.rows; const me = peMe();
  if (ROLE === 'RM' && !(typeof isInternal === 'function' && isInternal())) rows = rows.filter(r => !r.f.rm || String(r.f.rm).toLowerCase().split(', ').includes(me) || (PE.sheet === 'Escalations'));
  if (ROLE === 'AM' && !(typeof isInternal === 'function' && isInternal())) rows = rows.filter(r => r.f.am ? String(r.f.am).toLowerCase() === me : false);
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
  const set = (def.settings || []).map(([k, l]) => `<label style="display:inline-flex;gap:6px;align-items:center;margin-right:12px">${esc(l)} ${ed ? `<input value="${esc(peVal(PE.sheet, '_set', k) || '')}" style="width:90px" data-rk="_set" data-k="${k}" onchange="peSetEl(this)">` : `<b>${esc(peVal(PE.sheet, '_set', k) || '-')}</b>`} <a href="#" onclick="peHist('_set','${esc(l)}');return false" style="font-size:12px">History</a></label>`).join('');
  const body = rows.slice(PE.page * per, PE.page * per + per).map(r => `<tr data-rk="${esc(r.key)}">${def.cols.map(c => `<td data-label="${esc(c.h)}" data-t="${c.t === 'fix' || c.t === 'calc' ? c.t : 'in'}">${(c.t === 'fix' || c.t === 'calc' || !ed) ? esc(String(peCell(def, r, c))) : peInput(r, c)}</td>`).join('')}${def.addable && ed ? `<td><button class="btn ghost sm" data-rk="${esc(r.key)}" onclick="peDelRow(this.dataset.rk)">Delete</button></td>` : ''}</tr>`).join('');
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
      <div class="seg" style="margin-top:10px;flex-wrap:wrap">${PE_SHEETS.map(s => `<button class="${s === PE.sheet ? 'on' : ''}" onclick="pePick('sheet','${s}')">${s === 'Selfie Audit' ? (PE_SELFIE_NAME[PE.svc] || s) : s}</button>`).join('')}</div></div>`;
  if (!p) return head + '<div class="empty">No project with services yet.</div>';
  if (typeof SBX !== 'undefined' && SBX.projReady && !SBX.projReady(PE.pc)) { SBX.loadProject(PE.pc).then(() => { if (S.view === 'pe') render(); }); return head + '<div class="empty">Loading the project...</div>'; }
  const k = peKey(); if (!PE.loaded[k]) { peLoad(PE.pc, PE.svc); if (!PE.err) return head + '<div class="empty">Loading the audit data...</div>'; }
  setTimeout(() => { peDraw(); peStatus(); }, 0);
  const def = PE.sheet === 'Escalations' && peCanEdit('Escalations');
  return head + `${PE.err ? `<div class="card" style="color:var(--err)">${esc(PE.err)}</div>` : ''}
    <div class="row" style="gap:8px;align-items:center;margin:10px 0"><b>${esc(PE.sheet === 'Selfie Audit' ? (PE_SELFIE_NAME[PE.svc] || PE.sheet) : PE.sheet)} - ${PE_SVC[PE.svc]}</b>
      <input placeholder="Search" value="${esc(PE.q)}" oninput="PE.q=this.value;PE.page=0;peDraw()" style="width:220px">
      ${def ? '<button class="btn or sm" onclick="peAddRow()">+ Escalation</button>' : ''}<button class="btn ghost sm" onclick="peExcel()">Download Excel</button>${peCanEdit('ACH Audit') ? '<button class="btn ghost sm" onclick="peAchRefresh()" title="Copy ACH Name & No from the center list now (the tab does not follow it by itself)">Refresh ACH from CRM</button>' : ''}${(() => { const A = PE.ach[peKey()]; return A && A.at ? `<span class="muted" style="font-size:12px">ACH as of ${esc(new Date(A.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}${A.by ? ' by ' + esc(A.by) : ''}</span>` : ''; })()}${peCanEdit(PE.sheet) ? '<button class="btn ghost sm" onclick="peSyncNow()" title="Write this project\'s sheets to their database tables now">Save to tables</button>' : ''}<span class="muted" style="font-size:12px">Right-click a cell for its edit history</span>
      ${peCanEdit(PE.sheet) ? '' : '<span class="muted" style="font-size:12.5px">View only</span>'}</div><div id="pe_tbl"></div>`;
}
