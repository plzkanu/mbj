import { ensureImageFolder, folderSavedText, saveImageGroups } from '/save-folder.js';
import { buildSheet, externalLink, setupViewTabs } from '/sheet-view.js';

const $ = id => document.getElementById(id);
let view = 'card';
let found = [];
let listed = false;
let accountLabel = '';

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
    thumb.title = image.name || '';
    thumb.loading = 'lazy';
    strip.append(thumb);
  }
  return strip;
}

async function saveFound(items) {
  const note = $('find-note');
  try {
    await ensureImageFolder({ interactive: true });
    const result = await saveImageGroups(items.map(item => ({ code: item.code || item.title, images: item.images })));
    note.textContent = `${accountPrefix()}${folderSavedText(result)}`;
  } catch (error) {
    if (error?.name === 'AbortError') return;
    note.textContent = error.message || '사진을 폴더에 저장하지 못했습니다.';
  }
}

function accountPrefix() {
  return accountLabel ? `${accountLabel} 계정의 작업만 보입니다. ` : '';
}

function removeButton(item) {
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'ghost';
  remove.textContent = '삭제';
  remove.addEventListener('click', () => removeDraft(item));
  return remove;
}

// 표 보기에서는 찾은 작업을 엑셀 파일과 같은 열 순서로 한 줄씩 보여 줍니다.
function paintSheet() {
  const wrap = $('find-sheet');
  wrap.replaceChildren();
  $('find-list').hidden = view === 'table';
  wrap.hidden = view !== 'table' || !found.length;
  if (wrap.hidden) return;
  wrap.append(buildSheet([
    { label: '상품코드', size: 'short', value: item => item.code },
    { label: '페이지 주소', size: 'mid', value: item => externalLink(item.url) },
    { label: '제품명', size: 'mid', value: item => item.name },
    { label: '사이즈', size: 'mid', value: item => item.size },
    { label: '재질', size: 'mid', value: item => item.material },
    { label: '상품소개', size: 'long', value: item => item.intro },
    { label: '주요특징', size: 'long', value: item => item.features },
    { label: '사용방법', size: 'long', value: item => item.usage },
    { label: '이미지', size: 'shots', value: item => shotStrip(item.images) },
    { label: '저장 일시', size: 'short', value: item => formatWhen(item.updated_at) },
    {
      label: '작업',
      size: 'short',
      value: item => {
        const box = document.createElement('div');
        box.className = 'sheet-actions';
        const open = document.createElement('a');
        open.className = 'nav-link';
        open.href = `/?draft=${encodeURIComponent(item.id)}`;
        open.textContent = '열기';
        const photos = document.createElement('button');
        photos.type = 'button';
        photos.className = 'ghost';
        photos.textContent = '사진 저장';
        photos.disabled = !(item.images || []).length;
        photos.addEventListener('click', () => saveFound([item]));
        box.append(open, photos, removeButton(item));
        return box;
      }
    }
  ], found));
}

function paint(items, query) {
  found = items;
  paintSheet();
  const list = $('find-list');
  list.replaceChildren();
  const note = $('find-note');
  if (!items.length) {
    const scope = accountPrefix();
    note.textContent = query
      ? `${scope}「${query}」에 맞는 작업이 없습니다.`
      : `${scope}아직 저장된 작업이 없습니다. 작업실에서 상품을 가져온 뒤 여기서 찾으세요.`;
    return;
  }
  const scope = accountPrefix();
  note.textContent = query
    ? `${scope}「${query}」에 맞는 작업 ${items.length}건입니다. 페이지 주소를 누르면 상품 페이지가 열립니다.`
    : `${scope}최근 작업 ${items.length}건입니다. 페이지 주소를 누르면 상품 페이지가 열립니다.`;
  for (const item of items) {
    const row = document.createElement('li');
    row.className = 'find-item';
    const link = document.createElement('a');
    link.href = `/?draft=${encodeURIComponent(item.id)}`;
    const title = document.createElement('strong');
    title.textContent = item.title || '이름 없는 상품';
    const shots = shotStrip(item.images);
    const facts = document.createElement('dl');
    facts.className = 'fact-list';
    facts.append(
      factRow('상품코드', item.code),
      factRow('제품명', item.name),
      factRow('사이즈', item.size),
      factRow('재질', item.material),
      factRow('상품소개', item.intro),
      factRow('주요특징', item.features),
      factRow('사용방법', item.usage)
    );
    const when = document.createElement('small');
    when.textContent = formatWhen(item.updated_at);
    link.append(title, shots, facts, when);
    const body = document.createElement('div');
    body.append(link);
    const page = externalLink(item.url);
    if (page) body.append(page);
    const photos = document.createElement('button');
    photos.type = 'button';
    photos.className = 'ghost';
    photos.textContent = '사진 저장';
    photos.disabled = !(item.images || []).length;
    photos.addEventListener('click', () => saveFound([item]));
    const actions = document.createElement('div');
    actions.className = 'sheet-actions';
    actions.append(photos, removeButton(item));
    row.append(body, actions);
    list.append(row);
  }
}

