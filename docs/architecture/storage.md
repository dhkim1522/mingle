# PostgreSQL 물리 설계와 이전 계획

[논리 모델·ERD](domain-model.md) · [권한](access.md) · [계정](provisioning.md) · [동시성 처리](sequences.md)

**설계 초안**　Drizzle로 테이블·관계·일반 인덱스를 선언하고, 검토가 필요한 권한·행 보안·이관 쿼리는 [별도 SQL 마이그레이션](https://orm.drizzle.team/docs/kit-custom-migrations)으로 관리한다. 이 문서는 구현할 제약과 검증 순서를 정한다.

## 키와 소유권

- 전역 영역은 로그인과 회사 선택에 필요한 정보로 제한한다. `account`와 `platform_owner`는 각각 UUID 기본 키, 정규화 이메일 고유 키, 비밀번호 해시, 상태를 갖는다. `tenant`는 ID·표시명·운영 상태를 가진다. 인증용 세션과 재설정 토큰은 용도·주체·토큰 해시·만료·폐기 시각을 저장한다. 일반 세션과 운영자 세션은 구분한다.
- 회사 선택 전에는 인증 전용 경로에서 검증된 본인의 활성 소속 목록 또는 초대 토큰에 대응하는 회사 한 곳만 찾는다. 이 경로에 업무 원문 권한을 주지 않는다. 선택 후에는 현재 소속·정지 상태를 원본에서 재검증한다. 전역 감사에는 로그인·회사 생성 같은 전역 사건만 남긴다.
- 아래 표는 회사별 테이블이다. 기본 키는 `(tenant_id uuid, id uuid)`이고 **회사 데이터의 고유 키·인덱스·복합 외래 키 앞에는 `tenant_id`가 붙는다**. 표에서는 이 열을 생략했다. 시간은 `timestamptz`, 조직 기준 날짜는 `date`, 수량은 분 단위 정수, 금액은 통화와 고정 소수점으로 저장한다. 수정 가능한 자원은 `version bigint`를 조건으로 갱신한다.
- 표기에서 `U`는 회사별 고유 인덱스, `I`는 조회 인덱스다. 필터가 붙은 제약은 [부분 인덱스](https://www.postgresql.org/docs/current/indexes-partial.html)로 표현한다. 예외로 서버가 발급한 `membership.id`에는 전역 고유 제약도 둔다. 같은 계정이 A·B에 속해도 두 ID가 달라 이전 탭의 `X-Membership-Id`를 거부할 수 있다. 소속 참조는 여전히 회사 ID를 포함한 복합 외래 키다.

## 주요 테이블과 제약

| 소속·정책·인사 | 열과 제약 |
| --- | --- |
| membership · invitation | 소속은 U(account_id), 상태·권한 버전. 초대는 대상 이메일·토큰 해시·발급자·만료일, 대기 중인 이메일에 U(email_key). 만료·재발급 전에 이전 행을 종료한다. |
| owner_context · tenant_actor | 운영 세션·운영자·사유·재확인·만료·종료 시각. I(owner_session_id, closed_at). 행위자는 member_id 또는 owner_id 중 하나만 가지며 각각 U(member_id), U(owner_id). 운영자 작업마다 선택 기록 ID도 남긴다. |
| team · team_member · role_grant | 상위 팀은 동일 회사 팀을 참조한다. U(team_id, member_id), I(member_id, team_id). 역할은 대상·범위·부여자·만료·회수 시각으로 추적한다. 휴가 원장과 근태 정정 검토는 동일한 인사 역할의 회사·팀 범위를 참조한다. |
| settings · policy_release | 설정은 회사당 한 행. 정책 묶음은 발행 ID, 행위자, 시각, 변경 사유를 기록한다. 검토한 모든 종류의 버전이 일치해야 한 번에 발행한다. |
| policy_version · policy_target | 버전은 U(kind, version), 발행 ID와 검증한 규칙(JSONB)을 보존한다. 회사 기본은 팀 ID가 비어 있을 때 U(kind, effective_at), 근무·휴가의 팀 예외는 U(kind, team_id, effective_at)로 같은 날 다른 팀 발행을 허용한다. 결재 정책에는 팀 ID를 허용하지 않는다. |
| profile · hr_record · hr_change | 앞 두 테이블 각각 U(member_id). 공개 이름·직책과 비공개 사번·재직 이력을 분리한다. 인사 이력 I(record_id, changed_at, id). |
| contract · contract_version | 계약은 I(record_id, start_on), 버전은 U(contract_id, revision). 당사자·기간·상태와 변경자를 저장하고 각 버전에 검사된 첨부 원본을 연결한다. |

| 대화·업무 | 열과 제약 |
| --- | --- |
| room · room_member | 1:1 방은 정렬한 두 소속 ID에 U(low_id, high_id). 참여자 U(room_id, member_id), I(member_id, room_id). 허용 시작 순번과 마지막 읽은 순번을 저장한다. |
| message | U(room_id, seq), U(room_id, sender_id, client_message_id). 방 잠금 안에서 순번을 배정한다. sender_id는 회사별 행위자다. |
| project · task · task_source | 프로젝트 U(team_id, id)를 업무의 (team_id, project_id)가 참조한다. 상태·순서 조회 I(team_id, status, rank, id), 달력 I(team_id, due_on). 시작일이 있으면 같은 날이나 이후의 마감일이 필요하다. 원문 연결은 U(task_id). |
| calendar_event | I(team_id, starts_at, id). ends_at은 starts_at보다 늦어야 한다. 기간 조회는 시작이 조회 종료보다 빠르고 종료가 조회 시작보다 늦은 일정만 포함한다. |

| 결재·근태 | 열과 제약 |
| --- | --- |
| approval · approval_stage | 기안자·문서 상태·정책 버전·확정 금액대·현재 단계·종료 사유. I(requester_id, created_at, id). 단계 U(approval_id, position), 순차 또는 병렬로 구분한다. |
| approval_step · decision | 단계별 지정자 U(stage_id, assigned_id). 미처리 항목 I(assigned_id, stage_id). 판단은 U(step_id), 실제 판단자·위임 ID·결과·시각을 보존한다. |
| delegation · approval_reader | 위임자·대결자·문서 범위·유효 기간을 둔다. 참조·열람은 U(approval_id, member_id)로 판단 대상과 분리한다. |
| shift | 적용 중인 종료 시각이 없는 행만 U(member_id), 이력 I(member_id, work_date, id). 근무 정책 버전과 근무일·시간대·시작·종료 원본을 보존한다. |
| shift_correction · correction_decision | 대기 중인 요청만 U(shift_id). 근무 기준 버전·요청자·사유·변경 전후 시각을 기록한다. 판단은 U(correction_id), 담당자·결과·사유·시각을 보존한다. 승인 시 근무 버전과 적용 시각을 함께 갱신한다. |
| leave_request · leave_segment | U(approval_id). 휴가 정책·근무 기준·신청자·합계 분을 고정한다. 일별 실제 사용 구간은 U(request_id, starts_at), 종료는 시작 이후다. 신청자 잠금 후 기간 중복을 확인한다. |
| leave_account · leave_entry | 계정 U(member_id, leave_kind, period_start). 원장은 I(account_id, created_at, id), 승인 차감 행에만 U(request_id). 정기 부여는 계정당 한 번으로 제한한다. 부여·정정은 처리자와 사유가 포함된 새 증감 행으로 남긴다. |
| leave_transfer | U(member_id, leave_kind, from_period, to_period). 동일인·동일 종류의 연속된 두 기간과 이월분 사용 기한을 기록한다. 원장 U(transfer_id, direction)로 출발 차감과 도착 가산을 각 한 번씩 기록하고 합계가 0인지 확인한다. |

| 공통 | 열과 제약 |
| --- | --- |
| attachment | U(object_key, object_version). 메시지·결재·계약 버전 FK 중 하나만 허용한다. 객체 크기·해시·검사 상태를 기록한다. 미연결 업로드는 만료되는 별도 임시 영역에 둔다. |
| notification | 개인별 받은 알림 I(member_id, created_at, id), U(member_id, event_id). 열람 시 원본 권한을 확인한다. |
| command_receipt · consumed_event | U(actor_id, method, path, command_key)에 요청 해시와 결과 참조를 기록한다. 이벤트 소비 U(consumer, event_id). |
| outbox · audit_log | 미처리 작업 I(available_at, id), 점유 만료·시도 수·상태. 감사는 I(actor_id, occurred_at, id), I(target_kind, target_id, occurred_at), I(owner_context_id, occurred_at, id). 변경 사유·결과·요청 ID를 추가 기록하고 본문이나 비밀번호는 담지 않는다. |

## 변경·감사 기록의 조회 범위

- **회사 변경 이력**　관리자에게는 확정한 조직·계정 상태·초대·역할·테마·정책의 변경 종류, 처리자와 시각을 제공한다. 정책은 적용일·버전과 발행 ID를 포함한다. 운영자 작업은 ‘플랫폼 운영자’로만 표시한다. 미리보기와 저장 전 취소는 기록하지 않는다.
- **운영자 접근 기록**　회사 선택·자료 열람·조치·선택 종료는 해당 회사의 감사 행에만 남긴다. 운영자 로그인 세션에는 직전 선택의 회사 ID와 선택 ID만 잠시 유지한다. 명시적 선택 해제 뒤 같은 로그인에서 그 선택의 시작·조치·종료 요약만 회사별 RLS 안에서 조회한다. 새 선택 또는 로그아웃 시 참조를 지운다. 전역에 접근 기록을 복제하지 않는다.

## 한 요청을 한 회사에 묶는 절차

1. NestJS가 일반 세션의 활성 소속 또는 운영 세션의 재확인된 선택 기록을 확인한다. 워커도 회사 한 곳씩 처리한다. URL에서 받은 회사 ID를 곧바로 DB에 전달하지 않는다.
2. [Drizzle 트랜잭션](https://orm.drizzle.team/docs/transactions) 안에서 동일한 연결에 `set_config('app.tenant_id', 값, true)`로 [현재 트랜잭션에만](https://www.postgresql.org/docs/current/functions-admin.html) 범위를 지정한다. 이후 모든 모듈 호출에 이 트랜잭션을 넘긴다.
3. 모든 회사별 테이블에 [행 수준 보안](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)을 활성화하고 강제한다. 읽기·삭제·수정 대상의 USING과 입력·수정 결과의 WITH CHECK에 같은 조건 `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`를 둔다. 누락·빈 값은 허용되지 않는다. 권한이 추가될 때도 회사 경계를 넓히는 정책을 허용하지 않는다.
4. 마이그레이션 소유자와 API·워커 실행 계정을 분리한다. 운영자도 API 계정으로 처리한다. DB에 BYPASSRLS·소유자 권한을 주지 않는다. 조회 뷰는 [호출자 권한](https://www.postgresql.org/docs/current/sql-createview.html)을 사용한다. RLS로 같은 회사 안의 역할을 구분할 수 없으므로 서비스가 문서 참여·팀·인사 범위를 따로 확인한다.

## 마이그레이션과 시험

**적용 순서**　인증·회사 → 소속·설정·역할·감사 → 대화·업무 → 정책·결재·근태 → 인사·계약·첨부 순으로 참조 대상을 먼저 만든다. 테이블과 RLS를 같이 배포하고 검사 후 실행 계정에 권한을 연다. 기존 데이터 변경은 새 열 추가 → 회사별 소량 이관 → 건수·고아 참조·원장 합계 대조 → 읽기 전환 → 구버전 종료 후 정리 순서다. 실패 시 전환을 멈추고 이전 읽기 경로로 되돌린다.

**GitHub Actions 검증안**　빈 DB와 직전 버전 DB에 각각 이전을 적용한다. 같은 ID를 가진 두 회사와 회사 전용 ID를 섞어 실제 실행 계정으로 아래를 확인한다. 성공 후 운영 승인 단계로 넘긴다.

| 시험 | 통과 조건 |
| --- | --- |
| 스키마 목록과 권한 대조 | 새 회사 테이블의 tenant_id·복합 FK·RLS 강제·쓰기 정책 누락 0건, 실행 계정의 우회 권한 0건 |
| 범위 누락, A 커밋·롤백 뒤 B에 같은 연결 재사용 | 미지정 조회 0건, 쓰기 거부, B에서는 B의 행만 조회 |
| A에서 B 전용 FK 참조, 행의 회사 변경, B의 행 수정·삭제 | 잘못된 참조·회사 변경은 실패하고 B의 행은 변경되지 않음 |
| 워커 재시도, 운영자 회사 전환, 조인·뷰·집계 | 대상 외 원문·건수·파일 접근 0건, 이전 선택 기록 재사용 거부 |
| 두 기기의 출근, 병렬 마지막 승인, 발행 중단 후 재시도 | 미종료 근무 1건, 승인 시 차감 1건, 동일 이벤트의 후속 변경 1회 |
| 정책 묶음에서 한 종류만 버전 충돌, 중복 대상 팀 배정 | 부분 발행과 확정 이력 0건, 기존 정책 유지 |
| 이월을 두 번 요청하고 도착 계정 쓰기 실패를 유도 | 성공은 한 쌍만 기록하고 실패한 거래는 양쪽 잔액과 버전을 모두 보존 |
| 정정 판단 전에 근무 버전이 변경된 경우 | 과거 요청의 적용을 막고 원본·승인 이력을 유지 |

위 표는 구현 후 실행할 시험이다. 실시간·첨부·역할별 시나리오는 [통합 시험](access.md)에서 함께 확인한다.
