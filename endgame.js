// Endgame trainer: finds the endgames a player spoiled and lets them play those positions again, with the clock they had.
import {Chess} from './chess.js';
import {Chessground} from './chessground.js';

const NEED=3, MIN_CLOCK=5;          // clean runs until learned; least time given, in seconds
const WON=200, DRAWISH=80;          // centipawns: clearly winning, still about equal
const HOLD=12, WIN_MOVES=20;        // moves that prove a draw or a win
const VAL={P:0,N:3,B:3,R:5,Q:9,K:0};
const TYPES={pawn:'Pawn',rook:'Rook',queen:'Queen',minor:'Bishop and knight',mixed:'Mixed'};
const $=i=>document.getElementById(i), sleep=ms=>new Promise(r=>setTimeout(r,ms));
const many=(n,w)=>`${n} ${w}${n===1?'':'s'}`;
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};

/* ---------- reading games ---------- */
// All moves with the clock after each one, in seconds.
export function fullMoves(body){
  const m=[],k=[];
  for(const [t] of body.matchAll(/\{[^}]*\}|\$\d+|\d+\.(?:\.\.)?|[^\s{}]+/g)){
    if(t[0]==='{'){const c=t.match(/%clk (\d+):(\d+):([\d.]+)/);if(c&&m.length){const s=+c[1]*3600+ +c[2]*60+ +c[3];k[m.length-1]=s<20?Math.round(s*10)/10:Math.round(s)}}
    else if(/^[KQRBNOa-h]/.test(t))m.push(t.replace(/[?!]+$/,''))}
  return{m,k}}
// Kept with a game only if enough was traded for an endgame to be possible.
export function endgameData(body,tag,white){
  const{m,k}=fullMoves(body);if(m.filter(x=>x.includes('x')).length<10)return{};
  return{f:m.join(' '),k:k.length===m.length?k.join(' '):'',tc:tag('TimeControl'),v:tag(white?'Black':'White'),d:(tag('UTCDate')||tag('Date')).replace(/\./g,'-')}}

function material(fen){const s={w:[],b:[]};let men=0;for(const c of fen.split(' ')[0])if(/[a-z]/i.test(c)){men++;const u=c.toUpperCase();if(u!=='K'&&u!=='P')s[c===u?'w':'b'].push(u)}return{...s,men}}
const small=a=>a.length<=2&&a.reduce((t,x)=>t+VAL[x],0)<=10;
function typeOf(fen){const{w,b}=material(fen),a=[...w,...b];return !a.length?'pawn':a.every(x=>x==='R')?'rook':a.every(x=>x==='Q')?'queen':a.every(x=>x==='B'||x==='N')?'minor':'mixed'}

/* ---------- exact answers: Lichess tablebase, 7 pieces or fewer, one request at a time ---------- */
const tbCache=new Map();let tbLast=Promise.resolve(),tbPause=0;
const catVal=c=>/^(win|syzygy-win|maybe-win)$/.test(c)?2:/^(loss|syzygy-loss|maybe-loss)$/.test(c)?0:c==='unknown'?null:1;
function tablebase(fen){
  if(material(fen).men>7||/[KQkq]/.test(fen.split(' ')[2]))return Promise.resolve(null);
  if(tbCache.has(fen))return tbCache.get(fen);
  const p=tbLast.then(async()=>{
    if(Date.now()<tbPause)return null;
    try{const r=await fetch('https://tablebase.lichess.ovh/standard?fen='+fen.replace(/ /g,'_'),{signal:AbortSignal.timeout(5000)});
      if(r.status===429)tbPause=Date.now()+61000;if(!r.ok)return null;
      const j=await r.json(),val=catVal(j.category);if(val==null)return null;
      return{val,moves:j.moves.map(m=>({uci:m.uci,san:m.san,val:catVal(m.category)==null?null:2-catVal(m.category)}))}}
    catch{return null}});
  tbLast=p.then(()=>sleep(80));tbCache.set(fen,p);p.then(r=>{if(!r)tbCache.delete(fen)});return p}

