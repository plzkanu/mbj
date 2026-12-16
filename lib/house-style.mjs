// 가져온 글을 문보장 상세페이지 말투로 고쳐 씁니다. Claude API로 원문을 보내며, 원문에 없는 내용은 쓰지 않게 합니다.
import { needsKorean } from './translate.mjs';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const TIMEOUT_MS = 90000;
const MAX_TOKENS = 6000;
const MAX_FEATURES = 4;
const FIELD_ORDER = ['제품명', '사이즈', '재질', '제조국', '상품소개', '주요특징', '사용방법', '이미지'];

const SYSTEM = `당신은 문구 편집숍 문보장(文寶藏)의 상품 글을 정리하는 편집자입니다. 상품 페이지에서 가져온 원문을 받아 문보장 상세페이지 말투의 한국어로 고쳐 씁니다.

지켜야 할 것
- 원문에 적힌 사실만 씁니다. 원문에 없는 수치, 소재, 기능, 역사, 인물, 연도, 수상, 인증, 사용 장면을 보태지 않습니다.
- 원문이 비어 있는 항목은 빈 값으로 둡니다. 추측해서 채우지 않습니다.
- 브랜드명, 제품명, 모델명 같은 고유명사는 원문 표기 그대로 둡니다. 숫자와 단위도 그대로 둡니다.
- 차분한 존댓말(…입니다, …합니다)로 씁니다. 과장 표현(최고, 대박, 강력 추천, 역대급, 무조건, 완벽한 등), 느낌표, 이모지를 쓰지 않습니다.
- 번역투를 피하고 한국어로 처음 쓴 글처럼 씁니다. 단어를 순서대로 옮긴 번역문처럼 쓰지 않습니다. 배송, 반품, 가격, 재고 안내는 옮기지 않습니다.

항목별 형식
- intro_title: 상품의 인상을 한 줄로 전하는 제목입니다. 12~28자로 쓰고 따옴표는 붙이지 않습니다. 원문 내용에서만 가져옵니다. 상품소개 원문이 없으면 빈 문자열입니다.
- intro_body: 상품소개 2~3문장을 한 문단으로 씁니다. 무엇인지, 어떻게 만들었는지, 어디에 쓰는지를 원문에서 골라 담습니다. 상품소개 원문이 없으면 빈 문자열입니다.
- features: 주요특징 3~4개를 각각 한 문장으로 씁니다. 번호는 붙이지 않습니다. 주요특징 원문이 있으면 그것을 고쳐 쓰고, 없으면 상품소개 원문에 적힌 내용 가운데 소재, 구조, 기능, 제작 방식처럼 확인되는 특징만 고릅니다. 쓸 내용이 모자라면 개수를 줄이고, 없으면 빈 배열입니다. intro_body의 문장을 되풀이하지 않습니다.
- usage: 사용방법 원문이 있을 때만 순서대로 한 문장씩 씁니다. 없으면 빈 배열입니다. 상품소개에서 사용방법을 지어내지 않습니다.
- size, material, origin: 번역만 합니다. 줄 나눔과 순서를 지키고 값을 빼거나 보태지 않습니다. 원문이 없으면 빈 문자열입니다. 상품소개에서 제조국을 추측하지 않습니다.

말투 예시 (내용은 가져오지 말고 말투만 참고합니다)
- intro_title: 가방 위의 작은 인상주의 화가, Claude
- intro_body: 인상주의 미술에서 영감을 받아 코바늘로 한 땀씩 떠서 완성한 키링 인형입니다. 열쇠에 달거나 가방, 파우치에 걸어 두면 작은 예술의 즐거움을 더해 줍니다.
- features: 겉감은 GOTS · Oeko-Tex 인증 면 100%로 만들었습니다. / 꽃 장식이 함께 달려 있어 가방이나 열쇠에 포인트가 됩니다.

JSON 한 덩어리만 답합니다.`;

const SCHEMA = {
  type: 'object',
  properties: {
    intro_title: { type: 'string' },
    intro_body: { type: 'string' },
    features: { type: 'array', items: { type: 'string' } },
    usage: { type: 'array', items: { type: 'string' } },
    size: { type: 'string' },
    material: { type: 'string' },
    origin: { type: 'string' }
  },
  required: ['intro_title', 'intro_body', 'features', 'usage', 'size', 'material', 'origin'],
  additionalProperties: false
};

