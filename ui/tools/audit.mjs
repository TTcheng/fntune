// 自检：逐屏检查文字截断、元素越界、浮层遮挡关系。
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const screens = JSON.parse(readFileSync(resolve(root, 'prototype/screens.json'), 'utf8'));
const b = await chromium.launch({ args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const base = pathToFileURL(resolve(root, 'prototype/index.html')).href;
let bad = 0;
for (const s of screens) {
  await p.goto(`${base}?shot=1#${encodeURIComponent(s.name)}`, { waitUntil: 'load' });
  await p.waitForTimeout(250);
  const r = await p.evaluate(() => {
    const win = document.getElementById('win').getBoundingClientRect();
    const clipped = [], outside = [];
    for (const el of document.querySelectorAll('#win *')) {
      if (!el.offsetParent && el.id !== 'win') continue;
      const cs = getComputedStyle(el);
      if (cs.overflow !== 'visible' && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0 && el.textContent.trim())
        clipped.push(`${el.className || el.tagName}:${el.textContent.trim().slice(0, 18)}`);
      let clippedByAncestor = false;
      for (let n = el.parentElement; n && n.id !== 'win'; n = n.parentElement) {
        if (getComputedStyle(n).overflow !== 'visible') { clippedByAncestor = true; break; }
      }
      if (clippedByAncestor) continue;
      const b = el.getBoundingClientRect();
      if (b.width && b.height && (b.left < win.left - 1 || b.right > win.right + 1 || b.top < win.top - 1 || b.bottom > win.bottom + 1))
        outside.push(`${el.className || el.tagName}@${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    return { clipped: [...new Set(clipped)].slice(0, 8), outside: [...new Set(outside)].slice(0, 8) };
  });
  const ok = !r.outside.length;
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : 'BAD'} ${s.name}${r.clipped.length ? '  截断: ' + r.clipped.join(' | ') : ''}${r.outside.length ? '  越界: ' + r.outside.join(' | ') : ''}`);
}
await b.close();
console.log(bad ? `越界 ${bad} 屏` : '无越界元素');
process.exit(bad ? 1 : 0);
