import React, { useState, useRef, useEffect } from 'react'
import {
  Plus,
  Search,
  Send,
  ChevronRight,
  Link2,
  ExternalLink,
} from 'lucide-react'
import {
  fields,
  clock,
  short,
  dateKey,
  money,
  fmt,
  active,
  stageOf,
  salesStages,
  clientStages,
  clientStatus,
  termDays,
  cycleOf,
  inCycle,
  deliveryIssue,
  originalSlot,
  pathOf,
  interest,
  day,
  hour,
  at,
} from '../shared.js'
import {
  Avatar,
  Empty,
  Badge,
  Field,
  Form,
  Heading,
  Panel,
  Select,
  member,
  page,
  lead,
  bookURL,
  today,
  tomorrow,
  MeetingRows,
} from './ui.jsx'
export function summary(l) {
  const { business, goal, ads, budget, concern, contactTime } = l.answers
  const match = budget
    ?.replaceAll(',', '')
    .match(
      /(?:₱|php\s*|p)?(\d+(?:\.\d+)?)(k)?\s*(?:\/|per |a )?\s*(?:day|daily|araw)\b/i,
    )
  const scenario =
    match && !/[-–]|\bto\b|USD|\$/i.test(budget)
      ? money(Number(match[1]) * (match[2] ? 1000 : 1) * 30) +
        ' over 30 active days (estimate)'
      : ''
  const dates = new Set(),
    counts = Array(8).fill(0)
  for (const m of l.messages.filter(
    (m) => m.by === 'Customer' && m.at > Date.now() - 30 * day,
  )) {
    const key = dateKey(m.at)
    if (dates.has(key)) continue
    dates.add(key)
    counts[Math.floor(new Date(m.at + 8 * hour).getUTCHours() / 3)]++
  }
  const peak = counts.indexOf(Math.max(...counts))
  const best = contactTime
    ? 'Prefers ' + contactTime
    : dates.size >= 3 && counts.filter((n) => n === counts[peak]).length === 1
      ? 'Typically active ' +
        peak * 3 +
        ':00–' +
        (peak * 3 + 3) +
        ':00 Manila (estimate)'
      : ''
  return (
    [business, goal, ads, budget, scenario, concern, best]
      .filter(Boolean)
      .join(' · ') || 'No business details yet.'
  )
}
function ServiceProgress({ status }) {
  const { latest, current, daysLeft, needsStart, dueSoon } = status
  if (!latest)
    return needsStart ? <small>Payment verified · Ready to start</small> : null
  const elapsed = current ? termDays - (current.end - at(today())) / day + 1 : 0
  return (
    <div className="service-progress">
      {current && (
        <>
          <div className="row between">
            <b>
              Day {elapsed} of {termDays}
            </b>
            <small>
              {short(current.start)} – {short(current.end - day)}
            </small>
          </div>
          <progress aria-label="Service days" value={elapsed} max={termDays} />
        </>
      )}
      <small className={dueSoon ? 'bad' : ''}>
        {!current && daysLeft ? 'Starts ' + short(latest.start) + ' · ' : ''}
        {daysLeft ? 'Renew on ' : 'Ended '}
        {short(daysLeft ? latest.end : latest.end - day)}
        {daysLeft
          ? ' · ' + daysLeft + (daysLeft === 1 ? ' day left' : ' days left')
          : ''}
      </small>
    </div>
  )
}
export function Sales({
  s,
  go,
  open,
  run,
  selectedLead,
  select,
  pipeline = false,
}) {
  const [q, search] = useState(''),
    [view, setView] = useState('All stages'),
    [filter, setFilter] = useState('All'),
    [test, simulate] = useState(false)
  const [text, type] = useState(''),
    [card, attach] = useState(false),
    [busy, wait] = useState(false)
  const list = s.leads.filter(
    (l) =>
      (l.name + ' ' + l.ad + ' ' + Object.values(l.answers).join(' '))
        .toLowerCase()
        .includes(q.toLowerCase()) &&
      (filter === 'All' || filter === l.mode),
  )
  const l = list.find((l) => l.id === selectedLead) || list[0]
  const unresolved = l?.messages.filter((m) => deliveryIssue(m)) || []
  const ref = useRef()
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [l?.id, l?.messages.length])
  useEffect(() => {
    type('')
    attach(false)
  }, [l?.id])
  const bar = (
    <>
      <div className="search">
        <Search size={16} />
        <input
          placeholder="Search leads"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <button className="primary" onClick={() => open('new')}>
        <Plus size={16} />
        New lead
      </button>
    </>
  )
  const title = (
    <Heading
      title={pipeline ? 'Pipeline' : 'Inbox'}
      sub={list.length + ' leads across your selected Pages'}
    >
      {bar}
    </Heading>
  )
  if (pipeline) {
    const now = Date.now()
    const rows = list.map((l) => {
      const status = clientStatus(s, l, now)
      return { l, status, stage: stageOf(s, l, now, status) }
    })
    const clients = rows.filter((r) => r.status.stage)
    const renewals = clients.filter(
      (r) => r.status.dueSoon && !r.status.needsStart,
    )
    const showing =
      view === 'Renewals' ? renewals : view === 'Clients' ? clients : rows
    const stages =
      view === 'All stages'
        ? [...salesStages, ...clientStages, 'Lost']
        : clientStages
    return (
      <>
        {title}
        <div className="row wrap pipeline-switch">
          {Object.entries({
            'All stages': rows,
            Clients: clients,
            Renewals: renewals,
          }).map(([label, entries]) => (
            <button
              key={label}
              aria-pressed={view === label}
              onClick={() => setView(label)}
            >
              {label} <b>{entries.length}</b>
            </button>
          ))}
          <small>
            {view === 'Renewals'
              ? 'Due in the next 7 days or overdue'
              : 'Open a client card to manage service and renewals.'}
          </small>
        </div>
        {view === 'Renewals' && !showing.length ? (
          <Empty>No renewals due in the next 7 days or overdue</Empty>
        ) : (
          <div className="kanban">
            {stages.map((stage, i) => {
              const group = showing.filter((r) => r.stage === stage)
              if (view === 'Renewals' && !group.length) return null
              if (view !== 'All stages')
                group.sort(
                  (a, b) =>
                    (a.status.latest?.end || 0) - (b.status.latest?.end || 0),
                )
              return (
                <section key={stage}>
                  <div className="row">
                    <i className={'dot c' + (i % 4)} />
                    <b>{stage}</b>
                    <Badge tone="grey">{group.length}</Badge>
                  </div>
                  {group.map(({ l, status }) => (
                    <button
                      className="panel tile"
                      key={l.id}
                      onClick={() =>
                        status.stage ? open('profile', l.id) : go('Inbox', l.id)
                      }
                    >
                      <div className="row">
                        <Avatar name={l.name} />
                        <b>{l.name}</b>
                      </div>
                      <span>{l.answers.business || page(s, l.page)}</span>
                      <small>
                        {status.stage
                          ? page(s, l.page) + ' · Sale ' + cycleOf(l)
                          : interest(l) + ' · ' + short(l.created)}
                      </small>
                      <ServiceProgress status={status} />
                      <div className="row between">
                        <small>{member(s, l.owner)}</small>
                        <ChevronRight size={15} />
                      </div>
                    </button>
                  ))}
                </section>
              )
            })}
          </div>
        )}
      </>
    )
  }
  const meet = s.bookings.find((b) => b.lead === l?.id)
  return (
    <>
      {title}
      <div className="panel inbox">
        <div className="chats">
          <Select
            aria-label="Conversation filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {['All', 'Active', 'Human', 'Stopped'].map((f) => (
              <option value={f} key={f}>
                {f} conversations
              </option>
            ))}
          </Select>
          <div className="threadlist">
            {list.map((v) => (
              <button
                className={v.id === l?.id ? 'selected' : ''}
                key={v.id}
                onClick={() => select(v.id)}
              >
                <Avatar name={v.name} />
                <div>
                  <b>{v.name}</b>
                  <small>{v.messages.at(-1)?.text || page(s, v.page)}</small>
                </div>
              </button>
            ))}
          </div>
        </div>
        {l ? (
          <>
            <div className="thread">
              <div className="row between">
                <div>
                  <h3>{l.name}</h3>
                  <small>{page(s, l.page)}</small>
                  {l.waitlist && (
                    <small>
                      Waiting list · {short(l.waitlist.time)}{' '}
                      {clock(l.waitlist.time)} ·{' '}
                      {l.waitlist.open ? 'Open now' : 'Unavailable'}
                    </small>
                  )}
                </div>
                {unresolved.length > 0 && (
                  <button
                    className="link"
                    onClick={() =>
                      ref.current?.querySelector('[data-issue]')?.focus()
                    }
                  >
                    Delivery issues ({unresolved.length})
                  </button>
                )}
                <button className="soft" onClick={() => open('profile', l.id)}>
                  Profile
                </button>
              </div>
              <div className="messages" ref={ref}>
                {l.messages.map((m, i) => (
                  <div
                    key={i}
                    className={m.by === 'Customer' ? 'bubble' : 'bubble mine'}
                  >
                    <div>
                      {m.text}
                      {m.card && (
                        <a href={bookURL(l)} target="_blank" rel="noreferrer">
                          View booking <ExternalLink size={14} />
                        </a>
                      )}
                    </div>
                    <small>
                      {m.by} · {clock(m.at)} {m.route && ' · ' + m.route}{' '}
                      {m.delivery && ' · ' + m.delivery}
                    </small>
                    {deliveryIssue(m) && (
                      <button
                        data-issue
                        className="link"
                        type="button"
                        onClick={async () => {
                          const note = prompt(
                            'Check Messenger first. Record the outcome without sending another message.',
                          )
                          if (note?.trim())
                            await run({
                              action: 'resolveDelivery',
                              lead: l.id,
                              message: m.id,
                              expected: m.delivery,
                              note,
                            }).catch(() => {})
                        }}
                      >
                        Review delivery
                      </button>
                    )}
                    {m.resolution && (
                      <small>
                        Reviewed by {m.resolution.by} · {m.resolution.note}
                      </small>
                    )}
                  </div>
                ))}
                {!l.messages.length && <Empty>No messages yet</Empty>}
              </div>
              <form
                className="compose"
                onSubmit={async (e) => {
                  e.preventDefault()
                  wait(true)
                  try {
                    await run({
                      action: test ? 'incoming' : 'reply',
                      lead: l.id,
                      text,
                      card,
                    })
                    type('')
                    attach(false)
                  } catch {
                  } finally {
                    wait(false)
                  }
                }}
              >
                <div className="row between wrap">
                  {s.demo && (
                    <button
                      className={'soft ' + (test ? 'choice' : '')}
                      type="button"
                      onClick={() => simulate(!test)}
                    >
                      {test ? 'Simulating customer' : 'Try as customer'}
                    </button>
                  )}
                  {!test && (
                    <label>
                      <input
                        type="checkbox"
                        checked={card}
                        onChange={(e) => attach(e.target.checked)}
                      />{' '}
                      Booking card
                    </label>
                  )}
                </div>
                <div className="row">
                  <input
                    required
                    value={text}
                    onChange={(e) => type(e.target.value)}
                    placeholder={
                      test ? 'Send a test inquiry…' : 'Reply as staff…'
                    }
                  />
                  <button
                    disabled={
                      busy ||
                      (!test && (l.mode === 'Stopped' || l.window < Date.now()))
                    }
                    aria-label="Send message"
                    className="primary"
                  >
                    <Send size={17} />
                  </button>
                </div>
                <small>
                  {test
                    ? 'Local demo only. Switch on the bot to test automated replies.'
                    : 'A staff reply pauses the assistant.'}
                </small>
              </form>
            </div>
            <div className="brief">
              <div className="row between">
                <h3>Client brief</h3>
                <Badge>{stageOf(s, l)}</Badge>
              </div>
              <ServiceProgress status={clientStatus(s, l)} />
              <small>
                {l.window > Date.now()
                  ? Math.ceil((l.window - Date.now()) / hour) +
                    'h left in messaging window'
                  : 'Window closed'}
              </small>
              <button
                disabled={l.mode === 'Stopped'}
                onClick={() =>
                  run({
                    action: 'mode',
                    lead: l.id,
                    mode: l.mode === 'Active' ? 'Human' : 'Active',
                  })
                }
              >
                {l.mode === 'Active'
                  ? 'Pause assistant'
                  : l.mode === 'Human'
                    ? 'Resume assistant'
                    : 'Opted out'}
              </button>
              <div className="answers">
                {Object.entries({
                  Host: member(s, l.owner),
                  Source: l.ad || 'Unknown',
                  Interest: interest(l),
                  ...l.answers,
                }).map(([k, v]) => (
                  <div key={k}>
                    <span>{k}</span>
                    <b>{v}</b>
                  </div>
                ))}
              </div>
              <small>
                {l.interaction
                  ? 'Quiz started'
                  : l.viewed
                    ? 'Booking link viewed'
                    : 'No recorded visit'}
              </small>
              {meet && (
                <button onClick={() => open('meeting', meet.id)}>
                  {meet.status} · {short(meet.start)}
                </button>
              )}
              <a
                className="button"
                href={bookURL(l)}
                target="_blank"
                rel="noreferrer"
              >
                Booking page <ExternalLink size={14} />
              </a>
              <button onClick={() => open('pay', l.id)}>Submit receipt</button>
            </div>
          </>
        ) : (
          <Empty>No matching leads</Empty>
        )}
      </div>
    </>
  )
}
export function LeadForms({
  s,
  kind,
  which,
  save,
  run,
  go,
  selected,
  notify,
  open,
}) {
  const l = lead(s, which)
  const [pid, set] = useState(selected || s.pages[0]?.id)
  const [initialRev] = useState(l?.rev)
  const owners = (k) =>
    s.users
      .filter(
        (u) =>
          u.role !== 'Head' &&
          !u.suspended &&
          u.pages.includes(k) &&
          u.team === s.pages.find((x) => x.id === k)?.team,
      )
      .map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))
  if (kind === 'new')
    return s.pages.length ? (
      <Form
        saveLabel="Create lead"
        onSave={async (v) => {
          const r = await save({ action: 'new', ...v })
          go('Inbox', r.id)
        }}
      >
        <Field label="Full name" name="name" required />
        <Field label="Facebook Page">
          <select name="page" value={pid} onChange={(e) => set(e.target.value)}>
            {s.pages.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        {s.me.role !== 'Staff' && (
          <Field label="Conversation owner">
            <select name="owner" key={pid}>
              <option value="">Assign at booking</option>
              {owners(pid)}
            </select>
          </Field>
        )}
        <Field label="Ad ID or source (optional)" name="ad" />
        {s.demo && (
          <Field label="Test customer message">
            <textarea
              name="text"
              placeholder="May coffee shop ako. Magkano ang Growth?"
            />
          </Field>
        )}
      </Form>
    ) : (
      <Empty>Add a Page in Settings first.</Empty>
    )
  if (!l) return null
  const booked = s.bookings.some((b) => active(b) && b.lead === l.id)
  const status = clientStatus(s, l)
  const paidOrPending = s.payments.some(
    (r) => inCycle(r, l) && ['Pending', 'Verified'].includes(r.state),
  )
  const canReturn =
    !booked &&
    l.mode !== 'Stopped' &&
    !s.payments.some((r) => inCycle(r, l) && r.state === 'Pending') &&
    (l.lost ||
      s.bookings.some((b) => inCycle(b, l) && b.status === 'Attended') ||
      s.payments.some(
        (r) => inCycle(r, l) && ['Verified', 'Reversed'].includes(r.state),
      ))
  return (
    <Form
      onSave={async (v) =>
        save({
          action: 'profile',
          lead: l.id,
          rev: initialRev,
          answers: v,
          ...v,
        })
      }
    >
      <div className="row">
        <Avatar big name={l.name} />
        <div>
          <h3>{l.name}</h3>
          <small>
            {page(s, l.page)} · {l.ad || 'Unknown source'} · Sale {cycleOf(l)}
          </small>
        </div>
      </div>
      {status.stage && (
        <div className="pack">
          <div className="row between wrap">
            <Badge>{status.stage}</Badge>
            <small>
              {status.paidCycles} paid{' '}
              {status.paidCycles === 1 ? 'sale' : 'sales'}
            </small>
          </div>
          <ServiceProgress status={status} />
          {status.needsStart ? (
            <>
              <small>
                Starts{' '}
                {status.daysLeft
                  ? short(status.latest.end) + ' after the current term'
                  : 'today'}{' '}
                and covers 30 calendar days in Manila. No automatic charge or
                message.
              </small>
              <button
                type="button"
                className="primary"
                onClick={() =>
                  confirm(
                    'Activate 30 days of service for ' +
                      l.name +
                      '? Save any profile edits first.',
                  ) &&
                  save({
                    action: 'activateService',
                    lead: l.id,
                    rev: initialRev,
                    cycle: cycleOf(l),
                  }).catch(() => {})
                }
              >
                Activate 30 days
              </button>
            </>
          ) : status.latest?.cycle === cycleOf(l) ? (
            canReturn ? (
              <>
                <small>
                  Open a new sale, verify the renewal receipt, then activate 30
                  more days. Any remaining days carry over.
                </small>
                <button
                  type="button"
                  className="soft"
                  onClick={async () => {
                    if (
                      !confirm(
                        'Start a renewal sale? This archives the current quiz and replaces the booking link. Save any edits first.',
                      )
                    )
                      return
                    try {
                      await save({
                        action: 'cycle',
                        lead: l.id,
                        rev: initialRev,
                        reason: '30-day service renewal',
                      })
                      open('pay', l.id)
                    } catch {
                      /* The workspace reports save errors. */
                    }
                  }}
                >
                  Start renewal
                </button>
              </>
            ) : (
              <small>
                Resolve meetings and pending payments before renewal. Opted-out
                contacts cannot start a new sale.
              </small>
            )
          ) : (
            <small>
              {paidOrPending
                ? 'Awaiting payment review'
                : 'New sale open · Submit a receipt to renew'}
            </small>
          )}
          <div className="row wrap">
            <button type="button" onClick={() => go('Inbox', l.id)}>
              Open inbox
            </button>
            {!paidOrPending && (
              <button type="button" onClick={() => open('pay', l.id)}>
                Submit receipt
              </button>
            )}
          </div>
        </div>
      )}
      {l.waitlist && (
        <div className="hint">
          Waiting list · {short(l.waitlist.time)} {clock(l.waitlist.time)} ·{' '}
          {l.waitlist.open ? 'Open now' : 'Unavailable'}
          <button
            type="button"
            onClick={() =>
              confirm('Close this request without sending a message?') &&
              save({
                action: 'closeWaitlist',
                lead: l.id,
                rev: initialRev,
              }).catch(() => {})
            }
          >
            Close request
          </button>
        </div>
      )}
      {canReturn && (
        <button
          type="button"
          onClick={async () => {
            const reason = prompt(
              'Describe the new inquiry. This archives the current quiz, resets package interest and replaces the booking link. Save any edits first.',
            )
            if (reason?.trim())
              await save({
                action: 'cycle',
                lead: l.id,
                rev: initialRev,
                reason,
              }).catch(() => {})
          }}
        >
          Start new sale
        </button>
      )}
      {l.pastCycles?.map((c) => (
        <details key={c.cycle}>
          <summary>
            Sale {c.cycle} · {short(c.started)} ·{' '}
            {pathOf(s, l.id, c.cycle) || c.lost || 'Closed'}
          </summary>
          <p>{Object.values(c.answers).join(' · ')}</p>
        </details>
      ))}
      <div className="row wrap">
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(bookURL(l))
            notify('Private link copied')
          }}
        >
          <Link2 size={15} />
          Copy link
        </button>
        <button
          type="button"
          onClick={() =>
            confirm('Invalidate the old booking link?') &&
            run({ action: 'renew', lead: l.id })
          }
        >
          Rotate link
        </button>
      </div>
      <div className="hint">
        {summary(l)}
        <br />
        Interest ·{' '}
        {Object.entries(l.scores)
          .map(([k, v]) => k + ' ' + v)
          .join(' / ') || 'No signal'}
        <br />
        Next check ·{' '}
        {l.jobs[0]
          ? short(l.jobs[0].due) + ' ' + clock(l.jobs[0].due)
          : 'None'}{' '}
        {l.skip && ' · ' + l.skip}
      </div>
      {s.me.role === 'Head' &&
        l.adOrigin &&
        Date.now() < l.created + 7 * day &&
        l.mode !== 'Stopped' && (
          <div className="pack">
            <b>Click-to-Messenger eligibility</b>
            <small>
              Only extend if you independently confirmed Meta’s permitted end
              time for this first message. Default is 24 hours.
            </small>
            <button
              type="button"
              onClick={() => {
                const evidence = prompt(
                  'Reference for verified eligibility (no secrets)',
                )
                if (!evidence) return
                const hours = Number(
                  prompt(
                    'Approved hours from the first message (up to 168)',
                    '24',
                  ),
                )
                if (hours >= 24 && hours <= 168)
                  run({
                    action: 'eligibility',
                    lead: l.id,
                    evidence,
                    until: l.created + hours * hour,
                  }).then(() => notify('Messaging eligibility updated'))
              }}
            >
              Record verified window
            </button>
          </div>
        )}
      <small>
        {l.interaction
          ? 'Quiz started'
          : l.viewed
            ? 'Link viewed'
            : 'No recorded visit'}{' '}
        ·{' '}
        {l.window > Date.now()
          ? 'Eligible until ' + short(l.window) + ' ' + clock(l.window)
          : 'Window closed'}
      </small>
      <div className="row wrap">
        <a
          className="button"
          href={bookURL(l)}
          target="_blank"
          rel="noreferrer"
        >
          View booking
        </a>
        <button
          type="button"
          disabled={l.mode === 'Stopped'}
          onClick={() =>
            run({
              action: 'mode',
              lead: l.id,
              mode: l.mode === 'Active' ? 'Human' : 'Active',
            })
          }
        >
          {l.mode === 'Active'
            ? 'Pause assistant'
            : l.mode === 'Human'
              ? 'Resume assistant'
              : 'Stopped'}
        </button>
      </div>
      {s.me.role !== 'Staff' && !booked && (
        <Field label="Conversation owner">
          <select name="owner" defaultValue={l.owner}>
            <option value="">Unassigned</option>
            {owners(l.page)}
          </select>
        </Field>
      )}
      <div className="pair">
        {Object.keys(fields).map((k) => (
          <Field
            key={k}
            label={
              k[0].toUpperCase() +
              k.slice(1) +
              (l.sources[k] ? ' · ' + l.sources[k].from : '')
            }
            name={k}
            defaultValue={l.answers[k]}
          />
        ))}
      </div>
      <Field label="Staff note" name="note" />
      {l.history.map((n, i) => (
        <small key={i}>
          {n.by} · {n.text}
        </small>
      ))}
      {!booked && !paidOrPending && (
        <Field
          name="lost"
          label="Lost reason (leave blank to keep open)"
          defaultValue={l.lost}
        />
      )}
    </Form>
  )
}
export function Calendar({ s, open }) {
  const [d, set] = useState(tomorrow()),
    [view, mode] = useState('Week'),
    [host, filter] = useState('')
  const week = Array.from({ length: view === 'Month' ? 42 : 7 }, (_, i) => {
    const base = at(view === 'Month' ? d.slice(0, 8) + '01' : d)
    return dateKey(base + (i - new Date(base + 8 * hour).getUTCDay()) * day)
  })
  const holds = !host || host === s.me.id ? s.holds || [] : []
  const all = s.bookings
    .filter(
      (b) => (!host || host === b.host) && b.status !== 'Change withdrawn',
    )
    .sort((a, b) => a.start - b.start)
  const move = (n) => {
    const x = new Date(at(d) + 8 * hour)
    if (view === 'Month') {
      x.setUTCDate(1)
      x.setUTCMonth(x.getUTCMonth() + n)
    } else x.setUTCDate(x.getUTCDate() + 7 * n)
    set(x.toISOString().slice(0, 10))
  }
  return (
    <>
      <Heading
        title="Calendar"
        sub="Appointments and host offers · Asia/Manila"
      >
        <Select value={host} onChange={(e) => filter(e.target.value)}>
          <option value="">All hosts</option>
          {s.users
            .filter((u) => u.role !== 'Head')
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </Select>
        <button className="primary" onClick={() => set(today())}>
          Today
        </button>
      </Heading>
      <Panel classes="calendar">
        <div className="row between wrap">
          <div className="row">
            <button onClick={() => move(-1)}>‹</button>
            <h2>{fmt(at(d), { month: 'long', year: 'numeric' })}</h2>
            <button onClick={() => move(1)}>›</button>
          </div>
          <div className="row">
            {['Week', 'Month', 'Agenda'].map((v) => (
              <button
                key={v}
                className={v === view ? 'choice' : ''}
                onClick={() => mode(v)}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
        {view !== 'Agenda' && (
          <div className="week">
            {week.map((k) => (
              <button
                key={k}
                className={k === d ? 'chosen' : ''}
                onClick={() => set(k)}
              >
                <small>{fmt(at(k), { weekday: 'short' })}</small>
                <b>{Number(k.slice(-2))}</b>
                <small>
                  {all.filter((b) => dateKey(b.start) === k).length +
                    holds.filter((b) => dateKey(b.start) === k).length || '–'}
                </small>
              </button>
            ))}
          </div>
        )}
      </Panel>
      <Panel
        title={
          view === 'Agenda'
            ? 'All appointments'
            : fmt(at(d), { weekday: 'long', month: 'long', day: 'numeric' })
        }
      >
        {holds
          .filter((b) => view === 'Agenda' || dateKey(b.start) === d)
          .map((b) => (
            <p className="hint" key={b.start}>
              {short(b.start)} · {clock(b.start)} – {clock(b.end)} · Original
              time held while another host reviews a change.
            </p>
          ))}
        <MeetingRows
          s={s}
          open={open}
          list={
            view === 'Agenda' ? all : all.filter((b) => dateKey(b.start) === d)
          }
        />
      </Panel>
    </>
  )
}
export function Meeting({ s, which, save, go }) {
  const b = s.bookings.find((v) => v.id === which)
  if (!b) return <Empty>Meeting no longer available</Empty>
  const l = lead(s, b.lead)
  const decide = (decision) =>
    save({ action: 'meeting', booking: b.id, version: b.version, decision })
  return (
    <div className="form">
      <div className="row between">
        <h2>{l.name}</h2>
        <Badge>{b.status}</Badge>
      </div>
      <b>
        {short(b.start)} · {clock(b.start)} – {clock(b.end)} Manila
      </b>
      <span>
        Host · {member(s, b.host)} {b.rsvp ? '· RSVP received' : ''}
      </span>
      <div className="hint">
        {summary(l)}
        <br />
        Package interest · {interest(l)}
        <br />
        Source · {l.ad || 'Unknown'}
      </div>
      {b.status === 'Pending' && (
        <div className="hint">
          Accept by {short(b.deadline)} at {clock(b.deadline)}. Declining tries
          another available host first.
          {originalSlot(s, b) &&
            ' The original slot is held until this change is accepted.'}
        </div>
      )}
      <div className="answers">
        {Object.entries(l.answers).map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="row wrap">
        <button onClick={() => go('Inbox', l.id)}>Open chat</button>
        <a
          href={bookURL(l)}
          className="button"
          target="_blank"
          rel="noreferrer"
        >
          Booking link
        </a>
        {active(b) && Date.now() < b.start && (
          <button
            className="danger"
            onClick={() =>
              confirm(
                originalSlot(s, b)
                  ? 'Cancel both the confirmed time and the change request?'
                  : 'Cancel this meeting?',
              ) && decide('cancel')
            }
          >
            Cancel
          </button>
        )}
      </div>
      {active(b) && (
        <div className="row wrap">
          {Date.now() < b.start && (
            <button onClick={() => decide('decline')}>
              Decline & reassign
            </button>
          )}
          {b.status === 'Pending' ? (
            <button className="primary" onClick={() => decide('accept')}>
              Accept offer
            </button>
          ) : (
            <>
              <button
                disabled={Date.now() < b.start + 600000}
                onClick={() => decide('No-show')}
              >
                No-show
              </button>
              <button
                className="primary"
                disabled={Date.now() < b.start}
                onClick={() => decide('Attended')}
              >
                Attended
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
