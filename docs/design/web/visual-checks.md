# 화면 변경 검토와 병합 절차

## PR에서 확인할 항목

`main`을 대상으로 하는 PR에는 경로 필터 없이 세 가지 검사를 실행한다. 모두 같은 커밋에서 성공했는지 확인한다.

| GitHub 검사 | 실행 내용 |
| --- | --- |
| design | 공통 컴포넌트, 디자인 토큰, 화면 명세, Storybook과 접근성 |
| product | 기능, 접근 범위, 복구, 생성된 계약과 시범판 이미지 |
| visual | 실제 웹 앱의 화면 배치, 접근성, 메뉴·탭 이동과 스크린샷 차이 |

`visual`은 가상 회사의 55개 화면 상태를 5가지 너비에서 두 번 확인한다. 스크린샷은 1440px, 390px, 320px의 보이는 영역을 비교한다. 기본 화면 55개와 로그인 후 다크 모드·큰 글자 53개를 합쳐 324장이다. 긴 화면의 아래쪽, 터치감, 자연스러운 문구와 키보드 동선은 직접 검토한다.

[가상 데이터 설정](../../../tests/product/visual-fixture.mjs)은 업무 날짜와 운영 기록 예시, 표시 시각과 휴가 기간을 맞춘다. 구성원별 아바타 색은 테스트 전용 ID로 고정한다. 로그인 전 빈 양식과 가상 회사 화면만 포함하며 비밀번호, 회사 자료, 인증값을 캡처하지 않는다. 기능 검사는 실제 시각과 임의의 구성원 ID를 사용한다.

## 차이가 검출되면

1. 실패한 `visual`의 요약에서 파일명과 차이를 확인한다. 해당 Actions 실행의 `mingle-visual-실행번호-시도번호` 아티팩트를 내려받는다. 저장 기간은 7일이다.
2. 압축을 풀고 `index.html`에서 화면을 선택해 기준, 변경 후, 차이를 번갈아 본다. `comparison.md`에서도 목록을 볼 수 있다. `expected`는 기준, `current`는 새 화면, `diff`는 차이가 난 위치를 표시한 이미지다. 추가·삭제·크기 변경은 대응하는 원본을 확인한다. 촬영 전에 실패했다면 실행 로그부터 확인한다.
3. 같은 크기의 이미지는 pixelmatch의 색 차이 기준 0.1로 비교한다. 글자 가장자리의 안티앨리어싱을 제외한 차이가 이미지당 12픽셀을 넘으면 실패한다. 크기 변경, 기준이나 현재 이미지 누락도 실패한다.
4. 의도하지 않은 차이는 원인을 수정한다. 의도한 변경은 PC·모바일, 기본·큰 글자와 같은 컴포넌트를 쓰는 다른 화면을 함께 검토한다. 변경 이유를 PR에 쓰고 해당 이미지 파일만 같은 경로의 [Linux 기준 폴더](../../../tests/visual/linux-x64)에 반영한다. 새 실행에서 세 검사가 모두 통과해야 한다.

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

## 병합 제한

[규칙 파일](../../../.github/main-checks.json)은 GitHub Actions의 세 검사를 최신 main 기준으로 요구한다. 파일을 저장하는 것만으로 서버에 적용되지는 않는다. 저장소 관리자 권한과 비공개 저장소의 규칙 세트 지원이 필요하다. 이미 있는 같은 이름의 규칙을 중복 생성하지 않는다. 활성화 후 `gh api repos/dhkim1522/Mingle/rules/branches/main`에서 실제 조건을 확인한다.

[병합 도구](../../../scripts/merge-checked.mjs)는 GitHub CLI로 현재 PR과 실행 출처·커밋·검사 결과·최신 main 포함 여부를 확인한다. 예를 들어 PR 15는 `node scripts/merge-checked.mjs 15`로 점검한다. `--merge`를 붙이면 확인한 SHA만 squash 병합한다. 검사 결과가 없거나 대기 중이거나 실패했으면 병합하지 않는다. 이 명령은 GitHub 웹, 다른 클라이언트의 병합이나 직접 푸시를 제어하지 못한다.
