#!/usr/bin/env node
// 문보장 상품상세 작업실. 정적 페이지를 제공하고, PNG가 필요할 때만 HTML을 이미지로 바꿉니다.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser } from '../lib/browser.mjs';
import { loadEnv } from './env.mjs';
import { deleteDraft, getDraft, getSupabaseConfigError, isSupabaseConfigured, listDrafts, saveDraft } from './history.mjs';
import {
  clearFailures,
  clientIp,
  cookieValue,
  createSession,
  credentialsMatch,
  destroySession,
  noteFailure,
  readSession,
  sessionCookie,
  tooManyAttempts
} from './auth.mjs';

loadEnv();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'web', 'public');
const LIB_DIR = path.join(ROOT, 'lib');
const CSS_FILE = path.join(ROOT, '.cursor', 'skills', 'moonbojang-detail', 'assets', 'detail.css');
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY = 40 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8'
};

let browserPromise = null;
let pngReady = null;

function safeJoin(root, requestPath) {
  const rel = decodeURIComponent(requestPath.split('?')[0]).replace(/^\/+/, '');
  const file = path.resolve(root, rel);
  const fromRoot = path.relative(root, file);
  if (fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) return null;
  return file;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, data, extraHeaders = {}) {
  send(res, status, JSON.stringify(data), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('요청이 너무 큽니다. 이미지 용량을 줄여 주세요.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function pngAvailable() {
  if (pngReady !== null) return pngReady;
  try {
    await import('puppeteer');
    pngReady = true;
  } catch {
    pngReady = false;
  }
  return pngReady;
}

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = launchBrowser().catch(error => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
}

async function closeBrowser() {
  if (!browserPromise) return;
  const pending = browserPromise;
  browserPromise = null;
  try {
    const browser = await pending;
    await browser.close();
  } catch { /* 이미 닫힌 경우 */ }
}

async function renderPng(html, scale, split) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  const file = path.join(os.tmpdir(), `moonbojang-${Date.now()}-${Math.random().toString(16).slice(2)}.html`);
  try {
    await fs.promises.writeFile(file, html, 'utf8');
    await page.setViewport({ width: 860, height: 1200, deviceScaleFactor: scale });
    try {
      await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle0', timeout: 30000 });
    } catch {
      // 웹 글꼴을 못 받아도 캡처는 진행한다.
    }
    await page.evaluate(() => document.fonts && document.fonts.ready);
    const el = await page.$('.mb-detail');
    if (!el) {
      throw Object.assign(new Error('상세 영역을 찾지 못했습니다.'), { status: 400 });
    }
    const box = await el.boundingBox();
    if (!box) throw Object.assign(new Error('상세 크기를 재지 못했습니다.'), { status: 400 });

    if (!split) {
      const buffer = await el.screenshot({ type: 'png' });
      return {
        files: [{ name: 'detail.png', buffer }],
        width: Math.round(box.width * scale),
        height: Math.round(box.height * scale)
      };
    }

    const count = Math.ceil(box.height / split);
    if (count > 12) {
      throw Object.assign(new Error('페이지가 너무 길어 12장 안에서 나누지 못했습니다. 분할 높이를 늘려 주세요.'), { status: 400 });
    }
    const files = [];
    for (let i = 0; i < count; i++) {
      const height = Math.min(split, box.height - i * split);
      const buffer = await page.screenshot({
        type: 'png',
        clip: { x: box.x, y: box.y + i * split, width: box.width, height },
        captureBeyondViewport: true
      });
      files.push({ name: `detail_${String(i + 1).padStart(2, '0')}.png`, buffer });
    }
    return { files, width: Math.round(box.width * scale), height: Math.round(box.height * scale) };
  } finally {
    await page.close().catch(() => {});
    await fs.promises.unlink(file).catch(() => {});
  }
}

function serveFile(res, filePath) {
  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) {
      send(res, 404, '파일을 찾지 못했습니다.', { 'Content-Type': 'text/plain; charset=utf-8' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function currentUser(req) {
  return readSession(cookieValue(req, 'mb_session'));
}

function requireUser(req, res, url) {
  if (currentUser(req)) return true;
  if (req.method === 'GET' && (url === '/' || url === '/index.html' || url === '/history')) {
    res.writeHead(302, { Location: '/login', 'Cache-Control': 'no-store' });
    res.end();
    return false;
  }
  sendJson(res, 401, { error: '로그인이 필요합니다.' });
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  try {
    if (req.method === 'GET' && url === '/login') {
      if (currentUser(req)) {
        res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      serveFile(res, path.join(PUBLIC_DIR, 'login.html'));
      return;
    }
    if (req.method === 'POST' && url === '/api/login') {
      const ip = clientIp(req);
      if (tooManyAttempts(ip)) {
        sendJson(res, 429, { error: '시도가 너무 많습니다. 잠시 뒤 다시 로그인해 주세요.' });
        return;
      }
      const raw = await readBody(req);
      let body;
      try { body = JSON.parse(raw.toString('utf8') || '{}'); }
      catch { sendJson(res, 400, { error: 'JSON 형식이 아닙니다.' }); return; }
      if (!credentialsMatch(body.id, body.password)) {
        noteFailure(ip);
        sendJson(res, 401, { error: '아이디 또는 비밀번호가 맞지 않습니다.' });
        return;
      }
      clearFailures(ip);
      const token = createSession(String(body.id));
      sendJson(res, 200, { ok: true, id: String(body.id) }, { 'Set-Cookie': sessionCookie(token) });
      return;
    }
    if (req.method === 'POST' && url === '/api/logout') {
      destroySession(cookieValue(req, 'mb_session'));
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('') });
      return;
    }
    if (req.method === 'GET' && (url === '/studio.css' || url === '/favicon.ico')) {
      if (url === '/favicon.ico') {
        send(res, 204, '');
        return;
      }
      serveFile(res, path.join(PUBLIC_DIR, 'studio.css'));
      return;
    }
    if (!requireUser(req, res, url)) return;

    if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
      serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
      return;
    }
    if (req.method === 'GET' && url === '/studio.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'studio.js'));
      return;
    }
    if (req.method === 'GET' && url === '/history') {
      serveFile(res, path.join(PUBLIC_DIR, 'history.html'));
      return;
    }
    if (req.method === 'GET' && url === '/history.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'history.js'));
      return;
    }
    if (req.method === 'GET' && url === '/assets/detail.css') {
      serveFile(res, CSS_FILE);
      return;
    }
    if (req.method === 'GET' && url.startsWith('/lib/')) {
      const file = safeJoin(LIB_DIR, url.slice('/lib/'.length));
      if (!file) {
        send(res, 403, '허용되지 않은 경로입니다.', { 'Content-Type': 'text/plain; charset=utf-8' });
        return;
      }
      serveFile(res, file);
      return;
    }
    if (req.method === 'GET' && url === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        png: await pngAvailable(),
        history: isSupabaseConfigured(),
        historyError: getSupabaseConfigError()
      });
      return;
    }
    const historyId = url.match(/^\/api\/history\/([0-9a-f-]{36})$/i);
    if (req.method === 'GET' && url === '/api/history') {
      const user = currentUser(req);
      const query = new URL(req.url, 'http://local').searchParams.get('q') || '';
      sendJson(res, 200, { items: await listDrafts(user.id, query) });
      return;
    }
    if (req.method === 'GET' && historyId) {
      const user = currentUser(req);
      sendJson(res, 200, { item: await getDraft(user.id, historyId[1]) });
      return;
    }
    if (req.method === 'POST' && url === '/api/history') {
      const user = currentUser(req);
      const raw = await readBody(req);
      let body;
      try { body = JSON.parse(raw.toString('utf8') || '{}'); }
      catch { sendJson(res, 400, { error: 'JSON 형식이 아닙니다.' }); return; }
      if (body.id && !/^[0-9a-f-]{36}$/i.test(body.id)) {
        sendJson(res, 400, { error: '작성 이력 번호가 올바르지 않습니다.' });
        return;
      }
      sendJson(res, 200, { item: await saveDraft(user.id, body) });
      return;
    }
    if (req.method === 'DELETE' && historyId) {
      const user = currentUser(req);
      await deleteDraft(user.id, historyId[1]);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && url === '/api/png') {
      if (!(await pngAvailable())) {
        sendJson(res, 503, { error: 'PNG 저장을 쓰려면 프로젝트 폴더에서 npm install을 먼저 실행해 주세요.' });
        return;
      }
      const raw = await readBody(req);
      let body;
      try { body = JSON.parse(raw.toString('utf8') || '{}'); }
      catch { sendJson(res, 400, { error: 'JSON 형식이 아닙니다.' }); return; }
      const html = body.html;
      const scale = body.scale === 2 ? 2 : 1;
      const split = Number(body.split) || 0;
      if (typeof html !== 'string' || !html.includes('class="mb-detail"')) {
        sendJson(res, 400, { error: '상세 HTML이 없습니다.' });
        return;
      }
      if (split && (split < 1000 || split > 8000)) {
        sendJson(res, 400, { error: '분할 높이는 1000에서 8000 사이여야 합니다.' });
        return;
      }
      const result = await renderPng(html, scale, split);
      if (split) {
        sendJson(res, 200, {
          files: result.files.map(file => ({ name: file.name, data: file.buffer.toString('base64') })),
          width: result.width,
          height: result.height
        });
        return;
      }
      send(res, 200, result.files[0].buffer, {
        'Content-Type': 'image/png',
        'Content-Disposition': 'attachment; filename="detail.png"',
        'Cache-Control': 'no-store',
        'X-Image-Width': String(result.width),
        'X-Image-Height': String(result.height)
      });
      return;
    }
    send(res, 404, '주소를 찾지 못했습니다.', { 'Content-Type': 'text/plain; charset=utf-8' });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    if (!res.headersSent) sendJson(res, status, { error: error.status ? error.message : '요청을 처리하지 못했습니다.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`문보장 상품상세 작업실: http://localhost:${PORT}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await closeBrowser();
    server.close(() => process.exit(0));
  });
}
