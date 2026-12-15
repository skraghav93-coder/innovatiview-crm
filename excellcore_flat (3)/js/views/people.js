/* [10] PEOPLE - Employees and Vendors screens */
/* [10.0] Search: Employees, Vendors, Vendor DB, ZM/VC DB and PM/RM/AM DB can be searched by name, employee ID, mobile number or email */
let PQ='', PQT=null;
function pqHit(vals){ const q=PQ.trim().toLowerCase(); if(!q) return true; const qd=q.replace(/\D/g,'');
  return vals.some(v=>{ const s=String(v??'').toLowerCase(); return s.includes(q)||(qd.length>=4&&qd.length===q.replace(/[\s+-]/g,'').length&&s.replace(/\D/g,'').includes(qd)); }); }
const pqBox=(ph,shown,total)=>`<div class="row" style="margin:6px 0 12px"><input type="search" id="pqbox" value="${esc(PQ)}" placeholder="${esc(ph||'Search by name, employee ID, mobile or email')}" oninput="pqSet(this.value)" style="width:340px;max-width:100%">${PQ.trim()&&total!==undefined?`<span class="muted">${shown} of ${total} match</span>`:''}</div>`;
function pqSet(v){ PQ=v; clearTimeout(PQT); PQT=setTimeout(()=>{ const b0=$('#pqbox'), at=b0?b0.selectionStart:null; render(); const b=$('#pqbox'); if(b){ b.focus(); try{ b.setSelectionRange(at,at); }catch(e){} } },250); }
const viewOnly=()=>canPeopleEdit()?'':'<p class="muted" style="margin:0 0 8px">View only: Super Admin and Admin make changes here.</p>';

/* [10.1] Employees */
function vEmployees(){
  const ed=canPeopleEdit(), all=db.employees, list=all.filter(e=>pqHit([e.id,e.name,e.contact,e.mobile,e.email,e.role]));
  return `<div class="ph"><div><h2>Employees</h2><p class="lead">Staff list. Search by name, employee ID, mobile number or email.</p></div>
  ${ed?`<div class="row"><button class="btn ghost" onclick="bulkModal('employees')">⬆ Bulk upload</button><button class="btn or" onclick="empModal()">+ Add employee</button></div>`:''}</div>
  <div class="card"><h3>Employee list (${all.length})</h3>${viewOnly()}${pqBox('Search by name, employee ID, mobile or email',list.length,all.length)}<div class="tw"><table><thead><tr><th>ID</th><th>Name</th><th>Role</th><th>Contact</th><th>Email</th><th>Status</th>${ed?'<th>Actions</th>':''}</tr></thead><tbody>${
    list.slice(0,500).map(e=>`<tr><td data-label="ID">${esc(e.id)}</td><td data-label="Name">${esc(e.name)}</td><td data-label="Role">${esc(e.role)}</td><td data-label="Contact">${callCell(e.contact||e.mobile||'','Call '+e.name)}</td><td data-label="Email">${esc(e.email||'')}</td><td data-label="Status"><span class="pill ${e.status==='Active'?'Active':'Completed'}">${esc(e.status||'Active')}</span></td>
    ${ed?`<td data-label="Actions"><button class="btn ghost sm" onclick="empModal('${esc(e.id)}')">Edit</button> <button class="btn ghost sm" onclick="delEmp('${esc(e.id)}')">Delete</button></td>`:''}</tr>`).join('')||`<tr><td colspan="${ed?7:6}" class="empty">${PQ.trim()?'No one matches the search.':'No employees yet.'}</td></tr>`}</tbody></table></div>${list.length>500?'<p class="muted">Showing the first 500. Search to narrow down.</p>':''}</div>`;
}
function empModal(id){
  if(!canPeopleEdit()) return toast('Only Super Admin and Admin can change employees.',true);
  const e = db.employees.find(x=>x.id===id) || {};
  openModal(id?'Edit employee':'Add employee', `<table class="qa">
    <tr><td>Name</td><td><input id="e_name" value="${esc(e.name||'')}"></td></tr>
    <tr><td>Role</td><td><select id="e_role"><option ${e.role==='Project Manager'?'selected':''}>Project Manager</option><option ${e.role==='Field Supervisor'?'selected':''}>Field Supervisor</option><option ${e.role==='Coordinator'?'selected':''}>Coordinator</option><option ${e.role==='RM'?'selected':''}>RM</option><option ${e.role==='AM'?'selected':''}>AM</option><option ${isSrAM(e.role)?'selected':''}>Sr AM</option></select></td></tr>
    <tr><td>Contact</td><td><input id="e_contact" value="${esc(e.contact||'')}" ${mobAttrs} placeholder="10 digit mobile"></td></tr>
    <tr><td>Email</td><td><input id="e_email" type="email" value="${esc(e.email||'')}"></td></tr>
    <tr><td>Status</td><td><select id="e_status"><option ${e.status==='Active'?'selected':''}>Active</option><option ${e.status==='Inactive'?'selected':''}>Inactive</option></select></td></tr></table>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="saveEmp('${esc(id||'')}')">Save employee</button>`);
}

