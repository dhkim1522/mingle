# 밍글 웹 API 계약

[OpenAPI 3.1 원본](openapi.yaml) · [계정과 초대](provisioning.md) · [접근 권한](access.md) · [도메인 모델](domain-model.md) · [처리 순서](sequences.md)

**구현 전 검토안**이다. 같은 출처의 한국어 웹을 먼저 지원한다. NestJS 서버와 웹이 사용할 공개 요청·응답은 OpenAPI에서 먼저 합의한다. Drizzle의 내부 행과 인증 비밀은 응답 모델에 넣지 않는다. Windows용 Tauri가 합류해도 업무 계약은 공유하고 인증 교환 방식은 별도로 검토한다. 계정 연동·SSO는 후속 범위이고 MVP에 MFA는 없다.

## 웹 경로와 세션

웹 화면 경로와 API 경로를 구분한다. 이하 HTTP 경로는 공통 접두어 `/v1`을 생략했다. 모든 호출에 HTTPS를 쓴다.

| 웹 진입점 | 필요한 자격 | API에서 확인할 범위 |
| --- | --- | --- |
| `/app` | 밍글 이메일·비밀번호, 활성 회사 소속 | `/me`와 업무 API. 팀·대화 참여와 문서 관계를 검사한다. 인사 바로가기는 `/admin`으로 연결한다. |
| `/admin` | 활성 소속 중 회사 관리자 또는 인사 담당자 | 관리자는 `/admin/*`에서 회사 설정을, 인사 담당자는 `/hr/*`에서 담당 기록을 관리한다. 관리자라는 이유로 개인 대화나 인사 원문을 볼 수 없다. |
| `/platform` | 별도 개발자 슈퍼계정 | `/platform/*`에서 회사 목록·생성을 관리하고, 상세 자료는 한 회사씩 선택해 접근한다. 직원 쿠키는 사용하지 않는다. |

1. `GET /auth/csrf?surface=app`에서 로그인 전 브라우저에 묶인 토큰을 받는다. 플랫폼은 `surface=platform`을 쓴다. GET 이외 요청은 허용한 Origin, `X-CSRF-Token`과 `Idempotency-Key`를 확인한다. 인증이나 소속 변경으로 세션이 교체되면 토큰도 다시 받는다.
2. 기존 계정은 `POST /auth/login`, 초대 메일로 본인 주소를 확인한 신규 계정은 `POST /auth/register-with-invitation`을 쓴다. 서버는 `__Host-mingle` 쿠키를 교체한다. 초대받은 경우 `POST /invitations/preview`로 배정 내용을 확인하고 `POST /invitations/accept`로 수락한다. 초대 토큰은 본문으로만 보내며 기존 계정의 암호를 바꾸지 못한다.
3. `GET /auth/memberships`에서 활성 소속을 확인하고 `POST /auth/sessions`로 선택한다. 하나면 자동 선택한다. `GET /me`부터 소속이 필요한 모든 요청에 해당 탭의 `X-Membership-Id`를 보낸다. 이 값은 서버 세션과 일치하는지 확인하는 용도다. 다른 탭에서 회사를 바꿨다면 요청을 거절하고 기존 화면·소켓·재시도 큐를 비운다.
4. `DELETE /auth/sessions/current`로 현재 브라우저의 세션을 폐기한다. 암호 분실 시 `POST /auth/password-resets`는 등록 여부에 관계없이 204를 반환한다. `POST /auth/password-resets/confirm`은 본인 확인용 일회 토큰을 소진하고 기존 계정 세션을 폐기한다.

서버 세션 쿠키는 Secure, HttpOnly, SameSite, Path=/를 사용하며 Domain을 생략한다. 인증 값·초대 링크·파일 본문을 운영 로그에 남기지 않는다. 인증 및 회사 자료 응답에는 `Cache-Control: no-store`를 적용한다.

## 구성원 및 인사 담당자용 요청 찾아보기

