package handler

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/darkkaiser/notify-server/internal/config"
	"github.com/darkkaiser/notify-server/internal/service/api/httputil"
	"github.com/darkkaiser/notify-server/internal/service/api/model/response"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	applog "github.com/darkkaiser/notify-server/pkg/log"
	"github.com/labstack/echo/v4"
)

const componentWatchListHandler = "api.handler.watch_list"

// WatchListInputRequest 상품 URL 또는 코드 입력 요청 본문입니다.
type WatchListInputRequest struct {
	Input string `json:"input" example:"https://www.kurly.com/goods/1001472412"`
}

// WatchListToggleRequest 감시 활성화 상태 변경 요청 본문입니다.
type WatchListToggleRequest struct {
	Enabled *bool `json:"enabled" example:"false"`
}

// ProductPreferencesRequest 상품별 즐겨찾기 설정 변경 요청 본문입니다.
type ProductPreferencesRequest struct {
	IsPinned *bool `json:"is_pinned,omitempty" example:"true"`
}

// AddProductResponse 감시 대상 상품 등록 응답 데이터입니다.
type AddProductResponse struct {
	Item    *contract.WatchListItem  `json:"item"`
	Preview *contract.ProductPreview `json:"preview"`
}

// ToggleProductResponse 상품 감시 상태 변경 응답 데이터입니다.
type ToggleProductResponse struct {
	ProductID string `json:"product_id" example:"1001472412"`
	Enabled   bool   `json:"enabled" example:"false"`
}

// RemoveProductResponse 감시 대상 상품 제거 응답 데이터입니다.
type RemoveProductResponse struct {
	ProductID     string `json:"product_id" example:"1001472412"`
	DeleteHistory bool   `json:"delete_history" example:"false"`
}

// RunCollectionResponse 가격 수집 즉시 실행 요청 응답 데이터입니다.
type RunCollectionResponse struct {
	TaskID         contract.TaskID        `json:"task_id" example:"KURLY"`
	CommandID      contract.TaskCommandID `json:"command_id" example:"WatchProductPrice"`
	AlreadyRunning bool                   `json:"already_running,omitempty" example:"false"`
}

// RefreshProductResponse 단건 상품 실시간 가격 확인 응답 데이터입니다.
type RefreshProductResponse struct {
	ProductID string                     `json:"product_id" example:"1001472412"`
	Updated   bool                       `json:"updated" example:"true"`
	Reason    contract.PriceRecordReason `json:"reason,omitempty" example:"change"`
	Preview   *contract.ProductPreview   `json:"preview"`
}

// WatchListHandler 웹 대시보드에서 감시 대상 상품을 조회·등록·중지·재개·제거하고 즉시 수집을 트리거하는 핸들러입니다.
type WatchListHandler struct {
	appConfig        *config.AppConfig
	store            contract.WatchListStore
	historyReader    contract.PriceHistoryReader
	prefStore        contract.ProductPreferenceStore
	snapshotRecorder contract.PriceSnapshotRecorder
	lookupFunc       contract.ProductLookupFunc
	taskExecutor     contract.TaskExecutor
	statusProvider   contract.TaskStatusProvider
	nowFunc          func() time.Time
}

// NewWatchListHandler WatchListHandler 인스턴스를 생성합니다.
func NewWatchListHandler(
	appConfig *config.AppConfig,
	store contract.WatchListStore,
	lookupFunc contract.ProductLookupFunc,
	taskExecutor contract.TaskExecutor,
) *WatchListHandler {
	if store == nil {
		panic("WatchListStore는 필수입니다")
	}

	h := &WatchListHandler{
		appConfig:    appConfig,
		store:        store,
		lookupFunc:   lookupFunc,
		taskExecutor: taskExecutor,
		nowFunc:      time.Now,
	}
	if hr, ok := store.(contract.PriceHistoryReader); ok {
		h.historyReader = hr
	}
	if sr, ok := store.(contract.PriceSnapshotRecorder); ok {
		h.snapshotRecorder = sr
	}
	if ps, ok := store.(contract.ProductPreferenceStore); ok {
		h.prefStore = ps
	}
	if sp, ok := taskExecutor.(contract.TaskStatusProvider); ok {
		h.statusProvider = sp
	}
	return h
}

