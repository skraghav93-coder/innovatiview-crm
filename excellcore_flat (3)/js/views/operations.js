/* [14] OPERATIONS - Operator, Mock, TV Data Download and Exam day calling sheets, filters, SeQRView */
/* ===== [14.1] Vendor Team and Operations ===== */
let GF={}, GP=0;
const OTABS=['Operator Calling','Mock Calling','TV Data Download Calling','Exam day Calling','Device master'];
/* Data Download and Device master exist for Biometric only. Frisking and CSO have Operator Calling, Mock Calling and Exam day Calling in the same format. */
const BIO_ONLY_TABS=['TV Data Download Calling','Device master'];
const svcNow=()=>{ const p=typeof getP==='function'?getP(S.pid):null; return p?curSvc(p):'Biometric'; };
const tabOk=(t,svc)=>(svc==='Biometric'||!BIO_ONLY_TABS.includes(t))&&(t==='Device master'?!isSpecial():spSheet(t));   // special logins: only the sheets they were given
const pSel=(ps,fn)=>`<select onchange="${fn}"><option value="">Select project</option>${typeof projOpts==='function'?projOpts(S.pid,ps,projTitle):ps.map(x=>`<option value="${esc(x.code)}" ${x.code===S.pid?'selected':''}>${esc(projTitle(x))}</option>`).join('')}</select>`;
function svcBar(p){
  const cur=curSvc(p);
  return `<div class="seg">${allSvcs(p).map(x=>{ const ok=(!p||p.services.includes(x))&&svcAllowed(p,x); return `<button class="${x===cur&&ok?'on':''}" ${ok?'':'disabled'} onclick="S.svc='${x}';BF={};BP=0;GF={};GP=0;render()">${x}</button>`; }).join('')}</div>`;
}
function vVTeam(){
  const p=getP(S.pid);
  return `<h2>${({Biometric:'Bio',Frisking:'Frisking'})[curSvc(p)]||curSvc(p)} Center List</h2>${svcBar(p)}<div class="card"><div class="row">${pSel(db.projects,"S.pid=this.value;BF={};BP=0;render()")}<button class="btn ghost" onclick="quickLinks('vendor')">Quick links</button></div></div>`+(p&&!spSheet(centerListName(curSvc(p)))?'<div class="empty">Your login does not include the '+esc(centerListName(curSvc(p)))+'.</div>':p?bioCard(p):'<div class="empty">Select a project to open its Guard/Op sheet.</div>');
}
const OPM=[['Biometric Designation','des',['Supervisor','Operator']],['Experience','exp',['Experience','Fresher']],['Biometric Operator Name','name'],['Biometric Operator Number','num'],['Biometric Calling Status','bcs',CALLS],['Biometric has Smartphone/App','app',['Yes','No']],['Mode of Transport','mot',['Self','Public','Arranged by Vendor']],['Reaching Time on Exam','rt'],['Remarks','rem'],['Aadhar card No.','aad'],['Aadhar card No. Valid / Not Valid','aadv',['Valid','Not Valid']],['Selfie Received','selfie',['Yes','No']],['Aadhar Photo','aadp',['Yes','No']],['Gender','gen',['Male','Female','Other']],['Age','age'],['Father Name','fn'],['Date Of Birth','dob'],['Address','addr'],['Manpower Rate','rate'],['Seqrview Address','sqa'],['SeqView Number','sqn'],['SeqrView Onboard','sqo'],['SeqrView DOB','sqd'],['SeqrView Name','sqname'],['New Onboard','newob'],['Training Video Watched','tvw',['Yes','No']],['Video Watched Count','tvc'],['Video Watched Status','tvs'],['Final Status','fin'],['Onboarded','onb'],['New On Boarded','nonb'],['AI Calling','aic']];
/* [14.1b] RM / AM of a center are per service (Biometric, Frisking, CSO each have their own); the Project Manager is per project.
   asgMap(p, svc) = the centers' assignments of one service (read); asgMapW = the same, created for writing. */
