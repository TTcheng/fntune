/* ctxkinds.test.mjs — 各类上下文菜单都能打开（需要 Chromium）
 * 症状：只有「更多」按钮那一种菜单被测过，用户 / 专辑 / 歌手 / 歌单这几种菜单
 *       从没进过测试 —— 其中「用户菜单」在实现里算歌手参数时对空对象取属性，
 *       整个菜单渲染抛错，点左下角头像毫无反应。
 * 判据：每种菜单都能打开、项数与文案正确、位置合理、且不产生任何页面异常。 */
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

/* 当前打开的菜单项文案 */
const menuItems = page => page.evaluate(() =>
  [...document.querySelectorAll('#win > .ctx .it')].map(n => n.textContent.trim()));

test('左下角用户菜单：点得开、项对、位置贴着头像上方', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    await page.click('.sb-user');
    await page.waitForSelector('#win > .ctx');
    assert.deepEqual(await menuItems(page), ['切换账号', '账号设置', '退出登录']);

    // 菜单应出现在头像上方（不是屏幕中央或默认坐标）
    const pos = await page.evaluate(() => {
      const m = document.querySelector('#win > .ctx').getBoundingClientRect();
      const u = document.querySelector('.sb-user').getBoundingClientRect();
      return { menuBottom: Math.round(m.bottom), userTop: Math.round(u.top), menuLeft: Math.round(m.left) };
    });
    assert.ok(pos.menuBottom <= pos.userTop + 2, `菜单应在头像上方：menuBottom=${pos.menuBottom} userTop=${pos.userTop}`);
    assert.ok(pos.menuLeft < 260, `菜单应靠左：menuLeft=${pos.menuLeft}`);

    // 再点一次收起
    await page.click('.sb-user');
    assert.equal(await page.evaluate(() => document.querySelector('#win > .ctx')), null, '再点应收起菜单');

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('专辑 / 歌手 / 歌单菜单：都能打开且项正确', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 专辑详情页的「更多」
    await page.evaluate(() => go('album', { id: 'a1' }));
    await page.click('.dt-btns [data-act="more"]');
    await page.waitForSelector('#win > .ctx');
    assert.deepEqual(await menuItems(page), ['播放全部', '加入播放列表', '收藏专辑', '添加到歌单…', '查看歌手', '专辑信息']);

    // 歌手：右键单元格
    await page.evaluate(() => go('artists'));
    await page.click('#content .cell[data-act="open-artist"]', { button: 'right' });
    await page.waitForSelector('#win > .ctx');
    assert.deepEqual(await menuItems(page), ['播放全部']);

    // 歌单：右键歌单格子
    await page.evaluate(() => go('playlists'));
    await page.click('#content .cell[data-act="open-playlist"]', { button: 'right' });
    await page.waitForSelector('#win > .ctx');
    assert.deepEqual(await menuItems(page), ['播放全部', '加入播放列表', '重命名', '删除歌单']);

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
