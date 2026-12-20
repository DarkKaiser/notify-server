package sqlite

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/contract"
)

type existingProductState struct {
	Name               string
	URL                string
	ImageURL           string
	Price              int
	DiscountedPrice    int
	EffectivePrice     int
	DiscountRate       int
	PrevEffectivePrice sql.NullInt64
	LowestPrice        int
	LowestPriceAt      int64
	HighestPrice       int
	HighestPriceAt     int64
	IsUnavailable      bool
	IsWatched          bool
	LastChangedAt      int64
	LastRecordedAt     int64
}

// 컴파일 타임에 PriceSnapshotRecorder 인터페이스 구현 여부를 검증합니다.
var _ contract.PriceSnapshotRecorder = (*Store)(nil)

const upsertProductSQL = `
	INSERT INTO products (
		task_id, product_id, name, url, image_url,
		price, discounted_price, effective_price, discount_rate,
		prev_effective_price,
		lowest_price, lowest_price_at,
		highest_price, highest_price_at,
		is_unavailable, is_watched,
		last_changed_at, last_recorded_at, last_checked_at, updated_at
	) VALUES (
		?, ?, ?, ?, ?,
		?, ?, ?, ?,
		?,
		?, ?,
		?, ?,
		?, ?,
		?, ?, ?, ?
	)
	ON CONFLICT(task_id, product_id) DO UPDATE SET
		name = excluded.name,
		url = excluded.url,
		image_url = excluded.image_url,
		price = excluded.price,
		discounted_price = excluded.discounted_price,
		effective_price = excluded.effective_price,
		discount_rate = excluded.discount_rate,
		prev_effective_price = excluded.prev_effective_price,
		lowest_price = excluded.lowest_price,
		lowest_price_at = excluded.lowest_price_at,
		highest_price = excluded.highest_price,
		highest_price_at = excluded.highest_price_at,
		is_unavailable = excluded.is_unavailable,
		is_watched = excluded.is_watched,
		last_changed_at = excluded.last_changed_at,
		last_recorded_at = excluded.last_recorded_at,
		last_checked_at = excluded.last_checked_at,
		updated_at = excluded.updated_at
`

const insertPriceHistorySQL = `
	INSERT INTO price_history (
		task_id, product_id,
		price, discounted_price, effective_price, discount_rate,
		is_unavailable, record_reason, recorded_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`

type productSnapshotWriteParams struct {
	TaskID             contract.TaskID
	ProductID          string
	Item               contract.ProductSnapshotInput
	Existing           existingProductState
	Exists             bool
	PreserveWatchState bool
	NowUnix            int64
}

