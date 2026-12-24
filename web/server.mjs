#!/usr/bin/env node
// 문보장 상품상세 작업실. 정적 페이지를 제공하고, PNG가 필요할 때만 HTML을 이미지로 바꿉니다.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser } from '../lib/browser.mjs';
import { fetchProductPage, fetchRemoteImage, learnFromSite } from '../lib/fetch-product.mjs';
import { hostOf, siteProfile } from '../lib/site-profiles.mjs';
import { applyHouseStyle, isStyleConfigured } from '../lib/house-style.mjs';
import { createHouseStylePreset, deleteHouseStylePreset, readHouseStyle, restyleCopy, saveHouseStyle, selectHouseStylePreset } from './style-store.mjs';
import { describeExcelFailure, listExcelLogs, writeExcelLog } from './excel-log.mjs';
import { describeFetchFailure, listFetchAlerts, markFetchAlertDone, writeFetchAlert } from './fetch-alert.mjs';
import { fieldsToKorean } from '../lib/translate.mjs';
import { BULK_MAX_BYTES, BULK_MAX_ROWS, bulkTemplate, readBulkFile, readBulkText } from './bulk.mjs';
import { loadEnv } from './env.mjs';
import {
  countDrafts,
  deleteDraft,
  exportDraftsXlsx,
  exportWorksXlsx,
  moveDraftsToTrash,
  restoreDrafts,
  getDraft,
  getDraftImage,
  getSupabaseConfigError,
  isSupabaseConfigured,
  listAllWorks,
  listDrafts,
  getAccountShare,
  listColleagueNames,
  saveDraft,
  setAccountShare,
  setDraftCompleted,
  updateDraftFields
} from './history.mjs';
import {
  accountInfo,
  changeOwnPassword,
  createAccount,
  deleteAccount,
  isAdmin,
  listAccounts,
  resetPassword,
  verifyLogin
} from './accounts.mjs';
import {
  clearFailures,
  clientIp,
  cookieValue,
  createSession,
  destroySession,
  destroySessionsFor,
  noteFailure,
  readSession,
  sessionCookie,
  tooManyAttempts
} from './auth.mjs';
import { deleteSiteProfile, refreshSiteProfiles, saveSiteProfile } from './site-store.mjs';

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

