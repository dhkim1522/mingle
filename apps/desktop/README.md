# Windows 앱

시범판 서버의 웹 화면을 그대로 여는 Tauri 2 앱이다. 화면·문구·업무 규칙은 [웹 앱](../web/README.md) 한 곳에서만 고치고, 여기에는 창·내려받기·외부 링크·업데이트만 둔다. Windows 10 22H2와 11의 64비트를 지원한다. 일정과 할 일은 [Windows 앱](https://github.com/dhkim1522/mingle/issues/113)과 [macOS 앱](https://github.com/dhkim1522/mingle/issues/166) 이슈에서 관리한다.

## 동작

- 처음에는 모바일 앱과 함께 쓰는 [연결 화면](../../packages/assets/app/index.html)을 열고, 서버에 닿으면 `/app`으로 넘어간다. 1초가 지나도 넘어가지 못하면 ‘불러오는 중…’을 보여 준다. 서버 주소의 원본은 그 파일의 `data-server`다. 쓰는 중에 새로고침이 실패하거나 서버가 오류(400 이상)로 답하면 같은 화면을 보여 주고, 연결되면 보던 주소로 돌아간다. 돌아갈 주소는 앱이 서버 주소인지 확인해 넘긴다.
- 서버는 User-Agent 끝의 `MingleApp/<버전> (windows)`로 앱을 알아본다. [로그인 유지 기간](../../docs/architecture/provisioning.md)에만 쓴다.
- 서버 화면의 첫 창에는 `check_update`와 `install_update` 두 명령만 허용한다. 웹에서 앱을 부르는 코드는 [`device.ts`](../web/src/product/device.ts)에만 둔다.
- 관리자 시스템은 앱 안의 새 창, 다른 주소는 기본 브라우저로 연다. 파일은 다운로드 폴더에 저장하고 같은 이름을 덮어쓰지 않는다. 앱은 하나만 실행된다.

## 확인

[Windows 앱 검사](../../.github/workflows/windows.yml)가 PR마다 Rust 검사, 임시 키로 하는 [업데이트 서명 검사](signature.test.mjs), 시험 서버에 붙인 [동작 확인](smoke.mjs), 설치 파일 빌드와 설치·제거를 실행한다. 설치 파일은 실행 결과의 `windows-installer`에서 7일 동안 받을 수 있다. 동작 확인은 창과 브라우저를 여러 번 띄우므로 GitHub Actions에서만 실행된다.

Windows나 macOS에 Rust가 있으면 `pnpm --filter @mingle/desktop tauri dev`로 앱을 열 수 있다. 로컬 서버에 붙이려면 `MINGLE_SERVER=http://127.0.0.1:<포트>`를 지정한다. macOS에서는 Windows 전용 동작(내려받기 표시, 업데이트 설치)을 확인할 수 없다.

## 배포

1. `src-tauri/Cargo.toml`의 `version`을 올리고 `Cargo.lock`을 함께 갱신해 병합한다. 웹 화면만 바뀌었으면 새 앱을 배포하지 않는다.
2. `main`에서 `Mingle Windows app` workflow를 수동 실행한다. 검사를 통과한 설치 파일에 서명해 `windows` 릴리스에 올리고, 마지막에 업데이트 정보 `latest.json`을 바꾼다. 서명에는 버전도 들어가며, 서명한 버전이 파일의 버전과 다르거나 이미 배포한 버전 이하이면 실패한다. 앱도 버전이 없거나 알린 버전과 다른 서명을 거부한다.
3. 테스트 PC에서 설치·업데이트와 로그인·대화·업무·결재·출근을 확인한다.

업데이트 서명 키는 `main`에서만 쓸 수 있는 GitHub 환경 `windows-release`에 있다. 키를 잃으면 설치된 앱이 새 버전을 받지 못해 다시 설치해야 하므로 저장소 밖에 따로 보관한다.

- **설치 경고** 테스트용이라 코드 서명이 없다. SmartScreen 경고에서 ‘추가 정보 → 실행’을 누른다. 스마트 앱 컨트롤이 켜진 PC에서는 실행할 수 없다.
- **업데이트 실패** 내려받기·서명 확인·설치 시작이 실패하면 쓰던 앱을 그대로 둔다. 설치한 새 버전에 문제가 있으면 릴리스에 남아 있는 이전 설치 파일로 다시 설치하고, 고친 내용을 더 높은 버전으로 배포한다. 자동으로 되돌리지는 않는다.
