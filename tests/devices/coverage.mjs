// 이미 제품 검사(tests/product)가 확인하는 체크리스트 항목. 규칙은 어느 앱에서나 서버와 같은 웹 화면이 정하므로 다시 만들지 않는다.
// 항목마다 검사 파일과 그 안의 문장을 적는다. 문장이 없어지면 판정표를 만들 때 오류가 난다.
// `apps`는 그 앱만 확인하는 검사다. `rest`는 항목의 일부만 확인하는 검사로, 나머지를 cases.mjs가 통과해야 센다.
// biome-ignore-start lint/suspicious/noTemplateCurlyInString: quotes the code of a check
export const coverage = {
  A03: { checks: [['access', "startSession: true }, 202)).step, 'change'"]] },
  A04: { checks: [['security', "'PASSWORD_COMMON'"]] },
  A05: { checks: [['managed-accounts', 'anonymous.post(signIn, credentials, 429)']] },
  A06: { checks: [['onboarding', "name: '아이디 저장'"]] },
  A07: {
    checks: [
      ['session-locks', 'Password change from one session while another session of the account is busy.'],
    ],
  },
  A08: { checks: [['security', '다른 기기 로그아웃']] },
  A10: { checks: [['reopen', 'Another company signs in on the same page, without a reload']] },
  A12: {
    checks: [
      ['managed-accounts', '72 * 3600000'],
      ['rule-limits', "await login({}, 403), 'TEMP_EXPIRED'"],
      ['password-reissue', 'the session is gone and the old password no longer works.'],
    ],
  },
  A13: { checks: [['session-locks', 'An installed app keeps one 30-day session.']], rest: true },
  A14: { checks: [['session-locks', 'An expired session is refused at once, even by a renewing request']] },
  A15: { checks: [['onboarding', 'Reopening a spent link in a new page cannot create a session.']] },
  A16: { checks: [['account-recovery', 'The right digits work once, even when sent twice together.']] },
  B01: {
    checks: [
      ['home', 'My unfinished work that is due, oldest first.'],
      ['home', 'Documents waiting for me, longest wait first'],
      ['home', 'Unread mail in my own inbox only, newest first'],
    ],
    rest: true,
  },
  B02: { checks: [['home', 'The row leaves the list while HR decides and returns after a refusal.']] },
  B03: {
    checks: [
      [
        'home',
        "Nothing crosses to another company, and nobody reads it signed out or asks for someone else's.",
      ],
    ],
  },
  B04: { checks: [['home', "Company-wide events, meetings I attend and my own teams' schedules."]] },
  B06: {
    checks: [
      [
        'home',
        'Without a policy an administrator opens its settings from here. Everyone else is told whom to ask.',
      ],
    ],
  },
  B08: { checks: [['account', '관리 권한이 필요해요']] },
  C01: {
    checks: [['address-book', 'A search covers the whole company and clearing it returns to the team.']],
  },
  C02: { checks: [['office', 'Two people with one name are told apart by their team']] },
  C05: { checks: [['my-profile', "It reaches my menu and a colleague's open list without a reload."]] },
  C06: { checks: [['presence', 'An expired choice falls back to the automatic state.']] },
  C07: { checks: [['address-book', 'The green dot in chats: on from clock-in to clock-out']] },
  C08: { checks: [['presence', 'Approved leave shows only "leave": no type, reason or period.']] },
  C09: {
    checks: [
      ['former-names', 'Neither can be chosen, and another company or a signed-out browser learns nothing.'],
    ],
  },
  C10: { checks: [['my-profile', 'An admin takes the photo down, and the change history keeps it.']] },
  D04: { checks: [['room-menu', 'A group without a name shows the other participants to each person.']] },
  D05: {
    checks: [['room-menu', 'A rename made from an older version is refused and leaves the newer name.']],
  },
  D07: { checks: [['workspace', "toContainText('수정됨')"]] },
  D08: { checks: [['workspace', '삭제된 메시지예요.']] },
  D09: { checks: [['boundaries', 'Only the sender edits text.']] },
  D10: { checks: [['message-forward', "Forwarding copies the text only, as the forwarder's own message."]] },
  D11: {
    checks: [
      ['message-forward', 'rooms the forwarder is not in and attachments are refused; nothing is sent.'],
    ],
  },
  D12: { checks: [['room-menu', 'mentionIds, [yunId]']] },
  D13: { checks: [['layout', '참여자 10명 이상인 방에서만 @모두를 보내기 전에 묻는다.']] },
  D14: { checks: [['room-menu', 'Removing a name removes the call and the inbox shows a plain message']] },
  D15: { checks: [['room-notices', 'Taking it down needs no confirmation; it stays as a past notice.']] },
  D16: { checks: [['room-notices', 'Editing: only the current notice, with the version the editor saw.']] },
  D17: { checks: [['invitations', 'Earlier messages, attachments, task sources and quotes stay closed.']] },
  D18: {
    checks: [['invitations', 'In a direct room the history stays with two people and a new group starts.']],
  },
  D19: {
    checks: [
      ['room-menu', 'Leaving a group: refused for outsiders, tells the others and hides the history.'],
    ],
    rest: true,
  },
  D20: {
    checks: [['room-menu', 'A direct room has no leaving: it is hidden for me only, keeping the history.']],
  },
  D21: {
    checks: [
      ['room-menu', "Pin and alerts are personal and the room's alert setting decides message notices."],
    ],
    rest: true,
  },
  D22: {
    checks: [
      ['room-menu', '이윤서 hears only mentions and is called; 박솔 hears everything as a plain message.'],
    ],
  },
  D23: { checks: [['workspace', 'A search hit jumps to the original.']] },
  D25: { checks: [['boundaries', 'comes back as a download with the same bytes.']] },
  D26: { checks: [['chat-images', '다섯 개를 넘긴 파일은 이유와 함께 남는다.']] },
  D27: {
    checks: [
      ['boundaries', 'A program is refused under any name and inside a ZIP, and nobody can download it.'],
    ],
  },
  D28: { checks: [['layout', "getByRole('toolbar', { name: '캡처 편집' })"]] },
  E01: { checks: [['mail', '{ unread: 1, drafts: 0 }']] },
  E02: { checks: [['mail', "Nobody but the sender's sent copy says there was a blind copy"]] },
  E03: {
    checks: [
      ['mail-compose', "toHaveValue('Re: 시안 문의')"],
      ['mail-compose', "assert.equal(mail.subject, 'Fwd: 시안 문의')"],
      ['mail-compose', "assert.ok(!all.includes('박솔') && !all.includes(address('sol')), name)"],
    ],
  },
  E05: {
    checks: [['mail-compose', 'The second of two tabs learns that the mail changed; the first text stays.']],
  },
  E06: { checks: [['mail-compose', 'Pressing twice sends once, and the sending can be taken back.']] },
  E08: { checks: [['mail-compose', 'Together at most 25MB and 20 files.']] },
  E09: {
    checks: [['mail', 'Outside addresses and unknown colleagues fail visibly; the rest is still delivered.']],
  },
  E10: {
    checks: [
      ['mail', 'Search reads the subject, text and people literally, in every folder of this person only.'],
    ],
  },
  E11: {
    checks: [
      ['mail', "Moving one's own copy leaves the others; a written mail never becomes a received one."],
    ],
  },
  E12: { checks: [['mail', 'Each can be repeated, and a mail returns to where it was.']] },
  E13: { checks: [['mail-box', 'Nothing may run, load, navigate or read the product.']] },
  E14: { checks: [['mail', "Another person's or company's mail id opens and changes nothing"]] },
  E15: { checks: [['mail-compose', "After 30 days the trash deletes itself: only that person's copy"]] },
  F03: { checks: [['board', 'The line shows where the card lands, also below the last one.']] },
  F06: {
    checks: [
      ['board', 'The calendar stays on its date when a task moves to another month or loses its date.'],
    ],
  },
  F07: {
    checks: [
      ['board', 'The calendar stays on its date when a task moves to another month or loses its date.'],
    ],
  },
  F09: { checks: [['board', 'An unfinished task past its date says for how long, like home.']] },
  F10: {
    checks: [['edit-conflicts', 'Different fields: one press saves both edits, with the usual message.']],
  },
  F11: { checks: [['board', "{ status: 'done' }, task.etag, 403"]] },
  F13: { checks: [['board', "project.replace(' ', '  ')"]] },
  F14: { checks: [['board', 'Saving keeps the filters, even when the task no longer fits them.']] },
  F15: { checks: [['board', 'assert.ok(cancelled.cancelledAt)']] },
  G01: {
    checks: [
      ['company-calendar', 'A parent as an explicit audience includes current descendants, not siblings.'],
    ],
  },
  G02: { checks: [['layout', '박솔님은 공개 대상이 아니어서 이 일정을 볼 수 없어요.']], rest: true },
  G04: {
    checks: [['company-calendar', 'any member creates; only the author or an admin edits or cancels.']],
  },
  G05: { checks: [['company-calendar', '회사 행사: admins only.']] },
  G06: {
    checks: [
      [
        'company-calendar',
        'An approved absence of a member in another team appears for everyone, without type or reason.',
      ],
    ],
  },
  G07: {
    checks: [
      ['holidays', "The same days on everyone's calendar, in red with their names, without a reload."],
    ],
  },
  H03: { checks: [['drive', "'회의록 (1).pdf'"]] },
  H05: {
    checks: [
      ['drive', "'WEBP'"],
      ['drive', '`/drive/files/${first.id}/preview`, 404'],
    ],
  },
  H09: { checks: [['drive', 'assert.equal((await ra.restore(again)).parentId, null)']], rest: true },
  H11: { checks: [['drive', 'Programs and macro documents, also renamed ones.']] },
  H12: { checks: [['drive', "'DRIVE_FULL'"]] },
  H13: { checks: [['drive', "{ status: 'departed', handoverId: leader.id }"]] },
  H14: { checks: [['drive', '`/drive/files/${first.id}/preview`, 404']] },
  I02: { checks: [['home', "Promise.all([1, 2].map(() => member.post('/me/shifts'"]] },
  I04: {
    checks: [
      ['overtime.test', '10분 넘게 일찍 퇴근하면 조퇴'],
      ['overtime.test', "assert.deepEqual(marks(record('09:10', '18:00')), {})"],
      ['overtime.test', "marks(record('09:11', '18:00')), { late: true }"],
    ],
  },
  I05: { checks: [['overtime', '09:03 ~ 14:00 · 오후 반차']] },
  I06: { checks: [['home', 'A forgotten clock-out neither blocks today nor counts as working.']] },
  I07: { checks: [['missed-shifts', 'Approved leave answers its day, down to an hour.']] },
  I08: { checks: [['missed-shifts', "The team's own lead first."]] },
  I09: {
    checks: [['home', 'The row leaves the list while HR decides and returns after a refusal.']],
    rest: true,
  },
  I10: {
    checks: [
      [
        'staff',
        'While at work only the clock-in is asked for, and the clock-out recorded meanwhile is kept.',
      ],
    ],
  },
  I11: { checks: [['missed-shifts', "the lead's own goes there too."]] },
  I12: { checks: [['overtime', 'Only the approved part counts and the times stay as recorded.']] },
  I13: { checks: [['overtime', 'Never more than the record.']] },
  I14: { checks: [['overtime', 'a day off counts from the first minute.']] },
  I15: {
    checks: [
      [
        'missed-shifts',
        "The people who settle attendance: last week's list, one reminder a day, and filling a record in.",
      ],
    ],
  },
  I16: { checks: [['missed-shifts', 'One reminder a day for each person, whoever sends it.']] },
  I17: {
    checks: [['worklog', 'HR of one team sees that team and nothing of the others, not even in a total.']],
  },
  I18: {
    checks: [['attendance-network', 'Both screens say why under the button and keep the shift running.']],
  },
  I19: {
    checks: [
      ['attendance-network', 'Turned on in the middle of a shift, it holds for that shift from then on.'],
    ],
  },
  I20: { checks: [['attendance-network', 'From outside that address it asks first.']] },
  I21: { checks: [['rule-limits', 'The last minute a flexible day may start in still counts.']] },
  I22: { checks: [['home', 'A long night shift past midnight is still in progress and ends normally.']] },
  I23: { checks: [['auto-clock-out', 'The time comes without a press. Whoever looks first writes it down']] },
  I24: { checks: [['auto-clock-out', 'Afternoon leave ends the day when it begins.']] },
  J02: { checks: [['business', "unit: 'quarterDay'"]] },
  J03: {
    checks: [
      ['holidays', 'Friday to Wednesday over 설날: the weekend, 월 and the substitute 화 are all off.'],
    ],
  },
  J04: { checks: [['business', "'INSUFFICIENT_BALANCE'"]] },
  J06: { checks: [['business', 'The type of leave decides whether a file is needed.']] },
  J07: { checks: [['business', "await act(employee, nightDoc, 'withdraw')"]], rest: true },
  J09: { checks: [['business', 'Whoever cancels their own leave gets none.']] },
  J10: { checks: [['business', 'unless it began before the decision.']] },
  J11: { checks: [['business', 'An approved leave moves only when its new dates are approved.']] },
  J12: { checks: [['business', 'The rejected change says so too']] },
  J13: { checks: [['business', "yes(grown, 409), 'INSUFFICIENT_BALANCE'"]] },
  J15: { checks: [['leave-ledger', "'CARRY_CONFLICT'"]] },
  J16: { checks: [['business', "entry(initial, 'grant', 720), 403"]] },
  J17: { checks: [['leave-ledger', 'The current period is granted all the same, once.']] },
  J18: { checks: [['rule-limits', 'What was carried into it can be used for twenty more.']] },
  J19: {
    checks: [
      [
        'leave-ledger',
        'Leave in the next period takes from what that period will bring, and the current one keeps its own.',
      ],
    ],
  },
  J20: { checks: [['leave-ledger', 'Back and forth: nothing is lost, given twice or posted again.']] },
  K04: { checks: [['office', '재기안한 문서']], rest: true },
  K06: { checks: [['business', "['approved', 'withdrawn'].includes(winner.state)"]] },
  K08: { checks: [['approve-together', 'Documents answered for someone away say so and carry the grant.']] },
  K09: {
    checks: [
      ['rule-limits', 'The right ends with its time, also for a document that was already on the screen.'],
    ],
  },
  K10: { checks: [['rule-limits', 'Two delegations may not cover the same documents at the same time.']] },
  K11: {
    checks: [
      [
        'amount-route',
        "Someone on the company's amount route files a document of that amount: the others approve it.",
      ],
    ],
  },
  K12: { checks: [['form-route', 'The main team first, past a team without a lead, two at most.']] },
  K13: {
    checks: [
      ['form-route', 'Several leads of one team settle nothing, even when the author is one of them.'],
    ],
  },
  K14: {
    checks: [
      ['form-route', 'The lead changed after the review: the old route is refused and nothing is filed.'],
    ],
  },
  K16: { checks: [['approval-forms', 'A required item blocks the route preview and submission.']] },
  K17: { checks: [['approval-forms', 'Editing the form never changes the submitted document.']] },
  K18: { checks: [['recovery', 'Even a failed POST must leave a recoverable copy.']] },
  K19: { checks: [['approve-together', 'is named with the reason, and the others go through.']] },
  K20: { checks: [['business', "'approverSuspended'"]], rest: true },
  L02: { checks: [['inbox-pages', "'모두 읽음' still cover"]] },
  L03: {
    checks: [['inbox-pages', 'The next refresh closes what this person may no longer see.']],
    rest: true,
  },
  L05: {
    checks: [['notifications', 'A stale browser flag cannot override this device after the first save.']],
  },
  L06: {
    checks: [
      ['notification-delivery', 'No preference, subscription, or device is required for a deadline notice.'],
    ],
  },
  L09: { checks: [['../../apps/desktop/smoke', '숨은 동안 알림']], apps: ['windows'] },
  L14: {
    checks: [
      ['notifications', 'A device can opt out of every push without removing notices on this account.'],
    ],
  },
  L15: { checks: [['notification-delivery', 'a plain group message does not.']] },
  L16: { checks: [['notification-delivery', "quiet('2026-12-13T13:00:00Z'), true"]] },
  L18: { checks: [['notification-delivery', 'New mail is pushed without its sender or text']] },
  L21: {
    checks: [
      [
        'notification-delivery',
        'Signing out, a changed permission and another person on the same browser each stop what was waiting.',
      ],
    ],
  },
  L22: {
    checks: [
      [
        'notification-delivery',
        'Signing out, a changed permission and another person on the same browser each stop what was waiting.',
      ],
    ],
  },
  L24: { checks: [['notification-delivery', "Error('removed app')"]] },
  L25: { checks: [['notifications', 'Exercise the real service worker registration and settings API.']] },
  M01: { checks: [['preferences', "await button('기기 설정', dialog).click()"]], rest: true },
  M03: { checks: [['menu-order', 'The PC and the phone keep their own order']] },
  M04: { checks: [['preferences', "toHaveValue('한 줄\\n')"]] },
  N01: { checks: [['company-logo', 'The page and the shell around it follow at once.']] },
  N03: { checks: [['holidays', 'Every member sees the same days.']] },
  N04: { checks: [['team-order', 'Both levels change in one request. The branch follows its parent.']] },
  N05: {
    checks: [
      [
        'member-groups',
        'Address book: the group filters the list and starts a group chat with the existing flow.',
      ],
    ],
  },
  N06: {
    checks: [['catalog', 'Ordinary members can read the lists for their own forms but not the counts.']],
  },
  N07: {
    checks: [['catalog', 'Without a number the company gives the next free one, also within one batch.']],
  },
  N08: { checks: [['catalog', 'The duplicate is found at the last insert. Roll back both accounts']] },
  N12: {
    checks: [['work-history', 'Handing over the work of someone who leaves is recorded on each task.']],
  },
  N13: {
    checks: [['admin-updates', 'Nothing can be changed after a departure, so that row alone does not open.']],
  },
  N14: { checks: [['managed-accounts', "'SUCCESSOR_NOT_READY'"]] },
  N15: {
    checks: [['admin-updates', 'My own window has my teams and roles, and nothing that would lock me out.']],
  },
  N16: { checks: [['company-logo', "Another administrator's change in between is kept."]] },
  N17: { checks: [['business', '!row.reason && !row.rules']] },
  O01: {
    checks: [
      [
        'first-policies',
        'Leave and approval start from the usual choices, and publishing them asks for nothing more.',
      ],
    ],
  },
  O03: {
    checks: [
      ['first-policies', "'POLICY_DATE_PAST'"],
      ['leave-ledger', 'An announced change of the policy counts from its day.'],
    ],
    rest: true,
  },
  O05: {
    checks: [
      [
        'first-policies',
        'An account can not hold two teams that each have a policy of their own, issued or moved.',
      ],
    ],
  },
  O06: {
    checks: [
      [
        'auto-clock-out',
        'A changed policy leaves yesterday alone, and the open shift still ends as it was told.',
      ],
    ],
    rest: true,
  },
  O08: {
    checks: [['approval-forms', 'The form owner fits the forms to the company before switching them on.']],
  },
  O09: { checks: [['form-owner', 'Other administrators only read. Neither may appoint anyone.']] },
  P01: {
    checks: [['catalog', 'Without a number the company gives the next free one, also within one batch.']],
  },
  P02: { checks: [['staff', "c.field === 'position').before, created.position"]], rest: true },
  P03: { checks: [['edit-conflicts', "HR records: the history keeps both people's changes."]] },
  P04: { checks: [['staff', "['scheduled', 'active', 'superseded']"]] },
  P06: { checks: [['staff', "blocked.state, 'rejected'"]] },
  P07: {
    checks: [
      ['staff', 'An administrator without that right sees no people menu, even through a correction link.'],
    ],
  },
  Q01: {
    checks: [
      ['operator-otp', 'A recovery code works once and keeps the old app until the new one is saved.'],
    ],
  },
  Q02: { checks: [['access', 'initial.tenantId, company.id']] },
  Q03: { checks: [['rule-limits', 'A company is open to the operator for ten minutes']] },
  Q04: { checks: [['access', 'Access to one company confirms nothing for another']] },
  Q07: { checks: [['access', "reason: '비밀번호 분실'"]] },
  Q08: {
    checks: [
      ['access', "The operator's own history keeps every action with its reason, and only what they did."],
    ],
  },
  R01: {
    checks: [['my-profile', "await outsider.get('/member-photos/' + saved.photoId, 404), 'NOT_FOUND'"]],
    rest: true,
  },
  R03: { checks: [['access', "'/admin/overview', 403, scoped"]] },
  R04: { checks: [['presence', 'other company receives no event']] },
  R05: { checks: [['holidays', 'another company keeps its own days']] },
  S01: {
    checks: [
      ['../../apps/desktop/smoke', "await admin.read('location.href'), address, '보던 주소로 돌아간다'"],
    ],
    apps: ['windows'],
  },
  S07: {
    checks: [['../../apps/desktop/smoke', "await readFile(join(downloads, name), 'utf8'), 'mingle'"]],
    apps: ['windows'],
  },
  S08: { checks: [['../../apps/desktop/smoke', '외부 링크는 기본 브라우저에서 연다']], apps: ['windows'] },
  S09: {
    checks: [['../../apps/desktop/smoke', '알림을 켠 앱은 창을 닫아도 계속 실행되고']],
    apps: ['windows'],
  },
  S10: { checks: [['../../apps/desktop/smoke', '서명이나 버전이 맞지 않으면 거부한다']] },
  S11: {
    checks: [['../../.github/workflows/windows.yml', 'Build the installer, install it and remove it']],
    apps: ['windows'],
  },
}
// biome-ignore-end lint/suspicious/noTemplateCurlyInString: quotes the code of a check
