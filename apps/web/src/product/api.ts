import type { Schema } from '@mingle/contracts'

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  etag?: string
  key?: string
  scope?: string
  signal?: AbortSignal
  /** Called with the bytes sent so far, for an upload that shows how far it is. */
  onSent?: (bytes: number) => void
}
export interface Client {
  request<T>(path: string, options?: Options): Promise<T>
  /** `first` is given the first page, for what it says besides its rows. */
  list<T>(path: string, options?: Options, first?: (page: unknown) => void): Promise<T[]>
  /** Starts reads that a screen is about to ask for. The first to ask for one within moments is given its answer. */
  begin(paths: string[]): void
  /** Drops what was begun and not yet asked for, as something has changed since. */
  forget(): void
  /** Asks for the token of the first change ahead, so that pressing the button does not wait for it. */
  prepare(): void
  close(): void
}

const hints: Record<string, string> = {
  CSRF: '로그인 상태가 바뀌었어요. 새로고침 후 다시 시도해 주세요.',
  INVALID_CREDENTIALS: '아이디와 비밀번호를 확인해 주세요.',
  LINK_WAIT: '이메일은 60초 후에 다시 보낼 수 있어요.',
  MAIL_LIMIT: '확인 메일을 여러 번 보냈어요. 15분 후 다시 시도해 주세요.',
  MAIL_UNAVAILABLE: '이메일을 보낼 수 없어요. 관리자에게 문의해 주세요.',
  TEMP_EXPIRED: '임시 비밀번호가 만료됐어요. 관리자에게 재발급을 요청해 주세요.',
  RESERVED_SLUG: '서비스 주소로 사용하는 코드예요. 다른 회사 코드를 입력해 주세요.',
  INVALID_DOMAIN: '도메인 이름을 확인해 주세요. 사이트 주소나 이메일 대신 회사 보유 도메인을 입력해 주세요.',
  DOMAIN_UNVERIFIED: 'DNS에서 확인 값을 찾지 못했어요. TXT 레코드를 확인하고 잠시 후 다시 시도해 주세요.',
  HANDOVER_REQUIRED: '미완료 업무가 있어요. 같은 팀의 인계 대상을 지정해 주세요.',
  INVALID_HANDOVER: '모든 미완료 업무를 맡을 수 있는 같은 팀의 구성원을 선택해 주세요.',
  SUCCESSOR_NOT_READY: '첫 로그인을 마친 활성 관리자에게만 이관할 수 있어요.',
  OWNER_REQUIRED: '최고관리자만 처리할 수 있어요.',
  ALREADY_USED: '이미 처리된 요청이에요. 최신 목록을 확인해 주세요.',
  EMPLOYEE_NUMBER_TAKEN: '이미 사용 중인 사번이 있어요. 명단의 사번을 확인해 주세요.',
  FILE_LIMIT: '첨부는 5개까지 넣을 수 있어요.',
  ACCOUNT_EXISTS: '이미 사용 중인 회사 아이디예요. 다른 아이디를 입력해 주세요.',
  LAST_ADMIN: '회사를 관리할 다른 관리자를 먼저 지정해 주세요.',
  INVALID_TEAM: '소속 조직과 담당할 조직을 확인해 주세요.',
  GROUP_EXISTS: '같은 이름의 그룹이 있어요. 다른 이름을 입력해 주세요.',
  INVALID_MEMBER: '퇴사했거나 찾을 수 없는 구성원이 있어요. 최신 목록을 확인해 주세요.',
  INVALID_TIME_ZONE: '시간대 이름을 확인해 주세요.',
  INVALID_TITLE: '회사가 정한 직책 목록에서 선택해 주세요.',
  INVALID_RANK: '회사가 정한 직급 목록에서 선택해 주세요.',
  INVALID_USER_TYPE: '회사가 정한 사용자 유형 목록에서 선택해 주세요.',
  DUPLICATE_ENTRY: '같은 이름이 목록에 두 번 들어 있어요.',
  SCAN_UNAVAILABLE: '파일 검사를 완료하지 못했어요. 잠시 후 다시 시도해 주세요.',
  FILE_BLOCKED: '안전 검사를 통과한 파일만 열 수 있어요.',
  PASSWORD_REJECTED: '너무 흔한 비밀번호예요. 다른 비밀번호를 입력해 주세요.',
  PASSWORD_TOO_SHORT: '8자 이상 입력해 주세요.',
  PASSWORD_COMMON: '너무 흔한 비밀번호예요. 다른 비밀번호를 입력해 주세요.',
  PASSWORD_REUSED: '이전과 다른 비밀번호를 입력해 주세요.',
  SCOPE_EXPIRED: '열람 시간이 끝났어요. 회사를 다시 선택해 주세요.',
  MEMBERSHIP_CHANGED: '로그인 상태나 권한이 변경됐어요. 다시 로그인해 주세요.',
  EDIT_EXPIRED: '보낸 지 24시간이 지나 수정할 수 없어요. 원래 내용은 그대로 남아 있어요.',
  DELETE_EXPIRED: '보낸 지 24시간이 지나 삭제할 수 없어요. 메시지는 그대로 남아 있어요.',
  NAME_CHANGED: '다른 사람이 먼저 이름을 변경했어요',
  NOTICE_TOO_LONG: '공지는 1,000자까지 쓸 수 있어요',
  NOTICE_CHANGED: '다른 사람이 먼저 공지를 수정했어요. 닫고 다시 열어 확인해 주세요',
  NOTICE_ENDED: '이미 내렸거나 새 공지로 바뀐 공지예요',
  POLICY_CONFLICT: '근무나 휴가 정책이 따로 있는 조직끼리는 겸직할 수 없어요. 조직을 다시 선택해 주세요.',
  DRIVE_NAME: '같은 이름이 있어요. 다른 이름을 입력해 주세요.',
  DRIVE_FULL: '회사 용량이 가득 찼어요.',
  DRIVE_SHARE_CHANGED: '함께 쓰는 사람이 바뀌었어요. 확인하고 다시 옮겨 주세요.',
  DRIVE_LOOP: '폴더를 자기 안으로 옮길 수 없어요.',
  DRIVE_DEPTH: '폴더는 100단계까지 만들 수 있어요.',
  DRIVE_SHARE_SELF: '내 편집 권한은 해제할 수 없어요.',
  PROGRAM_FILE: '실행 파일은 올릴 수 없어요',
  PROGRAM_IN_ZIP: '압축 안에 실행 파일이 있어요',
  MACRO_FILE: '매크로가 든 문서는 올릴 수 없어요',
  UNSAFE_FILE: '안전하지 않은 파일이에요',
  NO_RECIPIENT: '받는 사람을 입력해 주세요',
  INVALID_ADDRESS: '메일 주소를 확인해 주세요',
  TOO_MANY_RECIPIENTS: '받는 사람은 모두 100명까지 넣을 수 있어요',
  MAIL_FILE_COUNT: '파일은 20개까지 첨부할 수 있어요',
  MAIL_FILE_SIZE: '첨부는 모두 25MB까지 보낼 수 있어요',
  MAIL_DELIVERED: '이미 전달해서 취소할 수 없어요',
  LOGO_SIZE: '1MB 이하의 이미지를 선택해 주세요.',
  LOGO_FORMAT: 'PNG·JPG·WEBP 이미지만 올릴 수 있어요. 파일이 손상되지 않았는지 확인해 주세요.',
  LOGO_DIMENSIONS: '가로·세로 16~4096px 사이의 이미지를 선택해 주세요.',
  413: '20MB 이하의 파일을 선택해 주세요.',
  401: '세션이 만료됐어요. 다시 로그인해 주세요.',
  403: '이 작업에 필요한 권한이 없어요.',
  404: '항목을 찾을 수 없거나 열람할 수 없어요.',
  409: '이미 처리됐거나 현재 상태에서 진행할 수 없어요.',
  412: '다른 사람이 먼저 수정했어요. 최신 내용을 확인해 주세요.',
  422: '입력한 내용과 형식을 확인해 주세요.',
  RATE_LIMIT: '로그인 시도 한도를 초과했어요. 15분 후 다시 시도해 주세요.',
  LOGIN_BUSY: '로그인 요청이 많아요. 잠시 후 다시 시도해 주세요.',
  429: '요청이 많아요. 잠시 후 다시 시도해 주세요.',
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(hints[code] ?? hints[status] ?? '처리할 수 없어요. 연결을 확인하고 다시 시도해 주세요.')
  }
}

