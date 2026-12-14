# 밍글 · Mingle

**[배포된 밍글 열기](https://mingle-staging-probe.onrender.com/login)**　·　[첫 작업](#처음-참여한다면)　·　[로컬 실행](#로컬에서-실행하기)　·　[문제 해결](#실행이-안-될-때)　·　[PR 보내기](#변경을-공유하는-방법)

밍글은 팀 대화에서 나온 일을 담당자와 마감일이 있는 업무로 만들고, 보드와 캘린더에서 함께 관리하는 한국어 웹 그룹웨어다. 결재, 근태·휴가, 인사도 한 계정으로 이용한다. 첫 도입 대상은 약 40명 규모의 회사다. 한 서비스에서 여러 고객사를 지원할 수 있도록 회사별 데이터와 접근 권한을 분리한다.

## 배포 링크

브라우저에서 바로 열리는 **웹 시범판**이다. 처음에는 [로그인](https://mingle-staging-probe.onrender.com/login)에서 시작한다. 서버가 쉬고 있었다면 첫 화면이 늦게 열릴 수 있다.

| 화면 | 누가 사용하는가 | 확인할 수 있는 일 |
| --- | --- | --- |
| [업무 공간](https://mingle-staging-probe.onrender.com/app) | 구성원 | 대화와 주소록, 프로젝트 보드, 캘린더, 전자결재, 출퇴근과 휴가 신청 |
| [고객사 관리](https://mingle-staging-probe.onrender.com/admin) | 조직 관리자·인사 담당자 | 권한에 따라 조직과 계정, 회사 정책, 인사·계약 및 휴가 잔액 관리 |
| [플랫폼 운영](https://mingle-staging-probe.onrender.com/platform) | 플랫폼 운영자 | 고객사 선택과 운영 관리 |

**시범판 계정은 담당자에게 별도로 받는다.** GitHub 초대는 소스코드 접근용이다. 밍글은 회사가 발급한 아이디와 비밀번호로 로그인하며, 임시 비밀번호는 처음 로그인할 때 바꾼다. 시범판에는 가상 자료만 사용한다. [서버 상태](https://mingle-staging-probe.onrender.com/health/ready) · [시범 환경 안내](infra/pilot.md) · [계정 정책](docs/product/managed-accounts.md)

## 처음 참여한다면

초대를 수락한 후 이 저장소를 복제한다. Codex 또는 Claude Code에서 **Mingle 폴더 전체**를 열고 새 대화에 원하는 일을 적는다. 스킬을 따로 설치하거나 명령어를 외울 필요는 없다.

> 처음이야. 개발 환경을 확인하고 내 컴퓨터에서 밍글을 열어 줘. 로그인부터 어디를 보면 되는지 알려 줘.

> 모바일에서 업무 카드 제목이 잘려. 긴 제목으로 재현해서 고쳐 주고, 내가 확인할 수 있게 열어 줘. 아직 GitHub에 올리지는 마.

> 방금 수정한 부분만 테스트하고 PR을 열어 줘. 소유자에게 리뷰를 요청하고 링크를 알려 줘.

처음에는 앱 로그인, 폴더 신뢰 확인, 필요한 도구 설치·실행 권한을 요청받을 수 있다. 비밀번호나 인증 코드는 공식 로그인 화면에 직접 입력한다. 막히면 화면에 나온 오류에서 개인 정보와 인증값을 가리고 에이전트에게 보여 준다.

**협업자는 PR을 올리면 리뷰를 기다린다.** 새 커밋이 생기면 다시 검토를 요청한다. 최종 병합은 저장소 소유자가 담당한다. [공통 협업 규칙](AGENTS.md) · [Claude Code 시작 파일](CLAUDE.md) · [로컬 앱 안내](apps/server/README.md)

## 로컬에서 실행하기

에이전트에게 실행을 맡겼다면 아래 준비와 실행은 건너뛰고 [로그인과 첫 확인](#로그인과-첫-확인)으로 이동한다. 직접 실행하는 경우 프로젝트 폴더에서 터미널을 연다.

### 준비와 첫 실행

- **저장소**　GitHub 초대를 수락한다. 이미 복제했다면 그 폴더를 쓴다. 처음이라면 GitHub Desktop의 **Clone repository**에서 `dhkim1522/Mingle`을 선택하거나 아래 두 줄을 실행한다.
- **개발 도구**　[Node.js 24.24.0](https://nodejs.org/), [pnpm 12.29.0](https://pnpm.io/installation), Docker Compose v2 이상을 사용한다. 기준 버전은 [.node-version](.node-version)과 [package.json](package.json)에 있다. [Docker Desktop](https://www.docker.com/products/docker-desktop/) 등을 실행하고 엔진이 준비될 때까지 기다린다.

```sh
git clone https://github.com/dhkim1522/Mingle.git
cd Mingle
```

`package.json`과 `AGENTS.md`가 보이는 폴더에서 실행한다. 첫 줄은 이 복제본에서만 `main` 직접 푸시를 막는다. 기존 Git 훅과 충돌하면 덮어쓰지 말고 소유자에게 알린다.

```sh
node scripts/push-guard.mjs install
pnpm install --frozen-lockfile
pnpm run app:up
```

화면에 `Mingle http://127.0.0.1:49840`이 표시되면 준비가 끝난다. **실행한 터미널을 열어 둔 채** 브라우저로 이동한다. DB와 테스트 메일 서비스는 Docker에서 실행된다.

### 로그인과 첫 확인

먼저 프로젝트 폴더의 `apps/server/.local/dev/accounts.md`에서 가상 계정을 확인한다. [로컬 로그인](http://127.0.0.1:49840/login) 화면에 해당 아이디와 비밀번호를 입력한다. 숨김 폴더라면 편집기의 파일 열기에서 경로를 입력한다. 이 파일의 비밀번호는 채팅, 스크린샷, PR에 남기지 않는다.

1. **김하늘**로 [업무 공간](http://127.0.0.1:49840/app)에 로그인한다. [대화](docs/design/phase-two/chat.png)에서 메시지로 업무를 만들고 담당자와 마감일을 정한다. 제품팀 보드와 [캘린더](docs/design/phase-two/calendar.png)에 반영되는지 확인한다.
2. **이윤서**로 다른 브라우저 프로필에서 로그인해 휴가를 신청한다. 김하늘의 결재 화면에서 해당 신청을 확인한다.
3. 조직 설정은 김하늘로 [고객사 관리](http://127.0.0.1:49840/admin)에서 확인한다. 다른 회사의 최진 계정과 [플랫폼 운영](http://127.0.0.1:49840/platform) 전용 계정은 각각 접근 범위가 다르다.

![가상 회사의 제품팀 업무 보드](tests/visual/linux-x64/board-1440.png)

### 종료와 다시 실행

앱을 실행한 터미널에서 **Ctrl+C**로 웹 서버를 멈춘 뒤 `pnpm run app:down`으로 개발용 컨테이너를 내린다. 개발 DB와 계정 파일은 유지된다. 다음에는 Docker를 켜고 `pnpm run app:up`을 실행한다. 잠금 파일이 바뀌었다면 의존성 설치를 먼저 반복한다.

### 디자인만 볼 때

| 목적 | 실행 방법 | 열 곳 |
| --- | --- | --- |
| 설치 없이 화면 흐름 보기 | 복제한 파일을 브라우저에서 열기 | [검토용 HTML](docs/design/review.html) |
| 화면과 스타일 수정 | 의존성 설치 후 `pnpm run dev` | [디자인 시안](http://127.0.0.1:49830/) |
| 공통 컴포넌트 확인 | `pnpm run build` 완료 후 `pnpm run preview` | [디자인 시스템](http://127.0.0.1:49832/) · [Storybook](http://127.0.0.1:49832/storybook/) |

시안은 예시 데이터로 동작한다. 실제 로그인과 저장을 확인하려면 위의 `app:up`을 사용한다.

## 실행이 안 될 때

| 증상 | 먼저 확인할 것 |
| --- | --- |
| 복제할 때 저장소가 보이지 않음 | 초대를 수락한 GitHub 계정으로 로그인했는지 확인한다. |
| `pnpm`을 찾지 못하거나 버전 전환에 실패함 | Node와 npm이 있다면 `npm exec --yes --package=pnpm@12.29.0 -- pnpm install --frozen-lockfile`을 쓴다. 실행은 `npm exec --yes --package=pnpm@12.29.0 -- pnpm run app:up`으로 진행한다. |
| Docker 연결 오류 | Docker 엔진이 켜져 있고 `docker compose version`이 실행되는지 확인한다. |
| 로컬 페이지가 열리지 않음 | 서버 준비 문구, 실행 중인 터미널, 주소 `127.0.0.1:49840`을 확인한다. 포트가 사용 중이면 다른 앱을 임의 종료하지 않는다. |
| 로그인이 안 되거나 계정 파일이 없음 | 시범판과 로컬 주소를 구분한다. 로컬 계정은 DB 초기화가 성공하면 생성된다. 기존 DB나 계정 파일을 지우지 말고 [로컬 앱 안내](apps/server/README.md)를 확인한다. |

## 변경을 공유하는 방법

코드를 수정한 뒤 에이전트에게 “수정한 부분만 확인해서 PR을 열어 줘”라고 요청하면 된다. PR은 작업 내용을 원본에 반영하기 전에 검토를 요청하는 글이다.

1. 최신 `main`에서 작업 브랜치를 만든다. 한 가지 수정과 그에 필요한 테스트를 묶는다.
2. 로컬에서 변경을 확인한 후 작업 브랜치로 푸시하고 `main` 대상 PR을 연다. [PR 양식](.github/pull_request_template.md)에 확인 경로와 미검증 항목을 적는다.
3. **협업자는 `@dhkim1522`에게 리뷰를 요청하고 직접 병합하지 않는다.** 수정 커밋을 올리면 다시 리뷰를 요청한다. GitHub Free 비공개 저장소에서 이 순서는 팀이 지키는 약속이다.
4. 소유자는 최신 변경에 대한 승인과 [GitHub Actions](https://github.com/dhkim1522/Mingle/actions) 결과를 각각 확인한 뒤 [병합 절차](docs/design/web/visual-checks.md)를 따른다.

| 자동 검사 | 확인 범위 | 로컬에서 확인할 때 |
| --- | --- | --- |
| [design](.github/workflows/design-system.yml) | 컴포넌트, 디자인 기준, Storybook | `pnpm run check` |
| [product](.github/workflows/product.yml) | 기능, 고객사 격리, 배포 이미지, 안내 문서와 스킬 연결 | `pnpm run test:guards`, `pnpm run test:functional` |
| [visual](.github/workflows/product.yml) | [화면 배치, 접근성, 스크린샷 차이](docs/design/web/visual-checks.md) | `pnpm run test:visual` |

브라우저 검사에는 `pnpm exec playwright install --only-shell chromium`이 필요하다. 로컬에서 기능 검사와 화면 검사는 테스트 DB를 공유하므로 순서대로 실행한다. [전체 기능 검사 코드](tests/product/check.mjs) · [설계와 화면 기준](docs/design/screen-spec.md)

## 프로젝트 구조

| 위치 | 담당 영역 |
| --- | --- |
| [apps/web](apps/web/README.md) · [제품 화면](apps/web/src/product) | React·TypeScript 웹 앱, 사용자와 관리자 화면 |
| [apps/server](apps/server/README.md) · [DB 변경 이력](apps/server/sql) | NestJS API, 실시간 통신, PostgreSQL |
| [packages](packages) | 공통 UI, 아이콘, 디자인 토큰, 테마와 [API 타입](packages/contracts/README.md) |
| [tests](tests) · [infra](infra/README.md) | 기능·화면·인수 검사, 개발 인프라와 복구 훈련 |
| [docs](docs) · [sites](sites/README.md) | 기획·설계 문서와 별도 호스팅용 페이지 |
| [apps/desktop](apps/desktop/README.md) | 후속 Windows·macOS 앱 계획 |

## 더 알아보기

- **제품**　[PRD·네이버웍스 비교](docs/product/prd.md) · [메뉴 구조](docs/product/ia.md) · [사용자 흐름](docs/product/user-flow.md)
- **설계**　[기술 선택과 운영](docs/architecture/system-design.md) · [ERD](docs/architecture/domain-model.md) · [시퀀스](docs/architecture/sequences.md) · [API 계약](docs/architecture/api.md) · [권한과 격리](docs/architecture/access.md)
- **구현 준비**　[OpenAPI 3.1](docs/architecture/openapi.yaml) · [PostgreSQL 물리 설계](docs/architecture/storage.md) · [데이터 이관](docs/architecture/migration.md) · [시범 비용과 배포](docs/architecture/delivery.md)
- **디자인**　[브랜드와 테마](docs/design/ui-ux.md) · [화면 명세](docs/design/screen-spec.md)
- **진행**　[단계와 병렬 작업](docs/roadmap.md) · [공동 작업 지침](AGENTS.md) · [출시 인수 계획](tests/acceptance/README.md)

<details>
<summary>웹 시범판 검수와 도입 준비</summary>

[검수 노트 17개 항목](tests/acceptance/feedback.html) · [동시 사용과 복구 시험](tests/acceptance/recovery.md) · [현재 동작과 화면](docs/design/screen-spec.md) · [최근 DB 변경 내역](apps/server/sql)

시범 서비스에서 첫 출시 기능 8개를 검수한다. 검수 노트는 파일로 열면 같은 브라우저에만 기록을 보관한다. ‘피드백 모아 복사’로 의견을 한 번에 정리하거나 ‘전체 기록 저장’으로 Markdown을 내려받을 수 있다. 비밀번호·인증 코드와 실제 직원 정보는 남기지 않는다. 직원 도입과 실사용 환경 전환은 검수 이후 판단한다.

[회사 발급 계정 화면](docs/design/managed-accounts.html) · [2단계 인증 확장 계획](docs/roadmap.md#2단계-인증-확장) · [기능별 화면 대조표](docs/design/coverage.md) · [직원 계정 발급과 복구](docs/architecture/provisioning.md) · [40명 시범 운영안](docs/product/pilot.md)

</details>

<details>
<summary>디자인 시스템과 배포 인프라</summary>

### 디자인 시스템

[검토 순서와 실행법](docs/design/design-system.md) · [구성 요소 31개](apps/storybook/stories) · [114개 화면 대조표](packages/ui/src/coverage.ts) · [브라우저 검사](tests/design/studio.spec.ts)

로컬 서버에서 [대화 → 업무](http://127.0.0.1:49832/#preview/1), [디자인 토큰](http://127.0.0.1:49832/#tokens), [에셋](http://127.0.0.1:49832/#assets), [Storybook](http://127.0.0.1:49832/storybook/)을 확인한다. 아래는 구현한 대화 화면의 캡처다.

![밍글 대화 UI](docs/design/phase-one/1.png)

### 배포 인프라

[인프라 비교와 사용량 계산](docs/architecture/infra-review.html) · [로컬 실행과 복원 훈련](infra/README.md) · [자동 검사](.github/workflows/infra.yml) · [시험 환경 설정](render.yaml) · [배포 설계](docs/architecture/delivery.md)

로컬과 GitHub에서 가상 자료 복원, 장애 대응과 롤백을 시험했다. [시험 서버 상태](https://mingle-staging-probe.onrender.com/health/ready)에서 배포 버전과 DB 연결을 확인한다. 비공개 파일 검증은 로그인 후 수행한다. 무료 서버가 쉬는 동안에는 첫 응답이 느릴 수 있다. 운영 배포는 별도 승인을 받는다.

</details>

<details>
<summary>제품 기획, 화면 시안, 이전 검토본과 호스팅 자료</summary>

### 구현 전 통합 검토

[한 번에 검토하기](docs/design/review.html#decisions) · [첫 출시 확정 사항](docs/review.md) · [업무 정책](docs/product/policies.md) · [화면과 API](docs/design/contract-map.md) · [개발 표준안](docs/architecture/engineering.md) · [작업 분할표](docs/backlog.md)

모바일 웹 출퇴근과 근태 정정 신청·검토를 첫 출시에 포함한다. 휴가 잔액은 담당 범위의 인사 담당자가 관리한다. 계정 관련 기존 시안은 검토 이력으로 보관하고 [현행 계정 설계](docs/design/managed-accounts.html)를 우선한다.

### 호스팅용 두 페이지

[서비스 랜딩](sites/landing/index.html) · [프로젝트 포트폴리오](sites/portfolio/index.html) · [호스팅 안내](sites/README.md)

각 폴더의 index.html을 브라우저로 열 수 있다. 향후 공개할 때는 선택한 사이트 폴더만 올린다. 전체 검토본과 아래 설계 문서는 내부용이다.

### 초기 통합 페이지 보관본

[초기 통합 페이지 · 48개 화면](docs/design/archive/integrated/index.html)에는 서비스 소개, 화면 시안, 기획, 디자인, 기술 설계와 실행 계획이 한 파일에 담겨 있다. 랜딩과 포트폴리오를 나누기 전 버전(`8b216d5`)을 원본 그대로 보관한다. [최초 데스크톱 시안 · 20개 화면](docs/design/archive/desktop/index.html)도 첫 버전(`a492181`) 그대로 열 수 있다.

두 파일은 서버 없이 열 수 있는 내부 기록이다. 공개용 두 사이트의 배포 폴더와 분리하고, 변경 사항은 [화면 명세](docs/design/screen-spec.md)에서 확인한다.

### 먼저 사용 흐름 보기

[제품 요구사항](docs/design/review.html#prd)　[디자인 시스템](docs/design/review.html#design)　[메신저 시안](docs/design/review.html#1)　[화면 모음](docs/design/review.html#gallery)

[검토용 프로토타입](docs/design/review.html)을 내려받아 브라우저에서 열면 114개 상태 화면을 비교할 수 있다. 외부 연결이 필요 없다. 화면 시안에서 **클릭 영역**을 켜거나 키보드 좌우 방향키를 사용한다. 제품 기획, 디자인 원칙, 확대 가능한 설계도와 실행 계획을 한 파일에서 확인한다. 기존 검토본을 보존하고 공용 UI와 조작 가능한 화면은 위 디자인 시스템에서 별도로 관리한다.

[고객사 관리](docs/design/review.html#49)는 조직, 정책, 인사와 계약을 다룬다. [플랫폼 운영](docs/design/review.html#55)은 개발자 전용이다. 고객사를 한 곳 선택하고 비밀번호를 다시 확인해 전체 데이터에 접근하는 흐름을 시연한다.

![밍글 대화 시안](docs/design/conversation.png)

| 검토할 질문 | 기획과 화면 | 서버의 책임 |
| --- | --- | --- |
| 대화 중 부탁받은 일을 다른 팀에 공개해도 되는가? | [공유 전 확인](docs/product/user-flow.md) · [업무 만들기](docs/design/review.html#2) | [원문과 업무 접근 분리](docs/architecture/access.md) |
| 보드에서 정한 마감일이 달력에도 반영되는가? | [칸반](docs/design/review.html#3) · [달력](docs/design/review.html#4) | [업무 원본과 독립 일정](docs/architecture/domain-model.md) |
| 마지막 휴가 승인과 연차 차감이 일치하는가? | [신청자와 결재자 시점](docs/design/screen-spec.md) | [트랜잭션과 복구](docs/architecture/sequences.md) |

</details>
