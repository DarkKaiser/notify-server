package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/darkkaiser/notify-server/internal/config"
	"github.com/labstack/echo/v4"
)

const (
	// defaultSessionTTL 세션 쿠키 기본 유효기간 (7일)입니다.
	defaultSessionTTL = 7 * 24 * time.Hour

	sessionKeyLength       = 32
	maxRevokedSessionItems = 10000
)

type sessionPayload struct {
	JTI       string `json:"jti,omitempty"`
	Username  string `json:"username"`
	ExpiresAt int64  `json:"exp"`
}

// SessionManager HMAC-SHA256 서명 기반의 HttpOnly 세션 쿠키를 발급·검증합니다.
type SessionManager struct {
	secretKey    []byte
	secureCookie bool
	ttl          time.Duration
	nowFunc      func() time.Time

	revokedMu sync.RWMutex
	revoked   map[string]int64
}

// NewSessionManager 매 기동 시 암호학적 랜덤 서명 키를 생성해 SessionManager를 초기화합니다.
//
// 인메모리 폐기(Revoke) 목록과 일관되게 동작하도록 서버 재시작 시 이전 세션 쿠키를 일괄 무효화하여,
// 로그아웃으로 폐기된 토큰이 재시작 후 부활하는 보안 취약점을 원천 차단합니다.
func NewSessionManager(_ config.DashboardConfig, secureCookie bool) *SessionManager {
	return &SessionManager{
		secretKey:    generateSessionSecret(),
		secureCookie: secureCookie,
		ttl:          defaultSessionTTL,
		nowFunc:      time.Now,
		revoked:      make(map[string]int64),
	}
}

func generateSessionSecret() []byte {
	buf := make([]byte, sessionKeyLength)
	if _, err := rand.Read(buf); err != nil {
		panic("세션 서명 키 생성 실패: " + err.Error())
	}
	return buf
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

// RevokeCookie 요청에 포함된 유효한 세션 쿠키를 서버 측 폐기 목록에 등록해 재사용을 차단합니다.
func (m *SessionManager) RevokeCookie(c echo.Context) {
	cookie, err := c.Cookie(DashboardSessionCookieName)
	if err != nil || strings.TrimSpace(cookie.Value) == "" {
		return
	}

	payload, err := m.parseAndVerifyPayload(cookie.Value)
	if err != nil || payload.JTI == "" {
		return
	}

	nowUnix := m.nowFunc().UTC().Unix()
	m.revokedMu.Lock()
	defer m.revokedMu.Unlock()

	if m.revoked == nil {
		m.revoked = make(map[string]int64)
	}

	// 만료된 폐기 항목 정리
	for jti, exp := range m.revoked {
		if nowUnix >= exp {
			delete(m.revoked, jti)
		}
	}

	if len(m.revoked) >= maxRevokedSessionItems {
		var (
			oldestJTI string
			oldestExp int64
		)
		for jti, exp := range m.revoked {
			if oldestJTI == "" || exp < oldestExp {
				oldestJTI = jti
				oldestExp = exp
			}
		}
		if oldestJTI != "" {
			delete(m.revoked, oldestJTI)
		}
	}

	m.revoked[payload.JTI] = payload.ExpiresAt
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
	jtiBytes := make([]byte, 16)
	if _, err := rand.Read(jtiBytes); err != nil {
		return "", err
	}

	payloadBytes, err := json.Marshal(sessionPayload{
		JTI:       hex.EncodeToString(jtiBytes),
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

// VerifyToken 토큰의 서명과 만료 시각, 로그아웃 폐기 여부를 검증하여 username을 반환합니다.
func (m *SessionManager) VerifyToken(token string) (string, error) {
	payload, err := m.parseAndVerifyPayload(token)
	if err != nil {
		return "", err
	}

	if payload.JTI != "" && m.isRevoked(payload.JTI) {
		return "", ErrUnauthorizedSession
	}

	return payload.Username, nil
}

func (m *SessionManager) parseAndVerifyPayload(token string) (sessionPayload, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return sessionPayload{}, ErrUnauthorizedSession
	}

	encodedPayload, encodedSig := parts[0], parts[1]
	providedSig, err := base64.RawURLEncoding.DecodeString(encodedSig)
	if err != nil {
		return sessionPayload{}, ErrUnauthorizedSession
	}

	expectedSig := m.sign(encodedPayload)
	if !hmac.Equal(providedSig, expectedSig) {
		return sessionPayload{}, ErrUnauthorizedSession
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(encodedPayload)
	if err != nil {
		return sessionPayload{}, ErrUnauthorizedSession
	}

	var payload sessionPayload
	if err := json.Unmarshal(payloadBytes, &payload); err != nil {
		return sessionPayload{}, ErrUnauthorizedSession
	}

	if strings.TrimSpace(payload.Username) == "" || strings.TrimSpace(payload.JTI) == "" {
		return sessionPayload{}, ErrUnauthorizedSession
	}

	if m.nowFunc().UTC().Unix() >= payload.ExpiresAt {
		return sessionPayload{}, ErrUnauthorizedSession
	}

	return payload, nil
}

func (m *SessionManager) isRevoked(jti string) bool {
	nowUnix := m.nowFunc().UTC().Unix()
	m.revokedMu.RLock()
	exp, exists := m.revoked[jti]
	m.revokedMu.RUnlock()
	if !exists {
		return false
	}

	return nowUnix < exp
}

func (m *SessionManager) sign(data string) []byte {
	mac := hmac.New(sha256.New, m.secretKey)
	mac.Write([]byte(data))
	return mac.Sum(nil)
}
