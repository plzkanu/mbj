-- 문보장 상품상세 작성 이력
-- Supabase SQL Editor에서 이 파일 전체를 실행합니다.
-- 이미 적용된 항목은 IF NOT EXISTS / ON CONFLICT 로 건너뜁니다.
-- Service Role은 RLS를 우회하고, 앱 서버가 user_id로 범위를 제한합니다.

CREATE TABLE IF NOT EXISTS mb_detail_drafts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  input      JSONB NOT NULL DEFAULT '{}'::jsonb,
  copy       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mb_detail_drafts_user_updated
  ON mb_detail_drafts (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS mb_detail_images (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id     UUID NOT NULL REFERENCES mb_detail_drafts(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL,
  file_name    TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type    TEXT,
  sort_order   INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mb_detail_images_draft
  ON mb_detail_images (draft_id, sort_order);

ALTER TABLE mb_detail_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE mb_detail_images ENABLE ROW LEVEL SECURITY;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('mb-detail-images', 'mb-detail-images', false, 5242880)
ON CONFLICT (id) DO NOTHING;

-- 작업실 계정. 비밀번호는 scrypt 해시로만 저장합니다. 표가 비어 있으면 앱이 처음 쓰던 계정을 관리자로 넣습니다.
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
