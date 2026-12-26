# flex

조사일 2026-12-26 · 범위: 휴가 사용 내역과 근태 기록, 알림 목록(2026-12-21), 회사 밖 출근 제한(2026-12-26), 오늘 탭과 홈 피드, 내 근무 화면·출퇴근 버튼·퇴근 누락, 회사 정보 설정, 관리자 감사 로그(2026-12-26). 화면은 도움말과 업데이트 노트의 그림으로 확인했고 직접 써 보지는 않았다. 첫 항목은 2026-12-14 기록을 옮김(재확인 안 함).

## 휴가와 근태 기록

- 휴가 사용 내역에서 기간과 승인 상태를 구분한다. — [가이드](https://guide.flex.team/ko/articles/10289325-휴가-연차-사용-내역)
- 일별 근태 기록에서 기간과 상태를 구분한다. — [가이드](https://guide.flex.team/ko/articles/10284382-지각자를-관리하고-싶어요-pc-모바일-excel)

## 회사 밖 출근 제한

- 현재 접속한 IP를 바로 추가하고 범위(CIDR)로도 등록한다. — [가이드](https://guide.flex.team/en/articles/10289893-security-authentication-login-settings-and-audit-log)
- IP는 ‘보안∙인증 설정 → 접근 허용IP’, GPS는 ‘근무지 → 근무지 추가’(전체·조직별, 반경 최소 100m, 고층 밀집 지역은 1km 이상 권장)에서 등록한다. 최고관리자는 기본적으로 IP 제한을 받지 않는다. — [IP·GPS 제한](https://guide.flex.team/ko/articles/10300814), [근무지](https://guide.flex.team/ko/articles/10283602)
- IP 설정은 ‘특정 IP에서만 접근 허용’ 스위치 아래에 접근 허용 IP, 기능 제한 범위(모든 기능·근무 정책별), 최고 관리자 적용을 둔다. 꺼진 스위치의 세부 설정은 숨기지 않고 흐리게 보인다(도움말 화면 그림, 흐린 표시는 같은 화면의 2단계 인증 기준). GPS는 ‘근무지’라는 별도 메뉴에 목록으로 둔다. — [가이드](https://guide.flex.team/ko/articles/10289893), [가이드](https://guide.flex.team/ko/articles/10300814)
- 근무 정책마다 ‘근무지 밖 근무 등록 제한’을 고른다. GPS로만 제한(모바일 앱만), IP로만 제한(앱·웹), GPS 또는 IP로 제한(하나만 맞으면 됨, PC는 IP로만 판단). — [가이드](https://guide.flex.team/ko/articles/10300814)
- 등록한 곳 밖에서는 출근을 막고, 퇴근과 수정은 승인·참조를 지정하면 허용한다. 승인·참조자에게 근무지에서 떨어진 거리를 알린다. 비워 두면 퇴근도 막는다. — [가이드](https://guide.flex.team/ko/articles/10300814)
- 위치 정보는 저장하지 않고 근무지 안·밖 결과만 쓴다. — [가이드](https://guide.flex.team/ko/articles/10283602)

## 알림 목록

- PC 웹 왼쪽 사이드바의 ‘알림’(숫자 배지). 접힌 사이드바에서는 종에 빨간 점. — [가이드](https://guide.flex.team/ko/articles/10304923), [가이드](https://guide.flex.team/ko/articles/12973484)
- 사이드바 옆에서 본문 위에 겹쳐 뜨는 패널이고 뒤 화면을 어둡게 하지 않는다(스크린샷 판단). 모든 알림 필터, 모두 읽기, 설정. — [가이드](https://guide.flex.team/ko/articles/10304923)
- 누르면 해당 화면으로 이동. 모바일은 오늘 탭 오른쪽 위 종. — [가이드](https://guide.flex.team/ko/articles/10300669), [가이드](https://guide.flex.team/ko/articles/12913462)

## 오늘 탭

- 앱의 ‘오늘’ 탭에서 권한이 있으면 구성원 근무 현황과 근태 대시보드 카드를 본다. — [가이드](https://guide.flex.team/en/articles/10285386-viewing-employee-work-and-managing-attendance-on-the-app)
- 날짜 제목 아래에 근무 입력 등 바로가기, 확인 안 한 공지, 오늘 일정, 해야 할 일(승인 요청 포함), 남은 근무시간을 차례로 둔다(앱스토어 화면 그림). — [앱스토어](https://apps.apple.com/kr/app/id1535757707)

## 홈 피드

- PC는 왼쪽 넓은 칸에 ‘해야할 일’ 전체 개수와 5건, ‘더 보기’, 공지를 두고 오른쪽 좁은 칸에 달력과 내 일정을 둔다. 색 라벨은 마감이 지난 일에만 붙고 일정은 세로 막대로 구분한다(도움말 화면 그림, 2024년 화면). — [가이드](https://guide.flex.team/en/articles/10258776-home-feed-calendar)

## 내 근무 화면

- PC 주간 보기는 하루가 한 줄이다. 왼쪽에 날짜와 그날 합계, 오른쪽 시간 눈금 위에 근무 막대를 둔다. 휴게는 막대 안의 회색 칸, 현재 시각은 붉은 세로선, 휴가는 다른 색 막대다. 위에는 기간 이동과 총 근무시간 하나만 둔다. — [가이드](https://guide.flex.team/ko/articles/10283607), [가이드](https://guide.flex.team/ko/articles/15439170)
- 막대를 누르면 그 자리의 작은 창에서 종류와 시작·종료를 고친다. 보기는 주기·주(시간 막대)·월(달력)이다. — [가이드](https://guide.flex.team/ko/articles/10283607), [업데이트](https://flex.team/blog/2025/01/16/flex-updatenote-2025-01-13)
- 모바일은 기간 제목과 큰 합계 아래에 날짜별 카드를 두고 빈 날은 날짜만 둔다. 월 달력으로 바꿀 수 있다. — [가이드](https://guide.flex.team/ko/articles/10294052)

## 출퇴근 버튼

- PC는 왼쪽 메뉴 맨 위 ‘근무중 11시간’ 칸을 누르면 오늘 근무와 ‘지금 퇴근’이 열린다. — [가이드](https://guide.flex.team/ko/articles/15439170)
- 모바일은 하단 메뉴 바로 위에 상태·경과 시간과 버튼 하나를 고정한다. 근무 종류는 띠를 눌러 바꾼다. 퇴근은 확인을 한 번 거치고 설정으로 건너뛴다. — [가이드](https://guide.flex.team/ko/articles/10294052)

## 퇴근 누락

- 근무 시작 20시간이 지나면 만료로 본다. 회사가 ‘출근 기록만 남김’(본인이 퇴근 시각 입력)과 ‘자동으로 퇴근 처리’ 중 고른다(2025-01 노트에는 출시 예정). — [업데이트](https://flex.team/blog/2025/01/16/flex-updatenote-2025-01-13)

## 회사 정보 설정

- ‘회사 기본 설정 > 회사 정보’ 한 화면에서 로고·심볼과 회사명을 고치고 저장한다. 권한이 있는 관리자만 한다. — [회사 정보 설정](https://flex.tawk.help/article/%ED%9A%8C%EC%82%AC-%EC%A0%95%EB%B3%B4%EC%84%A4%EC%A0%95)

## 관리자 감사 로그

- 감사 로그 조회 권한이 있는 관리자가 설정의 ‘Audit Log’에서 본다. 활동 유형, 구성원·조직, 이벤트, 정보 유형, 기간으로 거르고 내려받는다. 조회 기간은 요금제마다 다르다(Core HR 최대 7일). — [가이드](https://guide.flex.team/en/articles/10289893-security-authentication-login-settings-and-audit-log)

## 확인 필요

- 등록한 IP가 하나도 없을 때의 동작과 IPv6 지원은 확인 못 함.
- 알림 패널이 드롭다운인지 드로어인지 스크린샷마다 높이가 달라 확정 못 함.
- 항목을 누른 뒤 패널이 닫히는지, 바깥 클릭으로 닫히는지 확인 못 함.
