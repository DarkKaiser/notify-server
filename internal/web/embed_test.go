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

	t.Run("루트 경로는 /dashboard로 리다이렉트된다", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusFound, rec.Code)
		assert.Equal(t, "/dashboard", rec.Header().Get(echo.HeaderLocation))
	})

	t.Run("/dashboard는 HTML 페이지를 반환한다", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/dashboard", nil)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		require.Equal(t, http.StatusOK, rec.Code)
		assert.Contains(t, rec.Body.String(), "마켓컬리 가격 추이 대시보드")
	})

	t.Run("정적 CSS/JS/Chart.js 자산을 정상 서빙한다", func(t *testing.T) {
		paths := []string{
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
