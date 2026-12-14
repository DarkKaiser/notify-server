# Task 상세 문서

NotifyServer가 지원하는 Task들에 대한 상세 설정 가이드입니다.

## 목차

- [Task 목록](#task-목록)
- [KURLY - 마켓컬리](#kurly---마켓컬리)
- [LOTTO - 로또 번호 예측](#lotto---로또-번호-예측)
- [NAVER - 네이버 공연정보](#naver---네이버-공연정보)
- [NS - 네이버쇼핑](#ns---네이버쇼핑)
- [공통 설정](#공통-설정)
- [전체 설정 예시](#전체-설정-예시)

## Task 목록

| Task ID | 설명 | 주요 기능 | 웹사이트 |
| ------- | ---- | --------- | -------- |
| KURLY | 마켓컬리 | 상품 가격 변동 추적 및 웹 대시보드 | https://www.kurly.com/ |
| LOTTO | 로또 번호 예측 | 외부 Java 프로그램 실행 | - |
| NAVER | 네이버 공연정보 | 공연 정보 검색 및 알림 | https://search.naver.com/ |
| NS | 네이버쇼핑 | 상품 최저가 모니터링 | https://shopping.naver.com/ |

---

## KURLY - 마켓컬리

**웹사이트**: https://www.kurly.com/

### 설명

마켓컬리 상품의 가격 변동을 모니터링합니다.

### Commands

#### WatchProductPrice

지정한 상품의 가격을 확인하고 변동 시 알림을 전송합니다.

**설정 예시**

```json
{
  "id": "KURLY",
  "title": "마켓컬리",
  "commands": [
    {
      "id": "WatchProductPrice",
      "title": "상품 가격 변동 확인",
      "scheduler": {
        "runnable": true,
        "time_spec": "0 0,15,30,45 9-23 * * *"
      },
      "notifier": {
        "usable": true
      },
      "default_notifier_id": "my-telegram",
      "data": {
        "watch_list_file": "/usr/local/app/kurly_products.csv"
      }
    }
  ]
}
```

**설정 옵션**

| 옵션                  | 설명                                                       | 필수 | 예시                                |
| --------------------- | ---------------------------------------------------------- | ---- | ----------------------------------- |
| `scheduler.time_spec` | 가격 확인 주기                                             | 예   | `0 0,15,30,45 9-23 * * *`           |
| `watch_list_file`     | 초기 감시 상품 목록 CSV 파일 경로 (최초 1회 SQLite 이관용) | 예   | `/usr/local/app/kurly_products.csv` |

**감시 상품 파일 형식 (CSV)**

```csv
상품코드,상품명,감시여부
1234567,유기농 우유,1
2345678,신선한 계란,1
3456789,프리미엄 쌀,0
```

**필드 설명**

- `상품코드`: 마켓컬리 상품 URL의 상품 번호 (예: `https://www.kurly.com/goods/1234567`)
- `상품명`: 상품 이름 (참고용)
- `감시여부`: `1` (활성), `0` (비활성)

**감시 목록 관리 (SQLite 이관 및 웹 대시보드)**

- 서버 기동 또는 첫 수집 시 `watch_list_file`에 지정된 CSV 파일의 감시 목록을 `data/kurly_price_history.db`(`watch_list` 테이블)로 **최초 1회 자동 가져오기**합니다. (`watch_list_meta` 플래그로 멱등성을 보장하여, 서버가 재시작되어도 CSV를 다시 읽지 않으며 대시보드에서 삭제한 상품이 부활하지 않습니다. 다만 `watch_list_file` 설정 키는 `.csv` 확장자 검증을 위해 설정 파일에 유지해야 하며, 초기 이관 완료 후에는 실제 CSV 파일이 없어도 정상 동작합니다.)
- 초기 이관 이후에는 웹 대시보드(`/dashboard/kurly`)에서 다음 작업을 직접 수행할 수 있습니다:
  - **새 상품 단건·일괄 등록**: 마켓컬리 상품 URL 또는 숫자 코드 입력 → 서버가 즉시 상품명·대표 이미지·현재가를 검증 후 등록 (일괄 등록 탭에서 여러 건 붙여넣기 및 CSV/TXT 파일 불러오기·드래그 앤 드롭 지원)
  - **감시 중지 / 재개 및 제거**: 크롤링 및 알림 대상에서 일시 제외(`감시 중지`)하거나 복원(`감시 재개`, 실행 취소 토스트 지원), 감시 대상 제거(기본: 과거 가격 이력 보관 / 체크박스 선택 시 과거 이력까지 완전 삭제)
  - **단건·일괄 실시간 갱신**: 다음 스케줄을 기다리지 않고 단건 또는 다중 선택(최대 20건) 상품의 현재 가격·판매 상태를 즉시 스크래핑해 DB 이력에 반영
  - **즉시 수집 실행 및 상태 모니터링**: 백그라운드 전체 수집 즉시 실행(가격 변동 시에만 알림 발송) 및 상단 상태 팝오버를 통한 진행 상태·실패 상품 목록 확인·개별/전체 재확인
  - **목표 구매가·태그·비교 및 보기 전환**: 상품별 목표 구매가(차트 기준선)와 커스텀 태그·즐겨찾기 설정, 다중 선택 일괄 처리(중지·재개·제거·태그·목표가·CSV), 다중 상품(`2~4개`) 가격 추이 비교, `상세`/`표`/`피드` 3종 보기, CSV/PNG/설정 JSON 백업·복원 지원
  - **필터 및 정렬**: 상태 필터(`감시 중`, `할인 중`, `역대 최저가`, `판매 종료`, `감시 종료`, `전체`), 세부 필터(`즐겨찾기`, `목표가 도달`, `24시간 변동`, `가격 하락/상승`, `태그`)와 정렬 기준(`할인율 높은순`, `가격 하락폭 큰순`, `최저가 근접순`, `최근 변동순`, `가격 낮은순`, `가격 높은순`, `이름순`) 지원

**가격 변동 이력 저장 정책 (`data/kurly_price_history.db`)**

- **최초 기록 (`initial`)**: 신규 상품 최초 수집 또는 대시보드 신규 등록 시 기록
- **변동 기록 (`change`)**: 정가·할인가·실구매가·할인율·판매 상태(`is_unavailable`) 중 하나라도 변동될 때마다 기록
- **일별 기준점 (`heartbeat`)**: 변동이 없더라도 KST 기준 날짜가 바뀌면 하루 1회 기준점 기록 (계단형 차트 연속성 유지)
- **최근 변동 시각 (`last_changed_at`) 및 DB 자동 마이그레이션**: `products.last_changed_at`은 실제 변동(`change`) 발생 시에만 갱신되어 일별 기준점(`heartbeat`)이나 신규 등록(`initial`)에 덮어씌워지지 않으며, 대시보드의 `'최근 변동순'` 정렬과 상품 카드·상세 헤더의 `최근 변동` 일시 표시 기준으로 사용됩니다. 기존 DB는 서버 기동 시 `last_changed_at` 백필 및 `target_price`·`tags` 컬럼 추가가 자동으로 수행됩니다.
- **대표 이미지 수집**: `<meta property="og:image">` → `__NEXT_DATA__` → DOM `img` 3단계 폴백으로 상품 썸네일 URL 자동 저장

**알림 내용 및 동작**

- 상품명, 현재 가격, 이전 가격(변동 시), 가격 변동률 및 역대 최저가 달성 여부
- 신규 상품 등장·재입고(`판매 종료 → 판매 중`) 감지 시 알림 발송
- 일시적 네트워크 오류로 인한 오탐을 막기 위해 연속 3회 수집 실패 시 판매 종료(`is_unavailable`) 상태로 전이하며, 중복 등록 상품 알림은 최초 1회만 발송

---

## LOTTO - 로또 번호 예측

### 설명

외부 Java 프로그램을 실행하여 로또 번호를 예측합니다.

### Commands

#### Prediction

로또 당첨 번호를 예측합니다.

**설정 예시**

```json
{
  "id": "LOTTO",
  "title": "로또",
  "commands": [
    {
      "id": "Prediction",
      "title": "로또 당첨번호 예측",
      "scheduler": {
        "runnable": true,
        "time_spec": "0 0 8 * * 0"
      },
      "notifier": {
        "usable": true
      },
      "default_notifier_id": "my-telegram"
    }
  ],
  "data": {
    "app_path": "/usr/local/app/lotto/"
  }
}
```

**설정 옵션**

| 옵션       | 설명                                                                     | 필수 |
| ---------- | ------------------------------------------------------------------------ | ---- |
| `app_path` | 로또 예측 Java 애플리케이션(`lottoprediction-1.0.0.jar`) 디렉터리 경로   | 예   |

> **전제 조건**: 실행 환경에 `java` 명령이 설치되어 있어야 하며, `app_path` 내부에 `lottoprediction-1.0.0.jar` 파일이 존재해야 합니다. 기본 Docker 프로덕션 이미지(`alpine:3.20`)에는 `java`가 포함되어 있지 않으므로, `LOTTO` Task를 사용하려면 JRE가 설치된 로컬/호스트 환경에서 실행하거나 `Dockerfile`에 OpenJDK JRE(예: `openjdk17-jre-headless`)를 추가해야 합니다.

**알림 내용**

- 예측된 당첨번호 5개

---

## NAVER - 네이버 공연정보

**웹사이트**: https://search.naver.com/

### 설명

네이버에서 특정 키워드의 공연 정보를 검색하고 신규 공연을 알립니다.

### Commands

#### WatchNewPerformances

신규 공연 정보를 확인합니다.

**설정 예시**

```json
{
  "id": "NAVER",
  "title": "네이버",
  "commands": [
    {
      "id": "WatchNewPerformances",
      "title": "신규 공연정보 확인",
      "scheduler": {
        "runnable": true,
        "time_spec": "0 1 9 * * *"
      },
      "notifier": {
        "usable": true
      },
      "default_notifier_id": "my-telegram",
      "data": {
        "query": "뮤지컬",
        "filters": {
          "title": {
            "included_keywords": "오페라의 유령,레미제라블",
            "excluded_keywords": "어린이,키즈"
          },
          "place": {
            "included_keywords": "서울,경기",
            "excluded_keywords": ""
          }
        },
        "max_pages": 50,
        "page_fetch_delay_ms": 100
      }
    }
  ]
}
```

**설정 옵션**

| 옵션                              | 설명                                                          | 필수   |
| --------------------------------- | ------------------------------------------------------------- | ------ |
| `query`                           | 검색 키워드                                                   | 예     |
| `filters.title.included_keywords` | 제목에 포함되어야 할 키워드 (쉼표 AND, 파이프 `\|` 그룹 OR)   | 아니오 |
| `filters.title.excluded_keywords` | 제목에서 제외할 키워드 (쉼표 OR — 하나라도 포함 시 제외)      | 아니오 |
| `filters.place.included_keywords` | 장소에 포함되어야 할 키워드 (쉼표 AND, 파이프 `\|` 그룹 OR)   | 아니오 |
| `filters.place.excluded_keywords` | 장소에서 제외할 키워드 (쉼표 OR — 하나라도 포함 시 제외)      | 아니오 |
| `max_pages`                       | 최대 수집 페이지 수 (기본값: 50)                              | 아니오 |
| `page_fetch_delay_ms`             | 페이지 수집 간 대기 시간 밀리초 (기본값: 100)                 | 아니오 |

**알림 내용**

- 공연명 (네이버 통합검색 링크 포함)
- 공연 장소

---

## NS - 네이버쇼핑

**웹사이트**: https://shopping.naver.com/

### 설명

네이버쇼핑 API를 사용하여 상품 가격을 모니터링합니다.

### Commands

#### WatchPrice\_{상품명}

특정 상품의 최저가를 확인합니다.

**설정 예시**

```json
{
  "id": "NS",
  "title": "네이버쇼핑",
  "commands": [
    {
      "id": "WatchPrice_노트북",
      "title": "노트북 최저가 확인",
      "scheduler": {
        "runnable": true,
        "time_spec": "0 5 * * * *"
      },
      "notifier": {
        "usable": true
      },
      "default_notifier_id": "my-telegram",
      "data": {
        "query": "LG 그램 17",
        "filters": {
          "included_keywords": "2024,신형",
          "excluded_keywords": "중고,리퍼",
          "price_less_than": 2000000
        },
        "page_fetch_delay_ms": 100
      }
    }
  ],
  "data": {
    "client_id": "YOUR_NAVER_CLIENT_ID",
    "client_secret": "YOUR_NAVER_CLIENT_SECRET"
  }
}
```

**Task 레벨 설정**

| 옵션            | 설명                                          | 필수 |
| --------------- | --------------------------------------------- | ---- |
| `client_id`     | 네이버 개발자 센터에서 발급받은 Client ID     | 예   |
| `client_secret` | 네이버 개발자 센터에서 발급받은 Client Secret | 예   |

**Command 레벨 설정**

| 옵션                        | 설명                                                          | 필수                  |
| --------------------------- | ------------------------------------------------------------- | --------------------- |
| `query`                     | 검색 키워드                                                   | 예                    |
| `filters.included_keywords` | 포함되어야 할 키워드 (쉼표 AND, 파이프 `\|` 그룹 OR)          | 아니오                |
| `filters.excluded_keywords` | 제외할 키워드 (쉼표 OR — 하나라도 포함 시 제외)               | 아니오                |
| `filters.price_less_than`   | 최대 가격 (원, 미만 조건)                                     | 예 (0보다 큰 양수)    |
| `page_fetch_delay_ms`       | 페이지 수집 간 대기 시간 밀리초 (기본값: 100)                 | 아니오                |

> **키워드 필터 매칭 규칙 (`NAVER` / `NS` 공통)**:
> - 모든 키워드 비교는 대소문자를 구분하지 않습니다.
> - `included_keywords`는 쉼표(`,`)로 구분된 모든 조건을 만족해야 하며(**AND**), 항목 내부에 파이프(`|`)를 쓰면 그중 하나만 만족해도 통과합니다(**그룹 내 OR**). 예: `"트루락, 90포|3개월|3박스"` → `"트루락"` 포함 **AND** (`"90포"` OR `"3개월"` OR `"3박스"` 중 하나 포함).
> - `excluded_keywords`는 쉼표(`,`)로 구분된 키워드 중 하나라도 포함되면 제외됩니다(**OR**).

**알림 내용**

- 상품명
- 최저가
- 판매처
- 상품 링크

---

## 공통 설정

### Cron 표현식

모든 Task는 `scheduler.time_spec` 필드에 Cron 표현식을 사용하여 실행 스케줄을 설정합니다.

> **중요**: 이 프로젝트는 robfig/cron v3를 사용하므로 **6필드 형식**(초 분 시 일 월 요일)을 사용합니다.

**형식**: `초 분 시 일 월 요일`

**자주 사용하는 패턴**

| Cron 표현식      | 설명                     | 사용 예시        |
| ---------------- | ------------------------ | ---------------- |
| `0 0 9 * * *`    | 매일 오전 9시            | 아침 알림        |
| `0 0 */2 * * *`  | 2시간마다                | 정기 모니터링    |
| `0 0 9,18 * * *` | 매일 오전 9시와 오후 6시 | 출퇴근 시간 알림 |
| `0 0 10 * * 6`   | 매주 토요일 오전 10시    | 주간 리포트      |
| `0 */30 * * * *` | 30분마다                 | 빈번한 체크      |

참고: [crontab.guru](https://crontab.guru/) *(5필드 기준이므로 맨 앞에 초(`0`) 필드를 붙여 6필드로 작성하세요)*

### Notifier 설정

각 Command는 `default_notifier_id`를 지정하여 알림을 전송할 채널을 선택합니다. 또한 `notifier.usable`을 통해 알림 사용 여부를 제어할 수 있습니다.

```json
{
  "notifier": {
    "default_notifier_id": "my-telegram",
    "telegrams": [
      {
        "id": "my-telegram",
        "bot_token": "YOUR_BOT_TOKEN",
        "chat_id": 123456789
      }
    ]
  }
}
```

**Telegram 봇 설정 방법**

1. [@BotFather](https://t.me/botfather)에서 새 봇 생성
2. 발급받은 `bot_token` 복사
3. [@userinfobot](https://t.me/userinfobot)에서 `chat_id` 확인
4. 설정 파일에 입력

> **주의**: `bot_token`과 `chat_id`는 민감한 정보입니다. Git에 커밋하지 마세요.

---

## 전체 설정 예시

```json
{
  "debug": false,
  "http_retry": {
    "max_retries": 3,
    "retry_delay": "2s"
  },
  "notifier": {
    "default_notifier_id": "my-telegram",
    "telegrams": [
      {
        "id": "my-telegram",
        "bot_token": "YOUR_TELEGRAM_BOT_TOKEN",
        "chat_id": 123456789
      }
    ]
  },
  "tasks": [
    {
      "id": "KURLY",
      "title": "마켓컬리 가격 모니터링",
      "commands": [
        {
          "id": "WatchProductPrice",
          "title": "상품 가격 변동 확인",
          "scheduler": {
            "runnable": true,
            "time_spec": "0 0 8,20 * * *"
          },
          "notifier": {
            "usable": true
          },
          "default_notifier_id": "my-telegram",
          "data": {
            "watch_list_file": "/usr/local/app/kurly_products.csv"
          }
        }
      ]
    },
    {
      "id": "NS",
      "title": "네이버쇼핑 가격 모니터링",
      "commands": [
        {
          "id": "WatchPrice_노트북",
          "title": "노트북 최저가 확인",
          "scheduler": {
            "runnable": true,
            "time_spec": "0 0 */6 * * *"
          },
          "notifier": {
            "usable": true
          },
          "default_notifier_id": "my-telegram",
          "data": {
            "query": "LG 그램 17",
            "filters": {
              "included_keywords": "2024,신형",
              "excluded_keywords": "중고,리퍼",
              "price_less_than": 2000000
            },
            "page_fetch_delay_ms": 100
          }
        }
      ],
      "data": {
        "client_id": "YOUR_NAVER_CLIENT_ID",
        "client_secret": "YOUR_NAVER_CLIENT_SECRET"
      }
    }
  ],
  "notify_api": {
    "ws": {
      "tls_server": true,
      "tls_cert_file": "/etc/letsencrypt/live/yourdomain.com/fullchain.pem",
      "tls_key_file": "/etc/letsencrypt/live/yourdomain.com/privkey.pem",
      "listen_port": 2443
    },
    "cors": {
      "allow_origins": [
        "https://www.yourdomain.com",
        "https://api.yourdomain.com"
      ]
    },
    "dashboard": {
      "username": "admin",
      "password": "$2a$10$YOUR_BCRYPT_HASH_OR_PASSWORD"
    },
    "applications": [
      {
        "id": "my-app",
        "title": "My Application",
        "app_key": "YOUR_APP_KEY",
        "default_notifier_id": "my-telegram"
      }
    ]
  }
}
```

---

## 빠른 시작

1. `notify-server.json` 파일 생성 및 작성
2. [@BotFather](https://t.me/botfather)에서 Telegram 봇 생성 및 토큰 발급
3. [@userinfobot](https://t.me/userinfobot)에서 Chat ID 확인
4. Docker 또는 로컬에서 서버 실행
5. 로그 확인하여 Task 실행 여부 확인

---

## 문제 해결

### Task가 실행되지 않는 경우

1. Cron 표현식 확인: [crontab.guru](https://crontab.guru/)에서 검증
2. 로그 확인: `grep "Task ID" /usr/local/docker/notify-server/logs/notify-server.log` (또는 로컬 실행 시 `logs/notify-server.log`, 민감 정보는 마스킹되어 출력됩니다)
3. 설정 파일 검증: JSON 형식이 올바른지 확인

### 알림이 전송되지 않는 경우

1. Telegram 봇 토큰 확인: [@BotFather](https://t.me/botfather)에서 재확인
2. Chat ID 확인: [@userinfobot](https://t.me/userinfobot)에서 재확인
3. 네트워크 연결 확인: Telegram API 접근 가능 여부 확인

### 웹 스크래핑 실패

1. 웹사이트 구조 변경: HTML 구조가 변경되었는지 확인
2. User-Agent 설정: 일부 사이트는 User-Agent 검증
3. Rate Limiting: 요청 간격 조정 필요

### 웹 대시보드 로그인·데이터 문제

1. **로그인 시 503 오류**: `notify-server.json`의 `notify_api.dashboard.username`/`password` 또는 환경변수(`NOTIFY_NOTIFY_API__DASHBOARD__USERNAME`, `NOTIFY_NOTIFY_API__DASHBOARD__PASSWORD`)가 설정되었는지 확인
2. **컨테이너 재시작 후 데이터 유실**: Docker 실행 시 `/usr/local/app` 볼륨이 호스트 경로에 정상 마운트되어 `data/kurly_price_history.db`가 보존되는지 확인
3. **기존 CSV 변경이 반영되지 않음**: 최초 1회 SQLite 이관 완료 후에는 `data/kurly_price_history.db`가 기준 원본이므로 웹 대시보드(`/dashboard/kurly`)에서 감시 대상을 직접 추가·수정·제거하세요
