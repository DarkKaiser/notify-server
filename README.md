# NotifyServer

<p align="center">
  <img src="https://img.shields.io/badge/Go-1.24+-00ADD8?style=flat&logo=Go&logoColor=white" />
  <img src="https://img.shields.io/badge/Docker-Enabled-2496ED?style=flat&logo=Docker&logoColor=white">
  <img src="https://img.shields.io/badge/GitHub%20Actions-CI%2FCD-2088FF?style=flat&logo=GitHub-Actions&logoColor=white">
  <img src="https://img.shields.io/badge/Alpine-3.20-0D597F?style=flat&logo=Alpine-Linux&logoColor=white">
  <a href="LICENSE">
    <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg" target="_blank" />
  </a>
</p>

웹 페이지 스크래핑을 통해 정보를 수집하고, 텔레그램 등의 메신저로 알림을 전송하는 서버입니다.

## 목차

- [주요 기능](#주요-기능)
- [아키텍처](#아키텍처)
- [기술 스택](#기술-스택)
- [시작하기](#시작하기)
- [설정 가이드](#설정-가이드)
- [API 문서](#api-문서)
- [개발 가이드](#개발-가이드)
- [CI/CD](#cicd)

## 주요 기능

### 알림 시스템 & 텔레그램 봇 제어

- **텔레그램 봇 연동**: Long Polling 기반 양방향 통신(알림 발송 + 원격 작업 실행·취소) 및 확장 가능한 Notifier 팩토리 구조
- **텔레그램 원격 명령어**: `notifier.usable: true`인 모든 Task Command가 `/{task}_{command}` 형식으로 자동 등록되며, `/help` 목록 조회 및 `/cancel_{instanceID}` 작업 취소 지원
- **외부 애플리케이션 연동**: App Key 기반 REST API 및 공식 Go 클라이언트 SDK(`pkg/notify`) 제공

### 스케줄링

- `robfig/cron` v3 기반 **6필드** Cron 표현식 작업 스케줄링
- 정기 자동 실행, 수동 실행(텔레그램 봇 / 웹 대시보드), 작업 인스턴스별 취소 지원

### 웹 스크래핑 & 외부 연동

- **쇼핑몰 가격 모니터링**: 마켓컬리(`KURLY`), 네이버쇼핑(`NS`)
- **공연 정보 수집**: 네이버 공연 검색(`NAVER`)
- **로또 번호 예측**: 외부 Java 프로그램 연동(`LOTTO`)

### 가격 추이 웹 대시보드

- **시계열 가격 변동 시각화**: Pure Go SQLite(`data/kurly_price_history.db`) 기반 곡선/계단형 가격 추이 그래프(`7d`~`all`), 드래그 확대, 판매 종료 음영, 다중 상품(`2~5개`) 비교(`원화 ₩` / `변동률 %`) 및 `상세`/`표`/`피드` 3종 보기 제공
- **실제 변동 시각 분리 추적**: 일별 기준점(`heartbeat`)과 실제 가격·상태 변동(`change`)을 분리 추적(`last_changed_at`)해 최근 변동순 정렬과 변동 일시를 정확하게 표시
- **감시 대상 관리 및 즉시 수집**: 웹 대시보드(`/dashboard/kurly`)에서 단건·일괄 상품 등록, 단건·일괄 실시간 가격 갱신, 감시 중지/재개/제거, 즐겨찾기(`is_pinned`) 설정, 백그라운드 즉시 수집 실행, 자동 갱신 주기(`수동`/`1분`/`5분`) 및 CSV/PNG/JSON 내보내기 지원
- **단일 바이너리 내장 & 세션 인증**: `go:embed` + Chart.js v4.4.8 로컬 번들로 별도 프론트엔드 서버 없이 동작하며, `bcrypt` 지원 로그인 및 7일 유효 HMAC-SHA256 `HttpOnly; SameSite=Strict` 세션 쿠키로 보호

자세한 대시보드 기능과 SQLite 저장 정책은 [DASHBOARD.md](docs/DASHBOARD.md)를 참조하세요.

### 모니터링

- 헬스체크 엔드포인트
- Swagger API 문서

## 아키텍처

```mermaid
graph TD
    User[User / External App] -->|HTTP Request / pkg/notify| API[Notify API]
    Browser[Web Browser] -->|"/dashboard/kurly & Session Cookie"| API
    Scheduler[Task Scheduler] -->|Trigger| TaskService

    subgraph Notify Server
        API -->|Send Notification| NotificationService
        API -->|Read/Manage| SQLite["SQLite (data/kurly_price_history.db)"]
        API -->|Run Now| TaskService
        TaskService -->|Execute| Tasks["Tasks (Scraping, etc.)"]
        Tasks -->|Price History & WatchList| SQLite
        Tasks -->|Result| NotificationService
        NotificationService -->|Submit / Cancel| TaskService
        NotificationService -->|Push / Long Polling| Telegram[Telegram Bot]
    end

    Telegram -->|Alert Message| UserDevice[User Device]
    UserDevice -->|"/help, /task_cmd, /cancel_id"| Telegram
```

## 기술 스택

| 카테고리      | 기술                                    | 버전        |
| ------------- | --------------------------------------- | ----------- |
| 언어          | Go                                      | 1.24+       |
| 웹 프레임워크 | Echo                                    | v4.15+      |
| 설정 관리     | koanf (`JSON` + `NOTIFY_` 환경변수)     | v2.3+       |
| 데이터베이스  | SQLite (`modernc.org/sqlite`, CGO 0)    | v1.37+      |
| 대시보드 UI   | `go:embed` + Chart.js (로컬 번들)       | v4.4.8      |
| 스크래핑      | goquery / `gjson`                       | v1.11+      |
| 메신저 연동   | `go-telegram-bot-api`                   | v5.5+       |
| 스케줄러      | Cron (`robfig/cron`)                    | v3          |
| 로깅          | Logrus + Lumberjack (로테이션)          | v1.9+       |
| 문서화        | Swagger (Swaggo)                        | v1.16+      |
| 컨테이너      | Docker                                  | Alpine 3.20 |
| CI/CD         | GitHub Actions (GHCR + SSH)             | Latest      |

## 시작하기

### 전제 조건

- Docker
- Go 1.24+ (로컬 개발 시)
- Telegram 봇 토큰 ([@BotFather](https://t.me/botfather)에서 발급)
- Telegram Chat ID ([@userinfobot](https://t.me/userinfobot)에서 확인)

### 저장소 클론 및 비밀 설정 준비

`secrets/` 디렉터리는 환경별 설정 파일(`notify-server.개발.json`, `notify-server.운영.json`), 운영용 `docker-compose.yml`, `NotifyAPI Application APP_KEY 생성방법.txt`를 관리하는 비공개 Git 서브모듈(`.gitmodules`)입니다.

```bash
# 서브모듈을 포함해 클론
git clone --recurse-submodules https://github.com/DarkKaiser/notify-server.git

# 이미 클론한 경우 서브모듈 초기화
git submodule update --init --recursive
```

> **서브모듈 접근 권한이 없는 새 환경**:
> - **Docker 실행**: [`notify-server.example.json`](notify-server.example.json)을 참고해 호스트 볼륨 경로(`/usr/local/docker/notify-server/notify-server.json`)에 운영 설정 파일을 직접 배치하세요. (`Dockerfile`은 설정 파일을 이미지에 복사하지 않으며, 기동 시 `docker-entrypoint.sh`가 볼륨 내 `notify-server.json` 존재 여부와 JSON 유효성을 검증합니다.)
> - **로컬 실행**: `secrets/notify-server.개발.json` 대신 [`notify-server.example.json`](notify-server.example.json)을 프로젝트 루트의 `notify-server.json`으로 복사해 수정해도 동일하게 로드됩니다.

### Docker로 실행

#### 1. 이미지 빌드 (로컬 빌드 시)

```bash
docker build -t ghcr.io/darkkaiser/notify-server:latest .
```

#### 2. 컨테이너 실행 (`docker compose` 권장)

호스트 `/usr/local/docker/notify-server/` 경로에 `notify-server.json`과 `secrets/docker-compose.yml`을 배치한 뒤 실행합니다.

```bash
cd /usr/local/docker/notify-server
docker compose pull
docker compose up -d --remove-orphans
```

또는 직접 `docker run`으로 실행할 수 있습니다.

```bash
docker stop notify-server || true
docker rm notify-server || true

docker run -d --name notify-server \
  --stop-timeout 75 \
  -e TZ=Asia/Seoul \
  -v /usr/local/docker/notify-server:/usr/local/app \
  -v /usr/local/docker/nginx-proxy-manager/letsencrypt:/etc/letsencrypt:ro \
  -p 2443:2443 \
  --restart="always" \
  ghcr.io/darkkaiser/notify-server:latest
```

> **참고**:
> - `/usr/local/app` 전체를 호스트 볼륨으로 마운트하므로, 바이너리·설정 파일(`notify-server.json`)·로그(`logs/`)·런타임 데이터(`data/kurly_price_history.db`, 스냅샷 JSON)가 컨테이너 재배포 시에도 영속 보존됩니다.
> - HTTP만 사용하는 로컬/테스트 환경에서는 `/etc/letsencrypt:ro` 마운트 옵션을 생략할 수 있습니다.

### 로컬에서 실행

#### 1. 의존성 설치

```bash
go mod download
```

#### 2. 코드 및 Swagger 문서 생성

```bash
make generate   # go generate ./... && swag init -g cmd/notify-server/main.go
```

#### 3. 서버 실행

```bash
go run ./cmd/notify-server
```

> **로컬 실행 참고**:
> - `secrets/notify-server.개발.json`이 존재하면 최우선 로드하며, 없을 경우 프로젝트 루트의 `notify-server.json`을 로드합니다.
> - 기본 개발 설정(`listen_port: 2443`, `tls_server: false`) 기준 로컬 대시보드 주소는 `http://localhost:2443/dashboard/kurly` (`/`·`/dashboard` 자동 리다이렉트)입니다.

## 설정 가이드

### 기본 설정

`notify-server.json` 파일을 통해 서버를 설정합니다.

> **참고**: 이 프로젝트는 robfig/cron v3를 사용하며, Cron 표현식은 **6필드 형식**(초 분 시 일 월 요일)을 따릅니다.

```json
{
  "debug": true,
  "http_retry": {
    "max_retries": 3,
    "retry_delay": "2s"
  },
  "notifier": {
    "default_notifier_id": "my-telegram",
    "telegrams": [
      {
        "id": "my-telegram",
        "bot_token": "YOUR_BOT_TOKEN",
        "chat_id": 123456789
      }
    ]
  },
  "tasks": [
    {
      "id": "my-task",
      "title": "My Task",
      "commands": [
        {
          "id": "my-command",
          "title": "My Command",
          "description": "My Command Description",
          "scheduler": {
            "runnable": true,
            "time_spec": "* * * * * *"
          },
          "notifier": {
            "usable": true
          },
          "default_notifier_id": "my-telegram"
        }
      ]
    }
  ],
  "notify_api": {
    "ws": {
      "tls_server": false,
      "tls_cert_file": "",
      "tls_key_file": "",
      "listen_port": 2443
    },
    "cors": {
      "allow_origins": ["*"]
    },
    "dashboard": {
      "username": "admin",
      "password": "$2a$10$your-bcrypt-hash-or-plain-password"
    },
    "applications": [
      {
        "id": "my-app",
        "title": "My Application",
        "description": "My Application Description",
        "default_notifier_id": "my-telegram",
        "app_key": "your-secret-key-here"
      }
    ]
  }
}
```

### 주요 설정 항목

| 항목                            | 설명                                                       | 필수                  |
| ------------------------------- | ---------------------------------------------------------- | --------------------- |
| `debug`                         | 디버그 모드 활성화                                         | 아니오                |
| `http_retry.max_retries`        | HTTP 요청 최대 재시도 횟수 (기본값: `3`)                   | 아니오                |
| `http_retry.retry_delay`        | 재시도 대기 시간 (기본값: `2s`)                            | 아니오                |
| `notifier.default_notifier_id`  | 기본 알림 채널 ID                                          | 예                    |
| `notifier.telegrams`            | Telegram 봇 설정                                           | 예                    |
| `tasks`                         | 실행할 작업 목록                                           | 아니오                |
| `notify_api.ws.listen_port`     | API 서버 포트 (기본값: `8080`)                             | 아니오                |
| `notify_api.ws.tls_server`      | HTTPS 사용 여부                                            | 아니오                |
| `notify_api.ws.tls_cert_file`   | TLS 인증서 파일 경로                                                              | HTTPS 사용 시 예      |
| `notify_api.ws.tls_key_file`    | TLS 키 파일 경로                                                                  | HTTPS 사용 시 예      |
| `notify_api.ws.trusted_proxies` | `X-Forwarded-For` 헤더를 신뢰할 리버스 프록시 IP/CIDR 목록 (미설정 시 직접 연결 IP만 신뢰) | 아니오                |
| `notify_api.ws.secure_cookie`   | 대시보드 세션 쿠키 `Secure` 속성 명시적 제어 (미설정 시 `tls_server` 값 따름)     | 아니오                |
| `notify_api.cors.allow_origins` | CORS 허용 도메인 목록 (`*` 단독 또는 명시적 Origin 목록)                          | 예                    |
| `notify_api.dashboard.username` | 웹 대시보드 로그인 아이디 (`password`와 쌍으로 설정)                              | 대시보드 사용 시      |
| `notify_api.dashboard.password` | 웹 대시보드 로그인 비밀번호 (평문 또는 `bcrypt` 해시 지원)                        | 대시보드 사용 시      |
| `notify_api.applications`       | 외부 알림 API 접근 허용 애플리케이션 목록                                         | 외부 알림 API 사용 시 |

> **대시보드 계정 보안, 키 생성 및 환경변수 오버라이드**:
> - `notify_api.dashboard.password`에는 `bcrypt` 해시(`$2a$`, `$2b$`, `$2y$`) 저장을 권장합니다. (예: `htpasswd -bnBC 10 "" "your-password" | tr -d ':\n'`)
> - `notify_api.applications[].app_key`는 충분한 엔트로피의 랜덤 문자열 사용을 권장합니다. (예: `openssl rand -base64 32`)
> - 모든 JSON 설정 키는 `NOTIFY_` 접두사와 이중 언더스코어(`__`) 계층 구분자를 사용한 환경변수로 덮어쓸 수 있습니다. (예: `NOTIFY_HTTP_RETRY__MAX_RETRIES`, `NOTIFY_NOTIFY_API__DASHBOARD__USERNAME`, `NOTIFY_NOTIFY_API__DASHBOARD__PASSWORD`)

자세한 Task 설정은 [TASKS.md](docs/TASKS.md)를 참조하세요.

### API 인증 플로우

NotifyServer는 용도에 따라 두 가지 인증 방식을 분리해 사용합니다.

- **외부 알림 전송 API (`/api/v1/notifications`)**: App Key 기반 인증 (`X-Application-Id` + `X-App-Key` 헤더 권장, 레거시 Body `application_id` 및 `app_key` 쿼리 파라미터 지원)
- **웹 대시보드 API (`/api/v1/price-history/*`, `/api/v1/watch-list/*`, `/api/v1/auth/me`)**: 아이디·비밀번호 로그인(`POST /api/v1/auth/login`)으로 발급되는 HMAC-SHA256 서명 `HttpOnly; SameSite=Strict` 세션 쿠키(`notify_dashboard_session`, 7일 유효) 인증

```mermaid
sequenceDiagram
    autonumber
    participant App as 외부 애플리케이션
    participant Browser as 웹 브라우저
    participant API as NotifyServer API
    participant Config as notify-server.json
    participant Notifier as 알림 서비스 (Telegram)

    rect rgb(240, 248, 255)
        Note over App,Notifier: 1. 외부 알림 발송 API (App Key 인증)
        App->>API: POST /api/v1/notifications<br/>(X-Application-Id, X-App-Key 헤더 + JSON 본문)
        API->>Config: notify_api.applications 조회 및 검증
        alt 미등록 앱 또는 App Key 불일치
            API-->>App: 401 Unauthorized
        else 인증 성공 및 application_id 일치
            API->>Notifier: 알림 메시지 비동기 큐 등록 및 발송
            API-->>App: 200 OK
        end
    end

    rect rgb(245, 250, 245)
        Note over Browser,Config: 2. 웹 대시보드 API (세션 쿠키 인증)
        Browser->>API: POST /api/v1/auth/login (username, password)
        API->>Config: notify_api.dashboard 검증 (평문 또는 bcrypt)
        alt 인증 실패
            API-->>Browser: 401 Unauthorized
        else 인증 성공
            API-->>Browser: 200 OK + Set-Cookie: notify_dashboard_session (HttpOnly, 7일)
            Browser->>API: GET /api/v1/price-history/* 또는 /api/v1/watch-list/* (Cookie)
            API-->>Browser: 200 OK (대시보드 데이터)
        end
    end
```

**외부 알림 API 인증 단계**:

1. **사전 준비**: `notify-server.json`의 `notify_api.applications`에 애플리케이션 등록
2. **API 호출**: `X-Application-Id`와 `X-App-Key` 헤더(권장)로 전달 (레거시 Body `application_id` 및 `app_key` 쿼리 파라미터 폴백 지원)
3. **인증 검증**:
   - `application_id` 확인 및 인증된 애플리케이션과의 일치 여부 검증 (`X-Application-Id` 헤더 사용 시 요청 본문 이중 파싱 생략)
   - `app_key` 해시 일치 여부 검증 (Constant-Time 비교)
4. **알림 게시**: 인증 성공 시 등록된 알림 채널(Telegram)로 메시지 전송

**설정 예시**:

```json
{
  "notify_api": {
    "applications": [
      {
        "id": "my-app",
        "title": "My Application",
        "app_key": "your-secret-key-here",
        "default_notifier_id": "my-telegram"
      }
    ]
  }
}
```

**API 호출 예시 (헤더 방식 권장)**:

```bash
curl -X POST "https://api.darkkaiser.com/api/v1/notifications" \
  -H "Content-Type: application/json" \
  -H "X-Application-Id: my-app" \
  -H "X-App-Key: your-secret-key-here" \
  -d '{
    "application_id": "my-app",
    "message": "테스트 메시지입니다.",
    "error_occurred": false
  }'
```

**API 호출 예시 (쿼리 파라미터 방식 - 레거시)**:

```bash
curl -X POST "https://api.darkkaiser.com/api/v1/notifications?app_key=your-secret-key-here" \
  -H "Content-Type: application/json" \
  -d '{
    "application_id": "my-app",
    "message": "테스트 메시지입니다.",
    "error_occurred": false
  }'
```

**Go 클라이언트 SDK (`pkg/notify`) 사용 예시**:

외부 Go 프로젝트에서는 `pkg/notify` 패키지를 임포트해 헤더 인증과 타임아웃 처리가 내장된 클라이언트를 바로 사용할 수 있습니다.

```go
package main

import (
	"context"
	"log"

	"github.com/darkkaiser/notify-server/pkg/notify"
)

func main() {
	client, err := notify.NewClient(&notify.Config{
		URL:           "https://api.darkkaiser.com/api/v1/notifications",
		AppKey:        "your-secret-key-here",
		ApplicationID: "my-app",
	})
	if err != nil {
		log.Fatal(err)
	}

	ctx := context.Background()
	_ = client.Notify(ctx, "배포가 완료되었습니다.")
	_ = client.NotifyError(ctx, "배치 작업 중 오류가 발생했습니다.")
}
```

## API 문서

서버 실행 후 웹 대시보드와 Swagger UI를 확인할 수 있습니다.

- **웹 대시보드 (마켓컬리)**: `https://api.darkkaiser.com/dashboard/kurly` (`/`·`/dashboard` 접근 시 자동 리다이렉트, 상세 가이드: [DASHBOARD.md](docs/DASHBOARD.md))
- **Task 및 텔레그램 명령어 가이드**: [TASKS.md](docs/TASKS.md)
- **Swagger UI**: `http://localhost:2443/swagger/index.html` (`debug: true` 모드에서만 활성화됩니다. 운영 환경(`debug: false`)에서는 API 스펙 노출 방지를 위해 등록되지 않습니다.)
- **Health Check**: `https://api.darkkaiser.com/health` (의존성 비정상 시 HTTP `503 Service Unavailable`)
- **Version Info**: `https://api.darkkaiser.com/version` (`go_version`은 `debug: true` 모드에서만 반환)

### 주요 엔드포인트

| 엔드포인트                                           | 메서드 | 설명                                                              | 인증 필요        |
| ---------------------------------------------------- | ------ | ----------------------------------------------------------------- | ---------------- |
| `/dashboard/kurly`                                   | GET    | 마켓컬리 가격 추이 웹 대시보드 UI (`/`·`/dashboard` 리다이렉트)   | 페이지 내 로그인 |
| `/health`                                            | GET    | 서버 상태 확인 (uptime, 의존성 상태, 비정상 시 `503`)             | 아니오           |
| `/version`                                           | GET    | 빌드 정보 확인 (버전, 빌드 날짜, 빌드 번호, `debug: true` 시 Go 버전) | 아니오           |
| `/api/v1/notifications`                              | POST   | 알림 메시지 게시 (권장)                                           | 예 (App Key)     |
| `/api/v1/notice/message`                             | POST   | 알림 메시지 전송 (레거시, 하위 호환성 유지)                       | 예 (App Key)     |
| `/api/v1/auth/login`                                 | POST   | 대시보드 로그인 (`HttpOnly` 서명 세션 쿠키 발급, 7일 유효, IP당 분당 10회 제한) | 아니오           |
| `/api/v1/auth/logout`                                | POST   | 대시보드 로그아웃 (세션 쿠키 만료 및 서버 측 인메모리 폐기 등록)  | 아니오           |
| `/api/v1/auth/me`                                    | GET    | 현재 로그인된 대시보드 세션 사용자 확인                           | 예 (세션 쿠키)   |
| `/api/v1/price-history/:task_id/products`            | GET    | 대시보드 요약 KPI 및 필터·검색·정렬된 상품 목록 조회              | 예 (세션 쿠키)   |
| `/api/v1/price-history/:task_id/products/:product_id` | GET   | 특정 상품의 상세 정보·기간 통계·시계열 가격 변동 이력 조회        | 예 (세션 쿠키)   |
| `/api/v1/watch-list/:task_id/lookup`                 | POST   | 마켓컬리 상품 URL/코드 즉시 검증 및 미리보기(상품명·가격·이미지)  | 예 (세션 쿠키)   |
| `/api/v1/watch-list/:task_id/products`               | POST   | 마켓컬리 상품 즉시 검증 후 감시 대상 등록 및 초기 이력 기록       | 예 (세션 쿠키)   |
| `/api/v1/watch-list/:task_id/products/:product_id/refresh` | POST | 특정 상품 실시간 가격 확인 및 DB 이력 즉시 반영                 | 예 (세션 쿠키)   |
| `/api/v1/watch-list/:task_id/products/:product_id`   | PATCH  | 특정 상품 감시 중지(`false`) / 감시 재개(`true`) 토글             | 예 (세션 쿠키)   |
| `/api/v1/watch-list/:task_id/products/:product_id/preferences` | PATCH | 상품별 즐겨찾기(`is_pinned`) 저장 | 예 (세션 쿠키) |
| `/api/v1/watch-list/:task_id/products/:product_id`   | DELETE | 감시 대상 제거 (`delete_history=true` 시 과거 이력 완전 삭제)     | 예 (세션 쿠키)   |
| `/api/v1/watch-list/:task_id/run`                    | POST   | 가격 수집 작업 즉시 백그라운드 실행                               | 예 (세션 쿠키)   |
| `/api/v1/watch-list/:task_id/status`                 | GET    | 가격 수집 작업 실행 여부 및 최근 완료 결과·실패 항목 조회         | 예 (세션 쿠키)   |

> **HTTP 보호 정책 및 공통 제한**:
> - **Rate Limit**: 전역 IP당 초당 20회·버스트 40회, 로그인(`POST /api/v1/auth/login`) IP당 분당 10회·버스트 10회 (초과 시 `429 Too Many Requests` 및 `Retry-After: 1` 반환)
> - **요청 본문 제한**: 최대 `128KB` (초과 시 `413 Request Entity Too Large`)
> - **서버 타임아웃**: Read `30s` / ReadHeader `10s` / Write `65s` / Idle `120s`

## 개발 가이드

### 프로젝트 구조

```
notify-server/
├── cmd/                       # 애플리케이션 진입점
│   └── notify-server/
│       └── main.go
├── docs/                      # 문서 (TASKS.md, DASHBOARD.md, Swagger 등)
├── internal/                  # 내부 패키지 (외부 노출 X)
│   ├── config/                # 환경설정 로드·검증·마스킹
│   ├── pkg/                   # 내부 공통 패키지
│   │   ├── errors/            # 타입 기반 애플리케이션 에러 처리
│   │   ├── mark/              # 마크다운·HTML 텍스트 유틸리티
│   │   ├── validator/         # 구조체 유효성 검증 및 한국어 메시지 번역
│   │   └── version/           # 빌드 메타데이터(Git 커밋, 빌드 일시 등)
│   ├── service/               # 핵심 서비스 계층
│   │   ├── api/               # Echo 기반 REST API 및 대시보드 서빙
│   │   │   ├── auth/          # 인증 (Authenticator, DashboardAuthenticator, SessionManager)
│   │   │   ├── handler/       # 전역 시스템 핸들러 (/health, /version)
│   │   │   ├── httputil/      # 커스텀 에러 핸들러 및 HTTP 에러 생성 헬퍼
│   │   │   ├── middleware/    # 인증(App Key/대시보드 세션), 로깅, RateLimit, CORS 등
│   │   │   ├── model/         # 공용 모델 (response: Success/Data/Error, domain, system)
│   │   │   └── v1/            # API v1 라우트(RegisterRoutes, RegisterDashboardRoutes) 및 핸들러
│   │   ├── contract/          # 서비스 간 공유 인터페이스 및 도메인 계약 모델
│   │   ├── notification/      # 알림 발송 워커 및 Notifier(Telegram)
│   │   ├── scheduler/         # Cron 기반 작업 스케줄러
│   │   └── task/              # 작업 실행기 (fetcher, idgen, provider, scraper, storage)
│   ├── storage/               # 영속성 저장소 계층
│   │   └── sqlite/            # 시계열 가격 이력 및 감시 목록 저장소 (Pure Go SQLite)
│   ├── testutil/              # 테스트 공통 유틸리티
│   └── web/                   # go:embed 내장 웹 대시보드 정적 자산 (HTML/CSS/JS/Chart.js)
├── pkg/                       # 재사용 가능한 범용 패키지
│   ├── concurrency/           # 동시성 유틸리티
│   ├── cronx/                 # 6필드 Cron 표현식 파서·검증기 (robfig/cron v3)
│   ├── log/                   # 구조화 로깅 유틸리티 (컴포넌트별 로그, 로테이션)
│   ├── maputil/               # 맵 유틸리티
│   ├── notify/                # 외부 Go 앱용 Notify API HTTP 클라이언트 SDK
│   ├── strutil/               # 문자열·키워드 매처 및 민감 정보 마스킹 유틸리티
│   └── validation/            # CORS Origin 및 파일/디렉터리 경로 검증
├── data/                      # 런타임 데이터 (스냅샷 JSON, kurly_price_history.db, Git 제외)
├── logs/                      # 로그 파일 저장소 (Git 제외)
├── secrets/                   # 비공개 Git 서브모듈 (개발/운영 JSON, docker-compose.yml, APP_KEY 메모)
├── Makefile                   # 코드 생성·린트·테스트·빌드 자동화 타겟
└── Dockerfile                 # 멀티스테이지 Docker 빌드 설정 (CGO_ENABLED=0)
```

### 로깅 시스템

`notify-server`는 구조화된 로깅과 민감 정보 마스킹을 지원합니다.

- **구조화된 로그**: 모든 로그는 `component` 필드를 포함하여 출처를 명확히 식별할 수 있습니다.
- **민감 정보 마스킹**: `bot_token`, `app_key`, 대시보드 `password` 등 민감한 정보는 로그 및 설정 출력 시 자동으로 마스킹(`***`) 처리됩니다.
- **로그 출력 및 로테이션 정책**:
  - **개발 모드 (`debug: true`)**: 콘솔(`stdout`) + `logs/notify-server.log` 동시 출력 (`TRACE` 레벨, 50MB / 최대 5개 / 1일 보관)
  - **운영 모드 (`debug: false`)**: 파일 전용 출력 (`INFO` 레벨, 콘솔 출력 비활성화) — `logs/notify-server.log` (전체), `logs/notify-server.critical.log` (오류 격리), `logs/notify-server.verbose.log` (상세), 각 10MB / 최대 20개 / 30일 보관
- **로그 레벨**:
  - `TRACE`: 개발 환경 기본 상세 추적
  - `DEBUG`: 개발 및 디버깅용 상세 정보
  - `INFO`: 주요 이벤트 및 정상 작동 확인
  - `WARN`: 잠재적 문제, 재시도, 클라이언트 에러
  - `ERROR`: 시스템 에러, 작업 실패
  - `FATAL`: 치명적 오류 (서버 종료)

### 에러 처리

`notify-server`는 `internal/pkg/errors` 패키지를 사용하여 일관된 타입 기반 에러 처리를 지원합니다.

- **에러 타입(`ErrorType`)**: `Unknown`, `Internal`, `System`, `Unauthorized`, `Forbidden`, `InvalidInput`, `Conflict`, `NotFound`, `ExecutionFailed`, `ParsingFailed`, `Timeout`, `Unavailable` 등 명확한 유형으로 에러를 분류합니다.
- **에러 생성 및 래핑**: `apperrors.New`, `apperrors.Wrap`으로 원인 에러와 컨텍스트 메시지를 누적합니다.
- **에러 판별**: `apperrors.Is`로 에러 타입을 안전하게 판별하고, `apperrors.RootCause`로 최상위 원인 에러를 추적합니다.

### 검증 시스템

설정 파일 및 API 입력값은 역할별 전용 패키지로 분리해 검증합니다.

- **`internal/pkg/validator`**: `go-playground/validator/v10` 기반 구조체 태그 검증 및 사용자 친화적 한국어 오류 메시지 변환
- **`pkg/cronx`**: `robfig/cron` v3 기반 **6필드**(초 분 시 일 월 요일) Cron 표현식 파싱 및 유효성 검증 (`cronx.Validate`)
- **`pkg/validation`**: CORS Origin 형식 검증(`cors.go`) 및 파일·디렉터리 경로 유효성 검증(`file.go`)

### 코드 품질 관리 및 자동화 (`Makefile`)

루트의 `Makefile`로 코드 생성, 린트, 테스트, 빌드를 일관되게 실행할 수 있습니다.

```bash
# 코드 생성 (stringer + Swagger)
make generate

# 린트 검사 실행
golangci-lint run ./...   # 또는 make lint

# 전체 검증 (코드 생성 + 린트 + 테스트)
make verify
```

### 테스트

```bash
# 전체 테스트 실행
go test -count=1 ./...

# 커버리지 포함 테스트
go test -count=1 ./... -coverprofile=coverage.out

# 커버리지 리포트 확인
go tool cover -html=coverage.out

# 벤치마크 테스트
go test ./... -bench=. -benchmem
```

### 테스트 구조

| 테스트 유형     | 설명                           | 파일 패턴                                |
| --------------- | ------------------------------ | ---------------------------------------- |
| 단위 테스트     | 각 모듈의 핵심 로직 검증       | `*_test.go`                              |
| 통합 테스트     | 컴포넌트 연동 및 E2E 시나리오  | `integration_test.go`, `*_integration_test.go` |
| 벤치마크 테스트 | 성능 측정 및 최적화            | `benchmark_test.go`, `*_benchmark_test.go` |

### 빌드

```bash
# 로컬 빌드
go build -o notify-server ./cmd/notify-server

# Docker 빌드 (테스트 포함)
docker build -t darkkaiser/notify-server .

# 특정 버전 태그로 빌드
docker build -t darkkaiser/notify-server:1.0.0 .
```

## CI/CD

GitHub Actions(`.github/workflows/deploy.yml`)를 통한 자동화된 빌드·푸시(GHCR) 및 라즈베리파이 SSH 배포 파이프라인이 구축되어 있습니다.

### 파이프라인 단계

| 단계               | 설명                    | 주요 작업                                                                 |
| ------------------ | ----------------------- | ------------------------------------------------------------------------- |
| 환경 검증          | 필수 Secret 확인        | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`                                  |
| 소스 체크아웃      | Git 소스 코드 체크아웃  | `master` 브랜치 (`fetch-depth: 0`, 서브모듈 불필요)                       |
| 테스트 & 품질 검사 | 코드 생성·테스트·커버리지 | `Dockerfile` `tester` 타겟 (`linux/arm64`), `coverage-out-{run_number}` 아티팩트 30일 보관 |
| 이미지 빌드 & 푸시 | ARM64 이미지 빌드·푸시  | `ghcr.io/darkkaiser/notify-server:latest`, `:{APP_VERSION}` 태그          |
| SSH 원격 배포      | 라즈베리파이 컨테이너 교체 | `SSH_HOST`/`SSH_PORT`/`SSH_USER`/`SSH_KEY` 접속 후 `docker compose pull && docker compose up -d --remove-orphans` |
| 헬스체크 & 정리    | 기동 검증 및 이미지 정리 | `/health` 최대 15회 확인, 실패 시 로그 출력, `docker image prune -f`     |
| 알림 전송          | 빌드/배포 결과 알림     | 실패(빌드/배포) 및 배포 성공 시 Telegram 메시지 전송                      |

### 빌드 메타데이터

빌드된 이미지에는 다음 인자가 바이너리(`internal/pkg/version`)와 OCI 레이블에 주입됩니다:

| 메타데이터        | 설명                        | 예시                   |
| ----------------- | --------------------------- | ---------------------- |
| `APP_VERSION`     | Git 태그 또는 커밋 기반 버전 | `v1.0.0`, `abc1234`    |
| `GIT_COMMIT_HASH` | Git 커밋 해시 (short)       | `abc1234`              |
| `GIT_TREE_STATE`  | Git 작업 트리 상태          | `clean` / `dirty`      |
| `BUILD_DATE`      | 빌드 시간 (UTC)             | `2025-12-01T14:00:00Z` |
| `BUILD_NUMBER`    | GitHub Actions 실행 번호    | `100`                  |

### 버전 관리

| 태그            | 설명                                    | 용도          |
| --------------- | --------------------------------------- | ------------- |
| `latest`        | 항상 최신 빌드                          | 프로덕션 배포 |
| `{APP_VERSION}` | `git describe --tags --always --dirty`  | 롤백, 디버깅  |

예시: `v1.0.0`, `abc1234`

### 롤백

`/usr/local/docker/notify-server/docker-compose.yml`의 이미지 태그를 이전 버전으로 변경한 뒤 재기동합니다.

```bash
cd /usr/local/docker/notify-server
# docker-compose.yml 내 image를 ghcr.io/darkkaiser/notify-server:<이전-버전-태그> 로 변경
docker compose pull
docker compose up -d --remove-orphans
```

### 로그 확인

운영 모드(`debug: false`)에서는 런타임 로그가 콘솔이 아닌 `logs/` 디렉터리 파일에만 기록되므로, 호스트 마운트 경로(`/usr/local/docker/notify-server/logs/`)의 로그 파일을 확인해야 합니다. (`docker logs`에는 컨테이너 시작 스크립트와 초기 배너만 출력됩니다.)

| 명령어                                                              | 설명                            |
| ------------------------------------------------------------------- | ------------------------------- |
| `tail -f /usr/local/docker/notify-server/logs/notify-server.log`    | 운영 런타임 실시간 로그         |
| `tail -n 100 /usr/local/docker/notify-server/logs/notify-server.critical.log` | 최근 중요 오류 로그(100줄) |
| `tail -f /usr/local/docker/notify-server/logs/notify-server.verbose.log` | 상세 추적 실시간 로그      |
| `docker logs notify-server`                                         | 컨테이너 부트스트랩/표준 출력   |
| `docker logs -f notify-server`                                      | 컨테이너 표준 출력 실시간 확인  |

## Contributing

Contributions, issues and feature requests are welcome.  
Feel free to check [issues page](https://github.com/DarkKaiser/notify-server/issues) if you want to contribute.

## Author

**DarkKaiser**

- Blog: [@DarkKaiser](https://www.darkkaiser.com)
- Github: [@DarkKaiser](https://github.com/DarkKaiser)
