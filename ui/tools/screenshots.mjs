/* screenshots.mjs — 为 README 生成产品截图
 *
 * 用法（在 ui/tools/ 下）：
 *   npm install && npx playwright-core install chromium
 *   node screenshots.mjs            # → ../../docs/screenshots/*.png
 *
 * 拍的是真实实现（client/），数据用原型 mock —— 真实曲库需要连 NAS。
 * 界面里所有品牌文案都来自源码，改版后重跑本脚本即可更新 README 里的图。
 */
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const outDir = join(root, 'docs/screenshots');
const clientUrl = 'file://' + join(root, 'client/index.html');

const VIEW = { width: 1440, height: 900 };

/* 每张图：文件名 + 进入页面后的准备动作 */
const SHOTS = [
  { name: 'home', prepare: p => p.evaluate(() => go('home')) },
  { name: 'library', prepare: p => p.evaluate(() => go('library')) },
  { name: 'albums', prepare: p => p.evaluate(() => go('albums')) },
  {
    name: 'artist',
    prepare: p => p.evaluate(() => go('artist', { name: '林深见鹿', id: 'ar1' }))
  },
  {
    name: 'search',
    prepare: async p => {
      await p.evaluate(() => { store.search.q = '潮汐'; runSearch('潮汐'); go('search', {}, 'search'); });
      await p.waitForTimeout(400);
    }
  },
  {
    name: 'more-menu',
    prepare: async p => {
      await p.evaluate(() => go('library'));
      await p.click('tr[data-song="s1"] [data-act="more"]');
      await p.waitForSelector('#win > .ctx');
    }
  },
  {
    name: 'queue',
    prepare: async p => {
      await p.evaluate(() => { store.overlay = 'queue'; rerender(); });
      await p.waitForSelector('#win .drawer');
    }
  },
  {
    name: 'player',
    prepare: async p => {
      await p.evaluate(() => { store.overlay = 'player'; rerender(); });
      await p.waitForSelector('#win .imm');
    }
  },
  {
    name: 'folders',
    prepare: async p => {
      // 文件夹页要服务端才有数据，这里注入一份目录树让界面完整
      await p.evaluate(() => {
        const tree = {
          '/nas/music': { name: '音乐库', folders: [{ name: '林深见鹿', path: '/nas/music/林深见鹿', itemCount: 30 }, { name: '苏晚', path: '/nas/music/苏晚', itemCount: 18 }] },
          '/nas/music/林深见鹿': { name: '林深见鹿', folders: [{ name: '2024', path: '/nas/music/林深见鹿/2024', itemCount: 12 }, { name: '2023', path: '/nas/music/林深见鹿/2023', itemCount: 9 }] },
          '/nas/music/林深见鹿/2024': { name: '2024', folders: [{ name: 'Live', path: '/nas/music/林深见鹿/2024/Live', itemCount: 5 }] },
          '/nas/music/林深见鹿/2024/Live': { name: 'Live', folders: [] }
        };
        FN.hasTauri = true;
        store.libraryStatus = 'ready';
        FN.libraryRoots = async () => [{ path: '/nas/music', name: '音乐库' }, { path: '/vol2/raid/media/music', name: 'raid 音乐' }];
        const mk = (al, names) => names.map((t, i) => ({
          id: 'f' + al + i, guid: 'f' + al + i, t, a: '林深见鹿', al, d: 198 + i * 23,
          fmt: 'FLAC', q: '24bit/96kHz', size: '38.4 MB', fav: 0, cue: 0, coverId: null,
          alId: '', arIds: [], spec: {}, createdAt: 0
        }));
        const tracks = {
          '/nas/music/林深见鹿': mk('林深见鹿', ['退潮之后', '盐与风', '浅滩', '灯塔值班', '夜潮']),
          '/nas/music/林深见鹿/2024': mk('2024', ['潮汐之间', '无人知晓的夏', '旧磁带', '岛屿来信', '夜航船']),
          '/nas/music/林深见鹿/2024/Live': mk('2024 Live', ['候鸟（现场版）', '回到岸上'])
        };
        FN.folderView = async p => {
          const n = tree[p];
          return n ? { name: n.name, path: p, itemCount: 0, folders: n.folders.map(f => ({ ...f })), tracks: tracks[p] || [] } : null;
        };
        store.folderNodes = {}; store.folderExpanded = new Set(); store.libRoots = null; store.folderPath = '';
        ACT.nav('folders');
      });
      await p.waitForFunction(() => document.querySelectorAll('#content .tr-node').length > 0);
      // 钻到有曲目的那一层，让右侧表格有内容
      await p.click('#content .tr-node[data-arg="/nas/music/林深见鹿"]');
      await p.waitForFunction(() => store.folderPath === '/nas/music/林深见鹿');
      await p.click('#content .tr-node[data-arg="/nas/music/林深见鹿/2024"]');
      await p.waitForFunction(() => store.folderPath === '/nas/music/林深见鹿/2024');
    }
  },
  { name: 'login', prepare: p => p.evaluate(() => { store.overlay = 'login'; rerender(); }) }
];

const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const shot of SHOTS) {
    const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 1 });
    await page.goto(clientUrl, { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('app'));
    await shot.prepare(page);
    await page.waitForTimeout(250);
    const file = join(outDir, `${shot.name}.png`);
    await page.screenshot({ path: file });
    console.log('  ✓', shot.name);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log('截图输出到', outDir);
