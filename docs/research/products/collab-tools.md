# 협업·운영 도구

조사일 2026-12-25 · 범위: 앱 알림과 자동 실행(2026-12-30), 같은 자료를 다른 사람이 먼저 저장했을 때의 동작, 비활성 사용자의 이름, 홈과 내 할 일, 상세 패널과 댓글, 이어서 승인, 팀 구성원과 알림 이유. 문서로만 확인했고 화면은 직접 보지 않았다.

## 동시 수정

- Figma: 다른 속성은 둘 다 남고, 같은 속성은 서버에 마지막으로 도착한 값이 남는다. 안내 창은 글에 없다. — [Figma 블로그](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)
- Linear: 속성마다 나중 값이 남는다(2차). — [Liveblocks](https://www.liveblocks.io/blog/understanding-sync-engines-how-figma-linear-and-google-docs-work)
- Notion 오프라인: 글은 합치고, 선택 속성처럼 글이 아닌 값은 하나만 남는다. 안내 방법은 문서에 없다. — [Notion 도움말](https://www.notion.com/help/use-pages-offline)
- Confluence 9.0(공동 편집을 껐을 때): 겹치지 않으면 합치고, 겹치면 바뀐 위치를 알린 뒤 계속 편집·덮어쓰기·취소 중에서 고른다. 바뀌기 전 값을 보여 주는지는 문서에 없다. — [Atlassian 문서](https://confluence.atlassian.com/conf90/concurrent-editing-and-merging-changes-1425052083.html)
- Shopify 재고 일괄 편집: 창에서 원래 값과 새 값을 나란히 보여 주고 제안 값 저장·입력한 값 저장·취소 중에서 고른다. — [Shopify 변경 기록](https://changelog.shopify.com/posts/prevent-accidental-inventory-overwrite-in-bulk-editor)
- EspoCRM: 창에서 칸마다 내 값·저장된 값·처음 값 중 고른다. 서로 다른 칸이면 묻지 않는다. — [EspoCRM 문서](https://docs.espocrm.com/user-guide/optimistic-concurrency-control/)
- MediaWiki: 별도 화면에 두 글을 나란히 놓고 고른다. — [MediaWiki 도움말](https://www.mediawiki.org/wiki/Help:Paragraph-based_Edit_Conflict_Interface)
- ServiceNow: 칸 옆 아이콘으로 누가 바꿨는지 알리고 내가 쓴 값은 그대로 둔다. — [ServiceNow 문서](https://www.servicenow.com/docs/r/platform-user-interface/t_EditingInForms.html)
- PTC RV&S: 창에 바뀐 내용을 나열하고, 편집 화면에서는 칸 옆 아이콘에 마우스를 올리면 보여 준다. — [PTC 도움말](https://support.ptc.com/help/rvs/r13.5.0.0/en/IntegrityHelp/int-user/client_items_resolving_item_edit_conflicts.mif-2.html)

## 비활성 사용자의 이름

- Jira: 이슈의 담당자 이름을 유지하고 비활성 표시를 붙이는 것이 기대 동작이다(2022-06-30 수정된 오류 기록). — [JRACLOUD-74382](https://jira.atlassian.com/browse/JRACLOUD-74382)
- Asana: 댓글의 이름은 남고 누를 수 없으며 사진은 없어진다(2차). 공식 도움말은 확인 못 함. — [커뮤니티 202645](https://forum.asana.com/t/202645)

## 홈과 내 할 일

- Notion: 사이드바의 홈에서 확인이 필요한 페이지와 할 일을 보여 준다. — [Notion 도움말](https://www.notion.com/help/home-and-my-tasks)
- Asana: 홈의 ‘My tasks’에 내가 맡은 일을 모으고 예정·지남·완료로 본다. — [Asana 소개](https://asana.com/features/project-management/home)

## 상세 패널과 업무 댓글

- Notion: 데이터베이스 항목을 화면 오른쪽에 열고(side peek) 왼쪽 목록은 계속 보고 누를 수 있다. — [Notion 변경 기록](https://www.notion.com/releases/2022-07-20)
- Asana: 댓글은 업무 상세 아래에 두고 협업 참여자 모두에게 알린다. 담당자는 자동으로 참여한다(검색 요약만 확인). — [Asana 도움말](https://help.asana.com/s/article/task-comments-and-attachments)

## 이어서 승인

- SAP Fiori 승인 앱: 처리한 문서는 목록에서 빠지고 다음 문서가 선택되며 완료 메시지가 나온다(검색 요약만 확인). — [SAP 설계 지침](https://experience.sap.com/fiori-design-web/v1-32/approval-app)

## 팀 구성원과 알림 이유

- GitHub: 상위 팀의 Members 탭에서 하위 팀 구성원까지 본다. — [About teams](https://docs.github.com/en/organizations/organizing-members-into-teams/about-teams)
- GitHub: 알림마다 받은 이유를 이름표로 보여 준다. — [About notifications](https://docs.github.com/en/subscriptions-and-notifications/concepts/about-notifications)

## 앱 알림과 자동 실행

- 플로우: 알림에 모두 표시, 보낸 사람만, 모두 숨김 중에서 고른다. — [푸시 알림 내용 숨기기](https://support.flow.team/ko/flow/hide-push)
- Apple: 암호화해 보낸 알림을 기기에서 풀어 표시하는 방법을 제공한다. — [알림 내용 바꾸기](https://developer.apple.com/documentation/usernotifications/modifying-content-in-newly-delivered-notifications)
- Firebase: 대화 메시지처럼 민감한 내용은 서버에서 암호화하고 앱에서 풀도록 권한다. — [메시지 암호화](https://firebase.google.com/docs/cloud-messaging/encryption)

## 알림 이어 불러오기

- Jira: 안 읽은 알림이 60건이어도 20건쯤만 나오고 ‘모두 읽음’이 그 20건에만 적용된다는 버그가 신고돼 고쳐졌다(2024-11 해결). — [JRACLOUD-85017](https://jira.atlassian.com/browse/JRACLOUD-85017)
- Jira: 며칠 전 알림부터 스크롤로도 볼 수 없다는 신고가 열려 있다(2026-12-31 확인). 공식 도움말에는 이어 불러오는 방법이 없다. — [CLOUD-13021](https://jira.atlassian.com/browse/CLOUD-13021)
- GitLab: 접근성 문제로 자동 이어 받기 부품을 새로 쓰지 말고 ‘더 보기’나 페이지 나누기로 바꾸라고 안내한다. — [Infinite scroll](https://design.gitlab.com/components/infinite-scroll)

## 안 읽음 표시

조사일 2027-01-02.

- **Lark** 메일 알림을 켜면 메일 아이콘에 안 읽은 수를 빨간 숫자로 붙인다. — [메일 알림](https://www.larksuite.com/hc/en-US/articles/360047316334)
