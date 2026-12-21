# 마켓컬리 가격 추이 웹 대시보드 가이드

NotifyServer에 내장된 마켓컬리(`KURLY`) 상품 가격 추이 웹 대시보드의 구조, 인증, 데이터 저장 정책 및 사용법을 정리한 문서입니다.

## 목차

- [접속 및 아키텍처](#접속-및-아키텍처)
- [인증 및 세션 관리](#인증-및-세션-관리)
- [주요 기능](#주요-기능)
- [SQLite 저장소 및 이력 정책](#sqlite-저장소-및-이력-정책)
- [관련 REST API](#관련-rest-api)
- [문제 해결](#문제-해결)

---

## 접속 및 아키텍처

- **대시보드 경로**: `/dashboard/kurly` (`/` 또는 `/dashboard` 접근 시 자동 리다이렉트)
  - 로컬 개발 환경(기본 예시 설정 `listen_port: 2443`, `tls_server: false`): `http://localhost:2443/dashboard/kurly`
  - 운영 환경: `https://api.darkkaiser.com/dashboard/kurly`
- **단일 바이너리 내장**: `internal/web` 패키지가 `go:embed`로 정적 자산(HTML/CSS/JS 및 Chart.js v4.4.8 로컬 번들)을 바이너리에 포함하므로 별도의 프론트엔드 서버나 외부 CDN 없이 동작합니다.

---

## 인증 및 세션 관리

대시보드 데이터 API(`/api/v1/price-history/*`, `/api/v1/watch-list/*`, `/api/v1/auth/me`)는 세션 쿠키 인증으로 보호됩니다.

### 계정 설정 (`notify-server.json`)

```json
{
  "notify_api": {
    "dashboard": {
      "username": "admin",
      "password": "$2a$10$YOUR_BCRYPT_HASH_OR_PLAIN_PASSWORD"
    }
  }
}
```

- `username`과 `password`는 반드시 쌍으로 설정해야 합니다. (한쪽만 설정 시 서버 기동 검증 실패)
- `password`는 평문과 `bcrypt` 해시(`$2a$`, `$2b$`, `$2y$`)를 모두 지원합니다. 운영 환경에서는 `bcrypt` 해시 저장을 권장합니다.
  ```bash
  htpasswd -bnBC 10 "" "your-password" | tr -d ':\n'
  ```
- 환경변수로도 덮어쓸 수 있습니다: `NOTIFY_NOTIFY_API__DASHBOARD__USERNAME`, `NOTIFY_NOTIFY_API__DASHBOARD__PASSWORD`

### 세션 쿠키 동작

- 로그인(`POST /api/v1/auth/login`) 성공 시 HMAC-SHA256으로 서명된 쿠키(`notify_dashboard_session`)가 발급됩니다.
- 쿠키 속성: `HttpOnly`, `SameSite=Strict`, 유효기간 `7일` (기본적으로 `tls_server: true`일 때 `Secure`가 자동 활성화되며, `notify_api.ws.secure_cookie` 설정으로 명시적 제어 가능)
- 서명 키는 **서버 기동 시마다 `crypto/rand`로 새로 생성되는 32바이트 랜덤 키**를 사용하므로, **서버가 재시작되면 기존 세션 쿠키는 일괄 무효화**됩니다(재로그인 필요).
- 로그아웃(`POST /api/v1/auth/logout`) 시 브라우저 쿠키 만료와 함께 JTI 기반 서버 측 인메모리 폐기 목록(최대 10,000건)에 등록되어 탈취·복사된 토큰의 재사용을 차단합니다.
- 로그인 요청에는 브루트포스 방어를 위해 IP당 분당 10회(버스트 10)의 별도 Rate Limit이 적용됩니다.

---

## 주요 기능

### 1. 시계열 가격 변동 시각화 및 비교
- 기간별(`7d`, `30d`, `90d`, `180d`, `1y`, `all`) **곡선(기본) / 계단** 전환 가능한 가격 추이 그래프 제공
- 조회 시작 시점 직전 기준점(`baseline`)을 포함해 기간 시작부터 연속적인 선 유지
- 차트 드래그 구간 확대, 판매 종료(`is_unavailable`) 구간 음영 표시
- **다중 상품 가격 추이 비교**: 선택한 `2~5개` 상품의 가격 추이를 비교 모달에서 `원화 (₩)` / `변동률 (%)` 축으로 동시 비교

### 2. 3종 보기 · 24시간 브리핑 · 필터/정렬
- **3종 보기 전환**: 좌측 목록+우측 상세(`상세`), 전체 컬럼 정렬·고정 열(`표`), 날짜별 변동 타임라인(`피드`)
- **24시간 브리핑 칩**: 최근 24시간 내 가격 변동 상품 요약
- **상태 필터**: `watched`(감시 중, 기본), `on_sale`(할인 중), `lowest`(역대 최저가), `unavailable`(판매 종료), `unwatched`(감시 종료), `all`(전체)
- **정렬 기준**: `discount_rate`(할인율 높은순, 기본), `updated_at`(최근 가격·상태 변동순), `price_drop`(가격 하락폭 큰순), `lowest_gap`(최저가 근접순), `price_asc`(가격 낮은순), `price_desc`(가격 높은순), `name`(이름순)

### 3. 감시 대상 관리 및 즉시 수집
- **단건·일괄 상품 등록**: 마켓컬리 상품 URL 또는 숫자 상품 코드 입력 시 즉시 스크래핑으로 상품명·대표 이미지·현재가를 검증 후 등록 (일괄 등록 시 여러 건 붙여넣기 및 CSV/TXT 파일 불러오기 지원)
- **감시 중지 / 재개**: 수집·알림 대상에서 일시 제외하거나 복원(실행 취소 지원)
- **감시 대상 제거**: 기본은 과거 가격 이력을 보존(`delete_history=false`)하며, 옵션 선택 시 과거 이력까지 완전 삭제(`delete_history=true`)
- **단건·일괄 실시간 갱신**: 스케줄을 기다리지 않고 단건 또는 다중 선택 상품의 현재 가격·판매 상태를 즉시 스크래핑해 DB에 반영
- **즉시 전체 수집 및 상태 모니터링**: 백그라운드 전체 수집 실행(가격 변동 시에만 텔레그램 알림 발송) 및 진행 상태·실패 항목 확인

### 4. 개인화 설정 · 자동 갱신 · 내보내기 · 백업
- 상품별 즐겨찾기(`is_pinned`)를 DB에 영속 저장
- 헤더 자동 갱신 주기(`수동` / `1분마다` / `5분마다`) 설정
- 다크/라이트 테마, 키보드 단축키 지원
- 상품 목록·변동 이력 CSV 내보내기, 차트 PNG 저장, 화면/개인화 설정 JSON 백업·복원

---

## SQLite 저장소 및 이력 정책

Pure Go SQLite(`modernc.org/sqlite`, `CGO_ENABLED=0`)를 사용하며 기본 경로는 `data/kurly_price_history.db`입니다. (`WAL` 모드, `busy_timeout=5000`, `foreign_keys=ON`, 단일 커넥션 직렬화)

### 테이블 구성

| 테이블 | 역할 |
| ------ | ---- |
| `products` | 상품별 최신 가격, 역대 최저/최고가, 즐겨찾기(`is_pinned`), 실제 변동 시각(`last_changed_at`) 등 요약 정보 |
| `price_history` | 시계열 가격 변동 이력 포인트 (`initial`, `change`, `heartbeat`) |
| `watch_list` | SQLite 기준 감시 대상 목록 (`enabled` 포함) |
| `watch_list_meta` | 초기 CSV 자동 이관 완료 여부(`imported_from_csv`) 멱등성 플래그 |

### 이력 기록 정책 (`record_reason`)

| 사유 | 설명 |
| ---- | ---- |
| `initial` | 신규 상품 최초 수집 또는 대시보드 신규 등록 시 기준 이력 기록 |
| `change` | 정가·할인가·실구매가·할인율·판매 상태(`is_unavailable`) 중 하나라도 변동될 때마다 기록 |
| `heartbeat` | 변동이 없더라도 KST(UTC+9) 기준 날짜가 바뀌면 하루 1회 기준점 기록 (차트 연속성 유지) |

- **`last_changed_at` 분리 추적**: `products.last_changed_at`은 실제 변동(`change`) 시에만 갱신되어 일별 기준점(`heartbeat`)이나 최초 등록(`initial`)에 덮어씌워지지 않습니다. 기존 DB는 서버 기동 시 `last_changed_at` 백필 및 `is_pinned` 컬럼 추가(및 구 `tags` 컬럼 정리) 마이그레이션이 자동 수행됩니다.
- **CSV 초기 1회 자동 이관**: 서버 기동 시 `watch_list_file` CSV의 감시 목록을 `watch_list` 테이블로 최초 1회 이관합니다. 완료 이후에는 SQLite가 기준 원본이 되며, 재시작 시 CSV를 다시 읽어 삭제한 상품이 복원되는 일을 방지합니다.

---

## 관련 REST API

전체 요청/응답 스키마는 Swagger UI(`/swagger/index.html`, `debug: true` 모드 전용)에서 확인할 수 있습니다.

| 구분 | 메서드 | 엔드포인트 | 설명 |
| ---- | ------ | ---------- | ---- |
| 인증 | POST | `/api/v1/auth/login` | 대시보드 로그인 및 세션 쿠키 발급 |
| 인증 | POST | `/api/v1/auth/logout` | 세션 쿠키 만료 |
| 인증 | GET | `/api/v1/auth/me` | 현재 로그인된 사용자 확인 |
| 이력 조회 | GET | `/api/v1/price-history/:task_id/products` | 요약 KPI 및 필터·정렬된 상품 목록 조회 |
| 이력 조회 | GET | `/api/v1/price-history/:task_id/products/:product_id` | 상품 상세·기간 통계·시계열 이력 조회 |
| 감시 관리 | POST | `/api/v1/watch-list/:task_id/lookup` | 상품 URL/코드 즉시 검증 및 미리보기 |
| 감시 관리 | POST | `/api/v1/watch-list/:task_id/products` | 새 감시 상품 등록 및 초기 이력 기록 |
| 감시 관리 | POST | `/api/v1/watch-list/:task_id/products/:product_id/refresh` | 단건 실시간 가격 확인 및 DB 즉시 반영 |
| 감시 관리 | PATCH | `/api/v1/watch-list/:task_id/products/:product_id` | 감시 중지(`false`) / 재개(`true`) 토글 |
| 감시 관리 | PATCH | `/api/v1/watch-list/:task_id/products/:product_id/preferences` | 즐겨찾기(`is_pinned`) 저장 |
| 감시 관리 | DELETE | `/api/v1/watch-list/:task_id/products/:product_id` | 감시 대상 제거 (`delete_history=true` 시 이력 삭제) |
| 수집 제어 | POST | `/api/v1/watch-list/:task_id/run` | 백그라운드 전체 수집 즉시 실행 |
| 수집 제어 | GET | `/api/v1/watch-list/:task_id/status` | 수집 실행 여부 및 최근 완료 결과·실패 항목 조회 |

---

## 문제 해결

1. **로그인 시 `503 Service Unavailable`**: `notify-server.json`의 `notify_api.dashboard.username`/`password` 또는 대응 환경변수가 설정되어 있는지 확인하세요.
2. **컨테이너 재배포 후 이력·감시 목록 유실**: Docker 실행 시 `/usr/local/app` 볼륨이 호스트 경로에 정상 마운트되어 `data/kurly_price_history.db`가 보존되는지 확인하세요.
3. **CSV 파일을 수정했는데 반영되지 않음**: 최초 1회 SQLite 자동 이관 이후에는 `data/kurly_price_history.db`가 기준 원본입니다. 웹 대시보드(`/dashboard/kurly`)에서 직접 상품을 등록·수정·제거하세요.