function systemPrompt(style) {
  const voice = String(style?.voice || '').trim();
  const example = String(style?.example || '').trim();
  if (!voice && !example) return SYSTEM;
  const parts = [SYSTEM, '원하는 말투가 있으면 문장 결은 그 지시를 따릅니다. 지켜야 할 것(없는 내용 보태지 않기, 고유명사, 숫자)은 그대로입니다.'];
  if (voice) parts.push(`원하는 말투\n${voice}`);
  if (example) parts.push(`이렇게 쓴 글의 예 (내용은 가져오지 말고 문장 결만 따릅니다)\n${example}`);
  return parts.join('\n\n');
}

function apiKey() {
  return String(process.env.ANTHROPIC_API_KEY || '').trim();
}

function modelName() {
  return String(process.env.ANTHROPIC_MODEL || '').trim() || DEFAULT_MODEL;
}

export function isStyleConfigured() {
  return Boolean(apiKey());
}

function fail(message, status = 502) {
  throw Object.assign(new Error(message), { status });
}

const NOT_SAVED = '저장하지 않았습니다.';

function failFor(status, detail) {
  const text = String(detail || '').toLowerCase();
  if (status === 401) fail(`AI 글쓰기 키가 올바르지 않아 ${NOT_SAVED} .env.local의 ANTHROPIC_API_KEY를 확인하고 서버를 다시 시작해 주세요.`);
  if (status === 402 || text.includes('credit') || text.includes('billing') || text.includes('spend')) {
    fail(`AI 글쓰기 결제나 사용 한도 문제로 ${NOT_SAVED} Claude Console에서 결제 상태를 확인해 주세요.`);
  }
  if (status === 403) fail(`AI 글쓰기 키에 사용 권한이 없어 ${NOT_SAVED} Claude Console에서 키 설정을 확인해 주세요.`);
  if (status === 404) fail(`AI 글쓰기 모델(${modelName()})을 찾지 못해 ${NOT_SAVED} .env.local의 ANTHROPIC_MODEL을 확인해 주세요.`);
  if (status === 429) fail(`AI 글쓰기 요청이 많거나 사용 한도에 닿아 ${NOT_SAVED} 잠시 뒤 다시 가져와 주세요.`);
  fail(`글을 다듬지 못해 ${NOT_SAVED} 잠시 뒤 다시 가져와 주세요.`);
}