| 동작 | 경로와 반환 범위 |
| --- | --- |
| 조직도와 동료 찾기 | `GET /teams`, `GET /members?q=…&teamId=…`, `GET /members/{id}`는 업무용 공개 필드만 반환한다. |
| 대화 시작 | `GET·POST /rooms`에서 참여 방을 조회하거나 만든다. 기존 1:1 방은 200, 새 방은 201이다. |
| 메시지와 읽은 위치 | `GET·POST /rooms/{id}/messages`, `PUT /rooms/{id}/read`, `DELETE /rooms/{id}/messages/{messageId}`를 쓴다. 삭제해도 순번은 보존한다. |
| 팀 프로젝트와 보드 | `GET·POST /teams/{id}/projects`, `GET·POST /teams/{id}/tasks`, `GET·PATCH /tasks/{id}`. 팀장은 프로젝트를 만들고 업무를 조정한다. 팀원은 본인이 작성하거나 맡은 업무를 바꾼다. |
| 달력과 일정 | `GET /teams/{id}/calendar?from=…&to=…`, `POST /teams/{id}/events`, `GET·PATCH /events/{id}`. 일정 작성자와 팀장이 일정을 편집한다. 프로젝트·담당자 필터는 업무에만 적용한다. |
| 결재 | `GET·POST /approvals`, `GET·PATCH /approvals/{id}`. 뒤에 `/submit`, `/withdraw`, `/decisions`를 붙여 POST한다. 결재함은 `box`로 지정한다. |
| 위임 | `GET·POST /me/delegations`, `POST /me/delegations/{id}/revoke`. 범위와 시작·종료, 위임자와 실제 판단자를 구분한다. |
| 출퇴근 | `GET·POST /me/shifts`, `POST /me/shifts/{id}/end`. 외근자도 웹에서 직접 기록한다. 서버 시각을 쓰고 자정 이후에도 같은 근무를 종료한다. |
| 휴가 | `GET /me/leave-balances`, `POST /me/leave-preview`, `GET·POST /me/leaves`. 신청 시 연결된 결재 초안도 만든다. 반환한 `approvalId`로 원문과 ETag를 읽은 뒤 상신한다. |
| 인사와 계약 | `GET /hr/records`, `GET·PATCH /hr/records/{memberId}`, 하위 `GET /history`, `GET·POST /contracts`, `GET·POST /hr/contracts/{id}/versions`. 담당 범위에서만 열고 변경 사유와 이전 버전을 남긴다. |
| 첨부 | `POST /attachments`에 메시지·결재·계약 버전 중 한 부모와 파일을 multipart로 보낸다. `GET /attachments/{id}`에서 검사 상태 확인 후 `GET /attachments/{id}/content`에서 부모 권한을 다시 확인한다. |
| 알림 | `GET /notifications`, `PUT /notifications/{id}/read`. 권한이 회수된 항목은 목록과 건수에서 제거한다. |

### 대화에서 업무 만들기

`POST /teams/team-7/tasks`의 가상 요청이다. 원문 참조와 공개 확인 팀은 함께 생략하거나 함께 보낸다. 원문 읽기와 팀 쓰기 중 하나라도 불가능하면 카드와 알림이 생기지 않는다.

```json
{"title":"안내문 검토","assigneeId":"member-5","dueOn":"2027-01-08","sourceMessageId":"message-2","confirmedTeamId":"team-7"}
```

201 응답의 `ETag`는 `"task-8-v1"`이다. 같은 팀원이라도 해당 방에 참여하지 않았다면 응답에서 `sourceMessageId`를 제외한다. 작성자는 서버가 결정한다.

```json
{"id":"task-8","teamId":"team-7","createdBy":"member-4","title":"안내문 검토","status":"todo","rank":"A","assigneeId":"member-5","dueOn":"2027-01-08","sourceMessageId":"message-2","version":1,"etag":"\"task-8-v1\""}
```

달력에서 마감일을 옮기면 같은 `/tasks/task-8`에 PATCH한다. 시작일은 마감일이 있을 때만 허용한다. 업무의 양끝 날짜는 포함한다. 조회 구간과 시간 일정은 시작 포함, 종료 제외다. 승인된 휴가는 `{"type":"absence","name":"가상 구성원","startsAt":"2027-01-08T09:00:00+09:00","endsAt":"2027-01-08T18:00:00+09:00"}`처럼 표시하고 신청 ID와 사유를 보내지 않는다.

## 회사 관리자와 정책