// SetProductPreferenceStore 상품별 사용자 설정 저장소를 주입합니다.
func (h *WatchListHandler) SetProductPreferenceStore(prefStore contract.ProductPreferenceStore) {
	h.prefStore = prefStore
}

// SetSnapshotRecorder 단건 실시간 확인 결과를 저장할 PriceSnapshotRecorder를 주입합니다.
func (h *WatchListHandler) SetSnapshotRecorder(recorder contract.PriceSnapshotRecorder) {
	h.snapshotRecorder = recorder
}

// SetTaskStatusProvider 수집 작업 실행 상태를 조회할 TaskStatusProvider를 주입합니다.
func (h *WatchListHandler) SetTaskStatusProvider(provider contract.TaskStatusProvider) {
	h.statusProvider = provider
}

// LookupProductHandler godoc
// @Summary 신규 상품 즉시 검증 및 미리보기 조회
// @Description 마켓컬리 상품 URL 또는 숫자 상품 코드를 즉시 스크래핑하여 상품명, 대표 이미지, 정가·할인가, 판매 상태 및 중복 등록 여부를 반환합니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Accept json
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param request body WatchListInputRequest true "상품 URL 또는 상품 코드"
// @Success 200 {object} response.DataResponse{data=contract.ProductPreview} "상품 미리보기 정보"
// @Failure 400 {object} response.ErrorResponse "잘못된 URL/코드 또는 상품 조회 실패"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 415 {object} response.ErrorResponse "지원하지 않는 Content-Type (application/json 필요)"
// @Failure 503 {object} response.ErrorResponse "상품 조회 기능 비활성화"
// @Router /api/v1/watch-list/{task_id}/lookup [post]
func (h *WatchListHandler) LookupProductHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	if taskID == "" {
		return httputil.NewBadRequestError("task_id는 필수 항목입니다")
	}

	if h.lookupFunc == nil {
		return httputil.NewServiceUnavailableError("상품 즉시 조회 기능이 활성화되지 않았습니다")
	}

	req := new(WatchListInputRequest)
	if err := c.Bind(req); err != nil {
		return httputil.NewBadRequestError("요청 본문 형식이 올바르지 않습니다")
	}

	rawInput := strings.TrimSpace(req.Input)
	if rawInput == "" {
		return httputil.NewBadRequestError("상품 코드 또는 마켓컬리 상품 URL을 입력해주세요")
	}

	preview, err := h.lookupFunc(c.Request().Context(), taskID, rawInput)
	if err != nil {
		if msg, ok := extractInvalidInputMessage(err); ok {
			return httputil.NewBadRequestError(msg)
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id": taskID,
			"input":   rawInput,
			"error":   err,
		}).Warn("상품 즉시 조회 실패")

		return httputil.NewBadRequestError("상품 정보를 불러오지 못했습니다. URL 또는 상품 코드를 다시 확인해주세요")
	}

	if existing, err := h.store.GetWatchItem(c.Request().Context(), taskID, preview.ProductID); err == nil && existing != nil {
		preview.AlreadyInWatch = true
		preview.WatchEnabled = existing.Enabled
	}

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data:       preview,
	})
}

