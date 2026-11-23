const $ = id => document.getElementById(id);

function formatWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function paint(items, query) {
  const list = $('find-list');
  list.replaceChildren();
  const note = $('find-note');
  if (!items.length) {
    note.textContent = query
      ? `「${query}」에 맞는 작업이 없습니다.`
      : '아직 저장된 작성이 없습니다. 작업실에서 저장한 뒤 여기서 찾으세요.';
    return;
  }
  note.textContent = query
    ? `「${query}」에 맞는 작업 ${items.length}건입니다. 항목을 누르면 작업실에서 다시 엽니다.`
    : `최근 작업 ${items.length}건입니다. 항목을 누르면 작업실에서 다시 엽니다.`;
  for (const item of items) {
    const row = document.createElement('li');
    row.className = 'find-item';
    const link = document.createElement('a');
    link.href = `/?draft=${encodeURIComponent(item.id)}`;
    const title = document.createElement('strong');
    title.textContent = item.title || '이름 없는 상품';
    const detail = document.createElement('span');
    detail.textContent = [item.brand, item.headline].filter(Boolean).join(' · ');
    const when = document.createElement('small');
    when.textContent = formatWhen(item.updated_at);
    link.append(title, detail, when);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost';
    remove.textContent = '삭제';
    remove.addEventListener('click', () => removeDraft(item));
    row.append(link, remove);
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
    return;
  }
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

$('logout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  location.href = '/login';
});
$('find').addEventListener('submit', event => {
  event.preventDefault();
  search($('find-query').value.trim());
});

search('');
