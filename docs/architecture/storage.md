# PostgreSQL 물리 설계와 이전 계획

## 웹 시범판 010–012

- [010](../../apps/server/sql/010-chat.sql)에서 답장은 같은 회사·방의 더 이른 메시지 번호만 참조한다. 본문을 다시 저장하지 않는다. 조회할 때 현재 읽을 수 있는 메시지만 인용한다.
- [011](../../apps/server/sql/011-leave.sql)에서 취소 주체와 시각을 추가하고, 원 차감당 하나의 반환 항목만 허용한다. 새 원장 행에는 휴가 종류의 표시명을 함께 기록한다. 취소·반환·부재 정리·감사를 한 트랜잭션 안에서 실행한다.
- [012](../../apps/server/sql/012-draft.sql)의 `approval_recoveries`는 회사·작성자·편집 대상별 복구본이다. 서버 서명 비밀로부터 별도 용도와 버전별 키를 파생해 AES-256-GCM으로 암호화한다. 버전이 다르면 덮어쓰기를 차단하고 24시간 뒤에는 조회에서 제외한다. 한 시간마다 만료 행을 정리한다. 복구용 자료는 고객사 백업 대상에서 제외한다. 서버 서명 비밀 교체 시 기존 자동 저장본을 복구할 수 없으므로 사용자에게 먼저 임시 저장을 안내한다.
- [015](../../apps/server/sql/015-member-groups.sql)의 `member_groups`·`group_members`는 팀과 별개로 관리자가 묶은 구성원 목록이다. 회사별 이름은 대소문자 구분 없이 하나만 허용한다. 역할·캘린더·업무·인사 범위에 쓰지 않는다. 퇴사자 행은 보존하되 조회에서 제외하고, 구성원용 조회는 첫 로그인을 마친 활성 구성원만 포함한다. 복귀는 두 테이블을 삭제하면 되고 다른 자료에 영향이 없다.
- [016](../../apps/server/sql/016-company-calendar.sql)의 `company_events`는 회사 공용 외근·미팅과 회사 행사다. 팀 캘린더의 `events`와 분리해 팀 일정 코드를 바꾸지 않는다. 취소는 행을 지우지 않고 취소 시각과 취소자를 남긴다. 참석자는 같은 회사의 활성 구성원만 서버에서 허용한다. 복귀 시 먼저 새 메뉴와 공용 일정 API를 중단한다. 공개 조직 제한을 모르는 이전 서버로 바로 돌아가면 안 된다.
- [변경 적용 순서와 복귀 제한](../../infra/pilot.md)을 준수한다.

## 구성원 상태 017

- [017](../../apps/server/sql/017-presence.sql)의 `member_presence`는 회사·구성원별로 본인이 고른 상태(바쁨·자리 비움), 60자 이하 상태 메시지와 만료 시각만 저장한다. 근무 중·퇴근·휴가·회의 중은 저장하지 않고 조회할 때 출퇴근 기록, 승인된 휴가, 회사 캘린더에서 계산한다. 휴가 종류·사유·기간은 복사하지 않는다. 만료된 행은 조회에서 제외하고 다음 변경 때 덮어쓴다. 되돌릴 때는 `DROP TABLE member_presence`로 충분하며 다른 테이블이 참조하지 않는다.

## 주 소속 팀 018

- [018](../../apps/server/sql/018-primary-team.sql)은 `team_members.is_primary`로 구성원마다 한 팀만 주 소속 팀으로 표시한다(회사·구성원별 부분 고유 색인). 발급·소속 변경 요청의 `teamIds` 첫 항목을 주 소속 팀으로 저장하고, 목록은 주 소속 팀을 먼저 반환한다. 소속 행을 지우면 표시도 함께 사라진다. 기존 구성원은 팀 ID 순서의 첫 팀을 주 소속 팀으로 채운다. 되돌릴 때는 색인과 열을 지운다.

[논리 모델·ERD](domain-model.md) · [권한](access.md) · [계정](provisioning.md) · [동시성 처리](sequences.md)

