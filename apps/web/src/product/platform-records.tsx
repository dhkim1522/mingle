import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { minutes as duration, unitLabels, workLabels } from './business-labels'
import { roleLabel, stamp } from './controls'
import { policyItems } from './policy-changes'
import { dates } from './staff-common'
import { dayLabel } from './workspace-data'

type Row = Schema['OwnerRecord']
type Of<C extends Schema['Collection']> = Extract<Row, { collection: C }>['value']

export const collections = {
  members: '구성원',
  profiles: '프로필',
  teams: '조직',
  invitations: '이전 초대 기록',
  rooms: '대화방',
  messages: '메시지',
  attachments: '첨부 파일',
  notifications: '알림',
  tasks: '업무',
  projects: '프로젝트',
  events: '일정',
  approvals: '결재 문서',
  delegations: '결재 위임',
  approvalPolicies: '결재선 정책',
  shifts: '근무 기록',
  correctionRequests: '정정 요청',
  corrections: '정정 이력',
  leaves: '휴가 신청',
  leaveEntries: '휴가 원장',
  workPolicies: '근무 시간 정책',
  leavePolicies: '휴가 정책',
  records: '인사 정보',
  history: '발령 이력',
  contracts: '계약 문서',
  settings: '회사 설정',
  audit: '회사 감사',
} satisfies Record<Schema['Collection'], string>
export type Collection = keyof typeof collections
export const groups: Record<string, Collection[]> = {
  구성원: ['members', 'profiles', 'teams', 'invitations'],
  대화: ['rooms', 'messages', 'attachments', 'notifications'],
  업무: ['tasks', 'projects', 'events'],
  결재: ['approvals', 'delegations', 'approvalPolicies'],
  근태: [
    'shifts',
    'correctionRequests',
    'corrections',
    'leaves',
    'leaveEntries',
    'workPolicies',
    'leavePolicies',
  ],
  인사: ['records', 'history', 'contracts'],
  설정: ['settings', 'audit'],
}

export const results = { allowed: '성공', denied: '거부', failed: '실패' } as const
const phase = {
  draft: '임시 저장',
  pending: '검토 중',
  approved: '승인',
  rejected: '반려',
  withdrawn: '회수',
  systemClosed: '종료',
}
const steps = { waiting: '대기', active: '검토 중', approved: '승인', rejected: '반려', cancelled: '취소' }
const scopes = { general: '일반 결재', leave: '휴가 결재', all: '전체 결재' }
const contracts = {
  pendingFile: '파일 대기',
  scheduled: '적용 예정',
  active: '현재 적용',
  superseded: '대체됨',
  ended: '종료',
}
const notices = {
  direct: '1:1 대화',
  group: '그룹 대화',
  mail: '메일',
  assigned: '내 업무 배정',
  team: '팀 업무 변경',
  approvalRequest: '결재 요청',
  approvalResult: '결재 결과',
  attendance: '근태',
  calendar: '일정 변경',
  due: '업무 마감 전날',
  policy: '정책',
}
const rejections = {
  format: '허용하지 않는 형식',
  size: '크기 초과',
  scanFailed: '검사 실패',
  unsafe: '위험한 파일',
}
const personnel: Record<string, string> = {
  department: '부서',
  position: '직급',
  employeeNumber: '사번',
  joinedOn: '입사일',
  endedOn: '퇴사일',
}

