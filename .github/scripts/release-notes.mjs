// 生成 GitHub Release 说明：从 CHANGELOG.md 提取当前 tag 对应版本段落。
// 用法：node .github/scripts/release-notes.mjs v0.2.2
import { readFileSync } from 'node:fs';

const tag = String(process.argv[2] || '').trim();
const ver = tag.replace(/^v/, '');
if (!ver) {
  console.error('usage: node release-notes.mjs <tag>');
  process.exit(1);
}

const log = readFileSync('CHANGELOG.md', 'utf8').replace(/\r\n/g, '\n');
const lines = log.split('\n');
const esc = ver.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const header = new RegExp(`^## \\[${esc}\\]`);

let start = -1;
for (let i = 0; i < lines.length; i++) {
  if (header.test(lines[i])) { start = i + 1; break; }
}
let section = '';
if (start >= 0) {
  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (/^## \[/.test(lines[i])) { end = i; break; }
  }
  section = lines.slice(start, end).join('\n').trim();
}
if (!section) section = '（本版本改动详见 CHANGELOG.md）';

const repo = 'https://github.com/TTcheng/fntune';
const body = [
  `FnTune ${tag}（Windows x64，NSIS 安装包）`,
  '',
  '## 更新内容',
  '',
  section,
  '',
  '---',
  '',
  '飞牛（fnOS）音乐服务的非官方桌面客户端。',
  `完整改动见 [CHANGELOG.md](${repo}/blob/${tag}/CHANGELOG.md)。`,
  '',
  '安装包未做代码签名，Windows SmartScreen 可能提示未知发布者，选择「更多信息 → 仍要运行」即可。'
].join('\n');

process.stdout.write(body + '\n');
