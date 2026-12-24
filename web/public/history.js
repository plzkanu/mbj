import { reportExcelFailure } from '/report-excel.js';
import { folderSavedText, pickFolderOnce, saveImageGroups } from '/save-folder.js';
import { bindStyleForm, restyleFields } from '/style-form.js';
import { buildSheet, externalLink, setupViewTabs } from '/sheet-view.js';

const $ = id => document.getElementById(id);
let view = 'card';
let place = 'list';
let found = [];
let listed = false;
let accountLabel = '';
let accountId = '';
let people = [];
const selected = new Set();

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

function imageGroups(items) {
  return items
    .filter(item => (item.images || []).some(image => image?.src || image?.remote))
    .map(item => ({ code: item.code || item.title, images: item.images }));
}

async function saveOne(item) {
  const note = $('find-note');
  try {
    const directory = await pickFolderOnce();
    const result = await saveImageGroups(imageGroups([item]), directory);
    note.textContent = `${accountPrefix()}${folderSavedText(result)}`;
  } catch (error) {
    if (error?.name === 'AbortError') return;
    note.textContent = error.message || '사진을 폴더에 저장하지 못했습니다.';
  }
}

async function saveAll() {
  const note = $('find-note');
  let directory;
  try {
    directory = await pickFolderOnce();
  } catch (error) {
    if (error?.name === 'AbortError') return;
    note.textContent = error.message || '폴더를 고르지 못했습니다.';
    return;
  }
  note.textContent = '전체 상품 사진을 불러오고 있습니다.';
  try {
    const response = await fetch('/api/history?all=1');
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (!response.ok) throw new Error(data.error || '전체 상품을 불러오지 못했습니다.');
    const groups = imageGroups(data.items || []);
    if (!groups.length) throw new Error('저장할 사진이 없습니다.');
    note.textContent = `${groups.length}개 상품의 사진을 「${directory.name}」 폴더에 저장하고 있습니다.`;
    const result = await saveImageGroups(groups, directory);
    note.textContent = `${accountPrefix()}${folderSavedText(result)}`;
  } catch (error) {
    note.textContent = error.message || '사진을 폴더에 저장하지 못했습니다.';
  }
}

function accountPrefix() {
  return accountLabel ? `${accountLabel} 계정으로 보고 있습니다. ` : '';
}

function personLabel(id) {
  const person = people.find(row => row.id === id);
  if (!person) return id || '';
  return person.name ? `${person.name} (${person.id})` : person.id;
}

function shareText(item) {
  if (item.mine) return '';
  return `${personLabel(item.owner)} 님의 작업`;
}

function doneBox(item) {
  const label = document.createElement('label');
  label.className = 'done-check';
  if (item.completed) label.classList.add('is-on');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = Boolean(item.completed);
  const doneLabel = item.completed ? '완료취소' : '완료';
  box.setAttribute('aria-label', `${item.title || '이 작업'} ${doneLabel}`);
  box.addEventListener('click', event => event.stopPropagation());
  box.addEventListener('change', () => setCompleted(item, box.checked, box));
  const mark = document.createElement('span');
  mark.className = 'done-mark';
  mark.setAttribute('aria-hidden', 'true');
  const word = document.createElement('span');
  word.className = 'done-word';
  word.textContent = doneLabel;
  label.append(box, mark, word);
  return label;
}

