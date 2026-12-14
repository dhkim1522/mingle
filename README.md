# 밍글 · Mingle

**대화에서 정한 일을 팀 보드와 캘린더로 연결하는 한국어 웹 그룹웨어.** 첫 도입은 한 고객사 약 40명이다. 첫 버전부터 고객사별 데이터와 권한을 분리하고, 실제 운영은 한 고객사에서 시작한다.

## 처음 참여한다면

초대를 수락한 후 이 저장소를 복제한다. Codex 또는 Claude Code에서 **Mingle 폴더 전체**를 열고 새 대화에 원하는 일을 적는다. 스킬을 따로 설치하거나 명령어를 외울 필요는 없다.

> 처음이야. 개발 환경을 확인하고 내 컴퓨터에서 밍글을 열어 줘. 로그인부터 어디를 보면 되는지 알려 줘.

> 모바일에서 업무 카드 제목이 잘려. 긴 제목으로 재현해서 고쳐 주고, 내가 확인할 수 있게 열어 줘. 아직 GitHub에 올리지는 마.

> 방금 수정한 부분만 테스트하고 PR을 열어 줘. 소유자에게 리뷰를 요청하고 링크를 알려 줘.

처음에는 앱 로그인, 폴더 신뢰 확인, 필요한 도구 설치·실행 권한을 요청받을 수 있다. 비밀번호나 인증 코드는 공식 로그인 화면에 직접 입력한다. 막히면 화면에 나온 오류에서 개인 정보와 인증값을 가리고 에이전트에게 보여 준다.

**협업자는 PR을 올리면 리뷰를 기다린다.** 새 커밋이 생기면 다시 검토를 요청한다. 최종 병합은 저장소 소유자가 담당한다. [공통 협업 규칙](AGENTS.md) · [Claude Code 시작 파일](CLAUDE.md) · [로컬 앱 안내](apps/server/README.md)

## 웹 출시 후보 검수

[검수 노트 17개 항목](tests/acceptance/feedback.html) · [동시 사용과 복구 시험](tests/acceptance/recovery.md) · [현재 동작과 화면](docs/design/screen-spec.md) · [DB 변경 009](apps/server/sql/009-release.sql)

시범 서비스에서 첫 출시 기능 8개를 검수한다. 검수 노트는 파일로 열면 같은 브라우저에만 기록을 보관한다. ‘피드백 모아 복사’로 의견을 한 번에 정리하거나 ‘전체 기록 저장’으로 Markdown을 내려받을 수 있다. 비밀번호·인증 코드와 실제 직원 정보는 남기지 않는다. 직원 도입과 실사용 환경 전환은 검수 이후 판단한다.

## 웹 시범판