// AddProductHandler godoc
// @Summary 새 감시 대상 상품 등록
// @Description 마켓컬리 상품 페이지를 즉시 검증한 뒤 SQLite 감시 목록에 등록하고 초기 가격 이력을 함께 기록합니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Accept json
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param request body WatchListInputRequest true "상품 URL 또는 상품 코드"
// @Success 201 {object} response.DataResponse{data=AddProductResponse} "감시 상품 등록 완료"
// @Failure 400 {object} response.ErrorResponse "유효하지 않은 입력 또는 판매 종료/미존재 상품"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 409 {object} response.ErrorResponse "이미 감시 목록에 등록된 상품"
// @Failure 415 {object} response.ErrorResponse "지원하지 않는 Content-Type (application/json 필요)"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류"
// @Failure 503 {object} response.ErrorResponse "상품 조회 기능 비활성화"
// @Router /api/v1/watch-list/{task_id}/products [post]
func (h *WatchListHandler) AddProductHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	if taskID == "" {
		return httputil.NewBadRequestError("task_id는 필수 항목입니다")
	}

	if h.lookupFunc == nil {
		return httputil.NewServiceUnavailableError("상품 즉시 조회 기능이 활성화되지 않았습니다")
	}

	req := new(WatchListInputRequest)
	if err := c.Bind(req); err != nil {
		return httputil.NewBadRequestError("요청 본문 형식이 올바르지 않습니다")
	}

	rawInput := strings.TrimSpace(req.Input)
	if rawInput == "" {
		return httputil.NewBadRequestError("상품 코드 또는 마켓컬리 상품 URL을 입력해주세요")
	}

	preview, err := h.lookupFunc(c.Request().Context(), taskID, rawInput)
	if err != nil {
		if msg, ok := extractInvalidInputMessage(err); ok {
			return httputil.NewBadRequestError(msg)
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id": taskID,
			"input":   rawInput,
			"error":   err,
		}).Warn("신규 감시 상품 즉시 검증 실패")

		return httputil.NewBadRequestError("상품 정보를 검증하지 못했습니다. URL 또는 상품 코드를 다시 확인해주세요")
	}

	if preview.IsUnavailable || strings.TrimSpace(preview.Name) == "" {
		return httputil.NewBadRequestError("존재하지 않거나 현재 판매 종료된 상품은 신규 등록할 수 없습니다")
	}

	item, err := h.store.AddWatchItem(c.Request().Context(), taskID, *preview, h.nowFunc().UTC())
	if err != nil {
		if errors.Is(err, contract.ErrWatchListItemAlreadyExists) {
			return echo.NewHTTPError(http.StatusConflict, "이미 감시 목록에 등록된 상품입니다")
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id":    taskID,
			"product_id": preview.ProductID,
			"error":      err,
		}).Error("감시 상품 등록 실패")

		return httputil.NewInternalServerError("감시 상품 등록 중 오류가 발생했습니다")
	}

	applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
		"task_id":    taskID,
		"product_id": item.ProductID,
		"name":       item.Name,
	}).Info("대시보드에서 새 감시 상품 등록 완료")

	return c.JSON(http.StatusCreated, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data: map[string]any{
			"item":    item,
			"preview": preview,
		},
	})
}

// ToggleProductHandler godoc
// @Summary 상품 감시 중지/재개 토글
// @Description 특정 감시 대상 상품의 감시 활성화 상태(true: 감시 중, false: 감시 중지)를 전환합니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Accept json
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param product_id path string true "상품 코드" example(1001472412)
// @Param request body WatchListToggleRequest true "감시 활성화 여부"
// @Success 200 {object} response.DataResponse{data=ToggleProductResponse} "감시 상태 변경 성공"
// @Failure 400 {object} response.ErrorResponse "잘못된 요청"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 404 {object} response.ErrorResponse "감시 목록에 없는 상품"
// @Failure 415 {object} response.ErrorResponse "지원하지 않는 Content-Type (application/json 필요)"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류"
// @Router /api/v1/watch-list/{task_id}/products/{product_id} [patch]
func (h *WatchListHandler) ToggleProductHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	productID := strings.TrimSpace(c.Param("product_id"))
	if taskID == "" || productID == "" {
		return httputil.NewBadRequestError("task_id와 product_id는 필수 항목입니다")
	}

	req := new(WatchListToggleRequest)
	if err := c.Bind(req); err != nil || req.Enabled == nil {
		return httputil.NewBadRequestError("enabled(true/false) 필드는 필수 항목입니다")
	}

	if err := h.store.SetWatchItemEnabled(c.Request().Context(), taskID, productID, *req.Enabled, h.nowFunc().UTC()); err != nil {
		if errors.Is(err, contract.ErrWatchListItemNotFound) {
			return httputil.NewNotFoundError("감시 목록에 등록되지 않은 상품입니다")
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id":    taskID,
			"product_id": productID,
			"enabled":    *req.Enabled,
			"error":      err,
		}).Error("감시 상태 변경 실패")

		return httputil.NewInternalServerError("감시 상태 변경 중 오류가 발생했습니다")
	}

	applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
		"task_id":    taskID,
		"product_id": productID,
		"enabled":    *req.Enabled,
	}).Info("대시보드에서 상품 감시 상태 변경 완료")

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data: map[string]any{
			"product_id": productID,
			"enabled":    *req.Enabled,
		},
	})
}

