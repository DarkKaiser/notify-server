package contract

import (
	"context"
	"time"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
)

// ErrPriceHistoryProductNotFound 요청한 상품의 가격 이력을 찾을 수 없을 때 반환하는 에러입니다.
var ErrPriceHistoryProductNotFound = apperrors.New(apperrors.NotFound, "조회 실패: 해당 상품의 가격 이력이 존재하지 않습니다")

// PriceRecordReason 가격 이력이 기록된 사유를 나타냅니다.
type PriceRecordReason string

const (
	// PriceRecordReasonInitial 최초 수집 시 기록된 기준 이력입니다.
	PriceRecordReasonInitial PriceRecordReason = "initial"

	// PriceRecordReasonChange 정가·할인가·할인율·판매 상태 중 하나라도 변동되어 기록된 이력입니다.
	PriceRecordReasonChange PriceRecordReason = "change"

	// PriceRecordReasonHeartbeat 변동은 없으나 일별(KST) 기준선 유지를 위해 기록된 이력입니다.
	PriceRecordReasonHeartbeat PriceRecordReason = "heartbeat"
)

// ProductStatusFilter 대시보드 상품 목록 필터 조건입니다.
type ProductStatusFilter string

const (
	// ProductStatusWatched 현재 감시 활성화된 상품만 조회합니다. (기본값)
	ProductStatusWatched ProductStatusFilter = "watched"

	// ProductStatusAll 감시 종료 상품을 포함한 전체 상품을 조회합니다.
	ProductStatusAll ProductStatusFilter = "all"

	// ProductStatusOnSale 현재 감시 중이며 할인 적용 중인 상품만 조회합니다.
	ProductStatusOnSale ProductStatusFilter = "on_sale"

	// ProductStatusLowest 현재 감시 중이며 역대 최저가와 일치하는 상품만 조회합니다.
	ProductStatusLowest ProductStatusFilter = "lowest"

	// ProductStatusUnavailable 현재 감시 중이며 판매 불가(품절/단종) 상태인 상품만 조회합니다.
	ProductStatusUnavailable ProductStatusFilter = "unavailable"

	// ProductStatusUnwatched 감시 목록에서 제외·비활성화된 과거 상품만 조회합니다.
	ProductStatusUnwatched ProductStatusFilter = "unwatched"
)

// ProductSortBy 대시보드 상품 목록 정렬 기준입니다.
type ProductSortBy string

const (
	ProductSortDiscountRate ProductSortBy = "discount_rate"
	ProductSortUpdatedAt    ProductSortBy = "updated_at"
	ProductSortPriceAsc     ProductSortBy = "price_asc"
	ProductSortPriceDesc    ProductSortBy = "price_desc"
	ProductSortName         ProductSortBy = "name"
	ProductSortPriceDrop    ProductSortBy = "price_drop"
	ProductSortLowestGap    ProductSortBy = "lowest_gap"
)

// ProductSnapshotInput 수집 완료 시 이력 저장소에 전달하는 개별 상품 스냅샷입니다.
type ProductSnapshotInput struct {
	ProductID       string
	Name            string
	URL             string
	ImageURL        string
	Price           int
	DiscountedPrice int
	EffectivePrice  int
	DiscountRate    int
	LowestPrice     int       // 기존 스냅샷에서 이월된 역대 최저가 (초기 시딩 보존용)
	LowestPriceAt   time.Time // 기존 스냅샷의 역대 최저가 달성 시각 (UTC)
	IsUnavailable   bool
}

// ProductListFilter 상품 목록 조회 필터 조건입니다.
type ProductListFilter struct {
	TaskID TaskID
	Query  string
	Status ProductStatusFilter
	SortBy ProductSortBy
}

// ProductDashboardSummary 대시보드 상단 요약 KPI 통계 정보입니다.
type ProductDashboardSummary struct {
	TotalWatchedCount int        `json:"total_watched_count"`
	OnSaleCount       int        `json:"on_sale_count"`
	LowestPriceCount  int        `json:"lowest_price_count"`
	UnavailableCount  int        `json:"unavailable_count"`
	UnwatchedCount    int        `json:"unwatched_count"`
	LastCheckedAt     *time.Time `json:"last_checked_at,omitempty"`
}

