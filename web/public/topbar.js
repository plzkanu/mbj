// 작업실, 내 작업, 계정 화면의 상단 메뉴입니다. 로그아웃과 로그인 계정을 같은 자리에 둡니다.
// 휴대폰에서는 상품 작성 보기와 계정만 엽니다.

const user = document.getElementById('top-user');
const logout = document.getElementById('logout');
const phone = window.matchMedia('(max-width: 760px)');
const phoneAway = new Set(['/', '/index.html', '/history', '/sites']);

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
    if (account.role === 'admin') {
      for (const id of ['nav-works', 'nav-sites', 'nav-logs', 'nav-alerts']) {
        const link = document.getElementById(id);
        if (link) link.hidden = false;
      }
    }
    if (phone.matches && phoneAway.has(location.pathname)) {
      location.replace(account.role === 'admin' ? '/works' : '/account');
    }
  } catch {
    user.textContent = '';
  }
}

showUser();