[밍글 로그인](https://mingle-staging-probe.onrender.com/login) · [고객사 관리](https://mingle-staging-probe.onrender.com/admin) · [플랫폼 운영](https://mingle-staging-probe.onrender.com/platform) · [시범 환경 안내](infra/pilot.md)

[회사 발급 계정](docs/product/managed-accounts.md)으로 로그인한다. 조직 관리자는 직원에게 회사 아이디와 임시 비밀번호를 전달한다. 임시 비밀번호는 첫 로그인 때 교체한다. 플랫폼 운영자를 포함해 모든 역할이 아이디와 비밀번호로 로그인한다. [2단계 인증](docs/roadmap.md#2단계-인증-확장)은 후속 계획이다. [계정 화면 9종](docs/design/managed-accounts.html)에서 과정을 확인할 수 있다.

두 가상 회사에서 대화, 주소록, 업무·프로젝트, 캘린더, 전자결재, 근태·휴가, 인사, 관리자 설정을 사용한다. 김하늘은 모래상자 최고관리자와 인사 담당자를 겸한다. 다른 브라우저 프로필에서 이윤서로 접속하면 같은 팀에서 대화와 결재를 주고받을 수 있다. 시범판 접근 정보는 설치 기기의 `apps/server/.local/pilot/`에서만 확인한다.

## 개발과 병합

에이전트는 첫 수정 시 `pnpm run guard:install`로 이 복제본에 직접 푸시 방지 훅을 설치한다. 수동으로 개발할 때도 같은 명령을 한 번 실행한다. [화면 검토와 병합 절차](docs/design/web/visual-checks.md)에 따라 소유자가 최신 변경에 대한 리뷰와 자동 검사 결과를 각각 확인한다. GitHub 웹에서는 이 절차를 강제하지 않는다.

## 로컬 업무 앱

[실행 방법과 기능 범위](apps/server/README.md) · [로그인](http://127.0.0.1:49840/login) · [고객사 관리](http://127.0.0.1:49840/admin) · [플랫폼 운영](http://127.0.0.1:49840/platform) · [통합 검사](tests/product/check.mjs)

루트에서 `pnpm install --frozen-lockfile` 후 Docker를 실행하고 `pnpm run app:up`을 사용한다. 초기 로그인 정보는 `apps/server/.local/dev/accounts.md`에서 확인한다. 김하늘 계정으로 로그인하면 모래상자의 [대화](docs/design/phase-two/chat.png)에서 업무를 만들고 [캘린더](docs/design/phase-two/calendar.png)에서 날짜를 확인할 수 있다. 달빛정원은 최진의 별도 계정으로 확인한다.

![가상 회사의 제품팀 보드](docs/design/phase-two/board.png)

실제 회사 자료와 외부 발송은 사용하지 않는다. 운영 전 점검은 [분할표](docs/backlog.md)와 [인수 시험](tests/acceptance/README.md)에서 추적한다.

## Phase 1 · 디자인 시스템

[검토 순서와 실행법](docs/design/design-system.md) · [구성 요소 31개](apps/storybook/stories) · [114개 화면 대조표](packages/ui/src/coverage.ts) · [브라우저 검사](tests/design/studio.spec.ts)

로컬 서버에서 [대화 → 업무](http://127.0.0.1:49832/#preview/1), [디자인 토큰](http://127.0.0.1:49832/#tokens), [에셋](http://127.0.0.1:49832/#assets), [Storybook](http://127.0.0.1:49832/storybook/)을 확인한다. 아래는 구현한 대화 화면의 캡처다.

![밍글 대화 UI](docs/design/phase-one/1.png)

## Phase 0 · 배포 인프라

[인프라 비교와 사용량 계산](docs/architecture/infra-review.html) · [로컬 실행과 복원 훈련](infra/README.md) · [자동 검사](.github/workflows/infra.yml) · [시험 환경 설정](render.yaml) · [배포 설계](docs/architecture/delivery.md)

로컬과 GitHub에서 가상 자료 복원, 장애 대응과 롤백을 시험했다. [시험 서버 상태](https://mingle-staging-probe.onrender.com/health/ready)에서 배포 버전과 DB 연결을 확인한다. 비공개 파일 검증은 로그인 후 수행한다. 무료 서버가 쉬는 동안에는 첫 응답이 느릴 수 있다. 운영 배포는 별도 승인을 받는다.

## 구현 전 통합 검토

[한 번에 검토하기](docs/design/review.html#decisions) · [첫 출시 확정 사항](docs/review.md) · [업무 정책](docs/product/policies.md) · [화면과 API](docs/design/contract-map.md) · [개발 표준안](docs/architecture/engineering.md) · [작업 분할표](docs/backlog.md)

모바일 웹 출퇴근과 근태 정정 신청·검토를 첫 출시에 포함한다. 휴가 잔액은 담당 범위의 인사 담당자가 관리한다. 계정 관련 기존 시안은 검토 이력으로 보관하고 [현행 계정 설계](docs/design/managed-accounts.html)를 우선한다.

## 호스팅용 두 페이지

[서비스 랜딩](sites/landing/index.html) · [프로젝트 포트폴리오](sites/portfolio/index.html) · [호스팅 안내](sites/README.md)

각 폴더의 index.html을 브라우저로 열 수 있다. 향후 공개할 때는 선택한 사이트 폴더만 올린다. 전체 검토본과 아래 설계 문서는 내부용이다.

## 초기 통합 페이지 보관본

[초기 통합 페이지 · 48개 화면](docs/design/archive/integrated/index.html)에는 서비스 소개, 화면 시안, 기획, 디자인, 기술 설계와 실행 계획이 한 파일에 담겨 있다. 랜딩과 포트폴리오를 나누기 전 버전(`8b216d5`)을 원본 그대로 보관한다. [최초 데스크톱 시안 · 20개 화면](docs/design/archive/desktop/index.html)도 첫 버전(`a492181`) 그대로 열 수 있다.

두 파일은 서버 없이 열 수 있는 내부 기록이다. 공개용 두 사이트의 배포 폴더와 분리하고, 변경 사항은 [화면 명세](docs/design/screen-spec.md)에서 확인한다.

## 먼저 사용 흐름 보기

[제품 요구사항](docs/design/review.html#prd)　[디자인 시스템](docs/design/review.html#design)　[메신저 시안](docs/design/review.html#1)　[화면 모음](docs/design/review.html#gallery)

[검토용 프로토타입](docs/design/review.html)을 내려받아 브라우저에서 열면 114개 상태 화면을 비교할 수 있다. 외부 연결이 필요 없다. 화면 시안에서 **클릭 영역**을 켜거나 키보드 좌우 방향키를 사용한다. 제품 기획, 디자인 원칙, 확대 가능한 설계도와 실행 계획을 한 파일에서 확인한다. 기존 검토본을 보존하고 공용 UI와 조작 가능한 화면은 위 디자인 시스템에서 별도로 관리한다.

[고객사 관리](docs/design/review.html#49)는 조직, 정책, 인사와 계약을 다룬다. [플랫폼 운영](docs/design/review.html#55)은 개발자 전용이다. 고객사를 한 곳 선택하고 비밀번호를 다시 확인해 전체 데이터에 접근하는 흐름을 시연한다.

![밍글 대화 시안](docs/design/conversation.png)

| 검토할 질문 | 기획과 화면 | 서버의 책임 |
| --- | --- | --- |
| 대화 중 부탁받은 일을 다른 팀에 공개해도 되는가? | [공유 전 확인](docs/product/user-flow.md) · [업무 만들기](docs/design/review.html#2) | [원문과 업무 접근 분리](docs/architecture/access.md) |
| 보드에서 정한 마감일이 달력에도 반영되는가? | [칸반](docs/design/review.html#3) · [달력](docs/design/review.html#4) | [업무 원본과 독립 일정](docs/architecture/domain-model.md) |
| 마지막 휴가 승인과 연차 차감이 일치하는가? | [신청자와 결재자 시점](docs/design/screen-spec.md) | [트랜잭션과 복구](docs/architecture/sequences.md) |

## 검토 문서

- **제품**　[PRD·네이버웍스 비교](docs/product/prd.md) · [메뉴 구조](docs/product/ia.md) · [사용자 흐름](docs/product/user-flow.md)
- **설계**　[기술 선택과 운영](docs/architecture/system-design.md) · [ERD](docs/architecture/domain-model.md) · [시퀀스](docs/architecture/sequences.md) · [API 계약](docs/architecture/api.md) · [권한과 격리](docs/architecture/access.md)
- **구현 준비**　[OpenAPI 3.1](docs/architecture/openapi.yaml) · [PostgreSQL 물리 설계](docs/architecture/storage.md) · [데이터 이관](docs/architecture/migration.md) · [시범 비용과 배포](docs/architecture/delivery.md)
- **디자인**　[브랜드와 테마](docs/design/ui-ux.md) · [화면 명세](docs/design/screen-spec.md)
- **진행**　[단계와 병렬 작업](docs/roadmap.md) · [모델·역할 배정안](AGENTS.md) · [출시 인수 계획](tests/acceptance/README.md)

## 제품 구조

[apps/web](apps/web/README.md)은 첫 출시 웹, [apps/desktop](apps/desktop/README.md)은 후속 설치형 앱, [apps/server](apps/server/README.md)는 서버와 백그라운드 처리, [packages/contracts](packages/contracts/README.md)는 공용 계약을 맡는다. 웹 시범판은 실제 API에 연결되며 별도 디자인 검토본은 예시 데이터로만 동작한다. 웹 다음에 Windows, 이후 macOS를 준비한다.

## 검토 범위와 도입 준비

[기능별 화면 대조표](docs/design/coverage.md) · [직원 계정 발급과 복구](docs/architecture/provisioning.md) · [40명 시범 운영안](docs/product/pilot.md)

HTML은 외부 계정, 서버, 별도 라이브러리 설치 없이 실행되는 검토본이다. 화면 번호로 예시를 다시 찾을 수 있다. 후속 수정은 Markdown 기준 문서와 HTML 검토본을 함께 갱신한다.
