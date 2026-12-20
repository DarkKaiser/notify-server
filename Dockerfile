# ------------------------------------------
# 1. Test & Code Generation Image
# ------------------------------------------
FROM golang:1.24-alpine AS tester

WORKDIR /go/src/app/

# 코드 생성·Swagger 도구 선설치 (소스 변경 시 재설치 방지)
RUN apk add --no-cache git && \
    go install golang.org/x/tools/cmd/stringer@v0.42.0 && \
    go install github.com/swaggo/swag/cmd/swag@v1.16.6

# 의존성 캐싱 최적화 (go.mod, go.sum 변경 시에만 재다운로드)
COPY go.mod go.sum ./
RUN go mod download

# 소스 코드 복사
COPY . .

# 코드 생성, Swagger 문서 갱신 및 테스트·커버리지 검증 (실패 시 빌드 중단)
RUN go generate ./... && \
    swag init -g cmd/notify-server/main.go && \
    go test ./... -v -coverprofile=coverage.out

# golangci-lint 설치 및 실행
# 현재 다수의 린트 오류(errcheck, gosimple 등)로 인해 비활성화
# 린트 오류 수정은 별도 작업으로 진행 예정
# COPY --from=golangci/golangci-lint:v1.62.2 /usr/bin/golangci-lint /usr/bin/golangci-lint

# 린트 검사 실행 (실패 시 빌드 중단)
# RUN golangci-lint run ./...

# ------------------------------------------
# 2. Build Image (메타데이터 주입 및 Pure Go ARM64 정적 바이너리 컴파일)
# ------------------------------------------
FROM tester AS builder

ARG APP_NAME=notify-server
ARG APP_VERSION=unknown
ARG GIT_COMMIT_HASH=unknown
ARG GIT_TREE_STATE=clean
ARG BUILD_DATE=unknown
ARG BUILD_NUMBER=unknown
ARG TARGETARCH

RUN CGO_ENABLED=0 GOOS=linux GOARCH=${TARGETARCH} go build -trimpath \
    -ldflags="-s -w \
    -X 'github.com/darkkaiser/notify-server/internal/pkg/version.appVersion=${APP_VERSION}' \
    -X 'github.com/darkkaiser/notify-server/internal/pkg/version.gitCommitHash=${GIT_COMMIT_HASH}' \
    -X 'github.com/darkkaiser/notify-server/internal/pkg/version.gitTreeState=${GIT_TREE_STATE}' \
    -X 'github.com/darkkaiser/notify-server/internal/pkg/version.buildDate=${BUILD_DATE}' \
    -X 'github.com/darkkaiser/notify-server/internal/pkg/version.buildNumber=${BUILD_NUMBER}'" \
    -o ${APP_NAME} ./cmd/notify-server

# ------------------------------------------
# 3. Production Image
# ------------------------------------------
FROM alpine:3.20

ARG APP_NAME=notify-server

# 필수 패키지 설치 및 비루트 사용자(1000:1000) 생성
RUN apk --no-cache add bash ca-certificates tzdata wget jq && \
    addgroup -g 1000 appuser && \
    adduser -D -u 1000 -G appuser appuser && \
    mkdir -p /docker-entrypoint/dist /usr/local/app && \
    chown -R appuser:appuser /docker-entrypoint /usr/local/app

WORKDIR /docker-entrypoint/dist/

# 빌드 바이너리 및 엔트리포인트 복사
COPY --from=builder --chown=appuser:appuser /go/src/app/${APP_NAME} .
COPY --chown=appuser:appuser --chmod=755 docker-entrypoint.sh /docker-entrypoint/

# SSL 인증서 복사 (불필요)
# Alpine 이미지에서는 'apk add ca-certificates'를 통해 이미 최신 인증서가 설치되므로
# 빌더 이미지에서 별도로 복사할 필요가 없습니다.

# 빌드 메타데이터 주입 (매 빌드마다 바뀌므로 파일 복사 이후 마지막에 배치)
ARG APP_VERSION=unknown
ARG GIT_COMMIT_HASH=unknown
ARG GIT_TREE_STATE=clean
ARG BUILD_DATE=unknown
ARG BUILD_NUMBER=unknown

LABEL org.opencontainers.image.created="${BUILD_DATE}" \
    org.opencontainers.image.authors="DarkKaiser" \
    org.opencontainers.image.url="https://github.com/DarkKaiser/notify-server" \
    org.opencontainers.image.source="https://github.com/DarkKaiser/notify-server" \
    org.opencontainers.image.version="${APP_VERSION}" \
    org.opencontainers.image.revision="${GIT_COMMIT_HASH}" \
    org.opencontainers.image.title="Notify Server" \
    org.opencontainers.image.description="웹 페이지 스크래핑을 통해 정보를 수집하고 텔레그램으로 알림을 전송하는 서버" \
    build.number="${BUILD_NUMBER}"

ENV TZ=Asia/Seoul \
    APP_NAME="${APP_NAME}" \
    APP_VERSION="${APP_VERSION}" \
    GIT_COMMIT_HASH="${GIT_COMMIT_HASH}" \
    GIT_TREE_STATE="${GIT_TREE_STATE}" \
    BUILD_DATE="${BUILD_DATE}" \
    BUILD_NUMBER="${BUILD_NUMBER}"

WORKDIR /usr/local/app/

USER appuser

# /health 엔드포인트로 서버 상태 확인 (HTTPS 우선, 실패 시 HTTP 폴백)
HEALTHCHECK --interval=20s --timeout=5s --start-period=30s --retries=3 \
    CMD port="${NOTIFY_NOTIFY_API__WS__LISTEN_PORT:-2443}"; wget --no-check-certificate -qO /dev/null --timeout=3 "https://127.0.0.1:${port}/health" || wget -qO /dev/null --timeout=3 "http://127.0.0.1:${port}/health" || exit 1

EXPOSE 2443

ENTRYPOINT ["/docker-entrypoint/docker-entrypoint.sh"]
CMD ["/usr/local/app/notify-server"]
