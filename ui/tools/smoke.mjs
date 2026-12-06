// 交互冒烟测试：逐屏打开，收集报错，并抽查若干按钮是否真的改变了状态。
import { chromium } from 'playwright-core';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const base = pathToFileURL(resolve(root, 'prototype/index.html')).href;
const names = JSON.parse(process.argv[2] || '[]');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
let bad = 0;
for (const n of names.length ? names : ['01-home-dark']) {
  await page.goto(`${base}#${n}`, { waitUntil: 'load' });
  await page.waitForTimeout(200);
  const r = await page.evaluate(() => ({
    route: document.querySelector('#content .page h1')?.textContent || '',
    nav: document.querySelector('.nav.on')?.textContent.trim() || '',
    btns: document.querySelectorAll('#win [data-act]').length,
    dead: [...document.querySelectorAll('#win [data-act]')].filter(e => !e.dataset.act || e.dataset.act === 'undefined').length
  }));
  console.log(`${n.padEnd(20)} h1=${r.route} nav=${r.nav} acts=${r.btns} dead=${r.dead}`);
}
// 交互断言
await page.goto(`${base}#01-home-dark`, { waitUntil: 'load' });
const check = async (label, fn, arg) => {
  const before = await page.evaluate(() => JSON.stringify(store, (k, v) => v instanceof Set ? [...v] : v));
  await page.click(`[data-act="${fn}"]${arg ? `[data-arg="${arg}"]` : ''}`, { timeout: 2000 }).catch(e => { errors.push(`click ${fn} ${arg || ''}: ${e.message.split('\n')[0]}`); });
  await page.waitForTimeout(120);
  const after = await page.evaluate(() => JSON.stringify(store, (k, v) => v instanceof Set ? [...v] : v));
  console.log(`${after !== before ? 'CHANGED' : 'NOCHANGE'} ${fn} ${arg || ''}`);
  if (after === before) bad++;
};
await check('sidebar 音乐库', 'nav', 'library');
await check('播放/暂停', 'playtoggle');
await check('下一首', 'next');
await check('模式', 'mode', 'shuffle');
await check('收藏', 'fav', 's0');
await check('首页', 'nav', 'home');
await check('专辑卡片', 'open-album', 'a1');
await check('返回音乐库', 'nav', 'library');
await check('搜索', 'nav', 'search');
await page.fill('#q', '潮汐');
await page.waitForTimeout(150);
console.log('search rows =', await page.evaluate(() => document.querySelectorAll('#content .tbl tbody tr').length));
await page.goto(`${base}#12-settings`, { waitUntil: 'load' });
await check('设置 tab', 'settab', '播放');
await check('开关', 'toggle', 'loudness');
await page.goto(`${base}#00-design-system`, { waitUntil: 'load' });
await check('主题', 'theme');
await check('主题色', 'setaccent', 'blue');
await page.keyboard.press('Control+k');
await page.waitForTimeout(150);
console.log('palette open =', await page.evaluate(() => !!document.querySelector('#win .pal')));
await page.fill('#palq', '漫游');
await page.waitForTimeout(120);
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
console.log('after palette enter queue =', await page.evaluate(() => store.queue.length));
await browser.close();
if (errors.length) { console.error('错误：\n' + errors.join('\n')); bad++; }
console.log(bad ? `失败 ${bad}` : '冒烟通过');
process.exit(bad ? 1 : 0);
