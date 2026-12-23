/* [13] CENTER LIST - Bio / Frisking / CSO center lists, Vendor DB and ZM / VC DB, exam-date helpers */
/* ===== [13.1] Bio Center List ===== */
let BQ='', BP=0;
const CBASE=['Center Code','Client Code','State','City Name','Center Name','Center Address'];
/* ---- [13.2] Reading an uploaded center list ----
   Per-date headers may carry the exam date instead of D1 / D2: "19 Nov OP Count S1", "20 Nov Max Day2", "OP Count S1 (19 Nov 2026)".
   An undated OP Count / Max Day column belongs to the date before it. The exam dates and shifts come from the project details:
   a date in the file that the project does not have is skipped (and reported), it never changes the project.
   A row of group titles above the header row (DECCAN, For Vendor ...) is skipped. */
const MON3={jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
const DT_RE='(\\d{1,2} [A-Za-z]{3}(?: \\d{4})?)';
function dmIso(txt,base){
  const m=String(txt).trim().match(/^(\d{1,2}) ([A-Za-z]{3})(?: (\d{4}))?$/); if(!m) return '';
  const mo=MON3[m[2].toLowerCase()]; if(mo===undefined) return '';
  let y=+m[3]||0; if(!y){ y=(base?new Date(base):new Date()).getFullYear(); if(base&&Date.UTC(y,mo,+m[1])<new Date(base).getTime()-200*864e5) y++; }
  return new Date(Date.UTC(y,mo,+m[1])).toISOString().slice(0,10);
}
function hdrKind(h){
  const t=String(h).trim().replace(/\s+/g,' '); let m;
  if((m=t.match(new RegExp('^'+DT_RE+' (OP Count S\\d+|Max Day ?\\d*|Candidate Count S\\d+|Male:Female)$','i')))) return {date:m[1],rest:m[2]};
  if((m=t.match(new RegExp('^(OP Count S\\d+|Max Day ?\\d*|Candidate Count S\\d+|Male:Female) \\('+DT_RE+'\\)$','i')))) return {date:m[2],rest:m[1]};
  if((m=t.match(new RegExp('^(Male:Female) '+DT_RE+'$','i')))) return {date:m[2],rest:m[1]};
  if((m=t.match(/^(OP Count S\d+|Max Day ?\d+)$/i))) return {date:'',rest:m[1]};
  return null;
}
/* aoa: the sheet as rows of cells. Returns one object per center row, keyed by the headers in their D1 / S1 form. */
function readCenterSheet(aoa,p){
  const hi=aoa.slice(0,6).findIndex(r=>r.some(c=>/^cent(er|re) code$/i.test(String(c??'').trim())));
  if(hi<0) throw new Error('The Center Code column was not found in the first rows of the file.');
  /* Guard format: the exam date sits in the row above (01-Dec-26, a date cell, or 01 Dec 2026) over Male / Female / Baggage/ Crowd / Total */
  const gdt=v=>{ if(v===undefined||v===null||String(v).trim()==='') return ''; let t=String(v).trim(), m;
    if(/^\d{5}(\.\d+)?$/.test(t)){ const d=new Date(Math.round((+t-25569)*864e5)); return String(d.getUTCDate()).padStart(2,'0')+' '+d.toLocaleString('en-GB',{month:'short',timeZone:'UTC'})+' '+d.getUTCFullYear(); }
    if((m=t.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]*(\d{2}|\d{4})?$/))) return m[1].padStart(2,'0')+' '+m[2]+(m[3]?' '+(m[3].length===2?'20'+m[3]:m[3]):'');
    return ''; };
  const top=hi>0?aoa[hi-1]:[]; let gd='';
  const grpDay=aoa[hi].map((_,j)=>{ const g=gdt(top[j]); if(g) gd=g; else if(String(top[j]??'').trim()) gd=''; return gd; });
  const GUARD={'male':'Male','female':'Female','baggage/ crowd':'Bag','baggage/crowd':'Bag','baggage / crowd':'Bag','total':'Total'};
  const hdr=aoa[hi].map(h=>String(h??'').trim()), info=hdr.map(hdrKind); let last='';
  hdr.forEach((h,j)=>{ let m; const g=GUARD[h.toLowerCase()];
    if(g&&grpDay[j]) info[j]={date:grpDay[j],rest:g};
    else if((m=h.match(new RegExp('^(Male|Female|Baggage ?/ ?Crowd|Total) '+DT_RE+'$','i')))) info[j]={date:m[2],rest:GUARD[m[1].toLowerCase()]||'Bag'}; });
  info.forEach(i=>{ if(!i) return; if(i.date) last=i.date; else i.date=last; });
  const base=projDates(p)[0]||p.start||'', dts=projDates(p), skipped=[];
  info.forEach(i=>{ if(!i||!i.date) return; const iso=dmIso(i.date,base); if(!dts.includes(iso)){ i.skip=true; if(!skipped.includes(i.date)) skipped.push(i.date); } });
  const dIdx=i=>{ const k=dts.indexOf(dmIso(i.date,base)); return k>=0?k:0; };
  const canon=hdr.map((h,j)=>{ const i=info[j]; if(!i) return h; if(i.skip) return ''; const R=i.rest; let m;
    if((m=R.match(/^OP Count S(\d+)$/i))) return `OP Count D${dIdx(i)+1} S${m[1]}`;
    if((m=R.match(/^Max Day ?(\d*)$/i))) return `Max Day D${i.date?dIdx(i)+1:(+m[1]||1)}`;
    if((m=R.match(/^Candidate Count S(\d+)$/i))) return `Candidate Count D${dIdx(i)+1} S${m[1]}`;
    if(/^Male:Female$/i.test(R)) return `Male:Female D${dIdx(i)+1}`;
    if(/^(Male|Female|Bag|Total)$/.test(R)) return `${R} D${dIdx(i)+1}`;   // guard numbers of that exam date
    return h; });
  const objs=aoa.slice(hi+1).filter(r=>r.some(c=>String(c??'').trim()!=='')).map(r=>{
    const o={}; canon.forEach((k,j)=>{ if(!k) return; const v=r[j], empty=(v===undefined||v===null||String(v).trim()===''); if(empty){ if(!(k in o)) o[k]=''; return; } if(!(k in o)||o[k]==='') o[k]=v; });   // a repeated header (the second VC Code) never overrides the first
    return o; });
  return {objs,skipped};
}
/* Bio / CSO center lists: these values come from the uploaded file. Nothing is calculated for them. */
const UPCOLS=['Tab','FPS','OTG','Hologram','Id Card','Jacket','IRIS','Temp1'];
const UPRE=/^(Tab|FPS|OTG|Hologram|Id Card|Jacket|IRIS|Temp1|Max All Day|OP Count D\d+ S\d+|Max Day D\d+|(Male|Female|Bag|Total) D\d+)$/;
const hasIris=p=>p.bioDev==='Both'||/iris/i.test([].concat(p.mode||[],p.modality||[],p.bioDev||'').join(' '));
/* Exam dates are picked one by one (they need not be consecutive). Older projects with only a start and end date fall back to that range. */
/* A project has one Project Code per service (Biometric, Frisking, CSO). The internal id (p.code) is never shown to people. */
const pcodeOf=(p,svc)=>((p.pcodes||{})[svc||curSvc(p)])||(!p.pcodes&&p.pcode)||'';
const projTitle=p=>p.exam||p.name||'';
const isoAdd=(s,i)=>new Date(new Date(s).getTime()+i*864e5).toISOString().slice(0,10);
const projDates=p=>{ const a=[...new Set((p.dates||[]).filter(Boolean))].sort(); if(a.length) return a; if(p.start&&p.end){ const n=Math.round((new Date(p.end)-new Date(p.start))/864e5)+1; if(n>0) return Array.from({length:Math.min(n,15)},(_,i)=>isoAdd(p.start,i)); } return p.start?[p.start]:[]; };
const projDays=p=>{ const a=projDates(p); return a.length?Math.min(a.length,15):Math.min(+p.days||1,15); };
const dayIso=(p,i)=>projDates(p)[i]||'';
const dayLbl=(p,i)=>{ const d=dayIso(p,i); return d?fmtDate(new Date(d)):'Day '+(i+1); };
const vendorOf=c=>db.vendors.find(v=>v.code===c.vendor)||{};
const getP=code=>db.projects.find(x=>x.code===code);
function candAt(c,d,s){ const v=c.cd&&c.cd[d]&&c.cd[d][s]; return (v!==undefined&&v!=='')?(+v||0):(+(c.cand||[])[s]||0); }
function mfShare(c,d){ const m=String(c['mf'+d]||'50:50').split(/[:/]/).map(Number), a=m[0]||0, b=m[1]||0; return a+b>0?[a/(a+b),b/(a+b)]:[.5,.5]; }
function calcCenter(p,c){
  const sv=curSvc(p), ns=+p.shifts||1, nd=projDays(p), fr=sv==='Frisking', bio=sv==='Biometric';
  const r=bio?+p.opRatio||0:fr?+p.frRatio||0:0, br=+p.bagRatio||0, bag=(p.frServices||[]).includes('Baggage');
  const gd=n=>(n>0&&r>0)?Math.max(1,Math.floor(n/r)):0, eq=m=>Math.floor(m*12/10);   // allotment ratio; equipment +20%
  const days=[]; let all=0,tot=0,maxC=0,mxM=0,mxF=0,mxB=0;
  for(let d=0;d<nd;d++){
    const cs=Array.from({length:ns},(_,i)=>candAt(c,d,i)), cd=cs.reduce((a,b)=>a+b,0); tot+=cd; maxC=Math.max(maxC,cd);
    if(fr){ const g=gd(cd), f0=mfShare(c,d)[1]; let fe=Math.floor(g*f0); if(g>1&&f0>0&&fe===0) fe=1;
      const ma=g-fe, bg=(bag&&br>0&&cd>0)?Math.max(1,Math.floor(cd/br)):0, t=g+bg;
      days.push({s:[],m:t,c:cd,male:ma,female:fe,bag:bg}); all=Math.max(all,t); mxM=Math.max(mxM,ma); mxF=Math.max(mxF,fe); mxB=Math.max(mxB,bg); }
    else { const sh=cs.map(n=>bio?gd(n):1), m=Math.max(0,...sh); all=Math.max(all,m); days.push({s:sh,m,c:cd}); }
  }
  // Values uploaded in the Bio / CSO center list win over the ratio calculation (the calculation stays only as a fallback for older lists)
  const up=(!fr&&c.up)||{}, num=k=>(up[k]===undefined||up[k]===''||up[k]===null)?null:(+up[k]||0);
  if(Object.keys(up).length){
    days.forEach((dy,d)=>{ let hit=false; dy.s=dy.s.map((v,s)=>{ const u=num(`OP Count D${d+1} S${s+1}`); if(u!==null){ hit=true; return u; } return v; });
      const m=num(`Max Day D${d+1}`); if(m!==null) dy.m=m; else if(hit) dy.m=Math.max(0,...dy.s); });
    const ma=num('Max All Day'); all=ma!==null?ma:Math.max(0,...days.map(dy=>dy.m));
  }
  /* Guard list: Male / Female / Baggage / Total typed in the uploaded file win over the ratio calculation; blank cells stay calculated */
  if(fr&&c.up){ const g=k=>{ const v=c.up[k]; return (v===undefined||v===null||String(v).trim()==='')?null:(+v||0); }; let any=false;
    days.forEach((dy,d)=>{ const M=g(`Male D${d+1}`), F=g(`Female D${d+1}`), B=g(`Bag D${d+1}`), Tt=g(`Total D${d+1}`); if(M===null&&F===null&&B===null&&Tt===null) return; any=true;
      if(M!==null) dy.male=M; if(F!==null) dy.female=F; if(B!==null) dy.bag=B; dy.m=Tt!==null?Tt:dy.male+dy.female+dy.bag; });
    if(any){ mxM=Math.max(0,...days.map(x=>x.male)); mxF=Math.max(0,...days.map(x=>x.female)); mxB=Math.max(0,...days.map(x=>x.bag)); all=Math.max(0,...days.map(x=>x.m)); } }
  const e=eq(all), ir=hasIris(p), pk=(k,d)=>{ const u=num(k); return u===null?d:u; };
  return {total:tot,days,all,tab:pk('Tab',e),fps:pk('FPS',ir?1:e),otg:pk('OTG',e*2),holo:pk('Hologram',Math.floor(maxC*12/1000)),id:pk('Id Card',e),jkt:pk('Jacket',all),iris:pk('IRIS',ir?e:1),temp1:pk('Temp1',''),mxM,mxF,mxB,maxC};
}
/* [13.3] ZM names come only from the ZM/VC DB (state to ZM list) */
const zmList=()=>[...new Set((db.zml||[]).filter(r=>String(r.status||'Active')!=='Inactive').map(r=>String(r.zm||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
let BF={};
const VC_SHEET='1ALgVeX9ui-1DrZTPlNd2ksNuGaRUwxsb-oq4tj3z8Bw';
const vcActive=v=>String(v.status||'Active').trim().toLowerCase()==='active';
const vcList=()=>{ const sv=curSvc(getP(S.pid)).toLowerCase(); return (db.vcm||[]).filter(v=>vcActive(v)&&(!v.service||v.service.toLowerCase().includes(sv))); };
const vcOf=c=>(db.vcm||[]).find(v=>v.code===c.vc)||{};
/* [12.7] VC = Vendor Coordinator of the center's location (ZM/VC DB: State + City, or State for the rest of it), not the Vendor DB name.
   A center given another coordinator by hand keeps it (c.vco). Returns {name, mobile, how}. */
const lc=v=>String(v||'').trim().toLowerCase();
function vcoOf(c){ const L=(db.vco||[]).filter(r=>String(r.status||'Active')!=='Inactive');
  if(c.vco){ const r=L.find(x=>lc(x.name)===lc(c.vco)); return {name:c.vco,mobile:r?r.mobile||'':'',how:'set'}; }
  const r=L.find(x=>sameState(x.state,c.state)&&x.city&&lc(x.city)===lc(c.city))||L.find(x=>sameState(x.state,c.state)&&!x.city);
  return r?{name:r.name,mobile:r.mobile||'',how:'loc'}:{name:'',mobile:'',how:''}; }
const vcoName=c=>vcoOf(c).name;
const vcoLabel=c=>{ const v=vcoOf(c); return v.name&&v.mobile?v.name+'-'+v.mobile:v.name; };
function vcoCell(p,c,i,grid){ const v=vcoOf(c);
  if(!grid||!canAllocate()) return esc(vcoLabel(c));   // no call button: the VC is often the one looking at the list (a VC would call himself)
  const names=[...new Set((db.vco||[]).filter(r=>String(r.status||'Active')!=='Inactive').map(r=>r.name))].sort(), auto=c.vco?vcoOf({...c,vco:''}).name:v.name;
  return `<select onchange="setVCO(${i},this.value)" title="Vendor Coordinator: by location unless you choose another"><option value="">${esc(auto?auto+' (by location)':'- by location -')}</option>${names.map(n=>`<option ${c.vco===n?'selected':''}>${esc(n)}</option>`).join('')}</select>`; }   // [26.12] no call button on the Vendor Coordinator
function setVCO(i,v){ const p=getP(S.pid); if(!canAllocate()) return; const c=db.sheets[p.code][curSvc(p)][i]; if(v) c.vco=v; else delete c.vco; save(); bioRefresh(); }
function uploadVCO(){ readRows('ofile',rows=>{ let bad=0, badm=0, nomail=0; const out=[];
  rows.forEach(r=>{ const st=T(r['State']), nm=T(r['VC Name']??r['Vendor Coordinator']??r['VC']), mob=T(r['VC Mobile']??r['Mobile']??''), em=T(r['VC Email']??r['Email']??'').toLowerCase(); if(!st||!nm) return; if(mob&&!mobileOk(mob)){ bad++; return; }
    if(em&&!EMAIL_OK(em)){ badm++; return; } if(!em) nomail++;
    const city=T(r['City']), k=lc(st)+'|'+lc(city), j=out.findIndex(x=>lc(x.state)+'|'+lc(x.city)===k), rec={state:st,city,name:nm,mobile:mob?normMobile(mob):'',email:em,status:T(r['Status'])||'Active'}; if(j>=0) out[j]=rec; else out.push(rec); });
  db.vco=out; save(); toast(out.length+' Vendor Coordinator rows loaded'+(bad?`; ${bad} skipped (${MOBILE_RULE})`:'')+(badm?`; ${badm} skipped (VC Email not valid)`:'')+(nomail?`; ${nomail} without VC Email (no VC login for them)`:''),!!(bad||badm||nomail)); render(); }); }
/* Vendor Name-Contact Number, for example Sandeep-9654448223: the account holder and the contact number kept in the Vendor DB */
const vcLabel=c=>{ const v=vcOf(c); return v.holder?(v.contact?v.holder+'-'+v.contact:v.holder):(c.contact||''); };
const T=v=>String(v??'').trim();
/* [26.12] Vendor DB upload / Google Sheet refresh MERGE into the saved list: a row updates its vendor (blank cells change nothing) or adds a new one;
   vendors not in the file stay. Nothing reloads the Google Sheet by itself any more: "Refresh from Google Sheet" does it on request. */
function setVCRows(rows,src){
  const old=new Map((db.vcm||[]).map(v=>[v.code,v])); let add=0,upd=0,badMail=0,badMob=0;
  (rows||[]).forEach(r=>{
    const n={code:T(r['VC Code']??r['Vendor Code']),holder:T(r['Account Holder Name']),gst:T(r['GST No.']),vname:T(r['Vendor Name']),zm:T(r['ZM']),vm:T(r['VM']),service:T(r['Service']),contact:T(r['Vendor Contact Number']??r['Contact Number']),email:T(r['Email ID']??r['Email']??r['Vendor Email']),status:T(r['Status'])};
    if(!n.code) return; VC_RATES.forEach(([k,h])=>{ n[k]=T(rr(r,h)); });
    if(n.email&&!EMAIL_OK(n.email)){ badMail++; n.email=''; }
    if(n.contact){ if(mobileOk(n.contact)) n.contact=normMobile(n.contact); else badMob++; }
    const o=old.get(n.code), m={...(o||{})}; Object.keys(n).forEach(k=>{ if(n[k]) m[k]=n[k]; });
    if(o){ m.status=o.status||'Active'; if(o.manual) m.manual=true; } if(!m.status) m.status='Active';   // status of a saved vendor: from the Google Sheet
    old.set(n.code,m); o?upd++:add++;
  });
  db.vcm=[...old.values()]; save();
  toast(`${src||'File'}: ${add} vendor(s) added, ${upd} updated; ${db.vcm.length} in Vendor DB`+(badMail?`; ${badMail} email(s) not valid, not saved`:'')+(badMob?`; ${badMob} contact number(s) do not follow the 10 digit mobile rule`:''),!!(badMail||badMob));
  if(S.view==='project'||S.view==='masters') render();
}
/* [26.12] Active / Inactive comes from the Vendor Google Sheet, checked at every sign-in (and on "Check status from Google Sheet").
   Only the Status column is read: every other field stays as uploaded in Vendor DB. Vendors not in the sheet keep their status. */
async function loadVCStatus(manual){
  try{
    const r=await fetch(`https://docs.google.com/spreadsheets/d/${VC_SHEET}/gviz/tq?tqx=out:csv&gid=0`); if(!r.ok) throw 0;
    const wb=xlRead(await r.text(),{type:'string'}), rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]), st=new Map();
    rows.forEach(o=>{ const lc={}; Object.keys(o).forEach(k=>lc[String(k).trim().toLowerCase()]=o[k]); const code=T(lc['vc code']??lc['vendor code']), x=T(lc['status']);
      if(code&&x) st.set(code,/inactive|in-active|blacklist|block/i.test(x)?'Inactive':/active/i.test(x)?'Active':x); });
    if(!st.size) throw 0;
    let ch=0; (db.vcm||[]).forEach(v=>{ const x=st.get(v.code); if(x&&v.status!==x){ v.status=x; delete v.manual; ch++; } });
    if(ch&&typeof canMaster==='function'&&canMaster()) save();   // saved by Super Admin / Admin sign-ins; others see it for their session
    if(manual) toast(`Status checked from the Google Sheet: ${ch} vendor(s) changed (${st.size} in the sheet).`);
    if(ch&&(S.view==='project'||S.view==='masters')) render();
  }catch(e){ if(manual) toast('Could not read the Status from the Google Sheet. Share it as "Anyone with the link can view".',true); }
}
function readRows(id,cb){
  const f=$('#'+id).files[0]; if(!f) return toast('Select a file first.',true);
  const rd=new FileReader(); rd.onload=ev=>{ try{ const wb=xlRead(ev.target.result); cb(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])); }catch(err){ toast('Error: '+err.message,true); } }; rd.readAsArrayBuffer(f);
}
function uploadVC(){ readRows('vcfile',setVCRows); }
const EMAIL_OK=v=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v||'').trim());
/* Vendor DB: the email id is typed in here (or comes with the upload); Guard List / OP List look it up by VC Code */
/* [26.12] vendor rates (used to fill Vendor mail; always changeable there) */
const VC_RATES=[['rsd','Single / Double Rate'],['rtr','Training Rate'],['rmk','Mock Rate'],['ren','Enclosure Rate']];
const rr=(r,h)=>r[h]??r[h.replace(' Rate','')]??'';
function setVCRate(i,k,el){ const v=(db.vcm||[])[+i]; if(!v) return; v[k]=el.value.trim(); if(!v[k]) delete v[k]; save(); toast('Rate saved for '+v.code); }
function setVCEmail(i,el){ const v=(db.vcm||[])[+i]; if(!v) return; const e=el.value.trim(); if(e&&!EMAIL_OK(e)){ el.value=v.email||''; return toast('"'+e+'" is not a valid email id.',true); } v.email=e; save(); toast('Email saved for '+v.code); }
function uploadZML(){ readRows('zfile',rows=>{ let bad=0, badm=0, nomail=0; const out=[];
  rows.forEach(r=>{ const st=T(r['State']), zm=T(r['ZM Name']??r['ZM']), mob=T(r['ZM Mobile']??r['Mobile']??''), em=T(r['ZM Email']??r['Email']??'').toLowerCase(); if(!st||!zm) return;
    if(mob&&!mobileOk(mob)){ bad++; return; } if(em&&!EMAIL_OK(em)){ badm++; return; } if(!em) nomail++;
    out.push({state:st,zm,mobile:mob?normMobile(mob):'',email:em,status:T(r['Status'])||'Active'}); });
  db.zml=out; save(); toast(out.length+' ZM rows loaded'+(bad?`; ${bad} skipped (${MOBILE_RULE})`:'')+(badm?`; ${badm} skipped (ZM Email not valid)`:'')+(nomail?`; ${nomail} without ZM Email (no ZM login for them)`:''),!!(bad||badm||nomail)); render(); }); }
