// 사이트마다 어디를 제품명, 상품코드로 읽을지 적어 두는 규칙입니다. sites/<도메인>.json 한 파일이 한 사이트입니다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'sites');

export function siteProfile(pageUrl) {
  let host = '';
  try { host = new URL(pageUrl).hostname.replace(/^www\./, '').toLowerCase(); }
  catch { return null; }
  const file = path.join(DIR, `${host}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const profile = JSON.parse(fs.readFileSync(file, 'utf8'));
    return profile && typeof profile === 'object' ? profile : null;
  } catch {
    return null;
  }
}
