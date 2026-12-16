// 엑셀 받기 결과입니다. 상품 작업과 섞이지 않는 별도 기록으로 관리자 화면에서 봅니다.
import { client, listColleagueNames } from './history.mjs';

const OWNER = 'excel-logs';
const KIND = 'excel-log';
const KEEP = 200;

function clip(value, max) {
  return String(value ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function statusOf(value) {
  return ['성공', '실패', '없음'].includes(value) ? value : '실패';
}

export async function writeExcelLog(entry) {
  const input = {
    kind: KIND,
    at: new Date().toISOString(),
    userId: clip(entry.userId, 40),
    place: clip(entry.place, 40),
    scope: clip(entry.scope, 20),
    images: entry.images === true,
    query: clip(entry.query, 120),
    owner: clip(entry.owner, 40),
    done: entry.done === true,
    page: Number.isFinite(Number(entry.page)) && entry.page !== '' && entry.page != null ? Number(entry.page) : null,
    stage: clip(entry.stage, 20) || '만들기',
    status: statusOf(entry.status),
    count: Math.max(0, Number(entry.count) || 0),
    photos: Math.max(0, Number(entry.photos) || 0),
    missed: Math.max(0, Number(entry.missed) || 0),
    error: clip(entry.error, 500),
    ms: Math.max(0, Number(entry.ms) || 0)
  };
  const saved = await client().from('mb_detail_drafts').insert({
    user_id: OWNER,
    title: '엑셀 기록',
    input,
    copy: {},
    updated_at: input.at
  });
  if (saved.error) {
    const wrapped = new Error(saved.error.message || '엑셀 기록을 남기지 못했습니다.');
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

export async function listExcelLogs() {
  const { data, error } = await client()
    .from('mb_detail_drafts')
    .select('id, input, updated_at')
    .eq('user_id', OWNER)
    .eq('input->>kind', KIND)
    .order('updated_at', { ascending: false })
    .limit(KEEP);
  if (error) {
    const wrapped = new Error(error.message || '엑셀 기록을 불러오지 못했습니다.');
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
      place: input.place || '',
      scope: input.scope || '',
      images: input.images === true,
      query: input.query || '',
      owner: input.owner || '',
      done: input.done === true,
      page: input.page,
      stage: input.stage || '',
      status: input.status || '',
      count: input.count || 0,
      photos: input.photos || 0,
      missed: input.missed || 0,
      error: input.error || '',
      ms: input.ms || 0
    };
  });
}
