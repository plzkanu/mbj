import { reportExcelFailure } from '/report-excel.js';
import { buildSheet, externalLink, setupViewTabs } from '/sheet-view.js';

const $ = id => document.getElementById(id);
let view = 'card';
let owner = '';
let doneOnly = false;
let found = [];
let users = [];
let page = 1;
let pages = 1;
let pageSize = 20;
let total = 0;
let loadToken = 0;
let loading = false;
let lookupUntil = 0;
const LOOKUP_MS = 1000;

function personLabel(id, name) {
  const person = users.find(row => row.id === id);
  const called = name || person?.name || '';
  return called ? `${called} (${id})` : id;
}

function formatWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function factRow(label, value) {
  const row = document.createElement('div');
  const term = document.createElement('dt');
  term.textContent = label;
  const desc = document.createElement('dd');
  desc.textContent = value || '없음';
  row.append(term, desc);
  return row;
}

function shotStrip(images) {
  const strip = document.createElement('div');
  strip.className = 'find-shots';
  if (!images?.length) {
    const empty = document.createElement('span');
    empty.textContent = '사진 없음';
    strip.append(empty);
    return strip;
  }
  for (const image of images) {
    const thumb = document.createElement('img');
    thumb.src = image.src;
    thumb.alt = image.name || '';
    thumb.loading = 'lazy';
    strip.append(thumb);
  }
  return strip;
}

function paintUsers() {
  const box = $('user-picks');
  box.replaceChildren();
  const all = document.createElement('button');
  all.type = 'button';
  all.classList.toggle('is-on', owner === '');
  all.textContent = `전체 (${users.reduce((sum, user) => sum + user.count, 0)})`;
  all.addEventListener('click', () => chooseUser(''));
  box.append(all);
  for (const user of users) {
    const button = document.createElement('button');
    button.type = 'button';
    button.classList.toggle('is-on', owner === user.id);
    button.textContent = `${personLabel(user.id, user.name)} · ${user.count}`;
    button.addEventListener('click', () => chooseUser(user.id));
    box.append(button);
  }
}

function chooseUser(id) {
  if (owner === id || loading) return;
  owner = id;
  page = 1;
  paintUsers();
  load('이동중입니다.');
}

function setBusy(busy) {
  loading = busy;
  $('find-query').disabled = busy;
  $('scope-all').disabled = busy;
  $('scope-done').disabled = busy;
  $('find').querySelector('button[type="submit"]').disabled = busy;
  for (const button of $('user-picks').querySelectorAll('button')) button.disabled = busy;
  if (busy) {
    $('page-prev').disabled = true;
    $('page-next').disabled = true;
  }
}

function openLookup(message) {
  lookupUntil = Date.now() + LOOKUP_MS;
  $('lookup-card').textContent = message;
  $('lookup-pop').hidden = false;
}

async function closeLookup(token) {
  if (token !== loadToken) return;
  const wait = lookupUntil - Date.now();
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  if (token !== loadToken) return;
  $('lookup-pop').hidden = true;
}

function paintPager() {
  const bar = $('page-bar');
  if (!total || pages < 2) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  $('page-label').textContent = `${page} / ${pages}`;
  $('page-prev').disabled = page <= 1;
  $('page-next').disabled = page >= pages;
}

function paintSheet() {
  const wrap = $('find-sheet');
  wrap.replaceChildren();
  $('find-list').hidden = view === 'table';
  wrap.hidden = view !== 'table' || !found.length;
  if (wrap.hidden) return;
  wrap.append(buildSheet([
    { label: '작성자', size: 'mid', value: item => personLabel(item.owner) },
    { label: '상태', size: 'short', value: item => item.completed ? '완료' : '진행' },
    { label: '상품코드', size: 'short', value: item => item.code },
    { label: '브랜드', size: 'short', value: item => item.brand },
    { label: '제품명', size: 'mid', value: item => item.name },
    { label: '페이지 주소', size: 'mid', value: item => externalLink(item.url) },
    { label: '저장 일시', size: 'short', value: item => formatWhen(item.updated_at) },
    { label: '이미지', size: 'shots', value: item => shotStrip(item.images) }
  ], found));
}

