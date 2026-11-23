---
name: moonbojang-detail
description: 문보장(文寶藏, moonbojang.hottracks.co.kr) 브랜드 톤에 맞는 상품상세 페이지를 만든다. 상품 이미지와 소개(products/<상품>/)를 받아 카피(copy.json)를 쓰고, HTML·PNG 상세페이지로 렌더링한다. 문보장 상품상세, 상세페이지 카피, 문구 상세 수정 요청 시 사용.
---

# 문보장 상품상세 생성

상품 이미지와 기본 소개를 받아, 문보장 브랜드 이야기(문방사우·문구의 숨은 이야기)에 맞는 상세페이지를 만든다.
결과물: `output/<상품폴더명>/detail.html`(단독 페이지), `detail.snippet.html`(사이트 삽입용), `detail.png`(긴 이미지).

## 작업 전에 반드시 읽을 것
- `references/brand.md` — 브랜드 소개, 문방사우 친구 매핑, 말투 규칙
- `references/copy-schema.md` — copy.json 형식과 작성 규칙

## 절차

### 1. 입력 확인
- 사용자가 지정한 상품 폴더 `products/<상품폴더명>/`를 찾는다. 지정이 없으면 `products/` 아래 `copy.json`이 없는 폴더 목록을 보여주고 고르게 한다.
- `info.md`를 읽는다 (형식: `products/_template/info.md`).
- `images/` 안의 이미지를 **파일명 순서로** 모두 열어 직접 본다. 첫 번째 이미지가 대표 이미지다.
  - 이미지를 열 수 없으면 사용자에게 채팅에 이미지를 첨부해 달라고 요청한다.
- 상품명이나 소개가 비어 있으면 작성하지 말고 사용자에게 물어본다.

### 2. 카피 작성 → `products/<상품폴더명>/copy.json`
- `references/copy-schema.md`의 형식과 규칙을 그대로 따른다.
- 이미지에서 본 색감·형태·소재감을 문구에 반영한다.
- info.md의 문체(감성/담백/정보)·분량(짧게/보통/길게)·추가 요청을 따른다. 없으면 감성·보통.
- **사양(specs)·가격·원산지 등 사실 정보는 info.md에 있는 것만** 옮긴다. 지어내지 않는다.

### 3. 렌더링
프로젝트 루트에서 실행:
```bash
node .cursor/skills/moonbojang-detail/scripts/render.mjs products/<상품폴더명>
```
- 기본은 이미지를 HTML 안에 넣는다(base64, 파일 하나로 완결).
- 사이트에 이미지를 따로 올릴 경우 `--link` 옵션: 이미지가 `output/<상품>/images/`로 복사되고 상대경로로 연결된다.

### 4. PNG 내보내기 (사용자가 원하거나 쇼핑몰 업로드용일 때)
```bash
npm install            # 최초 1회 (puppeteer)
node .cursor/skills/moonbojang-detail/scripts/export-png.mjs output/<상품폴더명>/detail.html
```
- 옵션: `--scale 2`(고해상도), `--split 3000`(세로 3000px 단위로 잘라 detail_01.png… 저장 — 쇼핑몰 이미지 높이 제한 대응)

### 5. 보고
- 헤드라인·서브카피·스토리 제목을 짧게 보여주고, 생성된 파일 경로를 알려준다.
- 사용자가 지적할 만한 부분(예: 친구 선택, 확인이 필요한 사실)을 한 줄로 짚는다.

## 수정 요청 처리
"헤드라인 바꿔줘", "더 담백하게", "포인트 하나 추가" 같은 요청은 **copy.json을 고친 뒤 3단계(필요하면 4단계)를 다시 실행**한다. HTML을 직접 손으로 고치지 않는다 (다시 렌더링하면 사라짐).
이미지 순서를 바꾸려면 `images/` 파일명을 바꾼다 (예: `01_main.jpg`, `02_detail.jpg`).

## 레이아웃 (render.mjs가 자동 구성)
대표 이미지·헤드라인 → 상품명 → 문방사우 친구 → 숨은 이야기(어두운 아치) → 보물 포인트(2번째 이미지부터 하나씩) → 이렇게 써 보세요 → 이런 분께 → 남은 이미지 갤러리 → 상품 정보 표 → 文寶藏 마무리.
비어 있는 항목은 섹션째 생략된다. 폭 860px.
