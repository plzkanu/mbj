// 학습 뒤에도 상품 수집이 실패한 기록입니다. 관리자 알림 화면에서 봅니다.
import { client, listColleagueNames } from './history.mjs';

const OWNER = 'fetch-alerts';
const KIND = 'fetch-alert';
const KEEP = 200;
const FIELDS = [
  ['상품코드', 'code'],
  ['브랜드', 'brand'],
  ['제품명', 'name'],
  ['사이즈', 'size'],
  ['재질', 'material'],
  ['제조국', 'origin'],
  ['상품소개', 'intro'],
  ['주요특징', 'features'],
  ['사용방법', 'usage']
];

function clip(value, max) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function clipLine(value, max) {
  return clip(value, max).replace(/\s+/g, ' ');
}

export function snapshotProduct(product) {
  const images = Array.isArray(product?.images) ? product.images : [];
  return {
    code: clipLine(product?.code, 80),
    brand: clipLine(product?.brand, 80),
    name: clipLine(product?.name, 300),
    size: clip(product?.size, 1000),
    material: clip(product?.material, 1000),
    origin: clipLine(product?.origin, 80),
    intro: clip(product?.intro, 2000),
    features: clip(product?.features, 2000),
    usage: clip(product?.usage, 2000),
    found: Array.isArray(product?.found) ? product.found.map(item => clipLine(item, 20)).filter(Boolean).slice(0, 12) : [],
    missing: Array.isArray(product?.missing) ? product.missing.map(item => clipLine(item, 20)).filter(Boolean).slice(0, 12) : [],
    warning: clip(product?.warning, 400),
    images: images.map(image => clipLine(image?.remote || image?.name, 300)).filter(Boolean).slice(0, 8)
  };
}

export function describeFetchFailure(product, { learnedFields = [], learnError = '' } = {}) {
  const lines = [];
  if (learnError) lines.push(`학습 실패: ${clipLine(learnError, 300)}`);
  else if (!learnedFields.length) lines.push('학습했지만 기억할 정보 위치를 정하지 못했습니다.');
  else lines.push(`학습한 항목: ${learnedFields.map(item => clipLine(item, 20)).filter(Boolean).join(', ')}`);
  const name = clipLine(product?.name, 300);
  if (!name) lines.push('제품명을 가져오지 못했습니다.');
  else if (/[|｜]/.test(name)) lines.push('제품명에 가게 이름이 남아 있습니다.');
  const missing = FIELDS.filter(([, key]) => !['code', 'brand'].includes(key) && !clip(product?.[key], 20)).map(([label]) => label);
  if (missing.length) lines.push(`비어 있는 항목: ${missing.join(', ')}`);
  if (!(product?.images || []).length) lines.push('상품 사진을 가져오지 못했습니다.');
  if (product?.warning) lines.push(clip(product.warning, 400));
  return lines.join('\n') || '학습 뒤에도 상품 정보를 제대로 가져오지 못했습니다.';
}

export async function writeFetchAlert(entry) {
  const product = snapshotProduct(entry.product);
  const input = {
    kind: KIND,
    at: new Date().toISOString(),
    userId: clipLine(entry.userId, 40),
    url: clipLine(entry.url, 2000),
    code: clipLine(entry.code, 40),
    product,
    failure: clip(entry.failure || describeFetchFailure(product, entry), 1800)
  };
  const saved = await client().from('mb_detail_drafts').insert({
    user_id: OWNER,
    title: '수집 실패 알림',
    input,
    copy: {},
    updated_at: input.at
  });
  if (saved.error) {
    const wrapped = new Error(saved.error.message || '관리자 알림을 남기지 못했습니다.');
    wrapped.status = 500;
    throw wrapped;
  }
  const older = await client()
    .from('mb_detail_drafts')
    .select('id')
    .eq('user_id', OWNER)
    .eq('input->>kind', KIND)
    .order('updated_at', { ascending: false })
    .range(KEEP, KEEP + 40);
  const extra = (older.data || []).map(row => row.id);
  if (!older.error && extra.length) {
    await client().from('mb_detail_drafts').delete().eq('user_id', OWNER).in('id', extra);
  }
}

export async function listFetchAlerts() {
  const { data, error } = await client()
    .from('mb_detail_drafts')
    .select('id, input, updated_at')
    .eq('user_id', OWNER)
    .eq('input->>kind', KIND)
    .order('updated_at', { ascending: false })
    .limit(KEEP);
  if (error) {
    const wrapped = new Error(error.message || '관리자 알림을 불러오지 못했습니다.');
    wrapped.status = 500;
    throw wrapped;
  }
  const names = new Map((await listColleagueNames()).map(account => [account.id, account.name]));
  return (data || []).map(row => {
    const input = row.input || {};
    const id = input.userId || '';
    const called = names.get(id) || '';
    return {
      id: row.id,
      at: input.at || row.updated_at || '',
      who: called ? `${called} (${id})` : (id || '알 수 없음'),
      url: input.url || '',
      code: input.code || '',
      product: input.product && typeof input.product === 'object' ? input.product : {},
      failure: input.failure || '',
      done: input.done === true,
      doneAt: input.doneAt || ''
    };
  });
}

export async function markFetchAlertDone(id, adminId) {
  const alertId = String(id || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(alertId)) {
    const wrapped = new Error('알림을 찾지 못했습니다.');
    wrapped.status = 404;
    throw wrapped;
  }
  const found = await client()
    .from('mb_detail_drafts')
    .select('id, input')
    .eq('id', alertId)
    .eq('user_id', OWNER)
    .eq('input->>kind', KIND)
    .maybeSingle();
  if (found.error) {
    const wrapped = new Error(found.error.message || '관리자 알림을 바꾸지 못했습니다.');
    wrapped.status = 500;
    throw wrapped;
  }
  if (!found.data) {
    const wrapped = new Error('알림을 찾지 못했습니다.');
    wrapped.status = 404;
    throw wrapped;
  }
  const input = { ...(found.data.input || {}) };
  if (input.done === true) return { id: alertId, done: true, doneAt: input.doneAt || '' };
  input.done = true;
  input.doneAt = new Date().toISOString();
  input.doneBy = clipLine(adminId, 40);
  const saved = await client()
    .from('mb_detail_drafts')
    .update({ input })
    .eq('id', alertId)
    .eq('user_id', OWNER);
  if (saved.error) {
    const wrapped = new Error(saved.error.message || '조치완료로 표시하지 못했습니다.');
    wrapped.status = 500;
    throw wrapped;
  }
  return { id: alertId, done: true, doneAt: input.doneAt };
}
