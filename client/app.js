/* FnTune 桌面客户端 · 交互原型（依赖 data.js；无外部资源、无构建） */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const T = (key, params) => I18N.t(key, params);
const TN = (key, count, params) => I18N.tn(key, count, params);
const MODES = {
  seq: { key: 'play.mode.seq', icon: 'repeat' },
  loopall: { key: 'play.mode.loopall', icon: 'repeat' },
  loop1: { key: 'play.mode.loop1', icon: 'repeat' },
  shuffle: { key: 'play.mode.shuffle', icon: 'shuffle' }
};
const modeLabel = mode => T((MODES[mode] || MODES.seq).key);
const CONN_STATE_KEYS = {
  disconnected: 'connection.state.disconnected',
  connecting: 'connection.state.connecting',
  connected: 'connection.state.connected',
  'signed-out': 'connection.state.signed-out',
  unavailable: 'connection.state.unavailable'
};
const connStateText = state => T(CONN_STATE_KEYS[state] || CONN_STATE_KEYS.disconnected);
const connectionTypeLabel = type => type ? T('connection.type.' + type) : '';
const palOf = s => PALS[hash(s.al || s.t) % PALS.length];
/* 真实数据只来自 SONGS（net.js 灌入）。ALBUM_TRACKS 是原型 mock，生产路径不再拼进来。
   ponytail: mock 数组仍留在 data.js（原型离线演示用）；彻底下沉到 client/dev/ 待分包时做。 */
const allSongs = () => SONGS;

const store = {
  libraryStatus: 'loading',
  route: 'home', nav: 'home', params: {}, overlay: null, bare: false, max: false,
  theme: 'dark', accent: 'red', online: false, connState: 'disconnected', serverBase: '', libLoadedAt: 0,
  now: 's0', playing: true, pos: 118, vol: 64, mute: false, mode: 'seq',
  queue: QUEUE.map(s => s.id), past: QUEUE_PAST.map(s => s.id), qReorder: false,
  favs: new Set(SONGS.filter(s => s.fav).map(s => s.id)),
  sel: new Set(), ms: false,
  lib: { chip: 'all', sort: 'default' },
  albums: { chip: 'all', sort: 'title', view: 'grid' },
  artists: { sort: 'songs' }, genre: null,
  // 文件夹页数据来自服务端 folder-view（store.libRoots / store.folderTree），不再有 mock 目录
  playlists: PLAYLISTS.map((p, i) => ({ ...p, songs: SONGS.slice(i * 3, i * 3 + 11).map(s => s.id) })),
  recent: SONGS.slice(0, 14).map((s, i) => ({ id: s.id, atTs: Date.now() - (i < 5 ? (i + 1) * 1800000 : i < 9 ? (i + 1) * 3600000 : (i + 20) * 3600000) })),
  recentChip: 'all',
  resume: [['s0', 118], ['s5', 57], ['s16', 233], ['s10', 18]],
  search: { q: '落日飞行', tab: 'songs', history: ['落日飞行', 'Hi-Res', '潮汐之间', '苏晚', '整轨'] },
  set: {
    tab: 'appearance', theme: 'dark', accent: 'red', glass: true, anim: true,
    spectrum: 'bar', specColor: 'theme', eq: true, eqPreset: 'pop', eqBands: EQ_BANDS.slice(),
    loudness: false,
    lang: 'auto',
    lrcOffset: 0, lrcSize: 19
  },
  pal: { q: '', sel: 0 }, ctx: null, modal: null, lrcIdx: -1, lyrics: { main: [] },
  details: {},   // `${kind}:${guid}` → 详情，避免「最后一次打开的详情」串数据
  searchResult: null, searchBusy: false,
  libDirs: null, libDirCur: '', libDirSubs: [],
  // 文件夹页：服务端 folder-view 的真实目录树
  libRoots: null, folderPath: '', folderTree: null,
  // 左侧目录树：已加载节点的缓存（path → {name, folders}）+ 展开状态，
  // 钻取子目录时祖先链留在树上，切页回来也不塌
  folderNodes: {}, folderExpanded: new Set(),
  login: { addr: '', user: '', pass: '' },
  // 自动更新：{ state: 'idle'|'checking'|'ok'|'error', latest, url, notes, hasUpdate }
  appVersion: '', update: { state: 'idle' }
};

/* 主题：auto 时跟随系统；解析结果写回 store.theme，其余视图继续读它。 */
const systemTheme = () => {
  try {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch (e) { return 'dark'; }
};
const resolvedTheme = () => store.set.theme === 'auto' ? systemTheme() : (store.set.theme || 'dark');

/* ============ 骨架：标题栏 / 侧栏 / 播放条 ============ */
const NAV_MAIN = [['home', 'nav.home', 'home'], ['library', 'nav.library', 'library'], ['albums', 'nav.albums', 'album'], ['artists', 'nav.artists', 'artist'], ['genres', 'nav.genres', 'genre'], ['folders', 'nav.folders', 'folder'], ['favorites', 'nav.favorites', 'heart'], ['playlists', 'nav.playlists', 'playlist'], ['recent', 'nav.recent', 'clock']];
const NAV_SYS = [['search', 'nav.search', 'search'], ['settings', 'nav.settings', 'settings']];
const NAV_SRV = [['musicset', 'nav.musicset', 'server'], ['srvset', 'nav.srvset', 'server']];
const navCount = id => ({ library: I18N.number(SONGS.length), albums: I18N.number(ALBUMS.length), artists: I18N.number(ARTISTS.length), genres: I18N.number(GENRES.length), folders: I18N.number((store.libRoots || []).length), favorites: I18N.number(store.favs.size), playlists: I18N.number(store.playlists.length), recent: I18N.number(store.recent.length) }[id]);

function titlebarHTML() {
  const type = store.serverConnectionType;
  return `
  <img class="tb-icon" src="app-icon.svg" width="20" height="20" alt="" draggable="false" data-act="nav" data-arg="home" title="FnTune">
  <span class="tb-title" data-tauri-drag-region>FnTune</span>
  <span class="tb-server" data-act="srv" title="${T('connection.title')}">${store.online ? '<span class="dot"></span>' : '<span class="dot" style="background:#ffb454;box-shadow:0 0 0 3px rgba(255,180,84,.18)"></span>'}${esc(store.serverName || 'fnOS')} · ${esc(connStateText(store.connState))}${type ? ' · ' + esc(connectionTypeLabel(type)) : ''}</span>
  <label class="tb-search" id="tbsearch">${ic('search', 15)}<input class="inp" id="q" placeholder="${T('titlebar.searchPlaceholder')}" autocomplete="off" spellcheck="false"><span class="tb-clear hide" data-act="searchclear" title="${T('titlebar.clearSearch')}">${ic('x', 12)}</span><kbd>Ctrl F</kbd></label>
  <div class="tb-right">
    <span class="tb-btn" data-act="nav" data-arg="settings" title="${T('common.settings')}">${ic('settings', 17)}</span>
    <span class="wc" data-act="win" data-arg="min" title="${T('titlebar.minimize')}">${ic('min', 14)}</span>
    <span class="wc" data-act="win" data-arg="max" title="${T(store.max ? 'titlebar.restore' : 'titlebar.maximize')}">${ic(store.max ? 'restore' : 'max', 14)}</span>
    <span class="wc close" data-act="win" data-arg="close" title="${T('titlebar.close')}">${ic('winclose', 14)}</span>
  </div>`;
}

/* 标题栏按「内容快照」重绘：内容没变就不动 DOM。
   以前每次 render 都整体重建标题栏 → 搜索框里的 input 元素被换掉，
   而新建的 input（用 value 属性渲染）focus() 后光标默认落在行首 ——
   于是一停顿（防抖搜索回填结果触发重绘）光标就跳回行首，
   中文输入法的组字也会被打断。 */
let titlebarSnap = '';
function renderTitlebar() {
  const html = titlebarHTML();
  if (html !== titlebarSnap) {
    const act = document.activeElement;
    const hadQ = !!(act && act.id === 'q');
    const sel = hadQ ? [act.selectionStart, act.selectionEnd] : null;
    titlebarSnap = html;
    $('#titlebar').innerHTML = html;
    const q = $('#q');
    if (q) q.value = store.search.q;        // 属性赋值 → 光标落在末尾
    if (hadQ) {
      const n = $('#q');
      if (n) {
        n.focus();
        const len = n.value.length;
        try { n.setSelectionRange(Math.min(sel[0] == null ? len : sel[0], len), Math.min(sel[1] == null ? len : sel[1], len)); } catch (e) { }
      }
    }
  }
  syncSearchBox();
}
/* 搜索框自己的状态（值 / 焦点态 / 清空按钮）单独同步：不换元素，光标不动 */
function syncSearchBox() {
  const q = $('#q');
  if (!q) return;
  const box = q.closest('.tb-search');
  if (box) box.classList.toggle('focus', store.route === 'search');
  const clear = q.parentElement && q.parentElement.querySelector('.tb-clear');
  if (clear) clear.classList.toggle('hide', !store.search.q);
  // 正在编辑时不覆盖用户输入
  if (document.activeElement !== q && q.value !== store.search.q) q.value = store.search.q;
}
function sidebarHTML() {
  const nav = list => list.map(([id, key, icon]) => {
    const cnt = navCount(id);
    return `<div class="nav${store.nav === id ? ' on' : ''}" data-act="nav" data-arg="${id}">${ic(icon, 18)}<span>${T(key)}</span>${cnt ? `<span class="cnt num">${cnt}</span>` : ''}</div>`;
  }).join('');
  return `
  <div class="sb-label">${T('sidebar.music')}</div>${nav(NAV_MAIN)}
  <div class="sb-label">${T('sidebar.tools')}<span class="ib" data-act="newpl" title="${T('sidebar.newPlaylist')}">${ic('plus', 15)}</span></div>${nav(NAV_SYS)}
  <div class="sb-label">${T('sidebar.server')}</div>${nav(NAV_SRV)}
  <div class="sb-user" data-act="usermenu"><div class="av">♪</div><div style="min-width:0"><div class="n">${esc(store.login.user)}</div><div class="r">${T('sidebar.role')}</div></div><span class="ib" style="margin-left:auto">${ic('more', 16)}</span></div>`;
}
/* 当前曲目可能为空（生产环境启动时已清掉 mock 播放态）→ 用占位对象 */
const NO_SONG = { id: '', tKey: 'player.noSong', a: '', al: '', d: 0, fmt: '', q: '', size: '', cue: false, coverId: null };
/* 播放条按钮的悬停提示：data-tip 为操作名，data-key 为对应快捷键（没有快捷键的按钮省略） */
const pbTip = (label, key = '') => `data-tip="${esc(label)}"${key ? ` data-key="${esc(key)}"` : ''} aria-label="${esc(label + (key ? ' (' + key + ')' : ''))}"`;
function playbarHTML() {
  const s = songById(store.now) || SONGS[0] || NO_SONG, p = s.d ? Math.min(100, store.pos / s.d * 100) : 0;
  const v = store.mute ? 0 : store.vol;
  const songTitle = s.tKey ? T(s.tKey) : s.t;
  return `
  <div class="pb-now"><span class="pb-cover" data-act="overlay" data-arg="player" aria-label="${T('palette.immersive')}">${trackCover(s, 56, 10)}</span>
    <div class="meta" data-act="overlay" data-arg="player" aria-label="${T('palette.immersive')}"><div class="t">${songTitle}</div><div class="a">${s.a} · ${s.al}</div></div>
    <span class="ib heart${store.favs.has(s.id) ? ' on' : ''}" data-act="fav" data-arg="${s.id}" ${pbTip(T(store.favs.has(s.id) ? 'common.unfavorite' : 'common.favorite'), 'F')}>${ic('heart', 18)}</span></div>
  <div class="pb-ctl">
    <span class="ib${store.mode === 'shuffle' ? ' on' : ''}" data-act="mode" data-arg="shuffle" ${pbTip(T('play.mode.shuffle'))}>${ic('shuffle', 19)}</span>
    <span class="ib" data-act="prev" ${pbTip(T('common.prev'), '←')}>${ic('prev', 19)}</span>
    <span class="pb-play" data-act="playtoggle" ${pbTip(T(store.playing ? 'common.pause' : 'common.play'), 'Space')}>${ic(store.playing ? 'pause' : 'play', 20)}</span>
    <span class="ib" data-act="next" ${pbTip(T('common.next'), '→')}>${ic('next', 19)}</span>
    <span class="ib${store.mode === 'loop1' || store.mode === 'loopall' ? ' on' : ''}" data-act="mode" data-arg="repeat" ${pbTip(modeLabel(store.mode))}>${ic('repeat', 19)}</span>
  </div>
  <div class="pb-mid">
    <div class="pb-prog"><span class="num" data-live="pos">${mmss(store.pos)}</span><div class="bar" data-seek="pos"><i style="width:${p}%"></i><b style="left:${p}%"></b></div><span class="num" data-live="dur">${mmss(s.d)}</span></div>
    <div style="display:flex;gap:8px;align-items:center">
      <span class="pill">${ic('wave', 13)}${/96/.test(s.q) ? '96 kHz' : /192/.test(s.q) ? '192 kHz' : '44.1 kHz'}</span>
      <span class="pill">${ic('cd', 13)}${s.fmt}</span>
    </div>
  </div>
  <div class="pb-right">
    <span class="ib${store.overlay === 'player' ? ' on' : ''}" data-act="overlay" data-arg="player" ${pbTip(T('player.lyrics'), 'L')}>${ic('lyrics', 18)}</span>
    <span class="ib${store.set.eq ? ' on' : ''}" data-act="eqtoggle" ${pbTip(T('player.equalizer'))}>${ic('spectrum', 18)}</span>
    <span class="ib${(store.overlay || '').includes('queue') ? ' on' : ''}" data-act="overlay" data-arg="queue" ${pbTip(T('player.queue'), 'Ctrl P')}>${ic('queue', 18)}</span>
    <div class="vol"><span data-act="mute" ${pbTip(T('player.mute'), 'M')}>${ic(store.mute || !store.vol ? 'mute' : 'volume', 18)}</span><div class="bar" data-seek="vol"><i style="width:${v}%"></i><b style="left:${v}%"></b><span class="vtip" style="left:${v}%">${v}</span></div></div>
    <span class="ib" data-act="win" data-arg="max" ${pbTip(T('player.fullscreen'))}>${ic('fullscreen', 18)}</span>
  </div>`;
}

/* ============ 表格与通用片段 ============ */
const fmtCell = s => `<span class="fmt${s.fmt === 'DSD' || /24bit/.test(s.q) ? ' hi' : ''}">${s.fmt}</span>${s.cue ? ' <span class="fmt cue">' + T('library.chip.cue') + '</span>' : ''}`;
const quality = s => `<span class="fmt${/24bit|DSD/.test(s.q) ? ' hi' : ''}">${s.q}</span>`;
function songRows(rows, o = {}) {
  const start = o.start || 1;
  return rows.map((s, i) => {
    const on = o.playing === s.id || store.now === s.id && o.markNow;
    const sel = store.sel.has(s.id);
    return `<tr class="${on ? 'on' : ''}" data-song="${s.id}">
      <td class="idx num">${o.select ? `<span class="cb${sel ? ' on' : ''}" data-act="sel" data-arg="${s.id}">${sel ? ic('check', 11, 'stroke-width="3"') : ''}</span>` : on ? `<span class="eq"><i style="height:6px"></i><i style="height:13px"></i><i style="height:9px"></i><i style="height:4px"></i></span>` : start + i}</td>
      <td><div class="songcell">${o.cover ? trackCover(s, 34, 6) : ''}<div class="tt" data-act="play" data-arg="${s.id}" title="${T('common.play')}"><span>${esc(s.t)}</span>${s.cue ? `<span class="fmt cue">${T('table.cue')}</span>` : ''}</div></div></td>
      <td data-act="open-artist" data-arg="${esc(s.a)}">${s.a}</td><td data-act="open-album" data-arg="${esc(s.al)}">${s.al}</td>
      <td class="r num">${mmss(s.d)}</td>
      <td>${fmtCell(s)}</td>
      ${o.size ? `<td class="r num">${s.size || ''}</td>` : ''}
      <td><span class="ib heart${store.favs.has(s.id) ? ' on' : ''}" style="width:26px;height:26px" data-act="fav" data-arg="${s.id}" title="${T(store.favs.has(s.id) ? 'common.unfavorite' : 'common.favorite')}">${ic('heart', 16)}</span></td>
      <td><span class="ib" style="width:26px;height:26px" data-act="more" data-arg="${s.id}" title="${T('common.more')}">${ic('more', 16)}</span></td>
    </tr>`;
  }).join('');
}
/* ============ 窗口化渲染（P1-3） ============
   原来列表一律 .slice(0, 13)，2453 首只能看到前 13 行。
   表格行高固定 44px：只渲染视口内 ±OVERSCAN 行，用占位行撑出总高度。
   网格单元高度由容器宽度决定（封面 1:1 + 文本行），不能写死行高：
   渲染时先用上一次实测的行高估一个窗口，插进 DOM 后同一帧内实测校正；
   上下各放一个占位块撑出完整滚动高度，滚动只交换窗口内的单元。 */
const ROW_H = 44, OVERSCAN = 24, GRID_OVERSCAN = 2;
const GRID_ROW_H_EST = 260;
const vstate = {};

function windowBounds(list, saved) {
  const first = Math.max(0, Math.floor(saved.top / ROW_H) - OVERSCAN);
  const last = Math.min(list.length, Math.ceil((saved.top + (saved.h || 900)) / ROW_H) + OVERSCAN);
  return { first, last };
}

function vtable(rows, o = {}, key) {
  const list = rows || [];
  const saved = vstate[key] ||= { top: 0, h: 900 };
  saved.gridActive = false;
  saved.rows = list;
  saved.o = o;
  saved.renderedTop = saved.top;
  // 视口内 ± OVERSCAN 行；高度未知时先给一个保守值，render 后按实测高度修正
  const { first, last } = windowBounds(list, saved);
  saved.first = first;
  saved.last = last;
  const top = first * ROW_H, bottom = Math.max(0, (list.length - last) * ROW_H);
  const cols = o.cover ? 9 : 8;
  return songTable(list.slice(first, last), Object.assign({}, o, { start: first + 1 }))
    .replace('<tbody>', `<tbody>${top ? `<tr class="vspacer" style="height:${top}px"><td colspan="${cols}"></td></tr>` : ''}`)
    .replace('</tbody>', `${bottom ? `<tr class="vspacer" style="height:${bottom}px"><td colspan="${cols}"></td></tr>` : ''}</tbody>`);
}

/* ---------- 网格窗口 ---------- */
function gridRowCount(st) { return Math.max(0, Math.ceil(st.gridCount / st.gridCols)); }

function gridWindow(st) {
  const rows = gridRowCount(st);
  const rowH = st.gridRowH || GRID_ROW_H_EST;
  const rel = Math.max(0, (st.top || 0) - (st.gridTop || 0));
  const first = Math.min(Math.max(0, Math.floor(rel / rowH) - GRID_OVERSCAN), Math.max(0, rows - 1));
  const last = Math.max(first, Math.min(rows, Math.ceil((rel + (st.h || 900)) / rowH) + GRID_OVERSCAN));
  return { rows, rowH, first, last };
}

function gridCellHTML(st, first, last) {
  const from = first * st.gridCols;
  const to = Math.min(st.gridCount, last * st.gridCols);
  return st.gridList.slice(from, to).map(st.gridCell).join('');
}

/* 占位高度：总高 = rows*rowH - 行间距，顶部直接按行数累加，
   底部补足剩余行（最后一行后面没有 gap，所以减一个 gap）。 */
function gridGaps(st, first, last, rowH) {
  const rows = gridRowCount(st);
  const gap = st.gridGap == null ? 20 : st.gridGap;
  const topH = Math.max(0, first * rowH);
  const bottomH = last >= rows ? 0 : Math.max(0, (rows - last) * rowH - gap);
  return { topH: Math.round(topH), bottomH: Math.round(bottomH) };
}

function vgrid(list, cell, key, cols = 6) {
  const all = list || [];
  const st = vstate[key] ||= { top: 0, h: 900 };
  st.gridActive = true;
  st.gridList = all;
  st.gridCell = cell;
  st.gridCols = cols;
  st.gridCount = all.length;
  if (!all.length) {
    st.gridFirst = st.gridLast = 0;
    return `<div class="empty">${T('common.none')}</div>`;
  }
  const { rowH, first, last } = gridWindow(st);
  st.gridFirst = first;
  st.gridLast = last;
  const { topH, bottomH } = gridGaps(st, first, last, rowH);
  return `<div class="gridwrap" data-gkey="${esc(key)}" data-gcols="${cols}">`
    + `<div class="gv-gap" style="height:${topH}px"></div>`
    + `<div class="grid" style="grid-template-columns:repeat(${cols},1fr)">${gridCellHTML(st, first, last)}</div>`
    + `<div class="gv-gap" style="height:${bottomH}px"></div></div>`;
}

/* 实测行高与网格在滚动内容里的位置；宽度变化时行高会变，所以每次渲染与缩放都重量。 */
function measureGrid(st, page) {
  const wrap = page.querySelector('.gridwrap[data-gkey]');
  const grid = wrap && wrap.querySelector('.grid');
  const cell = grid && grid.firstElementChild;
  if (!grid || !cell) return false;
  const cs = getComputedStyle(grid);
  const rowGap = parseFloat(cs.rowGap || cs.gap) || 0;
  const cellH = cell.getBoundingClientRect().height;
  if (!(cellH > 0)) return false;
  st.gridGap = rowGap;
  st.gridRowH = cellH + rowGap;
  const sc = pageScroller(page);
  st.gridTop = wrap.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
  return true;
}

function pageScroller(page) {
  return page.querySelector('.pbody:not(.sub)') || page;
}

/* 只换窗口内的单元，不动页头、筛选和整页。小步滚动删头补尾，跳太远才整窗重建。 */
function refreshGridWindow(key, topOverride) {
  const st = vstate[key];
  if (!st || !st.gridActive || !st.gridList || !st.gridCount) return false;
  const page = document.querySelector('#content > .page[data-vkey="' + key + '"]');
  if (!page) return false;
  const wrap = page.querySelector('.gridwrap[data-gkey]');
  if (!wrap) return false;
  const sc = pageScroller(page);
  st.top = topOverride == null ? sc.scrollTop : topOverride;
  st.h = sc.clientHeight;
  if (!st.gridRowH) measureGrid(st, page);
  const { rows, rowH, first, last } = gridWindow(st);
  const grid = wrap.querySelector('.grid');
  const gaps = wrap.querySelectorAll(':scope > .gv-gap');
  const oldFirst = st.gridFirst, oldLast = st.gridLast;
  const { topH, bottomH } = gridGaps(st, first, last, rowH);
  if (oldFirst === first && oldLast === last) {
    if (gaps[0]) gaps[0].style.height = topH + 'px';
    if (gaps[1]) gaps[1].style.height = bottomH + 'px';
    return true;
  }
  st.gridFirst = first;
  st.gridLast = last;
  const cols = st.gridCols;
  const expected = Math.min(st.gridCount, last * cols) - first * cols;
  if (oldFirst == null || oldLast == null || first > oldLast || last < oldFirst || !grid.children.length) {
    grid.innerHTML = gridCellHTML(st, first, last);
  } else {
    const dTop = first - oldFirst;
    if (dTop > 0) {
      for (let i = 0; i < dTop * cols && grid.firstElementChild; i++) grid.firstElementChild.remove();
    } else if (dTop < 0) {
      grid.insertAdjacentHTML('afterbegin', gridCellHTML(st, first, oldFirst));
    }
    // 按期望数量补齐 / 裁掉尾部（最后一行可能不满 cols，不能按整行数硬删）
    let diff = expected - grid.children.length;
    if (diff > 0) {
      grid.insertAdjacentHTML('beforeend', gridCellHTML(st, oldLast, last));
      diff = expected - grid.children.length;
    }
    for (let i = 0; i < -diff && grid.lastElementChild; i++) grid.lastElementChild.remove();
  }
  if (gaps[0]) gaps[0].style.height = topH + 'px';
  if (gaps[1]) gaps[1].style.height = bottomH + 'px';
  return true;
}

let gridRaf = 0;
function scheduleGridRefresh(key) {
  if (gridRaf) return;
  gridRaf = requestAnimationFrame(() => {
    gridRaf = 0;
    refreshGridWindow(key);
  });
}

/* 渲染后同步：实测行高 → 校正窗口 → 按保存的滚动位置重新落位（高度未撑开时会被夹短）。 */
function syncGrid(st, page, wantTop) {
  if (!st.gridActive) return;
  if (!measureGrid(st, page)) return;
  refreshGridWindow(page.dataset.vkey, wantTop);
  const sc = pageScroller(page);
  if (wantTop != null) sc.scrollTop = wantTop;
  st.top = sc.scrollTop;
  st.h = sc.clientHeight;
}
/* 只改表格窗口，不重建整页。小步滚动时增量挪行（删头补尾），大跳才整窗重建；
   页头、筛选、播放条和表头节点都保持原样，避免每滚半屏就整窗重绘。 */
function refreshTableWindow(key) {
  const st = vstate[key];
  if (!st || !st.rows) return false;
  const page = document.querySelector('#content > .page[data-vkey="' + key + '"]');
  const body = page && page.querySelector('.pbody:not(.sub)');
  const tbl = body && body.querySelector('.tbl');
  const tbody = tbl && tbl.tBodies && tbl.tBodies[0];
  if (!tbody) return false;
  const list = st.rows, o = st.o;
  const { first, last } = windowBounds(list, st);
  const cols = o.cover ? 9 : 8;
  const oldFirst = st.first, oldLast = st.last;
  st.first = first;
  st.last = last;
  st.renderedTop = st.top;
  if (oldFirst == null || oldLast == null || first > oldLast || last < oldFirst) {
    // 跳得太远（拖滚动条）：整窗重建 tbody，仍不动整页
    const html = vtable(list, o, key);
    tbody.innerHTML = html.slice(html.indexOf('<tbody>') + 7, html.lastIndexOf('</tbody>'));
    return true;
  }
  const dTop = first - oldFirst, dBottom = last - oldLast;
  if (!dTop && !dBottom) return true;
  tbody.querySelectorAll(':scope > .vspacer').forEach(n => n.remove());
  if (dTop > 0) {
    const rows = tbody.querySelectorAll('tr[data-song]');
    for (let i = 0; i < dTop && i < rows.length; i++) rows[i].remove();
  } else if (dTop < 0) {
    tbody.insertAdjacentHTML('afterbegin', songRows(list.slice(first, oldFirst), Object.assign({}, o, { start: first + 1 })));
  }
  if (dBottom > 0) {
    tbody.insertAdjacentHTML('beforeend', songRows(list.slice(oldLast, last), Object.assign({}, o, { start: oldLast + 1 })));
  } else if (dBottom < 0) {
    const rows = tbody.querySelectorAll('tr[data-song]');
    for (let i = 0; i < -dBottom && i < rows.length; i++) rows[rows.length - 1 - i].remove();
  }
  const topH = first * ROW_H, bottomH = Math.max(0, (list.length - last) * ROW_H);
  if (topH > 0) tbody.insertAdjacentHTML('afterbegin', `<tr class="vspacer" style="height:${topH}px"><td colspan="${cols}"></td></tr>`);
  if (bottomH > 0) tbody.insertAdjacentHTML('beforeend', `<tr class="vspacer" style="height:${bottomH}px"><td colspan="${cols}"></td></tr>`);
  return true;
}
/* 内容区滚动：表格 / 网格重算窗口。挂在 document 上（内容区会被整页重绘）
   列表页的滚动发生在条目区 .pbody 上，首页等仍是整页 .page 滚动。 */
document.addEventListener('scroll', e => {
  const el = e.target;
  if (!el || !el.classList) return;
  const page = el.matches('#content > .page[data-vkey]') ? el
    : el.classList.contains('pbody') && !el.classList.contains('sub') ? el.closest('#content > .page') : null;
  if (!page) return;
  const key = page.dataset.vkey;
  if (!key) return;
  const state = vstate[key];
  if (!state) return;
  state.top = el.scrollTop;
  state.h = el.clientHeight;
  el.classList.toggle('scrolled', el.scrollTop > 0);
  if (state.gridActive) {
    scheduleGridRefresh(key);
  } else if (state.renderedTop != null && Math.abs(state.renderedTop - state.top) >= ROW_H * 12) {
    if (!refreshTableWindow(key)) render();
  }
}, true);

/* 窗口宽度变化 → 单元高度变化 → 重测行高并按当前位置重算窗口 */
let gridResizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(gridResizeTimer);
  gridResizeTimer = setTimeout(() => {
    const page = document.querySelector('#content > .page[data-vkey]');
    if (!page) return;
    const st = vstate[page.dataset.vkey];
    if (!st || !st.gridActive) return;
    if (!measureGrid(st, page)) return;
    refreshGridWindow(page.dataset.vkey);
  }, 120);
});

