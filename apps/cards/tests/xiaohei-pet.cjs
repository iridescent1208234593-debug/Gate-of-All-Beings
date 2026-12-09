const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const repo = path.resolve(__dirname, '../../..');
const dist = path.join(repo, 'apps/cards/dist');
const aliases = {
  '/shared/site-domains/index.js': path.join(repo, 'packages/site-domains/index.js'),
  '/design-system/design-system.css': path.join(repo, 'apps/huiguan/design-system/design-system.css'),
};
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(url.pathname === '/api/card-balance' ? {revision:0,overrides:{},editable:false} : {logged_in:false, ok:true}));
  }
  const file = aliases[url.pathname] || path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  if ((!aliases[url.pathname] && !file.startsWith(dist + path.sep)) || !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) {
    res.writeHead(404); return res.end();
  }
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
async function imageReady(scope, expected) {
  await scope.locator('img').evaluate(async (image, expected) => {
    await image.decode();
    if (!(image.src.includes(expected) || (expected === 'still' && image.src.startsWith('data:image/webp;'))) || image.naturalWidth !== 288) throw Error('incorrect image: ' + image.src);
  }, expected);
}
async function photo(page, name) {
  if (process.env.PET_SCREENSHOTS) await page.screenshot({path:path.join(process.env.PET_SCREENSHOTS,name+'.png')});
}
async function main() {
  let browser;
  try {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const address = 'http://127.0.0.1:'+server.address().port+'/#home';
    browser = await chromium.launch({headless:true, ...(process.env.PET_BROWSER_CHANNEL ? {channel:process.env.PET_BROWSER_CHANNEL} : {})});
    for (const [name, options] of [
      ['desktop',{viewport:{width:1365,height:820}}],
      ['mobile',{...devices['iPhone 13'],reducedMotion:'reduce'}],
    ]) {
      const context = await browser.newContext(options);
      await context.addInitScript(() => {
        sessionStorage.setItem('zszm.enteredThisTab','1');
        sessionStorage.setItem('zszm.orientation','portrait');
        sessionStorage.setItem('zszm.gateIdentity.v1',JSON.stringify({
          schema_version:1,id:'xiaohei-qa',display_name:'桌宠验收',species_name:'旅人',avatar_frame_id:'paper',
        }));
      });
      const page = await context.newPage();
      await page.goto(address);
      const app = name==='mobile' ? page.frameLocator('iframe[data-gate-viewport]') : page;
      const pet=app.getByRole('complementary',{name:'小黑桌宠'});
      await pet.waitFor({timeout:35000});
      if (name==='mobile') await app.getByRole('button',{name:'切换横屏'}).waitFor();
      const bounds=await pet.boundingBox();
      assert.ok(bounds.x>0 && bounds.x+bounds.width<=options.viewport.width);
      assert.ok(bounds.y>0 && bounds.y+bounds.height<=options.viewport.height);
      assert.equal(await pet.getByRole('link',{name:'桌宠：奕潞'}).getAttribute('href'),'https://xhslink.com/o/2UamnJ5amFu');
      assert.equal(await pet.getByRole('link',{name:'原演示'}).getAttribute('href'),'https://xhslink.com/o/8jb2HpZ9Ddd');
      await imageReady(pet,name==='mobile' ? 'still' : 'idle');
      await photo(page,name);
      if (name==='desktop') {
        await pet.getByRole('button',{name:'和小黑打招呼'}).click();
        await imageReady(pet,'surprised');
        await pet.locator('img[src*="idle"]').waitFor({timeout:6000});
        await pet.getByRole('button',{name:'静止'}).click();
        await imageReady(pet,'still');
        await pet.getByRole('button',{name:'播放'}).click();
        await imageReady(pet,'idle');
        await pet.getByRole('button',{name:'收起'}).click();
        assert.equal(await pet.locator('img').count(),0);
        assert.ok(await pet.getByRole('link',{name:'桌宠：奕潞'}).isVisible());
        await pet.getByRole('button',{name:'叫出小黑'}).click();
        await imageReady(pet,'idle');
        const settings=app.getByRole('button',{name:'设置',exact:true});
        await settings.click();
        assert.equal(await pet.count(),0);
        await page.keyboard.press('Escape');
        await pet.waitFor();
        await app.getByRole('navigation',{name:'游戏导航'}).getByRole('button',{name:'灵卡图鉴'}).click();
        assert.equal(await pet.count(),0);
      }
      await context.close();
    }
    console.log('XIAOHEI_BROWSER: desktop idle/reaction/pause/collapse, mobile reduced motion, credits and route isolation passed');
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error => {console.error(error); process.exitCode=1;});
