// 사용자가 넣은 공개 상품 페이지에서 고른 항목만 읽습니다.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { siteProfile } from './site-profiles.mjs';

const FIELD_LABEL = {
  name: '제품명',
  size: '사이즈',
  material: '재질',
  origin: '제조국',
  intro: '상품소개',
  features: '주요특징',
  usage: '사용방법',
  images: '이미지'
};

// 한글·일본어 이름은 앞뒤에 말이 조금 붙어도 같은 항목으로 봅니다. 영어 이름은 똑같을 때만 봅니다.
const ALIASES = {
  제품명: ['제품명', '상품명', '품명', '품명및모델명'],
  옵션: ['옵션', '옵션명', 'オプション', 'option', 'options'],
  사이즈: [
    '사이즈', '크기', '치수', '규격', '용량', '내용량',
    'サイズ', '寸法', 'サイズ・寸法', '大きさ', '容量', '内容量',
    'size', 'sizes', 'dimension', 'dimensions', 'measurements', 'capacity', 'volume',
    'product size', 'product dimensions', 'item size', 'item dimensions',
    'format', 'formats'
  ],
  재질: [
    '재질', '소재', '제품소재',
    '素材', '材質',
    'material', 'materials', 'composition', 'product material'
  ],
  제조국: [
    '제조국', '제조국가', '원산지', '원산국', '생산국', '생산지',
    '原産国', '原産地', '生産国', '製造国',
    'country of origin', 'country of manufacture', 'made in', 'manufactured in', 'origin',
    'herkunftsland', 'herkunft'
  ],
  상품소개: [
    '상품소개', '제품소개', '상품설명', '제품설명',
    'この商品について', '商品について', '商品説明', '商品紹介', '商品の説明', '製品説明', '製品紹介',
    'description', 'product description', 'item description', 'about this product',
    'about the product', 'about this item', 'overview', 'product overview', 'introduction'
  ],
  주요특징: [
    '주요특징', '제품특징', '특징', '기능', '디자인',
    '特徴', '特長', 'ポイント',
    'features', 'key features', 'main features', 'product features', 'highlights', 'features & benefits'
  ],
  사용방법: [
    '사용방법', '사용법', '사용안내', '이용방법',
    '使い方', '使いかた', '使用方法', '使用法', 'ご利用方法',
    'how to use', 'how to use it', 'usage', 'instructions', 'directions',
    'directions for use', 'instructions for use', 'usage instructions'
  ]
};

const SKIP_VALUE = /상세페이지|상세참조|상품상세참조|상품상세참고|별도표기|별도고지|詳細ページ|商品ページ参照|seedescription|seedetails|seeproductpage|^n\/?a$|^-+$|^없음$|^해당없음$|^なし$|^none$/i;
const HTML_MAX = 3 * 1024 * 1024;
const IMAGE_MAX = 4 * 1024 * 1024;
const IMAGE_TOTAL = 16 * 1024 * 1024;
const IMAGE_MIN = 8 * 1024;
const FETCH_MS = 15000;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function compact(value) {
  return String(value || '').toLowerCase().replace(/[\s·・/()（）[\]:：._\-]/g, '');
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function stripTags(value) {
  return decodeEntities(String(value || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function cleanTitle(value) {
  return stripTags(value).replace(/\s*[-|–—]\s*핫트랙스\s*$/i, '').trim();
}

function cellText(value) {
  const marked = String(value || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return decodeEntities(marked)
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function isPlaceholder(value) {
  const text = String(value || '').replace(/\s+/g, '');
  if (!text) return true;
  return text.length <= 40 && SKIP_VALUE.test(text);
}

const PROSE_MAX = 3000;

function clip(value, max = PROSE_MAX) {
  const text = String(value || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length <= max) return { text, truncated: false };
  return { text: text.slice(0, max).trim(), truncated: true };
}

function isPrivateIPv4(host) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some(part => part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isBlockedHost(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === 'metadata.google.internal' || host === '169.254.169.254') return true;
  if (/^\d+$/.test(host)) return true;
  if (isPrivateIPv4(host)) return true;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
  const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped && isPrivateIPv4(mapped[1])) return true;
  return false;
}

async function assertPublicDns(hostname) {
  if (isIP(hostname.replace(/^\[|\]$/g, ''))) return;
  let records;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    fail('주소를 찾지 못했습니다.');
  }
  if (!records?.length || records.some(record => isBlockedHost(record.address))) {
    fail('이 주소는 열 수 없습니다.');
  }
}

export async function assertPublicHttpUrl(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); }
  catch { fail('주소 형식이 아닙니다.'); }
  if (url.username || url.password) fail('아이디가 포함된 주소는 열지 않습니다.');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') fail('http 또는 https 주소만 열 수 있습니다.');
  if (isBlockedHost(url.hostname)) fail('이 주소는 열 수 없습니다.');
  await assertPublicDns(url.hostname);
  return url.href;
}

function unescapeJs(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\\') {
      out += text[i];
      continue;
    }
    const next = text[++i];
    if (next === undefined) break;
    if (next === 'u' && /^[0-9a-fA-F]{4}/.test(text.slice(i + 1, i + 5))) {
      out += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16));
      i += 4;
      continue;
    }
    const map = { n: '\n', r: '\r', t: '\t' };
    out += map[next] ?? next;
  }
  return out;
}

