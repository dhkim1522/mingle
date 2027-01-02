# 해외 디자인 기준

조사일 2026-12-26 · 범위: GOV.UK, Apple HIG, Material 3, NN/g, WCAG 2.2, Windows UX 지침이 설명 문구를 다루는 기준(2026-12-18), 메뉴의 단계와 묶음(2026-12-26), 아바타의 상태 배지(2026-12-26).

## GOV.UK

- “Do not use help text to explain the interface. If you have to do that, you've made your service too complicated.” 도움말은 리서치에서 필요가 확인될 때만 둔다. — [Service Manual](https://www.gov.uk/service-manual/design/help-text)
- 힌트는 대다수에게 필요한 내용만 짧은 한 문장으로, 일부만 필요한 정보는 펼침(details)에 둔다. — [Text input](https://design-system.service.gov.uk/components/text-input/), [Details](https://design-system.service.gov.uk/components/details/)
- 경고 버튼은 쉽게 되돌릴 수 없는 결과에만 쓰고, 법적 결과 같은 중요 사항은 경고 문구로 알린다. — [Button](https://design-system.service.gov.uk/components/button/), [Warning text](https://design-system.service.gov.uk/components/warning-text/)

## Apple HIG

- “Ideally, people can understand your app or game simply by experiencing it”. 온보딩은 짧고 건너뛸 수 있게, 합리적인 기본값을 둔다. — [Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding)
- 표준 컴포넌트 사용법은 설명하지 않는다. 컨트롤 설명에 긴 글이 필요하면 설계를 단순화한다. — [Offering help](https://developer.apple.com/design/human-interface-guidelines/offering-help)
- 흔하고 되돌릴 수 있는 작업에는 파괴적이어도 알림을 띄우지 않고, 버튼은 “Delete”처럼 구체적으로 쓴다. — [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts)

## Material 3

- 다이얼로그는 드물게, 제목에 “Are you sure?”를 피하고 확인 버튼은 동작으로 쓴다. — [Dialogs](https://m3.material.io/components/dialogs/guidelines)
- 선택을 고칠 수 있게 스낵바에 Undo를 둔다. 웹에서는 사라지는 정보를 다른 방법으로도 알린다. — [Snackbar](https://m3.material.io/components/snackbar/guidelines)
- 중요한 정보를 툴팁에 숨기지 않는다. 행동의 결과와 되돌리는 방법은 알린다. — [Tooltips](https://m3.material.io/components/tooltips/guidelines), [Style guide](https://m3.material.io/foundations/content-design/style-guide)

## NN/g

- “It's best if the system doesn't need any additional explanation.” 필요하면 그 순간 그 자리에서 보여 준다. — [10 Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)
- 70명 실험에서 모바일 튜토리얼은 성공률·시간을 개선하지 못했고 체감 난이도는 더 높았다(2020). — [Mobile Tutorials](https://www.nngroup.com/articles/mobile-tutorials/)
- 아이콘에는 늘 보이는 글자 레이블이 필요하다. 메뉴를 숨기면 발견성이 20% 넘게 떨어졌다. — [Icon Usability](https://www.nngroup.com/articles/icon-usability/), [Hamburger Menus](https://www.nngroup.com/articles/hamburger-menus/)

## WCAG 2.2

- 3.3.2(A): 입력이 필요하면 레이블이나 안내를 둔다. 과한 안내도 부족한 것만큼 해롭다. — [3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)
- 3.3.5(AAA): 상황별 도움말은 레이블만으로 기능을 설명할 수 없을 때만 필요하다. — [3.3.5](https://www.w3.org/WAI/WCAG22/Understanding/help.html)

## Windows UX 지침

- “text problems often reveal design problems”. 꼭 읽혀야 하는 문구는 조작 요소(버튼)에 둔다(Windows 7 시기 지침). — [UI Text](https://learn.microsoft.com/en-us/windows/win32/uxguide/text-ui)
- 도움말로 나쁜 UI를 고치지 않는다. 범용 “Learn more” 링크는 사용자가 무시해 쓰지 않는다. — [Help](https://learn.microsoft.com/en-us/windows/win32/uxguide/winenv-help)

## 메뉴의 단계와 묶음

- **Apple HIG** 사이드바의 계층은 보통 두 단계까지. 두 단계면 묶음마다 짧고 분명한 제목을 단다. — [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)
- **Windows** 깊은 계층을 피한다. 한 묶음이 7개를 넘으면 더 작은 묶음으로 나누고, 두 단계를 넘으면 현재 위치를 표시한다. — [Navigation basics](https://learn.microsoft.com/en-us/windows/apps/design/basics/navigation-basics)
- **GitLab** 사이드바는 두 단계만 두고 세 번째 단계는 없다. — [Navigation sidebar](https://design.gitlab.com/usability/navigation-sidebar)
- **NN/g** 다른 조건이 같으면 깊은 계층이 더 쓰기 어렵다. 구분이 분명하면 얕은 구조가 맞지만 긴 목록은 놓치기 쉽다. 카드 소팅과 트리 테스트로 확인한다(2013). 범위가 넓은 메뉴를 포괄적인 이름 하나에 숨기면 찾기 어렵다. — [Flat vs. Deep](https://www.nngroup.com/articles/flat-vs-deep-hierarchy/), [Vertical Navigation](https://www.nngroup.com/articles/vertical-nav/)
- **NN/g** 세 번 안에 닿아야 한다는 규칙은 자료로 뒷받침되지 않는다. 이름이 분명한지가 더 중요하다. — [3-Click Rule](https://www.nngroup.com/articles/3-click-rule/)
- **Information Architecture for the World Wide Web**(Rosenfeld·Morville, 1판) 커질 사이트는 좁고 깊은 쪽보다 넓고 얕은 쪽을 택한다. 주 메뉴가 10개를 넘으면 부담이 된다. — [3장](https://files.znu.edu.ua/files/comp.books/books/information_architecture_for_WWW/infoarch/ch03_02.htm)
- **HFI의 연구 정리** 너무 깊어도 너무 넓어도 나쁘고, 주제별로 묶으면 넓은 메뉴의 성능이 나아진다(2003). — [Breadth vs. Depth](https://www.humanfactors.com/newsletters/breadth_vs_depth_we_revisit_this_question.asp) (2차)

- **Atlassian** 제품 메뉴를 위쪽 막대에서 사이드바로 옮겼다. 160명 시험에서 설정은 처음에 찾기 어려웠지만 찾은 뒤에는 위치를 이해했다. 사이드바와 본문 탭을 비교한 시험은 아니다. — [Designing the new navigation](https://www.atlassian.com/blog/design/designing-atlassians-new-navigation)
- **Shopify** 메뉴는 사용자가 하려는 일을 중심으로 짜고 이름은 짧은 명사로 쓴다. 탭은 앱 메뉴로 부족할 때만 보조로 쓴다. — [Navigation](https://shopify.dev/docs/apps/design/navigation)

## 그 밖의 자료

- “Never use a warning when you mean undo.”(Aza Raskin, 2007). — [A List Apart](https://alistapart.com/article/neveruseawarning/)

## 날짜 입력

2026-12-24 확인.

- **Chrome** 기본 날짜 칸에 직접 입력할 수 있고 형식은 칸 안에 회색으로 보인다. 형식은 운영체제 설정을 따르며 웹 페이지가 바꿀 수 없다(Chrome 20 무렵의 오래된 글). — [input type=date FAQ](https://developer.chrome.com/blog/quick-faqs-on-input-type-date-in-google-chrome)
- **MDN** 표시 형식은 사용자 브라우저의 언어·지역을 따르고, `date`가 지원하는 속성에 `placeholder`가 없다. — [input type=date](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/date)
- **Android** 누르면 달력 창이 열리는 칸의 예시 코드가 “MM/DD/YYYY”를 보여 준다. 달력 창의 제목은 “Select Date”다. — [Compose](https://developer.android.com/develop/ui/compose/components/datepickers), [Material Android](https://github.com/material-components/material-components-android/blob/master/docs/components/DatePicker.md)
- **Atlassian** 고정 형식보다 사용자 언어·지역에 익숙한 형식을 쓴다. — [Date time picker](https://atlassian.design/components/datetime-picker/usage)
- **GOV.UK** 형식 예시를 칸 안이 아니라 칸 밖 힌트로 둔다. — [Date input](https://design-system.service.gov.uk/components/date-input/)
- **KRDS** 칸 안에 ‘YYYY-MM-DD’를 두되, 입력하면 사라지므로 형식은 칸 아래 도움말로 안내한다. — [날짜 입력](https://www.krds.go.kr/html/site/component/component_09_01.html)
- **원티드 Montage** 직접 입력하거나 달력에서 고른다. 칸 안 문구나 제목으로 형식을 알리고, 디자인 기준 형식은 ‘YYYY. MM. DD’다. — [Date picker](https://montage.wanted.co.kr/docs/components/selection-and-input/date-picker/design)

## 입력 오류 표시 시점

2026-12-24 확인.

- **IBM Carbon** 칸을 벗어날 때. — [Forms](https://carbondesignsystem.com/patterns/forms-pattern/)
- **Microsoft** 쓸 수 없는 글자는 즉시, 형식은 칸을 벗어날 때(Windows 7 시기 지침). — [Text boxes](https://learn.microsoft.com/en-us/windows/win32/uxguide/ctrl-text-boxes)
- **NN/g** 칸을 벗어난 뒤, 새 비밀번호는 입력 중. — [Errors in forms](https://www.nngroup.com/articles/errors-forms-design-guidelines/)
- **Baymard** 칸을 벗어날 때, 고치면 바로 지움. — [Inline validation](https://baymard.com/blog/inline-form-validation)
- **GOV.UK** 제출할 때만. — [Validation](https://design-system.service.gov.uk/patterns/validation/)
- **A List Apart** 22명 실험에서 칸을 벗어난 뒤가 입력 중보다 7~10초 빨랐다(2009). — [Inline validation](https://alistapart.com/article/inline-validation-in-web-forms/)

## 입력 오류 줄이기

2026-12-24 확인.

- **NN/g** 규칙이 분명할 때만 입력을 제한하고, 실제 목적에 맞을 만한 값을 기본값으로 두며, 형식은 너그럽게 받는다(2015). — [Preventing User Errors](https://www.nngroup.com/articles/slips/)
- **Baymard** 입력 형식 자동 적용은 형식을 미리 보여 줘 도움이 되지만 완벽하게 동작하지 않으면 오히려 해롭다. 형식을 확인하지 못한 값에는 제한을 두지 않는다(2017). — [Input masks](https://baymard.com/blog/input-masking-form-field)
- **GOV.UK** 숫자는 `type="number"` 대신 글자 입력칸에 `inputmode`(정수 `numeric`, 소수 `decimal`)를 쓴다. 복사·붙여넣기를 막지 않고, 알리지 않은 채 입력을 자르지 않는다. — [Text input](https://design-system.service.gov.uk/components/text-input/)
- **GOV.UK** `type="number"`는 Chrome에서 `e`를 뺀 글자를 알림 없이 버리고, 스크롤로 값이 바뀔 수 있다(2020). — [Input type for numbers](https://technology.blog.gov.uk/2020/02/24/why-the-gov-uk-design-system-team-changed-the-input-type-for-numbers/)

## 상태 라벨과 아이콘 상자

2026-12-25 확인.

- **Atlassian** 라벨은 상태처럼 중요한 정보에 쓰고 색만으로 뜻을 전하지 않는다(페이지 뒷부분은 요약으로만 확인). — [Lozenge](https://atlassian.design/components/lozenge/usage)
- **Atlassian** 아이콘 상자는 글 옆에서 아이콘을 돋보이게 할 때 쓰고, 목록·표처럼 촘촘한 곳에는 진한 색을 쓰지 않는다. — [Icon tile](https://atlassian.design/components/icon/icon-tile/usage)

## 설정 저장

2026-12-25 확인.

- **Windows** 앱 설정은 바꾸면 바로 반영하고 확인 버튼을 두지 않는다. — [App settings](https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings)

## 목록 검색의 위치

2026-12-25 확인.

- **PatternFly** 카드 안의 목록·표를 거르는 도구 모음은 카드 안, 목록 위에 둔다. — [Toolbar](https://www.patternfly.org/components/toolbar/design-guidelines)
- **IBM Carbon** 검색 위치는 찾는 범위에 따라 정한다. 전체 검색은 공통 헤더, 표 검색은 표 제목 아래에 둔다. — [Search](https://carbondesignsystem.com/patterns/search-pattern), [Data table](https://carbondesignsystem.com/components/data-table/usage/)
- **SAP Fiori** 표 도구 모음의 왼쪽에 제목, 오른쪽에 검색을 둔다(검색 요약만 확인). — [Table toolbar](https://www.sap.com/design-system/fiori-design-web/v1-145/ui-elements/table-bar/usage)

## 버튼 위계와 여러 항목 처리

2026-12-27 확인.

- **IBM Carbon** 주 버튼은 화면에 하나만 둔다. 공통 헤더, 창, 옆 패널은 따로 센다. — [Button](https://carbondesignsystem.com/components/button/usage/)
- **IBM Carbon** 표에서 하나라도 고르면 표 위에 일괄 동작 줄이 나타나고, 취소하거나 선택을 모두 풀면 사라진다. — [Data table](https://carbondesignsystem.com/components/data-table/usage/)
- **Atlassian** 주 버튼은 화면이나 영역에 하나만 둔다. 여러 개면 서로 눈길을 다툰다. — [Button](https://atlassian.design/components/button/usage)
- **PatternFly** 전체 선택은 도구 모음의 맨 앞에 두고 필터와 전체 동작은 그 오른쪽에 둔다. — [Toolbar](https://www.patternfly.org/components/toolbar/design-guidelines)
- **eBay** 하나 이상 고르면 목록 위에 일괄 처리 줄이 나타나고 고른 개수를 숫자로 보여 준다. — [Bulk edit](https://playbook.ebay.com/design-system/patterns/bulk-editing)
- **SAP Fiori** 화면 전체 동작은 화면 머리나 바닥에, 표의 동작은 표 도구 모음이나 줄에 둔다(검색 요약만 확인). — [Action placement](https://www.sap.com/design-system/fiori-design-web/v1-142/foundations/best-practices/global-patterns/action-placement)
- 확인하지 못함: KRDS 버튼 문서, Material 3 버튼 개수 규칙.

## 여러 단계의 버튼 이름

조사일 2026-12-30 · 검색 결과의 본문 요약으로 확인했다.

- Windows: 되돌릴 수 있는 이동에만 ‘다음’을 쓰고, 실행하는 마지막 단계는 ‘인쇄’, ‘설치’처럼 그 일의 이름을 쓴다. ‘마침’은 무엇을 하는지 분명하지 않아 되도록 쓰지 않는다. — [Wizards](https://learn.microsoft.com/en-us/windows/win32/uxguide/win-wizards)
- GOV.UK: 중간 단계는 모두 ‘계속’으로 통일하고 ‘다음’은 쓰지 않는다. 저장까지 하면 ‘저장하고 계속’이다. — [Question pages](https://design-system.service.gov.uk/patterns/question-pages/), [Button](https://design-system.service.gov.uk/components/button/)

## 아바타의 상태 배지

- **Fluent 2** 아바타에 상태 배지를 붙일 수 있다. 32px 이하에서는 아이콘을 알아보기 어려우므로 툴팁처럼 상태를 글자로도 알려 준다. — [Avatar](https://fluent2.microsoft.design/components/web/react/core/avatar/usage)

## 줄 끝에 버튼이 있거나 없을 때

조사일 2026-12-29 · 일부 줄에만 화살표, X, 복사 버튼이 있는 목록의 배치. 공식 문서로 읽었고 실제 화면은 확인하지 않았다.

- **GitHub** 복사 버튼은 복사할 내용 바로 옆에 두고 항상 보이게 한다. 쓸 수 없는 복사 버튼은 남기지 않고 뺀다. — [Primer Copy](https://primer.style/product/scenario-patterns/copy)
- **Atlassian** 파일 크기는 파일 이름 아래에 둔다. 삭제 버튼은 삭제할 수 있을 때만 나온다(위치는 적혀 있지 않음). — [File card](https://developer.atlassian.com/platform/forge/ui-kit/components/file-card/)
- **Google Drive** 사람 이름 옆 화살표로 권한을 없앤다. 소유자 줄의 모양은 적혀 있지 않다. — [공유 중지·변경](https://support.google.com/drive/answer/2494893?hl=en)
- 버튼이 없는 줄에 빈 자리를 두라고 정한 문서는 찾지 못했다.

## 안 읽음 표시

조사일 2027-01-02.

- **Apple HIG** 탭의 배지는 흰 글자를 넣은 빨간 타원이다. 중요한 정보에만 쓴다. — [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- **Atlassian** 위쪽 메뉴의 안 읽은 알림 수는 진한 빨강(`dangerBold`)으로 한다. — [Badge](https://atlassian.design/components/badge/usage)
- **Carbon** 정확한 수가 중요하면 숫자, 수를 모르거나 중요하지 않으면 점을 쓴다. 숫자는 세 자리까지이고 마지막은 +다. — [Status indicators](https://carbondesignsystem.com/patterns/status-indicator-pattern/#badge-indicator)

## 확인 필요

- Norman 1988판 “When simple things need pictures, labels, or instructions, the design has failed.”는 원문 미확인이라 쓰지 않는다.
- Krug *Don't Make Me Think*의 “eliminate instructions entirely”는 2차 출처로만 확인해 쓰지 않는다.