func resolveAndWriteProductSnapshot(
	ctx context.Context,
	upsertStmt *sql.Stmt,
	insertHistoryStmt *sql.Stmt,
	params productSnapshotWriteParams,
) (contract.PriceRecordReason, error) {
	item := params.Item
	prev := params.Existing
	exists := params.Exists

	effectivePrice := item.EffectivePrice
	if !item.IsUnavailable && effectivePrice <= 0 && item.Price > 0 {
		effectivePrice = item.Price
	}
	if item.IsUnavailable {
		effectivePrice = 0
	}

	// 상품명·URL·이미지가 비어 있으면 기존 값을 보존합니다. (판매 종료 시 DOM 파싱 생략 등 대응)
	name := strings.TrimSpace(item.Name)
	if name == "" && exists {
		name = prev.Name
	}

	productURL := strings.TrimSpace(item.URL)
	if productURL == "" && exists {
		productURL = prev.URL
	}

	imageURL := strings.TrimSpace(item.ImageURL)
	if imageURL == "" && exists {
		imageURL = prev.ImageURL
	}

	// 기록 사유 판별
	// (초기 CSV Import로 products 행만 미리 생성되어 last_recorded_at == 0인 경우에도 최초 기록으로 처리합니다.)
	var reason contract.PriceRecordReason
	if !exists || prev.LastRecordedAt == 0 {
		reason = contract.PriceRecordReasonInitial
	} else {
		hasChanged := prev.Price != item.Price ||
			prev.DiscountedPrice != item.DiscountedPrice ||
			prev.EffectivePrice != effectivePrice ||
			prev.DiscountRate != item.DiscountRate ||
			prev.IsUnavailable != item.IsUnavailable

		switch {
		case hasChanged:
			reason = contract.PriceRecordReasonChange
		case !sameKSTDate(prev.LastRecordedAt, params.NowUnix):
			reason = contract.PriceRecordReasonHeartbeat
		}
	}

	// 직전 변동 전 실구매가 계산
	var prevEffectivePrice sql.NullInt64
	if exists {
		prevEffectivePrice = prev.PrevEffectivePrice
		if !prev.IsUnavailable && prev.EffectivePrice > 0 && !item.IsUnavailable && effectivePrice > 0 && effectivePrice != prev.EffectivePrice {
			prevEffectivePrice = sql.NullInt64{Int64: int64(prev.EffectivePrice), Valid: true}
		}
	}

	// 역대 최저가·최고가 계산
	lowestPrice, lowestPriceAt := resolveLowestPrice(exists, prev, item, effectivePrice, params.NowUnix)
	highestPrice, highestPriceAt := resolveHighestPrice(exists, prev, item.IsUnavailable, effectivePrice, params.NowUnix)

	lastChangedAt := int64(0)
	if exists {
		lastChangedAt = prev.LastChangedAt
	}
	if reason == contract.PriceRecordReasonChange {
		lastChangedAt = params.NowUnix
	}

	lastRecordedAt := params.NowUnix
	if reason == "" && exists && prev.LastRecordedAt > 0 {
		lastRecordedAt = prev.LastRecordedAt
	}

	isWatchedInt := 1
	if params.PreserveWatchState && exists {
		isWatchedInt = boolToInt(prev.IsWatched)
	}
	isUnavailableInt := boolToInt(item.IsUnavailable)

	if _, err := upsertStmt.ExecContext(
		ctx,
		string(params.TaskID), params.ProductID, name, productURL, imageURL,
		item.Price, item.DiscountedPrice, effectivePrice, item.DiscountRate,
		prevEffectivePrice,
		lowestPrice, lowestPriceAt,
		highestPrice, highestPriceAt,
		isUnavailableInt, isWatchedInt,
		lastChangedAt, lastRecordedAt, params.NowUnix, params.NowUnix,
	); err != nil {
		return "", apperrors.Wrap(err, apperrors.System, fmt.Sprintf("상품 상태 저장 실패 (product_id=%s)", params.ProductID))
	}

	if reason != "" {
		if _, err := insertHistoryStmt.ExecContext(
			ctx,
			string(params.TaskID), params.ProductID,
			item.Price, item.DiscountedPrice, effectivePrice, item.DiscountRate,
			isUnavailableInt, string(reason), params.NowUnix,
		); err != nil {
			return "", apperrors.Wrap(err, apperrors.System, fmt.Sprintf("가격 이력 저장 실패 (product_id=%s)", params.ProductID))
		}
	}

	return reason, nil
}

// RecordProductSnapshot 기존 상품의 단건 실시간 확인 결과를 감시 상태(is_watched) 변경 없이 즉시 DB에 반영합니다.
func (s *Store) RecordProductSnapshot(ctx context.Context, taskID contract.TaskID, item contract.ProductSnapshotInput, recordedAt time.Time) (*contract.PriceSnapshotRecordResult, error) {
	productID := strings.TrimSpace(item.ProductID)
	if strings.TrimSpace(string(taskID)) == "" || productID == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "단건 스냅샷 저장 실패: taskID와 productID는 필수입니다")
	}

	if recordedAt.IsZero() {
		recordedAt = time.Now().UTC()
	} else {
		recordedAt = recordedAt.UTC()
	}
	nowUnix := recordedAt.Unix()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "단건 스냅샷 저장 트랜잭션 시작 실패")
	}
	defer func() {
		_ = tx.Rollback()
	}()

	prev, exists, err := loadExistingProductTx(ctx, tx, taskID, productID)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, contract.ErrPriceHistoryProductNotFound
	}

	upsertStmt, err := tx.PrepareContext(ctx, upsertProductSQL)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "상품 UPSERT 쿼리 준비 실패")
	}
	defer upsertStmt.Close()

	insertHistoryStmt, err := tx.PrepareContext(ctx, insertPriceHistorySQL)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 INSERT 쿼리 준비 실패")
	}
	defer insertHistoryStmt.Close()

	reason, err := resolveAndWriteProductSnapshot(ctx, upsertStmt, insertHistoryStmt, productSnapshotWriteParams{
		TaskID:             taskID,
		ProductID:          productID,
		Item:               item,
		Existing:           prev,
		Exists:             true,
		PreserveWatchState: true,
		NowUnix:            nowUnix,
	})
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "단건 스냅샷 저장 트랜잭션 커밋 실패")
	}

	return &contract.PriceSnapshotRecordResult{
		ProductID: productID,
		Updated:   reason != "",
		Reason:    reason,
	}, nil
}

