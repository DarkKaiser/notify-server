package telegram

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"

	apperrors "github.com/darkkaiser/notify-server/internal/pkg/errors"
	"github.com/darkkaiser/notify-server/internal/service/contract"
	"github.com/darkkaiser/notify-server/pkg/strutil"
)

var telegramBotTokenURLRegex = regexp.MustCompile(`(/bot)(\d+:[A-Za-z0-9_-]+)`)

// sanitizeTelegramError 텔레그램 API 호출 에러(*url.Error 등)에 포함된 봇 토큰이 로그나 외부 에러 메시지에 평문으로 노출되지 않도록 마스킹합니다.
func sanitizeTelegramError(err error, botToken string) error {
	if err == nil {
		return nil
	}

	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr != nil {
		maskedURL := maskTelegramToken(urlErr.URL, botToken)
		if maskedURL != urlErr.URL {
			sanitized := *urlErr
			sanitized.URL = maskedURL
			return &sanitized
		}
	}

	errMsg := err.Error()
	maskedMsg := maskTelegramToken(errMsg, botToken)
	if maskedMsg != errMsg {
		return errors.New(maskedMsg)
	}

	return err
}

func maskTelegramToken(s, botToken string) string {
	if s == "" {
		return s
	}
	if botToken != "" && strings.Contains(s, botToken) {
		s = strings.ReplaceAll(s, botToken, strutil.Mask(botToken))
	}
	return telegramBotTokenURLRegex.ReplaceAllStringFunc(s, func(match string) string {
		sub := telegramBotTokenURLRegex.FindStringSubmatch(match)
		if len(sub) == 3 {
			return sub[1] + strutil.Mask(sub[2])
		}
		return match
	})
}

// NewErrInvalidBotToken 제공된 Bot Token이 유효하지 않아 텔레그램 API 클라이언트 초기화가 실패하였을 때 반환하는 에러를 생성합니다.
func NewErrInvalidBotToken(err error, notifierID contract.NotifierID) error {
	return apperrors.Wrapf(err, apperrors.InvalidInput, "텔레그램 봇 API 클라이언트 초기화가 실패하였습니다. BotToken이 올바른지 확인해주세요 (NotifierID: '%s')", notifierID)
}

// NewErrInvalidCommandIDs 명령어 등록 과정에서 필수 식별자인 TaskID 또는 CommandID가 누락된 경우 반환하는 에러를 생성합니다.
func NewErrInvalidCommandIDs(taskID, commandID string) error {
	return apperrors.New(apperrors.InvalidInput, fmt.Sprintf("TaskID와 CommandID는 필수입니다. 설정 파일을 확인해주세요 (Task:'%s', Command:'%s')", taskID, commandID))
}

// NewErrDuplicateCommandName 이미 등록된 명령어와 이름이 중복되는 충돌이 감지되었을 때 반환하는 에러를 생성합니다.
func NewErrDuplicateCommandName(cmdName, existingTaskID, existingCommandID, newTaskID, newCommandID string) error {
	return apperrors.New(apperrors.InvalidInput, fmt.Sprintf("명령어 충돌: /%s (기존: %s > %s vs 신규: %s > %s)", cmdName, existingTaskID, existingCommandID, newTaskID, newCommandID))
}
