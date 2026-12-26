# 밍글 · Mingle

대화에서 바로 업무를 만들고 보드와 캘린더로 관리하는 그룹웨어입니다. 전자결재, 근태·휴가, 인사 관리도 지원합니다.

[서비스 소개](https://mingle-staging-probe.onrender.com/) · **[로그인](https://mingle-staging-probe.onrender.com/login)** · [그룹웨어](https://mingle-staging-probe.onrender.com/app) · [관리자 시스템](https://mingle-staging-probe.onrender.com/admin)

## 시작하기

Codex 또는 Claude Code에서 `mingle` 폴더를 열고 원하는 작업을 바로 요청하세요.

직접 실행하려면 Node.js 24.24.0과 pnpm 12.29.0을 준비하고 프로젝트 루트에서 실행하세요. 프로젝트 전용 PostgreSQL이 함께 설치됩니다. 실제 앱과 제품 테스트 모두 Docker 없이 실행할 수 있습니다.

```sh
pnpm install --frozen-lockfile
pnpm run app:dev
```

저장한 변경은 로컬에 바로 반영됩니다. [로그인](http://127.0.0.1:49840/login)용 계정은 `apps/server/.local/native/dev/accounts.md`에 생성됩니다. [종료 방법과 상세 안내](apps/server/README.md)

기능 검사는 최초 한 번 `pnpm exec playwright install --only-shell chromium`을 실행한 뒤 `pnpm run test:functional`로 시작하세요. 기존 Docker 데이터를 계속 쓰려면 [Docker 실행 방법](apps/server/README.md#docker로-실행하기)을 따르세요. 두 방식의 데이터는 분리됩니다.

## 협업

[세션 재개·검수 명령](docs/quality.md)에서 작업 기준과 변경별 검사 방법을 확인하세요. 이슈에 없는 결정은 [인수인계](docs/handoff.md)에 있습니다.

작업 브랜치에서 PR을 열고 `@dhkim1522`에게 리뷰를 요청하세요. 소유자가 검토하고 병합합니다. 이슈에 없는 작은 수정은 소유자가 `main`에 바로 반영하기도 합니다. main이 바뀌면 GitHub Actions 검사 후 시범판에 자동 배포됩니다.

[통합 설계서](docs/design/mingle-v1/index.html) · [새 기능과 디자인 변경](docs/working-agreements.md) · [공통 작업 지침](AGENTS.md) · [Claude Code](CLAUDE.md) · [화면 설계](docs/design/screen-spec.md) · [기술 설계](docs/architecture/system-design.md)
