// 엑셀 받기 결과입니다. 상품 작업과 섞이지 않는 별도 기록으로 관리자 화면에서 봅니다.
import { client, listColleagueNames } from './history.mjs';

const OWNER = 'excel-logs';
const KIND = 'excel-log';
const KEEP = 200;

function clip(value, max) {
  return String(value ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function clipBlock(value, max) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

// 엑셀이 멈춘 지점과 오류 원문을 한 기록으로 만듭니다. brief는 화면 안내, detail은 관리자 기록입니다.
export function describeExcelFailure(error, { percent = 0 } = {}) {
  const raw = error instanceof Error ? error : new Error(String(error || '알 수 없는 오류'));
  const message = String(raw.message || '').replace(/\s+/g, ' ').trim();
  const code = raw.code ? String(raw.code) : '';
  const cause = raw.cause instanceof Error ? String(raw.cause.message || '').replace(/\s+/g, ' ').trim() : '';
  const where = percent >= 90 ? '엑셀 파일을 쓰는 중' : percent >= 8 ? '사진을 받는 중' : '작업 목록을 읽는 중';
  const blob = `${raw.name} ${message} ${code} ${cause}`.toLowerCase();
  let why = '오류 문장이 비어 있습니다.';
  if (/heap|out of memory|allocation failed/.test(blob)) why = '메모리가 부족합니다.';
  else if (/timeout|timed out|etimedout|aborted/.test(blob)) why = '시간이 초과되었습니다.';
  else if (/econnreset|econnrefused|enotfound|fetch failed|network|socket/.test(blob)) why = '연결이 끊겼습니다.';
  else if (/invalid image|unsupported image|corrupt/.test(blob)) why = '사진 형식을 읽지 못했습니다.';
  else if (message) why = message;
  const brief = raw.status ? (message || '요청을 처리하지 못했습니다.') : `${where} 문제가 생겼습니다. ${why}`;
  const stack = String(raw.stack || '').split('\n').slice(1, 7).map(line => line.trim()).filter(Boolean);
  const lines = [
    brief,
    raw.name && raw.name !== 'Error' ? `종류: ${raw.name}` : '',
    code ? `코드: ${code}` : '',
    message && message !== why ? `오류: ${message}` : '',
    cause ? `원인: ${cause}` : '',
    `진행: ${Math.max(0, Math.min(100, Math.round(Number(percent) || 0)))}%`,
    ...stack
  ].filter(Boolean);
  return { brief: clip(brief, 300), detail: clipBlock(lines.join('\n'), 1800) };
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
    error: clipBlock(entry.error, 1800),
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
