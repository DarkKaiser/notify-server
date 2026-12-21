package handler

import (
	"net/http"
	"strings"

	"github.com/darkkaiser/notify-server/internal/service/api/auth"
	"github.com/darkkaiser/notify-server/internal/service/api/httputil"
	"github.com/darkkaiser/notify-server/internal/service/api/model/response"
	applog "github.com/darkkaiser/notify-server/pkg/log"
	"github.com/labstack/echo/v4"
)

const componentDashboardAuthHandler = "api.handler.dashboard_auth"

// LoginRequest 대시보드 로그인 요청 본문입니다.
type LoginRequest struct {
	Username string `json:"username" example:"admin"`
	Password string `json:"password" example:"your-password"`
}

// AuthUserResponse 로그인된 대시보드 사용자 정보 응답 데이터입니다.
type AuthUserResponse struct {
	Username string `json:"username" example:"admin"`
}

// DashboardAuthHandler 웹 대시보드 아이디·비밀번호 로그인, 로그아웃 및 현재 세션 조회를 처리합니다.
type DashboardAuthHandler struct {
	dashboardAuth  *auth.DashboardAuthenticator
	sessionManager *auth.SessionManager
}

// NewDashboardAuthHandler DashboardAuthHandler 인스턴스를 생성합니다.
func NewDashboardAuthHandler(dashboardAuth *auth.DashboardAuthenticator, sessionManager *auth.SessionManager) *DashboardAuthHandler {
	if dashboardAuth == nil {
		panic("DashboardAuthenticator는 필수입니다")
	}
	if sessionManager == nil {
		panic("SessionManager는 필수입니다")
	}

	return &DashboardAuthHandler{
		dashboardAuth:  dashboardAuth,
		sessionManager: sessionManager,
	}
}

// LoginHandler godoc
// @Summary 대시보드 로그인
// @Description 설정 파일(`notify_api.dashboard`)에 등록된 아이디와 비밀번호를 검증하고, HMAC-SHA256으로 서명된 `HttpOnly` 세션 쿠키(`notify_dashboard_session`, 7일 유효)를 발급합니다.
// @Tags Dashboard Auth
// @Accept json
// @Produce json
// @Param request body LoginRequest true "로그인 계정 정보"
// @Success 200 {object} response.DataResponse{data=AuthUserResponse} "로그인 성공 및 세션 쿠키 발급"
// @Failure 400 {object} response.ErrorResponse "잘못된 요청 (아이디/비밀번호 누락 또는 JSON 오류)"
// @Failure 401 {object} response.ErrorResponse "아이디 또는 비밀번호 불일치"
// @Failure 415 {object} response.ErrorResponse "지원하지 않는 Content-Type (application/json 필요)"
// @Failure 429 {object} response.ErrorResponse "요청 속도 제한 초과 (IP당 분당 10회, 버스트 10)"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류 (세션 발급 실패)"
// @Failure 503 {object} response.ErrorResponse "대시보드 계정 미설정"
// @Router /api/v1/auth/login [post]
func (h *DashboardAuthHandler) LoginHandler(c echo.Context) error {
	req := new(LoginRequest)
	if err := c.Bind(req); err != nil {
		return httputil.NewBadRequestError("요청 본문 형식이 올바르지 않습니다")
	}

	req.Username = strings.TrimSpace(req.Username)
	if req.Username == "" {
		return httputil.NewBadRequestError("아이디는 필수 항목입니다")
	}
	if req.Password == "" {
		return httputil.NewBadRequestError("비밀번호는 필수 항목입니다")
	}

	username, err := h.dashboardAuth.Authenticate(req.Username, req.Password)
	if err != nil {
		return err
	}

	if err := h.sessionManager.IssueCookie(c, username); err != nil {
		applog.WithComponentAndFields(componentDashboardAuthHandler, applog.Fields{
			"username": username,
			"error":    err,
		}).Error("세션 쿠키 발급 실패")
		return httputil.NewInternalServerError("세션 발급 중 오류가 발생했습니다")
	}

	applog.WithComponentAndFields(componentDashboardAuthHandler, applog.Fields{
		"username":  username,
		"remote_ip": c.RealIP(),
	}).Info("대시보드 로그인 성공")

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data: AuthUserResponse{
			Username: username,
		},
	})
}

// LogoutHandler godoc
// @Summary 대시보드 로그아웃
// @Description 브라우저의 대시보드 세션 쿠키(`notify_dashboard_session`)를 즉시 만료시키고, 서버 측 인메모리 폐기 목록에 등록해 재사용을 차단합니다.
// @Tags Dashboard Auth
// @Produce json
// @Success 200 {object} response.SuccessResponse "로그아웃 성공"
// @Router /api/v1/auth/logout [post]
func (h *DashboardAuthHandler) LogoutHandler(c echo.Context) error {
	h.sessionManager.RevokeCookie(c)
	h.sessionManager.ClearCookie(c)

	return c.JSON(http.StatusOK, response.SuccessResponse{
		ResultCode: 0,
		Message:    "성공",
	})
}

// MeHandler godoc
// @Summary 현재 로그인 세션 확인
// @Description 요청에 포함된 `HttpOnly` 세션 쿠키를 검증하고 현재 로그인된 대시보드 사용자 아이디를 반환합니다.
// @Tags Dashboard Auth
// @Produce json
// @Success 200 {object} response.DataResponse{data=AuthUserResponse} "인증된 사용자 정보"
// @Failure 401 {object} response.ErrorResponse "미인증 또는 만료된 세션"
// @Router /api/v1/auth/me [get]
func (h *DashboardAuthHandler) MeHandler(c echo.Context) error {
	username := auth.MustGetDashboardUser(c)

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data: AuthUserResponse{
			Username: username,
		},
	})
}
