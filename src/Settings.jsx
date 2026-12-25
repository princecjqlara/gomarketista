import React, { useState, useEffect } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { api, Badge, Form, Field, Heading, Panel, Empty } from './ui.jsx'
import { short, clock } from '../shared.js'
const facebook = (action, options = {}) =>
  api('POST', { action, ...options }, 'facebook')
function FacebookConnection({ s, refresh }) {
  const [status, setStatus] = useState(() =>
    new URLSearchParams(location.search).get('facebook'),
  )
  const [choices, setChoices] = useState(null)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [team, setTeam] = useState('Sales')
  useEffect(() => {
    if (status !== 'choose') return
    let active = true
    facebook('list')
      .then((r) => {
        if (active) setChoices(r.pages)
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [status])
  async function request(action, page) {
    setBusy(true)
    fail('')
    try {
      const result = await facebook(action, { page, team })
      if (action === 'start') return location.assign(result.url)
      if (action === 'finish') {
        window.history.replaceState(null, '', '/')
        setStatus(null)
        setChoices(null)
      }
      if (action === 'connect') {
        setChoices((rows) => rows.filter((p) => p.id !== page))
        await refresh('')
      }
    } catch (err) {
      fail(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Panel classes="person">
      <div className="row between wrap">
        <h3>Facebook Messenger</h3>
        <button
          disabled={busy}
          className="soft"
          onClick={() => request('start')}
        >
          Connect Facebook
        </button>
      </div>
      <small>
        Authorize the Pages you manage. Choose each Page here, then subscribe it
        to messages. Connecting a Page leaves its existing team and booking
        settings intact.
      </small>
      {status === 'cancelled' && <small>Facebook connection cancelled.</small>}
      {status === 'failed' && (
        <div className="error">
          Facebook authorization failed. Check the app and redirect URL, then
          reconnect.
        </div>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {status === 'choose' && (
        <>
          {!choices && !error && <small>Loading your Facebook Pages…</small>}
          {choices?.length === 0 && (
            <small>
              No more Pages to add. Reconnect to change your Facebook selection.
            </small>
          )}
          {!!choices?.length && (
            <Field
              label="Team for new Pages"
              maxLength={100}
              value={team}
              onChange={(e) => setTeam(e.target.value)}
            />
          )}
          {choices?.map((p) => (
            <div key={p.id} className="row between wrap">
              <div>
                <b>{p.name}</b>
                <small>Page ID {p.id}</small>
              </div>
              <button
                disabled={busy || !team.trim()}
                onClick={() => request('connect', p.id)}
              >
                {s.pages.some((v) => v.id === p.id)
                  ? 'Reconnect Page'
                  : 'Connect Page'}
              </button>
            </div>
          ))}
          <button disabled={busy} onClick={() => request('finish')}>
            Finish selection
          </button>
        </>
      )}
    </Panel>
  )
}
function Subscribe({ page, refresh }) {
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  if (page.facebookSubscribed)
    return <Badge tone="green">Subscribed to messages</Badge>
  return (
    <>
      <button
        disabled={busy}
        onClick={async () => {
          wait(true)
          try {
            await facebook('subscribe', { page: page.id })
            await refresh()
          } catch (e) {
            fail(e.message)
          } finally {
            wait(false)
          }
        }}
      >
        Subscribe to messages
      </button>
      {error && (
        <small role="alert" className="bad">
          {error}
        </small>
      )}
    </>
  )
}
export function Settings({ s, selected, open, ai, refresh }) {
  const pages = s.pages.filter((p) => !selected || p.id === selected)
  return (
    <>
      <Heading
        title={ai ? 'AI & knowledge' : 'Settings'}
        sub={
          ai
            ? 'Page-specific packages, FAQs and assistant behavior'
            : 'Connected Pages, booking rules and workspace health'
        }
      >
        {!ai && (
          <button className="primary" onClick={() => open('page')}>
            <Plus size={16} />
            Add Page
          </button>
        )}
      </Heading>
      {!ai && s.facebookReady && <FacebookConnection s={s} refresh={refresh} />}
      <div className="cards">
        {pages.map((p) => (
          <Panel key={p.id} classes="person">
            <div className="row between">
              <h3>{p.name}</h3>
              <Badge tone={p.bot ? 'green' : 'grey'}>
                {p.bot ? 'Bot on' : 'Bot off'}
              </Badge>
            </div>
            <small>
              {p.team} · Page ID {p.id}
            </small>
            {ai ? (
              <>
                <p>
                  {p.packages.length} packages · {p.indexed || 0} indexed
                  passages
                </p>
                <small>
                  {p.knowledge.slice(0, 145) || 'No approved information yet'}
                </small>
              </>
            ) : (
              <>
                <p>
                  {p.connected
                    ? 'Token configured'
                    : s.demo
                      ? 'Local simulation'
                      : 'Token missing'}{' '}
                  · {p.duration} min calls
                </p>
                {p.facebookConnected && (
                  <Subscribe page={p} refresh={refresh} />
                )}
                {!s.demo && !p.connected && (
                  <small>
                    Connect Facebook or set PAGE_TOKEN_{p.id} in the server
                    environment and subscribe this Page to the app webhook.
                  </small>
                )}
                <small>
                  {p.open} – {p.close} · {p.offerMinutes} min acceptance
                </small>
              </>
            )}
            <button onClick={() => open(ai ? 'knowledge' : 'settings', p.id)}>
              {ai ? 'Edit knowledge' : 'Edit Page settings'}
            </button>
          </Panel>
        ))}
      </div>
      {!pages.length && <Empty>Add a Facebook Page in Settings to begin</Empty>}
      {ai ? (
        <Panel classes="person">
          <h3>Hybrid routing</h3>
          <p>
            {s.ai
              ? 'OpenRouter key configured'
              : 'Local rules only · add OPENROUTER_API_KEY to enable models'}
          </p>
          <div className="hint">
            Jev 1.16 classifies short messages. GPT-6 Luna drafts Taglish
            responses to open questions. Exact prices come from the active Page
            catalog. Search combines keywords with optional embeddings.
          </div>
          <small>
            Reported model cost · $
            {Object.values(s.aiSpend)
              .reduce((a, b) => a + b, 0)
              .toFixed(5)}{' '}
            USD across all Pages
          </small>
        </Panel>
      ) : (
        <>
          <Panel classes="person">
            <h3>System health</h3>
            <span>
              {s.demo ? 'Local SQLite' : 'PostgreSQL'} · {s.shards} contact
              databases · Last scheduler check {short(s.tick)} {clock(s.tick)}
            </span>
            {s.shardCounts && (
              <small>
                Contacts by database ·{' '}
                {s.shardCounts
                  .map(
                    (n, i) =>
                      'Shard ' + (i + 1) + ' (' + n.toLocaleString() + ')',
                  )
                  .join(' · ')}
              </small>
            )}
            <small>
              Fresh conversations only. Past-due notifications are skipped after
              downtime.
            </small>
            <small>
              Receipt uploads ·{' '}
              {!s.receipts.ready
                ? 'Paused. Check RECEIPT_KEY and RECEIPT_RETENTION_DAYS.'
                : (s.receipts.encrypted ? 'Encrypted' : 'Demo only') +
                  (s.receipts.days
                    ? ' · New images expire ' +
                      s.receipts.days +
                      ' days after review'
                    : ' · Automatic expiry off')}
            </small>
          </Panel>
          {Object.entries(s.health).map(([pid, h]) => (
            <div className="hint" key={pid}>
              {pid} · {short(h.at)} {clock(h.at)} · {h.message}
            </div>
          ))}
          <Panel title="Recent activity">
            <div className="scroll">
              <table>
                <tbody>
                  {s.audit.map((r, i) => (
                    <tr key={i}>
                      <td>
                        {short(r.at)} {clock(r.at)}
                      </td>
                      <td>{r.actor}</td>
                      <td>{r.action}</td>
                      <td>{r.info}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </>
  )
}
export function SettingsForm({ s, which, kind, save }) {
  const p = s.pages.find((x) => x.id === which)
  const [packs, set] = useState(p?.packages || [])
  if (kind === 'page')
    return (
      <Form saveLabel="Add Page" onSave={(v) => save({ action: kind, ...v })}>
        <Field name="name" label="Page name" required />
        <Field name="key" label="Facebook Page ID" required />
        <Field name="team" label="Team name" defaultValue="Sales" required />
        <small>
          Use the numeric Page ID. In Team, assign this Page to a Team Leader in
          the same team. The bot starts paused. Authorize the Page with Connect
          Facebook or set its token in the server environment.
        </small>
      </Form>
    )
  if (kind === 'knowledge')
    return (
      <Form
        saveLabel="Publish to this Page"
        onSave={(v) =>
          save({
            action: 'knowledge',
            page: which,
            packages: packs,
            knowledge: v.knowledge,
          })
        }
      >
        <b>{p.name} · monthly management packages</b>
        {packs.map((item, i) => (
          <div key={i} className="pack">
            <div className="row">
              {['name', 'fee'].map((k) => (
                <Field
                  key={k}
                  label={k === 'fee' ? 'Monthly fee (₱)' : 'Package name'}
                  value={item[k]}
                  type={k === 'fee' ? 'number' : 'text'}
                  required
                  onChange={(e) =>
                    set(
                      packs.map((a, n) =>
                        n === i ? { ...a, [k]: e.target.value } : a,
                      ),
                    )
                  }
                />
              ))}
              <button
                type="button"
                aria-label="Delete package"
                onClick={() => set(packs.filter((_, n) => n !== i))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <Field
              label="Inclusions"
              required
              value={item.details}
              onChange={(e) =>
                set(
                  packs.map((a, n) =>
                    n === i ? { ...a, details: e.target.value } : a,
                  ),
                )
              }
            />
          </div>
        ))}
        <button
          type="button"
          disabled={packs.length >= 12}
          onClick={() => set([...packs, { name: '', fee: '', details: '' }])}
        >
          Add package
        </button>
        <Field label="Approved facts and FAQs · one passage per line">
          <textarea
            rows="6"
            name="knowledge"
            defaultValue={p.knowledge}
            maxLength="20000"
          />
        </Field>
        <small>
          Keep customer details, receipts and private notes out of the shared
          library. Ad spend is separate from management fees.
        </small>
      </Form>
    )
  return (
    <Form
      onSave={(v) =>
        save({
          action: 'settings',
          page: p.id,
          ...v,
          bot: !!v.bot,
          adWindow: false,
        })
      }
    >
      <div className="pair">
        <Field name="name" label="Page name" required defaultValue={p.name} />
        <Field name="team" label="Team" defaultValue={p.team} required />
      </div>
      <label>
        <input type="checkbox" name="bot" defaultChecked={p.bot} /> Enable
        automated replies and sales follow-ups
      </label>
      <div className="pair">
        {Object.entries({
          open: 'First appointment',
          close: 'Close',
          duration: 'Duration (minutes)',
          step: 'Slot spacing (minutes)',
          buffer: 'Buffer (minutes)',
          leadHours: 'Minimum notice (hours)',
          offerMinutes: 'Accept within (minutes)',
          target: 'Daily booking target',
          budget: 'Daily ad budget (₱)',
        }).map(([k, title]) => (
          <Field
            name={k}
            key={k}
            type={['open', 'close'].includes(k) ? 'time' : 'number'}
            required
            label={title}
            defaultValue={p[k]}
          />
        ))}
      </div>
      <Field
        name="reminders"
        label="Reminder minutes before meeting"
        required
        defaultValue={p.reminders.join(', ')}
      />
      <small>
        Sales workflow ends after seven days. Messenger defaults to a 24-hour
        send window. Website visits never extend it.
      </small>
    </Form>
  )
}