const mob10=v=>String(v??'').replace(/\D/g,'').slice(-10);
/* One email address and one mobile number can belong to one person only, whatever the role. Returns the reason, or '' if free. */
function contactClash(rec,selfId){
  const em=String(rec.email||'').trim().toLowerCase(), mb=mob10(rec.contact||rec.mobile);
  for(const e of db.employees){ if(e.id===selfId) continue;
    if(em&&String(e.email||'').trim().toLowerCase()===em) return 'The email '+rec.email+' already belongs to '+e.name+' ('+e.role+'). An email can be used by one person only.';
    if(mb.length>=10&&mob10(e.contact||e.mobile)===mb) return 'The mobile number '+(rec.contact||rec.mobile)+' already belongs to '+e.name+' ('+e.role+'). A mobile number can be used by one person only.'; }
  return '';
}
function saveEmp(id){
  if(!canPeopleEdit()) return toast('Only Super Admin and Admin can change employees.',true);
  if(!val('e_name')) return toast('Employee name is required.', true);
  const rec = {
    id: id || nextEmpId(), 
    name:val('e_name'), 
    role:val('e_role'), 
    contact:val('e_contact'), 
    email:val('e_email'), 
    status:val('e_status')
  };
  
  if(rec.contact&&!mobileOk(rec.contact)) return toast(MOBILE_RULE,true); if(rec.contact) rec.contact=normMobile(rec.contact);
  const clash=contactClash(rec,id||null); if(clash) return toast(clash,true);
  const prevStatus=id?(db.employees.find(e=>e.id===id)||{}).status:'';
  if(id) db.employees[db.employees.findIndex(e=>e.id===id)] = rec; 
  else db.employees.push(rec);
  if(rec.status==='Inactive'&&prevStatus!=='Inactive') retireEmployee(rec.id);
  
  save(); 
  closeModal(); 
  toast('Employee saved'); 
  render();
}

/* Delete a person (Employees screen and PM / RM / AM DB): Super Admin and Admin. Done on the server in one step (supabase/sql_021-028_speed_calling.sql (part 027)):
   centers that had the person as RM / AM lose that link, a linked login is unlinked, the person leaves project PM lists, then the entry goes. */
async function delEmp(id){
  if(!canPeopleEdit()) return toast('Only Super Admin and Admin can delete employees.',true);
  const e=db.employees.find(x=>x.id===id)||{id};
  let use=null; try{ const r=await sb.rpc('employee_usage',{emp_id:id}); if(!r.error) use=r.data; }catch(x){}
  const parts=use?[use.rm_centers?use.rm_centers+' center(s) as RM':'',use.am_centers?use.am_centers+' center(s) as AM':'',use.projects?use.projects+' project(s) as PM':'',use.logins?use.logins+' login(s) linked':''].filter(Boolean):[];
  if(!confirm(`Delete ${e.name||id} (${id}${e.contact?', '+e.contact:''})?\n\n`+(parts.length?'Used on: '+parts.join(', ')+'.\nThose centers will have no RM / AM until someone is assigned again.\n\n':'')+'This cannot be undone.')) return;
  const {data,error}=await sb.rpc('delete_employee',{emp_id:id});
  if(error) return toast('Not deleted: '+(/function .*delete_employee/i.test(error.message)?'run supabase/sql_021-028_speed_calling.sql (part 027) first':error.message),true);
  /* the same change in this browser */
  Object.values(db.assign||{}).forEach(m=>Object.values(m||{}).forEach(a=>{ if(!a) return; if(a.rm===id){ delete a.rm; delete a.rmN; } if(a.am===id){ delete a.am; delete a.amId; } }));
  (db.projects||[]).forEach(p=>{ if(Array.isArray(p.pm)&&p.pm.map(String).includes(id)) p.pm=p.pm.filter(x=>String(x)!==id); Object.keys(p.pmBy||{}).forEach(sv=>{ if(Array.isArray(p.pmBy[sv])) p.pmBy[sv]=p.pmBy[sv].filter(x=>String(x)!==id); }); });   // otherwise saving would put the id back
  db.employees=db.employees.filter(x=>x.id!==id); DATA_REV++; save();
  toast(`${(data&&data.name)||id} deleted`+(data&&(data.rm_centers||data.am_centers)?` (removed from ${data.rm_centers+data.am_centers} center assignment(s))`:''));
  render();
}

