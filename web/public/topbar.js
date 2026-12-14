// 작업실, 내 작업, 계정 화면의 상단 메뉴입니다. 로그아웃과 로그인 계정을 같은 자리에 둡니다.

const user = document.getElementById('top-user');
const logout = document.getElementById('logout');

if (logout) {
  logout.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.href = '/login';
  });
}

async function showUser() {
  if (!user) return;
  try {
    const response = await fetch('/api/me');
    const data = await response.json().catch(() => ({}));
    const account = data.account;
    if (!response.ok || !account?.id) {
      user.textContent = '';
      return;
    }
    const label = account.name ? `${account.id} (${account.name})` : account.id;
    user.textContent = label;
    user.title = `${label} 로그인 중`;
    const works = document.getElementById('nav-works');
    if (works && account.role === 'admin') works.hidden = false;
  } catch {
    user.textContent = '';
  }
}

showUser();
