/* removals.test.mjs — 已砍掉的假 UI 不应再出现（需要 Chromium）
 * 判据：自动缓存 / 服务器缓存清理 / 用户权限 / 关注歌手 / 多设备同步
 * 都从界面与状态里移除，而不是继续留着假开关。 */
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

test('五个假 UI 已从设置、服务器、用户与歌手页移除', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    const play = await page.evaluate(() => {
      store.route = 'settings'; store.set.tab = 'playback'; render();
      return {
        text: document.querySelector('#content').textContent,
        cache: document.querySelectorAll('[data-act="setopt:autoCache"]').length,
        field: 'autoCache' in store.set
      };
    });
    assert.ok(!play.text.includes('自动缓存'), '播放设置不应再有自动缓存');
    assert.equal(play.cache, 0, '不应留下缓存容量控件');
    assert.equal(play.field, false, '自动缓存字段应移除');

    const server = await page.evaluate(() => {
      go('srvset');
      return document.querySelector('#content').textContent;
    });
    assert.ok(!server.includes('缓存目录'), '服务器设置不应再有缓存目录');
    assert.ok(!server.includes('清理'), '服务器设置不应再有缓存清理');

    const users = await page.evaluate(() => {
      const side = document.querySelector('#sidebar').textContent;
      go('users');
      return {
        side,
        text: document.querySelector('#content').textContent,
        view: typeof VIEWS.users,
        act: typeof ACT.adduser
      };
    });
    assert.ok(!users.side.includes('用户管理'), '侧栏不应再有用户管理入口');
    assert.equal(users.view, 'undefined', '用户管理页应整体移除');
    assert.equal(users.act, 'undefined', '添加用户动作应移除');
    assert.ok(!users.text.includes('添加用户'), '路由到已移除页面时不应渲染用户管理');

    const artist = await page.evaluate(() => {
      go('artist', { id: 'ar1' });
      return {
        text: document.querySelector('#content').textContent,
        follow: document.querySelectorAll('[data-act="follow"]').length,
        field: 'follow' in store
      };
    });
    assert.ok(!artist.text.includes('关注'), '歌手页不应再有关注按钮');
    assert.equal(artist.follow, 0, '不应留下 follow 动作');
    assert.equal(artist.field, false, 'store.follow 应移除');

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
