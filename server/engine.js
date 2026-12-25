import {
  at,
  dateKey,
  short,
  clock,
  day,
  hour,
  minute,
  core,
  active,
  available,
  cycleOf,
  inCycle,
  originalSlot,
} from '../shared.js'
import { id, check } from './store.js'
import { utility } from './meta.js'
export const pageOf = (s, l) => s.pages.find((p) => p.id === l.page)
export const leadOf = (s, b) => s.leads.find((l) => l.id === b.lead)
export const current = (s, l) => s.bookings.find((b) => inCycle(b, l))
export const paymentHold = (s, l) =>
  s.payments.some(
    (r) => inCycle(r, l) && ['Pending', 'Verified'].includes(r.state),
  )
export function permitsPrompt(s, l, now, exclude) {
  const h = new Date(now + 8 * hour).getUTCHours()
  if (
    h < 9 ||
    h >= 20 ||
    now >= l.window ||
    now >= (l.cycleAt || l.created) + 7 * day ||
    l.mode !== 'Active' ||
    !pageOf(s, l)?.bot ||
    l.lost ||
    l.waitlist?.until > now ||
    paymentHold(s, l) ||
    active(current(s, l))
  )
    return false
  const sent = l.messages.filter(
    (m) =>
      m !== exclude &&
      (cycleOf(m) === cycleOf(l) || m.at > now - day) &&
      ['nudge', 'no-show'].includes(m.kind) &&
      ['Sent', 'Local', 'Queued', 'Sending', 'Unknown'].includes(m.delivery),
  )
  return (
    sent.length < 4 &&
    sent.filter((m) => m.at > now - day).length < 2 &&
    !sent.some((m) => m.at > now - 3 * hour)
  )
}
export function audit(s, actor, action, info = '') {
  s.audit.unshift({ at: Date.now(), actor, action, info })
  s.audit.length = Math.min(s.audit.length, 500)
}
export function message(
  l,
  by,
  text,
  card = false,
  delivery = 'Local',
  extra = {},
) {
  const m = {
    id: id(),
    at: Date.now(),
    cycle: cycleOf(l),
    by,
    text,
    card,
    delivery,
    ...extra,
  }
  l.messages.push(m)
  return m
}
export function outgoing(
  s,
  l,
  text,
  card = true,
  by = 'Assistant',
  kind = 'sales',
  b,
) {
  if (
    l.mode === 'Stopped' ||
    (kind !== 'manual' && by === 'Assistant' && l.mode !== 'Active')
  )
    return
  const template = l.window <= Date.now() && utility(pageOf(s, l), l, b, kind)
  const allowed = l.window > Date.now() || template
  const m = message(l, by, text, card, allowed ? 'Queued' : 'Window closed', {
    kind,
    booking: b?.id,
    version: b?.version,
    utility: !!template,
    ...(by === 'Assistant' ? { catalogVersion: pageOf(s, l).published } : {}),
    rev: l.rev,
  })
  if (card && l.expires <= Date.now()) {
    l.token = id()
    delete l.retry
    l.expires = Date.now() + 7 * day
  }
  return m
}
export function allowed(s, l, m, now) {
  const p = pageOf(s, l)
  if (
    !p ||
    cycleOf(m) !== cycleOf(l) ||
    l.mode === 'Stopped' ||
    (m.kind !== 'manual' &&
      m.by === 'Assistant' &&
      (l.mode !== 'Active' || !p.bot || m.catalogVersion !== p.published))
  )
    return false
  if (
    (now >= l.window && !m.utility) ||
    now - m.at >= 2 * minute ||
    m.at < (s.resume || 0)
  )
    return false
  if (m.kind === 'manual') {
    const author = s.users.find((u) => u.id === m.author)
    return (
      l.mode === 'Human' &&
      !!author &&
      !author.suspended &&
      (author.role === 'Head' ||
        (author.team === p.team &&
          author.pages.includes(l.page) &&
          (author.role !== 'Staff' || author.id === l.owner)))
    )
  }
  if (['nudge', 'no-show'].includes(m.kind) && !permitsPrompt(s, l, now, m))
    return false
  if (m.booking) {
    const b = current(s, l)
    return (
      b?.id === m.booking &&
      b.version === m.version &&
      (!['reminder', 'confirmation', 'reservation', 'reschedule'].includes(
        m.kind,
      ) ||
        b.start > now) &&
      (m.kind !== 'reservation' || now < b.deadline) &&
      (m.by !== 'Assistant' || m.rev === l.rev) &&
      (!m.utility || !!utility(p, l, b, m.kind))
    )
  }
  return (
    m.by !== 'Assistant' ||
    (m.rev === l.rev &&
      m.at >= l.last &&
      !l.lost &&
      !paymentHold(s, l) &&
      !active(current(s, l)))
  )
}
export function onBreak(breaks, start, until) {
  if (!breaks?.length) return false
  const d = dateKey(start)
  return breaks.some(
    (b) =>
      (!b.date || b.date === d) &&
      start < at(d, b.end) &&
      until > at(d, b.start),
  )
}
export function eligible(s, p, t, omit = '', held) {
  if (!Number.isFinite(t)) return []
  const d = dateKey(t),
    end = held?.end ?? t + p.duration * minute,
    until = held?.until ?? end + p.buffer * minute
  if (t < at(d, p.open) || end > at(d, p.close) || !Number.isFinite(t))
    return []
  return s.users.filter((u) => {
    if (
      !u.pages.includes(p.id) ||
      u.team !== p.team ||
      !available(u, d) ||
      t < at(d, u.start) ||
      end > at(d, u.end) ||
      onBreak(u.breaks, t, until)
    )
      return false
    const busy = s.bookings.filter(
      (b) =>
        (active(b) ||
          ['Protected', 'Attended', 'No-show'].includes(b.status)) &&
        b.id !== omit &&
        b.id !== held?.originalId &&
        b.host === u.id,
    )
    return (
      new Set(
        busy
          .filter((b) => dateKey(b.start) === d)
          .map((b) => b.originalId || b.id),
      ).size < u.cap && !busy.some((b) => t < b.until && until > b.start)
    )
  })
}
export function calendarTimes(p, now) {
  const list = []
  for (let offset = 1; offset <= 7; offset++) {
    const d = dateKey(now + offset * day)
    for (
      let t = at(d, p.open);
      t + p.duration * minute <= at(d, p.close);
      t += p.step * minute
    ) {
      if (t >= now + p.leadHours * hour) list.push(t)
    }
  }
  return list
}
export function slots(s, l, now = Date.now()) {
  const p = pageOf(s, l),
    prior = current(s, l)
  if (active(prior) && (prior.start <= now || originalSlot(s, prior))) return []
  const replace = active(prior) ? prior.id : ''
  return calendarTimes(p, now).filter(
    (t) =>
      !(
        prior?.start === t &&
        (prior.status === 'Reschedule' || active(prior))
      ) && eligible(s, p, t, replace).length,
  )
}
// Compute from the full calendar, then disclose only availability for Pages
// the viewer may see. A Page filter must never free a cross-Page booking.
export function tomorrowCoverage(s, pages, now = Date.now()) {
  const d = dateKey(now + day)
  const open = new Map()
  for (const p of pages) {
    const close = at(d, p.close)
    for (
      let t = at(d, p.open);
      t + p.duration * minute <= close;
      t += p.step * minute
    ) {
      if (t < now + p.leadHours * hour) continue
      for (const u of eligible(s, p, t)) {
        if (!open.has(u.id)) open.set(u.id, new Set())
        open.get(u.id).add(p.id)
      }
    }
  }
  return open
}
// Allow early or overnight requests, but start their host countdown in
// Page hours if there is still time for the full round before the meeting.
function offerBase(p, now, start) {
  const today = dateKey(now)
  const next =
    now < at(today, p.open)
      ? at(today, p.open)
      : now >= at(today, p.close)
        ? at(dateKey(now + day), p.open)
        : now
  return next + Math.max(30, p.offerMinutes) * minute <= start - hour
    ? next
    : now
}
function assign(s, p, b, now, omit = b.id, original = originalSlot(s, b)) {
  const hosts = eligible(s, p, b.start, omit, b)
  const i = s.users.findIndex((u) => u.id === p.rotation)
  const order = [...s.users.slice(i + 1), ...s.users.slice(0, i + 1)]
  const u = order.find((u) => hosts.includes(u) && !b.attempted.includes(u.id))
  if (!u || now >= b.cutoff) return false
  b.host = u.id
  b.attempted.push(u.id)
  p.rotation = u.id
  b.deadline = Math.min(
    offerBase(p, now, Math.min(b.start, original?.start ?? b.start)) +
      p.offerMinutes * minute,
    b.cutoff,
  )
  b.status = 'Pending'
  b.version++
  b.reminded = []
  const l = leadOf(s, b)
  l.owner = u.id
  audit(s, 'Calendar', 'Offered to ' + u.name, b.id)
  return true
}
export function reserve(s, l, t, now = Date.now(), utilityConsent = false) {
  const old = current(s, l)
  if (active(old) && old.start === t) return old
  check(
    slots(s, l, now).includes(t),
    'That time is no longer free. Pick another opening.',
    409,
  )
  const p = pageOf(s, l)
  const b = {
    id: id(),
    lead: l.id,
    cycle: cycleOf(l),
    page: l.page,
    start: t,
    end: t + p.duration * minute,
    until: t + (p.duration + p.buffer) * minute,
    version: 0,
    created: now,
    attempted: [],
    cutoff: Math.min(
      t - hour,
      offerBase(p, now, t) + Math.max(30, p.offerMinutes) * minute,
    ),
  }
  b.utilityConsent = utilityConsent
  if (old?.status === 'Confirmed') {
    b.originalId = old.id
    b.cutoff = Math.min(
      b.cutoff,
      old.start,
      offerBase(p, now, old.start) + Math.max(30, p.offerMinutes) * minute,
    )
  }
  check(
    assign(
      s,
      p,
      b,
      now,
      active(old) ? old.id : b.id,
      b.originalId ? old : undefined,
    ),
    'No host available. Choose another time.',
    409,
  )
  if (active(old) || old?.status === 'Reschedule') {
    old.status = b.originalId ? 'Protected' : 'Rescheduled'
    old.version++
  }
  s.bookings.unshift(b)
  delete l.waitlist
  l.expires = Math.max(t, b.originalId ? old.start : 0) + day
  l.jobs = []
  l.lost = ''
  l.rev++
  outgoing(
    s,
    l,
    'Reserved ang ' +
      short(t) +
      ' at ' +
      clock(t) +
      ' Manila time. Hinihintay pa ang confirmation ng host.' +
      (b.originalId ? ' Naka-hold pa rin ang dati ninyong oras.' : ''),
    true,
    'Calendar',
    'reservation',
    b,
  )
  return b
}
function covered(s, b) {
  const host = s.users.find((u) => u.id === b.host)
  return (
    host &&
    !host.suspended &&
    host.link &&
    host.pages.includes(b.page) &&
    host.team === pageOf(s, b)?.team
  )
}
function releaseOriginal(s, b, status) {
  const old = originalSlot(s, b)
  if (!old) return
  old.status = status
  old.version++
  audit(s, 'Calendar', status + ' original time', old.id)
}
export function restoreOriginal(s, b, now = Date.now()) {
  const old = originalSlot(s, b)
  if (!old || !covered(s, old)) return false
  const l = leadOf(s, b)
  b.status = 'Change withdrawn'
  b.version++
  old.status = 'Confirmed'
  old.version++
  // The current meeting is always the first record for this contact.
  s.bookings.splice(s.bookings.indexOf(old), 1)
  s.bookings.unshift(old)
  l.owner = old.host
  l.rev++
  l.expires = old.start + day
  audit(s, 'Calendar', 'Original meeting retained', old.id)
  if (now < old.start)
    outgoing(
      s,
      l,
      'Tuloy ang dating meeting sa ' +
        short(old.start) +
        ' at ' +
        clock(old.start) +
        ' Manila time. Hindi natuloy ang paglipat.',
      true,
      'Calendar',
      'confirmation',
      old,
    )
  return true
}
export function reoffer(s, b, now = Date.now()) {
  const l = leadOf(s, b),
    p = pageOf(s, l)
  l.rev++
  if (b.status === 'Confirmed')
    b.cutoff = Math.min(b.start, offerBase(p, now, b.start) + 30 * minute)
  if (b.start > now && assign(s, p, b, now)) return
  if (restoreOriginal(s, b, now)) return
  releaseOriginal(s, b, 'Coverage lost')
  b.version++
  b.status = 'Reschedule'
  l.owner = ''
  audit(s, 'Calendar', 'Needs rescheduling', b.id)
  if (b.start <= now) return
  const options = slots(s, l, now)
    .slice(0, 3)
    .map((t) => short(t) + ' ' + clock(t))
  outgoing(
    s,
    l,
    'Pasensya na, wala nang available na host sa oras na pinili ninyo. ' +
      (options.length
        ? 'Puwede bang pumili ng bagong oras? ' + options.join(' • ')
        : 'Anong ibang oras ang gusto ninyo? Iche-check ng team.'),
    true,
    'Calendar',
    'reschedule',
    b,
  )
}
export function decide(s, b, action, now = Date.now()) {
  check(b && active(b), 'Meeting already updated.', 409)
  if (['cancel', 'decline'].includes(action))
    check(
      now < b.start && now < (originalSlot(s, b)?.start ?? Infinity),
      'This meeting has already started. Record attendance instead.',
      409,
    )
  const l = leadOf(s, b)
  if (action === 'cancel') {
    releaseOriginal(s, b, 'Cancelled')
    b.status = 'Cancelled'
    b.version++
    outgoing(
      s,
      l,
      'Cancelled na ang meeting. Puwede kayong pumili ulit ng oras.',
      true,
      'Calendar',
      'cancel',
      b,
    )
  } else if (action === 'decline') reoffer(s, b, now)
  else if (action === 'accept') {
    check(
      b.status === 'Pending' &&
        now < b.deadline &&
        eligible(s, pageOf(s, l), b.start, b.id, b).some(
          (u) => u.id === b.host,
        ),
      'This offer is no longer available.',
      409,
    )
    releaseOriginal(s, b, 'Rescheduled')
    b.status = 'Confirmed'
    b.confirmedAt ??= now
    b.acceptedAt = now
    b.version++
    outgoing(
      s,
      l,
      'Confirmed! Kita tayo sa ' +
        short(b.start) +
        ', ' +
        clock(b.start) +
        ' Manila time kasama si ' +
        s.users.find((u) => u.id === b.host).name +
        '.',
      true,
      'Calendar',
      'confirmation',
      b,
    )
  } else {
    check(
      ['Attended', 'No-show'].includes(action) &&
        b.status === 'Confirmed' &&
        now >= b.start + (action === 'No-show' ? 10 * minute : 0),
      'Outcome unavailable until meeting time. Allow 10 minutes for a no-show.',
      400,
    )
    b.status = action
    b.version++
    b.outcomeAt = now
    if (action === 'No-show' && permitsPrompt(s, l, now))
      outgoing(
        s,
        l,
        'Hindi tayo nagkaabot. Gusto ninyong pumili ng bagong oras?',
        true,
        'Assistant',
        'no-show',
        b,
      )
    else if (action === 'No-show')
      audit(s, 'Calendar', 'No-show invitation suppressed', b.id)
  }
  audit(s, 'Calendar', b.status, b.id)
}
export function recheck(s, now = Date.now()) {
  for (const b of s.bookings
    .filter(active)
    .sort(
      (a, b) =>
        Number(!!b.confirmedAt) - Number(!!a.confirmedAt) || a.start - b.start,
    )) {
    const u = s.users.find((u) => u.id === b.host)
    const old = originalSlot(s, b)
    if (old && !covered(s, old)) {
      releaseOriginal(s, b, 'Coverage lost')
      b.version++
      const l = leadOf(s, b)
      l.rev++
      outgoing(
        s,
        l,
        'Hindi na available ang dating host. Hinihintay pa ang confirmation sa bagong oras.',
        true,
        'Calendar',
        'reservation',
        b,
      )
    }
    if (b.start <= now && b.status === 'Confirmed') continue
    if (
      !covered(s, b) ||
      (b.status === 'Pending' &&
        (b.deadline <= now ||
          !eligible(s, pageOf(s, b), b.start, b.id, b).includes(u)))
    )
      reoffer(s, b, now)
  }
}
const prompts = {
  business: 'Ano pong business ninyo?',
  goal: 'Ano ang goal ninyo sa ads?',
  ads: 'May ads na ba kayong tumatakbo?',
  budget: 'May target budget po ba kayo per day o month?',
}
export const missing = (l) => core.filter((k) => !l.answers[k])
export function plan(l) {
  l.jobs = [3, 20, 72, 144]
    .map((h) => ({
      due: l.last + h * hour,
      type: h === 3 ? 'unopened' : 'follow',
    }))
    .filter((j) => j.due < (l.cycleAt || l.created) + 7 * day)
}
export function interacted(l, now) {
  l.interaction = now
  l.jobs = l.jobs.filter(
    (j) => !['resume', 'unopened', 'landing'].includes(j.type),
  )
  if (!l.resumed) l.jobs.unshift({ type: 'resume', due: now + 30 * minute })
}
export function tick(s, now = Date.now()) {
  const gap = now - s.tick > 110000
  if (gap) {
    s.resume = now
    audit(s, 'Scheduler', 'Offline gap • past jobs skipped')
  }
  s.tick = now
  recheck(s, now)
  for (const b of s.bookings) {
    if (b.status !== 'Confirmed' || b.start <= now) continue
    const l = leadOf(s, b)
    for (const offset of pageOf(s, l).reminders) {
      const due = b.start - offset * minute
      if (now < due || b.reminded.includes(offset)) continue
      b.reminded.push(offset)
      if (
        gap ||
        now - due > 100000 ||
        due - (b.acceptedAt || b.confirmedAt) < 20 * minute ||
        !l
      )
        continue
      outgoing(
        s,
        l,
        'Reminder po sa meeting natin sa ' +
          short(b.start) +
          ' at ' +
          clock(b.start) +
          ' Manila time. Tuloy ba tayo?',
        true,
        'Calendar',
        'reminder',
        b,
      )
    }
  }
  for (const l of s.leads) {
    if (l.retry?.until <= now) delete l.retry
    if (l.waitlist?.until <= now) delete l.waitlist
    const due = l.jobs.filter((j) => j.due <= now)
    l.jobs = l.jobs.filter((j) => j.due > now)
    if (!due.length) continue
    const j = due.at(-1)
    if (gap || now - j.due > 100000 || !permitsPrompt(s, l, now)) {
      l.skip = 'Expired, unavailable or suppressed'
      continue
    }
    const ask = prompts[missing(l)[0]] || 'Anong oras ang convenient sa inyo?'
    if (['resume', 'landing'].includes(j.type)) l.resumed = true
    const intro =
      j.type === 'resume'
        ? 'Na-save namin ang progress ninyo. Tuloy natin? '
        : j.type === 'landing'
          ? 'Tuloy po ba natin ang booking? '
          : 'Hi po! '
    outgoing(
      s,
      l,
      intro +
        ask +
        ' ' +
        (slots(s, l, now).length
          ? 'Pili lang kayo ng oras sa link.'
          : 'Ipa-check natin ang availability.'),
      true,
      'Assistant',
      'nudge',
    )
  }
}
