'use strict';
// 신들의 장기판 — procedural 3D figurines (three.js r128, no external assets).
// Model space: feet at y=0, facing +z, right hand at -x, a person is about 1.3 tall.
// Every part is written in absolute model coordinates; the builder re-bases it on its joint
// and merges parts per joint + material, so a hero costs roughly 10-20 draw calls.
const HERO3D=(()=>{
if(!window.THREE)return null;
const T=THREE,PI=Math.PI;
const V=a=>new T.Vector3(a[0],a[1],a[2]);
const colCache={};
const col=h=>colCache[h]||(colCache[h]=new T.Color(h).convertSRGBToLinear());

// ───────── geometry helpers
const sph=(r,x=1,y=1,z=1)=>new T.SphereGeometry(r,r<.05?8:r<.13?12:20,r<.05?6:r<.13?8:13).scale(x,y,z);
const ell=(x,y,z)=>new T.SphereGeometry(1,12,6).scale(x,y,z); // light ellipsoid for eyes and feathers
const cyl=(a,b,h,n=Math.max(a,b)<.03?7:Math.max(a,b)<.1?11:18)=>new T.CylinderGeometry(a,b,h,n);
const cone=(r,h,n=r<.05?7:12)=>new T.ConeGeometry(r,h,n);
const tor=(R,r,arc=PI*2,n=R<.06?14:R<.12?18:26)=>new T.TorusGeometry(R,r,r<.03?5:7,n,arc);
function lathe(pts,start=0,len=PI*2,n=24){ // always wound so that normals face outward (the ink hull needs it)
  const g=new T.LatheGeometry(pts.map(q=>new T.Vector2(q[0],q[1])),n,start,len),p=g.attributes.position,q=g.attributes.normal;let d=0;
  for(let i=0;i<p.count;i++)d+=q.getX(i)*p.getX(i)+q.getZ(i)*p.getZ(i);
  if(d<0){const ix=g.index;for(let i=0;i<ix.count;i+=3){const a=ix.getX(i+1);ix.setX(i+1,ix.getX(i+2));ix.setX(i+2,a);}for(let i=0;i<p.count;i++)q.setXYZ(i,-q.getX(i),-q.getY(i),-q.getZ(i));}
  return g;
}
// normals averaged over coincident vertices: hard edges stay closed when the hull is pushed out
function hullNormals(g){
  if(g.userData.hn)return g.userData.hn;
  const p=g.attributes.position,n=g.attributes.normal,m=new Map(),key=i=>Math.round(p.getX(i)*2e4)+','+Math.round(p.getY(i)*2e4)+','+Math.round(p.getZ(i)*2e4),ks=[];
  for(let i=0;i<p.count;i++){const k=key(i);ks.push(k);let a=m.get(k);if(!a)m.set(k,a=[0,0,0]);a[0]+=n.getX(i);a[1]+=n.getY(i);a[2]+=n.getZ(i);}
  const o=new Float32Array(p.count*3);ks.forEach((k,i)=>{const a=m.get(k),l=Math.hypot(...a);if(l>1e-4){o[i*3]=a[0]/l;o[i*3+1]=a[1]/l;o[i*3+2]=a[2]/l;}else{o[i*3]=n.getX(i);o[i*3+1]=n.getY(i);o[i*3+2]=n.getZ(i);}});
  return g.userData.hn=o;
}
const KIND={m:0,g:1,s:2,u:3,e:4};
function box(w,h,d,b=.02){
  const N=Math.max(w,h,d)<.2?3:5,g=new T.BoxGeometry(w,h,d,N,N,N),p=g.attributes.position,n=g.attributes.normal,D=[w,h,d];
  b=Math.min(b,w/2,h/2,d/2);
  const mp=(v,s)=>{const i=Math.round((v+s/2)/s*N);if(N===3)return [-s/2+.15*b,-s/2+b,s/2-b,s/2-.15*b][i];return [-s/2,-s/2+.3*b,-s/2+b,s/2-b,s/2-.3*b,s/2][i];};
  const v=new T.Vector3(),c=new T.Vector3();
  for(let i=0;i<p.count;i++){
    v.set(mp(p.getX(i),w),mp(p.getY(i),h),mp(p.getZ(i),d));
    c.set(...['x','y','z'].map((k,j)=>Math.max(-D[j]/2+b,Math.min(D[j]/2-b,v[k]))));
    v.sub(c).normalize();n.setXYZ(i,v.x,v.y,v.z);v.multiplyScalar(b).add(c);p.setXYZ(i,v.x,v.y,v.z);
  }
  return g;
}
// tapered tube through points; r0→r1, optional bulge(t)
function tube(pts,r0,r1=r0,seg=12,rad=7,bulge){
  const cv=new T.CatmullRomCurve3(pts.map(V)),g=new T.TubeGeometry(cv,seg,1,rad,false),p=g.attributes.position,c=new T.Vector3(),v=new T.Vector3();
  for(let i=0;i<=seg;i++){const t=i/seg;cv.getPointAt(t,c);const r=(r0+(r1-r0)*t)*(bulge?bulge(t):1);
    for(let j=0;j<=rad;j++){const k=i*(rad+1)+j;v.fromBufferAttribute(p,k).sub(c).multiplyScalar(r).add(c);p.setXYZ(k,v.x,v.y,v.z);}}
  return g;
}
function ext(pts,depth=.03,bev=.008,curved=false){
  const s=new T.Shape();
  if(curved)s.setFromPoints(new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(p[0],p[1],0)),true).getPoints(pts.length*5).map(p=>new T.Vector2(p.x,p.y)));
  else s.setFromPoints(pts.map(p=>new T.Vector2(p[0],p[1])));
  return new T.ExtrudeGeometry(s,{depth,bevelEnabled:bev>0,bevelThickness:bev,bevelSize:bev,bevelSegments:2,curveSegments:8}).translate(0,0,-depth/2);
}
function crescent(R,r,off,depth){ // moon: outer arc minus shifted inner arc, opening +y
  const s=[];const a0=-PI*.02,a1=PI*1.02;
  for(let i=0;i<=20;i++){const a=PI+a0+(a1-a0)*i/20;s.push([Math.cos(a)*R,Math.sin(a)*R]);}
  for(let i=20;i>=0;i--){const a=PI+a0+(a1-a0)*i/20;s.push([Math.cos(a)*r,Math.sin(a)*r+off]);}
  return ext(s,depth,.005);
}

// ───────── rig builder
class Rig{
  constructor(star=1){this.star=star;this.w=[1,1.12,1.28][star-1];this.J={};this.pre=new T.Matrix4();this.style='swing';this.headC=[0,1.02,0];this.headR=.42;this.fly=0;this.size=1;this.hs=1;
    this.joint('root',[0,0,0],null);this.joint('body',[0,.4,0],'root');}
  joint(n,p,par='body'){this.J[n]={p,par,b:{}};return this;}
  at(p,r,s,fn){const old=this.pre;this.pre=old.clone().multiply(new T.Matrix4().compose(V(p),new T.Quaternion().setFromEuler(new T.Euler(...(r||[0,0,0]))),V(typeof s==='number'?[s,s,s]:s||[1,1,1])));fn();this.pre=old;}
  // o: j joint, p pos, r rot, s scale, m material (m matte, g metal, s glossy, u unlit, e glow), ol ink width 0..1, mir true|joint for the x-mirrored twin
  add(g,c,o={}){
    const {j='body',p=[0,0,0],r=[0,0,0],s=1,m='m',mir,ol}=o;
    const M=this.pre.clone().multiply(new T.Matrix4().compose(V(p),new T.Quaternion().setFromEuler(new T.Euler(...r)),V(typeof s==='number'?[s,s,s]:s)));
    this._push(g,c,M,j,m,false,ol);
    if(mir)this._push(g,c,new T.Matrix4().makeScale(-1,1,1).multiply(M),mir===true?j:mir,m,true,ol);
    return this;
  }
  _push(g,c,M,j,m,flip,ol){
    const J=this.J[j],b=J.b[m]||(J.b[m]={P:[],N:[],C:[],S:[],K:[],I:[]}),pos=g.attributes.position,nor=g.attributes.normal,n=pos.count,base=b.P.length/3;
    if(!g.boundingBox)g.computeBoundingBox();
    const y0=g.boundingBox.min.y,dy=Math.max(1e-5,g.boundingBox.max.y-y0);
    const mc=col,top=mc(Array.isArray(c)?c[1]:c),bot=Array.isArray(c)?mc(c[0]):m==='e'?top:top.clone().multiplyScalar(m==='u'?1:.86);
    if(ol==null){ // ink width follows the part's middle dimension: thin sticks and studs get a finer line
      const e=M.elements,z=g.boundingBox.getSize(new T.Vector3()),q=[z.x*Math.hypot(e[0],e[1],e[2]),z.y*Math.hypot(e[4],e[5],e[6]),z.z*Math.hypot(e[8],e[9],e[10])].sort((a,b)=>a-b)[1]/2;
      ol=m==='u'?0:Math.max(.3,Math.min(1,q/.05));}
    const hn=hullNormals(g),kd=KIND[m];
    const NM=new T.Matrix3().getNormalMatrix(M),v=new T.Vector3();
    for(let i=0;i<n;i++){
      const t=(pos.getY(i)-y0)/dy;
      v.fromBufferAttribute(pos,i).applyMatrix4(M);b.P.push(v.x-J.p[0],v.y-J.p[1],v.z-J.p[2]);
      v.fromBufferAttribute(nor,i).applyMatrix3(NM).normalize();b.N.push(v.x,v.y,v.z);
      v.fromArray(hn,i*3).applyMatrix3(NM).normalize().multiplyScalar(ol);b.S.push(v.x,v.y,v.z);b.K.push(kd);
      b.C.push(bot.r+(top.r-bot.r)*t,bot.g+(top.g-bot.g)*t,bot.b+(top.b-bot.b)*t);
    }
    const ix=g.index,cnt=ix?ix.count:n;
    for(let i=0;i<cnt;i+=3){const a=ix?ix.getX(i):i,d=ix?ix.getX(i+1):i+1,e=ix?ix.getX(i+2):i+2;
      flip?b.I.push(base+a,base+e,base+d):b.I.push(base+a,base+d,base+e);}
  }
  bake(){
    const box3=new T.Box3();
    this.joints=Object.entries(this.J).map(([n,J])=>{
      const par=J.par?this.J[J.par].p:[0,0,0];
      // one set of vertices per joint, three index ranges: shaded parts (t), glowing parts (e), and everything for the ink hull (o)
      const A={P:[],N:[],C:[],S:[],K:[]},I={t:[],e:[],o:[]};
      for(const [m,b] of Object.entries(J.b)){const base=A.P.length/3;for(const k in A)for(let i=0;i<b[k].length;i++)A[k].push(b[k][i]);const d=I[m==='e'?'e':'t'];for(const i of b.I)d.push(i+base);if(m!=='u')for(const i of b.I)I.o.push(i+base);}
      const geos=[];
      if(A.P.length){const at={position:new T.Float32BufferAttribute(A.P,3),normal:new T.Float32BufferAttribute(A.N,3),color:new T.Float32BufferAttribute(A.C,3),hull:new T.Float32BufferAttribute(A.S,3),kind:new T.Float32BufferAttribute(A.K,1)};
        for(const [m,ix] of [['t',I.t],['e',I.e],['o',I.o]]){if(!ix.length)continue;const g=new T.BufferGeometry();for(const k in at)g.setAttribute(k,at[k]);g.setIndex(ix);g.computeBoundingBox();g.computeBoundingSphere();geos.push([m,g]);}
        const k=n==='head'?this.hs:1,bb=geos[0][1].boundingBox.clone();bb.min.multiplyScalar(k);bb.max.multiplyScalar(k);box3.union(bb.translate(V(J.p)));}
      return {n,par:J.par,off:[J.p[0]-par[0],J.p[1]-par[1],J.p[2]-par[2]],geos};
    });
    this.box=box3;delete this.J;return this;
  }
}

// ───────── shared anatomy
const S={light:'#ffd9b8',tan:'#eab07e',brown:'#a5683c',pale:'#ffeadc',dark:'#23212e'};
const GOLD='#ffc842',STEEL='#c9d3e2',IRON='#7d8798',BRONZE='#c98540',IVORY='#f6ecd2',WOOD='#7a4b2a';

// iris colour per star, taken from the illustrations
const IRIS={banshee:['#1f7a80','#2f9af0','#b43af0'],minotaur:['#2a1a1e','#2a1a1e','#2a1a1e'],sphinx:['#e8901a','#2a2a4a','#e8a01a'],valkyrie:['#2f9af0','#2f9af0','#3a8af0'],gumiho:['#e8342a','#d82a4a','#ffa81a'],haetae:['#4a2422','#5a2c24','#33222a'],artemis:['#1f9af5','#1f9af5','#a04af0'],leprechaun:['#22a854','#22a854','#22a854'],loki:['#4ac82a','#3ac83a','#22c090'],heracles:['#2a2028','#2a2438','#33201c'],houyi:['#c0702a','#a8582a','#a85a34'],dagda:['#2a2028','#2a2028','#3ab82a'],thor:['#28a0f0','#2a8af0','#2fe0f5'],lugh:['#2fc060','#22b878','#e09a1a'],anubis:['#ffb81a','#f0b02a','#ffffff'],wukong:['#e8901a','#e8a01a','#e8a01a'],zeus:['#2f92f0','#2f6ae8','#2f9af5'],medusa:['#e8a01a','#e84a8a','#ffb01a'],achilles:['#f07a2a','#2f6ae0','#e8901a'],skadi:['#2f9af0','#2f7af0','#30c0f0'],odin:['#3a8ae0','#3a9af0','#2ad0ff'],ra:['#e8901a','#ffa01a','#ff7a1a'],dokkaebi:['#e8a01a','#e8a01a','#ffb01a'],yongwang:['#e84a3a','#1f6a88','#3a8af0'],cuchulainn:['#4ab82a','#2f80f0','#ff8a1a'],morrigan:['#2fc08a','#b05ae0','#ff3a5a']};
// big cartoon eyes: white, two-tone iris, pupil, two sparkles, a heavy upper lash and a brow
function eyes(R,o={}){
  const {y=1.02,x=.085,r=.225,z,s=1,brow='#4a2f20',browR=.12,glow,c}=o,ir=(IRIS[R.id]||[c,c,c])[R.star-1]||c||'#4a2f20',W=.05*s,H=.066*s,ink='#2a1a26',U={j:'head',m:'u'};
  const zz=z!=null?z:Math.sqrt(Math.max(0,r*r-x*x-(y-1.03)**2))*.95-.004,dk=new T.Color(ir).multiplyScalar(.42),dark='#'+dk.getHexString();
  for(const q of [1,-1])R.at([q*x,y,zz-.004],[0,q*Math.min(.6,x*3.6),0],1,()=>{
    if(glow){R.add(ell(W*.95,H*.8,.016),glow,{j:'head',m:'e',ol:.5});}
    else{
      R.add(ell(W,H,.018),'#ffffff',U).add(ell(W*.76,H*.84,.014),[ir,dark],{...U,p:[-q*W*.08,-H*.05,.0085]}).add(ell(W*.36,H*.42,.01),'#1c1020',{...U,p:[-q*W*.08,-H*.02,.0165]});
      R.add(ell(W*.25,H*.24,.008),'#ffffff',{...U,p:[W*.2,H*.34,.021]}).add(ell(W*.13,H*.12,.008),'#ffffff',{...U,p:[-W*.34,-H*.42,.017]});
    }
    R.add(tube([[-W*1.08,H*.42,.002],[-W*.6,H*.9,.012],[0,H*1.06,.016],[W*.6,H*.9,.012],[W*1.08,H*.42,.002]],.0085*s,.0085*s,12,6),ink,U);
  });
  if(brow)R.add(box(.09*s,.02,.024,.009),brow,{...U,p:[x+.004,y+H+.036*s,zz+.004],r:[-.2,0,browR],mir:true});
}
// skull-cap of hair; theta = how far it comes down, tilt <0 leans back off the face
const cap=(R,c,theta=1.75,tilt=-.5,r=.243,m='m')=>R.add(new T.SphereGeometry(r,24,12,0,PI*2,0,theta),c,{j:'head',p:[0,1.035,-.006],r:[tilt,0,0],m});
const lock=(R,pts,c,r0=.04,r1=.006,o={})=>R.add(tube(pts,r0,r1,9,6,t=>.55+1.7*t*(1-t)*1.4+(1-t)*.3),c,{j:'head',...o});

function human(R,o={}){
  const {skin=S.light,top='#888',legs=skin,shoe='#5a3a22',sleeve=skin,b=1,hL=[.33,.46,.08],hR=[-.33,.46,.08],arm=.055,belly=0,noLegs,head=true,neck=.055,style}=o;
  if(style)R.style=style;
  if(!noLegs){
    R.joint('legL',[.1*b,.4,0],'root').joint('legR',[-.1*b,.4,0],'root');
    R.add(tube([[.095*b,.44,0],[.102*b,.24,.012],[.105*b,.07,0]],.09*Math.sqrt(b),.062),legs,{j:'legL',mir:'legR'});
    R.add(sph(.082,.92,.72,1.35),shoe,{j:'legL',p:[.108*b,.052,.035],mir:'legR'});
    R.add(tube([[.105*b,.06,0],[.104*b,.16,.004]],.075,.074,4),shoe,{j:'legL',mir:'legR'});
  }
  R.add(lathe([[0,.35],[.13,.36],[.158,.42],[.15+belly,.5],[.165+belly*.8,.6],[.188,.69],[.15,.765],[.07,.81],[neck,.88]]),top,{s:[b,1,.8*b]});
  R.joint('head',[0,.84,0]);
  for(const [H,j,sx] of [[hL,'armL',1],[hR,'armR',-1]]){
    const A=[.185*b*sx,.72,0],mid=[(A[0]+H[0])/2+.035*sx,(A[1]+H[1])/2-.01,(A[2]+H[2])/2-.03];
    R.joint(j,A);
    R.add(tube([A,mid,H],arm*1.15,arm*.85,10),skin,{j});
    R.add(sph(arm*1.22),skin,{j,p:H});
    if(sleeve!==skin){R.add(sph(arm*1.55),sleeve,{j,p:A});R.add(tube([A,[(A[0]*.5+mid[0]*.5),(A[1]+mid[1])/2,(A[2]+mid[2])/2],mid],arm*1.45,arm*1.5,6),sleeve,{j});}
    else R.add(sph(arm*1.3),skin,{j,p:A});
  }
  if(head){
    R.add(sph(.225,1,.98,.95),[skin,skin],{j:'head',p:[0,1.03,0]});
    R.add(sph(.045,.5,1,.8),skin,{j:'head',p:[.222,1.0,0],mir:true});
    R.add(sph(.016),skin,{j:'head',p:[0,.972,.214],ol:0});R.hs=1.32;
  }
}
const skirt=(R,c,r1,r2,y2,o={})=>R.add(lathe([[r1,.47],[r1+.015,.42],[(r1+r2)/2+.02,(.42+y2)/2],[r2,y2],[r2-.02,y2]]),c,{s:[1,1,.86],...o});
const belt=(R,c,r=.165,y=.45,b=1,m='g')=>R.add(tor(r,.024),c,{p:[0,y,0],r:[PI/2,0,0],s:[b,.82*b,1.3],m});
const cape=(R,c,o={})=>{const {w=.9,y0=.8,y1=.14,r0=.19,r1=.33,z=-.02}=o;R.joint('cape',[0,y0,-.12]);
  const pts=[];for(let i=0;i<=8;i++){const t=i/8;pts.push([r0+(r1-r0)*Math.pow(t,.8)+Math.sin(t*7)*.008,y0+(y1-y0)*t]);}
  const g=lathe(pts,PI-w,w*2,22),p=g.attributes.position;
  for(let i=0;i<p.count;i++){const a=Math.atan2(p.getX(i),p.getZ(i)),t=(y0-p.getY(i))/(y0-y1),k=1+Math.sin(a*11)*.06*t;p.setX(i,p.getX(i)*k);p.setZ(i,p.getZ(i)*k);}
  g.computeVertexNormals();R.add(g,c,{j:'cape',p:[0,0,z]});};
function wings(R,c1,c2,o={}){
  const {at=[.07,.7,-.15],len=.5,n=7,a0=-.35,a1=1.25,yaw=.5,m='m',j='wingL',jr='wingR'}=o;
  R.joint(j,at).joint(jr,[-at[0],at[1],at[2]]);
  R.at(at,[0,yaw,0],1,()=>{
    for(let k=0;k<2;k++)for(let i=0;i<n-k;i++){
      const t=i/(n-1-k),a=a0+(a1-a0)*t,L=len*(k?.58:1)*(.62+.38*Math.sin(t*PI*.75+.55));
      // feather lies along +x, swung by a around z
      R.add(ell(L/2,.052*(k?1.1:1),.014),k?c2:[c1,c1],{j,p:[Math.cos(a)*L*.52+.03,Math.sin(a)*L*.52,k*.022-i*.004],r:[0,0,a],m});
    }
    R.add(tube([[0,-.05,.02],[.12,.05,.03],[len*.42,len*.42,.02]],.04,.018),c2,{j,m});
  });
  // mirror whole wing
  const src=R.J[j].b;for(const k in src){const s=src[k],d=R.J[jr].b[k]={P:[],N:[],C:s.C.slice(),S:[],K:s.K.slice(),I:[]};
    for(let i=0;i<s.P.length;i+=3){d.P.push(-s.P[i],s.P[i+1],s.P[i+2]);d.N.push(-s.N[i],s.N[i+1],s.N[i+2]);d.S.push(-s.S[i],s.S[i+1],s.S[i+2]);}
    for(let i=0;i<s.I.length;i+=3)d.I.push(s.I[i],s.I[i+2],s.I[i+1]);}
}
function bow(R,j,H,c,o={}){const {h=.42,m='m',yaw=.7,tip=GOLD,str='#fff7dd'}=o;
  R.at(H,[0,yaw,0],R.w,()=>{
    R.add(tube([[0,h,-.1],[0,h*.82,-.02],[0,h*.4,.1],[0,0,.06],[0,-h*.4,.1],[0,-h*.82,-.02],[0,-h,-.1]],.024,.024,26,8,t=>.6+1.8*t*(1-t)),c,{j,m});
    R.add(cyl(.004,.004,h*2,5),str,{j,p:[0,0,-.1],m:'e'});
    R.add(sph(.026),tip,{j,p:[0,h,-.1],m:'g'}).add(sph(.026),tip,{j,p:[0,-h,-.1],m:'g'}).add(cyl(.03,.03,.09),tip,{j,p:[0,0,.06],m:'g'});});}
function quiver(R,c,trim=GOLD,fl='#f4f0e4'){R.at([-.03,.66,-.2],[.12,0,.42],1,()=>{R.add(cyl(.062,.05,.34),c).add(tor(.062,.012),trim,{p:[0,.17,0],r:[PI/2,0,0],m:'g'}).add(tor(.052,.01),trim,{p:[0,-.15,0],r:[PI/2,0,0],m:'g'});
  for(const [x,z] of [[.025,.02],[-.025,.015],[0,-.025]]){R.add(cyl(.006,.006,.14,6),WOOD,{p:[x,.22,z]});R.add(sph(.026,.5,1.5,1),fl,{p:[x,.28,z]});}});}
const legsBeast=['legFL','legFR','legBL','legBR'];
function beast(R,o){
  const {fur,belly=fur,paw=fur,w=1,hind=fur,claw=belly}=o;R.style='beast';
  R.J.body.p=[0,.42,0];
  R.add(sph(.215,w,1,1.6),[belly,fur],{p:[0,.44,-.02]});
  R.add(sph(.2,w*1.05,1.12,.95),[belly,fur],{p:[0,.48,.2]});
  R.add(sph(.19,w*1.08,1.05,.95),hind,{p:[0,.42,-.25]});
  const L=[['legFL',.13,.24],['legFR',-.13,.24],['legBL',.14,-.25],['legBR',-.14,-.25]];
  for(const [n,x,z] of L){R.joint(n,[x*w,.4,z],'root');
    R.add(tube([[x*w,.44,z],[x*w*1.08,.24,z+(z<0?-.035:.015)],[x*w*1.05,.07,z+.01]],z<0?.1:.088,.062),z<0?hind:fur,{j:n});
    R.add(sph(.086,1,.74,1.25),z<0&&hind!==fur?hind:paw,{j:n,p:[x*w*1.05,.055,z+.045]});
    for(const d of [-.035,0,.035])R.add(sph(.02,.8,.9,1),claw,{j:n,p:[x*w*1.05+d,.045,z+.146],ol:.4});}
  R.headC=[0,.8,.36];
}
const collar=(R,c1=GOLD,c2='#1f6fb2',y=.77,b=1)=>{ // Egyptian broad collar
  R.add(lathe([[.075,.055],[.13,.035],[.13,.02]]),c1,{p:[0,y,0],s:[b,1,.85*b],m:'g'});
  R.add(lathe([[.13,.035],[.185,-.01],[.185,-.025]]),c2,{p:[0,y,0],s:[b,1,.85*b],m:'s'});
  R.add(lathe([[.185,-.01],[.225,-.06],[.222,-.075]]),c1,{p:[0,y,0],s:[b,1,.85*b],m:'g'});};
const bracer=(R,H,j,c=GOLD,m='g')=>{const s=Math.sign(H[0]);R.add(cyl(.064,.058,.075),c,{j,p:[H[0]-.004*s,H[1]+.075,H[2]-.03],r:[-.25,0,.12*s],m});};
// ───────── shared costume parts
const pick=R=>(a,b,c)=>[a,b,c][R.star-1];
const mouth=(R,k='smile',z=.199,y=.93)=>{const U={j:'head',m:'u'};
  if(k==='o')R.add(sph(.03,1,1.1,.3),'#8e2f3c',{...U,p:[0,y,z-.004],r:[.35,0,0]}).add(sph(.02,1,.7,.3),'#f08a86',{...U,p:[0,y-.01,z+.001],r:[.35,0,0]});
  else if(k==='grin')R.add(box(.085,.034,.012,.012),'#ffffff',{...U,p:[0,y,z],r:[.2,0,.06]}).add(tube([[-.05,y+.02,z],[0,y-.022,z+.006],[.055,y+.024,z]],.005,.005,10,5),'#5a2420',U);
  else if(k==='flat')R.add(box(.024,.008,.01,.004),'#8a3a38',{...U,p:[0,y,z],r:[.35,0,0]});
  else R.add(tor(.021,.0052,PI*.9,10),'#8a3a38',{...U,p:[0,y+.012,z],r:[.35,0,PI+.16]});};
// fringe: locks fanned over the forehead; part = gap in the middle (radians)
const fringe=(R,c,o={})=>{const {n=7,a=1.2,y=1.12,r=.05,tip=.014,part=0,z=0}=o;for(let i=0;i<n;i++){const t=n>1?i/(n-1)*2-1:0,g=t*a+Math.sign(t)*part,x=Math.sin(g),k=Math.cos(g);lock(R,[[x*.08,1.25,.06+k*.05],[x*.19,1.215,k*.185+z],[x*.238,y+(part?-.03*Math.abs(t):0),k*.23+z]],c,r,tip);}};
// hair hanging down the back
const mane=(R,c,o={})=>{const {n=7,da=.4,y1=.62,r=.085,tip=.012,fl=.3,wav=0}=o;for(let i=0;i<n;i++){const a=PI+(i-(n-1)/2)*da,x=Math.sin(a),z=Math.cos(a),e=y1+.05*(i%2);lock(R,[[x*.17,1.16,z*.17],[x*.255,1.0,z*.25],[x*(fl-.01)+wav*(i%2?1:-1),(1+e)/2-.03,z*(fl-.01)],[x*fl,e,z*fl]],c,r,tip);}};
const bigBeard=(R,c,o={})=>{const {w=.17,len=.3,must=true,pt=true}=o;R.add(ell(w,len*.52,.115),c,{j:'head',p:[0,.955-len*.4,.115]});if(pt)lock(R,[[0,.93,.19],[0,.95-len*.6,.225],[0,.93-len,.17]],c,.105,.006);
  for(const t of [.55,1])lock(R,[[t*w*.95,.97,.15-.06*t],[t*w,.95-len*.4,.19-.05*t],[t*w*.45,.95-len*.86,.17]],c,.062,.008,{mir:true});
  if(must)R.add(tube([[0,.962,.215],[.06,.965,.222],[.115,.93,.2],[.15,.945,.165]],.03,.008,10,8),c,{j:'head',mir:true});R.add(sph(.034),o.nose||S.light,{j:'head',p:[0,.992,.216]});};
const stripes=(R,c,n,o={})=>{const {r1=.16,r2=.25,y2=.2,w=.016,from=0,to=PI*2,m='m'}=o;for(let i=0;i<n;i++){const a=from+(to-from)*i/(to-from>6?n:n-1),x=Math.sin(a),z=Math.cos(a)*.86;R.add(tube([[x*(r1+.012),.455,z*(r1+.012)],[x*((r1+r2)/2+.018),(.42+y2)/2,z*((r1+r2)/2+.018)],[x*(r2+.003),y2+.012,z*(r2+.003)]],w*.7,w,5,6),c,{ol:.3,m});}};
const flap=(R,c,o={})=>{const {w=.12,h=.28,z=.2,y=.32,trim}=o;R.add(box(w,h,.022,.01),c,{p:[0,y,z],r:[-.2,0,0]});if(trim)R.add(box(w+.012,.028,.026,.008),trim,{p:[0,y-h/2+.02,z+.03],r:[-.2,0,0],m:'g'});};
const hem=(R,c,r2,y2,m='g')=>R.add(tor(r2-.004,.014),c,{p:[0,y2+.008,0],r:[PI/2,0,0],s:[1,.86,1],m,ol:.4});
const plate=(R,c,b=1,m='g')=>R.add(sph(.188,b,.95,.78*b),c,{p:[0,.645,.012],m});
const lamellar=(R,c,ln,b=1)=>{plate(R,c,b,'m');for(const y of [.55,.6,.65,.7,.75]){const r=.19*Math.sqrt(Math.max(.05,1-((y-.645)/.1786)**2));R.add(tor(r*b,.0055),ln,{p:[0,y,.012],r:[PI/2,0,0],s:[1,.785,1],ol:0});}};
const greave=(R,c,b=1,m='g')=>{R.add(cyl(.088,.08,.17),c,{j:'legL',p:[.105*b,.17,.002],m,mir:'legR'});R.add(sph(.086,.93,.74,1.36),c,{j:'legL',p:[.108*b,.054,.036],m,mir:'legR'});};
const pauld=(R,c,o={})=>{const {b=1,trim=GOLD,spike,m='g',n=2,k=1}=o;for(let i=0;i<n;i++)R.add(sph((.11-.008*i)*k,1,.5,1.1),i%2?trim:c,{p:[.225*b+.03*i*k,.785-.048*i,0],r:[0,0,-.42],m:i%2?'g':m,mir:true});
  if(spike)R.add(cone(.035*k,.2*k,8),spike,{p:[.28*b,.9,0],r:[0,0,-.5],m:'g',mir:true});};
const crown=(R,c,o={})=>{const {y=1.17,r=.225,n=9,h=.13,m='g',gem,z=0,w=.028,band=.02}=o;R.add(tor(r,band),c,{j:'head',p:[0,y,z],r:[PI/2-.14,0,0],s:[1,1,1.6],m});for(let i=0;i<n;i++){const a=i*PI*2/n,f=.75+.25*Math.cos(a);R.add(cone(w,h*f,6),c,{j:'head',p:[Math.sin(a)*(r+.01),y+h*f/2+.03*Math.cos(a),z+Math.cos(a)*(r+.01)],r:[Math.cos(a)*.22,0,-Math.sin(a)*.22],m});}if(gem)R.add(new T.OctahedronGeometry(.036).scale(1,1.3,.6),gem,{j:'head',p:[0,y+.045,z+r+.02],m:'s'});};
const halo=(R,c,o={})=>{const {r=.36,y=1.1,z=-.22,n=12,len=.13,j='head',w=.03,ring=true,r2}=o;if(ring){R.add(tor(r,.016,PI*2,36),c,{j,p:[0,y,z],m:'e'});if(r2)R.add(tor(r2,.01,PI*2,32),c,{j,p:[0,y,z],m:'e'});}for(let i=0;i<n;i++){const a=i*PI*2/n,L=len*(i%2?.6:1);R.add(cone(w,L,6),c,{j,p:[Math.sin(a)*(r+.02+L/2),y+Math.cos(a)*(r+.02+L/2),z],r:[0,0,-a],m:'e'});}};
const orbit=(R,n,r,y,fn)=>{R.joint('orbit',[0,y,0],'root');for(let i=0;i<n;i++){const a=i*PI*2/n;R.at([Math.sin(a)*r,y+(i%2?.09:-.05),Math.cos(a)*r],[0,a,0],1,()=>fn(i));}};
const OB={j:'orbit'};
const flame=(R,c1,c2,o={},k=1)=>{const p=o.p||[0,0,0];R.add(tube([[0,-.04*k,0],[.012*k,.03*k,0],[-.012*k,.1*k,0],[.014*k,.19*k,0]],.05*k,.003*k,8,7,t=>.7+2*t*(1-t)),[c1,c2],{...o,p,m:'e'});};
const BOLT=[[-.03,.5],[.11,.5],[.045,.2],[.13,.2],[-.02,-.12],[.05,-.12],[-.07,-.46],[-.045,-.02],[-.12,-.02],[-.05,.2],[-.12,.2]];
const boltG=()=>ext(BOLT,.04,.01);
const cloud=(R,c,j='root',y=.05)=>{for(let i=0;i<9;i++){const a=i*PI*2/9;R.add(sph(.115+.03*((i*5)%3)/2,1.2,.7,1.1),c,{j,p:[Math.sin(a)*.25,y+.02*(i%2),Math.cos(a)*.22]});}};
const curl=(R,c,d,j,p,r=.075,rz=0)=>{R.add(sph(r,1,1,.75),c,{j,p}).add(tor(r*.5,r*.16,PI*1.7,12),d,{j,p:[p[0],p[1],p[2]+r*.62],r:[0,0,rz],ol:0});};

