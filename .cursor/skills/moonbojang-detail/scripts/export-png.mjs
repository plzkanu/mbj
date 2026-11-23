#!/usr/bin/env node
// 상세 HTML → PNG (긴 이미지). 사용법:
//   node export-png.mjs output/<상품>/detail.html [--scale 2] [--split 3000]
// 최초 1회: 프로젝트 루트에서 npm install (puppeteer)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--') && a.endsWith('.html'));
const opt = (k, def) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : def; };
const SCALE = opt('--scale', 1);
const SPLIT = opt('--split', 0);

if (!file || !fs.existsSync(file)) {
  console.error('사용법: node export-png.mjs output/<상품>/detail.html [--scale 2] [--split 3000]');
  process.exit(1);
}

let launchBrowser;
try { ({ launchBrowser } = await import('../../../../lib/browser.mjs')); }
catch (e) {
  console.error('브라우저 실행 모듈을 찾지 못했습니다.');
  process.exit(1);
}

let browser;
try { browser = await launchBrowser(); }
catch (e) {
  console.error(e.message || 'puppeteer가 없습니다. 프로젝트 루트에서 `npm install`을 먼저 실행해 주세요.');
  process.exit(1);
}
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 860, height: 1200, deviceScaleFactor: SCALE });
  try {
    await page.goto(pathToFileURL(path.resolve(file)).href, { waitUntil: 'networkidle0', timeout: 30000 });
  } catch (e) {
    console.warn('일부 리소스(웹 글꼴 등)를 불러오지 못했습니다. 기본 글꼴로 저장될 수 있습니다.');
  }
  await page.evaluate(() => document.fonts && document.fonts.ready);
  const el = await page.$('.mb-detail');
  const box = await el.boundingBox();
  const dir = path.dirname(file);
  const base = path.basename(file, '.html');

  if (!SPLIT) {
    const out = path.join(dir, `${base}.png`);
    await el.screenshot({ path: out });
    console.log(`✓ PNG 저장: ${out} (${Math.round(box.width * SCALE)} x ${Math.round(box.height * SCALE)}px)`);
  } else {
    const n = Math.ceil(box.height / SPLIT);
    for (let i = 0; i < n; i++) {
      const out = path.join(dir, `${base}_${String(i + 1).padStart(2, '0')}.png`);
      const h = Math.min(SPLIT, box.height - i * SPLIT);
      await page.screenshot({ path: out, clip: { x: box.x, y: box.y + i * SPLIT, width: box.width, height: h }, captureBeyondViewport: true });
      console.log(`✓ ${out}`);
    }
    console.log(`총 ${n}장 저장 (세로 ${SPLIT}px 단위)`);
  }
} finally {
  await browser.close();
}