function songTable(rows, o = {}) {
  const cols = o.cover ? [4, 29, 14, 17, 7.5, 11, 5, 5] : [4, 32, 15, 20, 7.5, 12, 4.5, 4.5];
  if (o.size) { cols[1] -= 3; cols[3] -= 4; cols[3] += 2; cols[2] -= 2; cols.splice(cols.length - 2, 0, 9); }
  const head = [T('table.index'), T('table.song'), T('table.artist'), T('table.album'), T('table.duration'), T('table.format'), o.size ? T('table.size') : null, '', ''].filter(x => x !== null);
  return `<table class="tbl"><colgroup>${cols.map(c => `<col style="width:${c}%">`).join('')}</colgroup>
    <thead><tr>${head.map((h, i) => `<th class="${i === 4 || (o.size && i === 6) ? 'r' : ''}">${h}${i === 1 ? ' <span data-act="sort" data-arg="' + (o.sortKey || 'title') + '" title="' + T('table.sort') + '">' + ic('sort', 12, 'style="display:inline-block;vertical-align:-2px"') + '</span>' : ''}</th>`).join('')}</tr></thead>
    <tbody>${songRows(rows, o)}</tbody></table>`;
}
const albumCell = a => `<div class="cell" data-act="open-album" data-arg="${a.id}">${albumCover(a, 0, 10)}<div class="t">${esc(a.t)}</div><div class="a">${esc(a.a)}</div><div class="m num">${a.y ? a.y + ' · ' : ''}${TN('count.tracksShort', a.n)}</div></div>`;
const headActions = (...b) => `<div class="head-actions">${b.join('')}</div>`;
const btn = (t, icon, cls = '', act = '', arg = '') => `<span class="btn ${cls}"${act ? ` data-act="${act}" data-arg="${esc(arg)}"` : ''}>${icon ? ic(icon, 16) : ''}${t}</span>`;
const chip = (t, n, on, act, arg) => `<span class="chip" data-act="${act}" data-arg="${esc(arg)}"${on ? ' style="border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,transparent)"' : ''}>${t}${n !== '' && n !== undefined ? `<b class="num">${n}</b>` : ''}</span>`;
const sec = (t, link, act, arg) => `<div class="sec">${t}${link ? `<a data-act="${act}" data-arg="${arg || ''}">${link}</a>` : ''}</div>`;
const sortSongs = (rows, k) => {
  const cmp = I18N.collator().compare;
  return k === 'title' ? rows.slice().sort((a, b) => cmp(a.t, b.t)) : k === 'artist' ? rows.slice().sort((a, b) => cmp(a.a, b.a)) : k === 'dur' ? rows.slice().sort((a, b) => b.d - a.d) : rows;
};
const libRows = () => {
  const c = store.lib.chip;
  let r = allSongs();
  if (c === 'lossless') r = r.filter(s => ['FLAC', 'WAV', 'DSD'].includes(s.fmt));
  else if (c === 'hires') r = r.filter(s => /24bit|DSD/.test(s.q));
  else if (c === 'cue') r = r.filter(s => s.cue);
  else if (c === 'dsd') r = r.filter(s => s.fmt === 'DSD');
  return sortSongs(r, store.lib.sort);
};

/* ============ 视图 ============ */
const VIEWS = {};

VIEWS['design-system'] = () => `
<div class="page">
  <div class="page-head"><div><h1>${T('ds.title')}</h1><p>${T('ds.subtitle')}</p></div>
    ${headActions(btn(T('ds.toggleTheme'), 'palette', 'sm', 'theme'), btn(T('ds.toggleAccent'), 'sparkle', 'sm', 'accent'))}</div>
  <div class="ds">
    <div class="box"><h4>${T('ds.colors', { theme: T(store.theme === 'dark' ? 'settings.theme.dark' : 'settings.theme.light') })}</h4><div class="sw-row">
      ${[['--bg', 'ds.swatch.bg'], ['--bg-1', 'ds.swatch.bg1'], ['--panel', 'ds.swatch.panel'], ['--panel-2', 'ds.swatch.panel2'], ['--panel-3', 'ds.swatch.panel3'], ['--accent', 'ds.swatch.accent'], ['--accent-2', 'ds.swatch.accent2']].map(([v, k]) => `<div class="sw2"><i style="background:var(${v})"></i>${T(k)}</div>`).join('')}
    </div><div class="sw-row" style="margin-top:12px">
      ${[['red', '#ff4d5e'], ['pink', '#ff6fb5'], ['purple', '#9b6bff'], ['blue', '#3d8bff'], ['green', '#2fcf7a']].map(([k, c]) => `<span class="swatch${store.accent === k ? ' on' : ''}" style="--c:${c}" data-act="setaccent" data-arg="${k}" title="${k}"></span>`).join('')}
    </div></div>
    <div class="box"><h4>${T('ds.type')}</h4>
      <div class="type-row" style="font-size:26px"><b>${T('ds.typeTitle')}</b><i>600</i></div>
      <div class="type-row" style="font-size:17px"><b>${T('ds.typeSection')}</b><i>600</i></div>
      <div class="type-row" style="font-size:13.5px"><b>${T('ds.typeBody')}</b><i>400</i></div>
      <div class="type-row" style="font-size:12px;color:var(--text-2)"><b>${T('ds.typeSecondary')}</b><i>400</i></div>
      <div class="type-row" style="font-size:11px;color:var(--text-3)"><b>${T('ds.typeAux')}</b><i>400</i></div>
    </div>
    <div class="box"><h4>${T('ds.spacing')}</h4>
      ${[[4, 'sp-1'], [8, 'sp-2'], [12, 'sp-3'], [16, 'sp-4'], [20, 'sp-5'], [24, 'sp-6'], [28, 'sp-7']].map(([w, n]) => `<div class="spec"><span style="width:34px">${w}px</span><i style="width:${w * 4}px"></i><b>${n}</b></div>`).join('')}
      <div class="demo-row" style="margin-top:12px">${[5, 8, 10, 14, 20].map(r => `<span style="width:38px;height:38px;border-radius:${r}px;background:var(--hover);border:1px solid var(--line);display:grid;place-items:center;font-size:10.5px;color:var(--text-3)">${r}</span>`).join('')}</div>
    </div>
    <div class="box" style="grid-column:span 2"><h4>${T('ds.icons')}</h4>
      <div class="icons">${Object.keys(IC).map(k => `<div data-act="toast" data-arg="raw:${esc(T('ds.iconToast', { name: k }))}" title="${k}">${ic(k, 16)}</div>`).join('')}</div>
    </div>
    <div class="box"><h4>${T('ds.components')}</h4>
      <div class="demo-row">${btn(T('ds.btnPrimary'), 'play', 'primary', 'toast', 'toast.demoPrimary')}${btn(T('ds.btnSecondary'), 'plus', '', 'toast', 'toast.demoSecondary')}${btn(T('ds.btnGhost'), 'more', 'ghost', 'toast', 'toast.demoGhost')}${btn(T('ds.btnSmall'), 'sort', 'sm', 'toast', 'toast.demoSmall')}</div>
      <div class="demo-row"><span class="chip">${T('ds.filter')}<b class="num">128</b></span><span class="tag">${T('ds.tag')}</span><span class="tag accent">${T('ds.accentLabel')}</span><span class="fmt hi">${T('ds.flac')}</span><span class="fmt cue">${T('ds.cue')}</span><span class="pill">${ic('hq', 13)}Hi-Res</span></div>
      <div class="demo-row"><span class="seg"><span class="on">${T('settings.theme.dark')}</span><span>${T('settings.theme.light')}</span></span><span class="sw on" data-act="toast" data-arg="toast.demoSwitch"></span><span class="sw" data-act="toast" data-arg="toast.demoSwitch"></span><span class="cb on">${ic('check', 11, 'stroke-width="3"')}</span><span class="cb"></span><span class="eq"><i style="height:6px"></i><i style="height:13px"></i><i style="height:9px"></i><i style="height:4px"></i></span></div>
      <div class="state-grid" style="margin-top:4px"><div class="s">${T('ds.stateDefault')}</div><div class="s" style="background:var(--hover)">${T('ds.stateHover')}</div><div class="s" style="background:var(--active)">${T('ds.stateActive')}</div><div class="s" style="border-color:var(--accent);color:var(--accent-text)">${T('ds.stateSelected')}</div></div>
    </div>
  </div>
</div>`;

VIEWS.home = () => {
  // 「最近添加」用服务端的入库时间（没有就退回服务端排序的前 6 张，不编造“本周”）
  const recent = FN.recentAlbums(ALBUMS, { now: Date.now(), days: 7, limit: 6 });
  const recentDesc = recent.weekCount == null
    ? T('home.recentTotal', { albums: TN('count.albums', recent.total) })
    : T('home.recentWeek', { week: TN('count.albumsShort', recent.weekCount), albums: TN('count.albums', recent.total) });
  const summary = T('home.summarySongsAlbums', { songs: TN('count.songs', allSongs().length), albums: TN('count.albums', ALBUMS.length) })
    + (store.libLoadedAt ? T('home.lastLoaded', { time: fmtLoadedAt(store.libLoadedAt) }) : '');
  return `
<div class="page">
  <div class="page-head"><div><h1>${T('home.greeting', { name: esc(store.login.user) })}</h1><p>${summary}</p></div>
    ${headActions(btn(T('home.roam'), 'sparkle', 'primary', 'roam'), btn(T('ctx.playAll'), 'play', '', 'playall', 'lib'))}</div>
  <div class="entries">
    ${[[T('home.roam'), T('home.roamDesc'), 'sparkle', '#ff7a59,#7a2bff', '#ffd0a8', 'roam'], [T('home.favorites'), TN('count.songs', store.favs.size), 'heart', '#ff5f6d,#ffc371', '#fff0c2', 'favorites'], [T('home.recent'), TN('count.songs', store.recent.length), 'clock', '#00c6ff,#0072ff', '#b6e6ff', 'recent'], [T('home.recentAdded'), recentDesc, 'plus', '#43cea2,#185a9d', '#b6ffd9', 'albums']].map(([t, d, icon, g, c3, act]) => `
      <div class="entry" style="--c1:${g.split(',')[0]};--c2:${g.split(',')[1]};--c3:${c3}" data-act="${act}"><div class="bg"></div><div class="deco"></div><div class="ic">${ic(icon, 20)}</div><div class="t">${t}</div><div class="d">${d}</div><div class="go">${ic('play', 15)}</div></div>`).join('')}
  </div>
  ${store.resume.length ? `${sec(T('home.continue'), T('home.viewAll'), 'recent')}
  <div class="resume">
    ${store.resume.map(([id, pos]) => { const s = songById(id); if (!s) return ''; return `
      <div class="rs" data-act="resume" data-arg="${id}">${trackCover(s, 56, 10)}<div class="meta"><div class="t">${esc(s.t)}</div><div class="a">${esc(s.a)}</div><div class="pg"><span class="num">${mmss(pos)}</span><div class="bar"><i style="width:${pos / s.d * 100}%"></i></div></div></div><span class="ib">${ic('play', 16)}</span></div>`; }).join('')}
  </div>` : ''}
  ${sec(T('home.recentAdded'), T('home.viewAll'), 'albums')}
  <div class="grid">${recent.list.length ? recent.list.map(albumCell).join('') : `<div class="empty">${T('home.noAlbums')}</div>`}</div>
</div>`;
};

VIEWS.library = () => `
<div class="page split">
  <div class="page-head"><div><h1>${T('library.title')}</h1><p>${T('library.summary', { songs: TN('count.songs', allSongs().length), albums: TN('count.albums', ALBUMS.length), artists: TN('count.artists', ARTISTS.length) })}</p></div>
    ${headActions(btn(T('library.sortButton', { order: T('library.sort.' + store.lib.sort) }), 'sort', 'sm', 'libsort'), btn(T(store.ms ? 'library.exitBatch' : 'library.batch'), 'check', 'sm', 'ms'), btn(T('library.addFolder'), 'plus', 'primary', 'addfolder'))}</div>
  <div class="chips" style="margin-bottom:14px">
    ${[['all', allSongs().length], ['lossless', allSongs().filter(s => ['FLAC', 'WAV', 'DSD'].includes(s.fmt)).length], ['hires', allSongs().filter(s => /24bit|DSD/.test(s.q)).length], ['cue', allSongs().filter(s => s.cue).length], ['dsd', allSongs().filter(s => s.fmt === 'DSD').length]].map(([k, n]) => chip(T('library.chip.' + k), I18N.number(n), store.lib.chip === k, 'libchip', k)).join('')}
  </div>
  <div class="pbody">${vtable(libRows(), { cover: true, size: true, select: store.ms, markNow: true, sortKey: store.lib.sort === 'default' ? 'title' : store.lib.sort }, 'library')}</div>
  ${store.ms ? `<div class="msbar"><span class="n">${T('count.selectedSongs', { count: I18N.number(store.sel.size) })}</span>${btn(T('common.play'), 'play', 'sm primary', 'msplay')}${btn(T('ctx.addToQueue'), 'queue', 'sm', 'msqueue')}${btn(T('ctx.addToPlaylist'), 'playlist', 'sm', 'mspl')}${btn(T('common.favorite'), 'heart', 'sm', 'msfav')}<span class="ib" style="width:28px;height:28px" data-act="ms">${ic('x', 16)}</span></div>` : ''}
</div>`;

VIEWS.albums = () => {
  const A = store.albums;
  let list = ALBUMS.slice();
  if (A.chip === 'hires') list = list.filter(a => /24bit|DSD/.test(a.q));
  else if (A.chip === 'dsd') list = list.filter(a => a.fmt === 'DSD');
  else if (/^\d{4}$/.test(A.chip)) list = list.filter(a => String(a.y) === A.chip);
  const cmp = I18N.collator().compare;
  if (A.sort === 'artist') list.sort((a, b) => cmp(a.a, b.a)); else if (A.sort === 'year') list.sort((a, b) => b.y - a.y);
  const sortBy = A.sort === 'artist' ? 'artist' : A.sort === 'year' ? 'year' : 'title';
  return `
<div class="page split">
  <div class="page-head"><div><h1>${T('albums.title')}</h1><p>${T('albums.summary', { albums: TN('count.albums', list.length), by: T('albums.sortBy.' + sortBy) })}</p></div>
    ${headActions(btn(T('albums.sort.title'), 'sort', 'sm' + (A.sort === 'title' ? ' primary' : ''), 'albumsort', 'title'), btn(T('albums.sort.artist'), 'artist', 'sm' + (A.sort === 'artist' ? ' primary' : ''), 'albumsort', 'artist'), btn(T('albums.sort.year'), 'clock', 'sm' + (A.sort === 'year' ? ' primary' : ''), 'albumsort', 'year'), btn('', A.view === 'grid' ? 'list' : 'grid', 'icon sm', 'albumview', A.view === 'grid' ? 'list' : 'grid'))}</div>
  <div class="chips" style="margin-bottom:16px">${[['all', T('library.chip.all')], ['2025', '2025'], ['2024', '2024'], ['2023', '2023'], ['2022', '2022'], ['2021', '2021'], ['hires', T('library.chip.hires')], ['dsd', T('library.chip.dsd')]].map(([k, label]) => chip(label, '', A.chip === k, 'albumchip', k)).join('')}</div>
  <div class="pbody">${A.view === 'grid' ? vgrid(list, albumCell, 'albums')
    : vtable(list.map(a => ({ ...a, d: a.n * 210, size: '' })).map(a => S(a.t, a.a, a.t, a.d, a.fmt, a.q, '')), { markNow: false }, 'albums')}</div>
</div>`;
};

