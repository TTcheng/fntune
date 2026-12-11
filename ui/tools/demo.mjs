/* demo.mjs — 录制演示动图（docs/demo.webm + 可移植的 docs/demo.gif）
 *
 * 用法（在 ui/tools/ 下）：
 *   npm install && npx playwright-core install chromium
 *   node demo.mjs            # → ../../docs/demo.webm + ../../docs/demo.gif
 *
 * 需要 ffmpeg（用于 webm → gif）。没有 ffmpeg 时只产出 webm。
 *
 * 注：README 顶部改用静态截图 + webm 链接了 —— GIF 只有 256 色，在 880px 宽度下
 * 怎么调都比不过 PNG；demo.gif 留着给不支持 webm 的地方用。
 */
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = join(root, 'docs');
const tmp = join(docs, '.demo-tmp');
const clientUrl = 'file://' + join(root, 'client/index.html');

const wait = (page, ms) => page.waitForTimeout(ms);

mkdirSync(docs, { recursive: true });
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: tmp, size: { width: 1280, height: 800 } }
});
const page = await context.newPage();
await page.goto(clientUrl, { waitUntil: 'load' });
await page.evaluate(() => document.documentElement.classList.add('app'));

// 首页 → 音乐库 → 滚动 → 更多菜单 → 搜索 → 沉浸播放页
await wait(page, 1400);
await page.evaluate(() => go('library'));
await wait(page, 900);
await page.evaluate(() => { const b = document.querySelector('#content .pbody'); if (b) b.scrollTop = 220; });
await wait(page, 700);
await page.click('tr[data-song="s1"] [data-act="more"]');
await wait(page, 1200);
await page.keyboard.press('Escape');
await page.evaluate(() => { store.search.q = '潮汐'; runSearch('潮汐'); go('search', {}, 'search'); });
await wait(page, 1400);
await page.evaluate(() => { store.overlay = 'player'; rerender(); });
await wait(page, 1800);

await context.close();
await browser.close();

const shot = join(tmp, (await import('node:fs')).readdirSync(tmp).find(f => f.endsWith('.webm')));
const webm = join(docs, 'demo.webm');
const gif = join(docs, 'demo.gif');
execFileSync('cp', [shot, webm]);
rmSync(tmp, { recursive: true, force: true });
console.log('已生成', webm);

try {
  // 880 宽 = README 的显示宽度（1:1，不再二次缩放）；dither=none 保住文字边缘，
  // 抖动噪点比省下的调色板更刺眼（实测 PSNR 37dB，bayer 抖动只有 33dB）。
  execFileSync('ffmpeg', [
    '-y', '-i', webm,
    '-vf', 'fps=15,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none',
    '-loop', '0', gif
  ], { stdio: 'inherit' });
  console.log('已生成', gif);
} catch (e) {
  console.log('未找到 ffmpeg，跳过 gif（webm 仍可用）');
}
