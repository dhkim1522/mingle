# 밍글 웹 API 계약

[OpenAPI 3.1 원본](openapi.yaml) · [계정 발급과 복구](provisioning.md) · [접근 권한](access.md) · [업무 정책](../product/policies.md) · [도메인 모델](domain-model.md) · [처리 순서](sequences.md) · [현재 구현과 제한](../../apps/server/README.md)

- 요청과 응답의 필드는 OpenAPI 원본이 기준이다. 이 문서는 경로를 찾는 법과 여러 경로에 걸친 규칙을 설명한다.
- 웹과 설치형 앱(Windows·iPhone·Android)이 같은 계약을 쓴다. 메뉴와 역할은 세션에서 읽고 접근 권한은 서버가 요청마다 확인한다.
- 로컬 앱은 루프백 HTTP와 WS를, 배포 환경은 같은 출처의 HTTPS와 WSS를 쓴다.
- 외부 계정 연동과 SSO는 후속 범위다.

## 웹 경로와 세션

웹 화면 경로와 API 경로를 구분한다. 이하 HTTP 경로는 공통 접두어 `/v1`을 생략했다.

| 웹 진입점 | 필요한 자격 | API에서 확인할 범위 |
| --- | --- | --- |
| `/app` | 활성 회사 소속 | `/me`와 업무 API. 팀·대화 참여와 문서 관계를 검사한다. |
| `/admin` | 관리자 | `/admin/*`에서 회사 설정과 계정을 관리한다. 관리자라는 이유로 개인 대화나 인사 원문을 볼 수 없다. |
| `/admin` | 인사 담당자 | `/hr/*`에서 허용된 기능과 담당 범위 안의 기록만 관리한다. |
| `/admin` | 플랫폼 운영자 | `/platform/*`에서 회사 목록·생성·수정·상태를 관리한다. 회사 자료는 한 회사씩 사유와 비밀번호를 확인해 접근한다. 회사 세션은 접근할 수 없다. |

### 도입 문의

`POST /inquiries`는 서비스 소개의 문의 양식만 쓴다. 로그인 전 요청이라 `/v1`과 OpenAPI 계약에 넣지 않고 세션, 회사, DB를 거치지 않는다.

