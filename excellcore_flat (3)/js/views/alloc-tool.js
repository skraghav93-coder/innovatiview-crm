/* [34] VENDOR ALLOCATION THROUGH THE ALLOCATION TOOL (sql_044, server function alloc-portal)
   =====================================================================
   All allocation work is done in the allocation tool (its vendors, blacklist, rules, default settings). The CRM only:
     1. sends the Bio and / or Frisking center list: Center Code, Client Code, State, City, Center Name, Max All Day
        (the tool allocates by manpower; centers with Max All Day 0 are not sent; the tool keeps no address);
     2. gets back Center Code -> Vendor Code (and the tool's remark), kept as a run in alloc_runs;
     3. "Get latest from tool" reads the run again after changes made in the tool (new version);
     4. Apply writes the vendor codes into the VC Code column of the center lists (only active vendors in the CRM Vendor DB).
   Super Admin / Admin send, refresh and apply; the project's PM can see the runs.
   ===================================================================== */
const ALT_URL = 'https://vendor-allocation-portal.onrender.com';
const ALT = { p: null, runs: null, run: null, busy: '', err: '', f: '', fill: 'empty' };
const altCanRun = () => ['Super Admin', 'Admin'].includes(ROLE);
const altCanSee = () => altCanRun() || ROLE === 'Project Manager';
const altBtn = () => altCanSee() ? `<button class="btn ghost" onclick="altOpen()" title="Send this project's center lists to the allocation tool and bring back the vendor codes">⇄ Vendor allocation (tool)</button>` : '';
const altSvcs = p => ['Biometric', 'Frisking'].filter(s => (p.services || []).includes(s));
function altList(p, svc) {   // the center list of a service as sent to the tool
  const S0 = S.svc; S.svc = svc;
  try { return ((db.sheets[p.code] || {})[svc] || []).map(c => { const x = calcCenter(p, c);
    return { code: String(c.code), client: c.client || '', state: c.state || '', city: c.city || '', name: c.name || '', addr: c.addr || '', max: +x.all || 0 }; }); }
  finally { S.svc = S0; }
}
async function altInvoke(body) {
  const { data, error } = await sb.functions.invoke('alloc-portal', { body });
  if (error) { let m = error.message; try { const t = await error.context.clone().text(); m = (JSON.parse(t).error) || t || m; } catch (e) { } throw new Error(/not found|404|Failed to send/i.test(m) ? 'Deploy the server function "alloc-portal" first (' + m + ').' : m); }
  if (data && data.error) throw new Error(data.error);
  return data;
}
async function altLoadRuns() {
  const { data, error } = await sb.from('alloc_runs').select('id,mode,run_id,version,run_name,status,error,centers_sent,summary,sent_by_name,sent_at,fetched_at,applied_by_name,applied_at')
    .eq('project_code', ALT.p.code).order('sent_at', { ascending: false }).limit(30);
  if (error) throw new Error(/alloc_runs|does not exist|schema cache/i.test(error.message) ? 'Run supabase/sql_044_alloc_runs.sql first.' : error.message);
  ALT.runs = data || [];
}
async function altOpen() {
  ALT.p = getP(S.pid); ALT.run = null; ALT.err = ''; ALT.busy = ''; ALT.f = '';
  openModal('Vendor allocation (allocation tool)', '<p class="muted">Loading...</p>', '<button class="btn ghost" onclick="closeModal()">Close</button>', true);
  try { await altLoadRuns(); } catch (e) { ALT.err = e.message; ALT.runs = []; }
  altDraw();
}
const altWhen = t => t ? new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '';
function altDraw() {
  if (ALT.run) return altDrawRun();
  const p = ALT.p, sv = altSvcs(p), can = altCanRun();
  const chk = sv.map(s => { const L = altList(p, s), noCity = L.filter(c => !c.city).length, noMax = L.filter(c => !(c.max > 0)).length;
    return `<label style="display:block;margin:4px 0"><input type="checkbox" class="alt_s" value="${s}" ${L.length ? 'checked' : 'disabled'}> <b>${s}</b>: ${cardNo(L.length)} centers${noCity || noMax ? ` <span style="color:var(--err)">(${[noCity ? noCity + ' without City' : '', noMax ? noMax + ' with Max All Day 0 (not sent)' : ''].filter(Boolean).join(', ')}${noCity ? ': the tool may skip centers without City' : ''})</span>` : ''}</label>`; }).join('');
  const runs = (ALT.runs || []).map(r => { const by = (r.summary || {}).by || {}, cnt = Object.entries(by).map(([s, v]) => `${s === 'Biometric' ? 'Bio' : s}: ${v.allocated}/${v.total}`).join(', ');
    return `<tr><td>${esc(altWhen(r.sent_at))}</td><td>${esc(r.sent_by_name || '')}</td><td>${esc(r.mode)}</td><td>${r.status === 'failed' ? `<span style="color:var(--err)" title="${esc(r.error || '')}">Failed</span>` : r.status === 'done' ? 'Done' : 'Sending...'}</td>
      <td>${esc(r.run_id || '')}${r.version ? ' v' + r.version : ''}</td><td>${esc(cnt)}</td><td>${r.applied_at ? esc('Applied ' + altWhen(r.applied_at) + ' by ' + (r.applied_by_name || '')) : ''}</td>
      <td>${r.status === 'done' ? `<button class="btn ghost sm" onclick="altView(${r.id})">Open</button>` : r.status === 'failed' ? `<span class="muted" style="font-size:12px">${esc(String(r.error || '').slice(0, 140))}</span>` : ''}</td></tr>`; }).join('');
  $('#mb').innerHTML = `${ALT.err ? `<p style="color:var(--err)">${esc(ALT.err)}</p>` : ''}
    <p class="muted" style="margin-top:0">The allocation tool does the allocation with its own vendors, blacklist, rules and default settings. The CRM sends Center Code, Client Code, State, City, Center Name and Max All Day (the tool's center list has no address column), and gets back the vendor code of each center. <a href="${ALT_URL}" target="_blank" rel="noopener">Open allocation tool ↗</a></p>
    ${can ? `<div class="card" style="margin:0 0 12px"><h3 style="margin-top:0">Send to the allocation tool</h3>${chk || '<p>No Bio or Frisking center list in this project.</p>'}
      <p class="muted" style="font-size:12.5px">Bio and Frisking sent together run as one allocation, so the tool's rule on the same vendor in both services applies. The tool may take a minute to wake up.</p>
      <button class="btn or" id="alt_go" onclick="altSend()" ${ALT.busy ? 'disabled' : ''}>${ALT.busy === 'send' ? 'Sending... please wait' : 'Send to allocation tool'}</button></div>` : ''}
    <h3>Runs of this project</h3>${runs ? `<div class="tw"><table><thead><tr><th>Sent</th><th>By</th><th>Services</th><th>Status</th><th>Tool run</th><th>Allocated</th><th>Applied</th><th></th></tr></thead><tbody>${runs}</tbody></table></div>` : '<p class="muted">No run sent from the CRM yet.</p>'}`;
}
async function altSend() {
  const sv = [...document.querySelectorAll('.alt_s:checked')].map(x => x.value); if (!sv.length) return toast('Tick Biometric and / or Frisking.', true);
  const mode = sv.length === 2 ? 'BOTH' : sv[0] === 'Biometric' ? 'BIO' : 'FRISKING', lists = {}; sv.forEach(s => lists[s] = altList(ALT.p, s));
  ALT.busy = 'send'; ALT.err = ''; altDraw();
  try { const r = await altInvoke({ action: 'send', project: ALT.p.code, mode, lists, run_name: `CRM ${ALT.p.code} ${mode} ${new Date().toLocaleString('en-IN')}` });
    toast('Allocation received from the tool.'); ALT.busy = ''; await altLoadRuns(); ALT.run = r.run; ALT.f = ''; altDraw(); }
  catch (e) { ALT.busy = ''; ALT.err = e.message; try { await altLoadRuns(); } catch (x) { } altDraw(); }
}
async function altView(id) {
  const { data, error } = await sb.from('alloc_runs').select('*').eq('id', id).maybeSingle(); if (error || !data) return toast(error ? error.message : 'Run not found', true);
  ALT.run = data; ALT.f = ''; altDraw();
}
/* each tool row against the CRM: center, vendor in the CRM Vendor DB, current VC Code */
const altZ = x => String(x || '').trim().replace(/^0+/, '').toUpperCase();
/* [38] same vendor at the same center in Bio and Frisking is not allowed, also when only one service was sent:
   checked against the vendor already in the other center list, and against the other service's row of the same run */