VIEWS.album = () => {
  const d = store.details['album:' + store.params.id];
  // 详情没到、专辑列表里也没有这张（服务端 guid 不在已加载列表里）→ 用占位，
  // 别拿 ALBUMS[0] 顶替（那会把用户带到别的专辑）
  const a = (d && d.album) || ALBUMS.find(x => x.id === store.params.id) || { id: store.params.id, t: T('album.loading'), a: '', y: '', n: 0, fmt: '', q: '', pal: PALS[0], coverId: null };
  // 真实数据下详情到达前不显示 mock 曲目
  const tracks = (d && d.tracks) || [];
  // 服务端收藏是曲目级的（官方客户端的专辑页也没有「收藏专辑」按钮），这里的红心表示
  // 「整张专辑都已收藏」；点击 = 收藏/取消收藏这张专辑下的全部曲目。
  const favCount = tracks.filter(t => store.favs.has(t.id)).length;
  const fav = tracks.length > 0 && favCount === tracks.length;
  return `
<div class="page split">
  <div class="dt-head">${albumCover(a, 196, 16)}
    <div class="dt-meta"><div class="eyebrow">${T('album.eyebrow')}</div><h1>${esc(a.t)}</h1>
      <div class="chips"><span class="tag" data-act="open-artist" data-arg="${esc(a.a)}">${esc(a.a)}</span>${a.y ? `<span class="tag num">${a.y}</span>` : ''}<span class="tag num">${TN('count.tracksShort', tracks.length)}</span>${a.fmt ? `<span class="tag">${a.fmt}</span>` : ''}${a.q ? `<span class="tag accent num">${a.q}</span>` : ''}</div>
      <div class="dt-btns">${btn(T('ctx.playAll'), 'play', 'primary', 'playall', 'al:' + a.id)}${btn(T('ctx.addToQueue'), 'queue', '', 'queueadd', 'al:' + a.id)}${btn(T('ctx.addToPlaylist'), 'playlist', '', 'addpl', 'al:' + a.id)}<span class="ib heart${fav ? ' on' : ''}" data-act="favalbum" data-arg="${a.id}" title="${T(fav ? 'album.unfavAlbum' : 'album.favAlbum')}">${ic('heart', 18)}</span><span class="ib" data-act="more" data-arg="${a.id}" title="${T('common.more')}">${ic('more', 18)}</span></div>
    </div></div>
  ${tracks.some(t => t.cue) ? `<div class="note">${ic('cd', 16)}${T('album.cueNote', { count: I18N.number(tracks.length) })}<span class="btn sm ghost" style="margin-left:auto;height:26px" data-act="toast" data-arg="album.cueToast">${T('album.cuePreview')}</span></div>` : ''}
  <div class="pbody">${vtable(tracks, { cover: false, markNow: true }, 'album')}</div>
</div>`;
};

VIEWS.artists = () => {
  const cmp = I18N.collator().compare;
  const list = ARTISTS.slice().sort((a, b) => store.artists.sort === 'name' ? cmp(a.name, b.name) : store.artists.sort === 'albums' ? b.albums - a.albums : b.songs - a.songs);
  return `
<div class="page split">
  <div class="page-head"><div><h1>${T('artists.title')}</h1><p>${T('artists.count', { count: I18N.number(list.length) })}</p></div>
    ${headActions(btn(T('artists.sort.songs'), 'sort', 'sm' + (store.artists.sort === 'songs' ? ' primary' : ''), 'artistsort', 'songs'), btn(T('artists.sort.albums'), 'album', 'sm' + (store.artists.sort === 'albums' ? ' primary' : ''), 'artistsort', 'albums'), btn(T('artists.sort.name'), 'text', 'sm' + (store.artists.sort === 'name' ? ' primary' : ''), 'artistsort', 'name'))}</div>
  <div class="pbody">
    ${vgrid(list, ar => `<div class="cell" data-act="open-artist" data-arg="${esc(ar.name)}" style="text-align:center"><div class="art-av" style="--c1:${ar.pal[0]};--c3:${ar.pal[1]};width:100%;height:auto;aspect-ratio:1;border:0;font-size:44px;box-shadow:none">${esc(ar.name[0] || '?')}</div><div class="t">${esc(ar.name)}</div><div class="m num">${TN('count.tracksShort', ar.songs)} · ${TN('count.albums', ar.albums)}</div></div>`, 'artists')}
  </div>
</div>`;
};

VIEWS.artist = () => {
  const d = store.details['artist:' + store.params.id];
  const ar = (d && d.artist) || ARTISTS.find(x => x.name === store.params.name || x.id === store.params.id) || { id: store.params.id, name: store.params.name || T('artist.loading'), albums: 0, songs: 0, pal: PALS[0], coverId: null, bio: '' };
  const songs = (d && d.tracks && d.tracks.length) ? d.tracks : allSongs().filter(s => s.a === ar.name).slice(0, 10);
  const albums = (d && d.albums && d.albums.length) ? d.albums : ALBUMS.filter(a => a.a === ar.name);
  const tab = store.params.tab || 'songs';
  const artistName = esc(ar.name);
  return `
<div class="page split" style="padding-top:14px">
  <div class="art-banner" style="--c1:${ar.pal[0]};--c2:${ar.pal[1]}"><i style="width:200px;height:200px;left:12%;top:-60px;background:#fff"></i><i style="width:260px;height:260px;right:10%;top:-80px;background:${ar.pal[0]}"></i></div>
  <div class="art-row"><div class="art-av" style="--c1:${ar.pal[0]};--c3:${ar.pal[1]}">${artistName[0]}</div>
    <div style="padding-bottom:6px"><div class="eyebrow">${T('artist.eyebrow')}</div><h1 style="font-size:32px;line-height:42px;font-weight:700;margin:4px 0 8px">${artistName}</h1>
      <div style="font-size:13px;color:var(--text-2)">${T('artist.stats', { songs: I18N.number(ar.songs), albums: I18N.number(ar.albums) })} · ${esc(ar.bio)}</div></div>
    <div class="head-actions" style="padding-bottom:6px">${btn(T('ctx.playAll'), 'play', 'primary', 'playall', 'ar:' + ar.id)}</div>
  </div>
  <div class="tabs">${['songs', 'albums', 'about'].map(k => `<span class="${tab === k ? 'on' : ''}" data-act="artisttab" data-arg="${k}">${T('artist.tab.' + k)}</span>`).join('')}</div>
  <div class="pbody" style="margin-top:-6px">
  ${tab === 'songs' ? `<div style="display:flex;gap:24px;margin-top:12px">
      <div style="flex:1.55;min-width:0">${vtable(songs, { cover: false, markNow: true }, 'artist')}</div>
      <div style="flex:1;min-width:0">${sec(T('artist.albumsSection'), T('home.viewAll'), 'open-album', albums[0] ? albums[0].id : 'a1')}
        <div class="grid" style="grid-template-columns:repeat(2,1fr)">${albums.slice(0, 4).map(albumCell).join('')}</div></div>
    </div>`
    : tab === 'albums' ? `<div class="grid" style="grid-template-columns:repeat(5,1fr);margin-top:14px">${albums.map(albumCell).join('')}</div>`
      : `<div class="card2" style="margin-top:14px;padding:18px 20px"><div style="font-size:13.5px;line-height:24px;color:var(--text-2)">${T('artist.bio', { name: artistName, bio: esc(ar.bio), albums: I18N.number(ar.albums), songs: I18N.number(ar.songs) })}</div></div>`}
  </div>
</div>`;
};

/* 风格条目归一化：mock 是 [name,count,pal,artists]，真实是 {id,t,n,pal} */
function genreRows() {
  return GENRES.map(g => Array.isArray(g)
    ? { id: g[0], name: g[0], count: g[1], pal: g[2], artists: g[3] || [] }
    : { id: g.id, name: g.t, count: g.n || 0, pal: g.pal || PALS[0], artists: [] });
}

VIEWS.genres = () => `
<div class="page split">
  <div class="page-head"><div><h1>${T('genres.title')}</h1><p>${T('genres.summary', { count: TN('count.genres', GENRES.length) })}</p></div></div>
  <div class="pbody">
    <div class="grid" style="grid-template-columns:repeat(5,1fr)">
      ${genreRows().map(g => `<div class="entry" style="--c1:${g.pal[0]};--c2:${g.pal[1]};--c3:${g.pal[0]};height:118px" data-act="genre" data-arg="${esc(g.id)}"><div class="bg"></div><div class="deco"></div><div class="ic">${ic('genre', 20)}</div><div class="t">${esc(g.name)}</div><div class="d">${T('genre.count', { count: I18N.number(g.count) })}${g.artists.length ? T('genre.artists', { artists: esc(g.artists.join(' / ')) }) : ''}</div></div>`).join('')}
    </div>
  </div>
</div>`;

VIEWS.genre = () => {
  const d = store.details['genre:' + (store.params.id || store.genre)];
  const rows0 = genreRows();
  const cur = (d && d.genre) ? d.genre.id : store.genre;
  const g = rows0.find(x => x.id === cur || x.name === cur) || rows0[0] || { id: '', name: '', count: 0, pal: PALS[0], artists: [] };
  const rows = (d && d.tracks) || [];
  return `
<div class="page split">
  <div class="page-head"><div><h1>${esc(g.name)}</h1><p>${TN('count.songs', rows.length)}${g.artists.length ? T('genre.artists', { artists: esc(g.artists.join(' / ')) }) : ''}</p></div>
    ${headActions(btn(T('genre.back'), 'left', 'sm', 'nav', 'genres'), btn(T('ctx.playAll'), 'play', 'primary', 'playall', 'gen:' + g.id))}</div>
  <div class="pbody">${rows.length ? vtable(rows, { cover: true, markNow: true }, 'genre') : `<div class="empty">${T('genre.empty')}</div>`}</div>
</div>`;
};

/* ============ 文件夹页左侧目录树 ============
   以前这里只画「根目录 + 当前目录的下一层」：一钻取到子目录整棵树就被压塌 ——
   祖先节点消失、展开状态也没了。现在按「已加载节点的缓存」渲染：
   访问过的目录留在 store.folderNodes 里，展开状态存在 store.folderExpanded。 */
function folderNodeCache(path, data) {
  const p = String(path || '');
  if (!p || !data) return null;
  store.folderNodes[p] = { name: data.name || p.split('/').pop() || p, path: p, folders: data.folders || [] };
  return store.folderNodes[p];
}
/* 把一条路径上的祖先全部标成「展开」，当前目录才露得出来 */
function expandAncestors(path) {
  const parts = String(path || '').split('/').filter(Boolean);
  let acc = '';
  for (const p of parts) { acc += '/' + p; store.folderExpanded.add(acc); }
}
/* 单个树节点：子节点来自缓存；还没加载过就先给一个箭头（点开才去拉） */
function treeNodeHTML(node, depth) {
  const path = node.path;
  const cached = store.folderNodes[path];
  const expanded = store.folderExpanded.has(path);
  const isLeaf = cached && !(cached.folders || []).length;
  const twisty = isLeaf
    ? '<span class="tr-tw"></span>'
    : `<span class="tr-tw" data-act="folderexp" data-arg="${esc(path)}" title="${T(expanded ? 'folders.collapse' : 'folders.expand')}">${expanded ? ic('down', 12) : ic('right', 12)}</span>`;
  const on = path === store.folderPath;
  const cnt = node.itemCount != null ? `<b class="num">${node.itemCount}</b>` : '';
  return `<div class="tr-node${on ? ' on' : ''}" style="padding-left:${8 + depth * 16}px" data-act="folderopen" data-arg="${esc(path)}" title="${esc(path)}">${twisty}${ic('folder', 16)}<span>${esc(node.name)}</span>${cnt}</div>`
    + (expanded && cached ? treeChildrenHTML(path, depth + 1) : '');
}
/* 当前目录的上一级：优先取树上真实存在的祖先 —— 字符串截断出来的父目录
   服务端未必认（/shared-library/list 给的根目录不一定是一级路径）。 */
function folderParent(path) {
  const p = String(path || '');
  if (!p) return '';
  if ((store.libRoots || []).some(r => r.path === p)) return '';   // 已经在根目录
  const parts = p.split('/').filter(Boolean);
  let acc = '', target = '';
  for (const part of parts.slice(0, -1)) {
    acc += '/' + part;
    if (store.folderNodes[acc] || (store.libRoots || []).some(r => r.path === acc)) target = acc;
  }
  if (target) return target;
  const i = p.lastIndexOf('/');
  return i > 0 ? p.slice(0, i) : '';
}
function treeChildrenHTML(path, depth) {
  const cached = store.folderNodes[path];
  if (!cached) return '';
  return (cached.folders || []).map(f => treeNodeHTML({ name: f.name, path: f.path, itemCount: f.itemCount }, depth)).join('');
}

VIEWS.folders = () => {
  // 文件夹页用服务端 folder-view 的真实目录树（GET /folder-view/list?parentPath=…）。
  // store.folderTree = { path, name, folders:[{name,path,itemCount}], tracks:[曲目] }
  const tree = store.folderTree;
  const path = store.folderPath || '';
  const rows = (tree && tree.tracks) || [];
  const roots = store.libRoots || [];
  const crumbs = path ? path.split('/').filter(Boolean) : [];
  const parent = folderParent(path);
  return `
<div class="page split" style="flex-direction:row;gap:24px">
  <div style="width:236px;flex:none;display:flex;flex-direction:column;min-height:0">
    <div class="page-head" style="margin-bottom:10px"><div><h1 style="font-size:20px;line-height:28px">${T('folders.title')}</h1><p>${roots.length ? T('folders.roots', { count: I18N.number(roots.length) }) : T('folders.notLoaded')}</p></div></div>
    <div class="pbody sub" style="flex:1;min-height:0">
    <div class="tree">
      ${roots.map(r => treeNodeHTML({ name: r.name || r.path.split('/').pop() || r.path, path: r.path, itemCount: r.itemCount }, 0)).join('')}
    </div>
    </div>
  </div>
  <div style="flex:1;min-width:0;display:flex;flex-direction:column;min-height:0">
    <div class="page-head"><div><h1 style="font-size:20px;line-height:28px">${esc((tree && tree.name) || (crumbs.length ? crumbs[crumbs.length - 1] : T('folders.currentFallback')))}</h1><p>${esc(path || T('folders.rootPath'))}</p></div>
      ${headActions(parent ? btn(T('folders.up'), 'left', 'sm', 'folderup') : '', btn(T('ctx.playAll'), 'play', 'primary', 'playall', 'foldercur'))}</div>
    <div class="pbody" style="flex:1;min-height:0">${rows.length ? vtable(rows, { cover: true, size: true, markNow: true }, 'folders') : (path ? `<div class="empty">${T('folders.empty')}</div>` : `<div class="empty">${T('folders.pick')}</div>`)}</div>
  </div>
</div>`;
};

VIEWS.favorites = () => {
  const tab = store.params.tab || 'songs';
  const songs = allSongs().filter(s => store.favs.has(s.id));
  // 专辑收藏 = 该专辑下存在被收藏的曲目（服务端只有曲目级收藏，没有「收藏专辑」端点；
  // 官方客户端的收藏页同样是从收藏曲目按 album.guid 聚合出来的）
  const favAlbumIds = new Set(songs.map(s => s.alId).filter(Boolean));
  const albums = ALBUMS.filter(a => favAlbumIds.has(a.id));
  return `
<div class="page split">
  <div class="page-head"><div><h1>${T('favorites.title')}</h1><p>${T('favorites.summary', { songs: TN('count.songs', songs.length), albums: TN('count.albums', albums.length) })}</p></div>
    ${headActions(btn(T('ctx.playAll'), 'play', 'primary', 'playall', 'fav'))}</div>
  <div class="tabs">${['songs', 'albums'].map(k => `<span class="${tab === k ? 'on' : ''}" data-act="favtab" data-arg="${k}">${T('favorites.tab.' + k)}</span>`).join('')}</div>
  <div class="pbody">${tab === 'songs' ? (songs.length ? vtable(songs, { cover: true, markNow: true }, 'favorites') : `<div class="empty">${T('favorites.emptySongs')}</div>`)
    : (albums.length ? `<div style="margin-top:14px">${vgrid(albums, albumCell, 'favorites')}</div>` : `<div class="empty">${T('favorites.emptyAlbums')}</div>`)}</div>
</div>`;
};

/* 单图封面：优先真实封面（fnmedia 代理），无 coverId 时用生成式 SVG 兜底
   图片用 position:absolute;inset:0，避免百分比高度在 auto 父容器里回退到原始像素 */
function trackCover(s, size, radius, mark) {
  const obj = s || {};
  const url = FN.coverUrl(obj.coverId);
  let style = size ? `width:${size}px;height:${size}px;` : '';
  if (radius) style += `border-radius:${radius}px;`;
  const cls = size ? 'cover' : 'cover fluid';
  const fallback = coverSVG(obj.al || obj.t || obj.name || obj.id || 'x', palOf(obj), mark);
  // 尺寸由 .cover img 的 CSS 统一控制（absolute + object-fit），此处不再内联
  // 不用内联 onerror：CSP 未开 script-src 'unsafe-inline'，内联事件属性会被拦掉（兜底失效）。
  // 统一由全局的捕获阶段 error 委托处理（见 client/net.js 文件末尾）。
  const img = url
    ? `<img src="${url}" alt="" loading="lazy">`
    : fallback;
  return `<div class="${cls}" style="${style}">${img}</div>`;
}
/* 专辑封面（ALBUMS 元素带 coverId）
   size>0 → 固定尺寸；size=0 → 交给 .cover.fluid（1:1 铺满格子）
   图片用 position:absolute;inset:0 —— 不能用 height:100%，
   因为 .cover.fluid 的 height 是 auto，百分比高度会回退到图片原始像素高度（1425px）撑破布局 */
function albumCover(a, size, radius, mark) {
  const obj = a || {};
  const url = FN.coverUrl(obj.coverId);
  let style = size ? `width:${size}px;height:${size}px;` : '';
  if (radius) style += `border-radius:${radius}px;`;
  const cls = size ? 'cover' : 'cover fluid';
  const fallback = coverSVG(obj.t || obj.name || obj.id || 'x', obj.pal || PALS[0], mark);
  // 尺寸由 .cover img 的 CSS 统一控制（absolute + object-fit），此处不再内联
  // 不用内联 onerror：CSP 未开 script-src 'unsafe-inline'，内联事件属性会被拦掉（兜底失效）。
  // 统一由全局的捕获阶段 error 委托处理（见 client/net.js 文件末尾）。
  const img = url
    ? `<img src="${url}" alt="" loading="lazy">`
    : fallback;
  return `<div class="${cls}" style="${style}">${img}</div>`;
}

/* 四宫格封面：取前 4 首曲目的封面，缺失时用生成式 SVG 兜底 */
function mosaicHTML(ids, size) {
  const items = ids.slice(0, 4).map(id => songById(id)).filter(Boolean);
  if (!items.length) return `<div class="mosaic" style="aspect-ratio:1${size ? `;width:${size}px;height:${size}px;flex:none` : ''}"><div class="cover" style="width:100%;height:100%">${coverSVG('empty', PALS[0])}</div></div>`;
  return `<div class="mosaic" style="aspect-ratio:1${size ? `;width:${size}px;height:${size}px;flex:none` : ''}">${items.map(s => trackCover(s, 0, 0)).join('')}</div>`;
}

VIEWS.playlists = () => `
<div class="page split">
  <div class="page-head"><div><h1>${T('playlists.title')}</h1><p>${T('playlists.summary', { count: TN('count.playlists', store.playlists.length) })}</p></div>
    ${headActions(btn(T('playlists.new'), 'plus', 'primary', 'newpl'))}</div>
  <div class="pbody">
    ${vgrid(store.playlists, p => `<div class="cell" data-act="open-playlist" data-arg="${p.id}">${mosaicHTML(p.songs || [])}<div class="t">${esc(p.t)}</div><div class="m num">${TN('count.tracksShort', (p.songs || []).length || p.n || 0)}</div></div>`, 'playlists')}
  </div>
</div>`;

VIEWS.playlist = () => {
  const d = store.details['playlist:' + store.params.id];
  const p = (d && d.playlist) || store.playlists.find(x => x.id === store.params.id) || store.playlists[0];
  const rows = (d && d.tracks && d.tracks.length) ? d.tracks : (p.songs || []).map(songById).filter(Boolean);
  const ids = rows.map(t => t.id);
  return `
<div class="page split">
  <div class="dt-head">${mosaicHTML(ids, 196)}
    <div class="dt-meta"><div class="eyebrow">${T('playlist.eyebrow')}</div><h1>${esc(p.t)}</h1>
      <div class="chips"><span class="tag num">${TN('count.tracksShort', rows.length)}</span><span class="tag">${T('playlist.nasTag')}</span></div>
      <div class="dt-btns">${btn(T('ctx.playAll'), 'play', 'primary', 'playall', 'plg:' + p.id)}${btn(T('ctx.addToQueue'), 'queue', '', 'queueadd', 'plg:' + p.id)}${btn(T('ctx.addToPlaylist'), 'playlist', '', 'addpl', 'plg:' + p.id)}<span class="ib" data-act="renamepl" data-arg="${p.id}" title="${T('common.rename')}">${ic('edit', 18)}</span><span class="ib" data-act="delpl" data-arg="${p.id}" title="${T('common.delete')}">${ic('trash', 18)}</span></div>
    </div></div>
  <div class="pbody">${rows.length ? vtable(rows, { cover: true, markNow: true }, 'playlist') : `<div class="empty">${T('playlist.empty')}</div>`}</div>
</div>`;
};

