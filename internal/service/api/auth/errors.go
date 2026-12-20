package auth

import (
	"errors"
	"net/http"

	"github.com/darkkaiser/notify-server/internal/service/api/model/response"
	"github.com/labstack/echo/v4"
)

var (
	// ErrApplicationMissingInContext Context 내에서 필수 애플리케이션 정보를 조회할 수 없을 때 반환하는 에러입니다.
	ErrApplicationMissingInContext = errors.New("Context에서 애플리케이션 정보를 찾을 수 없습니다")

	// ErrApplicationTypeMismatch Context에 저장된 객체가 예상된 *domain.Application 타입이 아닐 때 반환하는 타입 단언(Type Assertion) 에러입니다.
	ErrApplicationTypeMismatch = errors.New("Context에 저장된 애플리케이션 정보의 타입이 올바르지 않습니다")

	// ErrDashboardNotConfigured 설정 파일에 대시보드 계정이 설정되지 않았을 때 반환하는 에러(503 Service Unavailable)입니다.
	ErrDashboardNotConfigured = echo.NewHTTPError(http.StatusServiceUnavailable, response.ErrorResponse{
		ResultCode: http.StatusServiceUnavailable,
		Message:    "대시보드 계정이 설정되지 않았습니다. notify_api.dashboard(username, password)를 설정해주세요",
	})

	// ErrInvalidDashboardCredentials 대시보드 로그인 아이디 또는 비밀번호가 일치하지 않을 때 반환하는 에러(401 Unauthorized)입니다.
	ErrInvalidDashboardCredentials = echo.NewHTTPError(http.StatusUnauthorized, response.ErrorResponse{
		ResultCode: http.StatusUnauthorized,
		Message:    "아이디 또는 비밀번호가 올바르지 않습니다",
	})

	// ErrUnauthorizedSession 대시보드 세션 쿠키가 없거나 만료·위변조되었을 때 반환하는 에러(401 Unauthorized)입니다.
	ErrUnauthorizedSession = echo.NewHTTPError(http.StatusUnauthorized, response.ErrorResponse{
		ResultCode: http.StatusUnauthorized,
		Message:    "로그인이 필요합니다. 다시 로그인해주세요",
	})

	// ErrInvalidApplicationCredentials Application ID 또는 App Key가 유효하지 않을 때 반환하는 단일 인증 에러(401 Unauthorized)입니다.
	ErrInvalidApplicationCredentials = echo.NewHTTPError(http.StatusUnauthorized, "인증에 실패했습니다")
)

// NewErrInvalidApplicationID 요청된 Application ID가 시스템에 등록되어 있지 않거나 식별할 수 없을 때 반환하는 인증 에러(401 Unauthorized)를 생성합니다.
func NewErrInvalidApplicationID(_ string) error {
	return ErrInvalidApplicationCredentials
}

// NewErrInvalidAppKey 제공된 App Key가 해당 Application ID의 인증 정보와 일치하지 않을 때 반환하는 인증 에러(401 Unauthorized)를 생성합니다.
func NewErrInvalidAppKey(_ string) error {
	return ErrInvalidApplicationCredentials
}
