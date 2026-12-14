package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/contract"
)

// ListProducts 대시보드 요약 통계와 필터링·정렬된 상품 목록을 반환합니다.
func (s *Store) ListProducts(ctx context.Context, filter contract.ProductListFilter) (*contract.ProductListResult, error) {
	if strings.TrimSpace(string(filter.TaskID)) == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "상품 목록 조회 실패: taskID는 필수입니다")
	}

	summary, err := s.queryDashboardSummary(ctx, filter.TaskID)
	if err != nil {
		return nil, err
	}

	products, err := s.queryProducts(ctx, filter)
	if err != nil {
		return nil, err
	}

	return &contract.ProductListResult{
		Summary:  summary,
		Products: products,
	}, nil
}

func (s *Store) queryDashboardSummary(ctx context.Context, taskID contract.TaskID) (contract.ProductDashboardSummary, error) {
	var (
		summary       contract.ProductDashboardSummary
		maxCheckedSec sql.NullInt64
	)

	err := s.db.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(CASE WHEN is_watched = 1 THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN is_watched = 1 AND is_unavailable = 0 AND discount_rate > 0 THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN is_watched = 1 AND is_unavailable = 0 AND effective_price > 0 AND lowest_price > 0 AND effective_price <= lowest_price THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN is_watched = 1 AND is_unavailable = 1 THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN is_watched = 0 THEN 1 ELSE 0 END), 0),
			MAX(CASE WHEN is_watched = 1 THEN last_checked_at ELSE NULL END)
		FROM products
		WHERE task_id = ?
	`, string(taskID)).Scan(
		&summary.TotalWatchedCount,
		&summary.OnSaleCount,
		&summary.LowestPriceCount,
		&summary.UnavailableCount,
		&summary.UnwatchedCount,
		&maxCheckedSec,
	)
	if err != nil {
		return contract.ProductDashboardSummary{}, apperrors.Wrap(err, apperrors.System, "대시보드 요약 통계 조회 실패")
	}

	if maxCheckedSec.Valid && maxCheckedSec.Int64 > 0 {
		t := time.Unix(maxCheckedSec.Int64, 0).UTC()
		summary.LastCheckedAt = &t
	}

	return summary, nil
}

func (s *Store) queryProducts(ctx context.Context, filter contract.ProductListFilter) ([]contract.ProductSummary, error) {
	whereClauses := []string{"p.task_id = ?"}
	args := []any{string(filter.TaskID)}

	status := filter.Status
	if status == "" {
		status = contract.ProductStatusWatched
	}

	switch status {
	case contract.ProductStatusWatched:
		whereClauses = append(whereClauses, "p.is_watched = 1")
	case contract.ProductStatusAll:
		// 필터 없음
	case contract.ProductStatusOnSale:
		whereClauses = append(whereClauses, "p.is_watched = 1 AND p.is_unavailable = 0 AND p.discount_rate > 0")
	case contract.ProductStatusLowest:
		whereClauses = append(whereClauses, "p.is_watched = 1 AND p.is_unavailable = 0 AND p.effective_price > 0 AND p.lowest_price > 0 AND p.effective_price <= p.lowest_price")
	case contract.ProductStatusUnavailable:
		whereClauses = append(whereClauses, "p.is_watched = 1 AND p.is_unavailable = 1")
	case contract.ProductStatusUnwatched:
		whereClauses = append(whereClauses, "p.is_watched = 0")
	default:
		return nil, apperrors.New(apperrors.InvalidInput, "지원하지 않는 상품 상태 필터입니다")
	}

	if q := strings.TrimSpace(filter.Query); q != "" {
		lowerQ := strings.ToLower(q)
		escaped := "%" + lowerQ + "%"
		tagQ := strings.TrimSpace(strings.TrimPrefix(lowerQ, "#"))
		if tagQ != "" {
			escapedTag := "%" + tagQ + "%"
			whereClauses = append(whereClauses, "(LOWER(p.name) LIKE ? OR LOWER(p.product_id) LIKE ? OR LOWER(p.tags) LIKE ?)")
			args = append(args, escaped, escaped, escapedTag)
		} else {
			whereClauses = append(whereClauses, "(LOWER(p.name) LIKE ? OR LOWER(p.product_id) LIKE ?)")
			args = append(args, escaped, escaped)
		}
	}

	var orderBy string
	switch filter.SortBy {
	case "", contract.ProductSortDiscountRate:
		orderBy = "p.is_unavailable ASC, p.discount_rate DESC, p.last_changed_at DESC, p.last_recorded_at DESC, p.name ASC"
	case contract.ProductSortUpdatedAt:
		orderBy = "p.last_changed_at DESC, p.is_unavailable ASC, p.last_recorded_at DESC, p.name ASC"
	case contract.ProductSortPriceAsc:
		orderBy = "p.is_unavailable ASC, CASE WHEN p.effective_price <= 0 THEN 1 ELSE 0 END ASC, p.effective_price ASC, p.name ASC"
	case contract.ProductSortPriceDesc:
		orderBy = "p.is_unavailable ASC, p.effective_price DESC, p.name ASC"
	case contract.ProductSortName:
		orderBy = "p.name ASC, p.product_id ASC"
	case contract.ProductSortPriceDrop:
		orderBy = "p.is_unavailable ASC, CASE WHEN p.prev_effective_price IS NOT NULL AND p.prev_effective_price > 0 AND p.effective_price > 0 AND p.prev_effective_price > p.effective_price THEN 0 ELSE 1 END ASC, (COALESCE(p.prev_effective_price, p.effective_price) - p.effective_price) DESC, p.discount_rate DESC, p.name ASC"
	case contract.ProductSortLowestGap:
		orderBy = "p.is_unavailable ASC, CASE WHEN p.effective_price > 0 AND p.lowest_price > 0 THEN 0 ELSE 1 END ASC, (CAST(p.effective_price - p.lowest_price AS REAL) / NULLIF(p.lowest_price, 0)) ASC, p.discount_rate DESC, p.name ASC"
	default:
		return nil, apperrors.New(apperrors.InvalidInput, "지원하지 않는 정렬 기준입니다")
	}

	querySQL := `
		SELECT
			p.task_id, p.product_id, p.name, p.url, p.image_url,
			p.price, p.discounted_price, p.effective_price, p.discount_rate,
			p.prev_effective_price,
			p.lowest_price, p.lowest_price_at,
			p.highest_price, p.highest_price_at,
			p.is_unavailable, p.is_watched,
			CASE WHEN w.product_id IS NOT NULL THEN 1 ELSE 0 END,
			p.target_price, p.tags, p.is_pinned,
			p.last_changed_at, p.last_recorded_at, p.last_checked_at
		FROM products p
		LEFT JOIN watch_list w
			ON p.task_id = w.task_id AND p.product_id = w.product_id
		WHERE ` + strings.Join(whereClauses, " AND ") + `
		ORDER BY ` + orderBy

	rows, err := s.db.QueryContext(ctx, querySQL, args...)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "상품 목록 조회 실패")
	}
	defer rows.Close()

	products := make([]contract.ProductSummary, 0)
	for rows.Next() {
		p, err := scanProductSummary(rows)
		if err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, "상품 목록 행 스캔 실패")
		}
		products = append(products, p)
	}

	if err := rows.Err(); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "상품 목록 행 순회 실패")
	}

	return products, nil
}

// GetProductHistory 특정 상품의 상세 정보와 지정 기간의 시계열 가격 이력을 반환합니다.
func (s *Store) GetProductHistory(ctx context.Context, query contract.PriceHistoryQuery) (*contract.ProductHistoryResult, error) {
	if strings.TrimSpace(string(query.TaskID)) == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "가격 이력 조회 실패: taskID는 필수입니다")
	}
	if strings.TrimSpace(query.ProductID) == "" {
		return nil, apperrors.New(apperrors.InvalidInput, "가격 이력 조회 실패: productID는 필수입니다")
	}

	row := s.db.QueryRowContext(ctx, `
		SELECT
			p.task_id, p.product_id, p.name, p.url, p.image_url,
			p.price, p.discounted_price, p.effective_price, p.discount_rate,
			p.prev_effective_price,
			p.lowest_price, p.lowest_price_at,
			p.highest_price, p.highest_price_at,
			p.is_unavailable, p.is_watched,
			CASE WHEN w.product_id IS NOT NULL THEN 1 ELSE 0 END,
			p.target_price, p.tags, p.is_pinned,
			p.last_changed_at, p.last_recorded_at, p.last_checked_at
		FROM products p
		LEFT JOIN watch_list w
			ON p.task_id = w.task_id AND p.product_id = w.product_id
		WHERE p.task_id = ? AND p.product_id = ?
	`, string(query.TaskID), strings.TrimSpace(query.ProductID))

	product, err := scanProductSummary(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, contract.ErrPriceHistoryProductNotFound
		}
		return nil, apperrors.Wrap(err, apperrors.System, "상품 상세 조회 실패")
	}

	// 지정 기간 시작 직전 기준점(Baseline) 조회: 기간 내 가격 변동이 없어도 수평 그래프를 그리기 위함
	var baseline *contract.PriceHistoryPoint
	if query.From != nil {
		bp, err := s.queryBaselinePoint(ctx, query.TaskID, product.ProductID, query.From.UTC().Unix())
		if err != nil {
			return nil, err
		}
		baseline = bp
	}

	whereClauses := []string{"task_id = ?", "product_id = ?"}
	args := []any{string(query.TaskID), product.ProductID}

	if query.From != nil {
		whereClauses = append(whereClauses, "recorded_at >= ?")
		args = append(args, query.From.UTC().Unix())
	}
	if query.To != nil {
		whereClauses = append(whereClauses, "recorded_at <= ?")
		args = append(args, query.To.UTC().Unix())
	}

	historySQL := `
		SELECT
			recorded_at, price, discounted_price, effective_price,
			discount_rate, is_unavailable, record_reason
		FROM price_history
		WHERE ` + strings.Join(whereClauses, " AND ") + `
		ORDER BY recorded_at ASC, id ASC
	`

	rows, err := s.db.QueryContext(ctx, historySQL, args...)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 시계열 조회 실패")
	}
	defer rows.Close()

	history := make([]contract.PriceHistoryPoint, 0)
	for rows.Next() {
		pt, err := scanHistoryPoint(rows)
		if err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 행 스캔 실패")
		}
		history = append(history, pt)
	}

	if err := rows.Err(); err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 행 순회 실패")
	}

	stats := calculatePeriodStats(baseline, history)

	return &contract.ProductHistoryResult{
		Product:     product,
		PeriodStats: stats,
		Baseline:    baseline,
		History:     history,
	}, nil
}

func (s *Store) queryBaselinePoint(ctx context.Context, taskID contract.TaskID, productID string, fromUnix int64) (*contract.PriceHistoryPoint, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT
			recorded_at, price, discounted_price, effective_price,
			discount_rate, is_unavailable, record_reason
		FROM price_history
		WHERE task_id = ? AND product_id = ? AND recorded_at < ?
		ORDER BY recorded_at DESC, id DESC
		LIMIT 1
	`, string(taskID), productID, fromUnix)

	pt, err := scanHistoryPoint(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, apperrors.Wrap(err, apperrors.System, "기간 기준점(Baseline) 조회 실패")
	}

	return &pt, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanProductSummary(scanner rowScanner) (contract.ProductSummary, error) {
	var (
		p                contract.ProductSummary
		taskIDStr        string
		prevEffective    sql.NullInt64
		lowestAtUnix     int64
		highestAtUnix    int64
		isUnavailableInt int
		isWatchedInt     int
		inWatchListInt   int
		tagsRaw          string
		isPinnedInt      int
		lastChangedUnix  int64
		lastRecordedUnix int64
		lastCheckedUnix  int64
	)

	if err := scanner.Scan(
		&taskIDStr, &p.ProductID, &p.Name, &p.URL, &p.ImageURL,
		&p.Price, &p.DiscountedPrice, &p.EffectivePrice, &p.DiscountRate,
		&prevEffective,
		&p.LowestPrice, &lowestAtUnix,
		&p.HighestPrice, &highestAtUnix,
		&isUnavailableInt, &isWatchedInt, &inWatchListInt,
		&p.TargetPrice, &tagsRaw, &isPinnedInt,
		&lastChangedUnix, &lastRecordedUnix, &lastCheckedUnix,
	); err != nil {
		return contract.ProductSummary{}, err
	}

	p.TaskID = contract.TaskID(taskIDStr)
	p.IsUnavailable = isUnavailableInt != 0
	p.IsWatched = isWatchedInt != 0
	p.InWatchList = inWatchListInt != 0
	p.Tags = parseTagsColumn(tagsRaw)
	p.IsPinned = isPinnedInt != 0

	if prevEffective.Valid {
		v := int(prevEffective.Int64)
		p.PrevEffectivePrice = &v
		if !p.IsUnavailable && p.EffectivePrice > 0 {
			p.PriceChange = p.EffectivePrice - v
		}
	}

	if lowestAtUnix > 0 {
		t := time.Unix(lowestAtUnix, 0).UTC()
		p.LowestPriceAt = &t
	}
	if highestAtUnix > 0 {
		t := time.Unix(highestAtUnix, 0).UTC()
		p.HighestPriceAt = &t
	}
	if lastChangedUnix > 0 {
		t := time.Unix(lastChangedUnix, 0).UTC()
		p.LastChangedAt = &t
	}
	if lastRecordedUnix > 0 {
		p.LastRecordedAt = time.Unix(lastRecordedUnix, 0).UTC()
	}
	if lastCheckedUnix > 0 {
		p.LastCheckedAt = time.Unix(lastCheckedUnix, 0).UTC()
	}

	p.IsLowestNow = !p.IsUnavailable && p.EffectivePrice > 0 && p.LowestPrice > 0 && p.EffectivePrice <= p.LowestPrice

	return p, nil
}