| 경로 | 동작과 검증 |
| --- | --- |
| `GET·POST /admin/invitations` | 이메일, 팀, 역할로 초대한다. 하위 `POST /{id}/revoke`, `POST /{id}/reissue`는 이전 토큰을 무효화한다. |
| `GET·POST /admin/teams`, `PATCH /admin/teams/{id}` | 상위 팀의 회사 일치와 순환을 검사한다. |
| `GET /admin/members`, `GET·PATCH /admin/members/{id}` | 역할·소속·상태를 변경한다. 마지막 활성 관리자 제거와 본인 인사 권한 변경을 막는다. |
| `GET·PATCH /admin/settings` | 테마는 lilac, forest, ocean, terracotta 중 하나다. 미리보기에서는 저장하지 않는다. |
| `GET·PUT /admin/policies/work` | 고정 출퇴근, 시차·유연, 교대·야간, 재택·외근을 허용 목록으로 설정한다. 출근 시 근무 시간표와 장소를 조합해 검사한다. |
| `GET·PUT /admin/policies/leave` | 하루·반차·반반차·시간 단위와 휴가 종류를 정한다. 팀을 선택하거나 회사 전체를 지정한다. 실제 근무 예정 분에서 휴게를 제외해 계산하고 반올림 기준이 없으면 나누어떨어지지 않는 신청은 거부한다. |
| `GET·PUT /admin/policies/approval` | 순차·병렬·대결 및 위임·참조 및 열람·금액별 결재선의 허용 범위를 정한다. 금액은 원 단위, 구간은 하한 포함·상한 제외다. 빈 구간과 중첩을 막는다. |

정책 PUT은 적용 시작일과 사유를 받아 새 버전을 발행한다. 직원은 `GET /me/policies`로 현재 적용 버전을 읽는다. 출근 시 근무 정책, 상신 시 휴가와 결재 정책을 고정한다. 미리보기 후 버전이 바뀌면 409로 재확인을 요청한다.

순차 단계는 한 명, 병렬 단계는 여러 명이다. 금액 정책이 적용되면 서버가 결재선을 결정한다. 참조자는 판단할 수 없다. 위임은 판단 시점에 유효해야 한다. 병렬에서 한 명이라도 반려하면 종결하고 전원이 승인하면 다음 단계로 간다. 첫 판단 전만 회수할 수 있다. 미결 지정자가 정지되면 문서를 시스템 종료하고 새 문서로 올린다. 휴가의 최종 판단과 사용 원장은 한 번에 확정한다.

## 플랫폼 운영

1. `POST /platform/sessions`로 개발자 전용 쿠키 `__Host-mingle-owner`를 발급한다. `GET /platform/tenants`에서 고객사를 찾는다. `POST /platform/tenants`는 최초 관리자 초대, 시간대, 테마, 회사와 기본 정책을 한 번에 만든다. 직원용 공개 가입 경로로 회사를 만들 수 없다.
2. `POST /platform/tenant-sessions`에 회사 ID, 본인 비밀번호, 접근 사유를 보낸다. 회사의 별도 승인은 받지 않는다. 선택 결과의 `scopeId`를 이후 `X-Tenant-Session`으로 보낸다. 서버는 소유자·선택 회사·재인증 유효기간을 확인하고 동일한 회사별 DB 접근 정책을 적용한다.
3. `GET /platform/data/{collection}`과 하위 `GET /{id}`로 선택한 회사의 모든 업무 자료를 열람한다. 1:1 메시지, 인사 기록, 계약 버전, 비공개 결재와 첨부도 포함한다. 파일은 `GET /platform/attachments/{id}/content`로 연다. `PATCH /platform/data/{collection}/{id}`는 명세의 유형별 변경만 허용하며 운영자 본인과 정정 사유를 남긴다. 타인 명의의 발신·출근·결재·서명과 감사 변경은 제공하지 않는다.
4. `PATCH /platform/tenants/{id}`로 정지·재개하고 최초 관리자 수락 전에는 하위 `POST /first-admin-invitation`으로 초대를 재발급한다. 경로의 회사가 현재 선택과 일치해야 한다.
5. `GET /platform/audit`는 회사 선택 전의 로그인·회사 생성 등 전역 기록만 제공한다. 선택 회사의 전체 업무 감사 기록은 `GET /platform/data/audit`를 쓴다. 열람·정정·다운로드·거부 사실에 실제 주체, 회사, 선택 ID, 사유, 대상, 시각, 요청 ID와 결과를 남긴다. 기록할 수 없으면 자료를 반환하거나 변경하지 않는다.
6. 회사 전환 또는 `DELETE /platform/tenant-sessions/current`로 선택을 폐기한다. `DELETE /platform/sessions/current`로 전용 세션도 닫는다. 이전 선택을 보낸 다른 탭은 새 회사 자료를 받지 못한다.