export function endgames(ctx){
  const{ask,store,go,getData}=ctx;
  let seen=store.get('ot-eg',{}),runs=store.get('ot-eg-runs',{}),filter='all',P=null,board,tick,scanning=false,scanMsg='';
  const gid=g=>g.id||g.f.slice(0,120), save=()=>store.set('ot-eg',seen);
  const games=()=>getData().mine?getData().games.filter(g=>g.f):[];
  const all=()=>games().flatMap(g=>(seen[gid(g)]?.x||[]).map((x,i)=>({...x,g,id:gid(g)+'#'+x.p})));
  const inc=g=>{const m=/^(\d+)\+(\d+)$/.exec(g.tc||'');return m?{base:+m[1],inc:+m[2]}:null};
  const hurried=x=>x.t!=null&&x.t<=Math.max(10,(inc(x.g)?.base||0)*.1);
  const clockText=s=>s==null?'':s<20?`0:${s<10?'0':''}${s.toFixed(1)}`:`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;

  /* ---------- finding the mistakes, in the background, newest games first ---------- */
  const evalOf=async(fen,ms)=>(await ask(fen,{ms,low:true,n:1}))[0]?.cp;
  async function scanGame(g){
    const c=new Chess(),mv=g.f.split(' '),k=g.k?g.k.split(' ').map(Number):[],pos=[];
    for(let i=0;i<mv.length;i++){const fen=c.fen();let m;try{m=c.move(mv[i])}catch{break}
      const a=material(fen);if(small(a.w)&&small(a.b))pos.push({i,fen,after:m.after,uci:m.lan,san:m.san,turn:m.color,men:a.men})}
    if(!pos.length)return{e:0,x:[]};
    const x=[];
    for(const q of pos){
      if(q.turn!==g.c||x.length>=3)continue;
      const over=new Chess(q.after);if(over.isCheckmate())continue;
      const a=await evalOf(q.fen,60);if(a==null||a<-WON*1.5)continue; // already lost: nothing left to spoil
      const b=over.isGameOver()?0:-(await evalOf(q.after,60)??-a);
      if(a-b<(q.men<=7?50:120)||b>=WON*2.5)continue;
      let from,to,exact=false;
      const t=await tablebase(q.fen);
      if(t){exact=true;from=t.val;to=t.moves.find(m=>m.uci===q.uci)?.val;if(to==null||to>=from)continue}
      else{ // look again for longer before calling it a mistake
        const a2=await evalOf(q.fen,500),b2=over.isGameOver()?0:-(await evalOf(q.after,500)??-a2);
        if(a2>=WON&&b2<=DRAWISH){from=2;to=b2<=-WON?0:1}else if(a2>=-DRAWISH&&a2<WON&&b2<=-WON){from=1;to=0}else continue}
      x.push({p:q.i,fen:q.fen,san:q.san,from,to,ty:typeOf(q.fen),men:q.men,exact:+exact,t:q.i>=2&&k.length?k[q.i-2]:null,o:q.i>=1&&k.length?k[q.i-1]:null})}
    return{e:1,x}}
  async function scan(){
    if(scanning)return;scanning=true;
    for(;;){const todo=games().filter(g=>!seen[gid(g)]),total=games().length;if(!todo.length)break;
      scanMsg=`Checking your endgames, ${total-todo.length} of ${total} games`;paintList();
      const g=todo[0];try{seen[gid(g)]=await scanGame(g)}catch{seen[gid(g)]={e:0,x:[]}}save()}
    scanning=false;scanMsg='';paintList()}

  /* ---------- list ---------- */
  const learned=x=>(runs[x.id]||0)>=NEED;
  const what=x=>x.from===2?(x.to===0?'Won position lost':'Win slipped to a draw'):'Draw lost';
  function paintList(){
    home();if($('egl').closest('[data-s]').hidden)return;
    const d=getData(),list=all(),gs=games(),reached=gs.filter(g=>seen[gid(g)]?.e).length,n=t=>list.filter(x=>x.ty===t).length;
    $('egs').textContent=scanMsg;$('egs').hidden=!scanMsg;
    $('egi').hidden=!!gs.length;$('egn').hidden=!list.length;
    const w=list.filter(x=>x.from===2).length,l=list.length-w;
    $('egt').textContent=!d.mine?'Import your games, and the trainer finds endgames you should have won or drawn.'
      :!gs.length?'Import your games once more. The trainer needs the whole games now, not only the openings.'
      :`${many(reached,'game')} reached an endgame. You let ${many(w,'win')} slip and lost ${many(l,'drawn position')}.`;
    if(filter!=='all'&&!n(filter))filter='all';
    $('egf').replaceChildren(...[['all','All',list.length],...Object.entries(TYPES).map(([k,v])=>[k,v,n(k)])].filter(x=>x[2]).map(([k,v,c])=>{const b=el('button','',`${v} ${c}`);b.setAttribute('aria-pressed',filter===k);b.onclick=()=>{filter=k;paintList()};return b}));
    const show=list.filter(x=>filter==='all'||x.ty===filter).sort((a,b)=>learned(a)-learned(b)||(b.g.d||'').localeCompare(a.g.d||''));
    $('egl').replaceChildren(...show.slice(0,80).map(x=>{const b=el('button','eg'),t=el('b','',what(x)),v=el('em'),s=el('span','',[TYPES[x.ty],x.t!=null?`${clockText(x.t)} left`:'',hurried(x)?'time trouble':'',x.g.v?`vs ${x.g.v}`:''].filter(Boolean).join(', '));
      v.append(...Array.from({length:NEED},(_,i)=>el('i',i<(runs[x.id]||0)?'on':'')));v.setAttribute('role','img');v.setAttribute('aria-label',`${runs[x.id]||0} of ${NEED} clean runs`);
      b.append(t,v,s);b.onclick=()=>open(x);return b}))}
  function home(){const l=all(),t=$('nET');t.textContent=!getData().mine?'Learn from endgames you spoiled':!games().length?'Import your games once more to start':l.length?`${l.filter(learned).length} of ${l.length} learned${scanning?', still checking':''}`:scanning?'Checking your games':'No spoiled endgames found'}
  $('egn').onclick=()=>next();
  function next(){const l=all().filter(x=>filter==='all'||x.ty===filter),todo=l.filter(x=>!learned(x)&&x.id!==P?.x.id);const p=todo.length?todo:l;if(p.length)open(p[Math.floor(Math.random()*p.length)])}

  /* ---------- playing ---------- */
  const status=(t,c='')=>{$('es').textContent=t;$('es').className=c},say=t=>$('em').textContent=t;
  function draw(mine,shapes=[]){
    const g=P.g,h=g.history({verbose:true}).at(-1),turn=g.turn()==='w'?'white':'black',d=new Map();
    if(mine)for(const m of g.moves({verbose:true})){if(!d.has(m.from))d.set(m.from,[]);d.get(m.from).push(m.to)}
    board.set({fen:g.fen(),orientation:P.c==='w'?'white':'black',turnColor:turn,check:g.inCheck(),lastMove:h?[h.from,h.to]:undefined,movable:{color:mine?turn:undefined,dests:d}});board.setAutoShapes(shapes)}
  const useClock=()=>store.get('ot-eg-clock',true);
  function open(x){
    const tc=inc(x.g),timed=useClock()&&x.t!=null;
    P={x,g:new Chess(x.fen),c:x.g.c,goal:x.from,n:0,clean:true,timed,clock:timed?Math.max(MIN_CLOCK,x.t):null,inc:tc?.inc||0,state:'ready'};
    go('endgame');begin()}
  function begin(){
    if(!board)board=Chessground($('ecg'),{movable:{free:false,showDests:true,events:{after:played}},premovable:{enabled:false},draggable:{showGhost:true},drawable:{enabled:false},animation:{duration:180}});
    board.redrawAll();const x=P.x;clearInterval(tick);tick=setInterval(beat,100);
    $('eg1').textContent=x.from===2?'Win this':'Hold the draw';$('elink').hidden=!/^https:\/\/(lichess\.org|www\.chess\.com)\//.test(x.g.id||'');if(!$('elink').hidden)$('elink').href=x.g.id;
    $('eclock').textContent=useClock()?'Clock on':'Clock off';$('eclock').parentElement.setAttribute('aria-pressed',useClock());
    if(P.timed){P.state='ready';draw(false);status(x.from===2?'You were winning here':'This was a draw');say(`You had ${clockText(x.t)} left${x.o!=null?`, your opponent ${clockText(x.o)}`:''}. ${x.t<MIN_CLOCK?`You get ${MIN_CLOCK} seconds. `:''}The clock runs when you tap Start.`)}
    else{P.state='mine';draw(true);status(x.from===2?'You were winning here. Win it':'This was a draw. Hold it');say(x.t==null&&useClock()?'This game has no clock times, so take your time.':'Find a move that keeps the result.');warm()}
    ui();beat()}
  const warm=()=>{const f=P.g.fen();tablebase(f);ask(f,{ms:600})};
  function ui(){const s=P.state;$('estart').textContent=s==='ready'?'Start':'Again';$('eback').disabled=s!=='failed';$('eshow').disabled=!(s==='mine'||s==='failed')}
  function beat(){
    if(!P)return;const now=performance.now(),dt=(now-(P.last||now))/1000;P.last=now;
    if(P.timed&&P.state==='mine'){P.clock-=dt;if(P.clock<=0){P.clock=0;fail('Out of time',`You ran out of time after ${many(P.n,'move')}. Tap Again to retry.`,true)}}
    const e=$('eck');e.textContent=P.timed?clockText(P.clock):'No clock';e.className=P.timed&&P.clock<10?'low':''}
  function fail(t,m,final){P.clean=false;runs[P.x.id]=0;store.set('ot-eg-runs',runs);P.state=final?'over':'failed';draw(false);status(t,'bad');say(m);ui()}
  function pass(m){P.state='over';if(P.clean){runs[P.x.id]=Math.min(NEED,(runs[P.x.id]||0)+1);store.set('ot-eg-runs',runs)}
    draw(false);status(P.goal===2?'Won':'Draw held','good');say(m+(P.clean?` Clean run ${runs[P.x.id]} of ${NEED}.`:' Play it again without mistakes for a clean run.'));ui()}
  // 2 win, 1 draw, 0 loss for the player, from the position after a move by either side.
  async function verdict(fen,uci,after){
    const t=await tablebase(fen);if(t){const v=t.moves.find(m=>m.uci===uci)?.val;if(v!=null)return{v,exact:true,good:t.moves.filter(m=>m.val===t.val).map(m=>m.san)}}
    const cp=-((await ask(after,{ms:500}))[0]?.cp??0);
    return{v:cp>=(P.goal===2?100:WON)?2:cp<=-WON?0:1,cp}}
  async function played(from,to){
    const p=P;if(!p||p.state!=='mine')return;
    p.state='check';const fen=p.g.fen(),m=p.g.move({from,to,promotion:'q'});if(p.timed)p.clock+=p.inc;p.n++;draw(false);ui();beat();
    const g=p.g;
    if(g.isCheckmate())return pass('Checkmate.');
    if(g.isGameOver())return p.goal===2?fail(g.isStalemate()?'Stalemate':'Only a draw',`${m.san} ends the game in a draw. You were winning.`):pass('The game ends in a draw.');
    status('Checking '+m.san);say('');const j=await verdict(fen,m.lan,m.after);if(P!==p||p.state!=='check')return;
    if(j.v<p.goal)return fail(`${m.san} ${p.goal===2?(j.v?'lets the win slip':'loses'):'loses the draw'}`,`${j.exact?'That is certain: this endgame is solved.':'Stockfish judges this clearly worse.'} Tap Undo to try another move, or Again to restart.`);
    if(p.goal===2&&((j.cp??0)>=900&&p.n>=3||p.n>=WIN_MOVES))return pass(p.n>=WIN_MOVES?`You kept the win for ${WIN_MOVES} moves.`:'The rest is easy.');
    if(p.goal===1&&(p.n>=HOLD||j.v===2))return pass(j.v===2?'You are even winning now.':`You held for ${HOLD} moves.`);
    status(j.v>=p.goal?`${m.san} keeps the ${p.goal===2?'win':'draw'}`:m.san,'good');say('');p.state='opp';
    // The computer defends with a move that keeps its best possible result.
    const f=g.fen(),t=await tablebase(f);let u;
    if(t){const best=Math.max(...t.moves.map(x=>x.val??-1)),c=t.moves.filter(x=>x.val===best).map(x=>x.uci);u=c.length>1?(await ask(f,{ms:300,only:c.join(' ')}))[0]?.uci:c[0]}
    u??=(await ask(f,{ms:500}))[0]?.uci;await sleep(250);if(P!==p||p.state!=='opp')return;
    if(!u)return pass('');
    g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
    if(g.isGameOver()){draw(false);return g.isCheckmate()?fail('Checkmated','Tap Again to retry.',true):p.goal===2?fail('Only a draw','The game ended in a draw. You were winning.',true):pass('The game ends in a draw.')}
    p.state='mine';p.last=performance.now();draw(true);ui();warm()}
  $('ST').onclick=()=>{if(P.state==='ready'){P.state='mine';P.last=performance.now();draw(true);status('Your move');say(P.goal===2?'Keep the win.':'Hold the draw.');ui();warm()}else open(P.x)};
  $('eback').onclick=()=>{if(P.state!=='failed')return;P.g.undo();P.n--;P.state='mine';P.last=performance.now();draw(true);status('Your move');say('Try another move.');ui()};
  $('eshow').onclick=async()=>{const p=P;if(p.state==='failed'){p.g.undo();p.n--}else if(p.state!=='mine')return;
    p.clean=false;runs[p.x.id]=0;store.set('ot-eg-runs',runs);p.state='show';draw(false);status('Looking for the move');
    const f=p.g.fen(),t=await tablebase(f);let c=t?t.moves.filter(m=>m.val===t.val).map(m=>m.uci):[];
    const u=(await ask(f,c.length?{ms:500,only:c.join(' ')}:{ms:900}))[0]?.uci||c[0];if(P!==p||p.state!=='show'||!u)return;
    p.state='mine';p.last=performance.now();draw(true,[{orig:u.slice(0,2),dest:u.slice(2,4),brush:'blue'}]);const s=new Chess(f).move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}).san;
    status(`Play ${s}`);say(c.length>1?`${c.length} moves keep the result here.`:c.length===1?'It is the only move.':'');ui()};
  $('enext').onclick=()=>next();
  $('eck2').onclick=()=>{store.set('ot-eg-clock',!useClock());open(P.x)};

  return{
    show(n){ if(n!=='endgame'&&P){clearInterval(tick);P=null}
      if(n==='endgames'){paintList();scan()}
      if(n==='endgame'&&!P)go('endgames');else if(n==='endgame'&&board)board.redrawAll()},
    home, redraw(){board?.redrawAll()}}}
