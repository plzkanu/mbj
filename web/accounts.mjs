// 작업실 계정. Supabase의 mb_detail_accounts 표에 보관합니다.
// 표가 아직 없거나 Supabase 설정이 없으면 처음 계정으로만 로그인하고, 계정 관리는 막습니다.
import { FIRST_ACCOUNT, hashPassword, passwordMatches } from './auth.mjs';
import { client, isSupabaseConfigured } from './history.mjs';

const TABLE = 'mb_detail_accounts';
const ID_RULE = /^[a-z][a-z0-9_-]{2,19}$/;
const ROLES = new Set(['admin', 'member']);
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;
const NO_TABLE = '계정 표가 아직 없습니다. Supabase SQL Editor에서 supabase/migrations/002_mb_detail_accounts.sql을 실행한 뒤 다시 시도해 주세요.';

let checked = false;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function tableMissing(error) {
  return error?.code === 'PGRST205' || error?.code === '42P01';
}

function storeFail(error) {
  if (tableMissing(error)) fail(NO_TABLE, 503);
  fail('계정 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
}

function normalId(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) fail(`비밀번호는 ${PASSWORD_MIN}자 이상이어야 합니다.`);
  if (password.length > PASSWORD_MAX) fail(`비밀번호는 ${PASSWORD_MAX}자 이하여야 합니다.`);
  if (!password.trim()) fail('비밀번호를 공백만으로 만들 수 없습니다.');
}

function samePassword(password, again) {
  if (typeof password !== 'string' || typeof again !== 'string' || password !== again) {
    fail('새 비밀번호 두 칸이 서로 다릅니다.');
  }
}

async function confirmStored(id, password) {
  const saved = await findAccount(id);
  if (!passwordMatches(password, saved)) fail('비밀번호를 저장한 뒤 확인하지 못했습니다. 다시 시도해 주세요.', 500);
}

// 표가 있으면 true입니다. 표가 비어 있으면 처음 계정을 관리자로 넣습니다.
async function tableReady() {
  if (!isSupabaseConfigured()) return false;
  if (checked) return true;
  const supabase = client();
  const { data, error } = await supabase.from(TABLE).select('id').limit(1);
  if (error) {
    if (tableMissing(error)) return false;
    storeFail(error);
  }
  if (!data.length) {
    const { id, name, role, salt, hash } = FIRST_ACCOUNT;
    const inserted = await supabase.from(TABLE).insert({ id, name, role, salt, hash });
    if (inserted.error && inserted.error.code !== '23505') storeFail(inserted.error);
  }
  checked = true;
  return true;
}

async function requireTable() {
  if (!(await tableReady())) fail(NO_TABLE, 503);
  return client();
}

async function findAccount(rawId) {
  const id = normalId(rawId);
  if (!id || id.length > 40) return null;
  if (!(await tableReady())) return id === FIRST_ACCOUNT.id ? { ...FIRST_ACCOUNT } : null;
  const { data, error } = await client().from(TABLE).select('id, name, role, salt, hash').eq('id', id).maybeSingle();
  if (error) storeFail(error);
  return data;
}

async function adminCount(supabase) {
  const { count, error } = await supabase.from(TABLE).select('id', { count: 'exact', head: true }).eq('role', 'admin');
  if (error) storeFail(error);
  return count || 0;
}

// 아이디와 비밀번호가 맞으면 계정을 돌려줍니다.
export async function verifyLogin(id, password) {
  const account = await findAccount(id);
  if (!passwordMatches(password, account)) return null;
  return { id: account.id, name: account.name, role: account.role };
}

// 로그인한 계정의 정보입니다. manageable이 false면 계정 표가 없어 비밀번호 변경과 계정 관리를 쓸 수 없습니다.
export async function accountInfo(id) {
  const account = await findAccount(id);
  if (!account) return null;
  return { id: account.id, name: account.name, role: account.role, manageable: await tableReady() };
}

export async function isAdmin(id) {
  const account = await findAccount(id);
  return account?.role === 'admin';
}

export async function changeOwnPassword(id, current, next, again) {
  const supabase = await requireTable();
  const account = await findAccount(id);
  if (!account) fail('계정을 찾지 못했습니다. 다시 로그인해 주세요.', 401);
  if (!passwordMatches(current, account)) fail('지금 비밀번호가 맞지 않습니다.', 403);
  samePassword(next, again);
  checkPassword(next);
  if (next === current) fail('새 비밀번호가 지금 비밀번호와 같습니다.');
  const { error } = await supabase
    .from(TABLE)
    .update({ ...hashPassword(next), updated_at: new Date().toISOString() })
    .eq('id', account.id);
  if (error) storeFail(error);
  await confirmStored(account.id, next);
}

export async function listAccounts() {
  const supabase = await requireTable();
  const { data, error } = await supabase
    .from(TABLE)
    .select('id, name, role, created_at, updated_at')
    .order('created_at', { ascending: true });
  if (error) storeFail(error);
  return data || [];
}

export async function createAccount(body) {
  const supabase = await requireTable();
  const id = normalId(body?.id);
  if (!ID_RULE.test(id)) fail('아이디는 영문 소문자로 시작하고, 영문 소문자·숫자·-·_ 로 3~20자여야 합니다.');
  const name = String(body?.name || '').trim().slice(0, 40);
  const role = ROLES.has(body?.role) ? body.role : 'member';
  checkPassword(body?.password);
  const { error } = await supabase.from(TABLE).insert({ id, name, role, ...hashPassword(body.password) });
  if (error?.code === '23505') fail('이미 있는 아이디입니다.', 409);
  if (error) storeFail(error);
  return { id, name, role };
}

export async function resetPassword(rawId, password, again) {
  const supabase = await requireTable();
  const account = await findAccount(rawId);
  if (!account) fail('계정을 찾지 못했습니다.', 404);
  samePassword(password, again);
  checkPassword(password);
  const { error } = await supabase
    .from(TABLE)
    .update({ ...hashPassword(password), updated_at: new Date().toISOString() })
    .eq('id', account.id);
  if (error) storeFail(error);
  await confirmStored(account.id, password);
  return account.id;
}

export async function deleteAccount(rawId, actorId) {
  const supabase = await requireTable();
  const account = await findAccount(rawId);
  if (!account) fail('계정을 찾지 못했습니다.', 404);
  if (account.id === actorId) fail('지금 로그인한 계정은 지울 수 없습니다.');
  if (account.role === 'admin' && (await adminCount(supabase)) <= 1) fail('관리자 계정은 하나 이상 있어야 합니다.');
  const { error } = await supabase.from(TABLE).delete().eq('id', account.id);
  if (error) storeFail(error);
  return account.id;
}