function uploadVCL(){ readRows('lfile',rows=>{ db.vcl=rows.map(r=>({state:T(r['State']),vc:T(r['VC Code'])})).filter(r=>r.state&&r.vc); save(); toast(db.vcl.length+' VC rows loaded'); render(); }); }
function uploadAlloc(){ readRows('afile',rows=>{
  const p=getP(S.pid), list=lst(p), m=new Map(list.map((c,i)=>[c.code,i])), known=new Set((db.vcm||[]).map(v=>v.code)); let ok=0,nf=0,uv=0,ia=0,badCH=0,csOk=0,csBad=0;
  rows.forEach(r=>{ const j=m.get(T(r['Center Code'])), vc=T(r['VC Code']); if(j===undefined){nf++;return;} const c=list[j];
    if(vc){ const vv=(db.vcm||[]).find(x=>x.code===vc); if(known.size&&!known.has(vc)) uv++; if(vv&&!vcActive(vv)){ ia++; } else c.vc=vc; }
    [['ZM','zm'],['City Head Address','cha'],['Contact Number','contact'],['JCO ZM','jzm'],['JCO Vendor Code','jvc']].forEach(([h,k])=>{ if(T(r[h])) c[k]=T(r[h]); });
    { const num=T(r['City Head Number']??r['City Head Mobile']??''); if(num||T(r['City Head'])){ const [n0,m0]=splitNN(c.ch), [n1,m1]=splitNN(T(r['City Head'])), mob=num||m1||m0;   // "Name-Mobile" in one cell, or the number in its own column
        if(mob&&!mobileOk(mob)) badCH++; else c.ch=chJoin(n1||n0,mob); } }
    if(canCsup()){ const cs=csupFrom((...hs)=>{ for(const h of hs){ const v=T(r[h]??''); if(v) return v; } return ''; }); if(cs===null) csBad++; else if(cs!==undefined){ csupSet(p,c.code,cs); csOk++; } }
    ok++; });
  save(); toast(`${ok} centers mapped, ${nf} center codes not found, ${uv} unknown VC codes, ${ia} skipped (inactive vendor)${badCH?`, ${badCH} City Head numbers not saved (${MOBILE_RULE})`:''}${csOk?`, CSUP set for ${csOk} centers (all sheets)`:''}${csBad?`, ${csBad} CSUP numbers not saved (${MOBILE_RULE})`:''}`,!!(nf||uv||ia||badCH||csBad)); render(); }); }
