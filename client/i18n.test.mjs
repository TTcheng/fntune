/* i18n.test.mjs — 多语言核心与界面回归
 * 判据：三份目录键一致；auto/无效偏好解析正确；插值/复数/错误码按当前语言渲染；
 *       设置页切换语言即时生效；语言选择在最小窗口宽度下布局不溢出。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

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

function loadCore() {
  const ctx = {};
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['i18n.js', 'locales/zh-CN.js', 'locales/zh-TW.js', 'locales/en-US.js']) {
    vm.runInContext(readFileSync(join(dir, f), 'utf8'), ctx, { filename: f });
  }
  return ctx.I18N;
}

test('目录完整性与核心行为（纯逻辑）', () => {
  const i18n = loadCore();
  const zh = i18n.keys('zh-CN').sort();
  assert.deepEqual(i18n.keys('zh-TW').sort(), zh, '繁體目录键必须与简体一致');
  assert.deepEqual(i18n.keys('en-US').sort(), zh, '英文目录键必须与简体一致');
  assert.ok(zh.length > 400, '目录应覆盖完整界面');

  assert.equal(i18n.resolve('zh-TW', []), 'zh-TW');
  assert.equal(i18n.resolve('en-US', []), 'en-US');
  assert.equal(i18n.resolve('auto', ['zh-Hant-HK']), 'zh-TW');
  assert.equal(i18n.resolve('auto', ['zh-Hans-CN']), 'zh-CN');
  assert.equal(i18n.resolve('auto', ['en-GB']), 'en-US');
  assert.equal(i18n.resolve('auto', ['ja-JP']), 'zh-CN', '不支持的系统语言回退简体中文');
  assert.equal(i18n.resolve('invalid', []), 'zh-CN');

  i18n.setLocale('en-US');
  assert.equal(i18n.t('home.greeting', { name: 'Ada' }), 'Good afternoon, Ada');
  assert.equal(i18n.tn('count.songs', 1), '1 song');
  assert.equal(i18n.tn('count.songs', 3), '3 songs');
  assert.equal(i18n.number(1200), '1,200');
  assert.ok(i18n.date(Date.UTC(2026, 0, 2), { month: 'long', timeZone: 'UTC' }).includes('January'));

  i18n.setLocale('zh-TW');
  assert.equal(i18n.t('nav.settings'), '設定');
  assert.equal(i18n.t('settings.language.title'), '介面語言');
  i18n.setLocale('en-US');
  assert.equal(i18n.t('error.address.required'), 'Enter a server address');
  assert.equal(
    i18n.errorText('fntune-i18n:{"code":"error.network.timeout"}'),
    'Connection timed out. Check the server address and network.'
  );
  assert.equal(
    i18n.errorText('fntune-i18n:{"code":"error.response.read","detail":"EOF"}'),
    'Failed to read response: EOF'
  );
  assert.equal(i18n.errorText(i18n.error('error.address.required')), 'Enter a server address');
  assert.equal(i18n.errorText('raw server message'), 'raw server message');

  i18n.define('zh-CN', { 'test.onlyZh': '仅简体' });
  assert.equal(i18n.t('test.onlyZh'), '仅简体', '缺失译文应回退到简体源文案');
});

async function openPage(opts = {}) {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, locale: opts.locale || 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.evaluate(() => document.documentElement.classList.add('app'));
  return { browser, page, errors };
}

test('界面切换：语言按钮、持久化、通知与自动语言', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    const switched = await page.evaluate(() => {
      const saved = [];
      FN.saveSettings = async v => { saved.push(v); };
      store.route = 'settings'; store.set.tab = 'appearance'; render();
      const before = {
        locale: I18N.locale, pref: store.set.lang, title: document.title,
        search: document.querySelector('#q').getAttribute('placeholder'),
        play: document.querySelector('#playbar [data-act="playtoggle"]').getAttribute('data-tip')
      };
      toast({ key: 'error.address.required' });
      ACT.setlang('en-US');
      const after = {
        locale: I18N.locale, lang: document.documentElement.lang, setLang: store.set.lang,
        tab: store.set.tab, route: store.route, title: document.title,
        search: document.querySelector('#q').getAttribute('placeholder'),
        play: document.querySelector('#playbar [data-act="playtoggle"]').getAttribute('data-tip'),
        heading: document.querySelector('#content h1').textContent,
        toast: document.querySelector('#win > .toast')?.textContent || '',
        savedLang: saved.length ? saved[saved.length - 1].set.lang : null
      };
      ACT.setlang('zh-CN');
      const toastZh = document.querySelector('#win > .toast')?.textContent || '';
      // 模拟 Tauri 环境验证保存设置 + 托盘同步调用（不触发真实页面重绘）
      const writes = [], tray = [];
      const oldHas = FN.hasTauri;
      FN.hasTauri = true;
      FN.saveSettings = async v => { writes.push(v); };
      FN.traySetLocale = async l => { tray.push(l); };
      store.set.lang = 'en-US'; applyLocale(true); persistSettings(true);
      FN.hasTauri = oldHas;
      return { before, after, toastZh, savedLang: writes.length ? writes[writes.length - 1].set.lang : null, tray };
    });
    assert.equal(switched.before.pref, 'auto', '无保存设置时默认跟随系统');
    assert.equal(switched.before.locale, 'zh-CN');
    assert.equal(switched.after.locale, 'en-US');
    assert.equal(switched.after.lang, 'en-US');
    assert.equal(switched.after.setLang, 'en-US');
    assert.equal(switched.after.tab, 'appearance');
    assert.equal(switched.after.route, 'settings');
    assert.equal(switched.after.heading, 'Settings');
    assert.ok(switched.after.title.includes('Music Client'));
    assert.ok(switched.after.search.includes('Search songs'));
    assert.equal(switched.after.play, 'Pause');
    assert.ok(switched.after.toast.includes('Enter a server address'));
    assert.equal(switched.savedLang, 'en-US');
    assert.deepEqual(switched.tray, ['en-US']);
    assert.ok(switched.toastZh.includes('请输入服务器地址'), '切换语言后仍显示的提示应重新翻译');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('语言选择跟随系统与布局不溢出', { skip }, async () => {
  const { browser, page, errors } = await openPage({ locale: 'zh-TW', viewport: { width: 1280, height: 720 } });
  try {
    const r = await page.evaluate(() => {
      store.route = 'settings'; store.set.tab = 'appearance'; render();
      const defaultPref = store.set.lang;
      const defaultLocale = I18N.locale;
      ACT.setlang('auto');
      const autoLocale = I18N.locale;
      ACT.setlang('en-US');
      const over = [];
      for (const tab of ['appearance', 'playback', 'lyrics', 'library', 'about']) {
        store.set.tab = tab; render();
        for (const row of document.querySelectorAll('#content .row2')) {
          const rb = row.getBoundingClientRect();
          for (const ctrl of row.querySelectorAll('.seg,.swatches,.sw,.btn,.tag')) {
            const b = ctrl.getBoundingClientRect();
            if (b.right > rb.right + 1 || b.left < rb.left - 1 || ctrl.scrollWidth > ctrl.clientWidth + 1) {
              over.push({ tab, label: row.textContent.slice(0, 30), cls: ctrl.className });
            }
          }
        }
      }
      return {
        defaultPref, defaultLocale, autoLocale,
        bodyOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        over
      };
    });
    assert.equal(r.defaultPref, 'auto', '默认偏好应为跟随系统');
    assert.equal(r.defaultLocale, 'zh-TW', '默认应直接采用系统繁体中文');
    assert.equal(r.autoLocale, 'zh-TW', '自动语言应跟随系统繁体中文');
    assert.equal(r.bodyOverflow, false);
    assert.deepEqual(r.over, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
