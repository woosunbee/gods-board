'use strict';
// 신들의 장기판 — playing with friends, without a server of our own.
// One browser (the host) runs the referee below; it owns every player's gold, shop and heroes and settles every fight.
// All players, the host included, only send requests ("buy card 2") and draw what the referee sends back.
// Fights are not streamed: the referee sends the line-ups and a random seed, and every screen plays the same fight from them.
const NET_V=1,SEATS=8,PREP_S=45,SHOW_S=6,GIFT_S=15,ROOM_ID='gods-board-v1-';
const FACES=['wukong','anubis','dagda','gumiho','thor','artemis','houyi','lugh'];
const cleanName=s=>String(s==null?'':s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>&"]/g,'').trim().slice(0,8)||'손님';
const packIt=it=>[it.uid,it.id,it.star],packBoard=p=>slotsOf(p).filter(s=>s.where==='board').map(s=>[...packIt(s.inst),s.x,s.y]);

// ───────────────────────── the referee (runs only in the host's browser, and never touches the screen)
// names: the friends in seat order, AI fills the rest. emit(seat,message) delivers to one friend.
function makeReferee(names,emit,clock=()=>performance.now()){
  const ps=[],st=dealStyles(SEATS-names.length),order=newBossOrder(),H=names.length;
  for(let i=0;i<SEATS;i++){const h=i<H,p=newPlayer(h?names[i]:AI_NAMES[i-1],!h,i);p.style=h?null:st[i-H];p.face=FACES[i];p.away=false;p.reward=null;p.sort=true;p.ack=0;ps.push(p);}
  let round=0,phase='prep',pairs=[],shown=[],log=[],ready=new Set(),speed=1,end=0,fightAt=0,fight=null,over=false;
  const friends=ps.slice(0,H),active=()=>friends.filter(p=>p.alive&&!p.away);
  const pub=p=>({nm:p.name,f:p.face,ai:p.isAI?1:0,sy:p.style,aw:p.away?1:0,hp:p.hp,lv:p.level,al:p.alive?1:0,pl:p.place,b:packBoard(p)});
  const priv=p=>({g:p.gold,xp:p.xp,lv:p.level,hp:p.hp,sh:p.shop.slice(),lk:p.lock?1:0,bn:p.bench.map(it=>it?packIt(it):0),b:packBoard(p),uc:p.uc,rw:p.reward});
  const wirePairs=()=>pairs.map(([a,c,g])=>[a.seat,c.boss?-1:c.seat,g?1:0]);
  // the fight a player watches: their own, or once they are out, one that a friend is in
  const viewOf=p=>{const own=pairs.findIndex(([a,c,g])=>a===p||c===p&&!g);if(own>=0)return own;const f=pairs.findIndex(([a,c,g])=>[a,g?null:c].some(q=>q&&!q.isAI&&q.alive));return Math.max(0,f);};
  function state(i,extra){
    const p=ps[i],m={t:'st',n:round,ph:phase,o:order,sp:speed,pr:wirePairs(),ps:shown,ack:p.ack,left:Math.max(0,end-clock()),rd:[ready.size,active().length],on:ready.has(i),lg:log.slice(-24),me:priv(p),...extra};
    if(phase==='battle'){const v=fight.view[i],r=fight.res[v];Object.assign(m,{me:fight.me[i],lg:fight.lg,vp:v,sd:r.seed,age:Math.max(0,clock()-fightAt)/1000,out:fight.outs[v],af:{ps:ps.map(q=>[q.hp,q.alive?1:0,q.place]),me:priv(p),lg:log.slice(-24),over}});}
    return m;
  }
  const tell=extra=>friends.forEach((p,i)=>emit(i,state(i,extra&&extra(p))));
  const count=()=>friends.forEach((p,i)=>emit(i,{t:'rd',rd:[ready.size,active().length],on:ready.has(i),left:Math.max(0,end-clock())}));
  function prep(){
    const auto=new Set();for(const p of friends)if(p.reward){applyReward(p,p.reward[0]);p.reward=null;auto.add(p);}
    round++;phase='prep';fight=null;ready=new Set();
    for(const p of ps)if(p.alive)income(p,round);
    for(const p of ps)if(p.alive&&(p.isAI||p.away))aiTurn(p,round);
    for(const p of friends)if(p.sort)sortBench(p);
    pairs=pairUp(ps,round,order);
    // a friend's line-up stays as it was in the last fight until the next one starts, so nobody can wait and copy an answer
    shown=ps.map(p=>{const q=pub(p);if(!p.isAI&&!p.away)q.b=p.last||[];return q;});
    end=clock()+(PREP_S+(isBoss(round)?5:0))*1000;tell(p=>({auto:auto.has(p)?1:0}));
  }
  function battle(){
    for(const p of friends)if(p.alive){if(p.away)aiTurn(p,round);else autoPlace(p);if(p.sort)sortBench(p);p.last=packBoard(p);}
    phase='battle';ready=new Set();shown=ps.map(pub);
    fight={me:friends.map(priv),lg:log.slice(-24),view:friends.map(viewOf)};
    const res=pairs.map(pr=>{const seed=Math.random()*4294967296>>>0,b=createBattle(pr[0],pr[1],false,seed);runHeadless(b);return Object.assign([pr,b],{seed});});
    let long=0;for(const [[a,c,g],b] of res)if([a,g?null:c].some(q=>q&&!q.isAI&&!q.away))long=Math.max(long,b.t);
    const s=settle(res,round,ps);log.push(...s.log);for(const k in s.gifts)ps[k].reward=s.gifts[k];
    fight.res=res.map(r=>({seed:r.seed}));fight.outs=s.outs;
    const left=ps.filter(p=>p.alive);if(left.length===1)left[0].place=1;over=left.length<=1||!friends.some(p=>p.alive);
    fightAt=clock();end=fightAt+(long/speed+.6+(Object.keys(s.gifts).length?GIFT_S:SHOW_S))*1000;tell();
  }
  const waiting=()=>{const a=active();return !a.length||a.some(p=>!ready.has(p.seat)||p.reward);};
  function tick(){if(over)return;if(clock()>=end||!waiting()){phase==='prep'?battle():prep();}}
  // a request from a friend. Everything is checked here again: a changed page can ask for anything, but only gets what the rules allow
  const own=(p,uid)=>slotsOf(p).find(s=>s.inst.uid===uid);
  function act(i,m){
    const p=ps[i];if(!p||p.isAI||!m||typeof m!=='object')return;const free=phase==='prep'&&p.alive;
    if(Number.isInteger(m.s)&&m.s>p.ack)p.ack=m.s;
    switch(m.k){
      case 'buy':if(free&&Number.isInteger(m.i)&&m.i>=0&&m.i<5&&p.shop[m.i]&&p.shop[m.i]===m.id)buy(p,m.i);break;
      case 'xp':if(free)buyXP(p);break;
      case 'roll':if(free)reroll(p);break;
      case 'lock':if(p.alive)p.lock=!!m.on;break;
      case 'sort':p.sort=!!m.on;break;
      case 'sell':if(free){const s=own(p,m.u);if(s)sell(p,s);}break;
      case 'move':if(free){const s=own(p,m.u),t=m.to;if(!s||!t)break;
        const ok=t.where==='bench'?Number.isInteger(t.i)&&t.i>=0&&t.i<BENCH:t.where==='board'&&Number.isInteger(t.x)&&Number.isInteger(t.y)&&t.x>=0&&t.x<COLS&&t.y>=HALF&&t.y<ROWS;if(!ok)break;
        const to=t.where==='bench'?{where:'bench',i:t.i}:{where:'board',x:t.x,y:t.y},o=getSlot(p,to);if(s.where==='bench'&&to.where==='board'&&!o&&boardCount(p)>=p.level)break;
        setSlot(p,s,o);setSlot(p,to,s.inst);}break;
      case 'gift':if(p.reward&&Number.isInteger(m.i)&&p.reward[m.i]){const o=p.reward[m.i];p.reward=null;applyReward(p,o);}break;
      case 'ready':if(p.alive&&!over&&m.n===round&&m.ph===phase&&!p.reward){m.on?ready.add(i):ready.delete(i);count();}return;
      case 'speed':if(i===0&&[1,2,3].includes(m.v)){speed=m.v;friends.forEach((q,j)=>emit(j,{t:'sp',v:speed}));}return;
      default:return;
    }
    if(p.sort&&free)sortBench(p);
    emit(i,{t:'me',ack:p.ack,me:priv(p),bt:phase==='battle'?1:0});
  }
  // a friend who loses the connection is played by the AI until they come back
  function away(i,on){const p=ps[i];if(!p||p.away===on)return;p.away=on;if(on)ready.delete(i);else p.ack=0;shown[i]&&(shown[i].aw=on?1:0);friends.forEach((q,j)=>{if(j!==i)emit(j,{t:'aw',i,on:on?1:0});});if(!on)emit(i,state(i));count();}
  return {start:prep,tick,act,away,state,get over(){return over;},get round(){return round;},get phase(){return phase;},ps};
}

// ───────────────────────── this player's screen: turns messages into the game's own variables
function makeView(seat,send){
  let seq=0,pend=null,left=0,rd=[0,1],on=false,wasOut=false,key='',watch=null;const V={seat,over:false};
  const unpack=q=>({uid:+q[0],id:q[1],star:Math.min(3,Math.max(1,q[2]|0))}),known=q=>Array.isArray(q)&&UNIT[q[1]]&&!UNIT[q[1]].boss;
  const boardFrom=(b,old)=>{const r=Array.from({length:ROWS},()=>Array(COLS).fill(null));for(const q of b||[])if(known(q)&&inB(q[3],q[4]))r[q[4]][q[3]]=old?old(q):unpack(q);return r;};
  function applyMe(me){ // heroes keep their identity, so that one being dragged is still the same one
    const had=new Map(slotsOf(human).map(s=>[s.inst.uid,s.inst])),keep=q=>{const n=unpack(q),o=had.get(n.uid);return o?Object.assign(o,n):n;};
    Object.assign(human,{gold:+me.g||0,xp:+me.xp||0,level:Math.min(MAX_LEVEL,Math.max(1,me.lv|0)),hp:+me.hp||0,lock:!!me.lk,uc:+me.uc||0,limbo:null,
      shop:Array.from({length:5},(_,i)=>UNIT[me.sh[i]]?me.sh[i]:null),bench:Array.from({length:BENCH},(_,i)=>me.bn[i]&&known(me.bn[i])?keep(me.bn[i]):null),board:boardFrom(me.b,keep)});
    human.gift=Array.isArray(me.rw)?me.rw.filter(o=>GIFT_ICO[o.k]||UNIT[o.id]).map(o=>({k:String(o.k),n:+o.n||0,id:o.id})):null;
  }
  function applyPlayers(m){
    players=m.ps.map((q,i)=>{const p=i===seat?human:newPlayer('',true,i);
      Object.assign(p,{name:cleanName(q.nm),face:FACES[i%SEATS],isAI:!!q.ai,away:!!q.aw,friend:!q.ai,style:q.ai?(STYLE[q.sy]?q.sy:'even'):null,hp:+q.hp||0,level:Math.max(1,q.lv|0),alive:!!q.al,place:q.pl|0,seat:i});
      if(i!==seat)p.board=boardFrom(q.b);return p;});
    if(infoPlayer)infoPlayer=players[infoPlayer.seat]||null;
    round=m.n|0;bossOrder=Array.isArray(m.o)&&m.o.length===BOSSES.length&&m.o.every(k=>UNIT[k]&&UNIT[k].boss)?m.o:bossOrder;
    const boss=isBoss(round)?bossPlayer(round):null;pairs=m.pr.map(([a,c,g])=>[players[a],c<0?boss:players[c],!!g]);
  }
  const paintLog=l=>{$('log').innerHTML='';const mine=e=>e[0]==='boss'?1:e[0]==='f'&&(e[2]===seat||e[3]===seat&&!e[4])?1:0,by={};for(const e of l||[])(by[e[1]]=by[e[1]]||[]).push(e);for(const r of Object.keys(by).sort((a,b)=>a-b))addLog(by[r].sort((a,b)=>(a[0]==='out')-(b[0]==='out')||mine(a)-mine(b)));};
  const setLeft=ms=>{left=performance.now()+(+ms||0);};
  function out(){if(!human.alive&&!wasOut){wasOut=true;if(!V.over)endGame(false);}}
  function show(m){
    seq=Math.max(seq,m.ack|0);setLeft(m.left);rd=m.rd;on=!!m.on;setSpeed(m.sp,true);const drop=drag&&m.ph!=='prep';if(drop){drag=null;$('shop').classList.remove('selling');}
    reward=null;$('rewardModal').hidden=true;pend=null;applyPlayers(m);applyMe(m.me);live=false;
    // every screen shows its own player as "home": [me, opponent, ghost]
    const vi=m.ph==='battle'?m.vp:pairs.findIndex(([a,c,g])=>a===human||c===human&&!g),pr=pairs[vi>=0?vi:Math.max(0,pairs.findIndex(([a,c,g])=>a.friend||c.friend&&!g))],flip=pr[1]===human&&!pr[2];
    myPair=flip?[pr[1],pr[0],pr[2]]:pr;watch=human.alive?null:pr[0];
    if(m.ph==='prep'){phase='prep';battle=null;paintLog(m.lg);out();enterPrep();if(m.auto)toast('시간이 다 되어 보상을 자동으로 받았습니다');key='';paint();return;}
    paintLog(m.lg);battle=createBattle(pr[0],pr[1],false,m.sd);battle.flip=flip;setArena();
    for(let i=0,n=Math.min(5000,Math.floor(m.age*speed/STEP)-10);i<n&&!battle.over;i++)stepBattle(battle,STEP); // came back in the middle
    battle.visual=true;pend={af:m.af,out:m.out};key='';enterBattle();updateUI();paint();
  }
  V.finish=()=>{ // the fight on this screen has ended: now show what the referee decided
    if(!pend)return;const {af,out:o}=pend,p=V.view(),hp0=p.hp;pend=null;
    af.ps.forEach(([hp,al,pl],i)=>Object.assign(players[i],{hp:+hp,alive:!!al,place:pl|0}));applyMe(af.me);paintLog(af.lg);reward=human.gift;V.over=!!af.over;
    showResult(o,p,hp0);if(V.over){human.place===1?endGame(true):endGame(false);}else out();updateUI();askReward();key='';paint();
  };
  V.view=()=>human.alive||!watch?human:watch;
  V.recv=m=>{
    if(m.t==='st')show(m);
    else if(m.t==='me'){if((m.ack|0)<seq)return;if(phase==='battle'){if(m.bt&&pend)pend.af.me=m.me;return;}if(m.bt&&phase==='prep')return;applyMe(m.me);if(phase==='result'){reward=reward&&human.gift;}updateUI();}
    else if(m.t==='rd'){rd=m.rd;on=!!m.on;setLeft(m.left);key='';paint();}
    else if(m.t==='sp')setSpeed(m.v,true);
    else if(m.t==='aw'){const p=players[m.i];if(p){p.away=!!m.on;toast(m.on?`${p.name}의 연결이 끊겨 AI가 대신합니다`:`${p.name} 돌아왔습니다`);renderPlayers();}}
  };
  V.act=a=>{send(a.k==='ready'||a.k==='speed'?a:{...a,s:++seq});}; // numbered requests are answered, and only the answer to the newest one is drawn
  V.ready=()=>{if(!human.alive||V.over||phase==='battle'||phase==='over')return;if(phase==='result'&&reward){SND.play('click');openReward();return;}if(phase==='prep'&&!on&&!slotsOf(human).length){deny('먼저 상점에서 영웅을 사세요.');return;}SND.play('click');on=!on;V.act({k:'ready',on,n:round,ph:phase==='prep'?'prep':'battle'});key='';paint();};
  function paint(force){ // the big button carries the countdown and how many friends are ready
    const f=$('btnFight'),s=Math.max(0,Math.ceil((left-performance.now())/1000)),k=[phase,on,s,rd,!!reward,human.alive,V.over].join();if(k===key&&force!==true)return;const tick=k!==key;key=k;
    const small_=`<small>${s}초${rd[1]>1?` · ${small()?"":"준비 "}${rd[0]}/${rd[1]}`:''}</small>`;f.classList.toggle('wait',on&&phase!=='battle');f.classList.toggle('hurry',phase==='prep'&&s<=10&&human.alive&&!on);
    if(V.over||phase==='over')f.innerHTML='게임 종료';else if(!human.alive)f.innerHTML=`관전 중<small>${esc(V.view().name)}의 판</small>`;
    else if(phase==='battle')f.innerHTML='전투 중';
    else if(phase==='prep')f.innerHTML=(on?'준비 취소':'준비 완료')+small_;
    else f.innerHTML=(reward?'보상 고르기':on?'기다리는 중':'다음 라운드')+small_;
    f.disabled=phase==='battle'||V.over||phase==='over'||!human.alive;
    if(phase==='prep'&&s<=5&&s>0&&human.alive&&!on&&tick&&!document.hidden)SND.play('click');
  }
  V.paint=paint;V.reset=()=>{seq=0;};
  return V;
}

// ───────────────────────── connecting (PeerJS: a free public service introduces the browsers, then they talk directly)
const PEER_SRC='https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.5/peerjs.min.js',PEER_SRI='sha512-XEKeWX+mI3Ov+tg2evDlVQFzVOIp4T8J3cNcCEPaEUGpxJV3eZaN8rHuvnFPvQpGJBHPmrozJDMpm2xcDvtmyQ==';
let peerLib=null;
const loadPeer=()=>window.Peer?Promise.resolve():peerLib||(peerLib=new Promise((ok,no)=>{const s=document.createElement('script');s.src=PEER_SRC;s.integrity=PEER_SRI;s.crossOrigin='anonymous';s.onload=()=>ok();s.onerror=()=>{peerLib=null;s.remove();no(new Error('lib'));};document.head.append(s);}));
const randId=(n,abc)=>Array.from(crypto.getRandomValues(new Uint32Array(n)),v=>abc[v%abc.length]).join('');
const newCode=()=>randId(5,'ABCDEFGHJKMNPQRSTUVWXYZ23456789'),newToken=()=>randId(20,'abcdefghijkmnpqrstuvwxyz0123456789'),INST=newToken();
const cleanCode=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5);
const netMsg=(t,bad)=>{$('netMsg').textContent=t||'';$('netMsg').classList.toggle('bad',!!bad);};
let room=null; // {host,code,peer,seats,view,ref,...}