function localDayStart(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function recentBucket(ts) {
  if (!ts) return 'older';
  const today = localDayStart(Date.now());
  const day = localDayStart(ts);
  if (day === today) return 'today';
  if (day === today - 86400000) return 'yesterday';
  const mondayOffset = (new Date(today).getDay() + 6) % 7;
  const weekStart = today - mondayOffset * 86400000;
  if (day >= weekStart) return 'week';
  return 'older';
}
function formatRecentTime(ts) {
  if (!ts) return '';
  const bucket = recentBucket(ts);
  if (bucket === 'today') return T('recent.todayAt', { time: I18N.time(ts) });
  if (bucket === 'yesterday') return T('recent.yesterdayAt', { time: I18N.time(ts) });
  return I18N.dateTime(ts);
}

VIEWS.recent = () => {
  const c = store.recentChip;
  const match = r => c === 'all' || recentBucket(r.atTs) === c || (c === 'week' && ['today', 'yesterday', 'week'].includes(recentBucket(r.atTs)));
  const list = store.recent.filter(match).map(r => ({ ...songById(r.id), at: formatRecentTime(r.atTs) }));
  return `
<div class="page split">
  <div class="page-head"><div><h1>${T('recent.title')}</h1><p>${T('recent.summary', { count: TN('count.tracksShort', list.length) })}</p></div>
    ${headActions(btn(T('recent.clear'), 'trash', 'sm', 'clearrecent'))}</div>
  <div class="chips" style="margin-bottom:14px">${[['all', 'common.all'], ['today', 'common.today'], ['yesterday', 'common.yesterday'], ['week', 'common.thisWeek']].map(([k, key]) => chip(T(key), '', c === k, 'recentchip', k)).join('')}</div>
  <div class="pbody">${vtable(list, { cover: true, markNow: true, extra: 'at' }, 'recent')}</div>
</div>`;
};

VIEWS.search = () => {
  const S0 = store.search, q = S0.q.trim(), tab = S0.tab;
  const m = s => q && s.toLowerCase().includes(q.toLowerCase());
  // 服务端结果优先；无服务端（Tauri 外）或未返回时用本地过滤兜底
  const R = store.searchResult;
  const songs = R ? R.tracks : (q ? allSongs().filter(s => m(s.t) || m(s.a) || m(s.al)) : []);
  const albums = R ? R.albums : (q ? ALBUMS.filter(a => m(a.t) || m(a.a)) : []);
  const artists = R ? R.artists : (q ? ARTISTS.filter(a => m(a.name) || m(a.bio)) : []);
  const pls = R ? R.playlists : (q ? store.playlists.filter(p => m(p.t) || m(p.d)) : []);
  const hl = t => q ? esc(t).replace(new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<span class="hl">$1</span>') : esc(t);
  const cnt = { songs: songs.length, albums: albums.length, artists: artists.length, playlists: pls.length };
  const total = songs.length + albums.length + artists.length + pls.length;
  return `
<div class="page split">
  <div class="page-head"><div><h1>${T('search.title')}</h1><p>${q ? T('search.results', { query: esc(q), count: TN('count.results', total) }) + (store.searchBusy ? T('search.searching') : '') : T('search.prompt')}</p></div>
    ${headActions(btn(T('search.batch'), 'check', 'sm', 'ms'), btn(T('search.clearHistory'), 'trash', 'sm', 'clearhist'))}</div>
  ${!q ? `<div class="pbody"><div class="sec" style="margin-top:0">${T('search.history')}</div><div class="chips">${S0.history.map(h => `<span class="chip" data-act="searchq" data-arg="${esc(h)}">${ic('clock', 14)}${esc(h)}</span>`).join('') || `<span class="empty">${T('search.noHistory')}</span>`}</div>
      <div class="sec">${T('search.hotGenres')}</div><div class="chips">${genreRows().slice(0, 6).map(({ name: n }) => `<span class="chip" data-act="searchq" data-arg="${esc(n)}">${esc(n)}</span>`).join('')}</div></div>`
    : `<div class="tabs">${['songs', 'albums', 'artists', 'playlists'].map(k => `<span class="${tab === k ? 'on' : ''}" data-act="searchtab" data-arg="${k}">${T('search.tab.' + k)}<b class="num" style="margin-left:6px;font-weight:400;color:var(--text-3)">${I18N.number(cnt[k])}</b></span>`).join('')}</div>
      <div class="pbody">${tab === 'songs' ? (songs.length ? vtable(songs, { cover: true, markNow: true }, 'search') : `<div class="empty">${T('search.empty.songs')}</div>`)
      : tab === 'albums' ? (albums.length ? `<div style="margin-top:14px">${vgrid(albums, albumCell, 'search')}</div>` : `<div class="empty">${T('search.empty.albums')}</div>`)
      : tab === 'artists' ? (artists.length ? `<div style="margin-top:14px">${vgrid(artists, ar => `<div class="cell" data-act="open-artist" data-arg="${esc(ar.name)}" style="text-align:center"><div class="art-av" style="--c1:${ar.pal[0]};--c3:${ar.pal[1]};width:100%;height:auto;aspect-ratio:1;border:0;font-size:44px">${esc(ar.name[0] || '?')}</div><div class="t">${hl(ar.name)}</div><div class="m num">${TN('count.tracksShort', ar.songs)}</div></div>`, 'search')}</div>` : `<div class="empty">${T('search.empty.artists')}</div>`)
        : (pls.length ? `<div style="margin-top:14px">${vgrid(pls, p => `<div class="cell" data-act="open-playlist" data-arg="${p.id}">${mosaicHTML(p.songs || [])}<div class="t">${hl(p.t)}</div><div class="m num">${TN('count.tracksShort', p.n || (p.songs || []).length)}</div></div>`, 'search')}</div>` : `<div class="empty">${T('search.empty.playlists')}</div>`)}</div>`}
</div>`;
};

/* ============ 设置 / 服务器 ============ */
const SET_TABS = ['appearance', 'playback', 'lyrics', 'library', 'about'];
const SET_TAB_ICONS = { appearance: 'palette', playback: 'play', lyrics: 'lyrics', library: 'library', about: 'info' };
const seg = (opts, cur, act) => {
  // `setopt:spectrum` 这类动作：data-act 只放 ACT 的真实键名，冒号后的 key 拼进参数
  const i = act.indexOf(':');
  const actName = i > 0 ? act.slice(0, i) : act;
  const prefix = i > 0 ? act.slice(i + 1) + ':' : '';
  return `<span class="seg">${opts.map(o => {
    const value = Array.isArray(o) ? o[0] : o;
    const label = Array.isArray(o) ? o[1] : o;
    return `<span class="${value === cur ? 'on' : ''}" data-act="${esc(actName)}" data-arg="${esc(prefix + value)}">${esc(label)}</span>`;
  }).join('')}</span>`;
};
const sw = (on, act, arg = '') => `<span class="sw${on ? ' on' : ''}" data-act="${act}" data-arg="${arg}"></span>`;
const row2 = (t, d, ctl) => `<div class="row2"><div class="lb"><b>${t}</b>${d ? `<i>${d}</i>` : ''}</div>${ctl}</div>`;
const ACCENTS = [['red', '#ff4d5e'], ['pink', '#ff6fb5'], ['purple', '#9b6bff'], ['blue', '#3d8bff'], ['green', '#2fcf7a']];

VIEWS.settings = () => {
  const s = store.set, tab = s.tab;
  const languageOptions = [
    ['zh-CN', T('settings.language.zhCN')],
    ['zh-TW', T('settings.language.zhTW')],
    ['en-US', T('settings.language.enUS')],
    ['auto', T('settings.language.auto')]
  ];
  const pane = {
    appearance: `
    <div class="card2">
      ${row2(T('settings.theme.title'), T('settings.theme.desc'), seg([['dark', T('settings.theme.dark')], ['light', T('settings.theme.light')], ['auto', T('settings.theme.auto')]], s.theme, 'settheme'))}
      ${row2(T('settings.accent.title'), T('settings.accent.desc'), `<span class="swatches">${ACCENTS.map(([k, c]) => `<span class="swatch${store.accent === k ? ' on' : ''}" style="--c:${c}" data-act="setaccent" data-arg="${k}" title="${k}"></span>`).join('')}</span>`)}
      ${row2(T('settings.glass.title'), T('settings.glass.desc'), sw(s.glass, 'toggle', 'glass'))}
      ${row2(T('settings.anim.title'), T('settings.anim.desc'), sw(s.anim, 'toggle', 'anim'))}
      ${row2(T('settings.spectrum.title'), T('settings.spectrum.desc'), seg(['bar', 'dots', 'wave', 'segments', 'background'].map(k => [k, T('settings.spectrum.' + k)]), s.spectrum, 'setopt:spectrum'))}
      ${row2(T('settings.specColor.title'), T('settings.specColor.desc'), seg(['theme', 'cover', 'mono'].map(k => [k, T('settings.specColor.' + k)]), s.specColor, 'setopt:specColor'))}
      ${row2(T('settings.language.title'), T('settings.language.desc'), seg(languageOptions, s.lang, 'setlang'))}
    </div>`, playback: `
    <div class="card2">
      ${row2(T('settings.loudness.title'), T('settings.loudness.desc'), sw(s.loudness, 'toggle', 'loudness'))}
    </div>
    <div class="card2" style="padding:14px 16px">
      <div class="row2" style="border:0;padding-top:0"><div class="lb"><b>${T('settings.eq.title')}</b><i>${s.eq ? T('settings.eq.enabled', { preset: T('settings.eq.preset.' + s.eqPreset) }) : T('settings.eq.disabled')}</i></div>${seg(Object.keys(EQ_PRESETS).map(k => [k, T('settings.eq.preset.' + k)]), s.eqPreset, 'eqpreset')}${sw(s.eq, 'toggle', 'eq')}</div>
      <div class="eqsl">${s.eqBands.map((v, i) => `<div class="c" data-eq="${i}" title="${v > 0 ? '+' : ''}${v} dB"><div class="tr"><i style="height:${50 + v / 12 * 50}%"></i><b style="bottom:${50 + v / 12 * 50}%"></b></div><span class="hz num">${EQ_HZ[i]}</span></div>`).join('')}</div>
      <div style="display:flex;justify-content:space-between;margin-top:8px;font-size:11px;color:var(--text-3)"><span>${T('settings.eq.dragHint')}</span><span class="btn sm ghost" data-act="eqreset">${T('common.reset')}</span></div>
    </div>`,
    lyrics: `
    <div class="card2">
      ${row2(T('settings.lyrics.offset.title'), T('settings.lyrics.offset.desc'), `<span style="display:flex;align-items:center;gap:8px"><span class="btn sm icon" data-act="lrcstep" data-arg="-1">${ic('minus', 14)}</span><span class="num" style="width:56px;text-align:center;font-size:13px">${s.lrcOffset > 0 ? '+' : ''}${Math.round(s.lrcOffset * 1000)} ms</span><span class="btn sm icon" data-act="lrcstep" data-arg="1">${ic('plus', 14)}</span></span>`)}
      ${row2(T('settings.lyrics.size.title'), T('settings.lyrics.size.desc'), `<span style="display:flex;align-items:center;gap:8px"><span class="btn sm icon" data-act="lrcsize" data-arg="-1">${ic('minus', 14)}</span><span class="num" style="width:40px;text-align:center;font-size:13px">${s.lrcSize}</span><span class="btn sm icon" data-act="lrcsize" data-arg="1">${ic('plus', 14)}</span></span>`)}
      ${row2(T('settings.lyrics.reset.title'), T('settings.lyrics.reset.desc'), btn(T('common.reset'), 'refresh', 'sm', 'lrcreset'))}
    </div>`,
    library: `
    <div class="card2">
      ${row2(T('settings.libraryFolder.title'), T('settings.libraryFolder.desc', { songs: TN('count.songs', allSongs().length) }), btn(T('common.manage'), 'folder', 'sm', 'nav', 'musicset'))}
    </div>`,
    about: `
    <div class="card2" style="padding:18px 16px">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:14px"><span class="tb-logo" style="width:44px;height:44px;border-radius:12px">${ic('note', 22, 'stroke-width="2.2"')}</span><div><div style="font-size:16px;font-weight:600">${T('settings.about.appName')}</div><div style="font-size:12px;color:var(--text-3);margin-top:2px">${T('settings.about.version', { version: esc(store.appVersion || '0.1.0') })}</div></div></div>
      ${row2(T('settings.about.server'), esc(store.serverName || 'fnOS') + ' · ' + esc(connStateText(store.connState)), btn(T('common.reconnect'), 'refresh', 'sm', 'reconnect'))}
      ${row2(T('settings.about.account'), esc(store.login.user) + ' · ' + T('settings.about.role'), btn(T('ctx.switchAccount'), 'user', 'sm', 'login'))}
      ${row2(T('settings.about.shortcuts'), T('settings.about.shortcutsDesc'), btn(T('common.view'), 'info', 'sm', 'shortcuts'))}
      ${row2(T('settings.about.checkUpdate'), updateStatusText(), updateStatusAction())}
    </div>`
  }[tab] || '';
  return `
<div class="page split">
  <div class="page-head"><div><h1>${T('settings.title')}</h1><p>${T('settings.subtitle')}</p></div></div>
  <div class="set">
    <div class="menu">${SET_TABS.map(k => `<div class="nav${tab === k ? ' on' : ''}" data-act="settab" data-arg="${k}">${ic(SET_TAB_ICONS[k], 18)}<span>${T('settings.tab.' + k)}</span></div>`).join('')}</div>
    <div class="pane">${pane}</div>
  </div>
</div>`;
};

VIEWS.musicset = () => {
  const dirs = store.libDirs || [];
  const cur = store.libDirCur || '';
  const subs = store.libDirSubs || [];
  return `
<div class="page split">
  <div class="page-head"><div><h1>${T('musicset.title')}</h1><p>${T('musicset.summary', { dirs: I18N.number(dirs.length), songs: I18N.number(allSongs().length) })}</p></div>
    ${headActions(btn(T('common.refresh'), 'refresh', 'sm', 'libdirs'))}</div>
  <div class="pbody">
  <div class="card2">
    ${dirs.length ? dirs.map(d => row2(
      `<span style="display:flex;align-items:center;gap:10px"><span class="ic">${ic('folder', 16)}</span>${esc(d.aliasName || d.name || d.path)}</span>`,
      `${T('musicset.permission', { path: esc(d.path), permission: esc(d.permission || '-') })}${d.uname ? ' · ' + esc(d.uname) : ''}`,
      `<span style="display:flex;gap:6px"><span class="btn sm" data-act="libdirsub" data-arg="${esc(d.path)}">${ic('list', 14)}${T('musicset.subdirs')}</span></span>`
    )).join('') : row2(T('musicset.authorized'), T('musicset.authorizedDesc'), btn(T('common.refresh'), 'refresh', 'sm', 'libdirs'))}
  </div>
  ${cur ? `<div class="card2">
    ${row2(T('musicset.subdirectory'), esc(cur), btn(T('musicset.backParent'), 'left', 'sm', 'libdirback'))}
    ${subs.length ? subs.map(s => row2(
      `<span style="display:flex;align-items:center;gap:10px"><span class="ic">${ic('folder', 16)}</span>${esc(s.name || s.path.split('/').pop())}</span>`,
      esc(s.path), `<span class="btn sm" data-act="libdirsub" data-arg="${esc(s.path)}">${ic('list', 14)}${T('musicset.child')}</span>`
    )).join('') : row2(T('musicset.empty'), T('musicset.noSubdirs'), '')}
  </div>` : ''}
  </div>
</div>`;
};

VIEWS.srvset = () => `
<div class="page split">
  <div class="page-head"><div><h1>${T('srvset.title')}</h1><p>${esc(store.serverName || 'fnOS')}</p></div>
    ${headActions(btn(T('common.reconnect'), 'refresh', '', 'reconnect'))}</div>
  <div class="pbody">
  <div class="card2">
    ${row2(T('srvset.connectionMethod'), T('srvset.connectionMethodDesc'), `<span class="tag">${esc(connectionTypeLabel(store.serverConnectionType) || '—')}</span>`)}
    ${row2(T('srvset.address'), T('srvset.addressDesc'), `<span class="field" style="width:280px;margin:0"><span>${esc(store.serverBase || '—')}</span></span>`)}
    ${row2(T('srvset.status'), '', `<span class="tag accent">${esc(connStateText(store.connState))}</span>`)}
  </div>
  </div>
</div>`;

/* ============ 浮层 ============ */
function immersiveHTML() {
  const s = songById(store.now) || SONGS[0] || NO_SONG, st = store.set;
  const pct = s.d ? Math.max(0, Math.min(100, store.pos / s.d * 100)) : 0;
  const pos = store.pos + st.lrcOffset;
  const L = store.lyrics || { main: [] };
  const rows = L.main && L.main.length ? L.main : LYRICS;
  let cur = -1; rows.forEach((l, i) => { if (pos >= l[0]) cur = i; });
  store.lrcIdx = cur;
  const bars = spectrumBars();
  return `
<div class="imm">
  <div class="bgc"><div class="cover">${coverSVG(s.al, palOf(s))}</div></div><div class="veil"></div>
  <div class="top">
    <span class="ib" data-act="closeoverlay" title="${T('immersive.back')}">${ic('down', 18)}</span>
    <span class="ttl">${T('immersive.nowPlaying', { status: esc(connStateText(store.connState)) })}</span>
    <span class="sp"></span>
    <span class="ib${store.favs.has(s.id) ? ' on' : ''}" data-act="fav" data-arg="${s.id}" title="${T(store.favs.has(s.id) ? 'common.unfavorite' : 'common.favorite')}">${ic('heart', 18)}</span>
    <span class="ib" data-act="open-album" data-arg="${esc(s.al)}" title="${T('player.album')}">${ic('album', 18)}</span>
    <span class="ib${(store.overlay || '').includes('queue') ? ' on' : ''}" data-act="overlay" data-arg="queue" title="${T('player.queue')}">${ic('queue', 18)}</span>
    <span class="ib" data-act="more" data-arg="${s.id}" title="${T('common.more')}">${ic('more', 18)}</span>
  </div>
  <div class="main">
    <div class="art"><div class="disc">${trackCover(s, 420, 24)}</div></div>
    <div class="lrc">
      <div class="tools"><span class="lbl">${T('immersive.lyrics')}</span>
        <span class="ib" data-act="lrcstep" data-arg="-1" title="${T('immersive.delay')}">${ic('minus', 14)}</span><span class="val num">${st.lrcOffset > 0 ? '+' : ''}${Math.round(st.lrcOffset * 1000)}ms</span><span class="ib" data-act="lrcstep" data-arg="1" title="${T('immersive.advance')}">${ic('plus', 14)}</span>
        <span class="ib" data-act="lrcsize" data-arg="-1" title="${T('immersive.shrink')}">${ic('text', 14)}</span><span class="ib" data-act="lrcsize" data-arg="1" title="${T('immersive.enlarge')}">${ic('text', 16)}</span>
        <span class="sp"></span><span class="btn sm ghost" data-act="lrcreset">${T('common.reset')}</span>
      </div>
      <div class="lyrics" style="font-size:${st.lrcSize}px" data-lyrics>
        ${rows.length ? rows.map((l, i) => `<p class="${i === cur ? 'cur' : Math.abs(i - cur) === 1 ? 'near' : ''}" data-act="seek" data-arg="${l[0]}" title="${mmss(l[0])}">${esc(l[1] || '♪')}</p>`).join('') : `<p class="near">${T('immersive.noLyrics')}</p>`}
      </div>
    </div>
  </div>
  <div class="foot">
    <div class="row">
      <div class="meta"><div class="t">${s.tKey ? T(s.tKey) : s.t}</div><div class="a">${s.a} · ${s.al}</div>
        <div class="tags"><span class="tag">${s.fmt}</span><span class="tag accent num">${s.q}</span>${s.cue ? `<span class="tag">${T('library.chip.cue')}</span>` : ''}<span class="tag">${modeLabel(store.mode)}</span></div></div>
      <div class="lrc-tools2">
        <span class="ib${store.mode === 'shuffle' ? ' on' : ''}" data-act="mode" data-arg="shuffle" title="${T('play.mode.shuffle')}">${ic('shuffle', 20)}</span>
        <span class="ib" data-act="prev" title="${T('common.prev')}">${ic('prev', 20)}</span>
        <span class="pb-play" data-act="playtoggle" title="${T(store.playing ? 'common.pause' : 'common.play')}">${ic(store.playing ? 'pause' : 'play', 20)}</span>
        <span class="ib" data-act="next" title="${T('common.next')}">${ic('next', 20)}</span>
        <span class="ib${store.mode === 'loop1' || store.mode === 'loopall' ? ' on' : ''}" data-act="mode" data-arg="repeat" title="${modeLabel(store.mode)}">${ic('repeat', 20)}</span>
      </div>
      <div style="width:420px;flex:none;display:flex;justify-content:flex-end"><div class="spectrum ${spectrumStyle()}" style="${spectrumVars()}">${bars}</div></div>
    </div>
    <div class="prog"><span class="num" data-live="pos">${mmss(store.pos)}</span><div class="bar" data-seek="pos"><i style="width:${pct}%"></i><b style="left:${pct}%"></b></div><span class="num" data-live="dur">${mmss(s.d)}</span></div>
  </div>
</div>`;
}

function drawerHTML() {
  const q = store.queue.map(songById).filter(Boolean), past = store.past.map(songById).filter(Boolean);
  const row = (s, i, list, pastRow) => `
    <div class="qrow${pastRow ? ' past' : ''}${s.id === store.now ? ' on' : ''}" data-act="${pastRow ? 'play' : 'qplay'}" data-arg="${s.id}">
      ${store.qReorder && !pastRow ? `<span class="drag" data-act="qmove" data-arg="${s.id}:-1" title="${T('queue.moveUp')}">${ic('up', 14)}</span><span class="drag" data-act="qmove" data-arg="${s.id}:1" title="${T('queue.moveDown')}">${ic('down', 14)}</span>` : `<span class="drag">${s.id === store.now && !pastRow ? '<span class="eq"><i style="height:6px"></i><i style="height:13px"></i><i style="height:9px"></i><i style="height:4px"></i></span>' : ic('drag', 14)}</span>`}
      <div class="meta"><div class="t">${s.t}</div><div class="a">${s.a} · ${s.al}</div></div>
      <span class="d num">${mmss(s.d)}</span>
      ${pastRow ? '' : `<span class="ib" style="width:26px;height:26px" data-act="qremove" data-arg="${s.id}" title="${T('common.remove')}">${ic('x', 14)}</span>`}
    </div>`;
  return `
<div class="dw-scrim" data-act="closeoverlay"></div>
<div class="drawer">
  <div class="dw-head"><h3>${T('queue.title')}</h3><span class="cnt num">${TN('count.tracksShort', q.length)}</span><span style="margin-left:auto"></span>
    <span class="btn sm${store.qReorder ? ' primary' : ''}" data-act="qreorder">${ic('sort', 14)}${T(store.qReorder ? 'queue.done' : 'queue.reorder')}</span>
    <span class="ib" data-act="closeoverlay" title="${T('common.close')}">${ic('x', 18)}</span></div>
  <div class="dw-sec">${ic('check', 14)}${T('queue.played')}<b class="num">${past.length}</b></div>
  <div class="dw-list" style="flex:none;max-height:158px">${past.map((s, i) => row(s, i, past, true)).join('') || `<div class="empty">${T('common.none')}</div>`}</div>
  <div class="dw-sec">${ic('queue', 14)}${T('queue.upcoming')}<b class="num">${q.length}</b></div>
  <div class="dw-list">${q.map((s, i) => row(s, i, q, false)).join('') || `<div class="empty">${T('queue.emptyList')}</div>`}</div>
  <div class="dw-foot">${btn(T('queue.clear'), 'trash', 'sm', 'qclear')}${btn(T('queue.save'), 'playlist', 'sm', 'qsave')}${btn(T('queue.loop', { mode: modeLabel(store.mode) }), 'repeat', 'sm', 'mode', 'repeat')}</div>
</div>`;
}

function paletteHTML() {
  const q = store.pal.q.trim().toLowerCase();
  const gPlay = T('palette.group.playback'), gNav = T('palette.group.nav'), gApp = T('palette.group.appearance'), gLib = T('palette.group.library'), gSongs = T('palette.group.songs');
  const items = [
    { g: gPlay, t: T(store.playing ? 'common.pause' : 'common.play'), ic: store.playing ? 'pause' : 'play', act: 'playtoggle', k: 'Space' },
    { g: gPlay, t: T('palette.next'), ic: 'next', act: 'next', k: '→' },
    { g: gPlay, t: T('palette.prev'), ic: 'prev', act: 'prev', k: '←' },
    { g: gPlay, t: T('palette.toggleMode', { mode: modeLabel(store.mode) }), ic: 'repeat', act: 'mode', arg: 'repeat' },
    { g: gPlay, t: T('palette.openQueue'), ic: 'queue', act: 'overlay', arg: 'queue', k: 'P' },
    { g: gPlay, t: T('palette.immersive'), ic: 'fullscreen', act: 'overlay', arg: 'player', k: 'L' },
    { g: gNav, t: T('nav.home'), ic: 'home', act: 'nav', arg: 'home' },
    { g: gNav, t: T('nav.library'), ic: 'library', act: 'nav', arg: 'library' },
    { g: gNav, t: T('home.favorites'), ic: 'heart', act: 'nav', arg: 'favorites' },
    { g: gNav, t: T('nav.settings'), ic: 'settings', act: 'nav', arg: 'settings', k: ',' },
    { g: gApp, t: T('palette.theme', { theme: T(store.theme === 'dark' ? 'settings.theme.dark' : 'settings.theme.light') }), ic: 'palette', act: 'theme' },
    { g: gApp, t: T('palette.accent', { accent: store.accent }), ic: 'sparkle', act: 'accent' },
    { g: gLib, t: T('home.roam'), ic: 'sparkle', act: 'roam' }
  ].concat(q ? allSongs().filter(s => s.t.toLowerCase().includes(q) || s.a.toLowerCase().includes(q)).slice(0, 6).map(s => ({ g: gSongs, t: s.t, sub: s.a + ' · ' + s.al, ic: 'note', act: 'play', arg: s.id })) : []);
  const list = q ? items.filter(i => (i.t + ' ' + (i.sub || '')).toLowerCase().includes(q)) : items;
  const sel = Math.min(store.pal.sel, Math.max(0, list.length - 1));
  const hl = t => q ? esc(t).replace(new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<span class="hl">$1</span>') : esc(t);
  let last = '';
  return `
<div class="scrim" data-act="scrim">
  <div class="pal">
    <div class="in">${ic('search', 18)}<input class="inp" id="palq" placeholder="${T('palette.placeholder')}" value="${esc(store.pal.q)}" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
    ${list.map((it, i) => { const head = it.g !== last ? `<div class="grp">${it.g}</div>` : ''; last = it.g; return `${head}<div class="it${i === sel ? ' sel' : ''}" data-act="${it.act}" data-arg="${esc(it.arg || '')}" data-pali="${i}">${ic(it.ic, 16)}<span>${hl(it.t)}</span>${it.sub ? `<span class="sub">${hl(it.sub)}</span>` : ''}${it.k ? `<kbd>${it.k}</kbd>` : ''}</div>`; }).join('') || `<div class="empty" style="padding:18px">${T('palette.empty')}</div>`}
    <div class="foot"><span>${ic('up', 12)}${ic('down', 12)}${T('common.select')}</span><span>${ic('right', 12)}${T('common.execute')}</span><span>${T('palette.closeHint')}</span><span style="margin-left:auto">${TN('count.items', list.length)}</span></div>
  </div>
</div>`;
}

function ctxHTML() {
  const c = store.ctx; if (!c) return '';
  const s = c.song ? songById(c.song) : null;
  if (c.kind === 'song' && !s) return '';
  const it = (t, icon, act, arg, k, cls) => `<div class="it${cls ? ' ' + cls : ''}" data-act="${act}" data-arg="${esc(arg || '')}">${ic(icon, 16)}<span>${t}</span>${k ? `<kbd>${k}</kbd>` : ''}</div>`;
  /* 歌手可能有多个：菜单只保留一项「查看歌手」，点开第一位，
     并在提示条里说明这首曲子有几位歌手（不新增菜单项）。
     注意 artistArg 只能在 song() 里算 —— 用户 / 专辑 / 歌手菜单没有歌曲（s 为 null）。 */
  const song = () => {
    const artistArg = (s.arIds && s.arIds.length) ? s.arIds.join(',') : (s.a || '');
    return [
      it(T('ctx.play'), 'play', 'play', s.id),
      it(T('ctx.playNext'), 'queue', 'playnext', s.id),
      it(T('ctx.addToQueue'), 'plus', 'queueaddsong', s.id),
      '<div class="sep"></div>',
      it(T(store.favs.has(s.id) ? 'common.unfavorite' : 'common.favorite'), 'heart', 'fav', s.id),
      it(T('ctx.addToPlaylist'), 'playlist', 'addplsong', s.id),
      '<div class="sep"></div>',
      it(T('ctx.viewAlbum'), 'album', 'open-album', s.alId || s.al || ''),
      it(T('ctx.viewArtist'), 'artist', 'open-artist', artistArg),
      it(T('ctx.songInfo'), 'info', 'info', s.id),
      it(T('ctx.copyFileName'), 'file', 'copyfile', s.id)
    ];
  };
  const body = c.kind === 'song' ? song() : c.kind === 'album' ? [it(T('ctx.playAll'), 'play', 'playall', c.id), it(T('ctx.addToQueue'), 'queue', 'queueadd', c.id), it(T('ctx.favoriteAlbum'), 'heart', 'favalbum', c.id), it(T('ctx.addToPlaylist'), 'playlist', 'addpl', c.id), '<div class="sep"></div>', it(T('ctx.viewArtist'), 'artist', 'open-artist', (ALBUMS.find(a => a.id === c.id) || {}).a || ''), it(T('ctx.albumInfo'), 'info', 'info', c.id)]
    : c.kind === 'artist' ? [it(T('ctx.playAll'), 'play', 'playall', 'artist:' + c.id)]
    : c.kind === 'playlist' ? [it(T('ctx.playAll'), 'play', 'playall', 'pl:' + c.id), it(T('ctx.addToQueue'), 'queue', 'queueadd', 'pl:' + c.id), it(T('ctx.rename'), 'edit', 'renamepl', c.id), it(T('ctx.deletePlaylist'), 'trash', 'delpl', c.id)]
    : c.kind === 'user' ? [it(T('ctx.switchAccount'), 'user', 'login'), it(T('ctx.accountSettings'), 'settings', 'nav', 'settings'), it(T('ctx.logout'), 'lock', 'logout')]
    : [it(T('common.refresh'), 'refresh', 'rerender'), it(T('home.roam'), 'sparkle', 'roam'), it(T('playlists.new'), 'plus', 'newpl')];
  return `<div class="ctx" data-stop="1">${body.join('')}</div>`;
}

function positionContextMenu(menu, win) {
  const c = store.ctx;
  let { x, y } = c;
  if (c.kind === 'user') {
    const anchor = win.querySelector('.sb-user').getBoundingClientRect();
    const frame = win.getBoundingClientRect();
    x = anchor.left - frame.left - win.clientLeft;
    y = anchor.top - frame.top - win.clientTop - menu.offsetHeight - 8;
  } else if (c.anchor) {
    // 「更多」按钮：菜单右边缘贴着按钮右边缘，顶部从按钮下方弹出（不再写死坐标）
    x = c.anchor.x - menu.offsetWidth;
    y = c.anchor.y;
  }
  menu.style.left = `${Math.max(0, Math.min(x, win.clientWidth - menu.offsetWidth))}px`;
  menu.style.top = `${Math.max(0, Math.min(y, win.clientHeight - menu.offsetHeight))}px`;
}

window.addEventListener('resize', () => {
  const menu = $('#win > .ctx');
  if (menu && store.ctx?.kind === 'user') positionContextMenu(menu, $('#win'));
});

function loginHTML() {
  const l = store.login;
  return `
<div class="login">
  <div class="art"><div class="cover">${coverSVG(ALBUMS[0]?.t || 'FnTune', ALBUMS[0]?.pal || PALS[0])}</div>
    <h2>${T('login.heroLine1')}<br>${T('login.heroLine2')}<br>${T('login.heroLine3')}</h2>
    <p>${T('login.heroDesc')}</p>
    <div class="feats"><span>${ic('sparkle', 13)}${T('login.featScrape')}</span><span>${ic('cd', 13)}${T('login.featCue')}</span><span>${ic('wave', 13)}DSD / Hi-Res</span><span>${ic('cloud', 13)}${T('login.featRemote')}</span></div></div>
  <div class="form">
    <div class="brand"><span class="tb-logo">${ic('note', 12, 'stroke-width="2.2"')}</span>FnTune</div>
    <h1>${T('login.title')}</h1><div class="sub">${T('login.subtitle')}</div>
    <div class="lbl">${T('login.address')}</div>
    <label class="field"><span class="ic">${ic('globe', 16)}</span><input class="inp" data-login="addr" placeholder="nas.local:5667" value="${esc(l.addr)}" spellcheck="false"></label>
    <div class="lbl">${T('login.username')}</div>
    <label class="field"><span class="ic">${ic('user', 16)}</span><input class="inp" data-login="user" value="${esc(l.user)}" spellcheck="false"></label>
    <div class="lbl">${T('login.password')}</div>
    <label class="field focus"><span class="ic">${ic('lock', 16)}</span><input class="inp" type="password" data-login="pass" value="${esc(l.pass)}" placeholder="••••••••"></label>
    <div style="display:flex;gap:10px;align-items:center;margin-top:6px">${btn(T('login.submit'), 'check', 'primary', 'loginsubmit')}${btn(T('common.cancel'), 'x', 'ghost', 'closeoverlay')}<span style="margin-left:auto;font-size:12px;color:var(--text-3)">${ic('info', 13)} ${T('login.forgot')}</span></div>
    <div class="hint">${T('login.hint')}</div>
  </div>
</div>`;
}

function modalHTML() {
  const m = store.modal; if (!m) return '';
  const field = (k, ph, v) => `<label class="field" style="margin-top:12px"><input class="inp" data-modal="${k}" value="${esc(v || '')}" placeholder="${ph}" spellcheck="false"></label>`;
  /* 按类型惰性求值：以前所有分支写在一个对象字面量里，一次性全部求值，
     于是「添加到歌单」这种没有 rows 的弹窗也会去跑 m.rows.map → 整个弹窗崩掉。 */
  let body = '';
  const confirmText = m.textKey ? T(m.textKey, m.textParams) : (m.text || '');
  switch (m.type) {
    case 'confirm': body = `<p>${esc(confirmText)}</p>`; break;
    case 'newpl': body = `<p>${T('modal.newPlaylistBody')}</p>${field('name', T('modal.playlistName'), m.name || '')}`; break;
    case 'renamepl': body = `<p>${T('modal.renamePlaylistBody', { name: esc(m.name) })}</p>${field('name', T('modal.playlistName'), m.name)}`; break;
    case 'addpl': body = `<p>${T('modal.addToPlaylistBody')}</p><div class="pl-list">${store.playlists.map(p => `<div class="it" data-act="addplto" data-arg="${p.id}">${ic('playlist', 16)}<span>${esc(p.t)}</span><b class="num">${p.songs.length}</b></div>`).join('')}</div>`; break;
    case 'info': body = `<div class="kv">${(m.rows || []).map(([k, v]) => `<div><span>${k.startsWith('info.') ? T(k) : k}</span><b>${esc(k === 'info.tracks' ? TN('count.tracksShort', Number(v) || 0) : v)}</b></div>`).join('')}</div>`; break;
    case 'shortcuts': body = `<div class="kv">${[['Ctrl K', 'modal.shortcut.commandPalette'], ['Ctrl F', 'modal.shortcut.search'], ['Space', 'modal.shortcut.playPause'], ['← / →', 'modal.shortcut.prevNext'], ['Ctrl P', 'modal.shortcut.queue'], ['L', 'modal.shortcut.immersive'], ['Ctrl ,', 'modal.shortcut.settings'], ['Esc', 'modal.shortcut.closeOverlay'], [T('common.rightClick'), 'modal.shortcut.contextMenu']].map(([k, key]) => `<div><span>${k}</span><b>${T(key)}</b></div>`).join('')}</div>`; break;
    case 'addfolder': body = `<p>${T('modal.addFolderBody')}</p>${field('path', T('modal.addFolderPlaceholder'), '')}`; break;
  }
  const ok = m.type === 'confirm' ? (m.okKey ? T(m.okKey) : (m.ok || T('common.confirm'))) : m.type === 'info' || m.type === 'shortcuts' || m.type === 'addpl' ? '' : (m.okKey ? T(m.okKey) : (m.ok || T('common.confirm')));
  const title = m.titleKey ? T(m.titleKey, m.titleParams) : (m.title || '');
  return `
<div class="scrim" data-act="scrim">
  <div class="modal" data-stop="1"><h3>${title}</h3>${body}
    <div class="acts">${btn(m.cancelKey ? T(m.cancelKey) : (m.cancel || T('common.cancel')), '', 'ghost', 'closemodal')}${ok ? btn(ok, 'check', 'primary', 'modalok') : ''}</div>
  </div>
</div>`;
}

function noticeText(n) {
  if (!n) return '';
  if (n.error !== undefined) return I18N.errorText(n.error);
  if (n.tnKey) return TN(n.tnKey, n.count, n.params);
  if (n.key) return T(n.key, n.params);
  if (n.msg) return noticeText(n.msg);
  return n.text || '';
}
function errorDetail(e) {
  return I18N.errorText(e) || String(e && e.message || e || '');
}
function noticeAction(n) {
  if (n.actTextKey) return T(n.actTextKey);
  return n.actText || '';
}
const toastHTML = () => store.toast ? `<div class="toast">${ic('check', 15)}<span>${esc(noticeText(store.toast))}</span>${store.toast.act ? `<span class="btn sm ghost" data-act="${store.toast.act}" data-arg="${esc(store.toast.arg || '')}">${esc(noticeAction(store.toast))}</span>` : ''}</div>` : '';
const hintHTML = () => store.hint ? `<div class="hintbar">${ic('info', 16)}<span>${esc(noticeText(store.hint))}</span>${store.hint.act ? `<span class="btn sm" data-act="${store.hint.act}" data-arg="${esc(store.hint.arg || '')}">${esc(noticeAction(store.hint))}</span>` : ''}<span class="ib" style="width:24px;height:24px" data-act="hintclose">${ic('x', 14)}</span></div>` : '';

/* ============ 音频处理（均衡器 / 响度均衡 / 频谱） ============
   真实实现全在 net.js 的 WebAudio 图里；这里只负责「把设置推过去」。
   图只能建一次：MediaElementSource 建成后 <audio> 的声音全部走图，
   所以建图前先确认 AudioContext 能 running；建不了就完全不建（宁可没效果，
   也不能没声音）。 */
function syncEq() {
  const s = store.set;
  if (!FN.graphReady()) {
    /* 原型环境（无 Tauri）建不了图，也不必建 —— 但设置本身要落盘 */
    if (!FN.hasTauri) return;
    FN.enableGraph().then(ok => {
      if (!ok) return;
      FN.setEq(s.eqBands, s.eq);
      FN.setLoudness(s.loudness);
    });
    return;
  }
  FN.setEq(s.eqBands, s.eq);
  FN.setLoudness(s.loudness);
}

/* ============ 频谱可视化 ============
   真实数据：WebAudio 分析器（FN.spectrum）给出的频段能量 0–1。
   没有分析器时：桌面端画一条静止基线（不编造动画），原型端保留装饰动画。 */
const SPEC_BARS = 32;
function spectrumStyle() {
  const m = { bar: 'sp-bar', dots: 'sp-dot', wave: 'sp-wave', segments: 'sp-seg', background: 'sp-bg' };
  return m[store.set.spectrum] || 'sp-bar';
}
/* 频谱配色：写进 CSS 变量（--spec-c1/--spec-c2），由样式表决定怎么用 */
function spectrumColors() {
  const s = songById(store.now) || SONGS[0] || NO_SONG;
  const c = store.set.specColor;
  if (c === 'mono') return ['var(--text-3)', 'var(--text-2)'];
  if (c === 'cover') { const p = palOf(s); return [p[1], p[0]]; }
  return ['var(--accent-2)', 'var(--accent)'];
}
function spectrumVars() {
  const [c1, c2] = spectrumColors();
  return `--spec-c1:${c1};--spec-c2:${c2}`;
}
function spectrumBars() {
  const data = FN.spectrum(SPEC_BARS);
  if (!data) {
    // 无分析器：桌面端画基线（诚实），原型端保留装饰动画
    const idle = !FN.hasTauri;
    return Array.from({ length: SPEC_BARS }, (_, i) => {
      const h = idle ? 6 + ((hash(i + 'x') % 5) * 3) + Math.round(Math.abs(Math.sin((store.pos + i * 3) / 5)) * 14) : 2;
      return `<i style="height:${h}px"></i>`;
    }).join('');
  }
  const max = 34;
  return data.map(v => `<i style="height:${Math.max(2, Math.round(Math.pow(v, 0.72) * max))}px"></i>`).join('');
}
function paintSpectrum() {
  const box = document.querySelector('#win .spectrum');
  if (!box) return;
  const bars = box.querySelectorAll('i');
  const data = FN.spectrum(SPEC_BARS);
  if (!data) return;
  for (let i = 0; i < bars.length && i < data.length; i++) {
    bars[i].style.height = Math.max(2, Math.round(Math.pow(data[i], 0.72) * 34)) + 'px';
  }
}
let specRaf = 0;
/* 只有沉浸播放页开着时才跑 rAF —— 平时不占主线程 */
function spectrumLoop() {
  if (store.overlay !== 'player') { specRaf = 0; return; }
  paintSpectrum();
  specRaf = requestAnimationFrame(spectrumLoop);
}
function startSpectrumLoop() {
  if (specRaf) return;
  specRaf = requestAnimationFrame(spectrumLoop);
}

/* ============ 自动更新检测 ============
   Rust 侧查 GitHub Releases 并比较版本；这里只负责展示与打开下载页。
   不做静默安装 —— 未签名的安装包自动替换风险太大（SmartScreen、企业环境）。 */
function updateErrorText(u) {
  const err = u && u.error;
  if (!err) return T('update.fallbackError');
  const text = I18N.errorText(err);
  return text || T('update.fallbackError');
}
function updateStatusText() {
  const u = store.update;
  if (u.state === 'checking') return T('update.checking');
  if (u.state === 'error') return T('update.failed', { detail: updateErrorText(u) });
  if (u.state === 'ok') {
    return u.hasUpdate
      ? T('update.available', { latest: u.latest, current: u.current })
      : T('update.latest', { current: u.current });
  }
  return T('update.idle');
}
function updateStatusAction() {
  const u = store.update;
  if (u.state === 'checking') return `<span class="tag">${T('update.tagChecking')}</span>`;
  if (u.state === 'ok' && u.hasUpdate) {
    return btn(T('update.download', { version: u.latest }), 'download', 'sm primary', 'updateopen');
  }
  if (u.state === 'ok') return btn(T('common.recheck'), 'refresh', 'sm', 'updatecheck');
  if (u.state === 'error') return btn(T('common.retry'), 'refresh', 'sm', 'updatecheck');
  return btn(T('common.check'), 'refresh', 'sm', 'updatecheck');
}

function fmtLoadedAt(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  if (recentBucket(ts) === 'today') return T('recent.todayAt', { time: I18N.time(ts) });
  return I18N.date(ts, { month: 'long', day: 'numeric' }) + ' ' + I18N.time(ts);
}

/* ============ 播放条悬停提示（操作名 + 快捷键） ============
   提示节点挂在 body 上：.pb-now 为了裁长歌名设了 overflow:hidden，
   如果提示放在按钮内部会被一起裁掉。 */
let tipEl = null, tipTarget = null;
function hideKeyTip() {
  tipTarget = null;
  if (tipEl) tipEl.classList.remove('on');
}
function showKeyTip(el) {
  const label = el.dataset.tip;
  if (!label) { hideKeyTip(); return; }
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'kbd-tip';
    tipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tipEl);
  }
  const key = el.dataset.key || '';
  tipEl.innerHTML = `<span>${esc(label)}</span>${key ? `<kbd>${esc(key)}</kbd>` : ''}`;
  const r = el.getBoundingClientRect();
  const half = tipEl.offsetWidth / 2;
  const x = Math.max(half + 8, Math.min(window.innerWidth - half - 8, r.left + r.width / 2));
  tipEl.style.left = Math.round(x) + 'px';
  tipEl.style.top = Math.round(Math.max(8, r.top - 36)) + 'px';
  tipEl.classList.add('on');
  tipTarget = el;
}
document.addEventListener('mouseover', e => {
  const el = e.target && e.target.closest ? e.target.closest('#playbar [data-tip]') : null;
  if (el === tipTarget) return;
  if (el) showKeyTip(el); else hideKeyTip();
});
document.addEventListener('mouseout', e => { if (tipTarget && !e.relatedTarget) hideKeyTip(); });
document.addEventListener('click', hideKeyTip, true);
window.addEventListener('blur', hideKeyTip);

/* ============ 路由与渲染 ============ */
const NAV_OF = { home: 'home', library: 'library', albums: 'albums', album: 'albums', artists: 'artists', artist: 'artists', genres: 'genres', genre: 'genres', folders: 'folders', favorites: 'favorites', playlists: 'playlists', playlist: 'playlists', recent: 'recent', search: 'search', settings: 'settings', musicset: 'musicset', srvset: 'srvset' };
const SCREENS = ['design-system', 'home', 'library', 'albums', 'album', 'artist', 'playlist', 'folders', 'search', 'settings', 'genres', 'genre', 'favorites', 'playlists', 'recent', 'musicset', 'srvset'];
const OVERLAYS = { palette: paletteHTML, queue: drawerHTML, player: immersiveHTML, login: loginHTML, modal: modalHTML };

function applyLocale(syncTray = false) {
  const locale = I18N.resolve(store.set.lang);
  I18N.setLocale(locale);
  document.documentElement.lang = locale;
  document.documentElement.dataset.locale = locale;
  document.title = T('app.title');
  if (syncTray && FN.hasTauri && FN.traySetLocale) {
    FN.traySetLocale(locale).catch(e => FN.reportErr('TRAY_LOCALE_ERR ' + (e && e.message || e)));
  }
  return locale;
}

/* 设置快照变化就防抖落盘（store.set / theme / accent 原来从不持久化） */
let settingsSnap = '', settingsTimer = 0, settingsPending = false;
function settingsSnapshot() {
  return {
    set: store.set,
    theme: store.theme,
    accent: store.accent,
    history: (store.search.history || []).slice(0, 12)
  };
}
function persistSettings(immediate = false) {
  const snap = JSON.stringify(settingsSnapshot());
  if (snap !== settingsSnap) {
    settingsSnap = snap;
    settingsPending = true;
  }
  if (!FN.hasTauri) { settingsPending = false; return; }
  if (!settingsPending && !immediate) return;
  clearTimeout(settingsTimer);
  if (immediate) {
    settingsPending = false;
    FN.saveSettings(JSON.parse(snap));
  } else {
    settingsTimer = setTimeout(() => {
      settingsPending = false;
      FN.saveSettings(JSON.parse(snap));
    }, 500);
  }
}
function flushSettings() {
  if (!FN.hasTauri || !settingsPending) return;
  clearTimeout(settingsTimer);
  settingsPending = false;
  try { FN.saveSettings(JSON.parse(settingsSnap)); } catch (e) { FN.reportErr('SETTINGS_FLUSH_ERR ' + (e && e.message || e)); }
}
async function restoreSettings() {
  const s = await FN.loadSettings();
  if (!s || typeof s !== 'object') { applyLocale(false); return; }
  if (s.set && typeof s.set === 'object') Object.assign(store.set, s.set);
  // 清理旧版本遗留的占位/已移除字段
  ['lrcTr', 'quality', 'trans', 'bitrate', 'cache', 'autoCache'].forEach(k => { delete store.set[k]; });
  if (s.theme) store.theme = s.theme;
  // 兼容旧设置：只存过 theme、没有 set.theme 的版本
  if (s.theme && !(s.set && s.set.theme)) store.set.theme = s.theme;
  if (s.accent) store.accent = s.accent;
  else if (s.set && s.set.accent) store.accent = s.set.accent;
  store.set.accent = store.accent;
  let migrated = false;
  const mapValue = (value, allowed, fallback, legacy) => {
    if (allowed.includes(value)) return value;
    if (legacy && Object.prototype.hasOwnProperty.call(legacy, value)) return legacy[value];
    return fallback;
  };
  const tab = mapValue(store.set.tab, ['appearance', 'playback', 'lyrics', 'library', 'about'], 'appearance', { '外观': 'appearance', '播放': 'playback', '歌词': 'lyrics', '音乐库': 'library', '关于': 'about' });
  const spectrum = mapValue(store.set.spectrum, ['bar', 'dots', 'wave', 'segments', 'background'], 'bar', { '常规': 'bar', '点阵': 'dots', '彩色波形': 'wave', '彩色分段': 'segments', '跟随背景': 'background' });
  const specColor = mapValue(store.set.specColor, ['theme', 'cover', 'mono'], 'theme', { '跟随主题色': 'theme', '跟随封面': 'cover', '单色': 'mono' });
  const eqPreset = mapValue(store.set.eqPreset, Object.keys(EQ_PRESETS).concat('custom'), 'pop', { '流行': 'pop', '摇滚': 'rock', '古典': 'classical', '人声': 'vocal', '低音增强': 'bass', '自定义': 'custom' });
  const lang = mapValue(store.set.lang, ['zh-CN', 'zh-TW', 'en-US', 'auto'], 'auto');
  if (store.set.tab !== tab || store.set.spectrum !== spectrum || store.set.specColor !== specColor || store.set.eqPreset !== eqPreset || store.set.lang !== lang) migrated = true;
  store.set.tab = tab; store.set.spectrum = spectrum; store.set.specColor = specColor; store.set.eqPreset = eqPreset; store.set.lang = lang;
  if (Array.isArray(s.history)) {
    store.search.history = s.history.filter(h => typeof h === 'string' && h.trim()).slice(0, 12);
  }
  settingsSnap = JSON.stringify(settingsSnapshot());
  settingsPending = false;
  applyLocale(false);
  if (migrated && FN.hasTauri) FN.saveSettings(JSON.parse(settingsSnap));
}

function render() {
  const libraryBlocked = FN.hasTauri && store.libraryStatus !== 'ready';
  const view = VIEWS[store.route] ? store.route : 'home';
  const locale = I18N.resolve(store.set.lang);
  if (I18N.locale !== locale) I18N.setLocale(locale);
  document.documentElement.lang = I18N.locale;
  document.documentElement.dataset.locale = I18N.locale;
  document.title = T('app.title');
  store.theme = resolvedTheme();
  document.documentElement.dataset.theme = store.theme;
  document.documentElement.dataset.accent = store.accent;
  document.documentElement.dataset.glass = store.set.glass ? 'on' : 'off';
  document.documentElement.dataset.anim = store.set.anim ? 'on' : 'off';
  $('#win').classList.toggle('bare', store.bare);
  renderTitlebar();
  $('#sidebar').innerHTML = sidebarHTML();
  try {
    const state = vstate[view];
    if (state) { state.gridActive = false; delete state.renderedTop; }
    $('#content').innerHTML = libraryBlocked
      ? `<div class="page"><p>${T(({ loading: 'state.loadingLibrary', unavailable: 'state.libraryUnavailable', 'signed-out': 'state.signedOut' })[store.libraryStatus] || 'state.loadingLibrary')}</p></div>`
      : VIEWS[view]();
    const page = $('#content .page');
    if (page && !libraryBlocked) {
      const st = vstate[view] ||= { top: 0 };
      page.dataset.vkey = view;
      const scrollEl = page.querySelector('.pbody:not(.sub)') || page;
      const wantTop = st.top;
      scrollEl.scrollTop = wantTop;
      scrollEl.classList.toggle('scrolled', scrollEl.scrollTop > 0);
      st.h = scrollEl.clientHeight;
      // 网格：实测行高并校正窗口；占位撑起后再按原位置落位（否则会被短页面夹住）
      syncGrid(st, page, wantTop);
    }
  } catch (e) {
    if (FN && FN.reportErr) FN.reportErr('RENDER_ERR view=' + view + ' ' + (e.message || e) + ' | ' + (e.stack || '').split('\n')[1]);
    $('#content').innerHTML = `<div class="page"><p>${T('state.renderFailed', { detail: esc(e.message || e) })}</p></div>`;
  }
  try {
    hideKeyTip();
    $('#playbar').innerHTML = libraryBlocked ? '' : playbarHTML();
  } catch (e) {
    if (FN && FN.reportErr) FN.reportErr('PLAYBAR_ERR ' + (e.message || e) + ' | ' + (e.stack || '').split('\n')[1]);
    $('#playbar').innerHTML = '';
  }
  document.querySelectorAll('#win > .overlay').forEach(n => n.remove());
  const ov = store.modal ? 'modal' : store.overlay;
  if (ov && OVERLAYS[ov]) {
    const box = document.createElement('div');
    box.className = 'overlay';
    box.innerHTML = OVERLAYS[ov]();
    $('#win').appendChild(box);
  }
  const win = $('#win');
  win.querySelector(':scope > .ctx')?.remove();
  if (store.ctx) {
    win.insertAdjacentHTML('beforeend', ctxHTML());
    positionContextMenu(win.lastElementChild, win);
  }
  document.querySelectorAll('#win > .toast, #win > .hintbar').forEach(n => n.remove());
  $('#win').insertAdjacentHTML('beforeend', toastHTML() + hintHTML());
  if (ov === 'palette') { const i = $('#palq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
  if (ov === 'modal') { const i = $('#win .modal input'); if (i) i.focus(); }
  if (store.route === 'search' && document.activeElement !== $('#q')) { const q = $('#q'); if (q && store.keepFocus) q.focus(); }
}
const rerender = () => { render(); persistSettings(); };

/* 系统配色变化：只在「跟随系统」时生效，手动暗色 / 亮色不被覆盖。 */
if (window.matchMedia) {
  try {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onScheme = () => {
      if (store.set.theme !== 'auto') return;
      store.theme = systemTheme();
      document.documentElement.dataset.theme = store.theme;
      rerender();
    };
    if (mq.addEventListener) mq.addEventListener('change', onScheme);
    else if (mq.addListener) mq.addListener(onScheme);
  } catch (e) { /* 环境不支持时忽略 */ }
}

/* ============ 行为 ============ */
let toastTimer = 0;
/* 提示条局部重绘：只换提示条节点，不整页 rerender（免得打断滚动与输入）。
   以前 toast() 只写 store.toast、不重绘 —— 提示条要等下一次 render 才出现，
   而「加入播放列表」「下一首播放」这类动作根本不重绘，于是等于没有反馈。 */
function paintToast() {
  const win = $('#win');
  if (!win) return;
  const old = win.querySelector(':scope > .toast');
  if (!store.toast) { if (old) old.remove(); return; }
  const html = toastHTML();
  if (old) old.outerHTML = html;
  else win.insertAdjacentHTML('beforeend', html);
}
function toast(msg, act, arg, actText) {
  const base = typeof msg === 'string' ? { key: msg } : (msg || {});
  store.toast = Object.assign({}, base, { act, arg, actTextKey: actText });
  paintToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { store.toast = null; paintToast(); }, 2600);
}
const go = (route, params = {}, nav) => { store.route = route; store.params = params; store.nav = nav || NAV_OF[route] || route; store.sel.clear(); if (route !== 'search') store.keepFocus = false; rerender(); };

function setQueue(ids, startId) {
  const list = ids.filter(id => songById(id));
  if (!list.length) return;
  const i = Math.max(0, list.indexOf(startId));
  store.past = list.slice(0, i);
  store.queue = list.slice(i + 1);
  startTrack(list[i]);
}
function touchRecent(id) {
  store.recent = [{ id, atTs: Date.now() }, ...store.recent.filter(r => r.id !== id)].slice(0, 60);
}
function startTrack(id, at = 0) {
  const song = songById(id);
  if (!song) return;
  store.now = id; store.pos = at; store.playing = true;
  if (FN.hasTauri) FN.playReal(song, at);
  touchRecent(id);
  loadLyricsFor(id);
  FN.updateMediaSession();
  FN.scheduleSave();
}
function play(id, at = 0) {
  if (!songById(id)) return;
  if (store.now && store.now !== id) store.past.push(store.now);
  store.queue = store.queue.filter(x => x !== id);
  startTrack(id, at);
}
/* 拉取歌词并更新沉浸页（失败静默，界面显示「暂无歌词」） */
let lyricToken = 0;
async function loadLyricsFor(id) {
  const s = songById(id);
  if (!s) return;
  const my = ++lyricToken;
  const L = await FN.loadLyrics(s.guid || s.id);
  if (my !== lyricToken) return;      // 期间又切歌了，丢弃
  store.lyrics = L;
  if (store.overlay === 'player') {
    const box = $('#win > .overlay');
    if (box) box.innerHTML = immersiveHTML();
  }
}

/* 详情数据加载（album / artist / playlist / genre） */
let detailToken = 0;
async function loadDetail(kind, guid) {
  if (!guid) return;
  const my = ++detailToken;
  const fn = { album: FN.albumDetail, artist: FN.artistDetail, playlist: FN.playlistDetail, genre: FN.genreDetail }[kind];
  if (!fn) return;
  const d = await fn(guid);
  if (my !== detailToken) return;
  if (!d) { toast({ key: 'toast.loadFailed' }); return; }
  store.details[kind + ':' + guid] = d;
  rerender();
}

/* 服务端搜索（输入停止 300ms 后触发） */
let searchToken = 0, searchTimer = 0;
function runSearch(q) {
  clearTimeout(searchTimer);
  const query = String(q || '').trim();
  if (!query) { store.searchResult = null; store.searchBusy = false; rerender(); return; }
  store.searchBusy = true;
  searchTimer = setTimeout(async () => {
    const my = ++searchToken;
    const r = await FN.search(query).catch(() => null);
    if (my !== searchToken) return;
    store.searchBusy = false;
    store.searchResult = r;
    // 搜索历史（去重，最新在前，最多 12 条）
    if (query && r) {
      const hist = store.search.history.filter(h => h !== query);
      store.search.history = [query].concat(hist).slice(0, 12);
    }
    // 搜索结果里的曲目也要进全局表，播放条与详情才能找到
    if (r) {
      FN.addSongs(r.tracks);
      for (const a of r.albums) if (!ALBUMS.find(x => x.id === a.id)) ALBUMS.push(a);
      for (const a of r.artists) if (!ARTISTS.find(x => x.id === a.id)) ARTISTS.push(a);
      for (const p of r.playlists) if (!store.playlists.find(x => x.id === p.id)) store.playlists.push(p);
    }
    rerender();
  }, 300);
}
function next(auto) {
  const current = store.now;
  if (auto && !store.playing) return;
  if (auto && store.mode === 'loop1') { startTrack(current); return; }
  store.queue = store.queue.filter(id => id !== current && songById(id));
  if (!store.queue.length && store.mode === 'loopall') {
    store.queue = store.past.filter(id => id !== current && songById(id));
    store.past = [];
    if (!store.queue.length) { startTrack(current); return; }
  }
  if (!store.queue.length) {
    if (auto) {
      store.playing = false;
      store.pos = 0;
      if (FN.hasTauri) FN.pauseReal();
      FN.updateMediaSession();
      FN.scheduleSave();
    }
    return;
  }
  const index = store.mode === 'shuffle' ? Math.floor(Math.random() * store.queue.length) : 0;
  const [id] = store.queue.splice(index, 1);
  if (current) store.past.push(current);
  startTrack(id);
  if (auto) store.resume = [[id, 0]].concat(store.resume.filter(r => r[0] !== id)).slice(0, 4);
}
function prev() {
  if (store.pos > 5 || !store.past.length) {
    store.pos = 0;
    if (FN.hasTauri) FN.seekReal(0);
    return;
  }
  const id = store.past.pop();
  if (store.now && store.now !== id) store.queue.unshift(store.now);
  startTrack(id);
}
const idsOf = spec => {
  if (!spec || spec === 'lib') return allSongs().map(s => s.id);
  const [k, v] = spec.split(':');
  // 真实数据：al:<albumGuid> / ar:<artistGuid> / pl:<playlistGuid>（走已加载的详情）
  // 详情按参数 guid 取（不是「最后一次打开的详情」）
  const detailIds = kind => { const d = store.details[kind + ':' + v]; return d && d.tracks ? d.tracks.map(t => t.id) : []; };
  if (k === 'al') return detailIds('album');
  if (k === 'ar') return detailIds('artist');
  if (k === 'plg') return detailIds('playlist');
  if (k === 'gen') return detailIds('genre');
  if (k === 'pl') { const p = store.playlists.find(x => x.id === v); return p ? p.songs.slice() : []; }
  if (k === 'artist') return allSongs().filter(s => s.a === v).map(s => s.id);
  if (k === 'genre') return [];
  if (k === 'folder') return allSongs().filter(s => s.a === v).map(s => s.id);
  // 当前文件夹目录下的曲目（folder-view 返回的真实曲目）
  if (k === 'foldercur') return ((store.folderTree && store.folderTree.tracks) || []).map(s => s.id);
  if (k === 'fav') return allSongs().filter(s => store.favs.has(s.id)).map(s => s.id);
  if (k === 'sel') return [...store.sel];
  if (k === 'cue') return allSongs().filter(s => s.cue).map(s => s.id);
  return [];
};
const ACT = {
  nav: a => {
    go(a);
    if (a === 'musicset' && FN.hasTauri && !store.libDirs) FN.authedDirs().then(list => { store.libDirs = list; rerender(); });
    // 文件夹页：首次进入时拉取音乐库根目录并展开第一个
    if (a === 'folders' && FN.hasTauri && !store.libRoots) ACT.folderroot();
  },
  openalbum: (a) => {
    // a 可能是服务端专辑 guid、mock id（a1）或专辑名；
    // 真实数据里这张专辑未必已经出现在专辑列表里 → 用 guid 直接开页并拉详情
    const al = ALBUMS.find(x => x.id === a) || ALBUMS.find(x => x.t === a);
    const id = al ? al.id : a;
    if (!id) { toast({ key: 'toast.albumNotFound' }); return rerender(); }
    go('album', { id });
    if (FN.hasTauri) loadDetail('album', id);
  },
  openartist: a => {
    // a 可能是歌手 guid 列表（多歌手曲目以第一位为准）或歌手名
    const ids = String(a || '').split(',').map(x => x.trim()).filter(Boolean);
    const first = ids[0] || '';
    const ar = ARTISTS.find(x => x.id === first) || ARTISTS.find(x => x.name === first);
    const id = ar ? ar.id : first;
    if (!id) { toast({ key: 'toast.artistNotFound' }); return rerender(); }
    go('artist', { name: ar ? ar.name : first, id });
    if (FN.hasTauri) loadDetail('artist', id);
    if (ids.length > 1) {
      toast(ar
        ? { tnKey: 'toast.multiArtistsOpened', count: ids.length, params: { artist: ar.name } }
        : { tnKey: 'toast.multiArtists', count: ids.length });
    }
  },
  openplaylist: a => {
    const p = store.playlists.find(x => x.id === a);
    if (!p) return;
    go('playlist', { id: p.id });
    if (FN.hasTauri) loadDetail('playlist', p.id);
  },
  overlay: a => { store.overlay = store.overlay === a ? null : a; store.ctx = null; rerender(); if (a === 'player') { loadLyricsFor(store.now); setTimeout(updateLyricHighlight, 60); startSpectrumLoop(); } },
  closeoverlay: () => { store.overlay = null; store.modal = null; rerender(); },
  scrim: () => { store.overlay = null; store.modal = null; store.ctx = null; rerender(); },
  playtoggle: () => {
    if (FN.hasTauri && store.libraryStatus !== 'ready') return;
    if (FN.hasTauri && store.playing) FN.pauseReal(true); else if (FN.hasTauri && songById(store.now)) FN.playReal(songById(store.now), store.pos);
    store.playing = !store.playing; FN.updateMediaSession(); FN.scheduleSave(); rerender();
  },
  play: a => { play(a); rerender(); },
  qplay: a => { play(a); rerender(); },
  playnext: a => {
    if (!songById(a)) return;
    if (a === store.now) { toast({ key: 'toast.trackPlaying' }); return rerender(); }
    store.queue = store.queue.filter(x => x !== a);
    store.queue.unshift(a);
    toast({ key: 'toast.setNext' });
    FN.scheduleSave();
    rerender();
  },
  next: () => { if (FN.hasTauri && store.libraryStatus !== 'ready') return; next(false); rerender(); },
  prev: () => { if (FN.hasTauri && store.libraryStatus !== 'ready') return; prev(); rerender(); },
  mode: a => {
    const order = a === 'shuffle' ? ['shuffle', 'seq'] : ['loopall', 'loop1', 'seq'];
    store.mode = order[(order.indexOf(store.mode) + 1) % order.length];
    toast({ key: 'toast.mode', params: { mode: modeLabel(store.mode) } }); FN.scheduleSave(); rerender();
  },
  mute: () => { store.mute = !store.mute; if (FN.hasTauri) FN.volumeReal(store.vol, store.mute); FN.scheduleSave(); rerender(); },
  eqtoggle: () => { store.set.eq = !store.set.eq; syncEq(); toast({ key: store.set.eq ? 'toast.eqOn' : 'toast.eqOff' }); rerender(); },
  seek: a => { store.pos = +a; store.playing = true; if (FN.hasTauri) FN.seekReal(a); FN.scheduleSave(); rerender(); },
  fav: a => {
    const on = store.favs.has(a);
    if (FN.hasTauri) {
      // 失败时 FN.favToggle 自己回滚并提示「收藏操作失败：…」，这里只补成功反馈
      FN.favToggle(a).then(ok => { if (ok) toast({ key: on ? 'toast.unfavTrack' : 'toast.favTrack' }); rerender(); });
      return;
    }
    on ? store.favs.delete(a) : store.favs.add(a);
    toast({ key: on ? 'toast.unfavTrack' : 'toast.favTrack' });
    rerender();
  },
  // 收藏整张专辑：服务端只有曲目级收藏，逐首收藏/取消这张专辑下的全部曲目
  favalbum: a => {
    const ids = idsOf('al:' + a);
    if (!ids.length) return toast({ key: 'toast.albumTracksNotLoaded' });
    if (!FN.hasTauri) {
      const allFav = ids.every(id => store.favs.has(id));
      ids.forEach(id => allFav ? store.favs.delete(id) : store.favs.add(id));
      toast(allFav ? { key: 'toast.albumUnfav' } : { key: 'toast.favCount', params: { count: I18N.number(ids.length) } });
      return rerender();
    }
    const allFav = ids.every(id => store.favs.has(id));
    const targets = allFav ? ids.filter(id => store.favs.has(id)) : ids.filter(id => !store.favs.has(id));
    if (!targets.length) return rerender();
    store.toast = { key: allFav ? 'toast.workingUnfavorite' : 'toast.workingFavorite' };
    rerender();
    const p = allFav ? FN.favToggleManyOff(targets) : FN.favToggleMany(targets);
    p.then(ok => {
      store.toast = null;
      toast(ok ? (allFav ? { key: 'toast.albumUnfav' } : { key: 'toast.favCount', params: { count: I18N.number(targets.length) } }) : { key: 'toast.opFailed' });
      rerender();
    }).catch(e => {
      store.toast = null;
      toast({ key: 'toast.opFailedDetail', params: { detail: errorDetail(e) } });
      rerender();
    });
  },
  resume: a => { const r = store.resume.find(x => x[0] === a); play(a, r ? r[1] : 0); rerender(); },
  playall: a => { const ids = idsOf(a); if (ids.length) { setQueue(ids, ids[0]); toast({ key: 'toast.playedCount', params: { count: I18N.number(ids.length) } }); rerender(); } else toast({ key: 'toast.noPlayable' }); },
  queueadd: a => { const ids = idsOf(a); store.queue = store.queue.concat(ids.filter(x => !store.queue.includes(x))); toast({ key: 'toast.queueAddedCount', params: { count: I18N.number(ids.length) } }); FN.scheduleSave(); rerender(); },
  queueaddsong: a => {
    if (!songById(a)) return;
    if (store.queue.includes(a)) { toast({ key: 'toast.alreadyInQueue' }); return rerender(); }
    store.queue = store.queue.concat(a);
    toast({ key: 'toast.queueAdded' });
    FN.scheduleSave();
    rerender();
  },
  qremove: a => { store.queue = store.queue.filter(x => x !== a); if (store.now === a) next(true); FN.scheduleSave(); rerender(); },
  qclear: () => { store.queue = []; store.past = []; toast({ key: 'toast.queueCleared' }); FN.scheduleSave(); rerender(); },
  qreorder: () => { store.qReorder = !store.qReorder; rerender(); },
  qmove: a => { const [id, d] = a.split(':'), i = store.queue.indexOf(id), j = i + (+d); if (i < 0 || j < 0 || j >= store.queue.length) return; [store.queue[i], store.queue[j]] = [store.queue[j], store.queue[i]]; FN.scheduleSave(); rerender(); },
  qsave: () => {
    if (!store.queue.length) return toast({ key: 'toast.queueEmpty' });
    const name = T('queue.savedName', { date: I18N.date(Date.now(), { year: 'numeric', month: 'numeric', day: 'numeric' }) });
    const ids = store.queue.slice();
    // 原型环境：只改内存
    if (!FN.hasTauri) {
      const id = 'p' + (store.playlists.length + 1);
      store.playlists.unshift({ id, t: name, n: ids.length, pal: PALS[hash(id) % PALS.length], d: T('playlist.descQueue'), songs: ids });
      toast({ key: 'toast.queueSaved' }); go('playlists');
      return;
    }
    // 服务端：先建歌单再加曲目（两步，任何一步失败都不写本地状态）
    store.toast = { key: 'toast.workingSave' };
    rerender();
    FN.playlistCreate(name).then(p => {
      if (!p) { store.toast = null; toast({ key: 'toast.saveFailed' }); return rerender(); }
      return FN.playlistAddTracks(p.id, ids).then(ok => {
        store.toast = null;
        if (!ok) { toast({ key: 'toast.saveFailed' }); return rerender(); }
        p.songs = ids; p.pal = PALS[hash(p.id) % PALS.length]; p.d = T('playlist.descQueue');
        store.playlists.unshift(p);
        toast({ key: 'toast.queueSaved' });
        go('playlists');
        rerender();
      });
    }).catch(e => {
      store.toast = null;
      toast({ key: 'toast.saveFailedDetail', params: { detail: errorDetail(e) } });
      rerender();
    });
  },
  roam: () => { const ids = allSongs().map(s => s.id).sort(() => Math.random() - .5).slice(0, 30); setQueue(ids, ids[0]); toast({ key: 'toast.roamDone' }); rerender(); },
  // 「更多」菜单：贴着被点的那个按钮弹出（记录按钮相对窗口的坐标，菜单渲染出来后再按实际宽度右对齐）
  more: (a, ev) => {
    const s = songById(a);
    const win = $('#win');
    const btn = ev && ev.target && ev.target.closest ? ev.target.closest('[data-act="more"]') : null;
    let anchor = null;
    if (btn && win) {
      const r = btn.getBoundingClientRect(), w = win.getBoundingClientRect();
      anchor = { x: r.right - w.left - win.clientLeft, y: r.bottom - w.top - win.clientTop + 4 };
    }
    store.ctx = { kind: s ? 'song' : 'album', song: s ? a : null, id: a, x: anchor ? anchor.x : 760, y: anchor ? anchor.y : 220, anchor };
    rerender();
  },
  info: a => {
    const s = songById(a), al = ALBUMS.find(x => x.id === a);
    // 歌曲信息只写真实字段（文件名 / 路径 / 采样率…），没有的就不写，不编造 /nas/music/xxx.flac
    if (s) store.modal = { type: 'info', titleKey: 'modal.title.songInfo', rows: FN.trackInfoRows(s) };
    else if (al) store.modal = { type: 'info', titleKey: 'modal.title.albumInfo', rows: [['info.album', al.t], ['info.artist', al.a], ['info.year', al.y], ['info.tracks', al.n], ['info.format', al.fmt], ['info.quality', al.q]] };
    else return;
    rerender();
  },
  // 复制文件名：写系统剪贴板，不是弹一句「已复制」就完事
  copyfile: a => {
    const s = songById(a);
    if (!s) return;
    const name = FN.fileNameOf(s);
    if (!name) { toast({ key: 'toast.copyNoName' }); return rerender(); }
    FN.copyText(name).then(ok => {
      toast(ok ? { key: 'toast.copiedFilename', params: { name } } : { key: 'toast.copyFailed' });
      rerender();
    });
  },
  toast: a => {
    if (String(a).startsWith('raw:')) toast({ text: String(a).slice(4) });
    else toast({ key: a });
    rerender();
  },
  theme: () => { const t = store.theme === 'dark' ? 'light' : 'dark'; store.set.theme = t; store.theme = t; rerender(); },
  accent: () => { const k = ACCENTS.map(a => a[0]), i = k.indexOf(store.accent); store.accent = k[(i + 1) % k.length]; store.set.accent = store.accent; rerender(); },
  setaccent: a => { store.accent = a; store.set.accent = a; rerender(); },
  settheme: a => {
    const legacy = { '暗色': 'dark', '亮色': 'light', '跟随系统': 'auto' };
    const value = legacy[a] || a;
    store.set.theme = ['dark', 'light', 'auto'].includes(value) ? value : 'dark';
    store.theme = resolvedTheme();
    rerender();
  },
  setlang: a => {
    store.set.lang = ['zh-CN', 'zh-TW', 'en-US', 'auto'].includes(a) ? a : 'auto';
    applyLocale(true);
    persistSettings(true);
    rerender();
  },
  toggle: a => {
    store.set[a] = !store.set[a];
    if (a === 'eq' || a === 'loudness') syncEq();
    rerender();
  },
  setopt: a => {
    const [k, v] = a.split(':');
    store.set[k] = v;
    rerender();
  },
  settab: a => { store.set.tab = a; rerender(); },
  eqpreset: a => { store.set.eqPreset = a; store.set.eqBands = EQ_PRESETS[a].slice(); store.set.eq = true; syncEq(); rerender(); },
  eqreset: () => { store.set.eqBands = EQ_BANDS.slice(); store.set.eqPreset = 'custom'; syncEq(); rerender(); },
  lrcstep: a => { store.set.lrcOffset = Math.round(Math.max(-10, Math.min(10, store.set.lrcOffset + (+a) * 0.1)) * 10) / 10; rerender(); },
  lrcsize: a => { store.set.lrcSize = Math.max(13, Math.min(32, store.set.lrcSize + (+a))); rerender(); },
  lrcreset: () => { store.set.lrcOffset = 0; store.set.lrcSize = 19; toast({ key: 'toast.lyricsReset' }); rerender(); },
  artisttab: a => { store.params.tab = a; rerender(); },
  favtab: a => { store.params.tab = a; rerender(); },
  libchip: a => { store.lib.chip = a; rerender(); },
  libsort: () => { const o = ['default', 'title', 'artist', 'dur']; store.lib.sort = o[(o.indexOf(store.lib.sort) + 1) % o.length]; rerender(); },
  sort: () => { store.lib.sort = ['default', 'title', 'artist', 'dur'][(['default', 'title', 'artist', 'dur'].indexOf(store.lib.sort) + 1) % 4]; rerender(); },
  albumchip: a => { store.albums.chip = a; rerender(); },
  albumsort: a => { store.albums.sort = a; rerender(); },
  albumview: a => { store.albums.view = a; rerender(); },
  artistsort: a => { store.artists.sort = a; rerender(); },
  genre: a => { store.genre = a; go('genre', {}, 'genres'); if (FN.hasTauri) loadDetail('genre', a); },
  // 文件夹页：按服务端 folder-view 的绝对路径浏览
  // 打开目录时把这一层也存进树缓存 —— 祖先链留在左树上，不再被压塌
  folderopen: a => {
    if (!FN.hasTauri) return toast({ key: 'toast.folderDesktopOnly' });
    store.folderPath = a;
    store.folderTree = null;
    expandAncestors(a);
    rerender();
    FN.folderView(a).then(t => {
      store.folderTree = t;
      if (t && t.tracks) FN.addSongs(t.tracks);
      if (t) { folderNodeCache(a, t); store.folderExpanded.add(a); }
      rerender();
    });
  },
  // 只展开/收起某个目录，不改变当前浏览的目录
  folderexp: a => {
    if (!FN.hasTauri) return toast({ key: 'toast.folderDesktopOnly' });
    if (store.folderExpanded.has(a)) { store.folderExpanded.delete(a); return rerender(); }
    store.folderExpanded.add(a);
    rerender();
    if (store.folderNodes[a]) return;          // 已经拉过这层了
    FN.folderView(a).then(t => {
      if (!t) { store.folderExpanded.delete(a); return rerender(); }
      folderNodeCache(a, t);
      rerender();
    });
  },
  folderup: () => {
    const parent = folderParent(store.folderPath || '');
    if (!parent) return;
    ACT.folderopen(parent);
  },
  folderroot: () => {
    if (!FN.hasTauri) return toast({ key: 'toast.folderDesktopOnly' });
    FN.libraryRoots().then(list => {
      store.libRoots = list;
      if (list.length) ACT.folderopen(list[0].path);
      else { store.folderTree = null; store.folderPath = ''; rerender(); }
    });
  },
  recentchip: a => { store.recentChip = a; rerender(); },
  clearrecent: () => {
    if (!store.recent.length) return toast({ key: 'toast.recentCleared' });
    if (!FN.hasTauri) { store.recent = []; toast({ key: 'toast.recentCleared' }); return rerender(); }
    // 服务端只有「按 guid 删除播放历史」，没有「清空全部」端点 → 逐条删除当前列表
    const ids = store.recent.map(r => r.id).filter(Boolean);
    store.toast = { key: 'toast.workingClear' };
    rerender();
    FN.clearPlayHistory(ids).then(ok => {
      store.toast = null;
      if (ok) { store.recent = []; toast({ key: 'toast.recentCleared' }); }
      else toast({ key: 'toast.clearFailed' });
      rerender();
    }).catch(e => {
      store.toast = null;
      toast({ key: 'toast.clearFailedDetail', params: { detail: errorDetail(e) } });
      rerender();
    });
  },
  searchtab: a => { store.search.tab = a; rerender(); },
  searchq: a => { store.search.q = a; store.keepFocus = true; go('search', {}, 'search'); runSearch(a); },
  // 搜索框一键清空：清词 + 清上一次的结果 + 作废在途的搜索，焦点留在输入框
  searchclear: (a, ev) => {
    if (ev && ev.preventDefault) ev.preventDefault();   // 别让 <label> 的默认行为再触发一次
    store.search.q = '';
    ++searchToken;                    // 在途的搜索请求回来时会被丢弃
    runSearch('');                    // 内部会清掉 searchResult 并重绘
    const q = $('#q');
    if (q) { q.value = ''; q.focus(); q.setSelectionRange(0, 0); }
  },
  clearhist: () => { store.search.history = []; toast({ key: 'toast.historyCleared' }); rerender(); },
  ms: () => { store.ms = !store.ms; store.sel.clear(); rerender(); },
  sel: a => { store.sel.has(a) ? store.sel.delete(a) : store.sel.add(a); rerender(); },
  msplay: () => { const ids = [...store.sel]; if (!ids.length) return toast({ key: 'toast.selectSongsFirst' }); setQueue(ids, ids[0]); toast({ key: 'toast.playedCount', params: { count: I18N.number(ids.length) } }); rerender(); },
  msqueue: () => { store.queue = store.queue.concat([...store.sel].filter(x => !store.queue.includes(x))); toast({ key: 'toast.queueAddedCount', params: { count: I18N.number(store.sel.size) } }); store.ms = false; store.sel.clear(); rerender(); },
  msfav: () => {
    const ids = [...store.sel];
    if (!ids.length) return toast({ key: 'toast.selectSongsFirst' });
    if (!FN.hasTauri) { ids.forEach(id => store.favs.add(id)); toast({ key: 'toast.favCount', params: { count: I18N.number(ids.length) } }); store.ms = false; store.sel.clear(); return rerender(); }
    // 服务端没有批量收藏端点 → 逐首收藏（服务端 favorite-track/create 只接受单数 trackGUID）
    store.toast = { key: 'toast.workingFavorite' };
    rerender();
    FN.favToggleMany(ids, true).then(ok => {
      store.toast = null;
      toast(ok ? { key: 'toast.favCount', params: { count: I18N.number(ids.length) } } : { key: 'toast.favPartialFailed' });
      store.ms = false; store.sel.clear();
      rerender();
    }).catch(e => {
      store.toast = null;
      toast({ key: 'toast.favFailedDetail', params: { detail: errorDetail(e) } });
      rerender();
    });
  },
  mspl: () => { store.modal = { type: 'addpl', titleKey: 'modal.title.addToPlaylist', target: [...store.sel] }; rerender(); },
  newpl: () => { store.modal = { type: 'newpl', titleKey: 'modal.title.newPlaylist', name: '' }; rerender(); },
  renamepl: a => { const p = store.playlists.find(x => x.id === a); if (p) { store.modal = { type: 'renamepl', titleKey: 'modal.title.renamePlaylist', id: a, name: p.t }; rerender(); } },
  delpl: a => { const p = store.playlists.find(x => x.id === a); if (!p) return; store.modal = { type: 'confirm', titleKey: 'modal.title.deletePlaylist', textKey: 'modal.confirm.deletePlaylist', textParams: { name: p.t }, okKey: 'modal.deleteOk', danger: true, onok: 'delpl-do', arg: a }; rerender(); },
  'delpl-do': a => {
    const p = store.playlists.find(x => x.id === a);
    if (!p) { store.modal = null; return rerender(); }
    if (!FN.hasTauri) { store.playlists = store.playlists.filter(x => x.id !== a); toast({ key: 'toast.playlistDeleted' }); store.modal = null; return rerender(); }
    FN.playlistDelete(a).then(ok => {
      if (ok) { store.playlists = store.playlists.filter(x => x.id !== a); toast({ key: 'toast.playlistDeleted' }); }
      else toast({ key: 'toast.deleteFailed' });
      store.modal = null; rerender();
    }).catch(e => { toast({ key: 'toast.deleteFailedDetail', params: { detail: errorDetail(e) } }); store.modal = null; rerender(); });
  },
  addpl: a => { store.modal = { type: 'addpl', titleKey: 'modal.title.addToPlaylist', target: idsOf(a) }; rerender(); },
  addplsong: a => { store.modal = { type: 'addpl', titleKey: 'modal.title.addToPlaylist', target: [a] }; rerender(); },
  addplto: a => {
    const p = store.playlists.find(x => x.id === a), ids = store.modal.target || [];
    if (!p || !ids.length) { store.modal = null; return rerender(); }
    if (!FN.hasTauri) { // 原型环境：本地内存
      p.songs = p.songs.concat(ids.filter(x => !p.songs.includes(x))); p.n = p.songs.length;
      toast({ key: 'toast.addedToPlaylist', params: { name: p.t } }); store.modal = null; store.ms = false; store.sel.clear(); return rerender();
    }
    // 服务端写：失败则不改动本地状态（不回滚，因为先不改）
    store.toast = { key: 'toast.workingAdd' }; rerender();
    FN.playlistAddTracks(p.id, ids).then(ok => {
      store.toast = null;
      if (ok) {
        p.songs = p.songs.concat(ids.filter(x => !p.songs.includes(x)));
        p.n = p.songs.length;
        toast({ key: 'toast.addedToPlaylist', params: { name: p.t } });
      } else {
        toast({ key: 'toast.addToPlaylistFailed' });
      }
      store.modal = null; store.ms = false; store.sel.clear(); rerender();
    }).catch(e => {
      store.toast = null;
      toast({ key: 'toast.addToPlaylistFailedDetail', params: { detail: errorDetail(e) } });
      store.modal = null; rerender();
    });
  },
  libdirs: () => {
    if (!FN.hasTauri) return toast({ key: 'toast.desktopOnly' });
    FN.authedDirs().then(list => { store.libDirs = list; store.libDirCur = ''; store.libDirSubs = []; rerender(); });
  },
  libdirsub: a => {
    if (!FN.hasTauri) return toast({ key: 'toast.desktopOnly' });
    FN.authedDirSubs(a).then(list => { store.libDirCur = a; store.libDirSubs = list; rerender(); });
  },
  libdirback: () => { store.libDirCur = ''; store.libDirSubs = []; rerender(); },
  addfolder: () => { store.modal = { type: 'addfolder', titleKey: 'modal.title.addFolder' }; rerender(); },
  // 移除文件夹：服务端 folder-view 的目录来自 shared-library（授权音乐库），
  // 不是客户端可增删的列表 —— 所以这里的「移除」只退出当前目录，不动服务端。
  rmfolder: a => { store.modal = { type: 'confirm', titleKey: 'modal.title.removeFolder', textKey: 'modal.confirm.removeFolder', textParams: { name: a }, okKey: 'modal.removeOk', onok: 'rmfolder', arg: a }; rerender(); },
  reconnect: () => {
    if (!FN.hasTauri) { store.online = true; store.connState = 'connected'; toast({ key: 'toast.reconnected' }); return rerender(); }
    if (store.libraryStatus === 'loading') return;
    const request = FN.loadLibrary({ preservePlayback: true });
    rerender();
    request.then(n => toast({ key: 'toast.reconnectedLoaded', params: { count: I18N.number(n) } }), () => {}).finally(rerender);
  },
  login: () => { store.overlay = 'login'; rerender(); },
  logout: () => {
    const doLogin = () => { store.overlay = 'login'; rerender(); };
    if (!FN.hasTauri) { toast({ key: 'toast.loggedOut' }); return doLogin(); }
    FN.logout().then(() => { toast({ key: 'toast.loggedOut' }); location.reload(); }).catch(doLogin);
  },
  loginsubmit: () => {
    const l = store.login;
    if (!FN.hasTauri) { // 原型环境：维持 mock 行为
      if (!l.user.trim()) return toast({ key: 'error.auth.usernameRequired' });
      if (!l.pass) return toast({ key: 'error.auth.passwordRequired' });
      const address = FN.parseAddress(l.addr);
      if (!address.ok) return toast({ key: address.code, params: address.params });
      FN.setServer({ base: address.base, server_name: 'Demo-NAS' });
      store.connState = 'connected'; store.online = true; store.overlay = null;
      toast({ key: 'toast.loginSuccess', params: { user: l.user } });
      rerender(); return;
    }
    if (!l.addr.trim()) return toast({ key: 'error.address.required' });
    if (!l.user.trim()) return toast({ key: 'error.auth.usernameRequired' });
    if (!l.pass) return toast({ key: 'error.auth.passwordRequired' });
    store.loginBusy = true; rerender();
    FN.login(l.addr, l.user, l.pass).then(r => {
      store.loginBusy = false;
      store.connState = 'connected'; store.online = true; store.overlay = null;
      store.login.user = (r.user && r.user.name) || l.user;
      FN.setServer(r);
      toast({ key: 'toast.loginSuccess', params: { user: store.login.user } });
      const request = FN.loadLibrary();
      rerender();
      return request.then(n => toast({ key: 'toast.loadedTracks', params: { count: I18N.number(n) } }), () => {}).finally(rerender);
    }).catch(e => {
      store.loginBusy = false;
      const text = I18N.errorText(e);
      toast(text ? { error: e } : { key: 'toast.loginFailed' });
      rerender();
    });
  },
  restore: a => {
    // 已废弃：启动直接恢复上次位置（暂停态），不再询问
    store.overlay = null; rerender();
  },
  usermenu: () => { store.ctx = store.ctx?.kind === 'user' ? null : { kind: 'user' }; rerender(); },
  srv: () => { go('srvset'); },
  shortcuts: () => { store.modal = { type: 'shortcuts', titleKey: 'modal.title.shortcuts' }; rerender(); },
  hintclose: () => { store.hint = null; rerender(); },
  closemodal: () => { store.modal = null; rerender(); },
  modalok: () => {
    const m = store.modal; if (!m) return;
    const val = (k) => { const i = document.querySelector(`[data-modal="${k}"]`); return i ? i.value.trim() : ''; };
    if (m.type === 'newpl') {
      const name = val('name');
      if (!name) return toast({ key: 'toast.playlistNameRequired' });
      if (!FN.hasTauri) { const id = 'p' + (store.playlists.length + 1); store.playlists.unshift({ id, t: name, n: 0, pal: PALS[hash(id) % PALS.length], d: T('playlist.descLocal'), songs: [] }); toast({ key: 'toast.playlistCreated' }); store.modal = null; go('playlists'); return; }
      FN.playlistCreate(name).then(p => {
        if (!p) return toast({ key: 'toast.createFailed' });
        p.songs = []; p.pal = PALS[hash(p.id) % PALS.length]; p.d = T('playlist.descNas');
        store.playlists.unshift(p);
        toast({ key: 'toast.playlistCreated' });
        store.modal = null; go('playlists');
      }).catch(e => { toast({ key: 'toast.createFailedDetail', params: { detail: errorDetail(e) } }); rerender(); });
      return;
    }
    if (m.type === 'renamepl') {
      const p = store.playlists.find(x => x.id === m.id);
      const name = val('name');
      if (!p || !name) { store.modal = null; return rerender(); }
      if (!FN.hasTauri) { p.t = name; store.modal = null; toast({ key: 'toast.renamed' }); return rerender(); }
      const old = p.t;
      FN.playlistEdit(p.id, { name }).then(ok => {
        if (ok) { p.t = name; toast({ key: 'toast.renamed' }); }
        else { p.t = old; toast({ key: 'toast.renameFailed' }); }
        store.modal = null; rerender();
      }).catch(e => { p.t = old; toast({ key: 'toast.renameFailedDetail', params: { detail: errorDetail(e) } }); store.modal = null; rerender(); });
      return;
    }
    if (m.type === 'addfolder') {
      const p = val('path');
      if (!p) return toast({ key: 'toast.pathRequired' });
      if (!FN.hasTauri) { store.modal = null; toast({ key: 'toast.folderDesktopOnly' }); return rerender(); }
      // 服务端不接受客户端登记新目录；这里的「添加」= 打开该目录（服务端认可才进得去）
      store.modal = null;
      ACT.folderopen(p);
      return;
    }
    if (m.type === 'confirm') { const fn = ACT[m.onok]; store.modal = null; if (fn) { fn(m.arg); } return; }
    store.modal = null; rerender();
  },
  rerender: () => rerender(),
  // 检查更新：真实查 GitHub Releases（Rust 侧比较版本）
  updatecheck: () => {
    if (store.update.state === 'checking') return;
    store.update = { state: 'checking' };
    rerender();
    FN.checkUpdate().then(info => {
      if (!info) {
        store.update = { state: 'error', error: I18N.error('error.update.unavailable') };
        rerender();
        return;
      }
      store.update = {
        state: 'ok',
        current: info.current,
        latest: info.latest,
        url: info.url,
        notes: info.notes || '',
        hasUpdate: !!info.has_update
      };
      toast(info.has_update ? { key: 'toast.updateFound', params: { version: info.latest } } : { key: 'toast.updateLatest', params: { version: info.current } });
      rerender();
    });
  },
  // 打开下载页（浏览器）。只允许本仓库发布页 —— Rust 侧再校验一次。
  updateopen: () => {
    const u = store.update;
    if (u.state !== 'ok' || !u.url) return;
    FN.openReleasePage(u.url).then(ok => {
      toast(ok ? { key: 'toast.downloadOpened' } : { key: 'toast.downloadOpenFailed', params: { url: u.url } });
      rerender();
    });
  },
  win: a => {
    if (window.__winCtl) { window.__winCtl(a); return; }
    if (a === 'close') { store.modal = { type: 'confirm', titleKey: 'modal.exitTitle', textKey: 'modal.exitText', okKey: 'modal.exitOk', onok: 'quit' }; rerender(); }
    else if (a === 'max') { store.max = !store.max; rerender(); }
    else toast({ key: 'toast.minimizedToTray' });
  },
  quit: () => { store.toast = null; store.hint = { key: 'toast.quitDemo', act: 'hintclose', arg: '', actTextKey: 'common.gotIt' }; rerender(); }
};
ACT['open-album'] = ACT.openalbum;
ACT['open-artist'] = ACT.openartist;
ACT['open-playlist'] = ACT.openplaylist;

function dispatch(act, arg, ev) {
  const fn = ACT[act];
  if (!fn) return false;
  fn(arg || '', ev);
  return true;
}

/* ============ 事件 ============ */
const SHOT = /[?&]shot=1/.test(location.search);
document.documentElement.classList.toggle('shot', SHOT);

document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (!t) { if (store.ctx && !e.target.closest('.ctx')) { store.ctx = null; rerender(); } return; }
  if (t.dataset.act === 'scrim' && e.target.closest('[data-stop]')) return;
  e.stopPropagation();
  if (t.dataset.act === 'scrim') { dispatch('scrim'); return; }
  if (store.ctx && t.dataset.act !== 'usermenu') {
    store.ctx = null;
    $('#win > .ctx')?.remove();
  }
  dispatch(t.dataset.act, t.dataset.arg, e);
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { store.search.q = t.value; store.keepFocus = true; if (store.route !== 'search') { store.route = 'search'; store.nav = 'search'; } runSearch(t.value); rerender(); }
  else if (t.id === 'palq') { store.pal.q = t.value; store.pal.sel = 0; rerender(); }
  else if (t.dataset.login) { store.login[t.dataset.login] = t.value; }
  else if (t.dataset.modal) { store.modal[t.dataset.modal] = t.value; }
});

