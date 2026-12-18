// 한글이 아닌 글을 한글로 옮깁니다. 키 없이 쓰는 Google 번역 공개 주소로 글을 보냅니다.
// 항목을 하나씩 보내면 바로 요청 제한(429)이 걸리므로, 필요한 글을 한 요청에 모읍니다.
const ENDPOINT = 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=ko';
const TIMEOUT_MS = 20000;
const MAX_CHARS = 4500;
const BATCH_CHARS = 12000;

function count(text, pattern) {
  return (text.match(pattern) || []).length;
}

// 한글이 대부분이면 그대로 둡니다. "H200mm", "62g"처럼 단위만 있는 값도 그대로 둡니다.
export function needsKorean(value) {
  const text = String(value || '');
  const hangul = count(text, /[가-힣]/g);
  const kana = count(text, /[\u3040-\u30ff]/g);
  const han = count(text, /[\u4e00-\u9fff]/g);
  const latin = (text.match(/[A-Za-zÀ-ÿ]{3,}/g) || []).join('').length;
  const foreign = kana + han + latin;
  if (!foreign) return false;
  return hangul * 2 < foreign;
}

function translatedText(item) {
  if (typeof item === 'string') return item.trim();
  if (Array.isArray(item) && typeof item[0] === 'string') return item[0].trim();
  return '';
}

async function requestBatch(texts) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0 (compatible; MoonbojangDetail/1.0)'
      },
      body: texts.map(text => `q=${encodeURIComponent(text)}`).join('&')
    });
    if (response.status === 429) throw Object.assign(new Error('번역 요청이 많습니다.'), { status: 429 });
    if (!response.ok) throw new Error(`번역 응답 ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || data.length !== texts.length) throw new Error('번역 결과 수가 맞지 않습니다.');
    const results = data.map(translatedText);
    if (results.some(text => !text)) throw new Error('번역 결과가 비어 있습니다.');
    return results;
  } finally {
    clearTimeout(timer);
  }
}

async function requestBatchRetry(texts) {
  let last = new Error('번역 결과가 비어 있습니다.');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await requestBatch(texts);
    } catch (error) {
      last = error;
      if (attempt === 3) break;
      const wait = error?.status === 429 ? 2000 * (attempt + 1) : 800;
      await new Promise(resolve => setTimeout(resolve, wait));
    }
  }
  throw last;
}

function chunks(text) {
  if (text.length <= MAX_CHARS) return [text];
  const list = [];
  let current = '';
  for (const line of text.split('\n')) {
    if (current && current.length + line.length + 1 > MAX_CHARS) {
      list.push(current);
      current = '';
    }
    current = current ? `${current}\n${line}` : line.slice(0, MAX_CHARS);
  }
  if (current) list.push(current);
  return list;
}

async function translatePieces(pieces) {
  const translated = [];
  let batch = [];
  let size = 0;
  const flush = async () => {
    if (!batch.length) return;
    if (translated.length) await new Promise(resolve => setTimeout(resolve, 1500));
    translated.push(...await requestBatchRetry(batch));
    batch = [];
    size = 0;
  };
  for (const piece of pieces) {
    if (batch.length && size + piece.length > BATCH_CHARS) await flush();
    batch.push(piece);
    size += piece.length;
  }
  await flush();
  return translated;
}

export async function toKorean(value) {
  const text = String(value || '').trim();
  if (!text || !needsKorean(text)) return text;
  const translated = await translatePieces(chunks(text));
  return translated.join('\n');
}

// 주어진 항목을 한글로 바꾸고, 바뀐 항목 이름을 돌려줍니다. 하나라도 옮기지 못하면 오류를 냅니다.
export async function fieldsToKorean(record, keys) {
  const jobs = [];
  for (const key of keys) {
    const before = String(record[key] || '');
    if (!needsKorean(before)) continue;
    const parts = chunks(before);
    jobs.push({ key, before, parts });
  }
  if (!jobs.length) return [];
  let translated;
  try {
    translated = await translatePieces(jobs.flatMap(job => job.parts));
  } catch {
    throw Object.assign(new Error('한글로 옮기지 못해 저장하지 않았습니다. 잠시 뒤 다시 가져와 주세요.'), { status: 502 });
  }
  const changed = [];
  let cursor = 0;
  for (const job of jobs) {
    const after = translated.slice(cursor, cursor + job.parts.length).join('\n');
    cursor += job.parts.length;
    if (after && after !== job.before) {
      record[job.key] = after;
      changed.push(job.key);
    }
  }
  return changed;
}
