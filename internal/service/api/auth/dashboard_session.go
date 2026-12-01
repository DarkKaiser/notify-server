package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/darkkaiser/notify-server/internal/config"
	"github.com/labstack/echo/v4"
)

const (
	// defaultSessionTTL 세션 쿠키 기본 유효기간 (7일)입니다.
	defaultSessionTTL = 7 * 24 * time.Hour

	sessionKeyDomain = "notify-server:dashboard-session:v2"
)

type sessionPayload struct {
	Username  string `json:"username"`
	ExpiresAt int64  `json:"exp"`
}

// SessionManager HMAC-SHA256 서명 기반의 HttpOnly 세션 쿠키를 발급·검증합니다.
type SessionManager struct {
	secretKey    []byte
	secureCookie bool
	ttl          time.Duration
	nowFunc      func() time.Time
}

// NewSessionManager 대시보드 계정 설정으로부터 서명 키를 파생해 SessionManager를 생성합니다.
//
// 대시보드 아이디 또는 비밀번호가 변경되면 기존 세션 쿠키가 자동으로 무효화되며,
// 설정이 유지되는 동안에는 서버 재시작 후에도 로그인 상태가 보존됩니다.
func NewSessionManager(cfg config.DashboardConfig, secureCookie bool) *SessionManager {
	return &SessionManager{
		secretKey:    deriveSessionSecret(cfg),
		secureCookie: secureCookie,
		ttl:          defaultSessionTTL,
		nowFunc:      time.Now,
	}
}

func deriveSessionSecret(cfg config.DashboardConfig) []byte {
	username := strings.TrimSpace(cfg.Username)
	password := strings.TrimSpace(cfg.Password)
	if username == "" || password == "" {
		buf := make([]byte, 32)
		_, _ = rand.Read(buf)
		return buf
	}

	h := sha256.New()
	h.Write([]byte(sessionKeyDomain))
	h.Write([]byte("|"))
	h.Write([]byte(username))
	h.Write([]byte(":"))
	passSum := sha256.Sum256([]byte(password))
	h.Write(passSum[:])

	return h.Sum(nil)
}

// IssueCookie 인증된 사용자에 대한 서명 세션 쿠키를 응답에 설정합니다.
func (m *SessionManager) IssueCookie(c echo.Context, username string) error {
	token, err := m.CreateToken(username)
	if err != nil {
		return err
	}

	c.SetCookie(&http.Cookie{
		Name:     DashboardSessionCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   m.secureCookie,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   int(m.ttl.Seconds()),
		Expires:  m.nowFunc().UTC().Add(m.ttl),
	})

	return nil
}

// ClearCookie 브라우저의 세션 쿠키를 즉시 만료시킵니다.
func (m *SessionManager) ClearCookie(c echo.Context) {
	c.SetCookie(&http.Cookie{
		Name:     DashboardSessionCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   m.secureCookie,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0).UTC(),
	})
}

// VerifyCookie 요청의 세션 쿠키를 검증하고 사용자 아이디를 반환합니다.
func (m *SessionManager) VerifyCookie(c echo.Context) (string, error) {
	cookie, err := c.Cookie(DashboardSessionCookieName)
	if err != nil || strings.TrimSpace(cookie.Value) == "" {
		return "", ErrUnauthorizedSession
	}

	return m.VerifyToken(cookie.Value)
}

// CreateToken 서명된 세션 토큰 문자열을 생성합니다.
func (m *SessionManager) CreateToken(username string) (string, error) {
	payloadBytes, err := json.Marshal(sessionPayload{
		Username:  username,
		ExpiresAt: m.nowFunc().UTC().Add(m.ttl).Unix(),
	})
	if err != nil {
		return "", err
	}

	encodedPayload := base64.RawURLEncoding.EncodeToString(payloadBytes)
	sig := m.sign(encodedPayload)
	encodedSig := base64.RawURLEncoding.EncodeToString(sig)

	return encodedPayload + "." + encodedSig, nil
}

// VerifyToken 토큰의 서명과 만료 시각을 검증하여 username을 반환합니다.
func (m *SessionManager) VerifyToken(token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return "", ErrUnauthorizedSession
	}

	encodedPayload, encodedSig := parts[0], parts[1]
	providedSig, err := base64.RawURLEncoding.DecodeString(encodedSig)
	if err != nil {
		return "", ErrUnauthorizedSession
	}

	expectedSig := m.sign(encodedPayload)
	if !hmac.Equal(providedSig, expectedSig) {
		return "", ErrUnauthorizedSession
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(encodedPayload)
	if err != nil {
		return "", ErrUnauthorizedSession
	}

	var payload sessionPayload
	if err := json.Unmarshal(payloadBytes, &payload); err != nil {
		return "", ErrUnauthorizedSession
	}

	if strings.TrimSpace(payload.Username) == "" {
		return "", ErrUnauthorizedSession
	}

	if m.nowFunc().UTC().Unix() >= payload.ExpiresAt {
		return "", ErrUnauthorizedSession
	}

	return payload.Username, nil
}

func (m *SessionManager) sign(data string) []byte {
	mac := hmac.New(sha256.New, m.secretKey)
	mac.Write([]byte(data))
	return mac.Sum(nil)
}
