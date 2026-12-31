# 도메인 모델과 ERD

[시스템 설계](system-design.md) · [처리 순서](sequences.md) · [권한](access.md) · [저장 구조](storage.md)

아래 그림은 실제 테이블의 주요 관계만 보여 준다. 이름은 `apps/server/sql`의 테이블 이름을 대문자로 적은 것이다. 열과 제약은 [저장 구조](storage.md)에 있다.

## 식별자와 소속

- `tenants`는 고객사, `accounts`는 회사가 발급한 업무 계정, `members`는 그 회사에서 계정이 가진 유일한 소속이다. 같은 사람도 다른 회사에서는 별개의 계정으로 로그인한다.
- 플랫폼 운영자 계정은 소속이 없는 전용 계정이며 회사 최고관리자와 다르다.
- 조직은 유형(본부, 팀)과 상하 관계를 따로 가진다. 공개 범위는 유형이 아니라 상하 관계와 현재 소속으로 판단한다.
- 모든 회사 업무 행에는 `tenant_id`가 있다. 기본 키는 대부분 `(tenant_id, id)`이고, 하위 자료도 `tenant_id`를 포함한 복합 외래 키로 연결한다.

**계정과 조직**

```mermaid
erDiagram
    TENANTS ||--|{ ACCOUNTS : issues
    TENANTS ||--|{ MEMBERS : includes
    ACCOUNTS ||--o| MEMBERS : identifies
    ACCOUNTS ||--o{ SESSIONS : opens
    TENANTS ||--o{ TEAMS : contains
    TEAMS |o--o{ TEAMS : parent
    MEMBERS ||--o{ TEAM_MEMBERS : belongs
    TEAMS ||--o{ TEAM_MEMBERS : includes
    TENANTS ||--o{ MEMBER_GROUPS : defines
    MEMBER_GROUPS ||--o{ GROUP_MEMBERS : includes
    MEMBERS ||--o{ GROUP_MEMBERS : joins
```

**회사 설정과 정책**

```mermaid
erDiagram
    TENANTS ||--o{ BUSINESS_POLICIES : publishes
    TENANTS ||--o| ATTENDANCE_NETWORKS : limits
    TENANTS ||--o| COMPANY_LOGOS : shows
    TENANTS ||--o{ APPROVAL_FORMS : defines
    TENANTS ||--o| APPROVAL_FORM_OWNERS : assigns
    MEMBERS ||--o| APPROVAL_FORM_OWNERS : manages
```

**프로필과 인사 기록**

```mermaid
erDiagram
    MEMBERS ||--o| MEMBER_PHOTOS : shows
    MEMBERS ||--o| MEMBER_PRESENCE : sets
    MEMBERS ||--o| MEMBER_MENUS : orders
    MEMBERS ||--o| HR_RECORDS : holds
    HR_RECORDS ||--o{ HR_HISTORY : records
    HR_RECORDS ||--o{ HR_CONTRACT_VERSIONS : holds
    HR_CONTRACT_VERSIONS ||--o| ATTACHMENTS : archives
```

| 원본 | 핵심 규칙 |
| --- | --- |
| `accounts` · `members` | 업무 계정과 소속은 1대1이다. 소속은 활성, 정지, 퇴사 상태와 역할, 권한 버전을 가진다. 활성 관리자 한 명만 최고관리자다. 퇴사해도 작성자 연결은 남는다. |
| `sessions` | 플랫폼 운영자의 세션에는 비밀번호를 재확인하고 고른 회사 한 곳과 사유, 만료 시각을 함께 둔다. 운영자는 구성원으로 가장하지 않는다. |
| `teams` · `team_members` | 상위 조직은 선택 사항이며 순환을 거부한다. 구성원마다 주 소속 조직은 하나다. |
| `member_groups` | 관리자가 묶은 구성원 목록이다. 권한과 공개 범위에는 쓰지 않는다. |
| `members` · `hr_records` | 공개하는 이름, 연락처, 직책과 비공개인 사번, 재직 정보, 발령 이력을 나눈다. |
| `hr_contract_versions` | 계약마다 버전을 쌓는다. 교체 파일이 검사를 통과한 뒤에만 새 버전을 쓰고, 실패하면 기존 유효본을 유지한다. 파일 등록은 서명이 아니다. |
| `business_policies` | 근무, 휴가, 결재 정책의 버전이다. 함께 발행한 정책은 같은 발행 ID로 묶고 적용일과 대상 팀을 기록한다. 팀이 없으면 회사 기본 정책이다. |

## 대화와 업무

**대화**

