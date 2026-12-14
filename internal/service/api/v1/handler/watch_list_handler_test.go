package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/darkkaiser/notify-server/internal/config"
	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// =============================================================================
// Stubs
// =============================================================================

type stubWatchListStore struct {
	getFn    func(ctx context.Context, taskID contract.TaskID, productID string) (*contract.WatchListItem, error)
	addFn    func(ctx context.Context, taskID contract.TaskID, preview contract.ProductPreview, now time.Time) (*contract.WatchListItem, error)
	toggleFn func(ctx context.Context, taskID contract.TaskID, productID string, enabled bool, now time.Time) error
	removeFn func(ctx context.Context, taskID contract.TaskID, productID string, deleteHistory bool, now time.Time) error
}

func (s *stubWatchListStore) HasImportedCSV(_ context.Context, _ contract.TaskID) (bool, error) {
	return true, nil
}

func (s *stubWatchListStore) ImportInitialItems(_ context.Context, _ contract.TaskID, _ []contract.WatchListItem, _ time.Time) (int, error) {
	return 0, nil
}

func (s *stubWatchListStore) ListWatchItems(_ context.Context, _ contract.TaskID) ([]contract.WatchListItem, error) {
	return nil, nil
}

func (s *stubWatchListStore) GetWatchItem(ctx context.Context, taskID contract.TaskID, productID string) (*contract.WatchListItem, error) {
	if s.getFn != nil {
		return s.getFn(ctx, taskID, productID)
	}
	return nil, nil
}

func (s *stubWatchListStore) AddWatchItem(ctx context.Context, taskID contract.TaskID, preview contract.ProductPreview, now time.Time) (*contract.WatchListItem, error) {
	if s.addFn != nil {
		return s.addFn(ctx, taskID, preview, now)
	}
	return &contract.WatchListItem{
		TaskID:    taskID,
		ProductID: preview.ProductID,
		Name:      preview.Name,
		Enabled:   true,
		CreatedAt: now,
		UpdatedAt: now,
	}, nil
}

func (s *stubWatchListStore) SetWatchItemEnabled(ctx context.Context, taskID contract.TaskID, productID string, enabled bool, now time.Time) error {
	if s.toggleFn != nil {
		return s.toggleFn(ctx, taskID, productID, enabled, now)
	}
	return nil
}

func (s *stubWatchListStore) RemoveWatchItem(ctx context.Context, taskID contract.TaskID, productID string, deleteHistory bool, now time.Time) error {
	if s.removeFn != nil {
		return s.removeFn(ctx, taskID, productID, deleteHistory, now)
	}
	return nil
}

type stubTaskExecutor struct {
	submitFn  func(ctx context.Context, req *contract.TaskSubmitRequest) error
	submitted []*contract.TaskSubmitRequest
}

func (s *stubTaskExecutor) Submit(ctx context.Context, req *contract.TaskSubmitRequest) error {
	s.submitted = append(s.submitted, req)
	if s.submitFn != nil {
		return s.submitFn(ctx, req)
	}
	return nil
}

func (s *stubTaskExecutor) Cancel(_ contract.TaskInstanceID) error {
	return nil
}

func samplePreview() *contract.ProductPreview {
	return &contract.ProductPreview{
		ProductID:       "1001472412",
		Name:            "[풀무원] 직화제육볶음 양념소스",
		URL:             "https://www.kurly.com/goods/1001472412",
		ImageURL:        "https://img-cf.kurly.com/sample.jpg",
		Price:           2780,
		DiscountedPrice: 1980,
		EffectivePrice:  1980,
		DiscountRate:    28,
	}
}

// =============================================================================
// NewWatchListHandler Tests
// =============================================================================

func TestNewWatchListHandler(t *testing.T) {
	t.Parallel()

	t.Run("성공: 필수 store만으로 핸들러 생성 (선택 의존성 nil 허용)", func(t *testing.T) {
		t.Parallel()

		store := &stubWatchListStore{}
		h := NewWatchListHandler(nil, store, nil, nil)
		require.NotNil(t, h)
		assert.Equal(t, store, h.store)
		assert.NotNil(t, h.nowFunc)
	})

	t.Run("실패: WatchListStore가 nil인 경우 Panic", func(t *testing.T) {
		t.Parallel()

		assert.PanicsWithValue(t, "WatchListStore는 필수입니다", func() {
			NewWatchListHandler(nil, nil, nil, nil)
		})
	})
}

// =============================================================================
// LookupProductHandler Tests
// =============================================================================

