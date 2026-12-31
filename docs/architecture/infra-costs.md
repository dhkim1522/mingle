# 인프라 비용 계산

조사일 2026-12-31 · 상태: 검토 중. 구성은 [#122](https://github.com/dhkim1522/mingle/issues/122)에서 정한다.

[배포 설계](delivery.md) · [시스템 구성](system-design.md) · [무료 한도와 사용량 계산기](infra-review.html)

직원 40~100명이 쓸 때의 한 달 요금이다. 1달러는 1,334원으로 계산하고 천 원 단위로 반올림했다. 부가세와 카드 해외 결제 수수료는 뺐다. 서버와 DB는 여러 고객사가 함께 쓰므로 회사 수만큼 곱하지 않는다.

## 추천 조합

| 항목 | 추천 | 최소로 시작 | 추천 요금 | 최소 요금 |
| --- | --- | --- | ---: | ---: |
| [서버](#1-서버) | Render 2GB | Render 512MB | $25 (33,000원) | $7 (9,000원) |
| [DB](#2-db) | Supabase Pro Small | Supabase Pro Micro | $30 (40,000원) | $25 (33,000원) |
| [파일 저장소](#3-파일-저장소) | Supabase, 100GB까지 | 같음 | $0 | $0 |
| [파일 전송](#4-파일-전송) | 월 200GB, 서버를 거침 | 같음 | $29 (39,000원) | $29 (39,000원) |
| [메일](#5-메일) | Resend Pro | Amazon SES | $20 (27,000원) | $5 (7,000원) |
| [도메인](#6-도메인) | .co.kr, 해마다 따로 냄 | 같음 | - | - |
| [네트워크와 보안](#7-네트워크와-보안) | Cloudflare Free | 같음 | $0 | $0 |
| [감시](#8-감시) | Sentry, Better Stack 무료 | 같음 | $0 | $0 |
| **합계** | | | **$104 (139,000원)** | **$66 (88,000원)** |
| 저장소에서 직접 내려받는 기능을 만들면 | 전송 요금이 거의 없어짐 | 같음 | **$75 (100,000원)** | **$37 (49,000원)** |

- 최소 구성은 40명 동시 사용 시험을 통과해야 쓸 수 있다. SES는 연동을 새로 만들어야 한다.
- [파일 백업](#9-파일-백업)은 합계에 넣지 않았다.
- 인사 자료를 국내에 보관해야 하면 서울 구성을 고른다. 추천 조합의 서버와 DB는 싱가포르에 있다.

## 1. 서버

| 업체 | 사양 | 월 요금 | 포함 전송 | 위치 | 관리 |
| --- | --- | ---: | --- | --- | --- |
| Render | 0.5 CPU·512MB | $7 (9,000원) | 5GB | 싱가포르 | 자동 배포 |
| **Render (추천)** | 1 CPU·2GB | $25 (33,000원) | 5GB | 싱가포르 | 자동 배포 |
| Render | 2 CPU·4GB | $85 (113,000원) | 5GB | 싱가포르 | 자동 배포 |
| AWS Lightsail | 2 vCPU·2GB | $12 (16,000원) | 3TB | 서울 | 직접 관리 |
| AWS Lightsail | 2 vCPU·4GB | $24 (32,000원) | 4TB | 서울 | 직접 관리 |
| AWS EC2 t4g.small | 2 vCPU·2GB | $22 (29,000원) | 100GB | 서울 | 직접 관리 |
| AWS EC2 t4g.medium | 2 vCPU·4GB | $37 (49,000원) | 100GB | 서울 | 직접 관리 |

EC2는 디스크 30GB와 공인 IP를 더한 값이다. 로드 밸런서를 쓰면 $16 (22,000원)와 사용량 요금이 더 든다. 지금 배포 방식을 그대로 쓸 수 있어 Render를 추천한다.

## 2. DB

| 업체 | 사양 | 월 요금 | 백업 | 위치 |
| --- | --- | ---: | --- | --- |
| Supabase Pro Micro | 1GB | $25 (33,000원) | 7일 | 싱가포르, 서울 |
| **Supabase Pro Small (추천)** | 2GB | $30 (40,000원) | 7일 | 싱가포르, 서울 |
| Supabase Pro Medium | 4GB | $75 (100,000원) | 7일 | 싱가포르, 서울 |
| Render Postgres | 1GB | $19 (25,000원) | 특정 시점 복구 3일 | 싱가포르 |
| Render Postgres | 2GB | $40 (53,000원) | 특정 시점 복구 3일 | 싱가포르 |
| AWS Lightsail DB | 2GB | $30 (40,000원) | 특정 시점 복구 | 서울 |
| AWS Lightsail DB 이중화 | 2GB | $60 (80,000원) | 특정 시점 복구 | 서울 |
| AWS RDS small | 2GB | $40 (53,000원) | 확인 못 함 | 서울 |
| AWS RDS medium 이중화 | 4GB | $153 (205,000원) | 확인 못 함 | 서울 |
| Neon Launch | 약 4GB, 항상 켬 | $77 (103,000원) | 최대 7일 | 싱가포르 |

Supabase Pro에는 DB 디스크 8GB, 파일 100GB, 전송 250GB가 들어 있다. 디스크는 넘으면 1GB당 $0.125다. RDS는 디스크 20GB를 더했고 Neon과 Render는 디스크 요금이 따로 든다. 지금 쓰는 DB를 옮기지 않아도 돼 Supabase를 추천한다.

## 3. 파일 저장소

월 200GB를 저장소에서 내보낼 때의 저장과 전송 요금이다. 요청 요금은 뺐다.

| 업체 | 100GB | 400GB | 1TB | 4TB | 조건 |
| --- | ---: | ---: | ---: | ---: | --- |
| **Supabase (추천)** | $0 | $6.39 (9,000원) | $19 (26,000원) | $83 (111,000원) | DB로 Supabase Pro를 쓸 때 더 내는 금액 |
| Cloudflare R2 | $1.67 (2,000원) | $7.22 (10,000원) | $18 (24,000원) | $74 (98,000원) | 전송 무료. 아시아·태평양, 서울은 보장 안 됨 |
| Wasabi | $7.99 (11,000원) | $7.99 (11,000원) | $7.99 (11,000원) | $32 (43,000원) | 최소 1TB 요금, 최소 90일. 도쿄·싱가포르 |
| AWS S3 | $15 (20,000원) | $23 (30,000원) | $38 (50,000원) | $113 (150,000원) | 서울 |
| Backblaze B2 | $0.63 (1,000원 미만) | $2.71 (4,000원) | $6.88 (9,000원) | $28 (37,000원) | 아시아 리전 없음 |

**다시 정해야 한다.** 2026-12-31에 [파일을 R2로 먼저 옮기기로](system-design.md#시범판-인프라-v2) 했다. 그 뒤 비교해 보니 Supabase Pro를 쓰면 1TB까지 요금 차이가 거의 없어 Supabase 유지를 추천한다. 결정은 #122에서 바꾸기 전까지 R2 이전이다. 1TB를 크게 넘거나 전송이 많으면 R2나 Wasabi가 유리하다. 서버는 [R2로 바꿀 수 있게 준비돼 있다](../../infra/pilot.md#파일-저장소를-r2로-전환).

## 4. 파일 전송

지금은 파일이 서버를 거친다. 저장소에서 직접 받는 기능은 아직 없다.

| 보내는 곳 | 포함량 | 초과 1GB당 | 월 200GB | 월 1TB |
| --- | ---: | ---: | ---: | ---: |
| Render 서버 | 5GB | $0.15 | $29 (39,000원) | $149 (199,000원) |
| **Supabase에서 직접 (추천)** | 250GB | $0.09 | $0 | $68 (90,000원) |
| R2에서 직접 | 제한 없음 | $0 | $0 | $0 |
| Lightsail 서버 2GB | 3TB | 확인 못 함 | $0 | $0 |
| AWS 서울 (EC2, S3) | 100GB | $0.126 | $13 (17,000원) | $113 (151,000원) |

파일이 Render 서버를 거치면 저장소의 전송량도 함께 쓴다.

## 5. 메일

| 업체 | 월 3천 통 | 월 5만 통 | 월 10만 통 | 조건 |
| --- | ---: | ---: | ---: | --- |
| **Resend (추천)** | $0 | $20 (27,000원) | $35 (47,000원) | 받는 메일도 통수에 포함. 무료는 하루 100통까지 |
| Amazon SES | $0.30 (1,000원 미만) | $5 (7,000원) | $10 (13,000원) | 첨부 1GB당 $0.12 별도. 연동을 새로 만들어야 함. 서울 |

최소 구성의 $5는 월 3만 통과 첨부 10GB를 $4.20으로 계산하고 여유를 둔 값이다.

## 6. 도메인

| 업체 | 도메인 | 1년 요금 | 조건 |
| --- | --- | ---: | --- |
| **가비아 (추천)** | .co.kr, .kr | 16,500원 | 행사 가격. 갱신 가격은 확인 못 함 |
| 가비아 | .com | 19,800원 | 행사 가격. 갱신 가격은 확인 못 함 |
| Cloudflare | .com 등 | 확인 못 함 | 원가로 판매. .kr 판매 여부는 확인 못 함 |

## 7. 네트워크와 보안

| 업체 | 요금제 | 월 요금 | 내용 |
| --- | --- | ---: | --- |
| **Cloudflare (추천)** | Free | $0 | CDN, 기본 방화벽, 웹소켓. 요청 하나에 100MB까지 |
| Cloudflare | Pro | $25 (33,000원) | 규칙 수 확대. 1년 약정은 월 $20 |

## 8. 감시

| 업체 | 요금제 | 월 요금 | 내용 |
| --- | --- | ---: | --- |
| **Sentry (추천)** | Developer | $0 | 오류 월 5,000건, 사용자 1명 |
| Sentry | Team | $29 (39,000원) | 오류 월 5만 건 |
| **Better Stack (추천)** | Free | $0 | 접속 확인 10개 |

## 9. 파일 백업

Supabase의 DB 백업에는 파일이 들어 있지 않아 다른 곳에 사본을 둔다. 방식은 [#158](https://github.com/dhkim1522/mingle/issues/158)에서 정한다. 사본 한 벌의 저장 요금이다.

| 업체 | 100GB | 400GB | 1TB | 위치 |
| --- | ---: | ---: | ---: | --- |
| **Cloudflare R2 (추천)** | $1.67 (2,000원) | $7.22 (10,000원) | $18 (24,000원) | 아시아·태평양 |
| Wasabi | $7.99 (11,000원) | $7.99 (11,000원) | $7.99 (11,000원) | 도쿄·싱가포르 |
| Backblaze B2 | $0.63 (1,000원 미만) | $2.71 (4,000원) | $6.88 (9,000원) | 미국·유럽 |

## 드라이브 용량 기준

| 서비스 | 1인당 용량 | 40명 | 100명 | 1인당 월 요금(세금 별도) |
| --- | ---: | ---: | ---: | ---: |
| 네이버웍스 Lite | 10GB | 400GB | 1TB | 월간 4,000원, 연간 3,000원 |
| 네이버웍스 Standard | 100GB | 4TB | 10TB | 월간 8,500원, 연간 7,000원 |
| Google Workspace Starter | 30GB | 1.2TB | 3TB | $7 |

네이버웍스와 Google은 회사 전체가 용량을 함께 쓴다. Microsoft 365, 두레이, 하이웍스, 네이버 클라우드의 요금은 확인하지 못했다.

## 알아 둘 것

- Supabase 지출 상한을 켜면 포함량을 넘는 과금은 막지만, 파일이 100GB를 넘을 때 올리기와 내려받기가 막힐 수 있다. DB 사양 요금에는 적용되지 않는다.
- 밍글은 아직 서버 한 대로만 운영한다. 서버 이중화 구성은 쓸 수 없다.
- 요금이나 환율이 바뀌면 표와 조사일을 함께 고친다. 총액은 항목별 요금을 더한 값이다.

## 출처

[Render](https://render.com/pricing) · [Supabase 요금](https://supabase.com/pricing) · [Supabase 사양](https://supabase.com/docs/guides/platform/compute-and-disk) · [Supabase 지출 상한](https://supabase.com/docs/guides/platform/cost-control) · [Supabase 백업](https://supabase.com/docs/guides/platform/backups) · [Neon](https://neon.com/pricing) · [R2](https://developers.cloudflare.com/r2/pricing/) · [R2 위치](https://developers.cloudflare.com/r2/reference/data-location/) · [Wasabi](https://wasabi.com/pricing) · [Backblaze B2](https://www.backblaze.com/cloud-storage/pricing) · [Lightsail](https://aws.amazon.com/lightsail/pricing/) · [S3](https://aws.amazon.com/s3/pricing/) · [SES](https://aws.amazon.com/ses/pricing/) · [Resend](https://resend.com/pricing) · [Cloudflare 요금제](https://www.cloudflare.com/plans/) · [Sentry](https://sentry.io/pricing/) · [Better Stack](https://betterstack.com/pricing) · [가비아](https://domain.gabia.com/) · [네이버웍스](https://naver.worksmobile.com/pricing/) · [Google Workspace](https://workspace.google.com/intl/ko/pricing) · [환율](https://open.er-api.com/v6/latest/USD)

AWS 서울 단가는 [AWS 공개 가격표](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json)의 서울 리전 파일에서 확인했다.
