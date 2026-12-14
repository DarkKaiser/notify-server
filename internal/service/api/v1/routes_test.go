package v1

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/darkkaiser/notify-server/internal/config"
	apiauth "github.com/darkkaiser/notify-server/internal/service/api/auth"
	"github.com/darkkaiser/notify-server/internal/service/api/httputil"
	"github.com/darkkaiser/notify-server/internal/service/api/v1/handler"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/darkkaiser/notify-server/internal/service/notification/mocks"
	"github.com/darkkaiser/notify-server/internal/storage/sqlite"
	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// =============================================================================
// Unit Tests: Router Wiring & Configuration
// =============================================================================

// TestRegisterRoutes_Wiring은 라우터가 올바르게 설정되었는지 검증합니다.
//
// 검증 범위:
//   - 엔드포인트 등록 여부 (POST /api/v1/notifications 등)
//   - 미들웨어 체인 동작 (인증, Content-Type, Deprecated)
//   - 핸들러 연결 여부 (Mock 호출 확인)
//   - 미지원 메서드 및 경로 처리 (405, 404)
func TestRegisterRoutes_Wiring(t *testing.T) {
	// Setup Dependencies
	e := echo.New()

	// Test Config & Authenticator (Self-contained)
	appConfig := &config.AppConfig{
		NotifyAPI: config.NotifyAPIConfig{
			Applications: []config.ApplicationConfig{
				{ID: "test-app", Title: "Test App", DefaultNotifierID: "test-notifier", AppKey: "valid-key"},
			},
		},
	}
	auth := apiauth.NewAuthenticator(appConfig.NotifyAPI.Applications)
	mockSender := mocks.NewMockNotificationSender(t)
	h := handler.New(mockSender)

	// Register
	RegisterRoutes(e, h, auth)

	tests := []struct {
		name           string
		method         string
		path           string
		headers        map[string]string
		body           string
		setupMock      func(*mocks.MockNotificationSender)
		expectedStatus int
		verify         func(*testing.T, *httptest.ResponseRecorder, *mocks.MockNotificationSender)
	}{
		// ---------------------------------------------------------------------
		// 1. 성공 케이스 (Wiring Success)
		// ---------------------------------------------------------------------
		{
			name:   "Success: Main Endpoint",
			method: http.MethodPost,
			path:   "/api/v1/notifications",
			headers: map[string]string{
				echo.HeaderContentType: echo.MIMEApplicationJSON,
				"X-App-Key":            "valid-key",
			},
			body:           `{"application_id":"test-app", "message":"hello"}`,
			expectedStatus: http.StatusOK,
			setupMock: func(m *mocks.MockNotificationSender) {
				m.On("Notify", mock.Anything, mock.MatchedBy(func(n contract.Notification) bool {
					return n.NotifierID == "test-notifier" && n.Title == "Test App" && n.Message == "hello"
				})).Return(nil)
			},
			verify: func(t *testing.T, rec *httptest.ResponseRecorder, m *mocks.MockNotificationSender) {
				m.AssertCalled(t, "Notify", mock.Anything, mock.MatchedBy(func(n contract.Notification) bool {
					return n.NotifierID == "test-notifier" && n.Title == "Test App" && n.Message == "hello"
				}))
			},
		},
		{
			name:   "Success: Legacy Endpoint (Deprecated Headers)",
			method: http.MethodPost,
			path:   "/api/v1/notice/message",
			headers: map[string]string{
				echo.HeaderContentType: echo.MIMEApplicationJSON,
				"X-App-Key":            "valid-key",
			},
			body:           `{"application_id":"test-app", "message":"legacy"}`,
			expectedStatus: http.StatusOK,
			setupMock: func(m *mocks.MockNotificationSender) {
				m.On("Notify", mock.Anything, mock.MatchedBy(func(n contract.Notification) bool {
					return n.NotifierID == "test-notifier" && n.Title == "Test App" && n.Message == "legacy"
				})).Return(nil)
			},
			verify: func(t *testing.T, rec *httptest.ResponseRecorder, m *mocks.MockNotificationSender) {
				m.AssertCalled(t, "Notify", mock.Anything, mock.MatchedBy(func(n contract.Notification) bool {
					return n.NotifierID == "test-notifier" && n.Title == "Test App" && n.Message == "legacy"
				}))
				// Check Headers
				assert.Contains(t, rec.Header().Get("Warning"), "299", "Warning 헤더 299 코드 포함")
				assert.Equal(t, "true", rec.Header().Get("X-API-Deprecated"))
				assert.Equal(t, "/api/v1/notifications", rec.Header().Get("X-API-Deprecated-Replacement"))
			},
		},

		// ---------------------------------------------------------------------
		// 2. 미들웨어 동작 검증 (Middleware Wiring)
		// ---------------------------------------------------------------------
		{
			name:   "Failure: Missing Auth (Authentication Middleware)",
			method: http.MethodPost,
			path:   "/api/v1/notifications",
			headers: map[string]string{
				echo.HeaderContentType: echo.MIMEApplicationJSON,
			},
			body:           `{"application_id":"test-app", "message":"no-auth"}`,
			expectedStatus: http.StatusBadRequest, // AppKey 누락 -> 400
			verify: func(t *testing.T, rec *httptest.ResponseRecorder, m *mocks.MockNotificationSender) {
				m.AssertNotCalled(t, "Notify", mock.Anything, mock.Anything)
			},
		},
		{
			name:   "Failure: Invalid Content-Type (Binding/Middleware)",
			method: http.MethodPost,
			path:   "/api/v1/notifications",
			headers: map[string]string{
				echo.HeaderContentType: echo.MIMETextPlain, // Invalid
				"X-App-Key":            "valid-key",
			},
			body:           `raw-text`,
			expectedStatus: http.StatusBadRequest, // 400 (Middleware might skip if CL=0, then Handler Bind fails)
			verify: func(t *testing.T, rec *httptest.ResponseRecorder, m *mocks.MockNotificationSender) {
				m.AssertNotCalled(t, "Notify", mock.Anything, mock.Anything)
				// 415(Middleware) or 400(Bind) are both acceptable rejections
				if rec.Code == http.StatusUnsupportedMediaType {
					assert.Contains(t, rec.Body.String(), "Content-Type")
				} else {
					assert.Contains(t, rec.Body.String(), "JSON") // Bind Failure
				}
			},
		},
		{
			name:   "Failure: Legacy Endpoint Missing Auth",
			method: http.MethodPost,
			path:   "/api/v1/notice/message",
			headers: map[string]string{
				echo.HeaderContentType: echo.MIMEApplicationJSON,
			},
			body:           `{"application_id":"test-app", "message":"no-auth-legacy"}`,
			expectedStatus: http.StatusBadRequest,
			verify: func(t *testing.T, rec *httptest.ResponseRecorder, m *mocks.MockNotificationSender) {
				m.AssertNotCalled(t, "Notify", mock.Anything, mock.Anything)
			},
		},
		{
			name:   "Failure: Legacy Endpoint Invalid Content-Type",
			method: http.MethodPost,
			path:   "/api/v1/notice/message",
			headers: map[string]string{
				echo.HeaderContentType: echo.MIMETextPlain,
				"X-App-Key":            "valid-key",
			},
			body:           `raw-legacy`,
			expectedStatus: http.StatusBadRequest,
			verify: func(t *testing.T, rec *httptest.ResponseRecorder, m *mocks.MockNotificationSender) {
				m.AssertNotCalled(t, "Notify", mock.Anything, mock.Anything)
			},
		},

		// ---------------------------------------------------------------------
		// 3. 라우팅 검증 (Routing)
		// ---------------------------------------------------------------------
		{
			name:           "Failure: Method Not Allowed",
			method:         http.MethodGet,
			path:           "/api/v1/notifications",
			headers:        nil,
			body:           "",
			expectedStatus: http.StatusMethodNotAllowed,
			verify:         nil,
		},
		{
			name:           "Failure: Not Found",
			method:         http.MethodPost,
			path:           "/api/v1/unknown",
			headers:        nil,
			body:           "",
			expectedStatus: http.StatusNotFound,
			verify:         nil,
		},
	}

	for _, tt := range tests {
		tt := tt // Capture Loop Variable
		t.Run(tt.name, func(t *testing.T) {
			// Reset Mock State
			mockSender.Calls = nil
			mockSender.ExpectedCalls = nil

			// Defer Assertion
			defer mockSender.AssertExpectations(t)

			if tt.setupMock != nil {
				tt.setupMock(mockSender)
			}

			bodyBytes := []byte(tt.body)
			req := httptest.NewRequest(tt.method, tt.path, bytes.NewReader(bodyBytes))
			req.ContentLength = int64(len(bodyBytes))
			req.Header.Set("Content-Length", fmt.Sprintf("%d", len(bodyBytes)))
			for k, v := range tt.headers {
				req.Header.Set(k, v)
			}
			rec := httptest.NewRecorder()

			// Execute
			e.ServeHTTP(rec, req)

			// Verify Status
			assert.Equal(t, tt.expectedStatus, rec.Code, "Expected Status: %d, Got: %d, Body: %s", tt.expectedStatus, rec.Code, rec.Body.String())

			// Custom Verify
			if tt.verify != nil {
				tt.verify(t, rec, mockSender)
			}
		})
	}
}

