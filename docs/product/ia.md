# 밍글 정보 구조

[업무 정책](policies.md) · [사용자 흐름](user-flow.md) · [화면 명세](../design/screen-spec.md)

구성원은 그룹웨어에서 일한다. 인사 관리, 회사 설정과 플랫폼 운영은 웹 전용 관리자 시스템에서 연다. 비밀번호 설정과 오류·복구 화면은 필요한 시점에만 보여준다.

## 공통 진입과 계정 보안

| 상황 | 화면과 이동 |
| --- | --- |
| 계정 발급 | 관리자가 [개별 발급](../design/mingle-v1/index.html#issue) 또는 [일괄 발급](../design/mingle-v1/index.html#import)을 마치고 당사자에게 최초 로그인 정보를 전달한다. |
| 첫 로그인 | 임시 비밀번호로 로그인해 [새 비밀번호](../design/mingle-v1/index.html#first-login)를 정한다. 이메일 링크 기능을 켜면 개인 이메일의 [최초 설정 링크](../design/mingle-v1/index.html#first)에서 정한 뒤 로그인한다. |
| 로그인 | [공통 로그인](../design/mingle-v1/index.html#login) 후 회사 계정은 해당 회사로, 플랫폼 운영자는 고객사 목록으로 진입한다. |
| 로그인 정보 분실 | 회사 담당자에게 재발급을 요청한다. 이메일 링크 기능을 켜면 [비밀번호 찾기](../design/mingle-v1/index.html#ask)를 쓸 수 있다. 최고관리자의 복구는 플랫폼 운영 절차를 따른다. |
| 계정 보안 | [계정 보안](../design/mingle-v1/index.html#account)에서 비밀번호를 변경하거나 다른 기기에서 로그아웃한다. |
| 개인 설정 | 그룹웨어는 [화면](../design/mingle-v1/index.html#settings), 메뉴, 대화와 업무, 알림 탭을 제공한다. 관리자 시스템에는 메뉴 탭이 없고 플랫폼 운영에서는 화면만 제공한다. |
| 다른 회사 이용 | 현재 계정에서 로그아웃하고 그 회사에서 받은 아이디로 다시 로그인한다. |
| 다시 진입 | [세션이 만료되면](../design/mingle-v1/index.html#expired) 재로그인 후 권한을 다시 확인한다. |

## 구성원 업무 · `/app`

PC는 왼쪽, 모바일은 하단과 더보기에 허용된 메뉴만 표시한다. 홈은 맨 앞이고 나머지 순서는 [각자 정한다](../design/mingle-v1/index.html#settings-menu). 아래는 PC의 기본 순서다.

| 메뉴 | 목록과 주요 행동 | 접근 범위 |
| --- | --- | --- |
| [홈](../design/mingle-v1/index.html#today) | 로그인 후 첫 화면. 출퇴근, 할 일(지난 업무·오늘 마감·결재·근태 요청·퇴근 기록 누락), 오늘 일정, 새 메일 | 본인. 원래 자료를 볼 수 있을 때만 |
| [대화](../design/mingle-v1/index.html#start) | [1:1 대화](../design/mingle-v1/index.html#direct)·[그룹 대화](../design/mingle-v1/index.html#chat), 새 대화, 안 읽은 메시지, 첨부, 업무 만들기 | 대화방 참여자 |
| [메일](../design/mingle-v1/index.html#mail) | 메일함, 메일 쓰기, 검색, 임시 저장, 휴지통 | 본인 메일함 |
| [업무](../design/mingle-v1/index.html#board) | 팀·프로젝트 선택, 보드와 [목록](../design/mingle-v1/index.html#task-list), 캘린더, 담당자 필터, 업무·일정 편집 | 해당 팀 구성원 |
| [일정](../design/mingle-v1/index.html#company-calendar) | 외근·미팅, 회사 행사, 소속 팀 일정, 휴일과 승인된 부재 | 작성자와 공개 대상 조직. 부재와 휴일은 같은 회사 |
| [드라이브](../design/mingle-v1/index.html#drive) | 내 드라이브, 공유 폴더, 휴지통. 올리기·내려받기, 이동, 이름 검색, 함께 쓰는 사람 | 내 드라이브는 본인, 공유 폴더는 만든 사람과 함께 쓰는 사람 |
| [주소록](../design/mingle-v1/index.html#contacts) | 조직도, 그룹, 이름 검색, 공개 프로필, 대화하기 | 같은 회사의 활성 구성원 |
| [결재](../design/mingle-v1/index.html#approvals) | 결재 대기, 내 기안(작성 중인 문서 포함), 처리 내역, [참조](../design/mingle-v1/index.html#reference), 위임. 결재자로 지정되거나 위임받은 적이 없으면 내 기안과 참조만 | 기안자·지정 결재자·유효한 대결자·참조자. 초안은 작성자만 |
| [근태](../design/mingle-v1/index.html#attendance) | 내 근무, 내 휴가. 출퇴근, 정정과 연장근무 신청, 잔액과 휴가 신청 내역 | 본인 |

- **알림과 내 프로필**　[알림](../design/mingle-v1/index.html#inbox)과 [내 프로필](../design/mingle-v1/index.html#profile-me)은 어느 업무에서든 연다. 계정 보안과 로그아웃은 내 프로필 안에 있다. 알림을 선택하면 현재 회사와 대상 권한을 확인하고 원래 자료로 이동한다.
- **관리자 시스템**　관리자와 인사 담당자에게만 보인다. PC는 개인 설정, 모바일은 [더보기](../design/mingle-v1/index.html#more)에서 새 탭으로 연다.
- **대화와 업무**　메시지에서 작성 영역을 열고 사용자 입력과 공개할 팀을 확인한다. 저장하거나 취소하면 읽던 위치로 돌아간다. 원문이 보이지 않을 때에도 권한이 있는 업무는 유지한다.
- **보드, 목록, 캘린더**　같은 팀에서 보기를 바꾸면 프로젝트·담당자 필터를 유지한다. 상태 필터는 목록에서만 쓴다. 필터는 업무에만 적용한다. 다른 팀으로 바꾸면 이전 필터와 열린 상세를 닫는다.

| 항목 | 보드 | 캘린더 |
| --- | --- | --- |
| 날짜 없는 업무 | 할 일·진행 중·완료 중 해당 상태의 카드 | 표시하지 않음 |
| 날짜 있는 업무 | 같은 카드에 날짜 표시 | 마감일 또는 시작일부터 마감일까지 표시. 같은 업무 상세로 연결 |
| 별도 일정 | 표시하지 않음 | 시간·기간과 함께 표시하고 [일정 상세](../design/mingle-v1/index.html#event-detail)로 연결 |
| 승인된 휴가 | 표시하지 않음 | 이름·기간·‘부재’만 표시. 팀 화면에서는 읽기 전용 |

## 고객사 관리 · `/admin`

현재 회사명을 표시한다. 관리 권한과 인사 권한이 모두 없으면 [권한 안내](../design/mingle-v1/index.html#no-access)와 돌아가기 버튼을 제공한다. 인사 담당자에게는 인사 관리만 보인다.

| 메뉴 | 탭과 주요 행동 | 접근 범위 |
| --- | --- | --- |
| [관리 홈](../design/mingle-v1/index.html#home) | 계정 상태별 인원, 최근 변경, 정책 발행 여부 | 관리자 |
| [회사 설정](../design/mingle-v1/index.html#theme) | 회사 정보(테마, 시간대, 로고), [휴일](../design/mingle-v1/index.html#holidays) | 관리자. 회사 이름과 [도메인](../design/mingle-v1/index.html#domain)은 최고관리자 |
| [조직 관리](../design/mingle-v1/index.html#members) | 전체 구성원, 조직, 권한, 직책·직급·유형, 그룹. 계정 발급·재발급·정지·퇴사 처리 | 관리자. 관리자와 기능 담당자의 권한 지정·복구, 최고관리자 이관은 최고관리자 |
| [인사 관리](../design/mingle-v1/index.html#hr) | 구성원별 인사 정보, [계약 문서](../design/mingle-v1/index.html#contracts), [휴가 원장](../design/mingle-v1/index.html#ledger). [근무 조회](../design/mingle-v1/index.html#worklog), [근태 정정](../design/mingle-v1/index.html#correction)과 연장근무 검토 | 인사 담당자. 허용된 기능과 담당 범위만 |
| [근태 설정](../design/mingle-v1/index.html#rules) | 근무 시간, [휴가](../design/mingle-v1/index.html#leave-policy), [출퇴근 제한](../design/mingle-v1/index.html#attendance-check) | 관리자 |
| [결재 설정](../design/mingle-v1/index.html#approval-policy) | 결재선, [결재 양식](../design/mingle-v1/index.html#approval-forms) | 관리자. 양식은 양식 담당자만 고친다 |
| 보안 | [변경 이력](../design/mingle-v1/index.html#changes). 회사 설정과 조직·권한 등의 확정 내역만 표시 | 관리자 |

근무 시간·휴가와 결재선은 [변경 검토](../design/mingle-v1/index.html#publish)와 발행을 따로 한다.

## 플랫폼 운영 · `/admin`

플랫폼 운영자로 로그인하면 [고객사 목록](../design/mingle-v1/index.html#ops)을 연다. 일반 계정의 메뉴나 고객사 역할 관리에서 이 권한을 부여할 수 없다.

- **회사 관리**　[고객사 등록과 최고관리자 발급](../design/mingle-v1/index.html#create-company), [수정](../design/mingle-v1/index.html#company-edit), [운영 정지](../design/mingle-v1/index.html#status), [최고관리자 복구](../design/mingle-v1/index.html#recover)는 대상과 영향을 확인하는 별도 작업이다.
- **자료 접근**　[고객사 상세](../design/mingle-v1/index.html#company)에서 [사유와 비밀번호](../design/mingle-v1/index.html#access)를 확인하고 [회사 자료](../design/mingle-v1/index.html#data)를 연다. 선택한 회사와 운영자 신분을 계속 표시한다.
- **작업 종료**　회사 접근을 종료한 뒤 [운영 기록](../design/mingle-v1/index.html#events)에서 직전 작업을 확인한다. 원문을 다시 열려면 사유와 비밀번호를 새로 확인한다.

## 빈 화면과 접근 제한

- 첫 대화가 없으면 [‘새 대화’](../design/mingle-v1/index.html#start-empty)를 제시한다.
- [보드가 비어 있으면](../design/mingle-v1/index.html#empty-board) 본문에는 안내만 두고 상단 ‘새 업무’에서 만든다. 필터 결과만 비었다면 ‘필터 초기화’를 제공한다.
- 소속 팀이 없으면 관리자에게 팀 배정을 요청하도록 안내한다.
- 정책이 없으면 구성원에게 관리자에게 설정을 요청하도록 알리고, 관리자에게는 관리 홈에 ‘미설정’으로 표시한다.
- 열 수 없는 항목은 제목과 미리보기를 지운 뒤 접근 가능한 목록으로 돌아간다.

[제품 요구사항](prd.md) · [직원 계정 발급과 인증](../architecture/provisioning.md) · [권한 기준](../architecture/access.md)