// ───────── the first twenty heroes, each star drawn after its illustration
const BUILD={
minotaur(R){
  const s=R.star,P=pick(R),f=P('#b8724a','#824632','#35262c'),d=P('#8e4a30','#5e2e22','#1e1418'),mz=P('#efc49c','#fffaf0','#f6ece2'),hR=[-.45,.5,.12],hL=[.44,.44,.1],G=s>1?GOLD:'#ffd24a';
  human(R,{skin:f,top:f,legs:P(f,f,'#ff6430'),shoe:P('#4a5a86',GOLD,GOLD),b:1.32,arm:.078,hR,hL,head:false,neck:.12});
  R.add(sph(.12,1.1,.8,.6),P('#c9835a','#ee3f3c','#ff6a34'),{p:[.09,.67,.13],mir:true}).add(sph(.2,1,.8,.9),f,{p:[0,.8,-.05]});
  if(s===1)R.add(tube([[-.13,.82,.05],[0,.77,.15],[.13,.82,.05]],.045,.045),'#8a2c3a').add(tor(.135,.04),'#8a2c3a',{p:[0,.835,-.02],r:[PI/2,0,0]});else R.add(tor(.14,.026),GOLD,{p:[0,.83,-.01],r:[PI/2,0,0],m:'g'});
  skirt(R,P(['#d8503e','#f4765c'],['#b8242e','#ea3a3e'],['#e0481e','#ff7434']),.2,.28,.22);if(s===1)flap(R,'#c02a38',{w:.13,h:.2,y:.35,z:.225});stripes(R,P('#c4442e','#a01c28','#46222a'),s>2?9:7,{r1:.2,r2:.28,y2:.22,w:s>2?.02:.007});
  belt(R,GOLD,.2,.46,1.08);R.add(sph(.055,1,1,.5),P('#2f76e8',GOLD,GOLD),{p:[0,.46,.185],m:'s'}).add(tor(.056,.014),GOLD,{p:[0,.46,.192],m:'g'});
  R.add(sph(.2,1,1.02,1),f,{j:'head',p:[0,1.03,.03]}).add(sph(.135,1.08,.8,.95),mz,{j:'head',p:[0,.95,.17]}).add(sph(.03,1.15,.8,.5),'#2a1518',{j:'head',p:[.05,.985,.28],r:[0,.3,.2],mir:true,ol:0});
  R.add(tor(.05,.014),GOLD,{j:'head',p:[0,.92,.302],m:'g'});
  R.add(tube([[.14,1.15,.02],[.3,1.15,.02],[.41,1.26,.04],[.4,1.44,.08]],.066,.006,16),P(['#d6cbb6','#fffdf4'],['#d6cbb6','#fffdf4'],['#5a3c40','#2a1c22']),{j:'head',m:'s',mir:true}).add(tor(.062,.016),GOLD,{j:'head',p:[.22,1.15,.02],r:[0,PI/2,0],m:'g',mir:true});
  R.add(sph(.09,1.3,.45,.7),f,{j:'head',p:[.25,1.04,-.03],r:[0,0,-.25],mir:true}).add(sph(.055,1.3,.4,.5),P('#e09a78','#a85a4a','#5a3c40'),{j:'head',p:[.26,1.04,.012],r:[0,0,-.25],mir:true,ol:0});
  if(s===1){for(const [x,y,z,r] of [[0,1.24,.06,.075],[.07,1.21,.09,.06],[-.07,1.21,.09,.06],[.03,1.18,.18,.055],[-.045,1.19,.17,.05]])R.add(sph(r,1,.9,1),'#b8482e',{j:'head',p:[x,y,z]});R.add(tube([[0,1.2,-.05],[0,1.05,-.2],[0,.85,-.24]],.09,.05),'#b8482e',{j:'head'});}
  else{R.add(sph(.135,1,.7,1),GOLD,{j:'head',p:[0,1.18,.07],m:'g'}).add(sph(.04),GOLD,{j:'head',p:[0,1.215,.18],m:'g'});}
  eyes(R,s>2?{x:.105,y:1.075,z:.195,s:.8,glow:'#ffffff',brow:d,browR:-.3}:{x:.105,y:1.075,z:.195,s:.8,brow:d,browR:s>1?.2:-.35});
  bracer(R,hL,'armL',P('#a8283a',GOLD,GOLD),s>1?'g':'m');bracer(R,hR,'armR',P('#a8283a',GOLD,GOLD),s>1?'g':'m');
  if(s>1){pauld(R,GOLD,{b:1.35,n:3,k:1.2,trim:'#ffd977',spike:s<3?GOLD:null});greave(R,GOLD,1.3);R.add(tube([[-.2,.78,.12],[0,.63,.215],[.2,.5,.16]],.024,.024),P(0,'#c8202c',GOLD)).add(cone(.036,.13),s>2?'#ffd04a':GOLD,{j:'head',p:[.4,1.47,.085],m:s>2?'e':'g',mir:true});}
  if(s>2){for(let i=0;i<9;i++)flame(R,'#ffe64a','#ff7a1a',{j:'head',p:[(i-4)*.05,1.25+.02*(4-Math.abs(i-4)),-.02-.05*(i%2)]},1.0+.15*(4-Math.abs(i-4))/2);for(const z of [-.05,.06])flame(R,'#ffe64a','#ff7a1a',{p:[.31,.87,z],mir:true},1.2);
    for(const [x,y] of [[.13,.74],[.05,.6],[.16,.6]])R.add(tube([[x-.05,y+.03,.155],[x,y,.185],[x+.03,y-.06,.15]],.014,.012),'#35262c',{mir:true,ol:0});}
  R.at(hR,[.12,0,.12],R.w,()=>{const j='armR';R.add(cyl(.026,.026,1.15,10),P('#e8402e','#dc2c34','#3e4a72'),{j,p:[0,.1,0]}).add(cone(.03,.12),P('#b8c4de',GOLD,'#2f5a90'),{j,p:[0,-.52,0],r:[PI,0,0],m:'g'});
    const bl=ext([[.03,.06],[.27,.23],[.31,0],[.27,-.23],[.03,-.06]],.035,.012),ed=ext([[.265,.235],[.31,.2],[.34,0],[.31,-.2],[.265,-.235],[.305,0]],.028,.006),c=P('#8e98ba',G,G);
    for(const y of [0,PI])R.add(bl,c,{j,p:[0,.5,0],r:[0,y,0],m:'g'}).add(ed,P('#e4f2ff','#fff0a8','#fff0a8'),{j,p:[0,.5,0],r:[0,y,0]});R.add(sph(.055),P('#2f76e8',GOLD,'#ff9a2a'),{j,p:[0,.5,.02],m:'s'}).add(cone(.034,.15),P('#4ab8e8',GOLD,GOLD),{j,p:[0,.7,0],m:'g'});});
  R.size=1.02;
},
sphinx(R){
  const s=R.star,P=pick(R),st=P('#ffd6a0','#ffe29a','#ffcc58'),fc=P('#ffe2be','#d08a5c','#eab078'),bl=P('#2f86f0','#2f7ae0','#2f66d8'),rd='#ee4a40',cr=P('#fff2c4','#fff2c4','#ffe04a');
  beast(R,{fur:st,belly:P('#ffe9bc','#fff0c0','#ffdc84'),paw:P('#ffe2be','#fff6e0','#f2b890'),hind:P(st,'#d29a50','#b86c42')});R.joint('head',[0,.66,.26]).joint('tail',[0,.5,-.42]);
  R.add(sph(.182,1,1.02,.93),fc,{j:'head',p:[0,.86,.355]});
  R.at([0,-.17,.36],0,1,()=>{eyes(R,{x:.072,y:1.04,z:.156,s:.92,brow:P('#8a5a2a','#4a2a20','#8a5a2a'),browR:-.1});R.add(sph(.013),fc,{j:'head',p:[0,.985,.172],ol:0});mouth(R,'smile',.166,.945);
    R.add(cyl(.022,.032,.13,10),bl,{j:'head',p:[0,.865,.15],r:[.1,0,0],m:'s'});
    const ban=P([bl,GOLD,rd,GOLD],[bl,GOLD,bl,GOLD],[GOLD,bl,GOLD,bl]);
    for(let i=0;i<8;i++){const t=i/8;R.add(new T.SphereGeometry(.222,24,4,0,PI*2,t*1.78,1.78/8+.01),ban[i%4],{j:'head',p:[0,1.035,-.02],r:[-.42,0,0]});}
    const lp=P(['#ffe08a',bl],[rd,bl],[bl,GOLD]);
    for(let i=0;i<7;i++)R.add(s>2?box(.105,.05,.05,.01):sph(.056,1,.56,.85),lp[i%2],{j:'head',p:[.198+.003*i,.99-.047*i,.045+.01*i],r:[0,-.2,.06],mir:true});
    for(let i=0;i<5;i++)R.add(cyl(.12-.012*i,.112-.012*i,.055,14),ban[i%2],{j:'head',p:[0,.95-.052*i,-.17],r:[-.2,0,0]});
    R.add(tube([[-.2,1.09,.05],[-.12,1.125,.165],[0,1.14,.205],[.12,1.125,.165],[.2,1.09,.05]],.018,.018),GOLD,{j:'head',m:'g'});
    if(s!==2)R.add(tube([[0,1.13,.21],[0,1.2,.24],[0,1.27,.19],[0,1.32,.235]],.028,.022,14,9,t=>.8+t*.4),GOLD,{j:'head',m:'g'});else curl(R,GOLD,'#b8791a','head',[0,1.19,.2],.06);
    if(s>1){const c=s>2?GOLD:bl;R.add(lathe([[.12,0],[.125,.05],[.17,.24],[.15,.24],[.11,.06]]),s>2?['#c8862a',GOLD]:['#2468c8','#4aa0ff'],{j:'head',p:[0,1.2,-.04]});for(let i=0;i<10;i++){const a=i*PI/5;R.add(tube([[Math.sin(a)*.128,1.24,-.04+Math.cos(a)*.128],[Math.sin(a)*.172,1.435,-.04+Math.cos(a)*.172]],.011,.011,3,5),s>2?'#8a4a1a':'#1a4a9a',{j:'head',ol:0});}R.add(tor(.13,.022),GOLD,{j:'head',p:[0,1.215,-.04],r:[PI/2,0,0],m:'g'});}
    if(s>2){R.add(sph(.1,1,1,.35),'#ffd23a',{j:'head',p:[0,1.56,-.02],m:'e'}).add(tor(.06,.014),'#f09a1a',{j:'head',p:[0,1.56,.02],m:'e'}).add(sph(.026),'#c8601a',{j:'head',p:[0,1.56,.035],m:'e'});halo(R,'#ffc83a',{r:.12,y:1.56,z:-.03,n:14,len:.07,w:.02});halo(R,'#ffd65a',{r:.36,y:1.12,z:-.18,n:14,len:.12});}});
  R.at([0,.6,.24],[.2,0,0],1,()=>{const c=P([rd,GOLD,bl,GOLD],[bl,GOLD,bl,GOLD],[GOLD,bl,GOLD,bl]);for(let i=0;i<4;i++)R.add(lathe([[.12+.045*i,.1-.032*i],[.172+.045*i,.064-.036*i],[.168+.045*i,.045-.036*i]]),c[i]);});
  R.add(tube([[0,.5,-.42],[.05,.38,-.6],[.12,.55,-.68],[.08,.72,-.62]],.035,.025),P(st,'#d29a50','#b86c42'),{j:'tail'}).add(sph(.06,1,1.3,1),P('#c8864a','#a86a34','#8a4a2a'),{j:'tail',p:[.07,.76,-.6]});
  if(s>1)for(const [n,x,z] of [['legFL',.137,.25],['legFR',-.137,.25],['legBL',.147,-.265],['legBR',-.147,-.265]])for(let i=0;i<3;i++)R.add(tor(.078,.016),s>2?GOLD:[bl,GOLD,rd][i],{j:n,p:[x,.13+.032*i,z],r:[PI/2,0,0],m:s>2?'g':'m'});
  wings(R,cr,P(bl,'#2f6ac0','#2f66e0'),{at:[.12,.6,-.02],len:P(.62,.66,.8),n:P(7,8,9),a0:.1,a1:1.5,yaw:.7});
  if(s===2)wings(R,'#f0554a','#f0554a',{at:[.12,.6,-.045],len:.46,n:6,a0:-.1,a1:.9,yaw:.7,j:'wingL2',jr:'wingR2'});
  R.headC=[0,.86,.3];
},
valkyrie(R){
  const s=R.star,P=pick(R),hR=[-.35,.52,.14],hL=[.32,.54,.16],hr=['#f0c468','#fff0b4'],ar=P('#c9d6ea','#a4b4c4',GOLD),sk=P(['#2c4c9c','#4468c8'],['#3c3478','#5c4aa8'],['#a81c2c','#e03a40']);
  human(R,{skin:S.pale,top:P('#2f5cb0','#2a2f58','#2c3a78'),legs:P(S.pale,'#2f3a66','#2c3a5a'),shoe:P('#7a4a34','#a4b4c4',GOLD),sleeve:P('#d84a3a','#2f3a66','#2c3a78'),hR,hL,style:'thrust'});
  plate(R,ar);R.add(tube([[-.14,.78,.06],[-.07,.74,.14],[0,.7,.165],[.07,.74,.14],[.14,.78,.06]],.02,.02),GOLD,{m:'g'}).add(sph(.034,1,1.2,.5),P('#3aa0f0','#3aa0f0','#e83a40'),{p:[0,.7,.168],m:'s'});
  if(s===1)R.add(tor(.105,.04),'#2f5cb0',{p:[0,.8,.0],r:[PI/2,0,0]}).add(tor(.14,.012),GOLD,{p:[0,.785,.01],r:[PI/2,0,0],m:'g'});
  skirt(R,sk,.16,.25,.2);belt(R,s===1?'#7a4a34':GOLD,.165,.46,1,s===1?'m':'g');for(let i=0;i<7;i++){const a=(i-3)*.52;R.add(box(.075,.17,.02,.01),ar,{p:[Math.sin(a)*.215,.36,Math.cos(a)*.185],r:[-.25*Math.cos(a),a,0],m:'g'});}
  cap(R,hr[1],1.85,-.62,.24);fringe(R,hr,{n:6,a:.95,part:.16,y:1.1,r:.05});lock(R,[[.18,1.08,.08],[.255,.9,.11],[.235,.72,.13],[.2,.56,.13]],hr,.058,.01,{mir:true});mane(R,hr,{y1:.52,n:7,r:.085});
  if(s===1)R.add(tor(.248,.018),GOLD,{j:'head',p:[0,1.13,0],r:[PI/2-.2,0,0],m:'g'}).add(new T.OctahedronGeometry(.045).scale(1,1.25,.5),'#3a96f0',{j:'head',p:[0,1.18,.25],m:'s'});
  else{R.add(new T.SphereGeometry(.262,22,10,0,PI*2,0,1.42),ar,{j:'head',p:[0,1.06,-.01],r:[-.2,0,0],s:[1,s>2?1.12:1.04,1],m:'g'}).add(tor(.262,.022),GOLD,{j:'head',p:[0,1.105,0],r:[PI/2-.22,0,0],m:'g'}).add(tube([[0,1.13,.27],[0,1.27,.21],[0,1.35,.04],[0,1.28,-.17]],.024,.02),GOLD,{j:'head',m:'g'}).add(new T.OctahedronGeometry(.05).scale(1,1.3,.5),s>2?'#fff0b0':'#ffb84a',{j:'head',p:[0,1.18,.27],m:'s'});
    for(const a of [-.5,0,.5])R.add(sph(.05,.4,1.3,.4),s>2?'#fff0b0':GOLD,{j:'head',p:[Math.sin(a)*.06,1.38+Math.cos(a)*.03,.02],r:[0,0,-a],m:'g'});}
  R.add(sph(.05,.6,1,1),GOLD,{j:'head',p:[.25,1.13,.02],m:'g',mir:true});
  for(let i=0;i<5;i++)R.add(ell(.036,.2-.022*i,.018),i<3?'#ffffff':'#ffe9e4',{j:'head',p:[.285+.035*i,1.3-.035*i,-.02-.015*i],r:[0,0,-.2-.26*i],mir:true});
  eyes(R,{brow:'#c9973c',browR:s>1?-.18:.05});mouth(R,s>1?'smile':'smile');
  wings(R,P('#ffffff','#fff8ff','#fff2c0'),P('#fff3ea','#e4d0ff','#9ae0ff'),{len:P(.62,.74,.86),n:P(8,9,10),a0:P(-.75,-.95,-1.0),a1:1.15,yaw:.45,m:s>2?'e':'m'});
  if(s>1){pauld(R,ar,{n:s>2?3:2});greave(R,ar);R.add(tor(.09,.014),GOLD,{j:'legL',p:[.105,.25,0],r:[PI/2,0,0],m:'g',mir:'legR'});}
  if(s>2){halo(R,'#ffe070',{r:.16,y:1.5,z:-.2,n:0,r2:.09});for(let i=0;i<9;i++){const a=(i-4)*.4,L=i%2?.22:.38;R.add(cone(.022,L,6),'#ffe070',{j:'head',p:[Math.sin(a)*(.3+L/2),1.3+Math.cos(a)*(.2+L/2),-.24],r:[0,0,-a],m:'e'});}}
  else if(s>1)cape(R,['#33278a','#6a5ae0'],{w:.6,r1:.28,y1:.2});
  R.at(hR,[.1,0,.06],R.w,()=>{const j='armR',m=s>2?'e':s>1?'g':'s',c=P(['#1a5ac0','#5ab8ff'],'#a4b4c4',['#ffb82a','#fff0a0']);R.add(cyl(.019,.019,1.3,10),P('#6a4030','#7a4a34',GOLD),{j,p:[0,.12,0]}).add(ext([[0,.26],[.062,.08],[.034,-.04],[-.034,-.04],[-.062,.08]],.026,.014),c,{j,p:[0,.8,0],m}).add(cone(.026,.12,8),GOLD,{j,p:[0,-.56,0],r:[PI,0,0],m:'g'});for(const y of [.76,.7])R.add(sph(.032,1,.6,1),GOLD,{j,p:[0,y,0],m:'g'});if(s>1)R.add(box(.22,.035,.03,.012),c,{j,p:[0,.78,0],m});});
  R.at([.4,.5,.2],[0,.6,0],P(1,1.05,1.08),()=>{const j='armL';R.add(lathe([[0,.05],[.08,.045],[.18,.015],[.21,-.01]]),P(['#1f5fb8','#3f8ae8'],['#3a3488','#5a50b8'],['#a81c2c','#e03a40']),{j,r:[PI/2,0,0]}).add(tor(.21,.024),GOLD,{j,p:[0,0,-.005],m:'g'}).add(ext([[0,.1],[.025,.025],[.1,0],[.025,-.025],[0,-.1],[-.025,-.025],[-.1,0],[-.025,.025]],.02,.008),s===1?'#fff0b0':GOLD,{j,p:[0,0,.045],m:'g'});for(let i=0;i<4;i++)R.add(box(.022,.09,.012,.005),GOLD,{j,p:[Math.sin(i*PI/2+PI/4*(s>2?0:0))*.155,Math.cos(i*PI/2)*.155,.028],r:[0,0,-i*PI/2],m:'g'});});
},
gumiho(R){
  const s=R.star,P=pick(R),hk=P('#2c2430','#2a2028','#f4f2f8'),o='#f58232',hR=[-.32,.56,.2],hL=[.32,.5,.12],sk=P(['#e48a84','#f8b0a4'],['#6a4290','#8a5cb0'],['#26509c','#3a72c8']);
  human(R,{skin:S.pale,top:'#fffafa',legs:'#ffffff',shoe:P('#fff0ea','#33263c','#3a2a38'),sleeve:P('#f29c94','#fffafa','#fffafa'),hR,hL,style:'cast'});
  R.add(lathe([[.13,.62],[.185,.5],[.25,.3],[.295,.1],[.275,.09]]),sk,{s:[1,1,.9]});
  for(let i=0;i<14;i++){const a=i*PI/7+.1,x=Math.sin(a),z=Math.cos(a)*.9;R.add(tube([[x*.14,.61,z*.14],[x*.19,.5,z*.19],[x*.253,.3,z*.253],[x*.296,.11,z*.296]],.005,.009,6,5),P('#cc6e6c','#4c2c70','#1c3c80'),{ol:0});}
  R.add(tor(.14,.028),P('#fffafa','#d83a78','#e03038'),{p:[0,.62,0],r:[PI/2,0,0],s:[1,.85,1.4]});
  R.add(tube([[-.13,.79,.04],[-.02,.68,.155],[.03,.64,.15]],.022,.022),P('#fff0f0',GOLD,'#2c5cb0')).add(tube([[.13,.79,.04],[.02,.68,.15],[-.03,.64,.145]],.022,.022),P('#fff0f0',GOLD,'#2c5cb0'));
  const r1=P('#c0303a','#22264a','#e03038'),r2=P('#3a2630','#d83a78','#2c5cb0');R.add(sph(.04,1.6,.8,.5),r1,{p:[.055,.655,.16],r:[0,0,.3]}).add(sph(.04,1.6,.8,.5),r1,{p:[-.045,.655,.16],r:[0,0,-.3]}).add(sph(.024),r2,{p:[.005,.65,.178]}).add(box(.034,.28,.014,.007),r1,{p:[.035,.5,.19],r:[-.18,0,.06]}).add(box(.034,.22,.014,.007),r2,{p:[-.015,.53,.182],r:[-.18,0,-.08]});
  if(s>2){R.add(box(.2,.44,.02,.01),'#fffdf6',{p:[0,.36,.225],r:[-.21,0,0]}).add(box(.2,.05,.026,.01),'#e8c888',{p:[0,.165,.268],r:[-.21,0,0]});}
  for(const [H,j,q] of [[hL,'armL',1],[hR,'armR',-1]])R.add(tube([[.2*q,.7,0],[.29*q,.58,H[2]*.4],[H[0]*.97,H[1]+.03,H[2]*.85]],.075,.1,8),P('#f8aca0','#fffafa','#fffafa'),{j}).add(tor(.082,.026),P('#fffafa',GOLD,'#dfe8ff'),{j,p:[H[0]*.965,H[1]+.035,H[2]*.82],r:[1.1,q*.5,0]});
  cap(R,hk,1.95,-.6,.243);fringe(R,hk,{n:8,a:.95,y:1.105,r:.05,tip:.03});mane(R,hk,{n:7,da:.3,y1:.42,r:.09,tip:.03,fl:.25});lock(R,[[.18,1.14,.11],[.23,.98,.12],[.215,.84,.13],[.195,.72,.13]],hk,.045,.016,{mir:true});
  const ear=P(hk,o,'#fffdf8');R.add(cone(.1,.27,4),ear,{j:'head',p:[.145,1.33,-.01],r:[0,PI/4,-.2],s:[1,1,.55],mir:true}).add(cone(.066,.2,4),P(o,'#ffd8c0','#ffb8ac'),{j:'head',p:[.143,1.305,.035],r:[0,PI/4,-.2],s:[1,1,.45],mir:true,ol:0});
  if(s===1){R.add(ext([[0,.05],[.013,.013],[.05,0],[.013,-.013],[0,-.05],[-.013,-.013],[-.05,0],[-.013,.013]],.012,.006),'#ffd86a',{j:'head',p:[.1,1.17,.235],r:[-.2,.4,0],mir:true}).add(sph(.028,1,1.6,1),'#e8303c',{j:'head',p:[.255,1.07,.08],mir:true}).add(cyl(.012,.02,.13,8),'#e8303c',{j:'head',p:[.262,.98,.085],mir:true});}
  if(s===2)R.add(cyl(.011,.011,.6,8),GOLD,{j:'head',p:[0,1.2,-.06],r:[0,0,PI/2-.06],m:'g'}).add(sph(.036),GOLD,{j:'head',p:[.31,1.215,-.06],m:'g'}).add(sph(.036),GOLD,{j:'head',p:[-.31,1.185,-.06],m:'g'}).add(tube([[.2,.6,-.02],[.29,.4,.02],[.31,.18,-.02]],.02,.045,10,7),'#e8407a',{mir:true});
  if(s>2){crown(R,GOLD,{y:1.18,r:.235,n:9,h:.15,gem:'#e83040'});R.add(tube([[.2,.6,-.06],[.3,.4,-.06],[.33,.16,-.08]],.025,.055,10,7),['#4ae0f0','#2f86d8'],{mir:true}).add(tor(.29,.016),GOLD,{p:[0,.72,0],r:[PI/2,0,0],s:[.72,.5,1],m:'g'});for(let i=0;i<13;i++){const a=i*PI*2/13;R.add(sph(.024),'#e8c070',{p:[Math.sin(a)*.293,.14,Math.cos(a)*.263],m:'g'});}}
  eyes(R,{brow:P('#2c2430','#2a2028','#c8c0d0'),browR:.12});mouth(R);
  R.joint('tail',[0,.4,-.17]);const tc=P(['#e8661e',o],['#ee5a1e','#ff7a30'],['#e4e2f2','#ffffff']),tw=P('#fffaf2','#fffaf2','#5ae4f4');
  for(let i=0;i<9;i++){const a=(i-4)*.33,L=.74-.035*Math.abs(i-4),sx=Math.sin(a),cy=Math.cos(a),q=i%2;
    const cv=new T.CatmullRomCurve3([[0,.38,-.16],[sx*L*.5,.36+cy*L*.25,-.36-.05*q],[sx*L*1.02,.42+cy*L*.72,-.42-.06*q],[sx*L*1.16,.46+cy*L*1.18,-.34-.05*q]].map(V)),rad=t=>.028+.1*Math.pow(Math.max(0,Math.sin(PI*Math.pow(t,.8))),.9),sub=(t0,t1,n)=>Array.from({length:n},(_,k)=>cv.getPointAt(t0+(t1-t0)*k/(n-1)).toArray());
    R.add(tube(sub(0,.74,8),1,1,11,9,t=>rad(t*.74)),tc,{j:'tail'}).add(tube(sub(.68,1,6),1,1,8,9,t=>t>.99?.002:rad(.68+t*.32)*(1.06-.06*t)*(t>.6?(1-t)/.4*.75+.25:1)),tw,{j:'tail',m:s>2?'e':'m'});}
  R.add(sph(.075),P('#ff5a96','#ff4a90','#5ae0ff'),{j:'armR',p:[-.34,.72,.24],m:'e'}).add(ext([[0,.05],[.01,.01],[.05,0],[.01,-.01],[0,-.05],[-.01,-.01],[-.05,0],[-.01,.01]],.01,.003),'#ffffff',{j:'armR',p:[-.348,.725,.31],r:[-.3,-.1,0],m:'e'});
  if(s>1)orbit(R,s>2?8:3,s>2?.6:.5,.62,()=>flame(R,s>2?'#2ab8f0':'#ff6ab8',s>2?'#c8fbff':'#ffd0ec',OB,s>2?1.2:.9));
},
banshee(R){
  const s=R.star,P=pick(R),hr=P(['#e2d4c0','#fdf6ea'],['#dccfd0','#fff6f0'],['#ff4ac0','#fbf6ff']),sk=P('#fff4ee','#d8d4f0','#f0dcec'),top=P('#8ccc6a','#5ad4e4','#4a4464');R.style='cast';R.fly=.08;
  human(R,{skin:sk,top:P(['#8ccc6a','#a8d878'],['#4ac8e4','#6ae0e8'],['#3a3454','#4a4464']),sleeve:P('#a8d878','#2f6ac8','#332c4c'),noLegs:true,hL:[.36,.58,.2],hR:[-.36,.58,.2],arm:.045});
  const gn=lathe([[.14,.56],[.165,.44],[.205,.32],[.255,.17],[.31,.0]],0,PI*2,40),p=gn.attributes.position;
  for(let i=0;i<p.count;i++){const a=Math.atan2(p.getX(i),p.getZ(i)),t=Math.max(0,(.44-p.getY(i))/.44),w=s===1?5:7;p.setY(i,p.getY(i)+Math.sin(a*w)*(s===1?.03:.07)*t);const k=1+Math.sin(a*w+1)*.08*t;p.setX(i,p.getX(i)*k);p.setZ(i,p.getZ(i)*k-.08*t*t);}
  gn.computeVertexNormals();R.add(gn,P(['#e4fbf0','#9ad67c'],['#2f5cc8','#5ad8e8'],['#6a3a4c','#463f60']));
  if(s===1)for(const [x,y,h] of [[-.1,.44,.05],[-.02,.4,.1],[.06,.43,.06],[.12,.41,.08]])R.add(ell(.026,h,.02),'#4cc4a4',{p:[x,y-.05,Math.sqrt(.2*.2-x*x)-.002],r:[-.3,x*4,0],ol:0});
  else for(const q of [1,-1])R.add(tube([[.2*q,.71,0],[.31*q,.6,.08],[.37*q,.48,.16],[.4*q,.24,.12]],.075,.012,12,8,t=>1+1.7*t*(1-t)),s>2?['#1e1a30','#443c60']:['#2f5cc8','#3aa8e8'],{j:q>0?'armL':'armR'});
  R.add(tor(.1,.02),P('#2f5a80','#3a9ac8','#2a2440'),{p:[0,.79,.01],r:[PI/2,0,0]}).add(tor(.022,.009),P('#c8d4e0','#c8f4ff','#d8a86a'),{p:[0,.74,.14],m:'g'});if(s>2)R.add(ext([[0,-.12],[.05,.0],[.07,.06],[-.07,.06],[-.05,0]],.012,.005),'#241e38',{p:[0,.7,.155],r:[-.1,0,0]});
  cap(R,hr[1],2.0,-.6,.246);fringe(R,hr[1],{n:7,a:1.0,y:1.11,r:.052,tip:.024});
  for(let i=0;i<9;i++){const a=PI+(i-4)*.38,x=Math.sin(a),z=Math.cos(a),L=P(.86,.92,1.0)-.07*((i*7)%3),f=P(0,.12,.16)*x;lock(R,[[x*.2,1.12,z*.2],[x*.275,.9,z*.27],[x*.3+f,1.1-L*.65,z*.33-.03],[x*.32+f*2.2,1.1-L*.9,z*.36-.08]],hr,.08,.006);}
  if(s!==2)for(let i=0;i<4;i++){const a=PI+(i-1.5)*.5;lock(R,[[Math.sin(a)*.18,1.0,Math.cos(a)*.18],[Math.sin(a)*.24,.6,Math.cos(a)*.26],[Math.sin(a)*.3,.3,Math.cos(a)*.3]],P('#3a5a90',0,'#3ab8f0'),.07,.01);}
  lock(R,[[.18,1.17,.11],[.24,.98,.14],[.225,.76,.15],[.21,.54,.13]],hr,.055,.006,{mir:true});
  eyes(R,{brow:P('#c8bca8','#b8b0cc','#c8a8d8'),browR:-.25,s:1.08});mouth(R,'o');
  if(s===1)R.add(tor(.246,.02),'#2f9aa4',{j:'head',p:[0,1.13,0],r:[PI/2-.17,0,0],s:[1,1,1.5]}).add(tor(.028,.012),'#c8d4e0',{j:'head',p:[0,1.175,.248],m:'g'});
  else crown(R,P(0,'#38c0e0','#1c1828'),{y:1.15,r:.246,n:s>2?11:9,h:s>2?.3:.18,gem:s>2?'#ff8af4':null,m:'s',w:s>2?.026:.04,band:.024});
  if(s>2)halo(R,'#a03ac0',{r:.34,y:1.24,z:-.22,n:14,len:.16,w:.026});
},
haetae(R){
  const s=R.star,P=pick(R),f=P('#5fdba6','#5c9ee0','#4468bc'),b=P('#74e6b6','#ffffff','#ffffff'),bk=P('#3c9c90','#5e587e','#3e3654'),mn=P('#ffd07a','#ffe6a4','#f8cc94'),md=P('#e8883a','#d8a040','#c88040');
  beast(R,{fur:f,belly:b,hind:bk,w:1.12,claw:P('#d8f8ec','#2a2a3a','#e8f0ff')});R.joint('head',[0,.62,.24]).joint('tail',[0,.52,-.42]);
  if(s>1)R.add(sph(.17,1.1,1.25,.6),'#ffffff',{p:[0,.44,.305]});
  R.add(sph(.225,1.08,.96,.95),f,{j:'head',p:[0,.83,.36]}).add(sph(.14,1.15,.68,.82),f,{j:'head',p:[0,.775,.505]}).add(sph(.125,1.14,.5,.8),'#ffffff',{j:'head',p:[0,.735,.51]});
  R.add(sph(.062,1.3,.85,.8),P('#26304a','#26304a','#ff6a58'),{j:'head',p:[0,.848,.605],m:'s'}).add(tube([[-.115,.785,.575],[-.06,.752,.618],[0,.772,.628],[.06,.752,.618],[.115,.785,.575]],.007,.007,14,5),'#2a2030',{j:'head',m:'u'}).add(cone(.019,.05,8),'#ffffff',{j:'head',p:[.075,.735,.605],r:[PI,0,0],mir:true,ol:.3});
  if(s===2)R.add(sph(.045,1,.8,.6),'#8a94e8',{j:'head',p:[0,.735,.61]});
  R.at([0,-.17,.36],0,1,()=>eyes(R,{x:.112,y:1.075,z:.186,s:1.22,brow:null}));
  for(const q of [1,-1])for(let i=0;i<2;i++)curl(R,mn,md,'head',[q*(.075+.085*i),1.02-.01*i,.5-.055*i],.052,q>0?0:PI);
  R.add(tube([[0,1.03,.42],[0,1.15,.43],[0,P(1.26,1.4,1.38),.4]],.052,.005),P(['#e8dcc4','#ffffff'],['#e8dcc4','#ffffff'],['#f09a2a','#ffe27a']),{j:'head',m:'s'});if(s>1)for(let i=0;i<4;i++)R.add(tor(.043-.007*i,.007),s>2?'#c8741a':'#b8a88c',{j:'head',p:[0,1.09+.07*i,.425],r:[PI/2,0,0],ol:0});
  R.add(sph(.085,.7,1.1,.5),f,{j:'head',p:[.235,.98,.32],r:[0,0,-.6],mir:true}).add(sph(.05,.7,1.1,.4),bk,{j:'head',p:[.24,.98,.352],r:[0,0,-.6],mir:true,ol:0});
  for(let k=0;k<3;k++){const n=[9,9,7][k];for(let i=0;i<n;i++){const a=(i-(n-1)/2)*(5.0/n),r=.255+.02*k;curl(R,(i+k)%3===2&&s===1?'#f8a850':mn,md,'head',[Math.sin(a)*r*1.05,.84+Math.cos(a)*r,.29-k*.11],.088,a);}}
  for(let i=0;i<5;i++)curl(R,mn,md,'head',[(i%2?.1:-.1)*(i?1:0),.98-.1*i,.05-.02*i],.09,PI);
  R.add(tor(.17,.026),P('#d83038','#d83038','#a02430'),{p:[0,.59,.33],r:[.55,0,0],s:[1.15,1,1]}).add(tube([[.19,.62,.3],[.235,.5,.33],[.225,.38,.33]],.03,.022),P('#d83038','#d83038','#a02430'),{mir:true}).add(sph(.068),GOLD,{p:[0,.46,.45],m:'g'}).add(box(.012,.055,.03,.004),'#3a2a14',{p:[0,.435,.512],ol:0}).add(sph(.014),'#3a2a14',{p:[0,.46,.516],ol:0});
  for(let i=0;i<5;i++){const a=(i-2)*.42;R.add(tube([[0,.52,-.4],[Math.sin(a)*.12,.68,-.55],[Math.sin(a)*.28,.68+Math.cos(a)*.26,-.52],[Math.sin(a)*.3,.66+Math.cos(a)*.36,-.42]],.065,.008),P(i%2?md:mn,i%2?'#e87a3a':'#f09a4a',i%2?'#ff5a1a':'#ffb02a'),{j:'tail'});}
  if(s>1){for(const [n,x,z] of [['legFL',.153,.255],['legFR',-.153,.255],['legBL',.165,-.265],['legBR',-.165,-.265]])R.add(cyl(.086,.082,.075),n[3]==='B'&&s<3?'#8a5a44':P(0,'#c8904a',GOLD),{j:n,p:[x,.15,z],m:'g'});for(let i=0;i<2;i++)R.add(tor(.226,.028,PI),s>2?'#b02a34':'#8a5a44',{p:[0,.45,-.06-.16*i],s:[1.1,1.06,1.5]});}
  if(s>2){for(let i=0;i<15;i++){const a=(i/14-.5)*4.6;flame(R,'#ffd43a','#ff3a18',{j:'head',p:[Math.sin(a)*.36,.86+Math.cos(a)*.33,.13-.06*(i%2)],r:[0,0,-a*.35]},1.5+.5*Math.cos(a));}for(let i=0;i<4;i++)flame(R,'#ffd43a','#ff3a18',{p:[0,.7-.02*i,0-.12*i]},1.7);}
  R.headC=[0,.86,.34];
},
bastet(R){
  const s=R.star,P=pick(R),k=P('#3c3a4c','#423e4c','#1e2230'),hR=[-.35,.5,.18],hL=[.35,.5,.18],dr=P(['#3a72b4','#4c8ed0'],['#2446a8','#3a68d8'],['#e8e4f0','#ffffff']);
  human(R,{skin:k,top:dr,legs:k,shoe:k,hR,hL,arm:.05});
  R.add(sph(.17,1,.55,.82),k,{p:[0,.73,0]}).add(lathe([[.155,.5],[.175,.4],[.195,.25],[.21,.13],[.19,.13]]),dr,{s:[1,1,.85]});
  R.add(box(.075,.35,.02,.008),P('#ffd23a',GOLD,GOLD),{p:[0,.3,.172],r:[-.06,0,0],m:'g'});if(s>2)R.add(box(.03,.35,.026,.008),'#2f5cb8',{p:[0,.3,.175],r:[-.06,0,0]});belt(R,GOLD,.16,.48);
  collar(R,GOLD,P('#e23a34','#2f5cb8','#2f5cb8'));for(let i=0;i<22;i++){const a=i*PI/11;R.add(box(.03,.06,.012,.005),i%2?'#ffd86a':'#f0b030',{p:[Math.sin(a)*.232,.69,Math.cos(a)*.2],r:[-.3*Math.cos(a),a,0],ol:.3});}
  R.add(sph(.218,1.06,.94,.94),k,{j:'head',p:[0,1.03,0]}).add(sph(.08,1.3,.7,.75),k,{j:'head',p:[0,.95,.165],ol:0}).add(sph(.017,1.3,.8,.8),P('#e88a8a','#e88a8a','#2a2a3a'),{j:'head',p:[0,.985,.226],m:'u'});
  for(const q of [1,-1])R.add(tube([[0,.968,.226],[.02*q,.945,.224],[.05*q,.95,.212]],.0045,.0045,8,5),s>2?'#5ae8d0':'#15121c',{j:'head',m:'u'});
  R.add(cone(.115,.28,18),k,{j:'head',p:[.135,1.27,-.01],r:[.05,0,-.17],s:[1,1,.55],mir:true}).add(cone(.075,.2,16),P('#f07a64','#e07a80','#e07a80'),{j:'head',p:[.133,1.255,.036],r:[.05,0,-.17],s:[1,1,.4],mir:true,ol:0});
  R.add(tor(.04,.011),GOLD,{j:'head',p:[.232,1.16,.02],r:[0,.4,0],m:'g',mir:true});
  const ec=P('#ffe04a','#ffd83a','#4affd0');R.add(sph(.056,1,1.08,.4),s===1?'#fff6b0':ec,{j:'head',p:[.09,1.045,.182],r:[0,.35,0],m:s>2?'e':'u',mir:true}).add(sph(.034,.55,1.5,.5),s>2?'#0c3a40':'#1c1420',{j:'head',p:[.085,1.045,.2],r:[0,.35,0],m:'u',mir:true}).add(sph(.012),'#ffffff',{j:'head',p:[.1,1.075,.212],m:'u',mir:true});
  if(s===1)R.add(sph(.04,1,1.1,.4),'#ffb81a',{j:'head',p:[.088,1.04,.19],r:[0,.35,0],m:'u',mir:true});
  for(const y of [.94,.965])R.add(cyl(.0035,.0035,.17,4),s>2?'#7af0dc':'#e8e4f0',{j:'head',p:[.17,y,.175],r:[0,.3,PI/2+(y-.95)*9],mir:true,ol:0});
  if(s===1)R.add(tor(.225,.022),GOLD,{j:'head',p:[0,1.125,0],r:[PI/2-.14,0,0],s:[1,1,1.4],m:'g'}).add(sph(.026),GOLD,{j:'head',p:[0,1.16,.222],m:'g'});
  else{R.add(lathe([[.226,.0],[.238,.1],[.2,.17],[.0,.2]]),GOLD,{j:'head',p:[0,1.11,-.005],r:[-.12,0,0],m:'g'}).add(tor(.232,.02),'#d8901e',{j:'head',p:[0,1.12,0],r:[PI/2-.12,0,0],m:'g'}).add(tube([[0,1.14,.23],[0,1.24,.25],[0,1.3,.2],[0,1.33,.23]],.026,.02),s>2?GOLD:'#2f7ae0',{j:'head',m:'s'});curl(R,GOLD,'#b8791a','head',[.235,1.18,.06],.045);curl(R,GOLD,'#b8791a','head',[-.235,1.18,.06],.045);pauld(R,GOLD,{n:3,k:1.12,trim:'#ffd977'});}
  for(const [H,j] of [[hL,'armL'],[hR,'armR']]){bracer(R,H,j);for(const e of [-.035,0,.035])R.add(cone(.014,P(.1,.15,.17),8),P('#ffffff','#d4dce8','#4ae8cc'),{j,p:[H[0]+e,H[1]-.02,H[2]+.09],r:[PI/2+.35,0,0],m:'s'});}
  R.joint('tail',[0,.42,-.14]);R.add(tube([[0,.42,-.14],[.05,.25,-.34],[.2,.35,-.46],[.17,.62,-.42],[.24,.76,-.4]],.036,.024),k,{j:'tail'});
  if(s>2){R.add(sph(.135,1,1,.35),'#ffe04a',{j:'head',p:[0,1.5,-.04],m:'e'}).add(tube([[-.05,1.32,-.04],[-.16,1.4,-.04],[-.17,1.54,-.04],[-.14,1.66,-.04]],.028,.008),GOLD,{j:'head',m:'g',mir:true});
    for(let i=0;i<11;i++){const a=(i-5)*.42,L=i%2?.16:.3;R.add(cone(.045,L,5),'#fff4c0',{j:'head',p:[Math.sin(a)*(.32+L/2),1.12+Math.cos(a)*(.28+L/2),-.24],r:[0,0,-a],m:'e'});}
    wings(R,'#ffa03a','#48d8b0',{at:[.1,.72,-.13],len:.82,n:10,a0:-.95,a1:.75,yaw:.35});wings(R,'#ff6a50','#3a8af0',{at:[.1,.7,-.105],len:.5,n:7,a0:-.8,a1:.6,yaw:.35,j:'wingL2',jr:'wingR2'});}
},
artemis(R){
  const s=R.star,P=pick(R),hL=[.36,.62,.2],hR=[-.3,.5,.14],hair=P(['#b43a90','#e268a4'],['#8a4a9c','#b46cb8'],['#dcd8ea','#fffdf8']),sk=P(['#c4d0f8','#ffffff'],['#4a90dc','#78b8f0'],['#26386c','#3c5490']);
  human(R,{skin:S.pale,top:P('#ffffff','#a8b8c8','#ffc848'),legs:P(S.pale,'#2c4a80',S.pale),shoe:P('#5470a8','#b4c0cc',S.pale),sleeve:P(S.pale,S.pale,'#2c4080'),hL,hR,style:'bow'});
  skirt(R,sk,.158,.265,.2);stripes(R,P('#a8b8e8','#3a78c0','#1c2c58'),12,{r1:.158,r2:.265,y2:.2,w:.006});belt(R,P('#3c4260','#b4c0cc',GOLD),.166,.46,1,s===1?'m':'g');if(s>2)hem(R,GOLD,.265,.2);
  if(s===1){R.add(lathe([[.09,.07],[.15,.03],[.2,-.035],[.195,-.055]]),'#a8743a',{p:[0,.765,0],s:[1,1,.84]}).add(sph(.036,1,1.2,.5),'#ffd23a',{p:[0,.73,.155],m:'g'}).add(tube([[-.15,.77,.03],[-.03,.62,.152],[.13,.47,.14]],.026,.026),'#8a5038').add(box(.09,.07,.04,.015),'#8a5038',{p:[.12,.45,.17]});
    for(const y of [.12,.17,.22])R.add(tor(.077,.012),'#8a5038',{j:'legL',p:[.104,y,.004],r:[PI/2,0,0],mir:'legR'});}
  else{plate(R,P(0,'#c0ccd8','#ffc03a'));R.add(crescent(.062,.058,.024,.02),P(0,GOLD,'#b86a1a'),{p:[0,.69,.165],r:[-.1,0,.6],m:'g'});pauld(R,P(0,'#c0ccd8','#3a5490'),{n:2,trim:P(0,'#e4ecf4',GOLD),k:s>2?.95:1,m:s>2?'m':'g'});if(s<3)greave(R,'#c0ccd8');else for(const y of [.1,.15,.2])R.add(tor(.079,.018),y===.15?'#ffffff':GOLD,{j:'legL',p:[.104,y,.004],r:[PI/2,0,0],mir:'legR',m:'g'});
    cape(R,s>2?['#141428','#2c2c4c']:['#54348a','#8a5cc0'],{y0:.79,y1:.16,r1:.33,w:.95});if(s>2)for(let i=0;i<9;i++){const a=PI+(i-4)*.42;R.add(sph(.07,1,.85,1),'#fffaf2',{p:[Math.sin(a)*.22,.8,Math.cos(a)*.15-.01]});}}
  cap(R,hair[1],1.9,-.62,.244);fringe(R,hair,{n:6,a:1.05,part:.2,y:1.07,r:.052,tip:.01});lock(R,[[.18,1.14,.12],[.25,.96,.12],[.225,.78,.13]],hair,.045,.006,{mir:true});
  if(s===1){R.add(sph(.1),hair[1],{j:'head',p:[.1,1.22,-.2]}).add(tor(.06,.018),GOLD,{j:'head',p:[.12,1.23,-.2],r:[0,.9,0],m:'g'});for(const [x,y,z,e] of [[.3,1.32,-.3,1.12],[.34,1.24,-.32,.98],[.26,1.2,-.36,.86]])lock(R,[[.12,1.22,-.2],[x,y,z],[x+.08,(y+e)/2,z-.04],[x+.02,e,z+.02]],hair,.075,.004);mane(R,hair,{n:5,da:.42,y1:.84,r:.07,fl:.25});}
  else mane(R,hair,{n:7,y1:P(0,.4,.66),r:.09,fl:.29});
  if(s<3){R.add(tor(.246,.015),GOLD,{j:'head',p:[0,1.135,0],r:[PI/2-.2,0,0],m:'g'});for(let i=0;i<9;i++){const a=(i-4)*.36;R.add(sph(.02),'#e8a030',{j:'head',p:[Math.sin(a)*.25,1.135+.05*Math.cos(a),Math.cos(a)*.247],m:'g',ol:.3});}R.add(crescent(.115,.105,.045,.026),'#ffcf3a',{j:'head',p:[0,1.345,.2],m:'g'}).add(sph(.024,1,1.4,.6),'#48b4f0',{j:'head',p:[0,1.12,.246],m:'s'});if(s===2)R.add(tor(.035,.012),GOLD,{j:'head',p:[0,1.37,.2],m:'g'});}
  else crown(R,GOLD,{y:1.17,r:.24,n:9,h:.17,gem:'#d83a40'});
  eyes(R,{brow:P('#8a2a70','#6a3a80','#a89ab8'),browR:P(-.2,.25,-.1)});mouth(R,'flat');
  if(s<3)quiver(R,['#5a3426','#8a5038'],GOLD,'#dfe8ff');bow(R,'armL',hL,P(['#1f9ad0','#5ad4f0'],['#3ab0c8','#9aecf4'],['#a8642a','#e8a84a']),{h:P(.46,.52,.58),tip:P('#2a86c8','#b4c0cc',GOLD),str:'#e8f4ff'});bracer(R,hR,'armR',P(S.pale,'#2f6ab8',GOLD),s>2?'g':'m');
  if(s>2){R.add(crescent(.46,.43,.12,.03),'#ffef9a',{j:'head',p:[0,1.14,-.27],r:[0,0,-.7],m:'e'});orbit(R,8,.6,.62,i=>R.add(ext([[0,.07],[.014,.014],[.05,0],[.014,-.014],[0,-.07],[-.014,-.014],[-.05,0],[-.014,.014]],.012,.004),i%2?'#ffffff':'#ffe89a',{...OB,s:i%2?.7:1,m:'e'}));}
},
leprechaun(R){
  const s=R.star,P=pick(R),gr=P('#5cc44c','#3fae48','#f4823a'),dk=P('#42a03a','#2c8a38','#e06a28'),or='#ff6c2c',hg=P(['#4cae44','#6ed05c'],['#2f9a42','#44b852'],['#e0982a','#ffd04a']),hL=[.3,.47,.2],hR=[-.34,.6,.18],bt=P('#2f4a7c','#a8684a','#7a4636');
  human(R,{skin:'#ffdfc6',top:[dk,gr],legs:P('#ffffff','#6a4a58','#3a9a4a'),shoe:bt,sleeve:gr,hL,hR,belly:.045,style:'throw'});
  R.add(lathe([[.185,.5],[.215,.4],[.245,.28],[.23,.28]]),[dk,gr],{s:[1,1,.9]});belt(R,P('#6a3a2c','#6a3a2c','#2a2228'),.2,.47,1,'m');R.add(box(.1,.085,.03,.01),GOLD,{p:[0,.47,.185],m:'g'}).add(box(.05,.04,.034,.005),'#6a3a2c',{p:[0,.47,.189],ol:0});
  R.add(cyl(.085,.08,.06),P('#3a62b0',bt,'#2c8a3e'),{j:'legL',p:[.105,.18,.002],mir:'legR'});for(const y of [.4,.57,.68])R.add(sph(.023,1,1,.6),P('#ffd23a',GOLD,'#3a8ae0'),{p:[0,y,y<.5?.205:y>.6?.155:.176],m:'s'});
  if(s===2)hem(R,GOLD,.243,.29).add(box(.022,.3,.02,.006),GOLD,{p:[0,.64,.165],m:'g'});
  cap(R,or,1.85,-.55,.243);fringe(R,or,{n:9,a:1.15,y:1.1,r:.046,tip:.028});mane(R,['#e4501c',or],{n:7,y1:.86,r:.075,fl:.25,tip:.03});bigBeard(R,['#ee521e','#ff7636'],{w:.18,len:.3,nose:'#ffcfb0'});R.add(sph(.05,.6,1,.8),'#ffdfc6',{j:'head',p:[.24,1.0,0],mir:true});
  eyes(R,{y:1.045,brow:'#d8481a'});
  R.at([0,1.14,-.03],[-.14,0,.05],1,()=>{const j='head';R.add(cyl(.35,.35,.03,28),hg[1],{j,p:[0,.05,0]}).add(lathe([[0,.42],[.215,.42],[.222,.4],[.19,.2],[.205,.05]]),hg,{j,m:s>2?'g':'m'}).add(cyl(.203,.214,.08,24),P('#e84030',GOLD,'#2c9a44'),{j,p:[0,.105,0]});if(s===1)R.add(box(.09,.085,.03,.01),'#ffd23a',{j,p:[0,.105,.205],m:'g'});
    if(s>1)R.add(tor(.35,.018),GOLD,{j,p:[0,.05,0],r:[PI/2,0,0],m:'g'}).add(tor(.216,.016),GOLD,{j,p:[0,.415,0],r:[PI/2,0,0],m:'g'}).add(tube([[-.19,.12,.08],[-.29,.28,.02],[-.29,.46,-.03],[-.24,.58,-.05]],.028,.012,12,7,t=>1+2.4*t*(1-t)),s>2?['#c8302a','#ff6a50']:['#dfe8f0','#ffffff'],{j});
    if(s!==2){for(let i=0;i<4;i++)R.add(sph(.042,1,1,.35),'#28c050',{j,p:[.1+Math.cos(i*PI/2+.78)*.04,.28+Math.sin(i*PI/2+.78)*.04,.17],r:[0,.5,0]});R.add(tube([[.1,.26,.18],[.115,.2,.19]],.008,.008,4,5),'#28c050',{j});}});
  if(s>1)cape(R,s>2?['#1f7a3a','#3ac45c']:['#c8862a','#ffc83a'],{w:.95,r1:.34,y1:s>2?.5:.3});
  R.at([.3,.4,.24],0,s>2?1.1:1,()=>{const j='armL',c=P('#7a4636','#33304a',GOLD);R.add(lathe([[0,-.12],[.09,-.115],[.14,-.03],[.13,.05],[.105,.08],[.135,.1],[.115,.105]]),c,{j,m:s>2?'g':'s'}).add(sph(.112,1,.5,1),'#ffc83a',{j,p:[0,.1,0],m:'g'}).add(tor(.12,.012,PI),'#3a2a30',{j,p:[0,.1,0]});if(s===2)R.add(sph(.026,1,1,.4),'#ff7a8a',{j,p:[.022,-.01,.137],ol:0}).add(sph(.026,1,1,.4),'#ff7a8a',{j,p:[-.018,-.01,.137],ol:0}).add(cone(.034,.05,8),'#ff7a8a',{j,p:[.002,-.04,.135],r:[PI,0,0],s:[1,1,.4],ol:0});
    for(let i=0;i<9;i++)R.add(cyl(.036,.036,.013,12),i%2?'#ffe06a':'#ffb82a',{j,p:[Math.cos(i*.9)*.065,.148+.01*(i%3),Math.sin(i*.9)*.065],r:[i*.7,i,.5],ol:.5});});
  R.add(cyl(.07,.07,.02,16),'#ffd23a',{j:'armR',p:[-.35,.72,.22],r:[PI/2,0,.3],m:'g'}).add(tor(.045,.008),'#e8982a',{j:'armR',p:[-.35,.72,.233],ol:0});
  if(s>2)['#ff4a4a','#ff9a3a','#ffe04a','#6ade5a','#4ab0ff','#9a6aff'].forEach((c,i)=>R.add(tor(.68-.042*i,.022,PI,32),c,{j:'root',p:[0,.3,-.28],s:[1,1.45,1],m:'e'}));
  R.size=.92;
},
loki(R){
  const s=R.star,P=pick(R),hr=P(['#c02c34','#ff5a34'],['#b02a34','#f8562e'],['#c0201c','#ff5a2a']),pu=P('#9058b8','#8a50b8','#2f7a50'),dp=P('#6a3c94','#6a3c94','#1c5a40'),pn=P('#e8503c','#eaa64c','#174a38'),hL=[.34,.6,.2],hR=[-.34,.54,.18],sn=P('#6ee23e','#6ef05a','#5af0a0');
  human(R,{skin:S.pale,top:[dp,pu],legs:P('#3c486c','#33406a','#4a3c6a'),shoe:P('#48587c',S.pale,'#33304a'),sleeve:pu,hL,hR,style:'cast'});
  R.add(lathe([[.165,.48],[.2,.36],[.245,.19],[.225,.19]]),[dp,pu],{s:[1,1,.86]});hem(R,P('#ffb84a',GOLD,GOLD),.245,.19,'m');belt(R,GOLD,.17,.46);
  R.add(box(P(.075,.17,.13),.2,.022,.01),pn,{p:[0,.63,.15],r:[.02,0,0]}).add(box(P(.075,.08,.13),.27,.022,.01),pn,{p:[0,.325,.208],r:[-.2,0,0]});for(const q of [1,-1])R.add(tube([[q*P(.045,.09,.07),.73,.15],[q*P(.045,.09,.07),.54,.16]],.007,.007,3,5),'#ffc84a',{ol:0}).add(tube([[q*P(.045,.048,.07),.45,.182],[q*P(.045,.048,.07),.2,.234]],.007,.007,3,5),'#ffc84a',{ol:0});
  for(const [H,j] of [[hL,'armL'],[hR,'armR']])R.add(tor(.076,.03),P('#e8503c','#ffc04a',GOLD),{j,p:[H[0]*.79,.62,H[2]*.3-.01],r:[1.2,0,0]});R.add(tor(.11,.032),P('#3c3a5c','#3c3a5c',GOLD),{p:[0,.79,0],r:[PI/2,0,0]});
  cape(R,P(['#33385c','#525a88'],['#262c50','#3c4676'],['#4a2c74','#7a50b8']),{w:1.0,r1:.36,y1:.12});
  cap(R,hr[1],1.85,-.62,.246);
  // swept-back flame hair
  for(let r=0;r<3;r++){const n=[5,6,5][r];for(let i=0;i<n;i++){const a=(i-(n-1)/2)*(.52-.03*r),x=Math.sin(a),k=Math.cos(a),h=[.17,.16,.08][r];lock(R,[[x*.12,1.2+.04*k-.03*r,.07-.12*r],[x*.22,1.27+h*k*.55-.03*r,.0-.16*r],[x*(.33+.02*r),1.24+h*k*1.35-.06*r,-.07-.19*r]],hr,.075,.003);}}
  for(const q of [1,-1])for(let i=0;i<4;i++){const y=1.17-.1*i;lock(R,[[q*.18,y,.02-.05*i],[q*(.27),y-.03,-.02-.05*i],[q*(.355-.02*Math.abs(i-1)),y-.05-.03*i,-.05-.06*i]],hr,.07,.003);}
  for(let i=0;i<6;i++){const a=PI+(i-2.5)*.45;lock(R,[[Math.sin(a)*.2,1.05,Math.cos(a)*.2],[Math.sin(a)*.28,.9,Math.cos(a)*.28],[Math.sin(a)*(.33+.05*(i%2)),.74+.05*(i%2),Math.cos(a)*.37]],hr,.08,.004);}
  lock(R,[[.03,1.26,.12],[-.08,1.23,.22],[-.19,1.09,.2]],hr[1],.055,.006);lock(R,[[.02,1.26,.12],[.11,1.22,.21],[.2,1.09,.17]],hr[1],.05,.006);lock(R,[[0,1.26,.13],[-.01,1.2,.235],[-.05,1.12,.24]],hr[1],.042,.004);
  if(s<3){R.add(tube([[-.21,1.13,.12],[-.1,1.17,.215],[0,1.13,.25],[.1,1.17,.215],[.21,1.13,.12]],.018,.018),P(GOLD,'#a8e84a',GOLD),{j:'head',m:'g'});R.add(ext([[0,-.05],[.1,.03],[.03,.09],[0,.03]],.02,.008),GOLD,{j:'head',p:[.235,1.12,.06],r:[0,1.2,0],m:'g',mir:true});}
  else for(let i=0;i<7;i++){const a=(i-3)*.36;R.add(cone(.022,.2+.04*(i%2),6),'#f0e060',{j:'head',p:[Math.sin(a)*.24,1.3+.05*Math.cos(a),.1*Math.cos(a)],r:[.1,0,-a*.7],m:'g'});}
  eyes(R,{brow:'#a02a1c',browR:-.3});R.add(tube([[-.035,.93,.196],[0,.92,.204],[.05,.945,.194]],.0052,.0052,8,5),'#8a3a38',{j:'head',m:'u'});
  if(s<3){R.add(tube([[-.3,.62,.02],[-.27,.76,-.08],[0,.82,-.15],[.24,.78,-.06],[.2,.74,.12],[0,.7,.2],[-.2,.74,.14]].slice(1),.03,.036,30,8),[P('#3aae3c','#3aae3c'),sn],{m:'s'}).add(tube([[.2,.78,.1],[.3,.76,.2],[.4,.66,.24],[.42,.5,.2],[.36,.42,.18]],.036,.012,18,8),[P('#3aae3c','#3aae3c'),sn],{m:'s'}).add(sph(.058,1.1,.75,1.35),sn,{p:[.26,.8,.24],r:[0,.7,0],m:'s'}).add(sph(.013),'#1c1020',{p:[.25,.835,.29],ol:0}).add(sph(.013),'#1c1020',{p:[.305,.835,.255],ol:0});}
  if(s===2)R.add(tube([[-.33,.5,.16],[-.38,.3,.14],[-.3,.08,.16],[.1,.05,.27],[.34,.05,.05],[.1,.06,-.28],[-.3,.06,-.12],[-.44,.06,.12]],.022,.04,40,8),['#3aae3c',sn],{j:'root',m:'s'}).add(sph(.056,1.3,.7,1),sn,{j:'root',p:[-.47,.075,.17],m:'s'});
  if(s>1){pauld(R,GOLD,{n:3,k:1.1,trim:'#ffd977'});flame(R,'#1ec88a','#a8ffd0',{j:'armR',p:[-.35,.69,.22]},1.15);}if(s>2){flame(R,'#1ec88a','#a8ffd0',{j:'armL',p:[.35,.74,.24]},1.25);greave(R,'#4a3c6a',1,'m');R.add(tor(.09,.018),GOLD,{j:'legL',p:[.105,.2,0],r:[PI/2,0,0],m:'g',mir:'legR'});R.joint('tail',[0,.3,-.25]);
    R.add(tube([[.34,.05,.14],[.44,.07,-.2],[.1,.1,-.46],[-.35,.14,-.38],[-.42,.5,-.34],[.0,.95,-.46],[.36,1.35,-.46],[.32,1.78,-.34],[.04,1.86,-.1]],.03,.09,50,10),['#1ed8a0','#a0f05a'],{j:'tail',m:'s'}).add(sph(.12,1,.72,1.4),'#a0f05a',{j:'tail',p:[.0,1.85,.02],m:'s'}).add(sph(.075,1,.6,1.5),'#a0f05a',{j:'tail',p:[-.01,1.81,.14],m:'s'}).add(sph(.022),'#ffffff',{j:'tail',p:[.07,1.9,.1],m:'e',mir:true}).add(cone(.018,.08,6),'#ffffff',{j:'tail',p:[.045,1.75,.2],r:[PI,0,0],m:'s',mir:true});for(let i=0;i<5;i++)R.add(cone(.03,.13,5),'#3af0b0',{j:'tail',p:[.06+.07*i,1.94-.01*i*i,-.08-.06*i],r:[-.9,0,-.3]});}
},
jotun(R){
  const s=R.star,P=pick(R),sk=P('#5cb8f0','#4c8ede','#3f66c8'),hR=[-.46,.48,.14],hL=[.46,.44,.12],w='#ffffff',cy=P(['#28b8d0','#8af4f8'],['#6ac8ee','#d8fbff'],['#1ec0e0','#7af6ff']),ic=(r,h)=>new T.ConeGeometry(r,h,5);
  human(R,{skin:sk,top:sk,legs:sk,shoe:P(sk,'#ffffff','#e8b468'),b:1.38,arm:.085,hR,hL,neck:.1});
  R.add(sph(.11,1.15,.75,.5),P('#74c8f8','#64a4ee','#5078d8'),{p:[.095,.68,.12],mir:true,ol:.4});
  skirt(R,P(['#6e6474','#8e8494'],['#2a3870','#40549c'],['#20284e','#34407a']),.21,.28,.22);belt(R,P('#8a5040','#ffffff',GOLD),.215,.46,1.08,s>2?'g':'m');R.add(P(ext([[-.05,.03],[.05,.03],[0,-.05]],.02,.008),new T.OctahedronGeometry(.055).scale(1,1.3,.5),sph(.045,1,1,.5)),P('#ffd23a','#6ae0f8','#4ab8f8'),{p:[0,.46,.205],m:'s'});
  if(s===2){flap(R,'#3a4c94',{w:.16,h:.2,y:.33,z:.228});R.add(new T.OctahedronGeometry(.06).scale(.8,1.4,.15),w,{p:[0,.33,.245],r:[-.2,0,0],ol:0}).add(cyl(.225,.23,.12),'#8a5a4a',{p:[0,.57,0],s:[1.05,1,.75]});for(let i=0;i<12;i++){const a=i*PI/6;R.add(sph(.05),w,{p:[Math.sin(a)*.245,.465,Math.cos(a)*.2]});}}
  if(s>2)R.add(cyl(.262,.235,.13),'#e8b050',{p:[0,.64,0],s:[1,1,.74]}).add(new T.OctahedronGeometry(.07).scale(1,1.2,.5),'#ffd88a',{p:[0,.65,.19],m:'g'});
  for(let i=0;i<9;i++){const a=i*PI*2/9;R.add(sph(.07,.95,P(1.25,1,1.3),.7),P(['#c8a890','#fff4e2'],w,['#d8943a','#ffd07a']),{p:[Math.sin(a)*.27,.225,Math.cos(a)*.235]});}
  // fur, shoulders
  if(s<3)for(const q of [1,-1]){R.add(ext([[0,.06],[.18,.05],[.22,-.1],[.15,-.04],[.1,-.12],[.05,-.03]],.05,.015),P('#e8dcd4',w),{p:[q*.2,.84,-.06],r:[.1,q>0?0:PI,0]});for(let i=0;i<3;i++)R.add(ic(.05,.2-.03*i),cy,{p:[q*(.2+.08*i),.9-.03*i,-.07],r:[-.2,i,-q*(.2+.3*i)],m:'s'});}
  else{pauld(R,'#e8b050',{b:1.42,k:1.25,n:2,spike:'#ffd88a'});for(let i=0;i<4;i++)R.add(ic(.07,.34),['#a8d8f0',w],{p:[(i-1.5)*.17,.84,-.2],r:[-.5,i,-(i-1.5)*.5],m:'s'});}
  if(s===2)for(const q of [1,-1])for(let i=0;i<4;i++)R.add(sph(.055-.005*i),w,{p:[q*(.2+.012*i),.8-.075*i,.13+.015*i]});
  cap(R,P(['#d8ccc4','#fdf6ea'],w,sk),1.5,-.35,.25);
  if(s===1){R.add(tor(.245,.036),'#fdf6ea',{j:'head',p:[0,1.12,0],r:[PI/2-.2,0,0]});for(let k=0;k<2;k++)for(let i=0;i<7;i++){const a=(i-3)*.46;R.add(ic(.05,.27-.03*Math.abs(i-3)-.04*k),cy,{j:'head',p:[Math.sin(a)*.2,1.27+.06*Math.cos(a)-.02*Math.abs(i-3),.02-.13*k],r:[-.15-.4*k,i,-a*.85],m:'s'});}for(const q of [1,-1])for(let i=0;i<3;i++)R.add(ic(.04,.16),cy,{j:'head',p:[q*(.25+.01*i),1.05-.1*i,-.04],r:[0,i,-q*(1.9-.1*i)],m:'s'});}
  else{crown(R,P(0,w,'#d89a5a'),{y:1.13,r:.248,n:0,band:.04,m:'m'});for(let i=0;i<11;i++){const a=i*PI*2/11,h=(s>2?.32:.26)*(.72+.28*Math.cos(a*3+.2));R.add(ic(.045,h),s>2?cy:i%2?cy:['#e8f4fa',w],{j:'head',p:[Math.sin(a)*.25,1.17+h/2,Math.cos(a)*.25],r:[Math.cos(a)*.12,0,-Math.sin(a)*.12],m:'s'});}if(s>2)R.add(ic(.09,.3),[w,'#e8fbff'],{j:'head',p:[0,1.38,-.06],m:'s'});}
  for(let i=0;i<9;i++){const x=(i-4)*.047;R.add(ic(.042,.27-.04*Math.abs(i-4)),s>2?['#8ae8f8','#f4feff']:[P('#e8f4ff','#eef6ff',0),w],{j:'head',p:[x,.835+.018*Math.abs(i-4),.18-.014*Math.abs(i-4)],r:[PI-.1,i,x],m:'m'});}
  R.add(tube([[0,.95,.225],[.07,.955,.215],[.15,.91,.16]],.034,.012),w,{j:'head',mir:true});
  eyes(R,{y:1.05,x:.082,glow:'#ffffff',brow:w,browR:-.22,s:.95});
  for(const [H,j] of [[hL,'armL'],[hR,'armR']])R.add(cyl(.09,.085,.07),P('#8a5040','#8a5040','#e8b050'),{j,p:[H[0]*.985,H[1]+.09,H[2]-.03],r:[-.25,0,.12*Math.sign(H[0])],m:s>2?'g':'m'});
  R.at(hR,[.1,0,.14],R.w,()=>{const j='armR',hd=P(['#b83a34','#e8564a'],['#5ac0ea','#c8f6ff'],['#5ac8f0','#d8fbff']);R.add(cyl(.032,.026,.95,8),P('#4a4a78','#7a4a3c','#4a9ae0'),{j,p:[0,0,0]});R.add(new T.CylinderGeometry(.12,.085,.36,6),hd,{j,p:[0,.55,0],m:'s'}).add(new T.ConeGeometry(.12,.22,6),cy,{j,p:[0,.84,0],m:'s'});if(s===1)R.add(new T.CylinderGeometry(.126,.12,.04,6),'#c8923a',{j,p:[0,.72,0]});
    for(let i=0;i<9;i++){const a=i*2.4,y=.42+.035*i;R.add(ic(.038,.19),cy,{j,p:[Math.sin(a)*.16,y,Math.cos(a)*.16],r:[Math.cos(a)*1.3,0,-Math.sin(a)*1.3],m:'s'});}});
  R.size=1.08;
},
heracles(R){
  const s=R.star,P=pick(R),sk=P('#f4bc94','#f0b48c','#b8745a'),sh=P('#e8a47c','#e09c74','#9c5c48'),ln=P('#ffce48','#ffa83c','#ffd040'),md=P(['#e85a28','#ff8a3a'],['#c8481e','#f0682c'],['#d8941e','#ffc02e']),hR=[-.42,.5,.14],hL=[.42,.46,.12];
  human(R,{skin:sk,top:sk,shoe:P(sk,'#ffc83a',GOLD),b:1.24,arm:.078,hR,hL,neck:.09});
  R.add(sph(.105,1.15,.75,.55),P('#fac8a2','#f8c09a','#c8846a'),{p:[.088,.69,.12],mir:true,ol:.45});for(const y of [.53,.585])R.add(sph(.045,1.1,.7,.45),P('#fac8a2','#f8c09a','#c8846a'),{p:[.045,y,.137],mir:true,ol:.3});
  skirt(R,P(['#e8703a','#ff9a50'],['#6a3426','#8a4a34'],['#d8901e','#ffc83a']),.195,.275,.22);if(s===1)R.add(ext([[-.09,.1],[.1,.1],[.1,-.1],[-.06,-.14]],.02,.006),'#8a5044',{p:[.06,.35,.215],r:[-.24,.2,0]});else stripes(R,P(0,GOLD,'#b8741a'),P(0,10,16),{r1:.195,r2:.275,y2:.22,w:P(0,.02,.008)});if(s>1)hem(R,P(0,GOLD,'#ffd977'),.275,.22);
  belt(R,P('#8a4a34',GOLD,GOLD),.195,.455,1.06,s>1?'g':'m');R.add(sph(.05,1,1,.5),P('#2f5ab8','#e02a30','#ffe48a'),{p:[0,.455,.18],m:'s'}).add(tor(.054,.013),P('#c8a08a',GOLD,GOLD),{p:[0,.455,.187],m:'g'});
  cape(R,P(['#b02430','#f04a4a'],['#a81c28','#ec3a3a'],['#a82020','#f04a3a']),{w:.95,r0:.23,r1:.34,y0:.82,y1:.14});
  if(s===1)R.add(tube([[.24,.82,-.05],[.17,.77,.12],[.04,.67,.18]],.06,.04),ln,{mir:true}).add(sph(.05,1.3,.7,.8),ln,{p:[.045,.66,.195],r:[0,0,.4],mir:true}).add(tube([[.02,.65,.2],[.06,.56,.19]],.03,.008),ln,{mir:true}).add(sph(.115,1.1,.8,.95),ln,{p:[.27,.77,0],mir:true});
  else{R.add(tube([[.22,.82,-.02],[.15,.76,.13],[0,.66,.19]],s>2?.03:.045,s>2?.03:.04),s>2?GOLD:'#ec3a3a',{mir:true,m:s>2?'g':'m'}).add(sph(.075,1,1,.5),GOLD,{p:[0,.64,.18],m:'g'});for(let i=0;i<5;i++)R.add(sph(.026),'#ffd977',{p:[(i-2)*.032,.655+.012*(2-Math.abs(i-2)),.215],m:'g',ol:.4});pauld(R,GOLD,{b:1.27,k:1.3,n:P(0,2,3),trim:'#ffd977'});greave(R,s>2?GOLD:'#ffc83a',1.24,s>2?'g':'m');}
  bigBeard(R,P(['#4a2c24','#6a4030'],['#4a2c24','#6a4030'],['#3a2620','#5a3c30']),{w:.18,len:P(.24,.22,.27),nose:sk,pt:false});for(let i=0;i<7;i++){const a=(i-3)*.42;R.add(sph(.05),P('#5e382a','#5e382a','#4c3228'),{j:'head',p:[Math.sin(a)*.19,.85+.02*Math.abs(i-3),Math.cos(a)*.16+.03],ol:.5});}
  eyes(R,{y:1.035,brow:'#4a2c24',browR:-.2,s:.95});
  // Nemean lion hood: skull above the brow, muzzle and fangs over the forehead, mane around
  R.add(new T.SphereGeometry(.27,24,12,0,PI*2,0,1.95),ln,{j:'head',p:[0,1.05,-.03],r:[-.55,0,0]});
  for(let k=0;k<2;k++)for(let i=0;i<13;i++){const a=(i/12-.5)*4.7,r=.285+.015*k;R.add(sph(.085,1,1.1,.8),md,{j:'head',p:[Math.sin(a)*r,1.08+Math.cos(a)*r*.93,-.08-.1*k]});}
  R.add(sph(.09,1.25,.75,.85),P('#fff0c8','#fff4e0','#ffe89a'),{j:'head',p:[0,1.225,.205]}).add(sph(.036,1.35,.8,.8),'#2a1a1c',{j:'head',p:[0,1.275,.265],m:'s'}).add(box(.006,.04,.01,.002),'#2a1a1c',{j:'head',p:[0,1.235,.282],m:'u'});
  for(const x of [.095,.045])R.add(cone(.021,.07,8),'#ffffff',{j:'head',p:[x,1.155,.245-.1*x],r:[PI,0,0],m:'s',mir:true,ol:.5});
  R.add(sph(.022,1.2,1.1,.6),'#2a1a1c',{j:'head',p:[.09,1.335,.185],m:'u',mir:true}).add(sph(.007),'#ffffff',{j:'head',p:[.095,1.343,.2],m:'u',mir:true}).add(sph(.075,1,1,.5),ln,{j:'head',p:[.2,1.355,.03],mir:true}).add(sph(.045,1,1,.5),P('#fff0c8','#ffe0b0','#9a5a2a'),{j:'head',p:[.2,1.355,.062],mir:true,ol:0});
  const br=P('#3a4a80','#c8202c',GOLD);bracer(R,hL,'armL',br,s>2?'g':'m');bracer(R,hR,'armR',br,s>2?'g':'m');
  R.at(hR,[.12,0,.16],R.w,()=>{const j='armR',c=P(['#8a5030','#c07c48'],['#6a3a28','#9a5e3c'],['#d8901e','#ffd040']),m=s>2?'g':'m';R.add(tube([[0,-.18,0],[0,.1,0],[.01,.42,0],[0,.8,0]],.034,.105,14,10),c,{j,m}).add(cyl(.105,.105,.02,14),P('#f0c48c','#c08a50','#ffe48a'),{j,p:[0,.8,0],m});if(s===1)for(let i=0;i<7;i++){const a=i*2.2;R.add(sph(.03),'#a8683c',{j,p:[Math.sin(a)*.08,.32+.065*i,Math.cos(a)*.08],ol:.5});}
    else for(let i=0;i<4;i++){R.add(tor(.07+.0095*i,.016),GOLD,{j,p:[.006,.3+.13*i,0],r:[PI/2,0,0],m:'g'});if(s===2)for(let k=0;k<4;k++)R.add(cone(.02,.06,6),'#ffd977',{j,p:[Math.sin(k*1.57+i)*(.09+.01*i),.36+.13*i,Math.cos(k*1.57+i)*(.09+.01*i)],r:[Math.cos(k*1.57+i)*1.5,0,-Math.sin(k*1.57+i)*1.5],m:'g'});}});
  if(s>2)for(let i=0;i<17;i++){const a=(i/16-.5)*5;R.add(cone(.05,i%2?.16:.26,5),'#ffdc3a',{j:'head',p:[Math.sin(a)*.44,1.1+Math.cos(a)*.42,-.2],r:[0,0,-a],m:'e'});}
  R.size=1.02;
},
horus(R){
  const s=R.star,P=pick(R),k=P('#2c2c40','#2a2c3e','#22222e'),bd=P('#e0443c','#e0443c','#2c2a3a'),hR=[-.36,.54,.16],hL=[.33,.47,.1];
  human(R,{skin:P(bd,k,k),top:bd,legs:P('#5a3a3a',GOLD,'#a86038'),shoe:P('#ffcf6a',GOLD,'#8a7a70'),sleeve:P(bd,bd,'#b83028'),hR,hL,style:'cast',head:false});
  skirt(R,P(['#d8d0dc','#ffffff'],['#d8d0dc','#ffffff'],['#e8dcd0','#ffffff']),.16,.245,.2);stripes(R,P('#c0b4c8','#c0b4c8','#3a62b8'),P(14,14,8),{r1:.16,r2:.245,y2:.2,w:P(.005,.005,.03)});R.add(box(.1,.28,.025,.01),GOLD,{p:[0,.32,.208],r:[-.18,0,0],m:'g'}).add(box(.055,.26,.03,.01),P('#3a62b8','#2f6ad8',GOLD),{p:[0,.32,.213],r:[-.18,0,0]});belt(R,GOLD);
  if(s>1)plate(R,s>2?'#33303f':GOLD,1,s>2?'m':'g');collar(R,GOLD,P('#3a62b8','#3a62b8','#ffb03a'));for(let i=0;i<20;i++){const a=i*PI/10;R.add(box(.032,P(.04,.075,.075),.012,.005),P('#3a62b8','#f0b030','#ffc84a'),{p:[Math.sin(a)*.222,.695,Math.cos(a)*.19],r:[-.3*Math.cos(a),a,0],ol:.3});}
  // falcon face inside a helmet
  R.add(sph(.212,1,1.02,.97),k,{j:'head',p:[0,1.02,0]});const hm=P('#e0443c',GOLD,GOLD);R.add(new T.SphereGeometry(.234,22,12,0,PI*2,0,1.8),hm,{j:'head',p:[0,1.03,-.012],r:[-.62,0,0],m:s>1?'g':'m'}).add(box(.05,.24,.15,.022),hm,{j:'head',p:[.195,.96,.02],r:[0,-.12,.05],mir:true,m:s>1?'g':'m'}).add(sph(.062,.45,1,1),P('#3a9ae8','#3a9ae8','#e03a28'),{j:'head',p:[.232,1.03,.03],mir:true,m:'s'}).add(tor(.062,.014),GOLD,{j:'head',p:[.236,1.03,.03],r:[0,PI/2,0],mir:true,m:'g'});
  if(s>2)R.add(ext([[-.2,.18],[-.15,-.02],[0,-.1],[.15,-.02],[.2,.18],[.17,-.08],[0,-.16],[-.17,-.08]],.05,.01),GOLD,{j:'head',p:[0,.95,.1],r:[-.1,0,0],m:'g'});
  R.add(tube([[0,1.06,.16],[0,1.05,.26],[0,.98,.325],[0,.895,.31]],.07,.004,12,10),['#e89a1e','#ffe03a'],{j:'head',m:'s'}).add(tube([[-.05,.985,.2],[0,.975,.255],[.05,.985,.2]],.006,.006,6,5),'#8a4a14',{j:'head',m:'u'});
  R.add(sph(.042,1,1,.4),'#ffffff',{j:'head',p:[.1,1.06,.17],r:[0,.5,0],m:s>2?'e':'u',mir:true}).add(sph(.026,1,1,.4),'#14121c',{j:'head',p:[.102,1.06,.184],r:[0,.5,0],m:'u',mir:true}).add(sph(.009),'#ffffff',{j:'head',p:[.11,1.072,.195],m:'u',mir:true});if(s>2)R.add(box(.1,.02,.02,.008),'#4a4658',{j:'head',p:[.1,1.105,.175],r:[0,.45,-.35],mir:true,ol:0});
  // crown
  const c1=P(['#d8862a',GOLD],['#d8862a',GOLD],['#d8862a',GOLD]);R.add(lathe([[.222,0],[.24,.13],[.21,.135]]),c1,{j:'head',p:[0,1.14,-.02],r:[-.1,0,0],m:'g'});if(s>2)for(let i=0;i<9;i++){const a=(i-4)*.42;R.add(box(.05,.05,.012,.005),'#d8342a',{j:'head',p:[Math.sin(a)*.24,1.225,Math.cos(a)*.24-.02],r:[0,a,0],ol:0});}
  R.add(lathe(P([[.19,0],[.175,.12],[.13,.27],[.08,.32],[.085,.36],[.05,.4],[0,.405]],[[.215,0],[.2,.1],[.17,.2],[.12,.24],[0,.25]],[[.205,0],[.185,.08],[.12,.14],[0,.16]])),['#e09a2a','#ffd45a'],{j:'head',p:[0,1.25,-.045],r:[-.1,0,0],m:'g'});for(const y of P([1.36,1.45],[1.36,1.44],[]))R.add(tor(P(.172,.202,0)-(y-1.36)*.45,.01),'#c87a1e',{j:'head',p:[0,y,-.05],r:[PI/2-.1,0,0],ol:0});
  if(s===1)R.add(tube([[0,1.16,.21],[0,1.25,.25],[0,1.32,.2]],.022,.016),'#ffd977',{j:'head',m:'g'});else R.add(tor(s>2?.07:.045,.016),GOLD,{j:'head',p:[0,s>2?1.36:1.6,s>2?.17:-.07],r:[0,0,0],s:[.75,1.3,1],m:'g'}).add(sph(.036,1,1.4,.5),P(0,'#3a9ae8','#fff0a0'),{j:'head',p:[0,s>2?1.36:1.28,s>2?.17:.2],m:'s'});if(s===2)R.add(tube([[0,1.47,-.05],[0,1.56,-.06]],.03,.02),GOLD,{j:'head',m:'g'});
  wings(R,P('#ff9450','#ffa04a','#ffd83a'),P('#5ab8f8','#3a78f0','#f04a24'),{len:P(.68,.78,.95),n:P(9,10,11),a0:P(-.85,-1.0,-.45),a1:P(1.0,1.05,1.05),yaw:.35,m:s>2?'e':'m'});
  if(s<3)wings(R,'#4a60d8','#4a60d8',{at:[.07,.7,-.125],len:P(.4,.5,0),n:6,a0:-.7,a1:.9,yaw:.35,j:'wingL2',jr:'wingR2'});else{wings(R,'#ff8a24','#d8301a',{at:[.07,.7,-.125],len:.66,n:8,a0:-.4,a1:.95,yaw:.35,j:'wingL2',jr:'wingR2',m:'e'});halo(R,'#ffe06a',{r:.44,y:1.12,z:-.26,n:12,len:.12,w:.02});}
  if(s>1){pauld(R,GOLD,{n:s,k:1.08,trim:'#ffd977'});greave(R,s>2?'#a86038':GOLD,1,s>2?'m':'g');}bracer(R,hL,'armL');bracer(R,hR,'armR');
  R.at(hR,[.08,0,.05],R.w,()=>{const j='armR';R.add(cyl(.019,.017,1.2,10),P('#9a5a44','#c88a3a','#a86038'),{j,p:[0,.06,0]}).add(cyl(.022,.022,.36,10),GOLD,{j,p:[0,.46,0],m:'g'});if(s<3)R.add(sph(.115,1,1,.45),['#ff9a2a','#ffd84a'],{j,p:[0,.78,0],m:'e'}).add(sph(.03),'#fffbe0',{j,p:[.04,.82,.045],m:'e'});R.add(tor(.12,.02),s>2?'#ffe48a':GOLD,{j,p:[0,.78,0],m:s>2?'e':'g'});for(let i=0;i<8;i++)R.add(cone(.022,.085,8),s>2?'#ffe48a':GOLD,{j,p:[Math.sin(i*PI/4)*.18,.78+Math.cos(i*PI/4)*.18,0],r:[0,0,-i*PI/4],m:s>2?'e':'g'});});
  R.headC=[0,1.12,0];R.headR=.5;
},
houyi(R){
  const s=R.star,P=pick(R),hk='#2c2832',sl=P('#4a6cb8','#4a6cb8','#3a3040'),rd=P('#e8543c','#5078c0','#e8803a'),hL=[.36,.62,.2],hR=[-.3,.52,.16];
  human(R,{skin:'#ffe6d4',top:P('#e8543c','#3c5490','#8a3a2a'),legs:P('#3c5470','#3c4468','#3a3a54'),shoe:P('#3c5470','#2c3454','#3a4068'),sleeve:sl,hL,hR,style:'bow'});
  for(const [H,j,q] of [[hL,'armL',1],[hR,'armR',-1]])R.add(tube([[H[0]*.72,.6,H[2]*.35],[H[0]*.95,H[1]+.03,H[2]*.85]],.068,.072,5),P('#e8543c','#c83a34','#f4ece0'),{j});
  skirt(R,P(['#c83c30','#f06048'],['#3a5ca0','#5c84d0'],['#c8501e','#f0903a']),.162,.27,.17);if(s>1)stripes(R,P(0,'#2c4680','#3c5490'),P(0,8,10),{r1:.162,r2:.27,y2:.17,w:P(0,.006,.03)});hem(R,P('#ffc84a','#e8504a',GOLD),.27,.17,'m');flap(R,P('#4a78c0','#ffbe5a','#ffc04a'),{w:.13,h:.32,y:.31,z:.218,trim:P('#ffc84a','#ffd86a','#ffe08a')});if(s>2)for(let i=0;i<5;i++)R.add(box(.13,.007,.03,.002),'#b8701e',{p:[0,.2+.05*i,.243-.0105*i],r:[-.2,0,0],ol:0});
  belt(R,P('#3c4468','#3c62a8','#3c5490'),.168,.46,1,'m');if(s===2)R.add(tube([[-.17,.45,.06],[0,.41,.18],[.17,.45,.06]],.03,.03),'#e8504a');
  R.add(tube([[-.12,.8,.04],[0,.72,.15],[.12,.8,.04]],.03,.03),P('#4a6cb8','#2c3454','#f4ece0'));lamellar(R,'#ffcc5e','#c07a24');for(const x of [-.06,0,.06])R.add(tube([[x,.76,.1],[x*1.1,.65,.158],[x,.53,.13]],.004,.004,6,4),'#c07a24',{ol:0});
  if(s===1)R.add(new T.OctahedronGeometry(.036).scale(1,1.2,.4),'#e8922a',{p:[0,.68,.165]}).add(new T.OctahedronGeometry(.03).scale(1,1.2,.4),'#e8922a',{p:[0,.6,.165]});if(s>2)R.add(sph(.05,1.3,.8,.5),'#ffe08a',{p:[0,.73,.16],m:'g'}).add(sph(.03,1.2,.8,.6),'#e8302a',{p:[0,.735,.182],m:'s'});
  pauld(R,GOLD,{n:P(2,3,3),k:P(1,1.18,1.2),trim:'#ffd977'});
  cap(R,hk,1.85,-.58,.244);R.add(sph(.092,1.1,1,1),hk,{j:'head',p:[0,1.37,-.05]}).add(tor(.056,.026),P('#e83a34','#c83a34',GOLD),{j:'head',p:[0,1.285,-.045],r:[PI/2,0,0]});lock(R,[[.03,1.42,-.05],[.1,1.46,-.1],[.15,1.39,-.16]],hk,.05,.006);
  mane(R,hk,{n:5,y1:P(.86,.9,.7),r:.075,fl:.24});for(const q of [1,-1])lock(R,[[q*.08,1.27,.1],[q*.2,1.19,.15],[q*.245,1.0,.11],[q*.225,.84,.1]],hk,.05,.008);
  if(s===1)R.add(tor(.247,.024),'#e83a34',{j:'head',p:[0,1.14,-.002],r:[PI/2-.18,0,0]}).add(sph(.036,1.1,1,.6),'#ff5a4a',{j:'head',p:[.02,1.185,.245],m:'s'}).add(sph(.036,1.1,1,.6),'#ff5a4a',{j:'head',p:[-.02,1.185,.245],m:'s'}).add(tube([[.1,1.12,-.23],[.17,.95,-.33],[.14,.72,-.34]],.026,.02),'#e83a34',{j:'head'});
  else{R.add(tor(.248,.028),GOLD,{j:'head',p:[0,1.13,0],r:[PI/2-.18,0,0],s:[1,1,1.5],m:'g'});for(let i=0;i<7;i++){const a=(i-3)*.36;R.add(sph(.045-.004*Math.abs(i-3),1,1.2,.5),i%2?'#ffd977':GOLD,{j:'head',p:[Math.sin(a)*.255,1.16+.045*Math.cos(a),Math.cos(a)*.25],m:'g',ol:.5});}R.add(sph(.03,.8,1.4,.5),s>2?'#ff8a2a':'#ffe48a',{j:'head',p:[0,1.215,.285],m:'s'});if(s===2)R.add(tube([[.02,1.22,.25],[.1,1.28,.24],[.14,1.42,.16]],.03,.006),GOLD,{j:'head',m:'g',mir:true});}
  R.add(sph(.045,.55,1,.8),'#ffe6d4',{j:'head',p:[.238,1.0,.01],mir:true});if(s>1)R.add(cyl(.006,.012,.12,6),s>2?'#e8302a':GOLD,{j:'head',p:[.25,.92,.03],mir:true});
  eyes(R,{brow:hk,browR:-.18});mouth(R,'flat');
  if(s>1)cape(R,s>2?['#a82a24','#e8503c']:['#5a7ad0','#8aa8f0'],{w:.95,r1:.35,y1:.12});if(s===2)for(const q of [1,-1])R.at([q*.12,.74,-.24],[-.15,0,-q*.24],1,()=>R.add(cyl(.013,.013,.95,6),GOLD,{p:[0,.4,0],m:'g'}).add(ext([[-.05,.74],[-.12,1.02],[0,.96],[.12,1.02],[.05,.74]],.016,.006),['#48d8f4','#a8a8ff'],{}).add(cone(.026,.1,8),GOLD,{p:[0,1.04,0],m:'g'}));
  if(s>2)for(let i=0;i<11;i++){const a=(i-5)*.44,r=.42;R.at([Math.sin(a)*r,.98+Math.cos(a)*r,-.3],[0,0,-a],i%2?.8:1,()=>R.add(ext([[-.035,0],[-.1,.32],[.02,.27],[.1,.34],[.035,0]],.014,.004),['#ffe04a','#ff7a1e'],{m:'e'}));}
  quiver(R,['#5a2a1c','#a85a34'],GOLD,'#ff6a4a');bow(R,'armL',hL,P(['#e8a030','#ffd468'],['#2f5cb0','#58a8f4'],['#a85a24','#e89a44']),{h:P(.54,.6,.62),tip:P(GOLD,'#9adcf4','#ffd977')});
},
dagda(R){
  const s=R.star,P=pick(R),gr=P('#5cb83e','#44984a','#ffffff'),dg=P('#4aa030','#347e3a','#e4e8ee'),hr=P(['#ee5a24','#ff7e3c'],['#ec5a22','#ff7430'],['#dcd8e0','#ffffff']),sk='#ffe0c8',hR=[-.43,.52,.16],hL=[.42,.46,.16];
  human(R,{skin:sk,top:[dg,gr],legs:P('#7a4e4a','#33406a','#4a6296'),shoe:P('#7a4e4a',sk,sk),sleeve:gr,b:1.28,arm:.072,hR,hL,belly:.05,neck:.09});
  R.add(sph(.19,1.1,.95,.9),s>2?['#3a8a3a','#5cb04a']:[dg,gr],{p:[0,.55,.07]});if(s>2)R.add(box(.15,.3,.02,.008),'#ffffff',{p:[0,.6,.232],r:[-.05,0,0],ol:0});skirt(R,[dg,gr],.215,.29,.21);belt(R,P('#9a5838',GOLD,'#4ca040'),.235,.45,1.06,s===2?'g':'m');R.add(P(tor(.052,.018),sph(.045,1,1,.5),sph(.055,1,1,.5)),P(GOLD,'#2a2a3a',GOLD),{p:[0,.45,.232],m:s===2?'s':'g'});if(s===2)R.add(tor(.052,.014),GOLD,{p:[0,.45,.236],m:'g'}).add(tube([[-.1,.74,.13],[-.1,.62,.24],[0,.545,.262],[.1,.62,.24],[.1,.74,.13]],.012,.012),'#ffd84a',{});
  if(s<3)for(let i=0;i<10;i++){const a=i*PI/5;R.add(s===1?sph(.022,1,1,.6):box(.055,.035,.012,.004),'#ffd23a',{p:[Math.sin(a)*.293,.24,Math.cos(a)*.253],r:[0,a,0],m:'g',ol:.5});}
  if(s===2)for(const y of [.12,.18])R.add(tor(.084,.014),'#a8603a',{j:'legL',p:[.134,y,.004],r:[PI/2,0,.2],mir:'legR'});
  cap(R,hr,1.85,-.52,.247);bigBeard(R,hr,{w:.19,len:P(.42,.46,.46),nose:'#ffcfae'});mane(R,hr,{n:7,y1:P(.66,.6,.56),r:.095,fl:.29,tip:.02});for(const q of [1,-1])lock(R,[[q*.17,1.18,.08],[q*.245,1.04,.09],[q*.215,.92,.12]],hr,.05,.02);
  R.add(sph(.05,.6,1,.8),sk,{j:'head',p:[.246,1.0,.02],mir:true});eyes(R,{y:1.045,brow:P('#d84a1a','#d84a1a','#e8e4ec'),browR:P(.1,.05,.1)});
  if(s===1)R.add(tor(.25,.022),GOLD,{j:'head',p:[0,1.13,0],r:[PI/2-.16,0,0],s:[1,1,1.4],m:'g'}).add(sph(.036),'#ffb02a',{j:'head',p:[0,1.18,.25],m:'g'});
  else{const H=s>2?['#d8922a','#ffd84a']:['#8a6a4a','#c8a070'],k=s>2?1.35:1.1;R.add(tube([[.13,1.22,-.02],[.13+.13*k,1.22+.14*k,-.04],[.13+.16*k,1.22+.38*k,-.02]],.036,.01),H,{j:'head',mir:true});for(const [x,y,x2,y2] of [[.12,.13,.29,.19],[.15,.25,.3,.36],[.14,.2,.03,.36]])R.add(tube([[.13+x*k,1.22+y*k,-.035],[.13+(x+x2)/2*k,1.22+(y+y2)/2*k-.01,.0],[.13+x2*k,1.22+y2*k,.02]],.024,.005,8),H,{j:'head',mir:true});
    R.add(tor(.252,.013),'#6a8a3a',{j:'head',p:[0,1.15,0],r:[PI/2-.14,0,0]});for(let i=0;i<14;i++){const a=i*PI/7;R.add(sph(.052,.5,1.2,.35),i%2?'#4cb44c':'#2f8a44',{j:'head',p:[Math.sin(a)*.262,1.15+.034*Math.cos(a),Math.cos(a)*.262],r:[0,a,i%2?1:-1]});}pauld(R,GOLD,{b:1.32,k:1.2,n:s>2?3:2,trim:P(0,'#ffd977','#e8a02a')});}
  R.at(hR,[.1,0,.15],R.w,()=>{const j='armR',sh=P(['#8a4a30','#b86a40'],['#6a3c28','#a0623c'],['#6a4038','#c07848']);R.add(tube([[0,-.22,0],[0,.2,0],[.01,.62,0]],.032,s>1?.085:.07),sh,{j});if(s===2){R.add(sph(.125,1,.95,1),sh[1],{j,p:[.012,.66,0]});for(let i=0;i<6;i++){const a=i*PI/3;R.add(cone(.026,.08,8),'#d8dce8',{j,p:[.012+Math.sin(a)*.14,.67,Math.cos(a)*.14],r:[Math.cos(a)*1.57,0,-Math.sin(a)*1.57],m:'g'});}}
    else{R.add(sph(P(.125,0,.15)),P(['#e89a1e','#ffd83a'],0,['#3ab83a','#8af07a']),{j,p:[.01,P(.74,0,.77),0],m:P('g','m','e')});if(s===1){for(const q of [1,-1])R.add(cone(.026,.08,6),'#e8b04a',{j,p:[.01+q*.145,.74,0],r:[0,0,-q*PI/2],m:'g'});R.add(sph(.05,1.3,.5,.3),'#2a1c1c',{j,p:[.01,.74,.112],ol:0}).add(sph(.026,1,.7,.3),'#ffffff',{j,p:[.015,.742,.122],m:'u'});}else R.add(sph(.03,.7,1,.5),'#ffffff',{j,p:[.06,.83,.12],m:'e'});}
    R.add(tor(.088,.02),GOLD,{j,p:[.008,s===2?.5:.6,0],r:[PI/2,0,0],m:'g'});if(s===1)R.add(cyl(.036,.034,.06),GOLD,{j,p:[0,-.2,0],m:'g'});});
  if(s>2)orbit(R,8,.62,.6,i=>R.add(sph(.06,.5,1.2,.25),i%2?'#8aff7a':'#c8ff8a',{...OB,r:[.3,0,.6],m:'e'}));
  R.size=1.04;
},
thor(R){
  const s=R.star,P=pick(R),hr=['#ec5422','#ff7c40'],tn=P(['#7a4a40','#a0645a'],['#38405a','#4a5a78'],['#2c3868','#445290']),lt=P('#ffc84a','#a8b4c4',GOLD),hR=[-.43,.53,.17],hL=[.42,.46,.12];
  human(R,{skin:'#ffdcc4',top:tn,legs:P('#5a6a98','#3a4668','#ffdcc4'),shoe:P('#9a5c48','#7a8494','#a8604a'),sleeve:P('#f08a5a','#c84a3c','#3c4a88'),b:1.24,arm:.07,hR,hL,neck:.08});
  skirt(R,P(['#7a463c','#a86458'],['#3a4e88','#5a74b4'],['#2c3868','#445290']),.2,.275,.22);stripes(R,P('#6a3a34','#2c3c6c','#222c54'),8,{r1:.2,r2:.275,y2:.22,w:.006});if(s>2)hem(R,'#c8784a',.275,.22,'m');belt(R,P('#a87a5a','#a8b4c4','#a8603c'),.205,.46,1.05,s===2?'g':'m');R.add(sph(.058,1,1,.4),P('#ffd06a','#c8d4e0',GOLD),{p:[0,.46,.195],m:'g'}).add(tor(.056,.012),P('#c88a3a','#7a8494','#c8862a'),{p:[0,.46,.205],m:'g'});
  if(s<3){for(let r=0;r<2;r++)R.add(sph(.032,1,1,.5),P('#8a94a8','#c8d4e0'),{p:[.1,.7-.1*r,.15],m:'g',mir:true});for(const q of [1,-1])R.add(tube([[-.09*q,.72,.15],[0,.65,.175],[.09*q,.58,.155]],.014,.014),P('#5a3a3a','#2a3048'));}else R.add(tube([[-.16,.8,.08],[-.1,.68,.16],[0,.62,.18],[.1,.68,.16],[.16,.8,.08]],.028,.028),GOLD,{m:'g'}).add(tube([[.03,.62,.18],[.09,.56,.17],[.05,.52,.17]],.018,.01),GOLD,{m:'g',mir:true});
  cape(R,P(['#5a62a8','#8a94d8'],['#8a2432','#c83c44'],['#5a5cb0','#8a8ce0']),{w:1.0,r0:.24,r1:.36,y1:.12});if(s!==2)for(let i=0;i<13;i++){const a=PI+(i-6)*.4;R.add(sph(.1,1,.9,1),i%2?'#ffffff':'#e4ecfa',{p:[Math.sin(a)*.26,.81+.018*(i%2),Math.cos(a)*.18-.01]});}
  cap(R,hr,1.85,-.52,.246);bigBeard(R,hr,{w:.19,len:P(.36,.34,.4),nose:'#ffc8a8'});if(s<3)for(const q of [1,-1]){for(let i=0;i<2;i++)R.add(sph(.042-.008*i),hr[1],{j:'head',p:[.075*q,.66-.06*i,.2]});R.add(tor(.028,.012),'#ffd06a',{j:'head',p:[.075*q,.56,.2],r:[PI/2,0,0],m:'g'});lock(R,[[.075*q,.57,.2],[.085*q,.53,.21],[.075*q,.48,.2]],hr,.03,.006);}
  mane(R,hr,{n:7,y1:P(.6,.7,.8),r:.09,fl:.3});R.add(sph(.05,.6,1,.8),'#ffdcc4',{j:'head',p:[.246,1.0,.02],mir:true});
  if(s===1){R.add(tor(.25,.026),'#e8bc6a',{j:'head',p:[0,1.12,0],r:[PI/2-.18,0,0],s:[1,1,1.7],m:'m'});for(let i=0;i<7;i++){const a=(i-3)*.36;R.add(new T.OctahedronGeometry(.03).scale(1,1,.4),i===3?'#ffffff':'#a87a3a',{j:'head',p:[Math.sin(a)*.275,1.12+.045*Math.cos(a),Math.cos(a)*.273],r:[0,a,0],ol:0});}}
  else{R.add(sph(.268,1,.84,1),P(0,['#8a98a8','#b4c2d0'],['#c88a2a',GOLD]),{j:'head',p:[0,1.16,-.02],m:'g'}).add(tor(.266,.02),P(0,'#7a8898','#d8962a'),{j:'head',p:[0,1.125,-.01],r:[PI/2-.15,0,0],s:[1,1,1.5],m:'g'}).add(tube([[0,1.12,.28],[0,1.3,.2],[0,1.4,-.02],[0,1.28,-.24]],.03,.026),P(0,'#a83a3a','#ffd977'),{j:'head',m:s>2?'g':'m'}).add(box(.05,.12,.03,.01),P(0,'#b4c2d0','#ffd977'),{j:'head',p:[0,1.1,.265],r:[-.1,0,0],m:'g'}).add(new T.OctahedronGeometry(.045).scale(.9,1.4,.5),P(0,'#5ab8f0','#7af0ff'),{j:'head',p:[0,1.2,.285],m:'s'}).add(box(.06,.2,.14,.02),P(0,'#a4b2c0','#e8a63a'),{j:'head',p:[.235,1.0,.0],m:'g',mir:true});if(s>2)R.add(cone(.035,.2,8),'#ffd977',{j:'head',p:[0,1.46,-.02],m:'g'}).add(cone(.034,.16,8),'#ffd977',{j:'head',p:[.23,1.32,.02],r:[0,0,-.5],m:'g',mir:true});}
  eyes(R,{y:1.04,brow:s>2?'#7a2a1a':'#c83c18',browR:-.28});if(s>1)pauld(R,s>2?'#c8784a':'#a8b4c4',{b:1.27,k:1.22,n:P(0,3,1),trim:'#c8d4e0',m:s>2?'m':'g'});if(s===2)greave(R,'#8a98a8',1.24);if(s>2)for(const y of [.12,.18])R.add(tor(.084,.018),'#a8604a',{j:'legL',p:[.13,y,.004],r:[PI/2,0,0],mir:'legR'});
  bracer(R,hL,'armL',P('#8a2f34','#8a5a4a','#a8604a'),'m');bracer(R,hR,'armR',P('#8a2f34','#8a5a4a','#a8604a'),'m');
  R.at(hR,[.1,0,.12],R.w,()=>{const j='armR',hd=P(['#3c4464','#4c587c'],['#2c3048','#444c6c'],['#c88a2a','#ffc84a']),fc=P('#48e8f8','#a8f0f0','#e8a63a');R.add(cyl(.032,.032,.55,10),P('#8a5644','#7a4a3c','#8a5038'),{j,p:[0,.07,0]});for(let i=0;i<3;i++)R.add(tor(.033,.009),s>2?GOLD:'#5a3428',{j,p:[0,-.08+.09*i,0],r:[PI/2,0,0]});
    R.add(box(.36,.25,.25,.04),hd,{j,p:[0,.44,0],m:s>2?'g':'m'}).add(box(.075,.27,.27,.035),fc,{j,p:[.2,.44,0],m:'s'}).add(box(.075,.27,.27,.035),P('#4c587c','#a8f0f0','#e8a63a'),{j,p:[-.2,.44,0],m:'s'});for(const x of [.14,-.14])R.add(box(.035,.268,.268,.02),P('#2c3250','#a8604a','#ffe08a'),{j,p:[x,.44,0]});R.add(ext([[-.02,.09],[.045,.09],[.015,.015],[.055,.015],[-.035,-.1],[-.005,-.012],[-.05,-.012]],.26,.002),P('#3af0ff','#ff5a4a','#5af4ff'),{j,p:[0,.44,0],m:'e'}).add(tor(.036,.013),P('#ffd06a','#8a94a8',GOLD),{j,p:[0,-.23,0],m:'g'});
    if(s>2)for(let i=0;i<5;i++){const a=i*1.26;R.add(tube([[Math.sin(a)*.14,.46,Math.cos(a)*.14],[Math.sin(a+.3)*.3,.56,Math.cos(a+.3)*.22],[Math.sin(a-.1)*.34,.44,Math.cos(a-.1)*.28],[Math.sin(a+.2)*.46,.62,Math.cos(a+.2)*.36]],.022,.003,8,5),'#4af0ff',{j,m:'e'});}});
  if(s>2){halo(R,'#4ae8ff',{r:.4,y:1.12,z:-.28,n:0});orbit(R,5,.62,.6,()=>R.add(boltG(),'#5af4ff',{...OB,s:.28,m:'e'}));}
  R.size=1.03;
},
lugh(R){
  const s=R.star,P=pick(R),hr=P(['#f0d080','#fff6c4'],['#f0cc7a','#fff2b8'],['#e8d060','#fff49a']),sl=P('#6cc84a','#3ab488','#3c5ca0'),hR=[-.36,.55,.18],hL=[.34,.5,.12];
  human(R,{skin:'#ffe8d8',top:P('#8a4a44','#ffc84a','#ffc84a'),legs:P('#ffe8d8','#ffe8d8','#3c5890'),shoe:P('#a8443c','#ffb83a',GOLD),sleeve:sl,hR,hL,style:'throw'});
  plate(R,GOLD);R.add(sph(.045,1,1,.4),P('#ffe48a','#e8982a','#fffbe0'),{p:[0,.66,.155],m:'g'});if(s===1)for(let i=0;i<8;i++)R.add(cone(.02,.07,5),'#e8902a',{p:[Math.sin(i*PI/4)*.08,.66+Math.cos(i*PI/4)*.08,.153],r:[-.1,0,-i*PI/4],ol:.3});else if(s===2)R.add(tor(.085,.012),'#c8781e',{p:[0,.66,.155],r:[-.08,0,0],ol:.3});else for(const q of [1,-1])R.add(box(.018,.22,.012,.004),'#fffbe0',{p:[0,.66,.168],r:[-.05,0,q*.7],m:'e'});
  if(s<3)R.add(tor(.1,.026),P('#8ad860','#ffd977'),{p:[0,.79,0],r:[PI/2,0,0]});
  skirt(R,P(['#5cb44c','#8cdc62'],['#34588c','#4c78b4'],['#d8602a','#f88a40']),.165,.27,.2);stripes(R,P('#48a03c','#284878','#b84a20'),7,{r1:.165,r2:.27,y2:.2,w:.006});if(s>2){hem(R,GOLD,.27,.2);R.add(ext([[-.06,.1],[.06,.1],[.06,-.06],[0,-.12],[-.06,-.06]],.02,.008),GOLD,{p:[0,.35,.21],r:[-.2,0,0],m:'g'});}belt(R,P('#ffb84a','#a8604a','#5a3a34'),.17,.46,1,'m');if(s===1)R.add(tor(.172,.03),'#8a3c3a',{p:[0,.505,0],r:[PI/2,0,0],s:[1,.82,1]});
  for(const [H,j] of [[hL,'armL'],[hR,'armR']]){if(s===1)R.add(tube([[H[0]*.78,.62,H[2]*.35],[H[0]*.9,H[1]+.05,H[2]*.7]],.075,.07,4),'#ffffff',{j});if(s!==2)R.add(cyl(.066,.06,.07),P('#a8443c',0,GOLD),{j,p:[H[0]*.985,H[1]+.06,H[2]-.025],r:[-.25,0,.12*Math.sign(H[0])]});}
  if(s===1)R.add(cyl(.079,.077,.05),'#ffffff',{j:'legL',p:[.105,.19,.002],mir:'legR'});if(s===2)R.add(tor(.08,.02),'#ffb83a',{j:'legL',p:[.105,.15,.002],r:[PI/2,0,0],mir:'legR',m:'g'});if(s>2)greave(R,GOLD);
  cape(R,P(['#2f8a4c','#50b868'],['#4ab45a','#8aec7a'],['#a82a28','#e84a3a']),{w:1.0,r1:.35,y1:.12});R.add(sph(.05,1,1,.6),GOLD,{p:[.15,.79,.07],m:'g',mir:true});
  // short tousled hair
  cap(R,hr,1.9,-.6,.246);fringe(R,hr,{n:7,a:1.1,y:1.1,r:.055,tip:.006});for(let i=0;i<7;i++){const a=PI+(i-3)*.42;lock(R,[[Math.sin(a)*.19,1.1,Math.cos(a)*.19],[Math.sin(a)*.265,.97,Math.cos(a)*.26],[Math.sin(a)*.3,.85+.03*(i%2),Math.cos(a)*.31]],hr,.08,.005);}for(const q of [1,-1])for(let i=0;i<2;i++)lock(R,[[q*.17,1.15-.07*i,.07],[q*.255,1.05-.09*i,.05],[q*(.27+.03*i),.92-.05*i,.03]],hr,.055,.005);for(const [x,z] of [[.03,.02],[-.07,-.04],[.1,-.06]])lock(R,[[x,1.24,z],[x*1.3,1.31,z-.03],[x*2.2+.02,1.32,z-.1]],hr,.055,.004);
  if(s===1)R.add(tor(.25,.018),GOLD,{j:'head',p:[0,1.14,0],r:[PI/2-.2,0,0],s:[1,1,1.4],m:'g'});else crown(R,GOLD,{y:1.16,r:.25,n:s>2?9:7,h:s>2?.2:.16,w:.036,gem:s>2?'#ffe48a':'#ffd23a',band:.024});
  eyes(R,{brow:P('#b88a3a','#b88a3a','#a88a2a'),browR:-.05});mouth(R,'flat');
  halo(R,'#ffe04a',{r:P(.38,.4,.46),y:1.14,z:-.22,n:P(12,14,20),len:P(.2,.24,.26),w:.032,r2:P(.31,.33,.38)});if(s>2){R.add(tor(.42,.045,PI*2,36),'#ffb82a',{j:'head',p:[0,1.14,-.235],m:'e'});}
  if(s>1)pauld(R,GOLD,{n:s>2?3:2,k:1.1,trim:'#ffd977'});
  R.at(hR,[.1,0,.06],R.w,()=>{const j='armR';R.add(cyl(.021,.021,1.4,10),P('#6a4a58','#a84a4a','#7a5444'),{j,p:[0,.08,0]}).add(ext([[0,.32],[.055,.14],[.085,.04],[.035,-.04],[-.035,-.04],[-.085,.04],[-.055,.14]],.024,.014),P(['#e8982a','#ffe85a'],['#e8982a','#ffd04a'],['#ffd23a','#fff46a']),{j,p:[0,.83,0],m:s>2?'e':'g'});R.add(cyl(.036,.026,.1,10),GOLD,{j,p:[0,.75,0],m:'g'}).add(sph(.034),GOLD,{j,p:[0,-.62,0],m:'g'}).add(tor(.026,.012),GOLD,{j,p:[0,.66,0],r:[PI/2,0,0],m:'g'});if(s===2)R.add(cyl(.0225,.0225,.5,10),'#3a4a78',{j,p:[0,-.32,0]});});
  R.headR=.5;
},
anubis(R){
  const s=R.star,P=pick(R),k=P('#2e3040','#262a40','#33364e'),k2=P('#44465a','#3c405c','#464a66'),pu=P('#8a50d8','#8a50d8','#5a3a9a'),hR=[-.36,.54,.16],hL=[.36,.6,.2];
  human(R,{skin:k,top:k,legs:k,shoe:'#ffb82a',hR,hL,style:'cast',head:false});
  skirt(R,P(['#dcd4e0','#ffffff'],['#5c3a8c','#9a68c0'],['#4c2c6c','#7c4a88']),.16,.25,.2);stripes(R,P('#c0b4c8','#4a2c74','#3a2058'),12,{r1:.16,r2:.25,y2:.2,w:.005});flap(R,P('#8a5ae8','#2f5cc8',GOLD),{w:.095,h:.29,z:.213,trim:GOLD});for(const q of [1,-1])R.add(tube([[q*.055,.455,.183],[q*.06,.19,.24]],.012,.012,3,5),GOLD,{m:'g',ol:.4});belt(R,GOLD);
  R.add(sph(.09,1.1,.7,.55),k2,{p:[.07,.66,.105],mir:true,ol:.4});if(s===1)R.add(tube([[0,.72,.15],[0,.52,.14]],.007,.007,4,5),GOLD,{ol:0});if(s===2)plate(R,GOLD);
  collar(R,GOLD,P(pu,'#2f8ad8',GOLD));for(let i=0;i<18;i++){const a=i*PI/9;R.add(box(.036,.07,.012,.005),i%2?'#ffd86a':P(pu,'#f0b030','#f0b030'),{p:[Math.sin(a)*.232,.685,Math.cos(a)*.2],r:[-.3*Math.cos(a),a,0],ol:.3});}if(s>2)for(let i=0;i<5;i++){const a=(i-2)*.42;R.add(sph(.036,1,1,.6),i%2?'#4a5ae8':'#e8303c',{p:[Math.sin(a)*.24,.655-.02*(2-Math.abs(i-2)),Math.cos(a)*.215],m:'s'});}
  // jackal head
  R.add(sph(.205,1,1,.98),k,{j:'head',p:[0,1.05,-.01]}).add(tube([[0,1.0,.08],[0,.975,.2],[0,.955,.31]],.115,.05,10,12),k,{j:'head'}).add(sph(.036,1.15,.85,.9),P('#14121c','#14121c','#8a6af0'),{j:'head',p:[0,.985,.345],m:'s'}).add(tube([[-.075,.95,.24],[-.03,.925,.32],[0,.935,.345],[.03,.925,.32],[.075,.95,.24]],.0055,.0055,12,5),P('#6a6c84','#c8923a','#14121c'),{j:'head',m:'u'});
  R.add(tube([[.09,1.17,-.02],[.13,1.36,-.03],[.125,1.55,-.01],[.115,1.72,.01]],.078,.004,14,10),k,{j:'head',mir:true}).add(tube([[.092,1.2,.042],[.131,1.36,.032],[.125,1.52,.034],[.118,1.64,.03]],.046,.004),P('#ffc83a','#e8a83a','#e8c0b8'),{j:'head',mir:true,ol:0});if(s<3)R.add(tor(.066,.014),GOLD,{j:'head',p:[.124,1.3,-.02],r:[PI/2,0,-.1],m:'g',mir:true});
  if(s===1)R.add(tube([[0,1.262,.03],[0,1.22,.14],[0,1.16,.185]],.016,.004,8,5),'#ffffff',{j:'head',ol:0});else R.add(tor(.214,.022),GOLD,{j:'head',p:[0,1.16,-.01],r:[PI/2-.16,0,0],m:'g'}).add(new T.OctahedronGeometry(.045).scale(.9,1.4,.6),P(0,'#a05af0','#e8303c'),{j:'head',p:[0,1.21,.2],m:'s'});
  if(s===2)for(const q of [1,-1])for(let i=0;i<3;i++)lock(R,[[q*.17,1.12-.09*i,-.03],[q*.23,1.1-.1*i,-.06],[q*.28,1.1-.11*i,-.09]],k,.05,.003);if(s>2)for(const q of [1,-1])R.add(box(.05,.3,.14,.02),k,{j:'head',p:[q*.2,.95,-.02]}).add(box(.054,.03,.144,.01),GOLD,{j:'head',p:[q*.2,.82,-.02],m:'g'});
  eyes(R,s>2?{x:.095,y:1.075,z:.165,s:.95,glow:'#ffffff',brow:'#14121c',browR:-.45}:{x:.098,y:1.08,z:.16,s:1.05,brow:'#14121c',browR:-.42});if(s===2)R.add(tube([[.06,1.02,.185],[.12,1.01,.165],[.18,1.05,.1]],.007,.005),GOLD,{j:'head',m:'u',mir:true});
  if(s===1)R.add(cone(.045,.17,4),GOLD,{j:'head',p:[.19,.88,.08],m:'g',mir:true});for(let i=0;i<4;i++)R.add(cyl(.038,.038,.04,10),P(['#e8443c',GOLD,'#3a62b8',GOLD],['#e8443c',GOLD,'#3a9ad8',GOLD],[k,GOLD,k,GOLD])[i],{j:'head',p:[.15,.945-.045*i,-.12],mir:true});
  bracer(R,hL,'armL');bracer(R,hR,'armR');if(s===1)for(const [H,j] of [[hL,'armL'],[hR,'armR']])R.add(sph(.07),'#ffb82a',{j,p:H});
  if(s>1){pauld(R,GOLD,{n:s>2?3:2,k:1.12,trim:'#ffd977',spike:s>2?'#ffd977':null});cape(R,s>2?['#5a4ae0','#9a4ac0']:['#5c3a9c','#8a5cd0'],{w:.95,r1:.38,y1:.1});for(const y of [.14,.2])R.add(tor(.08,.013),GOLD,{j:'legL',p:[.105,y,.003],r:[PI/2,0,0],m:'g',mir:'legR'});}
  R.at(hR,[.06,0,.04],R.w,()=>{const j='armR';R.add(cyl(.02,.02,1.3,10),P(GOLD,'#d8a03a','#c87a44'),{j,p:[0,.06,0],m:s>2?'m':'g'});if(s<3)R.add(sph(.036,1,1.4,1),P('#3aa84a','#a05af0'),{j,p:[0,.74,0],m:'s'}).add(tor(.026,.01),GOLD,{j,p:[0,.68,0],r:[PI/2,0,0],m:'g'}).add(tube([[0,.78,0],[.02,.86,0],[.06,.9,0]],.016,.006),GOLD,{j,m:'g'}).add(cone(.02,.09,6),GOLD,{j,p:[0,.82,0],m:'g'});else R.add(cyl(.036,.024,.08),GOLD,{j,p:[0,.72,0],m:'g'}).add(sph(.034),GOLD,{j,p:[0,.44,0],m:'g'});});
  if(s>2){flame(R,'#8a2af0','#ff8af8',{j:'armR',p:[-.4,1.5,.2]},2.0);R.add(tor(.36,.036,PI*2,40),['#e8982a','#ffd84a'],{j:'head',p:[0,1.42,-.14],m:'g'}).add(tor(.31,.012,PI*2,36),'#ffe89a',{j:'head',p:[0,1.42,-.14],m:'g'});}
  R.at([.37,.66,.22],0,1.15,()=>{const j='armL';R.add(cyl(.013,.013,.38,8),GOLD,{j,p:[0,.13,0],m:'g'}).add(cyl(.011,.011,.38,8),GOLD,{j,p:[0,.29,0],r:[0,0,PI/2+.1],m:'g'}).add(sph(.034),P(GOLD,'#a05af0',GOLD),{j,p:[0,.32,0],m:'s'});for(const [x,y] of [[.17,.27],[-.17,.31]]){for(const d of [.04,-.04])R.add(cyl(.004,.004,.15,4),GOLD,{j,p:[x+d*.5,y-.08,0],r:[0,0,d*6],m:'g'});R.add(lathe([[0,-.035],[.045,-.028],[.072,0]]),'#ffc83a',{j,p:[x,y-.15,0],m:'g'});}R.add(sph(.036,1,1.1,.9),P('#ffd977','#ffd977','#e8407a'),{j,p:[.17,.145,0],m:'s'});});
  R.headC=[0,1.16,.05];R.headR=.5;
},
wukong(R){
  const s=R.star,P=pick(R),f=P(['#e0a050','#ffe090'],'#7a4632','#7a4632'),bf=P('#a8683e','#8a5038','#8a5038'),fc=P('#ffdca8','#ffdcb4','#f8c89c'),hR=[-.37,.55,.17],hL=[.34,.48,.14],tr=P('#e84a38','#2ca890','#d83434');
  human(R,{skin:bf,top:P('#c83428','#34508c','#a82028'),legs:P('#48639c',GOLD,'#38426c'),shoe:P('#48639c',GOLD,'#38426c'),sleeve:P('#e84a38','#34508c','#d83434'),hR,hL,head:false});
  plate(R,GOLD);if(s<3){for(const y of P([.56,.62,.7],[.58]))R.add(tor(.187*Math.sqrt(1-((y-.645)/.18)**2),.005),'#c07a1e',{p:[0,y,.014],r:[PI/2,0,0],s:[1,.79,1],ol:0});}else for(let i=0;i<5;i++)R.add(sph(.045,1,1,.6),'#ffc83a',{p:[(i-2)*.07,.575-.008*(2-Math.abs(i-2)),.16-.022*Math.abs(i-2)],m:'g'});R.add(sph(.036,1,1.2,.5),'#e83034',{p:[0,.69,.155],m:'s'});
  skirt(R,P(['#b87a50','#e0a878'],['#e09a2a','#ffc83a'],['#a82028','#e84038']),.168,.27,.2,{m:s===2?'g':'m'});if(s===2)stripes(R,'#a8641e',8,{r1:.168,r2:.27,y2:.2,w:.006});flap(R,P('#d83c34','#2ca890','#f07840'),{w:P(.11,.09,.1),h:.27,z:.216});belt(R,P('#4866b0','#2ca890','#ffffff'),.172,.46,1,'m');R.add(sph(.04,1.6,.8,.7),P('#4866b0','#2ca890','#ffffff'),{p:[0,.46,.165]});
  R.add(tor(.12,.045),P('#c83428','#2c3c6c','#c82430'),{p:[0,.8,0],r:[PI/2,0,0]});cape(R,P(['#8a2438','#c03a48'],['#1c7a6c','#3ac4a4'],['#a01c2c','#d83c44']),{w:.9,r1:.36,y1:.12});pauld(R,GOLD,{n:3,k:P(1.05,1.15,1.25),trim:'#ffd977',spike:s>2?'#ffd977':null});
  // monkey face: dark mask, pale muzzle, round ears
  R.add(sph(.225,1.02,.98,.95),s===1?bf:f,{j:'head',p:[0,1.03,0]}).add(sph(.105,1,.95,.5),fc,{j:'head',p:[.075,1.05,.145],r:[0,.35,0],mir:true,ol:0}).add(sph(.12,1.2,.75,.8),fc,{j:'head',p:[0,.945,.15],ol:.4}).add(sph(.024,1.3,.75,.6),'#4a2620',{j:'head',p:[0,1.0,.242],ol:0});mouth(R,'grin',.244,.935);
  R.add(sph(.085,.5,1,1),s===1?bf:f,{j:'head',p:[.25,1.03,-.01],mir:true}).add(sph(.058,.5,1,1),fc,{j:'head',p:[.268,1.03,.012],mir:true,ol:0});eyes(R,{x:.08,y:1.07,z:.196,brow:P('#8a4a28','#4a2620','#4a2620'),browR:-.15,s:.95});
  if(s===1){cap(R,f,1.5,-.4,.243);for(let r=0;r<2;r++)for(let i=0;i<9;i++){const a=(i-4)*.36;lock(R,[[Math.sin(a)*.16,1.17,.03-.1*r],[Math.sin(a)*.25,1.22+.08*Math.cos(a),-.0-.12*r],[Math.sin(a)*.32,1.2+.18*Math.cos(a),-.03-.16*r]],f,.06,.003);}for(const q of [1,-1])for(let i=0;i<3;i++)lock(R,[[q*.22,1.08-.06*i,-.03],[q*.27,.96-.06*i,-.01],[q*(.26-.02*i),.82-.02*i,.03]],f,.055,.004);mane(R,f,{n:5,y1:.82,r:.075,fl:.27});}
  else{cap(R,f,1.6,-.45,.24);R.add(tube([[.25,.99,.03],[.27,.9,.05],[.25,.82,.05]],.03,.012),GOLD,{j:'head',m:'g',mir:true});}
  if(s===1)R.add(tor(.246,.022),GOLD,{j:'head',p:[0,1.14,0],r:[PI/2-.16,0,0],s:[1,1,1.4],m:'g'}).add(tor(.04,.014,PI*1.5,12),GOLD,{j:'head',p:[.045,1.19,.24],r:[0,0,2.4],m:'g',mir:true}).add(sph(.03),'#ffb02a',{j:'head',p:[0,1.18,.25],m:'g'});else crown(R,GOLD,{y:1.15,r:.246,n:s>2?9:7,h:s>2?.27:.18,w:.045,gem:'#e83034',band:.032});
  R.add(tube([[.08,1.2,.05],[.16,1.5,.02],[.26,1.7,-.04],[.4,1.68,-.14]],.022,.006,20,7,t=>.7+1.5*t*(1-t)),s>2?'#ffe06a':['#e8942a','#ffd45a'],{j:'head',mir:true,m:s>2?'e':'m'});
  if(s===2)R.add(tube([[-.2,.82,-.1],[-.42,.8,-.24],[-.56,.92,-.3],[-.74,.84,-.36]],.05,.014,18,8),['#ff5a34','#ff9a3a'],{mir:true});if(s>1)greave(R,s===2?GOLD:'#38426c',1,s===2?'g':'m');
  R.joint('tail',[0,.4,-.16]);R.add(tube([[0,.4,-.15],[-.08,.24,-.36],[-.28,.3,-.48],[-.36,.52,-.44],[-.26,.64,-.42]],.034,.02),bf,{j:'tail'});
  if(s>2){cloud(R,['#f0d8b0','#fffdf2']);for(const [x,z,r] of [[.34,-.12,.1],[-.36,-.1,.095],[.32,.17,.085],[-.32,.18,.09]])R.add(sph(r,1.3,.7,1),['#f0d8b0','#fffdf2'],{j:'root',p:[x,.06,z]});halo(R,'#ffe45a',{r:.38,y:1.12,z:-.24,n:0});for(const a of [.9,-.9,2.1,-2.1])R.add(tor(.17,.012,PI*2,24),'#ffe88a',{j:'head',p:[Math.sin(a)*.42,1.12+Math.cos(a)*.42,-.27],r:[0,0,-a],s:[.45,1.3,1],m:'e'});}
  R.at(hR,[.12,0,.32],R.w,()=>{const j='armR';R.add(cyl(.028,.028,1.45,12),P(['#a8242c','#e84a3c'],['#1c5a90','#3a8cc4'],['#a01c24','#e03c34']),{j,p:[0,.12,0]});for(const q of [1,-1])R.add(cyl(.038,.038,.22,12),GOLD,{j,p:[0,.12+.65*q,0],m:'g'}).add(tor(.04,.013),'#ffe08a',{j,p:[0,.12+.53*q,0],r:[PI/2,0,0],m:'g'});if(s>2)for(const y of [.4,.0,-.2])R.add(tor(.032,.012),GOLD,{j,p:[0,y,0],r:[PI/2,0,0],m:'g'});});
  R.headR=.5;
},
zeus(R){
  const s=R.star,P=pick(R),sk='#ffe2cc',hr=['#dcdcea','#ffffff'],hR=[-.38,.78,.16],hL=[.36,.5,.16],tp=P(sk,'#b8504a','#3a5ca8'),tg=P('#fffaf0','#c4d4ee','#ffffff');
  human(R,{skin:sk,top:tp,legs:sk,shoe:P('#ffcf6a',sk,'#ffcf6a'),sleeve:P(sk,'#b8504a','#c03a34'),b:1.12,arm:.066,hR,hL,neck:.075,style:'cast'});
  if(s===1)R.add(sph(.09,1.15,.75,.55),'#ffeada',{p:[.08,.69,.115],mir:true,ol:.4});
  const sr=[[.175,.5],[.19,.4],[.225,.24],[.27,.08],[.25,.07]];R.add(lathe(sr,0,PI*2,36),P(['#dfe4f4','#ffffff'],['#a4b8e0','#ccdcf8'],['#e4e4f0','#ffffff']),{s:[1,1,.88]});
  const n=P(11,9,10);for(let i=0;i<n;i++){const a=i*2*PI/n,x=Math.sin(a),z=Math.cos(a)*.88,c=P('#ffc84a','#5a78c0',i%2?'#d83c34':'#3a62b0');R.add(tube([[x*.183,.48,z*.183],[x*.232,.26,z*.232],[x*.272,.095,z*.272]],P(.011,.012,.018),P(.018,.022,.034),6,6),c,{ol:.3});}hem(R,P('#ffc84a','#5a78c0',GOLD),.27,.075,'m');
  for(const [q,z] of [[1,1],[-1,-1]])R.add(tube(z>0?[[.2,.81,-.02],[.13,.74,.13],[-.04,.59,.185],[-.2,.46,.06]]:[[.2,.81,-.04],[.08,.72,-.15],[-.1,.56,-.17],[-.21,.46,-.02]],.075,.085,14,9),[P('#e8dcc8','#a4b8e0','#e0e0ee'),tg]);
  R.add(tube([[.13,.83,.03],[.06,.73,.165],[-.1,.59,.215],[-.23,.49,.1]],.014,.014),P('#ffc84a','#7a94d0',GOLD)).add(tube([[.25,.76,.03],[.17,.66,.165],[.03,.515,.215],[-.12,.42,.15]],.014,.014),P('#ffc84a','#7a94d0',GOLD));
  belt(R,GOLD,.184,.46);if(s===2)R.add(sph(.075,1,1,.5),'#2f7af0',{p:[.02,.47,.19],m:'s'}).add(tor(.078,.018),GOLD,{p:[.02,.47,.2],m:'g'});else R.add(sph(.05,1,1,.6),GOLD,{p:[.18,.8,.07],m:'g'});
  cape(R,P(['#e8dcc8','#fffaf0'],['#34468c','#5468b8'],['#e4e4f0','#ffffff']),{w:.95,r1:.36,y1:.08});
  cap(R,hr,1.88,-.56,.25);bigBeard(R,hr,{w:.2,len:P(.4,.4,.38),nose:'#ffd0b4'});fringe(R,hr,{n:4,a:1.1,part:.3,y:1.08,r:.05});mane(R,hr,{n:9,da:.38,y1:P(.6,.66,.6),r:.1,fl:.33,wav:.02,tip:.02});for(const q of [1,-1]){lock(R,[[q*.18,1.16,.08],[q*.27,1.0,.08],[q*.25,.84,.1],[q*.29,.7,.08]],hr,.07,.012);if(s>1)for(let i=0;i<4;i++)R.add(sph(.075),hr[1],{j:'head',p:[q*(.26+.03*(i%2)),1.08-.1*i,-.05]});}
  eyes(R,{y:1.045,brow:'#f0f0f8',browR:P(.05,-.25,-.15)});
  if(s===1){for(let i=0;i<14;i++){const a=(i/13-.5)*4.6,q=Math.sign(a)||1;R.add(sph(.056,.42,1.3,.45),i%2?'#ffd04a':'#f0b030',{j:'head',p:[Math.sin(a)*.262,1.155+.04*Math.cos(a),Math.cos(a)*.26],r:[0,a,-q*(i%2?.6:1.2)],m:'g'});}R.add(tor(.255,.012),'#c8862a',{j:'head',p:[0,1.15,0],r:[PI/2-.15,0,0]}).add(sph(.036),'#2f6ae8',{j:'head',p:[0,1.195,.275],m:'s'}).add(tor(.036,.01),GOLD,{j:'head',p:[0,1.195,.282],m:'g'});}
  else{crown(R,GOLD,{y:1.17,r:.255,n:s>2?11:7,h:s>2?.3:.22,w:.036,gem:'#2f8af8',band:.03});for(let i=0;i<10;i++){const a=(i-4.5)*.3;R.add(sph(.036,.5,1.2,.45),'#ffd977',{j:'head',p:[Math.sin(a)*.285,1.165+.045*Math.cos(a),Math.cos(a)*.283],r:[0,a,a>0?-1:1],m:'g',ol:.4});}}
  if(s===2)pauld(R,GOLD,{b:1.15,k:1.25,n:2,trim:'#ffd977'});bracer(R,hL,'armL');bracer(R,hR,'armR');
  R.at([hR[0]-.02,hR[1]+.02,hR[2]],[0,.35,.3],R.w*1.08,()=>{R.add(boltG(),P(['#ffc81e','#fff04a'],['#ffc81e','#fff04a'],['#e8fdff','#ffffff']),{j:'armR',m:'e'});if(s>2)R.add(ext(BOLT.map(p=>[p[0]*1.45,p[1]*1.07]),.02,.004),'#1ed8f8',{j:'armR',p:[0,0,-.012],m:'e'});});
  if(s>2){R.at([.38,.52,.2],[0,-.35,-.35],.8,()=>R.add(boltG(),'#e8fdff',{j:'armL',m:'e'}).add(ext(BOLT.map(p=>[p[0]*1.5,p[1]*1.08]),.02,.004),'#1ed8f8',{j:'armL',p:[0,0,-.012],m:'e'}));halo(R,'#ffc86a',{r:.5,y:1.14,z:-.28,n:12,len:.16,w:.022,r2:.36});for(let i=0;i<12;i++){const a=i*PI/6;R.add(cyl(.008,.008,.2,5),'#ffdc9a',{j:'head',p:[Math.sin(a)*.4,1.14+Math.cos(a)*.4,-.28],r:[0,0,-a],m:'e'});}cloud(R,['#d8d4e4','#ffffff']);}
  R.size=1.05;R.headR=.48;
},
// ───────── the ten later heroes
medusa(R){
  const s=R.star,P=pick(R),sk=P('#c4ecc0','#c4f0d0','#4ad8bc'),sn=P(['#2f9a4a','#6ed85a'],['#1f8f6a','#5ae0a0'],['#d8962a','#ffe05a']),dr=P(['#2f8a7a','#5cc8b0'],['#5a3a9a','#8a62d0'],['#c8861e','#f4c848']),tl=P(['#3fae58','#8ae070'],['#1f9a80','#6ae0b4'],['#1f9a90','#5aeed8']),bl=P('#f4f0c0','#fff0c0','#ffe48a'),hL=[.35,.6,.2],hR=[-.3,.53,.18];
  human(R,{skin:sk,top:dr,noLegs:true,hL,hR,style:'bow'});R.joint('tail',[0,.36,0],'root');
  R.add(tube([[0,.48,0],[0,.32,-.01],[.03,.17,.03],[.17,.1,.1],[.3,.09,-.04],[.2,.09,-.27],[-.08,.09,-.32],[-.31,.09,-.17],[-.36,.08,.08],[-.24,.07,.27],[-.38,.09,.4],[-.5,.17,.42]],.155,.014,46,11,t=>1-.28*Math.sin(Math.min(1,t*2.2)*PI)*.6),tl,{j:'tail',m:'s'});
  for(let i=0;i<5;i++)R.add(sph(.05-.004*i,1.7,.5,.45),bl,{j:'tail',p:[.02+.012*i*i*.6,.36-.052*i,.135+.012*i],ol:.25});
  for(const [x,z,a] of [[.3,-.05,1.3],[-.1,-.33,3.1],[-.34,-.05,4.9]])R.add(tor(P(.085,.085,.09),.016),s>1?GOLD:'#2a7a44',{j:'tail',p:[x,.09,z],r:[0,a+PI/2,0],m:s>1?'g':'m'});
  R.add(lathe([[.16,.49],[.19,.4],[.225,.27],[.205,.27]]),dr,{s:[1,1,.88]});hem(R,GOLD,.225,.27);belt(R,GOLD,.168,.47);R.add(sph(.045,1,1,.5),P('#38c878','#e83a7a','#5affc0'),{p:[0,.47,.165],m:'s'});
  if(s===1)R.add(tube([[-.16,.79,.05],[-.02,.68,.16],[.13,.55,.13]],.024,.024),GOLD);else{plate(R,P(0,'#c98a40',GOLD));for(const q of [1,-1])R.add(tor(.05,.014,PI*1.5,12),'#ffe08a',{p:[.07*q,.68,.145],r:[0,.35*q,q>0?0:PI/2],m:'g'});}
  collar(R,GOLD,P('#38a878','#6a48b0','#2fae88'));mane(R,sn,{n:7,y1:.72,r:.08,fl:.29});cap(R,sn,1.82,-.58,.243,'s');
  const W=P(9,11,13),hd=(p,a,k)=>{R.at(p,[0,a,0],k,()=>{R.add(sph(.052,.95,.72,1.35),sn[1],{j:'head',m:'s'}).add(sph(.013),s>2?'#ff3a4a':'#2a1420',{j:'head',p:[.032,.022,.034],m:s>2?'e':'u',mir:false}).add(sph(.013),s>2?'#ff3a4a':'#2a1420',{j:'head',p:[-.032,.022,.034],m:s>2?'e':'u'}).add(tube([[0,-.008,.066],[0,-.012,.1],[.012,-.012,.12]],.005,.003,4,4),'#ff4a5a',{j:'head',m:'u'});});};
  for(let i=0;i<W;i++){const a=(i/(W-1)-.5)*4.3,x=Math.sin(a),k=Math.cos(a),up=.13+.05*(i%2),e=[x*(.4+.05*(i%2)),1.17+k*.2+up*.5,.1+.1*k-.05*(i%2)];
    R.add(tube([[x*.15,1.2+k*.04,.02+k*.06],[x*.27,1.25+k*.12,-.03+k*.08],[x*.38,1.16+k*.24,.0+k*.06],[e[0],e[1],e[2]-.03]],.046,.032,14,7),sn,{j:'head',m:'s'});hd(e,x*.8,1);}
  for(const q of [1,-1]){R.add(tube([[q*.2,1.12,.08],[q*.27,.98,.12],[q*.22,.84,.17],[q*.28,.74,.22]],.045,.03,14,7),sn,{j:'head',m:'s'});hd([q*.285,.735,.25],q*.5,.95);}
  fringe(R,sn,{n:5,a:.85,y:1.13,r:.045,part:.12});
  if(s>1)crown(R,GOLD,{y:1.17,r:.24,n:9,h:P(0,.1,.17),gem:s>2?'#5affc0':'#e83a7a'});else R.add(tor(.246,.014),GOLD,{j:'head',p:[0,1.14,0],r:[PI/2-.18,0,0],m:'g'});
  eyes(R,{brow:P('#1f6a3a','#176a50','#9a6a1a'),browR:-.22});mouth(R,'smile');for(const q of [1,-1])R.add(cone(.03,.12,8),sk,{j:'head',p:[q*.25,1.01,0],r:[0,0,-q*1.35]});
  bracer(R,hL,'armL');bracer(R,hR,'armR');if(s>1)pauld(R,P(0,'#c98a40',GOLD),{n:s,k:1.02,trim:'#ffd977'});
  if(s>2){cape(R,['#1f1838','#4a3a78'],{w:.9,r1:.32,y1:.3});halo(R,'#6affc8',{r:.5,y:1.14,z:-.24,n:12,len:.1,w:.02});}
  quiver(R,P('#2a7a6a','#5a3a9a','#2a2040'),GOLD,'#a8f0a0');bow(R,'armL',hL,P(['#2f8a4a','#7ae05a'],['#a86a2a','#e8a84a'],['#d8901e','#ffe05a']),{h:P(.46,.52,.58),tip:s>2?'#6affc8':GOLD,str:s>2?'#8affd8':'#fff7dd'});R.headR=.5;
},
achilles(R){
  const s=R.star,P=pick(R),ar=P('#c4683c','#c4d0e2',GOLD),tr=P('#ffd27a',GOLD,'#fff0b0'),cl=P(['#b8342c','#e85a44'],['#22407e','#3d66b8'],['#d8dcea','#ffffff']),cr=P(['#c02a2a','#ff5a44'],['#2f5ad0','#6aa0ff'],['#b81c24','#f0463a']),hR=[-.4,.54,.16],hL=[.37,.55,.2],hr=['#c8842a','#ffc860'];
  human(R,{skin:'#ffdcc0',top:cl,shoe:'#8a5a3a',sleeve:P('#ffdcc0','#3d66b8','#ffffff'),b:1.12,arm:.066,hR,hL,neck:.07});
  plate(R,ar,1.12);for(const q of [1,-1]){R.add(tube([[q*.02,.72,.155],[q*.09,.7,.15],[q*.15,.735,.09]],.012,.012),tr,{m:'g'}).add(tube([[q*.02,.56,.158],[q*.08,.55,.147]],.01,.01),tr,{m:'g'});}if(s>1)R.add(sph(.05,1,1,.5),s>2?'#ff5a3a':'#3a9af0',{p:[0,.665,.16],m:'s'}).add(tor(.054,.014),GOLD,{p:[0,.665,.168],m:'g'});
  skirt(R,cl,.175,.265,.22);for(let i=0;i<11;i++){const a=(i-5)*.5;R.add(box(.07,.18,.02,.01),P('#9a5a3a','#6a7a98','#d8962a'),{p:[Math.sin(a)*.235,.355,Math.cos(a)*.2],r:[-.25*Math.cos(a),a,0]}).add(sph(.016),tr,{p:[Math.sin(a)*.262,.29,Math.cos(a)*.226],m:'g',ol:.4});}belt(R,tr,.182,.465,1.02);
  cape(R,cl===0?0:P(['#a82a28','#e84a3c'],['#24408c','#4a72d0'],['#c8281e','#ff6a3a']),{w:.95,r0:.21,r1:.36,y1:.1});pauld(R,ar,{b:1.13,n:P(2,3,3),k:P(1,1.12,1.2),trim:tr});greave(R,ar,1.12);
  for(let i=0;i<7;i++){const a=PI+(i-3)*.42,x=Math.sin(a),z=Math.cos(a);lock(R,[[x*.19,1.04,z*.19],[x*.25,.92,z*.25],[x*.29,P(.78,.76,.72)+.05*(i%2),z*.29]],hr,.075,.01);}for(const q of [1,-1])lock(R,[[q*.18,1.07,.13],[q*.225,1.0,.15],[q*.215,.86,.13]],hr,.045,.008);for(const [x,y] of [[-.13,1.07],[-.05,1.095],[.05,1.09],[.14,1.06]])lock(R,[[x,1.17,.17],[x*1.05,1.13,.222],[x*1.25,y,.222]],hr,.032,.008);
  // open Corinthian helmet pushed up over the brow, with a tall horsehair crest
  R.add(new T.SphereGeometry(.268,24,12,0,PI*2,0,1.6),ar,{j:'head',p:[0,1.06,-.02],r:[-.3,0,0],m:'g'}).add(tor(.27,.02),tr,{j:'head',p:[0,1.085,-.01],r:[PI/2-.3,0,0],m:'g'});
  R.add(ext([[.0,.12],[.085,.1],[.09,-.05],[.03,-.17],[-.02,-.05]],.035,.012,true),ar,{j:'head',p:[.2,.98,.12],r:[0,.95,0],m:'g',mir:true}).add(box(.045,.13,.03,.012),tr,{j:'head',p:[0,1.13,.255],r:[-.25,0,0],m:'g'});
  for(let i=0;i<15;i++){const a=.95-i*.2,L=P(.15,.18,.23)*(1-.25*Math.abs(i-6)/8);R.add(ell(.034,L,.056),cr,{j:'head',p:[0,1.06+Math.cos(a)*(.27+L*.72),-.02+Math.sin(a)*(.27+L*.72)],r:[a,0,0],ol:.7});}R.add(tube([[0,1.17,.25],[0,1.33,.12],[0,1.345,-.1],[0,1.18,-.27]],.024,.024),tr,{j:'head',m:'g'});
  eyes(R,{brow:'#b8782a',browR:-.26});mouth(R,s>1?'grin':'smile');bracer(R,hR,'armR',ar);
  R.at([hL[0]+.03,hL[1],hL[2]+.09],[0,.35,0],R.w*.98,()=>{const j='armL',f=P('#c02a2a','#2f5ad0','#ff5a2a');R.add(sph(.25,1,1,.3),ar,{j,m:'g'}).add(tor(.245,.03),tr,{j,m:'g'}).add(tor(.155,.02),f,{j,p:[0,0,.062]}).add(sph(.07,1,1,.6),tr,{j,p:[0,0,.07],m:'g'});for(let i=0;i<8;i++){const a=i*PI/4;R.add(cone(.024,.075,6),s>2?'#fff0a0':f,{j,p:[Math.sin(a)*.112,Math.cos(a)*.112,.074],r:[0,0,-a],m:s>2?'e':'m',ol:.3});}});
  R.at(hR,[.5,0,.1],R.w,()=>{const j='armR',b=s>2?'#fff4b0':'#e4ecf8';R.add(cyl(.024,.024,.16,8),'#7a3a2a',{j}).add(box(.2,.04,.06,.015),tr,{j,p:[0,.1,0],m:'g'}).add(sph(.036),tr,{j,p:[0,-.1,0],m:'g'}).add(ext([[-.045,0],[-.05,.3],[-.035,.5],[0,.66],[.035,.5],[.05,.3],[.045,0]],.02,.012),b,{j,p:[0,.11,0],m:s>2?'e':'g'}).add(box(.012,.46,.04,.004),s>2?'#ffb03a':'#a8b4c8',{j,p:[0,.36,0],ol:0});});
  if(s>2){for(const q of [1,-1])for(let i=0;i<3;i++)R.add(ell(.1-.015*i,.026,.012),'#fff4c0',{j:q>0?'legL':'legR',p:[q*(.22+.015*i),.13+.045*i,-.06],r:[0,q*.5,q*(.35+.25*i)],m:'e'});halo(R,'#ffd86a',{r:.47,y:1.12,z:-.28,n:14,len:.13,w:.026});}
  R.headR=.52;R.size=1.03;
},
skadi(R){
  const s=R.star,P=pick(R),hr=P(['#86bcd8','#d4f0fa'],['#5abce8','#c0f0ff'],['#8ad8f4','#ecfcff']),fu=P(['#d8d0c8','#ffffff'],['#dce6f4','#ffffff'],['#dce6f4','#ffffff']),ct=P(['#2f5590','#4a7cc4'],['#2f4a94','#4a72cc'],['#e0ecf8','#ffffff']),tr=P('#b87a48','#c8d8ec',GOLD),ic=P(['#58b8f0','#c8f0ff'],['#48b0ff','#c0f0ff'],['#30c8ff','#d8ffff']),hL=[.35,.6,.2],hR=[-.3,.53,.17];
  human(R,{skin:S.pale,top:ct,legs:P('#4a5a78','#2a3a6a','#4a68b0'),shoe:fu,sleeve:ct,hL,hR,style:'bow'});
  R.add(lathe([[.16,.49],[.2,.38],[.25,.24],[.228,.24]]),ct,{s:[1,1,.88]});for(let i=0;i<15;i++){const a=i*PI*2/15;R.add(sph(.052,1.1,.85,1),fu,{p:[Math.sin(a)*.24,.235,Math.cos(a)*.212],ol:.6});}
  R.add(box(.055,.4,.02,.01),fu[1],{p:[0,.52,.17],r:[-.05,0,0]});for(const y of [.68,.58])R.add(sph(.018),tr,{p:[.05,y,.17],m:'g',mir:true,ol:.4});belt(R,P('#7a5238','#c8d8ec',GOLD),.175,.46,1,s>1?'g':'m');R.add(new T.OctahedronGeometry(.04).scale(1,1.2,.5),ic,{p:[0,.46,.185],m:'s'});
  for(let i=0;i<13;i++){const a=i*PI*2/13;R.add(sph(.072,1,.85,1),fu,{p:[Math.sin(a)*.175,.8+.015*(i%2),Math.cos(a)*.15],ol:.7});}
  for(const [j,q,H] of [['armL',1,hL],['armR',-1,hR]])for(let i=0;i<5;i++){const a=i*1.257;R.add(sph(.036),fu,{j,p:[H[0]-.012*q+Math.cos(a)*.052,H[1]+.05+Math.sin(a)*.03,H[2]-.03+Math.sin(a)*.045],ol:.5});}
  for(let i=0;i<6;i++){const a=i*PI/3;R.add(sph(.045),fu,{j:'legL',p:[.105+Math.sin(a)*.065,.2,Math.cos(a)*.065],mir:'legR',ol:.5});}
  cap(R,hr,1.85,-.6,.243);fringe(R,hr,{n:7,a:1.05,y:1.09,r:.046});for(const q of [1,-1]){lock(R,[[q*.19,1.12,.1],[q*.25,.94,.13],[q*.21,.76,.16],[q*.19,.56,.17]],hr,.06,.02);R.add(tor(.03,.014),tr,{j:'head',p:[q*.192,.62,.168],r:[PI/2,0,0],m:'g'});}mane(R,hr,{n:6,y1:P(.7,.62,.5),r:.08,fl:.28});
  if(s===1){for(let i=0;i<13;i++){const a=(i/12-.5)*4.7;R.add(sph(.06),fu,{j:'head',p:[Math.sin(a)*.265,1.07+Math.cos(a)*.235,.035],ol:.7});}R.add(new T.SphereGeometry(.275,22,12,0,PI*2,0,1.85),ct,{j:'head',p:[0,1.05,-.05],r:[-.9,0,0]});}
  else{const n=P(0,7,9);R.add(tor(.248,.02),tr,{j:'head',p:[0,1.14,0],r:[PI/2-.18,0,0],m:'g'});for(let i=0;i<n;i++){const a=(i-(n-1)/2)*.36,L=P(0,.17,.27)*(1-.13*Math.abs(i-(n-1)/2));R.add(new T.OctahedronGeometry(1).scale(.032,L*.62,.028),ic,{j:'head',p:[Math.sin(a)*.25,1.2+L*.4+.03*Math.cos(a),Math.cos(a)*.24],r:[.1,0,-a*.35],m:'s'});}
    for(const q of [1,-1])for(let i=0;i<4;i++)R.add(sph(.05),fu,{j:'head',p:[q*.25,1.06-.055*i,-.02],ol:.6});}
  eyes(R,{brow:'#7a9ac8',browR:-.1,c:'#2f9af0'});mouth(R,'flat');
  if(s>1){cape(R,P(0,['#22387a','#4468bc'],['#a8d0f0','#ffffff']),{w:.95,r1:.37,y1:.1});for(let k=0;k<3;k++)R.add(new T.OctahedronGeometry(1).scale(.035,.12-.02*k,.03),ic,{p:[.24+.045*k,.88-.04*k,-.01],r:[0,0,-.35-.3*k],m:'s',mir:true});R.add(tube([[-.14,.76,.08],[0,.7,.17],[.14,.76,.08]],.014,.014),tr,{m:'g'});}
  if(s>2){for(let i=0;i<6;i++){const a=i*PI/3;R.at([0,1.14,-.27],[0,0,-a],1,()=>{R.add(box(.022,.52,.014,.005),'#b8f4ff',{j:'head',p:[0,.29,0],m:'e'});for(const [y,l] of [[.34,.13],[.45,.1]])for(const q of [1,-1])R.add(box(.018,l,.012,.004),'#b8f4ff',{j:'head',p:[q*l*.34,y+l*.3,0],r:[0,0,-q*.8],m:'e'});});}orbit(R,5,.6,.55,()=>R.add(new T.OctahedronGeometry(.045).scale(.7,1.5,.7),'#8ae8ff',{...OB,m:'e'}));}
  quiver(R,P('#7a5238','#2f4a94','#88b8e8'),tr,'#c8f0ff');bow(R,'armL',hL,ic,{h:P(.48,.54,.62),m:'s',tip:s>1?'#e8ffff':'#c8a070',str:'#c8f8ff'});
  if(s>1)R.at(hL,[0,.7,0],R.w,()=>{for(const q of [1,-1])for(const y of [.18,.34])R.add(new T.OctahedronGeometry(1).scale(.022,.075,.022),ic,{j:'armL',p:[0,q*y,.12-.09*(y-.18)*5],r:[q*.9,0,0],m:'s'});});
},
odin(R){
  const s=R.star,P=pick(R),hr=P(['#8a8ea4','#c8ccdc'],['#a8aec4','#e4e8f4'],['#d0d4e4','#ffffff']),rb=P(['#34486a','#56709c'],['#262c5c','#44509c'],['#1c2452','#38489c']),tr=P('#c0a070',GOLD,GOLD),cp=P(['#7a2830','#b84a44'],['#8a2430','#c8443c'],['#e0e4f2','#ffffff']),hR=[-.4,.58,.17],hL=[.34,.5,.17];
  human(R,{skin:'#ffdcc4',top:rb,legs:'#3a3e58',shoe:P('#6a4a3a','#5a6480',GOLD),sleeve:rb,b:1.12,arm:.066,hR,hL,neck:.075,style:'cast'});
  R.add(lathe([[.175,.49],[.2,.38],[.25,.16],[.23,.16]]),rb,{s:[1.03,1,.9]});hem(R,tr,.255,.16);flap(R,P('#8a94b0','#983050','#f0f2fa'),{w:.12,h:.32,y:.32,z:.215,trim:tr});belt(R,P('#7a5238',GOLD,GOLD),.186,.465,1,s>1?'g':'m');R.add(sph(.05,1,1,.5),P('#c0a070','#5ab0f0','#5ae0ff'),{p:[0,.465,.18],m:'s'}).add(tor(.052,.014),tr,{p:[0,.465,.19],m:'g'});
  cape(R,cp,{w:1.05,r0:.24,r1:.4,y1:.08});if(s>1){plate(R,P(0,'#a8b4cc',GOLD),1.12);pauld(R,P(0,'#a8b4cc',GOLD),{b:1.15,k:1.2,n:P(0,2,3),trim:tr});}
  for(let i=0;i<11;i++){const a=PI+(i-5)*.46;R.add(sph(.085,1,.85,1),P('#6a5a5a','#4a4a62','#ffffff'),{p:[Math.sin(a)*.23,.815+.015*(i%2),Math.cos(a)*.17],ol:.7});}
  cap(R,hr,1.85,-.56,.247);mane(R,hr,{n:8,y1:.6,r:.09,fl:.31});bigBeard(R,hr,{w:.19,len:P(.36,.4,.42),nose:'#ffc8ac'});for(const q of [1,-1])lock(R,[[q*.18,1.14,.1],[q*.26,.98,.11],[q*.24,.8,.13]],hr,.06,.012);
  eyes(R,{y:1.045,brow:hr[1],browR:-.24,c:'#3a8ae0'});
  // the eye given to Mimir's well
  R.add(sph(.082,1,1.06,.34),P('#3a2c30','#2a2438',GOLD),{j:'head',p:[.092,1.045,.192],r:[-.05,.4,0],m:s>2?'g':'m'}).add(tube([[.12,1.09,.21],[.0,1.17,.232],[-.16,1.2,.16]],.013,.013),'#2a2030',{j:'head'}).add(tube([[.14,1.03,.19],[.225,.98,.07]],.013,.013),'#2a2030',{j:'head'});if(s>1)R.add(new T.OctahedronGeometry(.026),s>2?'#5ae0ff':GOLD,{j:'head',p:[.105,1.045,.224],m:s>2?'e':'g',ol:.4});
  if(s===1){ // wanderer's wide hat
    R.at([0,1.19,-.01],[-.12,0,.07],1,()=>R.add(lathe([[.0,.02],[.24,.02],[.34,.0],[.45,-.045],[.455,-.06],[.34,-.02],[.2,-.01]],0,PI*2,30),['#2f3f60','#4f6794'],{j:'head'}).add(lathe([[.245,0],[.225,.12],[.15,.26],[.06,.37],[0,.39]]),['#34486a','#5f7aa8'],{j:'head'}).add(tor(.243,.024),'#c0a070',{j:'head',p:[0,.035,0],r:[PI/2,0,0]}));}
  else{R.add(new T.SphereGeometry(.268,24,12,0,PI*2,0,1.55),P(0,'#a8b4cc',GOLD),{j:'head',p:[0,1.07,-.02],r:[-.28,0,0],m:'g'}).add(tor(.27,.024),tr,{j:'head',p:[0,1.12,-.01],r:[PI/2-.24,0,0],m:'g'}).add(tube([[0,1.17,.255],[0,1.33,.14],[0,1.37,-.08],[0,1.2,-.27]],.026,.022),tr,{j:'head',m:'g'}).add(new T.OctahedronGeometry(.045).scale(.9,1.3,.5),s>2?'#5ae0ff':'#5ab0f0',{j:'head',p:[0,1.2,.265],m:'s'});
    for(let i=0;i<6;i++)R.add(ell(.04,P(0,.2,.27)-.025*i,.018),s>2?['#e0a02e','#ffeeb0']:['#c09a5c','#f4e6c4'],{j:'head',p:[.285+.04*i,1.32-.04*i,-.03-.015*i],r:[0,0,-.18-.24*i],mir:true});}
  const crow=(j,p,yaw,k)=>R.at(p,[0,yaw,0],k,()=>{const c=['#1c1c30','#34365a'];R.add(sph(.07,.85,.95,1.35),c,{j,r:[-.35,0,0]}).add(sph(.05),c,{j,p:[0,.085,.06]}).add(cone(.02,.075,6),'#e8a83a',{j,p:[0,.08,.125],r:[PI/2,0,0]}).add(sph(.012),s>2?'#5ae0ff':'#ffffff',{j,p:[.036,.1,.09],m:s>2?'e':'u',ol:0}).add(sph(.012),s>2?'#5ae0ff':'#ffffff',{j,p:[-.036,.1,.09],m:s>2?'e':'u',ol:0}).add(ell(.026,.085,.05),c[1],{j,p:[.058,.0,-.04],r:[.9,0,-.1],mir:false}).add(ell(.026,.085,.05),c[1],{j,p:[-.058,.0,-.04],r:[.9,0,.1]}).add(box(.06,.015,.12,.007),c[0],{j,p:[0,-.02,-.13],r:[.35,0,0]});});
  crow('body',[.33,s>1?.95:.9,-.03],.35,1.15);if(s>1)crow('body',[-.33,.95,-.03],-.35,1.15);
  bracer(R,hL,'armL',tr);bracer(R,hR,'armR',tr);
  R.at(hR,[.06,0,.06],R.w,()=>{const j='armR',b=P('#3ac0f4','#4ab4ff','#ffd86a');R.add(cyl(.02,.02,1.3,10),P('#7a5238','#5a4a6a','#c8923a'),{j,p:[0,.08,0]}).add(ext([[0,.34],[.075,.13],[.045,.02],[.02,-.02],[-.02,-.02],[-.045,.02],[-.075,.13]],.026,.012),b,{j,p:[0,.75,0],m:s>2?'e':'g'}).add(tor(.034,.014),tr,{j,p:[0,.71,0],r:[PI/2,0,0],m:'g'});for(const q of [1,-1])R.add(tube([[0,.68,0],[q*.08,.72,0],[q*.1,.8,0]],.018,.005),tr,{j,m:'g'});if(s>1)for(let i=0;i<4;i++)R.add(box(.012,.05,.046,.003),s>2?'#5ae0ff':'#8ad0ff',{j,p:[0,.3+.09*i,0],r:[0,0,i%2?.6:-.6],m:'e',ol:0});});
  if(s===2)flame(R,'#3a9af0','#c8f0ff',{j:'armL',p:[hL[0]+.02,hL[1]+.12,hL[2]+.04]},1.15);
  if(s>2){halo(R,'#6ae4ff',{r:.52,y:1.12,z:-.3,n:0,r2:.41});for(let i=0;i<10;i++){const a=i*PI/5;R.at([Math.sin(a)*.465,1.12+Math.cos(a)*.465,-.3],[0,0,-a],1,()=>{R.add(box(.012,.075,.012,.003),'#c8f8ff',{j:'head',m:'e'}).add(box(.012,.045,.012,.003),'#c8f8ff',{j:'head',p:[.014,.018,0],r:[0,0,i%2?.8:-.8],m:'e'});});}flame(R,'#28b8f0','#d8ffff',{j:'armL',p:[hL[0]+.02,hL[1]+.12,hL[2]+.04]},1.4);}
  R.size=1.05;R.headR=.5;
},
sobek(R){
  const s=R.star,P=pick(R),g=P('#62c44c','#22ac7c','#1f9e84'),bl=P('#e4efb0','#d8f0c4','#ffe8a0'),dk=P('#3c7a40','#246a58','#1c4a68'),kl=P(['#e4dcc8','#ffffff'],['#2f5ab0','#4a82e0'],['#e8dcc0','#ffffff']),hR=[-.43,.52,.16],hL=[.4,.52,.2];
  human(R,{skin:g,top:[bl,bl],shoe:g,b:1.28,arm:.078,hR,hL,head:false,neck:.12});
  for(const y of [.55,.62,.69])R.add(tube([[-.13,y,.115],[0,y-.012,.165],[.13,y,.115]],.006,.006,8,4),dk,{ol:0});R.add(sph(.19,1.28,.95,.7),g,{p:[0,.65,-.05]});
  skirt(R,kl,.2,.275,.23);stripes(R,P('#c8b890','#244888','#c8a050'),12,{r1:.2,r2:.275,y2:.23,w:.006});R.add(box(.12,.24,.025,.01),GOLD,{p:[0,.33,.232],r:[-.2,0,0],m:'g'}).add(box(.065,.22,.03,.01),P('#2f8a7a','#d83a34','#2f7ad0'),{p:[0,.33,.238],r:[-.2,0,0]});belt(R,GOLD,.208,.46,1.04);collar(R,GOLD,P('#2f9a8a','#2f5ab0','#2f7ad0'),.785,1.2);
  // crocodile head: long flat snout, teeth outside, eyes on top
  R.add(sph(.205,1.08,.86,1),g,{j:'head',p:[0,1.0,-.01]}).add(sph(.13,1.05,.55,1.75),g,{j:'head',p:[0,.985,.25]}).add(sph(.12,1.0,.36,1.7),bl,{j:'head',p:[0,.915,.225]}).add(sph(.05,1.25,.7,.8),g,{j:'head',p:[0,1.045,.43]}).add(sph(.013),'#1c2a20',{j:'head',p:[.03,1.075,.455],m:'u',mir:true}).add(tube([[-.14,.945,.14],[-.115,.94,.36],[0,.94,.455],[.115,.94,.36],[.14,.945,.14]],.006,.006,20,5),'#1c3a24',{j:'head',m:'u'});
  for(const [x,z] of [[.128,.2],[.126,.28],[.108,.36],[.07,.425],[.024,.448]])R.add(cone(.019,.06,6),'#ffffff',{j:'head',p:[x,.918,z],r:[PI,0,0],m:'s',mir:true,ol:.4});
  R.add(sph(.08,1,1,.95),g,{j:'head',p:[.105,1.135,.09],mir:true});for(const q of [1,-1]){R.add(sph(.056,1,1.05,.5),'#ffffff',{j:'head',p:[q*.112,1.142,.142],r:[0,q*.2,0],m:'u'}).add(sph(.034,.7,1.25,.4),'#14201a',{j:'head',p:[q*.108,1.14,.165],r:[0,q*.2,0],m:'u'}).add(sph(.011),'#ffffff',{j:'head',p:[q*.108+.018,1.165,.178],m:'u'}).add(box(.1,.024,.05,.01),dk,{j:'head',p:[q*.108,1.19,.12],r:[.1,q*.2,q*.28]});}
  for(let i=0;i<5;i++)R.add(cone(.042,.1,6),dk,{j:'head',p:[0,1.18-.06*i,-.1-.045*i],r:[-.6-.3*i,0,0]});for(let i=0;i<4;i++)R.add(cone(.05,.12,6),dk,{p:[0,.74-.1*i,-.2],r:[-1.2,0,0]});
  R.joint('tail',[0,.42,-.16]);R.add(tube([[0,.45,-.12],[.02,.27,-.34],[.12,.13,-.5],[.3,.1,-.52],[.44,.16,-.42]],.13,.016,20,9),[bl,g],{j:'tail'});for(let i=0;i<5;i++)R.add(cone(.036-.003*i,.09,6),dk,{j:'tail',p:[[.01,.38,-.32],[.05,.27,-.46],[.14,.22,-.55],[.26,.18,-.56],[.37,.19,-.5]][i],r:[-.5,0,-.15*i]});
  if(s===1)R.add(tor(.2,.022),GOLD,{j:'head',p:[0,1.12,-.05],r:[PI/2-.35,0,0],m:'g'}).add(sph(.034),'#2f9a8a',{j:'head',p:[0,1.2,.13],m:'s'});
  else{R.add(tube([[.06,1.24,-.03],[.22,1.27,-.03],[.34,1.24,-.03],[.4,1.31,-.03]],.03,.008),GOLD,{j:'head',m:'g',mir:true}).add(cyl(.12,.14,.07,16),GOLD,{j:'head',p:[0,1.21,-.05],m:'g'}).add(sph(.085,1,1,.4),['#ff8a2a','#ffc83a'],{j:'head',p:[0,1.36,.0],m:'e'});for(const q of [1,-1])for(let i=0;i<P(0,1,2);i++)R.add(ell(.055-.01*i,P(0,.17,.24)-.05*i,.018),i?GOLD:P(0,['#2f5ab0','#5ab0f0'],['#e8a432','#fff4cc']),{j:'head',p:[q*(.065+.09*i),1.44-.02*i,-.06],r:[0,0,-q*(.12+.3*i)]});pauld(R,GOLD,{b:1.3,k:1.22,n:s,trim:'#ffd977',spike:s>2?GOLD:null});greave(R,GOLD,1.28);}
  bracer(R,hL,'armL');bracer(R,hR,'armR');
  R.at(hR,[.35,0,.12],R.w,()=>{const j='armR',b=P('#d8a050','#c8d4e8','#ffe48a');R.add(cyl(.026,.026,.3,10),'#7a4a30',{j,p:[0,.04,0]}).add(tor(.03,.012),GOLD,{j,p:[0,.18,0],r:[PI/2,0,0],m:'g'}).add(ext([[-.03,.18],[-.028,.36],[.03,.44],[.12,.52],[.13,.66],[.03,.78],[.05,.8],[.19,.72],[.22,.54],[.12,.4],[.045,.33],[.035,.18]],.028,.012),b,{j,m:'g'});});
  R.at([hL[0]+.02,hL[1]-.04,hL[2]+.1],[0,.3,0],R.w,()=>{const j='armL',sh=[[-.17,-.34],[-.185,.12],[-.15,.28],[0,.36],[.15,.28],[.185,.12],[.17,-.34]];R.add(ext(sh.map(q=>[q[0]*1.1,q[1]*1.06]),.03,.014),GOLD,{j,m:'g'}).add(ext(sh.map(q=>[q[0]*.92,q[1]*.92]),.04,.014),P(['#a8582e','#dc9054'],['#2c3f9c','#4a72e0'],['#1f4a9c','#3a86d8']),{j,p:[0,0,.012]}).add(sph(.07,1,1,.5),P('#2f66d8','#ffb83a','#22306a'),{j,p:[0,.08,.045],m:'s'}).add(tor(.075,.016),GOLD,{j,p:[0,.08,.045],m:'g'});for(const y of [-.12,-.2])R.add(tube([[-.13,y,.045],[-.06,y+.025,.045],[0,y,.045],[.06,y+.025,.045],[.13,y,.045]],.012,.012),GOLD,{j,m:'g',ol:.3});});
  if(s>2){for(let i=0;i<9;i++){const a=i*PI*2/9;R.at([Math.sin(a)*.38,.06,Math.cos(a)*.34],[0,a,0],1,()=>{R.add(tube([[0,-.04,0],[.02,.1,.05],[-.01,.2,.02],[-.05,.22,-.03]],.06,.012,10,7),['#2a9ae0','#b8f8ff'],{j:'root',m:'s',ol:.6});});}}
  R.headC=[0,1.05,.08];R.headR=.5;R.size=1.02;
},
ra(R){
  const s=R.star,P=pick(R),sk='#b8744a',wh=P('#fff2dc','#ffffff','#fff6d8'),ac=P('#e8503a','#e8503a','#ff6a2a'),bl=P('#2f7ad0','#2f66d0','#2f66d0'),hR=[-.38,.7,.2],hL=[.34,.53,.18],sun=['#ff8a1e','#ffd83a'];
  human(R,{skin:sk,top:s===1?sk:wh,shoe:GOLD,hR,hL,b:1.04,arm:.058,style:'cast'});
  R.add(lathe([[.17,.49],[.19,.4],[.225,.2],[.205,.2]]),['#e4d4bc',wh],{s:[1.02,1,.88]});stripes(R,P('#e0c8a0','#e0b860','#f0a83a'),14,{r1:.17,r2:.225,y2:.2,w:.006});hem(R,GOLD,.225,.2);R.add(box(.115,.3,.025,.01),GOLD,{p:[0,.33,.196],r:[-.12,0,0],m:'g'}).add(box(.065,.28,.03,.01),bl,{p:[0,.33,.202],r:[-.12,0,0]});belt(R,GOLD,.178,.46);
  if(s>1)plate(R,GOLD,1.03);collar(R,GOLD,bl,.775,1.03);for(let i=0;i<20;i++){const a=i*PI/10;R.add(box(.032,.06,.012,.005),i%2?'#ffd86a':ac,{p:[Math.sin(a)*.232,.695,Math.cos(a)*.2],r:[-.3*Math.cos(a),a,0],ol:.3});}
  cape(R,P(['#d8b070','#fff0d0'],['#b83a28','#f0603a'],['#d8501e','#ffb03a']),{w:.95,r1:.35,y1:.1});if(s>1)pauld(R,GOLD,{n:s,k:1.12,trim:'#ffd977'});if(s>1)greave(R,GOLD,1.04);
  // nemes in white and gold
  R.add(cyl(.02,.028,.12,10),s>2?GOLD:'#2a2438',{j:'head',p:[0,.8,.16],r:[.12,0,0],m:'s'});const ban=P([wh,GOLD],[GOLD,wh],[GOLD,'#ff8a2a']);
  for(let i=0;i<9;i++){const t=i/9;R.add(new T.SphereGeometry(.246,24,4,0,PI*2,t*1.8,1.8/9+.01),ban[i%2],{j:'head',p:[0,1.035,-.022],r:[-.46,0,0]});}
  for(let i=0;i<7;i++)R.add(box(.1,.05,.055,.014),ban[i%2],{j:'head',p:[.212+.004*i,1.0-.047*i,.05+.012*i],r:[0,-.2,.06],mir:true});for(let i=0;i<5;i++)R.add(cyl(.12-.01*i,.112-.01*i,.056,14),ban[i%2],{j:'head',p:[0,.95-.053*i,-.19],r:[-.2,0,0]});
  R.add(tube([[-.225,1.1,.04],[-.13,1.15,.185],[0,1.165,.235],[.13,1.15,.185],[.225,1.1,.04]],.02,.02),GOLD,{j:'head',m:'g'}).add(tube([[0,1.15,.24],[0,1.22,.27],[0,1.29,.22],[0,1.335,.26]],.026,.02,14,8),GOLD,{j:'head',m:'g'}).add(sph(.034,1,.8,1.1),GOLD,{j:'head',p:[0,1.34,.27],m:'g'});
  eyes(R,{brow:'#2a1a20',browR:-.18,c:'#ffb01a'});for(const q of [1,-1])R.add(tube([[q*.12,1.03,.182],[q*.165,1.02,.15],[q*.195,1.035,.11]],.008,.004,6,5),'#1c1420',{j:'head',m:'u'});mouth(R,'smile');R.add(sph(.05,.6,1,.8),sk,{j:'head',p:[.238,1.0,.03],mir:true});
  // the sun disk he carries on his head, ringed by a cobra
  const D=P(.17,.2,.23),y=1.36+D;R.add(sph(D,1,1,.32),sun,{j:'head',p:[0,y,-.02],m:'e'}).add(tor(D+.012,.026,PI*2,32),GOLD,{j:'head',p:[0,y,-.02],m:'g'}).add(sph(D*.55,1,1,.3),'#fff0a0',{j:'head',p:[-D*.2,y+D*.2,.024],m:'e',ol:0});if(s>1)for(const q of [1,-1])R.add(tube([[q*.08,1.3,-.02],[q*(D+.06),y-.08,-.02],[q*(D+.1),y+.1,-.02],[q*(D+.03),y+.2,-.02]],.034,.008),GOLD,{j:'head',m:'g'});
  bracer(R,hL,'armL');bracer(R,hR,'armR');
  R.at([hR[0]-.01,hR[1]+P(.17,.19,.22),hR[2]+.05],0,1,()=>{const q=P(.08,.1,.125);R.add(sph(q),P(['#e8401e','#ff9a3a'],['#e8401e','#ff9a3a'],sun),{j:'armR',m:'e'}).add(sph(q*.5),'#fff6c0',{j:'armR',p:[.02,.03,q*.72],m:'e',ol:0});for(let i=0;i<8;i++){const a=i*PI/4;R.add(cone(.02,.075,6),'#ffc83a',{j:'armR',p:[Math.sin(a)*(q+.05),Math.cos(a)*(q+.05),0],r:[0,0,-a],m:'e'});}});
  R.at(hL,[.1,0,-.14],R.w,()=>{const j='armL';R.add(cyl(.018,.018,P(.62,.8,.95),10),GOLD,{j,p:[0,.05,0],m:'g'});for(let i=0;i<4;i++)R.add(tor(.02,.008),bl,{j,p:[0,-.12+.09*i,0],r:[PI/2,0,0]});const t=P(.36,.45,.525);R.add(tor(.06,.02,PI*1.15,12),GOLD,{j,p:[.06,t,0],r:[0,0,-.1],m:'g'});});
  if(s>2){wings(R,'#ffc83a','#ff6a2a',{at:[.1,.72,-.13],len:.88,n:11,a0:-.8,a1:.95,yaw:.35,m:'e'});wings(R,'#fff0a0','#ffb03a',{at:[.1,.7,-.105],len:.56,n:8,a0:-.7,a1:.8,yaw:.35,j:'wingL2',jr:'wingR2',m:'e'});for(let i=0;i<14;i++){const a=i*PI/7,L=i%2?.09:.16;R.add(cone(.03,L,5),'#ffd84a',{j:'head',p:[Math.sin(a)*(D+.05+L/2),y+Math.cos(a)*(D+.05+L/2),-.03],r:[0,0,-a],m:'e'});}}
  R.headR=.56;R.headC=[0,1.12,0];
},
dokkaebi(R){
  const s=R.star,P=pick(R),sk=P('#ffd0a8','#ffcca0','#3cb0ea'),hr=P(['#2a2838','#4a4662'],['#4a2a20','#8a5236'],['#e4ecff','#ffffff']),ve=P(['#2f6ab0','#4a90e0'],['#b82a34','#ee4a44'],['#28305c','#46549c']),pt=P(['#e0dcd0','#ffffff'],['#e8dcc0','#fff8e4'],['#e4e8f4','#ffffff']),sl=P('#fff8ea','#fff2dc','#f4f8ff'),hR=[-.42,.55,.17],hL=[.36,.48,.16],fr=['#2f8af0','#b8f4ff'];
  human(R,{skin:sk,top:ve,legs:pt,shoe:P('#c8a878','#3a3446',GOLD),sleeve:sl,b:1.12,arm:.068,hR,hL,neck:.07});
  // baggy trousers tied at the ankle, sleeveless vest over a white jacket
  R.add(sph(.115,1,1.35,1.05),pt,{j:'legL',p:[.12,.27,0],mir:'legR'}).add(tor(.078,.018),P('#e8503a',GOLD,GOLD),{j:'legL',p:[.118,.135,.004],r:[PI/2,0,0],mir:'legR'});
  R.add(lathe([[.17,.52],[.2,.44],[.235,.35],[.215,.35]]),ve,{s:[1.02,1,.9]});hem(R,P('#ffd06a',GOLD,GOLD),.235,.35,'m');for(const q of [1,-1])R.add(tube([[q*.09,.81,.06],[q*.05,.7,.155],[q*.012,.56,.168],[q*.012,.37,.215]],.018,.018),P('#ffd06a',GOLD,GOLD));R.add(tube([[-.1,.8,.06],[0,.7,.14],[.1,.8,.06]],.028,.028),sl);
  belt(R,P('#e8503a','#ffc83a','#e8402e'),.195,.475,1.02,'m');R.add(tube([[.06,.47,.18],[.09,.36,.24],[.07,.25,.25]],.028,.014),P('#e8503a','#ffc83a','#e8402e'));
  if(s>1){for(const [x,y] of [[.1,.62],[-.1,.62]])R.add(tor(.032,.01),GOLD,{p:[x,y,.15],r:[0,x*3,0],m:'g'});pauld(R,P(0,'#8a4a30',GOLD),{b:1.14,k:1.1,n:s,trim:GOLD});}
  cap(R,hr,1.85,-.55,.246);for(let r=0;r<3;r++){const n=[7,7,6][r];for(let i=0;i<n;i++){const a=(i-(n-1)/2)*.46,x=Math.sin(a),k=Math.cos(a),h=P(.13,.16,.22)*[1,1,.7][r];lock(R,[[x*.12,1.2+.04*k-.04*r,.08-.12*r],[x*.24,1.24+h*k*.5-.04*r,.03-.15*r],[x*(.36+.03*(i%2)),1.2+h*k*1.35+.04*(i%2)-.07*r,.0-.19*r]],hr,.075,.004);}}
  for(const q of [1,-1])for(let i=0;i<4;i++)lock(R,[[q*.19,1.12-.1*i,.03-.04*i],[q*.28,1.08-.11*i,.0-.05*i],[q*.37,1.05-.13*i,-.03-.06*i]],hr,.065,.004);mane(R,hr,{n:5,y1:.78,r:.085,fl:.3});fringe(R,hr,{n:6,a:1.0,y:1.11,r:.048});
  if(s>2)R.add(tor(.25,.022),GOLD,{j:'head',p:[0,1.14,0],r:[PI/2-.18,0,0],m:'g'}).add(sph(.036),'#ff5a3a',{j:'head',p:[0,1.19,.25],m:'s'});
  const hc=P(['#d8b88a','#fff4dc'],['#e8b04a','#fff0c0'],['#f0a82a','#fff08a']);if(s<3)R.add(cone(P(.06,.075),P(.19,.3),12),hc,{j:'head',p:[0,P(1.33,1.38),.12],r:[.25,0,0],m:'s'});else R.add(tube([[.1,1.23,.13],[.15,1.36,.16],[.14,1.5,.13],[.1,P(0,1.56,1.66),.09]],.052,.005),hc,{j:'head',m:s>2?'e':'s',mir:true});
  for(const q of [1,-1])R.add(cone(.05,.2,8),sk,{j:'head',p:[q*.29,1.03,-.01],r:[0,0,-q*1.2],s:[1,1,.6]});
  eyes(R,{brow:hr[0],browR:-.36,s:1.06,c:'#e8a01a'});mouth(R,'grin');for(const q of [1,-1])R.add(cone(.017,.05,6),'#ffffff',{j:'head',p:[q*.042,.932,.212],r:[.2,0,0],m:'u'});R.add(sph(.03,1.1,.6,.4),'#ff6a5a',{j:'head',p:[.15,.965,.165],r:[0,.7,0],m:'u',mir:true});
  bracer(R,hR,'armR',P('#8a5a3a',GOLD,GOLD),s>1?'g':'m');bracer(R,hL,'armL',P('#8a5a3a',GOLD,GOLD),s>1?'g':'m');
  R.at(hR,[.14,0,.18],R.w,()=>{const j='armR',c=P(['#8a5432','#c08850'],['#b0702e','#e8b060'],['#8a5432','#c08850']),m='m';R.add(tube([[0,-.16,0],[0,.08,0],[0,.36,0],[0,.72,0]],.034,.1,14,10),c,{j,m}).add(sph(.1,1,.55,1),c,{j,p:[0,.72,0],m}).add(sph(.046),c,{j,p:[0,-.17,0],m});for(let i=0;i<4;i++)for(let k=0;k<5;k++){const a=k*1.257+i*.6,r=.064+.0125*i;R.add(cone(.022,.06,6),P('#f0dcb0','#fff0b0','#ffffff'),{j,p:[Math.sin(a)*(r+.018),.34+.115*i,Math.cos(a)*(r+.018)],r:[Math.cos(a)*1.57,0,-Math.sin(a)*1.57],m:'s',ol:.5});}for(const y of [-.06,.0,.06])R.add(tor(.036,.01),P('#5a3422','#b8302a','#e8402e'),{j,p:[0,y,0],r:[PI/2,0,0]});if(s>2)for(let i=0;i<5;i++)flame(R,...fr,{j,p:[Math.sin(i*1.26)*.12,.55+.07*(i%3),Math.cos(i*1.26)*.12]},1.1);});
  if(s===1)flame(R,...fr,{j:'armL',p:[hL[0]+.02,hL[1]+.1,hL[2]+.05]},.8);else flame(R,...fr,{j:'armL',p:[hL[0]+.02,hL[1]+.12,hL[2]+.05]},P(0,1.15,1.5));
  if(s>1)orbit(R,P(0,3,6),.58,.62,()=>flame(R,...fr,{...OB},.8));if(s>2)cape(R,['#c02a24','#ff5a3a'],{w:.95,r1:.36,y1:.12});
},
yongwang(R){
  const s=R.star,P=pick(R),sk=P('#8accf4','#62e0d0','#ffeede'),hr=P(['#3a92dc','#9ce2ff'],['#1fb4ac','#8cf8ea'],['#c8dcf0','#ffffff']),rb=P(['#24427a','#3f68b0'],['#22406e','#3a66a8'],['#1a2464','#3448ac']),in_=P('#e8503a','#ffd06a','#5ae0e8'),tr=GOLD,hR=[-.42,.56,.18],hL=[.35,.56,.2],jade='#5af0c0';
  human(R,{skin:sk,top:rb,legs:rb,shoe:P('#2a2438','#2a2438',GOLD),sleeve:rb,b:1.16,arm:.066,hR,hL,neck:.075,style:'thrust'});
  R.add(lathe([[.18,.5],[.205,.4],[.25,.2],[.29,.07],[.265,.07]],0,PI*2,30),rb,{s:[1.03,1,.9]});hem(R,tr,.292,.07);for(let i=0;i<9;i++){const a=i*PI*2/9;R.add(tor(.05,.014,PI*1.2,10),s>2?'#5ae0ff':'#8ad8ff',{p:[Math.sin(a)*.279,.13,Math.cos(a)*.253],r:[0,a,0],ol:.3});}flap(R,in_,{w:.12,h:.38,y:.3,z:.235,trim:tr});
  // wide royal sleeves
  for(const [H,j,q] of [[hL,'armL',1],[hR,'armR',-1]])R.add(tube([[H[0]*.64,.66,H[2]*.28],[H[0]*.88,H[1]+.03,H[2]*.75],[H[0]*.93,H[1]-.0,H[2]*.86]],.075,.13,8,10),rb,{j}).add(tor(.12,.018),tr,{j,p:[H[0]*.935,H[1]+.0,H[2]*.87],r:[.4,q*1.1,0],m:'g'});
  R.add(sph(.105,1,1,.3),tr,{p:[0,.655,.15],r:[-.08,0,0],m:'g'}).add(tor(.105,.013),'#ffe08a',{p:[0,.655,.156],r:[-.08,0,0],m:'g'}).add(tube([[-.05,.62,.186],[-.02,.69,.19],[.03,.63,.192],[.05,.69,.186]],.013,.01),P('#e8503a','#1a6a80','#3448ac'),{ol:.2});R.add(tube([[-.13,.8,.05],[0,.75,.14],[.13,.8,.05]],.026,.026),'#ffffff');belt(R,P('#e8402e',jade,GOLD),.19,.475,1.04,s===1?'m':'g');R.add(box(.09,.065,.03,.012),jade,{p:[0,.475,.185],m:'s'});
  for(const q of [1,-1])R.add(sph(.095,1.15,.55,1.1),s>1?tr:rb,{p:[q*.25,.78,0],r:[0,0,-q*.35],m:s>1?'g':'m'}).add(sph(.03),tr,{p:[q*.27,.82,.05],m:'g'});if(s>1)pauld(R,GOLD,{b:1.18,k:1.22,n:s,trim:P(0,'#30a8b0','#5a78e0')});
  cape(R,P(['#1f3f88','#4a80d8'],['#d8e8ec','#ffffff'],['#2a3a98','#5a8af0']),{w:1.0,r0:.23,r1:.4,y1:.06});
  cap(R,hr,1.85,-.56,.247);mane(R,hr,{n:8,y1:.6,r:.09,fl:.31,wav:.03});for(const q of [1,-1])lock(R,[[q*.18,1.14,.1],[q*.255,.98,.12],[q*.25,.8,.14]],hr,.055,.012);
  bigBeard(R,hr,{w:.15,len:P(.36,.38,.42),nose:sk,must:false});for(const q of [1,-1])R.add(tube([[q*.02,.965,.215],[q*.12,.95,.24],[q*.24,.99,.25],[q*.34,.93,.24],[q*.42,.98,.2]],.022,.005,18,7),hr[1],{j:'head'});
  // dragon antlers and fin ears
  R.add(tube([[.12,1.24,-.02],[.2,1.38,-.05],[.2,1.52,-.1],[.27,P(1.62,1.68,1.78),-.12]],.036,.01),['#c8862a','#ffe08a'],{j:'head',m:'g',mir:true}).add(tube([[.195,1.42,-.06],[.29,1.47,-.03],[.33,1.56,-.02]],.024,.007),['#e0a03a','#ffe08a'],{j:'head',m:'g',mir:true});if(s>1)R.add(tube([[.2,1.53,-.1],[.12,1.6,-.12],[.1,1.7,-.12]],.02,.006),'#ffe08a',{j:'head',m:'g',mir:true});
  for(const q of [1,-1])for(let i=0;i<4;i++)R.add(ell(.115-.012*i,.022,.014),['#3a9ad8','#8af0f0'],{j:'head',p:[q*(.315-.01*i),1.08-.055*i,-.02],r:[0,q*.4,q*(.55-.32*i)],m:'s'});
  if(s===1)R.add(lathe([[.235,0],[.225,.13],[.12,.17],[0,.175]]),['#1c2440','#34406c'],{j:'head',p:[0,1.18,-.02],r:[-.12,0,0]}).add(lathe([[.16,0],[.15,.11],[.05,.15],[0,.15]]),['#1c2440','#34406c'],{j:'head',p:[0,1.31,-.09],r:[-.12,0,0]}).add(tor(.238,.018),tr,{j:'head',p:[0,1.19,-.02],r:[PI/2-.12,0,0],m:'g'}).add(sph(.04,1,1.2,.6),jade,{j:'head',p:[0,1.25,.215],m:'s'});
  else{crown(R,GOLD,{y:1.18,r:.245,n:P(0,9,11),h:P(0,.17,.25),gem:s>2?'#5ae0ff':jade,band:.03});for(let i=0;i<7;i++){const a=(i-3)*.4;R.add(sph(.02),i%2?'#ffffff':jade,{j:'head',p:[Math.sin(a)*.27,1.18+.03*Math.cos(a),Math.cos(a)*.27],m:'s',ol:.4});}}
  eyes(R,{y:1.045,brow:hr[0],browR:-.24,c:'#1fa8c8'});for(const [x,y,z] of [[.17,.985,.145],[.195,1.02,.115],[.185,.955,.115]])R.add(sph(.02,1,1,.4),'#8ad8e0',{j:'head',p:[x,y,z],r:[0,.9,0],m:'s',mir:true,ol:.2});
  R.at(hR,[.08,0,.08],R.w,()=>{const j='armR',b=P('#c8d8ec',GOLD,'#c0fcff');R.add(cyl(.021,.021,1.2,10),P('#2a4a8a','#1a6a80','#c8923a'),{j,p:[0,.06,0]}).add(cyl(.032,.024,.09,10),tr,{j,p:[0,.66,0],m:'g'}).add(tube([[0,.7,0],[.13,.72,0],[.15,.86,0],[.14,.98,0]],.024,.006),b,{j,m:s>2?'e':'g'}).add(tube([[0,.7,0],[-.13,.72,0],[-.15,.86,0],[-.14,.98,0]],.024,.006),b,{j,m:s>2?'e':'g'}).add(tube([[0,.68,0],[0,.9,0],[0,1.08,0]],.028,.006),b,{j,m:s>2?'e':'g'});if(s>1)R.add(sph(.042),jade,{j,p:[0,.72,.03],m:'s'});});
  R.at([hL[0]+.0,hL[1]+.17,hL[2]+.07],0,1,()=>{const q=P(.075,.092,.11);R.add(sph(q),P(['#ffb432','#fff2a8'],['#2fd074','#b0ffcc'],['#48b8ff','#e8ffff']),{j:'armL',m:'e'}).add(sph(q*.34),'#ffffff',{j:'armL',p:[-q*.35,q*.4,q*.75],m:'e',ol:0});if(s>1)R.add(tor(q*1.4,.012),'#a8fff4',{j:'armL',r:[1.2,.3,0],m:'e'});});
  if(s>1)for(let i=0;i<P(0,7,10);i++){const n=P(0,7,10),a=i*PI*2/n;R.at([Math.sin(a)*.42,.05,Math.cos(a)*.37],[0,a,0],P(0,.85,1.05),()=>R.add(tube([[0,-.04,0],[.03,.1,.05],[0,.2,.03],[-.05,.22,-.03]],.065,.012,10,7),['#2a80e0','#b8f4ff'],{j:'root',m:'s',ol:.6}));}
  if(s>2){R.joint('tail',[0,.3,-.25]);const c=['#1f8ae0','#7af0f8'];R.add(tube([[.42,.2,-.1],[.5,.5,-.3],[.1,.62,-.48],[-.42,.75,-.4],[-.55,1.15,-.38],[-.2,1.42,-.46],[.28,1.5,-.42],[.5,1.8,-.32],[.36,2.02,-.16]],.03,.1,54,10),c,{j:'tail',m:'s'}).add(sph(.13,1,.8,1.35),c,{j:'tail',p:[.33,2.03,-.06],r:[0,-.35,0],m:'s'}).add(sph(.085,1,.65,1.5),c[1],{j:'tail',p:[.28,1.98,.1],r:[0,-.35,0],m:'s'}).add(sph(.026),'#fff08a',{j:'tail',p:[.38,2.09,.04],m:'e'}).add(sph(.026),'#fff08a',{j:'tail',p:[.24,2.09,.0],m:'e'});for(const q of [-1,1])R.add(tube([[.33+q*.06,2.1,-.1],[.33+q*.13,2.22,-.16],[.33+q*.14,2.34,-.2]],.024,.005),GOLD,{j:'tail',m:'g'}).add(tube([[.27+q*.05,1.97,.2],[.27+q*.16,1.93,.26],[.27+q*.26,2.0,.24]],.01,.003),'#fff0b0',{j:'tail'});
    const cv=new T.CatmullRomCurve3([[.5,.5,-.3],[.1,.62,-.48],[-.42,.75,-.4],[-.55,1.15,-.38],[-.2,1.42,-.46],[.28,1.5,-.42],[.5,1.8,-.32]].map(V));for(let i=0;i<12;i++){const p=cv.getPointAt(i/11);R.add(cone(.034,.13,5),'#ffd84a',{j:'tail',p:[p.x+(p.x<-.3?-.07:0),p.y+.09,p.z-.04],r:[-.5,0,p.x<-.3?.8:-.1]});}}
  R.size=1.05;R.headR=.54;R.headC=[0,1.08,0];
},
cuchulainn(R){
  const s=R.star,P=pick(R),hr=P(['#b02028','#f04a3a'],['#ac1e28','#f04438'],['#d8201e','#ff8a3a']),tn=P(['#2f8a4a','#56c070'],['#2c4a8a','#4a78cc'],['#2a2430','#4a4058']),ar=P('#b8844a','#d8a040','#e8b83a'),tt='#4a8af0',hR=[-.4,.54,.17],hL=[.36,.5,.17],sk='#ffdcc4';
  human(R,{skin:sk,top:tn,legs:P('#7a5a44','#3a4468','#33303e'),shoe:P('#8a5a3a','#6a4a3a','#8a5a24'),sleeve:P(sk,tn,sk),b:1.08,arm:.066,hR,hL,neck:.068,style:'thrust'});
  skirt(R,tn,.172,.255,.24);for(let i=0;i<10;i++){const a=i*PI/5;R.add(tube([[Math.sin(a)*.182,.45,Math.cos(a)*.157],[Math.sin(a)*.258,.25,Math.cos(a)*.222]],.007,.009,3,5),P('#f0d060','#8ac8ff','#e8302a'),{ol:0});}for(const [r,y] of [[.222,.35],[.243,.285]])R.add(tor(r,.007),P('#f0d060','#8ac8ff','#e8302a'),{p:[0,y,0],r:[PI/2,0,0],s:[1,.87,1],ol:0});
  belt(R,P('#7a4a30','#8a5a3a',GOLD),.182,.462,1,s>2?'g':'m');R.add(tor(.045,.015),ar,{p:[0,.462,.178],m:'g'}).add(tor(.022,.01),ar,{p:[0,.462,.18],m:'g'});
  // plaid sash across the chest, pinned with a ring brooch
  R.add(tube([[.2,.8,-.05],[.13,.75,.12],[-.02,.62,.175],[-.18,.49,.09]],.05,.055,14,8),P(['#1f6a3a','#3fa85a'],['#8a2030','#c83c44'],['#8a1c1c','#d8342a']));for(const o of [-.02,.025])R.add(tube([[.2,.81+o,-.02],[.13,.765+o,.165],[-.02,.635+o,.226],[-.18,.5+o,.135]],.006,.006),P('#f0d060','#ffd06a','#ffb03a'),{ol:0});R.add(tor(.045,.013),ar,{p:[.15,.78,.13],r:[-.3,.5,0],m:'g'});
  if(s>1){plate(R,s>2?'#3a3444':'#b88a4a',1.08,s>2?'m':'g');R.add(tube([[.2,.8,-.05],[.13,.76,.14],[-.02,.63,.195],[-.18,.49,.1]],.045,.05,14,8),P(0,['#8a2030','#c83c44'],['#8a1c1c','#d8342a']));}
  // hound's head shoulder guard on one side, plain on the other
  if(s>1){const f=P(0,['#8a94a8','#c8d0dc'],['#3a3444','#6a6278']);R.at([.3,.83,.02],[0,.5,-.2],P(0,1,1.15),()=>{R.add(sph(.1,1,.9,1.1),f,{}).add(sph(.06,.95,.75,1.4),f,{p:[0,-.02,.1]}).add(sph(.022),'#1c1420',{p:[0,.005,.18]}).add(sph(.015),s>2?'#ff4a2a':'#ffd83a',{p:[.045,.03,.09],m:'e',ol:.3}).add(sph(.015),s>2?'#ff4a2a':'#ffd83a',{p:[-.045,.03,.09],m:'e',ol:.3}).add(cone(.034,.1,8),f,{p:[.055,.1,-.02],r:[0,0,-.2]}).add(cone(.034,.1,8),f,{p:[-.055,.1,-.02],r:[0,0,.2]});for(const x of [.03,-.03])R.add(cone(.011,.04,5),'#ffffff',{p:[x,-.055,.155],r:[PI,0,0]});});for(let i=0;i<s;i++)R.add(sph(.105-.008*i,1,.5,1.1),i%2?'#ffd977':ar,{p:[-.25-.03*i,.785-.048*i,0],r:[0,0,.42],m:'g'});greave(R,ar,1.08);}
  if(s!==1)cape(R,P(0,['#24407c','#4a74c4'],['#6a1418','#c02c28']),{w:.95,r1:.36,y1:.12});else cape(R,['#1f5a34','#3a9a58'],{w:.8,r1:.3,y1:.3});
  // wild upright hair
  cap(R,hr,1.85,-.56,.246);for(let r=0;r<3;r++){const n=[7,8,6][r];for(let i=0;i<n;i++){const a=(i-(n-1)/2)*.42,x=Math.sin(a),k=Math.cos(a),h=P(.2,.24,.4)*[1,1.1,.75][r];lock(R,[[x*.12,1.2+.04*k-.03*r,.09-.12*r],[x*.21,1.27+h*k*.55-.03*r,.04-.15*r],[x*(.29+.06*(i%2)),1.25+h*k*1.25+.05*(i%2)-.06*r,-.0-.19*r]],hr,.075,.003,s>2&&r===1?{m:'e'}:{});}}
  for(const q of [1,-1])for(let i=0;i<4;i++)lock(R,[[q*.19,1.12-.1*i,.03-.04*i],[q*.275,1.06-.11*i,-.01-.05*i],[q*.33,1.0-.13*i,-.05-.06*i]],hr,.065,.004);mane(R,hr,{n:6,y1:P(.7,.62,.6),r:.085,fl:.3});fringe(R,hr,{n:6,a:.95,y:1.09,r:.048});
  R.add(tor(.105,.022),ar,{p:[0,.815,.0],r:[PI/2+.15,0,0],m:'g'});eyes(R,{brow:hr[0],browR:-.32,c:'#2f9a4a'});mouth(R,'grin');if(s>1)for(const y of [.99,.965])R.add(tube([[.125,y,.17],[.19,y+.012,.112]],.007,.004,4,4),s>2?'#ff5a2a':tt,{j:'head',m:'u'});R.add(sph(.05,.6,1,.8),sk,{j:'head',p:[.24,1.0,.02],mir:true});
  for(const [H,j] of [[hL,'armL'],[hR,'armR']]){bracer(R,H,j,ar);if(s!==2)R.add(tor(.066,.01),s>2?'#ff4a2a':tt,{j,p:[H[0]*.84,.62,H[2]*.35],r:[1.2,0,0],ol:.2});}
  R.at(hR,[.12,0,.1],R.w*1.02,()=>{const j='armR',sh=P('#a82c34','#c02c34','#e8301e'),b=P('#8ad4f4','#e4b24a','#ffd84a'),m=s>2?'e':'g';R.add(cyl(.021,.021,1.25,10),sh,{j,p:[0,.06,0]});for(const y of [-.1,.2,.5])R.add(tor(.023,.009),ar,{j,p:[0,y,0],r:[PI/2,0,0],m:'g'});R.add(ext([[0,.4],[.05,.2],[.03,.02],[-.03,.02],[-.05,.2]],.026,.012),b,{j,p:[0,.68,0],m});for(let i=0;i<P(1,3,4);i++)for(const q of [1,-1])R.add(ext([[0,0],[q*.11,-.09],[q*.07,.0],[0,.07]],.02,.008),b,{j,p:[0,.75+.085*i,0],s:1-.13*i,m});});
  if(s>2){for(let i=0;i<8;i++){const a=i*PI/4;R.at([Math.sin(a)*.4,.08,Math.cos(a)*.35],0,1,()=>flame(R,'#ff2a1e','#ffb03a',{j:'root'},1.5));}orbit(R,4,.62,.7,()=>flame(R,'#ff2a1e','#ffb03a',{...OB},.8));}
  R.headR=.52;R.headC=[0,1.08,0];
},
morrigan(R){
  const s=R.star,P=pick(R),hr=P(['#1f1c30','#3c3858'],['#1f1c30','#45406a'],['#8a1428','#e8344a']),dr=P(['#1f6a48','#3a9a68'],['#7a1c2c','#b83444'],['#b07a3a','#ecc684']),tr=P('#c8d0dc',GOLD,GOLD),fe=P(['#1c2a34','#34505c'],['#1c1a2c','#3a3658'],['#16121e','#34283c']),gl=P('#5af0b8','#ff5a8a','#ff3a4a'),hR=[-.38,.58,.18],hL=[.36,.62,.2];
  human(R,{skin:'#fff0e8',top:dr,legs:'#2a2638',shoe:'#2a2438',sleeve:dr,hR,hL,arm:.054,style:'cast'});
  R.add(lathe([[.158,.49],[.185,.4],[.23,.22],[.29,.06],[.268,.06]],0,PI*2,30),dr,{s:[1,1,.9]});for(let i=0;i<13;i++){const a=i*PI*2/13;R.add(ell(.05,.105,.02),fe,{p:[Math.sin(a)*.285,.09,Math.cos(a)*.258],r:[-.25*Math.cos(a),a,.25*Math.sin(a)],ol:.5});}R.add(tube([[0,.44,.178],[0,.28,.226],[0,.1,.27]],.013,.018),tr,{m:'g'});belt(R,tr,.166,.468);R.add(new T.OctahedronGeometry(.04).scale(1,1.3,.5),gl,{p:[0,.462,.18],m:'s'});
  if(s>1)plate(R,P(0,'#3a3650','#3a2432'),1,'m');R.add(tube([[-.13,.79,.06],[-.06,.7,.15],[0,.64,.172],[.06,.7,.15],[.13,.79,.06]],.014,.014),tr,{m:'g'}).add(new T.OctahedronGeometry(.036).scale(1,1.3,.5),gl,{p:[0,.69,.165],m:'s'});
  // crow-feather mantle
  for(let k=0;k<P(2,2,3);k++)for(let i=0;i<13;i++){const a=PI+(i-6)*.4;R.add(ell(.05,.13-.015*k,.022),k%2?fe[1]:fe,{p:[Math.sin(a)*(.235+.03*(1-k)),.78+.06*k-.05,Math.cos(a)*(.185+.03*(1-k))-.01],r:[.5*Math.cos(a),a,-.5*Math.sin(a)],ol:.6});}
  cape(R,fe,{w:1.0,r0:.2,r1:.38,y1:.08});for(const [H,j] of [[hL,'armL'],[hR,'armR']])R.add(tube([[H[0]*.7,.67,H[2]*.35],[H[0]*.9,H[1]+.02,H[2]*.8]],.062,.095,6,9),dr,{j}).add(tor(.088,.012),tr,{j,p:[H[0]*.905,H[1]+.015,H[2]*.81],r:[.4,Math.sign(H[0])*1.1,0],m:'g'});
  cap(R,hr,1.86,-.6,.244);fringe(R,hr,{n:7,a:1.05,y:1.09,r:.046});for(const q of [1,-1])lock(R,[[q*.19,1.12,.1],[q*.26,.94,.13],[q*.23,.74,.16],[q*.27,.54,.16]],hr,.062,.01);mane(R,hr,{n:8,da:.38,y1:P(.42,.38,.3),r:.095,fl:.32,wav:.02});
  // raven circlet
  if(s===1)R.add(tor(.247,.016),tr,{j:'head',p:[0,1.14,0],r:[PI/2-.18,0,0],m:'g'}).add(new T.OctahedronGeometry(.036).scale(1,1.3,.5),gl,{j:'head',p:[0,1.18,.248],m:'s'});else crown(R,P(0,'#4a4468',GOLD),{y:1.17,r:.244,n:P(0,9,11),h:P(0,.16,.24),gem:gl});
  for(const q of [1,-1])for(let i=0;i<P(3,4,5);i++)R.add(ell(.036,P(.13,.17,.22)-.02*i,.016),fe,{j:'head',p:[q*(.25+.036*i),1.24-.035*i,-.02-.02*i],r:[0,0,-q*(.35+.3*i)]});
  eyes(R,{brow:hr[0],browR:-.16,c:P('#2fae8a','#c02a5a','#ff3a3a')});mouth(R,'smile');R.add(sph(.017,1.6,.6,.5),'#c02a4a',{j:'head',p:[0,.932,.203],m:'u',ol:0});
  wings(R,P('#2a4450','#2c2848','#241c30'),P('#2a5a58','#5a2a4a','#8a1c30'),{at:[.08,.74,-.16],len:P(.5,.7,.95),n:P(7,9,11),a0:P(-.6,-.5,-.55),a1:P(.8,.95,1.05),yaw:.4});if(s>2)wings(R,'#8a1c30','#e8344a',{at:[.08,.72,-.135],len:.6,n:8,a0:-.5,a1:.85,yaw:.4,j:'wingL2',jr:'wingR2'});
  R.at(hR,[.08,0,.06],R.w,()=>{const j='armR';R.add(tube([[0,-.5,0],[.01,-.1,0],[-.01,.3,0],[0,.62,0]],.02,.024,14,8),['#2a2030','#5a4658'],{j});for(const q of [1,-1])R.add(tube([[0,.58,0],[q*.09,.64,0],[q*.12,.76,0],[q*.05,.88,0]],.022,.006),P('#5a4658',tr,tr),{j,m:s>1?'g':'m'});R.add(sph(P(.055,.065,.078)),gl,{j,p:[0,.74,0],m:'e'}).add(sph(.02),'#ffffff',{j,p:[-.02,.765,.05],m:'e',ol:0});for(let i=0;i<3;i++)R.add(ell(.02,.075,.01),fe,{j,p:[.04*(i-1),.47-.02*Math.abs(i-1),.02],r:[0,0,.35*(i-1)]});});
  const crow=(j,p,yaw,k)=>R.at(p,[0,yaw,0],k,()=>{const c=['#16121e','#3a3450'],e=s>2?'#ff3a3a':'#ffffff';R.add(sph(.07,.85,.95,1.35),c,{j,r:[-.35,0,0]}).add(sph(.05),c,{j,p:[0,.085,.06]}).add(cone(.02,.075,6),'#8a8498',{j,p:[0,.08,.125],r:[PI/2,0,0]}).add(sph(.012),e,{j,p:[.036,.1,.09],m:'e',ol:0}).add(sph(.012),e,{j,p:[-.036,.1,.09],m:'e',ol:0}).add(ell(.13,.022,.06),c,{j,p:[.13,.05,-.02],r:[0,0,.45]}).add(ell(.13,.022,.06),c,{j,p:[-.13,.05,-.02],r:[0,0,-.45]}).add(box(.06,.015,.12,.007),c[0],{j,p:[0,-.02,-.13],r:[.35,0,0]});});
  crow('armL',[hL[0]+.03,hL[1]+.14,hL[2]+.03],.2,1.05);if(s>1)orbit(R,P(0,2,4),.66,.85,()=>crow('orbit',[0,0,0],PI/2,.95));if(s>2)halo(R,'#ff3a4a',{r:.45,y:1.13,z:-.26,n:12,len:.13,w:.026,r2:.36});
  R.headR=.5;
},

// ───────── bosses: one form each, drawn larger on the board
hydra(R){
  const g=['#2f9a80','#56c89e'],bk='#d8402e',bl=['#f2c860','#ffe9a0'],sp='#e0503a',ey='#fff07a',ring='#e0a24a',iv=['#e6d2bc','#fffaf2'];
  beast(R,{fur:'#48b591',belly:'#ffd888',hind:'#34647e',w:1.28,claw:'#eaf4ff'});R.joint('head',[0,.58,.2]).joint('wingL',[.12,.55,.16]).joint('wingR',[-.12,.55,.16]).joint('tail',[0,.42,-.4]);
  R.add(sph(.2,1.15,1.05,.7),bl,{p:[0,.44,.265]});for(let i=0;i<4;i++)R.add(tube([[-.17+.01*i,.56-.07*i,.36],[0,.545-.07*i,.415],[.17-.01*i,.56-.07*i,.36]],.007,.007,8,5),ring,{ol:0});
  const hd=(j,p,yaw,k,blank)=>R.at(p,[.1,yaw,0],k,()=>{const o={j},u={j,m:'u'};
    // skull, muzzle, open mouth with a pink tongue
    R.add(sph(.115,1,.94,1.05),g,o).add(sph(.085,1,.6,1.25),g,{j,p:[0,-.012,.115]}).add(sph(.07,.98,.4,1.2),g,{j,p:[0,-.1,.08],r:[.42,0,0]}).add(sph(.06,1,.42,1.1),'#a83248',{...u,p:[0,-.06,.115],r:[.25,0,0]}).add(sph(.04,1,.3,1.25),'#f08a98',{...u,p:[0,-.077,.135],r:[.36,0,0]});
    for(const q of [1,-1]){R.add(cone(.014,.055,6),'#ffffff',{j,p:[q*.045,-.062,.185],r:[PI,0,0],ol:.3}).add(cone(.011,.04,6),'#ffffff',{j,p:[q*.06,-.054,.135],r:[PI,0,0],ol:.3}).add(cone(.01,.034,6),'#ffffff',{j,p:[q*.036,-.086,.165],ol:.3});
      R.add(ell(.037,.034,.014),ey,{j,m:'e',p:[q*.066,.045,.09],r:[-.2,q*.6,q*.3],ol:.7}).add(box(.074,.026,.032,.01),bk,{j,p:[q*.062,.09,.09],r:[-.1,q*.5,-q*.3],ol:.4});if(!blank)R.add(ell(.006,.025,.008),'#c07a1e',{...u,p:[q*.071,.045,.102],r:[-.2,q*.6,0]});
      R.add(sph(.011),'#1f5a58',{...u,p:[q*.026,.018,.215]}).add(tube([[q*.06,.08,-.02],[q*.1,.15,-.09],[q*.09,.2,-.17]],.025,.004,8,6),iv,{j,m:'s'}).add(cone(.034,.1,4),['#e8b860','#8adcb0'],{j,p:[q*.115,-.005,-.03],r:[0,0,-q*1.4]});}
    for(let i=0;i<3;i++)R.add(cone(.022,.072-.012*i,5),bk,{j,p:[(i-1)*.03,.12-.006*Math.abs(i-1),.01],r:[-.25,0,-(i-1)*.35]});});
  const neck=(j,pts,r0,r1,yaw,k,blank)=>{R.add(tube(pts,r0,r1,18,10),g,{j});const cv=new T.CatmullRomCurve3(pts.map(V)),a=new T.Vector3(),d=new T.Vector3();
    for(let i=1;i<8;i++){const t=i/8.5;cv.getPointAt(t,a);cv.getTangentAt(t,d);const r=r0+(r1-r0)*t,f=[a.x+Math.sin(yaw)*r*.42,a.y,a.z+Math.cos(yaw)*r*.42];R.add(sph(r*.8,1,.3,.85),bl,{j,p:f,r:[Math.atan2(-d.z,d.y)*-.6,yaw,0],ol:.2});
      if(i%2)R.add(cone(.018,.05,5),sp,{j,p:[a.x-Math.sin(yaw)*r,a.y+.01,a.z-Math.cos(yaw)*r],r:[-1.1,yaw,0]});}
    const e=pts[pts.length-1];hd(j,[e[0],e[1]+.03,e[2]+.02],yaw,k,blank);};
  neck('head',[[0,.52,.2],[0,.78,.31],[0,1.0,.17],[0,1.2,.24]],.115,.075,0,1.18,1);
  neck('wingL',[[.08,.52,.17],[.27,.78,.24],[.25,.98,.08],[.37,1.1,.14]],.095,.064,.42,1);
  neck('wingR',[[-.08,.52,.17],[-.24,.74,.26],[-.28,.94,.1],[-.36,1.12,.15]],.095,.064,-.42,1);
  neck('wingL',[[.14,.46,.16],[.4,.54,.3],[.5,.7,.18],[.6,.76,.3]],.085,.056,.8,.92);
  neck('wingR',[[-.14,.46,.16],[-.38,.5,.32],[-.52,.64,.2],[-.6,.74,.32]],.085,.056,-.8,.92);
  // scale flecks on the shins and the dark tail with its orange underside
  for(const q of [1,-1])for(let i=0;i<3;i++)R.add(tor(.02,.005,PI,8),'#2f8a74',{j:q>0?'legFL':'legFR',p:[q*(.17+.03*(i%2)),.27-.055*i,.33-.012*i],ol:0});
  const tl=[[0,.4,-.36],[.1,.24,-.58],[.3,.14,-.66],[.46,.16,-.54],[.52,.24,-.44]];R.add(tube(tl,.13,.014,20,10),['#28506a','#3a708a'],{j:'tail'}).add(tube(tl.map(p=>[p[0]+.012,p[1]-.03,p[2]+.01]),.108,.008,20,9),['#e88a4a','#f4b070'],{j:'tail',ol:.2});for(let i=0;i<5;i++)R.add(cone(.026,.085,5),sp,{p:[0,.66-.012*i*i,.02-.1*i],r:[-.3-.12*i,0,0]});
  R.headC=[0,1.12,.3];R.headR=.62;R.hs=1;
},
fenrir(R){
  const f=['#2b3f78','#4260a8'],dk='#141b34',wh=['#e2d2c6','#fffaf2'],ch=GOLD,IC=[['#1660d8','#58d8ff'],['#1f8af0','#7af4ff'],['#16a4e0','#8affea']];
  beast(R,{fur:'#38539a',belly:'#2a3c74',hind:'#222c52',paw:'#fffaf4',w:1.16,claw:'#cfd8ea'});R.joint('head',[0,.68,.26]).joint('tail',[0,.55,-.4]);
  // ice: long five-sided shards from a root point along a direction
  const ice=(j,p,d,l,w,c)=>{const v=new T.Vector3(...d).normalize(),e=new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v)),k=[p[0]+v.x*l*.45,p[1]+v.y*l*.45,p[2]+v.z*l*.45];
    R.add(cone(w,l,5).scale(1,1,.62),IC[c%3],{j,p:k,r:[e.x,e.y,e.z],m:'s'});};
  const iceGlow=(j,p,d,l,w)=>{const v=new T.Vector3(...d).normalize(),e=new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v));R.add(cone(w,l,5).scale(1,1,.6),['#28b8ff','#a8fff4'],{j,p:[p[0]+v.x*l*.45,p[1]+v.y*l*.45,p[2]+v.z*l*.45],r:[e.x,e.y,e.z],m:'e',ol:.5});};
  // white ruff around the neck, long cream chest
  for(let i=0;i<13;i++){const q=(i/12-.5)*5.2,x=Math.sin(q),k=Math.cos(q);R.add(tube([[x*.13,.62+k*.13,.17],[x*.23,.62+k*.22,.13],[x*(.36+.03*(i%2)),.62+k*(.34+.03*(i%2)),.03]],.072,.004,7,6),wh,{});}
  for(let i=0;i<9;i++){const x=(i-4)*.045,m=4-Math.abs(i-4);R.add(tube([[x,.64,.34],[x*1.25,.5,.42],[x*1.02,.33-.028*m,.39]],.06,.005,8,6),wh,{});}
  // frozen back: rows of shards fanning out and backwards
  for(let r=0;r<4;r++)for(let i=0;i<5;i++){const a=(i-2)*.62+(r%2?.3:0),x=Math.sin(a),k=Math.cos(a),z=-.02-.105*r;(i+r)%4===1?iceGlow('body',[x*.2,.47+k*.17,z],[x*1.15,k*.9+.15,-.75],.26,.045):ice('body',[x*.2,.47+k*.17,z],[x*1.15,k*.95+.15,-.7],.33-.02*r,.062,i+r);}
  // head
  R.add(sph(.2,1.05,.95,.98),f,{j:'head',p:[0,.92,.36]}).add(sph(.12,1.36,.66,.76),f,{j:'head',p:[0,.85,.43]}).add(tube([[0,.89,.48],[0,.875,.6],[0,.865,.7]],.09,.056,8,10),f,{j:'head'}).add(sph(.056,1,.8,1),f,{j:'head',p:[0,.866,.7]}).add(sph(.038,1.2,.82,.8),'#0c0f1c',{j:'head',p:[0,.894,.752],m:'s'}).add(sph(.009,1.6,.8,.6),'#ffffff',{j:'head',p:[.012,.912,.782],m:'u'});
  R.add(tube([[0,.79,.44],[0,.765,.58],[0,.766,.675]],.074,.036,8,9),f,{j:'head'}).add(tube([[0,.815,.46],[0,.803,.58],[0,.805,.672]],.062,.03,8,8),'#c8485a',{j:'head',m:'u'}).add(sph(.034,1,.4,2),'#f0909a',{j:'head',m:'u',p:[0,.8,.625],r:[.05,0,0]});
  for(const q of [1,-1]){R.add(cone(.017,.075,6),'#ffffff',{j:'head',p:[q*.036,.815,.702],r:[PI,0,0],ol:.3});for(let i=0;i<3;i++)R.add(cone(.012-.0015*i,.04-.006*i,6),'#ffffff',{j:'head',p:[q*(.05+.008*i),.822,.655-.036*i],r:[PI,0,0],ol:.3});if(1)R.add(cone(.012,.042,6),'#ffffff',{j:'head',p:[q*.05,.802,.625],ol:.3});
    // white eyes with an icy iris under a heavy black brow
    R.add(ell(.053,.034,.014),'#ffffff',{j:'head',m:'u',p:[q*.094,.962,.518],r:[-.25,q*.5,q*.25],ol:.7}).add(ell(.018,.03,.01),'#46c8f0',{j:'head',m:'e',p:[q*.088,.96,.533],r:[-.25,q*.5,0],ol:0}).add(ell(.006,.02,.006),'#123a6a',{j:'head',m:'u',p:[q*.088,.96,.543],r:[-.25,q*.5,0]}).add(box(.135,.036,.05,.014),dk,{j:'head',p:[q*.092,1.008,.512],r:[-.2,q*.42,q*.36],ol:.5});
    R.add(cone(.08,.29,8),f,{j:'head',p:[q*.125,1.18,.28],r:[-.2,0,-q*.2]}).add(cone(.046,.2,8),['#fff2ea','#f6b8ae'],{j:'head',p:[q*.125,1.155,.315],r:[-.2,0,-q*.2],ol:0});
    // white cheek flashes, side tufts
    R.add(ell(.036,.012,.008),'#ffffff',{j:'head',m:'u',p:[q*.15,.845,.5],r:[0,q*.9,q*.35]}).add(ell(.026,.01,.008),'#ffffff',{j:'head',m:'u',p:[q*.165,.82,.475],r:[0,q*.95,-q*.2]}).add(ell(.009,.032,.008),'#ffffff',{j:'head',m:'u',p:[q*.182,.985,.44],r:[0,q*1.1,-q*.2]});
    for(let i=0;i<4;i++)R.add(tube([[q*.15,.97-.06*i,.36],[q*.23,.95-.08*i,.32],[q*(.34-.02*i),.93-.11*i,.23]],.055,.004,7,6),i?wh:f,{j:'head'});}
  R.add(ell(.014,.026,.008),'#ffffff',{j:'head',m:'u',p:[0,1.025,.53],r:[-.6,0,0]});
  // collar with a point in front, a chain that turns from gold to rust
  const link=(p,r,j='body',c=ch)=>R.add(tor(.036,.013,PI*2,12),c,{j,p,r,m:'g'});
  R.add(tor(.232,.034),['#b8741a','#ffd24a'],{p:[0,.62,.24],r:[.95,0,0],s:[1.08,1,1.5],m:'g'}).add(cone(.06,.09,4),['#ffd24a','#b8741a'],{p:[0,.475,.42],r:[PI-.35,0,0],s:[1.3,1,.4],m:'g'});
  R.add(tor(.045,.018,PI*2,14),ch,{p:[.075,.475,.455],r:[-.2,.15,0],m:'g'});for(let i=0;i<5;i++)link([.1+.026*i,.42-.05*i,.462+.008*i],[0,i%2?PI/2:.3,.5],'body',i===1?'#8a4a2a':ch);
  for(const [n,x,z] of [['legFL',.158,.255],['legBR',-.168,-.262]]){R.add(cyl(.084,.084,.07),['#c98a1e','#ffd24a'],{j:n,p:[x,.165,z],m:'g'});for(let i=0;i<3;i++)link([x+Math.sign(x)*(.09+.03*i),.14-.045*i,z],[0,i%2?PI/2:0,.6],n,'#7a5040');}
  // tail of ice
  R.add(tube([[0,.5,-.34],[0,.62,-.54],[0,.86,-.66],[0,1.06,-.58]],.085,.03,18,9,t=>1+1.5*Math.sin(Math.min(1,t*1.05)*PI)),['#1f56b8','#4ad0f8'],{j:'tail',m:'s'});
  for(let i=0;i<16;i++){const t=.2+.05*i,a=i*2.4,x=Math.sin(a),k=Math.cos(a),y=.5+.6*t,z=-.36-.3*Math.sin(Math.min(1,t*1.15)*PI*.6),q=.1*Math.sin(t*PI);i%3===2?iceGlow('tail',[x*q,y,z+k*q],[x*.7,1,k*.6-.1],.3,.05):ice('tail',[x*q,y,z+k*q],[x*.75,1,k*.65-.1],.32,.064,i);}
  iceGlow('tail',[0,1.02,-.6],[0,1,.25],.32,.062);ice('tail',[.05,1.0,-.6],[.4,1,.1],.28,.055,1);ice('tail',[-.05,1.0,-.6],[-.4,1,.1],.28,.055,2);
  R.headC=[0,.96,.42];R.headR=.5;R.hs=1.12;R.size=1.08;
},
apep(R){
  const sk=['#35305a','#59528c'],dk='#262244',bl=['#8a1c2c','#ee5a34'],be=['#d8963a','#ffdc80'],rd='#e02434';
  R.style='thrust';R.joint('head',[0,.95,.06]).joint('tail',[0,.12,0],'root');
  // coils with a row of gold studs
  const coil=[];for(let i=0;i<=26;i++){const t=i/26,a=t*PI*4.4+.6,r=.46-.2*t;coil.push([Math.sin(a)*r,.12+.36*t*t+.02,Math.cos(a)*r*.86]);}
  R.add(tube(coil,.125,.14,90,11,t=>Math.min(1,.12+t*5)),sk,{j:'tail'});
  for(let i=2;i<26;i++){const p=coil[i],l=Math.hypot(p[0],p[2]);R.add(sph(.036,1,.62,1),['#d8922a','#ffd86a'],{j:'tail',p:[p[0]*(1+.11/l),p[1]+.062,p[2]*(1+.11/l)],m:'g',ol:.4});}
  // raised neck and hood
  R.add(tube([[0,.42,-.08],[0,.62,-.14],[0,.85,-.05],[0,1.06,.05]],.15,.105,22,12),sk,{});
  R.add(sph(1,.4,.36,.085),sk,{p:[0,.86,-.06],r:[.18,0,0]}).add(sph(1,.345,.31,.05),bl,{p:[0,.855,-.012],r:[.18,0,0],ol:.2});
  for(let i=0;i<8;i++){const w=.112+.022*Math.sin(i/7*PI);R.add(sph(1,w,.043,.062),be,{p:[0,.5+.075*i,.045-.004*Math.abs(i-3)],r:[.16,0,0],ol:.55});}
  for(const q of [1,-1]){R.add(tor(.07,.021,PI*2,20),['#c98a1e','#ffd860'],{p:[q*.215,.9,.045],r:[.18,q*.2,0],m:'g'}).add(sph(.046,1,1,.5),rd,{p:[q*.215,.9,.05],m:'s',ol:.3});for(let i=0;i<4;i++)R.add(tube([[q*(.2+.055*i),1.08-.02*i-.05*i*i*.4,-.05],[q*(.25+.075*i),1.19-.05*i-.03*i*i,-.09]],.032,.003,4,6),dk,{});for(let i=0;i<2;i++)R.add(tube([[q*(.375-.05*i),.76-.12*i,-.06],[q*(.47-.05*i),.72-.13*i,-.08]],.028,.003,4,6),dk,{});}
  // head: grinning jaw, long fangs, white eyes with red irises
  R.add(sph(.155,1.1,.8,1.12),sk,{j:'head',p:[0,1.14,.1],m:'s'}).add(sph(.115,1.18,.6,1.25),sk,{j:'head',p:[0,1.12,.23],m:'s'}).add(sph(.1,1.12,.34,1.2),sk,{j:'head',p:[0,1.018,.19],r:[.36,0,0]}).add(sph(.09,1.12,.44,1.1),'#5a1424',{j:'head',p:[0,1.062,.235],r:[.2,0,0],m:'u'}).add(sph(.055,1.1,.3,1.2),'#c83a4c',{j:'head',p:[0,1.04,.26],r:[.3,0,0],m:'u'});
  for(const q of [1,-1]){R.add(tube([[q*.06,1.09,.315],[q*.062,1.03,.335],[q*.055,.96,.315]],.019,.002,7,6),'#ffffff',{j:'head',m:'s',ol:.4});for(let i=0;i<2;i++)R.add(cone(.012,.04,6),'#ffffff',{j:'head',p:[q*(.094+.014*i),1.065,.28-.045*i],r:[PI,0,0],ol:.3}).add(cone(.011,.036,6),'#ffffff',{j:'head',p:[q*(.035+.035*i),1.026,.31-.03*i],ol:.3});
    R.add(ell(.048,.032,.016),'#ffffff',{j:'head',m:'u',p:[q*.096,1.182,.235],r:[-.3,q*.6,q*.4],ol:.8}).add(ell(.02,.028,.01),rd,{j:'head',m:'e',p:[q*.09,1.18,.252],r:[-.3,q*.6,0],ol:0}).add(ell(.007,.024,.007),'#2a0410',{j:'head',m:'u',p:[q*.09,1.18,.261],r:[-.3,q*.6,0]}).add(box(.115,.03,.05,.012),dk,{j:'head',p:[q*.092,1.222,.215],r:[-.2,q*.5,q*.42],ol:.5}).add(sph(.012),dk,{j:'head',m:'u',p:[q*.03,1.14,.37]});}
  // egyptian gold: a full head-dress, long horns and the red sun between them
  R.add(new T.SphereGeometry(.172,22,9,0,PI*2,0,1.15),['#d08c22','#ffe08a'],{j:'head',p:[0,1.145,.085],r:[-.12,0,0],s:[1.1,.92,1.12],m:'g'}).add(tor(.158,.018),['#b8761a','#ffd45a'],{j:'head',p:[0,1.205,.08],r:[PI/2-.12,0,0],s:[1.1,1.12,1.2],m:'g'}).add(sph(.054,1,1.05,.5),['#a01424','#f0363c'],{j:'head',p:[0,1.262,.225],r:[-.5,0,0],ol:.5}).add(tor(.056,.015),GOLD,{j:'head',p:[0,1.262,.225],r:[-.5,0,0],m:'g'}).add(ell(.014,.01,.006),'#ffffff',{j:'head',m:'u',p:[.016,1.288,.24]});
  for(const q of [1,-1])R.add(tube([[q*.05,1.27,.06],[q*.17,1.36,.02],[q*.2,1.5,.02],[q*.13,1.62,.04]],.032,.007,14,8),['#c98a1e','#ffe07a'],{j:'head',m:'g'}).add(tube([[q*.13,1.1,.0],[q*.17,1.0,-.01],[q*.15,.94,.02]],.035,.012,8,7),['#c98a1e','#ffd45a'],{j:'head',m:'g'});
  R.add(sph(.088,1,1,.7),['#7a0f22','#f03a3a'],{j:'head',p:[0,1.44,.03],m:'s'}).add(ell(.018,.026,.008),'#ffffff',{j:'head',m:'u',p:[-.024,1.478,.082],r:[0,0,-.5]});
  // teardrop spirit fires, violet above and pink below
  for(let i=0;i<7;i++){const a=i*PI*2/7+.3,k=.95+.3*(i%3);R.add(tube([[0,-.05*k,0],[.01*k,.02*k,0],[-.014*k,.11*k,0],[.016*k,.22*k,0]],.062*k,.003*k,9,8,t=>.62+2.2*t*(1-t)*(1-t)*1.6),['#ff6af0','#7a62f0'],{j:'tail',p:[Math.sin(a)*.61,.09,Math.cos(a)*.53],m:'e'});}
  R.headC=[0,1.12,.1];R.headR=.56;R.hs=1.1;
},
bulgasari(R){
  const f=['#623436','#8c524c'],ir=['#232c44','#46587e'],irn=['#1c2338','#3a4a6c'],br=['#a8783a','#e8c47a'],st='#46262a',LV=['#ffd62a','#ff5a12'],sil=['#6a7284','#eef2f8'],ye='#ffe52a';
  beast(R,{fur:'#7a4543',belly:'#ff8a24',hind:'#6c3c3c',paw:'#7a4543',w:1.42,claw:'#ffffff'});R.joint('head',[0,.6,.3]).joint('tail',[0,.56,-.42]);
  const C=[0,.5,-.04],Q=[.319,.257,.365];R.add(sph(.27,1.18,.95,1.35),f,{p:C});
  // molten belly with tongues of fire climbing the flanks
  R.add(new T.SphereGeometry(.273,26,8,0,PI*2,PI*.6,PI*.4),LV,{p:C,s:[1.18,.96,1.35],m:'e',ol:.5});
  const on=(a,e,k=1)=>[C[0]+Math.sin(a)*Math.cos(e)*Q[0]*k,C[1]+Math.sin(e)*Q[1]*k,C[2]+Math.cos(a)*Math.cos(e)*Q[2]*k];
  for(let i=0;i<15;i++){const a=i*PI*2/15+.1,h=[.3,.02,.18][i%3];R.add(tube([on(a,-.42,.96),on(a+.09,-.14,.975),on(a-.04,h,.985)],.058,.004,7,6),i%2?['#ff7a14','#ffc42a']:LV,{m:'e',ol:.15});}
  // saddle of dark iron: spikes along both edges, brass ribs
  R.add(new T.SphereGeometry(.34,26,8,0,PI*2,0,1.0),ir,{p:[0,.475,-.06],s:[1.02,1,1.12],m:'g'}).add(tor(.29,.016,PI*2,28),irn,{p:[0,.655,-.06],r:[PI/2,0,0],s:[1.0,1.12,1],m:'g'});
  for(let i=0;i<4;i++){const z=.12-.125*i,k=Math.sqrt(1-((z+.06)/.42)**2);for(const q of [1,-1]){R.add(tube([[q*.12*k,.5+.31*k,z],[q*.24*k,.5+.215*k,z],[q*.325*k,.5+.05*k,z]],.016,.014,8,6),br,{m:'g'});R.add(cone(.042,.17,7),sil,{p:[q*.2*k,.56+.25*k,z+.02],r:[-.3,0,-q*.75],m:'g'});}R.add(cone(.046,.2,7),i?sil:['#2f5a9a','#7ab0f0'],{p:[0,.55+.31*k,z],r:[-.4,0,0],m:'g'});}
  // armoured legs: navy greaves, two brass bands, a point at the knee
  for(const [n,x,z] of [['legFL',.19,.25],['legFR',-.19,.25],['legBL',.205,-.27],['legBR',-.205,-.27]]){const q=Math.sign(x);R.add(tube([[x*.98,.42,z],[x*1.05,.2,z],[x*1.02,.08,z+.01]],.118,.092,8,10),f,{j:n}).add(cyl(.12,.11,.2),ir,{j:n,p:[x*1.03,.235,z+.003],m:'g'}).add(cone(.055,.11,4),irn,{j:n,p:[x*1.03+q*.02,.355,z+.115],r:[-.1,0,0],s:[1,1,.5],m:'g'});for(const y of [.235,.145])R.add(cyl(.124,.124,.042),br,{j:n,p:[x*1.03,y,z+.004],m:'g'});}
  // head: elephant trunk ending in fire, tusks, round ears
  const hq=(a,e,k=1)=>[Math.sin(a)*Math.cos(e)*.252*k,.8+Math.sin(e)*.225*k,.42+Math.cos(a)*Math.cos(e)*.214*k];
  R.add(sph(.225,1.12,1,.95),f,{j:'head',p:[0,.8,.42]}).add(new T.SphereGeometry(.228,24,6,0,PI*2,PI*.7,PI*.3),LV,{j:'head',p:[0,.8,.42],s:[1.12,1,.95],m:'e',ol:.4});for(const q of [1,-1])for(let i=0;i<3;i++)R.add(tube([hq(q*(1.15+.33*i),-.62,.96),hq(q*(1.25+.33*i),-.25,.975),hq(q*(1.1+.33*i),.05+.12*(i%2),.985)],.05,.004,7,6),LV,{j:'head',m:'e',ol:.15});
  R.add(tube([[0,.82,.58],[0,.74,.7],[0,.56,.77],[.03,.4,.8]],.097,.076,18,11),f,{j:'head'}).add(tube([[.024,.43,.796],[.04,.36,.815],[.1,.31,.86],[.17,.35,.9]],.079,.066,14,11),['#ffe83a','#ff8a14'],{j:'head',m:'e'}).add(sph(.036,1,1,.6),'#fff6a0',{j:'head',m:'e',p:[.115,.335,.935],ol:0});
  for(let i=0;i<5;i++){const a=(i-2)*.62;R.add(tube([[.03+Math.sin(a)*.07,.385,.8+Math.cos(a)*.07],[.022+Math.sin(a)*.08,.45,.79+Math.cos(a)*.076],[.012+Math.sin(a+.1)*.08,.52+.05*(i%2),.775+Math.cos(a+.1)*.076]],.026,.003,7,6),LV,{j:'head',m:'e',ol:.1});}
  for(const q of [1,-1]){R.add(tube([[q*.115,.7,.6],[q*.17,.62,.72],[q*.2,.68,.86],[q*.17,.82,.92]],.044,.004,14,9),['#efe0cc','#fffaf2'],{j:'head',m:'s'});for(let i=0;i<3;i++)R.add(tor(.05-.004*i,.01),st,{j:'head',p:[q*(.115+.008*i),.705-.012*i,.59+.02*i],r:[.7,q*.4,0],ol:.2});
    R.add(sph(.125,1,1.08,.4),f,{j:'head',p:[q*.245,.985,.32],r:[0,q*.3,-q*.4]}).add(sph(.078,1,1.15,.3),['#b84448','#e87474'],{j:'head',p:[q*.248,.985,.36],r:[0,q*.3,-q*.4],ol:0});
    R.add(ell(.05,.034,.016),ye,{j:'head',m:'e',p:[q*.112,.872,.595],r:[-.15,q*.45,q*.12],ol:.8}).add(ell(.066,.047,.008),'#ff6a14',{j:'head',m:'e',p:[q*.112,.868,.588],r:[-.15,q*.45,q*.12],ol:0}).add(box(.13,.042,.055,.014),irn,{j:'head',p:[q*.112,.922,.604],r:[-.15,q*.4,q*.24],m:'g',ol:.6});}
  R.add(new T.SphereGeometry(.236,24,10,0,PI*2,0,.98),ir,{j:'head',p:[0,.835,.405],r:[.02,0,0],s:[1.16,1.04,1.02],m:'g'}).add(tor(.205,.013),irn,{j:'head',p:[0,.968,.408],r:[PI/2+.02,0,0],s:[1.14,1,1],m:'g'}).add(cone(.055,.24,8),sil,{j:'head',p:[0,1.17,.42],r:[.08,0,0],m:'g'});
  R.add(tube([[-.075,1.07,.5],[-.025,1.045,.55],[-.065,1.005,.59],[-.035,.97,.618]],.022,.008,10,6),['#ffb01e','#ff6a14'],{j:'head',m:'e',ol:.2});
  R.add(tube([[0,.6,-.42],[.04,.52,-.58],[.1,.4,-.62],[.12,.3,-.6]],.038,.024,12,8),f,{j:'tail'});flame(R,'#ffdc2a','#ff5a12',{j:'tail',p:[.12,.27,-.6]},1.1);
  R.headC=[0,.84,.42];R.headR=.52;R.hs=1.08;R.size=1.12;
},
balor(R){
  const sk='#66a650',sd='#3c733a',hr=['#221d22','#453a3e'],ir=['#2e2c42','#77789a'],sil=['#4a4c66','#d4d8ea'],rd='#ff2f24',yl='#d6cc62',hL=[.52,.42,.14],hR=[-.52,.48,.16];
  human(R,{skin:sk,top:sk,legs:'#2f5358',shoe:'#5a9a48',b:1.6,arm:.1,hL,hR,neck:.13,belly:.03});
  R.add(sph(.13,1.2,.75,.5),['#5a9a44','#86c860'],{p:[.11,.68,.14],mir:true,ol:.4});for(let i=0;i<2;i++)R.add(sph(.05,1.1,.8,.4),['#5a9a44','#86c860'],{p:[.055,.57-.07*i,.165],mir:true,ol:.2});
  // green kilt with a yellow check, chain belt and red jewel
  skirt(R,['#123f30','#22684c'],.25,.34,.2);stripes(R,yl,14,{r1:.25,r2:.34,y2:.2,w:.007});for(const [r,y] of [[.294,.37],[.33,.27]])R.add(tor(r,.0065,PI*2,36),yl,{p:[0,y,0],r:[PI/2,0,0],s:[1.02,.88,1],ol:0});
  for(let i=0;i<22;i++){const a=i*PI*2/22;R.add(tor(.026,.011,PI*2,8),ir,{p:[Math.sin(a)*.262,.46,Math.cos(a)*.215],r:[i%2?PI/2:.2,a,0],s:[1.35,1,1],m:'g',ol:.4});}
  R.add(tor(.066,.022),['#5a5c7a','#dfe2f0'],{p:[0,.46,.245],m:'g'}).add(sph(.056,1,1,.6),['#8a0f1c','#ff3a34'],{p:[0,.46,.25],m:'s',ol:.3}).add(ell(.014,.011,.006),'#ffffff',{m:'u',p:[-.018,.482,.281]});
  R.add(tube([[-.26,.8,.08],[-.04,.64,.23],[.2,.5,.2]],.03,.03),'#6a4028');
  // ragged red cloak under a dark fur collar
  cape(R,['#5a1420','#a82c34'],{w:1.15,r0:.28,r1:.44,y1:.12});for(let k=0;k<2;k++)for(let i=0;i<13;i++){const a=PI+(i-6)*.4,x=Math.sin(a),z=Math.cos(a);R.add(tube([[x*.2,.88-.03*k,z*.17],[x*.32,.86-.05*k,z*.25],[x*(.41+.02*(i%2)),.76-.09*k,z*.31]],.07,.005,7,6),k?hr:['#332a30','#5e5058'],{});}
  pauld(R,ir,{b:1.62,k:1.3,n:2,trim:'#4a4a68',spike:'#d4d8ea'});R.add(sph(.15,1,.3,1.08),['#a82c34','#a82c34'],{p:[.385,.72,0],r:[0,0,-.42],mir:true});
  for(const [H,j] of [[hL,'armL'],[hR,'armR']]){const q=Math.sign(H[0]);R.add(cyl(.12,.106,.14),ir,{j,p:[H[0]*.985,H[1]+.11,H[2]-.035],r:[-.25,0,.12*q],m:'g'});for(const y of [.05,.17])R.add(tor(.116,.012),['#4a4c66','#9a9cba'],{j,p:[H[0]*.985,H[1]+y,H[2]-.035-(y-.11)*.25],r:[PI/2-.25,.12*q,0],m:'g'});for(let i=0;i<3;i++){const a=i*2.1;R.add(cone(.022,.09,6),sil,{j,p:[H[0]*.985+Math.sin(a)*.14,H[1]+.11,H[2]-.035+Math.cos(a)*.14],r:[Math.cos(a)*1.5,0,-Math.sin(a)*1.5],m:'g'});}
    for(let i=0;i<3;i++)R.add(ell(.022,.016,.01),sd,{j,m:'u',p:[H[0]*.72+q*.02*i,.63-.03*i,.13-.004*i],r:[0,q*.5,.4*i]});}
  // the eye: wide white almond, burning red iris, light slit
  R.add(ell(.15,.108,.03),'#fff6e6',{j:'head',m:'u',p:[0,1.065,.192],r:[-.1,0,0]}).add(ell(.092,.094,.022),['#e8281e','#c80f1c'],{j:'head',m:'e',p:[0,1.06,.21],r:[-.1,0,0],ol:0}).add(ell(.058,.062,.016),['#ff6a2e','#ff3a24'],{j:'head',m:'e',p:[0,1.058,.221],r:[-.1,0,0],ol:0}).add(ell(.013,.05,.012),'#ffe27a',{j:'head',m:'e',p:[0,1.057,.234],r:[-.1,0,0],ol:0}).add(ell(.021,.021,.008),'#ffffff',{j:'head',m:'u',p:[.04,1.105,.236]});
  R.add(tube([[-.165,1.075,.17],[-.085,1.162,.208],[0,1.178,.218],[.085,1.162,.208],[.165,1.075,.17]],.016,.016,14,7),'#1c1418',{j:'head',m:'u'}).add(tube([[-.16,1.07,.172],[-.08,.972,.208],[0,.955,.216],[.08,.972,.208],[.16,1.07,.172]],.012,.012,14,5),'#ffb03a',{j:'head',m:'e',ol:0});
  for(const q of [1,-1]){for(let i=0;i<2;i++)R.add(cone(.009,.05,5),'#1c1418',{j:'head',m:'u',p:[q*(.172+.004*i),1.105-.035*i,.165],r:[0,0,-q*(1.0+.45*i)]});
    // scales on the cheeks, tusks up from the beard, ears
    for(let i=0;i<5;i++)R.add(box(.03,.02,.012,.004),sd,{j:'head',m:'u',p:[q*(.15+.022*(i%3)),.995-.024*i,.172-.016*(i%3)+.004*i],r:[0,q*.75,.5*i]});
    R.add(cone(.02,.075,6),['#e0a850','#ffe6a4'],{j:'head',p:[q*.066,.925,.222],ol:.5}).add(cone(.045,.17,8),sk,{j:'head',p:[q*.26,1.02,0],r:[0,0,-q*1.25]});}
  for(let i=0;i<9;i++){const x=(i-4)*.045;R.add(tube([[x,.905,.195-.012*Math.abs(i-4)],[x*1.25,.77,.232-.014*Math.abs(i-4)],[x*.9,.6+.035*Math.abs(i-4),.2]],.052,.005,9,7),hr,{j:'head'});}
  cap(R,hr,1.7,-.5,.245);mane(R,hr,{n:9,y1:.66,r:.1,fl:.36,da:.36});for(const q of [1,-1])for(let i=0;i<4;i++)lock(R,[[q*.18,1.16,.02],[q*(.3+.02*i),1.12-.08*i,0],[q*(.41-.015*i),1.06-.13*i,.02]],hr,.075,.006);
  // iron crown with a beak over the brow and golden horns
  R.add(new T.CylinderGeometry(.262,.252,.085,22,1,true),ir,{j:'head',p:[0,1.205,0],m:'g'}).add(tor(.262,.014),['#4a4c66','#9a9cba'],{j:'head',p:[0,1.247,0],r:[PI/2,0,0],m:'g'}).add(tor(.253,.013),['#3a3852','#8a8cac'],{j:'head',p:[0,1.163,0],r:[PI/2,0,0],m:'g'});
  for(let i=0;i<9;i++){const a=i*PI*2/9,l=i?.15:.2;R.add(cone(.03,l,5),sil,{j:'head',p:[Math.sin(a)*.262,1.245+l*.42,Math.cos(a)*.262],r:[Math.cos(a)*.14,0,-Math.sin(a)*.14],m:'g'});}
  R.add(cone(.055,.1,4),['#8a2438','#3a3852'],{j:'head',p:[0,1.185,.262],r:[PI-.1,0,0],s:[1.2,1,.35],m:'g'}).add(new T.OctahedronGeometry(.026).scale(1,1.4,.6),'#ffb05a',{j:'head',p:[0,1.215,.275],m:'s'});
  R.add(tube([[.2,1.21,.02],[.36,1.25,.02],[.47,1.4,.04],[.43,1.62,.08]],.064,.006,16),['#b8823a','#ffe09a'],{j:'head',m:'g',mir:true}).add(tor(.064,.017),ir,{j:'head',p:[.27,1.225,.02],r:[0,PI/2,.2],m:'g',mir:true});
  // faceted black mace
  R.at(hR,[.14,0,.14],1.3,()=>{const j='armR';R.add(cyl(.036,.028,.95,9),['#4a2e22','#7a5236'],{j,p:[0,.06,0]}).add(new T.CylinderGeometry(.14,.075,.2,6),['#1c1a2a','#3c3c58'],{j,p:[0,.5,0],m:'g'}).add(new T.CylinderGeometry(.118,.14,.28,6),['#33334c','#6c6e90'],{j,p:[0,.74,0],m:'g'}).add(new T.CylinderGeometry(.075,.118,.05,6),['#6c6e90','#8a8cac'],{j,p:[0,.905,0],m:'g'}).add(tor(.034,.012),sil,{j,p:[0,.74,.122],m:'g'}).add(sph(.026,1,1,.6),ir,{j,p:[0,.74,.122],m:'g'});
    for(let i=0;i<12;i++){const a=i*2.4+.5,y=.47+.034*i;R.add(cone(.026,.11,6),sil,{j,p:[Math.sin(a)*.155,y,Math.cos(a)*.155],r:[Math.cos(a)*1.45,0,-Math.sin(a)*1.45],m:'g'});}});
  R.headR=.56;R.size=1.16;R.hs=1.3;
},
};

