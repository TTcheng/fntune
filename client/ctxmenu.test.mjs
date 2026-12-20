/* ctxmenu.test.mjs — 歌曲「更多」菜单回归（需要 Chromium）
 * 症状：菜单九项里有一半是假的（复制文件名只弹一句提示、查看专辑/查看歌手点了
 *       没反应、加入播放列表不刷新、歌曲信息里的文件路径是编造的），
 *       而且不管点哪一行的「更多」，菜单都从写死的 (760, 220) 弹出。
 * 判据：九项齐全且贴着被点的按钮弹出；每一项点下去都产生真实效果。 */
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

/* 打开一首指定歌曲的「更多」菜单 */
async function openMenu(page, id = 's1') {
  await page.evaluate(() => { go('library'); });
  await page.click(`tr[data-song="${id}"] [data-act="more"]`);
  await page.waitForSelector('#win > .ctx');
}
/* 点菜单里某一项（按可见文字） */
async function clickItem(page, label) {
  await page.evaluate((l) => {
    const node = [...document.querySelectorAll('#win > .ctx .it')].find(n => n.textContent.trim() === l);
    if (!node) throw new Error('菜单项不存在：' + l);
    node.click();
  }, label);
}
/* 读当前提示条文字（没有提示条返回 null） */
const toastText = page => page.evaluate(() => {
  const t = document.querySelector('#win > .toast');
  return t ? t.textContent.trim() : null;
});

