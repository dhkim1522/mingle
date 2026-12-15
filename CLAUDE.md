@AGENTS.md

# 밍글에서 Claude Code 사용하기

위에서 불러온 저장소 루트의 [AGENTS.md](AGENTS.md)가 공통 협업 정책이다. 가져온 내용이 보이지 않으면 작업 전에 직접 읽는다. 요청에 맞는 프로젝트 스킬을 사용하고, 스킬이 표시되지 않으면 공통 정책의 링크에서 절차를 확인한다.

## UI·UX 작업

모든 세션에서 화면이나 컴포넌트에 영향을 주는 작업을 시작하기 전에 [밍글 디자인 시스템 v1](docs/design/design-system.md)과 [해당 화면의 PC·모바일 시안](docs/design/mingle-v1/index.html#guide)을 읽는다. [공통 지침의 UI·UX 기준](AGENTS.md#모든-uiux-작업의-기준)을 따른다. [디자인 토큰](docs/design/mingle-v1/tokens.json)과 공통 컴포넌트를 재사용하고 화면별 임의 스타일을 만들지 않는다. 1440px와 390px에서 위계와 배치가 유지되는지 확인하고 예외와 미확인 항목을 보고한다.

UI·UX 변경과 화면설계서를 항상 같은 PR에서 갱신한다. 문구와 상태, 이동과 반응형 동작도 포함한다. [동기화 절차](docs/design/mingle-v1/README.md#동기화)에 따라 설계 원본, 화면 설명, 영향을 받는 PC·모바일 이미지와 클릭 영역을 검증한다.