func TestWatchListHandler_LookupProductHandler(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name           string
		taskIDParam    string
		reqBody        any
		lookupFn       contract.ProductLookupFunc
		getWatchFn     func(ctx context.Context, taskID contract.TaskID, productID string) (*contract.WatchListItem, error)
		expectedStatus int
		expectedErrMsg string
		verifyPreview  func(t *testing.T, preview contract.ProductPreview)
	}{
		{
			name:        "성공: 신규 상품 미리보기 조회 (미등록)",
			taskIDParam: "kurly",
			reqBody:     WatchListInputRequest{Input: "  https://www.kurly.com/goods/1001472412  "},
			lookupFn: func(_ context.Context, taskID contract.TaskID, raw string) (*contract.ProductPreview, error) {
				assert.Equal(t, contract.TaskID("KURLY"), taskID)
				assert.Equal(t, "https://www.kurly.com/goods/1001472412", raw)
				return samplePreview(), nil
			},
			expectedStatus: http.StatusOK,
			verifyPreview: func(t *testing.T, p contract.ProductPreview) {
				assert.Equal(t, "1001472412", p.ProductID)
				assert.False(t, p.AlreadyInWatch)
				assert.False(t, p.WatchEnabled)
			},
		},
		{
			name:        "성공: 이미 감시 목록에 등록된 상품 조회 시 등록·활성화 상태 반영",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			getWatchFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.WatchListItem, error) {
				return &contract.WatchListItem{
					TaskID:    "KURLY",
					ProductID: "1001472412",
					Enabled:   true,
				}, nil
			},
			expectedStatus: http.StatusOK,
			verifyPreview: func(t *testing.T, p contract.ProductPreview) {
				assert.True(t, p.AlreadyInWatch)
				assert.True(t, p.WatchEnabled)
			},
		},
		{
			name:        "실패: task_id 누락 (400)",
			taskIDParam: "",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id는 필수 항목입니다",
		},
		{
			name:           "실패: lookupFunc 비활성화 (503)",
			taskIDParam:    "KURLY",
			reqBody:        WatchListInputRequest{Input: "1001472412"},
			lookupFn:       nil,
			expectedStatus: http.StatusServiceUnavailable,
			expectedErrMsg: "상품 즉시 조회 기능이 활성화되지 않았습니다",
		},
		{
			name:        "실패: 잘못된 JSON 본문 (400)",
			taskIDParam: "KURLY",
			reqBody:     `{bad-json`,
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "요청 본문 형식이 올바르지 않습니다",
		},
		{
			name:        "실패: input 누락/공백 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "   "},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "상품 코드 또는 마켓컬리 상품 URL을 입력해주세요",
		},
		{
			name:        "실패: lookupFunc InvalidInput 에러 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "not-a-valid-url"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return nil, apperrors.New(apperrors.InvalidInput, "올바른 마켓컬리 상품 코드가 아닙니다")
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "올바른 마켓컬리 상품 코드가 아닙니다",
		},
		{
			name:        "실패: lookupFunc 외부 조회 오류 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return nil, errors.New("connection timeout")
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "상품 정보를 불러오지 못했습니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			store := &stubWatchListStore{getFn: tt.getWatchFn}
			h := NewWatchListHandler(nil, store, tt.lookupFn, nil)

			rec, c := newJSONContext(t, http.MethodPost, "/api/v1/watch-list/KURLY/lookup", tt.reqBody)
			c.SetParamNames("task_id")
			c.SetParamValues(tt.taskIDParam)

			err := h.LookupProductHandler(c)

			if tt.expectedStatus == http.StatusOK {
				require.NoError(t, err)
				assert.Equal(t, http.StatusOK, rec.Code)

				var resp struct {
					ResultCode int                     `json:"result_code"`
					Message    string                  `json:"message"`
					Data       contract.ProductPreview `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				if tt.verifyPreview != nil {
					tt.verifyPreview(t, resp.Data)
				}
				return
			}

			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}

// =============================================================================
// AddProductHandler Tests
// =============================================================================

func TestWatchListHandler_AddProductHandler(t *testing.T) {
	t.Parallel()

	fixedNow := time.Date(2026, 6, 15, 12, 0, 0, 0, time.UTC)

	tests := []struct {
		name           string
		taskIDParam    string
		reqBody        any
		lookupFn       contract.ProductLookupFunc
		addFn          func(ctx context.Context, taskID contract.TaskID, preview contract.ProductPreview, now time.Time) (*contract.WatchListItem, error)
		expectedStatus int
		expectedErrMsg string
	}{
		{
			name:        "성공: 신규 감시 상품 등록 (201 Created)",
			taskIDParam: "kurly",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			addFn: func(_ context.Context, taskID contract.TaskID, preview contract.ProductPreview, now time.Time) (*contract.WatchListItem, error) {
				assert.Equal(t, contract.TaskID("KURLY"), taskID)
				assert.Equal(t, fixedNow, now)
				return &contract.WatchListItem{
					TaskID:    taskID,
					ProductID: preview.ProductID,
					Name:      preview.Name,
					Enabled:   true,
					CreatedAt: now,
					UpdatedAt: now,
				}, nil
			},
			expectedStatus: http.StatusCreated,
		},
		{
			name:        "실패: task_id 누락 (400)",
			taskIDParam: "",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id는 필수 항목입니다",
		},
		{
			name:           "실패: lookupFunc 비활성화 (503)",
			taskIDParam:    "KURLY",
			reqBody:        WatchListInputRequest{Input: "1001472412"},
			lookupFn:       nil,
			expectedStatus: http.StatusServiceUnavailable,
			expectedErrMsg: "상품 즉시 조회 기능이 활성화되지 않았습니다",
		},
		{
			name:        "실패: 잘못된 JSON 본문 (400)",
			taskIDParam: "KURLY",
			reqBody:     `{bad-json`,
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "요청 본문 형식이 올바르지 않습니다",
		},
		{
			name:        "실패: input 누락 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: ""},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "상품 코드 또는 마켓컬리 상품 URL을 입력해주세요",
		},
		{
			name:        "실패: lookupFunc InvalidInput 에러 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "abc"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return nil, apperrors.New(apperrors.InvalidInput, "상품 코드는 숫자여야 합니다")
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "상품 코드는 숫자여야 합니다",
		},
		{
			name:        "실패: lookupFunc 검증 실패 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return nil, errors.New("http 502")
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "상품 정보를 검증하지 못했습니다",
		},
		{
			name:        "실패: 판매 종료 상품 등록 거부 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "9999"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				p := samplePreview()
				p.IsUnavailable = true
				return p, nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "판매 종료된 상품은 신규 등록할 수 없습니다",
		},
		{
			name:        "실패: 상품명이 비어 있는 경우 등록 거부 (400)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "9999"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				p := samplePreview()
				p.Name = "   "
				return p, nil
			},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "판매 종료된 상품은 신규 등록할 수 없습니다",
		},
		{
			name:        "실패: 이미 등록된 상품 중복 등록 (409)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			addFn: func(_ context.Context, _ contract.TaskID, _ contract.ProductPreview, _ time.Time) (*contract.WatchListItem, error) {
				return nil, contract.ErrWatchListItemAlreadyExists
			},
			expectedStatus: http.StatusConflict,
			expectedErrMsg: "이미 감시 목록에 등록된 상품입니다",
		},
		{
			name:        "실패: 저장소 내부 오류 (500)",
			taskIDParam: "KURLY",
			reqBody:     WatchListInputRequest{Input: "1001472412"},
			lookupFn: func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
				return samplePreview(), nil
			},
			addFn: func(_ context.Context, _ contract.TaskID, _ contract.ProductPreview, _ time.Time) (*contract.WatchListItem, error) {
				return nil, errors.New("disk full")
			},
			expectedStatus: http.StatusInternalServerError,
			expectedErrMsg: "감시 상품 등록 중 오류가 발생했습니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			store := &stubWatchListStore{addFn: tt.addFn}
			h := NewWatchListHandler(nil, store, tt.lookupFn, nil)
			h.nowFunc = func() time.Time { return fixedNow }

			rec, c := newJSONContext(t, http.MethodPost, "/api/v1/watch-list/KURLY/products", tt.reqBody)
			c.SetParamNames("task_id")
			c.SetParamValues(tt.taskIDParam)

			err := h.AddProductHandler(c)

			if tt.expectedStatus == http.StatusCreated {
				require.NoError(t, err)
				assert.Equal(t, http.StatusCreated, rec.Code)

				var resp struct {
					ResultCode int `json:"result_code"`
					Data       struct {
						Item    contract.WatchListItem  `json:"item"`
						Preview contract.ProductPreview `json:"preview"`
					} `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				assert.Equal(t, "1001472412", resp.Data.Item.ProductID)
				assert.Equal(t, "1001472412", resp.Data.Preview.ProductID)
				return
			}

			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}

// =============================================================================
// ToggleProductHandler Tests
// =============================================================================

func TestWatchListHandler_ToggleProductHandler(t *testing.T) {
	t.Parallel()

	fixedNow := time.Date(2026, 6, 15, 12, 0, 0, 0, time.UTC)
	boolPtr := func(v bool) *bool { return &v }

	tests := []struct {
		name           string
		taskIDParam    string
		productIDParam string
		reqBody        any
		toggleFn       func(ctx context.Context, taskID contract.TaskID, productID string, enabled bool, now time.Time) error
		expectedStatus int
		expectedErrMsg string
		expectedEnable bool
	}{
		{
			name:           "성공: 감시 중지 (enabled=false)",
			taskIDParam:    "kurly",
			productIDParam: " 1001 ",
			reqBody:        WatchListToggleRequest{Enabled: boolPtr(false)},
			toggleFn: func(_ context.Context, taskID contract.TaskID, productID string, enabled bool, now time.Time) error {
				assert.Equal(t, contract.TaskID("KURLY"), taskID)
				assert.Equal(t, "1001", productID)
				assert.False(t, enabled)
				assert.Equal(t, fixedNow, now)
				return nil
			},
			expectedStatus: http.StatusOK,
			expectedEnable: false,
		},
		{
			name:           "성공: 감시 재개 (enabled=true)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			reqBody:        WatchListToggleRequest{Enabled: boolPtr(true)},
			expectedStatus: http.StatusOK,
			expectedEnable: true,
		},
		{
			name:           "실패: task_id 누락 (400)",
			taskIDParam:    "",
			productIDParam: "1001",
			reqBody:        WatchListToggleRequest{Enabled: boolPtr(false)},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id와 product_id는 필수 항목입니다",
		},
		{
			name:           "실패: product_id 누락 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "  ",
			reqBody:        WatchListToggleRequest{Enabled: boolPtr(false)},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id와 product_id는 필수 항목입니다",
		},
		{
			name:           "실패: 잘못된 JSON 본문 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			reqBody:        `{bad-json`,
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "enabled(true/false) 필드는 필수 항목입니다",
		},
		{
			name:           "실패: enabled 필드 누락 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			reqBody:        map[string]any{},
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "enabled(true/false) 필드는 필수 항목입니다",
		},
		{
			name:           "실패: 감시 목록 미등록 상품 (404)",
			taskIDParam:    "KURLY",
			productIDParam: "9999",
			reqBody:        WatchListToggleRequest{Enabled: boolPtr(false)},
			toggleFn: func(_ context.Context, _ contract.TaskID, _ string, _ bool, _ time.Time) error {
				return contract.ErrWatchListItemNotFound
			},
			expectedStatus: http.StatusNotFound,
			expectedErrMsg: "감시 목록에 등록되지 않은 상품입니다",
		},
		{
			name:           "실패: 저장소 내부 오류 (500)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			reqBody:        WatchListToggleRequest{Enabled: boolPtr(false)},
			toggleFn: func(_ context.Context, _ contract.TaskID, _ string, _ bool, _ time.Time) error {
				return errors.New("write error")
			},
			expectedStatus: http.StatusInternalServerError,
			expectedErrMsg: "감시 상태 변경 중 오류가 발생했습니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			store := &stubWatchListStore{toggleFn: tt.toggleFn}
			h := NewWatchListHandler(nil, store, nil, nil)
			h.nowFunc = func() time.Time { return fixedNow }

			rec, c := newJSONContext(t, http.MethodPatch, "/api/v1/watch-list/KURLY/products/1001", tt.reqBody)
			c.SetParamNames("task_id", "product_id")
			c.SetParamValues(tt.taskIDParam, tt.productIDParam)

			err := h.ToggleProductHandler(c)

			if tt.expectedStatus == http.StatusOK {
				require.NoError(t, err)
				assert.Equal(t, http.StatusOK, rec.Code)

				var resp struct {
					ResultCode int `json:"result_code"`
					Data       struct {
						ProductID string `json:"product_id"`
						Enabled   bool   `json:"enabled"`
					} `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				assert.Equal(t, "1001", resp.Data.ProductID)
				assert.Equal(t, tt.expectedEnable, resp.Data.Enabled)
				return
			}

			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}

// =============================================================================
// RemoveProductHandler Tests
// =============================================================================

func TestWatchListHandler_RemoveProductHandler(t *testing.T) {
	t.Parallel()

	fixedNow := time.Date(2026, 6, 15, 12, 0, 0, 0, time.UTC)

	tests := []struct {
		name               string
		taskIDParam        string
		productIDParam     string
		queryString        string
		removeFn           func(ctx context.Context, taskID contract.TaskID, productID string, deleteHistory bool, now time.Time) error
		expectedStatus     int
		expectedErrMsg     string
		expectedDelHistory bool
	}{
		{
			name:           "성공: delete_history 생략 시 기본 false로 제거",
			taskIDParam:    "kurly",
			productIDParam: " 1001 ",
			removeFn: func(_ context.Context, taskID contract.TaskID, productID string, deleteHistory bool, now time.Time) error {
				assert.Equal(t, contract.TaskID("KURLY"), taskID)
				assert.Equal(t, "1001", productID)
				assert.False(t, deleteHistory)
				assert.Equal(t, fixedNow, now)
				return nil
			},
			expectedStatus:     http.StatusOK,
			expectedDelHistory: false,
		},
		{
			name:               "성공: delete_history=true 로 과거 이력까지 완전 삭제",
			taskIDParam:        "KURLY",
			productIDParam:     "1001",
			queryString:        "?delete_history=true",
			expectedStatus:     http.StatusOK,
			expectedDelHistory: true,
		},
		{
			name:           "실패: task_id 또는 product_id 누락 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id와 product_id는 필수 항목입니다",
		},
		{
			name:           "실패: delete_history 파싱 실패 (400)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			queryString:    "?delete_history=notbool",
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "delete_history는 true 또는 false여야 합니다",
		},
		{
			name:           "실패: 대상 상품 미존재 (404)",
			taskIDParam:    "KURLY",
			productIDParam: "9999",
			removeFn: func(_ context.Context, _ contract.TaskID, _ string, _ bool, _ time.Time) error {
				return contract.ErrWatchListItemNotFound
			},
			expectedStatus: http.StatusNotFound,
			expectedErrMsg: "해당 상품을 찾을 수 없습니다",
		},
		{
			name:           "실패: 저장소 내부 오류 (500)",
			taskIDParam:    "KURLY",
			productIDParam: "1001",
			removeFn: func(_ context.Context, _ contract.TaskID, _ string, _ bool, _ time.Time) error {
				return errors.New("delete failed")
			},
			expectedStatus: http.StatusInternalServerError,
			expectedErrMsg: "감시 상품 제거 중 오류가 발생했습니다",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			store := &stubWatchListStore{removeFn: tt.removeFn}
			h := NewWatchListHandler(nil, store, nil, nil)
			h.nowFunc = func() time.Time { return fixedNow }

			rec, c := newJSONContext(t, http.MethodDelete, "/api/v1/watch-list/KURLY/products/1001"+tt.queryString, nil)
			c.SetParamNames("task_id", "product_id")
			c.SetParamValues(tt.taskIDParam, tt.productIDParam)

			err := h.RemoveProductHandler(c)

			if tt.expectedStatus == http.StatusOK {
				require.NoError(t, err)
				assert.Equal(t, http.StatusOK, rec.Code)

				var resp struct {
					ResultCode int `json:"result_code"`
					Data       struct {
						ProductID     string `json:"product_id"`
						DeleteHistory bool   `json:"delete_history"`
					} `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				assert.Equal(t, "1001", resp.Data.ProductID)
				assert.Equal(t, tt.expectedDelHistory, resp.Data.DeleteHistory)
				return
			}

			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}

// =============================================================================
// RunCollectionHandler Tests
// =============================================================================

func TestWatchListHandler_RunCollectionHandler(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name               string
		appCfg             *config.AppConfig
		taskIDParam        string
		withExecutor       bool
		submitErr          error
		expectedStatus     int
		expectedErrMsg     string
		expectedNotifierID contract.NotifierID
	}{
		{
			name: "성공: Command 전용 DefaultNotifierID 우선 적용 및 스케줄러 모드 제출 (202)",
			appCfg: &config.AppConfig{
				Notifier: config.NotifierConfig{DefaultNotifierID: "global-tg"},
				Tasks: []config.TaskConfig{
					{
						ID: "OTHER",
						Commands: []config.CommandConfig{
							{ID: "WatchProductPrice", DefaultNotifierID: "other-tg"},
						},
					},
					{
						ID: "KURLY",
						Commands: []config.CommandConfig{
							{ID: "WatchProductPrice", DefaultNotifierID: "kurly-tg"},
						},
					},
				},
			},
			taskIDParam:        "kurly",
			withExecutor:       true,
			expectedStatus:     http.StatusAccepted,
			expectedNotifierID: contract.NotifierID("kurly-tg"),
		},
		{
			name: "성공: Command NotifierID 미설정 시 전역 DefaultNotifierID 폴백 (202)",
			appCfg: &config.AppConfig{
				Notifier: config.NotifierConfig{DefaultNotifierID: "global-tg"},
				Tasks: []config.TaskConfig{
					{
						ID: "KURLY",
						Commands: []config.CommandConfig{
							{ID: "WatchProductPrice", DefaultNotifierID: "   "},
						},
					},
				},
			},
			taskIDParam:        "KURLY",
			withExecutor:       true,
			expectedStatus:     http.StatusAccepted,
			expectedNotifierID: contract.NotifierID("global-tg"),
		},
		{
			name:               "성공: appConfig가 nil이어도 KURLY 기본 실행 제출 (202)",
			appCfg:             nil,
			taskIDParam:        "KURLY",
			withExecutor:       true,
			expectedStatus:     http.StatusAccepted,
			expectedNotifierID: "",
		},
		{
			name:           "실패: task_id 누락 (400)",
			taskIDParam:    "",
			withExecutor:   true,
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "task_id는 필수 항목입니다",
		},
		{
			name:           "실패: taskExecutor 비활성화 (503)",
			taskIDParam:    "KURLY",
			withExecutor:   false,
			expectedStatus: http.StatusServiceUnavailable,
			expectedErrMsg: "즉시 수집 실행 기능이 활성화되지 않았습니다",
		},
		{
			name:           "실패: 지원하지 않는 Task ID (400)",
			taskIDParam:    "NAVER",
			withExecutor:   true,
			expectedStatus: http.StatusBadRequest,
			expectedErrMsg: "지원하지 않는 수집 대상 Task입니다",
		},
		{
			name:           "실패: taskExecutor.Submit 오류 (503)",
			taskIDParam:    "KURLY",
			withExecutor:   true,
			submitErr:      errors.New("queue is full"),
			expectedStatus: http.StatusServiceUnavailable,
			expectedErrMsg: "수집 작업을 시작할 수 없습니다: queue is full",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			var executor contract.TaskExecutor
			var stubExec *stubTaskExecutor
			if tt.withExecutor {
				stubExec = &stubTaskExecutor{
					submitFn: func(_ context.Context, _ *contract.TaskSubmitRequest) error {
						return tt.submitErr
					},
				}
				executor = stubExec
			}

			h := NewWatchListHandler(tt.appCfg, &stubWatchListStore{}, nil, executor)

			rec, c := newJSONContext(t, http.MethodPost, "/api/v1/watch-list/KURLY/run", nil)
			c.SetParamNames("task_id")
			c.SetParamValues(tt.taskIDParam)

			err := h.RunCollectionHandler(c)

			if tt.expectedStatus == http.StatusAccepted {
				require.NoError(t, err)
				assert.Equal(t, http.StatusAccepted, rec.Code)

				require.Len(t, stubExec.submitted, 1)
				submitted := stubExec.submitted[0]
				assert.Equal(t, contract.TaskID("KURLY"), submitted.TaskID)
				assert.Equal(t, contract.TaskCommandID("WatchProductPrice"), submitted.CommandID)
				assert.Equal(t, tt.expectedNotifierID, submitted.NotifierID)
				assert.Equal(t, contract.TaskRunByScheduler, submitted.RunBy)
				assert.False(t, submitted.NotifyOnStart)

				var resp struct {
					ResultCode int               `json:"result_code"`
					Data       map[string]string `json:"data"`
				}
				require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
				assert.Equal(t, 0, resp.ResultCode)
				assert.Equal(t, "KURLY", resp.Data["task_id"])
				assert.Equal(t, "WatchProductPrice", resp.Data["command_id"])
				return
			}

			assertHTTPError(t, err, tt.expectedStatus, tt.expectedErrMsg)
		})
	}
}

type stubSnapshotRecorder struct {
	recordFn func(ctx context.Context, taskID contract.TaskID, item contract.ProductSnapshotInput, recordedAt time.Time) (*contract.PriceSnapshotRecordResult, error)
}

func (s *stubSnapshotRecorder) RecordProductSnapshot(ctx context.Context, taskID contract.TaskID, item contract.ProductSnapshotInput, recordedAt time.Time) (*contract.PriceSnapshotRecordResult, error) {
	if s.recordFn != nil {
		return s.recordFn(ctx, taskID, item, recordedAt)
	}
	return &contract.PriceSnapshotRecordResult{ProductID: item.ProductID, Updated: true, Reason: contract.PriceRecordReasonChange}, nil
}

type stubTaskStatusProvider struct {
	status *contract.TaskExecutionStatus
}

func (s *stubTaskStatusProvider) GetTaskExecutionStatus(_ contract.TaskID, _ contract.TaskCommandID) *contract.TaskExecutionStatus {
	return s.status
}

func TestWatchListHandler_RefreshProductHandler(t *testing.T) {
	t.Parallel()

	fixedNow := time.Date(2026, 6, 15, 12, 0, 0, 0, time.UTC)

	t.Run("성공: 단건 실시간 확인 및 DB 반영", func(t *testing.T) {
		t.Parallel()

		h := NewWatchListHandler(nil, &stubWatchListStore{}, func(_ context.Context, taskID contract.TaskID, raw string) (*contract.ProductPreview, error) {
			assert.Equal(t, contract.TaskID("KURLY"), taskID)
			assert.Equal(t, "1001472412", raw)
			return samplePreview(), nil
		}, nil)
		h.nowFunc = func() time.Time { return fixedNow }
		h.SetSnapshotRecorder(&stubSnapshotRecorder{
			recordFn: func(_ context.Context, taskID contract.TaskID, item contract.ProductSnapshotInput, recordedAt time.Time) (*contract.PriceSnapshotRecordResult, error) {
				assert.Equal(t, contract.TaskID("KURLY"), taskID)
				assert.Equal(t, "1001472412", item.ProductID)
				assert.Equal(t, 1980, item.EffectivePrice)
				assert.Equal(t, fixedNow, recordedAt)
				return &contract.PriceSnapshotRecordResult{ProductID: item.ProductID, Updated: true, Reason: contract.PriceRecordReasonChange}, nil
			},
		})

		rec, c := newJSONContext(t, http.MethodPost, "/api/v1/watch-list/KURLY/products/1001472412/refresh", nil)
		c.SetParamNames("task_id", "product_id")
		c.SetParamValues("kurly", "1001472412")

		err := h.RefreshProductHandler(c)
		require.NoError(t, err)
		assert.Equal(t, http.StatusOK, rec.Code)

		var resp struct {
			ResultCode int `json:"result_code"`
			Data       struct {
				ProductID string                     `json:"product_id"`
				Updated   bool                       `json:"updated"`
				Reason    contract.PriceRecordReason `json:"reason"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		assert.Equal(t, 0, resp.ResultCode)
		assert.Equal(t, "1001472412", resp.Data.ProductID)
		assert.True(t, resp.Data.Updated)
		assert.Equal(t, contract.PriceRecordReasonChange, resp.Data.Reason)
	})

	t.Run("실패: snapshotRecorder 미주입 (503)", func(t *testing.T) {
		t.Parallel()

		h := NewWatchListHandler(nil, &stubWatchListStore{}, func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
			return samplePreview(), nil
		}, nil)
		_, c := newJSONContext(t, http.MethodPost, "/api/v1/watch-list/KURLY/products/1001/refresh", nil)
		c.SetParamNames("task_id", "product_id")
		c.SetParamValues("KURLY", "1001")

		err := h.RefreshProductHandler(c)
		assertHTTPError(t, err, http.StatusServiceUnavailable, "단건 실시간 반영 기능이 활성화되지 않았습니다")
	})

	t.Run("실패: 저장소에 없는 상품 (404)", func(t *testing.T) {
		t.Parallel()

		h := NewWatchListHandler(nil, &stubWatchListStore{}, func(_ context.Context, _ contract.TaskID, _ string) (*contract.ProductPreview, error) {
			return samplePreview(), nil
		}, nil)
		h.SetSnapshotRecorder(&stubSnapshotRecorder{
			recordFn: func(_ context.Context, _ contract.TaskID, _ contract.ProductSnapshotInput, _ time.Time) (*contract.PriceSnapshotRecordResult, error) {
				return nil, contract.ErrPriceHistoryProductNotFound
			},
		})
		_, c := newJSONContext(t, http.MethodPost, "/api/v1/watch-list/KURLY/products/9999/refresh", nil)
		c.SetParamNames("task_id", "product_id")
		c.SetParamValues("KURLY", "9999")

		err := h.RefreshProductHandler(c)
		assertHTTPError(t, err, http.StatusNotFound, "이력 저장소에서 해당 상품을 찾을 수 없습니다")
	})
}

func TestWatchListHandler_GetCollectionStatusHandler(t *testing.T) {
	t.Parallel()

	t.Run("성공: 수집 진행·실패 상태 반환", func(t *testing.T) {
		t.Parallel()

		h := NewWatchListHandler(nil, &stubWatchListStore{}, nil, nil)
		h.SetTaskStatusProvider(&stubTaskStatusProvider{
			status: &contract.TaskExecutionStatus{
				TaskID:       "KURLY",
				CommandID:    "WatchProductPrice",
				Running:      false,
				Status:       contract.TaskRunStatusPartialFailure,
				TotalCount:   10,
				SuccessCount: 8,
				FailCount:    2,
				FailedItems:  []string{"상품A", "상품B"},
			},
		})

		rec, c := newJSONContext(t, http.MethodGet, "/api/v1/watch-list/KURLY/status", nil)
		c.SetParamNames("task_id")
		c.SetParamValues("kurly")

		err := h.GetCollectionStatusHandler(c)
		require.NoError(t, err)
		assert.Equal(t, http.StatusOK, rec.Code)

		var resp struct {
			ResultCode int                          `json:"result_code"`
			Data       contract.TaskExecutionStatus `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		assert.Equal(t, contract.TaskRunStatusPartialFailure, resp.Data.Status)
		assert.Equal(t, 8, resp.Data.SuccessCount)
		assert.Equal(t, 2, resp.Data.FailCount)
		assert.Equal(t, []string{"상품A", "상품B"}, resp.Data.FailedItems)
	})

	t.Run("성공: 이미 실행 중인 경우 RunCollectionHandler 중복 제출 방지", func(t *testing.T) {
		t.Parallel()

		stubExec := &stubTaskExecutor{}
		h := NewWatchListHandler(nil, &stubWatchListStore{}, nil, stubExec)
		h.SetTaskStatusProvider(&stubTaskStatusProvider{
			status: &contract.TaskExecutionStatus{
				TaskID:    "KURLY",
				CommandID: "WatchProductPrice",
				Running:   true,
				Status:    contract.TaskRunStatusRunning,
			},
		})

		rec, c := newJSONContext(t, http.MethodPost, "/api/v1/watch-list/KURLY/run", nil)
		c.SetParamNames("task_id")
		c.SetParamValues("KURLY")

		err := h.RunCollectionHandler(c)
		require.NoError(t, err)
		assert.Equal(t, http.StatusAccepted, rec.Code)
		assert.Empty(t, stubExec.submitted)
		assert.Contains(t, rec.Body.String(), `"already_running":true`)
	})
}

type stubProductPreferenceStore struct {
	updateFn func(ctx context.Context, taskID contract.TaskID, productID string, update contract.ProductPreferencesUpdate, now time.Time) (*contract.ProductPreferences, error)
}

func (s *stubProductPreferenceStore) UpdateProductPreferences(
	ctx context.Context,
	taskID contract.TaskID,
	productID string,
	update contract.ProductPreferencesUpdate,
	now time.Time,
) (*contract.ProductPreferences, error) {
	if s.updateFn != nil {
		return s.updateFn(ctx, taskID, productID, update, now)
	}
	return &contract.ProductPreferences{ProductID: productID}, nil
}

func TestWatchListHandler_UpdateProductPreferencesHandler(t *testing.T) {
	t.Parallel()

	t.Run("성공: 목표가 및 태그 저장", func(t *testing.T) {
		t.Parallel()

		h := NewWatchListHandler(nil, &stubWatchListStore{}, nil, nil)
		h.SetProductPreferenceStore(&stubProductPreferenceStore{
			updateFn: func(_ context.Context, taskID contract.TaskID, productID string, update contract.ProductPreferencesUpdate, _ time.Time) (*contract.ProductPreferences, error) {
				assert.Equal(t, contract.TaskID("KURLY"), taskID)
				assert.Equal(t, "1001", productID)
				require.NotNil(t, update.TargetPrice)
				assert.Equal(t, 12000, *update.TargetPrice)
				require.NotNil(t, update.Tags)
				assert.Equal(t, []string{"유제품", "간식"}, *update.Tags)
				return &contract.ProductPreferences{
					ProductID:   productID,
					TargetPrice: 12000,
					Tags:        []string{"유제품", "간식"},
				}, nil
			},
		})

		rec, c := newJSONContext(t, http.MethodPatch, "/api/v1/watch-list/KURLY/products/1001/preferences", map[string]any{
			"target_price": 12000,
			"tags":         []string{"유제품", "간식"},
		})
		c.SetParamNames("task_id", "product_id")
		c.SetParamValues("kurly", "1001")

		err := h.UpdateProductPreferencesHandler(c)
		require.NoError(t, err)
		assert.Equal(t, http.StatusOK, rec.Code)
		assert.Contains(t, rec.Body.String(), `"target_price":12000`)
	})

	t.Run("실패: target_price, tags, is_pinned 모두 누락 (400)", func(t *testing.T) {
		t.Parallel()

		h := NewWatchListHandler(nil, &stubWatchListStore{}, nil, nil)
		h.SetProductPreferenceStore(&stubProductPreferenceStore{})

		_, c := newJSONContext(t, http.MethodPatch, "/api/v1/watch-list/KURLY/products/1001/preferences", map[string]any{})
		c.SetParamNames("task_id", "product_id")
		c.SetParamValues("KURLY", "1001")

		err := h.UpdateProductPreferencesHandler(c)
		assertHTTPError(t, err, http.StatusBadRequest, "target_price, tags, is_pinned 중 하나 이상을 입력해주세요")
	})

	t.Run("실패: prefStore 미주입 (503)", func(t *testing.T) {
		t.Parallel()

		h := NewWatchListHandler(nil, &stubWatchListStore{}, nil, nil)
		_, c := newJSONContext(t, http.MethodPatch, "/api/v1/watch-list/KURLY/products/1001/preferences", map[string]any{
			"target_price": 1000,
		})
		c.SetParamNames("task_id", "product_id")
		c.SetParamValues("KURLY", "1001")

		err := h.UpdateProductPreferencesHandler(c)
		assertHTTPError(t, err, http.StatusServiceUnavailable, "상품 사용자 설정 저장 기능이 활성화되지 않았습니다")
	})
}
