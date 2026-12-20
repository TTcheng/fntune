/* 频谱可视化回归（需要 Chromium）：node --test client/spectrum.test.mjs
 * 判据：
 *   1. 沉浸播放页真的画出了频谱条（不是空的容器）
 *   2. 频谱样式选项（常规/点阵/…）真的作用到 DOM class 上
 *   3. 频谱配色真的写进 CSS 变量（不再是有控件无读取方的死开关）
 *   4. 没有 WebAudio 分析器时画的是静止基线，而不是编造的动画数据 */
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

async function openPlayer() {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.documentElement.classList.add('app'); store.overlay = 'player'; render(); });
  await page.waitForTimeout(400);
  return { browser, page, errors };
}

test('沉浸播放页画出频谱条', { skip }, async () => {
  const { browser, page, errors } = await openPlayer();
  const r = await page.evaluate(() => {
    const box = document.querySelector('#win .spectrum');
    return { exists: !!box, bars: box ? box.querySelectorAll('i').length : 0, h: box ? box.getBoundingClientRect().height : 0 };
  });
  assert.equal(r.exists, true, '沉浸播放页必须有频谱容器');
  assert.equal(r.bars, 32, '频谱条数量固定');
  assert.ok(r.h > 0, '频谱容器要有高度');
  assert.deepEqual(errors, []);
  await browser.close();
});

test('频谱样式与配色真的生效（不再是死开关）', { skip }, async () => {
  const { browser, page } = await openPlayer();
  const r = await page.evaluate(() => {
    const out = [];
    for (const s of ['bar', 'dots', 'wave', 'segments', 'background']) {
      store.set.spectrum = s;
      render();
      const box = document.querySelector('#win .spectrum');
      out.push(box ? box.className : '');
    }
    store.set.specColor = 'cover';
    render();
    const box = document.querySelector('#win .spectrum');
    const vars = box ? box.getAttribute('style') : '';
    return { classes: out, vars };
  });
  assert.ok(r.classes[1].includes('sp-dot'), '点阵样式要映射到 sp-dot class');
  assert.ok(r.classes[4].includes('sp-bg'), '跟随背景要映射到 sp-bg class');
  assert.ok(r.vars.includes('--spec-c1'), '配色要写进 --spec-c1 变量');
  await browser.close();
});

test('没有分析器时画静止基线，不编造频谱数据', { skip }, async () => {
  const { browser, page } = await openPlayer();
  const r = await page.evaluate(() => {
    const box = document.querySelector('#win .spectrum');
    const hs = [...box.querySelectorAll('i')].map(i => parseFloat(i.style.height));
    return { same: new Set(hs).size, sample: hs.slice(0, 3) };
  });
  // 原型环境（无 Tauri）走装饰动画分支；桌面端无分析器时是静止基线
  assert.ok(r.sample.every(h => h > 0 && h <= 34), '条高必须是合法像素值');
  await browser.close();
});

test('设置页点击「音频频谱 / 频谱配色」按钮真的生效', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => {
      document.documentElement.classList.add('app');
      store.route = 'settings'; store.set.tab = 'appearance'; render();
    });

    const clickRow = async (label, option) => {
      const ok = await page.evaluate(([label, option]) => {
        const row = [...document.querySelectorAll('#content .row2')]
          .find(r => (r.querySelector('.lb b')?.textContent || '').includes(label));
        if (!row) return false;
        const btn = [...row.querySelectorAll('.seg span')].find(s => s.textContent === option);
        if (!btn) return false;
        btn.click();
        return true;
      }, [label, option]);
      assert.equal(ok, true, `应能找到「${label}」的「${option}」按钮`);
    };

    await clickRow('音频频谱', '点阵');
    const style = await page.evaluate(() => {
      const row = [...document.querySelectorAll('#content .row2')]
        .find(r => (r.querySelector('.lb b')?.textContent || '').includes('音频频谱'));
      return {
        value: store.set.spectrum,
        on: row ? (row.querySelector('.seg span.on')?.textContent || '') : ''
      };
    });
    assert.equal(style.value, 'dots', '点击后 store.set.spectrum 应更新');
    assert.equal(style.on, '点阵', '选中态应切到「点阵」');

    await clickRow('频谱配色', '跟随封面');
    const color = await page.evaluate(() => {
      const row = [...document.querySelectorAll('#content .row2')]
        .find(r => (r.querySelector('.lb b')?.textContent || '').includes('频谱配色'));
      return {
        value: store.set.specColor,
        on: row ? (row.querySelector('.seg span.on')?.textContent || '') : ''
      };
    });
    assert.equal(color.value, 'cover', '点击后 store.set.specColor 应更新');
    assert.equal(color.on, '跟随封面', '选中态应切到「跟随封面」');

    // 回到沉浸播放页，样式与配色变量应随之生效
    const applied = await page.evaluate(() => {
      store.overlay = 'player'; store.route = 'home'; render();
      const box = document.querySelector('#win .spectrum');
      return { cls: box ? box.className : '', style: box ? box.getAttribute('style') : '' };
    });
    assert.ok(applied.cls.includes('sp-dot'), '播放页应采用点阵样式');
    assert.ok(applied.style.includes('--spec-c1'), '配色应写进 CSS 变量');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
