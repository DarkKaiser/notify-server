package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// =============================================================================
// Stubs
// =============================================================================

type stubPriceHistoryReader struct {
	listFn    func(ctx context.Context, filter contract.ProductListFilter) (*contract.ProductListResult, error)
	historyFn func(ctx context.Context, query contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error)
}

func (s *stubPriceHistoryReader) ListProducts(ctx context.Context, filter contract.ProductListFilter) (*contract.ProductListResult, error) {
	if s.listFn != nil {
		return s.listFn(ctx, filter)
	}
	return &contract.ProductListResult{}, nil
}

func (s *stubPriceHistoryReader) GetProductHistory(ctx context.Context, query contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error) {
	if s.historyFn != nil {
		return s.historyFn(ctx, query)
	}
	return &contract.ProductHistoryResult{}, nil
}

// =============================================================================
// NewPriceHistoryHandler Tests
// =============================================================================

func TestNewPriceHistoryHandler(t *testing.T) {
	t.Parallel()

	t.Run("성공: 올바른 의존성으로 핸들러 생성", func(t *testing.T) {
		t.Parallel()

		reader := &stubPriceHistoryReader{}
		h := NewPriceHistoryHandler(reader)
		require.NotNil(t, h)
		assert.Equal(t, reader, h.reader)
		assert.NotNil(t, h.nowFunc)
	})

	t.Run("실패: PriceHistoryReader가 nil인 경우 Panic", func(t *testing.T) {
		t.Parallel()

		assert.PanicsWithValue(t, "PriceHistoryReader는 필수입니다", func() {
			NewPriceHistoryHandler(nil)
		})
	})
}

// =============================================================================
// ListProductsHandler Tests
// =============================================================================

