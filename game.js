'use strict';
// ───────────────────────── constants
const COLS=7, ROWS=8, HALF=4, BENCH=8;
const STEP=0.05, MOVE_T=0.38, TIME_LIMIT=60, DUSK_T=TIME_LIMIT-20, DUSK_MUL=2.5;
const STAR_MUL=[1,1.8,3.2];
const TIER_COLOR=['#888','#9aa3ae','#4fae68','#4a90e0','#a566e6','#f0a92a'];
const ODDS={1:[100,0,0,0,0],2:[100,0,0,0,0],3:[75,25,0,0,0],4:[55,30,15,0,0],5:[42,33,20,5,0],6:[27,35,26,10,2],7:[16,24,32,20,8],8:[10,15,28,29,18]};
const XP_NEED={1:2,2:4,3:8,4:12,5:16,6:24,7:32};
const MAX_LEVEL=8, START_HP=70;
const NEI8=[[0,-1],[0,1],[-1,0],[1,0],[-1,-1],[1,-1],[-1,1],[1,1]];
const ORIGIN_COLOR={greek:'#3f86d8',norse:'#5a66c8',egypt:'#e2912a',east:'#dc4a6e',celt:'#379a55',guard:'#5b6b82',fighter:'#c9472f',ranger:'#2f8f86',mage:'#8a4fd0'};
const STAR_COLOR=['#e8a05c','#e4ecf8','#ffd23e'];
const EMOJI_FONT='"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

const TRAITS={
  greek:{name:'그리스',kind:'origin',title:'영웅의 혈통',vals:[20,40,100],desc:v=>`공격력 +${v}%`},
  norse:{name:'북유럽',kind:'origin',title:'광전사의 분노',vals:[40,80,150],desc:(v,i)=>i===2?`처음부터 분노해 공격 속도 +${v}%`:`체력이 절반 아래가 되면 공격 속도 +${v}%`},
  egypt:{name:'이집트',kind:'origin',title:'사후 세계',vals:[25,45,100],desc:v=>`처음 쓰러지면 체력 ${v}%로 부활`},
  east:{name:'동양',kind:'origin',title:'신선의 몸놀림',vals:[20,35,60],desc:(v,i)=>`${i===2?'기본 공격과 스킬을 모두':'기본 공격을'} ${v}% 확률로 회피`},
  celt:{name:'켈트',kind:'origin',title:'숲의 축복',vals:[2,4,10],desc:v=>`매초 최대 체력의 ${v}% 회복`},
  guard:{name:'수호자',kind:'class',title:'철벽',vals:[25,40,70],desc:v=>`받는 피해 -${v}%`},
  fighter:{name:'투사',kind:'class',title:'강인함',vals:[25,45,130],desc:v=>`최대 체력 +${v}%`},
  ranger:{name:'사수',kind:'class',title:'속사',vals:[30,55,150],desc:v=>`공격 속도 +${v}%`},
  mage:{name:'술사',kind:'class',title:'비전',vals:[35,60,250],desc:v=>`스킬 위력 +${v}%`},
};
// heroes needed for each step; the last one completes the set (any 4 of the 6 heroes of an origin, any 5 of a class)
const stepsOf=k=>TRAITS[k].kind==='origin'?[2,3,4]:[2,3,5];
const tierOf=(n,k)=>stepsOf(k).filter(v=>n>=v).length;

// ───────────────────────── battle helpers
const cheb=(a,c)=>Math.max(Math.abs(a.x-c.x),Math.abs(a.y-c.y));
const inB=(x,y)=>x>=0&&x<COLS&&y>=0&&y<ROWS;
const foesOf=(b,u)=>b.units.filter(e=>e.alive&&e.team!==u.team);
const friendsOf=(b,u)=>b.units.filter(e=>e.alive&&e.team===u.team);
// a battle draws every random number from its own seed, so that friends playing together all see the same fight
function seeded(n){let a=n>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const hyp=(x,y)=>Math.sqrt(x*x+y*y); // Math.hypot may differ in the last digit between browsers
function shuffle(a,rnd=Math.random){for(let i=a.length-1;i>0;i--){const j=rnd()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]];}return a;}
function nearest(u,list){let best=null,bd=1e9;for(const e of list){const d=cheb(u,e)+hyp(u.x-e.x,u.y-e.y)*0.01;if(d<bd){bd=d;best=e;}}return best;}
function curTarget(b,u){if(u.target&&u.target.alive)return u.target;return nearest(u,foesOf(b,u));}
const artSrc=(id,star=1,face)=>`img/${id}${star}${face?'f':''}.webp`;
const artImg=(id,star=1,face,o='')=>`<img src="${artSrc(id,star,face)}" alt="" draggable="false" data-id="${id}" onerror="artFail(this)" ${o}>`;
function artFail(i){i.onerror=null;if(THUMB[i.dataset.id])i.src=THUMB[i.dataset.id];else i.remove();}
const face=(id,star=1,o='')=>`<span class="face${o}" style="--oc:${ORIGIN_COLOR[UNIT[id].o]};--tc:${TIER_COLOR[UNIT[id].cost]}" title="${UNIT[id].name}">${artImg(id,star,1,'loading="lazy"')}${star>1?`<u>${'★'.repeat(star)}</u>`:''}</span>`;
const pick=(list,score)=>list.length?list.reduce((a,c)=>score(c)>score(a)?c:a):null;

