package sqlite

import (
	"context"
	"errors"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newTestStore(t *testing.T) *Store {
	t.Helper()

	dbPath := filepath.Join(t.TempDir(), "kurly_price_history.db")
	store, err := NewStore(dbPath)
	require.NoError(t, err)
	t.Cleanup(func() {
		assert.NoError(t, store.Close())
	})

	return store
}

func TestStore_RecordBatch_InitialChangeHeartbeatAndDedup(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")

	// 1) 최초 기록 (KST 2026-01-10 10:00:00)
	t1 := time.Date(2026, 1, 10, 10, 0, 0, 0, kstLocation)
	err := store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "1001",
			Name:            "유기농 우유 900ml",
			URL:             "https://www.kurly.com/goods/1001",
			Price:           5000,
			DiscountedPrice: 4500,
			EffectivePrice:  4500,
			DiscountRate:    10,
			LowestPrice:     4200, // 기존 JSON 스냅샷에서 이월된 과거 최저가
			LowestPriceAt:   t1.Add(-48 * time.Hour),
		},
	}, t1)
	require.NoError(t, err)

	// 2) 같은 날 변동 없음 (KST 2026-01-10 12:00:00) -> 이력 INSERT 생략, last_checked_at만 갱신
	t2 := time.Date(2026, 1, 10, 12, 0, 0, 0, kstLocation)
	err = store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "1001",
			Name:            "유기농 우유 900ml",
			URL:             "https://www.kurly.com/goods/1001",
			Price:           5000,
			DiscountedPrice: 4500,
			EffectivePrice:  4500,
			DiscountRate:    10,
		},
	}, t2)
	require.NoError(t, err)

	// 3) 같은 날 가격 하락 (KST 2026-01-10 15:00:00) -> change 기록 + 역대 최저가 경신
	t3 := time.Date(2026, 1, 10, 15, 0, 0, 0, kstLocation)
	err = store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "1001",
			Name:            "유기농 우유 900ml",
			URL:             "https://www.kurly.com/goods/1001",
			Price:           5000,
			DiscountedPrice: 3900,
			EffectivePrice:  3900,
			DiscountRate:    22,
		},
	}, t3)
	require.NoError(t, err)

	// 4) 다음 날(KST 날짜 경계 통과, 2026-01-11 00:15:00) 변동 없음 -> heartbeat 기록
	t4 := time.Date(2026, 1, 11, 0, 15, 0, 0, kstLocation)
	err = store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "1001",
			Name:            "유기농 우유 900ml",
			URL:             "https://www.kurly.com/goods/1001",
			Price:           5000,
			DiscountedPrice: 3900,
			EffectivePrice:  3900,
			DiscountRate:    22,
		},
	}, t4)
	require.NoError(t, err)

	// 5) 같은 다음 날(2026-01-11 09:00:00) 변동 없음 -> 중복 생략
	t5 := time.Date(2026, 1, 11, 9, 0, 0, 0, kstLocation)
	err = store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "1001",
			Name:            "유기농 우유 900ml",
			URL:             "https://www.kurly.com/goods/1001",
			Price:           5000,
			DiscountedPrice: 3900,
			EffectivePrice:  3900,
			DiscountRate:    22,
		},
	}, t5)
	require.NoError(t, err)

	res, err := store.GetProductHistory(ctx, contract.PriceHistoryQuery{
		TaskID:    taskID,
		ProductID: "1001",
	})
	require.NoError(t, err)

	require.Len(t, res.History, 3)
	assert.Equal(t, contract.PriceRecordReasonInitial, res.History[0].Reason)
	assert.Equal(t, 4500, res.History[0].EffectivePrice)

	assert.Equal(t, contract.PriceRecordReasonChange, res.History[1].Reason)
	assert.Equal(t, 3900, res.History[1].EffectivePrice)

	assert.Equal(t, contract.PriceRecordReasonHeartbeat, res.History[2].Reason)
	assert.Equal(t, 3900, res.History[2].EffectivePrice)

	// 상품 요약 검증
	assert.Equal(t, 3900, res.Product.EffectivePrice)
	assert.Equal(t, 3900, res.Product.LowestPrice)
	assert.Equal(t, 4500, res.Product.HighestPrice)
	assert.True(t, res.Product.IsLowestNow)
	require.NotNil(t, res.Product.PrevEffectivePrice)
	assert.Equal(t, 4500, *res.Product.PrevEffectivePrice)
	assert.Equal(t, -600, res.Product.PriceChange)
	assert.Equal(t, t5.UTC().Unix(), res.Product.LastCheckedAt.Unix())
	assert.Equal(t, t4.UTC().Unix(), res.Product.LastRecordedAt.Unix())

	// 기간 통계 검증
	assert.Equal(t, 3900, res.PeriodStats.MinPrice)
	assert.Equal(t, 4500, res.PeriodStats.MaxPrice)
	assert.Equal(t, 1, res.PeriodStats.ChangeCount)
}

