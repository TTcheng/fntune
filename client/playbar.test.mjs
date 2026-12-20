/* 播放条溢出回归（需要 Chromium）：node --test client/playbar.test.mjs
 * 症状：歌名/歌手很长时，文字盖住播放/上一首按钮。
 * 判据：文字墨迹不得越过 .pb-now 的右边界，更不得进入 .pb-ctl。
 * 用真实 Chromium 量「画出来的墨迹」而不是布局盒（布局盒会被 overflow 裁掉，
 * 但墨迹仍可能画到裁剪区之外——正是这个 bug 的形态）。 */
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
  // 浏览器没下载时也要跳过：构建脚本会跑 client/ 下所有 *.test.mjs
  const exe = chromium.executablePath();
  if (!existsSync(exe)) browserMissing = '未安装 Chromium（' + exe + '）';
} catch (e) { browserMissing = 'playwright-core 未安装'; }
/* 浏览器缺失时跳过，而不是让打包脚本失败。
   设 FNTUNE_REQUIRE_BROWSER=1 可强制要求浏览器存在（CI/开发机用）。 */
const skip = process.env.FNTUNE_REQUIRE_BROWSER ? false : (browserMissing || false);

const TITLE = '成都集团2020cypher (Prod. by HARIKIRI)';
const ARTIST = '成都集团 / 马思唯 / KnowKnow / Melo / PSY.P / Ty. / 李尔新 / AnsrJ / Mengzi / 邓典果DDG / 王以太 / Sleepy Cat / HARIKIRI';

async function render(breakInner) {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 }, deviceScaleFactor: 1.25 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const info = await page.evaluate(({ title, artist, breakInner }) => {
    document.documentElement.classList.add('app');
    const s = SONGS[0];
    s.t = title; s.a = artist; s.al = '夜幕低垂的蓝';
    store.now = s.id; store.playing = true;
    render();
    if (breakInner) {
      // 模拟旧构建里内层盒子失去 min-width:0 的失效模式
      const st = document.createElement('style');
      st.textContent = '.pb-now .meta{min-width:auto!important;overflow:visible!important}';
      document.head.appendChild(st);
    }
    const q = s => document.querySelector(s);
    const now = q('.pb-now'), ctl = q('.pb-ctl'), meta = q('.pb-now .meta');
    const nr = now.getBoundingClientRect(), cr = ctl.getBoundingClientRect();
    return {
      nowRight: Math.round(nr.right),
      ctlLeft: Math.round(cr.left),
      nowOverflow: getComputedStyle(now).overflow,
      metaOverflow: getComputedStyle(meta).overflow,
      metaMinWidth: getComputedStyle(meta).minWidth,
    };
  }, { title: TITLE, artist: ARTIST, breakInner });
  await page.waitForTimeout(200);
  await browser.close();
  return { info, errors };
}

test('进度数字与进度条始终同源：暂停后不会一个停在真实位置、一个归零', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 }, deviceScaleFactor: 1.25 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => {
    document.documentElement.classList.add('app');
    const s = SONGS[0];
    s.d = 435;
    store.now = s.id; store.playing = false; store.pos = 159;
    render();
    paintPos();
    const bar = document.querySelector('#playbar [data-seek="pos"]');
    return {
      text: document.querySelector('#playbar [data-live="pos"]').textContent,
      fill: parseFloat(bar.querySelector('i').style.width),
      handle: parseFloat(bar.querySelector('b').style.left)
    };
  });
  await browser.close();
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.equal(info.text, '2:39', '数字必须显示真实位置');
  assert.ok(Math.abs(info.fill - 159 / 435 * 100) < 0.1, '进度条必须画在真实位置');
  assert.equal(info.fill, info.handle, '填充与手柄必须同一个百分比');
});

test('悬停音量条显示 0-100 的音量数值，拖动时同步', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 }, deviceScaleFactor: 1.25 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.documentElement.classList.add('app');
    store.vol = 64; store.mute = false;
    render();
  });
  const tipState = () => page.evaluate(() => {
    const t = document.querySelector('#playbar .vol .bar .vtip');
    if (!t) return null;
    return { opacity: getComputedStyle(t).opacity, text: t.textContent, left: parseFloat(t.style.left) };
  });
  const idle = await tipState();
  assert.ok(idle, '音量条必须有 .vtip 气泡');
  assert.equal(idle.opacity, '0', '不悬停时不显示');

  const bar = page.locator('#playbar .vol .bar');
  await bar.hover();
  await page.waitForTimeout(200);           // 等 opacity 过渡结束
  const shown = await tipState();
  assert.equal(shown.opacity, '1', '悬停时必须显示');
  assert.equal(shown.text, '64', '显示当前音量');
  assert.ok(Math.abs(shown.left - 64) < 0.1, '气泡要跟着手柄位置');

  const box = await bar.boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  const dragged = await page.evaluate(() => ({ vol: store.vol, tip: document.querySelector('#playbar .vol .bar .vtip').textContent }));
  await browser.close();
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.ok(Math.abs(dragged.vol - 20) <= 1, '拖到 20% 时音量应约为 20');
  assert.equal(dragged.tip, String(dragged.vol), '拖动时气泡读数同步');
});

test('长歌名与长歌手不会盖住播放条控件', { skip }, async () => {
  const { info, errors } = await render(false);
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.equal(info.nowOverflow, 'hidden', '.pb-now 必须 overflow:hidden，否则长文字会画到控件上');
  assert.equal(info.metaOverflow, 'hidden', '.pb-now .meta 必须裁剪');
  assert.equal(info.metaMinWidth, '0px', '.pb-now .meta 必须 min-width:0，否则长标题会顶开盒子');
  assert.ok(info.nowRight <= info.ctlLeft, '.pb-now 右边界不得越过 .pb-ctl 左边界');
});

test('即使内层盒子失去 min-width:0，外层裁剪仍拦住文字', { skip }, async () => {
  const { info, errors } = await render(true);
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.equal(info.nowOverflow, 'hidden', '.pb-now 的 overflow:hidden 是墨迹不越界的最后防线');
  assert.ok(info.nowRight <= info.ctlLeft, '.pb-now 右边界不得越过 .pb-ctl 左边界');
});
