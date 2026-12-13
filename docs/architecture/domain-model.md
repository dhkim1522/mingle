# 도메인 모델과 ERD

[시스템 설계](system-design.md) · [처리 순서](sequences.md) · [권한](access.md)

## 식별자와 소속

`account`는 [인증 발급자와 사용자 식별자 조합](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability)으로 찾는 로그인 주체다. `tenant`는 고객사, `membership`은 그 안의 구성원이다. 한 계정이 두 고객사에 소속돼도 프로필, 팀, 역할, 세션과 인사 기록은 분리한다. 사번과 이메일은 다른 고객사 데이터를 찾는 키로 쓰지 않는다.

아래는 주요 관계만 그린 논리 모델이다. `account`와 `tenant`를 제외한 모든 행은 필수 `tenant_id`를 가진다. 일반 엔터티 기본 키는 `(tenant_id, id)`이며, 자식도 [동일한 테넌트를 포함한 복합 외래 키](https://www.postgresql.org/docs/current/ddl-constraints.html)로 연결한다. 아래 표의 키에는 공통 접두사 `tenant_id`를 생략했다.

```mermaid
erDiagram
    ACCOUNT ||--o{ MEMBERSHIP : joins
    TENANT ||--o{ MEMBERSHIP : includes
    TENANT ||--|| SETTINGS : configures
    TENANT ||--o{ TEAM : contains
    TEAM o|--o{ TEAM : parent
    MEMBERSHIP ||--o{ TEAM_MEMBER : belongs
    TEAM ||--o{ TEAM_MEMBER : includes
    MEMBERSHIP ||--o{ ROLE_GRANT : receives
    MEMBERSHIP ||--|| PROFILE : publishes
    MEMBERSHIP ||--o| HR_RECORD : holds
    HR_RECORD ||--o{ HR_CHANGE : records
```

| 원본 | 핵심 필드와 제약 |
| --- | --- |
| membership · role_grant | 테넌트 내 계정별 소속 하나. 상태, 권한 버전, 역할 부여자와 만료일을 기록한다. 소속 정지는 이력의 작성자 연결을 보존한다. |
| team · team_member | 상위 팀은 선택 사항이며 순환을 거부한다. 팀과 구성원 조합은 유일하다. 팀장 여부는 팀별로 지정한다. |
| profile · hr_record | 공개 이름·업무 연락처·직책과 사번·재직 정보·발령 이력을 분리한다. 공개 응답을 만들 때 비공개 열을 읽지 않는다. |
| settings | 테넌트별 한 행에 시간대, 테마 키, 버전을 둔다. |

## 대화와 업무

```mermaid
erDiagram
    MEMBERSHIP ||--o{ ROOM_MEMBER : joins
    ROOM ||--o{ ROOM_MEMBER : includes
    ROOM ||--o{ MESSAGE : orders
    MEMBERSHIP ||--o{ MESSAGE : writes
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

## 결재·근태·휴가

```mermaid
erDiagram
    MEMBERSHIP ||--o{ APPROVAL : requests
    APPROVAL ||--o{ APPROVAL_STEP : orders
    MEMBERSHIP ||--o{ APPROVAL_STEP : decides
    APPROVAL ||--o| LEAVE_REQUEST : specifies
    MEMBERSHIP ||--o{ LEAVE_ACCOUNT : holds
    LEAVE_ACCOUNT ||--o{ LEAVE_ENTRY : records
    LEAVE_REQUEST o|--o| LEAVE_ENTRY : debits
    MEMBERSHIP ||--o{ SHIFT : works
    SHIFT ||--o{ SHIFT_CORRECTION : amends
```

| 원본 | 상태와 불변 조건 |
| --- | --- |
| approval · approval_step | 작성 중 → 결재 중 → 승인·반려·회수·시스템 종료. 시스템 종료는 미처리 결재자 정지로 인해 진행할 수 없는 경우에만 허용한다. 상신 때 문서와 1인 이상의 순차 결재선을 고정한다. 문서별 단계 번호는 유일하다. 첫 판단 전에만 회수하고 반려 후에는 새 문서로 다시 쓴다. |
| leave_request · leave_account | 휴가 문서당 신청 한 건. 신청자와 계정 소유자가 같아야 한다. 신청 기간, 적용한 근무일 기준과 차감량을 남긴다. 잔액은 구성원·휴가 종류·사용 기간별 원장 증감의 합이다. |
| leave_entry | 부여·사용·정정 내역을 추가 기록한다. 승인 차감은 신청 ID당 한 번으로 제한한다. 기간 경계를 넘는 신청은 기간별로 나눠 받는 안이다. 승인된 부재는 원본 신청을 조회해 표시한다. |
| shift · shift_correction | 한 구성원당 종료되지 않은 근무 한 건만 허용한다. 서버가 기록한 출퇴근 원본과 정정 전후 값·사유·처리자는 분리한다. 자정을 넘어도 같은 근무 ID로 종료한다. |

시각은 UTC 기준으로 저장하고 근무일과 휴가 날짜는 조직 시간대로 해석한다. 근무일 산정·차감 단위는 운영 정책으로 확정한다.

## 작성자와 이력

업무와 일정의 `created_by`는 서버가 인증한 소속 ID를 기록하고 변경을 허용하지 않는다. 같은 테넌트 소속을 참조한다. 구성원이 퇴사해도 작성 이력을 유지하고 새 편집은 현재 권한에 따른다.

## 공통 기록

`attachment`는 테넌트별 객체 키·버전·해시·검사 상태를 담고, 메시지 또는 결재 문서와 전용 연결 테이블로 묶는다. 부모 하나에만 귀속한다. `outbox`는 이벤트 ID·자원 ID·버전·재시도 시각, `audit_log`는 행위자·대상·행위·결과·시각·요청 ID를 기록한다. 명령 중복 방지 키와 이벤트 소비 기록도 고객별로 구분한다.
