// 서버 전용 Supabase 연결. Service Role은 클라이언트에 내려가지 않습니다.
import { createClient } from '@supabase/supabase-js';

const BUCKET = 'mb-detail-images';
const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

let tlsApplied = false;

export function isSupabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseConfigError() {
  const missing = [];
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) missing.push('NEXT_PUBLIC_SUPABASE_URL');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!missing.length) return null;
  return `Supabase 환경 변수가 없습니다: ${missing.join(', ')}. .env.local을 만든 뒤 서버를 다시 시작하세요.`;
}

function tlsInsecure() {
  const value = String(process.env.SUPABASE_SSL_VERIFY || '').trim().toLowerCase();
  return value === '0' || value === 'false' || value === 'no' || value === 'off';
}

function applyTlsBypass() {
  if (tlsApplied || !tlsInsecure()) return;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  tlsApplied = true;
  console.warn('[supabase] SUPABASE_SSL_VERIFY=0 — TLS 인증서 검증을 생략합니다.');
}

export function formatSupabaseError(error) {
  const message = String(error?.message || error || '');
  const normalized = message.toLowerCase();
  if (normalized.includes('could not find the table') || normalized.includes('schema cache') || normalized.includes('mb_detail_')) {
    return '작성 이력 테이블이 없습니다. Supabase SQL Editor에서 supabase/migrations/001_mb_detail_drafts.sql을 실행한 뒤 API schema를 새로고침하세요.';
  }
  if (normalized.includes('bucket') || normalized.includes('mb-detail-images')) {
    return '사진 보관 버킷이 없습니다. supabase/migrations/001_mb_detail_drafts.sql을 실행하세요.';
  }
  if (
    normalized.includes('fetch failed') ||
    normalized.includes('certificate') ||
    normalized.includes('ssl') ||
    normalized.includes('econnrefused') ||
    normalized.includes('enotfound') ||
    normalized.includes('timeout')
  ) {
    return 'Supabase에 연결할 수 없습니다. 회사망이면 .env.local에 SUPABASE_SSL_VERIFY=0을 넣고 서버를 다시 시작하세요.';
  }
  return message || 'Supabase 요청을 처리하지 못했습니다.';
}

export function client() {
  if (!isSupabaseConfigured()) {
    throw Object.assign(new Error(getSupabaseConfigError()), { status: 503 });
  }
  applyTlsBypass();
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function fail(error, status = 500) {
  const wrapped = new Error(formatSupabaseError(error));
  wrapped.status = error?.status || status;
  throw wrapped;
}

function parseDataUrl(src) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(String(src || ''));
  if (!match) return null;
  const mime = match[1].toLowerCase();
  if (!ALLOWED_MIME.has(mime)) return null;
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;
  return { mime, buffer };
}

function safeFileName(name, index) {
  const base = String(name || `image-${index + 1}`)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return base || `image-${index + 1}`;
}

async function ownedDraft(supabase, userId, id) {
  const { data, error } = await supabase
    .from('mb_detail_drafts')
    .select('id')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) fail(error);
  return data;
}

async function imagePaths(supabase, userId, draftId) {
  const { data, error } = await supabase
    .from('mb_detail_images')
    .select('storage_path')
    .eq('draft_id', draftId)
    .eq('user_id', userId);
  if (error) fail(error);
  return (data || []).map(row => row.storage_path).filter(Boolean);
}

async function removeImages(supabase, userId, draftId) {
  const paths = await imagePaths(supabase, userId, draftId);
  if (paths.length) {
    const removed = await supabase.storage.from(BUCKET).remove(paths);
    if (removed.error) fail(removed.error);
  }
  const deleted = await supabase.from('mb_detail_images').delete().eq('draft_id', draftId).eq('user_id', userId);
  if (deleted.error) fail(deleted.error);
}

