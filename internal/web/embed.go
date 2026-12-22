package web

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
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

// assetVersionHash 내장 정적 파일 내용 기반의 짧은 해시(8자리)를 반환합니다.
func assetVersionHash(subFS fs.FS, filePath string) string {
	data, err := fs.ReadFile(subFS, filePath)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:4])
}

// buildVersionedIndexHTML index.html 내 CSS/JS 경로에 콘텐츠 해시 쿼리(?v=...)를 주입합니다.
// 새 바이너리 배포 시 브라우저·프록시 캐시로 구버전 정적 자산이 남는 문제를 방지합니다.
func buildVersionedIndexHTML(subFS fs.FS) ([]byte, error) {
	raw, err := fs.ReadFile(subFS, "index.html")
	if err != nil {
		return nil, err
	}

	html := string(raw)
	if iconHash := assetVersionHash(subFS, "favicon.svg"); iconHash != "" {
		html = strings.ReplaceAll(html, `"/dashboard/favicon.svg"`, `"/dashboard/favicon.svg?v=`+iconHash+`"`)
	}
	if cssHash := assetVersionHash(subFS, "css/dashboard.css"); cssHash != "" {
		html = strings.ReplaceAll(html, `"/dashboard/css/dashboard.css"`, `"/dashboard/css/dashboard.css?v=`+cssHash+`"`)
	}
	if jsHash := assetVersionHash(subFS, "js/app.js"); jsHash != "" {
		html = strings.ReplaceAll(html, `"/dashboard/js/app.js"`, `"/dashboard/js/app.js?v=`+jsHash+`"`)
	}

	return []byte(html), nil
}

// RegisterRoutes Echo 서버에 내장 웹 대시보드(/dashboard/kurly) 라우트를 등록합니다.
func RegisterRoutes(e *echo.Echo) {
	if e == nil {
		panic("Echo 인스턴스는 필수입니다")
	}

	subFS, err := fs.Sub(staticFiles, "static")
	if err != nil {
		panic("내장 대시보드 정적 파일시스템 초기화 실패: " + err.Error())
	}

	indexHTML, err := buildVersionedIndexHTML(subFS)
	if err != nil {
		panic("내장 대시보드 index.html 초기화 실패: " + err.Error())
	}

	fileServer := http.FileServer(http.FS(subFS))

	serveIndex := func(c echo.Context) error {
		c.Response().Header().Set(echo.HeaderCacheControl, "no-store")
		return c.HTMLBlob(http.StatusOK, indexHTML)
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
