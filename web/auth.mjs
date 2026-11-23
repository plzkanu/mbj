// 작업실 로그인. 비밀번호는 scrypt 해시로만 보관한다.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const ACCOUNT = {
  id: 'jina',
  salt: 'c736aa87736d861c7e0a4561b92b2e3c',
  hash: '6da6c157d1d227325abfc8cb0737036756ef59ae3293f792d12766de8f0a38cc724539b1a613f6ba666f4d456d7a7a43030addee832e46ccf9d66aab0370e44b'
};

const sessions = new Map();
const failures = new Map();
const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 8;

function passwordMatches(password) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 200) return false;
  const actual = scryptSync(password, Buffer.from(ACCOUNT.salt, 'hex'), 64);
  const expected = Buffer.from(ACCOUNT.hash, 'hex');
  return timingSafeEqual(actual, expected);
}

export function credentialsMatch(id, password) {
  const passwordOk = passwordMatches(password);
  const idOk = typeof id === 'string' && id === ACCOUNT.id;
  return idOk && passwordOk;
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
