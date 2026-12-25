import React, { useState, useEffect } from 'react'
import { Plus } from 'lucide-react'
import {
  dateKey,
  day,
  hour,
  at,
  short,
  clock,
  money,
  fmt,
  available,
  active,
  pathOf,
  adReport,
  quizReport,
  fields,
  firstConfirmations,
  cycleOf,
  permitsReview,
  teamReport,
} from '../shared.js'
import {
  Avatar,
  Badge,
  Empty,
  Form,
  Field,
  Panel,
  Heading,
  Select,
  member,
  lead,
  page,
  period,
  today,
  tomorrow,
} from './ui.jsx'
const staffOf = (s, selected) =>
  s.users.filter(
    (u) => u.role === 'Head' || !selected || u.pages.includes(selected),
  )
export function Team({ s, selected, open }) {
  const head = s.me.role === 'Head'
  const roster = staffOf(s, selected)
  return (
    <>
      <Heading
        title="Team"
        sub={
          head
            ? 'Assign Pages to Team Leaders and staff in the same team.'
            : s.me.role === 'Team Leader'
              ? 'Manage staff access to your Pages and review tomorrow’s coverage.'
              : 'Your availability, meeting link and daily quota'
        }
      >
        {head && (
          <button className="primary" onClick={() => open('member')}>
            <Plus size={16} />
            Add member
          </button>
        )}
        {!!s.assignable?.length && (
          <button className="primary" onClick={() => open('assignPages')}>
            Assign Pages
          </button>
        )}
      </Heading>
      {s.me.role === 'Team Leader' && !s.assignable?.length && (
        <div className="hint">
          Ask the Head to add staff and assign you Pages in your team.
        </div>
      )}
      <div className="cards">
        {roster.map((u) => {
          const hasOpening = selected
            ? u.openPages.includes(selected)
            : u.openPages.length > 0
          const can =
            head ||
            u.id === s.me.id ||
            (s.me.role === 'Team Leader' &&
              u.role === 'Staff' &&
              !u.partialScope)
          const count = s.bookings.filter(
            (b) =>
              b.host === u.id && dateKey(b.start) === tomorrow() && active(b),
          ).length
          const done = s.bookings.filter(
            (b) =>
              b.host === u.id &&
              dateKey(b.start) === today() &&
              b.status === 'Attended',
          ).length
          return (
            <Panel key={u.id} classes="person">
              <div className="row">
                <Avatar name={u.name} big />
                <div>
                  <h3>{u.name}</h3>
                  <small>
                    {u.role} · {u.team}
                  </small>
                </div>
              </div>
              <small>
                {u.role === 'Head'
                  ? 'All Pages'
                  : u.pages.map((k) => page(s, k)).join(' • ') ||
                    'No Page access'}
              </small>
              {s.me.role === 'Team Leader' && u.role === 'Staff' && (
                <button onClick={() => open('assignPages', u.id)}>
                  Edit Page access
                </button>
              )}
              {u.role !== 'Head' ? (
                <>
                  <div className="row between">
                    <span>Tomorrow</span>
                    <Badge
                      tone={hasOpening ? 'green' : u.suspended ? 'red' : 'grey'}
                    >
                      {u.suspended
                        ? 'Suspended'
                        : hasOpening
                          ? 'Available'
                          : available(u, tomorrow())
                            ? 'No open slots'
                            : 'Away'}
                    </Badge>
                  </div>
                  <small>
                    {u.suspended ||
                      u.start +
                        ' – ' +
                        u.end +
                        ' · ' +
                        count +
                        ' of ' +
                        u.cap +
                        (selected || u.partialScope
                          ? ' reserved in view · cap across Pages'
                          : ' slots reserved')}
                  </small>
                  <div className="row between">
                    <span>Today’s attendance quota</span>
                    <b>
                      {done} / {u.quota}
                    </b>
                  </div>
                  {can && (
                    <div className="row wrap">
                      <button onClick={() => open('schedule', u.id)}>
                        Schedule
                      </button>
                      {head && (
                        <button onClick={() => open('member', u.id)}>
                          Edit
                        </button>
                      )}
                      {s.me.id !== u.id && (
                        <button
                          className="link danger"
                          onClick={() => open('suspend', u.id)}
                        >
                          {u.suspended ? 'Restore' : 'Suspend'}
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p>Workspace administration and receipt review</p>
              )}
            </Panel>
          )
        })}
      </div>
      {s.me.role !== 'Staff' && (
        <Panel
          title="Team performance · Last 30 days"
          action={
            <small>{selected ? page(s, selected) : 'All visible Pages'}</small>
          }
        >
          <div className="scroll">
            <table aria-label="30-day team performance">
              <thead>
                <tr>
                  <th>Team member</th>
                  <th>Meetings attended</th>
                  <th>Paying clients</th>
                  <th>Paid sales</th>
                  <th>Verified revenue</th>
                </tr>
              </thead>
              <tbody>
                {teamReport(s)
                  .filter(
                    ({ user, attended, sales }) =>
                      roster.includes(user) || attended || sales,
                  )
                  .map(({ user, attended, buyers, sales, revenue }) => (
                    <tr key={user.id}>
                      <td>{user.name}</td>
                      <td>{attended}</td>
                      <td>{buyers}</td>
                      <td>{sales}</td>
                      <td>{money(revenue)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <small className="report-note">
            Includes today in Manila. Meetings count toward the host. Verified
            payments count toward the seller by payment date. A repeat sale adds
            revenue and a sale while the client counts once per seller.
          </small>
        </Panel>
      )}
    </>
  )
}
function Breaks({ user }) {
  const [blocks, setBlocks] = useState(() =>
    (user.breaks || [])
      .filter((b) => !b.date || b.date >= today())
      .map((b, i) => ({ ...b, key: i })),
  )
  return (
    <>
      <div className="row between">
        <b>Breaks · Manila</b>
        <button
          type="button"
          disabled={blocks.length >= 24}
          onClick={() =>
            setBlocks([
              ...blocks,
              {
                key: (blocks.at(-1)?.key ?? -1) + 1,
                date: '',
                start: '12:00',
                end: '13:00',
              },
            ])
          }
        >
          Add break
        </button>
      </div>
      {blocks.map((b, i) => (
        <div className="hint" key={b.key}>
          <div className="row between">
            <Select
              aria-label={'Break day ' + (i + 1)}
              name="breakDate"
              defaultValue={b.date}
            >
              <option value="">Every available day</option>
              {Array.from({ length: 8 }, (_, j) => {
                const d = dateKey(Date.now() + j * day)
                return (
                  <option key={d} value={d}>
                    {short(at(d))}
                  </option>
                )
              })}
            </Select>
            <button
              type="button"
              onClick={() => setBlocks(blocks.filter((v) => v.key !== b.key))}
            >
              Remove
            </button>
          </div>
          <div className="pair">
            <Field
              type="time"
              label={'Break start ' + (i + 1)}
              name="breakStart"
              required
              defaultValue={b.start}
            />
            <Field
              type="time"
              label={'Break end ' + (i + 1)}
              name="breakEnd"
              required
              defaultValue={b.end}
            />
          </div>
        </div>
      ))}
      {blocks.length > 0 && (
        <small>
          Breaks block new meetings and their buffers on all Pages. Conflicting
          pending offers will be reassigned.
        </small>
      )}
    </>
  )
}
function AssignPages({ s, which, save }) {
  const [user, choose] = useState(which || s.assignable?.[0]?.id)
  const staff = s.assignable?.find((v) => v.id === user)
  if (!staff) return <Empty>Staff member no longer available</Empty>
  return (
    <Form
      saveLabel="Save Page access"
      onSave={(_, form) =>
        save({
          action: 'assignPages',
          user,
          expected: form.getAll('expected'),
          pages: form.getAll('pages'),
        })
      }
    >
      <Field label="Staff member">
        <select value={user} onChange={(e) => choose(e.target.value)}>
          {s.assignable.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </Field>
      <PageGrants key={user} staff={staff} pages={s.pages} />
      <small>
        Only your Pages are shown. Other assignments stay unchanged. Removing
        access can reassign meetings.
      </small>
    </Form>
  )
}
function PageGrants({ staff, pages }) {
  const [initial] = useState(staff.pages)
  return (
    <>
      {initial.map((id) => (
        <input type="hidden" key={id} name="expected" value={id} />
      ))}
      {pages.map((p) => (
        <label key={p.id} className="checkline">
          <input
            type="checkbox"
            name="pages"
            value={p.id}
            defaultChecked={initial.includes(p.id)}
          />{' '}
          {p.name}
        </label>
      ))}
    </>
  )
}
export function TeamForm({ s, kind, which, save }) {
  const u = s.users.find((v) => v.id === which)
  const [initial] = useState(u)
  const [team, setTeam] = useState(u?.team || s.pages[0]?.team || 'Sales')
  if (kind === 'assignPages') return <AssignPages {...{ s, which, save }} />
  if (which && !u) return <Empty>Team member no longer accessible</Empty>
  if (kind === 'suspend' && !!u.suspended !== !!initial.suspended)
    return <Empty>Account status changed. Reopen the member to continue.</Empty>
  if (kind === 'suspend')
    return (
      <Form
        saveLabel={u.suspended ? 'Restore' : 'Suspend'}
        onSave={(v) =>
          save({
            action: kind,
            user: which,
            expected: !!initial.suspended,
            ...v,
          })
        }
      >
        <p>
          {u.name} · Suspension removes access and reassigns future bookings.
          Restoring requires new availability.
        </p>
        <Field label="Reason" name="reason" required />
      </Form>
    )
  if (kind === 'schedule')
    return (
      <Form
        onSave={(v, f) =>
          save({
            action: kind,
            user: which,
            ...v,
            days: f.getAll('days'),
            breaks: f.getAll('breakDate').map((date, i) => ({
              date,
              start: f.getAll('breakStart')[i],
              end: f.getAll('breakEnd')[i],
            })),
            optIn: f.has('optIn'),
          })
        }
      >
        <h3>{u.name}</h3>
        <Field
          label="Personal meeting link"
          name="link"
          type="url"
          placeholder="https://meet.google.com/…"
          defaultValue={u.link}
        />
        {u.role === 'Team Leader' && (
          <label>
            <input type="checkbox" name="optIn" defaultChecked={u.optIn} />{' '}
            Include me in round robin
          </label>
        )}
        <div className="pair">
          {['start', 'end'].map((k) => (
            <Field
              key={k}
              name={k}
              type="time"
              required
              label={k === 'start' ? 'Start time' : 'End time'}
              defaultValue={u[k]}
            />
          ))}
          {s.me.role === 'Head' && (
            <>
              <Field
                label="Booking cap per day"
                name="cap"
                type="number"
                min="1"
                defaultValue={u.cap}
              />
              <Field
                label="Attendance target"
                name="quota"
                type="number"
                min="1"
                defaultValue={u.quota}
              />
            </>
          )}
        </div>
        <b>Available dates · Manila</b>
        <div className="pair">
          {Array.from({ length: 8 }, (_, i) => {
            const dt = dateKey(Date.now() + i * day)
            return (
              <label key={dt} className="checkline">
                <input
                  type="checkbox"
                  name="days"
                  value={dt}
                  defaultChecked={u.days.includes(dt)}
                />
                {i === 1
                  ? 'Tomorrow'
                  : i === 0
                    ? 'Today'
                    : fmt(at(dt), { weekday: 'short' })}{' '}
                · {short(at(dt))}
              </label>
            )
          })}
        </div>
        <Breaks user={u} />
        <small>
          Confirmed appointments remain in place when you change hours. Decline
          those separately if needed.
        </small>
      </Form>
    )
  return (
    <Form
      onSave={(v, f) =>
        save({
          action: 'member',
          user: which,
          expectedPages: initial?.pages,
          ...v,
          pages: f.getAll('pages'),
        })
      }
    >
      <Field label="Full name" name="name" required defaultValue={u?.name} />
      <Field
        label="Sign-in email"
        type="email"
        required
        name="email"
        defaultValue={u?.email}
      />
      <div className="pair">
        <Field label="Role">
          <select name="role" defaultValue={u?.role}>
            <option>Staff</option>
            <option value="Team Leader">Team Leader (Manager)</option>
          </select>
        </Field>
        <Field
          label="Team"
          name="team"
          list="team-names"
          value={team}
          onChange={(e) => setTeam(e.target.value)}
          required
        />
      </div>
      <datalist id="team-names">
        {[...new Set(s.pages.map((p) => p.team))].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <b>Assigned Pages</b>
      <small>
        Team Leaders can assign their Pages to staff on the same team. Leave
        staff Pages blank to delegate assignment.
      </small>
      {s.pages
        .filter((p) => p.team === team.trim())
        .map((p) => (
          <label key={p.id}>
            <input
              type="checkbox"
              name="pages"
              defaultChecked={u?.pages.includes(p.id)}
              value={p.id}
            />{' '}
            {p.name} · {p.team}
          </label>
        ))}
      {!s.pages.some((p) => p.team === team.trim()) && (
        <small>No Pages for this team yet. Add one in Settings.</small>
      )}
      <small>
        Use the same verified email in Supabase Auth when you go live.
      </small>
    </Form>
  )
}
export function Payments({ s, open }) {
  return (
    <>
      <Heading
        title="Payments"
        sub="Receipts, independent verification and sales attribution"
      >
        <button className="primary" onClick={() => open('pay')}>
          <Plus size={16} />
          Submit receipt
        </button>
      </Heading>
      <Panel
        title="Payment history"
        action={
          <Badge>
            {s.payments.filter((r) => r.state === 'Pending').length} pending
          </Badge>
        }
      >
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Client',
                  'Reference',
                  'Package',
                  'Paid on',
                  'Amount',
                  'Journey',
                  'Review',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.payments.map((r) => (
                <tr key={r.id} onClick={() => open('review', r.id)}>
                  <td>
                    <button className="plain">{lead(s, r.lead).name}</button>
                  </td>
                  <td>
                    {r.ref}
                    <small>
                      Sale {cycleOf(r)}
                      {r.reversalRequest ? ' · Reversal requested' : ''}
                    </small>
                  </td>
                  <td>{r.offer}</td>
                  <td>{short(r.paidAt)}</td>
                  <td>{money(r.amount)}</td>
                  <td>{pathOf(s, r.lead, cycleOf(r)) || '—'}</td>
                  <td>
                    <Badge>{r.state}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!s.payments.length && <Empty>No receipts yet</Empty>}
      </Panel>
    </>
  )
}
export function MoneyForm({ s, which, kind, save, run, selected }) {
  const [cycles] = useState(
    () => new Map(s.leads.map((l) => [l.id, cycleOf(l)])),
  )
  const [image, show] = useState('')
  const [fileError, fail] = useState('')
  const r = s.payments.find((v) => v.id === which)
  const expired = !!(r?.removedAt || (r?.removeAt && Date.now() >= r.removeAt))
  const fileId = kind === 'review' && r && !r.sample && !expired ? r.id : null
  useEffect(() => {
    show('')
    fail('')
    if (!fileId) return
    let live = true
    run({ action: 'receipt', payment: fileId })
      .then((v) => {
        if (live) show(v.file)
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [fileId, run])
  if (kind === 'review') {
    if (!r) return <Empty>Receipt no longer accessible</Empty>
    const request =
      s.me.role === 'Head' &&
      r.seller === s.me.id &&
      r.state === 'Verified' &&
      !r.reversalRequest
    const options = request
      ? ['Request reversal']
      : ['Verified', 'Rejected', 'Reversed', 'Declined'].filter((state) =>
          permitsReview(s.me, r, state),
        )
    const can = options.length > 0
    return (
      <div className="form">
        <h3>
          {lead(s, r.lead).name} · {money(r.amount)}
        </h3>
        <p>
          {r.ref} · {r.offer} · {r.state}
        </p>
        <small>
          Submitted by {member(s, r.seller)} · {short(r.paidAt)}{' '}
          {clock(r.paidAt)}
        </small>
        {expired ? (
          <small>
            Image expired. The payment and review history are retained.
          </small>
        ) : image ? (
          <img className="receipt" alt="Payment proof" src={image} />
        ) : (
          <small>
            {r.sample
              ? 'Sample record without evidence'
              : fileError || 'Retrieving private receipt…'}
          </small>
        )}
        {r.removeAt && !expired && (
          <small>
            Image expires {short(r.removeAt)} at {clock(r.removeAt)} Manila
            time.
          </small>
        )}
        {r.priorReview && (
          <small>
            Originally verified by {member(s, r.priorReview.reviewer)} ·{' '}
            {r.priorReview.reason}
          </small>
        )}
        {r.reason && <p>{r.reason}</p>}
        {r.reversalRequest && (
          <div className="hint">
            Reversal requested by {r.reversalRequest.by} ·{' '}
            {r.reversalRequest.reason}. A separate Team Leader must approve it.
            Revenue is unchanged until approval.
          </div>
        )}
        {r.reversalHistory?.map((v, i) => (
          <small key={i}>
            Reversal {v.decision === 'Declined' ? 'declined' : 'approved'} by{' '}
            {member(s, v.reviewer)} · {v.note}
          </small>
        ))}
        {request && (
          <small>
            Your request goes to a Team Leader for independent review.
          </small>
        )}
        {can && (image || r.sample || r.state === 'Verified') ? (
          <Form
            key={r.state + ':' + r.reversalRequest?.id}
            saveLabel="Record decision"
            onSave={(v) =>
              save({
                action: 'review',
                payment: r.id,
                requestId: r.reversalRequest?.id,
                ...v,
              })
            }
          >
            <Field label="Decision">
              <select name="state">
                {options.map((state) => (
                  <option key={state} value={state}>
                    {state === 'Declined'
                      ? 'Decline reversal'
                      : state === 'Reversed'
                        ? 'Reverse payment'
                        : state}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Review reason" name="reason" required />
          </Form>
        ) : r.seller === s.me.id ? (
          <small>A different reviewer must verify your submission.</small>
        ) : null}
      </div>
    )
  }
  if (kind === 'spend')
    return (
      <Form
        saveLabel="Save daily spend"
        onSave={(v) => save({ action: 'spend', ...v })}
      >
        <Field label="Page">
          <select name="page" defaultValue={selected}>
            {s.pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ad ID or source" name="ad" required />
        <Field
          label="Date"
          type="date"
          name="date"
          defaultValue={today()}
          max={today()}
          required
        />
        <Field
          label="Total spend for this date (₱)"
          name="amount"
          type="number"
          step="0.01"
          min="0"
          required
        />
        <small>Replaces the amount for this ad and date.</small>
      </Form>
    )
  if (!s.receipts.ready)
    return (
      <Empty>
        Receipt uploads are paused. Ask the Head to check encryption and
        retention settings.
      </Empty>
    )
  return (
    <Form
      saveLabel="Submit for review"
      onSave={async (v) => {
        if (v.file.size > 2097152) throw Error('Choose an image under 2 MB.')
        const file = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = reject
          reader.readAsDataURL(v.file)
        })
        await save({
          action: 'payment',
          cycle: cycles.get(v.lead),
          ...v,
          paidAt: Date.parse(v.paidAt + '+08:00'),
          file,
        })
      }}
    >
      <small>
        Upload a single image up to 16 megapixels. Only a cleaned copy is stored
        for review.{' '}
        {s.receipts.days
          ? 'It expires ' + s.receipts.days + ' days after the first decision.'
          : 'Automatic image expiry is off.'}
      </small>
      <Field label="Client">
        <select name="lead" required defaultValue={which || ''}>
          <option value="">Choose client…</option>
          {s.leads.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} · {page(s, l.page)} · Sale {cycles.get(l.id)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Package" name="offer" required />
      <Field label="Transaction reference" name="ref" required />
      <Field
        label="Amount received (₱)"
        name="amount"
        type="number"
        min="0.01"
        step="0.01"
        required
      />
      <Field
        name="paidAt"
        type="datetime-local"
        step="0.001"
        label="Paid at · Manila"
        defaultValue={new Date(Date.now() + 8 * hour)
          .toISOString()
          .slice(0, 23)}
        required
      />
      <Field
        label="Receipt image · under 2 MB"
        name="file"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        required
      />
    </Form>
  )
}
export function Ads({ s, open, selected }) {
  const [days, set] = useState(7)
  const head = s.me.role === 'Head'
  const { leads, entries, progress, lost } = adReport(s, period(days))
  const confirmedToday = firstConfirmations(s.bookings).filter(
    (b) => dateKey(b.created) === today(),
  )
  const buyers = entries.reduce((n, r) => n + r.direct + r.after, 0)
  const rate = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : '—')
  return (
    <>
      <Heading
        title="Ad performance"
        sub="Based on first inquiry date and verified payments"
      >
        <Select value={days} onChange={(e) => set(+e.target.value)}>
          {[7, 14, 30].map((n) => (
            <option value={n} key={n}>
              Last {n} days
            </option>
          ))}
        </Select>
        {head && (
          <button className="primary" onClick={() => open('spend')}>
            <Plus size={16} />
            Record spend
          </button>
        )}
      </Heading>
      <div className="stats">
        {[
          ['Leads', leads.length],
          ['Paid clients', buyers],
          ['Lead to paid', rate(buyers, leads.length)],
          ['Verified revenue', money(entries.reduce((n, r) => n + r.total, 0))],
        ].map(([t, v]) => (
          <Panel key={t} classes="stat">
            <small>{t}</small>
            <h1>{v}</h1>
          </Panel>
        ))}
      </div>
      <Panel title="Source breakdown">
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Ad / Page',
                  'Leads',
                  'Booked',
                  'Attended',
                  'Direct paid',
                  'Booked → paid',
                  'Paid after attendance',
                  'Conversion',
                  ...(head
                    ? [
                        'Spend',
                        'Cost / lead',
                        'Cost / booked client',
                        'Cost / buyer',
                        'Cash ROAS',
                      ]
                    : []),
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((r, i) => (
                <tr key={i}>
                  <td>
                    <b>{r.a || 'Unknown'}</b>
                    <small>{page(s, r.p)}</small>
                  </td>
                  <td>{r.n}</td>
                  <td>{r.b}</td>
                  <td>{r.att}</td>
                  <td>{r.direct}</td>
                  <td>{r.after}</td>
                  <td>{r.afterAttendance}</td>
                  <td>{rate(r.direct + r.after, r.n)}</td>
                  {head && (
                    <>
                      <td>
                        {r.spend === null ? '—' : money(r.spend)}
                        <small>
                          {r.days.size} / {days} days
                        </small>
                      </td>
                      {['perLead', 'perBooking', 'perBuyer'].map((k) => (
                        <td key={k}>{r[k] === null ? '—' : money(r[k])}</td>
                      ))}
                      <td>
                        {r.roas !== null ? (
                          <Badge tone={r.total >= r.spend ? 'green' : 'amber'}>
                            {r.roas.toFixed(2)}×
                          </Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="hint">
        Unit costs and ROAS require spend records for every day in the period.
        Today’s spend can still change. Direct buyers paid before their first
        confirmation. Paid after attendance counts booked buyers whose
        attendance was recorded by the time of their first verified payment.
      </div>
      <Panel title="Booking progress">
        <div className="stats">
          {[
            ['Opened only', progress.opened],
            ['Quiz incomplete', progress.started],
            ['Ready to pick a time', progress.ready],
            ['Ever reserved', progress.reserved],
          ].map(([label, value]) => (
            <div key={label}>
              <small>{label}</small>
              <h2>{value}</h2>
            </div>
          ))}
        </div>
        <small>
          The first three counts show unpaid leads still open without a
          reservation. Ever reserved includes later cancellations.
        </small>
      </Panel>
      <Panel title="Quiz questions">
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Question',
                  'Offered',
                  'Answered',
                  'Deferred',
                  'Unanswered 30m+',
                ].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {quizReport(leads).map((row) => (
                <tr key={row.key}>
                  <td>{fields[row.key]}</td>
                  <td>{row.offered}</td>
                  <td>{row.answered}</td>
                  <td>{row.deferred}</td>
                  <td>{row.stalled}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          One count per question per sale for contacts acquired in this period.
          Only questions returned by the quiz count. Later chat answers count
          too. A pause of 30 minutes can be temporary.
        </small>
      </Panel>
      {!!lost.length && (
        <Panel title="Lost leads by reason">
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Staff-recorded reason</th>
                  <th>Leads</th>
                </tr>
              </thead>
              <tbody>
                {lost.map(([reason, count]) => (
                  <tr key={reason}>
                    <td>{reason}</td>
                    <td>{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <Panel title="Today’s targets">
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Page</th>
                <th>Bookings made</th>
                <th>Goal progress</th>
                <th>Tomorrow’s meetings</th>
                {head && (
                  <>
                    <th>Today’s spend</th>
                    <th>Daily budget</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {s.pages
                .filter((p) => !selected || selected === p.id)
                .map((p) => {
                  const booked = confirmedToday.filter(
                    (b) => b.page === p.id,
                  ).length
                  const spend = s.spend.filter(
                    (v) => v.date === today() && v.page === p.id,
                  )
                  return (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>
                        {booked} / {p.target}
                      </td>
                      <td>{rate(booked, p.target)}</td>
                      <td>
                        {
                          s.bookings.filter(
                            (b) =>
                              b.page === p.id &&
                              dateKey(b.start) === tomorrow() &&
                              active(b),
                          ).length
                        }
                      </td>
                      {head && (
                        <>
                          <td>
                            {spend.length
                              ? money(spend.reduce((n, r) => n + r.amount, 0))
                              : '—'}
                          </td>
                          <td>{money(p.budget)}</td>
                        </>
                      )}
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  )
}
