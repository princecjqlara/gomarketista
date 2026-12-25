import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { createElement } from 'react'
import { dateKey, day } from '../shared.js'
import { JSDOM } from 'jsdom'
const dom = new JSDOM('<!DOCTYPE html><body></body>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
for (const k of [
  'window',
  'document',
  'HTMLElement',
  'HTMLInputElement',
  'Node',
  'Event',
  'MutationObserver',
  'FormData',
  'location',
  'sessionStorage',
  'FileReader',
  'File',
  'getComputedStyle',
])
  globalThis[k] = dom.window[k]
dom.window.scrollTo = () => {}
globalThis.confirm = () => true
globalThis.IS_REACT_ACT_ENVIRONMENT = true
process.env.MARKETISTA_DATA = mkdtempSync(join(tmpdir(), 'marketista-ui-'))
for (const key of [
  'VERCEL',
  'DATABASE_URL',
  'OPENROUTER_API_KEY',
  'ENABLE_SENDS',
  'NODE_ENV',
])
  delete process.env[key]
const { default: desk } = await import('../api/desk.js')
const { render, cleanup, screen, fireEvent, within, waitFor, configure } =
  await import('@testing-library/react')
const { default: App } = await import('../src/App.jsx')
const { default: Booking } = await import('../src/Booking.jsx')
const originalFetch = globalThis.fetch
const server = createServer(desk)
configure({ asyncUtilTimeout: 20000 })
before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  globalThis.fetch = (path, init) => {
    assert.ok(path.startsWith('/api/desk'))
    return originalFetch(origin + path, init)
  }
})
afterEach(cleanup)
after(() => {
  server.close()
  dom.window.close()
  globalThis.fetch = originalFetch
})
const snapshot = async () => (await (await fetch('/api/desk')).json()).data
const btn = async (name) =>
  fireEvent.click(await screen.findByRole('button', { name }))