document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'f') {
    e.preventDefault();
    if (store.modal || store.overlay === 'login') return;
    if (store.route !== 'search' || store.overlay || store.ctx) {
      store.overlay = null;
      store.ctx = null;
      go('search', {}, 'search');
    }
    store.keepFocus = true;
    const q = $('#q');
    if (q) { q.focus({ preventScroll: true }); const n = q.value.length; q.setSelectionRange(n, n); }
    return;
  }
  const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (e.key === 'Escape') {
    if (store.modal) store.modal = null;
    else if (store.ctx) store.ctx = null;
    else if (store.overlay) store.overlay = null;
    else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    rerender(); return;
  }
  if (e.target.id === 'palq') {
    const items = [...document.querySelectorAll('#win .pal .it')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); store.pal.sel = Math.max(0, Math.min(items.length - 1, store.pal.sel + (e.key === 'ArrowDown' ? 1 : -1))); rerender(); }
    else if (e.key === 'Enter' && items[store.pal.sel]) { e.preventDefault(); items[store.pal.sel].click(); }
    return;
  }
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); store.overlay = store.overlay === 'palette' ? null : 'palette'; store.pal = { q: '', sel: 0 }; rerender(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'p') { e.preventDefault(); store.overlay = store.overlay === 'queue' ? null : 'queue'; rerender(); }
  else if ((e.ctrlKey || e.metaKey) && k === ',') { e.preventDefault(); go('settings'); }
  else if (e.key === ' ') { e.preventDefault(); dispatch('playtoggle'); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); dispatch('next'); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); dispatch('prev'); }
  else if (k === 'l') dispatch('overlay', 'player');
  else if (k === 'm') dispatch('mute');
  else if (k === 'f') dispatch('fav', store.now);
});