[마이그레이션 SQL](../../apps/server/sql)이 시범판의 실제 스키마다. 아래 계정 관련 제약은 [008-managed.sql](../../apps/server/sql/008-managed.sql)을 기준으로 한다. 나머지 표에는 정식 출시를 위한 제안도 포함한다.

## [009](../../apps/server/sql/009-release.sql) 웹 출시 후보

- `leave_requests.work_mode`는 신청 당시 선택한 고정·유연·교대 근무표를 저장한다. 기존 기록의 빈 값은 이전 근무표 선택 규칙을 유지한다. 근태 기록은 회사 정책을 읽는 동안 회사에 공유 잠금을 걸고 당사자의 소속 행만 잠가 기기 간 중복 출근과 퇴근을 직렬화한다.
- `realtime_events`는 업무 변경과 함께 저장한다. 회사별 행 보안과 `(tenant_id, position)` 순서를 적용한다. 서버는 접속 중인 회사에 한해 커밋 직후와 2초 간격으로 놓친 변경을 읽고 유효한 세션·팀·방을 다시 확인한다. 연결마다 처리 위치를 관리하고 24시간이 지난 기록은 매시간 정리한다. 소켓에는 식별자·버전·종류만 보내고 재연결 때 원문 API를 다시 조회한다.
- `login_attempts`는 인증 전에도 사용하는 공용 테이블이다. 계정·접속원별 키를 서버 비밀키로 서명한 값과 시도 시각만 보관한다. 로그인 요청과 다른 DB 연결에서 집계하므로 실패가 롤백되거나 웹 프로세스가 교체돼도 기록이 유지된다.
- 회사 변경 이력은 `(tenant_id, at DESC, id DESC)` 인덱스를 사용한다. 이전 페이지 끝의 ID와 서명을 대조하고 당시보다 앞선 시점의 변경만 가져온다. 검색 중 새 변경이 발생해도 중복되지 않는다.

## 키와 소유권

- `accounts.surface`로 업무 계정과 플랫폼 전용 계정을 구분한다. 업무 계정은 `company_id`를 가진다. 회사가 없는 과거 미소속 계정은 `archived=true`로 보관하고 로그인과 아이디 중복 검사에서 제외한다. 플랫폼 전용 계정의 회사 ID는 비어 있다.
- `tenants.domain`은 고유한 기본 도메인이다. `custom_domain`은 DNS TXT 확인 후에만 고유 도메인으로 사용한다. `check_login_domain` 트리거는 회사와 아이디의 도메인 일치를 검사한다. 로그인 아이디는 소문자이며 보관 계정을 제외하고 `(surface, email)`이 고유하다.
- `members.tenant_id, account_id`와 `accounts.company_id, id`를 복합 외래 키로 양방향 연결한다. 커밋 시 업무 계정에는 반드시 그 회사의 소속이 하나만 있어야 한다. 소속의 계정 ID와 소속 ID에 각각 전역 고유 제약을 둔다. 업무 요청의 `X-Membership-Id`는 서버 세션의 소속과 대조한다.
- `members.is_owner`이면 활성 관리자여야 한다. 이때만 생성 열 `owner_tenant`에 회사 ID를 채운다. 고유 제약으로 복수 최고관리자를 차단하고 `tenants.id`에서 해당 열로 지연 외래 키를 걸어 최고관리자 누락을 막는다. 이관은 현재 최고관리자 해제와 후임 지정을 한 트랜잭션에서 처리한다.
- 회사별 업무 자료는 `tenant_id`를 포함한 복합 키로 연결한다. 아래 표의 `U`는 회사별 고유 인덱스, `I`는 조회 인덱스다. 표에서는 공통 회사 키를 생략한다.

## 기존 인증 앱 정보

[008](../../apps/server/sql/008-managed.sql)의 `accounts.totp_secret`(암호화된 키)과 `totp_last`, `sessions.totp_pending`과 `totp_for`는 비활성 열로 남겨 둔다. 기존 등록 여부는 로그인과 권한 이관에 영향을 주지 않는다. 비밀번호 재발급이나 최고관리자 복구로도 등록 정보를 변경하지 않으며 API로 노출하지 않는다. 퇴사 처리 때는 기존 절차에 따라 해당 계정의 키와 마지막 인증 기록을 지운다.

