# LINE (LINE Design System)

조사일 2026-12-18 · 범위: LINE Design System(LDS) 공개 원칙과 UX·컴포넌트 문서. 문서 갱신일은 2020~2021이며 이후 개정은 확인 못 함.

## 원칙

- Clear primary tasks: 주요 작업은 깊이 생각하지 않고 직관적으로 쓰게 설계한다. — [Design Principle](https://designsystem.line.me/about/design-principle-en)
- LINE Voice: “Avoid over-explaining with technical jargon”, “Buttons are the user's voice”. — [LINE Voice](https://designsystem.line.me/about/line-voice-en)

## 확인 창과 삭제

- 만드는 작업은 기본적으로 확인을 생략한다. 예외는 대기가 길 때, 되돌릴 수 없을 때, 특수 조작, 개인정보·인증. — [Confirmation](https://designsystem.line.me/LDSM/ux/confirmation-ex-en)
- 삭제는 중요도별로 다이얼로그·액션시트·토스트를 쓰고, 중요한 삭제에는 복원할 수 없다는 문구를 넣는다. 확인 창 대신 되돌리기를 쓰라는 규칙은 없다. — [Delete](https://designsystem.line.me/LDSM/ux/delete-ex-en)

## 피드백과 알림

- 피드백은 결과가 화면에서 바로 보이지 않을 때만 준다. — [Feedback](https://designsystem.line.me/LDSM/ux/feedback-ex-en)
- 토스트는 한 번에 하나, 문구 최소화. 스낵바는 최대 3줄, 3초 후 사라지고 액션 버튼을 둔다. — [Toast](https://designsystem.line.me/LDSM/components/toast-ex-en), [Snackbar](https://designsystem.line.me/LDSM/components/snackbar-ex-en)

## 툴팁과 보조 문구

- 툴팁은 UI만으로 알아볼 수 없는 기능에만, 3줄 이하, 페이지당 1개, 자동 삭제 금지. — [Tooltip](https://designsystem.line.me/LDSM/components/tooltip-ex-en)
- 입력칸 보조 문구는 추가 설명이 필요할 때만 쓰는 선택 요소다. — [Inputs](https://designsystem.line.me/LDSM/components/input-ex-en)

## 버튼과 빈 상태

- 팝업 버튼은 1~2단어의 구체적인 동작형 레이블로 쓴다. — [Popup](https://designsystem.line.me/LDSM/components/popup-ex-en)
- 빈 상태 설명은 기대 행동을 짧게, 버튼은 1개를 권장한다. — [Empty](https://designsystem.line.me/LDSM/components/empty-ex-en)

## 검색

2026-12-26 확인.

- 채팅 목록 위 검색 칸에서 채팅방·메시지·친구·그룹을 함께 찾는다. 대화방 안은 방 위쪽 아이콘으로 찾는다. — [검색](https://help.line.me/line/desktop/?lang=en&contentId=20005810)

## 확인 필요

- LDS Onboarding 페이지는 외부 공개본이 없어 확인 못 함.
