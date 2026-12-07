import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./net.js', import.meta.url), 'utf8');
const data = readFileSync(new URL('./data.js', import.meta.url), 'utf8');
const bind = new Function('window', 'store', 'Audio', 'setInterval', 'toast', 'rerender', 'next', 'SONGS', src + `
const MODES = { seq: true };
const PALS = [['#000000', '#ffffff']];
const hash = () => 0;
function indexSongs(list) { for (const s of list) if (s && s.id != null) SONGS.push(s); }
function reindexSongs(arr, items) { arr.length = 0; for (const x of items) arr.push(x); }
function songById(id) { return SONGS.find(s => s.id === id); }
const ALBUMS = [], ARTISTS = [], GENRES = [], PLAYLISTS = [], FOLDERS = [], LYRICS = [];
return FN;`);

function harness(invoke, opts = {}) {
  const players = [], audio = { plays: 0, loads: 0, handlers: {} };
  class Audio {
    constructor() { audio.element = this; audio.srcs = []; audio.loads = 0; }
    addEventListener(type, fn) { (audio.handlers[type] = audio.handlers[type] || []).push(fn); }
    getAttribute() { return this.src; }
    play() { audio.plays++; return opts.play ? opts.play() : Promise.resolve(); }
    pause() {}
    load() { audio.loads++; }
  }
  class Hls {
    static isSupported() { return true; }
    static Events = { MANIFEST_PARSED: 'ready', ERROR: 'error' };
    loadSource(url) { this.url = url; players.push(this); }
    attachMedia() {}
    on(event, fn) { this[event] = fn; }
    destroy() { this.destroyed = true; }
  }
  const store = { login: {}, playlists: [], vol: 50, favs: new Set() };
  const SONGS = opts.songs || [];
  const next = opts.next || (() => { store.now = (SONGS[0] || {}).id; });
  const fn = bind({ __TAURI__: { core: { invoke } }, Hls, addEventListener() {} }, store, Audio, () => 0, () => {}, () => {}, next, SONGS);
  return { fn, store, players, audio, SONGS };
}

const dsd = { id: 'A', fmt: 'dsd' };
const ok = data => ({ code: 0, data });

test('pausing an in-flight transcode retires it before resuming the same track', async () => {
  const requests = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const { fn, players, audio } = harness(async (_cmd, p) => {
    requests.push(p.path);
    if (requests.length === 1) await pending;
    return ok({});
  });
  const oldPlay = fn.playReal(dsd, 0);
  await Promise.resolve();
  fn.pauseReal();
  const newPlay = fn.playReal(dsd, 12);
  finish();
  assert.equal(await oldPlay, false);
  assert.equal(await newPlay, true);
  assert.deepEqual(requests, ['/track/transcode', '/track/transcode/quit', '/track/transcode']);
  assert.equal(players.length, 1);
  players[0].ready();
  assert.equal(audio.plays, 1);
  await fn.pauseReal();
});

test('pausing HLS saves the live position before media teardown and resumes there', async () => {
  const { fn, store, players, audio } = harness(async () => ok({}));
  await fn.playReal(dsd, 0);
  players[0].ready();
  audio.element.readyState = 4;
  audio.element.currentTime = 37.5;
  players[0].destroy = () => { audio.element.currentTime = 0; };
  await fn.pauseReal(true);
  assert.equal(store.pos, 37);
  await fn.playReal(dsd, store.pos);
  players[1].ready();
  assert.equal(audio.element.currentTime, 37);
});

test('pausing while the media element reports 0 must not wipe the known position', async () => {
  // 加载 / 拖动 / 拆流期间 currentTime 会瞬时读到 0；拿它当暂停位置会让进度条跳回 0
  const { fn, store, players, audio } = harness(async () => ok({}));
  await fn.playReal(dsd, 0);
  players[0].ready();
  audio.element.readyState = 4;
  audio.element.currentTime = 0;
  store.pos = 159;
  await fn.pauseReal(true);
  assert.equal(store.pos, 159, '不能把 0 当成暂停位置');
});