// ───────────────────────── units
const UNITS=[
 {id:'minotaur',name:'미노타우로스',e:'🐂',o:'greek',c:'guard',cost:1,hp:700,atk:45,as:0.6,range:1,mana:60,
  lore:'크레타 미궁에 갇힌 황소 머리의 괴물',sk:'황소 돌진',sd:'대상에게 {0} 피해를 주고 1.5초 기절시킵니다.',vals:[150],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#e8c25a',3);hit(b,u,t,v[0]);stun(b,t,1.5);}},
 {id:'sphinx',name:'스핑크스',e:'🗿',o:'egypt',c:'guard',cost:1,hp:620,atk:40,as:0.6,range:1,mana:50,
  lore:'수수께끼로 길을 막는 사자 몸의 수호자',sk:'수수께끼의 장막',sd:'자신에게 {0}의 보호막을 씌웁니다.',vals:[160],
  fn(u,b,v){addShield(b,u,v[0]);}},
 {id:'valkyrie',name:'발키리',e:'⚔️',o:'norse',c:'fighter',cost:1,hp:600,atk:55,as:0.7,range:1,mana:50,
  lore:'쓰러진 전사의 영혼을 발할라로 이끄는 여전사',sk:'영혼 인도',sd:'대상에게 {0} 피해를 주고 자신은 {1} 회복합니다.',vals:[160,60],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#cfe4ff',3);hit(b,u,t,v[0]);heal(b,u,v[1]);}},
 {id:'gumiho',name:'구미호',e:'🦊',o:'east',c:'mage',cost:1,hp:480,atk:40,as:0.65,range:3,mana:60,
  lore:'천 년을 살아 꼬리가 아홉이 된 여우',sk:'여우구슬',sd:'대상에게 {0} 피해를 주고, 실제로 준 피해의 60%를 회복합니다.',vals:[220],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#ff9a6a',4);const left=t.hp+t.shield,d=Math.min(left,hit(b,u,t,v[0]));heal(b,u,d*.6);}},
 {id:'banshee',name:'밴시',e:'👻',o:'celt',c:'mage',cost:1,hp:540,atk:38,as:0.65,range:3,mana:50,
  lore:'누군가의 죽음을 앞두고 우는 요정',sk:'죽음의 통곡',sd:'자신 주변 3칸 안의 모든 적에게 {0} 피해를 줍니다.',vals:[140],
  fn(u,b,v){fxRing(b,u.x,u.y,3,'#b8f0c8');for(const e of foesOf(b,u))if(cheb(u,e)<=3)hit(b,u,e,v[0]);}},
 {id:'dokkaebi',name:'도깨비',e:'👹',o:'east',c:'fighter',cost:1,hp:620,atk:52,as:0.7,range:1,mana:50,
  lore:'씨름과 메밀묵을 좋아하는 장난꾸러기 요괴',sk:'금 나와라 뚝딱',sd:'대상에게 {0} 피해를 줍니다. 30% 확률로 1골드가 나옵니다(전투마다 한 번).',vals:[190],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#ffd84a',4);fxRing(b,t.x,t.y,0,'#ffd84a');hit(b,u,t,v[0]);if(!u.coined&&!u.clone&&b.rnd()<.3){u.coined=true;b.coins[u.team]++;fxText(b,u,'+1G','#ffd84a');}}},

 {id:'haetae',name:'해태',e:'🦁',o:'east',c:'guard',cost:2,hp:800,atk:50,as:0.6,range:1,mana:70,
  lore:'옳고 그름을 가려 불의를 들이받는 신수',sk:'해태의 수호',sd:'자신과 체력 비율이 가장 낮은 아군에게 {0}의 보호막을 씌웁니다.',vals:[220],
  fn(u,b,v){addShield(b,u,v[0]);const al=pick(friendsOf(b,u).filter(a=>a!==u),a=>-a.hp/a.maxHp);if(al){addShield(b,al,v[0]);fxBeam(b,u,al,'#ffd77a',3);}}},
 {id:'bastet',name:'바스테트',e:'🐈',o:'egypt',c:'fighter',cost:2,hp:650,atk:58,as:0.8,range:1,mana:50,
  lore:'집과 아이를 지키는 고양이 여신',sk:'고양이 발톱',sd:'대상을 공격력의 120%로 세 번 연속 할큅니다.',vals:[],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxRing(b,t.x,t.y,0,'#f0a35a');for(let i=0;i<3;i++)hit(b,u,t,u.atk*1.2);}},
 {id:'artemis',name:'아르테미스',e:'🌙',o:'greek',c:'ranger',cost:2,hp:520,atk:55,as:0.75,range:4,mana:60,
  lore:'달과 사냥의 여신',sk:'달빛 화살',sd:'체력이 가장 낮은 적에게 {0} 피해를 줍니다.',vals:[320],
  fn(u,b,v){const t=pick(foesOf(b,u),e=>-e.hp);if(!t)return;fxBeam(b,u,t,'#e6eeff',4);hit(b,u,t,v[0]);}},
 {id:'leprechaun',name:'레프러콘',e:'🍀',o:'celt',c:'ranger',cost:2,hp:500,atk:48,as:0.75,range:4,mana:50,
  lore:'무지개 끝에 금 단지를 숨긴 요정 구두장이',sk:'황금 동전',sd:'무작위 적 3명에게 {0} 피해. 이 스킬로 적을 쓰러뜨리면 1골드를 얻습니다.',vals:[120],
  fn(u,b,v){for(const t of shuffle(foesOf(b,u),b.rnd).slice(0,3)){fxBeam(b,u,t,'#ffd84a',3);hit(b,u,t,v[0],{coin:true});}}},
 {id:'loki',name:'로키',e:'🐍',o:'norse',c:'mage',cost:2,hp:620,atk:50,as:0.65,range:3,mana:55,
  lore:'변신과 속임수의 신',sk:'기만술',sd:'공격력이 가장 높은 적에게 {0} 피해를 주고 2초 기절시킵니다.',vals:[250],
  fn(u,b,v){const t=pick(foesOf(b,u),e=>e.atk);if(!t)return;fxBeam(b,u,t,'#9be07a',4);hit(b,u,t,v[0]);stun(b,t,2);}},
 {id:'skadi',name:'스카디',e:'❄️',o:'norse',c:'ranger',cost:2,hp:520,atk:52,as:0.75,range:4,mana:60,
  lore:'설산을 누비는 겨울과 사냥의 여신',sk:'혹한의 화살',sd:'대상에게 {0} 피해를 주고, 대상과 그 주변 1칸 적의 공격·이동 속도를 3초 동안 40% 늦춥니다.',vals:[210],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#aee8ff',4);fxRing(b,t.x,t.y,1,'#aee8ff');for(const e of foesOf(b,u))if(cheb(t,e)<=1)chill(b,e,3);hit(b,u,t,v[0]);}},
 {id:'sobek',name:'소베크',e:'🐊',o:'egypt',c:'guard',cost:2,hp:750,atk:52,as:0.6,range:1,mana:60,
  lore:'나일강을 다스리는 악어 머리의 신',sk:'나일의 턱',sd:'대상을 물어 {0} 피해를 주고, 실제로 준 피해의 60%를 회복합니다.',vals:[200],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#7fe0c0',5);const left=t.hp+t.shield;heal(b,u,Math.min(left,hit(b,u,t,v[0]))*.6);}},

 {id:'jotun',name:'서리 거인',e:'🧊',o:'norse',c:'guard',cost:3,hp:950,atk:60,as:0.55,range:1,mana:80,
  lore:'신들과 끝없이 다투는 요툰헤임의 거인',sk:'서리 폭풍',sd:'주변 1칸의 모든 적에게 {0} 피해를 주고 1초 기절시킵니다.',vals:[200],
  fn(u,b,v){fxRing(b,u.x,u.y,1,'#bfe6ff');for(const e of foesOf(b,u))if(cheb(u,e)<=1){hit(b,u,e,v[0]);stun(b,e,1);}}},
 {id:'heracles',name:'헤라클레스',e:'💪',o:'greek',c:'fighter',cost:3,hp:850,atk:75,as:0.7,range:1,mana:60,
  lore:'열두 과업을 해낸 제우스의 아들',sk:'대지 강타',sd:'대상과 그 주변 1칸의 적에게 공격력의 250% 피해를 줍니다.',vals:[],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxRing(b,t.x,t.y,1,'#e8c25a');for(const e of foesOf(b,u))if(cheb(t,e)<=1)hit(b,u,e,u.atk*2.5);}},
 {id:'horus',name:'호루스',e:'🦅',o:'egypt',c:'ranger',cost:3,hp:570,atk:62,as:0.75,range:4,mana:70,
  lore:'해와 달을 두 눈에 품은 매의 신',sk:'태양의 눈',sd:'대상과 그 주변 1칸의 적에게 {0} 피해를 줍니다.',vals:[250],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#ffb347',4);fxRing(b,t.x,t.y,1,'#ffb347');for(const e of foesOf(b,u))if(cheb(t,e)<=1)hit(b,u,e,v[0]);}},
 {id:'houyi',name:'후예',e:'🏹',o:'east',c:'ranger',cost:3,hp:620,atk:65,as:0.8,range:4,mana:80,
  lore:'하늘의 태양 열 개 중 아홉을 쏘아 떨어뜨린 명궁',sk:'사일(射日)',sd:'무작위 적에게 화살 9발을 쏩니다. 한 발당 {0} 피해.',vals:[62],
  fn(u,b,v){for(let i=0;i<9;i++){const fs=foesOf(b,u);if(!fs.length)break;const t=fs[b.rnd()*fs.length|0];fxBeam(b,u,t,'#ff7a5a',2);hit(b,u,t,v[0]);}}},
 {id:'medusa',name:'메두사',e:'🐍',o:'greek',c:'ranger',cost:3,hp:600,atk:64,as:0.75,range:4,mana:70,
  lore:'눈이 마주친 자를 돌로 만드는 고르곤',sk:'석화의 눈',sd:'가장 가까운 적 2명에게 {0} 피해를 주고 1.5초 동안 돌로 굳힙니다.',vals:[190],
  fn(u,b,v){for(const t of foesOf(b,u).sort((a,c)=>cheb(u,a)-cheb(u,c)).slice(0,2)){fxBeam(b,u,t,'#b8f080',4);hit(b,u,t,v[0]);if(t.alive){stun(b,t,1.5);fxText(b,t,'석화','#d8e0c8');}}}},
 {id:'cuchulainn',name:'쿠훌린',e:'🔱',o:'celt',c:'fighter',cost:3,hp:820,atk:74,as:0.75,range:1,mana:60,
  lore:'마창 게 볼그를 든 얼스터의 맹견',sk:'게 볼그',sd:'대상에게 {0} 피해를 줍니다. 자신이 잃은 체력만큼 강해져 최대 2배가 됩니다.',vals:[280],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#ff6a5a',6);hit(b,u,t,v[0]*(2-u.hp/u.maxHp));}},

 {id:'dagda',name:'다그다',e:'🍲',o:'celt',c:'guard',cost:4,hp:1100,atk:70,as:0.6,range:1,mana:90,
  lore:'마르지 않는 솥을 가진 켈트의 아버지 신',sk:'풍요의 솥',sd:'모든 아군의 체력을 {0} 회복시킵니다.',vals:[260],
  fn(u,b,v){fxRing(b,u.x,u.y,2,'#79d49a');for(const a of friendsOf(b,u))heal(b,a,v[0],true);}},
 {id:'thor',name:'토르',e:'🔨',o:'norse',c:'fighter',cost:4,hp:1000,atk:90,as:0.75,range:1,mana:70,
  lore:'망치 묠니르를 휘두르는 천둥의 신',sk:'묠니르',sd:'대상에게 {0} 피해를 주고 1.5초 기절. 가까운 적 2명에게 번개가 튀어 {1} 피해.',vals:[400,200],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;fxBeam(b,u,t,'#9fd4ff',5);hit(b,u,t,v[0]);stun(b,t,1.5);
    const os=foesOf(b,u).filter(e=>e!==t).sort((a,c)=>cheb(t,a)-cheb(t,c)).slice(0,2);for(const e of os){fxBeam(b,t,e,'#9fd4ff',3);hit(b,u,e,v[1]);}}},
 {id:'lugh',name:'루',e:'🌟',o:'celt',c:'ranger',cost:4,hp:690,atk:78,as:0.8,range:4,mana:80,
  lore:'빛의 창 브리우나크를 가진 만능의 신',sk:'브리우나크',sd:'체력이 가장 많은 적에게 {0} 피해를 줍니다.',vals:[600],
  fn(u,b,v){const t=pick(foesOf(b,u),e=>e.hp);if(!t)return;fxBeam(b,u,t,'#fff2a8',6);hit(b,u,t,v[0]);}},
 {id:'anubis',name:'아누비스',e:'🐺',o:'egypt',c:'mage',cost:4,hp:850,atk:60,as:0.7,range:3,mana:55,
  lore:'죽은 자의 심장을 깃털과 저울에 다는 자칼 신',sk:'심판의 저울',sd:'체력 비율이 가장 낮은 적에게 {0} 피해. 그 적의 체력이 25% 이하면 즉시 처형합니다.',vals:[650],
  fn(u,b,v){const t=pick(foesOf(b,u),e=>-e.hp/e.maxHp);if(!t)return;fxBeam(b,u,t,'#c9a0ff',4);
    if(!t.def.boss&&t.hp/t.maxHp<=0.25){fxText(b,t,'처형','#c9a0ff');hit(b,u,t,t.hp+t.shield+1,{pure:true});}else hit(b,u,t,v[0]);}},
 {id:'achilles',name:'아킬레우스',e:'🛡️',o:'greek',c:'fighter',cost:4,hp:920,atk:88,as:0.8,range:1,mana:70,
  lore:'발꿈치 말고는 상처 입지 않는 트로이의 영웅',sk:'불사의 몸',sd:'2초 동안 피해를 받지 않고, 대상을 공격력의 150%로 세 번 연속 벱니다.',vals:[],
  fn(u,b,v){const t=curTarget(b,u);if(!t)return;u.inv=2;fxText(b,u,'무적','#ffe48a');fxBeam(b,u,t,'#ffe48a',4);for(let i=0;i<3;i++)hit(b,u,t,u.atk*1.5);}},
 {id:'yongwang',name:'용왕',e:'🐉',o:'east',c:'guard',cost:4,hp:1100,atk:68,as:0.6,range:1,mana:80,
  lore:'바닷속 용궁에서 비와 파도를 부리는 왕',sk:'해일',sd:'주변 2칸의 모든 적에게 {0} 피해를 주고 뒤로 밀어내며 1초 기절시킵니다.',vals:[240],
  fn(u,b,v){fxRing(b,u.x,u.y,2,'#6fd0ff');for(const e of foesOf(b,u))if(cheb(u,e)<=2){hit(b,u,e,v[0]);if(e.alive){push(b,u,e);stun(b,e,1);}}}},

 {id:'wukong',name:'손오공',e:'🐒',o:'east',c:'fighter',cost:5,hp:1200,atk:100,as:0.85,range:1,mana:80,
  lore:'여의봉을 든 제천대성',sk:'분신술',sd:'주변 1칸의 적에게 {0} 피해를 주고, 털을 뽑아 분신 2기(능력치 40%)를 불러냅니다.',vals:[250],
  fn(u,b,v){fxRing(b,u.x,u.y,1,'#ffcf6a');for(const e of foesOf(b,u))if(cheb(u,e)<=1)hit(b,u,e,v[0]);
    let n=0;for(const [dx,dy] of NEI8){if(n>=2)break;const x=u.x+dx,y=u.y+dy;if(inB(x,y)&&!b.grid[y][x]){spawnClone(b,u,x,y);n++;}}}},
 {id:'zeus',name:'제우스',e:'⚡',o:'greek',c:'mage',cost:5,hp:920,atk:70,as:0.7,range:4,mana:88,
  lore:'벼락을 쥔 올림포스의 왕',sk:'천벌',sd:'모든 적에게 벼락을 내려 {0} 피해를 줍니다.',vals:[340],
  fn(u,b,v){for(const e of foesOf(b,u)){fxBolt(b,e);hit(b,u,e,v[0]);}}},
 {id:'odin',name:'오딘',e:'🐦‍⬛',o:'norse',c:'mage',cost:5,hp:950,atk:72,as:0.7,range:3,mana:70,
  lore:'지혜를 얻으려 한쪽 눈을 바친 신들의 아버지',sk:'궁니르',sd:'대상 쪽으로 창을 던져 일직선 위의 모든 적에게 {0} 피해를 줍니다.',vals:[780],
  fn(u,b,v){const t=pick(foesOf(b,u),e=>inLine(b,u,e).length-cheb(u,e)*.01);if(!t)return;const l=inLine(b,u,t);fxBeam(b,u,l[l.length-1],'#8ae4ff',7);for(const e of l)hit(b,u,e,v[0]);}},
 {id:'ra',name:'라',e:'☀️',o:'egypt',c:'ranger',cost:5,hp:850,atk:88,as:0.8,range:4,mana:80,
  lore:'태양의 배를 타고 하늘을 건너는 신들의 왕',sk:'태양의 심판',sd:'가까운 적 4명에게 불을 붙여 4초 동안 매초 {0} 피해를 줍니다.',vals:[112],
  fn(u,b,v){for(const t of foesOf(b,u).sort((a,c)=>cheb(u,a)-cheb(u,c)).slice(0,4)){fxBeam(b,u,t,'#ffb03a',4);burn(b,u,t,v[0],4);}}},
 {id:'morrigan',name:'모리안',e:'🐦‍⬛',o:'celt',c:'mage',cost:5,hp:900,atk:68,as:0.7,range:4,mana:90,
  lore:'까마귀가 되어 전장의 죽음을 고르는 여신',sk:'까마귀 떼',sd:'무작위 적 5명에게 {0} 피해를 주고, 준 피해의 30%를 가장 약해진 아군 2명이 나눠 회복합니다.',vals:[340],
  fn(u,b,v){let d=0;for(const t of shuffle(foesOf(b,u),b.rnd).slice(0,5)){fxBeam(b,u,t,'#ff5a6a',4);const left=t.hp+t.shield;d+=Math.min(left,hit(b,u,t,v[0]));}
    const al=friendsOf(b,u).sort((a,c)=>a.hp/a.maxHp-c.hp/c.maxHp).slice(0,2);for(const a of al)heal(b,a,d*.3/al.length,true);}},
];
const UNIT=Object.fromEntries(UNITS.map(d=>[d.id,d]));
const BY_COST=[[],[],[],[],[],[]];UNITS.forEach(d=>BY_COST[d.cost].push(d.id));

// ───────────────────────── bosses: every fifth round each player fights the same monster instead of a rival
// hp, atk and vals are for the first boss round; BOSS_POW raises them (health, damage) on the later ones
const BOSS_EVERY=5,BOSS_POW=[[.95,1.2],[1.7,1.7],[2.6,2.3],[4,3],[4.8,3.5]],BOSS_SCALE=1.62;
const BOSSES=[
 {id:'hydra',name:'히드라',e:'🐲',o:'greek',boss:true,cost:5,hp:8000,atk:72,as:0.7,range:1,mana:90,multi:3,
  lore:'머리를 베면 새 머리가 돋는 레르나 늪의 괴물',sk:'머리 재생',sd:'잘린 머리가 다시 자라 최대 체력의 5%를 회복합니다. 기본 공격은 가까운 적 3명을 한꺼번에 뭅니다.',tip:'근접 영웅이 여럿 붙으면 함께 물립니다. 화력을 모아 빨리 쓰러뜨리세요.',vals:[],
  fn(u,b){fxRing(b,u.x,u.y,1,'#7fe08a');heal(b,u,u.maxHp*.05,true);}},
 {id:'fenrir',name:'펜리르',e:'🐺',o:'norse',boss:true,cost:5,hp:7200,atk:62,as:0.9,range:1,mana:70,
  lore:'신들의 황혼에 사슬을 끊고 달려든다는 거대한 늑대',sk:'사슬을 끊은 도약',sd:'가장 멀리 있는 적에게 뛰어들어 {0} 피해를 주고 1초 기절시킵니다.',tip:'뒤에 둔 사수와 술사를 노립니다. 뒷줄 옆에도 튼튼한 영웅을 두세요.',vals:[220],
  fn(u,b,v){const t=pick(foesOf(b,u),e=>cheb(u,e)+hyp(u.x-e.x,u.y-e.y)*.1);if(!t)return;leap(b,u,t);fxRing(b,t.x,t.y,0,'#8ac8ff');hit(b,u,t,v[0]);stun(b,t,1);u.target=t.alive?t:null;}},
 {id:'apep',name:'아포피스',e:'🐍',o:'egypt',boss:true,cost:5,hp:8600,atk:62,as:0.75,range:3,mana:80,
  lore:'밤마다 태양의 배를 삼키려 드는 혼돈의 뱀',sk:'어둠의 독',sd:'모든 적이 독에 걸려 4초 동안 매초 {0} 피해를 받습니다.',tip:'모두가 조금씩 다칩니다. 회복과 보호막이 있으면 오래 버팁니다.',vals:[30],
  fn(u,b,v){for(const t of foesOf(b,u)){fxBeam(b,u,t,'#b45aff',3);burn(b,u,t,v[0],4);}}},
 {id:'bulgasari',name:'불가사리',e:'🐘',o:'east',boss:true,cost:5,hp:5600,atk:46,as:0.7,range:1,mana:70,
  lore:'쇠붙이를 먹을수록 커지는, 불로만 죽일 수 있다는 괴수',sk:'쇠 먹기',sd:'최대 체력 7%만큼 보호막을 두르고 공격력이 15% 오릅니다. 쓸 때마다 계속 쌓입니다.',tip:'시간이 갈수록 강해집니다. 처음부터 몰아쳐야 합니다.',vals:[],
  fn(u,b){addShield(b,u,u.maxHp*.07);u.atk*=1.15;fxText(b,u,'공격력 증가','#ffb04a');}},
 {id:'balor',name:'발로르',e:'👁️',o:'celt',boss:true,cost:5,hp:7100,atk:62,as:0.65,range:1,mana:80,
  lore:'눈을 뜨면 군대가 쓰러진다는 외눈의 거인 왕',sk:'파멸의 눈',sd:'공격력이 가장 높은 적을 노려봅니다. 그 일직선 위의 모든 적에게 {0} 피해를 주고 1.5초 기절시킵니다.',tip:'영웅을 한 줄로 세우지 말고 옆으로 벌려 놓으세요.',vals:[210],
  fn(u,b,v){const t=pick(foesOf(b,u),e=>e.atk);if(!t)return;const l=inLine(b,u,t);if(!l.length)return;fxBeam(b,u,l[l.length-1],'#ff4a3a',8);for(const e of l){hit(b,u,e,v[0]);stun(b,e,1.5);}}},
];
BOSSES.forEach(d=>UNIT[d.id]=d);
let bossOrder=[];
const isBoss=r=>r>0&&r%BOSS_EVERY===0,bossStage=r=>Math.min(BOSS_POW.length,Math.floor(r/BOSS_EVERY))-1;
const newBossOrder=()=>shuffle(BOSSES.map(d=>d.id)); // a different order every game
const bossAt=(r,order=bossOrder)=>order[(r/BOSS_EVERY-1)%order.length];
// the boss stands on a board of its own, so a battle takes it like any other opponent
function bossPlayer(r,order=bossOrder){const k=bossAt(r,order),p=newPlayer(UNIT[k].name,true,99);p.uc=r;p.boss=k;p.board[5][3]=Object.assign(mkInst(k,1,p),{pow:BOSS_POW[bossStage(r)]});return p;}


// ───────────────────────── players
let uidc=0;const starUp=[];
function newPlayer(name,isAI,seat=0){
  const board=[];for(let y=0;y<ROWS;y++)board.push(Array(COLS).fill(null));
  const origins=['greek','norse','egypt','east','celt'],classes=['guard','fighter','ranger','mage'];
  return {name,isAI,seat,uc:0,hp:START_HP,gold:0,level:1,xp:0,board,bench:Array(BENCH).fill(null),limbo:null,shop:[],lock:false,alive:true,place:0,
    lastOpp:null,style:'even',pref:{o:origins[Math.random()*5|0],c:classes[Math.random()*4|0]}};
}
const mkInst=(id,star,p)=>({uid:(p.seat+1)*100000+ ++p.uc,id,star});
function slotsOf(p){
  const r=[];
  for(let y=HALF;y<ROWS;y++)for(let x=0;x<COLS;x++){const it=p.board[y][x];if(it)r.push({inst:it,where:'board',x,y});}
  p.bench.forEach((it,i)=>{if(it)r.push({inst:it,where:'bench',i});});
  if(p.limbo)r.push({inst:p.limbo,where:'limbo'});
  return r;
}
function getSlot(p,s){return s.where==='board'?p.board[s.y][s.x]:s.where==='bench'?p.bench[s.i]:p.limbo;}
function setSlot(p,s,v){if(s.where==='board')p.board[s.y][s.x]=v;else if(s.where==='bench')p.bench[s.i]=v;else p.limbo=v;}
const boardCount=p=>slotsOf(p).filter(s=>s.where==='board').length;
const instValue=i=>UNIT[i.id].cost*Math.pow(3,i.star-1);
const sellValue=i=>UNIT[i.id].cost*Math.pow(3,i.star-1);

function traitCounts(p){
  const seen=new Set(),c={};
  for(const s of slotsOf(p)){if(s.where!=='board'||seen.has(s.inst.id))continue;seen.add(s.inst.id);const d=UNIT[s.inst.id];c[d.o]=(c[d.o]||0)+1;c[d.c]=(c[d.c]||0)+1;}
  return c;
}
function combine(p){
  const pri={board:2,bench:1,limbo:0};
  for(let guard=0;guard<10;guard++){
    const g={};for(const s of slotsOf(p)){if(s.inst.star>=3)continue;const k=s.inst.id+'_'+s.inst.star;(g[k]=g[k]||[]).push(s);}
    const k=Object.keys(g).find(k=>g[k].length>=3);if(!k)return;
    const list=g[k].sort((a,c)=>pri[c.where]-pri[a.where]);
    const keep=list[0];for(const s of list.slice(1,3))setSlot(p,s,null);
    keep.inst.star++;
    if(p===human){starUp.push({uid:keep.inst.uid,star:keep.inst.star,o:UNIT[keep.inst.id].o,t:performance.now()});if(starUp.length>6)starUp.shift();}
    if(p===human){if(keep.inst.star===3)awaken(keep.inst.id);else{toast(`${UNIT[keep.inst.id].name} 2성!`);SND.play('star2');}}
  }
}
// one hero short of a whole set: the heroes that would finish it show up more often from level 6
const LAST_ONE=.15;
function missingOne(p){
  const have=new Set(slotsOf(p).map(s=>s.inst.id)),r=[];
  for(const k in TRAITS){const all=UNITS.filter(d=>d.o===k||d.c===k),no=all.filter(d=>!have.has(d.id));if(all.length-no.length===stepsOf(k)[2]-1)for(const d of no)if(!r.includes(d.id))r.push(d.id);}
  return r;
}
// heroes you already own come up a little more often, so that copies still meet in a pool of thirty
const OWNED=1.5;
function drawHero(p,cost){
  const own=new Set(slotsOf(p).filter(s=>s.inst.star<3).map(s=>s.inst.id)),pool=BY_COST[cost],w=id=>own.has(id)?OWNED:1;
  let r=Math.random()*pool.reduce((a,id)=>a+w(id),0);for(const id of pool){r-=w(id);if(r<0)return id;}return pool[pool.length-1];
}
// keep = the shop is locked: unsold cards stay, only the sold slots are refilled
function rollShop(p,keep){
  const odds=ODDS[p.level],old=keep?p.shop:[];p.shop=[];
  for(let i=0;i<5;i++){if(old[i]){p.shop.push(old[i]);continue;}let r=Math.random()*100,t=0;while(t<4&&r>=odds[t]){r-=odds[t];t++;}p.shop.push(drawHero(p,t+1));}
  if(p.level>=6&&Math.random()<LAST_ONE){const m=missingOne(p).filter(id=>!p.shop.includes(id)),free=[0,1,2,3,4].filter(i=>!old[i]);if(m.length&&free.length)p.shop[free[Math.random()*free.length|0]]=m[Math.random()*m.length|0];}
}
function addXP(p,n){if(p.level>=MAX_LEVEL)return;p.xp+=n;while(p.level<MAX_LEVEL&&p.xp>=XP_NEED[p.level]){p.xp-=XP_NEED[p.level];p.level++;}if(p.level>=MAX_LEVEL)p.xp=0;}
function buyXP(p){if(p.gold<4||p.level>=MAX_LEVEL)return false;p.gold-=4;addXP(p,4);return true;}
function reroll(p){if(p.gold<2)return false;p.gold-=2;p.lock=false;rollShop(p);return true;}
function buy(p,idx){
  const id=p.shop[idx];if(!id)return false;const d=UNIT[id];if(p.gold<d.cost)return false;
  const free=p.bench.indexOf(null);
  if(free<0){
    const same=slotsOf(p).filter(s=>s.inst.id===id&&s.inst.star===1).length;
    if(same<2){if(p===human)deny('벤치가 가득 찼습니다. 유닛을 팔거나 배치하세요.');return false;}
    p.limbo=mkInst(id,1,p);
  }else p.bench[free]=mkInst(id,1,p);
  p.gold-=d.cost;p.shop[idx]=null;combine(p);p.limbo=null;return true;
}
// the same heroes side by side, higher stars first; groups keep the order they came in, and no gaps are left between them
function sortBench(p){
  const l=p.bench.filter(Boolean),at={};l.forEach((it,i)=>{if(at[it.id]==null)at[it.id]=i;});
  l.sort((a,c)=>at[a.id]-at[c.id]||c.star-a.star);for(let i=0;i<BENCH;i++)p.bench[i]=l[i]||null;
}
function sell(p,s){const it=getSlot(p,s);if(!it)return;p.gold+=sellValue(it);setSlot(p,s,null);}
function freeCell(p,range){
  const order=[3,2,4,1,5,0,6];const rows=range===1?[4,5,6,7]:[7,6,5,4];
  for(const y of rows)for(const x of order)if(!p.board[y][x])return {x,y};return null;
}
function autoPlace(p){
  while(boardCount(p)<p.level){
    const bs=p.bench.map((it,i)=>it?{it,i}:null).filter(Boolean);if(!bs.length)return;
    const best=bs.reduce((a,c)=>instValue(c.it)>instValue(a.it)?c:a);
    const cell=freeCell(p,UNIT[best.it.id].range);if(!cell)return;
    p.board[cell.y][cell.x]=best.it;p.bench[best.i]=null;
  }
}

// ───────────────────────── AI
function aiScore(p,inst){const d=UNIT[inst.id];return instValue(inst)+(d.o===p.pref.o?1.5:0)+(d.c===p.pref.c?1:0);}
// how a rival plays: lv = level aimed for by round, keep = gold held back, roll = rerolls a round, own/cost = pull of copies and of dear heroes
const STYLE={
 rush:{name:'돌격형',ico:'fighter',col:'#c9472f',d:'돈을 아끼지 않고 초반부터 몰아칩니다. 뒤로 갈수록 힘이 빠집니다.',lv:[1,2,3,3,4,5,5,6,6,6,7,7,7,8,8,8,8],keep:r=>r>=6?20:r>=4?10:0,roll:r=>r>=6?8:0,own:2.8,cost:.4},
 save:{name:'저축형',ico:'coin',col:'#c98a12',d:'골드를 모아 이자를 받습니다. 초반은 약하지만 후반에 비싼 영웅을 냅니다.',lv:[1,1,1,2,2,3,3,4,4,5,5,5,6,6,6,7,7],keep:(r,p)=>p.hp<20?4:r>=15?20:50,roll:r=>r>=12?3:0,own:1.8,cost:.4},
 train:{name:'수련형',ico:'level',col:'#7a4fc0',d:'레벨을 천천히 올리고 새로고침을 거듭해 값싼 영웅을 3성까지 키웁니다.',lv:[1,1,2,3,3,4,4,5,5,6,6,6,7,7,7,8,8],keep:(r,p)=>r>=13?4:r>=7?10:30,roll:r=>r>=5?12:0,own:2.8,cost:.3},
 even:{name:'균형형',ico:'guard',col:'#4a6b86',d:'레벨과 영웅을 고르게 키웁니다.',lv:[1,1,2,3,3,4,4,5,5,6,6,6,7,7,7,8,8],keep:r=>r>=13?4:r>=8?20:30,roll:r=>r>=4?8:0,own:2.5,cost:.3},
};
const dealStyles=n=>shuffle(['rush','rush','save','save','train','train','even']).slice(0,n);
function aiTurn(p,r=round){
  const S=STYLE[p.style]||STYLE.even,target=S.lv[Math.min(r,16)],keep=S.keep(r,p);
  while(p.level<target&&p.gold>=4)buyXP(p);
  const pass=()=>{
    for(let i=0;i<5;i++){
      const id=p.shop[i];if(!id)continue;const d=UNIT[id];if(p.gold<d.cost)continue;
      const all=slotsOf(p);const owned=all.filter(s=>s.inst.id===id).length;
      const sc=owned*S.own+(d.o===p.pref.o?2:0)+(d.c===p.pref.c?1.5:0)+d.cost*S.cost;
      if(sc>=2.5||all.length<p.level+1){
        if(p.bench.indexOf(null)<0&&owned<2){
          const bs=p.bench.map((it,j)=>({it,j})).sort((a,c)=>aiScore(p,a.it)-aiScore(p,c.it))[0];
          if(aiScore(p,bs.it)<sc)sell(p,{where:'bench',i:bs.j});else continue;
        }
        buy(p,i);
      }
    }
  };
  pass();
  let rolls=0;const max=S.roll(r);
  while(p.gold>=keep+2&&rolls<max){reroll(p);pass();rolls++;}
  aiArrange(p);
}
function aiArrange(p){
  const all=slotsOf(p).map(s=>s.inst);
  for(let y=0;y<ROWS;y++)p.board[y].fill(null);p.bench.fill(null);
  all.sort((a,c)=>aiScore(p,c)-aiScore(p,a));
  const chosen=[],rest=[],used=new Set();
  for(const i of all){if(chosen.length<p.level&&!used.has(i.id)){chosen.push(i);used.add(i.id);}else rest.push(i);}
  while(chosen.length<p.level&&rest.length)chosen.push(rest.shift());
  for(const i of chosen){const c=freeCell(p,UNIT[i.id].range);if(c)p.board[c.y][c.x]=i;}
  rest.forEach((i,k)=>{if(k<BENCH)p.bench[k]=i;else p.gold+=sellValue(i);});
}

// ───────────────────────── battle
function mkBU(inst,team,x,y,counts,owner,rnd=Math.random){
  const d=UNIT[inst.id],[m,mp]=inst.pow||[STAR_MUL[inst.star-1],STAR_MUL[inst.star-1]];
  // steps 1 and 2 help the trait's own heroes; the whole set helps every ally
  const tv=k=>{const t=tierOf(counts[k]||0,k);return t&&(t===3||d.o===k||d.c===k)?TRAITS[k].vals[t-1]/100:0;};
  const u={uid:++uidc,def:d,star:inst.star,team,owner,x,y,ox:x,oy:y,mv:0,lg:0,lgx:0,lgy:0,
    hp:d.hp*m,maxHp:d.hp*m,atk:d.atk*mp,as:d.as,range:d.range,mana:0,maxMana:d.mana,shield:0,stun:0,
    cd:0.2+rnd()*0.4,alive:true,target:null,dr:0,dodge:0,regen:0,revive:0,rage:0,raged:false,revived:false,sp:1,clone:false};
  u.atk*=1+tv('greek');
  if(tierOf(counts.norse||0,'norse')===3)u.as*=1+tv('norse');else u.rage=tv('norse');
  u.revive=tv('egypt');
  u.dodge=tv('east');u.dodgeAll=tierOf(counts.east||0,'east')===3;
  u.regen=tv('celt');
  u.dr=tv('guard');
  u.maxHp*=1+tv('fighter');u.hp=u.maxHp;
  u.as*=1+tv('ranger');
  u.sp=inst.pow?mp:1+tv('mage');
  return u;
}
function createBattle(home,away,visual,seed){
  const b={rnd:seed==null?Math.random:seeded(seed),flip:false,units:[],grid:[],t:0,over:false,winner:null,coins:{A:0,B:0},fx:[],visual,endT:0,resolved:false,home,away};
  for(let y=0;y<ROWS;y++)b.grid.push(Array(COLS).fill(null));
  const add=(p,team)=>{
    const counts=traitCounts(p);
    for(const s of slotsOf(p)){if(s.where!=='board')continue;
      const x=team==='A'?s.x:COLS-1-s.x,y=team==='A'?s.y:ROWS-1-s.y;
      const u=mkBU(s.inst,team,x,y,counts,p,b.rnd);b.units.push(u);b.grid[y][x]=u;}
  };
  add(home,'A');add(away,'B');
  return b;
}
function spawnClone(b,u,x,y){
  const c=Object.assign({},u,{uid:++uidc,x,y,ox:u.x,oy:u.y,mv:MOVE_T,lg:0,maxHp:u.maxHp*0.4,hp:u.maxHp*0.4,atk:u.atk*0.4,
    mana:0,maxMana:Infinity,shield:0,stun:0,target:null,clone:true,dmg:0,revive:0,atkT:0,castT:0,hitT:0,raged:false,cd:0.3,burns:null,slow:0,inv:0});
  b.units.push(c);b.grid[y][x]=c;
}
function hit(b,src,t,amt,opt={}){
  if(!t.alive)return 0;
  if(t.inv>0){fxNum(b,t,'무적','#ffe48a');return 0;}
  if((opt.basic||t.dodgeAll&&!opt.pure)&&t.dodge&&b.rnd()<t.dodge){fxNum(b,t,'회피','#cfd6e6');return 0;}
  if(!opt.pure)amt*=(1-t.dr)*(b.t>=DUSK_T?DUSK_MUL:1);
  if(src)src.dmg=(src.dmg||0)+Math.min(amt,Math.max(0,t.hp)+t.shield);if(b.visual)SND.play('hit');
  let a=amt;
  if(t.shield>0){const s=Math.min(t.shield,a);t.shield-=s;a-=s;}
  t.hp-=a;t.hitT=.16;t.mana=Math.min(t.maxMana,t.mana+5);
  fxNum(b,t,Math.round(amt),opt.basic?'#f3ede0':'#ffb469');
  if(t.rage&&!t.raged&&t.hp>0&&t.hp<t.maxHp*0.5){t.raged=true;t.as*=1+t.rage;fxText(b,t,'분노','#8ec5ff');}
  if(t.hp<=0){
    if(t.revive&&!t.revived){t.revived=true;t.hp=t.maxHp*t.revive;fxText(b,t,'부활','#f0a35a');}
    else{t.alive=false;t.hp=0;if(b.visual)SND.play('die');if(b.grid[t.y][t.x]===t)b.grid[t.y][t.x]=null;if(opt.coin){b.coins[src.team]++;fxText(b,t,'+1G','#ffd84a');}}
  }
  return amt;
}
function heal(b,u,amt,show){if(!u.alive)return;u.hp=Math.min(u.maxHp,u.hp+amt);if(show||amt>=40)fxNum(b,u,'+'+Math.round(amt),'#7fe0a4');}
function addShield(b,u,amt){u.shield+=amt;fxRing(b,u.x,u.y,0,'#ffffff');}
function stun(b,u,s){if(u.alive)u.stun=Math.max(u.stun,u.def.boss?s/2:s);} // a boss shakes it off sooner
const SLOW=.6;
function chill(b,u,s){if(u.alive)u.slow=Math.max(u.slow||0,s);}
function burn(b,src,t,d,n){if(!t.alive)return;(t.burns=t.burns||[]).push({src,d,n,w:1});}
// foes on the ray from u through t
function inLine(b,u,t){const dx=t.x-u.x,dy=t.y-u.y,L=hyp(dx,dy)||1;return foesOf(b,u).map(e=>({e,a:((e.x-u.x)*dx+(e.y-u.y)*dy)/L,o:Math.abs((e.x-u.x)*dy-(e.y-u.y)*dx)/L})).filter(q=>q.a>0&&q.o<.75).sort((p,q)=>p.a-q.a).map(q=>q.e);}
function push(b,u,t){ // one cell straight away from u, if that cell is free
  if(t.def.boss)return;
  const x=t.x+Math.sign(t.x-u.x),y=t.y+Math.sign(t.y-u.y);if(!inB(x,y)||b.grid[y][x])return;
  b.grid[t.y][t.x]=null;t.ox=t.x;t.oy=t.y;t.x=x;t.y=y;b.grid[y][x]=t;t.mv=MOVE_T*.6;
}
function leap(b,u,t){ // land on the free cell beside t that is nearest to where u stands
  let c=null,bd=1e9;for(const [dx,dy] of NEI8){const x=t.x+dx,y=t.y+dy;if(x===u.x&&y===u.y)return;if(!inB(x,y)||b.grid[y][x])continue;const d=hyp(x-u.x,y-u.y);if(d<bd){bd=d;c=[x,y];}}
  if(!c)return;b.grid[u.y][u.x]=null;u.ox=u.x;u.oy=u.y;[u.x,u.y]=c;b.grid[u.y][u.x]=u;u.mv=MOVE_T;
}
function stepToward(b,u,t){
  const N=COLS*ROWS,prev=new Int16Array(N).fill(-1),seen=new Uint8Array(N);
  const start=u.y*COLS+u.x;seen[start]=1;const q=[start];
  let goal=-1,best=-1,bestD=cheb(u,t);
  for(let qi=0;qi<q.length;qi++){
    const c=q[qi],cx=c%COLS,cy=(c/COLS)|0,d=Math.max(Math.abs(cx-t.x),Math.abs(cy-t.y));
    if(c!==start&&d<=u.range){goal=c;break;}
    if(d<bestD){bestD=d;best=c;}
    for(const [dx,dy] of NEI8){const nx=cx+dx,ny=cy+dy;if(!inB(nx,ny))continue;const n=ny*COLS+nx;if(seen[n]||b.grid[ny][nx])continue;seen[n]=1;prev[n]=c;q.push(n);}
  }
  let c=goal>=0?goal:best;if(c<0)return false;
  while(prev[c]!==start)c=prev[c];
  b.grid[u.y][u.x]=null;u.ox=u.x;u.oy=u.y;u.x=c%COLS;u.y=(c/COLS)|0;b.grid[u.y][u.x]=u;u.mv=MOVE_T;
  return true;
}
function stepBattle(b,dt){
  b.t+=dt;
  for(const u of b.units){
    if(!u.alive)continue;
    if(u.lg>0)u.lg-=dt;
    if(u.regen)u.hp=Math.min(u.maxHp,u.hp+u.maxHp*u.regen*dt);
    if(u.inv>0)u.inv-=dt;
    if(u.burns){for(const q of u.burns){q.w-=dt;if(q.w<=0&&u.alive){q.w+=1;q.n--;hit(b,q.src,u,q.d);}}u.burns=u.burns.filter(q=>q.n>0);if(!u.burns.length)u.burns=null;if(!u.alive)continue;}
    const sl=u.slow>0?SLOW:1;if(u.slow>0)u.slow-=dt;
    if(u.mv>0){u.mv-=dt*sl;continue;}
    if(u.stun>0){u.stun-=dt;continue;}
    const fs=foesOf(b,u);if(!fs.length)break;
    u.cd-=dt*sl;
    if(u.mana>=u.maxMana){
      u.mana=0;u.castT=.7;if(b.visual)SND.play('skill');const v=u.def.vals.map(x=>x*STAR_MUL[u.star-1]*u.sp);
      fxLabel(b,u,u.def.sk);u.def.fn(u,b,v);u.cd=Math.max(u.cd,0.25);continue;
    }
    let t=u.target;if(!t||!t.alive||cheb(u,t)>u.range)t=nearest(u,fs);u.target=t;
    if(cheb(u,t)<=u.range){
      if(u.cd<=0){
        u.mana=Math.min(u.maxMana,u.mana+10);u.cd=1/u.as;u.atkT=.36;
        if(u.range>1)fxShot(b,u,t);else{u.lg=0.18;u.lgx=Math.sign(t.x-u.x);u.lgy=Math.sign(t.y-u.y);}
        hit(b,u,t,u.atk,{basic:true});
        if(u.def.multi)for(const e of foesOf(b,u).filter(e=>e!==t&&cheb(u,e)<=u.range).slice(0,u.def.multi-1))hit(b,u,e,u.atk,{basic:true});
      }
    }else if(!stepToward(b,u,t))u.mv=0.2;
  }
  const a=b.units.some(u=>u.alive&&u.team==='A'),c=b.units.some(u=>u.alive&&u.team==='B');
  if(!a||!c){b.over=true;b.winner=a?'A':c?'B':null;}
  else if(b.t>=TIME_LIMIT){b.over=true;b.winner=null;}
}
// a boss falls or the players fail; running out of time is a failure too
function bossResult(b){const o=b.units.find(u=>u.def.boss);b.late=!!o.alive&&b.units.some(u=>u.alive&&u.team==='A');b.winner=o.alive?'B':'A';return !o.alive;}

// ───────────────────────── boss rewards: three of five kinds, pick one
const GIFT=[{gold:8,xp:8,cost:3,hp:8},{gold:12,xp:12,cost:4,hp:12},{gold:16,xp:18,cost:5,hp:15},{gold:20,xp:24,cost:5,hp:18}];
function rewardOpts(p,r){
  const g=GIFT[Math.min(GIFT.length-1,bossStage(r))],l=[{k:'gold',n:g.gold},{k:'hero',id:drawHero(p,g.cost)}];
  if(p.level<MAX_LEVEL)l.push({k:'xp',n:g.xp});if(p.hp<START_HP)l.push({k:'heal',n:Math.min(g.hp,START_HP-p.hp)});
  const own=slotsOf(p).filter(s=>s.inst.star<3&&UNIT[s.inst.id].cost<=g.cost).map(s=>s.inst),one=own.filter(i=>i.star===1),c=one.length?one:own;
  if(c.length)l.push({k:'copy',id:c[Math.random()*c.length|0].id});
  return shuffle(l).slice(0,3);
}
function giveHero(p,id){const f=p.bench.indexOf(null);if(f>=0)p.bench[f]=mkInst(id,1,p);else p.limbo=mkInst(id,1,p);combine(p);if(p.limbo){p.gold+=UNIT[id].cost;p.limbo=null;return false;}return true;} // no room: its price in gold
function applyReward(p,o){
  if(o.k==='gold')p.gold+=o.n;else if(o.k==='xp')addXP(p,o.n);else if(o.k==='heal')p.hp=Math.min(START_HP,p.hp+o.n);
  else if(o.k==='hero')return giveHero(p,o.id);else{const a=giveHero(p,o.id),c=giveHero(p,o.id);return a&&c;}
  return true;
}
function aiReward(p,r){
  const w={gold:p.style==='save'?4:2,hero:3,copy:p.style==='train'?5:3,xp:p.style==='rush'?3:2,heal:p.hp<25?9:p.hp<45?2.5:0};
  applyReward(p,rewardOpts(p,r).sort((a,c)=>w[c.k]-w[a.k])[0]);
}
function runHeadless(b){let n=0;while(!b.over&&n++<5000)stepBattle(b,STEP);}

// ───────────────────────── fx (only recorded for the visible battle)
const mineOf=b=>b.flip?'B':'A',sideOf=(b,u)=>b.flip?(u.team==='A'?'B':'A'):u.team;
function unitPos(u){
  const p=u.mv>0?1-u.mv/MOVE_T:1;let x=u.ox+(u.x-u.ox)*p,y=u.oy+(u.y-u.oy)*p;
  if(u.lg>0){const k=Math.sin(Math.PI*(1-u.lg/0.18))*.16;x+=u.lgx*k;y+=u.lgy*k;}
  return battle&&battle.flip?[COLS-1-x,ROWS-1-y]:[x,y];
}
function fxPush(b,f){if(b.visual){f.t=0;b.fx.push(f);}}
function fxNum(b,u,txt,col){const [x,y]=unitPos(u);fxPush(b,{type:'num',x,y,h:1.15,dx:Math.random()*26-13,txt,col,dur:.8});}
function fxText(b,u,txt,col){const [x,y]=unitPos(u);fxPush(b,{type:'num',x,y,h:1.45,dx:0,txt,col,dur:1.1,big:true});}
function fxLabel(b,u,txt){const [x,y]=unitPos(u);fxPush(b,{type:'label',x,y,h:1.6,txt,dur:1.0,team:sideOf(b,u)});}
function fxShot(b,u,t){if(b.visual)SND.play('shot');const [x1,y1]=unitPos(u),[x2,y2]=unitPos(t);fxPush(b,{type:'shot',x1,y1,x2,y2,dur:.2,col:sideOf(b,u)==='A'?'#ffd66a':'#ff8f7a'});}
function fxBeam(b,u,t,col,w){const [x1,y1]=unitPos(u),[x2,y2]=unitPos(t);fxPush(b,{type:'beam',x1,y1,x2,y2,col,w:w||3,dur:.4});}
function fxRing(b,x,y,r,col){if(b.flip){x=COLS-1-x;y=ROWS-1-y;}fxPush(b,{type:'ring',x,y,r:r+.5,col,dur:.5});}
function fxBolt(b,u){if(b.visual)SND.play('bolt');const [x,y]=unitPos(u);fxPush(b,{type:'bolt',x,y,dur:.45});}

// ───────────────────────── game flow
let players=[],human=null,round=0,phase='prep',pairs=[],myPair=null,battle=null,results=[],speed=1;
const AI_NAMES=['파라오','드루이드','무녀','바이킹','오라클','도사','음유시인'],FACE={'당신':'wukong','파라오':'anubis','드루이드':'dagda','무녀':'gumiho','바이킹':'thor','오라클':'artemis','도사':'houyi','음유시인':'lugh'};
const avatar=p=>`<img class="av${p.boss?' bossav':''}" src="${artSrc(p.boss||p.face||FACE[p.name],1,1)}" alt="" data-id="${p.boss||p.face||FACE[p.name]}" onerror="artFail(this)">`;
let reward=null; // boss gifts waiting for the player to choose
let net=null; // a game with friends (net.js); null while playing alone
const onView=()=>net?net.view():human;
let playing=false,live=false,arena='greek',best=null,seenUnits={};
const wideMQ=matchMedia('(orientation:landscape) and (max-height:500px) and (min-width:560px)');
const store={get(k){try{return JSON.parse(localStorage.getItem(k));}catch(e){return null;}},set(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v));}catch(e){}}};
function startGame(){
  live=true;uidc=0;human=newPlayer('당신',false);players=[human,...AI_NAMES.map((n,i)=>newPlayer(n,true,i+1))];reward=null;
  bossOrder=newBossOrder();const st=dealStyles(AI_NAMES.length);AI_NAMES.forEach((n,i)=>players[i+1].style=st[i]);
  round=0;battle=null;$('log').innerHTML='';$('endModal').hidden=true;
  startPrep();showDefaultInfo();
}
// the game is saved at every step of the preparation phase, so a closed tab can be picked up again
function saveGame(){
  if(!playing||phase!=='prep'||net)return;
  store.set('gods.save',{v:1,round,uidc,bossOrder,pairs:pairs.map(([a,c,g])=>[players.indexOf(a),players.indexOf(c),g]),players:players.map(p=>Object.assign({},p,{lastOpp:p.lastOpp?players.indexOf(p.lastOpp):-1})),log:$('log').innerHTML.slice(0,4000)});
}
function loadGame(){
  const d=store.get('gods.save');if(!d||d.v!==1)return false;
  try{
    const ps=d.players;for(const p of ps)for(const it of [...p.board.flat(),...p.bench])if(it&&!UNIT[it.id])return false;
    players=ps;reward=null;bossOrder=Array.isArray(d.bossOrder)&&d.bossOrder.length===BOSSES.length&&d.bossOrder.every(k=>UNIT[k])?d.bossOrder:newBossOrder();
    if(players.some(p=>p.isAI&&!STYLE[p.style])){const st=dealStyles(players.length-1);players.slice(1).forEach((p,i)=>p.style=st[i]);} // a save from before rivals had personalities
    for(const p of players){p.lastOpp=p.lastOpp>=0?players[p.lastOpp]:null;p.limbo=null;}
    players.forEach((p,i)=>{if(p.seat==null){p.seat=i;p.uc=0;}}); // a save from before heroes were numbered by player
    human=players[0];round=d.round;uidc=d.uidc;if(isBoss(round))makePairings();else pairs=d.pairs.map(([a,c,g])=>[players[a],players[c],g]);myPair=pairs.find(p=>p[0]===human);if(!myPair||!human.alive)return false;
    phase='prep';battle=null;$('endModal').hidden=true;$('log').textContent='';for(const m of d.log.matchAll(/<li[^>]*>(.*?)<\/li>/g)){const li=document.createElement('li');li.textContent=m[1].replace(/<[^>]*>/g,'');$('log').append(li);}
    setArena();updateUI();showDefaultInfo();return live=true;
  }catch(e){return false;}
}
function setArena(){
  const boss=isBoss(round),k=boss?UNIT[bossAt(round)].o:ARENA_ORDER[Math.floor((round-1)/3)%ARENA_ORDER.length],fresh=k!==arena||!G3||!G3.board;arena=k; // a boss is met in its own land
  if(fresh){if(round>1&&playing&&!boss)setTimeout(()=>toast(`새 전장 · ${ARENAS[k].name}`),350);showSky(k);SND.arena(k);if(G3)G3.setBoard(k);}
  const A=ARENAS[k];$('arenaText').innerHTML=`${A.name}<small>${A.sub}</small>`;
}
let skyI=0;
function showSky(k){const e=$('sky').children;skyI^=1;e[skyI].style.backgroundImage=`url(img/bg_${k}.webp)`;e[skyI].classList.add('on');e[skyI^1].classList.remove('on');}
function income(p,r){if(r>1)addXP(p,2);p.gold+=5+Math.min(5,Math.floor(p.gold/10));rollShop(p,p.lock);}
function startPrep(){
  if(reward){openReward();return;}
  round++;phase='prep';battle=null;
  for(const p of players)if(p.alive)income(p,round);
  for(const p of players)if(p.alive&&p.isAI)aiTurn(p);
  makePairings();enterPrep();
}
function enterPrep(){
  setArena();SND.fight(false);updateUI();
  if(isBoss(round)){bossIntro(bossAt(round));showUnitInfo(bossAt(round),1);}
}
// who meets whom: [home, away, ghost]; with an odd number the last one fights a copy of somebody
function pairUp(ps,r,order=bossOrder){
  const alive=ps.filter(p=>p.alive);let s=null;
  if(isBoss(r)){const b=bossPlayer(r,order);return alive.map(p=>[p,b,true]);}
  for(let k=0;k<10;k++){s=shuffle(alive.slice());let ok=true;for(let i=0;i+1<s.length;i+=2)if(s[i].lastOpp===s[i+1])ok=false;if(ok)break;}
  const l=[];
  for(let i=0;i<s.length;i+=2){
    let a=s[i],c=s[i+1],ghost=false;
    if(!c){const o=alive.filter(p=>p!==a);c=o[Math.random()*o.length|0];ghost=true;}
    if(a.isAI&&!c.isAI&&!ghost)[a,c]=[c,a];
    l.push([a,c,ghost]);a.lastOpp=c;if(!ghost)c.lastOpp=a;
  }
  return l;
}
function makePairings(){pairs=pairUp(players,round);myPair=pairs.find(p=>p[0]===human);}
function startBattle(){
  if(phase!=='prep'||net)return;
  autoPlace(human);if(!boardCount(human)){deny('먼저 상점에서 영웅을 사세요.');return;}
  results=[];enterBattle();
  for(const pr of pairs){
    const b=createBattle(pr[0],pr[1],pr===myPair);
    if(pr===myPair){battle=b;}else{runHeadless(b);results.push([pr,b]);}
  }
  updateUI();
}
function enterBattle(){
  phase='battle';clearTimeout(cutT);$('cut').hidden=true;$('cut').innerHTML='';SND.play('fight');SND.fight(true);dmgT=0;
  if(!infoHero&&!infoPlayer){const top=slotsOf(human).filter(s=>s.where==='board').map(s=>s.inst).sort((a,c)=>instValue(c)-instValue(a))[0];showUnitInfo(top.id,top.star);}
}
// the end of a round for everybody: health, gold, places and gifts. Returns what the screens need:
// outs = one {w: winner, dmg, late} per fight, log = lines for logLine, gifts = seat -> boss gifts to choose from
function settle(res,r,ps){
  const outs=[],log=[],gifts={},base=1+Math.floor(r/3);
  if(isBoss(r)){ // whoever felled it takes a gift, the others lose health but are never knocked out by it
    const won=[],lost=[];let id='';
    for(const [[p,o],b] of res){
      id=o.boss;p.gold+=b.coins.A;const ok=bossResult(b),dmg=ok?0:Math.min(2*base,p.hp-1);(ok?won:lost).push(p.seat);
      if(ok){if(p.isAI||p.away)aiReward(p,r);else gifts[p.seat]=rewardOpts(p,r);}else p.hp-=dmg;
      outs.push({w:b.winner,dmg,late:!!b.late});
    }
    log.push(['boss',r,id,won,lost]);return {outs,log,gifts};
  }
  const surv=(b,team)=>b.units.filter(u=>u.alive&&u.team===team&&!u.clone).reduce((s,u)=>s+u.star,0);
  for(const [[h,a,ghost],b] of res){
    h.gold+=b.coins.A;if(!ghost)a.gold+=b.coins.B;
    let dmg=base;
    if(b.winner==='A'){dmg+=surv(b,'A');if(!ghost)a.hp-=dmg;h.gold+=1;}
    else if(b.winner==='B'){dmg+=surv(b,'B');h.hp-=dmg;if(!ghost)a.gold+=1;}
    else{h.hp-=base;if(!ghost)a.hp-=base;}
    outs.push({w:b.winner,dmg,late:!b.winner&&b.t>=TIME_LIMIT});log.push(['f',r,h.seat,a.seat,ghost?1:0,b.winner||'',dmg]);
  }
  let n=ps.filter(p=>p.alive).length;
  for(const p of ps.filter(p=>p.alive&&p.hp<=0).sort((x,y)=>x.hp-y.hp)){p.alive=false;p.place=n--;log.push(['out',r,p.seat,p.place]);}
  for(const p of ps)p.hp=Math.max(0,p.hp);
  return {outs,log,gifts};
}
function logLine(e){
  const li=document.createElement('li'),nm=i=>esc(players[i]?players[i].name:'?'),me=human.seat;
  if(e[0]==='boss'){const ok=e[3].includes(me),in_=ok||e[4].includes(me);if(in_)li.className='me';li.innerHTML=`R${+e[1]} 보스 ${UNIT[e[2]]?UNIT[e[2]].name:''}: ${in_?`<b class="${ok?'w':'l'}">당신 ${ok?'토벌':'실패'}</b> · `:''}토벌 ${e[3].length}명, 실패 ${e[4].length}명`;}
  else if(e[0]==='out')li.innerHTML=`<b class="l">${nm(e[2])} 탈락 (${+e[3]}위)</b>`;
  else{const [,r,h,a,g,w,d]=e,gt=g?'(유령)':'';if(h===me||a===me&&!g)li.className='me';
    li.innerHTML=`R${+r} `+(w==='A'?`<b class="w">${nm(h)}</b> 승 · ${nm(a)}${gt} −${g?0:+d}`:w==='B'?`<b class="l">${nm(h)}</b> 패 −${+d} · ${nm(a)}${gt} 승`:`${nm(h)} · ${nm(a)} 무승부 (각 −${+d})`);}
  return li;
}
const addLog=l=>{for(const e of l)$('log').prepend(logLine(e));};
// ribbon, sounds and the big red number for the fight on screen; p = the player it is shown for, hp0 = their health before it
function showResult(out,p,hp0){
  const b=battle,[,foe,ghost]=myPair,won=out.w===mineOf(b),boss=!!foe.boss,lost=hp0-p.hp;b.winner=out.w;b.late=out.late;
  b.banner=boss?(won?{t:'토벌 성공',s:reward?'보상을 하나 고르세요':'보스를 쓰러뜨렸습니다'}:{t:'토벌 실패',s:`체력 −${lost}`}):
    won?{t:'승리',s:`${foe.name}${ghost?' 유령':''}에게 ${ghost?0:out.dmg} 피해`}:out.w?{t:'패배',s:`체력 −${out.dmg}`}:{t:'무승부',s:`${out.late?'시간 초과 · ':''}체력 −${out.dmg}`};
  b.banner.at=b.endT;if(lost>0)b.banner.loss={d:lost,from:hp0,to:p.hp,late:out.late};
  phase='result';SND.fight(false);SND.play(won?'win':'lose');if(!won){stage.classList.remove('shake');void stage.offsetWidth;stage.classList.add('shake');}renderDamage();
}
const askReward=()=>{if(reward)setTimeout(()=>{if(reward&&playing&&phase==='result')openReward();},1500);};
function finishBattle(){
  if(net){net.finish();return;}
  results.push([myPair,battle]);const hp0=human.hp,s=settle(results,round,players);
  addLog(s.log);reward=s.gifts[human.seat]||null;showResult(s.outs[s.outs.length-1],human,hp0);
  if(!human.alive)endGame(false);
  else if(players.filter(p=>p.alive).length===1){human.place=1;endGame(true);}
  updateUI();askReward();
}
function endGame(win){
  if(net){endNet(win);return;}
  phase='over';store.set('gods.save',null);
  const b=store.get('gods.best')||{},rec={place:human.place,round,wins:(b.wins||0)+(win?1:0),games:(b.games||0)+1};
  if(b.place&&(b.place<rec.place||b.place===rec.place&&b.round>=rec.round)){rec.place=b.place;rec.round=b.round;}store.set('gods.best',rec);
  endCard(win,`${round}라운드까지 싸웠습니다 · 레벨 ${human.level} · 통산 ${rec.wins}승 / ${rec.games}판`);
  $('btnRestart').textContent='다시 하기';$('btnRestart').disabled=false;
  setTimeout(()=>{if(phase==='over'&&playing&&!net){$('endModal').hidden=false;SND.play(win?'crown':'lose');}},1000);
}
function endCard(win,txt){
  const team=slotsOf(human).filter(s=>s.where==='board').map(s=>s.inst).sort((a,c)=>instValue(c)-instValue(a)),top=team[0];
  $('endTitle').textContent=win?'신들의 왕좌에 올랐습니다!':'전장에서 물러났습니다';$('endPlace').textContent=`${players.length}명 중 ${human.place}위`;
  $('endText').textContent=txt;
  $('endHero').innerHTML=top?artImg(top.id,top.star):'';$('endTeam').innerHTML=team.map(i=>face(i.id,i.star)).join('');
}
// with friends: whoever is out may keep watching; when all is decided, the host opens the waiting room again
function endNet(win){
  const V=net,left=players.filter(p=>p.alive);if(V.over)phase='over';
  endCard(win,win?`${round}라운드 만에 모두를 이겼습니다`:V.over?left.length===1?`우승: ${left[0].name}`:'남은 AI가 이겼습니다':`${round}라운드까지 싸웠습니다 · 게임은 계속됩니다`);
  const b=$('btnRestart');b.textContent=!V.over?'계속 보기':room.host?'대기실로':'방장을 기다리는 중';b.disabled=V.over&&!room.host;
  setTimeout(()=>{if(net===V&&playing){$('endModal').hidden=false;SND.play(win?'crown':'lose');}},1000);
}

// ───────────────────────── UI
const $=id=>document.getElementById(id);
const cv=$('cv'),ctx=cv.getContext('2d');
let toastT=0,dmgT=0;
// during a battle the shop is idle, so messages sit over it and never cover the fight
function toast(msg){const t=$('toast');t.textContent=msg;let top='',left='',mw='';
  if(phase==='battle'&&playing){const r=$('shop').getBoundingClientRect();if(wideMQ.matches){left=r.left+r.width/2+'px';mw=r.width-12+'px';t.style.maxWidth=mw;}const h=t.offsetHeight;top=Math.min(r.top+(r.height-h)/2,innerHeight-h-12)+'px';}t.style.top=top;t.style.left=left;t.style.maxWidth=mw;
  t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),1700);}