async function studioBrowser(opts) {
  if (!(await pngAvailable())) return null;
  if (opts?.fresh) await closeBrowser();
  return getBrowser();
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

async function jsonBody(req) {
  const raw = await readBody(req);
  try {
    const body = JSON.parse(raw.toString('utf8') || '{}');
    return body && typeof body === 'object' ? body : {};
  } catch {
    throw Object.assign(new Error('JSON 형식이 아닙니다.'), { status: 400 });
  }
}

async function requireAdmin(req) {
  const user = currentUser(req);
  if (!(await isAdmin(user.id))) throw Object.assign(new Error('관리자만 쓸 수 있습니다.'), { status: 403 });
  return user;
}

const excelJobs = new Map();
const heldSources = new Map();
const HOLD_MS = 30 * 60 * 1000;

function collectionIncomplete(product) {
  const name = String(product?.name || '').trim();
  if (!name) return true;
  if (/\s[|｜]\s/.test(name)) return true;
  const intro = String(product?.intro || '').trim();
  const size = String(product?.size || '').trim();
  const material = String(product?.material || '').trim();
  return !intro && !size && !material;
}

function holdKey(userId, code, url) {
  return `${userId}\n${code}\n${url}`;
}

function rememberHeldSource(userId, code, url, payload) {
  const now = Date.now();
  for (const [key, held] of heldSources) {
    if (now - held.at > HOLD_MS) heldSources.delete(key);
  }
  heldSources.set(holdKey(userId, code, url), { ...payload, at: now });
}

function takeHeldSource(userId, code, url) {
  const key = holdKey(userId, code, url);
  const held = heldSources.get(key);
  heldSources.delete(key);
  if (!held || Date.now() - held.at > HOLD_MS) return null;
  return held;
}

function peekHeldSource(userId, code, url) {
  const held = heldSources.get(holdKey(userId, code, url));
  if (!held || Date.now() - held.at > HOLD_MS) return null;
  return held;
}

function leanImages(product, saved) {
  const version = saved ? Date.parse(saved.updated_at) || Date.now() : 0;
  product.images = (product.images || []).map((image, index) => ({
    name: image.name,
    src: saved ? `/api/history/${saved.id}/images/${index}?v=${version}` : '',
    remote: image.remote || ''
  }));
}

async function saveFetchedProduct(userId, product, { typedCode, pageUrl, draftId }) {
  if (!product.name && !product.code) {
    return { saved: null, saveError: '제품명과 상품 코드가 모두 없어 저장하지 않았습니다.' };
  }
  const draft = {
    input: {
      code: product.code,
      brand: product.brand,
      name: product.name,
      size: product.size,
      material: product.material,
      origin: product.origin,
      intro: product.intro,
      features: product.features,
      usage: product.usage,
      sources: [{ code: typedCode, url: pageUrl }],
      imageNames: product.images.map(image => image.name),
      imageSources: product.images.map(image => image.remote || '')
    },
    copy: {},
    images: product.images
  };
  try {
    try {
      return { saved: await saveDraft(userId, { ...draft, id: draftId || undefined }), saveError: '' };
    } catch (error) {
      // 이 줄로 저장했던 작업이 그사이 지워졌으면 새 작업으로 저장합니다.
      if (!draftId || error?.status !== 404) throw error;
      return { saved: await saveDraft(userId, draft), saveError: '' };
    }
  } catch (error) {
    return { saved: null, saveError: error?.message || '내 작업에 저장하지 못했습니다.' };
  }
}

function rememberExcel(entry) {
  writeExcelLog(entry).catch(error => console.error('[excel-log]', error));
}

function beginExcelJob(userId, filePrefix, start, meta = {}) {
  const now = Date.now();
  for (const [id, job] of excelJobs) {
    if (now - job.at > 15 * 60 * 1000 || (job.userId === userId && job.done)) excelJobs.delete(id);
  }
  for (const job of excelJobs.values()) {
    if (job.userId === userId && !job.done) {
      throw Object.assign(new Error('이미 엑셀 파일을 만들고 있습니다.'), { status: 409 });
    }
  }
  const id = randomUUID();
  const job = {
    userId,
    filePrefix,
    percent: 0,
    done: false,
    error: '',
    file: null,
    count: 0,
    photos: 0,
    missed: 0,
    at: now
  };
  excelJobs.set(id, job);
  const note = (status, extra = {}) => rememberExcel({
    ...meta,
    userId,
    status,
    stage: '만들기',
    ms: Date.now() - now,
    ...extra
  });
  start(percent => { job.percent = percent; }).then(result => {
    job.file = result.file;
    job.count = result.count;
    job.photos = result.photos;
    job.missed = result.missed;
    job.percent = 100;
    job.done = true;
    job.at = Date.now();
    note(result.file ? '성공' : '없음', {
      count: result.count,
      photos: result.photos,
      missed: result.missed,
      error: result.file ? '' : '받을 상품이 없어 파일을 만들지 않았습니다.'
    });
  }).catch(error => {
    const described = describeExcelFailure(error, { percent: job.percent });
    console.error('[excel]', described.detail);
    job.error = described.brief;
    job.done = true;
    job.at = Date.now();
    note('실패', { error: described.detail });
  });
  return id;
}

function requireUser(req, res, url) {
  if (currentUser(req)) return true;
  if (req.method === 'GET' && (url === '/' || url === '/index.html' || url === '/history' || url === '/account' || url === '/works' || url === '/sites')) {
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
      const account = await verifyLogin(body.id, body.password);
      if (!account) {
        noteFailure(ip);
        sendJson(res, 401, { error: '아이디 또는 비밀번호가 맞지 않습니다.' });
        return;
      }
      clearFailures(ip);
      const token = createSession(account.id);
      sendJson(res, 200, { ok: true, id: account.id }, { 'Set-Cookie': sessionCookie(token) });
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
    if (req.method === 'GET' && url === '/style-form.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'style-form.js'));
      return;
    }
    if (req.method === 'GET' && url === '/topbar.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'topbar.js'));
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
    if (req.method === 'GET' && url === '/sheet-view.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'sheet-view.js'));
      return;
    }
    if (req.method === 'GET' && url === '/works') {
      serveFile(res, path.join(PUBLIC_DIR, 'works.html'));
      return;
    }
    if (req.method === 'GET' && url === '/works.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'works.js'));
      return;
    }
    if (req.method === 'GET' && url === '/sites') {
      if (!(await isAdmin(currentUser(req).id))) {
        res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      serveFile(res, path.join(PUBLIC_DIR, 'sites.html'));
      return;
    }
    if (req.method === 'GET' && url === '/sites.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'sites.js'));
      return;
    }
    if (req.method === 'GET' && url === '/logs') {
      if (!(await isAdmin(currentUser(req).id))) {
        res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      serveFile(res, path.join(PUBLIC_DIR, 'logs.html'));
      return;
    }
    if (req.method === 'GET' && url === '/logs.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'logs.js'));
      return;
    }
    if (req.method === 'GET' && url === '/alerts') {
      if (!(await isAdmin(currentUser(req).id))) {
        res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      serveFile(res, path.join(PUBLIC_DIR, 'alerts.html'));
      return;
    }
    if (req.method === 'GET' && url === '/alerts.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'alerts.js'));
      return;
    }
    if (req.method === 'GET' && url === '/report-excel.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'report-excel.js'));
      return;
    }
    if (req.method === 'GET' && url === '/account') {
      serveFile(res, path.join(PUBLIC_DIR, 'account.html'));
      return;
    }
    if (req.method === 'GET' && url === '/account.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'account.js'));
      return;
    }
    if (req.method === 'GET' && url === '/save-folder.js') {
      serveFile(res, path.join(PUBLIC_DIR, 'save-folder.js'));
      return;
    }
    if (req.method === 'GET' && url === '/api/image') {
      const imageUrl = new URL(req.url, 'http://local').searchParams.get('url') || '';
      const image = await fetchRemoteImage(imageUrl);
      send(res, 200, image.buffer, {
        'Content-Type': image.mime,
        'Content-Length': String(image.buffer.length),
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      return;
    }
    if (req.method === 'GET' && url === '/api/me') {
      const token = cookieValue(req, 'mb_session');
      const info = await accountInfo(currentUser(req).id);
      // 계정이 지워졌으면 로그인을 끊습니다.
      if (!info) {
        destroySession(token);
        sendJson(res, 401, { error: '로그인이 필요합니다.' }, { 'Set-Cookie': sessionCookie('') });
        return;
      }
      sendJson(res, 200, { account: info });
      return;
    }
    if (req.method === 'POST' && url === '/api/me/password') {
      const ip = clientIp(req);
      if (tooManyAttempts(ip)) {
        sendJson(res, 429, { error: '시도가 너무 많습니다. 잠시 뒤 다시 해 주세요.' });
        return;
      }
      const user = currentUser(req);
      const body = await jsonBody(req);
      try {
        await changeOwnPassword(user.id, body.current, body.next, body.again);
      } catch (error) {
        if (error?.status === 403) noteFailure(ip);
        throw error;
      }
      // 다른 곳에서 로그인해 둔 화면은 끊고, 지금 화면만 남깁니다.
      destroySessionsFor(user.id, cookieValue(req, 'mb_session'));
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'GET' && url === '/api/me/share') {
      const user = currentUser(req);
      sendJson(res, 200, { viewers: await getAccountShare(user.id) });
      return;
    }
    if (req.method === 'POST' && url === '/api/me/share') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      sendJson(res, 200, { viewers: await setAccountShare(user.id, body.ids) });
      return;
    }
    if (req.method === 'GET' && url === '/api/colleagues') {
      sendJson(res, 200, { items: await listColleagueNames() });
      return;
    }
    if (req.method === 'GET' && url === '/api/accounts') {
      await requireAdmin(req);
      sendJson(res, 200, { items: await listAccounts() });
      return;
    }
    if (req.method === 'POST' && url === '/api/accounts') {
      await requireAdmin(req);
      sendJson(res, 200, { account: await createAccount(await jsonBody(req)) });
      return;
    }
    const accountPassword = url.match(/^\/api\/accounts\/([a-z0-9_-]{1,40})\/password$/);
    if (req.method === 'POST' && accountPassword) {
      const admin = await requireAdmin(req);
      const body = await jsonBody(req);
      const id = await resetPassword(accountPassword[1], body.password, body.again);
      // 관리자가 자기 비밀번호를 여기서 바꾸면 지금 화면은 남깁니다.
      destroySessionsFor(id, id === admin.id ? cookieValue(req, 'mb_session') : '');
      sendJson(res, 200, { ok: true });
      return;
    }
    const accountId = url.match(/^\/api\/accounts\/([a-z0-9_-]{1,40})$/);
    if (req.method === 'DELETE' && accountId) {
      const admin = await requireAdmin(req);
      const id = await deleteAccount(accountId[1], admin.id);
      destroySessionsFor(id);
      sendJson(res, 200, { ok: true });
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
        style: isStyleConfigured(),
        historyError: getSupabaseConfigError()
      });
      return;
    }
    if (req.method === 'GET' && url === '/api/style') {
      sendJson(res, 200, await readHouseStyle());
      return;
    }
    if (req.method === 'PUT' && url === '/api/style') {
      const user = currentUser(req);
      sendJson(res, 200, await saveHouseStyle(user.id, await jsonBody(req)));
      return;
    }
    if (req.method === 'POST' && url === '/api/style/apply') {
      const user = currentUser(req);
      sendJson(res, 200, await restyleCopy(user.id, await jsonBody(req)));
      return;
    }
    if (req.method === 'POST' && url === '/api/style/preset') {
      const user = currentUser(req);
      sendJson(res, 200, await createHouseStylePreset(user.id, await jsonBody(req)));
      return;
    }
    if (req.method === 'POST' && url === '/api/style/select') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      sendJson(res, 200, await selectHouseStylePreset(user.id, body.id));
      return;
    }
    if (req.method === 'DELETE' && url === '/api/style/preset') {
      const user = currentUser(req);
      sendJson(res, 200, await deleteHouseStylePreset(user.id, new URL(req.url, 'http://local').searchParams.get('id') || ''));
      return;
    }
    if (req.method === 'GET' && url === '/api/sites') {
      await requireAdmin(req);
      sendJson(res, 200, { sites: await refreshSiteProfiles() });
      return;
    }
    if (req.method === 'POST' && url === '/api/sites/learn') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      const pageUrl = String(body.url || '').trim();
      if (!pageUrl || pageUrl.length > 2000) {
        sendJson(res, 400, { error: '상품 페이지 주소를 입력해 주세요.' });
        return;
      }
      await refreshSiteProfiles();
      const inspected = await learnFromSite({
        url: pageUrl,
        openBrowser: studioBrowser
      });
      const host = hostOf(inspected.pageUrl);
      if (!host) {
        sendJson(res, 400, { error: '상품 페이지 주소에서 사이트 이름을 읽지 못했습니다.' });
        return;
      }
      const fields = inspected.fields && typeof inspected.fields === 'object' ? inspected.fields : {};
      const brand = siteProfile(inspected.pageUrl)?.brand || host;
      const saved = await saveSiteProfile(user.id, {
        sampleUrl: inspected.pageUrl,
        fields,
        brand,
        note: '상품 가져오기에서 학습'
      });
      sendJson(res, 200, {
        host,
        followed: Boolean(inspected.followed),
        fields: Object.keys(fields),
        profile: saved.profile
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/sites/preview') {
      await requireAdmin(req);
      const body = await jsonBody(req);
      const pageUrl = String(body.url || '').trim();
      if (!pageUrl || pageUrl.length > 2000) {
        sendJson(res, 400, { error: '상품 페이지 주소를 입력해 주세요.' });
        return;
      }
      const inspected = await learnFromSite({
        url: pageUrl,
        openBrowser: studioBrowser
      });
      await refreshSiteProfiles();
      sendJson(res, 200, {
        ...inspected,
        host: hostOf(inspected.pageUrl),
        profile: siteProfile(inspected.pageUrl)
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/sites') {
      const user = await requireAdmin(req);
      const body = await jsonBody(req);
      sendJson(res, 200, await saveSiteProfile(user.id, {
        sampleUrl: body.url,
        fields: body.fields,
        note: body.note,
        brand: body.brand
      }));
      return;
    }
    if (req.method === 'DELETE' && url === '/api/sites') {
      await requireAdmin(req);
      await deleteSiteProfile(new URL(req.url, 'http://local').searchParams.get('host') || '');
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'GET' && url === '/api/excel-logs') {
      await requireAdmin(req);
      sendJson(res, 200, { items: await listExcelLogs() });
      return;
    }
    if (req.method === 'GET' && url === '/api/fetch-alerts') {
      await requireAdmin(req);
      sendJson(res, 200, { items: await listFetchAlerts() });
      return;
    }
    if (req.method === 'POST' && url === '/api/fetch-alerts/done') {
      const admin = await requireAdmin(req);
      const body = await jsonBody(req);
      sendJson(res, 200, await markFetchAlertDone(body.id, admin.id));
      return;
    }
    if (req.method === 'POST' && url === '/api/fetch-alerts') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      const pageUrl = String(body.url || '').trim();
      const typedCode = String(body.code || '').trim().slice(0, 40);
      if (!pageUrl || pageUrl.length > 2000) {
        sendJson(res, 400, { error: '상품 페이지 주소를 입력해 주세요.' });
        return;
      }
      const held = peekHeldSource(user.id, typedCode, pageUrl);
      const product = held?.product || (body.product && typeof body.product === 'object' ? body.product : {});
      const learnedFields = Array.isArray(body.learnedFields) ? body.learnedFields : [];
      const learnError = String(body.learnError || '').trim();
      await writeFetchAlert({
        userId: user.id,
        url: pageUrl,
        code: typedCode,
        product,
        learnedFields,
        learnError,
        failure: describeFetchFailure(product, { learnedFields, learnError })
      });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && url === '/api/excel-logs') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      const stage = body.stage === '연결' ? '연결' : '내려받기';
      await writeExcelLog({
        userId: user.id,
        place: body.place,
        scope: body.scope,
        images: body.images === true,
        query: body.query,
        owner: body.owner,
        done: body.done === true,
        page: body.page,
        stage,
        status: '실패',
        error: body.error || (stage === '연결' ? '서버에 연결하지 못했습니다.' : '엑셀 파일을 받지 못했습니다.')
      });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'GET' && url === '/api/works') {
      const user = await requireAdmin(req);
      const params = new URL(req.url, 'http://local').searchParams;
      sendJson(res, 200, await listAllWorks(user.id, params.get('q') || '', params.get('user') || '', {
        completed: params.get('done') === '1',
        page: params.get('page')
      }));
      return;
    }
    if (req.method === 'POST' && url === '/api/works.xlsx') {
      const user = await requireAdmin(req);
      const body = await jsonBody(req);
      const id = beginExcelJob(user.id, 'moonbojang-works', onProgress => exportWorksXlsx(
        user.id,
        String(body.q || ''),
        String(body.user || ''),
        { images: body.images !== false, completed: body.done === true, page: body.page, all: body.all === true, onProgress }
      ), {
        place: '상품 작성 보기',
        images: body.images !== false,
        scope: body.all === true ? '전체' : '이 페이지',
        page: body.all === true ? null : body.page,
        query: body.q,
        owner: body.user,
        done: body.done === true
      });
      sendJson(res, 202, { id });
      return;
    }
    const historyId = url.match(/^\/api\/history\/([0-9a-f-]{36})$/i);
    if (req.method === 'GET' && url === '/api/history') {
      const user = currentUser(req);
      const params = new URL(req.url, 'http://local').searchParams;
      const all = params.get('all') === '1';
      const query = all ? '' : (params.get('q') || '');
      const [items, counts] = await Promise.all([
        listDrafts(user.id, query, {
          limit: all ? 5000 : 50,
          trash: params.get('trash') === '1',
          completed: params.get('done') === '1',
          open: params.get('open') === '1'
        }),
        countDrafts(user.id)
      ]);
      sendJson(res, 200, { items, counts });
      return;
    }
    if (req.method === 'POST' && url === '/api/history.xlsx') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      const picked = Array.isArray(body.ids) ? body.ids : null;
      const id = beginExcelJob(user.id, 'moonbojang-products', onProgress => exportDraftsXlsx(
        user.id,
        String(body.q || ''),
        { images: body.images !== false, ids: picked, onProgress }
      ), {
        place: '내 작업 찾기',
        images: body.images !== false,
        scope: picked ? '선택' : '찾기',
        query: body.q,
        count: picked ? picked.length : undefined
      });
      sendJson(res, 202, { id });
      return;
    }
    const excelJob = url.match(/^\/api\/(?:history|works)\.xlsx\/([0-9a-f-]{36})(\/file)?$/i);
    if (req.method === 'GET' && excelJob) {
      const user = currentUser(req);
      const job = excelJobs.get(excelJob[1]);
      if (!job || job.userId !== user.id) {
        sendJson(res, 404, { error: '엑셀 작업을 찾지 못했습니다.' });
        return;
      }
      if (!excelJob[2]) {
        sendJson(res, 200, {
          percent: job.percent,
          done: job.done,
          error: job.error,
          count: job.done ? job.count : 0,
          photos: job.photos,
          missed: job.missed
        });
        return;
      }
      if (!job.done || !job.file) {
        sendJson(res, 409, { error: job.error || '엑셀 파일을 아직 만들고 있습니다.' });
        return;
      }
      const file = job.file;
      const count = job.count;
      const photos = job.photos;
      const missed = job.missed;
      excelJobs.delete(excelJob[1]);
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()).replace(/-/g, '');
      const prefix = job.filePrefix || 'moonbojang-products';
      send(res, 200, file, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${prefix}-${day}.xlsx"`,
        'Content-Length': String(file.length),
        'Cache-Control': 'no-store',
        'X-Row-Count': String(count),
        'X-Photo-Count': String(photos),
        'X-Photo-Missed': String(missed)
      });
      return;
    }
    if (req.method === 'GET' && url === '/api/history.xlsx') {
      const user = currentUser(req);
      const params = new URL(req.url, 'http://local').searchParams;
      const query = params.get('q') || '';
      const images = params.get('images') !== '0';
      const { file, count, photos, missed } = await exportDraftsXlsx(user.id, query, { images });
      if (!file) {
        sendJson(res, 200, { count: 0 });
        return;
      }
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()).replace(/-/g, '');
      send(res, 200, file, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="moonbojang-products-${day}.xlsx"`,
        'Content-Length': String(file.length),
        'Cache-Control': 'no-store',
        'X-Row-Count': String(count),
        'X-Photo-Count': String(photos),
        'X-Photo-Missed': String(missed)
      });
      return;
    }
    if (req.method === 'GET' && historyId) {
      const user = currentUser(req);
      sendJson(res, 200, { item: await getDraft(user.id, historyId[1]) });
      return;
    }
    if (req.method === 'PATCH' && historyId) {
      const user = currentUser(req);
      const body = await jsonBody(req);
      sendJson(res, 200, { item: await updateDraftFields(user.id, historyId[1], body) });
      return;
    }
    const historyDone = url.match(/^\/api\/history\/([0-9a-f-]{36})\/complete$/i);
    if (req.method === 'POST' && historyDone) {
      const user = currentUser(req);
      const body = await jsonBody(req);
      sendJson(res, 200, { item: await setDraftCompleted(user.id, historyDone[1], body.done === true) });
      return;
    }
    const historyImage = url.match(/^\/api\/history\/([0-9a-f-]{36})\/images\/(\d{1,2})$/i);
    if (req.method === 'GET' && historyImage) {
      const user = currentUser(req);
      const image = await getDraftImage(user.id, historyImage[1], Number(historyImage[2]));
      // 다시 저장하면 주소 뒤의 v 값이 바뀌므로 브라우저가 오래 기억해도 됩니다.
      send(res, 200, image.buffer, {
        'Content-Type': image.mime,
        'Content-Length': String(image.buffer.length),
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(image.name)}`,
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff'
      });
      return;
    }
    if (req.method === 'GET' && url === '/api/bulk/template.xlsx') {
      const file = await bulkTemplate();
      send(res, 200, file, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="moonbojang-bulk-template.xlsx"',
        'Content-Length': String(file.length),
        'Cache-Control': 'no-store'
      });
      return;
    }
    // 올린 양식 파일이나 붙여 넣은 글에서 상품코드와 주소를 읽어 돌려줍니다. 가져오기는 화면이 한 줄씩 요청합니다.
    if (req.method === 'POST' && url === '/api/bulk/rows') {
      const raw = await readBody(req);
      if (raw.length > BULK_MAX_BYTES) {
        sendJson(res, 413, { error: '내용이 너무 큽니다. 상품코드와 페이지 주소만 적어 올려 주세요.' });
        return;
      }
      const pasted = String(req.headers['content-type'] || '').toLowerCase().startsWith('text/plain');
      const rows = pasted ? readBulkText(raw.toString('utf8')) : await readBulkFile(raw);
      sendJson(res, 200, { rows, limit: BULK_MAX_ROWS });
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
    if (req.method === 'POST' && (url === '/api/history/trash' || url === '/api/history/restore')) {
      const user = currentUser(req);
      const body = await jsonBody(req);
      const count = url.endsWith('/trash')
        ? await moveDraftsToTrash(user.id, body.ids)
        : await restoreDrafts(user.id, body.ids);
      sendJson(res, 200, { count });
      return;
    }
    if (req.method === 'DELETE' && historyId) {
      const user = currentUser(req);
      await deleteDraft(user.id, historyId[1]);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && url === '/api/source') {
      const raw = await readBody(req);
      let body;
      try { body = JSON.parse(raw.toString('utf8') || '{}'); }
      catch { sendJson(res, 400, { error: 'JSON 형식이 아닙니다.' }); return; }
      const pageUrl = String(body.url || '').trim();
      if (!pageUrl || pageUrl.length > 2000) {
        sendJson(res, 400, { error: '상품 페이지 주소를 입력해 주세요.' });
        return;
      }
      const draftId = typeof body.draftId === 'string' && /^[0-9a-f-]{36}$/i.test(body.draftId) ? body.draftId : '';
      const typedCode = String(body.code || '').trim().slice(0, 40);
      const product = await fetchProductPage({
        url: pageUrl,
        typedCode,
        openBrowser: studioBrowser
      });
      // 제품명은 페이지에 적힌 그대로 둡니다. 글은 저장한 말투로 다듬고, 다듬지 않은 영어·일본어 항목은 한글로 옮긴 뒤에만 저장합니다.
      const styled = await applyHouseStyle(product, await readHouseStyle());
      const translated = await fieldsToKorean(product, ['size', 'material', 'origin', 'intro', 'features', 'usage']);
      product.styled = styled.applied;
      product.styleNotes = styled.notes;
      product.translated = !styled.applied && translated.length > 0;
      product.brand = siteProfile(pageUrl)?.brand || '';

      const user = currentUser(req);
      const incomplete = collectionIncomplete(product);
      if (incomplete) {
        rememberHeldSource(user.id, typedCode, pageUrl, { product, typedCode, pageUrl, draftId });
        sendJson(res, 200, { product, saved: null, saveError: '', incomplete: true, held: true });
        return;
      }

      const { saved, saveError } = await saveFetchedProduct(user.id, product, { typedCode, pageUrl, draftId });
      // 일괄 업로드는 한 화면에 상품이 많이 쌓이므로 사진을 통째로 내려보내지 않고, 저장된 사진의 주소만 돌려줍니다.
      if (body.lean === true) leanImages(product, saved);
      sendJson(res, 200, { product, saved, saveError, incomplete: false });
      return;
    }
    if (req.method === 'POST' && url === '/api/source/commit') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      const pageUrl = String(body.url || '').trim();
      const typedCode = String(body.code || '').trim().slice(0, 40);
      const draftId = typeof body.draftId === 'string' && /^[0-9a-f-]{36}$/i.test(body.draftId) ? body.draftId : '';
      const held = takeHeldSource(user.id, typedCode, pageUrl);
      if (!held) {
        sendJson(res, 400, { error: '저장할 수집 결과가 없습니다. 다시 가져와 주세요.' });
        return;
      }
      const product = held.product;
      const { saved, saveError } = await saveFetchedProduct(user.id, product, {
        typedCode: held.typedCode,
        pageUrl: held.pageUrl,
        draftId: draftId || held.draftId
      });
      if (body.lean === true) leanImages(product, saved);
      sendJson(res, 200, { product, saved, saveError, incomplete: false });
      return;
    }
    if (req.method === 'POST' && url === '/api/source/discard') {
      const user = currentUser(req);
      const body = await jsonBody(req);
      const pageUrl = String(body.url || '').trim();
      const typedCode = String(body.code || '').trim().slice(0, 40);
      takeHeldSource(user.id, typedCode, pageUrl);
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

refreshSiteProfiles()
  .catch(error => console.error(error))
  .finally(() => {
    server.listen(PORT, HOST, () => {
      console.log(`문보장 상품상세 작업실: http://localhost:${PORT}`);
    });
  });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await closeBrowser();
    server.close(() => process.exit(0));
  });
}
