import { buildSheet, externalLink, setupViewTabs } from '/sheet-view.js';

const $ = id => document.getElementById(id);
let view = 'card';
let owner = '';
let found = [];
let users = [];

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
  if (owner === id) return;
  owner = id;
  load();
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
  const who = owner ? `${personLabel(owner)}의 작업` : '전체 사용자';
  if (!items.length) {
    note.textContent = `${who}에서 보이는 상품 작업이 없습니다.`;
    return;
  }
  note.textContent = `${who} ${items.length}건입니다. 완료와 삭제는 각 계정의 내 작업 찾기에서 합니다.`;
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

async function load() {
  const note = $('works-note');
  note.textContent = '상품 작업을 불러오고 있습니다.';
  const query = $('find-query').value.trim();
  const response = await fetch(`/api/works?q=${encodeURIComponent(query)}&user=${encodeURIComponent(owner)}`);
  const data = await response.json().catch(() => ({}));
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
  paintUsers();
  paint(data.items || []);
}

setupViewTabs($('view-tabs'), next => {
  view = next;
  paintSheet();
});
$('find').addEventListener('submit', event => {
  event.preventDefault();
  load();
});

fetch('/api/me').then(response => response.json()).then(data => {
  if (data.account?.role !== 'admin') {
    location.href = window.matchMedia('(max-width: 760px)').matches ? '/account' : '/';
  }
  else load();
}).catch(() => {
  $('works-note').textContent = '계정을 확인하지 못했습니다.';
});