- 입력은 `company`, `name`, `email`, `people`(필수)과 `phone`, `body`(선택)다. 값이 틀리면 422 `INVALID_INPUT`, 같은 출처의 `Origin`이 없으면 403이다.
- 문의는 저장하지 않고 [메일 한 통](../../apps/server/README.md#도입-문의-메일)으로 보낸다. 발송 업체가 접수한 뒤에만 204를 반환하고, 보내지 못하면 503이다. 로그에는 요청 ID와 오류 종류만 남긴다.
- 같은 내용을 다시 보내면 같은 발송 키를 써서 24시간 안에는 한 통만 전달된다.
- 한 IP에서 한 시간에 5건, 모두 합쳐 하루 30건을 넘으면 429 `RATE_LIMITED`다. 비밀번호 메일과 하루 발송 한도를 나눠 쓰기 때문이다. 보내지 못한 시도는 세지 않고, 거절한 요청은 로그에 남긴다. 횟수는 서버 메모리에만 있어 다시 시작하면 0부터 센다.

### 로그인 순서

1. `GET /auth/csrf?surface=app`에서 로그인 전 브라우저에 묶인 토큰을 받는다. 로그인 이후 `/platform/*` 변경 요청에는 `surface=platform` 토큰을 쓴다.
2. `POST /auth/login`에 `email`(회사 아이디 또는 운영자 아이디)과 `password`를 보낸다. 끝나면 회사 계정은 200, 운영자는 201과 새 `__Host-mingle` 쿠키를 받는다.
3. 추가 단계가 필요하면 세션 대신 202와 `step`을 받는다. 같은 경로에 비밀번호와 다음 값을 함께 다시 보낸다. 입력은 완료 전까지 메모리에만 둔다.
4. 웹은 `startSession: true`를 보내 유일한 활성 소속의 `Session`을 바로 받는다. 생략하면 `Account`를 받고 `GET /auth/memberships`와 `POST /auth/sessions`로 소속을 선택한다.
5. `GET /me`부터 소속이 필요한 모든 요청에 `X-Membership-Id`를 보낸다. 다른 탭에서 계정을 바꿨다면 이전 화면·소켓·대기 요청을 비운다.
6. `DELETE /auth/sessions/current`로 현재 세션을 종료한다. 비밀번호를 잊으면 [개인 이메일 재설정 또는 관리자 복구](provisioning.md)를 따른다.

| `step` | 대상 | 다음 요청에 더할 값 |
| --- | --- | --- |
| `change` | 임시 비밀번호를 쓴 모든 계정 | `newPassword`. 바꾸기 전에는 소속 세션을 만들지 않는다. |
| `otp` | 인증 앱을 등록한 운영자 | `otp`, 기기를 잃었으면 `recoveryCode`. 복구 코드를 쓰면 `enroll`부터 다시 한다. |
| `enroll` | 인증 앱이 없는 운영자 | 받은 `ticket`과 앱의 숫자 `otp`. 응답의 `secret`과 `uri`로 앱에 등록한다. |
| `codes` | 등록 중인 운영자 | 받은 `ticket`. 복구 코드 8개(`recoveryCodes`)는 이때 한 번만 준다. |

숫자나 복구 코드가 틀리면 422 `INVALID_CODE`, 10분짜리 `ticket`이 만료되면 409 `OTP_EXPIRED`다. 회사 계정이 이 필드를 보내면 422 `INVALID_INPUT`이다. 등록을 마치면 그 운영자의 다른 세션을 종료한다.

### 세션과 계정 보안

- GET 이외 요청은 허용한 Origin, `X-CSRF-Token`과 `Idempotency-Key`를 확인한다. 인증이나 소속 변경으로 세션이 교체되면 토큰도 다시 받는다.
- 쿠키는 Secure, HttpOnly, SameSite, Path=/를 사용하며 Domain을 생략한다. 인증 및 회사 자료 응답에는 `Cache-Control: no-store`를 적용한다.
- 인증 값·임시 비밀번호·파일 본문을 운영 로그에 남기지 않는다.
- 새 탭은 `GET /auth/session`으로 세션을 연장하지 않고 계정 종류와 소속 선택 여부를 확인한다. `GET /auth/account`는 본인 계정 ID와 로그인 아이디만 반환한다.
- `Session`에는 최고관리자 여부 `owner`, 조직장 범위 `leadTeamIds`, 인사 담당 범위 `hrAll`·`hrTeamIds`와 허용 기능 `hrPermissions`를 담는다.
- [계정 보안](../design/mingle-v1/index.html#account)은 직원이 `/auth/security`, 운영자가 `/platform/security`를 쓴다. GET은 `email`과 `otherSessions`를 반환한다. 직원이 [복구 이메일](provisioning.md#복구-이메일-등록과-정정)을 쓸 수 있으면 `recovery`에 가린 주소를 더한다.
- 계정 보안의 POST는 현재 비밀번호를 확인한 뒤 다른 세션을 종료하거나, 비밀번호를 변경하고 전체 세션을 종료한다.

비밀번호를 거절하는 코드는 다음과 같다.

| 코드 | 조건 |
| --- | --- |
| `PASSWORD_TOO_SHORT` | 8자 미만 |
| `PASSWORD_COMMON` | 흔한 값, 유출된 값, 아이디와 같은 값 |
| `PASSWORD_REUSED` | 임시 비밀번호나 현재 비밀번호와 같은 값 |
| `PASSWORD_REJECTED` | 128자 초과 |

## 구성원 및 인사 담당자용 요청 찾아보기

### 조직과 구성원

| 동작 | 경로와 반환 범위 |
| --- | --- |
| 조직도와 동료 찾기 | `GET /teams`, `GET /members?q=…&teamId=…`, `GET /members/{id}`는 업무용 공개 필드만 반환한다. |
| 공개 연락처 | `contact`에는 주소록에 공개하는 직책·업무 이메일·업무 전화만 담는다. 로그인 주소와 인사 원장은 자동 공개하지 않는다. |
| 조직 유형 | `POST /admin/teams`와 `PATCH /admin/teams/{id}`의 선택 필드 `organizationType`은 `division` 또는 `team`이다. 생략하면 생성 시 팀, 편집 시 기존 값을 쓴다. null과 미지원 값은 거절한다. |
| 조직 순서 읽기 | `GET /teams`와 `GET /admin/teams`는 상위 조직 바로 다음에 하위 조직이 오는 조직도 순서로 반환한다. 구성원의 `teamIds`는 주 소속 다음에 이 순서를 따른다. |
| 조직 순서 저장 | `PUT /admin/teams/order`는 순서가 바뀐 상위 조직마다 보던 순서(`previousTeamIds`)와 새 순서(`teamIds`)를 받고 204를 반환한다. 새 순서에 누락·중복이나 다른 조직이 있으면 422, 보던 순서가 저장된 순서와 다르면 412이며 아무것도 저장하지 않는다. |
| 내 사진 | `PUT·DELETE /me/photo`. PNG·JPEG·WEBP를 1MB까지 받아 320px WEBP로 다시 저장하고 원본과 촬영 정보는 남기지 않는다. 화면은 10MB까지의 파일을 줄여서 보낸다. 바꿀 때마다 `photoId`가 새로 생기고 이전 ID는 404다. |
| 사진 읽기 | `GET /member-photos/{id}`는 같은 회사의 활성 구성원 사진만 반환한다. 정지된 구성원의 사진은 관리자만 읽는다. |
| 구성원 사진 삭제 | `DELETE /admin/members/{id}/photo`는 관리자가 쓴다. 관리 권한이 있는 구성원의 사진은 최고관리자만 삭제한다. 사진을 대신 등록하는 경로는 없다. |
| 내 업무 연락처 | `PUT /me/phone`. `workPhone`에 null을 보내면 지운다. 다른 기기의 로그인은 유지되지만 구성원의 ETag가 바뀌어, 그 전에 연 관리자 편집은 412를 받는다. |
| 메뉴 순서 | `PUT /me/menu-order`는 본인의 `pc`와 `phone` 순서를 저장한다. 보내지 않은 쪽은 그대로 두고 `null`은 기본 순서로 되돌린다. 모르는 메뉴와 중복은 거부한다. 읽기는 세션의 `menuOrder`를 쓴다. |
| 기록에 남은 이름 | `GET /inactive-members`는 정지되거나 퇴사한 같은 회사 구성원의 ID와 이름만 반환한다. 남은 기록에 이름을 표시할 때만 쓰고 사람을 고르는 목록에는 쓰지 않는다. 첫 로그인을 마치지 않은 활성 구성원은 포함하지 않는다. |

사진과 회사 로고 변환이 5초 안에 시작되지 않거나 끝나지 않으면 503 `UPLOAD_BUSY`다.

### 대화

| 동작 | 경로와 반환 범위 |
| --- | --- |
| 대화 시작 | `GET·POST /rooms`에서 참여 방을 조회하거나 만든다. 기존 1:1 방은 200, 새 방은 201이다. [그룹 대화](../design/mingle-v1/index.html#new-room-group)는 이름과 본인을 제외한 서로 다른 두 명 이상의 활성 소속을 지정한다. |
| 목록 미리보기 | `preview`는 본인의 참여 시작 순번 이상인 마지막 메시지의 앞 100자와 시각만 제공한다. 삭제된 글은 삭제 여부만, 열람 범위 밖이거나 빈 방이면 null을 반환한다. |
| 메시지 | `GET·POST /rooms/{id}/messages`. `includeOwnIds=true`를 요청하면 본인이 보낸 삭제되지 않은 글에만 `clientMessageId`를 포함한다. 같은 ID로 다른 내용을 보내면 409 `CONFLICT`다. |
| 메시지 수정과 삭제 | `PATCH·DELETE /rooms/{id}/messages/{messageId}`는 보낸 지 24시간 이내의 본인 글만 허용한다. 지나면 409 `EDIT_EXPIRED`, `DELETE_EXPIRED`다. 삭제한 메시지는 순번과 삭제 표시만 제공한다. |
| 읽은 위치 | `PUT /rooms/{id}/read`. 요청이 늦게 도착해도 읽은 위치를 되돌리지 않는다. 방의 `messageVersion`은 글 추가·삭제와 첨부 변경에 증가하고 읽은 위치 갱신에는 증가하지 않는다. |
| 답장 | 전송할 때 같은 방의 원문 순번 `replyToSeq`를 지정한다. 본인의 열람 범위 밖 원문이면 404다. 원문이 삭제되면 `replyTo`는 `null`이다. |
| 참여 전 글에 달린 답장 | 읽는 사람이 참여하기 전의 원문이면 `replyBeforeJoin: true`와 함께 발신자, 앞 120자, 첨부 수만 제공한다. |
| 메시지 전달 | `POST /rooms/{id}/messages/{messageId}/forwards`는 `roomIds`와 `memberIds`(각각 최대 20곳)를 받아 201과 전달 ID·대상 방 ID를 반환한다. 동료 대상은 1:1 방을 재사용하거나 만든다. 사본은 `forwarded`로 표시한다. |
| 전달할 수 없는 글 | 다른 회사, 비참여 방, 첨부가 있는 메시지, 시스템 메시지는 거부한다. |

**메시지 검색**

- `POST /messages/search`에 `keyword`(1~100자)를 본문으로 보내 참여한 방의 메시지를 찾는다. 대소문자를 구분하지 않고 기호를 그대로 찾는다. 인용문과 첨부는 찾지 않는다.
- `roomId`를 보내면 그 방에서만 찾는다. 참여하지 않은 방이나 없는 방이면 빈 결과를 반환한다.
- 결과는 방 ID, 발신자 ID, 원문 순번, 발신 시각, 발췌문을 최신순으로 제공한다. 커서는 같은 세션·소속·권한과 같은 검색 조건에만 유효하다.
- `POST /messages/search/rooms`는 같은 범위에서 맞는 메시지가 있는 방마다 건수와 가장 최근 한 건을 최근순으로 반환한다. 나눠 받지 않는다.

**대화방 공지**

- `GET /rooms/{id}/notices`는 현재 공지와 지난 공지를 최근 등록순으로 20개씩 반환한다. 다른 세션·방·사람의 커서나 고친 커서는 400 `INVALID_CURSOR`다.
- `POST /rooms/{id}/notices`는 `body` 또는 `messageId`를 받아 본문을 복사한 공지를 201로 올리고 이전 공지를 지난 공지로 옮긴다. 메시지는 본인이 볼 수 있고 글이 있어야 하며 첨부는 복사하지 않는다. 1,000자를 넘는 메시지는 422 `NOTICE_TOO_LONG`이다.
- `PATCH /rooms/{id}/notices/{noticeId}`는 현재 공지만 `version`과 함께 고친다. 버전이 다르면 409 `NOTICE_CHANGED`, 지난 공지는 409 `NOTICE_ENDED`다. `POST …/end`는 버전 확인 없이 내린다.
- 다른 회사나 비참여 방은 404다. 각 동작은 `system.kind: notice` 안내 줄과 `room.changed`를 남기고, `Room.notice`로 현재 공지를 보인다.

### 메일

본인 메일함의 항목 ID만 받는다. 다른 사람이나 다른 회사의 ID는 404다.

| 동작 | 경로 |
| --- | --- |
| 목록과 읽기 | `GET /mail?folder=…`, `GET /mail/{id}`, `GET /mail/counts`(안 읽은 메일·임시 저장 건수) |
| 검색 | `POST /mail/search`는 모든 메일함을 찾고 검색어를 본문으로 받는다. |
| 받을 사람 | `GET /mail/people`은 메일을 받을 수 있는 구성원과 주소를 반환한다. |
| 임시 저장 | `POST /mail/drafts`, `GET·PUT /mail/drafts/{id}` |
| 첨부 | `POST /mail/drafts/{id}/files`(multipart, 20MB), `DELETE /mail/drafts/{id}/files/{fileId}`, `GET /mail/{id}/files/{fileId}` |
| 전송과 취소 | `POST /mail/drafts/{id}/send`, `POST /mail/drafts/{id}/cancel`(각각 204) |
| 정리 | `POST /mail/changes`(읽음 표시·이동·삭제·복원, 최대 100통), `DELETE /mail/trash`(내 휴지통 비우기, 204) |

- 고치기와 전송은 `If-Match`로 읽은 버전을 확인해 다른 창의 내용을 덮어쓰지 않는다(412). 첨부는 버전을 바꾸지 않는다.
- 전송한 메일은 10초 뒤 전달하고 그 전에만 취소한다. 이후는 409 `MAIL_DELIVERED`다. 이미 전송한 임시 저장본은 404라 두 번 전송되지 않는다.
- 형식이 틀린 주소는 임시 저장에 두고 전송할 때 422 `INVALID_ADDRESS`로 거부한다. 전달하지 못한 주소는 보낸 메일의 `failures`에 남는다.
- 첨부는 실행 파일(`PROGRAM_FILE`, `PROGRAM_IN_ZIP`), 매크로 문서(`MACRO_FILE`), 위험한 파일(`UNSAFE_FILE`)이면 422, 20개나 합계 25MB를 넘으면 409다.
- `bcc`는 보낸 메일에만 있다. 받은 메일의 수신자 수와 검색 결과로도 숨은 참조를 알 수 없다.
- 첨부는 검사를 통과한 것만 내려받는다. 메일과 짝이 맞지 않거나 거부된 파일은 404다. 휴지통을 비워도 전달을 기다리는 메일은 남는다.
- 외부 발송은 아직 연결하지 않아 회사 밖 주소는 `externalOff`로 실패한다.

### 업무와 일정

| 동작 | 경로와 반환 범위 |
| --- | --- |
| 프로젝트와 업무 | `GET·POST /teams/{id}/projects`, `GET·POST /teams/{id}/tasks`, `GET·PATCH /tasks/{id}`. 조직장은 프로젝트를 만들고 업무를 조정한다. 팀원은 본인이 작성하거나 맡은 업무를 바꾼다. |
| 업무 보드와 목록 | `GET /teams/{id}/tasks`의 `view`가 `board`면 완료한 지 14일이 지난 업무를 빼고 전체 수 `total`과 빠진 업무가 있는지 `older`를 함께 준다. `list`면 목록 순서로 한 쪽씩 주고 `status`, `q`로 거른다. 생략하면 이전 앱을 위해 모든 업무를 보드 순서로 준다. |
| 보드 | 업무 생성 시 선택한 열의 `status`를 보낸다. 생략하면 `todo`다. 이동 시 `If-Match`, `status`, `beforeTaskId`를 보내며 다음 업무가 없으면 `null`이다. |
| 팀 일정 | `GET /teams/{id}/calendar?from=…&to=…`, `POST /teams/{id}/events`, `GET·PATCH /events/{id}`. 작성자와 조직장이 편집한다. 프로젝트·담당자 필터는 업무에만 적용한다. |
| 회사 달력 | `GET /company/calendar?from=…&to=…&teamIds=…`. `teamIds`는 직접 소속한 팀만 허용하고 그 외 팀이 있으면 요청 전체를 거부한다. 부재는 이름·기간만 반환한다. |
| 회사 일정 | `POST /company/events`, `GET·PATCH /company/events/{id}`, `POST /company/events/{id}/cancel`. 외근·미팅은 모든 구성원이 등록하고 작성자·관리자가 변경한다. 회사 행사는 관리자만 다룬다. |
| 일정 공개 조직 | `audienceTeamIds`로 등록 시 1~500개를 지정하고 수정 시 생략하면 유지한다. 열람 가능 범위 안에서만 수정한다. 관리자가 수정해 본인이 공개 대상에서 제외되면 저장하고 본문 없이 204를 반환하며, 재시도해도 같다. |

- 업무의 시작일은 마감일이 있을 때만 허용하고 양끝 날짜를 포함한다. 조회 구간과 시간 일정은 시작 포함, 종료 제외다.
- 승인된 휴가는 `{"type":"absence","name":"가상 구성원","startsAt":"2027-01-08T09:00:00+09:00","endsAt":"2027-01-08T18:00:00+09:00"}`처럼 표시하고 신청 ID와 사유를 보내지 않는다.

### 결재, 근태, 인사

| 동작 | 경로와 반환 범위 |
| --- | --- |
| 결재 | `GET·POST /approvals`, `GET·PATCH /approvals/{id}`. 문서 경로 뒤에 `/route-preview`, `/submit`, `/withdraw`, `/decisions`를 붙여 POST한다. 결재함은 `box`로 지정한다. |
| 위임 | `GET·POST /me/delegations`, `POST /me/delegations/{id}/revoke`. 범위와 시작·종료, 위임자와 실제 판단자를 구분한다. |
| 출퇴근 | `GET·POST /me/shifts`, `GET /me/shifts/current`, `GET /me/shifts/{id}`, `POST /me/shifts/{id}/end`. 서버 시각을 쓰고 자정 이후에도 같은 근무를 종료한다. |
| 휴가 | `GET /me/leave-balances`, `POST /me/leave-preview`, `GET·POST /me/leaves`, `GET /me/leaves/{id}`. 규칙은 [휴가 신청과 날짜 변경](#휴가-신청과-날짜-변경)을 따른다. |
| 인사 기록 | `GET·POST /hr/records`, `GET·PATCH /hr/records/{memberId}`, `GET /hr/records/{memberId}/history`. 담당 범위에서만 열고 변경 사유와 이전 버전을 남긴다. |
| 근무 조회 | `GET /hr/attendance`, `GET /hr/attendance/days`. 담당 범위의 사람별 합계와 날짜별 기록을 읽는다. `from` 이상 `to` 미만으로 92일까지이며 벗어나면 422 `INVALID_INPUT`이다. `total`은 페이지와 관계없이 조건에 맞는 전체의 합이다. 회사 잠금 없이 읽고 열람을 감사에 남긴다. |
| 계약 | `GET·POST /hr/records/{memberId}/contracts`, `PATCH /hr/contracts/{id}`, `GET·POST /hr/contracts/{id}/versions`. 계약은 파일을 올리기 전에만 고친다. |
| 알림 | `GET /notifications`, `PUT /notifications/{id}/read`. 권한이 회수된 항목은 목록과 건수에서 제거한다. 이어 받기와 기기 설정은 [알림과 기기](#알림과-기기)를 따른다. |

### 첨부와 드라이브

| 동작 | 경로와 반환 범위 |
| --- | --- |
| 첨부 올리기 | `POST /attachments`에 임시 메시지·기존 메시지·결재·계약 버전 중 한 대상과 파일을 multipart로 보낸다. 20MB(20,971,520바이트)를 넘으면 413 `FILE_SIZE`다. |
| 첨부 검사 | 저장하기 전에 같은 요청에서 검사하고 `clean` 또는 `rejected`를 바로 반환한다. 거부한 파일의 내용은 저장하지 않는다. `rejectionCode`는 실행 파일과 실행 파일이 든 ZIP이면 `format`, 위험한 파일이면 `unsafe`다. |
| 첨부 내려받기 | `GET /attachments/{id}`로 상태를, `GET /attachments/{id}/content`로 내용을 읽는다. 내려받을 때마다 원문 권한을 확인하고 내용을 다시 대조·검사한다. |
| 드라이브 읽기 | `GET /drive/items`(`folderId` 또는 내 드라이브), `GET /drive/files/{id}/content`·`preview`, `POST /drive/search`(이름을 본문으로 전달), `GET /drive/usage`. 볼 수 없는 항목은 없는 항목과 같은 404다. |
| 드라이브 변경 | `POST /drive/folders`, `POST /drive/files`(multipart, 20MB), `PATCH·DELETE /drive/items/{id}`, `POST /drive/items/{id}/move`. 같은 이름의 파일은 `이름 (1)`로 저장한다. |
| 드라이브 거부 코드 | 실행 파일은 422 `PROGRAM_FILE`, 매크로 문서는 422 `MACRO_FILE`, 회사 용량을 넘으면 409 `DRIVE_FULL`, 폴더가 100단계를 넘으면 422 `DRIVE_DEPTH`다. |
| 드라이브 휴지통 | `GET·DELETE /drive/trash`, `POST /drive/items/{id}/restore`. 삭제한 항목은 30일 뒤 지운다. 내가 삭제한 항목과 내가 관리하는 공유 폴더의 항목이 보인다. 공유 폴더 항목은 `access`가 `manage`일 때만 비우기로 지워진다. |
| 공유 폴더 | `GET·POST /drive/shares`, `PUT /drive/shares/{id}`(`If-Match`)에 `everyone`·`team`·`member` 대상과 `edit`·`view` 권한을 보낸다. `POST /drive/items/{id}/share`(`If-Match`)는 내 드라이브의 폴더를 안에 든 항목과 함께 공유 폴더로 옮긴다. 대상은 한 곳 이상이어야 하고, 이미 공유 폴더에 있는 폴더는 403이다. 만든 사람 대신 관리하는 사람이 자신의 편집 권한을 빼면 422 `DRIVE_SHARE_SELF`다. |
| 공유 대상이 바뀌는 이동 | 화면에서 확인한 `shareEtag`를 함께 보낸다. 그사이 대상이 바뀌면 409 `DRIVE_SHARE_CHANGED`로 옮기지 않는다. |

서버가 동시에 메모리에 담는 파일 양은 다음과 같다. 진행 중인 파일이 없으면 한도보다 큰 파일도 하나는 받는다.

| 구분 | 전체 | 한 회사 | 한 사람 |
| --- | --- | --- | --- |
| 올리기 | 40MB | 30MB | 10MB |
| 내려받기 | 50MB | 40MB | 20MB |

- 자리가 없으면 30초까지 기다렸다가 503 `UPLOAD_BUSY`나 `DOWNLOAD_BUSY`를 보낸다. 올리기는 로그인을 확인한 뒤에 자리를 준다.
- 30초에 80KB/s 기준 시간을 더한 것보다 오래 걸리면 전송을 끊는다.
- 검사기를 쓸 수 없으면 503 `SCAN_UNAVAILABLE`이다. 내려받을 때 저장된 내용이 다르면 503 `CORRUPT_OBJECT`, 다시 검사해 위험하면 409 `FILE_BLOCKED`다.

**발송 전 첨부**

- 메시지를 쓰는 중에는 `parentType=messageDraft`와 방 ID, `clientMessageId`를 사용한다. 검사 결과는 전송자에게만 제공한다. 거부된 파일을 교체해도 미전송 본문은 유지한다.
- 메시지를 보낼 때 `attachmentIds`의 소속·방·발신자·`clientMessageId`와 검사 통과 여부를 다시 확인하고, 메시지 저장과 첨부 연결을 함께 확정한다. 이미 다른 메시지에 연결된 첨부는 거부한다.
- 메시지 하나에 5개까지 붙이며 넘으면 409 `FILE_LIMIT`이다. 보내지 않은 파일은 하루 뒤 만료된다.

### 대화에서 업무 만들기

[대화의 메시지에서 업무 내용과 공유할 팀을 확인](../design/mingle-v1/index.html#from-chat)한 뒤 `POST /teams/team-7/tasks`로 보낸다. 원문 참조와 공개 확인 팀은 함께 생략하거나 함께 보낸다. 원문 읽기와 팀 쓰기 중 하나라도 불가능하면 업무와 알림이 생기지 않는다.

```json
{"title":"안내문 검토","assigneeId":"member-5","dueOn":"2027-01-08","sourceMessageId":"message-2","confirmedTeamId":"team-7"}
```

201 응답의 `ETag`는 `"v1"`이고 작성자는 서버가 결정한다.

```json
{"id":"task-8","teamId":"team-7","createdBy":"member-4","title":"안내문 검토","status":"todo","rank":"00000000000000000001","assigneeId":"member-5","dueOn":"2027-01-08","sourceMessageId":"message-2","version":1,"etag":"\"v1\""}
```

- 대화에 참여하지 않은 팀원에게는 `sourceMessageId`를 제외하고 원문 링크를 숨긴다.
- `GET /tasks/{id}/source`는 현재 팀과 대화방 양쪽 권한을 확인한다. 원문 미연결·삭제·권한 회수는 같은 404를 반환하며 방 이름도 숨긴다.

### 인사 기록과 계약 버전

- [첫 인사 등록](../design/mingle-v1/index.html#register)은 기존 회사 소속으로 한 번만 허용한다. 발령 변경에는 적용일·사유를 남긴다. 팀 접근과 계정 상태는 관리자 경로에서 별도로 처리한다.
- 적용일이 회사 시간대의 오늘보다 뒤면 422 `FUTURE_EFFECTIVE_DATE`로 거절한다. 입사 전인 사람은 적용일이 입사일이면 받는다.
- 계약 버전을 등록해 받은 `versionId`를 첨부의 `parentId`로, `contractVersion`을 `parentType`으로 보낸다. 거부된 파일은 사유 코드만 제공하고 다시 올리면 새 파일 ID를 준다. 새 버전의 검사에 실패해도 기존 유효본을 유지한다.
- 계약 열람·다운로드·교체를 감사한다. 관리자나 다른 범위의 인사 담당자는 계약을 열 수 없다. 인사 권한 회수 시 열린 화면과 미리보기도 지운다.

## 관리자와 정책

### 계정과 조직

| 경로 | 동작과 검증 |
| --- | --- |
| `GET /admin/overview` | 사용 중인 인원, 팀, 첫 로그인 대기 인원, 테마, 정책 버전, 기본 도메인과 보유 도메인 확인 상태를 반환한다. |
| `POST /admin/accounts` | 아이디·이름·개인 이메일·팀·역할을 회사 도메인에 묶어 발급한다. 한 번에 최대 40명을 함께 저장하며 두 명 이상이면 구성원만 허용한다. |
| `POST /admin/members/{id}/temporary-password` | 구성원 버전과 관리자 비밀번호를 확인하고 설정 링크를 다시 보내거나 임시 비밀번호를 재발급한다. 관리·기능 담당자에게는 최고관리자만 재발급할 수 있다. |
| `POST /admin/members/{id}/transfer` | 최고관리자의 비밀번호와 후임 버전을 확인하고 첫 로그인을 마친 다른 활성 관리자에게 권한을 이관한다. 양쪽 세션을 종료한다. |
| `POST /admin/domain`, `POST /admin/domain/verify` | 최고관리자가 회사의 보유 도메인 확인 값을 발급받고 DNS TXT 등록을 검증한다. 성공하면 신규 발급부터 해당 도메인을 쓴다. |
| `GET·POST /admin/teams`, `PATCH /admin/teams/{id}` | 상위 조직의 회사 일치와 순환을 검사한다. 같은 상위 조직에 같은 이름이 있으면 409 `TEAM_EXISTS`다. |
| `PUT /admin/teams/order` | 같은 상위 조직 안의 순서를 한 번에 저장한다. 변경 이력에는 조직 변경 한 건을 남긴다. |
| `GET /admin/members`, `GET·PATCH /admin/members/{id}` | 역할·팀·상태를 관리한다. 관리자는 자신이나 다른 관리자·기능 담당자의 역할을 바꿀 수 없다. 최고관리자의 본인 소속·기능 담당 범위 설정은 허용한다. `departed`와 `handoverId`로 퇴사와 미완료 업무 인계를 함께 처리한다. |
| `GET·PATCH /admin/settings` | 테마는 lilac, forest, ocean, terracotta 중 하나다. 회사 이름(`name`)은 최고관리자만 바꾸며 다른 관리자는 403 `OWNER_REQUIRED`다. |

`personalEmail`은 이메일 링크 기능의 상태에 따라 다르게 처리한다.

| 이메일 링크 | 발급할 때 |
| --- | --- |
| 켬 | 필수이며 없으면 422다. 발송을 예약하고 마스킹된 개인 이메일과 기한을 반환한다. |
| 끔 | 선택이며 받은 주소는 저장만 한다. 최초 응답에서만 임시 비밀번호를 제공한다. 링크 요청·검사·완료와 복구 이메일 API는 404다. |

### 정책과 양식

| 경로 | 동작과 검증 |
| --- | --- |
| `GET·PUT /admin/policies/work` | 고정 출퇴근, 시차·유연, 교대·야간 중 하나를 설정한다. 서버는 `enabledModes`에 여러 형태를 받고 웹은 첫 번째 형태로 출근한다. `enabledLocations`는 `office`로 발행한다. |
| `GET·PUT /admin/policies/leave` | 하루·반차·반반차·시간 단위와 휴가 종류를 팀 또는 회사 전체에 정한다. 근무 예정 분에서 휴게를 제외해 계산하고, 반올림 기준이 없으면 나누어떨어지지 않는 신청은 거부한다. |
| `GET·PUT /admin/policies/approval` | 순차·병렬·대결 및 위임·참조 및 열람·금액별 결재선의 허용 범위를 정한다. 금액은 원 단위, 구간은 하한 포함·상한 제외다. 빈 구간과 중첩을 막는다. |
| `GET·PUT /admin/attendance-network` | [출퇴근 제한](../design/mingle-v1/index.html#attendance-check)의 켜짐과 허용 IP 목록 전체를 바꾼다. `If-Match`가 필요하다. IP는 범위의 첫 주소로 맞추고 사내망·과도한 범위·중복 IP는 422다. `currentAddress`는 관리자 본인의 접속 IP다. |
| `GET /admin/holidays?year=` | [휴일](../design/mingle-v1/index.html#holidays) 탭의 한 해 목록. 공휴일은 `off`로 쉬는지 나타내고 회사 휴무일은 기간마다 한 줄이다. `years`는 볼 수 있는 첫 해와 마지막 해이며 벗어나면 422다. |
| `PUT /admin/holidays/{date}` | 공휴일 하루를 쉬는 날(`off: true`)이나 근무하는 날로 정한다. `If-Match`가 없고 같은 값은 이력을 남기지 않는다. 공휴일이 아닌 날짜는 404다. |
| `POST /admin/closures`, `PUT·DELETE /admin/closures/{id}` | 회사 휴무일. `endsOn`은 마지막 쉬는 날이다. 수정과 삭제에는 `If-Match`가 필요하다. 시작 연도가 `years`를 벗어나면 422 `CLOSURE_YEAR`다. |
| `GET·POST /admin/approval-forms`, `PUT /admin/approval-forms/{id}` | 목록에 양식 담당자(`owner`)를 함께 담는다. 생성·수정은 담당자만 할 수 있고 다른 관리자는 403 `FORM_OWNER_REQUIRED`다. `leadRoute`는 조직장 자동 지정이며 수정 요청에서 빼면 저장된 값을 유지한다. |
| `PUT /admin/approval-form-owner` | 최고관리자가 양식 담당자를 바꾼다. 같은 회사의 활성 관리자가 아니면 409 `FORM_OWNER_UNAVAILABLE`이다. |

### 발행 전 검토와 충돌

1. [근무](../design/mingle-v1/index.html#rules)·[휴가](../design/mingle-v1/index.html#leave-policy)·[결재](../design/mingle-v1/index.html#approval-policy)별 GET으로 최신 발행 기준을 읽는다. 미설정이면 버전 0, 초기 ETag, `rules: null`이다. [OpenAPI 예시](openapi.yaml)의 값은 가상값이며 회사의 기본값으로 채우지 않는다.
2. [검토 화면](../design/mingle-v1/index.html#publish)에서 변경 전후와 적용 대상·시작일·사유를 비교한다. 변경이 없거나 취소하면 요청하지 않는다. 바뀐 내용 없이 발행하면 409 `NO_CHANGES`다.
3. 한 종류는 해당 PUT과 `If-Match`로, 여러 종류는 `POST /admin/policies/publish` 한 건에 각 종류의 `expectedTag`와 `policy`를 담아 보낸다. 제출하지 않은 종류는 바뀌지 않는다.
4. 서버는 각 기준 버전을 다시 확인한다. 버전 충돌은 412, 잘못된 규칙은 422다. 적용일이 지난 날짜면 409 `POLICY_DATE_PAST`, 겸직자에게 같은 종류의 조직별 정책이 둘 이상 걸리면 409 `POLICY_CONFLICT`다. 하나라도 실패하면 새 버전과 이력을 모두 남기지 않는다. 최신 기준과 보존한 입력을 비교해 사용자가 확인한 값만 새 키로 보낸다.
5. 성공하면 한 발행 ID에 종류별 버전과 변경 이력을 함께 남긴다. 적용일은 회사 시간대 기준이다.

**적용 대상**

- 근무·휴가의 `targetTeamIds`가 비면 회사 기본값이다. 특정 팀은 `teamId`로 조회하고, 팀 예외가 없으면 회사 기본 버전이 기준이다. 결재 정책은 회사 공통이다.
- 여러 팀은 같은 기준의 ETag를 공유할 때만 한 번에 선택한다. 겸임자에게 같은 종류의 팀 예외 둘이 겹치면 발행과 팀 배정을 차단하며, 예정한 적용일도 확인한다.
- 직원은 `GET /me/policies`에서 본인에게 허용된 선택지만 읽는다. 효력이 있는 설정이 없으면 해당 종류는 null이며 관리자 설정을 안내한다. 다른 팀의 설정, 전체 금액 구간과 결재자 목록은 넘기지 않는다.

### 관리자에게 보이는 변경 이력

`GET /admin/change-history`는 [회사 변경 이력](../design/mingle-v1/index.html#changes)을 읽는 관리자 전용 경로다. `category`, `from`, `to`로 범위를 좁힌다. **확정된 변경**만 시각과 ID 내림차순으로 반환한다.

| 구분 | 내용 |
| --- | --- |
| 조직과 계정 | 조직, 계정 발급과 소속 상태, 역할, 직책·직급 목록, 주소록 그룹, 관리자의 구성원 사진 삭제 |
| 회사 설정 | 회사 이름, 로고, 테마, 시간대, 출퇴근 제한, 휴일, 회사 행사 |
| 정책 | 근무·휴가·결재 정책. 종류별 한 건이고 같은 `releaseId`로 묶는다. 예약 발행은 처리 시각과 효력일을 구별한다. |
| 공개하는 값 | 변경 분류·행위·처리자·시각과 해당하는 버전·효력일. 출퇴근 제한과 휴일만 `detail`에 변경 전후 값을 담는다. |
| 제외하는 값 | 그 밖의 변경 전후 값, 대상자 식별자, 이메일, 자유 입력 사유, 메시지·결재·계약 원문, 운영자 로그인 정보, 미리보기·취소·실패·열람 |

처리자는 업무용 표시명과 회사 내 식별자로, 운영자는 ‘플랫폼 운영자’로만 표시한다. 인사 권한만 있거나 관리 역할을 잃은 계정은 이전 커서로도 접근할 수 없다.

## 근무와 휴가

### 출퇴근

- 출근 때 근무 정책을 고정한다. `location`은 `office`만 받고 다른 값은 422 `INVALID_SHIFT`다. 정책의 `enabledLocations`에 `office`가 없어도 출근할 수 있다.
- 유연근무의 출근 허용 구간은 양 끝을 포함하며 벗어나면 422 `FLEX_WINDOW`다. 구간의 끝에 걸친 승인된 휴가가 있으면 그 휴가가 끝난 뒤의 출근은 받는다. 이어진 휴게는 휴가에 포함하고, 자정을 넘긴 야간 출근은 전날 근무일의 휴가로 판단한다.
- `GET /me/shifts/current`는 진행 중인 근무와 최근 종료 기록을 반환한다. 예정 시각은 `activeHours`로 주고 화면에서 다시 계산하지 않는다.
- 응답을 받지 못하면 `GET /me/shifts/current`로 확인하고 필요하면 ID로 조회한다. 미확정 명령만 기존 키로 재시도한다.

**퇴근 자동 기록**

- 고정 출퇴근의 `autoClockOut`이 켜진 정책으로 출근하면 근무에 `autoEndsAt`을 정하고 그 시각에 서버가 퇴근을 한 번만 기록한다. `effectiveEndedAt`이 `autoEndsAt`과 같으면 자동으로 기록한 퇴근이다.
- 이런 근무의 `POST /me/shifts/{id}/end`는 409 `SHIFT_CLOSED`다. 하루 휴가인 날이나 종료 시각이 지난 뒤의 출근은 409 `WORKDAY_OVER`다.
- `GET /me/shifts/current`의 `auto`는 자동 기록 회사에만 있고 `closed`가 출근할 수 없는 이유다.

**출퇴근 제한**

- [출퇴근 제한](../design/mingle-v1/index.html#attendance-check)이 켜져 있으면 출근, 퇴근(`POST /me/shifts/{id}/end`), 승인 대기 요청의 퇴근(`POST /me/shift-corrections/{id}/end`)에서 접속 IP를 검사한다. 허용 IP가 아니면 셋 다 422 `OUTSIDE_OFFICE`다.
- IP는 서버가 정한 접속원만 쓰고 본문이나 클라이언트가 보낸 헤더는 믿지 않는다. 허용 IP는 직원 응답에 넣지 않는다. 정정 요청과 승인은 검사하지 않는다.
- 출근이 막히면 당일 첫 막힌 시각을 남기고 `GET /me/shifts/current`의 `blockedAt`으로 준다. 퇴근이 막히면 아무것도 바꾸지 않고 근무와 요청을 열린 채로 둔다.
- 거절은 명령 키에 남지 않아 허용 IP에서 같은 키로 다시 보내면 처리한다. 이미 저장된 퇴근은 어디서 다시 보내도 같은 결과를 반환한다.

### 휴가 신청과 날짜 변경

- [신청](../design/mingle-v1/index.html#request) 전 예상 차감량을 확인하고 결재 요청 시 계산 기준을 고정한다. 미리보기 이후 조건이 달라지면 409로 재확인한다.
- 신청하면 연결된 결재 초안도 만든다. 반환한 `approvalId`로 원문과 ETag를 읽은 뒤 결재를 요청한다.
- 결재를 요청하지 못한 초안의 `approvalId`를 `draft`로 보내면 새로 만들지 않고 그 초안의 내용을 바꾼다. `attachmentIds`에 없는 파일은 뺀다.
- 증빙이 필수인 종류는 파일 없이 결재를 요청하면 422 `REQUIRED_MISSING`이다. 휴가 한 건은 최대 3년(1,098일)이다.
- 휴가 및 위임은 시작 포함, 끝 제외다. 화면에서 마지막 날을 포함해 입력하면 다음 날 0시로 바꾼다.
- 휴가 사용 기간은 회계연도 또는 입사일 기준이며 경계를 넘으면 기간별로 나눈다. 휴게를 뺀 480분 근무일이면 하루·반차·반반차는 480·240·120분이다.
- 중간 승인은 잔액을 바꾸지 않는다. 최종 승인과 차감 대상 휴가의 사용 기록을 함께 확정한다. 잔액이나 기간이 충돌하면 결재 중으로 남기고 부재도 표시하지 않는다.

승인된 휴가의 날짜를 바꿀 때는 미리보기와 신청에 그 휴가의 ID를 `replacesId`로 보내고 `reason`을 채운다. 최종 승인도 같은 조건을 다시 검사한다.

| 조건 | 응답 |
| --- | --- |
| 본인 휴가가 아님 | 404 |
| 시작했거나 취소됨 | 409 `LEAVE_NOT_CHANGEABLE` |
| 다른 변경 요청이 결재 중 | 409 `LEAVE_CHANGE_PENDING` |
| 종류가 다르거나 기간이 같음 | 422 `INVALID_LEAVE_PERIOD` |

[휴일](../product/policies.md#휴일)은 서버가 회사별로 계산한다. `GET /company/calendar`의 `holidays`, `GET /me/policies`의 `work.daysOff`(어제부터 7일 뒤까지), 휴가의 `workdays`와 차감이 같은 목록을 쓴다. 야간 근무는 시작한 날짜로 판단한다. 휴일을 바꾸면 회사 안에 `calendar.changed`를 보낸다.

### 인사 담당자의 휴가 부여·이월·정정

- [잔액 조정](../design/mingle-v1/index.html#ledger)은 허용 기능에 `leave`가 있는 인사 담당자가 담당 범위 안에서 처리한다. 조회·변경 때마다 현재 회사, 역할, 담당 범위를 확인하고 본인의 잔액 변경은 거부한다.
- `GET /hr/records/{memberId}/leave-balances`로 기간별 잔액과 ETag를, `GET /hr/records/{memberId}/leave-entries`로 원장 변경 이력을 읽는다.
- `POST /hr/records/{memberId}/leave-entries`에는 종류·사용 기간·사유와 도착 기간 잔액의 `If-Match`가 필요하다. 부여는 양수, 정정은 0이 아닌 부호 있는 분이다. 승인 사용 내역은 덮어쓰지 않는다.
- 이월은 앞 기간의 `sourceETag`까지 확인하고 서버가 이월량을 계산한다. 앞 기간 잔액이 720분이고 상한이 480분이면 480분을 이전 기간에서 빼고 다음 기간에 더한다. 한쪽이 실패하면 양쪽 모두 되돌린다.
- 같은 구성원·종류·출발 및 도착 기간의 이월은 한 번뿐이다. 남은 분의 처리와 이월 기한은 회사가 정한다.

### 근태 정정 요청과 처리

| 사용자 | 경로 | 검증 |
| --- | --- | --- |
| [신청자](../design/mingle-v1/index.html#correct-request) | `GET /me/shift-corrections`, `POST /me/shifts/{id}/correction-requests` | 본인 근무의 ETag와 변경 시각·사유가 필요하다. 근무 중이면 `requestedEnd`를 생략할 수 있고, 퇴근 기록이 있거나 누락한 근무에서 생략하면 422 `INVALID_SHIFT`다. 같은 근무에 미처리 요청은 한 건만 둔다. |
| [출근이 막힌 신청자](../design/mingle-v1/index.html#attendance-waiting) | `POST /me/shift-corrections`, `POST /me/shift-corrections/{id}/end` | 막힌 기록이 없으면 409 `NO_BLOCKED_SHIFT`다. 막힌 날의 현재 이전 시각만 받는다. 퇴근 시각이 없는 요청이 있으면 새 출근은 409 `SHIFT_REQUESTED`다. 지금 화면은 이 요청을 새로 보내지 않고 이미 보낸 요청만 이어 간다. |
| [인사 담당자](../design/mingle-v1/index.html#correction) | `GET /hr/shift-corrections`, `POST /hr/shift-corrections/{id}/decisions` | 본인 처리를 막고 담당 범위, 요청 ETag와 기준 근무 버전, 시간 순서·겹침을 다시 검사한다. 근무 버전이 바뀌었으면 409 `SHIFT_CHANGED`다. |
| [연장근무 신청자](../design/mingle-v1/index.html#overtime-request) | `POST /me/shifts/{id}/overtime-requests` | 본인 근무의 ETag, 분 단위 시작·종료와 사유가 필요하다. 신청 범위는 근무 응답의 `overtimeOffer`이며 벗어나면 422 `OUTSIDE_OVERTIME`이다. 신청할 수 없는 근무이거나 처리되지 않은 요청이 있으면 409 `CONFLICT`다. |
| [시각을 적는 연장근무 신청자](../design/mingle-v1/index.html#overtime-day) | `POST /me/overtime-requests` | 퇴근을 자동으로 기록하는 회사에서 날짜, 시작, 종료, 사유를 받는다. 근무 기록이 없는 날은 승인할 때 근무를 만든다. 거절 코드는 아래에 있다. |
| [출근을 누락한 신청자](../design/mingle-v1/index.html#correct-missed) | `GET /me/shift-days`, `POST /me/shift-days/{id}/correction-requests` | 본인의 출근 누락일만 나온다. 휴일이나 승인된 휴가가 생기면 목록에서 빠지고 요청은 404다. 출근과 퇴근 시각이 모두 필요하다. |
| [승인자](../design/mingle-v1/index.html#shift-review) | `GET /me/shift-reviews/{id}`, `POST /me/shift-reviews/{id}/decisions` | 승인 차례이거나 담당 범위의 인사 담당자가 아니면 조회는 404, 처리는 403이다. 승인 순서는 [근태 정책](../product/policies.md#7-근태)을 따르고 처리할 때 다시 계산한다. `managed`가 false면 인사 관리 목록에 없는 요청이다. |
| [누락을 처리하는 인사 담당자](../design/mingle-v1/index.html#shift-gaps) | `GET /me/shift-gaps`, `POST /me/shift-gaps/reminders`, `POST /me/shift-gaps/{id}/resolution` | 회사 시간대의 지난주 월~일만 다룬다. 근태 정정 권한과 담당 범위를 확인하고 본인은 제외한다. 알림은 한 사람에게 하루 한 번이다. 처리에는 `If-Match`와 사유가 필요하다. |

`POST /me/overtime-requests`는 아직 오지 않은 시각이면 422 `INVALID_SHIFT`, 근무표 안의 시간이면 422 `OUTSIDE_OVERTIME`, 근무 기록과 겹치면 409 `SHIFT_OVERLAP`, 그날 처리되지 않은 요청이 있으면 409 `CONFLICT`다.

- 승인하면 정정 이력을 별도로 추가하고 근무 버전을 높인다. 최초 출퇴근은 보존한다. 반려하면 사유를 남기고 표시값은 유지한다. 열람과 결정의 실제 처리자를 기록한다.
- 막힌 출근은 막힌 당시의 근무 정책과 요청한 시각으로 근무를 만들고 요청에 연결한다. 처리 전 퇴근 시각은 허용 IP에서만 요청에 담는다.
- 원본이 바뀌면 이전 요청을 적용하지 않는다. 출근 시각만 요청한 뒤 본인이 퇴근한 것은 예외로, 승인하면 기록된 퇴근 시각을 보존한다.
- 홈의 `shiftReviews`와 `shiftGaps`, 정정 창의 `reviewer`도 같은 승인 순서를 쓴다.
- 연장근무는 같은 요청 목록과 결정 API를 쓰고 `overtime: true`로 구분한다. 승인해도 기존 근무의 버전, 출퇴근 시각과 정정 이력은 바뀌지 않는다.
- 본인 근무 응답의 `leftEarly`·`leave`·`overtime`·`overtimeOffer`는 저장하지 않고 근무 정책, 휴일, 승인된 휴가와 요청으로 조회할 때마다 계산한다.

## 결재 검토와 판단

- `POST /approvals/{id}/route-preview`에 문서 ETag와 제안 결재선을 보내 초안을 검토한다. 검토만으로는 결재가 요청되지 않는다. 결재 요청 시 문서·정책·결재자를 재검사하고 경로와 본문을 고정한다.
- 금액 정책은 서버가 적용한다. 경계가 100만 원이면 999,999원은 첫 구간, 1,000,000원은 다음 구간이다. 기안자 본인은 금액별 결재선에서 뺀다. 남는 사람이 없으면 미리보기가 빈 `stages`와 `source: author`를 돌려주고, 결재 요청에 기안자가 고른 `stages`를 담는다.
- `leadRoute`를 켠 양식은 기안자의 주 소속부터 찾은 조직장 최대 두 명이 결재자가 된다. `GET /approval-forms`가 본인의 결재자를 `leadApproverIds`로 미리 알려 준다. 정할 수 없으면 빈 배열이고 요청한 `stages`를 쓴다.
- 미리보기와 결재 요청은 조직장을 다시 계산해 요청한 `stages`가 다르면 409 `ROUTE_CHANGED`로 거부한다.
- 순차 단계는 한 명이다. 병렬 합의는 서로 다른 두 명 이상이며, 한 명이라도 반려하면 종결하고 전원이 승인하면 다음 단계로 간다.
- [결재함](../design/mingle-v1/index.html#approvals)의 [참조·열람 문서](../design/mingle-v1/index.html#reference)는 읽기 전용이며 판단 수에 포함하지 않는다.
- [위임](../design/mingle-v1/index.html#delegate)은 대결 시점에 범위와 유효성을 다시 확인하고 원 결재자와 실제 판단자를 모두 기록한다. 동시에 두 사람이 처리해도 한 번만 반영한다.
- 첫 판단 전만 회수할 수 있다. 미결 지정자가 정지되면 시스템 종료 상태와 종료 사유를 기록한다. 재기안은 새 문서로 하며 이전 결재와 휴가 사용 기록을 복제하지 않는다.

## 플랫폼 운영

| 동작 | 경로와 검증 |
| --- | --- |
| 로그인 | `POST /auth/login`에서 [비밀번호와 인증 앱](#로그인-순서)을 확인한다. `POST /platform/sessions`는 기존 클라이언트 호환용이다. |
| 회사 등록 | `GET·POST /platform/tenants`. 등록하면 회사·기본 도메인·설정과 최고관리자 계정을 함께 만들고 `issued`에 최초 접속 정보를 한 번만 반환한다. 업무 정책은 회사에서 입력할 때까지 미설정이다. |
| 회사 자료 열기 | `POST /platform/tenant-sessions`에 회사 ID, 본인 비밀번호, 열람 사유를 보낸다. 회사의 별도 승인은 받지 않는다. 받은 `scopeId`를 이후 `X-Tenant-Session`으로 보내며 10분 뒤 만료된다. 회사별 DB 접근 정책을 똑같이 적용한다. |
| 자료 읽기 | `GET /platform/data/{collection}`과 하위 `GET /{id}`. 1:1 메시지, 인사 기록, 계약 버전, 비공개 결재와 첨부도 포함하고 메일과 드라이브는 없다. 파일은 `GET /platform/attachments/{id}/content`로 연다. |
| [자료 정정](../design/mingle-v1/index.html#data-edit) | `PATCH /platform/data/{collection}/{id}`는 인사 기록, 계약, 업무, 팀 일정, 팀, 구성원만 바꾸며 운영자 본인과 사유를 남긴다. 타인 명의의 발신·출근·결재·서명과 감사 변경은 제공하지 않는다. |
| 자료 닫기 | `DELETE /platform/tenant-sessions/current`로 회사 원문·전체 감사·첨부 접근을 즉시 폐기한다. 이전 선택으로 새 회사 자료를 받거나 이전 선택을 다시 열 수 없다. |
| [회사 정지와 재개](../design/mingle-v1/index.html#status) | `PATCH /platform/tenants/{id}`. 해당 회사 세션·소켓을 회수하고 대기 작업을 보류한다. 정지 중에는 재개만 허용하며, 재개해도 만료된 세션은 복구하지 않는다. |
| 회사 설정과 복구 | 활성 회사의 이름·시간대·테마는 `PATCH /platform/tenants/{id}/settings`로 바꾼다. `POST /platform/tenants/{id}/recover`는 현재 최고관리자의 임시 비밀번호를 재발급한다. 회사 등록과 복구의 응답에는 최고관리자의 이름과 아이디만 담고 소속 조직은 넣지 않는다. |
| 회사 전체 감사 | 회사 선택 중에 `GET /platform/data/audit`로 읽는다. |
| [운영 기록](../design/mingle-v1/index.html#events) | `GET /platform/audit?from=…&to=…`로 본인이 한 처리를 최신순으로 받는다. 기간은 Asia/Seoul 날짜로 센다. `scopeId`는 호환용으로 받기만 한다. |

- 정지·재개, 설정, 복구 요청은 `reason`과 `password`를 함께 보내며 회사 자료를 먼저 열지 않는다. `password`가 없는 요청은 그 회사의 유효한 `X-Tenant-Session`이 있을 때만 받는다.
- 감사에는 열람·정정·다운로드·거부 사실의 실제 주체, 회사, 선택 ID, 사유, 대상, 시각, 요청 ID와 결과를 남긴다. 기록할 수 없으면 자료를 반환하거나 변경하지 않는다.
- 운영 기록에는 로그인, 회사 등록·수정·정지·재개·복구, 회사 자료 열람·변경과 거부된 시도를 사유와 함께 담는다. 열람은 자료의 종류 이름만 담고 원문과 대상 이름은 복사하지 않는다.

## 공통 응답과 동시성

**목록**　`items`와 `nextCursor`를 반환한다. 마지막 페이지의 커서는 null이다. 커서는 주체·회사·권한 버전·필터·정렬에 묶고 권한 필터를 적용한 뒤 페이지를 계산한다.

**명령 키**

- `Idempotency-Key`는 주체·회사·메서드·경로에 묶는다. 현재 권한을 다시 검사한 뒤 같은 입력이면 이미 처리된 결과를 반환하고 다른 입력이면 409 `KEY_CONFLICT`다.
- 최초 성공 결과 참조와 요청 지문을 같은 트랜잭션에 기록한다. 암호나 토큰 원문은 기록하지 않는다.
- 로그인의 202 응답, 세션 교체 결과와 일회용 비밀은 재생하지 않는다. 이미 쓴 일회용 결과를 다시 요청하면 409 `ALREADY_USED`다. 세션이나 티켓이 만료되면 새로 인증한다.

**버전 확인**

- 단건의 응답 헤더 `ETag` 또는 목록 항목의 `etag`를 편집 요청의 `If-Match`에 넣는다. 결재 판단은 문서, 퇴근은 근무, 정책 발행은 해당 정책이 기준이다.
- 성공한 재전송을 먼저 확인한 뒤 새 명령만 버전을 검사한다. 병렬 판단 중에도 412라면 문서를 다시 읽고 미처리 단계인지 확인한 뒤 새 명령으로 판단한다.
- 메시지 본문 수정은 발신자의 마지막 저장을 반영하므로 `If-Match`를 사용하지 않는다. 읽음은 최대 순번만 유지한다.

**마지막 수정자**

- 업무·팀 일정·회사 일정의 `updatedBy`와 `updatedAt`은 마지막으로 수정한 사람과 그 시각이다. 만든 뒤 수정한 적이 없거나 기록이 없으면 생략한다. 같은 상태 안에서 업무 순서만 옮긴 것은 수정으로 치지 않는다.
- 구성원은 회사 내 식별자와 현재 표시명을, 운영자는 ‘플랫폼 운영자’만 제공한다. 원문을 볼 수 없는 사람과 실시간 이벤트에는 보내지 않는다.

**오류**　`{"code":"VERSION_CONFLICT","requestId":"request-7"}`처럼 보낸다. 필드 오류는 허용한 필드명·코드만 추가한다.

| 상태 | 뜻 |
| --- | --- |
| 400 | 형식 오류 |
| 401 | 재인증 필요 |
| 403 | 기능 거부 |
| 404 | 없거나 읽을 수 없는 항목 |
| 409 | 현재 상태 충돌 |
| 412 | 버전 충돌 |
| 413, 415 | 파일 크기, 형식 |
| 422 | 입력·정책 오류 |
| 428 | `If-Match` 누락 |
| 429, 503 | `Retry-After`(각각 900초, 2초) 이후 같은 키로 다시 요청 |

## 실시간 이벤트와 복구

`POST /realtime/tickets`로 60초 동안 유효한 일회용 티켓을 받은 뒤 `WSS /v1/realtime`의 첫 프레임에서 `{"type":"authenticate","ticket":"sample-ticket"}`을 보낸다. URL에 티켓을 넣지 않는다. 준비가 끝나면 `{"type":"ready"}`를 돌려준다.

클라이언트는 구독을 요청하지 않는다. 서버가 이벤트마다 받을 사람을 정하고 매 전송 직전 세션과 권한을 확인한다.

```json
{"eventId":"event-45","type":"task.changed","resourceId":"task-8","version":2}
```

| 이벤트 | 다시 읽을 대상 |
| --- | --- |
| `room.changed` | 방 목록. 열린 방의 마지막 순번과 이력 버전이 같은 폭으로 증가했을 때만 새 글을 이어 읽고, 삭제·첨부 변경이나 재접속 시 열린 범위를 다시 조회한다. 읽음 갱신은 해당 구성원의 연결에만 `readSeq`를 보낸다. |
| `task.changed` | 해당 업무와 활성 보드·달력 |
| `calendar.changed` | 활성 달력. 팀 일정은 일정 ID, 팀 부재는 팀 ID, 회사 일정·휴일·부재는 고정 식별자 `schedule`을 보낸다. |
| `approval.changed`, `leave.changed` | 허용된 결재함·문서 또는 본인의 신청·잔액. 팀에는 휴가 이벤트를 보내지 않는다. |
| `settings.changed` | 본인에게 적용되는 정책. 정책을 발행하면 적용 대상 구성원에게 보낸다. |
| `permissions.changed` | 관리 화면의 구성원. 구성원이 첫 로그인을 마치면 관리자에게만 보낸다. |
| `organization.changed` | 조직도, 일정과 드라이브. 조직 생성·수정 후 같은 회사의 활성 연결에 고정 식별자 `directory`만 전달한다. 현재 공개 대상에서 빠진 일정 상세는 닫는다. |
| `groups.changed` | 주소록 그룹 목록 |
| `presence.changed` | 주소록. 상태·사진·연락처 변경, 출퇴근, 휴가 승인·취소 시 같은 회사 활성 구성원에게 구성원 ID만 보낸다. 웹은 상태가 보이는 화면에서 1초, 다른 화면에서 30초 동안 모은 뒤 바뀐 구성원만 읽는다. 다섯 명이 넘게 바뀌었으면 주소록 전체를 읽고, 상태가 보이는 화면을 열면 바로 읽는다. |
| `mail.changed` | 본인의 메일함과 건수. 해당 구성원의 연결에만 고정 식별자 `mailbox`를 보내며 메일 ID·제목·상대는 담지 않는다. |
| `drive.changed` | 드라이브를 연 화면. 공유 폴더의 대상이나 권한이 바뀌거나, 공유 폴더에 있던 것을 삭제하거나 밖으로 옮기면 같은 회사의 활성 연결에 고정 식별자 `drive`만 보낸다. 폴더와 대상은 담지 않으며, 열어 둔 화면이 현재 권한으로 다시 읽는다. |
| `push.ready` | Windows 앱의 [푸시 내용](#알림과-기기) |

- 직접 고른 상태의 유지 시간이 끝날 때는 이벤트가 없다. 본인 화면은 만료 시각에, 동료 화면은 1분마다 다시 읽는다.
- 세션이 폐기되면 서버가 닫기 코드 1008과 사유 `session.revoked`로 연결을 끊는다. 관리자가 그 구성원의 정보, 역할이나 소속을 바꾸거나, 임시 비밀번호를 재발급하거나, 최고관리자를 이관한 것이 이유면 사유는 `member.changed`다. 클라이언트는 재시도를 중단한다. 통지가 유실돼도 서버가 다음 요청을 차단한다.
- 권한 버전만 바뀌면 사유 없이 끊는다. 클라이언트는 다시 연결해 현재 권한으로 읽는다. 접근 회수 시 기존 데이터를 먼저 지운다.
- 같은 이벤트 ID와 대상별 이전 버전은 버린다. 연결을 복구하면 새 티켓과 권한을 확인하고 현재 화면을 다시 읽는다. 조회 중 받은 변경은 다시 조회해 ID로 합친다.
- 확정되지 않은 메시지만 기존 `clientMessageId`로 재시도한다. 다른 계정으로 로그인한 뒤 이전 대기열을 자동 전송하지 않는다.

## 알림과 기기

- 알림 목록은 30건씩 서명 커서로 이어 받고 `kind`와 `unread=true`로 거른다. 제목과 사람은 돌려줄 행만 읽는다. `unreadCount`는 조건과 관계없이 전체, `kindUnreadCount`는 고른 종류의 안 읽은 수다.
- `GET /notifications`는 기기의 푸시 선택과 관계없이 권한이 있는 모든 종류의 목록과 전체 안 읽은 수를 반환한다. 근태 정정 알림의 종류는 `correction`이다.
- `PUT /notifications/{id}/read`는 한 건, `PUT /notifications/read`는 선택한 종류 전체를 읽음으로 바꾼다. 작성과 결재, 대화 읽음에 영향을 주지 않는다.
- `GET·PUT /notifications/devices/{id}`는 설치별 무작위 ID와 현재 소속으로 이 기기의 푸시 종류, 미리보기, 알림음, 방해 금지를 조회하고 한 번에 저장한다. 응답의 `phone`은 서버에 Firebase가 설정됐는지 알린다.
- `pushTypes`는 중복 없는 종류 목록이며 빈 배열은 모든 종류의 푸시를 끈다. 꺼진 상태에서는 구독을 해제하되 선택값은 보존한다.
- `GET /notifications/push/{id}`는 표시 직전에 전송 대상과 원문을 다시 확인한다. 읽었거나 권한이 사라졌으면 내용을 제공하지 않는다. 전송 실패는 업무 명령의 성공 여부를 바꾸지 않는다.

| 기기 | 구독 값 | 내용을 받는 방법 |
| --- | --- | --- |
| 브라우저 | `endpoint`·`p256dh`·`auth` | 푸시로 받은 전송 식별자로 `GET /notifications/push/{id}`를 조회한다. |
| Windows 앱 | `platform: windows` | 실시간 이벤트 `push.ready`로 받은 전송 식별자로 같은 경로를 조회한다. |
| 휴대폰 앱 | `platform`·`token`·`key` | [암호화한 문구](access.md#기기-푸시)를 푸시로 받는다. |

구독 주소, 토큰과 키는 입력 전용이다.

## 조직 변경과 일정 재조회

- 주소록 그룹에서 방을 만들 때는 `sourceGroup`에 그룹 ID와 확인한 버전을 싣는다. 버전 또는 참여 가능 여부가 달라졌다면 최신 명단으로 확인한다.
- 상태의 `keep=unchanged`는 메시지를 바꾸면서 기존 기한을 유지한다.
- 회사 일정과 부재의 `calendar.changed`에는 일정 식별자, 대상 조직, 휴가와 참석자 정보를 담지 않는다. 열람권이 사라진 사람도 이전 내용을 제거할 수 있도록 열린 월을 현재 권한으로 다시 조회한다.
