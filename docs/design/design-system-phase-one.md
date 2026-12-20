# 밍글 디자인 시스템 · Phase 1

[디자인 원칙](ui-ux.md) · [원본 시안](review.html#gallery) · [화면과 컴포넌트 연결](../../packages/ui/src/coverage.ts) · [자동 검사](../../tests/design/studio.spec.ts)

이 단계에서 React 공용 UI, Storybook, 검토용 웹과 다운로드용 에셋을 만든다. 업무 데이터는 예시이며 탭을 새로 열면 초기화된다. 강조색과 화면 모드만 현재 브라우저에 남는다. 고객사 관리자와 플랫폼 운영자는 서로 다른 화면 예시다. 운영자는 재인증을 마친 상태를 가정한다. 메시지, 파일, 초대, 결재, 정책, 출퇴근과 감사 기록은 서버에 전달하지 않는다.

## 검토 순서

1. [디자인 시스템](http://127.0.0.1:49832/)에서 강조색과 밝기를 바꿔 본다. [디자인 토큰](http://127.0.0.1:49832/#tokens)에서 색상을 복사하고 JSON을 받는다.
2. [대화](http://127.0.0.1:49832/#preview/1)에서 이준호의 메시지 아래 **업무 만들기**를 누른다. 제목과 공개할 팀을 확인하고 **팀에 공유하고 만들기**를 선택한다. 카드 메뉴나 드래그로 상태를 바꾸고 캘린더에서 마감일을 확인한다. 원문은 본문으로 자동 복사하지 않는다.
3. [결재](http://127.0.0.1:49832/#preview/7)에서 승인과 사유가 필요한 반려를 비교한다. [고객사 관리](http://127.0.0.1:49832/#preview/49)에서 정책을 변경한 뒤 적용 범위를 확인한다. [플랫폼 운영](http://127.0.0.1:49832/#preview/55)에서 대상 선택과 접근 종료를 확인한다.
4. [모바일 근태](http://127.0.0.1:49832/#preview/91)에서 출근 전, 근무 중, 퇴근 완료, 연결 끊김과 결과 확인을 비교한다. 화면 상단에서 예시를 바꾸거나 초기화한다. 우측 확장 버튼으로 검토 도구를 접는다.
5. [화면 대조표](http://127.0.0.1:49832/#coverage)에서 기획 화면 114개를 번호·제목·컴포넌트로 검색한다. 11개는 미리보기, 103개는 설계 연결이다. 연결은 필요한 요소를 정리한 목록이다. 각 화면의 구현 완료 여부나 제품 인수 결과를 인증하지 않는다. CSV에는 필터와 무관하게 전체 114개를 담는다.
6. [컴포넌트](http://127.0.0.1:49832/#components)와 [Storybook](http://127.0.0.1:49832/storybook/)에서 31개 구성 요소의 사용 예시와 입력 상태를 대조한다. [에셋](http://127.0.0.1:49832/#assets)에서 SVG와 라이선스, 토큰을 내려받는다.

## 원본과 구현 비교

| 검토 흐름 | 원본 | 이번 React 구현 캡처 |
| --- | --- | --- |
| 대화 → 업무 | [01](review.html#1) · [02](review.html#2) | [01](phase-one/1.png) · [02](phase-one/2.png) |
| 보드 → 마감일 | [03](review.html#3) · [04](review.html#4) | [03](phase-one/3.png) · [04](phase-one/4.png) |
| 결재와 관리 | [07](review.html#7) · [49](review.html#49) · [55](review.html#55) | [07](phase-one/7.png) · [49](phase-one/49.png) · [55](phase-one/55.png) |
| 현장 출퇴근 | [91](review.html#91) · [92](review.html#92) · [93](review.html#93) · [94](review.html#94) | [91](phase-one/91.png) · [92](phase-one/92.png) · [93](phase-one/93.png) · [94](phase-one/94.png) |

폭 1280px 미만에서 작성 패널을 열면 목록이 접히고 1024px 미만에서는 본문을 우선한다. 좁은 화면의 월 달력은 날짜별 목록으로 전환한다. 웹은 기존 네 가지 브랜드 강조색과 다크 모드를 조합한다. 오류·성공·주의 상태는 테마와 별개로 이름과 텍스트를 제공한다. 실제 고객사 테마 저장과 권한 확인은 제품 연동 단계다.

## 패키지와 변경 기준

| 패키지 | 변경 위치와 배포 범위 |
| --- | --- |
| [디자인 토큰](../../packages/design-tokens/src/index.ts) · [테마](../../packages/themes/src/index.ts) | 글꼴, 색상, 간격, 반경, 레이아웃, 모션 원본이다. 변경 시 `node scripts/tokens.mjs`로 CSS를 갱신한다. 테마와 모드는 문서 루트에 적용하여 포털까지 공유한다. |
| [공용 UI](../../packages/ui/src/index.ts) | React와 Radix UI 기반 기본 요소를 제공한다. 스타일은 `@mingle/ui/styles.css`에서 불러온다. |
| [업무](../../packages/ui/src/patterns/work.tsx) · [인사와 관리](../../packages/ui/src/patterns/people.tsx) | 채팅, 작성기, 카드, 일정, 조직도, 결재선, 근태 카드와 관리 레이아웃을 조합한다. 예시 데이터와 화면 상태는 [프리뷰](../../apps/web/src/previews)에 둔다. |
| [브랜드](../../packages/assets/src) · [아이콘](../../packages/icons/src/index.ts) | 로고, 심볼, 일러스트 2개와 Lucide 아이콘 56개를 SVG로 관리한다. ZIP에 토큰 CSS와 JSON, 라이선스도 제공한다. Noto Sans KR 폰트는 웹과 Storybook에 로컬 번들로 제공한다. |
| [Storybook](../../apps/storybook/stories) | 31개 문서, 대표 화면을 포함한 스토리 90개. 키보드·포커스·비활성·로딩 등은 해당 동작이 있는 구성 요소에서 확인한다. |
| [화면 대조표](../../packages/ui/src/coverage.ts) | 새 화면이 생기면 원본 번호·분류·상태와 연결 컴포넌트를 함께 갱신한다. |

## 로컬에서 열기

Node.js 24.24.0, pnpm 12.29.0, zip 명령이 필요하다. 저장소 루트에서 실행한다.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run preview
```

이미 빌드한 경우 `node scripts/preview.mjs`로 다시 켤 수 있다. 기본 주소는 `http://127.0.0.1:49832/`다. 내부 검토 서버는 로컬에서만 열리고 원본 HTML과 정적 빌드만 제공한다. 제품 서버와 공개 소개 사이트에는 이 서버를 연결하지 않는다. 종료는 실행 창에서 Ctrl+C로 한다.

개발 시 두 터미널에서 각각 `pnpm dev`와 `pnpm storybook`을 실행한다. 웹은 49830, Storybook은 49831을 쓴다. 화면을 변경하면 개발 서버가 켜진 상태에서 `pnpm run capture`로 검토용 이미지 11장을 갱신한 뒤 차이를 직접 확인하고 다시 빌드한다.

```sh
pnpm exec playwright install --only-shell chromium
pnpm run check
```

정적 검사, 원본 대조, 타입 검사, 디자인 시스템·Storybook 빌드와 Chromium 시나리오를 실행한다. 테스트 서버는 49833을 쓴다. 자동 접근성 검사는 WCAG 2.0·2.1 A와 AA에 해당하는 axe 규칙을 점검한다. 실제 기기와 운영체제 입력기, 보조기기, 고객사별 데이터 격리와 서버 동시성은 별도 검증 대상이다.
