# 밍글 통합 설계서 v1

2026년 12월 30일 기준 · 화면 337개 · PC와 모바일 PNG 674장

[통합 설계서](index.html#hub)를 열면 제품과 정책, 화면설계서, 디자인 시스템, 시스템 설계, 검증과 배포, 작업 지침을 한곳에서 볼 수 있습니다. 저장소에서 HTML을 바로 여세요. 문서 본문과 화면 예시는 인터넷 없이 열립니다. 원본 파일과 외부 참고 자료는 별도 창에서 열립니다. 로그인, 입력, 저장은 실제로 실행되지 않습니다. 인물과 업무 정보는 가상 예시입니다.

새 작업은 [변경 대상별 작업 지침](index.html#docs/rules)에서 시작합니다. [로그인](index.html#login)과 [다시 로그인](index.html#login-return) 위의 관련 기준에서 정책·입력·API·응답 시간과 [인프라 검토안](index.html#docs/infra)을 함께 확인하세요. 검토 중인 목표와 확정된 [제품 기준](index.html#docs/performance)을 구분합니다.

## 화면 살펴보기

- 왼쪽 목록에서 문서·화면 이름이나 화면 번호를 검색하세요. 좁은 창에서는 왼쪽 위 메뉴 버튼으로 목록을 열 수 있습니다. 상단의 집 아이콘으로 전체 문서로 돌아옵니다.
- **PC**와 **모바일**을 누르면 같은 화면을 각 기기에 맞춘 배치로 볼 수 있습니다. PC는 너비 1440px, 모바일은 390px이며 긴 화면은 아래로 이어집니다.
- **클릭 영역**을 켜면 화면에서 누를 수 있는 위치가 표시됩니다. **확대**를 누르면 이미지를 크게 볼 수 있습니다.
- [화면 모아보기](index.html#gallery)에서 전체 화면을 훑어보고 [디자인 가이드](index.html#guide)에서 색과 글자, 간격 등 공통 기준을 확인하세요.
- 키보드 좌우 방향키로 화면을 넘기고 / 키로 검색할 수 있습니다. Esc 키는 열린 창을 닫습니다.

## 디자인 시스템

[디자인 가이드](index.html#guide)는 글꼴과 위계, 색상표, 간격과 배치, 공통 컴포넌트, 아이콘, 화면별 예외, 상태와 문구를 다룹니다. 색상은 눌러서 복사하고 글자 예시는 PC와 모바일 크기로 바꿔 볼 수 있습니다. [디자인 시스템 문서](../design-system.md)와 [디자인 토큰](tokens.json)도 같은 원본을 사용합니다.

## 주요 화면

| 영역 | 화면 |
| --- | --- |
| 플랫폼 운영 | [고객사 목록](index.html#ops) · [고객사 등록](index.html#create-company) · [운영 기록](index.html#events) |
| 고객사 관리 | [관리 홈](index.html#home) · [회사 설정](index.html#theme) · [조직 관리](index.html#members) · [근태 설정](index.html#rules) · [결재 설정](index.html#approval-policy) · [보안](index.html#changes) |
| 시작·개인 설정 | [서비스 소개](index.html#landing) · [로그인](index.html#login) · [다시 로그인](index.html#login-return) · [최초 설정 메일](index.html#invite) · [비밀번호 찾기](index.html#ask) · [발송 결과](index.html#reset-sent) · [화면 설정](index.html#settings) · [메뉴 순서](index.html#settings-menu) |
| 대화·주소록 | [대화 시작](index.html#start) · [그룹 대화](index.html#chat) · [주소록](index.html#contacts) |
| 업무·캘린더 | [업무 보드](index.html#board) · [팀 캘린더](index.html#calendar) · [일정](index.html#company-calendar) · [공개 대상](index.html#company-audience) |
| 메일 | [메일함](index.html#mail) · [메일 읽기](index.html#mail-read) · [메일 검색](index.html#mail-search) · [메일 쓰기](index.html#mail-write) · [전달 실패](index.html#mail-failed) |
| 드라이브 | [내 드라이브](index.html#drive) · [파일 올리기](index.html#drive-upload) · [공유 폴더](index.html#drive-shared) · [공유 폴더 만들기](index.html#drive-share-new) |
| 결재 | [결재 대기](index.html#approvals) · [새 기안](index.html#compose) |
| 근태·인사 | [내 근무](index.html#attendance) · [내 휴가](index.html#leave) · [인사 정보](index.html#hr) |

[화면 목록](screens.csv)에 화면 번호, 설계 의도, 기기별 PNG 경로를 담았습니다. 모든 이미지는 라이트 모드 기준입니다. 로고, 심볼, 일러스트는 밍글 자산이며 Noto Sans KR과 Lucide의 라이선스는 assets 폴더에 있습니다.

[공통 컴포넌트](index.html#guide/components)에서 버튼, 입력창, 드롭다운, 체크박스 등의 상태를 비교합니다. 각 행의 직접 사용을 열면 키보드와 마우스로 예시를 시험할 수 있습니다. 예시의 값은 저장되지 않습니다.

## 동기화

### 문서 원본을 바꿀 때

1. [작업 지침 원본](../../working-agreements.md)에서 변경할 분야를 찾습니다. 통합본 본문 하단에서 원본 경로를 확인하고 그 파일만 편집합니다. 기존 화면 주소와 구분하도록 문서는 `#docs/문서ID`, 화면은 `#화면ID`, 가이드는 `#guide/장ID`를 사용합니다.
2. 문서를 추가하면 [생성 스크립트](../../../scripts/handbook.mjs)의 허용 목록에 등록하고 [목차](handbook.js)의 분류와 관련 문서에 연결합니다. 공개용 사이트에 포함하지 않습니다. 내부 검토용 예시에 실사용 정보와 비밀값을 넣지 않습니다.
3. `pnpm run handbook:write`로 오프라인 본문과 다이어그램을 생성합니다. `handbook-data.js`는 직접 수정하지 않습니다. `pnpm run handbook:check`로 최신 여부를 확인합니다. 원본과 생성 결과가 다르면 PR의 design 검사가 실패합니다.

### 화면과 디자인 시스템을 바꿀 때

상태 목록과 설명은 `design-system.js`의 `controlStates`, 예시 마크업은 `component-states.js`에서 관리합니다. `component-styles.js`는 공통 토큰·테마·UI 스타일에서 자동 생성합니다. 공통 CSS가 바뀌면 `node docs/design/mingle-v1/export-guide.mjs --write`로 갱신합니다.

제품의 화면·문구·상태·탐색·반응형 동작이 달라질 때마다 같은 PR에서 이 설계서를 갱신합니다. 이 저장소의 v1이 현행본입니다.

1. [화면 목록](screens.csv)에서 화면 ID를 찾고 공통 요소는 사용하는 모든 화면을 확인합니다. [설계 의도](catalog.js)와 [공통 배치](parts.js), 해당 영역의 원본(`admin.js`, `work.js`, `people.js`, CSS)을 갱신합니다. 화면 이동은 `data-to`와 `viewer.js`, 동작·권한은 [화면 명세](../screen-spec.md), 공통 규칙은 [디자인 원본](design-system.js)에 반영합니다. 정적 이미지로 보이지 않는 변화도 해당 화면의 설계 의도에 남깁니다.
2. 저장소 루트에서 `pnpm run screens:write`를 실행합니다. Playwright Chromium으로 1440×900과 390×844에서 전체 길이를 촬영해 무손실 압축하고 클릭 위치, CSV, 가이드와 토큰을 다시 만듭니다. 개별 화면에 한정된 변경은 `pnpm run screens:write task detail`처럼 ID를 붙일 수 있습니다. 검사 서버는 Linux에서 촬영합니다. 다른 운영체제에서 전체를 다시 만들면 글꼴 줄바꿈 차이로 바꾸지 않은 화면도 달라지므로, Linux 밖에서는 바꾼 화면 ID만 지정합니다. 지정하지 않은 화면은 저장된 Linux 결과를 그대로 두고, 원본이 바뀌어 다시 만들어야 하는 화면은 나머지 생성물을 쓴 뒤 한꺼번에 알립니다. 스타일시트 변경으로 전체가 필요하면 `MINGLE_DESIGN_ALL=1`을 지정하고 CI `design` 결과로 확인합니다. 소개 페이지는 PC 업무 보드를 포함하므로 보드와 함께 갱신됩니다.
3. `pnpm run screens:check`로 가이드·CSV·PNG 크기·클릭 위치와 이동 대상을 검사합니다. 화면별 원본과 PNG, 클릭 좌표를 한 쌍으로 기록한 `screen-pairs.json`을 대조합니다. Linux에서는 높이와 저장된 클릭 중심이 같은 대상에 닿는지까지 검사합니다. 다른 운영체제에서 글꼴 줄바꿈으로 높이나 클릭 위치가 달라진 화면은 경고로 표시하고 CI `design`이 Linux에서 확인합니다. 스타일시트를 수정했다면 화면 전체를 다시 생성하세요. 같은 브라우저와 운영체제에서는 `node scripts/design-screens.mjs --pixels`로 모든 PNG의 픽셀과 클릭 좌표를 오차 없이 대조할 수 있습니다. 설치한 Chromium 경로를 지정할 때만 `MINGLE_DESIGN_BROWSER`를 설정합니다.
4. [화면설계서](index.html)에서 PC·모바일의 화면과 클릭 영역을 실제 제품과 대조합니다. 고정 버튼과 스크롤, 키보드, 좁은 화면과 큰 글자는 [제품 검사](../../../tests/product/layout.mjs)에서도 확인합니다. 제품 회귀 검사용 이미지는 [별도 절차](../web/visual-checks.md)로 검토합니다.

PR의 design 검사는 제품 화면이나 공통 UI 파일이 바뀌었는데 화면 PNG와 설계 의도가 모두 그대로이면 실패합니다. 자동 검사는 어느 화면이 바뀌어야 할지 판단하지 못합니다. PR에 대상 ID와 확인한 경로를 기록해 주세요.
