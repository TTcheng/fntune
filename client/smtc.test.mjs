/* smtc.test.mjs — 原生 SMTC 前端桥接（node --test，无需 Chromium）
 * 判据：播放状态会以 smtc_update 命令上报给 Rust；原生按键事件驱动同一套播放动作；
 *       即使 WebView2 没有 navigator.mediaSession，原生上报仍然工作。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, 'net.js'), 'utf8');

function load({ withMediaSession = true } = {}) {
  const calls = [];
  const listeners = {};
  const dispatched = [];
  const win = {
    MediaMetadata: function (o) { this.o = o; },
    __TAURI__: {
      core: { invoke: async (cmd, args) => { calls.push({ cmd, args }); return null; } },
      event: {
        listen: (name, cb) => { listeners[name] = cb; return Promise.resolve(() => {}); }
      }
    },
    addEventListener: () => {}
  };
  const store = { now: 's1', playing: true, pos: 42 };
  const song = { id: 's1', t: '晴天', a: '周杰伦', al: '叶惠美', d: 269 };
  const songById = id => (id === 's1' ? song : undefined);
  const navigator = withMediaSession
    ? { mediaSession: { metadata: null, playbackState: '', setActionHandler() {}, setPositionState() {} } }
    : {};
  const fn = new Function(
    'window', 'document', 'PALS', 'hash', 'store', 'songById', 'dispatch', 'rerender', 'navigator',
    src + '\n;return FN;'
  )(
    win,
    { querySelector: () => null },
    [['#000000', '#ffffff']],
    () => 0,
    store,
    songById,
    a => dispatched.push(a),
    () => {},
    navigator
  );
  return { fn, calls, listeners, dispatched, store, song };
}

const smtcCalls = calls => calls.filter(c => c.cmd === 'smtc_update').map(c => c.args.state);

test('播放状态以 smtc_update 上报给 Rust', () => {
  const { fn, calls } = load();
  fn.updateMediaSession();
  const states = smtcCalls(calls);
  assert.equal(states.length, 1, '应调用一次 smtc_update');
  assert.deepEqual({ ...states[0] }, {
    title: '晴天', artist: '周杰伦', album: '叶惠美',
    playing: true, position: 42, duration: 269
  });
});

test('没有 navigator.mediaSession 时原生上报仍然工作', () => {
  const { fn, calls } = load({ withMediaSession: false });
  fn.updateMediaSession();
  assert.equal(smtcCalls(calls).length, 1, '原生 SMTC 不应依赖 Web 媒体会话');
});

test('原生按键事件驱动播放动作', async () => {
  const { fn, listeners, dispatched, store } = load();
  fn.bindSmtcActions();
  const cb = listeners['fntune:smtc'];
  assert.equal(typeof cb, 'function', '应监听 fntune:smtc');

  cb({ payload: 'next' });
  assert.deepEqual(dispatched, ['next'], '下一首应走内部的 next 动作');

  dispatched.length = 0;
  store.playing = true;
  cb({ payload: 'play' });
  assert.deepEqual(dispatched, [], '已经在播放时按播放键不应切换成暂停');

  cb({ payload: 'pause' });
  assert.deepEqual(dispatched, ['playtoggle'], '播放中按暂停键应切换播放状态');

  dispatched.length = 0;
  store.playing = false;
  cb({ payload: 'play' });
  assert.deepEqual(dispatched, ['playtoggle'], '暂停时按播放键应恢复播放');

  dispatched.length = 0;
  store.playing = true;
  cb({ payload: 'toggle' });
  assert.deepEqual(dispatched, ['playtoggle'], '播放/暂停切换（托盘菜单）应直接切换');

  dispatched.length = 0;
  cb({ payload: 'bogus' });
  assert.deepEqual(dispatched, [], '未知动作应被忽略');
});