// RecordBatch 수집 사이클에서 확보한 상품 스냅샷 목록을 원자적 트랜잭션으로 기록합니다.
//
// [기록 정책]
//   - 신규 상품: record_reason = 'initial'로 이력 기록
//   - 가격·할인율·판매 상태 변동: record_reason = 'change'로 이력 기록
//   - 변동 없으나 KST 기준 날짜가 바뀐 경우: record_reason = 'heartbeat'로 일별 기준점 기록
//   - 같은 날 변동 없음: price_history INSERT 생략, products.last_checked_at만 갱신
func (s *Store) RecordBatch(ctx context.Context, taskID contract.TaskID, items []contract.ProductSnapshotInput, recordedAt time.Time) error {
	if strings.TrimSpace(string(taskID)) == "" {
		return apperrors.New(apperrors.InvalidInput, "가격 이력 기록 실패: taskID는 필수입니다")
	}

	if recordedAt.IsZero() {
		recordedAt = time.Now().UTC()
	} else {
		recordedAt = recordedAt.UTC()
	}
	nowUnix := recordedAt.Unix()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "가격 이력 기록 트랜잭션 시작 실패")
	}
	defer func() {
		_ = tx.Rollback()
	}()

	existingByID, err := loadExistingProductsTx(ctx, tx, taskID)
	if err != nil {
		return err
	}

	activeWatchIDs, hasWatchList, err := loadActiveWatchIDsTx(ctx, tx, taskID)
	if err != nil {
		return err
	}

	upsertStmt, err := tx.PrepareContext(ctx, upsertProductSQL)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "상품 UPSERT 쿼리 준비 실패")
	}
	defer upsertStmt.Close()

	insertHistoryStmt, err := tx.PrepareContext(ctx, insertPriceHistorySQL)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "가격 이력 INSERT 쿼리 준비 실패")
	}
	defer insertHistoryStmt.Close()

	seenIDs := make(map[string]struct{}, len(items))

	for _, item := range items {
		productID := strings.TrimSpace(item.ProductID)
		if productID == "" {
			continue
		}

		// 동일 배치에 중복 상품 ID가 들어온 경우 첫 번째 유효 항목만 처리합니다.
		if _, duplicated := seenIDs[productID]; duplicated {
			continue
		}
		seenIDs[productID] = struct{}{}

		// 수집 도중 대시보드에서 감시 중지 또는 삭제된 상품은 재활성화/부활하지 않도록 건너뜁니다.
		if hasWatchList {
			if _, active := activeWatchIDs[productID]; !active {
				continue
			}
		}

		prev, exists := existingByID[productID]
		if _, err := resolveAndWriteProductSnapshot(ctx, upsertStmt, insertHistoryStmt, productSnapshotWriteParams{
			TaskID:             taskID,
			ProductID:          productID,
			Item:               item,
			Existing:           prev,
			Exists:             exists,
			PreserveWatchState: false,
			NowUnix:            nowUnix,
		}); err != nil {
			return err
		}
	}

	// 이번 배치에 포함되지 않은 기존 활성 상품은 감시 종료(is_watched=0)로 표시하되, 과거 이력은 보존합니다.
	if err := markUnwatchedProductsTx(ctx, tx, taskID, existingByID, seenIDs, activeWatchIDs, hasWatchList, nowUnix); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return apperrors.Wrap(err, apperrors.System, "가격 이력 트랜잭션 커밋 실패")
	}

	return nil
}

