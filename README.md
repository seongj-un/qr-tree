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
- 리뷰용 스크린샷: `SHOTS_DIR=/tmp/shots npx playwright test shots`
- 공유 링크 형식: `#u=<encodeURIComponent(링크)>`. 모르는 키는 무시합니다.

### 구조

- `src/link.ts`: 입력을 QR에 담을 링크로 정규화합니다(http/https만, 용량 검사).
- `src/qr.ts`: 링크를 QR 모듈 행렬로 만듭니다(오류 정정 H부터 L까지 내려가며 맞춤).
- `src/tree/`: 링크 해시를 시드로 복셀 나무를 만듭니다. 같은 링크는 항상 같은 나무입니다.
- `src/scene/`: Three.js 장면. 복셀 땅, 나무, 나무와 평면 QR 사이의 전환, WebGL이 없을 때의 2D 대체 화면.
- `src/theme/palette.ts`: 장면 색은 모두 여기서 읽습니다.

## 라이선스

MIT
