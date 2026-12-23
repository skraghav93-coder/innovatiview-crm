/* [36] ACCESS & ATTENDANCE (15 Dec 2026; sql_047, server function password-logins)
   =====================================================================
   - Password login: shown on the sign-in page only when Super Admin / Admin switched it on. User name = email;
     passwords are made by Admin here (Access & attendance) and given once in an Excel export. Same role and rights as Google.
   - View access: everyone with an @innovatiview ID sees every project and sheet (database rule); cells outside the person's own
     centers / projects are read-only on screen (opMine).
   - Office only: non-Innovatiview logins work only from the office internet address(es), when switched on (database rule).
   - Auto sign-out after N minutes without mouse / keyboard / touch (default 10, no warning; any open tab counts).
   - Activity: each minute with activity is sent to the database with the project open (log_activity); Attendance page.
   Only the person's own center / project can be changed: */
/* Emp ID of an email (People DB, then the person's profile) */
const empIdOf = em => { const e = String(em || '').trim().toLowerCase(); if (!e) return ''; const x = (db.employees || []).find(y => String(y.email || '').trim().toLowerCase() === e); return x ? String(x.id || '') : ''; };
const isInternal = () => /@innovatiview\.(in|com)$/i.test(String(window.ME_EMAIL || '')) && !(typeof isSpecial === 'function' && isSpecial());
function pmOf(p) { if (!p || !MY_ID) return false; return (p.pm || []).map(String).includes(MY_ID) || Object.values(p.pmBy || {}).some(a => (a || []).map(String).includes(MY_ID)); }
function opMine(p, code, svc) {
  if (!isScoped()) return true; if (!p) return false;
  if (ROLE === 'Project Manager') return pmOf(p);
  if (code === undefined) return true;
  const a = (asgMap(p, svc) || {})[code] || {};
  return !!MY_ID && (String(a.rm || '') === MY_ID || String(a.am || '') === MY_ID);
}

