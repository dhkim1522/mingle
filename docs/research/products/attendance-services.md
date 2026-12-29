# 근태 전용 서비스의 출퇴근 기록

조사일 2026-12-29 · 범위: 퇴근 자동 기록, 반차·휴무일·연장근무와 겹칠 때의 처리, 설정 변경. 공식 도움말과 공개 소스로 확인했고 직접 써 보지는 않았다. 네이버웍스와 flex는 [네이버웍스](naverworks.md#근태), [flex](flex.md#퇴근-누락)에 둔다.

## 시프티

- 퇴근 버튼을 회사 단위로 끌 수 있다. 이때 퇴근 시각을 무엇으로 채우는지는 확인 못 함. — [출퇴근 설정](https://shiftee.io/ko/help/article/companySettingsAttendance)
- 자동으로 퇴근을 기록하지 않는다. 퇴근이 없으면 설정에 따라 계산할 때만 근무일정 종료 시각이나 0시간을 쓴다. 휴가와 기록이 겹치면 휴가를 먼저 뺀다. — [표준화 규칙](https://shiftee.io/ko/help/article/manageStandardizationRules)

## 샤플

- 예정 퇴근 30분~24시간 뒤에 실행하고 예정 퇴근 시각으로 남길 수 있다. 초과근무가 배정된 날은 그 종료 시각으로 남긴다. 휴가·휴무일에 출근한 경우는 따로 정하고, 자동 퇴근에는 표시를 남긴다. — [자동 퇴근](https://www.shoplworks.com/help-center/help-center-admin/automatic-punch-out-settings)
- 반차인 날은 휴가 시간을 뺀 근무 일정으로 바꾼다. — [스케줄 유형](https://www.shoplworks.com/help-center/help-center-employee/understanding-schedule-type)

## 하이웍스

- 퇴근을 체크하지 않으면 자정 뒤에 계획된 퇴근 시각으로 채우고, 미체크 표시를 남길지 고른다(설정 화면 그림). — [근로형태](https://www.hiworks.com/manual/hiworks/13622/19000)
- 신청하지 않은 휴(무)일 근무는 인정하지 않는다. — [휴일근무 신청](https://www.hiworks.com/manual/hiworks/13623/19081)
- 추가근무 결재는 출퇴근 기록 범위 밖의 시간도 인정한다. — [추가근무](https://www.hiworks.com/manual/hiworks/11001/18280)

## 위하고

- 퇴근 기록이 없으면 승인된 연장근무도 인정하지 않는다. — [연장근무](https://wehagohelp.zendesk.com/hc/ko/articles/24223862706585)

## 5240

- 지각과 조퇴의 허용 시간을 근무 유형마다 정하고 판정을 끌 수 있다. — [허용 시간](https://docs.5240.cloud/attendance-management/commute-timesheet/late-early-grace)

## KING OF TIME

- ‘直帰’ 근무는 퇴근을 기록하지 않고 출근부터 예정 퇴근 시각까지를 근무로 센다. — [근무 패턴](https://support.ta.kingoftime.jp/hc/ja/articles/360038851653)
- 이 근무일의 연장근무에는 근무 패턴 변경, 연장, 퇴근 기록 신청이 모두 필요하다. — [연장 신청](https://support.ta.kingoftime.jp/hc/ja/articles/24615149836697)

## ジョブカン

- 퇴근 기록이 없을 때만 자동으로 넣고, 승인된 연장 신청이 있으면 그 시각을 퇴근으로 쓴다. 설정은 마감하지 않은 과거에도 적용되고, 지우면 넣어 둔 퇴근도 사라진다. — [자동 퇴근](https://jobcan.zendesk.com/hc/ja/articles/200700119)

## freee

- 출근 시각에 소정근로시간과 휴게를 더해 퇴근으로 남기고 ‘自’로 표시한다. — [자동 퇴근](https://support.freee.co.jp/hc/ja/articles/900001842663), [표시](https://support.freee.co.jp/hc/ja/articles/202849560)
- 위치 제한을 켜면 자동 퇴근이 꺼진다. — [위치 제한](https://support.freee.co.jp/hc/ja/articles/54367700316441)

## Dynamics 365

- 근무 프로필의 종료 시각으로 퇴근을 넣는다. 종료 시각 뒤에 기록이 있으면 연장근무로 보고 넣지 않는다. — [근무 프로필](https://learn.microsoft.com/en-us/dynamics365/human-resources/hr-about-work-planner-time-profiles)

## Odoo 20

- 출근만 기록하는 설정이 회사 단위로 있고, 자동 퇴근을 켜야 쓸 수 있다. — [문서](https://www.odoo.com/documentation/20.0/applications/hr/attendances.html)
- 자동 퇴근은 종료 시각이 아니라 출근 뒤 지난 시간으로 계산하고, 자동으로 닫은 기록임을 남긴다. — [소스](https://github.com/odoo/odoo/blob/026e4f40d4d57a6c826b074b0e9c783c8506a3ad/addons/hr_attendance/models/hr_attendance.py#L591-L611)

## SAP SuccessFactors

- 쓰던 기록 설정은 고치지 않고 새로 만들어 앞으로의 날짜부터 배정하도록 안내한다. — [기록 프로필](https://learning.sap.com/courses/sap-successfactors-time-and-workforce-management-academy/configuring-time-recording-profiles_aa4188df-4fd9-466c-ae41-7cb60772744f)

## 한국 법 기준

설계 참고용이며 적용은 노무사 확인이 필요하다.

- 출퇴근 시각을 기록하라고 직접 정한 조문은 찾지 못했다. 임금대장에는 근로시간과 연장·야간·휴일근로 시간을 적고, 근로 관계 서류는 3년 보존한다. — [근로기준법 42·48조](https://www.law.go.kr/법령/근로기준법), [시행령 22·27조](https://www.law.go.kr/법령/근로기준법시행령)
- 하루 4시간 근무이고 근로자가 명시적으로 요청하면 휴게를 주지 않을 수 있다(2026-12-10 시행). — [근로기준법 54조](https://www.law.go.kr/법령/근로기준법)

## 확인 필요

- 자동 퇴근을 직접 다룬 정부 지침이나 판례는 확인 못 함.
- 두레이, 알밤, ZUZU HR, マネーフォワード, Deputy는 공개 원문을 읽지 못했다. Workday와 UKG는 조사하지 않았다.
