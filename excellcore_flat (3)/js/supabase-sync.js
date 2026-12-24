/* =====================================================================
   [05] SUPABASE SYNC - connection, load everything, save changes (upsert / delete) table by table
   ===================================================================== */
/* [05.0] Login as (Super Admin, Settings): the chosen person's id goes with every database request (x-view-as); the database answers
   as that person only when the real user is a Super Admin (supabase/sql_029-034_param_loginas_zmvc.sql (part 031)). Kept for this browser tab only. */
const VIEW_AS=(()=>{ try{ return JSON.parse(sessionStorage.getItem('ec_view_as')||'null'); }catch(e){ return null; } })();
const sb=supabase.createClient(SB_URL,SB_KEY,{global:{fetch:(u,o={})=>{ if(VIEW_AS&&VIEW_AS.id&&/\/rest\/v1\//.test(String(u&&u.url||u))){ const h=new Headers(o.headers||{}); h.set('x-view-as',VIEW_AS.id); o={...o,headers:h}; } return fetch(u,o); }}});
const SBX=(()=>{
  const SEP='\u0001', ISO=/^\d{4}-\d{2}-\d{2}$/;
  const dt=v=>ISO.test(String(v||''))?String(v):null, nz=v=>(v===undefined||v===null||v==='')?null:v, arr=v=>Array.isArray(v)?v:[];
  const clean=o=>{ Object.keys(o).forEach(k=>{ if(o[k]===''||o[k]==null) delete o[k]; }); return o; };
  const empty=()=>({projects:[],sheets:{},layout:{},teams:{},assign:{},assignRm:{},vendors:[],employees:[],assignments:[],zones:{North:[],South:[],East:[],West:[]},opc:{},calls:{},vcm:[],zml:[],vcl:[],vco:[]});
  const pset=()=>new Set(db.projects.map(p=>p.code));
  const splitK=k=>{ const p=String(k).split('|'); return p.length>=3?{project_code:p[0],service:p[1],sheet:p.slice(2).join('|')}:{project_code:'_',service:'_',sheet:String(k)}; };
  const joinK=r=>(r.project_code==='_'&&r.service==='_')?r.sheet:r.project_code+'|'+r.service+'|'+r.sheet;

  /* One entry per Supabase table: to() builds rows from db, from() rebuilds db from rows. */
  const SPECS=[
   {t:'projects',pk:['code'],ord:['created_at','code'],
    to:()=>db.projects.filter(p=>p&&p.code).map(p=>({code:String(p.code),name:nz(p.name||p.exam),client:nz(p.client),exam:nz(p.exam),start_date:dt(p.start||p.date),end_date:dt(p.end),services:arr(p.services).map(String),
      status:['Upcoming','Active','Completed','Postponed','Cancelled'].includes(p.status)?p.status:'Upcoming',details:p,pm_ids:arr(p.pm).map(String)})),
    from:rows=>{ db.projects=rows.map(r=>({...clean({name:r.name,client:r.client,exam:r.exam,date:r.start_date,end:r.end_date}),services:arr(r.services),status:r.status,pm:arr(r.pm_ids),...(r.details||{}),code:r.code})); }},
   {t:'employees',pk:['id'],ord:['id'],
    to:()=>db.employees.filter(e=>e&&e.id).map(e=>({id:String(e.id),name:e.name||'',role:nz(e.role),contact:nz(e.contact||e.mobile),email:nz(e.email),status:e.status||'Active',doj:dt(e.doj),
      aadhar_last4:e.aadharMask?String(e.aadharMask).slice(-4):null,vendor_code:nz(e.vendor),photo_link:nz(e.photo),extra:e})),
    from:rows=>{ db.employees=rows.map(r=>({...clean({name:r.name,role:r.role,contact:r.contact,email:r.email,status:r.status,doj:r.doj,vendor:r.vendor_code,photo:r.photo_link}),...(r.extra||{}),id:r.id})); }},
   {t:'vendors',pk:['code'],ord:['code'],
    to:()=>db.vendors.filter(v=>v&&v.code).map(v=>({code:String(v.code),name:v.name||'',zone:nz(v.zone),zm:nz(v.zm),vc:nz(v.vc),contact:nz(v.contact),extra:v})),
    from:rows=>{ db.vendors=rows.map(r=>({...clean({name:r.name,zone:r.zone,zm:r.zm,vc:r.vc,contact:r.contact}),projects:[],...(r.extra||{}),code:r.code})); }},
   {t:'project_vendors',pk:['project_code','vendor_code'],ord:['project_code','vendor_code'],cascade:true,
    to:()=>{ const ps=pset(), out=[]; db.vendors.forEach(v=>{ if(v&&v.code) arr(v.projects).forEach(c=>{ if(ps.has(c)) out.push({project_code:String(c),vendor_code:String(v.code)}); }); }); return out; },
    from:rows=>{ const m=new Map(db.vendors.map(v=>[v.code,v])); m.forEach(v=>{ v.projects=[]; }); rows.forEach(r=>{ const v=m.get(r.vendor_code); if(v) v.projects.push(r.project_code); }); }},
   {t:'vc_master',pk:['code'],ord:['code'],
    to:()=>arr(db.vcm).filter(v=>v&&v.code).map(v=>({code:String(v.code),holder_name:nz(v.holder),gst_no:nz(v.gst),vendor_name:nz(v.vname),zm:nz(v.zm),vm:nz(v.vm),service:nz(v.service),status:v.status||'Active',email:nz(v.email),extra:v})),
    from:rows=>{ db.vcm=rows.map(r=>({...clean({holder:r.holder_name,gst:r.gst_no,vname:r.vendor_name,zm:r.zm,vm:r.vm,service:r.service,status:r.status,email:r.email}),...(r.extra||{}),code:r.code})); }},
   {t:'zm_state',pk:['state','zm_name'],ord:['state','zm_name'],
    to:()=>arr(db.zml).filter(r=>r&&r.state&&r.zm).map(r=>({state:String(r.state),zm_name:String(r.zm),zm_mobile:nz(r.mobile),zm_email:nz(r.email),status:r.status||'Active'})),   // [033] mobile + email: ZM login
    from:rows=>{ db.zml=rows.map(r=>({state:r.state,zm:r.zm_name,mobile:r.zm_mobile||'',email:r.zm_email||'',status:r.status})); }},
   {t:'vc_state',pk:['state','vc_code'],ord:['state','vc_code'],
    to:()=>arr(db.vcl).filter(r=>r&&r.state&&r.vc).map(r=>({state:String(r.state),vc_code:String(r.vc),status:r.status||'Active'})),
    from:rows=>{ db.vcl=rows.map(r=>({state:r.state,vc:r.vc_code,status:r.status})); }},
   {t:'centers',pk:['project_code','service','center_code'],ord:['id'],cascade:true,
    to:()=>{ const ps=pset(), out=[]; Object.keys(db.sheets||{}).forEach(pc=>{ if(!ps.has(pc)) return; Object.keys(db.sheets[pc]||{}).forEach(sv=>arr(db.sheets[pc][sv]).forEach(c=>{
        if(!c||c.code===undefined||c.code===null||c.code==='') return;
        out.push({project_code:pc,service:sv,center_code:String(c.code),client_code:nz(c.client),state:nz(c.state),city:nz(c.city),name:nz(c.name),address:nz(c.addr),
          shift_candidates:arr(c.cd).flat(2).map(x=>parseInt(x,10)||0),vc_code:nz(c.vc),zm:nz(c.zm),city_head:nz(c.ch),extra:c}); })); }); return out; },
    from:rows=>{ db.sheets={}; rows.forEach(r=>{ const o=(db.sheets[r.project_code]=db.sheets[r.project_code]||{});
        (o[r.service]=o[r.service]||[]).push({...clean({client:r.client_code,state:r.state,city:r.city,name:r.name,addr:r.address,vc:r.vc_code,zm:r.zm,ch:r.city_head}),...(r.extra||{}),code:r.center_code}); }); }},
   /* RM / AM per service (022): db.assign is keyed "project|service", then center code */
   {t:'center_assignments',pk:['project_code','service','center_code'],ord:['project_code','service','center_code'],
    to:()=>{ const out=[]; Object.keys(db.assign||{}).forEach(ak=>{ const i=ak.lastIndexOf('|'); if(i<0) return; const pc=ak.slice(0,i), sv=ak.slice(i+1); Object.keys(db.assign[ak]||{}).forEach(cc=>{ const a=db.assign[ak][cc]; if(!a||!Object.keys(a).length) return;
        out.push({project_code:pc,service:sv,center_code:String(cc),rm_id:nz(a.rm),am_id:nz(a.am),rm_name:a.rmN===undefined?null:String(a.rmN),am_code:nz(a.amId),ach:nz(a.ach),csup:nz(a.csup),dr:nz(a.dr),extra:a}); }); }); return out; },
    from:rows=>{ db.assign={}; rows.forEach(r=>{ const ak=r.project_code+'|'+(r.service||'Biometric'), o=(db.assign[ak]=db.assign[ak]||{}); const d=clean({rm:r.rm_id,am:r.am_id,amId:r.am_code,ach:r.ach,csup:r.csup,dr:r.dr}); if(r.rm_name!==null&&r.rm_name!==undefined) d.rmN=r.rm_name; o[r.center_code]={...d,...(r.extra||{})}; }); }},
   {t:'calling_log',rt:'calling_log_latest',pk:['project_code','center_code'],ord:['id'],append:true,   // read: only the latest status per center (035)
    to:()=>{ const out=[]; Object.keys(db.calls||{}).forEach(pc=>Object.keys(db.calls[pc]||{}).forEach(cc=>{ const s=db.calls[pc][cc]; if(s) out.push({project_code:pc,center_code:String(cc),status:String(s)}); })); return out; },
    from:rows=>{ db.calls={}; rows.forEach(r=>{ (db.calls[r.project_code]=db.calls[r.project_code]||{})[r.center_code]=r.status; }); }},
   ...sheetSpecs({splitK,pset}),   // one table per calling sheet (see sheet-tables.js)
   {t:'vc_coordinators',pk:['state','city'],ord:['state','city'],   // [019] Vendor Coordinator by location
    to:()=>arr(db.vco).filter(r=>r&&r.state&&r.name).map(r=>({state:String(r.state),city:String(r.city||''),coordinator_name:String(r.name),mobile:nz(r.mobile),vc_email:nz(r.email),status:r.status||'Active'})),   // [033] email: VC login
    from:rows=>{ db.vco=rows.map(r=>({state:r.state,city:r.city||'',name:r.coordinator_name,mobile:r.mobile||'',email:r.vc_email||'',status:r.status})); }},
   {t:'app_blobs',pk:['key'],ord:['key'],
    to:()=>['layout','teams'].map(k=>({key:k,data:db[k]||{}})),
    from:rows=>{ rows.forEach(r=>{ if(r.key==='layout'||r.key==='teams') db[r.key]=r.data||{}; }); }}
  ];

  /* What each role may read / write; mirrors the RLS policies in Supabase. */
  const ALL=SPECS.map(s=>s.t);
  const WARN=['projects','employees','vendors','centers','center_assignments','calling_log',...SHEET_T];
  let role='Operations', SNAP={}, LOADED={}, timer=null, retry=null, busy=false, again=false, pending=false, lastErr='', lastErrAt=0; const warned=new Set();
  const keyOf=(s,r)=>s.pk.map(c=>r[c]).join(SEP);
  const toMap=s=>{ const m=new Map(); s.to().forEach(r=>m.set(keyOf(s,r),JSON.stringify(r))); return m; };
  const stat=(t,bad)=>{ const e=document.getElementById('syncst'); if(e){ e.textContent=t; e.style.color=bad?'var(--err)':'var(--muted)'; } };
  const canR=t=>true /* the database filters rows per role */, canW=t=>rolePerm(role).w.includes(t);

  /* A table is read in pages of 1,000 rows, 6 pages at a time, until a page comes back short. (No row count is asked for:
     counting every row of a big sheet table under the access rules can hit the database time limit.) */
  async function fetchAll(s,flt){
    let src=s.rt||s.t;   // rt: a lighter view to read from (calling_log_latest), else the table itself
    const size=1000, page=from=>{ let q=sb.from(src).select('*'); if(flt) q=flt(q); s.ord.forEach(c=>{ q=q.order(c,{ascending:true}); }); return q.range(from,from+size-1); };
    /* the first page alone: most tables are one page for most people, so 5 empty requests (each still checked row by row
       under the access rules) are saved; only a full first page brings the rest, 6 pages at a time */
    let first=await page(0);
    if(first.error&&s.rt&&/does not exist|schema cache|relation/i.test(first.error.message||'')){ src=s.t; first=await page(0); }   // view not created yet (035 not run)
    if(first.error) throw first.error;
    let all=first.data||[]; if(all.length<size) return all;
    for(let from=size,n=2;;from+=size*n,n=Math.min(6,n+2)){   // then 2, 4, 6, 6 ... pages at a time (fewer empty pages at the end)
      const got=await Promise.all(Array.from({length:n},(_,i)=>page(from+i*size)));
      for(const g of got){ if(g.error) throw g.error; all=all.concat(g.data||[]); if(!g.data||g.data.length<size) return all; }
    }
  }
  /* [02.5] The calling sheets (the biggest tables) are read project by project: at sign-in only the project last opened,
     then the other live projects in the background. Archived projects are read only when they are opened. */
  const LAZY=new Set(SHEET_T);
  const PL={ready:new Set(), loading:new Map(), queue:[], failed:new Map()};   // failed: project -> why
  const lastPid=()=>{ try{ return localStorage.getItem('ec_last_pid')||''; }catch(e){ return ''; } };
  async function loadProject(pc){
    if(PL.ready.has(pc)) return true; if(PL.loading.has(pc)) return PL.loading.get(pc);
    const job=(async()=>{
      const specs=SPECS.filter(s=>LAZY.has(s.t)&&LOADED[s.t]);
      const one=s=>fetchAll(s,q=>q.eq('project_id',pc)).then(rows=>({s,rows}),err=>({s,err}));
      let res=[]; for(let i=0;i<specs.length;i+=2) res=res.concat(await Promise.all(specs.slice(i,i+2).map(one)));   // two tables at a time: the database is not flooded
      if(res.some(x=>x.err)){ const r2=await Promise.all(res.filter(x=>x.err).map(x=>one(x.s))); res=res.map(x=>x.err?(r2.find(y=>y.s===x.s)||x):x); }   // a table that failed is tried once more
      const bad=res.filter(x=>x.err); if(bad.length){ PL.failed.set(pc,bad.map(x=>x.s.t.replace(/_/g,' ')+': '+(x.err.message||x.err)).join('; ')); return false; }
      for(const {s,rows} of res){   // added 800 rows at a time, letting the page breathe in between (no long freeze while working)
        for(let i=0;i<rows.length;i+=800){ s.from(rows.slice(i,i+800),true); if(rows.length>800) await new Promise(r=>setTimeout(r,0)); }
        s.to(pc).forEach(r=>{ SNAP[s.t].set(keyOf(s,r),JSON.stringify(r)); }); }   // merged in; the snapshot of this project only
      PL.ready.add(pc); PL.failed.delete(pc); DATA_REV++; if(typeof migrateOpc==='function') migrateOpc();   // old row keys of this project brought up to date
      return true; })();
    PL.loading.set(pc,job); let ok=false; try{ ok=await job; }catch(e){ PL.failed.set(pc,String(e.message||e)); } PL.loading.delete(pc); return ok;
  }
  let BG_ONLY=null;   // PM / RM / AM: only their own projects load in the background (they can see all; the rest load when opened)
  async function background(){
    if(['Project Manager','RM','AM'].includes(role)){ try{ const {data,error}=await sb.rpc('ec_my_projects'); if(!error&&Array.isArray(data)) BG_ONLY=new Set(data.map(x=>typeof x==='string'?x:Object.values(x||{})[0])); }catch(e){} }
    const order=db.projects.filter(p=>p.status!=='Archived'&&!PL.ready.has(p.code)&&(!BG_ONLY||BG_ONLY.has(p.code))).sort((a,b)=>(['Active','Upcoming'].indexOf(a.status)<0)-(['Active','Upcoming'].indexOf(b.status)<0)).map(p=>p.code);
    for(const pc of order){ await loadProject(pc); await new Promise(r=>setTimeout(r,50)); }
    const back=await outboxRestore(); if(back){ DATA_REV++; toast(back+' change(s) from your last visit had not reached the database. They were put back and are being saved now.'); setTimeout(soon,300); }
    if(typeof render==='function') render();
  }
  async function loadAll(r){
    const T0=performance.now(); DATA_REV++;
    role=r; db=empty(); SNAP={}; LOADED={}; warned.clear(); PL.ready.clear(); PL.loading.clear(); PL.failed.clear();
    const one=s=>(LAZY.has(s.t)?Promise.resolve([]):fetchAll(s)).then(rows=>({s,rows}),err=>({s,err}));
    let res=await Promise.all(SPECS.filter(s=>canR(s.t)).map(one));
    const again=res.filter(x=>x.err).map(x=>x.s);   // a table that failed is tried once more before giving up
    if(again.length){ const r2=await Promise.all(again.map(one)); res=res.map(x=>x.err?(r2.find(y=>y.s===x.s)||x):x); }
    const failed=[];
    SPECS.forEach(s=>{ const x=res.find(y=>y.s===s); if(!x) return; if(x.err){ failed.push(s.t+': '+(x.err.message||x.err)); return; } s.from(x.rows); LOADED[s.t]=true; });
    /* [47] status from the exam dates: saved by Super Admin / Admin (changed after the snapshot), only shown for the others */
    const autoSt=()=>{ if(typeof projAuto==='function') db.projects.forEach(p=>{ const a=projAuto(p); if(a&&a!==p.status) p.status=a; }); };
    const saveSt=typeof canCreateProjects==='function'&&canCreateProjects(); if(!saveSt) autoSt();
    SPECS.forEach(s=>{ if(LOADED[s.t]) SNAP[s.t]=toMap(s); });
    if(saveSt){ const before=db.projects.map(p=>p.status).join(); autoSt(); if(db.projects.map(p=>p.status).join()!==before) setTimeout(()=>{ if(typeof save==='function') save(); },1500); }
    if(typeof projOrder==='function') db.projects.sort(projOrder);
    FAILED=failed.map(f=>f.split(':')[0]);
    Object.keys(REJ).forEach(t=>delete REJ[t]);
    /* the project the user works on is read first, but sign-in no longer waits for it (its big calling sheets took most of the
       sign-in time): the screen opens at once and shows "Loading project..." until that project is in, then fills in by itself */
    const first=lastPid(); if(first&&db.projects.some(p=>p.code===first)){ const t1=performance.now(); loadProject(first).then(()=>{ console.info('[ExcellCore] project '+first+' loaded in '+Math.round(performance.now()-t1)+' ms'); DATA_REV++; if(typeof render==='function'&&S.pid===first) render(); }); }
    console.info('[ExcellCore] sign-in data loaded in '+Math.round(performance.now()-T0)+' ms');
    if(!failed.length) setTimeout(background,0);
    if(failed.length){ toast('Could not load: '+failed.join('; ')+'. Changes there cannot be saved until the page is refreshed.',true); stat('Not loaded: '+FAILED.join(', ')+' - refresh',true); }
    return failed.length===0;
  }
  function problem(msg){ const now=Date.now(); if(msg!==lastErr||now-lastErrAt>15000){ lastErr=msg; lastErrAt=now; toast('Not saved: '+msg,true); } stat('Not saved, retrying',true); clearTimeout(retry); retry=setTimeout(flush,15000); }

  const serverCols=t=>{ if(typeof AI_COLS==='undefined') return []; const sh=Object.keys(SHEET_TABLES).find(k=>SHEET_TABLES[k].table===t); return sh?(AI_COLS[sh]||[]).map(k=>SHEET_TABLES[sh].cols[k]).filter(Boolean):[]; };
  /* [02.3] Sending rows. A batch the database refuses is split in halves until the refused rows are found: every other row is saved,
     and each refused row is kept aside with the reason (REJ) - shown under "Not saved", kept in this browser (OUTBOX) and sent again
     after it is changed or when Retry is pressed. A network failure or the server being busy is retried as a whole. */
  const REJ={};   // table -> Map(key -> {j, row, msg})
  const netErr=e=>{ const m=String((e&&(e.message||e))||''); return /Failed to fetch|NetworkError|Load failed|network|fetch|502|503|504|timeout|57014|canceling statement/i.test(m)||(e&&e.code==='57014'); };
  const plainErr=e=>{ const m=String((e&&(e.message||e))||'');
    if(/row-level security|42501|permission denied/i.test(m)) return 'not allowed for your login (center or project outside your RM / AM / PM scope, or a column your role cannot edit)';
    if(/only .* can|cannot edit|not allowed/i.test(m)) return m;
    if(/violates check constraint/i.test(m)) return 'a value is not allowed here ('+m.replace(/.*constraint "?([^"]+)"?.*/,'$1')+')';
    if(/foreign key/i.test(m)) return 'its project or center no longer exists';
    return m; };
  async function sendRows(s,ch){
    const rows=ch.map(x=>x[1]); let error=null;
    try{ ({error}=await (s.append?sb.from(s.t).insert(rows):sb.from(s.t).upsert(rows,{onConflict:s.pk.join(',')}))); }catch(e){ error=e; }
    if(!error){ ch.forEach(x=>{ SNAP[s.t].set(x[0],x[2]); if(REJ[s.t]) REJ[s.t].delete(x[0]); }); return; }
    if(netErr(error)&&ch.length<=25) throw error;   // nothing wrong with the rows themselves: try again later
    if(ch.length>1){ const h=Math.ceil(ch.length/2); let first=null; for(const part of [ch.slice(0,h),ch.slice(h)]){ try{ await sendRows(s,part); }catch(e){ first=first||e; } } if(first) throw first; return; }
    const x=ch[0]; (REJ[s.t]=REJ[s.t]||new Map()).set(x[0],{j:x[2],row:x[1],msg:plainErr(error)});
  }
  const rejCount=()=>Object.values(REJ).reduce((n,m)=>n+m.size,0);
  let UNSAVED=[];   // rows of the last pass that the database does not hold yet (kept in the outbox)
  async function pass(){
    const plan=[], errs=[];
    for(const s of SPECS){ if(!LOADED[s.t]) continue;
      const cur=new Map(); s.to().forEach(r=>cur.set(keyOf(s,r),r)); const snap=SNAP[s.t], up=[], del=[];
      cur.forEach((r,k)=>{ const j=JSON.stringify(r), o=snap.get(k); if(o===j) return; const rj=REJ[s.t]&&REJ[s.t].get(k); if(rj&&rj.j===j&&!RETRY) return;   // refused before and not changed since
        let send=r; if(o&&!s.append){ try{ const old=JSON.parse(o); Object.keys(old).forEach(c=>{ if(!(c in r)){ if(send===r) send={...r}; send[c]=null; } });   // a value that was cleared is saved as empty
          /* AI result columns are filled by the provider's webhook: send them only when they were changed here (Admin bulk upload),
             never an older copy over a newer result */
          serverCols(s.t).forEach(c=>{ if(c in send&&JSON.stringify(send[c]??null)===JSON.stringify(old[c]??null)){ if(send===r) send={...r}; delete send[c]; } }); }catch(e){} }
        up.push([k,send,j]); });
      if(!s.append) snap.forEach((j,k)=>{ if(!cur.has(k)) del.push(k); });
      if(!up.length&&!del.length) continue;
      if(!canW(s.t)){ if(WARN.includes(s.t)&&!warned.has(s.t)){ warned.add(s.t); toast('Your role ('+role+') cannot save changes to '+s.t.replace(/_/g,' ')+'. They will not be kept.',true); } continue; }
      plan.push({s,up,del}); }
    for(const p of plan){ const s=p.s;
      /* rows are sent in groups that have the same columns: in one request every row must carry every column, or the missing ones become empty */
      const groups=new Map(); p.up.forEach(x=>{ const sig=Object.keys(x[1]).sort().join(','); if(!groups.has(sig)) groups.set(sig,[]); groups.get(sig).push(x); });
      for(const list of groups.values()) for(let i=0;i<list.length;i+=200){
        try{ await sendRows(s,list.slice(i,i+200)); }
        catch(e){ errs.push(s.t+': '+(e.message||e)); } } }
    UNSAVED=[]; plan.forEach(p=>{ if(p.s.append) return; p.up.forEach(x=>{ if(SNAP[p.s.t].get(x[0])!==x[2]) UNSAVED.push({t:p.s.t,k:x[0],row:x[1],msg:(REJ[p.s.t]&&REJ[p.s.t].get(x[0])||{}).msg||''}); }); });
    Object.keys(REJ).forEach(t=>REJ[t].forEach((v,k)=>{ if(!UNSAVED.some(u=>u.t===t&&u.k===k)) UNSAVED.push({t,k,row:v.row,msg:v.msg}); }));
    const gone=new Set(((plan.find(p=>p.s.t==='projects')||{}).del)||[]);
    for(const p of plan.slice().reverse()){ const s=p.s; let del=p.del; if(!del.length) continue;
      if(s.cascade){ const pj=k=>{ try{ const r=JSON.parse(SNAP[s.t].get(k)); return r.project_id||r.project_code||k.split(SEP)[0]; }catch(e){ return k.split(SEP)[0]; } };   // the project a row belongs to
        const viaProject=new Set(del.filter(k=>gone.has(pj(k)))); viaProject.forEach(k=>SNAP[s.t].delete(k)); del=del.filter(k=>!viaProject.has(k)); }   // the database deletes them with their project (one Recycle bin entry)
      const g=new Map(); del.forEach(k=>{ const a=k.split(SEP), last=a.pop(), pre=a.join(SEP); if(!g.has(pre)) g.set(pre,{a,l:[]}); g.get(pre).l.push(last); });
      try{ for(const {a,l} of g.values()) for(let i=0;i<l.length;i+=200){ const part=l.slice(i,i+200); let q=sb.from(s.t).delete(); a.forEach((v,j)=>{ q=q.eq(s.pk[j],v); }); q=q.in(s.pk[a.length],part); const {error}=await q; if(error) throw error; part.forEach(v=>SNAP[s.t].delete(a.concat([v]).join(SEP))); } }
      catch(e){ errs.push(s.t+': '+(e.message||e)); } }
    return errs;
  }
  let RETRY=false;
  async function flush(){
    if(busy){ again=true; return; }
    if(PL.loading.size){ clearTimeout(timer); timer=setTimeout(flush,500); return; }   // a project is being read in: save right after
    busy=true; let errs=[];
    try{ stat('Saving...'); do{ again=false; errs=await pass(); }while(again&&!errs.length); }catch(e){ errs=[String(e.message||e)]; }
    busy=false; pending=false; RETRY=false;
    await outboxWrite();
    const nr=rejCount();
    if(errs.length) problem(errs[0]);
    else if(nr){ stat(nr+' change(s) NOT saved - click',true); if(nr!==lastRej){ lastRej=nr; toast(nr+' row(s) were not saved: '+firstRej()+'. Click the red status at the top for the list.',true); } }
    else{ lastRej=0; stat('Saved'); }
  }
  let lastRej=0;
  const firstRej=()=>{ for(const m of Object.values(REJ)) for(const v of m.values()) return v.msg; return ''; };

  /* [02.4] OUTBOX: rows changed here that the database does not hold yet (still saving, offline, or refused) are kept in this browser
     (IndexedDB), so a refresh, a closed tab or a crash does not lose them. After the next sign-in they are put back and sent again. */
  const OBX={db:null};
  const idb=()=>OBX.db||(OBX.db=new Promise((ok,no)=>{ try{ const r=indexedDB.open('excellcore',1); r.onupgradeneeded=()=>r.result.createObjectStore('outbox'); r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error); }catch(e){ no(e); } }));
  const obKey=()=>'u2:'+(window.ME_EMAIL||'')+'|'+role;   // u2: rows kept by earlier versions are not put back
  async function outboxRows(){ return UNSAVED.slice(); }   // worked out by the save pass itself, so nothing is recalculated here
  async function outboxWrite(){ try{ const rows=await outboxRows(), d=await idb(); await new Promise(ok=>{ const tx=d.transaction('outbox','readwrite'); if(rows.length) tx.objectStore('outbox').put({at:Date.now(),rows},obKey()); else tx.objectStore('outbox').delete(obKey()); tx.oncomplete=ok; tx.onerror=ok; }); OBX.n=rows.length; }catch(e){} }
  async function outboxRead(){ try{ const d=await idb(); return await new Promise(ok=>{ const r=d.transaction('outbox').objectStore('outbox').get(obKey()); r.onsuccess=()=>ok(r.result||null); r.onerror=()=>ok(null); }); }catch(e){ return null; } }
  async function outboxRestore(){
    const ob=await outboxRead(); if(!ob||!ob.rows||!ob.rows.length) return 0;
    if(Date.now()-ob.at>24*3600e3){ await outboxWrite(); return 0; }   // older than a day: not trusted any more
    let n=0;
    /* SAFE PUT-BACK: a kept row only ADDS the values it has to what the database holds now. It never removes or empties a value,
       so an old or partial kept row can never wipe names, numbers or statuses (it did before: a partial row replaced the whole row). */
    const fill=(cur,old)=>{ const m={...(cur||{})}; Object.keys(old||{}).forEach(c=>{ const v=old[c]; if(v===null||v===undefined||v==='') return;
      if(c==='extra'&&typeof v==='object'){ m.extra={...(m.extra||{})}; Object.keys(v).forEach(x=>{ if(v[x]!==null&&v[x]!==undefined&&v[x]!=='') m.extra[x]=v[x]; }); } else m[c]=v; }); return m; };
    for(const s of SPECS){ if(!LOADED[s.t]||s.append) continue; const mine=ob.rows.filter(x=>x.t===s.t); if(!mine.length) continue;
      const lazy=LAZY.has(s.t), pcs=lazy?new Set(mine.map(x=>x.row&&x.row.project_id).filter(Boolean)):null;
      if(lazy&&[...pcs].some(pc=>!PL.ready.has(pc))) continue;   // only into projects that are fully read in
      const by=new Map(); s.to(lazy?pcs:undefined).forEach(r=>by.set(keyOf(s,r),r)); const put=[];
      mine.forEach(x=>{ const m=fill(by.get(x.k),x.row); if(JSON.stringify(m)!==JSON.stringify(by.get(x.k))){ by.set(x.k,m); put.push(m); n++; } });
      try{ if(lazy) s.from(put,true); else if(put.length) s.from([...by.values()]); }catch(e){ console.warn('outbox restore '+s.t,e); } }
    return n; }
  function rejList(){ const out=[]; Object.keys(REJ).forEach(t=>REJ[t].forEach((v,k)=>out.push({t,k,row:v.row,msg:v.msg}))); return out; }
  let FAILED=[];
  function soon(){ if(!Object.keys(LOADED).length) return;
    if(FAILED.length) problem('Some data did not load ('+FAILED.map(t=>t.replace(/_/g,' ')).join(', ')+'), so changes there are NOT saved. Refresh the page and edit again.'); pending=true; stat('Saving...'); clearTimeout(timer); timer=setTimeout(flush,700); }
  /* Refresh / close while a cell still has the cursor in it: the browser never reports that last change, so save it here first.
     If anything is still being saved, the browser asks "Leave site?" so the save can finish. */
  window.addEventListener('beforeunload',e=>{
    const a=document.activeElement;
    if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA')&&a.value!==a.defaultValue&&typeof a.onchange==='function'){ try{ a.onchange(); a.defaultValue=a.value; }catch(x){} if(pending){ clearTimeout(timer); flush(); } }
    if(pending||busy||rejCount()){ e.preventDefault(); e.returnValue=''; } });
  const legacy=()=>{ try{ const o=JSON.parse(localStorage.getItem(KEY)); return o&&Array.isArray(o.projects)?o:null; }catch(e){ return null; } };
  const adopt=o=>{ db={...empty(),...o}; soon(); };
  const has=(t,r)=>{ const s=SPECS.find(x=>x.t===t); return !!(s&&SNAP[t]&&SNAP[t].has(keyOf(s,r))); };   // is this row already saved?
  /* a row the server already holds (saved through an RPC such as set_city_head): take it into the snapshot so it is not sent again */
  const accept=(t,pick)=>{ const s=SPECS.find(x=>x.t===t); if(!s||!SNAP[t]) return; s.to().forEach(r=>{ if(pick(r)) SNAP[t].set(keyOf(s,r),JSON.stringify(r)); }); };
  /* [02.6] Changes made by other people arrive here (live.js). A row this browser has not changed is replaced at once;
     a row with an unsaved change here is a CONFLICT: kept as it is here and listed, so the user chooses. */
  const CONF=new Map();   // t|k -> {t,k,row,who,at}
  function applyRemote(t,rows){
    const s=SPECS.find(x=>x.t===t); if(!s||!LOADED[t]||!rows.length) return 0;
    const lazy=LAZY.has(t), me=window.ME_ID||'', pcs=lazy?new Set(rows.map(r=>r.project_id)):null;
    const cur=new Map(); s.to(pcs||undefined).forEach(r=>cur.set(keyOf(s,r),r));
    const take=[]; let n=0;
    const keep=new Map();   // key -> the fields changed here (kept, still to be saved)
    rows.forEach(r=>{ if(me&&r.updated_by_id===me) return; if(lazy&&!PL.ready.has(r.project_id)) return;
      const k=keyOf(s,r), mine=cur.get(k), changedHere=mine&&JSON.stringify(mine)!==SNAP[t].get(k);
      if(changedHere&&lazy){   // field by field: what was changed here stays, what the other person changed comes in; the same field changed on both sides is a conflict
        let snap={}; try{ snap=JSON.parse(SNAP[t].get(k)||'{}'); }catch(e){}
        const flat=o=>{ const f={}; Object.keys(o||{}).forEach(c=>{ if(c==='extra') Object.keys(o.extra||{}).forEach(x=>{ f['extra.'+x]=JSON.stringify(o.extra[x]); }); else f[c]=JSON.stringify(o[c]??null); }); return f; };
        const fm=flat(mine), fs=flat(snap), fr={}; Object.keys(r).forEach(c=>{ if(c==='extra') Object.keys(r.extra||{}).forEach(x=>{ fr['extra.'+x]=JSON.stringify(r.extra[x]); }); else fr[c]=JSON.stringify(r[c]??null); });
        const L=[...new Set([...Object.keys(fm),...Object.keys(fs)])].filter(c=>fm[c]!==fs[c]);
        const both=L.filter(c=>c in fr&&fr[c]!==(fs[c]??'null')&&fr[c]!==fm[c]);
        if(both.length){ CONF.set(t+SEP+k,{t,k,row:r,who:r.updated_by_name||r.updated_by_email||'someone',at:r.updated_at,fields:both}); return; }
        const merged={...r,extra:{...(r.extra||{})}}; L.forEach(c=>{ if(c.startsWith('extra.')){ const x=c.slice(6); if(mine.extra&&x in mine.extra) merged.extra[x]=mine.extra[x]; else delete merged.extra[x]; } else merged[c]=mine[c]??null; });
        keep.set(k,{L,r}); take.push([k,merged]); return; }
      if(changedHere){ CONF.set(t+SEP+k,{t,k,row:r,who:r.updated_by_name||r.updated_by_email||'someone',at:r.updated_at}); return; }
      /* a column the message does not carry (Realtime leaves out large unchanged values) keeps what is here; only what it carries changes */
      const base=cur.get(k)||{}, m={...base}; Object.keys(r).forEach(c=>{ if(r[c]!==undefined) m[c]=r[c]; }); if(r.extra===undefined&&base.extra) m.extra=base.extra;
      take.push([k,m]); });
    if(!take.length) return 0;
    if(lazy) s.from(take.map(x=>x[1]),true);
    else { take.forEach(([k,r])=>cur.set(k,r)); s.from([...cur.values()]); }
    const after=new Map(); s.to(pcs||undefined).forEach(r=>after.set(keyOf(s,r),r));
    take.forEach(([k])=>{ const r=after.get(k); if(!r) return; n++;
      const kp=keep.get(k); if(!kp){ SNAP[t].set(k,JSON.stringify(r)); return; }
      /* the snapshot is what the server holds: the merged row with the fields changed here set back to the server's values, so those are still sent */
      const sv={...r,extra:{...(r.extra||{})}}; kp.L.forEach(c=>{ if(c.startsWith('extra.')){ const x=c.slice(6); if(kp.r.extra&&x in kp.r.extra) sv.extra[x]=kp.r.extra[x]; else delete sv.extra[x]; } else if(c in kp.r&&kp.r[c]!==null&&kp.r[c]!==undefined&&kp.r[c]!=='') sv[c]=String(kp.r[c]); else delete sv[c]; });
      SNAP[t].set(k,JSON.stringify(sv)); });
    if(n) DATA_REV++; return n;
  }
  function takeTheirs(id){ const c=CONF.get(id); if(!c) return; CONF.delete(id); const s=SPECS.find(x=>x.t===c.t);
    if(LAZY.has(c.t)) s.from([c.row],true); else { const cur=new Map(); s.to().forEach(r=>cur.set(keyOf(s,r),r)); cur.set(c.k,c.row); s.from([...cur.values()]); }
    const r=s.to().find(x=>keyOf(s,x)===c.k); if(r) SNAP[c.t].set(c.k,JSON.stringify(r)); DATA_REV++; }
  return {empty,loadAll,loadProject,reloadProject:pc=>{ PL.ready.delete(pc); return loadProject(pc); },projError:pc=>PL.failed.get(pc)||'',retryProject:pc=>PL.failed.delete(pc),applyRemote,conflicts:()=>[...CONF.entries()].map(([id,c])=>({id,...c})),takeTheirs,keepMine:id=>CONF.delete(id),liveTables:()=>[...LAZY,'centers','center_assignments','projects'],projReady:pc=>PL.ready.has(pc),projPending:()=>db.projects.filter(p=>p.status!=='Archived'&&!PL.ready.has(p.code)&&(!BG_ONLY||BG_ONLY.has(p.code))).length,soon,_has:has,accept,rejList,rejCount,retryAll:()=>{ RETRY=true; clearTimeout(timer); return flush(); },dropAll:async()=>{ Object.keys(REJ).forEach(t=>delete REJ[t]); try{ const d=await idb(); await new Promise(ok=>{ const tx=d.transaction('outbox','readwrite'); tx.objectStore('outbox').delete(obKey()); tx.oncomplete=ok; tx.onerror=ok; }); }catch(e){} },busy:()=>busy||pending,flush:()=>{ clearTimeout(timer); return flush(); },legacy,adopt,SPECS,_snap:()=>SNAP,_loaded:()=>LOADED,_setRole:r=>{ role=r; }};
})();
function load(){ db=SBX.empty(); }
/* DATA_REV goes up whenever the data in this browser changes (an edit, a load, a SeQRView result). The calculated columns of a
   sheet are only recalculated when it moved since the last time, so switching tabs alone never starts that work. */
let DATA_REV = 1;
function save(){ DATA_REV++; SBX.soon(); if(typeof scheduleCompile==='function') scheduleCompile(4000); }
