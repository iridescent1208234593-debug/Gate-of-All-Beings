
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const code=readFileSync(join(__dirname,'../../../packages/shared-ui/xiaohei/bootstrap.js'),'utf8');
async function run(response,{embedded=false}={}){
 const appended=[],requested=[];
 const window={};window.top=embedded?{}:window;
 const document={getElementById:()=>null,createElement:tag=>({tag}),head:{append(node){appended.push(node.href||node.src);node.onload?.()}}};
 vm.runInNewContext(code,{fetch:async(path,opts)=>{requested.push([path,opts.credentials]);return response},window,document});
 await new Promise(resolve=>setImmediate(resolve));
 return {appended,requested};
}
test('static public checkout requires neither assets nor a key',async()=>{
 const miss=await run({ok:false});
 assert.deepEqual(miss.appended,[]);
 assert.deepEqual(miss.requested,[['/__xiaohei/model-config.json','same-origin']]);
 for(const file of ['../../huiguan/__xiaohei/model-config.json','../public/__xiaohei/model-config.json']){
  const config=JSON.parse(readFileSync(join(__dirname,file),'utf8'));
  assert.deepEqual(config,{enabled:false});
  const off=await run({ok:true,headers:new Headers({'content-type':'application/json'}),json:async()=>config});
  assert.deepEqual(off.appended,[]);
 }
 const app=await run({ok:true,headers:new Headers({'content-type':'text/html'})});
 assert.deepEqual(app.appended,[]);
});
test('invalid or nonlocal configuration and embedded pages stay off',async()=>{
 const ext=await run({ok:true,headers:new Headers({'content-type':'application/json'}),json:async()=>({model:'https://example.invalid/foreign',idle:'Idle'})});
 assert.deepEqual(ext.appended,[]);
 const frame=await run({ok:false},{embedded:true});
 assert.deepEqual(frame.requested,[]);
});
test('authorized previews load scoped CSS then shared UI and approved local SDK',async()=>{
 const allow=await run({ok:true,headers:new Headers({'content-type':'application/json; charset=utf-8'}),json:async()=>({model:'/__xiaohei/model/allowed.model3.json',idle:'Idle'})});
 assert.deepEqual(allow.appended,[
 '/shared/shared-ui/xiaohei/site-pet.css','/shared/shared-ui/xiaohei/mount.js','/shared/shared-ui/xiaohei/appearance.js','/shared/shared-ui/xiaohei/cursor-skins.js',
 '/__xiaohei/core05.js','/__xiaohei/pixi.js','/__xiaohei/csp-pixi.js','/__xiaohei/cubism4-debug.js','/shared/shared-ui/xiaohei/runtime.js']);
});