const asgMap=(p,svc)=>((db.assign||{})[p.code+'|'+(svc||curSvc(p))])||{};
const asgMapW=(p,svc)=>{ db.assign=db.assign||{}; const k=p.code+'|'+(svc||curSvc(p)); return (db.assign[k]=db.assign[k]||{}); };
/* RM / AM of a center: the person, else the allocation slot not named yet ('RM2', 'AM1') */
const asg=(p,code,svc)=>{ const a=asgMap(p,svc)[code]||{}, nm=id=>(db.employees.find(e=>e.id===id)||{}).name||''; return {rm:(a.rmN!==undefined?a.rmN:nm(a.rm))||a.rmSlot||'',am:nm(a.am),   /* a person only (PE, mails, exports); the AM column shows the AM slot (AM1 ...) when no one is named: opAmCell */amId:a.amId||'',ach:a.ach||'',csup:a.csup||'',dr:a.dr||'',rmSlot:a.rmSlot||'',amSlot:a.amSlot||''}; };
const cmapOf=p=>new Map((lst(p)).map(c=>[c.code,c]));
function opColsOC(p,cm){
  const cc=r=>cm.get(r.c)||{}, F=(h,fn)=>[h,null,fn], M=(h,k,o)=>[h,k,o], C=(h,f,fn)=>[h,'@'+f,fn];
  return [F('Project Code',()=>pcodeOf(p)),F('OP #',r=>r.n),F('Client Code',r=>cc(r).client),F('Center Code',r=>r.c),F('Center Name',r=>cc(r).name),F('City',r=>cc(r).city),F('State',r=>cc(r).state),C('RM Name','$rm',r=>asg(p,r.c).rm),F('AM ID',r=>asg(p,r.c).amId),C('AM Name','$am',r=>{ const g=asg(p,r.c); return g.am||g.amSlot; }),F('Vendor Name',r=>vcOf(cc(r)).holder||''),F('ZM Name',r=>cc(r).zm||''),F('ACH Name & No',r=>cc(r).ch||''),F('Total Shift',r=>{ const dy=(r.x&&r.x.days&&r.x.days[r.d])||{}, sh=Array.isArray(dy.s)&&dy.s.length?dy.s:null;   /* [26.12] shifts where the center has OP count (S1, S2), else by candidates */
    const n=+r.n||0;   /* Operator Calling: OP n works the shifts whose OP count is at least n (S1 9, S2 5: OP 1-5 S1,S2; OP 6-9 S1) */
    return Array.from({length:+p.shifts||1},(_,i)=>(sh?(n?+sh[i]>=n:+sh[i]>0):candAt(cc(r),r.d,i)>0)?'S'+(i+1):'').filter(Boolean).join(','); }),M('Distance','dist'),M('AI Calling Status','aics'),M('Recording URL','rec'),F('Exam Date',r=>dayLbl(p,r.d)),M('SeQRView Status','sqst'),M('SeQRView Onboarded On','sqon'),...OPM.map(a=>a[1]==='des'?F(a[0],r=>desOf(p,r)):M(...a)),F('Key',r=>r.c+(r.des||''))];
}
const opVal=(k,r)=>k[1]&&k[1][0]!=='@'?((typeof sqv==='function'&&sqv(k,r))??r[k[1]]??''):(k[2](r)??'');
const telHref=v=>{ const d=String(v||'').replace(/[^\d+]/g,''); return d?'tel:'+(d.length===10?'+91'+d:d):'#'; };
const PHONE='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';
/* [26.12] Recording URL / AI ETA URL holding an ExcellCore play link (Vocalis: the recording needs the key, so it plays inside ExcellCore) */
const REC_K=['rec','aeu'];
function recCell(k,r){ if(!REC_K.includes(k[1])) return ''; const v=String(r[k[1]]||''), m=v.match(/#rec=([0-9a-f-]{36})/i); if(/^(true|false)$/i.test(v)) return '<span class="muted" title="Play it from Call log">-</span>'; if(!m) return '';
  return `<button type="button" class="btn ghost sm" title="Play the call recording" onclick="aiPlayRec('${m[1]}')">▶ Play</button>`; }
function opInput(k,r){
  if(k[1]&&k[1].startsWith('cx_')&&typeof cxInput==='function'){ const x=cxInput(k,r,`setOp(this,'${k[1]}')`); if(x) return x; }
  const i=`<input data-k="${esc(r.k)}" value="${esc(r[k[1]]||'')}" ${PHK.includes(k[1])?mobAttrs+' placeholder="10 digit mobile"':TIMEK.includes(k[1])?'placeholder="HH:MM" inputmode="numeric" maxlength="8" style="width:90px"':''} onchange="setOp(this,'${k[1]}')">`;
  return PHK.includes(k[1])?`<div style="display:flex;gap:6px;align-items:center">${i}<button type="button" class="btn ghost sm" data-h="${esc(k[0])}" data-rk="${esc(r.k)}" title="Call" aria-label="Call" onclick="aiPopInput(this)">${PHONE}</button></div>`:i;
}
function asgSel(f,r){
  const p=getP(S.pid), a=asgMap(p)[r.c]||{}, cur=f==='rm'?a.rm:a.am, L=f==='rm'?rmEmps():amEmps(), old=(f==='rm'&&!a.rm&&a.rmN)?a.rmN:'', slot=f==='rm'?(!a.rm&&a.rmSlot?a.rmSlot+' (slot)':''):(a.amSlot?a.amSlot+' (slot)':'AM not named');
  return `<select class="asg" data-c="${esc(r.c)}" onchange="setOpAsg(this,'${f}')"><option value="">${old?esc(old)+' (not in DB)':esc(slot)}</option>${L.map(e=>`<option value="${esc(e.id)}" ${e.id===cur?'selected':''}>${esc(e.name)}${isSrAM(e.role)?' (Sr AM)':''}</option>`).join('')}</select>`;
}
function setOpAsg(el,f){ const p=getP(S.pid), pa=asgMapW(p), a=(pa[el.dataset.c]=pa[el.dataset.c]||{}); if(f==='rm'){ a.rm=el.value; delete a.rmN; } else { a.am=el.value; a.amId=el.value; } save(); opRefresh(); }
function setOpC(el,f){ const p=getP(S.pid), pa=asgMapW(p), c=el.dataset.c;
  if(f==='csup'&&typeof csupSet==='function'){ const [n,m]=splitNN(T(el.value)); if(m&&!mobileOk(m)) return toast('CSUP: '+MOBILE_RULE,true); csupSet(p,c,chJoin(n,m)); save(); opRefresh(); return; }   /* [43] CSUP: one value for every service, as on the center list */
  (pa[c]=pa[c]||{})[f]=el.value; save(); opRefresh(); }
function opScan(p,cols,cm,from,per){
  const list=lst(p), st=(db.opc||{})[opK(p)]||{}, act=Object.keys(GF).filter(k=>GF[k]), page=[], cdef=CARDS[S.otab]||null, acc=cdef?cdef.init():null, ex=S.otab==='Exam day Calling', op=S.otab==='Operator Calling'; let total=0;
  const aiO=(typeof AIR!=='undefined'&&AIR[opK(p)])||null;   /* latest AI results from the database, shown over the saved values */
  const push=r=>{ if(aiO){ const o=aiO.get(r.k); if(o) Object.assign(r,o); } if(COLLECT){ if(act.every(j=>j===COLLECT.j||!cols[j]||fmatch(GF[j],opVal(cols[j],r)))) COLLECT(r); return; }   /* filter list: values and counts within the other filters, like Excel */ if(act.length&&!act.every(j=>cols[j]&&fmatch(GF[j],opVal(cols[j],r)))) return; if(cdef) cdef.add(acc,r); if(total>=from&&total<from+per) page.push(r); total++; };
  const byDay=[];   // Operator Calling and Exam day Calling: one block per exam date, so all of date 1 comes first, then date 2
  list.forEach(c=>{ const x=calcCenter(p,c);
    if(!ex&&!op){ push({c:c.code,k:c.code,x,...(st[c.code]||{})}); return; }
    x.days.forEach((dy,d)=>{ const b=(byDay[d]=byDay[d]||[]);
      if(!(+dy.m>0)||(Array.isArray(dy.s)&&dy.s.length&&!dy.s.some(v=>+v>0))) return;   /* [26.12] no OP at this center on this exam date: no rows for that date */
      if(op){ for(let n=1;n<=dy.m;n++){ const k=c.code+'|'+d+'|'+n; b.push({c:c.code,d,n,k,m:dy.m,x,...(st[k]||{})}); } }   // one row per operator, per exam date
      else { const k=c.code+'|'+d; b.push({c:c.code,d,k,m:dy.m,x,...(st[k]||{})}); } }); });   // one row per center, per exam date
  byDay.forEach(b=>(b||[]).forEach(push));
  return {total,page,acc};
}
function opBody(p,cols,cm){
  const per=100, ed=canOpsEdit(), edR=r=>ed&&(typeof opMine!=='function'||opMine(p,r.c)); /* row editable only for the person's own centers (others: read-only) */ let sc=opScan(p,cols,cm,GP*per,per); if(!sc.page.length&&GP>0){ GP=0; sc=opScan(p,cols,cm,0,per); }
  if(S.otab==='Operator Calling') sqLookup(sc.page);
  const edCol=k=>!isSpecial()||spEdit(S.otab,colKey(p,k[0]));   // special logins edit only the columns they were given
  const shown=v=>CALLABLE.test(v[0]);
  const cell=(k,r)=>recCell(k,r)||cell0(k,r);
  const cell0=(k,r)=>!k[1]?(shown(k)?callCell(k[2](r),k[0],r.k):esc(k[2](r))):k[1][0]==='@'?((k[1]==='@$rm'||k[1]==='@$am')?((edR(r)&&!isSpecial()&&S.otab==='Operator Calling'&&canAssign(k[1].slice(2),asgMap(p)[r.c]))?asgSel(k[1].slice(2),r):esc(k[2](r))):(edR(r)&&!isSpecial()&&(k[1]!=='@csup'||canCsup()))?`<input data-c="${esc(r.c)}" value="${esc(k[2](r))}" onchange="setOpC(this,'${k[1].slice(1)}')">`:callCell(k[2](r),k[0],r.k)):((ADMIN_BULK[S.otab]||[]).includes(k[1])||(S.otab==='Operator Calling'&&k[1]==='age'))?`<span class="sqv" title="${k[1]==='age'?'Fetched from SeQRView':'Updated in bulk by an Admin'}">${esc((k[1]==='age'?sqv(k,r):null)??r[k[1]]??'')}</span>`:(k[1]==='sqst'||k[1]==='sqon')?`<span class="sqv" title="From SeQRView">${esc(sqv(k,r)??r[k[1]]??(k[1]==='sqst'?sqStatus(r):''))}</span>`:sqv(k,r)!==null?`<span class="sqv" title="From SeQRView">${esc(sqv(k,r))}</span>`:!(edR(r)&&edCol(k))?(PHK.includes(k[1])?callCell(r[k[1]],k[0],r.k):esc(r[k[1]])):Array.isArray(k[2])?`<select data-k="${esc(r.k)}" onchange="setOp(this,'${k[1]}')"><option value=""></option>${k[2].map(o=>`<option ${o===r[k[1]]?'selected':''}>${esc(o)}</option>`).join('')}${r[k[1]]&&!k[2].includes(r[k[1]])?`<option selected>${esc(r[k[1]])}</option>`:''}</select>`:opInput(k,r);
  const vi=visIdx(S.otab,cols,p);
  /* [37] AI remarks in red / amber / green text; on Operator Calling a "copy" button puts the AI outcome into Biometric Calling Status (never done by itself) */
  const aiCell=(k,r)=>{ const h=cell(k,r); if(!AI_RAG_KEYS.has(k[1])) return h; const v=String(opVal(k,r)||'').trim(); if(!v) return h;
    const cp=k[1]==='aics'&&S.otab==='Operator Calling'&&edR(r)&&!isSpecial()&&BOLNA_CALLS.includes(aiBcsOf(v))?`<button type="button" class="btn ghost sm aicp" title="Copy to Biometric Calling Status" onclick="aiCopyBcs('${esc(r.k)}','${esc(aiBcsOf(v))}')">⧉</button>`:'';
    return `<span class="rag rag-${aiRag(v)}">${h}</span>${cp}`; };
  const rows=sc.page.map(r=>`<tr data-rk="${esc(r.k)}" class="${dupRow(r)}">${vi.map((j,pos)=>`<td class="${fzv(pos)}" data-label="${esc(cols[j][0])}">${aiCell(cols[j],r)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${vi.length||1}" class="empty">No rows. They are created automatically once the Vendor &amp; Guard OP sheet has centers and Operator Ratio is set.</td></tr>`;
  const pages=Math.max(1,Math.ceil(sc.total/per));
  return {rows,cards:opCards(sc),pager:`<button class="btn ghost sm" onclick="GP=Math.max(0,GP-1);opRefresh()">Prev</button><span>Page ${GP+1} of ${pages} · ${sc.total} rows</span><button class="btn ghost sm" onclick="GP=Math.min(${pages-1},GP+1);opRefresh()">Next</button>`};
}
/* [26.12] Redraw the rows after a change. Done just after the edit (so Tab / Enter has moved on first), keeping the table's scroll
   position and the cell the cursor is in - before, the table jumped back to the first column after a number was typed. */
let OP_RF=0;
function opRefresh(){ if(OP_RF) return; OP_RF=setTimeout(()=>{ OP_RF=0; opRefresh0(); },0); }
function opRefresh0(){ const p=getP(S.pid), tb=$('#opB'); if(!p||!tb) return;
  const wrap=tb.closest('.tw'), sl=wrap?wrap.scrollLeft:0, stp=wrap?wrap.scrollTop:0, wy=window.scrollY, ae=document.activeElement;
  let at=null; if(ae&&tb.contains(ae)){ const td=ae.closest('td'), tr=td&&td.parentElement; if(td&&tr) at={row:[...tb.rows].indexOf(tr),col:td.cellIndex,k:ae.dataset&&(ae.dataset.k||ae.dataset.rk),tag:ae.tagName,sel:ae.tagName==='INPUT'?[ae.selectionStart,ae.selectionEnd]:null}; }
  const cm=cmapOf(p), b=opBody(p,opCols(p,cm),cm); tb.innerHTML=b.rows; $('#opPg').innerHTML=b.pager; if($('#opCards')) $('#opCards').innerHTML=b.cards;
  if(wrap){ wrap.scrollLeft=sl; wrap.scrollTop=stp; } if(Math.abs(window.scrollY-wy)>1) window.scrollTo(0,wy);
  if(at){ const tr=(at.k&&[...tb.querySelectorAll('[data-k],[data-rk]')].find(x=>(x.dataset.k||x.dataset.rk)===at.k&&x.closest('td').cellIndex===at.col))?.closest('tr')||tb.rows[at.row], td=tr&&tr.cells[at.col], el=td&&([...td.querySelectorAll('input,select,button')].find(x=>x.tagName===at.tag)||td.querySelector('input,select,button'));
    if(el){ el.focus({preventScroll:true}); if(at.sel&&el.tagName==='INPUT'&&el.type!=='date'){ try{ el.setSelectionRange(at.sel[0],at.sel[1]); }catch(e){} } } } }
/* Read-only cells whose text holds names and numbers get a call button (several numbers: a small list to call each) */
const CALLABLE=/(\bno\.?$|\bnumber\b|name\s*[&/]\s*no|\bno\s*\d*$)/i;
function setOp(el,k){ const p=getP(S.pid), o=(db.opc=db.opc||{}), st=(o[opK(p)]=o[opK(p)]||{}), key=el.dataset.k;
  if(PHK.includes(k)&&checkMobileInput(el)===null) return;   // mobile number cells follow the 10 digit rule
  if(TIMEK.includes(k)){ const t=normTime(el.value); if(t===null){ toast(TIME_RULE+' "'+el.value+'" was not saved.',true); el.value=el.defaultValue||''; return; } el.value=t; el.defaultValue=t; }
  const was=normMobile((st[key]||{})[k]||'');
  (st[key]=st[key]||{})[k]=el.value; if(k==='num'&&S.otab==='Operator Calling'&&normMobile(el.value)!==was) opNumReset(p,key,st[key]);
  save(); if(k==='num'&&S.otab==='Operator Calling'){ opRefresh(); if(normMobile(el.value)!==was) numberLookup(p,key); } if(PHK.includes(k)&&el.nextElementSibling) el.nextElementSibling.href=telHref(el.value); if(k==='num'||k==='sqn'){ sqLookup([{...(st[key]||{}),k:key}]); }
  if(S.otab==='Mock Calling'&&(k==='mrp'||k==='ma')){ const td=el.closest('tr')&&el.closest('tr').querySelector('td[data-label="Final Mock"]'); if(td) td.textContent=mockFinal(st[key]); DATA_REV++; if(typeof scheduleCompile==='function') scheduleCompile(); } }   /* Final Mock follows Mock Report / Mock Attendance at once */
/* [14.1c] The operator number of a row changed or was removed: the calling results belonged to the old number, so they go
   (Biometric Calling Status, AI Calling Status, AI Calling, Recording URL, and the SeQRView values). The database does the same (024). */
const OP_NUM_RESULTS=['bcs','aics','aic','rec','sqname','sqo','onb','sqst','sqon','sqd'];
/* [37] AI remarks: Red (no / not reached / refused), Amber (busy, call back, unclear), Green (yes / going / confirmed / reached) */
const AI_RAG_KEYS=new Set(['aics','aic','ae1','ae2','apc','aeu','aes']);
function aiRag(v){ const t=String(v||'').toLowerCase();
  if(/\b(not\s*(going|interested|available|reachable|reached|connected|confirmed|coming|willing)|denied|refus|reject|wrong\s*number|invalid|switch(ed)?\s*off|no\s*answer|failed|cancel|declin|not\s*picked|unreachable|out\s*of\s*service)\b/.test(t)) return 'r';
  if(/\b(going|confirm|yes|reached|accepted|agreed|interested|available|completed|done|success|on\s*the\s*way|will\s*(come|go|reach))\b/.test(t)) return 'g';
  return 'a'; }
/* the Biometric Calling Status choice that matches an AI outcome ('' = none) */
function aiBcsOf(v){ const t=String(v||'').trim().toLowerCase(), hit=BOLNA_CALLS.find(o=>o.toLowerCase()===t); if(hit) return hit;
  const r=aiRag(v); return r==='g'&&/going|confirm|yes/.test(t)?'Going':/wrong\s*number/.test(t)?'Wrong Number':/switch/.test(t)?'Switch off':/denied|refus|not\s*(going|interested|willing)/.test(t)?'Denied to work':/not\s*(connected|reachable|picked)|no\s*answer|unreachable/.test(t)?'Not Connected':''; }
function aiCopyBcs(rk,val){ const p=getP(S.pid), o=(db.opc=db.opc||{}), st=(o[opK(p)]=o[opK(p)]||{}), row=(st[rk]=st[rk]||{}); if(!val) return;
  if(row.bcs&&row.bcs!==val&&!confirm('Biometric Calling Status is "'+row.bcs+'". Replace it with "'+val+'"?')) return;
  row.bcs=val; save(); toast('Biometric Calling Status set to '+val+'.'); opRefresh(); }
/* [14.1d] ... then it works like a look-up: earlier calls to the same number at the same center (same project and service) give the
   results, the most positive first (Going over Not Connected ...). Here from the rows already loaded; numberLookup() then asks the
   database, which also knows the AI / click to call results (025). */
const STATUS_RANK=['Going','Going to Different Center','No. Not available but confirmed',"Doesn't Know Where to Go",'Language Barrier','Denied to work','Wrong Number','Switch off','Not Connected'];
const statusRank=v=>{ const i=STATUS_RANK.indexOf(v); return i<0?50:i; };
function opLocalLookup(p,key,num){ const n=normMobile(num||''); if(n.length!==10) return null; const st=(db.opc||{})[p.code+'|'+curSvc(p)+'|Operator Calling']||{}, c=String(key).split('|')[0]; let best=null;
  Object.keys(st).forEach(k=>{ if(k===key||k.split('|')[0]!==c) return; const r=st[k]||{}; if(normMobile(r.num||'')!==n||!(r.bcs||r.aics)) return;
    if(!best||statusRank(r.bcs||r.aics)<statusRank(best.bcs||best.aics)) best={bcs:r.bcs,aics:r.aics,aic:r.aic,rec:/^(true|false)$/i.test(String(r.rec||''))?'':r.rec}; });
  return best; }
function opNumReset(p,key,row){ OP_NUM_RESULTS.forEach(f=>{ delete row[f]; }); const m=(typeof AIR!=='undefined')&&AIR[p.code+'|'+curSvc(p)+'|Operator Calling']; if(m&&m.delete) m.delete(key);
  const b=opLocalLookup(p,key,row.num); if(b) Object.keys(b).forEach(f=>{ if(b[f]) row[f]=b[f]; }); }
async function numberLookup(p,key){ const sv=curSvc(p), st=((db.opc||{})[p.code+'|'+sv+'|Operator Calling'])||{}, row=st[key]; if(!row||normMobile(row.num||'').length!==10) return;
  const a=String(key).split('|'), iso=sheetDayIso(p,+a[1]);
  try{ const {data,error}=await sb.rpc('number_lookup',{p_project:p.code,p_service:sv,p_center:a[0],p_number:row.num,ex_date:/^\d{4}-/.test(iso)?iso:null,ex_op:+a[2]||null}); if(error||!data) return;
    if(normMobile(st[key].num||'')!==normMobile(row.num||'')) return;   // the number changed again meanwhile
    const cur=st[key]; if(cur.bcs&&statusRank(cur.bcs)<=statusRank(data.bcs||data.aics)) return;   // already as good
    ['bcs','aics','aic','rec'].forEach(f=>{ if(data[f]) cur[f]=data[f]; else delete cur[f]; }); save(); if(S.otab==='Operator Calling') opRefresh();
    toast('Earlier call to this number found ('+(data.src||'')+'): '+(data.bcs||data.aics)); }catch(e){} }
function opExport(){
  const p=getP(S.pid), cm=cmapOf(p), all=opCols(p,cm), sc=opScan(p,all,cm,0,1e9), cols=visIdx(S.otab,all,p).map(j=>all[j]);   // the columns shown on screen
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([cols.map(k=>k[0]),...sc.page.map(r=>cols.map(k=>opVal(k,r)))]),S.otab); XLSX.writeFile(wb,fsafe(p.code)+'_'+S.otab.replace(/ /g,'_')+'.xlsx');
}
/* [38] OP count reduced: operators already filled (confirmed / number / name) are not hidden. A center + exam date with m operator
   rows shows slots 1..m; a filled slot above m moves into an empty slot 2..m (slot 1 = supervisor, never used), else it swaps with the
   least-filled slot 2..m when that one holds less (confirmed > number > name > nothing). Only what would be hidden moves; anything
   that still cannot fit stays saved (hidden) and comes back when the count goes up again. */
const OPC_KEEP=['going','going to different center','no. not available but confirmed'];
function opcRank(v){ if(!v) return 0; if(OPC_KEEP.includes(String(v.bcs||'').trim().toLowerCase())) return 3; if(String(v.num||'').replace(/\D/g,'').length>=10) return 2; if(String(v.name||'').trim()) return 1; return 0; }
const opcEmpty=v=>!v||!Object.keys(v).some(k=>String(v[k]??'').trim()!=='');
function opCompact(p,svc,quiet){
  if(!p||!canOpsEdit()) return {moved:0,hidden:0,changed:[]};
  const key=p.code+'|'+svc+'|Operator Calling', st=(db.opc||{})[key]; if(!st) return {moved:0,hidden:0,changed:[]};
  const keep=S.svc; S.svc=svc; let moved=0, hidden=0; const changed=[];
  const air=(typeof AIR!=='undefined'&&AIR[key]&&AIR[key].get)?AIR[key]:null;   /* AI values shown over the sheet move with their row */
  const airMv=(f,t,swap)=>{ if(!air) return; const a=air.get(f), b=air.get(t); if(a!==undefined) air.set(t,a); else air.delete(t); if(swap&&b!==undefined) air.set(f,b); else air.delete(f); };
  try{
    const by=new Map(); Object.keys(st).forEach(k=>{ const a=k.split('|'); if(a.length!==3) return; const g=a[0]+'|'+a[1]; (by.get(g)||by.set(g,[]).get(g)).push(+a[2]); });
    centersOf(p,svc).forEach(c=>{ if(typeof opMine==='function'&&!opMine(p,c.code)) return; const x=calcCenter(p,c);
      x.days.forEach((dy,d)=>{ const ns=by.get(c.code+'|'+d); if(!ns) return; const m=+dy.m||0; if(m<2) return;
        const K=n=>c.code+'|'+d+'|'+n;
        const over=ns.filter(n=>n>m&&opcRank(st[K(n)])>0).sort((a,b)=>opcRank(st[K(b)])-opcRank(st[K(a)])||a-b);
        over.forEach(n=>{ const src=st[K(n)], r=opcRank(src);
          let t=0; for(let i=2;i<=m;i++){ if(opcEmpty(st[K(i)])){ t=i; break; } }
          if(t){ st[K(t)]=src; delete st[K(n)]; airMv(K(n),K(t),false); moved++; changed.push(c.code+' OP '+n+' → OP '+t); return; }
          let lo=0, lr=r; for(let i=m;i>=2;i--){ const ri=opcRank(st[K(i)]); if(ri<lr){ lr=ri; lo=i; } }
          if(lo){ const tmp=st[K(lo)]; st[K(lo)]=src; st[K(n)]=tmp; airMv(K(n),K(lo),true); moved++; changed.push(c.code+' OP '+n+' → OP '+lo); return; }
          hidden++; }); }); });
  } finally { S.svc=keep; }
  if(moved){ save(); if(!quiet) toast(moved+' filled operator row(s) moved into free rows because the OP count went down ('+changed.slice(0,4).join(', ')+(changed.length>4?' ...':'')+').'); }
  return {moved,hidden,changed};
}
function vOps(){
  S.otab=S.otab||OTABS[0]; const p=getP(S.pid);
  if(p&&S.otab==='Operator Calling'&&(p.services||[]).includes(curSvc(p))) opCompact(p,curSvc(p));   /* [38] keep filled operators visible when the OP count went down */
  if(p&&!tabOk(S.otab,curSvc(p))) S.otab=OTABS.find(t=>tabOk(t,curSvc(p)))||'Operator Calling';   // Frisking / CSO have no Data Download or Device master
  /* [37] the sheet gets the room: title + service on one line, figures in a slim strip, every tool button in the right-side panel (qPanel) */
  const gTools=`<button class="btn ghost" onclick="quickLinks('ops')">Quick links</button>${canWriteT('operator_calling')?'<button class="btn ghost" onclick="compileProject()">Save all columns to DB</button>':''}${canBulkData()?'<button class="btn ghost" onclick="bulkDataOpen()">Bulk data upload (Admin)</button>':''}`;
  const head=`<div class="ophead"><h2>${esc(S.otab)}</h2>${svcBar(p)}</div>`;
  if(!p) return head+'<div class="empty">Select a project.</div>'+qPanel(gTools);
  if(S.otab==='Device master') return curSvc(p)!=='Biometric'?head+'<div class="empty">Device master applies to Biometric only.</div>':hyView(p,head)+qPanel(gTools);   // Harry figures (device-master.js)
  CUR_SHEET=SHEET_TABLES[S.otab]?{p,sv:curSvc(p),sheet:S.otab}:null; scheduleCompile(); if(typeof aiOnSheet==='function') aiOnSheet(p);   // the columns of this sheet are saved in the database too
  const cm=cmapOf(p), cols=opCols(p,cm), b=opBody(p,cols,cm), desc=({'Operator Calling':'One row per operator needed, per center, per exam date, sorted by exam date. RM and AM are assigned here only.','Mock Calling':'One row per center.','TV Data Download Calling':'One row per center.','Exam day Calling':'One row per center, exam date and shift.'})[S.otab];
  const tools=`${S.otab==='Operator Calling'&&canOpsEdit()&&!isSpecial()?`<div class="qgrp"><input type="file" id="obfile" accept=".xlsx,.xls,.csv" style="width:auto"><button class="btn or" onclick="uploadOpBulk()">Bulk upload (RM, AM, operators)</button><button class="btn ghost" onclick="mTpl('opb')">Template</button></div>`:''}<div class="qgrp"><button class="btn ghost" onclick="GF={};render()">Clear filters</button><button class="btn ghost" onclick="opExport()">Export to Excel</button>${viewsCtl()}${fieldCtl()}${helpBtn()}${typeof cxBtn==='function'?cxBtn(S.otab):''}${S.otab==='Operator Calling'?(()=>{ const n=dupScan(p).list.length; return n?`<button class="btn ghost" style="color:var(--err)" onclick="dupOpen()">Same number twice: ${n}</button>`:''; })():''}${S.otab==='Operator Calling'&&canOpsEdit()?`<button class="btn ghost" id="sqall" onclick="sqCheckAll()">${SQALL?'SeQRView: '+SQALL:'Check all in SeQRView'}</button>`:''}${SHEET_TABLES[S.otab]&&canOpsEdit()?suButton():''}${typeof aiSheetButtons==='function'?aiSheetButtons(p):''}${colsBtn()}${freezeCtl()}</div><div class="qgrp">${gTools}</div>`;
  return head+`<div class="card opsheet"><div class="ophd"><h3>${esc(S.otab)} - ${curSvc(p)}</h3><span class="hint" tabindex="0" title="${esc(desc+' Fetched columns come from Guard/Op and Operator Calling; the rest are filled manually.')}" aria-label="About this sheet">?</span><div id="opCards">${b.cards}</div></div>`+qPanel(tools)+`<div class="tw" style="max-height:calc(100vh - 210px)"><table><thead><tr>${visIdx(S.otab,cols,p).map((j,pos)=>`<th class="${fzv(pos)}">${fth(cols[j][0],j,'GF','op','opRefresh()','GP')}</th>`).join('')}</tr></thead><tbody id="opB">${b.rows}</tbody></table></div><div class="row" id="opPg" style="margin-top:10px">${b.pager}</div></div>`;
}


/* ===== [14.2] Services, Mock Calling, Exam day Calling, bulk projects ===== */
const curSvc=p=>p?(p.services.includes(S.svc)?S.svc:p.services[0]):'Biometric';
/* [14.2a] CSO has no center list of its own when the project also has Biometric: its centers are the Bio Center List's,
   with the JCO ZM and JCO Vendor Code of each center as its ZM and vendor. Rebuilt only after a change (DATA_REV). */
const csoFromBio=p=>!!p&&(p.services||[]).includes('CSO')&&(p.services||[]).includes('Biometric');
const CSO_MEMO=new Map();
function centersOf(p,svc){ const sh=(db.sheets||{})[p.code]||{};
  if(svc!=='CSO'||!csoFromBio(p)) return sh[svc]||[];
  const bio=sh.Biometric||[], m=CSO_MEMO.get(p.code);
  if(m&&m.src===bio&&m.rev===DATA_REV&&m.n===bio.length) return m.out;
  const out=bio.map(c=>{ const o={...c,zm:c.jzm||'',vc:c.jvc||''}; delete o.up; return o; });
  CSO_MEMO.set(p.code,{src:bio,rev:DATA_REV,n:bio.length,out}); return out; }
const lst=p=>centersOf(p,curSvc(p));
const opK=p=>p.code+'|'+curSvc(p)+'|'+(S.otab||'Operator Calling');
/* [14.1a] Designation follows the row number and is not typed:
   Biometric / CSO: OP 1 = Supervisor, then Operator 1, Operator 2 ...
   Frisking (guards): OP 1 = Head Guard (one of the day's male guards), then Male Guard 1, 2 ..., Female Guard 1, 2 ..., then Baggage/ Crowd Guard 1 ... */
function desOf(p,r,svc){ const n=+r.n||0; if(!n) return '';
  if((svc||curSvc(p))!=='Frisking'){ const se=p.staffEnr&&(svc||curSvc(p))==='Biometric';   /* [26.12] Staff Enrollment: OP 2 does it, within Max OP */
    if(n===1) return 'Supervisor'; if(se&&n===2) return 'Staff Enrollment Operator'; return 'Operator '+(n-(se?2:1)); }
  const dy=(r.x&&r.x.days&&r.x.days[r.d])||{}, M=+dy.male||0, F=+dy.female||0;
  if(n===1) return 'Head Guard';
  if(M>0){ if(n<=M) return 'Male Guard '+(n-1); if(n<=M+F) return 'Female Guard '+(n-M); return 'Baggage/ Crowd Guard '+(n-M-F); }
  if(n<=F) return 'Female Guard '+(n-1); return 'Baggage/ Crowd Guard '+(n-F); }
const PHK=['num','sqn','mpn'];
const TIMEK=['rt','rtm'];   // Reaching Time on Exam / on Mock: a clock time
const svcTabs=p=>p.services.length>1?`<div class="seg">${p.services.map(x=>`<button class="${x===curSvc(p)?'on':''}" onclick="S.svc='${x}';BF={};BP=0;GF={};GP=0;render()">${x}</button>`).join('')}</div>`:'';
let CTX={sup:new Map(),oc:{}};
/* the sheet's columns, with the quick columns (Super Admin / Admin) put in */
function opCols(p,cm){ const base=opCols0(p,cm); if(typeof cxInject!=='function') return base; window.CX_HEADS=base.map(k=>k[0]); return cxInject(S.otab,p,base,false); }
function opCols0(p,cm){
  if(S.otab==='Operator Calling') return opColsOC(p,cm);
  const oc=(db.opc||{})[p.code+'|'+curSvc(p)+'|Operator Calling']||{}, sup=new Map();
  Object.keys(oc).forEach(k=>{ const v=oc[k]; if(k.split('|')[2]==='1'&&(v.name||v.num)) sup.set(k.split('|')[0],(v.name||'')+(v.num?' - '+v.num:'')); });
  CTX={sup,oc}; return S.otab==='Mock Calling'?mockCols(p,cm):S.otab==='TV Data Download Calling'?tvCols(p,cm):examCols(p,cm);
}
const mm=(h,k,o)=>[h,k,o];
function baseCols(p,cm){
  const cc=r=>cm.get(r.c)||{}, F=(h,fn)=>[h,null,fn], C=(h,f,fn)=>[h,'@'+f,fn];
  return [F('Project Code',()=>pcodeOf(p)),F('Client Code',r=>cc(r).client),F('Center Code',r=>r.c),F('Center Name',r=>cc(r).name),F('City',r=>cc(r).city),F('State',r=>cc(r).state),C('RM Name','$rm',r=>asg(p,r.c).rm),F('AM ID',r=>asg(p,r.c).amId),C('AM Name','$am',r=>{ const g=asg(p,r.c); return g.am||g.amSlot; }),F('Vendor Name',r=>vcOf(cc(r)).holder||''),F('VM Name',r=>cc(r).zm||''),F('ACH Name & No',r=>cc(r).ch||''),C('CSUP Name / Number','csup',r=>asg(p,r.c).csup),C('DR Name & No','dr',r=>asg(p,r.c).dr)];
}
/* Final Mock is not typed: Yes when Mock Report or Mock Attendance is Yes; No when one of them is No (and neither is Yes); empty until then.
   Saved into final_mock with the other calculated columns. */
const mockFinal=r=>{ const y=v=>/^\s*yes\s*$/i.test(String(v||'')), n=v=>/^\s*no\s*$/i.test(String(v||'')); return y(r.mrp)||y(r.ma)?'Yes':n(r.mrp)||n(r.ma)?'No':''; };
function mockCols(p,cm){
  const cc=r=>cm.get(r.c)||{}, F=(h,fn)=>[h,null,fn], YN=['Yes','No'], sp=[];
  /* material: Sent = Bio Center List (Tab, FPS, IRIS, OTG, Hologram, Id Card, Jacket, Temp1); Received typed by the RM / AM */
  [['Tab','tab'],['FPS','fps'],['IRIS','iris'],['OTG','otg'],['Hologram','holo'],['ID','id'],['Jacket','jkt'],['Temp1','temp1']].forEach(([h,k],i)=>sp.push(F(h+' Sent',r=>r.x[k]??''),mm(h+' Received','mr'+(i+1))));
  return [...baseCols(p,cm),mm('Material Status','mat',['Pending','Delivered','Partial']),F('Total Opr',r=>r.x.all),F('VC NAME',r=>vcoName(cc(r))),mm('RE Mock Status','rms'),F('Supervisor Name / No',r=>CTX.sup.get(r.c)||''),mm('Mock Date By Client','mdc'),mm('Mock Time By Client','mtc'),mm('Mock Person Name','mpname'),mm('Mock Person Number','mpn'),mm('Mock Calling Confirmation','mcc',CALLS),mm('Reaching Time on Mock','rtm'),mm('Remarks','rem'),mm('Fri Vendor','fv'),mm('OPS View Selfie Upload','ovs',YN),mm('OPS View Mock Report','ovm',YN),F('Final Mock',mockFinal),mm('Mock Attendance','ma',YN),mm('Mock Report','mrp',YN),mm('Biometric Counter Location Identify','bcl',YN),mm('Location Photo Received','lpr',YN),mm('WIFI Availability Status','wifi',YN),mm('Center Issues','ci'),mm('Remarks for Center issues','cir'),mm('Mock Confirmed from CSUP / Observer','mcs'),mm('Mock Confirmation Remarks','mcr'),mm('Remarks (if any)','rem2'),...sp,mm('FRI RM','frm'),mm('Fri Material Status','fms'),F('Exam Date',r=>dayLbl(p,0)),F('Exam Dates',r=>r.x.days.map((_,d)=>dayLbl(p,d)).join(', ')),mm('CSO Vendor','csv'),mm('CSO RM','csrm'),mm('Distance','dist'),mm('FAQ Count','faq'),mm('REMOCK Status','rmk'),mm('AI Calling Status','aics'),mm('Recording URL','rec')];   /* AI columns: filled by the AI calling webhook */
}
function examCols(p,cm){
  const cc=r=>cm.get(r.c)||{}, F=(h,fn)=>[h,null,fn], YN=['Yes','No'], csr=[];
  const ops=r=>{ const a=[]; for(let n=1;n<=r.m;n++){ const v=CTX.oc[r.c+'|'+r.d+'|'+n]; if(v&&(v.name||v.num)) a.push((v.name||'')+(v.num?'-'+v.num:'')); } return a.join(', '); };
  Array.from({length:Math.max(3,+p.shifts||0)},(_,i)=>i+1).forEach(i=>csr.push(mm('CSR S'+i,'csr'+i),mm('CSR Remarks S'+i,'csrr'+i)));
  return [...baseCols(p,cm),F('JCO RM',r=>svcRM(p,'CSO',r.c)),F('JCO Name & No',r=>svcOps(p,'CSO',r.c,r.d)),F('VC Name',r=>vcoName(cc(r))),F('FRI RM',r=>svcRM(p,'Frisking',r.c)),F('FRI Name & NO',r=>svcOps(p,'Frisking',r.c,r.d)),F('Fri Vendor',r=>svcVendor(p,'Frisking',r.c)),F('Bio RM',r=>svcRM(p,'Biometric',r.c)),F('Bio Name & No',r=>svcOps(p,'Biometric',r.c,r.d)),F('Supervisor Name & Number',r=>CTX.sup.get(r.c)||''),F('Opr Name & No 1',ops),F('Exam Date',r=>dayLbl(p,r.d)),F('Shift',r=>Array.from({length:+p.shifts||1},(_,i)=>candAt(cc(r),r.d,i)>0?'S'+(i+1):'').filter(Boolean).join(',')||'S1'),F('Total Shift',r=>Array.from({length:+p.shifts||1},(_,i)=>candAt(cc(r),r.d,i)).filter(n=>n>0).length||1),mm('AI ETA','ae1'),F('Total Operator',r=>r.m),mm('ETA','eta'),mm('Manpower Reached','mpr'),F('Bio OP Difference (Pending/Partial/Completed)',bodOf),mm('AI ETA','ae2'),mm('AI Principal Confirmation','apc'),mm('M Reached FRI','mrf'),mm('F Reached FRI','frf'),mm('Crowd/Baggage','cb'),mm('CSO Reached','csor'),mm('Bio OP Reached By CSO','bor'),F('TAB',r=>r.x.tab),F('FPS',r=>r.x.fps),F('IRIS',r=>r.x.iris),F('OTG',r=>r.x.otg),F('Hologram',r=>r.x.holo),F('ID CARD',r=>r.x.id),mm('Startek','stk'),mm('Lan Connector','lan'),mm('CCTV Cam Count','cctv'),...csr,mm('CSR Remarks','csrr'),mm('Center Issues Highlighted During exam','cih'),mm('Actual Time (Manual Time 1st)','at1'),mm('Actual Time (Manual Time Last)','at2'),mm('Exit Selfie','exs',YN),mm('Exam Code','exc'),mm('Username','usr'),mm('Password','pwd'),mm('AI ETA URL','aeu'),mm('Time Stamp 1','ts1'),mm('Time Stamp 2','ts2'),F('Supervisor no.',r=>(CTX.sup.get(r.c)||'').split(' - ')[1]||''),mm('AI ETA Status','aes'),mm('OP Profile','opp'),mm('Opsview Status Total Task','ost'),mm('Opsview Status Task Done','osd')];
}


let COLLECT=null, GG={};
/* ---------- [14.3] column freezing: chosen by the user, off by default ---------- */
let FREEZE=(()=>{ try{ return Math.min(10,Math.max(0,+localStorage.getItem('xc_freeze')||0)); }catch(e){ return 0; } })();
const fz=j=>j<FREEZE?'fz fz'+j:'';
function setFreeze(v){ FREEZE=Math.min(10,Math.max(0,+v||0)); try{ localStorage.setItem('xc_freeze',FREEZE); }catch(e){} render(); }
const freezeCtl=()=>`<label class="frz">Freeze columns<select onchange="setFreeze(this.value)" aria-label="Freeze columns">${[[0,'None'],...Array.from({length:10},(_,i)=>[i+1,'First '+(i+1)])].map(([n,l])=>`<option value="${n}" ${n===FREEZE?'selected':''}>${l}</option>`).join('')}</select></label>`;

/* ---------- [14.4] column filters: a funnel icon in each header opens a searchable list of values ---------- */
const FSTATE=m=>({BF:()=>BF,GF:()=>GF,GG:()=>GG,DF:()=>DF})[m]();
const FUNNEL='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>';
const fth=(label,j,m,kind,fn,pg)=>`<span class="th-in">${esc(label)}<button type="button" class="fbtn ${FSTATE(m)[j]?'on':''}" title="Filter ${esc(label)}" aria-label="Filter ${esc(label)}" onclick="openFilter(event,'${m}',${j},'${kind}','${fn}','${pg}')">${FUNNEL}</button></span>`;
/* values of a column for its filter list, with how many rows hold each value (FCNT); "(Blank)" counts the empty cells */
let FCNT=new Map();
function filterVals(kind,j){
  const p=getP(S.pid), set=new Map(), add=v=>{ v=String(v??''); set.set(v,(set.get(v)||0)+1); };
  if(kind==='bio'){ const cols=bioCols(p,false), l=lst(p); l.forEach((c,i)=>{ add(cols[j][1](c,calcCenter(p,c),i)); }); }
  else if(kind==='op'){ const cm=cmapOf(p), cols=opCols(p,cm); COLLECT=r=>add(opVal(cols[j],r)); COLLECT.j=j; try{ opScan(p,cols,cm,0,0); }finally{ COLLECT=null; } }
  else if(kind==='grp'){ GRPC.rows.forEach(r=>add(opVal(GRPC.cols[j],r))); }
  else if(kind==='dm'){ hyFilterVals(j).forEach(add); }   // Device master (device-master.js)
  FCNT=set;
  return [...set.keys()].filter(v=>v!=='').sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).slice(0,500);
}
const fcntTag=x=>FCNT.has(x)?` <small class="muted">(${FCNT.get(x)})</small>`:'';
const fblank=()=>FCNT.get('')?`<div class="fe">(Blank): ${FCNT.get('')}</div>`:'';
let FPH=null;
function closeFilter(){ const e=$('#fpop'); if(e) e.remove(); if(FPH){ document.removeEventListener('mousedown',FPH,true); window.removeEventListener('scroll',FPH,true); FPH=null; } }
const fmatch=(f,v)=>Array.isArray(f)?f.includes(String(v)):String(v)===f;   // a filter is one value or a list of values
function openFilter(ev,m,j,kind,fn,pg){
  ev.stopPropagation(); const btn=ev.currentTarget, had=$('#fpop'), id=m+j; closeFilter(); if(had&&had.dataset.k===id) return;
  const vals=filterVals(kind,j), c0=FSTATE(m)[j], sel=new Set(Array.isArray(c0)?c0:(c0?[c0]:[])), pop=document.createElement('div'); pop.id='fpop'; pop.dataset.k=id;
  pop.innerHTML='<input type="search" placeholder="Search values" aria-label="Search values"><div class="fbar"><button type="button" data-a="all">Select shown</button><button type="button" data-a="none">Clear</button></div><div class="fl"></div><div class="ffoot"><button type="button" class="btn ghost sm" data-a="cancel">Cancel</button><button type="button" class="btn or sm" data-a="apply">Apply</button></div>'; document.body.appendChild(pop);
  const list=pop.querySelector('.fl'), q=pop.querySelector('input'); let shown=[];
  const draw=()=>{ const s=q.value.trim().toLowerCase(); shown=vals.filter(x=>!s||x.toLowerCase().includes(s));
    list.innerHTML=(shown.map(x=>`<label><input type="checkbox" value="${esc(x)}" ${sel.has(x)?'checked':''}><span>${esc(x)}${fcntTag(x)}</span></label>`).join('')||'<div class="fe">No matching values</div>')+(s?'':fblank()); };
  list.onchange=e=>{ const c=e.target; if(c.type!=='checkbox') return; if(c.checked) sel.add(c.value); else sel.delete(c.value); };
  pop.onclick=e=>{ const b=e.target.closest('button[data-a]'); if(!b) return; const a=b.dataset.a;
    if(a==='all'){ shown.forEach(x=>sel.add(x)); draw(); } else if(a==='none'){ sel.clear(); draw(); } else if(a==='cancel') closeFilter();
    else { const arr=[...sel]; closeFilter(); FSTATE(m)[j]=arr.length?arr:''; btn.classList.toggle('on',!!arr.length); new Function(pg+'=0;'+fn)(); } };
  q.oninput=draw; draw();
  const r=btn.getBoundingClientRect(); pop.style.left=Math.max(8,Math.min(r.left,innerWidth-268))+'px'; pop.style.top=Math.max(8,Math.min(r.bottom+6,innerHeight-420))+'px';
  FPH=e=>{ if(!pop.contains(e.target)&&!(e.target.closest&&e.target.closest('.fbtn'))) closeFilter(); };
  document.addEventListener('mousedown',FPH,true); window.addEventListener('scroll',FPH,true); q.focus();
}
/* ===== [14.5] Reporting cards, TV Data Download, automatic manpower status ===== */
const NUM=v=>+v||0, BLANK=v=>v===undefined||v==='';
const bodOf=r=>BLANK(r.mpr)?'Pending':(NUM(r.mpr)>=r.m?'Completed':'Partial');   // reached count blank: Pending; below the operators needed: Partial; equal or more: Completed
/* [14.4] Summary cards above each calling sheet. They count the rows that pass the sheet's filters, so filtering a column
   (RM, AM, date ...) changes the cards too. Each sheet: init() an empty tally, add(tally,row) per row, out(tally,rows) the cards. */
const pctOf=(n,d)=>d?Math.round(n*100/d)+'%':'0%';
const cardNo=v=>Number(v||0).toLocaleString('en-IN');
const CARDS={
  'Operator Calling':{
    init:()=>({c:new Set(),nums:0,uniq:new Set(),going:0,den:0,nc:0,onb:0,under:0}),
    add:(a,r)=>{ a.c.add(r.c); const n=last10(r.num); if(n.length===10){ a.nums++; a.uniq.add(n); if(opOnb(r)) a.onb++; }
      const b=bcsOf(r); if(b==='Going') a.going++; else if(b==='Denied to work') a.den++; else if(BCS_NC.includes(b)) a.nc++;   /* Not Connected + Switch off + Wrong Number */
      const age=opAge(r); if(age&&age<18) a.under++; },
    out:(a,t)=>[['Total Center',cardNo(a.c.size),'centers'],['Required OP',cardNo(t),'operators needed'],['Numbers filled',cardNo(a.nums),pctOf(a.nums,t)+' of required'],
      ['Unique Number',cardNo(a.uniq.size),cardNo(a.nums-a.uniq.size)+' repeated'],['Going',cardNo(a.going),pctOf(a.going,t)+' of required'],['Denied to Work',cardNo(a.den),pctOf(a.den,a.nums)+' of numbers'],
      ['Not Connected',cardNo(a.nc),'incl. Switch off, Wrong Number'],['SeQRView Onb %',pctOf(a.onb,a.nums),cardNo(a.onb)+' of '+cardNo(a.nums)+' numbers'],['Under age',cardNo(a.under),'below 18 years']] },
  'Mock Calling':{
    init:()=>({done:0,mrp:0,ma:0}),
    add:(a,r)=>{ if(mockFinal(r)==='Yes') a.done++; if(/^\s*yes\s*$/i.test(r.mrp||'')) a.mrp++; if(/^\s*yes\s*$/i.test(r.ma||'')) a.ma++; },
    out:(a,t)=>[['Total Center',cardNo(t),'centers'],['Mock Done',cardNo(a.done),pctOf(a.done,t)+' (Final Mock Yes)'],['Mock Pending',cardNo(Math.max(0,t-a.done)),pctOf(Math.max(0,t-a.done),t)],
      ['Mock Report received',cardNo(a.mrp),pctOf(a.mrp,t)],['Mock Attendance received',cardNo(a.ma),pctOf(a.ma,t)]] },
  'TV Data Download Calling':{
    init:()=>({dev:0,dd:0,less:0,ua:0,op:0}),
    add:(a,r)=>{ a.op+=r.x.all; a.dev+=NUM(r.x.tab); a.dd+=NUM(r.dd); a.ua+=NUM(r.ua); if(!BLANK(r.dd)&&NUM(r.dd)<r.x.all) a.less++; },
    out:(a,t)=>[['Center Count',cardNo(t),'centers'],['Device deployed',cardNo(a.dev),'for '+cardNo(a.op)+' operators'],['Data download done',cardNo(a.dd),pctOf(a.dd,a.dev)+' of devices'],
      ['Download less than OP',cardNo(a.less),'centers'],['Unique Transaction done',cardNo(a.ua),'unique Aadhar transactions']] },
  'Exam day Calling':{
    init:()=>({c:new Set(),eta:0,comp:0,part:0,pend:0,csr:0}),
    add:(a,r)=>{ a.c.add(r.c); if(!BLANK(r.eta)) a.eta++;   /* the ETA column only (one ETA per center per day) */ const b=bodOf(r); if(b==='Completed') a.comp++; else if(b==='Partial') a.part++; else a.pend++;
      if(Object.keys(r).some(k=>/^csr\d+$/.test(k)&&!BLANK(r[k]))) a.csr++; },
    out:(a,t)=>[['Center Count',cardNo(a.c.size),cardNo(t)+' center-days'],['ETA filled',cardNo(a.eta),pctOf(a.eta,t)],['Complete',cardNo(a.comp),pctOf(a.comp,t)],['Partial',cardNo(a.part),pctOf(a.part,t)],
      ['Pending',cardNo(a.pend),pctOf(a.pend,t)],['CSR Received',cardNo(a.csr),pctOf(a.csr,t)]] }
};
function cardsHtml(items,total){
  return `<div class="rcards">${items.map(([l,n])=>`<div class="rc"><span>${esc(l)}</span><b>${total?Math.round(n*100/total):0}%</b><span>${n} of ${total}</span></div>`).join('')}</div>`;
}
const cardsHtml2=items=>`<div class="rcards">${items.map(([l,big,sub])=>`<div class="rc"><span>${esc(l)}</span><b>${esc(big)}</b><span>${esc(sub||'')}</span></div>`).join('')}</div>`;
const opCards=sc=>{ const d=CARDS[S.otab]; return d&&sc.acc?cardsHtml2(d.out(sc.acc,sc.total)):''; };
function bioCards(p){
  const l=lst(p), idx=bioIdx(p), f=fn=>idx.filter(i=>fn(l[i])).length;
  return cardsHtml([['Vendor allocated',f(c=>c.vc)],['ZM assigned',f(c=>c.zm)],['City Head filled',f(c=>c.ch)],['Vendor contact filled',f(c=>c.contact)]],idx.length);
}
function tvCols(p,cm){
  const F=(h,fn)=>[h,null,fn], YN=['Yes','No'], diff=(a,b)=>BLANK(a)&&BLANK(b)?'':NUM(a)-NUM(b), less=(op,v)=>BLANK(v)?'':Math.max(0,op-NUM(v));
  return [...baseCols(p,cm).filter(k=>k[0]!=='DR Name & No'),F('Total Operator',r=>r.x.all),F('Supervisor Name & No',r=>CTX.sup.get(r.c)||''),F('Exam Date',r=>dayLbl(p,0)),F('Exam Dates',r=>r.x.days.map((_,d)=>dayLbl(p,d)).join(', ')),
   mm('Device Distribution status Validation by Supervisor','dvs'),mm('DDD Remarks (Time Shared by OP)','ddr'),mm('Device Person Name & No','dpn'),mm('ID Received','idr',YN),mm('Jacket Received','jkr',YN),mm('Hollogram Received','hlr',YN),mm('STARTEK Device','stk'),mm('Authority Letter Received','alr',YN),
   /* # Device = Tab sent as per the Bio Center List; the four device counts come from PARAM (harry-sync), not typed */
   F('# Device',r=>r.x.tab),F('# Devices Data Download',r=>r.dd??''),F('# Pending Data Download Devices',r=>diff(r.x.tab,r.dd)),F('DD Less Than OP',r=>less(r.x.all,r.dd)),F('# Devices Transaction Done',r=>r.trd??''),F('# Devices Transaction Pending',r=>diff(r.x.tab,r.trd)),F('Pending Transation - Less then OP',r=>less(r.x.all,r.trd)),
   F('# Unique Bio Device',r=>r.ub??''),F('UniLess than OP Unique Device',r=>less(r.x.all,r.ub)),F('# Unique Aadhar Transaction',r=>r.ua??''),mm('Training Video Received','tvr'),mm('# Bio Operator Count','boc'),mm('Training Photos Received','tph'),mm('AI Calling Status','aics'),mm('Recording URL','rec')];
}


/* Saved row keys: Operator Calling is center|day|n (one row per operator per exam date) and Exam day Calling is center|day (one row per center per date).
   Older layouts are converted once on load: center|n is copied to every exam date, and center|day|S1 is merged into center|day. */
function migrateOpc(){ let ch=false;
  Object.keys(db.opc||{}).forEach(sk=>{ const st=db.opc[sk], pr=getP(sk.split('|')[0]);
    if(/\|Operator Calling$/.test(sk)){ const nd=pr?projDays(pr):1;
      Object.keys(st).forEach(k=>{ const m=k.match(/^([^|]+)\|(\d+)$/); if(!m) return;   /* only the old center|n key (2 parts). The current center|day|n key must never match, or every sign-in would move and delete the typed rows. */ for(let d=0;d<nd;d++){ const nk=`${m[1]}|${d}|${m[2]}`; if(!st[nk]) st[nk]={...st[k]}; } delete st[k]; ch=true; }); }
    else if(/\|Exam day Calling$/.test(sk)){
      Object.keys(st).forEach(k=>{ const m=k.match(/^([^|]+)\|(\d+)\|S(\d+)$/); if(!m) return; const nk=`${m[1]}|${m[2]}`; if(!st[nk]) st[nk]=st[k]; else Object.keys(st[k]).forEach(f=>{ if(st[nk][f]===undefined||st[nk][f]==='') st[nk][f]=st[k][f]; }); delete st[k]; ch=true; }); } });
  if(ch) save(); }

/* ===== [14.6] SeQRView status (read only, live) =====
   Numbers typed in Operator Calling (Biometric / Frisking Operator Number, SeqView Number) are looked up on the SeQRView
   portal through the seqrview-lookup function, by their last 10 digits. Nothing is stored and nothing is sent to SeQRView. */
const SQC={}, SQT={}, SQSTAGE={PROFILE_COMPLETED:'Onboarded',KYC_COMPLETED:'KYC Done',KYC_STARTED:'KYC Started',FR_STARTED:'FR Started',FR_COMPLETED:'FR Done',INITIATED:'Initiated',MOBILE_VERIFIED:'Mobile Verified'};
/* seQRview Operator Lookup API (seqrview-lookup / seqrview-sync): only fully onboarded operators are returned -> "Onboarded"; any other number -> "Not onboarded" */
const sqIsOnb=v=>/^\s*(onboarded|profile[_ ]completed)\s*$/i.test(String(v||''));
/* Onboarded for reports: the saved SeqrView Onboard value, or what SeQRView answered for this row's number in this session */
const opOnb=r=>{ if(sqIsOnb(r.sqo)||sqIsOnb(r.sqst)||/^\s*onboarded\s*$/i.test(String(r.onb||''))) return true;   /* SeQRView stage PROFILE_COMPLETED, or its app status Onboarded */ const q=sqOf(r); return !!(q&&sqIsOnb(sqStage(q.stage))); };
/* Biometric Calling Status, written the standard way (case, spaces and common spellings tidied) so every report counts it the same */
const BCS_ALIAS={'switched off':'Switch off','switch off':'Switch off','not connect':'Not Connected','not connected':'Not Connected','nc':'Not Connected','denied':'Denied to work','rejected':'Denied to work','reject':'Denied to work','not going':'Denied to work','wrong no':'Wrong Number','wrong no.':'Wrong Number','wrong number':'Wrong Number'};
const bcsOf=r=>{ const v=String((r&&r.bcs)||'').trim().replace(/\s+/g,' '); if(!v) return ''; const l=v.toLowerCase(); return CALLS.find(c=>c.toLowerCase()===l)||BCS_ALIAS[l]||v; };
const BCS_NC=['Not Connected','Switch off','Wrong Number'];
/* Age of the operator: Age column (or SeQRView age), else worked out from Date Of Birth / SeqrView DOB. '' when not known. */
function opAge(r){ const q=sqOf(r), a=+(r.age||(q&&q.age)||0); if(a>0) return a;
  const d=String(r.dob||r.sqd||(q&&q.dob)||'').trim(); let m=d.match(/^(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{4})/), y,mo,da;
  if(m){ da=+m[1]; mo=+m[2]; y=+m[3]; } else if((m=d.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))){ y=+m[1]; mo=+m[2]; da=+m[3]; } else return '';
  const t=new Date(); let age=t.getFullYear()-y; if(t.getMonth()+1<mo||(t.getMonth()+1===mo&&t.getDate()<da)) age--; return age>0&&age<100?age:''; }
