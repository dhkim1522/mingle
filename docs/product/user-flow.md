# 주요 사용자 흐름

[제품 요구사항](prd.md) · [정책과 예외](policies.md) · [화면 구조](ia.md)

역할별로 자주 하는 일을 처음부터 끝까지 따라간다. 규칙의 근거와 예외는 업무 정책에 둔다.

## 1. 관리자가 팀을 만들고 구성원이 합류한다

1. 관리자가 [팀을 만들고](../design/mingle-v1/index.html#team) 아이디·이름과 소속을 확인한 뒤 [계정을 발급한다](../design/mingle-v1/index.html#issue). 여러 명이면 [명단을 검토](../design/mingle-v1/index.html#import)하고 한 번에 발급한다.
2. 직원은 임시 비밀번호로 로그인해 [새 비밀번호](../design/mingle-v1/index.html#first-login)를 정한다. 이메일 링크 기능을 켜면 개인 이메일의 [최초 설정 링크](../design/mingle-v1/index.html#first)에서 72시간 안에 정하고 로그인한다.
3. 대화가 없으면 [새 대화](../design/mingle-v1/index.html#start-empty)를 연다. [주소록](../design/mingle-v1/index.html#contacts)에서 소속을 확인하고 [1:1 대화](../design/mingle-v1/index.html#direct)를 열 수도 있다. 같은 동료를 다시 선택하면 기존 방이 열린다.

| 사용 중 문제가 생기면 | 처리 |
| --- | --- |
| 로그인 실패 | 아이디·비밀번호를 확인하고, 반복해서 실패하면 잠시 후 다시 시도한다. 비밀번호를 잊었으면 관리자에게 임시 비밀번호 재발급을 요청한다. |
| 비밀번호 찾기 | 이메일 링크 기능을 켠 경우 [아이디를 입력](../design/mingle-v1/index.html#ask)하고 개인 이메일의 링크를 30분 안에 연다. 최초 설정 링크가 만료되거나 등록 주소가 없으면 관리자에게 문의한다. |
| 다른 회사에서 일할 경우 | 작성 중인 내용을 저장하고 로그아웃한 뒤 그 회사에서 발급한 계정으로 로그인한다. |
| [세션 만료](../design/mingle-v1/index.html#expired) | 이전 화면과 소켓을 닫고 재로그인한다. 정지·퇴사 계정은 다시 로그인할 수 없다. |

## 2. 대화의 요청을 팀 업무로 바꾼다

1. 대화 참여자가 [메시지 메뉴](../design/mingle-v1/index.html#message-menu)에서 [업무 만들기](../design/mingle-v1/index.html#from-chat)를 연다. 제목은 직접 입력한다.
2. 공개할 팀과 인원, 담당자, 마감일을 확인하고 ‘팀에 공유’를 누른다. 그 팀 전체가 업무를 볼 수 있다. 원문과 파일은 복사하지 않는다. 팀을 바꾸면 담당자·프로젝트와 공유 확인을 초기화한다.
3. 대화 참여자는 [업무 상세](../design/mingle-v1/index.html#detail)에서 원문 링크를 연다. 대화에 없던 팀원은 같은 업무만 본다. 팀 권한이 없는 대화 상대에게는 업무가 보이지 않는다.

- **그룹 대화**　[새 대화](../design/mingle-v1/index.html#new-room-group)에서 동료를 두 명 이상 고른다.
- **첨부**　첨부할 수 없는 파일은 이유를 알린다. 파일을 바꿔도 입력한 메시지는 유지한다.
- **전송 실패**　[실패한 메시지](../design/mingle-v1/index.html#send-error)를 다시 보내도 메시지와 업무가 중복되지 않는다.

## 3. 업무 마감일만 옮기고 회의는 유지한다

1. [팀 보드](../design/mingle-v1/index.html#board)에서 업무를 찾고 [캘린더](../design/mingle-v1/index.html#calendar)에서 같은 업무와 회의를 구별한다. 회의는 [별도로 등록](../design/mingle-v1/index.html#event)하고 [일정 상세](../design/mingle-v1/index.html#event-detail)에서 관리한다.
2. 담당자가 [업무 상세](../design/mingle-v1/index.html#detail)에서 상태와 마감일을 바꾼다. 보드와 캘린더의 날짜가 함께 바뀌고 회의는 그대로 남는다.

- **다른 시작점**　조직장은 [프로젝트](../design/mingle-v1/index.html#project)를 만들고 구성원은 [새 업무](../design/mingle-v1/index.html#task)를 추가한다. 프로젝트 없이도 첫 업무를 만들 수 있다.
- **동시 수정**　묻지 않고 각자 고친 칸만 저장하며, 같은 칸은 마지막 저장이 남는다.
- **권한이 없을 때**　[알림](../design/mingle-v1/index.html#inbox)을 눌렀을 때 권한이 없으면 접근 제한을 안내하고 미리보기도 지운다.

## 4. 출퇴근하고 잘못 기록한 시각을 고친다

1. [홈](../design/mingle-v1/index.html#today)이나 [내 근무](../design/mingle-v1/index.html#attendance)에서 출근하고 퇴근한다. 근무 형태는 회사가 정한 대로 기록하고 따로 고르지 않는다. PC와 모바일에서 같은 근무를 이어서 쓴다.
2. 응답이 끊겼으면 현재 근무를 다시 확인한다. 다른 기기에서 같은 근무를 중복 생성하지 않는다.
3. 전날 퇴근을 빠뜨렸으면 [할 일](../design/mingle-v1/index.html#today-missed)의 ‘어제 퇴근 시각 입력’에서 정정을 요청하고 오늘은 그대로 출근한다.

- **근태 정정**　[정정 요청](../design/mingle-v1/index.html#correct-request)에 시각과 사유를 적는다. [승인자](../design/mingle-v1/index.html#shift-review)는 원본을 대조해 승인하거나 사유와 함께 반려한다. 본인 신청은 직접 처리하지 않는다.
- **연장근무**　늦게 퇴근했으면 [‘연장근무 신청’](../design/mingle-v1/index.html#attendance-late)에서 채워진 시각을 확인하고 사유만 쓴다. 당일에 신청하지 못했으면 [근무 기록](../design/mingle-v1/index.html#overtime-past)에서 그날을 눌러 신청한다. 승인자는 홈의 할 일에서 [승인하거나 반려](../design/mingle-v1/index.html#overtime-review)한다.

## 5. 휴가와 일반 기안을 결재받는다

1. 구성원은 근태에서 바로 휴가 신청을 누르거나 [내 휴가](../design/mingle-v1/index.html#leave)에서 잔액을 확인하고 [휴가 신청](../design/mingle-v1/index.html#request)에서 차감 예정량과 결재자를 확인해 결재를 요청한다.
2. 일반 기안은 결재 메뉴에서 [양식을 고르고](../design/mingle-v1/index.html#compose-pick) 내용을 쓴 뒤 [결재선을 확인](../design/mingle-v1/index.html#route)하고 결재를 요청한다. 결재 요청 전에는 작성자만 초안을 본다.
3. 결재자는 [결재 대기](../design/mingle-v1/index.html#approvals)에서 [문서를 검토](../design/mingle-v1/index.html#document)하고 승인하거나 사유와 함께 반려한다.

| 상황 | 결과 |
| --- | --- |
| 휴가 최종 승인 | 잔액에서 한 번 차감한다. [팀 캘린더](../design/mingle-v1/index.html#calendar-updated)에는 이름·기간·부재만 보인다. |
| 반려 | 신청자가 사유를 확인하고 재기안하거나 휴가를 재신청한다. 잔액은 그대로다. |
| 잔액 부족 | 결재 요청 전이면 신청을 고친다. 최종 승인 단계라면 결재 중을 유지하고 차감하지 않는다. |
| [내 기안](../design/mingle-v1/index.html#sent)에서 회수 | 첫 판단 전만 가능하다. 판단과 회수가 동시에 들어오면 먼저 확정된 결과 하나를 보여준다. |
| 병렬 합의 | 같은 단계의 결재자가 모두 동의해야 다음 단계가 열린다. |
| [참조](../design/mingle-v1/index.html#reference) | 문서를 읽기만 한다. |
| [위임](../design/mingle-v1/index.html#delegate) | 대결자가 정해진 기간과 범위의 문서를 처리한다. 기간이 끝나면 원 결재자가 다시 맡는다. |
| 미처리 결재자 정지 | 결재가 종료된다. 기안자는 이유를 확인하고 결재자를 바꿔 재기안한다. 이미 남긴 판단은 원문에만 보존한다. |

## 6. 관리자가 설정을 바꾸고 인사 담당자가 기록을 관리한다

1. 관리자는 [관리 홈](../design/mingle-v1/index.html#home)에서 미설정 정책을 확인하고 [근무 시간](../design/mingle-v1/index.html#rules), [휴가](../design/mingle-v1/index.html#leave-policy), [결재선](../design/mingle-v1/index.html#approval-policy)을 정한다. [발행 전 확인](../design/mingle-v1/index.html#publish)에서 적용 대상과 시점을 본다. 다른 관리자가 먼저 저장했으면 보류하고 최신 값과 비교한다.
2. [테마](../design/mingle-v1/index.html#edit-theme)는 미리 보고 적용한다. 적용 전에는 다른 구성원의 화면이 바뀌지 않는다.
3. 인사 담당자는 [인사 정보](../design/mingle-v1/index.html#register)와 발령 이력, [계약 문서](../design/mingle-v1/index.html#contracts)를 등록한다. 휴가 관리 권한이 있으면 [휴가 원장](../design/mingle-v1/index.html#ledger)에서 잔액을 부여·이월·조정한다.
4. 관리자는 계정을 [정지하거나 퇴사 처리](../design/mingle-v1/index.html#manage)하기 전에 접속과 미처리 문서의 영향을 확인한다. 퇴사 시 미완료 업무를 인계한다. 최고관리자는 먼저 다른 활성 관리자에게 권한을 이관해야 한다.
5. [변경 이력](../design/mingle-v1/index.html#changes)에서 확정한 설정과 계정 변경을 확인한다.

## 7. 플랫폼 운영자가 고객사 자료를 확인하고 접근을 끝낸다

1. 플랫폼 운영자는 비밀번호와 [인증 번호](../design/mingle-v1/index.html#operator-otp)로 로그인하고 [고객사 목록](../design/mingle-v1/index.html#ops)에서 회사를 눌러 [상세](../design/mingle-v1/index.html#company)를 연다. 수정·운영 정지·재개·최고관리자 복구는 여기서 사유와 비밀번호를 한 번 확인하고 끝낸다.
2. [회사 자료](../design/mingle-v1/index.html#data)는 [열람 사유와 비밀번호](../design/mingle-v1/index.html#access)를 확인하면 고객사 승인 없이 10분 동안 연다. 열람 중에는 대상 회사와 운영자 신분을 계속 표시한다.
3. [정정](../design/mingle-v1/index.html#data-edit)은 변경 사유와 실제 작업자를 남긴다. 다른 사람 명의로 전송·출근·결재·서명할 수 없다.
4. [운영 기록](../design/mingle-v1/index.html#events)에서 본인이 한 처리와 사유를 확인한다. 회사 자료를 다시 열려면 사유와 비밀번호를 새로 확인한다.

[역할별 권한](../architecture/access.md) · [처리 순서](../architecture/sequences.md) · [시범 운영 판단표](pilot.md)
