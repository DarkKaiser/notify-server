package web

import (
	"embed"
	"io/fs"
	"net/http"
	"path"
	"strings"

	"github.com/labstack/echo/v4"
)

//go:embed static/*
var staticFiles embed.FS

const (
	// kurlyDashboardPath 마켓컬리 가격 추이 대시보드의 정식 경로입니다.
	kurlyDashboardPath = "/dashboard/kurly"
)

// RegisterRoutes Echo 서버에 내장 웹 대시보드(/dashboard/kurly) 라우트를 등록합니다.
func RegisterRoutes(e *echo.Echo) {
	if e == nil {
		panic("Echo 인스턴스는 필수입니다")
	}

	subFS, err := fs.Sub(staticFiles, "static")
	if err != nil {
		panic("내장 대시보드 정적 파일시스템 초기화 실패: " + err.Error())
	}

	fileServer := http.FileServer(http.FS(subFS))

	serveIndex := func(c echo.Context) error {
		data, err := fs.ReadFile(subFS, "index.html")
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "대시보드 페이지를 불러올 수 없습니다")
		}

		c.Response().Header().Set(echo.HeaderCacheControl, "no-cache")
		return c.HTMLBlob(http.StatusOK, data)
	}

	redirectToDefaultDashboard := func(c echo.Context) error {
		return c.Redirect(http.StatusFound, kurlyDashboardPath)
	}

	// 루트 및 대시보드 진입 경로 접근 시 기본 대시보드(/dashboard/kurly)로 안내 리다이렉트
	e.GET("/", redirectToDefaultDashboard)
	e.GET("/dashboard", redirectToDefaultDashboard)
	e.GET("/dashboard/", redirectToDefaultDashboard)

	// 마켓컬리 가격 추이 대시보드
	e.GET(kurlyDashboardPath, serveIndex)
	e.GET(kurlyDashboardPath+"/", serveIndex)

	// 대시보드 공용 정적 자산 서빙 (/dashboard/css/*, /dashboard/js/* 등)
	e.GET("/dashboard/*", func(c echo.Context) error {
		relPath := strings.TrimPrefix(c.Param("*"), "/")
		cleanPath := path.Clean("/" + relPath)
		trimmed := strings.TrimPrefix(cleanPath, "/")
		if trimmed == "" || trimmed == "." {
			return redirectToDefaultDashboard(c)
		}

		if info, err := fs.Stat(subFS, trimmed); err != nil || info.IsDir() {
			return echo.NewHTTPError(http.StatusNotFound, "요청한 리소스를 찾을 수 없습니다")
		}

		if strings.HasPrefix(trimmed, "js/vendor/") {
			c.Response().Header().Set(echo.HeaderCacheControl, "public, max-age=86400")
		} else {
			c.Response().Header().Set(echo.HeaderCacheControl, "no-cache")
		}

		req := c.Request().Clone(c.Request().Context())
		req.URL.Path = "/" + trimmed
		fileServer.ServeHTTP(c.Response(), req)
		return nil
	})
}
