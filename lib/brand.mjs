// 문보장 문방사우 친구. 동물 그림은 만들지 않고 이름과 표식만 쓴다.
export const C = { orange: '#E2672B', brown: '#4B3B30', green: '#2E6A57', navy: '#2C3A92' };

export const FRIENDS = {
  squirrel: {
    name: '다람쥐',
    tool: '연필',
    color: C.orange,
    shape: 'square',
    particle: '가',
    objectParticle: '을',
    lore: '옛 문방사우의 붓은 다람쥐의 털로 만들었습니다. 그 다람쥐가 오늘의 연필 곁을 지킵니다.'
  },
  deer: {
    name: '사슴',
    tool: '지우개',
    color: C.brown,
    shape: 'antler',
    particle: '이',
    objectParticle: '를',
    lore: '옛 문방사우의 먹은 사슴의 아교로 빚었습니다. 그 사슴이 오늘의 지우개 곁을 지킵니다.'
  },
  turtle: {
    name: '거북이',
    tool: '펜',
    color: C.green,
    shape: 'triangle',
    particle: '가',
    objectParticle: '을',
    lore: '옛 선비들은 벼루에 거북이 모양을 새겨 넣었습니다. 그 거북이가 오늘의 펜 곁을 지킵니다.'
  },
  swallow: {
    name: '제비',
    tool: '종이',
    color: C.navy,
    shape: 'circle',
    particle: '가',
    objectParticle: '를',
    lore: '좋은 소식을 담은 종이는 제비가 전했다고 전해집니다. 그 제비가 오늘의 종이 곁을 지킵니다.'
  }
};

export function friendById(id) {
  return FRIENDS[id] || FRIENDS.squirrel;
}

export function shape(kind, color, n = 16) {
  if (kind === 'square') return `<svg width="${n}" height="${n}" viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" fill="${color}"/></svg>`;
  if (kind === 'antler') return `<svg width="${n}" height="${n}" viewBox="0 0 16 16"><path d="M1 2 L8 8 L15 2 L15 15 L1 15 Z" fill="${color}"/></svg>`;
  if (kind === 'triangle') return `<svg width="${n}" height="${n}" viewBox="0 0 16 16"><path d="M8 1.5 L15.5 14.5 L.5 14.5 Z" fill="${color}"/></svg>`;
  return `<svg width="${n}" height="${n}" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.2" fill="${color}"/></svg>`;
}

export const allShapes = (n = 14) => Object.values(FRIENDS).map(f => shape(f.shape, f.color, n)).join('');
