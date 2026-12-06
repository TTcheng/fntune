import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeDib, packIco, parseIco } from './ico.mjs';

test('encodeDib 写出 40 字节 BITMAPINFOHEADER，高度为两倍', () => {
  const dib = encodeDib(new Uint8ClampedArray(2 * 2 * 4).fill(255), 2);
  assert.equal(dib.readUInt32LE(0), 40);
  assert.equal(dib.readInt32LE(4), 2);
  assert.equal(dib.readInt32LE(8), 4);
  assert.equal(dib.readUInt16LE(12), 1);
  assert.equal(dib.readUInt16LE(14), 32);
  assert.equal(dib.length, 40 + 16 + 8); // 头 + XOR(2x2x4) + AND(每行 4 字节 x 2 行)
});

test('encodeDib 把 RGBA 转成自下而上的 BGRA', () => {
  const rgba = new Uint8ClampedArray(4 * 4);
  rgba.set([255, 0, 0, 128], 0); // 图像左上角像素
  const dib = encodeDib(rgba, 2);
  const bottomRow = 40 + 2 * 4; // 图像第 0 行落在 XOR 区最后一行
  assert.deepEqual([...dib.subarray(bottomRow, bottomRow + 4)], [0, 0, 255, 128]);
});

test('packIco / parseIco 往返：尺寸、位深、格式', () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(8),
  ]);
  const dib = encodeDib(new Uint8ClampedArray(16 * 16 * 4), 16);
  const ico = packIco([{ size: 16, data: dib }, { size: 256, data: png }]);
  const frames = parseIco(ico);
  assert.equal(frames.length, 2);
  assert.deepEqual(frames.map(f => f.size), [16, 256]);
  assert.deepEqual(frames.map(f => f.format), ['dib', 'png']);
  assert.equal(frames[0].bitCount, 32);
  assert.equal(ico.readUInt8(6 + 16), 0); // 256 帧的宽高字段写 0
});

test('parseIco 拒绝非 ICO 数据', () => {
  assert.throws(() => parseIco(Buffer.alloc(32)), /不是 ICO/);
});
