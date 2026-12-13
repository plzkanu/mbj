# 문보장 상품상세 작업실 – GitHub + Replit 배포 가이드

입찰 시스템과 같은 순서입니다. 로컬에서 고친 코드를 GitHub에 올리고, Replit에서 그 코드를 받아 Republish합니다.

## 흐름 요약

1. **로컬(Cursor)** 에서 코드 수정 후 **GitHub** 로 푸시
2. **Replit Shell** 에서 GitHub 최신 코드로 동기화
3. **Replit** 에서 Republish 로 재배포

이 앱은 Next.js가 아닙니다. 빌드는 서버 파일 문법 확인만 하고, 실행은 `npm start` → `node web/server.mjs` 입니다. 서버는 `PORT` 환경 변수와 `0.0.0.0`에 붙습니다.

---

## 사전 준비 (최초 1회)

### Supabase

작성 이력 테이블이 이미 있으면 이 단계는 건너뜁니다. 배포에 쓰는 Supabase 프로젝트와 Replit Secrets의 URL이 같아야 합니다.

1. [Supabase Dashboard](https://supabase.com/dashboard) → 해당 프로젝트 → **SQL Editor**
2. 저장소의 `supabase/apply-all-migrations.sql` 내용을 붙여넣기 → **Run**
3. **Table Editor**에서 `mb_detail_drafts`, `mb_detail_images` 확인
4. **Storage**에서 비공개 버킷 `mb-detail-images` 확인
5. **Project Settings → API → Reload schema** (SQL 끝의 `NOTIFY`로도 새로고침됩니다)

이 표는 RLS가 켜져 있습니다. 서버는 Service Role로만 접속하고, 로그인한 아이디로만 조회합니다. 입찰 시스템처럼 RLS를 끄지 않습니다.

### Replit

저장소의 `.replit`이 배포 명령을 지정합니다.

| 항목 | 값 |
|------|-----|
| Build | `npm run build` |
| Run | `npm start` |

Chrome 자동 다운로드는 배포 설치를 막으므로 `.replit`에서 `PUPPETEER_SKIP_DOWNLOAD=true`로 둡니다. 문구·HTML·이력은 동작합니다. PNG는 Replit에 Chrome이 없으면 사용할 수 없습니다.

---

## 1단계: 로컬에서 코드 수정

```bash
npm install
npm start
```

- 기본 주소: http://localhost:8787
- 환경 변수: 프로젝트 루트 `.env.local` (Git에 올리지 않음)

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_SSL_VERIFY=0
```

`SUPABASE_SERVICE_ROLE_KEY`는 Publishable key가 아닙니다. Dashboard → Project Settings → API의 **service_role** 또는 **Secret key**입니다.

---

## 2단계: GitHub에 푸시

저장소: https://github.com/plzkanu/mbj.git  
브랜치: `master`

Cursor 터미널에서 `D:\dev\mbj` 폴더를 연 뒤:

```bash
git add .
git commit -m "작업실 수정"
git push origin master
```

- `.env.local`은 커밋하지 않습니다. `.gitignore`에 들어 있습니다.

---

## 3단계: Replit에서 동기화 (매번 배포 전)

Replit 왼쪽 **Tools** → **Shell**에서 아래를 실행합니다. 이 저장소의 브랜치는 `master`입니다.

```bash
git fetch origin master && git reset --hard origin/master && npm install && npm run build
```

`npm run build`는 `web/server.mjs`와 `web/history.mjs` 문법을 확인합니다. 성공한 뒤 Republish합니다.

---

## 4단계: 재배포

1. Replit 오른쪽 상단 **Deploy**에서 **Republish** (또는 **Deploy**)
2. 배포 URL에서 `/login` → 로그인 → `/` 작업실, `/history` 내 작업 확인

로그인 세션은 서버 메모리에 있습니다. Republish하면 다시 로그인해야 합니다.

---

## Replit Secrets

Replit **Tools** → **Secrets**에만 넣습니다. GitHub에 올리지 않습니다.

| Secret 이름 | 필수 | 설명 |
|-------------|------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | 예 | Supabase 프로젝트 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | 예 | Service Role 또는 Secret key. 서버만 사용 |
| `SUPABASE_SSL_VERIFY` | 아니오 | 회사망 TLS 오류 시 `0` |

입찰 시스템의 `AUTH_SECRET`, AI 키, HWP용 Python은 이 작업실에서 쓰지 않습니다.

---

## 배포 후 확인

| 확인 항목 | 기대 결과 |
|-----------|-----------|
| `/login` | 로그인 화면 |
| 로그인 후 `/` | 상품상세 작업실 |
| 이 작성 저장 | 작성 이력 저장 |
| `/history` | 상품명으로 작업 조회 후 다시 열기 |
| 문구 / 텍스트 받기 | 화면의 문구와 같은 텍스트 파일 |

---

## 반영이 안 될 때

| 확인 항목 | 조치 |
|-----------|------|
| Replit이 예전 코드 | Shell에서 3단계 다시 실행 후 `git log -1`로 GitHub 최신 커밋인지 확인 |
| Republish만 함 | 3단계 동기화·빌드 후 다시 Republish |
| 환경 변수 없음 | Secrets 두 키 확인 후 Republish |
| `작성 이력 테이블이 없습니다` | SQL Editor에서 `supabase/apply-all-migrations.sql` 실행 |
| Supabase 연결 실패 | Secrets에 `SUPABASE_SSL_VERIFY=0` 후 Republish |
| 빌드 실패 | Shell에서 `npm run build` 오류를 확인한 뒤 수정하고 푸시 |
| PNG 실패 | Replit에는 Chrome이 없습니다. 문구·HTML·이력은 사용할 수 있습니다 |

---

## 요약: 배포할 때마다

1. 로컬에서 GitHub로 푸시
2. Replit Shell에서 `git fetch origin master && git reset --hard origin/master && npm install && npm run build`
3. Republish
4. 배포 URL의 `/login` 확인
