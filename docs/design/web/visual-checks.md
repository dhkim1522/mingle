# 화면 변경 검토와 병합 절차

## PR에서 확인할 항목

`main`을 대상으로 하는 PR에는 경로 필터 없이 네 가지 검사를 실행한다. 모두 같은 커밋에서 성공했는지 확인한다.

| GitHub 검사 | 실행 내용 |
| --- | --- |
| design | 공통 컴포넌트, 디자인 토큰, [v1 화면설계서 동기화](../mingle-v1/README.md#동기화), 화면 명세, Storybook과 접근성 |
| product | 기능, 접근 범위, 복구, 생성된 계약, 푸시·병합 제어와 시범판 이미지 |
| visual | 실제 웹 앱의 화면 배치, 접근성, 메뉴·탭 이동. 스크린샷 비교는 [꺼져 있다](#스크린샷-비교-켜고-끄기) |
| rendering | 초기 HTML부터 로그인과 역할별 메뉴 이동까지 매 프레임의 로딩 위치, 공백, 글자 너비·높이·좌표 및 정적 파일 캐시, [웹 응답 시간](#웹-응답-시간-검사) |

[첫 화면 검사](../../../tests/product/rendering.mjs)는 `pnpm run test:rendering`으로 실행한다. 기능·배치·화면 검사와 같은 임시 DB 포트를 사용하므로 로컬에서는 순서대로 실행한다. Chromium과 WebKit에서 새 브라우저 환경, 느린 CSS·글꼴·세션 응답, 시작 모듈 다운로드 실패 후 재시도를 확인한다. Chromium은 캐시가 있는 재진입과 세 역할의 로그인, 새로고침, 메뉴 이동도 검사한다. 고객사 수의 숫자와 단위에는 실제로 적용된 글꼴도 확인한다. 보안 쿠키가 필요한 WebKit 로그인은 별도 HTTPS에서 확인한다.

매 프레임 실제 텍스트 범위를 측정한다. 고정된 제목과 메뉴의 위치 또는 크기가 1px보다 크게 바뀌거나 로딩 표시가 가운데를 벗어나면 실패한다. 초기 검사는 글꼴이 도착하기 전부터 측정하고, 최종 이미지 비교는 가상 문서의 한글 글꼴을 미리 준비해 안정된 화면끼리 비교한다. `rendering` 오류를 기준 이미지 변경으로 처리하지 않는다.

`visual`은 가상 회사의 화면 상태를 5가지 너비에서 두 번 확인한다. 스크린샷 비교를 켜면 1440px와 390px의 보이는 영역을 비교하고, 320px은 넘침·잘림만 검사한다. 기본 화면 105개와 로그인 후 다크 모드·큰 글자 101개를 합쳐 412장이다. 예전 로컬 기준 폴더(`tests/visual/local-*`)에 남은 `*-320.png`는 지운다. 긴 화면의 아래쪽, 터치감, 자연스러운 문구와 키보드 동선은 직접 검토한다.

[가상 데이터 설정](../../../tests/product/visual-fixture.mjs)은 업무 날짜와 운영 기록 예시, 표시 시각과 휴가 기간을 맞춘다. 구성원별 아바타 색은 테스트 전용 ID로 고정한다. 로그인 화면은 빈 양식과 가상 회사 도메인이 표시된 양식을 촬영하며 비밀번호, 회사 자료, 인증값을 캡처하지 않는다. 기능 검사는 실제 시각과 임의의 구성원 ID를 사용한다.

## 웹 응답 시간 검사

`pnpm run test:performance`는 배포용 빌드와 가상 회사의 임시 PostgreSQL을 사용한다. 기능·배치·화면 검사와 같은 포트를 사용하므로 순서대로 실행한다. PR의 `rendering` 작업에서 [시간 상한](../../product/prd.md#웹-응답-시간)을 초과하면 실패한다. 기준값을 높이기 전에 서버와 브라우저에서 어느 구간이 늘었는지 확인한다.

- 앱 프로세스 시작부터 첫 로그인 HTML 응답까지 150ms 간격으로 확인한다. DB와 가상 데이터 준비 후 시작하며 한 번의 측정이 2,500ms를 넘으면 실패한다. 클라우드가 컨테이너를 깨우는 시간은 포함하지 않는다.
- Chromium에서 1440×900, 390×844 각각 네 번 새 브라우저 컨텍스트를 연다. 브라우저에 지연 80ms와 내려받기 10Mbps·올리기 5Mbps를 적용한다. 별도 테스트 프로세스에서 실제 PostgreSQL 쿼리 결과 전달마다 25ms를 더해 순차 요청이 늘면 측정에 반영한다. 시범판의 실측 지연과는 구분한다.
- 소개·로그인의 첫 바이트와 LCP, 아이디 입력 가능 시점, 로그인 처리 표시, 첫 대화방 목록, 새로고침 뒤 세션 복구, 보드 카드와 대화 본문, 전송 후 서버 저장 응답을 측정한다. 가상 메시지 본문이 대화 이력에 나타나야 하며 결과 누락과 시간 초과도 실패다.
- 시범판에서만 오래 걸리면 첫 HTML 응답과 같은 주소의 연속 요청을 비교한다. [Render 무료 웹 서비스](https://render.com/docs/free)는 요청이 없는 상태가 15분 지속되면 휴면에 들어가고 다시 시작하는 데 약 1분이 걸릴 수 있다. 상시 가동이나 정적 호스팅 분리는 별도의 운영 결정이다.

## 스크린샷 비교 켜고 끄기

2026-12-20부터 스크린샷 비교는 꺼져 있다. 화면이 자주 바뀌는 1~2인 단계에서 기준 이미지 갱신 부담과 저장소 증가가 회귀 감지 이득보다 컸다. 꺼져 있어도 필수 검사 `visual`은 배치·접근성 검사(`test:layout`)를 실행한다. 기본 프로필은 제품 검사를 건너뛰지 않는 모든 PR에서, 어두운 큰 글자 프로필은 웹 앱·소개 페이지·공통 UI·서버와 데이터·계약·의존성, 배치 검사와 그 보조 모듈이 바뀐 PR에서만 돈다([판단 기준](../../../scripts/ci-scope.mjs)). 수동 촬영은 두 프로필을 모두 찍는다. 공통 컴포넌트는 [사용 검사](../../../tests/design/component-usage.test.mjs)와 [토큰 검사](../../../tests/design/component-tokens.spec.ts)가 `design`에서 지킨다. 보기에 어색한 변화는 [UI 변경 확정](../../../AGENTS.md#ui-변경-확정)의 전후 비교로 사람이 확인한다.

저장소 변수 `MINGLE_SCREENSHOTS`가 스위치다. 제품 검사의 환경 변수 `MINGLE_VISUAL`(촬영 모드)과는 다르다. 촬영·비교 코드와 아래 절차는 그대로 두었다.

- **다시 켤 때** 화면 구조가 안정되거나 작업자가 늘면 켠다. ① 작업 브랜치에서 아래 [Linux 촬영](#pr-전에-linux-촬영-받기)을 실행한다. 기준 이미지가 없어 실패하는 것이 정상이다. ② 아티팩트의 `current/` 이미지를 검토해 `tests/visual/linux-x64`에 넣고 PR로 병합한다. ③ 소유자가 `gh variable set MINGLE_SCREENSHOTS --body on`을 실행한다. 지침의 "꺼져 있다" 문구도 함께 고친다.
- **다시 끌 때** `gh variable delete MINGLE_SCREENSHOTS`을 실행하고 기준 이미지를 지운다.

## PR 전에 Linux 촬영 받기

스크린샷 비교가 켜져 있을 때만 필요하다. 꺼져 있어도 수동 촬영은 항상 스크린샷을 찍는다.

기준 이미지는 GitHub Linux에서만 만들 수 있다. 화면이 바뀌는 작업은 PR을 만들기 전에 작업 브랜치에서 촬영만 먼저 받는다. 기준 이미지를 반영한 뒤 PR을 만들면 전체 검사가 한 번에 끝난다.

```bash
git push -u origin <브랜치>
gh workflow run "Mingle application" --ref <브랜치> -f only=visual
sleep 10   # 새 실행이 등록될 때까지 기다린다
run=$(gh run list -w "Mingle application" -e workflow_dispatch -c "$(git rev-parse HEAD)" -L 1 --json databaseId -q '.[0].databaseId')
gh run watch "$run" --exit-status   # Claude Code는 백그라운드로 실행한다
gh run download "$run" -D <저장소 밖 임시 폴더>
```

- 실패하면 프로필별 아티팩트를 아래 절차대로 검토한다. 의도한 이미지만 기준 폴더에 반영하고 커밋한 뒤 PR을 만든다. 성공하면 바뀐 화면이 없다는 뜻이다.
- 촬영 결과는 필수 검사가 아니다(`capture-visual`). PR의 `visual`은 PR을 만든 뒤 다시 실행된다. 다만 병합 도구는 실패한 실행이 남은 커밋을 받지 않는다. 기준 이미지를 커밋하지 않을 때(흔들림, 배치 실패)는 원인을 고쳐 새 커밋을 올리거나 촬영을 다시 실행해 성공시킨다.
- 로컬과 CI 모두 프로필마다 새 DB에서 촬영한다. 어두운 큰 글자 화면은 기본 화면을 먼저 찍었는지에 따라 데이터가 달라지기 때문이다. 2026-12-20 이전에 만든 로컬 기준(`tests/visual/local-*/dark-large`)은 이 방식으로 다시 만든다.

## 차이가 검출되면

1. CI는 기본 화면(`visual (default)`)과 어두운 큰 글자 화면(`visual (dark-large)`)을 각각 새 DB에서 나눠 촬영한다. 필수 검사 `visual`은 두 결과가 모두 성공해야 통과한다. 실패한 쪽의 요약에서 파일명과 차이를 확인하고, 해당 Actions 실행의 `mingle-visual-프로필-실행번호-시도번호` 아티팩트를 내려받는다. 저장 기간은 7일이다. 로컬에서 한쪽만 촬영하려면 `MINGLE_LAYOUT_PROFILE=default` 또는 `dark-large`를 붙인다.
2. 압축을 풀고 `index.html`에서 화면을 선택해 기준, 변경 후, 차이를 번갈아 본다. `comparison.md`에서도 목록을 볼 수 있다. `expected`는 기준, `current`는 새 화면, `diff`는 차이가 난 위치를 표시한 이미지다. 추가·삭제·크기 변경은 대응하는 원본을 확인한다. 촬영 전에 실패했다면 실행 로그부터 확인한다.
3. 같은 크기의 이미지는 pixelmatch의 색 차이 기준 0.1로 비교한다. 글자 가장자리의 안티앨리어싱을 제외한 차이가 이미지당 12픽셀을 넘으면 실패한다. 크기 변경, 기준이나 현재 이미지 누락도 실패한다.
4. 의도하지 않은 차이는 원인을 수정한다. 의도한 변경은 PC·모바일, 기본·큰 글자와 같은 컴포넌트를 쓰는 다른 화면을 함께 검토한다. 변경 이유를 PR에 쓰고 해당 이미지 파일만 같은 경로의 Linux 기준 폴더(`tests/visual/linux-x64`)에 반영한다. 새 실행에서 네 검사가 모두 통과해야 한다.

## 로컬에서 재현하기

잠금 파일의 의존성과 Chromium을 준비한다. [로컬 제품 검사](../../../apps/server/README.md#반복-검사와-복구)는 Docker 없이 실행한다. CI와 같은 환경이 필요하면 명령 앞에 `MINGLE_DB=docker`를 붙인다. `pnpm run test:layout`은 배치만, `pnpm run test:visual`은 배치와 스크린샷을 검사한다. 기능 검사와 테스트 DB 포트가 같으므로 로컬에서는 순서대로 실행한다.

GitHub는 Ubuntu 24.04 x64를 사용한다. OS별 글꼴 렌더링 차이 때문에 macOS 등 다른 환경에서는 `tests/visual/local-플랫폼-아키텍처`에 비교용 기준을 별도로 두고 Git에서 제외한다. 기준이 없으면 첫 실행이 실패한다. 변경 전 코드에서 찍은 결과를 검토하고 다음과 같이 로컬 기준을 한 번 만든다. 이미 있는 폴더는 덮어쓰지 않는다.

```sh
target="tests/visual/local-$(node -p "process.platform + '-' + process.arch")"
mkdir -p tests/visual
mkdir "$target" && rsync -a --include='*/' --include='*.png' --exclude='*' test-results/visual/current/ "$target/"
pnpm run test:visual
```

검사마다 `test-results/visual`을 비우므로 보존할 자료는 먼저 다른 폴더에 복사한다. Linux 기준은 해당 PR의 GitHub 실행 결과로만 갱신한다.

## 병합 절차

공개 저장소의 [main 보호 규칙](../../../.github/main-checks.json)은 PR과 최신 기준 반영, 필수 검사 4종을 요구한다. 별도의 [소유자 규칙](../../../.github/main-owner.json)은 `main` 변경 자체를 막는다. 두 규칙은 유일한 저장소 관리자인 소유자만 우회해 PR을 병합하거나 [main에 바로 반영](../../../.agents/skills/mingle-pr/SKILL.md#main에-바로-반영)할 수 있다. [이력 규칙](../../../.github/main-history.json)은 강제 푸시와 삭제를 막고 우회 대상이 없다. 관리자를 추가하면 그 계정도 병합하고 직접 푸시할 수 있으므로 먼저 규칙을 바꾼다. 세 파일은 GitHub 저장소 규칙의 원본이다. 바꿀 때는 파일을 고쳐 main에 반영한 뒤 소유자가 `gh api --method PUT repos/dhkim1522/mingle/rulesets/<규칙 ID> --input <파일>`로 적용하고, 다시 조회해 값이 같은지 확인한다. 새 규칙은 `POST repos/dhkim1522/mingle/rulesets`로 만든다. 병합 도구는 검사 출처와 실제 성공 여부, 소유자 계정인지를 확인한다. 협업자 PR은 소유자가 작업 대화에서 승인한 커밋과 최신 커밋이 같은지도 확인한다. 대화에서 승인했는지는 GitHub가 확인할 수 없으므로 에이전트가 [병합 절차](../../../.agents/skills/mingle-pr/SKILL.md#승인과-병합)로 지킨다. 공개 범위나 요금제를 바꾸면 [보호 규칙 지원 범위](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)를 확인한다.

1. 새 복제본마다 루트에서 `pnpm run guard:install`을 한 번 실행한다. [Git 훅](../../../scripts/git/pre-push)이 원격 `main`에 푸시하기 전에 소유자 계정인지, 최신 main에서 이어지는지, DB·로그인·권한·배포 검사 변경이 없는지, [푸시 명령](../../../scripts/push-main.mjs)(`pnpm run push:main`)의 검사를 통과한 커밋인지 확인한다. 하나라도 실패하거나 강제 푸시·삭제이면 막는다. 설치할 때 복사한 훅은 브랜치를 바꿔도 유지된다. 예전에 설치한 이 저장소의 훅은 다시 설치하면 새 훅으로 바뀐다. 기존에 다른 훅이나 별도 경로를 쓰고 있으면 설치를 중단한다.
2. 작업 브랜치를 푸시하고 `main` 대상 PR을 연다. 같은 PR에 새 커밋이 올라오면 이전에 실행 중이던 검사를 취소한다. 수동 실행은 유지한다.
3. GitHub CLI에 로그인한 상태에서 `pnpm run pr:check <PR 번호>`로 확인한다. [병합 도구](../../../scripts/merge-checked.mjs)가 실행 출처, PR, 커밋, 네 검사 결과와 최신 `main` 반영 여부를 점검한다. 검사가 없거나 대기·실패·취소 상태면 중단한다. 기준 브랜치가 앞서 있으면 먼저 반영하고 다시 검사한다.
4. 협업자는 `@dhkim1522`에게 리뷰를 요청하고 직접 병합하지 않는다. 소유자 세션의 에이전트는 [병합 절차](../../../.agents/skills/mingle-pr/SKILL.md#승인과-병합)에 따라 소유자 본인 PR은 `pnpm run pr:merge <PR 번호>`로, 협업자 PR은 소유자의 승인을 받은 뒤 `pnpm run pr:merge <PR 번호> <승인받은 커밋의 전체 SHA>`로 병합한다. 같은 조건을 다시 검증하고 확인한 커밋 SHA를 지정해 squash 병합한다. 병합 요청은 PR의 커밋만 고정하므로 마지막 조회 직후 `main`이 바뀌는 상황까지 막을 수는 없다. `<PR 번호>` 자리에는 숫자만 넣는다.

`pnpm run test:guards`로 임시 저장소와 가상 PR에서 차단 동작을 확인한다. 훅을 해제할 때는 `pnpm run guard:remove`를 쓴다. 설치본과 원본이 다르면 삭제하지 않는다.
