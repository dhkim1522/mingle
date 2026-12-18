# Slack

- 조사일: 2026-12-18
- 범위: 메신저(1:1·그룹 DM·채널)의 사용자 동작. [화면 구성과 업무 도구](#화면-구성과-업무-도구)는 2026-12-13~14에 기록한 내용을 옮겼고 이번에 다시 열어 보지 않았다.
- 출처: [Slack 도움말](https://slack.com/help)과 [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes). 지역판(en-ca·en-gb·en-fi 등)마다 신·구판 문구가 섞여 있어 판 차이를 따로 적었다.

## 사람 추가와 그룹 전환

- DM은 1:1이거나 최대 9명이 참여하는 그룹 DM이다. “up to nine people” — [Understand direct messages](https://slack.com/help/articles/212281468-Understand-direct-messages)
- DM에 사람을 추가하면 새 그룹 DM이 생긴다. 추가하는 사람이 “Include conversation history” 범위를 고르고, 고른 기록만 새 그룹 DM으로 옮겨진다. — [Add people to a direct message](https://slack.com/help/articles/1500002969782-Add-people-to-a-direct-message)
  - 데스크톱: 헤더의 이름 → Add people → Next → 기록 포함 선택 → Done. 모바일도 같은 흐름이다. 추가하면 해당 대화에 안내 메시지가 남는다. — [en-fi 판](https://slack.com/intl/en-fi/help/articles/1500002969782-Add-more-people-to-a-group-direct-message)
  - 기록 포함 선택지의 구체 항목(전체·최근 N일 등): 확인 못 함.
  - 구판은 “start a new DM without the previous conversation's history”였다(2차, 검색 요약. 원문은 현행판으로 바뀌어 직접 확인 못 함).
- 10명 이상이면 그룹 DM을 비공개 채널로 옮긴다. 헤더 → Settings → Change to a private channel. 비공개 채널 생성 권한이 필요하고 전환 후 새로 추가된 사람은 DM 시절 메시지·파일을 본다. — [Convert a group DM to a private channel](https://slack.com/help/articles/217555437)
  - 외부(Slack Connect) 사람이 있는 DM은 전환할 수 없다. — [en-gb 판](https://slack.com/intl/en-gb/help/articles/217555437-Convert-a-group-direct-message-to-a-private-channel)
- 2026-07: AI 에이전트를 멘션한 DM을 현재 멤버와 기록을 포함한 새 비공개 채널로 바꾸는 기능이 추가됐다. — [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes)

## 그룹 대화 이름

- 2026-06부터 그룹 DM에 이름을 붙일 수 있다(“you can now give a name to any group DM”). 이전에는 이름을 붙일 수 없었다. — [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes)
- 헤더의 멤버 이름 → 연필 아이콘 → Save. 모든 멤버와 게스트, 모든 요금제. — [Understand direct messages](https://slack.com/help/articles/212281468-Understand-direct-messages)
- 이름이 모두에게 보이는지, 지정 시 안내가 남는지, 멤버가 바뀌면 이름이 유지되는지: 확인 못 함.

## 나중 참여자의 이전 기록

- 그룹 DM: 사람을 추가할 때 넘길 기록 범위를 고르고 새 그룹 DM이 생긴다([위 절](#사람-추가와-그룹-전환)).
- 공개 채널: 워크스페이스 멤버(게스트 제외)는 참여 전에도 내용을 보고 검색한다. — [What is a channel](https://slack.com/help/articles/360017938993-What-is-a-channel)
  - 공식 블로그: 새로 온 사람은 “the full conversation history of your company's public channels”에 접근한다. — [Slack 블로그](https://slack.com/blog/collaboration/joining-a-project-in-slack)
- 비공개 채널: 기존 멤버가 추가해야 들어온다. 추가된 사람이 이전 기록 전체를 보는지: 확인 못 함.
- 비공개 채널을 나가면 메시지·파일이 내 검색에서 빠지고, 다른 멤버가 다시 추가해야 들어온다. 다시 추가된 뒤 이전 기록이 보이는지: 확인 못 함. — [Leave a channel](https://slack.com/help/articles/201375146-Leave-a-channel)
- 게스트를 비공개 채널에 초대할 때 이전 기록을 숨기면 새 채널이 생긴다(공식 블로그 요약 기준, 원문 문장은 직접 확인 못 함). — [Slack 블로그](https://slack.com/blog/collaboration/what-to-post-where-in-slack)

## 나가기

- 채널: 헤더의 채널 이름 → Leave channel 또는 `/leave`. #general은 아무도 나갈 수 없다. Single-Channel Guest는 나갈 수 없다. — [Leave a channel](https://slack.com/help/articles/201375146-Leave-a-channel)
- 기본 설정에서는 “left the channel” 줄이 남는다. 관리자가 끄면 공개 채널 퇴장은 숨지만 비공개 채널 퇴장은 계속 보인다. — [Manage join and leave messages](https://slack.com/help/articles/115002695043-Manage-join-and-leave-messages)
- 사용자가 고르는 조용히 나가기: 도움말에 없다.
- 1:1·그룹 DM에는 나가기 절차가 없다. API에는 DM을 닫는 `conversations.close`만 있다. — [conversations.close](https://api.slack.com/methods/conversations.close)
- 외부 조직과의 DM은 Remove connection으로 끝낸다. “The DM will be archived, but you'll still be able to view the messages and files.” — [End direct messages with people from other organizations](https://slack.com/help/articles/1500002870102-End-direct-messages-with-people-from-other-organizations)
- 사이드바 기본 필터 Active only는 30일간 활동 없는 대화를 숨긴다. — [Adjust your sidebar preferences](https://slack.com/help/articles/212596808-Adjust-your-sidebar-preferences)

## 퇴사와 비활성 사용자

- 비활성화해도 알림이 가지 않고 메시지·파일은 지우지 않는다. 모든 채널에서 빠지고 로그인할 수 없다. — [Deactivate a member](https://slack.com/help/articles/204475027-Deactivate-a-member)
- 관리자가 프로필 정보를 삭제하면 `@deactivateduser`로 보이고 메시지는 남는다. — [Delete profile information](https://slack.com/help/articles/360000360443-Delete-profile-information-from-Slack)
- 다시 활성화하면 예전 메시지에 접근하지만 채널에는 다시 추가되지 않는다. — [Reactivate a member's account](https://slack.com/help/articles/360002061747-Reactivate-a-members-account)
- 비활성 사용자와의 1:1 화면, 비활성 사용자가 있는 그룹 DM에 사람을 추가할 때의 동작: 확인 못 함.

## 공지와 고정

Slack에는 ‘공지’ 기능이 따로 없다. 고정(pin), 탭, 채널 캔버스, topic이 그 역할을 나눈다.

- 고정: 메시지 ⋮ → Pin to channel(DM은 Pin to this conversation). 고정한 메시지는 헤더 아래 Pins 탭에 모인다. 단축키 `P`. — [Pin messages](https://slack.com/help/articles/205239997)
  - 고정·해제 권한 제한은 도움말에 없다.
  - 개수: 구판은 “A maximum of 100 messages can be pinned”였고 현행판에는 개수 언급이 없다. — [en-ca 판](https://slack.com/intl/en-ca/help/articles/205239997-Pin-messages-and-bookmark-links)
  - 다른 사람이 고정한 항목을 해제하면 Slackbot이 알린다는 구판 문구가 있다(2차, 검색 요약). 현재 동작: 확인 못 함.
- 탭(2024-09 도입): 모든 채널·DM 상단에 메시지·고정·북마크·워크플로 탭이 생겼다. 탭은 최대 15개. Channel Manager가 탭 편집을 자신만 하도록 바꿀 수 있다(기본은 모든 멤버·게스트). — [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes), [Pin messages](https://slack.com/help/articles/205239997)
- 채널 캔버스: 탭에서 “Show canvas by default”를 고르면 첫 방문과 새 내용이 있을 때 자동으로 열린다. 편집 권한은 채널의 글쓰기 권한을 따른다. — [Use a canvas](https://slack.com/help/articles/203950418-Use-a-canvas-in-Slack), [Channel canvases](https://slack.com/help/articles/21290478840979-Feature-change-notice--Channel-canvases)
- topic: 헤더에 보이는 최대 250자 문구. 글쓰기 권한이 있는 멤버가 바꾸고 Channel Manager가 제한할 수 있다. DM에도 달 수 있다. — [Set a conversation topic](https://slack.com/help/articles/201654083-Set-a-conversation-topic-or-channel-description)
- 메시지 목록 위를 덮는 공지 배너나 접기·숨기기 상태는 도움말에 없다.
- 고정한 사람이 나가거나 비활성화되면: 확인 못 함.

## 메시지 전달

- 메시지 → Forward message → 대상 선택 → 메모(선택) → Forward. 모바일은 길게 눌러 전달. 단축키 `F`. 모든 요금제, 모든 멤버·게스트. — [Forward messages](https://slack.com/help/articles/203274767-Forward-messages-in-Slack)
- 2026-04부터 전달을 예약할 수 있다. — [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes)
- 대상 최대 개수, 원문 표시 방식, 첨부 포함 여부: 도움말에 없다(확인 못 함).
- 비공개 대화 원문은 링크를 붙여 넣을 때 Show message / Only show link 중에서 고른다. — [Forward messages](https://slack.com/help/articles/203274767-Forward-messages-in-Slack)
  - 구판의 “can only be shared in their original conversations” 제한(2차, 검색 요약)이 현재도 적용되는지: 확인 못 함.

## 방별 알림

- 2025-12부터 전역 설정은 “all new messages”와 “only mentions and direct messages” 둘 중 하나다. — [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes)
- 대화별: 종 아이콘 → All new posts / Just mentions, 고급 옵션에 Badge every unread message 등이 있다. 전역과 다른 설정은 “Exceptions to the defaults” 목록에 모인다. 대상은 채널과 3명 이상 그룹 DM. — [Manage notifications for specific channels and DMs](https://slack.com/help/articles/360056534254-Manage-notifications-for-specific-channels-and-direct-messages)
- 끄기는 뮤트다(1시간·내일까지 임시 뮤트 가능). 뮤트한 대화도 “Numbered badges will appear next to conversations if you're mentioned”. — [Mute channels and DMs](https://slack.com/help/articles/204411433-Mute-channels-and-direct-messages)
- 키워드 알림, 알림 시간대 스케줄이 있다. — [Configure your Slack notifications](https://slack.com/intl/en-fi/help/articles/201355156-Configure-your-Slack-notifications)

## 멘션

- `@` 뒤 이름을 입력하거나 목록에서 고른다. 표시 이름이 겹치면 점선 상자가 보이고 물음표를 눌러 사람을 고른다. — [Use mentions](https://slack.com/help/articles/205240127-Use-mentions-in-Slack)
- 대화에 없는 사람 멘션: 공개 채널은 그 사람에게 알림이 가고, 비공개 채널은 초대하기 전까지 알림도 열람도 없다. — 같은 문서
- 수정으로 멘션을 추가하면 알림이 가지 않는다는 구판 문구가 있다(2차, 도움말 미러). — [Mention a member 미러](https://slack1447178842.zendesk.com/hc/en-us/articles/360000562166-Mention-a-member)
- 전체 멘션: `@channel` 채널 전원, `@here` 활동 중인 사람, `@everyone` #general 전원. 6명 이상 채널에서는 보내기 전에 확인을 묻고 관리자가 끌 수 있다. 1만 명 이상이면 소유자·관리자만 `@channel`·`@here`를 쓴다. 스레드 안에서는 알리지 않는다. — [Notify a channel or workspace](https://slack.com/intl/en-ca/help/articles/202009646-Notify-a-channel-or-workspace)
- 전체 멘션 사용 역할은 소유자가 정한다(기본은 모든 멤버). — [Manage who can notify a channel](https://slack.com/help/articles/115004855143-Manage-who-can-notify-a-channel-or-workspace)
- 멘션된 메시지를 삭제할 때 알림 처리, 자동완성 순서: 확인 못 함.

## 안 읽은 수와 시스템 메시지

- 입장·퇴장 줄은 기본으로 보인다. 관리자가 끄면 20명 넘는 공개 채널의 입장, 공개 채널 퇴장, 계정 비활성화 줄이 숨는다. 비공개 채널 입장·퇴장은 끄더라도 보인다. — [Manage join and leave messages](https://slack.com/help/articles/115002695043-Manage-join-and-leave-messages)
- 채널 기본은 새 메시지를 굵게만 표시하고 숫자 배지는 멘션·DM에 붙인다. 대화별로 Badge every unread message를 켤 수 있다. — [Manage notifications for specific channels and DMs](https://slack.com/help/articles/360056534254-Manage-notifications-for-specific-channels-and-direct-messages)
- `U`로 메시지부터 안 읽음으로 되돌린다. — [Keyboard shortcuts](https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts)
- 입장·퇴장 줄이 안 읽음 표시에 잡히는지: 확인 못 함.

## 메시지 메뉴와 수정 삭제

- 데스크톱에서 마우스를 올리면 이모지 3개, 반응 추가, 스레드 답장, 전달, ⋮ 더보기가 나온다. ⋮에는 수정·삭제·고정 등이 있다. — [Emoji and reactions](https://slack.com/help/articles/202931348-Use-emoji-and-reactions), [Threads](https://slack.com/help/articles/115000769927-Use-threads-to-organize-discussions), [Edit or delete messages](https://slack.com/help/articles/202395258-Edit-or-delete-messages)
- 키보드: 메시지 메뉴는 Mac `Tab M`, Windows 메뉴 키로 연다. 한 글자 단축키 R 반응, T 스레드, E 수정, Delete 삭제, F 전달, P 고정, U 안 읽음 등. — [Navigate Slack with your keyboard](https://slack.com/help/articles/115003340723-Navigate-Slack-with-your-keyboard), [Keyboard shortcuts](https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts)
- 수정 가능 시간은 Owner·Admin이 “any time, never, or up to a certain timeframe”으로 정한다. 삭제 허용 여부도 역할별로 정한다. — [Manage permissions for message editing and deletion](https://slack.com/help/articles/115004868646-Manage-permissions-for-message-editing-and-deletion-)
- 삭제는 영구적이다. Owner·Admin은 자신이 속한 채널·그룹 DM에서 다른 사람 메시지를 지운다. Unsend는 데스크톱에만 있다. — [Edit or delete messages](https://slack.com/help/articles/202395258-Edit-or-delete-messages)

## 화면 캡처

- 앱 안 정지 화면 캡처·편집 기능은 도움말과 업데이트 기록에 없다. 마켓플레이스의 외부 앱이 맡는다. — [Markup Hero](https://slack.com/marketplace/A014TEF7TB5-markup-hero-screenshot-annotate), [Awesome Screenshot](https://slack.com/apps/AHC7SJESU-awesome-screenshot)
- 화면 녹화 Clips: 최대 5분, 모든 요금제. 2025-09 자막, 2026-08 미니 플레이어, 2026-12 Attach 메뉴로 이동. — [Record clips](https://slack.com/help/articles/4406235165587-Record-audio-and-video-clips-in-Slack), [업데이트 기록](https://slack.com/help/articles/115004846068-Slack-updates-and-changes)
- 허들 화면 공유 중 참가자가 화면 위에 그린다(Mac·Windows). — [Use huddles](https://slack.com/help/articles/4402059015315-Use-huddles-in-Slack)
- 이미지는 한 번에 10개까지 첨부한다. — [Add files](https://slack.com/help/articles/201330736-Add-files-to-Slack)
- 캡처용 단축키는 없다. — [Keyboard shortcuts](https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts)

## 그 밖의 패턴

- Channel Manager: 채널을 만든 사람이 자동으로 맡고 보관, 사람 추가, topic 변경, 탭 편집을 제한할 수 있다. — [Understand Channel Managers](https://slack.com/help/articles/8328303095443-Understand-Channel-Managers-in-Slack)
- 사이드바는 사용자 섹션으로 정리한다. — [Organize your sidebar](https://slack.com/help/articles/360043207674-Organize-your-sidebar-with-custom-sections)

## 화면 구성과 업무 도구

- [사이드바 환경설정](https://slack.com/intl/ko-kr/help/articles/212596808-사이드바-환경설정-조정)에서 탐색 막대와 대화 목록을 구분한다.
- [메시지 표시 방식](https://slack.com/intl/ko-kr/help/articles/213893898-메시지가-표시되는-방법-변경)에서 정보 밀도를 고른다.
- [Slack 리스트](https://slack.com/intl/ko-kr/help/articles/27452748828179-Slack%EC%97%90%EC%84%9C-%EB%A6%AC%EC%8A%A4%ED%8A%B8-%EC%82%AC%EC%9A%A9)는 메시지를 항목으로 추가하고 표와 보드 사이를 전환한다. 필터와 보드 이동을 제공한다.

## 확인 필요

문서로 확인하지 못하고 기억에만 있는 내용이다. 사실로 쓰기 전에 확인한다.

- 사람을 추가해 새 그룹 DM이 생긴 뒤에도 원래 1:1 DM이 그대로 남는다.
- 이름 없는 그룹 DM은 나를 뺀 참여자 이름을 쉼표로 잇고, 넘치면 말줄임으로 보인다.
- 비공개 채널에 추가되거나 다시 추가된 사람은 이전 기록 전체를 본다.
- 사이드바의 Close conversation(DM 닫기)은 숨기기만 하고 새 메시지가 오면 다시 나타난다.
- 비활성 사용자와의 1:1은 입력창 대신 보낼 수 없다는 안내가 뜨고 기록은 읽힌다.
- 고정하거나 topic을 바꾸면 채널에 안내 줄이 남는다. 고정한 사람이 나가도 고정은 유지된다.
- 전달 대상에 여러 사람을 넣으면 그 사람들과의 그룹 DM 하나로 간다. 전달 메시지에는 원 작성자·원래 채널·시각이 인용 카드로 붙는다.
- 뮤트한 채널의 멘션도 휴대폰 알림이 온다.
- 멘션된 메시지를 삭제하면 Activity·알림에서 원문이 사라진다.
- 입장·퇴장 줄은 채널을 안 읽음(굵게)으로 만들지 않는다.
- 도구 막대 순서는 이모지·반응 추가·스레드·전달·나중에 보기·⋮이다. ⋮에 Mark unread, Remind me, Copy link가 있다. 수정한 메시지에 “(edited)”, 답장이 있는 삭제 메시지에 삭제 자리표시가 남는다.
- 클립보드 이미지 붙여넣기가 된다.
