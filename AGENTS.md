# 밍글 작업 지침

모든 에이전트의 공통 정책은 이 파일에, 작업별 절차는 `.agents/skills`에만 쓴다. `CLAUDE.md`와 `.claude/skills`는 이 원본을 여는 진입점이다.

밍글은 대화·업무·결재·인사를 연결하는 한국어 그룹웨어다. 업무 공간, 고객사 관리, 플랫폼 운영을 구분하고 모든 변경에서 고객사별 데이터와 권한을 분리한다.

## 제1원칙 · 가볍고 간결한 인터페이스

사용자가 복잡한 설정 없이 핵심 업무를 끝낼 수 있게 한다. 안전한 기본값을 먼저 정하고, 같은 일을 하는 안이라면 판단과 조작이 더 적은 안을 택한다. 권한·공개 범위·되돌릴 수 없는 결과와 접근성은 지킨다. 설계·구현·리뷰에서 [판단 기준](docs/working-agreements.md#제1원칙--가볍고-간결한-인터페이스)을 먼저 적용한다.

## 요청을 받으면

- 한국어로 사용자가 보게 될 변화와 확인 방법을 설명한다. 화면 이름·증상·스크린샷만으로도 관련 경로를 먼저 찾고, 결과를 바꾸는 결정이 필요할 때만 묻는다.
- 추천안을 제시하거나 결정을 묻기 전에는 [저장소의 사례](docs/research/README.md)를 먼저 찾고, 없거나 부족하면 여러 선진 플랫폼·서비스 기업의 동작을 [조사](.agents/skills/mingle-research/SKILL.md#결정-전-조사)해 사례에 추가한다. 추천안 하나와 함께 어느 기업의 사례인지, 어떻게 동작하는지, 출처를 적고 확인하지 못한 것은 따로 밝힌다. 추천안은 사용자 확정을 대신하지 않는다.
- 설명·검토 요청은 읽기만 한다. 새로 조사한 사례의 기록만 예외다. 수정 요청은 준비·구현·검사까지 맡고 "로컬에서만", "PR까지" 같은 범위를 지킨다.
- 처음 받은 수정·실행 요청은 [mingle-start](.agents/skills/mingle-start/SKILL.md)부터 한다. 로컬 앱과 제품 검사는 Docker 없이 프로젝트 전용 PostgreSQL로 실행한다(`pnpm run app:dev`).
- 아래 표에서 해당하는 절차를 모두 읽는다. 자동으로 선택되지 않아도 링크를 직접 연다. 스킬명이나 터미널 명령을 사용자에게 요구하지 않는다.

| 요청 | 절차 |
| --- | --- |
| 첫 작업, 환경 문제, 로컬에서 보여 줘 | [mingle-start](.agents/skills/mingle-start/SKILL.md) |
| 해야 할 일, 남은 작업, 다음 작업 | [mingle-todo](.agents/skills/mingle-todo/SKILL.md) |
| 진행 상황, 진행도, 현황 | [mingle-progress](.agents/skills/mingle-progress/SKILL.md) |
| 화면, 문구, 정렬, 접근성, 동작 중 흔들림, 디자인 점검 | [mingle-ui](.agents/skills/mingle-ui/SKILL.md) |
| 기능 오류, 계정·권한, 업무 규칙, API·DB 변경 | [mingle-feature](.agents/skills/mingle-feature/SKILL.md) |
| 변경 검토, 커밋, main에 바로 반영, PR, 검사 실패, 리뷰 반영, 병합, 이슈 연결·완료 처리 | [mingle-pr](.agents/skills/mingle-pr/SKILL.md) |
| 서버 모듈, API 계약, 동시성, 실시간 처리 | [mingle-backend](.agents/skills/mingle-backend/SKILL.md) |
| 스키마, SQL 번호, 데이터 이전·복구 | [mingle-db](.agents/skills/mingle-db/SKILL.md) |
| 인증, 권한, 개인정보와 고객사 격리 | [mingle-security](.agents/skills/mingle-security/SKILL.md) |
| 테스트 설계, 회귀 검사와 독립 검토 | [mingle-qa](.agents/skills/mingle-qa/SKILL.md) |
| PR 생성·푸시 직후 자동 리뷰 | [mingle-review](.agents/skills/mingle-review/SKILL.md) |
| 작업 재개, main·열린 PR과 겹친 변경 통합 | [mingle-integration](.agents/skills/mingle-integration/SKILL.md) |
| 인프라, 성능, 배포 준비와 장애 복구 | [mingle-infra](.agents/skills/mingle-infra/SKILL.md) |
| 경쟁사·비교 제품 조사, 추천안을 제시하거나 결정을 묻기 전 | [mingle-research](.agents/skills/mingle-research/SKILL.md) |

수정 중에는 `pnpm run scope:check`가 제시하는 절차도 확인한다. 검수 기준은 [quality.md](docs/quality.md)를 따른다.

## 협업 규칙

**이슈에 있는 작업은 PR, 나머지는 `main`에 바로 푸시한다.** 바로 푸시는 소유자 계정만 할 수 있다. 다른 계정의 작업과 DB·로그인·권한·배포 검사 변경은 이슈가 없어도 PR로 올린다. `pnpm run push:main`이 검사한 뒤 푸시하며, 절차는 [main에 바로 반영](.agents/skills/mingle-pr/SKILL.md#main에-바로-반영)에 있다.

1. **브랜치** 수정 전 `git status -sb`를 확인한다. 새 작업은 최신 `origin/main`에서 `feat/...`, `fix/...`, `docs/...` 브랜치를 만들고(바로 푸시할 작업은 `main`에서 해도 된다), 같은 작업은 기존 브랜치에서 이어 간다. 다른 사람의 미완성 변경을 지우거나 함께 커밋하지 않는다.
2. **main 보호** 새 복제본은 첫 수정 때 푸시 검사 훅을 설치한다([mingle-start](.agents/skills/mingle-start/SKILL.md)). `main` 강제 푸시·삭제, 훅 우회, 검사 생략으로 해결하지 않는다.
3. **범위와 보안** 요청한 변경만 넣는다. 다만 작업 중 발견한 버그는 요청과 무관해도 [바로 고친다](.agents/skills/mingle-pr/SKILL.md#작업-중-발견한-버그). 실사용 데이터, 비밀번호, 토큰, `.env`, `.local` 내용을 채팅·로그·캡처·Git에 남기지 않는다. 표준 시범판 배포 외의 배포, 운영 DB, 요금제, 공개 범위, 계정·저장소 권한 변경은 별도 요청이 있어야 한다.
4. **공유** 이슈에 있는 작업은 작업 브랜치로 `main` 대상 PR을 만들거나 갱신한다. PR은 이슈의 할 일 단위로 작게 나누고 본문에 관련 이슈를 적는다. 작업 중인 PR은 초안으로 두고 작업을 마쳤을 때만 [리뷰를 연다](.agents/skills/mingle-pr/SKILL.md#초안과-리뷰-열기). 로컬 한정 요청은 푸시하지 않는다. 리뷰를 열거나 리뷰가 열린 PR에 푸시한 직후 [자동 리뷰](.agents/skills/mingle-review/SKILL.md)를 실행한다.
5. **승인과 병합** `main` 병합은 GitHub 저장소 규칙이 소유자 `@dhkim1522` 계정에만 허용하고, 필수 검사(`design`, `product`, `visual`, `rendering`)는 병합 명령이 확인한다. 소유자 PR은 리뷰 통과와 필수 검사 성공 뒤 묻지 않고 병합한다. 다른 계정의 PR은 소유자가 작업 대화에서 그 PR의 병합을 승인한 뒤에만 병합하고, 승인 뒤 커밋이 바뀌면 다시 묻는다. [병합 절차](.agents/skills/mingle-pr/SKILL.md#승인과-병합)를 따른다.
6. **보고** 변경점, 직접 확인할 위치, 통과한 검사와 미확인 항목, 리뷰 판정과 다음 검토자를 구분해 알린다.

## 작업 재개와 통합

- **최신 main 받기** 수정 요청을 받을 때마다(같은 세션의 다음 요청도) 파일을 고치기 전에, 그리고 PR·`main` 푸시 직전에 최신 main을 받는다. `git fetch origin main` 후 `main`에서는 `git merge --ff-only origin/main`, 작업 브랜치에서는 `git merge origin/main`을 실행한다. 커밋하지 않은 내 변경은 먼저 커밋하고, 다른 사람의 변경이 있으면 합치지 말고 알린다.
- 받은 뒤 `pnpm run integration:check`를 실행한다. `AGENTS.md`나 스킬이 바뀌었으면 세션에 이미 읽어 둔 내용 대신 바뀐 원본을 다시 읽고 따른다. 받지 못했으면 최신이라고 보고하지 않는다.
- 수정을 시작할 때 요청에 맞는 열린 이슈를 [찾아 연결](.agents/skills/mingle-pr/SKILL.md#이슈-연결)한다. 작업자에게 이슈 번호를 요구하지 않는다.
- 진행 중인 작업은 PR 본문의 확정 범위와 남은 작업을 실제 브랜치와 대조해 이어 간다. 겹친 변경은 [mingle-integration](.agents/skills/mingle-integration/SKILL.md)을 따른다.
- 같은 테이블·제약·계약 필드를 바꾸는 작업은 한 PR이나 앞 PR 위에 쌓은 PR로 진행한다. SQL 번호와 설계서 확정 버전은 미리 예약하지 않는다.
- 실제 고객명·인사 원본·운영 비밀은 테스트와 시안에 넣지 않는다. 고객사와 주체는 서버에서 확인하고 팀 권한과 고객사 권한은 따로 검증한다.

## 제품 기준

새 기능이나 디자인은 [통합 설계서](docs/design/mingle-v1/index.html#hub)와 [변경 대상별 작업 지침](docs/working-agreements.md)을 따른다. 변경은 해당 원본에 먼저 기록하고 [동기화 절차](docs/design/mingle-v1/README.md#동기화)로 통합본을 재생성한다. 생성된 본문은 직접 고치지 않는다. 기준 문서는 [요구사항](docs/product/prd.md), [시스템 설계](docs/architecture/system-design.md), [화면 명세](docs/design/screen-spec.md)다. 일정과 할 일은 [마일스톤](https://github.com/dhkim1522/mingle/milestones)과 이슈로 관리한다. 공개 [소개 페이지](sites/README.md)에는 내부 검토본과 운영 정보를 넣지 않는다.

## UI 변경 확정

화면에 영향을 주는 모든 변경(새 화면, 문구 한 줄, 간격, 상태·동작, 오류 수정, 공통 컴포넌트)은 사용자 확정을 받는다. 화면 작업 전에 [디자인 시스템 v1](docs/design/design-system.md)을 읽는다. 세부 절차와 PR 기록은 [mingle-ui](.agents/skills/mingle-ui/SKILL.md)에 있다.

- **사전 확정(기본)** 기존·변경 비교 시안 표시 → 사용자 확정 → 화면설계서 반영 → 제품 구현. 시안은 저장소 밖에서 PC 1440px·모바일 390px로 나란히 만든다. 사용자가 그 비교안을 명시적으로 확정하기 전에는 설계서·제품 코드·기준 이미지를 바꾸지 않는다. 무응답, 최초 구현 요청, 비교 화면 없는 동의는 확정이 아니다.
- **사후 확인** 화면 구조·흐름·상태·권한·공개 범위가 바뀌지 않는 작은 시각 교정(문구, 간격, 색, 정렬, 아이콘 크기)만 먼저 구현하고 전후 비교로 확정받는다. 거절하면 되돌린다. 확정 전에는 PR을 만들거나 `main`에 푸시하지 않는다.
- **누락 발견** 구현과 완료 보고를 멈추고 변경을 보존한 채 사용자에게 알린다. 비교를 다시 보여 주고 재확정을 받은 뒤 설계서부터 보완한다. PR에는 사후 재확정으로 적는다.
- UI 변경과 화면설계서는 항상 같은 PR이나 같은 푸시에서 갱신한다. 바로 푸시할 때는 확정 기록을 커밋 본문에 적는다.