function hostRoom(name){
  const R=room={host:true,code:newCode(),seats:[{name,token:null,conn:null,on:true}],view:null,ref:null,timer:0,dead:false};let tries=0;
  const open=()=>{
    const P=R.peer=new Peer(ROOM_ID+R.code,{debug:0});
    P.on('open',()=>{if(room===R){R.up=true;netMsg('');paintRoom();}});
    P.on('connection',c=>guestJoined(R,c));
    P.on('disconnected',()=>{if(room===R&&!R.dead)setTimeout(()=>{if(room===R&&!P.destroyed&&P.disconnected)P.reconnect();},2000);}); // only the introduction service; friends stay connected
    P.on('error',e=>{if(room!==R)return;if(e.type==='unavailable-id'&&!R.up&&tries++<5){P.destroy();R.code=newCode();open();return;}if(!R.up){leaveRoom();netMsg('연결 서비스에 닿지 못했습니다. 잠시 뒤 다시 해 보세요.',true);}});
  };
  open();R.timer=setInterval(()=>{
    const now=Date.now();
    for(const s of R.seats.slice())if(s.conn){if(now-s.seen>12000)dropGuest(R,s,s.conn);else if(now-(s.ping||0)>3000){s.ping=now;post(s.conn,{t:'p'});}}
    if(R.ref){R.ref.tick();}
    if(R.view)R.view.paint();
  },200);
  return R;
}
const post=(c,m)=>{try{if(c&&c.open)c.send(JSON.stringify(m));}catch(e){}};
function guestJoined(R,c){
  let s=null,quota=60,at=Date.now();
  c.on('data',d=>{
    const now=Date.now();quota=Math.min(60,quota+(now-at)*.04);at=now;if(quota<1)return;quota--; // nobody clicks forty times a second
    if(typeof d!=='string'||d.length>2000||room!==R)return;let m;try{m=JSON.parse(d);}catch(e){return;}if(!m||typeof m!=='object')return;
    if(!s){
      if(m.t!=='hi')return;
      if(m.v!==NET_V){post(c,{t:'no',why:'ver'});return;}
      const old=typeof m.token==='string'?R.seats.find(q=>q.token&&q.token===m.token):null;
      if(old&&(R.ref||!old.on||old.inst===m.inst)){s=old;const prev=s.conn;s.conn=c;if(prev&&prev!==c)try{prev.close();}catch(e){}}
      else if(R.ref){post(c,{t:'no',why:'late'});return;}
      else if(R.seats.length>=SEATS){post(c,{t:'no',why:'full'});return;}
      else{s={token:newToken(),conn:c};R.seats.push(s);let n=cleanName(m.name),k=2;while(R.seats.some(q=>q!==s&&q.name===n))n=cleanName(m.name).slice(0,7)+k++;s.name=n;}
      s.on=true;s.inst=m.inst;s.seen=now;post(c,{t:'ok',token:s.token,seat:R.seats.indexOf(s)});
      if(R.ref){const i=R.seats.indexOf(s);R.ref.away(i,true);R.ref.away(i,false);}else sendLobby(R);return;
    }
    if(s.conn!==c)return;s.seen=now;
    if(m.t==='bye')dropGuest(R,s,c);else if(m.t==='a'&&R.ref)R.ref.act(R.seats.indexOf(s),m.a);
  });
  c.on('close',()=>{if(s)dropGuest(R,s,c);});c.on('error',()=>{if(s)dropGuest(R,s,c);});
}
function dropGuest(R,s,c){
  if(room!==R||s.conn!==c)return;s.conn=null;s.on=false;try{c.close();}catch(e){}
  if(R.ref)R.ref.away(R.seats.indexOf(s),true);else{R.seats=R.seats.filter(q=>q!==s);sendLobby(R);}
}
function sendLobby(R){R.seats.forEach((s,i)=>{if(s.conn)post(s.conn,{t:'lb',seat:i,names:R.seats.map(q=>q.name)});});paintRoom();}
function startRoom(){
  const R=room;if(!R||!R.host||!R.up||R.ref)return;R.seats=R.seats.filter(s=>!s.token||s.on);
  R.view=net=makeView(0,a=>queueMicrotask(()=>{if(R.ref)R.ref.act(0,JSON.parse(JSON.stringify(a)));}));
  enterNetGame();
  R.ref=makeReferee(R.seats.map(s=>s.name),(i,m)=>{if(room!==R)return;if(i===0){const j=JSON.stringify(m);queueMicrotask(()=>{if(room===R&&R.view)R.view.recv(JSON.parse(j));});}else post(R.seats[i].conn,m);});
  R.ref.start();R.view.act({k:'sort',on:autoSort});
}
function backToRoom(){ // the host opens the waiting room again after a game
  const R=room;if(!R||!R.host)return;R.ref=null;R.view=net=null;R.seats=R.seats.filter(s=>!s.token||s.on);for(const s of R.seats)if(s.conn)post(s.conn,{t:'again'});
  closeNetGame();sendLobby(R);openNet();
}

