# flex

조사일 2026-12-26 · 범위: 휴가 사용 내역과 근태 기록, 알림 목록(2026-12-21), 회사 밖 출근 제한(2026-12-26), 오늘 탭과 홈 피드, 내 근무 화면·출퇴근 버튼·퇴근 누락, 회사 정보 설정, 관리자 감사 로그, 관리자 설정 메뉴, 역할 이름과 메뉴 이름(2026-12-26), 휴가 신청과 증명 자료(2026-12-27). 화면은 도움말과 업데이트 노트의 그림으로 확인했고 직접 써 보지는 않았다. 첫 항목은 2026-12-14 기록을 옮김(재확인 안 함).

## 휴가와 근태 기록

- 휴가 사용 내역에서 기간과 승인 상태를 구분한다. — [가이드](https://guide.flex.team/ko/articles/10289325-휴가-연차-사용-내역)
- 일별 근태 기록에서 기간과 상태를 구분한다. — [가이드](https://guide.flex.team/ko/articles/10284382-지각자를-관리하고-싶어요-pc-모바일-excel)

## 휴가 신청과 증명 자료

- 휴가 종류는 묶음 없이 한 단계 카드 목록이고 카드에 남은 일수를 보여 준다. 카드를 누르면 날짜 → 확인 두 단계 창이 열리고 창 맨 위에 종류, 쓸 수 있는 일수, 유급 여부를 둔다(2024-12 화면 그림). — [휴가 등록](https://guide.flex.team/en/articles/10229315-registering-leave-and-managing-my-leave-on-flex-web)
- 하루 종일, 오전 반차, 오후 반차, 시간차는 종류가 아니라 날짜마다 고르는 단위다(그림). — [휴가 등록](https://guide.flex.team/en/articles/10229315-registering-leave-and-managing-my-leave-on-flex-web)
- 증명 자료 칸은 제출이 필요한 휴가의 확인 단계에만 나오고, 나중에 내도 되면 ‘나중 제출 가능’을 붙인다. 결재자는 단추 위 한 줄로 보여 주고 누르면 옆에 펼친다(그림). — [휴가 등록](https://guide.flex.team/en/articles/10229315-registering-leave-and-managing-my-leave-on-flex-web)
- 관리자는 휴가마다 증명 자료를 없음, 등록 전 제출, 등록 후 제출 중에서 정하고 기본은 없음이다. 최대 10개. 사용 만료, 제외 대상과 함께 ‘추가 설정’에 접어 둔다. — [맞춤 휴가 설정](https://guide.flex.team/en/articles/10288375-custom-leave-settings)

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
- 근무 유형마다 ‘정시 퇴근 시각으로 자동 퇴근’, ‘출근 기록만 남김’, ‘출입 관리 시스템 기록으로 자동 퇴근’ 중 고른다. 자동 퇴근은 출근 20시간 뒤에 일하는 시간과 휴게만큼 지난 시각으로 기록한다. 고정 근무도 같아서 8:30에 출근하면 17:30으로 남는다. 퇴근 버튼을 없애는 설정은 찾지 못했다(2026-12-29 확인). — [고정 근무](https://guide.flex.team/ko/articles/10282945), [시차 근무](https://guide.flex.team/ko/articles/10282983), [선택적 근무](https://guide.flex.team/ko/articles/10224846)

## 연장근무

- 근무를 확정할 때 기준 근무시간을 넘은 만큼 승인 요청이 생긴다. 사유를 필수로 할 수 있고, 반려하면 근무 기록이 삭제된다(2026-12-28 확인). 조퇴는 이 두 도움말에 없다. — [연장근무 등록](https://guide.flex.team/en/articles/10300862-how-do-i-register-and-manage-overtime-holiday-night-work-and-field-business-trip-work), [근무 승인](https://guide.flex.team/en/articles/10283516-work-policy-approval-settings)
- 웹의 주간 요약은 초과분을 주황색 `+2:00`으로, 앱은 분홍색 ‘초과 6시간 15분’으로 보여 준다(2024-12 화면 그림, 2026-12-28 확인). — [근무 등록](https://guide.flex.team/ko/articles/10289236), [앱](https://guide.flex.team/ko/articles/10294052)
- 연장 승인은 고정·시차 근무면 하루 소정근로시간을 넘긴 근무를 확정할 때 생긴다. 선택적 근무는 하루가 아니라 1~4주나 1개월 근무 주기의 누적이 목표 시간을 넘은 뒤에만 생긴다. 근태 기록에는 주기 연장을 주기의 마지막 날에 표기한다(2026-12-28 확인). — [연장근무 등록](https://guide.flex.team/ko/articles/10300862), [선택적 근무 승인 조건](https://guide.flex.team/ko/articles/10346354), [선택적 근무유형](https://guide.flex.team/ko/articles/10224846), [주기 내 연장](https://guide.flex.team/ko/articles/10191361)
- 앱 주간 목록은 날짜 오른쪽에 그날 총 근무시간을 작은 라벨로 두고, 8시간을 넘긴 날은 분홍색이다(2026-04 화면 그림에서 추정, 2026-12-28 확인). — [앱](https://guide.flex.team/ko/articles/10294052)
- 앱 달력에서 날짜를 누르면 근무와 승인 요청이 다른 줄로 나온다. 승인 상태는 요청 상세 맨 위의 ‘완료’ 라벨이고, 연장 시간은 그 아래 ‘요청 내용’에 따로 있다(2024-11 화면 그림, 2026-12-28 확인). 반려된 요청의 모습은 확인 못 함. — [앱](https://guide.flex.team/ko/articles/10294052)
- 웹의 시각 칸은 누르면 15분 간격 목록이 열리고 `오전 9:00`으로 표시한다. 앱은 시와 분을 돌려 고른다(화면 그림). 목록 밖 시각을 직접 칠 수 있는지는 확인 못 함. — [근무 등록](https://guide.flex.team/ko/articles/10289236), [앱](https://guide.flex.team/ko/articles/10294052)

## 회사 정보 설정

- ‘회사 기본 설정 > 회사 정보’ 한 화면에서 로고·심볼과 회사명을 고치고 저장한다. 권한이 있는 관리자만 한다. — [회사 정보 설정](https://flex.tawk.help/article/%ED%9A%8C%EC%82%AC-%EC%A0%95%EB%B3%B4%EC%84%A4%EC%A0%95)

## 관리자 감사 로그

- 감사 로그 조회 권한이 있는 관리자가 설정의 ‘Audit Log’에서 본다. 활동 유형, 구성원·조직, 이벤트, 정보 유형, 기간으로 거르고 내려받는다. 조회 기간은 요금제마다 다르다(Core HR 최대 7일). — [가이드](https://guide.flex.team/en/articles/10289893-security-authentication-login-settings-and-audit-log)

## 관리자 설정 메뉴

- 왼쪽 메뉴 맨 아래 ‘설정’을 열면 설정 전용 왼쪽 메뉴가 나온다. 작은 묶음 제목 아래에 항목을 펼쳐 두고 접지 않는다. 항목 하나가 화면 하나다(화면 그림). — [근무지](https://guide.flex.team/ko/articles/10283602), [보안·인증](https://guide.flex.team/ko/articles/10289893)
- 그림에서 본 묶음: 기본 정보(회사 정보, 쉬는 날, 회사 직인, 계열사 관리), 인사·계약(인사·구성원 정보, 커스텀 정보, 문서함 설정), 승인관리(승인 정책 관리, 커스텀 승인 라벨), 근무(근무 유형, 근무 정책·승인, 초과 근무 보상, 근무지), 급여·정산, 결제·보안(구독·결제 관리, 보안·인증 설정, 로그인 설정, 감사 로그), 기타(권한 설정, 연결 설정). 두 그림의 시기가 달라 이름이 조금 다르고, 보안·인증 쪽 그림에는 휴가 설정이 근무 설정과 근무지 설정 사이에 있다. — [근무지](https://guide.flex.team/ko/articles/10283602), [보안·인증](https://guide.flex.team/ko/articles/10289893)
- 정책이 여러 개인 항목은 목록에서 하나를 눌러 창에서 고친다(연차 정책, 근무 유형 추가). — [연차 정책](https://guide.flex.team/ko/articles/10288153), [고정 근무](https://guide.flex.team/ko/articles/10282945)

## 역할 이름

- 모든 권한을 가진 사람은 ‘최고 관리자’다(‘최고관리자’와 섞어 씀). 화면 그림에는 여러 명이 지정돼 있고 인원 제한은 확인 못 함. — [권한 설정](https://guide.flex.team/ko/articles/10295334)
- 그 아래 관리자는 정해진 이름이 없다. 회사가 권한 그룹을 만들어 ‘근태관리담당자’, ‘급여 담당자’처럼 이름을 붙인다. — [권한 설정](https://guide.flex.team/ko/articles/10295334), [조직장 권한](https://guide.flex.team/ko/articles/10295109)
- 조직의 책임자는 ‘조직장’, 일반 사용자는 ‘구성원’이다. 결재선도 ‘1차 조직장’처럼 쓴다. — [조직장 권한](https://guide.flex.team/ko/articles/10295109), [승인선](https://guide.flex.team/ko/articles/10304929)
- 고객사를 관리하는 flex 직원의 역할 이름은 확인 못 함. 도움말에는 ‘flex 고객센터’가 나온다. — [구성원 관리](https://guide.flex.team/ko/articles/15258429)

## 메뉴 이름과 배치

- 별도 관리자 사이트가 없다. 권한이 있으면 같은 왼쪽 메뉴에 ‘구성원 관리’, ‘근태 관리’처럼 ‘업무 + 관리’ 메뉴가 더 보이고, 규칙은 ‘설정’에서 정한다. — [메뉴 이동](https://guide.flex.team/ko/articles/18696000), [구성원 관리](https://guide.flex.team/ko/articles/15258429)
- 본인용은 ‘근무’(내 근무, 구성원 근무)와 ‘휴가’로 나누고, 관리용은 ‘근태 관리’ 아래 근무 관리, 휴가 관리로 둔다(화면 그림). — [홈 피드](https://guide.flex.team/ko/articles/10258776), [근무 관리](https://guide.flex.team/ko/articles/10289142)
- 결재는 ‘워크플로우’이고 내 문서함(진행중, 완료, 중요, 전체)과 회사 문서함으로 나눈다. 양식은 설정이 아니라 워크플로우 화면의 ‘문서 양식 관리’에 있다. — [문서함](https://guide.flex.team/ko/articles/10304958), [문서 양식](https://guide.flex.team/ko/articles/10294755)
- 내 문서함의 진행중과 완료에는 내가 쓴 문서와 내가 승인할 문서가 함께 있고, 목록 위 ‘전체 / 내가 작성한’으로 좁힌다. 완료에는 반려와 작성 취소도 있다. 줄에는 작성자, 날짜, ‘승인 필요’ 라벨, 제목이 나온다(화면 그림). 상태 필터는 진행 중·반려·승인 셋이고 정렬과 업데이트일 필터가 있다(2026-12-30 확인). — [문서함](https://guide.flex.team/ko/articles/10304958)
- 승인선 설정은 ‘승인관리 > 승인 정책 관리’ 한 화면에서 워크플로우, 근무, 휴가 등을 탭으로 나눈다. — [승인 정책](https://guide.flex.team/ko/articles/15617959)
- 권한 설정은 ‘기타’, 쉬는 날은 ‘기본 정보’ 묶음에 있다. 휴가 설정은 근무와 다른 ‘휴가’ 묶음(연차 설정, 맞춤 휴가)이다(2026-12 그림). — [권한 설정](https://guide.flex.team/ko/articles/10295334), [설정 화면](https://guide.flex.team/ko/articles/13933576)
- 앱 하단은 오늘, 일정, 할 일, 더 보기다. — [앱](https://guide.flex.team/ko/articles/10285386)
- 관리용 메뉴를 본인용과 나누는 쪽으로 바꿔 왔다. ‘구성원’에서 ‘구성원 관리’를, ‘평가’에서 ‘평가 관리’를 분리했다(시행일 확인 못 함). — [구성원 관리](https://guide.flex.team/ko/articles/15258429), [평가 관리](https://guide.flex.team/ko/articles/17304660)

## 워크플로우의 동작

조사일 2026-12-30 · 도움말 본문으로 확인했고 실제 화면은 보지 않았다.

- 왼쪽 ‘워크플로우’의 ‘문서 작성하기’에서 관리자가 만든 양식을 골라 쓴다. 쓰던 문서는 자동으로 임시저장되고 작성 창의 ‘이어서 작성하기’에서 최근 90일치를 본다. — [작성](https://guide.flex.team/ko/articles/10304951), [임시저장](https://guide.flex.team/ko/articles/10304965)
- 요청한 뒤에도 양식의 ‘문서 수정’ 설정에 따라 고칠 수 있다. 기본값은 작성자와 아직 승인하지 않은 승인자이고, 진행 단계 승인자만 또는 허용 안 함으로 바꾼다. 고치면 작성자에게 알리고 웹의 히스토리에 전후 내용이 남는다. — [작성](https://guide.flex.team/ko/articles/10304951), [양식](https://guide.flex.team/ko/articles/10294755)
- 작성자는 승인 중인 문서를 취소할 수 있지만 삭제할 수 없다. 삭제는 회사 문서함 관리 권한이 있어야 하고 복구할 수 없다. — [작성](https://guide.flex.team/ko/articles/10304951)
- 승인할 문서는 내 문서함의 진행중 탭 ‘승인 필요 문서’에 모인다. 처리한 문서, 반려, 취소는 완료 탭에 있다. 반려 사유는 댓글로 남긴다. 승인을 마친 문서는 승인을 취소할 수 없다. — [승인·반려](https://guide.flex.team/ko/articles/10304943), [작성](https://guide.flex.team/ko/articles/10304951)
- 참조받은 문서만 모은 탭은 없다. 알림을 누르거나 내 문서함에서 참조자 필터로 찾는다. 공유받은 문서도 진행중·완료 탭에 섞인다. — [작성](https://guide.flex.team/ko/articles/10304951), [공유](https://guide.flex.team/ko/articles/10304923)
- 일반 구성원은 내가 작성한, 승인 요청받은, 참조된, 공유받은 문서만 본다. 회사 문서함 관리 권한이 있으면 모든 문서를 본다. — [양식](https://guide.flex.team/ko/articles/10294755), [공유](https://guide.flex.team/ko/articles/10304923)
- 승인자를 조직으로 정하면 한 명만 승인해도 되고, 구성원 여러 명이면 모두 승인해야 한다. 양식마다 요청자별 승인선과 결재선 변경 허용을 정한다. — [승인 정책](https://guide.flex.team/ko/articles/10304929)
- 대결은 기간(최대 1년)을 정해 맡기고, 진행 중이던 문서와 참조 문서에도 적용된다. 기간 중 원래 승인자도 처리할 수 있고, 끝나면 남은 요청은 원래 승인자에게 돌아간다. 일부 도움말에는 대결 기능이 없다고 적혀 있어 서로 다르다. — [대결](https://guide.flex.team/ko/articles/15617959), [승인 정책](https://guide.flex.team/ko/articles/10304929)
- 양식마다 다른 아이콘을 목록 왼쪽에 둔다(화면 그림). — [문서함](https://guide.flex.team/ko/articles/10304958)

## 확인 필요

- 등록한 IP가 하나도 없을 때의 동작과 IPv6 지원은 확인 못 함.
- 알림 패널이 드롭다운인지 드로어인지 스크린샷마다 높이가 달라 확정 못 함.
- 항목을 누른 뒤 패널이 닫히는지, 바깥 클릭으로 닫히는지 확인 못 함.

## 여러 건 승인 (2026-12-27)

- ‘승인 필요 문서 2’ 묶음 제목 앞의 체크박스로 모두 고른다. 하나라도 고르면 화면 아래에 ‘2 선택됨 · 승인하기 · 다운로드 · 읽음 표시 · 삭제 · 닫기’ 막대가 나타난다(그림). 고르기 전에는 승인 버튼이 없다. — [승인·반려](https://guide.flex.team/ko/articles/10304943)
- 줄마다 승인 버튼은 없다. 한 건은 문서를 열어 아래의 ‘반려’, ‘승인하기’로 처리한다(그림). — [승인·반려](https://guide.flex.team/ko/articles/10304943)
- 확인하지 못함: 막대에서 승인할 때 확인 창이 나오는지, 모바일 앱의 여러 건 승인.
