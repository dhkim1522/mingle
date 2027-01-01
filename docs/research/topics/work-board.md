# 대화에서 업무 만들기와 업무 보드

조사일 2026-12-18 · 범위: 메시지를 업무로 남기기, 보드·표 보기, 최근 업데이트 표시(2026-12-25), 지난 마감 표시(2026-12-27). 2026-12-13~14 제품 요구사항의 비교와 결정을 옮김.

| 항목 | 네이버웍스 | Slack | 밍글 현재 | 판단 |
| --- | --- | --- | --- | --- |
| 메시지를 업무로 | 프로젝트 업무에 담고 원래 대화로 이동 [근거](../products/naverworks.md#메시지와-업무-연결) | 리스트 항목으로 추가 [근거](../products/slack.md#화면-구성과-업무-도구) | [할 일과 프로젝트](../../product/policies.md#5-할-일과-프로젝트) | 확정: 대화에 없던 팀원도 업무를 본다. 작성자가 입력한 내용만 넣고 저장 전 공개 범위를 보여 준다. 원문은 대화방 권한을 따른다 |
| 보드와 캘린더 | 보드·타임라인 [근거](../products/naverworks.md#메시지와-업무-연결) | 표↔보드 전환, 필터·보드 이동 [근거](../products/slack.md#화면-구성과-업무-도구) | [캘린더와 보드](../../product/policies.md#6-캘린더와-보드) | 확정: 팀을 만들면 바로 보드와 캘린더, 두 보기에서 같은 업무, 프로젝트 없이 첫 카드 |
| 최근 업데이트 표시 | 일정 하단에 생성자와 최근 업데이트한 사람·일시 [근거](../products/naverworks.md#일정의-수정-표시) | 조사 안 함 | 업무는 위에 작성자, 회사 일정은 위에 등록한 사람만 표시 | 확정: 업무·팀 일정·회사 일정의 맨 아래에 최근 업데이트와 생성자를 같은 문구로 둔다. 수정 내용까지 보는 화면은 만들지 않는다. Notion은 마지막 편집자와 시각을 [속성](https://www.notion.com/help/database-properties)으로 자동 기록한다(화면 위치는 확인 못 함) |

## 지난 마감 표시

2026-12-27 조사. 이용자 포럼 글의 검색 요약만 봤고 제품 화면은 확인하지 못했다.

- **Trello** 마감이 지나고 완료하지 않은 카드의 날짜가 붉게 바뀐다. — [Atlassian 커뮤니티](https://community.atlassian.com/forums/Trello-questions/Stop-the-Trello-due-dates-from-updating-when-the-date-passes/qaq-p/931048)
- **Asana** 지난 업무의 날짜가 붉다. — [Asana 포럼](https://forum.asana.com/t/control-due-date-colors/65671)
- **Jira** 보드 카드에 마감일을 켜면 지난 날짜에 붉은 배지가 붙는다. 완료한 업무에도 남는다는 불편이 있다. — [Atlassian 커뮤니티](https://community.atlassian.com/forums/discussion/3316307/no-colored-overdue-due-date)

확정(2026-12-27): 보드 카드에 홈과 같은 ‘N일 지남’ 라벨을 붙이고 완료한 업무에는 붙이지 않는다.

## 보드에서 빠진 완료 업무와 목록 보기

2027-01-01 조사. 관련 이슈: [#293](https://github.com/dhkim1522/mingle/issues/293)

- **네이버웍스** 프로젝트 업무를 목록, 보드, 타임라인으로 본다. ‘내 업무’에서는 미완료 업무만 거를 수 있다(도움말 요약으로 확인). — [뷰 유형](https://help.worksmobile.com/ko/?p=396889), [내 업무 뷰](https://help.worksmobile.com/ko/?p=397229)
- **Linear** 거의 모든 화면을 목록과 보드로 바꿔 본다. 팀의 전체 이슈 화면에는 완료한 이슈도 나오고, 오래된 것은 보관함으로 간다. 백로그는 아직 시작하지 않은 새 이슈의 기본 상태다. — [보드](https://linear.app/docs/board-layout), [팀 화면](https://linear.app/docs/default-team-pages)
- **Jira** 완료 칸에서 빠진 업무는 그 칸의 ‘완료 업무 모두 보기’로 연다(도움말 요약으로 확인). — [팀 관리형 시작하기](https://support.atlassian.com/jira-software-cloud/docs/get-started-with-team-managed-projects/)
- **Asana** 보드를 미완료, 완료, 전체로 거른다(2017년 글). — [보드 필터](https://asana.com/inside-asana/filter-tasks-asana-boards.md)
- **GitHub Projects** 표, 보드, 로드맵으로 본다. 보관한 항목은 보기에서 빠지고 ‘Archived items’에서 복원한다. — [보기 바꾸기](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/changing-the-layout-of-a-view), [보관](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project)
- **Trello** 보관한 카드는 보드 메뉴의 ‘Archived items’에서 찾는다. — [보관](https://support.atlassian.com/trello/docs/archiving-and-deleting-cards/)

확정(2027-01-01): 업무에 ‘목록’ 보기를 더하고, 완료한 지 14일이 지난 업무는 보드에서 빼 목록으로 이어 준다. 백로그와 대시보드는 두지 않는다. [#335](https://github.com/dhkim1522/mingle/issues/335)

### 보드 카드에서 라벨의 위치

2027-01-01 조사. 공식 페이지의 예시 화면을 보고 확인했다. 지금 제품과 다를 수 있다.

- **Jira** 제목 → 에픽 라벨 → 업무 번호와 담당자. — [칸반 템플릿](https://www.atlassian.com/templates/details/kanban-board)
- **Linear** 카드 모형에서 제목(오른쪽에 담당자) → 라벨. 프로젝트 보드의 카드도 제목이 첫 줄이다. — [보드](https://linear.app/docs/board-layout)
- **네이버웍스** 제목 → 담당자 → 분류 라벨 → 상태. — [프로젝트 소개](https://naver.worksmobile.com/products/naver-works/project/)
- **Trello** 라벨 → 제목 → 날짜와 담당자. 라벨이 없으면 제목이 첫 줄로 올라온다. — [가이드](https://trello.com/guide/create-project)
