# 화면과 API 대조표

[현행 화면설계서](mingle-v1/index.html#guide)의 화면이 어떤 API를 쓰는지 찾는 표다. 요청과 응답의 원본은 [OpenAPI 계약](../architecture/openapi.yaml)이고 경로 183개, 동작 229개를 정의한다. 표의 경로 앞에는 `/v1`을 붙인다.

화면마다 대표 동작만 적는다. 이름, 조직도, 첨부처럼 여러 화면이 함께 쓰는 API는 한 번만 적는다.

## 로그인과 개인 설정

| 화면 | API | 동작 |
| --- | --- | --- |
| [로그인](mingle-v1/index.html#login) · [다시 로그인](mingle-v1/index.html#login-return) | `GET /auth/csrf` · `POST /auth/login` | 로그인 |
| [최초 비밀번호 설정](mingle-v1/index.html#first-login) · [인증 번호 입력](mingle-v1/index.html#operator-otp) · [인증 앱 등록](mingle-v1/index.html#operator-enroll) · [복구 코드 저장](mingle-v1/index.html#operator-codes) · [복구 코드 입력](mingle-v1/index.html#operator-recovery) | `POST /auth/login` | 임시 비밀번호 변경, 운영자의 인증 앱 등록·확인과 복구 |
| [로그인](mingle-v1/index.html#login) | `GET /auth/memberships` · `POST /auth/sessions` | 회사 세션 시작 |
| [세션 만료](mingle-v1/index.html#expired) | `GET /auth/session` | 세션 확인 |
| [내 프로필](mingle-v1/index.html#profile-me) · [더보기](mingle-v1/index.html#more) | `DELETE /auth/sessions/current` | 로그아웃 |
| [비밀번호 찾기 · 다시 로그인](mingle-v1/index.html#remembered) · [재설정 링크 발송](mingle-v1/index.html#reset-sent) | `POST /auth/password-links/request` | 재설정 링크 요청 |
| [메일로 최초 비밀번호 설정](mingle-v1/index.html#first) · [비밀번호 재설정](mingle-v1/index.html#reset) | `POST /auth/password-links/check` · `POST /auth/password-links/complete` | 링크 확인과 비밀번호 저장 |
| [계정 보안](mingle-v1/index.html#account) · [비밀번호 변경](mingle-v1/index.html#password) | `GET /auth/security` · `POST /auth/security` | 비밀번호 변경, 다른 기기 로그아웃 |
| [복구 이메일 등록](mingle-v1/index.html#recovery-email) · [복구 이메일 확인](mingle-v1/index.html#recovery-code) | `POST /auth/recovery-email` · `POST /auth/recovery-email/confirm` | 확인 숫자 발송과 복구 이메일 변경 |
| [화면 설정](mingle-v1/index.html#settings) · [메뉴 순서](mingle-v1/index.html#settings-menu) | `GET /me` · `PUT /me/menu-order` | 내 권한·테마 확인, 메뉴 순서 저장 |
| [내 프로필](mingle-v1/index.html#profile-me) · [프로필 사진 변경](mingle-v1/index.html#photo-change) | `PUT /me/photo` · `DELETE /me/photo` | 프로필 사진 등록·되돌리기 |
| [내 연락처 수정](mingle-v1/index.html#profile-phone) | `PUT /me/phone` | 연락처 변경 |
| [내 상태](mingle-v1/index.html#my-status) | `GET /me/presence` · `PUT /me/presence` | 상태 확인과 직접 설정 |

## 홈과 알림

| 화면 | API | 동작 |
| --- | --- | --- |
| [홈](mingle-v1/index.html#today) | `GET /me/home` | 오늘의 할 일·일정·안 읽은 메일 |
| [알림](mingle-v1/index.html#inbox) · [안 읽은 알림](mingle-v1/index.html#inbox-unread) | `GET /notifications` | 알림 목록 |
| [알림 읽음 처리](mingle-v1/index.html#inbox-read) | `PUT /notifications/{id}/read` · `PUT /notifications/read` | 한 건 또는 고른 종류 모두 읽음 |
| [알림 설정](mingle-v1/index.html#alerts) · [푸시와 미리보기](mingle-v1/index.html#alerts-on) · [종류별 푸시 설정](mingle-v1/index.html#alerts-types) · [방해 금지](mingle-v1/index.html#alerts-quiet) | `GET /notifications/devices/{id}` · `PUT /notifications/devices/{id}` | 이 기기의 푸시 설정 |
| [푸시와 미리보기](mingle-v1/index.html#alerts-on) | `GET /notifications/push/{id}` | 푸시에 표시할 내용 확인 |

## 대화와 주소록

| 화면 | API | 동작 |
| --- | --- | --- |
| [주소록](mingle-v1/index.html#contacts) · [구성원 프로필](mingle-v1/index.html#profile) | `GET /members` · `GET /members/{id}` · `GET /member-photos/{id}` | 구성원 검색과 프로필 |
| [주소록](mingle-v1/index.html#contacts) · [주소록 그룹](mingle-v1/index.html#contacts-group) | `GET /teams` · `GET /groups` · `GET /catalog` | 조직도, 그룹, 직책·직급 |
| [그룹 대화](mingle-v1/index.html#chat) · [업무 상세](mingle-v1/index.html#detail) | `GET /inactive-members` | 정지·퇴사한 사람의 이름 |
| [대화 시작](mingle-v1/index.html#start) · [그룹 대화](mingle-v1/index.html#chat) | `GET /rooms` · `POST /realtime/tickets` | 대화 목록과 실시간 연결 |
| [새 대화](mingle-v1/index.html#new-room) · [새 대화 · 그룹](mingle-v1/index.html#new-room-group) · [1:1에서 참여자 초대](mingle-v1/index.html#direct-invite) | `POST /rooms` | 1:1 대화 열기, 그룹 대화 만들기 |
| [그룹 대화](mingle-v1/index.html#chat) · [1:1 대화](mingle-v1/index.html#direct) | `GET /rooms/{id}/messages` · `POST /rooms/{id}/messages` · `PUT /rooms/{id}/read` | 메시지 조회·전송과 읽은 위치 |
| [메시지 수정](mingle-v1/index.html#message-edit) · [메시지 메뉴](mingle-v1/index.html#message-menu) | `PATCH /rooms/{id}/messages/{messageId}` · `DELETE /rooms/{id}/messages/{messageId}` | 24시간 이내 본인 메시지 수정·삭제 |
| [메시지 전달](mingle-v1/index.html#message-forward) | `POST /rooms/{id}/messages/{messageId}/forwards` | 메시지 전달 |
| [대화 검색](mingle-v1/index.html#message-search) · [대화방 안 검색](mingle-v1/index.html#chat-find) | `POST /messages/search` · `POST /messages/search/rooms` | 메시지 검색, 대화방별 묶음 |
| [참여자 초대](mingle-v1/index.html#chat-invite) | `POST /rooms/{id}/members` | 참여자 초대 |
| [대화방 이름 변경](mingle-v1/index.html#room-rename) | `PATCH /rooms/{id}` | 대화방 이름 변경 |
| [대화방 메뉴](mingle-v1/index.html#room-menu) · [고정과 알림 끔 표시](mingle-v1/index.html#room-pinned) | `PUT /rooms/{id}/preferences` | 고정과 대화방 알림 |
| [1:1 대화 숨김](mingle-v1/index.html#room-hidden) | `PUT /rooms/{id}/hidden` | 1:1 대화 숨기기와 되돌리기 |
| [대화방 나가기](mingle-v1/index.html#room-leave) | `DELETE /rooms/{id}/membership` | 그룹 대화방 나가기 |
| [대화방 정보](mingle-v1/index.html#room-info) · [지난 공지](mingle-v1/index.html#notice-past) · [공지 작성](mingle-v1/index.html#notice-write) · [메시지를 공지로 등록](mingle-v1/index.html#notice-posted) | `GET /rooms/{id}/notices` · `POST /rooms/{id}/notices` | 공지 조회와 등록 |
| [공지 수정](mingle-v1/index.html#notice-edit) · [공지 내림](mingle-v1/index.html#notice-removed) | `PATCH /rooms/{id}/notices/{noticeId}` · `POST /rooms/{id}/notices/{noticeId}/end` | 공지 수정과 내리기 |
| [대화 속 이미지](mingle-v1/index.html#chat-image) · [캡처 이미지 첨부](mingle-v1/index.html#capture-attached) | `POST /attachments` · `GET /attachments/{id}` · `GET /attachments/{id}/content` | 첨부 등록·검사 상태·내려받기. 결재와 계약도 같다. |

## 메일

| 화면 | API | 동작 |
| --- | --- | --- |
| [메일함](mingle-v1/index.html#mail) · [전송과 취소](mingle-v1/index.html#mail-sent) · [메일 휴지통](mingle-v1/index.html#mail-trash) | `GET /mail` · `GET /mail/counts` | 메일함 목록과 건수 |
| [메일 읽기](mingle-v1/index.html#mail-read) | `GET /mail/{id}` · `GET /mail/{id}/files/{fileId}` | 메일 읽기와 첨부 내려받기 |
| [메일 검색](mingle-v1/index.html#mail-search) | `POST /mail/search` | 모든 메일함에서 검색 |
| [메일 선택](mingle-v1/index.html#mail-select) | `POST /mail/changes` | 읽음 표시·이동·삭제·복원 |
| [메일 휴지통](mingle-v1/index.html#mail-trash) | `DELETE /mail/trash` | 휴지통 비우기 |
| [받는 사람 찾기](mingle-v1/index.html#mail-write-people) | `GET /mail/people` | 받는 사람 찾기 |
| [메일 쓰기](mingle-v1/index.html#mail-write) | `POST /mail/drafts` · `GET /mail/drafts/{id}` · `PUT /mail/drafts/{id}` | 임시 저장 |
| [첨부할 수 없는 파일](mingle-v1/index.html#mail-write-files) | `POST /mail/drafts/{id}/files` · `DELETE /mail/drafts/{id}/files/{fileId}` | 첨부 넣기와 빼기 |
| [메일 쓰기](mingle-v1/index.html#mail-write) · [전달 실패](mingle-v1/index.html#mail-failed) | `POST /mail/drafts/{id}/send` · `POST /mail/drafts/{id}/cancel` | 전송과 전송 취소 |

## 업무와 일정

| 화면 | API | 동작 |
| --- | --- | --- |
| [업무 보드](mingle-v1/index.html#board) | `GET /teams/{id}/tasks` | 업무 보드 |
| [새 업무](mingle-v1/index.html#task) · [대화에서 업무 만들기](mingle-v1/index.html#from-chat) | `POST /teams/{id}/tasks` | 업무 만들기 |
| [업무 상세](mingle-v1/index.html#detail) · [업무 보드](mingle-v1/index.html#board) | `GET /tasks/{id}` · `PATCH /tasks/{id}` | 업무 상세, 수정과 카드 이동 |
| [업무 상세](mingle-v1/index.html#detail) | `GET /tasks/{id}/source` | 업무의 원문 대화로 이동 |
| [새 프로젝트](mingle-v1/index.html#project) | `GET /teams/{id}/projects` · `POST /teams/{id}/projects` · `PATCH /projects/{id}` | 프로젝트 조회·등록, 이름 변경·보관·복원 |
| [팀 캘린더](mingle-v1/index.html#calendar) | `GET /teams/{id}/calendar` | 업무·팀 일정·부재 |
| [새 일정](mingle-v1/index.html#event) · [일정 상세](mingle-v1/index.html#event-detail) | `POST /teams/{id}/events` · `GET /events/{id}` · `PATCH /events/{id}` · `POST /events/{id}/cancel` | 팀 일정 등록·조회·수정·취소 |
| [일정](mingle-v1/index.html#company-calendar) | `GET /company/calendar` | 회사 일정·부재와 고른 팀의 일정 |
| [새 일정](mingle-v1/index.html#company-event) · [새 일정 · 외근·미팅](mingle-v1/index.html#member-event) | `POST /company/events` · `GET /company/events/{id}` · `PATCH /company/events/{id}` · `POST /company/events/{id}/cancel` | 외근·미팅과 회사 행사 등록·조회·수정·취소 |

## 드라이브

| 화면 | API | 동작 |
| --- | --- | --- |
| [내 드라이브](mingle-v1/index.html#drive) · [카드로 보기](mingle-v1/index.html#drive-cards) | `GET /drive/items` · `GET /drive/folders/{id}` · `GET /drive/files/{id}/preview` · `GET /drive/usage` | 목록, 폴더 위치, 카드 이미지, 용량 |
| [파일 메뉴](mingle-v1/index.html#drive-menu) | `PATCH /drive/items/{id}` · `DELETE /drive/items/{id}` · `GET /drive/files/{id}/content` | 이름 변경, 휴지통으로 이동, 내려받기 |
| [이동과 공개 대상](mingle-v1/index.html#drive-move) | `GET /drive/folders` · `POST /drive/items/{id}/move` | 옮길 폴더 고르기와 이동 |
| [파일 올리기](mingle-v1/index.html#drive-upload) · [드라이브 비어 있음](mingle-v1/index.html#drive-empty) | `POST /drive/files` · `POST /drive/folders` | 파일 올리기와 새 폴더 |
| [파일 이름 검색](mingle-v1/index.html#drive-search) | `POST /drive/search` | 이름으로 검색 |
| [휴지통](mingle-v1/index.html#drive-trash) | `GET /drive/trash` · `POST /drive/items/{id}/restore` · `DELETE /drive/trash` | 삭제 항목 조회·복원·비우기 |
| [공유 폴더](mingle-v1/index.html#drive-shared) · [공유 폴더 만들기](mingle-v1/index.html#drive-share-new) · [공유 폴더의 함께 쓰는 사람](mingle-v1/index.html#drive-share-edit) | `GET /drive/shares` · `POST /drive/shares` · `PUT /drive/shares/{id}` · `POST /drive/items/{id}/share` | 공유 폴더 조회·만들기, 내 폴더 공유, 함께 쓰는 사람 변경 |

## 결재

| 화면 | API | 동작 |
| --- | --- | --- |
| [결재 대기](mingle-v1/index.html#approvals) · [내 기안](mingle-v1/index.html#sent) · [처리 내역](mingle-v1/index.html#history) · [참조](mingle-v1/index.html#reference) | `GET /approvals` | 결재함 목록 |
| [결재 문서 검토](mingle-v1/index.html#document) | `GET /approvals/{id}` | 문서와 결재 이력 |
| [양식 선택](mingle-v1/index.html#compose-pick) | `GET /approval-forms` | 사용 중인 양식 |
| [새 기안](mingle-v1/index.html#compose) · [양식으로 작성](mingle-v1/index.html#compose-form) | `POST /approvals` · `PATCH /approvals/{id}` | 임시 저장과 수정 |
| [새 기안](mingle-v1/index.html#compose) | `GET /approvals/recovery/{id}` · `PUT /approvals/recovery/{id}` · `DELETE /approvals/recovery/{id}` | 자동 저장한 기안 조회·보관·폐기 |
| [양식 결재선 확인](mingle-v1/index.html#route-form) · [결재 요청 확인](mingle-v1/index.html#route-review) | `POST /approvals/{id}/route-preview` · `POST /approvals/{id}/submit` | 결재선 확인과 결재 요청 |
| [내 기안](mingle-v1/index.html#sent) · [결재 문서 검토](mingle-v1/index.html#document) | `POST /approvals/{id}/withdraw` | 첫 판단 전 회수 |
| [결재 문서 검토](mingle-v1/index.html#document) · [일괄 처리](mingle-v1/index.html#approvals-picking) · [일괄 승인 확인](mingle-v1/index.html#approvals-confirm) · [일괄 반려 확인](mingle-v1/index.html#approvals-reject) | `POST /approvals/{id}/decisions` | 승인·반려. 일괄 처리도 문서마다 보낸다. |
| [위임 관리](mingle-v1/index.html#delegation) · [위임 등록](mingle-v1/index.html#delegate) | `GET /me/delegations` · `POST /me/delegations` · `POST /me/delegations/{id}/revoke` | 위임 조회·등록·철회 |

## 근태와 휴가

| 화면 | API | 동작 |
| --- | --- | --- |
| [내 근무](mingle-v1/index.html#attendance) · [근무 중](mingle-v1/index.html#on-duty) · [퇴근 완료](mingle-v1/index.html#attendance-done) | `GET /me/shifts` · `GET /me/shifts/current` · `POST /me/shifts` · `POST /me/shifts/{id}/end` | 근무 조회, 출근과 퇴근 |
| [정정 요청](mingle-v1/index.html#correct-request) · [근무 중 출근 시각 정정](mingle-v1/index.html#correct-start) | `GET /me/shifts/{id}` · `POST /me/shifts/{id}/correction-requests` | 근무 확인과 정정 요청 |
| [출퇴근 누락한 근무 기록](mingle-v1/index.html#attendance-missed) · [누락한 기록 정정 요청](mingle-v1/index.html#correct-missed) | `GET /me/shift-days` · `POST /me/shift-days/{id}/correction-requests` | 출근 누락 조회와 정정 요청 |
| [허용 IP 밖 출근 막힘](mingle-v1/index.html#attendance-blocked) · [허용 IP 밖 퇴근 막힘](mingle-v1/index.html#on-duty-blocked) | `POST /me/shift-corrections` · `POST /me/shift-corrections/{id}/end` | IP 제한으로 막힌 출퇴근의 정정 요청 |
| [내 근무](mingle-v1/index.html#attendance) | `GET /me/shift-corrections` | 내 정정 요청 |
| [연장근무 신청](mingle-v1/index.html#overtime-request) · [지난 날 연장근무 신청](mingle-v1/index.html#overtime-past) · [시각을 적는 연장근무 신청](mingle-v1/index.html#overtime-day) | `POST /me/shifts/{id}/overtime-requests` · `POST /me/overtime-requests` | 연장근무 신청 |
| [근태 정정 승인](mingle-v1/index.html#shift-review) · [연장근무 승인](mingle-v1/index.html#overtime-review) | `GET /me/shift-reviews/{id}` · `POST /me/shift-reviews/{id}/decisions` | 정정·연장근무 승인과 반려 |
| [지난주 출퇴근 누락](mingle-v1/index.html#shift-gaps) | `GET /me/shift-gaps` · `POST /me/shift-gaps/reminders` | 지난주 누락 조회와 알림 전송 |
| [퇴근 누락 처리](mingle-v1/index.html#shift-gap-end) · [출근 누락 처리](mingle-v1/index.html#shift-gap-start) | `POST /me/shift-gaps/{id}/resolution` | 누락 직접 처리 |
| [휴가 신청](mingle-v1/index.html#request) · [반차 신청](mingle-v1/index.html#request-half) · [시간 단위 휴가 신청](mingle-v1/index.html#request-hour) | `GET /me/policies` · `GET /me/leave-balances` · `POST /me/leave-preview` · `POST /me/leaves` | 정책·잔액 확인, 차감 미리보기, 휴가 신청 |
| [내 휴가](mingle-v1/index.html#leave) · [휴가 상세](mingle-v1/index.html#leave-detail) | `GET /me/leaves` · `POST /me/leaves/{id}/cancel` | 신청 내역과 시작 전 휴가 취소 |

## 인사 관리

| 화면 | API | 동작 |
| --- | --- | --- |
| [인사 정보](mingle-v1/index.html#hr) · [인사 정보 없음](mingle-v1/index.html#hr-empty) · [인사 정보 등록](mingle-v1/index.html#register) | `GET /hr/records` · `POST /hr/records` | 인사 기록 목록과 첫 등록 |
| [인사 정보](mingle-v1/index.html#hr) | `GET /hr/records/{memberId}` · `PATCH /hr/records/{memberId}` · `GET /hr/records/{memberId}/history` | 재직 정보 조회·변경과 이력 |
| [계약 문서](mingle-v1/index.html#contracts) · [계약 수정](mingle-v1/index.html#contract-edit) | `GET /hr/records/{memberId}/contracts` · `POST /hr/records/{memberId}/contracts` · `PATCH /hr/contracts/{id}` | 계약 조회·등록·수정 |
| [계약 문서](mingle-v1/index.html#contracts) | `GET /hr/contracts/{id}/versions` · `POST /hr/contracts/{id}/versions` | 이전 계약 확인과 변경 계약 등록 |
| [휴가 원장](mingle-v1/index.html#ledger) | `GET /hr/records/{memberId}/leave-balances` · `GET /hr/records/{memberId}/leave-entries` · `POST /hr/records/{memberId}/leave-entries` | 잔액·원장 조회, 부여·이월·정정 |
| [휴가 원장](mingle-v1/index.html#ledger) | `GET /hr/records/{memberId}/leave-requests` · `POST /hr/records/{memberId}/leave-requests/{id}/cancel` | 구성원의 시작 전 휴가 조회와 취소 |
| [근무 조회](mingle-v1/index.html#worklog) · [날짜별 근무 조회](mingle-v1/index.html#worklog-days) | `GET /hr/attendance` · `GET /hr/attendance/days` | 사람별 합계와 날짜별 근무 기록 |
| [근태 정정](mingle-v1/index.html#correction) · [막힌 출근 검토](mingle-v1/index.html#correction-blocked) | `GET /hr/shift-corrections` · `POST /hr/shift-corrections/{id}/decisions` | 정정 요청 조회, 승인과 반려 |

## 관리자 시스템

| 화면 | API | 동작 |
| --- | --- | --- |
| [관리 홈](mingle-v1/index.html#home) | `GET /admin/overview` | 관리 홈 집계 |
| [조직 관리](mingle-v1/index.html#members) · [구성원 관리](mingle-v1/index.html#manage) · [소속·역할 관리](mingle-v1/index.html#roles) | `GET /admin/members` · `GET /admin/members/{id}` · `PATCH /admin/members/{id}` | 구성원 조회, 소속·역할·상태 변경 |
| [구성원 관리](mingle-v1/index.html#manage) | `DELETE /admin/members/{id}/photo` · `POST /admin/members/{id}/transfer` | 사진 삭제와 최고관리자 이관 |
| [계정 발급](mingle-v1/index.html#issue) · [계정 발급 결과](mingle-v1/index.html#issued) · [일괄 발급](mingle-v1/index.html#import) | `POST /admin/accounts` | 계정 발급. 일괄 발급도 같다. |
| [재설정 링크 재발송 완료](mingle-v1/index.html#resent) · [최초 설정 완료](mingle-v1/index.html#created-password) | `POST /admin/members/{id}/temporary-password` | 설정 링크 재발송, 임시 비밀번호 재발급 |
| [조직 조회](mingle-v1/index.html#org) · [새 조직](mingle-v1/index.html#team) · [조직 편집](mingle-v1/index.html#team-edit) · [조직 순서 바꾸기](mingle-v1/index.html#org-order) | `GET /admin/teams` · `POST /admin/teams` · `PATCH /admin/teams/{id}` · `PUT /admin/teams/order` | 조직 조회·생성·편집·순서 |
| [그룹](mingle-v1/index.html#groups) · [새 그룹·편집](mingle-v1/index.html#group-edit) · [그룹 삭제](mingle-v1/index.html#group-delete) | `GET /admin/groups` · `POST /admin/groups` · `PATCH /admin/groups/{id}` · `DELETE /admin/groups/{id}` | 그룹 조회·생성·편집·삭제 |
| [직책·직급·유형](mingle-v1/index.html#catalog) · [목록 변경](mingle-v1/index.html#catalog-edit) | `PATCH /admin/catalog` | 직책·직급 목록 변경 |
| [회사 설정](mingle-v1/index.html#theme) · [테마·시간대 변경](mingle-v1/index.html#edit-theme) · [회사 이름 변경](mingle-v1/index.html#company-name) | `GET /admin/settings` · `PATCH /admin/settings` | 회사 이름·테마·시간대 |
| [로고 맞추기](mingle-v1/index.html#logo-check) · [회사 로고 변경](mingle-v1/index.html#logo-change) | `PUT /admin/settings/logo` · `DELETE /admin/settings/logo` · `GET /company/logo/{id}` | 로고 등록·되돌리기·표시 |
| [회사 도메인 연결](mingle-v1/index.html#domain) · [도메인 인증 값](mingle-v1/index.html#domain-value) | `POST /admin/domain` · `POST /admin/domain/verify` | 도메인 등록과 소유권 확인 |
| [휴일](mingle-v1/index.html#holidays) · [휴무일 추가](mingle-v1/index.html#closure-add) · [휴무일 수정](mingle-v1/index.html#closure-edit) | `GET /admin/holidays` · `PUT /admin/holidays/{date}` · `POST /admin/closures` · `PUT /admin/closures/{id}` · `DELETE /admin/closures/{id}` | 공휴일과 회사 휴무일 |
| [출퇴근 제한](mingle-v1/index.html#attendance-check) · [IP 추가](mingle-v1/index.html#attendance-check-add) | `GET /admin/attendance-network` · `PUT /admin/attendance-network` | IP 출퇴근 제한 |
| [근무 시간](mingle-v1/index.html#rules) · [근무·휴가 적용 대상](mingle-v1/index.html#rules-scope) | `GET /admin/policies/work` · `PUT /admin/policies/work` | 근무 정책 |
| [휴가](mingle-v1/index.html#leave-policy) · [휴가 종류 변경](mingle-v1/index.html#leave-type) | `GET /admin/policies/leave` · `PUT /admin/policies/leave` | 휴가 정책 |
| [결재선](mingle-v1/index.html#approval-policy) | `GET /admin/policies/approval` · `PUT /admin/policies/approval` | 결재 정책 |
| [발행 전 확인](mingle-v1/index.html#publish) | `POST /admin/policies/publish` | 검토한 정책을 함께 발행 |
| [결재 양식](mingle-v1/index.html#approval-forms) · [양식 편집](mingle-v1/index.html#approval-form-edit) · [새 양식](mingle-v1/index.html#approval-form-new) | `GET /admin/approval-forms` · `POST /admin/approval-forms` · `PUT /admin/approval-forms/{id}` | 양식 조회·만들기·수정·사용 여부 |
| [양식 담당자 변경](mingle-v1/index.html#approval-form-owner) | `PUT /admin/approval-form-owner` | 양식 담당자 지정 |
| [변경 이력](mingle-v1/index.html#changes) | `GET /admin/change-history` | 변경 이력 |

## 플랫폼 운영

| 화면 | API | 동작 |
| --- | --- | --- |
| [계정 보안](mingle-v1/index.html#account) | `GET /platform/security` · `POST /platform/security` | 운영자 비밀번호 변경, 다른 기기 로그아웃 |
| [고객사 목록](mingle-v1/index.html#ops) | `GET /platform/tenants` · `DELETE /platform/sessions/current` | 고객사 목록, 운영자 로그아웃 |
| [고객사 등록](mingle-v1/index.html#create-company) · [등록 확인](mingle-v1/index.html#review) · [등록 결과](mingle-v1/index.html#created) | `POST /platform/tenants` | 고객사와 최초 최고관리자 등록 |
| [고객사 수정](mingle-v1/index.html#company-edit) | `PATCH /platform/tenants/{id}/settings` | 이름·시간대·테마 수정 |
| [운영 정지](mingle-v1/index.html#status) | `PATCH /platform/tenants/{id}` | 운영 정지와 재개 |
| [최고관리자 복구](mingle-v1/index.html#recover) | `POST /platform/tenants/{id}/recover` | 최고관리자 복구 |
| [회사 자료 접근](mingle-v1/index.html#access) | `POST /platform/tenant-sessions` · `DELETE /platform/tenant-sessions/current` | 회사 자료 접근 시작과 종료 |
| [회사 자료](mingle-v1/index.html#data) | `GET /platform/data/{collection}` · `GET /platform/data/{collection}/{id}` · `GET /platform/attachments/{id}/content` | 자료 조회와 첨부 내려받기 |
| [일정 수정](mingle-v1/index.html#data-edit) | `PATCH /platform/data/{collection}/{id}` | 허용한 항목 정정 |
| [운영 기록](mingle-v1/index.html#events) | `GET /platform/audit` | 본인의 운영 기록 |

[API 설계 기준](../architecture/api.md) · [기능별 검토표](coverage.md) · [서버 구현과 검증 범위](../../apps/server/README.md)
