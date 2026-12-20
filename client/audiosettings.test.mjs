/* 音频设置交互回归（需要 Chromium）：node --test client/audiosettings.test.mjs
 * 判据：设置页的均衡器 / 响度均衡控件不再是无读取方的死开关 ——
 * 切换后会真的推给 WebAudio 图（无图时走 enableGraph 分支）。 */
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

async function openSettings() {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.documentElement.classList.add('app');
    store.route = 'settings'; store.set.tab = 'playback'; render();
  });
  await page.waitForTimeout(300);
  return { browser, page, errors };
}

test('设置页有均衡器滑块与响度均衡开关', { skip }, async () => {
  const { browser, page, errors } = await openSettings();
  const r = await page.evaluate(() => ({
    sliders: document.querySelectorAll('.eqsl [data-eq]').length,
    loudness: !!document.querySelector('[data-act="toggle"][data-arg="loudness"]'),
    presets: document.querySelectorAll('[data-act="eqpreset"]').length
  }));
  assert.equal(r.sliders, 10, '10 段均衡器滑块');
  assert.equal(r.loudness, true, '响度均衡开关存在');
  assert.ok(r.presets > 0, '均衡器预设存在');
  assert.deepEqual(errors, []);
  await browser.close();
});

test('拖动均衡器滑块会改 store.set.eqBands 并把增益推给图', { skip }, async () => {
  const { browser, page } = await openSettings();
  const r = await page.evaluate(async () => {
    // 用一个可观测的假图替掉真实实现
    const applied = [];
    FN.setEq = (bands, on) => { applied.push({ bands: bands.slice(), on }); return true; };
    FN.graphReady = () => true;
    const before = store.set.eqBands.slice();
    const tr = document.querySelector('.eqsl [data-eq="0"] .tr');
    const rect = tr.getBoundingClientRect();
    tr.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: rect.left, clientY: rect.top + 4 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await new Promise(r2 => setTimeout(r2, 100));
    return { before, after: store.set.eqBands.slice(), applied };
  });
  assert.notDeepEqual(r.after, r.before, '拖动后增益必须变化');
  assert.ok(r.applied.length > 0, '必须调用 setEq 把增益推给图');
  assert.equal(r.applied[r.applied.length - 1].on, true);
  await browser.close();
});

test('响度均衡开关会真的调用 setLoudness', { skip }, async () => {
  const { browser, page } = await openSettings();
  const r = await page.evaluate(async () => {
    const calls = [];
    FN.setLoudness = on => { calls.push(on); return true; };
    FN.graphReady = () => true;
    const el = document.querySelector('[data-act="toggle"][data-arg="loudness"]');
    el.click();
    await new Promise(r2 => setTimeout(r2, 100));
    return { calls, loudness: store.set.loudness };
  });
  assert.ok(r.calls.length > 0, '开关必须调用 setLoudness');
  assert.equal(r.calls[r.calls.length - 1], r.loudness);
  await browser.close();
});

test('切换均衡器预设会写入 bands 并推给图', { skip }, async () => {
  const { browser, page } = await openSettings();
  const r = await page.evaluate(async () => {
    const applied = [];
    FN.setEq = (bands, on) => { applied.push(bands.slice()); return true; };
    FN.graphReady = () => true;
    const presets = [...document.querySelectorAll('[data-act="eqpreset"]')];
    const target = presets.find(p => p.dataset.arg === 'pop') || presets[0];
    target.click();
    await new Promise(r2 => setTimeout(r2, 100));
    return { applied, preset: store.set.eqPreset, eq: store.set.eq };
  });
  assert.ok(r.applied.length > 0, '预设必须推给图');
  assert.equal(r.eq, true, '选预设后均衡器应处于开启状态');
  await browser.close();
});
