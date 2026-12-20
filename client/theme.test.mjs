/* theme.test.mjs — 「跟随系统」主题真的跟随 prefers-color-scheme（需要 Chromium）
 * 判据：选「跟随系统」后主题随系统切换；选暗色 / 亮色则不再受系统影响。 */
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

test('跟随系统：随 prefers-color-scheme 切换，手动主题不被系统覆盖', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    const auto = await page.evaluate(() => {
      ACT.settheme('auto');
      return { theme: document.documentElement.dataset.theme };
    });
    assert.equal(auto.theme, 'dark', '系统暗色时跟随系统应为暗色');

    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(120);
    const light = await page.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(light, 'light', '系统切到亮色后应自动跟随');

    const manual = await page.evaluate(() => {
      ACT.settheme('dark');
      return document.documentElement.dataset.theme;
    });
    assert.equal(manual, 'dark', '手动暗色应立即生效');

    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(120);
    const stillDark = await page.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(stillDark, 'dark', '手动主题不应被系统切换覆盖');

    const light2 = await page.evaluate(() => {
      ACT.settheme('light');
      return document.documentElement.dataset.theme;
    });
    assert.equal(light2, 'light', '手动亮色应立即生效');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('主题色：点击色块后高亮选中态跟着移动，而不是一直停在红色', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });

    const r = await page.evaluate(() => {
      document.documentElement.classList.add('app');
      store.route = 'settings'; store.set.tab = 'appearance'; render();
      const before = [...document.querySelectorAll('#content .swatch.on')].map(x => x.dataset.arg);
      const blue = [...document.querySelectorAll('#content .swatch')].find(x => x.dataset.arg === 'blue');
      if (blue) blue.click();
      return {
        before,
        accent: store.accent,
        ds: document.documentElement.dataset.accent,
        on: [...document.querySelectorAll('#content .swatch.on')].map(x => x.dataset.arg)
      };
    });
    assert.deepEqual(r.before, ['red'], '初始选中红色');
    assert.equal(r.accent, 'blue', '点击后 store.accent 应为 blue');
    assert.equal(r.ds, 'blue', '页面主题色应切到 blue');
    assert.deepEqual(r.on, ['blue'], '选中态应移动到蓝色，而不是仍停在红色');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
