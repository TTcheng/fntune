/* 网格虚拟化回归（需要 Chromium）：node --test client/gridvirt.test.mjs
 * 症状：网格只按批追加、从不回收，十万级曲库会把 DOM 铺满；滚动高度也只有已渲染的那几行。
 * 判据：只渲染视口 ± 预渲染行；用上下占位撑出完整滚动高度；深滚动后窗口前移，
 *       触底能看到最后一项；窗口缩放后行高重算，滚动高度跟着变。 */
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
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 894 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + join(dir, 'index.html'), { waitUntil: 'load' });
  await page.evaluate(() => {
    document.documentElement.classList.add('app');
    // 页面内快照：滚动/缩放后的断言也用它
    window.__gridSnap = () => {
      const p = document.querySelector('#content .page');
      const sc = p && (p.querySelector('.pbody:not(.sub)') || p);
      const cells = p ? [...p.querySelectorAll('.grid .cell')] : [];
      const gaps = p ? [...p.querySelectorAll('.gv-gap')].map(g => Math.round(g.getBoundingClientRect().height)) : [];
      return {
        scrollTop: sc ? Math.round(sc.scrollTop) : 0,
        scrollH: sc ? Math.round(sc.scrollHeight) : 0,
        clientH: sc ? Math.round(sc.clientHeight) : 0,
        cells: cells.length,
        ids: cells.map(c => c.dataset.arg),
        gaps
      };
    };
  });
  return { browser, page, errors };
}

const snapshot = () => window.__gridSnap();

