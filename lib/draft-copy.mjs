// 입력한 사실만으로 문보장 톤의 copy.json 초안을 만든다. 연도·인물·사양은 지어내지 않는다.
import { FRIENDS, friendById } from './brand.mjs';

const TONE = { emotion: 'emotion', plain: 'plain', info: 'info', '감성': 'emotion', '담백': 'plain', '정보': 'info' };
const LENGTH = { short: 'short', medium: 'medium', long: 'long', '짧게': 'short', '보통': 'medium', '길게': 'long' };

const KEYWORDS = [
  ['turtle', ['만년필', '볼펜', '잉크', '마커', '펜촉', '샤프펜', '사인펜', '펜']],
  ['squirrel', ['색연필', '연필깎이', '연필깎', '펜슬', '샤프', '브러시펜', '브러시', '연필']],
  ['deer', ['수정테이프', '수정액', '지우개', '스탬프', '도장']],
  ['swallow', ['다이어리', '편지지', '메모지', '엽서', '노트', '봉투', '카드', '종이']]
];

const TITLE_RULES = [
  [/향/, '머무는 향'],
  [/삼나무|원목|우드/, '나무의 몸통'],
  [/육각/, '안정된 육각'],
  [/무광|미끄럽/, '손에 붙는 감촉'],
  [/선물|크라프트|상자/, '건네기 좋은 포장'],
  [/HB|심|경도/, '부드러운 심'],
  [/잉크/, '잉크의 결'],
  [/펜촉|촉/, '펜촉의 감각'],
  [/표지/, '표지의 인상'],
  [/내지|종이|노트/, '종이의 결'],
  [/크기|사이즈|판형/, '손에 맞는 크기'],
  [/색상|컬러|색깔/, '고른 색']
];

const TAILS = {
  emotion: [
    '쓰는 손에 조용히 남습니다.',
    '하루의 기록 곁에 두기 좋습니다.',
    '글의 속도가 조금 달라집니다.',
    '손끝으로 먼저 알게 되는 차이입니다.'
  ],
  plain: [
    '이 정도로 충분합니다.',
    '쓰는 순간에 드러납니다.',
    '거창하지 않은 특징입니다.',
    '손에 쥐면 알 수 있습니다.'
  ],
  info: [
    '소개에 적힌 특징입니다.',
    '쓸 때 눈에 띄는 점입니다.',
    '함께 적어 둔 상품 정보와 같습니다.',
    '사용 전에 알아 두면 좋은 점입니다.'
  ]
};

const HOWTO = {
  squirrel: [
    '종이를 평평히 두고 몸통의 각에 맞춰 가볍게 쥐어 보세요.',
    '힘을 많이 주지 않으면 심이 종이 위를 부드럽게 지나갑니다.',
    '한 줄을 적고 잠시 멈추면, 글의 속도가 손에 남습니다.'
  ],
  deer: [
    '지울 자리에만 가볍게 대 보세요.',
    '한 번에 세게 문지르기보다 여러 번 나눠 지우면 종이가 덜 상합니다.',
    '지운 뒤에는 가루를 털고 다시 한 줄을 얹어 보세요.'
  ],
  turtle: [
    '처음 한 획은 힘을 빼고 천천히 내려 보세요.',
    '글씨가 마르기 전에 손을 얹지 않으면 선이 깨끗이 남습니다.',
    '짧은 문장으로 촉의 감을 먼저 익혀 보세요.'
  ],
  swallow: [
    '첫 장에는 날짜나 한 문장만 적어도 좋습니다.',
    '여백을 조금 남기면 나중에 다시 읽어 보기 좋습니다.',
    '한 권을 끝까지 쓰기보다, 오늘 한 면을 채우는 쪽을 권합니다.'
  ]
};

const AUDIENCE = {
  squirrel: ['손으로 글을 적는 시간을 아끼는 분', '필기구의 촉감과 향을 살피는 분', '책상 위를 단정히 쓰고 싶은 분'],
  deer: ['쓴 글을 고쳐 가며 다듬는 분', '종이 위를 깨끗이 유지하고 싶은 분', '기록 중에 수정이 잦은 분'],
  turtle: ['손글씨를 천천히 들이는 분', '편지나 노트를 펜으로 적는 분', '필기구 하나를 오래 쓰는 분'],
  swallow: ['하루를 짧게라도 기록하는 분', '편지와 메모를 종이로 남기는 분', '여백이 있는 노트를 좋아하는 분']
};

