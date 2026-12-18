# 설명 문구 최소화

조사일 2026-12-18 · 범위: 화면 안 설명 문구를 줄이는 방법과 남기는 경우. 근거는 각 서비스 파일의 해당 절. 밍글 기준은 [제1원칙 판단 기준](../../working-agreements.md#제1원칙--가볍고-간결한-인터페이스)(소유자 확정 2026-12-18).

## 설명 대신 쓰는 방법

| 방법 | 토스 | LINE·카카오 | 해외 기준 | 밍글 기준 |
| --- | --- | --- | --- | --- |
| 사용자 언어로 이름 짓기 | 내 문서함 → 주민센터-증명서 떼기 [근거][t-name] | 고객 언어 15개 분류 [근거][kb-default], 전문 용어로 과잉 설명 금지 [근거][l-p] | 아이콘에 글자 레이블 [근거][g-nng] | 1단계: 구조·이름 |
| 기본값·입력 없애기 | 은행 추천, 자동 입력(마감 놓침 40%→5%) [근거][t-name] | 종료일 지정 안 함 기본값 [근거][kb-default] | 합리적 기본값 [근거][g-apple] | 1단계: 기본값 |
| 익숙한 방식 | 튜토리얼 실패 → 탭 UI로 열람 4배 [근거][t-ui] | 기존 앱과 같은 경험 [근거][kb-same] | 표준 컴포넌트 사용법 설명 금지 [근거][g-apple] | 1단계: 익숙한 방식(카카오톡·슬랙 수준) |
| 결과를 말하는 버튼 | “30초 광고 보기”, 다음 행동 예측 불가 CTA 금지 [근거][t-btn] | 1~2단어 동작형 버튼 [근거][l-btn] | 구체적 버튼명, 중요 문구는 버튼에 [근거][g-apple], [근거][g-win] | 2단계 |
| 미리보기 | 결과 미리보기로 완료율 +67%, 예시 표시 필요 [근거][t-btn] | — | — | 2단계 |
| 경고 대신 되돌리기 | 공식 근거 확인 못 함 [근거][t-check] | 되돌리기 규칙 없음, 만드는 작업은 확인 생략 [근거][l-confirm] | 흔하고 되돌릴 수 있으면 알림 금지, Undo [근거][g-apple], [근거][g-m3], [근거][g-etc] | 3단계 |
| 튜토리얼·코치마크 대신 | 코치마크 없이 플로팅 카드(CTR·CVR 약 3배) [근거][t-coach] | 툴팁은 페이지당 1개 [근거][l-tip] | 튜토리얼 효과 없음(70명 실험) [근거][g-nng] | 쓰지 않음 |

## 남기는 설명

| 경우 | 토스 | LINE·카카오 | 해외 기준 | 밍글 기준 |
| --- | --- | --- | --- | --- |
| 되돌릴 수 없음 | — | 중요한 삭제에 복원 불가 문구 [근거][l-confirm] | 경고 버튼과 확인 단계 [근거][g-gov] | 남김 |
| 예상보다 넓게 공개됨 | “나만 볼 수 있는 메모” 한 줄 [근거][t-keep] | — | 결과와 되돌리는 방법 알림 [근거][g-m3] | 남김 |
| 결과가 내 화면에 안 보임 | — | 결과가 보이지 않을 때만 피드백 [근거][l-fb], 처리 시점 유의사항 [근거][kb-keep] | — | 남김 |
| 요청하는 이유 | 인증 이유를 넣은 안만 승리, 요청 시점에 이유 [근거][t-keep] | 개인정보·인증 요청은 확인 [근거][l-confirm] | — | 남김 |
| 실패 이유와 해결 | 실패 이유 안내로 인증 통과율 약 15%↑ [근거][t-err] | — | — | 남김 |
| 법·보안 의무 | 약관은 줄이지 않고 읽히게(전환 +4.6%p) [근거][t-keep] | — | 법적 결과는 경고 문구 [근거][g-gov] | 남김 |
| 실제 오해 확인 | 메모 오해 100건 중 5~10건 [근거][t-keep] | NFC 실패 후 가이드 추가 [근거][kb-keep] | 리서치로 필요가 확인될 때만 [근거][g-gov] | 남김 |
| 레이블·접근 가능한 이름 | — | — | 입력엔 레이블 필수, 과한 안내도 해로움 [근거][g-wcag] | 설명으로 보지 않고 유지 |
| 빈 상태 | 빈 화면에 이유 [근거][t-keep] | 기대 행동 짧게, 버튼 1개 [근거][l-btn] | — | 짧은 문구 유지 |

[t-name]: ../products/toss.md#이름과-기본값
[t-ui]: ../products/toss.md#질문과-익숙한-ui
[t-btn]: ../products/toss.md#결과를-말하는-버튼과-미리보기
[t-coach]: ../products/toss.md#코치마크-대신
[t-err]: ../products/toss.md#오류와-경고
[t-keep]: ../products/toss.md#남긴-설명
[t-check]: ../products/toss.md#확인-필요
[l-p]: ../products/line.md#원칙
[l-confirm]: ../products/line.md#확인-창과-삭제
[l-fb]: ../products/line.md#피드백과-알림
[l-tip]: ../products/line.md#툴팁과-보조-문구
[l-btn]: ../products/line.md#버튼과-빈-상태
[kb-default]: ../products/kakaobank.md#기본값과-사용자-언어
[kb-same]: ../products/kakaobank.md#익숙한-경험
[kb-keep]: ../products/kakaobank.md#남긴-설명
[g-gov]: ../products/design-guides.md#govuk
[g-apple]: ../products/design-guides.md#apple-hig
[g-m3]: ../products/design-guides.md#material-3
[g-nng]: ../products/design-guides.md#nng
[g-wcag]: ../products/design-guides.md#wcag-22
[g-win]: ../products/design-guides.md#windows-ux-지침
[g-etc]: ../products/design-guides.md#그-밖의-자료
