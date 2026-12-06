import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIco } from './ico.mjs';

test('icon.svg 是自包含的 1024 视图，且没有不透明底板', () => {
  const svg = readFileSync(new URL('./icon.svg', import.meta.url), 'utf8');
  assert.match(svg, /viewBox="0 0 1024 1024"/);
  assert.doesNotMatch(svg, /https?:\/\/(?!www\.w3\.org)/); // 无外部资源
  assert.doesNotMatch(svg, /id="(plate|rim|ambient)"/);   // 透明背景：无底板、无描边、无辉光
  assert.doesNotMatch(svg, /#(ffffff|34303f|15121b)/i);   // 无白色音符、无深色底板
});

test('icon.ico 含六个尺寸帧，格式与位深正确', () => {
  const frames = parseIco(readFileSync(new URL('../../src-tauri/icons/icon.ico', import.meta.url)));
  assert.deepEqual(frames.map(f => f.size), [16, 24, 32, 48, 64, 256]);
  assert.deepEqual(frames.map(f => f.format), ['dib', 'dib', 'dib', 'dib', 'dib', 'png']);
  for (const f of frames) {
    assert.equal(f.bitCount, 32);
    assert.ok(f.length > 500, `${f.size}px 帧过小`);
  }
});

test('icon-1024.png 是 1024x1024 的 PNG', () => {
  const png = readFileSync(new URL('./icon-1024.png', import.meta.url));
  assert.equal(png.readUInt32BE(16), 1024);
  assert.equal(png.readUInt32BE(20), 1024);
});

test('client/app-icon.svg 与 icon.svg 完全一致（标题栏左上角用）', () => {
  const src = readFileSync(new URL('./icon.svg', import.meta.url), 'utf8');
  const copy = readFileSync(new URL('../../client/app-icon.svg', import.meta.url), 'utf8');
  assert.equal(copy, src);
});

test('标题栏左上角引用 app-icon.svg，且仍是可点击的首页入口', () => {
  const app = readFileSync(new URL('../../client/app.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../../client/index.html', import.meta.url), 'utf8');
  assert.match(app, /<img class="tb-icon" src="app-icon\.svg"[^>]*data-act="nav" data-arg="home"/);
  assert.match(html, /\.tb-icon\{[^}]*\}/);
});