// RemoveProductHandler godoc
// @Summary 감시 대상 상품 제거
// @Description 감시 목록에서 상품을 제거합니다. `delete_history=true`를 지정하면 과거 가격 변동 이력까지 영구 삭제되며, 기본값(`false`)은 과거 이력을 보존합니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param product_id path string true "상품 코드" example(1001472412)
// @Param delete_history query bool false "과거 가격 이력까지 완전 삭제 여부" default(false)
// @Success 200 {object} response.DataResponse{data=RemoveProductResponse} "감시 상품 제거 완료"
// @Failure 400 {object} response.ErrorResponse "잘못된 파라미터"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 404 {object} response.ErrorResponse "해당 상품 없음"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류"
// @Router /api/v1/watch-list/{task_id}/products/{product_id} [delete]
func (h *WatchListHandler) RemoveProductHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	productID := strings.TrimSpace(c.Param("product_id"))
	if taskID == "" || productID == "" {
		return httputil.NewBadRequestError("task_id와 product_id는 필수 항목입니다")
	}

	deleteHistory := false
	if raw := strings.TrimSpace(c.QueryParam("delete_history")); raw != "" {
		parsed, err := strconv.ParseBool(raw)
		if err != nil {
			return httputil.NewBadRequestError("delete_history는 true 또는 false여야 합니다")
		}
		deleteHistory = parsed
	}

	if err := h.store.RemoveWatchItem(c.Request().Context(), taskID, productID, deleteHistory, h.nowFunc().UTC()); err != nil {
		if errors.Is(err, contract.ErrWatchListItemNotFound) {
			return httputil.NewNotFoundError("해당 상품을 찾을 수 없습니다")
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id":        taskID,
			"product_id":     productID,
			"delete_history": deleteHistory,
			"error":          err,
		}).Error("감시 상품 제거 실패")

		return httputil.NewInternalServerError("감시 상품 제거 중 오류가 발생했습니다")
	}

	applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
		"task_id":        taskID,
		"product_id":     productID,
		"delete_history": deleteHistory,
	}).Info("대시보드에서 감시 상품 제거 완료")

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data: map[string]any{
			"product_id":     productID,
			"delete_history": deleteHistory,
		},
	})
}