function joinRoom(code,name){
  const saved=store.get('gods.room'),R=room={host:false,code,name,token:saved&&saved.code===code&&Date.now()-saved.at<108e5?saved.token:null,names:[],seat:-1,view:null,conn:null,timer:0,seen:Date.now(),lost:0};
  const fail=t=>{if(room!==R)return;const was=!!R.view;leaveRoom(true);if(was){closeNetGame();showTitle();}openNet();netMsg(t,true);};R.fail=fail;
  const dial=()=>{
    if(room!==R)return;R.dialAt=Date.now();if(R.conn){const o=R.conn;R.conn=null;try{o.close();}catch(e){}}
    if(!R.peer||R.peer.destroyed){
      const P=R.peer=new Peer({debug:0});
      P.on('open',()=>{if(R.peer===P)call();});P.on('disconnected',()=>{});
      P.on('error',e=>{if(room!==R||R.peer!==P)return;if(e.type==='peer-unavailable'){if(!R.view)fail('그런 방이 없습니다. 코드를 확인하세요.');}else if(!R.view&&!R.ok&&['network','server-error','socket-error','socket-closed','browser-incompatible'].includes(e.type))fail('연결 서비스에 닿지 못했습니다. 잠시 뒤 다시 해 보세요.');});
    }else if(R.peer.disconnected){R.peer.destroy();dial();}else call();
  };
  const call=()=>{
    if(room!==R)return;const c=R.conn=R.peer.connect(ROOM_ID+code,{reliable:true});if(!c)return;
    c.on('open',()=>{if(R.conn===c)post(c,{t:'hi',v:NET_V,name,token:R.token,inst:INST});});
    c.on('data',d=>{if(R.conn!==c||room!==R)return;R.seen=Date.now();let m;try{m=JSON.parse(d);}catch(e){return;}onHost(R,m);});
    c.on('close',()=>{if(R.conn===c&&room===R){R.conn=null;R.dialAt=Date.now()-6000;}});
  };
  dial();R.timer=setInterval(()=>{
    const now=Date.now();if(R.view)R.view.paint();
    if(R.ok&&R.conn&&R.conn.open&&now-(R.ping||0)>3000){R.ping=now;post(R.conn,{t:'p'});}
    const quiet=now-R.seen;
    if(!R.ok){if(quiet>20000)fail('방에 연결하지 못했습니다. 두 사람 중 한 명이 다른 인터넷(예: 휴대폰 데이터)을 써 보세요.');return;}
    const lost=!R.conn||!R.conn.open||quiet>12000;$('netBar').hidden=!lost;if(!lost)return;
    if(quiet>60000){fail('방장과 연결이 끊겼습니다.');return;}
    if(now-R.dialAt>8000)dial();
  },200);
  return R;
}
function onHost(R,m){
  if(!m||typeof m!=='object')return;
  if(m.t==='ok'){R.ok=true;R.token=String(m.token);R.seat=m.seat|0;store.set('gods.room',{code:R.code,token:R.token,at:Date.now()});$('netBar').hidden=true;netMsg('');if(R.view)R.view.reset();return;}
  if(m.t==='no'){R.fail(m.why==='ver'?'게임 버전이 다릅니다. 두 사람 모두 새로고침하거나 10분 뒤 다시 해 보세요.':m.why==='full'?'방이 가득 찼습니다.':'이미 시작한 방입니다. 다음 판에 들어갈 수 있습니다.');return;}
  if(m.t==='bye'){R.fail('방장이 방을 닫았습니다.');return;}
  if(m.t==='lb'){R.seat=m.seat|0;R.names=Array.isArray(m.names)?m.names.slice(0,SEATS).map(cleanName):[];if(R.view){R.view=net=null;closeNetGame();openNet();}paintRoom();return;}
  if(m.t==='again'){if(R.view){R.view=net=null;closeNetGame();openNet();}return;}
  if(m.t==='st'&&!R.view){R.view=net=makeView(R.seat,a=>post(R.conn,{t:'a',a}));enterNetGame();R.view.recv(m);R.view.act({k:'sort',on:autoSort});return;}
  if(R.view)try{R.view.recv(m);}catch(e){console.error(e);}
}
function leaveRoom(quiet){
  const R=room;if(!R)return;room=null;clearInterval(R.timer);R.dead=true;
  if(R.host)for(const s of R.seats){if(s.conn)post(s.conn,{t:'bye'});}else if(R.conn&&!quiet)post(R.conn,{t:'bye'});
  setTimeout(()=>{try{R.peer&&R.peer.destroy();}catch(e){}},400);$('netBar').hidden=true; // give the last word time to go out
}
addEventListener('pagehide',()=>{if(!room)return;if(room.host)for(const s of room.seats)if(s.conn)post(s.conn,{t:'bye'});try{room.peer&&room.peer.destroy();}catch(e){}});
addEventListener('beforeunload',e=>{if(room&&room.host&&(room.seats.length>1)){e.preventDefault();e.returnValue='';}});