async function search(query) {
  const note = $('find-note');
  note.textContent = '작업을 찾고 있습니다.';
  const response = await fetch(`/api/history?q=${encodeURIComponent(query)}`);
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    return;
  }
  if (!response.ok) {
    note.textContent = data.error || '작업을 불러오지 못했습니다.';
    $('find-list').replaceChildren();
    found = [];
    paintSheet();
    return;
  }
  listed = true;
  paint(data.items || [], query);
}

async function removeDraft(item) {
  if (!window.confirm(`「${item.title || '이 작성'}」을 삭제할까요?`)) return;
  const response = await fetch(`/api/history/${item.id}`, { method: 'DELETE' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    $('find-note').textContent = data.error || '삭제하지 못했습니다.';
    return;
  }
  await search($('find-query').value.trim());
}

// 지금 찾은 말에 맞는 작업을 모두 엑셀 한 파일로 받습니다. 대표사진과 추가사진이 사진 그대로 칸에 들어갑니다.
async function downloadSheet() {
  const note = $('find-note');
  const button = $('download-sheet');
  const query = $('find-query').value.trim();
  button.disabled = true;
  note.textContent = '엑셀 파일을 만들고 있습니다. 사진이 많으면 조금 걸립니다.';
  try {
    const response = await fetch(`/api/history.xlsx?q=${encodeURIComponent(query)}`);
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      note.textContent = data.error || '엑셀 파일을 만들지 못했습니다.';
      return;
    }
    const count = Number(response.headers.get('X-Row-Count')) || 0;
    if (!count) {
      note.textContent = query ? `「${query}」에 맞는 작업이 없어 엑셀 파일을 만들지 않았습니다.` : '저장된 작업이 없어 엑셀 파일을 만들지 않았습니다.';
      return;
    }
    const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'moonbojang-products.xlsx';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    const photos = Number(response.headers.get('X-Photo-Count')) || 0;
    const missed = Number(response.headers.get('X-Photo-Missed')) || 0;
    const parts = [`작업 ${count}건을 ${name}로 받았습니다. 사진 ${photos}장을 넣었습니다.`];
    if (missed) parts.push(`사진 ${missed}장은 형식이나 용량 때문에 넣지 못했습니다. 찾을 내용을 좁혀 다시 받아 보세요.`);
    note.textContent = parts.join(' ');
  } catch {
    note.textContent = '엑셀 요청에 실패했습니다. 서버가 켜져 있는지 확인해 주세요.';
  } finally {
    button.disabled = false;
  }
}

setupViewTabs($('view-tabs'), next => {
  view = next;
  paintSheet();
});
$('download-sheet').addEventListener('click', downloadSheet);
$('save-folder').addEventListener('click', () => saveFound(found));
$('logout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  location.href = '/login';
});
$('find').addEventListener('submit', event => {
  event.preventDefault();
  search($('find-query').value.trim());
});

fetch('/api/me').then(response => response.json()).then(data => {
  accountLabel = data.account?.name ? `${data.account.id} (${data.account.name})` : (data.account?.id || '');
  if (listed) paint(found, $('find-query').value.trim());
}).catch(() => {});
search('');
