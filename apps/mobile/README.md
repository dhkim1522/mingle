# 휴대폰 앱 (iPhone·Android)

Capacitor 9로 웹 화면을 담은 시험용 앱이다. 앱은 시범판 서버의 화면을 바로 연다. 화면·문구·업무 규칙은 [웹](../web/README.md)에서만 고치고, 웹이 기기 기능을 쓸 때는 `apps/web/src/product/device.ts`만 거친다. 여기에는 여백, 뒤로 가기, 첨부 선택, 파일 저장, 알림만 둔다. 앱을 열 때와 연결에 실패했을 때는 Windows 앱과 함께 쓰는 [연결 화면](../../packages/assets/app/index.html)이 나온다.

- 이름은 `밍글`, 시험용 식별자는 `app.mingle.dev`, 버전은 `package.json`에서 정한다. 스토어용 식별자와 서명 키는 저장소에 넣지 않는다.
- Android 10, iOS 17 이상을 지원한다.
- 서버는 앱이 보내는 `MingleApp/버전`을 보고 직원 로그인을 30일 유지한다. 플랫폼 운영자는 앱에서도 [웹과 같은 시간](../../docs/architecture/provisioning.md)에 로그아웃된다.
- 밍글 서버가 아닌 주소는 기본 브라우저에서 연다.
- 알림 코드는 있지만 아래 [알림 연결](#알림-연결)을 마친 앱에서만 온다. 스토어 공개 전에 화면 파일을 앱에 넣는다. 할 일은 [모바일 앱 이슈](https://github.com/dhkim1522/mingle/issues/114)에서 관리한다.

## Android에 설치

JDK 21과 Android SDK가 필요하다.

```sh
pnpm install
pnpm --filter @mingle/mobile run sync:android
cd apps/mobile/android && ./gradlew assembleDebug
```

`app/build/outputs/apk/debug/app-debug.apk`를 휴대폰으로 옮겨 열거나, USB 디버깅을 켜고 `adb install -r <파일>`로 설치한다. 다른 컴퓨터에서 만든 파일은 서명이 달라 덮어쓸 수 없으므로 기존 앱을 지우고 설치한다.

## iPhone에 설치

Mac과 Xcode가 필요하다. 유료 개발자 계정이 없으면 7일마다 다시 설치한다.

1. `pnpm install`과 `pnpm --filter @mingle/mobile run sync:ios`를 실행한다.
2. `apps/mobile/ios/App/App.xcodeproj`를 Xcode로 연다. 왼쪽 맨 위 App → TARGETS의 App → Signing & Capabilities에서 내 Apple 계정을 Team으로 고른다. 목록에 없으면 Add an Account…로 추가한다. PushService에도 같은 Team을 고른다. 식별자를 쓸 수 없다고 나오면 내 컴퓨터에서만 두 곳을 `다른이름`과 `다른이름.push`로 바꾸고 커밋하지 않는다.
3. iPhone을 케이블로 연결하고 설정 → 개인정보 보호 및 보안에서 개발자 모드를 켠다(다시 시작됨). Xcode 위쪽 기기 목록에서 내 iPhone을 고르고 ▶를 누른다.
4. 처음 한 번은 설정 → 일반 → VPN 및 기기 관리에서 개발자를 신뢰한다.

## 알림 연결

서버가 Firebase로 보내고 앱이 [암호를 풀어](../../docs/architecture/access.md#기기-푸시) 표시한다. Firebase 파일이 없는 앱은 그대로 빌드되고 알림만 꺼져 있다. 파일과 키는 저장소에 넣지 않는다.

1. Firebase 프로젝트를 만들고 Android 앱과 Apple 앱을 식별자 `app.mingle.dev`로 등록한다. Google 애널리틱스는 켜지 않는다.
2. `google-services.json`은 `android/app/`에, `GoogleService-Info.plist`는 `ios/App/App/`에 둔다.
3. 서버에 [서비스 계정 키](../../infra/pilot.md)를 넣는다.
4. iPhone은 유료 Apple 개발자 계정이 필요하다. Apple 개발자 사이트에서 만든 APNs 인증 키를 Firebase의 클라우드 메시징 설정에 올린다. Xcode의 App 대상 → Signing & Capabilities에서 Push Notifications를 더한다. 무료 계정으로는 이 기능을 넣으면 설치할 수 없어 저장소에는 넣지 않았다.

## 다른 서버로 시험

동기화할 때 `MINGLE_APP_SERVER`에 경로 없는 주소를 넣는다. 로그인 쿠키가 HTTPS에서만 저장되므로 `http://localhost`는 쓸 수 없다. 로컬 앱은 HTTPS 프록시를 거치고, 그 인증서를 시험 기기에만 등록한다. 시험이 끝나면 변수 없이 다시 동기화한다.

## 고친 뒤 확인

연결 화면은 동기화할 때 앱에 복사된다. 문구나 모양은 원본에서 고치고 `tests/design/app-screen.spec.ts`로 확인한다. 웹 쪽 연결은 `tests/product/phone-app.mjs`가 검사한다. PR에서 `apps/mobile`을 고치면 CI가 Android 앱을 빌드하고 알림 해독을 검사한다. iPhone 앱은 CI에서 빌드하지 않으므로 Xcode에서 빌드한다. 동작은 두 기기에서 확인한다.

1. 로그인하고 앱을 완전히 종료했다 열어도 로그인이 유지된다.
2. 대화 작성창, 멘션 목록, 대화상자 아래쪽 버튼이 키보드에 가리지 않는다.
3. 사진 촬영·선택·파일 첨부와 첨부 저장이 된다. 영역 캡처를 저장하다 취소하면 저장했다는 안내가 나오지 않는다.
4. Android의 뒤로 가기는 열린 대화상자·알림 목록·메뉴를 먼저 닫고, 다음에 이전 화면으로 간다. 첫 화면에서는 앱을 뒤로 보낸다.
5. 비행기 모드로 열면 '인터넷에 연결되지 않았어요' 화면이 나오고, 연결이 돌아오면 누르지 않아도 밍글이 열린다. 쓰던 중 새로고침에 실패했으면 보던 화면이 열린다. 인터넷은 되는데 서버가 오류로 답하면 '밍글에 연결하지 못했어요'가 나온다.
6. 알림을 연결한 앱은 처음 로그인하면 권한을 한 번 묻는다. 앱을 완전히 닫은 채 대화·결재·메일 알림이 오고, 누르면 해당 화면이 열린다. 미리보기가 ‘모두 숨김’이면 이름과 내용이 보이지 않는다. 로그아웃하면 남은 알림이 지워지고 더 오지 않는다.
