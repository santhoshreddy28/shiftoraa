(function(){
'use strict';
const E=Engine,$=s=>document.querySelector(s),pct=v=>Math.round(v*100)+'%';
const S={seed:3,n:16,q:.8,f:20,exam:false,sel:null,stu:null};
let sc,D,x,R;

/* routing + theme */
function route(){
  const id=(location.hash||'#home').slice(1);
  const v=document.getElementById(id)?id:'home';
  document.querySelectorAll('.view').forEach(e=>e.classList.toggle('on',e.id===v));
  document.querySelectorAll('#tabs a').forEach(a=>a.classList.toggle('on',a.hash==='#'+v));
  scrollTo(0,0);
}
addEventListener('hashchange',route);
try{const t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}
$('#theme').onclick=()=>{
  const d=document.documentElement,dark=getComputedStyle(d).getPropertyValue('--bg').trim()==='#0a0a0a';
  d.dataset.theme=dark?'light':'dark';
  try{localStorage.setItem('theme',d.dataset.theme)}catch(e){}
};

/* model */
function solve(){
  const P=JSON.parse(JSON.stringify(E.DEFAULT_PARAMS));
  P.q=S.q;P.exam=S.exam;P.alpha=E.normAlpha([.4,.25,S.f/100,.2]);
  sc=E.makeScenario(S.seed,S.n);D=E.derive(sc,P);
  x=E.solve(D,{seed:1,iters:15000}).x;R=E.evaluate(D,x);
  S.P=P;
  render();
}

function render(){
  const N=D.N,jobs=sc.jobs;
  const cov=Math.round(R.covered/N*100);
  $('#k-cov').textContent=cov+'%';
  $('#k-fair').textContent=R.delta.toFixed(2);
  $('#kpis').innerHTML=[[cov+'%','Shifts covered'],[pct(R.avgMatch),'Avg. match'],[R.totalHours+' h','Hours assigned'],[R.delta.toFixed(2),'Fairness gap'],[R.viol.length,'Rule violations']]
    .map(([a,b])=>`<div><b>${a}</b><span>${b}</span></div>`).join('');

  let h='<div class="h"></div>'+E.DAYS.map(d=>`<div class="h">${d}</div>`).join('');
  jobs.forEach(j=>{
    h+=`<div class="r">${j.role}<small>${E.EMPLOYERS.find(e=>e.id===j.emp).name}</small></div>`;
    for(let d=0;d<7;d++){
      const sh=sc.shifts.filter(s=>s.job===j.id&&s.day===d);
      h+='<div>'+sh.map(s=>{
        const c=R.cnt[s.id],r=D.R[s.id],cl=c<r?'low':c>r?'hi':'';
        return `<button class="chip ${cl} ${S.sel===s.id?'sel':''}" data-k="${s.id}">${c}/${r} · ${s.start}–${s.end}h</button>`;
      }).join('')+'</div>';
    }
  });
  $('#week').innerHTML=h;
  document.querySelectorAll('.chip').forEach(b=>b.onclick=()=>{S.sel=+b.dataset.k;S.stu=null;render();});
  detail();insights();
}

function detail(){
  const el=$('#detail');
  if(S.sel==null){return}
  const k=S.sel,s=sc.shifts[k],N=D.N;
  const rows=sc.students.map((st,i)=>[st,i]).filter(([st,i])=>x[i*N+k]);
  let h=`<h3>${E.DAYS[s.day]} · ${s.role} · ${s.start}:00–${s.end}:00</h3>
  <p class="note">Forecast demand ${D.yhat[k].toFixed(0)} → ${D.R[k]} staff needed · ${rows.length} assigned</p>`;
  h+=rows.length?rows.map(([st,i])=>`<div class="srow" data-i="${i}"><span>${st.name}</span><span>${pct(D.m[i*N+k])} match</span></div>`).join(''):'<p class="note" style="margin-top:12px">Nobody eligible could be assigned.</p>';
  if(S.stu!=null){
    const ex=E.explain(D,S.stu,k);
    h+='<div class="why">'+ex.contrib.map(([n,w,v])=>`<div><div class="bl" style="grid-template-columns:90px 1fr 40px;margin:0"><span>${n}</span><div class="bar"><i style="width:${Math.round(v*100)}%"></i></div><span>${pct(v)}</span></div></div>`).join('')+`<p class="note">${ex.st.name}: ${ex.pt.d} min travel · weights S ${ex.w.S}, A ${ex.w.A}, L ${ex.w.L}, P ${ex.w.P}</p></div>`;
  }
  el.innerHTML=h;
  el.querySelectorAll('.srow').forEach(r=>r.onclick=()=>{S.stu=+r.dataset.i;detail();});
}

function insights(){
  $('#bars').innerHTML=sc.students.map((st,i)=>R.hhat[i]==null?'':
    `<div class="bl"><span>${st.name}</span><div class="bar"><i style="width:${Math.min(100,Math.round(R.hhat[i]*100))}%"></i></div><span>${R.hrs[i]}h</span></div>`).join('');
  const g=R.groups,keys=Object.keys(g);
  $('#groups').innerHTML=keys.map(k=>`<div class="bl"><span>Group ${k}</span><div class="bar"><i style="width:${Math.round(g[k].got/g[k].n*100)}%"></i></div><span>${pct(g[k].got/g[k].n)}</span></div>`).join('');
  $('#gnote').textContent=`Share of eligible students who received a shift. Gap ${Math.round(R.deo*100)} pts (tolerance ${Math.round(S.P.eps*100)}). Group is audit-only, never a model input.`;
}

/* controls */
let t;const later=()=>{clearTimeout(t);t=setTimeout(solve,120)};
const lvl=f=>f<15?'Low':f<40?'Medium':'High';
$('#c-n').oninput=e=>{S.n=+e.target.value;$('#o-n').textContent=S.n;S.sel=null;later()};
$('#c-q').oninput=e=>{S.q=e.target.value/100;$('#o-q').textContent=e.target.value+'%';later()};
$('#c-f').oninput=e=>{S.f=+e.target.value;$('#o-f').textContent=lvl(S.f);later()};
$('#c-exam').onchange=e=>{S.exam=e.target.checked;later()};
$('#shuffle').onclick=()=>{S.seed=Math.floor(Math.random()*900)+1;S.sel=null;solve()};

/* hypothesis lab */
$('#runlab').onclick=function(){
  const b=this;b.disabled=true;$('#lab').innerHTML='<p class="note">Running…</p>';
  E.runLab(12,S.P,p=>{b.textContent=Math.round(p*100)+'%'},res=>{
    const m=k=>a=>a.reduce((s,r)=>s+r[k],0)/a.length;
    const q=m('q')(res.h1),l=m('last')(res.h1),dl=m('dLow')(res.h2),dh=m('dHigh')(res.h2),
          cl=m('cLow')(res.h2),ch=m('cHigh')(res.h2),sl=m('low')(res.h3),sh=m('high')(res.h3),
          hu=m('hu')(res.h4),he=m('he')(res.h4),gu=m('gu')(res.h4),ge=m('ge')(res.h4);
    const c=(id,t,a,ok)=>`<div><span class="note">${id}</span><b>${a}</b><span class="tag ${ok?'':'no'}">${ok?'Supported':'Not supported'} in this run</span><p class="note">${t}</p></div>`;
    $('#lab').innerHTML=
      c('H1 · Forecast',`Mismatch hours ${q.toFixed(0)} vs ${l.toFixed(0)} (last week)`,Math.round((1-q/l)*100)+'% less',q<l)+
      c('H2 · Fairness',`Dispersion ${dl.toFixed(2)} → ${dh.toFixed(2)}; coverage cost ${cl.toFixed(0)} → ${ch.toFixed(0)}`,(dl-dh>0?'−':'+')+Math.abs(dl-dh).toFixed(2),dh<dl)+
      c('H3 · Stability',`Plan changes ${sl.toFixed(0)} → ${sh.toFixed(0)}`,(sl-sh).toFixed(0)+' fewer',sh<sl)+
      c('H4 · Exam caps',`Hours ${hu.toFixed(0)} → ${he.toFixed(0)}; unmet hours ${gu.toFixed(0)} → ${ge.toFixed(0)}`,Math.round(hu-he)+' h less',he<hu);
    b.disabled=false;b.textContent='Run again';
  });
};

route();solve();
})();
