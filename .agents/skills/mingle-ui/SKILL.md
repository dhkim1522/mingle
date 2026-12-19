---
name: mingle-ui
description: 밍글의 화면·모바일 배치, 문구, 아이콘, 테마, 화면 전환이나 접근성 문제를 수정하고 비교할 때 사용한다.
---

# 화면 수정과 검증

먼저 [제1원칙](../../../docs/working-agreements.md#제1원칙--가볍고-간결한-인터페이스)에 따라 PC와 모바일에서 같은 업무를 끝내는 데 필요한 선택과 조작을 비교한다. 자주 쓰는 동작을 숨기거나 터치·키보드 접근을 어렵게 하면서 화면만 단순하게 만들지 않는다.

[통합 설계서](../../../docs/design/mingle-v1/index.html#hub)의 [변경 대상별 작업 지침](../../../docs/working-agreements.md)에 따라 업무 정책과 디자인 기준을 함께 대조하고 확정한 변경만 해당 원본에 반영한다.

- [UI 변경 사전 확정](../../../AGENTS.md#ui-변경-사전-확정)은 모든 화면 작업에 필수다. 기능별로 비교한 화면 ID, 1440px·390px 시안 식별 정보와 사용자 결정 범위를 기록한다. 확정 전에는 시안 작업에서 멈춘다. 누락 발견 시 같은 절의 재확정 절차를 따른다.
- 시안을 보여 주기 전에 기존 화면과 변경안의 글자·색·간격·상태를 공통 토큰과 대조한다. 기존 시안에도 오류가 있을 수 있다. 입력란마다 실제 입력값, 플레이스홀더, 접미사를 구분하고 빈 비밀번호 칸도 입력 예시 색을 쓰는지 확인한다. 구현 후 실제 렌더링 값도 비교한다.
- 매 세션 [디자인 시스템 v1](../../../docs/design/design-system.md)에서 해당 구성 요소와 예외를 찾고 [화면 목록](../../../docs/design/mingle-v1/screens.csv)의 PC·모바일 시안 및 [토큰](../../../docs/design/mingle-v1/tokens.json)을 함께 확인한다. 기준 경로는 [디자인 가이드](../../../docs/design/mingle-v1/index.html#guide)다. 시각 기준이 충돌하면 v1을 우선한다.
- 먼저 역할, 경로, 조작 순서와 화면 너비를 파악한다. 캡처에서 확인 가능한 내용은 다시 묻지 않는다. 가상 계정으로 수정 전 상태를 재현한다.
- 제품은 [실제 웹 앱](../../../apps/web/src/product/main.tsx)에서 시작한다. 업무 공간은 `workspace*`, 고객사 관리는 `admin*`, 플랫폼 운영은 `platform*`, 개인 설정은 `preferences*`를 찾는다. 현행 설계서는 `docs/design/mingle-v1`, 이전 구현 예시는 `apps/web/src/previews`, 공개 페이지는 `sites`다. 사용자가 보고 있는 화면을 먼저 식별한다.
- 로컬 이미지 비교가 필요하면 **수정 전** [기준 준비 절차](../../../docs/design/web/visual-checks.md)를 확인한다. Linux x64 외의 새 복제본은 로컬 기준이 없어 첫 실행에서 차이가 날 수 있다. 변경 전 상태를 확인할 수 없다면 로컬 배치만 검사하고 GitHub의 Linux 비교 결과를 확인한다. 긴 제목은 가로 넘침뿐 아니라 마지막 줄이 잘리는지도 직접 확인한다.
- [화면 명세](../../../docs/design/screen-spec.md)와 [제품 검사 기준](../../../docs/design/web/visual-consistency.md)을 읽고 `packages/ui`, `packages/design-tokens`, `packages/icons`, `packages/themes`와 기존 스타일을 활용한다. 같은 동작의 문구·간격·포커스를 세 역할에서 비교한다. 공통 변경이면 Storybook과 해당 예제도 갱신한다.
- 전환 중 흔들림은 `pnpm run test:rendering`으로 확인하고 클릭 직전·대기·완료 후의 위치, 글꼴 적용과 스크롤을 비교한다. 긴 한글, 빈 목록, 키보드, 모바일, 밝은 화면과 어두운 화면을 변경 범위에 맞게 확인한다.
- 새 화면·탭·대화상자의 실제 사용 경로와 네트워크 대기, 실패, 빈 목록, 긴 이름 같은 상태는 [제품 배치 검사](../../../tests/product/layout.mjs)에 추가한다. 공통 UI에는 `pnpm run check`, 실제 제품에는 `pnpm run test:layout`을 실행한다. 이미지 비교(`test:visual`)와 나머지 화면 검사는 PR의 필수 검사로 확인한다. 화면이 바뀌면 PR을 만들기 전에 [Linux 촬영](../../../docs/design/web/visual-checks.md#pr-전에-linux-촬영-받기)을 받아 기준 이미지를 먼저 반영한다([로컬 검사 범위](../../../docs/quality.md#로컬-검사-범위)). 기능·배치·이미지 검사는 테스트 DB를 공유하므로 로컬에서는 순서대로 실행한다.
- [이미지 비교 절차](../../../docs/design/web/visual-checks.md)에 따라 의도한 차이만 검토한다. macOS·Windows 결과로 Linux 기준을 덮어쓰지 않는다. 비교가 불가하면 해당 환경과 이유를 PR에 적는다. 가상 데이터로 찍은 전후 이미지와 직접 확인할 경로를 제시한다.
- 1440px와 390px에서 작업 결과를 직접 확인하고 참조한 화면 ID와 예외를 남긴다. 설계서만 수정한 경우 로컬 HTML의 화면 이동과 배치를 확인하고 `node docs/design/mingle-v1/export-guide.mjs --check`로 문서와 토큰을 확인한다.

- UI·UX 변경과 화면설계서를 항상 같은 PR에서 갱신한다. [동기화 절차](../../../docs/design/mingle-v1/README.md#동기화)에 따라 화면 ID별 원본과 동작 설명, PC·모바일 이미지, 클릭 영역을 함께 확인한다. 변경된 동작은 제품 검사에 추가한다.

[화면 기록 검사](../../../scripts/ui-evidence.mjs)는 드래그와 초기 진입 등 TypeScript 동작도 포함한다. PR에는 실제 화면 ID, 가상 비교 자료 링크 또는 날짜와 시안명, 두 너비, 확정 범위와 확인한 결과를 남긴다. 대기·미검증을 통과로 기록하지 않는다. 공통 변경은 영향받은 화면과 제외 근거를 검토한다.
