/* 音频处理自检（WebAudio 图：频谱 / 均衡器 / 响度均衡）
 * node --test client/audio.test.mjs，无框架。
 * 覆盖三件事：
 *   1. 频谱分箱：分析器给的数据 → 32 根 0–1 的条
 *   2. 均衡器：10 段增益真的写进 BiquadFilter
 *   3. 响度均衡：开关真的改压缩器与主增益
 *   4. 建图失败时不能把 <audio> 变成哑巴（最危险的回归） */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, 'net.js'), 'utf8');
const PALS_STUB = [['#000000', '#ffffff']];

/* 一个最小但可观测的 WebAudio 桩：记录每个节点的参数 */
function makeCtx(overrides = {}) {
  const log = { filters: [], comp: null, gain: null, analyser: null, created: [], connected: [] };
  const param = v => ({ value: v });
  class Node {
    constructor(kind) { this.kind = kind; log.created.push(kind); }
    connect(n) { log.connected.push([this.kind, n && n.kind]); return n; }
  }
  class Filter extends Node {
    constructor() { super('filter'); this.type = ''; this.frequency = param(0); this.Q = param(0); this.gain = param(0); log.filters.push(this); }
  }
  class Compressor extends Node {
    constructor() { super('comp'); this.threshold = param(0); this.ratio = param(1); this.knee = param(0); this.attack = param(0); this.release = param(0); log.comp = this; }
  }
  class Gain extends Node { constructor() { super('gain'); this.gain = param(1); log.gain = this; } }
  class Analyser extends Node {
    constructor() { super('analyser'); this.fftSize = 2048; this.smoothingTimeConstant = 0; log.analyser = this; }
    get frequencyBinCount() { return 1024; }
    getByteFrequencyData(buf) { if (overrides.data) for (let i = 0; i < buf.length; i++) buf[i] = overrides.data[i % overrides.data.length]; }
  }
  const ctx = {
    state: 'running',
    sampleRate: 44100,
    created: [],
    createBiquadFilter() { return new Filter(); },
    createDynamicsCompressor() { return new Compressor(); },
    createGain() { return new Gain(); },
    createAnalyser() { return new Analyser(); },
    createMediaElementSource(el) {
      if (overrides.sourceThrows) throw new Error('boom');
      const n = new Node('source'); n.el = el; return n;
    },
    async resume() { this.state = 'running'; },
    async close() { this.state = 'closed'; },
    destination: new Node('destination')
  };
  return { ctx, log };
}

function load(overrides = {}) {
  const { ctx, log } = makeCtx(overrides);
  const audioEl = { volume: 1, addEventListener() { }, crossOrigin: null };
  const fakeWindow = {
    __TAURI__: null,
    AudioContext: function () { return ctx; },
    addEventListener() { }
  };
  const fakeDoc = { querySelector: () => null, createElement: () => ({ style: {}, setAttribute() { }, select() { }, setSelectionRange() { } }), body: { appendChild() { }, removeChild() { } }, execCommand: () => true };
  const store = { set: { eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], eq: true, loudness: false }, mute: false, vol: 50 };
  const fn = new Function('window', 'document', 'PALS', 'hash', 'mmss', 'store', 'Audio', src + '\n;return FN;')(
    fakeWindow, fakeDoc, PALS_STUB, () => 0, s => String(s), store, function Audio() { return audioEl; }
  );
  return { fn, log, audioEl, ctx };
}

test('建图成功：10 段均衡器 + 压缩器 + 分析器全部接上 destination', async () => {
  const { fn, log } = load();
  assert.equal(await fn.enableGraph(), true);
  assert.equal(fn.graphReady(), true);
  assert.equal(log.filters.length, 10);
  assert.ok(log.comp && log.gain && log.analyser);
  const dest = log.connected.filter(c => c[1] === 'destination');
  assert.equal(dest.length, 1, '分析器必须接到 destination，否则没有声音');
});

test('均衡器：bands 的 dB 值真的写进 BiquadFilter.gain；关闭时归零', async () => {
  const { fn, log } = load();
  await fn.enableGraph();
  fn.setEq([3, -2, 0, 0, 0, 0, 0, 0, 0, 6], true);
  assert.equal(log.filters[0].gain.value, 3);
  assert.equal(log.filters[1].gain.value, -2);
  assert.equal(log.filters[9].gain.value, 6);
  fn.setEq([3, -2, 0, 0, 0, 0, 0, 0, 0, 6], false);
  assert.equal(log.filters[0].gain.value, 0, '关闭时所有增益必须归零');
});

test('响度均衡：开启改压缩器与主增益，关闭还原', async () => {
  const { fn, log } = load();
  await fn.enableGraph();
  const before = { t: log.comp.threshold.value, r: log.comp.ratio.value, g: log.gain.gain.value };
  fn.setLoudness(true);
  assert.ok(log.comp.threshold.value < before.t, '开启后阈值必须下降（压缩更明显）');
  assert.ok(log.comp.ratio.value > before.r);
  assert.ok(log.gain.gain.value > before.g, '开启后要有增益补偿');
  fn.setLoudness(false);
  assert.equal(log.comp.threshold.value, before.t);
  assert.equal(log.comp.ratio.value, before.r);
  assert.equal(log.gain.gain.value, before.g);
});

test('频谱：分箱后每根条都是 0–1 的数', async () => {
  const { fn } = load({ data: [255, 128, 0, 64] });
  await fn.enableGraph();
  const s = fn.spectrum(32);
  assert.ok(Array.isArray(s));
  assert.equal(s.length, 32);
  for (const v of s) assert.ok(v >= 0 && v <= 1, '频段能量必须归一化到 0–1: ' + v);
  assert.ok(Math.max(...s) > 0, '有数据时不能全是 0');
});

test('频谱：没有分析器时返回 null（调用方据此画基线，而不是编造数据）', async () => {
  const { fn } = load();
  assert.equal(fn.spectrum(32), null);
});

test('建图失败：不碰音频通路，返回 false（宁可没效果，不能没声音）', async () => {
  const { fn, audioEl } = load({ sourceThrows: true });
  assert.equal(await fn.enableGraph(), false);
  assert.equal(fn.graphReady(), false);
  assert.equal(fn.spectrum(32), null);
  // 音频元素本身没有被静音（volume 未被改成 0）
  assert.notEqual(audioEl.volume, 0);
});
