---
name: mingle-feature
description: 밍글 기능 개발과 오류 재현, 사용자 권한, 고객사 데이터 분리, API·DB 및 업무 규칙 변경을 다룬다.
---

# 기능과 권한 변경

먼저 [제1원칙](../../../docs/working-agreements.md#제1원칙--가볍고-간결한-인터페이스)에 따라 설정을 바꾸지 않고 핵심 업무를 끝내는 경로를 정한다. 사용자에게 새 선택을 요구한다면 기본값으로 해결할 수 없는 상황을 명시한다.

[통합 설계서](../../../docs/design/mingle-v1/index.html#hub)의 [변경 대상별 작업 지침](../../../docs/working-agreements.md)에 따라 관련 정책과 인수 조건을 먼저 찾는다. 화면이 달라지면 [UI 변경 사전 확정](../../../AGENTS.md#ui-변경-사전-확정)을 거친다.

1. 사용자가 어떤 역할로 어느 화면에서 무엇을 했는지 확인한다. [제품 요구사항](../../../docs/product/prd.md), [정책](../../../docs/product/policies.md)에서 관련 항목만 읽고 기대 결과와 실패 조건을 정한다. 회사 계정 발급과 첫 로그인은 [계정 정책](../../../docs/product/managed-accounts.md)을 따른다.
2. [웹 요청](../../../apps/web/src/product/api.ts)에서 [서버](../../../apps/server/src)까지 추적한다. 대화·업무는 `work*`, 결재·휴가는 `business*`, 인사는 `staff*`, 고객사 계정은 `managed.ts`, 플랫폼은 `platform.ts`를 먼저 확인한다.
3. [접근 제어](../../../docs/architecture/access.md)에 따라 세션 주체와 소속, 담당 범위, 대상 데이터의 고객사를 서버에서 검증한다. 정상 동작과 함께 권한 없는 구성원, 다른 고객사의 같은 요청이 거부되고 데이터가 그대로인지 확인한다. 변경 명령은 중복 실행과 실패 후 재시도를 확인한다.
4. API 계약을 바꿀 때 [OpenAPI](../../../docs/architecture/openapi.yaml)를 수정하고 `pnpm run contracts`로 타입을 다시 만든다. 생성 파일만 직접 고치지 않는다. DB 변경은 [PostgreSQL 설계](../../../docs/architecture/storage.md)을 확인하고 [SQL 이력](../../../apps/server/sql)에 이어 적용·복구 방법을 적는다. 운영 데이터에는 실행하지 않는다.
5. [기능 검사](../../../tests/product/check.mjs)의 관련 시나리오에 재현 조건을 추가하고 `pnpm run typecheck`, `pnpm run test:functional`을 확인한다. 사용자 화면이 바뀌면 [로컬 검사 범위](../../../docs/quality.md#로컬-검사-범위)에 따라 화면 검사를 고른다. 테스트 환경을 시작하지 못하면 원인과 확인하지 못한 범위를 구분해 보고한다.

요구사항별로 역할, 실패 후 보존할 상태와 [인수 조건](../../../tests/acceptance/README.md)을 정한다. 서버는 [서버 절차](../mingle-backend/SKILL.md), 데이터 이전은 [DB 절차](../mingle-db/SKILL.md), 접근 범위는 [권한 절차](../mingle-security/SKILL.md)를 함께 적용한다. 구현 후 [검증 절차](../mingle-qa/SKILL.md)로 인수 조건과 실제 결과를 대조한다.
