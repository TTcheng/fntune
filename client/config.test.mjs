/* 打包配置回归（纯 Node，不需要浏览器）：node --test client/config.test.mjs
 * 症状：Tauri 会给 style-src 追加 nonce，而 CSP 一旦出现 nonce，'unsafe-inline' 就失效，
 * 运行时写在 style="..." 里的尺寸/渐变/栅格列全部不生效（歌手、风格等页面与原型明显不同）。
 * 判据：CSP 保留 'unsafe-inline'，且禁止 Tauri 改写 style-src。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const conf = JSON.parse(readFileSync(join(dir, '../src-tauri/tauri.conf.json'), 'utf8'));
const security = (conf.app && conf.app.security) || {};

test('CSP 允许内联 style 属性生效', () => {
  const csp = String(security.csp || '');
  const styleSrc = csp.split(';').map(s => s.trim()).find(s => s.startsWith('style-src')) || '';
  assert.match(styleSrc, /'unsafe-inline'/, 'CSP 的 style-src 需要 unsafe-inline');
  const dis = security.dangerousDisableAssetCspModification;
  const disabled = dis === true || (Array.isArray(dis) && dis.includes('style-src'));
  assert.ok(disabled, '必须禁止 Tauri 给 style-src 注入 nonce，否则 unsafe-inline 会被忽略');
});