```mermaid
erDiagram
    ROOMS ||--o{ ROOM_MEMBERS : includes
    MEMBERS ||--o{ ROOM_MEMBERS : joins
    ROOMS ||--o{ MESSAGES : orders
    MEMBERS ||--o{ MESSAGES : writes
    MESSAGES ||--o{ MESSAGE_MENTIONS : calls
    MEMBERS ||--o{ MESSAGE_MENTIONS : called
    ROOMS ||--o{ ROOM_NOTICES : pins
    MESSAGES ||--o{ ATTACHMENTS : attaches
```

**업무와 일정**

```mermaid
erDiagram
    TEAMS ||--o{ PROJECTS : owns
    TEAMS ||--o{ TASKS : owns
    PROJECTS |o--o{ TASKS : groups
    MEMBERS |o--o{ TASKS : assigned
    TASKS ||--o| TASK_SOURCES : links
    MESSAGES ||--o{ TASK_SOURCES : references
    TEAMS ||--o{ EVENTS : schedules
    MEMBERS ||--o{ COMPANY_EVENTS : creates
    COMPANY_EVENTS ||--o{ COMPANY_EVENT_AUDIENCES : opens
    TEAMS ||--o{ COMPANY_EVENT_AUDIENCES : sees
```

- **메시지**　방마다 순번을 매기고, 보낸 사람의 요청 ID로 중복 전송을 막는다. 읽은 순번은 늘기만 하고, 삭제해도 순번은 남는다. 같은 두 사람의 1:1 방은 하나다.
- **업무**　팀에 속하고 상태는 할 일, 진행 중, 완료다. 프로젝트는 같은 팀의 것만, 담당자는 그 팀의 활성 구성원만 지정한다.
- **업무 날짜**　마감일이 없으면 보드에만 보인다. 시작일은 마감일이 있을 때만 정하고 마감일보다 늦을 수 없다. 둘 다 있으면 양 끝을 포함해 표시한다.
- **일정**　팀 일정(`events`)과 회사 공용 일정(`company_events`)을 나눈다. 공용 일정은 외근·미팅과 회사 행사이며 공개할 조직을 고른다. 종료 시각은 일정에 포함하지 않고, 일정에서 업무를 자동으로 만들지 않는다.
- **원문 연결**　`task_sources`에는 업무와 메시지의 ID만 둔다. 메시지 하나로 업무 여러 건을 만들 수 있고, 원문을 삭제해도 업무는 남는다.

## 결재·근태

**결재**

```mermaid
erDiagram
    MEMBERS ||--o{ APPROVALS : requests
    APPROVAL_FORMS |o--o{ APPROVALS : shapes
    APPROVALS ||--o{ APPROVAL_STEPS : orders
    MEMBERS ||--o{ APPROVAL_STEPS : assigned
    DELEGATIONS |o--o{ APPROVAL_STEPS : authorizes
    MEMBERS ||--o{ DELEGATIONS : grants
    MEMBERS ||--o{ APPROVAL_RECOVERIES : drafts
    APPROVALS ||--o{ ATTACHMENTS : attaches
```

**휴가**

```mermaid
erDiagram
    APPROVALS ||--o| LEAVE_REQUESTS : specifies
    MEMBERS ||--o{ LEAVE_REQUESTS : takes
    LEAVE_REQUESTS |o--o{ LEAVE_REQUESTS : replaces
    MEMBERS ||--o{ LEAVE_ENTRIES : holds
    LEAVE_REQUESTS |o--o{ LEAVE_ENTRIES : debits
    LEAVE_ENTRIES |o--o| LEAVE_ENTRIES : reverses
```

**근무 기록**

```mermaid
erDiagram
    MEMBERS ||--o{ STAFF_SHIFTS : works
    MEMBERS ||--o| STAFF_BLOCKS : blocked
    MEMBERS ||--o{ STAFF_MISSING_DAYS : misses
    STAFF_SHIFTS |o--o{ STAFF_REQUESTS : receives
    STAFF_MISSING_DAYS |o--o{ STAFF_REQUESTS : receives
    STAFF_REQUESTS |o--o| STAFF_CORRECTIONS : resolves
    STAFF_SHIFTS ||--o{ STAFF_CORRECTIONS : corrected
    TENANTS ||--o| ATTENDANCE_DAYS : checked
```

