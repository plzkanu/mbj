// 작업실 로그인. 비밀번호는 scrypt 해시로만 보관한다.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// 계정 표가 비어 있거나 아직 없을 때 쓰는 처음 계정. 표에 계정이 생기면 표의 내용을 따른다.
export const FIRST_ACCOUNT = {
  id: 'jina',
  name: '',
  role: 'admin',
  salt: '8ec8e657bc3de2a587bf6317448ddb4b',
  hash: '0a6b8ea486aae04f9d60c59a5e76f244fbb476ea24b36abcf34622145cec2605ad547e2b55ab3e1218cb0d9ba9852c4070b85e355bae8cfa1e90ad13572ca2d3'
};

const sessions = new Map();
const failures = new Map();
const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 8;

export function hashPassword(password) {
  const salt = randomBytes(16);
  return { salt: salt.toString('hex'), hash: scryptSync(password, salt, 64).toString('hex') };
}

// 없는 계정일 때도 같은 계산을 해서, 걸리는 시간으로 아이디가 있는지 알 수 없게 한다.
export function passwordMatches(password, account) {
  const target = account || FIRST_ACCOUNT;
  if (typeof password !== 'string' || password.length === 0 || password.length > 200) return false;
  const actual = scryptSync(password, Buffer.from(target.salt, 'hex'), 64);
  const expected = Buffer.from(target.hash, 'hex');
  const same = actual.length === expected.length && timingSafeEqual(actual, expected);
  return Boolean(account) && same;
}

export function tooManyAttempts(ip) {
  const now = Date.now();
  const entry = failures.get(ip);
  if (!entry || entry.reset < now) return false;
  return entry.count >= MAX_FAILURES;
}

export function noteFailure(ip) {
  const now = Date.now();
  const entry = failures.get(ip);
  if (!entry || entry.reset < now) {
    failures.set(ip, { count: 1, reset: now + WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export function clearFailures(ip) {
  failures.delete(ip);
}

export function createSession(id) {
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { id, expires: Date.now() + SESSION_MS });
  return token;
}

export function readSession(token) {
  if (!token || !sessions.has(token)) return null;
  const session = sessions.get(token);
  if (session.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

export function destroySession(token) {
  if (token) sessions.delete(token);
}

// 비밀번호가 바뀌거나 계정이 지워지면 그 계정의 로그인을 끊는다. keepToken은 지금 쓰는 화면이라 남긴다.
export function destroySessionsFor(id, keepToken = '') {
  for (const [token, session] of sessions) {
    if (session.id === id && token !== keepToken) sessions.delete(token);
  }
}

export function sessionCookie(token) {
  if (!token) return 'mb_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax';
  return `mb_session=${token}; HttpOnly; Path=/; Max-Age=${Math.floor(SESSION_MS / 1000)}; SameSite=Lax`;
}

export function cookieValue(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const text = part.trim();
    const eq = text.indexOf('=');
    if (eq < 0) continue;
    if (text.slice(0, eq) === name) return decodeURIComponent(text.slice(eq + 1));
  }
  return '';
}

export function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress || 'local';
}
