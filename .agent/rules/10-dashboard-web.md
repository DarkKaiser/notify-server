---
trigger: glob
globs: "internal/web/static/**"
---

# 내장 웹 대시보드 프론트엔드 규칙

## 아키텍처 및 자산 제약 (`go:embed`)
- `internal/web/static/`은 별도 Node/Vite 빌드 파이프라인 없이 `internal/web/embed.go`의 `//go:embed static/*`로 Go 단일 바이너리에 직접 내장됩니다.
- `package.json`, 번들러, 프레임워크 또는 외부 CDN 스크립트·폰트 링크를 임의로 도입하지 않습니다.
- 차트 라이브러리는 로컬 번들(`js/vendor/chart.umd.min.js`, Chart.js v4.4.8)을 그대로 사용합니다.
- 정적 파일은 `/dashboard/*` 경로로 서빙되며, `js/vendor/`만 `max-age=86400` 캐시가 적용되고 나머지(`index.html`, `css/dashboard.css`, `js/app.js`)는 `no-cache`로 서빙됩니다. 새 파일 경로를 추가할 때는 `/dashboard/...` 기준 상대 경로와 `internal/web/embed_test.go` 검증을 함께 확인합니다.

## 바닐라 JS (`js/app.js`) 및 UI 구현 관례
- `js/app.js`는 최상위 IIFE(`(() => { 'use strict'; ... })()`)와 단일 중앙 `state` 객체로 동작하며 전역 스코프 오염을 피합니다.
- 비동기 목록·상세·수집 조회 요청은 중복 응답 경합을 막기 위해 기존 `AbortController` 필드(`productsAbort`, `detailAbort`, `liveCheckAbort`, `compareAbort`, `collectStatusAbort` 등) 패턴을 따릅니다.
- 사용자 화면 설정(`localStorage`) 키는 `notify_dashboard_*` 접두사 규칙을 유지하고, 유효성 집합(`VALID_*` `Set`)으로 검증한 뒤 반영합니다.
- 동적 문자열(상품명, 태그, 에러 메시지 등)을 DOM에 렌더링할 때 XSS 방지를 위해 `textContent` 또는 기존 HTML 이스케이프 헬퍼를 사용합니다.

## 인증 및 API 연동
- 대시보드 API(`/api/v1/auth/*`, `/api/v1/price-history/*`, `/api/v1/watch-list/*`)는 `HttpOnly; SameSite=Strict` 세션 쿠키(`notify_dashboard_session`)로 인증합니다. 토큰을 `localStorage`에 저장하거나 커스텀 인증 헤더로 우회하지 않습니다.
- API 응답은 백엔드 표준 래퍼(`result_code`, `message`, `data`)를 따르며, `401 Unauthorized` 응답 시 로그인 오버레이(`#login-overlay`)로 안전하게 전환되는 흐름을 유지합니다.
- 정적 자산 수정 후 `go test -count=1 ./internal/web/...`로 임베드·서빙 테스트가 통과하는지 확인합니다.
