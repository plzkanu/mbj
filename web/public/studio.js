import { allShapes } from '/lib/brand.mjs';
import { chooseImageFolder, currentFolderName, ensureImageFolder, folderSavedText, restoreImageFolder, saveImageGroups } from '/save-folder.js';
import { bindStyleForm, restyleFields } from '/style-form.js';
import { buildSheet, externalLink, photoLink, setupViewTabs } from '/sheet-view.js';

const $ = id => document.getElementById(id);
let view = 'card';

const FACTS = [
  ['상품코드', 'code'],
  ['브랜드', 'brand'],
  ['제품명', 'name'],
  ['사이즈', 'size'],
  ['재질', 'material'],
  ['제조국', 'origin'],
  ['상품소개', 'intro'],
  ['주요특징', 'features'],
  ['사용방법', 'usage']
];

function externalFact(url) {
  const row = document.createElement('div');
  const term = document.createElement('dt');
  term.textContent = '페이지 주소';
  const desc = document.createElement('dd');
  const link = externalLink(url);
  if (link) desc.append(link);
  else desc.textContent = '없음';
  row.append(term, desc);
  return row;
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

// 표 보기에서는 가져온 상품을 엑셀 파일과 같은 열 순서로 한 줄씩 보여 줍니다.
function paintSheet() {
  const wrap = $('source-sheet');
  wrap.replaceChildren();
  if (view !== 'table') {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  const products = [...document.querySelectorAll('#source-rows .source-row')].map(row => row.product).filter(Boolean);
  if (!products.length) {
    const empty = document.createElement('p');
    empty.className = 'hint sheet-empty';
    empty.textContent = '가져온 상품이 여기에 표로 나옵니다.';
    wrap.append(empty);
    return;
  }
  const extras = Math.max(0, ...products.map(product => (product.images || []).length - 1));
  // 저장하지 못해 사진 주소가 없는 줄은 파일 이름만 보여 줍니다.
  const photo = at => product => {
    const image = (product.images || [])[at];
    if (!image) return '';
    return image.src ? photoLink(image) : image.name;
  };
  wrap.append(buildSheet([
    { label: '상품코드', size: 'short', value: product => product.code },
    { label: '브랜드', size: 'short', value: product => product.brand },
    { label: '페이지 주소', size: 'mid', value: product => externalLink(product.url) },
    { label: '대표사진', size: 'photo', value: photo(0) },
    { label: '제품명', size: 'mid', value: product => product.name },
    { label: '사이즈', size: 'mid', value: product => product.size },
    { label: '재질', size: 'mid', value: product => product.material },
    { label: '제조국', size: 'mid', value: product => product.origin },
    { label: '상품소개', size: 'long', value: product => product.intro },
    { label: '주요특징', size: 'long', value: product => product.features },
    { label: '사용방법', size: 'long', value: product => product.usage },
    ...Array.from({ length: extras }, (_, at) => ({ label: `추가사진 ${at + 1}`, size: 'photo', value: photo(at + 1) }))
  ], products));
}

// 가져온 내용과 사진을 그 줄 아래에 보여 줍니다. 사진을 누르면 저장된 이름으로 내려받습니다.
function paintFolder(name) {
  const note = $('folder-note');
  const button = $('choose-folder');
  if (!note || !button) return;
  if (name) {
    note.textContent = `사진은 「${name}」 폴더에 저장됩니다. 가져오기를 누르면 그 폴더에 바로 들어갑니다.`;
    button.textContent = '사진 폴더 바꾸기';
  } else {
    note.textContent = '사진 폴더를 아직 고르지 않았습니다. 가져오기를 누르면 폴더를 고른 뒤 그 폴더에 사진을 저장합니다.';
    button.textContent = '사진 폴더 고르기';
  }
}

async function storeImages(product, code) {
  const text = folderSavedText(await saveImageGroups([{ code: product.code || code, images: product.images }]));
  paintFolder(currentFolderName());
  return text;
}

async function saveRowImages(product, note) {
  try {
    paintFolder(await ensureImageFolder({ interactive: true }));
    note.textContent = await storeImages(product, product.code);
  } catch (error) {
    if (error?.name === 'AbortError') return;
    note.textContent = error.message || '사진을 폴더에 저장하지 못했습니다.';
  }
}

function paintResult(row, product) {
  product.url = product.url || row.querySelector('[data-source="url"]')?.value.trim() || '';
  row.product = product;
  const box = row.querySelector('.source-result');
  box.replaceChildren();
  const facts = document.createElement('dl');
  facts.className = 'fact-list';
  facts.append(factRow('상품코드', product.code), factRow('브랜드', product.brand), factRow('제품명', product.name));
  facts.append(externalFact(product.url));
  for (const [label, key] of FACTS.slice(3)) facts.append(factRow(label, product[key]));
  box.append(facts);
  if (['intro', 'features', 'usage'].some(key => String(product[key] || '').trim())) {
    const restyle = document.createElement('button');
    restyle.type = 'button';
    restyle.className = 'ghost';
    restyle.textContent = '이 스타일로 다시 쓰기';
    const restyleNote = document.createElement('p');
    restyleNote.className = 'hint source-note';
    restyleNote.setAttribute('role', 'status');
    restyle.addEventListener('click', () => rewriteRow(row, restyle, restyleNote));
    box.append(restyle, restyleNote);
  }
  const images = product.images || [];
  if (images.length) {
    const list = document.createElement('ul');
    list.className = 'shot-list';
    for (const image of images) {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = image.name;
      if (image.src) {
        const link = document.createElement('a');
        link.href = image.src;
        link.download = image.name;
        link.title = `${image.name} 내려받기`;
        const thumb = document.createElement('img');
        thumb.loading = 'lazy';
        thumb.src = image.src;
        thumb.alt = '';
        link.append(thumb, name);
        item.append(link);
      } else {
        item.append(name);
      }
      list.append(item);
    }
    box.append(list);
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'ghost';
    save.textContent = '이 사진을 폴더에 다시 저장';
    const saveNote = document.createElement('p');
    saveNote.className = 'hint source-note';
    saveNote.setAttribute('role', 'status');
    save.addEventListener('click', () => saveRowImages(product, saveNote));
    box.append(save, saveNote);
  }
  box.hidden = false;
  paintSheet();
}

async function rewriteRow(row, button, note) {
  const product = row.product;
  if (!product) return;
  button.disabled = true;
  note.textContent = '저장한 글 스타일로 다시 쓰고 있습니다.';
  try {
    const data = await restyleFields({
      draftId: row.dataset.draftId || '',
      name: product.name,
      size: product.size,
      material: product.material,
      origin: product.origin,
      intro: product.intro,
      features: product.features,
      usage: product.usage
    });
    if (!data) {
      button.disabled = false;
    return;
  }
    product.size = data.size || '';
    product.material = data.material || '';
    product.origin = data.origin || '';
    product.intro = data.intro || '';
    product.features = data.features || '';
    product.usage = data.usage || '';
    paintResult(row, product);
    const parts = [...(data.notes || [])];
    if (data.item) parts.push('내 작업의 글도 이 말투로 바꿔 두었습니다.');
    else if (row.dataset.draftId) parts.push('화면의 글은 바꿨지만 내 작업에는 저장하지 못했습니다.');
    else parts.push('화면의 글만 바꿨습니다. 내 작업에 저장된 글은 그대로입니다.');
    const next = row.querySelector('.source-result .source-note');
    if (next) next.textContent = parts.join(' ');
  } catch (error) {
    note.textContent = error.message || '글 스타일로 다시 쓰지 못했습니다.';
    button.disabled = false;
  }
}

let askTail = Promise.resolve();

function askChoice(message, yesLabel, noLabel) {
  const run = askTail.then(() => new Promise(resolve => {
    const dialog = $('ask-dialog');
    const yes = $('ask-yes');
    const no = $('ask-no');
    $('ask-message').textContent = message;
    yes.textContent = yesLabel;
    no.textContent = noLabel;
    const finish = value => {
      yes.onclick = null;
      no.onclick = null;
      dialog.oncancel = null;
      if (dialog.open) dialog.close();
      resolve(value);
    };
    no.hidden = false;
    yes.onclick = () => finish(true);
    no.onclick = () => finish(false);
    dialog.oncancel = event => {
      event.preventDefault();
      finish(false);
    };
    dialog.showModal();
    yes.focus();
  }));
  askTail = run.then(() => {}, () => {});
  return run;
}

function askNotice(message) {
  const run = askTail.then(() => new Promise(resolve => {
    const dialog = $('ask-dialog');
    const yes = $('ask-yes');
    const no = $('ask-no');
    $('ask-message').textContent = message;
    yes.textContent = '확인';
    no.hidden = true;
    const finish = () => {
      yes.onclick = null;
      no.onclick = null;
      dialog.oncancel = null;
      no.hidden = false;
      if (dialog.open) dialog.close();
      resolve();
    };
    yes.onclick = finish;
    dialog.oncancel = event => {
      event.preventDefault();
      finish();
    };
    dialog.showModal();
    yes.focus();
  }));
  askTail = run.then(() => {}, () => {});
  return run;
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    const error = new Error('login');
    error.login = true;
    throw error;
  }
  if (!response.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
  return data;
}

function clearResult(row) {
  const box = row.querySelector('.source-result');
  box.replaceChildren();
  box.hidden = true;
  delete row.product;
  paintSheet();
}

function resultNotes(product, data, extra = []) {
  const parts = [...extra];
  if (product.found?.length) parts.push(`가져온 항목: ${product.found.join(', ')}.`);
  if (product.skipped?.length) parts.push(`참고로만 적혀 비운 항목: ${product.skipped.join(', ')}.`);
  if (product.missing?.length) parts.push(`페이지에 없는 항목: ${product.missing.join(', ')}.`);
  if (product.translated) parts.push('제품명을 뺀 외국어 내용은 한글로 옮겼습니다.');
  if (product.styleNotes?.length) parts.push(...product.styleNotes);
  if (product.warning) parts.push(product.warning);
  if (data.saved) parts.push(`내 작업에 「${data.saved.title}」을 저장했습니다.`);
  else parts.push(`내 작업에 저장하지 못했습니다. ${data.saveError || ''}`.trim());
  return parts;
}

// 한 줄을 가져옵니다. 저장까지 됐으면 'saved', 가져왔지만 저장하지 못했으면 'unsaved', 가져오지 못했으면 'failed',
// 로그인이 풀렸으면 'login'을 돌려줍니다. lean이면 사진을 통째로 받지 않고 저장된 사진의 주소만 받습니다.
async function fetchSource(row, { lean = false, pickFolder = true } = {}) {
  const codeInput = row.querySelector('[data-source="code"]');
  const urlInput = row.querySelector('[data-source="url"]');
  const note = row.querySelector('.source-note');
  const code = codeInput.value.trim();
  const url = urlInput.value.trim();
  row.classList.remove('is-failed');
  if (!url) {
    note.textContent = '페이지 주소를 입력해 주세요.';
    urlInput.focus();
    return 'failed';
  }
  const button = row.querySelector('.source-actions .primary');
  button.disabled = true;
  let folderReady = false;
  let folderProblem = '';
  try {
    if (pickFolder) {
      paintFolder(await ensureImageFolder({ interactive: true }));
      folderReady = true;
    } else {
      await ensureImageFolder({ interactive: false });
      folderReady = true;
    }
  } catch (error) {
    if (error?.name !== 'AbortError') folderProblem = error.message || '사진 폴더를 고르지 못했습니다.';
    else folderProblem = '폴더 선택을 취소해서 사진은 폴더에 넣지 않습니다.';
  }
  note.textContent = '페이지에 적힌 정보를 찾고 있습니다. 표가 늦게 뜨는 사이트는 조금 더 걸립니다.';
  clearResult(row);
  try {
    // 같은 줄에서 같은 코드와 주소를 다시 가져오면 앞서 저장한 작업을 고칩니다.
    const sameAsSaved = row.dataset.savedKey === `${code}\n${url}`;
    const draftId = sameAsSaved ? row.dataset.draftId : '';
    let data = await postJson('/api/source', { code, url, draftId, lean });
    const extra = [];
    if (data.incomplete) {
      note.textContent = '상품 정보를 제대로 가져오지 못했습니다.';
      const learn = await askChoice('상품 정보를 제대로 가져오지 못했습니다. 이 주소의 정보 수집을 위해 학습을 진행할까요?', '예', '아니오');
      if (learn) {
        note.textContent = '이 주소로 정보 수집을 학습하고 있습니다.';
        let learnedFields = [];
        let learnError = '';
        try {
          const learned = await postJson('/api/sites/learn', { url });
          learnedFields = Array.isArray(learned.fields) ? learned.fields : [];
          extra.push(learnedFields.length
            ? `학습한 항목: ${learnedFields.join(', ')}.`
            : '학습했지만 기억할 정보 위치를 정하지 못했습니다.');
          note.textContent = '학습한 내용으로 다시 가져오고 있습니다.';
          data = await postJson('/api/source', { code, url, draftId, lean });
          extra.push('학습한 뒤 다시 가져왔습니다.');
        } catch (error) {
          if (error.login) return 'login';
          learnError = error.message || '학습하지 못했습니다.';
          extra.push(learnError);
        }
        if (learnError || data.incomplete) {
          try {
            await postJson('/api/fetch-alerts', { url, code, learnedFields, learnError });
          } catch (error) {
            if (error.login) return 'login';
          }
          const failed = '학습 및 상품수집에 실패했습니다. 관리자에게 알리도록 하겠습니다.';
          extra.push(failed);
          note.textContent = failed;
          await askNotice(failed);
        }
      }
      if (data.incomplete) {
        const product = data.product || {};
        paintResult(row, product);
        note.textContent = [...extra, '잘못 수집된 내용입니다. 저장할지 골라 주세요.'].join(' ');
        const keep = await askChoice('잘못 수집된 내용입니다. 저장할까요?', '저장', '삭제');
        if (!keep) {
          await postJson('/api/source/discard', { code, url }).catch(() => {});
          clearResult(row);
          note.textContent = '잘못 수집된 내용을 저장하지 않았습니다.';
          return 'unsaved';
        }
        data = await postJson('/api/source/commit', { code, url, draftId, lean });
      }
    }
    const product = data.product || {};
    paintResult(row, product);
    const parts = resultNotes(product, data, extra);
    if (data.saved) {
      row.dataset.draftId = data.saved.id;
      row.dataset.savedKey = `${code}\n${url}`;
    }
    if (data.saved && folderReady && (product.images || []).length) {
      try {
        const stored = await storeImages(product, code);
        if (stored) parts.push(stored);
      } catch (error) {
        parts.push(error.message || '사진을 폴더에 저장하지 못했습니다.');
      }
    } else if (folderProblem) {
      parts.push(folderProblem);
    }
    note.textContent = parts.join(' ');
    return data.saved ? 'saved' : 'unsaved';
  } catch (error) {
    if (error.login) return 'login';
    note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다. 잠시 뒤 이 줄의 가져오기를 다시 눌러 주세요.' : error.message;
    return 'failed';
  } finally {
    button.disabled = false;
  }
}

// ---------- 일괄 업로드 ----------
const BULK_FILE_BYTES = 2 * 1024 * 1024;
// 한 사이트에 한꺼번에 몰리지 않도록 두 줄씩만 함께 가져옵니다.
const BULK_WORKERS = 2;
let bulkRun = null;

function showBulkProgress(run) {
  // 다 끝나기 전에는 100%로 보이지 않도록 내림합니다.
  const percent = run.total ? Math.floor((run.done / run.total) * 100) : 0;
  $('bulk-progress').hidden = false;
  $('bulk-bar').value = percent;
  $('bulk-percent').textContent = `${percent}%`;
  $('bulk-count').textContent = `${run.total}행 중 ${run.done}행 처리`;
}

function holdRow(row, hold) {
  for (const button of row.querySelectorAll('.source-actions button')) button.disabled = hold;
}

// 올린 파일이나 붙여 넣은 글을 서버에 보내 행으로 읽어 옵니다. 로그인이 풀렸으면 null을 돌려줍니다.
async function readBulkRows() {
  const file = $('bulk-file').files[0];
  const text = $('bulk-text').value;
  if (file && text.trim()) {
    // 접혀 있으면 붙여 넣은 내용이 안 보이므로 펼쳐서 보여 줍니다.
    $('bulk-text').closest('details').open = true;
    throw new Error('파일과 붙여 넣은 내용이 둘 다 있습니다. 하나만 남기고 다시 올려 주세요.');
  }
  if (!file && !text.trim()) throw new Error('양식 파일을 고르거나 엑셀에서 복사한 내용을 붙여 넣은 뒤 올리기를 눌러 주세요.');
  if (file && file.size > BULK_FILE_BYTES) throw new Error('파일이 너무 큽니다. 상품코드와 페이지 주소만 적은 양식 파일을 올려 주세요.');
  let response;
  try {
    response = await fetch('/api/bulk/rows', {
      method: 'POST',
      headers: { 'Content-Type': file ? 'application/octet-stream' : 'text/plain; charset=utf-8' },
      body: file || text
    });
  } catch {
    throw new Error('서버에 연결하지 못했습니다. 잠시 뒤 다시 올려 주세요.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    return null;
  }
  if (!response.ok) throw new Error(data.error || '올린 내용을 읽지 못했습니다.');
  return data.rows || [];
}

async function startBulk() {
  if (bulkRun) return;
  const note = $('bulk-note');
  const start = $('bulk-start');
  const stop = $('bulk-stop');
  start.disabled = true;
  try {
    paintFolder(await ensureImageFolder({ interactive: true }));
  } catch (error) {
    start.disabled = false;
    if (error?.name === 'AbortError') return;
    note.textContent = error.message || '사진 폴더를 고르지 못했습니다.';
    return;
  }
  note.textContent = '올린 내용을 읽고 있습니다.';
  let items;
  try {
    items = await readBulkRows();
  } catch (error) {
    note.textContent = error.message;
    start.disabled = false;
    return;
  }
  if (!items) return;

  // 비어 있는 줄은 치우고, 올린 행을 한 줄씩 화면에 올립니다.
  for (const row of document.querySelectorAll('#source-rows .source-row')) {
    const typed = [...row.querySelectorAll('[data-source]')].some(input => input.value.trim());
    if (!row.product && !typed) row.remove();
  }
  const run = { stop: false, total: items.length, done: 0, saved: 0, failed: [] };
  bulkRun = run;
  const queue = [];
  for (const item of items) {
    const row = addSourceRow(item.code, item.url);
    const rowNote = row.querySelector('.source-note');
    if (item.error) {
      rowNote.textContent = `${item.line}행: ${item.error}`;
      row.classList.add('is-failed');
      run.done += 1;
      run.failed.push(item.line);
    } else {
      rowNote.textContent = `${item.line}행: 차례를 기다리고 있습니다.`;
      holdRow(row, true);
      queue.push({ item, row });
    }
  }
  paintSheet();
  showBulkProgress(run);
  stop.hidden = false;
  stop.disabled = false;
  note.textContent = `${run.total}행을 차례로 가져오고 있습니다. 끝날 때까지 이 화면을 닫지 말아 주세요.`;

  const work = async () => {
    while (!run.stop && queue.length) {
      const { item, row } = queue.shift();
      const outcome = await fetchSource(row, { lean: true, pickFolder: false });
      holdRow(row, false);
      // 로그인이 풀리면 로그인 화면으로 넘어가므로, 닫을지 묻지 않도록 바로 끝냅니다.
      if (outcome === 'login') {
        run.stop = true;
        bulkRun = null;
        return;
      }
      run.done += 1;
      if (outcome === 'saved') {
        run.saved += 1;
      } else {
        const rowNote = row.querySelector('.source-note');
        rowNote.textContent = `${item.line}행: ${rowNote.textContent}`;
        row.classList.add('is-failed');
        run.failed.push(item.line);
      }
      showBulkProgress(run);
    }
  };
  await Promise.all(Array.from({ length: BULK_WORKERS }, work));

  for (const { item, row } of queue) {
    holdRow(row, false);
    row.querySelector('.source-note').textContent = `${item.line}행: 중지해서 가져오지 않았습니다. 가져오기를 누르면 이 줄만 가져옵니다.`;
  }
  const parts = [`${run.total}행 중 ${run.saved}건을 가져와 내 작업에 저장했습니다.`];
  if (run.failed.length) {
    parts.push(`저장하지 못한 행은 ${run.failed.sort((a, b) => a - b).join(', ')}행입니다. 그 줄에 적힌 안내를 확인해 주세요.`);
  }
  if (queue.length) parts.push(`중지해서 ${queue.length}행은 가져오지 않았습니다.`);
  note.textContent = parts.join(' ');
  $('bulk-file').value = '';
  $('bulk-text').value = '';
  stop.hidden = true;
  start.disabled = false;
  bulkRun = null;
}

function addSourceRow(code = '', url = '') {
  const row = document.createElement('div');
  row.className = 'source-row';
  const codeInput = document.createElement('input');
  codeInput.dataset.source = 'code';
  codeInput.value = code;
  codeInput.placeholder = '상품 코드';
  codeInput.setAttribute('aria-label', '상품 코드');
  const urlInput = document.createElement('input');
  urlInput.dataset.source = 'url';
  urlInput.value = url;
  urlInput.placeholder = 'https://';
  urlInput.setAttribute('aria-label', '상품 페이지 주소');
  urlInput.inputMode = 'url';
  urlInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      fetchSource(row);
    }
  });
  const actions = document.createElement('div');
  actions.className = 'source-actions';
  const fetchButton = document.createElement('button');
  fetchButton.type = 'button';
  fetchButton.className = 'primary';
  fetchButton.textContent = '가져오기';
  fetchButton.addEventListener('click', () => fetchSource(row));
    const remove = document.createElement('button');
    remove.type = 'button';
  remove.className = 'ghost';
  remove.textContent = '이 줄 지우기';
  const note = document.createElement('p');
  note.className = 'hint source-note';
  note.setAttribute('role', 'status');
  const result = document.createElement('div');
  result.className = 'source-result';
  result.hidden = true;
  // 화면의 줄만 지웁니다. 이미 저장된 작업은 내 작업 찾기에 그대로 남습니다.
    remove.addEventListener('click', () => {
    if (document.querySelectorAll('#source-rows .source-row').length === 1) {
      codeInput.value = '';
      urlInput.value = '';
      note.textContent = '';
      result.replaceChildren();
      result.hidden = true;
      delete row.product;
      delete row.dataset.draftId;
      delete row.dataset.savedKey;
      paintSheet();
      return;
    }
    row.remove();
    paintSheet();
  });
  actions.append(fetchButton, remove);
  row.append(codeInput, urlInput, actions, note, result);
  $('source-rows').append(row);
  return row;
}

