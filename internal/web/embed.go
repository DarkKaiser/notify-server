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

// RegisterRoutes Echo 서버에 내장 웹 대시보드(/dashboard) 라우트를 등록합니다.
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

	// 루트 접근 시 대시보드로 안내 리다이렉트
	e.GET("/", func(c echo.Context) error {
		return c.Redirect(http.StatusFound, "/dashboard")
	})

	e.GET("/dashboard", serveIndex)
	e.GET("/dashboard/", serveIndex)
	e.GET("/dashboard/*", func(c echo.Context) error {
		relPath := strings.TrimPrefix(c.Param("*"), "/")
		cleanPath := path.Clean("/" + relPath)
		trimmed := strings.TrimPrefix(cleanPath, "/")
		if trimmed == "" || trimmed == "." {
			return serveIndex(c)
		}

		if _, err := fs.Stat(subFS, trimmed); err != nil {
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
