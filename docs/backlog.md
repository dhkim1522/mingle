# 구현 작업 분할표

**GitHub 마일스톤 5개와 이슈 27개 초안**이다. 이 표는 GitHub 이슈 등록 현황과 별도로 관리한다. [Phase 2 로컬 앱](../apps/server/README.md)에서 01~09와 11~14의 대표 흐름을 구현했다. 백그라운드 처리, 운영자 업무 원문 정정, 인사 업무, 첨부와 정책 연동 등 각 행의 나머지 조건은 전체 인수 시험까지 추적한다. 번호는 이 문서 안의 식별자다. 선행 작업이 같은 행은 범위가 겹치지 않으면 병렬로 진행할 수 있다. 공통 계약 변경은 한 담당자가 먼저 확정한다.

- M1의 02와 03, M2의 08~10, M3와 M4의 독립 작업은 병렬로 준비한다. 파일·인사·승인 연동은 표의 선행 조건을 따른다.
- 한 달 목표는 M5의 24까지 필요한 범위다. 18~20은 모두 정식 첫 출시 인수 시험에 포함한다. 27은 별도 후속이다.
- 각 행에 적은 시안과 아래 API 대조표, 완료 기준을 이슈 본문으로 사용한다. 수정할 때는 권한·취소·오류·재시도 시험과 복구 절차를 같이 기록한다.

[로드맵](roadmap.md) · [기술 표준안](architecture/engineering.md) · [시범 운영](product/pilot.md) · [인수 시험](../tests/acceptance/README.md)

## M1 · 웹 공통 기반

