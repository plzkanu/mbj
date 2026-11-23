// copy + 이미지 주소 → 상세 HTML. 브라우저와 CLI가 같은 결과를 쓴다.
import { FRIENDS, allShapes, shape } from './brand.mjs';

const CYC_C = ['#E2672B', '#4B3B30', '#2E6A57', '#2C3A92'];
const CYC_S = ['square', 'antler', 'triangle', 'circle'];

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const raw = s => String(s ?? '').replace(/\r\n/g, '\n').replace(/\\n/g, '\n').trim();
const txt = s => esc(raw(s));
const arr = x => Array.isArray(x) ? x : [];

function renderPlain({ d, fr, points, howto, forWhom, specs }) {
  const parts = ['文寶藏\n문보장'];
  if (raw(d.eyebrow)) parts.push(raw(d.eyebrow));
  parts.push(raw(d.headline || d.name));
  if (raw(d.subcopy)) parts.push(raw(d.subcopy));

  const nameBlock = [raw(d.brand), raw(d.name), raw(d.price)].filter(Boolean).join('\n');
  if (nameBlock) parts.push(nameBlock);
  parts.push(`${fr.tool}의 친구, ${fr.name}\n${raw(d.friend_line || fr.lore)}`);

  if (raw(d.story)) {
    parts.push([
      '숨은 이야기',
      raw(d.story_title || `${fr.tool} 이야기`),
      raw(d.story),
      raw(d.story_source || '- 문보장 문구 노트 -')
    ].join('\n\n'));
  }
  if (points.length) {
    parts.push([
      '보물 포인트',
      ...points.map((point, index) => [
        `POINT ${String(index + 1).padStart(2, '0')}`,
        raw(point.title),
        raw(point.desc)
      ].filter(Boolean).join('\n'))
    ].join('\n\n'));
  }
  if (howto.length) {
    parts.push(['이렇게 써 보세요', ...howto.map((line, index) => `${String(index + 1).padStart(2, '0')}  ${raw(line)}`)].join('\n'));
  }
  if (forWhom.length) {
    parts.push(['이런 분께 권해요', ...forWhom.map(line => raw(line))].join('\n'));
  }
  if (specs.length) {
    parts.push(['상품 정보', ...specs.map(spec => `${raw(spec.label)}\t${raw(spec.value)}`)].join('\n'));
  }
  parts.push([
    raw(d.closing || '읽고, 쓰는 것에 진심인 당신에게\n이 문구가 작은 보물이 되기를.'),
    '문구가 본격적으로 주인공이 되는 곳\n도심 속 문구 아지트, 문보장',
    '文寶藏'
  ].join('\n\n'));
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

const FONT = '<link href="https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@400;700;800&family=Noto+Sans+KR:wght@300;400;500;700&display=swap" rel="stylesheet">';

export function renderDetail({ copy = {}, images = [], css = '' }) {
  const d = { ...copy };
  const warnings = [];
  if (!FRIENDS[d.friend]) {
    warnings.push(`friend 값 "${d.friend}"을 알 수 없어 squirrel로 처리합니다.`);
    d.friend = 'squirrel';
  }
  const fr = FRIENDS[d.friend];
  const col = fr.color;
  const points = arr(d.points).filter(p => p && (p.title || p.desc)).slice(0, 4);
  const howto = arr(d.howto).filter(Boolean);
  const forWhom = arr(d.for_whom).filter(Boolean).slice(0, 3);
  const specs = arr(d.specs).filter(s => s && (s.label || s.value));
  if (!d.name) warnings.push('경고: name(상품명)이 비어 있습니다.');

  const pointImgs = images.slice(1);
  const gallery = pointImgs.slice(Math.min(pointImgs.length, points.length));

  let h = `<div class="mb-detail">
  <section class="mb-hero">
    <div class="mb-mark"><b>文寶藏</b><i>문보장</i></div>
    ${d.eyebrow ? `<div class="mb-eyebrow">${shape(fr.shape, col, 12)}<span>${txt(d.eyebrow)}</span></div>` : ''}
    <h1 class="mb-headline">${txt(d.headline || d.name)}</h1>
    ${d.subcopy ? `<p class="mb-sub">${txt(d.subcopy)}</p>` : ''}
    ${images[0] ? `<div class="mb-heroimg"><img src="${images[0]}" alt="${esc(d.name)}"></div>` : ''}
  </section>
  <section class="mb-name">
    ${d.brand ? `<div class="mb-brandname">${txt(d.brand)}</div>` : ''}
    <h2>${txt(d.name)}</h2>
    ${d.price ? `<div style="margin-top:6px;color:#6B5D52">${txt(d.price)}</div>` : ''}
  </section>
  <div class="mb-divider">${allShapes(14)}</div>
  <div class="mb-friend">
    <div class="mb-fshape">${shape(fr.shape, col, 30)}</div>
    <div><div class="mb-ftitle">${fr.tool}의 친구, ${fr.name}</div><p>${txt(d.friend_line || fr.lore)}</p></div>
  </div>`;

  if (d.story) h += `
  <section class="mb-story">
    <div class="mb-sec-title"><span class="mb-en">HIDDEN STORY</span><h3>${txt(d.story_title || fr.tool + ' 이야기')}</h3></div>
    <div class="mb-body">${txt(d.story)}</div>
    <div class="mb-src">${txt(d.story_source || '- 문보장 문구 노트 -')}</div>
  </section>`;

  if (points.length) h += `
  <section class="mb-sec"${d.story ? ' style="padding-top:110px"' : ''}>
    <div class="mb-sec-title"><span class="mb-en">TREASURE POINT</span><h3>문보장이 발견한 <em style="color:${col}">보물 포인트</em></h3></div>
    <div class="mb-points">${points.map((p, i) => `
      <div class="mb-point">
        ${pointImgs[i] ? `<div class="mb-pimg"><img src="${pointImgs[i]}" alt=""></div>` : ''}
        <div class="mb-pnum" style="color:${CYC_C[i % 4]}">${shape(CYC_S[i % 4], CYC_C[i % 4], 13)} POINT ${String(i + 1).padStart(2, '0')}</div>
        <h4>${txt(p.title)}</h4>
        <p>${txt(p.desc)}</p>
      </div>`).join('')}
    </div>
  </section>`;

  if (howto.length) h += `
  <section class="mb-sec">
    <div class="mb-sec-title"><span class="mb-en">HOW TO USE</span><h3>이렇게 써 보세요</h3></div>
    <ul class="mb-howto">${howto.map((t, i) => `<li><b style="color:${col}">${String(i + 1).padStart(2, '0')}</b><span>${txt(t)}</span></li>`).join('')}</ul>
  </section>`;

  if (forWhom.length) h += `
  <section class="mb-sec">
    <div class="mb-sec-title"><span class="mb-en">FOR YOU</span><h3>이런 분께 권해요</h3></div>
    <div class="mb-forwhom">${forWhom.map((t, i) => `<div>${shape(CYC_S[i % 4], CYC_C[i % 4], 22)}<span>${txt(t)}</span></div>`).join('')}</div>
  </section>`;

  if (gallery.length) h += `
  <section class="mb-sec">
    <div class="mb-sec-title"><span class="mb-en">DETAIL</span><h3>가까이 들여다보기</h3></div>
    <div class="mb-gallery">${gallery.map(s => `<img src="${s}" alt="">`).join('')}</div>
  </section>`;

  if (specs.length) h += `
  <section class="mb-sec">
    <div class="mb-sec-title"><span class="mb-en">INFORMATION</span><h3>상품 정보</h3></div>
    <table class="mb-spec"><tbody>${specs.map(s => `<tr><th>${txt(s.label)}</th><td>${txt(s.value)}</td></tr>`).join('')}</tbody></table>
  </section>`;

  h += `
  <section class="mb-close">
    <p class="mb-cl">${txt(d.closing || '읽고, 쓰는 것에 진심인 당신에게\n이 문구가 작은 보물이 되기를.')}</p>
    <div class="mb-tag">문구가 본격적으로 주인공이 되는 곳<br>도심 속 문구 아지트, 문보장</div>
    <div class="mb-big">文寶藏</div>
    <div class="mb-shapes">${allShapes(14)}</div>
  </section>
</div>`;

  const snippet = `<!-- 문보장 상품상세 : ${esc(d.name)} -->\n${FONT}\n<style>\n${css}</style>\n${h}\n`;
  const page = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(d.name)} | 문보장</title>
${FONT}
<style>
body{margin:0;background:#fff}
${css}</style>
</head>
<body>
${h}
</body>
</html>
`;

  const text = renderPlain({ d, fr, points, howto, forWhom, specs });

  return {
    page,
    snippet,
    text,
    warnings,
    copy: d,
    meta: {
      friend: fr,
      imageCount: images.length,
      pointCount: points.length
    }
  };
}
