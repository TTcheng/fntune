/* Windows 上 Tauri 2 把自定义 scheme 映射为 http://<scheme>.localhost/…
   * （见 tauri:// app.rs 注释），因此这里必须用 http://fnmedia.localhost 形式，
   * 否则 WebView2 根本不会把请求交给 fnmedia 协议处理器。 */
const MEDIA_ORIGIN = 'http://fnmedia.localhost';

/* net.js — fnOS 音乐服务桥接层（Tauri invoke；加载顺序：data.js → net.js → app.js）
 * 无 Tauri 环境（file:// 直接打开）自动退回 mock 数据，保持原型可离线运行。 */
const FN = (() => {
  const hasTauri = !!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
  const invoke = hasTauri ? window.__TAURI__.core.invoke : null;
  const tr = (key, params) => (typeof I18N !== 'undefined' ? I18N.t(key, params) : key);
  const makeError = (code, params, detail) => {
    if (typeof I18N !== 'undefined' && I18N.error) return I18N.error(code, params, detail);
    const err = new Error(detail || code);
    err.code = code;
    err.i18n = { code, params: params || {}, detail: detail || '' };
    return err;
  };
  const errText = e => (typeof I18N !== 'undefined' && I18N.errorText)
    ? I18N.errorText(e)
    : (e && e.message) || String(e || '');

  /* ============ 地址解析与校验（信任边界；纯函数，net.test.mjs 覆盖） ============ */
  function parseAddress(raw) {
    const s = String(raw || '').trim();
    if (!s) return { ok: false, code: 'error.address.required' };
    if (/[\s<>"'`\\^|]/.test(s)) return { ok: false, code: 'error.address.illegal' };
    let rest = s, scheme = '';
    const sm = s.match(/^(https?):\/\/(.+)$/i);
    if (sm) { scheme = sm[1].toLowerCase(); rest = sm[2]; }
    else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return { ok: false, code: 'error.address.scheme' };
    if (/[\/?#%@]/.test(rest)) return { ok: false, code: 'error.address.hostPortOnly' };
    let host, port = null;
    const m6 = rest.match(/^\[([0-9a-f:.]+)\](?::(\d+))?$/i);
    if (m6) { host = m6[1]; port = m6[2] ?? null; }
    else {
      const idx = rest.lastIndexOf(':');
      if (idx > -1 && rest.indexOf(':') === idx) { host = rest.slice(0, idx); port = rest.slice(idx + 1); }
      else if (rest.indexOf(':') > -1) return { ok: false, code: 'error.address.ipv6Format' };
      else host = rest;
    }
    if (!host) return { ok: false, code: 'error.address.missingHost' };
    const domain = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.?$/i;
    const v4 = host.split('.');
    const isV4 = v4.length === 4 && v4.every(o => /^\d{1,3}$/.test(o) && +o <= 255);
    const isV6 = !!m6;
    if (isV6) {
      try { new URL(`https://[${host}]`); } catch { return { ok: false, code: 'error.address.ipv6Invalid' }; }
    }
    if (!domain.test(host) && !isV4 && !isV6) return { ok: false, code: 'error.address.hostInvalid' };
    let p = null;
    if (port !== null && port !== '') { p = +port; if (!Number.isInteger(p) || p < 1 || p > 65535) return { ok: false, code: 'error.address.portRange' }; }
    // fnOS 约定：5666 http → 302 → https 5667；统一以 https:5667 为 API 基址
    const apiPort = p === null ? 5667 : (p === 5666 ? 5667 : p);
    return { ok: true, host, port: p, apiPort, scheme, base: `https://${isV6 ? `[${host}]` : host}:${apiPort}` };
  }

  function connectionType(base) {
    if (!base) return '';
    let host;
    try { host = new URL(base).hostname.toLowerCase().replace(/\.$/, ''); }
    catch { return ''; }
    if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]') return 'local';
    // IPv4-mapped IPv6 uses the same address classification as IPv4.
    const mapped = host.match(/^\[::ffff:([0-9a-f]+):([0-9a-f]+)\]$/);
    if (mapped) {
      host = mapped.slice(1).flatMap(part => {
        const n = parseInt(part, 16);
        return [n >> 8, n & 255];
      }).join('.');
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const [a, b] = host.split('.').map(Number);
      if (a === 127) return 'local';
      if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return 'lan';
      return 'public';
    }
    if (host.startsWith('[')) return /^\[(?:f[cd]|fe[89ab])/.test(host) ? 'lan' : 'public';
    return 'domain';
  }

  function classifyResolvedIps(ips) {
    const types = new Set(ips.map(ip => connectionType(`https://${ip.includes(':') ? `[${ip}]` : ip}`)).filter(Boolean));
    if (types.size > 1) return 'mixed';
    return types.values().next().value || 'domain';
  }

  let resolutionId = 0;
  async function refreshConnectionType() {
    const id = ++resolutionId;
    const base = store.serverBase;
    if (!hasTauri || connectionType(base) !== 'domain') return false;
    let type;
    try { type = classifyResolvedIps(await invoke('resolve_server_ips')); }
    catch { type = 'domain'; }
    if (id !== resolutionId || base !== store.serverBase || type === store.serverConnectionType) return false;
    store.serverConnectionType = type;
    return true;
  }

  function setServer(session) {
    ++resolutionId;
    store.serverBase = session.base || '';
    store.serverName = session.server_name || 'fnOS';
    store.serverConnectionType = connectionType(store.serverBase);
    if (session.base) store.login.addr = session.base;
  }

  /* ============ 通用映射（纯函数，net.test.mjs 覆盖） ============ */
  const SORT_ALIAS = { createdAt: 'newTrackAddedAt', title: 'name', trackNumber: 'trackNo' };
  function serverSort(field, order) {
    const f = SORT_ALIAS[field] || field, o = order || 'asc';
    if (!['artistName', 'createdAt', 'name', 'newTrackAddedAt', 'releaseYear', 'title', 'trackCount', 'trackNo'].includes(f)) return null;
    if (o !== 'asc' && o !== 'desc') return null;
    return { field: f, order: o };
  }
  const stripCoverPrefix = id => { const t = String(id || '').trim(); for (const p of ['track_', 'album_', 'artist_']) if (t.startsWith(p)) return t.slice(p.length) || null; return t || null; };
  const ENVELOPE_ERR = { 99999: 'error.auth.expired', 120001: 'error.auth.invalid' };
  function envelopeError(code, msg) {
    let error;
    if (ENVELOPE_ERR[code]) error = makeError(ENVELOPE_ERR[code], {}, msg || '');
    else if (msg) error = makeError('error.server.response', { code, message: msg }, msg);
    else error = makeError('error.request.failed', { code }, '');
    error.code = code;
    return error;
  }
  const fmtBitrate = bps => bps >= 1e6 ? (bps / 1e6).toFixed(1).replace(/\.0$/, '') + ' Mbps' : Math.round(bps / 1e3) + ' kbps';
  function qualityOf(spec) {
    if (!spec) return '';
    if (/dsd/i.test(spec.codec || spec.format || '')) return 'DSD64';
    const khz = spec.sampleRate ? Math.round(spec.sampleRate / 1000 * 10) / 10 : null;
    const bits = spec.bitDepth ? spec.bitDepth + 'bit' : null;
    if (bits && khz && (spec.bitDepth > 16 || khz > 48)) return `${bits}/${khz}kHz`;
    if (bits && khz) return `${bits}/${khz}kHz`;
    if (spec.bitrate) return fmtBitrate(spec.bitrate);
    return '';
  }
  function humanSize(n) { if (!n && n !== 0) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0, v = n; while (v >= 1024 && i < 3) { v /= 1024; i++; } return (i ? v.toFixed(1) : v) + ' ' + u[i]; }

  /* 容器后缀：服务端 audioSpec.format / codec → 实际文件后缀。
     只覆盖能确定的容器；DSD 等拿不准的宁可不给后缀，也不编一个错的。 */
  const CONTAINER_EXT = {
    flac: 'flac', mp3: 'mp3', m4a: 'm4a', aac: 'aac', wav: 'wav', wave: 'wav',
    ogg: 'ogg', oga: 'ogg', opus: 'opus', ape: 'ape', alac: 'alac', aiff: 'aiff', wv: 'wv'
  };
  /* 文件名：服务端给了 audioSpec.path 就用它的真实文件名（去掉目录）；
     没给就用「标题 + 容器后缀」推导。 */
  function fileNameOf(track) {
    if (!track) return '';
    const spec = track.spec || {};
    const p = spec.path || track.path;
    if (p) {
      const base = String(p).split(/[\\/]/).filter(Boolean).pop();
      if (base) return base;
    }
    const fmt = String(spec.format || spec.codec || track.fmt || '').toLowerCase();
    const ext = CONTAINER_EXT[fmt];
    const title = track.t || '';
    return ext ? `${title}.${ext}` : title;
  }
  /* 时间戳 → 本地时间。服务端可能是秒 / 毫秒 / ISO 字符串，都试一遍。 */
  function fmtTime(v) {
    if (v === undefined || v === null || v === '') return '';
    const d = typeof v === 'number'
      ? new Date(v < 1e12 ? v * 1000 : v)
      : new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return typeof I18N !== 'undefined' && I18N.dateTime ? I18N.dateTime(d) : d.toLocaleString('zh-CN');
  }
  /* 歌曲信息行：全部来自服务端真实字段，没有的就不写这一行（不编造路径）。标签存目录键，由视图按当前语言渲染。 */
  function trackInfoRows(t) {
    if (!t) return [];
    const spec = t.spec || {};
    const rows = [];
    const add = (k, v) => { if (v !== undefined && v !== null && v !== '') rows.push([k, String(v)]); };
    add('info.song', t.t);
    add('info.artist', t.a);
    add('info.album', t.al);
    add('info.duration', mmss(t.d || 0));
    add('info.format', t.fmt);
    add('info.quality', t.q);
    add('info.size', t.size);
    if (spec.sampleRate) add('info.sampleRate', (spec.sampleRate / 1000).toFixed(spec.sampleRate % 1000 ? 1 : 0) + ' kHz');
    if (spec.bitDepth) add('info.bitDepth', spec.bitDepth + ' bit');
    if (spec.bitrate) add('info.bitrate', fmtBitrate(spec.bitrate));
    add('info.fileName', fileNameOf(t));
    if (spec.path) add('info.filePath', spec.path);
    add('info.guid', t.guid);
    if (t.createdAt) add('info.createdAt', fmtTime(t.createdAt));
    return rows;
  }
  /* 剪贴板：先走同步 execCommand（仍在用户手势里，WebView2/Chromium 都可用），
     失败再退回标准异步 API。两步都在同一个用户手势触发链上。 */
  async function copyText(text) {
    const s = String(text === undefined || text === null ? '' : text);
    if (!s) return false;
    try {
      if (typeof document !== 'undefined' && document.createElement) {
        const ta = document.createElement('textarea');
        ta.value = s;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, s.length);
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) return true;
      }
    } catch (e) { /* 落到异步 API */ }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(s);
        return true;
      }
    } catch (e) { /* 剪贴板不可用 */ }
    return false;
  }

  /* 服务端对象 → 原型 mock 形状（视图层零改动） */
  function mapTrack(t) {
    const spec = t.audioSpec || {};
    const artists = (Array.isArray(t.artists) ? t.artists : []).map(a => (a && a.name) || '').filter(Boolean);
    return {
      id: t.guid, guid: t.guid, t: t.title || spec.path || tr('state.unknownTrack'), a: artists.join(' / ') || tr('state.unknownArtist'),
      al: (t.album && t.album.name) || '', d: Math.round((t.duration || 0) / 1000),
      fmt: (spec.format || spec.codec || '').toUpperCase(), q: qualityOf(spec), size: humanSize(spec.size),
      fav: 0, cue: !!t.isCue, coverId: t.coverId || (t.album && t.album.coverId) || null,
      alId: (t.album && t.album.guid) || '', arIds: (t.artists || []).map(a => a && a.guid).filter(Boolean),
      spec, createdAt: t.createdAt
    };
  }
  function mapAlbum(a) {
    const artists = (Array.isArray(a.artists) ? a.artists : []).map(x => (x && x.name) || '').filter(Boolean);
    const spec = (a.tracks && a.tracks[0] && a.tracks[0].audioSpec) || null;
    const y = a.originalReleaseYear != null ? String(a.originalReleaseYear) : (a.releaseDate ? String(a.releaseDate).slice(0, 4) : '');
    // 服务端按 newTrackAddedAt 排序；不同版本字段名不一致，按优先级兜底
    const addedAt = a.newTrackAddedAt != null ? a.newTrackAddedAt
      : a.createdAt != null ? a.createdAt
        : a.addedAt != null ? a.addedAt : null;
    return {
      id: a.guid, t: a.name || tr('state.unknownAlbum'), a: artists.join(' / ') || tr('state.unknownArtist'),
      y, n: a.trackCount != null ? a.trackCount : (a.tracks ? a.tracks.length : 0),
      fmt: spec ? (spec.format || '').toUpperCase() : '', q: qualityOf(spec),
      pal: PALS[hash(a.guid || a.name || '') % PALS.length], coverId: a.coverId || null,
      addedAt
    };
  }

  /* 入库时间 → 毫秒。兼容秒 / 毫秒时间戳与 ISO 字符串；无法识别返回 NaN。 */
  function albumAddedAtMs(a) {
    const v = a && a.addedAt;
    if (typeof v !== 'number' && typeof v !== 'string') return NaN;
    if (typeof v === 'string' && v.trim() === '') return NaN;
    if (typeof v === 'number') return Number.isFinite(v) ? (v < 1e12 ? v * 1000 : v) : NaN;
    const n = Number(v);
    if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : NaN;
  }

  /* 首页「最近添加」：有入库时间就按时间倒序并统计本周；没有就回退原顺序。 */
  function recentAlbums(list, opts = {}) {
    const all = Array.isArray(list) ? list : [];
    const now = Number.isFinite(opts.now) ? opts.now : Date.now();
    const days = Number.isFinite(opts.days) ? opts.days : 7;
    const limit = Number.isFinite(opts.limit) ? opts.limit : 6;
    const dated = [];
    for (const a of all) {
      const ms = albumAddedAtMs(a);
      if (Number.isFinite(ms)) dated.push({ a, ms });
    }
    if (!dated.length) return { list: all.slice(0, limit), weekCount: null, total: all.length };
    dated.sort((x, y) => y.ms - x.ms);
    const cutoff = now - days * 86400000;
    return {
      list: dated.slice(0, limit).map(x => x.a),
      weekCount: dated.filter(x => x.ms >= cutoff).length,
      total: all.length
    };
  }
  function mapArtist(a) {
    return { id: a.guid, name: a.name || '', albums: a.albumCount || 0, songs: a.trackCount || 0, pal: PALS[hash(a.guid || a.name || '') % PALS.length], coverId: a.coverId || null, bio: '' };
  }
  function mapGenre(g) { return { id: g.guid, t: g.name, n: g.trackCount || 0, pal: PALS[hash(g.guid || g.name || '') % PALS.length], coverId: g.coverId || null }; }
  function mapPlaylist(p) { return { id: p.guid, t: p.name || '', n: p.trackCount || 0, pal: PALS[hash(p.guid || p.name || '') % PALS.length], d: '', coverId: p.coverId || null, songs: [] }; }

  /* ============ API 调用 ============ */
  /* GET 遇到网络层失败按退避重试；POST / 写操作不自动重试（避免重复写入）。
     服务端返回的业务错误码不在重试范围内（见 api 的下方判断）。 */
  const RETRY_DELAYS = [300, 900];
  async function withRetry(fn, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase();
    const delays = method === 'GET' ? (opts.delays || RETRY_DELAYS) : [];
    const sleep = opts.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    let attempt = 0;
    for (;;) {
      try { return await fn(attempt); }
      catch (e) {
        if (attempt >= delays.length) throw e;
        await sleep(delays[attempt]);
        attempt += 1;
      }
    }
  }
  async function api(method, path, query, body) {
    if (!invoke) throw makeError('error.noTauri');
    const env = await withRetry(
      () => invoke('api', { method, path, query: query || null, body: body || null }),
      { method }
    );
    if (!env || typeof env.code !== 'number') throw makeError('error.response.invalid');
    if (env.code !== 0) throw envelopeError(env.code, env.msg);
    return env.data;
  }
  const GET = (path, query) => api('GET', path, query, null);
  const POST = (path, body) => api('POST', path, null, body || {});

  /* 实测结论（G1–G4）：
   * - 令牌只走 cookie（Rust 注入），前端无感
   * - 封面 coverId 必须带 track_/album_ 前缀；size 参数服务端忽略
   * - 专辑年份字段 releaseDate（字符串） */
  function coverUrl(coverId) {
    const t = String(coverId || '').trim();
    return t ? `${MEDIA_ORIGIN}/cover?coverId=${encodeURIComponent(t)}` : null;
  }
  /* 封面：有 coverId 用真实图（SVG 兜底），否则生成式 SVG */
  function coverHTML(obj, size, radius, mark) {
    const url = obj && coverUrl(obj.coverId);
    // size=0 表示交给容器 CSS 控制尺寸（如 .mosaic 网格）
    const style = size ? `width:${size}px;height:${size}px;` : '';
    if (radius) style += `border-radius:${radius}px;`;
    const fallback = coverSVG(obj ? (obj.al || obj.t || obj.name || obj.id) : 'x', (obj && obj.pal) || PALS[0], mark);
    // 尺寸由 .cover img 的 CSS 统一控制（absolute + object-fit），此处不再内联
    // 不用内联 onerror：CSP 未开 script-src 'unsafe-inline'，内联事件属性会被拦掉（兜底失效）。
    // 统一由全局的捕获阶段 error 委托处理（见文件末尾）。
    const img = url
      ? `<img src="${url}" alt="" loading="lazy">`
      : fallback;
    return `<div class="cover" style="${style}">${img}</div>`;
  }

  async function probe(addr) {
    const a = parseAddress(addr);
    if (!a.ok) throw makeError(a.code);
    const cfg = await invoke('probe', { addr: a.base });
    return cfg; // {serverName, serverVersion, initialized}
  }
  async function login(addr, username, password) {
    const a = parseAddress(addr);
    if (!a.ok) throw makeError(a.code);
    if (!username.trim()) throw makeError('error.auth.usernameRequired');
    if (!password) throw makeError('error.auth.passwordRequired');
    const r = await invoke('login', { addr: a.base, username: username.trim(), password });
    return r; // {user, base, server_name, server_version}
  }
  async function restoreSession() { return invoke('restore_session'); }
  async function logout() {
    await pauseReal();
    return invoke('logout');
  }

  /* 播放状态持久化（Rust 侧 store.json） */
  let saveTimer = 0;
  function scheduleSave() {
    if (!hasTauri) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { savePlayback(); }, 1500);
  }
  async function savePlayback() {
    if (!hasTauri || store.libraryStatus !== 'ready') return;
    const pb = {
      queue: store.queue,
      current: store.now || '',
      position: Math.max(0, Math.round(store.pos || 0)),
      volume: store.vol / 100,
      mode: store.mode || 'seq'
    };
    try { await invoke('state_set', { pb }); } catch (e) { /* 落盘失败不影响使用 */ }
  }
  async function loadPlayback() {
    if (!hasTauri) return null;
    try { return await invoke('state_get'); } catch (e) { return null; }
  }

  /* 界面设置（主题 / 均衡器 / 歌词偏移等）持久化到 Rust 侧 settings.json */
  async function loadSettings() {
    if (!hasTauri) return null;
    try { return await invoke('settings_get'); } catch (e) { return null; }
  }
  async function saveSettings(v) {
    if (!hasTauri) return;
    try { await invoke('settings_set', { v }); } catch (e) { /* 落盘失败不影响使用 */ }
  }
  async function traySetLocale(locale) {
    if (!hasTauri) return;
    return invoke('tray_set_locale', { locale });
  }

  /* ============ 搜索 ============ */
  /* 服务端搜索：四类各取前 N 条 */
  async function search(q, limit) {
    const query = String(q || '').trim();
    if (!query || !hasTauri) return null;
    const n = limit || 50;
    const [tracks, albums, artists, playlists] = await Promise.all([
      GET('/search/track', { q: query, page: 1, size: n }).catch(() => null),
      GET('/search/album', { q: query, page: 1, size: n }).catch(() => null),
      GET('/search/artist', { q: query, page: 1, size: n }).catch(() => null),
      GET('/search/playlist', { q: query, page: 1, size: n }).catch(() => null)
    ]);
    return {
      tracks: ((tracks && tracks.list) || []).map(mapTrack),
      albums: ((albums && albums.list) || []).map(mapAlbum),
      artists: ((artists && artists.list) || []).map(mapArtist),
      playlists: ((playlists && playlists.list) || []).map(mapPlaylist)
    };
  }
  /* 搜索建议（用于下拉） */
  async function searchSuggest(q) {
    if (!q || !hasTauri) return null;
    const d = await GET('/search/suggest', { q }).catch(() => null);
    if (!d) return null;
    return {
      tracks: ((d.track && d.track.items) || []).map(mapTrack),
      total: d.track ? d.track.total : 0
    };
  }

  /* ============ 歌单写操作（服务端） ============ */
  /* 参数已实测：create {name} · edit {guid,name} · delete {guid}
     add-track {guid,trackGUIDs} · remove-track {guid,trackGUIDs} */
  async function playlistCreate(name) {
    const d = await POST('/playlist/create', { name: String(name || '').trim() });
    invalidate('playlist');
    return mapPlaylist(d);
  }
  async function playlistEdit(guid, patch) {
    await POST('/playlist/edit', Object.assign({ guid }, patch || {}));
    invalidate('playlist', guid);
    return true;
  }
  async function playlistDelete(guid) {
    await POST('/playlist/delete', { guid });
    invalidate('playlist', guid);
    return true;
  }
  async function playlistAddTracks(guid, trackGuids) {
    if (!guid || !trackGuids || !trackGuids.length) return false;
    await POST('/playlist/add-track', { guid, trackGUIDs: trackGuids });
    invalidate('playlist', guid);
    return true;
  }
  async function playlistRemoveTracks(guid, trackGuids) {
    if (!guid || !trackGuids || !trackGuids.length) return false;
    await POST('/playlist/remove-track', { guid, trackGUIDs: trackGuids });
    invalidate('playlist', guid);
    return true;
  }

  /* ============ 音乐库目录（授权目录） ============ */
  /* GET /app-center/authed-dir/list → [{path,storageType,permission,...}] */
  /* GET /app-center/authed-dir/sub/list?parent=<path> → [{path,name}] */
  async function authedDirs() {
    if (!hasTauri) return [];
    try {
      const d = await GET('/app-center/authed-dir/list');
      return (d && d.list) || [];
    } catch (e) {
      reportErr('AUTHEED_DIR_ERR ' + (e && e.message || e));
      return [];
    }
  }
  async function authedDirSubs(parent) {
    if (!hasTauri || !parent) return [];
    try {
      const d = await GET('/app-center/authed-dir/sub/list', { parent });
      return (d && d.list) || [];
    } catch (e) {
      return [];
    }
  }

  /* ============ 文件夹浏览（folder-view） ============
   * 服务端：GET /folder-view/list?parentPath=<绝对路径>&sort=title,asc
   *   → { folder: { name, path, itemCount, folders:[{name,path,itemCount}], tracks:[曲目对象] } }
   * 实测：parentPath 必须是服务端认可的绝对路径，传 / 或空串会 100005 / 100002。
   * 根路径从 /shared-library/list 取（member 账号也能读；/app-center/authed-dir/list 是 admin only）。
   */
  async function libraryRoots() {
    if (!hasTauri) return [];
    try {
      const d = await GET('/shared-library/list');
      return ((d && d.list) || []).filter(x => x && x.path);
    } catch (e) {
      reportErr('SHARED_LIB_ERR ' + (e && e.message || e));
      return [];
    }
  }

  async function folderView(parentPath) {
    if (!hasTauri) return null;
    try {
      const d = await GET('/folder-view/list', { parentPath: parentPath || '', sort: 'title,asc' });
      const f = (d && d.folder) || null;
      if (!f) return null;
      // 曲目转成全局表形状（服务端 folder-view 的曲目结构与 /track/list 一致）
      return Object.assign({}, f, { tracks: (f.tracks || []).map(mapTrack) });
    } catch (e) {
      reportErr('FOLDER_VIEW_ERR ' + (e && e.message || e));
      return null;
    }
  }

  /* 清空最近播放：服务端只提供按 guid 删除（POST /play-history/delete {trackGUIDs:[...]}），
     没有「清空全部」端点 —— 所以要逐首删除当前列表里的全部曲目。 */
  async function clearPlayHistory(guids) {
    const list = (guids || []).filter(Boolean);
    if (!list.length) return true;
    try {
      await POST('/play-history/delete', { trackGUIDs: list });
      return true;
    } catch (e) {
      toast({ key: 'error.libraryHistory.clearFailed', params: { detail: errText(e) } });
      return false;
    }
  }

  /* ============ 详情数据（按需拉取，带缓存） ============ */
  const detailCache = new Map();
  /* 写操作后调用：guid 省略则清掉该 kind 的全部缓存 */
  function invalidate(kind, guid) {
    if (!kind) { detailCache.clear(); return; }
    const prefix = kind + ':';
    for (const k of [...detailCache.keys()]) {
      if (k.startsWith(prefix) && (!guid || k === prefix + guid)) detailCache.delete(k);
    }
  }
  async function detail(kind, guid, fetcher) {
    if (!guid) return null;
    const key = kind + ':' + guid;
    if (detailCache.has(key)) return detailCache.get(key);
    const p = (async () => {
      try { return await fetcher(); } catch (e) { return null; }
    })();
    detailCache.set(key, p);
    const v = await p;
    if (v === null) detailCache.delete(key);   // 失败不缓存，允许重试
    return v;
  }

  /* 专辑详情：{ album, tracks[] } */
  async function albumDetail(guid) {
    return detail('album', guid, async () => {
      const [a, tracks] = await Promise.all([
        GET('/album/detail', { guid }),
        fetchPaged('/track/album-detail/list', { albumGUID: guid, sort: JSON.stringify({ field: 'trackNo', order: 'asc' }) })
      ]);
      return { album: mapAlbum(a), tracks: tracks.map(mapTrack) };
    });
  }
  /* 歌单列表：只取每个歌单的前 4 首（封面用），供四宫格渲染。
     不走 playlistDetail（那会拉完整个歌单），也不写详情缓存。 */
  async function playlistPreviews(list) {
    return Promise.all(list.slice(0, 24).map(async p => {
      try {
        const d = await GET('/track/playlist-detail/list', {
          playlistGUID: p.id, page: 1, size: 4,
          sort: JSON.stringify({ field: 'trackAddedAt', order: 'asc' })
        });
        return ((d && d.list) || []).map(mapTrack);
      } catch (e) { return []; }
    }));
  }

  /* 歌手详情：{ artist, tracks[], albums[] } */
  async function artistDetail(guid) {
    return detail('artist', guid, async () => {
      const [a, tracks] = await Promise.all([
        GET('/artist/detail', { guid }),
        fetchPaged('/track/artist-detail/list', { artistGUID: guid, sort: JSON.stringify({ field: 'trackNo', order: 'asc' }) })
      ]);
      const al = await GET('/album/list', { page: 1, size: 200, sort: JSON.stringify({ field: 'newTrackAddedAt', order: 'desc' }) })
        .catch(() => ({ list: [] }));
      const albums = (al.list || []).map(mapAlbum);
      const mine = albums.filter(x => (a.artists || []).some(y => y.guid === a.guid));
      return { artist: mapArtist(a), tracks: tracks.map(mapTrack), albums: mine };
    });
  }
  /* 歌单详情：{ playlist, tracks[] } */
  async function playlistDetail(guid) {
    return detail('playlist', guid, async () => {
      const [p, tracks] = await Promise.all([
        GET('/playlist/detail', { guid }),
        fetchPaged('/track/playlist-detail/list', { playlistGUID: guid, sort: JSON.stringify({ field: 'trackAddedAt', order: 'asc' }) })
      ]);
      return { playlist: mapPlaylist(p), tracks: tracks.map(mapTrack) };
    });
  }
  /* 风格详情：{ genre, tracks[] } */
  async function genreDetail(guid) {
    return detail('genre', guid, async () => {
      const [g, tracks] = await Promise.all([
        GET('/genre/detail', { guid }),
        fetchPaged('/track/genre-detail/list', { genreGUID: guid, sort: JSON.stringify({ field: 'title', order: 'asc' }) })
      ]);
      return { genre: mapGenre(g), tracks: tracks.map(mapTrack) };
    });
  }

  /* ============ 歌词 ============ */
  /* LRC 解析：[mm:ss.xxx] 文本 → [[秒, 文本], …] */
  function parseLRC(content) {
    const out = [];
    const lines = String(content || '').split(/\r?\n/);
    const re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    for (const line of lines) {
      re.lastIndex = 0;
      const stamps = [];
      let m;
      while ((m = re.exec(line))) {
        const min = +m[1], sec = +m[2];
        const frac = m[3] ? +m[3] : 0;
        // .xx 视为厘秒，.xxx 视为毫秒
        const ms = m[3] && m[3].length === 2 ? frac * 10 : frac;
        stamps.push(min * 60 + sec + ms / 1000);
      }
      if (!stamps.length) continue;
      const text = line.replace(re, '').trim();
      for (const t of stamps) out.push([t, text]);
    }
    out.sort((a, b) => a[0] - b[0]);
    return out;
  }
  /* 拉取并缓存歌词；返回 [[秒,文本],…]（无歌词返回空数组） */
  async function loadLyrics(guid) {
    if (!guid) return [];
    if (!hasTauri) return [];
    if (lyricCache[guid]) return lyricCache[guid];
    try {
      const d = await GET('/lyric/list', { trackGUID: guid });
      const list = (d && d.list) || [];
      // 纯播放器不提供歌词翻译：只取原文（source:1）
      const src = list.find(x => x.source === 1) || list[0];
      const main = parseLRC(src && src.content);
      lyricCache[guid] = { main };
      return lyricCache[guid];
    } catch (e) {
      lyricCache[guid] = { main: [] };
      return lyricCache[guid];
    }
  }
  let lyricCache = {};

  /* ============ 系统媒体控制 ============
     两条通道并存：
     - 原生 SMTC（Rust 发布端，Windows）：可靠映射到系统面板与媒体键，优先使用；
     - navigator.mediaSession：WebView2 宿主支持时作为补充，不支持也不影响原生通道。 */
  function smtcPayload(s, playing, pos) {
    return {
      title: (s && s.t) || '',
      artist: (s && s.a) || '',
      album: (s && s.al) || '',
      playing: !!playing,
      position: Math.max(0, Number(pos) || 0),
      duration: Math.max(0, Number(s && s.d) || 0)
    };
  }
  function updateNativeSmtc(s) {
    if (!hasTauri) return;
    try {
      const p = invoke('smtc_update', { state: smtcPayload(s, store.playing, store.pos) });
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* 原生 SMTC 不可用时保留 Web 通道 */ }
  }
  function updateMediaSession() {
    if (!hasTauri) return;
    const s = songById(store.now);
    if (!s) return;
    updateNativeSmtc(s);
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      if (window.MediaMetadata) {
        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: s.t || '',
          artist: s.a || '',
          album: s.al || ''
        });
      }
      navigator.mediaSession.playbackState = store.playing ? 'playing' : 'paused';
      // 进度：playbackPosition + playbackRate
      if (navigator.mediaSession.setPositionState) {
        try {
          navigator.mediaSession.setPositionState({
            duration: s.d || 0,
            playbackPosition: Math.min(store.pos || 0, s.d || 0),
            playbackRate: store.playing ? 1 : 0
          });
        } catch (e) { /* duration 未就绪时会抛，忽略 */ }
      }
    } catch (e) { /* 媒体面板不可用时忽略 */ }
  }
  /* 原生 SMTC 按钮 / Web 媒体键共用的动作语义。
     Play 与 Pause 是独立按钮：已经在播放时按 Play 不能反而暂停。 */
  function handleMediaAction(action) {
    const s = songById(store.now);
    switch (action) {
      case 'play':
        if (!store.playing) dispatch('playtoggle');
        break;
      case 'pause':
      case 'stop':
        if (store.playing) dispatch('playtoggle');
        break;
      case 'toggle': dispatch('playtoggle'); break;
      case 'next': dispatch('next'); break;
      case 'previous': dispatch('prev'); break;
      case 'forward': {
        const to = Math.min(s ? (s.d || 0) : 0, (store.pos || 0) + 10);
        store.pos = to; seekReal(to); rerender(); updateMediaSession();
        break;
      }
      case 'rewind': {
        const to = Math.max(0, (store.pos || 0) - 10);
        store.pos = to; seekReal(to); rerender(); updateMediaSession();
        break;
      }
      default: return false;
    }
    return true;
  }
  /* 监听 Rust 侧 ButtonPressed → fntune:smtc */
  function bindSmtcActions() {
    if (!hasTauri) return;
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    try {
      const p = ev.listen('fntune:smtc', e => {
        try { handleMediaAction(e && e.payload); }
        catch (err) { reportErr('SMTC_ACTION ' + (err && err.message || err)); }
      });
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* 事件桥不可用时忽略 */ }
  }
  /* 绑定系统媒体键（播放/暂停/上下曲）到内部状态机 */
  function bindMediaSessionActions() {
    if (!hasTauri || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const act = {
      play: () => handleMediaAction('play'),
      pause: () => handleMediaAction('pause'),
      stop: () => handleMediaAction('stop'),
      previoustrack: () => handleMediaAction('previous'),
      nexttrack: () => handleMediaAction('next'),
      seekbackward: d => { store.pos = Math.max(0, store.pos - (d && d.seekOffset || 10)); seekReal(store.pos); rerender(); updateMediaSession(); },
      seekforward: d => { store.pos = Math.min(songById(store.now).d, store.pos + (d && d.seekOffset || 10)); seekReal(store.pos); rerender(); updateMediaSession(); },
      seekto: d => { if (d && d.seekTime != null) { store.pos = d.seekTime; seekReal(d.seekTime); rerender(); updateMediaSession(); } }
    };
    for (const k in act) {
      try { navigator.mediaSession.setActionHandler(k, act[k]); } catch (e) { /* 不支持的 action 忽略 */ }
    }
  }

  /* E2E 自检：第二批功能（授权目录 / 歌单写操作） */
  async function selftestBatch2() {
    const out = { dirs: [], subCount: 0, pl: null, err: null };
    try {
      out.dirs = await authedDirs();
      if (out.dirs[0]) out.subCount = (await authedDirSubs(out.dirs[0].path)).length;
      // 歌单写操作全链路
      const name = '__fntune_e2e_' + Date.now();
      const p = await playlistCreate(name);
      const t = SONGS[0];
      if (t) await playlistAddTracks(p.id, [t.guid || t.id]);
      await playlistEdit(p.id, { name: name + '_r' });
      await playlistDelete(p.id);
      out.pl = { ok: true, guid: p.id };
    } catch (e) {
      out.err = (e && e.message) || String(e);
    }
    return out;
  }

  /* 测试辅助：强制走转码 + HLS 播放（验证 hls.js 与 fnmedia HLS 代理） */
  async function testTranscodePlay() {
    const s = SONGS[0];
    if (!s) return { err: 'no-track' };
    const guid = s.guid || s.id;
    const request = beginPlayback();
    const ok = await startTranscode(guid, 0, request);
    return { ok, guid, hlsSupported: !!(window.Hls && window.Hls.isSupported()) };
  }

  /* ============ 数据灌入（原地替换 mock 全局，视图零改动） ============ */
  function refill(arr, items) { arr.length = 0; for (const x of items) arr.push(x); }
  /* 把新曲目并入全局表并建索引（搜索结果里的曲目播放条与详情才能找到） */
  function addSongs(list) {
    const fresh = (list || []).filter(s => s && s.id != null && !songById(s.id));
    for (const s of fresh) SONGS.push(s);
    indexSongs(fresh);
    return fresh.length;
  }
  async function fetchPaged(path, params, cap) {
    const size = 200, out = [];
    const maxPages = cap || 500; // 最多 10 万条
    for (let page = 1; page <= maxPages; page++) {
      const d = await GET(path, Object.assign({ page, size }, params || {}));
      const list = (d && d.list) || [];
      out.push(...list);
      if (!d || !d.total || out.length >= d.total || !list.length) break;
      if (page === maxPages) reportErr('PAGE_TRUNCATED ' + path + ' got=' + out.length + ' total=' + d.total);
    }
    return out;
  }
  function rebuildDerived(favIds, recent) {
    // 队列 / 收藏 / 最近：由灌入后的 SONGS 重建
    store.queue = SONGS.slice(1, 12).map(s => s.id);
    store.past = [];
    store.now = SONGS[0]?.id || null;
    store.playing = false; store.pos = 0;
    store.favs = new Set(favIds.filter(id => songById(id)));
    store.recent = recent.filter(r => songById(r.id)).slice(0, 60);
    store.resume = [];   // 由 restorePlayback() 从持久化状态填充
    store.playlists = store.playlists.filter(p => p.songs.every(id => songById(id)));
  }
  async function hydrate() {
    const [tracks, albums, artists, genres, favs, history, pls] = await Promise.all([
      fetchPaged('/track/list'),
      fetchPaged('/album/list', { sort: JSON.stringify({ field: 'newTrackAddedAt', order: 'desc' }) }),
      fetchPaged('/artist/list', { sort: JSON.stringify({ field: 'trackCount', order: 'desc' }) }),
      fetchPaged('/genre/list', { sort: JSON.stringify({ field: 'trackCount', order: 'desc' }) }),
      fetchPaged('/favorite-track/list').catch(() => []),
      fetchPaged('/play-history/list').catch(() => []),
      fetchPaged('/playlist/list').catch(() => [])
    ]);
    reindexSongs(SONGS, tracks.map(mapTrack));
    refill(ALBUMS, albums.map(mapAlbum));
    refill(ARTISTS, artists.map(mapArtist));
    // 专辑列表接口不含音质 → 用曲目表回填每张专辑的格式/音质（Hi-Res、DSD chip 依赖它）
    {
      const acc = new Map();
      for (const t of tracks) {
        const ag = t.alId;
        if (!ag) continue;
        const prev = acc.get(ag);
        // 取"最好"的那条：Hi-Res 优先，其次 DSD
        const rank = s => /24bit|DSD/i.test(s.q || '') ? 3 : (/DSD/i.test(s.fmt || '') ? 2 : 1);
        if (!prev || rank(t) > rank(prev)) acc.set(ag, t);
      }
      for (const a of ALBUMS) {
        const t = acc.get(a.id);
        if (!t) continue;
        if (!a.fmt) a.fmt = t.fmt;
        if (!a.q) a.q = t.q;
      }
    }
    refill(GENRES, genres.map(mapGenre));
    refill(PLAYLISTS, pls.map(mapPlaylist));
    // 歌单预览（取前 4 首做四宫格封面）；失败不阻塞其他数据。n 保持服务端的 trackCount
    if (pls.length) {
      try {
        const prev = await playlistPreviews(PLAYLISTS.slice());
        for (let i = 0; i < prev.length && i < PLAYLISTS.length; i++) {
          PLAYLISTS[i].songs = prev[i].map(t => t.id);
        }
      } catch (e) { reportErr('PLAYLIST_PREVIEW_ERR ' + (e.message || e)); }
    }
    /* 收藏/最近播放返回的是完整曲目对象（实测） */
    const favIds = favs.map(f => f && (f.track && f.track.guid || f.guid)).filter(Boolean);
    const recent = (history || []).map(h => {
      const t = h && (h.track || h);
      if (!t || !t.guid) return null;
      const ts = h.playedAt || h.createdAt;
      let atTs = null;
      if (typeof ts === 'number' && Number.isFinite(ts)) atTs = ts < 1e12 ? ts * 1000 : ts;
      else if (typeof ts === 'string' && ts.trim()) {
        const n = Number(ts);
        atTs = Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : Date.parse(ts);
        if (!Number.isFinite(atTs)) atTs = null;
      }
      return { id: t.guid, atTs };
    }).filter(Boolean);
    refill(LYRICS, []);
    rebuildDerived(favIds, recent);
    // store.playlists 是视图层读的歌单列表；必须与服务端同步，否则歌单页恒为空。
    // 放在 rebuildDerived 之后：那里的 filter 只该清理本地 mock 歌单，不该动服务端数据。
    store.playlists = PLAYLISTS.map(p => ({ ...p, songs: p.songs || [] }));
    return SONGS.length;
  }

  /* ============ 媒体 ============ */
  const mediaUrl = guid => `${MEDIA_ORIGIN}/track/${encodeURIComponent(guid)}`;

  /* ============ 播放胶水 ============ */
  let audio = null, transcode = null, hbTimer = 0, hls = null;
  let playbackRequest = 0, mediaPositionRequest = -1, transcodeWork = Promise.resolve();
  const UNSUPPORTED = ['dsd', 'dts', 'dff', 'dsf', 'ape'];
  function playable(s) { return s && !UNSUPPORTED.includes((s.fmt || '').toLowerCase()); }
  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    // 接入 WebAudio 图（MediaElementSource）要求媒体是 CORS-clean，
    // 否则该节点只输出静音。fnmedia 代理的响应带 Access-Control-Allow-Origin: *，
    // 所以这里设 crossOrigin 是安全的（src 必须在设置 crossOrigin 之后才赋值）。
    audio.crossOrigin = 'anonymous';
    audio.volume = (store.mute ? 0 : store.vol / 100);
    // 播完只由 ended 推进队列；1s ticker 只同步显示（P1-7）
    audio.addEventListener('ended', () => {
      if (!audio.ended || !store.playing) return;
      next(true);
      rerender();
    });
    audio.addEventListener('error', () => { if (store.playing) toast({ key: 'error.track.unplayable' }); });
    /* 建图之后 <audio> 的声音全部走 WebAudio 图；
       上下文被系统挂起（休眠 / 长时间后台）会变成哑巴 —— 播放时拉回来。 */
    audio.addEventListener('play', () => { if (graphReady()) resumeGraph(); });
    return audio;
  }
  /* ============ WebAudio 图（频谱 / 均衡器 / 响度均衡） ============
     链路：audio → EQ×10 → 压缩器(响度) → 主增益 → 分析器 → destination
     关键约束：MediaElementSource 只能创建一次，且创建后 <audio> 的声音
     全部走图 —— 若 AudioContext 处于 suspended，图会输出静音。
     所以：先 resume() 确认 state==='running'，再创建 source；
     失败就完全不建图，播放路径不变（宁可没有效果，也不能没声音）。 */
  const EQ_FREQ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  let actx = null, aSrc = null, eqF = [], comp = null, mGain = null, analyser = null, freqBuf = null;
  function graphReady() { return !!analyser; }

  let graphPending = null;
  async function enableGraph() {
    if (graphReady()) { await resumeGraph(); return true; }
    /* 建图是异步的（要 await resume()）；两次调用会创建两个
       MediaElementSource，第二个必抛 —— 所以并发时复用同一个 Promise。 */
    if (graphPending) return graphPending;
    graphPending = buildGraph().finally(() => { graphPending = null; });
    return graphPending;
  }
  async function buildGraph() {
    const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    let ctx;
    try {
      ctx = new AC();
      await ctx.resume();
      if (ctx.state !== 'running') { try { ctx.close(); } catch (e) { } return false; }
    } catch (e) { return false; }
    /* 顺序很重要：先把整条链建好并接到 destination，
       最后才创建 MediaElementSource —— 一旦创建成功，<audio> 的声音
       就只从 source 节点出去；此前的任何失败都还没动过音频通路。 */
    try {
      const filters = EQ_FREQ.map(f => {
        const b = ctx.createBiquadFilter();
        b.type = 'peaking';
        b.frequency.value = f;
        b.Q.value = 1.1;
        b.gain.value = 0;
        return b;
      });
      let node = null;
      filters.forEach(b => { if (node) node.connect(b); node = b; });
      const c = ctx.createDynamicsCompressor();
      node.connect(c);
      const g = ctx.createGain();
      c.connect(g);
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      an.smoothingTimeConstant = 0.75;
      g.connect(an);
      an.connect(ctx.destination);
      /* 到这里为止都还没碰 <audio>；下面这一步失败则声音仍走原路径 */
      const src = ctx.createMediaElementSource(ensureAudio());
      src.connect(filters[0]);
      actx = ctx; aSrc = src; eqF = filters; comp = c; mGain = g; analyser = an;
      freqBuf = new Uint8Array(an.frequencyBinCount);
      return true;
    } catch (e) {
      reportErr('GRAPH_ERR ' + (e && e.message || e));
      try { ctx.close(); } catch (e2) { }
      actx = null; aSrc = null; eqF = []; comp = null; mGain = null; analyser = null;
      return false;
    }
  }
  async function resumeGraph() {
    if (!actx) return false;
    try { if (actx.state !== 'running') await actx.resume(); return actx.state === 'running'; }
    catch (e) { return false; }
  }
  /* 把当前设置一次性推给图（建图完成后调用） */
  function applySettingsToGraph() {
    if (!graphReady()) return false;
    const s = store.set || {};
    setEq(s.eqBands, s.eq);
    setLoudness(s.loudness);
    return true;
  }
  /* 均衡器：bands 为 ±12 dB 的 10 段增益 */
  function setEq(bands, on) {
    if (!graphReady()) return false;
    const list = bands || [];
    eqF.forEach((f, i) => { f.gain.value = on ? (+list[i] || 0) : 0; });
    return true;
  }
  /* 响度均衡：用压缩器压平动态 + 主增益补偿（近似 EBU R128） */
  function setLoudness(on) {
    if (!graphReady()) return false;
    const t = comp.threshold, r = comp.ratio, k = comp.knee, at = comp.attack, rel = comp.release;
    if (on) { t.value = -26; r.value = 12; k.value = 24; at.value = 0.004; rel.value = 0.25; mGain.gain.value = 1.6; }
    else { t.value = 0; r.value = 1; k.value = 0; at.value = 0.003; rel.value = 0.25; mGain.gain.value = 1; }
    return true;
  }
  /* 频谱：把线性频段分箱成 count 根条（0–1） */
  function spectrum(count) {
    const n = count || 32;
    if (!graphReady()) return null;
    try {
      analyser.getByteFrequencyData(freqBuf);
      const nyquist = actx.sampleRate / 2;
      const bin = nyquist / freqBuf.length;
      const fmin = 30, fmax = 16000, out = new Array(n);
      for (let i = 0; i < n; i++) {
        const f0 = fmin * Math.pow(fmax / fmin, i / n);
        const f1 = fmin * Math.pow(fmax / fmin, (i + 1) / n);
        const a = Math.min(freqBuf.length - 1, Math.floor(f0 / bin));
        const b = Math.min(freqBuf.length, Math.max(a + 1, Math.ceil(f1 / bin)));
        let m = 0;
        for (let k = a; k < b; k++) if (freqBuf[k] > m) m = freqBuf[k];
        out[i] = m / 255;
      }
      return out;
    } catch (e) { return null; }
  }

  /* ============ 自动更新检测 ============
     只检测 + 打开下载页，不静默替换安装包（未签名的包静默替换风险太高）。
     Rust 侧负责版本比较与链接白名单，这里只做桥接。 */
  async function checkUpdate() {
    if (!hasTauri) return null;
    try {
      return await invoke('update_check');
    } catch (e) {
      reportErr('UPDATE_ERR ' + (e && e.message || e));
      return null;
    }
  }
  async function openReleasePage(url) {
    if (!hasTauri) { window.open(url, '_blank', 'noopener'); return false; }
    try {
      await invoke('open_release_page', { url });
      return true;
    } catch (e) {
      reportErr('UPDATE_OPEN_ERR ' + (e && e.message || e));
      return false;
    }
  }
  async function appVersion() {
    if (!hasTauri) return '0.1.0';
    try { return await invoke('app_version'); } catch (e) { return '0.1.0'; }
  }

  /* 播放状态（供 E2E 断言与 SMTC 使用） */
  function playbackState() {
    return {
      src: audio ? audio.src : null,
      duration: audio ? audio.duration : 0,
      currentTime: audio ? audio.currentTime : 0,
      paused: audio ? audio.paused : true,
      readyState: audio ? audio.readyState : 0,
      volume: audio ? audio.volume : 0,
      hls: !!hls
    };
  }

  /* ---------- 转码播放（服务端转码 → fMP4 HLS → hls.js） ---------- */
  /* 服务端返回 /music/api/v1/track/hls/<guid>/preset.m3u8，m3u8 内是相对路径，
   * 因此要走 fnmedia:// 代理（代理注入 token），URL 形如：
   *   http://fnmedia.localhost/hls/<guid>/preset.m3u8
   */
  function quitTranscode(guid) {
    return POST('/track/transcode/quit', { guid }).catch(() => {});
  }

  function startTranscode(guid, at, request) {
    // NAS 以 guid 标识任务。串行完成清理，避免旧任务的 quit 关闭同曲目的新任务。
    const work = transcodeWork.then(async () => {
      if (request !== playbackRequest) return false;
      try {
        await POST('/track/transcode', { guid, output: { codec: 'flac', bitrate: 256 } });
      } catch (e) {
        if (request === playbackRequest) toast({ key: 'error.transcode.failed' });
        return false;
      }
      let attached = false;
      if (request === playbackRequest) {
        try { attached = playHls(guid, at, request); }
        catch (e) { destroyHls(); toast({ key: 'error.transcode.failed' }); }
      }
      if (!attached) {
        await quitTranscode(guid);
        return false;
      }
      transcode = guid;
      hbTimer = setInterval(() => {
        POST('/track/transcode/heartbeat', { guid }).catch(() => {});
      }, 10000);
      return true;
    });
    transcodeWork = work.catch(() => {});
    return work;
  }

  function destroyHls() {
    const player = hls;
    hls = null;
    if (player) {
      try { player.destroy(); } catch (e) { reportErr('HLS_DESTROY ' + e.message); }
    }
  }

  function stopTranscode() {
    ++playbackRequest;
    clearInterval(hbTimer);
    destroyHls();
    if (transcode) {
      const guid = transcode;
      transcode = null;
      transcodeWork = transcodeWork.then(() => quitTranscode(guid));
    }
    return transcodeWork;
  }

  function beginPlayback() {
    stopTranscode();
    return playbackRequest;
  }

  /* 用 hls.js 播放转码流 */
  function playHls(guid, at, request) {
    if (!window.Hls || !window.Hls.isSupported()) {
      toast({ key: 'error.hls.unsupported' });
      return false;
    }
    const a = ensureAudio();
    const player = hls = new window.Hls({ lowLatencyMode: false, enableWorker: true });
    const url = `${MEDIA_ORIGIN}/hls/${encodeURIComponent(guid)}/preset.m3u8`;
    player.on(window.Hls.Events.MANIFEST_PARSED, () => {
      if (request !== playbackRequest || player !== hls) return;
      if (at) a.currentTime = at;
      mediaPositionRequest = request;
      a.play().catch(() => {});
    });
    player.on(window.Hls.Events.ERROR, (_e, data) => {
      if (request !== playbackRequest || player !== hls) return;
      if (data && data.fatal) {
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) player.startLoad();
        else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) player.recoverMediaError();
        else toast({ key: 'error.transcode.failed' });
      }
    });
    player.loadSource(url);
    player.attachMedia(a);
    return true;
  }
  /* 真实播放：play/pause/seek/volume 由 app.js 的 ACT 调用 */
  function playReal(s, at) {
    const request = beginPlayback();
    const a = ensureAudio();
    /* 建图（频谱 / 均衡器 / 响度）：只在用户手势链里做，
       AudioContext 才能一次进入 running；失败不影响播放。 */
    if (!graphReady()) enableGraph().then(ok => { if (ok) applySettingsToGraph(); });
    else resumeGraph();
    const guid = s.guid || s.id;
    if (!playable(s)) {
      a.pause();
      return startTranscode(guid, at, request);
    }
    const want = mediaUrl(guid);
    // 同一曲目已预载：直接续播，不再重设 src（避免丢失缓冲与进度）
    if (a.src !== want && a.getAttribute('src') !== want) {
      a.src = want;
      if (at) a.currentTime = at;
    } else if (at != null && Math.abs(a.currentTime - at) > 1.5) {
      a.currentTime = at;
    }
    mediaPositionRequest = request;
    return a.play().catch(err => {
      if (request !== playbackRequest) return;
      const name = (err && err.name) || '';
      // 只有「格式不支持」才值得走服务端转码；自动播放策略被拒时转码是白烧一次
      if (name === 'NotSupportedError') {
        mediaPositionRequest = -1;
        return startTranscode(guid, at, request);
      }
      if (name === 'AbortError') return;   // 切歌 / 暂停打断，忽略
      if (name === 'NotAllowedError') { toast({ key: 'error.autoplay.blocked' }); return; }
      toast({ key: 'error.track.unplayable' });
    });
  }
  function pauseReal(preservePosition = false) {
    if (audio) {
      // HLS teardown can clear currentTime. Pending requests may still show the previous source.
      // 加载 / 拖动 / 拆流过程中 currentTime 会瞬时为 0，不能拿 0 覆盖已知位置（否则进度条跳回 0）
      const t = audio.currentTime;
      const reliable = Number.isFinite(t) && !audio.seeking && (t > 0 || !(store.pos > 0));
      if (preservePosition && mediaPositionRequest === playbackRequest && audio.readyState >= 1 && reliable) {
        store.pos = Math.floor(t);
      }
      audio.pause();
    }
    return stopTranscode();
  }
  function seekReal(sec) { if (audio && Number.isFinite(+sec)) audio.currentTime = +sec; }
  function volumeReal(v, mute) { if (audio) audio.volume = mute ? 0 : v / 100; }
  function tickReal() { return audio && !audio.paused ? Math.round(audio.currentTime) : null; }

  /* ============ 收藏（乐观更新 + 失败回滚） ============ */
  /* 服务端收藏是「曲目级」的：官方客户端也只有 favorite-track/*，没有「收藏整张专辑」端点。
     官方收藏页的专辑列表是从收藏曲目按 album.guid 聚合出来的，本实现照此语义：
     store.favs 存曲目 guid，专辑收藏 = 该专辑下存在被收藏的曲目。 */
  async function favToggle(id) {
    const on = store.favs.has(id);
    on ? store.favs.delete(id) : store.favs.add(id);
    try {
      if (on) await POST('/favorite-track/delete', { trackGUID: id });
      else await POST('/favorite-track/create', { trackGUID: id });
      return true;
    } catch (e) {
      on ? store.favs.add(id) : store.favs.delete(id);
      toast({ key: 'error.favorite.failed', params: { detail: errText(e) } });
      return false;
    }
  }

  /* 批量收藏 / 取消收藏：服务端无批量端点，只能逐首调 favorite-track/create|delete。
     乐观更新，失败的曲目单独回滚。并发上限 6 —— 全并发会把 NAS 压垮，全串行几百首太慢。 */
  const FAV_CONCURRENCY = 6;
  async function favToggleMany(ids, on) {
    const list = (ids || []).filter(Boolean);
    if (!list.length) return false;
    list.forEach(id => on ? store.favs.add(id) : store.favs.delete(id));
    const failed = [];
    const path = on ? '/favorite-track/create' : '/favorite-track/delete';
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const id = list[next++];
        try {
          await POST(path, { trackGUID: id });
        } catch (e) {
          failed.push(id);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(FAV_CONCURRENCY, list.length) }, worker));
    if (failed.length) {
      // 只回滚失败的那些，已成功的保持收藏
      failed.forEach(id => on ? store.favs.delete(id) : store.favs.add(id));
      toast({ key: on ? 'error.favorite.batchFailed' : 'error.favorite.batchUnfavoriteFailed', params: { count: failed.length } });
      return false;
    }
    return true;
  }
  const favToggleManyOff = ids => favToggleMany(ids, false);

  /* ============ 启动 ============ */
  const RECONNECT_BASE = 2000, RECONNECT_MAX = 30000;
  function reconnectDelay(attempt) {
    const n = Math.max(0, Number.isFinite(attempt) ? attempt : 0);
    return Math.min(RECONNECT_BASE * Math.pow(2, n), RECONNECT_MAX);
  }
  let reconnectTimer = 0, reconnectAttempt = 0, reconnectBound = false;
  function clearReconnect() {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = 0;
    reconnectAttempt = 0;
  }
  function scheduleReconnect() {
    if (!hasTauri || reconnectTimer) return;
    const delay = reconnectDelay(reconnectAttempt);
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = 0;
      autoReconnect();
    }, delay);
  }
  async function autoReconnect() {
    if (store.libraryStatus !== 'unavailable') return;
    try {
      await loadLibrary({ preservePlayback: true });
      rerender();
      toast({ key: 'toast.reconnected' });
    } catch (e) { /* loadLibrary 已在失败时排下一次 */ }
  }
  function bindReconnect() {
    if (!hasTauri || reconnectBound) return;
    reconnectBound = true;
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        if (store.libraryStatus !== 'unavailable') return;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = 0;
        reconnectAttempt = 0;
        autoReconnect();
      });
    }
  }

  async function loadLibrary({ preservePlayback = false } = {}) {
    const saved = preservePlayback ? savePlayback() : null;
    store.libraryStatus = 'loading';
    store.connState = 'connecting';
    // ponytail: refresh on session load or reconnect. DNS does not identify the selected peer.
    refreshConnectionType().then(changed => { if (changed) rerender(); });
    try {
      await saved;
      await pauseReal();
      store.playing = false;
      // ponytail: retry the live catalog. Add an on-disk cache if offline browsing is needed.
      const count = await hydrate();
      await restorePlayback();
      store.libraryStatus = 'ready';
      store.online = true;
      store.connState = 'connected';
      store.hint = null;
      store.libLoadedAt = Date.now();
      clearReconnect();
      return count;
    } catch (e) {
      store.online = false;
      if (e && (e.code === 99999 || e.code === 120001)) {
        clearReconnect();
        store.libraryStatus = 'signed-out';
        store.connState = 'signed-out';
        store.overlay = 'login';
        store.loginError = { error: e };
      } else {
        store.libraryStatus = 'unavailable';
        store.connState = 'unavailable';
        store.hint = { key: 'error.library.loadFailed', params: { detail: errText(e) }, act: 'reconnect', arg: '', actTextKey: 'common.retry' };
        scheduleReconnect();
      }
      throw e;
    }
  }

  async function boot() {
    if (!hasTauri) return false;
    bindReconnect();
    reportErr('BOOT start selftest=' + (typeof selftestBatch2));
    store.playing = false;
    let sess;
    try {
      sess = await restoreSession();
    } catch (e) {
      sess = { ok: false, error: e.message || String(e) };
    }
    if (!sess || !sess.ok) {
      store.libraryStatus = 'signed-out';
      store.online = false;
      store.connState = 'signed-out';
      store.overlay = 'login';
      store.loginError = sess && sess.error ? { error: sess.error } : null;
      return true;
    }
    store.login.user = (sess.user && sess.user.name) || tr('state.user');
    setServer(sess);
    try {
      await loadLibrary();
      reportErr('HYDRATE_OK');
    } catch (e) { reportErr('LIBRARY_ERR ' + (e.message || e)); }
    return true;
  }

  /* 恢复上次播放状态：回到上次的曲目与位置，但保持暂停（不自动出声） */
  async function restorePlayback() {
    const pb = await loadPlayback();
    if (!pb) return false;
    if (Number.isFinite(pb.volume)) {
      store.vol = Math.round(Math.max(0, Math.min(1, pb.volume)) * 100);
      store.mute = false;
      volumeReal(store.vol, false);
    }
    if (!pb.current) return false;
    const s = songById(pb.current);
    if (!s) return false;
    // 兼容旧队列，其中可能含有正在播放的曲目。
    store.queue = (pb.queue || []).filter(id => id !== pb.current && songById(id));
    store.now = pb.current;
    store.pos = Math.max(0, Math.min(pb.position || 0, Math.max(0, s.d - 1)));
    store.playing = false;          // 恢复后处于暂停
    if (pb.mode && MODES[pb.mode]) store.mode = pb.mode;
    // 首页「继续播放」显示上次那首
    store.resume = [[pb.current, store.pos]];
    // 预载媒体元数据（不播放），让进度条/时长可用；不支持的格式不预载（P1-7）
    if (hasTauri && playable(s)) {
      try {
        const a = ensureAudio();
        a.src = mediaUrl(s.guid || s.id);
        // 必须在元数据就绪后再 seek，否则 load() 会把 currentTime 归零
        const seekAfterMeta = () => { try { a.currentTime = store.pos; } catch (e) {} };
        if (a.readyState >= 1) seekAfterMeta();
        else a.addEventListener('loadedmetadata', seekAfterMeta, { once: true });
        a.load();
      } catch (e) { /* 预载失败不影响恢复 */ }
    }
    reportErr('RESTORED ' + JSON.stringify({ now: pb.current, title: s.t, pos: store.pos, playing: store.playing, queue: store.queue.length, vol: store.vol, mode: store.mode }));
    return true;
  }

  /* 自动化钩子：供 UI 自动化 / E2E 驱动登录（仅 debug 构建启用） */
  function fillLogin(addr, user, pass) {
    const set = (sel, v) => { const el = document.querySelector(sel); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('#win .overlay .login input[data-login="addr"]', addr);
    set('#win .overlay .login input[data-login="user"]', user);
    set('#win .overlay .login input[data-login="pass"]', pass);
    return { addr, user, passLen: pass.length };
  }

  /* 错误上报：把未捕获异常与渲染失败回传 Rust 日志 */
  function reportErr(msg) {
    try {
      if (hasTauri) window.__TAURI__.core.invoke('probe_report', { msg: String(msg).slice(0, 500) }).catch(() => {});
    } catch (e) {}
  }
  window.addEventListener('error', e => reportErr('JSERR ' + (e.message || '?') + ' @' + String(e.filename || '').split('/').pop() + ':' + e.lineno));
  window.addEventListener('unhandledrejection', e => reportErr('REJECT ' + (e.reason && e.reason.message || e.reason)));
  return {
    hasTauri, parseAddress, connectionType, classifyResolvedIps, setServer, serverSort, stripCoverPrefix, envelopeError, mapTrack, mapAlbum,
    api, GET, POST, probe, login, restoreSession, logout, loadLibrary,
    mediaUrl, coverUrl, coverHTML, playReal, pauseReal, seekReal, volumeReal, tickReal,
    favToggle, favToggleMany, favToggleManyOff, boot, playable, fillLogin, restorePlayback, reportErr, playbackState, savePlayback, loadPlayback, scheduleSave,
    loadSettings, saveSettings, traySetLocale, invalidate, addSongs,
    copyText, fileNameOf, trackInfoRows, fmtTime,
  parseLRC, loadLyrics, albumDetail, artistDetail, playlistDetail, genreDetail, search, searchSuggest,
  testTranscodePlay, playlistPreviews,
  updateMediaSession, bindMediaSessionActions, bindSmtcActions, handleMediaAction, recentAlbums,
  savePlayback, withRetry, reconnectDelay,
  enableGraph, graphReady, setEq, setLoudness, spectrum, EQ_FREQ, applySettingsToGraph,
  checkUpdate, openReleasePage, appVersion,
  authedDirs, authedDirSubs, libraryRoots, folderView, clearPlayHistory,
  playlistCreate, playlistEdit, playlistDelete, playlistAddTracks, playlistRemoveTracks,
  selftestBatch2,
  getState: () => ({ now: store.now, pos: store.pos, playing: store.playing, queue: store.queue.length, vol: store.vol, mode: store.mode })
  };
})();
/* 封面加载失败时的兜底：把坏图换成生成式底板。
   用捕获阶段的委托监听，而不是 <img onerror="…"> 内联属性 ——
   应用 CSP 是 `default-src 'self'`（没有 script-src），内联事件属性会被浏览器拦掉，
   兜底根本不执行。error 事件不冒泡，但会经过捕获阶段，所以能在 document 上委托。 */
window.__mkFallback = function (img) {
  const box = img && img.parentElement;
  if (box) box.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><rect width="100" height="100" fill="var(--panel-2)"/></svg>';
};
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('error', function (e) {
    const t = e.target;
    if (t && t.tagName === 'IMG' && window.__mkFallback) window.__mkFallback(t);
  }, true);
}
