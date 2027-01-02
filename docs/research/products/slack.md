# Slack

조사일 2026-12-26 · 범위: 앱 알림과 자동 실행(2026-12-30), 메신저(1:1·그룹 DM·채널), 대화방 안 검색(2026-12-26), 알림 목록, 사람 찾기, 내 상태, 프로필(2026-12-26), 워크스페이스 아이콘·이름·도메인 설정, 관리자 감사 로그(2026-12-26). [화면 구성과 업무 도구](#화면-구성과-업무-도구)는 2026-12-13~14 기록을 옮김(재확인 안 함).

## 사람 추가와 그룹 전환

- DM에 사람을 추가하면 새 그룹 DM이 생기고, 넘길 기록 범위를 추가하는 사람이 고른다. — [도움말](https://slack.com/help/articles/1500002969782-Add-people-to-a-direct-message)
- 그룹 DM은 최대 9명, 그 이상은 비공개 채널로 전환(전환 후 새 멤버도 이전 기록을 봄). — [DM](https://slack.com/help/articles/212281468-Understand-direct-messages), [전환](https://slack.com/help/articles/217555437)

## 그룹 대화 이름

- 2026-06부터 그룹 DM에 이름을 붙인다(이전에는 불가). 공개 범위·멤버 변경 시 유지 여부는 확인 못 함. — [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes), [DM](https://slack.com/help/articles/212281468-Understand-direct-messages)

## 나중 참여자의 이전 기록

- 공개 채널은 참여 전에도 전체 기록을 보고 검색한다. — [채널](https://slack.com/help/articles/360017938993-What-is-a-channel)
- 비공개 채널에 추가·재추가된 사람의 이전 기록 열람은 확인 못 함. — [채널 나가기](https://slack.com/help/articles/201375146-Leave-a-channel)

## 나가기

- 채널은 나갈 수 있고(#general 제외), 비공개 채널 퇴장 줄은 관리자가 꺼도 보인다. — [채널 나가기](https://slack.com/help/articles/201375146-Leave-a-channel), [입퇴장 메시지](https://slack.com/help/articles/115002695043-Manage-join-and-leave-messages)
- DM에는 나가기가 없고 닫기(`conversations.close`)만 있다. — [API](https://api.slack.com/methods/conversations.close)

## 퇴사와 비활성 사용자

- 비활성화해도 메시지와 이름·표시 이름·프로필 사진을 지우지 않고 모든 채널에서 뺀다(2026-12-25 재확인). — [비활성화](https://slack.com/help/articles/204475027-Deactivate-a-member)
- 비활성 상대와의 1:1 화면, 그 방에서 초대할 때의 동작은 확인 못 함.

## 공지와 고정

- 공지 기능은 없고 고정(Pins 탭)·캔버스·topic으로 나눈다. 고정·해제 권한 제한은 문서에 없다. — [고정](https://slack.com/help/articles/205239997), [topic](https://slack.com/help/articles/201654083-Set-a-conversation-topic-or-channel-description)
- 탭 편집은 기본 모든 멤버, Channel Manager가 좁힐 수 있다(2024-09 탭 도입). — [고정](https://slack.com/help/articles/205239997)
- 목록 위 공지 배너나 접기 상태는 도움말에서 확인 못 함. — [고정](https://slack.com/help/articles/205239997)

## 메시지 전달

- 대상을 골라 메모와 함께 전달, 2026-04부터 예약 전달. 최대 개수는 문서에 없다. — [전달](https://slack.com/help/articles/203274767-Forward-messages-in-Slack)

## 방별 알림

- 대화별 모든 메시지 / 멘션만 / 뮤트. 전역과 다른 설정은 예외 목록에 모인다. — [대화별 알림](https://slack.com/help/articles/360056534254-Manage-notifications-for-specific-channels-and-direct-messages)
- 뮤트해도 멘션은 숫자 배지로 표시. — [뮤트](https://slack.com/help/articles/204411433-Mute-channels-and-direct-messages)

## 멘션

- `@channel`·`@here`는 6명 이상 채널에서 보내기 전에 확인을 묻고, 사용 역할을 제한할 수 있다. — [전체 멘션](https://slack.com/intl/en-ca/help/articles/202009646-Notify-a-channel-or-workspace), [권한](https://slack.com/help/articles/115004855143-Manage-who-can-notify-a-channel-or-workspace)
- 동명이인은 점선 상자로 표시하고 골라서 확정한다. — [멘션](https://slack.com/help/articles/205240127-Use-mentions-in-Slack)
- 수정으로 추가한 멘션은 알리지 않는다(2차, 구판 미러). — [미러](https://slack1447178842.zendesk.com/hc/en-us/articles/360000562166-Mention-a-member)

## 안 읽은 수와 시스템 메시지

- 채널은 기본 굵게만 표시하고 숫자 배지는 멘션·DM에만. — [대화별 알림](https://slack.com/help/articles/360056534254-Manage-notifications-for-specific-channels-and-direct-messages)
- 입퇴장 줄 표시는 관리자가 정한다. 안 읽음 반영 여부는 확인 못 함. — [입퇴장 메시지](https://slack.com/help/articles/115002695043-Manage-join-and-leave-messages)

## 메시지 메뉴와 수정 삭제

- 마우스를 올리면 반응·스레드·전달, ⋮ 안에 수정·삭제·고정. 동작마다 한 글자 단축키. — [수정·삭제](https://slack.com/help/articles/202395258-Edit-or-delete-messages), [단축키](https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts)
- 수정 기한·삭제 허용은 관리자 정책. — [권한](https://slack.com/help/articles/115004868646-Manage-permissions-for-message-editing-and-deletion-)

## 화면 캡처

- 앱 안 정지 캡처 없음(외부 앱 사용). 대신 화면 녹화 Clips(최대 5분)와 허들 판서. — [Clips](https://slack.com/help/articles/4406235165587-Record-audio-and-video-clips-in-Slack), [허들](https://slack.com/help/articles/4402059015315-Use-huddles-in-Slack), [Markup Hero](https://slack.com/marketplace/A014TEF7TB5-markup-hero-screenshot-annotate)

## 화면 구성과 업무 도구

- 사이드바에서 탐색 막대와 대화 목록을 구분한다. — [사이드바](https://slack.com/intl/ko-kr/help/articles/212596808-사이드바-환경설정-조정)
- 탐색 막대에 둘 항목과 순서를 사용자가 환경설정에서 정한다. 뺀 항목은 ‘More’에 마우스를 올리면 나온다(2026-12-26 확인). — [탐색 막대](https://slack.com/help/articles/212596808-Adjust-your-sidebar-preferences)
- 메시지 표시 방식에서 정보 밀도를 고른다. — [표시 방식](https://slack.com/intl/ko-kr/help/articles/213893898-메시지가-표시되는-방법-변경)
- 리스트: 메시지를 항목으로 추가, 표↔보드 전환, 필터와 보드 이동. — [리스트](https://slack.com/intl/ko-kr/help/articles/27452748828179-Slack%EC%97%90%EC%84%9C-%EB%A6%AC%EC%8A%A4%ED%8A%B8-%EC%82%AC%EC%9A%A9)

## 알림 목록

- PC는 탐색 막대의 Activity를 누르면 대화 목록 자리에 알림 목록이 나오고, 항목을 열면 목록은 그대로 두고 오른쪽에 원문이 열린다. — [화면 읽기 프로그램](https://slack.com/help/articles/360000411963-Use-Slack-with-a-screen-reader)
- 개별 읽음(R)·지우기(C), 여러 개 선택해 모두 읽음, Unreads·Mentions 등 필터. 모바일은 하단 Activity 탭. — [Activity](https://slack.com/help/articles/19693583638803-Get-your-work-done-from-the-Activity-view)
- 2023-08 재설계로 Activity 탭 신설, 2026-05 ‘피드가 아니라 인박스’로 개편. — [재설계](https://slack.com/blog/productivity/a-redesigned-slack-built-for-focus), [인박스 개편](https://slack.com/blog/news/slack-activity-triage-for-notifications)

## 날짜 칸

- 빈 날짜 칸에는 형식 대신 “Select a date” 같은 문구를 두고, 고르면 날짜를 표시한다. 처음 값(`initial_date`)을 미리 넣을 수 있다(2026-12-24 확인). — [Date picker element](https://docs.slack.dev/reference/block-kit/block-elements/date-picker-element)

## 사람 찾기

- People 탭에서 이름, 직함, 팀, 이메일로 찾는다. — [Browse people](https://slack.com/help/articles/360003534892)

## 프로필

- 1:1 대화를 새로 여는 것과 이어서 여는 것을 한 동작으로 처리한다(개발자 문서, 2027-01-02). — [conversations.open](https://docs.slack.dev/reference/methods/conversations.open/)
- 본인이 이름, 표시 이름, 직함, 전화번호, 시간대 등을 고친다. 자물쇠가 붙은 항목은 소유자나 관리자만 고친다. — [프로필 편집](https://slack.com/help/articles/204092246-Edit-your-profile)
- 사진은 512~1024px이고 올릴 때 자른다. 지우기는 PC에서만 된다. — [프로필 사진](https://slack.com/help/articles/115005506003-Upload-a-profile-photo)
- Enterprise는 조직 소유자가 구성원의 사진과 이름 수정을 막을 수 있다. — [조직의 프로필 설정](https://slack.com/help/articles/5836076140691-Manage-profile-settings-in-your-Enterprise-organization)
- 접속 여부는 표시 이름 옆의 점으로, 상태 이모티콘은 따로 보여 준다. 도움말 그림에서 Active는 초록으로 채운 점, Away는 회색 빈 원이다. — [상태](https://slack.com/help/articles/201864558-Set-your-Slack-status-and-availability)

## 내 상태

[status]: https://slack.com/intl/ko-kr/help/articles/201864558-Slack-상태-및-대화-가능-여부-설정
[ooo]: https://slack.com/intl/ko-kr/help/articles/20584016893843-부재-중-상태-설정

- 프로필 사진에서 상태를 바로 쓰거나 제안된 상태를 고르고, 지울 시기를 정한다. 지금 상태는 ‘상태 지우기’로 없앤다. — [상태][status]
- 이모티콘은 이름이 보이는 곳마다 붙고, 전체 내용은 프로필이나 커서를 올렸을 때 보인다. 데스크톱은 30분 동안 쓰지 않으면 자리 비움이 된다. — [상태][status]
- 부재 중이면 이름 옆 표시와 DM 입력칸 위 안내가 나오고, 멘션한 사람에게 부재 메시지를 보여 준다. — [부재 중][ooo]

## 워크스페이스 아이콘과 이름

- 회사가 올린 정사각 아이콘으로 워크스페이스를 구분한다. — [아이콘 등록](https://slack.com/help/articles/204379773-Upload-a-Slack-icon)
- 왼쪽 위 워크스페이스 아이콘을 누르면 로그인한 워크스페이스 목록이 열린다. — [전환](https://slack.com/help/articles/1500002200741-Switch-between-workspaces)

## 워크스페이스 이름과 도메인 설정

- 이름과 주소는 소유자가 ‘Edit workspace’의 ‘Name and URL’에서 바꾼다. — [이름 변경](https://slack.com/help/articles/201663443-Change-your-workspace-or-org-name-and-URL)
- 아이콘은 소유자와 관리자가 올리고 잘라 저장한다. Enterprise 조직은 ‘Name, domain, and icon’ 한 줄에서 함께 바꾼다. — [아이콘 등록](https://slack.com/help/articles/204379773-Upload-a-Slack-icon)
- 이메일 도메인은 ‘Workspace settings > Security > Email domains’에서 확인한다. — [도메인 확인](https://slack.com/help/articles/5513043606547-Claim-and-verify-email-domains)

## 대화방 안 검색

- 열어 둔 대화에서 ⌘F(Windows는 Ctrl+F)로 그 대화 안을 찾는다. 전체 검색에서는 `in:`으로 좁힌다. 모바일 방법과 결과 위치는 확인 못 함. — [Slack 검색](https://slack.com/help/articles/202528808-Search-in-Slack)

## 관리자 감사 로그

- Enterprise 요금제에서 조직 소유자와 감사 로그 관리자만 조직 설정의 ‘Security → Audit logs’에서 본다. 기간, 행동한 사람, 대상, 이벤트로 거르고 최대 2년 보관한다. — [감사 로그](https://slack.com/help/articles/360000394286-Audit-logs-in-Slack)

## 대화 목록 검색

- DM 목록에서 검색이나 필터로 특정 대화를 찾는다(2026-12-26). — [DM](https://slack.com/help/articles/212281468)

## 앱 알림과 자동 실행

- PC와 휴대폰 알림은 기본으로 켜져 있고 미리보기 포함 여부를 고른다. Windows 앱은 창을 닫아도 알림 영역에서 계속 실행하는 것이 기본이며 끌 수 있다. — [알림 설정](https://slack.com/help/articles/201355156-Configure-your-Slack-notifications)
- 지원이 끝난 버전의 PC·모바일 앱에는 업데이트하라는 알림을 띄우고, 업데이트할 때까지 쓸 수 없게 한다. — [지원 기간](https://slack.com/intl/en-au/help/articles/1500001836081-Slacks-deprecation-schedule)
- Enterprise 관리자는 관리하지 않는 휴대폰의 알림에 보일 내용을 제한할 수 있다. — [휴대폰 암호](https://slack.com/help/articles/360033808693)

## 안 읽음 표시

조사일 2027-01-02.

- 모바일 하단 DM과 내 활동에는 보라색 점, 목록의 DM에는 보라색 숫자를 둔다. — [앱 스토어 화면](https://apps.apple.com/kr/app/id618783545)
- 안 읽은 대화는 이름을 굵게 하고, 나를 멘션하면 숫자를 붙인다. 앱 아이콘은 점이 새 소식, 숫자가 DM이나 멘션이다. — [알림 안내](https://slack.com/help/articles/360025446073-Guide-to-Slack-notifications)
- ‘읽지 않음’에서 대화별로 또는 모두 읽음으로 바꾸고 되돌릴 수 있다. — [안 읽은 메시지](https://slack.com/help/articles/226410907-View-all-your-unread-messages)

## 확인 필요

- 사람 추가로 새 그룹 DM이 생겨도 원래 1:1 DM은 남는다.
- 이름 없는 그룹 DM은 나를 뺀 참여자 이름을 나열한다.
- DM 닫기는 숨기기일 뿐이고 새 메시지가 오면 다시 나타난다.
- 고정·topic 변경 시 안내 줄이 남는다.
- 전달 메시지에 원 작성자·원래 채널이 인용 카드로 붙는다.
- 입퇴장 줄은 채널을 안 읽음으로 만들지 않는다.