func parseTagsColumn(raw string) []string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}

	var tags []string
	if err := json.Unmarshal([]byte(trimmed), &tags); err == nil {
		return normalizeTagSlice(tags)
	}

	return nil
}

func normalizeTagSlice(raw []string) []string {
	if len(raw) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, t := range raw {
		cleaned := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(t), "#"))
		if cleaned == "" {
			continue
		}
		if _, dup := seen[cleaned]; dup {
			continue
		}
		seen[cleaned] = struct{}{}
		out = append(out, cleaned)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func scanHistoryPoint(scanner rowScanner) (contract.PriceHistoryPoint, error) {
	var (
		pt               contract.PriceHistoryPoint
		recordedAtUnix   int64
		isUnavailableInt int
		reasonStr        string
	)

	if err := scanner.Scan(
		&recordedAtUnix,
		&pt.Price,
		&pt.DiscountedPrice,
		&pt.EffectivePrice,
		&pt.DiscountRate,
		&isUnavailableInt,
		&reasonStr,
	); err != nil {
		return contract.PriceHistoryPoint{}, err
	}

	pt.RecordedAt = time.Unix(recordedAtUnix, 0).UTC()
	pt.IsUnavailable = isUnavailableInt != 0
	pt.Reason = contract.PriceRecordReason(reasonStr)

	return pt, nil
}

func calculatePeriodStats(baseline *contract.PriceHistoryPoint, history []contract.PriceHistoryPoint) contract.PricePeriodStats {
	var (
		stats    contract.PricePeriodStats
		sum      int64
		count    int64
		minPrice int
		maxPrice int
	)

	consider := func(pt contract.PriceHistoryPoint) {
		if pt.IsUnavailable || pt.EffectivePrice <= 0 {
			return
		}
		if minPrice == 0 || pt.EffectivePrice < minPrice {
			minPrice = pt.EffectivePrice
		}
		if pt.EffectivePrice > maxPrice {
			maxPrice = pt.EffectivePrice
		}
		sum += int64(pt.EffectivePrice)
		count++
	}

	if baseline != nil {
		consider(*baseline)
	}

	for _, pt := range history {
		consider(pt)
		if pt.Reason == contract.PriceRecordReasonChange {
			stats.ChangeCount++
		}
	}

	stats.MinPrice = minPrice
	stats.MaxPrice = maxPrice
	if count > 0 {
		stats.AvgPrice = int(sum / count)
	}

	return stats
}
