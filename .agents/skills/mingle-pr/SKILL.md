---
name: mingle-pr
description: 밍글 변경을 검토하거나 커밋·푸시·PR 작성, CI 실패 수정, 리뷰 반영과 병합 조건 확인을 요청할 때 사용한다.
---

# 검토 요청과 병합

기능·디자인 변경은 [제1원칙](../../../docs/working-agreements.md#제1원칙--가볍고-간결한-인터페이스)부터 검토한다. [변경 대상별 작업 지침](../../../docs/working-agreements.md)에 따라 관련 원본과 통합본을 함께 반영했는지 확인한다. 주요 기준을 확정했다면 [설계서 확정 이력](../../../docs/working-agreements.md#설계서-확정-이력)에 한 건만 있는지 본다.

## 제출 전 검수

- [작업 재개와 통합](../../../AGENTS.md#작업-재개와-통합)을 확인한다. `git diff --stat origin/main...HEAD`로 요청 범위 밖 변경, 공통 파일 충돌, 누락된 계약·설계·검사를 찾는다. 잠금 파일·생성물·캡처에 무관한 변경이나 비밀이 없는지 본다.
- 새 검사는 [CI 비용 기준](../../../docs/quality.md#ci-비용-기준)을, DB 변경은 [DB 배포 확인](../../../docs/quality.md#db-배포-확인)을 따른다.
- [UI 변경 확정](../../../AGENTS.md#ui-변경-확정)이 필요한 변경은 [mingle-ui](../mingle-ui/SKILL.md#pr-기록)대로 화면 기록을 쓴다.
- [로컬 검사 범위](../../../docs/quality.md#로컬-검사-범위)의 검사와 `git diff --check`를 실행한다. PR 본문에는 로컬에서 실행한 검사, CI에 맡긴 검사, 실패·생략·미실행 항목을 나눠 적는다. 근거 없는 항목은 체크하지 않는다.

## PR 만들기

1. 필요한 파일만 지정해 스테이징하고 목적이 드러나는 커밋을 만든다.
2. `gh api user --jq .login`으로 연결 계정을, 대상이 `dhkim1522/mingle`인지 확인한다. 소유자의 계정·토큰을 빌리지 않는다. 작업 브랜치만 푸시한다. 훅이 막으면 대상 브랜치를 바로잡는다.
3. 같은 브랜치의 PR이 있으면 이어 쓰고, 없으면 [PR 양식](../../../.github/pull_request_template.md)으로 `main` 대상 PR을 만든다. 무엇이 달라졌는지, 따라 해 볼 경로, 확인 결과, 미확인 범위와 복구 방법을 담는다.
4. 직후 [PR 자동 리뷰](../mingle-review/SKILL.md)를 실행하고 CI를 [명령 한 번으로 기다린다](../../../docs/quality.md#ci-기다리기). 실패하면 로그와 [화면 차이](../../../docs/design/web/visual-checks.md)를 보고 요청 범위에서 고친다.
5. 협업자 PR은 [리뷰 요청 검사](../../../.github/workflows/review.yml)가 `@dhkim1522`를 지정했는지 확인하고, PR 링크와 소유자가 볼 부분을 한국어로 알린다. 병합은 소유자에게 맡긴다.

기존 PR을 이어 갈 때는 브랜치를 유지하고, 최신 main을 반영하기 전에 미완성 변경과 선행 PR을 확인한다. 공통 파일은 원본부터 통합하고 생성물은 다시 만든다. 확정 근거를 찾지 못한 화면 변경은 재확정 절차를 따른다.

## 승인과 병합

1. 승인은 소유자가 GitHub에서 직접 한다. 에이전트는 대신 등록하지 않는다. 소유자 본인 PR은 관리자 권한으로 승인 규칙만 우회한다.
2. 병합은 소유자 계정(`gh api user --jq .login`이 `dhkim1522`)으로 `pnpm run pr:check <PR 번호>` 후 `pnpm run pr:merge <PR 번호>`를 실행한다. 자동 리뷰가 통과이고 필수 검사가 성공하면 묻지 않고 병합한다. 다른 계정은 병합하지 않는다. 실패하면 우회하지 않고 원인을 고치거나 실패한 실행만 다시 돌린다.
3. 병합 명령이 시범판 배포까지 확인한다. 중단됐거나 GitHub에서 직접 병합했을 때만 `node infra/smoke.mjs https://mingle-staging-probe.onrender.com <병합된 전체 SHA>`로 확인한다. 배포를 확인하기 전에는 완료로 알리지 않는다.
4. 배포까지 확인하면 병합한 PR의 원격 브랜치를 묻지 않고 `git push origin --delete <브랜치>`로 지운다. 지우기 전에 `git ls-remote origin refs/heads/<브랜치>`의 SHA가 `gh pr view <PR 번호> --json headRefOid`와 같은지 확인하고, 다르면 지우지 않고 알린다. 이 브랜치를 기준으로 연 PR이 있으면 그 PR의 기준을 `main`으로 바꾼 뒤 지운다. 병합하지 않고 닫은 PR의 브랜치는 남긴다.
