/* 封面兜底回归（需要 Chromium）：node --test client/csp.test.mjs
 * 症状：真实封面 404 时不显示生成式底板，位置留一块空白。
 * 原因：应用 CSP 是 `default-src 'self'`（没有 script-src），<img onerror="…">
 *       这类内联事件属性会被浏览器拦掉，兜底代码根本不执行。
 * 判据：用捕获阶段的 error 委托（client/net.js 末尾）时，兜底在当前 CSP 下生效，
 *       且控制台没有 CSP 违规。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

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

/* 与 src-tauri/tauri.conf.json 的 csp 保持一致 */
const CSP = "default-src 'self'; img-src 'self' data: http://fnmedia.localhost; media-src 'self' http://fnmedia.localhost blob:; connect-src 'self' ipc: http://ipc.localhost http://fnmedia.localhost; style-src 'self' 'unsafe-inline'";

/* 取 client/net.js 末尾的兜底逻辑（__mkFallback + 委托 error 监听） */
function fallbackSource() {
  const net = readFileSync(join(dir, 'net.js'), 'utf8');
  const i = net.indexOf('/* 封面加载失败时的兜底');
  assert.ok(i > 0, 'net.js 应有封面兜底逻辑');
  return net.slice(i);
}

test('封面加载失败时生成式底板生效（当前 CSP，不依赖内联 onerror）', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(fallbackSource());
    const html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${CSP}"></head>` +
      `<body><div class="cover"><img id="i" src="/nonexistent-cover.png"></div></body></html>`;
    await page.goto('data:text/html,' + encodeURIComponent(html));
    await page.waitForTimeout(600);
    const hasFallback = await page.evaluate(() => !!document.querySelector('.cover svg'));
    assert.ok(hasFallback, '坏封面应被换成生成式 SVG 底板');
    const cspErrors = errors.filter(e => e.includes('Content Security Policy'));
    assert.deepEqual(cspErrors, [], '不应有 CSP 违规');
  } finally {
    await browser.close();
  }
});

test('当前 CSP 确实会拦掉内联 onerror（说明为什么不能靠内联属性）', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    // 故意不注册委托监听，只用内联 onerror —— 它应被 CSP 拦掉
    const html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${CSP}"></head>` +
      `<body><div class="cover"><img id="i" src="/nonexistent-cover.png" onerror="this.dataset.hit='1'"></div></body></html>`;
    await page.goto('data:text/html,' + encodeURIComponent(html));
    await page.waitForTimeout(600);
    const hit = await page.evaluate(() => document.getElementById('i').dataset.hit === '1');
    assert.equal(hit, false, '内联 onerror 在当前 CSP 下不应执行');
    // 报错文案随 Chromium 版本变过：
    // 旧版 "Refused to execute inline event handler because it violates …"
    // 新版（Chrome 150+）"Executing inline event handler violates … The action has been blocked."
    // 所以只断言两个稳定成分，不锁死整句文案。
    assert.ok(
      errors.some(e => /inline event handler/i.test(e) && /Content Security Policy/i.test(e)),
      '应能看到 CSP 拦截内联事件属性的报错，实际收到：' + JSON.stringify(errors)
    );
  } finally {
    await browser.close();
  }
});

test('封面 <img> 不使用内联 onerror（会被当前 CSP 拦掉）', () => {
  const net = readFileSync(join(dir, 'net.js'), 'utf8');
  const app = readFileSync(join(dir, 'app.js'), 'utf8');
  // 只看真正写在 HTML 模板里的属性（`onerror=` 紧跟引号），注释里提到不算
  const inlineAttr = /["'`]\s*onerror\s*=/;
  assert.ok(!inlineAttr.test(net), 'net.js 不应有内联 onerror 属性');
  assert.ok(!inlineAttr.test(app), 'app.js 不应有内联 onerror 属性');
  assert.ok(/addEventListener\(['"]error['"]/.test(net), 'net.js 应有委托 error 监听');
});
