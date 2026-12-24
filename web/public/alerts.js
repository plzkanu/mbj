const $ = id => document.getElementById(id);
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

function when(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function line(value) {
  const span = document.createElement('span');
  span.textContent = value;
  return span;
}

function paint(items) {
  const list = $('alert-list');
  const note = $('alert-note');
  list.replaceChildren();
  if (!items.length) {
    note.textContent = '아직 관리자 알림이 없습니다. 학습 뒤에도 수집에 실패하면 여기에 쌓입니다.';
    return;
  }
  const pending = items.filter(item => !item.done).length;
  note.textContent = pending
    ? `최근 ${items.length}건입니다. 조치가 필요한 알림 ${pending}건입니다.`
    : `최근 ${items.length}건입니다. 모두 조치완료입니다.`;
  for (const item of items) {
    const row = document.createElement('li');
    row.className = item.done ? 'log-item is-done' : 'log-item is-fail';
    const title = document.createElement('strong');
    title.textContent = item.url || '상품 주소 없음';
    const meta = document.createElement('div');
    meta.className = 'log-meta';
    meta.append(line(when(item.at)), line(item.who));
    if (item.code) meta.append(line(`입력 코드 ${item.code}`));
    if (item.done) meta.append(line(item.doneAt ? `조치완료 ${when(item.doneAt)}` : '조치완료'));
    row.append(title, meta);

    const product = item.product || {};
    const facts = document.createElement('p');
    facts.textContent = FACTS.map(([label, key]) => `${label}: ${product[key] || '없음'}`).join('\n');
    row.append(facts);

    const images = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
    const photo = document.createElement('p');
    photo.textContent = images.length ? `사진: ${images.join('\n')}` : '사진: 없음';
    row.append(photo);

    const failure = document.createElement('p');
    failure.textContent = item.failure || '실패한 내용을 남기지 못했습니다.';
    row.append(failure);
    if (!item.done) {
      const actions = document.createElement('div');
      actions.className = 'log-actions';
      const done = document.createElement('button');
      done.type = 'button';
      done.className = 'primary';
      done.textContent = '조치완료';
      done.addEventListener('click', () => markDone(item.id, done));
      actions.append(done);
      row.append(actions);
    }
    list.append(row);
  }
}

async function markDone(id, button) {
  const note = $('alert-note');
  button.disabled = true;
  note.textContent = '조치완료로 표시하고 있습니다.';
  try {
    const response = await fetch('/api/fetch-alerts/done', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (response.status === 403) {
      location.href = '/';
      return;
    }
    if (!response.ok) throw new Error(data.error || '조치완료로 표시하지 못했습니다.');
    await load();
  } catch (error) {
    button.disabled = false;
    note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
  }
}

async function load() {
  const note = $('alert-note');
  note.textContent = '알림을 확인하고 있습니다.';
  try {
    const response = await fetch('/api/fetch-alerts');
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (response.status === 403) {
      location.href = '/';
      return;
    }
    if (!response.ok) throw new Error(data.error || '알림을 불러오지 못했습니다.');
    paint(data.items || []);
  } catch (error) {
    note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
  }
}

$('reload-alerts').addEventListener('click', load);
load();
