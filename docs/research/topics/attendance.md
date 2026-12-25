# 근태와 휴가

조사일 2026-12-25 · 범위: 휴가 승인의 캘린더 반영, 휴가 사용 내역, 회사 인터넷에서만 출근(2026-12-24), 퇴근 기록 누락(2026-12-25). 앞의 두 항목은 2026-12-13~14 제품 요구사항·웹 디자인 검토의 비교와 결정을 옮김.

| 항목 | 네이버웍스 | flex | 밍글 현재 | 판단 |
| --- | --- | --- | --- | --- |
| 휴가 승인과 부재 표시 | 승인 후 캘린더에 부재 반영 [근거](../products/naverworks.md#근태) | — | [근태·휴가](../../product/policies.md#7-근태휴가) | 확정: 재입력 없이 반영, 팀에는 이름·기간·‘부재’만 |
| 휴가 내역과 근태 기록 | — | 기간과 승인 상태 구분 [근거](../products/flex.md#휴가와-근태-기록) | [근태·휴가](../../product/policies.md#7-근태휴가) | 확정: 잔액·신청 기간·결재 상태 구분, 승인 상태별 필터 |
| 회사 밖 출근 | IP로 제한할 수 있고 기본은 모두 허용 [근거](../products/naverworks.md#근태) | 밖에서는 출근을 막고 퇴근은 조건부 허용 [근거](../products/flex.md#회사-밖-출근-제한) | [출근 확인](../../product/policies.md#출근-확인) | 확정: 기본 꺼짐, 사무실 출근만 확인, 퇴근은 막지 않음, 막힌 날 정정 요청 |
| 퇴근 기록 누락 | 출퇴근 현황에 빈칸 [근거](https://help.worksmobile.com/ko/admin-guides/attendance/attendance-status/). 다음 날 출근 처리는 확인 못 함 | 확인 못 함 | [퇴근 기록 누락](../../product/policies.md#7-근태휴가) | 확정: 18시간이 지나고 날이 바뀌면 누락, 본인이 정정 요청, 다음 출근은 막지 않음. 다른 서비스는 [시프티](../products/hr-home.md#시프티)·[Toast](../products/hr-home.md#toast)·[Factorial](../products/hr-home.md#factorial) |
