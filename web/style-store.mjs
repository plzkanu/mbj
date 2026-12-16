// 가져온 상품 글을 고쳐 쓰는 말투입니다. 상품 작업과 섞이지 않는 별도 기록으로 모든 계정이 함께 씁니다.
import { applyHouseStyle } from '../lib/house-style.mjs';
import { fieldsToKorean } from '../lib/translate.mjs';
import { client, replaceStyleFields } from './history.mjs';

const OWNER = 'house-style';
const KIND = 'house-style';
const VOICE_MAX = 1500;
const EXAMPLE_MAX = 3000;

function fail(error, status = 500) {
  const wrapped = new Error(error?.message || '글 스타일을 처리하지 못했습니다.');
  wrapped.status = error?.status || status;
  throw wrapped;
}

function clip(value, max, message) {
  const text = String(value ?? '')
    .replace(/\u0000/g, '')
    .replace(/\r/g, '')
    .split('\n')
    .map(line => line.trim())
    .join('\n')
    .trim();
  if (text.length > max) throw Object.assign(new Error(message), { status: 400 });
  return text;
}

function present(row) {
  const input = row?.input || {};
  return {
    voice: String(input.voice || ''),
    example: String(input.example || ''),
    updatedAt: row?.updated_at || ''
  };
}

async function styleRow() {
  const { data, error } = await client()
    .from('mb_detail_drafts')
    .select('id, input, updated_at')
    .eq('user_id', OWNER)
    .eq('input->>kind', KIND)
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) fail(error);
  return (data || [])[0] || null;
}

export async function readHouseStyle() {
  return present(await styleRow());
}

export async function saveHouseStyle(userId, body) {
  const voice = clip(body?.voice, VOICE_MAX, `원하는 말투는 ${VOICE_MAX}자까지 적을 수 있습니다.`);
  const example = clip(body?.example, EXAMPLE_MAX, `글의 예는 ${EXAMPLE_MAX}자까지 적을 수 있습니다.`);
  const input = { kind: KIND, voice, example, updatedBy: String(userId || '') };
  const now = new Date().toISOString();
  const existing = await styleRow();
  const saved = existing
    ? await client().from('mb_detail_drafts').update({ title: '글 스타일', input, updated_at: now }).eq('id', existing.id).eq('user_id', OWNER).select('id, input, updated_at').single()
    : await client().from('mb_detail_drafts').insert({ user_id: OWNER, title: '글 스타일', input, copy: {}, updated_at: now }).select('id, input, updated_at').single();
  if (saved.error) fail(saved.error);
  return present(saved.data);
}

function prose(fields) {
  return ['intro', 'features', 'usage'].some(key => String(fields?.[key] || '').trim());
}

// 지금 적힌 글을 저장한 말투로 다시 씁니다. draftId가 있으면 그 작업의 글만 바꿉니다.
export async function restyleCopy(userId, body) {
  const source = {
    name: body?.name,
    size: body?.size,
    material: body?.material,
    origin: body?.origin,
    intro: body?.intro,
    features: body?.features,
    usage: body?.usage
  };
  if (!prose(source)) {
    throw Object.assign(new Error('다시 쓸 상품소개, 주요특징, 사용방법이 없습니다.'), { status: 400 });
  }
  const style = await readHouseStyle();
  const product = { ...source, found: [], missing: [], skipped: [] };
  const styled = await applyHouseStyle(product, style);
  const translated = await fieldsToKorean(product, ['size', 'material', 'origin', 'intro', 'features', 'usage']);
  const fields = {
    size: product.size || '',
    material: product.material || '',
    origin: product.origin || '',
    intro: product.intro || '',
    features: product.features || '',
    usage: product.usage || ''
  };
  const draftId = typeof body?.draftId === 'string' && /^[0-9a-f-]{36}$/i.test(body.draftId) ? body.draftId : '';
  const item = draftId ? await replaceStyleFields(userId, draftId, fields) : null;
  return {
    ...fields,
    applied: styled.applied,
    translated: !styled.applied && translated.length > 0,
    notes: styled.notes,
    item
  };
}