const CLOSING = {
  emotion: '읽고, 쓰는 것에 진심인 당신에게\n이 문구가 작은 보물이 되기를.',
  plain: '쓰는 순간에\n다시 꺼내 보게 되는 문구이기를.',
  info: '필요한 자리에 두고\n오래 사용해 보세요.'
};

const REFLECT = {
  emotion: '손에 쥐는 동안, 쓰는 일의 감각이 조용히 돌아옵니다.',
  plain: '필요한 순간에 꺼내 쓰면 됩니다.',
  info: '쓰임은 단정한 기록에 있습니다.'
};

const SKIP_SPEC = /가격|브랜드|상품명|제조사|원산지|A\/S|AS|배송/;

export function detectFriend(text) {
  const pool = [];
  for (const [id, words] of KEYWORDS) {
    for (const word of words) pool.push({ id, word });
  }
  pool.sort((a, b) => b.word.length - a.word.length);
  for (const { id, word } of pool) {
    if (String(text || '').includes(word)) return id;
  }
  return 'squirrel';
}

export function splitSentences(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap(line => line.split(/(?<=(?:습니다|입니다|니다|다|요|죠|까|\.))\s+/))
    .map(s => s.trim())
    .filter(s => s.length >= 6);
}

function toneOf(value) {
  return TONE[value] || 'emotion';
}

function lengthOf(value) {
  return LENGTH[value] || 'medium';
}

function ensureEnd(sentence) {
  const t = String(sentence || '').trim();
  if (!t) return '';
  if (/[.!?…]$/.test(t) || /[다요죠까]$/.test(t)) return t;
  return `${t}.`;
}

function pointTitle(sentence) {
  for (const [re, title] of TITLE_RULES) {
    if (re.test(sentence)) return title;
  }
  const cut = sentence.split(/[.,]/)[0].replace(/(입니다|합니다|습니다)/g, '').trim();
  if (!cut) return '살필 점';
  return cut.length > 16 ? `${cut.slice(0, 15)}…` : cut;
}

function headline(tone, friendId, text, name) {
  if (tone === 'info' && /삼나무/.test(text) && /HB|심/.test(text)) return '삼나무 몸통과\n부드러운 HB 심';
  const table = [
    { re: /향|삼나무|원목|우드/, emotion: ['나무 향이 머무는', '사각거림'], plain: ['나무 향이 있는', '각진 몸통'], info: ['나무 향과', '각진 몸통'] },
    { re: /잉크|만년필|펜촉/, emotion: ['천천히 내려앉는', '잉크의 결'], plain: ['한 획에 머무는', '글씨'], info: ['또박또박 남는', '글의 선'] },
    { re: /지우개|수정액|수정테이프/, emotion: ['지운 자리에도', '다시 글을 얹는 일'], plain: ['한번 더 쓰는', '하얀 여백'], info: ['흔적을 덜어 내는', '하얀 자리'] },
    { re: /다이어리|편지지|엽서|노트|종이/, emotion: ['비어 있던 종이 위에', '하루가 머무는 일'], plain: ['오늘의 문장이', '깃드는 자리'], info: ['기록을 남기는', '빈 페이지'] }
  ];
  const defaults = {
    squirrel: { emotion: ['사각거리는 소리로', '하루를 적는 일'], plain: ['오늘을 적는', '단정한 도구'], info: ['손에 쥐고 적는', '필기구'] },
    deer: { emotion: ['지운 자리에도', '다시 글을 얹는 일'], plain: ['한번 더 쓰는', '하얀 여백'], info: ['흔적을 정리하는', '수정 도구'] },
    turtle: { emotion: ['천천히 내려앉는', '선의 결'], plain: ['또박또박 적는', '하나의 펜'], info: ['글씨를 남기는', '필기구'] },
    swallow: { emotion: ['비어 있던 종이 위에', '하루가 머무는 일'], plain: ['오늘의 문장이', '깃드는 자리'], info: ['기록을 남기는', '빈 페이지'] }
  };
  const hit = table.find(row => row.re.test(text));
  let lines = (hit ? hit[tone] : defaults[friendId][tone]).join('\n');
  const compactName = String(name || '').replace(/\s/g, '');
  if (compactName && lines.replace(/\s/g, '').includes(compactName)) {
    lines = defaults[friendId][tone].join('\n');
  }
  return lines;
}

