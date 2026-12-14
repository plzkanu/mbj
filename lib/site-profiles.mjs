// 사이트마다 어디를 제품명, 상품코드, 사이즈로 읽을지 적어 두는 규칙입니다.
// sites/<도메인>.json 은 기본 규칙이고, 작업실에서 배운 규칙은 그 위에 덮어씁니다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'sites');
const HOST = /^(?=.{1,200}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const memory = new Map();
let ready = false;

export function hostOf(pageUrl) {
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./, '').toLowerCase();
    return HOST.test(host) ? host : '';
  } catch {
    return '';
  }
}

function readProfileFile(host) {
  const file = path.join(DIR, `${host}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const profile = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!profile || typeof profile !== 'object') return null;
    return { ...profile, host: profile.host || host };
  } catch {
    return null;
  }
}

export function fileProfiles() {
  if (!fs.existsSync(DIR)) return [];
  const profiles = [];
  for (const name of fs.readdirSync(DIR)) {
    if (!name.endsWith('.json')) continue;
    const profile = readProfileFile(name.slice(0, -5));
    if (profile?.host) profiles.push(profile);
  }
  return profiles;
}

export function rememberProfiles(list) {
  memory.clear();
  for (const profile of list) {
    if (profile?.host) memory.set(profile.host, profile);
  }
  ready = true;
}

export function learnedProfiles() {
  return [...memory.values()].sort((a, b) => a.host.localeCompare(b.host));
}

export function siteProfile(pageUrl) {
  const host = hostOf(pageUrl);
  if (!host) return null;
  if (memory.has(host)) return memory.get(host);
  if (ready) return null;
  return readProfileFile(host);
}

export function removeProfileFile(host) {
  const file = path.join(DIR, `${host}.json`);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
