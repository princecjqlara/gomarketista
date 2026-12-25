import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initial, contact } from '../server/seed.js'
import {
  at,
  dateKey,
  minute,
  stageOf,
  pathOf,
  attentionReason,
  adReport,
  quizReport,
  active,
} from '../shared.js'
process.env.MARKETISTA_DATA = mkdtempSync(join(tmpdir(), 'marketista-life-'))
for (const k of [
  'NODE_ENV',
  'ENABLE_SENDS',
  'OPENROUTER_API_KEY',
  'VERCEL',
  'DATABASE_URL',
  'RECEIPT_KEY',
  'RECEIPT_RETENTION_DAYS',
])
  delete process.env[k]
const { id, transaction, disconnect } = await import('../server/store.js')
const { action, publicBooking, snapshot } =
  await import('../server/workspace.js')
const {
  decide,
  eligible,
  slots,
  reserve,
  recheck,
  paymentHold,
  current,
  tick,
} = await import('../server/engine.js')
const { webhook } = await import('../api/desk.js')
const { answerBurst, inbound } = await import('../server/assistant.js')
after(disconnect)
test('waiting list respects eligibility, never holds a slot, flags openings only for authorized staff and clears on booking', async (t) => {
  const { s, l, staff, call } = fixture(t)
  const time = slots(s, l)[0],
    window = l.window
  const cmd = { action: 'waitlist', token: l.token, time, rev: l.rev }
  assert.throws(() => publicBooking(s, cmd), { status: 409 })
  for (const user of s.users) user.days = []
  assert.throws(() => publicBooking(s, { ...cmd, time: 'invalid' }), {
    status: 400,
  })
  const view = publicBooking(s, cmd)
  assert.equal(view.waitlist, time)
  assert.equal(l.window, window)
  assert.equal(l.jobs.length, 0)
  assert.equal(s.bookings.length, 0)
  assert.throws(() => publicBooking(s, { ...cmd, action: 'leave' }), {
    status: 409,
  })
  assert.equal(attentionReason(snapshot(s, staff).leads[0]), '')
  staff.days = [dateKey(time)]
  assert.match(
    attentionReason(snapshot(s, staff).leads[0]),
    /Preferred time open/,
  )
  assert.equal(snapshot(s, s.users[3]).leads.length, 0)
  await assert.rejects(
    call(s.users[3], { action: 'closeWaitlist', rev: l.rev }),
    { status: 403 },
  )
  const result = publicBooking(s, {
    token: l.token,
    action: 'book',
    retryKey: id(),
    rev: l.rev,
    time,
  })
  assert.equal(result.booking.status, 'Pending')
  assert.equal(l.waitlist, undefined)
})
test('waiting list expiry and customer withdrawal never create notifications or an offline backlog', (t) => {
  const { s, l } = fixture(t)
  const time = slots(s, l)[0]
  for (const user of s.users) user.days = []
  const request = (action) =>
    publicBooking(s, { action, time, token: l.token, rev: l.rev })
  request('waitlist')
  request('leave')
  assert.equal(l.waitlist, undefined)
  request('waitlist')
  tick(s, l.waitlist.until + minute)
  assert.equal(l.waitlist, undefined)
  assert.equal(l.messages.length, 0)
  l.mode = 'Stopped'
  assert.throws(() => request('waitlist'), { status: 400 })
})
test('quiz report skips known answers, deduplicates views and clears a stalled count when chat supplies the answer', (t) => {
  const { s, l, now } = fixture(t)
  l.answers = { business: 'Clinic', budget: '500' }
  const request = (action, answers) =>
    publicBooking(s, { action, token: l.token, rev: l.rev, answers })
  request('start')
  request('start')
  request('save', { goal: 'Discuss on call' })
  const counts = () =>
    quizReport(s.leads, now + 31 * minute).map((r) => [
      r.offered,
      r.answered,
      r.deferred,
      r.stalled,
    ])
  assert.deepEqual(counts(), [
    [0, 0, 0, 0],
    [1, 0, 1, 0],
    [1, 0, 0, 1],
    [0, 0, 0, 0],
  ])
  inbound(s, l, 'no active ads')
  assert.deepEqual(counts()[2], [1, 1, 0, 0])
})
test('daily and one-day breaks exclude meeting buffers across Pages, reroute offers and preserve confirmed meetings', async (t) => {
  const { s, l, leader, call } = fixture(t)
  const first = slots(s, l)[0]
  const pending = reserve(s, l, first)
  assert.equal(pending.host, leader.id)
  const schedule = (user, breaks) =>
    call(user, { ...user, action: 'schedule', user: user.id, breaks })
  const block = { date: dateKey(first), start: '09:35', end: '10:00' }
  await schedule(leader, [block])
  assert.notEqual(pending.host, leader.id)
  assert.ok(!eligible(s, s.pages[1], first).includes(leader))
  assert.ok(eligible(s, s.pages[1], first + 60 * minute).includes(leader))
  assert.ok(eligible(s, s.pages[1], first + 1440 * minute).includes(leader))
  await schedule(leader, [{ ...block, date: '' }])
  assert.ok(!eligible(s, s.pages[1], first + 1440 * minute).includes(leader))
  decide(s, pending, 'accept')
  const host = s.users.find((u) => u.id === pending.host)
  await assert.rejects(schedule(host, [block]), { status: 409 })
  await assert.rejects(schedule(host, [{ ...block, date: '2025-02-31' }]), {
    status: 400,
  })
  assert.equal(pending.status, 'Confirmed')
})
test('the previous staff host can see a protected time without gaining access to the reassigned contact', (t) => {
  const { s, l, staff } = fixture(t)
  s.pages[0].rotation = 'u0'
  const [first, , second] = slots(s, l)
  const old = reserve(s, l, first)
  assert.equal(old.host, staff.id)
  decide(s, old, 'accept')
  const next = reserve(s, l, second)
  assert.notEqual(next.host, staff.id)
  const view = snapshot(s, staff)
  assert.deepEqual(view.holds, [{ page: l.page, start: first, end: old.end }])
  assert.deepEqual(view.leads, [])
  assert.deepEqual(view.bookings, [])
  decide(s, next, 'accept')
  assert.deepEqual(snapshot(s, staff).holds, [])
})
function fixture(t) {
  const now = at(dateKey(), '10:00')
  t.mock.method(Date, 'now', () => now)
  const s = initial(true, id),
    l = contact(id(), 'p0', 'Synthetic', now, id)
  s.leads = [l]
  s.bookings = []
  s.payments = []
  s.spend = []
  const [head, leader, staff] = s.users
  l.owner = staff.id
  l.answers = { business: 'Clinic', ads: 'None', goal: 'Sales', budget: '500' }
  const call = (u, x) => action(s, {}, u, { lead: l.id, ...x })
  return { s, l, head, leader, staff, call, now }
}
function change(t) {
  const f = fixture(t),
    { s, l, leader, now } = f
  for (const u of s.users) if (u !== leader) u.days = []
  leader.cap = 1
  const [first, , second] = slots(s, l)
  const old = reserve(s, l, first)
  decide(s, old, 'accept')
  old.rsvp = true
  const next = reserve(s, l, second, now + minute)
  return { ...f, old, next }
}
test('declined change protects capacity and restores the original host, time, RSVP and confirmation', (t) => {
  const { s, l, leader, old, next, now } = change(t)
  assert.equal(old.status, 'Protected')
  assert.deepEqual(eligible(s, s.pages[0], old.start), [])
  assert.deepEqual(slots(s, l), [])
  decide(s, next, 'decline', now + 2 * minute)
  assert.equal(current(s, l), old)
  assert.equal(old.status, 'Confirmed')
  assert.equal(old.rsvp, true)
  assert.equal(old.confirmedAt, now)
  assert.equal(l.owner, leader.id)
  assert.equal(s.bookings.filter(active).length, 1)
  assert.throws(() => decide(s, next, 'accept'), { status: 409 })
})
test('customer can withdraw a pending change with a matching version, then cancel both times on a subsequent change', (t) => {
  const { s, l, old, next } = change(t)
  const cmd = {
    action: 'withdraw',
    token: l.token,
    booking: next.id,
    version: next.version,
  }
  assert.throws(() => publicBooking(s, { ...cmd, version: 0 }), { status: 409 })
  const view = publicBooking(s, cmd)
  assert.equal(view.booking.id, old.id)
  assert.ok(view.booking.link)
  assert.throws(() => publicBooking(s, cmd), { status: 409 })
  const again = reserve(s, l, next.start)
  publicBooking(s, {
    ...cmd,
    action: 'cancel',
    booking: again.id,
    version: again.version,
  })
  assert.equal(old.status, 'Cancelled')
  assert.equal(again.status, 'Cancelled')
  assert.equal(s.bookings.filter(active).length, 0)
})
test('a stale change request cannot cancel the original meeting after it starts', (t) => {
  const { s, old, next } = change(t)
  assert.throws(() => decide(s, next, 'cancel', old.start), { status: 409 })
  recheck(s, old.start)
  assert.equal(old.status, 'Confirmed')
})
test('expired replacement restores the confirmed slot and cannot restore a suspended host', (t) => {
  const { s, l, old, next, leader } = change(t)
  recheck(s, next.deadline)
  assert.equal(current(s, l), old)
  const again = reserve(s, l, next.start)
  leader.suspended = 'Unavailable'
  recheck(s)
  assert.equal(old.status, 'Coverage lost')
  assert.equal(again.status, 'Reschedule')
  assert.equal(l.owner, '')
})
test('new sale uses the same identity, fresh link, scoped attribution, unchanged send window and no stale quiz hints', async (t) => {
  const { s, l, staff, now, call } = fixture(t)
  const token = l.token,
    window = l.window
  const open = { action: 'cycle', reason: 'New branch', rev: l.rev }
  await assert.rejects(call(staff, open), { status: 409 })
  s.bookings.push({
    id: id(),
    lead: l.id,
    status: 'Attended',
    confirmedAt: now - 2 * minute,
    outcomeAt: now - minute,
  })
  const previous = {
    id: id(),
    seller: staff.id,
    lead: l.id,
    state: 'Verified',
    amount: 100,
    paidAt: now - minute,
  }
  s.payments.push(previous)
  l.messages.push({
    by: 'Assistant',
    text: 'May running ads?',
    delivery: 'Sent',
    at: now - minute,
  })
  l.jobs = [{ due: now + minute }]
  l.scores.Growth = 4
  l.retry = { until: now + minute }
  assert.equal(stageOf(s, l), 'Won')
  await call(staff, open)
  await assert.rejects(call(staff, open), { status: 409 })
  assert.equal(l.window, window)
  assert.equal(l.retry, undefined)
  assert.throws(() => publicBooking(s, { action: 'view', token }), {
    status: 404,
  })
  assert.equal(l.cycle, 2)
  assert.equal(l.pastCycles[0].scores.Growth, 4)
  assert.deepEqual(l.answers, { business: 'Clinic' })
  assert.deepEqual(l.jobs, [])
  assert.equal(paymentHold(s, l), false)
  assert.equal(current(s, l), undefined)
  assert.equal(stageOf(s, l), 'Engaged')
  assert.ok(inbound(s, l, 'opo'))
  assert.equal(l.answers.ads, undefined)
  await assert.rejects(call(staff, { action: 'payment', cycle: 1 }), {
    status: 409,
  })
  s.payments.unshift({ ...previous, id: id(), cycle: 2, paidAt: now })
  assert.match(pathOf(s, l.id, 1), /Booked/)
  assert.equal(pathOf(s, l.id, 2), 'Direct paid')
  const [row] = adReport(s, [dateKey(now)]).entries
  assert.deepEqual([row.n, row.after, row.direct, row.total], [1, 1, 0, 200])
  previous.state = 'Reversed'
  assert.equal(adReport(s, [dateKey(now)]).entries[0].direct, 1)
})
test('Head seller requires scoped independent reversal, declines close only the specific request', async (t) => {
  const { s, l, head, leader, staff, now, call } = fixture(t)
  const r = {
    id: id(),
    seller: head.id,
    lead: l.id,
    state: 'Verified',
    amount: 100,
    sample: true,
    reviewed: now,
    reviewer: leader.id,
    paidAt: now,
  }
  s.payments.push(r)
  const review = (u, state, requestId) =>
    call(u, {
      action: 'review',
      payment: r.id,
      reason: 'Duplicate',
      state,
      requestId,
    })
  for (const u of [head, leader, staff])
    await assert.rejects(review(u, 'Reversed'), { status: 403 })
  await review(head, 'Request reversal')
  const request = r.reversalRequest.id
  await assert.rejects(review(staff, 'Reversed', request), { status: 403 })
  await review(leader, 'Declined', request)
  assert.equal(r.state, 'Verified')
  await call(head, { action: 'cycle', reason: 'New branch', rev: l.rev })
  await review(head, 'Request reversal')
  await assert.rejects(review(leader, 'Reversed', request), { status: 409 })
  const second = r.reversalRequest.id
  leader.pages = []
  await assert.rejects(review(leader, 'Reversed', second), { status: 403 })
  await assert.rejects(call(head, { action: 'payment', cycle: 2 }), {
    status: 409,
  })
  leader.pages = ['p0']
  await review(leader, 'Reversed', second)
  assert.equal(r.state, 'Reversed')
  assert.equal(r.reversalHistory.length, 2)
  assert.equal(l.mode, 'Active')
})
test('unresolved delivery survives a newer message and only a scoped, current review clears it without sending', async (t) => {
  const { s, l, staff, now, call } = fixture(t)
  const m = { id: id(), by: 'Calendar', delivery: 'Unknown', at: now }
  l.messages.push(m, { by: 'Assistant', delivery: 'Sent', at: now })
  assert.match(attentionReason(l), /uncertain/)
  const x = {
    action: 'resolveDelivery',
    message: m.id,
    expected: 'Unknown',
    note: 'Checked in Messenger',
  }
  await assert.rejects(call(s.users[3], x), { status: 403 })
  await assert.rejects(call(staff, { ...x, expected: 'Sending' }), {
    status: 409,
  })
  await call(staff, x)
  assert.equal(attentionReason(l), '')
  assert.equal(m.resolution.user, staff.id)
  assert.equal(l.messages.length, 2)
  await assert.rejects(call(staff, x), { status: 409 })
})
test('separate webhook deliveries combine fast messages and stop cancels an outstanding reply', async () => {
  await transaction(() => {})
  const incoming = (sender, text) =>
    webhook({
      entry: [
        {
          id: 'p0',
          messaging: [
            {
              sender: { id: sender },
              recipient: { id: 'p0' },
              message: { mid: id(), text },
              timestamp: Date.now(),
            },
          ],
        },
      ],
    })
  const [first] = await incoming('one', 'Magkano ang Growth?')
  const [second] = await incoming('one', 'dental clinic')
  const [other] = await incoming('two', 'Hello po')
  const replies = Promise.all([first, second, other].map(answerBurst))
  await incoming('two', 'STOP')
  await replies
  await transaction((s) => {
    const one = s.leads.find((l) => l.id === first.lead)
    const two = s.leads.find((l) => l.id === other.lead)
    assert.equal(one.messages.length, 3)
    assert.match(one.messages[2].text, /Hi! AI assistant/)
    assert.match(one.messages[2].text, /Growth.*9,500/)
    assert.doesNotMatch(one.messages[2].text, /Anong business/)
    assert.equal(two.mode, 'Stopped')
    assert.equal(two.messages.length, 2)
  })
})