function searchTerm(value) {
  return String(value || '')
    .trim()
    .slice(0, 120)
    .replace(/["\\*,()]/g, '')
    .replace(/[%_]/g, match => `\\${match}`);
}

const ACCOUNT_ID = /^[a-z][a-z0-9_-]{2,19}$/;

const SHARE_KIND = 'account-share';
const HIDDEN_KINDS = new Set(['account-share', 'site-profile', 'house-style', 'excel-log', 'fetch-alert']);

function viewerIds(input) {
  const raw = Array.isArray(input?.viewers) ? input.viewers : [];
  return [...new Set(raw.map(id => String(id || '').trim().toLowerCase()).filter(id => ACCOUNT_ID.test(id)))];
}

async function ownersSharingWith(supabase, userId) {
  const { data, error } = await supabase
    .from('mb_detail_drafts')
    .select('user_id, input')
    .eq('input->>kind', SHARE_KIND);
  if (error) fail(error);
  return (data || [])
    .filter(row => row.user_id !== userId && viewerIds(row.input).includes(userId))
    .map(row => row.user_id);
}

function canRead(row, userId, owners) {
  if (!row || HIDDEN_KINDS.has(row.input?.kind)) return false;
  if (row.user_id === userId) return true;
  if (row.input?.deletedAt) return false;
  return owners.includes(row.user_id);
}

async function viewerIsAdmin(supabase, userId) {
  const { data, error } = await supabase.from('mb_detail_accounts').select('role').eq('id', userId).maybeSingle();
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return false;
    fail(error);
  }
  return data?.role === 'admin';
}

async function mayRead(supabase, row, userId) {
  if (!row || HIDDEN_KINDS.has(row.input?.kind)) return false;
  const owners = await ownersSharingWith(supabase, userId);
  if (canRead(row, userId, owners)) return true;
  return viewerIsAdmin(supabase, userId);
}

async function shareRows(supabase, userId) {
  const { data, error } = await supabase
    .from('mb_detail_drafts')
    .select('id, input')
    .eq('user_id', userId)
    .eq('input->>kind', SHARE_KIND);
  if (error) fail(error);
  return data || [];
}

function draftSearch(supabase, rawQuery, columns = 'id, user_id, title, updated_at, input, copy') {
  const term = searchTerm(rawQuery);
  let query = supabase
    .from('mb_detail_drafts')
    .select(columns)
    .order('updated_at', { ascending: false });
  if (term) {
    const pattern = `"%${term}%"`;
    query = query.or([
      `title.ilike.${pattern}`,
      `input->>code.ilike.${pattern}`,
      `input->>brand.ilike.${pattern}`,
      `input->>name.ilike.${pattern}`,
      `input->>size.ilike.${pattern}`,
      `input->>material.ilike.${pattern}`,
      `input->>origin.ilike.${pattern}`,
      `input->>intro.ilike.${pattern}`,
      `input->>features.ilike.${pattern}`,
      `input->>usage.ilike.${pattern}`,
      `input->>sources.ilike.${pattern}`,
      `copy->>name.ilike.${pattern}`
    ].join(','));
  }
  return query;
}

function applyDone(query, { completed = false, open = false } = {}) {
  if (completed) return query.not('input->>completedAt', 'is', null);
  if (open) return query.filter('input->>completedAt', 'is', null);
  return query;
}

function ownQuery(supabase, userId, rawQuery, { trash = false, completed = false, open = false } = {}) {
  let query = draftSearch(supabase, rawQuery).eq('user_id', userId).filter('input->>kind', 'is', null);
  query = trash
    ? query.not('input->>deletedAt', 'is', null)
    : query.filter('input->>deletedAt', 'is', null);
  return applyDone(query, { completed, open });
}

function sharedQuery(supabase, ownerIds, rawQuery, { completed = false, open = false } = {}) {
  const query = draftSearch(supabase, rawQuery)
    .in('user_id', ownerIds)
    .filter('input->>deletedAt', 'is', null)
    .filter('input->>kind', 'is', null);
  return applyDone(query, { completed, open });
}

async function collectRows(supabase, userId, rawQuery, { limit, trash, completed, open }) {
  if (trash) {
    const { data, error } = await ownQuery(supabase, userId, rawQuery, { trash: true }).limit(limit);
  if (error) fail(error);
    return data || [];
  }
  const owners = await ownersSharingWith(supabase, userId);
  const done = { completed, open: open === true && completed !== true };
  const own = ownQuery(supabase, userId, rawQuery, done).limit(limit);
  const shared = owners.length
    ? sharedQuery(supabase, owners, rawQuery, done).limit(limit)
    : Promise.resolve({ data: [], error: null });
  const [ownResult, sharedResult] = await Promise.all([own, shared]);
  if (ownResult.error) fail(ownResult.error);
  if (sharedResult.error) fail(sharedResult.error);
  return [...(ownResult.data || []), ...(sharedResult.data || [])]
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, limit);
}

function draftItem(row, viewerId) {
  const input = row.input || {};
  return {
    id: row.id,
    title: row.title || input.name || input.code || row.copy?.name || '이름 없는 상품',
    code: input.code || '',
    brand: input.brand || '',
    name: input.name || '',
    size: input.size || '',
    material: input.material || '',
    origin: input.origin || '',
    intro: input.intro || '',
    features: input.features || '',
    usage: input.usage || '',
    url: Array.isArray(input.sources) ? (input.sources.find(source => source?.url)?.url || '') : '',
    imageNames: Array.isArray(input.imageNames) ? input.imageNames.filter(name => typeof name === 'string') : [],
    imageSources: Array.isArray(input.imageSources) ? input.imageSources.filter(source => typeof source === 'string') : [],
    owner: row.user_id || '',
    mine: row.user_id === viewerId,
    completed: Boolean(input.completedAt),
    updated_at: row.updated_at
  };
}

// 목록에 붙일 작은 사진 주소입니다. 원본은 화면이 그 줄을 보여줄 때 받습니다.
function listImages(rows, updatedAt) {
  if (!rows.length) return [];
  const latest = rows.map(row => saveStamp(row.storage_path)).sort().pop();
  const version = Date.parse(updatedAt) || 0;
  return rows
    .filter(row => saveStamp(row.storage_path) === latest)
    .sort((a, b) => a.sort_order - b.sort_order)
    .slice(0, MAX_IMAGES)
    .map(row => ({
      name: row.file_name || '',
      src: `/api/history/${row.draft_id}/images/${row.sort_order}?v=${version}`
  }));
}