// RunCollectionHandler godoc
// @Summary 가격 수집 작업 즉시 실행
// @Description 지정한 Task의 가격 수집 작업을 백그라운드에서 즉시 실행합니다. 가격 변동이 있을 때만 알림이 발송되며, 변동이 없으면 대시보드 데이터만 조용히 최신화됩니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Success 202 {object} response.DataResponse{data=RunCollectionResponse} "가격 수집 작업 시작 수락"
// @Failure 400 {object} response.ErrorResponse "지원하지 않는 Task ID"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 503 {object} response.ErrorResponse "수집 실행 불가"
// @Router /api/v1/watch-list/{task_id}/run [post]
func (h *WatchListHandler) RunCollectionHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	if taskID == "" {
		return httputil.NewBadRequestError("task_id는 필수 항목입니다")
	}

	if h.taskExecutor == nil {
		return httputil.NewServiceUnavailableError("즉시 수집 실행 기능이 활성화되지 않았습니다")
	}

	commandID, notifierID, ok := h.resolveRunTarget(taskID)
	if !ok {
		return httputil.NewBadRequestError("지원하지 않는 수집 대상 Task입니다")
	}

	if h.statusProvider != nil {
		if st := h.statusProvider.GetTaskExecutionStatus(taskID, commandID); st != nil && st.Running {
			return c.JSON(http.StatusAccepted, response.DataResponse{
				ResultCode: 0,
				Message:    "가격 수집 작업이 이미 진행 중입니다. 완료되면 대시보드에 자동 반영됩니다.",
				Data: map[string]any{
					"task_id":         taskID,
					"command_id":      commandID,
					"already_running": true,
				},
			})
		}
	}

	err := h.taskExecutor.Submit(c.Request().Context(), &contract.TaskSubmitRequest{
		TaskID:        taskID,
		CommandID:     commandID,
		NotifierID:    notifierID,
		RunBy:         contract.TaskRunByScheduler,
		NotifyOnStart: false,
	})
	if err != nil {
		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id":    taskID,
			"command_id": commandID,
			"error":      err,
		}).Error("즉시 수집 작업 제출 실패")

		return httputil.NewServiceUnavailableError("수집 작업을 시작할 수 없습니다. 잠시 후 다시 시도해주세요")
	}

	applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
		"task_id":    taskID,
		"command_id": commandID,
	}).Info("대시보드에서 즉시 가격 수집 작업 요청 수락")

	return c.JSON(http.StatusAccepted, response.DataResponse{
		ResultCode: 0,
		Message:    "가격 수집 작업을 시작했습니다. 잠시 후 최신 가격으로 갱신됩니다.",
		Data: map[string]any{
			"task_id":    taskID,
			"command_id": commandID,
		},
	})
}

