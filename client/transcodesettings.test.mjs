/* 转码配置项移除回归（需要 Chromium）：node --test client/transcodesettings.test.mjs
 * 判据：设置页不再出现「播放音质 / 转码格式 / 网络切换」，服务器设置不再出现「转码上限」，
 *       顶栏不再显示无效的音质胶囊；均衡器与响度均衡等真实控件不受影响。 */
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

test('设置页与服务器设置不再暴露转码 / 音质配置', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => {
      document.documentElement.classList.add('app');
      store.route = 'settings';
      store.set.tab = 'playback';
      render();
    });

    const play = await page.evaluate(() => ({
      text: document.querySelector('#content').textContent,
      quality: document.querySelectorAll('[data-act="setopt:quality"], [data-act="setopt:trans"], [data-act="setopt:cache"]').length,
      bitrate: document.querySelectorAll('[data-act="setopt:bitrate"]').length,
      pill: document.querySelectorAll('#titlebar .pill[title="播放音质"]').length,
      eq: !!document.querySelector('[data-act="toggle"][data-arg="eq"]'),
      loudness: !!document.querySelector('[data-act="toggle"][data-arg="loudness"]'),
      fields: ['quality', 'trans', 'bitrate', 'cache'].filter(k => k in store.set)
    }));
    for (const label of ['播放音质', '转码格式', '网络切换']) {
      assert.ok(!play.text.includes(label), '播放设置不应再有「' + label + '」');
    }
    assert.equal(play.quality, 0, '不应留下音质 / 转码 / 网络切换控件');
    assert.equal(play.bitrate, 0, '播放页不应有转码码率控件');
    assert.equal(play.pill, 0, '顶栏不应再显示音质胶囊');
    assert.equal(play.eq, true, '均衡器开关应保留');
    assert.equal(play.loudness, true, '响度均衡开关应保留');
    assert.deepEqual(play.fields, [], '转码相关设置字段应一并移除');

    const srv = await page.evaluate(() => {
      go('srvset');
      return { text: document.querySelector('#content').textContent };
    });
    assert.ok(!srv.text.includes('服务器端转码'), '服务器设置不应再有转码说明');
    assert.ok(!srv.text.includes('上限'), '服务器设置不应再有转码上限');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