function textButton(label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ghost';
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function rowActions(item) {
  const box = document.createElement('div');
  box.className = 'sheet-actions';
  const open = document.createElement('a');
  open.className = 'nav-link';
  open.href = `/?draft=${encodeURIComponent(item.id)}`;
  open.textContent = '열기';
  box.append(open);
  box.append(textButton('수정', () => openEdit(item)));
  if (place !== 'trash') {
    const photos = textButton('사진 다시 저장', () => saveOne(item));
    photos.disabled = !(item.images || []).length;
    box.append(photos);
    if (item.mine) box.append(textButton('휴지통으로', () => moveToTrash([item.id], item.title)));
  } else if (item.mine && place === 'trash') {
    box.append(
      textButton('복원', () => restoreItems([item.id], item.title)),
      textButton('완전 삭제', () => purgeItems([item.id], item.title))
    );
  }
  return box;
}

function paintCounts(counts) {
  if (!counts) return;
  $('show-list').textContent = `작업 목록 (${counts.active})`;
  $('show-done').textContent = `완료 (${counts.completed})`;
  $('show-trash').textContent = `휴지통 (${counts.trash})`;
}

const LOOKUP_MS = 1000;
let lookupToken = 0;
let lookupUntil = 0;

function openLookup() {
  lookupUntil = Date.now() + LOOKUP_MS;
  $('lookup-pop').hidden = false;
}

async function closeLookup(token) {
  if (token !== lookupToken) return;
  const wait = lookupUntil - Date.now();
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  if (token !== lookupToken) return;
  $('lookup-pop').hidden = true;
}

function paintTools() {
  const table = view === 'table';
  const trash = place === 'trash';
  $('trash-selected').hidden = !(table && !trash);
  $('restore-selected').hidden = !(table && trash);
  $('purge-selected').hidden = !(table && trash);
  $('download-sheet').hidden = trash;
  $('excel-mode').hidden = trash;
  $('save-folder').hidden = trash;
  if (trash) $('retry-sheet').hidden = true;
}

// 표 보기에서는 찾은 작업을 엑셀 파일과 같은 열 순서로 한 줄씩 보여 줍니다.
function paintSheet() {
  const wrap = $('find-sheet');
  wrap.replaceChildren();
  $('find-list').hidden = view === 'table';
  wrap.hidden = view !== 'table' || !found.length;
  if (wrap.hidden) return;
  const pickAll = document.createElement('input');
  pickAll.type = 'checkbox';
  pickAll.checked = found.length > 0 && found.every(item => selected.has(item.id));
  pickAll.indeterminate = !pickAll.checked && found.some(item => selected.has(item.id));
  pickAll.setAttribute('aria-label', '표시된 작업 모두 선택');
  pickAll.addEventListener('change', () => {
    for (const item of found) {
      if (pickAll.checked) selected.add(item.id);
      else selected.delete(item.id);
    }
    paintSheet();
  });
  wrap.append(buildSheet([
    {
      label: '',
      size: 'check',
      header: pickAll,
      value: item => {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = selected.has(item.id);
        box.setAttribute('aria-label', `${item.title || item.code || '이 작업'} 선택`);
        box.addEventListener('change', () => {
          if (box.checked) selected.add(item.id);
          else selected.delete(item.id);
          pickAll.checked = found.every(row => selected.has(row.id));
          pickAll.indeterminate = !pickAll.checked && found.some(row => selected.has(row.id));
        });
        return box;
      }
    },
    { label: '완료', size: 'done', value: item => doneBox(item) },
    { label: '상품코드', size: 'short', value: item => item.code },
    { label: '브랜드', size: 'short', value: item => item.brand },
    { label: '페이지 주소', size: 'mid', value: item => externalLink(item.url) },
    { label: '제품명', size: 'mid', value: item => item.name },
    { label: '사이즈', size: 'mid', value: item => item.size },
    { label: '재질', size: 'mid', value: item => item.material },
    { label: '제조국', size: 'mid', value: item => item.origin },
    { label: '상품소개', size: 'long', value: item => item.intro },
    { label: '주요특징', size: 'long', value: item => item.features },
    { label: '사용방법', size: 'long', value: item => item.usage },
    { label: '이미지', size: 'shots', value: item => shotStrip(item.images) },
    { label: '함께 보는 사람', size: 'mid', value: item => shareText(item) },
    { label: '저장 일시', size: 'short', value: item => formatWhen(item.updated_at) },
    { label: '작업', size: 'actions', value: item => rowActions(item) }
  ], found, item => (item.completed ? 'is-done' : '')));
}

function paint(items, query) {
  found = items;
  paintSheet();
  const list = $('find-list');
  list.replaceChildren();
  const note = $('find-note');
  paintTools();
  if (!items.length) {
    const scope = accountPrefix();
    if (place === 'trash') {
      note.textContent = query
        ? `${scope}휴지통에 「${query}」에 맞는 작업이 없습니다.`
        : `${scope}휴지통이 비어 있습니다.`;
    } else if (place === 'done') {
      note.textContent = query
        ? `${scope}완료된 작업 중 「${query}」에 맞는 것이 없습니다.`
        : `${scope}완료로 표시한 작업이 없습니다.`;
    } else {
      note.textContent = query
        ? `${scope}아직 완료하지 않은 작업 중 「${query}」에 맞는 것이 없습니다.`
        : `${scope}아직 완료하지 않은 작업이 없습니다.`;
    }
    return;
  }
  const scope = accountPrefix();
  note.textContent = place === 'trash'
    ? `${scope}휴지통 ${items.length}건입니다. 복원하면 작업 목록으로 돌아갑니다.`
    : place === 'done'
      ? `${scope}완료된 작업 ${items.length}건입니다.`
      : (query
        ? `${scope}아직 완료하지 않은 작업 중 「${query}」에 맞는 것이 ${items.length}건입니다.`
        : `${scope}아직 완료하지 않은 작업 ${items.length}건입니다. 완료한 작업은 완료 탭에 있습니다.`);
  for (const item of items) {
    const row = document.createElement('li');
    row.className = 'find-item';
    row.classList.toggle('is-done', Boolean(item.completed));
    const link = document.createElement('a');
    link.href = `/?draft=${encodeURIComponent(item.id)}`;
    const title = document.createElement('strong');
    title.textContent = item.title || '이름 없는 상품';
    const titleRow = document.createElement('div');
    titleRow.className = 'find-title';
    const nameLink = document.createElement('a');
    nameLink.href = link.href;
    nameLink.append(title);
    titleRow.append(nameLink, doneBox(item));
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
    link.append(shots, facts, when);
    const who = document.createElement('span');
    who.className = 'share-note';
    who.textContent = shareText(item);
    const body = document.createElement('div');
    if (who.textContent) body.append(who);
    body.append(titleRow, link);
    const page = externalLink(item.url);
    if (page) body.append(page);
    row.append(body, rowActions(item));
    list.append(row);
  }
}

function listQuery(query) {
  const scope = place === 'trash' ? '&trash=1' : place === 'done' ? '&done=1' : '&open=1';
  return `/api/history?q=${encodeURIComponent(query)}${scope}`;
}

async function search(query) {
  const token = ++lookupToken;
  const note = $('find-note');
  openLookup();
  note.textContent = '작업을 찾고 있습니다.';
  $('retry-sheet').hidden = true;
  try {
    const response = await fetch(listQuery(query));
    const data = await response.json().catch(() => ({}));
    if (token !== lookupToken) return;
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
    paintCounts(data.counts);
    paint(data.items || [], query);
  } finally {
    await closeLookup(token);
  }
}

async function postIds(path, ids) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids })
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    return false;
  }
  if (!response.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
  return true;
}

