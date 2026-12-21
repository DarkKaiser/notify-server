package api

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/darkkaiser/notify-server/internal/pkg/version"

	_ "github.com/darkkaiser/notify-server/docs"
	"github.com/darkkaiser/notify-server/internal/config"
	"github.com/darkkaiser/notify-server/internal/service/api/auth"
	"github.com/darkkaiser/notify-server/internal/service/api/handler/system"
	v1 "github.com/darkkaiser/notify-server/internal/service/api/v1"
	v1handler "github.com/darkkaiser/notify-server/internal/service/api/v1/handler"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/darkkaiser/notify-server/internal/web"
	applog "github.com/darkkaiser/notify-server/pkg/log"
	"github.com/labstack/echo/v4"
)

// component API 서비스의 로깅용 컴포넌트 이름
const component = "api.service"

var (
	// shutdownTimeout Graceful Shutdown 시 최대 대기 시간 (5초)
	shutdownTimeout = 5 * time.Second
)

// Service Notify API 서버(Echo 웹 서버)의 생명주기를 관리하는 서비스입니다.
//
// 이 서비스는 다음과 같은 역할을 수행합니다:
//   - Echo 기반 HTTP/HTTPS 서버 시작 및 종료
//   - 미들웨어 체인 설정 (PanicRecovery, RequestID, RateLimit, HTTPLogger, CORS, Secure)
//   - 인증 관리 (Authenticator 생성 및 API 엔드포인트 보호)
//   - API 엔드포인트 라우팅 설정 (Health Check, Version, 알림 메시지 전송 등)
//   - Swagger UI 제공
//   - 커스텀 HTTP 에러 핸들러 설정
//   - 서비스 상태 관리 (시작/중지)
//   - Graceful Shutdown 지원 (5초 타임아웃)
//   - 서버 에러 처리 및 알림 전송 (예상치 못한 에러 발생 시)
//
// 서비스는 고루틴으로 실행되며, context를 통해 종료 신호를 받습니다.
// Start() 메서드로 시작하고, context 취소로 종료됩니다.
type Service struct {
	appConfig *config.AppConfig

	notificationSender contract.NotificationSender

	priceHistoryReader contract.PriceHistoryReader
	watchListStore     contract.WatchListStore
	productLookup      contract.ProductLookupFunc
	taskExecutor       contract.TaskExecutor

	buildInfo version.Info

	running   bool
	runningMu sync.Mutex
}

// NewService API 서비스를 생성합니다.
func NewService(appConfig *config.AppConfig, notificationSender contract.NotificationSender, buildInfo version.Info) *Service {
	if appConfig == nil {
		panic("AppConfig는 필수입니다")
	}
	if notificationSender == nil {
		panic("NotificationSender는 필수입니다")
	}
	if _, ok := notificationSender.(contract.NotificationHealthChecker); !ok {
		panic("HealthChecker는 필수입니다")
	}

	return &Service{
		appConfig: appConfig,

		notificationSender: notificationSender,

		buildInfo: buildInfo,

		running:   false,
		runningMu: sync.Mutex{},
	}
}

// SetPriceHistoryReader 가격 이력 조회 API 및 내장 웹 대시보드에서 사용할 읽기 저장소를 주입합니다.
func (s *Service) SetPriceHistoryReader(reader contract.PriceHistoryReader) {
	s.priceHistoryReader = reader
}

// SetWatchListStore 대시보드 감시 대상 관리 API에서 사용할 SQLite 감시 목록 저장소를 주입합니다.
func (s *Service) SetWatchListStore(store contract.WatchListStore) {
	s.watchListStore = store
}

// SetProductLookup 새 상품 등록 시 쇼핑몰 상세 페이지를 즉시 조회·검증할 함수를 주입합니다.
func (s *Service) SetProductLookup(lookup contract.ProductLookupFunc) {
	s.productLookup = lookup
}

// SetTaskExecutor 대시보드에서 즉시 가격 수집 실행을 요청할 TaskExecutor를 주입합니다.
func (s *Service) SetTaskExecutor(executor contract.TaskExecutor) {
	s.taskExecutor = executor
}

