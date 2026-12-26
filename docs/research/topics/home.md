# 홈과 오늘 할 일

조사일 2026-12-25 · 범위: 내가 처리할 일을 한곳에 모으는 화면. 네이버웍스, flex, 다우오피스, 시프티, Factorial은 공식 화면 그림으로, 나머지는 문서로 확인했다. 직접 써 보지는 않았다.

| 항목 | 네이버웍스 | flex | 근태·인사 서비스 | Teams | Notion·Asana | 밍글 현재 | 판단 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 처리할 일 모음 | 홈의 Today와 결재 대기 위젯 [근거](../products/naverworks.md#홈) | 홈 피드의 해야 할 일 [근거](../products/flex.md#홈-피드), 앱 ‘오늘’ 탭 [근거](../products/flex.md#오늘-탭) | 다우오피스 Today의 결재 대기 [근거](../products/hr-home.md#다우오피스) | 승인만 모은 허브 [근거](../products/teams.md#승인-허브) | 홈에 확인할 페이지와 내 할 일 [근거](../products/collab-tools.md#홈과-내-할-일) | 홈이 첫 화면. 업무·결재·근태의 할 일을 한 목록에 [요구사항](../../product/prd.md) | 확정: 한 목록, 메뉴 맨 위 |
| 보여 주는 건수와 순서 | 결재는 오래된 순 4건 [근거](../products/naverworks.md#홈) | 5건과 전체 개수, 더 보기 [근거](../products/flex.md#홈-피드) | Workday 마감 빠른 순 3건 [근거](../products/hr-home.md#workday), Factorial 3건과 남은 건수 [근거](../products/hr-home.md#factorial) | 확인 안 함 | 확인 안 함 | 5건과 더 보기 [화면 명세](../../design/screen-spec.md) | 확정: 근태 → 지난 업무 → 오늘 마감 → 결재, 각각 오래된 순 |
| 일정 줄의 구분 | 파란 세로 막대 [근거](../products/naverworks.md#홈) | 세로 막대 [근거](../products/flex.md#홈-피드) | Factorial 세로 막대 [근거](../products/hr-home.md#factorial) | 확인 안 함 | 확인 안 함 | 파란 세로 막대, 끝난 일정은 회색 | 확정: 세로 막대 |
| 홈의 출퇴근 | 출퇴근 위젯 [근거](../products/naverworks.md#홈) | 앱 바로가기의 근무 입력 [근거](../products/flex.md#오늘-탭) | 다우오피스·시프티 맨 위 [근거](../products/hr-home.md#시프티) | 확인 안 함 | 확인 안 함 | 홈 맨 위와 근태·휴가 | 확정: 맨 위 한 줄, 근무 진행 막대 |
| 퇴근 기록 누락 | 미입력(!) 표시에서 바로 입력 [근거](../products/naverworks.md#홈) | 확인 못 함 | 시프티 누락 처리 후 직원이 수정 요청 [근거](../products/hr-home.md#시프티), Toast 열린 근무가 다음 출근을 막을 수 있음 [근거](../products/hr-home.md#toast) | 확인 안 함 | 확인 안 함 | 할 일 맨 위에서 정정 요청, 오늘 출근은 막지 않음 [업무 정책](../../product/policies.md#7-근태휴가) | 확정: 자동으로 채우지 않고 본인이 요청 |
