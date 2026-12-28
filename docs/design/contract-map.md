# 화면과 API 대조표

[계약 원본](../architecture/openapi.yaml)을 초기 설계 때 나눈 작업별로 정리했다. 작업 번호와 M1~M4는 이 문서에서만 쓰며 GitHub 이슈 번호나 마일스톤과 다르다. 웹 API의 공통 접두어는 `/v1`이다. 같은 요청을 여러 화면에서 다시 사용할 수 있다. 동작별 실제 검증 범위는 [서버 문서](../../apps/server/README.md)에서 확인한다.

총 84개 경로, 110개 동작이다. [회사 계정 정책](../product/managed-accounts.md)과 [계정 화면 9종](managed-accounts.html)이 과거 시안에 우선한다. 이관 화면 60은 후속 검토용이다.

## M1 · 웹 공통 기반

| 작업 | 경로 | 동작과 관련 시안 |
| --- | --- | --- |
| 03 회사 계정 인증 | `/auth/csrf` | GET　[46](review.html#46) · [101](review.html#101) |
| 03 회사 계정 인증 | `/auth/login` | POST　[첫 로그인](managed-accounts.html#5) · [실패](review.html#90) |
| 03 회사 계정 인증 | `/auth/account` | GET　[내 계정](review.html#72) |
| 03 회사 계정 인증 | `/auth/security` | GET · POST　[내 계정](managed-accounts.html#6) |
| 03 회사 계정 인증 | `/auth/recovery-email` | POST　[복구 이메일 등록](mingle-v1/index.html#recovery-email) |
| 03 회사 계정 인증 | `/auth/recovery-email/confirm` | POST　[복구 이메일 확인](mingle-v1/index.html#recovery-code) |
| 04 회사 세션과 접근 회수 | `/auth/memberships` | GET　[첫 로그인](managed-accounts.html#5) · [권한 회수](review.html#71) |
| 04 회사 세션과 접근 회수 | `/auth/sessions` | POST　[첫 로그인](managed-accounts.html#5) · [세션 만료](review.html#106) |
| 04 회사 세션과 접근 회수 | `/auth/sessions/current` | DELETE　[72](review.html#72) |
| 04 회사 세션과 접근 회수 | `/me` | GET　[1](review.html#1) · [23](review.html#23) · [72](review.html#72) |

## M2 · 도입과 역할

| 작업 | 경로 | 동작과 관련 시안 |
| --- | --- | --- |
| 05 플랫폼 운영과 회사 등록 | `/platform/sessions` | POST　[전용 로그인](review.html#101) |
| 05 플랫폼 운영과 회사 등록 | `/platform/security` | GET · POST　[내 계정](managed-accounts.html#6) |
| 05 플랫폼 운영과 회사 등록 | `/platform/sessions/current` | DELETE　[101](review.html#101) · [55](review.html#55) |
| 05 플랫폼 운영과 회사 등록 | `/platform/tenants` | GET · POST　[목록](review.html#55) · [회사 개설](managed-accounts.html#0) |
| 05 플랫폼 운영과 회사 등록 | `/platform/tenants/{id}` | PATCH　[운영 정지](mingle-v1/index.html#status)·재개 |
| 05 플랫폼 운영과 회사 등록 | `/platform/tenants/{id}/settings` | PATCH　[고객사 수정](mingle-v1/index.html#company-edit) |
| 05 플랫폼 운영과 회사 등록 | `/platform/tenants/{id}/recover` | POST　[최고관리자 복구](mingle-v1/index.html#recover) · [재발급 결과](managed-accounts.html#4) |
| 06 운영 세션과 정정 감사 | `/platform/tenant-sessions` | POST　[회사 자료 접근](mingle-v1/index.html#access) · [회사 자료](mingle-v1/index.html#data) |
| 06 운영 세션과 정정 감사 | `/platform/audit` | GET　[운영 기록](mingle-v1/index.html#events) |
| 06 운영 세션과 정정 감사 | `/platform/tenant-sessions/current` | DELETE　[회사 자료](mingle-v1/index.html#data) |
| 06 운영 세션과 정정 감사 | `/platform/data/{collection}` | GET　[58](review.html#58) · [61](review.html#61) |
| 06 운영 세션과 정정 감사 | `/platform/data/{collection}/{id}` | GET · PATCH　[61](review.html#61) · [103](review.html#103) |
| 06 운영 세션과 정정 감사 | `/platform/attachments/{id}/content` | GET　[61](review.html#61) |
| 07 회사 계정과 최고관리자 | `/admin/accounts` | POST　[개별 발급](managed-accounts.html#2) · [일괄 발급](managed-accounts.html#3) · [발급 결과](managed-accounts.html#4) |
| 07 회사 계정과 최고관리자 | `/admin/members/{id}/temporary-password` | POST　[재발급 결과](managed-accounts.html#4) |
| 07 회사 계정과 최고관리자 | `/admin/members/{id}/transfer` | POST　[권한 이관](managed-accounts.html#7) |
| 07 회사 계정과 최고관리자 | `/admin/domain` | POST　[도메인 등록](managed-accounts.html#1) |
| 07 회사 계정과 최고관리자 | `/admin/domain/verify` | POST　[소유권 확인](managed-accounts.html#1) |
| 07 회사 계정과 최고관리자 | `/admin/teams` | GET · POST　[20](review.html#20) · [26](review.html#26) |
| 07 회사 계정과 최고관리자 | `/admin/teams/order` | PUT　[조직 순서](mingle-v1/index.html#org-order) |
| 07 회사 계정과 최고관리자 | `/admin/teams/{id}` | PATCH　[76](review.html#76) |
| 07 회사 계정과 최고관리자 | `/admin/members` | GET　[20](review.html#20) |
| 07 회사 계정과 최고관리자 | `/admin/members/{id}` | GET · PATCH　[25](review.html#25) · [74](review.html#74) · [퇴사](managed-accounts.html#8) |
| 08 주소록과 첫 사용 | `/teams` | GET　[9](review.html#9) |
| 08 주소록과 첫 사용 | `/members` | GET　[9](review.html#9) · [84](review.html#84) |
| 08 주소록과 첫 사용 | `/inactive-members` | GET　[업무 상세](mingle-v1/index.html#detail) · [그룹 대화](mingle-v1/index.html#chat) · [결재 문서](mingle-v1/index.html#document) |
| 08 주소록과 첫 사용 | `/members/{id}` | GET　[9](review.html#9) · [16](review.html#16) |
| 09 관리 홈과 테마, 변경 이력 | `/admin/settings` | GET · PATCH　[11](review.html#11) · [12](review.html#12) · [17](review.html#17) · [18](review.html#18) · [41](review.html#41) · [19](review.html#19) · [42](review.html#42) · [43](review.html#43) |
| 09 관리 홈과 테마, 변경 이력 | `/admin/overview` | GET　[49](review.html#49) |
| 09 관리 홈과 테마, 변경 이력 | `/admin/change-history` | GET　[54](review.html#54) |
| 10 정책 대상과 발행 | `/admin/policies/work` | GET · PUT　[50](review.html#50) · [79](review.html#79) · [113](review.html#113) |
| 10 정책 대상과 발행 | `/admin/policies/leave` | GET · PUT　[51](review.html#51) · [80](review.html#80) |
| 10 정책 대상과 발행 | `/admin/policies/approval` | GET · PUT　[52](review.html#52) · [81](review.html#81) |
| 10 정책 대상과 발행 | `/me/policies` | GET　[33](review.html#33) · [6](review.html#6) · [35](review.html#35) |
| 10 정책 대상과 발행 | `/admin/policies/publish` | POST　[62](review.html#62) · [82](review.html#82) |

## M3 · 대화와 업무

| 작업 | 경로 | 동작과 관련 시안 |
| --- | --- | --- |
| 11 대화방과 실시간 복구 | `/realtime/tickets` | POST　[1](review.html#1) · [40](review.html#40) |
| 11 대화방과 실시간 복구 | `/rooms` | GET · POST　[1](review.html#1) · [16](review.html#16) · [84](review.html#84) |
| 11 대화방과 실시간 복구 | `/rooms/{id}/messages` | GET · POST　[1](review.html#1) · [40](review.html#40) · [114](review.html#114) |
| 11 대화방과 실시간 복구 | `/rooms/{id}/read` | PUT　[1](review.html#1) · [16](review.html#16) |
| 11 대화방과 실시간 복구 | `/rooms/{id}/messages/{messageId}` | DELETE　[109](review.html#109) · [87](review.html#87) |
| 12 프로젝트와 보드 | `/teams/{id}/projects` | GET · POST　[28](review.html#28) · [3](review.html#3) |
| 12 프로젝트와 보드 | `/teams/{id}/tasks` | GET · POST　[3](review.html#3) · [29](review.html#29) · [110](review.html#110) |
| 12 프로젝트와 보드 | `/tasks/{id}` | GET · PATCH　[14](review.html#14) · [31](review.html#31) · [44](review.html#44) |
| 13 캘린더와 독립 일정 | `/teams/{id}/calendar` | GET　[4](review.html#4) · [15](review.html#15) · [45](review.html#45) |
| 13 캘린더와 독립 일정 | `/teams/{id}/events` | POST　[30](review.html#30) |
| 13 캘린더와 독립 일정 | `/events/{id}` | GET · PATCH　[88](review.html#88) |
| 14 대화에서 업무 생성 | `/tasks/{id}/source` | GET　[111](review.html#111) · [87](review.html#87) |
| 15 첨부 검사와 다운로드 | `/attachments` | POST　[85](review.html#85) · [78](review.html#78) · [35](review.html#35) |
| 15 첨부 검사와 다운로드 | `/attachments/{id}` | GET　[85](review.html#85) · [86](review.html#86) |
| 15 첨부 검사와 다운로드 | `/attachments/{id}/content` | GET　[1](review.html#1) · [53](review.html#53) · [35](review.html#35) |
| 16 업무 알림 | `/notifications` | GET　[39](review.html#39) |
| 16 업무 알림 | `/notifications/{id}/read` | PUT　[39](review.html#39) |

## M4 · 인사와 사내 운영

| 작업 | 경로 | 동작과 관련 시안 |
| --- | --- | --- |
| 17 인사 정보와 계약 | `/hr/records` | GET · POST　[10](review.html#10) · [77](review.html#77) |
| 17 인사 정보와 계약 | `/hr/records/{memberId}` | GET · PATCH　[10](review.html#10) · [27](review.html#27) |
| 17 인사 정보와 계약 | `/hr/records/{memberId}/history` | GET　[27](review.html#27) |
| 17 인사 정보와 계약 | `/hr/records/{memberId}/contracts` | GET · POST　[53](review.html#53) · [78](review.html#78) |
| 17 인사 정보와 계약 | `/hr/contracts/{id}` | PATCH　[53](review.html#53) |
| 17 인사 정보와 계약 | `/hr/contracts/{id}/versions` | GET · POST　[53](review.html#53) · [78](review.html#78) |
| 18 출퇴근과 재접속 | `/me/shifts` | GET · POST　[33](review.html#33) · [5](review.html#5) · [91](review.html#91) |
| 18 출퇴근과 재접속 | `/me/shifts/{id}/end` | POST　[47](review.html#47) · [93](review.html#93) |
| 18 출퇴근과 재접속 | `/me/shifts/current` | GET　[5](review.html#5) · [92](review.html#92) · [94](review.html#94) |
| 18 출퇴근과 재접속 | `/me/shifts/{id}` | GET　[47](review.html#47) · [107](review.html#107) |
| 19 근태 정정 신청과 검토 | `/me/shifts/{id}/correction-requests` | POST　[107](review.html#107) |
| 19 근태 정정 신청과 검토 | `/me/shifts/{id}/overtime-requests` | POST　[연장근무 신청](mingle-v1/index.html#overtime-request) · [지난 날](mingle-v1/index.html#overtime-past) |
| 19 근태 정정 신청과 검토 | `/me/shift-corrections` | GET　[107](review.html#107) |
| 19 근태 정정 신청과 검토 | `/hr/shift-corrections` | GET　[108](review.html#108) |
| 19 근태 정정 신청과 검토 | `/hr/shift-corrections/{id}/decisions` | POST　[108](review.html#108) |
| 20 휴가 잔액과 이월 | `/me/leave-balances` | GET　[34](review.html#34) · [95](review.html#95) |
| 20 휴가 잔액과 이월 | `/hr/records/{memberId}/leave-balances` | GET　[83](review.html#83) |
| 20 휴가 잔액과 이월 | `/hr/records/{memberId}/leave-entries` | GET · POST　[83](review.html#83) |
| 21 기안과 결재선 | `/approvals` | GET · POST　[96](review.html#96) · [35](review.html#35) · [100](review.html#100) |
| 21 기안과 결재선 | `/approvals/{id}` | GET · PATCH　[36](review.html#36) · [7](review.html#7) · [112](review.html#112) |
| 21 기안과 결재선 | `/approvals/{id}/submit` | POST　[35](review.html#35) · [100](review.html#100) |
| 21 기안과 결재선 | `/approvals/{id}/withdraw` | POST　[48](review.html#48) |
| 21 기안과 결재선 | `/approvals/{id}/route-preview` | POST　[100](review.html#100) |
| 22 합의·위임·종료 | `/approvals/{id}/decisions` | POST　[7](review.html#7) · [37](review.html#37) · [97](review.html#97) · [99](review.html#99) |
| 22 합의·위임·종료 | `/me/delegations` | GET · POST　[98](review.html#98) · [99](review.html#99) |
| 22 합의·위임·종료 | `/me/delegations/{id}/revoke` | POST　[98](review.html#98) |
| 23 휴가 신청과 승인 | `/me/leave-preview` | POST　[6](review.html#6) · [95](review.html#95) |
| 23 휴가 신청과 승인 | `/me/leaves` | GET · POST　[34](review.html#34) · [6](review.html#6) |
| 23 휴가 신청과 승인 | `/me/leaves/{id}` | GET　[6](review.html#6) · [8](review.html#8) · [38](review.html#38) |

[호출 순서·요청 예시](../architecture/api.md) · [기능별 검토표](coverage.md)
