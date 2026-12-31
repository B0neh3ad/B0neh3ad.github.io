# 글쓰기 페이지

블로그 주인만 쓸 수 있는 에디터. 블로그(GitHub Pages)와 별개로 Cloudflare Worker(무료 플랜)에서 돈다.

- 로그인: GitHub App. 로그인한 사용자의 토큰을 암호화해 쿠키에 담고(8시간), 서버에는 아무것도 저장하지 않는다. 숫자 id가 `OWNER_ID`인 계정만 들어온다.
- 임시저장: 브라우저 → 비공개 저장소 `blog-drafts`. 발행: 이 저장소 `main`에 커밋 하나(글 + 이미지). GitHub Pages가 이어서 빌드한다.
- 무료 플랜의 CPU 한도(요청당 10ms) 때문에 서버는 전달만 한다. 글 목록 해석, 파일 조립, 이미지 축소는 브라우저가 한다.

| 위치 | 내용 |
|---|---|
| `src/worker.js`, `session.js`, `github.js` | 로그인, 세션, 저장소 읽기·쓰기 |
| `client/` | 에디터 화면 |
| `client/category.js` | 카테고리 규칙. 새 카테고리는 발행할 때 글 폴더, `_pages/categories`, `_data/navigation.yml`에 함께 만든다 |
| `client/categories.js`, `menu.js` | 카테고리 편집 화면(`/categories`)과 바뀔 파일 계산. 이름을 바꾸거나 글을 옮겨도 글 주소는 그대로 둔다 |
| `static/` | 로그인·로그아웃 화면 |
| `test/` | `npm test`: 가짜 GitHub에 연결해 전체 흐름 확인 |

## 배포

    npm install
    npm run deploy

블로그 스타일(`assets/css/redesign`)을 복사해 쓰므로, 스타일을 바꾸면 다시 배포한다.
비밀 값은 `npx wrangler secret put` 으로 넣는다: `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`(32자 이상 임의 값. 바꾸면 모두 로그아웃된다).

블로그의 글쓰기 버튼은 `_config.yml` 의 `write_url` 에 주소를 적으면 나온다.