const sqStage=c=>SQSTAGE[c]||String(c||'').toLowerCase().replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
const last10=v=>String(v||'').replace(/\D/g,'').slice(-10);
/* [14.6] SeQRView is asked with the operator's number first; only when that number is not found (or not a mobile) the SeQRView Number
   of the same row is asked. checked(n): looked up and answered; SQC[n] null = not in SeQRView. */
const sqOk=n=>n.length===10;
const sqChecked=n=>n in SQC;
const sqOf=r=>{ const a=last10(r.num), b=last10(r.sqn); if(sqOk(a)&&SQC[a]) return SQC[a]; if(sqOk(a)&&!sqChecked(a)) return null; return sqOk(b)&&b!==a?(SQC[b]||null):null; };
const SQMAP={sqname:q=>q.name, sqo:q=>sqStage(q.stage), onb:q=>q.app_status, age:q=>q.age, sqd:q=>q.dob, sqst:q=>sqStage(q.stage), sqon:q=>q.onboarded_on};   // columns filled from SeQRView
function sqv(k,r){ if(S.otab!=='Operator Calling'||!SQMAP[k[1]]) return null; const q=sqOf(r); if(!q) return null; const v=SQMAP[k[1]](q); return (v===undefined||v===null||v==='')?null:v; }
let SQBUSY=false, SQFAIL=false;
/* not found = the operator number was checked and is not there, and the SeQRView Number is missing or was checked too and is not there */
const sqMissing=r=>{ const a=last10(r.num), b=last10(r.sqn); const aNo=!sqOk(a)||(sqChecked(a)&&!SQC[a]), bNo=!sqOk(b)||b===a||(sqChecked(b)&&!SQC[b]); return aNo&&bNo&&(sqOk(a)?sqChecked(a):true)&&(sqOk(b)&&b!==a?sqChecked(b):true); };
function sqStatus(r){ const a=last10(r.num), b=last10(r.sqn); if(!sqOk(a)&&!sqOk(b)) return ''; const q=sqOf(r); if(q) return sqStage(q.stage)||'Found'; if(sqMissing(r)) return 'Not onboarded'; return SQFAIL?'Lookup unavailable':'Checking...'; }
/* numbers still to ask: the operator number; the SeQRView Number only once the operator number came back empty */
function sqNeed(rows,now){ const fresh=n=>!sqChecked(n)||now-(SQT[n]||0)>300000, out=new Set();
  rows.forEach(r=>{ const a=last10(r.num), b=last10(r.sqn);
    if(sqOk(a)&&fresh(a)){ out.add(a); return; }
    if(sqOk(b)&&b!==a&&(!sqOk(a)||!SQC[a])&&fresh(b)) out.add(b); });
  return [...out]; }
