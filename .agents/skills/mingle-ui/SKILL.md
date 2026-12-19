---
name: mingle-ui
description: 밍글의 화면·모바일 배치, 문구, 아이콘, 테마, 화면 전환이나 접근성 문제를 수정하고 비교할 때 사용한다.
---

# 화면 수정과 검증

[제1원칙](../../../docs/working-agreements.md#제1원칙--가볍고-간결한-인터페이스)에 따라 PC와 모바일에서 같은 업무를 끝내는 데 필요한 선택과 조작을 비교한다. 자주 쓰는 동작을 숨기거나 터치·키보드 접근을 어렵게 하면서 화면만 단순하게 만들지 않는다.

## 기준 찾기

- 매 세션 [디자인 시스템 v1](../../../docs/design/design-system.md)에서 해당 구성 요소와 예외를 찾는다. [화면 목록](../../../docs/design/mingle-v1/screens.csv)에서 대상이나 가장 가까운 패턴을 찾아 [화면설계서](../../../docs/design/mingle-v1/index.html#guide) 또는 `docs/design/mingle-v1/screens/{id}-{1440,390}.png`를 연다. 시각 기준은 v1과 [토큰](../../../docs/design/mingle-v1/tokens.json)이 우선이다. 예전 시안이나 전환하지 않은 제품의 수치를 기준으로 삼지 않는다. 사용자에게 기준을 다시 묻지 않는다.
- 업무 정책은 [변경 대상별 작업 지침](../../../docs/working-agreements.md)과 [화면 명세](../../../docs/design/screen-spec.md)를 대조한다.
- 제품은 [실제 웹 앱](../../../apps/web/src/product/main.tsx)에서 시작한다. 업무 공간은 `workspace*`, 고객사 관리는 `admin*`, 플랫폼 운영은 `platform*`, 개인 설정은 `preferences*`다. 현행 설계서는 `docs/design/mingle-v1`, 이전 구현 예시는 `apps/web/src/previews`, 공개 페이지는 `sites`다. 캡처로 알 수 있는 것은 다시 묻지 않고 가상 계정으로 수정 전 상태를 재현한다.
- `packages/ui`, `packages/design-tokens`, `packages/icons`, `packages/themes`를 먼저 재사용한다. 기존 값이 v1과 다르면 공통 컴포넌트의 변형이나 토큰에서 해결하고 화면마다 덮어쓰지 않는다. 요청 밖의 화면을 일괄 재설계하지 않는다. 공통 기준 변경을 요청받으면 [공통 원본](../../../docs/design/mingle-v1/design-system.js)을 고치고 `node docs/design/mingle-v1/export-guide.mjs --write` 후 `--check`로 확인한다.

## 확정 절차

[UI 변경 확정](../../../AGENTS.md#ui-변경-확정)은 모든 화면 작업에 필수다.

1. **비교 시안** 현행 화면과 변경안을 같은 조건에서 PC 1440px·모바일 390px로 나란히 보여 준다. 가상 데이터로 만든 비교 이미지나 열어 볼 수 있는 비교 화면을 대화에 표시하고 설명으로 대체하지 않는다. 새 화면은 기존 진입 화면과 새 흐름을, 동작 변경은 바뀌는 단계를 보여 준다. 보여 주기 전에 글자·색·간격·상태를 토큰과 대조하고 입력란의 실제 값·플레이스홀더·접미사를 구분한다.
2. **확정** 여러 기능이면 어떤 시안과 화면 ID가 확정됐는지 구분하고 미확정 범위는 멈춘다. 수정 의견이 오면 비교를 다시 보여 주고 결정을 기다린다.
3. **설계서 반영** 확정 범위만 v1 원본과 설계 의도, 관련 명세에 먼저 반영하고 [동기화 절차](../../../docs/design/mingle-v1/README.md#동기화)에 따라 PNG와 클릭 영역을 다시 만든다. 동작만 바뀌어도 화면 설명과 검사 경로를 고친다.
4. **구현과 대조** 확정 시안과 실제 화면을 비교한다. 확정안을 벗어나면 1단계로 돌아간다.

## 문구

설명 문구는 기본적으로 두지 않는다. 구조·이름·기본값·익숙한 동작으로 해결하고, 그다음 결과를 말하는 버튼과 되돌리기를 쓴다. 되돌릴 수 없음, 예상보다 넓은 공개, 내 화면에 보이지 않는 결과, 요청·실패 이유, 법·보안 의무만 필요한 순간에 한 줄로 남긴다. 레이블·접근 가능한 이름·오류·짧은 빈 상태는 유지한다. "지우면 사용자가 무엇을 잘못하게 되나?"에 답이 없으면 지운다. [설명 문구 기준](../../../docs/working-agreements.md#설명-문구)

## 검사

- 새 화면·탭·대화상자와 대기·실패·빈 목록·긴 이름 상태는 [제품 배치 검사](../../../tests/product/layout.mjs)에 추가한다. 공통 UI는 `pnpm run check`, 실제 제품은 `pnpm run test:layout`, 전환 중 흔들림은 `pnpm run test:rendering`으로 확인한다. 이미지 비교(`test:visual`)와 나머지는 PR의 필수 검사가 맡는다. 기능·배치·이미지 검사는 테스트 DB를 공유하므로 로컬에서는 순서대로 실행한다.
- 화면이 바뀌면 PR 전에 [Linux 촬영](../../../docs/design/web/visual-checks.md#pr-전에-linux-촬영-받기)을 받아 기준 이미지를 먼저 반영한다. macOS·Windows 결과로 Linux 기준을 덮어쓰지 않는다. 의도한 차이만 [이미지 비교 절차](../../../docs/design/web/visual-checks.md)로 검토하고 [제품 화면 검사 기준](../../../docs/design/web/visual-consistency.md)을 통과를 위해 일괄 갱신하지 않는다.
- 완료 전에 1440px와 390px에서 위계·줄바꿈·클리핑·가로 넘침·동작 위치를 직접 확인한다. 좁은 화면, 긴 한글(마지막 줄 잘림 포함), 빈 값·오류, 키보드 초점, 밝은·어두운 화면을 변경 범위에 맞게 본다. 공통 변경은 Storybook과 영향받은 화면을 함께 확인한다.
- 설계서만 고쳤으면 로컬 HTML의 화면 이동과 배치를 보고 `node docs/design/mingle-v1/export-guide.mjs --check`를 실행한다.

## PR 기록

[PR 양식](../../../.github/pull_request_template.md)의 화면 기록을 기능별로 쓴다. 화면 ID, 1440px·390px 비교 자료(가상 자료 링크나 날짜와 시안명), 확정 구분(사전 확정·사후 확인·사후 재확정), 사용자 확정 범위, 구현 후 검증 결과를 남긴다. [화면 기록 검사](../../../scripts/ui-evidence.mjs)가 병합 전에 형식을 확인한다. 대기·미검증을 통과로 적지 않는다.