func loadExistingProductTx(ctx context.Context, tx *sql.Tx, taskID contract.TaskID, productID string) (existingProductState, bool, error) {
	var (
		state            existingProductState
		isUnavailableInt int
		isWatchedInt     int
	)

	err := tx.QueryRowContext(ctx, `
		SELECT
			name, url, image_url,
			price, discounted_price, effective_price, discount_rate,
			prev_effective_price,
			lowest_price, lowest_price_at,
			highest_price, highest_price_at,
			is_unavailable, is_watched, last_changed_at, last_recorded_at
		FROM products
		WHERE task_id = ? AND product_id = ?
	`, string(taskID), productID).Scan(
		&state.Name, &state.URL, &state.ImageURL,
		&state.Price, &state.DiscountedPrice, &state.EffectivePrice, &state.DiscountRate,
		&state.PrevEffectivePrice,
		&state.LowestPrice, &state.LowestPriceAt,
		&state.HighestPrice, &state.HighestPriceAt,
		&isUnavailableInt, &isWatchedInt, &state.LastChangedAt, &state.LastRecordedAt,
	)
	if err != nil {
		if err == sql.ErrNoRows {
			return existingProductState{}, false, nil
		}
		return existingProductState{}, false, apperrors.Wrap(err, apperrors.System, "단건 상품 상태 조회 실패")
	}

	state.IsUnavailable = isUnavailableInt != 0
	state.IsWatched = isWatchedInt != 0
	return state, true, nil
}

func loadExistingProductsTx(ctx context.Context, tx *sql.Tx, taskID contract.TaskID) (map[string]existingProductState, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT
			product_id, name, url, image_url,
			price, discounted_price, effective_price, discount_rate,
			prev_effective_price,
			lowest_price, lowest_price_at,
			highest_price, highest_price_at,
			is_unavailable, is_watched, last_changed_at, last_recorded_at
		FROM products
		WHERE task_id = ?
	`, string(taskID))
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "기존 상품 상태 조회 실패")
	}
	defer rows.Close()

	result := make(map[string]existingProductState)
	for rows.Next() {
		var (
			productID        string
			state            existingProductState
			isUnavailableInt int
			isWatchedInt     int
		)

		if err := rows.Scan(
			&productID, &state.Name, &state.URL, &state.ImageURL,
			&state.Price, &state.DiscountedPrice, &state.EffectivePrice, &state.DiscountRate,
			&state.PrevEffectivePrice,
			&state.LowestPrice, &state.LowestPriceAt,
			&state.HighestPrice, &state.HighestPriceAt,
			&isUnavailableInt, &isWatchedInt, &state.LastChangedAt, &state.LastRecordedAt,
		); err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, "기존 상품 상태 스캔 실패")
		}

		state.IsUnavailable = isUnavailableInt != 0
		state.IsWatched = isWatchedInt != 0
		result[productID] = state
	}

	if err := rows.Err(); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "기존 상품 상태 행 순회 실패")
	}

	return result, nil
}

func markUnwatchedProductsTx(
	ctx context.Context,
	tx *sql.Tx,
	taskID contract.TaskID,
	existingByID map[string]existingProductState,
	seenIDs map[string]struct{},
	activeWatchIDs map[string]struct{},
	hasWatchList bool,
	nowUnix int64,
) error {
	// watch_list 테이블에 해당 Task의 항목이 존재하는 경우, 실제 감시 활성(enabled=1) 목록을 기준으로
	// 감시 종료 여부를 판별합니다. (수집 도중 신규 등록되거나 일시 수집 실패로 이번 배치에서 누락된 상품을 보호)
	var toUnwatch []string
	for id, state := range existingByID {
		if hasWatchList {
			if _, activeInWatchList := activeWatchIDs[id]; !activeInWatchList {
				if state.IsWatched {
					toUnwatch = append(toUnwatch, id)
				}
			}
		} else {
			if state.IsWatched {
				if _, stillWatched := seenIDs[id]; !stillWatched {
					toUnwatch = append(toUnwatch, id)
				}
			}
		}
	}

	if len(toUnwatch) == 0 {
		return nil
	}

	stmt, err := tx.PrepareContext(ctx, `
		UPDATE products
		SET is_watched = 0, updated_at = ?
		WHERE task_id = ? AND product_id = ?
	`)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "감시 종료 상품 UPDATE 쿼리 준비 실패")
	}
	defer stmt.Close()

	for _, id := range toUnwatch {
		if _, err := stmt.ExecContext(ctx, nowUnix, string(taskID), id); err != nil {
			return apperrors.Wrap(err, apperrors.System, fmt.Sprintf("감시 종료 상품 상태 갱신 실패 (product_id=%s)", id))
		}
	}

	return nil
}

func loadActiveWatchIDsTx(ctx context.Context, tx *sql.Tx, taskID contract.TaskID) (map[string]struct{}, bool, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT product_id, enabled
		FROM watch_list
		WHERE task_id = ?
	`, string(taskID))
	if err != nil {
		return nil, false, apperrors.Wrap(err, apperrors.System, "감시 목록 활성 상태 조회 실패")
	}
	defer rows.Close()

	activeIDs := make(map[string]struct{})
	hasAny := false
	for rows.Next() {
		hasAny = true
		var (
			productID string
			enabled   int
		)
		if err := rows.Scan(&productID, &enabled); err != nil {
			return nil, false, apperrors.Wrap(err, apperrors.System, "감시 목록 활성 상태 스캔 실패")
		}
		if enabled != 0 {
			activeIDs[productID] = struct{}{}
		}
	}

	if err := rows.Err(); err != nil {
		return nil, false, apperrors.Wrap(err, apperrors.System, "감시 목록 활성 상태 순회 실패")
	}

	// watch_list가 비어 있더라도 이미 CSV 자동 이관 등 감시 목록 관리가 활성화된 Task라면
	// hasWatchList = true로 취급하여, 사용자가 마지막 감시 상품을 삭제한 직후 배치가 완료되어도
	// 삭제된 상품이 재활성화(부활)되지 않도록 보호합니다.
	if !hasAny {
		var imported int
		metaErr := tx.QueryRowContext(ctx, `
			SELECT imported_from_csv
			FROM watch_list_meta
			WHERE task_id = ?
		`, string(taskID)).Scan(&imported)
		if metaErr == nil && imported != 0 {
			hasAny = true
		}
	}

	return activeIDs, hasAny, nil
}

