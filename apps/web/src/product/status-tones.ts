// The one place that pairs a status name with its colour. Screens never pick a status colour themselves.
// How to choose for a new status: docs/design/design-system.md#상태별-색-조합
export const statusNames = {
  rose: ['반려', '거부', '실패', '전송 대기', '전송 실패', '이용 정지', '정지', '재발급 필요', 'N일 지남'],
  warning: [
    '결재 대기',
    '승인 대기',
    '검토 대기',
    '정정 검토 중',
    '변경 요청 중',
    '첫 로그인 대기',
    '인증 대기',
    '발급 대기',
    '파일 대기',
    '등록 필요',
    '인사 정보 미등록',
    '미설정',
    '확인 필요',
    '결재 종료',
    '출근 누락',
    '퇴근 누락',
    '지각',
    '조퇴',
  ],
  blue: ['진행 중', '결재 중', '개설 중', '처리 중…'],
  success: [
    '승인',
    '승인 완료',
    '성공',
    '완료',
    '근무 중',
    '위임 중',
    '사용 중',
    '활성',
    '운영 중',
    '발행됨',
    '인증 완료',
    '현재 적용',
    '지금',
  ],
  neutral: [
    '할 일',
    '작성 중',
    '순서 대기',
    '예정',
    '위임 예정',
    '적용 예정',
    '출근 전',
    '퇴근 완료',
    '결근',
    '휴가',
    '연장근무',
    '회수',
    '취소',
    '철회',
    '종료',
    '기간 종료',
    '대체됨',
    '휴가 취소',
    '날짜 변경',
    '퇴사',
    '사용 안 함',
    '준비 중',
  ],
} as const

type StatusTone = keyof typeof statusNames
export type StatusName = (typeof statusNames)[StatusTone][number]

const tones = Object.fromEntries(
  Object.entries(statusNames).flatMap(([tone, names]) => names.map((name) => [name, tone])),
) as Record<StatusName, StatusTone>
const tiles = { rose: 'rose', warning: 'peach', blue: 'blue', success: 'mint', neutral: 'gray' } as const

/** The colour of a status label. */
export const statusTone = (name: StatusName) => tones[name]
/** The same colour for the icon beside it. */
export const statusTile = (name: StatusName) => tiles[tones[name]]
