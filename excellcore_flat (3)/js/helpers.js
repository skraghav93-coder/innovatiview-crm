/* [02] HELPERS - shared state, small utilities, the 10 digit mobile rule, safe file names, call popup */
/* =====================================================================
   Shared state and small utilities used by every other file.
   Load order matters: config.js > helpers.js > supabase-sync.js > ... > main.js
   ===================================================================== */
const KEY = 'excellcore_v2';   // old localStorage key, only read once to offer a one-time import
let db;                        // in-memory copy of the data; supabase-sync.js loads and saves it

/* [02.1] Helpers */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* Dates as "19 Nov 2026". One formatter, and each date formatted once: this runs for every row and column of the sheets. */
const FMT_D = new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric'}), FMT_C = new Map();
const fmtDate = d => { if(!d) return '–'; const k = d instanceof Date ? d.getTime() : d; let v = FMT_C.get(k);
  if(v === undefined){ const t = new Date(d); v = isNaN(t) ? 'Invalid Date' : FMT_D.format(t); if(FMT_C.size > 5000) FMT_C.clear(); FMT_C.set(k, v); } return v; };
function toast(msg, err){ const t=document.createElement('div'); t.className='toast'+(err?' err':''); t.textContent=msg; $('#toasts').append(t); setTimeout(()=>t.remove(),3000); }
function openModal(title, body, footer, wide){ $('.modal').classList.toggle('wide',!!wide); $('#mt').textContent=title; $('#mb').innerHTML=body; $('#mfoot').innerHTML=footer||''; $('#ov').classList.add('show'); }
function closeModal(){ $('#ov').classList.remove('show');
  /* a recording (or video) in the window stops when it closes - before, it kept playing after the cross */
  document.querySelectorAll('#mb audio,#mb video').forEach(m=>{ try{ m.pause(); const u=m.getAttribute('src'); m.removeAttribute('src'); m.load(); if(u&&u.startsWith('blob:')) URL.revokeObjectURL(u); }catch(e){} }); }
