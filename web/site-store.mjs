// 작업실에서 배운 사이트 규칙입니다. 상품 작업과 섞이지 않는 별도 기록으로 모든 계정이 함께 씁니다.
import { client } from './history.mjs';
import {
  fileProfiles,
  hostOf,
  learnedProfiles,
  rememberProfiles,
  removeProfileFile
} from '../lib/site-profiles.mjs';

const OWNER = 'site-profiles';
const KIND = 'site-profile';
const FIELDS = ['name', 'code', 'size', 'material', 'origin', 'intro', 'features', 'usage'];
const TAGS = new Set(['h1', 'h2', 'h3', 'p', 'span', 'li', 'td', 'dd', 'dt', 'th', 'strong']);
const TOKEN = /^[A-Za-z0-9_-]{1,80}$/;

function fail(error, status = 500) {
  const wrapped = new Error(error?.message || '사이트 규칙을 처리하지 못했습니다.');
  wrapped.status = error?.status || status;
  throw wrapped;
}

async function profileRows() {
  const { data, error } = await client()
    .from('mb_detail_drafts')
    .select('id, input, updated_at')
    .eq('user_id', OWNER)
    .eq('input->>kind', KIND);
  if (error) fail(error);
  return data || [];
}

export function cleanFields(input) {
  const fields = {};
  for (const key of FIELDS) {
    const spec = input?.[key];
    if (!spec || typeof spec !== 'object') continue;
    const next = {};
    const tag = String(spec.tag || '').toLowerCase();
    const className = String(spec.class || '');
    const id = String(spec.id || '');
    const label = String(spec.label || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (TAGS.has(tag) && (TOKEN.test(className) || TOKEN.test(id))) {
      next.tag = tag;
      if (TOKEN.test(className)) next.class = className;
      if (TOKEN.test(id)) next.id = id;
    }
    if (label) next.label = label;
    if (Object.keys(next).length) fields[key] = next;
  }
  return fields;
}

export async function refreshSiteProfiles() {
  const merged = new Map(fileProfiles().map(profile => [profile.host, profile]));
  for (const row of await profileRows()) {
    const input = row.input || {};
    if (!input.host) continue;
    merged.set(input.host, {
      host: input.host,
      brand: input.brand || '',
      sampleUrl: input.sampleUrl || '',
      note: input.note || '',
      fields: input.fields && typeof input.fields === 'object' ? input.fields : {},
      updatedBy: input.updatedBy || '',
      updatedAt: row.updated_at || ''
    });
  }
  rememberProfiles([...merged.values()]);
  return learnedProfiles();
}

export function cleanBrand(value) {
  const brand = String(value || '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
  if (brand.length > 80) throw Object.assign(new Error('브랜드는 80자까지 적을 수 있습니다.'), { status: 400 });
  return brand;
}

export async function saveSiteProfile(userId, { sampleUrl, fields, note, brand: rawBrand, replaceFields = false }) {
  const host = hostOf(sampleUrl);
  if (!host) throw Object.assign(new Error('상품 페이지 주소에서 사이트 이름을 읽지 못했습니다.'), { status: 400 });
  const brand = cleanBrand(rawBrand);
  if (!brand) throw Object.assign(new Error('브랜드를 주소 앞에 적어 주세요.'), { status: 400 });
  const cleaned = cleanFields(fields);
  const existing = (await profileRows()).find(row => row.input?.host === host);
  const previousFields = existing?.input?.fields && typeof existing.input.fields === 'object' ? existing.input.fields : {};
  const keptFields = Object.keys(cleaned).length ? cleaned : (replaceFields ? {} : previousFields);
  const input = {
    kind: KIND,
    host,
    brand,
    sampleUrl: String(sampleUrl || '').slice(0, 2000),
    note: (note === undefined ? String(existing?.input?.note || '') : String(note || '')).replace(/\s+/g, ' ').trim().slice(0, 200),
    fields: keptFields,
    updatedBy: userId
  };
  const now = new Date().toISOString();
  const saved = existing
    ? await client().from('mb_detail_drafts').update({ title: host, input, updated_at: now }).eq('id', existing.id).eq('user_id', OWNER)
    : await client().from('mb_detail_drafts').insert({ user_id: OWNER, title: host, input, copy: {}, updated_at: now });
  if (saved.error) fail(saved.error);
  await refreshSiteProfiles();
  return { profile: learnedProfiles().find(item => item.host === host) };
}

export async function deleteSiteProfile(host) {
  const name = String(host || '').trim().toLowerCase();
  if (!hostOf(`https://${name}/`)) throw Object.assign(new Error('사이트를 다시 골라 주세요.'), { status: 400 });
  const existing = (await profileRows()).find(row => row.input?.host === name);
  if (existing) {
    const removed = await client().from('mb_detail_drafts').delete().eq('id', existing.id).eq('user_id', OWNER);
    if (removed.error) fail(removed.error);
  }
  removeProfileFile(name);
  await refreshSiteProfiles();
}
