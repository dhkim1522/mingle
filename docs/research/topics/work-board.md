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