test('歌曲「更多」菜单：九项齐全，且贴着被点的按钮弹出', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    await openMenu(page, 's1');
    const info = await page.evaluate(() => {
      const menu = document.querySelector('#win > .ctx');
      const btn = document.querySelector('tr[data-song="s1"] [data-act="more"]');
      const m = menu.getBoundingClientRect(), b = btn.getBoundingClientRect();
      return {
        items: [...menu.querySelectorAll('.it')].map(n => n.textContent.trim()),
        menu: { x: m.x, y: m.y, right: m.right, bottom: m.bottom },
        btn: { x: b.x, y: b.y, right: b.right, bottom: b.bottom }
      };
    });
    assert.deepEqual(info.items, ['播放', '下一首播放', '加入播放列表', '收藏', '添加到歌单…', '查看专辑', '查看歌手', '歌曲信息', '复制文件名']);
    assert.ok(Math.abs(info.menu.right - info.btn.right) < 16, `菜单右边缘应贴着按钮右边缘：menu.right=${info.menu.right} btn.right=${info.btn.right}`);
    assert.ok(info.menu.y >= info.btn.bottom - 2 && info.menu.y - info.btn.bottom < 24, `菜单应从按钮下方弹出：menu.y=${info.menu.y} btn.bottom=${info.btn.bottom}`);

    // 右键菜单走的是同一套九项，只是位置跟着鼠标
    await page.keyboard.press('Escape');
    await page.click('tr[data-song="s1"] .tt', { button: 'right' });
    await page.waitForSelector('#win > .ctx');
    const rc = await page.evaluate(() => [...document.querySelectorAll('#win > .ctx .it')].map(n => n.textContent.trim()));
    assert.deepEqual(rc, ['播放', '下一首播放', '加入播放列表', '收藏', '添加到歌单…', '查看专辑', '查看歌手', '歌曲信息', '复制文件名']);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('歌曲「更多」菜单：播放 / 下一首 / 加入播放列表 都产生真实效果并给出反馈', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 播放
    await openMenu(page, 's1');
    await clickItem(page, '播放');
    assert.equal(await page.evaluate(() => store.now), 's1', '播放应切换当前曲目');

    // 下一首播放：进队列首位，且提示条真的显示出来（s4 不在初始队列里）
    await openMenu(page, 's4');
    await clickItem(page, '下一首播放');
    assert.equal(await page.evaluate(() => store.queue[0]), 's4', '下一首播放应插到队列首位');
    assert.equal(await toastText(page), '已设为下一首播放', '提示条应立刻可见');

    // 加入播放列表：进队列末尾，同样要有提示条
    await openMenu(page, 's7');
    await clickItem(page, '加入播放列表');
    assert.ok(await page.evaluate(() => store.queue.includes('s7')), '应加入播放列表（队列）');
    assert.equal(await toastText(page), '已加入播放列表', '提示条应立刻可见');

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('歌曲「更多」菜单：收藏 / 歌曲信息 / 复制文件名 / 查看专辑 / 查看歌手 / 添加到歌单 都是真的', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 收藏：状态要变、文案要跟着变、要有反馈
    await openMenu(page, 's1');
    await clickItem(page, '收藏');
    assert.ok(await page.evaluate(() => store.favs.has('s1')), '应加入收藏');
    assert.equal(await toastText(page), '已加入收藏');
    await openMenu(page, 's1');
    assert.ok((await page.evaluate(() => [...document.querySelectorAll('#win > .ctx .it')].map(n => n.textContent.trim()))).includes('取消收藏'), '已收藏时菜单文案应为「取消收藏」');

    // 歌曲信息：只写真实字段，不得出现编造的 /nas/music/ 路径
    await clickItem(page, '歌曲信息');
    const rows = await page.evaluate(() => [...document.querySelectorAll('#win .modal .kv > div')].map(n => [n.querySelector('span').textContent.trim(), n.querySelector('b').textContent.trim()]));
    assert.ok(rows.some(r => r[0] === '文件名'), '应显示文件名');
    assert.ok(rows.some(r => r[0] === '歌曲' && r[1] === '末班地铁'), '应显示歌曲名');
    assert.ok(!rows.some(r => r[1].includes('/nas/music/')), '不得出现编造的文件路径：' + JSON.stringify(rows));

    // 复制文件名：真的写进剪贴板
    await page.evaluate(() => {
      window.__copied = null;
      document.execCommand = cmd => {
        if (cmd === 'copy') window.__copied = document.activeElement ? document.activeElement.value : null;
        return true;
      };
    });
    await page.evaluate(() => { store.modal = null; rerender(); });
    await openMenu(page, 's1');
    await clickItem(page, '复制文件名');
    await page.waitForFunction(() => document.querySelector('#win > .toast'));
    assert.equal(await page.evaluate(() => window.__copied), '末班地铁.flac', '复制的应是真实文件名');
    assert.match(await toastText(page), /^已复制文件名：末班地铁\.flac$/);

    // 查看专辑：跳到这首歌的专辑
    await page.evaluate(() => { store.modal = null; rerender(); });
    await openMenu(page, 's1');
    await clickItem(page, '查看专辑');
    const album = await page.evaluate(() => ({ route: store.route, title: (document.querySelector('#content h1') || {}).textContent }));
    assert.equal(album.route, 'album');
    assert.equal(album.title, '城市漫游指南', '应打开这首歌所属的专辑');

    // 查看歌手：跳到这首歌的歌手
    await openMenu(page, 's1');
    await clickItem(page, '查看歌手');
    const artist = await page.evaluate(() => ({ route: store.route, title: (document.querySelector('#content h1') || {}).textContent }));
    assert.equal(artist.route, 'artist');
    assert.equal(artist.title, '落日飞行', '应打开这首歌所属的歌手');

    // 添加到歌单：真的弹出歌单选择框
    await openMenu(page, 's12');
    await clickItem(page, '添加到歌单…');
    const pls = await page.evaluate(() => [...document.querySelectorAll('#win .modal .pl-list .it')].map(n => n.textContent.trim()));
    assert.ok(pls.length > 0, '应列出可选歌单');

    // 选一个歌单 → 歌里真的多出这首歌（s12 不在初始歌单内容里）
    const before = await page.evaluate(() => store.playlists[0].songs.includes('s12'));
    assert.equal(before, false, '前置条件：s12 原本不在歌单里');
    await page.evaluate(() => document.querySelector('#win .modal .pl-list .it').click());
    assert.ok(await page.evaluate(() => store.playlists[0].songs.includes('s12')), '应真的把这首歌加进歌单');
    assert.match(await toastText(page), /^已添加到「/);

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