/* ---- sign-in page: password form when switched on, and why someone was signed out ---- */
async function loginOpts() {
  try { const { data } = await sb.rpc('login_options'); const box = document.getElementById('pwbox'); if (box) box.hidden = !(data && data.password_login); } catch (e) { }
}
async function pwSignIn(ev) {
  ev.preventDefault();
  const e = $('#pw_e').value.trim().toLowerCase(), pw = $('#pw_p').value, b = $('#pw_go'); if (!e || !pw) return;
  b.disabled = true; b.textContent = 'Signing in...';
  const { data, error } = await sb.auth.signInWithPassword({ email: e, password: pw });
  b.disabled = false; b.textContent = 'Sign in';
  if (error) return toast(/invalid|credentials/i.test(error.message) ? 'Email or password is not right.' : error.message, true);
  $('#pw_p').value = ''; if (data && data.session) await startSession(data.session);
}
/* after sign-in: refused by the gate (password switched off, or outside the office network) */
async function gateCheck(session) {
  try {
    const { data, error } = await sb.rpc('ec_gate_ok'); if (error || data !== false) return true;
    const pw = /"method":"password"/.test(atob(String(session.access_token || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    db = SBX.empty(); await sb.auth.signOut(); showLogin();
    toast(pw ? 'Password login is switched off. Sign in with Google.' : 'This login works only inside the office network. Innovatiview accounts can sign in from anywhere.', true);
    return false;
  } catch (e) { return true; }
}

/* ---- auto sign-out and activity ---- */
const ACT = { last: Date.now(), idle: 10, t: null, sent: 0, on: false };
const actTouch = () => { const n = Date.now(); if (n - ACT.last > 2000) { ACT.last = n; try { localStorage.setItem('ec_act', String(n)); } catch (e) { } } };
['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll', 'input'].forEach(ev => document.addEventListener(ev, actTouch, { passive: true, capture: true }));
const actLast = () => { let x = ACT.last; try { x = Math.max(x, +localStorage.getItem('ec_act') || 0); } catch (e) { } return x; };
let PS = null;   // portal_settings
async function psLoad() { try { const { data } = await sb.from('portal_settings').select('*').eq('id', 1).maybeSingle(); if (data) { const had = JSON.stringify((PS || {}).hidden_cols || {}); PS = data; ACT.idle = Math.max(1, +data.idle_minutes || 10); if (JSON.stringify(data.hidden_cols || {}) !== had && S.view !== 'pick') render(); } } catch (e) { } return PS; }
function actStart() {
  if (ACT.on) return; ACT.on = true; ACT.last = Date.now(); try { localStorage.setItem('ec_act', String(ACT.last)); } catch (e) { }
  psLoad(); ACT.t = setInterval(actTick, 15000);
}
function actStop() { ACT.on = false; clearInterval(ACT.t); ACT.t = null; }
function actTick() {
  if (!ACT.on || $('#app').style.display === 'none') return;
  const now = Date.now();
  if (now - actLast() > ACT.idle * 60000) { actStop(); logout(); return; }   // signed out quietly (no message on the sign-in page)
  /* one call a minute from the tab that had activity in the last minute (the database counts a minute once) */
  if (now - ACT.last < 60000 && now - ACT.sent >= 55000 && document.visibilityState === 'visible') { ACT.sent = now; sb.rpc('log_activity', { p_project: S.pid || '' }).then(() => { }, () => { }); }
}
/* hook into the shell: start after entering, show the password form with the sign-in page */
/* ---- pick the exam first (after every sign-in); own projects first everywhere ---- */
window.MY_PROJ = null;   // PM / RM / AM: codes of projects they are or were allocated to (ec_my_projects)
async function myProjLoad() {
  if (!['Project Manager', 'RM', 'AM'].includes(ROLE)) { window.MY_PROJ = null; return; }
  try { const { data, error } = await sb.rpc('ec_my_projects'); if (!error && Array.isArray(data)) window.MY_PROJ = new Set(data.map(x => typeof x === 'string' ? x : Object.values(x || {})[0])); } catch (e) { }
}
/* <option>s for a project dropdown: "My projects" first, then "Other projects" (Admin: one list) */
function projOpts(sel, list, label) {
  const L = list || db.projects, o = p => `<option value="${esc(p.code)}" ${p.code === sel ? 'selected' : ''}>${esc(label ? label(p) : (p.exam || p.name))}</option>`;
  const M = window.MY_PROJ; if (!M) return L.map(o).join('');
  const mine = L.filter(p => M.has(p.code)), rest = L.filter(p => !M.has(p.code));
  return `<optgroup label="My projects">${mine.map(o).join('') || '<option disabled>None allocated</option>'}</optgroup>${rest.length ? `<optgroup label="Other projects (view)">${rest.map(o).join('')}</optgroup>` : ''}`;
}
const PICK = { q: '', next: '', on: false };
function pickStart() {
  PICK.on = true; PICK.next = S.view && S.view !== 'pick' ? S.view : ''; PICK.q = '';
  document.body.classList.add('picking'); S.view = 'pick'; myProjLoad().then(() => { if (S.view === 'pick') render(); }); render();
}
function pickDone(code) {
  S.pid = code || null; PICK.on = false; document.body.classList.remove('picking');
  try { if (code) localStorage.setItem('ec_last_pid', code); } catch (e) { }
  /* [38] land on the exam's working sheet (Operator Calling of its first service), not the project screen */
  const vs = (ROLE_DEFS[ROLE] || {}).views || [], p = code && getP(code);
  if (p && vs.includes('ops')) { const sv = (p.services || []).find(x => ['Biometric', 'Frisking', 'CSO'].includes(x)); if (sv) S.svc = sv; S.otab = 'Operator Calling'; return go('ops'); }
  go(vs.find(v => !['dashboard', 'projects', 'project'].includes(v)) || vs[0] || 'dashboard');
}
function vPick() {
  const M = window.MY_PROJ, q = PICK.q.trim().toLowerCase(), hit = p => !q || [p.code, p.name, p.exam, p.client].some(v => String(v || '').toLowerCase().includes(q));
  let last = ''; try { last = localStorage.getItem('ec_last_pid') || ''; } catch (e) { }
  const live = p => !['Archived', 'Completed', 'Closed'].includes(p.status);
  const all = db.projects.filter(hit).sort((a, b) => (live(b) - live(a)) || String(a.exam || a.name).localeCompare(String(b.exam || b.name)));
  const mine = M ? all.filter(p => M.has(p.code)) : all, rest = M ? all.filter(p => !M.has(p.code)) : [];
  const card = p => `<button type="button" class="pkc${p.code === last ? ' last' : ''}" onclick="pickDone('${esc(p.code)}')"><b>${esc(p.exam || p.name)}</b><span>${esc(p.code)}</span><small>${esc([p.client, p.status].filter(Boolean).join(' · '))}${p.code === last ? ' · last used' : ''}</small></button>`;
  return `<div class="pick"><h2>Select exam</h2><p class="lead">Choose the exam you are working on. The menu opens after you choose; you can switch any time from the exam box at the top.</p>
    <input class="pkq" placeholder="Search exam, project code or client" value="${esc(PICK.q)}" oninput="PICK.q=this.value;clearTimeout(PICK.t);PICK.t=setTimeout(()=>{render();const i=document.querySelector('.pkq');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}},200)" aria-label="Search exam">
    ${M ? '<h3>My exams</h3>' : ''}<div class="pkg">${mine.map(card).join('') || '<p class="muted">No exam allocated to you yet.</p>'}</div>
    ${rest.length ? `<details class="pkmore"><summary>Other exams (${rest.length}) - view only</summary><div class="pkg">${rest.map(card).join('')}</div></details>` : ''}
    ${canAccessAdmin() ? '<p><button class="btn ghost sm" onclick="pickDone(null)">Continue without choosing (Admin pages)</button></p>' : ''}</div>`;
}

(() => {
  const _enter = enter; enter = function (...a) { const r = _enter.apply(this, a); actStart(); myProjLoad().then(() => { if (typeof render === 'function' && S.view !== 'pick') render(); }); pickStart(); return r; };
  const _show = showLogin; showLogin = function (...a) { actStop(); const r = _show.apply(this, a); loginOpts(); return r; };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loginOpts); else loginOpts();
})();

/* ---- Access & attendance page (Super Admin / Admin) ---- */
const AC = { people: null, err: '', q: '', role: '', sel: new Set(), made: null, ip: '' };
const canAccessAdmin = () => ['Super Admin', 'Admin'].includes(ROLE);
async function acLoad() {
  AC.err = '';
  const [ps, pp, ip] = await Promise.all([psLoad(), sb.rpc('pw_people'), sb.rpc('ec_req_ip')]);
  if (pp.error) AC.err = /pw_people|does not exist|schema cache/i.test(pp.error.message) ? 'Run supabase/sql_047_access_attendance.sql first.' : pp.error.message;
  AC.people = pp.data || []; AC.ip = ip && !ip.error ? ip.data || '' : '';
  if (!ps && !AC.err) AC.err = 'Run supabase/sql_047_access_attendance.sql first.';
  if (S.view === 'access') render();
}
function vAccess() {
  if (!canAccessAdmin()) return '<h2>Access & attendance</h2><div class="card"><div class="empty">Only Super Admin / Admin.</div></div>';
  if (!AC.people) { acLoad(); return '<h2>Access &amp; attendance</h2><div class="card"><p class="muted">Loading...</p></div>'; }
  const s = PS || {}, q = AC.q.trim().toLowerCase(), roles = [...new Set(AC.people.map(x => x.role).filter(Boolean))].sort();
  const list = AC.people.filter(x => (!AC.role || x.role === AC.role) && (!q || (x.email + ' ' + (x.name || '')).toLowerCase().includes(q)));
  const when = t => t ? new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  return `<h2>Access &amp; attendance</h2>${AC.err ? `<div class="card"><p style="color:var(--err)">${esc(AC.err)}</p></div>` : ''}
  <div class="card"><h3>Password login (when Google sign-in fails)</h3>
    <label class="row" style="gap:8px;align-items:center"><input type="checkbox" ${s.password_login ? 'checked' : ''} onchange="acSave({password_login:this.checked})"> <b>Allow sign-in with email and password</b></label>
    <p class="muted" style="font-size:12.5px">User name = the person's email. Each person keeps the same role and rights as with Google. When this is off the sign-in page hides the form and the database refuses password sessions.
      A password is shown only once, in the Excel made when you create it; making it again replaces the old one.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin:8px 0"><input placeholder="Search name or email" value="${esc(AC.q)}" oninput="AC.q=this.value;acDrawList()" style="width:220px">
      <select onchange="AC.role=this.value;render()"><option value="">All roles</option>${roles.map(r => `<option ${r === AC.role ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
      <button class="btn ghost sm" onclick="acPick(true)">Select shown</button><button class="btn ghost sm" onclick="acPick(false)">Clear</button>
      <button class="btn or sm" onclick="acMake()" ${AC.sel.size ? '' : 'disabled'}>Make passwords for ${cardNo(AC.sel.size)} selected and export</button>
      ${AC.made ? '<button class="btn ghost sm" onclick="acExport()">Download the last export again</button>' : ''}</div>
    <div class="tw" style="max-height:46vh" id="ac_list">${acListHtml(list, when)}</div></div>
  <div class="card"><h3>Office network for outside logins</h3>
    <label class="row" style="gap:8px;align-items:center"><input type="checkbox" ${s.office_rule ? 'checked' : ''} onchange="acSave({office_rule:this.checked})"> <b>Non-Innovatiview logins only from the office network</b></label>
    <p class="muted" style="font-size:12.5px">Innovatiview IDs, Super Admin and Admin can sign in from anywhere. Everyone else works only from these internet addresses (one per line; a range like 203.0.113.0/24 is allowed). Checked by the database on every request.</p>
    <textarea id="ac_ips" rows="4" style="width:100%;max-width:420px" placeholder="203.0.113.10">${esc((s.office_ips || []).join('\n'))}</textarea>
    <div class="row" style="gap:8px;margin-top:6px;align-items:center"><button class="btn ghost sm" onclick="acSaveIps()">Save addresses</button>
      ${AC.ip ? `<span class="muted">Your internet address now: <b>${esc(AC.ip)}</b></span><button class="btn ghost sm" onclick="acAddMyIp()">Add it</button>` : ''}</div></div>
  <div class="card"><h3>Automatic sign-out</h3>
    <label>Sign out after <input type="number" min="1" max="240" value="${+s.idle_minutes || 10}" style="width:80px" onchange="acSave({idle_minutes:Math.min(240,Math.max(1,+this.value||10))})"> minutes without mouse, keyboard or touch (no warning; activity in any open tab counts).</label></div>
  <p class="muted">Settings last changed ${esc(when(s.updated_at))}${s.updated_by_name ? ' by ' + esc(s.updated_by_name) : ''}. Attendance: Others &gt; Attendance.</p>`;
}
function acListHtml(list, when) {
  when = when || (t => t ? new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
  return `<table data-nosort><thead><tr><th></th><th>Name</th><th>Email (user name)</th><th>Role</th><th>Signed in before</th><th>Password made</th></tr></thead><tbody>${
    list.slice(0, 800).map(x => `<tr><td><input type="checkbox" ${AC.sel.has(x.email) ? 'checked' : ''} onchange="acTick('${esc(x.email)}',this.checked)" aria-label="Select ${esc(x.name || x.email)}"></td><td>${esc(x.name || '')}</td><td>${esc(x.email)}</td><td>${esc(x.role || '')}</td><td>${x.has_login ? 'Yes' : 'No'}</td><td>${esc(when(x.pw_set_at))}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No one found.</td></tr>'}</tbody></table>`;
}
function acShown() { const q = AC.q.trim().toLowerCase(); return (AC.people || []).filter(x => (!AC.role || x.role === AC.role) && (!q || (x.email + ' ' + (x.name || '')).toLowerCase().includes(q))); }
function acDrawList() { const el = document.getElementById('ac_list'); if (el) el.innerHTML = acListHtml(acShown()); }
function acTick(e, on) { if (on) AC.sel.add(e); else AC.sel.delete(e); render(); }
function acPick(on) { if (on) acShown().forEach(x => AC.sel.add(x.email)); else AC.sel.clear(); render(); }
async function acSave(ch) {
  const { data, error } = await sb.from('portal_settings').update({ ...ch, updated_at: new Date().toISOString(), updated_by_name: String(($('#uname') || {}).textContent || '').trim() }).eq('id', 1).select('*').maybeSingle();
  if (error || !data) return toast('Not saved: ' + (error ? error.message : 'only Super Admin / Admin'), true);
  PS = data; ACT.idle = Math.max(1, +data.idle_minutes || 10); toast('Saved.'); render();
}
function acSaveIps() {
  const L = String($('#ac_ips').value || '').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
  const bad = L.filter(x => !/^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$|^[0-9a-f:]+(\/\d{1,3})?$/i.test(x));
  if (bad.length) return toast('Not an internet address: ' + bad.join(', '), true);
  acSave({ office_ips: L });
}
function acAddMyIp() { const t = $('#ac_ips'); if (!t || !AC.ip) return; const L = String(t.value || '').split(/\s+/).filter(Boolean); if (!L.includes(AC.ip)) L.push(AC.ip); t.value = L.join('\n'); acSaveIps(); }
async function acMake() {
  const emails = [...AC.sel]; if (!emails.length) return;
  if (!confirm(`Make a new password for ${emails.length} people?\nTheir old password (if any) stops working. The passwords are shown only in the Excel that downloads now.`)) return;
  const { data, error } = await sb.functions.invoke('password-logins', { body: { action: 'generate', emails } });
  let msg = error && error.message; if (error) { try { msg = JSON.parse(await error.context.clone().text()).error || msg; } catch (e) { } }
  if (error || (data && data.error)) return toast(/not found|404|Failed to send/i.test(msg || '') ? 'Deploy the server function "password-logins" first.' : (msg || data.error), true);
  const P = new Map((AC.people || []).map(x => [x.email, x]));
  AC.made = { at: new Date(), by: data.by || '', rows: (data.rows || []).map(r => ({ ...r, name: (P.get(r.email) || {}).name || '', role: (P.get(r.email) || {}).role || '' })) };
  acExport(); AC.sel.clear(); AC.people = null; render();
  const bad = AC.made.rows.filter(r => !r.password).length; toast(`${AC.made.rows.length - bad} password logins made${bad ? `, ${bad} not done (see the Excel)` : ''}.`, !!bad);
}
function acExport() {
  if (!AC.made) return; const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['User name (email)', 'Password', 'Name', 'Role', 'Status', 'Made on', 'Made by'],
    ...AC.made.rows.map(r => [r.email, r.password, r.name, r.role, r.status, AC.made.at.toLocaleString('en-IN'), AC.made.by])]), 'Password logins');
  XLSX.writeFile(wb, 'ExcellCore_password_logins_' + AC.made.at.toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.xlsx');
}

/* ---- Attendance page (Super Admin / Admin) ---- */
const AT = { from: '', to: '', rows: null, err: '', busy: false, proj: new Set(), role: '', q: '', tab: 'Day-wise' };
const atDay = d => { const x = new Date(); x.setDate(x.getDate() + d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const atHm = m => { m = Math.round(+m || 0); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const atTime = t => t ? new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
async function atLoad() {
  AT.busy = true; AT.err = ''; if (S.view === 'attendance') render();
  const { data, error } = await sb.rpc('attendance_report', { p_from: AT.from, p_to: AT.to });
  AT.busy = false; AT.rows = error || !Array.isArray(data) ? [] : data;
  if (error) AT.err = /attendance_report|does not exist|schema cache/i.test(error.message) ? 'Run supabase/sql_047_access_attendance.sql first.' : error.message;
  if (S.view === 'attendance') render();
}
function atFiltered() {
  const q = AT.q.trim().toLowerCase();
  return (AT.rows || []).filter(r => (!AT.proj.size || AT.proj.has(r.project_code || '')) && (!AT.role || r.role === AT.role) && (!q || ((r.name || '') + ' ' + (r.email || '') + ' ' + (r.employee_id || empIdOf(r.email))).toLowerCase().includes(q)));
}
/* person + day: first and last active minute, working hours (first to last), active hours (minutes with activity), projects */
function atDays(R) {
  const m = new Map();
  R.forEach(r => { const k = r.user_id + '|' + r.day; let a = m.get(k);
    if (!a) m.set(k, a = { user: r.user_id, emp: r.employee_id || empIdOf(r.email), name: r.name || r.email || '', email: r.email || '', role: r.role || '', day: r.day, first: r.first_at, last: r.last_at, active: 0, proj: {} });
    a.active += +r.minutes || 0; if (r.first_at < a.first) a.first = r.first_at; if (r.last_at > a.last) a.last = r.last_at; a.proj[r.project_code || '(no project open)'] = (a.proj[r.project_code || '(no project open)'] || 0) + (+r.minutes || 0); });
  return [...m.values()].map(a => ({ ...a, work: Math.max(a.active, Math.round((Date.parse(a.last) - Date.parse(a.first)) / 60000) + 1) })).sort((x, y) => x.day < y.day ? -1 : x.day > y.day ? 1 : x.name.localeCompare(y.name));
}
function atPeople(D) {
  const m = new Map(); D.forEach(d => { let a = m.get(d.user); if (!a) m.set(d.user, a = { emp: d.emp, name: d.name, email: d.email, role: d.role, days: 0, work: 0, active: 0 }); a.days++; a.work += d.work; a.active += d.active; });
  return [...m.values()].sort((x, y) => x.name.localeCompare(y.name));
}
function atProjects(R) {
  const m = new Map(); R.forEach(r => { const k = (r.project_code || '(no project open)') + '|' + r.user_id; let a = m.get(k);
    if (!a) m.set(k, a = { proj: r.project_code || '(no project open)', emp: r.employee_id || empIdOf(r.email), name: r.name || r.email || '', role: r.role || '', days: new Set(), active: 0 }); a.days.add(r.day); a.active += +r.minutes || 0; });
  return [...m.values()].map(a => ({ ...a, days: a.days.size })).sort((x, y) => x.proj.localeCompare(y.proj) || x.name.localeCompare(y.name));
}
function vAttendance() {
  if (!canAccessAdmin()) return '<h2>Attendance</h2><div class="card"><div class="empty">Only Super Admin / Admin.</div></div>';
  if (!AT.from) { AT.from = atDay(-6); AT.to = atDay(0); }
  if (AT.rows === null && !AT.busy) atLoad();
  const R = atFiltered(), D = atDays(R), P = atPeople(D), J = atProjects(R);
  const projs = [...new Set([...(AT.rows || []).map(r => r.project_code || ''), ...db.projects.map(p => p.code)])].filter(Boolean).sort();
  const roles = [...new Set((AT.rows || []).map(r => r.role).filter(Boolean))].sort();
  const tabs = ['Day-wise', 'Employee summary', 'Project-wise'];
  const body = AT.tab === 'Day-wise' ? `<table><thead><tr><th>Date</th><th>Emp ID</th><th>Name</th><th>Role</th><th>Email</th><th>Attendance</th><th>First active</th><th>Last active</th><th>Working hours</th><th>Active hours</th><th>Active %</th><th>Projects (active h:mm)</th></tr></thead><tbody>${
      D.map(d => `<tr><td>${esc(fmtDate(new Date(d.day)))}</td><td>${esc(d.emp || '')}</td><td>${esc(d.name)}</td><td>${esc(d.role)}</td><td>${esc(d.email)}</td><td>Present</td><td>${esc(atTime(d.first))}</td><td>${esc(atTime(d.last))}</td><td class="num">${atHm(d.work)}</td><td class="num">${atHm(d.active)}</td><td class="num">${Math.round(d.active * 100 / Math.max(1, d.work))}%</td><td>${esc(Object.entries(d.proj).map(([k, v]) => k + ' ' + atHm(v)).join(', '))}</td></tr>`).join('') || '<tr><td colspan="12" class="empty">No activity in this period.</td></tr>'}</tbody></table>`
    : AT.tab === 'Employee summary' ? `<table><thead><tr><th>Emp ID</th><th>Name</th><th>Role</th><th>Email</th><th>Days present</th><th>Working hours</th><th>Active hours</th><th>Active % of working</th><th>Average active per day</th></tr></thead><tbody>${
      P.map(a => `<tr><td>${esc(a.emp || '')}</td><td>${esc(a.name)}</td><td>${esc(a.role)}</td><td>${esc(a.email)}</td><td class="num">${a.days}</td><td class="num">${atHm(a.work)}</td><td class="num">${atHm(a.active)}</td><td class="num">${Math.round(a.active * 100 / Math.max(1, a.work))}%</td><td class="num">${atHm(a.active / Math.max(1, a.days))}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">No activity in this period.</td></tr>'}</tbody></table>`
    : `<table><thead><tr><th>Project</th><th>Emp ID</th><th>Name</th><th>Role</th><th>Days active</th><th>Active hours</th></tr></thead><tbody>${
      J.map(a => `<tr><td>${esc(a.proj)}</td><td>${esc(a.emp || '')}</td><td>${esc(a.name)}</td><td>${esc(a.role)}</td><td class="num">${a.days}</td><td class="num">${atHm(a.active)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No activity in this period.</td></tr>'}</tbody></table>`;
  return `<h2>Attendance</h2><p class="lead">From the minutes each person was active in ExcellCore (mouse, keyboard or touch). Present = active at least once that day; working hours = first to last activity; active hours = minutes with activity.</p>
  ${AT.err ? `<div class="card"><p style="color:var(--err)">${esc(AT.err)}</p></div>` : ''}
  <div class="card"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end">
    <label>From<br><input type="date" value="${AT.from}" onchange="AT.from=this.value;AT.rows=null;render()"></label><label>To<br><input type="date" value="${AT.to}" onchange="AT.to=this.value;AT.rows=null;render()"></label>
    <label>Role<br><select onchange="AT.role=this.value;render()"><option value="">All (PM, RM, AM ...)</option>${roles.map(r => `<option ${r === AT.role ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
    <label>Name (PM / RM / AM ...)<br><input placeholder="Name, email or Emp ID" value="${esc(AT.q)}" onchange="AT.q=this.value;render()" style="width:200px"></label>
    <details class="atp"><summary class="btn ghost sm">Projects: ${AT.proj.size ? cardNo(AT.proj.size) + ' chosen' : 'all'}</summary><div class="atpl">${projs.map(c => `<label><input type="checkbox" ${AT.proj.has(c) ? 'checked' : ''} onchange="this.checked?AT.proj.add('${esc(c)}'):AT.proj.delete('${esc(c)}');render()"> ${esc(c)}</label>`).join('')}<button class="btn ghost sm" onclick="AT.proj.clear();render()">All projects</button></div></details>
    <button class="btn ghost sm" onclick="AT.rows=null;render()">Refresh</button><button class="btn ghost sm" onclick="atExport()">Export to Excel</button>
    ${AT.busy ? '<span class="muted">Loading...</span>' : `<span class="muted">${cardNo(P.length)} people · ${cardNo(D.length)} person-days</span>`}</div></div>
  <div class="seg" style="margin:10px 0">${tabs.map(t => `<button class="${t === AT.tab ? 'on' : ''}" onclick="AT.tab='${t}';render()">${t}</button>`).join('')}</div>
  <div class="card"><div class="tw" style="max-height:62vh">${body}</div></div>`;
}
function atExport() {
  const R = atFiltered(), D = atDays(R), P = atPeople(D), J = atProjects(R), wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Date', 'Emp ID', 'Name', 'Role', 'Email', 'Attendance', 'First active', 'Last active', 'Working hours', 'Active hours', 'Active %', 'Projects (active h:mm)'],
    ...D.map(d => [d.day, d.emp || '', d.name, d.role, d.email, 'Present', atTime(d.first), atTime(d.last), atHm(d.work), atHm(d.active), Math.round(d.active * 100 / Math.max(1, d.work)) + '%', Object.entries(d.proj).map(([k, v]) => k + ' ' + atHm(v)).join(', ')])]), 'Day-wise');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Emp ID', 'Name', 'Role', 'Email', 'Days present', 'Working hours', 'Active hours', 'Active %', 'Average active per day'],
    ...P.map(a => [a.emp || '', a.name, a.role, a.email, a.days, atHm(a.work), atHm(a.active), Math.round(a.active * 100 / Math.max(1, a.work)) + '%', atHm(a.active / Math.max(1, a.days))])]), 'Employee summary');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Project', 'Emp ID', 'Name', 'Role', 'Days active', 'Active hours'], ...J.map(a => [a.proj, a.emp || '', a.name, a.role, a.days, atHm(a.active)])]), 'Project-wise');
  XLSX.writeFile(wb, `ExcellCore_attendance_${AT.from}_to_${AT.to}.xlsx`);
}
