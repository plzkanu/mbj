const FIELDS = [
  ['name', '제품명'],
  ['code', '상품코드'],
  ['size', '사이즈'],
  ['material', '재질'],
  ['origin', '제조국'],
  ['intro', '상품소개'],
  ['features', '주요특징'],
  ['usage', '사용방법']
];
const LEARN_LIMIT = 30;

const $ = id => document.getElementById(id);
let learnedSites = [];
let running = false;
let stopRequested = false;
let currentRun = null;

function compact(value) {
  return String(value || '').toLowerCase().replace(/[\s·・/()（）[\]:：._\-]/g, '');
}

function textMatches(choice, productText) {
  const left = compact(choice.text);
  const right = compact(productText);
  if (!left || !right) return false;
  if (left === right) return true;
  if (choice.spec?.label && left.length >= 3 && right.includes(left)) return true;
  if (left.length >= 40 && (right.startsWith(left) || left.startsWith(right))) return true;
  const shorter = Math.min(left.length, right.length);
  const longer = Math.max(left.length, right.length);
  if (shorter < 8) return false;
  if (!(left.includes(right) || right.includes(left))) return false;
  return shorter / longer >= 0.6;
}

export function specsFromPage(choices, product) {
  const fields = {};
  for (const [key] of FIELDS) {
    const hits = (choices?.[key] || []).filter(choice => choice?.spec && textMatches(choice, product?.[key]));
    hits.sort((left, right) => {
      const labelDelta = Number(Boolean(right.spec.label)) - Number(Boolean(left.spec.label));
      if (labelDelta) return labelDelta;
      return compact(right.text).length - compact(left.text).length;
    });
    if (hits[0]) fields[key] = hits[0].spec;
  }
  return fields;
}

export function siteMatches(site, query) {
  const text = String(query || '').trim().toLowerCase();
  if (!text) return true;
  const values = [site?.brand, site?.host, site?.sampleUrl].map(value => String(value || '').toLowerCase());
  if (values.some(value => value.includes(text))) return true;
  const bare = text.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
  return bare.length > 1 && values.some(value => value.includes(bare));
}

function fieldName(key) {
  return FIELDS.find(field => field[0] === key)?.[1] || key;
}

function formatWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function pageUrls(raw) {
  const seen = new Set();
  const urls = [];
  for (const line of String(raw || '').split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;
    const found = /^(.*?)(https?:\/\/\S+)\s*$/i.exec(text);
    if (!found) {
      urls.push({ raw: text, error: '브랜드와 주소를 한 줄에 적어 주세요. 예: 브랜드 https://' });
      continue;
    }
    const brand = found[1].replace(/[\s,|/]+$/g, '').replace(/\s+/g, ' ').trim();
    let url;
    try { url = new URL(found[2]); }
    catch {
      urls.push({ raw: text, error: '주소 형식이 아닙니다.' });
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      urls.push({ raw: text, error: 'http 주소만 배울 수 있습니다.' });
      continue;
    }
    if (!brand) {
      urls.push({ url: url.href, error: '브랜드를 주소 앞에 적어 주세요.' });
      continue;
    }
    if (brand.length > 80) {
      urls.push({ raw: text, error: '브랜드는 80자까지 적을 수 있습니다.' });
      continue;
    }
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    urls.push({ brand, url: url.href });
  }
  return urls;
}

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    return null;
  }
  if (response.status === 403) {
    location.href = '/';
    return null;
  }
  if (!response.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
  return data;
}

function paintSites(sites, keepNote) {
  const list = $('site-list');
  const note = $('site-note');
  const query = $('site-query')?.value.trim() || '';
  const shown = sites.filter(site => siteMatches(site, query));
  list.replaceChildren();
  if (!keepNote) {
    if (!sites.length) note.textContent = '아직 배운 사이트가 없습니다. 아래에 브랜드와 상품 페이지 주소를 여러 줄 넣으면 차례로 기억합니다.';
    else if (query && !shown.length) note.textContent = `「${query}」에 맞는 배운 사이트가 없습니다.`;
    else if (query) note.textContent = `「${query}」에 맞는 배운 사이트 ${shown.length}곳입니다.`;
    else note.textContent = `배운 사이트 ${sites.length}곳입니다. 브랜드나 공식 주소로 찾을 수 있습니다.`;
  }
  for (const site of shown) {
    const row = document.createElement('li');
    row.className = 'find-item';
    const body = document.createElement('div');
    body.className = 'site-known';
    const text = document.createElement('div');
    text.className = 'site-copy';
    const title = document.createElement('strong');
    title.textContent = site.brand ? `${site.brand} · ${site.host}` : site.host;
    const meta = document.createElement('small');
    const taught = Object.keys(site.fields || {}).map(fieldName).join(', ');
    meta.textContent = [taught, formatWhen(site.updatedAt)].filter(Boolean).join(' · ');
    text.append(title, meta);
    const address = site.sampleUrl || `https://${site.host}/`;
    const link = document.createElement('a');
    link.href = address;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.className = 'page-link';
    link.textContent = address;
    text.append(link);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost';
    remove.textContent = '지우기';
    remove.disabled = running;
    remove.addEventListener('click', () => forget(site.host));
    body.append(text, remove);
    row.append(body);
    list.append(row);
  }
}

