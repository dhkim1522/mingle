# 밍글 배포 환경 점검

**현재 웹 앱의 배포·접속·되돌리기는 [시범판 운영 안내](pilot.md)를 따른다.** 아래는 제품 배포 전에 사용한 별도 연결 점검 도구의 기록이다. 기존 점검 서비스의 빌드 루트를 변경했으며 이전 `infra/probe` 설정은 복구용으로 보관한다.

Phase 0은 **가상 데이터로 배포 경로와 복구 절차를 검증**한다. [배포 설계](../docs/architecture/delivery.md)의 실사용 판단 기준은 별도로 유지한다. 점검 컨테이너에는 앱, 내부 검토본, 기획 문서, 인사 데이터가 들어가지 않는다.

| 구간 | 현재 구성 | 확인 방법 |
| --- | --- | --- |
| 로컬 | PostgreSQL 17, S3 호환 RustFS, Mailpit, Node.js 24 점검 서버, Caddy | `infra/local.sh check` |
| GitHub | [Linux 자동 검사](../.github/workflows/infra.yml), 비공개일 때 [로컬 러너](runner/README.md) | Actions의 verify 단계와 복원 결과 |
| 시험 환경 | [Render 설정](../render.yaml), [Supabase 점검 역할](staging.sql) | 실제 HTTPS와 WSS, 커밋, DB와 비공개 버킷 조회를 대조 |
| 운영 | 별도 배포 승인 대상 | 운영 계정·키·고객 데이터와 자동 배포는 연결하지 않음 |

## 첫 시험 배포 기록

