package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/contract"
)

// 컴파일 타임에 WatchListStore 및 ProductPreferenceStore 인터페이스 구현 여부를 검증합니다.
var (
	_ contract.WatchListStore         = (*Store)(nil)
	_ contract.ProductPreferenceStore = (*Store)(nil)
)

// HasImportedCSV 해당 Task의 최초 CSV 자동 가져오기가 이미 완료되었는지 반환합니다.
func (s *Store) HasImportedCSV(ctx context.Context, taskID contract.TaskID) (bool, error) {
	if strings.TrimSpace(string(taskID)) == "" {
		return false, apperrors.New(apperrors.InvalidInput, "taskID는 필수입니다")
	}

	var imported int
	err := s.db.QueryRowContext(ctx, `
		SELECT imported_from_csv
		FROM watch_list_meta
		WHERE task_id = ?
	`, string(taskID)).Scan(&imported)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		return false, apperrors.Wrap(err, apperrors.System, "CSV 이관 상태 조회 실패")
	}

	return imported != 0, nil
}

// ImportInitialItems 최초 1회 CSV 항목을 watch_list와 products 테이블에 원자적으로 적재하고 완료 플래그를 기록합니다.
//
// 이미 이관이 완료된 경우에는 중복 적재를 건너뛰고 (0, nil)을 반환합니다.
func (s *Store) ImportInitialItems(ctx context.Context, taskID contract.TaskID, items []contract.WatchListItem, importedAt time.Time) (int, error) {
	if strings.TrimSpace(string(taskID)) == "" {
		return 0, apperrors.New(apperrors.InvalidInput, "taskID는 필수입니다")
	}

	if importedAt.IsZero() {
		importedAt = time.Now().UTC()
	} else {
		importedAt = importedAt.UTC()
	}
	nowUnix := importedAt.Unix()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, apperrors.Wrap(err, apperrors.System, "CSV 이관 트랜잭션 시작 실패")
	}
	defer func() {
		_ = tx.Rollback()
	}()

	// 멱등성 보장: 이미 이관 완료된 경우 즉시 반환
	var alreadyImported int
	err = tx.QueryRowContext(ctx, `
		SELECT imported_from_csv FROM watch_list_meta WHERE task_id = ?
	`, string(taskID)).Scan(&alreadyImported)
	if err == nil && alreadyImported != 0 {
		return 0, nil
	} else if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return 0, apperrors.Wrap(err, apperrors.System, "CSV 이관 메타 확인 실패")
	}

	insertWatchStmt, err := tx.PrepareContext(ctx, `
		INSERT OR IGNORE INTO watch_list (
			task_id, product_id, name, enabled, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?)
	`)
	if err != nil {
		return 0, apperrors.Wrap(err, apperrors.System, "감시 목록 INSERT 쿼리 준비 실패")
	}
	defer insertWatchStmt.Close()

	insertProductStmt, err := tx.PrepareContext(ctx, `
		INSERT OR IGNORE INTO products (
			task_id, product_id, name, url,
			price, discounted_price, effective_price, discount_rate,
			lowest_price, lowest_price_at,
			highest_price, highest_price_at,
			is_unavailable, is_watched,
			last_changed_at, last_recorded_at, last_checked_at, updated_at
		) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?, 0, 0, 0, ?)
	`)
	if err != nil {
		return 0, apperrors.Wrap(err, apperrors.System, "초기 상품 요약 INSERT 쿼리 준비 실패")
	}
	defer insertProductStmt.Close()

	importedCount := 0
	for _, item := range items {
		productID := strings.TrimSpace(item.ProductID)
		if productID == "" {
			continue
		}

		enabledInt := boolToInt(item.Enabled)
		res, err := insertWatchStmt.ExecContext(ctx, string(taskID), productID, strings.TrimSpace(item.Name), enabledInt, nowUnix, nowUnix)
		if err != nil {
			return 0, apperrors.Wrap(err, apperrors.System, fmt.Sprintf("감시 목록 항목 이관 실패 (product_id=%s)", productID))
		}
		if affected, _ := res.RowsAffected(); affected > 0 {
			importedCount++
		}

		productURL := ""
		if taskID == "KURLY" {
			productURL = "https://www.kurly.com/goods/" + productID
		}

		if _, err := insertProductStmt.ExecContext(ctx, string(taskID), productID, strings.TrimSpace(item.Name), productURL, enabledInt, nowUnix); err != nil {
			return 0, apperrors.Wrap(err, apperrors.System, fmt.Sprintf("초기 상품 행 생성 실패 (product_id=%s)", productID))
		}
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO watch_list_meta (task_id, imported_from_csv, imported_at)
		VALUES (?, 1, ?)
		ON CONFLICT(task_id) DO UPDATE SET
			imported_from_csv = 1,
			imported_at = excluded.imported_at
	`, string(taskID), nowUnix); err != nil {
		return 0, apperrors.Wrap(err, apperrors.System, "CSV 이관 완료 메타 기록 실패")
	}

	if err := tx.Commit(); err != nil {
		return 0, apperrors.Wrap(err, apperrors.System, "CSV 이관 트랜잭션 커밋 실패")
	}

	return importedCount, nil
}

// ListWatchItems 해당 Task의 감시 목록 전체(활성/비활성 모두 포함)를 반환합니다.
func (s *Store) ListWatchItems(ctx context.Context, taskID contract.TaskID) ([]contract.WatchListItem, error) {
	if strings.TrimSpace(string(taskID)) == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "taskID는 필수입니다")
	}

	rows, err := s.db.QueryContext(ctx, `
		SELECT task_id, product_id, name, enabled, created_at, updated_at
		FROM watch_list
		WHERE task_id = ?
		ORDER BY created_at ASC, product_id ASC
	`, string(taskID))
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "감시 목록 조회 실패")
	}
	defer rows.Close()

	items := make([]contract.WatchListItem, 0)
	for rows.Next() {
		var (
			item       contract.WatchListItem
			taskIDStr  string
			enabledInt int
			createdSec int64
			updatedSec int64
		)

		if err := rows.Scan(&taskIDStr, &item.ProductID, &item.Name, &enabledInt, &createdSec, &updatedSec); err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, "감시 목록 행 스캔 실패")
		}

		item.TaskID = contract.TaskID(taskIDStr)
		item.Enabled = enabledInt != 0
		if createdSec > 0 {
			item.CreatedAt = time.Unix(createdSec, 0).UTC()
		}
		if updatedSec > 0 {
			item.UpdatedAt = time.Unix(updatedSec, 0).UTC()
		}
		items = append(items, item)
	}

	if err := rows.Err(); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "감시 목록 순회 실패")
	}

	return items, nil
}

// GetWatchItem 특정 상품의 감시 목록 항목을 조회합니다.
func (s *Store) GetWatchItem(ctx context.Context, taskID contract.TaskID, productID string) (*contract.WatchListItem, error) {
	productID = strings.TrimSpace(productID)
	if strings.TrimSpace(string(taskID)) == "" || productID == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "taskID와 productID는 필수입니다")
	}

	var (
		item       contract.WatchListItem
		taskIDStr  string
		enabledInt int
		createdSec int64
		updatedSec int64
	)

	err := s.db.QueryRowContext(ctx, `
		SELECT task_id, product_id, name, enabled, created_at, updated_at
		FROM watch_list
		WHERE task_id = ? AND product_id = ?
	`, string(taskID), productID).Scan(&taskIDStr, &item.ProductID, &item.Name, &enabledInt, &createdSec, &updatedSec)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, contract.ErrWatchListItemNotFound
		}
		return nil, apperrors.Wrap(err, apperrors.System, "감시 목록 단건 조회 실패")
	}

	item.TaskID = contract.TaskID(taskIDStr)
	item.Enabled = enabledInt != 0
	if createdSec > 0 {
		item.CreatedAt = time.Unix(createdSec, 0).UTC()
	}
	if updatedSec > 0 {
		item.UpdatedAt = time.Unix(updatedSec, 0).UTC()
	}

	return &item, nil
}

// AddWatchItem 새 감시 대상 상품을 등록하고, 미리보기 가격 정보가 있으면 초기 가격 이력까지 함께 기록합니다.
func (s *Store) AddWatchItem(ctx context.Context, taskID contract.TaskID, preview contract.ProductPreview, now time.Time) (*contract.WatchListItem, error) {
	productID := strings.TrimSpace(preview.ProductID)
	if strings.TrimSpace(string(taskID)) == "" || productID == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "taskID와 productID는 필수입니다")
	}

	if now.IsZero() {
		now = time.Now().UTC()
	} else {
		now = now.UTC()
	}
	nowUnix := now.Unix()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "감시 상품 등록 트랜잭션 시작 실패")
	}
	defer func() {
		_ = tx.Rollback()
	}()

	// 이미 watch_list에 등록되어 있는지 확인
	var dummy int
	err = tx.QueryRowContext(ctx, `
		SELECT 1 FROM watch_list WHERE task_id = ? AND product_id = ?
	`, string(taskID), productID).Scan(&dummy)
	if err == nil {
		return nil, contract.ErrWatchListItemAlreadyExists
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, apperrors.Wrap(err, apperrors.System, "감시 상품 중복 확인 실패")
	}

	name := strings.TrimSpace(preview.Name)
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO watch_list (task_id, product_id, name, enabled, created_at, updated_at)
		VALUES (?, ?, ?, 1, ?, ?)
	`, string(taskID), productID, name, nowUnix, nowUnix); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "감시 목록 등록 실패")
	}

	// 기존에 이력이 보존되어 있던 상품인지 확인하여 최저가/최고가/변동 여부 계산
	existingMap, err := loadExistingProductsTx(ctx, tx, taskID)
	if err != nil {
		return nil, err
	}
	prev, exists := existingMap[productID]

	effectivePrice := preview.EffectivePrice
	if !preview.IsUnavailable && effectivePrice <= 0 && preview.Price > 0 {
		effectivePrice = preview.Price
	}
	if preview.IsUnavailable {
		effectivePrice = 0
	}

	if name == "" && exists {
		name = prev.Name
	}
	productURL := strings.TrimSpace(preview.URL)
	if productURL == "" && exists {
		productURL = prev.URL
	}
	imageURL := strings.TrimSpace(preview.ImageURL)
	if imageURL == "" && exists {
		imageURL = prev.ImageURL
	}

	var prevEffectivePrice sql.NullInt64
	if exists {
		prevEffectivePrice = prev.PrevEffectivePrice
		if !prev.IsUnavailable && prev.EffectivePrice > 0 && !preview.IsUnavailable && effectivePrice > 0 && effectivePrice != prev.EffectivePrice {
			prevEffectivePrice = sql.NullInt64{Int64: int64(prev.EffectivePrice), Valid: true}
		}
	}

	lowestPrice, lowestPriceAt := resolveLowestPrice(exists, prev, contract.ProductSnapshotInput{
		ProductID:       productID,
		Price:           preview.Price,
		DiscountedPrice: preview.DiscountedPrice,
		EffectivePrice:  effectivePrice,
		DiscountRate:    preview.DiscountRate,
		IsUnavailable:   preview.IsUnavailable,
	}, effectivePrice, nowUnix)
	highestPrice, highestPriceAt := resolveHighestPrice(exists, prev, preview.IsUnavailable, effectivePrice, nowUnix)

	var reason contract.PriceRecordReason
	if !exists || prev.LastRecordedAt == 0 {
		reason = contract.PriceRecordReasonInitial
	} else if prev.Price != preview.Price ||
		prev.DiscountedPrice != preview.DiscountedPrice ||
		prev.EffectivePrice != effectivePrice ||
		prev.DiscountRate != preview.DiscountRate ||
		prev.IsUnavailable != preview.IsUnavailable {
		reason = contract.PriceRecordReasonChange
	}

	lastChangedAt := int64(0)
	if exists {
		lastChangedAt = prev.LastChangedAt
	}
	if reason == contract.PriceRecordReasonChange {
		lastChangedAt = nowUnix
	}

	lastRecordedAt := nowUnix
	if reason == "" && exists && prev.LastRecordedAt > 0 {
		lastRecordedAt = prev.LastRecordedAt
	}

	isUnavailableInt := boolToInt(preview.IsUnavailable)

	if _, err := tx.ExecContext(ctx, `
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
			?, 1,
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
			is_watched = 1,
			last_changed_at = excluded.last_changed_at,
			last_recorded_at = excluded.last_recorded_at,
			last_checked_at = excluded.last_checked_at,
			updated_at = excluded.updated_at
	`,
		string(taskID), productID, name, productURL, imageURL,
		preview.Price, preview.DiscountedPrice, effectivePrice, preview.DiscountRate,
		prevEffectivePrice,
		lowestPrice, lowestPriceAt,
		highestPrice, highestPriceAt,
		isUnavailableInt,
		lastChangedAt, lastRecordedAt, nowUnix, nowUnix,
	); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "신규 상품 요약 저장 실패")
	}

	if reason != "" {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO price_history (
				task_id, product_id,
				price, discounted_price, effective_price, discount_rate,
				is_unavailable, record_reason, recorded_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		`,
			string(taskID), productID,
			preview.Price, preview.DiscountedPrice, effectivePrice, preview.DiscountRate,
			isUnavailableInt, string(reason), nowUnix,
		); err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, "신규 상품 초기 가격 이력 저장 실패")
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "감시 상품 등록 트랜잭션 커밋 실패")
	}

	return &contract.WatchListItem{
		TaskID:    taskID,
		ProductID: productID,
		Name:      name,
		Enabled:   true,
		CreatedAt: now,
		UpdatedAt: now,
	}, nil
}

// SetWatchItemEnabled 특정 상품의 감시 활성화 상태(true: 감시 중, false: 감시 중지)를 전환합니다.
func (s *Store) SetWatchItemEnabled(ctx context.Context, taskID contract.TaskID, productID string, enabled bool, now time.Time) error {
	productID = strings.TrimSpace(productID)
	if strings.TrimSpace(string(taskID)) == "" || productID == "" {
		return apperrors.New(apperrors.InvalidInput, "taskID와 productID는 필수입니다")
	}

	if now.IsZero() {
		now = time.Now().UTC()
	} else {
		now = now.UTC()
	}
	nowUnix := now.Unix()
	enabledInt := boolToInt(enabled)

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "감시 상태 변경 트랜잭션 시작 실패")
	}
	defer func() {
		_ = tx.Rollback()
	}()

	res, err := tx.ExecContext(ctx, `
		UPDATE watch_list
		SET enabled = ?, updated_at = ?
		WHERE task_id = ? AND product_id = ?
	`, enabledInt, nowUnix, string(taskID), productID)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "감시 목록 상태 변경 실패")
	}

	affected, _ := res.RowsAffected()
	if affected == 0 {
		return contract.ErrWatchListItemNotFound
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE products
		SET is_watched = ?, updated_at = ?
		WHERE task_id = ? AND product_id = ?
	`, enabledInt, nowUnix, string(taskID), productID); err != nil {
		return apperrors.Wrap(err, apperrors.System, "상품 요약 감시 상태 동기화 실패")
	}

	if err := tx.Commit(); err != nil {
		return apperrors.Wrap(err, apperrors.System, "감시 상태 변경 트랜잭션 커밋 실패")
	}

	return nil
}

