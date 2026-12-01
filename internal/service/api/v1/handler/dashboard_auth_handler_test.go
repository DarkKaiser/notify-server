package handler

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/darkkaiser/notify-server/internal/config"
	"github.com/darkkaiser/notify-server/internal/service/api/auth"
	"github.com/darkkaiser/notify-server/internal/service/api/model/response"
	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// =============================================================================
// Shared Assertion Helpers for Dashboard Handler Unit Tests
// =============================================================================

// assertHTTPError 핸들러가 반환한 *echo.HTTPError의 상태 코드와 메시지 포함 여부를 검증합니다.
func assertHTTPError(t *testing.T, err error, expectedStatus int, expectedMsgSubstr string) {
	t.Helper()

	require.Error(t, err)

	var httpErr *echo.HTTPError
	require.ErrorAs(t, err, &httpErr)
	assert.Equal(t, expectedStatus, httpErr.Code)

	if expectedMsgSubstr != "" {
		if errResp, ok := httpErr.Message.(response.ErrorResponse); ok {
			assert.Contains(t, errResp.Message, expectedMsgSubstr)
		} else {
			assert.Contains(t, fmt.Sprint(httpErr.Message), expectedMsgSubstr)
		}
	}
}

func newJSONContext(t *testing.T, method, target string, body any) (*httptest.ResponseRecorder, echo.Context) {
	t.Helper()

	var bodyReader io.Reader
	if body != nil {
		if raw, ok := body.(string); ok {
			bodyReader = strings.NewReader(raw)
		} else {
			b, err := json.Marshal(body)
			require.NoError(t, err)
			bodyReader = bytes.NewReader(b)
		}
	}

	e := echo.New()
	req := httptest.NewRequest(method, target, bodyReader)
	if body != nil {
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	}
	rec := httptest.NewRecorder()
	return rec, e.NewContext(req, rec)
}

// =============================================================================
// NewDashboardAuthHandler Tests
// =============================================================================

func TestNewDashboardAuthHandler(t *testing.T) {
	t.Parallel()

	cfg := config.DashboardConfig{
		Username: "admin",
		Password: "secret-password",
	}
	dashboardAuth := auth.NewDashboardAuthenticator(cfg)
	sessionManager := auth.NewSessionManager(cfg, false)

	tests := []struct {
		name           string
		dashboardAuth  *auth.DashboardAuthenticator
		sessionManager *auth.SessionManager
		expectPanic    string
	}{
		{
			name:           "성공: 올바른 의존성으로 핸들러 생성",
			dashboardAuth:  dashboardAuth,
			sessionManager: sessionManager,
		},
		{
			name:           "실패: DashboardAuthenticator가 nil인 경우 Panic",
			dashboardAuth:  nil,
			sessionManager: sessionManager,
			expectPanic:    "DashboardAuthenticator는 필수입니다",
		},
		{
			name:           "실패: SessionManager가 nil인 경우 Panic",
			dashboardAuth:  dashboardAuth,
			sessionManager: nil,
			expectPanic:    "SessionManager는 필수입니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			if tt.expectPanic != "" {
				assert.PanicsWithValue(t, tt.expectPanic, func() {
					NewDashboardAuthHandler(tt.dashboardAuth, tt.sessionManager)
				})
				return
			}

			h := NewDashboardAuthHandler(tt.dashboardAuth, tt.sessionManager)
			require.NotNil(t, h)
			assert.Equal(t, tt.dashboardAuth, h.dashboardAuth)
			assert.Equal(t, tt.sessionManager, h.sessionManager)
		})
	}
}

// =============================================================================
// LoginHandler Tests
// =============================================================================

