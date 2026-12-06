// 从 icon.svg 生成 icon-1024.png、icon.ico 与 docs/icon/preview.png。
// 用法：node src-tauri/icons/build-icon.mjs
import { chromium } from '../../ui/tools/node_modules/playwright-core/index.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeDib, packIco } from './ico.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const SIZES = [16, 24, 32, 48, 64, 256];
const SMALL_MAX = 32;          // ≤ 32px 去掉辉光与投影
const PNG_FRAME = new Set([256]);

const svg = readFileSync(resolve(here, 'icon.svg'), 'utf8');
const smallSvg = svg
  .replace(/<g id="ambient">[\s\S]*?<\/g>/, '')
  .replace(' filter="url(#sh)"', '');

async function render(page, source, size, ss) {
  const url = 'data:image/svg+xml;base64,' + Buffer.from(source).toString('base64');
  return page.evaluate(async ({ url, size, ss }) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const big = document.createElement('canvas');
    big.width = big.height = size * ss;
    big.getContext('2d').drawImage(img, 0, 0, size * ss, size * ss);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(big, 0, 0, size, size);
    return {
      png: c.toDataURL('image/png'),
      rgba: Array.from(ctx.getImageData(0, 0, size, size).data),
    };
  }, { url, size, ss });
}

const toBuf = dataUrl => Buffer.from(dataUrl.split(',')[1], 'base64');

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage();

const pngs = {};
const frames = [];
for (const size of SIZES) {
  const source = size <= SMALL_MAX ? smallSvg : svg;
  const { png, rgba } = await render(page, source, size, size >= 256 ? 1 : 4);
  pngs[size] = png;
  frames.push({ size, data: PNG_FRAME.has(size) ? toBuf(png) : encodeDib(rgba, size) });
}
writeFileSync(resolve(here, 'icon.ico'), packIco(frames));

const big = await render(page, svg, 1024, 1);
writeFileSync(resolve(here, 'icon-1024.png'), toBuf(big.png));
pngs[1024] = big.png;

// 预览拼图：各尺寸在深色 / 浅色任务栏底上
const cell = (png, size) =>
  `<div class="cell"><img src="${png}" width="${size}" height="${size}"><span>${size}</span></div>`;
const strip = [256, 64, 48, 32, 24, 16].map(s => cell(pngs[s], s)).join('');
const html = `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;padding:32px;background:#f5f4f9;font:12px system-ui,"Segoe UI",sans-serif;color:#8d889b}
  .strip{display:flex;align-items:flex-end;gap:28px;padding:24px}
  .dark{background:#14121b}.light{background:#e9e7f0}
  .cell{display:flex;flex-direction:column;align-items:center;gap:6px}
  img{display:block}
</style><div class="strip dark">${strip}</div><div class="strip light">${strip}</div>`;
const sheet = await browser.newPage({ viewport: { width: 900, height: 500 }, deviceScaleFactor: 2 });
await sheet.setContent(html, { waitUntil: 'load' });
const previewDir = resolve(root, 'docs/icon');
mkdirSync(previewDir, { recursive: true });
await sheet.screenshot({ path: resolve(previewDir, 'preview.png'), fullPage: true });

await browser.close();
console.log('wrote icon.ico (' + SIZES.join('/') + ')、icon-1024.png、docs/icon/preview.png');
