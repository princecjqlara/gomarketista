import {
  active,
  cycleOf,
  inCycle,
  day,
  deliveryIssue,
  clientStatus,
  dateKey,
  at,
  termDays,
  short,
} from '../shared.js'
import { check, id } from './store.js'
import { current, audit } from './engine.js'

export function activateService(s, l, u, x, now) {
  const { needsStart, latest } = clientStatus(s, l, now)
  check(
    x.rev === l.rev && x.cycle === cycleOf(l),
    'Refresh the client before activating service.',
    409,
  )
  check(needsStart, 'A new verified sale is required to start service.', 409)
  const start = Math.max(at(dateKey(now)), latest?.end || 0)
  const end = start + termDays * day
  const term = { cycle: cycleOf(l), start, end, by: u.id, activatedAt: now }
  l.terms = [...(l.terms || []), term]
  l.history.unshift({
    at: now,
    by: u.name,
    text:
      'Sale ' +
      term.cycle +
      ' · Service ' +
      short(start) +
      ' through ' +
      short(end - day),
  })
  l.rev++
  audit(s, u.name, 'Activated 30-day service', l.id + ' · Sale ' + term.cycle)
}

export function startCycle(s, l, u, x, now) {
  const previous = current(s, l)
  const payments = s.payments.filter((r) => inCycle(r, l))
  check(x.rev === l.rev, 'Refresh the client before opening a new sale.', 409)
  check(
    !active(previous) && !payments.some((r) => r.state === 'Pending'),
    'Finish the current meeting and payment review first.',
    409,
  )
  check(l.mode !== 'Stopped', 'This contact opted out.', 403)
  check(
    l.lost ||
      previous?.status === 'Attended' ||
      payments.some((r) => ['Verified', 'Reversed'].includes(r.state)),
    'The current sale is still open.',
    409,
  )
  check(
    typeof x.reason === 'string' && x.reason.trim() && x.reason.length <= 250,
    'Describe the new inquiry.',
    400,
  )
  if (previous?.status === 'Reschedule') {
    previous.status = 'Closed'
    previous.version++
  }
  const cycle = cycleOf(l)
  const archive = {
    cycle,
    started: l.cycleAt || l.created,
    closed: now,
    by: u.name,
    lost: l.lost,
    paymentDue: l.paymentDue,
    answers: { ...l.answers },
    sources: { ...l.sources },
    scores: { ...l.scores },
    quizSteps: l.quizSteps,
  }
  l.pastCycles = [archive, ...(l.pastCycles || [])]
  l.history.unshift({
    by: u.name,
    at: now,
    text: 'New sale ' + (cycle + 1) + ' · ' + x.reason.trim(),
  })
  l.cycle = cycle + 1
  l.cycleAt = now
  l.cycleOffset = l.messages.length
  // Only stable business details carry forward. Permission, takeover and
  // Page-scoped identity are never reset by a sale transition.
  for (const key of Object.keys(l.answers))
    if (!['business', 'location', 'contactTime'].includes(key)) {
      delete l.answers[key]
      delete l.sources[key]
    }
  l.scores = {}
  l.lost = ''
  l.jobs = []
  for (const k of [
    'paymentDue',
    'viewed',
    'interaction',
    'resumed',
    'skip',
    'retry',
    'draft',
    'quizSteps',
    'waitlist',
  ])
    delete l[k]
  l.token = id()
  l.expires = now + 7 * day
  l.rev++
  audit(s, u.name, 'Started sale ' + l.cycle, l.id)
}

export function resolveDelivery(s, l, u, x, now) {
  const m = l.messages.find((m) => m.id === x.message)
  check(
    m && deliveryIssue(m, now) && m.delivery === x.expected,
    'This message has changed or was already reviewed.',
    409,
  )
  check(
    typeof x.note === 'string' && x.note.trim() && x.note.length <= 250,
    'Enter the review outcome.',
    400,
  )
  m.resolution = {
    by: u.name,
    user: u.id,
    at: now,
    note: x.note.trim(),
    delivery: m.delivery,
  }
  audit(s, u.name, 'Reviewed delivery', m.id)
}

export function requestReversal(s, r, u, reason, now) {
  check(
    u.role === 'Head' &&
      r.seller === u.id &&
      r.state === 'Verified' &&
      !r.reversalRequest,
    'Only the submitting Head can request this reversal.',
    403,
  )
  r.reversalRequest = { id: id(), user: u.id, by: u.name, at: now, reason }
  audit(s, u.name, 'Requested independent reversal review', r.id)
}