async function callOnce(source, structured, system) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'anthropic-version': API_VERSION,
        Authorization: `Bearer ${apiKey()}`
      },
      body: JSON.stringify({
        model: modelName(),
        max_tokens: MAX_TOKENS,
        system,
        messages: [{ role: 'user', content: `아래 원문을 고쳐 써 주세요.\n\n${JSON.stringify(source, null, 2)}` }],
        ...(structured ? { output_config: { format: { type: 'json_schema', schema: SCHEMA } } } : {})
      })
    });
    const data = await response.json().catch(() => null);
    return { status: response.status, data };
  } catch (error) {
    return { status: error?.name === 'AbortError' ? 504 : 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function parseAnswer(data) {
  if (!data || data.stop_reason === 'refusal' || data.stop_reason === 'max_tokens') return null;
  const text = (Array.isArray(data.content) ? data.content : [])
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('');
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  if (from < 0 || to <= from) return null;
  try {
    const parsed = JSON.parse(text.slice(from, to + 1));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function askClaude(source, system) {
  let structured = true;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { status, data } = await callOnce(source, structured, system);
    if (status === 200) {
      const answer = parseAnswer(data);
      if (answer) return answer;
      if (attempt >= 1) break;
      continue;
    }
    const detail = data?.error?.message || '';
    // 형식 지정을 받지 않는 모델이면 형식 지정 없이 한 번 더 요청합니다.
    if (status === 400 && structured && /output_config|format|schema/i.test(detail)) {
      structured = false;
      continue;
    }
    const retryable = status === 0 || status === 500 || status === 503 || status === 504 || status === 529;
    if (retryable && attempt === 0) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      continue;
    }
    failFor(status, detail);
  }
  return fail(`글을 다듬지 못해 ${NOT_SAVED} 잠시 뒤 다시 가져와 주세요.`);
}

function clean(value) {
  return String(value ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n');
}

function oneLine(value) {
  return clean(value).replace(/\n+/g, ' ');
}

function lines(value, max) {
  return (Array.isArray(value) ? value : [])
    .map(item => oneLine(item).replace(/^\d{1,2}[.)]?\s+/, ''))
    .filter(Boolean)
    .slice(0, max);
}

function numbersIn(text) {
  return (String(text).match(/\d+(?:[.,]\d+)*/g) || []).map(number => number.replace(/,/g, ''));
}

// 원문에 없던 두 자리 이상의 숫자가 글에 들어갔는지 봅니다. 찾으면 저장은 하되 확인하라고 알립니다.
function strayNumbers(written, source) {
  const known = numbersIn(source).join(' ');
  const stray = new Set();
  for (const number of numbersIn(written)) {
    if (number.replace(/\D/g, '').length < 2) continue;
    if (!known.includes(number)) stray.add(number);
  }
  return [...stray];
}

function reorder(labels) {
  return FIELD_ORDER.filter(label => labels.includes(label));
}

// product의 사이즈, 재질, 상품소개, 주요특징, 사용방법을 고쳐 넣고, 화면에 알릴 말을 돌려줍니다.
export async function applyHouseStyle(product, style = {}) {
  const source = {
    name: clean(product.name),
    size: clean(product.size),
    material: clean(product.material),
    origin: clean(product.origin),
    intro: clean(product.intro),
    features: clean(product.features),
    usage: clean(product.usage)
  };
  // 다듬을 글이 없으면 요청하지 않습니다. 사이즈와 재질만 있으면 번역으로 충분합니다.
  if (!source.intro && !source.features && !source.usage) return { applied: false, notes: [] };
  if (!isStyleConfigured()) {
    return {
      applied: false,
      notes: ['AI 글쓰기 키(ANTHROPIC_API_KEY)가 없어 문보장 말투로 다듬지 못하고 번역만 했습니다.']
    };
  }

  const custom = Boolean(String(style.voice || '').trim() || String(style.example || '').trim());
  const answer = await askClaude(source, systemPrompt(style));
  const title = oneLine(answer.intro_title).replace(/^['"‘’“”「『]+|['"‘’“”」』]+$/g, '');
  const body = clean(answer.intro_body);
  const features = lines(answer.features, MAX_FEATURES);
  const usage = lines(answer.usage, 12);
  if (source.intro && !body) fail(`글을 다듬지 못해 ${NOT_SAVED} 잠시 뒤 다시 가져와 주세요.`);

  const notes = [];
  const written = [];
  if (source.intro) {
    product.intro = title ? `'${title}'\n${body}` : body;
    written.push(product.intro);
  }
  if (source.features || source.intro) {
    const derived = !source.features && features.length > 0;
    if (features.length) {
      product.features = features.map((text, index) => `${String(index + 1).padStart(2, '0')} ${text}`).join('\n');
      written.push(features.join('\n'));
    }
    if (derived) {
      product.found = reorder([...(product.found || []), '주요특징']);
      product.missing = (product.missing || []).filter(label => label !== '주요특징');
      product.skipped = (product.skipped || []).filter(label => label !== '주요특징');
      notes.push('주요특징은 상품소개에 적힌 내용에서 골랐습니다.');
    }
  }
  if (source.usage && usage.length) {
    product.usage = usage.join('\n');
    written.push(product.usage);
  }
  for (const key of ['size', 'material', 'origin']) {
    const value = clean(answer[key]);
    if (!needsKorean(source[key]) || !value) continue;
    product[key] = value;
    written.push(value);
  }

  const stray = strayNumbers(written.join('\n'), Object.values(source).join('\n'));
  if (stray.length) notes.push(`원문에서 찾지 못한 숫자(${stray.join(', ')})가 글에 있습니다. 저장된 글을 확인해 주세요.`);
  notes.unshift(custom ? '저장한 글 스타일로 다듬었습니다.' : '상품소개와 주요특징 등을 문보장 말투로 다듬었습니다.');
  return { applied: true, notes };
}
