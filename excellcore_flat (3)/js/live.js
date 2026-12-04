/* [29] LIVE UPDATES, CONFLICTS, OFFLINE
   [29.1] Changes saved by other people reach open screens within a couple of seconds (Supabase Realtime, same access rules
          as reading). Events are collected for 1.5 s and applied together; the screen is redrawn when no cell is being typed in. */
const LIVE = { ch: null, q: new Map(), t: null, on: false };
function liveStart() {
  if (LIVE.ch || !sb.channel) return;
  try {
    let ch = sb.channel('excellcore-live');
    SBX.liveTables().forEach(t => { ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, e => liveEvent(t, e)); });
    LIVE.ch = ch.subscribe(st => { LIVE.on = st === 'SUBSCRIBED'; netStat(); });
  } catch (e) { console.warn('live updates off', e); }
}
function liveStop() { try { if (LIVE.ch) sb.removeChannel(LIVE.ch); } catch (e) {} LIVE.ch = null; LIVE.on = false; }
function liveEvent(t, e) {
  if (e.eventType === 'DELETE' || !e.new) return;   // deletions show after the next sign-in (they are rare and go through the Recycle bin)
  if (!LIVE.q.has(t)) LIVE.q.set(t, []); LIVE.q.get(t).push(e.new);
  clearTimeout(LIVE.t); LIVE.t = setTimeout(liveFlush, 1500);
}
function liveFlush() {
  const typing = document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.closest('#view');
  if (typing) { clearTimeout(LIVE.t); LIVE.t = setTimeout(liveFlush, 1500); return; }   // never redraw under the user's cursor
  let n = 0; LIVE.q.forEach((rows, t) => { n += SBX.applyRemote(t, rows); }); LIVE.q.clear();
  const c = SBX.conflicts().length;
  if (c) confBadge(c);
  if (n && !$('#ov.show')) render();
}

/* [29.2] Conflicts: someone else saved a row this browser also changed and has not saved yet */
function confBadge(n) {
  let b = $('#confb'); if (!b) { b = document.createElement('button'); b.id = 'confb'; b.className = 'btn sm'; b.style.cssText = 'margin-left:8px;background:var(--err);color:#fff'; b.onclick = confOpen; const st = $('#syncst'); if (st) st.after(b); }
  b.textContent = n + ' edited by someone else'; b.style.display = n ? '' : 'none';
}
function confOpen() {
  const L = SBX.conflicts();
  if (!L.length) { confBadge(0); return toast('No conflicts.'); }
  openModal('Edited by someone else too (' + L.length + ')', `<p class="lead">You changed these rows, and before your change was saved someone else saved them. Keep yours (theirs is replaced) or take theirs (yours is dropped).</p>
    <div class="tw" style="max-height:340px"><table><thead><tr><th>Sheet</th><th>Row</th><th>Changed by</th><th></th></tr></thead><tbody>${L.map(c => `<tr><td>${esc(TLABEL(c.t))}</td><td>${esc(rejDesc({ row: c.row }))}</td><td>${esc(c.who)}${c.at ? ' · ' + esc(new Date(c.at).toLocaleTimeString('en-IN')) : ''}</td><td><button class="btn ghost sm" onclick="SBX.keepMine('${esc(c.id)}');SBX.soon();confOpen()">Keep mine</button> <button class="btn ghost sm" onclick="SBX.takeTheirs('${esc(c.id)}');render();confOpen()">Take theirs</button></td></tr>`).join('')}</tbody></table></div>`,
    `<button class="btn ghost" onclick="closeModal()">Close</button><button class="btn ghost" onclick="SBX.conflicts().forEach(c=>SBX.takeTheirs(c.id));closeModal();render();confBadge(0)">Take all theirs</button><button class="btn or" onclick="SBX.conflicts().forEach(c=>SBX.keepMine(c.id));closeModal();SBX.soon();confBadge(0)">Keep all mine</button>`);
}

/* [29.3] Offline: edits keep working and are kept in this browser (outbox); they are sent when the connection is back */
function netStat() {
  let b = $('#netst'); if (!b) { b = document.createElement('span'); b.id = 'netst'; b.style.cssText = 'margin-left:8px;font-size:12px'; const st = $('#syncst'); if (st) st.before(b); }
  b.textContent = navigator.onLine ? (LIVE.on ? '● live' : '') : '● offline - changes are kept and sent later';
  b.style.color = navigator.onLine ? 'var(--ok,#2e7d32)' : 'var(--err)';
  b.title = navigator.onLine ? 'Changes by others appear here automatically' : 'No connection';
}
window.addEventListener('online', () => { netStat(); toast('Back online - sending your changes.'); SBX.soon(); });
window.addEventListener('offline', () => { netStat(); toast('You are offline. Keep working: changes stay in this browser and are sent when the connection is back.', true); });