/** The connection or the server failed for a moment. Says nothing about the item or my access to it. */
export function isTransient(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof ApiError && (error.status >= 500 || [408, 429].includes(error.status)))
  )
}

const writes = new Set<Promise<unknown>>()
// Signing out or changing a password ends this tab's own session, and the
// revocation can overtake the response. Let that response explain the exit,
// but never keep a revoked screen open for a request that hangs.
async function settled() {
  const limit = new Promise((done) => setTimeout(done, 3000))
  if (writes.size) await Promise.race([Promise.allSettled(writes), limit])
  await new Promise((done) => setTimeout(done))
}

// A device clock can be hours off, and what the server ends by its own clock must not end by that one.
let ahead = 0
/** The time by the server's clock, to the second. */
export const serverNow = () => Date.now() + ahead

let release: string | null = null
/** The version of the server that answered last. */
export const answeredBy = () => release

let open = 0
/** Something is on its way to or from the server, such as a message, an upload or a download. */
export const working = () => open > 0

type Sending = { method: string; headers: Headers; body?: BodyInit; signal: AbortSignal }
// fetch does not tell how much of a body has left. XMLHttpRequest does, and fails the same way: a lost
// connection is a TypeError and a cancelled one an AbortError.
function sendCounted(
  url: string,
  { method, headers, body, signal }: Sending,
  onSent: (bytes: number) => void,
) {
  return new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const stop = () => xhr.abort()
    xhr.open(method, url)
    for (const [name, value] of headers) xhr.setRequestHeader(name, value)
    xhr.responseType = 'blob'
    xhr.upload.onprogress = (event) => onSent(event.loaded)
    xhr.onload = () => {
      const type = xhr.getResponseHeader('content-type')
      resolve(
        new Response(xhr.status === 204 ? null : xhr.response, {
          status: xhr.status,
          headers: type ? { 'content-type': type } : undefined,
        }),
      )
    }
    xhr.onerror = () => reject(new TypeError('Connection lost'))
    xhr.onabort = () => reject(signal.reason)
    xhr.onloadend = () => signal.removeEventListener('abort', stop)
    signal.throwIfAborted()
    signal.addEventListener('abort', stop)
    xhr.send(body as XMLHttpRequestBodyInit)
  })
}

