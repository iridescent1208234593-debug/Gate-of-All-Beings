(()=>{
 const root=document.documentElement;
 const key='qxp-cursor-skin-v1';
 const labels={normal:'普通',link:'链接',text:'文本',help:'帮助',no:'不可用',wait:'忙碌',progress:'后台运行',move:'移动',ns:'上下缩放',ew:'左右缩放',nwse:'左上右下缩放',nesw:'右上左下缩放',fight:'打师父咯',drool:'小猫流口水'};
 const css={normal:'auto',link:'pointer',text:'text',help:'help',no:'not-allowed',wait:'wait',progress:'progress',move:'move',ns:'ns-resize',ew:'ew-resize',nwse:'nwse-resize',nesw:'nesw-resize'};
 const aliases={...Object.fromEntries(Object.entries(css).filter(([k])=>k!=='normal').map(([k,v])=>[v,k])), 'vertical-text':'text','no-drop':'no',grab:'move',grabbing:'move','all-scroll':'move','n-resize':'ns','s-resize':'ns','row-resize':'ns','e-resize':'ew','w-resize':'ew','col-resize':'ew','nw-resize':'nwse','se-resize':'nwse','ne-resize':'nesw','sw-resize':'nesw'};
 const sizes=[32,40,48,56,64], scaled=new Map();
 let theme='cat',variant='normal',size=48,hotspots={},auto=null,revision=0;
 try{
  const o=JSON.parse(localStorage.getItem(key))||{};
  if(['system','cat','wuxian'].includes(o.theme))theme=o.theme;
  if(['normal','fight','drool'].includes(o.variant))variant=o.variant;
  if(sizes.includes(o.size))size=o.size;
 }catch{}
 const url=(t,s)=>'/__xiaohei/cursor-'+t+'-'+s+'.png';
 function scaledCursor(t,state,pixels){
  const source=url(t,state),xy=hotspots[t]?.[state];
  const value=(file,x,y)=>'url("'+file+'") '+x+' '+y;
  if(!xy)return Promise.resolve('');
  if(pixels===48)return Promise.resolve(value(source,...xy));
  const key=source+'@'+pixels;
  if(!scaled.has(key)){
   const img=new Image();img.src=source;
   const promise=img.decode().then(()=>{
    const n=pixels/Math.max(img.naturalWidth,img.naturalHeight),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*n));canvas.height=Math.max(1,Math.round(img.naturalHeight*n));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    const spot=(i,axis,original)=>Math.min(axis-1,Math.max(0,Math.round(xy[i]*axis/original)));
    return value(canvas.toDataURL('image/png'),spot(0,canvas.width,img.naturalWidth),spot(1,canvas.height,img.naturalHeight));
   }).catch(()=>{scaled.delete(key);return value(source,...xy)});
   scaled.set(key,promise);
  }
  return scaled.get(key);
 }
 function apply(){
  const update=++revision;
  root.dataset.qxpCursorTheme=theme;
  for(const [state,fallback] of Object.entries(css)){
   const asset=state==='normal'&&theme==='cat'?variant:state;
   const xy=hotspots[theme]?.[asset];
   if(xy&&theme!=='system'){
    if(size===48)root.style.setProperty('--qxp-c-'+state,'url("'+url(theme,asset)+'") '+xy.join(' ')+', '+fallback);
    else scaledCursor(theme,asset,size).then(value=>{if(value&&update===revision)root.style.setProperty('--qxp-c-'+state,value+', '+fallback)});
   }else root.style.removeProperty('--qxp-c-'+state);
  }
 }
 function save(){try{localStorage.setItem(key,JSON.stringify({theme,variant,size}))}catch{}}
 window.addEventListener('storage',e=>{if(e.key===key)location.pathname==='/account.html'?location.reload():readOther(e.newValue)});
 function readOther(value){
  try{const o=JSON.parse(value)||{};theme=['system','cat','wuxian'].includes(o.theme)?o.theme:'cat';variant=['normal','fight','drool'].includes(o.variant)?o.variant:'normal';size=sizes.includes(o.size)?o.size:48;apply()}catch{}
 }
 document.querySelector('#qxp-drag')?.setAttribute('data-qxp-cursor','move');
 document.querySelector('#qxp-resize')?.setAttribute('data-qxp-cursor','nwse');
 function releaseAuto(){if(auto){auto.removeAttribute('data-qxp-auto');auto=null}}
 let frame=0,lastElement=null;
 document.addEventListener('pointermove',e=>{
  if(theme==='system'||e.pointerType==='touch'||!(e.target instanceof Element))return;
  lastElement=e.target;
  if(frame)return;
  frame=requestAnimationFrame(()=>{
   frame=0;
   if(auto===lastElement)return;
   releaseAuto();
   if(lastElement.closest('[data-qxp-cursor]'))return;
   const raw=getComputedStyle(lastElement).cursor;
   const semantic=aliases[raw];
   if(semantic){auto=lastElement;auto.setAttribute('data-qxp-auto',semantic)}
  });
 },{passive:true});
 document.documentElement.addEventListener('pointerleave',releaseAuto);
 apply();
 fetch('/__xiaohei/cursor-hotspots.json').then(r=>{if(!r.ok)throw Error('cursor manifest');return r.json()}).then(d=>{hotspots=d;apply();mount()}).catch(()=>{root.dataset.qxpCursorTheme='system'});
 function mount(){
  if(location.pathname!=='/account.html')return;
  const box=document.createElement('section');box.id='qxp-cursor-preferences';box.className='qc-card';
  box.innerHTML='<h2>外观偏好 · 鼠标指针</h2><div class="qxp-cursor-settings"><label>指针皮肤<select class="qc-input" id="qxp-theme"><option value="system">浏览器默认</option><option value="cat">小猫喵喵咪咪</option><option value="wuxian">料理鼠王 · 无限</option></select></label><label id="qxp-variant-row">普通指针外观<select class="qc-input" id="qxp-variant"><option value="normal">原版</option><option value="fight">打师父咯</option><option value="drool">小猫流口水</option></select></label><label id="qxp-size-row">指针大小<select class="qc-input" id="qxp-cursor-size"><option value="32">最小 · 32 px</option><option value="40">较小 · 40 px</option><option value="48">标准 · 48 px</option><option value="56">较大 · 56 px</option><option value="64">最大 · 64 px</option></select></label></div><p>更换后立即生效。仅保存在本浏览器的本站设置，不改系统鼠标。</p><div class="qxp-cursor-samples" aria-label="指针状态预览"></div>';
  const container=document.querySelector('body>.wrap')||document.body;
  const header=container.querySelector('h1');if(header)header.after(box);else container.prepend(box);
  const select=box.querySelector('#qxp-theme'),alt=box.querySelector('#qxp-variant'),altRow=box.querySelector('#qxp-variant-row'),sizeSelect=box.querySelector('#qxp-cursor-size'),sizeRow=box.querySelector('#qxp-size-row'),grid=box.querySelector('.qxp-cursor-samples');
  function draw(){
   select.value=theme;alt.value=variant;altRow.hidden=theme!=='cat';sizeSelect.value=String(size);sizeRow.hidden=theme==='system';
   grid.replaceChildren();
   for(const [state,label] of Object.entries(labels)){
    if(!(state in css)&&theme!=='cat')continue;
    const tile=document.createElement('div');tile.className='qxp-cursor-chip';tile.title='移到这里看'+label+'指针';
    const img=document.createElement('img');img.width=size;img.height=size;img.style.setProperty('--qxp-preview-cursor-size',size+'px');img.alt='';
    if(theme!=='system'){img.src=url(theme,state==='normal'&&theme==='cat'?variant:state);tile.dataset.qxpCursor=state in css?state:'normal';tile.dataset.variant=state;if(!(state in css))scaledCursor(theme,state,size).then(value=>{if(value)tile.style.setProperty('--qxp-c-normal',value+', auto')})}
    else{img.hidden=true;tile.style.cursor=css[state]}
    const text=document.createElement('span');text.textContent=label;
    tile.append(img,text);grid.append(tile);
   }
  }
  select.addEventListener('change',()=>{theme=select.value;releaseAuto();apply();save();draw()});
  alt.addEventListener('change',()=>{variant=alt.value;apply();save();draw()});
  sizeSelect.addEventListener('change',()=>{const val=Number(sizeSelect.value);if(sizes.includes(val)){size=val;apply();save();draw()}});
  draw();
 }
})();