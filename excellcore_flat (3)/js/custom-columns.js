/* [26.12] Quick columns: a Super Admin or Admin adds a column to a calling sheet (Operator, Exam day, Mock, TV Data Download Calling)
   or to OP / Guard / CSO List - Text, Dropdown, Number or Date - for every project or only the current one, placed after a chosen column.
   Values are kept in the row's "extra" (no database change per column). On OP / Guard / CSO List the column is typed by the Vendor Manager
   or by PM / RM only (the database enforces it, 038). Removing a column hides it; its values stay. */
const CX_SHEETS = { 'Operator Calling': 'operator_calling', 'Exam day Calling': 'exam_day_calling', 'Mock Calling': 'mock_calling', 'TV Data Download Calling': 'tv_data_download_calling',
  'OP List': 'op_list', 'Guard List': 'guard_list', 'CSO List': 'op_list' };
const CX_TYPES = [['text', 'Text'], ['dropdown', 'Dropdown (fixed choices)'], ['number', 'Number'], ['date', 'Date']];
let CXC = [];   // the active quick columns
const canCx = () => ['Super Admin', 'Admin'].includes(ROLE) && !(typeof isSpecial === 'function' && isSpecial());
async function cxLoad() {
  try { const { data, error } = await sb.from('custom_columns').select('*').eq('active', true).order('created_at'); if (!error) CXC = data || []; } catch (e) { /* table not there yet (038 not run) */ }
}
const cxFor = (sheet, p) => CXC.filter(c => c.sheet === sheet && (!c.project_code || (p && c.project_code === p.code)));
const cxByKey = k => CXC.find(c => c.key === k);
/* a quick column as a sheet column: calling sheets [label, key, choices]; vendor lists [label, key, choices, {who, t}] */
function cxInject(sheet, p, cols, vendor) {
  const list = cxFor(sheet, p); if (!list.length) return cols;
  const out = cols.slice();
  list.forEach(c => {
    const k = vendor ? [c.label, c.key, c.type === 'dropdown' ? c.choices : null, { who: c.who === 'pmrm' ? 'pmrmx' : 'vm', t: c.type === 'date' ? 'date' : c.type === 'number' ? 'num' : '', cx: 1 }]
      : [c.label, c.key, c.type === 'dropdown' ? c.choices : null];
    const at = c.after_label ? out.findIndex(x => x[0] === c.after_label) : -1;
    if (at >= 0) out.splice(at + 1, 0, k); else out.push(k);
  });
  return out;
}
/* input of a quick column on a calling sheet (Number / Date) */
function cxInput(k, r, onchange) {
  const c = cxByKey(k[1]); if (!c || (c.type !== 'number' && c.type !== 'date')) return '';
  const v = String(r[k[1]] ?? '');
  return c.type === 'date' ? `<input type="date" data-k="${esc(r.k)}" value="${/^\d{4}-\d{2}-\d{2}$/.test(v) ? esc(v) : ''}" onchange="${onchange}">`
    : `<input data-k="${esc(r.k)}" value="${esc(v)}" inputmode="decimal" style="width:100px" onchange="if(this.value.trim()&&!/^-?\\d+(\\.\\d+)?$/.test(this.value.trim())){toast('A number only. &quot;'+this.value+'&quot; was not saved.',true);this.value=this.defaultValue||'';return;}${onchange}">`;
}
const cxBtn = sheet => canCx() && CX_SHEETS[sheet] ? `<button class="btn ghost" onclick="cxOpen('${esc(sheet)}')" title="Add a column to this sheet">+ Column</button>` : '';
/* the screen: the sheet's quick columns, and a form to add or change one */
function cxOpen(sheet, editId) {
  const p = getP(S.pid), list = CXC.filter(c => c.sheet === sheet), e = editId ? list.find(c => c.id === editId) : null, vendor = ['OP List', 'Guard List', 'CSO List'].includes(sheet);
  const heads = (window.CX_HEADS || []).filter(h => !list.some(c => c.label === h && (!e || c.id !== e.id)));
  openModal((e ? 'Change column - ' : 'Add a column - ') + sheet, `
    ${list.length ? `<table class="qa" style="margin-bottom:10px"><tr><th style="text-align:left">Column</th><th style="text-align:left">Type</th><th style="text-align:left">Projects</th>${vendor ? '<th style="text-align:left">Typed by</th>' : ''}<th></th></tr>${list.map(c => `<tr><td><b>${esc(c.label)}</b></td><td>${esc((CX_TYPES.find(t => t[0] === c.type) || [])[1] || c.type)}${c.type === 'dropdown' ? `<div class="muted" style="font-size:12px">${esc(c.choices.join(', '))}</div>` : ''}</td><td>${c.project_code ? esc(c.project_code) : 'All'}</td>${vendor ? `<td>${c.who === 'pmrm' ? 'PM / RM' : 'Vendor Manager'}</td>` : ''}<td style="white-space:nowrap"><button class="btn ghost sm" onclick="cxOpen('${esc(sheet)}','${c.id}')">Change</button> <button class="btn ghost sm" onclick="cxRemove('${c.id}','${esc(sheet)}')">Remove</button></td></tr>`).join('')}</table>` : ''}
    <table class="qa"><tr><td>Column name</td><td><input id="cx_label" maxlength="60" value="${esc(e ? e.label : '')}" placeholder="e.g. Decline Reason"></td></tr>
      <tr><td>Type</td><td><select id="cx_type" onchange="$('#cx_ch_row').style.display=this.value==='dropdown'?'':'none'">${CX_TYPES.map(([v, l]) => `<option value="${v}" ${(e ? e.type : 'text') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>
      <tr id="cx_ch_row" style="${e && e.type === 'dropdown' ? '' : 'display:none'}"><td>Choices</td><td><textarea id="cx_choices" rows="4" placeholder="One per line">${esc(e ? e.choices.join('\n') : '')}</textarea></td></tr>
      <tr><td>For</td><td><select id="cx_proj"><option value="">All projects</option>${p ? `<option value="${esc(p.code)}" ${e && e.project_code === p.code ? 'selected' : ''}>Only ${esc(p.name || p.code)}</option>` : ''}${e && e.project_code && (!p || e.project_code !== p.code) ? `<option value="${esc(e.project_code)}" selected>Only ${esc(e.project_code)}</option>` : ''}</select></td></tr>
      <tr><td>Place after</td><td><select id="cx_after"><option value="">At the end</option>${heads.map(h => `<option ${e && e.after_label === h ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td></tr>
      ${vendor ? `<tr><td>Typed by</td><td><select id="cx_who"><option value="vm" ${!e || e.who !== 'pmrm' ? 'selected' : ''}>Vendor Manager (ZM / VM / VC), PM and RM see it</option><option value="pmrm" ${e && e.who === 'pmrm' ? 'selected' : ''}>PM / RM only (Vendor Manager sees it)</option></select></td></tr>` : ''}
    </table><p class="muted" style="font-size:12.5px">${vendor ? '' : 'Everyone who can edit this sheet can fill it. '}Super Admin and Admin always can. Removing a column hides it; what was typed stays saved.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Close</button><button class="btn or" onclick="cxSave('${esc(sheet)}','${e ? e.id : ''}')">${e ? 'Save' : 'Add column'}</button>`);
}
const cxSlug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'col';
async function cxSave(sheet, id) {
  if (!canCx()) return toast('Only a Super Admin or Admin adds columns.', true);
  const label = val('cx_label').trim(), type = val('cx_type'), choices = type === 'dropdown' ? [...new Set(val('cx_choices').split(/\n|,/).map(x => x.trim()).filter(Boolean))] : [];
  if (!label) return toast('Give the column a name.', true);
  if (type === 'dropdown' && !choices.length) return toast('Type the dropdown choices, one per line.', true);
  const proj = val('cx_proj') || null;
  if ((window.CX_HEADS || []).some(h => h.toLowerCase() === label.toLowerCase()) && !CXC.some(c => c.id === id && c.label.toLowerCase() === label.toLowerCase()))
    return toast(`${sheet} already has a column "${label}". Use another name.`, true);
  const rec = { sheet, table_name: CX_SHEETS[sheet], label, type, choices, project_code: proj, after_label: val('cx_after') || null, who: $('#cx_who') ? val('cx_who') : 'all', updated_at: new Date().toISOString() };
  const q = id ? sb.from('custom_columns').update(rec).eq('id', id) : sb.from('custom_columns').insert({ ...rec, key: 'cx_' + cxSlug(label) + '_' + Math.random().toString(36).slice(2, 5) });
  const { error } = await q; if (error) return toast('Not saved: ' + (/custom_columns/.test(error.message) && /exist/.test(error.message) ? 'run supabase/sql_038_custom_columns.sql first.' : error.message), true);
  await cxLoad(); closeModal(); toast(id ? 'Column changed.' : `Column "${label}" added.`); render();
}
async function cxRemove(id, sheet) {
  const c = CXC.find(x => x.id === id); if (!c || !confirm(`Remove the column "${c.label}" from ${sheet}? It is hidden from the sheet; what was typed stays saved in the database.`)) return;
  const { error } = await sb.from('custom_columns').update({ active: false, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return toast('Not removed: ' + error.message, true);
  await cxLoad(); closeModal(); toast('Column removed.'); render();
}