function deny(msg){toast(msg);SND.play('deny');}
let cutT=0;
function awaken(id){ // a hero reaching 3 stars gets a full-width cut-in
  const d=UNIT[id],c=$('cut');SND.play('star3');c.style.setProperty('--oc',ORIGIN_COLOR[d.o]);
  c.innerHTML=`<div class="band" style="background-image:url(img/bg_${d.o}.webp)"></div>${artImg(id,3)}<div class="tx"><span>3성 각성</span>${esc(d.name)}</div>`;c.hidden=false;clearTimeout(cutT);cutT=setTimeout(()=>{c.hidden=true;c.innerHTML='';},2100);
}
async function setDone(k){ // the whole set of a trait stands on the board
  const t=TRAITS[k],c=$('cut'),bg=`img/bg_${t.kind==='origin'?k:arena}.webp`,star=id=>Math.max(1,...slotsOf(human).filter(s=>s.where==='board'&&s.inst.id===id).map(s=>s.inst.star));
  const on=new Set(slotsOf(human).filter(s=>s.where==='board').map(s=>s.inst.id)),crew=UNITS.filter(d=>(d.o===k||d.c===k)&&on.has(d.id)).map(d=>[d.id,star(d.id)]);
  // fetch the drawings first (for 1.5 s at most), so the scene never plays without its heroes
  await Promise.race([Promise.all([bg,...crew.map(([id,s])=>artSrc(id,s))].map(u=>{const i=new Image();i.src=u;return i.decode().catch(()=>{});})),new Promise(r=>setTimeout(r,1500))]);
  if(!playing||phase!=='prep'||tierOf(traitCounts(human)[k]||0,k)<3)return;
  SND.play('star3');c.style.setProperty('--oc',ORIGIN_COLOR[k]);
  c.innerHTML=`<div class="band" style="background-image:url(${bg})"></div><div class="crew">${crew.map(([id,s],i)=>artImg(id,s,0,`style="--i:${i}"`)).join('')}</div><div class="tx set"><span>${t.name} 세트 완성</span>${t.title}<em>${stepText(k,2)}</em></div>`;
  c.hidden=false;clearTimeout(cutT);cutT=setTimeout(()=>{c.hidden=true;c.innerHTML='';},2800);
}
function bossIntro(id){
  const d=UNIT[id],c=$('cut');SND.play('dusk');c.style.setProperty('--oc',ORIGIN_COLOR[d.o]);
  c.innerHTML=`<div class="band" style="background-image:url(img/bg_${d.o}.webp)"></div>${artImg(id,1)}<div class="tx"><span>보스 라운드</span>${esc(d.name)}</div>`;c.hidden=false;clearTimeout(cutT);cutT=setTimeout(()=>{c.hidden=true;c.innerHTML='';},2100);
}
const GIFT_TXT={gold:o=>['골드 +'+o.n,'바로 쓰거나 모아 두세요'],xp:o=>['경험치 +'+o.n,`레벨을 바로 올립니다 (지금 ${human.level})`],heal:o=>['체력 +'+o.n,`${human.hp} → ${human.hp+o.n}`],
  hero:o=>[UNIT[o.id].name,`${UNIT[o.id].cost}골드 영웅 1명을 얻습니다`],copy:o=>[UNIT[o.id].name+' ×2','가진 영웅의 1성 2명을 더 얻습니다']};
