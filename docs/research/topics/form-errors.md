# 입력 오류 표시 시점

조사일 2026-12-24 · 범위: 입력칸 오류를 처음 보여 주는 때와 지우는 때. 근거는 각 서비스 파일의 해당 절.

| 방식 | 쓰는 곳 | 밍글 현재 | 판단 |
| --- | --- | --- | --- |
| 입력 중 바로 | 토스 예제 [근거][toss], 당근은 금융·보안 칸 [근거][daangn], Microsoft는 쓸 수 없는 글자 [근거][guides] | 띄우지 않음 | 확정: 쓸 수 없는 글자와 최대 길이 초과만 |
| 칸을 벗어날 때 | IBM, Microsoft, NN/g, Baymard [근거][guides] | 띄우지 않음 | 확정: 아직 덜 쓴 값 |
| 저장·제출할 때 | 당근 기본 [근거][daangn], GOV.UK [근거][guides] | [모든 오류](../../design/design-system.md) | 확정: 빈칸 |
| 고치면 바로 지움 | Baymard [근거][guides] | 고치기 시작하면 지움 | 확정: 맞는 값이 된 순간 |

확정한 기준은 [작업 지침](../../working-agreements.md#입력)에 있다.

노션·flex·Slack·Discord·Dropbox 가입·로그인 화면은 이메일 칸에 `abc`를 쓰고 벗어나도 오류가 없었다(2026-12-24 PC 웹 직접 확인).

## 확인 필요

- 토스·당근 실제 앱, 네이버·카카오 가입 화면, Material 3, Shopify, GitHub: 확인 못 함.

[toss]: ../products/toss.md#입력-오류-표시-시점
[daangn]: ../products/daangn.md#입력-오류-표시-시점
[guides]: ../products/design-guides.md#입력-오류-표시-시점
