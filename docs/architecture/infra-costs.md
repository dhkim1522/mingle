# 인프라 비용 계산

조사일 2026-12-31, 국내 업체는 2027-01-01, 패키지와 더 싼 후보는 2027-01-02 · 상태: 검토 중. 구성은 [#122](https://github.com/dhkim1522/mingle/issues/122)에서 정한다.

[배포 설계](delivery.md) · [시스템 구성](system-design.md) · [무료 한도와 사용량 계산기](infra-review.html)

직원 40~100명이 쓸 때의 한 달 요금이다. 1달러는 1,334원으로 계산하고 천 원 단위로 반올림했다. 부가세와 카드 해외 결제 수수료는 뺐다. 서버와 DB는 여러 고객사가 함께 쓰므로 회사 수만큼 곱하지 않는다.

## 패키지 비교

조사일 2027-01-02 · 상태: 검토 중. 어느 것도 확정하지 않았다.

시작은 파일 100GB와 월 200GB 전송, 성장은 파일 400GB와 월 1TB 전송이다. 두 경우 모두 메일은 월 3만 통이고 서버와 DB 사양은 그대로 두었다. 부가세, 도메인, [파일 백업](#9-파일-백업), 관리 인건비는 뺐다.

| 패키지 | 구성 | 시작 | 성장 | 맞는 경우 | 감수할 점 |
| --- | --- | ---: | ---: | --- | --- |
| A. 최저가 | Lightsail 4GB 한 대에 DB까지 + R2 + SES | 41,000원 | 48,000원 | 비용이 가장 중요할 때 | DB 백업과 복구를 직접 맡음 |
| B. 절약 | Lightsail 2GB + PlanetScale 2GB + R2 + SES | 57,000원 | 64,000원 | 관리형 DB를 쓰며 더 줄일 때 | DB 백업 보관이 기본 2일. 접속 설정과 배포 도구 변경 |
| C. 균형 | Lightsail 2GB + Supabase Small + R2 + SES | 65,000원 | 72,000원 | 지금 쓰는 DB를 유지할 때 | 서버 관리와 SES 연동이 필요 |
| D. 빠른 이전 | Lightsail 2GB + Supabase Small + R2 + Resend Pro | 85,000원 | 92,000원 | 메일 연동을 새로 만들 시간이 없을 때 | 서버 관리가 필요. 나중에 SES로 바꾸면 C |
| E. AWS 서울 | EC2 small + RDS small + S3 + Resend Pro | 130,000원 | 273,000원 | 서버, DB, 파일을 한 업체의 서울 리전에 둘 때 | 서버 관리가 필요. 전송이 늘면 비싸짐 |
| F. 관리 최소 | Render 2GB + Supabase Small + Resend Pro | 139,000원 | 398,000원 | 지금 배포 방식을 그대로 쓸 때 | 싱가포르. 전송이 늘면 가장 비쌈 |

- A~D는 R2를, F는 Supabase 저장소를 쓴다. 서버와 DB는 F만 싱가포르이고 나머지는 서울이다. R2는 서울 보관을 보장하지 않는다.
- C의 서버를 [iwinv](https://www.iwinv.kr/server/server) 2GB(13,000원)로 바꾸면 시작 기준으로 약 3,000원 줄어든다. 전송이 하루 20GB, 월 600GB까지라 성장 기준에서는 추가 요금이 든다.
- 40명 동시 사용을 버티는지는 어느 패키지도 시험하지 않았다. [#159](https://github.com/dhkim1522/mingle/issues/159)에서 확인하고, 사양을 올리면 금액도 오른다.

| 요금 조사일 | 항목 |
| --- | --- |
| 2026-12-31 | Render, Supabase, R2, EC2, RDS, S3, Resend |
| 2027-01-02 | Lightsail, PlanetScale, SES, iwinv |

## 기존 추천 조합

조사일 2026-12-31. 패키지 F와 같은 구성이다.

| 항목 | 현재 시범판 | 최소로 시작 | 추천 | 최소 요금 | 추천 요금 |
| --- | --- | --- | --- | ---: | ---: |
| [서버](#1-서버) | Render Free | Render 512MB | Render 2GB | $7 (9,000원) | $25 (33,000원) |
| [DB](#2-db) | Supabase Free | Supabase Pro Micro | Supabase Pro Small | $25 (33,000원) | $30 (40,000원) |
| [파일 저장소](#3-파일-저장소) | Supabase, 1GB까지 | Supabase, 100GB까지 | Supabase, 100GB까지 | $0 | $0 |
| [파일 전송](#4-파일-전송) | 서버를 거침, 월 5GB까지 | 서버를 거침, 월 200GB | 서버를 거침, 월 200GB | $29 (39,000원) | $29 (39,000원) |
| [메일](#5-메일) | Resend Free, 기본은 꺼짐 | Amazon SES | Resend Pro | $5 (7,000원) | $20 (27,000원) |
| [도메인](#6-도메인) | Render 기본 주소 | .co.kr, 해마다 따로 냄 | .co.kr, 해마다 따로 냄 | - | - |
| [네트워크와 보안](#7-네트워크와-보안) | Render 기본 HTTPS | Cloudflare Free | Cloudflare Free | $0 | $0 |
| [감시](#8-감시) | 없음 | Sentry, Better Stack 무료 | Sentry, Better Stack 무료 | $0 | $0 |
| 검사와 배포 | GitHub Actions 무료 | 그대로 유지 | 그대로 유지 | $0 | $0 |
| **합계** | **$0** | | | **$66 (88,000원)** | **$104 (139,000원)** |
| 저장소에서 직접 내려받는 기능을 만들면 | $0 | 전송 요금이 거의 없어짐 | 전송 요금이 거의 없어짐 | **$37 (49,000원)** | **$75 (100,000원)** |

- 현재 무료 구성은 가상 자료를 쓰는 시범판용이다. 서버가 꺼지면 예약 작업이 멈추고, DB 자동 백업이 없고, 파일은 1GB까지다. DB를 7일 동안 거의 안 쓰면 정지된다.
- 최소 구성은 40명 동시 사용 시험을 통과해야 쓸 수 있다. SES는 연동을 새로 만들어야 한다.
- [파일 백업](#9-파일-백업)은 합계에 넣지 않았다.
- 추천 조합의 서버와 DB는 싱가포르에 있다. 인사 자료를 국내에 보관해야 하면 아래 서울 조합을 고른다.

| 서울 조합 (파일 100GB, 월 200GB 전송) | 계산 | 합계 |
| --- | --- | ---: |
| Lightsail + Supabase 서울 | 서버 2GB $12, DB Small $30, 메일 $20 | $62 (83,000원) |
| AWS | EC2 small $22, RDS small $40, S3 $2.50, 전송 $13, 메일 $20 | $97 (129,000원) |

국내 업체까지 넣은 비교는 [국내 업체](#국내-업체)에 있다.

## 1. 서버

| 업체 | 사양 | 월 요금 | 포함 전송 | 위치 | 관리 |
| --- | --- | ---: | --- | --- | --- |
| Render Free (현재) | 0.1 CPU·512MB | $0 | 5GB | 싱가포르 | 15분 동안 접속이 없으면 꺼지고 다시 켜지는 데 약 1분 |
| Render | 0.5 CPU·512MB | $7 (9,000원) | 5GB | 싱가포르 | 자동 배포 |
| **Render (추천)** | 1 CPU·2GB | $25 (33,000원) | 5GB | 싱가포르 | 자동 배포 |
| Render | 2 CPU·4GB | $85 (113,000원) | 5GB | 싱가포르 | 자동 배포 |
| AWS Lightsail | 2 vCPU·2GB | $12 (16,000원) | 3TB | 서울 | 직접 관리 |
| AWS Lightsail | 2 vCPU·4GB | $24 (32,000원) | 4TB | 서울 | 직접 관리 |
| AWS EC2 t4g.small | 2 vCPU·2GB | $22 (29,000원) | 100GB | 서울 | 직접 관리 |
| AWS EC2 t4g.medium | 2 vCPU·4GB | $37 (49,000원) | 100GB | 서울 | 직접 관리 |
| Oracle Cloud Always Free | 2 OCPU·12GB | $0 | 10TB | 가입한 리전 | 직접 관리. 자리가 없거나 저사용 때 회수될 수 있음 |
| Northflank Sandbox | 서비스 2개, 작업 2개, DB 1개에 월 $20 상당 | $0 | 확인 못 함 | 확인 못 함 | 꺼지지 않음. 결제 수단 등록 필요 |

EC2는 디스크 30GB와 공인 IP를 더한 값이다. 로드 밸런서를 쓰면 $16 (22,000원)와 사용량 요금이 더 든다. 지금 배포 방식을 그대로 쓸 수 있어 Render를 추천한다.

## 2. DB

| 업체 | 메모리 | 월 요금 | 백업 | 위치와 조건 |
| --- | --- | ---: | --- | --- |
| Supabase Free (현재) | 0.5GB, DB 500MB | $0 | 없음 | 싱가포르. 7일 동안 거의 안 쓰면 정지. 1년 안에는 화면에서 되살릴 수 있음 |
| Supabase Pro Micro | 1GB | $25 (33,000원) | 7일 | 싱가포르, 서울 |
| **Supabase Pro Small (추천)** | 2GB | $30 (40,000원) | 7일 | 싱가포르, 서울 |
| Supabase Pro Medium | 4GB | $75 (100,000원) | 7일 | 싱가포르, 서울 |
| Render Postgres Free | 256MB | $0 | 없음 | 30일 뒤 만료 |
| Render Postgres | 1GB | $19 (25,000원) | 특정 시점 복구 3일 | 싱가포르 |
| Render Postgres | 2GB | $40 (53,000원) | 특정 시점 복구 3일 | 싱가포르 |
| AWS Lightsail DB | 2GB | $30 (40,000원) | 특정 시점 복구 | 서울 |
| AWS Lightsail DB 이중화 | 2GB | $60 (80,000원) | 특정 시점 복구 | 서울 |
| AWS RDS small | 2GB | $40 (53,000원) | 확인 못 함 | 서울 |
| AWS RDS medium 이중화 | 4GB | $153 (205,000원) | 확인 못 함 | 서울 |
| Neon Free | DB 1GB | $0 | 6시간 | 싱가포르. 5분 안 쓰면 꺼짐 |
| Neon Launch | 약 4GB, 항상 켬 | $77 (103,000원) | 최대 7일 | 싱가포르 |

Supabase Pro에는 DB 디스크 8GB, 파일 100GB, 전송 250GB가 들어 있다. 디스크는 넘으면 1GB당 $0.125다. RDS는 디스크 20GB를 더했고 Neon과 Render는 디스크 요금이 따로 든다. 지금 쓰는 DB를 옮기지 않아도 돼 Supabase를 추천한다.

## 3. 파일 저장소

저장 요금만 적었다. 전송 요금은 [다음 표](#4-파일-전송)에서 한 번만 더한다. 요청 요금은 뺐다.

| 업체 | 무료·포함량 | 100GB | 400GB | 1TB | 4TB | 조건 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Supabase Free (현재) | 1GB | 불가 | 불가 | 불가 | 불가 | 파일 하나에 50MB까지 |
| **Supabase Pro (추천)** | 100GB | $0 | $6.39 (9,000원) | $19 (26,000원) | $83 (111,000원) | DB로 Supabase Pro를 쓸 때 더 내는 금액 |
| Cloudflare R2 | 10GB | $1.67 (2,000원) | $7.22 (10,000원) | $18 (24,000원) | $74 (98,000원) | 아시아·태평양, 서울은 보장 안 됨 |
| Wasabi | 없음 | $7.99 (11,000원) | $7.99 (11,000원) | $7.99 (11,000원) | $32 (43,000원) | 최소 1TB 요금, 최소 90일. 월 전송량이 저장량을 넘는 용도에는 맞지 않음. 도쿄·싱가포르 |
| AWS S3 | 확인 못 함 | $2.50 (3,000원) | $10 (13,000원) | $25 (33,000원) | $100 (133,000원) | 서울 |
| Backblaze B2 | 10GB | $0.63 (1,000원 미만) | $2.71 (4,000원) | $6.88 (9,000원) | $28 (37,000원) | 아시아 리전 없음 |

**다시 정해야 한다.** 2026-12-31에 [파일을 R2로 먼저 옮기기로](system-design.md#배포-구성) 했다. 그 뒤 비교해 보니 Supabase Pro를 쓰면 1TB까지 요금 차이가 거의 없어 Supabase 유지를 추천한다. 결정은 #122에서 바꾸기 전까지 R2 이전이다. 전송이 많으면 R2가 유리하다. 1TB를 크게 넘고 전송이 적으면 Wasabi도 비교한다. 서버는 [R2로 바꿀 수 있게 준비돼 있다](../../infra/pilot.md#파일-저장소를-r2로-전환).

## 4. 파일 전송

지금은 파일이 서버를 거친다. 저장소에서 직접 받는 기능은 아직 없다.

| 보내는 곳 | 무료·포함량 | 초과 1GB당 | 월 200GB | 월 1TB |
| --- | ---: | ---: | ---: | ---: |
| Render 서버를 거침 (현재) | 5GB | $0.15 | $29 (39,000원) | $149 (199,000원) |
| Supabase Free에서 직접 | 5GB | 초과 불가 | 불가 | 불가 |
| **기능을 만든 뒤 Supabase Pro에서 직접 (추천)** | 250GB | $0.09 | $0 | $68 (90,000원) |
| 기능을 만든 뒤 R2에서 직접 | 제한 없음 | $0 | $0 | $0 |
| Lightsail 서버 2GB를 거침 | 3TB | 확인 못 함 | $0 | $0 |
| AWS 서울에서 인터넷으로 | 100GB | $0.126 | $13 (17,000원) | $113 (151,000원) |

파일이 서버를 거치면 저장소의 전송량도 함께 쓴다. Render나 Lightsail 서버와 Supabase Pro 저장소를 함께 쓰면 월 1TB일 때 Supabase 전송 $68 (90,000원)이 더해진다. 월 200GB는 포함량 안이다.

## 5. 메일

| 업체 | 월 3천 통 | 월 5만 통 | 월 10만 통 | 조건 |
| --- | ---: | ---: | ---: | --- |
| Resend Free (현재, 기본은 꺼짐) | $0 | 불가 | 불가 | 하루 100통까지. 받는 메일도 통수에 포함 |
| **Resend Pro (추천)** | $20 (27,000원) | $20 (27,000원) | $35 (47,000원) | 하루 제한 없음. 받는 메일도 통수에 포함 |
| Amazon SES | $0.30 (1,000원 미만) | $5 (7,000원) | $10 (13,000원) | 첨부 1GB당 $0.12 별도. 연동을 새로 만들어야 함. 서울 |

최소 구성의 $5는 월 3만 통과 첨부 10GB를 $4.20으로 계산하고 여유를 둔 값이다.

## 6. 도메인

| 업체 | 도메인 | 1년 요금 | 조건 |
| --- | --- | ---: | --- |
| Render 기본 주소 (현재) | onrender.com | $0 | 주소에 onrender.com이 들어감 |
| **가비아 (추천)** | .co.kr, .kr | 16,500원 | 행사 가격. 갱신 가격은 확인 못 함 |
| 가비아 | .com | 19,800원 | 행사 가격. 갱신 가격은 확인 못 함 |
| Cloudflare | .com 등 | 확인 못 함 | 원가로 판매. .kr 판매 여부는 확인 못 함 |

## 7. 네트워크와 보안

| 업체 | 요금제 | 월 요금 | 내용 |
| --- | --- | ---: | --- |
| Render (현재) | 기본 제공 | $0 | HTTPS 인증서 |
| **Cloudflare (추천)** | Free | $0 | CDN, 기본 방화벽, 웹소켓. 요청 하나에 100MB까지 |
| Cloudflare | Pro | $25 (33,000원) | 규칙 수 확대. 1년 약정은 월 $20 |

## 8. 감시

지금은 쓰는 서비스가 없다.

| 업체 | 요금제 | 월 요금 | 내용 |
| --- | --- | ---: | --- |
| **Sentry (추천)** | Developer | $0 | 오류 월 5,000건, 사용자 1명 |
| Sentry | Team | $29 (39,000원) | 오류 월 5만 건 |
| **Better Stack (추천)** | Free | $0 | 접속 확인 10개 |

## 9. 파일 백업

지금은 파일 백업이 없다. Supabase의 DB 백업에는 파일이 들어 있지 않아 다른 곳에 사본을 둔다. 방식은 [#158](https://github.com/dhkim1522/mingle/issues/158)에서 정한다. 사본 한 벌의 저장 요금이다.

| 업체 | 100GB | 400GB | 1TB | 위치 |
| --- | ---: | ---: | ---: | --- |
| **Cloudflare R2 (추천)** | $1.67 (2,000원) | $7.22 (10,000원) | $18 (24,000원) | 아시아·태평양 |
| Wasabi | $7.99 (11,000원) | $7.99 (11,000원) | $7.99 (11,000원) | 도쿄·싱가포르 |
| Backblaze B2 | $0.63 (1,000원 미만) | $2.71 (4,000원) | $6.88 (9,000원) | 미국·유럽 |

## 국내 업체

조사일 2027-01-01. 다른 표처럼 부가세를 뺐다. 카페24 개발언어 VPS만 부가세 포함 여부를 확인하지 못해 표시 가격을 그대로 썼다. (2차)는 공식 요금표에서 금액을 읽지 못해 다른 사이트의 값을 쓴 것이다. 관리형 DB의 (2차) 금액은 검색 결과에서만 보았고 원문은 열지 못했다.

| 서버 | 사양 | 월 요금 | 포함 전송 | 조건 |
| --- | --- | ---: | --- | --- |
| [카페24 가상서버](https://hosting.cafe24.com/?controller=new_product_page&page=virtual) | 2GB, CPU 표기 없음 | 15,000원 | 500GB | 부가세 포함 16,000원. 설치비 22,000원 별도(부가세 포함). 리눅스는 일시 품절. 백업은 직접 |
| [카페24 개발언어 VPS](https://hosting.cafe24.com/?controller=new_product_page&page=dev-vps) | 1 vCPU·2GB | 33,000원 | 2TB | 월 요금의 부가세 포함 여부는 확인 못 함. Node.js 24와 PostgreSQL 17 설치. 백업은 직접 |
| 카페24 개발언어 VPS | 2 vCPU·4GB | 66,000원 | 4TB | 위와 같음 |
| [iwinv](https://www.iwinv.kr/server/server) | 2 vCPU·2GB | 13,000원 | 하루 20GB | 넘으면 추가 요금. 직접 관리 |
| iwinv | 2 vCPU·4GB | 28,000원 | 하루 20GB | 넘으면 추가 요금. 직접 관리 |
| 네이버 클라우드 | 2 vCPU·4GB | [66,000원 (2차)](https://kenneth.co.kr/prices/seoul) | 확인 못 함 | 디스크 별도. 직접 관리 |
| NHN Cloud | 2 vCPU·4GB | [67,000원 (2차)](https://kenneth.co.kr/prices/seoul) | 확인 못 함 | 디스크 별도. 직접 관리 |

| 관리형 PostgreSQL | 사양 | 월 요금 | 조건 |
| --- | --- | ---: | --- |
| 카페24 | 확인 못 함 | 확인 못 함 | VPS 안에 설치된 DB는 직접 관리 |
| [iwinv](https://www.iwinv.kr/database/dbms/postgresql) | 2 vCPU·2GB | 18,000원 | PostgreSQL 10만 제공. [2022년 11월에 지원이 끝난 버전](https://www.postgresql.org/support/versioning/)이라 쓰지 않는다. 밍글은 17로 검사한다 |
| [네이버 클라우드](https://www.ncloud.com/product/database/cloudDbPostgresql) | 2 vCPU·4GB | [114,000원 (2차)](https://pickx.kr/en/servers) | 매일 백업, 최대 30일 보관, 특정 시점 복구 |
| NHN Cloud | 2 vCPU·4GB | [111,000원 (2차)](https://pickx.kr/en/servers) | 디스크 20GB 포함 |

파일 100GB, 월 200GB 전송일 때의 합계다. 메일은 모두 Resend Pro로 맞췄고, SES로 바꾸면 어느 조합이든 20,000원 줄어든다. R2는 서울 보관을 보장하지 않는다.

| 조합 | 계산 | 합계 | DB 관리와 백업 |
| --- | --- | ---: | --- |
| Lightsail + Supabase 서울 | 서버 2GB 16,000, DB 40,000, 메일 27,000 | 83,000원 | Supabase |
| iwinv + Supabase 서울 | 서버 2GB 13,000, DB 40,000, 메일 27,000 | 80,000원 | Supabase |
| iwinv 한 대에 DB까지 | 서버 4GB 28,000, R2 2,000, 메일 27,000 | 57,000원 | 직접 |
| Lightsail 한 대에 DB까지 | 서버 4GB 32,000, R2 2,000, 메일 27,000 | 61,000원 | 직접 |
| 카페24 한 대에 DB까지 | VPS 4GB 66,000, R2 2,000, 메일 27,000 | 95,000원 | 직접 |

판단(검토 중): 국내 저가 업체로 옮겨 줄어드는 돈은 같은 구성에서 월 3,000~4,000원이다. DB를 직접 관리하면 월 22,000~23,000원이 더 줄어든다. 인사와 결재 자료의 백업과 복구를 맡길 수 있게 DB는 관리형을 유지한다. 비용이나 국내 보관이 중요하면 Lightsail과 Supabase 서울 조합을 먼저 본다.

## 더 싼 후보

조사일 2027-01-02 · 공식 요금표로 확인했다. 해외 업체 가운데 (2차)는 비교 글에서만 보았다.

| 구분 | 업체 | 사양 | 월 요금 | 판단(검토 중) |
| --- | --- | --- | ---: | --- |
| 서버 | [Vultr 서울](https://api.vultr.com/v2/plans?per_page=500) | 1 vCPU·2GB, 전송 2TB | $10 (13,000원) | Lightsail보다 $2 싸지만 CPU가 절반 |
| 서버 | Vultr 서울 | 2 vCPU·2GB, 전송 3TB | $15 (20,000원) | Lightsail($12)보다 비쌈 |
| 서버 | Hetzner 싱가포르 | CPX22 | [€27쯤 (2차)](https://costsignal.org/providers/hetzner/pricing) | 2026년 인상 뒤 이점 없음 |
| DB | [PlanetScale 서울](https://planetscale.com/pricing.md?region=gcp-asia-northeast3) | 1/8 vCPU·1GB, 디스크 10GB | $16 (21,000원) | 사양이 낮아 부하 시험 필요 |
| DB | PlanetScale 서울 | 1/4 vCPU·2GB, 디스크 10GB | $24 (32,000원) | Supabase보다 $6 싸지만 파일 100GB가 없고 [백업 보관은 기본 2일](https://planetscale.com/docs/postgres/backups/point-in-time-recovery.md) |
| DB | [DigitalOcean](https://www.digitalocean.com/pricing/managed-databases) | 1 vCPU·2GB | $30 (41,000원) | Supabase와 같은 값 |
| DB | [Aiven Developer](https://aiven.io/pricing) | 1 CPU·1GB, 8GB | $5 (7,000원) | 리전을 고를 수 없음 |
| 메일 | [Cloudflare](https://developers.cloudflare.com/email-service/platform/pricing/) | 월 3만 통 | $14 (19,000원) | 월 $5에 3,000통, 초과 1,000통당 $0.35. SES보다 비쌈 |

- [SES](https://aws.amazon.com/ses/pricing/) 새 계정은 2026-07-21부터 1,000통당 $0.16인 Essentials로 시작한다. $0.10인 개별 요금으로 바꿀 수 있다.

이 후보로 만든 조합은 [패키지 비교](#패키지-비교)에 있다.

## 드라이브 용량 기준

| 서비스 | 1인당 용량 | 40명 | 100명 | 1인당 월 요금(세금 별도) |
| --- | ---: | ---: | ---: | ---: |
| 네이버웍스 Lite | 10GB | 400GB | 1TB | 월간 4,000원, 연간 3,000원 |
| 네이버웍스 Standard | 100GB | 4TB | 10TB | 월간 8,500원, 연간 7,000원 |
| Google Workspace Starter | 30GB | 1.2TB | 3TB | $7 |

네이버웍스와 Google은 회사 전체가 용량을 함께 쓴다. Microsoft 365, 두레이, 하이웍스의 요금은 확인하지 못했다.

## 알아 둘 것

- Supabase 지출 상한을 켜면 포함량을 넘는 과금은 막지만, 파일이 100GB를 넘을 때 올리기와 내려받기가 막힐 수 있다. DB 사양 요금에는 적용되지 않는다.
- 밍글은 아직 서버 한 대로만 운영한다. 서버 이중화 구성은 쓸 수 없다.
- 요금이나 환율이 바뀌면 표와 조사일을 함께 고친다. 총액은 항목별 요금을 더한 값이다.

## 출처

[Render](https://render.com/pricing) · [Supabase 요금](https://supabase.com/pricing) · [Supabase 사양](https://supabase.com/docs/guides/platform/compute-and-disk) · [Supabase 무료 정지](https://supabase.com/docs/guides/platform/free-project-pausing) · [Supabase 지출 상한](https://supabase.com/docs/guides/platform/cost-control) · [Supabase 백업](https://supabase.com/docs/guides/platform/backups) · [Neon](https://neon.com/pricing) · [Oracle](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) · [Northflank](https://northflank.com/pricing) · [Render 무료 조건](https://render.com/docs/free) · [Wasabi 전송 정책](https://wasabi.com/pricing/faq) · [R2](https://developers.cloudflare.com/r2/pricing/) · [R2 위치](https://developers.cloudflare.com/r2/reference/data-location/) · [Wasabi](https://wasabi.com/pricing) · [Backblaze B2](https://www.backblaze.com/cloud-storage/pricing) · [Lightsail](https://aws.amazon.com/lightsail/pricing/) · [S3](https://aws.amazon.com/s3/pricing/) · [SES](https://aws.amazon.com/ses/pricing/) · [Resend](https://resend.com/pricing) · [Cloudflare 요금제](https://www.cloudflare.com/plans/) · [Sentry](https://sentry.io/pricing/) · [Better Stack](https://betterstack.com/pricing) · [가비아](https://domain.gabia.com/) · [네이버웍스](https://naver.worksmobile.com/pricing/) · [Google Workspace](https://workspace.google.com/intl/ko/pricing) · [환율](https://open.er-api.com/v6/latest/USD)

AWS 서울 단가는 [AWS 공개 가격표](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json)의 서울 리전 파일에서 확인했다.
