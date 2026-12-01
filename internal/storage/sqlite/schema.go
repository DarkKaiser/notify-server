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

	return nil
}
