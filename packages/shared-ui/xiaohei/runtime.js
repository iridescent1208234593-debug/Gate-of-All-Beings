(async()=>{
 const root=document.getElementById('qxp'); if(!root)return; const stage=root.querySelector('#stage'),hit=root.querySelector('#qxp-hit'),state={textContent:''};
 const poster=root.querySelector('#demo-image'),retry=root.querySelector('#retry');
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 let app, mode='live', visible=true, runtimeFailed=false, returnTimer=0;
 stage.setAttribute('data-lifecycle-marker','enabled');
 const clipData=new Map();
 const durations={1:3640,2:2150,3:2160,4:3190};
 let objectURL='', sequence=0;
 function posterURL(url){
  if(objectURL){URL.revokeObjectURL(objectURL);objectURL=''}
  if(url.startsWith('blob:'))objectURL=url;
  if(url)poster.src=url;else poster.removeAttribute('src');
 }
 function clip(index){
  if(!clipData.has(index))clipData.set(index,fetch('/__xiaohei/clear-'+index+'.webp',{credentials:'same-origin'})
   .then(async r=>{
    if(!r.ok)throw Error('Animation unavailable');
    const bytes=await r.arrayBuffer();
    const h=new Uint8Array(bytes,0,Math.min(12,bytes.byteLength));
    if(h.length!==12||String.fromCharCode(...h.slice(0,4))!=='RIFF'||String.fromCharCode(...h.slice(8,12))!=='WEBP')throw Error('Invalid animation');
    return new Blob([bytes],{type:'image/webp'});
   })
   .catch(e=>{clipData.delete(index);throw e}));
  return clipData.get(index);
 }
 function prime(){
  for(let n=1;n<=4;n++)clip(n).catch(()=>{});
 }
 root.querySelector('#qxp-motions').addEventListener('click',prime,{once:true});

 function fallback(reason){
  if(runtimeFailed)return;
  runtimeFailed=true;
  clearTimeout(returnTimer);app?.stop();
  if(app?.view)app.view.hidden=true;
  stage.dataset.render='fallback';

  for(const button of root.querySelectorAll('[data-once]')){
   button.disabled=false;
   button.onclick=async()=>{
    const ticket=++sequence;
    clearTimeout(returnTimer);
    try{
     const data=await clip(Number(button.dataset.once));
     if(ticket!==sequence)return;
     posterURL(URL.createObjectURL(data));await poster.decode();
     if(ticket!==sequence)return;
     poster.hidden=false;
     returnTimer=setTimeout(()=>{if(ticket===sequence){
      poster.hidden=reduce.matches;
      posterURL(reduce.matches?'':'/__xiaohei/clear-0.webp');
     }},durations[Number(button.dataset.once)]+85);
    }catch{if(ticket===sequence){poster.hidden=reduce.matches;posterURL(reduce.matches?'':'/__xiaohei/clear-0.webp')}}
   };
  }
  retry.hidden=false;
  poster.alt='小黑待机动画';
  if(reduce.matches){
   state.textContent='实时渲染不可用。可手动播放待机动画。';
   const play=root.querySelector('#fallback-play');
   play.hidden=false;
   play.onclick=()=>{poster.src='/__xiaohei/clear-0.webp';poster.hidden=false;play.hidden=true};
  }else{
   state.textContent='实时渲染不可用，已切到待机动画。';
   poster.src='/__xiaohei/clear-0.webp';poster.hidden=false;
  }
  if(reason)console.warn('Live2D fallback:',reason);
 }
 retry.addEventListener('click',()=>location.reload());
 try{
  if(!globalThis.Live2DCubismCore || !globalThis.PIXI?.live2d) throw Error('Cubism/WebGL 加载组件不可用');
  const cfg=window.__qxpConfig; if(!cfg)throw Error('模型入口加载失败');
  app=new PIXI.Application({
    width:stage.clientWidth,height:stage.clientHeight,
    autoDensity:true,resolution:Math.min(devicePixelRatio||1,2),backgroundAlpha:0,antialias:true
  });
    app.ticker.maxFPS=matchMedia('(pointer: coarse)').matches?24:30;
  app.view.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback('WebGL 上下文已丢失');});
  stage.appendChild(app.view);
  const model=await PIXI.live2d.Live2DModel.from(cfg.model,{autoInteract:false,autoUpdate:false,idleMotionGroup:cfg.idle});
  model.anchor.set(0.5);
  const nativeWidth=model.width,nativeHeight=model.height;
  if(nativeWidth<1 || nativeHeight<1) throw Error('空模型');
  app.stage.addChild(model);
  app.ticker.add(()=>model.update(app.ticker.deltaMS),null,PIXI.UPDATE_PRIORITY.NORMAL);
  function fit(){
   const w=stage.clientWidth,h=stage.clientHeight;
   const groundScale=Math.min(w,h);
   const gifEdge=groundScale*.903;
   hit.style.left=(w*.5-.205*groundScale)+'px';
   hit.style.top=(h*.5-.17*groundScale)+'px';
   hit.style.width=(.41*groundScale)+'px';
   hit.style.height=(.44*groundScale)+'px';
   stage.style.setProperty('--gif-edge',gifEdge+'px');
   stage.style.setProperty('--gif-top',(h*.5+groundScale*.255-gifEdge*.789)+'px');
   app.renderer.resize(w,h);model.scale.set(Math.min(w/nativeWidth,h/nativeHeight)*.91);model.position.set(w*.5,h*.50);
   if(!app.ticker.started && visible && !document.hidden && mode==='live' && !runtimeFailed)app.render();
  }
  new ResizeObserver(fit).observe(stage);fit();
  let playing=true,collapsed=false,pausedByUser=false;
  const pause=root.querySelector('#qxp-pause');
  pause.disabled=false;
  pause.addEventListener('click',()=>{
   pausedByUser=!pausedByUser;pause.textContent=pausedByUser?'继续待机':'暂停待机';
   if(mode==='once')savedPlayback=!pausedByUser;else setPlaying(!pausedByUser);
  });
  root.addEventListener('qxp:collapse',()=>{collapsed=true;if(mode==='once')show('live');renderPolicy()});
  root.addEventListener('qxp:show',()=>{collapsed=false;renderPolicy();fit()});
  function renderPolicy(){
   const running=playing && !collapsed && mode==='live' && visible && !document.hidden && !runtimeFailed;
   if(running && !app.ticker.started)app.start();
   if(!running && app.ticker.started)app.stop();
   if(!runtimeFailed)stage.dataset.render=running?'running':'suspended';
  }
  new IntersectionObserver(([entry])=>{
   visible=entry.isIntersecting&&entry.intersectionRatio>=.08; if(!visible&&mode==='once')show('live');
   renderPolicy();
  },{threshold:[0,.08]}).observe(stage);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&mode==='once')show('live');renderPolicy()});
  function setPlaying(value){
   playing=value;
   renderPolicy();
   state.textContent=value?'实时 Live2D 已加载':'已暂停';
  }

  const clampUnit=n=>Math.max(-1,Math.min(1,n));
  function followPage(e){
   if(!playing||mode!=='live'||runtimeFailed||!visible||document.hidden||e.pointerType==='touch')return;
   const r=stage.getBoundingClientRect();
   const cx=r.left+r.width*.5,cy=r.top+r.height*.55;
   const dx=(e.clientX-cx)/Math.max(1,e.clientX<cx?cx:innerWidth-cx);
   const dy=(cy-e.clientY)/Math.max(1,e.clientY<cy?cy:innerHeight-cy);
   model.internalModel.focusController.focus(clampUnit(dx)*.66,clampUnit(dy)*.52);
  }
  const resetGaze=()=>model.internalModel.focusController.focus(0,0);
  window.addEventListener('pointermove',followPage,{passive:true});
  document.documentElement.addEventListener('pointerleave',resetGaze,{passive:true});
  window.addEventListener('blur',resetGaze);

  await model.motion(cfg.idle,0,3);
  setPlaying(!matchMedia('(prefers-reduced-motion: reduce)').matches);
  const tabs=[...root.querySelectorAll('[data-action]')];
  const examples=['待机','嘿咻','惊醒','起跳','铁片'];
  let savedPlayback=playing, request=0;
  async function show(choice){
   if(runtimeFailed)return; clearTimeout(returnTimer); const token=++request; stage.classList.remove('playing-original');
   if(mode==='live') savedPlayback=playing;
   mode=choice;
   for(const el of tabs) el.setAttribute('aria-pressed',String(el.dataset.action===choice));
   if(choice==='live'){
    poster.hidden=true;posterURL('');app.view.hidden=false;
    hit.hidden=false;setPlaying(savedPlayback);fit();
    return;
   }
   resetAction();renderPolicy();app.view.hidden=true;poster.hidden=true;
   const index=Number(choice);poster.alt=examples[index]+'（去底播放版）';
   state.textContent='正在加载 '+poster.alt+'…';
   poster.src='/__xiaohei/clear-'+index+'.webp';
   try{
    await poster.decode();
    if(token!==request) return;
    poster.hidden=false;state.textContent=poster.alt;
   }catch{
    if(token===request) state.textContent=examples[index]+' GIF 未能加载';
   }
  }
  for(const button of tabs) button.addEventListener('click',()=>show(button.dataset.action));
  const rig=model.internalModel.coreModel;
  const ids=new Map(rig._model.parameters.ids.map((id,index)=>[id,index]));
  const ranges=rig._model.parameters;
  const actions={
   leftEar:{ms:330,keys:{Param25:.28,Param27:.10}},
   rightEar:{ms:330,keys:{Param26:-.28,Param39:-.10}},
  };
  let active=null,elapsed=0;
  function resetAction(){
   active=null;elapsed=0;
   stage.dataset.action='idle';
  }
  function drive(id,target,weight){
   const i=ids.get(id);
   if(i===undefined)return;
   const min=ranges.minimumValues[i],max=ranges.maximumValues[i],neutral=ranges.defaultValues[i];
   const abs=id.endsWith('Open') ? min+(max-min)*target : neutral+Math.abs(target)*((target<0?min:max)-neutral);
   rig.setParameterValueByIndex(i,abs,weight);
  }
  model.internalModel.on('beforeModelUpdate',()=>{
   if(!active)return;
   elapsed+=app.ticker.deltaMS;
   const t=Math.min(1,elapsed/active.ms), envelope=Math.sin(Math.PI*t);
   const strength=active.strength;
   for(const [id,target] of Object.entries(active.keys)){
    drive(id,target*strength,envelope**.58);

   }
   if(t===1)resetAction();
  });
  function twitchEar(heldMs){
   if(mode!=='live'||runtimeFailed)return;
   resetAction();
   const side=Math.random()<.5?'left':'right';
   const hold=Math.max(0,Math.min(1,(heldMs-140)/600));
   const strength=1+hold*.8;
   active={...actions[side+'Ear'],strength};
   stage.dataset.earStrength=strength.toFixed(3);
   stage.dataset.lastEar=side;
   stage.dataset.action='ears';
   pausedByUser=false;pause.textContent='暂停待机';
   setPlaying(true);
  }
  hit.addEventListener('click',e=>{if(e.detail===0)twitchEar(0)});
  let press=null;
  function hitsPet(e){
   const r=app.view.getBoundingClientRect(),cx=e.clientX-r.left,cy=e.clientY-r.top;
   const unit=Math.min(r.width,r.height);
   return Math.abs(cx-r.width*.5)<=.205*unit&&cy>=r.height*.5-.17*unit&&cy<=r.height*.5+.27*unit;
  }
  hit.addEventListener('pointerdown',e=>{
   if(e.button!==0||mode!=='live'||runtimeFailed||!hitsPet(e))return;
   press={id:e.pointerId,at:performance.now()};
   hit.setPointerCapture(e.pointerId);
  });
  hit.addEventListener('pointerup',e=>{
   if(press?.id!==e.pointerId)return;
   const held=performance.now()-press.at;
   press=null;
   if(hitsPet(e))twitchEar(held);
  });
  hit.addEventListener('pointercancel',()=>{press=null});
  hit.addEventListener('lostpointercapture',()=>{press=null});
  const originalButtons=[...root.querySelectorAll('[data-once]')];
  async function playOriginalOnce(index){
   if(runtimeFailed)return;
   clearTimeout(returnTimer);
   const ticket=++request;
   if(mode==='live')savedPlayback=playing;
   mode='once';resetAction();renderPolicy();hit.hidden=true;
   stage.classList.remove('playing-original');
   for(const tab of tabs)tab.setAttribute('aria-pressed','false');
   poster.hidden=true;
   poster.alt='原版 '+examples[index]+'（去底播放版）';


   state.textContent='正在加载原版 '+examples[index]+'…';
   try{
    const data=await clip(index);
    if(ticket!==request||mode!=='once'||runtimeFailed)return;
    posterURL(URL.createObjectURL(data));
    await poster.decode();
   }catch{
    if(ticket===request){await show('live');state.textContent='原版片段未能加载，已回到实时';}
    return;
   }
   if(ticket!==request||mode!=='once'||runtimeFailed)return;
   app.view.hidden=true;
   poster.hidden=false;

   state.textContent='原版 '+examples[index]+'（去底播放版） · 播完回到实时';
   returnTimer=setTimeout(()=>{if(ticket===request)show('live')},durations[index]+85);
  }
  for(const btn of originalButtons){
   btn.disabled=false;
   btn.addEventListener('click',()=>playOriginalOnce(Number(btn.dataset.once)));
  }
  stage.dataset.ready='true';
 }catch(e){ fallback(e.message) }
})();