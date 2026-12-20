// Package v1 Notify API의 v1 버전 라우트를 정의하고 설정합니다.
//
// 이 패키지는 /api/v1 경로 하위의 모든 엔드포인트를 관리하며,
// 외부 애플리케이션용 알림 전송 API(app_key 인증)와
// 내장 웹 대시보드용 인증·가격 이력 조회·감시 대상 관리 API(세션 쿠키 인증)를 제공합니다.
package v1

import (
	"github.com/darkkaiser/notify-server/internal/service/api/auth"
	"github.com/darkkaiser/notify-server/internal/service/api/middleware"
	"github.com/darkkaiser/notify-server/internal/service/api/v1/handler"
	"github.com/labstack/echo/v4"
)

// RegisterRoutes Echo 인스턴스에 v1 API 라우트를 설정합니다.
//
// 이 함수는 /api/v1 그룹을 생성하고, 인증 미들웨어를 적용한 후
// 알림 전송 엔드포인트를 등록합니다.
//
// Parameters:
//   - e: Echo 서버 인스턴스
//   - h: 알림 요청을 처리하는 핸들러
//   - authenticator: 애플리케이션 인증을 담당하는 인증자
//
// 등록되는 엔드포인트:
//   - POST /api/v1/notifications  - 알림 메시지 전송 (권장)
//   - POST /api/v1/notice/message - 알림 메시지 전송 (레거시, deprecated)
//
// 미들웨어 적용:
//   - 모든 엔드포인트: RequireAuthentication (인증), ValidateContentType (JSON 검증)
//   - 레거시 엔드포인트: DeprecatedEndpoint (경고 헤더 추가)
//
// 레거시 엔드포인트 응답 헤더:
//   - Warning: 299 - "더 이상 사용되지 않는 API..."
//   - X-API-Deprecated: true
//   - X-API-Deprecated-Replacement: /api/v1/notifications
func RegisterRoutes(e *echo.Echo, h *handler.Handler, authenticator *auth.Authenticator) {
	if e == nil {
		panic("Echo 인스턴스는 필수입니다")
	}
	if h == nil {
		panic("Handler는 필수입니다")
	}
	if authenticator == nil {
		panic("Authenticator는 필수입니다")
	}

	// 1. API v1 그룹 생성 (/api/v1 prefix)
	v1Group := e.Group("/api/v1")

	// 2. 인증 미들웨어 생성 (app_key 검증)
	authMiddleware := middleware.RequireAuthentication(authenticator)

	// 3. 권장 엔드포인트 등록 (인증 미들웨어 적용 + Content-Type 검증)
	v1Group.POST("/notifications", h.PublishNotificationHandler,
		authMiddleware,
		middleware.ValidateContentType(echo.MIMEApplicationJSON),
	)

	// 4. 레거시 엔드포인트 등록 (인증 + deprecated 경고 미들웨어 적용 + Content-Type 검증)
	v1Group.POST("/notice/message", h.PublishNotificationHandler,
		authMiddleware,
		middleware.DeprecatedEndpoint("/api/v1/notifications"),
		middleware.ValidateContentType(echo.MIMEApplicationJSON),
	)
}

// DashboardRoutesConfig 웹 대시보드용 v1 API 라우트 등록에 필요한 의존성입니다.
type DashboardRoutesConfig struct {
	DashboardAuthenticator *auth.DashboardAuthenticator
	SessionManager         *auth.SessionManager
	DashboardAuthHandler   *handler.DashboardAuthHandler
	PriceHistoryHandler    *handler.PriceHistoryHandler
	WatchListHandler       *handler.WatchListHandler // 선택: nil이면 감시 대상 관리 라우트를 등록하지 않습니다.
}

