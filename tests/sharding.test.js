import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { dateKey, day, active } from '../shared.js'
import { contact } from '../server/seed.js'

const dir = mkdtempSync(join(tmpdir(), 'marketista-routing-'))
process.env.MARKETISTA_DATA = dir
for (const k of [
  'DATABASE_URL',
  'VERCEL',
  'NODE_ENV',
  'ENABLE_SENDS',
  'OPENROUTER_API_KEY',
])
  delete process.env[k]
const { transaction, contactTransaction, disconnect, hash, shardFor, id } =
  await import('../server/store.js')
const { default: desk, webhook, runTick } = await import('../api/desk.js')
const { publicBooking } = await import('../server/workspace.js')
const { slots } = await import('../server/engine.js')
const { answer } = await import('../server/assistant.js')
const server = createServer(desk)
let base, ops, shards
const read = (db, key) =>
  db.prepare('select v from records where k=?').get(key)?.v
const rows = (db) =>
  db.prepare("select k,v from records where k like 'lead:%'").all()
const book = (x) => transaction((s) => publicBooking(s, x), x)
const lookup = (l, extra = {}) => ({ token: l.token, action: 'view', ...extra })
const request = async (x) => {
  const response = await fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(x),
  })
  return { status: response.status, body: await response.json() }
}
function event(page, sender, mid) {
  return {
    id: page,
    messaging: [
      {
        sender: { id: sender },
        recipient: { id: page },
        timestamp: Date.now(),
        message: { mid, text: 'Magkano po?' },
      },
    ],
  }
}
const messengerId = (page, sender) => hash(JSON.stringify([page, sender]))
before(async () => {
  await transaction(() => {})
  const open = (name) => new DatabaseSync(join(dir, name + '.sqlite'))
  ops = open('operations')
  shards = [open('contacts-0'), open('contacts-1')]
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + server.address().port + '/api/desk?op=book'
})
after(async () => {
  server.close()
  await disconnect()
  for (const db of [ops, ...shards]) db.close()
})

test('a delayed webhook during recovery is dropped even when the scheduler has not restarted', async () => {
  const now = Date.now()
  await transaction((s) => {
    s.tick = now - 180000
  })
  const delayed = event('p0', 'delayed', 'old')
  delayed.messaging[0].timestamp = now - 10000
  assert.equal((await webhook({ entry: [delayed] }, now)).length, 0)
  assert.equal(
    await transaction((s) => s.leads.some((l) => l.psid === 'delayed')),
    false,
  )
  await transaction((s) => {
    s.tick = Date.now()
  })
})
test('1,024 fresh Page contacts land on their expected physical shards exactly once and survive restart', async (t) => {
  const entry = []
  for (let i = 0; i < 512; i++)
    for (const page of ['p0', 'p1'])
      entry.push(event(page, 'sample-' + i, 'mid-' + i))
  const payload = { entry }
  assert.equal((await webhook(payload)).length, 1024)
  assert.equal((await webhook(payload)).length, 0)
  const scoped = await fetch(base.split('?')[0] + '?page=p0', {
    headers: { 'x-profile': 'u0' },
  })
  assert.equal(scoped.status, 200)
  const pageData = (await scoped.json()).data
  assert.ok(pageData.leads.every((l) => l.page === 'p0'))
  assert.equal(
    pageData.leads.filter((l) => l.name.startsWith('Messenger')).length,
    512,
  )
  const counts = [0, 0],
    seen = new Set()
  for (const [index, db] of shards.entries()) {
    for (const row of rows(db)) {
      const l = JSON.parse(row.v)
      assert.equal(row.k, 'lead:' + l.id)
      assert.equal(shardFor(l.id, 2), index)
      assert(!seen.has(l.id))
      seen.add(l.id)
      if (!l.psid?.startsWith('sample-')) continue
      assert.equal(messengerId(l.page, l.psid), l.id)
      assert.equal(l.messages.length, 1)
      counts[index]++
    }
  }
  assert.equal(counts[0] + counts[1], 1024)
  assert(counts.every((n) => n > 400))
  t.diagnostic('Synthetic contacts per shard ' + counts.join(' / '))
  await disconnect()
  assert.equal(await transaction((s) => s.leads.length), 1084)
  assert.deepEqual(
    await transaction((s) => s.routing.counts),
    shards.map((db) => rows(db).length),
  )
})

async function prepare(count) {
  return transaction((s) => {
    s.bookings = []
    const tomorrow = dateKey(Date.now() + day)
    for (const u of s.users) u.days = u.id === 'u1' ? [tomorrow] : []
    const host = s.users.find((u) => u.id === 'u1')
    host.cap = 1
    const clients = []
    for (let i = 0; i < count; i++) {
      let key
      do {
        key = id()
      } while (shardFor(key, 2) !== i % 2)
      const l = contact(key, i % 2 ? 'p1' : 'p0', 'Test', Date.now(), id)
      l.answers = {
        business: 'Cafe',
        goal: 'Sales',
        ads: 'First time',
        budget: '500',
      }
      s.leads.push(l)
      clients.push(l)
    }
    const time = slots(s, clients[0])[0]
    assert.ok(time)
    return clients.map((l) =>
      lookup(l, { action: 'book', retryKey: id(), rev: l.rev, time }),
    )
  })
}
test('20 simultaneous HTTP reservations across two Pages and shards yield exactly one hold for one host', async (t) => {
  const attempts = await prepare(20)
  const result = await Promise.all(attempts.map(request))
  const held = result.filter((x) => x.status === 200)
  assert.equal(held.length, 1)
  assert.equal(result.filter((x) => x.status === 409).length, 19)
  assert.equal(held[0].body.booking.status, 'Pending')
  assert.equal(await transaction((s) => s.bookings.filter(active).length), 1)
  t.diagnostic('1 reservation and 19 conflicts')
})