func resolveLowestPrice(exists bool, prev existingProductState, item contract.ProductSnapshotInput, effectivePrice int, nowUnix int64) (int, int64) {
	lowestPrice := 0
	var lowestPriceAt int64

	if exists && prev.LowestPrice > 0 {
		lowestPrice = prev.LowestPrice
		lowestPriceAt = prev.LowestPriceAt
	}

	// 기존 스냅샷에서 이월된 역대 최저가 반영 (최초 도입 시 과거 최저가 보존)
	if item.LowestPrice > 0 && (lowestPrice == 0 || item.LowestPrice < lowestPrice) {
		lowestPrice = item.LowestPrice
		if !item.LowestPriceAt.IsZero() {
			lowestPriceAt = item.LowestPriceAt.UTC().Unix()
		} else {
			lowestPriceAt = nowUnix
		}
	}

	// 현재 실구매가가 더 낮으면 갱신
	if !item.IsUnavailable && effectivePrice > 0 && (lowestPrice == 0 || effectivePrice < lowestPrice) {
		lowestPrice = effectivePrice
		lowestPriceAt = nowUnix
	}

	return lowestPrice, lowestPriceAt
}

func resolveHighestPrice(exists bool, prev existingProductState, isUnavailable bool, effectivePrice int, nowUnix int64) (int, int64) {
	highestPrice := 0
	var highestPriceAt int64

	if exists && prev.HighestPrice > 0 {
		highestPrice = prev.HighestPrice
		highestPriceAt = prev.HighestPriceAt
	}

	if !isUnavailable && effectivePrice > 0 && (highestPrice == 0 || effectivePrice > highestPrice) {
		highestPrice = effectivePrice
		highestPriceAt = nowUnix
	}

	return highestPrice, highestPriceAt
}

func boolToInt(v bool) int {
	if v {
		return 1
	}

	return 0
}
