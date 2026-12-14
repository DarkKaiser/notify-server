package sqlite

import (
	"context"
	"database/sql"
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
	require.NotNil(t, res.Product.LastChangedAt)
	assert.Equal(t, t3.UTC().Unix(), res.Product.LastChangedAt.Unix())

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

func TestStore_ListProducts_SortByUpdatedAtUsesLastChangedAt(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")

	t1 := time.Date(2026, 3, 10, 9, 0, 0, 0, kstLocation)
	t2 := time.Date(2026, 3, 10, 12, 0, 0, 0, kstLocation)
	t3 := time.Date(2026, 3, 10, 15, 0, 0, 0, kstLocation)
	t4 := time.Date(2026, 3, 11, 0, 10, 0, 0, kstLocation) // 다음 날 KST (전원 heartbeat)
	t5 := time.Date(2026, 3, 11, 10, 0, 0, 0, kstLocation)

	// 1) 최초 수집 (전원 initial -> last_changed_at = 0)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{ProductID: "101", Name: "[A] 변동없는 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 10000},
		{ProductID: "102", Name: "[B] 가격변동 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 10000},
		{ProductID: "103", Name: "[C] 상태변동 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 10000},
		{ProductID: "104", Name: "[D] 판매종료 무변동 상품", IsUnavailable: true},
	}, t1))

	// 2) t2: 상품 B 가격 하락 (change)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{ProductID: "101", Name: "[A] 변동없는 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 10000},
		{ProductID: "102", Name: "[B] 가격변동 상품", Price: 10000, DiscountedPrice: 8000, EffectivePrice: 8000, DiscountRate: 20},
		{ProductID: "103", Name: "[C] 상태변동 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 10000},
		{ProductID: "104", Name: "[D] 판매종료 무변동 상품", IsUnavailable: true},
	}, t2))

	// 3) t3: 상품 C 판매 종료 상태 전이 (change - 상태 변동도 최근 변동에 포함)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{ProductID: "101", Name: "[A] 변동없는 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 10000},
		{ProductID: "102", Name: "[B] 가격변동 상품", Price: 10000, DiscountedPrice: 8000, EffectivePrice: 8000, DiscountRate: 20},
		{ProductID: "103", Name: "[C] 상태변동 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 0, IsUnavailable: true},
		{ProductID: "104", Name: "[D] 판매종료 무변동 상품", IsUnavailable: true},
	}, t3))

	// 4) t4: 다음 날 첫 수집 (전원 변동 없음 -> heartbeat로 last_recorded_at이 t4로 통일됨)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{ProductID: "101", Name: "[A] 변동없는 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 10000},
		{ProductID: "102", Name: "[B] 가격변동 상품", Price: 10000, DiscountedPrice: 8000, EffectivePrice: 8000, DiscountRate: 20},
		{ProductID: "103", Name: "[C] 상태변동 상품", Price: 10000, DiscountedPrice: 10000, EffectivePrice: 0, IsUnavailable: true},
		{ProductID: "104", Name: "[D] 판매종료 무변동 상품", IsUnavailable: true},
	}, t4))

	// 5) t5: 신규 상품 E 등록 (initial만 존재 -> last_changed_at = 0)
	_, err := store.AddWatchItem(ctx, taskID, contract.ProductPreview{
		ProductID:       "105",
		Name:            "[0] 방금 등록한 상품",
		Price:           5000,
		DiscountedPrice: 5000,
		EffectivePrice:  5000,
	}, t5)
	require.NoError(t, err)

	listRes, err := store.ListProducts(ctx, contract.ProductListFilter{
		TaskID: taskID,
		Status: contract.ProductStatusWatched,
		SortBy: contract.ProductSortUpdatedAt,
	})
	require.NoError(t, err)
	require.Len(t, listRes.Products, 5)

	// 정렬 순서 검증:
	// 1. 103 (t3 상태 변동)
	// 2. 102 (t2 가격 변동)
	// 3. 105 (변동 없음, 판매 중, last_recorded_at = t5)
	// 4. 101 (변동 없음, 판매 중, last_recorded_at = t4)
	// 5. 104 (변동 없음, 판매 종료, is_unavailable = 1)
	assert.Equal(t, "103", listRes.Products[0].ProductID)
	require.NotNil(t, listRes.Products[0].LastChangedAt)
	assert.Equal(t, t3.UTC().Unix(), listRes.Products[0].LastChangedAt.Unix())

	assert.Equal(t, "102", listRes.Products[1].ProductID)
	require.NotNil(t, listRes.Products[1].LastChangedAt)
	assert.Equal(t, t2.UTC().Unix(), listRes.Products[1].LastChangedAt.Unix())

	assert.Equal(t, "105", listRes.Products[2].ProductID)
	assert.Nil(t, listRes.Products[2].LastChangedAt)

	assert.Equal(t, "101", listRes.Products[3].ProductID)
	assert.Nil(t, listRes.Products[3].LastChangedAt)

	assert.Equal(t, "104", listRes.Products[4].ProductID)
	assert.Nil(t, listRes.Products[4].LastChangedAt)
}