const GIFT_ICO={gold:'coin',xp:'level',heal:'heart'};
function openReward(){
  if(!reward)return;
  $('rwName').textContent=UNIT[bossAt(round)].name;
  $('rwList').innerHTML=reward.map((o,i)=>{const [t,s]=GIFT_TXT[o.k](o),d=o.id&&UNIT[o.id];return `<button type="button" class="rw k-${o.k}" data-i="${i}"${d?` style="--oc:${ORIGIN_COLOR[d.o]};--tc:${TIER_COLOR[d.cost]}"`:''}><span class="ri">${d?artImg(o.id,1):ico(GIFT_ICO[o.k])}</span><b>${esc(t)}</b><small>${s}</small>${d?`<span class="rc">${ico(d.o)}${TRAITS[d.o].name} ${ico(d.c)}${TRAITS[d.c].name}</span>`:''}</button>`;}).join('');
  $('rewardModal').hidden=false;$('rewardModal').firstElementChild.focus({preventScroll:true});
}
$('rwList').addEventListener('click',e=>{
  const b=e.target.closest('.rw');if(!b||!reward)return;const o=reward[+b.dataset.i],[t]=GIFT_TXT[o.k](o);if(net)net.act({k:'gift',i:+b.dataset.i});reward=null;$('rewardModal').hidden=true;
  const all=applyReward(human,o);SND.play(o.k==='gold'?'sell':o.k==='xp'?'xp':'buy');toast(all?`보상 · ${t}`:'벤치가 가득 차 못 받은 영웅은 골드로 받았습니다');updateUI();
});
$('btnRwLater').addEventListener('click',()=>{$('rewardModal').hidden=true;});
const stepText=(k,i)=>`${i===2?'아군 전체':TRAITS[k].name+' 영웅'} · ${TRAITS[k].desc(TRAITS[k].vals[i],i)}`;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

