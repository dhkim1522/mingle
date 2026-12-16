---
name: mingle-start
description: 밍글을 처음 열었거나 로컬 실행, 개발 환경 준비, 의존성·로그인·포트 오류 해결을 요청할 때 사용한다.
---

# 첫 작업과 로컬 실행

복제 직후에도 별도의 스킬 설치나 초기화 명령은 필요 없다. 루트에서 시작하고 현재 요청에 필요한 단계까지만 에이전트가 실행한다. 준비된 도구와 실행 중인 로컬 앱을 먼저 확인한다.

1. **위치와 상태** `git rev-parse --show-toplevel`, `git status -sb`로 작업 위치와 변경을 확인한다. 협업 대상은 `dhkim1522/mingle`이다. 다른 원격이나 개인 계정을 자동으로 바꾸지 않는다. 설명만 요청했다면 여기서 환경을 변경하지 않는다.
2. **도구** [Node 버전](../../../.node-version)과 [packageManager](../../../package.json)를 확인하고 설치된 버전을 비교한다. 호환되는 Node가 이미 있으면 사용한다. pnpm이 없거나 버전 전환에 실패하면 루트의 고정 버전으로 `npm exec --yes --package=pnpm@12.29.0 -- pnpm --version`을 확인하고 이후 pnpm 명령도 같은 접두사로 실행한다. 버전이 바뀌면 packageManager를 따른다. 전역 설정을 바꾸지 않는다. 도구가 전혀 없으면 사용 가능한 버전 관리자나 OS 공식 설치 경로로 준비를 돕는다. 권한이 필요한 설치는 이유를 설명한다. GitHub 로그인은 로컬 실행에 필요 없으며, PR을 만들 때 본인 계정으로 확인한다.
3. **첫 수정** [작업 재개와 병렬 작업](../../../AGENTS.md#작업-재개와-병렬-작업)에 따라 기준을 확인한다. 신뢰한 복제본에서 [훅](../../../scripts/git/pre-push)과 [설치 코드](../../../scripts/push-guard.mjs)를 확인하고 `node scripts/push-guard.mjs install`을 실행한다. 재실행해도 같은 훅은 유지된다. 별도 훅과 충돌하면 보존하고 미설치 사실을 알린다. 새 작업은 `git fetch origin main` 후 `git switch --no-track -c fix/board-title origin/main`처럼 시작한다. 기존 작업 브랜치를 불필요하게 바꾸지 않는다. 실제 이름은 주제에 맞춘다.
4. **제품 실행** 의존성이 없거나 잠금 파일이 바뀌면 `pnpm install --frozen-lockfile`을 실행한다. 실제 앱과 제품 검사는 기본적으로 Docker 없이 프로젝트 전용 PostgreSQL을 사용한다. 시스템 DB나 Docker의 설치·실행을 요구하지 않는다. 사용자가 기존 Docker 환경을 선택한 경우에만 Docker 엔진과 Compose v2를 확인하고 실행·검사·종료에 `MINGLE_DB=docker`를 일관되게 적용한다. CI는 기존 Docker 방식을 유지한다. 이 프로젝트의 개발 앱이 실행 중이면 재사용한다. 기존에 일회성 빌드인 `app:up`을 사용했다면 그 프로세스를 확인하고 `app:dev`로 전환한다. 다른 프로세스를 종료하지 않는다.
5. [로컬 앱 안내](../../../apps/server/README.md)에 따라 `pnpm run app:dev`를 실행한다. 웹 화면의 변경은 브라우저에서 바로 확인하고, API는 컴파일 성공 후 재시작된다. DB 변경은 새 SQL을 검토한 뒤 개발 모드를 다시 실행한다. 다른 작업 브랜치나 원격 서버로 반영하지 않아도 로컬에서 검증할 수 있다. [로그인](http://127.0.0.1:49840/login)이 열리는지 검사한 뒤 링크와 가상 계정 파일 위치만 알려 준다. 기본은 `apps/server/.local/native/dev/accounts.md`, Docker는 `apps/server/.local/dev/accounts.md`이다. 두 환경의 데이터를 옮기거나 초기화하지 않는다. 작업 종료 후에도 사용자가 확인할 앱은 유지한다. 종료를 요청하면 자신이 띄운 서버를 멈추고 `pnpm run app:down`을 사용한다. 개발 DB와 볼륨을 삭제하지 않는다.

디자인 시안만 요청받으면 `pnpm run dev`로 [시안](http://127.0.0.1:49830/)을 보여 주고 실제 로그인·저장은 검증하지 못했다고 명시한다. 기능 검사에 Chromium이 없으면 `pnpm exec playwright install --only-shell chromium`으로 준비한다. 렌더링과 전체 제품 검사에는 WebKit도 설치한다.

앱 설치나 인증이 막히면 사용자의 OS에서 눌러야 할 항목을 한 번에 하나씩 한국어로 설명한다. 비밀번호와 일회용 코드는 사용자가 직접 입력한다. 완료되면 실패한 단계부터 재개한다.

수정 시작과 재개 시 [통합 절차](../mingle-integration/SKILL.md)에 따라 `pnpm run agent:check`와 `pnpm run scope:check`를 실행한다. 기존 앱은 같은 작업 폴더인지 확인한 뒤에만 재사용한다. 다른 앱이 포트를 쓰면 [별도 포트](../../../docs/quality.md#로컬-실행)를 사용한다.
