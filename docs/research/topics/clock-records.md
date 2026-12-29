# 퇴근 자동 기록의 상황별 처리

조사일 2026-12-29 · 범위: 고정 출퇴근에서 출근만 누르고 퇴근은 정해진 시각으로 기록할 때([#112](https://github.com/dhkim1522/mingle/issues/112)). ‘확정’은 2026-12-29 소유자가 정한 것이고, 나머지 판단은 시안 확정 전의 제안이다. 밍글 현재는 [근태](../../product/policies.md#7-근태)를 따른다.

| 상황 | 다른 서비스 | 밍글 현재 | 판단 |
| --- | --- | --- | --- |
| 퇴근 시각 | 종료 시각: [네이버웍스](../products/naverworks.md#근태), [KING OF TIME](../products/attendance-services.md#king-of-time), [Dynamics](../products/attendance-services.md#dynamics-365). 출근부터 센 시각: [flex](../products/flex.md#퇴근-누락), [freee](../products/attendance-services.md#freee) | 누른 시각만 기록 | 예정 종료 시각. 지각해도 늦추지 않음 |
| 저장 | 자동 기록을 구분: [샤플](../products/attendance-services.md#샤플), [freee](../products/attendance-services.md#freee), [Odoo](../products/attendance-services.md#odoo-20) | 누른 시각과 적용 시각이 따로 있음 | 누른 시각은 비워 두고 적용 시각과 출처만 저장. **확정** 화면에서는 목록이 아니라 근무 상세에만 표시 |
| 오후 반차 | 일정에서 휴가를 뺌: [샤플](../products/attendance-services.md#샤플). 네이버웍스와 flex는 확인 못 함 | 승인된 휴가만큼 예정 퇴근을 앞당겨 조퇴 판단 | 같은 계산으로 앞당겨 기록 |
| 휴무일, 하루 휴가, 종료 뒤 출근 | 버튼 없이 신청: [네이버웍스](../products/naverworks.md#근태). 종료 뒤 기록이 있으면 자동으로 넣지 않음: [Dynamics](../products/attendance-services.md#dynamics-365) | 출근을 막지 않음 | **확정** 휴무일은 출근·퇴근 버튼을 그대로 씀. 하루 휴가와 종료 뒤에는 네이버웍스처럼 출근 버튼을 없애고 신청으로만 근무를 남김 |
| 연장근무 | 신청 시각을 퇴근으로 씀: [ジョブカン](../products/attendance-services.md#ジョブカン). 기록 밖 시간도 인정: [하이웍스](../products/attendance-services.md#하이웍스). 퇴근 기록이 없으면 불인정: [위하고](../products/attendance-services.md#위하고) | 실제 퇴근 기록 안에서만 신청 | **확정** 일한 시각을 직접 적어 신청. 승인해도 퇴근 기록은 그대로 두고 연장근무만 더함 |
| 휴가 없이 일찍 퇴근 | 1회 체크면 조퇴 관리 안 함: [네이버웍스](../products/naverworks.md#근태). 나머지는 확인 못 함 | 10분 넘게 이르면 조퇴 | 자동으로 판정하지 않고 정정 요청으로 남김 |
| 지각 | 0~30분 기준 선택: [네이버웍스](../products/naverworks.md#근태). 끌 수 있음: [5240](../products/attendance-services.md#5240) | 표시 없음 | **확정** 조퇴와 같은 10분 기준으로 추가 |
| 휴가 승인·취소가 나중일 때 | 확인 못 함 | 조퇴를 다시 판단 | 자동 기록만 다시 계산하고 정정한 시각은 유지 |
| 설정 변경 | 과거까지 적용: [ジョブカン](../products/attendance-services.md#ジョブカン). 새 설정을 앞으로 적용: [SAP](../products/attendance-services.md#sap-successfactors) | 적용일이 있고 근무마다 당시 정책을 저장 | 진행 중인 근무와 지난 기록은 출근할 때의 정책 유지 |
| 허용 IP | 위치 제한과 함께 못 씀: [freee](../products/attendance-services.md#freee) | 출근과 퇴근 모두 확인 | 자동 기록은 확인하지 않음 |
| 시차·유연, 교대·야간 | 선택 근무제는 1회 체크 대상에서 빠짐: [네이버웍스](../products/naverworks.md#근태) | 누른 시각만 기록 | 이번에는 제외, [#213](https://github.com/dhkim1522/mingle/issues/213)에서 확장 |
