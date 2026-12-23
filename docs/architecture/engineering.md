# 개발 표준과 버전 선정안

[제품 범위](../product/prd.md) · [시스템 구성](system-design.md) · [API 계약](api.md) · [저장 구조](storage.md) · [인수 기준](../../tests/acceptance/README.md)

**확정한 방향**　웹부터 제공하고 Windows, macOS 순으로 확장한다. OpenAPI를 먼저 작성하고 NestJS, PostgreSQL, Drizzle과 SQL을 사용한다. GitHub Actions로 검증하고 운영 배포는 별도 승인을 받는다.

**이번 검토에서 정할 내용**　아래 버전, 작업 공간, 이름 규칙과 병합 방식은 제안이다. 2026년 12월 13일 기준 공식 배포 기록과 패키지의 실행 환경·동반 패키지 요구 조건을 대조했다. Phase 1에서 웹, TypeScript, Storybook, Playwright와 pnpm 워크스페이스를 [실제 빌드와 UI 검사](../design/design-system.md)로 확인했다. Phase 2 [로컬 앱](../../apps/server/README.md)에서는 NestJS와 Express, PostgreSQL 17, Drizzle, pg, openapi-typescript를 함께 빌드한다. 소켓은 HTTP 서버에서 ws로 직접 처리한다. SQL 파일로 스키마를 관리하고 Node와 Playwright로 통합 검사한다. 아래 표에서 구현과 다른 도구는 검토 후보로 유지한다.

## 첫 웹 버전의 조합

