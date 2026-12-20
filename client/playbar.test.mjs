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

test('沉浸播放页进度条实时跟随播放位置', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const read = () => page.evaluate(() => {
    const bar = document.querySelector('#win > .overlay .imm [data-seek="pos"]');
    return {
      pos: document.querySelector('#win > .overlay .imm [data-live="pos"]').textContent,
      fill: parseFloat(bar.querySelector('i').style.width),
      handle: parseFloat(bar.querySelector('b').style.left),
      storePos: store.pos,
      dur: songById(store.now).d
    };
  });
  await page.evaluate(() => {
    document.documentElement.classList.add('app');
    const s = SONGS[0];
    s.d = 300;
    store.now = s.id; store.playing = true; store.pos = 10;
    store.overlay = 'player';
    render();
    paintPos();
  });
  const before = await read();
  await page.waitForTimeout(1300);
  const after = await read();
  await browser.close();
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.ok(after.pos !== before.pos, '沉浸页时间数字必须随时间更新');
  assert.ok(after.fill > before.fill, '沉浸页进度条填充必须随时间前进');
  assert.ok(Math.abs(after.fill - after.storePos / after.dur * 100) < 0.1, '进度条必须与当前位置同源');
  assert.equal(after.fill, after.handle, '填充与手柄必须同一个百分比');
});

test('点击播放条左下角封面或歌名进入沉浸播放页', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.documentElement.classList.add('app');
    store.now = SONGS[0].id; store.playing = false; store.overlay = null;
    render();
  });
  await page.locator('.pb-now .cover').click();
  const byCover = await page.evaluate(() => ({ overlay: store.overlay, hasImm: !!document.querySelector('#win > .overlay .imm') }));
  await page.keyboard.press('Escape');
  await page.locator('.pb-now .t').click();
  const byTitle = await page.evaluate(() => ({ overlay: store.overlay, hasImm: !!document.querySelector('#win > .overlay .imm') }));
  await browser.close();
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.deepEqual(byCover, { overlay: 'player', hasImm: true }, '点封面应进入沉浸播放页');
  assert.deepEqual(byTitle, { overlay: 'player', hasImm: true }, '点歌名应进入沉浸播放页');
});

test('播放条按钮悬停显示快捷键提示', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.documentElement.classList.add('app');
    store.now = SONGS[0].id; store.playing = true; store.overlay = null;
    render();
  });
  const keys = await page.evaluate(() => {
    const key = sel => { const el = document.querySelector(sel); return el ? el.dataset.key || '' : null; };
    return {
      play: key('#playbar [data-act="playtoggle"]'),
      prev: key('#playbar .pb-ctl [data-act="prev"]'),
      next: key('#playbar .pb-ctl [data-act="next"]'),
      fav: key('#playbar [data-act="fav"]'),
      cover: key('#playbar .pb-cover'),
      title: key('#playbar .meta'),
      lyrics: key('#playbar .pb-right [data-act="overlay"][data-arg="player"]'),
      queue: key('#playbar .pb-right [data-act="overlay"][data-arg="queue"]'),
      mute: key('#playbar [data-act="mute"]'),
    };
  });
  assert.deepEqual(keys, {
    play: 'Space', prev: '←', next: '→', fav: 'F', cover: '',
    title: '', lyrics: 'L', queue: 'Ctrl P', mute: 'M'
  }, '播放条按钮应标注对应快捷键');
  const noCoverTip = await page.evaluate(() => {
    const cover = document.querySelector('#playbar .pb-cover');
    const meta = document.querySelector('#playbar .pb-now .meta');
    return { cover: cover.hasAttribute('data-tip'), meta: meta.hasAttribute('data-tip') };
  });
  assert.deepEqual(noCoverTip, { cover: false, meta: false }, '左下角封面与歌名不应有悬停提示');

  await page.locator('#playbar .pb-now .cover').hover();
  await page.waitForTimeout(200);
  const coverTipHidden = await page.evaluate(() => !document.querySelector('.kbd-tip.on'));
  assert.equal(coverTipHidden, true, '悬停封面不应弹出提示');

  await page.locator('#playbar [data-act="playtoggle"]').hover();
  await page.waitForTimeout(200);
  const playTip = await page.evaluate(() => {
    const t = document.querySelector('.kbd-tip.on');
    return t ? { text: t.textContent, key: (t.querySelector('kbd') || {}).textContent || '' } : null;
  });
  assert.ok(playTip, '悬停播放按钮应出现提示');
  assert.equal(playTip.key, 'Space');
  assert.ok(playTip.text.includes('暂停'));

  await page.mouse.move(5, 5);
  await page.waitForTimeout(200);
  const hidden = await page.evaluate(() => !document.querySelector('.kbd-tip.on'));
  await browser.close();
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.equal(hidden, true, '鼠标移开后提示应隐藏');
});

test('点击播放列表侧边栏以外区域自动隐藏', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.documentElement.classList.add('app');
    store.now = SONGS[0].id; store.playing = true; store.overlay = null;
    render();
  });
  await page.locator('#playbar .pb-right [data-act="overlay"][data-arg="queue"]').click();
  const opened = await page.evaluate(() => ({ overlay: store.overlay, hasDrawer: !!document.querySelector('#win > .overlay .drawer') }));
  assert.deepEqual(opened, { overlay: 'queue', hasDrawer: true }, '点击播放列表按钮应打开侧边栏');

  // 点侧边栏内部空白（标题文字）不应收起
  await page.locator('.drawer .dw-head h3').click();
  const inside = await page.evaluate(() => ({ overlay: store.overlay, hasDrawer: !!document.querySelector('#win > .overlay .drawer') }));
  assert.deepEqual(inside, { overlay: 'queue', hasDrawer: true }, '点击侧边栏内部不应关闭');

  // 点侧边栏以外区域应收起
  await page.mouse.click(300, 300);
  const afterOutside = await page.evaluate(() => ({ overlay: store.overlay, hasDrawer: !!document.querySelector('#win > .overlay .drawer') }));
  await browser.close();
  assert.deepEqual(errors, [], '页面不应有异常');
  assert.deepEqual(afterOutside, { overlay: null, hasDrawer: false }, '点击侧边栏以外区域应自动隐藏侧边栏');
});
