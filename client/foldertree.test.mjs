/* foldertree.test.mjs — 文件夹页左侧目录树（需要 Chromium）
 * 症状：左树只画「根目录 + 当前目录的下一层」，一钻取到子目录就把树压塌了
 *       —— 祖先节点消失，展开状态也没了。
 * 判据：树按已加载的节点缓存渲染，钻取时祖先链一直留着；展开状态跨页面切换仍在。 */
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

/* 假的目录树：/nas/music → 林深见鹿 → 2024 → Live */
const TREE = {
  '/nas/music': { name: '音乐库', folders: [{ name: '林深见鹿', path: '/nas/music/林深见鹿', itemCount: 30 }] },
  '/nas/music/林深见鹿': { name: '林深见鹿', folders: [{ name: '2024', path: '/nas/music/林深见鹿/2024', itemCount: 12 }] },
  '/nas/music/林深见鹿/2024': { name: '2024', folders: [{ name: 'Live', path: '/nas/music/林深见鹿/2024/Live', itemCount: 5 }] },
  '/nas/music/林深见鹿/2024/Live': { name: 'Live', folders: [] }
};

/* 左树当前渲染出来的节点（按顺序） */
const treeNodes = page => page.evaluate(() => [...document.querySelectorAll('#content .tr-node')].map(n => ({
  text: n.textContent.trim(),
  on: n.classList.contains('on'),
  path: n.dataset.arg
})));

test('文件夹页：左树在钻取过程中保持完整层级', { skip }, async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));

    // 用假的服务端目录树把文件夹页开起来
    await page.evaluate((tree) => {
      FN.hasTauri = true;
      store.libraryStatus = 'ready';
      FN.libraryRoots = async () => [{ path: '/nas/music', name: '音乐库' }];
      FN.folderView = async (p) => {
        const n = tree[p];
        if (!n) return null;
        return { name: n.name, path: p, itemCount: 0, folders: n.folders.map(f => ({ ...f })), tracks: [] };
      };
      store.folderNodes = {};
      store.folderExpanded = new Set();
      store.libRoots = null;
      store.folderPath = '';
      ACT.nav('folders');
    }, TREE);
    await page.waitForFunction(() => document.querySelectorAll('#content .tr-node').length > 0);

    // 根目录已展开，能看到第一层
    let nodes = await treeNodes(page);
    assert.ok(nodes.some(n => n.text.includes('林深见鹿')), '根目录下应能看到子目录：' + JSON.stringify(nodes));

    // 钻到「林深见鹿」：祖先链必须还在
    await page.click('#content .tr-node[data-arg="/nas/music/林深见鹿"]');
    await page.waitForFunction(() => store.folderPath === '/nas/music/林深见鹿');
    nodes = await treeNodes(page);
    const paths = nodes.map(n => n.path);
    assert.ok(paths.includes('/nas/music'), '根目录应仍在树里：' + JSON.stringify(paths));
    assert.ok(paths.includes('/nas/music/林深见鹿'), '当前目录应仍在树里：' + JSON.stringify(paths));
    assert.ok(paths.includes('/nas/music/林深见鹿/2024'), '下一层子目录应展开：' + JSON.stringify(paths));
    assert.ok(nodes.find(n => n.path === '/nas/music/林深见鹿').on, '当前目录应高亮');

    // 再钻一层：整条链都在
    await page.click('#content .tr-node[data-arg="/nas/music/林深见鹿/2024"]');
    await page.waitForFunction(() => store.folderPath === '/nas/music/林深见鹿/2024');
    nodes = await treeNodes(page);
    const deep = nodes.map(n => n.path);
    for (const p of ['/nas/music', '/nas/music/林深见鹿', '/nas/music/林深见鹿/2024', '/nas/music/林深见鹿/2024/Live']) {
      assert.ok(deep.includes(p), `树里应保留 ${p}：${JSON.stringify(deep)}`);
    }

    // 切走再切回来：展开状态不丢
    await page.evaluate(() => go('library'));
    await page.evaluate(() => go('folders'));
    nodes = await treeNodes(page);
    const after = nodes.map(n => n.path);
    assert.ok(after.includes('/nas/music/林深见鹿/2024/Live'), '切页回来后树应保持展开：' + JSON.stringify(after));

    // 「返回上级」回到树上真实存在的祖先（不是字符串截断出来的路径）
    await page.click('#content .btn[data-act="folderup"]');
    await page.waitForFunction(() => store.folderPath === '/nas/music/林深见鹿');
    assert.equal(await page.evaluate(() => store.folderPath), '/nas/music/林深见鹿');

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
