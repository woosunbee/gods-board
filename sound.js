/* All sound is synthesised in the browser: short effects plus a quiet generated tune for each arena. */
const SND=(()=>{
let ac=null,master,sfxG,musG,rev,noiseB,key='greek',fight=false,timer=0,next=0,step=0,bar=0,mel=[];
let on=true,mus=true;try{on=localStorage.getItem('gods.sfx')!=='0';mus=localStorage.getItem('gods.music')!=='0';}catch(e){}
const last={};
function start(){
  if(ac){if(ac.state==='suspended')ac.resume().catch(()=>{});return;}
  const C=window.AudioContext||window.webkitAudioContext;if(!C)return;
  try{ac=new C();}catch(e){return;}
  const comp=ac.createDynamicsCompressor();comp.threshold.value=-16;comp.connect(ac.destination);
  master=ac.createGain();master.gain.value=.8;master.connect(comp);sfxG=ac.createGain();sfxG.gain.value=on?2:0;sfxG.connect(master);musG=ac.createGain();musG.gain.value=mus?.75:0;musG.connect(master);
  noiseB=ac.createBuffer(1,ac.sampleRate,ac.sampleRate);const d=noiseB.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
  const ir=ac.createBuffer(2,ac.sampleRate*1.8,ac.sampleRate);for(let c=0;c<2;c++){const x=ir.getChannelData(c);for(let i=0;i<x.length;i++)x[i]=(Math.random()*2-1)*Math.pow(1-i/x.length,3);}
  rev=ac.createConvolver();rev.buffer=ir;const rg=ac.createGain();rg.gain.value=.35;rev.connect(rg);rg.connect(musG);const rs=ac.createGain();rs.gain.value=.18;rev.connect(rs);
  next=ac.currentTime+.1;clearInterval(timer);timer=setInterval(tick,90);
}
function tone(f,t,dur,o={}){
  const os=ac.createOscillator(),g=ac.createGain();os.type=o.type||'sine';os.frequency.setValueAtTime(f,t);if(o.to)os.frequency.exponentialRampToValueAtTime(o.to,t+dur);
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(o.v||.2,t+(o.a||.006));g.gain.exponentialRampToValueAtTime(.0006,t+dur);
  let n=os;if(o.lp){const f2=ac.createBiquadFilter();f2.type='lowpass';f2.frequency.value=o.lp;os.connect(f2);n=f2;}
  n.connect(g);g.connect(o.out||sfxG);if(o.rev)g.connect(rev);os.start(t);os.stop(t+dur+.05);
}
function noise(t,dur,o={}){
  const s=ac.createBufferSource(),f=ac.createBiquadFilter(),g=ac.createGain();s.buffer=noiseB;s.loop=true;f.type=o.type||'bandpass';f.frequency.setValueAtTime(o.f||1200,t);if(o.to)f.frequency.exponentialRampToValueAtTime(o.to,t+dur);f.Q.value=o.q||.8;
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(o.v||.2,t+(o.a||.004));g.gain.exponentialRampToValueAtTime(.0006,t+dur);s.connect(f);f.connect(g);g.connect(o.out||sfxG);s.start(t,Math.random()*.8);s.stop(t+dur+.05);
}
const FX={
  click(t){tone(620,t,.07,{type:'triangle',v:.16,to:480});},
  buy(t){tone(988,t,.09,{type:'square',v:.06});tone(1319,t+.07,.22,{type:'square',v:.06});tone(2637,t+.07,.16,{v:.05});},
  sell(t){tone(880,t,.1,{type:'triangle',v:.16,to:560});noise(t+.05,.16,{f:5200,v:.07,q:3});},
  roll(t){for(let i=0;i<4;i++)noise(t+i*.045,.06,{f:1700+i*500,v:.13,q:2});tone(520,t+.16,.12,{type:'triangle',v:.1,to:700});},
  xp(t){[523,659,784].forEach((f,i)=>tone(f,t+i*.05,.16,{type:'triangle',v:.13}));},
  level(t){[523,659,784,1047].forEach((f,i)=>tone(f,t+i*.08,.4,{type:'triangle',v:.15}));},
  drop(t){tone(170,t,.12,{v:.32,to:90});noise(t,.05,{f:900,v:.12});},
  deny(t){tone(190,t,.14,{type:'square',v:.06});tone(150,t+.1,.18,{type:'square',v:.06});},
  hit(t){noise(t,.07,{f:1500+Math.random()*900,v:.13,to:500});tone(150,t,.07,{v:.12,to:80});},
  shot(t){noise(t,.13,{f:2600,to:900,v:.2,q:1.2});tone(740,t,.08,{type:'triangle',v:.05,to:380});},
  skill(t){tone(330,t,.4,{type:'sawtooth',v:.05,to:990,lp:2400});tone(660,t+.05,.5,{type:'triangle',v:.09,to:1320});noise(t,.4,{f:700,to:4200,v:.08,q:1.4});},
  bolt(t){noise(t,.5,{type:'lowpass',f:4200,to:200,v:.32});tone(90,t,.5,{v:.28,to:40});},
  die(t){tone(300,t,.3,{type:'triangle',v:.12,to:80});noise(t+.02,.22,{f:700,to:200,v:.08});},
  star2(t){[659,880,1109,1319].forEach((f,i)=>tone(f,t+i*.07,.45,{type:'triangle',v:.14}));noise(t+.2,.6,{f:7000,v:.05,q:3,a:.1});},
  star3(t){[392,523,659,784,1047,1319].forEach((f,i)=>{tone(f,t+i*.085,1.1,{type:'triangle',v:.14});tone(f*1.005,t+i*.085,1.1,{type:'sawtooth',v:.03,lp:2600});});tone(98,t,1.2,{v:.3,to:65});noise(t+.4,1.2,{f:6500,v:.07,q:2,a:.25});},
  fight(t){for(const [d,f] of [[0,120],[.16,120],[.32,170]]){tone(f,t+d,.28,{v:.42,to:f*.5});noise(t+d,.06,{f:500,v:.18});}tone(220,t+.32,.8,{type:'sawtooth',v:.07,lp:1500});tone(330,t+.32,.8,{type:'sawtooth',v:.06,lp:1500});},
  dusk(t){tone(82,t,2.4,{v:.4,a:.02,to:78});tone(164,t,2.0,{v:.14,to:160});tone(247,t,1.6,{v:.08});},
  win(t){[523,659,784,1047].forEach((f,i)=>tone(f,t+i*.11,i===3?.9:.3,{type:'square',v:.07}));[262,330,392,523].forEach((f,i)=>tone(f,t+i*.11,i===3?.9:.3,{type:'triangle',v:.14}));},
  lose(t){[392,370,330,262].forEach((f,i)=>tone(f,t+i*.17,.5,{type:'triangle',v:.13}));},
  crown(t){[523,523,523,698,880,1047].forEach((f,i)=>{const d=[0,.14,.28,.42,.62,.82][i];tone(f,t+d,i>4?1.6:.35,{type:'square',v:.07});tone(f/2,t+d,i>4?1.6:.35,{type:'triangle',v:.16});});},
};
const GAP={hit:.05,shot:.06,skill:.12,die:.06,bolt:.1};
function play(n){
  if(!ac||!on||ac.state!=='running'||document.hidden)return;const t=ac.currentTime;if(last[n]&&t-last[n]<(GAP[n]||.03))return;last[n]=t;FX[n](t+.005);
}
/* music: one scale, root and pluck colour per arena; the phrase is redrawn every eight bars */
const TUNE={greek:{r:293.7,s:[0,2,4,6,7,9,11],w:'triangle',bpm:84},east:{r:329.6,s:[0,2,4,7,9],w:'triangle',bpm:72},egypt:{r:293.7,s:[0,1,4,5,7,8,10],w:'sawtooth',bpm:88},celt:{r:293.7,s:[0,2,3,5,7,9,10],w:'triangle',bpm:96},norse:{r:220,s:[0,2,3,5,7,8,10],w:'sawtooth',bpm:76}};
const note=(T,d)=>{const n=T.s.length,o=Math.floor(d/n);return T.r*Math.pow(2,o+T.s[((d%n)+n)%n]/12);};
function phrase(){const m=[];let d=2+Math.random()*4|0;for(let i=0;i<32;i++){const strong=i%4===0;if(Math.random()<(strong?.85:i%2?.22:.5)){d+=[-2,-1,-1,1,1,2][Math.random()*6|0];d=Math.max(-1,Math.min(9,d));m[i]=d;}}m[28]=0;return m;}
function tick(){
  if(!ac||ac.state!=='running')return;const T=TUNE[key],dt=60/T.bpm/2*(fight?.86:1);if(next<ac.currentTime-.5)next=ac.currentTime+.05;
  while(next<ac.currentTime+.25){
    if(mus&&!document.hidden){
      const i=step%32;if(i===0&&(bar++%2===0||!mel.length))mel=phrase();
      if(mel[i]!=null){const f=note(T,mel[i]);tone(f,next,1.1,{type:T.w,v:T.w==='sawtooth'?.09:.2,lp:T.w==='sawtooth'?1500:2800,out:musG,rev:1});}
      if(i%8===0){const root=[0,-3,-2,0][(i/8)|0],f=note(T,root)/2;for(const q of [1,1.5])tone(f*q,next,dt*8.4,{type:'sine',v:.13,a:.5,out:musG,rev:1});}
      if(fight){if(i%4===0)tone(105,next,.22,{v:.5,to:48,out:musG});if(i%4===2)noise(next,.07,{f:2600,v:.13,out:musG});if(i%8===6)tone(140,next+dt/2,.16,{v:.3,to:70,out:musG});}
      else if(i%8===0)tone(98,next,.3,{v:.16,to:60,out:musG});
    }
    next+=dt;step++;
  }
}
const save=(k,v)=>{try{localStorage.setItem(k,v?'1':'0');}catch(e){}};
for(const ev of ['pointerdown','keydown'])addEventListener(ev,start,{capture:true});
document.addEventListener('visibilitychange',()=>{if(ac)document.hidden?ac.suspend():ac.resume();});
return {play,arena(k){key=k;mel=[];step=0;bar=0;},fight(v){fight=v;},get on(){return on;},get music(){return mus;},
  setOn(v){on=v;save('gods.sfx',v);if(ac)sfxG.gain.value=v?2:0;},setMusic(v){mus=v;save('gods.music',v);if(ac)musG.gain.setTargetAtTime(v?.75:0,ac.currentTime,.1);}};
})();
