# 기기 연동 시험

가상 회사의 관리자(맥북), 팀장(Windows), 팀원(iPhone), 다른 팀 직원(Android)이 각자 기기에서 대화·결재·권한 변경을 주고받는 흐름을 한 번에 확인한다. 계획과 시나리오 표는 [#324](https://github.com/dhkim1522/mingle/issues/324)에 있다. 확인할 항목 전체는 [체크리스트](checklist.md)에 있다.

GitHub Actions의 [기기 시험](../../.github/workflows/devices.yml)이 앱이나 시험을 고친 PR과 매일 새벽 3시에 실행한다. [로컬 러너](../../infra/runner/README.md)를 쓰는 동안에는 수동으로만 실행한다. 병합 조건에는 넣지 않는다. 아래 명령으로 Mac에서도 실행한다.

```sh
pnpm run test:devices                          # 네 대 모두 이 Mac의 브라우저로 대신한다
pnpm run test:devices --apps android           # Android는 에뮬레이터의 앱으로 연다
pnpm run test:devices --apps iphone            # iPhone은 시뮬레이터의 앱으로 연다
pnpm run test:devices --apps android --only 2,5 --show
```

- `--only`는 고른 시나리오만, `--show`는 관리자 창과 앱을 화면에 띄워 실행한다.
- 결과와 단계별 화면은 `test-results/devices`에 남는다. `result.json`에 기기마다 앱과 브라우저 중 무엇으로 실행했는지 적힌다.
- GitHub에서 실행하면 체크리스트의 항목마다 앱별 결과를 모아 #324 맨 위에 적는다. 앱 대신 브라우저로 실행한 것은 세지 않는다. 제품 검사가 이미 확인하는 규칙은 [연결 목록](coverage.mjs)에 적고 따로 표시한다.
- 다른 제품 검사와 함께 돌릴 수 있게 52900번 포트를 쓴다. 겹치면 `MINGLE_TEST_PORT`로 바꾼다.

## Android

JDK 21과 Android SDK가 필요하다. 에뮬레이터는 처음 한 번 만든다.

```sh
sdkmanager "system-images;android-36;google_apis;arm64-v8a"
avdmanager create avd -n mingle_test -k "system-images;android-36;google_apis;arm64-v8a" -d pixel_9a
```

- 켜져 있는 `mingle_test`가 있으면 그대로 쓰고, 없으면 켰다가 끝날 때 끈다.
- 시험용 앱은 ‘밍글 시험’으로 따로 설치했다가 끝나면 지운다. 이미 설치한 밍글 앱과 로그인은 그대로다.
- 앱은 HTTPS에서만 로그인을 유지한다. 실행할 때마다 만든 인증서를 시험용 앱만 믿게 하며, 기기 설정은 바꾸지 않는다.
- 느린 에뮬레이터가 짧은 터치를 길게 누르기로 처리하지 않게 `mingle_test`의 길게 누르기 시간을 5초로 늘리고, 시스템이 응답하지 않는다는 창을 숨겨 둔다.
- 푸시 시험은 실제 Firebase로 보낸다. 저장소 밖의 `~/.config/mingle`에 서비스 계정 키 `firebase-admin.json`과 앱 설정 `google-services.json`이 모두 있을 때만 실행하고, 없으면 건너뛴다. GitHub에는 키를 두지 않아 Mac에서 실행한 뒤 결과를 이슈에 올린다.

## iPhone

Xcode와 iOS 시뮬레이터가 필요하다. 시뮬레이터와 화면 조작 도구는 처음 한 번 준비한다. 도구는 저장소 밖에 설치한다.

```sh
xcrun simctl create mingle_test com.apple.CoreSimulator.SimDeviceType.iPhone-17
npm install --prefix ~/Library/Caches/mingle-devices appium@4.2.0 appium-xcuitest-driver@13.17.10 @testing-library/dom@10.4.1
```

- `mingle_test`만 쓴다. 끝나면 앱과 인증서를 지우고, 시험이 켠 시뮬레이터는 끈다.
- Device Hub나 Simulator가 켜져 있으면 시뮬레이터 화면이 그 창에 보일 수 있다. 다른 기기를 쓰는 중일 수 있어 시험이 끄지 않는다.
- 첫 실행은 조작 도구를 빌드하느라 몇 분 더 걸린다.
- GitHub의 macOS 러너는 느려서 쓰지 않는다. Mac에서 실행한 뒤 결과를 이슈에 올린다.

```sh
pnpm run test:devices --apps iphone
node tests/devices/report.mjs test-results/devices --issue 324
```

## Windows

창을 여러 번 열고 레지스트리에 디버깅 포트를 적으므로 GitHub Actions의 Windows 러너에서만 실행한다. 앱의 창, 알림, 설치와 업데이트는 [기존 동작 확인](../../apps/desktop/smoke.mjs)이 맡는다.
