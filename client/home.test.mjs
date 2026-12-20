/* home.test.mjs — 首页「最近添加」用真实入库数据（需要 Chromium）
 * 判据：卡片显示本周真实入库数；没有入库时间时回退为总专辑数 + 按入库时间，
 *       不再出现写死的「14 张专辑 · 本周」；下方列表展示最近入库的 6 张。 */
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

test('首页最近添加：显示本周真实入库数并展示最新 6 张', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    const r = await page.evaluate(() => {
      const now = Date.now();
      ALBUMS.length = 0;
      // 需在页面上下文里重建，函数通过字符串注入
      const day = 86400000;
      for (let i = 0; i < 10; i++) {
        ALBUMS.push({
          id: 'h' + i, t: '入库专辑 ' + i, a: '歌手', y: '2026', n: 8, fmt: 'FLAC', q: '',
          pal: PALS[0], coverId: null,
          addedAt: i < 3 ? now - (i + 1) * day : now - (30 + i) * day
        });
      }
      go('home');
      const card = document.querySelector('#content .entry[data-act="albums"] .d');
      const cells = [...document.querySelectorAll('#content .page > .grid .cell')];
      return {
        card: card ? card.textContent.trim() : '',
        count: cells.length,
        first: cells[0] ? cells[0].dataset.arg : ''
      };
    });
    assert.ok(r.card.includes('本周 3 张'), '卡片应显示本周 3 张，实际：' + r.card);
    assert.ok(r.card.includes('共 10 张'), '卡片应显示总数，实际：' + r.card);
    assert.equal(r.count, 6, '下方应展示最近 6 张');
    assert.equal(r.first, 'h0', '第一张应是最近入库的专辑');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('首页最近添加：没有入库时间时如实回退，不再写死 14 张', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => {
      document.documentElement.classList.add('app');
      ALBUMS.length = 0;
      for (let i = 0; i < 10; i++) {
        ALBUMS.push({ id: 'n' + i, t: '专辑 ' + i, a: '歌手', y: '2026', n: 8, fmt: 'FLAC', q: '', pal: PALS[0], coverId: null });
      }
      go('home');
    });
    const r = await page.evaluate(() => {
      const card = document.querySelector('#content .entry[data-act="albums"] .d');
      const cells = [...document.querySelectorAll('#content .page > .grid .cell')];
      return { card: card ? card.textContent.trim() : '', count: cells.length };
    });
    assert.ok(!r.card.includes('本周'), '没有入库时间时不应编造本周数量');
    assert.ok(r.card.includes('共 10 张专辑'), '应显示真实总数，实际：' + r.card);
    assert.equal(r.count, 6, '没有日期时仍展示前 6 张');
  } finally {
    await browser.close();
  }
});
