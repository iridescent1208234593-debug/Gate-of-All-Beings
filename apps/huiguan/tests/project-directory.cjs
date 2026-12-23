// Serve the real project page, nav and domain map. No network or account required.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../../..');
const repo = 'https://github.com/iridescent1208234593-debug/Gate-of-All-Beings';
const host = 'https://huiguan.iridescently.cn';
const files = new Map([
  ['/shared/site-domains/index.js', 'packages/site-domains/index.js'],
  ['/shared/shared-ui/site-nav.js', 'packages/shared-ui/site-nav.js'],
  ...['project.html','project.css','project.js']
    .map(name => ['/' + name, 'apps/huiguan/' + name]),
]);

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  try {
    const html = fs.readFileSync(path.join(root, 'apps/huiguan/index.html'),'utf8');
    assert.doesNotMatch(html.split('id="archiveRoom"')[1].split('class="archive-door-grid"')[0], /href="\/map\/"/);
    for (const width of [320,390,768,900,1440]) {
      const page = await browser.newPage({viewport:{width,height:780}});
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const pathname = new URL(route.request().url()).pathname;
        if (files.has(pathname)) return route.fulfill({path:path.join(root,files.get(pathname))});
        if (pathname === '/api/project/github') {
          if (width === 320) return route.abort();
          return route.fulfill({json:{stargazers_count:width === 390 ? 0 : 42, forks_count:7}});
        }
        if (pathname === '/api/user') return route.fulfill({json:{logged_in:false}});
        return route.fulfill({status:204,body:''});
      });
      await page.goto(host + '/project.html');
      const button = page.locator('#qc-nav .qc-right a.qc-repo');
      const expected = width === 320 ? '★' : width === 390 ? '★ 0' : '★ 42';
      await button.locator('.repo-stars').getByText(expected,{exact:true}).waitFor();
      assert.equal(await button.getAttribute('href'),repo);
      assert.equal(await page.locator('#project-lab-link').getAttribute('href'),'https://pc-lab.iridescently.cn/');
      const badge = await button.boundingBox();
      assert(badge && badge.x > width / 3 && badge.y < 48 && badge.width < 110);
      const menu = page.locator('#qc-nav .qc-more > summary');
      await menu.focus();
      await page.keyboard.press('Enter');
      const links = page.locator('.qc-directory a');
      assert.deepEqual(await links.evaluateAll(nodes => nodes.map(n => n.href)), [
        host + '/map/', 'https://zszm.iridescently.cn/install.html'
      ]);
      for (const link of await links.all()) {
        const rect = await link.boundingBox();
        assert(rect && rect.x >= 0 && rect.x + rect.width <= width && rect.y >= 0 && rect.y < 350, 'directory link clipped at ' + width);
      }
      assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await page.keyboard.press('Escape');
      assert(await menu.evaluate(node => document.activeElement===node && !node.parentNode.open));
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS',width,expected);
    }
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
