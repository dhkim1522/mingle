# 근태와 휴가

조사일 2026-12-25 · 범위: 휴가 승인의 캘린더 반영, 휴가 사용 내역, 회사 인터넷에서만 출근(2026-12-24), 퇴근 기록 누락과 내 근무 화면(2026-12-25). 앞의 두 항목은 2026-12-13~14 제품 요구사항·웹 디자인 검토의 비교와 결정을 옮김.

| 항목 | 네이버웍스 | flex | 밍글 현재 | 판단 |
| --- | --- | --- | --- | --- |
| 휴가 승인과 부재 표시 | 승인 후 캘린더에 부재 반영 [근거](../products/naverworks.md#근태) | — | [근태·휴가](../../product/policies.md#7-근태) | 확정: 재입력 없이 반영, 팀에는 이름·기간·‘부재’만 |
| 휴가 내역과 근태 기록 | — | 기간과 승인 상태 구분 [근거](../products/flex.md#휴가와-근태-기록) | [근태·휴가](../../product/policies.md#7-근태) | 확정: 잔액·신청 기간·결재 상태 구분, 승인 상태별 필터 |
| 회사 밖 출근 | IP로 제한할 수 있고 기본은 모두 허용 [근거](../products/naverworks.md#근태) | 밖에서는 출근을 막고 퇴근은 조건부 허용 [근거](../products/flex.md#회사-밖-출근-제한) | [출근 확인](../../product/policies.md#출퇴근-제한) | 확정(2026-12-26): 기본 꺼짐. 켜면 출근과 퇴근 모두 허용 IP에서만 되고, 막힌 날은 정정 요청. GPS 제한은 준비 중으로 표시. [확정 시안](../../design/confirmed-mockups.html) |
| 퇴근 기록 누락 | 출퇴근 현황에 빈칸 [근거](https://help.worksmobile.com/ko/admin-guides/attendance/attendance-status/). 다음 날 출근 처리는 확인 못 함 | 20시간이 지나면 만료, ‘출근 기록만 남김’과 자동 퇴근 중 회사가 선택 [근거](../products/flex.md#퇴근-누락) | [퇴근 기록 누락](../../product/policies.md#7-근태) | 확정: 18시간이 지나고 날이 바뀌면 누락, 본인이 정정 요청, 다음 출근은 막지 않음. 정정은 항상 승인을 받고 승인자는 조직장, 상위 조직장, 인사 담당자 순(2026-12-26). 다른 서비스는 [시프티](../products/hr-home.md#시프티)·[Toast](../products/hr-home.md#toast)·[Factorial](../products/hr-home.md#factorial) |
| 내 근무 화면 | 확인 못 함 | 한 주를 하루 한 줄 시간 막대로 보여 주고 위에 합계 하나 [근거](../products/flex.md#내-근무-화면) | 큰 시계 카드와 월별 목록 | 주간 시간 막대는 복잡해 쓰지 않음(2026-12-25). 시계 아래 진행 막대도 넣지 않고 기존 구성을 유지 |
| 근무 중 출근 시각 정정 | 출퇴근 현황에서 날짜를 골라 직접 수정 [근거](../products/planned-screens.md#근태-정정과-누락-확인). 근무 중에도 되는지는 확인 못 함 | 확인 못 함 | 퇴근 시각까지 넣어야 요청 | 확정(2026-12-27): 근무 중에는 출근 시각과 사유만 받고 퇴근은 평소처럼 기록. 가장 가까운 사례는 [시프티](../products/hr-home.md#시프티)의 출근만 넣는 생성 요청 |

## 근무 시간표를 정하는 사람

2026-12-25 검색 결과에 나온 도움말 내용으로 확인했고 화면은 보지 않았다.

- flex: 권한 있는 관리자가 근무 유형을 만들고 인사정보에서 구성원별로 지정한다. — [가이드](https://guide.flex.team/en/articles/10282983-staggered-work-type-settings), [이전 가이드](https://userguide.flex.team/c35941fc-9174-4ac5-a905-9a92c3e7986d)
- 네이버웍스: 관리자가 근무 방식을 만들고 대상자를 배정한다. 시차 근무제만 구성원이 출근할 때 회사가 만든 시간 중 하나를 고른다. — [도움말](https://help.worksmobile.com/ko/admin-guides/manage-service/attendance/work-method/), [안내](https://naver.worksmobile.com/blog/attendance_typeofwork/)
- 시프티: 근무일정 없이 출근할 때 소속·장소·직무를 고르고, 배정된 것이 하나뿐이면 바로 기록한다. — [도움말](https://shiftee.io/ko/help/article/clockInOutOnCall)
- BambooHR: 관리자가 근무를 만들어 배정하고 게시한다. 직원은 게시된 근무만 본다. — [도움말](https://help.bamboohr.com/s/article/2066401)
- 밍글(현재): 회사나 팀 정책에서 여러 개를 허용하면 구성원이 출근할 때 고른다. 관리자가 정하고 구성원은 따르는 것으로 확정했다(2026-12-25). 직원별 지정은 추후 과제다. 첫 도입은 사무실 출근만 지원해 근무 장소도 고르지 않기로 했다(2026-12-26). 외근·출장은 [#213](https://github.com/dhkim1522/mingle/issues/213)에서 넓힌다.
