# 공용 계약

[OpenAPI](../../docs/architecture/openapi.yaml)에서 `pnpm run contracts`로 [HTTP 타입](src/api.d.ts)을 생성한다. 생성 파일과 원본을 함께 커밋한다. 웹과 서버에서는 `import type { Schema } from '@mingle/contracts'`로 가져온다. 예를 들어 로그인 후 소속을 선택하면 `Schema['Session']`을 받는다.

서버는 [같은 원본으로 요청과 응답을 검증](../../apps/server/src/contract.ts)한다. [계약 안내](../../docs/architecture/api.md)는 첫 출시 전체 범위를 설명한다. 현재 구현한 기능과 실행 방법은 [로컬 앱](../../apps/server/README.md)에서 확인한다.
