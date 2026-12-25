import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { Workspace } from '../src/App.jsx'
import Booking from '../src/Booking.jsx'
import { summary } from '../src/Sales.jsx'
import { day, dateKey, at, minute, hour, stageOf, pathOf } from '../shared.js'
import { initial, contact } from '../server/seed.js'
process.env.MARKETISTA_DATA = mkdtempSync(join(tmpdir(), 'marketista-test-'))
for (const key of [
  'VERCEL',
  'DATABASE_URL',
  'OPENROUTER_API_KEY',
  'ENABLE_SENDS',
  'NODE_ENV',
])
  delete process.env[key]
const { default: desk, webhook } = await import('../api/desk.js')
const { transaction, id, shardFor } = await import('../server/store.js')
const { decide, recheck, tick, reserve, slots, interacted, plan, allowed } =
  await import('../server/engine.js')
const { inbound, retrieve } = await import('../server/assistant.js')
let url
const server = createServer(desk)
before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + server.address().port + '/api/desk'
  globalThis.location = { origin: 'http://localhost' }
})
after(() => server.close())
async function request(x, who = 'head', status = 200) {
  const resp = await fetch(url + (who === 'public' ? '?op=book' : ''), {
    headers: { 'Content-Type': 'application/json', 'x-profile': who },
    method: x ? 'POST' : 'GET',
    body: x && JSON.stringify(x),
  })
  const data = await resp.json()
  assert.equal(resp.status, status, data.error || 'unexpected status')
  return data
}
function sample() {
  const s = initial(true, id)
  s.leads = []
  s.bookings = []
  s.payments = []
  const l = contact(id(), 'p0', 'Sample', Date.now(), id)
  s.leads.push(l)
  return { s, l }
}
test('seed, sharding and rendering of all sections and principal dialogs', async () => {
  const { data: s } = await request()
  assert.equal(new Set(s.leads.map((l) => shardFor(l.id, s.shards))).size, 2)
  const render = (screen, kind, which) =>
    renderToString(
      createElement(Workspace, { state: s, screen, selected: '', kind, which }),
    )
  for (const name of [
    'Overview',
    'Inbox',
    'Pipeline',
    'Calendar',
    'Team',
    'Payments',
    'Ad performance',
    'AI & knowledge',
    'Settings',
  ])
    assert.ok(render(name).includes(name.replace('&', '&amp;')), name)
  for (const [kind, which] of Object.entries({
    meeting: s.bookings[0].id,
    schedule: 'u0',
    profile: s.leads[0].id,
    notifications: '',
    account: '',
    member: 'u1',
    new: '',
    knowledge: 'p0',
    settings: 'p0',
    pay: s.leads[0].id,
    review: s.payments[0].id,
    spend: '',
    page: '',
  })) {
    assert.ok(render('Overview', kind, which).includes('dialog'))
  }
  assert.ok(renderToString(createElement(Booking)).includes('Marketista'))
})
test('quiz skips chat details, handles repeat submit, confirms host and prevents stale actions', async () => {
  const r = await request({
    action: 'new',
    name: 'Test',
    page: 'p0',
    text: 'May dental clinic ako. ₱500/day. Magkano ang Growth?',
  })
  const l = r.data.leads.find((v) => v.id === r.id)
  assert.equal(l.answers.budget, '₱500/day')
  assert.equal(l.answers.business, 'dental clinic')
  assert.equal(l.scores.Growth, 2)
  assert.equal(l.messages.at(-1).delivery, 'Local')
  const token = l.token
  const view = await request({ token, action: 'view' }, 'public')
  assert.equal(view.answers.business, 'dental clinic')
  assert(!view.answers.ads && view.slots.length > 0)
  assert(!(await request()).data.leads.find((v) => v.id === r.id).interaction)
  await request(
    { action: 'book', token, rev: view.rev, time: view.slots[0] },
    'public',
    400,
  )
  const q = await request(
    {
      action: 'save',
      token,
      rev: view.rev,
      answers: { ads: 'Not running', goal: 'Sales' },
    },
    'public',
  )
  await request(
    { action: 'save', token, rev: view.rev, answers: { ads: 'Old' } },
    'public',
    409,
  )
  const form = {
    action: 'book',
    token,
    rev: q.rev,
    time: q.slots[0],
    retryKey: id(),
  }
  const bookings = await Promise.all([
    request(form, 'public'),
    request(form, 'public'),
  ])
  const b = bookings[0].booking
  assert.equal(b.status, 'Pending')
  assert.equal(b.id, bookings[1].booking.id)
  assert(!b.link)
  const cmd = {
    action: 'meeting',
    booking: b.id,
    decision: 'accept',
    version: b.version,
  }
  await request(cmd, 'u4', 409)
  const accepted = await request(cmd)
  assert.equal(
    accepted.data.bookings.find((v) => v.id === b.id).status,
    'Confirmed',
  )
  await request(cmd, 'head', 409)
  const manage = bookings[0].manageToken
  assert.notEqual(manage, token)
  assert.equal(bookings[1].manageToken, manage)
  await request({ action: 'view', token }, 'public', 404)
  await request({ ...form, retryKey: id() }, 'public', 404)
  await request({ ...form, time: q.slots[1] }, 'public', 409)
  const retry = await request(
    { action: 'view', token, retryKey: form.retryKey },
    'public',
  )
  assert.equal(retry.manageToken, manage)
  assert.equal(retry.recovered, true)
  const ok = await request({ action: 'view', token: manage }, 'public')
  assert.ok(ok.booking.link)
  assert.equal(ok.booking.status, 'Confirmed')
  await request(
    { action: 'cancel', token: manage, booking: b.id, version: b.version },
    'public',
    409,
  )
  await request(
    {
      action: 'book',
      token: manage,
      time: ok.slots[1],
      rev: ok.rev,
      replace: b.id,
      version: b.version,
      retryKey: id(),
    },
    'public',
    409,
  )
  const other = await request(
    {
      action: 'book',
      token: manage,
      time: ok.slots[1],
      rev: ok.rev,
      replace: b.id,
      version: ok.booking.version,
      retryKey: id(),
    },
    'public',
  )
  assert.notEqual(other.booking.id, b.id)
  await request({ action: 'view', token: manage }, 'public', 404)
  await request(form, 'public', 404)
  await request({ action: 'renew', lead: l.id })
  await request({ action: 'view', token: other.manageToken }, 'public', 404)
})
test('one interval across two Pages, opt-in, capacity, host timeout, and reschedule', () => {
  const { s, l } = sample()
  const t = slots(s, l)[0],
    now = Date.now()
  const a = reserve(s, l, t, now)
  assert.equal(a.host, 'u0')
  const other = contact(id(), 'p1', 'Other', now, id)
  s.leads.push(other)
  const b = reserve(s, other, t, now + minute)
  decide(s, b, 'accept', now + minute)
  assert.equal(b.host, 'u1')
  s.users.find((v) => v.id === 'u2').suspended = 'test'
  recheck(s, a.deadline)
  assert.equal(a.host, 'u3')
  assert.equal(b.status, 'Confirmed')
  assert.equal(a.start, t)
  decide(s, a, 'decline')
  assert.equal(a.status, 'Reschedule')
  s.users[1].optIn = false
  decide(s, b, 'decline', a.deadline)
  assert.equal(b.status, 'Reschedule')
  assert(l.messages.at(-1).text.includes('bagong oras'))
  s.users[1].optIn = false
  s.users[2].days = []
  s.users[4].days = []
  assert.equal(slots(s, l).length, 0)
})
test('privacy and receipt verification across roles, direct sale stays direct', async () => {
  const r = await request({
    action: 'new',
    name: 'Direct',
    page: 'p0',
    owner: 'u1',
  })
  const l = r.data.leads.find((l) => l.id === r.id)
  const receipt = {
    action: 'payment',
    lead: l.id,
    ref: 'D-TEST',
    file: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAAUCAIAAAA2kktGAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAGElEQVQokWNgcDlDGDGMKmIYDQKGIRoEAOcl/wEwXiYpAAAAAElFTkSuQmCC',
    offer: 'Growth',
    amount: 9000,
    paidAt: Date.now(),
  }
  const before = await request(receipt, 'u1')
  const payment = before.data.payments[0].id
  assert.equal(before.data.payments[0].digest, undefined)
  const proof = await request({ action: 'receipt', payment }, 'u0')
  assert.match(proof.file, /^data:image\/webp;base64,/)
  assert.notEqual(proof.file, receipt.file)
  await request(receipt, 'u1', 409)
  await request({ action: 'receipt', payment }, 'u2', 403)
  const review = {
    action: 'review',
    state: 'Verified',
    payment,
    reason: 'Reviewed',
  }
  await request(review, 'u1', 403)
  const approved = await request(review, 'u0')
  assert.equal(pathOf(approved.data, l.id), 'Direct paid')
  assert.equal(stageOf(approved.data, l), 'Paid')
  const staff = await request(undefined, 'u1')
  assert(!staff.data.leads.some((v) => v.owner !== 'u1'))
  assert(!staff.data.spend.length)
  await request(
    { action: 'page', key: 'extra', name: 'More', team: 'Sales' },
    'u1',
    403,
  )
  await request({ action: 'suspend', user: 'u3', reason: 'Absent' }, 'u0')
  await request(undefined, 'u3', 403)
  await request({
    action: 'review',
    payment,
    state: 'Reversed',
    reason: 'Refunded',
  })
})
test('fresh intake, duplicate prevention and identity per Page', async () => {
  const t = Date.now()
  const make = (id, at, mid) => ({
    id,
    messaging: [
      {
        recipient: { id },
        sender: { id: 'same' },
        timestamp: at,
        message: { text: 'Hi', mid },
      },
    ],
  })
  assert.equal(
    (await webhook({ entry: [make('p0', t - 5 * minute, 'old')] })).length,
    0,
  )
  const data = { entry: [make('p0', t, 'msg'), make('p1', t, 'msg')] }
  assert.equal((await webhook(data)).length, 2)
  assert.equal((await webhook(data)).length, 0)
  assert.equal(
    await transaction((s) => s.leads.filter((l) => l.psid === 'same').length),
    2,
  )
})
test('burst intake replies only once and a late opt-out stops a known contact without importing history', async () => {
  const now = Date.now()
  await transaction((s) => {
    s.pages[0].activeSince = now - hour
  })
  const msg = (id, text, t, psid = 'opt-test') => ({
    sender: { id: psid },
    recipient: { id: 'p0' },
    timestamp: t,
    message: { mid: id, text },
  })
  const submit = (messaging) =>
    webhook({ entry: [{ id: 'p0', messaging }] }, now)
  const replies = await submit([
    msg('goal', 'more sales', now),
    msg('business', 'dental clinic', now - 1),
  ])
  assert.equal(replies.length, 1)
  assert.equal(replies[0].known.business, 'dental clinic')
  assert.equal(replies[0].known.goal, 'More sales')
  const get = () =>
    transaction((s) => s.leads.find((l) => l.psid === 'opt-test'))
  const before = await get()
  assert(before.jobs.length)
  const delayed = msg('opt', 'Huwag niyo na akong i-message', now - 5 * minute)
  await submit([
    delayed,
    delayed,
    msg('no-import', 'stop', now - 5 * minute, 'unknown-past'),
  ])
  const after = await get()
  assert.equal(after.mode, 'Stopped')
  assert.equal(after.jobs.length, 0)
  assert.equal(after.last, before.last)
  assert.equal(after.window, before.window)
  assert.deepEqual(after.messages, before.messages)
  assert.equal(after.rev, before.rev + 1)
  assert.equal(
    await transaction((s) => s.leads.some((l) => l.psid === 'unknown-past')),
    false,
  )
  assert.equal(
    (
      await submit([
        msg('stop', 'stop', now, 'burst'),
        msg('newer', 'Hi', now, 'burst'),
      ])
    ).length,
    0,
  )
})
test('follow-up suppression, seven-day cap, abandoned sessions, and outage skips', () => {
  const { s, l } = sample()
  const t = at(dateKey(), '12:00')
  l.last = l.created = t - hour
  l.window = t + day
  plan(l)
  interacted(l, t - 30 * minute)
  s.tick = t - 30000
  tick(s, t)
  assert.equal(l.messages.filter((m) => m.kind === 'nudge').length, 1)
  assert(!allowed(s, l, l.messages[0], l.window))
  s.tick = t - 4 * minute
  l.jobs = [{ type: 'resume', due: t }]
  tick(s, t)
  assert(!l.jobs.length)
  assert.equal(s.resume, t)
  inbound(s, l, 'Wag na po')
  assert.equal(l.mode, 'Stopped')
  assert.equal(inbound(s, l, 'Hi'), undefined)
  assert(!l.jobs.length)
})
test('multiple reminders run once, stale reminders are skipped and Page facts are isolated', () => {
  const { s, l } = sample()
  const b = reserve(s, l, slots(s, l)[0])
  decide(s, b, 'accept')
  for (const offset of [120, 120, 15]) {
    const t = b.start - offset * minute
    s.tick = t - 30000
    tick(s, t)
  }
  assert.equal(l.messages.filter((m) => m.kind === 'reminder').length, 2)
  assert.deepEqual(
    retrieve({ knowledge: 'Dental marketing\nHair salon' }, 'dental'),
    ['Dental marketing'],
  )
})
test('ad eligibility requires evidence, expires and remains independent of website visits', async () => {
  const t = Date.now()
  await webhook({
    entry: [
      {
        id: 'p0',
        messaging: [
          {
            recipient: { id: 'p0' },
            sender: { id: 'ad-user' },
            timestamp: t,
            message: {
              text: 'Pricing',
              mid: 'ad-first',
              referral: { source: 'ADS', ad_id: '12345' },
            },
          },
        ],
      },
    ],
  })
  const { data } = await request()
  const l = data.leads.find((l) => l.ad === '12345')
  assert.equal(l.window, t + day)
  await request({ action: 'view', token: l.token }, 'public')
  const approval = {
    action: 'eligibility',
    lead: l.id,
    evidence: 'Fixture permission',
    until: t + 7 * day,
  }
  await request(approval, 'u0', 403)
  await request({ ...approval, until: t + 8 * day }, 'head', 400)
  const extended = (await request(approval)).data.leads.find(
    (v) => v.id === l.id,
  )
  assert.equal(extended.window, t + 7 * day)
  assert(
    !allowed(data, extended, { at: t + 7 * day, by: 'Assistant' }, t + 7 * day),
  )
})
test('appointment utility templates require consent and cannot carry a sales nudge', async () => {
  const { utility } = await import('../server/meta.js')
  const { s, l } = sample()
  l.psid = 'fake'
  const b = reserve(s, l, slots(s, l)[0])
  process.env.UTILITY_LANGUAGE = 'en_US'
  process.env.UTILITY_REMINDER_p0 = 'approved_name'
  assert(!utility(s.pages[0], l, b, 'reminder'))
  b.utilityConsent = true
  assert.equal(
    utility(s.pages[0], l, b, 'reminder').template.name,
    'approved_name',
  )
  assert(!utility(s.pages[0], l, b, 'nudge'))
  delete process.env.UTILITY_LANGUAGE
  delete process.env.UTILITY_REMINDER_p0
})
test('mock Insights routes and decision API validate IDs, confidence and currency', async () => {
  const { insights, mappings } = await import('../server/meta.js')
  const { reviewNudge } = await import('../server/assistant.js')
  const orig = globalThis.fetch
  try {
    process.env.META_AD_ROUTES = JSON.stringify({
      1: { account: '101', ads: ['1'] },
      2: { account: '101', ads: ['1'] },
    })
    assert.throws(mappings)
    const date = dateKey()
    globalThis.fetch = async (url) => {
      assert.equal(JSON.parse(url.searchParams.get('time_range')).since, date)
      return Response.json({
        data: [
          {
            ad_id: '1',
            account_currency: 'PHP',
            date_start: date,
            spend: '45.80',
          },
        ],
      })
    }
    const r = await insights('1', { account: '101', ads: ['1'] }, date)
    assert.equal(r[0].amount, 45.8)
    await assert.rejects(insights('1', { account: '101', ads: ['2'] }, date))
    globalThis.fetch = async () =>
      Response.json({
        answers: { action: { choice: 'send', confidence: 0.55 } },
      })
    assert.equal((await reviewNudge({})).decision, 'wait')
  } finally {
    globalThis.fetch = orig
    delete process.env.META_AD_ROUTES
  }
})
test('client brief separates a stated daily amount from its monthly estimate', () => {
  const { s, l } = sample()
  inbound(s, l, 'Dental clinic. ₱500/day. Gusto ko ng bookings.')
  assert.match(summary(l), /15,000/)
  assert.equal(l.answers.goal, 'More inquiries / bookings')
  assert.equal(l.answers.budget, '₱500/day')
})
