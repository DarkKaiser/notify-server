package auth

import (
	"fmt"

	"github.com/darkkaiser/notify-server/internal/service/api/model/domain"
	"github.com/labstack/echo/v4"
)

// contextKeyApplication 인증된 Application 객체 저장용 Context 키
const contextKeyApplication = "darkkaiser/notify-server/api/auth/AuthenticatedApplication"

// contextKeyDashboardUser 인증된 대시보드 사용자 아이디 저장용 Context 키
const contextKeyDashboardUser = "darkkaiser/notify-server/api/auth/AuthenticatedDashboardUser"

// SetApplication 인증된 애플리케이션 정보를 Context에 저장합니다.
func SetApplication(c echo.Context, app *domain.Application) {
	c.Set(contextKeyApplication, app)
}

// GetApplication Context에서 애플리케이션 정보를 조회합니다.
func GetApplication(c echo.Context) (*domain.Application, error) {
	val := c.Get(contextKeyApplication)
	if val == nil {
		return nil, ErrApplicationMissingInContext
	}

	app, ok := val.(*domain.Application)
	if !ok {
		return nil, ErrApplicationTypeMismatch
	}

	return app, nil
}

// MustGetApplication Context에서 애플리케이션 정보를 조회합니다.
// 인증 미들웨어를 통과하여 애플리케이션 정보가 반드시 존재한다고 보장될 때 사용합니다.
// 조회에 실패하면 panic이 발생하므로 주의해서 사용해야 합니다.
func MustGetApplication(c echo.Context) *domain.Application {
	app, err := GetApplication(c)
	if err != nil {
		panic(fmt.Sprintf("Auth: Context에서 애플리케이션 정보를 가져올 수 없습니다. 인증 미들웨어가 적용되었는지 확인해주세요. (원인: %v)", err))
	}
	return app
}

// SetDashboardUser 인증된 대시보드 사용자 아이디를 Context에 저장합니다.
func SetDashboardUser(c echo.Context, username string) {
	c.Set(contextKeyDashboardUser, username)
}

// GetDashboardUser Context에서 대시보드 사용자 아이디를 조회합니다.
func GetDashboardUser(c echo.Context) (string, bool) {
	val := c.Get(contextKeyDashboardUser)
	if val == nil {
		return "", false
	}

	username, ok := val.(string)
	if !ok || username == "" {
		return "", false
	}

	return username, true
}

// MustGetDashboardUser Context에서 대시보드 사용자 아이디를 조회합니다.
func MustGetDashboardUser(c echo.Context) string {
	username, ok := GetDashboardUser(c)
	if !ok {
		panic("Auth: Context에서 대시보드 사용자 정보를 가져올 수 없습니다. 인증 미들웨어가 적용되었는지 확인해주세요")
	}

	return username
}
