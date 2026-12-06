/* 飞牛音乐桌面客户端 · UI 设计原型（单文件，无依赖） */
const IC = {
  home:'<path d="M4 11 12 4.5 20 11v7.5a1.5 1.5 0 0 1-1.5 1.5H14.5v-5h-5v5H5.5A1.5 1.5 0 0 1 4 18.5z"/>',
  library:'<path d="M4.5 5v14M9 5v14M14.5 6l4 13"/>',
  album:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.3"/>',
  artist:'<rect x="9" y="3.5" width="6" height="10" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  genre:'<path d="M3.5 12.5 11 5h7.5v7.5L11 20z"/><circle cx="15" cy="9" r="1.3"/>',
  folder:'<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  heart:'<path d="M12 19.5s-7-4.3-7-9.2A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.3c0 4.9-7 9.2-7 9.2z"/>',
  playlist:'<path d="M4 6.5h11M4 11h11M4 15.5h6"/><path d="M17 9.5v8.2a2.3 2.3 0 1 1-1.5-2.2V9.5l5-1.2v3"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  settings:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  users:'<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3 2.9-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><path d="M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17 14.8c1.7.6 3 2 3.5 4.2"/>',
  server:'<rect x="3.5" y="4.5" width="17" height="6" rx="1.8"/><rect x="3.5" y="13.5" width="17" height="6" rx="1.8"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  download:'<path d="M12 4v10.5M7.5 11l4.5 4.5 4.5-4.5M4.5 19.5h15"/>',
  play:'<path d="M7.5 4.5v15l12-7.5z"/>',
  pause:'<path d="M8.5 4.5v15M15.5 4.5v15"/>',
  prev:'<path d="M18 5.5v13L8 12zM6 5.5v13"/>',
  next:'<path d="M6 5.5v13L16 12zM18 5.5v13"/>',
  shuffle:'<path d="M3.5 7h3.2l9.6 10h4.2M3.5 17h3.2l2.4-2.5M14.3 9.5l2-2.5h4.2"/><path d="M18 4.5l2.5 2.5L18 9.5M18 14.5l2.5 2.5-2.5 2.5"/>',
  repeat:'<path d="M4 11.5V10a2.5 2.5 0 0 1 2.5-2.5H18M15.5 5l2.5 2.5L15.5 10M20 12.5V14a2.5 2.5 0 0 1-2.5 2.5H6M8.5 19 6 16.5 8.5 14"/>',
  volume:'<path d="M4 9.5h3l4.5-4v13l-4.5-4H4z"/><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute:'<path d="M4 9.5h3l4.5-4v13l-4.5-4H4z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  queue:'<path d="M4 6.5h11M4 11h11M4 15.5h6"/><path d="M16 12.5v7.2a2.3 2.3 0 1 1-1.5-2.2"/>',
  lyrics:'<path d="M4 6h16M4 12h10M4 18h13"/>',
  fullscreen:'<path d="M4 9V4.5h4.5M20 9V4.5h-4.5M4 15v4.5h4.5M20 15v4.5h-4.5"/>',
  down:'<path d="M6 9.5l6 6 6-6"/>',
  up:'<path d="M6 14.5l6-6 6 6"/>',
  right:'<path d="M9.5 6l6 6-6 6"/>',
  left:'<path d="M14.5 6l-6 6 6 6"/>',
  more:'<circle cx="5.5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18.5" cy="12" r="1.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x:'<path d="M6 6l12 12M18 6L6 18"/>',
  refresh:'<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  trash:'<path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l.8 12h9.4l.8-12"/>',
  edit:'<path d="M4.5 19.5l1-4L16 5l3 3L8.5 18.5z"/><path d="M14 7l3 3"/>',
  info:'<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>',
  drag:'<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
  sort:'<path d="M4 7h10M4 12h7M4 17h4M17 6v12M14 15l3 3 3-3"/>',
  note:'<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  spectrum:'<path d="M5 19v-8M9.5 19V5M14 19v-6M18.5 19V8"/>',
  palette:'<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.5-1.2-1.6-1.2-2.8 0-.9.7-1.6 1.7-1.6h2.2A3.9 3.9 0 0 0 20.5 10c0-3.6-3.8-6.5-8.5-6.5z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  sparkle:'<path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  grid:'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  list:'<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
  lock:'<rect x="5" y="10.5" width="14" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  user:'<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.7-3.2 3.4-5 7-5s6.3 1.8 7 5"/>',
  globe:'<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5s1.2-6.1 3.6-8.5z"/>',
  wifi:'<path d="M3.5 9.5a12 12 0 0 1 17 0M6.5 13a8 8 0 0 1 11 0M9.5 16.5a4 4 0 0 1 5 0"/><circle cx="12" cy="19.5" r=".9"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  bolt:'<path d="M13 3.5 5.5 13.5H12l-1 7 7.5-10H12z"/>',
  cd:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 9.4V3.5"/>',
  star:'<path d="M12 4l2.5 5.2 5.5.8-4 3.9.9 5.6-4.9-2.6-4.9 2.6.9-5.6-4-3.9 5.5-.8z"/>',
  scan:'<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M4 12h16"/>',
  wave:'<path d="M3 12h2.5l2-5 3 10 3-13 3 11 2-3H21"/>',
  text:'<path d="M4 6.5V5h16v1.5M12 5v14M9 19h6"/>',
  minus:'<path d="M5 12h14"/>',
  hq:'<path d="M12 3.5l8 4.5v8l-8 4.5-8-4.5v-8z"/><path d="M9 9.5v5M15 9.5v5M9 12h6"/>',
  min:'<path d="M5 12h14"/>',
  max:'<rect x="5.5" y="5.5" width="13" height="13" rx="1.5"/>',
  restore:'<path d="M8.5 8.5V6.5h9v9h-2"/><rect x="6.5" y="8.5" width="9" height="9" rx="1.2"/>',
  winclose:'<path d="M6 6l12 12M18 6 6 18"/>',
  add:'<path d="M12 5v14M5 12h14"/>',
  file:'<path d="M6 3.5h7l5 5v12H6z"/><path d="M13 3.5v5h5"/>',
  cloud:'<path d="M7 18.5a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17 9.8a4.4 4.4 0 0 1-.5 8.7z"/>'
};
const FILLED = {play:1,prev:1,next:1,heart:1,more:1,drag:1,star:1};
const ic = (n, s = 18, extra = '') =>
  `<svg class="ic${FILLED[n] ? ' f' : ''}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${n === 'drag' ? 2.6 : 1.7}" stroke-linecap="round" stroke-linejoin="round" ${extra}>${IC[n] || ''}</svg>`;

