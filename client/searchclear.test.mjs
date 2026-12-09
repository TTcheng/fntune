/* searchclear.test.mjs — 搜索框一键清空（需要 Chromium）
 * 症状：标题栏搜索框只有图标 + 输入框 + Ctrl F 提示，没有清空按钮，
 *       想清空只能全选删除。
 * 判据：输入后出现「×」清空按钮；点一下输入框即清空，焦点回到输入框，按钮随之消失。 */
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

const CLEAR = '#titlebar .tb-search [data-act="searchclear"]';

test('搜索框：输入后出现一键清空按钮', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 有内容时才有清空按钮
    await page.click('#q');
    await page.keyboard.type('潮汐');
    await page.waitForFunction(() => store.search.q.includes('潮汐'));
    assert.ok(await page.$(CLEAR), '输入后应出现清空按钮');

    // 点一下：内容清空、焦点回到输入框、按钮消失
    await page.click(CLEAR);
    assert.equal(await page.evaluate(() => store.search.q), '', '应清空搜索词');
    assert.equal(await page.inputValue('#q'), '', '输入框内容应清空');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'q', '焦点应回到输入框');
    assert.equal(await page.$(CLEAR), null, '清空后按钮应消失');

    // 清空后搜索结果也一并清掉（不留上一次的残留）
    assert.equal(await page.evaluate(() => store.searchResult), null);

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