function mTpl(k,role){
  const H={vc:['VC Code','Account Holder Name','Vendor Contact Number','Email ID','GST No.','Vendor Name','ZM','VM','Service','Status','Single / Double Rate','Training Rate','Mock Rate','Enclosure Rate'],zm:['State','ZM Name','ZM Mobile','ZM Email','Status'],vcl:['State','VC Code'],vco:['State','City','VC Name','VC Mobile','VC Email','Status'],alloc:['Center Code','VC Code','ZM','City Head','City Head Number','City Head Address','Contact Number','CSUP Name','CSUP Number'],am:['Name','DOJ','Mobile','Email','Aadhar No','Vendor Code','Photo Drive Link'],opb:['Center Code','Exam Date','OP #','RM Name','AM Name','Biometric Operator Name','Biometric Operator Number','Aadhar Card No.'],ppl:['Name','Employee ID','Mobile','Email']}[k];
  const jco=k==='alloc'&&curSvc(getP(S.pid))==='Biometric'&&getP(S.pid).services.includes('CSO'), HH=jco?[...H,'JCO ZM','JCO Vendor Code']:H, rows=tplRows(k,role).map((r,i)=>jco?[...r,lst(getP(S.pid))[i].jzm||'',lst(getP(S.pid))[i].jvc||'']:r);
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([HH,...rows]),'Sheet1'); XLSX.writeFile(wb,k+'_template.xlsx');
}
function mTable(h,rows,st,raw){   // raw: column indices whose values are ready-made HTML (an input)
  const H=st?[...h,'Status']:h, total=rows.length;
  if(PQ.trim()){ const keep=rows.map((r,i)=>pqHit(r.map((v,j)=>raw&&raw.includes(j)?((String(v).match(/value="([^"]*)"/)||[])[1]||''):v))?i:-1).filter(i=>i>=0);   // the search box above filters every list
    rows=keep.map(i=>rows[i]); if(st) st=keep.map(i=>st[i]); }
  const note=PQ.trim()?`<p class="muted" style="margin:4px 0">${rows.length} of ${total} match${rows.length>200?', showing the first 200':''}</p>`:(total>200?'<p class="muted" style="margin:4px 0">Showing the first 200. Search to find others.</p>':'');
  return `${note}<div class="tw" style="max-height:320px"><table><thead><tr>${H.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.slice(0,200).map((r,ri)=>`<tr>${r.map((v,i)=>`<td data-label="${h[i]}">${raw&&raw.includes(i)?v:esc(v)}</td>`).join('')}${st?`<td data-label="Status">${st[ri]}</td>`:''}</tr>`).join('')||`<tr><td colspan="${H.length}" class="empty">Nothing uploaded yet.</td></tr>`}</tbody></table></div>${rows.length>200?`<p>Showing first 200 of ${rows.length}.</p>`:''}`;
}
const stSel=(kind,key,cur,ed)=>ed?`<select style="width:auto" onchange="setStat('${kind}','${esc(key)}',this.value)">${['Active','Inactive'].map(o=>`<option ${o===(cur||'Active')?'selected':''}>${o}</option>`).join('')}</select>`:esc(cur||'Active');
function setStat(kind,key,v){
  if(kind==='emp'){ const e=db.employees.find(x=>x.id===key), was=e&&e.status; if(e) e.status=v; if(e&&v==='Inactive'&&was!=='Inactive') retireEmployee(key); }
  else { const r=db[kind][+key]; if(r){ r.status=v; r.manual=true; } }
  save(); render();
}
function vMasters(){ const box=viewOnly()+pqBox(S.mt==='zvc'?'Search by state, city, ZM, VC code or coordinator':S.mt==='ppl'?'Search by name, employee ID, mobile or email':'Search by VC code, name, mobile or email');
  if(S.mt==='ppl') return vPeople().replace('</p>','</p>'+box); const h=vMastersAll(), i=h.indexOf('<div class="card"><h3>ZM List'); return `<h2>${S.mt==='zvc'?'ZM/VC DB':'Vendor DB'}</h2>`+box+(S.mt==='zvc'?h.slice(i):h.slice(0,i)); }
function vMastersAll(){
  const ed=canMaster(), vc=db.vcm||[], z=db.zml||[], l=db.vcl||[], o=db.vco||[];
  const up=(id,fn,k)=>ed?`<div class="row" style="margin:10px 0"><input type="file" id="${id}" accept=".xlsx,.xls,.csv" style="width:auto"><button class="btn or" onclick="${fn}()">Upload</button><button class="btn ghost" onclick="mTpl('${k}')">Template</button></div>`:'';
  const rate=(v,i,k)=>ed?`<input value="${esc(v[k]||'')}" placeholder="-" onchange="setVCRate(${i},'${k}',this)" style="width:90px">`:esc(v[k]||'');
  const mail=(v,i)=>ed?`<input type="email" value="${esc(v.email||'')}" placeholder="name@vendor.com" onchange="setVCEmail(${i},this)" style="min-width:200px">`:esc(v.email||'');
  return `<div class="card"><h3>Vendor Master (${vc.length})</h3><p>VC Code, Account Holder Name, Vendor Contact Number, Email ID, GST No., Vendor Name, ZM, VM, Service, Status (Active / Inactive comes from the Vendor Google Sheet, checked at every sign-in), and the rates (Single / Double, Training, Mock, Enclosure). The Email ID is used as Vendor Email in the Guard List and OP List; the email and rates fill Vendor mail (changeable there).</p>${up('vcfile','uploadVC','vc')}${ed?'<button class="btn ghost sm" onclick="loadVCStatus(true)" title="Active / Inactive is read from the Vendor Google Sheet at every sign-in">Check status from Google Sheet</button>':''}${mTable(['VC Code','Account Holder Name','Vendor Contact Number','Email ID','GST No.','Vendor Name','ZM','VM','Service',...VC_RATES.map(x=>x[1])],vc.map((v,i)=>[v.code,v.holder,v.contact||'',mail(v,i),v.gst,v.vname,v.zm,v.vm,v.service,...VC_RATES.map(([k])=>rate(v,i,k))]),vc.map((v,i)=>stSel('vcm',i,v.status,ed)),[3,9,10,11,12])}</div>
  <div class="card"><h3>ZM List - state wise (${z.length})</h3><p>State, ZM Name, ZM Mobile, ZM Email. Whoever signs in with the ZM Email gets the ZM login for these states (one row per state; same email on each of the ZM's states).</p>${up('zfile','uploadZML','zm')}${mTable(['State','ZM Name','ZM Mobile','ZM Email'],z.map(r=>[r.state,r.zm,r.mobile||'',r.email||'']),z.map((r,i)=>stSel('zml',i,r.status,ed)))}</div>
  <div class="card"><h3>VC Code list - state wise (${l.length})</h3><p>Vendor codes each state may use: if a state is listed, the VC Code dropdown for its centers shows only these codes.</p>${up('lfile','uploadVCL','vcl')}${mTable(['State','VC Code'],l.map(r=>[r.state,r.vc]),l.map((r,i)=>stSel('vcl',i,r.status,ed)))}</div>
  <div class="card"><h3>Vendor Coordinator (VC) - location wise (${o.length})</h3><p>State, City, VC Name, VC Mobile, VC Email. A center gets the coordinator of its city; with no city row, the one of its state (City left empty). This is the VC Name on the center list, Mock and Exam day Calling and the OP List. Whoever signs in with the VC Email gets the VC login for these cities.</p>${up('ofile','uploadVCO','vco')}${mTable(['State','City','VC Name','VC Mobile','VC Email'],o.map(r=>[r.state,r.city||'(whole state)',r.name,r.mobile||'',r.email||'']),o.map((r,i)=>stSel('vco',i,r.status,ed)))}</div>`;
}
function applyBulk(){
  const p=getP(S.pid), set={zm:$('#bzm').value,vc:$('#bvc').value,ch:(()=>{ const [n,m]=splitNN(T($('#bch').value)); if(m&&!mobileOk(m)){ toast('City Head: '+MOBILE_RULE,true); return '\u0000'; } return chJoin(n,m); })(),cha:T($('#bcha').value)}, keys=Object.keys(set).filter(k=>set[k]);
  if(set.ch==='\u0000') return;
  if(!keys.length) return toast('Enter at least one value.',true);
  const idx=bioIdx(p); if(!idx.length) return toast('No centers to update.',true);
  if(!confirm(`Update ${keys.length} field(s) for ${idx.length} centers (current filter)?`)) return;
  const list=db.sheets[p.code][curSvc(p)]; idx.forEach(i=>keys.forEach(k=>list[i][k]=set[k])); save(); render(); toast(idx.length+' centers updated');
}
/* [26.12] ZM Name comes from ZM DB (Master Data → ZM List) by the center's state, for every center that has none (Bio and Frisking) */
function autoZM(p,list){
  const K=stateKey, z=new Map(); (db.zml||[]).forEach(r=>{ if(String(r.status||'Active')!=='Inactive'&&!z.has(K(r.state))) z.set(K(r.state),r.zm); });
  let n=0; if(!z.size) return 0; (list||[]).forEach(c=>{ if(!String(c.zm||'').trim()){ const v=z.get(K(c.state)); if(v){ c.zm=v; n++; } } }); return n;
}
function applyZMState(){
  const p=getP(S.pid), z=new Map((db.zml||[]).filter(r=>String(r.status||'Active')!=='Inactive').map(r=>[stateKey(r.state),r.zm])); if(!z.size) return toast('Upload the ZM list in Master Data first.',true);
  const list=db.sheets[p.code][curSvc(p)]; let n=0; bioIdx(p).forEach(i=>{ const v=z.get(stateKey(list[i].state)); if(v){ list[i].zm=v; n++; } });
  save(); render(); toast(n+' centers updated from the ZM list');
}
/* [43] CSUP Name-Number: given on the center list (upload or typed here, Super Admin / Admin) and kept with the center's allocation
   for every service of the project, where all sheets read it (Operator Calling, Device master, OP / Guard / CSO List ...). */
function csupOf(p,c){ for(const sv of [curSvc(p),...(p.services||[])]){ const a=(asgMap(p,sv)||{})[c.code]; if(a&&a.csup) return a.csup; } return ''; }
function csupSet(p,code,v){ const has=sv=>((db.sheets[p.code]||{})[sv==='CSO'?'Biometric':sv]||[]).some(x=>String(x.code)===String(code));   /* CSO uses the Bio center list */
  (p.services||[]).forEach(sv=>{ if(!has(sv)) return; const m=asgMapW(p,sv); m[code]={...(m[code]||{}),csup:v||null}; }); }
function csupCell(p,c,i,grid){ const v=csupOf(p,c), [n,m]=splitNN(v);
  if(!grid||!canCsup()) return callCell(v,'Call CSUP '+n);
  return `<span class="chcell" style="display:inline-flex;gap:4px"><input value="${esc(n)}" placeholder="CSUP name" style="min-width:110px" onchange="setCsup(${i},this)"><input value="${esc(m)}" placeholder="Mobile" inputmode="numeric" maxlength="10" style="width:105px" onchange="setCsup(${i},this)"></span>`; }
function setCsup(i,el){ if(!canCsup()) return toast('Only Super Admin and Admin can change the CSUP.',true);
  const p=getP(S.pid), c=lst(p)[i], ins=el.parentElement.querySelectorAll('input'), num=T(ins[1].value); if(!c) return;
  if(num&&!mobileOk(num)){ toast('CSUP: '+MOBILE_RULE,true); ins[1].focus(); return; }
  csupSet(p,c.code,chJoin(ins[0].value,num)); save(); toast('CSUP saved for '+c.code+' (all sheets)'); }
/* "CSUP Name / Number" in one cell (Name-Mobile), or CSUP Name and CSUP Number in two; null = a bad mobile */
function csupFrom(get){ const one=get('CSUP Name / Number','CSUP Name & No','CSUP Name-Number','CSUP Name/Number','CSUP Name & Number','CSUP'), nm=get('CSUP Name'), mb=get('CSUP Number','CSUP Mobile','CSUP Mobile Number');
  if(!one&&!nm&&!mb) return undefined; const [n0,m0]=splitNN(one), name=nm||n0, mob=mb||m0; if(mob&&!mobileOk(mob)) return null;
  if(!mob&&/\d{4,}/.test(one+' '+mb)) return null;   /* digits that are not a valid mobile (e.g. "Suresh - 12345") */
  return chJoin(name,mob); }
/* [12.6] City Head is kept as "Name-Mobile" (Sandeep-9654448223), the same form the Guard List and OP List read */
const chJoin=(n,m)=>{ n=T(n).replace(/[\s\-–:,]+$/,''); m=normMobile(m||''); return n&&m?n+'-'+m:(n||m); };
function chCell(p,c,i,grid){ const [n,m]=splitNN(c.ch);
  if(!grid||!canCityHead(p,c)) return callCell(c.ch||'','Call City Head '+n);
  return `<span class="chcell" style="display:inline-flex;gap:4px"><input value="${esc(n)}" placeholder="Name" style="min-width:110px" onchange="setCH(${i},this)"><input value="${esc(m)}" placeholder="Mobile" inputmode="numeric" maxlength="10" style="width:110px" onchange="setCH(${i},this)">${m?callBtn(m,'Call City Head '+n):''}</span>`; }
async function setCH(i,el){
  const p=getP(S.pid), sv=curSvc(p), c=db.sheets[p.code][sv][i], ins=el.parentNode.querySelectorAll('input'), num=T(ins[1].value);
  if(!canCityHead(p,c)) return toast('Only Super Admin, Admin, Vendor Manager or the center\'s RM can change the City Head.',true);
  if(num&&!mobileOk(num)){ toast('City Head: '+MOBILE_RULE,true); ins[1].focus(); return; }
  const v=chJoin(ins[0].value,num), was=c.ch;
  if(v===(was||'')) return;
  if(canAllocate()){ c.ch=v; save(); return; }
  try{ const {error}=await sb.rpc('set_city_head',{p_project:p.code,p_service:sv,p_center:String(c.code),p_value:v}); if(error) throw error;   // an RM saves only this one field (018)
    c.ch=v; SBX.accept('centers',r=>r.project_code===p.code&&r.service===sv&&r.center_code===String(c.code)); toast('City Head saved'); }
  catch(e){ toast('City Head not saved: '+(e.message||e),true); const [n,m]=splitNN(was); ins[0].value=n; ins[1].value=m; }
}
function bioCols(p,edit,grid){
  const e=edit?esc:(v=>String(v??'')), ns=+p.shifts||1, nd=projDays(p);
  const upv=h=>c=>e((c.up||{})[h]??'');   // value from the uploaded file, shown as is
  const zo='<option value="">Select ZM</option>'+zmList().map(z=>`<option value="${z}">${z}</option>`).join('');
  const vcs=vcList(), bySt={}; (db.vcl||[]).forEach(r=>{ if(String(r.status||'Active')==='Inactive') return; const k=r.state.toLowerCase(); (bySt[k]=bySt[k]||new Set()).add(r.vc); });
  const cache={}, vo=c=>cache[c.state]||(cache[c.state]='<option value="">Select VC Code</option>'+vcs.filter(v=>!bySt[String(c.state||'').toLowerCase()]||bySt[String(c.state||'').toLowerCase()].has(v.code)).map(v=>`<option value="${esc(v.code)}">${esc(v.code)}</option>`).join(''));
  const inp=k=>(c,x,i)=>edit?`<input value="${esc(c[k]||'')}" onchange="setCF(${i},'${k}',this.value)">`:e(c[k]);
  const sel=(k,O)=>(c,x,i)=>{ if(!edit) return e(c[k]); let o=typeof O==='function'?O(c):O; const cur=esc(c[k]||''); if(cur&&!o.includes(`value="${cur}"`)) o+=`<option value="${cur}">${cur}</option>`; return `<select onchange="setCF(${i},'${k}',this.value)">${o.replace(`value="${cur}"`,'$& selected')}</select>`; };
  let L=[['Center Code',c=>e(c.code)],['Client Code',c=>e(c.client)],['State',c=>e(c.state)],['City Name',c=>e(c.city)],['Center Name',c=>e(c.name)],['Center Address',c=>e(c.addr)],
   ['Vendor Check',c=>c.vc?'Yes':'No'],['Vendor Name',c=>e(vcOf(c).holder||'')],['ZM Name',sel('zm',zo)],['VC Name',(c,x,i)=>grid?vcoCell(p,c,i,true):e(vcoLabel(c))],['Vendor Name-Contact Number',c=>callCell(vcLabel(c),'Call vendor '+(vcOf(c).holder||''))],['VC Code',sel('vc',vo)],
   /* CSO has no center list of its own: its vendor and ZM (JCO) are chosen here, on the Bio Center List */
   ...(p.services.includes('CSO')?[['JCO ZM',sel('jzm',zo)],['JCO Vendor Code',sel('jvc',vo)],['Check',c=>c.jvc?'Yes':'No'],['JCO Vendor Name',c=>e(vcOf({vc:c.jvc}).holder||'')],['JCO Vendor Name-Contact Number',c=>c.jvc?callCell(vcLabel({vc:c.jvc}),'Call vendor '+(vcOf({vc:c.jvc}).holder||'')):'']]:[]),
   ...UPCOLS.map(h=>[h,upv(h)]),
   ['Verification Stamp',inp('stamp')],['Stand',inp('stand')],['Queue Manager',inp('qm')],['City Head',(c,x,i)=>grid?chCell(p,c,i,true):e(c.ch)],['City Head Address',inp('cha')],['CSUP Name / Number',(c,x,i)=>csupCell(p,c,i,grid)],['Project Code',()=>e(pcodeOf(p))],['Candidate Count',(c,x)=>x.total],['Max All Day',upv('Max All Day')]];
  if(curSvc(p)==='Frisking'){
    const F=[['Center Code',c=>e(c.code)],['Client Code',c=>e(c.client)],['State Name',c=>e(c.state)],['City Name',c=>e(c.city)],['Center Name',c=>e(c.name)],['Center Address',c=>e(c.addr)],
      ['ZM Name',sel('zm',zo)],['VC Name',(c,x,i)=>grid?vcoCell(p,c,i,true):e(vcoLabel(c))],
      ['Vendor Name-Contact Number',c=>callCell(vcLabel(c),'Call vendor '+(vcOf(c).holder||''))],['VC Code',sel('vc',vo)],['Vendor Name',c=>e(vcOf(c).holder||'')],['Vendor Check',c=>c.vc?'Yes':'No'],['Remarks',inp('rem')],['CSUP Name / Number',(c,x,i)=>csupCell(p,c,i,grid)],
      ['VC Code',c=>e(c.vc||'')],['Vendor Name',c=>e(vcOf(c).holder||'')],['Negative Balance',inp('neg')],['Guard Type',inp('gt')],
      ['HHMD',inp('hhmd')],['Enclosure',inp('encl')],['Id Cards',inp('idc')],['Jackets Inno',inp('jk')],['Total Candidate',(c,x)=>x.maxC],['Project Code',()=>e(pcodeOf(p))]];   // candidates of the busiest exam date, as in the guard sheet
    /* Guard center list format: group titles on top (DECCAN, For Vendor, Material Count, then each exam date over Male / Female / Baggage/ Crowd / Total) */
    F.push(['Max Male',(c,x)=>x.mxM],['Max Female',(c,x)=>x.mxF],['Max Baggage',(c,x)=>x.mxB],['Max All Day',(c,x)=>x.all]);
    const sh=(a,s)=>{ a.sh=s; return a; };   // a short heading under the date; the full name stays for filters, Columns and special logins
    for(let d=0;d<nd;d++) F.push(sh([`Male ${dayLbl(p,d)}`,(c,x)=>x.days[d].male],'Male'),sh([`Female ${dayLbl(p,d)}`,(c,x)=>x.days[d].female],'Female'),sh([`Baggage/Crowd ${dayLbl(p,d)}`,(c,x)=>x.days[d].bag||''],'Baggage/ Crowd'),sh([`Total ${dayLbl(p,d)}`,(c,x)=>x.days[d].m],'Total'));
    const dmy=d=>{ const t=new Date((projDates(p)[d]||'')+'T00:00:00'); return isNaN(t)?dayLbl(p,d):String(t.getDate()).padStart(2,'0')+'-'+t.toLocaleString('en-GB',{month:'short'})+'-'+String(t.getFullYear()).slice(2); };   // 01-Dec-26
    F.groups=[['',8],['DECCAN',5],['For Vendor',4],['Material Count',4],['',6],...Array.from({length:nd},(_,d)=>[dmy(d),4])];
    return F;
  }
  if(curSvc(p)!=='Biometric') L=L.filter(k=>!['Tab','FPS','OTG','Hologram','Id Card','Jacket','IRIS','Temp1'].includes(k[0]));
  for(let d=0;d<nd;d++){ for(let s=0;s<ns;s++) L.push([`Candidate Count S${s+1} (${dayLbl(p,d)})`,c=>candAt(c,d,s)]); for(let s=0;s<ns;s++) L.push([`OP Count S${s+1} (${dayLbl(p,d)})`,upv(`OP Count D${d+1} S${s+1}`)]); L.push([`Max Day${d+1}`,upv(`Max Day D${d+1}`)]); }
  return L;
}
function bioIdx(p){
  const list=lst(p), cols=bioCols(p,false), act=Object.keys(BF).filter(k=>BF[k]), out=[];
  list.forEach((c,i)=>{ if(act.length){ const x=calcCenter(p,c); if(!act.every(k=>cols[k]&&fmatch(BF[k],cols[k][1](c,x,i)))) return; } out.push(i); });
  return out;
}
function bioBody(p){
  if(canAllocate()&&autoZM(p,lst(p))) save();
  const list=lst(p), idx=bioIdx(p), cols=bioCols(p,canAllocate(),true), per=100, pages=Math.max(1,Math.ceil(idx.length/per)); if(BP>=pages) BP=pages-1;
  const vi=visIdx(centerListName(curSvc(p)),cols,p);
  const rows=idx.slice(BP*per,BP*per+per).map(i=>{ const c=list[i], x=calcCenter(p,c); return `<tr>${vi.map((j,pos)=>`<td class="${fzv(pos)}" data-label="${esc(cols[j][0])}">${cols[j][1](c,x,i)}</td>`).join('')}</tr>`; }).join('')||`<tr><td colspan="${vi.length||1}" class="empty">No centers to show. Upload a center list or clear the filters.</td></tr>`;
  return {rows,pager:`<button class="btn ghost sm" onclick="BP=Math.max(0,BP-1);bioRefresh()">Prev</button><span>Page ${BP+1} of ${pages} · ${idx.length} centers</span><button class="btn ghost sm" onclick="BP++;bioRefresh()">Next</button>`};
}
function bioRefresh(){ const p=getP(S.pid); if(!p||!$('#bioB')) return; const b=bioBody(p); $('#bioB').innerHTML=b.rows; $('#bioPg').innerHTML=b.pager; if($('#bioCards')) $('#bioCards').innerHTML=bioCards(p); }
function bioCard(p){
  if(!p.services.length) return `<div class="card"><h3>Centers</h3>${projectCenterRows(p)}</div>`;
  if(curSvc(p)==='CSO'&&csoFromBio(p)) return `<div class="card"><h3>CSO Center List</h3><p>CSO has no separate center list. Its centers are the Bio Center List's; choose the JCO ZM and JCO Vendor Code there (columns JCO ZM, JCO Vendor Code, Check, JCO Vendor Name, JCO Vendor Name-Contact Number).</p><button class="btn or" onclick="S.svc='Biometric';BF={};BP=0;render()">Open the Bio Center List</button> <span class="muted">${lst(p).length} centers, ${lst(p).filter(c=>c.vc).length} with a JCO vendor.</span></div>`;
  const cols=bioCols(p,false), b=bioBody(p), ed=canAllocate(), upl=canUploadLists();
  const warn=(curSvc(p)==='Frisking'&&!+p.frRatio)?'<p style="color:var(--err)">Enter the Frisking allotment ratio in Project details to calculate guard requirements.</p>':'';
  const zo=zmList().map(z=>`<option>${z}</option>`).join(''), vo=vcList().map(v=>`<option value="${esc(v.code)}">${esc(v.code)}</option>`).join('');
  return `<div class="card"><div class="row" style="justify-content:space-between;align-items:center"><h3>${esc(({Biometric:'Bio',Frisking:'Frisking'})[curSvc(p)]||curSvc(p))} Center List</h3>${typeof altBtn==='function'?altBtn():''}</div>${warn}${upl?`<div class="row" style="margin-bottom:12px"><input type="file" id="cfile" accept=".xlsx,.xls,.csv" style="width:auto"><button class="btn or" onclick="uploadCenters('${esc(p.code)}')">Upload center list</button><button class="btn ghost" onclick="centerTemplate('${esc(p.code)}')">Download template</button></div>`:''}${ed?`
  <div class="row" style="margin-bottom:12px"><input type="file" id="afile" accept=".xlsx,.xls,.csv" style="width:auto"><button class="btn or" onclick="uploadAlloc()">Upload allocation (Center Code + VC Code)</button><button class="btn ghost" onclick="mTpl('alloc')">Template</button></div>
  <div class="row" style="margin-bottom:12px"><b>Bulk update centers in current filter:</b><select id="bzm" style="width:auto"><option value="">ZM</option>${zo}</select><select id="bvc" style="width:auto"><option value="">VC Code</option>${vo}</select><input id="bch" placeholder="City Head Name-Mobile" style="width:auto"><input id="bcha" placeholder="City Head Address" style="width:auto"><button class="btn ghost sm" onclick="applyBulk()">Apply</button><button class="btn ghost sm" onclick="applyZMState()">Set ZM by state</button></div>`:''}
  <div id="bioCards">${bioCards(p)}</div><div class="row" style="margin-bottom:12px"><button class="btn ghost" onclick="BF={};render()">Clear filters</button><button class="btn ghost" onclick="exportBio('${esc(p.code)}')">Export to Excel</button>${(vi=>colsBtn())(visIdx(centerListName(curSvc(p)),cols,p))}${freezeCtl()}</div>
  <div class="tw" style="max-height:70vh"><table><thead>${(vi=>grpRow(cols,vi)+`<tr>${vi.map((j,pos)=>`<th class="${fzv(pos)}">${fth(cols[j].sh||cols[j][0],j,'BF','bio','bioRefresh()','BP')}</th>`).join('')}</tr>`)(visIdx(centerListName(curSvc(p)),cols,p))}</thead><tbody id="bioB">${b.rows}</tbody></table></div><div class="row" id="bioPg" style="margin-top:10px">${b.pager}</div></div>`;
}
/* Group titles above the columns; vi = the visible column indices (hidden columns shrink their group) */
function grpSpans(cols,vi){ const own=[]; let at=0; cols.groups.forEach(([t,n],gi)=>{ for(let i=0;i<n;i++) own[at++]=gi; }); const out=[];
  vi.forEach(j=>{ const g=own[j]??-1, last=out[out.length-1]; if(last&&last.g===g) last.n++; else out.push({g,t:g>=0?cols.groups[g][0]:'',n:1}); }); return out; }
function grpRow(cols,vi){ if(!cols.groups) return ''; return `<tr class="grp">${grpSpans(cols,vi).map(g=>`<th colspan="${g.n}">${esc(g.t)}</th>`).join('')}</tr>`; }
const grpCells=(cols,vi)=>{ if(!cols.groups) return null; const a=[]; grpSpans(cols,vi).forEach(g=>{ a.push(g.t); for(let i=1;i<g.n;i++) a.push(''); }); return a; };
function centerTemplate(code){
  const p=getP(code), n=+p.shifts||1, nd=projDays(p), fr=curSvc(p)==='Frisking', mon=d=>dayLbl(p,d).slice(0,6);
  let h, groups=null;
  if(fr){ const cols=bioCols(p,false), all=cols.map((_,j)=>j); h=cols.map(k=>k.sh||k[0]); groups=grpCells(cols,all); }   // the same columns and date headings as the screen
  else{ h=[...CBASE,'CSUP Name / Number']; h.push(...UPCOLS,'Max All Day'); for(let d=0;d<nd;d++){ for(let s=0;s<n;s++) h.push(`${mon(d)} Candidate Count S${s+1}`); for(let s=0;s<n;s++) h.push(`${mon(d)} OP Count S${s+1}`); h.push(`${mon(d)} Max Day${d+1}`); } }
  const sample=h.map((x,k)=>k<6?['C001','CL01','Uttar Pradesh','Lucknow','Sample School','Sample address'][k]:x==='CSUP Name / Number'?'Ramesh-9876543210':x.startsWith('Male:')?'50:50':(x.startsWith('Candidate')||x==='Total Candidate')?500:fr?'':10);
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([...(groups?[groups]:[]),h,sample]),'Centers');
  XLSX.writeFile(wb,'center_list_template.xlsx');
}
function uploadCenters(code){
  const p=getP(code), f=$('#cfile').files[0]; if(!f) return toast('Select a file first.',true);
  const rd=new FileReader(); rd.onload=ev=>{ try{
    const wb=xlRead(ev.target.result), aoa=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});
    const {objs,skipped}=readCenterSheet(aoa,p), n=+p.shifts||1, nd=projDays(p), fr=curSvc(p)==='Frisking';
    const sh=db.sheets[code]=db.sheets[code]||{}, list=sh[curSvc(p)]=sh[curSvc(p)]||[], m=new Map(list.map((c,i)=>[c.code,i])); let add=0,upd=0,skip=0,csOk=0,csBad=0,csNo=0; const csLater=[];
    objs.forEach(r=>{
      const lc={}; Object.keys(r).forEach(k=>{ lc[k.toLowerCase()]=r[k]; });
      const pick=(...ks)=>{ for(const k of ks){ const v=lc[k.toLowerCase()]; if(v!==undefined&&v!==null&&String(v).trim()!=='') return v; } return undefined; }, txt=(...ks)=>{ const v=pick(...ks); return v===undefined?'':String(v).trim(); };
      const cc=txt('Center Code','Centre Code'); if(!cc){skip++;return;}
      const cd=Array.from({length:nd},(_,d)=>Array.from({length:n},(_,i)=>+(pick(`Candidate Count D${d+1} S${i+1}`,'Candidate Count S'+(i+1),...(i===0?['Candidate Count','Total Candidate','Total Candiadte']:[])))||0));
      const rec={code:cc,client:txt('Client Code'),state:txt('State','State Name'),city:txt('City Name','City'),name:txt('Center Name'),addr:txt('Center Address'),cd};
      { const z=txt('ZM Name','ZM'); if(z) rec.zm=z; }
      if(fr){ [['vc','VC Code'],['rem','Remarks'],['neg','Negative Balance'],['gt','Guard Type'],['hhmd','HHMD'],['encl','Enclosure','Enclouser'],['idc','Id Cards'],['jk','Jackets Inno','Jackets']].forEach(([k,...hs])=>{ const v=txt(...hs); if(v) rec[k]=v; }); }
      if(curSvc(p)==='Biometric'&&p.services.includes('CSO')) [['jzm','JCO ZM'],['jvc','JCO Vendor Code']].forEach(([k,h])=>{ const v=txt(h); if(v) rec[k]=v; });
      const up={}; Object.keys(r).forEach(h=>{ const k=String(h).trim(), v=String(r[h]??'').trim(); if(UPRE.test(k)&&v!=='') up[k]=v; });
      if(m.has(cc)){ const old=list[m.get(cc)]; list[m.get(cc)]={...old,...rec,up:{...(old.up||{}),...up}}; upd++; } else { if(Object.keys(up).length) rec.up=up; m.set(cc,list.push(rec)-1); add++; }
      const cs=csupFrom(txt); if(cs!==undefined){ if(!canCsup()) csNo++; else if(cs===null) csBad++; else csLater.push([cc,cs]); } });
    csLater.forEach(([cc,cs])=>{ csupSet(p,cc,cs); csOk++; });
    autoZM(p,list); save(); const oc=typeof opCompact==='function'?opCompact(p,curSvc(p),true):{moved:0,hidden:0};
    toast(`${add} added, ${upd} updated, ${skip} skipped`+(csOk?`. CSUP set for ${csOk} center(s) (all sheets)`:'')+(csBad?`. ${csBad} CSUP number(s) not saved (${MOBILE_RULE})`:'')+(csNo?`. CSUP not changed: only Super Admin / Admin can (${csNo} rows)`:'')+(oc.moved?`. ${oc.moved} filled operator row(s) moved into free rows (OP count went down)`:'')+(oc.hidden?`. ${oc.hidden} filled operator row(s) are hidden: more filled operators than the new OP count (they come back if the count goes up)`:'')+(skipped.length?`. Columns for ${skipped.join(', ')} were ignored: ${skipped.length>1?'those dates are':'that date is'} not in this project's exam dates. Add ${skipped.length>1?'them':'it'} in the project details and upload again.`:''),!!skipped.length); render();
  }catch(err){ toast('Error: '+err.message,true); } }; rd.readAsArrayBuffer(f);
}
function setCF(i,k,v){ const p=getP(S.pid); db.sheets[p.code][curSvc(p)][i][k]=v; save(); if(k==='vc'||k==='jvc') bioRefresh(); }
function exportBio(code){
  const p=getP(code), cols=bioCols(p,false), list=lst(p), vi=visIdx(centerListName(curSvc(p)),cols,p);   // the columns shown on screen
  if(!list.length) return toast('No centers to export.',true);
  const aoa=[...(cols.groups?[grpCells(cols,vi)]:[]),vi.map(j=>cols[j].sh||cols[j][0]),...list.map((c,i)=>{ const x=calcCenter(p,c); return vi.map(j=>cols[j][1](c,x,i)); })];
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(aoa),'Center List'); XLSX.writeFile(wb,fsafe(code)+'_'+curSvc(p).toLowerCase()+'_center_list.xlsx');
}


