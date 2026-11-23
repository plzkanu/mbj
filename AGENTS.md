# 문보장 상품상세 키트

이 저장소는 문보장(文寶藏, moonbojang.hottracks.co.kr) 상품상세 페이지를 만드는 작업 공간입니다.

- 상품 입력: `products/<상품폴더>/info.md` + `products/<상품폴더>/images/`
- 카피: `products/<상품폴더>/copy.json` (에이전트가 작성)
- 결과물: `output/<상품폴더>/detail.html`, `detail.snippet.html`, `detail.txt`, `detail.png`

상품상세를 만들거나 고쳐 달라는 요청을 받으면 `.cursor/skills/moonbojang-detail/SKILL.md`를 먼저 읽고 그 절차를 따릅니다.
브랜드 톤과 금지 사항은 `.cursor/skills/moonbojang-detail/references/brand.md`에 있습니다.

웹 작업실: `npm start` → http://localhost:8787 (`web/server.mjs`). 초안은 `lib/draft-copy.mjs`, HTML 조립은 `lib/render-html.mjs`를 CLI와 함께 씁니다. 작성 이력은 Supabase(`web/history.mjs`, `supabase/migrations/001_mb_detail_drafts.sql`)에 계정별로 저장합니다.

명령:
- 웹: `npm start`
- 렌더링: `node .cursor/skills/moonbojang-detail/scripts/render.mjs products/<상품폴더> [--link]`
- PNG: `node .cursor/skills/moonbojang-detail/scripts/export-png.mjs output/<상품폴더>/detail.html [--scale 2] [--split 3000]` (최초 `npm install`)