function chosenIds() {
  return [...selected].filter(id => found.some(item => item.id === id));
}

function ownIds(ids) {
  return ids.filter(id => found.some(item => item.id === id && item.mine));
}

async function moveToTrash(ids, title) {
  const own = ownIds(ids);
  if (!own.length) {
    $('find-note').textContent = ids.length
      ? '공유받은 작업은 휴지통으로 옮길 수 없습니다. 그 작업을 저장한 계정에서 옮겨 주세요.'
      : '표에서 휴지통으로 옮길 작업을 선택해 주세요.';
    return;
  }
  ids = own;
  const ask = ids.length === 1
    ? `「${title || '이 작업'}」을 휴지통으로 옮길까요? 작업 목록에서는 빠지고, 휴지통 탭에서 되돌릴 수 있습니다.`
    : `선택한 ${ids.length}건을 휴지통으로 옮길까요? 작업 목록에서는 빠지고, 휴지통 탭에서 되돌릴 수 있습니다.`;
  if (!window.confirm(ask)) return;
  try {
    if (!(await postIds('/api/history/trash', ids))) return;
    for (const id of ids) selected.delete(id);
    await search($('find-query').value.trim());
  } catch (error) {
    $('find-note').textContent = error.message;
  }
}

async function restoreItems(ids, title) {
  if (!ids.length) {
    $('find-note').textContent = '표에서 복원할 작업을 선택해 주세요.';
    return;
  }
  const ask = ids.length === 1
    ? `「${title || '이 작업'}」을 작업 목록으로 되돌릴까요?`
    : `선택한 ${ids.length}건을 작업 목록으로 되돌릴까요?`;
  if (!window.confirm(ask)) return;
  try {
    if (!(await postIds('/api/history/restore', ids))) return;
    for (const id of ids) selected.delete(id);
    await search($('find-query').value.trim());
  } catch (error) {
    $('find-note').textContent = error.message;
  }
}

