# 문보장 상품상세 키트 (Cursor 에이전트용)

상품 사진과 소개를 넣으면 문보장(文寶藏) 브랜드 톤으로 카피를 쓰고,
860px 상세페이지(HTML·PNG)로 만들어 줍니다. Cursor 에이전트로 쓰거나, 아래 웹 작업실로 배포할 수 있습니다.

## 웹으로 배포

브라우저에서 상품 정보와 사진을 넣어 상세페이지를 만들고, 문구 텍스트·HTML·삽입 코드·PNG를 받습니다.
카피 초안은 입력한 사실만 사용하고, 받은 뒤 화면에서 고칠 수 있습니다.

```
npm install
npm start
```

브라우저에서 http://localhost:8787 을 엽니다. 작업실은 로그인 후에 열립니다. 포트는 환경 변수 `PORT`로 바꿉니다.
Node.js 18 이상이 필요합니다. `npm install`이 Puppeteer(크롬)를 받으므로 PNG 저장에 필요합니다.

로컬 서버는 `npm start`이고, Replit 배포도 같은 명령을 `PORT`에 맞춰 실행합니다. PNG를 만드는 동안만 HTML을 임시 파일로 둡니다.
더 긴 점검 목록은 `docs/DEPLOY.md`에 있습니다.

## GitHub에 소스 배포

저장소는 https://github.com/plzkanu/mbj.git 이고, 브랜치는 `master`입니다. 작업 폴더는 `D:\dev\mbj`입니다.

1. Cursor에서 `D:\dev\mbj`를 연 뒤 터미널에 아래를 실행합니다.
   ```
   git add .
   git commit -m "작업실 수정"
   git push origin master
   ```
2. GitHub 저장소에서 방금 커밋이 `master`에 보이는지 확인합니다.

`.env.local`과 Service Role 키는 올리지 않습니다. `.gitignore`에 들어 있습니다.

## Replit에서 반영하고 퍼블리시

코드를 푸시한 뒤에만 진행합니다. Republish만 누르면 이전 코드가 그대로일 수 있습니다.

1. Replit 왼쪽 **Tools** → **Shell**을 엽니다.
2. 아래를 붙여 넣고 실행합니다. `npm run build`까지 성공해야 합니다.
   ```
   git fetch origin master && git reset --hard origin/master && npm install && npm run build
   ```
3. `git log -1`로 GitHub에 올린 커밋과 같은지 확인합니다.
4. 오른쪽 상단 **Deploy**에서 **Republish**(또는 **Deploy**)를 누릅니다.
5. 배포가 끝나면 나온 주소에서 `/login` → 작업실 `/` → 내 작업 `/history`를 확인합니다.

Replit **Tools** → **Secrets**에 아래를 넣습니다. GitHub에는 넣지 않습니다.

| Secret | 필수 | 설명 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 예 | Supabase 프로젝트 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | 예 | service_role 또는 Secret key. Publishable key가 아닙니다 |
| `SUPABASE_SSL_VERIFY` | 아니오 | 회사망에서 연결이 실패하면 `0` |

Secrets를 바꾼 뒤에는 Republish를 다시 해야 반영됩니다. 로그인 세션은 서버 메모리에 있으므로 재배포 후 다시 로그인합니다.

작성 이력은 Supabase에 저장합니다. 프로젝트 루트에 `.env.local`을 만들고 서버를 다시 시작합니다. Service Role 키는 서버만 읽고, 저장소에 올리지 않습니다.

```
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_SSL_VERIFY=0
```

처음 한 번은 Supabase SQL Editor에서 `supabase/migrations/001_mb_detail_drafts.sql`을 실행합니다. 표와 비공개 사진 버킷 `mb-detail-images`가 생깁니다. 이력은 로그인한 계정별로만 조회됩니다.

Chrome 자동 다운로드가 인증서 오류로 실패하면, 브라우저를 받지 않고 패키지만 설치할 수 있습니다. PNG는 그 컴퓨터에 설치된 Chrome 또는 Edge를 사용합니다.

```
set PUPPETEER_SKIP_DOWNLOAD=true
npm install
```

## 설치
1. 이 폴더를 Cursor로 엽니다 (File → Open Folder).
2. 터미널에서 한 번만 실행합니다 (PNG 저장용 크롬이 함께 내려받아집니다):
   ```
   npm install
   ```
   Node.js 18 이상이 필요합니다.

## 사용
1. `products/_template` 폴더를 복사해 상품 폴더를 만듭니다. 예: `products/gekkoso-pencil`
2. `info.md`에 상품명·소개·상품 정보를 적고, `images/`에 사진을 넣습니다.
   파일명 순서대로 대표 → 포인트1·2·3 → 갤러리에 들어갑니다 (예: `01_main.jpg`, `02_….jpg`).
3. Cursor 에이전트 채팅에서:
   ```
   /moonbojang-detail gekkoso-pencil
   ```
   스킬을 지원하지 않는 이전 버전이라면 `/moonbojang gekkoso-pencil`.
   그냥 "gekkoso-pencil 상세페이지 만들어줘"라고 해도 됩니다.
4. 결과: `output/gekkoso-pencil/`
   - `detail.html` — 브라우저로 바로 열어 보는 단독 페이지
   - `detail.snippet.html` — 사이트에 붙여 넣을 코드 (스타일 포함)
   - `detail.png` — 쇼핑몰 업로드용 긴 이미지 ("PNG도 만들어줘")

## 수정
채팅으로 요청하면 됩니다. 에이전트가 `copy.json`을 고치고 다시 렌더링합니다.
- "헤드라인을 더 짧게", "스토리를 담백하게", "포인트 2번을 선물 포장 얘기로 바꿔줘"
- "PNG를 3000px씩 잘라서 저장해줘", "2배 해상도로 저장해줘"
- "이미지를 따로 올릴 거라 링크 방식으로 만들어줘" (`--link`)

## 구성
```
.cursor/skills/moonbojang-detail/   스킬 (절차, 브랜드 가이드, 카피 형식, 렌더 스크립트, CSS)
.cursor/rules/moonbojang-brand.mdc  products/·output/ 작업 시 적용되는 브랜드 규칙
.cursor/commands/moonbojang.md      이전 버전용 명령
AGENTS.md                           다른 에이전트도 읽는 프로젝트 안내
products/_template/                 상품 입력 양식
products/example-pencil/            예시 (사진을 넣어 시험해 보세요)
```

## 알아둘 점
- 사양·가격 등 사실 정보는 `info.md`에 적은 값만 쓰도록 되어 있습니다.
- 글꼴(나눔명조·Noto Sans KR)은 Google Fonts에서 불러옵니다. 인터넷이 없으면 기본 글꼴로 보입니다.
- 문보장 동물 캐릭터 그림은 넣지 않고, 이름과 표식(■ M ▲ ●)으로 표현합니다.
