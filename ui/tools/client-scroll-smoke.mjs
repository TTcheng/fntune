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

test('page headers stay put and Ctrl+F keeps the search box focused', async () => {
  await withPage(async page => {
    // 首页仍然是整页滚动
    await page.evaluate(() => {
      go('home');
      document.querySelector('#content .page').insertAdjacentHTML('beforeend', '<div style="height:1200px"></div>');
    });
    await page.mouse.move(680, 500);
    await page.mouse.wheel(0, 350);
    await page.waitForFunction(() => document.querySelector('#content .page').scrollTop > 0);

    // 其余页面：页头固定，滚轮只推动条目区
    for (const route of ['genres', 'playlists', 'settings', 'srvset']) {
      const box = await page.evaluate(route => {
        go(route);
        const p = document.querySelector('#content .page');
        const sc = p.querySelector('.pbody:not(.sub)') || p.querySelector('.set .pane');
        if (sc.scrollHeight <= sc.clientHeight + 1) sc.insertAdjacentHTML('beforeend', '<div style="height:1200px"></div>');
        const r = sc.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(100, r.height / 2)) };
      }, route);
      await page.mouse.move(box.x, box.y);
      await page.mouse.wheel(0, 350);
      await page.waitForFunction(route => {
        const p = document.querySelector('#content .page');
        const sc = p.querySelector('.pbody:not(.sub)') || p.querySelector('.set .pane');
        return p.scrollTop === 0 && sc.scrollTop > 0;
      }, route);
      assert.equal(await page.evaluate(route => {
        const p = document.querySelector('#content .page');
        return p.classList.contains('split') && p.querySelector('.page-head').getBoundingClientRect().top === 60;
      }, route), true, route + ' 页头不应跟着滚动');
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