async function loadSites(keepNote) {
  const data = await readJson(await fetch('/api/sites'));
  if (!data) return;
  learnedSites = data.sites || [];
  paintSites(learnedSites, keepNote);
}

async function forget(host) {
  if (running) return;
  if (!window.confirm(`${host} 에서 기억한 위치를 지울까요?`)) return;
  const note = $('site-note');
  try {
    const data = await readJson(await fetch(`/api/sites?host=${encodeURIComponent(host)}`, { method: 'DELETE' }));
    if (!data) return;
    await loadSites();
    note.textContent = `${host} 기억을 지웠습니다.`;
  } catch (error) {
    note.textContent = error.message;
  }
}

function logResult(title, detail) {
  const row = document.createElement('li');
  row.className = 'find-item';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const small = document.createElement('small');
  small.textContent = detail;
  row.append(strong, small);
  $('learn-log').prepend(row);
}

function setProgress(done, total) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  $('learn-progress').hidden = false;
  $('learn-bar').value = percent;
  $('learn-percent').textContent = `${percent}%`;
  $('learn-count').textContent = `${done} / ${total}`;
}

async function learnOne(entry, signal) {
  if (entry.error) return { title: entry.raw || entry.url, detail: entry.error, saved: false };
  const preview = await readJson(await fetch('/api/sites/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: entry.url }),
    signal
  }));
  if (!preview) return null;
  if (!preview.host) return { title: entry.url, detail: '사이트 이름을 읽지 못했습니다.', saved: false };
  const fields = preview.fields && typeof preview.fields === 'object'
    ? preview.fields
    : specsFromPage(preview.choices, preview.product);
  const names = Object.keys(fields).map(fieldName);
  const saved = await readJson(await fetch('/api/sites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: preview.pageUrl, fields, brand: entry.brand }),
    signal
  }));
  if (!saved) return null;
  const place = names.length
    ? `${preview.followed ? '상품 페이지를 찾아 ' : ''}${names.join(', ')} 위치를 기억했습니다.`
    : '상품 정보 위치를 정하지 못했습니다. 상품 페이지 주소를 넣어 주세요.';
  return { title: `${entry.brand} · ${saved.profile.host}`, detail: `${entry.brand} 브랜드를 기억했습니다. ${place}`, saved: true };
}

async function learnAll(event) {
  event.preventDefault();
  if (running) return;
  const urls = pageUrls($('learn-urls').value);
  const note = $('site-note');
  if (!urls.length) {
    note.textContent = '브랜드와 상품 페이지 주소를 한 줄에 하나씩 넣어 주세요.';
    return;
  }
  if (urls.length > LEARN_LIMIT) {
    note.textContent = `한 번에 ${LEARN_LIMIT}곳까지 배울 수 있습니다.`;
    return;
  }
  running = true;
  stopRequested = false;
  const controller = new AbortController();
  currentRun = controller;
  $('learn-start').disabled = true;
  $('learn-stop').hidden = false;
  $('learn-stop').disabled = false;
  $('learn-log').replaceChildren();
  setProgress(0, urls.length);
  note.textContent = `${urls.length}곳을 차례로 살펴보고 있습니다.`;
  let saved = 0;
  let finished = 0;
  try {
    for (const entry of urls) {
      if (stopRequested) break;
      note.textContent = `${entry.url || entry.raw} 을 살펴보고 있습니다.`;
      try {
        const result = await learnOne(entry, controller.signal);
        if (!result) return;
        if (result.saved) saved += 1;
        logResult(result.title, result.detail);
        if (result.saved) await loadSites(true);
      } catch (error) {
        if (error.name === 'AbortError' || stopRequested) break;
        logResult(entry.url || entry.raw, error.message);
      }
      finished += 1;
      setProgress(finished, urls.length);
    }
  } finally {
    running = false;
    currentRun = null;
    $('learn-start').disabled = false;
    $('learn-stop').hidden = true;
    $('learn-stop').disabled = false;
  }
  await loadSites(true);
  const stopped = stopRequested || finished < urls.length;
  note.textContent = stopped
    ? `${saved}곳을 기억하고 멈췄습니다.`
    : `${saved}곳을 기억했습니다. 그 사이트에서 상품을 가져오면 적은 브랜드가 함께 저장됩니다.`;
}

function start() {
  $('site-find').addEventListener('submit', event => {
    event.preventDefault();
    paintSites(learnedSites, running);
  });
  $('site-query').addEventListener('input', () => paintSites(learnedSites, running));
  $('learn-form').addEventListener('submit', learnAll);
  $('learn-stop').addEventListener('click', () => {
    stopRequested = true;
    $('learn-stop').disabled = true;
    currentRun?.abort();
  });
  fetch('/api/me').then(response => response.json()).then(data => {
    if (data.account?.role !== 'admin') location.href = '/';
    else loadSites().catch(error => { $('site-note').textContent = error.message; });
  }).catch(() => {
    $('site-note').textContent = '계정을 확인하지 못했습니다.';
  });
}

if (typeof document !== 'undefined') start();
