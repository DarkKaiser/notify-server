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
	TotalWatchedCount int        `json:"total_watched_count" example:"42"`                    // 감시 중인 전체 상품 수
	OnSaleCount       int        `json:"on_sale_count" example:"12"`                          // 현재 할인 중인 감시 상품 수
	LowestPriceCount  int        `json:"lowest_price_count" example:"5"`                      // 현재 역대 최저가와 일치하는 감시 상품 수
	UnavailableCount  int        `json:"unavailable_count" example:"2"`                       // 판매 종료(품절/단종) 상태인 감시 상품 수
	UnwatchedCount    int        `json:"unwatched_count" example:"8"`                         // 감시 중지/제외된 과거 이력 보유 상품 수
	LastCheckedAt     *time.Time `json:"last_checked_at,omitempty" example:"2026-04-01T09:00:00Z"` // 마지막 수집 확인 시각 (UTC)
}

// ProductSummary 대시보드 상품 목록에 표시되는 상품별 요약 정보입니다.
type ProductSummary struct {
	TaskID             TaskID     `json:"task_id" example:"KURLY"`                                      // Task 식별자
	ProductID          string     `json:"product_id" example:"1001472412"`                              // 쇼핑몰 상품 코드
	Name               string     `json:"name" example:"[컬리] 유기농 우유 900ml"`                            // 상품명
	URL                string     `json:"url" example:"https://www.kurly.com/goods/1001472412"`         // 상품 상세 페이지 URL
	ImageURL           string     `json:"image_url,omitempty" example:"https://img-cf.kurly.com/..."`   // 대표 썸네일 이미지 URL
	Price              int        `json:"price" example:"5900"`                                         // 정가 (원)
	DiscountedPrice    int        `json:"discounted_price" example:"4900"`                              // 할인가 (원, 미할인 시 0)
	EffectivePrice     int        `json:"effective_price" example:"4900"`                               // 실구매가 (원, 할인가 우선)
	DiscountRate       int        `json:"discount_rate" example:"17"`                                   // 할인율 (%)
	PrevEffectivePrice *int       `json:"prev_effective_price,omitempty" example:"5900"`                // 직전 실구매가 (원)
	PriceChange        int        `json:"price_change" example:"-1000"`                                 // 직전 대비 가격 변동액 (원, 음수는 하락)
	LowestPrice        int        `json:"lowest_price" example:"4500"`                                  // 관측된 역대 최저가 (원)
	LowestPriceAt      *time.Time `json:"lowest_price_at,omitempty" example:"2026-03-15T00:00:00Z"`     // 역대 최저가 달성 시각 (UTC)
	HighestPrice       int        `json:"highest_price" example:"5900"`                                 // 관측된 역대 최고가 (원)
	HighestPriceAt     *time.Time `json:"highest_price_at,omitempty" example:"2026-02-01T00:00:00Z"`    // 역대 최고가 기록 시각 (UTC)
	IsUnavailable      bool       `json:"is_unavailable" example:"false"`                               // 판매 종료(품절/단종) 여부
	IsWatched          bool       `json:"is_watched" example:"true"`                                    // 현재 감시 활성화 여부
	InWatchList        bool       `json:"in_watch_list" example:"true"`                                 // 감시 목록(watch_list) 등록 여부
	IsLowestNow        bool       `json:"is_lowest_now" example:"false"`                                // 현재가가 역대 최저가와 동일한지 여부
	TargetPrice        int        `json:"target_price,omitempty" example:"4500"`                        // 사용자 설정 목표 구매가 (원, 미설정 시 0)
	Tags               []string   `json:"tags,omitempty" example:"유제품,자주구매"`                            // 사용자 설정 커스텀 태그 목록
	IsPinned           bool       `json:"is_pinned,omitempty" example:"false"`                          // 사용자 설정 즐겨찾기 고정 여부
	LastChangedAt      *time.Time `json:"last_changed_at,omitempty" example:"2026-04-01T00:15:00Z"`     // 마지막 실제 가격/상태 변동 시각 (UTC)
	LastRecordedAt     time.Time  `json:"last_recorded_at" example:"2026-04-01T00:15:00Z"`              // 마지막 이력 기록 시각 (UTC)
	LastCheckedAt      time.Time  `json:"last_checked_at" example:"2026-04-01T09:00:00Z"`               // 마지막 수집 확인 시각 (UTC)
}

// ProductListResult 상품 목록 조회 결과입니다.
type ProductListResult struct {
	Summary  ProductDashboardSummary `json:"summary"`  // 대시보드 상단 요약 KPI 통계
	Products []ProductSummary        `json:"products"` // 필터·검색·정렬이 적용된 상품 목록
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
	RecordedAt      time.Time         `json:"recorded_at" example:"2026-04-01T00:15:00Z"` // 이력 기록 시각 (UTC)
	Price           int               `json:"price" example:"5900"`                       // 정가 (원)
	DiscountedPrice int               `json:"discounted_price" example:"4900"`            // 할인가 (원)
	EffectivePrice  int               `json:"effective_price" example:"4900"`             // 실구매가 (원)
	DiscountRate    int               `json:"discount_rate" example:"17"`                 // 할인율 (%)
	IsUnavailable   bool              `json:"is_unavailable" example:"false"`             // 판매 종료 여부
	Reason          PriceRecordReason `json:"reason" example:"change"`                    // 기록 사유 (initial, change, heartbeat)
}

// PricePeriodStats 선택 기간 내 가격 통계 정보입니다.
type PricePeriodStats struct {
	MinPrice    int `json:"min_price" example:"4500"`    // 기간 내 최저가 (원)
	MaxPrice    int `json:"max_price" example:"5900"`    // 기간 내 최고가 (원)
	AvgPrice    int `json:"avg_price" example:"5120"`    // 기간 내 평균가 (원)
	ChangeCount int `json:"change_count" example:"4"`    // 기간 내 가격/상태 변동 횟수
}

// ProductHistoryResult 특정 상품의 상세 정보 및 시계열 가격 이력 조회 결과입니다.
type ProductHistoryResult struct {
	Product     ProductSummary      `json:"product"`            // 상품 현재 상세 정보
	PeriodStats PricePeriodStats    `json:"period_stats"`       // 선택 기간 내 가격 통계
	Baseline    *PriceHistoryPoint  `json:"baseline,omitempty"` // 조회 시작 시점 직전의 기준 이력 (계단형 차트 연속성 유지용)
	History     []PriceHistoryPoint `json:"history"`            // 조회 기간 내 시계열 가격 변동 이력 목록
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