function paint(items) {
  found = items;
  paintSheet();
  const list = $('find-list');
  list.replaceChildren();
  const note = $('works-note');
  const who = owner ? personLabel(owner) : '전체 사용자';
  const scope = doneOnly ? '완료된 상품' : '상품 작업';
  paintPager();
  if (!items.length) {
    note.textContent = `${who}의 ${scope}이 없습니다.`;
    return;
  }
  const from = (page - 1) * pageSize + 1;
  const span = pages > 1 ? `${total}건 중 ${from}–${from + items.length - 1}건` : `${total}건`;
  note.textContent = `${who}의 ${scope} ${span}입니다. 엑셀은 이 페이지나 전체를 받을 수 있습니다. 완료와 삭제는 각 계정의 내 작업 찾기에서 합니다.`;
  for (const item of items) {
    const row = document.createElement('li');
    row.className = 'find-item';
    if (item.completed) row.classList.add('is-done');
    const titleRow = document.createElement('div');
    titleRow.className = 'find-title';
    const title = document.createElement('strong');
    title.textContent = item.title || '이름 없는 상품';
    const state = document.createElement('span');
    state.className = item.completed ? 'done-word' : 'share-note';
    state.textContent = item.completed ? '완료' : '진행';
    titleRow.append(title, state);
    const whoLine = document.createElement('span');
    whoLine.className = 'share-note';
    whoLine.textContent = personLabel(item.owner);
    const shots = shotStrip(item.images);
    const facts = document.createElement('dl');
    facts.className = 'fact-list';
    facts.append(
      factRow('상품코드', item.code),
      factRow('브랜드', item.brand),
      factRow('제품명', item.name),
      factRow('사이즈', item.size),
      factRow('재질', item.material),
      factRow('제조국', item.origin),
      factRow('상품소개', item.intro),
      factRow('주요특징', item.features),
      factRow('사용방법', item.usage)
    );
    const when = document.createElement('small');
    when.textContent = formatWhen(item.updated_at);
    const body = document.createElement('div');
    body.append(whoLine, titleRow, shots, facts, when);
    const page = externalLink(item.url);
    if (page) body.append(page);
    row.append(body);
    list.append(row);
  }
}

async function load(message = '조회중입니다.') {
  const token = ++loadToken;
  const note = $('works-note');
  note.textContent = message;
  $('retry-sheet').hidden = true;
  openLookup(message);
  setBusy(true);
  const query = $('find-query').value.trim();
  const done = doneOnly ? '&done=1' : '';
  try {
    const response = await fetch(`/api/works?q=${encodeURIComponent(query)}&user=${encodeURIComponent(owner)}&page=${page}${done}`);
    const data = await response.json().catch(() => ({}));
    if (token !== loadToken) return;
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (response.status === 403) {
      location.href = window.matchMedia('(max-width: 760px)').matches ? '/account' : '/';
      return;
    }
    if (!response.ok) {
      note.textContent = data.error || '상품 작업을 불러오지 못했습니다.';
      return;
    }
    users = data.users || [];
    total = Number(data.total) || 0;
    pages = Number(data.pages) || 1;
    page = Number(data.page) || 1;
    pageSize = Number(data.pageSize) || 20;
    paintUsers();
    paint(data.items || []);
  } catch {
    if (token !== loadToken) return;
    note.textContent = '서버에 연결하지 못했습니다.';
  } finally {
    if (token === loadToken) {
      setBusy(false);
      paintPager();
      await closeLookup(token);
    }
  }
}

let excelImages = true;

function setExcelImages(images) {
  excelImages = images;
  $('excel-with').setAttribute('aria-pressed', String(images));
  $('excel-plain').setAttribute('aria-pressed', String(!images));
}

function showExcelProgress(percent, images) {
  $('excel-progress').hidden = false;
  $('excel-label').textContent = images ? '사진 포함' : '사진 없음';
  $('excel-bar').value = percent;
  $('excel-percent').textContent = `${percent}%`;
}

let excelRetry = null;

