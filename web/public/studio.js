import { allShapes, friendById } from '/lib/brand.mjs';
import { draftCopy } from '/lib/draft-copy.mjs';
import { renderDetail } from '/lib/render-html.mjs';

const state = {
  css: '',
  images: [],
  detectedFriend: 'squirrel',
  png: false,
  draftId: '',
  history: [],
  view: 'page',
  rendered: false
};

const EXAMPLE = {
  name: '문보장 삼나무 연필 6자루 세트',
  brand: 'MOONBOJANG',
  price: '12,000원',
  friend: 'squirrel',
  tone: 'emotion',
  length: 'medium',
  extra: '필사하는 분께 권하는 느낌으로',
  intro: '향이 좋은 삼나무 몸통에 부드러운 HB 심을 넣은 연필입니다. 육각형이라 책상 위에서 굴러가지 않고, 무광 마감이라 손에 쥐었을 때 미끄럽지 않습니다. 크라프트 종이 상자에 6자루가 담겨 있어 선물하기에도 좋습니다.',
  specs: [
    { label: '구성', value: '연필 6자루, 종이 상자' },
    { label: '심 경도', value: 'HB' },
    { label: '소재', value: '삼나무, 흑연' }
  ]
};

const $ = id => document.getElementById(id);
const statusEl = $('status');

function setStatus(message) {
  statusEl.textContent = message;
}

function readSpecs() {
  return [...document.querySelectorAll('#specs .spec-row')].map(row => ({
    label: row.querySelector('[data-spec="label"]').value.trim(),
    value: row.querySelector('[data-spec="value"]').value.trim()
  })).filter(row => row.label || row.value);
}

function addSpecRow(label = '', value = '') {
  const row = document.createElement('div');
  row.className = 'spec-row';
  const labelInput = document.createElement('input');
  labelInput.dataset.spec = 'label';
  labelInput.value = label;
  labelInput.placeholder = '항목';
  labelInput.setAttribute('aria-label', '상품 정보 항목');
  const valueInput = document.createElement('input');
  valueInput.dataset.spec = 'value';
  valueInput.value = value;
  valueInput.placeholder = '내용';
  valueInput.setAttribute('aria-label', '상품 정보 내용');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '삭제';
  remove.addEventListener('click', () => row.remove());
  row.append(labelInput, valueInput, remove);
  $('specs').append(row);
}

function setSpecs(rows) {
  $('specs').replaceChildren();
  const list = rows.length ? rows : [{ label: '', value: '' }, { label: '', value: '' }, { label: '', value: '' }];
  for (const row of list) addSpecRow(row.label, row.value);
}

function paintSlots(container, count, values, placeholder) {
  container.replaceChildren();
  for (let i = 0; i < count; i++) {
    const row = document.createElement('div');
    row.className = 'line-row';
    const index = document.createElement('span');
    index.textContent = String(i + 1).padStart(2, '0');
    const input = document.createElement('input');
    input.value = values[i] || '';
    input.placeholder = placeholder;
    row.append(index, input);
    container.append(row);
  }
}

function paintPoints(points) {
  const root = $('points');
  root.replaceChildren();
  for (let i = 0; i < 4; i++) {
    const point = points[i] || { title: '', desc: '' };
    const row = document.createElement('div');
    row.className = 'point-row';
    const title = document.createElement('input');
    title.dataset.point = 'title';
    title.value = point.title || '';
    title.placeholder = `포인트 ${i + 1} 제목`;
    title.setAttribute('aria-label', `포인트 ${i + 1} 제목`);
    const desc = document.createElement('textarea');
    desc.dataset.point = 'desc';
    desc.rows = 2;
    desc.value = point.desc || '';
    desc.placeholder = '설명';
    desc.setAttribute('aria-label', `포인트 ${i + 1} 설명`);
    row.append(title, desc);
    root.append(row);
  }
}

function readLines(container) {
  return [...container.querySelectorAll('input')].map(input => input.value.trim()).filter(Boolean);
}

function readPoints() {
  return [...document.querySelectorAll('#points .point-row')].map(row => ({
    title: row.querySelector('[data-point="title"]').value.trim(),
    desc: row.querySelector('[data-point="desc"]').value.trim()
  })).filter(point => point.title || point.desc);
}

function selectedFriend() {
  return document.querySelector('input[name="friend"]:checked')?.value || 'auto';
}