// ProductSummary 대시보드 상품 목록에 표시되는 상품별 요약 정보입니다.
type ProductSummary struct {
	TaskID             TaskID     `json:"task_id"`
	ProductID          string     `json:"product_id"`
	Name               string     `json:"name"`
	URL                string     `json:"url"`
	ImageURL           string     `json:"image_url,omitempty"`
	Price              int        `json:"price"`
	DiscountedPrice    int        `json:"discounted_price"`
	EffectivePrice     int        `json:"effective_price"`
	DiscountRate       int        `json:"discount_rate"`
	PrevEffectivePrice *int       `json:"prev_effective_price,omitempty"`
	PriceChange        int        `json:"price_change"`
	LowestPrice        int        `json:"lowest_price"`
	LowestPriceAt      *time.Time `json:"lowest_price_at,omitempty"`
	HighestPrice       int        `json:"highest_price"`
	HighestPriceAt     *time.Time `json:"highest_price_at,omitempty"`
	IsUnavailable      bool       `json:"is_unavailable"`
	IsWatched          bool       `json:"is_watched"`
	InWatchList        bool       `json:"in_watch_list"`
	IsLowestNow        bool       `json:"is_lowest_now"`
	TargetPrice        int        `json:"target_price,omitempty"`
	Tags               []string   `json:"tags,omitempty"`
	LastChangedAt      *time.Time `json:"last_changed_at,omitempty"`
	LastRecordedAt     time.Time  `json:"last_recorded_at"`
	LastCheckedAt      time.Time  `json:"last_checked_at"`
}

// ProductListResult 상품 목록 조회 결과입니다.
type ProductListResult struct {
	Summary  ProductDashboardSummary `json:"summary"`
	Products []ProductSummary        `json:"products"`
}

// PriceHistoryQuery 특정 상품의 기간별 가격 이력 조회 조건입니다.
type PriceHistoryQuery struct {
	TaskID    TaskID
	ProductID string
	From      *time.Time // nil이면 전체 기간 시작부터 조회
	To        *time.Time // nil이면 현재 시점까지 조회
}

// PriceHistoryPoint 특정 시점의 가격 이력 데이터 포인트입니다.
type PriceHistoryPoint struct {
	RecordedAt      time.Time         `json:"recorded_at"`
	Price           int               `json:"price"`
	DiscountedPrice int               `json:"discounted_price"`
	EffectivePrice  int               `json:"effective_price"`
	DiscountRate    int               `json:"discount_rate"`
	IsUnavailable   bool              `json:"is_unavailable"`
	Reason          PriceRecordReason `json:"reason"`
}

// PricePeriodStats 선택 기간 내 가격 통계 정보입니다.
type PricePeriodStats struct {
	MinPrice    int `json:"min_price"`
	MaxPrice    int `json:"max_price"`
	AvgPrice    int `json:"avg_price"`
	ChangeCount int `json:"change_count"`
}

// ProductHistoryResult 특정 상품의 상세 정보 및 시계열 가격 이력 조회 결과입니다.
type ProductHistoryResult struct {
	Product     ProductSummary      `json:"product"`
	PeriodStats PricePeriodStats    `json:"period_stats"`
	Baseline    *PriceHistoryPoint  `json:"baseline,omitempty"`
	History     []PriceHistoryPoint `json:"history"`
}

// PriceHistoryRecorder 수집된 가격 데이터를 이력 저장소에 기록하는 쓰기 인터페이스입니다.
type PriceHistoryRecorder interface {
	// RecordBatch 수집 사이클에서 확보한 상품 스냅샷 목록을 원자적 배치로 기록합니다.
	RecordBatch(ctx context.Context, taskID TaskID, items []ProductSnapshotInput, recordedAt time.Time) error
}

// PriceSnapshotRecordResult 단건 상품 가격 스냅샷 저장 결과입니다.
type PriceSnapshotRecordResult struct {
	ProductID string            `json:"product_id"`
	Updated   bool              `json:"updated"`
	Reason    PriceRecordReason `json:"reason,omitempty"`
}

// PriceSnapshotRecorder 단건 상품의 실시간 가격 확인 결과를 이력 저장소에 즉시 반영하는 선택적 인터페이스입니다.
type PriceSnapshotRecorder interface {
	// RecordProductSnapshot 기존 상품의 최신 스냅샷을 감시 상태(is_watched) 변경 없이 즉시 기록합니다.
	RecordProductSnapshot(ctx context.Context, taskID TaskID, item ProductSnapshotInput, recordedAt time.Time) (*PriceSnapshotRecordResult, error)
}

// PriceHistoryReader 대시보드 및 조회 API에서 가격 이력을 읽어오는 읽기 인터페이스입니다.
type PriceHistoryReader interface {
	// ListProducts 대시보드 요약 통계와 필터링·정렬된 상품 목록을 반환합니다.
	ListProducts(ctx context.Context, filter ProductListFilter) (*ProductListResult, error)

	// GetProductHistory 특정 상품의 상세 정보와 지정 기간의 시계열 가격 이력을 반환합니다.
	GetProductHistory(ctx context.Context, query PriceHistoryQuery) (*ProductHistoryResult, error)
}

// PriceHistoryStore 읽기·쓰기·리소스 해제를 모두 포함하는 가격 이력 저장소 인터페이스입니다.
type PriceHistoryStore interface {
	PriceHistoryRecorder
	PriceHistoryReader
	Close() error
}