| 작업 | 선행 | 대표 시안 | 완료 판단 |
| --- | --- | --- | --- |
| 01 저장소 구성과 품질 검사 | 승인 | 공통 | 기술 표준의 버전으로 설치·타입·계약 검사와 웹·서버 빌드를 반복 실행한다. |
| 02 회사별 저장과 권한 경계 | 01 | [32](design/review.html#32) · [71](design/review.html#71) | 회사 둘에 같은 자원 ID를 두고 읽기·쓰기·백그라운드 처리 시 교차 접근을 거부한다. |
| 03 인증과 비밀번호 복구 | 01 | [46](design/review.html#46) · [90](design/review.html#90) · [63](design/review.html#63) · [64](design/review.html#64) · [65](design/review.html#65) · [66](design/review.html#66) · [67](design/review.html#67) · [106](design/review.html#106) | 실패 응답이 가입 여부를 드러내지 않고 재설정 후 다른 기기 세션이 종료된다. |
| 04 초대 수락과 회사 전환 | 02,03 | [22](design/review.html#22) · [105](design/review.html#105) · [24](design/review.html#24) · [68](design/review.html#68) · [69](design/review.html#69) · [70](design/review.html#70) · [71](design/review.html#71) · [72](design/review.html#72) | 초대 중복 사용을 막고 회사 전환 시 다른 탭의 이전 자료·연결·입력도 지운다. |

## M2 · 도입과 역할

| 작업 | 선행 | 대표 시안 | 완료 판단 |
| --- | --- | --- | --- |
| 05 플랫폼 운영과 회사 등록 | 02,03 | [101](design/review.html#101) · [55](design/review.html#55) · [56](design/review.html#56) · [102](design/review.html#102) | 운영자만 회사를 만들고 최초 관리자를 초대한다. 정지된 회사의 접근을 끊는다. |
| 06 운영 세션과 정정 감사 | 05 | [57](design/review.html#57) · [58](design/review.html#58) · [61](design/review.html#61) · [103](design/review.html#103) · [59](design/review.html#59) | 선택한 회사의 자료만 열고 타인 명의 결재를 거부한다. 접근 종료 후에는 직전 제한 기록만 보인다. |
| 07 조직과 초대, 마지막 관리자 | 04,05 | [20](design/review.html#20) · [21](design/review.html#21) · [73](design/review.html#73) · [74](design/review.html#74) · [75](design/review.html#75) · [76](design/review.html#76) · [25](design/review.html#25) · [26](design/review.html#26) | 다른 회사 역할, 순환 팀, 마지막 관리자 해제와 정지된 사용자의 재초대 우회를 차단한다. |
| 08 주소록과 첫 사용 | 07 | [9](design/review.html#9) · [23](design/review.html#23) · [16](design/review.html#16) | 같은 이름의 동료를 소속으로 구분하고 인사 정보 없이 대화를 연다. |
| 09 관리 홈과 테마, 변경 이력 | 07 | [49](design/review.html#49) · [11](design/review.html#11) · [12](design/review.html#12) · [17](design/review.html#17) · [18](design/review.html#18) · [19](design/review.html#19) · [41](design/review.html#41) · [42](design/review.html#42) · [43](design/review.html#43) · [54](design/review.html#54) | 4개 테마를 미리 본 뒤 확정한 회사에서만 바뀐다. 열람과 취소는 변경 이력에 남기지 않는다. |
| 10 정책 대상과 발행 | 07 | [113](design/review.html#113) · [50](design/review.html#50) · [51](design/review.html#51) · [52](design/review.html#52) · [79](design/review.html#79) · [80](design/review.html#80) · [81](design/review.html#81) · [62](design/review.html#62) · [82](design/review.html#82) | 같은 시점에 팀 예외가 둘이면 거부한다. 하나라도 버전이 다르면 전체 미반영한다. |

## M3 · 대화와 업무

| 작업 | 선행 | 대표 시안 | 완료 판단 |
| --- | --- | --- | --- |
| 11 대화방과 실시간 복구 | 08 | [1](design/review.html#1) · [84](design/review.html#84) · [114](design/review.html#114) · [16](design/review.html#16) · [40](design/review.html#40) | 중복 개인 방을 만들지 않는다. 재연결·재전송 후 같은 메시지는 한 번만 나타난다. |
| 12 프로젝트와 보드 | 07 | [3](design/review.html#3) · [28](design/review.html#28) · [29](design/review.html#29) · [89](design/review.html#89) · [31](design/review.html#31) · [44](design/review.html#44) | 업무당 카드 한 장을 유지한다. 날짜 없는 카드도 찾고 충돌한 변경을 비교할 수 있다. |
| 13 캘린더와 독립 일정 | 12 | [4](design/review.html#4) · [30](design/review.html#30) · [45](design/review.html#45) · [88](design/review.html#88) | 업무를 옮겨도 별도 회의는 그대로다. 날짜 경계와 중복 표시를 검사한다. |
| 14 대화에서 업무 생성 | 11,12 | [2](design/review.html#2) · [13](design/review.html#13) · [14](design/review.html#14) · [109](design/review.html#109) · [110](design/review.html#110) · [111](design/review.html#111) · [87](design/review.html#87) | 다른 팀원은 작성한 업무만 보고 원문과 첨부에 접근하지 못한다. 저장 재시도에도 한 건만 생긴다. |
| 15 첨부 검사와 다운로드 | 07,11 | [85](design/review.html#85) · [86](design/review.html#86) | 임시 첨부 한 건은 본인 메시지에 한 번만 귀속된다. 권한 회수와 검사 실패 시 열 수 없다. |
| 16 업무 알림 | 04,11 | [39](design/review.html#39) · [32](design/review.html#32) | 읽음과 원본 접근을 구분하고 권한 회수 후 제목·미리보기·건수를 제거한다. |

## M4 · 인사와 사내 운영

| 작업 | 선행 | 대표 시안 | 완료 판단 |
| --- | --- | --- | --- |
| 17 인사 정보와 계약 | 07,15 | [10](design/review.html#10) · [27](design/review.html#27) · [77](design/review.html#77) · [53](design/review.html#53) · [78](design/review.html#78) | 발령 적용일과 계약 버전이 남는다. 새 첨부 검사가 실패하면 기존 버전을 유지한다. |
| 18 출퇴근과 재접속 | 10 | [33](design/review.html#33) · [5](design/review.html#5) · [47](design/review.html#47) · [91](design/review.html#91) · [92](design/review.html#92) · [93](design/review.html#93) · [94](design/review.html#94) | 자정을 지나도 같은 근무를 종료한다. 여러 기기와 응답 유실에도 기록은 한 건이다. 모바일 웹에서도 출퇴근과 당일 내역을 확인한다. |
| 19 근태 정정 신청과 검토 | 18,17 | [107](design/review.html#107) · [108](design/review.html#108) | 기존 기록에 대한 본인 신청을 담당 범위의 다른 인사 담당자가 승인하거나 사유와 함께 반려한다. 원본을 보존하고 본인 처리와 이중 판단을 거부한다. |
| 20 휴가 잔액과 이월 | 10,17 | [83](design/review.html#83) · [34](design/review.html#34) | 인사 담당자는 별도 권한 없이 담당 범위의 다른 구성원만 처리한다. 범위 밖 접근과 본인 조정을 차단한다. 두 기간 잔액에 같은 이월을 중복 반영하지 않는다. |
| 21 기안과 결재선 | 10 | [35](design/review.html#35) · [100](design/review.html#100) · [36](design/review.html#36) · [48](design/review.html#48) · [96](design/review.html#96) · [112](design/review.html#112) | 초안은 작성자만 보고 금액 구간으로 결재선을 확인한다. 첫 판단 뒤 회수를 거부한다. |
| 22 합의·위임·종료 | 21 | [97](design/review.html#97) · [98](design/review.html#98) · [99](design/review.html#99) · [104](design/review.html#104) · [37](design/review.html#37) · [38](design/review.html#38) | 병렬 전원 동의와 한 명의 반려, 대결 기간 만료, 담당자 정지와 판단 경합을 확인한다. |
| 23 휴가 신청과 승인 | 18,20,22,13 | [6](design/review.html#6) · [7](design/review.html#7) · [8](design/review.html#8) · [15](design/review.html#15) · [95](design/review.html#95) | 최종 승인에서만 차감하고 부재를 표시한다. 잔액이 부족하면 승인과 차감을 함께 보류한다. |

## M5 · 검증과 도입

| 작업 | 선행 | 대표 시안 | 완료 판단 |
| --- | --- | --- | --- |
| 24 소수 사용자 웹 시범 | 06,09,13,14 | [109](design/review.html#109) · [110](design/review.html#110) · [111](design/review.html#111) · [87](design/review.html#87) · [44](design/review.html#44) · [45](design/review.html#45) | 가상 자료로 처음 쓰는 사용자와 두 가지 핵심 과제를 관찰한다. 확인하지 않은 기능을 따로 적는다. |
| 25 정식 첫 출시 인수 시험 | 06,09,13~23 | 공통 | 두 회사 격리, 중복, 부하 40명·120명, 복구와 배포 복귀를 검증한다. 실패한 항목을 다시 시험한다. |
| 26 전사 도입 판단 | 24,25 | 공통 | 운영 책임자가 인수 증거와 복귀 절차를 확인하고 확대·보류를 결정한다. |
| 27 자료 가져오기 검토 | 후속 | [60](design/review.html#60) | 허용된 내보내기 항목만 시험한다. 임시 자료가 소속·권한을 만들거나 초대를 보내지 않는다. |

[화면과 API 대조표](design/contract-map.md) · [통합 검토](review.md)
