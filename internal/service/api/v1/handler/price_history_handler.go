package handler

import (
	"errors"
	"net/http"
	"strings"
	"time"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/api/httputil"
	"github.com/darkkaiser/notify-server/internal/service/api/model/response"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	applog "github.com/darkkaiser/notify-server/pkg/log"
	"github.com/labstack/echo/v4"
)

const componentPriceHistoryHandler = "api.handler.price_history"

// PriceHistoryHandler 상품 가격 이력 조회 API 핸들러입니다.
type PriceHistoryHandler struct {
	reader  contract.PriceHistoryReader
	nowFunc func() time.Time
}

// NewPriceHistoryHandler PriceHistoryHandler 인스턴스를 생성합니다.
func NewPriceHistoryHandler(reader contract.PriceHistoryReader) *PriceHistoryHandler {
	if reader == nil {
		panic("PriceHistoryReader는 필수입니다")
	}

	return &PriceHistoryHandler{
		reader:  reader,
		nowFunc: time.Now,
	}
}

// ListProductsHandler godoc
// @Summary 상품 목록 및 대시보드 요약 조회
// @Description 지정한 Task의 대시보드 KPI 요약 통계와 필터·검색·정렬된 상품 목록을 반환합니다. (세션 쿠키 인증 필요)
// @Tags Price History
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param q query string false "상품명 또는 상품 코드 검색어"
// @Param status query string false "상태 필터 (watched, all, on_sale, lowest, unavailable, unwatched)" default(watched)
// @Param sort query string false "정렬 기준 (discount_rate: 할인율 높은순, updated_at: 최근 가격·상태 변동순, price_asc: 가격 낮은순, price_desc: 가격 높은순, name: 이름순, price_drop: 가격 하락폭 큰순, lowest_gap: 최저가 근접순)" default(discount_rate)
// @Success 200 {object} response.DataResponse{data=contract.ProductListResult} "요약 통계 및 상품 목록"
// @Failure 400 {object} response.ErrorResponse "잘못된 쿼리 파라미터"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류"
// @Router /api/v1/price-history/{task_id}/products [get]
func (h *PriceHistoryHandler) ListProductsHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	if taskID == "" {
		return httputil.NewBadRequestError("task_id는 필수 항목입니다")
	}

	statusParam := strings.TrimSpace(c.QueryParam("status"))
	if statusParam == "" {
		statusParam = string(contract.ProductStatusWatched)
	}
	status := contract.ProductStatusFilter(statusParam)
	if !isValidProductStatus(status) {
		return httputil.NewBadRequestError("유효하지 않은 status 파라미터입니다 (watched, all, on_sale, lowest, unavailable, unwatched)")
	}

	sortParam := strings.TrimSpace(c.QueryParam("sort"))
	if sortParam == "" {
		sortParam = string(contract.ProductSortDiscountRate)
	}
	sortBy := contract.ProductSortBy(sortParam)
	if !isValidProductSortBy(sortBy) {
		return httputil.NewBadRequestError("유효하지 않은 sort 파라미터입니다 (discount_rate, updated_at, price_asc, price_desc, name, price_drop, lowest_gap)")
	}

	result, err := h.reader.ListProducts(c.Request().Context(), contract.ProductListFilter{
		TaskID: taskID,
		Query:  strings.TrimSpace(c.QueryParam("q")),
		Status: status,
		SortBy: sortBy,
	})
	if err != nil {
		if msg, ok := extractInvalidInputMessage(err); ok {
			return httputil.NewBadRequestError(msg)
		}

		applog.WithComponentAndFields(componentPriceHistoryHandler, applog.Fields{
			"task_id": taskID,
			"error":   err,
		}).Error("상품 목록 조회 실패")

		return httputil.NewInternalServerError("상품 목록을 불러오는 중 오류가 발생했습니다")
	}

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data:       result,
	})
}