/* ============ 应用模式（Tauri 窗口内） ============ */
if (window.__TAURI__ && window.__TAURI__.core) {
  document.documentElement.classList.add('app');
  window.__winCtl = async a => {
    const w = window.__TAURI__.window.getCurrentWindow();
    if (a === 'min') await w.minimize();
    else if (a === 'max') await w.toggleMaximize();
    // close 由 Rust 侧拦截（CloseRequested）并回放 fntune:close，走同一条握手
    else if (a === 'close') await w.close();
  };
  /* 关窗握手：Rust 拦住关闭请求后发事件；前端落盘播放状态、清理转码任务，再让 Rust 退出。
     超时由 Rust 侧放行并记日志（CLOSE_TIMEOUT）。 */
  window.__TAURI__.event.listen('fntune:close', async () => {
    try { await FN.savePlayback(); } catch (e) { FN.reportErr('CLOSE_SAVE_ERR ' + (e && e.message || e)); }
    try { await FN.pauseReal(); } catch (e) { FN.reportErr('CLOSE_QUIT_ERR ' + (e && e.message || e)); }
    try { await window.__TAURI__.core.invoke('app_exit'); } catch (e) { FN.reportErr('CLOSE_EXIT_ERR ' + (e && e.message || e)); }
  });
} else { window.__winCtl = () => {}; }