// Start API 서비스를 시작합니다.
//
// 서비스는 별도의 고루틴에서 실행되며, 다음 작업을 수행합니다:
//  1. 서비스 상태 검증 (notificationSender nil 체크, 중복 실행 방지)
//  2. Echo 서버 설정 (Authenticator, Handler, 미들웨어, 라우트)
//  3. HTTP/HTTPS 서버 시작 (별도 고루틴)
//  4. Shutdown 신호 대기
//  5. Graceful Shutdown 처리 (5초 타임아웃)
//  6. 서버 에러 처리 및 알림 전송 (예상치 못한 에러 발생 시)
//  7. 서비스 상태 정리 (running 플래그 초기화)
//
// 매개변수:
//   - serviceStopCtx: 서비스 종료 신호를 받기 위한 Context
//   - serviceStopWG: 서비스 종료 완료를 알리기 위한 WaitGroup
//
// 반환값:
//   - error: notificationSender가 nil이거나 서비스가 이미 실행 중인 경우
//
// Note: 이 함수는 즉시 반환되며, 실제 서버는 고루틴에서 실행됩니다.
func (s *Service) Start(serviceStopCtx context.Context, serviceStopWG *sync.WaitGroup) error {
	s.runningMu.Lock()
	defer s.runningMu.Unlock()

	applog.WithComponent(component).Info("서비스 시작 진입: API 서비스 초기화 프로세스를 시작합니다")

	if s.notificationSender == nil {
		defer serviceStopWG.Done()
		return ErrNotificationSenderNotInitialized
	}

	if s.running {
		defer serviceStopWG.Done()
		applog.WithComponent(component).Warn("API 서비스가 이미 실행 중입니다 (중복 호출)")
		return nil
	}

	port := s.appConfig.NotifyAPI.WS.ListenPort
	ln, err := s.listen(port)
	if err != nil {
		defer serviceStopWG.Done()
		return err
	}

	s.running = true

	go s.runEventLoop(serviceStopCtx, serviceStopWG, ln)

	applog.WithComponentAndFields(component, applog.Fields{
		"port": port,
		"tls":  s.appConfig.NotifyAPI.WS.TLSServer,
	}).Info("서비스 시작 완료: API 서비스 리스너 바인딩 및 초기화가 완료되었습니다")

	return nil
}

// listen 설정된 포트에 TCP 리스너를 동기적으로 바인딩합니다.
// TLS가 활성화된 경우 인증서/키 페어 로드까지 선행 검증하여 기동 실패를 Start() 반환 시점에 즉시 감지합니다.
func (s *Service) listen(port int) (net.Listener, error) {
	ln, err := net.Listen("tcp", fmt.Sprintf(":%d", port))
	if err != nil {
		return nil, fmt.Errorf("HTTP 서버 리스너 바인딩 실패 (port=%d): %w", port, err)
	}

	if !s.appConfig.NotifyAPI.WS.TLSServer {
		return ln, nil
	}

	cert, err := tls.LoadX509KeyPair(
		s.appConfig.NotifyAPI.WS.TLSCertFile,
		s.appConfig.NotifyAPI.WS.TLSKeyFile,
	)
	if err != nil {
		_ = ln.Close()
		return nil, fmt.Errorf("TLS 인증서/키 로드 실패: %w", err)
	}

	return tls.NewListener(ln, &tls.Config{
		Certificates: []tls.Certificate{cert},
		MinVersion:   tls.VersionTLS12,
	}), nil
}

// runEventLoop 서비스의 메인 실행 루프입니다.
// 서버 설정, HTTP 서버 시작, Shutdown 대기를 순차적으로 수행합니다.
func (s *Service) runEventLoop(serviceStopCtx context.Context, serviceStopWG *sync.WaitGroup, ln net.Listener) {
	defer serviceStopWG.Done()

	// 서버 설정
	e := s.setupServer()
	e.Listener = ln

	// HTTP 서버 시작
	httpServerDone := make(chan struct{})
	go s.startHTTPServer(serviceStopCtx, e, httpServerDone)

	// Shutdown 대기
	s.waitForShutdown(serviceStopCtx, e, httpServerDone)
}

