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
  return String(value || '').trim().slice(0, 40).replace(/[%_,.*()]/g, '');
}

function draftQuery(supabase, userId, rawQuery) {
  const term = searchTerm(rawQuery);
  let query = supabase
    .from('mb_detail_drafts')
    .select('id, title, updated_at, input, copy')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (term) {
    query = query.or([
      `title.ilike.%${term}%`,
      `input->>code.ilike.%${term}%`,
      `input->>name.ilike.%${term}%`,
      `input->>size.ilike.%${term}%`,
      `input->>material.ilike.%${term}%`,
      `input->>intro.ilike.%${term}%`,
      `input->>features.ilike.%${term}%`,
      `input->>usage.ilike.%${term}%`,
      `copy->>name.ilike.%${term}%`
    ].join(','));
  }
  return query;
}

function draftItem(row) {
  const input = row.input || {};
  return {
    id: row.id,
    title: row.title || input.name || input.code || row.copy?.name || '이름 없는 상품',
    code: input.code || '',
    name: input.name || '',
    size: input.size || '',
    material: input.material || '',
    intro: input.intro || '',
    features: input.features || '',
    usage: input.usage || '',
    url: Array.isArray(input.sources) ? (input.sources.find(source => source?.url)?.url || '') : '',
    imageNames: Array.isArray(input.imageNames) ? input.imageNames.filter(name => typeof name === 'string') : [],
    imageSources: Array.isArray(input.imageSources) ? input.imageSources.filter(source => typeof source === 'string') : [],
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

export async function listDrafts(userId, rawQuery = '') {
  const supabase = client();
  const { data, error } = await draftQuery(supabase, userId, rawQuery).limit(50);
  if (error) fail(error);
  const items = (data || []).map(draftItem);
  if (!items.length) return items;
  const images = await supabase
    .from('mb_detail_images')
    .select('draft_id, file_name, sort_order, storage_path')
    .eq('user_id', userId)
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

const SHEET_PAGE = 500;
const SHEET_MAX = 5000;
// 사진 원본을 그대로 넣기 때문에 한 파일에 담는 사진 용량을 묶어 둡니다.
const SHEET_IMAGE_BYTES = 200 * 1024 * 1024;
const SHEET_IMAGE_EXT = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/gif': 'gif' };
// 추가사진 열은 사용방법 뒤에, 찾은 작업 가운데 사진이 가장 많은 것에 맞춰 붙입니다.
const SHEET_HEAD = [
  ['상품코드', 'code', 18],
  ['대표사진', 'photo0', 15],
  ['제품명', 'name', 30],
  ['사이즈', 'size', 22],
  ['재질', 'material', 26],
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
  return byDraft;
}

async function inBatches(list, size, work) {
  for (let from = 0; from < list.length; from += size) {
    await Promise.all(list.slice(from, from + size).map(work));
  }
}

// 찾은 작업 전체를 엑셀 파일로 만들고, 대표사진과 추가사진을 사진 그대로 칸에 넣습니다.
export async function exportDraftsXlsx(userId, rawQuery = '') {
  const supabase = client();
  const items = [];
  for (let from = 0; from < SHEET_MAX; from += SHEET_PAGE) {
    const { data, error } = await draftQuery(supabase, userId, rawQuery).range(from, from + SHEET_PAGE - 1);
    if (error) fail(error);
    items.push(...(data || []).map(draftItem));
    if (!data || data.length < SHEET_PAGE) break;
  }
  if (!items.length) return { file: null, count: 0, photos: 0, missed: 0 };

  // 용량이 모자랄 때 대표사진이 먼저 들어가도록 대표사진을 모두 받은 뒤 추가사진을 받습니다.
  const stored = await storedPhotoRows(supabase, userId);
  const jobs = [];
  let missed = 0;
  for (const item of items) {
    const rows = stored.get(item.id) || [];
    missed += Math.max(0, item.imageNames.length - rows.length);
    rows.forEach((row, slot) => jobs.push({ item, row, slot }));
  }
  jobs.sort((a, b) => Math.min(a.slot, 1) - Math.min(b.slot, 1));

  const photos = new Map();
  let budget = SHEET_IMAGE_BYTES;
  await inBatches(jobs, 6, async ({ item, row, slot }) => {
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
  });

  let extraCount = 0;
  for (const key of photos.keys()) extraCount = Math.max(extraCount, Number(key.split(':')[1]));
  const columns = [
    ...SHEET_HEAD,
    ...Array.from({ length: extraCount }, (_, at) => [`추가사진 ${at + 1}`, `photo${at + 1}`, 15]),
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

  const file = Buffer.from(await book.xlsx.writeBuffer());
  return { file, count: items.length, photos: photos.size, missed };
}

export async function getDraft(userId, id) {
  const supabase = client();
  const { data, error } = await supabase
    .from('mb_detail_drafts')
    .select('id, title, input, copy, updated_at')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) fail(error);
  if (!data) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });

  const imagesResult = await supabase
    .from('mb_detail_images')
    .select('file_name, storage_path, mime_type, sort_order')
    .eq('draft_id', id)
    .eq('user_id', userId)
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
  const { data, error } = await supabase
    .from('mb_detail_images')
    .select('file_name, storage_path, mime_type')
    .eq('draft_id', draftId)
    .eq('user_id', userId)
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

export async function deleteDraft(userId, id) {
  const supabase = client();
  const owned = await ownedDraft(supabase, userId, id);
  if (!owned) throw Object.assign(new Error('작성 이력을 찾지 못했습니다.'), { status: 404 });
  await removeImages(supabase, userId, id);
  const deleted = await supabase.from('mb_detail_drafts').delete().eq('id', id).eq('user_id', userId);
  if (deleted.error) fail(deleted.error);
}