const prevHud={};
function setNum(id,v){const e=$(id);if(prevHud[id]!==v){e.textContent=v;if(prevHud[id]!=null){const p=e.parentElement;p.classList.remove('bump');void p.offsetWidth;p.classList.add('bump');}prevHud[id]=v;}}
let autoSort=store.get('gods.sort')!==false;
function updateUI(){
  if(autoSort&&!drag)sortBench(human);
  if(prevHud.sHp!=null&&human.hp<prevHud.sHp){const p=$('sHp').parentElement;p.classList.remove('hurt');void p.offsetWidth;p.classList.add('hurt');}
  setNum('sRound',round);setNum('sHp',human.hp);setNum('sGold',human.gold);
  if(prevHud.sLv!=null&&human.level>prevHud.sLv&&playing){SND.play('level');toast(`레벨 ${human.level} · ${human.level}명 출전 가능`);}setNum('sLv',human.level);
  const need=XP_NEED[human.level];$('sXp').style.width=need?(human.xp/need*100)+'%':'100%';$('sXpT').textContent=need?`${human.xp}/${need}`:'최대';
  const prep=phase==='prep'&&human.alive;
  $('btnXp').disabled=!prep||human.gold<4||human.level>=MAX_LEVEL;
  $('btnRoll').disabled=!prep||human.gold<2;
  const f=$('btnFight');
  f.textContent=prep?'전투 시작':phase==='battle'?'전투 중':phase==='result'?(reward?'보상 고르기':'다음 라운드'):'게임 종료';
  f.disabled=phase==='battle'||phase==='over';
  if(net)net.paint(true);
  renderDeploy(prep);renderLock();renderSort();
  const opp=myPair?myPair[1]:null;
  $('vsText').innerHTML=opp?`${avatar(opp)}<span>${esc(opp.name)} <small>${opp.boss?'보스 · ':myPair[2]?'유령 복제 · ':''}${STYLE[opp.style]&&!opp.boss?STYLE[opp.style].name+' · ':''}${phase==='prep'?(opp.friend&&!opp.away?'다음 상대 (지난 배치)':'다음 상대'):phase==='battle'?'전투 중':'전투 종료'}</small></span>`:'';
  $('dmgPanel').hidden=phase==='prep';if(phase!=='prep')renderDamage();
  renderShop();renderTraits();renderPlayers();saveGame();
}
// time left until the battle is called a draw; the notch marks the dusk, when all damage grows
let clockKey='';
function renderClock(){
  const e=$('clock'),on=phase==='battle'&&battle&&!battle.over;if(!on){if(!e.hidden){e.hidden=true;clockKey='';}return;}
  const left=Math.max(0,TIME_LIMIT-battle.t),s=Math.ceil(left),dusk=battle.t>=DUSK_T,key=s+'|'+dusk;
  e.querySelector('i').style.transform=`scaleX(${(left/TIME_LIMIT).toFixed(4)})`;
  if(key===clockKey)return;clockKey=key;e.hidden=false;e.querySelector('s').style.left=(1-DUSK_T/TIME_LIMIT)*100+'%';
  e.className='clock'+(dusk?' dusk':'')+(s<=5?' last':'');
  e.firstElementChild.innerHTML=`${dusk?`<em>황혼 · 피해 ${DUSK_MUL}배</em>`:''}무승부까지<b>${s}</b>초`;
}
// how many heroes stand on the board, out of how many may (= level)
let deployKey='';
function renderDeploy(prep){
  const n=boardCount(human),max=human.level,free=Math.max(0,max-n),e=$('deploy'),key=[n,max,prep].join();if(key===deployKey)return;const up=deployKey!=='';deployKey=key;
  e.className='deploy'+(prep&&free?' low':free?'':' full');
  e.innerHTML=`<span class="dt">${ico('fighter')}<em>출전</em><b>${n}</b><i>/${max}</i></span><span class="pips">${'<s class="on"></s>'.repeat(Math.min(n,max))}${'<s></s>'.repeat(free)}</span>`;
  e.setAttribute('aria-label',`출전 ${n}명, 최대 ${max}명`);e.title=free?`${free}명 더 출전할 수 있습니다`:'출전 인원이 가득 찼습니다';
  if(up){void e.offsetWidth;e.classList.add('pop');}
}
function renderLock(){
  const b=$('btnLock'),on=!!human.lock;if(b.dataset.on===String(on))return;b.dataset.on=on;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);$('shop').classList.toggle('locked',on);
  b.innerHTML=`${ico(on?'lock':'unlock')}<span>${on?'잠김':'잠금'}</span>`;b.setAttribute('aria-label','상점 잠금');b.title=on?'다음 라운드에도 이 카드가 그대로 있습니다 (S키)':'카드를 다음 라운드까지 유지합니다 (S키)';
}
function renderDamage(){
  if(!battle)return;const m={};for(const u of battle.units)if(u.team===mineOf(battle)){const k=u.def.id;(m[k]=m[k]||{id:k,star:1,v:0});m[k].v+=u.dmg||0;m[k].star=Math.max(m[k].star,u.star);}
  const l=Object.values(m).sort((a,c)=>c.v-a.v).slice(0,8),mx=Math.max(1,l[0]?l[0].v:1);
  $('dmg').innerHTML=l.map(o=>`<div class="dm">${face(o.id,o.star).replace(/<u>.*?<\/u>/,'')}<div class="db"><i style="width:${o.v/mx*100}%"></i></div>${Math.round(o.v).toLocaleString()}</div>`).join('');
}
let shopKey='';
function renderSort(){
  const b=$('btnSort');if(b.dataset.on===String(autoSort))return;b.dataset.on=autoSort;b.classList.toggle('on',autoSort);b.setAttribute('aria-pressed',autoSort);
  b.innerHTML=`${ico('sort')}<span>정렬 ${autoSort?'켬':'끔'}</span>`;b.setAttribute('aria-label','벤치 자동 정렬');b.title=autoSort?'벤치에서 같은 영웅끼리 옆에 모읍니다 (A키로 끄기)':'벤치의 영웅이 놓은 자리에 그대로 있습니다 (A키로 켜기)';
}
function renderShop(){
  const el=$('cards'),count={};for(const s of slotsOf(human))if(s.inst.star===1)count[s.inst.id]=(count[s.inst.id]||0)+1;
  const owned=new Set(slotsOf(human).map(s=>s.inst.id));
  const key=JSON.stringify([human.shop,phase,human.gold,count,[...owned]]);if(key===shopKey)return;shopKey=key;
  const had=document.activeElement&&el.contains(document.activeElement)?[...el.children].indexOf(document.activeElement):-1;el.innerHTML='';
  const last=missingOne(human);
  human.shop.forEach((id,i)=>{
    const b=document.createElement('button');b.type='button';
    if(!id){b.className='card empty';b.disabled=true;b.setAttribute('aria-label','판매 완료');el.appendChild(b);return;}
    const d=UNIT[id];b.className='card'+(owned.has(id)?' own':'')+(count[id]>=2?' pair':'')+(last.includes(id)?' last':'');b.style.setProperty('--tc',TIER_COLOR[d.cost]);b.style.setProperty('--oc',ORIGIN_COLOR[d.o]);
    b.innerHTML=`${artImg(id,1,1)}<span class="ct"><span>${ico(d.o)}</span><span>${ico(d.c)}</span></span><span class="cc">${d.cost}</span><span class="cn">${esc(d.name)}</span>${last.includes(id)?'<span class="cl">세트 완성</span>':''}`;
    b.setAttribute('aria-label',`${d.name}, ${d.cost}골드, ${TRAITS[d.o].name} ${TRAITS[d.c].name}${count[id]>=2?', 사면 2성':''}${last.includes(id)?', 세트의 마지막 영웅':''}`);
    b.disabled=phase!=='prep'||!human.alive||human.gold<d.cost;
    b.addEventListener('click',()=>{if(buy(human,i)){if(net)net.act({k:'buy',i,id});SND.play('buy');showUnitInfo(id,1);updateUI();}});
    b.addEventListener('mouseenter',()=>showUnitInfo(id,1));
    b.addEventListener('focus',()=>showUnitInfo(id,1));
    el.appendChild(b);
  });
  if(had>=0&&el.children[had])el.children[had].focus({preventScroll:true});
}
function renderTraits(){
  const c=traitCounts(human),el=$('traitList');
  const keys=Object.keys(TRAITS).sort((a,b)=>(tierOf(c[b]||0,b)-tierOf(c[a]||0,a))||((c[b]||0)-(c[a]||0)));
  const full=keys.filter(k=>tierOf(c[k]||0,k)===3),seen=prevHud.sets;
  if(!seen||seen.round>round)prevHud.sets={round,l:full};
  else{const fresh=full.filter(k=>!seen.l.includes(k));seen.round=round;if(fresh.length&&playing){seen.l.push(...fresh);setDone(fresh[0]);}}
  el.innerHTML='';
  for(const k of keys){
    const t=TRAITS[k],n=c[k]||0,tier=tierOf(n,k),st=stepsOf(k);
    const d=document.createElement('button');d.type='button';d.className='trait'+(n?' has':'')+(tier?' on t'+tier:'');d.style.setProperty('--oc',ORIGIN_COLOR[k]);
    d.innerHTML=`<span class="ti">${ico(k)}</span><span class="nm">${t.name}<small>${t.title}</small></span><span class="n"><b>${n}</b>${st.map((v,i)=>`<i class="${tier>i?'lit':''}${i===2?' full':''}">${v}</i>`).join('')}</span>`;
    d.setAttribute('aria-label',`${t.name} ${n}명, ${tier===3?'세트 완성, 아군 전체 강화 중':tier?`${st[tier-1]}명 효과 발동 중`:`${st[0]}명부터 발동`}`);
    d.addEventListener('mouseenter',()=>showTraitInfo(k));
    d.addEventListener('click',()=>{showTraitInfo(k);if(small())openSheet();});
    el.appendChild(d);
  }
}
const boardOf=p=>slotsOf(p).filter(s=>s.where==='board').map(s=>s.inst).sort((a,c)=>c.star-a.star||UNIT[c.id].cost-UNIT[a.id].cost||a.id.localeCompare(c.id));
const activeOf=p=>{const c=traitCounts(p);return Object.keys(c).map(k=>({k,n:c[k],t:tierOf(c[k],k)})).filter(o=>o.t).sort((a,b)=>b.t-a.t||b.n-a.n);};
const mini=i=>`<span class="mf" style="--oc:${ORIGIN_COLOR[UNIT[i.id].o]};--sc:${STAR_COLOR[i.star-1]}">${artImg(i.id,i.star,1)}${i.star>1?`<u>${'<b></b>'.repeat(i.star)}</u>`:''}</span>`;
const styleTag=p=>{const s=STYLE[p.style];return s?`<i class="sty" style="--sc:${s.col}" title="${s.name}: ${s.d}">${s.name.slice(0,2)}</i>`:'';};
let infoPlayer=null,plRows=[];
function renderPlayers(){ // every player with the heroes on their board; only rows that changed are drawn again
  const el=$('plist'),opp=myPair?myPair[1]:null;
  const list=players.slice().sort((a,b)=>(b.alive-a.alive)||(b.hp-a.hp)||(a.place-b.place));
  $('pcount').textContent=`${players.filter(p=>p.alive).length}/${players.length} 생존`;
  if(el.children.length!==list.length){el.innerHTML='<button type="button"></button>'.repeat(list.length);plRows=[];}
  list.forEach((p,i)=>{
    const vs=p===opp&&p.alive,team=boardOf(p),act=activeOf(p),b=el.children[i];
    const cls=`pl${p===human?' me':''}${p.alive?'':' dead'}${vs?' vs':''}`;
    const label=`${p.name}${p.isAI?` (${STYLE[p.style].name})`:''}, 레벨 ${p.level}, ${p.alive?`체력 ${p.hp}`:`${p.place}위로 탈락`}${vs?', 이번 상대':''}. 출전: ${team.map(u=>`${UNIT[u.id].name} ${u.star}성`).join(', ')||'없음'}`;
    const html=`<span class="pav">${avatar(p)}<i>${p.level}</i></span><span class="pn"><span class="who">${esc(p.name)}</span>${p.isAI?styleTag(p):p.friend&&p!==human?`<i class="sty" style="--sc:${p.away?'#8a7a66':'#17857a'}" title="${p.away?'연결이 끊겨 AI가 대신합니다':'함께 하는 친구'}">${p.away?'끊김':'친구'}</i>`:''}${vs?'<em>상대</em>':''}<span class="bar"><i style="width:${p.hp/START_HP*100}%"></i></span><span class="pt">${act.slice(0,4).map(o=>`<i class="${o.t===3?'full':''}" style="--oc:${ORIGIN_COLOR[o.k]}">${ico(o.k)}</i>`).join('')}</span><span class="hpv">${p.alive?p.hp:p.place+'위'}</span></span><span class="mt">${team.map(mini).join('')||'<small>출전한 영웅 없음</small>'}</span>`;
    b.dataset.p=players.indexOf(p);const key=cls+label+html;if(plRows[i]===key)return;plRows[i]=key;
    b.className=cls;b.setAttribute('aria-label',label);b.innerHTML=html;
  });
  if(infoPlayer){if(players.includes(infoPlayer))showPlayerInfo(infoPlayer);else infoPlayer=null;}
}
function showPlayerInfo(p){
  infoHero=null;hoverKey='';infoPlayer=p;
  const team=boardOf(p),act=activeOf(p);
  $('info').innerHTML=`<div class="ph">${avatar(p)}<h2>${esc(p.name)}<small>레벨 ${p.level} · ${p.alive?`체력 ${p.hp}`:`${p.place}위로 탈락`}</small></h2></div>${p.isAI&&STYLE[p.style]?`<p class="stl" style="--sc:${STYLE[p.style].col}">${ico(STYLE[p.style].ico)}<span><b>${STYLE[p.style].name}</b> ${STYLE[p.style].d}</span></p>`:''}
    ${team.length?`<div class="tunits named">${team.map(i=>`<div>${face(i.id,i.star)}<small>${esc(UNIT[i.id].name)}</small></div>`).join('')}</div>`:'<p class="none">아직 출전한 영웅이 없습니다.</p>'}
    ${act.length?`<div class="pact">${act.map(o=>`<div style="--oc:${ORIGIN_COLOR[o.k]}"${o.t===3?' class="full"':''}>${ico(o.k)}<b>${TRAITS[o.k].name} ${o.n}</b><span>${TRAITS[o.k].desc(TRAITS[o.k].vals[o.t-1],o.t-1)}</span></div>`).join('')}</div>`:team.length?'<p class="none">켜진 시너지가 없습니다.</p>':''}`;
}
{const at=e=>{const b=e.target.closest('.pl');return b&&players[+b.dataset.p];};
 $('plist').addEventListener('mouseover',e=>{const p=at(e);if(p&&p!==infoPlayer&&!small())showPlayerInfo(p);});
 $('plist').addEventListener('click',e=>{const p=at(e);if(!p)return;showPlayerInfo(p);if(small())openSheet();else SND.play('click');});}
const chips=d=>`<div class="chips">${[d.o,d.c].map(k=>`<span class="chip" style="--cc:${ORIGIN_COLOR[k]};--ci:#fff">${ico(k)}${TRAITS[k].name}</span>`).join('')}</div>`;
const statGrid=(d,star,live)=>{const m=STAR_MUL[star-1];return `<div class="sgrid"><div><small>${ico('heart')}체력</small>${live?`${Math.round(live.hp)}`:Math.round(d.hp*m)}</div><div><small>${ico('atk')}공격력</small>${Math.round(live?live.atk:d.atk*m)}</div><div><small>${ico('speed')}공속</small>${(live?live.as:d.as).toFixed(2)}</div>
    <div><small>${ico('range')}사거리</small>${d.range===1?'근접':d.range+'칸'}</div><div><small>${ico('mana')}마나</small>${d.mana}</div><div><small>${ico('coin')}판매가</small>${d.cost*Math.pow(3,star-1)}</div></div>`;};
const skillBox=(d,star)=>`<div class="skill"><b>${esc(d.sk)}</b>${esc(d.sd).replace(/\{(\d)\}/g,(_,i)=>fmtVals(d.vals[+i],star))}</div>`;
function fmtVals(base,star){return STAR_MUL.map((m,i)=>{const v=Math.round(base*m);return i===star-1?`<span class="cur">${v}</span>`:v;}).join(' / ');}
const powNow=()=>isBoss(round)?BOSS_POW[bossStage(round)]:BOSS_POW[0];
const bossGrid=(d,p,live)=>`<div class="sgrid"><div><small>${ico('heart')}체력</small>${Math.round(live?live.hp:d.hp*p[0]).toLocaleString()}</div><div><small>${ico('atk')}공격력</small>${Math.round(live?live.atk:d.atk*p[1])}</div><div><small>${ico('speed')}공속</small>${d.as.toFixed(2)}</div><div><small>${ico('range')}사거리</small>${d.range===1?'근접':d.range+'칸'}</div><div><small>${ico('mana')}마나</small>${d.mana}</div></div>`;
const bossBody=(d,p,live)=>`<div class="chips"><span class="chip" style="--cc:#a02f3a;--ci:#fff">${ico('fighter')}보스</span><span class="chip" style="--cc:${ORIGIN_COLOR[d.o]};--ci:#fff">${ico(d.o)}${TRAITS[d.o].name}</span></div>`;
const bossSkill=(d,p)=>`<div class="skill"><b>${esc(d.sk)}</b>${esc(d.sd).replace(/\{(\d)\}/g,(_,i)=>`<span class="cur">${Math.round(d.vals[+i]*p[1])}</span>`)}</div><p class="tip"><b>공략</b> ${esc(d.tip)}</p>`;
function showUnitInfo(id,star,live){
  const d=UNIT[id];infoPlayer=null;infoHero=id;infoStar=star;
  if(d.boss){const p=powNow();$('info').innerHTML=`<div class="hero boss" style="--oc:${ORIGIN_COLOR[d.o]};--tc:#a02f3a;background-image:url(img/bg_${d.o}.webp)">${artImg(id,1)}</div><h3>${esc(d.name)}</h3>${bossBody(d)}${bossGrid(d,p,live)}${bossSkill(d,p)}`;return;}
  $('info').innerHTML=`<div class="hero" style="--oc:${ORIGIN_COLOR[d.o]};--tc:${TIER_COLOR[d.cost]};--sc:${STAR_COLOR[star-1]};background-image:url(img/bg_${d.o}.webp)">${artImg(id,star)}<span class="st">${'★'.repeat(star)}</span><span class="cc">${d.cost}</span></div>
    <h3>${esc(d.name)}</h3>${chips(d)}${statGrid(d,star,live)}${skillBox(d,star)}`;
}
function traitUnits(k,own){return UNITS.filter(d=>d.o===k||d.c===k).sort((a,b)=>a.cost-b.cost).map(d=>face(d.id,1,own&&!own.has(d.id)?' miss':'')).join('');}
function showTraitInfo(k){
  infoPlayer=null;infoHero=null;hoverKey='';
  const t=TRAITS[k],tier=tierOf(traitCounts(human)[k]||0,k),own=new Set(slotsOf(human).filter(s=>s.where==='board').map(s=>s.inst.id));
  $('info').innerHTML=`<h2>${t.name} · ${t.title}</h2><div style="--oc:${ORIGIN_COLOR[k]}">${stepsOf(k).map((n,i)=>`<div class="tl${tier===i+1?' lit':''}${i===2?' full':''}"><b>${n}명</b> ${stepText(k,i)}</div>`).join('')}</div><div class="tunits">${traitUnits(k,own)}</div>`;
}
function showDefaultInfo(){
  infoPlayer=null;infoHero=null;
  $('info').innerHTML=`<h2>이렇게 시작하세요</h2><ul class="tips">
    <li>상점 카드를 눌러 영웅을 삽니다.</li>
    <li>벤치의 영웅을 판 아래쪽 4줄로 끌어다 놓습니다.</li>
    <li>같은 영웅 3명이 모이면 2성이 됩니다.</li>
    <li>위쪽 흐린 영웅은 다음 상대의 배치입니다.</li>
    <li>상점으로 끌어다 놓으면 팔 수 있습니다.</li></ul>`;
}

