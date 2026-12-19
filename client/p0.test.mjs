/* p0.test.mjs — P0 前端纯逻辑（node --test，无需 Chromium）
 * 判据：播放队列全量落盘（不再截断 200）；GET 网络失败按退避重试，POST 不自动重试；
 *       断线重连退避有上限。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, 'net.js'), 'utf8');

function load() {
  const calls = [];
  const win = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => { calls.push({ cmd, args }); return null; }
      },
      event: { listen: () => Promise.resolve(() => {}) }
    },
    addEventListener: () => {}
  };
  const store = {
    libraryStatus: 'ready', queue: Array.from({ length: 1000 }, (_, i) => 'q' + i),
    now: 'q500', pos: 12.7, vol: 80, mode: 'loopall'
  };
  const fn = new Function(
    'window', 'document', 'PALS', 'hash', 'store', 'songById', 'dispatch', 'rerender', 'navigator',
    src + '\n;return FN;'
  )(
    win,
    { querySelector: () => null },
    [['#000000', '#ffffff']],
    () => 0,
    store,
    () => undefined,
    () => {},
    () => {},
    {}
  );
  return { fn, calls, store };
}

test('播放状态落盘保留完整队列，不再截断 200 首', async () => {
  const { fn, calls } = load();
  await fn.savePlayback();
  const saved = calls.find(c => c.cmd === 'state_set');
  assert.ok(saved, '应调用 state_set');
  assert.equal(saved.args.pb.queue.length, 1000, '队列应完整落盘');
  assert.equal(saved.args.pb.queue[999], 'q999', '队尾曲目不能丢');
  assert.equal(saved.args.pb.current, 'q500');
  assert.equal(saved.args.pb.position, 13);
});

test('withRetry: GET 网络失败按退避重试，成功后返回', async () => {
  const { fn } = load();
  let n = 0;
  const sleeps = [];
  const out = await fn.withRetry(async () => {
    n++;
    if (n < 3) throw new Error('network down');
    return 'ok';
  }, { method: 'GET', sleep: async ms => sleeps.push(ms) });
  assert.equal(out, 'ok');
  assert.equal(n, 3, '应尝试三次');
  assert.deepEqual(sleeps, [300, 900], '退避间隔应为 300ms / 900ms');
});

test('withRetry: 重试耗尽后抛出最后一次错误', async () => {
  const { fn } = load();
  let n = 0;
  await assert.rejects(
    fn.withRetry(async () => { n++; throw new Error('still down'); }, { method: 'GET', sleep: async () => {} }),
    /still down/
  );
  assert.equal(n, 3, 'GET 最多尝试 3 次');
});

test('withRetry: POST 不自动重试', async () => {
  const { fn } = load();
  let n = 0;
  let slept = false;
  await assert.rejects(
    fn.withRetry(async () => { n++; throw new Error('write failed'); }, {
      method: 'POST',
      sleep: async () => { slept = true; }
    }),
    /write failed/
  );
  assert.equal(n, 1, '写操作不能自动重试');
  assert.equal(slept, false, 'POST 不应等待退避');
});

test('断线重连退避：2s 起步，指数增长，上限 30s', () => {
  const { fn } = load();
  assert.equal(fn.reconnectDelay(0), 2000);
  assert.equal(fn.reconnectDelay(1), 4000);
  assert.equal(fn.reconnectDelay(2), 8000);
  assert.equal(fn.reconnectDelay(10), 30000, '退避上限 30 秒');
});
