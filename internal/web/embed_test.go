package web

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRegisterRoutes_DashboardAssets(t *testing.T) {
	e := echo.New()
	RegisterRoutes(e)

	t.Run("루트 및 /dashboard 경로는 /dashboard/kurly로 리다이렉트된다", func(t *testing.T) {
		for _, p := range []string{"/", "/dashboard", "/dashboard/"} {
			req := httptest.NewRequest(http.MethodGet, p, nil)
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusFound, rec.Code, "path=%s", p)
			assert.Equal(t, "/dashboard/kurly", rec.Header().Get(echo.HeaderLocation), "path=%s", p)
		}
	})

	t.Run("/dashboard/kurly는 마켓컬리 대시보드 HTML 페이지를 반환한다", func(t *testing.T) {
		for _, p := range []string{"/dashboard/kurly", "/dashboard/kurly/"} {
			req := httptest.NewRequest(http.MethodGet, p, nil)
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			require.Equal(t, http.StatusOK, rec.Code, "path=%s", p)
			assert.Equal(t, "no-store", rec.Header().Get(echo.HeaderCacheControl), "path=%s", p)
			assert.Contains(t, rec.Body.String(), "마켓컬리 가격 추이 대시보드", "path=%s", p)
			assert.Contains(t, rec.Body.String(), "/dashboard/favicon.svg?v=", "path=%s", p)
			assert.Contains(t, rec.Body.String(), "/dashboard/css/dashboard.css?v=", "path=%s", p)
			assert.Contains(t, rec.Body.String(), "/dashboard/js/app.js?v=", "path=%s", p)
		}
	})

	t.Run("정적 CSS/JS/Chart.js 자산을 정상 서빙한다", func(t *testing.T) {
		paths := []string{
			"/dashboard/favicon.svg",
			"/dashboard/css/dashboard.css",
			"/dashboard/js/app.js",
			"/dashboard/js/vendor/chart.umd.min.js",
		}
		for _, p := range paths {
			req := httptest.NewRequest(http.MethodGet, p, nil)
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusOK, rec.Code, "path=%s", p)
			assert.Greater(t, rec.Body.Len(), 100, "path=%s", p)
		}
	})

	t.Run("존재하지 않는 정적 경로는 404를 반환한다", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/dashboard/does-not-exist.js", nil)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusNotFound, rec.Code)
	})
}