## 주요 테이블과 제약

| 소속·정책·인사 | 열과 제약 |
| --- | --- |
| accounts · sessions | 비밀번호 해시 `password_hash`와 임시 비밀번호 기한 `temporary_until`을 확인한다. 인증된 세션은 `managed=true`여야 한다. |
| members | `active`·`suspended`·`departed` 상태와 역할·권한 버전·최고관리자 여부를 관리한다. 퇴사 후에도 작성자 참조를 보존한다. |
| owner_context · tenant_actor | 운영 세션·운영자·사유·재확인·만료·종료 시각. I(owner_session_id, closed_at). 행위자는 member_id 또는 owner_id 중 하나만 가지며 각각 U(member_id), U(owner_id). 운영자 작업마다 선택 기록 ID도 남긴다. |
| member_groups · group_members | 회사별 U(lower(name)). 그룹장은 같은 회사 구성원이며 그룹에 포함될 때만 표시한다. 권한 의미가 없다. |
| teams · team_members · members.roles | 상위 팀은 동일 회사 팀을 참조한다. U(team_id, member_id). 조직장 권한, 기능별 허용 목록과 전사·부서별 담당 범위를 분리한다. |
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

**대화·업무 복구**　메시지 전송 결과가 불확실하면 참여 권한을 확인한 뒤 방과 본인 발신자 ID, `client_message_id`로 이미 처리된 메시지를 조회한다. 재시도 시 동일한 식별자를 사용한다.

프로젝트와 일정은 원본을 보존한다. 현재 스키마는 회사별 `audit`의 성공 기록으로 프로젝트 상태와 버전(`archiveProject`, `restoreProject`, `renameProject`), 일정 취소 시각과 취소자(`cancelEvent`)를 확인한다. 이 기록은 서비스 데이터이므로 수정·삭제·분리 보관하지 않는다. 백업 및 복구 시 `projects`, `tasks`, `events`, `audit`를 같은 시점으로 맞추고 회사별 보관 건수, 업무 연결, 취소 이력과 버전을 대조한다. 이력을 해석하지 못하는 이전 버전으로 롤백하면 취소한 일정과 보관한 프로젝트가 다시 표시될 수 있다.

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

- **회사 변경 이력**　관리자에게는 확정한 조직·계정 발급·상태·역할·테마·정책의 변경 종류, 처리자와 시각을 제공한다. 정책은 적용일·버전과 발행 ID를 포함한다. 운영자 작업은 ‘플랫폼 운영자’로만 표시한다. 미리보기와 저장 전 취소는 기록하지 않는다.
- **운영자 접근 기록**　회사 선택·자료 열람·조치·선택 종료는 해당 회사의 감사 행에만 남긴다. 운영자 로그인 세션에는 직전 선택의 회사 ID와 선택 ID만 잠시 유지한다. 명시적 선택 해제 뒤 같은 로그인에서 그 선택의 시작·조치·종료 요약만 회사별 RLS 안에서 조회한다. 새 선택 또는 로그아웃 시 참조를 지운다. 전역에 접근 기록을 복제하지 않는다.

## 한 요청을 한 회사에 묶는 절차

