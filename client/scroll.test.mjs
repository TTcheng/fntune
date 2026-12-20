/* 滚动区域回归（需要 Chromium）：node --test client/scroll.test.mjs
 * 症状：除首页外的列表页整页滚动，标题和筛选会一起滚走。
 * 判据：列表页页头固定，鼠标滚轮只滚动条目区；首页仍保持整页滚动。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

const dir = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(dir, '../ui/tools/'));
let chromium = null;
let browserMissing = null;
try {
  ({ chromium } = require('playwright-core'));
  const exe = chromium.executablePath();
  if (!existsSync(exe)) browserMissing = '未安装 Chromium（' + exe + '）';
} catch (e) { browserMissing = 'playwright-core 未安装'; }
const skip = process.env.FNTUNE_REQUIRE_BROWSER ? false : (browserMissing || false);

test('列表页页头固定，只有条目区滚动', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 首页保持整页滚动（内容撑高后滚 .page）
    const home = await page.evaluate(() => {
      go('home');
      const p = document.querySelector('#content .page');
      p.insertAdjacentHTML('beforeend', '<div style="height:1200px"></div>');
      p.scrollTop = 200;
      return { scrollTop: p.scrollTop, split: p.classList.contains('split') };
    });
    assert.equal(home.split, false, '首页不应改成条目区滚动');
    assert.ok(home.scrollTop > 0, '首页仍应整页滚动');

    // 表头：未滚动透明；滚动后半透明吸顶，既不是实心黑底，也不会滚走
    const thBox = await page.evaluate(() => {
      go('library');
      const th = document.querySelector('#content .tbl th');
      const b = document.querySelector('#content .pbody');
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 100), bg: getComputedStyle(th).backgroundColor };
    });
    assert.equal(thBox.bg, 'rgba(0, 0, 0, 0)', '未滚动时表头应和原型一样透明');
    await page.mouse.move(thBox.x, thBox.y);
    await page.mouse.wheel(0, 300);
    await page.waitForFunction(() => document.querySelector('#content .pbody')?.scrollTop > 0);
    const thAfter = await page.evaluate(() => {
      const th = document.querySelector('#content .tbl th');
      const b = document.querySelector('#content .pbody').getBoundingClientRect();
      return { bg: getComputedStyle(th).backgroundColor, bf: getComputedStyle(th).backdropFilter, top: Math.round(th.getBoundingClientRect().top), bodyTop: Math.round(b.top) };
    });
    assert.equal(thAfter.top, thAfter.bodyTop, '表头应吸在条目区顶部');
    const rgba = thAfter.bg.replace(/[^0-9.]+/g, ' ').trim().split(/\s+/).map(Number);
    const alpha = rgba.length === 4 ? rgba[3] : 1;
    assert.ok(alpha > 0 && alpha < 1, '滚动时表头应半透明，不能是实心黑底');
    assert.notEqual(thAfter.bf, 'none', '滚动时表头应使用磨砂玻璃');

    // 滚动重算虚拟窗口时只换表格，不整页重绘
    const before = await page.evaluate(() => {
      window.__pageRef = document.querySelector('#content .page');
      const b = document.querySelector('#content .pbody');
      b.scrollTop += 900;
      return b.scrollTop;
    });
    await page.waitForTimeout(250);
    const after = await page.evaluate(() => {
      const p = document.querySelector('#content .page');
      const b = p.querySelector('.pbody');
      const th = p.querySelector('.tbl th');
      return {
        samePage: window.__pageRef === p,
        rows: p.querySelectorAll('.tbl tbody tr[data-song]').length,
        scrollTop: Math.round(b.scrollTop),
        thTop: th ? Math.round(th.getBoundingClientRect().top) : null,
        bodyTop: Math.round(b.getBoundingClientRect().top),
      };
    });
    assert.ok(before > 0, '页面应已滚动');
    assert.equal(after.samePage, true, '滚动时不应整页重绘');
    assert.ok(after.rows > 0, '滚动后仍应有渲染的曲目行');
    assert.equal(after.thTop, after.bodyTop, '重算窗口后表头仍应吸顶');
    const win = await page.evaluate(() => {
      const p = document.querySelector('#content .page');
      const b = p.querySelector('.pbody');
      const nums = [...p.querySelectorAll('.tbl tbody tr[data-song]')]
        .map(r => parseInt(r.querySelector('td').textContent, 10)).filter(n => !isNaN(n));
      return {
        first: nums[0],
        last: nums[nums.length - 1],
        visibleFirst: Math.floor(b.scrollTop / 44) + 1,
        visibleLast: Math.min(allSongs().length, Math.ceil((b.scrollTop + b.clientHeight) / 44)),
        gaps: nums.slice(1).filter((n, i) => n !== nums[i] + 1).length,
      };
    });
    assert.ok(win.first <= win.visibleFirst, '虚拟窗口应覆盖可视区起始行');
    assert.ok(win.last >= win.visibleLast, '虚拟窗口应覆盖可视区结束行');
    assert.equal(win.gaps, 0, '虚拟窗口的行号应连续');

    for (const route of ['library', 'albums', 'artists', 'genres', 'settings', 'srvset']) {
      const box = await page.evaluate(route => {
        go(route);
        const p = document.querySelector('#content .page');
        const sc = p.querySelector('.pbody:not(.sub)') || p.querySelector('.set .pane');
        if (sc.scrollHeight <= sc.clientHeight + 1) sc.insertAdjacentHTML('beforeend', '<div style="height:1200px"></div>');
        const head = p.querySelector('.page-head, .dt-head, .art-row');
        const r = sc.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(100, r.height / 2)), headTop: Math.round(head.getBoundingClientRect().top) };
      }, route);
      await page.mouse.move(box.x, box.y);
      await page.mouse.wheel(0, 300);
      await page.waitForFunction(route => {
        const p = document.querySelector('#content .page');
        const sc = p.querySelector('.pbody:not(.sub)') || p.querySelector('.set .pane');
        return sc.scrollTop > 0;
      }, route, { timeout: 3000 });
      const r = await page.evaluate(route => {
        const p = document.querySelector('#content .page');
        const sc = p.querySelector('.pbody:not(.sub)') || p.querySelector('.set .pane');
        const head = p.querySelector('.page-head, .dt-head, .art-row');
        return {
          route,
          split: p.classList.contains('split'),
          pageTop: p.scrollTop,
          scrollTop: Math.round(sc.scrollTop),
          headMoved: Math.round(head.getBoundingClientRect().top),
        };
      }, route);
      assert.equal(r.split, true, r.route + ' 应为固定页头布局');
      assert.equal(r.pageTop, 0, r.route + ' 整页不应滚动');
      assert.ok(r.scrollTop > 0, r.route + ' 条目区应能滚动');
      assert.equal(r.headMoved, box.headTop, r.route + ' 页头不应跟着滚动');
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
