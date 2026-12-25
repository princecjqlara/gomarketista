export const minute = 60000,
  hour = 60 * minute,
  day = 24 * hour
export const dateKey = (t = Date.now()) =>
  new Date(t + 8 * hour).toISOString().slice(0, 10)
export const at = (d, time = '00:00') =>
  Date.parse(d + 'T' + time + ':00+08:00')
export const fmt = (v, opts) =>
  new Date(v).toLocaleString('en-US', { timeZone: 'Asia/Manila', ...opts })
export const clock = (t) => fmt(t, { hour: 'numeric', minute: '2-digit' })
export const short = (t) => fmt(t, { month: 'short', day: 'numeric' })
export const money = (n) =>
  '₱' + Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 })
export const fields = {
  business: 'What business or service do you offer?',
  goal: 'What would you like Facebook Ads to achieve?',
  ads: 'Are you running Facebook ads now?',
  budget: 'What’s your ad budget per day or month?',
  location: 'Where are your target customers?',
  timeline: 'When would you like to start?',
  concern: 'What’s your biggest concern?',
  preference: 'Which package do you prefer?',
  contactTime: 'When would you prefer a reply?',
}
export const core = ['business', 'goal', 'ads', 'budget']
export const active = (b) => b && ['Pending', 'Confirmed'].includes(b.status)
export const cycleOf = (row) => row?.cycle ?? 1
export function permitsReview(u, r, state) {
  if (u.id === r.seller || u.role === 'Staff') return false
  if (r.state === 'Pending') return ['Verified', 'Rejected'].includes(state)
  if (r.state !== 'Verified') return false
  if (r.reversalRequest)
    return (
      u.role === 'Team Leader' &&
      r.reversalRequest.user === r.seller &&
      ['Reversed', 'Declined'].includes(state)
    )
  return u.role === 'Head' && state === 'Reversed'
}
export const inCycle = (row, lead) =>
  row.lead === lead.id && cycleOf(row) === cycleOf(lead)
export const originalSlot = (s, b) =>
  b?.originalId &&
  s.bookings.find(
    (old) =>
      old.id === b.originalId &&
      old.lead === b.lead &&
      old.status === 'Protected',
  )
