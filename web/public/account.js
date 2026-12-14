import { buildSheet } from '/sheet-view.js';

const $ = id => document.getElementById(id);
const ROLE_NAME = { admin: '관리자', member: '일반' };
let me = null;
let resetTarget = '';

async function call(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.href = '/login';
    throw new Error('로그인이 필요합니다.');
  }
  if (!response.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
  return data;
}

function formatDay(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' });
}

function setBusy(form, busy) {
  for (const button of form.querySelectorAll('button')) button.disabled = busy;
}

function closeReset() {
  resetTarget = '';
  $('reset-form').hidden = true;
  $('reset-form').reset();
  $('reset-note').textContent = '';
}

function watchMatch(form, note, firstName, secondName) {
  const paint = () => {
    const first = form.elements[firstName].value;
    const second = form.elements[secondName].value;
    if (!first || !second) {
      note.textContent = '';
      return;
    }
    note.textContent = first === second ? '새 비밀번호가 서로 같습니다.' : '새 비밀번호 두 칸이 서로 다릅니다.';
  };
  form.elements[firstName].addEventListener('input', paint);
  form.elements[secondName].addEventListener('input', paint);
  return paint;
}

function rowActions(account) {
  const box = document.createElement('div');
  box.className = 'sheet-actions';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'ghost';
  reset.textContent = '비밀번호 재설정';
  reset.addEventListener('click', () => {
    resetTarget = account.id;
    $('reset-title').textContent = `「${account.id}」 비밀번호 재설정`;
    $('reset-form').hidden = false;
    $('reset-form').elements.password.focus();
  });
  box.append(reset);
  if (account.id !== me.id) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost';
    remove.textContent = '삭제';
    remove.addEventListener('click', () => removeAccount(account));
    box.append(remove);
  }
  return box;
}

async function loadAccounts(message = '') {
  const note = $('manage-note');
  try {
    const { items } = await call('/api/accounts');
    $('account-sheet').replaceChildren(buildSheet([
      { label: '아이디', size: 'mid', value: account => (account.id === me.id ? `${account.id} (나)` : account.id) },
      { label: '이름', size: 'mid', value: account => account.name },
      { label: '권한', size: 'short', value: account => ROLE_NAME[account.role] || account.role },
      { label: '만든 날', size: 'short', value: account => formatDay(account.created_at) },
      { label: '비밀번호 바꾼 날', size: 'short', value: account => formatDay(account.updated_at) },
      { label: '작업', size: 'mid', value: rowActions }
    ], items));
    note.textContent = message || `계정 ${items.length}개입니다.`;
  } catch (error) {
    note.textContent = error.message;
  }
}

async function removeAccount(account) {
  if (!window.confirm(`「${account.id}」 계정을 지울까요? 그 계정으로 저장한 작업은 지워지지 않고 남습니다.`)) return;
  try {
    await call(`/api/accounts/${encodeURIComponent(account.id)}`, 'DELETE');
    if (resetTarget === account.id) closeReset();
    await loadAccounts(`「${account.id}」 계정을 지웠습니다.`);
  } catch (error) {
    $('manage-note').textContent = error.message;
  }
}

const passwordForm = $('password-form');
watchMatch(passwordForm, $('password-note'), 'next', 'again');
passwordForm.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const note = $('password-note');
  const current = form.elements.current.value;
  const next = form.elements.next.value;
  const again = form.elements.again.value;
  if (next !== again) {
    note.textContent = '새 비밀번호 두 칸이 서로 다릅니다.';
    form.elements.again.focus();
    return;
  }
  setBusy(form, true);
  try {
    await call('/api/me/password', 'POST', { current, next, again });
    form.reset();
    note.textContent = '비밀번호를 바꿨습니다. 저장한 값과 새 비밀번호가 같은지 확인했습니다. 다른 곳에서 로그인해 둔 화면은 로그아웃됩니다.';
  } catch (error) {
    note.textContent = error.message;
  } finally {
    setBusy(form, false);
  }
});