func TestStore_MigrateLastChangedAt_BackfillsFromPriceHistory(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "legacy_kurly.db")
	ctx := context.Background()

	// last_changed_at 컬럼이 없는 구버전 스키마를 직접 생성
	rawDB, err := sql.Open("sqlite", dbPath)
	require.NoError(t, err)

	_, err = rawDB.ExecContext(ctx, `
		CREATE TABLE products (
			task_id              TEXT    NOT NULL,
			product_id           TEXT    NOT NULL,
			name                 TEXT    NOT NULL DEFAULT '',
			url                  TEXT    NOT NULL DEFAULT '',
			image_url            TEXT    NOT NULL DEFAULT '',
			price                INTEGER NOT NULL DEFAULT 0,
			discounted_price     INTEGER NOT NULL DEFAULT 0,
			effective_price      INTEGER NOT NULL DEFAULT 0,
			discount_rate        INTEGER NOT NULL DEFAULT 0,
			prev_effective_price INTEGER,
			lowest_price         INTEGER NOT NULL DEFAULT 0,
			lowest_price_at      INTEGER NOT NULL DEFAULT 0,
			highest_price        INTEGER NOT NULL DEFAULT 0,
			highest_price_at     INTEGER NOT NULL DEFAULT 0,
			is_unavailable       INTEGER NOT NULL DEFAULT 0,
			is_watched           INTEGER NOT NULL DEFAULT 1,
			last_recorded_at     INTEGER NOT NULL DEFAULT 0,
			last_checked_at      INTEGER NOT NULL DEFAULT 0,
			updated_at           INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (task_id, product_id)
		);
		CREATE TABLE price_history (
			id               INTEGER PRIMARY KEY AUTOINCREMENT,
			task_id          TEXT    NOT NULL,
			product_id       TEXT    NOT NULL,
			price            INTEGER NOT NULL,
			discounted_price INTEGER NOT NULL,
			effective_price  INTEGER NOT NULL,
			discount_rate    INTEGER NOT NULL,
			is_unavailable   INTEGER NOT NULL DEFAULT 0,
			record_reason    TEXT    NOT NULL DEFAULT 'change',
			recorded_at      INTEGER NOT NULL
		);
	`)
	require.NoError(t, err)

	tInitial := time.Date(2026, 3, 1, 9, 0, 0, 0, kstLocation).Unix()
	tChange1 := time.Date(2026, 3, 2, 10, 0, 0, 0, kstLocation).Unix()
	tChange2 := time.Date(2026, 3, 3, 14, 30, 0, 0, kstLocation).Unix()
	tHeartbeat := time.Date(2026, 3, 4, 0, 1, 0, 0, kstLocation).Unix()

	// 상품 201: initial -> change1 -> change2 -> heartbeat (last_changed_at은 tChange2로 백필되어야 함)
	// 상품 202: initial -> heartbeat (change 없음 -> last_changed_at은 0/nil이어야 함)
	_, err = rawDB.ExecContext(ctx, `
		INSERT INTO products (task_id, product_id, name, price, discounted_price, effective_price, is_watched, last_recorded_at, last_checked_at, updated_at)
		VALUES
			('KURLY', '201', '변동 이력 상품', 10000, 8000, 8000, 1, ?, ?, ?),
			('KURLY', '202', '무변동 상품', 10000, 10000, 10000, 1, ?, ?, ?)
	`,
		tHeartbeat, tHeartbeat, tHeartbeat,
		tHeartbeat, tHeartbeat, tHeartbeat,
	)
	require.NoError(t, err)

	_, err = rawDB.ExecContext(ctx, `
		INSERT INTO price_history (task_id, product_id, price, discounted_price, effective_price, discount_rate, is_unavailable, record_reason, recorded_at)
		VALUES
			('KURLY', '201', 10000, 10000, 10000, 0, 0, 'initial', ?),
			('KURLY', '201', 10000, 9000, 9000, 10, 0, 'change', ?),
			('KURLY', '201', 10000, 8000, 8000, 20, 0, 'change', ?),
			('KURLY', '201', 10000, 8000, 8000, 20, 0, 'heartbeat', ?),
			('KURLY', '202', 10000, 10000, 10000, 0, 0, 'initial', ?),
			('KURLY', '202', 10000, 10000, 10000, 0, 0, 'heartbeat', ?)
	`,
		tInitial, tChange1, tChange2, tHeartbeat,
		tInitial, tHeartbeat,
	)
	require.NoError(t, err)
	require.NoError(t, rawDB.Close())

	// NewStore 호출 시 자동 마이그레이션 및 백필 수행
	store, err := NewStore(dbPath)
	require.NoError(t, err)

	listRes, err := store.ListProducts(ctx, contract.ProductListFilter{
		TaskID: "KURLY",
		Status: contract.ProductStatusWatched,
		SortBy: contract.ProductSortUpdatedAt,
	})
	require.NoError(t, err)
	require.Len(t, listRes.Products, 2)

	assert.Equal(t, "201", listRes.Products[0].ProductID)
	require.NotNil(t, listRes.Products[0].LastChangedAt)
	assert.Equal(t, tChange2, listRes.Products[0].LastChangedAt.Unix())

	assert.Equal(t, "202", listRes.Products[1].ProductID)
	assert.Nil(t, listRes.Products[1].LastChangedAt)

	require.NoError(t, store.Close())

	// 재오픈 시 멱등성 검증
	storeAgain, err := NewStore(dbPath)
	require.NoError(t, err)
	defer func() {
		assert.NoError(t, storeAgain.Close())
	}()

	hist, err := storeAgain.GetProductHistory(ctx, contract.PriceHistoryQuery{
		TaskID:    "KURLY",
		ProductID: "201",
	})
	require.NoError(t, err)
	require.NotNil(t, hist.Product.LastChangedAt)
	assert.Equal(t, tChange2, hist.Product.LastChangedAt.Unix())
}

