---
name: mingle-infra
description: 밍글 개발·CI 실행 환경, 서버 성능, 인프라 설정, 시범판 배포 준비와 장애 복구 절차를 검토한다.
---

# 환경과 배포 검증

1. [시스템 구성](../../../docs/architecture/system-design.md)과 [배포 설계](../../../docs/architecture/delivery.md)에서 현행과 검토안을 구분한다. [로컬 앱](../../../apps/server/README.md), CI, 시범판, 운영 환경의 데이터와 비밀을 섞지 않는다.
2. [인프라 검사](../../../.github/workflows/infra.yml)의 대상이면 `node --test infra/*.test.mjs`와 관련 verify 결과를 확인한다. 로컬 제품은 기본 PostgreSQL로 실행한다. 별도 인프라 훈련과 제품 검사 환경을 구분한다.
3. 지연에 영향이 있으면 [성능 시험](../../../tests/product/performance.mjs)을 동일 조건에서 실행하고 기존·변경 후 수치와 예산, 실패 경로를 비교한다. 재시도 한도, 상태 확인, 이전 이미지와 DB 호환성을 검토한다.
4. 배포나 실제 복구는 별도 요청 범위에서만 수행한다. [PR 절차](../mingle-pr/SKILL.md)의 병합 후 검증과 별개로 장애 시 중단 조건, 복구 대상, 데이터 손실 가능성, 재검사 방법을 남긴다.