// ───────────────────────── input
let drag=null,hoverKey='';
function canvasPt(e){const r=cv.getBoundingClientRect();return [(e.clientX-r.left)*GLW/r.width,(e.clientY-r.top)*GLH/r.height];}
function slotAtCell(c){
  if(Math.abs(c.y-BENCH_ROW)<.62){const i=Math.round((c.x-(COLS-1)/2)/BENCH_GAP+(BENCH-1)/2);if(i>=0&&i<BENCH)return {where:'bench',i};}
  const x=Math.round(c.x),y=Math.round(c.y);return inB(x,y)?{where:'board',x,y}:null;
}
// a figure stands taller than its cell, so test the drawn body first and the floor second
function bodyAt(px,py,list){let best=null;for(const o of list){const [x0,y0]=proj(o.x,o.y),[,y1]=proj(o.x,o.y,(o.h||1.25)*LEAN_H),w=cellW(o.x,o.y)*(o.w||1);if(Math.abs(px-x0)<w*.4&&py>y1&&py<y0+w*.28&&(!best||o.y>best.y))best=o;}return best;}
function slotAt(px,py){
  const me=onView(),list=[];me.bench.forEach((it,i)=>{if(it)list.push({x:benchX(i),y:BENCH_ROW,h:1,s:{where:'bench',i}});});
  if(phase==='prep')for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){const opp=myPair&&myPair[1];const it=y<HALF?opp&&opp.board[ROWS-1-y][COLS-1-x]:me.board[y][x];if(it)list.push({x,y,s:{where:'board',x,y},...(UNIT[it.id].boss?{h:2.4,w:1.9}:{})});}
  const b=bodyAt(px,py,list);return b?b.s:slotAtCell(unproj(px,py));
}
const slotPos=s=>s.where==='bench'?{x:benchX(s.i),y:BENCH_ROW}:{x:s.x,y:s.y};
function dragPos(){const a=unproj(drag.sx,drag.sy),o=slotPos(drag.from),c=unproj(drag.px,drag.py);return {x:c.x+o.x-a.x,y:c.y+o.y-a.y};}
function overShop(e){const r=$('shop').getBoundingClientRect();return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;}
function hoverInfo(px,py){
  if(battle&&phase!=='prep'){
    const o=bodyAt(px,py,battle.units.filter(u=>u.alive).map(u=>{const [x,y]=unitPos(u);return {x,y,u,h:u.def.boss?2.4:0,w:u.def.boss?1.9:1};})),best=o&&o.u;
    if(best){const k='b'+best.uid;if(k!==hoverKey){hoverKey=k;showUnitInfo(best.def.id,best.star,best);}}
    return;
  }
  const s=slotAt(px,py);if(!s)return;
  let it=null;
  if(s.where==='board'&&s.y<HALF){const opp=myPair&&myPair[1];if(opp)it=opp.board[ROWS-1-s.y][COLS-1-s.x];}
  else it=getSlot(onView(),s);
  if(it){const k='i'+it.uid+'_'+it.star;if(k!==hoverKey){hoverKey=k;showUnitInfo(it.id,it.star);}}
}
let tapT=null,ptype='mouse';
const small=()=>innerWidth<=820||wideMQ.matches;
function openSheet(){const s=$('sheet');s.firstElementChild.innerHTML=$('info').innerHTML;s.hidden=false;SND.play('click');}
$('sheet').addEventListener('click',()=>{$('sheet').hidden=true;});
cv.addEventListener('pointerdown',e=>{
  ptype=e.pointerType;hoverKey='';infoHero=null;tapT=[e.clientX,e.clientY];
  const [px,py]=canvasPt(e);hoverInfo(px,py);
  if(phase!=='prep'||e.button!==0||!human.alive)return;
  const s=slotAt(px,py);if(!s||(s.where==='board'&&s.y<HALF))return;
  const it=getSlot(human,s);if(!it)return;
  drag={from:s,inst:it,px,py,sx:px,sy:py,moved:false};cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove',e=>{
  const [px,py]=canvasPt(e);
  if(drag){drag.px=px;drag.py=py;if(Math.hypot(px-drag.sx,py-drag.sy)>5)drag.moved=true;
    const sel=overShop(e);$('shop').classList.toggle('selling',sel);if(sel)$('sellzone').textContent=`놓으면 판매 +${sellValue(drag.inst)}골드`;}
  else hoverInfo(px,py);
});
cv.addEventListener('pointerup',e=>{
  if(small()&&infoHero&&tapT&&e.button===0&&Math.hypot(e.clientX-tapT[0],e.clientY-tapT[1])<=5)openSheet(); // on a phone the info panel is below the fold
  if(!drag)return;const d=drag;[d.px,d.py]=canvasPt(e);const dropTo=slotAtCell(dragPos());drag=null;$('shop').classList.remove('selling');
  if(!d.moved)return;d.from=slotsOf(human).find(s=>s.inst===d.inst);if(!d.from){updateUI();return;} // the bench may have moved under the finger
  if(phase!=='prep')return;if(overShop(e)){if(net)net.act({k:'sell',u:d.inst.uid});sell(human,d.from);SND.play('sell');updateUI();return;}
  const to=dropTo;if(!to)return;
  if(to.where==='board'&&to.y<HALF){deny('아래쪽 4줄에만 배치할 수 있습니다.');return;}
  const target=getSlot(human,to);
  if(d.from.where==='bench'&&to.where==='board'&&!target&&boardCount(human)>=human.level){deny(`지금은 ${human.level}명까지 출전할 수 있습니다. 레벨을 올리세요.`);return;}
  if(net)net.act({k:'move',u:d.inst.uid,to});setSlot(human,d.from,target);setSlot(human,to,d.inst);SND.play('drop');updateUI();
});
cv.addEventListener('pointercancel',()=>{drag=null;$('shop').classList.remove('selling');});
cv.addEventListener('contextmenu',e=>{
  e.preventDefault();if(phase!=='prep'||ptype==='touch'||!human.alive)return; // a long press must not sell
  const [px,py]=canvasPt(e);const s=slotAt(px,py);if(!s||(s.where==='board'&&s.y<HALF))return;
  const it=getSlot(human,s);if(!it)return;toast(`${UNIT[it.id].name} 판매 +${sellValue(it)}골드`);SND.play('sell');if(net)net.act({k:'sell',u:it.uid});sell(human,s);updateUI();
});
$('btnXp').addEventListener('click',()=>{if(phase==='prep'&&human.alive&&buyXP(human)){if(net)net.act({k:'xp'});SND.play('xp');updateUI();}});
$('btnRoll').addEventListener('click',()=>{if(net){if(phase==='prep'&&human.alive&&human.gold>=2){net.act({k:'roll'});SND.play('roll');}return;} // the referee draws the cards
  if(phase==='prep'&&reroll(human)){SND.play('roll');updateUI();}});
$('btnLock').addEventListener('click',()=>{if(phase==='over'||!human.alive)return;human.lock=!human.lock;if(net)net.act({k:'lock',on:human.lock});SND.play('click');toast(human.lock?'상점 잠금 · 다음 라운드에도 이 카드를 유지합니다':'상점 잠금 해제');updateUI();});
$('btnSort').addEventListener('click',()=>{autoSort=!autoSort;store.set('gods.sort',autoSort);if(net)net.act({k:'sort',on:autoSort});SND.play('click');toast(autoSort?'벤치 정렬 켬 · 같은 영웅끼리 옆에 모읍니다':'벤치 정렬 끔 · 놓은 자리에 그대로 둡니다');updateUI();});
$('btnFight').addEventListener('click',()=>{if(net)net.ready();else if(phase==='prep')startBattle();else if(phase==='result'){if(reward)SND.play('click');startPrep();}});
function setSpeed(v,shared){v=[1,2,3].includes(v)?v:1;speed=v;$('btnSpeed').textContent=v+'×';if(!shared)store.set('gods.speed',v);}
$('btnSpeed').addEventListener('click',()=>{SND.play('click');if(net)net.act({k:'speed',v:speed%3+1});else setSpeed(speed%3+1);});
const openHelp=()=>{SND.play('click');$('helpModal').hidden=false;$('btnHelpClose').focus();};
$('btnHelp').addEventListener('click',openHelp);$('btnTHelp').addEventListener('click',openHelp);
$('btnHelpClose').addEventListener('click',()=>{$('helpModal').hidden=true;});
// a phone held sideways: everything on one screen, with one side panel that can be switched (players / battle record / none)
let panel=store.get('gods.panel')||'players';
function setPanel(v){panel=v;store.set('gods.panel',v);document.body.classList.toggle('p-players',v==='players');document.body.classList.toggle('p-rec',v==='rec');
  for(const [id,k] of [['btnPlayers','players'],['btnRec','rec']]){$(id).classList.toggle('on',v===k);$(id).setAttribute('aria-pressed',v===k);}}
for(const [id,k] of [['btnPlayers','players'],['btnRec','rec']])$(id).addEventListener('click',()=>{SND.play('click');setPanel(panel===k?'none':k);});
const openMore=on=>{$('more').classList.toggle('open',on);$('btnMore').setAttribute('aria-expanded',on);};
$('btnMore').addEventListener('click',()=>{SND.play('click');openMore(!$('more').classList.contains('open'));});
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#btnMore,#more'))openMore(false);});
$('more').addEventListener('click',e=>{if(!e.target.closest('#btnSound,#btnMusic'))openMore(false);});
$('btnFull').hidden=!document.fullscreenEnabled;
$('btnFull').addEventListener('click',()=>{if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen().then(()=>screen.orientation&&screen.orientation.lock&&screen.orientation.lock('landscape')).catch(()=>{});});
setPanel(panel);
function paintTools(){
  $('btnPlayers').innerHTML=ico('people');$('btnRec').innerHTML=ico('bars');$('btnMore').innerHTML=ico('more');$('btnFull').innerHTML=ico('full');
  $('btnExit').innerHTML=ico('home')+'나가기';$('btnDex').innerHTML=ico('book');$('btnHelp').innerHTML=ico('help');
  $('btnSound').innerHTML=ico(SND.on?'sound':'mute');$('btnSound').classList.toggle('off',!SND.on);$('btnSound').setAttribute('aria-pressed',SND.on);
  $('btnMusic').innerHTML=ico('music');$('btnMusic').classList.toggle('off',!SND.music);$('btnMusic').setAttribute('aria-pressed',SND.music);
}
$('btnSound').addEventListener('click',()=>{SND.setOn(!SND.on);SND.play('click');paintTools();toast(SND.on?'효과음 켬':'효과음 끔');});
$('btnMusic').addEventListener('click',()=>{SND.setMusic(!SND.music);paintTools();toast(SND.music?'배경음악 켬':'배경음악 끔');});
for(const e of document.querySelectorAll('[data-i]'))e.insertAdjacentHTML('afterbegin',ico(e.dataset.i));
$('btnXp').innerHTML=`경험치 +4<small>${ico('coin')}4<span class="kb"> · F키</span></small>`;$('btnRoll').innerHTML=`새로고침<small>${ico('coin')}2<span class="kb"> · D키</span></small>`;
paintTools();setSpeed([1,2,3].includes(store.get('gods.speed'))?store.get('gods.speed'):1);

// title screen
function showTitle(){
  playing=false;SND.fight(false);$('title').hidden=false;$('endModal').hidden=true;
  $('title').style.backgroundImage='url(img/bg_greek.webp)';
  if(!$('cast').innerHTML)$('cast').innerHTML=[['thor',12,80,1,-1,'xt'],['anubis',87,84,1,-2.4,'xt'],['gumiho',32,84,2,-.6,''],['zeus',69,92,2,-3.1,''],['wukong',50,100,3,-1.7,'']].map(([id,x,h,z,d,c])=>artImg(id,3,0,`class="${c}" style="--x:${x}%;--h:${h}%;--z:${z};--d:${d}s"`)).join('');
  const b=store.get('gods.best'),sv=store.get('gods.save');$('best').textContent=b?`최고 기록 ${b.place}위 · ${b.round}라운드 · 통산 ${b.wins}승`:'';
  $('btnResume').hidden=!sv;if(sv)$('btnResume').textContent=`이어하기 (${sv.round}라운드)`;paintStart();
}
// the start button stays closed until the title art is in; with a saved game it says that it begins another one
let ready=false;
function paintStart(){const b=$('btnStart');b.disabled=!ready;b.textContent=!ready?'불러오는 중':$('btnResume').hidden?'게임 시작':'새 게임';}
function exitToTitle(){if(net){askLeave();return;}SND.play('click');clearTimeout(cutT);$('cut').hidden=true;$('cut').innerHTML='';$('sheet').hidden=true;$('rewardModal').hidden=true;$('toast').classList.remove('show');showTitle();($('btnResume').hidden?$('btnStart'):$('btnResume')).focus({preventScroll:true});}
let warmed=false;
function warm(){ // fetch card art and backdrops quietly, so cards and maps never pop in
  if(warmed)return;warmed=true;const q=[...UNITS.map(u=>artSrc(u.id,1,1)),...ARENA_ORDER.map(k=>`img/bg_${k}.webp`),...UNITS.map(u=>artSrc(u.id,1)),...BOSSES.flatMap(u=>[artSrc(u.id,1),artSrc(u.id,1,1)])];
  const next=()=>{const s=q.shift();if(!s)return;const i=new Image();i.onload=i.onerror=next;i.src=s;};for(let i=0;i<4;i++)next();
}
function leaveTitle(){warm();$('title').hidden=true;playing=true;shopKey='';resizeStage();}
$('btnStart').addEventListener('click',()=>{SND.play('fight');for(const k in prevHud)delete prevHud[k];leaveTitle();startGame();});
$('btnResume').addEventListener('click',()=>{for(const k in prevHud)delete prevHud[k];SND.play('fight');leaveTitle();if(live&&phase!=='over'){SND.fight(phase==='battle');updateUI();return;}if(!loadGame()){store.set('gods.save',null);startGame();toast('저장된 게임을 불러올 수 없어 새로 시작합니다.');}});
for(const id of ['btnExit','btnHome','btnEndHome'])$(id).addEventListener('click',exitToTitle);
let dexMode='art';
let dexFilter='all';
function renderDex(){
  const keys=['all','boss',...Object.keys(TRAITS)];
  $('dexFilters').innerHTML=keys.map(k=>`<button type="button" data-k="${k}" aria-pressed="${dexFilter===k}">${k==='all'?'전체':k==='boss'?ico('fighter')+'보스':ico(k)+TRAITS[k].name}</button>`).join('');
  const list=dexFilter==='boss'?BOSSES:UNITS.filter(d=>dexFilter==='all'||d.o===dexFilter||d.c===dexFilter).slice().sort((a,b)=>a.cost-b.cost||a.o.localeCompare(b.o));
  $('dexGrid').innerHTML=list.map(d=>`<button type="button" class="dexcard${d.id===dexSel?' sel':''}" data-id="${d.id}" style="--tc:${TIER_COLOR[d.cost]};--oc:${ORIGIN_COLOR[d.o]}">${artImg(d.id,d.boss?1:dexStar,1)}<span class="cn">${esc(d.name)}</span></button>`).join('');
  $('dexTraits').innerHTML=Object.keys(TRAITS).map(k=>{const t=TRAITS[k];return `<div class="synb" style="--oc:${ORIGIN_COLOR[k]}"><h3>${ico(k)}${t.name} · ${t.title}</h3>${stepsOf(k).map((n,i)=>`<p${i===2?' class="full"':''}><b>${n}</b>${stepText(k,i)}</p>`).join('')}<div class="tunits">${traitUnits(k)}</div></div>`;}).join('');
}
$('dexFilters').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;SND.play('click');dexFilter=b.dataset.k;renderDex();});
const ACTS='<div class="acts" style="margin-top:12px"><button class="btn" type="button" id="dexAtk">공격 보기</button><button class="btn" type="button" id="dexCast">스킬 보기</button></div>';
function renderViewer(){
  const d=UNIT[dexSel],v=$('dexView'),three=dexMode==='3d'&&G3;
  v.style.cssText=`--oc:${ORIGIN_COLOR[d.o]};background-image:url(img/bg_${d.o}.webp)`;$('dexMode').hidden=!G3;
  for(const b of $('dexMode').children)b.setAttribute('aria-pressed',b.dataset.m===dexMode);
  const im=$('dexImg');im.hidden=!!three;$('dexCv').hidden=!three;im.dataset.id=d.id;im.onerror=()=>artFail(im);im.src=artSrc(d.id,d.boss?1:dexStar);im.alt=d.boss?d.name:`${d.name} ${dexStar}성`;
  if(d.boss)$('dexInfo').innerHTML=`<h3>${esc(d.name)}</h3>${bossBody(d)}<p class="lore">${esc(d.lore)}</p>${bossGrid(d,BOSS_POW[0])}${bossSkill(d,BOSS_POW[0])}<p class="lore">능력치는 처음 만나는 ${BOSS_EVERY}라운드 기준이고, 뒤에 나올수록 강해집니다.</p>${three?ACTS:''}`;
  else $('dexInfo').innerHTML=`<h3>${esc(d.name)}</h3>${chips(d)}
    <p class="lore">${esc(d.lore)} · ${d.cost}골드</p><div class="starsw" role="group" aria-label="별 등급">${[1,2,3].map(n=>`<button type="button" data-s="${n}" aria-pressed="${n===dexStar}">${'★'.repeat(n)}<small>${n}성</small></button>`).join('')}</div>
    ${statGrid(d,dexStar)}${skillBox(d,dexStar)}${three?ACTS:''}`;
  for(const b of $('dexInfo').querySelectorAll('.starsw button'))b.onclick=()=>{SND.play(b.dataset.s==='1'?'click':'star'+b.dataset.s);dexStar=+b.dataset.s;renderDex();renderViewer();$('dexInfo').querySelector(`[data-s="${dexStar}"]`).focus();};
  if(three){$('dexAtk').onclick=()=>{dexAct={k:'atk',t0:performance.now(),dur:700};};$('dexCast').onclick=()=>{dexAct={k:'cast',t0:performance.now(),dur:1100};};}
}
$('dexMode').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;SND.play('click');dexMode=b.dataset.m;renderViewer();});
function selectDex(id){dexSel=id;dexYaw=.4;dexSpin=true;dexAct=null;renderViewer();for(const c of document.querySelectorAll('.dexcard'))c.classList.toggle('sel',c.dataset.id===id);}
$('dexGrid').addEventListener('click',e=>{const c=e.target.closest('.dexcard');if(c){SND.play('click');selectDex(c.dataset.id);$('dexModal').firstElementChild.scrollTo({top:0,behavior:'smooth'});}});
{const c=$('dexCv');let px=null;c.addEventListener('pointerdown',e=>{px=e.clientX;dexSpin=false;c.setPointerCapture(e.pointerId);});c.addEventListener('pointermove',e=>{if(px!=null){dexYaw+=(e.clientX-px)*.012;px=e.clientX;}});for(const n of ['pointerup','pointercancel'])c.addEventListener(n,()=>{px=null;});}
const openDex=()=>{SND.play('click');if(infoHero&&playing){dexSel=infoHero;if(!UNIT[infoHero].boss)dexStar=infoStar;}renderDex();selectDex(dexSel);$('dexModal').hidden=false;$('dexModal').firstElementChild.scrollTop=0;};
$('btnDex').addEventListener('click',openDex);$('btnTDex').addEventListener('click',openDex);
$('btnDexClose').addEventListener('click',()=>{$('dexModal').hidden=true;});
$('dexModal').addEventListener('click',e=>{if(e.target.id==='dexModal')e.currentTarget.hidden=true;});
$('helpModal').addEventListener('click',e=>{if(e.target.id==='helpModal')e.currentTarget.hidden=true;});
$('btnRestart').addEventListener('click',()=>{if(net){SND.play('click');if(net.over)backToRoom();else $('endModal').hidden=true;return;}SND.play('fight');startGame();});
document.addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT')return;
  if(e.key==='Escape'){$('helpModal').hidden=true;$('dexModal').hidden=true;$('sheet').hidden=true;return;}
  if(!playing||e.repeat||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('.modal:not([hidden])'))return;
  if(e.key==='d'||e.key==='D'||e.key==='ㅇ'){$('btnRoll').click();}
  else if(e.key==='f'||e.key==='F'||e.key==='ㄹ'){$('btnXp').click();}
  else if(e.key==='s'||e.key==='S'||e.key==='ㄴ'){$('btnLock').click();}
  else if(e.key==='a'||e.key==='A'||e.key==='ㅁ'){$('btnSort').click();}
  else if(e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();$('btnFight').click();}
});