/* [10.2] Vendors */
function vVendors(){
  const ed=canPeopleEdit(), all=db.vendors, list=all.filter(v=>pqHit([v.code,v.name,v.contact,v.zm,v.vc,v.email]));
  return `<div class="ph"><div><h2>Vendors</h2><p class="lead">Vendor directory and project links. Search by name, vendor code, mobile or email.</p></div>${ed?'<div class="row"><button class="btn or" onclick="vendorModal()">+ Add vendor</button></div>':''}</div>
  <div class="card">${viewOnly()}${pqBox('Search by name, vendor code, mobile or email',list.length,all.length)}<div class="tw"><table><thead><tr><th>Code</th><th>Name</th><th>Zone</th><th>ZM</th><th>VC</th><th>Contact</th>${ed?'<th>Actions</th>':''}</tr></thead><tbody>${
   list.map(v=>`<tr><td data-label="Code">${esc(v.code)}</td><td data-label="Name">${esc(v.name)}</td><td data-label="Zone">${esc(v.zone||'N/A')}</td><td data-label="ZM">${esc(v.zm||'N/A')}</td><td data-label="VC">${esc(v.vc||'N/A')}</td><td data-label="Contact">${esc(v.contact||'N/A')}</td>
   ${ed?`<td data-label="Actions"><button class="btn ghost sm" onclick="vendorModal('${esc(v.code)}')">Edit</button> <button class="btn ghost sm" onclick="delVendor('${esc(v.code)}')">Delete</button></td>`:''}</tr>`).join('')||`<tr><td colspan="${ed?7:6}" class="empty">${PQ.trim()?'No vendor matches the search.':'No vendors yet.'}</td></tr>`}</tbody></table></div></div>`;
}

function vendorModal(code){
  if(!canPeopleEdit()) return toast('Only Super Admin and Admin can change vendors.',true);
  const v = db.vendors.find(x=>x.code===code) || {};
  openModal(code?'Edit vendor':'Add vendor', `<table class="qa">
    <tr><td>Vendor Name</td><td><input id="v_name" value="${esc(v.name||'')}"></td></tr>
    <tr><td>Vendor Code</td><td><input id="v_code" value="${esc(v.code||'')}" ${code?'readonly':''}></td></tr>
    <tr><td>Zone</td><td><select id="v_zone"><option ${v.zone==='North'?'selected':''}>North</option><option ${v.zone==='South'?'selected':''}>South</option><option ${v.zone==='East'?'selected':''}>East</option><option ${v.zone==='West'?'selected':''}>West</option></select></td></tr>
    <tr><td>ZM Name</td><td><input id="v_zm" value="${esc(v.zm||'')}"></td></tr>
    <tr><td>VC Name</td><td><input id="v_vc" value="${esc(v.vc||'')}"></td></tr>
    <tr><td>Contact</td><td><input id="v_contact" value="${esc(v.contact||'')}"></td></tr></table>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="saveVendor('${esc(code||'')}')">Save vendor</button>`);
}

function saveVendor(old){
  if(!canPeopleEdit()) return toast('Only Super Admin and Admin can change vendors.',true);
  if(!val('v_name')) return toast('Vendor name is required.', true);
  const code = old || val('v_code') || 'V-'+String(db.vendors.length+1).padStart(3,'0');
  if(!old && db.vendors.some(v=>v.code===code)) return toast('This vendor code already exists.', true);
  
  const prev = db.vendors.find(v=>v.code===old) || {projects:[]};
  const rec = {...prev, code, name:val('v_name'), zone:val('v_zone'), contact:val('v_contact'), zm:val('v_zm'), vc:val('v_vc')};
  
  if(old) db.vendors[db.vendors.findIndex(v=>v.code===old)] = rec; 
  else db.vendors.push(rec);
  
  save(); 
  closeModal(); 
  toast('Vendor saved'); 
  render();
}

function delVendor(code){ 
  if(!canPeopleEdit()) return toast('Only Super Admin and Admin can change vendors.',true);
  if(!confirm('Delete this vendor?')) return; 
  db.vendors=db.vendors.filter(v=>v.code!==code); 
  save(); 
  toast('Vendor deleted'); 
  render(); 
}