export async function listDrafts(userId, rawQuery = '', options = {}) {
  const supabase = client();
  const limit = Math.min(Math.max(Number(options.limit) || 50, 1), 5000);
  const data = await collectRows(supabase, userId, rawQuery, {
    limit,
    trash: options.trash === true,
    completed: options.completed === true && options.trash !== true,
    open: options.open === true && options.trash !== true && options.completed !== true
  });
  const items = data.map(row => draftItem(row, userId));
  if (!items.length) return items;
  const images = await supabase
    .from('mb_detail_images')
    .select('draft_id, file_name, sort_order, storage_path')
    .in('draft_id', items.map(item => item.id));
  if (images.error) fail(images.error);
  const byDraft = new Map();
  for (const row of images.data || []) {
    if (!byDraft.has(row.draft_id)) byDraft.set(row.draft_id, []);
    byDraft.get(row.draft_id).push(row);
  }
  for (const item of items) {
    item.images = listImages(byDraft.get(item.id) || [], item.updated_at).map((image, index) => ({
      ...image,
      remote: item.imageSources[index] || ''
    }));
  }
  return items;
}

const WORKS_PAGE = 20;

function worksWindow(total, rawPage) {
  const pages = Math.max(1, Math.ceil(total / WORKS_PAGE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(rawPage, 10) || 1));
  const from = (page - 1) * WORKS_PAGE;
  return { page, pages, pageSize: WORKS_PAGE, from, to: Math.min(total, from + WORKS_PAGE) };
}

async function worksIndex(supabase, rawQuery, owner, completed) {
  let query = draftSearch(supabase, rawQuery, 'id, user_id')
    .filter('input->>kind', 'is', null)
    .filter('input->>deletedAt', 'is', null);
  query = applyDone(query, { completed: completed === true });
  const { data, error } = await query.limit(5000);
  if (error) fail(error);
  const rows = data || [];
  const names = new Map((await listColleagueNames()).map(account => [account.id, account.name]));
  const counts = new Map();
  for (const row of rows) counts.set(row.user_id, (counts.get(row.user_id) || 0) + 1);
  const users = [...names.keys(), ...counts.keys()]
    .filter((id, index, all) => all.indexOf(id) === index)
    .sort((a, b) => a.localeCompare(b))
    .map(id => ({ id, name: names.get(id) || '', count: counts.get(id) || 0 }));
  const matched = owner ? rows.filter(row => row.user_id === owner) : rows;
  return { matched, names, users };
}

async function draftsInOrder(supabase, ids) {
  if (!ids.length) return [];
  const byId = new Map();
  for (let from = 0; from < ids.length; from += 80) {
    const chunk = ids.slice(from, from + 80);
    const { data, error } = await supabase
      .from('mb_detail_drafts')
      .select('id, user_id, title, updated_at, input, copy')
      .in('id', chunk);
    if (error) fail(error);
    for (const row of data || []) byId.set(row.id, row);
  }
  return ids.map(id => byId.get(id)).filter(Boolean);
}

export async function listAllWorks(viewerId, rawQuery = '', ownerId = '', { completed = false, page = 1 } = {}) {
  const supabase = client();
  if (!(await viewerIsAdmin(supabase, viewerId))) {
    throw Object.assign(new Error('관리자만 쓸 수 있습니다.'), { status: 403 });
  }
  const owner = String(ownerId || '').trim().toLowerCase();
  if (owner && !ACCOUNT_ID.test(owner)) throw Object.assign(new Error('사용자를 다시 골라 주세요.'), { status: 400 });
  const { matched, users } = await worksIndex(supabase, rawQuery, owner, completed);
  const window = worksWindow(matched.length, page);
  const shown = (await draftsInOrder(supabase, matched.slice(window.from, window.to).map(row => row.id)))
    .map(row => draftItem(row, viewerId));
  if (shown.length) {
    const images = await supabase
      .from('mb_detail_images')
      .select('draft_id, file_name, sort_order, storage_path')
      .in('draft_id', shown.map(item => item.id));
    if (images.error) fail(images.error);
    const byDraft = new Map();
    for (const row of images.data || []) {
      if (!byDraft.has(row.draft_id)) byDraft.set(row.draft_id, []);
      byDraft.get(row.draft_id).push(row);
    }
    for (const item of shown) {
      item.images = listImages(byDraft.get(item.id) || [], item.updated_at).map((image, index) => ({
        ...image,
        remote: item.imageSources[index] || ''
      }));
    }
  }
  return { total: matched.length, page: window.page, pages: window.pages, pageSize: window.pageSize, users, items: shown };
}

async function countScoped(supabase, userIds, { trash = false, completed = false, open = false } = {}) {
  if (!userIds.length) return 0;
  let query = supabase
    .from('mb_detail_drafts')
    .select('id', { count: 'exact', head: true })
    .in('user_id', userIds)
    .filter('input->>kind', 'is', null);
  query = trash
    ? query.not('input->>deletedAt', 'is', null)
    : query.filter('input->>deletedAt', 'is', null);
  query = applyDone(query, { completed, open });
  const result = await query;
  if (result.error) fail(result.error);
  return result.count || 0;
}

export async function countDrafts(userId) {
  const supabase = client();
  const owners = await ownersSharingWith(supabase, userId);
  const [openOwn, openShared, doneOwn, doneShared, trash] = await Promise.all([
    countScoped(supabase, [userId], { open: true }),
    countScoped(supabase, owners, { open: true }),
    countScoped(supabase, [userId], { completed: true }),
    countScoped(supabase, owners, { completed: true }),
    countScoped(supabase, [userId], { trash: true })
  ]);
  return { active: openOwn + openShared, completed: doneOwn + doneShared, trash };
}

