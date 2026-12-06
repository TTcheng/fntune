// ICO 容器打包与解析（纯函数，无依赖）。
// 约定：小尺寸帧用 32 位 DIB，256 帧用 PNG。

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function encodeDib(rgba, size) {
  const xor = size * size * 4;
  const maskRow = Math.ceil(size / 32) * 4;
  const and = maskRow * size;
  const buf = Buffer.alloc(40 + xor + and); // AND 掩码保持全 0，透明度交给 alpha
  buf.writeUInt32LE(40, 0);          // biSize
  buf.writeInt32LE(size, 4);         // biWidth
  buf.writeInt32LE(size * 2, 8);     // biHeight = XOR + AND
  buf.writeUInt16LE(1, 12);          // biPlanes
  buf.writeUInt16LE(32, 14);         // biBitCount
  buf.writeUInt32LE(0, 16);          // biCompression = BI_RGB
  buf.writeUInt32LE(xor + and, 20);  // biSizeImage
  let o = 40;
  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      buf[o++] = rgba[i + 2];
      buf[o++] = rgba[i + 1];
      buf[o++] = rgba[i];
      buf[o++] = rgba[i + 3];
    }
  }
  return buf;
}

export function packIco(frames) {
  const n = frames.length;
  const header = Buffer.alloc(6 + n * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(n, 4);
  let offset = header.length;
  frames.forEach((f, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(f.size === 256 ? 0 : f.size, e);
    header.writeUInt8(f.size === 256 ? 0 : f.size, e + 1);
    header.writeUInt8(0, e + 2);
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(f.data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += f.data.length;
  });
  return Buffer.concat([header, ...frames.map(f => f.data)]);
}

export function parseIco(buf) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) {
    throw new Error('不是 ICO 文件');
  }
  const n = buf.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const e = 6 + i * 16;
    const length = buf.readUInt32LE(e + 8);
    const offset = buf.readUInt32LE(e + 12);
    const data = buf.subarray(offset, offset + length);
    out.push({
      size: buf.readUInt8(e) || 256,
      height: buf.readUInt8(e + 1) || 256,
      bitCount: buf.readUInt16LE(e + 6),
      length,
      offset,
      format: data.subarray(0, 8).equals(PNG_SIG) ? 'png' : 'dib',
    });
  }
  return out;
}