// ───────────────────────── screens: waiting room, leaving
function enterNetGame(){
  for(const k in prevHud)delete prevHud[k];$('netModal').hidden=true;$('endModal').hidden=true;human=newPlayer('',false,net.seat);players=[human];reward=null;battle=null;round=0;live=false;infoPlayer=null;plRows=[];
  document.body.classList.add('online');$('btnSpeed').disabled=!room.host;$('btnSpeed').title=room.host?'다음 전투부터 모두에게 적용됩니다':'전투 속도는 방장이 정합니다';SND.play('fight');leaveTitle();showDefaultInfo();
}
function closeNetGame(){ // back to a clean title with the single-player settings
  net=null;battle=null;reward=null;drag=null;phase='prep';round=0;human=newPlayer('당신',false);players=[human];pairs=[];myPair=null;live=false;infoPlayer=null;plRows=[];$('log').innerHTML='';
  document.body.classList.remove('online');for(const id of ['rewardModal','endModal','leaveModal','sheet','netBar'])$(id).hidden=true;clearTimeout(cutT);$('cut').hidden=true;$('cut').innerHTML='';
  $('btnSpeed').disabled=false;$('btnSpeed').title='';$('btnFight').classList.remove('wait','hurry');setSpeed([1,2,3].includes(store.get('gods.speed'))?store.get('gods.speed'):1);showTitle();
}
function openNet(){$('netModal').hidden=false;paintRoom();}
function paintRoom(){
  const R=room,inRoom=R&&(R.host?R.up:R.ok);$('netEntry').hidden=!!inRoom;$('netRoom').hidden=!inRoom;$('netTitle').textContent=inRoom?'대기실':'친구와 하기';
  for(const id of ['btnHost','btnJoin'])$(id).disabled=!!R&&!inRoom;$('btnNetClose').textContent=inRoom?'방 나가기':'닫기';$('btnNetStart').hidden=!inRoom||!R.host;if(!inRoom)return;
  const names=R.host?R.seats.map(s=>s.name):R.names,me=R.host?0:R.seat;$('netCode').textContent=R.code;$('btnNetStart').disabled=names.length<2;$('btnNetShare').hidden=!navigator.share;
  $('netSeats').innerHTML=Array.from({length:SEATS},(_,i)=>`<li class="${i<names.length?'':'ai'}"><img src="${artSrc(FACES[i],1,1)}" alt="">${i<names.length?`<b>${esc(names[i])}</b>${i===0?'<em>방장</em>':''}${i===me?'<em class="me">나</em>':''}`:'<span>빈자리 · AI</span>'}</li>`).join('');
  $('netHint').textContent=R.host?(names.length<2?'친구가 들어오면 시작할 수 있습니다. 빈자리는 AI가 채웁니다.':'모두 모였으면 시작하세요. 빈자리는 AI가 채웁니다.'):'방장이 게임을 시작하면 바로 들어갑니다.';
}
const inviteUrl=()=>`${location.origin}${location.pathname}?room=${room.code}`;
const myName=()=>{const n=cleanName($('netName').value);store.set('gods.name',$('netName').value.trim()?n:null);return n;};
async function connectWith(fn){SND.play('click');netMsg('연결하는 중입니다…');$('btnHost').disabled=$('btnJoin').disabled=true;try{await loadPeer();}catch(e){netMsg('연결 도구를 불러오지 못했습니다. 인터넷을 확인하세요.',true);paintRoom();return;}if(!room)fn();paintRoom();}
$('btnFriends').addEventListener('click',()=>{SND.play('click');netMsg('');openNet();$('netName').focus({preventScroll:true});});
$('btnHost').addEventListener('click',()=>{const n=myName();connectWith(()=>hostRoom(n));});
$('netForm').addEventListener('submit',e=>{e.preventDefault();const c=cleanCode($('netInput').value),n=myName();if(c.length<5){netMsg('방 코드 5자리를 입력하세요.',true);return;}connectWith(()=>joinRoom(c,n));});
$('netInput').addEventListener('input',e=>{e.target.value=cleanCode(e.target.value);});
$('btnNetClose').addEventListener('click',()=>{SND.play('click');leaveRoom();netMsg('');if($('netRoom').hidden)$('netModal').hidden=true;paintRoom();});
$('btnNetStart').addEventListener('click',startRoom);
$('btnNetCopy').addEventListener('click',async()=>{SND.play('click');const u=inviteUrl();try{await navigator.clipboard.writeText(u);netMsg('초대 링크를 복사했습니다. 친구에게 보내 주세요.');}catch(e){netMsg(u);}});
$('btnNetShare').addEventListener('click',()=>{navigator.share({title:'신들의 장기판',text:`같이 하자! 방 코드 ${room.code}`,url:inviteUrl()}).catch(()=>{});});
// leaving a running game asks first; the host's browser is the referee, so without it nobody can go on
function askLeave(){
  if(!net)return;const R=room;if(!R||net.over||(!R.host&&!human.alive)){doLeave();return;}
  $('leaveText').textContent=R.host?'당신이 방장이라, 나가면 모두의 게임이 끝납니다.':'나가면 AI가 당신의 자리를 이어서 합니다. 같은 방 코드로 다시 들어올 수 있습니다.';$('leaveModal').hidden=false;$('btnStay').focus({preventScroll:true});
}
function doLeave(){SND.play('click');leaveRoom();closeNetGame();}
$('btnStay').addEventListener('click',()=>{$('leaveModal').hidden=true;});$('btnLeave').addEventListener('click',doLeave);
{ // an invitation link opens the waiting room with the code filled in
  const q=cleanCode(new URLSearchParams(location.search).get('room')),n=store.get('gods.name');if(typeof n==='string')$('netName').value=cleanName(n);
  if(q.length===5){$('netInput').value=q;openNet();netMsg('초대받은 방입니다. 이름을 정하고 참가를 누르세요.');}
}