// RefreshProductHandler godoc
// @Summary 단건 상품 실시간 가격 확인 및 DB 즉시 반영
// @Description 특정 상품을 즉시 스크래핑하여 가격·판매 상태 변동을 DB 이력에 반영합니다. 현재 `KURLY` Task를 지원합니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param product_id path string true "상품 코드" example(1001472412)
// @Success 200 {object} response.DataResponse{data=RefreshProductResponse} "실시간 확인 및 DB 반영 결과"
// @Failure 400 {object} response.ErrorResponse "잘못된 요청 또는 상품 조회 실패"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 404 {object} response.ErrorResponse "존재하지 않는 상품"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류"
// @Failure 503 {object} response.ErrorResponse "기능 비활성화"
// @Router /api/v1/watch-list/{task_id}/products/{product_id}/refresh [post]
func (h *WatchListHandler) RefreshProductHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	productID := strings.TrimSpace(c.Param("product_id"))
	if taskID == "" || productID == "" {
		return httputil.NewBadRequestError("task_id와 product_id는 필수 항목입니다")
	}

	if h.lookupFunc == nil || h.snapshotRecorder == nil {
		return httputil.NewServiceUnavailableError("단건 실시간 반영 기능이 활성화되지 않았습니다")
	}

	ctx := c.Request().Context()

	// 미등록 상품에 대한 불필요한 외부 스크래핑을 방지하기 위해 DB 존재 여부를 먼저 확인합니다.
	if h.historyReader != nil {
		if checker, ok := h.historyReader.(contract.ProductExistenceChecker); ok {
			exists, err := checker.ProductExists(ctx, taskID, productID)
			if err != nil {
				if msg, ok := extractInvalidInputMessage(err); ok {
					return httputil.NewBadRequestError(msg)
				}
				applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
					"task_id":    taskID,
					"product_id": productID,
					"error":      err,
				}).Error("단건 실시간 갱신 전 상품 존재 확인 실패")
				return httputil.NewInternalServerError("상품 정보를 확인하는 중 오류가 발생했습니다")
			}
			if !exists {
				return httputil.NewNotFoundError("해당 상품을 찾을 수 없습니다")
			}
		} else if _, err := h.historyReader.GetProductHistory(ctx, contract.PriceHistoryQuery{
			TaskID:    taskID,
			ProductID: productID,
		}); err != nil {
			if errors.Is(err, contract.ErrPriceHistoryProductNotFound) {
				return httputil.NewNotFoundError("해당 상품을 찾을 수 없습니다")
			}
			if msg, ok := extractInvalidInputMessage(err); ok {
				return httputil.NewBadRequestError(msg)
			}
			applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
				"task_id":    taskID,
				"product_id": productID,
				"error":      err,
			}).Error("단건 실시간 갱신 전 상품 존재 확인 실패")
			return httputil.NewInternalServerError("상품 정보를 확인하는 중 오류가 발생했습니다")
		}
	}

	preview, err := h.lookupFunc(ctx, taskID, productID)
	if err != nil {
		if msg, ok := extractInvalidInputMessage(err); ok {
			return httputil.NewBadRequestError(msg)
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id":    taskID,
			"product_id": productID,
			"error":      err,
		}).Warn("단건 실시간 가격 확인 실패")

		return httputil.NewBadRequestError("상품 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요")
	}

	result, err := h.snapshotRecorder.RecordProductSnapshot(ctx, taskID, contract.ProductSnapshotInput{
		ProductID:       preview.ProductID,
		Name:            preview.Name,
		URL:             preview.URL,
		ImageURL:        preview.ImageURL,
		Price:           preview.Price,
		DiscountedPrice: preview.DiscountedPrice,
		EffectivePrice:  preview.EffectivePrice,
		DiscountRate:    preview.DiscountRate,
		IsUnavailable:   preview.IsUnavailable,
	}, h.nowFunc().UTC())
	if err != nil {
		if errors.Is(err, contract.ErrPriceHistoryProductNotFound) {
			return httputil.NewNotFoundError("이력 저장소에서 해당 상품을 찾을 수 없습니다")
		}
		if msg, ok := extractInvalidInputMessage(err); ok {
			return httputil.NewBadRequestError(msg)
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id":    taskID,
			"product_id": productID,
			"error":      err,
		}).Error("단건 실시간 가격 DB 반영 실패")

		return httputil.NewInternalServerError("실시간 가격을 저장하는 중 오류가 발생했습니다")
	}

	applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
		"task_id":    taskID,
		"product_id": result.ProductID,
		"updated":    result.Updated,
		"reason":     result.Reason,
	}).Info("대시보드에서 단건 실시간 가격 DB 반영 완료")

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data: map[string]any{
			"product_id": result.ProductID,
			"updated":    result.Updated,
			"reason":     result.Reason,
			"preview":    preview,
		},
	})
}

// GetCollectionStatusHandler godoc
// @Summary 가격 수집 작업 진행·실패 상태 조회
// @Description 지정한 Task의 현재 수집 실행 여부와 최근 완료 결과(성공·실패 건수, 오류 사유)를 반환합니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Success 200 {object} response.DataResponse{data=contract.TaskExecutionStatus} "수집 실행 상태"
// @Failure 400 {object} response.ErrorResponse "지원하지 않는 Task ID"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Router /api/v1/watch-list/{task_id}/status [get]
func (h *WatchListHandler) GetCollectionStatusHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	if taskID == "" {
		return httputil.NewBadRequestError("task_id는 필수 항목입니다")
	}

	commandID, _, ok := h.resolveRunTarget(taskID)
	if !ok {
		return httputil.NewBadRequestError("지원하지 않는 수집 대상 Task입니다")
	}

	var status *contract.TaskExecutionStatus
	if h.statusProvider != nil {
		status = h.statusProvider.GetTaskExecutionStatus(taskID, commandID)
	}
	if status == nil {
		status = &contract.TaskExecutionStatus{
			TaskID:    taskID,
			CommandID: commandID,
			Running:   false,
			Status:    contract.TaskRunStatusIdle,
		}
	}

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data:       status,
	})
}