2026-12-13에 싱가포르의 Render Free와 Supabase Free에서 커밋 `8055488`의 연결을 확인했다. [서버 준비 상태](https://mingle-staging-probe.onrender.com/health/ready)는 JSON을 반환한다. 인사 자료와 제품 화면은 배포하지 않았다.

| 확인 지점 | 결과 |
| --- | --- |
| 외부 접속 | 생존·준비 상태 모두 HTTPS 200과 배포한 전체 커밋 SHA 일치, WSS로 `ready` 수신 |
| DB와 파일 | Supabase 세션 풀러의 인증서와 호스트명 검증, 제한된 `mingle_probe` 역할 조회, 비공개 버킷 서명 요청 성공 |
| 공개 경계 | 루트·내부 검토 문서·환경 파일 경로 모두 404 |
| 시험 자료 | 전용 비공개 버킷의 파일당 상한 5 MiB, Data API 비활성화. S3 키는 프로젝트 전체에 적용되므로 실자료를 넣지 않는다. |
| 복원과 장애 | 격리된 DB 복원, 객체 해시 대조, 익명 접근 차단, 장애·복구와 버전 롤백은 로컬과 GitHub의 일회용 환경에서 수행했다. 클라우드 복원과 부하 시험은 남아 있다. |

첫 배포에서 저장소 연결은 성공했지만 DB 인증서를 신뢰할 수 없어 준비 검사가 실패했다. 이 시도를 중단하고 공식 CA를 적용한 버전을 배포해 해결했다. 서버의 DB 연결과 S3 자격 증명은 Render 환경 변수로 관리한다. 관리자 비밀번호는 점검 서버에서 사용하지 않는다.

## 실시간 연결의 역할 분담

[인프라 비교와 사용량 계산](../docs/architecture/infra-review.html)에서 9명·40명·120명의 첨부 전송량, 동시 연결과 실시간 알림을 비교한다. 시범과 운영 비용은 가정이며 유료 전환은 결정하지 않았다.

첫 시범에서는 [Render의 같은 포트](https://render.com/docs/websocket)로 HTTP와 WebSocket을 받는다. 제품 개발 시 NestJS에서 로그인, 회사와 대화방 권한, 구독 해제를 함께 처리한다. Supabase는 PostgreSQL과 비공개 객체 저장소를 담당한다. Supabase Realtime은 연결하지 않았다. 현재 점검용 WSS는 연결 확인만 수행한다.

[Cloudflare Workers와 Durable Objects](https://developers.cloudflare.com/workers/runtime-apis/websockets/)는 연결을 별도로 운영할 때의 후보다. [Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)으로 유휴 연결을 유지할 수 있다. [무료 한도](https://developers.cloudflare.com/durable-objects/platform/pricing/)에는 요청 수와 실행 시간이 각각 적용된다. 여러 탭과 기기를 포함한 40명·120명 시험에서 재접속, 권한 회수 지연, 메시지 누락, 비용을 측정한다. 실시간 연결을 분리하더라도 원본 기록은 PostgreSQL에 두고 재접속 시 누락분을 조회한다.

## 로컬 실행

Bash, Docker Compose v2 이상과 Buildx, Node.js 24.24.0, OpenSSL, shasum이 필요하다. 이미지에는 Node.js 24.24.0과 pnpm 12.29.0을 사용한다. 로컬 Compose는 Docker의 `local` 단계에서 복원과 메일 훈련 도구를 추가한다. 기본 `staging` 이미지는 이 도구를 제외하며 CI에서 이미지 내용과 실행 계정을 확인한다. 점검 도구의 의존성과 잠금 파일은 `infra/probe`에만 있다. 제품 워크스페이스와 분리한다.

```sh
# 전용 Colima 프로필을 사용하는 Mac에서만 실행
colima start mingle --activate=false --memory 3 --cpu 2 --disk 15 --mount none
export DOCKER_CONTEXT=colima-mingle

# 저장소 루트
infra/local.sh up
infra/local.sh status
infra/local.sh check
infra/local.sh drill
```

- 첫 실행 때 `infra/.local/credentials`에 임의의 로컬 비밀번호를 생성한다. 볼륨을 재사용할 때 같은 파일이 필요하다. 이 폴더의 인증서와 복원용 데이터는 Git에서 제외한다.
- 호스트에는 루프백 주소의 HTTPS 49825와 [가상 받은편지함](http://127.0.0.1:49826/)만 연결한다. 포트가 겹치면 시작과 검사에 같은 `HTTPS_PORT`, `MAIL_PORT`를 지정한다. DB와 객체 저장소는 Docker 내부에서만 접근한다. 메일은 Mailpit 내부 API로 넣고 조회한다.
- `curl --cacert infra/.local/ca.crt https://localhost:49825/health/ready`로 확인한다. 시스템 신뢰 저장소는 변경하지 않는다. 브라우저에서 로컬 인증서 경고가 나타날 수 있다.
- 종료는 `infra/local.sh down`으로 한다. 볼륨은 보존한다. 전용 가상 머신도 정지하려면 `colima stop mingle`을 실행한다.

### 로컬 복구 훈련

`drill`은 이 로컬 스택에서만 사용한다. 실행 중에는 파일 저장소가 일시 중단되고 점검 서버가 교체된다.

1. 임의 표식을 테스트 스키마에 넣고 해당 스키마만 덤프한다. 비공개 테스트 객체는 별도로 백업한다. 익명 다운로드가 차단되는지 확인한다.
2. 두 백업의 SHA-256을 검증한 후 새 DB와 별도 객체 키에 복원해 원래 값과 대조한다. 성공하면 생성한 복원 DB와 가상 원본을 정리한다. 백업 사본은 `infra/.local/backup.*`에 남긴다.
3. 파일 저장소를 중지한 상태에서 생존 확인 200과 준비 상태 503을 구분한다. 저장소를 다시 시작하면 준비 상태도 200이어야 한다.
4. 버전 표식이 다른 후보 이미지를 배치하고 HTTPS와 WSS를 확인한다. 이어서 기존 이미지로 되돌리고 원래 버전이 응답하는지 확인한다. 이 훈련은 실제 업무 데이터 이관과 운영 복구 시험을 대체하지 않는다.

## 시험 환경 연결

가상 자료 전용 신규 프로젝트만 사용한다. [Render 무료 서비스](https://render.com/docs/free)는 유휴 상태에서 중단될 수 있다. 비용과 리전은 프로젝트 생성 화면에서 다시 확인한다. 시험용 기본값은 싱가포르이며 운영 지역과 예산은 별도 결정한다.

1. Supabase 시험 프로젝트에 비공개 버킷 `mingle-probe`를 생성한다. 전용 [S3 키](https://supabase.com/docs/guides/storage/s3/authentication)는 프로젝트의 다른 버킷에도 접근할 수 있으므로 시험 프로젝트에만 발급한다. 브라우저와 GitHub 소스에 키를 넣지 않는다.
2. 해당 프로젝트의 관리자 연결로 psql에서 [staging.sql](staging.sql)을 한 번 실행한다. 별도 로그인 역할의 비밀번호는 입력 프롬프트에서 정한다. 실행 대상과 역할 중복을 먼저 확인한다. 서비스에는 이 역할의 [세션 풀러](https://supabase.com/docs/guides/database/connecting-to-postgres) 접속 문자열을 설정한다. 사용자명은 `mingle_probe.<project-ref>`, 포트는 5432다. 비밀번호는 URL 인코딩한다. 연결 문자열에는 추가 쿼리 파라미터를 넣지 않는다. TLS로 서버 인증서 체인과 호스트명을 검증한다.
3. Render에서 이 저장소만 연결하고 [Blueprint](https://render.com/docs/blueprint-spec)를 확인한다. `DATABASE_URL`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`는 Render 환경 변수에 직접 저장한다. S3 주소는 해당 프로젝트의 HTTPS 주소로 끝에 `/storage/v1/s3`가 붙는다. 서비스의 빌드 루트는 `infra/probe`로 제한한다. 최초 배포는 검사를 마친 버전을 직접 선택한다.
4. 최초 배포 후 `node infra/smoke.mjs https://<service>.onrender.com <40자리-커밋-SHA>`로 접속과 버전을 대조한다. 루트, 설계 문서와 환경 파일 경로는 404가 정상이다.
5. 첫 검증 후 Render에서 `main`과 [After CI Checks Pass](https://render.com/docs/deploys)를 선택한다. 빌드 루트에 변경이 있고 GitHub 검사가 통과한 경우 시험 서비스만 갱신한다. Render는 건너뛴 검사도 허용하므로 Actions의 `verify` 작업은 조건 없이 실행한다. GitHub에 별도 배포 키를 등록하지 않는다. 이 서비스는 대시보드에서 생성했다. 설정 변경 시 `render.yaml`과 일치하는지 확인하고 같은 서비스를 중복 생성하지 않는다.
6. 롤백 시 자동 배포를 중지하고 이전 정상 커밋을 확인한다. Actions에서 `main`을 선택하고 해당 40자리 SHA로 수동 검증한다. 포함 관계와 검사 통과를 확인한 뒤 Render에서 이전 정상 버전을 배포하고 4단계를 반복한다. 수정 후 자동 배포 설정을 확인한다. 스키마 변경과 데이터 복원은 별도 절차다.

**대체 배포 경로**　현재 GitHub의 `staging` 배포 작업은 꺼져 있다. 나중에 Actions가 배포를 직접 제어해야 하면 먼저 Render 자동 배포를 끈다. GitHub의 시험 전용 환경에 [배포 훅](https://render.com/docs/deploy-hooks)을 `MINGLE_STAGING_HOOK` 비밀값으로, 서비스 주소를 `MINGLE_STAGING_ORIGIN` 변수로 저장한다. 끝에 슬래시를 붙이지 않는다. 그때만 저장소 변수 `MINGLE_STAGING_ENABLED`를 `true`로 변경한다. Git 기반 배포는 같은 커밋을 다시 빌드한다. 운영의 동일 이미지 승격은 후속 작업이다.

### DB 인증서 갱신

[Supabase의 SSL 안내](https://supabase.com/docs/guides/platform/ssl-enforcement)에 따라 시험 프로젝트의 Database Settings에서 받은 [공개 루트 인증서](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt)를 `probe/supabase-root-2021.crt`로 포함한다. 이 인증서는 DB 클라이언트에만 적용한다. 개인 키는 포함하지 않는다.

- 갱신 시 공식 다운로드와 새 인증서의 SHA-256 지문, 만료일, 실제 풀러의 호스트명과 체인을 확인한다. 인증서와 `trust.test.mjs`의 지문을 함께 바꾼다. `node --test infra/*.test.mjs`는 만료까지 30일 이하인 경우 실패한다.
- 전환 중에는 Render의 `PG_CA_PEM`으로 검토한 CA 묶음을 지정할 수 있다. TLS 검증을 끄지 않는다.

## 상태 확인과 장애 대응

- `/health/live`는 프로세스, `/health/ready`는 제한된 DB 역할 연결과 서명된 버킷 조회, `/health/ws`는 WebSocket 연결을 검사한다. 외부 응답에는 상태와 버전만 포함한다. 구성 요소별 상태 변화는 서버 로그에서 확인한다.
- 시험 배포 후 검사가 실패하면 Actions 결과와 Render 로그에서 버전, DB, 버킷을 확인한다. 자동 배포를 일시 중지하고 마지막 정상 SHA를 검증해 재배포한다. DB 장애 때는 쓰기를 멈추고 별도 환경에서 복구한 뒤 전환한다.
- 실사용 전에 운영 환경을 분리하고 실제 메일 발송 및 도메인, 비밀값 교체, 모니터링과 담당자 알림, [DB와 파일의 별도 백업](https://supabase.com/docs/guides/platform/backups), 고객별 복원, 부하와 격리 시험을 완료한다. 실데이터 복원 절차에는 백업 보존 기간과 손실 허용량, 복구 시간을 기록한다.