/* 拖动：进度条 / 音量 / 均衡器 */
document.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  const bar = e.target.closest('[data-seek]');
  if (bar) {
    e.preventDefault();
    const { left, width } = bar.getBoundingClientRect();
    if (!width) return;
    const isVolume = bar.dataset.seek === 'vol';
    const apply = ev => {
      const p = Math.max(0, Math.min(1, (ev.clientX - left) / width));
      if (isVolume) {
        store.vol = Math.round(p * 100);
        store.mute = false;
        const icon = bar.parentElement.querySelector('[data-act="mute"]');
        icon.innerHTML = ic(store.vol ? 'volume' : 'mute', 18);
        if (FN.hasTauri) FN.volumeReal(store.vol, false);
        // 悬停气泡跟着手柄走，拖动时同步读数
        const tip = bar.querySelector('.vtip');
        if (tip) { tip.textContent = store.vol; tip.style.left = `${store.vol}%`; }
      } else {
        const s = songById(store.now);
        if (!s || !s.d) return;
        store.pos = Math.round(p * s.d);
        if (FN.hasTauri) FN.seekReal(store.pos);
        document.querySelectorAll('[data-live="pos"]').forEach(n => { n.textContent = mmss(store.pos); });
      }
      bar.querySelector('i').style.width = `${p * 100}%`;
      bar.querySelector('b').style.left = `${p * 100}%`;
      FN.scheduleSave();
    };
    const up = () => {
      document.removeEventListener('mousemove', apply);
      document.removeEventListener('mouseup', up);
      window.removeEventListener('blur', up);
    };
    apply(e);
    document.addEventListener('mousemove', apply);
    document.addEventListener('mouseup', up);
    window.addEventListener('blur', up);
    return;
  }
  const eq = e.target.closest('[data-eq]');
  if (eq) {
    e.preventDefault();
    const i = +eq.dataset.eq, tr = eq.querySelector('.tr');
    const apply = ev => { const r = tr.getBoundingClientRect(), p = Math.max(0, Math.min(1, (r.bottom - ev.clientY) / r.height)); store.set.eqBands[i] = Math.round((p * 2 - 1) * 12); store.set.eqPreset = 'custom'; store.set.eq = true; syncEq(); rerender(); };
    const up = () => { document.removeEventListener('mousemove', apply); document.removeEventListener('mouseup', up); };
    apply(e); document.addEventListener('mousemove', apply); document.addEventListener('mouseup', up);
    return;
  }
});

