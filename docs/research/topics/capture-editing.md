# 캡처 편집

조사일 2026-12-22 · 범위: 표시를 그린 뒤 캡처 영역을 바꿀 때의 동작과 가림 방식. 밍글 현재는 main의 [화면 명세](../../design/screen-spec.md)와 [업무 정책](../../product/policies.md#4-메신저첨부알림) 기준.

| 항목 | Flameshot | Spectacle | ShareX | 밍글 현재 | 판단 |
| --- | --- | --- | --- | --- | --- |
| 영역 밖으로 나간 표시 | 모두 남기고 결과에서만 자름 [근거](../products/capture-tools.md#flameshot) | 영역 확정 뒤에도 지우지 않고 숨김 [근거](../products/capture-tools.md#spectacle) | 자르기 실행 때 완전히 벗어난 표시만 지움 [근거](../products/capture-tools.md#sharex) | 제자리에 남기고 결과에서만 자름(2026-12-18 확정). [PR #95](https://github.com/dhkim1522/mingle/pull/95)에서 검토하던 삭제 안은 채택하지 않음 | 확정(2026-12-22): 모든 표시를 제자리에 남기는 현재 동작 유지. 소스로 확인한 3곳 중 영역 조절 중에 바로 지우는 곳은 없고, 다른 도구는 확인 못 함. 이후 요청자가 시안으로 도구를 고르면 영역을 고정하는 동작을 확정해(2026-12-22, [PR #95](https://github.com/dhkim1522/mingle/pull/95)) 표시가 영역 밖으로 나가는 경우 자체가 생기지 않음 |
| 가림 방식 | 안쪽 원본을 쓰지 않는 픽셀화가 기본 [근거](../products/capture-tools.md#flameshot) | 조사 안 함 | 확대해서 확인하도록 안내 [근거](../products/capture-tools.md#sharex) | 모자이크·흐림. 흐림 가장자리 비침은 [PR #95](https://github.com/dhkim1522/mingle/pull/95)에서 수정 | 변경 제안 없음 |