async function sqAsk(need,now){
  for(let i=0;i<need.length;i+=100){
    const part=need.slice(i,i+100), {data,error}=await sb.functions.invoke('seqrview-lookup',{body:{mobiles:part}}); if(error) throw error;
    const res=(data&&data.results)||{};
    part.forEach(m=>{ const q=res[m]; if(q&&q.error) return; SQC[m]=q||null; SQT[m]=now; });
  } }
async function sqLookup(rows,quiet,sk){
  const now=Date.now();   // a number is checked again 5 minutes after its last check; the old value stays on screen meanwhile
  if(SQBUSY) return; let need=sqNeed(rows,now); if(!need.length) return; SQBUSY=true;
  try{
    await sqAsk(need,now);
    need=sqNeed(rows,now).filter(n=>!need.includes(n)); if(need.length) await sqAsk(need,now);   // second round: SeQRView Numbers of rows whose operator number was not found
    SQFAIL=false;
  }catch(e){ console.warn('SeQRView lookup failed: '+e.message); SQFAIL=true; SQBUSY=false; DATA_REV++; if(!quiet&&S.otab==='Operator Calling') render(); return; }
  SQBUSY=false; DATA_REV++; sqStore(rows,quiet,sk); if(!quiet&&S.otab==='Operator Calling') render();
}
/* Check every operator of the sheet in SeQRView, not only the rows on screen, so the reports' onboarded counts are complete.
   Runs in the background 100 rows at a time; numbers checked in the last 5 minutes are not asked again. */