// TestRegisterRoutes_Validation은 필수 의존성이 주입되지 않았을 때의 패닉 상황을 검증합니다.
func TestRegisterRoutes_Validation(t *testing.T) {
	e := echo.New()
	mockSender := mocks.NewMockNotificationSender(t)
	h := handler.New(mockSender)
	auth := apiauth.NewAuthenticator([]config.ApplicationConfig{})

	tests := []struct {
		name          string
		echo          *echo.Echo
		handler       *handler.Handler
		authenticator *apiauth.Authenticator
		expectPanic   string
	}{
		{
			name:          "Echo 누락",
			echo:          nil,
			handler:       h,
			authenticator: auth,
			expectPanic:   "Echo 인스턴스는 필수입니다",
		},
		{
			name:          "Handler 누락",
			echo:          e,
			handler:       nil,
			authenticator: auth,
			expectPanic:   "Handler는 필수입니다",
		},
		{
			name:          "Authenticator 누락",
			echo:          e,
			handler:       h,
			authenticator: nil,
			expectPanic:   "Authenticator는 필수입니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			assert.PanicsWithValue(t, tt.expectPanic, func() {
				RegisterRoutes(tt.echo, tt.handler, tt.authenticator)
			})
		})
	}
}

// =============================================================================
// Dashboard Routes Tests: Validation, Auth, Price History & Watch List
// =============================================================================