test('专辑网格：窗口化渲染、深滚动换窗、触底与缩放', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    await page.evaluate(() => {
      ALBUMS.length = 0;
      for (let i = 0; i < 2000; i++) {
        ALBUMS.push({ id: 'g' + i, t: '合成专辑 ' + i, a: '合成歌手', y: '2024', n: 10, fmt: 'FLAC', q: '', pal: PALS[0], coverId: null });
      }
      store.albums.view = 'grid';
      store.albums.chip = 'all';
      go('albums');
    });
    await page.waitForTimeout(200);

    const top = await page.evaluate(snapshot);
    assert.ok(top.scrollH > 40000, '虚拟网格应撑出完整滚动高度，实际 ' + top.scrollH);
    assert.ok(top.cells < 150, '只应渲染可视窗口，实际 ' + top.cells + ' 个');
    assert.ok(top.cells > 0, '应渲染出可见单元');
    assert.equal(top.gaps.length, 2, '应有上下两个占位块');
    assert.equal(top.ids[0], 'g0', '顶部应从第一项开始');
    assert.equal(top.gaps[0], 0, '顶部占位在未滚动时应为 0');
    assert.ok(top.gaps[1] > 1000, '底部占位应撑起剩余项');

    // 深滚动：窗口前移，但仍只保留一个有限窗口
    await page.evaluate(() => { window.__gridPage = document.querySelector('#content .page'); });
    const deep = await page.evaluate(async () => {
      const sc = document.querySelector('#content .page .pbody:not(.sub)');
      sc.scrollTop = 20000;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 120));
      return { ...window.__gridSnap(), samePage: window.__gridPage === document.querySelector('#content .page') };
    });
    assert.equal(deep.samePage, true, '滚动时不应整页重绘');
    assert.ok(deep.scrollTop > 10000, '应已滚到中部，实际 ' + deep.scrollTop);
    assert.notEqual(deep.ids[0], 'g0', '中部窗口不应仍从第一项开始');
    assert.ok(deep.cells < 150, '深滚动后窗口大小仍应受限，实际 ' + deep.cells);
    assert.ok(deep.gaps[0] > 0, '深滚动后顶部占位应大于 0');
    assert.ok(Math.abs(deep.scrollH - top.scrollH) <= 2, '换窗不应改变总滚动高度');

    const nums = deep.ids.map(s => parseInt(String(s).replace(/^g/, ''), 10));
    assert.ok(nums.every(n => Number.isFinite(n)), '单元 id 应可解析');
    const holes = nums.slice(1).filter((n, i) => n !== nums[i] + 1).length;
    assert.equal(holes, 0, '窗口内单元应连续，无空洞');

    // 触底：最后一项必须出现
    const bottom = await page.evaluate(async () => {
      const sc = document.querySelector('#content .page .pbody:not(.sub)');
      sc.scrollTop = sc.scrollHeight;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 120));
      return window.__gridSnap();
    });
    assert.equal(bottom.ids[bottom.ids.length - 1], 'g1999', '触底应渲染最后一项');
    assert.ok(bottom.gaps[1] <= 2, '触底后底部占位应归零');

    // 窗口变窄 → 单元变小 → 总滚动高度应变小（行高重算）
    await page.setViewportSize({ width: 900, height: 700 });
    await page.waitForTimeout(250);
    const resized = await page.evaluate(snapshot);
    assert.ok(resized.scrollH < bottom.scrollH - 1000, '缩放后应重算行高并更新滚动高度');
    assert.ok(resized.cells < 150, '缩放后窗口大小仍应受限');

    // 网格 / 表格来回切换：窗口状态不串、页面不报错
    const toggled = await page.evaluate(async () => {
      ACT.albumview('list');
      await new Promise(r => requestAnimationFrame(r));
      const table = !!document.querySelector('#content .tbl');
      const noWrap = !document.querySelector('#content .gridwrap');
      ACT.albumview('grid');
      await new Promise(r => requestAnimationFrame(r));
      const snap = window.__gridSnap();
      return { table, noWrap, grid: !!document.querySelector('#content .gridwrap'), cells: snap.cells };
    });
    assert.equal(toggled.table, true, '切到列表应渲染表格');
    assert.equal(toggled.noWrap, true, '切到列表不应残留网格占位');
    assert.equal(toggled.grid, true, '切回网格应重新渲染窗口');
    assert.ok(toggled.cells > 0 && toggled.cells < 150, '切回网格仍是窗口化渲染');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('歌单 / 搜索专辑 / 收藏专辑网格同样窗口化', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    // 歌单页
    const playlists = await page.evaluate(async () => {
      store.playlists.length = 0;
      for (let i = 0; i < 1200; i++) {
        store.playlists.push({ id: 'p' + i, t: '歌单 ' + i, songs: [], n: 0, pal: PALS[0], coverId: null });
      }
      go('playlists');
      await new Promise(r => requestAnimationFrame(r));
      const top = window.__gridSnap();
      const sc = document.querySelector('#content .page .pbody:not(.sub)');
      sc.scrollTop = 10000;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 100));
      return { top, deep: window.__gridSnap() };
    });
    assert.ok(playlists.top.scrollH > 10000, '歌单网格应撑出完整滚动高度');
    assert.ok(playlists.top.cells < 150, '歌单网格只应渲染可视窗口');
    assert.equal(playlists.top.ids[0], 'p0');
    assert.notEqual(playlists.deep.ids[0], 'p0', '歌单网格深滚动应换窗');

    // 搜索结果「专辑」tab
    const search = await page.evaluate(async () => {
      const albums = [];
      for (let i = 0; i < 1200; i++) {
        albums.push({ id: 'sa' + i, t: '搜索专辑 ' + i, a: '歌手', y: '2024', n: 8, fmt: 'FLAC', q: '', pal: PALS[0], coverId: null });
      }
      store.search.q = '合';
      store.search.tab = 'albums';
      store.searchResult = { tracks: [], albums, artists: [], playlists: [] };
      go('search');
      await new Promise(r => requestAnimationFrame(r));
      return window.__gridSnap();
    });
    assert.ok(search.scrollH > 10000, '搜索专辑网格应撑出完整滚动高度');
    assert.ok(search.cells > 0 && search.cells < 150, '搜索专辑网格只应渲染可视窗口');
    assert.equal(search.ids[0], 'sa0');

    // 收藏页「专辑」tab（按收藏曲目的 alId 聚合）
    const favorites = await page.evaluate(async () => {
      for (let i = 0; i < 1200; i++) {
        ALBUMS.push({ id: 'fa' + i, t: '收藏专辑 ' + i, a: '歌手', y: '2024', n: 5, fmt: 'FLAC', q: '', pal: PALS[0], coverId: null });
        SONGS.push({ id: 'fs' + i, alId: 'fa' + i, t: '曲 ' + i, a: '歌手', al: '收藏专辑 ' + i, d: 100, fmt: 'FLAC', q: '', size: '' });
      }
      store.favs = new Set(SONGS.filter(s => /^fs/.test(s.id)).map(s => s.id));
      go('favorites', { tab: 'albums' });
      await new Promise(r => requestAnimationFrame(r));
      const top = window.__gridSnap();
      const sc = document.querySelector('#content .page .pbody:not(.sub)');
      sc.scrollTop = 10000;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 100));
      return { top, deep: window.__gridSnap() };
    });
    assert.ok(favorites.top.scrollH > 10000, '收藏专辑网格应撑出完整滚动高度');
    assert.ok(favorites.top.cells < 150, '收藏专辑网格只应渲染可视窗口');
    assert.equal(favorites.top.ids[0], 'fa0');
    assert.notEqual(favorites.deep.ids[0], 'fa0', '收藏专辑网格深滚动应换窗');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('歌手网格同样窗口化', { skip }, async () => {
  const { browser, page, errors } = await openPage();
  try {
    await page.evaluate(() => {
      ARTISTS.length = 0;
      for (let i = 0; i < 1200; i++) {
        ARTISTS.push({ id: 'ar' + i, name: 'S' + String(i).padStart(4, '0'), albums: 1, songs: 1, pal: PALS[0], bio: '' });
      }
      store.artists.sort = 'name';
      go('artists');
    });
    await page.waitForTimeout(200);
    const top = await page.evaluate(snapshot);
    assert.ok(top.scrollH > 20000, '歌手网格应撑出完整滚动高度，实际 ' + top.scrollH);
    assert.ok(top.cells > 0 && top.cells < 150, '歌手网格只应渲染可视窗口，实际 ' + top.cells);
    assert.equal(top.ids[0], 'S0000');

    const deep = await page.evaluate(async () => {
      const sc = document.querySelector('#content .page .pbody:not(.sub)');
      sc.scrollTop = 12000;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 120));
      return window.__gridSnap();
    });
    assert.ok(deep.scrollTop > 8000, '歌手网格应可滚到中部');
    assert.notEqual(deep.ids[0], 'S0000', '中部窗口应前移');
    assert.ok(deep.cells < 150, '深滚动后窗口仍应受限');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
