# 개발 표준

[제품 범위](../product/prd.md) · [시스템 구성](system-design.md) · [API 계약](api.md) · [저장 구조](storage.md) · [인수 기준](../../tests/acceptance/README.md)

OpenAPI를 먼저 작성하고 NestJS, PostgreSQL, Drizzle과 직접 쓴 SQL로 구현한다. 화면은 React 한 벌로 만들어 웹과 앱이 함께 쓴다. 검증은 GitHub Actions에서 한다.

## 사용하는 버전

버전의 원본은 `package.json`과 `pnpm-lock.yaml`이다. 아래는 함께 맞춰야 하는 조합이다.

| 구간 | 버전 | 함께 지킬 조건 |
| --- | --- | --- |
| 실행 환경 | Node.js 24.24.0 · pnpm 12.29.0 | 개발, CI, 서버 빌드에 같은 Node 버전을 쓴다. |
| 타입과 계약 | TypeScript 5.9.3 · openapi-typescript 7.13.0 | 타입 생성기가 TypeScript 5 계열을 요구하므로 함께 올린다. |
| 웹 | React 19.3.1 · Vite 8.4.2 · Tailwind CSS 4.3.5 · Radix UI 1.8.4 | React와 React DOM은 같은 버전으로 고정한다. |
| 컴포넌트 문서 | Storybook 11.0.5 | 웹과 같은 컴포넌트를 불러온다. |
| 서버 | NestJS 12.6.3 · Express 5.3.0 · ws 8.23.2 | NestJS의 common, core, platform-express를 같은 버전으로 맞춘다. |
| DB | PostgreSQL 17 · Drizzle ORM 0.45.4 · pg 8.23.1 | 스키마는 SQL 파일로 관리한다. CI의 DB 이미지는 해시로 고정한다. |
| 앱 | Tauri 2.13.1(Windows) · Capacitor 9.2.0(iPhone, Android) | 화면은 웹과 같은 것을 쓴다. |
| 검사와 시험 | Biome 2.6.11 · Playwright 1.66.0 · Node 내장 시험 도구 | 형식과 린트, 단위 시험, 브라우저 시험 순으로 확인한다. |

로컬 앱과 제품 검사는 Docker 없이 프로젝트 전용 PostgreSQL로 실행한다.

[서버 실행 방법](../../apps/server/README.md) · [디자인 시스템](../design/design-system.md)

## 작업 공간과 책임

루트 pnpm 워크스페이스에 제품 앱과 공용 패키지를 묶는다. 패키지 이름은 `@mingle/web`, `@mingle/server`, `@mingle/contracts`처럼 정한다. 공개 소개 사이트와 내부 시안은 제품 빌드에 넣지 않는다.

| 위치 | 책임과 의존 방향 |
| --- | --- |
| `docs/architecture/openapi.yaml` → `packages/contracts` | OpenAPI 원본에서 HTTP 타입을 생성한다. 생성물은 직접 고치지 않는다. 소켓 이벤트는 [이벤트 계약](api.md)과 맞춘다. |
| `packages/design-tokens` · `themes` · `icons` · `ui` · `assets` | 색과 간격, 테마, 아이콘, 공통 컴포넌트, 로고와 앱 연결 화면을 둔다. |
| `apps/web` | `/login`, `/app`, `/admin` 화면을 둔다. 화면 → 기능 → 계약 기반 요청 순으로 호출하고 운영자와 직원의 세션, 캐시를 나눈다. |
| `apps/server` | HTTP, 소켓, 워커와 업무 규칙을 둔다. DB 스키마는 `apps/server/sql`의 번호순 SQL이다. |
| `apps/storybook` | 공통 컴포넌트를 상태별로 보여 준다. |
| `apps/desktop` | Tauri로 웹 화면을 Windows 앱에 담는다. 설치, 업데이트와 기기 기능만 두고 업무 기능은 넣지 않는다. |
| `apps/mobile` | Capacitor로 웹 화면을 iPhone과 Android 앱에 담는다. 기기 기능만 두고 업무 기능은 넣지 않는다. 앱을 열 때와 연결에 실패했을 때는 `packages/assets/app`을 보여 준다. |
| `tests/product` · `tests/design` | 두 가상 회사로 하는 기능 시험과 UI 시험을 둔다. 사람이 확인할 인수 기준은 `tests/acceptance`에 있다. |

웹은 `apps/web/src/product/device.ts`로만 기기 기능을 부른다.