// RegisterDashboardRoutes Echo 인스턴스에 웹 대시보드용 v1 API 라우트를 등록합니다.
//
// 이 함수는 /api/v1 그룹과 대시보드 세션 인증 미들웨어(RequireDashboardAuthentication)를
// 한 번만 생성하여 아래 하위 도메인 라우트에 공통 적용합니다:
//   - 대시보드 인증: /api/v1/auth/* (로그인, 로그아웃, 세션 확인)
//   - 가격 이력 조회: /api/v1/price-history/* (상품 목록, 상세 이력)
//   - 감시 대상 관리: /api/v1/watch-list/* (WatchListHandler가 주입된 경우에만 등록)
func RegisterDashboardRoutes(e *echo.Echo, cfg DashboardRoutesConfig) {
	if e == nil {
		panic("Echo 인스턴스는 필수입니다")
	}
	if cfg.DashboardAuthenticator == nil {
		panic("DashboardAuthenticator는 필수입니다")
	}
	if cfg.SessionManager == nil {
		panic("SessionManager는 필수입니다")
	}
	if cfg.DashboardAuthHandler == nil {
		panic("DashboardAuthHandler는 필수입니다")
	}
	if cfg.PriceHistoryHandler == nil {
		panic("PriceHistoryHandler는 필수입니다")
	}

	v1Group := e.Group("/api/v1")
	dashboardAuthMiddleware := middleware.RequireDashboardAuthentication(
		cfg.DashboardAuthenticator,
		cfg.SessionManager,
	)

	registerDashboardAuthRoutes(v1Group, cfg.DashboardAuthHandler, dashboardAuthMiddleware)
	registerPriceHistoryRoutes(v1Group, cfg.PriceHistoryHandler, dashboardAuthMiddleware)

	if cfg.WatchListHandler != nil {
		registerWatchListRoutes(v1Group, cfg.WatchListHandler, dashboardAuthMiddleware)
	}
}

func registerDashboardAuthRoutes(v1Group *echo.Group, authHandler *handler.DashboardAuthHandler, authMiddleware echo.MiddlewareFunc) {
	authGroup := v1Group.Group("/auth")
	authGroup.POST("/login", authHandler.LoginHandler, middleware.RateLimitPerMinute(10, 10), middleware.ValidateContentType(echo.MIMEApplicationJSON))
	authGroup.POST("/logout", authHandler.LogoutHandler)
	authGroup.GET("/me", authHandler.MeHandler, authMiddleware)
}

func registerPriceHistoryRoutes(v1Group *echo.Group, priceHistoryHandler *handler.PriceHistoryHandler, authMiddleware echo.MiddlewareFunc) {
	priceGroup := v1Group.Group("/price-history", authMiddleware)
	priceGroup.GET("/:task_id/products", priceHistoryHandler.ListProductsHandler)
	priceGroup.GET("/:task_id/products/:product_id", priceHistoryHandler.GetProductHistoryHandler)
}

func registerWatchListRoutes(v1Group *echo.Group, watchListHandler *handler.WatchListHandler, authMiddleware echo.MiddlewareFunc) {
	watchGroup := v1Group.Group("/watch-list", authMiddleware)
	watchGroup.POST("/:task_id/lookup", watchListHandler.LookupProductHandler, middleware.ValidateContentType(echo.MIMEApplicationJSON))
	watchGroup.POST("/:task_id/products", watchListHandler.AddProductHandler, middleware.ValidateContentType(echo.MIMEApplicationJSON))
	watchGroup.POST("/:task_id/products/:product_id/refresh", watchListHandler.RefreshProductHandler)
	watchGroup.PATCH("/:task_id/products/:product_id", watchListHandler.ToggleProductHandler, middleware.ValidateContentType(echo.MIMEApplicationJSON))
	watchGroup.PATCH("/:task_id/products/:product_id/preferences", watchListHandler.UpdateProductPreferencesHandler, middleware.ValidateContentType(echo.MIMEApplicationJSON))
	watchGroup.DELETE("/:task_id/products/:product_id", watchListHandler.RemoveProductHandler)
	watchGroup.POST("/:task_id/run", watchListHandler.RunCollectionHandler)
	watchGroup.GET("/:task_id/status", watchListHandler.GetCollectionStatusHandler)
}
