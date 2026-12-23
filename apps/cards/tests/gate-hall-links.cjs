/* Local browser verification against the built Gate, real Shell and map. No external requests. */
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {chromium, devices} = require('playwright');
const root = path.resolve(__dirname, '../../..');
const modules = process.env.MODULES_DIR || (process.env.IRIDESCENTLY_ENVIRONMENT === 'test' &&
  process.env.IRIDESCENTLY_STORAGE_ROOT && path.join(process.env.IRIDESCENTLY_STORAGE_ROOT, 'test/releases/candidate/modules'));
assert(modules, 'Build modules first in temporary test storage.');
const origin = 'http://127.0.0.1:8976';
const account = {logged_in:true, kind:'local', user_id:'gate-test', nickname:'归林'};
const identity = {schema_version:1, id:'main', display_name:account.nickname, species_name:'测试灵体', avatar_frame_id:'default'};

async function intercept(route) {
  const url = new URL(route.request().url());
  const name = url.pathname;
  if (url.origin !== origin) {
    if (route.request().isNavigationRequest() && ['zszm.localhost','zszm.iridescently.xyz'].includes(url.hostname) && name === '/') {
      return route.fulfill({status:302,headers:{location:origin+'/#home'}});
    }
    return route.abort();
  }
  if (['/api/user','/api/sso-user'].includes(name)) return route.fulfill({json:account});
  if (name === '/api/gate/identity') return route.fulfill({json:{logged_in:true,owner:{kind:account.kind,user_id:account.user_id},identity,identities:[identity]}});
  if (name.endsWith('/api/card-balance')) return route.fulfill({json:{revision:0, updatedAt:null, overrides:{}, editable:false}});
  if (name.startsWith('/api/') || name.endsWith('/api/update-feedback')) return route.fulfill({json:{}});
  let file;
  if (name.startsWith('/app/shell/')) file = path.join(root,'apps/shell/index.html');
  else if (name === '/app/portal.json') file = path.join(root,'apps/shell/portal.json');
  else if (name.startsWith('/app/modules/')) file = path.join(modules,name.slice('/app/modules/'.length));
  else if (name.startsWith('/shared/')) file = path.join(root,'packages',name.slice(8));
  else if (name.startsWith('/avatar-cropper.') || name.startsWith('/design-system/')) file = path.join(root,'apps/huiguan',name);
  else if (name.startsWith('/assets/')) file = path.join(root,'apps/www',name);
  else file = path.join(modules,'cards',name);
  if (name.endsWith('/')) file = path.join(file,'index.html');
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({path:file});
  return route.fulfill({status:404});
}

async function check(browser, device) {
  const context = await browser.newContext({serviceWorkers:'block',locale:'zh-CN',
    ...(device === 'desktop' ? {viewport:{width:1376,height:845}} : devices[device])});
  await context.route('**/*', intercept);
  await context.addInitScript(() => {
    sessionStorage.setItem('zszm.enteredThisTab','1');
    sessionStorage.setItem('zszm.orientation','portrait');
    localStorage.setItem('zszm:install-reminder:v2','seen');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(20000);
  await page.goto(origin+'/#home');
  const hall = device === 'desktop' ? page : page.frameLocator('[data-gate-viewport]');
  const nav = hall.getByRole('navigation',{name:'门庭快捷入口'});
  const map = nav.getByRole('link',{name:'罗小黑世界地图'});
  const install = nav.getByRole('button',{name:device === 'desktop' ? '安装为应用' : '添加到手机桌面'});
  await map.waitFor();
  await install.waitFor();
  await install.evaluate(() => document.fonts.ready);
  if (process.env.PWA_SCREENSHOT_DIR) {
    fs.mkdirSync(process.env.PWA_SCREENSHOT_DIR,{recursive:true});
    await page.screenshot({scale:'css', path:path.join(process.env.PWA_SCREENSHOT_DIR,device+'-hall.png')});
  }
  for (const item of [map,install]) {
    assert(await item.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.height>=44 && r.left>=0 && r.top>=0 && r.bottom<=innerHeight && r.right<=innerWidth &&
          el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'unobscured in the hall at '+device);
  }
  // Simulate the browser-owned event on the top window. Its prompt should run
  // once and stay inside the user's first tap, even through the phone iframe.
  if (device === 'Pixel 7') await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', {cancelable:true});
    window.prompts = [];
    event.prompt = async () => window.prompts.push(navigator.userActivation.isActive);
    event.userChoice = Promise.resolve({outcome:'dismissed'});
    window.dispatchEvent(event);
  });
  if (device === 'desktop') await install.click(); else await install.tap();
  const platform = device === 'desktop' ? 'desktop' : device.startsWith('iPhone') ? 'ios' : 'android';
  await hall.locator('.gate-install-dialog[open] #install-' + platform).waitFor();
  if (device === 'Pixel 7') assert.deepEqual(await page.evaluate(() => window.prompts), [true]);
  if (process.env.PWA_SCREENSHOT_DIR) {
    await page.screenshot({scale:'css', path:path.join(process.env.PWA_SCREENSHOT_DIR,device+'-after.png')});
  }
  await hall.getByRole('button',{name:'关闭添加到桌面窗口'}).click();
  const gameNav=hall.getByRole('navigation',{name:'游戏导航'});
  await gameNav.getByRole('button',{name:'会馆日常',exact:true}).click();
  await nav.waitFor({state:'detached'});
  await gameNav.getByRole('button',{name:'门庭',exact:true}).click();
  await map.waitFor();
  assert.equal(await nav.count(),1);
  if (device === 'desktop') await map.click(); else await map.tap();
  await page.waitForURL(origin+'/app/shell/m/world-map');
  await page.frameLocator('iframe[src*="world-map"]').locator('#node-rail button').first().waitFor();
  await page.locator('#iridescently-shell-return').click();
  await map.waitFor();
  assert.equal(await nav.count(),1);
  assert.deepEqual(errors,[]);
  console.log('PASS',device,'hall, installation guide, remount, map and return');
  await context.close();
}
(async () => {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE});
  try {
    for (const device of ['iPhone SE','iPhone SE landscape','desktop','Pixel 7','iPhone 13','Pixel 7 landscape']) await check(browser,device);
  } finally {await browser.close();}
})().catch(error=>{console.error(error); process.exitCode=1;});
