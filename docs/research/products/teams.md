# Microsoft Teams

조사일 2026-12-26 · 범위: 앱 알림과 자동 실행(2026-12-30), 알림 목록(Activity, 2026-12-21), 승인 허브(목록의 열은 2026-12-30), 알림 문구, 내 상태, 프로필 사진과 상태 아이콘(2026-12-26), 대화방 안 검색(2026-12-26).

## 알림 목록

- PC 왼쪽 앱 바의 Activity. 목록 칸(Activity Feed pane)에 알림을 두고 누르면 오른쪽 칸에 원문이 열린다. — [공지 MC704955](https://techcommunity.microsoft.com/blog/publicsectorblog/january-2025---microsoft-365-us-public-sector-roadmap-newsletter/4370791), [화면 읽기 프로그램](https://support.microsoft.com/en-us/office/use-a-screen-reader-to-check-recent-activity-in-microsoft-teams-8290757e-789d-4e5a-a2ac-9ae4a07d55c2)
- 개별 읽음·안 읽음, 모두 읽음, Unread·@Mentions 필터, 30일 보관. — [Activity](https://support.microsoft.com/en-us/office/explore-the-activity-feed-in-microsoft-teams-91c635a1-644a-4c60-9c98-233db3e13a56)
- 모바일은 하단 Activity. — [모바일](https://support.microsoft.com/en-us/office/activity-feed-on-the-go-f9a524fa-c7a2-41ee-9961-6d8d16f5550e)

## 승인 허브

- 보내거나 받은 승인을 완료된 것까지 한곳에서 본다. — [Approvals](https://support.microsoft.com/en-us/office/what-is-approvals-a9a01c95-e0bf-4d20-9ada-f7be3fc283d3)
- Received와 Sent로 나누고, 두 목록 모두 제목, 상태, 만든 일시, 요청한 사람, 받는 사람을 열로 둔다. 금액이나 양식 열은 없다(2020년 화면 그림, 2026-12-30 확인). — [승인 관리](https://learn.microsoft.com/en-us/power-automate/teams/manage-approvals-app)

## 알림 문구

- 알림 첫 줄에 보낸 사람과 이유를 함께 쓴다(Actor + reason). — [디자인 지침](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/design/activity-feed-notifications), [Graph](https://learn.microsoft.com/en-us/graph/teams-send-activityfeednotifications)

## 내 상태

- 프로필 사진에서 상태 메시지를 쓰고 지울 시기를 고른다. — [상태 메시지](https://support.microsoft.com/en-us/office/set-your-status-message-in-teams-22e02023-3840-40c7-b701-6676821aeab3)
- 직접 정한 상태와 자동 상태를 구분한다. 기간을 정하지 않으면 바쁨·방해 금지는 1일, 나머지는 7일 뒤 풀린다. 알림은 방해 금지만 막는다. — [프레즌스](https://learn.microsoft.com/en-us/microsoftteams/presence-admins)

## 프로필 사진과 상태 아이콘

- PC는 위쪽 내 사진을 누르고 열린 창에서 사진을 다시 누른 뒤 올리기나 지우기를 고르고 저장한다. 모바일은 프로필의 ‘Update photo’를 누른다. — [사진 변경](https://support.microsoft.com/en-us/office/change-your-profile-picture-in-microsoft-teams-7a711943-9248-420e-b814-c071aa8d9b9c)
- 사진은 4MB까지이고 관리자가 본인 수정을 막을 수 있다. — [관리자 문서](https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/change-user-profile-photos)
- 상태마다 색과 모양이 다르다. 대화 가능은 초록 체크, 바쁨은 빨간 원, 방해 금지는 흰 줄이 있는 빨간 원, 자리 비움은 노란 시계, 오프라인은 x가 있는 회색 원, 부재는 화살표가 있는 보라 원이다. — [프레즌스](https://learn.microsoft.com/en-us/microsoftteams/presence-admins)

## 대화방 안 검색

- 채팅에서 Ctrl+F(Mac은 cmd+F)를 누르면 결과가 오른쪽 ‘Find in chat’에 나오고, 고르면 그 메시지로 이동한다. 채널은 채널 정보의 ‘Find in channel’이다. 모바일은 확인 못 함. — [메시지 검색](https://support.microsoft.com/en-us/teams/chat/search-for-messages-and-more-in-microsoft-teams)

## 왼쪽 앱 바

- 자주 쓰는 앱만 왼쪽에 고정하고 나머지는 ‘View more apps’에서 연다. 끌어서 순서를 바꾼다. — [앱 고정](https://support.microsoft.com/en-us/office/pin-an-app-for-easy-access-in-microsoft-teams-3045fd44-6604-4ba7-8ecc-1c0d525e89ec)

## 대화 목록 검색

- 채팅 목록을 이름이나 그룹 이름으로 거른다(2026-12-26, 검색 요약만 확인). — [채팅 목록](https://support.microsoft.com/topic/d1036ef9-8295-41e4-848a-cb92e3431912)

## 앱 알림과 자동 실행

- 관리자가 Intune으로 휴대폰 알림의 제목을 빼고 내용을 “You have a new message”로 바꿀 수 있다. — [Teams 모바일 관리](https://learn.microsoft.com/en-us/intune/app-management/configuration/configure-teams-mobile)

## 안 읽음 표시

조사일 2027-01-02.

- 모바일 하단 채팅에는 빨간 숫자, 대화 목록에는 보라색 점과 굵은 이름을 둔다. — [앱 스토어 화면](https://apps.apple.com/kr/app/id1113153706)
- 2026년 5~6월에 바꿈: 배지 숫자에 들어가는 대화에 보라색 점을 붙이고, 목록의 멘션·중요 표시를 없앤다. — [MC1268911 사본(2차)](https://mc.merill.net/message/MC1268911)
- 알림을 끈 채팅은 배지 숫자에서 뺀다. 숫자는 메시지 수가 아니라 대화 수다. 채팅 목록 위에 모두 읽음이 있다. — [배지 숫자](https://support.microsoft.com/en-us/office/catch-up-with-and-manage-badge-count-activity-in-microsoft-teams-d55a5249-8f72-4f99-9d2a-04fe4b9d68ce)

## 확인 필요

- 원문을 연 뒤 목록 칸이 유지된다는 직접 문장은 없다(‘right pane’ 표현에서 판단).
- 필터 구성은 공식 문서끼리 다르다.
