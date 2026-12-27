# 역할 이름과 메뉴 위계

조사일 2026-12-26 · 범위: 플랫폼·회사·일반 사용자의 역할 이름, 구성원 메뉴와 관리자 메뉴의 이름과 단계. 공식 도움말로 확인했고 직접 써 보지는 않았다. 판단은 2026-12-26 [#221](https://github.com/dhkim1522/mingle/issues/221)에서 확정했다. 적용 기준은 [역할과 업무 이름](../../design/design-system.md#역할과-업무-이름)이다.

| 항목 | 비교 제품 | 밍글 현재 | 판단 |
| --- | --- | --- | --- |
| 서비스를 운영하는 쪽 | 다우오피스 ‘시스템 관리자’ [근거](../products/daouoffice.md#역할-이름). 네이버웍스와 flex는 확인 못 함 | ‘플랫폼 운영자’, ‘운영자’ | 확정: ‘플랫폼 운영자’ |
| 회사의 모든 권한 | 네이버웍스 ‘최고관리자’ 1명 [근거](../products/naverworks.md#역할-이름), flex ‘최고 관리자’ [근거](../products/flex.md#역할-이름). 다르게: 다우오피스 ‘기본 관리자’ | ‘최고관리자’. 관리자 화면 왼쪽 아래에는 ‘고객사 관리자’ | 확정: ‘최고관리자’ |
| 그 아래 관리자 | 네이버웍스 ‘부관리자’, ‘운영 관리자’. flex는 회사가 권한 그룹 이름을 정함 | ‘고객사 관리자’, ‘회사 관리자’, ‘조직 관리자’ | 확정: ‘관리자’ |
| 한 업무만 맡는 사람 | 네이버웍스 ‘업무 + 관리자’. flex 예시 ‘급여 담당자’. 다우오피스 ‘운영자’ | ‘인사 담당자’처럼 ‘업무 + 담당자’ | 확정: 유지. ‘관리자’와 구분된다 |
| 조직의 책임자 | 네이버웍스와 flex ‘조직장’. 다우오피스 ‘부서장’ | ‘조직장’, ‘팀장’ | 확정: ‘조직장’ |
| 일반 사용자 | 네이버웍스와 flex ‘구성원’ | ‘구성원’, ‘일반 구성원’ | 확정: ‘구성원’ |
| 관리자가 쓰는 화면의 이름 | 사람과 다른 이름: Google Workspace ‘관리 콘솔’ [로그인](https://knowledge.workspace.google.com/admin/getting-started/sign-in-to-your-admin-console?hl=ko), Microsoft 365 ‘관리 센터’ [개요](https://learn.microsoft.com/ko-kr/microsoft-365/admin/admin-overview/admin-center-overview?view=o365-worldwide), 아임웹 ‘관리자 페이지’ [접속](https://imweb.me/faq/72188), 다우오피스 ‘사이트 어드민’ [근거](../products/daouoffice.md#역할-이름). 다르게: 네이버웍스 ‘Admin’ [소개](https://help.worksmobile.com/ko/admin-guides/overview/), flex는 따로 없음 [근거](../products/flex.md#메뉴-이름과-배치). Google·Microsoft·아임웹·네이버웍스는 2026-12-26 검색 요약으로 확인. 카카오워크·하이웍스·두레이는 확인 못 함 | ‘관리자 시스템’, 일부 문구는 ‘관리자 화면’ | 확정: ‘관리자 시스템’ 유지. ‘관리자’는 사람의 역할에만 씀 |
| 관리자 메뉴의 단계 | 업무별 메뉴 아래 하위 메뉴와 탭: 네이버웍스 [근거](../products/naverworks.md#서비스별-메뉴-이름). 묶음 제목 아래 항목을 펼침: flex [근거](../products/flex.md#관리자-설정-메뉴). 두 단계까지: Apple, GitLab [근거](../products/design-guides.md#메뉴의-단계와-묶음) | 왼쪽 메뉴와 본문 탭. ‘정책 설정’ 하나에 근무·휴가·결재가 섞임 | 확정: 왼쪽은 업무별 1단계, 나머지는 본문 탭. 탭 이름만으로 내용을 예상하기 어려웠다는 토스 사례 [근거](../products/toss.md#섞인-기능을-다시-묶기)가 있어 탭에 업무 이름을 그대로 씀 |
| 같은 업무의 이름 | 다우오피스는 관리자의 업무별 설정을 사용자 메뉴와 같은 이름으로 둠 [근거](../products/daouoffice.md#관리자-메뉴) | 메뉴 ‘결재’와 제목 ‘전자결재’, 메뉴 ‘일정’과 제목 ‘회사 캘린더’ | 확정: 메뉴, 제목, 이력에서 같은 업무 이름. 관리자 메뉴에서 회사 정보나 기준을 정하는 곳은 ‘설정’(회사 설정, 근태 설정, 결재 설정), 사람과 조직의 자료를 고치는 곳은 ‘관리’(조직 관리)를 붙이고, 둘이 섞이거나 조회만 하는 ‘보안’에는 붙이지 않음 |
| 조직과 계정을 다루는 메뉴의 이름 | ‘조직 관리’ 안에 조직 설계·멤버 관리·직위 체계: 다우오피스 [근거](../products/daouoffice.md#관리자-메뉴). 다르게: 네이버웍스 ‘구성원’ [근거](../products/naverworks.md#관리자-메뉴-구성), flex ‘구성원 관리’ [근거](../products/flex.md#메뉴-이름과-배치) | ‘조직·계정’ | 확정: ‘조직 관리’. 계정 발급을 찾을 때 덜 떠오를 수 있음 |
| 근무와 휴가를 묶는 이름 | ‘근태’ 아래 근무·부재: 네이버웍스 [근거](../products/naverworks.md#관리자-메뉴-구성). ‘근태 관리’ 아래 근무·휴가: flex 관리 메뉴 [근거](../products/flex.md#메뉴-이름과-배치). 다르게: flex의 본인용 메뉴는 ‘근무’와 ‘휴가’로 나눔 | ‘근태·휴가’, 그 안의 탭은 ‘내 근태’, ‘내 휴가’ | 확정: ‘근태’, 탭은 ‘내 근무’, ‘내 휴가’. 휴가를 찾는 구성원에게는 덜 분명할 수 있음 |
| 변경 이력의 상위 메뉴 | ‘보안’ 아래: flex ‘결제·보안 > 감사 로그’ [근거](../products/flex.md#관리자-설정-메뉴), 다우오피스 ‘보안 관리 > 관리자 업무 기록’ [근거](../products/daouoffice.md#관리자-메뉴), Slack ‘Security > Audit logs’ [근거](../products/slack.md#관리자-감사-로그). 다르게: 네이버웍스는 1단계 ‘감사’ 아래 Admin·로그인·게시판 등 [감사](https://help.worksmobile.com/ko/admin-guides/audit/admin/), Google Workspace ‘보고 > 감사 및 조사 > 관리자 로그 이벤트’ [관리자 로그](https://support.google.com/a/answer/4579579?hl=ko), Atlassian ‘Insights > Audit log’ [감사 로그](https://support.atlassian.com/security-and-access-policies/docs/view-audit-log-activities/)(뒤 세 곳은 2026-12-26 검색 요약으로 확인). 두레이·카카오워크·하이웍스는 확인 못 함 | 1단계 메뉴 ‘변경 이력’ | 확정: ‘보안’. 그 안에 ‘변경 이력’ 탭. 지금은 내용이 하나뿐인 점이 약점 |
| 사람의 자료 처리와 회사 기준 | 함께: 네이버웍스. 처리는 왼쪽 메뉴, 기준은 ‘설정’: flex [근거](../products/flex.md#메뉴-이름과-배치) | 처리는 그룹웨어의 ‘인사 관리’, 기준은 관리자 | 확정: 둘 다 관리자 시스템에 두고 권한마다 받은 메뉴만 보임 |
