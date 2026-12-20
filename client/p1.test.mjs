/* p1.test.mjs — P1 清理回归（需要 Chromium）
 * 判据：液态玻璃 / 高级动画开关真正改变渲染；首页显示真实加载时间（不再写死 09:12）；
 *       搜索历史能写入设置并恢复；界面语言可即时切换并迁移旧设置。 */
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

test('界面语言：三语即时切换并保留设置', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const initial = await page.evaluate(() => {
      store.route = 'settings'; store.set.tab = 'appearance'; render();
      return {
        txt: document.querySelector('#content').textContent,
        opts: [...document.querySelectorAll('[data-act="setlang"]')].map(x => x.dataset.arg)
      };
    });
    assert.ok(initial.txt.includes('界面语言'));
    assert.deepEqual(initial.opts, ['zh-CN', 'zh-TW', 'en-US', 'auto']);
    assert.ok(!initial.txt.includes('即将支持'));

    const en = await page.evaluate(() => {
      document.querySelector('[data-act="setlang"][data-arg="en-US"]').click();
      return {
        locale: I18N.locale, lang: document.documentElement.lang, title: document.title,
        pref: store.set.lang, nav: document.querySelector('#sidebar .nav span').textContent,
        heading: document.querySelector('#content h1').textContent,
        body: document.querySelector('#content').textContent
      };
    });
    assert.equal(en.locale, 'en-US');
    assert.equal(en.lang, 'en-US');
    assert.equal(en.pref, 'en-US');
    assert.ok(en.title.includes('Music Client'));
    assert.equal(en.nav, 'Home');
    assert.equal(en.heading, 'Settings');
    assert.ok(en.body.includes('Display language'));

    const tw = await page.evaluate(() => {
      document.querySelector('[data-act="setlang"][data-arg="zh-TW"]').click();
      return { locale: I18N.locale, lang: document.documentElement.lang, heading: document.querySelector('#content h1').textContent, body: document.querySelector('#content').textContent };
    });
    assert.equal(tw.locale, 'zh-TW');
    assert.equal(tw.lang, 'zh-TW');
    assert.equal(tw.heading, '設定');
    assert.ok(tw.body.includes('介面語言'));

    const back = await page.evaluate(() => {
      document.querySelector('[data-act="setlang"][data-arg="zh-CN"]').click();
      return { locale: I18N.locale, heading: document.querySelector('#content h1').textContent };
    });
    assert.equal(back.locale, 'zh-CN');
    assert.equal(back.heading, '设置');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('旧设置迁移：中文枚举值恢复为规范 ID 并应用语言', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const r = await page.evaluate(async () => {
      const saved = {
        set: { tab: '外观', spectrum: '点阵', specColor: '跟随封面', eqPreset: '流行', lang: 'en-US' },
        theme: 'dark', accent: 'red', history: ['x']
      };
      FN.loadSettings = async () => saved;
      FN.saveSettings = async () => {};
      await restoreSettings();
      render();
      return {
        tab: store.set.tab, spectrum: store.set.spectrum, specColor: store.set.specColor,
        eqPreset: store.set.eqPreset, lang: store.set.lang, locale: I18N.locale,
        title: document.title
      };
    });
    assert.equal(r.tab, 'appearance');
    assert.equal(r.spectrum, 'dots');
    assert.equal(r.specColor, 'cover');
    assert.equal(r.eqPreset, 'pop');
    assert.equal(r.lang, 'en-US');
    assert.equal(r.locale, 'en-US');
    assert.ok(r.title.includes('Music Client'));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