| 원본 | 상태와 규칙 |
| --- | --- |
| `approvals` | 작성 중 → 결재 중 → 승인, 반려, 회수, 시스템 종료. 결재를 요청할 때 정책 버전과 금액 구간으로 결재선을 확정한다. 첫 판단 전에만 회수할 수 있고, 반려된 뒤에는 새 문서를 쓴다. |
| `approval_steps` | 순차 단계는 한 명, 병렬 단계는 여러 명이 판단한다. 병렬은 모두 승인해야 다음 단계로 가고 한 명이라도 반려하면 끝난다. 참조자는 판단 수에 넣지 않는다. |
| `delegations` | 원래 결재자와 대신 판단한 사람, 문서 범위와 기간을 남긴다. |
| `leave_requests` | 휴가 문서마다 신청 한 건이다. 적용 정책, 근무 구간과 차감 시간을 고정한다. 날짜를 바꾸는 신청은 기존 휴가를 가리킨다. |
| `leave_entries` | 부여, 사용, 이월, 정정을 새 행으로 쌓는다. 회계 기간을 넘는 휴가는 기간별로 나눠 차감하며 신청과 기간마다 한 번이다. 취소하면 차감마다 반환 한 건을 남긴다. 이월은 차감과 가산을 한 쌍으로 묶는다. |
| `staff_shifts` | 퇴근하지 않은 근무는 구성원의 근무일마다 한 건이다. 야간 근무는 자정을 넘어도 같은 기록으로 끝낸다. |
| `staff_requests` | 출퇴근 정정과 연장근무 요청이다. 요청자, 기준 버전, 변경 전후 시각과 사유를 남긴다. 막힌 출근이나 출근 누락은 승인할 때 근무를 만든다. |
| `staff_corrections` | 확정한 정정만 근무 시각에 반영한다. 인사 담당자는 요청이 없어도 사유를 적고 누락된 기록을 정정할 수 있다. |
| `staff_missing_days` | 출근 기록 없이 끝난 근무일이다. 인사 담당자가 근무나 결근으로 처리한다. |
| `attendance_networks` · `staff_blocks` | 허용 IP가 있어야 출퇴근 제한을 켤 수 있고 출근과 퇴근에 함께 적용한다. 막힌 출근은 당일 첫 시각만 남긴다. 접속한 IP는 저장하지 않는다. |

연장근무를 승인해도 기존 근무의 출퇴근 시각은 바꾸지 않는다. 근무 기록 밖의 시간이나 기록이 없는 날도 요청할 수 있다.

## 회사별 정책

관리자가 `/admin`에서 회사 기본 정책을 발행한다. 근무와 휴가에만 팀별 예외를 둘 수 있고 팀 정책이 회사 기본보다 앞선다. 겸직하는 팀들의 정책이 겹치면 발행이나 팀 배정을 막고 충돌을 알린다. 결재는 회사 공통 정책만 쓴다.

출근할 때 근무 정책을, 결재를 요청할 때 휴가와 결재 정책을 고정한다. 적용 구간은 시작을 포함하고 종료를 제외한다.

- **근무**　고정 출퇴근, 시차·유연근무, 교대·야간 중 회사가 정한 하나를 적용한다. 출근 장소는 사무실이며, 이전에 기록한 재택과 외근은 그대로 둔다. 시각은 UTC로 저장하고 근무일은 회사 시간대와 근무를 시작한 날로 정한다.
- **휴가 단위**　하루, 반차(예정 근무의 1/2), 반반차(1/4), 시간 단위가 있다. 휴게를 뺀 예정 시간으로 환산하며 8시간 근무의 반반차는 120분이다. 단위와 정확히 맞지 않는 구간은 신청할 수 없다.
- **휴가 종류**　종류마다 차감 여부, 회계연도나 입사일 기준의 사용 기간, 부여 방식, 이월 상한과 기한을 정한다.
- **결재**　순차 결재, 병렬 합의, 대결과 위임, 참조, 금액별 결재선을 조합한다. 금액 구간은 0부터 빈틈과 겹침 없이 이어지며 하한을 포함하고 상한을 제외한다.
- **결재자 정지**　아직 판단하지 않은 결재자가 정지되면 문서를 시스템 종료하고 재기안한다.

## 휴일

```mermaid
erDiagram
    TENANTS ||--o{ HOLIDAY_WORKDAYS : works
    TENANTS ||--o{ COMPANY_CLOSURES : closes
```

- 공휴일 목록은 서버 코드(`public-holidays.ts`)에 있다. DB에는 회사가 근무하는 공휴일과 회사 휴무일만 둔다.
- 회사 휴무일은 매년 반복할 수 있다. 반복은 행을 늘리지 않고 조회할 때 계산한다.
- 캘린더, 예정 근무와 휴가 차감이 같은 휴일을 쓴다.

## 메일

