// Progress: how training goes, and whether the openings get better in real games.
import {Chess} from './chess.js';
const $=i=>document.getElementById(i), DEPTH=20;   // position checked: after 10 moves by each side
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const many=(n,w)=>`${n} ${w}${n===1?'':'s'}`;
export const dayKey=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const back=n=>{const d=new Date();d.setHours(12);d.setDate(d.getDate()-n);return dayKey(d)};
const pc=(f,n)=>Math.round(100*f/n), sg=v=>Math.abs(v)<.05?'0.0':(v>0?'+':'−')+Math.abs(v).toFixed(1);

export function progress(ctx){
  const{ask,store,getData,getOps,getLines,need,openOpening,screen}=ctx;
  let ev=store.get('ot-ev2',{}),busy=false;
  const id=g=>g.id||g.m.join('');
  const log=()=>store.get('ot-log',{});
  function add(k,o){const L=log(),e=((L[dayKey()]??={})[k]??={n:0,f:0,d:0,c:0});for(const x in o)e[x]=(e[x]||0)+o[x];store.set('ot-log',L)}
  // Sum of the opening moves practised between two days ago-counts, for one opening or all.
  function sum(from,to,k){const L=log(),r={n:0,f:0,d:0,c:0};for(let i=to;i<=from;i++)for(const[x,e]of Object.entries(L[back(i)]||{}))if(k?x===k:x!=='#eg')for(const y in r)r[y]+=e[y]||0;return r}

  /* one Stockfish check per game, in the background */
  async function scan(){
    if(busy||!getData().mine)return;busy=true;let n=0;
    for(;;){const g=getData().games.find(g=>ev[id(g)]===undefined);if(!g)break;
      const c=new Chess();let v=null;try{for(const m of g.m.slice(0,DEPTH))c.move(m)}catch{}
      if(c.isCheckmate())v=c.turn()===g.c?-500:500;
      else if(c.history().length>=8){const cp=(await ask(c.fen(),{ms:150,low:true,n:1}))[0]?.cp;if(cp!=null)v=Math.max(-500,Math.min(500,c.turn()===g.c?cp:-cp))}
      ev[id(g)]=v;if(++n%10===0){store.set('ot-ev2',ev);paint()}}
    store.set('ot-ev2',ev);busy=false;paint()}

  const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
  function stat(gs){const e=gs.map(g=>ev[id(g)]).filter(v=>v!=null).map(v=>v/100),r=gs.map(g=>g.r).filter(v=>v!=null),m=e.length?mean(e):null;
    return{n:e.length,m,se:e.length>1?Math.sqrt(e.reduce((t,v)=>t+(v-m)**2,0)/(e.length-1)/e.length):9,s:r.length?Math.round(100*mean(r)):null}}
  // Newest games against the older ones; from the day training began, once there are enough games since.
  function compare(gs,k){
    const a=gs.filter(g=>g.ts).sort((x,y)=>y.ts.localeCompare(x.ts));if(a.length<10)return{few:a.length};
    let cut=Math.min(30,Math.max(5,Math.round(a.length/3))),since='';
    if(k){const L=log(),d=Object.keys(L).filter(d=>L[d][k]).sort()[0];if(d){const n=a.filter(g=>g.ts.slice(0,10)>d).length;if(n>=5&&a.length-n>=5){cut=n;since=d}}}
    const now=stat(a.slice(0,cut)),old=stat(a.slice(cut));if(now.n<4||old.n<4)return{few:a.length,wait:busy};
    const d=now.m-old.m,sure=Math.abs(d)>=.2&&Math.abs(d)>1.5*Math.hypot(now.se,old.se);
    return{now,old,since,a:cut,b:a.length-cut,v:!sure?0:d>0?1:-1}}
  const WORD={1:'Better','-1':'Worse',0:'No clear change'};

  function streak(){const L=log();let i=L[back(0)]?0:1,n=0;while(L[back(i)]){n++;i++}return n}
  function tile(v,t,s){const d=el('div','tl');d.append(el('b','',v),el('span','',t));if(s)d.append(el('small','',s));return d}
  function paint(){
    home();if(screen()!=='progress')return;
    const w=sum(6,0),p=sum(13,7),lines=getLines(),any=Object.keys(log()).length;
    $('pt').replaceChildren(
      tile(w.n?pc(w.f,w.n)+'%':'–','Right first time',w.n&&p.n?`${pc(p.f,p.n)}% the week before`:'last 7 days'),
      tile(w.n,'Moves practised','last 7 days'),
      tile(`${lines.filter(l=>l.run>=need).length}/${lines.length}`,'Lines learned'),
      tile(streak(),'Days in a row'));
    $('pe').hidden=!!any;$('pd').hidden=!any;
    const days=Array.from({length:14},(_,i)=>({k:13-i,...sum(13-i,13-i)})),mx=Math.max(8,...days.map(d=>d.n));
    $('pd').replaceChildren(...days.map(d=>{const c=el('div','dy'),b=el('div','cl'),f=el('i'),dt=new Date();dt.setDate(dt.getDate()-d.k);
      b.style.height=d.n?Math.max(6,100*d.n/mx)+'%':'2px';f.style.height=d.n?100*d.f/d.n+'%':'0';b.append(f);const h=el('div','bx');h.append(b);c.append(h,el('span','',d.k%2?'':d.k?String(dt.getDate()):'Today'));
      c.title=`${dt.toDateString()}: ${many(d.n,'move')}${d.n?`, ${pc(d.f,d.n)}% right first time`:''}`;return c}));
    $('pd').setAttribute('aria-label',`Moves practised in the last 14 days: ${days.map(d=>d.n).join(', ')}`);$('pk').hidden=!any;
    const D=getData(),dated=D.mine&&D.games.some(g=>g.ts),todo=D.mine?D.games.filter(g=>ev[id(g)]===undefined).length:0;
    $('pgr').textContent=D.mine?'Get my newest games':'Import games';
    $('pgs').textContent=!D.mine?'Import your games to see if your openings improve.':!dated?'Get your games once more. The dates are needed to compare recent games with older ones.':todo?`Checking your games, ${D.games.length-todo} of ${D.games.length}`:'';$('pgs').hidden=!$('pgs').textContent;
    $('po').hidden=$('pl').hidden=$('ph').hidden=!dated;if(!dated)return;
    const o=compare(D.games);
    $('po').replaceChildren(...(o.now?[tile(`${sg(o.old.m)} → ${sg(o.now.m)}`,'Position after 10 moves',WORD[o.v]),tile(`${o.old.s}% → ${o.now.s}%`,'Score',`last ${o.a} games against the ${o.b} before`)]:[]));
    const rank=r=>r.now?0:1;
    $('pl').replaceChildren(...getOps().map(x=>({x,...compare(x.games,x.k)})).sort((a,b)=>rank(a)-rank(b)).map(r=>{
      const b=el('button','pg'),t=sum(29,0,r.x.k),v=el('em',r.v>0?'up':r.v<0?'dn':'',r.now?WORD[r.v]:r.wait?'Checking':'Too few games');
      b.append(el('b','',`${r.x.name}, ${r.x.c==='w'?'White':'Black'}`),v);
      if(r.now)b.append(el('span','',`After 10 moves ${sg(r.old.m)} → ${sg(r.now.m)}, score ${r.old.s}% → ${r.now.s}%`),el('small','',r.since?`${many(r.a,'game')} since you began training it, ${r.b} before`:`Last ${many(r.a,'game')} against the ${r.b} before`));
      else b.append(el('span','',`${many(r.few,'game')}. At least 10 are needed.`));
      if(t.n)b.append(el('small','',`Training: ${pc(t.f,t.n)}% right first time, ${many(t.n,'move')} in 30 days`));
      b.onclick=()=>openOpening(r.x);return b}))}
  function home(){const w=sum(6,0);$('nPT').textContent=w.n?`${pc(w.f,w.n)}% right first time this week`:'Your training and your openings over time'}
  return{add,home,show(){paint();scan()}}}
