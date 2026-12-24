// 가져온 상품 글을 고쳐 쓰는 말투입니다. 상품 작업과 섞이지 않는 별도 기록으로 모든 계정이 함께 씁니다.
import { randomUUID } from 'node:crypto';
import { applyHouseStyle } from '../lib/house-style.mjs';
import { fieldsToKorean } from '../lib/translate.mjs';
import { client, replaceStyleFields } from './history.mjs';

const OWNER = 'house-style';
const KIND = 'house-style';
const VOICE_MAX = 1500;
const EXAMPLE_MAX = 3000;
const NAME_MAX = 40;
const PRESET_MAX = 30;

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

function clipName(value) {
  const name = String(value ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
  if (name.length > NAME_MAX) throw Object.assign(new Error(`스타일 이름은 ${NAME_MAX}자까지 적을 수 있습니다.`), { status: 400 });
  return name;
}

function cleanPreset(raw) {
  const id = String(raw?.id || '').trim();
  const name = clipName(raw?.name);
  if (!id || !name) return null;
  return {
    id: id.slice(0, 80),
    name,
    voice: String(raw?.voice || ''),
    example: String(raw?.example || '')
  };
}

function nextName(presets) {
  const used = new Set(presets.map(preset => preset.name));
  for (let index = 1; index <= PRESET_MAX + 5; index += 1) {
    const name = `저장${index}`;
    if (!used.has(name)) return name;
  }
  return `저장${presets.length + 1}`;
}

function normalize(row) {
  const input = row?.input || {};
  let presets = Array.isArray(input.presets) ? input.presets.map(cleanPreset).filter(Boolean) : [];
  const voice = String(input.voice || '');
  const example = String(input.example || '');
  if (!presets.length && (voice || example)) {
    presets = [{ id: 'legacy', name: '저장1', voice, example }];
  }
  const activeId = String(input.activeId || '');
  const active = presets.find(preset => preset.id === activeId) || presets[0] || null;
  return {
    voice: active ? active.voice : voice,
    example: active ? active.example : example,
    activeId: active?.id || '',
    presets,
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

async function writeStyle(userId, state) {
  const active = state.presets.find(preset => preset.id === state.activeId) || null;
  const input = {
    kind: KIND,
    voice: active?.voice || '',
    example: active?.example || '',
    activeId: active?.id || '',
    presets: state.presets,
    updatedBy: String(userId || '')
  };
  const now = new Date().toISOString();
  const existing = await styleRow();
  const saved = existing
    ? await client().from('mb_detail_drafts').update({ title: '글 스타일', input, updated_at: now }).eq('id', existing.id).eq('user_id', OWNER).select('id, input, updated_at').single()
    : await client().from('mb_detail_drafts').insert({ user_id: OWNER, title: '글 스타일', input, copy: {}, updated_at: now }).select('id, input, updated_at').single();
  if (saved.error) fail(saved.error);
  return normalize(saved.data);
}

export async function readHouseStyle() {
  return normalize(await styleRow());
}

export async function saveHouseStyle(userId, body) {
  const voice = clip(body?.voice, VOICE_MAX, `원하는 말투는 ${VOICE_MAX}자까지 적을 수 있습니다.`);
  const example = clip(body?.example, EXAMPLE_MAX, `글의 예는 ${EXAMPLE_MAX}자까지 적을 수 있습니다.`);
  const current = normalize(await styleRow());
  const presets = current.presets.map(preset => ({ ...preset }));
  const wantedId = String(body?.presetId || current.activeId || '');
  const index = presets.findIndex(preset => preset.id === wantedId);
  if (index >= 0) {
    const name = clipName(body?.name) || presets[index].name;
    presets[index] = { ...presets[index], name, voice, example };
    return writeStyle(userId, { presets, activeId: presets[index].id });
  }
  if (presets.length >= PRESET_MAX) {
    throw Object.assign(new Error(`저장한 스타일은 ${PRESET_MAX}개까지 둘 수 있습니다.`), { status: 400 });
  }
  const preset = { id: randomUUID(), name: clipName(body?.name) || nextName(presets), voice, example };
  presets.push(preset);
  return writeStyle(userId, { presets, activeId: preset.id });
}

export async function createHouseStylePreset(userId, body) {
  const current = normalize(await styleRow());
  if (current.presets.length >= PRESET_MAX) {
    throw Object.assign(new Error(`저장한 스타일은 ${PRESET_MAX}개까지 둘 수 있습니다.`), { status: 400 });
  }
  const voice = clip(body?.voice, VOICE_MAX, `원하는 말투는 ${VOICE_MAX}자까지 적을 수 있습니다.`);
  const example = clip(body?.example, EXAMPLE_MAX, `글의 예는 ${EXAMPLE_MAX}자까지 적을 수 있습니다.`);
  const presets = current.presets.map(preset => ({ ...preset }));
  const preset = {
    id: randomUUID(),
    name: clipName(body?.name) || nextName(presets),
    voice,
    example
  };
  presets.push(preset);
  return writeStyle(userId, { presets, activeId: preset.id });
}

export async function selectHouseStylePreset(userId, id) {
  const current = normalize(await styleRow());
  const preset = current.presets.find(item => item.id === String(id || ''));
  if (!preset) throw Object.assign(new Error('저장한 스타일을 다시 골라 주세요.'), { status: 400 });
  return writeStyle(userId, { presets: current.presets, activeId: preset.id });
}

export async function deleteHouseStylePreset(userId, id) {
  const current = normalize(await styleRow());
  const presetId = String(id || '');
  const presets = current.presets.filter(preset => preset.id !== presetId);
  if (presets.length === current.presets.length) {
    throw Object.assign(new Error('저장한 스타일을 다시 골라 주세요.'), { status: 400 });
  }
  const activeId = current.activeId === presetId ? (presets[0]?.id || '') : current.activeId;
  return writeStyle(userId, { presets, activeId });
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
