# 토스

조사일 2026-12-18 · 범위: 설명 문구 없이 이해시키는 방법과 남기는 설명(토스·토스뱅크·토스증권·앱인토스 공개 글), 입력 오류 표시 시점(2026-12-24), 오류 안내에 담을 내용(2026-12-25), 섞인 기능을 다시 묶은 과정(2026-12-26).

## 원칙

- 제품 원칙 10가지(2025-09): Clear Action, One Thing, Explain Why, Minimum Features 등. 설명 없이 행동하게 하는 원칙과 이유는 설명하라는 원칙이 함께 있다. — [토스피드](https://toss.im/tossfeed/article/tossproductprinciples)
- 라이팅 원칙(2022-11): 다음 화면을 예상하게(Predictable hint), 빈 문장 제거, 핵심만. — [toss.tech](https://toss.tech/article/8-writing-principles-of-toss)
- 단순함은 “알아야할 것이나 배워야할 것이 없고 본능적으로 이해할 수 있는 상태”(2018). — [토스피드](https://toss.im/tossfeed/article/importance-simplicity)

## 이름과 기본값

- ‘내 문서함’을 ‘주민센터-증명서 떼기’로 바꿔 사용자의 멘탈 모델에 맞췄다(2023-09). — [toss.tech](https://toss.tech/article/mydoc)
- 송금에서 은행 선택을 없애고 계좌번호로 은행 3곳을 추천한다(2024-01). — [toss.tech](https://toss.tech/article/toss-money-transfer-bank-recommendation)
- 법인카드 영수증 용도·인원을 자동 입력해 마감 놓침이 약 40%에서 5%로 줄었다(2023-03). — [toss.tech](https://toss.tech/article/real-reason)

## 섞인 기능을 다시 묶기

- ‘내 문서함’ 개편에서 처음에는 정보 위계부터 정리하려고 ‘증명서 발급’과 ‘조회∙납부’ 탭으로 나눴다. 탭 이름만 보고 안에 무엇이 있을지 예상하기 어렵고 둘째 탭이 덜 눈에 띈다는 문제가 남아, 모두 펼친 뒤 사용자의 행동별로 다시 묶었다. 찾아올 이유가 없는 기능은 메뉴에서 빼고 알림으로 보냈다(2023-09). 소비자 앱의 사례다. — [toss.tech](https://toss.tech/article/mydoc)

## 질문과 익숙한 UI

- 보험금 청구 첫 질문을 “서류 있나요?”로 바꾸고 설명 페이지 대신 서류 이미지를 보여 줘 그 화면 이탈이 50% 줄었다(2022-12). — [toss.tech](https://toss.tech/article/insurance-claim-process)
- 숨은 제스처를 모션 튜토리얼로 알리려다 실패하고, 익숙한 탭 UI로 바꿔 달력 열람이 약 4배가 됐다(2023-01). — [toss.tech](https://toss.tech/article/thinking-user-perspective)

## 결과를 말하는 버튼과 미리보기

- 버튼에 “광고 보고”, “30초 광고 보기”를 붙이자 부정 피드백이 줄고 클릭이 늘었다(2025-11, 수치 비공개). — [toss.tech](https://toss.tech/article/42221)
- 앱인토스 다크패턴 정책은 “CTA 버튼만 보고 다음 행동을 예측할 수 없을 때”를 금지한다. — [앱인토스](https://developers-apps-in-toss.toss.im/landing-page/landing-page-en/design/consumer-ux-guide)
- 조회 전에 결과 미리보기(예시 차트)를 보여 줘 완료율이 67% 올랐다(2023-03). 시니어는 예시를 실제 데이터로 오인해 예시 표시가 필요했다. — [toss.tech](https://toss.tech/article/value-first-cost-later), [시니어 리서치](https://toss.tech/article/senior-usability-research)

## 코치마크 대신

- 홈 리포트 진입을 배지·코치마크 없이 플로팅 카드로 바꿔 CTR·CVR이 약 3배가 됐다(2026-09). — [toss.tech](https://toss.tech/article/asset_management)

## 오류와 경고

- “최고의 에러는 발생하지 않는 것”, 남길 때는 사용자가 해결할 수 있는지 알린다(2022-09). — [toss.tech](https://toss.tech/article/how-to-write-error-message)
- 오류에는 상황, 이유, 해결 방법을 담는다. 토스트에 내용이 많으면 다이얼로그로 바꾼다. — [toss.tech](https://toss.tech/article/how-to-write-error-message)
- 이미 아는 정보는 생략하고 지금 꼭 확인할 내용만 전한다. — [toss.tech](https://toss.tech/article/8-writing-principles-of-toss)
- 경고 문구는 화면에 채우지 않고 실수했을 때만 알린다(2018). — [토스피드](https://toss.im/tossfeed/article/importance-simplicity)
- 외국인 본인인증에서 실패 이유를 알리지 않던 문제를 고쳐 통과율이 약 15% 올랐다(2026-03). — [toss.tech](https://toss.tech/article/45787)

## 입력 오류 표시 시점

- 입력 중 규칙을 어긴 순간 띄운다. 첫 글자에는 뜨지 않았다(예제에 직접 입력, 문서에 정한 문장 없음). — [TDS TextField](https://tossmini-docs.toss.im/tds-mobile/components/TextField/text-field/)

## 목록 행

2026-12-25 확인.

- 목록 행을 왼쪽(아이콘·그림), 가운데(글), 오른쪽(보조 정보·조작)으로 나누고 화살표를 켤 수 있다. — [TDS ListRow](https://tossmini-docs.toss.im/tds-mobile/components/ListRow/list-row-overview/)
- 목록 머리는 제목이 필수이고 오른쪽에 글자나 화살표를 둔다. — [TDS ListHeader](https://tossmini-docs.toss.im/tds-react-native/components/list-header/)

## 남긴 설명

- 메모를 채팅으로 오해하는 사용자(100건 중 5~10건)가 있어 “나만 볼 수 있는 메모” 한 줄을 넣었다(개선 후 수치 없음). — [toss.tech](https://toss.tech/article/thinking-user-perspective)
- 가입 실험 5종 중 본인인증이 왜 필요한지 맥락을 넣은 안만 이겼다(2023-09, 차이 작음). — [toss.tech](https://toss.tech/article/signup)
- 로그인·알림 동의는 관련 기능을 고른 뒤 이유가 보이게 요청한다. 빈 화면에는 이유를, 결과에는 의미를 붙인다(2026-10). — [앱인토스 ①](https://toss.im/apps-in-toss/blog/mini-app-login-notification-timing), [앱인토스 ③~⑤](https://toss.im/apps-in-toss/blog/mini-app-ux-screen-design-guide)

## 법정 문구

- 대출 약관은 문구를 줄이지 않고 핵심을 강조해 읽히게 바꿔 전환율이 4.6%p 올랐다. 한 문장씩 나눈 안은 더 낮았다(2026-12). — [toss.tech](https://toss.tech/article/terms)

## 안 읽음 표시

조사일 2027-01-02.

- 탭에 새 소식이 있으면 오른쪽 위에 빨간 동그라미(`redBean`)를 붙이고, 화면 읽기 프로그램에는 “(업데이트 있음)”으로 알린다. 숫자 표시 기준은 찾지 못했다. — [TDS Tab](https://tossmini-docs.toss.im/tds-mobile/components/tab/)

## 확인 필요

- Simplicity 24 세션 “어려운 기능, 꼭 설명해야 할까?” 본문(페이지가 막혀 제목만 확인). — [Simplicity 24](https://toss.im/simplicity-24)
- 되돌리기(토스트 + 실행 취소)를 공식 문서로 권장한 근거(토스트 버튼 기능만 확인).