func TestStore_ListProducts_PriceDropAndLowestGapSort(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")
	t1 := time.Date(2026, 2, 1, 10, 0, 0, 0, kstLocation)
	t2 := time.Date(2026, 2, 2, 10, 0, 0, 0, kstLocation)

	// 초기 스냅샷: P1(10000, lowest=8000), P2(10000, lowest=5000), P3(10000, lowest=10000)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{ProductID: "P1", Name: "소폭하락 상품", Price: 10000, EffectivePrice: 10000, LowestPrice: 8000, LowestPriceAt: t1.Add(-24 * time.Hour)},
		{ProductID: "P2", Name: "대폭하락 상품", Price: 10000, EffectivePrice: 10000, LowestPrice: 5000, LowestPriceAt: t1.Add(-24 * time.Hour)},
		{ProductID: "P3", Name: "변동없음 최저가 상품", Price: 10000, EffectivePrice: 10000, LowestPrice: 10000, LowestPriceAt: t1},
	}, t1))

	// 변동: P1은 1000원 하락(9000, lowest 8000 대비 +12.5%), P2는 3000원 하락(7000, lowest 5000 대비 +40%), P3는 유지(10000, lowest 10000 대비 0%)
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{ProductID: "P1", Name: "소폭하락 상품", Price: 10000, DiscountedPrice: 9000, EffectivePrice: 9000, DiscountRate: 10},
		{ProductID: "P2", Name: "대폭하락 상품", Price: 10000, DiscountedPrice: 7000, EffectivePrice: 7000, DiscountRate: 30},
		{ProductID: "P3", Name: "변동없음 최저가 상품", Price: 10000, EffectivePrice: 10000},
	}, t2))

	dropRes, err := store.ListProducts(ctx, contract.ProductListFilter{
		TaskID: taskID,
		Status: contract.ProductStatusWatched,
		SortBy: contract.ProductSortPriceDrop,
	})
	require.NoError(t, err)
	require.Len(t, dropRes.Products, 3)
	assert.Equal(t, "P2", dropRes.Products[0].ProductID)
	assert.Equal(t, "P1", dropRes.Products[1].ProductID)
	assert.Equal(t, "P3", dropRes.Products[2].ProductID)

	gapRes, err := store.ListProducts(ctx, contract.ProductListFilter{
		TaskID: taskID,
		Status: contract.ProductStatusWatched,
		SortBy: contract.ProductSortLowestGap,
	})
	require.NoError(t, err)
	require.Len(t, gapRes.Products, 3)
	assert.Equal(t, "P3", gapRes.Products[0].ProductID) // 0%
	assert.Equal(t, "P1", gapRes.Products[1].ProductID) // +12.5%
	assert.Equal(t, "P2", gapRes.Products[2].ProductID) // +40%
}