export function firstConfirmations(bookings) {
  const byLead = new Map()
  for (const b of bookings) {
    if (!b.confirmedAt) continue
    if (!byLead.has(b.lead) || byLead.get(b.lead).created > b.confirmedAt)
      byLead.set(b.lead, { created: b.confirmedAt, page: b.page, lead: b.lead })
  }
  return [...byLead.values()]
}
export function meetingTasks(bookings, now = Date.now()) {
  const latest = new Map()
  for (const b of bookings) if (!latest.has(b.lead)) latest.set(b.lead, b)
  return [...latest.values()].filter(
    (b) =>
      ['Pending', 'Reschedule'].includes(b.status) ||
      (b.status === 'Confirmed' && b.end <= now),
  )
}
export function deliveryIssue(m, now = Date.now()) {
  if (!m || m.resolution || m.by === 'Customer') return ''
  if (
    m.delivery === 'Unknown' ||
    (m.delivery === 'Sending' && now - m.at >= 2 * minute)
  )
    return 'Delivery uncertain · check Messenger before replying'
  if (m.delivery === 'Not connected' || m.delivery?.startsWith('Failed'))
    return 'Message undelivered · check Page connection'
  if (m.delivery === 'Window closed' && m.booking)
    return 'Meeting update blocked · window closed'
  return ''
}
export function attentionReason(l, now = Date.now()) {
  if (l.mode === 'Stopped') return ''
  if (l.waitlist?.open && l.waitlist.until > now)
    return (
      'Preferred time open · ' +
      short(l.waitlist.time) +
      ' ' +
      clock(l.waitlist.time)
    )
  const m = l.messages.at(-1)
  if (!m) return ''
  const unresolved = l.messages.find((item) => deliveryIssue(item, now))
  if (unresolved) return deliveryIssue(unresolved, now)
  if (m.by === 'Customer') return 'Awaiting reply'
  if (m.delivery === 'Held by Jev' && l.mode === 'Human')
    return 'Review requested'
  return ''
}
export function available(u, d) {
  return (
    u.role !== 'Head' &&
    (u.role !== 'Team Leader' || u.optIn) &&
    u.days.includes(d) &&
    !!(u.link || u.hasLink) &&
    !u.suspended
  )
}
export function pathOf(s, lead, cycle) {
  const payment = s.payments
    .filter(
      (r) =>
        r.lead === lead &&
        r.state === 'Verified' &&
        (cycle === undefined || cycleOf(r) === cycle),
    )
    .sort((a, b) => a.paidAt - b.paidAt)[0]
  if (!payment) return ''
  const booked = s.bookings.some(
    (b) =>
      b.lead === lead &&
      cycleOf(b) === cycleOf(payment) &&
      b.confirmedAt <= payment.paidAt,
  )
  return booked ? 'Booked → paid' : 'Direct paid'
}
export function quizReport(leads, now = Date.now()) {
  const rows = core.map((key) => ({
    key,
    offered: 0,
    answered: 0,
    deferred: 0,
    stalled: 0,
  }))
  for (const l of leads) {
    for (const sale of [l, ...(l.pastCycles || [])]) {
      for (const row of rows) {
        const returned = sale.quizSteps?.[row.key]
        if (returned == null) continue
        row.offered++
        const answer = sale.answers[row.key]
        if (answer === 'Discuss on call') row.deferred++
        else if (answer) row.answered++
        else if ((sale.closed ?? now) - returned >= 30 * minute) row.stalled++
      }
    }
  }
  return rows
}
// Every lead belongs to one Page and source. Count the first verified payment
// once for conversion, and include all verified payments in revenue.
export function adReport(s, dates) {
  const leads = s.leads.filter((l) => dates.includes(dateKey(l.created)))
  const rows = new Map()
  const row = (p, a) => {
    const key = JSON.stringify([p, a])
    if (!rows.has(key))
      rows.set(key, {
        p,
        a,
        spend: null,
        days: new Set(),
        n: 0,
        b: 0,
        att: 0,
        direct: 0,
        after: 0,
        afterAttendance: 0,
        total: 0,
      })
    return rows.get(key)
  }
  for (const x of s.spend) {
    if (!dates.includes(x.date)) continue
    const r = row(x.page, x.ad)
    r.days.add(x.date)
    r.spend = (r.spend || 0) + x.amount
  }
  const byLead = (items) => {
    const groups = new Map()
    for (const item of items) {
      if (!groups.has(item.lead)) groups.set(item.lead, [])
      groups.get(item.lead).push(item)
    }
    return groups
  }
  const meetings = byLead(s.bookings)
  const verified = byLead(s.payments.filter((x) => x.state === 'Verified'))
  const progress = { opened: 0, started: 0, ready: 0, reserved: 0 }
  const lost = new Map()
  for (const l of leads) {
    const r = row(l.page, l.ad),
      bs = meetings.get(l.id) || [],
      paid = verified.get(l.id) || []
    r.n++
    if (bs.some((b) => b.confirmedAt)) r.b++
    if (bs.some((b) => b.status === 'Attended')) r.att++
    if (bs.length) progress.reserved++
    if (paid.length) {
      const firstSale = paid.reduce((a, b) => (a.paidAt <= b.paidAt ? a : b))
      const first = firstSale.paidAt
      const saleBookings = bs.filter((b) => cycleOf(b) === cycleOf(firstSale))
      if (saleBookings.some((b) => b.confirmedAt <= first)) {
        r.after++
        if (
          saleBookings.some(
            (b) => b.status === 'Attended' && b.outcomeAt <= first,
          )
        )
          r.afterAttendance++
      } else r.direct++
      r.total += paid.reduce((sum, x) => sum + x.amount, 0)
    } else if (l.lost?.trim() && !bs.some(active)) {
      const reason = l.lost.trim().toLowerCase()
      lost.set(reason, (lost.get(reason) || 0) + 1)
    } else if (!bs.length) {
      if (l.interaction)
        progress[core.every((k) => l.answers[k]) ? 'ready' : 'started']++
      else if (l.viewed) progress.opened++
    }
  }
  const entries = [...rows.values()]
  for (const r of entries) {
    const cost = (count) =>
      r.days.size === dates.length && count ? r.spend / count : null
    r.perLead = cost(r.n)
    r.perBooking = cost(r.b)
    r.perBuyer = cost(r.direct + r.after)
    r.roas = r.days.size === dates.length && r.spend ? r.total / r.spend : null
  }
  return {
    leads,
    entries,
    progress,
    lost: [...lost].sort((a, b) => b[1] - a[1]),
  }
}
export const salesStages = [
  'New',
  'Engaged',
  'Booking',
  'Reserved',
  'Confirmed',
  'Attended',
]
export const clientStages = [
  'Paid',
  'Active client',
  'Recurring client',
  'Renewal due',
]
export const termDays = 30
// Use the visible snapshot only. A payment is attributed to the recorded seller,
// even if the contact is later reassigned to another staff member.
export function teamReport(s, now = Date.now()) {
  const start = at(dateKey(now)) - 29 * day
  const inRange = (time) => time >= start && time <= now
  const rows = new Map(
    s.users.map((u) => [
      u.id,
      {
        user: u,
        attended: 0,
        buyers: new Set(),
        sales: new Set(),
        revenue: 0,
      },
    ]),
  )
  for (const b of s.bookings) {
    const row = rows.get(b.host)
    if (row && b.status === 'Attended' && inRange(b.start)) row.attended++
  }
  for (const r of s.payments) {
    const row = rows.get(r.seller)
    if (!row || r.state !== 'Verified' || !inRange(r.paidAt)) continue
    row.buyers.add(r.lead)
    row.sales.add(r.lead + ':' + cycleOf(r))
    row.revenue += r.amount
  }
  return Array.from(rows.values(), (row) => ({
    ...row,
    buyers: row.buyers.size,
    sales: row.sales.size,
  }))
}

