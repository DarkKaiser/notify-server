package response

// DataResponse 데이터를 포함하는 표준 API 성공 응답 래퍼입니다.
type DataResponse struct {
	// ResultCode 처리 결과 코드 (0: 성공)
	ResultCode int `json:"result_code" example:"0"`

	// Message 성공 메시지
	Message string `json:"message" example:"성공"`

	// Data 응답 페이로드 데이터
	Data any `json:"data,omitempty"`
}
