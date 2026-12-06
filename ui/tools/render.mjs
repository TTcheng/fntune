// 把 prototype/index.html 的每个屏渲染成 2x PNG（2880×1800），并生成总览图。
// 用法：node tools/render.mjs [屏名...]   不带参数则渲染全部。
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'prototype/png');
mkdirSync(out, { recursive: true });

const screens = JSON.parse(readFileSync(resolve(root, 'prototype/screens.json'), 'utf8'));
const want = process.argv.slice(2);
const list = want.length ? screens.filter(s => want.includes(s.name)) : screens;
if (!list.length) { console.error('没有匹配的屏：' + want.join(', ')); process.exit(2); }

const browser = await chromium.launch({ args: ['--no-sandbox', '--font-render-hinting=none'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', e => errors.push(`${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

const base = pathToFileURL(resolve(root, 'prototype/index.html')).href;
let bad = 0;
for (const s of list) {
  const url = `${base}?shot=1#${encodeURIComponent(s.name)}`;
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  await page.waitForTimeout(350);
  const file = resolve(out, `${s.name}.png`);
  await page.screenshot({ path: file });
  const dim = await page.evaluate(() => { const r = document.getElementById('win').getBoundingClientRect(); return [r.width, r.height]; });
  const ok = dim[0] === 1440 && dim[1] === 900;
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : 'BAD'} ${s.name}  win=${dim.join('x')}  -> prototype/png/${s.name}.png`);
}
await browser.close();

if (errors.length) { console.error('页面报错：\n' + errors.join('\n')); bad++; }
console.log(bad ? `失败 ${bad} 项` : `完成 ${list.length} 张，输出 prototype/png/`);
process.exit(bad ? 1 : 0);