// ───────── materials & instances
const rigs={},HEAD={sphinx:1.42,haetae:1.3,horus:1.3,anubis:1.36,bastet:1.38,minotaur:1.2,wukong:1.28,sobek:1.24};
const getRig=(id,star=1)=>rigs[id+star]||(rigs[id+star]=(()=>{const R=new Rig(star);R.id=id;BUILD[id](R);if(R.hs===1)R.hs=HEAD[id]||1.12;return R.bake();})());
const MATS={},view={value:560}; // height in CSS pixels of whatever is being drawn, so ink keeps a readable width
const LDIR=new T.Vector3(-.42,.72,.72).normalize();
const VERT=`
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 vN,vC,vP;varying float vK;
#ifdef VCOL
attribute vec3 color;attribute float kind;
#else
uniform vec3 color;uniform float kind;
#endif
void main(){
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vN=transformedNormal;vC=color;vK=kind;vP=-mvPosition.xyz;
}`;
const FRAG=`
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
uniform vec3 tint,glow,sun;
varying vec3 vN,vC,vP;varying float vK;
void main(){
  vec3 N=normalize(vN);if(!gl_FrontFacing)N=-N;
  vec3 V=normalize(vP),L=normalize((viewMatrix*vec4(sun,0.)).xyz),b=vC,c;
  float d=dot(N,L),sh=1.;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  if(receiveShadow){DirectionalLightShadow q=directionalLightShadows[0];sh=getShadow(directionalShadowMap[0],q.shadowMapSize,q.shadowBias,q.shadowRadius,vDirectionalShadowCoord[0]);}
  #endif
  float lit=smoothstep(.02,.07,d)*smoothstep(.4,.6,sh);
  vec3 dark=pow(b,vec3(1.22))*mix(vec3(.62,.56,.72),vec3(.80,.56,.52),clamp((b.r-b.b)*3.,0.,1.))+vec3(.004,.002,.010);
  c=mix(dark,b,lit);
  if(vK<.5){c+=b*.10*smoothstep(.80,.84,d)*lit;}
  else if(vK<1.5){ // metal: hard sky / horizon / ground bands
    vec3 r=reflect(-V,N);float m=r.y*.8-r.x*.2+r.z*.25;
    c=mix(b*vec3(.62,.44,.44),b,smoothstep(-.24,-.18,m));c=mix(c,mix(b,vec3(1.,.98,.9),.72),smoothstep(.80,.84,m));c*=mix(vec3(.66,.58,.74),vec3(1.),lit);}
  else if(vK<2.5){c=mix(c,vec3(1.),.8*smoothstep(.945,.96,dot(N,normalize(L+V)))*lit);}
  else c=b;
  c*=vK>2.5?vec3(1.):mix(vec3(1.),directionalLights[0].color,.3);
  c+=glow;c*=tint;
  gl_FragColor=vec4(c,1.);
  #include <encodings_fragment>
}`;
const HULL_V=`
attribute vec3 color,hull;attribute float kind;uniform float vh,ink;varying vec3 vC;
void main(){
  vec4 p=modelViewMatrix*vec4(position,1.);vec3 n=normalMatrix*hull;float l=length(hull);n=l>.001?normalize(n)*l:vec3(0.);
  float px=-p.z*2./(projectionMatrix[1][1]*vh),w=clamp(1.1*px,.009,.026)*ink;
  p.xyz+=n*w;p.xyz+=normalize(p.xyz)*w*.6;
  if(l<.001)p.xyz+=normalize(p.xyz)*.03;
  gl_Position=projectionMatrix*p;
  vC=kind>3.5?color*color*vec3(.62,.36,.42):mix(vec3(.020,.010,.030),color,.07);
}`;
const HULL_F=`uniform vec3 tint;varying vec3 vC;
void main(){gl_FragColor=vec4(vC*tint,1.);
#include <encodings_fragment>
}`;
const TINT={n:[1,1,1],dim:[.34,.38,.54],clone:[1,.84,.46]};
function toon(v='n',color,kind=0){
  const u=T.UniformsUtils.merge([T.UniformsLib.lights,{tint:{value:new T.Color(...TINT[v])},glow:{value:new T.Color(v==='clone'?.22:0,v==='clone'?.12:0,0)},color:{value:color?col(color):new T.Color(1,1,1)},kind:{value:kind}}]);u.sun={value:LDIR};
  return new T.ShaderMaterial({uniforms:u,vertexShader:VERT,fragmentShader:FRAG,lights:true,side:T.DoubleSide,toneMapped:false,defines:color?{}:{VCOL:1}});
}
function mats(v){
  if(MATS[v])return MATS[v];
  const e=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false});if(v==='dim')e.color.setRGB(.3,.34,.45);
  const o=new T.ShaderMaterial({uniforms:{vh:view,ink:{value:1},tint:{value:new T.Color(...TINT[v])}},vertexShader:HULL_V,fragmentShader:HULL_F,side:T.BackSide,toneMapped:false});
  return MATS[v]={t:toon(v),e,o};
}
function create(id,star=1,variant='n'){
  const R=getRig(id,star),M=mats(variant),J={},root=new T.Group();
  for(const d of R.joints){const g=new T.Group();g.position.set(...d.off);J[d.n]=g;(d.par?J[d.par]:root).add(g);
    for(const [m,geo] of d.geos){const me=new T.Mesh(geo,M[m]);me.castShadow=me.receiveShadow=m==='t';g.add(me);}}
  if(J.head)J.head.scale.setScalar(R.hs);
  root.scale.setScalar(R.size);
  return {id,R,root,J,rest:Object.fromEntries(Object.entries(J).map(([k,g])=>[k,g.position.clone()])),seed:Math.random()*9};
}
// ───────── animation. st: {t, walk 0..1, atk 0..1|-1, cast 0..1|-1, stun, hit 0..1, dead 0..1}
const ease=t=>t*t*(3-2*t);
function pose(I,st){
  const {J,R,rest}=I,t=st.t+I.seed,walk=st.walk||0,set=(n,x=0,y=0,z=0)=>{if(J[n])J[n].rotation.set(x,y,z);};
  for(const k in J)J[k].position.copy(rest[k]);
  const br=Math.sin(t*2.4),wk=Math.sin(t*13)*walk;
  let bx=0,by=0,bz=0,hx=br*.03,hy=Math.sin(t*.7)*.12*(1-walk),lx=br*.05,ly=0,lz=0,rx=-br*.05,ry=0,rz=0,dz=0,dy=0;
  dy+=Math.abs(Math.cos(t*13))*.05*walk;bx+=.1*walk;lx+=wk*.5;rx-=wk*.4;
  const a=st.atk>=0?st.atk:-1,c=st.cast>=0?st.cast:-1;
  if(a>=0){
    const wind=a<.3?ease(a/.3):0,hit=a>=.3?1-ease((a-.3)/.7):0,s=R.style;
    if(s==='swing'){rx+=-1.5*wind-2.0*hit*(1-hit)*1.2+.0;rx+=a>=.3?-1.5*hit:0;rz+=-.25*wind;bx+=-.12*wind+.32*hit;by+=.35*wind-.4*hit;dz+=.12*hit;}
    else if(s==='thrust'){rx+=-.5*wind-1.35*hit;bx+=.22*hit;by+=.4*wind-.35*hit;dz+=.18*hit-.05*wind;}
    else if(s==='bow'){ly+=-.75*(wind+hit);lx+=-.75*(wind+hit);rx+=-1.0*(wind+hit);ry+=.5*wind;bx+=-.14*hit;dz-=.05*hit;}
    else if(s==='throw'){rx+=-2.4*wind-1.2*hit;by+=.4*wind-.45*hit;bx+=-.1*wind+.25*hit;}
    else if(s==='cast'){rx+=-1.5*wind-1.2*hit;lx+=-.5*(wind+hit);bx+=.14*hit;}
    else if(s==='beast'){bx+=-.32*wind+.22*hit;dy+=.08*wind;dz+=.2*hit;hx+=-.2*wind+.35*hit;}
  }
  if(c>=0){const k=Math.sin(Math.min(1,c*1.15)*PI);lx-=2.3*k;rx-=2.3*k;lz+=.35*k;rz-=.35*k;bx-=.16*k;hx-=.18*k;dy+=.16*k;if(R.style==='beast'){bx-=.3*k;}}
  if(st.hit>0){bx-=.22*st.hit;dz-=.05*st.hit;}
  if(st.stun){bz+=Math.sin(t*7)*.1;hx+=.3;hy=Math.sin(t*5)*.35;}
  if(st.win){const k=Math.abs(Math.sin(t*5));dy+=.14*k;lx-=2.2*k;rx-=2.2*k;}
  J.body.position.y+=br*.008+dy+(R.fly?R.fly+Math.sin(t*2)*.04:0);J.body.position.z+=dz;
  set('body',bx,by,bz);set('head',hx,hy,0);set('armL',lx,ly,lz);set('armR',rx,ry,rz);
  set('legL',-wk*.8);set('legR',wk*.8);
  const bs=a>=0&&R.style==='beast'&&a<.4?-.6:0;
  set('legFL',wk*.7+bs);set('legFR',-wk*.7+bs*.4);set('legBL',-wk*.7);set('legBR',wk*.7);
  if(R.style!=='beast'){if(J.legL)J.legL.position.y+=dy*.6;if(J.legR)J.legR.position.y+=dy*.6;}
  else for(const l of legsBeast)J[l].position.y+=dy*.8;
  set('tail',Math.sin(t*1.7)*.07,Math.sin(t*1.3)*.16,0);set('cape',.05+.05*Math.sin(t*1.9)+.45*walk+Math.max(0,bx)*.6);
  const fl=Math.sin(t*(walk||c>=0?11:2.2))*(walk||c>=0?.32:.09);set('wingL',0,-fl,fl*.4);set('wingR',0,fl,-fl*.4);set('wingL2',0,-fl*.7,-fl*.5);set('wingR2',0,fl*.7,fl*.5);
  if(J.orbit){J.orbit.rotation.y=t*.9;J.orbit.position.y+=Math.sin(t*1.8)*.05+dy*.6;}
}

