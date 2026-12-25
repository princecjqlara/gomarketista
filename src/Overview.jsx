import React, { useState } from 'react'
import {
  Users,
  CalendarCheck2,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRight,
  Plus,
  CalendarDays,
  UserCheck,
} from 'lucide-react'
import {
  dateKey,
  at,
  fmt,
  available,
  active,
  money,
  stageOf,
  salesStages,
  clientStages,
  firstConfirmations,
} from '../shared.js'
import {
  Panel,
  Avatar,
  Select,
  Heading,
  MeetingRows,
  period,
  tomorrow,
  Empty,
} from './ui.jsx'
function path(arr, w, h, max) {
  const pts = arr.map((v, i) => [(i * w) / (arr.length - 1), h - (v * h) / max])
  return pts.reduce((d, [x, y], i) => {
    if (!i) return 'M0 ' + y
    const [px, py] = pts[i - 1],
      mid = (x + px) / 2
    return d + ' C' + mid + ' ' + py + ', ' + mid + ' ' + y + ', ' + x + ' ' + y
  }, '')
}
function Chart({ days, series }) {
  const [hover, setHover] = useState(-1)
  const max = Math.max(4, Math.ceil(Math.max(...series.flat()) / 4) * 4)
  const pos = hover >= 0 && hover < days.length ? hover : -1
  return (
    <div className="chart">
      <div className="legend">
        {['New leads', 'Bookings', 'Paid clients'].map((t, i) => (
          <span key={t}>
            <i className={'dot c' + i} />
            {t}
          </span>
        ))}
      </div>
      <div
        className="plot"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          setHover(
            Math.round(
              ((e.clientX - rect.left) / rect.width) * (days.length - 1),
            ),
          )
        }}
        onMouseLeave={() => setHover(-1)}
      >
        {[4, 3, 2, 1, 0].map((i) => (
          <div className="rule" style={{ bottom: i * 25 + '%' }} key={i}>
            <span>{(i * max) / 4}</span>
          </div>
        ))}
        <svg
          viewBox="0 0 600 180"
          preserveAspectRatio="none"
          role="img"
          aria-label="Daily new leads, bookings and paid clients"
        >
          {series.map((data, i) => {
            const d = path(data, 600, 180, max),
              color = ['#7653ed', '#1ab795', '#f6a544'][i]
            return (
              <g key={i}>
                {!i && (
                  <>
                    <defs>
                      <linearGradient id="under" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor={color} stopOpacity=".21" />
                        <stop offset="1" stopColor={color} stopOpacity=".015" />
                      </linearGradient>
                    </defs>
                    <path fill="url(#under)" d={d + ' L600 180 L0 180Z'} />
                  </>
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.7"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )
          })}
        </svg>
        {days.map(
          (d, i) =>
            (i === days.length - 1 ||
              (i % (days.length === 7 ? 1 : days.length === 14 ? 2 : 5) === 0 &&
                days.length - 1 - i >= 2)) && (
              <span
                className="tick"
                key={d}
                style={{ left: (i * 100) / (days.length - 1) + '%' }}
              >
                {fmt(at(d), { month: 'short', day: 'numeric' })}
              </span>
            ),
        )}
        {pos >= 0 && (
          <div
            className="cross"
            style={{ left: (100 * pos) / (days.length - 1) + '%' }}
          >
            <div style={pos > days.length / 2 ? { right: 8 } : { left: 8 }}>
              <b>{fmt(at(days[pos]), { month: 'long', day: 'numeric' })}</b>
              {series.map((arr, i) => (
                <div key={i}>
                  {['New leads', 'Bookings', 'Paid'][i]} · {arr[pos]}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
function Stat({ title, icon: Icon, data, prior, i }) {
  const total = data.reduce((a, b) => a + b, 0),
    diff = prior ? Math.round((100 * (total - prior)) / prior) : null
  const color = ['#7952eb', '#119e88', '#ed953c', '#427bef'][i]
  const d = path(data, 92, 35, Math.max(...data, 1))
  return (
    <div className="panel stat">
      <div className="row">
        <span className={'symbol c' + i}>
          <Icon size={19} />
        </span>
        {title}
      </div>
      <div className="statnum">
        {i === 3 ? money(total) : total.toLocaleString()}
        <svg viewBox="0 0 92 40" aria-hidden="true">
          <defs>
            <linearGradient id={'s' + i} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity=".24" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={d + ' L92 40 L0 40Z'} fill={'url(#s' + i + ')'} />
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="statnote">
        {diff === null ? (
          <>
            <span className="microdot" style={{ background: color }} />
            {
              [
                'Inquiries received',
                'First confirmations',
                'Verified buyers',
                'Verified payments',
              ][i]
            }
          </>
        ) : (
          <>
            <span className={diff >= 0 ? 'good' : 'bad'}>
              {diff >= 0 ? (
                <ArrowUpRight size={14} />
              ) : (
                <ArrowDownRight size={14} />
              )}
              {Math.abs(diff)}%
            </span>{' '}
            vs previous period
          </>
        )}
      </div>
    </div>
  )
}
export default function Overview({ s, open, go, selected }) {
  const [range, setRange] = useState(7)
  const dates = period(range * 2),
    days = dates.slice(range)
  const paid = s.payments.filter((r) => r.state === 'Verified')
  const series = [s.leads, firstConfirmations(s.bookings), paid, paid].map(
    (list, i) =>
      dates.map((d) => {
        const rows = list.filter(
          (x) => dateKey(i >= 2 ? x.paidAt : x.created) === d,
        )
        if (i === 2)
          return new Set(
            rows
              .filter(
                (r) =>
                  !paid.some(
                    (p) =>
                      p.lead === r.lead &&
                      p.paidAt < r.paidAt &&
                      dateKey(p.paidAt) !== d,
                  ),
              )
              .map((r) => r.lead),
          ).size
        return i === 3 ? rows.reduce((a, b) => a + b.amount, 0) : rows.length
      }),
  )
  const staff = s.users.filter(
    (u) => u.role !== 'Head' && (!selected || u.pages.includes(selected)),
  )
  const ready = staff.filter((u) =>
    selected ? u.openPages.includes(selected) : u.openPages.length > 0,
  )
  const meetings = s.bookings
    .filter((b) => active(b) && b.end > Date.now())
    .sort((a, b) => a.start - b.start)
  const stages = [...salesStages, ...clientStages]
  const counts = s.leads.map((l) => stageOf(s, l))
  const totals = stages.map(
    (stage) => counts.filter((value) => value === stage).length,
  )
  return (
    <>
      <Heading
        title="Overview"
        sub={
          fmt(Date.now(), {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          }) + ' · Manila time'
        }
      >
        <div className="range">
          <CalendarDays size={16} />
          <Select
            value={range}
            aria-label="Overview range"
            onChange={(e) => setRange(+e.target.value)}
          >
            {[7, 14, 30].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </Select>
        </div>
        <button className="primary" onClick={() => open('new')}>
          <Plus size={17} />
          New lead
        </button>
      </Heading>
      <div className="stats">
        {['New leads', 'Meetings booked', 'Paid clients', 'Revenue'].map(
          (v, i) => (
            <Stat
              key={v}
              title={v}
              i={i}
              data={series[i].slice(range)}
              prior={series[i].slice(0, range).reduce((a, b) => a + b, 0)}
              icon={[Users, CalendarCheck2, UserCheck, Wallet][i]}
            />
          ),
        )}
      </div>
      <div className="split">
        <Panel
          title="Lead activity"
          action={<span className="muted small">Daily totals</span>}
          classes="graph"
        >
          <Chart
            days={days}
            series={series.slice(0, 3).map((a) => a.slice(range))}
          />
        </Panel>
        <Panel
          title="Tomorrow’s team"
          action={
            <button className="link" onClick={() => go('Team')}>
              View team <ArrowRight size={14} />
            </button>
          }
        >
          <div className="roster">
            <div className="row between small">
              <b>
                {ready.length} of {staff.length} available
              </b>
              <span className="muted">
                {fmt(at(tomorrow()), { month: 'short', day: 'numeric' })}
              </span>
            </div>
            <div className="bars">
              {staff.map((u) => (
                <div key={u.id} className={ready.includes(u) ? 'on' : ''} />
              ))}
            </div>
            {staff.slice(0, 5).map((u) => (
              <button
                key={u.id}
                className="staffline"
                disabled={
                  u.partialScope ||
                  (s.me.role === 'Team Leader' &&
                    u.role === 'Team Leader' &&
                    u.id !== s.me.id)
                }
                onClick={() => open('schedule', u.id)}
              >
                <Avatar name={u.name} />
                <span>{u.name}</span>
                <span className={'status ' + (ready.includes(u) ? 'ok' : '')}>
                  {u.suspended
                    ? 'Suspended'
                    : ready.includes(u)
                      ? 'Available'
                      : available(u, tomorrow())
                        ? 'No open slots'
                        : 'Away'}
                </span>
              </button>
            ))}
            {!staff.length && <Empty>Set up your team</Empty>}
          </div>
        </Panel>
      </div>
      <div className="split">
        <Panel
          title="Upcoming meetings"
          action={
            <button className="link" onClick={() => go('Calendar')}>
              Calendar <ArrowRight size={14} />
            </button>
          }
        >
          <MeetingRows compact s={s} list={meetings.slice(0, 5)} open={open} />
        </Panel>
        <Panel
          title="Sales pipeline"
          action={
            <button className="link" onClick={() => go('Pipeline')}>
              View all <ArrowRight size={14} />
            </button>
          }
        >
          <div className="funnel">
            {[
              'New leads',
              'Engaged',
              'Booking started',
              'Reserved',
              'Confirmed',
              'Attended',
              ...clientStages,
            ].map((t, i) => (
              <div key={t}>
                <span>{t}</span>
                <div>
                  <i
                    style={{
                      width: (totals[i] * 100) / Math.max(1, ...totals) + '%',
                      background: [
                        '#9e8afa',
                        '#7857ed',
                        '#689af3',
                        '#f4b55c',
                        '#37bca2',
                        '#3d9cc7',
                        '#17836b',
                        '#159d81',
                        '#7857ed',
                        '#d58932',
                      ][i],
                    }}
                  />
                </div>
                <b>{totals[i]}</b>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </>
  )
}