const resetForm = $('reset-form');
watchMatch(resetForm, $('reset-note'), 'password', 'again');
resetForm.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const target = resetTarget;
  if (!target) return;
  const password = form.elements.password.value;
  const again = form.elements.again.value;
  if (password !== again) {
    $('reset-note').textContent = '새 비밀번호 두 칸이 서로 다릅니다.';
    form.elements.again.focus();
    return;
  }
  setBusy(form, true);
  try {
    await call(`/api/accounts/${encodeURIComponent(target)}/password`, 'POST', { password, again });
    closeReset();
    await loadAccounts(target === me.id
      ? '내 비밀번호를 바꿨습니다. 저장한 값과 새 비밀번호가 같은지 확인했습니다.'
      : `「${target}」의 비밀번호를 바꿨습니다. 저장한 값과 새 비밀번호가 같은지 확인했습니다. 그 계정은 다시 로그인해야 합니다.`);
  } catch (error) {
    $('reset-note').textContent = error.message;
  } finally {
    setBusy(form, false);
  }
});

$('reset-cancel').addEventListener('click', closeReset);

$('add-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const note = $('add-note');
  setBusy(form, true);
  try {
    const { account } = await call('/api/accounts', 'POST', {
      id: form.elements.id.value,
      name: form.elements.name.value,
      password: form.elements.password.value,
      role: form.elements.role.value
    });
    form.reset();
    note.textContent = '';
    await loadAccounts(`「${account.id}」 계정을 만들었습니다. 아이디와 처음 비밀번호를 사용자에게 전해 주세요.`);
  } catch (error) {
    note.textContent = error.message;
  } finally {
    setBusy(form, false);
  }
});

async function boot() {
  try {
    me = (await call('/api/me')).account;
  } catch (error) {
    $('me-note').textContent = error.message;
    return;
  }
  const who = me.name ? `${me.id} (${me.name})` : me.id;
  if (!me.manageable) {
    $('me-note').textContent = `${who} 계정으로 로그인했습니다. 계정 표가 아직 없어 비밀번호 변경과 계정 관리를 쓸 수 없습니다. Supabase SQL Editor에서 supabase/migrations/002_mb_detail_accounts.sql을 실행한 뒤 이 화면을 새로 고쳐 주세요.`;
    setBusy($('password-form'), true);
    $('share-with').hidden = true;
    return;
  }
  $('me-note').textContent = `${who} 계정으로 로그인했습니다. 권한은 ${ROLE_NAME[me.role] || me.role}입니다.`;
  if (me.role === 'admin') {
    $('manage').hidden = false;
    await loadAccounts();
  }
  await loadShare();
}

async function loadShare() {
  const [colleagues, share] = await Promise.all([call('/api/colleagues'), call('/api/me/share')]);
  const fields = $('share-fields');
  fields.replaceChildren();
  const others = (colleagues.items || []).filter(person => person.id !== me.id);
  const viewers = new Set(share.viewers || []);
  if (!others.length) {
    $('share-note').textContent = '함께 볼 다른 계정이 없습니다.';
    $('share-form').querySelector('button[type="submit"]').disabled = true;
    return;
  }
  for (const person of others) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = person.id;
    input.checked = viewers.has(person.id);
    const who = document.createElement('span');
    who.className = 'share-person';
    const name = document.createElement('strong');
    name.textContent = person.name || person.id;
    who.append(name);
    if (person.name) {
      const id = document.createElement('small');
      id.textContent = person.id;
      who.append(id);
    }
    input.addEventListener('change', () => label.classList.toggle('is-on', input.checked));
    if (input.checked) label.classList.add('is-on');
    label.append(input, who);
    fields.append(label);
  }
}

$('share-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const note = $('share-note');
  setBusy(form, true);
  try {
    const ids = [...$('share-fields').querySelectorAll('input:checked')].map(input => input.value);
    const result = await call('/api/me/share', 'POST', { ids });
    note.textContent = result.viewers.length
      ? `고른 ${result.viewers.length}명이 내 작업을 모두 볼 수 있습니다.`
      : '지금은 내 작업을 나만 봅니다.';
  } catch (error) {
    note.textContent = error.message;
  } finally {
    setBusy(form, false);
  }
});

boot();
