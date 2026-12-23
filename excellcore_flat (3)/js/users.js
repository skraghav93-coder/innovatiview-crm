/* [30] FOR USERS - My day, alerts, saved views, field view on phones, login history, help on each sheet */

/* ===== [30.1] My day: the next exam dates of the user's projects and what is still open ===== */
function myDayRows() {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), till = new Date(Date.now() + 5.5 * 3600e3 + 2 * 864e5).toISOString().slice(0, 10);
  const out = [], S0 = S.svc;
  try {
    db.projects.filter(p => ['Active', 'Upcoming'].includes(p.status)).forEach(p => {
      const ds = projDates(p).map((d, i) => [d, i]).filter(([d]) => d >= today && d <= till); if (!ds.length) return;
      (p.services || []).forEach(sv => {
        S.svc = sv; const L = lst(p); if (!L.length) return;
        const st = (db.opc || {})[p.code + '|' + sv + '|Operator Calling'] || {}, mk = (db.opc || {})[p.code + '|' + sv + '|Mock Calling'] || {};
        ds.forEach(([d, i]) => { const a = { p, sv, d, i, centers: 0, need: 0, named: 0, going: 0, denied: 0, open: [], mockNot: 0 };
          L.forEach(c => { const x = calcCenter(p, c), m = (x.days[i] || { m: 0 }).m; if (!m) return; a.centers++; a.need += m; let miss = 0;
            for (let n = 1; n <= m; n++) { const r = st[c.code + '|' + i + '|' + n] || {}; if (r.name) a.named++; const bs = bcsOf(r); if (bs === 'Going') a.going++; else miss++; if (bs === 'Denied to work') a.denied++; }
            if ((mk[c.code] || {}).ma !== 'Yes' && sv !== 'CSO') a.mockNot++;
            if (miss) a.open.push([c.code, c.name || '', miss]); });
          if (a.centers) out.push(a); });
      });
    });
  } finally { S.svc = S0; }
  return out.sort((x, y) => x.d.localeCompare(y.d));
}
function vMyDay() {
  const R = myDayRows(), pend = SBX.projPending ? SBX.projPending() : 0, al = (ALERTS || []);
  const card = a => { const pc = n => a.need ? Math.round(n * 100 / a.need) : 0;
    return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(dayLbl(a.p, a.i))} · ${esc(projTitle(a.p))} · ${esc(a.sv)}</h3>
      <button class="btn ghost sm" onclick="S.pid='${esc(a.p.code)}';S.svc='${esc(a.sv)}';S.otab='Operator Calling';go('ops')">Open Operator Calling</button></div>
      <div class="rcards">${[['Centers', a.centers], ['Operators needed', a.need], ['With name', a.named + ' (' + pc(a.named) + '%)'], ['Confirmed Going', a.going + ' (' + pc(a.going) + '%)'], ['Denied to work', a.denied], ['Mock not done (centers)', a.mockNot]].map(([l, v]) => `<div class="rc"><span>${l}</span><b>${v}</b></div>`).join('')}</div>
      ${a.open.length ? `<details><summary>${a.open.length} center(s) with operators not confirmed</summary><div class="tw" style="max-height:260px"><table><thead><tr><th>Center</th><th>Name</th><th>Not confirmed</th></tr></thead><tbody>${a.open.slice(0, 200).map(o => `<tr><td>${esc(o[0])}</td><td>${esc(o[1])}</td><td>${o[2]}</td></tr>`).join('')}</tbody></table></div></details>` : '<p class="muted">Every operator is confirmed.</p>'}</div>`; };
  return `<h2>My day</h2><p class="lead">Exams today and in the next two days in your projects and centers, and what is still open.</p>
    ${pend ? `<p class="muted">Still loading ${pend} project(s); numbers update when they are in.</p>` : ''}
    ${al.length ? `<div class="card" style="border-left:4px solid var(--err)"><b>${al.length} alert(s)</b> <button class="btn ghost sm" onclick="alertsOpen()">See them</button></div>` : ''}
    ${R.map(card).join('') || '<div class="card"><div class="empty">No exams in the next two days.</div></div>'}`;
}

/* ===== [30.2] Alerts: the bell in the top bar (from the database: operators not confirmed, centers without vendor, next 3 days) ===== */
let ALERTS = [];
async function alertsLoad() {
  try { const { data, error } = await sb.rpc('my_alerts', { p_days: 3 }); if (error) return; ALERTS = Array.isArray(data) ? data : []; } catch (e) { return; }
  let b = $('#bell'); if (!b) { b = document.createElement('button'); b.id = 'bell'; b.className = 'btn ghost sm'; b.onclick = alertsOpen; b.title = 'Alerts for the next 3 days'; const st = $('#syncst'); if (st) st.after(b); }
  b.innerHTML = '🔔' + (ALERTS.length ? ` <b style="color:var(--err)">${ALERTS.length}</b>` : '');
  if (S.view === 'myday') render();
}
setInterval(() => { if (ROLE) alertsLoad(); }, 10 * 60 * 1000);
function alertsOpen() {
  const L = ALERTS; openModal('Alerts - next 3 days (' + L.length + ')', L.length ? `<div class="tw" style="max-height:380px"><table><thead><tr><th>Exam date</th><th>Project</th><th>Center</th><th>What</th></tr></thead><tbody>${
    L.map(a => `<tr><td>${esc(a.exam_date || '')}</td><td>${esc(a.project_code)}</td><td>${esc(a.center_code || '')}</td><td>${esc(a.kind)}: ${esc(a.detail)}</td></tr>`).join('')}</tbody></table></div><p class="muted">A daily e-mail with the same list can be switched on (README, "alerts").</p>` : '<p>Nothing open for the next 3 days.</p>');
}

/* ===== [30.3] Saved views: a sheet with its project, service, filters and hidden columns, one click away ===== */
let VIEWS = [];
async function prefsLoad() { try { const { data } = await sb.from('user_prefs').select('key,value').eq('key', 'views'); VIEWS = ((data || [])[0] || {}).value || []; if (!Array.isArray(VIEWS)) VIEWS = []; } catch (e) { VIEWS = []; } }
async function prefsSave() { const { error } = await sb.from('user_prefs').upsert({ user_id: window.ME_ID, key: 'views', value: VIEWS, updated_at: new Date().toISOString() }, { onConflict: 'user_id,key' }); if (error) toast('View not saved: ' + error.message, true); }
function viewsCtl() {
  return `<select onchange="viewPick(this.value);this.value=''" title="Saved views"><option value="">Saved views${VIEWS.length ? ' (' + VIEWS.length + ')' : ''}</option>${VIEWS.map((v, i) => `<option value="${i}">${esc(v.name)}</option>`).join('')}<option value="+">+ Save this view...</option>${VIEWS.length ? '<option value="-">Delete a view...</option>' : ''}</select>`;
}
function viewPick(v) {
  if (v === '+') { const name = prompt('Name for this view (for example "UP centers - Day 1 - pending calls")'); if (!name) return;
    const sheet = S.view === 'ops' ? S.otab : S.gs;
    VIEWS = VIEWS.filter(x => x.name !== name).concat([{ name, view: S.view, otab: S.otab, gs: S.gs, svc: S.svc, pid: S.pid, GF: { ...GF }, GG: { ...(typeof GG !== 'undefined' ? GG : {}) }, sheet, hid: (cvLoad()[sheet] || []).slice() }]);
    prefsSave(); toast('View saved.'); render(); return; }
  if (v === '-') { const name = prompt('Name of the view to delete:\n' + VIEWS.map(x => x.name).join('\n')); if (!name) return; VIEWS = VIEWS.filter(x => x.name !== name); prefsSave(); render(); return; }
  const x = VIEWS[+v]; if (!x) return;
  if (x.otab) S.otab = x.otab; if (x.svc) S.svc = x.svc; if (x.pid && getP(x.pid)) S.pid = x.pid;
  go(x.view, x.pid); GF = { ...(x.GF || {}) }; if (typeof GG !== 'undefined') GG = { ...(x.GG || {}) };
  if (x.sheet && x.hid) { cvLoad()[x.sheet] = x.hid.slice(); try { localStorage.setItem(CV_STORE(), JSON.stringify(CVH)); } catch (e) {} }
  render();
}

/* ===== [30.4] Field view: on a phone, Operator Calling shows each operator as a short card with the columns needed in the field ===== */
const FIELD_COLS = ['OP #', 'Center Code', 'Center Name', 'Biometric Designation', 'Biometric Operator Name', 'Biometric Operator Number', 'Biometric Calling Status', 'Reaching Time on Exam', 'Mode of Transport', 'SeqrView Status', 'Remarks'];
let FIELD = null;   // null = automatic (on for small screens)
const fieldOn = () => S.view === 'ops' && S.otab === 'Operator Calling' && (FIELD === null ? window.innerWidth <= 640 : FIELD);
function fieldCss() {
  let st = $('#fieldcss'); if (!st) { st = document.createElement('style'); st.id = 'fieldcss'; document.head.appendChild(st); }
  st.textContent = fieldOn() ? `#view.fieldv #opB td:not(${FIELD_COLS.map(c => `[data-label="${c}"]`).join(',')}){display:none}
    #view.fieldv #opB tr{display:block;margin:0 0 12px;border:1px solid var(--line);border-radius:10px;background:var(--card)}
    #view.fieldv #opB td{display:flex;gap:8px;align-items:center;border:0;padding:6px 10px}
    #view.fieldv #opB td::before{content:attr(data-label);min-width:120px;color:var(--muted);font-size:12px;position:static;width:auto}
    #view.fieldv #opB .callbtn{font-size:18px;padding:8px 14px}
    #view.fieldv #opB input,#view.fieldv #opB select{font-size:16px;min-height:40px}
    #view.fieldv table thead{display:none}` : '';
  $('#view').classList.toggle('fieldv', fieldOn());
}
const fieldCtl = () => S.otab === 'Operator Calling' ? `<button class="btn ghost" onclick="FIELD=!fieldOn();render()">${fieldOn() ? 'All columns' : 'Field view'}</button>` : '';
window.addEventListener('resize', () => { if (FIELD === null && S.view === 'ops') fieldCss(); });

