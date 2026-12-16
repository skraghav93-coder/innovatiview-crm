/* =====================================================================
   [16] SHELL - icons, sidebar navigation, global search, Google sign-in
   App shell: icons, sidebar navigation, global search, Google sign-in.
   ===================================================================== */
const OK_DOMAINS=['innovatiview.in','innovatiview.com'];
const ico=(p,s=22)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const IC={home:'<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',projects:'<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',ops:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',employees:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.5a5 5 0 0 1 5.5 5"/>',masters:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',reports:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',vteam:'<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',vendors:'<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',dashboard:'<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>'};
Object.assign(IC,{
  pin:'<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
  guard:'<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  oplist:'<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  chat:'<path d="M4 5h16v11H9l-5 4z"/>',
  download:'<path d="M12 4v10M8 10l4 4 4-4M5 20h14"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  device:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.5a5 5 0 0 1 5.5 5"/>'
});
// sidebar label -> icon
const NAV_ICON={'CSO List':'ops','Call log':'ops','Project Dashboard':'dashboard','My day':'dashboard','Data health':'shield','Backups':'trash','Login history':'shield','Special logins':'shield','Recycle bin':'trash','Calling providers':'ops','Dashboard':'dashboard','Projects':'projects','Bio Center List':'pin','Frisking Center List':'shield','Guard List':'guard','OP List':'oplist','Vendor DB':'masters','ZM/VC DB':'globe','PM/RM/AM DB':'employees','Operator Calling':'ops','Mock Calling':'chat','TV Data Download Calling':'download','Exam day Calling':'calendar','Device master':'device','Employees':'employees','Vendors':'vendors','Reports':'reports','Settings':'settings'};
const navLbl=l=>l.replace(/^[^A-Za-z]+/,'');
function navHtml(items){
  const has=new Set(items.map(i=>i[0])), lbl=new Map(items.map(([k,l])=>[k,navLbl(l)])), OPS=['Operator Calling','Mock Calling','TV Data Download Calling','Exam day Calling','Device master'].filter(t=>tabOk(t,BIO_ONLY_TABS.includes(t)?'Biometric':svcNow()));   // Bio-only tabs stay in the menu; opening one switches to Biometric
  const G=[['Main',[['dashboard','Dashboard',"go('dashboard')",()=>S.view==='dashboard'],['projects','Projects',"go('projects')",()=>S.view==='projects'||S.view==='project']]],
   ['Operations',[...OPS.map(t=>['ops',t,`S.otab='${t}';${BIO_ONLY_TABS.includes(t)?"S.svc='Biometric';":''}go('ops')`,()=>S.view==='ops'&&(S.otab||OPS[0])===t]),['pdash','Project Dashboard',"go('pdash')",()=>S.view==='pdash'],['aicall','AI Calling',"go('aicall')",()=>S.view==='aicall']]],
   ['Process Excellence',[['pe','Process Excellence',"go('pe')",()=>S.view==='pe']]],   // [26.12]
   ['Vendor & Guard OP',[['olist','OP List',"go('olist')",()=>S.view==='olist'],['glist','Guard List',"go('glist')",()=>S.view==='glist'],['clist','CSO List',"go('clist')",()=>S.view==='clist'],['vteam','Bio Center List',"S.svc='Biometric';go('vteam')",()=>S.view==='vteam'&&(S.svc||'Biometric')==='Biometric'],['vteam','Frisking Center List',"S.svc='Frisking';go('vteam')",()=>S.view==='vteam'&&S.svc==='Frisking'],['masters','Vendor DB',"S.mt='vdb';go('masters')",()=>S.view==='masters'&&S.mt!=='zvc'&&S.mt!=='ppl'],['masters','ZM/VC DB',"S.mt='zvc';go('masters')",()=>S.view==='masters'&&S.mt==='zvc'],['masters','PM/RM/AM DB',"S.mt='ppl';go('masters')",()=>S.view==='masters'&&S.mt==='ppl']]],
   ['Others',['employees','vendors','reports','calllog','health','special','trash','backups','logins','access','attendance','calling','settings'].map(k=>[k,lbl.get(k)||k,`go('${k}')`,()=>S.view===k])]];
  S.go=S.go||{};
  $('#gx').innerHTML='<option value="">Select exam</option>'+(typeof projOpts==='function'?projOpts(S.pid):db.projects.map(p=>`<option value="${esc(p.code)}" ${p.code===S.pid?'selected':''}>${esc(p.exam||p.name)}</option>`).join(''));   // own projects first
  $('#nav').innerHTML=G.map(([g,en])=>{ const e=en.filter(x=>has.has(x[0])&&(!isSpecial()||spSheet(x[1])||!SHEETS.includes(x[1])));   // special logins: only their sheets
    if(!e.length) return ''; const open=S.go[g]===true;   // every group starts closed; a click on its heading opens / closes it
    return `<div class="grp ${open?'open':''}" onclick="S.go['${g}']=${open?'false':'true'};render()">${esc(g)}</div><div class="sub">${e.map(x=>`<a class="${x[3]()?'on':''}" ${x[3]()?'aria-current="page"':''} onclick="${x[2]}">${ico(IC[NAV_ICON[x[1]]]||IC.dashboard,18)}<span>${esc(x[1])}</span></a>`).join('')}</div>`; }).join('');
}

