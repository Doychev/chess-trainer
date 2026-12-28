import {Chess} from './chess.js';
import {Chessground} from './chessground.js';
import {STARTER} from './starter.js';
import {endgames,endgameData} from './endgame.js';
import {progress} from './progress.js';
import {explainer} from './explain.js';
const $=i=>document.getElementById(i), store={get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const DIRECT=true; // this site can call Lichess and Chess.com itself
const PLIES=26, OWN=8, OK=30, NEAR=20; // stored half-moves per game; moves to find per line; loss that counts as a weak habit; loss accepted in 'close' mode (top 3 only)
const key=f=>f.split(' ').slice(0,4).join(' ');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pawns=c=>(Math.abs(c)/100).toFixed(1);

/* ---------- engine: one worker, one job at a time; training jobs go before scan jobs ---------- */
const E={w:null,ready:null,q:[],busy:false,cache:new Map()};
E.ready=new Promise((ok,no)=>{
  try{E.w=new Worker('sf.js')}catch(e){return no(e)}
  E.w.onerror=e=>no(e);
  E.w.addEventListener('message',e=>{if(typeof e.data!=='string')return;
    if(e.data==='uciok')E.w.postMessage('isready');
    if(e.data==='readyok')ok()});
  E.w.postMessage('uci');setTimeout(()=>no(new Error('timeout')),90000)});
E.ready.then(()=>{$('eng').textContent='Stockfish 18 is running on this device.';pump()},
  ()=>{$('eng').textContent='Stockfish could not start in this browser, so moves cannot be judged. Try opening the page in Safari or Chrome.';status('Stockfish did not start','bad')});
function ask(fen,{ms=1100,only='',low=false,n=4}={}){
  const k=key(fen)+'|'+only+(n!==4?'|'+n:'');const c=E.cache.get(k);if(c&&c.ms>=ms)return c.p;
  let done;const p=new Promise(r=>done=r),job={fen,ms,only,low,n,done};
  E.cache.set(k,{ms,p});low?E.q.push(job):E.q.splice(E.q.findIndex(j=>j.low)<0?E.q.length:E.q.findIndex(j=>j.low),0,job);
  pump();return p}
async function pump(){
  if(E.busy)return;E.busy=true;try{await E.ready}catch{return}
  while(E.q.length){const j=E.q.shift();j.done(await run(j))}
  E.busy=false}
function run(j){return new Promise(r=>{const pv=[];
  const h=e=>{const s=e.data;if(typeof s!=='string')return;
    const m=s.match(/ multipv (\d+) .*?score (cp|mate) (-?\d+)\b(?! (?:lower|upper)).* pv (.+)/);
    if(m)pv[m[1]-1]={uci:m[4].split(' ')[0],pv:m[4].trim().split(' '),cp:m[2]==='cp'?+m[3]:(m[3]>0?10000:-10000)-m[3]*10};
    if(s.startsWith('bestmove')){E.w.removeEventListener('message',h);r(pv.filter(Boolean))}};
  E.w.addEventListener('message',h);
  E.w.postMessage('setoption name MultiPV value '+(j.only?1:j.n));
  E.w.postMessage('position fen '+j.fen);
  E.w.postMessage(`go movetime ${j.ms}`+(j.only?' searchmoves '+j.only:''))})}
// How much a move gives away, in centipawns, against the best move.
async function judge(fen,uci,opt){
  const pv=await ask(fen,opt);if(!pv.length)return null;
  const hit=pv.find(x=>x.uci===uci);let cp=hit?.cp;
  if(cp==null){const one=await ask(fen,{...opt,only:uci});cp=Math.min(one[0]?.cp??-9999,pv[pv.length-1].cp)}
  return{loss:Math.max(0,pv[0].cp-cp),best:pv[0],pv}}

/* ---------- games ---------- */
function parse(text,user){
  const out=[],u=user.trim().toLowerCase();let seen=0;
  for(const g of text.replace(/\r/g,'').split(/\n(?=\[Event )/)){
    const tag=n=>g.match(new RegExp(`\\[${n} "([^"]*)"\\]`))?.[1]||'';
    const body=g.replace(/^\s*\[\w+ ".*"\]\s*$/gm,'').trim();if(!body)continue;seen++;
    if(tag('FEN')||(tag('Variant')&&tag('Variant')!=='Standard'))continue;
    const c=tag('White').toLowerCase()===u?'w':tag('Black').toLowerCase()===u?'b':'';if(!c)continue;
    const m=body.replace(/\{[^}]*\}|\$\d+|;.*$/gm,' ').replace(/\d+\.(\.\.)?/g,' ').split(/\s+/).filter(x=>/^[KQRBNOa-h]/.test(x)).slice(0,PLIES).map(x=>x.replace(/[?!]+$/,''));
    if(m.length<4)continue;
    const res=tag('Result');
    const open=tag('Opening'),id=tag('Link')||(/lichess\.org\/\w+/.test(tag('Site'))?tag('Site'):'');
    const day=(tag('UTCDate')||tag('Date')).replace(/\./g,'-');
    out.push({...endgameData(body,tag,c==='w'),ts:/^\d{4}-\d\d-\d\d$/.test(day)?`${day} ${tag('UTCTime')}`:'',id,c,o:open&&open!=='?'?open:fromSlug(tag('ECOUrl'))||num(m.slice(0,3)),m,r:res==='1/2-1/2'?.5:res==='1-0'?+(c==='w'):res==='0-1'?+(c==='b'):null,n:1})}
  return{out,seen}}
// Chess.com gives only a link such as .../openings/Queens-Gambit-Declined-3.Nc3. Returns the family name, in Lichess's wording.
function fromSlug(url){
  const w=(url.split('/openings/')[1]||'').replace(/-?(\.\.\.|\d+\.).*$/,'').split('-').filter(Boolean);if(!w.length||w[0]==='Undefined')return '';
  let i=w.findIndex(x=>/^(Defense|Opening|Game|Gambit|Attack|System)$/.test(x));if(i<0)i=w.length-1;if(/^(Declined|Accepted)$/.test(w[i+1]))i++;
  const n=w.slice(0,i+1).join(' ').replace(/\b(Queen|King|Bird|Bishop|Petrov|Alekhine)s\b/g,"$1's").replace('Vant ',"Van't ").replace('Grunfeld','Grünfeld').replace(/\b(Caro Kann|Nimzo Indian|Bogo Indian|Semi Slav|Nimzowitsch Larsen|Blackmar Diemer|Neo Grünfeld)\b/,x=>x.replace(' ','-'));
  return /Sicilian Defense$/.test(n)?'Sicilian Defense':({'Ruy Lopez Opening':'Ruy Lopez',"Queen's Pawn Opening":"Queen's Pawn Game","King's Pawn Opening":"King's Pawn Game",'Giuoco Piano Game':'Italian Game',"Alekhine's Defense":'Alekhine Defense',"Petrov's Defense":"Petrov's Defense"}[n]||n)}
const num=(m,p=0)=>m.map((s,i)=>(p+i)%2?(i?s:`${(p+i>>1)+1}...${s}`):`${(p+i>>1)+1}. ${s}`).join(' ');
function group(games){
  const map=new Map();
  for(const g of games){const name=g.o.split(':')[0],k=g.c+name;if(!map.has(k))map.set(k,{k,name,c:g.c,games:[],n:0});const o=map.get(k);o.games.push(g);o.n+=g.n}
  const top=[...map.values()].sort((a,b)=>b.n-a.n).slice(0,10);
  for(const o of top){
    const r=o.games.filter(g=>g.r!=null);o.score=r.length?Math.round(100*r.reduce((s,g)=>s+g.r,0)/r.length):null;
    let set=o.games,pre=[];
    while(pre.length<10){const t={};for(const g of set){const s=g.m[pre.length];if(s)t[s]=(t[s]||0)+g.n}
      const b=Object.entries(t).sort((x,y)=>y[1]-x[1])[0];if(!b||b[1]<o.n*.7)break;pre.push(b[0]);set=set.filter(g=>g.m[pre.length-1]===b[0])}
    o.pre=pre}
  return top}
// Every position reached in an opening, with the moves played there.
function index(o){
  if(o.ix)return o.ix;const ix=o.ix=new Map();
  for(const g of o.games){const c=new Chess();
    for(let i=0;i<g.m.length;i++){const k=key(c.fen());let m;try{m=c.move(g.m[i])}catch{break}
      if(!ix.has(k))ix.set(k,{fen:m.before,line:g.m.slice(0,i),t:m.color,n:0,mv:{}});
      const e=ix.get(k);e.n+=g.n;const v=e.mv[m.san]??={n:0,uci:m.lan};v.n+=g.n}}
  return ix}

/* ---------- trainer ---------- */
let data,ops,cur,S,cg,missed=store.get('ot-missed',[]);
const status=(t,c='')=>{$('st').textContent=t;$('st').className=c},say=t=>$('msg').textContent=t;
const dests=c=>{const d=new Map();for(const m of c.moves({verbose:true})){if(!d.has(m.from))d.set(m.from,[]);d.get(m.from).push(m.to)}return d};
function draw(mine=false,shapes=[]){
  const c=S.g,h=c.history({verbose:true}).at(-1),turn=c.turn()==='w'?'white':'black';
  cg.set({fen:c.fen(),orientation:S.c==='w'?'white':'black',turnColor:turn,check:c.inCheck(),lastMove:h?[h.from,h.to]:undefined,
    movable:{color:mine?turn:undefined,dests:mine?dests(c):new Map()}});
  cg.setAutoShapes(shapes);evalSoon();if(c.turn()===S.c)markNote('why1',c.fen());else $('why1').classList.remove('has');$('mv').textContent=num(c.history())||'Starting position';$('mv').scrollLeft=1e5}
/* evaluation bar: always from White's side, like Lichess */
let evT;
function bar(cp,turn){ // cp from the side to move
  const w=turn==='w'?cp:-cp,a=Math.abs(w),mate=a>=9000,n=mate?Math.max(1,Math.round((10000-a)/10)):0;
  const pct=mate?(w>0?100:0):50+50*(2/(1+Math.exp(-.00368208*w))-1),t=mate?`${w<0?'−':''}#${n}`:a<5?'0.0':(w>0?'+':'−')+pawns(w);
  paintBar(pct,t,mate?`${w>0?'White':'Black'} mates in ${n}`:a<5?'Equal':`${w>0?'White':'Black'} is ahead by ${pawns(w)}`)}
function paintBar(pct,t,words){const e=$('ev');$('evw').style.width=pct+'%';$('evt').textContent=t;e.className=pct<50?'bl':'';e.setAttribute('aria-label','Evaluation: '+words)}
function evalSoon(){
  clearTimeout(evT);const s=S,g=s.g,fen=g.fen(),t=g.turn();
  if(g.isGameOver())return g.isCheckmate()?paintBar(t==='w'?0:100,'#',`${t==='w'?'Black':'White'} has won by checkmate`):paintBar(50,'½','Draw');
  if(!(s.done||s.what||t===s.c))return; // the opponent is about to move: wait for the next position
  $('ev').classList.add('old');
  evT=setTimeout(async()=>{const pv=await ask(fen,s.what?{n:7,ms:1300}:{ms:500,low:true});if(S===s&&s.g.fen()===fen&&pv[0])bar(pv[0].cp,t)},200)}
const arrow=(u,b='blue')=>({orig:u.slice(0,2),dest:u.slice(2,4),brush:b});
const san=(fen,u)=>{const c=new Chess(fen);return c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'}).san};
async function start(o,line=o.pre,single=null,drill=null){
  const s=S={drill,ok:[],g:new Chess(),c:o.c,o,single,own:0,first:0,tries:0,wait:true};
  go('train');
  status(single?'Find the best move':drill?'Play the line from memory':o.name);say(`You play ${o.c==='w'?'White':'Black'}.${drill?' Start from move 1.':''}`);panel(false);draw();buttons();s.said=!!drill;
  for(const m of line){await sleep(single?90:260);if(S!==s)return;s.g.move(m);draw()}
  if(single||s.g.turn()===o.c)mine(s);else reply(s)}
function mine(s){
  if(s.drill?s.g.history().length>=s.drill.m.length:s.g.isGameOver()||(!s.single&&s.own>=(s.max??OWN)))return end(s);
  s.tries=0;s.wait=false;s.bad=s.hintAt=null;draw(true);if(!s.drill)ask(s.g.fen());
  if(!s.said)status('Your move');s.said=false}
async function reply(s){
  if(s.drill){s.wait=true;draw();const m=s.drill.m[s.g.history().length];if(!m)return end(s);await sleep(350);if(S!==s)return;s.g.move(m);return mine(s)}
  s.wait=true;draw();if(s.g.isGameOver()||s.own>=(s.max??OWN))return end(s);
  const fen=s.g.fen(),e=index(s.o).get(key(fen));let mv;await sleep(420);
  // Updating a saved line: keep the opponent's old reply for as long as it still makes sense.
  const old=s.old?.[s.g.history().length];
  if(old){const m=s.g.moves({verbose:true}).find(m=>m.san===old),j=m&&await judge(fen,m.lan,{ms:500});if(S!==s)return;if(j&&j.loss<=50)mv=old;else s.old=null}
  if(mv);else if(e){const a=Object.entries(e.mv);let x=Math.random()*a.reduce((t,[,v])=>t+Math.sqrt(v.n),0);for(const[m,v]of a){mv=m;if((x-=Math.sqrt(v.n))<0)break}}
  else{const pv=await ask(fen,{ms:500}).catch(()=>[]);const c=pv.filter(p=>pv[0].cp-p.cp<25);const p=c[Math.random()*c.length|0];if(!p)return S===s&&end(s);mv=san(fen,p.uci)}
  if(S!==s)return;s.g.move(mv);s.out=!e;mine(s)}
async function played(from,to){
  const s=S;if(s.what)return choose(new Chess(s.g.fen()).move({from,to,promotion:'q'}).san);
  if(s.wait)return;s.wait=true;
  const fen=s.g.fen(),line=s.g.history(),t=new Chess(fen),m=t.move({from,to,promotion:'q'});
  if(s.drill)return recall(s,m.san,line.length);
  s.g.move(m.san);draw();status('Checking '+m.san);say('');
  const j=await judge(fen,m.lan);if(S!==s)return;if(!j)return status('Stockfish gave no answer. Start a new line.','bad');
  bar(j.best.cp-j.loss,s.c);
  const best=san(fen,j.best.uci),habit=habitAt(s.o,fen);
  const strict=$('acc').value==='best';
  if(j.best.uci===m.lan||(!strict&&j.loss<=NEAR&&j.pv.slice(0,3).some(x=>x.uci===m.lan))){
    s.own++;PR.add(s.o.k,{n:1,f:+!s.tries});s.ok=s.g.history();buttons();if(!s.tries){s.first++;if(s.single)forget(fen)}
    s.said=true;status(j.best.uci===m.lan?`${m.san} is best`:`${m.san} is good`,'good');
    say((j.best.uci===m.lan?'':`Stockfish slightly prefers ${best}. `)+(habit&&habit.san!==m.san&&data.mine?`In your games you usually play ${habit.san} here.`:''));
    return s.single?end(s):reply(s)}
  s.tries++;s.bad={fen,uci:m.lan};if(s.tries>1)s.hintAt={fen,uci:j.best.uci};if(s.tries===1)remember(s,fen,line);
  await sleep(500);if(S!==s)return;s.g.undo();s.wait=false;
  draw(true,s.tries>1?[arrow(j.best.uci)]:[]);
  const cost=j.loss>=5000?'This loses by force':j.loss<15?'It is playable, but Stockfish rates another move higher':`This gives up ${pawns(j.loss)} pawns`;
  status(`${m.san} is not the best`,'bad');say(`${cost}. ${s.tries>1?`The best move is ${best}. Play it to go on.`:'Try again.'}`)}
// Memory drill: only the move from the saved line counts, so no engine is needed.
async function recall(s,played,i){
  const want=s.drill.m[i];s.g.move(played);draw();
  if(played===want){s.own++;PR.add(s.o.k,{n:1,f:+!s.tries});if(!s.tries)s.first++;s.said=true;status(`${want} is right`,'good');say('');return reply(s)}
  status('Checking '+played);say('');
  const fen=new Chess(s.g.history({verbose:true}).at(-1).before).fen(),slow=sleep(8000).then(()=>null);
  const q={ms:600},j=await Promise.race([judge(fen,uciOf(fen,played),q),slow]),w=j&&j.loss<150&&await Promise.race([judge(fen,uciOf(fen,want),q),slow]);if(S!==s)return;
  if(j&&w){const best=j.best.uci===uciOf(fen,played),gain=w.loss-j.loss;bar(j.best.cp-j.loss,s.c);
    if(best||gain>0||($('acc').value!=='best'&&j.loss<=NEAR&&j.pv.slice(0,3).some(x=>x.uci===uciOf(fen,played))))return offer(s,played,i,gain,best)}
  s.tries++;s.bad=j&&j.loss>=50?{fen,uci:uciOf(fen,played)}:null;if(s.tries>1)s.hintAt={fen,uci:uciOf(fen,want)};status(`${played} is not in this line`,'bad');say(s.tries>1?`The line goes ${want}. Play it to go on.`:'Try again.');
  await sleep(450);if(S!==s)return;s.g.undo();s.wait=false;draw(true,s.tries>1?[arrow(uciOf(s.g.fen(),want))]:[])}
// The move is as good as the saved one, or better: let the player choose. It never counts as a mistake.
function offer(s,played,i,gain,best){
  status(gain>=10?`${played} is better than your saved move`:best||gain>-10?`${played} is just as good`:`${played} is fine too`,'good');
  say(`${gain>=10?`It gains ${pawns(gain)} pawns. `:!best&&gain<=-10?`Your saved move is ${pawns(gain)} pawns better. `:''}${best?"It is Stockfish's first choice. ":''}Do you want it in your line?`);
  $('ctl').hidden=true;$('sw').hidden=false;$('use').textContent=`Use ${played}`;
  $('keep').onclick=()=>{if(S!==s)return;panel(false);s.g.undo();s.wait=false;draw(true);status('Your move');say('Play the move from your saved line.')};
  $('use').onclick=()=>{if(S!==s)return;PR.add(s.o.k,{n:1,f:1});const l=s.drill;
    const n=S={g:s.g,c:s.c,o:s.o,fix:l,old:l.m,max:Math.ceil((l.m.length-i)/2),ok:s.g.history(),single:null,own:1,first:1,tries:0,wait:true,said:true};
    panel(false);buttons();status(`${played} is in`,'good');say(n.max>1?'Now find the rest of the line. It is saved when you finish.':'');reply(n)}}
// Put the new version in place of the old line. Its clean runs start again.
function saveFix(s){const l=s.fix;s.fix=null;l.m=s.ok;l.run=0;lines=lines.filter(x=>x===l||x.k!==l.k||x.m.join()!==l.m.join());saveLines();return l}
const uciOf=(fen,m)=>new Chess(fen).move(m).lan;
const NEED=3; // clean runs in a row before a line counts as learned
let lines=store.get('ot-lines',[]);
function buttons(){const can=!!S.drill||(!S.single&&S.ok.length>0),b=$('again');b.disabled=!can;b.classList.toggle('go',can);$('next').classList.toggle('go',!can);
  const f=S.from,k=$('back');k.hidden=!f;if(f)k.textContent=f.length?`Other replies to ${num(f.slice(-1),f.length-1)}`:'Other first moves'}
function drill(l){const o=ops.find(o=>o.k===l.k)||{k:l.k,name:l.name,c:l.c,games:[],pre:[],n:0};if(cur!==o)pick(o);start(o,[],null,l)}
$('again').onclick=()=>{
  if(S.drill)return drill(S.drill);const m=S.ok;if(!m.length)return;if(S.fix)return drill(saveFix(S));
  let l=lines.find(x=>x.k===S.o.k&&x.m.join()===m.join());
  if(!l){l={k:S.o.k,name:S.o.name,c:S.c,m,run:0};lines.unshift(l);saveLines()}
  const f=S.from;drill(l);S.from=f;buttons()};

/* ---------- what if: pick another opponent reply, then carry on from there ---------- */
function panel(on){$('sw').hidden=true;$('wi').hidden=!on;$('ctl').hidden=on}
function whatIf(line,prev){
  const g=new Chess();for(const m of line)g.move(m);
  const s=S={what:true,g,c:prev.c,o:prev.o,prev,wait:true,ok:[],info:{}};panel(true);draw(true);
  const mv=line.length?num(line.slice(-1),line.length-1):'';
  status(mv?`What if, after ${mv}`:'What if they start with');say('Tap a reply, or move their piece.');
  $('early').disabled=line.length<2;list(s,line)}
async function list(s,line){
  const fen=s.g.fen(),e=index(s.o).get(key(fen)),seen=e?Object.entries(e.mv).sort((a,b)=>b[1].n-a[1].n).slice(0,4):[];
  const rows=seen.map(([m,v])=>({m,uci:v.uci,n:v.n}));
  const paint=busy=>{if(S!==s)return;$('wl').replaceChildren(...rows.map(x=>{const b=document.createElement('button'),t=document.createElement('b'),d=document.createElement('span');
      b.className='wr'+(x.loss>NEAR?' x':'');t.textContent=x.m;d.textContent=[x.loss==null?'':x.loss===0?'best':x.loss<=NEAR?'equal':x.loss>=5000?'loses':'−'+pawns(x.loss),x.n&&data.mine?`${x.n}×`:''].filter(Boolean).join(' · ')||'…';b.append(t,d);b.onclick=()=>choose(x.m);return b}));
    $('wn').textContent=busy?rows.length?'':'Looking for replies':rows.length?'':'No replies: the game is over here.'};
  paint(true);if(s.g.isGameOver())return paint(false);
  const pv=await ask(fen,{n:7,ms:1300});if(S!==s||!pv.length)return;
  for(const x of rows){let p=pv.find(q=>q.uci===x.uci);if(!p){[p]=await ask(fen,{only:x.uci,ms:400});if(S!==s)return;p=p&&{cp:Math.min(p.cp,pv.at(-1).cp)}}if(p)x.loss=Math.max(0,pv[0].cp-p.cp)}
  for(const p of pv)if(rows.length<6&&!rows.some(x=>x.uci===p.uci))rows.push({m:san(fen,p.uci),uci:p.uci,n:0,loss:pv[0].cp-p.cp});
  for(const x of rows)s.info[x.m]=x.loss;paint(false)}
const cost=l=>l===0?'their best move':l<=NEAR?'about as good':l>=5000?'loses by force':`costs them ${pawns(l)}`;
function choose(m){
  const w=S,from=w.g.history(),s=S={g:w.g,c:w.c,o:w.o,from,ok:[],single:null,own:0,first:0,tries:0,wait:true,said:true};
  s.g.move(m);panel(false);buttons();const l=w.info[m];if(scrollY>0)top();
  status(`They play ${m}`);say((l>NEAR?`This ${cost(l)}${l<5000?' pawns':''}. `:'')+'Find your best answer.');mine(s)}
$('what').onclick=()=>{const s=S;if(s.wait&&!s.done)return;
  const line=s.g.history();if(s.g.turn()===s.c)line.pop();
  if(s.c==='w'&&!line.length)return say('Play your first move, then ask what if.');
  s.txt=[$('st').textContent,$('st').className,$('msg').textContent];whatIf(line,s)};
$('early').onclick=()=>{const l=S.g.history();if(l.length>=2)whatIf(l.slice(0,-2),S.prev)};
$('stay').onclick=()=>{const p=S=S.prev;panel(false);draw(!p.done);buttons();status(p.txt[0],p.txt[1]);say(p.txt[2])};
$('back').onclick=()=>{const p=S;if(!p.from||(p.wait&&!p.done))return;p.txt=[$('st').textContent,$('st').className,$('msg').textContent];whatIf(p.from,p)};
function saveLines(){store.set('ot-lines',lines);renderLines()}
/* saved lines: one row each, moves shown from where the opening's shared moves end */
let tab='learn',edit=false;
function lineRow(l){
  const o=ops.find(o=>o.k===l.k),n=o&&o.pre.every((m,i)=>l.m[i]===m)&&o.pre.length<l.m.length?o.pre.length:0;
  // Similar lines: start where this one parts from its closest sibling, so they can be told apart.
  let at=n;for(const x of lines)if(x!==l&&x.k===l.k){let i=0;while(i<l.m.length&&l.m[i]===x.m[i])i++;at=Math.max(at,Math.min(i,l.m.length-2))}
  const d=document.createElement('div'),b=document.createElement('button'),p=document.createElement('span'),v=document.createElement('em');
  d.className='ln';b.className='d';p.textContent=(at>n?'… ':'')+num(l.m.slice(at),at);b.title=num(l.m);v.setAttribute('role','img');v.setAttribute('aria-label',l.run>=NEED?'Learned':`${l.run} of ${NEED} clean runs`);
  v.append(...Array.from({length:NEED},(_,i)=>{const e=document.createElement('i');e.className=i<l.run?'on':'';return e}));
  b.append(p,v);b.onclick=()=>drill(l);d.append(b);
  if(edit){const x=document.createElement('button');x.className='rm';x.textContent='Remove';x.onclick=()=>{lines=lines.filter(y=>y!==l);saveLines()};d.append(x)}
  return d}
const none=t=>{const p=document.createElement('p');p.className='soft';p.textContent=t;return p};
function renderLines(){
  if(!ops)return;const todo=lines.filter(l=>l.run<NEED),done=lines.filter(l=>l.run>=NEED),list=tab==='learn'?todo:done,by=new Map();
  for(const l of list){if(!by.has(l.k))by.set(l.k,[]);by.get(l.k).push(l)}
  $('tL').textContent=`To learn (${todo.length})`;$('tD').textContent=`Learned (${done.length})`;$('tL').setAttribute('aria-pressed',tab==='learn');$('tD').setAttribute('aria-pressed',tab!=='learn');$('ed').setAttribute('aria-pressed',edit);
  $('nextl').hidden=!todo.length;$('nextl').textContent='Practise next line';
  $('ln').textContent=list.length?'':lines.length?(tab==='learn'?'Every saved line is learned.':`Nothing here yet. ${NEED} clean runs in a row and a line counts as learned.`):'No lines yet. Practise an opening, then tap Repeat to save the line and learn it by heart.';
  $('ll').replaceChildren(...[...by].flatMap(([k,a])=>{const t=document.createElement('h3');t.textContent=`${a[0].name}, ${a[0].c==='w'?'White':'Black'}`;return[t,...a.map(lineRow)]}));
  const mine=cur?lines.filter(l=>l.k===cur.k).sort((a,b)=>(a.run>=NEED)-(b.run>=NEED)):[];
  $('ol').replaceChildren(...(mine.length?mine.map(lineRow):[none('None yet. Practise, then tap Repeat to save the line and learn it.')]))}
$('tL').onclick=()=>{tab='learn';renderLines()};$('tD').onclick=()=>{tab='done';renderLines()};$('ed').onclick=()=>{edit=!edit;renderLines()};
$('nextl').onclick=()=>{const t=lines.filter(l=>l.run<NEED);const l=t.find(l=>l!==S?.drill)||t[0];if(l){lines=[...lines.filter(x=>x!==l),l];store.set('ot-lines',lines);drill(l)}};
function habitAt(o,fen){const e=index(o).get(key(fen));if(!e)return null;const[a,v]=Object.entries(e.mv).sort((x,y)=>y[1].n-x[1].n)[0];return{san:a,n:v.n,uci:v.uci}}
function end(s){s.wait=s.done=true;draw();buttons();
  if(s.drill){const l=s.drill,clean=s.first===s.own;PR.add(s.o.k,{d:1,c:+clean});l.run=clean?Math.min(NEED,l.run+1):0;saveLines();
    status(clean?`All ${s.own} moves from memory`:`${s.first} of ${s.own} moves from memory`,clean?'good':'');
    return say(clean?(l.run>=NEED?'You have learned this line. Start a new one.':`Clean run ${l.run} of ${NEED}. Tap Repeat to go again.`):'Tap Repeat to go again from move 1.')}
  if(s.fix){const l=saveFix(s);s.drill=l;buttons();status('Line updated','good');return say('The new version replaced the old one. Tap Repeat to learn it from move 1.')}
  if(s.single){s.said||status('Done','good');return}
  status(`Line finished: ${s.first} of ${s.own} right first time`,s.first===s.own?'good':'');say('Tap Repeat to play it again from move 1 and learn it by heart.')}
function remember(s,fen,line){missed=missed.filter(x=>key(x.fen)!==key(fen));missed.push({fen,line,c:s.c,k:s.o.k});missed=missed.slice(-60);saveMissed()}
function forget(fen){missed=missed.filter(x=>key(x.fen)!==key(fen));saveMissed()}
function saveMissed(){store.set('ot-missed',missed);const b=$('retry');b.hidden=!missed.length;b.textContent=`Retry missed positions (${missed.length})`}
$('nM').onclick=()=>$('retry').onclick();
$('retry').onclick=()=>{const x=missed.shift();if(!x)return;missed.push(x);saveMissed();const o=ops.find(o=>o.k===x.k)||{...cur,c:x.c};start(o,x.line,true)};
$('next').onclick=()=>start(cur);
async function help(full){const s=S;if(s.wait)return;const f=s.g.fen();
  if(s.drill){s.tries||=1;const m=s.drill.m[s.g.history().length],u=uciOf(f,m);if(full)s.hintAt={fen:f,uci:u};status(full?`The line goes ${m}`:'Move the marked piece');say(full?'Play it to go on.':'');return draw(true,[full?arrow(u):{orig:u.slice(0,2),brush:'blue'}])}
  if(!s.tries){s.tries=1;remember(s,f,s.g.history())}
  status('Asking Stockfish');const pv=await ask(f);if(S!==s||s.g.fen()!==f||s.wait||!pv[0])return;
  if(full){s.hintAt={fen:f,uci:pv[0].uci};status(`Best move: ${san(f,pv[0].uci)}`);say('Play it to go on.');draw(true,[arrow(pv[0].uci)])}
  else{status('Move the marked piece');say('');draw(true,[{orig:pv[0].uci.slice(0,2),brush:'blue'}])}}
$('hint').onclick=()=>help(false);$('show').onclick=()=>help(true);
const top=()=>scrollTo(0,0);

/* ---------- weak moves ---------- */
let scanId=0;
function clearScan(){scanId++;$('lk').replaceChildren();$('scan').disabled=false;$('scan').textContent='Check my moves';$('habits').hidden=!data.mine}
$('scan').onclick=async()=>{
  const id=++scanId,o=cur;$('scan').disabled=true;$('lk').replaceChildren();let found=0;
  const list=[...index(o).values()].filter(e=>e.t===o.c&&e.line.length>=2).map(e=>({e,h:habitAt(o,e.fen)})).filter(x=>x.h.n>=2).sort((a,b)=>b.h.n-a.h.n).slice(0,20);
  for(let i=0;i<list.length;i++){const{e,h}=list[i];$('scan').textContent=`Checking ${i+1} of ${list.length}`;
    const j=await judge(e.fen,h.uci,{ms:700,low:true});if(id!==scanId)return;if(!j||j.loss<=OK)continue;found++;
    const b=document.createElement('button');b.className='lk';const t=document.createElement('b'),v=document.createElement('b'),p=document.createElement('span');
    t.textContent=`You play ${h.san}, best is ${san(e.fen,j.best.uci)}`;v.textContent=j.loss>5000?'mate':'−'+pawns(j.loss);v.title='pawns lost';p.textContent=`Played ${h.n} times after ${num(e.line)}`;
    b.append(t,v,p);b.dataset.l=j.loss*h.n;b.onclick=()=>start(o,e.line,true);
    const at=[...$('lk').children].find(x=>+x.dataset.l<j.loss*h.n);$('lk').insertBefore(b,at||null)}
  $('scan').disabled=false;$('scan').textContent='Check again';
  if(!found){const p=document.createElement('p');p.style.marginTop='12px';p.textContent=list.length?`No costly habits in your ${list.length} most common positions here.`:'Not enough repeated positions here. Load more games.';$('lk').append(p)}};

/* ---------- why: the idea behind a move, on a sheet over the buttons ---------- */
// The player's own notes, one per move in a position. key: position|move
let notes=store.get('ot-notes',{});
const noteFor=fen=>Object.entries(notes).filter(([k])=>k.startsWith(key(fen)+'|')).map(([,t])=>t);
const markNote=(id,fen)=>{const n=noteFor(fen).length>0;$(id).classList.toggle('has',n);$(id).setAttribute('aria-label',n?'Why this move? You have a note here':'Why this move?')};
function noteBox(fen,uci){
  const k=key(fen)+'|'+uci,d=document.createElement('div');d.className='nt';
  const mk=(tag,c,t)=>{const e=document.createElement(tag);e.className=c;e.textContent=t;return e};
  const view=()=>{const b=mk('button','ne',notes[k]?'Edit note':'Add a note');b.onclick=edit;d.replaceChildren(...(notes[k]?[mk('p','nv',notes[k])]:[]),b)};
  const edit=()=>{const a=mk('textarea','',''),s=mk('button','go','Save');a.rows=2;a.maxLength=240;a.value=notes[k]||'';a.setAttribute('aria-label','Your note');a.placeholder='What helps you remember this move?';
    s.onclick=()=>{const t=a.value.trim();if(t)notes[k]=t;else delete notes[k];store.set('ot-notes',notes);view();if(screen==='train'&&S)markNote('why1',S.g.fen());else if(screen==='endgame')markNote('why2',EG.why()[0].fen())};
    d.replaceChildren(a,s);a.focus()};
  view();return d}
const EX=explainer((fen,o)=>ask(fen,o));let whyId=0;
// The expected continuation stays hidden while the player still has to find the next move.
// What there is to explain: a rejected move, a suggested move, otherwise the last move of each side.
function whyList(g,c,bad,shown,over){
  const out=[];if(bad)out.push({t:'What is wrong with',...bad,bad:true});if(shown)out.push({t:'The idea of',...shown});
  if(!out.length){const h=g.history({verbose:true}),two=h.slice(-2).map((m,i,a)=>({t:m.color===c?'Your':'Their',fen:m.before,uci:m.lan,prev:i?a[0]:h.at(-3),quiet:!over}));out.push(...two.sort((a,b)=>(b.t==='Your')-(a.t==='Your')))}
  return out}
async function why(items,now){
  const id=++whyId,box=$('wyb');$('wy').hidden=false;$('wyx').focus({preventScroll:true});
  const line=(tag,c,t)=>{const e=document.createElement(tag);e.className=c;e.textContent=t;return e};
  const mine=now?noteFor(now):[],own=mine.length?[(()=>{const d=document.createElement('div');d.append(line('h3','','Your note for this position'),...mine.map(t=>line('p','nv',t)));return d})()]:[];
  if(!items.length)return box.replaceChildren(...own,line('p','','Make a move first, then ask about it.'));
  box.replaceChildren(...own,...items.map(x=>{const d=document.createElement('div');d.append(line('h3','',`${x.t} ${san(x.fen,x.uci)}`),line('p','soft','Looking at the position'));return d}));
  for(let i=0;i<items.length;i++){const x=items[i],e=await(x.bad?EX.refute(x.fen,x.uci):EX.explain(x.fen,x.uci,x.prev));if(id!==whyId)return;
    const d=box.children[i+own.length];d.replaceChildren(d.firstChild,...(e?[...e.ideas.map(t=>line('p','',t)),...(e.weigh?[line('p','',e.weigh)]:[]),...(e.next&&!x.quiet?[line('p','soft',`Likely next: ${e.next}`)]:[])]:[line('p','','No clear explanation for this one.')]),noteBox(x.fen,x.uci))}}
const closeWhy=()=>{whyId++;$('wy').hidden=true};
$('wyx').onclick=closeWhy;addEventListener('keydown',e=>{if(e.key==='Escape')closeWhy()});
// Notes for the move still to be found are shown first, unless a move was just explained there.
const askWhy=a=>why(whyList(...a),!a[2]&&!a[3]&&!a[4]&&a[0].turn()===a[1]?a[0].fen():a[2]&&!a[3]?a[2].fen:null);
$('why1').onclick=()=>askWhy([S.g,S.c,S.bad,S.hintAt,S.done]);$('why2').onclick=()=>askWhy(EG.why());

/* ---------- screens ---------- */
const SCREENS={home:'Chess trainer',import:'Import games',openings:'Openings',opening:'Opening',lines:'Lines to memorize',train:'',endgames:'Endgames',endgame:'Endgame',progress:'Progress'};
const UP={import:'home',openings:'home',lines:'home',opening:'openings',endgames:'home',endgame:'endgames',progress:'home'};
let screen='',before='opening';
function go(n){if(location.hash.slice(1)!==n)location.hash=n;route(n)}
function route(n){
  n=n in SCREENS?n:'home';closeWhy();
  if(n!==screen){if(n==='train'&&screen)before=screen;screen=n;for(const e of document.querySelectorAll('[data-s]'))e.hidden=e.dataset.s!==n;scrollTo(0,0)}
  const o=n==='train'&&S?S.o:cur;
  $('up').hidden=n==='home';$('nm').textContent=SCREENS[n]||o.name;$('sub').textContent=n==='train'?`You play ${o.c==='w'?'White':'Black'}`:'';
  if(n==='train'){if(!S)return start(cur);cg.redrawAll()}
  if(n==='home')home();if(n==='openings')listOpenings();if(n==='opening'){$('oc').replaceChildren(card(cur,[['Practise',()=>start(cur),'go']]));mini($('oc'),cur);renderLines()}if(n==='lines')renderLines();EG.show(n);if(n==='progress')PR.show()}
addEventListener('hashchange',()=>route(location.hash.slice(1)));
$('up').onclick=()=>go(screen==='train'?before:UP[screen]||'home');
$('nO').onclick=()=>go('openings');$('nL').onclick=()=>go('lines');$('nG').onclick=()=>go('import');$('nE').onclick=()=>go('endgames');$('nP').onclick=()=>go('progress');$('egi').onclick=()=>go('import');
// Brown card with a small board: the opening's starting position.
function card(o,btns,title,text){
  const d=document.createElement('div'),m=document.createElement('div'),t=document.createElement('div'),s=document.createElement('strong'),a=document.createElement('small'),b=document.createElement('div');
  d.className='card';m.className='mini';b.className='btns';s.textContent=title||o.name;
  a.textContent=text||[`${o.c==='w'?'White':'Black'}${data.mine&&o.n?`, ${o.n} games`:''}${o.score!=null?`, scored ${o.score}%`:''}`,num(o.pre)].filter(Boolean).join('. ');
  t.append(s,a);b.append(...btns.map(([x,f,c])=>{const e=document.createElement('button');e.className=c;e.textContent=x;e.onclick=f;return e}));d.append(m,t,b);return d}
function mini(box,o){const c=new Chess();for(const m of o.pre)c.move(m);Chessground(box.querySelector('.mini'),{fen:c.fen(),orientation:o.c==='w'?'white':'black',viewOnly:true,coordinates:false,animation:{enabled:false}})}
function home(){
  $('hero').replaceChildren(data.mine?card(cur,[['Continue',()=>S&&!S.done&&S.o===cur?go('train'):start(cur),'go']])
    :card(cur,[['Import my games',()=>go('import'),'go'],['Try it first',()=>go('openings'),'alt']],'Practise the openings you play','Load your Lichess or Chess.com games and train against the replies you really face.'));
  mini($('hero'),cur);
  const done=lines.filter(l=>l.run>=NEED).length;
  $('nOT').textContent=data.mine?`Your ${ops.length} most played`:'Ten common ones, until you import games';
  $('nLT').textContent=lines.length?`${done} of ${lines.length} learned`:'Save lines and learn them by heart';
  $('nMT').textContent=missed.length?`${missed.length} to retry`:'None right now';$('nM').disabled=!missed.length;
  $('nGT').textContent=data.mine?`${data.games.length} games from ${data.user}`:'Import from Lichess or Chess.com';EG.home();PR.home()}
function listOpenings(){
  const mx=ops[0].n;$('on').textContent=data.mine?`Most played, from ${data.games.length} games by ${data.user}.`:'Starter set. Import your games to see your own.';
  $('ops').replaceChildren(...['w','b'].map(c=>{const g=document.createElement('div'),t=document.createElement('h2'),a=ops.filter(o=>o.c===c);if(!a.length)return g;
    t.textContent=c==='w'?'As White':'As Black';g.append(t,...a.map(o=>{const b=document.createElement('button'),n=document.createElement('b'),v=document.createElement('span'),s=document.createElement('small');
      b.className='op';n.textContent=o.name;v.textContent=data.mine?`${o.n} games${o.score!=null?`, ${o.score}%`:''}`:'';s.textContent=num(o.pre)||'From move 1';b.append(n,v);
      if(data.mine){const u=document.createElement('u'),f=document.createElement('i');f.style.width=100*o.n/mx+'%';u.append(f);b.append(u)}
      b.append(s);b.onclick=()=>{pick(o);go('opening')};return b}));return g}))}
function pick(o){cur=o;store.set('ot-cur',o.k);clearScan();renderLines()}
function show(d){data=d;S=null;ops=group(d.games);const k=store.get('ot-cur','');$('reset').hidden=$('addl').hidden=!d.mine;pick(ops.find(o=>o.k===k)||ops[0])}

/* loading games */
const users={lichess:'Doychev',chesscom:'',...store.get('ot-users',{})};
const site=()=>$('site').value,who=()=>$('user').value.trim(),siteName=()=>site()==='lichess'?'Lichess':'Chess.com';
const liUrl=()=>`https://lichess.org/api/games/user/${encodeURIComponent(who())}?max=${$('max').value}&perfType=bullet,blitz,rapid,classical&opening=true&clocks=true&evals=false`;
const ccUrl=()=>`https://api.chess.com/pub/player/${encodeURIComponent(who().toLowerCase())}/games`;
function link(){
  const a=(t,href)=>{const e=document.createElement('a');e.className='btn';e.textContent=t;e.href=href;e.target='_blank';e.rel='noopener';return e},li=site()==='lichess',now=new Date();
  $('maxl').hidden=!li&&!DIRECT;$('get').textContent=`Get games from ${siteName()}`;
  $('how').textContent=li?'Save the games. You get one small text file.':'Save the months you want. You get one text file per month. Months without games give an error.';
  $('dls').replaceChildren(...(!who()?[]:li?[a('Save games',liUrl())]:[0,1,2,3,4,5].map(i=>{const d=new Date(now.getFullYear(),now.getMonth()-i,1);
    return a(d.toLocaleDateString('en',{month:'short',year:'numeric'}),`${ccUrl()}/${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,'0')}/pgn`)})));
  if(!who())$('how').textContent='Enter the player name first.'}
$('user').oninput=()=>{users[site()]=who();store.set('ot-users',users);link()};
$('max').onchange=link;$('site').onchange=()=>{$('user').value=users[site()];$('im').textContent='';link()};
const note=t=>{$('im').textContent=t;$('pgm').textContent=t};
function load(text,stay){const u=who();if(!u)return note('Enter the player name first.');
  const{out,seen}=parse(text,u);
  if(!out.length)return note(seen?`None of those ${seen} games were standard games played by ${u}. Check the player name.`:'No games found. It should be the PGN file from Lichess or Chess.com.');
  let games=out,user=u,n=out.length;
  if($('add').checked&&data.mine){const have=new Set(data.games.map(g=>g.id).filter(Boolean)),again=new Map(out.filter(g=>g.id).map(g=>[g.id,g])),fresh=out.filter(g=>!g.id||!have.has(g.id));n=fresh.length;games=[...data.games.map(g=>(!g.f||!g.ts)&&again.get(g.id)||g),...fresh];
    user=data.user.toLowerCase().split(' + ').includes(u.toLowerCase())?data.user:`${data.user} + ${u}`}
  const me={s:site(),u},src=[...($('add').checked&&data.src||[]).filter(x=>x.s!==me.s||x.u.toLowerCase()!==u.toLowerCase()),me];
  if(games.every(g=>g.ts))games.sort((a,b)=>b.ts.localeCompare(a.ts));
  const d={mine:true,user,games,src};store.set('ot-games',d);note(games===out?`Loaded ${n} games.`:`Added ${n} new game${n===1?'':'s'}. ${games.length} in total.`);show(d);if(!stay)go('openings')}
async function grab(url,type){
  const r=await fetch(url,{headers:{Accept:type}});
  if(r.status===404||r.status===410)throw new Error(`${siteName()} has no player called ${who()}.`);
  if(r.status===429)throw new Error(`${siteName()} asks you to wait a minute before trying again.`);
  if(!r.ok)throw 0;return r}
// Chess.com serves games by month: newest first, one request at a time, until there are enough.
async function chesscom(){
  const max=+$('max').value,out=[],{archives=[]}=await(await grab(ccUrl()+'/archives','application/json')).json();
  const months=archives.map(u=>u.match(/\/(\d{4}\/\d\d)$/)?.[1]).filter(Boolean).reverse().slice(0,36);
  for(const m of months){note(`Getting ${m.replace('/','-')} from Chess.com. ${out.length} games so far.`);
    const{games=[]}=await(await grab(`${ccUrl()}/${m}`,'application/json')).json();
    out.push(...games.filter(g=>g.rules==='chess'&&g.pgn).reverse().map(g=>g.pgn));if(out.length>=max)break}
  return out.slice(0,max).join('\n\n')}
async function fetchGames(stay){
  if(!who())return note('Enter the player name first.');
  $('get').disabled=$('pgr').disabled=true;note(`Getting games from ${siteName()}. This can take up to 30 seconds.`);
  try{const t=site()==='lichess'?await(await grab(liUrl(),'application/x-chess-pgn')).text():await chesscom();
    t.trim()?load(t,stay):note(`${who()} has no games to load on ${siteName()}.`)}
  catch(e){if(e?.message&&!(e instanceof TypeError)&&!(e instanceof SyntaxError))note(e.message);else{note(`Could not reach ${siteName()} from here. Check your connection, or use a file instead.`);$('fd').open=true}}
  $('get').disabled=$('pgr').disabled=false}
$('get').onclick=()=>fetchGames(false);
// Progress screen: fetch the newest games of every account already loaded and add them.
$('pgr').onclick=async()=>{
  if(!data.mine)return go('import');
  const src=data.src?.length?data.src:[{s:/chess\.com/.test(data.games[0]?.id||'')?'chesscom':'lichess',u:data.user.split(' + ')[0]}],was=$('add').checked;
  for(const x of src){$('site').value=x.s;$('user').value=users[x.s]=x.u;$('add').checked=true;link();await fetchGames(true)}
  $('add').checked=was;if(screen==='progress')PR.show()};
$('get').hidden=!DIRECT;$('fd').open=!DIRECT;$('fs').hidden=!DIRECT;
$('file').onchange=async e=>{const t=await Promise.all([...e.target.files].map(f=>f.text()));e.target.value='';if(t.length)load(t.join('\n\n'))};
$('f').onsubmit=e=>{e.preventDefault();load($('pgn').value)};
$('reset').onclick=()=>{store.set('ot-games',null);$('im').textContent='';show(STARTER);go('home')};
cg=Chessground($('cg'),{movable:{free:false,showDests:true,events:{after:played}},premovable:{enabled:false},draggable:{showGhost:true},drawable:{enabled:false},animation:{duration:180}});
addEventListener('resize',()=>{cg.redrawAll();EG.redraw()});
const PR=progress({ask,store,getData:()=>data,getOps:()=>ops,getLines:()=>lines,need:NEED,screen:()=>screen,openOpening:o=>{pick(o);go('opening')}});
const EG=endgames({ask,judge,store,go,getData:()=>data,log:o=>PR.add('#eg',o),paused:()=>!$('wy').hidden,mark:f=>markNote('why2',f)});
$('acc').value=store.get('ot-acc','near');$('acc').onchange=e=>store.set('ot-acc',e.target.value);
saveMissed();
$('user').value=users.lichess;link();
const saved=store.get('ot-games',null);
show(saved?.games?.length?saved:STARTER);
route(location.hash.slice(1));