/* Templates come pre-filled with what is already saved, so an upload only needs the changes. */
function tplRows(k,role){
  const E=db.employees||[], p=getP(S.pid), nm=id=>(E.find(e=>e.id===id)||{}).name||'';
  if(k==='ppl') return E.filter(e=>e.role===role).map(e=>[e.name,e.id,e.contact||e.mobile||'',e.email||'']);
  if(k==='am') return E.filter(e=>e.role===(role||'Area Manager')).map(e=>[e.name,e.doj||'',e.contact||e.mobile||'',e.email||'',e.aadharMask||'',e.vendor||'',e.photo||'']);
  if(k==='vc') return (db.vcm||[]).map(v=>[v.code,v.holder||'',v.contact||'',v.email||'',v.gst||'',v.vname||'',v.zm||'',v.vm||'',v.service||'',v.status||'Active',...VC_RATES.map(([k])=>v[k]||'')]);
  if(k==='zm') return (db.zml||[]).map(r=>[r.state,r.zm,r.mobile||'',r.email||'',r.status||'Active']);
  if(k==='vcl') return (db.vcl||[]).map(r=>[r.state,r.vc]);
  if(k==='vco') return (db.vco||[]).map(r=>[r.state,r.city||'',r.name,r.mobile||'',r.email||'',r.status||'Active']);
  if(!p) return [];
  if(k==='alloc') return lst(p).map(c=>{ const [n,m]=splitNN(c.ch), [cn,cm]=splitNN(csupOf(p,c)); return [c.code,c.vc||'',c.zm||'',n,m,c.cha||'',c.contact||'',cn,cm]; });
  if(k==='opb'){
    const st=(db.opc||{})[p.code+'|'+curSvc(p)+'|Operator Calling']||{}, as=asgMap(p), out=[], L=lst(p), calc=L.map(c=>calcCenter(p,c));
    for(let d=0;d<projDays(p);d++) L.forEach((c,i)=>{   // all operators of exam date 1 first, then date 2
      const dy=calc[i].days[d], a=as[c.code]||{}, rm=a.rmN!==undefined&&!a.rm?a.rmN:nm(a.rm), am=nm(a.am);
      for(let n=1;n<=(dy?dy.m:0);n++){ const o=st[c.code+'|'+d+'|'+n]||{}; out.push([c.code,dayIso(p,d),n,rm,am,o.name||'',o.num||'',o.aad||'']); }
    });
    return out;
  }
  return [];
}