// What the company's audit stores is a mix of verbs and API operation names.
const targets: Record<string, string> = {
  ...collections,
  tenant: '회사',
  membership: '구성원',
  approvalSteps: '결재',
  approvalForms: '결재 양식',
  leaveBalances: '남은 휴가',
  scheduledLeaves: '예정 휴가',
  event: '일정',
  project: '프로젝트',
  organization: '조직',
  invitation: '이전 초대',
  role: '역할',
  theme: '테마',
  timeZone: '시간대',
  name: '회사 이름',
  workPolicy: '근무 시간',
  leavePolicy: '휴가',
  approvalPolicy: '결재선',
  titles: '직책·직급',
  logo: '회사 로고',
  photo: '프로필 사진',
  group: '그룹',
  calendar: '일정',
  attendanceNetwork: '출퇴근 제한',
  drive: '드라이브',
  driveShare: '공유 폴더',
  holiday: '휴일',
  mail: '메일',
}
const verbs: Record<string, string> = {
  activated: '적용',
  approved: '승인',
  rejected: '반려',
  cancelled: '취소',
  created: '등록',
  debited: '차감',
  reversed: '차감 복원',
  downloaded: '내려받기',
  uploaded: '올리기',
  renamed: '이름 변경',
  moved: '이동',
  trashed: '삭제',
  restored: '복원',
  emptied: '휴지통 비우기',
  listed: '목록 조회',
  viewed: '열람',
  modified: '변경',
  published: '확정',
  replayed: '중복 요청 확인',
  requested: '신청',
  revoked: '철회',
  submitted: '결재 요청',
  withdrawn: '회수',
  grant: '부여',
  carry: '이월',
  debit: '사용',
  refund: '취소 복원',
  adjustment: '정정',
}
const events: Record<string, string> = {
  accessStarted: '플랫폼 운영자 열람 시작',
  accessEnded: '플랫폼 운영자 열람 종료',
  tenantCreated: '고객사 등록',
  tenantSuspended: '운영 정지',
  tenantResumed: '운영 재개',
  recoverTenant: '최고관리자 복구',
  passwordChanged: '비밀번호 변경',
  otherSessionsEnded: '다른 기기 로그아웃',
  recoveryEmailChanged: '복구 이메일 변경',
  mailSent: '메일 전송',
  mailSendCanceled: '메일 전송 취소',
  mailTrashEmptied: '메일 휴지통 비우기',
  workTransferred: '업무 인계',
  archiveProject: '프로젝트 보관',
  restoreProject: '프로젝트 복원',
  renameProject: '프로젝트 이름 변경',
  cancelEvent: '일정 취소',
  createHRRecord: '인사 정보 등록',
  editRecord: '인사 정보 변경',
  listRecords: '인사 정보 목록 조회',
  getRecord: '인사 정보 열람',
  getHistory: '발령 이력 열람',
  listContracts: '계약 문서 목록 조회',
  listContractVersions: '이전 계약 조회',
  addContract: '계약 문서 등록',
  versionContract: '변경 계약 등록',
  editContract: '계약 수정',
  clockIn: '출근 기록',
  clockOut: '퇴근 기록',
  requestCorrection: '근태 정정 요청',
  requestOvertime: '연장근무 신청',
  requestDayOvertime: '연장근무 신청',
  requestBlockedShift: '출근 정정 요청',
  requestMissingDay: '출퇴근 누락 정정 요청',
  endBlockedShift: '퇴근 시각 기록',
  decideCorrection: '근태 정정 처리',
  decideShiftReview: '근태 정정 처리',
  listShiftGaps: '출퇴근 누락 목록 조회',
  remindShiftGaps: '출퇴근 누락 알림',
  resolveShiftGap: '출퇴근 누락 처리',
  listCorrections: '정정 요청 목록 조회',
  getWorkLog: '근무 조회',
  listWorkLogDays: '근무 조회',
}
function auditTitle({ action, targetType }: Of<'audit'>) {
  if (targetType === 'authorization') return '권한 없는 요청'
  if (events[action]) return events[action]
  const target = targets[targetType]
  // Anything else is an operation that changed `targetType`.
  return [target, verbs[action] ?? '변경'].filter(Boolean).join(' ')
}

const unknown = '확인 불가'
const people = (row: Row) => Object.entries(row.names ?? {}).map(([id, displayName]) => ({ id, displayName }))

