# qr-tree

링크를 넣으면 그 링크의 QR 코드가 땅이 되고, 그 위에 3D 복셀 나무가 자라는 웹 도구입니다.
나무를 누르면 위에서 내려다본 평면 QR로 접혀서 휴대폰 카메라로 바로 스캔할 수 있습니다.

- 링크마다 다른 나무 (링크 해시를 시드로 생성)
- 봄 / 여름 / 가을, 잎 색 선택, 배경음
- QR PNG, 장면 PNG 내보내기
- 서버 없이 브라우저에서만 동작합니다. 입력한 링크는 밖으로 나가지 않습니다.

개발 중입니다. 아이디어는 [ICQR Magic Tree](https://tree.icqr.com/)에서 얻었고, 코드와 디자인은 직접 만듭니다.

## 개발

Node 22.12 이상이 필요합니다.

```sh
npm ci
npm run dev        # 개발 서버
npm run lint       # ESLint + Prettier 검사
npm run typecheck
npm test           # 단위 테스트 (Vitest)
npm run build      # dist/ 에 정적 파일 생성
npm run e2e        # Playwright: 빌드 후 실제 WebGL 캔버스를 캡처해 QR을 디코드
```

- e2e는 Chromium의 SwiftShader(소프트웨어 WebGL)로 돌립니다. 처음 한 번 `npx playwright install chromium`이 필요합니다.
  이미 받아 둔 Chromium이 있으면 `PW_CHROMIUM_PATH=/path/to/chrome npm run e2e`로 그것을 씁니다.
- 리뷰용 스크린샷: `SHOTS_DIR=/tmp/shots npx playwright test shots` (계절별 나무, 메뉴, 오류 상태, 내보낸 QR·장면 이미지)
- 공유 링크 형식: `#u=<encodeURIComponent(링크)>&s=<spring|summer|autumn>&c=<색 id>`.
  모르는 키는 무시하고, 잘못된 계절·색은 기본값(봄, 그 계절의 기본 색)으로 읽습니다. `#u=`만 있는 예전 링크도 열립니다.
- 화면 문구를 바꾸면 글꼴 서브셋을 다시 만듭니다(아래 "글꼴"). 빠진 글자가 있으면 `src/theme/font.test.ts`가 실패합니다.

### 구조

- `src/link.ts`: 입력을 QR에 담을 링크로 정규화합니다(http/https만, 200자까지).
- `src/qr.ts`: 링크를 QR 모듈 행렬로 만듭니다(오류 정정 M 고정, 버전 10까지).
- `src/cells.ts`: 칸을 밝은 칸·풀 칸·잎 칸과 색 단계로 나눕니다(디자인 시안의 classifyModules와 같은 규칙).
- `src/tree/`: 링크 해시를 시드로 복셀 나무를 만듭니다. 같은 링크는 항상 같은 나무입니다.
- `src/scene/`: Three.js 장면. QR 판과 풀, 떨어진 잎, 가을 비, 나무, 카메라 맞춤, 나무와 평면 QR 사이의 전환(`timeline.ts`), 2D 평면 QR.
- `src/ui/`: 화면 컴포넌트. 무대, 안내 알약, 입력칸(확정 규칙), 저장·공유 메뉴, 계절 탭과 색 점.
- `src/theme/palette.json`: 디자인 팔레트(Apollo-Jun, version 3)를 그대로 복사한 것입니다. 색과 치수는 모두 여기서 읽습니다.
- `src/share.ts`: 공유 해시 읽기·쓰기, 주소창 갱신(`history.replaceState`).
- `src/export/`: QR PNG(2D, 정방향, 칸별 색), 장면 PNG(2048px), 파일 이름, 링크 복사.
- `src/audio/`: Web Audio로 합성하는 배경음과 전환 효과음. 음원 파일은 없습니다.

### 글꼴

화면 글꼴은 Pretendard Variable(OFL)의 서브셋을 `QR Tree Sans`로 이름을 바꿔 넣었습니다(`src/assets/fonts/`, 고지와 라이선스는 `OFL.txt`).
원본 이름은 예약되어 있어서 수정본(서브셋)에는 쓸 수 없습니다.

```sh
uv run --no-project --with fonttools --with brotli python -I scripts/subset-font.py <PretendardVariable.woff2 경로>
```

## 라이선스

MIT
