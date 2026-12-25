import React, { useState } from 'react'
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  X,
} from 'lucide-react'
import {
  salesStages,
  clientStages,
  short,
  clock,
  day,
  termDays,
  dateKey,
  at,
} from '../shared.js'
import { Avatar, Badge, Empty, Heading, member, page, Select } from './ui.jsx'
import { deadlineTypes, windows } from './deadlines.js'

function DeadlineMap({ rows, selected, choose }) {
  const counts = Object.fromEntries(
    deadlineTypes.map((type) => [type, windows.map(() => 0)]),
  )
  for (const row of rows)
    for (const d of row.deadlines) counts[d.type][d.bucket]++
  const peak = Math.max(1, ...Object.values(counts).flat())
  return (
    <section className="panel deadline-map" aria-label="Deadline heatmap">
      <div className="row between wrap">
        <h2 className="row">
          <CalendarClock size={17} />
          Deadlines
        </h2>
        <small>Manila time · Select a count to filter</small>
      </div>
      <div className="heat-grid">
        <span />
        {windows.map((label, i) => (
          <span key={label} className={'heat-label tone-' + i}>
            {label}
          </span>
        ))}
        {deadlineTypes.map((type) => (
          <React.Fragment key={type}>
            <b>{type}s</b>
            {counts[type].map((count, i) => {
              const label = type + 's · ' + windows[i]
              const pressed = selected === label
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={label + ' · ' + count}
                  aria-pressed={pressed}
                  className={'heat-cell tone-' + i}
                  disabled={!count && !pressed}
                  style={{
                    '--density': count
                      ? 14 + Math.round((68 * count) / peak) + '%'
                      : '0%',
                  }}
                  onClick={() => choose(pressed ? 'All' : label)}
                >
                  {count}
                </button>
              )
            })}
          </React.Fragment>
        ))}
      </div>
    </section>
  )
}

function Deadline({ item }) {
  const { type, time, days, bucket } = item
  const when =
    type === 'Offer' ? short(time) + ' · ' + clock(time) : short(time)
  const timing =
    bucket === 0
      ? days < 0
        ? -days + 'd overdue'
        : 'Overdue'
      : days === 0
        ? 'Today'
        : days === 1
          ? 'Tomorrow'
          : 'In ' + days + 'd'
  return (
    <span className={'due-line tone-' + bucket}>
      <b>
        {type} · {timing}
      </b>
      <small>{when}</small>
    </span>
  )
}

function Payment({ row }) {
  const { status, unpaid, paid, review } = row
  const label = review ? 'In review' : unpaid ? 'Unpaid' : paid ? 'Paid' : '—'
  const current = status.current
  const elapsed = current
    ? termDays - (current.end - at(dateKey())) / day + 1
    : 0
  return (
    <span className="pipe-payment">
      <b
        className={
          review ? 'waiting' : unpaid ? 'outstanding' : paid ? 'settled' : ''
        }
      >
        {label}
      </b>
      {current && (
        <span className="pipe-service">
          <progress aria-label="Service days" max={termDays} value={elapsed} />
          <small>
            Day {elapsed}/{termDays}
          </small>
        </span>
      )}
      {status.needsStart && <small>Start service</small>}
    </span>
  )
}

const deadlineLabel = (d) => d.type + 's · ' + windows[d.bucket]
function priority(row, view) {
  const d = row.deadlines.find(
    (d) =>
      deadlineLabel(d) === view ||
      (view === 'Renewals' && d.type === 'Renewal') ||
      (view === 'Unpaid' && d.type === 'Payment'),
  )
  return d || row.deadlines[0]
}

