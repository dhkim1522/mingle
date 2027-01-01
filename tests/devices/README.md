# 기기 연동 시험

가상 회사의 관리자(맥북), 팀장(Windows), 팀원(iPhone), 다른 팀 직원(Android)이 각자 기기에서 대화·결재·권한 변경을 주고받는 흐름을 한 번에 확인한다. 계획과 시나리오 표는 [#324](https://github.com/dhkim1522/mingle/issues/324)에 있다. 확인할 항목 전체는 [체크리스트](checklist.md)에 있다.

GitHub Actions의 [기기 시험](../../.github/workflows/devices.yml)이 앱이나 시험을 고친 PR과 매일 새벽 3시에 실행한다. 병합 조건에는 넣지 않는다. 아래 명령으로 Mac에서도 실행한다.

```sh
pnpm run test:devices                          # 네 대 모두 이 Mac의 브라우저로 대신한다
pnpm run test:devices --apps android           # Android는 에뮬레이터의 앱으로 연다
pnpm run test:devices --apps android --only 2,5 --show
```

- `--only`는 고른 시나리오만, `--show`는 관리자 창과 앱을 화면에 띄워 실행한다.
- 결과와 단계별 화면은 `test-results/devices`에 남는다. `result.json`에 기기마다 앱과 브라우저 중 무엇으로 실행했는지 적힌다.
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