type stubTaskExecutor struct {
	submitted []*contract.TaskSubmitRequest
}

func (s *stubTaskExecutor) Submit(_ context.Context, req *contract.TaskSubmitRequest) error {
	s.submitted = append(s.submitted, req)
	return nil
}

func (s *stubTaskExecutor) Cancel(_ contract.TaskInstanceID) error {
	return nil
}

// TestRegisterDashboardRoutes_Validation은 대시보드 라우트 등록 시 필수 의존성 누락 패닉과
// 선택 의존성(WatchListHandler) 생략 허용 여부를 검증합니다.
func TestRegisterDashboardRoutes_Validation(t *testing.T) {
	store, err := sqlite.NewStore(filepath.Join(t.TempDir(), "validation.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = store.Close() })

	dashboardCfg := config.DashboardConfig{
		Username: "admin",
		Password: "secret-password",
	}
	dashboardAuth := apiauth.NewDashboardAuthenticator(dashboardCfg)
	sessionManager := apiauth.NewSessionManager(dashboardCfg, false)
	dashboardAuthHandler := handler.NewDashboardAuthHandler(dashboardAuth, sessionManager)
	priceHandler := handler.NewPriceHistoryHandler(store)

	validCfg := DashboardRoutesConfig{
		DashboardAuthenticator: dashboardAuth,
		SessionManager:         sessionManager,
		DashboardAuthHandler:   dashboardAuthHandler,
		PriceHistoryHandler:    priceHandler,
	}

	tests := []struct {
		name        string
		echo        *echo.Echo
		cfg         DashboardRoutesConfig
		expectPanic string
	}{
		{
			name:        "Echo 누락",
			echo:        nil,
			cfg:         validCfg,
			expectPanic: "Echo 인스턴스는 필수입니다",
		},
		{
			name: "DashboardAuthenticator 누락",
			echo: echo.New(),
			cfg: DashboardRoutesConfig{
				SessionManager:       sessionManager,
				DashboardAuthHandler: dashboardAuthHandler,
				PriceHistoryHandler:  priceHandler,
			},
			expectPanic: "DashboardAuthenticator는 필수입니다",
		},
		{
			name: "SessionManager 누락",
			echo: echo.New(),
			cfg: DashboardRoutesConfig{
				DashboardAuthenticator: dashboardAuth,
				DashboardAuthHandler:   dashboardAuthHandler,
				PriceHistoryHandler:    priceHandler,
			},
			expectPanic: "SessionManager는 필수입니다",
		},
		{
			name: "DashboardAuthHandler 누락",
			echo: echo.New(),
			cfg: DashboardRoutesConfig{
				DashboardAuthenticator: dashboardAuth,
				SessionManager:         sessionManager,
				PriceHistoryHandler:    priceHandler,
			},
			expectPanic: "DashboardAuthHandler는 필수입니다",
		},
		{
			name: "PriceHistoryHandler 누락",
			echo: echo.New(),
			cfg: DashboardRoutesConfig{
				DashboardAuthenticator: dashboardAuth,
				SessionManager:         sessionManager,
				DashboardAuthHandler:   dashboardAuthHandler,
			},
			expectPanic: "PriceHistoryHandler는 필수입니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			assert.PanicsWithValue(t, tt.expectPanic, func() {
				RegisterDashboardRoutes(tt.echo, tt.cfg)
			})
		})
	}

	t.Run("WatchListHandler 생략 허용", func(t *testing.T) {
		assert.NotPanics(t, func() {
			RegisterDashboardRoutes(echo.New(), validCfg)
		})
	})
}