function buildHowto(friendId, text, length) {
  const items = [...HOWTO[friendId]];
  if (/필사|옮겨 적|베끼/.test(text)) {
    items[0] = '짧은 문장부터 옮겨 적으며, 손의 속도를 맞춰 보세요.';
  }
  if (/상자|케이스|파우치/.test(text)) {
    const box = '쓰지 않을 때는 함께 온 상자에 담아 두셔도 좋습니다.';
    if (length === 'long') items.push(box);
    else items[2] = box;
  }
  return items.slice(0, length === 'long' ? 4 : 3);
}

function buildAudience(friendId, text) {
  const out = [];
  if (/필사|옮겨 적/.test(text)) out.push('문장을 옮겨 적으며 하루를 보내는 분');
  if (/선물/.test(text)) out.push('작은 문구를 선물하고 싶은 분');
  for (const item of AUDIENCE[friendId]) {
    if (out.length >= 3) break;
    if (!out.includes(item)) out.push(item);
  }
  return out.slice(0, 3);
}

function topicParticle(word) {
  const last = [...String(word || '').trim()].pop() || '';
  const code = last.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return '은';
  return (code - 0xac00) % 28 === 0 ? '는' : '은';
}

function specPoints(specs, need, usedTitles) {
  const out = [];
  for (const spec of specs) {
    if (out.length >= need) break;
    const label = String(spec.label || '').trim();
    const value = String(spec.value || '').trim();
    if (!label || !value || SKIP_SPEC.test(label)) continue;
    const titled = pointTitle(`${label} ${value}`);
    const title = titled === '살필 점' ? label : titled;
    if (usedTitles.has(title)) continue;
    usedTitles.add(title);
    out.push({ title, desc: `${label}${topicParticle(label)} ${value}입니다.` });
  }
  return out;
}

export function draftCopy(input = {}) {
  const tone = toneOf(input.tone);
  const length = lengthOf(input.length);
  const name = String(input.name || '').trim();
  const intro = String(input.intro || '').trim();
  const extra = String(input.extra || '').trim();
  const blob = `${name}\n${intro}\n${extra}`;
  const friendId = !input.friend || input.friend === 'auto'
    ? detectFriend(blob)
    : (FRIENDS[input.friend] ? input.friend : detectFriend(blob));
  const friend = friendById(friendId);
  const sentences = splitSentences(intro);
  const specs = (Array.isArray(input.specs) ? input.specs : [])
    .map(s => ({ label: String(s?.label || '').trim(), value: String(s?.value || '').trim() }))
    .filter(s => s.label || s.value);

  const subCount = length === 'long' && sentences.length > 1 ? 2 : (sentences.length ? 1 : 0);
  const subcopy = sentences.length
    ? sentences.slice(0, tone === 'plain' ? 1 : subCount).join(' ')
    : `${friend.tool}${friend.objectParticle} 손에 쥐는 순간을 위해 골랐습니다.`;

  const maxPoints = length === 'short' ? 2 : length === 'long' ? 4 : 3;
  let pointSents = sentences.slice(subCount);
  if (pointSents.length < (length === 'short' ? 1 : 2)) pointSents = sentences.slice();
  pointSents = pointSents.slice(0, maxPoints);

  const points = pointSents.map((sentence, i) => {
    let desc = ensureEnd(sentence);
    if (length !== 'short') desc = `${desc} ${TAILS[tone][i % TAILS[tone].length]}`;
    return { title: pointTitle(sentence), desc };
  });
  if (points.length < maxPoints) {
    points.push(...specPoints(specs, maxPoints - points.length, new Set(points.map(point => point.title))));
  }

  const factCount = length === 'short' ? 1 : length === 'long' ? 4 : 2;
  const facts = sentences.slice(0, factCount);
  const storyParts = [friend.lore];
  if (facts.length) storyParts.push(facts.join(' '));
  if (length !== 'short') storyParts.push(`${friend.tool}${friend.objectParticle} 쥐고 쓰는 일입니다. ${REFLECT[tone]}`);
  else if (!facts.length) storyParts.push(REFLECT[tone]);

  return {
    name,
    brand: String(input.brand || '').trim(),
    price: String(input.price || '').trim(),
    friend: friendId,
    eyebrow: `${friend.tool}의 벗, ${friend.name}${friend.particle} 고른 보물`,
    headline: headline(tone, friendId, blob, name),
    subcopy,
    friend_line: friend.lore,
    story_title: `${friend.tool} 이야기`,
    story: storyParts.join('\n\n'),
    story_source: '- 문보장 문구 노트 -',
    points: points.slice(0, 4),
    howto: buildHowto(friendId, blob, length),
    for_whom: buildAudience(friendId, blob),
    specs,
    closing: CLOSING[tone]
  };
}