func TestStore_GetProductHistory_WithBaseline(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")

	tOld := time.Date(2026, 1, 1, 9, 0, 0, 0, kstLocation)
	tRecent := time.Date(2026, 1, 20, 9, 0, 0, 0, kstLocation)

	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "2001",
			Name:            "한우 차돌박이",
			Price:           20000,
			DiscountedPrice: 18000,
			EffectivePrice:  18000,
			DiscountRate:    10,
		},
	}, tOld))

	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "2001",
			Name:            "한우 차돌박이",
			Price:           20000,
			DiscountedPrice: 15000,
			EffectivePrice:  15000,
			DiscountRate:    25,
		},
	}, tRecent))

	from := time.Date(2026, 1, 15, 0, 0, 0, 0, kstLocation)
	res, err := store.GetProductHistory(ctx, contract.PriceHistoryQuery{
		TaskID:    taskID,
		ProductID: "2001",
		From:      &from,
	})
	require.NoError(t, err)

	require.NotNil(t, res.Baseline)
	assert.Equal(t, 18000, res.Baseline.EffectivePrice)
	require.Len(t, res.History, 1)
	assert.Equal(t, 15000, res.History[0].EffectivePrice)
	assert.Equal(t, 15000, res.PeriodStats.MinPrice)
	assert.Equal(t, 18000, res.PeriodStats.MaxPrice)
	assert.Equal(t, 16500, res.PeriodStats.AvgPrice)
}

func TestStore_ListProducts_FilterSortAndUnwatched(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")

	t1 := time.Date(2026, 2, 1, 10, 0, 0, 0, kstLocation)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "101",
			Name:            "사과 1kg",
			Price:           10000,
			DiscountedPrice: 7000,
			EffectivePrice:  7000,
			DiscountRate:    30,
		},
		{
			ProductID:       "102",
			Name:            "바나나 1송이",
			Price:           4000,
			DiscountedPrice: 4000,
			EffectivePrice:  4000,
			DiscountRate:    0,
		},
		{
			ProductID:     "103",
			Name:          "품절 딸기",
			IsUnavailable: true,
		},
	}, t1))

	// 2회차에서 102 제거 -> is_watched=0 전환 확인 (이력은 보존)
	t2 := t1.Add(1 * time.Hour)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "101",
			Name:            "사과 1kg",
			Price:           10000,
			DiscountedPrice: 7000,
			EffectivePrice:  7000,
			DiscountRate:    30,
		},
		{
			ProductID:     "103",
			Name:          "품절 딸기",
			IsUnavailable: true,
		},
	}, t2))

	// 기본(watched) 조회
	listRes, err := store.ListProducts(ctx, contract.ProductListFilter{
		TaskID: taskID,
		Status: contract.ProductStatusWatched,
		SortBy: contract.ProductSortDiscountRate,
	})
	require.NoError(t, err)
	assert.Equal(t, 2, listRes.Summary.TotalWatchedCount)
	assert.Equal(t, 1, listRes.Summary.OnSaleCount)
	assert.Equal(t, 1, listRes.Summary.LowestPriceCount)
	assert.Equal(t, 1, listRes.Summary.UnavailableCount)
	assert.Equal(t, 1, listRes.Summary.UnwatchedCount)
	require.Len(t, listRes.Products, 2)
	assert.Equal(t, "101", listRes.Products[0].ProductID)

	// unwatched 조회
	unwatchedRes, err := store.ListProducts(ctx, contract.ProductListFilter{
		TaskID: taskID,
		Status: contract.ProductStatusUnwatched,
	})
	require.NoError(t, err)
	require.Len(t, unwatchedRes.Products, 1)
	assert.Equal(t, "102", unwatchedRes.Products[0].ProductID)
	assert.False(t, unwatchedRes.Products[0].IsWatched)

	// 검색어 조회
	searchRes, err := store.ListProducts(ctx, contract.ProductListFilter{
		TaskID: taskID,
		Status: contract.ProductStatusAll,
		Query:  "바나나",
	})
	require.NoError(t, err)
	require.Len(t, searchRes.Products, 1)
	assert.Equal(t, "102", searchRes.Products[0].ProductID)

	// 존재하지 않는 상품 조회
	_, err = store.GetProductHistory(ctx, contract.PriceHistoryQuery{
		TaskID:    taskID,
		ProductID: "999999",
	})
	assert.True(t, errors.Is(err, contract.ErrPriceHistoryProductNotFound))
}

func TestStore_ConcurrentReadWrite(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")

	baseTime := time.Date(2026, 3, 1, 9, 0, 0, 0, kstLocation)
	var wg sync.WaitGroup

	// 동시 쓰기 5개 고루틴 + 동시 읽기 5개 고루틴
	for i := range 5 {
		wg.Add(2)

		go func(idx int) {
			defer wg.Done()
			err := store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
				{
					ProductID:       "3001",
					Name:            "동시성 테스트 상품",
					Price:           10000,
					DiscountedPrice: 9000 - idx*100,
					EffectivePrice:  9000 - idx*100,
					DiscountRate:    10 + idx,
				},
			}, baseTime.Add(time.Duration(idx)*time.Minute))
			assert.NoError(t, err)
		}(i)

		go func() {
			defer wg.Done()
			_, err := store.ListProducts(ctx, contract.ProductListFilter{
				TaskID: taskID,
				Status: contract.ProductStatusWatched,
			})
			assert.NoError(t, err)
		}()
	}

	wg.Wait()
}