// A sale can have several installments. Only separate paid cycles count as repeat business.
export function clientStatus(s, l, now = Date.now()) {
  const paid = new Set(
    s.payments
      .filter((r) => r.lead === l.id && r.state === 'Verified')
      .map(cycleOf),
  )
  const terms = (l.terms || []).filter((t) => paid.has(t.cycle))
  const latest = terms.at(-1)
  const today = at(dateKey(now))
  const current = terms.find((t) => t.start <= today && today < t.end)
  const daysLeft = latest ? Math.max(0, (latest.end - today) / day) : 0
  const needsStart = paid.has(cycleOf(l)) && latest?.cycle !== cycleOf(l)
  const recurring = paid.size > 1
  const due = !!latest && daysLeft === 0 && !l.lost
  const stage = needsStart
    ? 'Paid'
    : current
      ? recurring
        ? 'Recurring client'
        : 'Active client'
      : due
        ? 'Renewal due'
        : latest?.start > today
          ? 'Paid'
          : ''
  return {
    stage,
    needsStart,
    current,
    latest,
    daysLeft,
    recurring,
    paidCycles: paid.size,
    dueSoon: !!latest && daysLeft <= 7 && !l.lost,
  }
}
export function stageOf(
  s,
  l,
  now = Date.now(),
  status = clientStatus(s, l, now),
) {
  const { stage } = status
  if (stage) return stage
  const b = s.bookings.find((x) => inCycle(x, l))
  if (active(b)) return b.status === 'Pending' ? 'Reserved' : 'Confirmed'
  if (l.lost) return 'Lost'
  if (b?.status === 'Attended') return 'Attended'
  if (l.interaction || b) return 'Booking'
  if (
    l.messages.length - (l.cycleOffset || 0) > 2 ||
    Object.keys(l.answers).length
  )
    return 'Engaged'
  return 'New'
}
export function interest(l) {
  if (l.answers.preference) return l.answers.preference
  const [top, next] = Object.entries(l.scores || {}).sort((a, b) => b[1] - a[1])
  return top && top[1] !== next?.[1] ? top[0] : 'Undecided'
}