let SQALL=null;
/* Super Admin / Admin / Project Manager: the server checks every operator row of the project (all services) in SeQRView and SAVES
   the result in the database (seqrview-sync function), round after round until nothing is left; then the project is read again.
   Anyone else: the old check from this browser (only this sheet). */
async function sqCheckAll(){
  const p=getP(S.pid); if(!p) return; if(SQALL) return toast('SeQRView check already running: '+SQALL);
  if(['Super Admin','Admin','Project Manager'].includes(ROLE)&&sb&&sb.functions){
    let total=0, upd=0, left=null, fails=0;
    try{
      for(let round=0;round<60;round++){
        SQALL=(left===null?'starting':left+' rows left')+' ('+total+' checked)'; const b=$('#sqall'); if(b) b.textContent='SeQRView: '+SQALL;
        const {data,error}=await sb.functions.invoke('seqrview-sync',{body:{project_id:p.code}});
        if(error||!data||data.error){ if(++fails>=3) throw new Error((data&&data.error)||(error&&error.message)||'no answer'); continue; }
        total+=data.checked||0; upd+=data.updated||0; left=data.remaining; if(!left||!data.checked) break; }
      SQALL='reloading'; if(SBX.reloadProject) await SBX.reloadProject(p.code); SQALL=null; DATA_REV++; render();
      toast(`SeQRView saved to the database: ${total} rows checked, ${upd} changed${left?'; '+left+' still waiting (the schedule finishes them)':''}.`);
    }catch(e){ SQALL=null; render(); toast('SeQRView save stopped: '+e.message+'. Is the seqrview-sync function deployed?',true); }
    return; }
  const st=(db.opc||{})[opK(p)]||{}, rows=Object.keys(st).map(k=>({k,...st[k]})).filter(r=>last10(r.num).length===10||last10(r.sqn).length===10);
  if(!rows.length) return toast('No operator numbers to check.');
  for(let i=0;i<rows.length;i+=100){ SQALL=Math.min(i+100,rows.length)+' of '+rows.length; const b=$('#sqall'); if(b) b.textContent='SeQRView: '+SQALL;
    while(SQBUSY) await new Promise(r=>setTimeout(r,300)); await sqLookup(rows.slice(i,i+100),true); if(SQFAIL) break; }
  const onb=rows.filter(r=>opOnb({...r,...(st[r.k]||{})})).length; SQALL=null;
  toast(SQFAIL?'SeQRView is not answering; checked part of the sheet. Try again later.':`Checked ${rows.length} operators in SeQRView: ${onb} onboarded.`,SQFAIL); render(); }