export async function listColleagueNames() {
  const supabase = client();
  const { data, error } = await supabase.from('mb_detail_accounts').select('id, name').order('id', { ascending: true });
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return [];
    fail(error);
  }
  return (data || [])
    .filter(row => ACCOUNT_ID.test(row.id))
    .map(row => ({ id: row.id, name: String(row.name || '').trim() }));
}

export async function getAccountShare(userId) {
  const rows = await shareRows(client(), userId);
  return viewerIds(rows[0]?.input);
}

export async function setAccountShare(userId, rawIds) {
  const supabase = client();
  const wanted = [...new Set((Array.isArray(rawIds) ? rawIds : []).map(value => String(value || '').trim().toLowerCase()))];
  if (wanted.length > 20) throw Object.assign(new Error('함께 볼 사람은 20명까지 고를 수 있습니다.'), { status: 400 });
  if (wanted.some(value => !ACCOUNT_ID.test(value) || value === userId)) {
    throw Object.assign(new Error('함께 볼 계정을 다시 골라 주세요.'), { status: 400 });
  }
  const known = new Set((await listColleagueNames()).map(account => account.id));
  if (wanted.some(value => !known.has(value))) throw Object.assign(new Error('없는 계정입니다.'), { status: 400 });
  const rows = await shareRows(supabase, userId);
  const input = { kind: SHARE_KIND, viewers: wanted };
  const now = new Date().toISOString();
  if (rows[0]) {
    const updated = await supabase
      .from('mb_detail_drafts')
      .update({ title: '계정 공유 설정', input, updated_at: now })
      .eq('id', rows[0].id)
      .eq('user_id', userId);
    if (updated.error) fail(updated.error);
    const extra = rows.slice(1).map(row => row.id);
    if (extra.length) {
      const removed = await supabase.from('mb_detail_drafts').delete().eq('user_id', userId).in('id', extra);
      if (removed.error) fail(removed.error);
    }
  } else {
    const inserted = await supabase.from('mb_detail_drafts').insert({
      user_id: userId,
      title: '계정 공유 설정',
      input,
      copy: {}
    });
    if (inserted.error) fail(inserted.error);
  }
  return wanted;
}

const SHEET_MAX = 5000;
// 사진 원본을 그대로 넣기 때문에 한 파일에 담는 사진 용량을 묶어 둡니다.
const SHEET_IMAGE_BYTES = 200 * 1024 * 1024;
const SHEET_IMAGE_EXT = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/gif': 'gif' };
// 추가사진 열은 사용방법 뒤에, 찾은 작업 가운데 사진이 가장 많은 것에 맞춰 붙입니다.
const SHEET_HEAD = [
  ['상품코드', 'code', 18],
  ['브랜드', 'brand', 18],
  ['대표사진', 'photo0', 15],
  ['제품명', 'name', 30],
  ['사이즈', 'size', 22],
  ['재질', 'material', 26],
  ['제조국', 'origin', 16],
  ['상품소개', 'intro', 60],
  ['주요특징', 'features', 40],
  ['사용방법', 'usage', 40]
];
const SHEET_TAIL = [
  ['페이지 주소', 'url', 40],
  ['저장 일시', 'saved', 18]
];
const PHOTO_CELL = { width: 110, height: 112 };
const PHOTO_BOX = 96;
const EMU_PER_PIXEL = 9525;

function seoulTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' }).format(date);
}

// 칸 안에서 사진 비율이 찌그러지지 않도록 원본 크기를 읽습니다.
function imageSize(buffer, mime) {
  if (mime === 'image/png' && buffer.length > 24) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (mime === 'image/gif' && buffer.length > 10) return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  if (mime === 'image/jpeg') {
    let at = 2;
    while (at + 9 < buffer.length && buffer[at] === 0xff) {
      const marker = buffer[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: buffer.readUInt16BE(at + 7), height: buffer.readUInt16BE(at + 5) };
      }
      at += 2 + buffer.readUInt16BE(at + 2);
    }
  }
  return null;
}

// 보관 경로의 파일 이름은 "저장시각-순번-이름"이라, 앞부분으로 같은 저장분을 가려냅니다.
function saveStamp(storagePath) {
  return String(storagePath).split('/').pop().split('-')[0];
}

// 작업마다 보관된 사진을 대표사진부터 순서대로 찾습니다. 다시 저장한 작업은 마지막 저장분만 씁니다.
async function storedPhotoRows(supabase, userId) {
  const byDraft = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('mb_detail_images')
      .select('draft_id, storage_path, mime_type, sort_order')
      .eq('user_id', userId)
      .order('storage_path', { ascending: true })
      .range(from, from + 999);
    if (error) fail(error);
    for (const row of data || []) {
      if (!byDraft.has(row.draft_id)) byDraft.set(row.draft_id, []);
      byDraft.get(row.draft_id).push(row);
    }
    if (!data || data.length < 1000) break;
  }
  collapsePhotos(byDraft);
  return byDraft;
}

function collapsePhotos(byDraft) {
  for (const [draftId, rows] of byDraft) {
    const latest = rows.map(row => saveStamp(row.storage_path)).sort().pop();
    byDraft.set(
      draftId,
      rows
        .filter(row => saveStamp(row.storage_path) === latest)
        .sort((a, b) => a.sort_order - b.sort_order)
        .slice(0, MAX_IMAGES)
    );
  }
}

