# 데스크톱 API 계약 초안

[처리 순서](sequences.md) · [데이터 모델](domain-model.md) · [권한과 검증](access.md)

## 공통 규칙

- 기본 경로는 `/v1`이다. HTTPS와 JSON을 사용하고, 파일 본문만 스트림으로 전송한다. 인증된 세션 하나가 활성 소속 하나를 가리킨다. 요청으로 보낸 회사·작성자·역할 값은 권한 판단에 사용하지 않는다.
- 목록은 `items, nextCursor`를 반환한다. 커서는 테넌트·구성원·필터·정렬 기준에 묶어 검증하고 권한을 적용한 결과에서만 건수를 계산한다. 기간 조회는 시작 포함, 종료 제외다.
- 변경 요청에 `Idempotency-Key`를 보낸다. 테넌트·소속·메서드·경로·키를 묶어 요청 해시와 처리 결과 참조를 업무 데이터와 함께 기록한다. 현재 권한을 검사한 뒤 같은 키와 내용이면 기존 결과를 반환한다. 다른 내용이면 409다. 메시지와 휴가 차감에는 별도 영구 중복 제약도 둔다.
- 기존 자원 수정과 결재 판단은 [If-Match](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1)에 조회한 강한 ETag를 넣는다. 생성·단건 조회 응답에 ETag를 제공하고, 캘린더·근태 등 목록의 편집 가능한 항목에는 개별 자원에 해당하는 `etag`를 담는다. 성공한 명령의 재전송을 먼저 확인하고 새 요청에만 버전을 비교한다. 생성 성공은 201, 조회와 변경 성공은 200을 쓴다.

## 주요 요청

| 화면 | 경로 | 핵심 계약 |
| --- | --- | --- |
| 접속 | `GET /me` · `POST /realtime/tickets` | 현재 소속·허용 메뉴·테마 반환, 별도 1회용 연결 티켓 발급 |
| 구성원 | `GET /teams` · `GET /members?q=…` | 조직 트리와 공개 프로필 조회 |
| 대화 | `GET /rooms` · `POST /rooms` | 참여 중인 방과 안 읽은 수. 동일한 두 사람의 1:1 방은 기존 방 반환 |
| 메시지 | `GET /rooms/{id}/messages?afterSeq=…` · `POST /rooms/{id}/messages` · `PUT /rooms/{id}/read` | 전송 시 clientMessageId·내용, 읽을 때 마지막으로 본 순번 |
| 프로젝트·보드 | `GET·POST /teams/{id}/projects` · `GET·POST /teams/{id}/tasks` · `GET·PATCH /tasks/{id}` | 팀과 선택 필터로 조회한다. 이동 시 상태와 기준 카드 ID를 보내고 서버가 순서를 정한다. |
| 캘린더 | `GET /teams/{id}/calendar?from=…&to=…` · `POST /teams/{id}/events` · `GET·PATCH /events/{id}` | task·event·absence로 구분한다. 업무 수정은 보드와 같은 API를 쓰고 부재는 읽기 전용이다. |
| 결재 | `GET·POST /approvals` · `GET·PATCH /approvals/{id}` · `POST /approvals/{id}/submit` · `POST /approvals/{id}/withdraw` | 초안 작성과 상신을 구분한다. 상신 시 순서대로 결재자를 보낸다. |
| 결재 판단 | `POST /approvals/{id}/decisions` | stepId·decision·반려 사유를 받는다. 현재 단계와 판단한 사람을 검증한다. |
| 근태 | `GET·POST /me/shifts` · `POST /me/shifts/{id}/end` | 근무 이력 조회, 출근, 지정한 근무의 퇴근. 서버 시각을 기록한다. |
| 휴가 | `GET /me/leave-balances` · `POST /me/leave-preview` · `GET·POST /me/leaves` | 예상 차감량 확인 후 신청과 결재 초안을 함께 만든다. 반환한 approvalId로 상신한다. |
| 인사 | `GET·PATCH /hr/records/{memberId}` · `GET /hr/records/{memberId}/history` | 담당 범위와 필드 권한을 확인한다. 이력에는 변경자와 시각을 남긴다. |
| 관리 | `POST /admin/invitations` · `POST /invitations/accept` · `POST /admin/teams` · `GET·PATCH /admin/members/{id}` · `GET·PATCH /admin/settings` | 초대, 팀 생성, 소속·권한·정지, 테마 키 적용. 미리보기에서는 요청하지 않는다. |
| 첨부 | `POST /attachments` · `GET /attachments/{id}/content` | 부모 자원과 검사 상태 확인 후 서버를 통해 전송한다. |

초대 수락에는 인증된 계정과 만료 전 일회용 초대 토큰이 필요하다. 서버는 초대 대상과 기존 소속을 대조하고, 초대에 지정된 고객사와 역할로만 소속을 활성화한다.

## 대화에서 업무 만들기 예시

아래 ID는 설명용이다. 원문 참조는 대상 팀을 다시 확인한 경우에만 저장한다.

```http
POST /v1/teams/team-7/tasks HTTP/1.1
Content-Type: application/json
Idempotency-Key: create-481

{
  "title": "안내문 검토",
  "assigneeId": "member-5",
  "dueOn": "2027-01-08",
  "sourceMessageId": "message-2",
  "confirmedTeamId": "team-7"
}
```

```http
HTTP/1.1 201 Created
ETag: "task-8-v1"
Content-Type: application/json

{"id":"task-8","status":"todo","version":1,"dueOn":"2027-01-08"}
```

## 실시간 변경과 오류

`WSS /v1/realtime`은 첫 프레임에서 티켓을 검증한다. 연결과 구독은 서버가 확인한 소속에 묶인다. 예시는 다음과 같다.

```json
{"eventId":"event-45","type":"task.changed","resourceId":"task-8","version":2}
```

중복 이벤트와 이전 버전은 버린다. 재연결 시 현재 화면을 다시 조회한다. 부재는 해당 팀의 캘린더 변경만 알리고 신청 ID를 보내지 않는다.

오류 본문에는 `code, requestId`와 허용된 필드 오류만 담는다. 401은 재로그인, 403은 기능 권한 부족, 404는 없거나 읽을 수 없는 자원, 409는 현재 상태 충돌, 412는 버전 충돌, 422는 입력 오류다. 429·503은 서버가 안내한 대기 후 같은 키로 재시도한다.
