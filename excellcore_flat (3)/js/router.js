/* [06] ROUTER - navigation and render()
   06.1  Navigation entries */
const NAV = [
  ['dashboard',' Dashboard'],
  ['projects',' Projects'],
  ['employees',' Employees'],
  ['vendors',' Vendors'],
  ['masters','🗂 Master Data'],
  ['vteam','🏢 Vendor Team'],
  ['glist','Guard List'],
  ['olist','OP List'],
  ['clist','CSO List'],
  ['ops','📞 Operations'],
  ['reports',' Reports'],
  ['special','Special logins'],
  ['trash','Recycle bin'],
  ['calllog','Call log'],
  ['pdash','Project Dashboard'],
  ['calling','Calling providers'],
  ['health','Data health'],
  ['backups','Backups'],
  ['logins','Login history'],
  ['settings','️ Settings']
];

let S = {view:'dashboard', pid:null, svc:null, sec:'data'};
let ROLE = '';   // set at sign-in from profiles.role (see roles.js)

function go(view, pid, tab){ 
  if(!rolePerm(ROLE).views.includes(view)) return toast('Not allowed for your role.', true);
  if(view!==S.view||['masters'].includes(view)) PQ='';   // a fresh screen starts with an empty search
  if(view!=='project' || S.view!=='project' || S.pid!==pid){ 
    S.sec='data'; S.pm='overview'; 
  } 
  BF={}; BQ=''; BP=0; GF={}; GP=0; S.view=view; S.pid=pid||S.pid||null; if(tab) S.svc=tab; 
  $('#side').classList.remove('open'); 
  render(); 
  window.scrollTo(0,0); 
}

function render(){
  const cp=document.getElementById('cpop'); if(cp) cp.remove();   // the call popup belongs to the screen it was opened on
  const navItems = NAV.filter(n => rolePerm(ROLE).views.includes(n[0]));
  
  navHtml(navItems);
  
  const v = {
    dashboard:()=>isScoped()?vPMDashboard():ROLE==='Admin'?vMISDashboard():vDashboard(), 
    projects:vProjects, 
    project:vProject, 
    employees:vEmployees, 
    vendors:vVendors, 
    masters:vMasters, 
    vteam:vVTeam, 
    glist:vGlist, 
    olist:vOlist, 
    ops:vOps, 
    reports:vReports, 
    special:vSpecial,
    trash:vTrash,
    calling:vCalling,
    myday:vMyDay,
    health:vHealth,
    backups:vBackups,
    logins:vLogins,
    calllog:vCallLog,
    clist:vClist,
    pdash:vProjDash,
    settings:vSettings
  }[S.view];
  
  /* a project's calling sheets are read when it is first opened (supabase-sync.js [02.5]); until then nothing can be typed over them */
  if(S.pid){ try{ localStorage.setItem('ec_last_pid',S.pid); }catch(e){} }
  if(S.pid&&['ops','glist','olist','reports','health','project'].includes(S.view)&&typeof SBX!=='undefined'&&SBX.projReady&&!SBX.projReady(S.pid)&&getP(S.pid)){
    const want=S.pid, why=SBX.projError(want);
    $('#view').innerHTML=`<h2>${esc(projTitle(getP(want)))}</h2><div class="card">${why?`<p><b>The sheets of this project could not be read.</b></p><p class="muted">${esc(why)}</p><button class="btn or" onclick="SBX.retryProject(S.pid);render()">Try again</button>`:`<p>Loading this project's sheets...</p>`}</div>`;
    if(!why) SBX.loadProject(want).then(()=>{ if(S.pid===want) render(); });
    return; }
  const t0=performance.now(), html=v ? (S.view==='dashboard'?withTiles(v(),navItems):v()) : '<div class="empty">View not found</div>', t1=performance.now();
  const arch=S.pid&&['ops','glist','olist','vteam'].includes(S.view)&&(getP(S.pid)||{}).status==='Archived';   // archived project: read only
  $('#view').classList.toggle('ro',!!arch);
  $('#view').innerHTML = (arch?'<div class="card" style="border-left:4px solid var(--err)"><b>Archived project - read only.</b> Set its status back to Completed in the project to change anything.</div>':'')+html;
  enhanceTables($('#view'));
  if(typeof fieldCss==='function') fieldCss();   // [30.4] field view of Operator Calling on phones   // a filter on every table that has none of its own
  if(TIMING) timingReport(t0,t1,performance.now());
}
/* Stopwatch, only when the address ends with ?timing : after each screen, a message with where the time went */
const TIMING=/[?&]timing\b/.test(location.search);
function timingReport(t0,t1,t2){ const view=S.view, tab=S.view==='ops'?' / '+S.otab:S.view==='vteam'?' / '+S.svc:'';
  requestAnimationFrame(()=>setTimeout(()=>{ const t3=performance.now(), cells=document.querySelectorAll('#view td').length, cols=(document.querySelector('#view thead tr:last-child')||{children:[]}).children.length;
    toast(`Timing ${view}${tab}: total ${((t3-t0)/1000).toFixed(2)} s = preparing data ${((t1-t0)/1000).toFixed(2)} s + building page ${((t2-t1)/1000).toFixed(2)} s + browser drawing ${((t3-t2)/1000).toFixed(2)} s (${cols} columns, ${cells} cells, ${(db.projects||[]).length} projects)`); },0)); }
