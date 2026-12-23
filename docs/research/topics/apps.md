# 앱 제작 방식과 로그인 유지

조사일 2026-12-23 · 범위: Windows·iPhone·Android 앱을 웹과 한 벌로 관리하는 방식, 앱에서 로그인을 유지하는 기간.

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
