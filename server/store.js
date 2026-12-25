import { createHash, createHmac, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import postgres from 'postgres'
import { initial } from './seed.js'
import { visibleIds, updateDirectory } from './directory.js'
const env = process.env
export const demo =
  !env.VERCEL && !env.DATABASE_URL && env.NODE_ENV !== 'production'
export const id = () => randomBytes(16).toString('hex')
export const hash = (s) => createHash('sha256').update(s).digest('hex')
// Hosted contacts store a nonce. Deriving a working URL requires a server secret.
export const linksReady = () => demo || (env.BOOKING_SECRET?.length || 0) >= 32
export function bookingToken(l) {
  if (demo) return l.token
  check(linksReady(), 'Configure BOOKING_SECRET first.', 503)
  return createHmac('sha256', env.BOOKING_SECRET)
    .update(JSON.stringify(['booking-v1', l.page, l.id, l.token]))
    .digest('hex')
    .slice(0, 32)
}
export const retryDigest = (x) =>
  typeof x.retryKey === 'string' && /^[a-f0-9]{32}$/.test(x.retryKey)
    ? hash('retry:' + x.token + ':' + x.retryKey)
    : null
function indexKeys(l) {
  const keys = ['link:' + hash(bookingToken(l))]
  if (l.retry) keys.push('retry:' + l.retry.digest)
  return keys
}
export const bucketFor = (key) => parseInt(hash(key).slice(0, 3), 16)
export const shardFor = (key, n) => bucketFor(key) % n
export function check(condition, message = 'Access denied', status = 403) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
const folder = env.MARKETISTA_DATA || '.marketista'
async function batches(keys, read) {
  const rows = []
  for (let i = 0; i < keys.length; i += 400)
    rows.push(...(await read(keys.slice(i, i + 400))))
  return rows
}
async function database(url, name, suffix = '') {
  if (demo) {
    mkdirSync(folder, { recursive: true })
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(folder + '/' + name + suffix + '.sqlite')
    db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records(k TEXT PRIMARY KEY, v TEXT NOT NULL)',
    )
    const q = db.prepare('SELECT v FROM records WHERE k=?')
    const remove = db.prepare('DELETE FROM records WHERE k=?')
    const up = db.prepare(
      'INSERT INTO records VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v',
    )
    return {
      close: () => db.close(),
      async identity(create) {
        if (create)
          db.prepare(
            "INSERT OR IGNORE INTO records(k,v) VALUES ('storage-id',?)",
          ).run(create)
        return q.get('storage-id')?.v
      },
      async get(k) {
        return q.get(k)?.v
      },
      many(keys) {
        return batches(keys, (part) =>
          db
            .prepare(
              'SELECT k,v FROM records WHERE k IN (' +
                part.map(() => '?').join(',') +
                ')',
            )
            .all(...part),
        )
      },
      async all() {
        return db.prepare("SELECT k,v FROM records WHERE k LIKE 'lead:%'").all()
      },
      async put(k, v) {
        up.run(k, v)
      },
      async remove(k) {
        remove.run(k)
      },
      async clearLinks() {
        db.exec("DELETE FROM records WHERE k LIKE 'link:%' OR k LIKE 'retry:%'")
      },
      async clearMeters(before) {
        db.prepare(
          "DELETE FROM records WHERE k >= 'invalid-link:' AND k < ?",
        ).run(before)
      },
      async lock(fn) {
        db.exec('BEGIN IMMEDIATE')
        try {
          const r = await fn(this)
          db.exec('COMMIT')
          return r
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      },
    }
  }
  check(url, 'Configure the operations and contact databases first.', 503)
  const sql = postgres(url, {
    max: 2,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 8,
    ssl:
      env.NODE_ENV === 'test' && new URL(url).hostname === '127.0.0.1'
        ? false
        : 'require',
  })
  const table = 'marketista_private.' + name
  const adapter = (q) => ({
    close: () => sql.end({ timeout: 1 }),
    // One identity per physical database, shared by both table adapters.
    async identity(create) {
      if (create)
        await q`INSERT INTO marketista_private.operations(k,v) VALUES ('storage-id',${create}) ON CONFLICT(k) DO NOTHING`
      return (
        await q`SELECT v FROM marketista_private.operations WHERE k='storage-id'`
      )[0]?.v
    },
    async get(k) {
      return (await q`SELECT v FROM ${q(table)} WHERE k=${k}`)[0]?.v
    },
    many(keys) {
      return batches(
        keys,
        (part) => q`SELECT k,v FROM ${q(table)} WHERE k IN ${q(part)}`,
      )
    },
    async put(k, v) {
      await q`INSERT INTO ${q(table)} (k,v) VALUES (${k},${v}) ON CONFLICT(k) DO UPDATE SET v=EXCLUDED.v`
    },
    async remove(k) {
      await q`DELETE FROM ${q(table)} WHERE k=${k}`
    },
    async clearLinks() {
      await q`DELETE FROM ${q(table)} WHERE k LIKE 'link:%' OR k LIKE 'retry:%'`
    },
    async clearMeters(before) {
      await q`DELETE FROM ${q(table)} WHERE k LIKE 'invalid-link:%' AND k < ${before}`
    },
    async all() {
      return q`SELECT k,v FROM ${q(table)} WHERE k LIKE 'lead:%'`
    },
    async lock(fn) {
      return q.begin(async (tx) => {
        if (name === 'operations')
          await tx`SELECT pg_advisory_xact_lock(8272639)`
        return fn(adapter(tx))
      })
    },
  })
  return adapter(sql)
}
async function connect() {
  check(linksReady(), 'Configure BOOKING_SECRET first.', 503)
  check(
    demo || env.HEAD_EMAIL?.trim(),
    'Configure HEAD_EMAIL before initialization.',
    503,
  )
  const urls = demo ? ['', ''] : env.CONTACT_DATABASE_URLS?.split('|') || []
  check(
    urls.length > 0 && urls.length <= 4096 && urls.every((x) => demo || x),
    'Missing CONTACT_DATABASE_URLS.',
    503,
  )
  check(
    demo || new Set([env.DATABASE_URL, ...urls]).size === urls.length + 1,
    'Use distinct databases for operations and each contact shard.',
    503,
  )
  const ops = await database(env.DATABASE_URL, 'operations')
  const owner = await ops.identity(id())
  check(
    /^[0-9a-f]{32}$/.test(owner),
    'Operations database is configured as a contact shard.',
    503,
  )
  return {
    ops,
    owner,
    shards: await Promise.all(
      urls.map((url, index) => database(url, 'contacts', '-' + index)),
    ),
  }
}
let pool,
  queue = Promise.resolve()
// The central writer serializes reservations. Each shard has its own durable
// pending batch, so an unrelated contact need not wait for a failed shard.
const mismatch =
  'Contact database identity or order changed. Restore the original shard configuration.'
const misplaced =
  'Contact storage is inconsistent. Check shard placement and backups.'
function decode(row, i, n) {
  let lead
  try {
    lead = JSON.parse(row.v)
  } catch {
    check(false, misplaced, 503)
  }
  check(
    typeof lead?.id === 'string' &&
      row.k === 'lead:' + lead.id &&
      shardFor(lead.id, n) === i,
    misplaced,
    503,
  )
  return lead
}

function databases() {
  return (pool ??= connect().catch((e) => {
    pool = null
    throw e
  }))
}
async function work(fn, lookup, selection, meter) {
  const { ops, owner, shards } = await databases()
  const n = shards.length
  const indexes = shards.map((_, i) => i)
  const flush = async (db, i, expected) => {
    const key = 'pending:' + i
    const batch = await db.get(key)
    if (!batch) return
    const leads = JSON.parse(batch)
    await shards[i].lock(async (tx) => {
      check((await tx.identity()) === expected, mismatch, 503)
      for (const l of leads) {
        check(shardFor(l.id, n) === i, misplaced, 503)
        await tx.put('lead:' + l.id, JSON.stringify(l))
      }
    })
    await db.remove(key)
  }

  const commit = await ops.lock(async (db) => {
    if (meter) checkRate(Number((await db.get(meter)) || 0))
    const raw = await db.get('workspace')
    const s = raw ? JSON.parse(raw) : initial(demo, id)
    check(
      !s.shards || s.shards === n,
      'Contact shard count changed. Migrate before resizing.',
      503,
    )
    s.shards = n
    const bootstrap = !s.routing
    if (bootstrap) {
      // Validate legacy placement before pinning endpoints or replaying writes.
      for (const i of indexes) {
        const rows = await shards[i].all()
        check(
          raw || !rows.length,
          'Refusing to import an existing contact database.',
          503,
        )
        for (const row of rows) decode(row, i, n)
      }
      const identities = []
      for (const i of indexes) {
        const prefix = owner + ':' + n + ':' + i + ':'
        const actual = await shards[i].identity(prefix + id())
        check(actual?.startsWith(prefix), mismatch, 503)
        identities.push(actual)
      }
      // Version 1 fixes 4,096 virtual buckets to their initial owners.
      s.routing = {
        version: 1,
        owner,
        identities,
        counts: indexes.map(() => 0),
      }
      const legacy = JSON.parse((await db.get('pending')) || '[]')
      for (const i of indexes) {
        const batch = legacy.filter((l) => shardFor(l.id, n) === i)
        if (batch.length) await db.put('pending:' + i, JSON.stringify(batch))
      }
      await db.remove('pending')
    }
    const route = s.routing
    check(
      route.version === 1 &&
        route.owner === owner &&
        route.identities.length === n &&
        route.counts.length === n,
      mismatch,
      503,
    )
    const indexVersion = demo
      ? 'demo-v1'
      : hash('links-v1:' + env.BOOKING_SECRET)
    const rebuild = bootstrap || s.linkIndexVersion !== indexVersion
    // Bootstrap the wake-up index once for existing workspaces, without
    // invalidating live booking recovery keys during this migration.
    const buildWakeIndex = !s.nextWake
    const buildDirectory = bootstrap || !s.scopeCounts
    let keys
    if (!rebuild && lookup) {
      let key = await db.get('link:' + hash(lookup.token))
      if (!key && retryDigest(lookup))
        key = await db.get('retry:' + retryDigest(lookup))
      check(key, 'This link has expired. Request a new one in Messenger.', 404)
      const now = Date.now()
      const meter = 'booking-rate:' + key
      const rate = JSON.parse((await db.get(meter)) || 'null')
      const count =
        rate && now < rate.until ? rate : { until: now + 60000, n: 0 }
      check(++count.n <= 45, 'Please wait a minute before retrying.', 429)
      await db.put(meter, JSON.stringify(count))
      keys = [key]
    } else if (!rebuild && selection && !buildDirectory) {
      const ids = await selection(s, db)
      if (ids !== null) keys = [...new Set(ids)]
    }
    if (buildWakeIndex || buildDirectory) keys = undefined
    const selectedKeys = keys && new Set(keys)
    const groups = new Map()
    for (const key of selectedKeys || []) {
      const i = shardFor(key, n)
      if (!groups.has(i)) groups.set(i, [])
      groups.get(i).push(key)
    }
    const selected = keys ? [...groups.keys()] : indexes
    const prev = new Map()
    const loaded = []
    for (const i of selected) {
      check((await shards[i].identity()) === route.identities[i], mismatch, 503)
      await flush(db, i, route.identities[i])
      let rows = []
      if (keys) {
        const requested = groups.get(i)
        rows = await shards[i].many(requested.map((key) => 'lead:' + key))
        if (rows.length !== requested.length) {
          const found = new Set(rows.map((r) => r.k))
          const missing = requested.filter((key) => !found.has('lead:' + key))
          check(
            !lookup &&
              !(await db.many(missing.map((key) => 'contact:' + key))).length,
            misplaced,
            503,
          )
        }
      } else {
        rows = await shards[i].all()
        if (!bootstrap) check(rows.length === route.counts[i], misplaced, 503)
        else route.counts[i] = rows.length
      }
      for (const row of rows) {
        const l = decode(row, i, n)
        check(!prev.has(l.id), misplaced, 503)
        prev.set(l.id, row.v)
        loaded.push(l)
      }
    }
    if (raw) s.leads = loaded
    if (rebuild) {
      await db.clearLinks()
      for (const l of s.leads) delete l.retry
    }
    const result = await fn(s, db)
    const { leads, ...other } = s
    const dirty = leads.filter((l) => prev.get(l.id) !== JSON.stringify(l))
    if (buildDirectory) other.scopeCounts = {}
    await updateDirectory(
      db,
      other.scopeCounts,
      buildDirectory ? leads : dirty,
      prev,
      buildDirectory,
    )
    const batches = new Map()
    for (const l of dirty) {
      const i = shardFor(l.id, n)
      check(!selectedKeys || selectedKeys.has(l.id), misplaced, 503)
      if (!batches.has(i)) batches.set(i, [])
      batches.get(i).push(l)
      if (!prev.has(l.id)) route.counts[i]++
    }
    // The contact directory distinguishes a missing row from a fresh sender.
    const queued = new Set(rebuild ? [] : s.queuedLeads || [])
    const nextWake = buildWakeIndex || rebuild ? {} : s.nextWake
    for (const l of buildWakeIndex || rebuild ? leads : dirty) {
      const due = Math.min(
        l.retry?.until ?? Infinity,
        l.waitlist?.until ?? Infinity,
        ...l.jobs.map((j) => j.due),
      )
      if (Number.isFinite(due)) nextWake[l.id] = due
      else delete nextWake[l.id]
    }
    other.nextWake = nextWake
    for (const l of rebuild ? leads : dirty) {
      const old = prev.get(l.id)
      if (bootstrap || !old)
        await db.put('contact:' + l.id, String(shardFor(l.id, n)))
      const before = old ? indexKeys(JSON.parse(old)) : []
      const after = indexKeys(l)
      for (const k of before) if (!after.includes(k)) await db.remove(k)
      for (const k of after)
        if (rebuild || !before.includes(k)) await db.put(k, l.id)
      if (l.messages.some((m) => m.delivery === 'Queued')) queued.add(l.id)
      else queued.delete(l.id)
    }
    other.queuedLeads = [...queued]
    other.linkIndexVersion = indexVersion
    for (const [i, batch] of batches)
      await db.put('pending:' + i, JSON.stringify(batch))
    const next = JSON.stringify(other)
    if (raw !== next) await db.put('workspace', next)
    return { result, changed: [...batches.keys()], route }
  })
  for (const i of commit.changed)
    await ops.lock((db) => flush(db, i, commit.route.identities[i]))
  return commit.result
}

function serialize(run) {
  const step = queue.then(run)
  queue = step.catch(() => {})
  return step
}
function enqueue(fn, lookup, selection) {
  return serialize(() => work(fn, lookup, selection))
}
const checkRate = (n) =>
  check(n < 12, 'Too many invalid links. Please wait before retrying.', 429)
export const meterPrefix = (now) =>
  'invalid-link:' + String(Math.floor(now / 60000)).padStart(12, '0') + ':'
export function bookingMeter(address, now) {
  const prefix = meterPrefix(now)
  return (
    prefix +
    createHmac('sha256', demo ? 'local-demo' : env.BOOKING_SECRET || '')
      .update(prefix + address)
      .digest('hex')
  )
}
export function bookingTransaction(fn, x, meter) {
  return serialize(() => work(fn, x, null, meter))
}
// Bad links abort the booking transaction. Count them separately so a
// rollback or another serverless instance cannot reset the limit.
export function recordInvalidLink(meter) {
  return serialize(async () => {
    const { ops } = await databases()
    return ops.lock(async (db) => {
      const n = Number((await db.get(meter)) || 0)
      checkRate(n)
      await db.put(meter, String(n + 1))
    })
  })
}
export function transaction(fn, bookingLookup) {
  return enqueue(fn, bookingLookup)
}
// Keep trusted contact selection separate from customer-supplied booking data.
export function contactTransaction(ids, fn) {
  return enqueue(fn, null, typeof ids === 'function' ? ids : () => ids)
}
export function dashboardTransaction(scope, fn) {
  return enqueue(fn, null, async (s, db) => {
    const view = scope(s)
    if (view === null) return null
    return visibleIds(db, s.scopeCounts, view.pages, view.owner)
  })
}
export async function disconnect() {
  await queue
  if (!pool) return
  const { ops, shards } = await pool
  await Promise.all([ops, ...shards].map((db) => db.close?.()))
  pool = undefined
}