export default function Pipeline({ s, rows, open }) {
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState('')
  const [view, setView] = useState('All')
  const [size, setSize] = useState(10)
  const [index, setIndex] = useState(0)
  const choose = (v) => {
    setView(v)
    setIndex(0)
  }
  const q = search.trim().toLowerCase()
  const matches = rows.filter(
    ({ l, stage: current }) =>
      (!stage || current === stage) &&
      (!q ||
        [
          l.name,
          l.channel,
          l.ad,
          page(s, l.page),
          member(s, l.owner),
          ...Object.values(l.answers),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)),
  )
  const tabs = {
    All: matches,
    Facebook: matches.filter((r) => r.l.channel === 'Facebook Messenger'),
    Clients: matches.filter((r) => r.status.stage),
    Renewals: matches.filter((r) => r.status.dueSoon && !r.status.needsStart),
    Unpaid: matches.filter((r) => r.unpaid),
    'In review': matches.filter((r) => r.review),
  }
  const selected =
    tabs[view] ||
    matches.filter((r) => r.deadlines.some((d) => deadlineLabel(d) === view))
  const sorted = selected
    .map((row) => ({ row, due: priority(row, view) }))
    .sort(
      (a, b) =>
        (view === 'Facebook' ? b.row.l.created - a.row.l.created : 0) ||
        (a.due?.bucket ?? 5) - (b.due?.bucket ?? 5) ||
        (a.due?.time ?? 0) - (b.due?.time ?? 0) ||
        b.row.l.last - a.row.l.last ||
        a.row.l.id.localeCompare(b.row.l.id),
    )
  const total = sorted.length
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.min(index, pages - 1)
  const first = current * size
  const visible = sorted.slice(first, first + size)
  return (
    <>
      <Heading
        title="Pipeline"
        sub={
          view === 'Facebook'
            ? 'Facebook Messenger · Newest leads first'
            : 'Earliest deadlines first · Open a row to manage the sale'
        }
      >
        <div className="search">
          <Search size={16} />
          <input
            type="search"
            placeholder="Search contacts"
            aria-label="Search pipeline"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setIndex(0)
            }}
          />
        </div>
        <button className="primary" onClick={() => open('new')}>
          <Plus size={16} />
          New lead
        </button>
      </Heading>
      <DeadlineMap rows={matches} selected={view} choose={choose} />
      <section className="panel pipe-list" aria-label="Pipeline contacts">
        <div className="pipe-tools row between wrap">
          <div className="pipe-tabs row wrap">
            {Object.entries(tabs).map(([key, items]) => (
              <button
                key={key}
                aria-pressed={view === key}
                onClick={() => choose(key)}
                title={
                  key === 'Renewals'
                    ? 'Due within 7 days or overdue'
                    : undefined
                }
              >
                {key} <b>{items.length}</b>
              </button>
            ))}
          </div>
          <Select
            aria-label="Pipeline stage"
            value={stage}
            onChange={(e) => {
              setStage(e.target.value)
              setIndex(0)
            }}
          >
            <option value="">All stages</option>
            {[...salesStages, ...clientStages, 'Lost'].map((label) => (
              <option key={label}>{label}</option>
            ))}
          </Select>
        </div>
        {!tabs[view] && (
          <div className="pipe-scope">
            <button
              className="soft"
              aria-label="Clear deadline filter"
              onClick={() => choose('All')}
            >
              {view} <X size={14} />
            </button>
          </div>
        )}
        {total ? (
          <>
            <div aria-hidden="true" className="pipe-grid pipe-columns">
              <span>Contact / Page</span>
              <span>Stage</span>
              <span>Payment</span>
              <span>Deadline</span>
              <span>Owner</span>
            </div>
            {visible.map(({ row, due }) => {
              const { l } = row
              return (
                <button
                  className="pipe-grid pipe-row"
                  key={l.id}
                  onClick={() => open('profile', l.id)}
                >
                  <span className="row pipe-contact">
                    <Avatar name={l.name} />
                    <span>
                      <b>{l.name}</b>
                      <small>{page(s, l.page)}</small>
                      {l.channel === 'Facebook Messenger' && (
                        <small className="pipe-facebook">
                          Facebook {l.adOrigin ? 'ad' : 'Messenger'} ·{' '}
                          {short(l.created)}
                        </small>
                      )}
                    </span>
                  </span>
                  <Badge>{row.stage}</Badge>
                  <Payment row={row} />
                  <span className="pipe-dates">
                    {due ? (
                      <Deadline item={due} />
                    ) : (
                      <small>{row.unpaid ? 'No due date' : '—'}</small>
                    )}
                    {row.deadlines
                      .filter((d) => d !== due)
                      .map((d) => (
                        <Deadline key={d.type} item={d} />
                      ))}
                  </span>
                  <span className="pipe-owner">{member(s, l.owner)}</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              )
            })}
          </>
        ) : (
          <Empty>
            {view === 'Facebook' && !stage && !q
              ? 'New conversations from subscribed Facebook Pages appear here automatically.'
              : rows.length
                ? 'No contacts match these filters.'
                : 'New Messenger conversations on subscribed Pages appear here. You can also add a lead manually.'}
            {!!rows.length && (
              <button
                className="link"
                onClick={() => {
                  setStage('')
                  setSearch('')
                  choose('All')
                }}
              >
                Clear filters
              </button>
            )}
          </Empty>
        )}
        <div className="row between wrap pipe-foot">
          <div className="row">
            <small aria-live="polite">
              {total ? first + 1 : 0}–{first + visible.length} of {total}
            </small>
            <Select
              value={size}
              aria-label="Contacts per page"
              onChange={(e) => {
                setSize(Number(e.target.value))
                setIndex(0)
              }}
            >
              {[10, 25, 50].map((n) => (
                <option value={n} key={n}>
                  {n} per page
                </option>
              ))}
            </Select>
          </div>
          <div className="row">
            <button
              aria-label="Previous page"
              disabled={current === 0}
              onClick={() => setIndex(current - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <small>
              Page {current + 1} of {pages}
            </small>
            <button
              aria-label="Next page"
              disabled={current + 1 >= pages}
              onClick={() => setIndex(current + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>
    </>
  )
}
