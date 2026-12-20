package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/darkkaiser/notify-server/internal/config"
	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSessionManager_IssueAndVerifyCookie(t *testing.T) {
	cfg := config.DashboardConfig{
		Username: "admin",
		Password: "super-secret-password",
	}

	sm := NewSessionManager(cfg, false)
	fixedNow := time.Date(2026, 5, 1, 12, 0, 0, 0, time.UTC)
	sm.nowFunc = func() time.Time { return fixedNow }

	e := echo.New()

	// 쿠키 발급
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	rec := httptest.NewRecorder()
	c := e.NewContext(req, rec)

	require.NoError(t, sm.IssueCookie(c, "admin"))

	cookies := rec.Result().Cookies()
	require.Len(t, cookies, 1)
	sessionCookie := cookies[0]
	assert.Equal(t, DashboardSessionCookieName, sessionCookie.Name)
	assert.True(t, sessionCookie.HttpOnly)
	assert.Equal(t, http.SameSiteStrictMode, sessionCookie.SameSite)

	// 정상 검증
	req2 := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req2.AddCookie(sessionCookie)
	c2 := e.NewContext(req2, httptest.NewRecorder())

	username, err := sm.VerifyCookie(c2)
	require.NoError(t, err)
	assert.Equal(t, "admin", username)

	// 위변조된 토큰 거부
	tampered := &http.Cookie{
		Name:  DashboardSessionCookieName,
		Value: sessionCookie.Value + "x",
	}
	req3 := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req3.AddCookie(tampered)
	c3 := e.NewContext(req3, httptest.NewRecorder())

	_, err = sm.VerifyCookie(c3)
	assert.ErrorIs(t, err, ErrUnauthorizedSession)

	// 만료된 토큰 거부
	sm.nowFunc = func() time.Time { return fixedNow.Add(defaultSessionTTL + time.Second) }
	_, err = sm.VerifyCookie(c2)
	assert.ErrorIs(t, err, ErrUnauthorizedSession)

	// 로그아웃 폐기된 토큰 거부
	sm.nowFunc = func() time.Time { return fixedNow }
	sm.RevokeCookie(c2)
	_, err = sm.VerifyCookie(c2)
	assert.ErrorIs(t, err, ErrUnauthorizedSession)
}

func TestSessionManager_SecretChangesWhenPasswordRotates(t *testing.T) {
	sm1 := NewSessionManager(config.DashboardConfig{
		Username: "admin",
		Password: "old-password",
	}, false)
	sm2 := NewSessionManager(config.DashboardConfig{
		Username: "admin",
		Password: "new-password",
	}, false)

	token, err := sm1.CreateToken("admin")
	require.NoError(t, err)

	_, err = sm2.VerifyToken(token)
	assert.ErrorIs(t, err, ErrUnauthorizedSession)
}
