# 밍글 · Mingle

대화에서 바로 업무를 만들고 보드와 캘린더로 관리하는 그룹웨어입니다. 전자결재, 근태·휴가, 인사 관리도 지원합니다.

**[시범판 로그인](https://mingle-staging-probe.onrender.com/login)** · [업무 공간](https://mingle-staging-probe.onrender.com/app) · [고객사 관리](https://mingle-staging-probe.onrender.com/admin) · [플랫폼 운영](https://mingle-staging-probe.onrender.com/platform)

## 시작하기

Codex 또는 Claude Code에서 `Mingle` 폴더를 열고 **“내 컴퓨터에서 밍글을 실행해 줘”**라고 요청하세요.

직접 실행하려면 Node.js 24.24.0, pnpm 12.29.0, Docker를 준비하고 프로젝트 루트에서 실행하세요.

```sh
pnpm install --frozen-lockfile
pnpm run app:dev
```

저장한 변경은 로컬에 바로 반영됩니다. [로그인](http://127.0.0.1:49840/login)용 계정은 `apps/server/.local/dev/accounts.md`에 생성됩니다. [종료 방법과 상세 안내](apps/server/README.md)

## 협업

작업 브랜치에서 PR을 열고 `@dhkim1522`에게 리뷰를 요청하세요. 소유자가 검토하고 병합하면 GitHub Actions 검사 후 시범판에 자동 배포됩니다.

[공통 작업 지침](AGENTS.md) · [Claude Code](CLAUDE.md) · [화면 설계](docs/design/screen-spec.md) · [기술 설계](docs/architecture/system-design.md)
