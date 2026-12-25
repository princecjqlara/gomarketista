import React, { useEffect, useState, useRef } from 'react'
import {
  LayoutDashboard,
  MessagesSquare,
  Columns3,
  CalendarDays,
  UsersRound,
  ChartNoAxesCombined,
  Wallet,
  Settings2,
  Sparkles,
  PanelLeft,
  Bell,
  ChevronDown,
  ChevronRight,
  Menu,
} from 'lucide-react'
import {
  api,
  Avatar,
  Empty,
  Form,
  Field,
  Logo,
  Modal,
  IconButton,
  Select,
  lead,
} from './ui.jsx'
import {
  short,
  clock,
  meetingTasks,
  attentionReason,
  permitsReview,
} from '../shared.js'
import { pipelineRows } from './deadlines.js'
import Pipeline from './Pipeline'
import Overview from './Overview'
import { Sales, Calendar, LeadForms, Meeting } from './Sales'
import { Payments, Team, TeamForm, Ads, MoneyForm } from './Admin'
import { Settings, SettingsForm } from './Settings'
const nav = [
  [
    'Workspace',
    [
      ['Overview', LayoutDashboard],
      ['Inbox', MessagesSquare],
      ['Pipeline', Columns3],
      ['Calendar', CalendarDays],
    ],
  ],
  [
    'Business',
    [
      ['Team', UsersRound],
      ['Payments', Wallet],
      ['Ad performance', ChartNoAxesCombined],
    ],
  ],
  [
    'Manage',
    [
      ['AI & knowledge', Sparkles],
      ['Settings', Settings2],
    ],
  ],
]
const titles = {
  new: 'New lead',
  meeting: 'Meeting details',
  pay: 'Submit receipt',
  review: 'Payment review',
  schedule: 'Availability & meeting link',
  member: 'Team member',
  assignPages: 'Assign Pages to staff',
  suspend: 'Account status',
  profile: 'Client profile',
  spend: 'Ad spend',
  settings: 'Page preferences',
  knowledge: 'Knowledge library',
  page: 'Add Facebook Page',
  notifications: 'Needs attention',
  account: 'Your account',
}
function Login({ config, error }) {
  return (
    <div className="booking">
      <Logo />
      <div className="panel login">
        <h2>{config?.ready ? 'Sign in' : 'Workspace setup'}</h2>
        {error && <p className="error">{error}</p>}
        {config?.ready && !config.demo ? (
          <Form
            saveLabel="Sign in"
            onSave={async (v) => {
              const r = await fetch(
                config.url + '/auth/v1/token?grant_type=password',
                {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    apikey: config.key,
                  },
                  body: JSON.stringify(v),
                },
              )
              if (!r.ok) throw Error('Check your email and password.')
              sessionStorage.auth = (await r.json()).access_token
              location.reload()
            }}
          >
            <Field name="email" type="email" label="Email" required />
            <Field name="password" type="password" label="Password" required />
          </Form>
        ) : (
          <p>
            {config && !config.ready
              ? 'Configure the operations database, contact shards and Supabase Auth in the server environment.'
              : 'Loading workspace…'}
          </p>
        )}
        {error && (
          <button
            onClick={() => {
              sessionStorage.clear()
              location.reload()
            }}
          >
            Reset session
          </button>
        )}
      </div>
    </div>
  )
}
export default function App() {
  const [config, configure] = useState(),
    [state, set] = useState(),
    [error, err] = useState(''),
    [toast, notify] = useState(''),
    [selected, filter] = useState(''),
    [screen, view] = useState(
      new URLSearchParams(location.search).has('facebook')
        ? 'Settings'
        : 'Overview',
    ),
    [mobile, toggle] = useState(false),
    [collapsed, shrink] = useState(false),
    [modal, show] = useState([]),
    [selectedLead, select] = useState('')
  const seq = useRef(0)
  const currentPage = useRef('')
  const [kind, which] = modal
  const close = () => show([]),
    open = (type, id) => show([type, id])
  const go = (screen, lead) => {
    view(screen)
    close()
    toggle(false)
    if (lead) select(lead)
    window.scrollTo(0, 0)
  }
  const refresh = React.useCallback(async function loadPage(
    page = currentPage.current,
  ) {
    const version = ++seq.current
    try {
      const r = await api('GET', null, '', page)
      if (seq.current === version) {
        if (page && !r.data.pages.some((p) => p.id === page))
          return loadPage('')
        currentPage.current = page
        filter(page)
        set(r.data)
        err('')
      }
    } catch (e) {
      if (seq.current !== version) return
      if (e.status === 401 || e.status === 403) set(null)
      err(e.message)
    }
  }, [])
  useEffect(() => {
    api('GET', null, 'config')
      .then((c) => {
        configure(c)
        if (c.ready && (c.demo || sessionStorage.auth)) refresh()
      })
      .catch((e) => err(e.message))
  }, [refresh])
  const ready = !!state
  useEffect(() => {
    if (!ready) return
    const timer = setInterval(() => {
      if (!document.hidden) refresh()
    }, 15000)
    const visible = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', visible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [ready, refresh])
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => notify(''), 3600)
      return () => clearTimeout(timer)
    }
  }, [toast])
  const run = React.useCallback(
    async (data) => {
      try {
        const page = currentPage.current
        // A manual lead can be created on a different Page from the active filter.
        const target = page && data.action === 'new' ? data.page : page
        const r = await api('POST', data, '', target)
        if (page !== currentPage.current) {
          await refresh()
          return r
        }
        seq.current++
        currentPage.current = target
        filter(target)
        set(r.data)
        return r
      } catch (e) {
        if (e.status === 401) {
          seq.current++
          set(null)
          err(e.message)
        }
        notify(e.message)
        throw e
      }
    },
    [refresh],
  )
  if (!state) return <Login config={config} error={error} />
  const save = async (data) => {
    const r = await run(data)
    close()
    notify('Changes saved')
    return r
  }
  return (
    <Workspace
      {...{
        state,
        refresh,
        toast,
        error,
        notify,
        run,
        save,
        selected,
        filter: (page) => {
          close()
          refresh(page)
        },
        screen,
        mobile,
        toggle,
        collapsed,
        shrink,
        kind,
        which,
        go,
        open,
        close,
        selectedLead,
        select,
      }}
    />
  )
}
export function Workspace(props) {
  const {
    state,
    toast,
    error,
    selected,
    filter,
    screen,
    mobile,
    toggle,
    collapsed,
    shrink,
    kind,
    which,
    go,
    open,
    close,
  } = props
  const match = (x) => !selected || x.page === selected
  const s = {
    ...state,
    leads: state.leads.filter(match),
    bookings: state.bookings.filter(match),
    holds: (state.holds || []).filter(match),
    payments: state.payments.filter(match),
    spend: state.spend.filter(match),
  }
  const rows = pipelineRows(s)
  const context = { ...props, s, rows }
  const tasks = meetingTasks(s.bookings).map((b) => ({
    title: lead(s, b.lead).name,
    sub:
      (b.status === 'Confirmed' ? 'Record attendance' : b.status) +
      ' · ' +
      short(b.start) +
      ' ' +
      clock(b.start),
    type: 'meeting',
    id: b.id,
  }))
  for (const r of s.payments.filter(
    (r) =>
      permitsReview(s.me, r, 'Verified') || permitsReview(s.me, r, 'Declined'),
  ))
    tasks.push({
      title: r.ref,
      sub: r.reversalRequest
        ? 'Reversal awaiting review'
        : 'Receipt awaiting review',
      type: 'review',
      id: r.id,
    })
  for (const { l, status, deadlines } of rows) {
    const payment = deadlines.find((d) => d.type === 'Payment' && d.bucket <= 1)
    if (payment)
      tasks.push({
        title: l.name,
        sub:
          payment.days < 0
            ? 'Payment overdue · ' + short(payment.time)
            : 'Payment due today',
        type: 'profile',
        id: l.id,
      })
    if (status.needsStart || status.dueSoon)
      tasks.push({
        title: l.name,
        sub: status.needsStart
          ? 'Paid · Start service'
          : status.daysLeft
            ? 'Renewal on ' + short(status.latest.end)
            : 'Renewal due',
        type: 'profile',
        id: l.id,
      })
  }
  const need = s.leads.filter((l) => attentionReason(l))
  const head = s.me.role === 'Head'
  return (
    <div
      className={
        'app ' + (collapsed ? 'collapsed ' : '') + (mobile ? 'mobile' : '')
      }
    >
      <div className="shade" onClick={() => toggle(false)} />
      <aside className="sidebar">
        <Logo />
        {nav.map(([group, items]) =>
          group === 'Manage' && !head ? null : (
            <div key={group} className="navgroup">
              <small>{group}</small>
              {items.map(([name, Icon]) => (
                <button
                  key={name}
                  title={name}
                  className={'navitem ' + (screen === name ? 'current' : '')}
                  onClick={() => go(name)}
                >
                  <Icon size={19} strokeWidth={1.8} />
                  <span>{name}</span>
                  {name === 'Inbox' && need.length > 0 && <b>{need.length}</b>}
                </button>
              ))}
            </div>
          ),
        )}
        <div className="navbottom">
          <div className="local">
            <span className="online" />
            <span>{s.demo ? 'Demo workspace' : 'Workspace online'}</span>
          </div>
          <button className="account" onClick={() => open('account')}>
            <Avatar name={s.me.name} />
            <span>
              <b>{s.me.name}</b>
              <small>{s.me.role}</small>
            </span>
            <ChevronDown size={15} />
          </button>
        </div>
      </aside>
      <main className="content">
        <header className="top">
          <div className="row">
            <div className="desktop">
              <IconButton
                icon={PanelLeft}
                label="Toggle sidebar"
                onClick={() => shrink(!collapsed)}
              />
            </div>
            <div className="hamburger">
              <IconButton
                icon={Menu}
                label="Open menu"
                onClick={() => toggle(true)}
              />
            </div>
            <div className="crumb row">
              <span>Workspace</span>
              <ChevronRight size={14} />
              <b>{screen}</b>
            </div>
          </div>
          <div className="row">
            <div className="range pages">
              <b className="fb">f</b>
              <Select
                aria-label="Filter Facebook Page"
                value={selected}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All Pages</option>
                {s.pages.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="bell">
              <IconButton
                icon={Bell}
                label="Notifications"
                onClick={() => open('notifications')}
              />
              {(tasks.length > 0 || need.length > 0) && <i />}
            </div>
            <button
              className="profile"
              title="Account"
              onClick={() => open('account')}
            >
              <Avatar name={s.me.name} />
            </button>
          </div>
        </header>
        <div className="body">
          {error && <div className="error">{error}</div>}
          {screen === 'Overview' ? (
            <Overview {...context} />
          ) : screen === 'Pipeline' ? (
            <Pipeline key={selected} {...context} />
          ) : screen === 'Inbox' ? (
            <Sales key={selected} {...context} />
          ) : screen === 'Calendar' ? (
            <Calendar {...context} />
          ) : screen === 'Payments' ? (
            <Payments {...context} />
          ) : screen === 'Team' ? (
            <Team {...context} />
          ) : screen === 'Ad performance' ? (
            <Ads {...context} />
          ) : head ? (
            <Settings ai={screen === 'AI & knowledge'} {...context} />
          ) : (
            <Overview {...context} />
          )}
        </div>
      </main>
      {kind && (
        <Modal key={kind + which} title={titles[kind]} onClose={close}>
          {kind === 'account' ? (
            <div className="form">
              <div className="row">
                <Avatar big name={s.me.name} />
                <div>
                  <h3>{s.me.name}</h3>
                  <small>
                    {s.me.email} · {s.me.role}
                  </small>
                </div>
              </div>
              {s.me.role !== 'Head' && (
                <button onClick={() => open('schedule', s.me.id)}>
                  My availability
                </button>
              )}
              {s.demo ? (
                <>
                  <div className="hint">
                    Demo mode uses local sample data. Messages stay here. Switch
                    accounts to test permissions, host offers and receipt
                    reviews.
                  </div>
                  <Field label="View as">
                    <select
                      value={s.me.id}
                      onChange={(e) => {
                        sessionStorage.profile = e.target.value
                        location.reload()
                      }}
                    >
                      {s.profiles.map((u) => (
                        <option
                          key={u.id}
                          disabled={!!u.suspended}
                          value={u.id}
                        >
                          {u.name} · {u.role}
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              ) : (
                <button
                  onClick={() => {
                    sessionStorage.clear()
                    location.reload()
                  }}
                >
                  Sign out
                </button>
              )}
            </div>
          ) : kind === 'notifications' ? (
            <div className="form">
              {!tasks.length && !need.length && <Empty>You’re caught up</Empty>}
              {tasks.map((t) => (
                <button
                  className="task"
                  key={t.type + ':' + t.id + ':' + t.sub}
                  onClick={() => open(t.type, t.id)}
                >
                  {t.title}
                  <small>{t.sub}</small>
                </button>
              ))}
              {need.map((l) => (
                <button
                  className="task"
                  key={l.id}
                  onClick={() => go('Inbox', l.id)}
                >
                  {l.name}
                  <small>{attentionReason(l)}</small>
                </button>
              ))}
            </div>
          ) : kind === 'meeting' ? (
            <Meeting {...context} />
          ) : ['new', 'profile'].includes(kind) ? (
            <LeadForms {...context} />
          ) : ['pay', 'review', 'spend'].includes(kind) ? (
            <MoneyForm {...context} />
          ) : ['schedule', 'member', 'suspend', 'assignPages'].includes(
              kind,
            ) ? (
            <TeamForm {...context} />
          ) : (
            <SettingsForm {...context} />
          )}
        </Modal>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  )
}
