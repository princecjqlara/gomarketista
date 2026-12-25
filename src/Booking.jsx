import React, { useState, useEffect } from 'react'
import { ArrowRight, Clock3, Globe2, Video } from 'lucide-react'
import { api, Logo, Field, Badge, Empty, Form } from './ui.jsx'
import { fields, core, clock, fmt, dateKey } from '../shared.js'
const options = {
  goal: ['More inquiries', 'More bookings', 'More sales', 'Brand awareness'],
  ads: ['Already running', 'Not running', 'First time'],
  budget: ['₱300/day', '₱500/day', '₱1,000/day'],
}
export default function Booking() {
  const [consent, permit] = useState(false)
  const [s, set] = useState(),
    [error, err] = useState(''),
    [busy, pending] = useState(false),
    [step, goto] = useState('view'),
    [selected, choose] = useState(''),
    [time, pick] = useState(),
    [edit, change] = useState(false)
  const latest = React.useRef(0)
  const retry = React.useRef()
  const run = React.useCallback(async (action, x = {}) => {
    const request = ++latest.current
    pending(true)
    err('')
    try {
      const token = location.hash.slice(1)
      const storageKey = 'booking-retry:' + token
      let retryKey = retry.current?.token === token ? retry.current.key : null
      try {
        retryKey ||= sessionStorage.getItem(storageKey)
      } catch {}
      if (action === 'book' && !retryKey) {
        retryKey = Array.from(
          window.crypto.getRandomValues(new Uint8Array(16)),
          (v) => v.toString(16).padStart(2, '0'),
        ).join('')
        retry.current = { token, key: retryKey }
        try {
          sessionStorage.setItem(storageKey, retryKey)
        } catch {}
      }
      const data = await api('POST', { token, retryKey, action, ...x }, 'book')
      if (request !== latest.current) return
      if (data.manageToken) {
        window.history.replaceState(null, '', '#' + data.manageToken)
        retry.current = null
        try {
          sessionStorage.removeItem(storageKey)
        } catch {}
      }
      set(data)
      return data
    } catch (e) {
      if (request === latest.current) {
        if (e.status === 404) set(undefined)
        err(e.message)
      }
    } finally {
      if (request === latest.current) pending(false)
    }
  }, [])
  useEffect(() => {
    const open = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', open)
      run('view', { visible: true })
    }
    document.addEventListener('visibilitychange', open)
    open()
    return () => document.removeEventListener('visibilitychange', open)
  }, [run])
  const b = s?.booking
  useEffect(() => {
    if (
      !['Pending', 'Confirmed'].includes(b?.status) ||
      b?.ended ||
      step !== 'view' ||
      busy
    )
      return
    const timer = setInterval(() => run('view'), 12000)
    return () => clearInterval(timer)
  }, [b?.status, b?.ended, step, busy, run])
  const date = (t) => fmt(t, { weekday: 'long', month: 'long', day: 'numeric' })
  const start = async () => {
    const d = await run('start')
    if (d) goto(core.some((k) => !d.answers[k]) ? 'quiz' : 'slots')
  }
  const dates = s ? [...new Set(s.slots.map(dateKey))] : []
  const d = dates.includes(selected) ? selected : dates[0]
  const missing = s ? core.filter((k) => !s.answers[k]) : []
  const key = missing[0]
  const save = async (answers) => {
    const next = await run('save', { answers, rev: s.rev })
    if (next) {
      change(false)
      goto(core.every((k) => next.answers[k]) ? 'slots' : 'quiz')
    }
  }
  const details = s && (
    <div className="answers">
      {core
        .filter((k) => s.answers[k])
        .map((k) => (
          <div key={k}>
            <span>{k}</span>
            <b>{s.answers[k]}</b>
          </div>
        ))}
    </div>
  )
  const status = b && ['Confirmed', 'Pending'].includes(b.status)
  return (
    <div className="booking">
      <Logo />
      <div className="bookcard panel">
        {s && (
          <>
            <aside>
              <Badge>{s.name}</Badge>
              <h1>Facebook Ads consultation</h1>
              <p>Pag-usapan natin ang goals at budget ng business ninyo.</p>
              <div className="row">
                <Clock3 size={17} />
                {step === 'view' && status ? b.duration : s.duration} minutes
              </div>
              <div className="row">
                <Video size={17} />
                Online meeting
              </div>
              <div className="row">
                <Globe2 size={17} />
                Asia/Manila (GMT+8)
              </div>
              {s.demo && <small>Demo booking • Sample data</small>}
            </aside>
            <section>
              {s.waitlist && (
                <div className="hint">
                  <b>
                    Waiting list · {date(s.waitlist)} at {clock(s.waitlist)}
                  </b>
                  <p>
                    {s.slots.includes(s.waitlist)
                      ? 'Open na ang oras. Choose it below to reserve.'
                      : 'Naka-lista ang request ninyo. Wala pang reservation.'}
                  </p>
                  <button
                    disabled={busy}
                    onClick={() => run('leave', { rev: s.rev })}
                  >
                    Leave waiting list
                  </button>
                </div>
              )}
              {step === 'view' && status ? (
                <>
                  <Badge>{b.status}</Badge>
                  <h2>
                    {b.ended
                      ? 'Meeting time has ended'
                      : b.status === 'Confirmed'
                        ? 'Confirmed na!'
                        : 'Reserved ang oras ninyo'}
                  </h2>
                  <p>
                    {date(b.start)} at {clock(b.start)}
                    {b.host ? ' with ' + b.host : ''}
                  </p>
                  {b.ended ? (
                    <p>
                      Please message the Page if you need another appointment.
                    </p>
                  ) : b.status === 'Pending' ? (
                    <>
                      <p>
                        Waiting for the host to accept. This page updates
                        automatically.
                      </p>
                      {b.originalStart && (
                        <div className="hint">
                          Your confirmed slot on {date(b.originalStart)} at{' '}
                          {clock(b.originalStart)} is held until the change is
                          accepted.
                          <button
                            disabled={busy}
                            onClick={() =>
                              run('withdraw', {
                                booking: b.id,
                                version: b.version,
                              })
                            }
                          >
                            Keep original time
                          </button>
                        </div>
                      )}
                    </>
                  ) : b.link ? (
                    <>
                      <a
                        target="_blank"
                        rel="noreferrer"
                        className="primary button"
                        href={b.link}
                      >
                        Join meeting <ArrowRight size={16} />
                      </a>
                      <button
                        disabled={busy || b.rsvp || b.started}
                        onClick={() =>
                          run('rsvp', { booking: b.id, version: b.version })
                        }
                      >
                        {b.rsvp ? 'Attendance confirmed' : 'Tuloy ako'}
                      </button>
                    </>
                  ) : (
                    <p>
                      Please message the Page for the latest meeting details.
                    </p>
                  )}
                  {!b.started && (
                    <>
                      {!b.originalStart && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            pick(null)
                            goto('slots')
                          }}
                        >
                          Palit oras
                        </button>
                      )}
                      <button
                        disabled={busy}
                        className="link danger"
                        onClick={() =>
                          confirm(
                            b.originalStart
                              ? 'Cancel both the original meeting and the change request?'
                              : 'Cancel your reservation?',
                          ) &&
                          run('cancel', { booking: b.id, version: b.version })
                        }
                      >
                        {b.originalStart
                          ? 'Cancel both times'
                          : 'Cancel meeting'}
                      </button>
                      <small>
                        Reference {b.id.slice(0, 8).toUpperCase()} · Save this
                        new private link to manage your meeting. The original
                        link has expired.
                      </small>
                    </>
                  )}
                </>
              ) : step === 'view' ? (
                <>
                  <h2>
                    {b?.status === 'Attended'
                      ? 'Thanks for meeting with us!'
                      : b
                        ? 'Pumili ng bagong oras'
                        : 'Book a meeting'}
                  </h2>
                  <p>
                    {b?.status === 'Reschedule'
                      ? 'Sorry, no host is free at your original time. Please choose another opening.'
                      : missing.length
                        ? 'Sagutan lang ang ' +
                          missing.length +
                          ' quick question' +
                          (missing.length === 1 ? '' : 's') +
                          '. We’ll save your progress.'
                        : 'Review your details and choose an opening.'}
                  </p>
                  {details}
                  <button className="primary" disabled={busy} onClick={start}>
                    {missing.length ? 'Continue' : 'Choose a time'}
                    <ArrowRight size={16} />
                  </button>
                  <small>
                    Your assigned team can see your answers to prepare for the
                    consultation. Keep this link private.
                  </small>
                </>
              ) : edit ? (
                <Form saveLabel="Update details" onSave={save}>
                  {core.map((k) => (
                    <Field
                      key={k}
                      label={fields[k]}
                      defaultValue={s.answers[k]}
                      name={k}
                      maxLength="140"
                    />
                  ))}
                </Form>
              ) : step === 'quiz' && key ? (
                <>
                  <small>
                    Question {core.length - missing.length + 1} of {core.length}
                  </small>
                  <h2>{fields[key]}</h2>
                  {options[key]?.map((o) => (
                    <button
                      key={o}
                      disabled={busy}
                      onClick={() => save({ [key]: o })}
                    >
                      {o}
                    </button>
                  ))}
                  <Form key={key} saveLabel="Continue" onSave={save}>
                    <Field
                      name={key}
                      label="Your answer"
                      required
                      maxLength="140"
                      placeholder={
                        key === 'business'
                          ? 'E.g. Dental clinic in QC'
                          : 'Type here'
                      }
                    />
                  </Form>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => save({ [key]: 'Discuss on call' })}
                  >
                    Discuss on the call instead
                  </button>
                </>
              ) : (
                <>
                  <h2>Choose a time</h2>
                  {!status && (
                    <button className="link" onClick={() => change(true)}>
                      Review your answers
                    </button>
                  )}
                  {d ? (
                    <>
                      <div className="daterow">
                        {dates.map((v) => (
                          <button
                            key={v}
                            className={v === d ? 'choice' : ''}
                            onClick={() => {
                              choose(v)
                              pick(null)
                            }}
                          >
                            {fmt(v + 'T00:00+08:00', {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                            })}
                          </button>
                        ))}
                      </div>
                      <div className="times">
                        {s.slots
                          .filter((t) => dateKey(t) === d)
                          .map((t) => (
                            <button
                              key={t}
                              disabled={busy}
                              className={time === t ? 'choice' : ''}
                              onClick={() => pick(t)}
                            >
                              {clock(t)}
                            </button>
                          ))}
                      </div>
                      <label className="small">
                        <input
                          type="checkbox"
                          checked={consent}
                          onChange={(e) => permit(e.target.checked)}
                        />{' '}
                        Send me Messenger appointment updates when available,
                        including outside this chat window.
                      </label>
                      {status && (
                        <small>
                          {b.status === 'Confirmed'
                            ? 'Your confirmed slot stays reserved until the new host accepts.'
                            : 'Changing the requested time replaces the pending offer.'}
                        </small>
                      )}
                      <button
                        className="primary"
                        disabled={!time || busy}
                        onClick={async () => {
                          if (
                            await run('book', {
                              rev: s.rev,
                              duration: s.duration,
                              time,
                              replace: b?.id,
                              version: b?.version,
                              utilityConsent: consent,
                            })
                          )
                            goto('view')
                        }}
                      >
                        Reserve {time ? clock(time) : 'a time'}
                        <ArrowRight size={16} />
                      </button>
                    </>
                  ) : (
                    <Empty>
                      No openings this week. Message the Page with your
                      preferred time.
                    </Empty>
                  )}
                  {s.unavailable?.length > 0 && (
                    <details open={!d || undefined}>
                      <summary>Prefer a different time?</summary>
                      <p>
                        Request one unavailable time. The team can check for
                        openings. This does not reserve a slot or guarantee a
                        message.
                      </p>
                      <Form
                        saveLabel={
                          s.waitlist
                            ? 'Change preferred time'
                            : 'Join waiting list'
                        }
                        onSave={async (v) => {
                          if (
                            await run('waitlist', {
                              rev: s.rev,
                              time: Number(v.preferred),
                            })
                          )
                            goto('view')
                        }}
                      >
                        <Field label="Preferred time · Manila">
                          <select
                            name="preferred"
                            required
                            defaultValue={s.waitlist || ''}
                          >
                            <option value="">Choose a time</option>
                            {s.unavailable.map((t) => (
                              <option key={t} value={t}>
                                {date(t)} · {clock(t)}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </Form>
                    </details>
                  )}
                  <button className="link" onClick={() => goto('view')}>
                    Back
                  </button>
                </>
              )}
            </section>
          </>
        )}
        {!s && !error && <section>Opening your reservation…</section>}
      </div>
      {error && (
        <div className="error">
          {error} <button onClick={() => location.reload()}>Refresh</button>
        </div>
      )}
    </div>
  )
}
