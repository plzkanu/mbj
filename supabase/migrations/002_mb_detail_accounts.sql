-- 문보장 상품상세 작업실 계정
-- Supabase SQL Editor에서 실행합니다. 비밀번호는 scrypt 해시로만 저장하고, 앱 서버만 Service Role로 읽습니다.
-- 표가 비어 있으면 앱이 처음 쓰던 계정을 관리자로 넣습니다.

CREATE TABLE IF NOT EXISTS mb_detail_accounts (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL DEFAULT '',
  role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  salt       TEXT NOT NULL,
  hash       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE mb_detail_accounts ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
