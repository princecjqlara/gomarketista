import React, { useState } from 'react'
import { X, ChevronDown, Inbox, LoaderCircle } from 'lucide-react'
import { short, clock, day, dateKey } from '../shared.js'
export const today = () => dateKey()
export const tomorrow = () => dateKey(Date.now() + day)
export const period = (n = 7) =>
  Array.from({ length: n }, (_, i) => dateKey(Date.now() - (n - i - 1) * day))
export function initials(name = '') {
  return name
    .trim()
    .split(' ')
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase()
}
export function Avatar({ name = '', big = false }) {
  const i = [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 6
  return (
    <span className={'avatar a' + i + (big ? ' big' : '')}>
      {initials(name) || '?'}
    </span>
  )
}
export function Logo() {
  return (
    <div className="logo">
      <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
        <path
          d="M2 29V10a5 5 0 019-3l7 10 7-10a5 5 0 019 3v19h-8V17l-8 11-8-11v12z"
          fill="#7354ed"
        />
        <path d="M11 7l7 10 7-10-7 21-8-11z" fill="#a492ff" />
      </svg>
      Marketista
    </div>
  )
}
export const IconButton = ({ icon: Icon, label, ...rest }) => (
  <button
    className="icon"
    type="button"
    aria-label={label}
    title={label}
    {...rest}
  >
    <Icon size={18} />
  </button>
)
export function Badge({ children, tone }) {
  const defaults = {
    Confirmed: 'green',
    Verified: 'green',
    Active: 'green',
    Paid: 'green',
    'Active client': 'green',
    'Recurring client': 'purple',
    'Renewal due': 'amber',
    Attended: 'green',
    Pending: 'amber',
    Reserved: 'amber',
    Human: 'amber',
    Reschedule: 'red',
    Rejected: 'red',
    Lost: 'red',
    'No-show': 'red',
    Stopped: 'red',
    Cancelled: 'grey',
    Reversed: 'grey',
  }
  return (
    <span className={'badge ' + (tone || defaults[children] || 'purple')}>
      {children}
    </span>
  )
}
export function Panel({ title, action, children, classes = '' }) {
  return (
    <section className={'panel ' + classes}>
      {title && (
        <div className="paneltop">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}
export function Modal({ title, onClose, children, wide = false }) {
  React.useEffect(() => {
    const f = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', f)
    return () => document.removeEventListener('keydown', f)
  }, [onClose])
  return (
    <div
      className="overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={'modal ' + (wide ? 'wide' : '')}
      >
        <div className="paneltop">
          <h2>{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        {children}
      </section>
    </div>
  )
}
export function Empty({ children }) {
  return (
    <div className="empty">
      <Inbox size={26} />
      {children}
    </div>
  )
}
export function Field({ label, children, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children || <input {...props} />}
    </label>
  )
}
export function Form({ children, onSave, saveLabel = 'Save changes', footer }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        const f = new FormData(e.currentTarget)
        try {
          setError('')
          setBusy(true)
          await onSave(Object.fromEntries(f), f)
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }}
    >
      {children}
      {error && <div className="error">{error}</div>}
      <div className="row end">
        {footer}
        <button disabled={busy} className="primary">
          {busy ? <LoaderCircle className="spin" size={17} /> : null}
          {saveLabel}
        </button>
      </div>
    </form>
  )
}
export const page = (s, id) =>
  s.pages.find((x) => x.id === id)?.name || 'No Page'
export const member = (s, id) =>
  s.users.find((x) => x.id === id)?.name || 'Unassigned'
export const lead = (s, id) => s.leads.find((x) => x.id === id)
export const bookURL = (l) => location.origin + '/book#' + l.token
export function Select({ children, ...props }) {
  return (
    <span className="select">
      <select {...props}>{children}</select>
      <ChevronDown size={15} />
    </span>
  )
}
export function MeetingRows({ s, list, open, compact = false }) {
  return list.length ? (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>Client</th>
            <th>Meeting time</th>
            {!compact && <th>Facebook Page</th>}
            <th>Host</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {list.map((b) => {
            const l = lead(s, b.lead),
              u = member(s, b.host)
            return (
              <tr key={b.id} onClick={() => open('meeting', b.id)}>
                <td>
                  <div className="row">
                    <Avatar name={l.name} />
                    <button className="plain">{l.name}</button>
                  </div>
                </td>
                <td>
                  {dateKey(b.start) === tomorrow()
                    ? 'Tomorrow'
                    : dateKey(b.start) === today()
                      ? 'Today'
                      : short(b.start)}{' '}
                  · {clock(b.start)}
                </td>
                {!compact && <td>{page(s, b.page)}</td>}
                <td>{compact ? u.split(' ')[0] : u}</td>
                <td>
                  <Badge>{b.status}</Badge>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>No meetings on this schedule</Empty>
  )
}
export function Heading({ title, sub, children }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <div className="sub">{sub}</div>
      </div>
      <div className="row wrap">{children}</div>
    </div>
  )
}
export const api = async (method, data, op = '', page = '') => {
  const headers = { 'Content-Type': 'application/json' }
  if (!op || op === 'facebook') {
    headers['x-profile'] = sessionStorage.profile || 'head'
    if (sessionStorage.auth)
      headers.authorization = 'Bearer ' + sessionStorage.auth
  }
  const r = await fetch(
    '/api/desk' +
      (op ? '?op=' + op : page ? '?page=' + encodeURIComponent(page) : ''),
    {
      method,
      headers,
      body: data ? JSON.stringify(data) : undefined,
    },
  )
  const json = await r.json()
  if (!r.ok) throw Object.assign(new Error(json.error), { status: r.status })
  return json
}
