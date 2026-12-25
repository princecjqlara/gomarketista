import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHmac,
} from 'node:crypto'
import { check, contactTransaction, demo, hash, id } from './store.js'
import { pageDefaults } from './seed.js'
import { audit } from './engine.js'
import { minute } from '../shared.js'

const env = process.env
const cookieName = '__Host-marketista-facebook'
const ttl = 10 * minute
const pending = 'facebook:pending'
const timeoutMessage =
  'Facebook authorization expired. Connect again from Settings.'
const origin = () => env.PUBLIC_URL?.replace(/\/$/, '')
const callback = () => origin() + '/api/desk?op=facebookCallback'
const version = () => env.GRAPH_VERSION || 'v27.0'
const validKey = () =>
  /^[a-f0-9]{64}$/i.test(env.META_TOKEN_KEY || '') &&
  ![env.BOOKING_SECRET, env.RECEIPT_KEY].includes(env.META_TOKEN_KEY)
export const facebookReady = () =>
  !demo &&
  validKey() &&
  /^\d+$/.test(env.META_APP_ID || '') &&
  !!env.META_APP_SECRET &&
  /^v\d+\.\d+$/.test(version()) &&
  /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin() || '')

function seal(context, value) {
  check(validKey(), 'Facebook encryption key missing.', 503)
  const iv = randomBytes(12)
  const enc = createCipheriv(
    'aes-256-gcm',
    Buffer.from(env.META_TOKEN_KEY, 'hex'),
    iv,
  )
  enc.setAAD(Buffer.from(env.META_APP_ID + ':' + context))
  const data = Buffer.concat([
    enc.update(JSON.stringify(value), 'utf8'),
    enc.final(),
  ])
  return Buffer.concat([iv, enc.getAuthTag(), data]).toString('base64url')
}
function read(context, data) {
  try {
    const raw = Buffer.from(data, 'base64url')
    const dec = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(env.META_TOKEN_KEY, 'hex'),
      raw.subarray(0, 12),
    )
    dec.setAAD(Buffer.from(env.META_APP_ID + ':' + context))
    dec.setAuthTag(raw.subarray(12, 28))
    return JSON.parse(
      Buffer.concat([dec.update(raw.subarray(28)), dec.final()]).toString(),
    )
  } catch {
    return null
  }
}

export async function pageToken(db, page) {
  if (!page.facebookConnected) return env['PAGE_TOKEN_' + page.id]
  return read('page:' + page.id, await db.get('facebook:page:' + page.id))
}

function cookie(req, res) {
  const value = req.headers.cookie
    ?.split(/;\s*/)
    .find((v) => v.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1)
  return {
    data: read('session', value),
    set(data) {
      const text = data ? seal('session', data) : ''
      check(text.length < 3900, 'Facebook session is too large.', 502)
      res.setHeader(
        'Set-Cookie',
        cookieName +
          '=' +
          text +
          '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' +
          (data ? 600 : 0),
      )
    },
  }
}

