# 밍글 웹 서버와 로컬 앱

가상 회사 두 곳으로 로그인, 소속 격리, 관리 권한과 대화에서 업무를 만드는 흐름을 시험한다. PostgreSQL이 업무를 저장한다. 운영 서비스 연결이나 실제 직원 등록은 이 실행 절차에 포함되지 않는다.

## 실행하기

Node 버전은 루트의 `.node-version`, pnpm 버전은 `packageManager`를 사용한다. 루트에서 실행하면 프로젝트 전용 PostgreSQL 18.4와 백업·복구 도구를 함께 설치한다. macOS와 Linux(glibc)는 arm64·x64, Windows는 x64 패키지를 제공한다. 일반 사용자 계정으로 실행한다. Docker와 시스템 PostgreSQL은 따로 설치하지 않아도 된다.

```sh
pnpm install --frozen-lockfile
pnpm run app:dev
```

`app:dev`는 작업 브랜치에서 웹 화면을 바로 갱신하고 서버의 TypeScript 컴파일이 성공할 때마다 API를 재시작한다. `127.0.0.1:49840`에서 Vite가 화면과 API·실시간 요청을 처리하고 내부 API는 `49843`을 사용한다. 로컬 DB는 `49844`를 쓴다. 기본 개발 데이터는 브랜치를 바꿔도 유지된다. SQL 변경 시에는 실행 중인 프로세스를 종료하고 다시 시작한다. `pnpm run app:up`은 저장 시 자동 갱신 없이 배포용 빌드를 로컬에서 확인할 때 쓴다. 두 모드는 동시에 실행하지 않는다. 다른 작업 폴더에서 개발 앱이나 검사를 함께 실행하려면 [개발·검사 포트 분리](../../docs/quality.md#로컬-실행)를 따른다.

| 열어 볼 곳 | 확인할 내용 |
| --- | --- |
| [서비스 소개](http://127.0.0.1:49840/) | 서비스 미리보기, 자주 묻는 질문, 도입 문의 안내를 확인한다. |
| [로그인](http://127.0.0.1:49840/login) | 실행할 때 생성한 `apps/server/.local/native/dev/accounts.md`에 가상 계정별 초기 비밀번호가 있다. 이 파일과 로컬 키는 공유하지 않는다. |
| [그룹웨어](http://127.0.0.1:49840/app) | 김하늘의 모래상자 아이디와 비밀번호로 로그인한다. 그룹 대화에서 업무를 만들고 제품팀 보드와 캘린더에 같은 마감일이 나타나는지 본다. 다른 브라우저 프로필에서 이윤서로 로그인하면 실시간 수신을 볼 수 있다. |
| [관리자 시스템](http://127.0.0.1:49840/admin) | 김하늘은 모래상자에서 계정 발급·부서·역할·테마·변경 이력을 관리한다. 달빛정원에는 최진의 아이디로 따로 로그인한다. |
| [관리자 시스템 · 운영자](http://127.0.0.1:49840/admin) | 운영자 전용 계정으로 고객사를 만들고 최고관리자의 임시 비밀번호를 발급한다. 회사별 자료를 열 때 비밀번호와 사유를 입력한다. 접근 종료 후 직전 기록을 확인한다. |

`127.0.0.1` 주소를 그대로 쓴다. 앱과 API는 동일 출처이며 로컬 포트는 모두 루프백에만 바인딩한다. 초기 데이터는 [가상 계정](src/local.ts)과 [대화·업무 예시](sample.sql)에 있다. 다시 시작할 때 기존 데이터를 유지한다. 서버 터미널에서 Ctrl+C를 누른 뒤 `pnpm run app:down`으로 프로젝트 전용 DB를 내린다. `apps/server/.local/native/dev`의 개발 DB, 첨부 파일과 접근 키는 유지된다.

## Docker로 실행하기

기존 Docker 데이터를 사용하거나 CI와 같은 PostgreSQL 17에서 검사하려면 Docker 엔진과 Compose v2 이상을 준비한다. 실행 중인 웹 서버를 먼저 종료하고 아래처럼 명령마다 방식을 지정한다.

```sh
MINGLE_DB=docker pnpm run app:dev
MINGLE_DB=docker pnpm run test:functional
MINGLE_DB=docker pnpm run app:down
```

PowerShell에서는 `$env:MINGLE_DB = "docker"`를 설정하고 같은 pnpm 명령을 실행한다. 기본값으로 돌아가려면 `Remove-Item Env:MINGLE_DB`를 실행한다. `CI=true` 또는 GitHub Actions에서는 Docker가 기본값이다. `MINGLE_DB=local`로 로컬 방식을 명시할 수도 있다.

Docker는 기존 `mingle-app` 볼륨과 `apps/server/.local/dev/accounts.md`를 그대로 쓴다. DB는 `49841`, Mailpit은 `49842`를 사용한다. 실제 앱의 로그인과 계정 복구는 Mailpit을 사용하지 않는다. 두 방식은 웹 주소만 같고 DB·계정·첨부 파일은 별개다. 자동 이관하지 않으므로 전환 후 해당 방식의 계정으로 다시 로그인한다.

## 구현 경계

- [OpenAPI](../../docs/architecture/openapi.yaml)에서 타입을 생성하고 [요청과 응답](src/contract.ts)을 검증한다. `/v1`의 실제 동작은 [계정](src/auth.ts), [회사 계정 발급·권한 이관](src/managed.ts), [조직](src/directory.ts), [운영자](src/platform.ts), [협업](src/work.ts)에서 확인한다. [결재·정책·휴가](src/business.ts), [인사·근태](src/staff.ts), [첨부](src/files.ts), [알림](src/notices.ts)을 같은 인증 계층에서 처리한다.
- 쿠키 세션과 운영자 세션을 분리한다. 세션을 교체하면 CSRF 토큰을 새로 받는다. 계정 비밀번호는 [OWASP의 scrypt 권고](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt)를 참고해 임의 소금값과 N=131072, r=8, p=1로 계산한다. 새 비밀번호는 15~128자이며 로컬에서 일부 흔한 패턴을 거른다.
- [마이그레이션](sql)은 관리자 계정으로 한 번씩 트랜잭션 안에서 적용하고 체크섬을 보관한다. 변경은 새 번호의 SQL로 추가한다. 업무 서버는 `mingle_runtime` 역할만 쓴다. [PostgreSQL 행 수준 보안](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)과 복합 외래 키로 회사별 자료를 분리한다. [회사별 계정 제약](sql/008-managed.sql)은 업무 계정 하나가 여러 회사에 소속되거나 최고관리자가 사라지는 것을 차단한다. [계정 발급과 인증 절차](../../docs/architecture/provisioning.md)를 먼저 확인한다.
- 회사 자료는 요청 트랜잭션 안에서만 범위를 설정한다. 팀, 대화방, 원문 권한은 별도로 확인한다. 중복 명령에는 기존 결과를 현재 권한으로 다시 조회한다. 임시 비밀번호와 같은 일회성 발급 정보는 다시 제공하지 않는다. 편집 충돌은 HTTP 412로 돌려준다. 소켓은 일회권과 세션을 대조하고 변경 커밋 후 권한이 있는 연결에만 식별자와 버전을 보낸다.
- 운영자는 선택한 회사의 구성원, 프로필, 팀, 과거 초대 기록, 설정, 대화방, 메시지, 프로젝트, 업무, 일정과 감사를 읽을 수 있다. 열람과 범위 종료를 기록한다. 회사 생성·정지·재개·최고관리자 발급과 복구가 가능하다. 인사, 계약, 근태, 휴가, 결재, 파일, 알림과 정책도 포함한 26종의 자료를 조회한다. 수정 가능한 10종은 사유와 버전을 검증한다. 운영자 명의로 다른 사람의 결재를 대행할 수 없다.

## 반복 검사와 복구

```sh
pnpm exec playwright install --only-shell chromium webkit
pnpm run check
pnpm run test:app
```

[제품 테스트](../../tests/product/check.mjs)는 웹 `49850`, DB `49851`을 사용한다. 한 번에 한 가지 검사를 실행한다. 로컬은 `apps/server/.local/native/test` 아래에 실행별 임시 DB와 가상 계정·파일을 만들고 종료 시 해당 실행 폴더만 삭제한다. Docker는 기존 `mingle-app-test` 프로젝트와 Mailpit `49852`를 쓰고 테스트 볼륨을 삭제한다. `pnpm run test:functional`은 백업·복구를 포함한다. 첫 접속·로그인·DB 조회와 저장은 `pnpm run test:performance`로 [시간 기준](../../docs/design/web/visual-checks.md#웹-응답-시간-검사)을 확인한다. [인프라 점검](../../infra/README.md)과 [디자인 검토](../../docs/design/design-system.md)는 각각 독립적으로 실행할 수 있다.

제품 변경을 되돌리려면 앱과 해당 방식의 개발 DB를 내린 뒤 변경 커밋을 되돌린다. 이전 버전의 서버에서 새 스키마를 사용하지 않는다. 데이터가 필요한 경우 먼저 개발 DB와 파일을 백업하고 호환되는 버전에서 복원한다. 이 단계는 외부 DB와 배포 대상을 변경하지 않는다.

## 운영 환경 설정과 검증

- [웹 시범판](../../infra/pilot.md)은 가상 자료와 .test 전용이다. `MINGLE_CAPACITY=1 pnpm run test:app`으로 로컬 40명·120명 동시 연결 및 중복 전송 시험을 추가한다.
- [009](sql/009-release.sql)에서 회사별 실시간 변경 기록과 로그인 제한을 DB에 저장한다. [동시 사용과 복구 검증](../../tests/acceptance/recovery.md)은 가상 회사의 업무·파일 복구와 기존 권한·비활성 등록 정보의 보존 검사를 포함한다.
- [로컬 추가 검사](src/screening.ts)는 선택 설정이다. `MINGLE_BLOCKLIST`에 읽기 전용 SHA-256 지문 파일의 절대 경로를 지정한다. 한 줄당 64자리 16진수, 최대 8 MiB다. 형식이 틀리면 시작하지 않는다. 새 비밀번호 전체와 정규화한 전체 값을 대조한다. 기존 로그인에는 적용하지 않는다. [NIST 차단 목록 지침](https://pages.nist.gov/800-63-4/sp800-63b.html)을 참고했다.
- `MINGLE_CLAMD_SOCKET`에 [ClamD](https://docs.clamav.net/manual/Usage/ClamdProtocol.html)의 로컬 Unix 소켓 경로를 설정하면 저장 전과 다운로드 시 추가 검사한다. 검사기 오류·응답 지연은 503으로 중단하며 검출 파일을 배포하지 않는다. 현재 가상 시범 서버는 두 설정이 비어 있어 기본 패턴 검사와 파일 형식·크기·PDF 동작·해시 검사를 사용한다. 추가 검사기는 합성 지문 및 모의 소켓으로 시험했다. 실제 도입 시 최신 차단 목록과 검사기를 연결하고 실제 사양에서 장시간 검증한다.
- 실제 회사 자료를 사용하기 전에는 [인수 계획](../../tests/acceptance/README.md)과 [배포 계획](../../docs/architecture/delivery.md)을 따로 확인한다.

## 비밀번호 메일

서버 설정 `MINGLE_PASSWORD_LINKS_ENABLED`는 정확히 `true`일 때만 켜진다. 미설정 또는 `false`이면 012 DB에서도 임시 비밀번호 발급과 재발급을 유지하고 링크 API와 메일 작업을 중지한다. 아래 발송 절차는 기능을 켠 경우에 적용한다.

로컬은 외부로 보내지 않는다. 가상 직원 계정을 발급한 뒤 개발 DB 전용 메일함 `apps/server/.local/native/dev/mail/`에서 생성된 HTML을 열어 최초 설정과 비밀번호 찾기를 확인한다. 계정별 최근 메일만 저장한다. 링크가 들어 있는 파일을 공유하거나 캡처하지 않는다.

시범판은 013 마이그레이션 후 서버에서 [Resend 발송 API](https://resend.com/docs/api-reference/emails/send-email)를 호출한다. 사용자 PC의 설정과 무관하다. 메일 링크에는 배포 서버의 `RENDER_EXTERNAL_HOSTNAME`으로 구성한 HTTPS 주소를 쓴다. 요청한 브라우저와 링크를 여는 브라우저가 달라도 된다.

| 발신 방식 | 서버 설정 | 수신 대상 |
| --- | --- | --- |
| 도메인 인증 전 시험 | `RESEND_API_KEY`와 `MINGLE_MAIL_TEST_TO`에 각각 키와 Resend 가입 이메일을 지정한다. `MINGLE_MAIL_FROM`을 비워 두면 `Mingle <onboarding@resend.dev>`를 사용한다. | 등록된 개인 이메일이 [Resend 가입 주소](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)와 일치하는 경우에 한한다. 다른 주소는 예약 전에 거부하며 수신자를 바꾸지 않는다. |
| 발신 도메인 인증 후 | `RESEND_API_KEY`와 `MINGLE_MAIL_FROM`에 각각 발송 권한이 있는 키와 인증한 도메인의 발신 주소를 지정한다. 시험용 `MINGLE_MAIL_TEST_TO`는 제거한다. | 각 대상 계정의 개인 이메일 한 곳으로 보낸다. |

시험 수신 주소를 지정한 동안에는 발신 도메인을 바꿔도 수신 제한이 유지된다. 설정이 빠졌거나 시험 수신 주소와 일치하지 않으면 발급·발송 요청을 503으로 거부하고 기존 로그인 자격과 링크를 유지한다.

발신 도메인에서 링크 추적을 끈다. API 성공은 발송 예약을 뜻한다. 커밋 후 서버가 발송하며 접수 ID를 받아야 대기를 해제한다. 전송 실패 시 만료 전까지 1분 후부터 같은 발송 키로 재시도한다. 수신함 도착과 반송은 발송 서비스에서 별도로 확인한다. 계정 정보나 링크를 로그에 남기지 않는다.
