/* 自动更新检测回归（需要 Chromium）：node --test client/update.test.mjs
 * 判据：
 *   1. 「检查更新」按钮不再弹假 toast，而是真的调 update_check
 *   2. 有新版本时显示「下载」按钮，点击真的调 open_release_page
 *   3. 无更新 / 检查失败时文案如实反映状态
 *   4. 启动时的自动检查受 24 小时节流，不会每次启动都打 GitHub */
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

async function openAbout(stub) {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.evaluate(s => {
    document.documentElement.classList.add('app');
    // 换成可观测的桩：记录调用
    window.__calls = [];
    FN.checkUpdate = () => { window.__calls.push('check'); return Promise.resolve(s); };
    FN.openReleasePage = u => { window.__calls.push('open:' + u); return Promise.resolve(true); };
    store.route = 'settings'; store.set.tab = 'about'; render();
  }, stub);
  await page.waitForTimeout(200);
  return { browser, page, errors };
}

const NEWER = { current: '0.1.0', latest: 'v0.2.0', url: 'https://github.com/TTcheng/fntune/releases/tag/v0.2.0', has_update: true, notes: '新增' };
const SAME = { current: '0.1.0', latest: 'v0.1.0', url: 'https://github.com/TTcheng/fntune/releases/tag/v0.1.0', has_update: false, notes: '' };

test('「检查更新」真的调用 update_check（不是弹假 toast）', { skip }, async () => {
  const { browser, page, errors } = await openAbout(NEWER);
  const r = await page.evaluate(async () => {
    const el = document.querySelector('[data-act="updatecheck"]');
    el.click();
    await new Promise(r2 => setTimeout(r2, 200));
    return { calls: window.__calls, state: store.update.state, hasUpdate: store.update.hasUpdate };
  });
  assert.ok(r.calls.includes('check'), '必须调用 checkUpdate');
  assert.equal(r.state, 'ok');
  assert.equal(r.hasUpdate, true);
  assert.deepEqual(errors, []);
  await browser.close();
});

test('发现新版本时显示「下载」按钮，点击真的打开发布页', { skip }, async () => {
  const { browser, page } = await openAbout(NEWER);
  const r = await page.evaluate(async () => {
    document.querySelector('[data-act="updatecheck"]').click();
    await new Promise(r2 => setTimeout(r2, 200));
    const dl = document.querySelector('[data-act="updateopen"]');
    const label = dl ? dl.textContent : '';
    if (dl) dl.click();
    await new Promise(r2 => setTimeout(r2, 200));
    return { calls: window.__calls, label };
  });
  assert.ok(r.label.includes('0.2.0'), '下载按钮要标出版本号');
  assert.ok(r.calls.some(c => c.startsWith('open:https://github.com/TTcheng/fntune/releases')), '必须打开发布页');
  await browser.close();
});

test('已是最新版本时如实显示「重新检查」，不谎报有更新', { skip }, async () => {
  const { browser, page } = await openAbout(SAME);
  const r = await page.evaluate(async () => {
    document.querySelector('[data-act="updatecheck"]').click();
    await new Promise(r2 => setTimeout(r2, 200));
    const row = [...document.querySelectorAll('.row2')].find(x => x.textContent.includes('检查更新'));
    return { text: row ? row.textContent : '', hasUpdate: store.update.hasUpdate };
  });
  assert.equal(r.hasUpdate, false);
  assert.ok(r.text.includes('已是最新版本'), '文案要如实：' + r.text);
  await browser.close();
});

test('检查失败时显示失败文案与重试按钮', { skip }, async () => {
  const { browser, page } = await openAbout(NEWER);
  const r = await page.evaluate(async () => {
    FN.checkUpdate = () => Promise.resolve(null);   // 模拟失败
    document.querySelector('[data-act="updatecheck"]').click();
    await new Promise(r2 => setTimeout(r2, 200));
    const row = [...document.querySelectorAll('.row2')].find(x => x.textContent.includes('检查更新'));
    return { text: row ? row.textContent : '', state: store.update.state };
  });
  assert.equal(r.state, 'error');
  assert.ok(r.text.includes('检查失败'), '文案：' + r.text);
  await browser.close();
});

test('启动时的自动检查受 24 小时节流', { skip }, async () => {
  const { browser, page } = await openAbout(NEWER);
  const r = await page.evaluate(() => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    return {
      never: updateDue(0, now),
      justNow: updateDue(now, now),
      hourAgo: updateDue(now - 3600 * 1000, now),
      yesterday: updateDue(now - day - 1000, now),
      future: updateDue(now + day, now)
    };
  });
  assert.equal(r.never, true, '从没检查过 → 该查');
  assert.equal(r.justNow, false, '刚查过 → 不该查');
  assert.equal(r.hourAgo, false, '一小时内查过 → 不该查');
  assert.equal(r.yesterday, true, '超过 24 小时 → 该查');
  assert.equal(r.future, false, '时间戳在未来（时钟回拨）→ 不该查');
  await browser.close();
});