/** The title and the line under it that a list row shows. Search reads the same words. */
export function summary(row: Row, zone: string): [string, ...(string | undefined)[]] {
  const when = (value: string) => stamp(value, zone)
  const name = (id: string) => row.names?.[id] ?? unknown
  switch (row.collection) {
    case 'members':
      return [
        row.value.displayName,
        row.value.email + ' · ' + roleLabel(row.value.roles),
        row.value.status === 'departed'
          ? '퇴사'
          : row.value.status === 'suspended'
            ? '정지'
            : row.value.firstLogin
              ? '첫 로그인 대기'
              : row.value.owner
                ? '최고관리자'
                : '활성',
      ]
    case 'profiles':
      return [row.value.displayName, row.value.title, row.value.workEmail]
    case 'teams':
      return [row.value.name, row.value.parentId ? '상위 조직 · ' + name(row.value.parentId) : '회사 직속']
    case 'invitations':
      return [
        row.value.email,
        roleLabel(row.value.roles) +
          ' · ' +
          { pending: '대기', revoked: '취소', accepted: '수락', expired: '만료' }[row.value.status],
        '만료 ' + when(row.value.expiresAt),
      ]
    case 'settings':
      return ['회사 설정', themes[row.value.theme].name, row.value.timeZone]
    case 'rooms':
      return [
        row.value.name,
        (row.value.kind === 'direct' ? '1:1 대화' : '그룹 대화') + ' · ' + row.value.memberIds.length + '명',
      ]
    case 'messages':
      return row.value.deleted
        ? ['삭제된 메시지']
        : [row.value.body, when(row.value.createdAt) + ' · 작성자 ' + name(row.value.senderId)]
    case 'projects':
      return [row.value.name, name(row.value.teamId), row.value.archived ? '보관됨' : undefined]
    case 'tasks':
      return [
        row.value.title,
        { todo: '할 일', doing: '진행 중', done: '완료' }[row.value.status] +
          (row.value.dueOn ? ' · 마감 ' + dayLabel(row.value.dueOn) : ''),
      ]
    case 'events':
      return [
        row.value.title,
        when(row.value.startsAt) + ' ~ ' + when(row.value.endsAt),
        row.value.cancelledAt ? '일정 취소 · ' + when(row.value.cancelledAt) : undefined,
      ]
    case 'approvals':
      return [
        row.value.title,
        (row.value.leave?.cancelledAt
          ? row.value.leave.moved
            ? '날짜 변경'
            : '휴가 취소'
          : phase[row.value.state]) +
          ' · 기안자 ' +
          name(row.value.authorId),
      ]
    case 'delegations':
      return [
        name(row.value.grantorId) + ' → ' + name(row.value.delegateId),
        when(row.value.fromTime) + ' ~ ' + when(row.value.toTime),
        row.value.revoked ? '철회됨' : undefined,
      ]
    case 'shifts': {
      const end = row.value.effectiveEndedAt ?? row.value.endedAt
      return [
        name(row.value.memberId),
        '출근 ' +
          when(row.value.effectiveStartedAt ?? row.value.startedAt) +
          ' · ' +
          (end ? '퇴근 ' + when(end) : row.value.missed ? '퇴근 기록 없음' : '근무 중'),
      ]
    }
    case 'corrections':
      return ['근태 정정 · ' + when(row.value.decidedAt), row.value.reason]
    case 'correctionRequests':
      return [
        name(row.value.memberId),
        phase[row.value.status] + ' · ' + when(row.value.requestedAt),
        row.value.reason,
      ]
    case 'leaves':
      return [
        name(row.value.memberId) + ' · ' + (row.value.leaveTypeName ?? '이전 정책 휴가'),
        (row.value.cancelledAt ? (row.value.moved ? '날짜 변경' : '휴가 취소') : phase[row.value.state]) +
          ' · ' +
          when(row.value.period.startsAt) +
          ' ~ ' +
          when(row.value.period.endsAt),
      ]
    case 'leaveEntries':
      return [
        name(row.value.memberId) + ' · ' + (row.value.leaveTypeName ?? '이전 정책 휴가'),
        verbs[row.value.kind] + ' · ' + duration(row.value.minutes),
      ]
    case 'records':
      return [name(row.value.memberId), row.value.department + ' · ' + row.value.position]
    case 'history':
      return [
        dayLabel(row.value.effectiveFrom, true) + ' · ' + row.value.changes.length + '개 항목 변경',
        row.value.reason,
      ]
    case 'contracts':
      return [row.value.title, name(row.value.memberId) + ' · ' + contracts[row.value.status]]
    case 'attachments':
      return [
        row.value.name,
        Math.ceil(row.value.sizeBytes / 1024) +
          ' KB · ' +
          { clean: '내려받기 가능', quarantined: '확인 중', rejected: '차단됨' }[row.value.state],
      ]
    case 'workPolicies':
    case 'leavePolicies':
    case 'approvalPolicies':
      return [collections[row.collection], '적용일 ' + dayLabel(row.value.effectiveFrom, true)]
    case 'notifications':
      return [
        row.value.category
          ? notices[row.value.category]
          : {
              message: '대화',
              task: '업무',
              approval: '결재',
              calendar: '일정',
              policy: '정책',
              correction: '근태 정정',
              mail: '메일',
            }[row.value.kind],
        when(row.value.createdAt) + ' · ' + (row.value.read ? '읽음' : '읽지 않음'),
      ]
    case 'audit':
      return [
        auditTitle(row.value),
        when(row.value.at) + ' · ' + results[row.value.result],
        // The audit of handed-over work stores who took it over here, not a reason.
        row.value.action === 'workTransferred' ? undefined : row.value.reason,
      ]
    default:
      return ['표시할 수 없는 자료예요.']
  }
}

