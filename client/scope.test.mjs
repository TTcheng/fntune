/* scope.test.mjs — 纯播放器边界（需要 Chromium）
 * 判据：歌词翻译开关/渲染已移除；用户管理页与入口已移除；服务器页改为只读「服务器信息」。 */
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

async function openPage() {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.evaluate(() => document.documentElement.classList.add('app'));
  return { browser, page, errors };
}

test('歌词翻译已移除：设置与播放页都不再有翻译开关/译文行', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const r = await page.evaluate(() => {
      store.route = 'settings'; store.set.tab = 'lyrics'; render();
      const settingsText = document.querySelector('#content').textContent;
      store.overlay = 'player'; store.route = 'home'; render();
      const ov = document.querySelector('#win > .overlay');
      return {
        settingsText,
        settingsToggle: document.querySelectorAll('[data-act="toggle"][data-arg="lrcTr"]').length,
        playerToggle: ov ? ov.querySelectorAll('[data-arg="lrcTr"]').length : 0,
        transLines: ov ? ov.querySelectorAll('.lyrics p.tr').length : 0,
        field: 'lrcTr' in store.set,
        transData: 'trans' in store.lyrics
      };
    });
    assert.ok(!r.settingsText.includes('显示翻译'), '歌词设置不应再有显示翻译');
    assert.equal(r.settingsToggle, 0);
    assert.equal(r.playerToggle, 0, '播放页不应再留翻译按钮');
    assert.equal(r.transLines, 0, '歌词区不应再渲染译文行');
    assert.equal(r.field, false, 'lrcTr 字段应移除');
    assert.equal(r.transData, false, '歌词数据结构不再保留译文');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('用户管理已移除，服务器页为只读「服务器信息」', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const r = await page.evaluate(() => {
      const side = document.querySelector('#sidebar').textContent;
      go('srvset');
      const c = document.querySelector('#content');
      return {
        side,
        h1: (c.querySelector('h1') || {}).textContent || '',
        text: c.textContent,
        inputs: c.querySelectorAll('input, textarea, select').length,
        saveish: [...c.querySelectorAll('.btn')].map(b => b.textContent.trim())
      };
    });
    assert.ok(!r.side.includes('用户管理'), '侧栏不应再有用户管理');
    assert.ok(!r.side.includes('服务器设置'), '不再叫服务器设置');
    assert.ok(r.side.includes('服务器信息'));
    assert.equal(r.h1, '服务器信息');
    assert.equal(r.inputs, 0, '服务器页不应有任何可写输入');
    assert.ok(!r.text.includes('保存') && !r.text.includes('删除'), '服务器页不应提供写配置');
    assert.deepEqual(r.saveish, ['重新连接'], '只保留只读的重新连接操作');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
