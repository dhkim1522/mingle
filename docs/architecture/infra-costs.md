# 인프라 비용 계산

조사일 2026-12-31 · 상태: 검토 중. 구성은 [#122](https://github.com/dhkim1522/mingle/issues/122)에서 정한다.

[배포 설계](delivery.md) · [시스템 구성](system-design.md) · [무료 한도와 사용량 계산기](infra-review.html)

모든 금액은 한 달 기준이다. 1달러는 1,334원으로 계산하고 천 원 단위로 반올림했다. 부가세, 카드 해외 결제 수수료, 파일 백업은 뺐다. 서버와 DB는 여러 고객사가 함께 쓰므로 회사 수만큼 곱하지 않는다.

## 현재 시범판

| 용도 | 서비스 | 요금 |
| --- | --- | ---: |
| 서버 | Render Free, 싱가포르 | $0 |
| DB와 파일 | Supabase Free, 싱가포르. DB 500MB, 파일 1GB | $0 |
| 검사와 배포 | GitHub Actions | $0 |

## 실도입 추천안

지금 구성을 유료로만 바꾼다. 아래 합계에는 파일을 내려받는 전송 요금이 없다. 지금은 파일이 서버를 거치므로 [전송량만큼 더해진다](#사용량이-늘-때-더해지는-비용).

**파일 저장소는 다시 정해야 한다.** 2026-12-31에 [파일을 R2로 먼저 옮기기로](system-design.md#시범판-인프라-v2) 했다. 그 뒤 비교해 보니 Supabase Pro에는 파일 100GB가 포함돼 저장 요금 차이가 거의 없었다. 이 문서는 Supabase에 그대로 두는 경우로 계산했다. R2로 옮기면 파일 요금은 100GB에 $1.67, 400GB에 $7.22, 1TB에 $18.32다. 결정은 #122에서 바꾸기 전까지 R2 이전이다.

| 용도 | 서비스와 사양 | 계산 | 추천 | 최소 |
| --- | --- | --- | ---: | ---: |
| 서버 | Render 웹 서비스. 추천 1 CPU·2GB, 최소 0.5 CPU·512MB | 정액 | $25 | $7 |
| DB 기본료 | Supabase Pro. DB 디스크 8GB, 파일 100GB, 전송 250GB, 7일 백업 포함 | 정액 | $25 | $25 |
| DB 사양 | 추천 Small 2GB, 최소 Micro 1GB | Small $15, Micro $10에서 포함된 $10을 뺌 | $5 | $0 |
| 파일 | Supabase 저장소 | 100GB까지 포함, 초과 1GB당 $0.0213 | $0 | $0 |
| 메일 | 추천 Resend Pro 월 5만 통, 최소 Amazon SES | SES는 월 3만 통(1,000통당 $0.10)과 첨부 10GB(1GB당 $0.12)면 $4.20이고 여유를 둬 $5로 추정 | $20 | 약 $5 |
| 네트워크 | Cloudflare Free. CDN, 기본 방화벽, 인증서 | 정액 | $0 | $0 |
| 감시 | Sentry, Better Stack 무료 요금제 | 정액 | $0 | $0 |
| **합계** | 파일 100GB 이하 | | **$75 (100,000원)** | **약 $37 (49,000원)** |

- 최소 구성은 40명 동시 사용 시험을 통과해야 쓸 수 있다. 메일을 SES로 보내려면 연동을 새로 만들어야 한다.
- 도메인은 해마다 따로 낸다. 가비아 행사 가격은 .co.kr 16,500원, .com 19,800원이다. 갱신 가격은 확인하지 못했다.

## 사용량이 늘 때 더해지는 비용

| 항목 | 포함량 | 초과 요금 | 예시 |
| --- | --- | --- | --- |
| 파일 저장 | 100GB | 1GB당 $0.0213 | 400GB면 +$6.39, 1TB면 +$19.17 |
| Supabase 전송 | 250GB | 1GB당 $0.09 | 1TB면 +$67.50 |
| Render 전송 | 5GB | 1GB당 $0.15 | 지금처럼 파일이 서버를 거치면 200GB에 +$29.25. 올린 파일을 저장소로 보내는 양도 포함 |
| 메일 (Resend) | 월 5만 통 | 10만 통 요금제 $35 | +$15 |
| DB 사양 | Small | Medium 4GB $60 | +$45 |
| DB 디스크 | 8GB | 1GB당 $0.125 | 20GB면 +$1.50 |
| 특정 시점 복구 | 없음 | 7일 보관 $100 | +$100 |

## 구성별 비교

월 200GB를 내려받는 경우다. 메일은 $20, 최소안은 $5로 계산했다. 따로 적지 않으면 지금처럼 파일이 서버를 거친다. 저장소에서 직접 받는 기능은 아직 없다.

| 구성 | 파일 100GB | 파일 400GB | 파일 1TB | 특징 |
| --- | ---: | ---: | ---: | --- |
| **추천** Render + Supabase Pro | $104 (139,000원) | $111 (148,000원) | $123 (165,000원) | 옮길 것 없음. 싱가포르 |
| 추천안에 직접 내려받기 적용 | $75 (100,000원) | $81 (109,000원) | $94 (126,000원) | 기능을 새로 만들어야 함 |
| 최소 Render + Supabase Pro | $66 (88,000원) | $73 (97,000원) | $85 (114,000원) | 부하 시험 필요. 싱가포르 |
| 최소안에 직접 내려받기 적용 | $37 (49,000원) | $43 (58,000원) | $56 (75,000원) | 부하 시험과 새 기능 필요 |
| Lightsail 서울 2GB + Supabase Pro 서울 | $62 (83,000원) | $68 (91,000원) | $81 (108,000원) | 전송 3TB 포함. 서버 직접 관리, DB 이전 |
| AWS 서울, 서버와 DB 한 대씩 | $97 (129,000원) | $104 (139,000원) | $119 (159,000원) | 직접 관리, 전체 이전 |
| AWS 서울, 이중화 | $255 (341,000원) | $263 (351,000원) | $278 (371,000원) | 밍글은 아직 서버 한 대로만 운영 |

AWS 서울은 한 달을 730시간으로 계산했다.

| 항목 | 단가 | 한 대씩 | 이중화 |
| --- | --- | ---: | ---: |
| 서버 EC2 t4g.small | 시간당 $0.0208 | $15.18 | $30.37 |
| 서버 디스크 gp3 30GB | 1GB당 $0.0912 | $2.74 | $5.47 |
| 공인 IPv4 | 시간당 $0.005 | $3.65 | $14.60 (4개) |
| 로드 밸런서 | 시간당 $0.0225, 사용량 요금 별도 | 없음 | $16.43 |
| DB RDS PostgreSQL | small 한 대 시간당 $0.051, medium 이중화 $0.203 | $37.23 | $148.19 |
| DB 디스크 gp3 20GB | 1GB당 $0.131, 이중화 $0.262 | $2.62 | $5.24 |
| **소계** | 파일과 메일 제외 | **$61.42** | **$220.30** |

파일은 S3 저장 1GB당 $0.025에, 전송은 월 100GB를 넘는 양에 1GB당 $0.126을 더한다.

## 파일 저장소 비교

월 200GB를 내려받을 때의 저장과 전송 요금이다. 요청 요금은 뺐다.

| 서비스 | 400GB | 1TB | 조건 |
| --- | ---: | ---: | --- |
| Supabase Pro | $6.39 | $19.17 | 기본료의 100GB를 뺀 값 |
| Cloudflare R2 | $7.21 | $18.31 | 10GB 무료, 전송 무료. 아시아·태평양은 지정할 수 있지만 서울은 보장하지 않음 |
| Wasabi | $7.99 | $7.99 | 최소 1TB 요금, 최소 보관 90일. 전송량이 저장량을 자주 넘으면 제한될 수 있음. 도쿄·싱가포르 |
| Amazon S3 서울 | $22.60 | $37.60 | 국내 보관 |
| Backblaze B2 | $2.71 | $6.88 | 저장량의 3배까지 전송 무료. 아시아 리전 없음 |

Supabase Pro를 쓰는 동안에는 R2로 옮겨도 저장 요금이 거의 같다. R2는 월 전송량이 250GB를 크게 넘거나 Supabase를 떠날 때 유리하다. 어느 쪽이든 파일이 서버를 거치면 Render 전송 요금은 그대로 든다. 서버는 [R2로 바꿀 수 있게 준비돼 있다](../../infra/pilot.md#파일-저장소를-r2로-전환).

## 다른 그룹웨어의 기본 용량

| 서비스 | 1인당 용량 | 40명 | 100명 | 1인당 월 요금(세금 별도) |
| --- | ---: | ---: | ---: | ---: |
| 네이버웍스 Lite | 10GB | 400GB | 1TB | 월간 4,000원, 연간 3,000원 |
| 네이버웍스 Standard | 100GB | 4TB | 10TB | 월간 8,500원, 연간 7,000원 |
| Google Workspace Starter | 30GB | 1.2TB | 3TB | $7 |

네이버웍스와 Google은 회사 전체가 용량을 함께 쓴다. Microsoft 365, 두레이, 하이웍스, 네이버 클라우드의 요금은 확인하지 못했다.

## 정하기 전에 확인할 것

- 파일을 R2로 옮기는 결정을 유지할지, Supabase에 둘지.
- 저장소에서 직접 내려받는 기능을 실도입 전에 만들지. 만들면 월 200GB에 약 $29를 아낀다.
- 인사 자료를 싱가포르에 보관해도 되는지. 국내 보관이 조건이면 서울 구성을 고른다.
- Supabase 지출 상한. 켜면 포함량을 넘는 과금은 막지만 파일이 100GB를 넘을 때 올리기와 내려받기가 막힐 수 있다. 서버 사양 요금에는 적용되지 않는다.
- 파일 백업. Supabase의 DB 백업에는 파일이 들어 있지 않다. [#158](https://github.com/dhkim1522/mingle/issues/158)에서 정한다.
- 40명 동시 사용에 필요한 서버와 DB 사양.

## 다시 계산하기

요금이나 환율이 바뀌면 조사일과 함께 고친다. 추천안과 최소안의 총액은 `서버 + DB 기본료 + DB 사양 + 메일 + (파일 GB - 100) × $0.0213 + (Render 전송 GB - 5) × $0.15 + (Supabase 전송 GB - 250) × $0.09`다. 괄호 안이 음수면 0으로 본다. 원화는 총액에 환율을 곱한다.

## 출처

[Render](https://render.com/pricing) · [Supabase 요금](https://supabase.com/pricing) · [Supabase 사양](https://supabase.com/docs/guides/platform/compute-and-disk) · [Supabase 지출 상한](https://supabase.com/docs/guides/platform/cost-control) · [Supabase 백업](https://supabase.com/docs/guides/platform/backups) · [R2](https://developers.cloudflare.com/r2/pricing/) · [R2 위치](https://developers.cloudflare.com/r2/reference/data-location/) · [Wasabi](https://wasabi.com/pricing) · [Backblaze B2](https://www.backblaze.com/cloud-storage/pricing) · [Lightsail](https://aws.amazon.com/lightsail/pricing/) · [S3](https://aws.amazon.com/s3/pricing/) · [SES](https://aws.amazon.com/ses/pricing/) · [Resend](https://resend.com/pricing) · [Cloudflare 요금제](https://www.cloudflare.com/plans/) · [Sentry](https://sentry.io/pricing/) · [Better Stack](https://betterstack.com/pricing) · [가비아](https://domain.gabia.com/) · [네이버웍스](https://naver.worksmobile.com/pricing/) · [Google Workspace](https://workspace.google.com/intl/ko/pricing) · [환율](https://open.er-api.com/v6/latest/USD)

AWS 서울 단가는 [AWS 공개 가격표](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json)의 서울 리전 파일에서 확인했다.
