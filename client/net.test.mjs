/* net.test.mjs — net.js 纯函数自检（node --test client/net.test.mjs，无框架） */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, 'net.js'), 'utf8');

/* net.js 是浏览器 IIFE；在 node 里以最小 DOM stub 加载，仅导出纯函数部分 */
const sandbox = `const window={__TAURI__:null};const document={querySelector:()=>null};${src}
;module.exports={parseAddress:FN.parseAddress,serverSort:FN.serverSort,stripCoverPrefix:FN.stripCoverPrefix,envelopeErrorIs:FN.envelopeError,qualityOf:FN.qualityOf?null:null,mapTrack:FN.mapTrack};`;
const mod = await import('data:text/javascript;base64,' + Buffer.from(sandbox).toString('base64')).catch(e => {
  // data: URL 里不能有 module.exports —— 换个思路：直接 eval
  return null;
});
// 用 eval 提取（IIFE 返回值挂在 window 上的是 FN，这里手动执行并截取）
const PALS_STUB = [['#000000', '#ffffff']];
const fn = new Function('window', 'document', 'PALS', 'hash', src + '\n;return FN;')(
  { __TAURI__: null, addEventListener: () => {} },
  { querySelector: () => null },
  PALS_STUB,
  () => 0
);
const { parseAddress, connectionType, classifyResolvedIps, serverSort, stripCoverPrefix, envelopeError, mapTrack, mapAlbum, mediaUrl, coverUrl, recentAlbums } = fn;

/* 歌曲信息 / 文件名 / 剪贴板这几组要真实 DOM 与 mmss，另起一个沙箱 */
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
let copiedValue = null;
const fakeDoc = {
  el: null,
  createElement() {
    const el = { value: '', style: { cssText: '' }, setAttribute() { }, select() { }, setSelectionRange() { } };
    this.el = el;
    return el;
  },
  body: { appendChild() { }, removeChild() { } },
  execCommand(cmd) { if (cmd === 'copy' && fakeDoc.el) copiedValue = fakeDoc.el.value; return true; }
};
const fn2 = new Function('window', 'document', 'PALS', 'hash', 'mmss', src + '\n;return FN;')(
  { __TAURI__: null, addEventListener: () => { } },
  fakeDoc,
  PALS_STUB,
  () => 0,
  mmss
);
const { fileNameOf, trackInfoRows, copyText } = fn2;

test('parseAddress: 合法输入', () => {
  assert.deepEqual({ ...parseAddress('192.0.2.10:5666'), base: 'https://192.0.2.10:5667' }, { ok: true, host: '192.0.2.10', port: 5666, apiPort: 5667, scheme: '', base: 'https://192.0.2.10:5667' });
  assert.equal(parseAddress('nas.local:5667').base, 'https://nas.local:5667');
  assert.equal(parseAddress('https://nas.local:5667').base, 'https://nas.local:5667');
  assert.equal(parseAddress('nas.local').base, 'https://nas.local:5667');
  assert.equal(parseAddress('[::1]:5666').base, 'https://[::1]:5667');
});

test('parseAddress: 拒绝非法输入', () => {
  for (const bad of ['', ' ', 'nas.local/music', 'nas.local?q=1', 'ftp://x', 'nas.local:0', 'nas.local:99999', 'https://u:p@nas.local', 'a b.c']) {
    assert.equal(parseAddress(bad).ok, false, `should reject: ${JSON.stringify(bad)}`);
  }
});

test('connectionType classifies the configured address without assuming a DNS route', () => {
  for (const [address, type] of [
    ['127.0.0.1', '本机'], ['[::1]', '本机'], ['localhost.', '本机'],
    ['10.1.2.3', '局域网'], ['172.16.0.1', '局域网'], ['192.168.0.1', '局域网'],
    ['[fd00::1]', '局域网'], ['[fe80::1]', '局域网'], ['[::ffff:127.0.0.1]', '本机'],
    ['nas', '域名连接'], ['nas.local', '域名连接'], ['nas.home.arpa', '域名连接'],
    ['8.8.8.8', '公网地址'], ['[2606:4700::1111]', '公网地址'], ['nas.example.com', '域名连接']
  ]) assert.equal(connectionType(parseAddress(address).base), type, address);
  assert.equal(connectionType(''), '');
});

test('DNS answers classify private, public, mixed and unresolved endpoints', () => {
  assert.equal(classifyResolvedIps(['192.168.0.1', 'fd00::1']), '局域网');
  assert.equal(classifyResolvedIps(['8.8.8.8', '2606:4700::1111']), '公网地址');
  assert.equal(classifyResolvedIps(['192.168.0.1', '8.8.8.8']), '混合地址');
  assert.equal(classifyResolvedIps(['127.0.0.1', '::1']), '本机');
  assert.equal(classifyResolvedIps([]), '域名连接');
});

