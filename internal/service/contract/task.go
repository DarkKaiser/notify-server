package contract

import (
	"context"
	"time"
)

// TaskRunStatus 작업의 현재 실행 상태를 나타냅니다.
type TaskRunStatus string

const (
	TaskRunStatusIdle           TaskRunStatus = "idle"
	TaskRunStatusRunning        TaskRunStatus = "running"
	TaskRunStatusSuccess        TaskRunStatus = "success"
	TaskRunStatusPartialFailure TaskRunStatus = "partial_failure"
	TaskRunStatusFailed         TaskRunStatus = "failed"
	TaskRunStatusCanceled       TaskRunStatus = "canceled"
)

// TaskExecutionStatus 대시보드 등에 노출되는 Task의 현재 실행 여부 및 최근 완료 결과 요약입니다.
type TaskExecutionStatus struct {
	TaskID       TaskID        `json:"task_id" example:"KURLY"`                                      // Task 식별자
	CommandID    TaskCommandID `json:"command_id" example:"WatchProductPrice"`                       // Command 식별자
	Running      bool          `json:"running" example:"false"`                                      // 현재 수집 실행 중 여부
	Status       TaskRunStatus `json:"status" example:"success"`                                     // 최근 실행 상태 (idle, running, success, partial_failure, failed, canceled)
	StartedAt    *time.Time    `json:"started_at,omitempty" example:"2026-04-01T09:00:00Z"`          // 최근 실행 시작 시각 (UTC)
	FinishedAt   *time.Time    `json:"finished_at,omitempty" example:"2026-04-01T09:00:18Z"`         // 최근 실행 완료 시각 (UTC)
	TotalCount   int           `json:"total_count" example:"42"`                                     // 전체 대상 상품 수
	SuccessCount int           `json:"success_count" example:"42"`                                   // 수집 성공 건수
	FailCount    int           `json:"fail_count" example:"0"`                                       // 수집 실패 건수
	FailedItems  []string      `json:"failed_items,omitempty"`                                       // 수집에 실패한 상품 목록
	ErrorMessage string        `json:"error_message,omitempty"`                                      // 작업 실행 오류 메시지
}

// TaskStatusProvider Task의 현재 실행 상태와 최근 완료 결과를 조회하는 선택적 인터페이스입니다.
type TaskStatusProvider interface {
	// GetTaskExecutionStatus 지정한 Task/Command의 현재 및 최근 실행 상태를 반환합니다.
	GetTaskExecutionStatus(taskID TaskID, commandID TaskCommandID) *TaskExecutionStatus
}

// TaskSubmitter 새로운 작업을 시스템에 등록하는 인터페이스입니다.
type TaskSubmitter interface {
	// Submit 작업을 실행 요청 대기열(Queue)에 등록합니다.
	Submit(ctx context.Context, req *TaskSubmitRequest) error
}

// TaskCanceler 실행 중이거나 대기 중인 작업을 취소하는 인터페이스입니다.
//
// 사용자 요청이나 시스템 종료 등의 사유로 작업 실행을 중단해야 할 때 사용됩니다.
type TaskCanceler interface {
	// Cancel 특정 작업 인스턴스의 실행을 중단 요청합니다.
	Cancel(instanceID TaskInstanceID) error
}

// TaskExecutor 작업의 등록과 취소 기능을 통합한 인터페이스입니다.
type TaskExecutor interface {
	TaskSubmitter
	TaskCanceler
}