func TestRegisterDashboardRoutes_AuthAndPriceHistory(t *testing.T) {
	store, err := sqlite.NewStore(filepath.Join(t.TempDir(), "test.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = store.Close() })

	now := time.Now().UTC()
	require.NoError(t, store.RecordBatch(context.Background(), contract.TaskID("KURLY"), []contract.ProductSnapshotInput{
		{
			ProductID:       "1001",
			Name:            "[KF365] 한돈 삼겹살 600g",
			URL:             "https://www.kurly.com/goods/1001",
			Price:           15900,
			DiscountedPrice: 12900,
			EffectivePrice:  12900,
			DiscountRate:    18,
		},
	}, now.Add(-24*time.Hour)))

	require.NoError(t, store.RecordBatch(context.Background(), contract.TaskID("KURLY"), []contract.ProductSnapshotInput{
		{
			ProductID:       "1001",
			Name:            "[KF365] 한돈 삼겹살 600g",
			URL:             "https://www.kurly.com/goods/1001",
			Price:           15900,
			DiscountedPrice: 11900,
			EffectivePrice:  11900,
			DiscountRate:    25,
		},
	}, now))

	dashboardCfg := config.DashboardConfig{
		Username: "admin",
		Password: "secret-password-1234",
	}

	e := echo.New()
	e.HTTPErrorHandler = httputil.ErrorHandler

	dashboardAuth := apiauth.NewDashboardAuthenticator(dashboardCfg)
	sessionManager := apiauth.NewSessionManager(dashboardCfg, false)
	dashboardAuthHandler := handler.NewDashboardAuthHandler(dashboardAuth, sessionManager)
	priceHandler := handler.NewPriceHistoryHandler(store)

	RegisterDashboardRoutes(e, DashboardRoutesConfig{
		DashboardAuthenticator: dashboardAuth,
		SessionManager:         sessionManager,
		DashboardAuthHandler:   dashboardAuthHandler,
		PriceHistoryHandler:    priceHandler,
	})

	// 1. 미인증 접근 차단 (401)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusUnauthorized, rec.Code)

	// 2. 기존 X-App-Key 헤더 방식은 제거되어 더 이상 허용되지 않음 (401)
	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products", nil)
	req.Header.Set("X-Application-Id", "admin")
	req.Header.Set("X-App-Key", "secret-password-1234")
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusUnauthorized, rec.Code)

	// 3. 잘못된 비밀번호 로그인 실패 (401)
	badBody, _ := json.Marshal(map[string]string{
		"username": "admin",
		"password": "wrong-password",
	})
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(badBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusUnauthorized, rec.Code)

	// 4. 정상 로그인 -> HttpOnly 세션 쿠키 획득
	goodBody, _ := json.Marshal(map[string]string{
		"username": "admin",
		"password": "secret-password-1234",
	})
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(goodBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	cookies := rec.Result().Cookies()
	require.Len(t, cookies, 1)
	sessionCookie := cookies[0]

	// 5. 쿠키로 /auth/me 조회
	req = httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"username":"admin"`)

	// 6. 쿠키로 상품 목록 조회
	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/kurly/products?status=on_sale&sort=discount_rate", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), "한돈 삼겹살")

	// 7. 쿠키로 상품 상세 이력 조회
	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products/1001?range=7d", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), "11900")
	assert.Contains(t, rec.Body.String(), "12900")

	// 8. 잘못된 range 파라미터 -> 400
	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products/1001?range=invalid", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusBadRequest, rec.Code)

	// 9. 없는 상품 -> 404
	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products/999999?range=30d", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusNotFound, rec.Code)

	// 10. 로그아웃 -> 쿠키 만료
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusOK, rec.Code)
	logoutCookies := rec.Result().Cookies()
	require.Len(t, logoutCookies, 1)
	assert.Less(t, logoutCookies[0].MaxAge, 0)
}

func TestRegisterDashboardRoutes_WatchListCRUDAndRun(t *testing.T) {
	store, err := sqlite.NewStore(filepath.Join(t.TempDir(), "watch.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = store.Close() })

	dashboardCfg := config.DashboardConfig{
		Username: "admin",
		Password: "secret-password",
	}
	appCfg := &config.AppConfig{
		Notifier: config.NotifierConfig{DefaultNotifierID: "my-tg"},
		Tasks: []config.TaskConfig{
			{
				ID: "KURLY",
				Commands: []config.CommandConfig{
					{ID: "WatchProductPrice", DefaultNotifierID: "kurly-tg"},
				},
			},
		},
	}

	stubExec := &stubTaskExecutor{}
	lookupFn := func(_ context.Context, _ contract.TaskID, rawInput string) (*contract.ProductPreview, error) {
		if rawInput == "9999" {
			return &contract.ProductPreview{
				ProductID:     "9999",
				Name:          "",
				IsUnavailable: true,
			}, nil
		}
		return &contract.ProductPreview{
			ProductID:       "1001472412",
			Name:            "[풀무원] 직화제육볶음 양념소스",
			URL:             "https://www.kurly.com/goods/1001472412",
			Price:           2780,
			DiscountedPrice: 1980,
			EffectivePrice:  1980,
			DiscountRate:    28,
		}, nil
	}

	e := echo.New()
	e.HTTPErrorHandler = httputil.ErrorHandler

	dashboardAuth := apiauth.NewDashboardAuthenticator(dashboardCfg)
	sessionManager := apiauth.NewSessionManager(dashboardCfg, false)
	dashboardAuthHandler := handler.NewDashboardAuthHandler(dashboardAuth, sessionManager)
	priceHandler := handler.NewPriceHistoryHandler(store)
	watchHandler := handler.NewWatchListHandler(appCfg, store, lookupFn, stubExec)

	RegisterDashboardRoutes(e, DashboardRoutesConfig{
		DashboardAuthenticator: dashboardAuth,
		SessionManager:         sessionManager,
		DashboardAuthHandler:   dashboardAuthHandler,
		PriceHistoryHandler:    priceHandler,
		WatchListHandler:       watchHandler,
	})

	// 로그인 쿠키 획득
	loginBody, _ := json.Marshal(map[string]string{"username": "admin", "password": "secret-password"})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(loginBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	sessionCookie := rec.Result().Cookies()[0]

	// 1. Lookup (즉시 검증 미리보기)
	body, _ := json.Marshal(map[string]string{"input": "https://www.kurly.com/goods/1001472412"})
	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/lookup", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), "직화제육볶음")
	assert.Contains(t, rec.Body.String(), `"already_in_watch":false`)

	// 2. 판매 중지 상품 등록 거부 (400)
	unavailBody, _ := json.Marshal(map[string]string{"input": "9999"})
	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/products", bytes.NewReader(unavailBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusBadRequest, rec.Code)

	// 3. 신규 상품 등록 (201)
	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/products", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusCreated, rec.Code)

	// 4. 중복 등록 차단 (409)
	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/products", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusConflict, rec.Code)

	// 5. 감시 중지 (PATCH enabled=false)
	toggleBody, _ := json.Marshal(map[string]bool{"enabled": false})
	req = httptest.NewRequest(http.MethodPatch, "/api/v1/watch-list/KURLY/products/1001472412", bytes.NewReader(toggleBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	// 6. 감시 목록에서 제거 (이력 보존: delete_history=false)
	req = httptest.NewRequest(http.MethodDelete, "/api/v1/watch-list/KURLY/products/1001472412?delete_history=false", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	// 이력은 여전히 조회 가능해야 함
	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products/1001472412?range=30d", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"in_watch_list":false`)

	// 7. 이력까지 완전 삭제 (delete_history=true)
	req = httptest.NewRequest(http.MethodDelete, "/api/v1/watch-list/KURLY/products/1001472412?delete_history=true", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	// 완전 삭제 후에는 404
	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products/1001472412?range=30d", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusNotFound, rec.Code)

	// 8. 즉시 수집 실행 (202 Accepted)
	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/run", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusAccepted, rec.Code)
	require.Len(t, stubExec.submitted, 1)
	assert.Equal(t, contract.TaskID("KURLY"), stubExec.submitted[0].TaskID)
	assert.Equal(t, contract.TaskCommandID("WatchProductPrice"), stubExec.submitted[0].CommandID)
	assert.Equal(t, contract.NotifierID("kurly-tg"), stubExec.submitted[0].NotifierID)
	assert.Equal(t, contract.TaskRunByScheduler, stubExec.submitted[0].RunBy)

	// 9. 수집 상태 조회 (GET /status)
	req = httptest.NewRequest(http.MethodGet, "/api/v1/watch-list/KURLY/status", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"status":"idle"`)

	// 10. 단건 실시간 확인 및 DB 반영 (POST /products/:product_id/refresh)
	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/products/1001472412/refresh", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusNotFound, rec.Code) // 위에서 7번 단계로 완전 삭제되었으므로 404

	// 다시 등록 후 단건 실시간 반영 성공 검증
	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/products", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusCreated, rec.Code)

	req = httptest.NewRequest(http.MethodPost, "/api/v1/watch-list/KURLY/products/1001472412/refresh", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"product_id":"1001472412"`)

	// 11. 상품별 목표 구매가 및 커스텀 태그 저장 (PATCH /products/:product_id/preferences)
	prefBody, _ := json.Marshal(map[string]any{
		"target_price": 1800,
		"tags":         []string{"소스", "자주구매"},
	})
	req = httptest.NewRequest(http.MethodPatch, "/api/v1/watch-list/KURLY/products/1001472412/preferences", bytes.NewReader(prefBody))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"target_price":1800`)
	assert.Contains(t, rec.Body.String(), `"자주구매"`)

	req = httptest.NewRequest(http.MethodGet, "/api/v1/price-history/KURLY/products?status=watched", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"target_price":1800`)
	assert.Contains(t, rec.Body.String(), `"소스"`)
}
