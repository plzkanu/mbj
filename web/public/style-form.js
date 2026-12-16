// 상품 찾아오기와 내 작업 찾기에서 같은 글 스타일을 고칩니다.

export async function restyleFields(fields) {
  let response;
  try {
    response = await fetch('/api/style/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields)
    });
  } catch {
    throw new Error('서버에 연결하지 못했습니다. 잠시 뒤 다시 써 주세요.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    return null;
  }
  if (!response.ok) throw new Error(data.error || '글 스타일로 다시 쓰지 못했습니다.');
  return data;
}

export function bindStyleForm() {
  const form = document.getElementById('style-form');
  if (!form) return;
  const voice = document.getElementById('style-voice');
  const example = document.getElementById('style-example');
  const note = document.getElementById('style-note');
  const button = form.querySelector('button[type="submit"]');

  function savedText(data) {
    const base = data.voice || data.example
      ? '저장한 말투로 상품을 가져오고, 다시 쓰기를 할 수 있습니다.'
      : '아직 저장한 말투가 없어 기본 문보장 말투로 다듬습니다.';
    return data.keyReady === false ? `${base} AI 글쓰기 키가 없으면 번역만 됩니다.` : base;
  }

  async function load() {
    note.textContent = '글 스타일을 확인하고 있습니다.';
    try {
      const response = await fetch('/api/style');
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        location.href = '/login';
        return;
      }
      if (!response.ok) throw new Error(data.error || '글 스타일을 불러오지 못했습니다.');
      voice.value = data.voice || '';
      example.value = data.example || '';
      const health = await fetch('/api/health').then(res => res.json()).catch(() => ({}));
      note.textContent = savedText({ ...data, keyReady: health.style });
    } catch (error) {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    note.textContent = '글 스타일을 저장하고 있습니다.';
    try {
      const response = await fetch('/api/style', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: voice.value, example: example.value })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        location.href = '/login';
        return;
      }
      if (!response.ok) throw new Error(data.error || '글 스타일을 저장하지 못했습니다.');
      voice.value = data.voice || '';
      example.value = data.example || '';
      const health = await fetch('/api/health').then(res => res.json()).catch(() => ({}));
      note.textContent = `글 스타일을 저장했습니다. ${savedText({ ...data, keyReady: health.style })}`;
    } catch (error) {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    } finally {
      button.disabled = false;
    }
  });

  load();
}
