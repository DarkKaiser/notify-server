package main

import (
	"context"

	"fmt"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/darkkaiser/notify-server/internal/config"
	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/pkg/version"
	"github.com/darkkaiser/notify-server/internal/service"
	"github.com/darkkaiser/notify-server/internal/service/api"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/darkkaiser/notify-server/internal/service/notification"
	"github.com/darkkaiser/notify-server/internal/service/notification/notifier"
	"github.com/darkkaiser/notify-server/internal/service/notification/notifier/telegram"
	"github.com/darkkaiser/notify-server/internal/service/scheduler"
	"github.com/darkkaiser/notify-server/internal/service/task"
	"github.com/darkkaiser/notify-server/internal/service/task/idgen"
	"github.com/darkkaiser/notify-server/internal/service/task/provider/kurly"
	_ "github.com/darkkaiser/notify-server/internal/service/task/provider/lotto"
	_ "github.com/darkkaiser/notify-server/internal/service/task/provider/naver"
	_ "github.com/darkkaiser/notify-server/internal/service/task/provider/navershopping"
	"github.com/darkkaiser/notify-server/internal/service/task/storage"
	sqlitestorage "github.com/darkkaiser/notify-server/internal/storage/sqlite"
	applog "github.com/darkkaiser/notify-server/pkg/log"
)

// @title Notify Server API
// @version 1.0.0
// @description 웹 페이지 스크래핑을 통해 정보를 수집하고, 텔레그램 등의 메신저로 알림을 전송하는 서버의 REST API입니다.
// @description
// @description ## 주요 기능
// @description - **알림 메시지 전송**: 외부 애플리케이션에서 텔레그램 등 등록된 알림 채널로 메시지 비동기 발송
// @description - **마켓컬리 가격 추이 조회**: SQLite 기반 시계열 가격 변동 이력 및 KPI 요약 조회 (웹 대시보드: `/dashboard/kurly`)
// @description - **감시 대상 관리 및 즉시 수집**: 상품 URL/코드 즉시 검증, 감시 등록·중지/재개·제거, 단건 실시간 갱신, 즐겨찾기(`is_pinned`) 설정 및 백그라운드 전체 수집 실행
// @description - **시스템 모니터링**: 헬스체크(`/health`) 및 빌드 버전 정보(`/version`) 조회
// @description
// @description ## 인증 방법
// @description ### 1. 외부 알림 발송 API (`/api/v1/notifications`, `/api/v1/notice/message`)
// @description 설정 파일(`notify-server.json`)의 `notify_api.applications`에 등록된 애플리케이션의 `X-Application-Id` 및 `X-App-Key` 헤더를 전달합니다.
// @description (하위 호환성을 위해 `app_key` 쿼리 파라미터 및 요청 본문의 `application_id` 폴백도 지원합니다.)
// @description
// @description ### 2. 웹 대시보드 및 가격 이력/감시 목록 API (`/api/v1/auth/me`, `/api/v1/price-history/*`, `/api/v1/watch-list/*`)
// @description 설정 파일의 `notify_api.dashboard`(`username`, `password`) 계정으로 `POST /api/v1/auth/login`을 호출하면
// @description 서버가 HMAC-SHA256으로 서명된 `HttpOnly; SameSite=Strict` 세션 쿠키(`notify_dashboard_session`, 7일 유효)를 발급합니다.
// @description 비밀번호는 평문과 bcrypt 해시(`$2a$`, `$2b$`, `$2y$`)를 모두 지원합니다.
// @description
// @description > **Swagger UI 테스트 팁**: 먼저 `POST /api/v1/auth/login`을 실행하면 브라우저에 세션 쿠키가 자동 저장되어,
// @description > 이후 `/api/v1/price-history/*`, `/api/v1/watch-list/*`, `/api/v1/auth/me` 엔드포인트를 별도 헤더 없이 바로 테스트할 수 있습니다.
// @description
// @description ## 공통 정책
// @description - **Rate Limit**: 전역 IP당 초당 20회·버스트 40회, 로그인(`POST /api/v1/auth/login`) IP당 분당 10회·버스트 10회 (초과 시 `429 Too Many Requests`, `Retry-After: 1`)
// @description - **요청 본문 제한**: 최대 `128KB` (초과 시 `413 Request Entity Too Large`)

