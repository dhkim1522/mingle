# 밍글 화면설계서 v1

2026년 12월 15일 기준 · 화면 84개 · PC와 모바일 PNG 168장

압축을 풀고 [화면설계서](index.html)를 열어 보세요. 인터넷에 연결하지 않아도 됩니다. 화면 이동과 이력 상세 보기를 지원하며 로그인, 입력, 저장은 실제로 실행되지 않습니다. 인물과 업무 정보는 가상 예시입니다.

## 화면 살펴보기

- 왼쪽 목록에서 화면을 선택하거나 이름과 번호로 검색하세요. 좁은 창에서는 왼쪽 위 메뉴 버튼으로 목록을 열 수 있습니다.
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
| 고객사 관리 | [관리 홈](index.html#home) · [조직·계정](index.html#members) · [정책 설정](index.html#rules) |
| 시작·개인 설정 | [서비스 소개](index.html#landing) · [로그인](index.html#login) · [화면 설정](index.html#settings) |
| 대화·주소록 | [대화 시작](index.html#start) · [그룹 대화](index.html#chat) · [주소록](index.html#contacts) |
| 업무·캘린더 | [업무 보드](index.html#board) · [팀 캘린더](index.html#calendar) |
| 전자결재 | [결재 대기](index.html#approvals) · [새 기안](index.html#compose) |
| 근태·휴가·인사 | [내 근태](index.html#attendance) · [내 휴가](index.html#leave) · [인사 정보](index.html#hr) |

[화면 목록](screens.csv)에 화면 번호, 설계 의도, 기기별 PNG 경로를 담았습니다. 모든 이미지는 라이트 모드 기준입니다. 로고, 심볼, 일러스트는 밍글 자산이며 Noto Sans KR과 Lucide의 라이선스는 assets 폴더에 있습니다.