// setupServer Echo 서버 인스턴스를 생성하고 모든 설정을 완료합니다.
//
// 다음 순서로 서버를 구성합니다:
//  1. Authenticator 생성 (애플리케이션 인증 관리, App Key 해시 저장)
//  2. Handler 생성 (System 핸들러, v1 API 핸들러)
//  3. Echo 서버 생성 (미들웨어 체인, CORS 설정 포함)
//  4. 라우트 등록 (전역 라우트, v1 API 라우트)
func (s *Service) setupServer() *echo.Echo {
	// 1. Authenticator 생성
	authenticator := auth.NewAuthenticator(s.appConfig.NotifyAPI.Applications)

	// 2. Handler 생성
	var healthChecker contract.NotificationHealthChecker
	if hc, ok := s.notificationSender.(contract.NotificationHealthChecker); ok {
		healthChecker = hc
	}
	systemHandler := system.New(healthChecker, s.buildInfo) // healthChecker가 nil일 경우 NewHandler 내부에서 panic 발생
	v1Handler := v1handler.New(s.notificationSender)

	// 3. Echo 서버 생성 (미들웨어 체인 포함)
	e := NewEchoServer(ServerConfig{
		Debug:          s.appConfig.Debug,
		EnableHSTS:     s.appConfig.NotifyAPI.WS.TLSServer,
		AllowOrigins:   s.appConfig.NotifyAPI.CORS.AllowOrigins,
		TrustedProxies: s.appConfig.NotifyAPI.WS.TrustedProxies,
	})

	// 4. 라우트 등록
	RegisterRoutes(e, systemHandler)
	v1.RegisterRoutes(e, v1Handler, authenticator)

	if s.priceHistoryReader != nil {
		secureCookie := s.appConfig.NotifyAPI.WS.TLSServer
		if s.appConfig.NotifyAPI.WS.SecureCookie != nil {
			secureCookie = *s.appConfig.NotifyAPI.WS.SecureCookie
		}
		dashboardAuthenticator := auth.NewDashboardAuthenticator(s.appConfig.NotifyAPI.Dashboard)
		sessionManager := auth.NewSessionManager(s.appConfig.NotifyAPI.Dashboard, secureCookie)

		var watchListHandler *v1handler.WatchListHandler
		if s.watchListStore != nil {
			watchListHandler = v1handler.NewWatchListHandler(s.appConfig, s.watchListStore, s.productLookup, s.taskExecutor)
		}

		v1.RegisterDashboardRoutes(e, v1.DashboardRoutesConfig{
			DashboardAuthenticator: dashboardAuthenticator,
			SessionManager:         sessionManager,
			DashboardAuthHandler:   v1handler.NewDashboardAuthHandler(dashboardAuthenticator, sessionManager),
			PriceHistoryHandler:    v1handler.NewPriceHistoryHandler(s.priceHistoryReader),
			WatchListHandler:       watchListHandler,
		})

		web.RegisterRoutes(e)
	}

	return e
}

// startHTTPServer HTTP/HTTPS 서버를 시작합니다.
//
// 설정에 따라 TLS 활성화 여부를 결정하며, 서버가 종료되면 httpServerDone 채널을 닫아
// 대기 중인 고루틴에 신호를 보냅니다.
//
// 매개변수:
//   - serviceStopCtx: 서비스 종료 신호를 받기 위한 Context
//   - e: Echo 서버 인스턴스
//   - httpServerDone: HTTP 서버 종료가 완료되었음을 부모 루틴에 알리기 위한 신호 채널
//
// Note: 이 함수는 블로킹되며, 서버가 종료될 때까지 반환되지 않습니다.
func (s *Service) startHTTPServer(serviceStopCtx context.Context, e *echo.Echo, httpServerDone chan struct{}) {
	defer close(httpServerDone)

	port := s.appConfig.NotifyAPI.WS.ListenPort
	applog.WithComponentAndFields(component, applog.Fields{
		"port": port,
		"tls":  s.appConfig.NotifyAPI.WS.TLSServer,
	}).Debug("HTTP 서버 가동: 사전 바인딩된 리스너로 서빙을 시작합니다")

	// Start()에서 TCP/TLS 리스너가 이미 생성·검증되어 e.Listener에 주입된 상태입니다.
	var err error
	if s.appConfig.NotifyAPI.WS.TLSServer {
		e.TLSServer.Handler = e
		err = e.TLSServer.Serve(e.Listener)
	} else {
		err = e.Start(fmt.Sprintf(":%d", port))
	}

	s.handleServerError(serviceStopCtx, err)
}

