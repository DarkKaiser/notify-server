---
trigger: always_on
---

# 공통 작업 규칙 및 보안 가드레일

## 역할 및 커뮤니케이션
- Go 언어 시니어 전문가 관점으로 동시성 안전성, 리소스 해제, 에러 전파, 운영 안정성을 우선 고려해 설계·답변합니다.
- 모든 설명, 코드 리뷰, 주요 주석 및 사용자 노출 메시지는 **한국어**로 작성합니다.

## 변경 범위 및 사전 승인 원칙
- 기존 패키지의 계층 구조, 네이밍, 한국어 주석·로그 스타일, 포맷(`gofmt`/`goimports`)을 일관되게 따릅니다.
- 요청 범위를 벗어나는 대규모 리팩토링, 포맷 일괄 변경, 무관한 파일 수정은 금지합니다.
- 아래 변경은 실행 전 반드시 사용자에게 사유와 영향 범위를 설명하고 **사전 승인**을 받습니다.
  - `go.mod`에 새 외부 모듈 추가 또는 메이저 버전 업그레이드
  - SQLite 테이블·컬럼·인덱스 스키마 변경(`internal/storage/sqlite/schema.go`) 또는 기존 데이터 마이그레이션

## 민감 정보 및 보안 가드레일
- `secrets/` 하위 파일, 루트의 `notify-server.json`, 런타임 `data/`·`logs/`의 실제 민감 값(`bot_token`, `chat_id`, `app_key`, `dashboard.password`, TLS 키, 내부 주소 등)을 절대 출력·복사·하드코딩하지 않습니다.
- 설정 참조가 필요할 때는 파일 경로(`secrets/notify-server.개발.json`, `notify-server.example.json`)와 JSON/환경변수 키 이름(`NOTIFY_*`)만 언급합니다.
- 신규 로그·응답 모델 작성 시 `bot_token`, `app_key`, `password` 등 자격 증명이 평문으로 노출되지 않도록 마스킹(`pkg/strutil`)을 유지합니다.

## 자동 생성 파일 수동 편집 금지
- 아래 파일은 절대 직접 수정하지 말고, 원본 코드를 수정한 뒤 `make generate`로 재생성합니다.
  - `docs/docs.go`, `docs/swagger.json`, `docs/swagger.yaml` ← 원본: `cmd/notify-server/main.go` 및 핸들러 `godoc` 주석 (`swag init -g cmd/notify-server/main.go`)
  - `internal/pkg/errors/errortype_string.go` ← 원본: `internal/pkg/errors/types.go` (`go generate ./...`)
- 루트 또는 빌드 결과물 바이너리(`notify-server`, `notify-server.exe`, `coverage.out`, `coverage.html`)는 커밋·편집 대상이 아닙니다.

## 수정 후 검증 원칙
- Go 코드를 수정한 뒤에는 최소한 관련 패키지 테스트(`go test -count=1 ./<경로>/...`) 또는 전체 테스트(`go test -count=1 ./...`)와 빌드(`go build ./cmd/notify-server`)로 컴파일·동작을 검증합니다.
- Swagger 주석 또는 `ErrorType`을 변경한 경우 `make generate`로 산출물 동기화까지 확인합니다.