async function photosForDrafts(supabase, draftIds) {
  const byDraft = new Map();
  for (let from = 0; from < draftIds.length; from += 200) {
    const chunk = draftIds.slice(from, from + 200);
    const { data, error } = await supabase
      .from('mb_detail_images')
      .select('draft_id, storage_path, mime_type, sort_order')
      .in('draft_id', chunk);
    if (error) fail(error);
    for (const row of data || []) {
      if (!byDraft.has(row.draft_id)) byDraft.set(row.draft_id, []);
      byDraft.get(row.draft_id).push(row);
    }
  }
  collapsePhotos(byDraft);
  return byDraft;
}

async function inBatches(list, size, work) {
  for (let from = 0; from < list.length; from += size) {
    await Promise.all(list.slice(from, from + size).map(work));
  }
}

async function downloadSheetPhotos(supabase, items, stored, report) {
  const photos = new Map();
  let missed = 0;
  const jobs = [];
  for (const item of items) {
    const rows = stored.get(item.id) || [];
    missed += Math.max(0, item.imageNames.length - rows.length);
    rows.forEach((row, slot) => jobs.push({ item, row, slot }));
  }
  jobs.sort((a, b) => Math.min(a.slot, 1) - Math.min(b.slot, 1));
  let budget = SHEET_IMAGE_BYTES;
  let finished = 0;
  await inBatches(jobs, 6, async ({ item, row, slot }) => {
    try {
      const extension = SHEET_IMAGE_EXT[row.mime_type];
      if (!extension || budget <= 0) {
        missed += 1;
        return;
      }
      const downloaded = await supabase.storage.from(BUCKET).download(row.storage_path);
      if (downloaded.error) {
        missed += 1;
        return;
      }
      const buffer = Buffer.from(await downloaded.data.arrayBuffer());
      if (buffer.length > budget) {
        missed += 1;
        return;
      }
      budget -= buffer.length;
      photos.set(`${item.id}:${slot}`, { buffer, extension, size: imageSize(buffer, row.mime_type) });
    } catch {
      missed += 1;
    } finally {
      finished += 1;
      report(jobs.length ? 8 + (finished / jobs.length) * 80 : 88);
    }
  });
  return { photos, missed };
}