// ───────────────────────── 3D stage (three.js). Falls back to a flat board with emoji tokens when WebGL is missing.
// Board coordinates: cell centres are integers, x 0..6, y 0..7 (y grows toward the player). The bench sits at y=BENCH_ROW.
const BENCH_ROW=8.72,BENCH_GAP=0.875,benchX=i=>(i-(BENCH-1)/2)*BENCH_GAP+(COLS-1)/2;
const stage=$('stage'),glCv=$('gl');
let G3=null,GLW=640,GLH=560,DPR=1;
const wx=x=>x-(COLS-1)/2,wz=y=>y-(ROWS-1)/2;
function init3D(){
  if(!HERO3D)return null;
  const T=THREE;let r;
  try{r=new T.WebGLRenderer({canvas:glCv,antialias:true,alpha:true,powerPreference:'high-performance'});}catch(e){return null;}
  r.outputEncoding=T.sRGBEncoding;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.04;r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;r.setClearColor(0,0);
  const env=HERO3D.makeEnv(r),scene=new T.Scene(),pScene=new T.Scene();scene.environment=pScene.environment=env;
  HERO3D.lights(scene,true);HERO3D.lights(pScene,false);
  // unit pedestals: dark disc + tier-coloured rim + team ring
  const flat=(c,k=1)=>new T.MeshBasicMaterial({color:new T.Color(c).convertSRGBToLinear().multiplyScalar(k),toneMapped:false});
  const ped={disc:new T.CylinderGeometry(.37,.4,.07,30).translate(0,.035,0),rim:new T.TorusGeometry(.385,.022,8,36).rotateX(Math.PI/2).translate(0,.06,0),team:new T.RingGeometry(.425,.47,36).rotateX(-Math.PI/2).translate(0,.008,0),
    step2:new T.CylinderGeometry(.42,.45,.05,30).translate(0,.025,0),step3:new T.CylinderGeometry(.455,.5,.07,8).translate(0,.035,0),rim3:new T.TorusGeometry(.44,.024,8,40).rotateX(Math.PI/2).translate(0,.075,0),
    stud:new T.SphereGeometry(.035,10,8),gem:new T.OctahedronGeometry(.05).scale(.8,1.5,.8),sigil:sigilGeo(T),beam:beamGeo(T),silver:HERO3D.toon('n','#c9d6ee',1),gold:HERO3D.toon('n','#f2b93b',1),
    aura:Object.fromEntries(Object.entries(AURA).map(([k,c])=>[k,{solid:flat(c,1.1),dim:flat(c,.35),sig:new T.MeshBasicMaterial({color:new T.Color(c).convertSRGBToLinear(),transparent:true,opacity:.85,depthWrite:false,side:T.DoubleSide,toneMapped:false}),beam:new T.MeshBasicMaterial({color:new T.Color(c).convertSRGBToLinear(),vertexColors:true,transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,toneMapped:false})}])),
    discM:HERO3D.toon('n','#3a2f4c',0),rimM:TIER_COLOR.map(c=>flat(c)),rimDim:TIER_COLOR.map(c=>flat(c,.35)),teamM:{A:flat('#5fe0a0'),B:flat('#ff6a5c')}};
  // one board group per arena, built the first time it is needed; lights are re-tinted to match
  const boards={},lit=scene.children.filter(o=>o.isLight),slots=Array.from({length:BENCH},(_,i)=>wx(benchX(i)));
  function setBoard(k){
    if(!boards[k])boards[k]=buildArena(k,T,Math.min(8,r.capabilities.getMaxAnisotropy()),slots,wz(BENCH_ROW));
    for(const n in boards){if(n!==k&&boards[n]){scene.remove(boards[n]);boards[n].traverse(o=>{if(o.isMesh){o.geometry.dispose();if(o.material.map){o.material.map.dispose();o.material.dispose();}}});delete boards[n];}}
    scene.add(boards[k]);G3.board=k;const L=ARENAS[k].light;const c=h=>new T.Color(h);lit[0].color=c(L[3]);lit[0].groundColor=c(L[4]);lit[1].color=c(L[0]);lit[2].color=c(L[1]);lit[3].color=c(L[2]);
  }
  const cam=new T.PerspectiveCamera(27,1,.5,60),pCam=new T.PerspectiveCamera(22,1,.1,30);
  return {T,r,scene,pScene,cam,pCam,ped,setBoard,board:null,units:new Map(),pc:new Map(),v:new T.Vector3(),ray:new T.Raycaster(),plane:new T.Plane(new T.Vector3(0,1,0),0)};
}
// aura colour follows the hero's mythology
const AURA={greek:'#ffd24a',norse:'#6fc4ff',egypt:'#ff9a3a',east:'#ff5a6a',celt:'#5aea8a'};
function sigilGeo(T){ // spinning star seal drawn on the floor under a 3-star
  const s=new T.Shape(),n=8;for(let i=0;i<=n*2;i++){const a=i*Math.PI/n,r=i%2?.47:.66;s[i?'lineTo':'moveTo'](Math.sin(a)*r,Math.cos(a)*r);}
  const h=new T.Path();for(let i=0;i<=n*2;i++){const a=-i*Math.PI/n,r=i%2?.445:.6;h[i?'lineTo':'moveTo'](Math.sin(a)*r,Math.cos(a)*r);}s.holes.push(h);
  return new T.ShapeGeometry(s).rotateX(-Math.PI/2);
}
function beamGeo(T){ // light curtain: bright at the floor, black (=invisible, additive) at the top
  const g=new T.CylinderGeometry(.53,.47,.7,36,1,true).translate(0,.37,0),p=g.attributes.position,c=[];for(let i=0;i<p.count;i++){const k=p.getY(i)<.4?.16:0;c.push(k,k,k);}
  g.setAttribute('color',new T.Float32BufferAttribute(c,3));return g;
}
// figures lean back toward the high camera so their faces show, like cut-outs on a stand
const EL=51*Math.PI/180,LEAN=.27,LEAN_H=Math.cos(LEAN)+Math.sin(LEAN)*Math.tan(EL);
function fitCamera(){ // back the camera off until board, bench and the tallest heads all fit
  const {cam,T}=G3,el=EL;cam.aspect=GLW/GLH;cam.updateProjectionMatrix();
  const pts=[];for(const x of [-4.02,4.02])for(const [y,z] of [[0,4.5],[1.8,-4.0],[0,-4.5]])pts.push([x,y,z]);for(const x of [-3.75,3.75])pts.push([x,-.3,wz(BENCH_ROW)+.55]);
  let d=9,tz=.6;const v=new T.Vector3();
  for(let k=0;k<160;k++){
    cam.position.set(0,Math.sin(el)*d,tz+Math.cos(el)*d);cam.lookAt(0,0,tz);cam.updateMatrixWorld();
    let mx=0,lo=9,hi=-9;for(const p of pts){v.set(...p).project(cam);mx=Math.max(mx,Math.abs(v.x));lo=Math.min(lo,v.y);hi=Math.max(hi,v.y);}
    tz-=(lo+hi)/2*2.2;if(mx<.985&&hi-lo<1.95&&Math.abs(lo+hi)<.02)break;if(mx>=.985||hi-lo>=1.95)d+=.12;
  }
}
function resizeStage(){
  const land=wideMQ.matches;if(land)stage.style.height='';
  const w=Math.max(land?160:260,stage.clientWidth),h=land?Math.max(140,stage.clientHeight):Math.round(w<520?w*.96:Math.min(w*.82,Math.max(400,innerHeight-304)));
  DPR=low?1:Math.min(2,window.devicePixelRatio||1);GLW=w;GLH=h;cv.width=w*DPR;cv.height=h*DPR;if(!land)stage.style.height=h+'px';ctx.setTransform(DPR,0,0,DPR,0,0);
  if(G3){G3.r.setPixelRatio(DPR);G3.r.setSize(w,h,false);fitCamera();}
}
const flatC=()=>GLH/9.9;
function proj(x,y,h=0){
  if(!G3){const c=flatC();return [GLW/2+(x-(COLS-1)/2)*c,(y+.5+.15)*c-h*c*.3];}
  const v=G3.v.set(wx(x),h,wz(y)).project(G3.cam);return [(v.x+1)/2*GLW,(1-v.y)/2*GLH];
}
function unproj(px,py){
  if(!G3){const c=flatC();return {x:(px-GLW/2)/c+(COLS-1)/2,y:py/c-.65};}
  G3.ray.setFromCamera({x:px/GLW*2-1,y:1-py/GLH*2},G3.cam);const p=G3.ray.ray.intersectPlane(G3.plane,G3.v);
  return p?{x:p.x+(COLS-1)/2,y:p.z+(ROWS-1)/2}:{x:-9,y:-9};
}
const cellW=(x,y)=>proj(x+.5,y)[0]-proj(x-.5,y)[0];
const heroH=(id,star=1)=>G3?Math.min(UNIT[id].boss?1.9:1.72,HERO3D.getRig(id,star).box.max.y*HERO3D.getRig(id).size)*sizeOf(id,star)*LEAN_H+.1:.9;
const starScale=s=>[.82,.93,1.08][s-1]||.84,sizeOf=(id,star)=>UNIT[id].boss?BOSS_SCALE:starScale(star);

// ───────── keep one 3D figure per visible unit
function figure(key,id,star,variant){
  let f=G3.units.get(key);if(f&&(f.id!==id||f.star!==star||f.variant!==variant)){G3.scene.remove(f.g);f=null;}
  if(!f){
    const {T,ped}=G3,I=HERO3D.create(id,star,variant),g=new T.Group(),lean=new T.Group(),t=UNIT[id].cost,dim=variant==='dim',A=ped.aura[UNIT[id].o];lean.rotation.x=-LEAN;lean.position.y=.07;lean.add(I.root);
    const disc=new T.Mesh(ped.disc,ped.discM),rim=new T.Mesh(ped.rim,variant==='dim'?ped.rimDim[t]:ped.rimM[t]),team=new T.Mesh(ped.team,ped.teamM.A);
    disc.castShadow=disc.receiveShadow=true;g.add(lean,disc,rim,team);
    let spin=null;
    if(star>1){ // 2: silver step with studs · 3: gold octagon, spinning seal, light curtain
      const up=star>2?.07:.05,base=new T.Mesh(star>2?ped.step3:ped.step2,star>2?ped.gold:ped.silver);base.castShadow=base.receiveShadow=true;g.add(base);
      disc.position.y=rim.position.y=up;lean.position.y=.07+up;team.scale.setScalar(star>2?1.2:1.09);
      for(let i=0;i<(star>2?8:4);i++){const a=i*Math.PI/(star>2?4:2)+Math.PI/8,m=new T.Mesh(star>2?ped.gem:ped.stud,dim?A.dim:star>2?A.solid:ped.silver);m.position.set(Math.sin(a)*.44,up+.02,Math.cos(a)*.44);g.add(m);}
      if(star>2&&!dim){spin=new T.Mesh(ped.sigil,A.sig);spin.position.y=.014;const beam=new T.Mesh(ped.beam,A.beam);beam.position.y=up;g.add(spin,beam);}
    }G3.scene.add(g);
    f={id,star,variant,I,g,team,spin,yaw:null,x:null,y:null};G3.units.set(key,f);
  }
  f.seen=true;return f;
}
function place(f,x,y,yaw,dt,o={}){
  const k=f.x==null?1:1-Math.exp(-dt*(o.follow||22));
  if(f.x==null){f.x=x;f.y=y;f.yaw=o.yaw0!=null?o.yaw0:yaw;}
  f.x+=(x-f.x)*k;f.y+=(y-f.y)*k;let d=yaw-f.yaw;d=Math.atan2(Math.sin(d),Math.cos(d));f.yaw+=d*(1-Math.exp(-dt*11));
  if(f.spin)f.spin.rotation.y+=dt*.8;f.g.position.set(wx(f.x),o.lift||0,wz(f.y));f.I.root.rotation.y=f.yaw;f.g.scale.setScalar(o.scale||1);
  f.team.visible=!!o.team;if(o.team)f.team.material=G3.ped.teamM[o.team];
}
const PREP_YAW={A:.5,B:-.3};
function sync3D(now,dt){
  const me=onView();
  const t=now/1000;for(const f of G3.units.values())f.seen=false;
  if(battle&&phase!=='prep'){
    for(const u of battle.units){
      if(!u.alive){u.deadT=(u.deadT||0)+dt*speed;if(u.deadT>.75)continue;}
      const f=figure('b'+u.uid,u.def.id,u.star,u.clone?'clone':'n'),[x,y]=unitPos(u);
      const sd=sideOf(battle,u),fl=battle.flip?-1:1;let yaw=sd==='A'?Math.PI:0;
      if(u.mv>0&&(u.x!==u.ox||u.y!==u.oy))yaw=Math.atan2(fl*(u.x-u.ox),fl*(u.y-u.oy));else if(u.target&&(u.target.x!==u.x||u.target.y!==u.y))yaw=Math.atan2(fl*(u.target.x-u.x),fl*(u.target.y-u.y));
      const won=battle.over&&u.alive&&battle.winner===u.team;if(won)yaw=.0;
      const dead=u.alive?0:Math.min(1,u.deadT/.75);
      place(f,x,y,yaw,dt*speed,{team:u.alive?sd:null,scale:(u.clone?.72:sizeOf(u.def.id,u.star))*(1-dead*dead),lift:-dead*dead*.3,yaw0:PREP_YAW[sd]});
      f.I.root.rotation.x=-dead*1.3;
      const tick=k=>{if(u[k]>0)u[k]=Math.max(0,u[k]-dt*speed);return u[k]||0;},a=tick('atkT'),c=tick('castT'),h=tick('hitT');
      HERO3D.pose(f.I,{t,walk:u.mv>0&&!battle.over?1:0,atk:a>0?1-a/.36:-1,cast:c>0?1-c/.7:-1,hit:h/.16,stun:u.alive&&u.stun>0,win:won});
    }
  }else{
    const opp=myPair&&myPair[1];
    if(opp)for(let y=HALF;y<ROWS;y++)for(let x=0;x<COLS;x++){const it=opp.board[y][x];if(!it)continue;const f=figure('o'+it.uid,it.id,it.star,UNIT[it.id].boss?undefined:'dim');place(f,COLS-1-x,ROWS-1-y,PREP_YAW.B,dt,{scale:sizeOf(it.id,it.star)});HERO3D.pose(f.I,{t:t*.5});}
    for(let y=HALF;y<ROWS;y++)for(let x=0;x<COLS;x++){const it=me.board[y][x];if(it&&!(drag&&drag.moved&&drag.inst===it)){const f=figure('i'+it.uid,it.id,it.star,'n');place(f,x,y,PREP_YAW.A,dt,{team:'A',scale:starScale(it.star)});HERO3D.pose(f.I,{t});}}
  }
  me.bench.forEach((it,i)=>{if(it&&!(drag&&drag.moved&&drag.inst===it)){const f=figure('i'+it.uid,it.id,it.star,'n');place(f,benchX(i),BENCH_ROW,.12,dt,{scale:.8*starScale(it.star)});HERO3D.pose(f.I,{t});}});
  if(drag&&drag.moved){const f=figure('i'+drag.inst.uid,drag.inst.id,drag.inst.star,'n'),p=dragPos();place(f,p.x,p.y,.25,dt,{follow:40,lift:.3,scale:starScale(drag.inst.star)});HERO3D.pose(f.I,{t,walk:.7});}
  for(const [k,f] of G3.units)if(!f.seen){G3.scene.remove(f.g);G3.units.delete(k);}
}
const FULL=(G,w,h)=>{G.r.setScissorTest(false);G.r.setViewport(0,0,w,h);};

// ───────── portraits: draw one figure in a corner of the GL canvas, then copy it into a 2D canvas
function portrait(id,out,o={}){
  if(!G3)return;const {r,pScene,pCam,pc}=G3,st=o.star||1,R=HERO3D.getRig(id,st),pk=id+st;let I=pc.get(pk);if(!I)pc.set(pk,I=HERO3D.create(id,st));
  const ar=out.width/out.height,w=Math.min(GLW,out.width/DPR),h=Math.min(GLH,w/ar),ww=h*ar;
  I.root.rotation.y=o.yaw==null?.38:o.yaw;const seed=I.seed;if(o.still)I.seed=0;HERO3D.pose(I,{t:o.t||.3,atk:o.atk==null?-1:o.atk,cast:o.cast==null?-1:o.cast});I.seed=seed;
  pScene.add(I.root);pCam.aspect=ar;pCam.updateProjectionMatrix();
  const top=R.box.max.y*R.size,half=o.bust?R.headR*R.size:Math.max(top*.6,(st>2?.78:.64)/Math.min(1,ar)),cy=o.bust?(R.headC[1]+.02)*R.size:top*.5,cx=0,D=half/Math.tan(11*Math.PI/180);
  pCam.position.set(cx,cy+D*(o.bust?.1:.2),D);pCam.lookAt(cx,cy,o.bust?R.headC[2]*.6:0);
  r.setScissorTest(true);r.setViewport(0,0,ww,h);r.setScissor(0,0,ww,h);r.clear();const sm=r.shadowMap.enabled;r.shadowMap.autoUpdate=false;HERO3D.view.value=h;r.render(pScene,pCam);r.shadowMap.autoUpdate=true;r.shadowMap.enabled=sm;
  pScene.remove(I.root);FULL(G3,GLW,GLH);
  const g=out.getContext('2d'),sw=Math.round(ww*DPR),sh=Math.round(h*DPR);g.clearRect(0,0,out.width,out.height);g.drawImage(glCv,0,glCv.height-sh,sw,sh,0,0,out.width,out.height);
}
const THUMB={};
function makeThumbs(){if(!G3)return;const c=document.createElement('canvas');for(const d of [...UNITS,...BOSSES]){c.width=216;c.height=150;portrait(d.id,c,{bust:true,still:true});THUMB[d.id]=c.toDataURL('image/png');}}
// picture of a hero for HTML: model bust, or the emoji when there is no WebGL
const pic=(d,cls='em')=>THUMB[d.id]?`<img class="${cls} pt" src="${THUMB[d.id]}" alt="" draggable="false">`:`<span class="${cls}">${d.e}</span>`;
let infoHero=null,infoStar=1,dexStar=1; // hero turning in the info card
let dexSel='zeus',dexYaw=.4,dexSpin=true,dexAct=null;

