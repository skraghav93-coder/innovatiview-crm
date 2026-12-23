/* [18] GUARD / OP LIST - project details copy, operator bulk upload, Guard List and OP List */
/* ===== [18.1] Copy project details, operator bulk upload, Guard List and OP List row totals ===== */
function dl(blob,name){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),2000); }
function copyDet(code,kind){
  const p=getP(code), rows=detRows(p);
  const html=`<html><head><meta charset="utf-8"><title>${esc(projTitle(p))}</title></head><body style="font-family:Arial"><h2>${esc(projTitle(p))}</h2><table border="1" cellpadding="6" style="border-collapse:collapse">${rows.map(([l,v])=>`<tr><td><b>${esc(l)}</b></td><td>${esc(v).replace(/\n/g,'<br>')}</td></tr>`).join('')}</table></body></html>`;
  if(kind==='doc') return dl(new Blob([html],{type:'application/msword'}),fsafe(p.code)+'_details.doc');
  if(kind==='pdf'){ const w=window.open('','_blank'); if(!w) return toast('Allow pop-ups, then choose Save as PDF in the print window.',true); w.document.write(html+'<script>onload=function(){print()}<\/script>'); w.document.close(); return; }
  const cv=document.createElement('canvas'), ctx=cv.getContext('2d'), W=900, pad=24, lw=260; ctx.font='14px sans-serif';
  const wrap=(t,mw)=>{ const out=[]; String(t).split('\n').forEach(par=>{ let line=''; par.split(' ').forEach(wd=>{ const tt=line?line+' '+wd:wd; if(ctx.measureText(tt).width>mw&&line){ out.push(line); line=wd; } else line=tt; }); out.push(line); }); return out; };
  const L=rows.map(([l,v])=>[l,wrap(v,W-lw-pad*2-10)]), H=pad*2+40+L.reduce((a,[,ls])=>a+Math.max(1,ls.length)*20+12,0);
  cv.width=W; cv.height=H; ctx.fillStyle='#fff'; ctx.fillRect(0,0,W,H); ctx.fillStyle='#1a237e'; ctx.font='bold 18px sans-serif'; ctx.fillText(projTitle(p),pad,pad+8);
  let y=pad+40; ctx.font='14px sans-serif';
  L.forEach(([l,ls])=>{ ctx.fillStyle='#555'; ctx.fillText(l,pad,y+14); ctx.fillStyle='#111'; ls.forEach((t,i)=>ctx.fillText(t,pad+lw,y+14+i*20)); const h=Math.max(1,ls.length)*20+12; ctx.strokeStyle='#e3e6ee'; ctx.beginPath(); ctx.moveTo(pad,y+h-2); ctx.lineTo(W-pad,y+h-2); ctx.stroke(); y+=h; });
  cv.toBlob(async b=>{ try{ await navigator.clipboard.write([new ClipboardItem({'image/png':b})]); toast('Project details copied as an image.'); }catch(e){ dl(b,fsafe(p.code)+'_details.png'); toast('Clipboard not available, so the image was downloaded.'); } });
}
/* [26.12] RM / AM names in an upload: employee ID, or the name ignoring case, spaces, dots and doubled letters (GUSSAIN = Gusain),
   or a first name / start of the name that fits exactly one person (DIVYANSH = Divyansh Choubey). NEED AM, NA, -, TBD = leave as it is. */
