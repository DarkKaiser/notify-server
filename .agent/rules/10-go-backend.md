---
trigger: glob
globs: "**/*.go"
---

# Go 백엔드 구현 규칙

## 에러 처리 (`internal/pkg/errors`)
- 표준 `errors.New` 대신 `apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"`를 사용해 `ErrorType`을 명시합니다.
  - 생성: `apperrors.New(apperrors.InvalidInput, "...")`
  - 래핑: `apperrors.Wrap(err, apperrors.System, "...")` (원인이 이미 `AppError`면 동일 타입 유지 또는 상위 추상화 타입 선택)
  - 판별: `apperrors.Is(err, apperrors.NotFound)` / 원인 추적: `apperrors.RootCause(err)`
- `internal/pkg/errors/types.go`의 `ErrorType` 상수를 수정하면 반드시 `go generate ./...`로 `errortype_string.go`를 재생성합니다.

## 구조화 로깅 (`pkg/log`)
- `applog "github.com/darkkaiser/notify-server/pkg/log"`를 사용하며, 패키지/파일 상단에 `const component = "<계층>.<모듈>"`(예: `api.handler.notification`, `storage.sqlite`, `task.provider.kurly`)을 정의해 `applog.WithComponent(component)` 또는 `applog.WithComponentAndFields(...)`로 기록합니다.
- `fmt.Println` / 표준 `log` 패키지 직접 사용은 피합니다(`main.go` 배너·치명적 초기 stderr 출력 제외).

## 서비스 아키텍처 및 Task Provider
- 서비스 간 결합은 반드시 `internal/service/contract` 인터페이스를 경유합니다. `Task` ↔ `Notification` 순환 의존성은 `cmd/notify-server/main.go`에서 생성자 + `Set*` 세터 주입으로 조립합니다.
- 필수 의존성이 `nil`인 생성자(`NewService`, `New`, `NewPriceHistoryHandler` 등)는 초기화 시점에 `panic`으로 빠르게 실패시키는 기존 관례를 유지합니다.
- 새 Task Provider 추가 시 `provider.Base`를 임베딩하고 `init()`에서 `provider.MustRegister(TaskID, &provider.TaskConfig{...})`로 등록한 뒤, `cmd/notify-server/main.go`에 import(직접 참조가 없으면 blank import `_`)를 추가해야 활성화됩니다.

## Echo API v1 핸들러 및 응답 규격
- 요청 본문 검증은 `internal/pkg/validator` (`validator.Struct`, `validator.FormatValidationError`)를 사용합니다.
- 응답은 `internal/service/api/httputil`과 `internal/service/api/model/response`로 통일합니다.
  - 단순 성공: `httputil.Success(c)` (`response.SuccessResponse`, `result_code: 0`)
  - 데이터 성공: `c.JSON(http.StatusOK, response.DataResponse{ResultCode: 0, Message: "성공", Data: ...})`
  - 오류: `httputil.NewBadRequestError` 등 `httputil.New*Error` 반환 (전역 `httputil.ErrorHandler`가 `response.ErrorResponse`로 변환)
- 라우트·요청·응답·인증 방식 변경 시 핸들러 `godoc` Swagger 어노테이션을 함께 갱신하고 `swag init -g cmd/notify-server/main.go`로 `docs/`를 재생성합니다.

## SQLite 저장소, Cron 및 린트 주의사항
- `internal/storage/sqlite`는 `modernc.org/sqlite`(CGO 0)와 단일 커넥션(`SetMaxOpenConns(1)`)을 전제로 합니다. 신규 컬럼 추가는 `schema.go`의 `initSchema`에서 `hasTableColumn` 확인 후 멱등 `ALTER TABLE` 마이그레이션으로 작성합니다.
- KST 일자 경계 계산은 OS `tzdata` 유무와 무관하게 동작하도록 `time.FixedZone("KST", 9*60*60)`을 사용합니다.
- 스케줄러 Cron 표현식은 `pkg/cronx` 기준 **6필드(초 분 시 일 월 요일)**입니다.
- `.golangci.yml` 활성 린터를 준수합니다: `errcheck`(타입 단언·blank 포함), `govet`(변수 shadowing 금지), `bodyclose`(HTTP 응답 Body 닫기), `noctx`(외부 HTTP 요청에 `context.Context` 전달), `gosec`, `unparam`.
