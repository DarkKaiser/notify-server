package sqlite

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	applog "github.com/darkkaiser/notify-server/pkg/log"
	_ "modernc.org/sqlite"
)

const (
	component = "storage.sqlite"

	// defaultDBPath 마켓컬리 가격 이력 SQLite DB의 기본 저장 경로입니다.
	defaultDBPath = "data/kurly_price_history.db"

	// initTimeout SQLite 연결·PRAGMA·스키마 초기화에 허용하는 최대 대기 시간입니다.
	// 저사양 ARM 서버나 컨테이너 I/O 경합 상황에서도 WAL 전환(fsync)이 안정적으로 완료되도록 여유 있게 설정합니다.
	initTimeout = 30 * time.Second
)

// kstLocation 일별 기준점(heartbeat) 날짜 경계 판별에 사용하는 한국 표준시(UTC+9)입니다.
// OS에 tzdata가 없는 환경에서도 안전하게 동작하도록 FixedZone을 사용합니다.
var kstLocation = time.FixedZone("KST", 9*60*60)

// Store Pure Go SQLite(modernc.org/sqlite) 기반의 가격 이력 저장소 구현체입니다.
type Store struct {
	db      *sql.DB
	dbPath  string
	writeMu sync.Mutex
}

// 컴파일 타임에 인터페이스 구현 여부를 검증합니다.
var _ contract.PriceHistoryStore = (*Store)(nil)

// NewStore 지정된 경로에 SQLite 가격 이력 저장소를 초기화합니다.
//
// dbPath가 빈 문자열이면 기본 경로("data/kurly_price_history.db")를 사용합니다.
// 테스트 시 ":memory:"를 전달하면 인메모리 DB로 동작합니다.
func NewStore(dbPath string) (*Store, error) {
	if strings.TrimSpace(dbPath) == "" {
		dbPath = defaultDBPath
	}

	isMemory := dbPath == ":memory:"
	resolvedPath := dbPath

	if !isMemory {
		absPath, err := filepath.Abs(dbPath)
		if err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 DB 절대 경로 변환 실패")
		}

		dir := filepath.Dir(absPath)
		if err := os.MkdirAll(dir, 0755); err != nil {
			return nil, apperrors.Wrap(err, apperrors.System, fmt.Sprintf("가격 이력 DB 디렉터리 생성 실패: %s", dir))
		}

		resolvedPath = absPath
	}

	dsn := buildDSN(resolvedPath, isMemory)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 SQLite DB 열기 실패")
	}

	// SQLite 단일 파일 DB에서 PRAGMA(foreign_keys, busy_timeout)가 모든 쿼리에 일관되게 유지되고
	// SQLITE_BUSY 경합이 발생하지 않도록 단일 커넥션으로 직렬화합니다.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	ctx, cancel := context.WithTimeout(context.Background(), initTimeout)
	defer cancel()

	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 SQLite DB 연결 확인 실패")
	}

	var pragmas []string
	if !isMemory {
		pragmas = []string{
			"PRAGMA busy_timeout=5000;",
			"PRAGMA journal_mode=WAL;",
			"PRAGMA synchronous=NORMAL;",
			"PRAGMA foreign_keys=ON;",
		}
	} else {
		pragmas = []string{
			"PRAGMA foreign_keys=ON;",
		}
	}

	for _, pragma := range pragmas {
		if _, err := db.ExecContext(ctx, pragma); err != nil {
			_ = db.Close()
			return nil, apperrors.Wrap(err, apperrors.System, fmt.Sprintf("가격 이력 SQLite PRAGMA 설정 실패 (%s)", pragma))
		}
	}

	if err := initSchema(ctx, db); err != nil {
		_ = db.Close()
		return nil, apperrors.Wrap(err, apperrors.System, "가격 이력 SQLite 스키마 초기화 실패")
	}

	applog.WithComponentAndFields(component, applog.Fields{
		"db_path": resolvedPath,
	}).Info("가격 이력 저장소 초기화 완료")

	return &Store{
		db:     db,
		dbPath: resolvedPath,
	}, nil
}

// Close SQLite DB 연결을 안전하게 종료합니다.
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}

	return s.db.Close()
}

func buildDSN(resolvedPath string, isMemory bool) string {
	if isMemory {
		return ":memory:"
	}

	return resolvedPath
}

func sameKSTDate(t1Unix, t2Unix int64) bool {
	if t1Unix <= 0 || t2Unix <= 0 {
		return false
	}

	d1 := time.Unix(t1Unix, 0).In(kstLocation)
	d2 := time.Unix(t2Unix, 0).In(kstLocation)

	return d1.Year() == d2.Year() && d1.Month() == d2.Month() && d1.Day() == d2.Day()
}