async function productWorkbook(items, photos, images, leading = []) {
  let extraCount = 0;
  if (images) {
    for (const key of photos.keys()) extraCount = Math.max(extraCount, Number(key.split(':')[1]));
  }
  const columns = [
    ...leading,
    ...(images ? SHEET_HEAD : SHEET_HEAD.filter(([, key]) => key !== 'photo0')),
    ...(images ? Array.from({ length: extraCount }, (_, at) => [`추가사진 ${at + 1}`, `photo${at + 1}`, 15]) : []),
    ...SHEET_TAIL
  ];
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('상품', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map(([header, key, width]) => ({ header, key, width }));
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).alignment = { vertical: 'middle' };
  items.forEach((item, index) => {
    const row = sheet.addRow({ ...item, saved: seoulTime(item.updated_at) });
    row.alignment = { vertical: 'top', wrapText: true };
    if (!images) return;
    for (let slot = 0; slot <= extraCount; slot += 1) {
      const photo = photos.get(`${item.id}:${slot}`);
      if (!photo) continue;
      row.height = PHOTO_CELL.height * 0.75;
      const ratio = photo.size && photo.size.width && photo.size.height ? photo.size.width / photo.size.height : 1;
      const width = Math.max(8, Math.round(ratio >= 1 ? PHOTO_BOX : PHOTO_BOX * ratio));
      const height = Math.max(8, Math.round(ratio >= 1 ? PHOTO_BOX / ratio : PHOTO_BOX));
      sheet.addImage(book.addImage({ buffer: photo.buffer, extension: photo.extension }), {
        tl: {
          nativeCol: columns.findIndex(([, key]) => key === `photo${slot}`),
          nativeColOff: Math.round((PHOTO_CELL.width - width) / 2) * EMU_PER_PIXEL,
          nativeRow: index + 1,
          nativeRowOff: Math.round((PHOTO_CELL.height - height) / 2) * EMU_PER_PIXEL
        },
        ext: { width, height },
        editAs: 'oneCell'
      });
    }
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}

// 찾은 작업 전체를 엑셀 파일로 만듭니다. images가 꺼지면 사진 칸과 사진 파일을 넣지 않습니다.
function chosenDraftIds(rawIds) {
  const ids = [];
  const seen = new Set();
  for (const value of Array.isArray(rawIds) ? rawIds : []) {
    const id = String(value || '').trim();
    const key = id.toLowerCase();
    if (!/^[0-9a-f-]{36}$/i.test(id) || seen.has(key)) continue;
    seen.add(key);
    ids.push(id);
    if (ids.length >= SHEET_MAX) break;
  }
  return ids;
}

export async function exportDraftsXlsx(userId, rawQuery = '', { images = true, ids = null, onProgress = () => {} } = {}) {
  const report = percent => onProgress(Math.max(0, Math.min(100, Math.round(percent))));
  report(2);
  const supabase = client();
  let items;
  if (Array.isArray(ids)) {
    const wanted = chosenDraftIds(ids);
    const owners = await ownersSharingWith(supabase, userId);
    const rows = await draftsInOrder(supabase, wanted);
    items = rows
      .filter(row => canRead(row, userId, owners) && !row.input?.deletedAt)
      .map(row => draftItem(row, userId));
  } else {
    items = (await collectRows(supabase, userId, rawQuery, { limit: SHEET_MAX, trash: false })).map(row => draftItem(row, userId));
  }
  if (!items.length) {
    report(100);
    return { file: null, count: 0, photos: 0, missed: 0 };
  }
  report(8);

  let photos = new Map();
  let missed = 0;
  if (images) {
    // 고른 작업만 받을 때는 그 사진만 가져옵니다. 전체는 대표사진이 먼저 들어가도록 모은 뒤 받습니다.
    const stored = Array.isArray(ids)
      ? await photosForDrafts(supabase, items.map(item => item.id))
      : await storedPhotoRows(supabase, userId);
    if (!Array.isArray(ids)) {
      const sharedIds = items.filter(item => item.owner !== userId).map(item => item.id);
      if (sharedIds.length) {
        const extra = await photosForDrafts(supabase, sharedIds);
        for (const [id, rows] of extra) stored.set(id, rows);
      }
    }
    ({ photos, missed } = await downloadSheetPhotos(supabase, items, stored, report));
  }

  report(90);
  const file = await productWorkbook(items, photos, images);
  report(100);
  return { file, count: items.length, photos: photos.size, missed };
}

const WORKS_LEAD = [
  ['작성자', 'author', 22],
  ['상태', 'state', 10]
];

// 관리자가 상품 작성 보기에서 고른 사용자와 검색에 맞는 작업을 엑셀로 만듭니다.
export async function exportWorksXlsx(viewerId, rawQuery = '', ownerId = '', { images = true, completed = false, page = 1, all = false, onProgress = () => {} } = {}) {
  const report = percent => onProgress(Math.max(0, Math.min(100, Math.round(percent))));
  report(2);
  const supabase = client();
  if (!(await viewerIsAdmin(supabase, viewerId))) {
    throw Object.assign(new Error('관리자만 쓸 수 있습니다.'), { status: 403 });
  }
  const owner = String(ownerId || '').trim().toLowerCase();
  if (owner && !ACCOUNT_ID.test(owner)) throw Object.assign(new Error('사용자를 다시 골라 주세요.'), { status: 400 });
  const { matched, names } = await worksIndex(supabase, rawQuery, owner, completed);
  const window = worksWindow(matched.length, page);
  const chosen = all ? matched.slice(0, SHEET_MAX) : matched.slice(window.from, window.to);
  const data = await draftsInOrder(supabase, chosen.map(row => row.id));
  const items = data.map(row => {
    const item = draftItem(row, viewerId);
    const called = names.get(item.owner) || '';
    item.author = called ? `${called} (${item.owner})` : item.owner;
    item.state = item.completed ? '완료' : '진행';
    return item;
  });
  if (!items.length) {
    report(100);
    return { file: null, count: 0, photos: 0, missed: 0 };
  }
  report(8);

  let photos = new Map();
  let missed = 0;
  if (images) {
    const stored = await photosForDrafts(supabase, items.map(item => item.id));
    ({ photos, missed } = await downloadSheetPhotos(supabase, items, stored, report));
  }
  report(90);
  const file = await productWorkbook(items, photos, images, WORKS_LEAD);
  report(100);
  return { file, count: items.length, photos: photos.size, missed };
}

async function draftRow(supabase, id) {
  const { data, error } = await supabase
    .from('mb_detail_drafts')
    .select('id, user_id, title, input, copy, updated_at')
    .eq('id', id)
    .maybeSingle();
  if (error) fail(error);
  return data;
}

export async function getDraft(userId, id) {
  const supabase = client();
  const data = await draftRow(supabase, id);
  if (!(await mayRead(supabase, data, userId))) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });

  const imagesResult = await supabase
    .from('mb_detail_images')
    .select('file_name, storage_path, mime_type, sort_order')
    .eq('draft_id', id)
    .eq('user_id', data.user_id)
    .order('sort_order', { ascending: true });
  if (imagesResult.error) fail(imagesResult.error);

  const sources = Array.isArray(data.input?.imageSources) ? data.input.imageSources : [];
  const images = [];
  for (const row of imagesResult.data || []) {
    const downloaded = await supabase.storage.from(BUCKET).download(row.storage_path);
    if (downloaded.error) fail(downloaded.error);
    const buffer = Buffer.from(await downloaded.data.arrayBuffer());
    const mime = row.mime_type || 'image/jpeg';
    const remote = sources[row.sort_order];
    images.push({
      name: row.file_name,
      src: `data:${mime};base64,${buffer.toString('base64')}`,
      remote: typeof remote === 'string' ? remote : ''
    });
  }
  return { ...data, images };
}

// 보관된 사진 한 장을 돌려줍니다. order는 대표사진이 0입니다.
export async function getDraftImage(userId, draftId, order) {
  const supabase = client();
  const draft = await draftRow(supabase, draftId);
  if (!(await mayRead(supabase, draft, userId))) throw Object.assign(new Error('사진을 찾지 못했습니다.'), { status: 404 });
  const { data, error } = await supabase
    .from('mb_detail_images')
    .select('file_name, storage_path, mime_type')
    .eq('draft_id', draftId)
    .eq('user_id', draft.user_id)
    .eq('sort_order', order)
    .order('storage_path', { ascending: false })
    .limit(1);
  if (error) fail(error);
  const row = data?.[0];
  if (!row) throw Object.assign(new Error('사진을 찾지 못했습니다.'), { status: 404 });
  const downloaded = await supabase.storage.from(BUCKET).download(row.storage_path);
  if (downloaded.error) fail(downloaded.error);
  return {
    name: row.file_name,
    mime: ALLOWED_MIME.has(row.mime_type) ? row.mime_type : 'application/octet-stream',
    buffer: Buffer.from(await downloaded.data.arrayBuffer())
  };
}