const EMP_SKIP=/^(need\s*(rm|am)|na|n\/a|nil|none|-+|tbd|not\s*assigned|to\s*be\s*assigned)$/i;
function empMatch(L,t){
  t=String(t||'').trim(); if(!t||EMP_SKIP.test(t)) return {skip:1};
  const N=x=>String(x||'').toLowerCase().replace(/[.\s]+/g,' ').trim(), D=x=>N(x).replace(/(.)\1+/g,'$1'), n=N(t), d=D(t);
  let e=L.find(x=>String(x.id||'').toLowerCase()===n)||L.find(x=>N(x.name)===n)||L.find(x=>D(x.name)===d); if(e) return {e};
  const m=L.filter(x=>N(x.name).startsWith(n+' ')||D(x.name).startsWith(d+' ')); if(m.length===1) return {e:m[0],loose:1};
  return {miss:1,many:m.length>1};
}
function uploadOpBulk(){ readRows('obfile',rows=>{
  const p=getP(S.pid), cm=cmapOf(p), key=p.code+'|'+curSvc(p)+'|Operator Calling', nd=projDays(p);
  const rmE=rmEmps(), amE=amEmps();
  const dayOf=v=>{ if(v===undefined||v==='') return -1; let t=String(v).trim(); if(/^\d{5}$/.test(t)) t=new Date(Math.round((+t-25569)*864e5)).toISOString().slice(0,10); for(let d=0;d<nd;d++) if(t===dayIso(p,d)||t.toLowerCase()===dayLbl(p,d).toLowerCase()) return d; return -2; };
  db.opc=db.opc||{}; const st=(db.opc[key]=db.opc[key]||{}); const as=asgMapW(p), cnt={}, missR=new Map(), missA=new Map(), loose=new Set(); let ok=0,nc=0,nrm=0,nam=0,nbd=0,nbm=0;
  rows.forEach(r=>{
    const c=T(r['Center Code']); if(!cm.get(c)){ nc++; return; }
    const rn=T(r['RM Name']), an=T(r['AM Name']), a=(as[c]=as[c]||{});
    if(rn){ const m=empMatch(rmE,rn); if(m.e){ a.rm=m.e.id; delete a.rmN; if(m.loose) loose.add(rn+' → '+m.e.name); } else if(m.miss){ nrm++; missR.set(rn,(missR.get(rn)||0)+1); } }
    if(an){ const m=empMatch(amE,an); if(m.e){ a.am=m.e.id; a.amId=m.e.id; if(m.loose) loose.add(an+' → '+m.e.name); } else if(m.miss){ nam++; missA.set(an,(missA.get(an)||0)+1); } }
    const nm=T(r['Biometric Operator Name']), ad=T(r['Aadhar Card No.']??r['Aadhar card No.']); let no=T(r['Biometric Operator Number']);
    if(no&&!mobileOk(no)){ nbm++; no=''; } else if(no) no=normMobile(no);   // 10 digit mobile rule: a wrong number is left out (the rest of the row is kept)
    if(!(nm||no||ad)) return;
    cnt[c]=(cnt[c]||0)+1; const n=+r['OP #']||cnt[c], dd=dayOf(r['Exam Date']); if(dd<0){ nbd++; return; }   // every row needs its exam date: nothing is applied to all dates at once
    (dd>=0?[dd]:Array.from({length:nd},(_,d)=>d)).forEach(d=>{ const k=`${c}|${d}|${n}`, o=(st[k]=st[k]||{}); if(nm) o.name=nm; if(no){ if(normMobile(o.num||'')!==no) opNumReset(p,k,o); o.num=no; } if(ad) o.aad=ad; }); ok++; });
  save(); toast(`${ok} operator rows added and being saved (watch the status at the top). Not found - centers: ${nc}, RM: ${nrm}, AM: ${nam}; bad dates: ${nbd}`+(nbm?`; ${nbm} operator number(s) left out (not a 10 digit mobile)`:''),!!(nc||nrm||nam||nbd||nbm)); render();
  if(missR.size||missA.size||loose.size){ const li=(m,role)=>[...m].map(([n,k])=>`<li><b>${esc(n)}</b> (${k} rows): no ${role} with this name or ID in People DB; these centers keep their earlier ${role}</li>`).join('');
    openModal('Operator upload - names to check',`${missR.size||missA.size?`<p>Not matched, so not applied:</p><ul>${li(missR,'RM')}${li(missA,'AM')}</ul><p class="muted">Use the name as in People DB (or the employee ID), then upload again.</p>`:''}${loose.size?`<p>Matched by first name or spelling, please check:</p><ul>${[...loose].map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}`,'<button class="btn or" onclick="closeModal()">OK</button>'); } }); }
const splitNN=s=>{ const m=String(s||'').match(/^(.*?)[\s\-–:,]*([+\d][\d\s-]{7,})$/); return m?[m[1].trim(),m[2].replace(/\D/g,'')]:[String(s||'').trim(),'']; };
const pct=(n,d)=>d?(n*100/d).toFixed(2)+'%':'0.00%', mx0=(a,b)=>Math.max(0,a-b), NM=v=>+v||0;
function groupRows(p,svc){
  const S0=S.svc; S.svc=svc;
  try{
    const g=new Map(), O=db.opc||{}, st=O[p.code+'|'+svc+'|Operator Calling']||{}, mk=O[p.code+'|'+svc+'|Mock Calling']||{}, tv=O[p.code+'|'+svc+'|TV Data Download Calling']||{}, sheetKey=p.code+'|'+svc;
    lst(p).forEach(c=>{ const k=[c.state||'',c.city||'',c.vc||''].join('|'); let o=g.get(k); if(!o){ o={k,state:c.state||'',city:c.city||'',vc:c.vc||'',centers:[]}; g.set(k,o); } o.centers.push(c); });
    return [...g.values()].map(o=>{
      const a={tc:o.centers.length,u18:0,man:0,rec:0,sup:0,opr:0,going:0,rej:0,nc:0,hconf:0,sqo:0,sqd:[],mock:0,dev:0,dd:0,tr:0,less:0,zero:0,done:0,need:[]};
      o.centers.forEach(c=>{ const x=calcCenter(p,c); a.man+=x.all;
        x.days.forEach((dy,d)=>{ a.need[d]=(a.need[d]||0)+dy.m; for(let n=1;n<=dy.m;n++){ const r=st[`${c.code}|${d}|${n}`]; if(!r) continue;
          if(r.name){ a.rec++; if(n===1) a.sup++; else a.opr++; const ag=opAge(r); if(ag!==''&&ag<18) a.u18++; }   /* OP 1 is the Supervisor / Head Guard; u18: under 18 by the SeQRView date of birth */
          const bs=bcsOf(r); if(bs){ a.done++; if(bs==='Going'){ a.going++; if(n===1) a.hconf++; } else if(bs==='Denied to work') a.rej++; else if(BCS_NC.includes(bs)) a.nc++; }
          if(opOnb(r)){ a.sqo++; a.sqd[d]=(a.sqd[d]||0)+1; } } });
        if((mk[c.code]||{}).ma==='Yes') a.mock++; const t=tv[c.code]||{}; a.dev+=NM(x.tab); a.dd+=NM(t.dd); a.tr+=NM(t.trd); if(t.dd!==undefined&&t.dd!=='') a.less+=mx0(x.all,NM(t.dd)); if(!NM(t.dd)) a.zero++; });   /* zero: no device data downloaded (TV Data Download) */
      const f0=o.centers[0]||{}, v=(db.vcm||[]).find(x=>x.code===o.vc)||{}, ch=splitNN((o.centers.find(c=>c.ch)||{}).ch), asOf=c=>asgMap(p,svc)[c.code]||{}, uq=f=>[...new Set(o.centers.map(c=>f(asOf(c))).filter(Boolean))], emp=id=>db.employees.find(e=>e.id===id)||{};
      const row={...o,a,svc,sk:sheetKey,vname:v.holder||'',vcn:[...new Set(o.centers.map(vcoName).filter(Boolean))].join(', '),vnum:v.contact||(o.centers.find(c=>c.contact)||{}).contact||'',vm:(o.centers.find(c=>c.zm)||{}).zm||'',chn:ch[0],chno:ch[1],
        vemail:v.email||'',pmIds:((p.pmBy||{})[svc]||[]).slice(),rmIds:uq(x=>x.rm),amIds:uq(x=>x.am),...((O[sheetKey+'|'+S.gs]||{})[o.k]||{})};
      row.$rm=grpSlotText('rm',row,p); row.$am=grpSlotText('am',row,p);   /* slot names or people, joined with / (allocation.js) */ row.amId2=row.amIds.join(' / ');
      /* PM Name: the PM chosen for this row (when the service has several PMs), otherwise every PM of the service */
      row.$pm=row.pmIds.includes(row.pm_selected)?(emp(row.pm_selected).name||row.pm_selected):row.pmIds.map(id=>emp(id).name||id).join(', '); row.pm=row.$pm; return row; });
  } finally { S.svc=S0; }
}
let GRPC={cols:[],rows:[],store:''};
/* RM Name dropdown: Regional Managers and Sr AMs; AM Name dropdown: Area Managers and Sr AMs (Sr AM listed as "Name (Sr AM)") */
const rmEmps=()=>db.employees.filter(e=>isRMRole(e.role)&&e.status!=='Inactive').sort((a,b)=>String(a.name).localeCompare(b.name)), amEmps=()=>db.employees.filter(e=>isAMRole(e.role)&&e.status!=='Inactive').sort((a,b)=>String(a.name).localeCompare(b.name));
/* ---- [18.2] Guard List / OP List: dropdown values, and who edits which column ----
   who: 'pmrm' = Project Manager and RM (Vendor Manager keeps editing them too), 'pmrmx' = Project Manager and RM only (not the Vendor Manager),
        'rm' = RM only, 'pm' = Project Manager only,
        'scm' = a special login given that column (the SCM team); no who = Vendor Manager as before. Super Admin and Admin edit every column.
   t:   'date' calendar, 'mob' 10 digit mobile, 'pin' 6 digit PIN code; otherwise free text, or a dropdown when values are given. */
const LIST_STATUS=['Sharing','Not Sure','Received','Partial received','Only Supervisor Received','Not Connected','Payment Issue','Mail not received','Wrong Number','Denied to work'];
const SHARED=['Shared','Not Shared'], EXPF=['Experience','Fresher'], YESNO=['Yes','No'], RATING=['1','2','3','4','5'];
const GROUP_ST=['Created by vendor','Not Created by vendor','AM Created (Team not added by Vendor)','AM created (Team added)','Other'];
const DEV_DIST=['Distribution done to supervisor','Partial done','Distribution done (Op & SUP)','Distribution Pending','On Going','Other','Material Not Delivered'];
const RATE_RM=['Manpower details received on time','Replacement provided','Mock Rating','Manpower training done','Unique OP profiles / Center'];
const PMRM={who:'pmrm'}, PMRM_D={who:'pmrm',t:'date'}, PMRM_M={who:'pmrm',t:'mob'}, PMRM_P={who:'pmrm',t:'pin'};
/* 'pmrmx': Project Manager and RM only - the Vendor Manager (ZM / VM / VC) sees but does not change (OP List, Dec 2026) */
const PMRX={who:'pmrmx'}, PMRX_M={who:'pmrmx',t:'mob'}, PMRX_P={who:'pmrmx',t:'pin'};
/* operators needed in a row: the manpower less the one Supervisor of each center */
const opNeed=r=>mx0(r.a.man,r.a.tc);
/* the list's columns, with the quick columns (Super Admin / Admin) put in */
function grpCols(kind){ const base=grpCols0(kind); if(typeof cxInject!=='function') return base; window.CX_HEADS=base.map(k=>k[0]);
  return cxInject(kind==='guard'?'Guard List':kind==='cso'?'CSO List':'OP List',curP||getP(S.pid),base,true); }
function grpCols0(kind){
  const seenK={}, gslug=h=>String(h).toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,50)||'field';
  /* stored fields are named after their label, so a saved value never moves when columns are added or reordered */
  const m=(h,o,meta)=>{ let k=gslug(h); if(/^[0-9]/.test(k)) k='c_'+k; seenK[k]=(seenK[k]||0)+1; if(seenK[k]>1) k+='_'+seenK[k]; return meta?[h,k,o||undefined,meta]:[h,k,o]; }, f=(h,fn)=>[h,null,fn], A=r=>r.a, emp=id=>db.employees.find(e=>e.id===id)||{};
  const rm=['RM Name','$rm'], am=['AM Name','$am'], pm=['PM Name','$pm'];
  const amF=(h,k)=>f(h,r=>(r.amIds||[]).map(id=>emp(id)[k]||'').filter(Boolean).join(' / '));
  const common=[f('Project Code',()=>pcodeOf(curP)),f('State',r=>r.state),f('City',r=>r.city),f('Vendor Name',r=>r.vname),f('Vendor Number',r=>r.vnum)];
  const csr=(dock,x)=>x?[m('CSR Consignee Name',null,PMRX),m('CSR Consignee Contact No.',null,PMRX_M),m('ADDRESS / WITH PIN CODE',null,PMRX),m('PIN CODE',null,PMRX_P),m('Ready for Dispatch',YESNO,PMRX),m(dock,null,PMRX)]
    :[m('CSR Consignee Name',null,PMRM),m('CSR Consignee Contact No.',null,PMRM_M),m('ADDRESS / WITH PIN CODE',null,PMRM),m('PIN CODE',null,PMRM_P),m('Ready for Dispatch',YESNO,PMRM),m(dock,null,PMRM)];
  /* a calculated column the Vendor Manager may overwrite (empty = calculated again): SUP / OP Pending As per VM */
  const fv=(h,ov,fn)=>[h,null,r=>{ const t=r[ov]; return t!==undefined&&t!==null&&String(t).trim()!==''?t:fn(r); },{who:'vm',ov}];
  /* [37] Total Supervisor / OP Received: counted from Operator Calling, PM / RM may type the real figure (empty = counted again) */
  const fvr=(h,ov,fn)=>[h,null,r=>{ const t=r[ov]; return t!==undefined&&t!==null&&String(t).trim()!==''?t:fn(r); },{who:'pmrmx',ov}];
  const supR=r=>{ const t=r.sup_recv; return t!==undefined&&t!==null&&String(t).trim()!==''?NM(t):A(r).sup; }, opR=r=>{ const t=r.op_recv; return t!==undefined&&t!==null&&String(t).trim()!==''?NM(t):A(r).opr; };
  const rates=()=>[...RATE_RM.map(h=>m(h,RATING,{who:'rm'})),m('Device Damages / Losses / delays',RATING,{who:'scm'}),m('Over all Rating',RATING,{who:'pm'})];
  const vEmail=f('Vendor Email',r=>r.vemail||r.vendor_email||'');   // looked up from the Vendor DB (an older typed value shows while the Vendor DB has none)
  /* CSO: one kind of person (no Supervisor / Operator split) and nothing from TV data download, transactions or Mock */
  if(kind==='cso') return [...common,f('VC Name',r=>r.vcn),f('VM Name',r=>r.vm),f('City head Name',r=>r.chn),f('City head Number',r=>r.chno),f('Days Total Center',r=>A(r).tc),f('Total CSO Required',r=>A(r).man),
    ...Array.from({length:Math.min(projDays(curP),8)},(_,d)=>f(dayLbl(curP,d),r=>A(r).need[d]||0)),
    ['Total CSO as per VM','ovm'],fv('CSO Pending As per VM','cso_pending_vm',r=>mx0(NM(r.ovm)||A(r).man,A(r).rec)),f('Total CSO Received',r=>A(r).rec),f('Pending CSO',r=>mx0(NM(r.ovm)||A(r).man,A(r).rec)),
    f('Pending CSO %',r=>pct(mx0(NM(r.ovm)||A(r).man,A(r).rec),NM(r.ovm)||A(r).man)),f('CSO Google Sheet',r=>A(r).rec),f('CSO Pending As per Google Sheet',r=>mx0(A(r).man,A(r).rec)),
    f('Going',r=>A(r).going),f('Reject',r=>A(r).rej),f('Not Connect',r=>A(r).nc),f('Total Calling Done',r=>A(r).done),f('Total Calling Pending',r=>mx0(A(r).rec,A(r).done)),f('SeqrView Onboard',r=>A(r).sqo),
    m('CSO List Status',LIST_STATUS,PMRX),m('Candidate Login',SHARED,PMRX),m('Staff Login',SHARED,PMRX),m('Remarks',null,PMRX),pm,m('RM Mapping',null,PMRX),m('AM Mapping',null,PMRX),rm,['AM ID','$amid'],am,amF('AM Number','contact'),amF('AM Email','email'),
    m('Experience/Fresher',EXPF,PMRX),m('Group Created',GROUP_ST,PMRX),m('Training date',null,PMRM_D),m('Training Time / Remarks',null,PMRX),m('CSR Status',null,PMRX),m('Handover Audit Date',null,PMRX),m('Max CSO List Received',null,PMRX),
    ...RATE_RM.filter(h=>!/mock/i.test(h)).map(h=>m(h.replace('Unique OP profiles','Unique CSO profiles'),RATING,{who:'rm'})),m('Over all Rating',RATING,{who:'pm'}),vEmail,m('ACH Email'),
    f('SeqrView Onboard %',r=>pct(A(r).sqo,A(r).rec)),...Array.from({length:Math.min(projDays(curP),8)},(_,d)=>f('SeqrView Onboard Day'+(d+1),r=>A(r).sqd[d]||0)),f('Age < 18',r=>A(r).u18)];   /* under 18 by the SeQRView date of birth (Operator Calling) */
  if(kind==='guard') return [...common,f('VM Name',r=>r.vm),f('City Head Name',r=>r.chn),f('City head Number',r=>r.chno),f('Total Center',r=>A(r).tc),f('Total Manpower',r=>A(r).man),
    fv('H G Pending','h_g_pending_vm',r=>mx0(NM(r.hvm)||A(r).tc,A(r).sup)),fv('All G Pending','all_g_pending_vm',r=>mx0(NM(r.gvm)||A(r).man,A(r).rec)),['Total H Guard as per VM','hvm'],['Total Guard as per VM','gvm'],
    f('Total Head Guards Recieved',r=>A(r).sup),f('Total Guards Recieved',r=>A(r).rec),f('Pending Head Guards',r=>mx0(NM(r.hvm)||A(r).tc,A(r).sup)),f('Pending Guards',r=>mx0(NM(r.gvm)||A(r).man,A(r).rec)),
    f('H Guards - Google Sheet',r=>A(r).sup),f('Guards Google Sheet',r=>A(r).rec),f('H Guards pending - as per Google Sheet',r=>mx0(A(r).tc,A(r).sup)),f('Guards Pending As per Google Sheet',r=>mx0(A(r).man,A(r).rec)),
    f('Pending Guards (%)',r=>pct(mx0(NM(r.gvm)||A(r).man,A(r).rec),NM(r.gvm)||A(r).man)),f('H Guard Confirmed',r=>A(r).hconf),f('Going',r=>A(r).going),f('Reject',r=>A(r).rej),f('Not Connect',r=>A(r).nc),f('Calling Pending',r=>mx0(A(r).rec,A(r).done)),
    f('SeqrView Onboard',r=>A(r).sqo),m('List Status',LIST_STATUS,PMRX),m('Candidate Login',SHARED,PMRX),m('Staff Login',SHARED,PMRX),m('Vendor rating'),m('Uniform Status'),m('Mail Status'),pm,m('AM Mapping',null,PMRX),rm,['AM ID','$amid'],am,amF('AM Number','contact'),amF('AM Email','email'),
    m('Experience/Fresher',EXPF,PMRX),f('Mock Done',r=>A(r).mock),f('Pending Mock',r=>mx0(A(r).tc,A(r).mock)),f('Pending Mock %',r=>pct(mx0(A(r).tc,A(r).mock),A(r).tc)),
    m('Mock Issues With Vendor'),m('Mock Date',null,PMRM_D),m('Mock Time / Remarks',null,PMRX),m('Remarks',null,PMRX),m('GP Remarks'),...csr('Docate Number',1),
    m('CSR Status',null,PMRX),m('Handover Audit Date',null,PMRX),...['Uniform Remarks','Training Video Recieved','Training Video Date'].map(h=>m(h)),m('Training date',null,PMRM_D),m('Training Time / Remarks',null,PMRX),
    ...['Head Guard Count','Frisking Done Sticker Delivery','Frisking Done Sticker Delivery Status RM'].map(h=>m(h)),m('Distribution Status',DEV_DIST,PMRX),m('Other Remarks - Distribution',null,PMRX),m('Group Created',GROUP_ST,PMRX),
    ...['Deduction Shared','Deduction Remarks Others','Final Deduction Remarks','Final Deduction Remarks Others'].map(h=>m(h)),m('Max Guard List',null,PMRX),m('PM Remarks'),f('Age Less Than 18',r=>A(r).u18),...rates(),vEmail,m('ACH Email'),
    f('SeqrView Onboard %',r=>pct(A(r).sqo,A(r).rec)),...Array.from({length:Math.min(projDays(curP),8)},(_,d)=>f('SeqrView Onboard Day'+(d+1),r=>A(r).sqd[d]||0)),m('Super viser No Saved'),m('City Head No Saved'),m('Intraactive Video')];
  return [...common,f('VC Name',r=>r.vcn),f('VM Name',r=>r.vm),f('City head Name',r=>r.chn),f('City head Number',r=>r.chno),f('Days Total Center',r=>A(r).tc),f('Max All Days',r=>A(r).man),
    ...Array.from({length:Math.min(projDays(curP),8)},(_,d)=>f(dayLbl(curP,d),r=>A(r).need[d]||0)),
    fv('SUP Pending As per VM','sup_pending_vm',r=>mx0(NM(r.svm)||A(r).tc,A(r).sup)),fv('OP Pending As per VM','op_pending_vm',r=>mx0(NM(r.ovm)||opNeed(r),A(r).opr)),f('SeqrView Onboard',r=>A(r).sqo),['Total Supervisor as per VM','svm'],['Total OP as per VM','ovm'],
    fvr('Total Supervisor Received','sup_recv',r=>A(r).sup),fvr('Total OP Received','op_recv',r=>A(r).opr),f('Pending Supervisor',r=>mx0(NM(r.svm)||A(r).tc,supR(r))),f('Pending OP',r=>mx0(NM(r.ovm)||opNeed(r),opR(r))),
    f('Supervisor Google Sheet',r=>A(r).sup),f('OP Google Sheet',r=>A(r).opr),f('Supervisor pending - as per Google Sheet',r=>mx0(A(r).tc,A(r).sup)),f('OP Pending As per Google Sheet',r=>mx0(opNeed(r),A(r).opr)),f('Supervisor Confirmed',r=>A(r).hconf),f('Going',r=>A(r).going),f('Reject',r=>A(r).rej),f('Not Connect',r=>A(r).nc),f('Calling/ Mnp Pending',r=>mx0(A(r).rec,A(r).done)),
    f('Pending %',r=>pct(mx0(NM(r.ovm)||opNeed(r),A(r).opr),NM(r.ovm)||opNeed(r))),f('# Device',r=>A(r).dev),f('# Devices Data Download',r=>A(r).dd),f('# Pending Download',r=>mx0(A(r).dev,A(r).dd)),f('# Devices Transaction Done',r=>A(r).tr),f('# Pending Transaction',r=>mx0(A(r).dev,A(r).tr)),f('Less Than OP',r=>A(r).less),
    f('Center with 0 Login',r=>A(r).zero),f('Total Calling Done',r=>A(r).done),f('Total Calling Pending',r=>mx0(A(r).rec,A(r).done)),m('Operator List Status',LIST_STATUS,PMRX),m('Candidate Login',SHARED,PMRX),m('Staff Login',SHARED,PMRX),m('Remarks',null,PMRX),pm,m('RM Mapping',null,PMRX),m('AM Mapping',null,PMRX),rm,['AM ID','$amid'],am,amF('AM Number','contact'),amF('AM Email','email'),
    m('Experience/Fresher',EXPF,PMRX),m('Group Created',GROUP_ST,PMRX),f('Mock Done',r=>A(r).mock),f('Pending Mock',r=>mx0(A(r).tc,A(r).mock)),f('Pending Mock %',r=>pct(mx0(A(r).tc,A(r).mock),A(r).tc)),
    m('Mock Date',null,PMRM_D),m('Mock Time / Remarks',null,PMRX),m('Device Distribution',DEV_DIST,PMRX),m('Device distribution Remarks',null,PMRX),m('Training date',null,PMRM_D),m('Training Time / Remarks',null,PMRX),
    ...csr('DOCKET NUMBER',1),m('CSR Status',null,PMRX),m('Handover Audit Date',null,PMRX),m('Max Op List Received',null,PMRX),...rates(),vEmail,m('ACH Email'),
    f('SeqrView Onboard %',r=>pct(A(r).sqo,A(r).rec)),...Array.from({length:Math.min(projDays(curP),8)},(_,d)=>f('SeqrView Onboard Day'+(d+1),r=>A(r).sqd[d]||0)),f('Age < 18',r=>A(r).u18)];   /* operators under 18 by the SeQRView date of birth in Operator Calling */
}
/* May the signed-in person change this column on this row? */
function grpCanEdit(k,r){
  const who=(k[3]||{}).who||'vm', p=GRPC.p;
  if(isSpecial()) return spEdit(S.gs,colKey(p,k[0]));
  if(['Super Admin','Admin'].includes(ROLE)) return true;
  if(ROLE==='Vendor Manager') return who==='vm'||who==='pmrm';
  if(ROLE==='Project Manager') return (who==='pmrm'||who==='pmrmx'||who==='pm')&&svcAllowed(p,GRPC.svc)&&(typeof opMine!=='function'||opMine(p));   // only his own projects (others: view)
  if(ROLE==='RM') return (who==='pmrm'||who==='pmrmx'||who==='rm')&&!!MY_ID&&(r.rmIds||[]).includes(MY_ID);   // an RM edits the rows that hold his centers
  return false;
}
const canPickPM=r=>(r.pmIds||[]).length>1&&!isSpecial()&&(['Super Admin','Admin'].includes(ROLE)||(ROLE==='Project Manager'&&r.pmIds.includes(MY_ID)));   // an allotted PM of the service picks among the service's PMs
const ISO_D=/^\d{4}-\d{2}-\d{2}$/;
function grpInput(k,r){
  const v=String(r[k[1]]??''), t=(k[3]||{}).t||'', key=esc(r.k);
  if(!grpCanEdit(k,r)) return t==='date'&&ISO_D.test(v)?esc(fmtDate(v)):t==='mob'?callCell(v,k[0]):esc(v);
  const was=v&&((Array.isArray(k[2])&&!k[2].includes(v))||(t==='date'&&!ISO_D.test(v)))?`<small class="muted" title="Earlier value">was: ${esc(v)}</small>`:'';
  if(Array.isArray(k[2])) return `<select data-k="${key}" onchange="setGrp(this,'${k[1]}')"><option value=""></option>${k[2].map(o=>`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select>${was}`;
  if(t==='date') return `<input type="date" data-k="${key}" value="${ISO_D.test(v)?esc(v):''}" onchange="setGrp(this,'${k[1]}')">${was}`;
  if(t==='mob') return `<input data-k="${key}" value="${esc(v)}" ${mobAttrs} placeholder="10 digit mobile" onchange="setGrp(this,'${k[1]}','mob')">`;
  if(t==='num') return `<input data-k="${key}" value="${esc(v)}" inputmode="decimal" style="width:100px" onchange="if(this.value.trim()&&!/^-?\\d+(\\.\\d+)?$/.test(this.value.trim())){toast('A number only. &quot;'+this.value+'&quot; was not saved.',true);this.value=this.defaultValue||'';return;}setGrp(this,'${k[1]}')">`;
  if(t==='pin') return `<input data-k="${key}" value="${esc(v)}" inputmode="numeric" maxlength="6" placeholder="6 digit PIN" onchange="setGrp(this,'${k[1]}','pin')">`;
  return `<input data-k="${key}" value="${esc(v)}" onchange="setGrp(this,'${k[1]}')">`;
}
function pmCell(r){
  if(!canPickPM(r)) return esc(r.$pm||'');
  const emp=id=>db.employees.find(e=>e.id===id)||{}, cur=r.pmIds.includes(r.pm_selected)?r.pm_selected:'';
  return `<select data-k="${esc(r.k)}" onchange="setGrp(this,'pm_selected')" title="PM for this row"><option value="">All PMs</option>${r.pmIds.map(id=>`<option value="${esc(id)}" ${id===cur?'selected':''}>${esc(emp(id).name||id)}</option>`).join('')}</select>`;
}
/* ---- [18.3] Guard List / OP List screen, saving a cell, export ---- */
let curP=null, GRPP=0;   // GRPP: page of the Guard List / OP List
function grpView(sheet,svc,title){
  const p=getP(S.pid); S.gs=sheet; curP=p?{...p,days:p?projDays(p):4}:null;
  /* [37] compact head; the tools sit in the right-side panel so the sheet gets the room */
  const gTools=`<div class="qgrp">${pSel(db.projects,"S.pid=this.value;GG={};render()")}<button class="btn ghost" onclick="quickLinks('vendor','${svc}')">Quick links</button></div>`;
  const head=`<div class="ophead"><h2>${title}</h2></div>`;
  if(!p) return head+'<div class="card"><div class="empty">Select a project from the exam box at the top.</div></div>'+qPanel(gTools);
  if(!p.services.includes(svc)) return head+`<div class="card"><div class="empty">This project does not have the ${svc} service.</div></div>`+qPanel(gTools);
  CUR_SHEET={p,sv:svc,sheet}; scheduleCompile();   // the columns of this sheet are saved in the database too
  const rows=groupRows(p,svc), cols=grpCols(sheet==='Guard List'?'guard':svc==='CSO'?'cso':'op'), store=p.code+'|'+svc+'|'+sheet;
  rows.forEach(r=>{ r.$amid=r.amId2; });
  GRPC={cols,rows,store,p,svc};
  const act=Object.keys(GG).filter(k=>GG[k]), vis=rows.filter(r=>act.every(j=>cols[j]&&fmatch(GG[j],opVal(cols[j],r))));
  /* RM / AM show the allocation slots (or the people named on them), set with the Allocate RM / AM button. Each typed column follows grpCanEdit (role, and for an RM his own rows). */
  const cell=(k,r)=>{ if(!k[1]&&k[3]&&k[3].ov&&grpCanEdit(k,r)) return `<input data-k="${esc(r.k)}" value="${esc(r[k[3].ov]??'')}" placeholder="${esc(k[2]({...r,[k[3].ov]:''}))}" inputmode="numeric" title="Empty = calculated" onchange="setGrp(this,'${k[3].ov}')" style="width:80px">`;
    if(!k[1]) return CALLABLE.test(k[0])?callCell(k[2](r),k[0]):esc(k[2](r)); if(k[1]==='$amid') return esc(r.amId2||''); if(k[1]==='$rm') return grpSlotCell('rm',r); if(k[1]==='$am') return grpSlotCell('am',r);
    if(k[1]==='$pm') return pmCell(r); return grpInput(k,r); };
  const vi=visIdx(sheet,cols,p);
  /* 50 rows per page: drawing every row with all its dropdowns at once made switching to this sheet slow */
  const per=50, pages=Math.max(1,Math.ceil(vis.length/per)); if(GRPP>=pages) GRPP=pages-1; const pageRows=vis.slice(GRPP*per,GRPP*per+per);
  const pager=pages>1?`<div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn ghost sm" onclick="GRPP=Math.max(0,GRPP-1);render()">Prev</button><span>Page ${GRPP+1} of ${pages} · ${vis.length} rows</span><button class="btn ghost sm" onclick="GRPP=Math.min(${pages-1},GRPP+1);render()">Next</button></div>`:'';
  const cards=cardsHtml([['Vendors with nothing pending',vis.filter(r=>mx0(NM(r.gvm||r.ovm)||r.a.man,r.a.rec)===0).length],...(svc==='CSO'?[]:[['Mock complete',vis.filter(r=>r.a.tc&&r.a.mock>=r.a.tc).length]]),['SeqrView fully onboarded',vis.filter(r=>r.a.rec&&r.a.sqo>=r.a.rec).length],['Calling done',vis.filter(r=>r.a.rec&&r.a.done>=r.a.rec).length]],vis.length);
  const tip=`One row per state, city and vendor. Counts come from the ${svc} center list${svc==='CSO'?' and Operator Calling':', Operator Calling, Mock Calling and TV Data Download'}. RM and AM come from RM / AM allocation (yellow = slot not named yet). PM and RM fill the status, login, mock, training, distribution and dispatch columns; RM gives the vendor ratings, the PM the overall rating.`;
  return head+`<div class="card opsheet"><div class="ophd"><h3>${esc(title)} - ${esc(projTitle(p))}</h3><span class="hint" tabindex="0" title="${esc(tip)}" aria-label="About this sheet">?</span><div id="opCards">${cards}</div></div><div class="tw" style="max-height:calc(100vh - 210px)"><table><thead><tr>${vi.map((j,pos)=>`<th class="${fzv(pos)}">${fth(cols[j][0],j,'GG','grp','render()','GRPP')}</th>`).join('')}</tr></thead><tbody>${pageRows.map(r=>`<tr data-rk="${esc(r.k)}">${vi.map((j,pos)=>`<td class="${fzv(pos)}" data-label="${esc(cols[j][0])}">${cell(cols[j],r)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${vi.length||1}" class="empty">No rows. Upload the ${svc} center list first.</td></tr>`}</tbody></table></div>${pager}</div>`+qPanel(gTools+`<div class="qgrp">${alcCanPlan(p,svc)?`<button class="btn or" onclick="alcOpen('${svc}','${title}','plan')">Allocate RM / AM</button>`:''}${['Super Admin','Admin','Project Manager','RM'].includes(ROLE)?`<button class="btn ghost" onclick="alcOpen('${svc}','${title}','slots')">RM / AM slots</button>`:''}<button class="btn ghost" onclick="alcOpen('${svc}','${title}','centers')">Center allocation</button><button class="btn ghost" onclick="GG={};GRPP=0;render()">Clear filters</button><button class="btn ghost" onclick="grpExport()">Export to Excel</button>${viewsCtl()}${helpBtn()}${typeof cxBtn==='function'?cxBtn(svc==='CSO'?'CSO List':sheet):''}${typeof vmBtn==='function'?vmBtn(sheet,svc):''}${rows.length&&cols.some(k=>k[1]&&k[1][0]!=='$'&&rows.slice(0,200).some(r=>grpCanEdit(k,r)))?suButton():''}${colsBtn()}${freezeCtl()}</div>`);
}
const vGlist=()=>grpView('Guard List','Frisking','Guard List'), vOlist=()=>grpView('OP List','Biometric','OP List');
/* CSO List: the OP List layout for the CSO service (its centers come from the Bio Center List's JCO columns); stored in op_list with service CSO */
const vClist=()=>grpView('OP List','CSO','CSO List');
function setGrp(el,k,t){
  if(t==='mob'&&checkMobileInput(el)===null) return;   // mobile numbers follow the 10 digit rule
  if(t==='pin'&&el.value.trim()&&!/^[1-9]\d{5}$/.test(el.value.trim())){ toast('A PIN code has 6 digits and does not start with 0. "'+el.value+'" was not saved.',true); el.value=el.defaultValue||''; return; }
  if(k==='pm_selected'){ const r=GRPC.rows.find(x=>x.k===el.dataset.k); if(!r||!canPickPM(r)||(el.value&&!r.pmIds.includes(el.value))) return toast('Only an allotted PM of this service can choose the PM.',true); }
  const st=((db.opc=db.opc||{})[GRPC.store+'']=db.opc[GRPC.store]||{}), key=el.dataset.k; (st[key]=st[key]||{})[k]=el.value.trim(); el.defaultValue=el.value; save();
  if(k==='pm_selected') render(); }
function setGrpRM(el,field){
  const r=GRPC.rows.find(x=>x.k===el.dataset.k); if(!r) return; const as=asgMapW(GRPC.p,GRPC.svc);
  r.centers.forEach(c=>{ const a=(as[c.code]=as[c.code]||{}); if(field==='rm'){ a.rm=el.value; delete a.rmN; } else { a.am=el.value; a.amId=el.value; } });
  save(); render();
}
function grpExport(){
  const {cols:all,rows}=GRPC, act=Object.keys(GG).filter(k=>GG[k]), vis=rows.filter(r=>act.every(j=>fmatch(GG[j],opVal(all[j],r)))), cols=visIdx(S.gs,all,GRPC.p).map(j=>all[j]);   // the columns shown on screen
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([cols.map(k=>k[0]),...vis.map(r=>cols.map(k=>opVal(k,r)))]),S.gs); XLSX.writeFile(wb,fsafe(GRPC.p.code)+'_'+S.gs.replace(/ /g,'_')+'.xlsx');
}