```mermaid
erDiagram
    MEMBERS |o--o{ MAIL_MESSAGES : sends
    MAIL_MESSAGES ||--o{ MAIL_RECIPIENTS : addresses
    MEMBERS |o--o{ MAIL_RECIPIENTS : receives
    MAIL_MESSAGES ||--o{ MAIL_ENTRIES : delivers
    MEMBERS ||--o{ MAIL_ENTRIES : keeps
    MAIL_MESSAGES ||--o{ MAIL_FILES : attaches
```

- **본문과 메일함**　본문은 한 번만 저장하고 사람마다 메일함 항목을 둔다. 메일함은 받은 메일, 보낸 메일, 임시 저장, 스팸, 휴지통이며 이동과 삭제는 본인 항목만 바꾼다.
- **상태**　임시 저장 → 전송 대기 → 전송 완료. 전송하고 10초 동안 취소할 수 있다.
- **수신자**　대기, 전달됨, 실패로 구분하고 실패하면 이유를 남긴다. 회사 밖으로 보내는 메일은 아직 연결하지 않아 실패로 기록한다.

## 드라이브

```mermaid
erDiagram
    MEMBERS |o--o{ DRIVE_ITEMS : owns
    DRIVE_ITEMS |o--o{ DRIVE_ITEMS : contains
    DRIVE_ITEMS ||--o| DRIVE_PREVIEWS : previews
    DRIVE_ITEMS ||--o{ DRIVE_SHARES : shares
    MEMBERS |o--o{ DRIVE_SHARES : joins
    TEAMS |o--o{ DRIVE_SHARES : joins
```

- **위치**　파일과 폴더는 내 드라이브나 공유 폴더 한 곳에 속한다. 하위 항목은 항상 상위 폴더와 같은 곳에 있다.
- **공유**　가장 위 폴더에만 정한다. 대상은 구성원, 팀(하위 팀 포함), 전체 구성원이고 권한은 편집과 보기다. 만든 사람이 퇴사해도 공유 폴더의 파일은 남는다.
- **한도**　파일은 20MB, 회사 용량은 기본 100GB다. 휴지통도 용량에 들어가며 30일 뒤 비운다.

## 알림과 푸시

```mermaid
erDiagram
    MEMBERS ||--o{ NOTICES : receives
    MEMBERS ||--o| NOTIFICATION_PREFERENCES : sets
    NOTIFICATION_PREFERENCES ||--o{ NOTIFICATION_DEVICES : registers
    NOTIFICATION_DEVICES ||--o| PUSH_SUBSCRIPTIONS : subscribes
    SESSIONS ||--o{ PUSH_SUBSCRIPTIONS : keeps
    NOTICES ||--o{ PUSH_DELIVERIES : queues
    PUSH_SUBSCRIPTIONS ||--o{ PUSH_DELIVERIES : sends
```

- **알림**　원문을 복사하지 않고 대상의 ID만 둔다. 조회할 때 원문을 볼 권한을 다시 확인하고 30일 뒤 지운다.
- **종류**　대화, 업무, 일정, 결재, 근태 정정, 정책, 메일로 나눈다. 메일은 푸시만 보내고 알림 목록에는 넣지 않으며, 정책은 푸시로 보내지 않는다.
- **푸시**　받을 종류는 기기마다 고른다. 로그아웃하면 그 기기의 구독과 대기 중인 푸시도 사라진다.

## 작성자와 이력

- 업무, 일정과 메시지의 작성자는 같은 회사의 구성원이다. 작성자와 실제 결재, 근태 이력은 바꾸지 않는다.
- 업무와 일정에는 마지막으로 저장한 사람과 시각을 함께 둔다. 운영자가 저장하면 ‘플랫폼 운영자’로만 표시하고, 실제 운영자와 회사 선택 기록은 감사 기록에 남긴다.

## 공통 기록

| 원본 | 역할 |
| --- | --- |
| `attachments` | 파일 이름, 크기, 해시와 검사 상태를 담는다. 작성 중인 메시지, 메시지, 결재 문서, 계약 버전 중 하나에만 연결한다. |
| `realtime_events` | 업무 변경과 함께 저장하는 실시간 이벤트다. 회사별 순번으로 놓친 변경을 다시 전달한다. |
| `audit` · `changes` | 행위자, 대상, 행위, 결과와 시각을 남기는 감사 기록과 관리자에게 보여 주는 회사 변경 이력이다. |
| `global_activity` | 플랫폼 운영자가 본인의 처리 기록을 확인하는 표다. |
| `commands` | 같은 요청을 두 번 처리하지 않도록 요청 키의 지문과 결과 ID를 24시간 보관한다. |
