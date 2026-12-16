---
name: mingle-backend
description: 밍글 서버 모듈, HTTP·소켓 계약, 명령 처리, 동시 변경이나 응답 성능을 수정할 때 사용한다.
---

# 서버와 계약

1. [업무 경계](../../../docs/architecture/domain-model.md)와 [처리 순서](../../../docs/architecture/sequences.md)에서 데이터 소유 모듈을 정한다. [HTTP 진입점](../../../apps/server/src/main.ts)에서 계약 검증, 권한 확인, 변경, 응답까지 추적한다. 타 모듈 규칙은 기존 서비스를 재사용한다.
2. [API 설계](../../../docs/architecture/api.md)와 [OpenAPI](../../../docs/architecture/openapi.yaml)에 입력·출력, 접근 범위, 실패 코드를 먼저 반영한다. `pnpm run contracts` 후 `pnpm run api:check`로 타입을 대조한다. 삭제·필수값 추가·응답 축소는 기존 클라이언트 전환과 복귀 계획을 검토한다. 화면 영향이 있으면 [사전 확정](../../../AGENTS.md#ui-변경-사전-확정)을 먼저 거친다.
3. [명령 처리](../../../apps/server/src/commands.ts)에서 동일 키 재시도와 다른 입력 재사용을 구분한다. 현재 권한으로 결과를 다시 조회하고 일회성 값은 재발급하지 않는다. 동시 수정은 버전 충돌과 재조회까지 확인한다. 업무 변경, 원장·감사·발행 대기 기록은 같은 트랜잭션에서 처리한다.
4. [실시간 전송](../../../apps/server/src/realtime.ts)은 커밋 후 허용된 연결에만 식별자와 버전을 보낸다. 재연결·구독 해제·권한 회수 후 재조회와 누락 복구를 [실시간 검사](../../../tests/product/realtime.mjs)로 확인한다. 오류 기록에는 요청 ID와 코드만 남긴다.
5. 저장 구조는 [DB 절차](../mingle-db/SKILL.md), 접근과 공개 범위는 [권한 절차](../mingle-security/SKILL.md)를 함께 적용한다. 목록이나 반복 조회를 바꾸면 쿼리 횟수와 응답 시간을 비교한다. [검증 절차](../mingle-qa/SKILL.md)에 정상·거부·경합 시나리오를 연결한다.
