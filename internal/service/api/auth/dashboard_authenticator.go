package auth

import (
	"crypto/sha256"
	"crypto/subtle"
	"strings"

	"github.com/darkkaiser/notify-server/internal/config"
	applog "github.com/darkkaiser/notify-server/pkg/log"
	"golang.org/x/crypto/bcrypt"
)

const componentDashboardAuth = "api.auth.dashboard"

// DashboardAuthenticator 웹 대시보드 로그인을 위한 아이디·비밀번호 인증기입니다.
//
// 비밀번호는 평문과 bcrypt 해시($2a$, $2b$, $2y$)를 모두 지원합니다:
//   - bcrypt 해시로 설정된 경우: bcrypt.CompareHashAndPassword로 검증합니다.
//   - 평문으로 설정된 경우: 초기화 시 SHA-256 해시로 변환하여 메모리에 저장한 뒤
//     Constant-Time 비교로 타이밍 공격 및 메모리 덤프 노출을 방어합니다.
type DashboardAuthenticator struct {
	configured     bool
	username       string
	isBcrypt       bool
	bcryptHash     []byte
	passwordSHA256 [sha256.Size]byte
}

// NewDashboardAuthenticator 설정 파일의 대시보드 계정 정보로 인증기를 생성합니다.
func NewDashboardAuthenticator(cfg config.DashboardConfig) *DashboardAuthenticator {
	username := strings.TrimSpace(cfg.Username)
	password := strings.TrimSpace(cfg.Password)

	if username == "" || password == "" {
		return &DashboardAuthenticator{configured: false}
	}

	if isBcryptHash(password) {
		return &DashboardAuthenticator{
			configured: true,
			username:   username,
			isBcrypt:   true,
			bcryptHash: []byte(password),
		}
	}

	return &DashboardAuthenticator{
		configured:     true,
		username:       username,
		isBcrypt:       false,
		passwordSHA256: sha256.Sum256([]byte(password)),
	}
}

// IsConfigured 대시보드 계정이 설정되어 있는지 반환합니다.
func (a *DashboardAuthenticator) IsConfigured() bool {
	return a != nil && a.configured
}

// Authenticate 입력받은 아이디와 비밀번호를 검증하고 성공 시 사용자 아이디를 반환합니다.
func (a *DashboardAuthenticator) Authenticate(username, password string) (string, error) {
	if !a.IsConfigured() {
		return "", ErrDashboardNotConfigured
	}

	username = strings.TrimSpace(username)
	userMatch := subtle.ConstantTimeCompare([]byte(a.username), []byte(username)) == 1

	var passMatch bool
	if a.isBcrypt {
		passMatch = bcrypt.CompareHashAndPassword(a.bcryptHash, []byte(password)) == nil
	} else {
		inputSum := sha256.Sum256([]byte(password))
		passMatch = subtle.ConstantTimeCompare(a.passwordSHA256[:], inputSum[:]) == 1
	}

	if !userMatch || !passMatch {
		applog.WithComponentAndFields(componentDashboardAuth, applog.Fields{
			"username": username,
		}).Warn("대시보드 로그인 실패: 아이디 또는 비밀번호 불일치")

		return "", ErrInvalidDashboardCredentials
	}

	return a.username, nil
}

// IsValidUsername 세션 쿠키에 담긴 사용자 아이디가 현재 설정된 계정과 일치하는지 확인합니다.
func (a *DashboardAuthenticator) IsValidUsername(username string) bool {
	if !a.IsConfigured() {
		return false
	}

	return subtle.ConstantTimeCompare([]byte(a.username), []byte(username)) == 1
}

func isBcryptHash(s string) bool {
	return len(s) >= 59 && (strings.HasPrefix(s, "$2a$") || strings.HasPrefix(s, "$2b$") || strings.HasPrefix(s, "$2y$"))
}