/* The values fetched from SeQRView are saved into the row (and so into the database), not only shown. */
function sqStore(rows,any,sk){
  const p=getP(S.pid); if(!p||(!any&&S.otab!=='Operator Calling')) return; sk=sk||opK(p); const o=(db.opc=db.opc||{}), st=(o[sk]=o[sk]||{}); let ch=false;
  rows.forEach(r=>{ if(!r.k) return; const a=last10(r.num), b=last10(r.sqn); if(a.length<10&&b.length<10) return; const q=sqOf(r), cur=st[r.k]||{};
    const want=q?{sqname:q.name,sqo:sqStage(q.stage),onb:q.app_status,age:q.age,sqd:q.dob,sqst:sqStage(q.stage),sqon:q.onboarded_on}:(sqMissing(r)?{sqst:'Not onboarded',sqo:'Not onboarded',sqname:null,sqon:null,sqd:null,onb:'Not Onboarded'}:{});   // a number that is no longer found loses the old SeQRView values
    Object.keys(want).forEach(k=>{ if(want[k]===null&&cur[k]!==undefined&&cur[k]!==''){ delete (st[r.k]=st[r.k]||{})[k]; ch=true; } });
    Object.keys(want).forEach(k=>{ const v=want[k]; if(v===undefined||v===null||v==='') return; if(String(cur[k]??'')!==String(v)){ (st[r.k]=st[r.k]||{})[k]=String(v); ch=true; } }); });
  if(ch) save();
}

