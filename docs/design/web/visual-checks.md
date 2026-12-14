# 화면 변경 검토와 병합 절차

## PR에서 확인할 항목

`main`을 대상으로 하는 PR에는 경로 필터 없이 네 가지 검사를 실행한다. 모두 같은 커밋에서 성공했는지 확인한다.

| GitHub 검사 | 실행 내용 |
| --- | --- |
| design | 공통 컴포넌트, 디자인 토큰, 화면 명세, Storybook과 접근성 |
| product | 기능, 접근 범위, 복구, 생성된 계약, 푸시·병합 제어와 시범판 이미지 |
| visual | 실제 웹 앱의 화면 배치, 접근성, 메뉴·탭 이동과 스크린샷 차이 |
| rendering | 초기 HTML부터 로그인과 역할별 메뉴 이동까지 매 프레임의 로딩 위치, 공백, 글자 너비·높이·좌표 및 정적 파일 캐시 |

[첫 화면 검사](../../../tests/product/rendering.mjs)는 `pnpm run test:rendering`으로 실행한다. 기능·배치·화면 검사와 같은 임시 DB 포트를 사용하므로 로컬에서는 순서대로 실행한다. Chromium과 WebKit에서 새 브라우저 환경, 느린 CSS·글꼴·세션 응답을 확인한다. Chromium은 캐시가 있는 재진입과 세 역할의 로그인, 새로고침, 메뉴 이동도 검사한다. 보안 쿠키가 필요한 WebKit 로그인은 별도 HTTPS에서 확인한다.

매 프레임 실제 텍스트 범위를 측정한다. 고정된 제목과 메뉴의 위치 또는 크기가 1px보다 크게 바뀌거나 로딩 표시가 가운데를 벗어나면 실패한다. 초기 검사는 글꼴이 도착하기 전부터 측정하고, 최종 이미지 비교는 가상 문서의 한글 글꼴을 미리 준비해 안정된 화면끼리 비교한다. `rendering` 오류를 기준 이미지 변경으로 처리하지 않는다.

`visual`은 가상 회사의 56개 화면 상태를 5가지 너비에서 두 번 확인한다. 스크린샷은 1440px, 390px, 320px의 보이는 영역을 비교한다. 기본 화면 56개와 로그인 후 다크 모드·큰 글자 53개를 합쳐 327장이다. 긴 화면의 아래쪽, 터치감, 자연스러운 문구와 키보드 동선은 직접 검토한다.

[가상 데이터 설정](../../../tests/product/visual-fixture.mjs)은 업무 날짜와 운영 기록 예시, 표시 시각과 휴가 기간을 맞춘다. 구성원별 아바타 색은 테스트 전용 ID로 고정한다. 로그인 전 빈 양식과 가상 회사 화면만 포함하며 비밀번호, 회사 자료, 인증값을 캡처하지 않는다. 기능 검사는 실제 시각과 임의의 구성원 ID를 사용한다.

## 차이가 검출되면

1. 실패한 `visual`의 요약에서 파일명과 차이를 확인한다. 해당 Actions 실행의 `mingle-visual-실행번호-시도번호` 아티팩트를 내려받는다. 저장 기간은 7일이다.
2. 압축을 풀고 `index.html`에서 화면을 선택해 기준, 변경 후, 차이를 번갈아 본다. `comparison.md`에서도 목록을 볼 수 있다. `expected`는 기준, `current`는 새 화면, `diff`는 차이가 난 위치를 표시한 이미지다. 추가·삭제·크기 변경은 대응하는 원본을 확인한다. 촬영 전에 실패했다면 실행 로그부터 확인한다.
3. 같은 크기의 이미지는 pixelmatch의 색 차이 기준 0.1로 비교한다. 글자 가장자리의 안티앨리어싱을 제외한 차이가 이미지당 12픽셀을 넘으면 실패한다. 크기 변경, 기준이나 현재 이미지 누락도 실패한다.
4. 의도하지 않은 차이는 원인을 수정한다. 의도한 변경은 PC·모바일, 기본·큰 글자와 같은 컴포넌트를 쓰는 다른 화면을 함께 검토한다. 변경 이유를 PR에 쓰고 해당 이미지 파일만 같은 경로의 [Linux 기준 폴더](../../../tests/visual/linux-x64)에 반영한다. 새 실행에서 네 검사가 모두 통과해야 한다.

