/* [33] LOGIN AS - a Super Admin opens ExcellCore exactly as another person (Settings → Login as another user)
   =====================================================================
   For demos and testing: menu, projects, centers, columns and edits are that person's - the database decides, as for them
   (supabase/sql_029-034_param_loginas_zmvc.sql (part 031) reads the x-view-as header sent by supabase-sync.js, and only for a Super Admin).
   Changes are saved under that person's name with "(via <Super Admin>)"; every Login as is in Login history.
   It lasts for this browser tab only; "Back to my login" (banner at the top) or signing out ends it.
   ===================================================================== */
const LA = { list: null, q: '', err: '' };
async function loginAsLoad() {
  const { data, error } = await sb.from('profiles').select('id,name,email,role,active,employee_id').order('name');
  LA.list = error ? [] : (data || []); LA.err = error ? error.message : ''; if (S.view === 'settings') render();
}
function loginAsCard() {
  if (ROLE !== 'Super Admin' || VIEW_AS) return '';
  if (!LA.list) { loginAsLoad(); return '<div class="card"><h3>Login as another user</h3><div class="empty">Loading users...</div></div>'; }
  const q = LA.q.trim().toLowerCase(), me = String(window.ME_ID || '');
  const L = LA.list.filter(u => u.id !== me && u.active && (!q || [u.name, u.email, u.role].join(' ').toLowerCase().includes(q)));
  const roles = [...new Set(L.map(u => u.role))].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b));
  return `<div class="card"><h3>Login as another user</h3>
    <p class="muted">For demos and testing: click a name to open ExcellCore exactly as that person - their menu, projects, centers and columns. You can work as them; every change is saved under their name with "(via ${esc($('#uname') ? $('#uname').textContent : 'you')})", and the Login as is recorded in Login history. Use <b>Back to my login</b> at the top to return.</p>
    ${LA.err ? `<p style="color:var(--err)">${esc(LA.err)}</p>` : ''}
    <input type="search" placeholder="Search name, email or role" value="${esc(LA.q)}" oninput="LA.q=this.value;loginAsList()" style="max-width:360px;margin-bottom:10px" aria-label="Search users">
    <div id="laList">${loginAsRows(L, roles)}</div>${loginAsWaiting()}</div>`;
}
function loginAsRows(L, roles) {
  if (!L.length) return '<div class="empty">No active user found.</div>';
  return roles.map(r => `<h4 style="margin:12px 0 6px">${esc(ROLE_LABEL[r] || r)} <small class="muted">(${L.filter(u => u.role === r).length})</small></h4>
    <div class="row" style="flex-wrap:wrap;gap:6px">${L.filter(u => u.role === r).slice(0, 300).map(u => `<button class="btn ghost sm" title="${esc(u.email || '')}" onclick="loginAsStart('${esc(u.id)}')">${esc(u.name || u.email)}</button>`).join('')}</div>`).join('');
}
/* people in PM/RM/AM DB who have no login yet: they appear above after their first sign-in */
function loginAsWaiting() {
  const have = new Set((LA.list || []).map(u => String(u.email || '').toLowerCase()).filter(Boolean));
  const W = (db.employees || []).filter(e => e.email && String(e.status || 'Active') === 'Active' && !have.has(String(e.email).toLowerCase()));
  if (!W.length) return '';
  return `<details style="margin-top:14px"><summary>Not signed in yet (${W.length}) - they can be opened after their first sign-in to ExcellCore</summary>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px">${W.slice(0, 400).map(e => `<span class="tag" title="${esc(e.email)}">${esc(e.name)} · ${esc(e.role || '')}</span>`).join('')}</div></details>`;
}
function loginAsList() {
  const q = LA.q.trim().toLowerCase(), me = String(window.ME_ID || ''), L = (LA.list || []).filter(u => u.id !== me && u.active && (!q || [u.name, u.email, u.role].join(' ').toLowerCase().includes(q)));
  const e = $('#laList'); if (e) e.innerHTML = loginAsRows(L, [...new Set(L.map(u => u.role))].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b)));
}
async function loginAsStart(id) {
  const u = (LA.list || []).find(x => x.id === id); if (!u) return;
  if (!confirm(`Open ExcellCore as ${u.name || u.email} (${u.role})?\n\nYou will see and work exactly as them. Changes are saved under their name with "(via you)".`)) return;
  const { error } = await sb.rpc('log_view_as', { target: u.id, p_device: typeof deviceName === 'function' ? deviceName() : '' });
  if (error) return toast(/log_view_as|does not exist|schema cache/.test(error.message) ? 'Run supabase/sql_029-034_param_loginas_zmvc.sql (part 031) first.' : 'Login as failed: ' + error.message, true);
  try { await SBX.flush(); } catch (e) { }
  try { if (typeof liveStop === 'function') liveStop(); } catch (e) { }
  sessionStorage.setItem('ec_view_as', JSON.stringify({ id: u.id, name: u.name || u.email, email: u.email || '', role: u.role, by: $('#uname') ? $('#uname').textContent : '' }));
  location.reload();
}
async function loginAsExit() {
  try { await SBX.flush(); } catch (e) { }
  try { if (typeof liveStop === 'function') liveStop(); } catch (e) { }
  sessionStorage.removeItem('ec_view_as'); location.reload();
}
function loginAsBanner() {
  if (!VIEW_AS || $('#laBar')) return;
  const b = document.createElement('div'); b.id = 'laBar'; b.setAttribute('role', 'status');
  b.innerHTML = `<span>Logged in as <b>${esc(VIEW_AS.name)}</b> (${esc(ROLE_LABEL[VIEW_AS.role] || VIEW_AS.role)}) by ${esc(VIEW_AS.by || 'Super Admin')} - changes are saved as "${esc(VIEW_AS.name)} (via ${esc(VIEW_AS.by || 'you')})"</span><button class="btn sm" onclick="loginAsExit()">Back to my login</button>`;
  document.body.prepend(b); document.documentElement.classList.add('viewas');
}
