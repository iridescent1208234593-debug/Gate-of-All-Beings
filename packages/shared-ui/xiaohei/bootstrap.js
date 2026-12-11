
(()=>{
 if(window.top!==window||window.__qxpLoading||document.getElementById('qxp'))return;
 window.__qxpLoading=true;
 const asset='/__xiaohei/';
 const rev=new URL(document.currentScript.src).search;
 function script(src){return new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=reject;document.head.append(s);
 })}
 (async()=>{
  // The reviewer/authorized preview must supply a separate materialized asset root.
  // A standard public build has no key, no artwork, and no enabled desktop pet.
  const r=await fetch(asset+'model-config.json'+rev,{credentials:'same-origin'});
  if(!r.ok||!r.headers.get('content-type')?.startsWith('application/json'))return;
  const cfg=await r.json();
  if(!cfg||cfg.enabled===false||typeof cfg.model!=='string'||!cfg.model.startsWith(asset+'model/')||typeof cfg.idle!=='string')return;
  window.__qxpConfig=cfg;
  const shared='/shared/shared-ui/xiaohei/';
  const css=document.createElement('link');css.rel='stylesheet';css.href=shared+'site-pet.css'+rev;document.head.append(css);
  for(const f of ['mount.js','appearance.js','cursor-skins.js'])await script(shared+f+rev);
  for(const f of ['core05.js','pixi.js','csp-pixi.js','cubism4-debug.js']){
   try{await script(asset+f)}catch{break}
  }
  await script(shared+'runtime.js'+rev);
 })().catch(()=>{});
})();