document.addEventListener('contextmenu', e => {
  e.preventDefault();
  const row = e.target.closest('[data-song]'), cell = e.target.closest('[data-act="open-album"]'), art = e.target.closest('[data-act="open-artist"]'), pl = e.target.closest('[data-act="open-playlist"]');
  const win = $('#win').getBoundingClientRect();
  let c = null;
  if (row) c = { kind: 'song', song: row.dataset.song, id: row.dataset.song };
  else if (cell) c = { kind: 'album', id: cell.dataset.arg };
  else if (art) c = { kind: 'artist', id: art.dataset.arg };
  else if (pl) c = { kind: 'playlist', id: pl.dataset.arg };
  else c = { kind: 'page' };
  c.x = Math.min(e.clientX - win.left, 1440 - 244);
  c.y = Math.min(e.clientY - win.top, 900 - 300);
  store.ctx = c; rerender();
});

/* 进度显示的唯一出口：数字与进度条永远用同一个 store.pos 绘制，避免两者发散
   （曾经的形态：数字停在真实位置，进度条却留在 0，看起来像「暂停后进度归零」）。 */
function paintPos() {
  const s = songById(store.now), dur = s && s.d ? s.d : 0;
  const p = dur ? Math.max(0, Math.min(100, store.pos / dur * 100)) : 0;
  document.querySelectorAll('[data-live="pos"]').forEach(n => { n.textContent = mmss(store.pos); });
  document.querySelectorAll('[data-seek="pos"]').forEach(bar => {
    const i = bar.querySelector('i'), b = bar.querySelector('b');
    if (i) i.style.width = p + '%';
    if (b) b.style.left = p + '%';
  });
}
/* 播放时钟：只更新数字与进度，不整页重绘 */
let mediaTick = 0;
setInterval(() => {
  if (!store.playing) return;
  const s = songById(store.now); if (!s || !s.d) return;
  // 真实播放：以 audio.currentTime 为准；mock 时钟兜底
  if (FN.hasTauri) {
    const t = FN.tickReal();
    // 加载/拖动/拆流期间 currentTime 会瞬时读到 0，别用它把已知位置冲掉
    if (t != null && (t > 0 || store.pos === 0)) store.pos = t;
    // 系统媒体面板的进度不会自己走：每 2 秒同步一次时间轴（切歌/暂停已有即时上报）
    if (++mediaTick % 2 === 0) FN.updateMediaSession();
  } else store.pos += 1;
  // 真实播放由 audio 的 ended 事件推进；这里只兜底 mock 时钟（P1-7）
  if (!FN.hasTauri && store.pos >= s.d) { next(true); rerender(); return; }
  paintPos();
  if (store.overlay === 'player') updateLyricHighlight();
}, 1000);
/* 歌词高亮滚动：只改 class，不重建 DOM（否则丢失滚动位置） */
function updateLyricHighlight() {
  const box = $('#win [data-lyrics]');
  if (!box) return;
  const st = store.set;
  const rows = store.lyrics && store.lyrics.main && store.lyrics.main.length ? store.lyrics.main : LYRICS;
  const pos = store.pos + st.lrcOffset;
  let cur = -1; rows.forEach((l, i) => { if (pos >= l[0]) cur = i; });
  if (cur === store.lrcIdx) return;
  store.lrcIdx = cur;
  const ps = box.querySelectorAll('p');
  ps.forEach((p, i) => {
    p.classList.toggle('cur', i === cur);
    p.classList.toggle('near', Math.abs(i - cur) === 1);
  });
  const el = ps[cur];
  if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
/* 播放位置定期落盘（10s 一次；切换/暂停时另有立即保存） */
setInterval(() => { if (store.playing) FN.scheduleSave(); }, 10000);
/* 启动后检查一次更新（延后 8s，别和曲库加载抢网络）。
   GitHub 未登录 API 限额是 60 次/小时/IP，所以一天最多查一次：
   检查时间记在 settings.json 的 updateCheckedAt 里。 */
const UPDATE_CHECK_INTERVAL = 24 * 60 * 60 * 1000;
/* 纯函数：该不该检查（便于单测） */
function updateDue(lastCheckedAt, now) {
  const last = +lastCheckedAt || 0;
  return !(last && now - last < UPDATE_CHECK_INTERVAL);
}
function maybeCheckUpdateOnStartup() {
  if (!FN.hasTauri) return false;
  const now = Date.now();
  if (!updateDue(store.set.updateCheckedAt, now)) return false;
  store.set.updateCheckedAt = now;
  persistSettings();
  setTimeout(() => {
    FN.checkUpdate().then(info => {
      if (!info) return;
      store.update = {
        state: 'ok', current: info.current, latest: info.latest, url: info.url,
        notes: info.notes || '', hasUpdate: !!info.has_update
      };
      if (info.has_update) toast({ key: 'toast.updateStartupFound', params: { version: info.latest } });
      rerender();
    });
  }, 8000);
  return true;
}
setTimeout(maybeCheckUpdateOnStartup, 3000);
/* 关闭前保存一次（页面 unload 也能触发） */
window.addEventListener('beforeunload', () => {
  flushSettings();
  if (FN.hasTauri) FN.savePlayback();
});

/* 启动：按 hash 进入指定画面 */
async function boot() {
  const h = (location.hash || '').replace('#', '');
  store.overlay = null; store.modal = null; store.ctx = null; store.toast = null; store.hint = null;
  store.theme = 'dark'; store.ms = false; store.sel.clear(); store.qReorder = false;
  if (FN.hasTauri) {
    // 生产环境：首帧前清掉原型 mock 的播放态 / 队列 / 歌单 / 收藏，避免真实数据到达前显示假数据
    store.now = null; store.pos = 0; store.playing = false;
    store.queue = []; store.past = []; store.favs = new Set();
    store.playlists = []; store.recent = []; store.resume = [];
    store.search.q = ''; store.search.history = [];
  }
  const S0 = { '01-home-dark': ['home', {}, 'home'], '02-library-songs': ['library', {}, 'library'], '03-albums': ['albums', {}, 'albums'], '04-album-detail': ['album', { id: 'a1' }, 'albums'], '05-artist-detail': ['artist', { name: '林深见鹿' }, 'artists'], '06-playlist-detail': ['playlist', { id: 'p1' }, 'playlists'], '07-folders': ['folders', {}, 'folders'], '08-search': ['search', { q: '落日飞行' }, 'search'], '09-command-palette': ['home', {}, 'home', 'palette'], '10-player-lyrics': ['home', {}, 'home', 'player'], '11-player-queue': ['home', {}, 'home', 'queue'], '12-settings': ['settings', {}, 'settings'], '14-login': ['home', {}, 'home', 'login'], '15-home-light': ['home', {}, 'home', null, 'light'], '16-player-light': ['home', {}, 'home', 'player', 'light'], '18-artists': ['artists', {}, 'artists'], '19-genres': ['genres', {}, 'genres'], '20-favorites': ['favorites', {}, 'favorites'], '21-playlists': ['playlists', {}, 'playlists'], '22-recent': ['recent', {}, 'recent'], '23-musicset': ['musicset', {}, 'musicset'], '25-srvset': ['srvset', {}, 'srvset'] };
  const cfg = FN.hasTauri ? null : S0[h];   // 原型截图路由只在无 Tauri 时生效
  if (h === '00-design-system') { store.route = 'design-system'; store.nav = ''; }
  else if (cfg) { store.route = cfg[0]; store.params = cfg[1]; store.nav = cfg[2]; if (cfg[3]) store.overlay = cfg[3]; if (cfg[4]) { store.theme = cfg[4]; store.set.theme = cfg[4]; } if (cfg[1].q) store.search.q = cfg[1].q; }
  else if (SCREENS.includes(h)) { store.route = h; store.nav = NAV_OF[h] || h; }
  else { store.route = 'home'; store.nav = 'home'; }
  if (FN.hasTauri) {
    // 先恢复设置并应用语言，避免非简体用户看到首帧中文闪烁
    try { await restoreSettings(); } catch (e) { FN.reportErr('SETTINGS_RESTORE_ERR ' + (e && e.message || e)); }
    applyLocale(true);
    render();
    FN.bindMediaSessionActions();
    FN.bindSmtcActions();
    FN.appVersion().then(v => { store.appVersion = v; rerender(); });
    FN.boot().then(shown => { if (shown) rerender(); FN.updateMediaSession(); });
  } else {
    applyLocale(false);
    render();
  }
}
if (!FN.hasTauri) window.addEventListener('hashchange', boot);
boot();
