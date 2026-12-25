import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

test(
  'hosted path uses SQL, verified identity, signed fresh events, original Page and authenticated cron',
  { timeout: 180000 },
  async (t) => {
    const ddl = await readFile(
      new URL('../schema.sql', import.meta.url),
      'utf8',
    )
    const sockets = []
    const dbs = []
    const originalFetch = globalThis.fetch
    let store, server
    t.after(async () => {
      globalThis.fetch = originalFetch
      server?.close()
      await store?.disconnect()
      for (const s of sockets) await s.stop()
      for (const db of dbs) await db.close()
    })
    const urls = []
    for (let i = 0; i < 3; i++) {
      const db = await PGlite.create()
      dbs.push(db)
      await db.exec('create role anon; create role authenticated;')
      await db.exec(ddl)
      await db.exec(ddl)
      const socket = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0 })
      await socket.start()
      sockets.push(socket)
      urls.push(
        'postgres://postgres:postgres@' + socket.getServerConn() + '/postgres',
      )
    }
    delete process.env.VERCEL
    delete process.env.OPENROUTER_API_KEY
    delete process.env.META_ADS_TOKEN
    delete process.env.RECEIPT_KEY
    delete process.env.RECEIPT_RETENTION_DAYS
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: urls[0],
      CONTACT_DATABASE_URLS: urls.slice(1).join('|'),
      SUPABASE_URL: 'https://auth.invalid',
      SUPABASE_ANON_KEY: 'public',
      HEAD_EMAIL: 'head@example.test',
      META_VERIFY_TOKEN: 'test-verify',
      META_APP_SECRET: 'test-secret',
      PAGE_TOKEN_101: 'test-page',
      ENABLE_SENDS: 'true',
      CRON_SECRET: 'test-cron',
      BOOKING_SECRET: 'test-only-booking-key-for-local-integration',
      PUBLIC_URL: 'https://book.invalid',
    })
    const { default: desk } = await import('../api/desk.js')
    store = await import('../server/store.js')
    assert.equal(store.demo, false)
    server = createServer(desk)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = 'http://127.0.0.1:' + server.address().port + '/api/desk'
    const sends = []
    globalThis.fetch = async (url, init) => {
      if (String(url) === 'https://auth.invalid/auth/v1/user')
        return Response.json({
          email: 'head@example.test',
          email_confirmed_at: new Date().toISOString(),
        })
      if (String(url).startsWith('https://graph.facebook.com/')) {
        sends.push({
          url: String(url),
          auth: init.headers.authorization,
          body: JSON.parse(init.body),
        })
        return Response.json({ message_id: 'local-provider-1' })
      }
      throw Error('Unexpected external request')
    }
    const staff = async (body) => {
      const r = await originalFetch(base, {
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer verified',
        },
        method: body ? 'POST' : 'GET',
        body: body && JSON.stringify(body),
      })
      const data = await r.json()
      assert.equal(r.status, 200, data.error)
      return data.data
    }
    assert.equal(
      (await originalFetch(base, { headers: { 'x-profile': 'head' } })).status,
      401,
    )
    assert.equal((await staff()).leads.length, 0)
    const s = await staff({
      action: 'page',
      name: 'Hosted',
      team: 'Pilot',
      key: '101',
    })
    const p = s.pages[0]
    await staff({
      ...p,
      page: p.id,
      action: 'settings',
      bot: true,
      reminders: '120,15',
    })
    assert.equal(
      await (
        await originalFetch(
          base +
            '?op=webhook&hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=777',
        )
      ).text(),
      '777',
    )
    const payload = JSON.stringify({
      object: 'page',
      entry: [
        {
          id: '101',
          messaging: [
            {
              sender: { id: 'sender-1' },
              recipient: { id: '101' },
              timestamp: Date.now(),
              message: { mid: 'fresh', text: 'Hello po' },
            },
          ],
        },
      ],
    })
    const hook = (signature) =>
      originalFetch(base + '?op=webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': signature,
        },
        body: payload,
      })
    assert.equal((await hook('invalid')).status, 403)
    const signature =
      'sha256=' +
      createHmac('sha256', 'test-secret').update(payload).digest('hex')
    assert.equal((await hook(signature)).status, 200)
    assert.equal((await hook(signature)).status, 200)
    assert.equal(sends.length, 1)
    assert.ok(sends[0].url.endsWith('/101/messages'))
    assert.equal(sends[0].auth, 'Bearer test-page')
    assert.equal(sends[0].body.recipient.id, 'sender-1')
    assert.match(
      sends[0].body.message.attachment.payload.buttons[0].url,
      /^https:\/\/book\.invalid\/book#[a-f0-9]{32}$/,
    )
    const updated = await staff()
    assert.equal(updated.leads.length, 1)
    assert.equal(updated.leads[0].messages.at(-1).delivery, 'Sent')
    assert.equal(updated.leads[0].psid, undefined)
    assert.equal(updated.leads[0].channel, 'Facebook Messenger')
    assert.equal(updated.receipts.ready, false)
    const token = updated.leads[0].token
    assert.ok(
      sends[0].body.message.attachment.payload.buttons[0].url.endsWith(
        '#' + token,
      ),
    )
    const shard = store.shardFor(updated.leads[0].id, 2)
    const persisted = await dbs[1 + shard].query(
      'select v from marketista_private.contacts',
    )
    const stored = JSON.parse(persisted.rows[0].v)
    assert.notEqual(stored.token, token)
    const open = (token) =>
      originalFetch(base + '?op=book', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'view', token }),
      })
    assert.equal((await open(stored.token)).status, 404)
    assert.equal((await open(token)).status, 200)
    const renewed = await staff({ action: 'renew', lead: stored.id })
    assert.equal((await open(token)).status, 404)
    assert.equal((await open(renewed.leads[0].token)).status, 200)
    assert.equal((await originalFetch(base + '?op=tick')).status, 403)
    assert.equal(
      (
        await originalFetch(base + '?op=tick', {
          headers: { authorization: 'Bearer test-cron' },
        })
      ).status,
      200,
    )
    assert.equal(
      (await dbs[1 + shard].query('select k from marketista_private.contacts'))
        .rows.length,
      1,
    )
    await store.disconnect()
    assert.equal((await staff()).leads[0].id, updated.leads[0].id)
    assert.equal((await open(renewed.leads[0].token)).status, 200)
    process.env.BOOKING_SECRET = 'different-local-secret-after-key-rotation'
    const rekeyed = await staff()
    assert.equal((await open(renewed.leads[0].token)).status, 404)
    assert.equal((await open(rekeyed.leads[0].token)).status, 200)
    let second = 'sender-2'
    const keyFor = (v) => store.hash(JSON.stringify(['101', v]))
    while (store.shardFor(keyFor(second), 2) === shard) second += 'x'
    const next = JSON.parse(payload)
    const event = next.entry[0].messaging[0]
    event.timestamp = Date.now()
    event.message.mid = 'second-event'
    event.sender.id = second
    const body = JSON.stringify(next)
    const sendSecond = () =>
      originalFetch(base + '?op=webhook', {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256':
            'sha256=' +
            createHmac('sha256', 'test-secret').update(body).digest('hex'),
        },
      })
    assert.equal((await sendSecond()).status, 200)
    assert.equal((await sendSecond()).status, 200)
    assert.equal(sends.length, 2)
    assert.deepEqual((await staff()).shardCounts, [1, 1])
    const pageView = await originalFetch(base + '?page=101', {
      headers: { authorization: 'Bearer verified' },
    })
    assert.equal(pageView.status, 200)
    assert.deepEqual(
      (await pageView.json()).data.leads.map((l) => l.id).sort(),
      [stored.id, keyFor(second)].sort(),
    )
    const otherView = await originalFetch(base + '?page=other', {
      headers: { authorization: 'Bearer verified' },
    })
    assert.deepEqual((await otherView.json()).data.leads, [])
    assert.equal(
      (await dbs[2 - shard].query('select k from marketista_private.contacts'))
        .rows[0].k,
      'lead:' + keyFor(second),
    )
    for (const [config, reason] of [
      [[urls[2], urls[1]], /identity or order/],
      [[urls[1]], /count changed/],
      [[urls[1], urls[1]], /distinct databases/],
      [[urls[0], urls[1]], /distinct databases/],
    ]) {
      await store.disconnect()
      process.env.CONTACT_DATABASE_URLS = config.join('|')
      await assert.rejects(
        store.transaction(() => {}),
        reason,
      )
    }
    await store.disconnect()
    process.env.CONTACT_DATABASE_URLS = urls.slice(1).join('|')
    assert.deepEqual((await staff()).shardCounts, [1, 1])
    assert.equal((await open(rekeyed.leads[0].token)).status, 200)
    await t.test(
      'Head OAuth binds the callback, protects Page tokens and checks the webhook before subscribing',
      async (t) => {
        const origin = base.replace('http:', 'https:').replace('/api/desk', '')
        Object.assign(process.env, {
          PUBLIC_URL: origin,
          META_APP_ID: '98765',
          META_TOKEN_KEY: 'ab'.repeat(32),
        })
        const priorFetch = globalThis.fetch
        let correctHook = false
        let subscribed = false
        let confirmed = false
        globalThis.fetch = async (url, opts) => {
          const path = new URL(url).pathname
          if (path.endsWith('/oauth/access_token')) {
            assert.equal(opts.body.get('client_secret'), 'test-secret')
            return Response.json({
              access_token: opts.body.has('code')
                ? 'short-session'
                : 'long-session',
            })
          }
          if (path.endsWith('/me/accounts')) {
            assert.equal(opts.headers.authorization, 'Bearer long-session')
            return Response.json({
              data: [
                {
                  id: '207',
                  name: 'New Page',
                  access_token: 'private-page-credential',
                },
              ],
            })
          }
          if (path.endsWith('/98765/subscriptions'))
            return Response.json({
              data: [
                {
                  object: 'page',
                  active: true,
                  callback_url: correctHook
                    ? origin + '/api/desk?op=webhook'
                    : 'https://other.invalid/',
                  fields: [{ name: 'messages' }],
                },
              ],
            })
          if (path.endsWith('/207/subscribed_apps')) {
            assert.equal(
              opts.headers.authorization,
              'Bearer private-page-credential',
            )
            if (opts.method === 'GET')
              return Response.json({
                data: [
                  {
                    id: '98765',
                    subscribed_fields: confirmed
                      ? ['feed', 'messages']
                      : ['feed'],
                  },
                ],
              })
            assert.equal(opts.body.get('subscribed_fields'), 'feed,messages')
            subscribed = true
            return Response.json({ success: true })
          }
          if (
            path === '/auth/v1/user' &&
            opts.headers.authorization === 'Bearer restricted'
          )
            return Response.json({
              email: 'member@example.test',
              email_confirmed_at: 'verified',
            })
          return priorFetch(url, opts)
        }
        await staff({
          action: 'member',
          name: 'Member',
          team: 'Pilot',
          email: 'member@example.test',
          role: 'Staff',
          pages: ['101'],
        })
        const request = (
          action,
          cookie = '',
          page = '207',
          bearer = 'verified',
        ) =>
          originalFetch(base + '?op=facebook', {
            method: 'POST',
            headers: {
              cookie,
              authorization: 'Bearer ' + bearer,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ action, page, team: 'Sales' }),
          })
        assert.equal(
          (await request('start', '', '207', 'restricted')).status,
          403,
        )
        const started = await request('start')
        assert.equal(started.status, 200)
        const nonce = started.headers.get('set-cookie').split(';')[0]
        const login = new URL((await started.json()).url)
        assert.equal(
          login.searchParams.get('redirect_uri'),
          origin + '/api/desk?op=facebookCallback',
        )
        const callback = (state) =>
          originalFetch(
            base + '?op=facebookCallback&code=example&state=' + state,
            { headers: { cookie: nonce }, redirect: 'manual' },
          )
        assert.equal((await callback('bad')).status, 403)
        const result = await callback(login.searchParams.get('state'))
        assert.equal(
          result.headers.get('location'),
          origin + '/?facebook=choose',
        )
        assert.equal(
          (await callback(login.searchParams.get('state'))).status,
          403,
        )
        const header = result.headers.get('set-cookie')
        assert.match(header, /HttpOnly; Secure; SameSite=Lax/)
        assert.ok(!header.includes('long-session'))
        const cookie = header.split(';')[0]
        assert.equal(
          (await request('list', cookie, '207', 'different')).status,
          403,
        )
        assert.deepEqual(await (await request('list', cookie)).json(), {
          pages: [{ id: '207', name: 'New Page' }],
        })
        assert.equal((await request('connect', cookie, '999')).status, 403)
        assert.equal((await request('connect', cookie)).status, 200)
        assert.equal(
          (await request('routing', '', '207', 'restricted')).status,
          403,
        )
        assert.deepEqual(await (await request('routing')).json(), {
          url: origin + '/api/desk?op=webhook',
          ready: false,
        })
        const state = await staff()
        assert.equal(state.pages.find((p) => p.id === '207').connected, true)
        assert.ok(!JSON.stringify(state).includes('private-page-credential'))
        const records = await dbs[0].query(
          "select v from marketista_private.operations where k='facebook:page:207'",
        )
        assert.equal(records.rows.length, 1)
        assert.ok(!records.rows[0].v.includes('private-page-credential'))
        assert.equal((await request('subscribe')).status, 409)
        assert.equal(subscribed, false)
        correctHook = true
        assert.equal((await (await request('routing')).json()).ready, true)
        assert.equal((await request('subscribe')).status, 502)
        assert.ok(subscribed)
        assert.equal(
          (await staff()).pages.find((p) => p.id === '207').facebookSubscribed,
          false,
        )
        confirmed = true
        assert.equal((await request('subscribe')).status, 200)
        assert.equal(
          (await staff()).pages.find((p) => p.id === '207').facebookSubscribed,
          true,
        )
        assert.match(
          (await request('finish', cookie)).headers.get('set-cookie'),
          /Max-Age=0/,
        )
        await t.test(
          'first live Page message after a scheduler gap creates one lead with the bot off',
          async () => {
            const now = Date.now()
            await store.transaction((s) => {
              s.tick = now - 180000
              s.pages.find((p) => p.id === '207').activeSince = now - 60000
            })
            const event = {
              recipient: { id: '207' },
              sender: { id: 'sender-1' },
              timestamp: now - 1000,
              message: {
                mid: 'first',
                text: 'Hello',
                referral: { source: 'ADS', ad_id: '876' },
              },
            }
            const raw = JSON.stringify({
              object: 'page',
              entry: [
                {
                  id: '207',
                  messaging: [
                    {
                      ...event,
                      message: { ...event.message, is_echo: true },
                      sender: { id: 'echo' },
                    },
                    {
                      ...event,
                      recipient: { id: '101' },
                      sender: { id: 'wrong' },
                    },
                    event,
                  ],
                },
              ],
            })
            for (let i = 0; i < 2; i++) {
              const result = await originalFetch(base + '?op=webhook', {
                method: 'POST',
                body: raw,
                headers: {
                  'x-hub-signature-256':
                    'sha256=' +
                    createHmac('sha256', 'test-secret')
                      .update(raw)
                      .digest('hex'),
                },
              })
              assert.equal(result.status, 200)
            }
            const data = await staff()
            const leads = data.leads.filter((l) => l.page === '207')
            assert.equal(leads.length, 1)
            assert.equal(leads[0].messages.length, 1)
            assert.equal(leads[0].channel, 'Facebook Messenger')
            assert.equal(leads[0].ad, '876')
            assert.equal(leads[0].adOrigin, true)
            assert.equal(leads[0].psid, undefined)
            assert.equal(
              data.pages.find((p) => p.id === '207').lastMessengerAt,
              event.timestamp,
            )
            assert.equal(sends.length, 2)
            const manual = await staff({
              action: 'new',
              page: '207',
              name: 'Manual test',
              ad: '876',
              channel: 'Facebook Messenger',
            })
            assert.equal(
              manual.leads.find((l) => l.name === 'Manual test').channel,
              'Manual',
            )
          },
        )
      },
    )
  },
)
