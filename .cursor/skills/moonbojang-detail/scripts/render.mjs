#!/usr/bin/env node
// 문보장 상품상세 렌더러: products/<상품>/copy.json + images/ → output/<상품>/detail.html
// 사용법: node render.mjs products/<상품폴더> [--link] [--out output]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderDetail } from '../../../../lib/render-html.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const productDir = args.find(a => !a.startsWith('--'));
const LINK = args.includes('--link');
const outIdx = args.indexOf('--out');
const OUT_ROOT = outIdx >= 0 ? args[outIdx + 1] : 'output';

if (!productDir) {
  console.error('사용법: node render.mjs products/<상품폴더> [--link] [--out output]');
  process.exit(1);
}
const copyPath = path.join(productDir, 'copy.json');
if (!fs.existsSync(copyPath)) {
  console.error(`copy.json이 없습니다: ${copyPath}`);
  process.exit(1);
}

let copy;
try { copy = JSON.parse(fs.readFileSync(copyPath, 'utf8')); }
catch (e) { console.error(`copy.json 형식 오류: ${e.message}`); process.exit(1); }

const slug = path.basename(path.resolve(productDir));
const outDir = path.join(OUT_ROOT, slug);
fs.mkdirSync(outDir, { recursive: true });
const imgDir = path.join(productDir, 'images');
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
const imgFiles = fs.existsSync(imgDir)
  ? fs.readdirSync(imgDir).filter(f => MIME[path.extname(f).toLowerCase()]).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))
  : [];
if (LINK && imgFiles.length) fs.mkdirSync(path.join(outDir, 'images'), { recursive: true });
const images = imgFiles.map(f => {
  const src = path.join(imgDir, f);
  if (LINK) { fs.copyFileSync(src, path.join(outDir, 'images', f)); return `images/${encodeURI(f)}`; }
  return `data:${MIME[path.extname(f).toLowerCase()]};base64,${fs.readFileSync(src).toString('base64')}`;
});

const css = fs.readFileSync(path.join(HERE, '..', 'assets', 'detail.css'), 'utf8');
const { page, snippet, text, warnings, meta } = renderDetail({ copy, images, css });
for (const warning of warnings) console.warn(warning);

fs.writeFileSync(path.join(outDir, 'detail.html'), page, 'utf8');
fs.writeFileSync(path.join(outDir, 'detail.snippet.html'), snippet, 'utf8');
fs.writeFileSync(path.join(outDir, 'detail.txt'), `\uFEFF${text.replace(/\n/g, '\r\n')}`, 'utf8');

console.log(`✓ 렌더링 완료: ${path.join(outDir, 'detail.html')}`);
console.log(`  사이트 삽입용: ${path.join(outDir, 'detail.snippet.html')}`);
console.log(`  문구 텍스트: ${path.join(outDir, 'detail.txt')}`);
console.log(`  친구: ${meta.friend.tool}의 친구 ${meta.friend.name} · 이미지 ${meta.imageCount}장 (${LINK ? '링크' : '내장'}) · 포인트 ${meta.pointCount}개`);
if (!images.length) console.warn('  참고: images/ 폴더에 이미지가 없습니다.');
