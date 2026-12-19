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
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    const auto = await page.evaluate(() => {
      ACT.settheme('跟随系统');
      return { theme: document.documentElement.dataset.theme };
    });
    assert.equal(auto.theme, 'dark', '系统暗色时跟随系统应为暗色');

    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(120);
    const light = await page.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(light, 'light', '系统切到亮色后应自动跟随');

    const manual = await page.evaluate(() => {
      ACT.settheme('暗色');
      return document.documentElement.dataset.theme;
    });
    assert.equal(manual, 'dark', '手动暗色应立即生效');

    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(120);
    const stillDark = await page.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(stillDark, 'dark', '手动主题不应被系统切换覆盖');

    const light2 = await page.evaluate(() => {
      ACT.settheme('亮色');
      return document.documentElement.dataset.theme;
    });
    assert.equal(light2, 'light', '手动亮色应立即生效');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