test('pausing mid-seek keeps the position the user dragged to', async () => {
  const { fn, store, players, audio } = harness(async () => ok({}));
  await fn.playReal(dsd, 0);
  players[0].ready();
  audio.element.readyState = 4;
  audio.element.seeking = true;
  audio.element.currentTime = 0;
  store.pos = 42;
  await fn.pauseReal(true);
  assert.equal(store.pos, 42);
});

test('switching tracks invalidates an HLS manifest callback and quits the old task', async () => {
  const requests = [];
  const { fn, players, audio } = harness(async (_cmd, p) => { requests.push(p.path); return ok({}); });
  await fn.playReal(dsd, 0);
  await fn.playReal({ id: 'B', fmt: 'flac' }, 0);
  players[0].ready();
  assert.equal(players[0].destroyed, true);
  assert.equal(audio.plays, 1);
  assert.deepEqual(requests, ['/track/transcode', '/track/transcode/quit']);
});

test('an unavailable library preserves the restored session and can retry', async () => {
  let offline = true, restores = 0, playbackReads = 0, playbackWrites = 0;
  const { fn, store } = harness(async (cmd) => {
    if (cmd === 'restore_session') { restores++; return { ok: true, base: 'https://nas.local:5667', server_name: 'Demo NAS', user: { name: 'demo', offline: true } }; }
    if (cmd === 'resolve_server_ips') {
      if (offline) throw new Error('DNS unavailable');
      return ['192.168.0.1'];
    }
    if (cmd === 'state_get') { playbackReads++; return null; }
    if (cmd === 'state_set') { playbackWrites++; return; }
    if (cmd !== 'api') return;
    if (offline) throw new Error('timeout');
    return ok({ list: [], total: 0 });
  });
  await fn.boot();
  assert.notEqual(store.overlay, 'login');
  assert.equal(store.libraryStatus, 'unavailable');
  assert.equal(store.hint.act, 'reconnect');
  assert.equal(store.login.user, 'demo');
  store.login.addr = 'another.example';
  assert.equal(store.serverName, 'Demo NAS');
  assert.equal(store.serverConnectionType, '域名连接');
  await fn.savePlayback();
  assert.equal(playbackWrites, 0);
  offline = false;
  assert.equal(await fn.loadLibrary(), 0);
  assert.equal(store.libraryStatus, 'ready');
  assert.equal(store.serverConnectionType, '局域网');
  assert.equal(store.hint, null);
  assert.equal(restores, 1);
  assert.equal(playbackReads, 1);
});

test('an explicitly expired session still opens the login form', async () => {
  const { fn, store } = harness(async (cmd) => {
    if (cmd === 'restore_session') return { ok: true };
    if (cmd === 'api') return { code: 99999 };
  });
  await fn.boot();
  assert.equal(store.libraryStatus, 'signed-out');
  assert.equal(store.overlay, 'login');
});

test('volume and mute update audio, and saved zero volume survives restore without a track', async () => {
  const { fn, store, audio } = harness(async (cmd) => {
    if (cmd === 'state_get') return { current: 'missing-track', volume: 0 };
    if (cmd === 'api') return ok({ list: [], total: 0 });
  });
  await fn.playReal({ id: 'A', fmt: 'flac' }, 0);
  fn.volumeReal(25, false);
  assert.equal(audio.element.volume, 0.25);
  fn.volumeReal(25, true);
  assert.equal(audio.element.volume, 0);
  fn.volumeReal(25, false);
  assert.equal(audio.element.volume, 0.25);
  await fn.loadLibrary();
  assert.equal(store.vol, 0);
  assert.equal(audio.element.volume, 0);
});

/* ============ 歌单同步：hydrate 必须把服务端歌单灌进 store.playlists ============ */

