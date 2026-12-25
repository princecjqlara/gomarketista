import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { check, demo, hash } from './store.js'
import { day } from '../shared.js'
import { audit } from './engine.js'

function encryptionKey() {
  const key = process.env.RECEIPT_KEY
  if (!key && demo) return null
  check(
    /^[a-f0-9]{64}$/i.test(key || '') && key !== process.env.BOOKING_SECRET,
    'Configure a separate 32-byte receipt encryption key.',
    503,
  )
  return Buffer.from(key, 'hex')
}

export function receiptSettings() {
  const days = Number(process.env.RECEIPT_RETENTION_DAYS || 0)
  const valid = Number.isInteger(days) && days >= 0 && days <= 3650
  try {
    return {
      ready: valid,
      encrypted: !!encryptionKey(),
      days: valid ? days : 0,
    }
  } catch {
    return { ready: false, encrypted: false, days: 0 }
  }
}

export async function prepareImage(file) {
  const error =
    'Choose a single readable PNG, JPEG or WebP under 2 MB and 16 megapixels.'
  check(typeof file === 'string' && file.length < 2900000, error, 400)
  const match =
    /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(file)
  check(match, error, 400)
  const [, type, encoded] = match
  const data = Buffer.from(encoded, 'base64')
  check(
    data.length >= 32 &&
      data.length <= 2097152 &&
      data.toString('base64') === encoded,
    error,
    400,
  )
  // Restrict decoders before passing untrusted bytes to the image library.
  const prefix = data.subarray(0, 12).toString('hex')
  const ok = {
    png: prefix === '89504e470d0a1a0a0000000d',
    jpeg: prefix.startsWith('ffd8ff'),
    webp: prefix.startsWith('52494646') && prefix.endsWith('57454250'),
  }
  check(ok[type], error, 400)
  try {
    const image = sharp(data, { limitInputPixels: 16000000, failOn: 'warning' })
    const meta = await image.metadata()
    check(meta.format === type && (meta.pages || 1) === 1, error, 400)
    // Decode pixels and discard original metadata, thumbnails and appended bytes.
    const pixels = image.autoOrient().flatten({ background: '#fff' })
    const clean = await pixels.webp({ quality: 95, effort: 2 }).toBuffer()
    check(clean.length <= 2097152, error, 400)
    return {
      digest: hash(data),
      file: 'data:image/webp;base64,' + clean.toString('base64'),
    }
  } catch {
    check(false, error, 400)
  }
}

const context = (r) =>
  Buffer.from(JSON.stringify(['receipt-v1', r.id, r.lead, r.page, r.digest]))
export function sealReceipt(r, file) {
  const key = encryptionKey()
  if (!key) return file
  const iv = randomBytes(12)
  const enc = createCipheriv('aes-256-gcm', key, iv)
  enc.setAAD(context(r))
  const data = Buffer.concat([enc.update(file, 'utf8'), enc.final()])
  return 'v1.' + Buffer.concat([iv, enc.getAuthTag(), data]).toString('base64')
}

export async function readReceipt(db, r, now) {
  check(
    !r.removedAt && !(r.removeAt && now >= r.removeAt),
    'Receipt image expired.',
    410,
  )
  const value = await db.get('receipt:' + r.id)
  check(value, 'Receipt image unavailable.', 404)
  if (demo && value.startsWith('data:image/')) return value
  const key = encryptionKey()
  check(key && value.startsWith('v1.'), 'Receipt needs secure migration.', 503)
  try {
    const data = Buffer.from(value.slice(3), 'base64')
    const dec = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    dec.setAAD(context(r))
    dec.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([dec.update(data.subarray(28)), dec.final()]).toString(
      'utf8',
    )
  } catch {
    check(
      false,
      'Cannot authenticate this receipt. Check its encryption key.',
      503,
    )
  }
}

export async function expireReceipts(s, db, now = Date.now()) {
  let count = 0
  for (const r of s.payments) {
    if (
      r.sample ||
      r.removedAt ||
      r.state === 'Pending' ||
      !r.removeAt ||
      now < r.removeAt
    )
      continue
    await db.remove('receipt:' + r.id)
    r.removedAt = now
    audit(s, 'Scheduler', 'Receipt image expired', r.id)
    if (++count >= 50) break
  }
}

export function scheduleRemoval(r, now) {
  if (r.sample || !r.retentionDays || r.removeAt) return
  r.removeAt = now + r.retentionDays * day
}
