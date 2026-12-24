# 앱 제작 방식, 로그인 유지, 코드 서명

조사일 2026-12-23 · 범위: Windows·iPhone·Android 앱을 웹과 한 벌로 관리하는 방식, 앱에서 로그인을 유지하는 기간. Windows 코드 서명은 2026-12-25 조사.

## 제작 방식

| 방식 | 화면 관리 | 판단 |
| --- | --- | --- |
| Tauri 2(Windows) + Capacitor 9(모바일) | 웹 React 화면을 그대로 담는다. [Tauri](https://v2.tauri.app/start/), [Capacitor](https://capacitorjs.com/docs) | **채택.** 화면을 한 번 고치면 웹과 앱에 함께 반영 |
| React Native | 모바일 화면을 따로 만든다. | 보류. 실제 기기에서 대화 화면이 불편할 때 다시 검토 |
| Flutter | 웹까지 모든 화면을 다시 만든다. | 도입 안 함 |

웹 화면만 감싼 앱은 [App Store 심사 지침 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality)에 따라 거절될 수 있다. 스토어 공개 전에 화면 파일을 앱에 넣고 알림·파일·카메라를 기기 기능으로 연결한다.

## 로그인 유지

| 자료 | 확인한 내용 |
| --- | --- |
| [Slack 세션 기간](https://slack.com/help/articles/115005223763-Manage-session-duration) | 관리자가 세션 기간을 정한다. 기본은 계속 로그인(이전 도움말 기준) |
| [Microsoft Entra 로그인 빈도](https://learn.microsoft.com/en-us/entra/identity/authentication/concepts-azure-multi-factor-authentication-prompts-session-lifetime) | 기본 90일 |
| [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) | 가장 낮은 인증 단계(AAL1)에서 30일 이내 재인증 권고 |

**판단** 앱만 로그인 후 30일을 유지하고 웹과 플랫폼 운영자는 기존 시간을 유지한다(2026-12-23 확정). 네이버웍스의 앱 세션 기간은 공식 자료에서 찾지 못했다.

## Windows 코드 서명

서명이 없으면 설치할 때 SmartScreen 경고가 뜨고, 스마트 앱 컨트롤이 켜진 PC에서는 막힐 수 있다. 인증서로 서명하면 게시자 이름이 보이고 신뢰가 다음 버전으로 이어진다. 다만 처음에는 서명해도 경고가 뜰 수 있고, 비싼 EV 인증서도 같다([SmartScreen 평판](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)).

| 방법 | 비용 | 조건과 판단 |
| --- | --- | --- |
| [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) | [월 약 $9.99](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) | **추천.** 한국은 조직만 신청할 수 있고 개인은 미국·캐나다만 된다. 유료 Azure 구독([무료·체험 구독은 불가](https://learn.microsoft.com/en-us/azure/artifact-signing/faq)), 조직 웹사이트와 그 도메인의 이메일, 신청하는 대표 개인의 정부 발급 신분증이 필요하다. 심사는 1~30영업일이고 추가 서류를 요청받으면 더 걸릴 수 있다. 키 파일 없이 [Tauri 빌드](https://v2.tauri.app/distribute/sign/windows/)에서 서명한다. |
| [Certum Standard(클라우드)](https://shop.certum.eu/standard-code-signing-in-the-cloud.html) | 1년 €209부터 | 대안. [개인도 신청할 수 있다](https://www.certum.eu/en/cert_offer_code_signing/). 접속할 때 휴대폰 앱의 인증 코드가 필요하다. 인증서 하나는 최대 459일이라 다시 발급받아야 한다. |
| [그 밖의 일반(OV) 인증서](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) | 연 $150~300 | 보류. 비용과 키 관리에서 Certum보다 나은 점을 찾지 못했다. Artifact Signing을 쓸 수 없는 지역의 대안으로 안내된다. 키를 하드웨어 보안 장치에 두어야 한다. |
| [Microsoft Store](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) | MSIX는 무료 | 보류. 경고가 없지만 Tauri는 [EXE·MSI만 만들고](https://v2.tauri.app/distribute/microsoft-store/), 이 형식은 스토어에 올릴 때도 인증서가 필요하다. |
| EV 인증서 | 연 $400 이상 | 도입 안 함. 경고를 줄이는 효과가 일반 인증서와 같다. |

**추천(검토 중)** 사업자 등록과 도메인 준비가 끝나면 조직으로 Artifact Signing을 신청하고, 거절되면 Certum을 쓴다. 심사가 30영업일(약 6주)이거나 그보다 더 걸릴 수 있어 2026-12-25에 바로 신청해도 2027-02-01 첫 실도입 전에 끝나지 않을 수 있다. 서명 없이 시작하고 설치 안내를 따로 줄지는 정해야 한다.

**확인하지 못한 것** Artifact Signing의 한국 조직 지원은 설정 문서(2026-05-21)에만 있고, 서명 방법 비교 문서(2026-11-10)는 미국·캐나다·EU·영국만 적었다. 신청 화면에서 한국을 고를 수 있는지, 개인사업자도 조직으로 인정하는지(설정 문서는 신청 대상을 “an Organization or a DBA”로 적는다), Certum의 인증 코드 입력을 GitHub Actions에서 자동으로 처리할 수 있는지는 확인이 필요하다.