## 공통 응답과 동시성

- 목록은 `items`와 `nextCursor`를 반환한다. 마지막 페이지의 커서는 null이다. 서버는 커서를 주체·회사·권한 버전·필터·정렬에 묶고 권한 필터 적용 후 페이지를 계산한다.
- 같은 명령 키는 주체·회사·메서드·경로에 묶는다. 최초 성공 결과 참조와 요청 지문을 같은 트랜잭션에 기록한다. 로그인 전에는 임시 브라우저 세션, 수락 전에는 계정과 초대에 묶는다. 암호나 토큰 원문은 기록하지 않는다. 현재 권한 재검사 후 같은 입력이면 이미 처리된 결과를 확인하고 다른 입력이면 409를 반환한다. 세션이나 티켓 만료 시 새로 인증하며 일회용 비밀을 재생하지 않는다.
- 단건의 응답 헤더 `ETag` 또는 목록 항목의 `etag`를 편집 요청의 `If-Match`에 넣는다. 결재 판단은 문서, 퇴근은 근무, 정책 발행은 해당 정책이 기준이다. 성공한 재전송을 먼저 확인한 뒤 새 명령만 버전을 검사한다. 병렬 판단 중에도 412라면 문서를 다시 읽고 미처리 단계인지 확인한 뒤 새 명령으로 판단한다. 읽음은 최대 순번만 유지한다.
- 오류는 `{"code":"VERSION_CONFLICT","requestId":"request-7"}`처럼 보낸다. 필드 오류는 허용한 필드명·코드만 추가한다. 400은 형식 오류, 401은 재인증, 403은 기능 거부, 404는 없거나 읽을 수 없는 항목이다. 409는 현재 상태 충돌, 412는 변경 충돌, 428은 조건 누락, 413·415는 파일 크기·형식, 422는 입력·정책 오류다. 429·503은 `Retry-After` 이후 같은 키로 요청한다.

## 실시간 이벤트와 복구

`POST /realtime/tickets`로 일회용 티켓을 받은 뒤 `WSS /v1/realtime`의 첫 프레임에서 `{"type":"authenticate","ticket":"sample-ticket"}`을 보낸다. URL에 티켓을 넣지 않는다. 서버가 현재 세션의 허용 구독을 결정하고 준비가 끝나면 `{"type":"ready"}`를 돌려준다. 이후에도 매 전송 직전 권한을 확인한다.

```json
{"eventId":"event-45","type":"task.changed","resourceId":"task-8","version":2}
```

| 이벤트 | 다시 읽을 대상 |
| --- | --- |
| `room.changed` | 방 목록과 열린 방의 마지막 연속 순번 이후 메시지. 삭제된 순번도 진행한다. |
| `task.changed`, `calendar.changed` | 해당 업무와 활성 보드·달력. 부재는 팀 ID만 보낸다. |
| `approval.changed`, `leave.changed` | 허용된 결재함·문서 또는 본인의 신청·잔액. 팀에는 휴가 이벤트를 보내지 않는다. |
| `settings.changed`, `permissions.changed` | 메뉴·테마·정책을 다시 읽는다. 접근 회수 시 기존 데이터를 먼저 지운다. |
| `session.revoked` | 연결과 재시도를 중단하고 세션을 폐기한다. 통지가 유실돼도 서버가 다음 요청을 차단한다. |

같은 이벤트 ID와 대상별 이전 버전은 버린다. 연결을 복구하면 새 티켓과 권한을 확인하고 현재 화면을 다시 읽는다. 조회 중 받은 변경은 다시 조회해 ID로 합친다. 확정되지 않은 메시지만 기존 `clientMessageId`로 재시도한다. 다른 회사로 넘어간 뒤 이전 대기열을 자동 전송하지 않는다.