func TestPriceHistoryHandler_ListProductsHandler(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name           string
		taskIDParam    string
		queryString    string
		listFn         func(ctx context.Context, filter contract.ProductListFilter) (*contract.ProductListResult, error)
		expectedStatus int
		expectedErrMsg string
		verifyFilter   func(t *testing.T, got contract.ProductListFilter)
	}{
		{
			name:        "성공: 기본 파라미터 적용 및 task_id 대문자·q 공백 트리밍 정규화",
			taskIDParam: "  kurly ",
			queryString: "?q=%20%EC%82%BC%EA%B2%B9%EC%82%B4%20",
			listFn: func(_ context.Context, filter contract.ProductListFilter) (*contract.ProductListResult, error) {
				return &contract.ProductListResult{
					Summary: contract.ProductDashboardSummary{TotalWatchedCount: 1},
					Products: []contract.ProductSummary{
						{TaskID: filter.TaskID, ProductID: "1001", Name: "한돈 삼겹살"},
					},
				}, nil
			},
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.TaskID("KURLY"), got.TaskID)
				assert.Equal(t, "삼겹살", got.Query)
				assert.Equal(t, contract.ProductStatusWatched, got.Status)
				assert.Equal(t, contract.ProductSortDiscountRate, got.SortBy)
			},
		},
		{
			name:           "성공: 명시적 status/sort 파라미터 전달 (all + updated_at)",
			taskIDParam:    "KURLY",
			queryString:    "?status=all&sort=updated_at",
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.ProductStatusAll, got.Status)
				assert.Equal(t, contract.ProductSortUpdatedAt, got.SortBy)
			},
		},
		{
			name:           "성공: 명시적 status/sort 파라미터 전달 (on_sale + price_asc)",
			taskIDParam:    "KURLY",
			queryString:    "?status=on_sale&sort=price_asc",
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.ProductStatusOnSale, got.Status)
				assert.Equal(t, contract.ProductSortPriceAsc, got.SortBy)
			},
		},
		{
			name:           "성공: 명시적 status/sort 파라미터 전달 (lowest + price_desc)",
			taskIDParam:    "KURLY",
			queryString:    "?status=lowest&sort=price_desc",
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.ProductStatusLowest, got.Status)
				assert.Equal(t, contract.ProductSortPriceDesc, got.SortBy)
			},
		},
		{
			name:           "성공: 명시적 status/sort 파라미터 전달 (unavailable + name)",
			taskIDParam:    "KURLY",
			queryString:    "?status=unavailable&sort=name",
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.ProductStatusUnavailable, got.Status)
				assert.Equal(t, contract.ProductSortName, got.SortBy)
			},
		},
		{
			name:           "성공: 명시적 sort 파라미터 전달 (price_drop, lowest_gap)",
			taskIDParam:    "KURLY",
			queryString:    "?sort=price_drop",
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.ProductSortPriceDrop, got.SortBy)
			},
		},
		{
			name:           "성공: 명시적 sort 파라미터 전달 (lowest_gap)",
			taskIDParam:    "KURLY",
			queryString:    "?sort=lowest_gap",
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.ProductSortLowestGap, got.SortBy)
			},
		},
		{
			name:           "성공: 명시적 status 파라미터 전달 (unwatched)",
			taskIDParam:    "KURLY",
			queryString:    "?status=unwatched",
			expectedStatus: http.StatusOK,
			verifyFilter: func(t *testing.T, got contract.ProductListFilter) {
				assert.Equal(t, contract.ProductStatusUnwatched, got.Status)
			},
		},
		{
			name:           "실패: task_id 누락 (400)",
			taskIDParam:    "   ",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id는 필수 항목입니다",
		},
		{
			name:           "실패: 유효하지 않은 status 파라미터 (400)",
			taskIDParam:    "KURLY",
			queryString:    "?status=invalid",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "유효하지 않은 status 파라미터",
		},
		{
			name:           "실패: 유효하지 않은 sort 파라미터 (400)",
			taskIDParam:    "KURLY",
			queryString:    "?sort=invalid",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "유효하지 않은 sort 파라미터",
		},
		{
			name:        "실패: 저장소 InvalidInput 에러 (400)",
			taskIDParam: "KURLY",
			listFn: func(_ context.Context, _ contract.ProductListFilter) (*contract.ProductListResult, error) {
				return nil, apperrors.New(apperrors.InvalidInput, "잘못된 조회 필터입니다")
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "잘못된 조회 필터입니다",
		},
		{
			name:        "실패: 저장소 내부 오류 (500)",
			taskIDParam: "KURLY",
			listFn: func(_ context.Context, _ contract.ProductListFilter) (*contract.ProductListResult, error) {
				return nil, errors.New("database locked")
			},
			expectedStatus: http.StatusInternalServerError,
			expectedErrMsg: "상품 목록을 불러오는 중 오류가 발생했습니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			var capturedFilter contract.ProductListFilter
			reader := &stubPriceHistoryReader{
				listFn: func(ctx context.Context, filter contract.ProductListFilter) (*contract.ProductListResult, error) {
					capturedFilter = filter
					if tt.listFn != nil {
						return tt.listFn(ctx, filter)
					}
					return &contract.ProductListResult{}, nil
				},
			}
			h := NewPriceHistoryHandler(reader)

			rec, c := newJSONContext(t, http.MethodGet, "/api/v1/price-history/KURLY/products"+tt.queryString, nil)
			c.SetParamNames("task_id")
			c.SetParamValues(tt.taskIDParam)

			err := h.ListProductsHandler(c)

			if tt.expectedStatus == http.StatusOK {
				require.NoError(t, err)
				assert.Equal(t, http.StatusOK, rec.Code)

				var resp struct {
					ResultCode int                        `json:"result_code"`
					Message    string                     `json:"message"`
					Data       contract.ProductListResult `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				assert.Equal(t, "성공", resp.Message)

				if tt.verifyFilter != nil {
					tt.verifyFilter(t, capturedFilter)
				}
				return
			}

			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}

// =============================================================================
// GetProductHistoryHandler Tests
// =============================================================================

func TestPriceHistoryHandler_GetProductHistoryHandler(t *testing.T) {
	t.Parallel()

	fixedNow := time.Date(2026, 6, 15, 12, 0, 0, 0, time.UTC)

	tests := []struct {
		name           string
		taskIDParam    string
		productIDParam string
		queryString    string
		historyFn      func(ctx context.Context, query contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error)
		expectedStatus int
		expectedErrMsg string
		verifyQuery    func(t *testing.T, got contract.PriceHistoryQuery)
	}{
		{
			name:           "성공: range 생략 시 기본값 30d 적용",
			taskIDParam:    "kurly",
			productIDParam: " 1001 ",
			expectedStatus: http.StatusOK,
			verifyQuery: func(t *testing.T, got contract.PriceHistoryQuery) {
				assert.Equal(t, contract.TaskID("KURLY"), got.TaskID)
				assert.Equal(t, "1001", got.ProductID)
				require.NotNil(t, got.From)
				assert.Equal(t, fixedNow.AddDate(0, 0, -30), *got.From)
			},
		},
		{
			name:           "성공: range=7D 대소문자 정규화 및 7일 계산",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			queryString:    "?range=7D",
			expectedStatus: http.StatusOK,
			verifyQuery: func(t *testing.T, got contract.PriceHistoryQuery) {
				require.NotNil(t, got.From)
				assert.Equal(t, fixedNow.AddDate(0, 0, -7), *got.From)
			},
		},
		{
			name:           "성공: range=90d 계산",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			queryString:    "?range=90d",
			expectedStatus: http.StatusOK,
			verifyQuery: func(t *testing.T, got contract.PriceHistoryQuery) {
				require.NotNil(t, got.From)
				assert.Equal(t, fixedNow.AddDate(0, 0, -90), *got.From)
			},
		},
		{
			name:           "성공: range=180d 계산",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			queryString:    "?range=180d",
			expectedStatus: http.StatusOK,
			verifyQuery: func(t *testing.T, got contract.PriceHistoryQuery) {
				require.NotNil(t, got.From)
				assert.Equal(t, fixedNow.AddDate(0, 0, -180), *got.From)
			},
		},
		{
			name:           "성공: range=1y 계산",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			queryString:    "?range=1y",
			expectedStatus: http.StatusOK,
			verifyQuery: func(t *testing.T, got contract.PriceHistoryQuery) {
				require.NotNil(t, got.From)
				assert.Equal(t, fixedNow.AddDate(-1, 0, 0), *got.From)
			},
		},
		{
			name:           "성공: range=all 은 From을 nil로 전달",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			queryString:    "?range=all",
			expectedStatus: http.StatusOK,
			verifyQuery: func(t *testing.T, got contract.PriceHistoryQuery) {
				assert.Nil(t, got.From)
			},
		},
		{
			name:           "실패: task_id 누락 (400)",
			taskIDParam:    "",
			productIDParam: "1001",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id는 필수 항목입니다",
		},
		{
			name:           "실패: product_id 누락 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "   ",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "product_id는 필수 항목입니다",
		},
		{
			name:           "실패: 유효하지 않은 range 파라미터 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			queryString:    "?range=14d",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "유효하지 않은 range 파라미터",
		},
		{
			name:           "실패: 상품 이력 미존재 (404)",
			taskIDParam:    "KURLY",
			productIDParam: "9999",
			historyFn: func(_ context.Context, _ contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error) {
				return nil, contract.ErrPriceHistoryProductNotFound
			},
			expectedStatus: http.StatusNotFound,
			expectedErrMsg: "요청한 상품의 가격 이력을 찾을 수 없습니다",
		},
		{
			name:           "실패: 저장소 InvalidInput 에러 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			historyFn: func(_ context.Context, _ contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error) {
				return nil, apperrors.New(apperrors.InvalidInput, "조회 기간이 유효하지 않습니다")
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "조회 기간이 유효하지 않습니다",
		},
		{
			name:           "실패: 저장소 내부 오류 (500)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			historyFn: func(_ context.Context, _ contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error) {
				return nil, errors.New("unexpected db error")
			},
			expectedStatus: http.StatusInternalServerError,
			expectedErrMsg: "상품 가격 이력을 불러오는 중 오류가 발생했습니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			var capturedQuery contract.PriceHistoryQuery
			reader := &stubPriceHistoryReader{
				historyFn: func(ctx context.Context, query contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error) {
					capturedQuery = query
					if tt.historyFn != nil {
						return tt.historyFn(ctx, query)
					}
					return &contract.ProductHistoryResult{
						Product: contract.ProductSummary{
							TaskID:    query.TaskID,
							ProductID: query.ProductID,
							Name:      "테스트 상품",
						},
					}, nil
				},
			}
			h := NewPriceHistoryHandler(reader)
			h.nowFunc = func() time.Time { return fixedNow }

			rec, c := newJSONContext(t, http.MethodGet, "/api/v1/price-history/KURLY/products/1001"+tt.queryString, nil)
			c.SetParamNames("task_id", "product_id")
			c.SetParamValues(tt.taskIDParam, tt.productIDParam)

			err := h.GetProductHistoryHandler(c)

			if tt.expectedStatus == http.StatusOK {
				require.NoError(t, err)
				assert.Equal(t, http.StatusOK, rec.Code)

				var resp struct {
					ResultCode int                           `json:"result_code"`
					Message    string                        `json:"message"`
					Data       contract.ProductHistoryResult `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				assert.Equal(t, "성공", resp.Message)
				assert.Equal(t, "테스트 상품", resp.Data.Product.Name)

				if tt.verifyQuery != nil {
					tt.verifyQuery(t, capturedQuery)
				}
				return
			}

			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}