/* ---- [13.4] Exam dates are edited in the project details. Everything saved per date follows the date, not its position. ---- */
function dateDataCount(code,oldD,idxs){   // how much entered data sits on the given date positions
  let n=0; const sh=db.sheets[code]||{};
  Object.keys(sh).forEach(sv=>(sh[sv]||[]).forEach(c=>{ idxs.forEach(d=>{ if(((c.cd||[])[d]||[]).some(v=>+v>0)) n++; if(c['mf'+d]) n++; Object.keys(c.up||{}).forEach(k=>{ const m=k.match(/ D(\d+)( S\d+)?$/); if(m&&+m[1]===d+1) n++; }); }); }));
  Object.keys(db.opc||{}).forEach(k=>{ if(!k.startsWith(code+'|')) return; const sheet=k.split('|').slice(2).join('|'); if(sheet!=='Operator Calling'&&sheet!=='Exam day Calling') return; Object.keys(db.opc[k]).forEach(rk=>{ if(idxs.includes(+rk.split('|')[1])) n++; }); });
  return n;
}
function remapDates(code,oldD,newD){
  const mp=oldD.map(d=>newD.indexOf(d)), sh=db.sheets[code]||{};
  Object.keys(sh).forEach(sv=>(sh[sv]||[]).forEach(c=>{
    if(Array.isArray(c.cd)){ const nc=newD.map(()=>[]); c.cd.forEach((row,od)=>{ if(mp[od]>=0) nc[mp[od]]=row; }); c.cd=nc; }
    const mf={}; Object.keys(c).forEach(k=>{ const m=k.match(/^mf(\d+)$/); if(m){ mf[+m[1]]=c[k]; delete c[k]; } });
    Object.keys(mf).forEach(od=>{ if(mp[od]>=0) c['mf'+mp[od]]=mf[od]; });
    if(c.up){ const up={}; Object.keys(c.up).forEach(k=>{ const m=k.match(/^(OP Count D|Max Day D)(\d+)(.*)$/); if(!m){ up[k]=c.up[k]; return; } const nd=mp[+m[2]-1]; if(nd>=0) up[m[1]+(nd+1)+m[3]]=c.up[k]; }); c.up=up; }
  }));
  Object.keys(db.opc||{}).forEach(k=>{ if(!k.startsWith(code+'|')) return; const sheet=k.split('|').slice(2).join('|'); if(sheet!=='Operator Calling'&&sheet!=='Exam day Calling') return;
    const out={}; Object.keys(db.opc[k]).forEach(rk=>{ const a=rk.split('|'), nd=mp[+a[1]]; if(nd>=0){ a[1]=nd; out[a.join('|')]=db.opc[k][rk]; } }); db.opc[k]=out; });
}
