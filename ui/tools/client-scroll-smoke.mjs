import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const url = new URL('../../client/index.html', import.meta.url).href;

async function withPage(fn) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.evaluate(() => document.documentElement.classList.add('app'));
    await fn(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

test('every page scrolls and Ctrl+F keeps the search box focused', async () => {
  await withPage(async page => {
    for (const route of ['home', 'genres', 'playlists', 'settings', 'srvset']) {
      await page.evaluate(route => {
        go(route);
        document.querySelector('#content .page').insertAdjacentHTML('beforeend', '<div style="height:1200px"></div>');
      }, route);
      await page.mouse.move(680, 500);
      await page.mouse.wheel(0, 350);
      await page.waitForFunction(() => document.querySelector('#content .page').scrollTop > 0);
    }
    await page.evaluate(() => {
      store.search.q = '';
      GENRES.splice(0, GENRES.length, { id: 'jazz', t: '爵士', n: 12 });
    });
    await page.keyboard.press('Control+f');
    const search = page.locator('#q');
    assert.equal(await page.evaluate(() => store.route), 'search');
    assert.equal(await search.evaluate(el => document.activeElement === el), true);
    assert.equal(await page.locator('#content [data-act="searchq"][data-arg="爵士"]').count(), 1);
    const canceled = await search.evaluate(el => !el.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'f', ctrlKey: true, bubbles: true, cancelable: true
    })));
    assert.equal(canceled, true, 'Ctrl+F must cancel the native default while search is focused');
  });
});

test('the page head stays visible while the list scrolls', async () => {
  await withPage(async page => {
    await page.evaluate(() => {
      reindexSongs(SONGS, Array.from({ length: 300 }, (_, i) => ({
        id: `id-${i}`, t: `T${i}`, a: 'A', al: 'B', fmt: 'FLAC', q: '', d: 60
      })));
      go('library');
    });
    const head = page.locator('#content .page > .page-head');
    const before = await head.boundingBox();
    await page.mouse.move(680, 500);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(150);
    const after = await head.boundingBox();
    assert.ok(after.y <= before.y + 2 && after.y >= 0, 'the page head must stay pinned to the top');
    assert.ok(await page.locator('#content .page > .page-head [data-act]').count() > 0);
    const th = await page.locator('#content .tbl thead th').first().boundingBox();
    const hh = await head.boundingBox();
    assert.ok(th.y >= hh.y + hh.height - 2, 'the table header must not hide under the fixed head');
  });
});

test('detail pages show a compact bar after the cover scrolls away', async () => {
  await withPage(async page => {
    await page.evaluate(() => {
      reindexSongs(SONGS, Array.from({ length: 120 }, (_, i) => ({
        id: `id-${i}`, t: `T${i}`, a: 'A', al: 'B', fmt: 'FLAC', q: '', d: 60
      })));
      store.details['album:id-1'] = {
        album: { id: 'id-1', t: 'Album 1', a: 'A', coverId: null },
        tracks: SONGS.slice(0, 80).map(s => ({ id: s.id }))
      };
      go('album', { id: 'id-1' });
    });
    assert.equal(await page.locator('#content .dt-bar').isVisible(), false);
    await page.mouse.move(680, 500);
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#content .dt-bar').isVisible(), true, 'the compact bar appears once the cover scrolls away');
    assert.ok(await page.locator('#content .dt-bar [data-act]').count() > 0);
  });
});

test('the account menu closes on a second click, outside click or Escape', async () => {
  await withPage(async page => {
    const trigger = page.locator('.sb-user');
    const menu = page.locator('#win > .ctx');
    for (const dismiss of [
      () => trigger.click(),
      () => page.locator('#titlebar .tb-title').click(),
      () => page.keyboard.press('Escape')
    ]) {
      await trigger.click();
      assert.equal(await menu.count(), 1);
      await dismiss();
      assert.equal(await menu.count(), 0);
    }
    await trigger.click();
    await menu.locator('[data-act="login"]').click();
    await page.locator('.login [data-act="closeoverlay"]').click();
    assert.equal(await page.locator('.login').count(), 0);
    assert.equal(await menu.count(), 0);
  });
});