function gsearch(q){
  q=String(q||'').trim().toLowerCase(); if(!q) return;
  const p=db.projects.find(x=>[x.code,x.name,x.client].join(' ').toLowerCase().includes(q)); if(p) return go('project',p.code);
  for(const pr of db.projects){ for(const sv of pr.services){ if((sv==='CSO'&&csoFromBio(pr)?[]:((db.sheets[pr.code]||{})[sv]||[])).some(c=>String(c.code).toLowerCase()===q)){ S.svc=sv; go('vteam',pr.code); BF[0]=q; render(); return; } } }
  toast('No project or center found for "'+q+'".',true);
}
function enter(role,name){
  ROLE=role; S.pm='overview'; if(typeof loadVCStatus==='function') loadVCStatus();   /* [26.12] only Active / Inactive from the Vendor Google Sheet at sign-in; uploads keep everything else */ $('#uname').textContent=name; $('#urole').textContent=ROLE_LABEL[role]||role; $('#uav').textContent=(name||'?')[0].toUpperCase();
  $('#login').style.display='none'; $('#app').style.display='block'; document.documentElement.classList.remove('authing'); go(homeView(ROLE));
  if(typeof cxLoad==='function') cxLoad().then(()=>{ if(['ops','glist','olist','clist'].includes(S.view)) render(); });   // quick columns added by Super Admin / Admin
  if(typeof aiLoadProviders==='function') aiLoadProviders().then(()=>{ if(S.view==='ops') render(); });   // AI calling providers (names only), for the call buttons
  if(typeof liveStart==='function'&&!VIEW_AS){ liveStart(); netStat(); }   // (not during Login as: live updates come with the Super Admin's own access)   // [29] changes by others, offline status
  if(typeof loginAsBanner==='function') loginAsBanner();
  try{ if(!VIEW_AS&&!sessionStorage.getItem('ec_logged')){ sessionStorage.setItem('ec_logged','1'); sb.rpc('log_login',{p_device:deviceName()}).then(()=>{},()=>{}); } }catch(e){}   // [30] login history
  if(typeof prefsLoad==='function') prefsLoad();   // [30] saved views
  if(typeof alertsLoad==='function') alertsLoad();   // [30] bell
}
async function signInGoogle(){
  const {error}=await sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname,queryParams:{prompt:'select_account'}}});
  if(error) toast('Could not start Google sign-in: '+error.message,true);
}
async function logout(){
  try{ await SBX.flush(); }catch(e){} try{ sessionStorage.removeItem('ec_logged'); sessionStorage.removeItem('ec_view_as'); liveStop(); }catch(e){}
  await sb.auth.signOut(); location.reload();
}
function showLogin(){ document.documentElement.classList.remove('authing'); $('#app').style.display='none'; $('#login').style.display='grid'; }
/* Signing-in screen: the spinner and what is happening now */
function signingIn(step){ document.documentElement.classList.add('authing'); $('#login').style.display='grid'; const t=document.querySelector('.lwait small'); if(t) t.textContent=step; }
async function startSession(session){
  const asU=(typeof VIEW_AS!=='undefined'&&VIEW_AS&&VIEW_AS.id)?VIEW_AS:null;   // Login as: the person being viewed
  const email=asU?String(asU.email||'').toLowerCase():String(session.user.email||'').toLowerCase(); window.ME_EMAIL=email; window.ME_ID=asU?asU.id:session.user.id;
  signingIn('Checking your account');
  /* profile and special login are read together (one round trip instead of two) */
  const [{data:prof,error},spq]=await Promise.all([
    sb.from('profiles').select('name,role,active,employee_id,email').eq('id',asU?asU.id:session.user.id).maybeSingle(),
    sb.from('special_logins').select('name,title,perms,active').eq('email',email).maybeSingle().then(r=>r,e=>({error:e}))]);
  if(asU&&(error||!prof||!prof.active)){ loginAsExit(); return; }   // Login as stopped working (not a Super Admin any more, or the person is inactive)
  if(error||!prof||!prof.active){ await sb.auth.signOut(); showLogin(); return toast(error?('Could not read your profile: '+error.message):'Your account is not active. Ask an Admin to enable it.',true); }
  if(!ROLES.includes(prof.role)){ await sb.auth.signOut(); showLogin(); return toast('Your role ('+prof.role+') is not recognised. Ask a Super Admin to set it (run supabase/sql_001-010_base.sql (part 004)).',true); }
  if(prof.role==='Special'){   // special login: its sheets / columns / view or edit come from special_logins (supabase/015, special-logins.js)
    const {data:sp,error:se}=spq;
    if(se||!sp||sp.active===false){ await sb.auth.signOut(); showLogin(); return toast(se?('Could not read your special login: '+se.message):'Your special login is not active. Ask an Admin.',true); }
    setSpecial(sp);
  }
  /* the login check and the data load run side by side; the data is only used if the login is allowed */
  signingIn('Loading your projects');
  const [lg,so]=await Promise.all([sb.rpc('login_allowed'),sb.rpc('my_signout_after'),SBX.loadAll(prof.role)]);
  /* signed out everywhere by a Super Admin (Login history): a session started before that moment ends here */
  try{ const iat=JSON.parse(atob(String(session.access_token||'').split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).iat*1000, cut=so&&!so.error&&so.data?Date.parse(so.data):0;
    if(cut&&iat&&iat<cut){ db=SBX.empty(); await sb.auth.signOut(); showLogin(); return toast('You were signed out by an administrator. Please sign in again.',true); } }catch(e){}   // outside (non-Innovatiview) logins need an Active or Upcoming project or center
  if(!asU&&typeof gateCheck==='function'&&!(await gateCheck(session))) return;   // password login switched off / outside the office network (sql_047)
  if(!asU&&!lg.error&&lg.data===false){ db=SBX.empty(); await sb.auth.signOut(); showLogin(); return toast('You are not assigned to any active or upcoming project or center, so this login is not allowed yet. Ask an Admin or your Project Manager to assign you.',true); }
  if(typeof migrateOpc==='function') migrateOpc();
  MY_ID=String(prof.employee_id||(db.employees.find(e=>String(e.email||'').toLowerCase()===email)||{}).id||'');
  if(!asU&&prof.role==='Super Admin'&&!db.projects.length&&!localStorage.getItem(KEY+'_imported')){
    const o=SBX.legacy();
    if(o&&((o.projects||[]).length||(o.employees||[]).length)){
      const ok=confirm('This browser has older ExcellCore data ('+(o.projects||[]).length+' projects, '+(o.employees||[]).length+' employees). Import it into Supabase?');
      if(ok) SBX.adopt(o);
    }
    try{ localStorage.setItem(KEY+'_imported','1'); }catch(e){}
  }
  enter(prof.role,prof.name||email);
}
async function initAuth(){
  const q=new URLSearchParams(location.search+'&'+location.hash.slice(1)), em=q.get('error_description');
  if(em){ toast(/database error/i.test(em)?'Only Innovatiview accounts (innovatiview.in or innovatiview.com) can sign in.':em,true); history.replaceState(null,'',location.pathname); }
  const {data:{session}}=await sb.auth.getSession();
  if(session) await startSession(session); else showLogin();
}

