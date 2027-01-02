# 로컬 러너

저장소가 비공개이면 GitHub 러너의 무료 시간이 정해져 있다. 필수 검사 4종과 초안 검사, 인프라 검사는 소유자의 Mac에서 돌리고, 배포 검사와 Android 앱 빌드만 GitHub 러너에 남긴다.

| 검사 | 도는 곳 |
| --- | --- |
| `design`, `product`, `visual`, `rendering`, 초안 검사, 인프라 `verify` | 저장소 변수 `MINGLE_RUNNER`가 있으면 그 이름의 로컬 러너, 없으면 GitHub 러너 |
| 배포 검사(`release`), 리뷰 요청, Android 앱 빌드 | GitHub 러너 |
| Windows 앱 빌드, 기기 시험 | GitHub 러너. `MINGLE_RUNNER`가 있으면 수동으로만 실행 |

## 사용

`gh`에 소유자로 로그인하고 Colima와 Docker CLI가 있는 Mac에서 실행한다. 비밀값은 저장하지 않는다.

- **시작** `infra/runner/runners.sh up`. 가상 머신 하나에 러너 2개를 띄우고 처음이면 저장소에 등록한다. 수를 바꾸려면 `MINGLE_RUNNERS=3`을 붙인다. 늘리면 검사끼리 느려진다.
- **상태** `infra/runner/runners.sh status`
- **멈춤** `infra/runner/runners.sh down`. 기다리던 검사는 다시 시작하면 이어서 돈다. Mac이 꺼지거나 잠들어도 같다. 24시간 안에 러너를 받지 못한 검사는 취소된다.
- **제거** `infra/runner/runners.sh remove`. 등록과 가상 머신을 함께 지운다.
- **GitHub 러너로 되돌리기** `gh variable delete MINGLE_RUNNER`. 다시 쓰려면 `gh variable set MINGLE_RUNNER --body mingle`을 실행한다. 이미 기다리는 검사는 취소하고 다시 실행한다.

## 지킬 것

- **공개 저장소에는 연결하지 않는다.** 누구나 PR로 코드를 실행할 수 있다. `up`은 비공개가 아니면 멈춘다. 공개로 되돌릴 때는 먼저 `remove`를 실행하고 변수를 지운다.
- 가상 머신에 Mac 폴더를 공유하지 않는다. 쓰기 권한이 있는 사람의 PR은 러너에서 코드를 실행하므로 러너에 비밀값을 두지 않는다.
- 다른 작업으로 Mac이 바쁘면 응답 시간 측정이 느려진다. 기준은 그대로 두고 로컬 러너에서만 최대 3번까지 다시 잰다. 세 번 모두 넘으면 실패한다.
- 러너마다 포트와 Docker가 따로 있어 동시에 돌아도 부딪히지 않는다. 작업을 시작할 때마다 앞 작업이 남긴 컨테이너와 DB를 [지운다](clean.sh).
- GitHub는 14일 넘게 꺼져 있던 러너의 등록을 지운다. `up`이 확인해 다시 등록한다.