async function purgeItems(ids, title) {
  if (!ids.length) {
    $('find-note').textContent = '표에서 완전히 삭제할 작업을 선택해 주세요.';
    return;
  }
  const ask = ids.length === 1
    ? `「${title || '이 작업'}」을 완전히 삭제할까요? 사진과 함께 되살릴 수 없습니다.`
    : `선택한 ${ids.length}건을 완전히 삭제할까요? 사진과 함께 되살릴 수 없습니다.`;
  if (!window.confirm(ask)) return;
  try {
    for (const id of ids) {
      const response = await fetch(`/api/history/${id}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        location.href = '/login';
        return;
      }
      if (!response.ok) throw new Error(data.error || '삭제하지 못했습니다.');
      selected.delete(id);
    }
    await search($('find-query').value.trim());
  } catch (error) {
    $('find-note').textContent = error.message;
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

function rememberExcelRetry(request) {
  excelRetry = request;
  $('retry-sheet').hidden = false;
}

// 카드에서는 지금 찾은 작업을, 표에서는 체크한 작업만 엑셀로 받습니다.
async function downloadSheet(retry = false) {
  const note = $('find-note');
  const button = $('download-sheet');
  const query = retry && excelRetry ? excelRetry.query : $('find-query').value.trim();
  const images = retry && excelRetry ? excelRetry.images : excelImages;
  const picked = retry && excelRetry ? excelRetry.picked : (view === 'table' ? chosenIds() : null);
  if (picked && !picked.length) {
    note.textContent = '체크한 상품이 없습니다.';
    return;
  }
  $('retry-sheet').hidden = true;
  button.disabled = true;
  $('retry-sheet').disabled = true;
  $('excel-with').disabled = true;
  $('excel-plain').disabled = true;
  showExcelProgress(0, images);
  note.textContent = images
    ? `${picked ? '체크한 상품을' : '찾은 작업을'} 사진과 함께 엑셀로 만들고 있습니다.`
    : `${picked ? '체크한 상품을' : '찾은 작업을'} 사진 없이 엑셀로 만들고 있습니다.`;
  try {
    const started = await fetch('/api/history.xlsx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, images, ids: picked })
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
      const status = await fetch(`/api/history.xlsx/${startData.id}`);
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
      note.textContent = picked
        ? '체크한 상품을 찾지 못해 엑셀 파일을 만들지 않았습니다.'
        : (query ? `「${query}」에 맞는 작업이 없어 엑셀 파일을 만들지 않았습니다.` : '저장된 작업이 없어 엑셀 파일을 만들지 않았습니다.');
      return;
    }
    const response = await fetch(`/api/history.xlsx/${startData.id}/file`);
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const message = data.error
        ? `파일을 내려받지 못했습니다. ${data.error}`
        : `파일을 내려받지 못했습니다. 응답 코드 ${response.status}.`;
      reportExcelFailure({ place: '내 작업 찾기', scope: picked ? '선택' : '찾기', images, query, stage: '내려받기', error: message });
      throw new Error(message);
    }
    const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'moonbojang-products.xlsx';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    const photos = Number(response.headers.get('X-Photo-Count')) || 0;
    const missed = Number(response.headers.get('X-Photo-Missed')) || 0;
    const count = Number(response.headers.get('X-Row-Count')) || job.count;
    const pickedLabel = picked ? '체크한 상품' : '작업';
    const parts = [images
      ? `${pickedLabel} ${count}건을 ${name}로 받았습니다. 사진 ${photos}장을 넣었습니다.`
      : `${pickedLabel} ${count}건을 사진 없이 ${name}로 받았습니다.`];
    if (images && missed) parts.push(`사진 ${missed}장은 형식이나 용량 때문에 넣지 못했습니다. 찾을 내용을 좁혀 다시 받아 보세요.`);
    note.textContent = parts.join(' ');
    excelRetry = null;
  } catch (error) {
    if (error instanceof TypeError) {
      reportExcelFailure({ place: '내 작업 찾기', scope: picked ? '선택' : '찾기', images, query, stage: '연결', error: `화면에서 서버에 연결하지 못했습니다. ${error.name}: ${error.message}` });
    }
    const message = error instanceof TypeError
      ? `서버에 연결하지 못했습니다. ${error.message}`
      : (error.message || '엑셀 파일을 만들지 못했습니다.');
    note.textContent = `${message} 다시 받기를 누르면 같은 엑셀을 다시 만듭니다.`;
    rememberExcelRetry({ query, images, picked });
  } finally {
    button.disabled = false;
    $('retry-sheet').disabled = false;
    $('excel-with').disabled = false;
    $('excel-plain').disabled = false;
    $('excel-progress').hidden = true;
  }
}

const EDIT_FIELDS = ['code', 'brand', 'name', 'size', 'material', 'origin', 'intro', 'features', 'usage', 'url'];
let editingId = '';

function openEdit(item) {
  editingId = item.id;
  for (const key of EDIT_FIELDS) $(`edit-${key}`).value = item[key] || '';
  $('edit-note').textContent = '브랜드, 상품코드, 제품명, 소개와 페이지 주소를 고칩니다. 사진은 그대로 둡니다.';
  $('edit-dialog').showModal();
  $('edit-code').focus();
}

$('edit-cancel').addEventListener('click', () => $('edit-dialog').close());
$('edit-style').addEventListener('click', async () => {
  const button = $('edit-style');
  button.disabled = true;
  $('edit-note').textContent = '저장한 글 스타일로 다시 쓰고 있습니다.';
  try {
    const data = await restyleFields({
      name: $('edit-name').value,
      size: $('edit-size').value,
      material: $('edit-material').value,
      origin: $('edit-origin').value,
      intro: $('edit-intro').value,
      features: $('edit-features').value,
      usage: $('edit-usage').value
    });
    if (!data) return;
    $('edit-size').value = data.size || '';
    $('edit-material').value = data.material || '';
    $('edit-origin').value = data.origin || '';
    $('edit-intro').value = data.intro || '';
    $('edit-features').value = data.features || '';
    $('edit-usage').value = data.usage || '';
    const parts = [...(data.notes || [])];
    parts.push('화면의 글을 바꿨습니다. 저장을 눌러야 내 작업에 남습니다.');
    $('edit-note').textContent = parts.join(' ');
  } catch (error) {
    $('edit-note').textContent = error.message || '글 스타일로 다시 쓰지 못했습니다.';
  } finally {
    button.disabled = false;
  }
});
$('edit-form').addEventListener('submit', async event => {
  event.preventDefault();
  const id = editingId;
  const item = found.find(row => row.id === id);
  if (!item) {
    $('edit-dialog').close();
    return;
  }
  const body = {};
  for (const key of EDIT_FIELDS) body[key] = $(`edit-${key}`).value.trim();
  const submit = event.target.querySelector('button[type="submit"]');
  submit.disabled = true;
  $('edit-note').textContent = '고친 내용을 저장하고 있습니다.';
  try {
    const response = await fetch(`/api/history/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (!response.ok) throw new Error(data.error || '정보를 고치지 못했습니다.');
    Object.assign(item, data.item || {});
    $('edit-dialog').close();
    paint(found, $('find-query').value.trim());
    $('find-note').textContent = `「${item.title || item.name || item.code}」 정보를 고쳤습니다. 사진은 그대로입니다.`;
  } catch (error) {
    $('edit-note').textContent = error.message || '정보를 고치지 못했습니다.';
  } finally {
    submit.disabled = false;
  }
});

async function setCompleted(item, done, box) {
  try {
    const response = await fetch(`/api/history/${item.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ done })
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (!response.ok) throw new Error(data.error || '완료 표시를 저장하지 못했습니다.');
    Object.assign(item, data.item || {});
    if ((place === 'done' && !item.completed) || (place === 'list' && item.completed)) {
      found = found.filter(row => row.id !== item.id);
    }
    paint(found, $('find-query').value.trim());
    const again = await fetch(listQuery($('find-query').value.trim()));
    const fresh = await again.json().catch(() => ({}));
    if (again.ok) {
      paintCounts(fresh.counts);
      paint(fresh.items || [], $('find-query').value.trim());
    }
    $('find-note').textContent = done
      ? `「${item.title || item.name || item.code}」을 완료로 표시했습니다.`
      : `「${item.title || item.name || item.code}」의 완료 표시를 해제했습니다.`;
  } catch (error) {
    box.checked = !done;
    $('find-note').textContent = error.message || '완료 표시를 저장하지 못했습니다.';
  }
}

setupViewTabs($('view-tabs'), next => {
  view = next;
  paintTools();
  paintSheet();
});
$('excel-with').addEventListener('click', () => setExcelImages(true));
$('excel-plain').addEventListener('click', () => setExcelImages(false));
$('download-sheet').addEventListener('click', () => downloadSheet(false));
$('retry-sheet').addEventListener('click', () => downloadSheet(true));
$('save-folder').addEventListener('click', () => saveAll());
function showPlace(next) {
  if (place === next) return;
  place = next;
  selected.clear();
  for (const [id, mode] of [['show-list', 'list'], ['show-done', 'done'], ['show-trash', 'trash']]) {
    const on = place === mode;
    $(id).classList.toggle('is-on', on);
    $(id).setAttribute('aria-selected', String(on));
  }
  paintTools();
  search($('find-query').value.trim());
}
$('show-list').addEventListener('click', () => showPlace('list'));
$('show-done').addEventListener('click', () => showPlace('done'));
$('show-trash').addEventListener('click', () => showPlace('trash'));
$('trash-selected').addEventListener('click', () => moveToTrash(chosenIds()));
$('restore-selected').addEventListener('click', () => restoreItems(chosenIds()));
$('purge-selected').addEventListener('click', () => purgeItems(chosenIds()));
$('find').addEventListener('submit', event => {
  event.preventDefault();
  search($('find-query').value.trim());
});

Promise.all([
  fetch('/api/me').then(response => response.json()).then(data => {
    accountId = data.account?.id || '';
    accountLabel = data.account?.name ? `${data.account.id} (${data.account.name})` : accountId;
  }).catch(() => {}),
  fetch('/api/colleagues').then(response => response.json()).then(data => {
    people = data.items || [];
  }).catch(() => {})
]).finally(() => search(''));
bindStyleForm();