function currentFriend() {
  const picked = selectedFriend();
  return picked === 'auto' ? state.detectedFriend : picked;
}

function updateFriendNote() {
  const friend = friendById(currentFriend());
  const mode = selectedFriend() === 'auto' ? '자동으로 고른 친구' : '직접 고른 친구';
  $('friend-note').textContent = `${mode}: ${friend.tool}의 친구 ${friend.name}`;
}

function collectInput() {
  return {
    name: $('name').value.trim(),
    brand: $('brand').value.trim(),
    price: $('price').value.trim(),
    friend: selectedFriend(),
    tone: $('tone').value,
    length: $('length').value,
    intro: $('intro').value.trim(),
    extra: $('extra').value.trim(),
    specs: readSpecs()
  };
}

function collectCopy() {
  const input = collectInput();
  return {
    name: input.name,
    brand: input.brand,
    price: input.price,
    friend: currentFriend(),
    eyebrow: $('eyebrow').value.trim(),
    headline: $('headline').value.trim(),
    subcopy: $('subcopy').value.trim(),
    friend_line: $('friend-line').value.trim(),
    story_title: $('story-title').value.trim(),
    story: $('story').value.trim(),
    story_source: $('story-source').value.trim(),
    points: readPoints(),
    howto: readLines($('howto')),
    for_whom: readLines($('forwhom')),
    specs: input.specs,
    closing: $('closing').value.trim()
  };
}

function fillCopy(copy) {
  state.detectedFriend = copy.friend;
  $('eyebrow').value = copy.eyebrow || '';
  $('headline').value = copy.headline || '';
  $('subcopy').value = copy.subcopy || '';
  $('friend-line').value = copy.friend_line || '';
  $('story-title').value = copy.story_title || '';
  $('story').value = copy.story || '';
  $('story-source').value = copy.story_source || '';
  $('closing').value = copy.closing || '';
  paintPoints(copy.points || []);
  paintSlots($('howto'), 4, copy.howto || [], '사용 장면');
  paintSlots($('forwhom'), 3, copy.for_whom || [], '이런 분께');
  updateFriendNote();
}

function applyInput(data) {
  $('name').value = data.name || '';
  $('brand').value = data.brand || '';
  $('price').value = data.price || '';
  $('tone').value = data.tone || 'emotion';
  $('length').value = data.length || 'medium';
  $('intro').value = data.intro || '';
  $('extra').value = data.extra || '';
  const friend = document.querySelector(`input[name="friend"][value="${data.friend || 'auto'}"]`);
  if (friend) friend.checked = true;
  setSpecs(data.specs || []);
}

function formatWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function paintHistory() {
  const list = $('history-list');
  if (!list) return;
  list.replaceChildren();
  for (const item of state.history) {
    const row = document.createElement('li');
    row.className = 'history-item';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = item.id === state.draftId ? 'history-open is-current' : 'history-open';
    const title = document.createElement('strong');
    title.textContent = item.title || '이름 없는 상품';
    const when = document.createElement('small');
    when.textContent = formatWhen(item.updated_at);
    open.append(title, when);
    open.addEventListener('click', () => loadHistory(item.id));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost';
    remove.textContent = '삭제';
    remove.addEventListener('click', () => removeHistory(item.id, item.title));
    row.append(open, remove);
    list.append(row);
  }
}

async function refreshHistory() {
  const response = await fetch('/api/history');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    $('history-note').textContent = data.error || '작성 이력을 불러오지 못했습니다.';
    return;
  }
  state.history = data.items || [];
  if (!$('history-list')) {
    $('history-note').textContent = state.history.length
      ? `저장된 작업 ${state.history.length}건이 있습니다. 내 작업에서 찾아 다시 열 수 있습니다.`
      : '아직 저장된 작성이 없습니다. 이 작성 저장을 누른 뒤 내 작업에서 찾으세요.';
    return;
  }
  $('history-note').textContent = state.history.length
    ? '같은 계정의 작성만 보입니다. 항목을 누르면 문구와 사진을 다시 엽니다.'
    : '아직 저장된 작성이 없습니다. 상품을 적은 뒤 이 작성 저장을 누르세요.';
  paintHistory();
}

