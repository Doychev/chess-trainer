// Says in a few words what a move is for. Every statement is checked on the board, or with Stockfish, before it is shown.
import {Chess} from './chess.js';
const NAME={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'},VAL={p:1,n:3,b:3,r:5,q:9,k:99};
const FILES='abcdefgh',CENTRE=['d4','e4','d5','e5'];
const other=c=>c==='w'?'b':'w',side=c=>c==='w'?'White':'Black';
const pieces=g=>g.board().flat().filter(Boolean);
const turnTo=(fen,c)=>{const f=fen.split(' ');f[1]=c;f[3]='-';return f.join(' ')};
const load=fen=>{try{return new Chess(fen)}catch{return null}};
const uciMove=(g,u)=>g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
const list=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a.at(-1);
const cheapest=(g,sq,by)=>Math.min(99,...g.attackers(sq,by).map(s=>VAL[g.get(s).type]));
// Could the other side win something by taking here?
const loose=(g,p)=>{const o=other(p.color),a=cheapest(g,p.square,o);return a<99&&(!g.attackers(p.square,p.color).length||a<VAL[p.type])||a===99&&g.attackers(p.square,o).length>0&&!g.attackers(p.square,p.color).length};
const seesFrom=(g,sq,c)=>pieces(g).filter(p=>p.color!==c&&g.attackers(p.square,c).includes(sq));
const pawnsOn=(g,f,c)=>pieces(g).filter(p=>p.type==='p'&&p.color===c&&p.square[0]===f);
const passed=(g,sq,c)=>{const f=FILES.indexOf(sq[0]),r=+sq[1];return !pieces(g).some(p=>p.type==='p'&&p.color!==c&&Math.abs(FILES.indexOf(p.square[0])-f)<=1&&(c==='w'?+p.square[1]>r:+p.square[1]<r))};
const heavy=g=>pieces(g).reduce((t,p)=>t+(p.type==='p'||p.type==='k'?0:VAL[p.type]),0);
function pinOf(g,sq,c){ // the piece on sq pins something to a king or queen
  const p=g.get(sq);if(!'brq'.includes(p.type))return null;
  const D=p.type==='b'?[[1,1],[1,-1],[-1,1],[-1,-1]]:p.type==='r'?[[1,0],[-1,0],[0,1],[0,-1]]:[];
  for(const[dx,dy]of D){let x=FILES.indexOf(sq[0]),y=+sq[1],hit=null;for(;;){x+=dx;y+=dy;if(x<0||x>7||y<1||y>8)break;const q=g.get(FILES[x]+y);if(!q)continue;if(q.color===c)break;if(hit){if((q.type==='k'||q.type==='q')&&hit.type!=='p'&&VAL[q.type]>VAL[hit.type]&&hit.type!==p.type)return{hit,to:q.type,sq:hit.square};break}hit={...q,square:FILES[x]+y}}}
  return null}
function gain(fen,line,c,n=6){ // material won for c along the expected line, stopping when things are quiet
  const g=new Chess(fen);let t=0;for(const u of line.slice(0,n)){let m;try{m=uciMove(g,u)}catch{break}if(m.captured)t+=(m.color===c?1:-1)*VAL[m.captured];if(m.promotion)t+=(m.color===c?1:-1)*(VAL[m.promotion]-1)}return t}
const prize=n=>n>=8?'the queen':n>=5?'a rook':n>=3?'a piece':n>=2?'material':'a pawn';
const lineText=(fen,ucis,n)=>{const g=new Chess(fen);let out='',no=+fen.split(' ')[5]||1;for(const u of ucis.slice(0,n)){const w=g.turn()==='w';let m;try{m=uciMove(g,u)}catch{break}out+=(w?`${no}. `:out?'':`${no}... `)+m.san+' ';if(!w)no++}return out.trim()};

export function explainer(ask){
  const cache=new Map();
  const best=async(fen,ms=350,n=1)=>{const g=load(fen);if(!g||g.isGameOver())return[];return ask(fen,{ms,n})};
  function explain(fen,uci,prev){const k=fen+uci;if(!cache.has(k))cache.set(k,work(fen,uci,prev).catch(()=>null));return cache.get(k)}
  async function work(fen,uci,prev){
    const g=new Chess(fen),m=uciMove(new Chess(fen),uci),c=m.color,o=other(c),a=new Chess(m.after),me=NAME[m.piece],opp=side(o),end=heavy(g)<=26;
    const S=[];const say=(w,t)=>S.push({w,t}); // weight, text
    if(a.isCheckmate())return{san:m.san,ideas:['Checkmate.'],next:'',weigh:''};
    const pvs=await best(fen,500,4),mine=pvs.find(p=>p.uci===uci),afterPv=await best(m.after,400),reply=afterPv[0],line=[uci,...(reply?.pv||[])];
    const now=reply?-reply.cp:0,net=gain(fen,line,c);
    /* captures */
    if(m.captured){
      const got=NAME[m.captured];
      if(prev&&prev.to===m.to&&prev.captured)say(90,`Takes back on ${m.to}, so ${opp} is not left with extra material.`);
      else if(net>=1&&loose(g,{square:m.to,color:o,type:m.captured}))say(95,`Wins ${prize(net)}: the ${got} on ${m.to} was not safe.`);
      else if(m.piece==='p'&&m.captured==='p'&&'abcfgh'.includes(m.from[0])&&'de'.includes(m.to[0]))say(75,`Swaps a side pawn for one of ${opp}'s centre pawns.`);
      else if(m.piece!=='p'&&VAL[m.piece]===VAL[m.captured]){
        const r=reply?.pv?.[0],rec=r&&r.slice(2,4)===m.to?uciMove(new Chess(m.after),r):null;
        const dbl=rec&&rec.piece==='p'&&pawnsOn(new Chess(rec.after),m.to[0],o).length>1;
        say(70,`Trades the ${me} for a ${got}${dbl?`, and leaves ${opp} with doubled pawns`:''}.`)}
      else if(net<0&&now>-60)say(80,`Gives up material for active play.`);
      else say(50,`Takes the ${got} on ${m.to}.`)}
    if(m.san==='O-O'||m.san==='O-O-O')say(85,'Gets the king to safety and brings the rook into play.');
    /* what does it threaten? pretend the other side passes */
    let threat=null,saved=false;
    if(!a.inCheck()){const nf=turnTo(m.after,c),t=(await best(nf,350))[0];
      if(t){const tm=uciMove(new Chess(nf),t.uci),tg=gain(nf,t.pv,c,5);
        if(t.cp>=9970&&!tm.captured){threat=tm;say(92,`Threatens checkmate, starting with ${tm.san}.`)}
        else if(t.cp-now>=110&&tm.captured&&tg>=1){threat=tm;say(88,`Threatens to take the ${NAME[tm.captured]} on ${tm.to}.`)}}}
    else say(60,'Gives check, so the king has to be dealt with first.');
    /* what would the other side have done? */
    if(!g.inCheck()){const nf=turnTo(fen,o),t=(await best(nf,350))[0];
      if(t){const tm=uciMove(new Chess(nf),t.uci),was=-t.cp,base=pvs[0]?.cp??now,tg=gain(nf,t.pv,o,5);
        if(base-was>=110&&(tm.captured&&tg>=1||t.cp>=9970)){
          const ag=new Chess(m.after);let still=null;try{still=uciMove(ag,t.uci)}catch{}
          let stops=!still;if(still){const z=(await best(still.after,300))[0];stops=z?z.cp-was>=90:ag.isCheckmate()?false:true}
          if(stops){
            if(t.cp>=9970&&!tm.captured)say(93,`Stops the threat of checkmate with ${tm.san}.`);
            else if(tm.to===m.from){saved=true;say(86,m.captured?`It also saves the ${me}, which was under attack.`:`Saves the ${me}: ${tm.san} was a threat.`)}
            else if(tm.captured&&a.get(tm.to)?.color===c&&!a.attackers(tm.to,o).length)say(84,`Blocks the attack on the ${NAME[tm.captured]} on ${tm.to}.`);
            else if(tm.captured&&a.attackers(tm.to,c).length>g.attackers(tm.to,c).length)say(86,`Protects the ${NAME[tm.captured]} on ${tm.to}, which was under attack.`);
            else if(tm.captured)say(80,`Meets the threat to take the ${NAME[tm.captured]} on ${tm.to}.`)}}}}
    /* direct attacks */
    const hit=seesFrom(a,m.to,c),fresh=hit.filter(p=>!g.attackers(p.square,c).includes(m.from)),big=hit.filter(p=>p.type!=='k'&&(VAL[p.type]>VAL[m.piece]||loose(a,p)));
    if(!a.attackers(m.to,o).length||!loose(a,{...a.get(m.to),square:m.to})){
      if(big.length>1)say(87,`Attacks two things at once: ${list(big.slice(0,2).map(p=>`the ${NAME[p.type]} on ${p.square}`))}.`);
      else if(big.length&&fresh.includes(big[0])&&!threat)say(72,`Attacks ${opp}'s ${NAME[big[0].type]} on ${big[0].square}.`);
      const pin=pinOf(a,m.to,c);if(pin)say(78,`Pins the ${NAME[pin.hit.type]} on ${pin.sq}: if it moves, the ${NAME[pin.to]} behind it is exposed.`);
      if(!big.length&&!m.captured&&!end){const f=fresh.filter(p=>p.type==='p'&&CENTRE.includes(p.square));if(f.length)say(66,`Puts pressure on ${opp}'s centre pawn on ${f[0].square}.`)}}
    /* pawns, development, squares */
    if(m.piece==='p'&&!m.captured){
      if(CENTRE.includes(m.to)&&!end)say(64,g.moveNumber()<=2?'Claims space in the centre and opens lines for the pieces.':'Takes space in the centre.');
      if(!end){
        const hitC=CENTRE.filter(q=>{const p=a.get(q);return p&&p.color===o&&p.type==='p'&&a.attackers(q,c).includes(m.to)});
        if('cf'.includes(m.to[0])&&hitC.length)say(71,`Challenges ${opp}'s centre pawn on ${hitC[0]} with a side pawn.`);
        else if('cf'.includes(m.to[0])&&m.to[1]===(c==='w'?'4':'5')){const q=(m.to[0]==='c'?'d':'e')+(c==='w'?5:4);say(63,`Controls ${q} with a side pawn, and keeps the centre pawns free.`)}
        if('cf'.includes(m.to[0])&&m.to[1]===(c==='w'?'3':'6')){const f=m.to[0]==='c'?'d':'e',q=f+(c==='w'?4:5);if(!a.get(q)&&pawnsOn(a,f,c).length)say(61,`Supports pushing the ${f}-pawn to ${q} later.`)}}
      const next=reply?.pv?.[1];if(next&&!end){const nm=(()=>{try{const x=new Chess(m.after);uciMove(x,reply.pv[0]);return uciMove(x,next)}catch{return null}})();
        if(nm&&nm.piece==='p'&&CENTRE.includes(nm.to)&&a.attackers(nm.to,c).includes(m.to))say(74,`Prepares ${nm.san}, to build a strong centre.`)}
      const sup=CENTRE.filter(q=>{const p=a.get(q);return p&&p.color===c&&p.type==='p'&&a.attackers(q,c).includes(m.to)});if(sup.length&&!end)say(62,`Gives the centre pawn on ${sup[0]} solid support.`);
      for(const p of pieces(g).filter(p=>p.color===c&&(p.type==='b'))){const mob=x=>{const t=load(turnTo(x,c));return t?t.moves({square:p.square}).length:0};if(!end&&mob(fen)===0&&mob(m.after)>0)say(58,`Opens the way for the bishop on ${p.square}.`)}
      if('gb'.includes(m.to[0])&&m.to[1]===(c==='w'?'3':'6')&&a.get((m.to[0])+(c==='w'?'1':'8'))==null&&a.get((m.to[0]==='g'?'f':'c')+(c==='w'?'1':'8'))?.type==='b')say(68,`Makes room for the bishop on ${m.to[0]}${c==='w'?2:7}, where it looks down the long diagonal.`);
      if('ah'.includes(m.to[0])&&!end){const q=(m.to[0]==='a'?'b':'g')+(c==='w'?'4':'5'),x=load(turnTo(fen,o)),v=x&&x.moves({verbose:true}).filter(y=>y.to===q&&'nb'.includes(y.piece));if(v?.length)say(67,`Keeps ${opp}'s ${NAME[v[0].piece]} out of ${q}.`);else if(m.to[1]===(c==='w'?'3':'6')&&!hit.length)say(35,`Controls ${q}.`)}
      if(end&&passed(a,m.to,c))say(82,`Pushes the passed pawn closer to becoming a queen.`)}
    const home=c==='w'?'1':'8';
    if('nb'.includes(m.piece)&&m.from[1]===home&&!m.captured){const ctl=CENTRE.filter(q=>a.attackers(q,c).includes(m.to));say(56,`Develops the ${me}${ctl.length?`, with an eye on ${list(ctl.slice(0,2))}`:''}.`);
      const can=c==='w'?/K/:/k/,f=c==='w'?['f1','g1']:['f8','g8'];if(can.test(fen.split(' ')[2])&&f.some(q=>g.get(q))&&f.every(q=>!a.get(q)))say(57,'Clears the way to castle.')}
    if('nb'.includes(m.piece)&&m.from[1]!==home&&!m.captured&&!saved&&cheapest(g,m.from,o)<VAL[m.piece])say(76,`Steps away from the attack, and keeps the ${me}.`);
    const mobility=(x,q)=>{const t=load(turnTo(x,c));return t?t.moves({square:q}).length:0};
    if('nbrq'.includes(m.piece)&&m.from[1]!==home&&!m.captured&&!end&&!S.length){
      const backw=c==='w'?+m.to[1]<+m.from[1]:+m.to[1]>+m.from[1];
      if(backw&&m.piece!=='r')say(55,`Drops back to a safer square, before the ${me} can be chased.`);else if(mobility(m.after,m.to)>=mobility(fen,m.from)+2)say(40,`Puts the ${me} on a square where it can do more.`)}
    if(m.piece==='r'){const f=m.to[0];const own=pawnsOn(a,f,c).find(p=>c==='w'?+p.square[1]>+m.to[1]:+p.square[1]<+m.to[1]);if(own&&'de'.includes(f)&&!end)say(59,`Backs up the centre pawn on ${own.square} from behind.`);if(!pawnsOn(a,f,'w').length&&!pawnsOn(a,f,'b').length)say(69,`Takes the open ${f}-file.`);else if(!pawnsOn(a,f,c).length)say(65,`Puts the rook on the half-open ${f}-file, facing ${opp}'s pawns.`);
      const pp=pieces(a).find(p=>p.type==='p'&&p.color===c&&p.square[0]===f&&passed(a,p.square,c)&&(c==='w'?+p.square[1]>+m.to[1]:+p.square[1]<+m.to[1]));if(end&&pp)say(77,`Goes behind the passed pawn on ${pp.square} to push it forward.`)}
    if(m.piece==='k'&&!/^O/.test(m.san)&&end){const d=q=>Math.max(Math.abs(FILES.indexOf(q[0])-3.5),Math.abs(+q[1]-4.5));if(!g.inCheck()){
      const K=pieces(a).find(p=>p.type==='k'&&p.color===o).square,dx=Math.abs(FILES.indexOf(K[0])-FILES.indexOf(m.to[0])),dy=Math.abs(+K[1]-+m.to[1]);
      if(heavy(a)===0&&(dx===0&&dy===2||dy===0&&dx===2))say(83,`Takes the opposition: ${opp}'s king has to give way.`);
      else if(d(m.to)<d(m.from))say(63,'Brings the king towards the centre, where it is a strong piece in the endgame.');else say(30,'Improves the king.')}else say(45,'Gets the king out of check.')}
    if(end&&m.captured&&m.piece!=='p'&&now>=150&&VAL[m.piece]===VAL[m.captured])say(79,'Trading pieces makes the win simpler when you are ahead.'.replace('you are',`${side(c)} is`));
    /* newly protected */
    if(!S.some(x=>x.w>=84)){const pr=pieces(a).filter(p=>p.color===c&&p.type!=='k'&&p.square!==m.to&&a.attackers(p.square,o).length&&a.attackers(p.square,c).includes(m.to)&&!g.attackers(p.square,c).includes(m.from)&&loose(g,p));if(pr.length)say(73,`Protects the ${NAME[pr[0].type]} on ${pr[0].square}.`)}
    S.sort((x,y)=>y.w-x.w);const ideas=[];for(const x of S)if(!ideas.includes(x.t)&&ideas.length<2&&(ideas.length===0||x.w>=50))ideas.push(x.t);
    if(!ideas.length)ideas.push('A quiet move that improves the position. There is no single threat behind it.');
    /* how much does it matter */
    let weigh='';if(pvs.length>1&&mine){const alt=pvs.find(p=>p.uci!==uci);if(mine===pvs[0]&&alt){const d=(mine.cp-alt.cp)/100;const an=uciMove(new Chess(fen),alt.uci).san;if(d>=.6)weigh=d>50?'It is the only good move.':`Worth remembering: the next best, ${an}, is ${d.toFixed(1)} pawns weaker.`;else if(d<.15)weigh=`${an} is about as good.`}}
    return{san:m.san,ideas,next:lineText(m.after,reply?.pv||[],4),weigh}}
  // Why a move is bad: the answer to it, and what that answer does.
  async function refute(fen,uci){
    const m=uciMove(new Chess(fen),uci),a=new Chess(m.after);if(a.isGameOver())return{san:m.san,ideas:[a.isStalemate()?'It leaves no legal move, so the game is a draw.':'It ends the game.'],next:'',weigh:''};
    const r=(await best(m.after,600))[0];if(!r)return null;const e=await explain(m.after,r.uci,m),n=gain(m.after,r.pv,other(m.color),6);
    return{san:m.san,ideas:[`The answer is ${e.san}. ${r.cp>9000?'It leads to checkmate.':n>=1&&!/inning|Wins/.test(e.ideas[0])?`It wins ${prize(n)}. ${e.ideas[0]}`:e.ideas.join(' ')}`],next:lineText(m.after,r.pv,5),weigh:''}}
  return{explain,refute}}
