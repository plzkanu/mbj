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

function client() {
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

export async function listDrafts(userId, rawQuery = '') {
  const supabase = client();
  const term = searchTerm(rawQuery);
  let query = supabase
    .from('mb_detail_drafts')
    .select('id, title, updated_at, input, copy')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (term) {
    query = query.or([
      `title.ilike.%${term}%`,
      `input->>brand.ilike.%${term}%`,
      `copy->>headline.ilike.%${term}%`,
      `copy->>name.ilike.%${term}%`
    ].join(','));
  }
  const { data, error } = await query;
  if (error) fail(error);
  return (data || []).map(row => ({
    id: row.id,
    title: row.title || row.input?.name || row.copy?.name || '이름 없는 상품',
    brand: row.input?.brand || row.copy?.brand || '',
    headline: String(row.copy?.headline || '').replace(/\s+/g, ' ').trim(),
    updated_at: row.updated_at
  }));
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

  const images = [];
  for (const row of imagesResult.data || []) {
    const downloaded = await supabase.storage.from(BUCKET).download(row.storage_path);
    if (downloaded.error) fail(downloaded.error);
    const buffer = Buffer.from(await downloaded.data.arrayBuffer());
    const mime = row.mime_type || 'image/jpeg';
    images.push({ name: row.file_name, src: `data:${mime};base64,${buffer.toString('base64')}` });
  }
  return { ...data, images };
}

export async function saveDraft(userId, body) {
  const supabase = client();
  const input = body?.input && typeof body.input === 'object' ? body.input : {};
  const copy = body?.copy && typeof body.copy === 'object' ? body.copy : {};
  const title = String(input.name || copy.name || '').trim();
  if (!title) throw Object.assign(new Error('상품명을 입력한 뒤 저장해 주세요.'), { status: 400 });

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
