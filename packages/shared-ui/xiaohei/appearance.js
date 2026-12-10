
(()=>{
 const root=document.documentElement,key='qxp-ui-preferences-v2';
 const styles={cat:'小猫趴框',kitchen:'无限料理台',site:'站点默认'};
 const tones={original:'原色',pine:'松绿',indigo:'靛蓝',gold:'描金'};
 const icons={outline:'线框图标',solid:'实心图标'};
 const defaults={search:'cat',tone:'original',icons:'outline'};
 const options={search:styles,tone:tones,icons};
 function read(raw){
  let parsed={};try{parsed=JSON.parse(raw)||{}}catch{}
  return Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,Object.hasOwn(options[k],parsed[k])?parsed[k]:v]));
 }
 let prefs={...defaults};
 try{prefs=read(localStorage.getItem(key))}catch{}
 function apply(){
  root.dataset.qxpSearchTheme=prefs.search;
  root.dataset.qxpFrameTone=prefs.tone;
  root.dataset.qxpToolsIcons=prefs.icons;
 }
 apply();
 window.addEventListener('storage',e=>{
  if(e.key!==key&&e.key!==null)return;
  prefs=read(e.newValue);apply();draw();
 });
 const controls={};let preview;
 function draw(){for(const [k,el] of Object.entries(controls))el.value=prefs[k]}
 if(location.pathname!=='/account.html')return;
 const area=document.createElement('section');area.id='qxp-ui-preferences';area.className='qc-card';
 const header=document.createElement('h2');header.textContent='外观偏好 · 搜索框与桌宠';area.append(header);
 const grid=document.createElement('div');grid.className='qxp-cursor-settings';area.append(grid);
 for(const [name,label] of Object.entries({search:'输入框皮肤',tone:'边框颜色',icons:'桌宠图标'})){
  const group=document.createElement('label'),s=document.createElement('select');s.className='qc-input';s.id='qxp-appearance-'+name;
  group.append(label,s);grid.append(group);controls[name]=s;
  for(const [v,title] of Object.entries(options[name]))s.add(new Option(title,v));
  s.addEventListener('change',()=>{
   if(!Object.hasOwn(options[name],s.value))return;
   prefs={...prefs,[name]:s.value};apply();
   try{localStorage.setItem(key,JSON.stringify(prefs))}catch{}
  });
 }
 preview=document.createElement('input');preview.type='search';preview.placeholder='在这里试打字…';preview.setAttribute('aria-label','输入框皮肤预览');
 const hint=document.createElement('p');hint.textContent='框色、皮肤、图标和鼠标指针可分别选择。只保存到本浏览器的本站。';
 const credit=document.createElement('small');credit.textContent='「料理鼠王·无限」输入框素材：kaoru。';
 area.append(preview,hint,credit);
 const container=document.querySelector('body>.wrap')||document.body;
 const attach=container.querySelector('h1');if(attach)attach.after(area);else container.prepend(area);
 draw();
})();