// ───────────────────────── 2D overlay: bars, numbers, skill names, effects
const uiK=()=>Math.max(.68,Math.min(1.1,GLW/600));
function roundRect(x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}
const poly=pts=>{ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();};
const cellPoly=(x,y,s=.47,h=0)=>poly([[x-s,y-s],[x+s,y-s],[x+s,y+s],[x-s,y+s]].map(p=>proj(p[0],p[1],h)));
function text(s,x,y,size,color,o={}){const k=uiK();ctx.font=`${o.w||400} ${Math.round(size*k)}px ${o.f||'Jua,"IBM Plex Sans KR",sans-serif'}`;ctx.textAlign=o.a||'center';ctx.textBaseline=o.b||'middle';if(o.s!==0){ctx.lineWidth=3.2*k;ctx.lineJoin='round';ctx.strokeStyle='rgba(43,32,54,.9)';ctx.strokeText(s,x,y);}ctx.fillStyle=color;ctx.fillText(s,x,y);}
function drawStars(x,y,star,cw,alpha=1){const [px,py]=proj(x,y+.44,0);ctx.globalAlpha=alpha;text('★'.repeat(star),px,py,star===1?10:12,star===3?'#ffd84a':star===2?'#eef3ff':'#d9995a');ctx.globalAlpha=1;}
function drawBars(u){
  const [x,y]=unitPos(u),k=uiK(),[px,py]=proj(x,y,heroH(u.def.id,u.star)*(u.clone?.75:1)+.06),bw=Math.max(26,cellW(x,y)*(u.def.boss?2:.74)),bx=px-bw/2,by=Math.max(17*k,py-7*k),h1=Math.max(4,(u.def.boss?9:5.5)*k),h2=Math.max(2,(u.def.boss?4:2.6)*k);
  ctx.fillStyle='rgba(8,10,20,.88)';roundRect(bx-1.5,by-1.5,bw+3,h1+h2+4,2.5);ctx.fill();
  const tot=Math.max(u.maxHp,u.hp+u.shield),hw=bw*Math.max(0,u.hp)/tot;
  ctx.fillStyle=sideOf(battle,u)==='A'?'#5fd693':'#f0665a';ctx.fillRect(bx,by,hw,h1);
  if(u.shield>0){ctx.fillStyle='#f4f4f4';ctx.fillRect(bx+hw,by,bw*u.shield/tot,h1);}
  if(isFinite(u.maxMana)){ctx.fillStyle='#62a8ff';ctx.fillRect(bx,by+h1+1,bw*Math.min(1,u.mana/u.maxMana),h2);}
  if(u.def.boss)text(u.def.name,px,by-10*k,17,'#ffd9c9');
  if(!u.clone&&u.star>1)text('★'.repeat(u.star),px,by-6*k,10,u.star===3?'#ffd84a':'#eef3ff');
  if(u.stun>0){const a=performance.now()/260;for(let i=0;i<3;i++){const b=a+i*2.09;text('✦',px+Math.cos(b)*bw*.36,py+9*k+Math.sin(b)*4*k,11,'#ffe27a');}}
  // small marks beside the bar: frost, fire, and a golden shell while nothing can hurt the unit
  let mx=bx-7*k;const mark=(c,fn)=>{ctx.save();ctx.lineJoin=ctx.lineCap='round';for(const [w,q] of [[4.6*k,'rgba(43,32,54,.9)'],[1.9*k,c]]){ctx.strokeStyle=ctx.fillStyle=q;ctx.lineWidth=w;fn(mx,by+3*k);}ctx.restore();mx-=12*k;};
  if(u.slow>0)mark('#aee8ff',(x,y)=>{ctx.beginPath();for(let i=0;i<3;i++){const a=i*Math.PI/3+.52,c=Math.cos(a)*4.6*k,d=Math.sin(a)*4.6*k;ctx.moveTo(x-c,y-d);ctx.lineTo(x+c,y+d);}ctx.stroke();});
  if(u.burns)mark('#ff9a2a',(x,y)=>{ctx.beginPath();ctx.moveTo(x,y-5.4*k);ctx.quadraticCurveTo(x+5.4*k,y+.5*k,x,y+4.6*k);ctx.quadraticCurveTo(x-5.4*k,y+.5*k,x,y-5.4*k);ctx.stroke();ctx.fill();});
  if(u.inv>0){const [ax,ay]=proj(x,y,.55),r=cellW(x,y);ctx.save();ctx.globalAlpha=.55+.3*Math.sin(performance.now()/90);ctx.strokeStyle='#ffe48a';ctx.lineWidth=3*k;ctx.shadowColor='#ffd23a';ctx.shadowBlur=12;ctx.beginPath();ctx.ellipse(ax,ay,r*.46,r*.62,0,0,7);ctx.stroke();ctx.restore();}
}
function drawFx(b){
  const k=uiK();
  for(const f of b.fx){
    const p=f.t/f.dur;ctx.save();
    if(f.type==='num'){const [x,y]=proj(f.x,f.y,f.h);ctx.globalAlpha=Math.min(1,(1-p)*2);text(f.txt,x+f.dx*k,y-(1-(1-p)*(1-p))*26*k,(f.big?17:13)*(p<.12?1.25:1),f.col);}
    else if(f.type==='label'){const [x,y]=proj(f.x,f.y,f.h);ctx.font=`400 ${Math.round(15*k)}px Jua,sans-serif`;const w=ctx.measureText(f.txt).width+14*k,h=21*k,yy=y-16*k-p*6*k;ctx.globalAlpha=Math.min(1,(1-p)*2.5);
      ctx.fillStyle=f.team==='A'?'rgba(18,34,40,.92)':'rgba(48,18,26,.92)';roundRect(x-w/2,yy-h/2,w,h,5);ctx.fill();text(f.txt,x,yy+1,15,f.team==='A'?'#ffe08a':'#ffb9a8',{f:'Jua,sans-serif',s:0});}
    else{ctx.globalCompositeOperation='lighter';ctx.lineCap='round';
      if(f.type==='shot'){const at=q=>proj(f.x1+(f.x2-f.x1)*q,f.y1+(f.y2-f.y1)*q,.75+Math.sin(q*Math.PI)*.35),[x,y]=at(p),[x0,y0]=at(Math.max(0,p-.22));ctx.strokeStyle=f.col;ctx.lineWidth=4*k;ctx.shadowColor=f.col;ctx.shadowBlur=12;ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x,y);ctx.stroke();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x,y,3.6*k,0,7);ctx.fill();}
      else if(f.type==='beam'){const A=proj(f.x1,f.y1,.8),B=proj(f.x2,f.y2,.65);ctx.globalAlpha=1-p;for(const [w,c] of [[f.w*3*k,f.col],[f.w*k,'#ffffff']]){ctx.strokeStyle=c;ctx.lineWidth=w*(1-p*.5);ctx.shadowColor=f.col;ctx.shadowBlur=16;ctx.beginPath();ctx.moveTo(...A);ctx.lineTo(...B);ctx.stroke();}
        for(let i=0;i<7;i++){const a=i*.9+f.x2,r=p*cellW(f.x2,f.y2)*.55;ctx.fillStyle=f.col;ctx.beginPath();ctx.arc(B[0]+Math.cos(a)*r,B[1]+Math.sin(a)*r*.8,3*k*(1-p),0,7);ctx.fill();}}
      else if(f.type==='ring'){const r=f.r*(.35+.65*(1-(1-p)*(1-p))),pts=[];for(let i=0;i<40;i++){const a=i*Math.PI/20;pts.push(proj(f.x+Math.cos(a)*r,f.y+Math.sin(a)*r,.05));}poly(pts);ctx.globalAlpha=(1-p)*.28;ctx.fillStyle=f.col;ctx.fill();ctx.globalAlpha=1-p;ctx.strokeStyle=f.col;ctx.lineWidth=4*k;ctx.shadowColor=f.col;ctx.shadowBlur=14;ctx.stroke();}
      else if(f.type==='bolt'){const B=proj(f.x,f.y,.1),A=proj(f.x,f.y,4.2);ctx.globalAlpha=1-p;for(const [w,c] of [[9*k,'#ffd84a'],[3*k,'#fffdf0']]){ctx.strokeStyle=c;ctx.lineWidth=w;ctx.shadowColor='#ffe066';ctx.shadowBlur=20;ctx.beginPath();ctx.moveTo(...A);for(let i=1;i<7;i++){const q=i/7,j=Math.sin(i*12.9+f.x*5+Math.floor(f.t*24)*3)*13*k;ctx.lineTo(A[0]+(B[0]-A[0])*q+j,A[1]+(B[1]-A[1])*q);}ctx.lineTo(...B);ctx.stroke();}}
    }
    ctx.restore();
  }
}
function drawStarUp(){
  const now=performance.now();
  for(let i=starUp.length-1;i>=0;i--){const e=starUp[i],p=(now-e.t)/1100;if(p>=1){starUp.splice(i,1);continue;}
    const s=slotsOf(human).find(s=>s.inst.uid===e.uid);if(!s||s.where==='limbo')continue;const q=slotPos(s),k=uiK(),c=AURA[e.o],w=cellW(q.x,q.y),[x,y]=proj(q.x,q.y),[,yt]=proj(q.x,q.y,2.6),n=e.star>2?16:10;
    ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=(1-p)*(e.star>2?.75:.45);const g=ctx.createLinearGradient(0,y,0,yt);g.addColorStop(0,c);g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;const hw=w*.42*(1-p*.6);ctx.fillRect(x-hw,yt,hw*2,y-yt);
    ctx.globalAlpha=1-p;ctx.fillStyle='#fff6d0';ctx.shadowColor=c;ctx.shadowBlur=12;for(let j=0;j<n;j++){const a=j*Math.PI*2/n,r=w*(.25+.75*(1-(1-p)*(1-p)));ctx.beginPath();ctx.arc(x+Math.cos(a)*r,y-w*.35+Math.sin(a)*r*.75-p*18*k,(e.star>2?3.6:2.6)*k*(1-p*.6),0,7);ctx.fill();}
    ctx.restore();ctx.globalAlpha=Math.min(1,(1-p)*2.5);text('★'.repeat(e.star),x,yt+w*.5-p*16*k,e.star>2?24:19,e.star>2?'#ffd84a':'#eef3ff');ctx.globalAlpha=1;}
}
function flatToken(x,y,d,star,o={}){const [px,py]=proj(x,y),r=flatC()*(o.small?.32:.38);ctx.save();ctx.globalAlpha=o.alpha==null?1:o.alpha;ctx.beginPath();ctx.arc(px,py,r,0,7);ctx.fillStyle=o.team==='B'?'#3a2030':'#16223c';ctx.fill();ctx.lineWidth=3;ctx.strokeStyle=TIER_COLOR[d.cost];ctx.stroke();ctx.font=`${Math.round(r*1.15)}px ${EMOJI_FONT}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(d.e,px,py+1);ctx.restore();}
function flatScene(){
  const me=onView();
  const c=flatC();for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){const [px,py]=proj(x,y);ctx.fillStyle=y>=HALF?((x+y)%2?'#41568a':'#374b7a'):((x+y)%2?'#5b3f60':'#4e3653');ctx.fillRect(px-c/2,py-c/2,c-1,c-1);}
  for(let i=0;i<BENCH;i++){const [px,py]=proj(benchX(i),BENCH_ROW);ctx.fillStyle='#2e3f66';ctx.beginPath();ctx.arc(px,py,c*.38,0,7);ctx.fill();}
  if(battle&&phase!=='prep')for(const u of battle.units){if(u.alive){const [x,y]=unitPos(u);flatToken(x,y,u.def,u.star,{team:sideOf(battle,u),alpha:u.clone?.7:1});}}
  else{const opp=myPair&&myPair[1];for(let y=HALF;y<ROWS;y++)for(let x=0;x<COLS;x++){const o=opp&&opp.board[y][x],h=me.board[y][x];if(o)flatToken(COLS-1-x,ROWS-1-y,UNIT[o.id],o.star,{team:'B',alpha:.45});if(h&&!(drag&&drag.moved&&drag.inst===h))flatToken(x,y,UNIT[h.id],h.star);}}
  me.bench.forEach((it,i)=>{if(it&&!(drag&&drag.moved&&drag.inst===it))flatToken(benchX(i),BENCH_ROW,UNIT[it.id],it.star,{small:true});});
  if(drag&&drag.moved){const p=dragPos();flatToken(p.x,p.y,UNIT[drag.inst.id],drag.inst.star,{alpha:.9});}
}
function draw(){
  const me=onView();
  ctx.clearRect(0,0,GLW,GLH);if(!G3)flatScene();const k=uiK();
  if(battle&&phase!=='prep'){
    const alive=battle.units.filter(u=>u.alive).sort((a,c)=>unitPos(a)[1]-unitPos(c)[1]);
    if(!battle.over||!battle.banner)for(const u of alive)drawBars(u);
    drawFx(battle);
    if(battle.over&&battle.banner){const [,y0]=proj(3,1.2);
      const q=calm?9:battle.endT-battle.banner.at,pop=backOut(q/.35),w=Math.min(GLW*.94,470*k),win=battle.winner===mineOf(battle),col=win?'#f7b92e':battle.winner?'#5d6b8c':'#8a7a66';
      ctx.save();ctx.translate(GLW/2,y0);ctx.scale(pop,pop);ctx.lineJoin='round';ctx.lineWidth=4*k;ctx.strokeStyle='#2b2036';
      for(const s of [-1,1]){ctx.fillStyle=win?'#d98e12':'#434f6b';ctx.beginPath();ctx.moveTo(s*w*.36,-22*k);ctx.lineTo(s*w*.5,-22*k);ctx.lineTo(s*w*.455,11*k);ctx.lineTo(s*w*.5,44*k);ctx.lineTo(s*w*.36,44*k);ctx.closePath();ctx.fill();ctx.stroke();}
      ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(-w*.41,-44*k);ctx.quadraticCurveTo(0,-54*k,w*.41,-44*k);ctx.lineTo(w*.41,30*k);ctx.quadraticCurveTo(0,20*k,-w*.41,30*k);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.lineWidth=10*k;ctx.font=`400 ${Math.round(46*k)}px Jua,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';const ty=(battle.banner.loss?-9:-19)*k;ctx.strokeText(battle.banner.t,0,ty);ctx.fillStyle='#fff';ctx.fillText(battle.banner.t,0,ty);
      ctx.fillStyle='#fff6e4';roundRect(-w*.33,20*k,w*.66,31*k,15*k);ctx.lineWidth=3*k;if(!battle.banner.loss){ctx.fill();ctx.stroke();text(battle.banner.s,0,36*k,16,'#2b2036',{s:0});}ctx.restore();if(battle.banner.loss)drawLoss(battle.banner.loss,GLW/2,y0,k,q-.25);}
  }else{
    const opp=myPair&&myPair[1];
    if(drag&&drag.moved){for(let y=HALF;y<ROWS;y++)for(let x=0;x<COLS;x++){cellPoly(x,y);ctx.strokeStyle='rgba(240,207,122,.28)';ctx.lineWidth=1;ctx.stroke();}
      const p=dragPos(),s=slotAtCell(p);if(s&&!(s.where==='board'&&s.y<HALF)){if(s.where==='board')cellPoly(s.x,s.y);else cellPoly(benchX(s.i),BENCH_ROW,.42);ctx.fillStyle='rgba(240,207,122,.3)';ctx.fill();ctx.strokeStyle='#ffe08a';ctx.lineWidth=2.5;ctx.stroke();}}
    if(opp)for(let y=HALF;y<ROWS;y++)for(let x=0;x<COLS;x++){const it=opp.board[y][x];if(it&&it.star>1)drawStars(COLS-1-x,ROWS-1-y,it.star,0,.7);}
    for(let y=HALF;y<ROWS;y++)for(let x=0;x<COLS;x++){const it=me.board[y][x];if(it&&!(drag&&drag.inst===it&&drag.moved))drawStars(x,y,it.star);}
  }
  me.bench.forEach((it,i)=>{if(it&&!(drag&&drag.moved&&drag.inst===it))drawStars(benchX(i),BENCH_ROW-.03,it.star);});
  drawStarUp();
}
const backOut=x=>{x=Math.max(0,Math.min(1,x))-1;return 1+2.7*x*x*x+1.7*x*x;};
const HEART=new Path2D(ICON.heart.match(/d="([^"]+)"/)[1]);
// health the player just lost: a big red number under the ribbon, then the health bar runs down to what is left
function drawLoss(l,x,y,k,q){
  if(q<=0)return;const pop=backOut(q/.3),run=1-Math.pow(1-Math.max(0,Math.min(1,(q-.35)/.6)),3),hp=l.from+(l.to-l.from)*run,s=`−${l.d}`;
  ctx.save();ctx.translate(x,y+88*k);ctx.save();ctx.scale(pop,pop);ctx.lineJoin='round';ctx.textAlign='left';ctx.textBaseline='middle';
  ctx.font=`400 ${Math.round(92*k)}px Jua,sans-serif`;const tw=ctx.measureText(s).width,hs=66*k,x0=-(tw+hs+10*k)/2;
  ctx.save();ctx.translate(x0,-hs*.54);ctx.scale(hs/24,hs/24);ctx.strokeStyle='#2b2036';ctx.lineWidth=14*k/(hs/24);ctx.stroke(HEART);ctx.strokeStyle='#fff';ctx.lineWidth=6*k/(hs/24);ctx.stroke(HEART);ctx.fillStyle='#e23a24';ctx.fill(HEART);ctx.restore();
  const tx=x0+hs+10*k;ctx.strokeStyle='#2b2036';ctx.lineWidth=20*k;ctx.strokeText(s,tx,4*k);ctx.strokeStyle='#fff';ctx.lineWidth=10*k;ctx.strokeText(s,tx,4*k);ctx.fillStyle='#e23a24';ctx.fillText(s,tx,4*k);ctx.restore();
  const w=270*k,h=30*k,top=58*k,r=h/2;ctx.globalAlpha=Math.min(1,q/.2);ctx.lineWidth=4*k;ctx.strokeStyle='#2b2036';ctx.fillStyle='#fff6e4';roundRect(-w/2,top,w,h,r);ctx.fill();
  ctx.save();ctx.clip();const at=v=>w*v/START_HP;ctx.fillStyle='#f3a093';ctx.fillRect(-w/2,top,at(l.from),h);ctx.fillStyle='#e23a24';ctx.fillRect(-w/2,top,at(hp),h);ctx.restore();ctx.stroke();
  text(`${l.late?'시간 초과 · ':''}체력 ${l.from} → ${l.to}`,0,top+h/2+1*k,19,'#fff',{s:5});ctx.restore();
}
function drawPortraits(now){
  if(!G3)return;const t=now/1000;
  if(!$('dexModal').hidden){const c=$('dexCv');if(!c.hidden){if(dexSpin)dexYaw+=.012;let a=-1,k=-1;if(dexAct){const e=(now-dexAct.t0)/dexAct.dur;if(e>=1)dexAct=null;else if(dexAct.k==='atk')a=e;else k=e;}portrait(dexSel,c,{star:UNIT[dexSel].boss?1:dexStar,yaw:dexYaw,t,atk:a,cast:k});}return;}
  
}
let lastT=performance.now(),acc=0,slow=0,low=0;
// steady 28-120 ms frames mean the GPU is struggling (longer gaps are just a throttled tab): first drop to 1x pixels and a small shadow map, then drop shadows
function watchSpeed(ms){
  if(!G3||low>1||ms>120)return;slow=ms>28?slow+1:Math.max(0,slow-2);if(slow<70)return;
  low++;slow=0;if(low>1){G3.scene.traverse(o=>{if(o.isLight)o.castShadow=false;});return;}
  resizeStage();G3.scene.traverse(o=>{if(o.isLight&&o.castShadow){o.shadow.mapSize.set(1024,1024);if(o.shadow.map){o.shadow.map.dispose();o.shadow.map=null;}}});
}
function frame(now){
  watchSpeed(now-lastT);
  const real=Math.max(0,(now-lastT)/1000),dt=Math.min(0.1,real);lastT=now;
  if(playing&&battle&&phase==='battle'){ // a battle waits while the title is open
    if(!battle.over){acc+=(net?Math.min(60,real):dt)*speed;while(acc>=STEP&&!battle.over){battle.visual=acc<1.5;stepBattle(battle,STEP);acc-=STEP;}battle.visual=true;}  // friends wait for each other, so a slow or hidden page catches up
    else{battle.endT+=dt;if(battle.endT>0.6&&!battle.resolved){battle.resolved=true;finishBattle();}}
  }else if(playing&&battle&&battle.over)battle.endT+=dt;
  if(playing&&battle){const k=dt*(phase==='battle'?speed:1);for(const f of battle.fx)f.t+=k;battle.fx=battle.fx.filter(f=>f.t<f.dur);}
  if(playing&&phase==='battle'&&(dmgT+=dt)>.4){dmgT=0;renderDamage();}
  if(!calm&&!low)drawAmbient(ambCv,arena,dt,now/1000);else if(ambCv.width>1)ambCv.width=1;
  if(!playing){if(G3&&!$('dexModal').hidden){drawPortraits(now);}requestAnimationFrame(frame);return;}
  if(battle&&phase==='battle'&&battle.t>=DUSK_T&&!battle.dusk){battle.dusk=true;SND.play('dusk');toast(`신들의 황혼! 모든 피해 ${DUSK_MUL}배`);}
  renderClock();
  if(G3){drawPortraits(now);sync3D(now,dt);FULL(G3,GLW,GLH);HERO3D.view.value=GLH;G3.r.render(G3.scene,G3.cam);}
  draw();requestAnimationFrame(frame);
}
const ambCv=$('amb'),calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const sizeAmb=()=>{ambCv.width=innerWidth;ambCv.height=innerHeight;};sizeAmb();
G3=init3D();resizeStage();makeThumbs();
glCv.hidden=!G3;
addEventListener('resize',()=>{sizeAmb();resizeStage();});
new ResizeObserver(()=>{if(stage.clientWidth&&(Math.abs(stage.clientWidth-GLW)>1||wideMQ.matches&&Math.abs(stage.clientHeight-GLH)>1))resizeStage();}).observe(stage);
document.fonts&&document.fonts.load('20px Jua','신들의 장기판').catch(()=>{});
human=newPlayer('당신',false);players=[human];showSky('greek');showTitle();
{ // the start button opens once the title art is in, or after four seconds
  const go=()=>{ready=true;paintStart();};
  Promise.race([Promise.all([...$('cast').querySelectorAll('img')].map(i=>i.complete?0:new Promise(r=>{i.addEventListener('load',r);i.addEventListener('error',r);}))),new Promise(r=>setTimeout(r,4000))]).then(go);
}
requestAnimationFrame(frame);
