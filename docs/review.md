# 구현 전 통합 검토

[회사 발급 계정 정책](product/managed-accounts.md)과 [계정 화면 9종](design/managed-accounts.html)이 아래 검토본의 가입·초대·회사 선택과 권한 설정에 관한 이전 내용보다 우선한다.

## 첫 출시 확정 사항

2026년 12월 13일에 **1A · 2A · 3A**로 확정했다. 기존 8개 기능 안에 아래 항목을 포함한다. 기획·화면·기술 설계와 공용 UI를 승인하고 [제품 구현](../apps/server/README.md)에 착수했다.

[HTML 검토본](design/review.html#decisions) · [114개 화면](design/review.html#gallery) · [업무 정책](product/policies.md) · [인수 계획](../tests/acceptance/README.md)

| 선택 | 첫 출시 범위 | 처리 기준 |
| --- | --- | --- |
| 1A | [모바일 웹 출퇴근](design/review.html#91) | 외근자도 휴대폰 브라우저에서 출퇴근을 기록하고 당일 내역을 확인한다. [응답이 끊기면](design/review.html#94) 재전송 전에 현재 근무를 조회한다. |
| 2A | [근태 정정 신청](design/review.html#107)과 [검토](design/review.html#108) | 본인이 기존 기록의 변경 시각과 사유를 제출하면 담당 범위의 다른 인사 담당자가 승인하거나 사유와 함께 반려한다. 원본과 판단 이력을 보존한다. |
| 3A | [휴가 잔액 관리](design/review.html#83) | 기존 인사 담당자는 담당 범위 안에서 휴가 부여·이월·조정을 처리한다. 현재는 인사 기록·계약, 근태 정정, 휴가 원장 기능을 구분해 부여할 수 있다. |

**공통 원칙**　인사 담당자는 자신의 잔액을 직접 바꾸거나 본인 근태 정정을 승인하거나 반려할 수 없다. 담당 가능한 다른 사람이 없으면 처리 대기 상태로 두고 권한 관리자가 다른 담당자를 배정한다. 관리자라는 이유만으로 인사 접근 권한을 주지 않는다. 본인 휴가 신청과 개인 잔액 확인은 별도다.

## 현재까지 정한 방향

- 한 회사 약 40명에서 시작한다. 회사마다 계정·소속·권한·자료·테마·정책을 분리한다. 같은 사람도 다른 회사에서는 별도 계정을 발급받는다. [발급과 복구](architecture/provisioning.md)
- 한국어 웹을 먼저 개발한다. 외부 접속과 개인 기기를 허용한다. 이후 Windows와 macOS 순으로 검토한다. [메뉴와 정보 구조](product/ia.md)
- [8개 기능](product/prd.md)을 정식 첫 출시 범위로 정한다. 한 달 안에 가상 자료로 대표 사용자 9명과 대화·업무 흐름을 확인하는 일정은 제안이다. 40명 도입과 전체 기능 완료 날짜는 별도로 판단한다.
- 개발자 슈퍼계정은 사전 고객사 승인 없이 모든 회사의 개인 대화·계약 문서까지 접근한다. 대상은 한 번에 한 회사로 제한한다. 비밀번호 재확인, 작업 사유와 실제 주체를 기록한다. 모든 역할이 아이디와 비밀번호만으로 로그인한다. 2단계 인증은 [플랫폼 운영자](https://github.com/dhkim1522/mingle/issues/157)부터 도입하고 [구성원](https://github.com/dhkim1522/mingle/issues/167)은 후속 계획이다. 실자료 도입 전 [위험과 대응](architecture/delivery.md)을 다시 확인한다.

**통합 검토에 포함한 기본안**　[병렬 합의](design/review.html#97)는 전원이 동의해야 통과한다. 미처리 결재자의 계정이 정지되면 [해당 문서를 종료](design/review.html#104)하고 새 결재선으로 다시 올린다. 두 규칙과 [개발 표준안](architecture/engineering.md)은 이번 세 가지 선택과 구분해 구현 승인 시 함께 검토한다.

## 화면과 정책을 함께 볼 순서

| 검토할 상황 | 시작 화면과 비교 대상 | 관찰할 결과 |
| --- | --- | --- |
| 계정 복구와 접근 종료 | [발급 결과](design/managed-accounts.html#4) · [내 계정](design/managed-accounts.html#6) · [권한 회수](design/review.html#71) | 재발급하면 이전 비밀번호와 세션을 사용할 수 없다. 다른 계정으로 접속해도 이전 회사 자료와 입력이 보이지 않는다. |
| 대화와 업무의 서로 다른 공개 범위 | [개인 대화](design/review.html#109) → [공유할 내용](design/review.html#110) → [참여자](design/review.html#111) → [다른 팀원](design/review.html#87) | 팀에는 작성한 업무만 공개한다. 원문은 대화 참여자가 열 수 있다. |
| 보드와 달력 | [편집](design/review.html#44) → [두 보기](design/review.html#45) · [독립 회의](design/review.html#88) | 마감일을 옮겨도 회의는 원래 시각을 유지한다. |
| 회사의 정책 변경 | [미설정](design/review.html#113) · [근무](design/review.html#79) · [휴가](design/review.html#80) · [결재](design/review.html#81) · [발행 충돌](design/review.html#82) | 팀 예외 적용과 회사 공통 규칙을 구분한다. 동시에 바뀐 규칙은 다시 확인한다. |
| 신청과 처리 | [휴가 결재](design/review.html#7) · [병렬 합의](design/review.html#97) · [대결](design/review.html#99) · [참조](design/review.html#112) | 승인 권한의 근거가 다르다. 참조자에게는 판단 버튼이 보이지 않는다. |
| 인사 자료·기록 경계 | [계약 버전](design/review.html#78) · [회사 변경 이력](design/review.html#54) · [운영자 접근](design/review.html#57) · [운영 기록](design/review.html#59) | 인사, 고객사 관리, 운영자 이력이 분리된다. 접근 종료 후 운영자 본인의 제한된 활동 내역만 확인한다. |

## 도입할 때 채울 값

| 시점 | 담당과 입력 | 미입력 시 |
| --- | --- | --- |
| 첫 실제 발급 전 | 운영 책임자가 고객사 식별자, 최초 최고관리자, 신원 확인과 임시 비밀번호 전달 경로를 확인한다. | 가상 데이터로만 검토한다. |
| 근무 기록 전 | 회사 관리자가 시간대·근무표·휴게·장소·대상 팀과 적용일을 정한다. | 해당 근무 유형은 사용할 수 없다. |
| 휴가·결재 전 | 인사 담당자가 연차 기초 잔액을 대조한다. 관리자는 부여·이월·환산, 결재자·위임·금액 기준을 입력한다. | 미설정 규칙으로 상신하거나 차감하지 않는다. |
| 실제 첨부·계약 도입 전 | 책임자가 파일 상한과 형식, 접근 담당자, 운영비, 삭제·보관 방침과 복구 절차를 확인한다. | 가상 원본으로만 시험한다. |
| 전사 확대 전 | 두 회사 격리, 권한 회수, 동시 40명·120명, 복원 훈련과 [운영 판단표](product/pilot.md)의 증거를 남긴다. | 결과 확인 전에는 전사 확대 판단을 보류한다. |

보관 상품·복구 목표 시간과 손실 한도·상시 대응 체계는 안정화 시점에 정한다. 네이버웍스 가져오기, SSO와 두 번째 고객사 도입은 별도 검토한다. 시안의 이름, 날짜, 시간, 금액, 파일 크기는 예시다.

## 기술·실행 검토

**시범판 인프라 v2 · 검토 중**　[로그인](design/mingle-v1/index.html#login) · [다시 로그인](design/mingle-v1/index.html#login-return) · [웹 응답 시간 기준](product/prd.md#웹-응답-시간) · [시스템 구성도](architecture/system-design.md#시범판-인프라-v2) · [실측과 후보 목표](architecture/infra-review.html#goals) · [전환과 복귀](architecture/delivery.md#전환과-복귀)

[시스템 구성](architecture/system-design.md) · [데이터 관계도](architecture/domain-model.md) · [물리 설계](architecture/storage.md) · [API 계약](architecture/api.md) · [접근 권한](architecture/access.md) · [개발 표준안](architecture/engineering.md)

화면은 고정된 예시를 클릭해 비교하는 검토용 HTML이다. 서버 인증, 인사 원장 계산, 접근 차단과 부하 시험은 제품 구현 이후에 검증한다. 시안에서 다른 인물로 넘어가는 버튼은 검토를 위한 시점 전환이다.