// GetProductHistoryHandler godoc
// @Summary 상품별 기간 가격 변동 이력 조회
// @Description 특정 상품의 상세 정보, 기간 통계, 계단형 차트 기준점(baseline) 및 시계열 가격 변동 이력을 반환합니다. (세션 쿠키 인증 필요)
// @Tags Price History
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param product_id path string true "상품 코드" example(1001472412)
// @Param range query string false "조회 기간 (7d, 30d, 90d, 180d, 1y, all)" default(30d)
// @Success 200 {object} response.DataResponse{data=contract.ProductHistoryResult} "상품 상세 및 시계열 가격 이력"
// @Failure 400 {object} response.ErrorResponse "잘못된 파라미터"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 404 {object} response.ErrorResponse "상품 이력 없음"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류"
// @Router /api/v1/price-history/{task_id}/products/{product_id} [get]
func (h *PriceHistoryHandler) GetProductHistoryHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	if taskID == "" {
		return httputil.NewBadRequestError("task_id는 필수 항목입니다")
	}

	productID := strings.TrimSpace(c.Param("product_id"))
	if productID == "" {
		return httputil.NewBadRequestError("product_id는 필수 항목입니다")
	}

	rangeParam := strings.ToLower(strings.TrimSpace(c.QueryParam("range")))
	if rangeParam == "" {
		rangeParam = "30d"
	}

	fromTime, ok := resolveRangeStart(h.nowFunc().UTC(), rangeParam)
	if !ok {
		return httputil.NewBadRequestError("유효하지 않은 range 파라미터입니다 (7d, 30d, 90d, 180d, 1y, all)")
	}

	result, err := h.reader.GetProductHistory(c.Request().Context(), contract.PriceHistoryQuery{
		TaskID:    taskID,
		ProductID: productID,
		From:      fromTime,
	})
	if err != nil {
		if errors.Is(err, contract.ErrPriceHistoryProductNotFound) {
			return httputil.NewNotFoundError("요청한 상품의 가격 이력을 찾을 수 없습니다")
		}
		if msg, ok := extractInvalidInputMessage(err); ok {
			return httputil.NewBadRequestError(msg)
		}

		applog.WithComponentAndFields(componentPriceHistoryHandler, applog.Fields{
			"task_id":    taskID,
			"product_id": productID,
			"error":      err,
		}).Error("상품 가격 이력 조회 실패")

		return httputil.NewInternalServerError("상품 가격 이력을 불러오는 중 오류가 발생했습니다")
	}

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data:       result,
	})
}

func isValidProductStatus(status contract.ProductStatusFilter) bool {
	switch status {
	case contract.ProductStatusWatched,
		contract.ProductStatusAll,
		contract.ProductStatusOnSale,
		contract.ProductStatusLowest,
		contract.ProductStatusUnavailable,
		contract.ProductStatusUnwatched:
		return true
	default:
		return false
	}
}

func isValidProductSortBy(sortBy contract.ProductSortBy) bool {
	switch sortBy {
	case contract.ProductSortDiscountRate,
		contract.ProductSortUpdatedAt,
		contract.ProductSortPriceAsc,
		contract.ProductSortPriceDesc,
		contract.ProductSortName,
		contract.ProductSortPriceDrop,
		contract.ProductSortLowestGap:
		return true
	default:
		return false
	}
}

func resolveRangeStart(now time.Time, rangeParam string) (*time.Time, bool) {
	switch rangeParam {
	case "7d":
		t := now.AddDate(0, 0, -7)
		return &t, true
	case "30d":
		t := now.AddDate(0, 0, -30)
		return &t, true
	case "90d":
		t := now.AddDate(0, 0, -90)
		return &t, true
	case "180d":
		t := now.AddDate(0, 0, -180)
		return &t, true
	case "1y":
		t := now.AddDate(-1, 0, 0)
		return &t, true
	case "all":
		return nil, true
	default:
		return nil, false
	}
}

func extractInvalidInputMessage(err error) (string, bool) {
	if !apperrors.Is(err, apperrors.InvalidInput) {
		return "", false
	}
	var appErr *apperrors.AppError
	if errors.As(err, &appErr) && strings.TrimSpace(appErr.Message()) != "" {
		return appErr.Message(), true
	}
	return "요청 파라미터가 올바르지 않습니다", true
}