// ───────── renderer & environment
function makeEnv(renderer){
  const s=new T.Scene();
  const g=new T.SphereGeometry(20,24,16),p=g.attributes.position,c=[];
  for(let i=0;i<p.count;i++){const t=p.getY(i)/40+.5,A=col('#1b1626'),B=col('#4a64a8'),q=A.clone().lerp(B,t);c.push(q.r,q.g,q.b);}
  g.setAttribute('color',new T.Float32BufferAttribute(c,3));s.add(new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide})));
  const pan=(x,y,z,w,h,c,k)=>{const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:col(c).clone().multiplyScalar(k),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);s.add(m);};
  pan(-7,9,8,8,6,'#ffe9c4',9);pan(9,5,-6,5,8,'#9cc4ff',6);pan(0,12,0,8,8,'#ffffff',3);pan(8,3,9,3,5,'#ffcf8a',4);
  const pm=new T.PMREMGenerator(renderer),t=pm.fromScene(s,.03).texture;pm.dispose();return t;
}
function lights(scene,shadow){
  scene.add(new T.HemisphereLight(0xfff1e2,0x8a6a58,.5));
  const k=new T.DirectionalLight('#fff0d8',.95);k.position.set(-3.2,8,7);scene.add(k);
  const f=new T.DirectionalLight('#ffdcc0',.5);f.position.set(3,2.2,9);scene.add(f);
  const r=new T.DirectionalLight('#9dbcff',.8);r.position.set(5,6,-8);scene.add(r);
  if(shadow){k.castShadow=true;k.shadow.mapSize.set(2048,2048);const c=k.shadow.camera;c.left=-6;c.right=6;c.top=7;c.bottom=-7;c.near=1;c.far=24;k.shadow.bias=-.0006;k.shadow.normalBias=.02;k.shadow.radius=3;}
}
return {T,Rig,getRig,create,toon,view,pose,makeEnv,lights,col,mats,ids:Object.keys(BUILD),geo:{sph,cyl,cone,tor,lathe,box,tube,ext}};
})();