## 코드와 이름 규칙

- **이름**　파일과 폴더는 `kebab-case`, 컴포넌트와 타입은 `PascalCase`, 함수·JSON·operationId는 `camelCase`, DB 열은 `snake_case`를 쓴다. 업무 마감일은 API에서 `dueOn`, DB에서 `due_on`이다.
- **날짜와 시각 필드**　새 필드의 이름은 날짜 `On`, 시각 `At`, 시간량 `Minutes`로 끝낸다. 이미 공개한 필드는 계약의 이름을 따른다.
- **입출력**　엄격한 타입 검사를 켠다. 외부 입력은 실행할 때도 검사하고 응답 필드를 명시한다. DB 행 전체를 응답으로 보내지 않는다.
- **오류와 로그**　오류는 코드와 요청 ID로 추적한다. 인증 값, 대화와 인사 본문은 로그에 남기지 않는다.
- **회사와 권한**　서버가 확인한 소속이나 회사 선택 기록만 쓰고, 한 요청은 같은 회사의 트랜잭션에서 처리한다. 원장, 감사 기록과 실시간 이벤트는 업무 변경과 함께 확정한다.
- **실시간**　소켓에는 변경 식별자만 보내고 원문은 권한을 확인한 뒤 REST로 다시 읽는다.

이중 전송, 버전 충돌과 권한 회수는 [처리 순서](sequences.md)를 따른다.

## 변경과 병합

- **브랜치**　최신 `origin/main`에서 `feat/`, `fix/`, `docs/`로 시작하는 짧은 브랜치를 만든다.
- **PR과 바로 푸시**　이슈에 있는 작업은 PR로 올린다. 나머지는 소유자 계정만 `pnpm run push:main`으로 `main`에 바로 푸시한다. DB, 로그인, 권한, 배포 검사 변경과 다른 계정의 작업은 이슈가 없어도 PR로 올린다.
- **PR 크기**　이슈의 할 일 단위로 작게 나눈다. 같은 테이블, 제약이나 계약 필드를 바꾸는 작업은 한 PR이나 앞 PR 위에 쌓은 PR로 진행한다.
- **PR 본문**　관련 이슈, 바뀐 동작, 실행한 검사와 확인하지 못한 항목을 적는다. 화면 변경은 전후를 비교하고 가상 자료만 쓴다.
- **검토**　작업 중에는 초안으로 두고, 마치면 리뷰를 연다. 작성 맥락이 없는 검토자가 실패 경로와 권한을 다시 확인한다.
- **병합**　필수 검사 `design`, `product`, `visual`, `rendering`이 통과하면 소유자 계정이 커밋 하나로 합쳐 병합한다. `main` 강제 푸시와 훅 우회는 하지 않는다.
- **DB 이전**　이미 적용한 SQL 파일은 고치지 않고 새 번호의 파일로 바꾼다. 번호는 미리 예약하지 않는다.

[저장소 작업 지침](../../AGENTS.md) · [PR과 병합 절차](../../.agents/skills/mingle-pr/SKILL.md)

## 재현 가능한 빌드와 완료 기준

- **버전 잠금**　직접 의존성은 정확한 버전으로 적고 `pnpm-lock.yaml` 하나를 함께 쓴다. CI는 잠금 파일을 바꾸지 않는 설치만 허용한다. GitHub Actions는 전체 커밋 SHA로, DB 이미지는 내용 해시로 고정한다.
- **업데이트**　일반 패치는 월별 PR로, 보안 수정은 영향을 확인하는 대로 별도 PR로 올린다. 주요 버전은 한 묶음씩 바꾸고 계약 생성 차이, DB 이전, 이전 버전 복귀를 확인한다. Playwright를 올릴 때는 대응하는 브라우저 변경도 포함한다.
- **완료 기준**　계약, 타입, 린트, 빌드와 단위 시험을 통과한다. DB 변경은 빈 DB와 직전 스키마에서 각각 이전해 본다. 바꾼 흐름은 정상, 권한 거부, 충돌, 재접속 중 해당하는 경로를 브라우저로 확인한다.
- **출시 기준**　인수 시험과 40명·120명 동시 접속 시험, 복구 시험을 거친다. 권한 밖 노출, 메시지 유실, 휴가 이중 차감은 한 건도 허용하지 않는다.

[검수 기준](../quality.md) · [접근 권한과 격리 시험](access.md) · [배포 설계](delivery.md)