function sliceJsonObject(text, start) {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

function hottracksProduct(html) {
  const at = html.indexOf('\\"cmdtcode\\":\\"');
  if (at < 0) return null;
  const brace = html.lastIndexOf('{', at);
  if (brace < 0) return null;
  const decoded = unescapeJs(html.slice(brace));
  const start = decoded.indexOf('{');
  const json = sliceJsonObject(decoded, start);
  if (!json) return null;
  try { return JSON.parse(json); }
  catch { return null; }
}

function metaContent(html, key) {
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`,
    'i'
  );
  const match = html.match(pattern);
  return decodeEntities(match?.[1] || match?.[2] || '').trim();
}

function tablePairs(html) {
  const pairs = [];
  for (const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)];
    if (cells.length < 2) continue;
    const label = stripTags(cells[0][1]);
    const value = cells.slice(1).map(cell => cellText(cell[1])).filter(Boolean).join(' ');
    if (!label || !value || label.length > 40) continue;
    pairs.push({ label, value });
  }
  return pairs;
}

function walkLd(node, products, seen) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) walkLd(item, products, seen);
    return;
  }
  const type = Array.isArray(node['@type']) ? node['@type'].join(' ') : String(node['@type'] || '');
  if (/product/i.test(type)) products.push(node);
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') walkLd(value, products, seen);
  }
}

function ldProducts(html) {
  const products = [];
  for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walkLd(JSON.parse(match[1]), products, new Set()); }
    catch { /* 상품 정보가 아닌 스크립트 */ }
  }
  return products;
}

function ldText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return ldText(value[0]);
  if (typeof value === 'object') return ldText(value.name || value.url || value['@id']);
  return '';
}

// 워드프레스·쇼피파이는 같은 사진을 150, 300, 570처럼 여러 크기로 올립니다. 파일 이름에서 그 크기만 빼면 한 장으로 모읍니다.
function imageKey(url) {
  try {
    const parsed = new URL(url);
    // Cloudflare 이미지 주소는 파일 이름 대신 마지막 칸이 original이나 크기 표시입니다. 사진 번호로 같은 장을 모읍니다.
    if (parsed.hostname === 'imagedelivery.net') {
      const id = parsed.pathname.split('/').find(part => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part));
      if (id) return `${parsed.hostname}/${id.toLowerCase()}`;
    }
    const file = decodeURIComponent(parsed.pathname.split('/').pop() || '')
      .toLowerCase()
      .replace(/-scaled(?=\.[a-z0-9]+$)/, '')
      .replace(/-\d{2,5}x\d{2,5}(?=\.[a-z0-9]+$)/, '')
      .replace(/_\d{2,5}x\d{0,5}(?=\.[a-z0-9]+$)/, '')
      .replace(/_x\d{2,5}(?=\.[a-z0-9]+$)/, '');
    const folder = parsed.pathname.slice(0, parsed.pathname.lastIndexOf('/') + 1).toLowerCase();
    return `${parsed.hostname}${folder}${file}`;
  } catch {
    return String(url).toLowerCase();
  }
}

// 같은 사진이면 가장 큰 파일을 남깁니다. 크기 표시가 없는 원본이 제일 크고, 그다음이 -scaled입니다.
function imageScore(url) {
  let name = '';
  try {
    const parsed = new URL(url);
    name = decodeURIComponent(parsed.pathname.split('/').pop() || '');
    if (parsed.hostname === 'imagedelivery.net') {
      if (/^original$/i.test(name)) return 3_000_000_000;
      const width = /(?:^|[,/])w=(\d{2,5})/i.exec(parsed.pathname);
      const height = /(?:^|[,/])h=(\d{2,5})/i.exec(parsed.pathname);
      if (width) return Number(width[1]) * (height ? Number(height[1]) : Number(width[1]));
    }
  } catch { return 0; }
  if (/-scaled(?=\.[a-z0-9]+$)/i.test(name)) return 1_000_000_000;
  const sized = /(?:-|_)(\d{2,5})x(\d{0,5})(?=\.[a-z0-9]+$)/i.exec(name);
  if (sized) return Number(sized[1]) * (Number(sized[2]) || Number(sized[1]));
  return 2_000_000_000;
}

function acceptedImageUrl(raw, pageUrl) {
  if (!raw) return '';
  let absolute = decodeEntities(raw).replace(/\\\//g, '/').trim();
  try { absolute = new URL(absolute, pageUrl).href; }
  catch { return ''; }
  const lower = absolute.toLowerCase();
  if (!/^https?:\/\//.test(lower)) return '';
  if (/logo|icon|sprite|favicon|badge|spacer|pixel|blank\.|\/_next\/static\/|img-isms|\/resources\/images\//.test(lower)) return '';
  if (/\.(svg|js|css|woff2?)(\?|$)/.test(lower)) return '';
  const gallery = /\/sih\/fit-in\/|\/gift\/pdt\/|\/gift\/work\//.test(lower);
  const stores = /\/\/imagedelivery\.net\//.test(lower) && !/\.gif(?:\/|$)/.test(lower);
  const file = /\.(jpe?g|png|webp|gif)(\?|$)/.test(lower);
  if (!gallery && !stores && !file) return '';
  return absolute;
}

function keepImage(list, url) {
  const key = imageKey(url);
  const index = list.findIndex(item => imageKey(item) === key);
  if (index === -1) {
    if (list.length >= 8) return;
    list.push(url);
    return;
  }
  if (imageScore(url) > imageScore(list[index])) list[index] = url;
}

function rememberImages(list, urls, pageUrl) {
  for (const raw of urls) {
    const absolute = acceptedImageUrl(raw, pageUrl);
    if (absolute) keepImage(list, absolute);
  }
  return list;
}

function sliceJsonArray(text, start) {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

// 마젠토 상품 갤러리는 initialImages에 큰 사진 주소를 넣어 둡니다. 그 목록이 있으면 메뉴 사진은 섞지 않습니다.
function magentoGalleryUrls(html) {
  const marker = String(html).indexOf('"initialImages"');
  if (marker < 0) return [];
  const start = String(html).indexOf('[', marker);
  if (start < 0 || start - marker > 40) return [];
  let images;
  try { images = JSON.parse(sliceJsonArray(html, start)); }
  catch { return []; }
  if (!Array.isArray(images)) return [];
  const urls = [];
  for (const image of images) {
    if (!image || typeof image !== 'object') continue;
    const raw = image.full || image.img || image.thumb;
    if (typeof raw === 'string' && raw.trim()) urls.push(raw.trim());
  }
  return urls;
}

function colormeBlock(html, className) {
  const source = String(html || '');
  const open = /<div\b([^>]*)>/gi;
  for (const match of source.matchAll(open)) {
    const classes = (match[1].match(/class=["']([^"']*)["']/i)?.[1] || '').split(/\s+/);
    if (!classes.includes(className)) continue;
    return elementInner(source, 'div', match.index + match[0].length);
  }
  return '';
}

// ColorMe(shop-pro.jp)는 상품명을 h2에, 모델 번호를 그 옆 span에 둡니다.
function colormeName(html) {
  const match = /<h2\b[^>]*class=["'][^"']*\bproduct__name\b[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i.exec(String(html || ''));
  if (!match) return '';
  const inner = match[1].replace(/<span\b[^>]*class=["'][^"']*\bproduct__model\b[^"']*["'][^>]*>[\s\S]*?<\/span>/i, ' ');
  return cleanTitle(inner).slice(0, 160);
}

function colormeModel(html) {
  return elementText(html, 'span', { className: 'product__model' }).slice(0, 40);
}

function colormeExplain(html) {
  const block = colormeBlock(html, 'product__explain');
  if (!block) return { intro: '', size: '', material: '' };
  const visible = block.replace(/<span\b[^>]*style=["'][^"']*color:\s*#fff(?:fff)?\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ');
  const lines = cellText(visible).split('\n').map(line => line.trim()).filter(Boolean);
  const sizeLines = lines.filter(line => /(?:size|サイズ)\s*[:：]/i.test(line));
  const material = lines.find((line, index) => {
    if (sizeLines.includes(line) || line.length < 2 || line.length > 30) return false;
    if (/[0-9０-９。．.!?！？:：]/.test(line) || /^[＊*]/.test(line)) return false;
    return lines.slice(index + 1).some(next => sizeLines.includes(next));
  }) || '';
  const intro = lines.filter(line => !sizeLines.includes(line) && line !== material && !/^[＊*]/.test(line)).join('\n');
  return { intro, size: sizeLines.join('\n'), material };
}

function colormeGallery(html) {
  const source = String(html || '');
  const start = source.search(/class=["'][^"']*\bproduct__image\b/i);
  if (start < 0) return [];
  const slice = source.slice(start, start + 12000);
  const end = slice.search(/class=["'][^"']*\bproduct__explain\b/i);
  const block = end > 0 ? slice.slice(0, end) : slice;
  return [...block.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(match => match[1]);
}

function classInners(html, tag, className) {
  const source = String(html || '');
  const open = new RegExp(`<${tag}\\b([^>]*)>`, 'gi');
  const list = [];
  for (const match of source.matchAll(open)) {
    if (!attrsMatch(match[1], { className })) continue;
    list.push(elementInner(source, tag, match.index + match[0].length));
  }
  return list;
}

// Makeshop 상품 화면은 소개와 【素材】【サイズ】를 description-text에 나눠 둡니다.
function blockLines(html) {
  return cellText(String(html || '').replace(/<\/(p|div|li|h[1-6])>/gi, '<br>'))
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

function makeshopCopy(html) {
  const blocks = classInners(html, 'div', 'description-text');
  if (!blocks.length) return { intro: '', size: '', material: '', features: '' };
  const intro = [];
  const size = [];
  const features = [];
  let material = '';
  let lineup = false;
  for (const block of blocks) {
    const lines = blockLines(block).filter(line => !/^[＃#]/.test(line));
    const spec = lines.some(line => /^【[^】]*(?:素材|材質|サイズ)】/.test(line));
    if (!spec) {
      intro.push(...lines);
      continue;
    }
    for (const line of lines) {
      const hit = /^【([^】]+)】\s*(.*)$/.exec(line);
      if (hit) {
        lineup = hit[1].includes('ラインナップ');
        if (/素材|材質/.test(hit[1]) && hit[2]) material = hit[2];
        else if (hit[1].includes('サイズ') && hit[2]) size.push(`${hit[1]} ${hit[2]}`);
        else if (lineup && hit[2]) features.push(hit[2]);
        continue;
      }
      if (lineup || /^[※*]/.test(line)) features.push(line);
    }
  }
  return {
    intro: intro.join('\n'),
    size: size.join('\n'),
    material,
    features: features.join('\n')
  };
}

function makeshopCode(html) {
  const match = String(html || '').match(/data-brandcode=["']([^"']+)["']/i);
  return match ? match[1].trim().slice(0, 40) : '';
}

function makeshopGallery(html) {
  const source = String(html || '');
  const urls = [];
  for (const className of ['item-image-large', 'item-image-small']) {
    const at = source.search(new RegExp(`class=["'][^"']*\\b${className}\\b`));
    if (at < 0) continue;
    const slice = source.slice(at, at + 24000);
    const end = slice.search(/class=["'][^"']*\b(?:detail-right|description-text)\b/);
    const block = end > 0 ? slice.slice(0, end) : slice;
    for (const match of block.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) urls.push(match[1]);
  }
  return urls;
}

// 만수야 상품 화면은 이름을 .intro h2에, 소개를 .mceContentBody에, 규격과 사진을 .product-spec에 둡니다.
function masuyaPage(html) {
  const source = String(html || '');
  return /class=["'][^"']*\bproduct-spec\b/.test(source) && /class=["'][^"']*\bintro\b/.test(source);
}

function masuyaCopy(html) {
  if (!masuyaPage(html)) return { name: '', intro: '', size: '', features: '' };
  const introBlock = classInners(html, 'div', 'intro')[0] || '';
  const name = cleanTitle((/<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(introBlock) || [])[1] || '').slice(0, 160);
  const body = classInners(introBlock, 'div', 'mceContentBody')[0] || '';
  const intro = blockLines(body).filter(line => line !== name).join('\n');
  const spec = classInners(html, 'div', 'product-spec')[0] || '';
  const overview = /<dt\b[^>]*>\s*商品概要\s*<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/i.exec(spec);
  const lines = cellText(overview?.[1] || '')
    .split('\n')
    .map(line => line.replace(/\u3000/g, ' ').trim())
    .filter(Boolean);
  const size = [];
  const features = [];
  for (const line of lines) {
    if (/サイズ|範囲|余白|升目|\d\s*mm|判/.test(line) || /^[（(]/.test(line)) size.push(line);
    else features.push(line);
  }
  return { name, intro, size: size.join('\n'), features: features.join('\n') };
}

// STORES 상품 화면은 이름을 h1.item_name에, 소개를 상품 설명 칸에, 사진을 imagedelivery에 둡니다.
function storesPage(html) {
  const source = String(html || '');
  return /data-wbs-item-detail/.test(source) || (/class=["'][^"']*\bitem_name\b/.test(source) && /item_detail_container/.test(source));
}

function storesCopy(html) {
  if (!storesPage(html)) return { name: '', intro: '', size: '', material: '', usage: '' };
  const name = cleanTitle(elementText(html, 'h1', { className: 'item_name' })).slice(0, 160);
  const described = /<div\b[^>]*\bdata-wbs-item-description\b[^>]*>([\s\S]*?)<\/div>/i.exec(html);
  const intro = blockLines(described?.[1] || classInners(html, 'div', 'item_detail_container')[0] || '').join('\n');
  const lines = intro.split('\n').map(line => line.trim()).filter(Boolean);
  const size = lines.filter(line => /^(?:サイズ|寸法|サイズ[・･]?寸法)\s*[:：]/.test(line)).join('\n');
  const material = lines.filter(line => /^(?:素材|材質)\s*[:：]/.test(line)).join('\n');
  const attention = lines.findIndex(line => /^attention\b/i.test(line));
  const usage = attention >= 0 ? lines.slice(attention + 1).filter(line => /^※/.test(line)).join('\n') : '';
  return { name, intro, size, material, usage };
}

function storesGallery(html) {
  if (!storesPage(html)) return [];
  const urls = [];
  const product = ldProducts(html)[0] || {};
  const listed = Array.isArray(product.image) ? product.image : (product.image ? [product.image] : []);
  for (const item of listed) {
    const href = typeof item === 'string' ? item : (item?.url || item?.contentUrl || '');
    if (href) urls.push(href);
  }
  if (urls.length) return urls;
  for (const match of String(html).matchAll(/<img\b([^>]*\bdata-wbs-item-image\b[^>]*)>/gi)) {
    const src = /\bsrc=["']([^"']+)["']/i.exec(match[1])?.[1];
    if (src) urls.push(src);
  }
  return urls;
}

function masuyaGallery(html) {
  if (!masuyaPage(html)) return [];
  const spec = classInners(html, 'div', 'product-spec')[0] || '';
  const urls = [];
  for (const match of spec.matchAll(/<a\b([^>]*)>/gi)) {
    if (!/\blightbox\b/i.test(match[1])) continue;
    const href = /\bhref=["']([^"']+)["']/i.exec(match[1])?.[1];
    if (href) urls.push(href);
  }
  if (urls.length) return urls;
  for (const match of spec.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
    if (!/link-back|link-next|btn-story/i.test(match[1])) urls.push(match[1]);
  }
  return urls;
}

function productImageUrls(html, pageUrl) {
  const found = [];
  // 우커머스 상품 갤러리는 사진마다 원본 주소를 data-large_image로 갖고 있습니다. 그 목록이 있으면 그 사진만 씁니다.
  const gallery = [...String(html).matchAll(/data-large_image=["']([^"']+)["']/gi)].map(match => match[1]);
  if (gallery.length) return { urls: rememberImages(found, gallery, pageUrl), final: true };
  const magento = magentoGalleryUrls(html);
  if (magento.length) return { urls: rememberImages(found, magento, pageUrl), final: true };
  const colorme = colormeGallery(html);
  if (colorme.length) return { urls: rememberImages(found, colorme, pageUrl), final: true };
  const makeshop = makeshopGallery(html);
  if (makeshop.length) return { urls: rememberImages(found, makeshop, pageUrl), final: true };
  const masuya = masuyaGallery(html);
  if (masuya.length) return { urls: rememberImages(found, masuya, pageUrl), final: true };
  const stores = storesGallery(html);
  if (stores.length) return { urls: rememberImages(found, stores, pageUrl), final: true };
  const raws = [metaContent(html, 'og:image')];
  for (const match of html.matchAll(/https?:\\?\/\\?\/[^"'\\\s<>]+/g)) raws.push(match[0]);
  return { urls: rememberImages(found, raws, pageUrl), final: false };
}

function textLines(html) {
  const marked = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|dt|dd)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(marked)
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// "Made in Italy"처럼 콜론 없이 한 줄로만 적힌 제조국입니다. 긴 문장 안의 말은 집지 않습니다.
function originValue(raw) {
  const value = String(raw || '').replace(/[.。]$/, '').trim();
  if (!value || value.length > 40 || /[。.!?]/.test(value) || value.split(/\s+/).length > 4) return '';
  return value;
}

function originLine(line) {
  const text = String(line || '').trim();
  if (!text || text.length > 60) return '';
  const labeled = /^(?:made in|manufactured in|country of origin|country of manufacture|herkunftsland)\s*[:：]?\s*(.+)$/i.exec(text);
  const korean = labeled ? null : /^(?:제조국|제조국가|원산지|원산국|생산국|生産国|製造国|原産国)\s*[:：]?\s*(.+)$/.exec(text);
  const value = originValue((labeled || korean)?.[1]);
  if (value) return value;
  if (/^[\u4e00-\u9fff]{1,8}製$/.test(text)) return text;
  return '';
}

function sectionField(line) {
  const key = compact(String(line || '').replace(/^[■●▪\d.\-\s]+/, ''));
  if (key.length < 2 || key.length > 24) return '';
  for (const [field, names] of Object.entries(ALIASES)) {
    if (field === '제품명' || field === '옵션') continue;
    if (names.some(name => compact(name) === key)) return field;
  }
  return '';
}

function pairsFromProse(html) {
  const pairs = [];
  const loose = [];
  let current = null;
  for (const line of textLines(html)) {
    const inline = /^(.{1,20}?)\s*[:：]\s*(.+)$/.exec(line);
    const inlineField = inline ? sectionField(inline[1]) : '';
    if (inlineField) {
      current = null;
      pairs.push({ label: inlineField, value: inline[2].trim() });
      continue;
    }
    const origin = originLine(line);
    if (origin) {
      current = null;
      pairs.push({ label: '제조국', value: origin });
      continue;
    }
    const field = sectionField(line);
    if (field) {
      current = { label: field, value: '' };
      pairs.push(current);
      continue;
    }
    if (current) current.value = `${current.value} ${line}`.trim();
    else loose.push(line);
  }
  return { pairs: pairs.filter(pair => pair.value), loose: loose.join('\n') };
}

function optionNamesFromProduct(product, pageUrl) {
  const specs = Array.isArray(product?.specs) ? product.specs : [];
  const url = String(pageUrl || '');
  const matched = specs.filter(spec => spec?.specSaleCmdtid && url.includes(String(spec.specSaleCmdtid)));
  const chosen = matched.length ? matched : specs;
  const names = [];
  for (const spec of chosen) {
    const name = String(spec?.specName || '').trim();
    if (name && !isPlaceholder(name) && name.length <= 40) names.push(name);
  }
  if (!matched.length) {
    for (const option of Array.isArray(product?.options) ? product.options : []) {
      const name = String(option?.optName || option?.optionName || option?.name || option?.specName || '').trim();
      if (name && !isPlaceholder(name) && name.length <= 40) names.push(name);
    }
  }
  return [...new Set(names)];
}

function sectionText(html) {
  return textLines(String(html || '').replace(/<table[\s\S]*?<\/table>/gi, ' ')).join('\n');
}

function headingSections(html) {
  const pairs = [];
  const pattern = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>([\s\S]*?)(?=<h[1-6]\b|$)/gi;
  for (const match of String(html || '').matchAll(pattern)) {
    const field = sectionField(stripTags(match[2]));
    if (!field) continue;
    const value = sectionText(match[3]);
    if (value) pairs.push({ label: field, value });
  }
  return pairs;
}

// 접었다 펴는 칸(details)의 제목이 찾는 항목이면 그 안의 글을 읽습니다.
function detailsSections(html) {
  const pairs = [];
  const pattern = /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi;
  for (const match of String(html || '').matchAll(pattern)) {
    const field = sectionField(stripTags(match[1]));
    if (!field) continue;
    const value = sectionText(match[2]);
    if (value) pairs.push({ label: field, value });
  }
  return pairs;
}

function dlPairs(html) {
  const pairs = [];
  for (const match of String(html || '').matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)) {
    const label = stripTags(match[1]);
    const value = stripTags(match[2]);
    if (label && value && label.length <= 40) pairs.push({ label, value });
  }
  return pairs;
}

const LEARN_FIELDS = ['name', 'code', 'size', 'material', 'origin', 'intro', 'features', 'usage'];

function attrsMatch(attrs, { className = '', id = '' }) {
  if (id && !new RegExp(`\\bid=["']${id}["']`, 'i').test(attrs)) return false;
  if (!className) return true;
  const classes = (attrs.match(/class=["']([^"']*)["']/i)?.[1] || '').split(/\s+/);
  return classes.includes(className);
}

function elementInner(source, tag, from) {
  const token = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  token.lastIndex = from;
  let depth = 1;
  let match = token.exec(source);
  while (match) {
    if (match[1]) depth -= 1;
    else depth += 1;
    if (depth === 0) return source.slice(from, match.index);
    match = token.exec(source);
  }
  return source.slice(from, from + 4000);
}

// 메뉴, 머리말, 꼬리말에 있는 같은 이름의 제목을 상품 설명으로 읽지 않도록 본문만 남깁니다.
function elementText(html, tag, { className = '', id = '' } = {}) {
  const source = String(html || '');
  const open = new RegExp(`<${tag}\\b([^>]*)>`, 'gi');
  for (const match of source.matchAll(open)) {
    if (!attrsMatch(match[1], { className, id })) continue;
    const text = stripTags(elementInner(source, tag, match.index + match[0].length));
    if (text && !/^n\/?a$/i.test(text)) return text;
  }
  return '';
}

// 배운 사이트의 규칙이 있으면 그 위치의 글을 먼저 씁니다.
function elementTexts(html, tag, { className = '', id = '' } = {}) {
  const source = String(html || '');
  const open = new RegExp(`<${tag}\\b([^>]*)>`, 'gi');
  const texts = [];
  for (const match of source.matchAll(open)) {
    if (!attrsMatch(match[1], { className, id })) continue;
    const text = stripTags(elementInner(source, tag, match.index + match[0].length));
    if (text && !/^n\/?a$/i.test(text)) texts.push(text);
  }
  return texts;
}

function readLearned(html, pageUrl, pairs) {
  const fields = siteProfile(pageUrl)?.fields;
  if (!fields || typeof fields !== 'object') return {};
  const source = contentHtml(html);
  const learned = {};
  for (const key of LEARN_FIELDS) {
    const spec = fields[key];
    if (!spec || typeof spec !== 'object') continue;
    let text = '';
    const tag = String(spec.tag || '').toLowerCase();
    if (/^[a-z0-9]+$/.test(tag)) {
      const texts = elementTexts(source, tag, { className: String(spec.class || ''), id: String(spec.id || '') });
      const prose = key === 'intro' || key === 'features' || key === 'usage';
      text = prose ? (texts.sort((a, b) => b.length - a.length)[0] || '') : (texts[0] || '');
    }
    if (!text && spec.label) {
      const want = compact(spec.label);
      text = pairs.find(pair => compact(pair.label) === want)?.value || '';
    }
    text = String(text || '').trim();
    if (text && !isPlaceholder(text)) learned[key] = text;
  }
  return learned;
}

function productHeading(html) {
  const content = contentHtml(html);
  return cleanTitle(elementText(content, 'h1', { className: 'product_title' }) || elementText(content, 'h1')).slice(0, 160);
}

function visibleSku(html) {
  return elementText(html, 'span', { className: 'sku' }).slice(0, 40);
}

function labeledSku(pairs) {
  const wanted = new Set(['sku', '상품코드', '품번', '품목코드'].map(compact));
  const hit = (pairs || []).find(pair => wanted.has(compact(pair.label)));
  return hit ? String(hit.value || '').split('\n')[0].trim().slice(0, 40) : '';
}

function attributeSku(html) {
  const match = String(html || '').match(/\bdata-product-sku=["']([^"']+)["']/i);
  return match ? decodeEntities(match[1]).trim().slice(0, 40) : '';
}

// 마젠토는 짧은 소개와 본문 설명을 product attribute 칸에 넣습니다.
function magentoDescription(html) {
  const source = String(html || '');
  const blocks = { overview: '', description: '' };
  const open = /<div\b([^>]*)>/gi;
  for (const match of source.matchAll(open)) {
    const classes = (match[1].match(/class=["']([^"']*)["']/i)?.[1] || '').split(/\s+/);
    if (!classes.includes('product') || !classes.includes('attribute')) continue;
    const kind = classes.includes('description') ? 'description' : classes.includes('overview') ? 'overview' : '';
    if (!kind || blocks[kind]) continue;
    blocks[kind] = stripTags(elementInner(source, 'div', match.index + match[0].length));
  }
  const parts = [blocks.overview, blocks.description].map(part => part.trim()).filter(Boolean);
  if (parts.length === 2 && parts[1].includes(parts[0])) return parts[1];
  return parts.join('\n\n');
}

// 브라우저 탭 제목은 "상품명 — 상점이름"인 경우가 많습니다. 상품명 쪽에 붙는 붙임표는 건드리지 않습니다.
function titleFallback(html) {
  const title = stripTags((/<title>([\s\S]*?)<\/title>/i.exec(String(html || '')) || [])[1] || '');
  const cut = title.replace(/\s+[|–—]\s+[^|–—]{2,40}$/u, '').replace(/｜[^｜]{2,60}$/u, '').trim();
  if (!cut || cut.length > 160 || isPlaceholder(cut)) return '';
  return cut;
}

// 설명 문단 안에 "Material: ..."처럼 적힌 줄은 그 항목으로 빼냅니다.
function expandLabeled(pairs) {
  const expanded = [];
  for (const pair of pairs) {
    const kept = [];
    for (const line of String(pair?.value || '').split('\n')) {
      const inline = /^(.{1,24}?)\s*[:：]\s*(\S.*)$/.exec(line.trim());
      const field = inline ? sectionField(inline[1]) : '';
      if (field && field !== '상품소개') expanded.push({ label: inline[1].trim(), value: inline[2].trim() });
      else if (line.trim()) kept.push(line.trim());
    }
    const value = kept.join('\n').trim();
    if (value) expanded.push({ ...pair, value });
  }
  return expanded;
}

function withoutNameLine(value, name) {
  const key = compact(name);
  return String(value || '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => {
      if (!line) return false;
      if (key && compact(line) === key) return false;
      if (sectionField(line) === '상품소개' && labelNames('상품소개').some(name => compact(line) === name)) return false;
      if (line.length <= 2 && !/[0-9a-z가-힣]/i.test(line)) return false;
      if (/^&[a-z0-9#]+;?$/i.test(line)) return false;
      return true;
    })
    .join('\n')
    .trim();
}

// 우커머스 설명 탭만 읽습니다. 제목 다음을 페이지 끝까지 읽으면 검색창과 쿠키 안내까지 상품소개가 됩니다.
function panelText(html, id) {
  const source = String(html || '');
  const marker = source.search(new RegExp(`id=["']${id}["']`, 'i'));
  if (marker < 0) return '';
  const openEnd = source.indexOf('>', marker);
  if (openEnd < 0) return '';
  const rest = source.slice(openEnd + 1);
  let end = Math.min(rest.length, 4000);
  for (const stop of ['<!-- #product-', 'single_product_summary_related', 'id="tab-', "id='tab-"]) {
    const at = rest.toLowerCase().indexOf(stop.toLowerCase());
    if (at > 0 && at < end) end = at;
  }
  return sectionText(rest.slice(0, end));
}

function contentHtml(html) {
  const cleaned = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/?noscript\b[^>]*>/gi, ' ')
    .replace(/<(header|footer|nav|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = /<main\b[\s\S]*<\/main>/i.exec(cleaned);
  return main ? main[0] : cleaned;
}

export function extractFromHtml(html, pageUrl = 'https://example.com/') {
  const product = hottracksProduct(html) || {};
  const ld = ldProducts(html)[0] || {};
  const description = product.cmdtDtlDscr || ldText(ld.description) || '';
  const prose = pairsFromProse(description);
  const content = contentHtml(html);
  const name = cleanTitle(
    product.cmdtName
    || ldText(ld.name)
    || colormeName(html)
    || elementText(html, 'h2', { className: 'product-name' })
    || masuyaCopy(html).name
    || storesCopy(html).name
    || productHeading(html)
    || metaContent(html, 'og:title')
    || titleFallback(html)
  );
  const images = productImageUrls(html, pageUrl);
  let pairs = [...tablePairs(content), ...dlPairs(content), ...headingSections(content), ...detailsSections(content), ...prose.pairs];
  for (const line of textLines(content)) {
    const origin = originLine(line);
    if (origin) pairs.push({ label: '제조국', value: origin });
  }
  const descriptionTab = panelText(content, 'tab-description');
  const colorme = colormeExplain(html);
  const makeshop = makeshopCopy(html);
  const masuya = masuyaCopy(html);
  const stores = storesCopy(html);
  const shopDescription = descriptionTab || magentoDescription(content) || colorme.intro || makeshop.intro || masuya.intro || stores.intro;
  if (shopDescription) {
    pairs = pairs.filter(pair => sectionField(pair.label) !== '상품소개');
    pairs.push({ label: 'description', value: shopDescription });
  }
  if (colorme.size) pairs.push({ label: 'サイズ', value: colorme.size });
  if (colorme.material) pairs.push({ label: '素材', value: colorme.material });
  if (makeshop.size) pairs.push({ label: 'サイズ', value: makeshop.size });
  if (makeshop.material) pairs.push({ label: '素材', value: makeshop.material });
  if (makeshop.features) pairs.push({ label: '特徴', value: makeshop.features });
  if (masuya.size) pairs.push({ label: 'サイズ', value: masuya.size });
  if (masuya.features) pairs.push({ label: '特徴', value: masuya.features });
  if (stores.size) pairs.push({ label: 'サイズ', value: stores.size });
  if (stores.material) pairs.push({ label: '素材', value: stores.material });
  if (stores.usage) pairs.push({ label: '使い方', value: stores.usage });
  return applyFacts({
    code: String(product.cmdtcode || ld.sku || ld.gtin13 || ld.gtin || ld.productID || visibleSku(html) || labeledSku(pairs) || attributeSku(html) || colormeModel(html) || makeshopCode(html) || '').trim(),
    name,
    optionNames: optionNamesFromProduct(product, pageUrl),
    prose: prose.loose,
    subtitle: cleanTitle(product.sbttName || product.cmdtEtcDscr || ''),
    pairs,
    imageUrls: images.urls,
    imagesFinal: images.final,
    learned: readLearned(html, pageUrl, expandLabeled(pairs))
  });
}

function shopifyImageUrl(raw, pageUrl) {
  let url;
  try { url = new URL(String(raw || ''), pageUrl); }
  catch { return ''; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  // 크기 파라미터를 빼야 상점이 가진 원본 해상도가 나옵니다.
  url.searchParams.delete('width');
  url.searchParams.delete('height');
  url.searchParams.delete('crop');
  return url.href;
}

// Shopify 상점은 상품 주소 뒤에 .js를 붙이면 상품 사진 목록과 옵션을 그대로 내줍니다.
async function readShopify(html, pageUrl) {
  if (!/cdn\.shopify\.com|myshopify\.com|Shopify\.theme/.test(html)) return null;
  let url;
  try { url = new URL(pageUrl); }
  catch { return null; }
  const match = /^(.*\/products\/[^/]+?)\/?$/.exec(url.pathname);
  if (!match) return null;
  let product;
  try {
    const result = await fetchPublic(`${url.origin}${match[1]}.js`, {
      accept: 'application/json,text/javascript,*/*;q=0.5',
      maxBytes: HTML_MAX
    });
    product = JSON.parse(result.body.toString('utf8'));
  } catch {
    return null;
  }
  if (!product || typeof product !== 'object' || !Array.isArray(product.variants)) return null;
  const variants = product.variants.filter(variant => variant && typeof variant === 'object');
  const picked = variants.find(variant => String(variant.id) === url.searchParams.get('variant'));
  // 고르지 않은 옵션을 모두 제품명에 붙이면 이름이 옵션 목록이 됩니다. 주소에 옵션이 있을 때만 그 이름을 씁니다.
  const optionNames = (picked ? [picked] : [])
    .map(variant => String(variant.title || '').trim())
    .filter(title => title && title !== 'Default Title' && title.length <= 60);
  const imageUrls = [];
  for (const raw of Array.isArray(product.images) ? product.images : []) {
    const image = shopifyImageUrl(raw, pageUrl);
    if (image && !imageUrls.includes(image)) imageUrls.push(image);
    if (imageUrls.length >= 8) break;
  }
  const prose = pairsFromProse(product.description || '');
  return {
    code: String((picked || variants[0])?.sku || '').trim(),
    name: cleanTitle(product.title || ''),
    optionNames: [...new Set(optionNames)],
    prose: prose.loose,
    subtitle: '',
    pairs: prose.pairs,
    imageUrls
  };
}

function labelNames(label) {
  return (ALIASES[label] || [label]).map(compact).filter(name => name.length >= 2);
}

function pairMatches(pageLabel, want) {
  const page = compact(pageLabel);
  if (page.length < 2 || page.length > 24) return false;
  return labelNames(want).some(name => {
    if (page === name) return true;
    if (/^[\x00-\x7f]+$/.test(name)) return false;
    return page.includes(name) && page.length <= name.length + 6;
  });
}

function withoutBoilerplate(value) {
  return String(value || '')
    .split('\n')
    .map(line => line
      .split(/(?<=[.!?。])\s+/)
      .map(part => part.trim())
      .filter(part => part && !/핫트랙스에서 추천하는|교보문고/.test(part))
      .join(' '))
    .filter(Boolean)
    .join('\n')
    .trim();
}

function rejectLooseProse(value, name) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (isPlaceholder(text) || text.length < 12) return true;
  if (/핫트랙스에서 추천하는|교보문고|로그인|장바구니/.test(text)) return true;
  const compactText = text.replace(/\s/g, '');
  const compactName = String(name || '').replace(/\s/g, '');
  if (compactName && (compactText === compactName || (compactText.startsWith(compactName) && compactText.length < compactName.length + 20))) return true;
  return false;
}

function collectField(pairs, field, { prose }) {
  const hits = [];
  let sawPlaceholder = false;
  for (const pair of pairs) {
    if (!pairMatches(pair.label, field)) continue;
    const value = String(pair.value || '').replace(/[ \t]+/g, ' ').trim();
    if (!value) continue;
    const cleaned = prose ? withoutBoilerplate(value) : value;
    if (isPlaceholder(cleaned)) {
      sawPlaceholder = true;
      continue;
    }
    if (!prose && cleaned.length > 500) continue;
    const clipped = clip(cleaned, prose ? PROSE_MAX : 500);
    if (!clipped.text || hits.some(hit => hit.value === clipped.text)) continue;
    hits.push({ label: String(pair.label || field).trim(), value: clipped.text, truncated: clipped.truncated });
  }
  return { hits, sawPlaceholder };
}

function joinHits(hits, withLabel) {
  if (!hits.length) return { value: '', truncated: false };
  if (hits.length === 1) return { value: hits[0].value, truncated: hits[0].truncated };
  const value = hits.map(hit => (withLabel ? `${hit.label} ${hit.value}` : hit.value)).join(withLabel ? ' / ' : '\n');
  return { value, truncated: hits.some(hit => hit.truncated) };
}

function optionNamesFromPairs(pairs) {
  const names = [];
  for (const pair of pairs) {
    if (!pairMatches(pair.label, '옵션')) continue;
    for (const part of String(pair.value || '').split(/[/、,|]/)) {
      const name = part.trim();
      if (name && !isPlaceholder(name) && name.length <= 40) names.push(name);
    }
  }
  return names;
}

function learnedClip(value, max) {
  const clipped = clip(value, max);
  return { value: clipped.text, truncated: clipped.truncated };
}

function applyFacts(base) {
  const pairs = expandLabeled(base.pairs || []);
  const learned = base.learned || {};
  const name = learned.name ? cleanTitle(learned.name) : (base.name || '');
  let size = joinHits(collectField(pairs, '사이즈', { prose: false }).hits, true);
  let material = joinHits(collectField(pairs, '재질', { prose: false }).hits, true);
  let origin = joinHits(collectField(pairs, '제조국', { prose: false }).hits, true);
  if (learned.size) size = learnedClip(learned.size, 500);
  if (learned.material) material = learnedClip(learned.material, 500);
  if (learned.origin) origin = learnedClip(learned.origin, 80);
  if (origin.value.length > 80) origin = { value: origin.value.slice(0, 80).trim(), truncated: true };
  const introHit = joinHits(collectField(pairs, '상품소개', { prose: true }).hits, false);
  let features = joinHits(collectField(pairs, '주요특징', { prose: true }).hits, false);
  let usage = joinHits(collectField(pairs, '사용방법', { prose: true }).hits, false);
  let intro = withoutNameLine(introHit.value, name);
  let introTruncated = introHit.truncated;
  const loose = withoutBoilerplate(base.prose);
  if (!intro && loose && !rejectLooseProse(loose, name)) {
    const clipped = clip(withoutNameLine(loose, name), PROSE_MAX);
    intro = clipped.text;
    introTruncated = clipped.truncated;
  }
  if (!size.value) {
    const formats = String(intro || '').split('\n').map(line => line.trim()).filter(line => /^(?:format|formato)\b/i.test(line) && /\d/.test(line));
    if (formats.length) size = { value: formats.join('\n'), truncated: false };
  }
  if (!intro && base.subtitle && !isPlaceholder(base.subtitle) && base.subtitle !== name) {
    intro = clip(base.subtitle, 300).text;
  }
  if (learned.intro) {
    const clipped = clip(withoutNameLine(learned.intro, name), PROSE_MAX);
    intro = clipped.text;
    introTruncated = clipped.truncated;
  }
  if (learned.features) features = learnedClip(learned.features, PROSE_MAX);
  if (learned.usage) usage = learnedClip(learned.usage, PROSE_MAX);
  const skipped = [];
  if (!size.value && collectField(pairs, '사이즈', { prose: false }).sawPlaceholder) skipped.push(FIELD_LABEL.size);
  if (!material.value && collectField(pairs, '재질', { prose: false }).sawPlaceholder) skipped.push(FIELD_LABEL.material);
  if (!origin.value && collectField(pairs, '제조국', { prose: false }).sawPlaceholder) skipped.push(FIELD_LABEL.origin);
  if (!intro && collectField(pairs, '상품소개', { prose: true }).sawPlaceholder) skipped.push(FIELD_LABEL.intro);
  if (!features.value && collectField(pairs, '주요특징', { prose: true }).sawPlaceholder) skipped.push(FIELD_LABEL.features);
  if (!usage.value && collectField(pairs, '사용방법', { prose: true }).sawPlaceholder) skipped.push(FIELD_LABEL.usage);
  const combinedOptions = [...new Set([...(base.optionNames || []), ...optionNamesFromPairs(pairs)])];
  return {
    code: String(learned.code || base.code || '').trim().slice(0, 80),
    name,
    optionNames: combinedOptions.slice(0, 20),
    optionTruncated: combinedOptions.length > 20,
    size: size.value,
    material: material.value,
    origin: origin.value,
    intro,
    features: features.value,
    usage: usage.value,
    truncated: [size, material, origin, introHit, features, usage].some(item => item.truncated) || introTruncated,
    skipped,
    pairs,
    prose: base.prose || '',
    subtitle: base.subtitle || '',
    imageUrls: base.imageUrls || [],
    imagesFinal: Boolean(base.imagesFinal),
    learned
  };
}

function mergeExtracted(base, extra) {
  const pairs = [...(base.pairs || [])];
  const seen = new Set(pairs.map(pair => `${compact(pair.label)}:${pair.value}`));
  for (const pair of extra.pairs || []) {
    const key = `${compact(pair.label)}:${pair.value}`;
    if (!pair.label || seen.has(key)) continue;
    seen.add(key);
    pairs.push(pair);
  }
  const imageUrls = [...(base.imageUrls || [])];
  // 상품 사진 목록을 상점에서 직접 받았으면 화면의 다른 사진을 섞지 않습니다.
  for (const url of base.imagesFinal ? [] : (extra.imageUrls || [])) keepImage(imageUrls, url);
  const optionNames = [...new Set([...(base.optionNames || []), ...(extra.optionNames || [])])];
  const learned = { ...(extra.learned || {}) };
  for (const [key, value] of Object.entries(base.learned || {})) {
    if (value) learned[key] = value;
  }
  return applyFacts({
    code: base.code || extra.code || '',
    name: base.name || extra.name || '',
    optionNames,
    prose: base.prose || extra.prose || '',
    subtitle: base.subtitle || extra.subtitle || '',
    pairs,
    imageUrls,
    imagesFinal: Boolean(base.imagesFinal),
    learned
  });
}

function nameHasOption(name, option) {
  const escaped = String(option).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[\\s(/])${escaped}(?:$|[\\s)/])`).test(String(name || ''));
}

function nameWithOptions(name, optionNames) {
  const options = (optionNames || []).filter(option => option && !nameHasOption(name, option));
  if (!name || !options.length) return name || '';
  return `${name} (${options.join(' / ')})`;
}

export function pickProduct(extracted, { typedCode } = {}) {
  const name = nameWithOptions(extracted.name, extracted.optionNames);
  const code = extracted.code || '';
  const found = [];
  const missing = [];
  const skipped = [...(extracted.skipped || [])];
  const facts = [
    ['name', name],
    ['size', extracted.size],
    ['material', extracted.material],
    ['origin', extracted.origin],
    ['intro', extracted.intro],
    ['features', extracted.features],
    ['usage', extracted.usage]
  ];
  for (const [key, value] of facts) {
    const label = FIELD_LABEL[key];
    if (value) found.push(label);
    else if (!skipped.includes(label)) missing.push(label);
  }
  const typed = String(typedCode || '').replace(/[\s-]/g, '');
  const pageCode = String(code || '').replace(/[\s-]/g, '');
  const warnings = [];
  if (typed && pageCode && typed !== pageCode) {
    warnings.push(`입력한 코드와 페이지의 상품코드(${code})가 다릅니다. 입력한 코드를 유지했습니다.`);
  }
  if (extracted.optionTruncated) warnings.push('옵션이 많아 제품명에는 20개만 붙였습니다.');
  if (extracted.truncated) warnings.push('본문이 길어 앞부분만 가져왔습니다.');
  return {
    code: typedCode || code || '',
    pageCode: code || '',
    name,
    size: extracted.size || '',
    material: extracted.material || '',
    origin: extracted.origin || '',
    intro: extracted.intro || '',
    features: extracted.features || '',
    usage: extracted.usage || '',
    imageUrls: extracted.imageUrls || [],
    found,
    missing,
    skipped,
    warning: warnings.join(' ')
  };
}

async function readLimited(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.from(await response.arrayBuffer());
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

// 없는 페이지는 안내 화면("404 Not Found")이 상품처럼 저장되지 않도록 가져오기를 멈춥니다.
function isGone(status) {
  return status === 404 || status === 410;
}

function goneError(status) {
  return Object.assign(new Error(`페이지를 찾지 못했습니다. 주소를 확인해 주세요. (${status})`), { status: 502, gone: true });
}

async function fetchPublic(rawUrl, { accept, maxBytes }) {
  let current = await assertPublicHttpUrl(rawUrl);
  for (let hop = 0; hop < 5; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_MS);
    let response;
    try {
      response = await fetch(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MoonbojangDetail/1.0)',
          'Accept': accept
        }
      });
    } catch (error) {
      if (error?.name === 'AbortError') fail('페이지를 불러오는 데 시간이 너무 걸렸습니다.', 504);
      fail('페이지에 연결하지 못했습니다.', 502);
    } finally {
      clearTimeout(timer);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) fail('페이지 이동 주소를 읽지 못했습니다.', 502);
      current = await assertPublicHttpUrl(new URL(location, current).href);
      continue;
    }
    if (isGone(response.status)) throw goneError(response.status);
    if (!response.ok) fail(`페이지를 열지 못했습니다. (${response.status})`, 502);
    const body = await readLimited(response, maxBytes);
    if (!body) fail('페이지가 너무 커서 읽지 못했습니다.', 413);
    return { url: current, body, type: response.headers.get('content-type') || '' };
  }
  fail('페이지 이동이 너무 많습니다.', 502);
}

function charsetName(raw) {
  const name = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (!name) return '';
  if (name === 'euc-jp' || name === 'eucjp' || name === 'x-euc-jp') return 'euc-jp';
  if (name === 'shift-jis' || name === 'sjis' || name === 'windows-31j' || name === 'cp932' || name === 'ms932') return 'shift_jis';
  if (name === 'utf-8' || name === 'utf8') return 'utf-8';
  return name;
}

// 일본 상점은 EUC-JP나 Shift_JIS로 보내는 경우가 있어, 헤더와 meta의 글자 코드를 보고 읽습니다.
function decodeHtml(buffer, contentType = '') {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
  const header = /charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType)?.[1] || '';
  const head = bytes.subarray(0, 2048).toString('latin1');
  const meta = /charset\s*=\s*["']?([^\s"'/>]+)/i.exec(head)?.[1] || '';
  const charset = charsetName(header) || charsetName(meta) || 'utf-8';
  try { return new TextDecoder(charset).decode(bytes); }
  catch { return bytes.toString('utf8'); }
}

function mimeFrom(buffer, header, url) {
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50) return 'image/png';
  if (buffer[0] === 0x47 && buffer[1] === 0x49) return 'image/gif';
  if (buffer.slice(0, 4).toString() === 'RIFF' && buffer.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  const type = header.split(';')[0].trim().toLowerCase();
  if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)) return type;
  return '';
}

function imageExt(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  return 'jpg';
}

// 첫 장이 대표사진이라 코드만 이름으로 쓰고, 나머지는 코드_1, 코드_2로 잇습니다.
function imageFileName(code, mime, index) {
  const safe = String(code || 'image').replace(/[\\/:*?"<>|\s]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
  const base = safe || 'image';
  return `${index ? `${base}_${index}` : base}.${imageExt(mime)}`;
}

// AVIF로 내주는 상점이 있어 JPG, PNG, GIF를 먼저 달라고 요청합니다.
const IMAGE_ACCEPT = 'image/jpeg,image/png,image/gif,*/*;q=0.5';
const IMAGE_ORIGINAL_MAX = 20 * 1024 * 1024;
// 작업실에 보관하는 파일은 저장소 한도(5MB) 안에 두고, 더 큰 원본은 주소만 기억했다가 폴더 저장 때 받습니다.
const IMAGE_STORE_MAX = 5 * 1024 * 1024;

function pixelArea(buffer, mime) {
  if (mime === 'image/png' && buffer.length > 24) return buffer.readUInt32BE(16) * buffer.readUInt32BE(20);
  if (mime === 'image/gif' && buffer.length > 10) return buffer.readUInt16LE(6) * buffer.readUInt16LE(8);
  if (mime === 'image/jpeg') {
    let at = 2;
    while (at + 9 < buffer.length && buffer[at] === 0xff) {
      const marker = buffer[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return buffer.readUInt16BE(at + 7) * buffer.readUInt16BE(at + 5);
      }
      at += 2 + buffer.readUInt16BE(at + 2);
    }
  }
  return buffer.length;
}

// 크기 표시가 붙은 주소면, 그 표시를 뺀 원본 파일 주소를 만듭니다.
function fullerUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('width');
    parsed.searchParams.delete('height');
    parsed.searchParams.delete('crop');
    const file = decodeURIComponent(parsed.pathname.split('/').pop() || '');
    const bare = file.replace(/-scaled(?=\.[a-z0-9]+$)/i, '').replace(/-\d{2,5}x\d{2,5}(?=\.[a-z0-9]+$)/i, '');
    if (bare && bare !== file) {
      parsed.pathname = `${parsed.pathname.slice(0, parsed.pathname.lastIndexOf('/') + 1)}${encodeURIComponent(bare)}`;
    }
    const next = parsed.href;
    return next === url ? '' : next;
  } catch {
    return '';
  }
}

async function fetchImageFile(url, maxBytes) {
  try {
    const result = await fetchPublic(url, { accept: IMAGE_ACCEPT, maxBytes });
    const mime = mimeFrom(result.body, result.type, result.url);
    if (!mime || result.body.length < IMAGE_MIN) return null;
    return { url: result.url, body: result.body, mime, area: pixelArea(result.body, mime) };
  } catch {
    return null;
  }
}

async function reducedImage(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('width', '2000');
    if (parsed.href === url) return null;
    return await fetchImageFile(parsed.href, IMAGE_STORE_MAX);
  } catch {
    return null;
  }
}

async function downloadImages(urls, code) {
  const images = [];
  let total = 0;
  let failed = 0;
  for (const url of urls) {
    if (images.length >= 8) break;
    const gallery = await fetchImageFile(url, IMAGE_ORIGINAL_MAX);
    const fuller = fullerUrl(url);
    const original = fuller ? await fetchImageFile(fuller, IMAGE_ORIGINAL_MAX) : null;
    const files = [gallery, original].filter(Boolean);
    const best = files.sort((a, b) => b.area - a.area)[0];
    let stored = files.filter(file => file.body.length <= IMAGE_STORE_MAX).sort((a, b) => b.area - a.area)[0];
    if (!stored) stored = await reducedImage((best && best.url) || url);
    if (!stored || total + stored.body.length > IMAGE_TOTAL) {
      failed += 1;
      continue;
    }
    total += stored.body.length;
    images.push({
      name: imageFileName(code, stored.mime, images.length),
      src: `data:${stored.mime};base64,${stored.body.toString('base64')}`,
      remote: (best || stored).url
    });
  }
  return { images, failed };
}

export async function fetchRemoteImage(rawUrl) {
  await assertPublicHttpUrl(rawUrl);
  const file = await fetchImageFile(rawUrl, IMAGE_ORIGINAL_MAX);
  if (!file) fail('이미지를 받지 못했습니다.', 502);
  return { buffer: file.body, mime: file.mime };
}

function challengeDocument(status, title, html) {
  if (status === 403 || status === 429 || status === 503) return true;
  const head = `${title || ''}\n${String(html || '').slice(0, 5000)}`;
  return /captcha challenge|잠시만 기다리십시오|just a moment|cf-browser-verification|challenge-platform|attention required/i.test(head);
}

function challengeError(status) {
  return Object.assign(new Error(`페이지를 열지 못했습니다. (${status || 403})`), { status: 502, challenge: true });
}

async function prepareProductPage(browser) {
  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36');
  await page.setRequestInterception(true);
  page.on('request', request => {
    let allowed = false;
    try {
      const target = new URL(request.url());
      allowed = (target.protocol === 'http:' || target.protocol === 'https:') && !isBlockedHost(target.hostname);
    } catch { allowed = false; }
    if (allowed) request.continue().catch(() => {});
    else request.abort().catch(() => {});
  });
  return page;
}

async function openProductDocument(page, url) {
  const opened = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
  let status = opened?.status() || 0;
  if (isGone(status)) throw goneError(status);
  let title = await page.title().catch(() => '');
  let html = await page.content().catch(() => '');
  if (challengeDocument(status, title, html)) {
    const until = Date.now() + 6000;
    while (Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 500));
      title = await page.title().catch(() => '');
      html = await page.content().catch(() => '');
      if (!challengeDocument(0, title, html) && /<h1[\s>]/i.test(html)) {
        status = 200;
        break;
      }
    }
  }
  if (challengeDocument(status, title, html)) throw challengeError(status);
  if (status >= 400) fail(`페이지를 열지 못했습니다. (${status})`, 502);
}

async function renderProductPage(browser, url) {
  if (!browser) throw Object.assign(new Error('브라우저를 열지 못했습니다.'), { status: 503 });
  const page = await prepareProductPage(browser);
  try {
    await openProductDocument(page, url);
    await page.waitForNetworkIdle({ idleTime: 600, timeout: 8000 }).catch(() => {});
    await page.evaluate(() => window.scrollTo(0, Math.max(document.body.scrollHeight, document.documentElement.scrollHeight))).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 700));
    const html = await page.content();
    const sectionNames = Object.entries(ALIASES)
      .filter(([field]) => field !== '제품명')
      .flatMap(([, names]) => names.map(compact));
    const dom = await page.evaluate(names => {
      const text = element => (element?.innerText || '').replace(/\s+/g, ' ').trim();
      const block = element => (element?.innerText || '').split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
      const key = label => label.toLowerCase().replace(/[\s·・/()（）[\]:：._\-]/g, '');
      const known = new Set(names);
      const pairs = [];
      document.querySelectorAll('tr').forEach(row => {
        const cells = [...row.children].filter(cell => cell.tagName === 'TH' || cell.tagName === 'TD');
        if (cells.length < 2) return;
        const label = text(cells[0]);
        const value = cells.slice(1).map(text).filter(Boolean).join(' ');
        if (label && value && label.length <= 40 && value.length <= 2000) pairs.push({ label, value });
      });
      document.querySelectorAll('dl').forEach(list => {
        const terms = [...list.querySelectorAll(':scope > dt')];
        const values = [...list.querySelectorAll(':scope > dd')];
        terms.forEach((term, index) => {
          const label = text(term);
          const value = text(values[index]);
          if (label && value && label.length <= 40) pairs.push({ label, value });
        });
      });
      const title = text(document.querySelector('h1.item_name, h1'));
      document.querySelectorAll('h1,h2,h3,h4,h5,dt').forEach(head => {
        if (head.closest('header,footer,nav,aside')) return;
        const label = text(head);
        if (label.length > 30 || !known.has(key(label))) return;
        const chunks = [];
        let sibling = head.nextElementSibling;
        let guard = 0;
        while (sibling && guard < 6 && !/^H[1-5]$|^DT$/.test(sibling.tagName)) {
          const bit = block(sibling);
          if (bit) chunks.push(bit);
          if (chunks.join('\n').length > 3000) break;
          sibling = sibling.nextElementSibling;
          guard += 1;
        }
        const value = chunks.join('\n').trim();
        if (value) pairs.push({ label, value: value.slice(0, 3000) });
      });
      document.querySelectorAll('details').forEach(box => {
        if (box.closest('header,footer,nav,aside')) return;
        const summary = box.querySelector(':scope > summary');
        const label = text(summary);
        if (!label || label.length > 30 || !known.has(key(label))) return;
        const value = [...box.children].filter(child => child !== summary).map(block).filter(Boolean).join('\n');
        if (value) pairs.push({ label, value: value.slice(0, 3000) });
      });
      const images = [...document.querySelectorAll('img')]
        .map(image => image.currentSrc || image.src)
        .filter(src => typeof src === 'string' && src.startsWith('http'));
      return { title, pairs, images };
    }, sectionNames);
    const fromDom = extractFromHtml(html, url);
    const merged = mergeExtracted(fromDom, {
      name: fromDom.name || cleanTitle(dom.title),
      pairs: dom.pairs,
      imageUrls: [],
      optionNames: [],
      prose: '',
      subtitle: ''
    });
    if (!merged.imagesFinal) rememberImages(merged.imageUrls, dom.images, url);
    return { extracted: merged, html };
  } finally {
    await page.close().catch(() => {});
  }
}

async function readWithBrowser(openBrowser, url) {
  try {
    return await renderProductPage(await openBrowser(), url);
  } catch (error) {
    if (!error?.challenge) throw error;
  }
  let owned = null;
  try {
    let browser = null;
    try { browser = await openBrowser({ fresh: true }); }
    catch { browser = null; }
    if (!browser) {
      const { launchBrowser } = await import('./browser.mjs');
      owned = await launchBrowser();
      browser = owned;
    }
    return await renderProductPage(browser, url);
  } finally {
    if (owned) await owned.close().catch(() => {});
  }
}

function needsBrowser(extracted) {
  const skipped = new Set(extracted.skipped || []);
  if (!extracted.name) return true;
  if (!extracted.size && !skipped.has(FIELD_LABEL.size)) return true;
  if (!extracted.material && !skipped.has(FIELD_LABEL.material)) return true;
  if (!extracted.intro && !extracted.features && !extracted.usage) return true;
  if (!extracted.imageUrls?.length) return true;
  return false;
}

async function loadProduct(url, openBrowser) {
  let extracted = {
    code: '', name: '', optionNames: [], size: '', material: '', origin: '', intro: '', features: '', usage: '',
    skipped: [], pairs: [], imageUrls: [], learned: {}
  };
  let pageUrl = url;
  let html = '';
  try {
    const result = await fetchPublic(url, { accept: 'text/html,application/xhtml+xml', maxBytes: HTML_MAX });
    pageUrl = result.url;
    html = decodeHtml(result.body, result.type);
    extracted = extractFromHtml(html, pageUrl);
    const shop = await readShopify(html, pageUrl);
    if (shop) {
      const gallery = shop.imageUrls.length > 0;
      extracted = mergeExtracted(
        { ...extracted, imageUrls: gallery ? shop.imageUrls : extracted.imageUrls, imagesFinal: gallery },
        { ...shop, imageUrls: [] }
      );
    }
  } catch (error) {
    if (!openBrowser || error?.gone || error?.status === 400 || error?.status === 413) throw error;
  }

  let browserWarning = '';
  if (openBrowser && needsBrowser(extracted)) {
    try {
      const rendered = await readWithBrowser(openBrowser, pageUrl);
      html = rendered.html || html;
      extracted = mergeExtracted(extracted, rendered.extracted);
    } catch (error) {
      browserWarning = '화면을 연 뒤의 표는 읽지 못했습니다.';
      if (!extracted.name && !(extracted.pairs || []).length && !(extracted.imageUrls || []).length) {
        if (error?.status) throw error;
        fail('페이지를 열지 못했습니다. Chrome 또는 Edge가 있는지도 확인해 주세요.', 502);
      }
    }
  }
  return { pageUrl, html, extracted, browserWarning };
}

function isCollectionListing(rawUrl) {
  try {
    const path = new URL(rawUrl).pathname.toLowerCase();
    if (/\/products\//.test(path)) return false;
    return /\/collections(?:\/[^/]+)?\/?$/.test(path);
  } catch {
    return false;
  }
}

export async function fetchProductPage({ url, typedCode, openBrowser }) {
  if (isCollectionListing(url)) {
    fail('상품 페이지 주소를 넣어 주세요. 컬렉션 목록에서는 상품 정보를 가져올 수 없습니다.', 400);
  }
  const loaded = await loadProduct(url, openBrowser);
  const extracted = loaded.extracted;
  const browserWarning = loaded.browserWarning;
  const picked = pickProduct(extracted, { typedCode });
  if (browserWarning && picked.missing.length) {
    picked.warning = picked.warning ? `${picked.warning} ${browserWarning}` : browserWarning;
  }
  let images = [];
  let failed = 0;
  if (picked.imageUrls.length) {
    const downloaded = await downloadImages(picked.imageUrls, picked.code);
    images = downloaded.images;
    failed = downloaded.failed;
  }
  const notes = [];
  if (images.length) picked.found.push(FIELD_LABEL.images);
  else if (failed) notes.push(`이미지 ${failed}장을 찾았지만 형식이나 용량 때문에 저장하지 못했습니다.`);
  else picked.missing.push(FIELD_LABEL.images);
  if (images.length && failed) notes.push(`이미지 ${failed}장은 형식이나 용량 때문에 저장하지 못했습니다.`);
  if (images.length && !picked.code) notes.push('상품 코드가 없어 이미지 이름에 코드를 붙이지 못했습니다.');
  if (notes.length) picked.warning = [picked.warning, ...notes].filter(Boolean).join(' ');
  return {
    code: picked.code,
    pageCode: picked.pageCode,
    name: picked.name,
    size: picked.size,
    material: picked.material,
    origin: picked.origin,
    intro: picked.intro,
    features: picked.features,
    usage: picked.usage,
    images,
    found: picked.found,
    missing: picked.missing,
    skipped: picked.skipped,
    warning: picked.warning
  };
}

const CHOICE_TOKEN = /^[A-Za-z0-9_-]{1,80}$/;

function elementSpec(element) {
  const spec = { tag: element.tag };
  if (element.class) spec.class = element.class;
  if (element.id) spec.id = element.id;
  return spec;
}

function sameSpec(left, right) {
  if (!left || !right) return false;
  return String(left.tag || '') === String(right.tag || '')
    && String(left.class || '') === String(right.class || '')
    && String(left.id || '') === String(right.id || '')
    && String(left.label || '') === String(right.label || '');
}

function choiceClass(attrs) {
  const raw = attrs.match(/class=["']([^"']*)["']/i)?.[1] || '';
  const tokens = raw.split(/\s+/).filter(token => CHOICE_TOKEN.test(token));
  const rank = [
    /sku|artikel|gtin|ean/,
    /description|overview|summary/,
    /material|composition/,
    /origin|country|herkunft|made/,
    /dimension|size|format/,
    /feature|highlight/,
    /usage|instruction/,
    /title|name/,
    /spec|attr/,
    /product/
  ];
  let best = '';
  let bestRank = rank.length;
  for (const token of tokens) {
    const at = rank.findIndex(pattern => pattern.test(token));
    if (at >= 0 && at < bestRank) {
      best = token;
      bestRank = at;
    }
  }
  return best || tokens[0] || '';
}

function choiceId(attrs) {
  const raw = attrs.match(/\bid=["']([^"']*)["']/i)?.[1] || '';
  const token = raw.split(/\s+/)[0] || '';
  return CHOICE_TOKEN.test(token) ? token : '';
}

function collectChoiceElements(html) {
  const source = contentHtml(html);
  const found = [];
  const open = /<(h1|h2|h3|p|span|li|td|dd|dt|th|strong)\b([^>]*)>/gi;
  for (const match of source.matchAll(open)) {
    if (found.length >= 240) break;
    const tag = match[1].toLowerCase();
    const className = choiceClass(match[2]);
    const id = choiceId(match[2]);
    if (!className && !id) continue;
    const text = stripTags(elementInner(source, tag, match.index + match[0].length));
    if (!text || text.length > 900 || isPlaceholder(text)) continue;
    found.push({ tag, class: className, id, text });
  }
  return found;
}

function pushChoice(list, spec, text) {
  const key = JSON.stringify(spec);
  if (list.some(item => item.key === key)) return;
  const where = spec.label
    ? `항목 ${spec.label}`
    : `${spec.tag}${spec.id ? `#${spec.id}` : ''}${spec.class ? `.${spec.class}` : ''}`;
  list.push({
    key,
    spec,
    where,
    text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 140)
  });
}

// 학습 화면에서 고를 수 있는 위치입니다. 고른 위치는 같은 사이트의 다른 상품에도 씁니다.
export function fieldChoices(html, pageUrl, product = {}) {
  const content = contentHtml(html);
  const pairs = [
    ...tablePairs(content),
    ...dlPairs(content),
    ...headingSections(content),
    ...detailsSections(content)
  ];
  const elements = collectChoiceElements(html);
  const saved = siteProfile(pageUrl)?.fields || {};
  const choices = {};
  for (const key of LEARN_FIELDS) {
    const options = [];
    if (key === 'name') {
      for (const element of elements) {
        const hint = `${element.class} ${element.id}`;
        if (element.tag !== 'h1' && !/title|name|product/i.test(hint)) continue;
        if (element.text.length > 160) continue;
        pushChoice(options, elementSpec(element), element.text);
      }
    } else if (key === 'code') {
      for (const element of elements) {
        const hint = `${element.class} ${element.id}`;
        const looksLikeCode = /sku|code|artikel|ean|gtin/i.test(hint) || /^[A-Za-z0-9][A-Za-z0-9._/-]{1,24}$/.test(element.text);
        if (!looksLikeCode || element.text.length > 40) continue;
        pushChoice(options, elementSpec(element), element.text);
      }
      for (const pair of pairs) {
        if (!/sku|code|상품코드|품번|제품코드|형번|artikel/.test(compact(pair.label))) continue;
        pushChoice(options, { label: pair.label.trim() }, pair.value);
      }
    } else {
      const label = FIELD_LABEL[key];
      const matched = [];
      const rest = [];
      for (const pair of pairs) {
        const name = String(pair.label || '').trim();
        if (!name || name.length > 40) continue;
        (sectionField(name) === label ? matched : rest).push(pair);
      }
      for (const pair of [...matched, ...rest].slice(0, 16)) {
        pushChoice(options, { label: pair.label.trim() }, pair.value);
      }
      const hint = {
        size: /size|dimension|measure/,
        material: /material|composition/,
        origin: /origin|country|herkunft|made-in|made_in/,
        intro: /description|summary|overview|intro/,
        features: /feature|highlight/,
        usage: /usage|instruction|howto|how-to/
      }[key];
      for (const element of elements) {
        if (!hint.test(`${element.class} ${element.id}`)) continue;
        pushChoice(options, elementSpec(element), element.text);
      }
    }
    const want = compact(product[key]);
    const savedSpec = saved[key];
    const index = options.findIndex(option => sameSpec(option.spec, savedSpec) || (want && compact(option.text) === want));
    if (index > 0) options.unshift(...options.splice(index, 1));
    choices[key] = options.slice(0, 12).map((option, optionIndex) => ({
      where: option.where,
      text: option.text,
      spec: option.spec,
      picked: index >= 0 && optionIndex === 0
    }));
  }
  return choices;
}

function plausibleCode(code) {
  const text = String(code || '').trim();
  if (text.length < 2 || text.length > 40) return false;
  return text.split(/\s+/).length <= 2;
}

function isProductExtract(extracted) {
  const name = String(extracted?.name || '').trim();
  if (!name || /too many requests|access denied|just a moment|attention required/i.test(name)) return false;
  if (plausibleCode(extracted.code)) return true;
  if (extracted.size || extracted.material) return true;
  return String(extracted.intro || '').trim().length > 40;
}

function choiceTextMatches(choice, productText) {
  const left = compact(choice?.text);
  const right = compact(productText);
  if (!left || !right) return false;
  if (left === right) return true;
  if (choice?.spec?.label && left.length >= 3 && right.includes(left)) return true;
  if (left.length >= 40 && (right.startsWith(left) || left.startsWith(right))) return true;
  const shorter = Math.min(left.length, right.length);
  const longer = Math.max(left.length, right.length);
  if (shorter < 8 || !(left.includes(right) || right.includes(left))) return false;
  return shorter / longer >= 0.6;
}

function confidentChoice(key, option) {
  const spec = option?.spec || {};
  const hint = `${spec.class || ''} ${spec.id || ''}`;
  const label = compact(spec.label);
  if (key === 'name') return spec.tag === 'h1' && /title|name|product/i.test(hint) && String(option.text || '').length <= 160;
  if (key === 'code') {
    if (label && /sku|code|상품코드|품번|제품코드|형번|artikel/.test(label)) return true;
    return /sku|code|artikel/i.test(hint) && String(option.text || '').length <= 40;
  }
  if (label && sectionField(spec.label) === FIELD_LABEL[key]) return true;
  const pattern = {
    size: /size|dimension|measure|format/,
    material: /material|composition/,
    origin: /origin|country|herkunft|made/,
    intro: /description|summary|overview|intro/,
    features: /feature|highlight/,
    usage: /usage|instruction|howto|how-to/
  }[key];
  return Boolean(pattern && pattern.test(hint));
}

// 이미 읽어 낸 글과 같은 위치를 먼저 기억하고, 없으면 항목 이름이나 칸 이름이 분명한 위치만 기억합니다.
export function learnSpecs(html, pageUrl, product = {}) {
  const choices = fieldChoices(html, pageUrl, product);
  const fields = {};
  for (const key of LEARN_FIELDS) {
    const options = choices[key] || [];
    const matched = options.filter(option => option.spec && choiceTextMatches(option, product[key]));
    const prose = key === 'intro' || key === 'features' || key === 'usage';
    matched.sort((left, right) => {
      if (!prose) {
        const labelDelta = Number(Boolean(right.spec.label)) - Number(Boolean(left.spec.label));
        if (labelDelta) return labelDelta;
      }
      return compact(right.text).length - compact(left.text).length;
    });
    const longEnough = !prose || compact(matched[0]?.text).length >= 40;
    if (String(product[key] || '').trim() && matched[0] && longEnough) {
      fields[key] = matched[0].spec;
      continue;
    }
    const structural = options.filter(option => confidentChoice(key, option));
    if (!structural.length) continue;
    if (key === 'intro' || key === 'features' || key === 'usage') {
      structural.sort((left, right) => right.text.length - left.text.length);
    }
    fields[key] = structural[0].spec;
  }
  return fields;
}

function localeOf(pathname) {
  return String(pathname || '').toLowerCase().match(/\/([a-z]{2}(?:[_-][a-z0-9]{2,3})?)(?:\/|$)/)?.[1] || '';
}

function rankProductLinks(html, pageUrl) {
  let pageHost = '';
  try { pageHost = new URL(pageUrl).hostname.replace(/^www\./, ''); }
  catch { return []; }
  const scored = new Map();
  const consider = (raw, score) => {
    if (!raw || score <= 0) return;
    let url;
    try { url = new URL(decodeEntities(raw), pageUrl); }
    catch { return; }
    if (url.hostname.replace(/^www\./, '') !== pageHost) return;
    const pageLocale = localeOf(new URL(pageUrl).pathname);
    const linkLocale = localeOf(url.pathname);
    if (pageLocale && linkLocale && pageLocale.slice(0, 2) !== linkLocale.slice(0, 2)) return;
    url.hash = '';
    url.search = '';
    const path = url.pathname.toLowerCase();
    if (/\/(?:media|static|cache|catalog)\//.test(path)) return;
    if (/\.(css|js|png|jpe?g|svg|webp|gif|ico|woff2?|xml|json|pdf)$/i.test(path)) return;
    if (/\/(cart|checkout|account|login|search|wishlist|customer|contact|about|policy|privacy|blog|news|wp-|feed|xmlrpc)\b/i.test(path)) return;
    if (/(gift-?wrap|gift-?packag|wrapping|giftcard|gift-card)/i.test(path)) return;
    const href = url.href;
    scored.set(href, Math.max(scored.get(href) || 0, score));
  };
  for (const match of String(html).matchAll(/<a\b([^>]*)>/gi)) {
    const tag = match[1];
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    let path = '';
    try { path = new URL(decodeEntities(href), pageUrl).pathname.toLowerCase(); }
    catch { continue; }
    let score = 0;
    if (/\/products\/[^/]+\/?$/.test(path) || /\/collections\/[^/]+\/products\/[^/]+/.test(path)) score = 80;
    else if (/\/product\/[^/]+\/?$/.test(path)) score = 80;
    else if (/\/view\/item\/\d+/.test(path)) score = 75;
    else if (/\/(?:item|items|goods)\/[^/]+/.test(path)) score = 70;
    else if (/\/shop\/.+\.html$/.test(path)) {
      score = /\/collections\//.test(path) ? 20 : ((path.match(/-/g) || []).length >= 2 && path.length > 36 ? 65 : 25);
    }
    else if (/\/(?:category|categories|collections|catalog|shop)\//.test(path)) score = 20;
    if (/product/i.test(tag) && path.split('/').filter(Boolean).length >= 1) score = Math.max(score, 65);
    consider(href, score);
  }
  const plain = String(html).replace(/\\\//g, '/');
  for (const match of plain.matchAll(/\/(?:products|product)\/[a-z0-9][a-z0-9-]*/gi)) consider(match[0], 80);
  for (const match of plain.matchAll(/\/view\/item\/\d+/gi)) consider(match[0], 75);
  for (const match of plain.matchAll(/\/shop\/[a-z0-9][a-z0-9/_-]*\.html/gi)) {
    const path = match[0].toLowerCase();
    const score = /\/collections\//.test(path) ? 20 : ((path.match(/-/g) || []).length >= 2 && path.length > 36 ? 65 : 25);
    consider(path, score);
  }
  return [...scored.entries()]
    .map(([url, score]) => ({ url, score }))
    .sort((a, b) => b.score - a.score || b.url.length - a.url.length);
}

async function findProductPage(html, pageUrl) {
  const visited = new Set([pageUrl]);
  const originLocale = localeOf(new URL(pageUrl).pathname);
  const sameLocale = url => {
    if (!originLocale) return true;
    const locale = localeOf(new URL(url).pathname);
    return !locale || locale.slice(0, 2) === originLocale.slice(0, 2);
  };
  async function walk(source, from, depth) {
    const links = rankProductLinks(source, from).filter(link => !visited.has(link.url) && sameLocale(link.url));
    const pool = links.filter(link => link.score >= 25);
    const sections = pool.filter(link => (link.url.match(/-/g) || []).length <= 3).slice(0, 2);
    const pages = pool.filter(link => link.score >= 60 && !sections.includes(link)).slice(0, 4);
    const direct = [...sections, ...pages];
    const categories = links.filter(link => link.score < 60).slice(0, 2);
    let dug = 0;
    for (const link of direct) {
      visited.add(link.url);
      let loaded;
      try { loaded = await loadProduct(link.url); }
      catch { continue; }
      if (!sameLocale(loaded.pageUrl)) continue;
      if (isProductExtract(loaded.extracted)) return loaded;
      if (depth >= 1 || dug >= 2) continue;
      dug += 1;
      const children = rankProductLinks(loaded.html, loaded.pageUrl)
        .filter(item => item.score >= 60 && !visited.has(item.url))
        .slice(0, 3);
      for (const child of children) {
        visited.add(child.url);
        let page;
        try { page = await loadProduct(child.url); }
        catch { continue; }
        if (!sameLocale(page.pageUrl)) continue;
        if (isProductExtract(page.extracted)) return page;
      }
    }
    if (depth >= 1) return null;
    for (const link of categories) {
      visited.add(link.url);
      let loaded;
      try { loaded = await loadProduct(link.url); }
      catch { continue; }
      if (!sameLocale(loaded.pageUrl)) continue;
      if (isProductExtract(loaded.extracted)) return loaded;
      const nested = await walk(loaded.html, loaded.pageUrl, depth + 1);
      if (nested) return nested;
    }
    return null;
  }
  return walk(html, pageUrl, 0);
}

function publicProduct(extracted) {
  return {
    name: extracted.name || '',
    code: extracted.code || '',
    size: extracted.size || '',
    material: extracted.material || '',
    origin: extracted.origin || '',
    intro: extracted.intro || '',
    features: extracted.features || '',
    usage: extracted.usage || '',
    images: extracted.imageUrls?.length || 0
  };
}

// 가게 첫 화면이면 그 안의 상품 페이지를 찾아, 이후 같은 사이트에서 쓸 정보 위치를 정합니다.
export async function learnFromSite({ url, openBrowser }) {
  let loaded = await loadProduct(url, openBrowser);
  let followed = false;
  if (!isProductExtract(loaded.extracted)) {
    const found = await findProductPage(loaded.html, loaded.pageUrl);
    if (found) {
      loaded = found;
      followed = true;
    }
  }
  const product = publicProduct(loaded.extracted);
  const ready = isProductExtract(loaded.extracted);
  return {
    pageUrl: loaded.pageUrl,
    followed,
    product,
    fields: ready ? learnSpecs(loaded.html, loaded.pageUrl, product) : {},
    choices: fieldChoices(loaded.html, loaded.pageUrl, product),
    warning: loaded.browserWarning || ''
  };
}

export async function inspectProductPage({ url, openBrowser }) {
  const loaded = await loadProduct(url, openBrowser);
  const product = loaded.extracted;
  return {
    pageUrl: loaded.pageUrl,
    product: {
      name: product.name || '',
      code: product.code || '',
      size: product.size || '',
      material: product.material || '',
      intro: product.intro || '',
      features: product.features || '',
      usage: product.usage || '',
      images: product.imageUrls?.length || 0
    },
    choices: fieldChoices(loaded.html, loaded.pageUrl, product),
    warning: loaded.browserWarning || ''
  };
}