const TEXT_LIMITS = [
  ['code', 80, '상품코드는 80자까지 적을 수 있습니다.'],
  ['brand', 80, '브랜드는 80자까지 적을 수 있습니다.'],
  ['name', 300, '제품명은 300자까지 적을 수 있습니다.'],
  ['size', 1000, '사이즈는 1000자까지 적을 수 있습니다.'],
  ['material', 1000, '재질은 1000자까지 적을 수 있습니다.'],
  ['origin', 80, '제조국은 80자까지 적을 수 있습니다.'],
  ['intro', 8000, '상품소개는 8000자까지 적을 수 있습니다.'],
  ['features', 8000, '주요특징은 8000자까지 적을 수 있습니다.'],
  ['usage', 8000, '사용방법은 8000자까지 적을 수 있습니다.']
];

function boundedText(value, max, message) {
  const text = String(value ?? '').replace(/\u0000/g, '').trim();
  if (text.length > max) throw Object.assign(new Error(message), { status: 400 });
  return text;
}

function pageAddress(value) {
  const text = boundedText(value, 2000, '페이지 주소는 2000자까지 적을 수 있습니다.');
  if (!text) return '';
  let url;
  try { url = new URL(text); }
  catch { throw Object.assign(new Error('페이지 주소 형식이 아닙니다.'), { status: 400 }); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw Object.assign(new Error('페이지 주소는 http 또는 https만 적을 수 있습니다.'), { status: 400 });
  }
  return url.href;
}

// 가져온 글과 페이지 주소만 고칩니다. 사진, 휴지통 표시, 그 밖의 저장 내용은 그대로 둡니다.
export async function updateDraftFields(userId, id, fields) {
  const supabase = client();
  const data = await draftRow(supabase, id);
  const owners = await ownersSharingWith(supabase, userId);
  if (!canRead(data, userId, owners)) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });

  const input = data.input && typeof data.input === 'object' ? { ...data.input } : {};
  const incoming = fields && typeof fields === 'object' ? fields : {};
  for (const [key, max, message] of TEXT_LIMITS) input[key] = boundedText(incoming[key], max, message);
  const href = pageAddress(incoming.url);
  const sources = Array.isArray(input.sources)
    ? input.sources.map(source => (source && typeof source === 'object' ? { ...source } : source))
    : [];
  const slot = sources.findIndex(source => source && typeof source === 'object');
  if (slot >= 0) sources[slot] = { ...sources[slot], url: href };
  else if (href) sources.push({ code: input.code || '', url: href });
  input.sources = sources;

  const title = String(input.name || input.code || '').trim();
  if (!title) throw Object.assign(new Error('제품명이나 상품코드를 남겨 주세요.'), { status: 400 });
  const now = new Date().toISOString();
  const updated = await supabase
    .from('mb_detail_drafts')
    .update({ title, input, updated_at: now })
    .eq('id', id)
    .eq('user_id', data.user_id)
    .select('id, user_id, title, updated_at, input, copy')
    .single();
  if (updated.error) fail(updated.error);
  return draftItem(updated.data, userId);
}

const STYLE_KEYS = ['size', 'material', 'origin', 'intro', 'features', 'usage'];

// 상품소개, 주요특징, 사용방법, 사이즈, 재질만 바꿉니다. 사진과 그 밖의 기록은 그대로 둡니다.
export async function replaceStyleFields(userId, id, fields) {
  const supabase = client();
  const data = await draftRow(supabase, id);
  const owners = await ownersSharingWith(supabase, userId);
  if (!canRead(data, userId, owners) || HIDDEN_KINDS.has(data.input?.kind)) {
    throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });
  }
  const input = { ...(data.input || {}) };
  const incoming = fields && typeof fields === 'object' ? fields : {};
  for (const key of STYLE_KEYS) {
    const spec = TEXT_LIMITS.find(row => row[0] === key);
    input[key] = boundedText(incoming[key], spec[1], spec[2]);
  }
  const updated = await supabase
    .from('mb_detail_drafts')
    .update({ input, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', data.user_id)
    .select('id, user_id, title, updated_at, input, copy')
    .single();
  if (updated.error) fail(updated.error);
  return draftItem(updated.data, userId);
}

export async function setDraftCompleted(userId, id, done) {
  const supabase = client();
  const row = await draftRow(supabase, id);
  const owners = await ownersSharingWith(supabase, userId);
  if (!canRead(row, userId, owners)) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });
  const input = { ...(row.input || {}) };
  if (done) input.completedAt = new Date().toISOString();
  else delete input.completedAt;
  const updated = await supabase
    .from('mb_detail_drafts')
    .update({ input })
    .eq('id', id)
    .eq('user_id', row.user_id)
    .select('id, user_id, title, updated_at, input, copy')
    .single();
  if (updated.error) fail(updated.error);
  return draftItem(updated.data, userId);
}

