package sqlite

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStore_WatchList_ImportIdempotentAndCRUD(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")
	t0 := time.Date(2026, 4, 1, 9, 0, 0, 0, kstLocation)

	// 1. 초기 상태: 아직 CSV 미이관
	imported, err := store.HasImportedCSV(ctx, taskID)
	require.NoError(t, err)
	assert.False(t, imported)

	// 2. 최초 1회 CSV Import
	count, err := store.ImportInitialItems(ctx, taskID, []contract.WatchListItem{
		{ProductID: "1001", Name: "유기농 우유", Enabled: true},
		{ProductID: "1002", Name: "비활성 상품", Enabled: false},
	}, t0)
	require.NoError(t, err)
	assert.Equal(t, 2, count)

	imported, err = store.HasImportedCSV(ctx, taskID)
	require.NoError(t, err)
	assert.True(t, imported)

	// 3. 재호출 시 멱등성 보장 (중복 적재 안 됨)
	countAgain, err := store.ImportInitialItems(ctx, taskID, []contract.WatchListItem{
		{ProductID: "9999", Name: "부활하면 안 되는 상품", Enabled: true},
	}, t0.Add(time.Minute))
	require.NoError(t, err)
	assert.Equal(t, 0, countAgain)

	watchItems, err := store.ListWatchItems(ctx, taskID)
	require.NoError(t, err)
	require.Len(t, watchItems, 2)

	// 4. 신규 상품 등록 + 중복 등록 차단
	added, err := store.AddWatchItem(ctx, taskID, contract.ProductPreview{
		ProductID:       "2001",
		Name:            "신규 한우 등심",
		URL:             "https://www.kurly.com/goods/2001",
		Price:           30000,
		DiscountedPrice: 24000,
		EffectivePrice:  24000,
		DiscountRate:    20,
	}, t0.Add(2*time.Minute))
	require.NoError(t, err)
	assert.Equal(t, "2001", added.ProductID)
	assert.True(t, added.Enabled)

	_, err = store.AddWatchItem(ctx, taskID, contract.ProductPreview{ProductID: "2001", Name: "중복"}, t0)
	assert.True(t, errors.Is(err, contract.ErrWatchListItemAlreadyExists))

	// 초기 가격 이력까지 함께 기록되었는지 검증
	hist, err := store.GetProductHistory(ctx, contract.PriceHistoryQuery{TaskID: taskID, ProductID: "2001"})
	require.NoError(t, err)
	assert.True(t, hist.Product.IsWatched)
	assert.True(t, hist.Product.InWatchList)
	require.Len(t, hist.History, 1)
	assert.Equal(t, contract.PriceRecordReasonInitial, hist.History[0].Reason)

	// 5. 감시 중지 -> 감시 재개 토글
	require.NoError(t, store.SetWatchItemEnabled(ctx, taskID, "2001", false, t0.Add(3*time.Minute)))
	hist, err = store.GetProductHistory(ctx, contract.PriceHistoryQuery{TaskID: taskID, ProductID: "2001"})
	require.NoError(t, err)
	assert.False(t, hist.Product.IsWatched)
	assert.True(t, hist.Product.InWatchList)

	require.NoError(t, store.SetWatchItemEnabled(ctx, taskID, "2001", true, t0.Add(4*time.Minute)))
	hist, err = store.GetProductHistory(ctx, contract.PriceHistoryQuery{TaskID: taskID, ProductID: "2001"})
	require.NoError(t, err)
	assert.True(t, hist.Product.IsWatched)

	// 6. 감시 목록에서 제거 (이력 보존: deleteHistory=false)
	require.NoError(t, store.RemoveWatchItem(ctx, taskID, "2001", false, t0.Add(5*time.Minute)))
	_, err = store.GetWatchItem(ctx, taskID, "2001")
	assert.True(t, errors.Is(err, contract.ErrWatchListItemNotFound))

	// 과거 이력은 남아 있고 InWatchList == false
	hist, err = store.GetProductHistory(ctx, contract.PriceHistoryQuery{TaskID: taskID, ProductID: "2001"})
	require.NoError(t, err)
	assert.False(t, hist.Product.IsWatched)
	assert.False(t, hist.Product.InWatchList)
	require.Len(t, hist.History, 1)

	// 7. 이력까지 완전 삭제 (deleteHistory=true) — 이미 목록에서 빠진 이력 보존 상품도 삭제 가능
	require.NoError(t, store.RemoveWatchItem(ctx, taskID, "2001", true, t0.Add(6*time.Minute)))
	_, err = store.GetProductHistory(ctx, contract.PriceHistoryQuery{TaskID: taskID, ProductID: "2001"})
	assert.True(t, errors.Is(err, contract.ErrPriceHistoryProductNotFound))

	// 8. 이미 전부 삭제해도 다시 CSV가 부활하지 않음을 확인
	imported, err = store.HasImportedCSV(ctx, taskID)
	require.NoError(t, err)
	assert.True(t, imported)
}

