import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pageDefaults, person, contact } from '../server/seed.js'
import { minute } from '../shared.js'
const dir = mkdtempSync(join(tmpdir(), 'marketista-access-'))
process.env.MARKETISTA_DATA = dir
for (const k of [
  'NODE_ENV',
  'VERCEL',
  'DATABASE_URL',
  'ENABLE_SENDS',
  'OPENROUTER_API_KEY',
  'META_ADS_TOKEN',
])
  delete process.env[k]
const { default: desk, runTick } = await import('../api/desk.js')
const { transaction, contactTransaction, disconnect, id, shardFor } =
  await import('../server/store.js')
let base, ops, other
const server = createServer(desk)
const read = (db, k) => db.prepare('select v from records where k=?').get(k)?.v
const set = (db, k, v) =>
  db.prepare('insert or replace into records (k,v) values (?,?)').run(k, v)
const dashboard = async (profile, page = '', x, status = 200) => {
  const response = await fetch(base + '?page=' + page, {
    headers: { 'x-profile': profile, 'content-type': 'application/json' },
    method: x ? 'POST' : 'GET',
    body: x ? JSON.stringify(x) : undefined,
  })
  const result = await response.json()
  assert.equal(response.status, status, result.error)
  return result.data
}
before(async () => {
  await transaction(() => {})
  ops = new DatabaseSync(join(dir, 'operations.sqlite'))
  other = new DatabaseSync(join(dir, 'contacts-1.sqlite'))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + server.address().port + '/api/desk'
})
after(async () => {
  server.close()
  await disconnect()
  ops.close()
  other.close()
})
async function fixture() {
  return transaction((s) => {
    const page = id(),
      owner = id(),
      leader = id(),
      second = id()
    s.pages.push(pageDefaults(page, 'Separate Page'))
    for (const [key, role] of [
      [owner, 'Staff'],
      [second, 'Staff'],
      [leader, 'Team Leader'],
    ])
      s.users.push(person(key, 'Account', role, key + '@example.test', [page]))
    let key = id()
    while (shardFor(key, 2) !== 0) key = id()
    const l = contact(key, page, 'Fresh lead', Date.now(), id)
    l.owner = owner
    s.leads.push(l)
    return { page, owner, second, leader, key, token: l.token }
  })
}
test('dashboard and single-contact edits use only the assigned shard and keep role checks in force', async () => {
  const { page, owner, leader, second, key } = await fixture()
  const identity = read(other, 'storage-id')
  set(other, 'storage-id', 'unavailable')
  try {
    await dashboard('head', '', null, 503)
    for (const [profile, pid] of [
      [owner, ''],
      [leader, ''],
      ['head', page],
    ]) {
      const view = await dashboard(profile, pid)
      assert.deepEqual(
        view.leads.map((l) => l.id),
        [key],
      )
      assert.equal(view.bookings.length, 0)
      assert.equal(view.spend.length, 0)
    }
    const updated = await dashboard(owner, '', {
      action: 'profile',
      lead: key,
      rev: 0,
      note: 'Checked',
    })
    assert.equal(updated.leads[0].history[0].text, 'Checked')
    assert.deepEqual((await dashboard(second)).leads, [])
    await dashboard(second, '', { action: 'renew', lead: key }, 403)
    assert.deepEqual((await dashboard(leader, 'p0')).leads, [])
    await dashboard('unknown', '', null, 403)
  } finally {
    set(other, 'storage-id', identity)
  }
})
test('index follows owner changes and grant revocation without leaving stale access on reconnect', async () => {
  const { page, owner, leader, second, key } = await fixture()
  await dashboard(leader, '', {
    action: 'profile',
    lead: key,
    rev: 0,
    owner: second,
  })
  await disconnect()
  assert.deepEqual((await dashboard(owner)).leads, [])
  assert.deepEqual(
    (await dashboard(second)).leads.map((l) => l.id),
    [key],
  )
  await dashboard(owner, '', { action: 'renew', lead: key }, 403)
  await contactTransaction([], (s) => {
    s.users.find((u) => u.id === second).pages = []
  })
  assert.deepEqual((await dashboard(second, page)).leads, [])
  await contactTransaction([], (s) => {
    s.pages.find((p) => p.id === page).team = 'Other'
  })
  assert.deepEqual((await dashboard(leader)).leads, [])
  assert.deepEqual(
    (await dashboard('head', page)).leads.map((l) => l.id),
    [key],
  )
})
test('migration rebuilds access indexes without rotating customer links or destroying recovery keys', async () => {
  const { key, owner, token, page } = await fixture()
  const retry = { digest: id(), until: Date.now() + minute }
  await contactTransaction([key], (s) => {
    s.leads[0].retry = retry
  })
  await disconnect()
  const state = JSON.parse(read(ops, 'workspace'))
  delete state.scopeCounts
  set(ops, 'workspace', JSON.stringify(state))
  ops.exec("delete from records where k like 'scope:v1:%'")
  const view = await dashboard(owner)
  assert.deepEqual(
    view.leads.map((l) => l.id),
    [key],
  )
  assert.equal(view.leads[0].token, token)
  assert.deepEqual(
    await contactTransaction([key], (s) => s.leads[0].retry),
    retry,
  )
  const group = 'scope:v1:' + JSON.stringify([page, owner]) + ':' + key[0]
  assert.deepEqual(JSON.parse(read(ops, group)), [key])
  ops.prepare('delete from records where k=?').run(group)
  try {
    await dashboard(owner, '', null, 503)
  } finally {
    set(ops, group, JSON.stringify([key]))
  }
})
test('non-object request bodies return a client error and unsupported methods are declined', async () => {
  for (const path of ['', '?op=book']) {
    for (const body of ['null', '[]', '"text"']) {
      const r = await fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
      assert.equal(r.status, 400)
    }
  }
  assert.equal((await fetch(base, { method: 'PUT' })).status, 405)
})
test('opening an expired booking dispatches its reschedule notice just once without a scheduler', async () => {
  const { key, page, token, owner } = await fixture()
  await contactTransaction([key], (s) => {
    const now = Date.now()
    s.bookings.unshift({
      id: id(),
      lead: key,
      page,
      host: owner,
      version: 1,
      status: 'Pending',
      start: now + 3600000,
      deadline: now - 1,
      cutoff: now - 1,
      attempted: [owner],
    })
  })
  for (let i = 0; i < 2; i++) {
    const r = await fetch(base + '?op=book', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, action: 'view' }),
    })
    assert.equal(r.status, 200)
    assert.equal((await r.json()).booking.status, 'Reschedule')
  }
  const data = await dashboard('head', page)
  assert.deepEqual(
    data.leads[0].messages.map((m) => [m.kind, m.delivery]),
    [['reschedule', 'Local']],
  )
})
test('invalid booking meters survive restart, ignore untrusted forwarding headers, expire and leave no raw IP', async (t) => {
  let clock = Date.now()
  t.mock.method(Date, 'now', () => clock)
  const { token } = await fixture()
  const request = (v, ip) =>
    fetch(base + '?op=book', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ token: v, action: 'view' }),
    })
  for (let i = 0; i < 12; i++) {
    const response = await request(i % 2 === 0 ? id() : 'bad', '192.0.2.' + i)
    assert.equal(response.status, 404)
  }
  await disconnect()
  const rejected = await request(id(), '192.0.2.42')
  assert.equal(rejected.status, 429)
  assert.equal(rejected.headers.get('retry-after'), '60')
  const meters = () =>
    ops.prepare("select k,v from records where k like 'invalid-link:%'").all()
  assert.equal(meters().length, 1)
  assert.equal(meters()[0].v, '12')
  assert.doesNotMatch(meters()[0].k, /127\.0\.0\.1|192\.0\.2\./)
  clock += minute
  assert.equal((await request(token, '192.0.2.42')).status, 200)
  await runTick()
  assert.equal(meters().length, 0)
})