const PALS = [['#ff7a59','#7a2bff'],['#3ad0c6','#1556c9'],['#ffc24d','#e0457b'],['#8f7bff','#19c3a6'],['#ff5f6d','#ffc371'],['#43cea2','#185a9d'],['#f857a6','#5851db'],['#00c6ff','#0072ff'],['#f7971e','#c471f5'],['#ee9ca7','#ffdde1'],['#2b5876','#4e4376'],['#c94b4b','#4b134f'],['#0ba360','#3cba92'],['#e96443','#904e95'],['#4776e6','#8e54e9'],['#f09819','#ff512f']];
const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
let covId = 0;
function coverSVG(seed, pal, mark) {
  const h = hash(seed), [c1, c2] = pal, v = h % 4, id = 'g' + (covId++), r = n => ((h >>> (n * 3)) % 100) / 100;
  const shapes = [
    `<circle cx="${20 + r(1) * 60}" cy="${20 + r(2) * 55}" r="34" fill="rgba(255,255,255,.24)"/><circle cx="${15 + r(3) * 70}" cy="78" r="16" fill="rgba(0,0,0,.20)"/>`,
    `<circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.30)" stroke-width="6"/><circle cx="50" cy="50" r="24" fill="rgba(255,255,255,.16)"/><circle cx="50" cy="50" r="7" fill="rgba(0,0,0,.28)"/>`,
    [0, 1, 2, 3, 4, 5].map(i => `<rect x="${6 + i * 15}" y="${82 - ((h >>> i) % 40)}" width="10" height="${18 + ((h >>> i) % 40)}" rx="3" fill="rgba(255,255,255,${.14 + (i % 3) * .08})"/>`).join(''),
    `<circle cx="${28 + r(4) * 44}" cy="34" r="15" fill="rgba(255,255,255,.34)"/><path d="M0 100 L${30 + r(5) * 20} 46 L${58 + r(6) * 14} 78 L${78 + r(7) * 10} 60 L100 100Z" fill="rgba(0,0,0,.24)"/>`
  ][v];
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="100" height="100" fill="url(#${id})"/>${shapes}<rect width="100" height="100" fill="rgba(0,0,0,.06)"/>${mark ? `<text x="8" y="92" font-size="13" font-weight="700" fill="rgba(255,255,255,.5)" font-family="Microsoft YaHei UI,Noto Sans CJK SC,sans-serif">${mark}</text>` : ''}</svg>`;
}
const cover = (seed, pal, size, mark, radius) =>
  `<div class="cover" style="${size ? `width:${size}px;height:${size}px;` : 'width:100%;height:auto;aspect-ratio:1;'}${radius ? `border-radius:${radius}px;` : ''}">${coverSVG(seed, pal, mark)}</div>`;
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/* ============ mock 数据 ============ */
const ARTISTS = [
  { id: 'ar1', name: '林深见鹿', albums: 4, songs: 42, pal: PALS[0], bio: '独立流行 · 2019 年至今' },
  { id: 'ar2', name: '落日飞行', albums: 3, songs: 31, pal: PALS[4], bio: 'City Pop / 合成器流行' },
  { id: 'ar3', name: '白昼梦游', albums: 3, songs: 27, pal: PALS[3], bio: '梦泡 / 氛围流行' },
  { id: 'ar4', name: '北纬三十度', albums: 3, songs: 24, pal: PALS[7], bio: '后摇 / 器乐' },
  { id: 'ar5', name: '青柠计划', albums: 3, songs: 22, pal: PALS[12], bio: '独立摇滚' },
  { id: 'ar6', name: '苏晚', albums: 3, songs: 29, pal: PALS[6], bio: '民谣 / 独立流行' },
  { id: 'ar7', name: '沈屿', albums: 3, songs: 26, pal: PALS[11], bio: '氛围 / 新古典' },
  { id: 'ar8', name: '潮汐电台', albums: 3, songs: 19, pal: PALS[1], bio: '电子 / 氛围' }
];
const ALBUMS = [
  ['a1', '潮汐之间', '林深见鹿', 2024, 8, 'FLAC', '24bit/96kHz', PALS[0]],
  ['a2', '城市漫游指南', '落日飞行', 2023, 10, 'FLAC', '16bit/44.1kHz', PALS[4]],
  ['a3', '白昼梦游', '白昼梦游', 2025, 9, 'DSD', 'DSD64', PALS[3]],
  ['a4', '北纬三十度', '北纬三十度', 2022, 6, 'FLAC', '24bit/192kHz', PALS[7]],
  ['a5', '雨后信号', '青柠计划', 2024, 11, 'AAC', '256kbps', PALS[12]],
  ['a6', '无人知晓的夏', '苏晚', 2023, 9, 'FLAC', '16bit/44.1kHz', PALS[6]],
  ['a7', '漫长的告别', '沈屿', 2021, 7, 'FLAC', '24bit/96kHz', PALS[11]],
  ['a8', '太空漫游者', '潮汐电台', 2025, 8, 'MP3', '320kbps', PALS[1]],
  ['a9', '旧磁带', '林深见鹿', 2022, 10, 'FLAC', '16bit/44.1kHz', PALS[8]],
  ['a10', '岛屿来信', '苏晚', 2024, 8, 'FLAC', '24bit/96kHz', PALS[9]],
  ['a11', '霓虹与雾', '落日飞行', 2025, 9, 'FLAC', '24bit/96kHz', PALS[13]],
  ['a12', '凌晨四点', '沈屿', 2023, 7, 'WAV', '16bit/44.1kHz', PALS[10]],
  ['a13', '纸飞机', '青柠计划', 2022, 12, 'M4A', '256kbps', PALS[14]],
  ['a14', '蓝色时刻', '北纬三十度', 2024, 6, 'FLAC', '24bit/96kHz', PALS[15]],
  ['a15', '风的形状', '白昼梦游', 2023, 9, 'FLAC', '16bit/44.1kHz', PALS[5]],
  ['a16', '候鸟', '潮汐电台', 2021, 8, 'OGG', '192kbps', PALS[2]],
  ['a17', '夜航船', '林深见鹿', 2025, 9, 'DSD', 'DSD128', PALS[10]],
  ['a18', '水泥森林', '落日飞行', 2024, 10, 'FLAC', '16bit/44.1kHz', PALS[11]],
  ['a19', '琥珀', '苏晚', 2022, 8, 'FLAC', '24bit/96kHz', PALS[8]],
  ['a20', '逆光而行', '沈屿', 2025, 7, 'FLAC', '24bit/96kHz', PALS[14]],
  ['a21', '慢快门', '青柠计划', 2023, 10, 'AAC', '256kbps', PALS[1]],
  ['a22', '夏夜练习曲', '北纬三十度', 2023, 7, 'FLAC', '24bit/96kHz', PALS[3]],
  ['a23', '无名之诗', '白昼梦游', 2024, 8, 'FLAC', '16bit/44.1kHz', PALS[6]],
  ['a24', '候鸟（现场版）', '潮汐电台', 2024, 12, 'FLAC', '24bit/96kHz', PALS[5]]
].map(([id, t, a, y, n, fmt, q, pal]) => ({ id, t, a, y, n, fmt, q, pal }));
const S = (t, a, al, d, fmt, q, size, fav = 0, cue = 0) => ({ t, a, al, d, fmt, q, size, fav, cue });
const SONGS = [
  S('潮汐之间', '林深见鹿', '潮汐之间', 244, 'FLAC', '24bit/96kHz', '48.2 MB', 1),
  S('末班地铁', '落日飞行', '城市漫游指南', 198, 'FLAC', '16bit/44.1kHz', '31.6 MB'),
  S('白昼梦游', '白昼梦游', '白昼梦游', 232, 'DSD', 'DSD64', '88.4 MB', 1),
  S('北纬三十度', '北纬三十度', '北纬三十度', 312, 'FLAC', '24bit/192kHz', '112.6 MB'),
  S('雨后信号', '青柠计划', '雨后信号', 178, 'AAC', '256kbps', '6.1 MB'),
  S('无人知晓的夏', '苏晚', '无人知晓的夏', 261, 'FLAC', '16bit/44.1kHz', '42.9 MB', 1),
  S('漫长的告别', '沈屿', '漫长的告别', 367, 'FLAC', '24bit/96kHz', '71.3 MB'),
  S('太空漫游者', '潮汐电台', '太空漫游者', 224, 'MP3', '320kbps', '8.9 MB'),
  S('旧磁带', '林深见鹿', '旧磁带', 206, 'FLAC', '16bit/44.1kHz', '33.8 MB'),
  S('岛屿来信', '苏晚', '岛屿来信', 255, 'FLAC', '24bit/96kHz', '55.0 MB'),
  S('霓虹与雾', '落日飞行', '霓虹与雾', 219, 'FLAC', '24bit/96kHz', '36.4 MB', 1),
  S('凌晨四点', '沈屿', '凌晨四点', 288, 'WAV', '16bit/44.1kHz', '51.2 MB'),
  S('纸飞机', '青柠计划', '纸飞机', 161, 'M4A', '256kbps', '5.4 MB'),
  S('蓝色时刻', '北纬三十度', '蓝色时刻', 273, 'FLAC', '24bit/96kHz', '60.7 MB'),
  S('风的形状', '白昼梦游', '风的形状', 237, 'FLAC', '16bit/44.1kHz', '38.1 MB'),
  S('候鸟', '潮汐电台', '候鸟', 252, 'OGG', '192kbps', '9.8 MB'),
  S('夜航船', '林深见鹿', '夜航船', 328, 'DSD', 'DSD128', '142.0 MB', 1),
  S('水泥森林', '落日飞行', '水泥森林', 202, 'FLAC', '16bit/44.1kHz', '32.0 MB'),
  S('琥珀', '苏晚', '琥珀', 246, 'FLAC', '24bit/96kHz', '52.3 MB'),
  S('逆光而行', '沈屿', '逆光而行', 230, 'FLAC', '24bit/96kHz', '37.7 MB'),
  S('慢快门', '青柠计划', '慢快门', 195, 'AAC', '256kbps', '6.8 MB'),
  S('夏夜练习曲', '北纬三十度', '夏夜练习曲', 284, 'FLAC', '24bit/96kHz', '64.5 MB'),
  S('无名之诗', '白昼梦游', '无名之诗', 211, 'FLAC', '16bit/44.1kHz', '34.9 MB'),
  S('候鸟 · 整轨', '潮汐电台', '候鸟（现场版）', 724, 'FLAC', '24bit/96kHz', '118.0 MB', 0, 1)
];
const TRACKS = {
  a1: ['潮汐之间', '退潮之后', '盐与风', '浅滩', '潮汐之间（间奏）', '灯塔值班', '夜潮', '回到岸上'],
  a2: ['末班地铁', '天桥以西', '便利店的光', '城市漫游指南', '七点半', '雨刷', '高架桥', '下一个路口', '晚风', '回家']
};
const PLAYLISTS = [
  { id: 'p1', t: '深夜书房', n: 46, pal: PALS[10], d: '安静、专注，适合夜里循环' },
  { id: 'p2', t: '通勤路上', n: 32, pal: PALS[7], d: '每天早上更新的通勤歌单' },
  { id: 'p3', t: 'Hi-Res 试音碟', n: 18, pal: PALS[0], d: '24bit 以上无损精选' },
  { id: 'p4', t: '周末早晨', n: 27, pal: PALS[2], d: '慢一点，再慢一点' },
  { id: 'p5', t: '落日飞行 · 精选', n: 21, pal: PALS[4], d: 'City Pop 现场与录音室版本' },
  { id: 'p6', t: '给妈妈的歌', n: 12, pal: PALS[9], d: '2019 年创建' }
];
const QUEUE = [SONGS[0], SONGS[5], SONGS[10], SONGS[2], SONGS[6], SONGS[16], SONGS[3], SONGS[18], SONGS[8], SONGS[21], SONGS[13], SONGS[19]];
const QUEUE_PAST = [SONGS[1], SONGS[4], SONGS[7]];
const LRC_TITLE = ['潮汐之间', '林深见鹿'];
const LYRICS = [
  [0, '潮水退去 沙滩留下昨天'],
  [13, '我把耳机分你一半'],
  [26, '风从很远的地方吹来'],
  [41, '路灯一盏一盏亮起'],
  [57, '我们坐在防波堤上'],
  [74, '什么都不必说'],
  [92, '潮汐之间 时间变慢'],
  [113, '世界只剩下呼吸和海'],
  [138, '等下一班渡轮靠岸'],
  [168, '海风把夜吹得很轻']
];
const EQ_BANDS = [0, 2, 4, 3, 1, -1, -2, 0, 2, 3];
const EQ_HZ = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];


/* ============ 交互原型补充数据 ============ */
SONGS.forEach((s, i) => { s.id = 's' + i; });
const ALBUM_TRACKS = {};
for (const [aid, names] of Object.entries(TRACKS)) {
  const a = ALBUMS.find(x => x.id === aid);
  ALBUM_TRACKS[aid] = names.map((t, i) => {
    const s = S(t, a.a, a.t, 200 + i * 23, a.fmt, a.q, (17.2 + ((i * 7.3) % 30)).toFixed(1) + ' MB');
    s.id = aid + 't' + i;
    return s;
  });
}
ALBUM_TRACKS.a1[4].cue = 1;
/* id → 曲目索引：songById 走 Map，未命中不再临时拼一个 800+ 元素的数组 */
const SONG_INDEX = new Map();
function indexSongs(list) { for (const s of list) if (s && s.id != null) SONG_INDEX.set(s.id, s); }
/* 原地替换数组内容并同步索引（net.js 灌真实数据时用） */
function reindexSongs(arr, items) {
  for (const s of arr) if (s && s.id != null) SONG_INDEX.delete(s.id);
  arr.length = 0;
  for (const x of items) { arr.push(x); if (x && x.id != null) SONG_INDEX.set(x.id, x); }
}
indexSongs(SONGS);
indexSongs(Object.values(ALBUM_TRACKS).flat());   // 仅原型环境会引用这些 id
const songById = id => SONG_INDEX.get(id);
const GENRES = [
  ['流行', 312, PALS[0], ['林深见鹿', '苏晚']], ['独立摇滚', 148, PALS[12], ['青柠计划']], ['City Pop', 96, PALS[4], ['落日飞行']],
  ['民谣', 132, PALS[6], ['苏晚']], ['后摇', 74, PALS[7], ['北纬三十度']], ['电子', 88, PALS[1], ['潮汐电台']],
  ['氛围', 104, PALS[11], ['沈屿', '白昼梦游']], ['新古典', 46, PALS[3], ['沈屿']], ['梦泡', 62, PALS[8], ['白昼梦游']], ['现场', 64, PALS[5], ['潮汐电台']]
];
// GENRE_MAP：风格名 → 歌手名列表。
// GENRES 在真实数据下会被替换为对象数组 {id,t,n,pal}，这里要兼容两种形态。
const GENRE_MAP = Object.fromEntries(GENRES.map(g => Array.isArray(g) ? [g[0], g[3] || []] : [g.t, []]));
const FOLDERS = [['林深见鹿', 42, PALS[0]], ['落日飞行', 31, PALS[4]], ['白昼梦游', 27, PALS[3]], ['北纬三十度', 24, PALS[7]], ['青柠计划', 22, PALS[12]],
  ['苏晚', 29, PALS[6]], ['沈屿', 26, PALS[11]], ['潮汐电台', 19, PALS[1]], ['现场录音', 64, PALS[5]], ['整轨 CUE', 18, PALS[9]]];
const USERS = [['demo', 'NAS 管理员', '独立账号'], ['mom', '家庭成员', 'NAS 账号'], ['guest', '访客', 'NAS 账号']];
const LYRICS_EN = [
  'The tide recedes, the sand keeps yesterday',
  'I split my earphones with you',
  'The wind blows from far away',
  'Street lamps light up one by one',
  'We sit on the breakwater',
  'Nothing needs to be said',
  'Between the tides, time slows down',
  'The world is only breath and sea',
  'Waiting for the next ferry to dock',
  'The sea breeze plays the night so soft'
];
const EQ_PRESETS = {
  '流行': [0, 2, 4, 3, 1, -1, -2, 0, 2, 3], '摇滚': [4, 3, 1, -1, -2, 0, 2, 4, 5, 6], '古典': [0, 0, 0, 0, 0, 0, -1, -2, -2, -3],
  '人声': [-2, -1, 2, 4, 5, 4, 2, 0, -1, -2], '低音增强': [6, 5, 3, 1, 0, 0, 0, 0, 0, 0]
};