func TestDashboardAuthHandler_LoginHandler(t *testing.T) {
	t.Parallel()

	configuredCfg := config.DashboardConfig{
		Username: "admin",
		Password: "secret-password",
	}

	tests := []struct {
		name           string
		authCfg        config.DashboardConfig
		secureCookie   bool
		reqBody        any
		expectedStatus int
		expectedErr    error
		expectedErrMsg string
		verifySuccess  func(t *testing.T, rec *httptest.ResponseRecorder)
	}{
		{
			name:         "성공: 정상 로그인 및 HttpOnly 세션 쿠키 발급",
			authCfg:      configuredCfg,
			secureCookie: false,
			reqBody: LoginRequest{
				Username: "admin",
				Password: "secret-password",
			},
			expectedStatus: http.StatusOK,
			verifySuccess: func(t *testing.T, rec *httptest.ResponseRecorder) {
				var resp struct {
					ResultCode int              `json:"result_code"`
					Message    string           `json:"message"`
					Data       AuthUserResponse `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				assert.Equal(t, "성공", resp.Message)
				assert.Equal(t, "admin", resp.Data.Username)

				cookies := rec.Result().Cookies()
				require.Len(t, cookies, 1)
				assert.Equal(t, auth.DashboardSessionCookieName, cookies[0].Name)
				assert.NotEmpty(t, cookies[0].Value)
				assert.True(t, cookies[0].HttpOnly)
				assert.False(t, cookies[0].Secure)
			},
		},
		{
			name:         "성공: 아이디 앞뒤 공백 트리밍 및 TLS 환경 Secure 쿠키 발급",
			authCfg:      configuredCfg,
			secureCookie: true,
			reqBody: LoginRequest{
				Username: "  admin  ",
				Password: "secret-password",
			},
			expectedStatus: http.StatusOK,
			verifySuccess: func(t *testing.T, rec *httptest.ResponseRecorder) {
				assert.Contains(t, rec.Body.String(), `"username":"admin"`)
				cookies := rec.Result().Cookies()
				require.Len(t, cookies, 1)
				assert.True(t, cookies[0].Secure)
			},
		},
		{
			name:           "실패: 잘못된 JSON 형식 (400)",
			authCfg:        configuredCfg,
			reqBody:        `{invalid-json`,
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "요청 본문 형식이 올바르지 않습니다",
		},
		{
			name:    "실패: 아이디 누락/공백 (400)",
			authCfg: configuredCfg,
			reqBody: LoginRequest{
				Username: "   ",
				Password: "secret-password",
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "아이디는 필수 항목입니다",
		},
		{
			name:    "실패: 비밀번호 누락 (400)",
			authCfg: configuredCfg,
			reqBody: LoginRequest{
				Username: "admin",
				Password: "",
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "비밀번호는 필수 항목입니다",
		},
		{
			name:    "실패: 비밀번호 불일치 (401)",
			authCfg: configuredCfg,
			reqBody: LoginRequest{
				Username: "admin",
				Password: "wrong-password",
			},
			expectedStatus: http.StatusUnauthorized,
			expectedErr:    auth.ErrInvalidDashboardCredentials,
		},
		{
			name:    "실패: 대시보드 계정 미설정 (503)",
			authCfg: config.DashboardConfig{},
			reqBody: LoginRequest{
				Username: "admin",
				Password: "secret-password",
			},
			expectedStatus: http.StatusServiceUnavailable,
			expectedErr:    auth.ErrDashboardNotConfigured,
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			h := NewDashboardAuthHandler(
				auth.NewDashboardAuthenticator(tt.authCfg),
				auth.NewSessionManager(tt.authCfg, tt.secureCookie),
			)

			rec, c := newJSONContext(t, http.MethodPost, "/api/v1/auth/login", tt.reqBody)
			err := h.LoginHandler(c)

			if tt.expectedStatus == http.StatusOK {
				require.NoError(t, err)
				assert.Equal(t, http.StatusOK, rec.Code)
				if tt.verifySuccess != nil {
					tt.verifySuccess(t, rec)
				}
				return
			}

			if tt.expectedErr != nil {
				assert.ErrorIs(t, err, tt.expectedErr)
			}
			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}

// =============================================================================
// LogoutHandler & MeHandler Tests
// =============================================================================

func TestDashboardAuthHandler_LogoutHandler(t *testing.T) {
	t.Parallel()

	cfg := config.DashboardConfig{
		Username: "admin",
		Password: "secret-password",
	}
	h := NewDashboardAuthHandler(
		auth.NewDashboardAuthenticator(cfg),
		auth.NewSessionManager(cfg, false),
	)

	rec, c := newJSONContext(t, http.MethodPost, "/api/v1/auth/logout", nil)
	err := h.LogoutHandler(c)

	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, rec.Code)

	var resp response.SuccessResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	assert.Equal(t, 0, resp.ResultCode)
	assert.Equal(t, "성공", resp.Message)

	cookies := rec.Result().Cookies()
	require.Len(t, cookies, 1)
	assert.Equal(t, auth.DashboardSessionCookieName, cookies[0].Name)
	assert.Less(t, cookies[0].MaxAge, 0)
}

func TestDashboardAuthHandler_MeHandler(t *testing.T) {
	t.Parallel()

	cfg := config.DashboardConfig{
		Username: "admin",
		Password: "secret-password",
	}
	h := NewDashboardAuthHandler(
		auth.NewDashboardAuthenticator(cfg),
		auth.NewSessionManager(cfg, false),
	)

	t.Run("성공: 인증된 대시보드 사용자 아이디 반환", func(t *testing.T) {
		t.Parallel()

		rec, c := newJSONContext(t, http.MethodGet, "/api/v1/auth/me", nil)
		auth.SetDashboardUser(c, "admin")

		err := h.MeHandler(c)
		require.NoError(t, err)
		assert.Equal(t, http.StatusOK, rec.Code)

		var resp struct {
			ResultCode int              `json:"result_code"`
			Message    string           `json:"message"`
			Data       AuthUserResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		assert.Equal(t, 0, resp.ResultCode)
		assert.Equal(t, "admin", resp.Data.Username)
	})

	t.Run("패닉: Context에 대시보드 사용자 정보 누락", func(t *testing.T) {
		t.Parallel()

		_, c := newJSONContext(t, http.MethodGet, "/api/v1/auth/me", nil)

		assert.Panics(t, func() {
			_ = h.MeHandler(c)
		}, "Context에 대시보드 사용자 정보가 없으면 패닉이 발생해야 합니다")
	})
}
