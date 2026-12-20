/* searchclear.test.mjs — 搜索框（一键清空 + 光标不跑回行首）（需要 Chromium）
 * 症状一：标题栏搜索框只有图标 + 输入框 + Ctrl F 提示，没有清空按钮，
 *         想清空只能全选删除。
 * 症状二：打字停顿下来（防抖搜索回填结果 → 整块重绘 → 输入框被换掉），
 *         光标会自己跑到行首。
 * 判据：输入后出现「×」清空按钮；点一下输入框即清空，焦点回到输入框；
 *       重绘之后光标仍在原来的位置。 */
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
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 有内容时才有清空按钮（按钮常驻 DOM，靠 .hide 显隐，所以要看可见性而不是存在性）
    await page.click('#q');
    await page.keyboard.type('潮汐');
    await page.waitForFunction(() => store.search.q.includes('潮汐'));
    assert.equal(await page.isVisible(CLEAR), true, '输入后应出现清空按钮');

    // 点一下：内容清空、焦点回到输入框、按钮消失
    await page.click(CLEAR);
    assert.equal(await page.evaluate(() => store.search.q), '', '应清空搜索词');
    assert.equal(await page.inputValue('#q'), '', '输入框内容应清空');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'q', '焦点应回到输入框');
    assert.equal(await page.isVisible(CLEAR), false, '清空后按钮应消失');

    // 清空后搜索结果也一并清掉（不留上一次的残留）
    assert.equal(await page.evaluate(() => store.searchResult), null);

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('搜索框：打字停顿后光标不跑回行首', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 打完字，光标在末尾
    await page.click('#q');
    await page.keyboard.type('潮汐');
    await page.waitForFunction(() => store.search.q.includes('潮汐'));
    const typed = await page.evaluate(() => ({ len: document.activeElement.value.length, sel: document.activeElement.selectionStart }));
    assert.equal(typed.sel, typed.len, '打字后光标应在末尾');

    // 停顿 → 防抖搜索回来 → 整块重绘，输入框被换掉 → 光标不能跑回行首
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => {
      const a = document.activeElement;
      return { id: a && a.id, sel: a && a.selectionStart, len: a && a.value.length };
    });
    assert.equal(after.id, 'q', '焦点应仍在输入框');
    assert.equal(after.sel, after.len, `光标应仍在末尾（实际 ${after.sel}/${after.len}）`);

    // 在中间插入：光标位置要保住，不能被重绘弹回行首或末尾
    await page.evaluate(() => { const q = document.querySelector('#q'); q.focus(); q.setSelectionRange(2, 2); });
    await page.keyboard.type('X');
    const mid = await page.evaluate(() => ({ v: document.activeElement.value, sel: document.activeElement.selectionStart }));
    assert.ok(mid.v.includes('X'), '字符应插在光标处：' + mid.v);
    await page.waitForTimeout(900);
    const midAfter = await page.evaluate(() => {
      const a = document.activeElement;
      return { v: a.value, sel: a.selectionStart };
    });
    assert.equal(midAfter.v, mid.v, '重绘不应改动输入内容');
    assert.equal(midAfter.sel, mid.sel, `重绘后光标位置应保持（实际 ${midAfter.sel}，期望 ${mid.sel}）`);

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
