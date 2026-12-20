/* 登录页回归（需要 Chromium）：只剩独立音乐账号，NAS 账号入口必须消失。
 * 症状防线：删掉 OAuth 后残留的按钮 / 处理器会让登录页报错或无法登录。 */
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

test('登录页只有地址 + 用户名 + 密码，NAS 账号入口已移除', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 }, deviceScaleFactor: 1.25 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => {
    document.documentElement.classList.add('app');
    store.overlay = 'login';
    render();
    const q = s => document.querySelectorAll(s).length;
    return {
      addr: q('[data-login="addr"]'),
      user: q('[data-login="user"]'),
      pass: q('[data-login="pass"]'),
      submit: q('[data-act="loginsubmit"]'),
      oauth: q('[data-act="oauthlogin"]'),
      modeCards: q('[data-act="loginmode"]'),
      conn: q('.login .conn'),
      text: (document.querySelector('.login .form') || {}).textContent || ''
    };
  });
  await browser.close();
  assert.deepEqual(errors, [], '登录页不应有异常');
  assert.equal(info.addr, 1, '服务器地址输入框');
  assert.equal(info.user, 1, '用户名输入框');
  assert.equal(info.pass, 1, '密码输入框');
  assert.equal(info.submit, 1, '登录按钮');
  assert.equal(info.oauth, 0, 'NAS 账号 OAuth 按钮必须移除');
  assert.equal(info.modeCards, 0, '账号类型选择必须移除');
  assert.equal(info.conn, 0, '账号类型卡片容器必须移除');
  assert.ok(!info.text.includes('NAS 账号'), '页面上不应再出现 NAS 账号');
});