// 내 작업 찾기에서 고른 작업을 사진과 함께 다시 보여 줍니다.
async function openSaved(id) {
  const pageNote = $('page-note');
  pageNote.textContent = '저장된 작업을 불러오고 있습니다.';
  const response = await fetch(`/api/history/${id}`);
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    return;
  }
    if (!response.ok) {
    pageNote.textContent = data.error || '저장된 작업을 불러오지 못했습니다.';
      return;
  }
  const item = data.item;
  const input = item.input || {};
  const source = (Array.isArray(input.sources) ? input.sources.find(entry => entry?.url) : null) || {};
  const code = source.code || input.code || '';
  $('source-rows').replaceChildren();
  const row = addSourceRow(code, source.url || '');
  row.dataset.draftId = item.id;
  row.dataset.savedKey = `${code}\n${source.url || ''}`;
  paintResult(row, { ...input, images: item.images || [] });
  row.querySelector('.source-note').textContent = '저장된 내용입니다. 다시 가져오면 이 작업을 새 내용으로 고칩니다.';
  pageNote.textContent = '';
}

async function boot() {
  $('top-marks').innerHTML = allShapes(14);
  $('source-form').addEventListener('submit', event => event.preventDefault());
  addSourceRow();
  setupViewTabs($('view-tabs'), next => {
    view = next;
    paintSheet();
  });
  $('add-source').addEventListener('click', () => addSourceRow().querySelector('[data-source="code"]').focus());
  $('choose-folder').addEventListener('click', async () => {
    try {
      paintFolder(await chooseImageFolder());
    } catch (error) {
      if (error?.name === 'AbortError') return;
      $('folder-note').textContent = error.message || '사진 폴더를 고르지 못했습니다.';
    }
  });
  paintFolder(await restoreImageFolder());
  bindStyleForm();
  $('bulk-start').addEventListener('click', startBulk);
  $('bulk-stop').addEventListener('click', () => {
    if (!bulkRun) return;
    bulkRun.stop = true;
    $('bulk-stop').disabled = true;
    $('bulk-note').textContent = '지금 가져오고 있는 줄까지만 마치고 멈춥니다.';
  });
  // 일괄 업로드 중에 화면을 닫으면 남은 행을 가져오지 못하므로 한 번 더 묻습니다.
  window.addEventListener('beforeunload', event => {
    if (bulkRun) event.preventDefault();
  });
  try {
    const health = await fetch('/api/health').then(res => res.json());
    if (health.historyError) $('page-note').textContent = `가져온 내용을 저장할 수 없습니다. ${health.historyError}`;
    else if (!health.style) $('page-note').textContent = 'AI 글쓰기 키(ANTHROPIC_API_KEY)가 없어 지금은 문보장 말투로 다듬지 않고 번역만 해서 저장합니다.';
  } catch {
    $('page-note').textContent = '서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인해 주세요.';
    return;
  }
  const pending = new URLSearchParams(location.search).get('draft');
  if (pending && /^[0-9a-f-]{36}$/i.test(pending)) {
    history.replaceState(null, '', '/');
    await openSaved(pending);
  }
}

boot();
