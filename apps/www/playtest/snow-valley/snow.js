(()=>{
'use strict';
const T=THREE, $=id=>document.getElementById(id), canvas=$('world'),ctx=$('hud').getContext('2d'),input=SnowInput(canvas,$('controls')), touch=$('controls').dataset.snow==='touch';
input.enabled=false;
const V=(x=0,y=0,z=0)=>new T.Vector3(x,z,y),col=x=>new T.Color(x),lerp=(a,b,t)=>a+(b-a)*t,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),pi=Math.PI,tau=2*pi;
let seed=429;function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:!touch,powerPreference:'high-performance'});
renderer.outputColorSpace=T.SRGBColorSpace;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(64,1,.22,10000),frustum=new T.Frustum(),viewProj=new T.Matrix4();
const fog=new T.FogExp2(0xc2d2db,.000368);
scene.fog=fog;
scene.background=col(0xbccedb);
const sky=new T.Mesh(new T.SphereGeometry(8100,44,24),new T.ShaderMaterial({
side:T.BackSide,depthWrite:false,
vertexShader:'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
fragmentShader:`varying vec3 dir;
float hash(vec2 p){return fract(sin(dot(p,vec2(97.153,431.37)))*15234.881);}
float noise(vec2 p){vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),u.x),u.y);}
void main(){
vec3 d=normalize(dir);float z=max(0.,d.y);
vec3 c=mix(vec3(.75,.82,.86),vec3(.105,.242,.363),pow(smoothstep(.005,.83,z),.67));
vec2 uv=d.xz/(.048+z)*vec2(2.,3.3);
float f=noise(uv)*.61+noise(uv*2.59)*.26+noise(uv*7.3)*.13;
c=mix(c,vec3(.94,.9,.81),smoothstep(.46,.79,f)*.51*smoothstep(.0,.17,z));
float s=clamp(dot(d,normalize(vec3(.94,.295,-.39))),0.,1.);
c+=vec3(.31,.214,.112)*pow(s,21.)+vec3(.47,.4,.3)*pow(s,520.)+vec3(.85)*smoothstep(.99949,.9997,s);
gl_FragColor=vec4(c,1.);}`}));
sky.frustumCulled=false;sky.renderOrder=-5;scene.add(sky);
const hemi=new T.HemisphereLight(0xe8f3ff,0x657d93,1.65),sun=new T.DirectionalLight(0xffebc9,2.05);
sun.position.set(2.6,4,-3);scene.add(hemi,sun);
const cube=new T.BoxGeometry(),cyl=new T.CylinderGeometry(.5,.5,1,12),orb=new T.IcosahedronGeometry(.5,1);
const plain=new T.MeshLambertMaterial({flatShading:true}),metal=new T.MeshLambertMaterial(),solidColor=new T.MeshBasicMaterial();
const forms=[],sites=[],shots=[],puffs=[],hits=[],held=[],structures=[],glints=[],cores=[];
const temp=new T.Object3D(),mat=new T.Matrix4(),dropMatrix=new T.Matrix4().makeScale(0,0,0),p=V(),aim=V(),side=V(),velocity=V();
const structure=(x,y,z,w,d,h,color,rot=0,solid=false,shape=0)=>{
 const b={at:V(x,y,z),size:V(w,d,h),color,rot,solid,shape,gone:false};
 if(solid){const e=b.size.clone().multiplyScalar(.5);b.bounds=new T.Box3(b.at.clone().sub(e),b.at.clone().add(e));structures.push(b)}
 forms.push(b);return b;
};
const tube=(x,y,z,diam,h,c)=>structure(x,y,z,diam,diam,h,c,0,false,1);
const site=(x,y,z,type)=>sites.push({at:V(x,y,z+.7),type,parts:[],off:false,feed:null,charge:0,lit:0,focus:V(),index:sites.length});
snowWorld({box:structure,tube,site});
function stairs(x,y,z,w,d,h,c){return structure(x,y,z,w,d,h,c,0,true)}
// Perimeter snow is broken up into a central cuttable plug and a continuous rim.
[[-3014,0,5972,10500],[3014,0,5972,10500],[0,-2639,56,5222],[0,2639,56,5222]].forEach(([x,y,w,d])=>structure(x,y,-1.86,w,d,3.72,0xc0cfd8));
function ridge(){
 const pts=[],colors=[],ids=[],step=62,n=179;
 const noise=(u,v)=>Math.sin(3.2*u+2*v)*Math.cos(1.2*v)+.43*Math.sin(u*8.1-v*3.6)+.13*Math.cos(22*u+v*4.5);
 for(let i=0;i<n;i++)for(let j=0;j<n;j++){
  let x=(i-89)*step-790+(rand()-.5)*43,y=(j-89)*step+(rand()-.5)*43;
  const u=x*.001,v=y*.001;
  const d=Math.max(Math.abs(y)-1360+Math.min(0,x+1350)*-.34+75*noise(u,v),x-1550,-x-3440);
  const f=clamp((d+65)/1040,0,1);
  const z=-5+Math.max(0,(d+65)*.079)+f*(565+341*noise(u*.88,v)+144*noise(u*2.3+1,v*2.3)+rand()*73);
  pts.push(x,z,y);let c=col(z>540?0xd6e2eb:z>185?0x718698:z>90?0xb5c8d4:0xc2d1dc);
  c.multiplyScalar(.91+rand()*.14);colors.push(c.r,c.g,c.b);
  if(i&&j&&(Math.abs(x)>132||Math.abs(y)>132)){let b=i*n+j;ids.push(b-n-1,b-n,b,b,b-1,b-n-1)}
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(ids);g.computeVertexNormals();
 scene.add(new T.Mesh(g,new T.MeshLambertMaterial({flatShading:true,vertexColors:true,side:T.DoubleSide})));
}
ridge();
const dark=0x263c49,pale=0x869ca8,tan=0xd5a565;
for(let k=-3;k<=3;k++)for(let j=-3;j<=3;j++){
 for(let l=0;l<10;l++){
  const z=20-8*l,edge=Math.max(Math.abs(k),Math.abs(j))===3;
  if(z>0&&!edge&&l>0)continue;
  const block=stairs(k*8,j*8,z,7.995,7.995,7.995,l===0?0x9cb4c2:edge?0x465c6b:l%2?0x43535c:0x58666a);
  block.core=true;cores.push(block);
 }
}
for(let i of [-1,1])for(let k=-3;k<=3;k++)for(let j=0;j<3;j++){
 const z=6+j*7;
 structure(i*28.1,k*8,z,.38,6.1,1.55,0x1d394b);
 structure(k*8,i*28.1,z,6.1,.38,1.55,0x1d394b);
 if(j===0){structure(i*28.25,k*8,11,.72,7.95,.62,tan);structure(k*8,i*28.25,11,7.95,.72,.62,tan)}
}
for(let i of [-1,1])for(let j of [-1,1]){
 site(i*21,j*21,24,'gun');
}
function underground(x,y,z,w,d,h,c,hit=true){
 const q=structure(x,y,z,w,d,h,c,0,hit);q.fixed=true;return q;
}
underground(0,0,-69,57,57,2,0x4f6060);
for(const i of [-1,1]){
 for(const j of [-1,1]){
  underground(i*28,j*0,-60,1,57,16,0x465c65);
  underground(0,j*28,-60,57,1,16,0x53636c);
  for(let k=-3;k<=3;k++)underground(i*22,k*7,-60,1.3,1.15,16,0x263b41);
  for(let k=-2;k<=2;k++)underground(k*6,i*26.85,-58,5.6,.5,3.7,0x4c939d,false);
  underground(0,i*26,-54,44,.42,.36,0xb6fbec,false);
 }
}
for(const x of [-14,-7,0,7,14])for(const y of [-14,14]){
 underground(x,y,-67,4,1.9,2,0x2d464d);underground(x,y,-65.25,3.8,.26,1.46,0x76cfc7,false);
}
const chief=V(11,0,-66.7);
underground(11,0,-67.15,.7,.81,1.7,0x30393e,false);underground(11,0,-66.06,.53,.48,.5,0xd9b195,false);underground(11,0,-65.78,.61,.62,.15,0x272e33,false);
for(const s of sites){
 const a=s.at,k=s.type;
 const add=(x,y,z,w,d,h,c,cylinder=false)=>{
  const b=structure(a.x+x,a.z+y,a.y+z,w,d,h,c,0,false,cylinder?1:0);s.parts.push(b);return b;
 };
 const beam=k==='beam', big=k==='nova',rocket=k==='missile';
 add(0,0,.12,10,10,1.45,0x233440,true);
 if(beam||big){
  for(let l=0;l<6;l++)add(0,0,1.6+l*1.27,9-.66*l,9-.66*l,1.34,l%2===0?pale:dark,true);
  add(0,0,8.95,4.4,4.4,1.25,big?0xe8a455:0x4cabb9,true);
 }else if(rocket){
  add(0,0,2,8,7,2.6,0x49584f);
  s.caps=[];
  for(let i=-1;i<=1;i++)for(const j of [-1,1]){
   add(2*i,1.15*j,5.6,1.5,1.5,5.1,0x4a5556,true);
   s.caps.push(add(2*i,1.15*j,8.2,1.32,1.32,.17,0xb5b69d,true));
  }
 }else{
  add(0,0,2.1,6,5.4,3.16,0x354951);
  for(let i of [-1,1])add(-4.4,i*1.44,3.6,8,.64,.72,0x21303d);
 }
 s.fire=a.clone();s.fire.y+=beam||big?10:rocket?8.6:4;
 s.base=structures.find(q=>q.bounds.containsPoint(V(a.x,a.z,a.y-1.)));
}
for(const b of forms){
 if(b.fixed||b.solid||b.at.y<=.55)continue;
 for(const q of structures)if(!q.fixed&&Math.abs(q.at.x-b.at.x)<=q.size.x*.5+1.4&&Math.abs(q.at.z-b.at.z)<=q.size.z*.5+1.4&&Math.abs(q.at.y-b.at.y)<q.size.y*.5+3){
  (q.children??=[]).push(b);break;
 }
}
function instance(geo,material,n,automatic=false){
 const o=new T.InstancedMesh(geo,material,n);o.frustumCulled=false;
 if(!automatic)o.instanceMatrix.setUsage(T.DynamicDrawUsage);
 scene.add(o);return o;
}
for(let shape=0;shape<2;shape++){
 const list=forms.filter(q=>q.shape===shape),mesh=instance(shape?cyl:cube,plain,list.length,true);
 list.forEach((b,i)=>{
  temp.position.copy(b.at);temp.rotation.set(0,-b.rot,0);temp.scale.copy(b.size);temp.updateMatrix();
  b.home=temp.matrix.clone();b.mesh=mesh;b.id=i;mesh.setMatrixAt(i,b.home);mesh.setColorAt(i,col(b.color));
 });
}
const dynamic=instance(orb,solidColor,1650),strokes=instance(cube,solidColor,1800),parts=instance(cube,metal,2300);
const axes=V(0,1,0);
function stamp(mesh,pos,size,c,dir){
 if(mesh.count>=mesh.instanceMatrix.count)return;
 temp.position.copy(pos);temp.scale.copy(size);
 if(dir)temp.quaternion.setFromUnitVectors(axes,dir);else temp.quaternion.identity();
 temp.updateMatrix();mesh.setMatrixAt(mesh.count,temp.matrix);mesh.setColorAt(mesh.count,typeof c==='number'?col(c):c);mesh.count++;
}
function line(a,b,w,c){
 const d=b.clone().sub(a),l=d.length();if(l<.001)return;
 stamp(strokes,a.clone().lerp(b,.5),V(w,l,w),c,d.multiplyScalar(1/l));
}
function setGone(b,on){
 if(b.gone===on||b.fixed)return;
 b.gone=on;b.mesh.setMatrixAt(b.id,on?dropMatrix:b.home);b.mesh.instanceMatrix.needsUpdate=true;
 if(b.children)for(const q of b.children)setGone(q,on);
}
let W=0,H=0,DPR=1,mode='title',t=0,angle=0,pitch=-.057,third=false,showMap=false,open=0,health=100,
 dive=0,dash=0,beat=0,fault=0,won=false,lastGrab=false,risk=0,loss=0,wasShield=false,blocked=0,broken=0,cut=0,friend=0,tip='',tipEnd=0,origin='far',timeout=0;
const dashDir=V(),target=V(),ray=new T.Ray(),contact=V(),tmp=V(),camGoal=V(),up=V(0,0,1);
const labels={gun:'机枪',shell:'火炮',missile:'导弹',nova:'重冲击',beam:'重激光'};
const radar={gun:530,shell:1120,missile:2170,beam:1180,nova:895};
// Published cyclic rates and ready loads inform the first three rows.
// The pauses, reserve loads, acquisition and reload times are gameplay values.
// FN M2HB (100-round belt), Bofors 40 Mk4 (100 ready), NASAMS MML (6).
const weapons={
 gun:    {capacity:100,reserve:100,burst:6,step:60/600,pause:5.5,load:8,lock:.55},
 shell:  {capacity:100,reserve:100,burst:4,step:60/300,pause:4.4,load:14,lock:.95},
 missile:{capacity:6,reserve:0,burst:2,step:1.2,pause:9,load:0,lock:1.5},
 beam:   {capacity:3,reserve:3,burst:1,step:0,pause:8,load:19,lock:1.4},
 nova:   {capacity:2,reserve:0,burst:1,step:0,pause:16,load:0,lock:2.2}
};
function freshFeed(type){
 const spec=weapons[type];
 return {rounds:spec.capacity,reserve:spec.reserve,reload:0,wait:0,left:0,spent:false,shots:0,
         tracking:false,acquire:spec.lock*(.85+rand()*.45)};
}
// Timers advance even outside the player's view. Entering range never refills a magazine.
function updateFeed(s,dt,inRange){
 const f=s.feed,spec=weapons[s.type];
 if(f.reload>0){
  f.reload=Math.max(0,f.reload-dt);
  if(!f.reload){
   const n=Math.min(spec.capacity,f.reserve);
   f.rounds=n;f.reserve-=n;
  }
 }
 // Carry at most one frame of overshoot across a shot. No banked volleys after a stall.
 f.wait=Math.max(-dt,f.wait-dt);
 if(!inRange){
  if(f.tracking){
   if(f.left)f.wait=Math.max(f.wait,spec.pause*window.SnowPrefs.interval);
   f.left=0;f.tracking=false;
   s.charge=s.lit=0;
  }
  return false;
 }
 if(!f.tracking){
  f.tracking=true;f.wait=Math.max(f.wait,f.acquire);
 }
 return !f.spent||s.lit>0;
}
function consume(s){
 const f=s.feed,spec=weapons[s.type];
 if(!f.left)f.left=spec.burst;
 f.left--;f.rounds--;f.shots++;
 if(!f.rounds){
  f.left=0;
  if(f.reserve)f.reload=spec.load;
  else f.spent=true;
 }
 const delay=f.left?spec.step:spec.pause*window.SnowPrefs.interval;
 f.wait=s.type==='beam'||s.type==='nova'?delay:f.wait+delay;
 if(s.type==='missile')setGone(s.caps[f.shots-1],true);
}
const impacts=[];
function unshieldedHit(dir,scale){
 const at=dir.clone().normalize();
 const power=clamp(scale/10,.22,1);
 if(impacts.length>=7)impacts.shift();
 impacts.push({at,power,time:t});
}
// A damped camera-only impulse. Neither aim nor the simulated trajectory is perturbed.
function kick(){
 if(!window.SnowPrefs.shake||input.shield||mode!=='play')return;
 let tilt=0,roll=0;
 for(const h of impacts){
  const age=t-h.time,amp=Math.exp(-age*13)*h.power;
  tilt+=amp*Math.cos(age*37);
  roll+=amp*h.at.dot(side)*Math.cos(age*31);
 }
 const gain=.034*window.SnowPrefs.shake;
 camera.rotateX(clamp(tilt,-1,1)*gain);
 camera.rotateZ(-clamp(roll,-1,1)*gain*.76);
}
function hitMarkers(x,y){
 if(!window.SnowPrefs.hit||input.shield||!impacts.length)return;
 ctx.save();ctx.translate(x,y);
 const radius=clamp(Math.min(W,H)*.19,44,138);
 for(const h of impacts){
  const fade=1-(t-h.time)/.66;
  if(fade<=0)continue;
  const turn=Math.atan2(h.at.dot(side),h.at.x*Math.cos(angle)+h.at.z*Math.sin(angle))-pi/2;
  ctx.globalAlpha=window.SnowPrefs.hit*fade;
  ctx.beginPath();ctx.arc(0,0,radius,turn-.24,turn+.24);
  ctx.strokeStyle='#542d26';ctx.lineWidth=6;ctx.stroke();
  ctx.strokeStyle=h.power>.6?'#ff7747':'#ffb064';ctx.lineWidth=2+1.9*h.power;ctx.stroke();
  const a=Math.cos(turn),b=Math.sin(turn);
  stroke(a*(radius-6),b*(radius-6),a*(radius-11),b*(radius-11),'#fff3da',2);
 }
 ctx.restore();
}
const pulse=new T.Mesh(new T.SphereGeometry(1,32,22),new T.ShaderMaterial({
 uniforms:{alpha:{value:.4},hue:{value:new T.Color(0x7ef5e6)}},depthWrite:false,transparent:true,side:T.DoubleSide,
 vertexShader:`varying float edge;void main(){vec4 pt=modelViewMatrix*vec4(position,1.);edge=1.-abs(dot(normalize(normalMatrix*normal),normalize(pt.xyz)));gl_Position=projectionMatrix*pt;}`,
 fragmentShader:`varying float edge;uniform float alpha;uniform vec3 hue;void main(){gl_FragColor=vec4(hue,alpha*(.06+.94*pow(edge,2.25)));}`
}));
scene.add(pulse);pulse.visible=false;
const jet=new T.Group();
function wing(x,y,z,dx,dy,dz,c,a=0){
 const m=new T.Mesh(cube,new T.MeshLambertMaterial({color:c}));m.position.copy(V(x,y,z));m.scale.copy(V(dx,dy,dz));m.rotation.y=-a;jet.add(m);
}
wing(0,0,0,2.25,.46,.5,0x25363f);wing(.53,0,.21,.68,.39,.24,0x7bedcf);
for(const sign of [-1,1]){wing(-.24,sign*.95,0,.62,1.93,.12,0x2d464e,sign*.52);wing(-.38,sign*.9,.075,.065,1.83,.05,0xa7eddb,sign*.52);wing(-1,sign*.26,.06,.52,.18,.25,0xf4bd69)}
scene.add(jet);
function resize(){
 W=Math.max(1,innerWidth);H=Math.max(1,innerHeight);
 DPR=Math.min(devicePixelRatio||1,touch?1.5:1.8,Math.sqrt((touch?1390000:2560000)/(W*H)));
 renderer.setPixelRatio(DPR);renderer.setSize(W,H,false);$('hud').width=Math.floor(W*DPR);$('hud').height=Math.floor(H*DPR);
 ctx.setTransform(DPR,0,0,DPR,0,0);camera.aspect=W/H;camera.fov=W/H<1?77:61;camera.updateProjectionMatrix();
}
resize();window.addEventListener('resize',resize);
function position(){
 side.set(-Math.sin(angle),0,Math.cos(angle));
 aim.set(Math.cos(angle)*Math.cos(pitch),Math.sin(pitch),Math.sin(angle)*Math.cos(pitch));
}
function notice(m,life=2){tip=m;tipEnd=t+life}
function effect(name,at,gain=1){
 const dx=at.x-p.x,dz=at.z-p.z,distance=Math.max(1,at.distanceTo(p));
 snowSound.play(name,gain/(1+distance/285),(dx*side.x+dz*side.z)/distance);
}
function setMenu(next){
 snowSound.state(next);
 mode=next;const play=next==='play';input.enabled=play;$('menu').hidden=play;
 if(play)return;
 let paused=next==='pause',fail=next==='fail',win=next==='won';
 $('title').textContent=paused?'暂停':fail?'失去高度':win?'全区停火':'最终兵器';
 $('story').textContent=paused?'本局进度已保留':fail?'按住隔绝，能挡住背后和上方的来袭。':win?'总指挥官已被控制，可返回场景继续探索。':'突破环形防区，进入地下指挥室。';
 $('start').textContent=paused||win?'继续飞行':fail?'再试一次':'开始突防';
 $('again').hidden=!paused&&!win;
 $('tips').innerHTML=touch?'左侧摇杆移动，推远加速，右侧滑动转向。按住隔绝开启护罩，按住控金再松开可反击。<br>到指挥楼上方，向下连续吞噬开路。抵近指挥官，再点吞噬制伏。':'WASD 移动　空格 / Ctrl 升降　Shift 加速　F 突进<br>拖动转向，中键锁鼠标。左键隔绝，右键控金，松开反击。<br>E 吞噬 / 制伏　M 地图　V 视角　Esc 暂停　B 音效';
 $('note').textContent=paused||win||fail?'拦截  '+blocked+'　　反击摧毁  '+broken+'　　误毁  '+friend+'　　吞噬结构  '+cut:'浏览器轻量版　·　'+(touch?'建议横屏游玩':'双击 Ctrl 俯冲');
}
function start(where){
 origin=where;t=0;angle=0;third=false;showMap=won=lastGrab=wasShield=false;health=100;
 risk=loss=blocked=broken=friend=cut=beat=open=dive=dash=fault=timeout=0;
 shots.length=puffs.length=hits.length=impacts.length=held.length=0;velocity.set(0,0,0);
 for(const b of forms)if(b.gone)setGone(b,false);
 for(const s of sites){
  s.off=false;s.feed=freshFeed(s.type);s.charge=s.lit=0;s.hp=1;
  // Direct entry begins amidst many overlapping emplacements. Stagger only the first alert.
  if(where==='hq')s.feed.wait=2.6+s.feed.acquire+((s.index*37)%61)*.065;
 }
 if(where==='hq'){p.copy(V(-4,0,66));pitch=-1.51;notice('瞄准脚下，连续吞噬并下降',6)}
 else{p.copy(V(-3190,0,132));pitch=-.051;notice(touch?'按住隔绝迎击，外推摇杆加速':'左键隔绝　·　Shift + W 向中枢突防',6)}
 position();setMenu('play');
}
$('start').onclick=()=>{if(mode==='pause'||mode==='won')setMenu('play');else start(mode==='fail'?origin:'far')};
$('again').onclick=()=>start('far');$('close').onclick=()=>start('hq');
window.addEventListener('keydown',e=>{if(mode==='pause'&&!window.SnowPrefs.open&&e.code==='Escape'&&!e.repeat){e.preventDefault();setMenu('play')}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&mode==='play')setMenu('pause')});
setMenu('title');
function nearest(a,dir,span,ignore=null){
 ray.set(a,dir);let found=null;
 for(const b of structures){
  if(b.gone||b===ignore)continue;
  if(ray.intersectBox(b.bounds,contact)){const d=contact.distanceTo(a);if(d<span){found=b;span=d}}
 }
 return {b:found,d:span};
}
function blast(at,scale,kind=0){
 if(kind===1)snowSound.play('void',.84);
 else if(kind===2)effect('quake',at,1.1);
 else if(kind===0&&scale>5)effect('break',at,.72);
 if(puffs.length>52)puffs.shift();
 puffs.push({at:at.clone(),scale,kind,life:0,seed:rand()*100});
}
function destroy(s,cause){
 if(s.off)return;
 s.off=true;s.charge=s.lit=0;
 for(const part of s.parts)setGone(part,true);
 if(cause==='ally')friend++;else if(cause==='return')broken++;
 if(cause!=='cut')blast(s.fire,24);
}
function demolish(b,cause){
 if(!b||b.fixed||b.gone)return;
 setGone(b,true);
 if(cause==='cut')cut++;else blast(b.at,Math.min(b.size.length()*.4,23));
 for(const s of sites)if(s.base===b)destroy(s,cause);
}
function swallow(){
 if(won&&p.distanceTo(chief)<6)return;
 if(p.distanceTo(chief)<5.2&&!nearest(p,chief.clone().sub(p).normalize(),p.distanceTo(chief)).b){
  won=true;shots.length=held.length=0;for(const s of sites)s.lit=s.charge=0;risk=0;setMenu('won');return;
 }
 if(touch && p.y> -49 && Math.hypot(p.x,p.z)<27 && pitch>-.99){
  pitch=-1.54;position();notice('已对准下方　·　吞噬后下降',1.3)
 }
 const cap=p.y<2?48:105,hit=nearest(p,aim,cap);
 let distance=hit.d;
 for(const s of sites)if(!s.off&&ray.distanceSqToPoint(s.fire)<85&&s.fire.clone().sub(p).dot(aim)>0)distance=Math.min(distance,s.fire.distanceTo(p));
 for(const q of shots)if(ray.distanceSqToPoint(q.at)<121&&q.at.clone().sub(p).dot(aim)>0)distance=Math.min(distance,q.at.distanceTo(p));
 const centre=p.clone().addScaledVector(aim,Math.min(cap,distance+4.6)),r=p.y< -49?8.4:15.5;
 for(const b of structures)if(!b.gone&&!b.fixed&&(b.core?b.at.distanceTo(centre):b.bounds.distanceToPoint(centre))<r)demolish(b,'cut');
 for(const s of sites)if(!s.off&&s.fire.distanceTo(centre)<r+5)destroy(s,'cut');
 for(let i=shots.length-1;i>=0;i--)if(shots[i].at.distanceTo(centre)<r)shots.splice(i,1);
 blast(centre,r,1);beat=1;
 if(distance>=cap-.01&&p.y>0)notice('靠近目标后再吞噬',1.4);
}
function move(dt){
 const deep=p.y<25&&Math.max(Math.abs(p.x),Math.abs(p.z))<37,low=p.y< -49;
 let speed=low?(input.sprint?16:7):deep?(input.sprint?32:13):(input.sprint?295:91);
 if(!deep&&Math.hypot(p.x,p.z)<140)speed=input.sprint?80:27;
 let wanted=V(Math.cos(angle)*input.y,Math.sin(angle)*input.y,0).addScaledVector(side,input.x).multiplyScalar(speed);
 wanted.y=input.z*(low?6:deep?12:Math.hypot(p.x,p.z)<100?20:57);
 if(dive>0)wanted.y=low?-18:-142;
 if(dash>0)wanted.copy(dashDir).multiplyScalar(deep?45:430);
 velocity.lerp(wanted,1-Math.exp(-dt*(deep?16:9)));
 const n=Math.max(1,Math.ceil(velocity.length()*dt/2.3)),delta=velocity.clone().multiplyScalar(dt/n);
 for(let i=0;i<n;i++)for(const axis of ['x','z','y']){
  if(!delta[axis])continue;
  const old=p[axis];p[axis]+=delta[axis];
  const cap=axis==='x'?[-3310,1380]:axis==='z'?[-1280,1280]:[-66.5,510];p[axis]=clamp(p[axis],...cap);
  const inBunker=Math.max(Math.abs(p.x),Math.abs(p.z))<27.45;
  let blockedHere=(!inBunker&&p.y<2.05);
  if(blockedHere&&old>2.05&&axis==='y')p.y=2.05;
  else{
   if(!blockedHere)for(const b of structures){
    if(b.gone)continue;
    const a=b.bounds.min,f=b.bounds.max;
    if(p.x>a.x-.55&&p.x<f.x+.55&&p.z>a.z-.55&&p.z<f.z+.55&&p.y>a.y-.55&&p.y<f.y+1.38){blockedHere=true;break}
   }
   if(blockedHere)p[axis]=old;
  }
  if(blockedHere){velocity[axis]=0;delta[axis]=0;if(axis==='y')dive=0}
 }
}
function absorb(dir,power){
 snowSound.play('ping',.36+.35*power,dir.dot(side)/Math.max(.01,dir.length()));
 blocked++;if(hits.length>20)hits.shift();hits.push({dir:dir.clone().normalize(),age:0,power});
}
function damage(scale,dir){
 if(input.shield){absorb(dir,scale>9?1:.43);return}
 unshieldedHit(dir,scale);snowSound.play('snap',.8);health=Math.max(0,health-scale);timeout=2.1;
 if(health<=0&&mode==='play'&&!won)setMenu('fail');
}
function launch(s){
 const a=s.fire.clone(),kind=s.type,dist=p.distanceTo(a);
 const speed=kind==='gun'?345:kind==='missile'?226:kind==='nova'?181:276;
 const dir=p.clone().sub(a).normalize();
 shots.push({at:a,dir,s,kind,speed,age:0,back:false,ageLimit:dist/speed+2.7});
 effect(kind==='gun'?'snap':'rush',a,kind==='gun'?.32:.62);
 blast(a,kind==='gun'?1.8:4,3);
}
function release(){
 if(held.length)snowSound.play('throw',.85);
 for(const s of held){
  const dir=s.fire.clone().sub(p).normalize();
  shots.push({at:p.clone().addScaledVector(dir,5),dir,s,speed:545,kind:'missile',age:0,back:true,ageLimit:10});
 }
 if(held.length)notice('反击　/　'+held.length+' 枚',1);
 held.length=0;
}
function battle(dt){
 if(won)return;
 const underground=p.y< -1;
 if(lastGrab&&!input.gather)release();lastGrab=input.gather;
 if(p.y>0&&timeout<=0)health=Math.min(100,health+dt*5);
 const range=Math.hypot(p.x,p.z);
 for(const s of sites){
  if(s.off)continue;
  const kind=s.type,d=s.fire.distanceTo(p);
  const inRange=!underground&&d<=radar[kind]&&(kind!=='nova'||range<=850);
  if(!updateFeed(s,dt,inRange))continue;
  const f=s.feed;
  if(s.charge>0||s.lit>0){
   s.focus.lerp(p,1-Math.exp(-dt*12));
   if(s.charge>0){
    s.charge-=dt;
    if(s.charge<=0){consume(s);if(kind==='beam'){s.lit=1.65;s.cooldownHit=t;effect('beam',s.fire,1.2)}else launch(s)}
   }else{
    s.lit-=dt;
    const dir=s.focus.clone().sub(s.fire).normalize(),stop=nearest(s.fire,dir,d-1,s.base);
    const to=p.clone().sub(s.fire);
    const facing=to.dot(dir);
    const miss=to.addScaledVector(dir,-facing).length();
    const intercept=input.shield&&miss<41.5;
    let reach=intercept?Math.max(0,facing-Math.sqrt(41.5**2-miss**2)):d;
    const wall=stop.b&&stop.d<reach;if(wall)reach=stop.d;
    s.end=s.fire.clone().addScaledVector(dir,reach);
    if(s.cooldownHit<=t){
     s.cooldownHit+=.18;
     if(!wall&&(miss<3.4||intercept))damage(4,s.fire.clone().sub(p));
    }
   }
  }else if(f.wait<=0&&!f.reload&&f.rounds>0&&shots.length<170){
   const dir=p.clone().sub(s.fire).normalize();
   if(nearest(s.fire,dir,d-.4,s.base).b){f.wait=.64;f.left=0;continue}
   if(kind==='beam'||kind==='nova'){
    effect('rise',s.fire,.85);s.charge=kind==='beam'?2.35:3.1;s.focus.copy(p);s.end=p.clone();
   }else{consume(s);launch(s)}
  }
 }
 for(let i=shots.length-1;i>=0;i--){
  const q=shots[i],kind=q.kind,goal=q.back?q.s.fire:p;
  if((q.age+=dt)>q.ageLimit||underground){shots.splice(i,1);continue}
  const v=goal.clone().sub(q.at),d=v.length(),travel=q.speed*dt;
  if(q.back||kind==='missile'||kind==='nova')q.dir.lerp(v.clone().normalize(),q.back?1:1-Math.exp(-dt*4.1)).normalize();
  const src=q.at.clone().sub(p),catchable=kind!=='nova'&&!q.back;
  const radius=q.back?6:input.shield?41.5:input.gather&&catchable?51:kind==='nova'?17:kind==='gun'?3.2:6;
  const closest=v.clone().addScaledVector(q.dir,-clamp(v.dot(q.dir),0,travel));
  const onPath=closest.length()<=radius;
  const hit=nearest(q.at,q.dir,onPath?Math.min(travel,Math.max(0,d-radius)):travel,q.back?null:q.s.base);
  if(hit.b){
   if(q.back){
    if(q.s.base===hit.b||q.s.fire.distanceTo(q.at)<17)destroy(q.s,'return');
    else if(!hit.b.core&&!hit.b.fixed)demolish(hit.b,'return')
   }
   else if(!hit.b.core&&kind!=='gun'&&kind!=='shell'&&!hit.b.fixed){demolish(hit.b,'ally');friend++}
   blast(q.at,kind==='gun'?2:8);shots.splice(i,1);continue;
  }
  if(!onPath){q.at.addScaledVector(q.dir,travel);continue}
  if(q.back){destroy(q.s,'return')}
  else if(input.shield){absorb(src,kind==='gun'?.32:1);blast(q.at,kind==='gun'?1.9:kind==='nova'?45:11,kind==='nova'?2:0)}
  else if(catchable&&input.gather){held.push(q.s);snowSound.play('catch',.58)}
  else if(kind==='nova'){
   risk=1.65;blast(q.at,37,2);notice('超武冲击　按住隔绝或突进',1.65)
  }else{damage(kind==='gun'?1.15:kind==='missile'?10:3.8,src);blast(q.at,kind==='gun'?1:3)}
  shots.splice(i,1);
 }
 if(risk>0){
  if(input.shield||dash>0){risk=0;notice('冲击已化解',1);if(input.shield)absorb(aim,1)}
  else if((risk-=dt)<=0){health=0;setMenu('fail')}
 }
}
const darkBg=col(0x121f28);
function drawScene(now){
 const menu=mode==='title',low=!menu&&p.y< -24;
 if(menu){
  const a=now*.012;
  camera.position.set(-686+Math.sin(a)*31,215+Math.cos(a)*7,-428+Math.cos(a)*18);
  camera.lookAt(-36,45,-192);
 }else{
  camera.position.copy(p);
  if(third){
   const wish=aim.clone().multiplyScalar(-7).addScaledVector(up,1.5);
   const span=wish.length();wish.normalize();const d=nearest(p,wish,span).d;
   camera.position.addScaledVector(wish,Math.max(0,d-.45));
  }
  camera.lookAt(camGoal.copy(p).addScaledVector(aim,120));
  kick();
 }
 camera.updateMatrixWorld();sky.position.copy(camera.position);
 sky.visible=!low;scene.background=low?darkBg:fog.color;
 fog.density=low?.012:.000348;fog.color.setHex(low?0x152730:0xc2d2db);
 hemi.intensity=low?1.02:1.65;sun.intensity=low?.75:2.05;
 pulse.visible=!menu&&open>.01&&third&&p.distanceTo(camera.position)>2.5;
 if(pulse.visible){pulse.position.copy(p);pulse.scale.setScalar(2.4*open);pulse.material.uniforms.alpha.value=.77*open}
 jet.visible=!menu&&third&&p.distanceTo(camera.position)>2.3;
 if(jet.visible){jet.position.copy(p);jet.rotation.set(0,-angle,pitch,'YXZ');jet.rotateX(-input.x*.43)}
 for(const a of [dynamic,strokes,parts])a.count=0;
 for(const s of sites){
  if(s.off||s.charge<=0&&s.lit<=0)continue;
  const c=s.type==='nova'?0xffb167:0x97edff;
  if(s.charge>0){
   const r=Math.max(.85,(s.type==='nova'?3.3:2.65)-s.charge)*3.4;
   stamp(dynamic,s.fire,V(r,r,r),c);
   const to=s.focus.clone().sub(s.fire).normalize(),del=to.clone().cross(up).normalize();
   for(let i=0;i<6;i++){
    let start=s.fire.clone().addScaledVector(to,30+i*8).addScaledVector(del,Math.sin(t*5+i*2.3)*r);
    line(start,start.clone().addScaledVector(to,-10),.22,c)
   }
  }
  if(s.lit>0){
   const a=s.fire,b=s.end;
   line(a,b,2.65,0x649dbd);line(a.clone().addScaledVector(up,1.2),b.clone().addScaledVector(up,1.2),1.48,0xcbf9ff);
   stamp(dynamic,b,V(9,9,9),0xe4fcff);
  }
 }
 for(const q of shots){
  const a=q.at,u=q.dir,c=q.back?0x62f3d7:0xffbe70;
  const r=q.kind==='gun'?.18:q.kind==='shell'?.44:q.kind==='nova'?2.6:1.05;
  if(r>.6)stamp(parts,a,V(r,6*r,r),q.back?0xb1bdb0:0x414d57,u);
  const back=a.clone().addScaledVector(u,-r*2.8);
  line(back,back.clone().addScaledVector(u,-(r*9+5)),r*.88,c);
  if(r>.6)stamp(dynamic,back,V(r*1.42,r*1.42,r*1.42),0xffecaf);
 }
 for(let i=0;i<Math.min(held.length,96);i++){
  const a=i*2.399+t*1.5,r=2.9+Math.floor(i/12)*.82;
  const b=p.clone().addScaledVector(aim,5.5).addScaledVector(side,Math.cos(a)*r).addScaledVector(up,Math.sin(a)*r*.58);
  stamp(parts,b,V(.105,1.19,.105),0x414b50,aim);
  stamp(parts,b.clone().addScaledVector(aim,.58),V(.09,.16,.09),0xb0bab5,aim);
  stamp(dynamic,b.clone().addScaledVector(aim,-.48),V(.12,.12,.12),0xadefdb);
 }
 for(const b of puffs){
  const u=b.life,d=b.scale,kind=b.kind,q=b.at;
  if(kind===1){
   const r=d*(.24+Math.sin(Math.sqrt(u)*pi))*(1-u*u);
   stamp(dynamic,q,V(2*r,r*2,2*r),0x111c23);
   for(let i=0;i<22;i++){
    const f=i*2.4+t*4,c=Math.cos(f),s=Math.sin(f),j=1.23+r*1.13;
    stamp(dynamic,q.clone().addScaledVector(side,c*j).addScaledVector(up,s*j),V(.38,.38,.38),0xb0f6e7)
   }continue
  }
  const r=d*Math.sin(Math.pow(u,.57)*pi);
  stamp(dynamic,q,V(r,r,r*.91),u<.38?0xffe5ac:u<.68?0xee963a:0xbc4d22);
  if(kind===3)continue;
  for(let i=0;i<(kind===2?21:9);i++){
   const a=b.seed+2.4*i;
   const j=V(Math.sin(a),Math.cos(a),Math.cos(i*.81)*.74+u*.66);
   const end=q.clone().addScaledVector(j,d*u*(1+i%4*.17));
   const s=r*(.47+(i%5)*.1);
   stamp(u>.55?parts:dynamic,end,V(s,s*.91,s*1.25),u>.55?0x5f6065:i%3?0xef7922:0xfcbc57);
   if(kind!==3&&u<.76)line(end,end.clone().addScaledVector(j,-d*.27),d*.024,0xffb35a)
  }
 }
 if(!won&&!menu&&p.y< -46){const c=chief.clone().addScaledVector(up,2.1+Math.sin(t*3)*.12);stamp(dynamic,c,V(.33,.33,.45),0xffc367)}
 for(const a of [dynamic,strokes,parts]){a.instanceMatrix.needsUpdate=true;if(a.instanceColor)a.instanceColor.needsUpdate=true}
 renderer.render(scene,camera);
}
const mint='#9af0d6',paper='#f2fafb',gold='#ffcd87';
function word(s,x,y,size=12,c=paper,align='center'){
 ctx.fillStyle=c;ctx.font='600 '+size+'px system-ui,"PingFang SC","Microsoft YaHei",sans-serif';ctx.textAlign=align;ctx.textBaseline='middle';ctx.shadowColor='#031928';ctx.shadowBlur=5;ctx.fillText(s,x,y);ctx.shadowBlur=0
}
function stroke(x,y,u,v,c,w=1.2){ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke()}
function ring(x,y,r,c,w=1.3){ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.stroke()}
function panel(x,y,w,h){ctx.fillStyle='rgba(6,24,34,.68)';ctx.fillRect(x,y,w,h)}
function project(at,edge=.42){
 const m=at.clone().project(camera),back=m.z>1;
 let x=m.x*(back?-1:1),y=m.y*(back?-1:1);
 const d=back?Math.max(Math.abs(x),Math.abs(y))/.82:Math.max(1,Math.abs(x)/.8,Math.abs(y)/.74);
 if(back&&d<.001)return {x:W*.5,y:H*.9};
 return {x:W*(.5+.5*x/d),y:H*(.5-.5*y/d)};
}
function chart(){
 const r=Math.min(W*.88, H*1.21,860),h=r*.578,x=(W-r)/2,y=(H-h)/2;
 const px=a=>x+((a+3390)/4960)*r,py=a=>y+h*(.5+a/2890);
 panel(x-8,y-8,r+16,h+16);ctx.fillStyle='rgba(6,23,31,.84)';ctx.fillRect(x,y,r,h);
 for(let j=-3;j<=1;j++)stroke(px(j*1000),y,px(j*1000),y+h,'#2a4047');
 for(const b of structures)if(!b.gone&&b.at.y>0){
  ctx.fillStyle='#405765';ctx.fillRect(px(b.at.x-b.size.x/2),py(b.at.z-b.size.z/2),Math.max(1,b.size.x*r/4960),Math.max(1,b.size.z*h/2890))
 }
 for(const q of sites)if(!q.off){
  const hot=!won&&q.feed.tracking;
  const a=px(q.at.x),b=py(q.at.z);
  if(!won&&q.lit<=0&&q.feed.spent){ring(a,b,2.1,'#91a3ab',1);continue}
  if(!won&&q.lit<=0&&q.feed.reload>0){ring(a,b,3,'#76c6ff',1.7);continue}
  ctx.fillStyle=q.charge>0||q.lit>0?'#fc7356':hot?gold:'#7899a2';ctx.fillRect(a-1.8,b-1.8,3.6,3.6);
  if(q.charge>0)stroke(a,b,px(p.x),py(p.z),'#ff932b88',1)
 }
 ring(px(0),py(0),7,mint);const ax=px(p.x),ay=py(p.z);
 ring(ax,ay,4,paper,2);stroke(ax,ay,ax+Math.cos(angle)*16,ay+Math.sin(angle)*16,paper,2);
 const active=sites.filter(s=>!s.off&&!won&&(!s.feed.spent||s.lit>0));
 word('可用 '+active.length+'　装填 '+active.filter(s=>s.feed.reload>0).length+'　耗尽 '+sites.filter(s=>!s.off&&s.feed.spent&&s.lit<=0).length,x+9,y+14,11,mint,'left');
 word('橙 射程内　红 蓄能　蓝 装填　灰圈 耗尽',x+9,y+h-13,10,paper,'left');
}
function hud(now){
 ctx.clearRect(0,0,W,H);if(mode!=='play')return;
 const X=W*.5,Y=H*.5,thin=H<510||W<570;
 if(open>0)snowGlass(ctx,W,H,t,open,hits.map(b=>({...project(p.clone().addScaledVector(b.dir,43)),age:b.age,power:b.power})));
 hitMarkers(X,Y);
 const x0=(touch&&W>H?Math.max(28,W*.049):14),y0=(touch&&W<H?78:19);
 panel(x0,y0,184,52);word(Math.round(velocity.length())+' m/s     '+(p.y<0?'深':'高')+' '+Math.round(Math.abs(p.y))+' m',x0+10,y0+14,12,paper,'left');
 stroke(x0+10,y0+28,x0+173,y0+28,'#527686',2.7);
 stroke(x0+10,y0+28,x0+10+163*health/100,y0+28,health<30?gold:mint,2.7);
 word('拦截 '+blocked+'     控金 '+held.length+'     反击 '+broken,x0+10,y0+41,10,mint,'left');
 const color=input.shield?mint:held.length?gold:paper;
 ctx.save();ctx.shadowColor='#122e37';ctx.shadowBlur=3;ring(X,Y,6+beat*8,color,1.45);ring(X,Y,1,color,1.6);
 for(const k of [-1,1])stroke(X+12*k,Y,X+19*k,Y,color,1.6);
 ctx.restore();
 if(!won){
  const underground=p.y< -48;
  const close=Math.hypot(p.x,p.z)<36;
  target.copy(underground?chief:V(0,0,27));const mark=project(target),d=p.distanceTo(target);
  const msg=underground?(d<5.2?(touch?'点吞噬制伏':'E 制伏'):'总指挥官'):close?'向下吞噬开路':'指挥楼';
  if(d>4||underground){
   if(Math.hypot(mark.x-X,mark.y-Y)>24){ctx.save();ctx.translate(mark.x,mark.y);ctx.rotate(pi/4);ctx.strokeStyle=mint;ctx.lineWidth=1.8;ctx.strokeRect(-6,-6,12,12);ctx.restore()}
   word(msg+'  '+Math.round(d)+' m',clamp(mark.x,68,W-68),Math.max(88,mark.y-24),12,paper);
  }
 }
 if(!touch)word('E 吞噬     F 突进     M 地图     V 视角    Esc 暂停',X,H-24,11,paper);
 const warning=sites.find(q=>q.type==='nova'&&q.charge>0)||sites.find(q=>q.type==='beam'&&q.charge>0);
 const status=input.shield?'隔绝　/　全向保护':input.gather?'控金　/　松开反击':risk>0?'冲击波　'+risk.toFixed(1)+' s':warning?labels[warning.type]+'　蓄能 '+warning.charge.toFixed(1)+' s':won?'已停火':'';
 const anchor=thin?Y+37:Y+47;
 if(status){panel(X-83,anchor-12,166,24);word(status,X,anchor,12,input.shield?mint:gold)}
 if(t<tipEnd)word(tip,X,thin?H-41:H-73,thin?11:13,paper);
 if(showMap)chart();
 else if(!won&&p.y>=0){
  // Only the emplacement under the reticle reports ammunition, never a wall of labels.
  let best=.9985,selected=null;
  for(const s of sites)if(!s.off){
   tmp.copy(s.fire).sub(p);
   const d=tmp.length();
   if(d>1250||d<1)continue;
   const dot=tmp.dot(aim)/d;
   if(dot>best&&!nearest(p,tmp.normalize(),d-1,s.base).b){best=dot;selected=s}
  }
  if(selected){
   const f=selected.feed,energy=selected.type==='beam'||selected.type==='nova';
   const state=selected.lit>0?'发射中':f.spent?(energy?'能量耗尽':'弹药耗尽'):f.reload>0?
    (energy?'更换电源 ':'装填 ')+f.reload.toFixed(1)+' s':selected.charge>0?'蓄能':
    (energy?'能量 ':'余弹 ')+f.rounds+' + '+f.reserve+(f.wait>=1?'　间隔 '+Math.ceil(f.wait)+' s':'');
   word(labels[selected.type]+'　'+state,X,Y-(thin?33:41),11,f.spent?'#bbc9d1':paper);
  }
 }
}
function tick(dt){
 if(input.take('pause')){setMenu('pause');return}
 if(input.take('restart')){start(origin);return}
 if(input.take('view'))third=!third;
 if(input.take('map'))showMap=!showMap;
 t+=dt;timeout-=dt;
 while(impacts.length&&t-impacts[0].time>.66)impacts.shift();
 dash-=dt;dive-=dt;fault-=dt;beat=Math.max(0,beat-dt*3.1);
 angle+=input.yaw;pitch=clamp(pitch+input.pitch,-1.555,1.555);input.yaw=input.pitch=0;position();
 if(input.shield&&!wasShield)snowSound.play('guard',.93);
 wasShield=input.shield;
 if(input.take('dive')){dive=.82;snowSound.play('rush',.88)}if(input.z>0)dive=0;
 if(input.take('dash')&&fault<=0){snowSound.play('rush',.93);dash=.21;fault=.68;dashDir.copy(aim);dive=0}
 const action=input.take('swallow');
 if(action)swallow();
 if(mode!=='play')return;
 const above=p.y>=-52;
 move(dt);
 snowSound.breeze(p.y<0?0:velocity.length());
 if(above&&p.y< -52){
  angle=Math.atan2(chief.z-p.z,chief.x-p.x);pitch=-.39;position();
  notice(touch?'接近指挥官　·　点吞噬制伏':'接近指挥官　·　按 E 制伏',3.4);
 }
 battle(dt);
 open=clamp(open+dt*(input.shield?7:-9),0,1);
 for(let j=hits.length-1;j>=0;j--)if((hits[j].age+=dt)>.9)hits.splice(j,1);
 for(let i=puffs.length-1;i>=0;i--){const e=puffs[i];e.life+=dt*(e.kind===3?7:e.kind===1?2.35:e.kind===2?.64:1.61);if(e.life>=1)puffs.splice(i,1)}
}
let lastTime=0;
function loop(ms){
 const now=ms*.001,dt=clamp(now-lastTime,.0002,.082);lastTime=now;
 if(mode==='play')tick(dt);
 drawScene(now);hud(now);requestAnimationFrame(loop);
}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();if(mode==='play')setMenu('pause')});
canvas.addEventListener('webglcontextrestored',resize);
requestAnimationFrame(loop);
})();
