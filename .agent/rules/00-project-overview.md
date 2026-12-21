---
trigger: always_on
---

# 프로젝트 개요 (`notify-server`)

웹 페이지 스크래핑으로 상품 가격·공연·로또 등의 정보를 수집해 텔레그램 등 메신저로 알림을 전송하고, 내장 웹 대시보드(`/dashboard/kurly`)와 REST API를 제공하는 Go 서버입니다.

## 기술 스택 및 주요 버전
- **언어 / 모듈**: Go 1.24 (`github.com/darkkaiser/notify-server`, `CGO_ENABLED=0` 단일 바이너리 빌드)
- **웹 / API / 문서**: Echo `v4.15`, `go-playground/validator/v10`, Swaggo (`swag v1.16`, `echo-swagger`)
- **설정 / 로깅**: koanf `v2.3` (`JSON` + `NOTIFY_` 환경변수, `__` 계층 구분), Logrus `v1.9` + Lumberjack
- **저장소**: Pure Go SQLite (`modernc.org/sqlite v1.37`, 기본 경로 `data/kurly_price_history.db`)
- **스크래핑 / 알림 / 스케줄러**: goquery `v1.11`, `gjson`, `go-telegram-bot-api v5.5`, `robfig/cron v3` (**6필드 Cron**)
- **대시보드 UI**: `internal/web` (`go:embed`) + 바닐라 JS + Chart.js `v4.4.8` 로컬 번들
- **테스트 / 배포**: `testify`, `goleak`, Docker (Alpine 3.20 멀티스테이지), GitHub Actions (GHCR + Docker Compose)

## 핵심 디렉토리 구조
- `cmd/notify-server/`: 진입점(`main.go`), 설정/로거 초기화, 서비스 조립·기동 및 Graceful Shutdown
- `internal/config/`: koanf 설정 로딩(`Load`), 유효성 검증(`validate`), 운영 권장 진단(`lint`)
- `internal/pkg/`: 내부 공용 유틸리티 (`errors`, `mark`, `validator`, `version`)
- `internal/service/`: 핵심 서비스 계층
  - `contract/`: 서비스 간 공유 인터페이스 및 도메인 계약 모델
  - `api/`: Echo 서버, 인증(`auth`), 미들웨어, `httputil`, 공용 모델, `v1/` 핸들러
  - `notification/`: 비동기 알림 워커 및 `notifier/telegram` 구현체
  - `scheduler/`: 6필드 Cron 스케줄러
  - `task/`: 작업 실행기(`fetcher`, `scraper`, `storage`, `provider/{kurly,lotto,naver,navershopping}`)
- `internal/storage/sqlite/`: 시계열 가격 이력 및 감시 목록 SQLite 저장소
- `internal/web/`: `go:embed` 내장 대시보드 정적 파일(`static/`) 및 `/dashboard/*` 라우터
- `pkg/`: 외부 재사용 패키지 (`notify` Go 클라이언트 SDK, `log`, `cronx`, `concurrency`, `maputil`, `strutil`, `validation`)
- `docs/`: Swagger 자동 생성 파일(`docs.go`, `swagger.json`, `swagger.yaml`) 및 기능 문서(`DASHBOARD.md`, `TASKS.md`)
- `data/`, `logs/`: 런타임 SQLite DB, 스냅샷 JSON, 로테이션 로그 저장 경로 (Git 제외)

## 민감 설정 디렉토리 (`secrets/`)
- `secrets/`는 비공개 Git 서브모듈(`.gitmodules`)로, 환경별 설정 파일(`secrets/notify-server.개발.json`, `secrets/notify-server.운영.json`), 운영용 `secrets/docker-compose.yml`, `secrets/NotifyAPI Application APP_KEY 생성방법.txt`를 보관합니다.
- 로컬 실행 시 `secrets/notify-server.개발.json`이 존재하면 최우선 로드되고, 없으면 루트의 `notify-server.json`을 로드합니다. 템플릿은 `notify-server.example.json`을 참조합니다.

## 주요 실행·빌드·검증 명령어
- **코드 생성 (stringer + Swagger)**: `make generate` (`go generate ./...` 및 `swag init -g cmd/notify-server/main.go`)
- **로컬 실행**: `go run ./cmd/notify-server` (또는 `make run`)
- **빌드**: `go build -o notify-server ./cmd/notify-server` (`make build`, Windows: `make build-windows`)
- **테스트**: `go test -count=1 ./...` (빠른 실행: `go test ./... -short`, 커버리지: `make test`)
- **린트 / 전체 검증**: `golangci-lint run ./...` (`make lint`), `make verify` (`generate` + `lint` + `test`)
