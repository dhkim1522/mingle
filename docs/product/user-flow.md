# 사용자별 검토 시나리오

[전체 114개 시안](../design/review.html#gallery) · [제품 요구사항](prd.md) · [정책과 예외](policies.md) · [화면 구조](ia.md)

역할을 바꿔 가며 결과를 비교한다. 각 링크는 해당 상태의 가상 예시를 연다. 한 사람이 여러 사용자의 실제 권한을 얻거나 데이터를 저장하는 동작은 일어나지 않는다.

## 1. 관리자가 팀을 만들고 구성원이 합류한다

1. 고객사 관리자가 [팀을 만들고](../design/review.html#26) [초대](../design/review.html#21)할 이메일·팀·역할을 정한다. [초대 관리](../design/review.html#73)에서 미수락 건을 다시 보내거나 취소한다.
2. 신규 사용자는 [계정 생성](../design/review.html#22) 후 초대를 수락한다. [기존 사용자](../design/review.html#105)는 로그인한 계정의 이메일과 초대가 일치하는지 확인한다. [만료된 링크](../design/review.html#24)는 재발급을 안내한다.
3. 첫 로그인 후 [비어 있는 대화 목록](../design/review.html#23)에서 동료를 찾는다. [조직도](../design/review.html#9)에서 소속을 확인하고 [1:1 대화](../design/review.html#16)를 연다. 같은 동료를 다시 선택하면 기존 방이 열린다.

| 사용 중 문제가 생기면 | 확인할 결과 |
| --- | --- |
| [로그인 실패](../design/review.html#90) | [재설정 요청](../design/review.html#63) 후 [메일 안내](../design/review.html#64)를 확인한다. [새 비밀번호](../design/review.html#65)를 정하면 [완료](../design/review.html#66) 후 다시 로그인한다. [기한이 지난 링크](../design/review.html#67)는 새로 받는다. |
| 회사를 바꾸려는 경우 | [내 계정](../design/review.html#72)에서 [전환](../design/review.html#70) 전에 저장하지 않은 내용을 확인한다. [선택한 회사](../design/review.html#68)의 메뉴와 역할만 표시된다. |
| [로그인 만료](../design/review.html#106) 또는 [접근 종료](../design/review.html#71) | 세션과 현재 소속을 확인한다. [활성 소속이 없으면](../design/review.html#69) 회사 데이터를 감추고 초대 확인으로 이동한다. |

## 2. 개인 대화의 요청을 팀 업무로 바꾼다

**시범 과제 A**　개인 대화 참여자와 같은 팀의 다른 사람이 업무를 열었을 때 보이는 내용을 비교한다.

1. [김하늘이 윤하린에게 보낸 요청](../design/review.html#109)에서 ‘업무 만들기’를 연다. 윤하린이 직접 ‘환영 키트 시안 정리’를 입력한다.
2. [공유할 내용](../design/review.html#110)에서 제목·담당자·18일 마감일을 확인하고 ‘8명에게 공유하고 만들기’를 누른다. 프로덕트팀 전체가 업무를 볼 수 있다. 원문과 파일은 복사하지 않는다. 팀을 바꾸면 담당자·프로젝트와 공유 확인을 초기화한다.
3. [참여자 시점](../design/review.html#111)에서 업무와 원문 링크를 확인한다. 대화에 없던 [팀원 최지우](../design/review.html#87)는 같은 업무만 본다. 반대로 팀 권한이 없는 대화 상대에게는 업무가 보이지 않는다.

**그룹 대화와 첨부**　[방 만들기](../design/review.html#84)에서 동료를 선택하고 [새 그룹 대화](../design/review.html#114)를 확인한다. 첨부는 [검사 중](../design/review.html#85)에는 열 수 없다. [반려된 파일](../design/review.html#86)을 교체할 때 입력한 메시지는 유지한다.

**팀 대화의 별도 예시**　[팀 대화](../design/review.html#1)에서도 [업무 작성](../design/review.html#2)과 공유 확인을 거친다. [등록 결과](../design/review.html#13)에서 [업무 상세](../design/review.html#14)를 연다. [전송 실패](../design/review.html#40) 후 같은 요청을 재시도해도 메시지와 업무가 중복되지 않는다.

## 3. 업무 마감일만 옮기고 회의는 유지한다

**시범 과제 B**　업무 날짜를 바꾼 뒤 팀 보드와 달력에서 같은 업무인지 확인한다.

1. [팀 보드](../design/review.html#3)에서 ‘환영 키트 시안 정리’를 찾는다. [캘린더](../design/review.html#4)에서 같은 업무와 18일 회의를 구별한다. 회의는 [별도 일정 등록](../design/review.html#30)과 [일정 상세](../design/review.html#88)에서 관리한다.
2. 담당자는 [참여자 상세](../design/review.html#111)의 ‘마감일 수정’을 연다. [업무 편집](../design/review.html#44)에서 상태를 ‘진행 중’으로 바꾸고 마감일을 다음 주 월요일인 21일로 옮긴다. [변경 결과](../design/review.html#45)의 보드와 캘린더에서 날짜가 일치하고 회의는 18일에 남는다.

**다른 시작점**　팀장은 [프로젝트](../design/review.html#28)를 만들고 구성원은 [새 업무](../design/review.html#29)를 추가한다. [빈 보드](../design/review.html#89)에서는 프로젝트 없이도 첫 업무를 만들 수 있음을 안내한다.

**복구**　[동시 수정](../design/review.html#31)이 감지되면 다른 사람이 저장한 값과 내 입력을 비교하고 다시 확인한다. [알림](../design/review.html#39)을 눌렀을 때 권한이 없으면 [접근 제한](../design/review.html#32)을 안내하고 미리보기도 지운다.

## 4. 출퇴근하고 잘못 기록한 시각을 확인한다

- **웹**　[출근 전](../design/review.html#33)에서 출근한 뒤 [근무 중](../design/review.html#5) 화면의 시각을 확인한다. 퇴근 후 [하루 기록](../design/review.html#47)에 두 시각이 함께 보인다.
- **모바일 웹**　외근자가 [출근](../design/review.html#91)하고 [진행 중인 근무](../design/review.html#92)를 확인한 뒤 [퇴근](../design/review.html#93)한다. [응답이 끊겼다면](../design/review.html#94) 현재 근무를 다시 확인한다. 다른 기기에서 같은 근무를 중복 생성하지 않는다.
- **근태 정정**　실제 종료 시각이 18:30인데 18:08로 기록한 가상 사례다. 구성원은 [정정 요청](../design/review.html#107)에 시각과 사유를 적고, 해당 구성원의 [인사 담당자](../design/review.html#108)는 원본을 대조해 승인하거나 사유와 함께 반려한다. 본인 신청은 직접 처리하지 않는다.

## 5. 휴가와 일반 기안의 결재 결과를 비교한다

인사 담당자는 담당 범위의 다른 구성원을 선택해 [잔액을 부여·이월·조정](../design/review.html#83)한다. 별도 휴가 관리 권한은 필요하지 않다.

구성원은 [내 휴가](../design/review.html#34)에서 잔액을 확인하고 [휴가 신청](../design/review.html#6)에서 차감 예정량을 본다. 신청을 작성하면 연결된 결재 초안이 생긴다. [일반 기안](../design/review.html#35)은 결재 메뉴에서 시작한다. 두 경로 모두 상신 전까지 작성자만 초안을 본다.

| 시험할 경로 | 결과 |
| --- | --- |
| [최종 결재](../design/review.html#7) 후 [승인](../design/review.html#8) | 잔액 8일에서 하루를 승인한 예에서는 7일이 남는다. [팀 캘린더](../design/review.html#15)에는 이름·기간·부재만 보인다. |
| [반려 사유](../design/review.html#37)와 [신청자 결과](../design/review.html#38) | 사유를 확인하고 새로 신청한다. 잔액은 그대로다. |
| [잔액 부족](../design/review.html#95) | 필요한 480분에 비해 240분만 남았다. 상신 전이면 신청을 다시 작성한다. 최종 승인 단계라면 결재 중을 유지하고 차감하지 않는다. |
| [올린 문서](../design/review.html#36)에서 [회수](../design/review.html#48) | 첫 판단 전만 가능하다. 판단과 회수가 동시에 들어오면 먼저 확정된 결과 하나를 보여준다. |
| [임시 저장한 구매 요청](../design/review.html#100) | 가상 기준인 100만 원에 도달해 추가 승인 단계가 생긴다. 상신 후 정책을 바꾸더라도 이 문서의 결재선은 유지한다. |
| [결재함](../design/review.html#96)에서 [병렬 합의](../design/review.html#97) | 두 명 중 한 명만 판단한 상태에서는 다음 단계가 열리지 않는다. [참조 문서](../design/review.html#112)는 읽기만 가능하다. |
| [위임 신청](../design/review.html#98)과 [대결자 판단](../design/review.html#99) | 범위와 처리 시각이 맞는지 확인한다. 예시에서는 일반 기안만 처리하고 23일 오전 9시부터 원 결재자가 다시 맡는다. |
| [미처리 결재자 정지](../design/review.html#104) | 기안자는 시스템 종료 사유를 확인하고 새 결재선을 구성한다. 이미 남긴 판단은 원문에만 보존한다. |

## 6. 고객사 관리자가 설정을 바꾸고 인사 담당자가 기록을 확인한다

1. [관리 홈](../design/review.html#49)에서 [미설정 기준](../design/review.html#113)이 있으면 먼저 등록한다. [근무표](../design/review.html#79), [휴가 단위·이월](../design/review.html#80), [금액별 결재선](../design/review.html#81)을 확인한다. [변경 검토](../design/review.html#62)에서 적용 대상과 시점을 확인한다. [다른 관리자가 먼저 저장](../design/review.html#82)하면 전체 변경을 보류하고 최신 버전과 비교한다.
2. [라일락](../design/review.html#11), [포레스트](../design/review.html#12), [오션](../design/review.html#17), [테라코타](../design/review.html#18)를 미리 본다. 각 색상의 [라일락 결과](../design/review.html#41), [포레스트 결과](../design/review.html#19), [오션 결과](../design/review.html#42), [테라코타 결과](../design/review.html#43)를 비교한다. 적용 전에는 다른 구성원의 화면이 바뀌지 않는다.
3. 인사 담당자는 [인사 등록](../design/review.html#77)과 [소속 이력 추가](../design/review.html#27), [계약 버전 등록](../design/review.html#78)을 처리한다. [이월 예시](../design/review.html#83)에서는 원래 기간의 720분 중 480분을 새 기간으로 옮긴다.
4. 관리자는 [계정 정지](../design/review.html#74) 전에 기존 접속과 미처리 문서의 영향을 확인한다. [마지막 관리자](../design/review.html#75)는 후임 지정 후에만 해제할 수 있다. [변경 이력](../design/review.html#54)에는 확정한 설정과 계정 변경만 보인다.

## 7. 개발자가 한 고객사의 자료를 확인하고 접근을 끝낸다

[운영자 로그인](../design/review.html#101) 후 [회사를 선택](../design/review.html#57)한다. 사유를 입력하고 비밀번호를 재확인하면 고객사 승인 없이 해당 회사의 모든 자료를 열 수 있다. [운영 중](../design/review.html#58)에는 대상과 운영자 신분을 계속 표시한다.

[회사 자료](../design/review.html#61)에서 [업무 마감일 정정](../design/review.html#103)을 검토한다. 변경 전후와 실제 작업자를 남기고 다른 사람 명의로 전송·출근·결재·서명할 수 없도록 한다. 접근을 끝내면 [운영 기록](../design/review.html#59)으로 결과를 확인한다. 이전 회사의 자료를 다시 열려면 대상과 권한을 새로 확인한다.

[역할별 권한](../architecture/access.md) · [처리 순서](../architecture/sequences.md) · [시범 운영 판단표](pilot.md)
