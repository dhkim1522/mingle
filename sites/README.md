# 밍글 웹 호스팅용 파일

두 페이지를 서로 다른 도메인에 올리거나 같은 도메인의 하위 경로로 나눌 수 있다. 이미지, 아이콘, CSS와 JavaScript를 각 폴더에 포함했다. 랜딩에는 `wordmark.svg`, `mingle-kit.svg`, `font.css`, `share.png`, `files/`와 `noto-LICENSE.txt`도 함께 배포한다. 별도 빌드, 로그인, 분석 스크립트가 없다. 랜딩의 도입 문의만 같은 주소의 밍글 서버에 보낸다.

| 목적 | 배포 루트 | 시작 파일 | 내용 |
| --- | --- | --- | --- |
| 서비스 랜딩 | `sites/landing` | [index.html](landing/index.html) | 서비스 미리보기 5종, 요금 안내, FAQ, 도입 문의 |
| 프로젝트 포트폴리오 | `sites/portfolio` | [index.html](portfolio/index.html) | 기획 배경과 범위, 대표 화면 16개, 테마 4종, 구조·관계도·순서도, 평가 계획 |

도입 문의 양식은 [밍글 서버](../apps/server/README.md#도입-문의-메일)가 제공하는 주소에서만 전송된다. 랜딩만 정적 호스팅에 올리면 문의를 보낼 수 없다. 계정 발급 시 서비스 접속 주소를 별도로 안내한다.

## 배포 절차

1. 두 폴더에서 각각 `index.html`을 열어 내용을 확인한다. 갤러리와 확대 보기는 자바스크립트를 사용한다.
2. 정적 호스팅 프로젝트마다 위 배포 루트 하나를 지정한다. 빌드 명령은 비워 둔다. 압축 업로드라면 ZIP 바로 아래에 `index.html`, `style.css`, `view.js`, `mark.svg`, `lucide-license.txt`, `screens/`가 있어야 한다.
3. 같은 사이트에 올릴 때는 랜딩 폴더의 **내용물**을 루트에 두고 포트폴리오 폴더의 내용물을 `/portfolio/`에 둔다. 각 폴더의 같은 이름 파일은 서로 다르다. 경로 끝에 `/`가 붙는 주소로 연다.
4. 연결할 도메인을 확정한 뒤 HTTPS와 공유 미리보기를 확인한다. 공유 이미지 주소(`og:image`)는 시범판 주소로 적혀 있으므로 새 도메인으로 바꾼다. 공개 전 서비스 이름 사용 가능 여부, 기획 단계 안내와 시안의 공개 범위를 다시 확인한다.
5. 새 버전은 두 경로에서 캐시를 비우고 첫 화면, 모바일 메뉴, 이미지 확대와 닫기, 테마와 설계도 전환을 점검한다. 이전 ZIP을 보관해 필요하면 동일 경로에 복원한다.

저장소 루트, 상위 `sites` 전체, `docs/design/review.html`은 공개 대상에서 뺀다. 화면의 회사와 인물은 모두 예시다. 실사용자 이름, 고객사 자료, 내부 운영자 화면이나 계정 정보를 공개용 이미지로 교체하지 않는다.

## 파일 갱신

- `index.html`에 소개 문구와 구조, `style.css`에 반응형 스타일, `view.js`에 화면 목록·설명과 선택 동작을 둔다. 이미지 경로는 문서 기준 상대 경로다.
- 랜딩의 미리보기 01·03·04·07·06은 v1의 대화·업무 보드·캘린더·결재 대기·근태 예시를 사용한다. 포트폴리오의 `screens/NN.png`는 [전체 검토본](../docs/design/review.html#gallery)의 화면 번호와 같다. 원본은 1440 × 900이다. 화면을 교체하면 커밋 전에 `pnpm run png:optimize <파일.png ...>`로 무손실 압축한다. 포트폴리오의 `relations.svg`, `work.svg`, `leave.svg`는 [관계도](../docs/architecture/domain-model.md)와 [처리 순서](../docs/architecture/sequences.md)에서 공개용으로 고른 그림이다.
- 카카오톡 등에 링크를 보내면 나오는 이미지는 랜딩의 `share.png`(1200×600)다. `mingle-kit.svg`를 첫 화면 배경 위에 놓고 만들었다. 이미지를 바꾸면 파일 이름도 바꿔 예전 미리보기가 남지 않게 한다.
- 랜딩의 요금을 바꾸면 `index.html`의 요금표·타사 비교와 `view.js`의 계산 기준, [배치 검사](../tests/product/landing.mjs)를 함께 고친다. 타사 요금을 다시 확인하면 비교 날짜도 바꾼다.
- 아이콘 라이선스를 함께 배포한다. 새 이미지나 설계도를 추가할 때는 가상 데이터만 포함됐는지 확인하고, 변경한 화면과 숫자를 각 페이지에 반영한다.

저장소 루트에서 아래 명령을 실행하면 현재 폴더에 두 개의 ZIP이 만들어진다. 배포할 파일을 확인한 뒤 실행한다.

```sh
(cd sites/landing && zip -X ../../mingle-landing.zip index.html style.css view.js mark.svg share.png lucide-license.txt screens/*.png)
(cd sites/portfolio && zip -X ../../mingle-portfolio.zip index.html style.css view.js mark.svg lucide-license.txt screens/*.png screens/*.svg)
```
