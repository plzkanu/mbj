// 한글이 아닌 글을 한글로 옮깁니다. 키 없이 쓰는 Google 번역 공개 주소로 글을 보냅니다.
const ENDPOINT = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ko&dt=t';
const TIMEOUT_MS = 12000;
const MAX_CHARS = 4500;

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

async function request(text) {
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
      body: `q=${encodeURIComponent(text)}`
    });
    if (!response.ok) throw new Error(`번역 응답 ${response.status}`);
    const data = await response.json();
    const parts = Array.isArray(data?.[0]) ? data[0] : [];
    const result = parts.map(part => (typeof part?.[0] === 'string' ? part[0] : '')).join('').trim();
    if (!result) throw new Error('번역 결과가 비어 있습니다.');
    return result;
  } finally {
    clearTimeout(timer);
  }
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

export async function toKorean(value) {
  const text = String(value || '').trim();
  if (!text || !needsKorean(text)) return text;
  const translated = [];
  for (const chunk of chunks(text)) {
    try {
      translated.push(await request(chunk));
    } catch {
      await new Promise(resolve => setTimeout(resolve, 800));
      translated.push(await request(chunk));
    }
  }
  return translated.join('\n');
}

// 주어진 항목을 한글로 바꾸고, 바뀐 항목 이름을 돌려줍니다. 하나라도 옮기지 못하면 오류를 냅니다.
export async function fieldsToKorean(record, keys) {
  const changed = [];
  for (const key of keys) {
    const before = String(record[key] || '');
    if (!needsKorean(before)) continue;
    let after;
    try {
      after = await toKorean(before);
    } catch {
      throw Object.assign(new Error('한글로 옮기지 못해 저장하지 않았습니다. 잠시 뒤 다시 가져와 주세요.'), { status: 502 });
    }
    if (after !== before) {
      record[key] = after;
      changed.push(key);
    }
  }
  return changed;
}