func TestStore_RecordProductSnapshot(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")
	t1 := time.Date(2026, 3, 1, 10, 0, 0, 0, kstLocation)
	t2 := time.Date(2026, 3, 1, 14, 0, 0, 0, kstLocation)
	t3 := time.Date(2026, 3, 1, 16, 0, 0, 0, kstLocation)

	// 1. 존재하지 않는 상품은 ErrPriceHistoryProductNotFound 반환
	_, err := store.RecordProductSnapshot(ctx, taskID, contract.ProductSnapshotInput{
		ProductID:      "9999",
		Price:          10000,
		EffectivePrice: 10000,
	}, t1)
	require.ErrorIs(t, err, contract.ErrPriceHistoryProductNotFound)

	// 2. 기존 상품 등록 후 감시 중지(is_watched=0) 상태로 전환
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:      "1001",
			Name:           "유기농 달걀 10구",
			URL:            "https://www.kurly.com/goods/1001",
			Price:          6000,
			EffectivePrice: 6000,
		},
	}, t1))
	require.NoError(t, store.RecordBatch(ctx, taskID, nil, t1))

	// 3. 동일 날 변동 없이 단건 스냅샷 반영 -> Updated=false, last_checked_at만 갱신, is_watched=0 유지
	resNoChange, err := store.RecordProductSnapshot(ctx, taskID, contract.ProductSnapshotInput{
		ProductID:      "1001",
		Name:           "유기농 달걀 10구",
		URL:            "https://www.kurly.com/goods/1001",
		Price:          6000,
		EffectivePrice: 6000,
	}, t2)
	require.NoError(t, err)
	assert.False(t, resNoChange.Updated)
	assert.Empty(t, resNoChange.Reason)

	hist, err := store.GetProductHistory(ctx, contract.PriceHistoryQuery{TaskID: taskID, ProductID: "1001"})
	require.NoError(t, err)
	assert.False(t, hist.Product.IsWatched)
	assert.Equal(t, t2.Unix(), hist.Product.LastCheckedAt.Unix())
	assert.Len(t, hist.History, 1)

	// 4. 가격 하락 반영 -> Updated=true, Reason='change', lowest_price 갱신, is_watched=0 그대로 보존
	resChange, err := store.RecordProductSnapshot(ctx, taskID, contract.ProductSnapshotInput{
		ProductID:       "1001",
		Name:            "유기농 달걀 10구",
		URL:             "https://www.kurly.com/goods/1001",
		Price:           6000,
		DiscountedPrice: 4800,
		EffectivePrice:  4800,
		DiscountRate:    20,
	}, t3)
	require.NoError(t, err)
	assert.True(t, resChange.Updated)
	assert.Equal(t, contract.PriceRecordReasonChange, resChange.Reason)

	hist, err = store.GetProductHistory(ctx, contract.PriceHistoryQuery{TaskID: taskID, ProductID: "1001"})
	require.NoError(t, err)
	assert.False(t, hist.Product.IsWatched)
	assert.Equal(t, 4800, hist.Product.EffectivePrice)
	assert.Equal(t, 4800, hist.Product.LowestPrice)
	require.Len(t, hist.History, 2)
	assert.Equal(t, contract.PriceRecordReasonChange, hist.History[1].Reason)
}
