(()=>{
 if(document.getElementById('qxp'))return;
 const root=document.createElement('aside');
 root.id='qxp';root.setAttribute('aria-label','小黑桌宠');
 const button=(id,label,kind,extra='')=>'<button type="button" id="'+id+'" title="'+label+'" aria-label="'+label+'" class="qc-btn qc-btn--ghost qxp-icon" data-icon="'+kind+'" '+extra+'></button>';
 root.innerHTML='<div id="qxp-dock"><div id="stage" aria-label="小黑"><img id="demo-image" hidden alt=""><button id="qxp-hit" type="button" aria-label="和小黑打招呼"></button></div> <div id="qxp-controls">'+button('qxp-touch-tools','小黑工具','tools','aria-expanded="false" aria-controls="qxp-toolbar"')+'<div id="qxp-menu" class="qc-card" hidden><button class="qc-btn qc-btn--ghost" data-once="2" disabled>惊醒</button><button class="qc-btn qc-btn--ghost" data-once="3" disabled>起跳</button><button class="qc-btn qc-btn--ghost" data-once="1" disabled>嘿咻</button><button class="qc-btn qc-btn--ghost" data-once="4" disabled>铁片</button><button type="button" class="qc-btn qc-btn--ghost" id="qxp-pause" disabled>暂停待机</button><button type="button" class="qc-btn qc-btn--ghost" id="qxp-collapse">收起小黑</button><button id="retry" type="button" class="qc-btn qc-btn--ghost" hidden>重试实时</button><button id="fallback-play" type="button" class="qc-btn qc-btn--ghost" hidden>播放备用待机</button></div><div id="qxp-toolbar">'+
  button('qxp-motions','动作','motions','aria-expanded="false" aria-controls="qxp-menu"')+
  button('qxp-drag','移动小黑','move')+button('qxp-resize','缩放小黑','resize','aria-expanded="false" aria-controls="qxp-scale-panel"')+
  '</div><div id="qxp-scale-panel" class="qc-card" hidden><input id="qxp-scale" type="range" aria-label="小黑大小" aria-orientation="vertical"></div><button type="button" id="qxp-show" class="qc-btn qc-btn--ghost" hidden>叫出小黑</button><a id="qxp-credit" href="https://xhslink.com/o/2UamnJ5amFu" target="_blank" rel="noopener noreferrer">桌宠作者：奕潞</a></div></div>';
 document.body.append(root);
 document.documentElement.classList.add('qxp-integrated','qxp-cursor');
 const dock=root.querySelector('#qxp-dock'),motions=root.querySelector('#qxp-motions'),menu=root.querySelector('#qxp-menu'),handle=root.querySelector('#qxp-drag'),resizer=root.querySelector('#qxp-resize');

 const touchMenu=root.querySelector('#qxp-touch-tools'),toolbar=root.querySelector('#qxp-toolbar'),hit=root.querySelector('#qxp-hit');
 const scalePanel=root.querySelector('#qxp-scale-panel'),scaleInput=root.querySelector('#qxp-scale');
 function setTouch(open){
  dock.toggleAttribute('data-touch-tools',open);
  touchMenu.setAttribute('aria-expanded',String(open));
 }
 touchMenu.addEventListener('click',()=>{
  const open=!dock.hasAttribute('data-touch-tools');
  if(!open){choose(false);showScale(false)}
  setTouch(open);
 });
 const near=(r,x,y,pad)=>r.width>0&&x>=r.left-pad&&x<=r.right+pad&&y>=r.top-pad&&y<=r.bottom+pad;
 let lastPointer=null, hoverFrame=0;
 function syncHover(){
  if(!lastPointer){dock.removeAttribute('data-near');return}
  const {x,y}=lastPointer;
  const stage=hit.parentElement.getBoundingClientRect();
  const body=hit.getBoundingClientRect();
  const pet=body.width ? body : {left:stage.left+stage.width*.26,right:stage.left+stage.width*.74,top:stage.top+stage.height*.30,bottom:stage.top+stage.height*.77,width:stage.width*.48};
  const nearTools=dock.hasAttribute('data-near') && near(toolbar.getBoundingClientRect(),x,y,25);
  dock.toggleAttribute('data-near',near(pet,x,y,36)||near(stage,x,y,9)||nearTools);
 }
 document.addEventListener('pointermove',e=>{
  if(e.pointerType!=='mouse')return;
  dock.setAttribute('data-mouse-tools','');
  lastPointer={x:e.clientX,y:e.clientY};
  if(!hoverFrame)hoverFrame=requestAnimationFrame(()=>{hoverFrame=0;syncHover()});
 },{passive:true});
 function clearHover(){lastPointer=null;syncHover()}
 document.documentElement.addEventListener('pointerleave',clearHover);
 window.addEventListener('blur',clearHover);
 document.addEventListener('pointerdown',e=>{
  if(e.pointerType==='touch'){dock.removeAttribute('data-mouse-tools');clearHover()}
  if(root.contains(e.target))return;
  if(!menu.hidden)choose(false);
  if(!scalePanel.hidden)showScale(false);
  if(dock.hasAttribute('data-touch-tools'))setTouch(false);
 });

 const storageKey='qxp-dock-v1';
 let place={},pos={},drag;
 try{place=JSON.parse(localStorage.getItem(storageKey))||{}}catch{}
 const clamp=(n,a,b)=>Math.min(Math.max(n,a),Math.max(a,b));
 function fit(){
  const w=document.documentElement.clientWidth,h=innerHeight;
  const max=Math.max(96,Math.min(360,w-16,h-90));
  const edge=clamp(Number.isFinite(place.edge)?place.edge:Math.min(200,Math.max(145,w*.17)),Math.min(110,max),max);
  const margin=8,footer=64;
  const aw=Math.max(edge,matchMedia('(pointer:coarse)').matches?140:116);
  const x=clamp(Number.isFinite(place.x)?place.x:w-aw-12,margin,w-aw-margin);
  const y=clamp(Number.isFinite(place.y)?place.y:h-edge*.77-footer-12,margin,h-edge*.77-footer-margin);
  pos={x,y,edge};
  dock.style.left=x+'px';dock.style.top=y+'px';dock.style.setProperty('--qxp-edge',edge+'px');
  scaleInput.min=String(Math.min(110,max));
  scaleInput.max=String(max);
  scaleInput.value=String(Math.round(edge));
  scaleInput.setAttribute('aria-valuetext',Math.round(edge)+' 像素');
  const r=dock.getBoundingClientRect();
  menu.dataset.down=String((r.top+edge)<160);
 }
 function save(){try{localStorage.setItem(storageKey,JSON.stringify(place))}catch{}}
 function move(x,y){place={...pos,x,y};fit()}
 function resize(next){
  const w=document.documentElement.clientWidth,h=innerHeight;
  const max=Math.max(96,Math.min(360,w-16,h-90));
  const minWidth=matchMedia('(pointer:coarse)').matches?140:116;
  const edge=clamp(next,Math.min(110,max),max);
  if(edge===pos.edge)return;
  place={x:pos.x+(Math.max(pos.edge,minWidth)-Math.max(edge,minWidth))/2,y:pos.y+(pos.edge-edge)*.77,edge};
  fit();
 }
 function placeSlider(){
  const r=resizer.getBoundingClientRect(),width=scalePanel.offsetWidth,height=scalePanel.offsetHeight;
  const proposed=r.top-height-8;
  scalePanel.style.left=clamp(r.left+(r.width-width)/2,8,document.documentElement.clientWidth-width-8)+'px';
  scalePanel.style.top=clamp(proposed>=8?proposed:r.bottom+8,8,innerHeight-height-8)+'px';
 }
 function showScale(open){
  if(open)choose(false);
  scalePanel.hidden=!open;
  resizer.setAttribute('aria-expanded',String(open));
  dock.toggleAttribute('data-scale-open',open);
  if(open){placeSlider();scaleInput.focus({preventScroll:true})}
 }
 resizer.addEventListener('click',()=>showScale(scalePanel.hidden));
 scaleInput.addEventListener('input',()=>{resize(scaleInput.valueAsNumber);place={...pos};save()});

 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0||drag)return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,baseX:pos.x,baseY:pos.y};
  dock.setAttribute('data-adjusting','');
  handle.setPointerCapture(e.pointerId);
 });
 handle.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)move(drag.baseX+e.clientX-drag.x,drag.baseY+e.clientY-drag.y)});
 function finish(e){if(drag?.id!==e.pointerId)return;drag=null;dock.removeAttribute('data-adjusting');syncHover();place={...pos};save()}
 for(const event of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(event,finish);
 handle.addEventListener('keydown',e=>{
  const step={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}[e.key];
  if(!step)return;
  e.preventDefault();move(pos.x+step[0],pos.y+step[1]);place={...pos};save();
 });
 function choose(open){if(open)showScale(false);menu.hidden=!open;touchMenu.hidden=open;motions.setAttribute('aria-expanded',String(open));fit()}
 motions.addEventListener('click',()=>choose(menu.hidden));
 menu.addEventListener('click',e=>{if(e.target.closest('[data-once]')){choose(false);motions.focus({preventScroll:true})}});
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(!scalePanel.hidden){showScale(false);resizer.focus({preventScroll:true})}
  else if(!menu.hidden){choose(false);motions.focus({preventScroll:true})}
  else if(dock.hasAttribute('data-touch-tools')){setTouch(false);touchMenu.focus({preventScroll:true})}
 });
 const show=root.querySelector('#qxp-show'),collapse=root.querySelector('#qxp-collapse');
 collapse.addEventListener('click',()=>{
  choose(false);showScale(false);setTouch(false);dock.setAttribute('data-collapsed','');
  show.hidden=false;show.focus({preventScroll:true});
  root.dispatchEvent(new Event('qxp:collapse'));
 });
 show.addEventListener('click',()=>{
  show.hidden=true;dock.removeAttribute('data-collapsed');syncHover();hit.focus({preventScroll:true});
  root.dispatchEvent(new Event('qxp:show'));
 });
 window.addEventListener('resize',()=>{fit();if(!scalePanel.hidden)placeSlider()});
 fit();
})();
