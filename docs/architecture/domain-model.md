# 도메인 모델과 ERD

[시스템 설계](system-design.md) · [처리 순서](sequences.md) · [권한](access.md) · [물리 설계](storage.md)

## 식별자와 소속

`account`는 한 회사에서 발급한 업무 계정이다. `tenant`는 고객사이고 `membership`은 해당 회사에서 계정이 가진 유일한 소속이다. 같은 직원도 다른 회사에서는 독립 계정으로 로그인한다. `platform_owner`는 회사 소속을 갖지 않는 플랫폼 전용 계정이다. 회사 최고관리자와 구분한다. 미소속 구 가입 기록은 보관만 하며 활성 계정 모델에 포함하지 않는다.

조직은 유형(본부·팀)과 상하 관계를 독립적으로 가진다. 디렉터리가 유형을 관리하고 일정은 조회 결과를 표시한다. 공개 범위는 조직의 상하 관계와 현재 소속으로 판단한다.

아래는 주요 관계만 그린 논리 모델이다. 인증·회사 목록 등 전역 레코드의 범위는 [저장 구조](storage.md)에 한정한다. 모든 회사 업무 행에는 `tenant_id`가 필수다. 일반 엔터티 기본 키는 `(tenant_id, id)`이며, 자식도 [동일한 테넌트를 포함한 복합 외래 키](https://www.postgresql.org/docs/current/ddl-constraints.html)로 연결한다. 아래 표의 키에는 공통 접두사 `tenant_id`를 생략했다.

**계정과 조직**

```mermaid
erDiagram
    PLATFORM_OWNER ||--o{ OWNER_CONTEXT : selects
    TENANT ||--o{ OWNER_CONTEXT : scopes
    TENANT ||--|{ ACCOUNT : issues
    ACCOUNT ||--|| MEMBERSHIP : identifies
    TENANT ||--|{ MEMBERSHIP : includes
    TENANT o|--|| MEMBERSHIP : designates_owner
    TENANT ||--o{ TEAM : contains
    TEAM o|--o{ TEAM : parent
    MEMBERSHIP ||--o{ TEAM_MEMBER : belongs
    TEAM ||--o{ TEAM_MEMBER : includes
    MEMBERSHIP ||--o{ ROLE_GRANT : receives
```

**회사 설정과 정책**

```mermaid
erDiagram
    TENANT ||--|| SETTINGS : configures
    TENANT ||--o{ POLICY_RELEASE : publishes
    POLICY_RELEASE ||--|{ POLICY_VERSION : groups
    POLICY_VERSION ||--|{ POLICY_TARGET : applies
    TEAM o|--o{ POLICY_TARGET : scopes
```

**프로필과 인사 기록**

```mermaid
erDiagram
    MEMBERSHIP ||--|| PROFILE : publishes
    MEMBERSHIP ||--o| HR_RECORD : holds
    HR_RECORD ||--o{ HR_CHANGE : records
    HR_RECORD ||--o{ CONTRACT : holds
    CONTRACT ||--o{ CONTRACT_VERSION : archives
```

| 원본 | 핵심 필드와 제약 |
| --- | --- |
| owner_context | 재인증한 운영자, 선택한 회사, 접근 사유, 만료·종료 시각. 구성원으로 가장하지 않는다. |
| account · membership · role_grant | 업무 계정과 소속은 1대1이며 회사 ID가 일치한다. 소속 ID는 전역에서 유일하다. 한 회사의 활성 관리자 한 명만 최고관리자로 지정한다. 상태, 역할과 권한 버전을 저장하고 변경 주체를 기록한다. 퇴사 후에도 문서 작성자 연결을 보존한다. |
| team · team_member | 상위 조직은 선택 사항이며 순환을 거부한다. 팀과 구성원 조합은 유일하다. 조직장 여부는 팀별로 지정한다. |
| profile · hr_record | 공개 이름·업무 연락처·직책과 사번·재직 정보·발령 이력을 분리한다. 공개 응답을 만들 때 비공개 열을 읽지 않는다. |
| contract · contract_version | 계약별 시작·종료일, 원본 첨부와 개정 사유를 기록한다. 교체 파일이 검사를 통과한 뒤에만 새 버전을 활성화하며 실패 시 기존 유효본을 유지한다. 등록·교체는 서명으로 처리하지 않는다. |
| settings · policy_release | 회사별 시간대와 테마를 저장한다. 묶음 발행 시 설정자와 사유를 남기고, 정책별 버전·허용 항목·적용일·대상 팀을 연결한다. 팀이 없으면 회사 기본 정책이다. |

## 대화와 업무

```mermaid
erDiagram
    MEMBERSHIP ||--o{ ROOM_MEMBER : joins
    ROOM ||--o{ ROOM_MEMBER : includes
    ROOM ||--o{ MESSAGE : orders
    TENANT_ACTOR ||--o{ MESSAGE : writes
    MESSAGE ||--o{ TASK_SOURCE : references
    TASK ||--o| TASK_SOURCE : links
    TEAM ||--o{ PROJECT : owns
    TEAM ||--o{ TASK : owns
    PROJECT o|--o{ TASK : groups
    MEMBERSHIP o|--o{ TASK : assigned
    TEAM ||--o{ CALENDAR_EVENT : schedules
```

- **메시지**　방별 순번 `(room_id, seq)`과 `(room_id, sender_id, client_message_id)`가 각각 유일하다. 방 행을 잠그고 순번을 배정한다. 참여자의 읽은 순번은 증가만 한다. 삭제 시 순번은 남긴다. 1:1 방은 두 소속 ID를 정렬한 쌍으로 중복을 막는다.
- **업무**　`team_id, created_by, project_id?, title, description, assignee_id?, status, rank, start_on?, due_on?, version`을 둔다. 프로젝트가 있으면 `(tenant_id, team_id, project_id)`가 같은 팀의 프로젝트를 참조해야 한다. 담당자는 지정 시 해당 팀의 활성 구성원이어야 한다. 상태는 할 일·진행 중·완료다. 보드는 팀·상태·순서·ID로 정렬한다.
- **날짜**　마감일이 없으면 보드에만 보인다. 시작일은 마감일이 있을 때만 허용하고 시작일이 더 늦을 수 없다. 마감일만 있으면 하루, 둘 다 있으면 양끝을 포함해 표시한다. 독립 일정은 `created_by, starts_at, ends_at, time_zone`을 갖고 종료 시각을 제외한다. 일정에서 업무를 자동 생성하지 않는다.
- **원문**　`task_source`에는 업무 ID와 메시지 ID만 저장한다. 한 원문에서 복수 업무가 가능하다. 원문이 삭제돼도 사용자가 직접 작성한 업무는 유지한다.

## 결재·근태

```mermaid
erDiagram
    MEMBERSHIP ||--o{ APPROVAL : requests
    APPROVAL ||--o{ APPROVAL_STAGE : orders
    APPROVAL_STAGE ||--|{ APPROVAL_STEP : requires
    APPROVAL ||--o{ APPROVAL_READER : informs
    MEMBERSHIP ||--o{ APPROVAL_STEP : assigned
    APPROVAL_STEP ||--o| DECISION : receives
    MEMBERSHIP ||--o{ DECISION : decides
    DELEGATION o|--o{ DECISION : authorizes
    APPROVAL ||--o| LEAVE_REQUEST : specifies
    MEMBERSHIP ||--o{ LEAVE_ACCOUNT : holds
    LEAVE_ACCOUNT ||--o{ LEAVE_ENTRY : records
    LEAVE_REQUEST o|--o| LEAVE_ENTRY : debits
    LEAVE_TRANSFER o|--|{ LEAVE_ENTRY : pairs
    MEMBERSHIP ||--o{ SHIFT : works
    SHIFT ||--o{ SHIFT_CORRECTION : receives
    SHIFT_CORRECTION ||--o| CORRECTION_DECISION : resolves
```

| 원본 | 상태와 불변 조건 |
| --- | --- |
| approval · approval_stage · approval_step | 작성 중 → 결재 중 → 승인·반려·회수·시스템 종료. 상신 시 정책 버전과 금액 구간으로 결재선을 확정한다. 순차 단계는 1명, 병렬 단계는 여러 명의 판단을 받는다. 첫 판단 전만 회수하고 반려 후에는 새 문서를 쓴다. |
| decision · delegation · approval_reader | 병렬은 전원 승인 시 다음 단계로 이동하고 한 명의 반려로 종결하는 안이다. 대결·위임은 원 결재자와 실제 판단자, 유효 범위·기간을 남긴다. 참조·열람자는 판단 수에 포함하지 않는다. |
| leave_request · leave_account | 휴가 문서당 신청 한 건. 적용 정책·근무 구간·차감 분을 고정한다. 잔액을 쓰는 휴가만 신청자 본인의 구성원·종류·기간별 원장과 연결한다. |
| leave_entry · leave_transfer | 부여·사용·이월·정정은 원장에 추가한다. 승인 차감은 신청 ID당 한 번이다. 수동 이월은 기존 기간의 차감과 새 기간의 가산 두 행을 한 건으로 묶는다. 회계기간 경계를 넘는 휴가 신청은 기간별로 나눠 받는 안이다. |
| shift | 한 구성원당 열린 근무는 최대 한 건이다. 야간 근무는 자정을 넘어도 같은 근무 ID로 종료한다. |
| shift_correction · correction_decision | 정정은 기존 근무에 연결한 요청과 별도 판단으로 구성한다. 요청자·기준 버전·변경 전후 값·처리자·사유를 보존한다. 승인된 정정만 표시값에 반영한다. 근무 중에 낸 정정은 퇴근 시각을 비워 둔다. 출퇴근 제한에 막힌 요청은 근무 대신 막힌 시각과 당시 근무 정책을 보존하고 승인할 때 근무를 만든다. 연장근무는 같은 요청과 판단을 쓰되 승인해도 근무의 표시값을 바꾸지 않는다. |
| attendance_network · staff_block | 회사별 출퇴근 제한 설정은 한 행이며 허용 IP 없이 켤 수 없다. 출근과 퇴근에 함께 적용한다. 막힌 출근은 구성원당 당일 첫 시각만 두고, 막힌 퇴근은 근무를 열린 채로 둔다. 접속한 IP는 저장하지 않는다. |

## 회사별 정책

`/admin`에서 회사 기본 정책을 발행한다. **근무·휴가**에만 팀별 예외를 허용한다. 적용 시점에 같은 종류의 팀 정책 한 개가 있으면 우선한다. 한 사람이 겸직하는 팀들의 정책이 두 개 이상 겹치면 발행이나 팀 배정을 막고 충돌 대상을 안내한다. 예정한 적용일도 검사한다. **결재**는 회사 공통 정책을 따른다.

출근 시 근무, 상신 시 휴가·결재 정책을 고정한다. 미리보기 이후 조건이 바뀌면 다시 확인한다. 정책·위임·휴가 계정의 적용 구간은 시작을 포함하고 종료를 제외한다. 화면에 마지막 날까지 포함해 입력하면 해당 회사 시간대의 다음 날 0시를 종료로 삼는다.

- **근무**　고정 출퇴근, 시차·유연근무, 교대·야간 중 회사가 정한 하나를 적용한다. 새 출근의 장소는 사무실 하나이며, 이전에 기록한 재택·외근은 그대로 보존한다. 시각은 UTC로 저장하고 근무일은 조직 시간대와 근무 시작일로 결정한다.
- **휴가**　하루·반차·반반차·시간 단위를 선택한다. 해당 근무일의 휴게 제외 예정 시간에 따라 분으로 환산한다. 예를 들어 8시간 근무의 반반차는 120분이다. 정수 분으로 나뉘지 않으면 재설정을 안내한다. 휴가 종류마다 차감 여부, 회계연도·입사일 기준의 사용 기간, 부여 방식과 이월 상한·기한을 기록한다.
- **결재**　순차 결재·병렬 합의·대결 및 위임·참조 및 열람·금액별 결재선을 조합한다. 금액 구간은 하한 포함, 상한 제외로 두고 중복이나 빈 구간을 검사한다. 미처리 지정 결재자가 정지된 문서는 시스템 종료하고 재상신한다.

## 작성자와 이력

업무·일정의 `created_by`와 메시지의 `sender_id`는 서버가 확인한 회사별 행위자 `tenant_actor`를 참조한다. 일반 사용자는 소속 ID, 운영자는 운영자 ID와 작업 당시의 회사 선택 기록으로 추적한다. 작성자와 실제 결재·근태 이력은 변경하지 않는다. 운영자가 수정하면 실제 수정자와 사유를 별도로 남긴다. 업무·일정에는 현재 버전을 저장한 사람도 함께 기록하며 운영자는 ‘플랫폼 운영자’로만 제공한다([저장 구조](storage.md)).

## 공통 기록

`attachment`는 테넌트별 객체 키·버전·해시·검사 상태를 담고, 메시지·결재 문서·계약 버전 중 하나에 복합 외래 키로 연결한다. 부모 하나에만 귀속한다. `outbox`는 이벤트 ID·자원 ID·버전·재시도 시각, `audit_log`는 행위자·대상·행위·결과·시각·요청 ID를 기록한다. 명령 중복 방지 키와 이벤트 소비 기록도 고객별로 구분한다.