/* ===== [30.5] Login history (Super Admin): who signed in, when, from what device; sign a person out everywhere ===== */
let LG = null;
async function lgLoad() { const { data, error } = await sb.from('login_events').select('*').order('at', { ascending: false }).limit(1000); LG = error ? { error: error.message } : { rows: data || [] }; render(); }
function deviceName() { const u = navigator.userAgent; const b = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  const o = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : ''; return b + (o ? ' on ' + o : ''); }
function vLogins() {
  if (!LG) { LG = { loading: true }; setTimeout(lgLoad, 0); }
  const R = (LG.rows || []).filter(r => pqHit([r.email, r.name, r.role, r.device, r.ip, empIdOf(r.email)]));
  const last = new Map(); (LG.rows || []).forEach(r => { if (!last.has(r.email)) last.set(r.email, r); });
  return `<h2>Login history</h2><p class="lead">Every sign-in for the last 180 days. "Sign out everywhere" ends all of a person's sessions (for example when they leave).</p>
   <div class="card">${LG.error ? `<p>${esc(LG.error)}</p><p class="muted">Run supabase/sql_021-028_speed_calling.sql (part 021).</p>` : ''}
   <div class="row"><button class="btn ghost" onclick="lgLoad()">Refresh</button><button class="btn ghost" onclick="lgOut()">Sign a person out everywhere...</button></div>${pqBox('Search by email, name, role or device', R.length, (LG.rows || []).length)}
   <div class="tw"><table><thead><tr><th>When</th><th>Emp ID</th><th>Email</th><th>Name</th><th>Role</th><th>Device</th><th>IP</th></tr></thead><tbody>${R.slice(0, 500).map(r => `<tr><td>${esc(new Date(r.at).toLocaleString('en-IN'))}</td><td>${esc(empIdOf(r.email))}</td><td>${esc(r.email || '')}</td><td>${esc(r.name || '')}</td><td>${esc(r.role || '')}</td><td>${esc(r.device || '')}</td><td>${esc(r.ip || '')}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">${LG.loading ? 'Loading...' : 'No sign-ins.'}</td></tr>`}</tbody></table></div></div>`;
}
async function lgOut() {
  const email = prompt('Email of the person to sign out on every device:'); if (!email) return;
  if (!confirm('Sign ' + email + ' out everywhere now? They can sign in again unless their login is also switched off.')) return;
  const { error } = await sb.rpc('force_signout', { p_email: email.trim() }); toast(error ? error.message : email + ' is signed out everywhere.', !!error);
}