// @contact.name DarkKaiser
// @contact.url https://github.com/DarkKaiser
// @contact.email darkkaiser@gmail.com

// @license.name MIT
// @license.url https://github.com/DarkKaiser/notify-server/blob/master/LICENSE

// @host api.darkkaiser.com
// @BasePath /
// @schemes https http

// @securityDefinitions.apikey ApiKeyAuth
// @in header
// @name X-App-Key
// @description Application Key for authentication (권장: X-App-Key 헤더)

// @securityDefinitions.apikey AppIdAuth
// @in header
// @name X-Application-Id
// @description Application ID for authentication (권장: X-Application-Id 헤더)

// @externalDocs.description API 인증 가이드 (인증 플로우 다이어그램 포함)
// @externalDocs.url https://github.com/DarkKaiser/notify-server#api-인증-플로우

const (
	banner = `
  _   _         _    _   __          ____
 | \ | |  ___  | |_ (_) / _| _   _  / ___|   ___  _ __ __   __  ___  _ __
 |  \| | / _ \ | __|| || |_ | | | | \___ \  / _ \| '__|\ \ / / / _ \| '__|
 | |\  || (_) || |_ | ||  _|| |_| |  ___) ||  __/| |    \ V / |  __/| |
 |_| \_| \___/  \__||_||_|   \__, | |____/  \___||_|     \_/   \___||_|
                             |___/                           %s
                                                        developed by DarkKaiser
--------------------------------------------------------------------------------
`
)

// component main 로깅용 컴포넌트 이름
const component = "main"

const (
	// shutdownTimeout 종료 시그널 수신 후 최대 대기 시간
	// 텔레그램 Notifier Drain + 고루틴 정리 대기(최대 65초)가 완료될 수 있도록 70초로 설정합니다.
	shutdownTimeout = 70 * time.Second
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "%v\n", err)
		os.Exit(1)
	}
}