// UpdateProductPreferencesHandler godoc
// @Summary 상품별 즐겨찾기 설정 변경
// @Description 특정 상품의 즐겨찾기 고정 여부(`is_pinned`)를 저장하거나 해제합니다. (세션 쿠키 인증 필요)
// @Tags Watch List
// @Accept json
// @Produce json
// @Param task_id path string true "Task ID (예: KURLY)" example(KURLY)
// @Param product_id path string true "상품 코드" example(1001472412)
// @Param request body ProductPreferencesRequest true "즐겨찾기 설정"
// @Success 200 {object} response.DataResponse{data=contract.ProductPreferences} "저장된 상품 사용자 설정"
// @Failure 400 {object} response.ErrorResponse "잘못된 요청 또는 유효성 검증 실패"
// @Failure 401 {object} response.ErrorResponse "인증 필요"
// @Failure 404 {object} response.ErrorResponse "존재하지 않는 상품"
// @Failure 415 {object} response.ErrorResponse "지원하지 않는 Content-Type (application/json 필요)"
// @Failure 500 {object} response.ErrorResponse "서버 내부 오류"
// @Failure 503 {object} response.ErrorResponse "설정 저장 기능 비활성화"
// @Router /api/v1/watch-list/{task_id}/products/{product_id}/preferences [patch]
func (h *WatchListHandler) UpdateProductPreferencesHandler(c echo.Context) error {
	taskID := contract.TaskID(strings.ToUpper(strings.TrimSpace(c.Param("task_id"))))
	productID := strings.TrimSpace(c.Param("product_id"))
	if taskID == "" || productID == "" {
		return httputil.NewBadRequestError("task_id와 product_id는 필수 항목입니다")
	}

	if h.prefStore == nil {
		return httputil.NewServiceUnavailableError("상품 사용자 설정 저장 기능이 활성화되지 않았습니다")
	}

	req := new(ProductPreferencesRequest)
	if err := c.Bind(req); err != nil {
		return httputil.NewBadRequestError("요청 본문 형식이 올바르지 않습니다")
	}
	if req.IsPinned == nil {
		return httputil.NewBadRequestError("is_pinned 값을 입력해주세요")
	}

	prefs, err := h.prefStore.UpdateProductPreferences(c.Request().Context(), taskID, productID, contract.ProductPreferencesUpdate{
		IsPinned: req.IsPinned,
	}, h.nowFunc().UTC())
	if err != nil {
		if errors.Is(err, contract.ErrPriceHistoryProductNotFound) {
			return httputil.NewNotFoundError("해당 상품을 찾을 수 없습니다")
		}
		if msg, ok := extractInvalidInputMessage(err); ok {
			return httputil.NewBadRequestError(msg)
		}

		applog.WithComponentAndFields(componentWatchListHandler, applog.Fields{
			"task_id":    taskID,
			"product_id": productID,
			"error":      err,
		}).Error("상품 사용자 설정 저장 실패")

		return httputil.NewInternalServerError("상품 설정 저장 중 오류가 발생했습니다")
	}

	return c.JSON(http.StatusOK, response.DataResponse{
		ResultCode: 0,
		Message:    "성공",
		Data:       prefs,
	})
}

func (h *WatchListHandler) resolveRunTarget(taskID contract.TaskID) (contract.TaskCommandID, contract.NotifierID, bool) {
	if taskID != "KURLY" {
		return "", "", false
	}

	commandID := contract.TaskCommandID("WatchProductPrice")
	var notifierID contract.NotifierID

	if h.appConfig != nil {
		notifierID = contract.NotifierID(h.appConfig.Notifier.DefaultNotifierID)
		for _, t := range h.appConfig.Tasks {
			if contract.TaskID(t.ID) != taskID {
				continue
			}
			for _, cmd := range t.Commands {
				if contract.TaskCommandID(cmd.ID) == commandID && strings.TrimSpace(cmd.DefaultNotifierID) != "" {
					notifierID = contract.NotifierID(cmd.DefaultNotifierID)
					break
				}
			}
		}
	}

	return commandID, notifierID, true
}