export async function saveDraft(userId, body) {
  const supabase = client();
  const input = body?.input && typeof body.input === 'object' ? body.input : {};
  const copy = body?.copy && typeof body.copy === 'object' ? body.copy : {};
  const title = String(input.name || input.code || copy.name || '').trim();
  if (!title) throw Object.assign(new Error('상품명이나 상품 코드를 입력한 뒤 저장해 주세요.'), { status: 400 });

  const images = Array.isArray(body?.images) ? body.images.slice(0, MAX_IMAGES) : [];
  const parsed = images.map((image, index) => {
    const file = parseDataUrl(image?.src);
    if (!file) throw Object.assign(new Error('사진은 JPG, PNG, WEBP, GIF이며 장당 5MB 이하여야 합니다.'), { status: 400 });
    return { ...file, name: safeFileName(image?.name, index) };
  });

  let id = typeof body?.id === 'string' ? body.id : '';
  const now = new Date().toISOString();
  const previous = id ? await imagePaths(supabase, userId, id) : [];
  if (id) {
    const owned = await ownedDraft(supabase, userId, id);
    if (!owned) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });
    const existing = await draftRow(supabase, id);
    const prev = existing?.input || {};
    if (HIDDEN_KINDS.has(prev.kind)) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });
    if (prev.deletedAt) input.deletedAt = prev.deletedAt;
    if (prev.completedAt) input.completedAt = prev.completedAt;
    if (!String(input.brand || '').trim() && prev.brand) input.brand = prev.brand;
    const updated = await supabase
      .from('mb_detail_drafts')
      .update({ title, input, copy, updated_at: now })
      .eq('id', id)
      .eq('user_id', userId)
      .select('id, title, updated_at')
      .single();
    if (updated.error) fail(updated.error);
  } else {
    const inserted = await supabase
      .from('mb_detail_drafts')
      .insert({ user_id: userId, title, input, copy })
      .select('id, title, updated_at')
      .single();
    if (inserted.error) fail(inserted.error);
    id = inserted.data.id;
  }

  const stamp = Date.now().toString(36);
  for (let index = 0; index < parsed.length; index += 1) {
    const image = parsed[index];
    const storagePath = `${userId}/${id}/${stamp}-${String(index + 1).padStart(2, '0')}-${image.name}`;
    const uploaded = await supabase.storage.from(BUCKET).upload(storagePath, image.buffer, {
      contentType: image.mime,
      upsert: false
    });
    if (uploaded.error) fail(uploaded.error);
    const row = await supabase.from('mb_detail_images').insert({
      draft_id: id,
      user_id: userId,
      file_name: image.name,
      storage_path: storagePath,
      mime_type: image.mime,
      sort_order: index
    });
    if (row.error) fail(row.error);
  }

  if (previous.length) {
    const removed = await supabase.storage.from(BUCKET).remove(previous);
    if (removed.error) fail(removed.error);
    const cleared = await supabase
      .from('mb_detail_images')
      .delete()
      .eq('draft_id', id)
      .eq('user_id', userId)
      .in('storage_path', previous);
    if (cleared.error) fail(cleared.error);
  }

  const saved = await supabase
    .from('mb_detail_drafts')
    .select('id, title, updated_at')
    .eq('id', id)
    .eq('user_id', userId)
    .single();
  if (saved.error) fail(saved.error);
  return saved.data;
}

const DRAFT_ID = /^[0-9a-f-]{36}$/i;

function draftIds(ids) {
  return [...new Set((Array.isArray(ids) ? ids : []).filter(id => DRAFT_ID.test(String(id))))].slice(0, 200);
}

async function ownedInputs(supabase, userId, ids) {
  const wanted = draftIds(ids);
  if (!wanted.length) throw Object.assign(new Error('작업을 선택해 주세요.'), { status: 400 });
  const { data, error } = await supabase
    .from('mb_detail_drafts')
    .select('id, input')
    .eq('user_id', userId)
    .in('id', wanted);
  if (error) fail(error);
  return data || [];
}

export async function moveDraftsToTrash(userId, ids) {
  const supabase = client();
  const rows = await ownedInputs(supabase, userId, ids);
  const stamp = new Date().toISOString();
  for (const row of rows) {
    if (row.input?.deletedAt) continue;
    const updated = await supabase
      .from('mb_detail_drafts')
      .update({ input: { ...(row.input || {}), deletedAt: stamp }, updated_at: stamp })
      .eq('id', row.id)
      .eq('user_id', userId);
    if (updated.error) fail(updated.error);
  }
  return rows.length;
}

export async function restoreDrafts(userId, ids) {
  const supabase = client();
  const rows = await ownedInputs(supabase, userId, ids);
  const stamp = new Date().toISOString();
  for (const row of rows) {
    const input = { ...(row.input || {}) };
    delete input.deletedAt;
    const updated = await supabase
      .from('mb_detail_drafts')
      .update({ input, updated_at: stamp })
      .eq('id', row.id)
      .eq('user_id', userId);
    if (updated.error) fail(updated.error);
  }
  return rows.length;
}

export async function deleteDraft(userId, id) {
  const supabase = client();
  const owned = await ownedDraft(supabase, userId, id);
  if (!owned) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });
  await removeImages(supabase, userId, id);
  const deleted = await supabase.from('mb_detail_drafts').delete().eq('id', id).eq('user_id', userId);
  if (deleted.error) fail(deleted.error);
}
