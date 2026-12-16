const $ = id => document.getElementById(id);

function when(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function line(label, value) {
  const span = document.createElement('span');
  span.textContent = value ? `${label} ${value}` : label;
  return span;
}

function paint(items) {
  const list = $('log-list');
  const note = $('log-note');
  list.replaceChildren();
  if (!items.length) {
    note.textContent = '아직 엑셀 기록이 없습니다. 앞으로 받기와 실패가 여기에 쌓입니다.';
    return;
  }
  const failed = items.filter(item => item.status === '실패').length;
  note.textContent = `최근 ${items.length}건입니다. 실패 ${failed}건입니다.`;
  for (const item of items) {
    const row = document.createElement('li');
    row.className = 'log-item';
    if (item.status === '실패') row.classList.add('is-fail');
    const problem = item.status === '실패' ? String(item.error || '원인을 남기지 못했습니다.').split('\n') : [];
    const title = document.createElement('strong');
    title.textContent = problem.length ? problem[0] : (item.status || '기록');
    const meta = document.createElement('div');
    meta.className = 'log-meta';
    meta.append(line('', when(item.at)), line('', item.who), line('', item.place));
    const bits = [item.scope, item.images ? '사진 포함' : '사진 없음', item.stage].filter(Boolean);
    if (item.page) bits.push(`${item.page}페이지`);
    if (item.done) bits.push('완료만');
    if (item.owner) bits.push(item.owner);
    if (item.query) bits.push(`「${item.query}」`);
    meta.append(line('', bits.join(' · ')));
    if (item.status !== '실패') {
      const seconds = item.ms ? `${Math.max(1, Math.round(item.ms / 1000))}초` : '';
      meta.append(line('', [`${item.count}건`, item.images ? `사진 ${item.photos}장` : '', item.missed ? `빠짐 ${item.missed}장` : '', seconds].filter(Boolean).join(' · ')));
    }
    row.append(title, meta);
    const detail = problem.length > 1 ? problem.slice(1).join('\n') : (item.status === '실패' ? '' : item.error);
    if (detail) {
      const error = document.createElement('p');
      error.textContent = detail;
      row.append(error);
    }
    list.append(row);
  }
}

async function load() {
  const note = $('log-note');
  note.textContent = '기록을 확인하고 있습니다.';
  try {
    const response = await fetch('/api/excel-logs');
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      location.href = '/login';
      return;
    }
    if (response.status === 403) {
      location.href = '/';
      return;
    }
    if (!response.ok) throw new Error(data.error || '기록을 불러오지 못했습니다.');
    paint(data.items || []);
  } catch (error) {
    note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
  }
}

$('reload-logs').addEventListener('click', load);
load();