export function createClient(
  surface: 'app' | 'platform',
  membership?: string,
  onExpired?: () => void,
): Client {
  const life = new AbortController()
  let csrf: Promise<string> | undefined
  let early: Promise<string | undefined> | undefined
  const begun = new Map<string, { at: number; answer: Promise<unknown> }>()
  function request<T>(path: string, options: Options = {}): Promise<T> {
    const started = begun.get(path)
    if (started && !options.method) {
      begun.delete(path)
      if (Date.now() - started.at < 5000)
        return (started.answer as Promise<T>).finally(() => options.signal?.throwIfAborted())
    }
    open++
    const sent = send<T>(path, options).finally(() => {
      open--
    })
    if (options.method && options.method !== 'GET') {
      const done = () => writes.delete(sent)
      writes.add(sent)
      sent.then(done, done)
    }
    return sent
  }
  const token = () =>
    request<Schema['CsrfToken']>(`/auth/csrf?surface=${surface}`).then((result) => result.token)
  async function send<T>(path: string, options: Options): Promise<T> {
    const { method = 'GET', etag, key, body, scope } = options
    const signal = options.signal ? AbortSignal.any([life.signal, options.signal]) : life.signal
    const headers = new Headers()
    if (membership) headers.set('X-Membership-Id', membership)
    if (scope) headers.set('X-Tenant-Session', scope)
    if (etag) headers.set('If-Match', etag)
    if (body !== undefined && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
    const ready = method === 'GET' ? undefined : await early
    if (method !== 'GET') early = undefined
    if (method !== 'GET' && !ready) {
      csrf ??= token()
        .catch((error) => {
          csrf = undefined
          throw error
        })
        .finally(() => {
          // Only the member client lives for exactly one selected session.
          // Login, account selection and operator clients can rotate cookies.
          if (!membership) csrf = undefined
        })
      headers.set('X-CSRF-Token', await csrf)
    }
    if (ready) headers.set('X-CSRF-Token', ready)
    const once = key ?? crypto.randomUUID()
    if (method !== 'GET') headers.set('Idempotency-Key', once)
    const sending = { method, headers, body: body instanceof FormData ? body : JSON.stringify(body), signal }
    const direct = () =>
      fetch(`/v1${path}`, {
        ...sending,
        mode: 'same-origin',
        // WebKit can send an opaque origin on same-site writes under the document's
        // no-referrer policy. Supply just the origin for this same-origin client.
        referrerPolicy: 'strict-origin',
        cache: 'no-store',
        redirect: 'error',
      })
    const res = await (options.onSent ? sendCounted(`/v1${path}`, sending, options.onSent) : direct())
    const date = Date.parse(res.headers.get('date') ?? '')
    if (date) ahead = date - Date.now()
    release = res.headers.get('x-mingle-release') ?? release
    if (!res.ok) {
      const err: Partial<Schema['Error']> = await res.json().catch(() => ({}))
      // Another tab signed in, or the page lay open since. Nothing was done, so it goes again with a new token.
      if (ready && ['CSRF', 'UNAUTHENTICATED'].includes(err.code ?? ''))
        return send<T>(path, { ...options, key: once })
      if (err.code === 'CSRF') csrf = undefined
      if (
        (membership || surface === 'platform') &&
        ((res.status === 401 && err.code !== 'INVALID_CREDENTIALS') || err.code === 'MEMBERSHIP_CHANGED')
      )
        void settled().then(() => {
          if (!life.signal.aborted) onExpired?.()
        })
      throw new ApiError(res.status, err.code ?? 'SERVER_ERROR')
    }
    const result =
      res.status === 204
        ? undefined
        : res.headers.get('content-type')?.startsWith('application/octet-stream')
          ? await res.blob()
          : await res.json()
    signal.throwIfAborted()
    return result as T
  }
  return {
    request,
    async list<T>(path: string, options?: Options, first?: (page: unknown) => void) {
      const all: T[] = []
      // Every page costs the server the whole list, so as few pages as it allows.
      if (!/[?&]limit=/.test(path)) path += (path.includes('?') ? '&' : '?') + 'limit=100'
      let next = path
      while (next) {
        const page: { items: T[]; nextCursor: string | null } = await request(next, options)
        if (!all.length) first?.(page)
        all.push(...page.items)
        next = page.nextCursor ? `${path}&cursor=${encodeURIComponent(page.nextCursor)}` : ''
      }
      return all
    },
    begin(paths) {
      for (const path of paths) {
        const answer = request(path)
        begun.set(path, { at: Date.now(), answer })
        // One that has failed already is asked again.
        answer.catch(() => {
          if (begun.get(path)?.answer === answer) begun.delete(path)
        })
      }
    },
    forget: () => begun.clear(),
    prepare() {
      // A failure is found out when the token is needed.
      early ??= token().catch(() => undefined)
    },
    close() {
      csrf = undefined
      early = undefined
      begun.clear()
      life.abort()
    },
  }
}

export function live(
  client: Client,
  refresh: (type: string, event?: Schema['PresenceEvent']) => void,
  /** `changed`: an administrator changed this person, which is why the session ended. */
  onRevoked?: (changed: boolean) => void,
) {
  let socket: WebSocket | undefined
  let timer: number | undefined
  let retry = 500
  const stop = new AbortController()
  function reconnect() {
    if (stop.signal.aborted) return
    timer = window.setTimeout(connect, retry)
    retry = Math.min(15000, retry * 2)
  }
  async function connect() {
    try {
      const { ticket } = await client.request<Schema['Ticket']>('/realtime/tickets', {
        method: 'POST',
        signal: stop.signal,
      })
      if (stop.signal.aborted) return
      const ws = new WebSocket(
        `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/v1/realtime`,
      )
      socket = ws
      ws.onopen = () => ws.send(JSON.stringify({ type: 'authenticate', ticket }))
      ws.onmessage = ({ data }) => {
        if (stop.signal.aborted) return
        const event = JSON.parse(data) as Schema['PresenceEvent'] | { type: 'ready' }
        if (event.type === 'ready') {
          retry = 500
          refresh('ready')
        } else refresh(event.type, event)
      }
      ws.onclose = ({ code, reason }) => {
        if (stop.signal.aborted) return
        const changed = reason === 'member.changed'
        if (onRevoked && code === 1008 && (changed || reason === 'session.revoked'))
          void settled().then(() => {
            if (!stop.signal.aborted) onRevoked(changed)
          })
        else reconnect()
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) reconnect()
    }
  }
  void connect()
  return () => {
    stop.abort()
    window.clearTimeout(timer)
    socket?.close()
  }
}