## 로컬에서 재현하기

Docker와 잠금 파일의 의존성, Chromium을 준비한다. `pnpm run test:layout`은 배치만, `pnpm run test:visual`은 배치와 스크린샷을 검사한다. 기능 검사와 테스트 DB를 공유하므로 로컬에서는 순서대로 실행한다.

GitHub는 Ubuntu 24.04 x64를 사용한다. OS별 글꼴 렌더링 차이 때문에 macOS 등 다른 환경에서는 `tests/visual/local-플랫폼-아키텍처`에 비교용 기준을 별도로 두고 Git에서 제외한다. 기준이 없으면 첫 실행이 실패한다. 변경 전 코드에서 찍은 결과를 검토하고 다음과 같이 로컬 기준을 한 번 만든다. 이미 있는 폴더는 덮어쓰지 않는다.

```sh
target="tests/visual/local-$(node -p "process.platform + '-' + process.arch")"
mkdir -p tests/visual
mkdir "$target" && rsync -a --include='*/' --include='*.png' --exclude='*' test-results/visual/current/ "$target/"
pnpm run test:visual
```

검사마다 `test-results/visual`을 비우므로 보존할 자료는 먼저 다른 폴더에 복사한다. Linux 기준은 해당 PR의 GitHub 실행 결과로만 갱신한다.

## 비공개 저장소의 병합 절차

GitHub Free에서 비공개 저장소를 유지한다. [브랜치 보호 적용 범위](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) 때문에 GitHub 웹의 병합 버튼이나 다른 클라이언트에서는 이 절차를 강제할 수 없다. [검사 목록](../../../.github/main-checks.json)은 로컬 병합 도구가 읽는다.

1. 새 복제본마다 루트에서 `pnpm run guard:install`을 한 번 실행한다. [Git 훅](../../../scripts/git/pre-push)이 이 저장소의 모든 원격 `main`에 대한 직접 푸시, 강제 푸시, 삭제를 막는다. 설치할 때 복사한 훅은 브랜치를 바꿔도 유지된다. 기존에 다른 훅이나 별도 경로를 쓰고 있으면 설치를 중단한다.
2. 작업 브랜치를 푸시하고 `main` 대상 PR을 연다. 같은 PR에 새 커밋이 올라오면 이전에 실행 중이던 검사를 취소해 Actions 사용량을 줄인다. 수동 실행은 유지한다.
3. GitHub CLI에 로그인한 상태에서 `pnpm run pr:check <PR 번호>`로 확인한다. [병합 도구](../../../scripts/merge-checked.mjs)가 실행 출처, PR, 커밋, 네 검사 결과와 최신 `main` 반영 여부를 점검한다. 검사가 없거나 대기·실패·취소 상태면 중단한다. 기준 브랜치가 앞서 있으면 먼저 반영하고 다시 검사한다.
4. 협업자는 `@dhkim1522`에게 리뷰를 요청하고 직접 병합하지 않는다. 추가 커밋 후에는 다시 검토를 요청한다. 병합 도구는 협업자 PR에 대해 최신 커밋의 소유자 승인을 확인한다. 소유자 본인 PR은 별도 승인 없이 검사한다. [협업 절차](../../../.agents/skills/mingle-pr/SKILL.md)에 따라 소유자가 최신 변경과 승인 여부를 확인한 뒤 `pnpm run pr:merge <PR 번호>`를 실행한다. 같은 조건을 다시 검증하고 확인한 커밋 SHA를 지정해 squash 병합한다. 병합 요청은 PR의 커밋만 고정하므로 마지막 조회 직후 `main`이 바뀌는 상황까지 막을 수는 없다. 두 명령의 `<PR 번호>` 자리에 숫자만 넣는다.

`pnpm run test:guards`로 임시 저장소와 가상 PR에서 차단 동작을 확인한다. 훅을 해제할 때는 `pnpm run guard:remove`를 쓴다. 설치본과 원본이 다르면 삭제하지 않는다.