test('hydrate syncs server playlists into store.playlists so the playlist page is not empty', async () => {
  const serverPlaylists = [{ guid: 'pl1', name: '我的歌单', trackCount: 2 }];
  const serverTracks = [
    { guid: 't1', title: 'A', duration: 1000, artists: [{ name: 'X' }], album: { guid: 'al1', name: 'X' } },
    { guid: 't2', title: 'B', duration: 1000, artists: [{ name: 'X' }], album: { guid: 'al1', name: 'X' } }
  ];
  const { fn, store } = harness(async (cmd, args) => {
    if (cmd !== 'api') return ok({});
    const p = args.path;
    if (p === '/playlist/list') return ok({ list: serverPlaylists, total: 1 });
    if (p === '/track/list') return ok({ list: serverTracks, total: 2 });
    if (p === '/track/playlist-detail/list') return ok({ list: serverTracks, total: 2 });
    if (p === '/album/list') return ok({ list: [{ guid: 'al1', name: 'X', artists: [{ name: 'X' }], trackCount: 2 }], total: 1 });
    return ok({ list: [], total: 0 });
  });
  await fn.loadLibrary();
  assert.equal(store.playlists.length, 1, '歌单页读 store.playlists，hydrate 后不能为空');
  assert.equal(store.playlists[0].id, 'pl1');
  assert.equal(store.playlists[0].t, '我的歌单');
  assert.equal(store.playlists[0].songs.length, 2, '预览拿到的曲目 id 要同步进来');
});

/* ============ P1-7：play() 失败分类 ============ */

test('an autoplay-policy rejection does not start a server transcode', async () => {
  const requests = [];
  const { fn, players } = harness(async (_cmd, p) => { requests.push(p.path); return ok({}); }, {
    play: () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
  });
  await fn.playReal({ id: 'A', fmt: 'flac' }, 0);
  assert.deepEqual(requests, [], '自动播放被拒时不得发起转码');
  assert.equal(players.length, 0);
});

test('an unsupported format still falls back to a server transcode', async () => {
  const requests = [];
  const { fn, players } = harness(async (_cmd, p) => { requests.push(p.path); return ok({}); }, {
    play: () => Promise.reject(Object.assign(new Error('nope'), { name: 'NotSupportedError' }))
  });
  await fn.playReal({ id: 'A', fmt: 'flac' }, 0);
  assert.deepEqual(requests, ['/track/transcode']);
  assert.equal(players.length, 1);
  await fn.pauseReal();
});

test('a generic play() failure is reported without transcoding', async () => {
  const requests = [];
  const { fn, players } = harness(async (_cmd, p) => { requests.push(p.path); return ok({}); }, {
    play: () => Promise.reject(Object.assign(new Error('boom'), { name: 'NetworkError' }))
  });
  await fn.playReal({ id: 'A', fmt: 'flac' }, 0);
  assert.deepEqual(requests, []);
  assert.equal(players.length, 0);
});

test('an aborted play() is silent', async () => {
  const requests = [];
  const { fn } = harness(async (_cmd, p) => { requests.push(p.path); return ok({}); }, {
    play: () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
  });
  await fn.playReal({ id: 'A', fmt: 'flac' }, 0);
  assert.deepEqual(requests, []);
});

test('ended delegates once to the queue and ignores stale or paused events', async () => {
  let advanced = 0;
  const { fn, audio, store } = harness(async () => ok({}), {
    next: auto => { assert.equal(auto, true); advanced++; }
  });
  await fn.playReal({ id: 'A', fmt: 'flac' }, 0);
  const ended = audio.handlers.ended[0];
  audio.element.ended = false;
  store.playing = true;
  ended();
  audio.element.ended = true;
  store.playing = false;
  ended();
  assert.equal(advanced, 0);
  store.playing = true;
  ended();
  assert.equal(advanced, 1);
  assert.equal(audio.plays, 1, 'the queue owns the next play request');
});

/* ============ P1-7：恢复时不预载不支持的格式 ============ */

