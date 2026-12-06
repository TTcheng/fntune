import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(new URL('../../client/index.html', import.meta.url).href);
  await page.evaluate(() => document.documentElement.classList.add('app'));
  for (const route of ['home', 'genres', 'playlists', 'settings', 'srvset']) {
    await page.evaluate(route => {
      go(route);
      document.querySelector('#content .page').insertAdjacentHTML('beforeend', '<div style="height:1200px"></div>');
    }, route);
    await page.mouse.move(680, 500);
    await page.mouse.wheel(0, 350);
    await page.waitForFunction(() => document.querySelector('#content .page').scrollTop > 0);
  }
  await page.keyboard.press('Control+f');
  const search = page.locator('#q');
  assert.equal(await page.evaluate(() => store.route), 'search');
  assert.equal(await search.evaluate(el => document.activeElement === el), true);
  const canceled = await search.evaluate(el => !el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'f', ctrlKey: true, bubbles: true, cancelable: true
  })));
  assert.equal(canceled, true, 'Ctrl+F must cancel the native default while search is focused');
} finally {
  await browser.close();
}