func run() error {
	// 1. 환경설정 로드
	// 애플리케이션 구동에 필요한 모든 설정(로깅, 타임아웃, 포트 등)을 파일로부터 읽어 메모리에 적재합니다.
	// 이 단계가 실패하면 서버는 정상 동작할 수 없으므로 즉시 종료됩니다.
	// 반환된 경고 메시지(warnings)는 로그 초기화 후 출력합니다.
	appConfig, warnings, err := config.Load()
	if err != nil {
		return fmt.Errorf("환경설정 파일을 로드하는 중 치명적인 오류가 발생했습니다: %w", err)
	}

	// 2. 로그 시스템 초기화
	// 환경설정(Debug 모드 여부)에 따라 개발용 또는 운영용 로거를 구성합니다.
	// 초기화된 클로저(appLogCloser)는 함수 종료 시 반드시 호출하여 버퍼에 남은 로그를 플러시해야 합니다.
	var logOpts applog.Options
	if appConfig.Debug {
		logOpts = applog.NewDevelopmentOptions(config.AppName)
	} else {
		logOpts = applog.NewProductionOptions(config.AppName)
	}
	// 로그 파일 경로 단축을 위해 프로젝트 모듈 경로 주입
	logOpts.CallerPathPrefix = "github.com/darkkaiser/notify-server"

	appLogCloser, err := applog.Setup(logOpts)
	if err != nil {
		return fmt.Errorf("로그 시스템을 초기화하는 중 치명적인 오류가 발생했습니다: %w", err)
	}
	defer appLogCloser.Close()

	// 3. 운영 적합성 진단
	// 서비스 안정성과 보안을 높이기 위한 권장 설정 준수 여부를 검사한 결과입니다.
	// 미준수 항목은 경고(Warn) 레벨로 로깅되며, 실행 흐름에는 영향을 주지 않습니다.
	for _, warning := range warnings {
		applog.WithComponent(component).Warn(warning)
	}

	// 4. 서버 아이덴티티 출력
	// 서버 시작 시 시각적으로 식별 가능한 배너(Ascii Art)와 버전 정보를 출력하여,
	// 운영자가 현재 구동되는 서버의 종류와 버전을 직관적으로 확인할 수 있게 합니다.
	fmt.Printf(banner, version.Version())

	// 5. 빌드 메타데이터 조회
	buildInfo := version.Get()

	// 6. 초기화 시작 로그 기록
	applog.WithComponentAndFields(component, applog.Fields{
		"env":          map[bool]string{true: "development", false: "production"}[appConfig.Debug],
		"version":      buildInfo.Version,
		"commit":       buildInfo.Commit,
		"build_date":   buildInfo.BuildDate,
		"build_number": buildInfo.BuildNumber,
		"go_version":   buildInfo.GoVersion,
		"os":           buildInfo.OS,
		"arch":         buildInfo.Arch,
	}).Info("Notify Server 초기화 프로세스를 시작합니다")

	// 7. 서비스 객체 생성 및 연결
	// 각 서비스가 작동하는 데 필요한 의존성(다른 서비스)을 주입하여 전체 시스템을 조립합니다.
	//
	// [참고: 순환 의존성 해결]
	// Task와 Notification은 서로를 필요로 하는 관계입니다. (Task -> Notification, Notification -> Task)
	// 이를 해결하기 위해 생성자 주입(Constructor Injection)과 세터 주입(Setter Injection)을 혼용하여 연결을 완성합니다.

	// Price History & Watch List Store 생성 (SQLite)
	priceHistoryStore, err := sqlitestorage.NewStore("")
	if err != nil {
		return fmt.Errorf("가격 이력 저장소를 초기화하는 중 치명적인 오류가 발생했습니다: %w", err)
	}
	defer func() {
		if closeErr := priceHistoryStore.Close(); closeErr != nil {
			applog.WithComponentAndFields(component, applog.Fields{
				"error": closeErr,
			}).Warn("가격 이력 저장소 종료 중 오류 발생")
		}
	}()

	// 최초 1회 기존 마켓컬리 CSV 감시 목록을 SQLite 저장소로 자동 이관합니다.
	importCtx, importCancel := context.WithTimeout(context.Background(), 10*time.Second)
	if _, importErr := kurly.ImportWatchListFromConfig(importCtx, appConfig, priceHistoryStore); importErr != nil {
		applog.WithComponentAndFields(component, applog.Fields{
			"error": importErr,
		}).Warn("초기 마켓컬리 CSV 감시 목록 자동 이관 실패 (대시보드에서 직접 등록 가능)")
	}
	importCancel()

	// Task Service 생성
	idGenerator := idgen.New()
	taskResultStore, err := storage.NewFileTaskResultStore("")
	if err != nil {
		return fmt.Errorf("Task 저장소를 초기화하는 중 치명적인 오류가 발생했습니다: %w", err)
	}
	taskService := task.NewService(appConfig, idGenerator, taskResultStore)
	taskService.SetPriceHistoryRecorder(priceHistoryStore)
	taskService.SetWatchListStore(priceHistoryStore)

	// Notifier Factory 생성 및 Processor 등록
	notifierFactory := notifier.NewFactory()
	notifierFactory.Register(telegram.NewCreator())

	// Notification Service 생성
	notificationService := notification.NewService(appConfig, notifierFactory, taskService)

	// API Service 생성
	apiService := api.NewService(appConfig, notificationService, buildInfo)
	apiService.SetPriceHistoryReader(priceHistoryStore)
	apiService.SetWatchListStore(priceHistoryStore)
	apiService.SetTaskExecutor(taskService)
	apiService.SetProductLookup(func(ctx context.Context, taskID contract.TaskID, rawInput string) (*contract.ProductPreview, error) {
		if taskID != kurly.TaskID {
			return nil, apperrors.New(apperrors.InvalidInput, fmt.Sprintf("지원하지 않는 상품 조회 대상입니다: %s", taskID))
		}
		return kurly.FetchProductPreview(ctx, taskService.Fetcher(), rawInput)
	})

	// Scheduler Service 생성
	schedulerService := scheduler.NewService(appConfig.Tasks, taskService, notificationService)

	// Task Service에 Notification Service 주입 (순환 참조 해결)
	taskService.SetNotificationSender(notificationService)

	// 8. 서비스 생명주기 관리 컨텍스트 설정
	// Graceful Shutdown 시 Producer 서비스(Task, API, Scheduler)가 종료 직전에 발송하는 알림이
	// Notification 서비스에 안전하게 전달·배출(Drain)될 수 있도록 종료 단계를 2단계로 분리합니다.
	producerStopCtx, producerStopCancel := context.WithCancel(context.Background())
	defer producerStopCancel()
	producerStopWG := &sync.WaitGroup{}

	notificationStopCtx, notificationStopCancel := context.WithCancel(context.Background())
	defer notificationStopCancel()
	notificationStopWG := &sync.WaitGroup{}

	// 9. 서비스 병렬 기동
	// Consumer(notificationService)를 먼저 기동하고, 이어서 Producer 서비스들을 기동합니다.
	// 하나라도 초기화에 실패하면 즉시 전체 서버 구동을 중단하고 롤백(종료) 절차를 밟습니다.
	notificationStopWG.Add(1)
	if err := notificationService.Start(notificationStopCtx, notificationStopWG); err != nil {
		notificationStopCancel()
		notificationStopWG.Wait()
		return fmt.Errorf("핵심 서비스(%T)를 시작하는 중 치명적인 오류가 발생했습니다: %w", notificationService, err)
	}

	producerServices := []service.Service{taskService, apiService, schedulerService}
	for _, s := range producerServices {
		producerStopWG.Add(1)
		if err := s.Start(producerStopCtx, producerStopWG); err != nil {
			producerStopCancel()
			producerStopWG.Wait()
			notificationStopCancel()
			notificationStopWG.Wait()
			return fmt.Errorf("핵심 서비스(%T)를 시작하는 중 치명적인 오류가 발생했습니다: %w", s, err)
		}
	}

	// 10. OS 시그널 처리기 등록
	// 운영체제로부터의 종료 신호(SIGTERM: 정상 종료, SIGINT: Ctrl+C)를 수신할 채널을 생성합니다.
	// 이는 서버가 즉시 종료되지 않고, 진행 중인 작업을 마무리할 시간을 확보(Graceful Shutdown)하기 위함입니다.
	termC := make(chan os.Signal, 1)
	signal.Notify(termC, syscall.SIGINT, syscall.SIGTERM)

	applog.WithComponent(component).Info("Notify Server 초기화가 성공적으로 완료되었습니다 (Ready to Serve)")

	// 11. 메인 루프 대기
	// 종료 신호가 들어올 때까지 메인 고루틴을 블로킹 상태로 유지합니다.
	sig := <-termC
	applog.WithComponentAndFields(component, applog.Fields{
		"signal": sig,
	}).Info("종료 신호(Signal)를 수신했습니다. Graceful Shutdown 프로세스를 시작합니다")

	// 12. 2단계 서비스 종료 전파 및 타임아웃 감시
	// 전체 종료 타임아웃(shutdownTimeout) 내에서
	// 1단계: Producer 서비스(API, Scheduler, Task) 종료 완료 대기
	// 2단계: Notification 서비스 종료 및 잔여 알림 Drain 완료 대기
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer shutdownCancel()

	producerStopCancel()

	producerDone := make(chan struct{})
	go func() {
		producerStopWG.Wait()
		close(producerDone)
	}()

	select {
	case <-producerDone:
		applog.WithComponent(component).Info("1단계 종료 완료: API·스케줄러·작업 서비스가 종료되었습니다. 알림 서비스 Drain을 시작합니다")
	case <-shutdownCtx.Done():
		notificationStopCancel()
		applog.WithComponent(component).Error("종료 타임아웃 발생: Producer 서비스가 응답하지 않아 강제 종료합니다")
		return fmt.Errorf("종료 제한 시간(%v)을 초과하여 프로세스를 강제 종료합니다", shutdownTimeout)
	}

	notificationStopCancel()

	notificationDone := make(chan struct{})
	go func() {
		notificationStopWG.Wait()
		close(notificationDone)
	}()

	// 13. 최종 종료 완료 대기 또는 강제 종료
	select {
	case <-notificationDone:
		applog.WithComponent(component).Info("모든 서비스가 리소스를 정리하고 정상적으로 종료되었습니다")

	case <-shutdownCtx.Done():
		applog.WithComponent(component).Error("종료 타임아웃 발생: 알림 서비스가 응답하지 않아 강제 종료합니다")
		return fmt.Errorf("종료 제한 시간(%v)을 초과하여 프로세스를 강제 종료합니다", shutdownTimeout)
	}

	return nil
}