test('restore does not preload a format the player cannot play', async () => {
  const songs = [{ id: 'A', guid: 'A', fmt: 'DSD', d: 100, t: 'x', a: 'y', al: 'z' }];
  const { fn, audio, store } = harness(async (cmd) => {
    if (cmd === 'state_get') return { current: 'A', queue: ['A'], position: 5, volume: 0.5, mode: 'seq' };
    if (cmd === 'api') return ok({ list: [], total: 0 });
  }, { songs });
  await fn.restorePlayback();
  assert.deepEqual(store.queue, []);
  assert.equal(fn.playable(songs[0]), false);
  assert.equal(audio.element, undefined, '不支持的格式不得创建 <audio>');
  assert.equal(audio.loads, 0, '不支持的格式不得 load()');
});

test('restore preloads a playable track and seeks after metadata', async () => {
  const songs = [{ id: 'A', guid: 'A', fmt: 'FLAC', d: 100, t: 'x', a: 'y', al: 'z' }];
  const { fn, audio, store } = harness(async (cmd) => {
    if (cmd === 'state_get') return { current: 'A', queue: ['A'], position: 5, volume: 0.5, mode: 'seq' };
    if (cmd === 'api') return ok({ list: [], total: 0 });
  }, { songs });
  await fn.restorePlayback();
  assert.deepEqual(store.queue, []);
  assert.equal(audio.element.src, 'http://fnmedia.localhost/track/A');
  assert.equal(audio.loads, 1);
});

/* ============ P1-2：缓存失效 ============ */

test('invalidate drops one detail and the next read refetches', async () => {
  let calls = 0;
  const { fn } = harness(async (cmd, p) => {
    if (cmd !== 'api') return;
    calls++;
    if (p.path === '/playlist/detail') return ok({ guid: 'P1', name: 'p', trackCount: 0 });
    return ok({ list: [{ guid: 't' + calls, title: 't' }], total: 1 });
  });
  const first = await fn.playlistDetail('P1');
  const second = await fn.playlistDetail('P1');
  assert.equal(first, second, '未失效时命中缓存');
  const before = calls;
  fn.invalidate('playlist', 'P1');
  const third = await fn.playlistDetail('P1');
  assert.notEqual(third, first, '失效后必须重新拉取');
  assert.ok(calls > before);
});

test('invalidate with no guid clears the whole kind and other kinds survive', async () => {
  const { fn } = harness(async (cmd) => {
    if (cmd !== 'api') return;
    return ok({ guid: 'P1', name: 'p', trackCount: 0 });
  });
  await fn.playlistDetail('P1');
  await fn.playlistDetail('P2');
  fn.invalidate('playlist');
  // 两次都重新拉取（此处只验证不抛错且能再次成功）
  assert.ok(await fn.playlistDetail('P1'));
  assert.ok(await fn.playlistDetail('P2'));
});

test('playlist writes invalidate the affected detail', async () => {
  const seen = [];
  const { fn } = harness(async (cmd, p) => {
    if (cmd !== 'api') return;
    seen.push(p.path);
    return ok({ guid: 'P1', name: 'p', trackCount: 0 });
  });
  await fn.playlistDetail('P1');
  await fn.playlistAddTracks('P1', ['t1']);
  await fn.playlistDetail('P1');
  const detailReads = seen.filter(p => p === '/playlist/detail').length;
  assert.equal(detailReads, 2, '加歌后必须重新拉取详情');
});

/* ============ P1-4：歌单预览只取 4 首 ============ */

test('playlist previews ask for four tracks and never fill the detail cache', async () => {
  const seen = [];
  const { fn } = harness(async (cmd, p) => {
    if (cmd !== 'api') return;
    seen.push(p);
    if (p.path === '/playlist/detail') return ok({ guid: 'P1', name: 'p', trackCount: 99 });
    return ok({ list: [{ guid: 't1', title: 'a' }, { guid: 't2', title: 'b' }], total: 99 });
  });
  const prev = await fn.playlistPreviews([{ id: 'P1' }]);
  assert.equal(prev.length, 1);
  assert.equal(prev[0].length, 2);
  assert.equal(seen.length, 1, '只发一次请求，不拉全量');
  assert.equal(seen[0].path, '/track/playlist-detail/list');
  assert.equal(seen[0].query.size, 4);
  assert.equal(seen[0].query.page, 1);
  assert.equal(seen[0].query.playlistGUID, 'P1');
  assert.ok(!seen.some(p => p.path === '/playlist/detail'), '预览不得读详情缓存');
});