func TestStore_ImageURLPersistenceAndPreservation(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")
	t0 := time.Date(2026, 4, 2, 10, 0, 0, 0, kstLocation)

	// 이미지 URL과 함께 기록
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "5001",
			Name:            "이미지 테스트 상품",
			URL:             "https://www.kurly.com/goods/5001",
			ImageURL:        "https://product-image.kurly.com/sample/5001.jpg",
			Price:           10000,
			DiscountedPrice: 8000,
			EffectivePrice:  8000,
			DiscountRate:    20,
		},
	}, t0))

	// 다음 회차에 품절 등으로 ImageURL이 비어 들어와도 기존 이미지 URL이 보존되어야 함
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:     "5001",
			Name:          "이미지 테스트 상품",
			URL:           "https://www.kurly.com/goods/5001",
			ImageURL:      "",
			IsUnavailable: true,
		},
	}, t0.Add(time.Hour)))

	res, err := store.GetProductHistory(ctx, contract.PriceHistoryQuery{
		TaskID:    taskID,
		ProductID: "5001",
	})
	require.NoError(t, err)
	assert.Equal(t, "https://product-image.kurly.com/sample/5001.jpg", res.Product.ImageURL)
}

func TestStore_ProductPreferences_UpdateAndPreservation(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()
	taskID := contract.TaskID("KURLY")
	t0 := time.Date(2026, 4, 3, 10, 0, 0, 0, kstLocation)

	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "7001",
			Name:            "서울우유 1L",
			URL:             "https://www.kurly.com/goods/7001",
			Price:           3200,
			DiscountedPrice: 2900,
			EffectivePrice:  2900,
			DiscountRate:    9,
		},
	}, t0))

	target := 2700
	tags := []string{" #유제품 ", "자주구매", "유제품", ""}
	pinned := true
	prefs, err := store.UpdateProductPreferences(ctx, taskID, "7001", contract.ProductPreferencesUpdate{
		TargetPrice: &target,
		Tags:        &tags,
		IsPinned:    &pinned,
	}, t0.Add(time.Minute))
	require.NoError(t, err)
	assert.Equal(t, 2700, prefs.TargetPrice)
	assert.Equal(t, []string{"유제품", "자주구매"}, prefs.Tags)
	assert.True(t, prefs.IsPinned)

	// 이후 수집 배치가 돌더라도 target_price, tags, is_pinned가 보존되어야 함
	require.NoError(t, store.RecordBatch(ctx, taskID, []contract.ProductSnapshotInput{
		{
			ProductID:       "7001",
			Name:            "서울우유 1L",
			URL:             "https://www.kurly.com/goods/7001",
			Price:           3200,
			DiscountedPrice: 2600,
			EffectivePrice:  2600,
			DiscountRate:    18,
		},
	}, t0.Add(2*time.Minute)))

	listRes, err := store.ListProducts(ctx, contract.ProductListFilter{TaskID: taskID})
	require.NoError(t, err)
	require.Len(t, listRes.Products, 1)
	assert.Equal(t, 2700, listRes.Products[0].TargetPrice)
	assert.Equal(t, []string{"유제품", "자주구매"}, listRes.Products[0].Tags)
	assert.True(t, listRes.Products[0].IsPinned)

	// 태그 통합 검색 (#유제품 또는 유제품 모두 매칭되어야 함)
	tagSearchRes, err := store.ListProducts(ctx, contract.ProductListFilter{TaskID: taskID, Query: "#유제품"})
	require.NoError(t, err)
	assert.Len(t, tagSearchRes.Products, 1)

	// 부분 업데이트(목표가만 0으로 해제 시 태그·즐겨찾기 유지)
	zero := 0
	prefs, err = store.UpdateProductPreferences(ctx, taskID, "7001", contract.ProductPreferencesUpdate{
		TargetPrice: &zero,
	}, t0.Add(3*time.Minute))
	require.NoError(t, err)
	assert.Equal(t, 0, prefs.TargetPrice)
	assert.Equal(t, []string{"유제품", "자주구매"}, prefs.Tags)
	assert.True(t, prefs.IsPinned)

	// 즐겨찾기만 해제
	unpinned := false
	prefs, err = store.UpdateProductPreferences(ctx, taskID, "7001", contract.ProductPreferencesUpdate{
		IsPinned: &unpinned,
	}, t0.Add(4*time.Minute))
	require.NoError(t, err)
	assert.False(t, prefs.IsPinned)

	// 존재하지 않는 상품 -> ErrPriceHistoryProductNotFound
	_, err = store.UpdateProductPreferences(ctx, taskID, "999999", contract.ProductPreferencesUpdate{
		TargetPrice: &target,
	}, t0)
	assert.True(t, errors.Is(err, contract.ErrPriceHistoryProductNotFound))
}