1. NestJS가 일반 세션의 활성 소속 또는 운영 세션의 재확인된 선택 기록을 확인한다. 워커도 회사 한 곳씩 처리한다. URL에서 받은 회사 ID를 곧바로 DB에 전달하지 않는다.
2. [요청 트랜잭션](../../apps/server/src/main.ts) 안에서 동일한 연결에 `set_config('mingle.tenant', 값, true)`로 [현재 트랜잭션에만](https://www.postgresql.org/docs/current/functions-admin.html) 범위를 지정한다. 이후 모든 모듈 호출에 이 트랜잭션을 넘긴다.
3. 모든 회사별 테이블에 [행 수준 보안](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)을 활성화하고 강제한다. 읽기·삭제·수정 대상의 USING과 입력·수정 결과의 WITH CHECK에 같은 조건 `tenant_id = NULLIF(current_setting('mingle.tenant', true), '')`를 둔다. 누락·빈 값은 허용되지 않는다. 권한이 추가될 때도 회사 경계를 넓히는 정책을 허용하지 않는다.
4. 마이그레이션 소유자와 API·워커 실행 계정을 분리한다. 운영자도 API 계정으로 처리한다. DB에 BYPASSRLS·소유자 권한을 주지 않는다. 조회 뷰는 [호출자 권한](https://www.postgresql.org/docs/current/sql-createview.html)을 사용한다. RLS로 같은 회사 안의 역할을 구분할 수 없으므로 서비스가 문서 참여·팀·인사 범위를 따로 확인한다.

## 마이그레이션과 시험

**회사 계정 이전**　008 이전에는 회사별 활성 관리자와 아이디 충돌을 확인한다. 활성 관리자가 한 명으로 확정되지 않으면 이전을 멈춘다. 이전 트랜잭션에서 기존 세션·재설정 자격을 폐기하고 대기 초대를 취소한다. 여러 회사에 속한 계정은 소속별로 분리하고 추가 계정에는 기존 비밀번호를 복사하지 않는다. 해당 회사에서 재발급한다. 업무와 인사 기록의 소속 ID가 유지되는지 대조한다. 커밋 전 실패하면 전체를 롤백한다. 커밋 후에는 구버전 서버 단독으로 되돌리지 않는다.

**GitHub Actions 검증안**　빈 DB와 직전 버전 DB에 각각 이전을 적용한다. 같은 자원 ID를 각각 가진 두 회사와 회사 전용 ID를 섞어 실제 실행 계정으로 아래를 확인한다. 성공 후 운영 승인 단계로 넘긴다.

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

위 표는 정식 출시 검증 범위다. 실시간·첨부·역할별 시나리오는 [통합 시험](access.md)에서 함께 확인한다.

## 일정 공개 조직과 이전

[019](../../apps/server/sql/019-event-audience.sql)는 `company_event_audiences`에 회사·일정·조직을 연결한다. 같은 회사의 일정과 조직만 참조하며 신규 일정과 공개 범위를 한 트랜잭션에서 저장한다. 하위 조직원을 복제하지 않고 현재 조직과 소속을 기준으로 읽는다. 기존에 대상 행이 없으면 작성자만 볼 수 있다. 다시 공개하려면 작성자가 대상을 명시해야 한다.

이전 시 API 공개 전에 019를 적용한다. 되돌릴 때는 조회와 등록을 차단하고 관계와 원본을 백업한다. 권한을 검사하는 버전을 복원할 때까지 공개 관계를 보존한다. 새 테이블과 인덱스 삭제는 종속 코드가 없고 복구본을 검증한 후에만 수행한다.

## 조직 유형 이전 020

`teams.organization_type`은 필수 문자열이다. `division`(본부), `team`(팀)만 허용하며 기본값은 `team`이다. 019 다음 트랜잭션에서 같은 회사의 하위 조직이 있거나 이름이 ‘본부’로 끝나는 기존 행만 한 번 본부로 분류한다. 이름이 실무 유형과 다른 경우 관리자가 직접 정정한다. 기존 복합 키, 버전, 공개 대상 연결과 행 접근 정책은 유지한다. 기존 회사·상위 조직별 인덱스를 사용하며 유형 조회용 인덱스는 추가하지 않는다.

이전 중 테이블 잠금이 필요하므로 쓰기 중단 시간을 확보한다. 실패하면 트랜잭션을 취소한다. 적용 후 서버를 되돌릴 때는 열과 값을 보존한다. 구버전은 기존 아이콘 추정을 사용한다. 이전 자료 복구 시 019까지의 복구본에 020을 적용하고, 020 이후 복구본은 저장된 유형을 그대로 복원한다.