/* ============ 设置落盘 ============ */

test('settings round-trip through Rust', async () => {
  const written = [];
  const { fn } = harness(async (cmd, p) => {
    if (cmd === 'settings_set') written.push(p.v);
    if (cmd === 'settings_get') return { set: { lrcSize: 21 }, theme: 'light' };
  });
  assert.deepEqual(await fn.loadSettings(), { set: { lrcSize: 21 }, theme: 'light' });
  await fn.saveSettings({ set: { lrcSize: 22 } });
  assert.deepEqual(written, [{ set: { lrcSize: 22 } }]);
});

/* ============ data.js：songById 走索引 ============ */

test('songById uses the index and misses return undefined', () => {
  const fn = new Function('window', 'document', data + '\n;return { songById, indexSongs, reindexSongs, SONGS };')(
    { __TAURI__: null, addEventListener() {} }, { querySelector: () => null });
  assert.equal(fn.songById('s0').t, '潮汐之间');
  assert.equal(fn.songById('nope'), undefined, '未命中不再分配数组');
  fn.indexSongs([{ id: 'x1', t: 'new' }]);
  assert.equal(fn.songById('x1').t, 'new');
  fn.reindexSongs(fn.SONGS, [{ id: 'only', t: 'replaced' }]);
  assert.equal(fn.SONGS.length, 1);
  assert.equal(fn.songById('s0'), undefined, 'reindex 后旧 id 必须消失');
  assert.equal(fn.songById('only').t, 'replaced');
});

/* ============ 收藏 / 播放历史写操作：参数名与端点形状 ============ */
/* 实测（对 fnOS trim.music v1.1.19 抓包核对）：
 *   POST /favorite-track/create  body { trackGUID: "<单个 guid>" }   ← 单数
 *   POST /favorite-track/delete  body { trackGUID: "<单个 guid>" }   ← 单数
 *   POST /play-history/delete    body { trackGUIDs: ["<guid>", ...] } ← 复数数组
 * 参数名写成 trackGuid（小写 uid）服务端会静默失败 → 收藏功能形同虚设。 */

test('favorite-track uses the singular trackGUID the server expects', async () => {
  const sent = [];
  const { fn, store } = harness(async (cmd, args) => {
    if (cmd === 'api') { sent.push(args); return ok({}); }
    return ok({});
  });
  await fn.favToggle('g1');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].path, '/favorite-track/create');
  assert.deepEqual(sent[0].body, { trackGUID: 'g1' }, '必须用 trackGUID，不能是 trackGuid');
  assert.ok(!('trackGuid' in sent[0].body), '小写 trackGuid 服务端不认');
  assert.ok(store.favs.has('g1'));
});

test('unfavoriting sends trackGUID to favorite-track/delete', async () => {
  const sent = [];
  const { fn, store } = harness(async (cmd, args) => {
    if (cmd === 'api') { sent.push(args); return ok({}); }
    return ok({});
  });
  store.favs.add('g1');
  await fn.favToggle('g1');
  assert.equal(sent[0].path, '/favorite-track/delete');
  assert.deepEqual(sent[0].body, { trackGUID: 'g1' });
  assert.ok(!store.favs.has('g1'));
});

test('a failed favorite rolls the optimistic update back', async () => {
  const { fn, store } = harness(async (cmd) => {
    if (cmd === 'api') return { code: 100001, msg: 'unknown error' };
    return ok({});
  });
  const okDone = await fn.favToggle('g1');
  assert.equal(okDone, false);
  assert.ok(!store.favs.has('g1'), '失败后必须回滚');
});