// RemoveWatchItem 감시 목록에서 상품을 제거합니다.
//
// deleteHistory가 true이면 과거 가격 이력(price_history)과 상품 요약(products)까지 모두 삭제합니다.
// false이면 watch_list에서만 제거하고 과거 이력은 보존합니다(products.is_watched = 0).
func (s *Store) RemoveWatchItem(ctx context.Context, taskID contract.TaskID, productID string, deleteHistory bool, now time.Time) error {
	productID = strings.TrimSpace(productID)
	if strings.TrimSpace(string(taskID)) == "" || productID == "" {
		return apperrors.New(apperrors.InvalidInput, "taskID와 productID는 필수입니다")
	}

	if now.IsZero() {
		now = time.Now().UTC()
	} else {
		now = now.UTC()
	}
	nowUnix := now.Unix()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "감시 상품 제거 트랜잭션 시작 실패")
	}
	defer func() {
		_ = tx.Rollback()
	}()

	resWatch, err := tx.ExecContext(ctx, `
		DELETE FROM watch_list
		WHERE task_id = ? AND product_id = ?
	`, string(taskID), productID)
	if err != nil {
		return apperrors.Wrap(err, apperrors.System, "감시 목록 항목 삭제 실패")
	}
	watchDeleted, _ := resWatch.RowsAffected()

	if deleteHistory {
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM price_history
			WHERE task_id = ? AND product_id = ?
		`, string(taskID), productID); err != nil {
			return apperrors.Wrap(err, apperrors.System, "과거 가격 이력 삭제 실패")
		}

		resProd, err := tx.ExecContext(ctx, `
			DELETE FROM products
			WHERE task_id = ? AND product_id = ?
		`, string(taskID), productID)
		if err != nil {
			return apperrors.Wrap(err, apperrors.System, "상품 요약 삭제 실패")
		}
		prodDeleted, _ := resProd.RowsAffected()

		if watchDeleted == 0 && prodDeleted == 0 {
			return contract.ErrWatchListItemNotFound
		}
	} else {
		if watchDeleted == 0 {
			return contract.ErrWatchListItemNotFound
		}

		if _, err := tx.ExecContext(ctx, `
			UPDATE products
			SET is_watched = 0, updated_at = ?
			WHERE task_id = ? AND product_id = ?
		`, nowUnix, string(taskID), productID); err != nil {
			return apperrors.Wrap(err, apperrors.System, "상품 요약 감시 종료 처리 실패")
		}
	}

	if err := tx.Commit(); err != nil {
		return apperrors.Wrap(err, apperrors.System, "감시 상품 제거 트랜잭션 커밋 실패")
	}

	return nil
}

const (
	maxProductTagsCount  = 10
	maxProductTagRunes   = 24
	maxTargetPriceAmount = 100_000_000
)

// UpdateProductPreferences 특정 상품의 목표 구매가, 커스텀 태그 또는 즐겨찾기 상태를 갱신합니다.
func (s *Store) UpdateProductPreferences(
	ctx context.Context,
	taskID contract.TaskID,
	productID string,
	update contract.ProductPreferencesUpdate,
	now time.Time,
) (*contract.ProductPreferences, error) {
	productID = strings.TrimSpace(productID)
	if strings.TrimSpace(string(taskID)) == "" || productID == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "taskID와 productID는 필수입니다")
	}
	if update.TargetPrice == nil && update.Tags == nil && update.IsPinned == nil {
		return nil, apperrors.New(apperrors.InvalidInput, "target_price, tags, is_pinned 중 하나 이상을 입력해주세요")
	}
	if update.TargetPrice != nil && (*update.TargetPrice < 0 || *update.TargetPrice > maxTargetPriceAmount) {
		return nil, apperrors.New(apperrors.InvalidInput, "목표 구매가는 0원 이상 1억원 이하로 입력해주세요")
	}

	var normalizedTags []string
	if update.Tags != nil {
		normalizedTags = normalizeTagSlice(*update.Tags)
		if len(normalizedTags) > maxProductTagsCount {
			return nil, apperrors.New(apperrors.InvalidInput, fmt.Sprintf("태그는 최대 %d개까지 등록할 수 있습니다", maxProductTagsCount))
		}
		for _, tag := range normalizedTags {
			if utf8.RuneCountInString(tag) > maxProductTagRunes {
				return nil, apperrors.New(apperrors.InvalidInput, fmt.Sprintf("각 태그는 최대 %d자까지 입력할 수 있습니다", maxProductTagRunes))
			}
		}
	}

	if now.IsZero() {
		now = time.Now().UTC()
	} else {
		now = now.UTC()
	}
	nowUnix := now.Unix()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "상품 사용자 설정 변경 트랜잭션 시작 실패")
	}
	defer func() {
		_ = tx.Rollback()
	}()

	var (
		curTargetPrice int
		curTagsRaw     string
		curIsPinnedInt int
	)
	err = tx.QueryRowContext(ctx, `
		SELECT target_price, tags, is_pinned
		FROM products
		WHERE task_id = ? AND product_id = ?
	`, string(taskID), productID).Scan(&curTargetPrice, &curTagsRaw, &curIsPinnedInt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, contract.ErrPriceHistoryProductNotFound
		}
		return nil, apperrors.Wrap(err, apperrors.System, "상품 사용자 설정 조회 실패")
	}

	nextTargetPrice := curTargetPrice
	if update.TargetPrice != nil {
		nextTargetPrice = *update.TargetPrice
	}

	nextTags := parseTagsColumn(curTagsRaw)
	if update.Tags != nil {
		nextTags = normalizedTags
	}

	nextIsPinned := curIsPinnedInt != 0
	if update.IsPinned != nil {
		nextIsPinned = *update.IsPinned
	}

	var tagsEncoded string
	if len(nextTags) > 0 {
		rawBytes, err := json.Marshal(nextTags)
		if err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, "태그 직렬화 실패")
		}
		tagsEncoded = string(rawBytes)
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE products
		SET target_price = ?, tags = ?, is_pinned = ?, updated_at = ?
		WHERE task_id = ? AND product_id = ?
	`, nextTargetPrice, tagsEncoded, boolToInt(nextIsPinned), nowUnix, string(taskID), productID); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "상품 사용자 설정 저장 실패")
	}

	if err := tx.Commit(); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "상품 사용자 설정 변경 트랜잭션 커밋 실패")
	}

	if nextTags == nil {
		nextTags = []string{}
	}

	return &contract.ProductPreferences{
		ProductID:   productID,
		TargetPrice: nextTargetPrice,
		Tags:        nextTags,
		IsPinned:    nextIsPinned,
	}, nil
}