function altOtherVc(p, svc, code, run) {
  const o = svc === 'Biometric' ? 'Frisking' : svc === 'Frisking' ? 'Biometric' : ''; if (!o) return { o, vcs: [] };
  const L = (db.sheets[p.code] || {})[o] || [], c = L.find(x => altZ(x.code) === altZ(code)), vcs = [];
  if (c && String(c.vc || '').trim()) vcs.push(String(c.vc).trim().toUpperCase());
  (run.rows || []).forEach(x => { if (x.svc === o && altZ(x.code) === altZ(code) && x.vc) vcs.push(String(x.vc).toUpperCase()); });
  return { o, vcs };
}
function altRows() {
  const p = ALT.p, out = [];
  (ALT.run.rows || []).forEach(r => {
    const L = (db.sheets[p.code] || {})[r.svc] || [], c = L.find(x => String(x.code) === r.code) || L.find(x => String(x.code).replace(/^0+/, '') === r.code.replace(/^0+/, ''));
    const v = r.vc ? (db.vcm || []).find(x => String(x.code).toUpperCase() === r.vc) : null, cur = c ? String(c.vc || '') : '';
    const ot = r.vc ? altOtherVc(p, r.svc, r.code, ALT.run) : { vcs: [] }, clash = r.vc && ot.vcs.includes(String(r.vc).toUpperCase());
    const st = !c ? 'Center not in CRM' : !r.vc ? 'Not allocated' : clash ? 'Same vendor as ' + (ot.o === 'Biometric' ? 'Bio' : ot.o) : !v ? 'Vendor not in CRM Vendor DB' : !vcActive(v) ? 'Vendor inactive in CRM' : !cur ? 'New' : cur.toUpperCase() === r.vc ? 'Same' : 'Change';
    out.push({ r, c, v, cur, st, vc: v ? v.code : r.vc });
  });
  return out;
}
const ALT_ST = ['New', 'Change', 'Same', 'Same vendor as Bio', 'Same vendor as Frisking', 'Not allocated', 'Vendor not in CRM Vendor DB', 'Vendor inactive in CRM', 'Center not in CRM'];
function altDrawRun() {
  const run = ALT.run, R = altRows(), cnt = {}; R.forEach(x => cnt[x.st] = (cnt[x.st] || 0) + 1);
  const show = R.filter(x => !ALT.f || x.st === ALT.f), can = altCanRun(), n = R.filter(x => ALT.fill === 'all' ? ['New', 'Change'].includes(x.st) : x.st === 'New').length;
  $('#mb').innerHTML = `<p style="margin-top:0"><button class="btn ghost sm" onclick="ALT.run=null;altDraw()">← Runs</button> <b>${esc(run.run_name || '')}</b> · tool run ${esc(run.run_id || '')}${run.version ? ' v' + run.version : ''} · ${esc(run.mode)} · sent ${esc(altWhen(run.sent_at))} by ${esc(run.sent_by_name || '')}${run.fetched_at ? ' · read from tool ' + esc(altWhen(run.fetched_at)) : ''}${Object.entries(((run.summary || {}).skipped) || {}).filter(([, n]) => n > 0).map(([s, n]) => ` · <span style="color:var(--err)">${n} ${s} centers not sent (Max All Day 0)</span>`).join('')}${run.applied_at ? ` · <b>applied ${esc(altWhen(run.applied_at))} by ${esc(run.applied_by_name || '')}</b>` : ''}</p>
    ${ALT.err ? `<p style="color:var(--err)">${esc(ALT.err)}</p>` : ''}
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">${['', ...ALT_ST].filter(s => !s || cnt[s]).map(s => `<button class="btn ${ALT.f === s ? 'or' : 'ghost'} sm" onclick="ALT.f='${s}';altDraw()">${s || 'All'} (${s ? cnt[s] : R.length})</button>`).join('')}</div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">${can ? `<button class="btn ghost sm" onclick="altRefresh()" ${ALT.busy ? 'disabled' : ''}>${ALT.busy === 'refresh' ? 'Reading...' : 'Get latest from tool'}</button>` : ''}<button class="btn ghost sm" onclick="altExcel()">Download Excel</button><a class="btn ghost sm" href="${ALT_URL}" target="_blank" rel="noopener">Open allocation tool ↗</a></div>
    <div class="tw" style="max-height:52vh"><table><thead><tr><th>Service</th><th>Center Code</th><th>Center Name</th><th>City</th><th>Tool Vendor Code</th><th>Vendor Name (CRM)</th><th>Current VC Code</th><th>Status</th><th>Tool remark</th></tr></thead><tbody>${
      show.slice(0, 1500).map(x => `<tr><td>${esc(x.r.svc)}</td><td>${esc(x.r.code)}</td><td>${esc(x.c ? x.c.name || '' : '')}</td><td>${esc(x.c ? x.c.city || '' : '')}</td><td><b>${esc(x.r.vc)}</b></td><td>${esc(x.v ? x.v.vname || x.v.holder || '' : '')}</td><td>${esc(x.cur)}</td>
        <td style="${['Change'].includes(x.st) ? 'color:var(--warn,#b45309)' : /not|inactive|Same vendor as/i.test(x.st) ? 'color:var(--err)' : ''}">${esc(x.st)}</td><td>${esc(x.r.remarks || '')}</td></tr>`).join('') || '<tr><td colspan="9">No rows.</td></tr>'}</tbody></table></div>
    ${can ? `<div class="card" style="margin:12px 0 0"><b>Apply to the center lists</b> (VC Code column)<br>
      <label><input type="radio" name="alt_fill" ${ALT.fill === 'empty' ? 'checked' : ''} onchange="ALT.fill='empty';altDraw()"> Only centers without a VC Code (New)</label>
      <label style="margin-left:14px"><input type="radio" name="alt_fill" ${ALT.fill === 'all' ? 'checked' : ''} onchange="ALT.fill='all';altDraw()"> Also replace a different VC Code (New + Change)</label><br>
      <button class="btn or" style="margin-top:8px" onclick="altApply()" ${n ? '' : 'disabled'}>Apply ${cardNo(n)} vendor codes</button>
      <span class="muted" style="font-size:12.5px">Vendors not in the CRM Vendor DB or inactive there are not applied: add / activate them in Vendor DB, then apply again. "Same vendor as Bio / Frisking" (that vendor already has the other service at this center) is never applied: change it in the tool, then Get latest from tool.</span></div>` : ''}`;
}
async function altRefresh() {
  ALT.busy = 'refresh'; ALT.err = ''; altDraw();
  try { const r = await altInvoke({ action: 'refresh', id: ALT.run.id }); ALT.run = r.run; toast('Latest version read from the tool (v' + (r.run.version || '') + ').'); }
  catch (e) { ALT.err = e.message; }
  ALT.busy = ''; altDraw();
}
async function altApply() {
  const R = altRows().filter(x => ALT.fill === 'all' ? ['New', 'Change'].includes(x.st) : x.st === 'New'); if (!R.length) return;
  if (!confirm(`Write ${R.length} vendor codes into the VC Code column?` + (R.some(x => x.st === 'Change') ? `\n${R.filter(x => x.st === 'Change').length} of them replace a different VC Code.` : ''))) return;
  const by = {}; R.forEach(x => { x.c.vc = x.vc; by[x.r.svc] = (by[x.r.svc] || 0) + 1; });
  save(); render();
  try { const r = await altInvoke({ action: 'applied', id: ALT.run.id, applied: { ...by, fill: ALT.fill } }); ALT.run = { ...ALT.run, ...r.run }; } catch (e) { }
  toast(`${R.length} vendor codes applied (${Object.entries(by).map(([s, n]) => s + ' ' + n).join(', ')}).`);
  if ($('#ov').classList.contains('show')) altDraw();
}
function altExcel() {
  const R = altRows(), wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Service', 'Center Code', 'Center Name', 'City', 'State', 'Tool Vendor Code', 'Vendor Name (CRM)', 'Current VC Code', 'Status', 'Tool remark'],
    ...R.map(x => [x.r.svc, x.r.code, x.c ? x.c.name || '' : '', x.c ? x.c.city || '' : '', x.c ? x.c.state || '' : '', x.r.vc, x.v ? x.v.vname || x.v.holder || '' : '', x.cur, x.st, x.r.remarks || ''])]), 'Allocation');
  XLSX.writeFile(wb, fsafe(ALT.p.code) + '_tool_allocation_' + (ALT.run.run_id || ALT.run.id) + '.xlsx');
}
