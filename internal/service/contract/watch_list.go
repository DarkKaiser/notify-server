package contract

import (
	"context"
	"time"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
)

var (
	// ErrWatchListItemNotFound 감시 목록에서 해당 상품을 찾을 수 없을 때 반환하는 에러입니다.
	ErrWatchListItemNotFound = apperrors.New(apperrors.NotFound, "조회 실패: 감시 목록에 등록되지 않은 상품입니다")

	// ErrWatchListItemAlreadyExists 이미 감시 목록에 등록된 상품 코드를 중복 등록하려 할 때 반환하는 에러입니다.
	ErrWatchListItemAlreadyExists = apperrors.New(apperrors.Conflict, "등록 실패: 이미 감시 목록에 등록된 상품입니다")
)

// WatchListItem SQLite에 영속화되는 개별 감시 대상 상품 레코드입니다.
type WatchListItem struct {
	TaskID    TaskID    `json:"task_id" example:"KURLY"`                        // Task 식별자
	ProductID string    `json:"product_id" example:"1001472412"`                // 쇼핑몰 상품 코드
	Name      string    `json:"name" example:"[컬리] 유기농 우유 900ml"`              // 상품명
	Enabled   bool      `json:"enabled" example:"true"`                         // 감시 활성화 여부
	CreatedAt time.Time `json:"created_at" example:"2026-04-01T00:00:00Z"`      // 감시 등록 시각 (UTC)
	UpdatedAt time.Time `json:"updated_at" example:"2026-04-01T09:00:00Z"`      // 마지막 수정 시각 (UTC)
}

// ProductPreview 새 상품 등록 전 마켓컬리 페이지를 즉시 조회해 반환하는 미리보기 정보입니다.
type ProductPreview struct {
	ProductID       string `json:"product_id" example:"1001472412"`                              // 쇼핑몰 상품 코드
	Name            string `json:"name" example:"[컬리] 유기농 우유 900ml"`                            // 상품명
	URL             string `json:"url" example:"https://www.kurly.com/goods/1001472412"`         // 상품 상세 페이지 URL
	ImageURL        string `json:"image_url,omitempty" example:"https://img-cf.kurly.com/..."`   // 대표 썸네일 이미지 URL
	Price           int    `json:"price" example:"5900"`                                         // 정가 (원)
	DiscountedPrice int    `json:"discounted_price" example:"4900"`                              // 할인가 (원)
	EffectivePrice  int    `json:"effective_price" example:"4900"`                               // 실구매가 (원)
	DiscountRate    int    `json:"discount_rate" example:"17"`                                   // 할인율 (%)
	IsUnavailable   bool   `json:"is_unavailable" example:"false"`                               // 판매 종료 여부
	AlreadyInWatch  bool   `json:"already_in_watch" example:"false"`                             // 감시 목록 중복 등록 여부
	WatchEnabled    bool   `json:"watch_enabled" example:"false"`                                // 기존 등록 상품의 감시 활성화 여부
}

// ProductLookupFunc 상품 URL 또는 코드를 받아 쇼핑몰 페이지를 즉시 검증·조회하는 함수 타입입니다.
type ProductLookupFunc func(ctx context.Context, taskID TaskID, rawProductInput string) (*ProductPreview, error)

// ProductPreferencesUpdate 상품별 사용자 설정(목표 구매가, 커스텀 태그, 즐겨찾기) 변경 요청입니다.
type ProductPreferencesUpdate struct {
	TargetPrice *int      `json:"target_price,omitempty"`
	Tags        *[]string `json:"tags,omitempty"`
	IsPinned    *bool     `json:"is_pinned,omitempty"`
}

// ProductPreferences 저장된 상품별 목표 구매가, 커스텀 태그 및 즐겨찾기 정보입니다.
type ProductPreferences struct {
	ProductID   string   `json:"product_id" example:"1001472412"` // 쇼핑몰 상품 코드
	TargetPrice int      `json:"target_price" example:"4500"`     // 목표 구매가 (원, 미설정 시 0)
	Tags        []string `json:"tags" example:"유제품,자주구매"`         // 커스텀 분류 태그 목록
	IsPinned    bool     `json:"is_pinned" example:"true"`        // 즐겨찾기 고정 여부
}

// ProductPreferenceStore 상품별 사용자 설정(목표 구매가, 커스텀 태그)을 영속화하는 선택적 인터페이스입니다.
type ProductPreferenceStore interface {
	// UpdateProductPreferences 특정 상품의 목표 구매가 또는 커스텀 태그를 갱신합니다.
	UpdateProductPreferences(ctx context.Context, taskID TaskID, productID string, update ProductPreferencesUpdate, now time.Time) (*ProductPreferences, error)
}

// WatchListStore 감시 대상 상품 목록의 영속성 및 CSV 초기 마이그레이션을 관리하는 인터페이스입니다.
type WatchListStore interface {
	// HasImportedCSV 해당 Task의 최초 CSV 자동 가져오기가 이미 완료되었는지 반환합니다.
	HasImportedCSV(ctx context.Context, taskID TaskID) (bool, error)

	// ImportInitialItems 최초 1회 CSV 항목을 watch_list와 products 테이블에 원자적으로 적재하고 완료 플래그를 기록합니다.
	ImportInitialItems(ctx context.Context, taskID TaskID, items []WatchListItem, importedAt time.Time) (int, error)

	// ListWatchItems 해당 Task의 감시 목록 전체(활성/비활성 모두 포함)를 반환합니다.
	ListWatchItems(ctx context.Context, taskID TaskID) ([]WatchListItem, error)

	// GetWatchItem 특정 상품의 감시 목록 항목을 조회합니다.
	GetWatchItem(ctx context.Context, taskID TaskID, productID string) (*WatchListItem, error)

	// AddWatchItem 새 감시 대상 상품을 등록하고, 미리보기 가격 정보가 있으면 초기 가격 이력까지 함께 기록합니다.
	AddWatchItem(ctx context.Context, taskID TaskID, preview ProductPreview, now time.Time) (*WatchListItem, error)

	// SetWatchItemEnabled 특정 상품의 감시 활성화 상태(true: 감시 중, false: 감시 중지)를 전환합니다.
	SetWatchItemEnabled(ctx context.Context, taskID TaskID, productID string, enabled bool, now time.Time) error

	// RemoveWatchItem 감시 목록에서 상품을 제거합니다.
	// deleteHistory가 true이면 과거 가격 이력(price_history)과 상품 요약(products)까지 모두 삭제하며,
	// false이면 watch_list에서만 제거하고 과거 이력은 보존합니다(products.is_watched = 0).
	RemoveWatchItem(ctx context.Context, taskID TaskID, productID string, deleteHistory bool, now time.Time) error
}
