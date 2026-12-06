import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIco } from './ico.mjs';

test('icon.svg 是自包含的 1024 视图，且带 ambient / sh 标记', () => {
  const svg = readFileSync(new URL('./icon.svg', import.meta.url), 'utf8');
  assert.match(svg, /viewBox="0 0 1024 1024"/);
  assert.match(svg, /<g id="ambient">/);
  assert.match(svg, /filter="url\(#sh\)"/);
  assert.doesNotMatch(svg, /https?:\/\/(?!www\.w3\.org)/); // 无外部资源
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