/* ---- [14.7] Exam day Calling: RM and operator of the other services (JCO = CSO, Frisking, Biometric) come from their own sheets ----
   The same centre is found in the other service's centre list by its code (0101 and 101 are the same centre). */
const normC=c=>String(c??'').trim().replace(/^0+(?=\d)/,'').toUpperCase();
/* Lookups built once and reused while the screen (or the background save of calculated columns) is being built, then dropped,
   so they never go stale. Without them every Exam day row searched the whole center list and Operator Calling sheet. */
const TASK_MEMO=new Map();
function taskMemo(key,build){ if(TASK_MEMO.has(key)) return TASK_MEMO.get(key); if(!TASK_MEMO.size) Promise.resolve().then(()=>TASK_MEMO.clear()); const v=build(); TASK_MEMO.set(key,v); return v; }
function svcCenter(p,svc,code){
  const ix=taskMemo('ctr|'+p.code+'|'+svc,()=>{ const exact=new Map(), norm=new Map(); centersOf(p,svc).forEach(c=>{ if(!exact.has(c.code)) exact.set(c.code,c); const n=normC(c.code); if(!norm.has(n)) norm.set(n,c); }); return {exact,norm}; });
  return ix.exact.get(code)||ix.norm.get(normC(code))||null; }
function svcRM(p,svc,code){ const c=svcCenter(p,svc,code); if(!c) return ''; const a=asgMap(p,svc)[c.code]||{}; return (a.rmN!==undefined&&!a.rm)?a.rmN:((db.employees.find(e=>e.id===a.rm)||{}).name||''); }
function svcVendor(p,svc,code){ const c=svcCenter(p,svc,code); return c?vcLabel(c):''; }
function svcOps(p,svc,code,d){
  const c=svcCenter(p,svc,code); if(!c) return '';
  const ix=taskMemo('ops|'+p.code+'|'+svc,()=>{ const st=((db.opc||{})[p.code+'|'+svc+'|Operator Calling'])||{}, m=new Map();   // center|day -> its operators
    Object.keys(st).forEach(k=>{ const x=k.split('|'), v=st[k]; if(x.length!==3||!v||!(v.name||v.num)) return; const g=x[0]+'|'+(+x[1]); if(!m.has(g)) m.set(g,[]); m.get(g).push([+x[2],(v.name||'')+(v.num?'-'+v.num:'')]); });
    m.forEach((a,g)=>m.set(g,a.sort((u,v)=>u[0]-v[0]).map(x=>x[1]).join(', '))); return m; });
  return ix.get(c.code+'|'+d)||'';
}