async function downloadSheet(all, retry = false) {
  const note = $('works-note');
  const request = retry && excelRetry ? excelRetry : {
    all,
    query: $('find-query').value.trim(),
    images: excelImages,
    owner,
    done: doneOnly,
    page
  };
  const query = request.query;
  const images = request.images;
  const where = request.all ? '전체' : '이 페이지';
  $('retry-sheet').hidden = true;
  $('download-sheet').disabled = true;
  $('download-all').disabled = true;
  $('retry-sheet').disabled = true;
  $('excel-with').disabled = true;
  $('excel-plain').disabled = true;
  showExcelProgress(0, images);
  note.textContent = images ? `${where}를 사진과 함께 엑셀로 만들고 있습니다.` : `${where}를 사진 없이 엑셀로 만들고 있습니다.`;
  try {
    const started = await fetch('/api/works.xlsx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, user: request.owner, images, done: request.done, page: request.page, all: request.all })
    });
    const startData = await started.json().catch(() => ({}));
    if (started.status === 401) {
      location.href = '/login';
      return;
    }
    if (!started.ok) throw new Error(startData.error || '엑셀 파일을 만들지 못했습니다.');
    let job = startData;
    while (!job.done) {
      await new Promise(resolve => setTimeout(resolve, 400));
      const status = await fetch(`/api/works.xlsx/${startData.id}`);
      job = await status.json().catch(() => ({}));
      if (status.status === 401) {
        location.href = '/login';
        return;
      }
      if (!status.ok) throw new Error(job.error || '엑셀 파일을 만들지 못했습니다.');
      showExcelProgress(Number(job.percent) || 0, images);
      if (job.error) throw new Error(job.error);
    }
    showExcelProgress(100, images);
    if (!job.count) {
      const scope = doneOnly ? '완료된 상품' : '상품 작업';
      note.textContent = query
        ? `「${query}」에 맞는 ${scope}이 없어 엑셀 파일을 만들지 않았습니다.`
        : (all ? '받을 상품 작업이 없습니다.' : '이 페이지에 받을 상품 작업이 없습니다.');
      return;
    }
    const response = await fetch(`/api/works.xlsx/${startData.id}/file`);
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const message = data.error
        ? `파일을 내려받지 못했습니다. ${data.error}`
        : `파일을 내려받지 못했습니다. 응답 코드 ${response.status}.`;
      reportExcelFailure({
        place: '상품 작성 보기',
        scope: where,
        images,
        query,
        owner: request.owner,
        done: request.done,
        page: request.page,
        stage: '내려받기',
        error: message
      });
      throw new Error(message);
    }
    const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'moonbojang-works.xlsx';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    const photos = Number(response.headers.get('X-Photo-Count')) || 0;
    const missed = Number(response.headers.get('X-Photo-Missed')) || 0;
    const count = Number(response.headers.get('X-Row-Count')) || job.count;
    const parts = [images
      ? `${where} ${count}건을 ${name}로 받았습니다. 사진 ${photos}장을 넣었습니다.`
      : `${where} ${count}건을 사진 없이 ${name}로 받았습니다.`];
    if (images && missed) parts.push(`사진 ${missed}장은 형식이나 용량 때문에 넣지 못했습니다. 찾을 내용을 좁혀 다시 받아 보세요.`);
    note.textContent = parts.join(' ');
    excelRetry = null;
  } catch (error) {
    if (error instanceof TypeError) {
      reportExcelFailure({
        place: '상품 작성 보기',
        scope: where,
        images,
        query,
        owner: request.owner,
        done: request.done,
        page: request.page,
        stage: '연결',
        error: `화면에서 서버에 연결하지 못했습니다. ${error.name}: ${error.message}`
      });
    }
    const message = error instanceof TypeError
      ? `서버에 연결하지 못했습니다. ${error.message}`
      : (error.message || '엑셀 파일을 만들지 못했습니다.');
    note.textContent = `${message} 다시 받기를 누르면 같은 엑셀을 다시 만듭니다.`;
    excelRetry = request;
    $('retry-sheet').hidden = false;
  } finally {
    $('download-sheet').disabled = false;
    $('download-all').disabled = false;
    $('retry-sheet').disabled = false;
    $('excel-with').disabled = false;
    $('excel-plain').disabled = false;
    $('excel-progress').hidden = true;
  }
}

setupViewTabs($('view-tabs'), next => {
  view = next;
  paintSheet();
});
function setDoneOnly(done) {
  if (doneOnly === done || loading) return;
  doneOnly = done;
  page = 1;
  $('scope-all').setAttribute('aria-pressed', String(!done));
  $('scope-done').setAttribute('aria-pressed', String(done));
  load('조회중입니다.');
}

$('scope-all').addEventListener('click', () => setDoneOnly(false));
$('scope-done').addEventListener('click', () => setDoneOnly(true));
$('excel-with').addEventListener('click', () => setExcelImages(true));
$('excel-plain').addEventListener('click', () => setExcelImages(false));
$('download-sheet').addEventListener('click', () => downloadSheet(false));
$('download-all').addEventListener('click', () => downloadSheet(true));
$('retry-sheet').addEventListener('click', () => downloadSheet(false, true));
$('find').addEventListener('submit', event => {
  event.preventDefault();
  if (loading) return;
  page = 1;
  load('조회중입니다.');
});
$('page-prev').addEventListener('click', () => {
  if (loading || page <= 1) return;
  page -= 1;
  load('이동중입니다.');
});
$('page-next').addEventListener('click', () => {
  if (loading || page >= pages) return;
  page += 1;
  load('이동중입니다.');
});

$('works-note').textContent = '조회중입니다.';
openLookup('조회중입니다.');
fetch('/api/me').then(response => response.json()).then(data => {
  if (data.account?.role !== 'admin') {
    location.href = window.matchMedia('(max-width: 760px)').matches ? '/account' : '/';
  }
  else load('조회중입니다.');
}).catch(() => {
  $('lookup-pop').hidden = true;
  $('works-note').textContent = '계정을 확인하지 못했습니다.';
});
