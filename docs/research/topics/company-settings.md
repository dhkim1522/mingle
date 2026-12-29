# 회사 설정

조사일 2026-12-26 · 범위: 관리자가 회사 이름, 로고, 도메인을 정하는 화면, 변경 이력, 관리자 메뉴의 구성(2026-12-26). 공식 문서로 확인했고 직접 써 보지는 않았다. 로고를 보여 주는 자리는 [회사 로고와 서비스 이름](branding.md)에 있다.

| 항목 | 비교 제품 | 밍글 현재 | 판단 |
| --- | --- | --- | --- |
| 이름과 로고의 위치 | 한 화면: flex [근거](../products/flex.md#회사-정보-설정), Notion [근거](../products/groupware.md#notion), Slack Enterprise [근거](../products/slack.md#워크스페이스-이름과-도메인-설정). 따로: 네이버웍스 [근거](../products/naverworks.md#회사-이름과-도메인-설정), Microsoft 365 [근거](../products/microsoft-365.md#설정-위치) | 로고만 ‘테마·시간대’에 있음 | 확정(2026-12-26): ‘회사 설정’ 한 화면 |
| 이름을 바꾸는 사람 | 소유자: Slack, Notion. 권한 있는 관리자: flex | 플랫폼 운영자 | 확정(2026-12-26): 최고관리자 |
| 로고 확인 | 저장 전 미리보기: Google [근거](../products/groupware.md#google-workspace). 자르기: Slack | 맞추는 동안 PC·모바일 자리로 미리보기 | 확정(2026-12-26): 실제 보일 자리로 미리보기 |
| 도메인의 위치 | 설정 안의 별도 메뉴: 네이버웍스, Microsoft 365, Google. 보안 설정 안: Slack | 관리 메뉴의 ‘회사 도메인’ | 확정(2026-12-26): ‘회사 설정’의 한 줄 |
| 도메인 확인 | DNS 값 추가 뒤 확인: 네이버웍스, Google | 같은 방식. 값을 직접 선택해 복사 | 확정(2026-12-26): 연결 창에서 복사 버튼 제공 |
| 변경 이력의 위치 | 관리 영역 한곳에서 기간·사람·이벤트로 거름: flex [근거](../products/flex.md#관리자-감사-로그), Slack Enterprise [근거](../products/slack.md#관리자-감사-로그), [Google Workspace](https://knowledge.workspace.google.com/admin/reports/admin-log-events). 네이버웍스는 ‘감사’ 메뉴에 따로 둠 [감사](https://help.worksmobile.com/ko/admin-guides/audit/admin/) | 관리 메뉴 ‘변경 이력’(분류·기간)과 정책 설정의 ‘발행 이력’ 창이 같은 자료를 보여 줌 | 확정(2026-12-26): 정책 설정의 버튼을 없애고 관리 메뉴 한곳으로. 영역별·사람별 조회는 이후 확장([#218](https://github.com/dhkim1522/mingle/issues/218)) |
| 변경 이력에 남기는 값 | Workday는 새 값, 이전 값, 변경한 사람, 시각을 남긴다고 설명함. 버전 번호는 나오지 않음([감사 기록](https://doc.workday.com/admin-guide/en-us/manage-workday/tenant-configuration/auditing/dan1370797846272.html), 2026-12-29 확인) | 변경 일시, 변경자, 버전, 적용일, 기록 번호 | 확정(2026-12-29): 화면에서 버전을 없앰. 서버에는 계속 저장 |
| 관리자 메뉴의 구성 | 업무별 묶음 제목 아래 항목을 펼침, 항목마다 한 화면: flex [근거](../products/flex.md#관리자-설정-메뉴). 서비스를 고른 뒤 메뉴·하위 메뉴·탭: 네이버웍스 [근거](../products/naverworks.md#관리자-메뉴-구성) | 관리 홈, 회사 설정, 조직 관리, 근태 설정, 결재 설정, 보안. 안에서는 본문 탭으로 나눔 | 확정(2026-12-26): ‘정책 설정’을 없애고 업무별 1단계 메뉴와 본문 탭으로 나눔. 기준은 [역할 이름과 메뉴 위계](naming-hierarchy.md). 휴일은 근무가 아니라 회사에 |

도메인을 따로 두는 제품은 메일과 여러 도메인까지 함께 관리한다. 밍글의 도메인은 하나이고 지금은 새 계정의 아이디에만 쓴다.