const val = id => { const e=$('#'+id); return e ? e.value.trim() : ''; };
const checked = name => [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(e=>e.value);

/* Custom rounding: 8.5 -> 8, 8.6 -> 9 */
function customRound(num) {
  const decimal = num - Math.floor(num);
  if (decimal <= 0.5) {
    return Math.floor(num);
  } else {
    return Math.ceil(num);
  }
}

/* ---- [02.2] Mobile numbers: the 10 digit rule ----
   A mobile number is 10 digits and starts with 6, 7, 8 or 9. A +91, 91 or 0 in front is dropped; spaces and dashes are ignored. */
function normMobile(v){ let d=String(v??'').replace(/\D/g,''); if(d.length===12&&d.startsWith('91')) d=d.slice(2); else if(d.length===11&&d.startsWith('0')) d=d.slice(1); return d; }
const mobileOk=v=>/^[6-9]\d{9}$/.test(normMobile(v));
const MOBILE_RULE='A mobile number must have 10 digits and start with 6, 7, 8 or 9 (a +91 or 0 in front is fine).';
/* For an input that holds a mobile number: '' when empty, the clean 10 digits when valid; null (after a message, and with the old value put back) when not. */
function checkMobileInput(el){ const raw=String(el.value||'').trim(); if(!raw) return ''; const d=normMobile(raw);
  if(!mobileOk(d)){ toast(MOBILE_RULE+' "'+raw+'" was not saved.',true); el.value=el.defaultValue||''; return null; } el.value=d; el.defaultValue=d; return d; }
const mobAttrs='inputmode="tel" maxlength="16" pattern="[0-9+ -]*"';

/* ---- [02.3] File names: a Project ID can hold "/" which is not allowed in a file name ---- */
const fsafe=s=>String(s??'').replace(/[\\/:*?"<>|]+/g,'-');

/* ---- [02.4] Call popup: a cell that lists several "Name-Number" entries opens a small list with a Call button for each ---- */
const PHONE_RE=/(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
function phonesIn(text){
  const out=[], seen=new Set();
  String(text??'').split(/[,;\n]+/).forEach(part=>{ const ms=part.match(PHONE_RE); if(!ms) return;
    const name=part.replace(PHONE_RE,'').replace(/[\s\-–:/()]+$/,'').replace(/^[\s\-–:/()]+/,'').trim();
    ms.forEach(m=>{ const n=normMobile(m); if(mobileOk(n)&&!seen.has(n)){ seen.add(n); out.push({name,num:n}); } }); });
  return out;
}
const CALL_IC='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';
/* The cell text, plus a phone button when it holds at least one valid number */
function callCell(text,title,rk){ const t=String(text??''), n=phonesIn(t).length; if(!n) return esc(t);   /* rk: the sheet row, for AI calls */
  return `<span class="callcell"><span>${esc(t)}</span><button type="button" class="btn ghost sm callbtn" title="Call (${n})" aria-label="Call ${n} number${n>1?'s':''}" data-t="${esc(t)}" data-h="${esc(title||'')}"${rk!==undefined?` data-rk="${esc(rk)}"`:''} onclick="callPop(this)">${CALL_IC}${n>1?'<small>'+n+'</small>':''}</button></span>`; }
/* A clock time typed in many ways (8:30, 08.30, 830, 8:30 pm, 20:30, or an Excel time) -> "08:30" (24 hour); null when it is not a time */
function normTime(v){ let s=String(v??'').trim().toLowerCase(); if(!s) return '';
  if(/^0?\.\d+$/.test(s)){ const m=Math.round(parseFloat(s)*1440); return String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0'); }   // Excel keeps a time as part of a day
  const m=s.replace(/\s+/g,' ').match(/^(\d{1,2})(?:[:.\s]?(\d{2}))?(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?$/); if(!m) return null;
  let h=+m[1], mi=m[2]===undefined?0:+m[2]; const ap=m[3]?m[3][0]:'';
  if(mi>59) return null; if(ap){ if(h<1||h>12) return null; if(ap==='p'&&h<12) h+=12; if(ap==='a'&&h===12) h=0; } else if(h>23) return null;
  return String(h).padStart(2,'0')+':'+String(mi).padStart(2,'0'); }
const TIME_RULE='Enter a time such as 08:30 or 8:30 AM.';
/* just the call button, next to an input that already shows the number */
const callBtn=(text,title)=>{ const h=callCell(text,title); return h.startsWith('<span class="callcell">')?h.replace(/^<span class="callcell"><span>[^<]*<\/span>/,'<span class="callcell">'):''; };
function callPop(btn){
  const list=phonesIn(btn.dataset.t); if(!list.length) return;
  const old=document.getElementById('cpop'); if(old){ const same=old.dataset.for===btn.dataset.t; old.remove(); if(same) return; }
  const pop=document.createElement('div'); pop.id='cpop'; pop.dataset.for=btn.dataset.t;
  pop.innerHTML=`<div class="cph"><b>${esc(btn.dataset.h||'Call')}</b><button type="button" aria-label="Close" onclick="this.closest('#cpop').remove()">×</button></div>`+(typeof aiPopHead==='function'?aiPopHead(btn):'')+list.map(x=>`<div class="cpr"><span><b>${esc(x.name||'—')}</b><small>${esc(x.num)}</small></span><span class="row" style="gap:4px;flex-wrap:nowrap"><a class="btn or sm" href="tel:+91${esc(x.num)}">${CALL_IC} Call</a>${typeof aiPopExtra==='function'?aiPopExtra(btn,x.num,x.name):''}</span></div>`).join('');
  document.body.appendChild(pop); const r=btn.getBoundingClientRect();
  pop.style.left=Math.max(8,Math.min(r.left,innerWidth-300))+'px'; pop.style.top=Math.max(8,Math.min(r.bottom+6,innerHeight-pop.offsetHeight-8))+'px';
  const off=e=>{ if(!pop.contains(e.target)&&e.target!==btn&&!btn.contains(e.target)){ pop.remove(); document.removeEventListener('mousedown',off,true); window.removeEventListener('scroll',off,true); } };
  setTimeout(()=>{ document.addEventListener('mousedown',off,true); window.addEventListener('scroll',off,true); },0);
}

/* Excel / CSV uploads keep codes as written: a center code 0101 stays "0101" (not 101).
   Code columns = Center / Centre / Client / Exam Center / VC / Vendor Code (or ID). Text cells and number cells formatted
   as 0000 keep their zeros; a CSV keeps them too. A number typed in a General cell has lost its zero inside Excel already:
   format the column as Text before typing. */
const XL_CODE = /^\s*((exam\s*)?(cent(er|re)|client|vc|vendor)\s*(code|id|no\.?)|code)\s*$/i;
function xlRead(data, opts) {
  const o = Object.assign({ type: 'array' }, opts || {}), wb = XLSX.read(data, o);
  let raw = null; try { raw = XLSX.read(data, Object.assign({}, o, { raw: true, cellDates: false })); } catch (e) { }
  wb.SheetNames.forEach(n => {
    const ws = wb.Sheets[n], rw = raw && raw.Sheets[n]; if (!ws || !ws['!ref']) return; const R = XLSX.utils.decode_range(ws['!ref']);
    for (let r = R.s.r; r <= Math.min(R.e.r, R.s.r + 5); r++) {   // header row: the first of the top rows with a code column
      const cols = []; for (let c = R.s.c; c <= R.e.c; c++) { const h = ws[XLSX.utils.encode_cell({ r, c })]; if (h && XL_CODE.test(String(h.v ?? ''))) cols.push(c); }
      if (!cols.length) continue;
      cols.forEach(c => { for (let rr = r + 1; rr <= R.e.r; rr++) { const a = XLSX.utils.encode_cell({ r: rr, c }), x = ws[a]; if (!x || x.t === 's') continue;
        const y = rw && rw[a], t = y && y.t === 's' ? String(y.v) : x.w !== undefined ? String(x.w).trim() : String(x.v ?? '');
        ws[a] = { t: 's', v: t, w: t }; } });
      break;
    }
  });
  return wb;
}

/* Loading progress on every screen: while any data is loading or saving (database, server functions, PARAM, Google Sheet),
   a bar runs along the top of the page and "Loading..." shows under the header. Quick calls (under 0.25 s) show nothing. */
(() => {
  if (typeof window === 'undefined' || !window.fetch || window.__netWrapped) return; window.__netWrapped = true;
  const real = window.fetch.bind(window); let busy = 0, showT = null, hideT = null;
  const el = () => { let b = document.getElementById('netload'); if (!b && document.body) { b = document.createElement('div'); b.id = 'netload'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite');
    b.innerHTML = '<div class="nl-bar"></div><div class="nl-pill"><span class="nl-spin"></span><span class="nl-txt">Loading...</span></div>'; document.body.appendChild(b); } return b; };
  const upd = () => {
    if (busy > 0) { clearTimeout(hideT); if (!showT) showT = setTimeout(() => { showT = null; const b = el(); if (b && busy > 0) { b.classList.add('on'); b.querySelector('.nl-txt').textContent = busy > 1 ? `Loading... (${busy})` : 'Loading...'; } }, 250); else { const b = document.getElementById('netload'); if (b && b.classList.contains('on')) b.querySelector('.nl-txt').textContent = busy > 1 ? `Loading... (${busy})` : 'Loading...'; } }
    else { clearTimeout(showT); showT = null; hideT = setTimeout(() => { const b = document.getElementById('netload'); if (b) b.classList.remove('on'); }, 150); }
  };
  window.fetch = function (...a) { busy++; upd(); let p; try { p = real(...a); } catch (e) { busy--; upd(); throw e; } return p.finally(() => { busy = Math.max(0, busy - 1); upd(); }); };
})();

/* [37] Sheet tools in a slim panel on the right edge: an arrow tab; the panel opens when the pointer goes there (or on a click /
   keyboard focus) and hides again otherwise, so the sheet keeps the width and height. */
const qPanel = html => `<aside class="qpanel" id="qpanel" aria-label="Sheet tools"><button type="button" class="qtab" onclick="qpToggle()" aria-expanded="false" title="Sheet tools: upload, export, columns, AI calling ...">◀<span>Tools</span></button><div class="qbody"><div class="qhd"><b>Sheet tools</b><button type="button" class="btn ghost sm" onclick="qpToggle(false)" aria-label="Close tools">▶</button></div>${html}</div></aside>`;
function qpToggle(on) { const q = document.getElementById('qpanel'); if (!q) return; const o = on === undefined ? !q.classList.contains('open') : on; q.classList.toggle('open', o); const t = q.querySelector('.qtab'); if (t) t.setAttribute('aria-expanded', String(o)); }
document.addEventListener('mousedown', e => { const q = document.getElementById('qpanel'); if (q && q.classList.contains('open') && !q.contains(e.target) && !e.target.closest('#fpop,#tspop,.modal,#ov,.pop')) qpToggle(false); });

/* [37] close state names are the same state: "Jammu & Kashmir" = "Jammu and Kashmir" = "Jammu, Kashmir" (same rule as ec_state_key in sql_048) */
function stateKey(x){ return [...new Set(String(x||'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').split(' ').filter(w=>w&&!['and','the','of'].includes(w)))].sort().join(' '); }
const sameState=(a,b)=>stateKey(a)===stateKey(b);

/* [46] an exam date the portal accepts: YYYY-MM-DD, a real day, year 2020-2099 (a date box lets "20226" through) */
function dateOk(v){ const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v||'')); if(!m) return false; const y=+m[1], d=new Date(Date.UTC(y,+m[2]-1,+m[3]));
  return y>=2020&&y<=2099&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]; }
const DATE_RULE='The date must be a real date between 2020 and 2099 (check the year: 4 digits).';

/* [47] project status follows its exam dates: Active from 7 days before the first exam date, Completed after the last one,
   Upcoming before that. Postponed / Cancelled / Archived are set by hand and stay. (The daily job does the same in the database.) */
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
function projAuto(p) {
  if (!p || ['Postponed', 'Cancelled', 'Archived'].includes(p.status)) return p && p.status;
  const ds = (typeof projDates === 'function' ? projDates(p) : []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)); if (!ds.length) return p.status || 'Upcoming';
  const t = todayIST(), f = new Date(ds[0] + 'T00:00:00Z'); f.setUTCDate(f.getUTCDate() - 7);
  return t > ds[ds.length - 1] ? 'Completed' : t >= f.toISOString().slice(0, 10) ? 'Active' : 'Upcoming';
}
/* project order everywhere: Active, Upcoming, then past (Completed / Postponed / Cancelled / Archived); each by the latest exam start date first */
const projRank = p => p.status === 'Active' ? 0 : p.status === 'Upcoming' ? 1 : 2;
const projStart = p => ((typeof projDates === 'function' ? projDates(p) : [])[0]) || p.start || p.date || '';
const projOrder = (a, b) => projRank(a) - projRank(b) || String(projStart(b)).localeCompare(String(projStart(a))) || String(a.exam || a.name || '').localeCompare(String(b.exam || b.name || ''));
