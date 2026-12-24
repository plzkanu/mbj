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

function fitArea(area) {
  if (!area) return;
  area.style.height = 'auto';
  const min = area.id === 'style-example' ? 240 : 160;
  area.style.height = `${Math.max(area.scrollHeight, min)}px`;
}

export function bindStyleForm() {
  const form = document.getElementById('style-form');
  if (!form) return;
  const voice = document.getElementById('style-voice');
  const example = document.getElementById('style-example');
  const preset = document.getElementById('style-preset');
  const name = document.getElementById('style-name');
  const note = document.getElementById('style-note');
  const button = form.querySelector('button[type="submit"]');
  const loadButton = document.getElementById('style-load');
  const newButton = document.getElementById('style-new');
  const deleteButton = document.getElementById('style-delete');
  let presets = [];
  let activeId = '';

  function savedText(data) {
    const base = data.voice || data.example
      ? '저장한 말투로 상품을 가져오고, 다시 쓰기를 할 수 있습니다.'
      : '아직 저장한 말투가 없어 기본 문보장 말투로 다듬습니다.';
    return data.keyReady === false ? `${base} AI 글쓰기 키가 없으면 번역만 됩니다.` : base;
  }

  function fill(data) {
    presets = Array.isArray(data.presets) ? data.presets : [];
    activeId = data.activeId || '';
    voice.value = data.voice || '';
    example.value = data.example || '';
    preset.replaceChildren();
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = presets.length ? '스타일을 고르세요' : '저장한 스타일 없음';
    preset.append(empty);
    for (const item of presets) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.name;
      preset.append(option);
    }
    preset.value = activeId;
    const current = presets.find(item => item.id === activeId);
    name.value = current?.name || '';
    fitArea(voice);
    fitArea(example);
  }

  async function readJson(response) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      location.href = '/login';
      return null;
    }
    if (!response.ok) throw new Error(data.error || '글 스타일을 처리하지 못했습니다.');
    return data;
  }

  async function load() {
    note.textContent = '글 스타일을 확인하고 있습니다.';
    try {
      const data = await readJson(await fetch('/api/style'));
      if (!data) return;
      fill(data);
      const health = await fetch('/api/health').then(res => res.json()).catch(() => ({}));
      note.textContent = savedText({ ...data, keyReady: health.style });
    } catch (error) {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    }
  }

  async function choose(id, message) {
    if (!id) {
      note.textContent = '불러올 스타일을 골라 주세요.';
      return;
    }
    note.textContent = message;
    const data = await readJson(await fetch('/api/style/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    }));
    if (!data) return;
    fill(data);
    const health = await fetch('/api/health').then(res => res.json()).catch(() => ({}));
    const current = presets.find(item => item.id === data.activeId);
    note.textContent = `${current?.name || '저장한 스타일'}을 불러와 지금 쓰는 스타일로 골랐습니다. ${savedText({ ...data, keyReady: health.style })}`;
  }

  voice.addEventListener('input', () => fitArea(voice));
  example.addEventListener('input', () => fitArea(example));

  preset.addEventListener('change', () => {
    if (preset.value) choose(preset.value, '고른 스타일을 불러오고 있습니다.').catch(error => {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    });
  });

  loadButton.addEventListener('click', () => {
    choose(preset.value || activeId, '고른 스타일을 불러오고 있습니다.').catch(error => {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    });
  });

  newButton.addEventListener('click', async () => {
    newButton.disabled = true;
    note.textContent = '새 스타일로 저장하고 있습니다.';
    try {
      const data = await readJson(await fetch('/api/style/preset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: voice.value, example: example.value })
      }));
      if (!data) return;
      fill(data);
      const health = await fetch('/api/health').then(res => res.json()).catch(() => ({}));
      const current = presets.find(item => item.id === data.activeId);
      note.textContent = `${current?.name || '새 스타일'}로 저장했습니다. ${savedText({ ...data, keyReady: health.style })}`;
    } catch (error) {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    } finally {
      newButton.disabled = false;
    }
  });

  deleteButton.addEventListener('click', async () => {
    const id = preset.value || activeId;
    if (!id) {
      note.textContent = '지울 스타일을 골라 주세요.';
      return;
    }
    deleteButton.disabled = true;
    note.textContent = '고른 스타일을 지우고 있습니다.';
    try {
      const data = await readJson(await fetch(`/api/style/preset?id=${encodeURIComponent(id)}`, { method: 'DELETE' }));
      if (!data) return;
      fill(data);
      const health = await fetch('/api/health').then(res => res.json()).catch(() => ({}));
      note.textContent = `고른 스타일을 지웠습니다. ${savedText({ ...data, keyReady: health.style })}`;
    } catch (error) {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    } finally {
      deleteButton.disabled = false;
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    note.textContent = '글 스타일을 저장하고 있습니다.';
    try {
      const data = await readJson(await fetch('/api/style', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voice: voice.value,
          example: example.value,
          presetId: preset.value || activeId,
          name: name.value
        })
      }));
      if (!data) return;
      fill(data);
      const health = await fetch('/api/health').then(res => res.json()).catch(() => ({}));
      const current = presets.find(item => item.id === data.activeId);
      note.textContent = `${current?.name || '글 스타일'}을 저장했습니다. ${savedText({ ...data, keyReady: health.style })}`;
    } catch (error) {
      note.textContent = error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error.message;
    } finally {
      button.disabled = false;
    }
  });

  load();
}
