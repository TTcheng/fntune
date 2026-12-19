/* p1.test.mjs — P1 清理回归（需要 Chromium）
 * 判据：液态玻璃 / 高级动画开关真正改变渲染；首页显示真实加载时间（不再写死 09:12）；
 *       搜索历史能写入设置并恢复；界面语言保留但明确标注「即将支持」且不可交互。 */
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.evaluate(() => document.documentElement.classList.add('app'));
  return { browser, page, errors };
}

test('液态玻璃 / 高级动画：开关真正改变渲染', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const on = await page.evaluate(() => {
      go('home');
      const sb = getComputedStyle(document.querySelector('.sidebar'));
      const cover = getComputedStyle(document.querySelector('#content .grid .cell .cover'));
      return {
        glassAttr: document.documentElement.dataset.glass,
        animAttr: document.documentElement.dataset.anim,
        blur: sb.backdropFilter || sb.webkitBackdropFilter,
        trans: cover.transitionDuration
      };
    });
    assert.equal(on.glassAttr, 'on');
    assert.equal(on.animAttr, 'on');
    assert.notEqual(on.blur, 'none', '开启液态玻璃时侧栏应有背景模糊');
    assert.notEqual(on.trans, '0s', '开启高级动画时封面应有过渡');

    const off = await page.evaluate(() => {
      dispatch('toggle', 'glass');
      dispatch('toggle', 'anim');
      const sb = getComputedStyle(document.querySelector('.sidebar'));
      const cover = getComputedStyle(document.querySelector('#content .grid .cell .cover'));
      return {
        glassAttr: document.documentElement.dataset.glass,
        animAttr: document.documentElement.dataset.anim,
        blur: sb.backdropFilter || sb.webkitBackdropFilter,
        trans: cover.transitionDuration,
        glass: store.set.glass,
        anim: store.set.anim
      };
    });
    assert.equal(off.glassAttr, 'off');
    assert.equal(off.animAttr, 'off');
    assert.equal(off.glass, false);
    assert.equal(off.anim, false);
    assert.equal(off.blur, 'none', '关闭液态玻璃后不应再有 backdrop-filter');
    assert.equal(off.trans, '0s', '关闭高级动画后过渡应禁用');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('首页显示真实加载时间，不再写死「今天 09:12」', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const withTime = await page.evaluate(() => {
      store.libLoadedAt = new Date(2020, 0, 2, 3, 4).getTime();
      go('home');
      return document.querySelector('#content .page-head p').textContent;
    });
    assert.ok(withTime.includes('上次加载 1月2日 03:04'), '应显示真实加载时间，实际：' + withTime);
    assert.ok(!withTime.includes('09:12'), '不应再有写死的 09:12');

    const without = await page.evaluate(() => {
      store.libLoadedAt = 0;
      go('home');
      return document.querySelector('#content .page-head p').textContent;
    });
    assert.ok(!without.includes('上次'), '没有加载时间时不显示该字段');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('搜索历史写入设置并在启动时恢复', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    await page.evaluate(() => {
      FN.hasTauri = true;
      window.__saved = [];
      FN.saveSettings = v => { window.__saved.push(v); };
      store.search.history = ['甲', '乙'];
      persistSettings();
    });
    await page.waitForTimeout(650);
    const saved = await page.evaluate(() => window.__saved[window.__saved.length - 1] || null);
    assert.ok(saved, '应调用 saveSettings');
    assert.deepEqual(saved.history, ['甲', '乙'], '搜索历史应随设置一起落盘');

    const restored = await page.evaluate(async () => {
      FN.loadSettings = async () => ({ set: {}, theme: 'dark', accent: 'red', history: ['恢复项', '第二项'] });
      await restoreSettings();
      return store.search.history;
    });
    assert.deepEqual(restored, ['恢复项', '第二项'], '启动恢复后应还原搜索历史');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('界面语言：保留选项但标明即将支持且不可点击', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const r = await page.evaluate(() => {
      store.route = 'settings'; store.set.tab = '外观'; render();
      const txt = document.querySelector('#content').textContent;
      return {
        txt,
        interactive: document.querySelectorAll('[data-act="setopt:lang"]').length,
        langField: 'lang' in store.set
      };
    });
    assert.ok(r.txt.includes('界面语言'));
    assert.ok(r.txt.includes('简体中文') && r.txt.includes('繁體中文') && r.txt.includes('English'));
    assert.ok(r.txt.includes('即将支持'), '应明确标注即将支持');
    assert.equal(r.interactive, 0, '不能再是可点但没有效果的假开关');
    assert.equal(r.langField, false, '不再保留无读取方的 lang 字段');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