/* ===== [30.6] Help on each sheet: what every column is, who can change it, what it accepts ===== */
function sheetHelp() {
  const p = getP(S.pid); if (!p) return;
  const ops = S.view === 'ops', sheet = ops ? S.otab : S.gs, cols = ops ? opCols(p, cmapOf(p)) : (GRPC && GRPC.cols) || [], adm = (typeof ADMIN_BULK !== 'undefined' && ADMIN_BULK[sheet]) || [];
  const kind = k => !k[1] ? 'Filled by the app' : k[1][0] === '$' ? 'Worked out by the app' : k[1][0] === '@' ? 'Typed (center level, shared by its rows)' : 'Typed';
  const who = k => { if (!k[1] || k[1][0] === '$') return '-'; if (adm.includes(k[1])) return 'Super Admin, Admin (bulk data)'; if (k[1] === '@csup') return 'No one here (Bio / Frisking center list upload: Super Admin, Admin)';
    if (k[1] === '@$rm' || k[1] === '@$am') return 'Super Admin, Admin, Project Manager, RM';
    return ops ? 'Super Admin, Admin, Project Manager, RM, AM' + (isSpecial() ? ' (you: if given this column)' : '') : (k[3] && k[3].who) || 'by role (see the column)'; };
  const accepts = k => Array.isArray(k[2]) ? 'One of: ' + k[2].join(' / ') : (typeof PHK !== 'undefined' && PHK.includes(k[1])) ? '10 digit mobile (starts with 6-9)' : (typeof TIMEK !== 'undefined' && TIMEK.includes(k[1])) ? 'A time, e.g. 08:30 or 8:30 AM' : ((k[3] || {}).t === 'date' ? 'A date' : (k[3] || {}).t === 'pin' ? '6 digit PIN' : '');
  openModal('Help - ' + sheet, `<p class="lead">Right-click a cell for its history or the row's files. ⬆ Bulk upload takes the template with the rows of the current filter. Empty cells in an upload change nothing.</p>
   <div class="tw" style="max-height:420px"><table><thead><tr><th>Column</th><th>How it is filled</th><th>Who can change it</th><th>Accepts</th></tr></thead><tbody>${
   cols.map(k => `<tr><td>${esc(k[0])}</td><td>${kind(k)}</td><td>${esc(who(k))}</td><td>${esc(accepts(k))}</td></tr>`).join('')}</tbody></table></div>`, '', true);
}
const helpBtn = () => '<button class="btn ghost" title="What each column is and who can change it" onclick="sheetHelp()">?</button>';