/** One named value. Several lines stay on their own lines. */
export type Fact = [string, string | string[] | null | undefined]

function formFacts({ form, values }: Of<'approvals'>, name: (id: string) => string): Fact[] {
  const text = (kind: string, value: string | number) =>
    kind === 'member' || kind === 'department'
      ? name(String(value))
      : typeof value === 'number'
        ? value.toLocaleString('ko-KR') + (kind === 'amount' ? '원' : '')
        : kind === 'period'
          ? value.replace('/', ' ~ ')
          : value
  return (form?.fields ?? []).flatMap((field): Fact[] => {
    const value = values?.[field.id]
    if (value === undefined) return []
    if (!Array.isArray(value)) return [[field.label, text(field.kind, value)]]
    const lines = value.map((item) =>
      typeof item === 'string'
        ? text(field.kind, item)
        : (field.columns ?? [])
            .filter((column) => item[column.id] !== undefined)
            .map((column) => column.label + ' ' + text(column.kind, item[column.id]))
            .join(' · '),
    )
    return [[field.label, field.columns ? lines : lines.join(', ')]]
  })
}

/** What a record holds beyond its list row, under the names the product uses. */
export function facts(row: Row, zone: string): Fact[] {
  const when = (value?: string | null) => value && stamp(value, zone)
  const day = (value?: string | null) => value && dayLabel(value, true)
  const name = (id: string) => row.names?.[id] ?? unknown
  const one = (id?: string | null) => id && name(id)
  const many = (ids?: string[]) => ids?.map(name).join(', ')
  const editor = (value: { updatedBy?: Schema['ChangeActor']; updatedAt?: string }): Fact[] =>
    value.updatedBy
      ? [['마지막 수정', [value.updatedBy.displayName, when(value.updatedAt)].filter(Boolean).join(' · ')]]
      : []
  switch (row.collection) {
    case 'members':
      return [
        ['소속 조직', many(row.value.teamIds)],
        ['사용자 유형', row.value.userType],
        ['직책', row.value.contact?.title],
        ['업무 이메일', row.value.contact?.workEmail],
        ['업무 전화', row.value.contact?.workPhone],
      ]
    case 'profiles':
      return [
        ['소속 조직', many(row.value.teamIds)],
        ['업무 전화', row.value.workPhone],
        ['상태 메시지', row.value.presence?.message],
      ]
    case 'teams':
      return [['조직 유형', { division: '본부', team: '팀' }[row.value.organizationType]]]
    case 'invitations':
      return [['소속 조직', many(row.value.teamIds)]]
    case 'settings':
      return [['회사 로고', row.value.logo ? '등록됨' : undefined]]
    case 'rooms':
      return [
        ['참여자', many(row.value.memberIds)],
        ['공지', row.value.notice?.body],
      ]
    case 'messages':
      if (row.value.deleted) return []
      return [
        ['종류', row.value.system ? '시스템 안내' : row.value.replyTo ? '답장' : '메시지'],
        ['수정', when(row.value.editedAt)],
        ['첨부 파일', row.value.attachmentIds?.length ? row.value.attachmentIds.length + '개' : undefined],
      ]
    case 'attachments':
      return [['차단 사유', row.value.rejectionCode && rejections[row.value.rejectionCode]]]
    case 'notifications':
      return [['내용', row.value.subject]]
    case 'tasks':
      return [
        ['담당자', one(row.value.assigneeId)],
        ['팀', name(row.value.teamId)],
        ['프로젝트', one(row.value.projectId)],
        ['등록자', name(row.value.createdBy)],
        ['시작일', day(row.value.startOn)],
        ['설명', row.value.description],
        ...editor(row.value),
      ]
    case 'projects':
      return [['상태', row.value.archived ? '보관됨' : '진행 중']]
    case 'events':
      return [
        ['팀', name(row.value.teamId)],
        ['등록자', name(row.value.createdBy)],
        ['시간대', row.value.timeZone],
        ...(row.value.cancelledBy ? [['취소한 사람', name(row.value.cancelledBy)] as Fact] : []),
        ...editor(row.value),
      ]
    case 'approvals':
      return [
        ['종류', row.value.form?.name ?? { general: '일반 기안', leave: '휴가' }[row.value.kind]],
        ...formFacts(row.value, name),
        ...(row.value.amountKrw === undefined
          ? []
          : [['금액', row.value.amountKrw.toLocaleString('ko-KR') + '원'] as Fact]),
        ...(row.value.leave
          ? [
              [
                '휴가 기간',
                when(row.value.leave.period.startsAt) + ' ~ ' + when(row.value.leave.period.endsAt),
              ] as Fact,
              ['휴가 사유', row.value.leave.reason] as Fact,
            ]
          : [['내용', row.value.body] as Fact]),
        [
          '결재선',
          row.value.steps.map((step) =>
            [
              name(step.approverId) +
                (step.actualActorId && step.actualActorId !== step.approverId
                  ? ` (대결 ${name(step.actualActorId)})`
                  : ''),
              steps[step.state],
              when(step.decidedAt),
              step.reason,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        ],
        ['참조', many(row.value.referenceIds)],
        ['첨부 파일', row.value.attachmentIds.length ? row.value.attachmentIds.length + '개' : undefined],
      ]
    case 'delegations':
      return [['위임 범위', scopes[row.value.scope]]]
    case 'shifts':
      return [
        ['근무 형태', workLabels[row.value.mode]],
        ...(row.value.correctionId
          ? [
              ['정정 전 출근', when(row.value.startedAt)] as Fact,
              ['정정 전 퇴근', when(row.value.endedAt)] as Fact,
            ]
          : []),
      ]
    case 'correctionRequests':
      return [
        [row.value.overtime ? '연장근무 시작' : '요청 출근', when(row.value.requestedStart)],
        [row.value.overtime ? '연장근무 종료' : '요청 퇴근', when(row.value.requestedEnd)],
        ['기존 출근', when(row.value.originalStart)],
        ['기존 퇴근', when(row.value.originalEnd)],
        ['처리자', one(row.value.decidedBy)],
        ['처리 일시', when(row.value.decidedAt)],
        ['처리 사유', row.value.decisionReason],
      ]
    case 'corrections':
      return [
        ['처리자', name(row.value.actorId)],
        ['정정 출근', when(row.value.startedAt)],
        ['정정 퇴근', when(row.value.endedAt)],
        ['기존 출근', when(row.value.previousStart)],
        ['기존 퇴근', when(row.value.previousEnd)],
      ]
    case 'leaves':
      return [
        ['사용 단위', unitLabels[row.value.period.unit]],
        ['차감 시간', row.value.minutesToDebit ? duration(row.value.minutesToDebit) : '차감 없음'],
        ['사유', row.value.reason],
        ...(row.value.cancelledAt
          ? [
              ['취소 일시', when(row.value.cancelledAt)] as Fact,
              ['취소한 사람', one(row.value.cancelledBy)] as Fact,
            ]
          : []),
      ]
    case 'leaveEntries':
      return [
        ['대상 기간', dates(row.value.fromDate, row.value.untilDate)],
        ['처리자', name(row.value.actorId)],
        ['처리 일시', when(row.value.at)],
        ['사유', row.value.reason],
      ]
    case 'workPolicies':
    case 'leavePolicies':
    case 'approvalPolicies':
      return [
        ...('targetTeamIds' in row.value.rules
          ? [['적용 대상', many(row.value.rules.targetTeamIds) || '회사 전체'] as Fact]
          : []),
        ...policyItems(row.value.rules, people(row)).map(
          ({ name: label, lines }): Fact => [label, lines.map((line) => line.map((p) => p.text).join(''))],
        ),
      ]
    case 'records':
      return [
        ['사번', row.value.employeeNumber],
        ['입사일', day(row.value.joinedOn)],
        ['퇴사일', day(row.value.endedOn)],
      ]
    case 'history':
      return [
        ...row.value.changes.map((change): Fact => {
          const value = (text: string | null) =>
            (text && ['joinedOn', 'endedOn'].includes(change.field) ? day(text) : text) ?? '미등록'
          return [personnel[change.field] ?? change.field, value(change.before) + ' → ' + value(change.after)]
        }),
        ['처리자', name(row.value.actorId)],
        ['처리 일시', when(row.value.at)],
      ]
    case 'contracts':
      return [
        [
          '계약 기간',
          day(row.value.validFrom) + ' ~ ' + (row.value.validTo ? day(row.value.validTo) : '종료일 없음'),
        ],
        ['등록 사유', row.value.reason],
        ['등록자', one(row.value.actorId)],
        ['등록 일시', when(row.value.createdAt)],
      ]
    case 'audit':
      return [
        [
          '처리자',
          { member: name(row.value.actorId), owner: '플랫폼 운영자', system: '시스템' }[row.value.actorType],
        ],
        ['대상', row.value.targetType === 'authorization' ? undefined : targets[row.value.targetType]],
      ]
    default:
      return []
  }
}
