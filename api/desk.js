import { createHmac, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { waitUntil } from '@vercel/functions'
import {
  bookingTransaction,
  bookingMeter,
  recordInvalidLink,
  meterPrefix,
  contactTransaction,
  dashboardTransaction,
  check,
  demo,
  id,
  hash,
  bookingToken,
  linksReady,
} from '../server/store.js'
import { contact } from '../server/seed.js'
import {
  snapshot,
  dashboardScope,
  action,
  publicBooking,
  canSee,
} from '../server/workspace.js'
import { expireReceipts, prepareImage } from '../server/receipts.js'
import {
  passages,
  embed,
  answer,
  answerBurst,
  inbound,
  optOut,
  reviewInput,
  reviewNudge,
} from '../server/assistant.js'
import { tick, allowed, current, pageOf } from '../server/engine.js'
import { utility, syncSpend } from '../server/meta.js'
import {
  facebookAction,
  facebookCallback,
  pageToken,
} from '../server/facebook.js'
import { active, minute } from '../shared.js'
const env = process.env
const eq = (a, b) =>
  typeof a === 'string' &&
  !!a &&
  !!b &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))
async function body(req, limit = 3200000) {
  let chunks = [],
    size = 0
  for await (const part of req) {
    size += part.length
    check(size <= limit, 'Request too large.', 413)
    chunks.push(Buffer.from(part))
  }
  return Buffer.concat(chunks)
}
async function requestObject(req, limit) {
  const value = JSON.parse((await body(req, limit)).toString())
  check(
    value && typeof value === 'object' && !Array.isArray(value),
    'Expected a JSON object.',
    400,
  )
  return value
}
async function auth(req) {
  if (demo) return { id: req.headers['x-profile'] || 'head' }
  check(
    env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.HEAD_EMAIL,
    'Finish server configuration first.',
    503,
  )
  const h = req.headers.authorization
  check(h?.startsWith('Bearer '), 'Please sign in.', 401)
  const r = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: h },
  })
  check(r.ok, 'Please sign in again.', 401)
  const u = await r.json()
  check(u.email_confirmed_at && u.email, 'Verified email required.')
  return { email: u.email.toLowerCase() }
}
function user(s, a) {
  const u = s.users.find((u) => (demo ? u.id === a.id : u.email === a.email))
  check(u && !u.suspended, 'Account unavailable or suspended.', 403)
  return u
}
async function dispatch(only) {
  const jobs = await contactTransaction(
    (s) => (s.queuedLeads || []).filter((k) => !only || only.has(k)),
    (s) => {
      const q = []
      for (const l of s.leads.filter((l) => !only || only.has(l.id)))
        for (const m of l.messages) {
          if (m.delivery !== 'Queued' || q.length >= 20) continue
          if (!allowed(s, l, m, Date.now())) {
            m.delivery = 'Skipped'
            continue
          }
          if (demo) {
            m.delivery = 'Local'
            continue
          }
          if (
            !l.psid ||
            env.ENABLE_SENDS !== 'true' ||
            !(env['PAGE_TOKEN_' + l.page] || pageOf(s, l)?.facebookConnected) ||
            !env.PUBLIC_URL?.startsWith('https://')
          ) {
            m.delivery = 'Not connected'
            continue
          }
          m.delivery = 'Sending'
          const costKey = l.page + new Date().toISOString().slice(0, 10)
          const review =
            m.kind === 'nudge' &&
            env.OPENROUTER_API_KEY &&
            (s.aiSpend[costKey] || 0) < Number(env.DAILY_AI_USD || 5)
          q.push({
            mid: m.id,
            lead: l.id,
            costKey,
            review: review ? reviewInput(l) : null,
          })
        }
      return q
    },
  )
  await Promise.all(
    jobs.map(async (j) => {
      const result = j.review
        ? await reviewNudge(j.review).catch(() => ({
            decision: 'wait',
            cost: 0,
          }))
        : null
      const job = await contactTransaction([j.lead], async (s, db) => {
        const l = s.leads.find((l) => l.id === j.lead),
          m = l.messages.find((m) => m.id === j.mid)
        if (result)
          s.aiSpend[j.costKey] = (s.aiSpend[j.costKey] || 0) + result.cost
        if (!allowed(s, l, m, Date.now())) {
          m.delivery = 'Skipped'
          return
        }
        if (result && result.decision !== 'send') {
          m.delivery = 'Held by Jev'
          if (result.decision === 'hold') {
            l.mode = 'Human'
            l.jobs = []
          }
          return
        }
        const token = await pageToken(db, pageOf(s, l))
        if (!token) {
          m.delivery = 'Not connected'
          return
        }
        if (m.utility)
          return {
            token,
            page: l.page,
            body: {
              recipient: { id: l.psid },
              message: utility(pageOf(s, l), l, current(s, l), m.kind),
              messaging_type: 'UTILITY',
            },
          }
        const message = m.card
          ? {
              attachment: {
                type: 'template',
                payload: {
                  template_type: 'button',
                  text: m.text.slice(0, 640),
                  buttons: [
                    {
                      type: 'web_url',
                      url:
                        env.PUBLIC_URL.replace(/\/$/, '') +
                        '/book#' +
                        bookingToken(l),
                      title: m.booking ? 'View meeting' : 'Pumili ng oras',
                    },
                  ],
                },
              },
            }
          : { text: m.text }
        return {
          token,
          page: l.page,
          body: {
            recipient: { id: l.psid },
            message,
            messaging_type:
              m.kind === 'sales' || m.kind === 'manual' ? 'RESPONSE' : 'UPDATE',
          },
        }
      })
      if (!job) return
      let status = 'Unknown',
        ref
      try {
        const response = await fetch(
          'https://graph.facebook.com/' +
            (env.GRAPH_VERSION || 'v27.0') +
            '/' +
            job.page +
            '/messages',
          {
            method: 'POST',
            signal: AbortSignal.timeout(8000),
            headers: {
              'Content-Type': 'application/json',
              authorization: 'Bearer ' + job.token,
            },
            body: JSON.stringify(job.body),
          },
        )
        const data = await response.json()
        status = response.ok
          ? 'Sent'
          : 'Failed ' + (data.error?.code || response.status)
        ref = data.message_id
      } catch {}
      await contactTransaction([j.lead], (s) => {
        const m = s.leads
          .find((l) => l.id === j.lead)
          .messages.find((m) => m.id === j.mid)
        m.delivery = status
        m.providerId = ref
      })
    }),
  )
}
export async function webhook(payload, now = Date.now()) {
  // A retry can arrive before the first scheduled tick after downtime.
  // Establish the boundary while holding the same lock used for intake.
  function events(s) {
    if (now - s.tick > 110000 && !(s.resume > s.tick)) s.resume = now
    const valid = []
    for (const entry of payload.entry || []) {
      const p = s.pages.find((p) => p.id === String(entry?.id))
      if (!p || !Array.isArray(entry.messaging)) continue
      for (const item of entry.messaging) {
        if (!item) continue
        const m = item.message,
          t = Number(item.timestamp),
          psid = item.sender?.id
        if (
          !m ||
          m.is_echo ||
          typeof psid !== 'string' ||
          !psid ||
          typeof m.mid !== 'string' ||
          !m.mid ||
          (m.text != null &&
            (typeof m.text !== 'string' ||
              !m.text.trim() ||
              m.text.length > 4000)) ||
          String(item.recipient?.id) !== p.id ||
          !Number.isFinite(t) ||
          t < p.activeSince ||
          t > now + 10000
        )
          continue
        const key = hash(JSON.stringify([p.id, psid]))
        // Meta timestamps the message before HTTP delivery. Allow a small
        // transit window at recovery without moving the outbound cutoff.
        const stale = t < Math.max((s.resume || 0) - 5000, now - 2 * minute)
        const stop = optOut(m.text || '')
        if (!stale || stop)
          valid.push({ p, key, m, psid, t, item, stale, stop })
      }
    }
    return valid.sort((a, b) => a.t - b.t)
  }
  return contactTransaction(
    (s) => events(s).map((v) => v.key),
    (s) => {
      const replies = []
      for (const { p, key, m, psid, t, item, stale, stop } of events(s)) {
        let l = s.leads.find((l) => l.id === key)
        if (stale || (l && t < l.last)) {
          // Honor a delayed opt-out for a known sender without importing the
          // old message, creating a contact, or reopening the send window.
          if (stop && l && l.mode !== 'Stopped') {
            delete l.waitlist
            l.mode = 'Stopped'
            l.jobs = []
            l.rev++
            l.optedOutAt = t
          }
          continue
        }
        if (!l) {
          l = contact(key, p.id, 'Messenger • ' + String(psid).slice(-4), t, id)
          l.psid = psid
          const ref = m.referral || item.referral
          l.ad = String(ref?.ad_id || '')
          l.adOrigin = !!(m.text && ref?.source === 'ADS' && l.ad)
          s.leads.unshift(l)
        }
        if (l.messages.some((x) => x.ref === m.mid)) continue
        p.lastMessengerAt = Math.max(p.lastMessengerAt || 0, t)
        if (!m.text && l.mode !== 'Stopped') l.mode = 'Human'
        const ctx = inbound(
          s,
          l,
          m.text || '[Attachment • review in Facebook]',
          t,
          m.mid,
          false,
        )
        if (ctx) replies.push(ctx)
      }
      // A burst of messages should only generate a reply to the last live turn.
      const latest = new Map(s.leads.map((l) => [l.id, l]))
      return replies.filter(
        (ctx) =>
          latest.get(ctx.lead).mode === 'Active' &&
          latest.get(ctx.lead).rev === ctx.rev,
      )
    },
  )
}
export async function runTick() {
  // Take one timestamp inside the storage lock for selection and execution.
  // Calendar reallocation needs every active meeting, including old holds.
  let now
  await contactTransaction(
    (s) => {
      now = Date.now()
      return [
        ...Object.keys(s.nextWake || {}).filter(
          (key) => s.nextWake[key] <= now,
        ),
        ...s.bookings.filter(active).map((b) => b.lead),
      ]
    },
    async (s, db) => {
      tick(s, now ?? Date.now())
      await db.clearMeters(meterPrefix(now ?? Date.now()))
      await expireReceipts(s, db)
    },
  )
  await dispatch()
  if (new Date().getUTCMinutes() % 15 === 0) await syncSpend()
}
// All booking conflicts are resolved against the central calendar. Only
// contact data needed by this action is read from the physical shards.
function actionContacts(s, x, newId) {
  const one = (key) =>
    typeof key === 'string' && /^[a-f0-9]{32,64}$/.test(key) ? [key] : []
  switch (x.action) {
    case 'new':
      return [newId]
    case 'schedule':
    case 'suspend':
    case 'member':
    case 'assignPages':
    case 'settings':
      return s.bookings.filter(active).map((b) => b.lead)
    case 'meeting':
      return one(s.bookings.find((b) => b.id === x.booking)?.lead)
    case 'review':
    case 'receipt':
      return one(s.payments.find((r) => r.id === x.payment)?.lead)
    case 'page':
    case 'knowledge':
    case 'spend':
      return []
    default:
      return one(x.lead)
  }
}
function source(req) {
  const forwarded = env.VERCEL === '1' && req.headers['x-forwarded-for']
  return typeof forwarded === 'string' && isIP(forwarded.trim())
    ? forwarded.trim()
    : req.socket?.remoteAddress || 'unknown'
}
export default async function desk(req, res) {
  let meter
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  const send = (v, status = 200) => {
    res.statusCode = status
    res.end(JSON.stringify(v))
  }
  try {
    check(['GET', 'POST'].includes(req.method), 'Method not allowed.', 405)
    const url = new URL(req.url, 'http://localhost'),
      q = url.searchParams,
      op = q.get('op')
    if (op === 'config')
      return send({
        demo,
        ready:
          demo ||
          !!(
            env.DATABASE_URL &&
            env.CONTACT_DATABASE_URLS &&
            env.SUPABASE_URL &&
            env.SUPABASE_ANON_KEY &&
            env.HEAD_EMAIL &&
            linksReady()
          ),
        url: env.SUPABASE_URL,
        key: env.SUPABASE_ANON_KEY,
      })
    if (op === 'facebookCallback') return await facebookCallback(req, res, q)
    if (op === 'tick') {
      check(
        !demo &&
          env.CRON_SECRET &&
          eq(req.headers.authorization, 'Bearer ' + env.CRON_SECRET),
      )
      await runTick()
      return send({ ok: true })
    }
    if (op === 'webhook') {
      check(!demo && env.META_APP_SECRET && env.META_VERIFY_TOKEN)
      if (req.method === 'GET') {
        check(
          eq(q.get('hub.verify_token'), env.META_VERIFY_TOKEN) &&
            q.get('hub.mode') === 'subscribe',
        )
        res.setHeader('Content-Type', 'text/plain')
        return res.end(q.get('hub.challenge'))
      }
      const raw = await body(req)
      check(
        eq(
          req.headers['x-hub-signature-256'],
          'sha256=' +
            createHmac('sha256', env.META_APP_SECRET).update(raw).digest('hex'),
        ),
      )
      const payload = JSON.parse(raw.toString())
      check(
        payload?.object === 'page' && Array.isArray(payload.entry),
        'Invalid Page event.',
        400,
      )
      const replies = await webhook(payload)
      const job = Promise.allSettled(replies.map(answerBurst)).then(() =>
        dispatch(new Set(replies.map((r) => r.lead))),
      )
      if (env.VERCEL) waitUntil(job)
      else await job
      return send({ ok: true })
    }
    if (req.method === 'POST') {
      check(
        req.headers['content-type']?.startsWith('application/json'),
        'Use JSON.',
        415,
      )
      if (req.headers.origin)
        check(new URL(req.headers.origin).host === req.headers.host)
    }
    if (op === 'book') {
      check(req.method === 'POST')
      meter = bookingMeter(source(req), Date.now())
      const x = await requestObject(req, 10000)
      check(
        typeof x?.token === 'string' && /^[a-f0-9]{32}$/.test(x.token),
        'Invalid booking link.',
        404,
      )
      const { result, lead } = await bookingTransaction(
        (s) => {
          let lead
          const result = publicBooking(s, x, (id) => {
            lead = id
          })
          if (
            ['book', 'cancel', 'withdraw'].includes(x.action) &&
            !result.recovered
          )
            lead = s.bookings.find((b) => b.id === result.booking?.id)?.lead
          return { result, lead }
        },
        x,
        meter,
      )
      if (lead) await dispatch(new Set([lead]))
      return send(result)
    }
    const a = await auth(req)
    if (op === 'facebook') {
      check(!demo && req.method === 'POST')
      const x = await requestObject(req, 4096)
      return send(
        await facebookAction(req, res, x, (s) => {
          const actor = user(s, a)
          check(actor.role === 'Head')
          return actor
        }),
      )
    }
    const selected = q.get('page') || ''
    let extra = {}
    if (req.method === 'POST') {
      const x = await requestObject(req)
      check(typeof x?.action === 'string', 'Invalid action.', 400)
      const newId = x.action === 'new' ? id() : undefined
      const select = (s) => {
        user(s, a)
        return actionContacts(s, x, newId)
      }
      let vectors = []
      if (x.action === 'knowledge') {
        await contactTransaction([], (s) => check(user(s, a).role === 'Head'))
        vectors = await embed(passages(String(x.knowledge).slice(0, 20000)))
      }
      let prepared
      if (x.action === 'payment') {
        await contactTransaction(select, (s) =>
          check(
            canSee(
              user(s, a),
              s.leads.find((l) => l.id === x.lead),
              s,
            ),
          ),
        )
        // Keep image decoding outside the booking lock. Recheck grants at commit.
        prepared = await prepareImage(x.file)
      }
      const affected = new Set()
      const { ctx, ...result } = await contactTransaction(select, (s, db) => {
        for (const key of actionContacts(s, x, newId)) affected.add(key)
        return action(s, db, user(s, a), x, vectors, prepared, newId)
      })
      extra = result
      if (ctx) await answer(ctx)
      if (
        [
          'incoming',
          'new',
          'reply',
          'meeting',
          'settings',
          'member',
          'assignPages',
          'suspend',
          'schedule',
        ].includes(x.action)
      ) {
        if (affected.size) await dispatch(affected)
      }
    }
    return send({
      ...extra,
      data: await dashboardTransaction(
        (s) => dashboardScope(s, user(s, a), selected),
        (s) => snapshot(s, user(s, a), selected),
      ),
    })
  } catch (failure) {
    let err = failure
    if (meter && (err.status === 404 || err instanceof SyntaxError)) {
      try {
        await recordInvalidLink(meter)
      } catch (e) {
        err = e
      }
    }
    if (err.status === 429) res.setHeader('Retry-After', '60')
    if (err instanceof SyntaxError)
      return send({ error: 'Invalid request body.' }, 400)
    if (!err.status)
      console.error('Marketista request', err.name, err.code || 'failed')
    send(
      {
        error: err.status
          ? err.message
          : 'Request could not be completed. Check your configuration.',
      },
      err.status || 500,
    )
  }
}
