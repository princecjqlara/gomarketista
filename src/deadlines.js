import { at, clientStatus, dateKey, day, inCycle, stageOf } from '../shared.js'

export const deadlineTypes = ['Payment', 'Renewal', 'Offer']
export const windows = ['Overdue', 'Today', '1–3 days', '4–7 days', 'Later']

function group(items) {
  const groups = new Map()
  for (const item of items) {
    if (!groups.has(item.lead)) groups.set(item.lead, [])
    groups.get(item.lead).push(item)
  }
  return groups
}

// Count calendar dates in Manila. Only booking offers expire at a precise time.
function deadline(type, time, today, now) {
  const days = (at(dateKey(time)) - today) / day
  const late = type === 'Offer' ? time <= now : days < 0
  const bucket = late ? 0 : days === 0 ? 1 : days <= 3 ? 2 : days <= 7 ? 3 : 4
  return { type, time, days, bucket }
}

// The workspace snapshot already enforces Page visibility and contact ownership.
export function pipelineRows(s, now = Date.now()) {
  const bookings = group(s.bookings)
  const payments = group(s.payments)
  const today = at(dateKey(now))
  return s.leads.map((l) => {
    const records = {
      bookings: bookings.get(l.id) || [],
      payments: payments.get(l.id) || [],
    }
    const status = clientStatus(records, l, now)
    const stage = stageOf(records, l, now, status)
    const receipts = records.payments.filter((r) => inCycle(r, l))
    const paid = receipts.some((r) => r.state === 'Verified')
    const review = receipts.some((r) => r.state === 'Pending')
    const unpaid =
      !paid && !review && !l.lost && !!(l.paymentDue || receipts.length)
    const offer = records.bookings.find(
      (b) => inCycle(b, l) && b.status === 'Pending',
    )
    const deadlines = []
    if (unpaid && l.paymentDue)
      deadlines.push(deadline('Payment', at(l.paymentDue), today, now))
    if (status.latest && !status.needsStart && !l.lost)
      deadlines.push(deadline('Renewal', status.latest.end, today, now))
    if (offer && Number.isFinite(offer.deadline))
      deadlines.push(deadline('Offer', offer.deadline, today, now))
    deadlines.sort((a, b) => a.bucket - b.bucket || a.time - b.time)
    return { l, status, stage, deadlines, review, unpaid, paid }
  })
}