test('serverSort: 别名映射与白名单', () => {
  assert.deepEqual(serverSort('createdAt', 'desc'), { field: 'newTrackAddedAt', order: 'desc' });
  assert.deepEqual(serverSort('trackNumber'), { field: 'trackNo', order: 'asc' });
  assert.deepEqual(serverSort('releaseYear', 'desc'), { field: 'releaseYear', order: 'desc' });
  assert.equal(serverSort('hacker;drop'), null);
  assert.equal(serverSort('name', 'sideways'), null);
});

test('stripCoverPrefix: 剥离 track_/album_/artist_ 前缀', () => {
  assert.equal(stripCoverPrefix('track_123'), '123');
  assert.equal(stripCoverPrefix('album_abc'), 'abc');
  assert.equal(stripCoverPrefix('artist_x9'), 'x9');
  assert.equal(stripCoverPrefix('plain'), 'plain');
  assert.equal(stripCoverPrefix('track_'), null);
  assert.equal(stripCoverPrefix(''), null);
  assert.equal(stripCoverPrefix(null), null);
});

test('envelopeError: 错误码映射', async () => {
  assert.equal((await Promise.resolve(envelopeError(99999))).message.includes('会话已过期'), true);
  assert.equal(envelopeError(120001).message.includes('重新登录'), true);
  assert.equal(envelopeError(42, 'boom').message, 'boom');
});

test('mapTrack: 服务端 → mock 形状', () => {
  const m = mapTrack({
    guid: 'g1', title: '潮汐之间', duration: 244000, isCue: false, coverId: 'track_c1',
    artists: [{ name: '林深见鹿' }, { name: '苏晚' }], album: { guid: 'a1', name: '潮汐之间', coverId: 'album_c1' },
    audioSpec: { format: 'flac', size: 50541334, sampleRate: 96000, bitDepth: 24, bitrate: 1659000, codec: 'flac' }
  });
  assert.equal(m.id, 'g1');
  assert.equal(m.t, '潮汐之间');
  assert.equal(m.a, '林深见鹿 / 苏晚');
  assert.equal(m.al, '潮汐之间');
  assert.equal(m.d, 244);
  assert.equal(m.fmt, 'FLAC');
  assert.equal(m.q, '24bit/96kHz');
  assert.equal(m.size.startsWith('48.2'), true);
  assert.equal(m.cue, false);
  assert.equal(m.coverId, 'track_c1');
});

test('mapAlbum: 年份与计数', () => {
  const m = mapAlbum({ guid: 'a1', name: 'X', artists: [{ name: 'A' }], originalReleaseYear: 2024, trackCount: 8 });
  assert.equal(m.y, '2024');
  assert.equal(m.n, 8);
  assert.equal(m.id, 'a1');
});

test('mapAlbum: 保留服务端入库时间字段', () => {
  assert.equal(mapAlbum({ guid: 'a2', name: 'Y', newTrackAddedAt: 1700000000 }).addedAt, 1700000000);
  assert.equal(mapAlbum({ guid: 'a3', name: 'Z', createdAt: '2026-12-01T00:00:00Z' }).addedAt, '2026-12-01T00:00:00Z');
  assert.equal(mapAlbum({ guid: 'a4', name: 'W' }).addedAt, null);
});

test('recentAlbums: 按入库时间排序并统计本周', () => {
  const now = Date.UTC(2026, 11, 14);
  const day = 86400000;
  const list = [
    { id: 'old', addedAt: (now - 30 * day) / 1000 },  // 秒
    { id: 'new', addedAt: now - 1 * day },            // 毫秒
    { id: 'mid', addedAt: now - 3 * day }
  ];
  const r = recentAlbums(list, { now, days: 7, limit: 2 });
  assert.equal(r.total, 3);
  assert.equal(r.weekCount, 2);
  assert.deepEqual(r.list.map(a => a.id), ['new', 'mid'], '按入库时间从新到旧');
});

test('recentAlbums: 没有入库时间时回退原顺序，不编造本周数', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const r = recentAlbums(list, { now: Date.UTC(2026, 11, 14), limit: 2 });
  assert.equal(r.weekCount, null);
  assert.deepEqual(r.list.map(a => a.id), ['a', 'b']);
});

test('recentAlbums: 只有历史日期时本周为 0，但仍给最新 N 张', () => {
  const now = Date.UTC(2026, 11, 14);
  const day = 86400000;
  const list = [
    { id: 'older', addedAt: now - 60 * day },
    { id: 'latest', addedAt: now - 40 * day }
  ];
  const r = recentAlbums(list, { now, days: 7, limit: 6 });
  assert.equal(r.weekCount, 0);
  assert.deepEqual(r.list.map(a => a.id), ['latest', 'older']);
});

test('mediaUrl / coverUrl', () => {
  assert.equal(mediaUrl('g/1'), 'http://fnmedia.localhost/track/g%2F1');
  // 实测：coverId 必须带 track_/album_ 前缀，服务端忽略 size
  assert.equal(coverUrl('album_c7'), 'http://fnmedia.localhost/cover?coverId=album_c7');
  assert.equal(coverUrl('track_abc'), 'http://fnmedia.localhost/cover?coverId=track_abc');
  assert.equal(coverUrl(null), null);
});

