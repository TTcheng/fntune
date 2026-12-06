import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./net.js', import.meta.url), 'utf8');
const bind = new Function('window', 'store', 'Audio', 'setInterval', 'toast', 'rerender', src + `
function songById(id) { return SONGS.find(song => song.id === id); }
const SONGS = [], ALBUMS = [], ARTISTS = [], GENRES = [], PLAYLISTS = [], FOLDERS = [], LYRICS = [];
const MODES = { seq: true };
return FN;`);

function harness(invoke) {
  const players = [], audio = { plays: 0 };
  class Audio {
    constructor() { audio.element = this; }
    addEventListener() {}
    getAttribute() { return this.src; }
    play() { audio.plays++; return Promise.resolve(); }
    pause() {}
  }
  class Hls {
    static isSupported() { return true; }
    static Events = { MANIFEST_PARSED: 'ready', ERROR: 'error' };
    loadSource(url) { this.url = url; players.push(this); }
    attachMedia() {}
    on(event, fn) { this[event] = fn; }
    destroy() { this.destroyed = true; }
  }
  const store = { login: {}, playlists: [], vol: 50 };
  const fn = bind({ __TAURI__: { core: { invoke } }, Hls, addEventListener() {} }, store, Audio, () => 0, () => {}, () => {});
  return { fn, store, players, audio };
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
