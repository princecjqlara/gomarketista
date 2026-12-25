import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  at,
  day,
  dateKey,
  minute,
  hour,
  pathOf,
  interest,
  stageOf,
  adReport,
  firstConfirmations,
  meetingTasks,
  attentionReason,
} from '../shared.js'
import { initial, contact } from '../server/seed.js'
process.env.MARKETISTA_DATA = mkdtempSync(join(tmpdir(), 'marketista-audit-'))
for (const k of ['DATABASE_URL', 'NODE_ENV', 'VERCEL', 'OPENROUTER_API_KEY'])
  delete process.env[k]
const { id, transaction } = await import('../server/store.js')
const { snapshot, action, publicBooking } =
  await import('../server/workspace.js')
const {
  reserve,
  decide,
  allowed,
  eligible,
  slots,
  plan,
  tick,
  recheck,
  outgoing,
} = await import('../server/engine.js')
const { inbound, answer, retrieve } = await import('../server/assistant.js')
function fixture() {
  const s = initial(true, id)
  const now = at(dateKey(), '10:00')
  const l = contact(id(), 'p0', 'New inquiry', now, id)
  l.owner = 'u1'
  s.leads = [l]
  s.bookings = []
  s.payments = []
  s.tick = now
  const [head, leader, staff] = s.users
  const update = (u, x) => action(s, {}, u, x)
  return { s, l, p: s.pages[0], head, leader, staff, now, update }
}
test('opening a stale reservation rotates once, closes an exhausted offer and clears the old alert on rebooking', (t) => {
  const { s, l, now, staff, leader } = fixture()
  let clock = now
  t.mock.method(Date, 'now', () => clock)
  for (const u of s.users) if (u !== leader && u !== staff) u.days = []
  const b = reserve(s, l, slots(s, l, now)[0], now)
  clock = b.deadline
  const view = () => publicBooking(s, { action: 'view', token: l.token })
  assert.equal(view().booking.status, 'Pending')
  assert.equal(b.host, staff.id)
  view()
  assert.equal(b.attempted.length, 2)
  clock = b.deadline
  assert.equal(view().booking.status, 'Reschedule')
  assert.equal(l.owner, '')
  assert.equal(meetingTasks(s.bookings, clock).length, 1)
  const next = reserve(s, l, slots(s, l, clock)[0], clock)
  assert.equal(b.status, 'Rescheduled')
  assert.deepEqual(meetingTasks(s.bookings, clock), [next])
  decide(s, next, 'accept', clock)
  assert.equal(meetingTasks(s.bookings, clock).length, 0)
  assert.deepEqual(meetingTasks(s.bookings, next.end), [next])
  decide(s, next, 'Attended', next.end)
  assert.equal(meetingTasks(s.bookings, next.end).length, 0)
})
test('the first confirmation counts once across days and uncertain delivery requires a manual check', () => {
  const { l, now } = fixture()
  const booked = { page: l.page, lead: l.id, confirmedAt: now }
  assert.deepEqual(
    firstConfirmations([{ ...booked, confirmedAt: now + day }, booked]),
    [{ lead: l.id, page: l.page, created: now }],
  )
  const m = { by: 'Calendar', delivery: 'Sending', at: now, booking: 'b' }
  l.messages.push(m)
  assert.equal(attentionReason(l, now), '')
  assert.match(attentionReason(l, now + 2 * minute), /uncertain/)
  m.delivery = 'Failed 400'
  assert.match(attentionReason(l), /undelivered/)
  m.delivery = 'Window closed'
  assert.match(attentionReason(l), /blocked/)
  l.mode = 'Stopped'
  assert.equal(attentionReason(l), '')
})
test('stale duration cannot silently change the length selected at checkout', (t) => {
  const { s, l, p, now } = fixture()
  t.mock.method(Date, 'now', () => now)
  l.answers = { ads: 'None', budget: '500', goal: 'Sales', business: 'Cafe' }
  const form = {
    action: 'book',
    token: l.token,
    time: slots(s, l, now)[0],
    rev: l.rev,
    retryKey: id(),
    duration: p.duration,
  }
  p.duration += 15
  assert.throws(() => publicBooking(s, form), { status: 409 })
  assert.equal(s.bookings.length, 0)
})
test('tomorrow coverage considers the whole calendar and staff promoted to leader must opt in again', async (t) => {
  const { s, l, now, leader, staff, head, update } = fixture()
  t.mock.method(Date, 'now', () => now)
  leader.cap = 1
  const coverage = () =>
    snapshot(s, head).users.find((u) => u.id === leader.id).openPages
  assert.deepEqual(coverage(), ['p0', 'p1'])
  const b = reserve(s, l, slots(s, l, now)[0], now)
  assert.deepEqual(coverage(), [])
  decide(s, b, 'cancel', now)
  assert.deepEqual(coverage(), ['p0', 'p1'])
  leader.end = '09:15'
  assert.deepEqual(coverage(), [])
  staff.optIn = true
  await update(head, {
    ...staff,
    user: staff.id,
    role: 'Team Leader',
    action: 'member',
  })
  assert.equal(staff.optIn, false)
  staff.pages = []
  staff.role = 'Staff'
  await assert.rejects(
    update(leader, { action: 'suspend', user: staff.id, reason: 'No access' }),
    { status: 403 },
  )
})
test('changing Page duration cannot shorten a pending hold or make a short replacement shift eligible', (t) => {
  const { s, l, now, p, leader } = fixture()
  t.mock.method(Date, 'now', () => now)
  p.duration = 60
  const b = reserve(s, l, slots(s, l, now)[0], now)
  p.duration = 10
  leader.end = '09:30'
  assert.equal(
    publicBooking(s, { action: 'view', token: l.token }).booking.duration,
    60,
  )
  assert.throws(() => decide(s, b, 'accept', now), { status: 409 })
  const revision = l.rev
  recheck(s, now)
  assert.notEqual(b.host, leader.id)
  assert.ok(l.rev > revision)
  assert.equal(b.end - b.start, 60 * minute)
  decide(s, b, 'accept', now)
  decide(s, b, 'Attended', b.start)
  assert(
    !eligible(s, s.pages[1], b.start + 30 * minute).some(
      (u) => u.id === b.host,
    ),
  )
})
test('no-show prompts share payment, contact frequency and quiet-hour rules with sales follow-ups', () => {
  for (const rule of [
    'Pending',
    'Verified',
    'quiet',
    'Unknown',
    'Sending',
    'Human',
    'allowed',
  ]) {
    const { s, l, now } = fixture()
    const b = reserve(s, l, slots(s, l, now)[0], now)
    decide(s, b, 'accept', now)
    const outcome = b.start + (rule === 'quiet' ? 12 * hour : 10 * minute)
    l.window = outcome + day
    if (['Pending', 'Verified'].includes(rule))
      s.payments = [{ lead: l.id, state: rule }]
    if (['Unknown', 'Sending'].includes(rule))
      l.messages.push({ kind: 'nudge', delivery: rule, at: outcome - minute })
    if (rule === 'Human') l.mode = 'Human'
    decide(s, b, 'No-show', outcome)
    assert.equal(
      l.messages.some((m) => m.kind === 'no-show'),
      rule === 'allowed',
      rule,
    )
  }
})
test('manual replies lose permission after a handoff and queued prompts expire at quiet hours or on a price change', async (t) => {
  const { s, l, p, now, update, staff } = fixture()
  const late = now + 10 * hour - minute
  t.mock.method(Date, 'now', () => late)
  await update(staff, { action: 'reply', lead: l.id, text: 'Hello po' })
  const reply = l.messages.at(-1)
  assert(allowed(s, l, reply, late))
  l.owner = 'u2'
  assert(!allowed(s, l, reply, late))
  l.mode = 'Active'
  const prompt = outgoing(s, l, 'Continue?', true, 'Assistant', 'nudge')
  assert(allowed(s, l, prompt, late))
  assert(!allowed(s, l, prompt, late + minute))
  p.published = late
  assert(!allowed(s, l, prompt, late))
})
test('chat separates requests for an appointment from ad goals, accepts yes, and respects changed answers', async () => {
  const { s, l, update, staff } = fixture()
  inbound(s, l, 'Can I book an appointment?')
  assert(!l.answers.goal)
  l.messages.push({
    by: 'Assistant',
    delivery: 'Local',
    text: 'May running Facebook ads na po ba kayo?',
  })
  inbound(s, l, 'Opo')
  assert.equal(l.answers.ads, 'Already running')
  inbound(s, l, 'Kunin ko Starter')
  inbound(s, l, 'I choose Growth')
  inbound(s, l, 'Kunin ko Starter')
  assert.equal(l.answers.preference, 'Starter')
  inbound(s, l, 'Ayaw ko ng Starter')
  assert.equal(l.answers.preference, undefined)
  assert.equal(l.scores.Starter, undefined)
  await update(staff, {
    action: 'profile',
    lead: l.id,
    rev: l.rev,
    answers: { ads: '' },
  })
  assert(!l.answers.ads)
})
test('lost status is blocked during a live booking or payment and reversal puts the conversation on human review', async () => {
  const { s, l, now, staff, update, head } = fixture()
  const b = reserve(s, l, slots(s, l, now)[0], now)
  const lost = () =>
    update(head, {
      action: 'profile',
      lead: l.id,
      rev: l.rev,
      lost: 'Unreachable',
    })
  await assert.rejects(lost(), { status: 409 })
  decide(s, b, 'cancel', now)
  const r = {
    id: 'proof',
    lead: l.id,
    seller: staff.id,
    sample: true,
    state: 'Pending',
    paidAt: now,
  }
  s.payments = [r]
  await assert.rejects(lost(), { status: 409 })
  const review = (state) =>
    update(head, {
      action: 'review',
      payment: r.id,
      state,
      reason: state + ' by reviewer',
    })
  await review('Verified')
  await assert.rejects(lost(), { status: 409 })
  await review('Reversed')
  assert.equal(r.priorReview.reason, 'Verified by reviewer')
  assert.equal(l.mode, 'Human')
  assert(!inbound(s, l, 'Magkano po?'))
  assert.equal(l.jobs.length, 0)
})
test('ad performance separates attendance, repeat payments, incomplete spend, loss reasons and open quiz stages', () => {
  const { s, now } = fixture()
  const dates = [dateKey(now - day), dateKey(now)]
  const lead = (key) => ({ ...contact(key, 'p0', 'Test', now, id), ad: 'A' })
  s.leads = ['buyer', 'prepaid', 'open', 'quiz', 'ready', 'lost', 'lost2'].map(
    lead,
  )
  s.leads[2].viewed = now
  s.leads[3].interaction = now
  s.leads[4].interaction = now
  s.leads[4].answers = {
    business: 'Cafe',
    goal: 'Leads',
    budget: '500',
    ads: 'None',
  }
  s.leads[5].lost = ' Budget '
  s.leads[6].lost = 'budget'
  s.bookings = ['buyer', 'prepaid'].map((lead) => ({
    lead,
    confirmedAt: now + 1,
    status: 'Attended',
    outcomeAt: now + 3,
  }))
  const payment = (lead, amount, offset, state = 'Verified') => ({
    lead,
    amount,
    state,
    paidAt: now + offset,
  })
  s.payments = [
    payment('buyer', 100, 5),
    payment('buyer', 50, 4),
    payment('prepaid', 200, 0),
    payment('quiz', 100, 0, 'Reversed'),
  ]
  s.spend = [{ page: 'p0', ad: 'A', date: dates[0], amount: 70 }]
  const early = adReport(s, dates).entries[0]
  for (const k of ['perLead', 'perBooking', 'perBuyer', 'roas'])
    assert.equal(early[k], null)
  s.spend.push({ ...s.spend[0], date: dates[1] })
  const {
    entries: [r],
    lost,
    progress,
  } = adReport(s, dates)
  assert.deepEqual(
    [r.direct, r.after, r.afterAttendance, r.total],
    [1, 1, 1, 350],
  )
  assert.deepEqual(
    [r.perLead, r.perBooking, r.perBuyer, r.roas],
    [20, 70, 70, 2.5],
  )
  assert.deepEqual(progress, { opened: 1, started: 1, ready: 1, reserved: 2 })
  assert.deepEqual(lost, [['budget', 2]])
  s.bookings[0].outcomeAt = now + 6
  assert.equal(adReport(s, dates).entries[0].afterAttendance, 0)
})
test('changing Page team removes stale grants, budget visibility and write access', async () => {
  const { s, l, p, staff, leader, update } = fixture()
  assert.equal(snapshot(s, staff).leads.length, 1)
  assert.equal(snapshot(s, leader).pages[0].budget, undefined)
  p.team = 'Other'
  for (const u of [staff, leader]) {
    assert.equal(snapshot(s, u).leads.length, 0)
    assert(!snapshot(s, u).pages.some((v) => v.id === p.id))
    await assert.rejects(
      update(u, { action: 'new', page: p.id, name: 'Other' }),
    )
    await assert.rejects(
      update(u, {
        action: 'profile',
        lead: l.id,
        rev: l.rev,
        answers: { goal: 'edit' },
      }),
    )
  }
})
test('moving a Page revokes grants even after moving back and hides a revoked host link', async (t) => {
  const { s, l, now, head, leader, staff, p, update } = fixture()
  let time = now
  t.mock.method(Date, 'now', () => time)
  const b = reserve(s, l, slots(s, l, now)[0], now)
  decide(s, b, 'accept', now)
  time = b.start
  const view = () => publicBooking(s, { action: 'view', token: l.token })
  assert.ok(view().booking.link)
  const move = (team) =>
    update(head, {
      ...p,
      team,
      page: p.id,
      action: 'settings',
      reminders: '60',
    })
  await move('Another team')
  assert.equal(view().booking.link, undefined)
  await move('Sales')
  for (const u of [staff, leader]) {
    assert.equal(u.pages.includes(p.id), false)
    assert.ok(u.pages.includes('p1'))
    assert.equal(snapshot(s, u).leads.length, 0)
  }
})
test('a partial manager sees availability without the private meeting link, email, breaks or suspension reason', () => {
  const { s, leader, staff, head } = fixture()
  leader.pages = ['p0']
  staff.breaks = [{ date: '', start: '12:00', end: '13:00' }]
  staff.suspended = 'Private details'
  const visible = (u) => snapshot(s, u).users.find((v) => v.id === staff.id)
  const v = visible(leader)
  assert.deepEqual(v.pages, ['p0'])
  assert.equal(v.hasLink, true)
  assert.equal(v.link, undefined)
  assert.equal(v.email, undefined)
  assert.equal(v.breaks, undefined)
  assert.equal(v.suspended, 'Suspended')
  assert.equal(visible(head).email, staff.email)
  assert.equal(visible(staff).link, staff.link)
  leader.pages.push('p1')
  assert.equal(visible(leader).link, staff.link)
})
test('a stale Head form cannot undo newer Page assignments', async () => {
  const { staff, head, update } = fixture()
  const form = {
    ...staff,
    action: 'member',
    user: staff.id,
    expectedPages: [...staff.pages],
  }
  staff.pages = ['p1']
  await assert.rejects(update(head, form), { status: 409 })
  assert.deepEqual(staff.pages, ['p1'])
})
test('checks calendar dates, whole-minute timing, spend attribution and late scheduler status', async (t) => {
  const { s, p, head, now, update } = fixture()
  t.mock.method(Date, 'now', () => now)
  s.tick = now - 111000
  assert.equal(snapshot(s, head).schedulerLate, true)
  tick(s, now)
  assert.equal(snapshot(s, head).schedulerLate, false)
  const settings = { ...p, page: p.id, action: 'settings', reminders: '30' }
  await assert.rejects(update(head, { ...settings, step: 10.1 }), {
    status: 400,
  })
  await assert.rejects(update(head, { ...settings, open: ['09:00'] }), {
    status: 400,
  })
  const spend = {
    page: p.id,
    action: 'spend',
    ad: 'ad',
    date: dateKey(now),
    amount: '129.99',
  }
  await assert.rejects(
    update(head, { ...spend, date: dateKey(now - day) + 'x' }),
    { status: 400 },
  )
  s.spend = [{ ...spend, source: 'Meta', amount: 100 }]
  await update(head, spend)
  assert.equal(s.spend[0].source, 'Manual')
  assert.equal(s.spend[0].amount, 129.99)
})
test('one visible landing prompts once, respects the window and yields to quiz progress', (t) => {
  const { s, l, now } = fixture()
  let clock = now
  t.mock.method(Date, 'now', () => clock)
  plan(l)
  const windowEnd = l.window
  const view = { token: l.token, action: 'view' }
  publicBooking(s, view)
  assert(!l.viewed)
  view.visible = true
  publicBooking(s, view)
  clock += 10 * minute
  publicBooking(s, view)
  assert.equal(l.viewed, now)
  assert(!l.interaction)
  assert.equal(l.window, windowEnd)
  assert.deepEqual(
    l.jobs.filter((j) => ['unopened', 'landing'].includes(j.type)),
    [{ type: 'landing', due: now + 30 * minute }],
  )
  const started = structuredClone(s)
  publicBooking(started, { token: l.token, action: 'start' })
  assert(!started.leads[0].jobs.some((j) => j.type === 'landing'))
  assert.equal(started.leads[0].jobs[0].due, clock + 30 * minute)
  clock = now + 30 * minute
  s.tick = clock - 30000
  const closed = structuredClone(s)
  closed.leads[0].window = clock
  tick(closed, clock)
  assert.equal(closed.leads[0].messages.length, 0)
  tick(s, clock)
  publicBooking(s, view)
  tick(s, clock + minute)
  assert.equal(l.messages.length, 1)
  assert.match(l.messages[0].text, /Tuloy po ba natin ang booking/)
  assert.equal(l.messages[0].card, true)
  assert(!l.jobs.some((j) => j.type === 'landing'))
})
test('stale staff form cannot overwrite corrected customer details', async () => {
  const { l, s, staff, update } = fixture()
  const edit = {
    action: 'profile',
    lead: l.id,
    rev: l.rev,
    answers: { budget: 'Old' },
  }
  inbound(s, l, 'budget: 700 per day')
  await assert.rejects(update(staff, edit), { status: 409 })
  assert.equal(l.answers.budget, '700 per day')
  await update(staff, {
    ...edit,
    rev: l.rev,
    answers: { budget: '₱800/day' },
    note: 'Client corrected the amount',
  })
  assert.equal(l.sources.budget.from, staff.name)
  assert.equal(l.history.length, 1)
})
test('one host cannot be booked over a buffer on another Page, cap and shifts apply', () => {
  const { s, l, now, leader } = fixture()
  const t = slots(s, l, now)[0],
    b = reserve(s, l, t, now)
  assert.equal(b.host, leader.id)
  assert(!eligible(s, s.pages[1], t + 30 * minute).includes(leader))
  assert(eligible(s, s.pages[1], t + 40 * minute).includes(leader))
  leader.cap = 1
  assert(!eligible(s, s.pages[1], t + hour).includes(leader))
  leader.cap = 4
  leader.optIn = false
  assert(!eligible(s, s.pages[1], t + hour).includes(leader))
  leader.optIn = true
  leader.end = '10:00'
  assert(!eligible(s, s.pages[1], t + hour).includes(leader))
})
test('a customer can replace their own slot even when the only host has reached the daily cap', () => {
  const { s, l, now, leader } = fixture()
  for (const u of s.users) if (u !== leader) u.days = []
  leader.cap = 1
  const [first, second] = slots(s, l, now)
  const old = reserve(s, l, first, now)
  decide(s, old, 'accept', now)
  assert.equal(eligible(s, s.pages[0], second).length, 0)
  assert.ok(slots(s, l, now).includes(second))
  const next = reserve(s, l, second, now)
  assert.equal(next.host, leader.id)
  assert.equal(old.status, 'Protected')
  assert.equal(next.status, 'Pending')
  decide(s, next, 'accept', now)
  assert.equal(old.status, 'Rescheduled')
})
test('an in-progress meeting cannot be changed and its join link disappears when it ends', (t) => {
  const { s, l, now } = fixture()
  const b = reserve(s, l, slots(s, l, now)[0], now)
  decide(s, b, 'accept', now)
  let clock = b.start
  t.mock.method(Date, 'now', () => clock)
  const view = { token: l.token, action: 'view' }
  const result = publicBooking(s, view)
  assert(result.booking.link)
  assert.equal(result.slots.length, 0)
  for (const action of ['cancel', 'rsvp'])
    assert.throws(
      () =>
        publicBooking(s, {
          ...view,
          action,
          booking: b.id,
          version: b.version,
        }),
      { status: 409 },
    )
  assert.throws(() => decide(s, b, 'decline'), { status: 409 })
  clock = b.end
  assert.equal(publicBooking(s, view).booking.link, undefined)
  decide(s, b, 'Attended')
  assert.equal(b.status, 'Attended')
})
test('overnight bookings wait until Page hours, timeout rotates and late acceptance fails', async () => {
  const { s, l, update, head } = fixture()
  const now = at(dateKey(), '04:00'),
    b = reserve(s, l, slots(s, l, now)[0], now)
  const old = {
    action: 'meeting',
    booking: b.id,
    version: b.version,
    decision: 'accept',
  }
  assert.equal(b.deadline, at(dateKey(), '09:10'))
  const original = b.host
  recheck(s, b.deadline)
  assert.notEqual(b.host, original)
  await assert.rejects(update(head, old), { status: 409 })
})
test('a host suspension changes coverage without rewriting prior payment chronology', async (t) => {
  const { s, l, head, update, now } = fixture()
  t.mock.method(Date, 'now', () => now + 2 * minute)
  const b = reserve(s, l, slots(s, l, now)[0], now)
  const first = b.host
  decide(s, b, 'accept', now)
  s.payments = [{ lead: l.id, state: 'Verified', paidAt: now + minute }]
  await update(head, {
    action: 'suspend',
    user: first,
    expected: false,
    reason: 'Sick leave',
  })
  assert.notEqual(first, b.host)
  assert.equal(b.status, 'Pending')
  decide(s, b, 'accept', now + 3 * minute)
  assert.equal(pathOf(s, l.id), 'Booked → paid')
  await assert.rejects(
    update(head, {
      action: 'suspend',
      user: first,
      expected: false,
      reason: 'Duplicate',
    }),
  )
  await update(head, {
    action: 'suspend',
    user: first,
    expected: true,
    reason: 'Back',
  })
  assert.deepEqual(s.users.find((v) => v.id === first).days, [])
})
test('a payment before booking stays direct and a reversal removes the win', () => {
  const { s, l, now } = fixture()
  const b = reserve(s, l, slots(s, l, now)[0], now)
  s.payments = [{ lead: l.id, state: 'Verified', paidAt: now }]
  decide(s, b, 'accept', now + minute)
  assert.equal(pathOf(s, l.id), 'Direct paid')
  assert.equal(stageOf(s, l), 'Paid')
  s.payments[0].state = 'Reversed'
  assert.equal(pathOf(s, l.id), '')
  assert.equal(stageOf(s, l), 'Confirmed')
})
test('wrong-format receipt, excess decimals, duplicate package and bad URLs are rejected', async () => {
  const { l, update, staff, head, p } = fixture()
  await assert.rejects(
    update(staff, {
      action: 'payment',
      lead: l.id,
      ref: 'a',
      file: 'data:image/png;base64,aGVsbG8=',
    }),
    { status: 400 },
  )
  await assert.rejects(
    update(head, {
      action: 'spend',
      ad: 'a',
      date: dateKey(),
      page: p.id,
      amount: 1.001,
    }),
    { status: 400 },
  )
  await assert.rejects(
    update(head, {
      action: 'knowledge',
      page: p.id,
      knowledge: 'FAQ',
      packages: [p.packages[0], p.packages[0]],
    }),
    { status: 400 },
  )
  await assert.rejects(
    update(staff, {
      action: 'schedule',
      user: staff.id,
      days: [],
      start: '09:00',
      end: '17:00',
      link: 'https://invalid address',
    }),
    { status: 400 },
  )
})
test('stale reminder and late RSVP cannot revive cancelled meetings', () => {
  const { s, l, now } = fixture()
  const b = reserve(s, l, slots(s, l, now)[0], now)
  decide(s, b, 'accept', now)
  const rev = b.version
  const t = b.start - 15 * minute
  s.tick = t - minute
  tick(s, t)
  assert.equal(l.messages.at(-1).kind, 'reminder')
  const m = l.messages.at(-1)
  decide(s, b, 'cancel', t)
  assert(!allowed(s, l, m, t))
  assert.throws(
    () =>
      publicBooking(s, {
        token: l.token,
        action: 'rsvp',
        booking: b.id,
        version: rev,
      }),
    { status: 409 },
  )
})
test('no-show grace period, invitation and terminal state', () => {
  const { s, l, now } = fixture()
  const b = reserve(s, l, slots(s, l, now)[0], now)
  decide(s, b, 'accept', now)
  assert.throws(() => decide(s, b, 'No-show', b.start + 9 * minute))
  decide(s, b, 'No-show', b.start + 10 * minute)
  assert.equal(l.messages.filter((m) => m.kind === 'no-show').length, 1)
  assert.throws(() => decide(s, b, 'No-show', b.start + 12 * minute))
})
test('seven-day nudge cap, quiet hours, takeover, old reminders and paid suppression', () => {
  for (const rule of [
    'late',
    'quiet',
    'human',
    'paid',
    'cap',
    'pending',
    'old',
    'closed',
  ]) {
    const { s, l, now } = fixture()
    const time = rule === 'quiet' ? now + 11 * hour : now
    l.created = rule === 'late' ? now - 7 * day : now - 4 * hour
    l.window = rule === 'closed' ? time : time + hour
    l.jobs = [
      { due: rule === 'old' ? time - 2 * minute : time, type: 'follow' },
    ]
    if (rule === 'human') l.mode = 'Human'
    if (rule === 'paid' || rule === 'pending')
      s.payments = [
        { lead: l.id, state: rule === 'paid' ? 'Verified' : 'Pending' },
      ]
    if (rule === 'cap')
      l.messages = Array(4).fill({
        kind: 'nudge',
        at: now - day,
        delivery: 'Sent',
      })
    const count = l.messages.length
    s.tick = time - minute
    tick(s, time)
    assert.equal(l.messages.length, count, rule)
  }
  const { l } = fixture()
  plan(l)
  assert.deepEqual(
    l.jobs.map((j) => (j.due - l.last) / hour),
    [3, 20, 72, 144],
  )
})
test('package questions, ties, explicit correction, keyword and semantic lookup', () => {
  const { l, s } = fixture()
  inbound(s, l, 'Magkano ang Growth?')
  inbound(s, l, 'Magkano ang Growth?')
  assert.equal(l.scores.Growth, 2)
  inbound(s, l, 'Magkano ang Starter?')
  assert.equal(interest(l), 'Undecided')
  inbound(s, l, 'Kunin ko Starter')
  inbound(s, l, 'I choose Growth')
  assert.equal(interest(l), 'Growth')
  assert.deepEqual(
    retrieve(
      {
        knowledge: 'Offer A\nOffer B',
        embeddings: [
          [1, 0],
          [0, 1],
        ],
      },
      'unknown',
      [0, 1],
    ),
    ['Offer B'],
  )
})
test('Jev and Luna routing uses mocked endpoints, preserves evidence and rejects stale drafts', async () => {
  const original = globalThis.fetch
  const routes = []
  try {
    process.env.OPENROUTER_API_KEY = 'fake'
    globalThis.fetch = async (url, init) => {
      const req = JSON.parse(init.body)
      assert(!JSON.stringify(req).includes('private@example.test'))
      routes.push(req.model)
      if (String(url).endsWith('decisions'))
        return Response.json({
          answers: { next: { choice: 'explain', confidence: 1 } },
          usage: { cost: 0.001 },
        })
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reply: 'Salamat po! Ano ang goal ninyo?',
                answers: { location: 'Cebu', business: 'invented' },
              }),
            },
          },
        ],
        usage: { cost: 0.002 },
      })
    }
    const ctx = await transaction((s) =>
      inbound(s, s.leads[0], 'Cebu po, private@example.test'),
    )
    await answer(ctx)
    assert.deepEqual(routes, ['typesafe/jev-1.16', 'openai/gpt-6-luna'])
    const l = await transaction((s) => s.leads.find((l) => l.id === ctx.lead))
    assert.equal(l.answers.location, 'Cebu')
    assert.equal(l.rev, ctx.rev + 1)
    assert.notEqual(l.answers.business, 'invented')
    assert.equal(l.messages.at(-1).route, 'Jev + Luna')
    const next = await transaction((s) =>
      inbound(
        s,
        s.leads.find((v) => v.id === ctx.lead),
        'What else?',
      ),
    )
    await transaction((s) => {
      s.pages.find((p) => p.id === l.page).published = Date.now()
    })
    await answer(next)
    assert.equal(
      await transaction(
        (s) => s.leads.find((v) => v.id === l.id).messages.at(-1).by,
      ),
      'Customer',
    )
  } finally {
    delete process.env.OPENROUTER_API_KEY
    globalThis.fetch = original
  }
})