async function graph(path, token, params) {
  const url = new URL('https://graph.facebook.com/' + version() + '/' + path)
  const headers = {}
  if (token) {
    headers.authorization = 'Bearer ' + token
    url.searchParams.set(
      'appsecret_proof',
      createHmac('sha256', env.META_APP_SECRET).update(token).digest('hex'),
    )
  }
  const r = await fetch(url, {
    method: params ? 'POST' : 'GET',
    headers,
    body: params ? new URLSearchParams(params) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  const value = await r.json()
  check(
    r.ok && !value.error,
    'Meta rejected this request. Check Page access and app permissions.',
    502,
  )
  return value
}
async function exchange(params) {
  const result = await graph('oauth/access_token', null, {
    client_id: env.META_APP_ID,
    client_secret: env.META_APP_SECRET,
    ...params,
  })
  check(
    typeof result.access_token === 'string' && result.access_token,
    'Facebook authorization failed.',
    502,
  )
  return result.access_token
}

// The callback has no Supabase bearer header. Consume a one-time challenge bound
// to this browser, then require the initiating Head session to select a Page.
export async function facebookCallback(req, res, q) {
  check(
    facebookReady() &&
      req.method === 'GET' &&
      req.headers.host === new URL(origin()).host,
  )
  res.setHeader('Referrer-Policy', 'no-referrer')
  const session = cookie(req, res)
  const state = session.data
  check(
    state?.nonce && state.until > Date.now() && q.get('state') === state.nonce,
    timeoutMessage,
    403,
  )
  await contactTransaction([], async (s, db) => {
    check((await db.get(pending)) === hash(state.nonce), timeoutMessage, 403)
    await db.remove(pending)
  })
  session.set(null)
  let status = 'cancelled'
  if (q.get('code') && !q.has('error')) {
    try {
      const short = await exchange({
        code: q.get('code'),
        redirect_uri: callback(),
      })
      const token = await exchange({
        grant_type: 'fb_exchange_token',
        fb_exchange_token: short,
      })
      session.set({ token, owner: state.owner, until: Date.now() + ttl })
      status = 'choose'
    } catch {
      status = 'failed'
    }
  }
  res.statusCode = 303
  res.setHeader('Location', origin() + '/?facebook=' + status)
  res.end()
}

async function pages(token) {
  const list = []
  let after
  for (let i = 0; i < 10; i++) {
    const query = new URLSearchParams({
      fields: 'id,name,access_token',
      limit: '100',
    })
    if (after) query.set('after', after)
    const batch = await graph('me/accounts?' + query, token)
    check(Array.isArray(batch.data), 'Unable to list Facebook Pages.', 502)
    list.push(
      ...batch.data.filter(
        (p) => /^\d+$/.test(p.id) && p.name && p.access_token,
      ),
    )
    if (!batch.paging?.next) return list
    after = batch.paging.cursors?.after
    if (!after) break
  }
  check(false, 'Select fewer Pages in the Facebook access dialog.', 400)
}

async function messageRoute() {
  const appToken = env.META_APP_ID + '|' + env.META_APP_SECRET
  const subscriptions = await graph(
    env.META_APP_ID + '/subscriptions',
    appToken,
  )
  const hook = subscriptions.data?.find((h) => h.object === 'page' && h.active)
  const url = origin() + '/api/desk?op=webhook'
  return {
    url,
    ready: !!(
      env.META_VERIFY_TOKEN &&
      hook?.callback_url === url &&
      hook.fields?.some((f) => f.name === 'messages')
    ),
  }
}

async function pageFields(pid, token) {
  const existing = await graph(
    pid + '/subscribed_apps?fields=id,subscribed_fields&limit=100',
    token,
  )
  check(
    Array.isArray(existing.data) && !existing.paging?.next,
    'Could not verify existing Page subscriptions.',
    502,
  )
  const app = existing.data.find((item) => item.id === env.META_APP_ID)
  check(
    !app || Array.isArray(app.subscribed_fields),
    'Could not verify existing Page fields.',
    502,
  )
  return app?.subscribed_fields || []
}

async function subscribe(pid, token) {
  check(
    (await messageRoute()).ready,
    'Page saved. Set the Meta Page webhook to this workspace with the messages field, then retry subscription.',
    409,
  )
  const fields = await pageFields(pid, token)
  if (!fields.includes('messages')) {
    const result = await graph(pid + '/subscribed_apps', token, {
      subscribed_fields: [...fields, 'messages'].join(','),
    })
    check(result.success, 'Facebook could not subscribe the Page.', 502)
    const saved = await pageFields(pid, token)
    check(
      saved.includes('messages') &&
        fields.every((field) => saved.includes(field)),
      'Facebook has not confirmed the Page subscription. Check again shortly.',
      502,
    )
  }
}

export async function facebookAction(req, res, x, head) {
  check(
    facebookReady() &&
      req.method === 'POST' &&
      req.headers.host === new URL(origin()).host,
  )
  const owner = hash(req.headers.authorization)
  const session = cookie(req, res)
  if (x.action === 'start') {
    const nonce = id()
    await contactTransaction([], async (s, db) => {
      head(s)
      await db.put(pending, hash(nonce))
    })
    session.set({ nonce, owner, until: Date.now() + ttl })
    const url = new URL(
      'https://www.facebook.com/' + version() + '/dialog/oauth',
    )
    url.search = new URLSearchParams({
      client_id: env.META_APP_ID,
      redirect_uri: callback(),
      state: nonce,
      response_type: 'code',
      scope:
        'pages_show_list,pages_read_engagement,pages_manage_metadata,pages_messaging',
    })
    return { url: url.href }
  }
  await contactTransaction([], (s) => head(s))
  if (x.action === 'routing') return messageRoute()
  if (x.action === 'finish') {
    session.set(null)
    return { ok: true }
  }
  const pid = x.page
  if (x.action === 'subscribe') {
    const token = await contactTransaction([], async (s, db) => {
      head(s)
      const p = s.pages.find((p) => p.id === pid)
      check(p?.facebookConnected && /^\d+$/.test(pid))
      return pageToken(db, p)
    })
    check(token, 'Please reconnect this Page.', 409)
    await subscribe(pid, token)
    await contactTransaction([], async (s, db) => {
      const u = head(s)
      const p = s.pages.find((p) => p.id === pid)
      check(
        p?.facebookConnected && (await pageToken(db, p)) === token,
        'Page connection changed. Try again.',
        409,
      )
      p.facebookSubscribed = true
      audit(s, u.name, 'Subscribed to Page messages', pid)
    })
    return { ok: true }
  }
  const data = session.data
  check(
    data?.token && data.owner === owner && data.until > Date.now(),
    timeoutMessage,
    403,
  )
  check(['list', 'connect'].includes(x.action), 'Invalid Facebook action.', 400)
  const choices = await pages(data.token)
  if (x.action === 'list')
    return { pages: choices.map(({ id, name }) => ({ id, name })) }
  const choice = choices.find((p) => p.id === pid)
  check(choice, 'Choose a Page authorized by Facebook.', 403)
  const team = typeof x.team === 'string' ? x.team.trim() : ''
  check(team && team.length <= 100, 'Enter a team name.', 400)
  await contactTransaction([], async (s, db) => {
    const u = head(s)
    let p = s.pages.find((v) => v.id === pid)
    if (!p) {
      p = { ...pageDefaults(pid, choice.name.slice(0, 100)), team }
      s.pages.push(p)
    }
    await db.put(
      'facebook:page:' + pid,
      seal('page:' + pid, choice.access_token),
    )
    p.facebookConnected = true
    p.facebookSubscribed = false
    audit(s, u.name, 'Connected Facebook Page', pid)
  })
  return { ok: true }
}