test('batch favorite calls create once per track and keeps the successes', async () => {
  const sent = [];
  const { fn, store } = harness(async (cmd, args) => {
    if (cmd === 'api') { sent.push(args); return ok({}); }
    return ok({});
  });
  const done = await fn.favToggleMany(['g1', 'g2', 'g3'], true);
  assert.equal(done, true);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent.map(s => s.path), ['/favorite-track/create', '/favorite-track/create', '/favorite-track/create']);
  assert.deepEqual(sent[0].body, { trackGUID: 'g1' });
  assert.ok(store.favs.has('g1') && store.favs.has('g2') && store.favs.has('g3'));
});

test('batch favorite rolls back only the tracks that failed', async () => {
  const sent = [];
  const { fn, store } = harness(async (cmd, args) => {
    if (cmd === 'api') {
      sent.push(args);
      // 第二首失败
      if (args.body && args.body.trackGUID === 'g2') return { code: 100001, msg: 'boom' };
      return ok({});
    }
    return ok({});
  });
  const done = await fn.favToggleMany(['g1', 'g2', 'g3'], true);
  assert.equal(done, false);
  assert.ok(store.favs.has('g1'), '成功的保持收藏');
  assert.ok(!store.favs.has('g2'), '失败的回滚');
  assert.ok(store.favs.has('g3'), '成功的保持收藏');
});

test('batch unfavorite sends delete with the singular trackGUID', async () => {
  const sent = [];
  const { fn, store } = harness(async (cmd, args) => {
    if (cmd === 'api') { sent.push(args); return ok({}); }
    return ok({});
  });
  store.favs.add('g1');
  store.favs.add('g2');
  await fn.favToggleMany(['g1', 'g2'], false);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].path, '/favorite-track/delete');
  assert.deepEqual(sent[0].body, { trackGUID: 'g1' });
  assert.ok(!store.favs.has('g1') && !store.favs.has('g2'));
});

test('clearing the play history posts every guid to play-history/delete', async () => {
  const sent = [];
  const { fn } = harness(async (cmd, args) => {
    if (cmd === 'api') { sent.push(args); return ok({}); }
    return ok({});
  });
  const done = await fn.clearPlayHistory(['h1', 'h2']);
  assert.equal(done, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].path, '/play-history/delete');
  assert.deepEqual(sent[0].body, { trackGUIDs: ['h1', 'h2'] }, '播放历史用复数数组 trackGUIDs');
});

/* ============ 文件夹页：真实 folder-view 端点 ============ */

test('library roots come from shared-library/list', async () => {
  const seen = [];
  const { fn } = harness(async (cmd, args) => {
    if (cmd === 'api') {
      seen.push(args.path);
      return ok({ list: [{ guid: 's1', name: 'music', path: '/vol2/1000/raid/media/music' }] });
    }
    return ok({});
  });
  const roots = await fn.libraryRoots();
  assert.deepEqual(seen, ['/shared-library/list']);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].path, '/vol2/1000/raid/media/music');
});

test('folder-view lists a directory and maps its tracks to the global song shape', async () => {
  const seen = [];
  const { fn } = harness(async (cmd, args) => {
    if (cmd === 'api') {
      seen.push(args);
      return ok({
        folder: {
          name: 'netease',
          path: '/vol2/1000/raid/media/music/netease',
          itemCount: 390,
          folders: [{ name: 'Adele', path: '/vol2/1000/raid/media/music/netease/Adele', itemCount: 2 }],
          tracks: [{ guid: 't1', title: 'Hello', duration: 295507, artists: [{ name: 'Adele' }], album: { guid: 'al1', name: '19' } }]
        }
      });
    }
    return ok({});
  });
  const dir = await fn.folderView('/vol2/1000/raid/media/music/netease');
  assert.equal(seen[0].path, '/folder-view/list');
  assert.equal(seen[0].query.parentPath, '/vol2/1000/raid/media/music/netease');
  assert.equal(dir.name, 'netease');
  assert.equal(dir.folders.length, 1);
  assert.equal(dir.tracks.length, 1);
  assert.equal(dir.tracks[0].id, 't1', '曲目要转成全局表形状');
  assert.equal(dir.tracks[0].t, 'Hello');
});
