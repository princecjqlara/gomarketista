import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { day, minute } from '../shared.js'
import { contact } from '../server/seed.js'

process.env.MARKETISTA_DATA = mkdtempSync(join(tmpdir(), 'marketista-privacy-'))
for (const name of [
  'DATABASE_URL',
  'VERCEL',
  'NODE_ENV',
  'ENABLE_SENDS',
  'OPENROUTER_API_KEY',
  'BOOKING_SECRET',
  'RECEIPT_KEY',
  'RECEIPT_RETENTION_DAYS',
])
  delete process.env[name]
const { transaction, id } = await import('../server/store.js')
const { publicBooking, action } = await import('../server/workspace.js')
const { prepareImage, readReceipt, expireReceipts, receiptSettings } =
  await import('../server/receipts.js')

test('indexed booking reads only its contact, preserves the others and limits polling per customer', async (t) => {
  const now = Date.now()
  let clock = now
  t.mock.method(Date, 'now', () => clock)
  const [one, two] = await transaction((s) =>
    s.leads.slice(0, 2).map((l) => ({ action: 'view', token: l.token })),
  )
  const read = (x) =>
    transaction((s) => {
      assert.equal(s.leads.length, 1)
      return publicBooking(s, x)
    }, x)
  for (let i = 0; i < 45; i++) await read(one)
  await assert.rejects(read(one), { status: 429 })
  await read(two)
  clock += minute
  await read(one)
  assert.equal(await transaction((s) => s.leads.length), 60)
})

test('image decoder rejects corrupted or mislabeled uploads and strips metadata from accepted images', async () => {
  const bad =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  await assert.rejects(prepareImage(bad), { status: 400 })
  for (const format of ['jpeg', 'webp', 'png']) {
    const img = await sharp({
      create: { width: 32, height: 10, channels: 3, background: '#123' },
    })
      .withMetadata()
      .toFormat(format)
      .toBuffer()
    const input = 'data:image/' + format + ';base64,' + img.toString('base64')
    const { file } = await prepareImage(input)
    const result = await sharp(
      Buffer.from(file.split(',')[1], 'base64'),
    ).metadata()
    assert.equal(result.format, 'webp')
    assert.equal(result.exif, undefined)
    assert.equal(result.width, 32)
    assert.equal(result.height, 10)
    await assert.rejects(
      prepareImage(input.replace(format, format === 'png' ? 'webp' : 'png')),
      { status: 400 },
    )
  }
})
test('encrypted receipts bind to the original payment and expire only after review without deleting revenue', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  process.env.RECEIPT_KEY = 'bad'
  assert.equal(receiptSettings().ready, false)
  process.env.RECEIPT_KEY = 'ab'.repeat(32)
  process.env.RECEIPT_RETENTION_DAYS = '-2'
  assert.equal(receiptSettings().ready, false)
  process.env.RECEIPT_RETENTION_DAYS = '2'
  const file =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAAUCAIAAAA2kktGAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAGElEQVQokWNgcDlDGDGMKmIYDQKGIRoEAOcl/wEwXiYpAAAAAElFTkSuQmCC'
  const payment = await transaction(async (s, db) => {
    const l = contact(id(), 'p0', 'Sample', now, id)
    l.owner = 'u1'
    s.leads.push(l)
    await action(
      s,
      db,
      s.users.find((u) => u.id === 'u1'),
      {
        action: 'payment',
        lead: l.id,
        paidAt: now,
        amount: 100,
        file,
        offer: 'Starter',
        ref: 'private-test',
      },
    )
    return s.payments[0].id
  })
  await transaction(async (s, db) => {
    const r = s.payments.find((x) => x.id === payment)
    const key = 'receipt:' + r.id
    const raw = await db.get(key)
    assert(raw.startsWith('v1.') && !raw.includes('data:image'))
    await expireReceipts(s, db, now + 7 * day)
    assert.equal(await db.get(key), raw)
    await assert.rejects(readReceipt(db, { ...r, page: 'p1' }, now), {
      status: 503,
    })
    process.env.RECEIPT_KEY = 'cd'.repeat(32)
    await assert.rejects(readReceipt(db, r, now), { status: 503 })
    process.env.RECEIPT_KEY = 'ab'.repeat(32)
    process.env.RECEIPT_RETENTION_DAYS = '0'
    const view = await action(s, db, s.users[0], { action: 'receipt', payment })
    assert.match(view.file, /^data:image\/webp/)
    await action(s, db, s.users[0], {
      action: 'review',
      payment,
      state: 'Verified',
      reason: 'Test',
    })
    assert.equal(r.removeAt, now + 2 * day)
    await expireReceipts(s, db, r.removeAt - 1)
    assert.equal(await db.get(key), raw)
    await assert.rejects(readReceipt(db, r, r.removeAt), { status: 410 })
    await expireReceipts(s, db, r.removeAt)
    await expireReceipts(s, db, r.removeAt)
    assert.equal(await db.get(key), undefined)
    assert.equal(r.state, 'Verified')
    assert.equal(r.amount, 100)
    assert.equal(
      s.audit.filter(
        (a) => a.action === 'Receipt image expired' && a.info === payment,
      ).length,
      1,
    )
  })
})
