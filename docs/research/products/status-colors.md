# 상태를 나타내는 색

조사일 2026-12-28 · 범위: 디자인 시스템이 정한 색의 뜻, 대기·진행 중·완료·주의·오류의 색, 색을 지키게 하는 방법. 공개 문서와 코드로 확인했다.

## 국내

- **당근 SEED** 초록은 완료·승인, 노랑은 만료 임박·제출 누락, 빨강은 거절·제재·편집 불가, 회색은 상태가 없는 초기 상태다. — [Badge](https://raw.githubusercontent.com/daangn/seed-design/dev/docs/content/components/badge.mdx)
- **당근 SEED** 잠재적 문제를 미리 알리면 경고, 심각한 오류나 즉시 조치가 필요하면 위험이다. — [Callout](https://raw.githubusercontent.com/daangn/seed-design/dev/docs/content/components/callout.mdx)
- **당근 SEED** 색만으로 정보를 전하지 않고 글자나 아이콘을 함께 쓴다. — [포용적 디자인](https://raw.githubusercontent.com/daangn/seed-design/dev/docs/content/foundations/inclusive-design.mdx)
- **토스 TDS** 공개 문서의 배지는 색 이름으로 고르고 색마다 정한 뜻은 없다. 진한 배지는 강조, 옅은 배지는 덜 눈에 띄게 할 때 쓴다. — [Badge](https://tossmini-docs.toss.im/tds-mobile/components/badge/)
- **토스** 의미 색은 대상, 역할, 변형으로 이름을 짓고 밝은·어두운 화면의 값을 따로 둔다. — [색 개편](https://toss.tech/article/tds-color-system-update)
- **채널톡 Bezier** 성공은 초록, 경고는 주황, 심각은 빨강이다. — [색 토큰](https://raw.githubusercontent.com/channel-io/bezier-react/main/packages/bezier-tokens/src/beta/semantic/light-theme/color.json)

## 해외

- **Atlassian** 초안·비활성은 중립, 진행 중은 정보, 대기는 주의, 승인은 성공, 거절·실패는 위험이다. — [Lozenge](https://developer.atlassian.com/platform/forge/ui-kit/components/lozenge/)
- **Workday(인사)** 회색은 할 일 없음, 주황은 조치할 일, 파랑은 진행 중, 초록은 완료, 빨강은 오류다. — [Status Indicator](https://unpkg.com/@workday/canvas-kit-docs@15.0.6/dist/mdx/react/status-indicator/StatusIndicator.mdx)
- **Gusto(급여)** 승인 대기는 주의, 단순 대기는 정보, 기한이 지나면 오류, 완료는 성공이다(공개 SDK 코드). — [급여 상태](https://raw.githubusercontent.com/Gusto/embedded-react-sdk/main/src/components/Payroll/PayrollStatusBadges/payrollStatusConfig.ts)
- **IBM Carbon** 회색은 시작 전·초안, 파랑은 진행 중이다. 할 일이 없으면 상태 표시 대신 일반 글자를 쓴다. 회색 ‘Pending’은 승인이 아니라 자원을 기다리는 작업이다. — [Status indicators](https://www.carbondesignsystem.com/patterns/status-indicator-pattern)
- **Shopify Polaris** 같은 상태에는 앱 전체에서 같은 색을 쓴다. — [Badge](https://shopify.dev/docs/api/app-home/polaris-web-components/feedback-and-status-indicators/badge)
- **GOV.UK** 같은 태그는 어디서나 같은 색이다. 대기는 노랑, 비활성은 회색이다. — [Tag](https://design-system.service.gov.uk/components/tag/)
- **GOV.UK** 할 일 목록의 완료는 바탕색을 빼 남은 일이 눈에 띄게 한다. — [Complete multiple tasks](https://design-system.service.gov.uk/patterns/complete-multiple-tasks/)
- **WCAG 2.2** 색만으로 정보를 전하지 않는다. 일반 글자의 명암비는 4.5:1 이상이다. — [색 사용](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html), [명암비](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

## 확인 필요

- 당근, 토스, 채널톡, LINE의 진행 중·대기 색: 정한 글을 찾지 못함.
- 상태와 색의 짝이 맞는지까지 검사하는 공개 린트: 찾지 못함. 확인한 린트는 토큰을 썼는지만 본다.
