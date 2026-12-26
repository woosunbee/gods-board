/* Battle maps. Each arena is a painted backdrop (img/bg_*.webp), a board drawn on canvas (tiles, carved motifs, border),
   3D props built with the hero model builder, its own light and drifting particles. Looks only: rules never change. */
const ARENA_ORDER=['greek','east','egypt','celt','norse'];
const ARENAS={
  greek:{name:'올림포스',sub:'구름 위의 신전',mine:['#e3cfa4','#c9b083'],foe:['#a9bbdf','#8fa3cc'],grout:'#75684f',frame:'#e6d9bb',trim:'#c8952f',ink:'#5c4520',wood:'#e2d3b0',slot:'#cdbf9f',
    light:['#fff3d6','#ffe3c2','#a9c8ff','#fff6e6','#a08c78'],edge:['#b7a98e','#7f9f55'],amb:'motes',beat:.92},
  norse:{name:'미드가르드',sub:'오로라가 흐르는 협만',mine:['#8d9db4','#7788a2'],foe:['#7f7ba6','#6b6793'],grout:'#39445a',frame:'#6b4a35',trim:'#9fd6e8',ink:'#dff6ff',wood:'#7a563d',slot:'#4d3527',
    light:['#dfeaff','#ffd9b8','#6ff0d0','#e6f0ff','#5a6a88'],edge:['#7d8ba0','#f0f7ff'],amb:'snow',beat:1.05},
  egypt:{name:'두아트의 사막',sub:'해가 지는 피라미드',mine:['#ecc98a','#dcb271'],foe:['#d99c72','#c5865e'],grout:'#8a5a30',frame:'#c98f45',trim:'#1f8f9e',ink:'#8a4a22',wood:'#d9a85c',slot:'#a8713a',
    light:['#ffe2ae','#ffc08a','#c79bff','#ffeccb','#a0603a'],edge:['#cf9a5c','#eec283'],amb:'sand',beat:.96},
  east:{name:'곤륜산',sub:'매화가 지는 선계',mine:['#b9d3b4','#a3c1a1'],foe:['#e0b9b4','#cfa39f'],grout:'#4d6650',frame:'#b23a2e',trim:'#f0c04a',ink:'#3f6a50',wood:'#a8362b',slot:'#6e1f1a',
    light:['#fff0dc','#ffd9d0','#b8e6ff','#fff3ea','#8a7a70'],edge:['#8d8f88','#86a86a'],amb:'petal',beat:.88},
  celt:{name:'티르 나 노그',sub:'반딧불이 깨어나는 숲',mine:['#8fae72','#7a9a60'],foe:['#8d7fa8','#796b95'],grout:'#33452f',frame:'#7d7a70',trim:'#7df0a4',ink:'#e2ffd8',wood:'#5f4a34',slot:'#33281d',
    light:['#fff2c8','#ffd8a0','#8affc8','#f2ffe0','#4a5a3c'],edge:['#77766c','#6f9f45'],amb:'fly',beat:1.0},
};
{
const TAU=Math.PI*2,rnd=s=>{let a=s*7919+13;return()=>{a=(a*16807)%2147483647;return a/2147483647;};};
const shade=(h,k)=>{const n=parseInt(h.slice(1),16),f=v=>Math.max(0,Math.min(255,Math.round(v*k)));return `rgb(${f(n>>16)},${f(n>>8&255)},${f(n&255)})`;};
/* carved motifs, drawn in a -1..1 box */
const MOTIF={
  greek(g){for(const s of [1,-1])for(let i=0;i<5;i++){const a=.5+i*.42;g.beginPath();g.ellipse(s*Math.sin(a)*.62,Math.cos(a)*.62,.2,.09,s*(-a+.4),0,TAU);g.stroke();}g.beginPath();g.arc(0,0,.62,.35,TAU-.35+Math.PI*0);g.stroke();},
  norse(g){for(let i=0;i<4;i++){g.save();g.rotate(i*Math.PI/4);g.beginPath();g.moveTo(0,-.8);g.lineTo(0,.8);for(const s of [1,-1]){g.moveTo(-.2,s*.8);g.lineTo(0,s*.6);g.lineTo(.2,s*.8);g.moveTo(-.16,s*.4);g.lineTo(.16,s*.4);}g.stroke();g.restore();}},
  egypt(g){g.beginPath();g.moveTo(-.75,-.05);g.quadraticCurveTo(0,-.6,.75,-.05);g.quadraticCurveTo(0,.4,-.75,-.05);g.stroke();g.beginPath();g.arc(0,-.07,.2,0,TAU);g.fill();g.beginPath();g.moveTo(-.1,.2);g.lineTo(-.18,.72);g.moveTo(.15,.18);g.quadraticCurveTo(.3,.7,.62,.56);g.quadraticCurveTo(.66,.36,.5,.42);g.moveTo(-.75,-.4);g.quadraticCurveTo(0,-.95,.75,-.4);g.stroke();},
  east(g){for(let i=0;i<5;i++){g.save();g.rotate(i*TAU/5);g.beginPath();g.ellipse(0,-.44,.25,.32,0,0,TAU);g.stroke();g.beginPath();g.moveTo(0,-.12);g.lineTo(0,-.34);g.stroke();g.restore();}g.beginPath();g.arc(0,0,.1,0,TAU);g.fill();},
  celt(g){for(let i=0;i<3;i++){g.save();g.rotate(i*TAU/3);g.beginPath();for(let t=0;t<=1;t+=.04){const r=.44*(1-t*.82),a=t*TAU*1.4-Math.PI/2;const x=Math.cos(a)*r,y=-.42+Math.sin(a)*r;t?g.lineTo(x,y):g.moveTo(x,y);}g.stroke();g.restore();}},
};
/* border ornaments, one repeat in a 0..1 square */
const BORDER={
  greek(g){g.beginPath();g.moveTo(0,.8);g.lineTo(.84,.8);g.lineTo(.84,.2);g.lineTo(.24,.2);g.lineTo(.24,.56);g.lineTo(.56,.56);g.lineTo(.56,.4);g.moveTo(.84,.8);g.lineTo(1,.8);g.stroke();},
  norse(g,i){const R=[[.3,.15,.3,.85,.3,.2,.68,.36,.3,.5,.68,.66],[.5,.15,.5,.85,.5,.15,.25,.4,.5,.15,.75,.4],[.3,.15,.3,.85,.7,.15,.7,.85,.3,.35,.7,.65],[.35,.15,.35,.85,.35,.2,.7,.45,.7,.45,.35,.6],[.25,.2,.75,.8,.75,.2,.25,.8]][i%5];g.beginPath();for(let k=0;k<R.length;k+=4){g.moveTo(R[k],R[k+1]);g.lineTo(R[k+2],R[k+3]);}g.stroke();},
  egypt(g,i){g.beginPath();if(i%3===0){g.moveTo(.2,.8);g.lineTo(.5,.2);g.lineTo(.8,.8);g.closePath();}else if(i%3===1){g.moveTo(.1,.5);for(let k=0;k<4;k++)g.lineTo(.2+k*.2,k%2?.62:.38);g.moveTo(.1,.72);for(let k=0;k<4;k++)g.lineTo(.2+k*.2,k%2?.84:.6);}else{g.arc(.5,.34,.16,0,TAU);g.moveTo(.5,.5);g.lineTo(.5,.86);g.moveTo(.26,.6);g.lineTo(.74,.6);}g.stroke();},
  east(g){g.beginPath();g.arc(.34,.6,.2,Math.PI*.2,Math.PI*1.7);g.arc(.62,.46,.22,Math.PI*1.05,Math.PI*2.2);g.moveTo(.06,.82);g.lineTo(.94,.82);g.stroke();},
  celt(g){g.beginPath();g.moveTo(0,.25);g.bezierCurveTo(.4,.25,.6,.75,1,.75);g.stroke();g.beginPath();g.moveTo(0,.75);g.bezierCurveTo(.4,.75,.6,.25,1,.25);g.stroke();g.beginPath();g.arc(.5,.5,.07,0,TAU);g.fill();},
};
const S=128;
function speck(g,x,y,w,h,r,n,dark,light){for(let i=0;i<n;i++){g.fillStyle=r()<.5?dark:light;g.globalAlpha=.05+r()*.1;const d=1+r()*4;g.beginPath();g.ellipse(x+r()*w,y+r()*h,d*1.6,d,r()*3,0,TAU);g.fill();}g.globalAlpha=1;}
function paintBoard(key){
  const A=ARENAS[key],r=rnd(key.length*31+key.charCodeAt(0)),c=document.createElement('canvas');c.width=8*S;c.height=9*S;const g=c.getContext('2d');
  g.fillStyle=A.frame;g.fillRect(0,0,c.width,c.height);speck(g,0,0,c.width,c.height,r,900,'#000','#fff');
  // border band
  g.strokeStyle=A.trim;g.fillStyle=A.trim;g.lineCap=g.lineJoin='round';
  g.lineWidth=5;g.strokeRect(8,8,c.width-16,c.height-16);g.strokeRect(S/2-7,S/2-7,7*S+14,8*S+14);
  const u=S*.31,rep=(len,fn)=>{const n=Math.round(len/(u*1.12));for(let i=0;i<n;i++)fn(i,len/n);};
  const orn=(x,y,rot,len)=>{g.save();g.translate(x,y);g.rotate(rot);rep(len,(i,st)=>{g.save();g.translate(i*st+(st-u)/2,0);g.scale(u,u);g.lineWidth=.1;BORDER[key](g,i);g.restore();});g.restore();};
  const o=(S/2-7-8-u)/2+9;orn(S/2,o,0,7*S);orn(7.5*S,c.height-o,Math.PI,7*S);orn(o,8.5*S,-Math.PI/2,8*S);orn(c.width-o,S/2,Math.PI/2,8*S);
  // tiles
  g.fillStyle=A.grout;g.fillRect(S/2,S/2,7*S,8*S);
  for(let y=0;y<8;y++)for(let x=0;x<7;x++){
    const pal=y>=4?A.mine:A.foe,base=pal[(x+y)%2],k=.95+r()*.1,px=S/2+x*S+3,py=S/2+y*S+3,w=S-6,rr=9;
    const path=()=>{g.beginPath();g.moveTo(px+rr,py);g.arcTo(px+w,py,px+w,py+w,rr);g.arcTo(px+w,py+w,px,py+w,rr);g.arcTo(px,py+w,px,py,rr);g.arcTo(px,py,px+w,py,rr);g.closePath();};
    g.save();path();g.clip();const gr=g.createLinearGradient(px,py,px+w,py+w);gr.addColorStop(0,shade(base,k*1.07));gr.addColorStop(1,shade(base,k*.93));g.fillStyle=gr;g.fillRect(px,py,w,w);
    speck(g,px,py,w,w,r,46,'#000','#fff');
    g.lineWidth=7;g.strokeStyle='rgba(255,255,255,.34)';g.beginPath();g.moveTo(px+2,py+w);g.lineTo(px+2,py+2);g.lineTo(px+w,py+2);g.stroke();
    g.strokeStyle='rgba(20,10,30,.24)';g.beginPath();g.moveTo(px+w-2,py);g.lineTo(px+w-2,py+w-2);g.lineTo(px,py+w-2);g.stroke();
    if((x+y)%2===0){for(const [dx,dy,col] of [[2,2.5,'rgba(255,255,255,.4)'],[0,0,A.ink]]){g.save();g.translate(px+w/2+dx,py+w/2+dy);g.scale(w*.31,w*.31);g.globalAlpha=.34;g.strokeStyle=g.fillStyle=col;g.lineWidth=.09;MOTIF[key](g);g.restore();}}
    if(r()<.3){g.globalAlpha=.32;g.strokeStyle=A.grout;g.lineWidth=2.4;g.beginPath();let cx=px+(r()<.5?0:w),cy=py+r()*w;g.moveTo(cx,cy);const dir=cx===px?1:-1;for(let i=0;i<4;i++){cx+=dir*(8+r()*14);cy+=(r()-.5)*26;g.lineTo(cx,cy);}g.stroke();g.globalAlpha=1;}
    if(key==='celt'&&r()<.45||key==='norse'&&r()<.35){ // moss / snow in the corners
      const bx=px+(r()<.5?0:w),by=py+(r()<.5?0:w);for(let i=0;i<9;i++){g.fillStyle=key==='celt'?(i%2?'#5f8f3c':'#79ab4b'):(i%2?'#eef6ff':'#d6e6f5');g.globalAlpha=.75;g.beginPath();g.arc(bx+(r()-.5)*44,by+(r()-.5)*44,6+r()*11,0,TAU);g.fill();}g.globalAlpha=1;}
    g.restore();
  }
  // front line between the two halves
  const my=S/2+4*S;g.fillStyle=A.trim;g.fillRect(S/2,my-5,7*S,10);g.fillStyle='rgba(255,255,255,.5)';g.fillRect(S/2,my-5,7*S,3);
  g.save();g.translate(4*S,my);g.fillStyle=A.trim;g.beginPath();g.arc(0,0,27,0,TAU);g.fill();g.lineWidth=4;g.strokeStyle='rgba(255,255,255,.75)';g.beginPath();g.arc(0,0,21,0,TAU);g.stroke();g.scale(16,16);g.strokeStyle=g.fillStyle='#fff';g.lineWidth=.15;MOTIF[key](g);g.restore();
  return c;
}
function paintBench(key,slots){
  const A=ARENAS[key],r=rnd(77),c=document.createElement('canvas');c.width=7.5*S;c.height=1.1*S;const g=c.getContext('2d');g.fillStyle=A.wood;g.fillRect(0,0,c.width,c.height);speck(g,0,0,c.width,c.height,r,240,'#000','#fff');
  if(key!=='greek'&&key!=='egypt')for(let i=0;i<26;i++){g.globalAlpha=.12;g.strokeStyle='#000';g.lineWidth=1.5;const y=r()*c.height;g.beginPath();g.moveTo(0,y);g.bezierCurveTo(300,y+r()*14-7,600,y+r()*14-7,960,y);g.stroke();}
  g.globalAlpha=1;g.strokeStyle=A.trim;g.lineWidth=5;g.strokeRect(6,6,c.width-12,c.height-12);
  for(const x of slots){const cx=(x+3.75)*S,cy=c.height/2;g.fillStyle=A.slot;g.beginPath();g.arc(cx,cy,49,0,TAU);g.fill();g.lineWidth=5;g.strokeStyle=A.trim;g.stroke();g.lineWidth=8;g.strokeStyle='rgba(0,0,0,.2)';g.beginPath();g.arc(cx,cy,42,Math.PI*.95,Math.PI*1.9);g.stroke();}
  return c;
}
/* props on the four corners and along the back edge. Front ones stay low so they never hide a unit. */
const {sph,cyl,cone,tor,box,lathe,tube}=(typeof HERO3D!=='undefined'&&HERO3D)?HERO3D.geo:{};
const PROPS={
  greek(a){for(const s of [1,-1]){
      a(box(.56,.12,.56,.03),'#fff8ea',[s*3.76,.06,-4.26]);for(let i=0;i<10;i++){const t=i*TAU/10;a(cyl(.045,.05,1.0,8),'#fbf2df',[s*3.76+Math.sin(t)*.15,.62,-4.26+Math.cos(t)*.15]);}a(cyl(.15,.16,1.0,16),'#e2d7c0',[s*3.76,.62,-4.26]);a(tor(.17,.05),'#fff8ea',[s*3.76,1.13,-4.26],[Math.PI/2,0,0]);a(box(.5,.1,.5,.03),'#fff8ea',[s*3.76,1.22,-4.26]);a(sph(.13),'#ffcf4a',[s*3.76,1.38,-4.26],0,'g');
      a(lathe([[0,.0],[.16,.02],[.07,.1],[.08,.2],[.2,.3],[.22,.36],[.18,.36]]),'#d9a232',[s*3.76,0,4.26],0,'g');a(sph(.13,1,.7,1),'#ff8a2a',[s*3.76,.38,4.26],0,'e');a(cone(.09,.3,10),'#ffe07a',[s*3.76,.54,4.26],0,'e');
      for(let i=0;i<7;i++)a(sph(.1+.03*(i%3)),i%2?'#6f9a48':'#8ab45a',[s*(4.12+.1*(i%2)),.1+.05*(i%3),-1.2+i*.15]);}},
  norse(a){for(const s of [1,-1]){
      a(cyl(.13,.17,1.25,10),['#4a3022','#8a6040'],[s*3.78,.62,-4.28]);a(tor(.16,.03),'#c9d8e6',[s*3.78,.4,-4.28],[Math.PI/2,0,0],'g');a(tor(.15,.03),'#c9d8e6',[s*3.78,1.0,-4.28],[Math.PI/2,0,0],'g');a(tube([[s*3.78,1.2,-4.28],[s*3.8,1.5,-4.2],[s*3.62,1.62,-4.0],[s*3.5,1.5,-3.92]],.12,.05),'#8a6040',[0,0,0]);a(sph(.13,1,.45,1),'#f2f8ff',[s*3.78,1.3,-4.3]);
      a(cyl(.3,.3,.05,20),'#a83a32',[s*3.78,.72,-4.06],[Math.PI/2,0,0]);a(tor(.3,.03),'#d8e2ee',[s*3.78,.72,-4.04],0,'g');a(sph(.08,1,1,.6),'#d8e2ee',[s*3.78,.72,-4.02],0,'g');
      a(box(.34,.5,.2,.06),['#5a6678','#8e9cb0'],[s*3.78,.24,4.26],[0,s*-.2,0]);a(box(.05,.26,.02,.005),'#7af4ff',[s*3.78,.26,4.37],[0,s*-.2,0],'e');a(box(.14,.045,.02,.005),'#7af4ff',[s*3.78,.32,4.37],[0,s*-.2,.6],'e');a(sph(.17,1,.35,.8),'#f2f8ff',[s*3.78,.5,4.26]);}},
  egypt(a){for(const s of [1,-1]){
      a(box(.5,.14,.5,.02),'#b97a3c',[s*3.78,.07,-4.28]);a(new HERO3D.T.CylinderGeometry(.13,.22,1.3,4).rotateY(Math.PI/4),['#d39a55','#f0c885'],[s*3.78,.78,-4.28]);a(new HERO3D.T.ConeGeometry(.185,.24,4).rotateY(Math.PI/4),'#ffcf3a',[s*3.78,1.54,-4.28],0,'g');for(let i=0;i<3;i++)a(box(.11,.05,.02,.004),'#1f8f9e',[s*3.78,.45+i*.26,-4.13+i*-.012]);
      a(new HERO3D.T.ConeGeometry(.34,.38,4).rotateY(Math.PI/4),['#c98b48','#f2cd8a'],[s*3.76,.19,4.26]);a(new HERO3D.T.ConeGeometry(.1,.115,4).rotateY(Math.PI/4),'#ffcf3a',[s*3.76,.345,4.26],0,'g');
      a(cyl(.045,.06,.75,8),['#7a5230','#a87a48'],[s*4.25,.3,-1.6],[0,0,s*-.12]);for(let i=0;i<7;i++){const t=i*TAU/7;a(tube([[s*4.3,.68,-1.6],[s*4.3+Math.sin(t)*.22,.76,-1.6+Math.cos(t)*.22],[s*4.3+Math.sin(t)*.42,.56,-1.6+Math.cos(t)*.42]],.045,.01,8,6),i%2?'#5f9a44':'#7cb356',[0,0,0]);}}},
  east(a){for(const s of [1,-1]){
      a(cyl(.1,.11,1.55,12),'#c93a2c',[s*3.78,.77,-4.28]);a(cyl(.15,.17,.16,12),'#5a5048',[s*3.78,.08,-4.28]);a(box(.8,.09,.2,.03),'#3f6a58',[s*3.78,1.6,-4.28]);a(box(.62,.08,.16,.02),'#c93a2c',[s*3.78,1.42,-4.28]);a(sph(.14,1,1.15,1),'#ff9a3a',[s*3.5,1.12,-4.2],0,'e');a(cyl(.07,.07,.05,10),'#f0c04a',[s*3.5,1.29,-4.2],0,'g');a(cyl(.07,.07,.05,10),'#f0c04a',[s*3.5,.96,-4.2],0,'g');
      a(cyl(.16,.2,.1,6),'#8f8c84',[s*3.76,.05,4.26]);a(cyl(.07,.08,.2,8),'#a8a59c',[s*3.76,.18,4.26]);a(box(.22,.16,.22,.02),'#b5b2a8',[s*3.76,.35,4.26]);a(box(.13,.1,.23,.01),'#ffcf6a',[s*3.76,.35,4.26],0,'e');a(box(.23,.1,.13,.01),'#ffcf6a',[s*3.76,.35,4.26],0,'e');a(cone(.24,.15,6),'#7f7c74',[s*3.76,.5,4.26]);
      a(tube([[s*4.2,-.05,-2.2],[s*4.28,.3,-2.1],[s*4.15,.62,-2.25],[s*4.3,.9,-2.1]],.06,.02),'#5a3a30',[0,0,0]);for(let i=0;i<13;i++)a(sph(.09+.03*(i%3)),i%3?'#ffb3c6':'#ff8fae',[s*(4.22+.2*Math.sin(i*2.4)),.75+.22*Math.cos(i*1.7),-2.15+.24*Math.cos(i*2.4)]);}},
  celt(a){for(const s of [1,-1]){
      a(box(.42,1.25,.26,.1),['#5c5a55','#a3a096'],[s*3.78,.58,-4.28],[0,s*.25,s*.05]);a(sph(.2,1.1,.4,.8),'#7fb04c',[s*3.8,1.2,-4.28]);a(tor(.09,.018),'#8affb0',[s*3.75,.72,-4.13],[0,s*.25,0],'e');a(tor(.05,.014),'#8affb0',[s*3.75,.72,-4.12],[0,s*.25,0],'e');
      a(box(.36,.42,.26,.08),['#5c5a55','#97948a'],[s*3.78,.17,4.28],[0,s*-.3,0]);a(sph(.17,1.1,.35,.9),'#7fb04c',[s*3.78,.38,4.28]);
      for(let i=0;i<4;i++){const z=-2.6+i*1.5,x=s*(4.14+.08*(i%2));a(cyl(.035,.045,.2,8),'#f0e6d0',[x,.05,z]);a(sph(.12,1,.62,1),i%2?'#e2574c':'#b77ff0',[x,.17,z]);a(sph(.02),'#fff6e0',[x+.04,.24,z+.05],0,'e');a(sph(.13,1.4,.6,1.2),'#6f9a44',[x+s*.05,0,z+.35]);}}},
};
HERO3D&&(window.buildArena=function(key,T,maxAniso,slots,benchZ){
  const A=ARENAS[key],g=new T.Group(),tex=c=>{const t=new T.CanvasTexture(c);t.encoding=T.sRGBEncoding;t.anisotropy=maxAniso;return t;};
  const R=new HERO3D.Rig(),add=(geo,c,p,r,m)=>R.add(geo,c,{j:'root',p,r:r||undefined,m:m||'m'});
  add(box(8.0,.42,9.0,.05),[shade2(A.frame,.45),shade2(A.frame,.85)],[0,-.22,0]);add(box(7.5,.3,1.1,.05),[shade2(A.wood,.4),shade2(A.wood,.85)],[0,-.24,benchZ]);
  const q=rnd(key.length+5),E=A.edge;
  for(const s of [1,-1])for(let i=0;i<11;i++){const z=-4.15+i*.83;add(box(.5+q()*.3,.34+q()*.16,.8+q()*.3,.1),[shade2(E[0],.6),i%3?E[1]:E[0]],[s*(4.02+q()*.12),-.27-q()*.05,z],[q()*.24-.12,q()*.5-.25,s*(-.1-q()*.16)]);}
  for(let i=0;i<10;i++)add(box(.8+q()*.2,.3+q()*.14,.5,.1),[shade2(E[0],.55),i%3?E[1]:E[0]],[-3.7+i*.83,-.3,-4.5-q()*.08],[0,q()*.4-.2,0]);
  PROPS[key](add);R.bake();const M=HERO3D.mats('n');
  for(const d of R.joints)for(const [m,geo] of d.geos){const me=new T.Mesh(geo,M[m]);me.receiveShadow=me.castShadow=m==='t';g.add(me);}
  const top=new T.Mesh(new T.PlaneGeometry(7.96,8.96).rotateX(-Math.PI/2),new T.MeshStandardMaterial({map:tex(paintBoard(key)),color:0xaeaaaa,roughness:.82,metalness:0,envMapIntensity:.35}));top.receiveShadow=true;top.position.y=-.006;g.add(top);
  const bench=new T.Mesh(new T.PlaneGeometry(7.46,1.06).rotateX(-Math.PI/2),new T.MeshStandardMaterial({map:tex(paintBench(key,slots)),color:0xaeaaaa,roughness:.8,metalness:0,envMapIntensity:.35}));bench.receiveShadow=true;bench.position.set(0,-.085,benchZ);g.add(bench);
  return g;
});
const shade2=(h,k)=>{const n=parseInt(h.slice(1),16),f=v=>Math.max(0,Math.min(255,Math.round(v*k))).toString(16).padStart(2,'0');return '#'+f(n>>16)+f(n>>8&255)+f(n&255);};

/* drifting particles behind the interface */
const amb={p:[],k:''};
window.drawAmbient=function(cv,key,dt,t){
  const kind=ARENAS[key].amb,W=cv.width,H=cv.height,g=cv.getContext('2d');g.clearRect(0,0,W,H);
  const n=Math.min(46,Math.round(W*H/24000));if(amb.k!==kind||amb.p.length!==n){amb.k=kind;amb.p=Array.from({length:n},()=>({x:Math.random()*W,y:Math.random()*H,s:.5+Math.random(),a:Math.random()*TAU}));}
  for(const p of amb.p){
    p.a+=dt*(kind==='petal'?1.6:.9);
    if(kind==='snow'){p.y+=dt*34*p.s;p.x+=Math.sin(p.a)*dt*16;}else if(kind==='petal'){p.y+=dt*30*p.s;p.x+=dt*26+Math.sin(p.a)*dt*22;}else if(kind==='sand'){p.x+=dt*70*p.s;p.y+=Math.sin(p.a*2)*dt*10;}else{p.y-=dt*(kind==='fly'?6:14)*p.s;p.x+=Math.sin(p.a)*dt*(kind==='fly'?22:9);}
    if(p.y>H+12)p.y=-12;if(p.y<-12)p.y=H+12;if(p.x>W+12)p.x=-12;if(p.x<-12)p.x=W+12;
    if(kind==='petal'){g.save();g.translate(p.x,p.y);g.rotate(p.a);g.globalAlpha=.85;g.fillStyle=p.s>1?'#ffc2d2':'#ff9db8';g.beginPath();g.ellipse(0,0,5.5*p.s,3.2*p.s*Math.abs(Math.cos(p.a*.7))+.8,0,0,TAU);g.fill();g.restore();}
    else if(kind==='sand'){g.globalAlpha=.4;g.fillStyle='#ffe3a8';g.fillRect(p.x,p.y,11*p.s,1.6);}
    else{const f=kind==='snow'?.9:.35+.5*Math.abs(Math.sin(p.a)),r=kind==='snow'?2.4*p.s:2.1*p.s;if(kind!=='snow'){g.globalAlpha=f*.25;g.fillStyle=kind==='fly'?'#d8ff7a':'#ffe9a0';g.beginPath();g.arc(p.x,p.y,r*4,0,TAU);g.fill();}g.globalAlpha=f;g.fillStyle=kind==='snow'?'#ffffff':kind==='fly'?'#f2ffb0':'#fff6d0';g.beginPath();g.arc(p.x,p.y,r,0,TAU);g.fill();}
  }
  g.globalAlpha=1;
};
}