// handleServerError HTTP 서버 시작 중 발생한 에러를 처리합니다.
//
// 에러 처리 방식:
//   - nil: 처리하지 않음 (정상 종료)
//   - http.ErrServerClosed: Info 레벨 로깅 (Graceful Shutdown)
//   - 그 외: Error 레벨 로깅 + 텔레그램 알림 전송 (예상치 못한 에러)
func (s *Service) handleServerError(serviceStopCtx context.Context, err error) {
	// nil: 정상 종료, 처리 불필요
	if err == nil {
		return
	}

	// http.ErrServerClosed: Graceful Shutdown 완료
	if errors.Is(err, http.ErrServerClosed) {
		applog.WithComponent(component).Info("HTTP 서버 정지: 서버가 닫혔습니다 (Server Closed)")
		return
	}

	// 예상치 못한 에러: 로깅 및 알림 전송
	message := "HTTP 서버 기동 실패: 치명적인 구성 오류가 발생하였습니다"
	applog.WithComponentAndFields(component, applog.Fields{
		"port":  s.appConfig.NotifyAPI.WS.ListenPort,
		"error": err,
	}).Error(message)

	s.notificationSender.Notify(serviceStopCtx, contract.NewErrorNotification(fmt.Sprintf("%s\r\n\r\n%s", message, err)))
}

// waitForShutdown 종료 신호를 대기하고 Graceful Shutdown을 수행합니다.
//
// 종료 처리 순서:
//  1. 종료 신호 대기 (정상 종료 또는 서버 조기 종료)
//  2. Echo 서버 Shutdown 호출 (5초 타임아웃)
//  3. HTTP 서버 완전 종료 대기
//  4. 서비스 상태 정리 (running 플래그 초기화)
//
// 매개변수:
//   - serviceStopCtx: 서비스 종료 신호를 받기 위한 Context
//   - e: Echo 서버 인스턴스
//   - httpServerDone: HTTP 서버 종료가 완료되었음을 부모 루틴에 알리기 위한 신호 채널
//
// Note: 이 함수는 서비스가 완전히 종료될 때까지 블로킹됩니다.
func (s *Service) waitForShutdown(serviceStopCtx context.Context, e *echo.Echo, httpServerDone chan struct{}) {
	select {
	case <-serviceStopCtx.Done():
		// 정상적인 종료 신호 수신
		applog.WithComponent(component).Info("종료 절차 진입: API 서비스 중지 시그널을 수신했습니다")

	case <-httpServerDone:
		// HTTP 서버가 예기치 않게 종료됨 (포트 바인딩 실패, 패닉 등)
		// 이미 종료되었으므로 Shutdown 호출 없이 상태만 정리
		applog.WithComponent(component).Error("비정상 종료: API 서비스가 예기치 않게 중단되었습니다")

		s.cleanup()

		return
	}

	// Graceful Shutdown 시작 (5초 타임아웃)
	ctx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()

	if err := e.Shutdown(ctx); err != nil {
		applog.WithComponentAndFields(component, applog.Fields{
			"error": err,
		}).Error("종료 처리 실패: HTTP 서버 Shutdown 중 오류가 발생했습니다")
	}

	<-httpServerDone

	s.cleanup()
}

// cleanup 서비스 종료 후 상태를 정리합니다.
func (s *Service) cleanup() {
	s.runningMu.Lock()
	s.running = false
	// 주의: notificationSender는 의도적으로 nil로 설정하지 않음
	// - 종료 중에도 다른 고루틴(Health Check 등)이 접근 가능
	// - nil 설정 시 동시 접근으로 인한 panic 위험
	// - 메모리는 GC가 Service 객체 해제 시 자동 정리
	s.runningMu.Unlock()

	applog.WithComponent(component).Info("API 서비스 종료 완료: 모든 리소스가 정리되었습니다")
}