async function saveHistory() {
  if (!$('name').value.trim()) {
    setStatus('상품명을 입력한 뒤 저장해 주세요.');
    $('name').focus();
    return;
  }
  const button = $('save-history');
  button.disabled = true;
  setStatus('작성을 저장하는 중입니다.');
  try {
    const response = await fetch('/api/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: state.draftId || undefined,
        input: collectInput(),
        copy: collectCopy(),
        images: state.images.map(image => ({ name: image.name, src: image.src }))
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || '저장하지 못했습니다.');
    state.draftId = data.item.id;
    setStatus(`「${data.item.title}」 작성을 저장했습니다.`);
    await refreshHistory();
  } catch (error) {
    setStatus(error.message);
  } finally {
    button.disabled = false;
  }
}

async function loadHistory(id) {
  setStatus('작성을 불러오는 중입니다.');
  const response = await fetch(`/api/history/${id}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    setStatus(data.error || '작성을 불러오지 못했습니다.');
    return;
  }
  const item = data.item;
  state.draftId = item.id;
  applyInput(item.input || {});
  fillCopy(item.copy || {});
  state.images = (item.images || []).map(image => ({ name: image.name, src: image.src, size: 0 }));
  paintImages();
  renderNow();
  paintHistory();
  setStatus(`「${item.title}」 작성을 불러왔습니다.`);
}

async function removeHistory(id, title) {
  if (!window.confirm(`「${title || '이 작성'}」을 삭제할까요?`)) return;
  const response = await fetch(`/api/history/${id}`, { method: 'DELETE' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    setStatus(data.error || '삭제하지 못했습니다.');
    return;
  }
  if (state.draftId === id) state.draftId = '';
  setStatus('작성을 삭제했습니다.');
  await refreshHistory();
}

function startNewDraft() {
  state.draftId = '';
  state.images = [];
  applyInput({ friend: 'auto', tone: 'emotion', length: 'medium', specs: [] });
  fillCopy({ friend: 'squirrel', points: [], howto: [], for_whom: [] });
  paintImages();
  state.rendered = false;
  $('preview-text').textContent = '';
  showView('page');
  paintHistory();
  setStatus('새 작성입니다. 저장하면 별도 이력으로 남습니다.');
  $('name').focus();
}

function fileBase() {
  const name = $('name').value.trim() || '문보장-상세';
  return name.replace(/[\\/:*?"<>|]/g, '').slice(0, 40);
}

function downloadBlob(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

function currentResult() {
  if (!state.css) return null;
  return renderDetail({
    copy: collectCopy(),
    images: state.images.map(image => image.src),
    css: state.css
  });
}

function showView(view) {
  state.view = view === 'text' ? 'text' : 'page';
  $('view-page').classList.toggle('is-on', state.view === 'page');
  $('view-text').classList.toggle('is-on', state.view === 'text');
  $('view-page').setAttribute('aria-pressed', String(state.view === 'page'));
  $('view-text').setAttribute('aria-pressed', String(state.view === 'text'));
  $('preview').hidden = !(state.rendered && state.view === 'page');
  $('preview-text').hidden = !(state.rendered && state.view === 'text');
  $('preview-empty').hidden = state.rendered;
}

function openView(view) {
  if (!state.rendered) {
    if (!$('name').value.trim() && !$('headline').value.trim()) {
      setStatus('상품명이나 헤드라인을 입력한 뒤 미리보기에 반영해 주세요.');
      return;
    }
    if (!renderNow()) return;
  }
  showView(view);
  setStatus(view === 'text'
    ? '문구를 화면에 표시했습니다. 파일로 받으려면 텍스트 받기를 누르세요.'
    : '상세페이지를 화면에 표시했습니다. HTML, 삽입 코드, PNG로 받을 수 있습니다.');
}

function renderNow() {
  const result = currentResult();
  if (!result) return null;
  $('preview').srcdoc = result.page;
  $('preview-text').textContent = result.text;
  state.rendered = true;
  showView(state.view);
  const friend = result.meta.friend;
  const imageNote = result.meta.imageCount
    ? `사진 ${result.meta.imageCount}장`
    : '사진 없음';
  setStatus(`${friend.tool}의 친구 ${friend.name} · 포인트 ${result.meta.pointCount}개 · ${imageNote}. 받은 HTML은 폭 860px입니다.`);
  return result;
}

function requirePage() {
  if (!$('name').value.trim()) {
    setStatus('상품명을 입력한 뒤 다시 받아 주세요.');
    $('name').focus();
    return null;
  }
  const result = renderNow();
  if (!result) {
    setStatus('페이지 스타일을 아직 불러오지 못했습니다.');
    return null;
  }
  return result;
}

function draft() {
  const copy = draftCopy(collectInput());
  fillCopy(copy);
  renderNow();
  setStatus(`초안을 넣었습니다. 헤드라인은 “${copy.headline.replace(/\n/g, ' / ')}”입니다. 사실과 다른 문장은 고친 뒤 미리보기에 반영해 주세요.`);
}

function loadExample() {
  applyInput(EXAMPLE);
  state.images = [];
  paintImages();
  draft();
  setStatus('예시 연필 세트를 불러왔습니다. 사진은 직접 넣어 주세요. 첫 장이 대표, 다음 장부터 포인트에 붙습니다.');
}

function paintImages() {
  const list = $('image-list');
  list.replaceChildren();
  state.images.forEach((image, index) => {
    const item = document.createElement('li');
    const thumb = document.createElement('img');
    thumb.src = image.src;
    thumb.alt = '';
    const text = document.createElement('p');
    const role = index === 0 ? '대표' : '이어서';
    const name = document.createElement('strong');
    name.textContent = image.name;
    const roleEl = document.createElement('small');
    roleEl.textContent = ` ${String(index + 1).padStart(2, '0')} · ${role}`;
    text.append(name, document.createElement('br'), roleEl);
    const buttons = document.createElement('div');
    buttons.className = 'image-buttons';
    const up = document.createElement('button');
    up.type = 'button';
    up.textContent = '위로';
    up.disabled = index === 0;
    up.addEventListener('click', () => moveImage(index, -1));
    const down = document.createElement('button');
    down.type = 'button';
    down.textContent = '아래로';
    down.disabled = index === state.images.length - 1;
    down.addEventListener('click', () => moveImage(index, 1));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '빼기';
    remove.addEventListener('click', () => {
      state.images.splice(index, 1);
      paintImages();
      if (state.rendered) renderNow();
    });
    buttons.append(up, down, remove);
    item.append(thumb, text, buttons);
    list.append(item);
  });
}

function moveImage(index, dir) {
  const next = index + dir;
  if (next < 0 || next >= state.images.length) return;
  const [item] = state.images.splice(index, 1);
  state.images.splice(next, 0, item);
  paintImages();
  renderNow();
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, src: reader.result, size: file.size });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function addImages(fileList) {
  const files = [...fileList];
  const accepted = files.filter(file => /^image\/(jpeg|png|webp|gif)$/.test(file.type));
  const skipped = files.length - accepted.length;
  const heavy = accepted.filter(file => file.size > 5 * 1024 * 1024).length;
  const loaded = await Promise.all(accepted.map(readFile));
  loaded.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  state.images.push(...loaded);
  paintImages();
  if (state.rendered) renderNow();
  const notes = [];
  if (skipped) notes.push(`${skipped}개 파일은 JPG, PNG, WEBP, GIF가 아니라 건너뛰었습니다.`);
  if (heavy) notes.push('5MB보다 큰 사진이 있습니다. PNG 저장이 느려질 수 있습니다.');
  if (notes.length) setStatus(notes.join(' '));
}

function b64ToBlob(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}

async function downloadPng() {
  const result = requirePage();
  if (!result) return;
  if (!state.png) {
    setStatus('PNG는 서버에 Puppeteer가 있을 때 저장됩니다. 프로젝트 폴더에서 npm install을 실행해 주세요. HTML 저장은 그대로 쓸 수 있습니다.');
    return;
  }
  const button = $('download-png');
  button.disabled = true;
  setStatus('PNG를 만들고 있습니다. 처음 한 번은 크롬을 준비하느라 시간이 더 걸립니다.');
  try {
    const response = await fetch('/api/png', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        html: result.page,
        scale: $('scale2').checked ? 2 : 1,
        split: $('split').checked ? 3000 : 0
      })
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'PNG를 만들지 못했습니다.' }));
      setStatus(error.error || 'PNG를 만들지 못했습니다.');
      return;
    }
    const type = response.headers.get('content-type') || '';
    if (type.includes('application/json')) {
      const data = await response.json();
      for (const file of data.files) {
        downloadBlob(b64ToBlob(file.data), `${fileBase()}-${file.name}`);
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      setStatus(`PNG ${data.files.length}장을 저장했습니다.`);
      return;
    }
    downloadBlob(await response.blob(), `${fileBase()}-detail.png`);
    const width = response.headers.get('X-Image-Width');
    const height = response.headers.get('X-Image-Height');
    setStatus(width ? `PNG를 저장했습니다. ${width} × ${height}px` : 'PNG를 저장했습니다.');
  } catch {
    setStatus('PNG 요청에 실패했습니다. 서버가 켜져 있는지 확인해 주세요.');
  } finally {
    button.disabled = false;
  }
}

async function boot() {
  $('top-marks').innerHTML = allShapes(14);
  setSpecs([]);
  paintPoints([]);
  paintSlots($('howto'), 4, [], '사용 장면');
  paintSlots($('forwhom'), 3, [], '이런 분께');

  $('logout').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.href = '/login';
  });
  $('save-history').addEventListener('click', saveHistory);
  $('new-history').addEventListener('click', startNewDraft);
  $('add-spec').addEventListener('click', () => addSpecRow());
  $('load-example').addEventListener('click', loadExample);
  $('draft-copy').addEventListener('click', draft);
  $('refresh-preview').addEventListener('click', () => {
    if (!$('name').value.trim() && !$('headline').value.trim()) {
      setStatus('상품명이나 헤드라인을 입력한 뒤 미리보기에 반영해 주세요.');
      return;
    }
    renderNow();
  });
  $('view-page').addEventListener('click', () => openView('page'));
  $('view-text').addEventListener('click', () => openView('text'));
  $('download-text').addEventListener('click', () => {
    const result = requirePage();
    if (!result) return;
    showView('text');
    const file = `\uFEFF${result.text.replace(/\n/g, '\r\n')}`;
    downloadBlob(new Blob([file], { type: 'text/plain;charset=utf-8' }), `${fileBase()}-detail.txt`);
    setStatus('문구를 화면 아래에 표시하고, 같은 내용을 텍스트 파일로 저장했습니다. 아래쪽 문장은 미리보기 칸을 스크롤하면 보입니다.');
  });
  $('download-html').addEventListener('click', () => {
    const result = requirePage();
    if (!result) return;
    downloadBlob(new Blob([result.page], { type: 'text/html;charset=utf-8' }), `${fileBase()}-detail.html`);
    setStatus('브라우저에서 바로 여는 HTML을 저장했습니다.');
  });
  $('download-snippet').addEventListener('click', () => {
    const result = requirePage();
    if (!result) return;
    downloadBlob(new Blob([result.snippet], { type: 'text/html;charset=utf-8' }), `${fileBase()}-snippet.html`);
    setStatus('사이트에 붙여 넣을 코드를 저장했습니다. 스타일이 함께 들어 있습니다.');
  });
  $('download-json').addEventListener('click', () => {
    const result = requirePage();
    if (!result) return;
    const json = JSON.stringify(collectCopy(), null, 2);
    downloadBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), `${fileBase()}-copy.json`);
    setStatus('copy.json을 저장했습니다. 기존 렌더 명령에도 그대로 넣을 수 있습니다.');
  });
  $('download-png').addEventListener('click', downloadPng);
  $('images-input').addEventListener('change', async event => {
    await addImages(event.target.files || []);
    event.target.value = '';
  });
  $('sort-images').addEventListener('click', () => {
    state.images.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
    paintImages();
    if (state.rendered) renderNow();
  });
  for (const input of document.querySelectorAll('input[name="friend"]')) {
    input.addEventListener('change', updateFriendNote);
  }

  try {
    const response = await fetch('/assets/detail.css');
    if (!response.ok) throw new Error('css');
    state.css = await response.text();
  } catch {
    setStatus('상세 스타일을 불러오지 못했습니다. 서버로 페이지를 열어 주세요.');
  }

  try {
    const health = await fetch('/api/health').then(res => res.json());
    state.png = Boolean(health.png);
    const healthEl = $('health');
    healthEl.textContent = state.png ? 'PNG 준비됨' : 'PNG는 npm install 후';
    healthEl.classList.add(state.png ? 'is-ready' : 'is-warn');
    if (health.historyError) $('history-note').textContent = health.historyError;
    else await refreshHistory();
    const pendingDraft = new URLSearchParams(location.search).get('draft');
    if (pendingDraft && /^[0-9a-f-]{36}$/i.test(pendingDraft)) {
      history.replaceState(null, '', '/');
      await loadHistory(pendingDraft);
    }
  } catch {
    $('health').textContent = '서버 연결 확인 필요';
    $('health').classList.add('is-warn');
  }
}

boot();