| 구간 | 제안 버전과 근거 | 같이 확인할 조건 |
| --- | --- | --- |
| 실행 환경 | [Node.js 24.24.0 LTS](https://nodejs.org/en/blog/release/v24.24.0) · [pnpm 12.29.0](https://registry.npmjs.org/pnpm/12.29.0) | 개발·CI·서버 빌드에 같은 Node 버전을 쓴다. 아래 Vite, NestJS, Vitest의 Node 조건이 모두 맞는다. |
| 타입과 계약 | [TypeScript 5.9.3](https://registry.npmjs.org/typescript/5.9.3) · [openapi-typescript 7.13.0](https://registry.npmjs.org/openapi-typescript/7.13.0) | 타입 생성기가 TypeScript 5 계열을 요구한다. 두 패키지는 함께 검토한다. |
| 웹 | [React 19.3.1](https://registry.npmjs.org/react/19.3.1) · [React DOM 19.3.1](https://registry.npmjs.org/react-dom/19.3.1) · [Vite 8.4.2](https://registry.npmjs.org/vite/8.4.2) · [React 플러그인 6.3.1](https://registry.npmjs.org/@vitejs%2fplugin-react/6.3.1) | React와 DOM을 같은 버전으로 고정한다. 플러그인은 Vite 8을 지원한다. |
| 서버 | [NestJS Core 12.6.3](https://registry.npmjs.org/@nestjs%2fcore/12.6.3) · [Express 어댑터](https://registry.npmjs.org/@nestjs%2fplatform-express/12.6.3) · [WS 어댑터](https://registry.npmjs.org/@nestjs%2fplatform-ws/12.6.3) | common·core·websockets·두 어댑터는 12.6.3으로 맞춘다. RxJS 7.8.2와 reflect-metadata 0.2.2를 함께 사용한다. |
| DB | [PostgreSQL 17.12](https://www.postgresql.org/docs/release/17.12/) · [Drizzle ORM 0.45.4](https://registry.npmjs.org/drizzle-orm/0.45.4) · [Drizzle Kit 0.31.11](https://registry.npmjs.org/drizzle-kit/0.31.11) · [pg 8.23.1](https://registry.npmjs.org/pg/8.23.1) | [node-postgres 연결](https://orm.drizzle.team/docs/get-started-postgresql)을 쓴다. ORM의 pg 8 이상 조건을 충족한다. 관리형 DB를 정하면 제공 버전을 확인하고 그 주 버전으로 이전 시험을 반복한다. |
| 검사와 시험 | [Biome 2.6.11](https://registry.npmjs.org/@biomejs%2fbiome/2.6.11) · [Vitest 5.1.2](https://registry.npmjs.org/vitest/5.1.2) · [Playwright Test 1.66.0](https://registry.npmjs.org/@playwright%2ftest/1.66.0) | 형식·린트, 단위 시험, 브라우저 인수 시험 순이다. Vitest의 Vite 8·Node 24 지원 범위를 확인했다. |

## 작업 공간과 책임

루트 [pnpm 워크스페이스](https://pnpm.io/workspaces)에 제품 앱과 공용 패키지, 인수 시험을 묶는다. 패키지 이름은 `@mingle/web`, `@mingle/server`, `@mingle/contracts`처럼 정한다. 공개 소개 사이트와 내부 시안을 제품 빌드에 포함하지 않는다.

| 위치 | 책임과 의존 방향 |
| --- | --- |
| `docs/architecture/openapi.yaml` → `packages/contracts` | [OpenAPI 원본](openapi.yaml)에서 HTTP 타입을 생성한다. 소켓 이벤트는 [이벤트 계약](api.md)의 예시와 일치시킨다. 생성물은 직접 수정하지 않는다. |
| `apps/web` | `/login`에서 인증한 뒤 `/app`과 `/admin`으로 나누고 화면 → 기능 → 계약 기반 요청 순으로 호출한다. 운영자 세션·캐시와 직원 세션·캐시를 분리한다. |
| `apps/server` | 모듈마다 HTTP·소켓·워커 진입부 → 업무 서비스 → 도메인 규칙 순으로 호출한다. DB와 파일 처리는 저장소 구현에 둔다. 다른 모듈의 변경은 공개 서비스로만 요청한다. |
| `tests/acceptance` | 실제 웹과 서버를 통해 역할별 동작을 검증한다. 두 가상 회사의 데이터 준비와 정리 절차를 함께 관리한다. |
| `apps/desktop` | Tauri 2로 웹 화면을 담는다. 설치·서명·알림·업데이트는 OS별 검증을 거쳐 버전을 선정한다. 업무 기능은 넣지 않는다. |
| `apps/mobile` | Capacitor 9로 웹 화면을 iPhone·Android 앱에 담는다. 여백, 뒤로 가기, 첨부 선택과 저장만 두고 업무 기능은 넣지 않는다. 앱을 열 때와 연결에 실패했을 때는 `packages/assets/app`을 보여 준다. 웹은 `device.ts`로만 기기 기능을 부른다. |

## 코드와 이름 규칙

- **이름**　파일·폴더는 `kebab-case`, 컴포넌트·타입은 `PascalCase`, 함수·JSON·operationId는 `camelCase`, DB 열은 `snake_case`를 쓴다. 예를 들어 업무 마감일은 API에서 `dueOn`, DB에서 `due_on`이다. 새 날짜·시각·시간량 필드에는 각각 On·At·Minutes를 우선 사용하고 기존 공개 필드명은 계약을 따른다.
- **입출력**　TypeScript의 엄격한 타입 검사를 켠다. 외부 입력은 실행 시에도 검사하고 응답 필드를 명시한다. Drizzle 행 전체를 응답으로 보내지 않는다. 오류는 코드와 요청 ID로 추적하며 인증 값·대화·인사 본문을 로그에 남기지 않는다.
- **회사와 권한**　서버가 검증한 소속 또는 회사 선택 기록을 서비스에 넘긴다. 모든 저장소 호출은 같은 회사의 트랜잭션을 사용한다. 원장·감사·발행 대기 기록은 업무 변경과 같이 확정한다. 이중 전송, 버전 충돌과 권한 회수의 처리는 [처리 순서](sequences.md)에 맞춘다.
- **실시간**　[NestJS WS 어댑터](https://docs.nestjs.com/websockets/adapter)의 기본 입력은 `event`와 `data`다. 밍글의 `type` 기반 인증 프레임을 해석하는 변환을 진입부에 두고 실제 브라우저와 연결 시험을 한다. 소켓에는 변경 식별자만 보내고 원문은 권한 검사 후 다시 읽는다.

## 변경과 병합

1. **작업 분리**　`main`에서 `feat/task-due-date`처럼 짧은 브랜치를 만든다. 한 PR은 한 사용자 동작이나 독립적으로 검증 가능한 변경을 다룬다. 계약과 DB 이전 파일은 담당자를 한 명씩 정하고, 합의 뒤 웹·서버·시험을 병행한다.
2. **커밋과 PR**　커밋 예시는 `feat(tasks) 캘린더에서 마감일 수정`이다. PR에는 연결된 요구사항과 시안 번호, 영향받는 역할, API·DB 변경, 시험 근거, 남은 위험과 복구 방법을 적는다. 화면은 변경 전후를 비교하고 데이터는 가상값을 쓴다.
3. **독립 검토**　구현자 외 검토자가 실패 경로와 권한을 다시 확인한다. 필수 검사가 모두 통과하면 한 변경으로 합쳐 병합한다. 계약 비호환 변경은 기존 클라이언트 전환 계획을 먼저 정한다. 이미 적용된 DB 이전 파일의 수정은 새 이전 파일로 처리한다.

## 재현 가능한 빌드와 완료 기준

- **버전 잠금**　루트에서 Node 버전과 pnpm 버전을 고정하고 직접 의존성은 정확한 버전으로 기록한다. `pnpm-lock.yaml` 하나를 공유하고 CI는 [잠금 파일을 갱신하지 않는 설치](https://pnpm.io/cli/install)를 사용한다. 잠금 불일치나 필수 동반 패키지 충돌은 실패로 처리한다. [GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use)는 전체 커밋 SHA, DB 이미지는 내용 해시로 고정한다.
- **업데이트**　일반 패치는 월별 PR, 보안 수정은 영향 확인 직후 별도 PR로 검토한다. 주요 버전은 한 묶음씩 바꾸고 계약 생성 차이·마이그레이션·이전 버전 복귀를 확인한다. Playwright 업데이트에는 [대응 브라우저](https://playwright.dev/docs/browsers) 변경을 포함한다.
- **PR 완료**　계약 참조·예시·재생성 차이, 타입·린트·빌드, 도메인 단위 시험을 통과한다. 실제 PostgreSQL에서 빈 DB와 직전 스키마를 각각 이전하고 [회사 격리](access.md)와 중복 요청을 확인한다. 변경한 웹 흐름은 정상·권한 거부·충돌·재접속 중 해당 경로를 브라우저로 검증한다.
- **출시 판단**　한 달 시범판은 [대표 과제](../product/pilot.md)의 결과를 남긴다. 정식 출시는 [전체 인수 시험](../../tests/acceptance/README.md), 40명·120명 부하 비교와 복구 훈련을 거친다. 권한 밖 노출, 메시지 유실, 휴가 이중 차감은 한 건도 허용하지 않는다. [배포 승인](delivery.md)은 검증한 결과물의 해시와 복구 지점을 대조한 뒤 별도로 받는다.