test('failed contact write preserves a central hold and allows the other shard to process an inquiry', async () => {
  const [a, b] = await prepare(2)
  shards[0].exec(
    "create trigger offline before insert on records when NEW.k like 'lead:%' begin select raise(abort,'offline'); end",
  )
  try {
    await assert.rejects(book(a), /offline/)
    assert.equal(JSON.parse(read(ops, 'workspace')).bookings.length, 1)
    assert.equal(JSON.parse(read(ops, 'pending:0')).length, 1)
    await assert.rejects(
      transaction(() => {}),
      /offline/,
    )
    assert.equal((await book(lookup(b))).slots.length, 0)
    await assert.rejects(book(b), { status: 409 })
    let sender = 'healthy'
    while (shardFor(messengerId('p1', sender), 2) !== 1) sender += 'x'
    const [ctx] = await webhook({
      entry: [event('p1', sender, 'fresh-while-down')],
    })
    await answer(ctx)
    assert.equal(
      JSON.parse(read(shards[1], 'lead:' + ctx.lead)).messages.at(-1).by,
      'Assistant',
    )
    assert.ok(read(ops, 'pending:0'))
    assert.equal(read(ops, 'pending:1'), undefined)
  } finally {
    shards[0].exec('drop trigger offline')
  }
  await disconnect()
  const { recovered, booking } = await book(a)
  assert.equal(recovered, true)
  assert.equal(booking.status, 'Pending')
  assert.equal(read(ops, 'pending:0'), undefined)
  assert.equal(await transaction((s) => s.bookings.length), 1)
  const lead = await transaction((s) =>
    s.leads.find((l) => l.id === s.bookings[0].lead),
  )
  assert.equal(lead.messages.filter((m) => m.kind === 'reservation').length, 1)
})

test('wrong physical identity, missing contacts and misplaced records fail before updating any customer', async () => {
  const db = shards[1]
  const identity = read(db, 'storage-id')
  const row = rows(db).find(({ v }) =>
    JSON.parse(v).psid?.startsWith('sample-'),
  )
  const l = JSON.parse(row.v)
  const get = () => contactTransaction([l.id], (s) => s.leads[0].name)
  const put = db.prepare('insert or replace into records(k,v) values (?,?)')
  put.run('storage-id', 'replaced')
  try {
    await assert.rejects(get(), { status: 503 })
  } finally {
    put.run('storage-id', identity)
  }
  db.prepare('delete from records where k=?').run(row.k)
  try {
    await assert.rejects(get(), { status: 503 })
    await assert.rejects(
      webhook({ entry: [event(l.page, l.psid, 'unexpected-recreation')] }),
      { status: 503 },
    )
    await assert.rejects(
      transaction(() => {}),
      { status: 503 },
    )
    assert.equal(read(db, row.k), undefined)
    const wrong = rows(shards[0])[0]
    put.run(wrong.k, wrong.v)
    try {
      await assert.rejects(
        transaction(() => {}),
        { status: 503 },
      )
    } finally {
      db.prepare('delete from records where k=?').run(wrong.k)
    }
  } finally {
    put.run(row.k, row.v)
  }
  assert.equal(await get(), l.name)
})

test('scheduler skips unrelated shards, consumes a due retry once, and preserves the index after a restart', async () => {
  const [a, b] = await prepare(2)
  const [due, later] = await transaction((s) => {
    for (const l of s.leads) {
      l.jobs = []
      delete l.retry
      for (const m of l.messages)
        if (m.delivery === 'Queued') m.delivery = 'Local'
    }
    const due = s.leads.find((l) => l.token === a.token)
    const later = s.leads.find((l) => l.token === b.token)
    due.retry = { digest: id(), until: Date.now() - 1 }
    later.jobs = [{ type: 'unopened', due: Date.now() + day }]
    return [due.id, later.id]
  })
  await disconnect()
  const db = shards[1]
  const identity = read(db, 'storage-id')
  const put = db.prepare('insert or replace into records(k,v) values (?,?)')
  put.run('storage-id', 'unavailable')
  try {
    await runTick()
    const wake = JSON.parse(read(ops, 'workspace')).nextWake
    assert.equal(wake[due], undefined)
    assert.ok(wake[later] > Date.now())
    assert.equal(JSON.parse(read(shards[0], 'lead:' + due)).retry, undefined)
    await runTick()
    await assert.rejects(
      transaction(() => {}),
      { status: 503 },
    )
  } finally {
    put.run('storage-id', identity)
  }
  await contactTransaction([later], (s) => {
    s.leads[0].jobs = []
  })
  assert.equal(JSON.parse(read(ops, 'workspace')).nextWake[later], undefined)
})
