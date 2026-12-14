// 카드로 볼지 표로 볼지 고르는 탭과, 엑셀처럼 보이는 표를 만듭니다. 고른 보기는 이 브라우저에 기억합니다.
const VIEW_KEY = 'mb-view';

function rememberedView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'card';
  } catch {
    return 'card';
  }
}

// tabs 안의 [data-view] 버튼을 탭으로 쓰고, 보기가 정해질 때마다 onChange를 부릅니다.
export function setupViewTabs(tabs, onChange) {
  const buttons = [...tabs.querySelectorAll('[data-view]')];
  const show = view => {
    for (const button of buttons) {
      const on = button.dataset.view === view;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-selected', String(on));
    }
    document.querySelector('main').classList.toggle('view-table', view === 'table');
    onChange(view);
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      try {
        localStorage.setItem(VIEW_KEY, button.dataset.view);
      } catch {
        // 저장이 막힌 브라우저에서는 이번 화면에서만 바꿉니다.
      }
      show(button.dataset.view);
    });
  }
  show(rememberedView());
}

// 상품 페이지 주소입니다. 누르면 그 사이트가 새 창으로 열립니다.
export function externalLink(url) {
  if (!url) return '';
  const link = document.createElement('a');
  link.className = 'page-link';
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = url;
  return link;
}

// 사진을 누르면 저장된 이름으로 내려받는 작은 그림을 만듭니다.
export function photoLink(image) {
  const link = document.createElement('a');
  link.href = image.src;
  link.download = image.name;
  link.title = `${image.name} 내려받기`;
  const thumb = document.createElement('img');
  thumb.src = image.src;
  thumb.alt = image.name;
  link.append(thumb);
  return link;
}

// columns: { label, size, value(row) }. value는 글이나 화면 요소를 돌려줍니다.
export function buildSheet(columns, rows, rowClass) {
  const table = document.createElement('table');
  table.className = 'sheet';
  const head = table.createTHead().insertRow();
  for (const column of columns) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    if (column.header instanceof Node) cell.append(column.header);
    else cell.textContent = column.label;
    head.append(cell);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    if (rowClass) line.className = rowClass(row) || '';
    for (const column of columns) {
      const box = document.createElement('div');
      box.className = `sheet-cell is-${column.size || 'mid'}`;
      const value = column.value(row);
      if (value instanceof Node) box.append(value);
      else box.textContent = value || '';
      line.insertCell().append(box);
    }
  }
  return table;
}