test('parseLRC: 时间戳与文本', () => {
  const lrc = '[00:00.000] 作词 : 汪峰\n[00:33.610]别哭我亲爱的人\n[01:05.50]第二行';
  const out = fn.parseLRC(lrc);
  assert.equal(out.length, 3);
  assert.equal(out[0][0], 0);
  assert.equal(out[0][1], '作词 : 汪峰');
  assert.ok(Math.abs(out[1][0] - 33.61) < 0.001);
  assert.equal(out[1][1], '别哭我亲爱的人');
  assert.ok(Math.abs(out[2][0] - 65.5) < 0.001);
  assert.equal(out[2][1], '第二行');
});

/* ============ 歌曲「更多」菜单用到的三个纯函数 ============ */
test('fileNameOf: 优先取服务端 audioSpec.path 的真实文件名', () => {
  assert.equal(fileNameOf({ t: '潮汐之间', spec: { path: '/nas/music/林深见鹿/潮汐之间.flac' } }), '潮汐之间.flac');
  assert.equal(fileNameOf({ t: 'x', spec: { path: 'D:\\Music\\专辑\\01 夜航船.flac' } }), '01 夜航船.flac');
  assert.equal(fileNameOf({ t: 'x', path: '/nas/a/b.m4a' }), 'b.m4a');
});

test('fileNameOf: 没有路径就用标题 + 容器后缀；拿不准容器就不给后缀', () => {
  assert.equal(fileNameOf({ t: '潮汐之间', fmt: 'FLAC' }), '潮汐之间.flac');
  assert.equal(fileNameOf({ t: '纸飞机', fmt: 'M4A' }), '纸飞机.m4a');
  assert.equal(fileNameOf({ t: '夜航船', fmt: 'DSD' }), '夜航船');
  assert.equal(fileNameOf({ t: '夜航船', spec: { codec: 'flac' } }), '夜航船.flac');
  assert.equal(fileNameOf(null), '');
});

test('trackInfoRows: 只写真实字段，不编造 /nas/music/… 路径', () => {
  const rows = trackInfoRows({
    id: 'g1', guid: 'g1', t: '潮汐之间', a: '林深见鹿', al: '潮汐之间',
    d: 244, fmt: 'FLAC', q: '24bit/96kHz', size: '48.2 MB',
    spec: { path: '/nas/music/潮汐之间.flac', sampleRate: 96000, bitDepth: 24, bitrate: 1659000 }
  });
  const map = Object.fromEntries(rows);
  assert.equal(map['歌曲'], '潮汐之间');
  assert.equal(map['歌手'], '林深见鹿');
  assert.equal(map['专辑'], '潮汐之间');
  assert.equal(map['时长'], '4:04');
  assert.equal(map['格式'], 'FLAC');
  assert.equal(map['音质'], '24bit/96kHz');
  assert.equal(map['大小'], '48.2 MB');
  assert.equal(map['采样率'], '96 kHz');
  assert.equal(map['位深'], '24 bit');
  assert.equal(map['码率'], '1.7 Mbps');
  assert.equal(map['文件名'], '潮汐之间.flac');
  assert.equal(map['文件路径'], '/nas/music/潮汐之间.flac');
  assert.equal(map['GUID'], 'g1');
  // 关键：不能出现「歌手/标题」拼出来的假路径
  assert.ok(!rows.some(r => String(r[1]).includes('/nas/music/林深见鹿/')), JSON.stringify(rows));
});

test('trackInfoRows: 服务端没给的字段就不写这一行', () => {
  const labels = trackInfoRows({ t: 'x', a: 'y', d: 0, fmt: 'MP3' }).map(r => r[0]);
  for (const gone of ['文件路径', '采样率', '位深', '码率', 'GUID', '入库时间']) {
    assert.ok(!labels.includes(gone), `不该出现「${gone}」：${labels.join(',')}`);
  }
  assert.ok(labels.includes('文件名'));
});

test('copyText: 真的把内容写进剪贴板（execCommand 路径）', async () => {
  copiedValue = null;
  assert.equal(await copyText('潮汐之间.flac'), true);
  assert.equal(copiedValue, '潮汐之间.flac');
});

test('copyText: 空内容不复制', async () => {
  copiedValue = null;
  assert.equal(await copyText(''), false);
  assert.equal(await copyText(null), false);
  assert.equal(copiedValue, null);
});

test('parseLRC: 多时间戳与无时间戳行', () => {
  const out = fn.parseLRC('[00:01.00][00:05.00]重复句\n没有时间戳\n[00:10.00]后面');
  assert.equal(out.length, 3);
  assert.equal(out[0][0], 1);
  assert.equal(out[1][0], 5);
  assert.equal(out[2][0], 10);
  // 无时间戳的行被丢弃
  assert.ok(out.every(r => r[1] !== '没有时间戳'));
});