const change = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
test('React lead form → saved quiz → reservation → host acceptance → customer RSVP', async () => {
  render(createElement(App))
  await btn('New lead')
  change('Full name', 'Customer Test')
  change(
    'Test customer message',
    'May dental clinic ako. ₱500/day. Magkano ang Growth?',
  )
  await btn('Create lead')
  const card = await screen.findByRole('link', { name: 'View booking' })
  dom.window.location.hash = card.hash
  const original = card.hash
  assert.equal(dom.window.location.hash.length, 33)
  cleanup()
  render(createElement(Booking))
  await btn('Continue')
  await btn('More bookings')
  await btn('Not running')
  const time = await screen.findByRole('button', { name: '9:00 AM' })
  fireEvent.click(time)
  await btn('Reserve 9:00 AM')
  await screen.findByText('Reserved ang oras ninyo')
  assert.notEqual(dom.window.location.hash, original)
  cleanup()
  render(createElement(App))
  await btn('Notifications')
  const alerts = screen.getByRole('dialog')
  fireEvent.click(within(alerts).getByText('Customer Test'))
  await btn('Accept offer')
  await waitFor(() => assert.ok(!screen.queryByRole('dialog')))
  cleanup()
  render(createElement(Booking))
  await screen.findByText('Confirmed na!')
  await btn('Tuloy ako')
  await screen.findByText('Attendance confirmed')
  const s = await snapshot()
  const l = s.leads.find((l) => l.name === 'Customer Test')
  assert.equal(l.answers.budget, '₱500/day')
  assert.equal(l.answers.goal, 'More bookings')
  assert(s.bookings.find((b) => b.lead === l.id).rsvp)
})
test('React Page, staff and ad spend forms persist through the API', async () => {
  render(createElement(App))
  await btn('Settings')
  await btn('Add Page')
  change('Page name', 'Extra Page')
  change('Facebook Page ID', '987')
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Add Page',
    }),
  )
  await waitFor(() => assert.ok(!screen.queryByRole('dialog')))
  await btn('Team')
  await btn('Add member')
  change('Full name', 'Test Employee')
  change('Sign-in email', 'seller@example.test')
  fireEvent.click(screen.getByLabelText(/Extra Page/))
  await btn('Save changes')
  await screen.findByRole('heading', { name: 'Test Employee' })
  const report = screen.getByRole('table', { name: '30-day team performance' })
  assert.ok(within(report).getByRole('cell', { name: 'Test Employee' }))
  await btn('Ad performance')
  await btn('Record spend')
  change('Page', '987')
  change('Ad ID or source', 'campaign-1')
  change('Total spend for this date (₱)', '500')
  await btn('Save daily spend')
  await screen.findByText('campaign-1')
  change('Filter Facebook Page', 'p0')
  await waitFor(() => assert.ok(!screen.queryByText('campaign-1')))
  assert.equal(screen.getByLabelText('Filter Facebook Page').value, 'p0')
  change('Filter Facebook Page', '')
  await screen.findByText('campaign-1')
  const s = await snapshot()
  assert.deepEqual(s.users.find((u) => u.name === 'Test Employee').pages, [
    '987',
  ])
  assert.equal(s.spend.find((v) => v.page === '987').amount, 500)
})
test('React timing, knowledge and availability changes are scoped to the selected Page or host', async () => {
  render(createElement(App))
  await btn('Settings')
  const first = async (name) =>
    fireEvent.click((await screen.findAllByRole('button', { name }))[0])
  const saved = () => waitFor(() => assert.ok(!screen.queryByRole('dialog')))
  await first('Edit Page settings')
  change('Duration (minutes)', '45')
  change(/Reminder minutes/, '90,30')
  await btn('Save changes')
  await saved()
  await btn('AI & knowledge')
  await first('Edit knowledge')
  change(/Approved facts and FAQs/, 'Campaign planning is included.')
  await btn('Publish to this Page')
  await saved()
  await btn('Team')
  await first('Schedule')
  change('Personal meeting link', 'https://example.com/changed')
  change('Attendance target', '8')
  await btn('Add break')
  change('Break start 1', '06:30')
  change('Break end 1', '07:00')
  await btn('Save changes')
  await saved()
  const s = await snapshot()
  assert.equal(s.pages[0].duration, 45)
  assert.deepEqual(s.pages[0].reminders, [90, 30])
  assert.equal(s.pages[0].knowledge, 'Campaign planning is included.')
  assert.notEqual(s.pages[1].knowledge, s.pages[0].knowledge)
  assert.equal(s.users[1].quota, 8)
  assert.deepEqual(s.users[1].breaks, [
    { date: '', start: '06:30', end: '07:00' },
  ])
  assert.equal(s.users[1].link, 'https://example.com/changed')
})
test('React waiting list lets a customer request and withdraw a time with no host available', async () => {
  const { transaction, id } = await import('../server/store.js')
  const { contact, pageDefaults } = await import('../server/seed.js')
  const token = await transaction((s) => {
    s.pages.push(pageDefaults('waiting', 'Test waiting list'))
    const l = contact(id(), 'waiting', 'Waiting', Date.now(), id)
    l.answers = {
      business: 'Clinic',
      ads: 'None',
      goal: 'Sales',
      budget: '500',
    }
    s.leads.push(l)
    return l.token
  })
  dom.window.location.hash = '#' + token
  render(createElement(Booking))
  await btn('Choose a time')
  const choices = await screen.findByLabelText('Preferred time · Manila')
  fireEvent.change(choices, { target: { value: choices.options[1].value } })
  await btn('Join waiting list')
  await screen.findByText(/Naka-lista/)
  assert.ok((await snapshot()).leads.find((l) => l.token === token).waitlist)
  await btn('Leave waiting list')
  await waitFor(() => assert.ok(!screen.queryByText(/Naka-lista/)))
  assert.equal(
    (await snapshot()).leads.find((l) => l.token === token).waitlist,
    undefined,
  )
})
test('Team Leader assigns a Page to unassigned staff and the client tracker activates a verified sale', async () => {
  const add = await fetch('/api/desk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'member',
      team: 'Sales',
      pages: [],
      role: 'Staff',
      name: 'Unassigned Staff',
      email: 'new-staff@example.test',
    }),
  })
  assert.equal(add.status, 200)
  const before = (await add.json()).data
  const staff = before.users.find((u) => u.name === 'Unassigned Staff')
  sessionStorage.profile = 'u0'
  try {
    render(createElement(App))
    await btn('Team')
    assert.ok(screen.getByRole('table', { name: '30-day team performance' }))
    await btn('Assign Pages')
    change('Staff member', staff.id)
    fireEvent.click(screen.getByLabelText('Marketista PH'))
    await btn('Save Page access')
    await waitFor(() => assert.ok(!screen.queryByRole('dialog')))
    assert.deepEqual(
      (await snapshot()).users.find((v) => v.id === staff.id).pages,
      ['p0'],
    )
    await btn('Pipeline')
    await btn(/^Clients /)
    const client = before.leads.find(
      (l) =>
        before.payments.some(
          (r) => r.lead === l.id && r.state === 'Verified',
        ) && !before.bookings.some((b) => b.lead === l.id),
    )
    fireEvent.click(
      (await screen.findAllByText(client.name))[0].closest('button'),
    )
    await btn('Activate 30 days')
    await waitFor(() => assert.ok(!screen.queryByRole('dialog')))
    const progress = await screen.findByRole('progressbar', {
      name: 'Service days',
    })
    assert.equal(progress.value, 1)
    fireEvent.click(progress.closest('button'))
    await btn('Start renewal')
    await screen.findByRole('dialog', { name: 'Submit receipt' })
    assert.equal(screen.getByLabelText('Client').value, client.id)
    const renewed = (await snapshot()).leads.find((l) => l.id === client.id)
    assert.equal(renewed.cycle, 2)
    assert.equal(renewed.terms.length, 1)
  } finally {
    sessionStorage.removeItem('profile')
  }
})
test('Pipeline pages, searches, saves a due date and filters overdue contacts before pagination', async () => {
  const { transaction, id } = await import('../server/store.js')
  const { contact, pageDefaults } = await import('../server/seed.js')
  await transaction((s) => {
    s.pages.push(pageDefaults('tracking', 'Tracking Page'))
    for (let i = 0; i < 13; i++) {
      const l = contact(
        id(),
        'tracking',
        'Pipeline test ' + String(i).padStart(2, '0'),
        Date.now() - i * 1000,
        id,
      )
      if (i === 12) l.paymentDue = dateKey(Date.now() - day)
      s.leads.push(l)
    }
  })
  render(createElement(App))
  await btn('Pipeline')
  change('Filter Facebook Page', 'tracking')
  await screen.findByText('1–10 of 13')
  assert.ok(screen.getByText('Pipeline test 12'))
  await btn('Next page')
  assert.ok(screen.getByText('11–13 of 13'))
  assert.ok(screen.getByRole('button', { name: 'Next page' }).disabled)
  change('Contacts per page', '25')
  assert.ok(screen.getByText('1–13 of 13'))
  change('Contacts per page', '10')
  await btn('Next page')
  change('Search pipeline', 'Pipeline test 00')
  assert.ok(screen.getByText('1–1 of 1'))
  fireEvent.click(screen.getByText('Pipeline test 00'))
  change(/Payment due · Manila/, dateKey(Date.now() - 2 * day))
  await btn('Save changes')
  await waitFor(() => assert.ok(!screen.queryByRole('dialog')))
  change('Search pipeline', '')
  await btn('Payments · Overdue · 2')
  assert.ok(screen.getByText('1–2 of 2'))
  assert.ok(screen.getByText('Payment · 2d overdue'))
  await btn('Clear deadline filter')
  await btn('Unpaid 2')
  assert.ok(screen.getByText('1–2 of 2'))
  change('Pipeline stage', 'Lost')
  await btn('Clear filters')
  assert.ok(screen.getByText('1–10 of 13'))
})
test('creating a lead on another Page opens the correct conversation and updates the filter', async () => {
  render(createElement(App))
  await btn('Pipeline')
  change('Filter Facebook Page', 'p0')
  await waitFor(() =>
    assert.equal(screen.getByLabelText('Filter Facebook Page').value, 'p0'),
  )
  await btn('New lead')
  change('Full name', 'Other Page conversation')
  change('Facebook Page', 'p1')
  await btn('Create lead')
  await screen.findByRole('heading', { name: 'Other Page conversation' })
  assert.equal(screen.getByLabelText('Filter Facebook Page').value, 'p1')
})
test('inbox refresh preserves the selected conversation and draft when a new lead appears', async () => {
  const { document, Event } = dom.window
  const { transaction, id } = await import('../server/store.js')
  const { contact } = await import('../server/seed.js')
  render(createElement(App))
  fireEvent.click(await screen.findByTitle('Inbox'))
  const thread = () => document.querySelector('.thread h3').textContent
  const name = thread()
  const reply = screen.getByPlaceholderText('Reply as staff…')
  fireEvent.change(reply, { target: { value: 'Draft reply' } })
  await transaction((s) =>
    s.leads.push(
      contact(id(), 'p0', 'New during refresh', Date.now() + 1000, id),
    ),
  )
  fireEvent(document, new Event('visibilitychange'))
  await screen.findByText('New during refresh')
  assert.equal(thread(), name)
  assert.equal(
    screen.getByPlaceholderText('Reply as staff…').value,
    'Draft reply',
  )
})
test('Facebook tab shows incoming leads for the selected Page, newest first', async () => {
  const { webhook } = await import('../api/desk.js')
  const now = Date.now()
  const message = (id, timestamp) => ({
    sender: { id },
    recipient: { id: 'p0' },
    timestamp,
    message: { mid: 'mid-' + id, text: 'Hello' },
  })
  const payload = {
    entry: [
      { id: 'p0', messaging: [message('1001', now), message('1002', now + 1)] },
    ],
  }
  await webhook(payload, now)
  await webhook(payload, now)
  render(createElement(App))
  await btn('Pipeline')
  change('Filter Facebook Page', 'p0')
  await btn('Facebook 2')
  assert.ok(screen.getByText('1–2 of 2'))
  assert.deepEqual(
    screen.getAllByText(/^Messenger • /).map((v) => v.textContent),
    ['Messenger • 1002', 'Messenger • 1001'],
  )
  fireEvent.click(screen.getByText('Messenger • 1002'))
  assert.ok(within(screen.getByRole('dialog')).getByText(/Facebook Messenger/))
})
