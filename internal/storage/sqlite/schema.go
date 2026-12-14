package sqlite

import (
	"context"
	"database/sql"
	"fmt"
)

const schemaSQL = `
CREATE TABLE IF NOT EXISTS products (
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
	target_price         INTEGER NOT NULL DEFAULT 0,
	tags                 TEXT    NOT NULL DEFAULT '',
	is_pinned            INTEGER NOT NULL DEFAULT 0,
	last_changed_at      INTEGER NOT NULL DEFAULT 0,
	last_recorded_at     INTEGER NOT NULL DEFAULT 0,
	last_checked_at      INTEGER NOT NULL DEFAULT 0,
	updated_at           INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (task_id, product_id)
);

CREATE TABLE IF NOT EXISTS price_history (
	id               INTEGER PRIMARY KEY AUTOINCREMENT,
	task_id          TEXT    NOT NULL,
	product_id       TEXT    NOT NULL,
	price            INTEGER NOT NULL,
	discounted_price INTEGER NOT NULL,
	effective_price  INTEGER NOT NULL,
	discount_rate    INTEGER NOT NULL,
	is_unavailable   INTEGER NOT NULL DEFAULT 0,
	record_reason    TEXT    NOT NULL DEFAULT 'change',
	recorded_at      INTEGER NOT NULL,
	FOREIGN KEY (task_id, product_id) REFERENCES products(task_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_price_history_lookup
	ON price_history (task_id, product_id, recorded_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS watch_list (
	task_id     TEXT    NOT NULL,
	product_id  TEXT    NOT NULL,
	name        TEXT    NOT NULL DEFAULT '',
	enabled     INTEGER NOT NULL DEFAULT 1,
	created_at  INTEGER NOT NULL DEFAULT 0,
	updated_at  INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (task_id, product_id)
);

CREATE TABLE IF NOT EXISTS watch_list_meta (
	task_id           TEXT    PRIMARY KEY,
	imported_from_csv INTEGER NOT NULL DEFAULT 0,
	imported_at       INTEGER NOT NULL DEFAULT 0
);
`

func initSchema(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, schemaSQL); err != nil {
		return fmt.Errorf("가격 이력 스키마 초기화 실패: %w", err)
	}

	if err := migrateLastChangedAt(ctx, db); err != nil {
		return err
	}

	if err := migrateProductPreferences(ctx, db); err != nil {
		return err
	}

	return nil
}

// migrateLastChangedAt 기존 DB에 products.last_changed_at 컬럼이 없으면 추가하고,
// price_history 테이블의 실제 변동(record_reason = 'change') 이력에서 최신 변동 시각을 백필합니다.
func migrateLastChangedAt(ctx context.Context, db *sql.DB) error {
	exists, err := hasTableColumn(ctx, db, "products", "last_changed_at")
	if err != nil {
		return fmt.Errorf("products 테이블 컬럼 확인 실패: %w", err)
	}
	if exists {
		return nil
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("last_changed_at 마이그레이션 트랜잭션 시작 실패: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	if _, err := tx.ExecContext(ctx, `
		ALTER TABLE products
		ADD COLUMN last_changed_at INTEGER NOT NULL DEFAULT 0
	`); err != nil {
		return fmt.Errorf("products.last_changed_at 컬럼 추가 실패: %w", err)
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE products
		SET last_changed_at = COALESCE((
			SELECT MAX(h.recorded_at)
			FROM price_history h
			WHERE h.task_id = products.task_id
			  AND h.product_id = products.product_id
			  AND h.record_reason = 'change'
		), 0)
	`); err != nil {
		return fmt.Errorf("products.last_changed_at 과거 변동 이력 백필 실패: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("last_changed_at 마이그레이션 커밋 실패: %w", err)
	}

	return nil
}

// migrateProductPreferences 기존 DB의 products 테이블에 target_price, tags, is_pinned 컬럼이 없으면 추가합니다.
func migrateProductPreferences(ctx context.Context, db *sql.DB) error {
	columns := []struct {
		name string
		ddl  string
	}{
		{name: "target_price", ddl: "ALTER TABLE products ADD COLUMN target_price INTEGER NOT NULL DEFAULT 0"},
		{name: "tags", ddl: "ALTER TABLE products ADD COLUMN tags TEXT NOT NULL DEFAULT ''"},
		{name: "is_pinned", ddl: "ALTER TABLE products ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0"},
	}

	for _, col := range columns {
		exists, err := hasTableColumn(ctx, db, "products", col.name)
		if err != nil {
			return fmt.Errorf("products.%s 컬럼 확인 실패: %w", col.name, err)
		}
		if exists {
			continue
		}
		if _, err := db.ExecContext(ctx, col.ddl); err != nil {
			return fmt.Errorf("products.%s 컬럼 추가 실패: %w", col.name, err)
		}
	}

	return nil
}

func hasTableColumn(ctx context.Context, db *sql.DB, tableName, columnName string) (bool, error) {
	rows, err := db.QueryContext(ctx, fmt.Sprintf("PRAGMA table_info(%s)", tableName))
	if err != nil {
		return false, err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			cid       int
			name      string
			colType   string
			notNull   int
			dfltValue sql.NullString
			pk        int
		)
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dfltValue, &pk); err != nil {
			return false, err
		}
		if name == columnName {
			return true, nil
		}
	}

	return false, rows.Err()
}
