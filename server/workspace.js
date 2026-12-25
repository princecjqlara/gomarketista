import { check, demo, id, bookingToken, retryDigest } from './store.js'
import { facebookReady } from './facebook.js'
import {
  receiptSettings,
  prepareImage,
  sealReceipt,
  readReceipt,
  scheduleRemoval,
} from './receipts.js'
import { contact, person, pageDefaults } from './seed.js'
import {
  pageOf,
  audit,
  current,
  calendarTimes,
  eligible,
  slots,
  decide,
  reserve,
  interacted,
  recheck,
  reoffer,
  restoreOriginal,
  outgoing,
  tomorrowCoverage,
  onBreak,
  paymentHold,
} from './engine.js'
import { inbound } from './assistant.js'
import {
  fields,
  core,
  dateKey,
  at,
  hour,
  day,
  minute,
  active,
  originalSlot,
  cycleOf,
  inCycle,
  permitsReview,
} from '../shared.js'
import {
  startCycle,
  resolveDelivery,
  requestReversal,
  activateService,
} from './lifecycle.js'
const env = process.env
function str(x, max = 100) {
  check(
    typeof x === 'string' && x.trim().length && x.length <= max,
    'Check the text fields.',
    400,
  )
  return x.trim()
}
function num(x, min, max) {
  check(
    (typeof x === 'number' || (typeof x === 'string' && x.trim() !== '')) &&
      Number.isFinite(+x) &&
      +x >= min &&
      +x <= max,
    'Number outside the allowed range.',
    400,
  )
  return +x
}
function pesos(x, min = 0) {
  const value = num(x, min, 1e9)
  check(
    Math.abs(Math.round(value * 100) - value * 100) < 0.0001,
    'Amounts can have at most two decimal places.',
    400,
  )
  return value
}
function hours(start, end) {
  const valid = (t) =>
    typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
  check(
    valid(start) && valid(end) && start < end,
    'Choose a valid start and end time.',
    400,
  )
}
const validDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(at(value)) &&
  dateKey(at(value)) === value

function whole(x, min, max) {
  const n = num(x, min, max)
  check(Number.isInteger(n), 'Use whole numbers for counts and times.', 400)
  return n
}
export const access = (u, page) => u.role === 'Head' || u.pages.includes(page)
const granted = (u, p) =>
  !!p && (u.role === 'Head' || (access(u, p.id) && u.team === p.team))
const canAssign = (s, u, v) =>
  u.role === 'Team Leader' &&
  v?.role === 'Staff' &&
  v.team === u.team &&
  s.pages.some((p) => granted(u, p))
const managedPages = (s, u, v) =>
  v.pages.filter((key) =>
    granted(
      u,
      s.pages.find((p) => p.id === key),
    ),
  )
const manages = (s, u, v) =>
  u.role === 'Team Leader' &&
  v.role === 'Staff' &&
  v.team === u.team &&
  v.pages.length > 0 &&
  v.pages.every((pid) =>
    granted(
      u,
      s.pages.find((p) => p.id === pid),
    ),
  )
export const canSee = (u, l, s) =>
  !!l && granted(u, pageOf(s, l)) && (u.role !== 'Staff' || l.owner === u.id)
export function dashboardScope(s, u, selected = '') {
  if (u.role === 'Head' && !selected) return null
  const pages = s.pages
    .filter((p) => (!selected || p.id === selected) && granted(u, p))
    .map((p) => p.id)
  return { pages, owner: u.role === 'Staff' ? u.id : null }
}
export function snapshot(s, u, selected = '') {
  const head = u.role === 'Head'
  const now = Date.now()
  // Waitlisted contacts share the same schedule. Check only requested
  // times and reuse the result when more than one contact is waiting.
  const grids = new Map(),
    free = new Map()
  const openForRequest = (l) => {
    const p = pageOf(s, l),
      time = l.waitlist.time
    if (!grids.has(p.id)) grids.set(p.id, new Set(calendarTimes(p, now)))
    const key = p.id + ':' + time
    if (!free.has(key))
      free.set(
        key,
        grids.get(p.id).has(time) && eligible(s, p, time).length > 0,
      )
    return free.get(key)
  }
  const leads = s.leads
    .filter((l) => (!selected || selected === l.page) && canSee(u, l, s))
    .sort((a, b) => b.last - a.last)
    .map(({ psid, retry, ...l }) => ({
      ...l,
      channel: psid ? 'Facebook Messenger' : demo ? 'Demo' : 'Manual',
      token: bookingToken(l),
      waitlist:
        l.waitlist?.until > now
          ? { ...l.waitlist, open: openForRequest(l) }
          : undefined,
    }))
  const ids = new Set(leads.map((l) => l.id))
  const pages = s.pages
    .filter((p) => granted(u, p))
    .map(({ embeddings, budget, knowledge, lastMessengerAt, ...p }) => ({
      ...p,
      ...(head ? { budget, knowledge, lastMessengerAt } : {}),
      connected: !demo && !!(p.facebookConnected || env['PAGE_TOKEN_' + p.id]),
      indexed: embeddings?.length || 0,
    }))
  const openings = tomorrowCoverage(s, pages)
  const users = s.users
    .filter(
      (v) =>
        head ||
        u.id === v.id ||
        (u.role === 'Team Leader' &&
          v.team === u.team &&
          v.pages.some((pid) => pages.some((p) => p.id === pid))),
    )
    .map((v) => {
      if (head || v.id === u.id) return v
      const { email, link, breaks, suspended, ...member } = v
      const visible = managedPages(s, u, v)
      return {
        ...member,
        pages: visible,
        partialScope: visible.length !== v.pages.length,
        suspended: suspended ? 'Suspended' : '',
        hasLink: !!link,
        ...(manages(s, u, v) ? { link, breaks } : {}),
      }
    })
  const data = {
    me: u,
    facebookReady: head && facebookReady(),
    // Only names and in-scope grants are needed to assign previously unlisted staff.
    assignable: s.users
      .filter((v) => canAssign(s, u, v))
      .map((v) => ({
        id: v.id,
        name: v.name,
        pages: managedPages(s, u, v),
      })),
    pages,
    leads,
    users: users.map((v) => ({
      ...v,
      openPages: [...(openings.get(v.id) || [])],
    })),
    bookings: s.bookings.filter((b) => ids.has(b.lead)),
    // A change can temporarily transfer ownership to another host. Show the
    // original host only the time held on their calendar, never the contact.
    holds: s.bookings
      .filter(
        (b) =>
          b.status === 'Protected' &&
          (!selected || selected === b.page) &&
          b.host === u.id &&
          !ids.has(b.lead) &&
          granted(u, pageOf(s, b)),
      )
      .map(({ start, end, page }) => ({ start, end, page })),
    payments: s.payments
      .filter((b) => ids.has(b.lead))
      .map(({ digest, ...r }) => r),
    receipts: receiptSettings(),
    demo,
    shards: s.shards,
    shardCounts: head ? s.routing?.counts : undefined,
    spend: head
      ? s.spend.filter((row) => !selected || selected === row.page)
      : [],
    audit: head ? s.audit.slice(0, 40) : [],
    ai: !!env.OPENROUTER_API_KEY,
    aiSpend: head ? s.aiSpend : {},
    health: head ? s.health : {},
    tick: s.tick,
    schedulerLate: now - s.tick > 110000,
  }
  if (demo)
    data.profiles = s.users.map(({ id, name, role, suspended }) => ({
      id,
      name,
      role,
      suspended,
    }))
  return data
}
export function publicBooking(s, x, onReoffer) {
  const now = Date.now()
  check(
    [
      'view',
      'start',
      'save',
      'book',
      'cancel',
      'rsvp',
      'withdraw',
      'waitlist',
      'leave',
    ].includes(x.action),
    'Invalid booking action.',
    400,
  )
  const digest = retryDigest(x)
  const recover = digest && ['book', 'view'].includes(x.action)
  const l = s.leads.find(
    (l) =>
      l.expires > now &&
      (bookingToken(l) === x.token ||
        (recover && l.retry?.digest === digest && l.retry.until > now)),
  )
  check(l, 'This link has expired. Request a new one in Messenger.', 404)
  const p = pageOf(s, l)
  let b = current(s, l)
  const recovered = bookingToken(l) !== x.token
  if (x.action === 'view' && b?.status === 'Pending' && b.deadline <= now) {
    reoffer(s, b, now)
    b = current(s, l)
    onReoffer?.(l.id)
  }
  if (recovered && x.action === 'book')
    check(
      (l.retry.time ?? b?.start) === x.time,
      'This request has already been used.',
      409,
    )
  if (x.action === 'view' && x.visible === true && !l.viewed) {
    l.viewed = now
    if (!b && !l.interaction && !l.resumed && l.jobs.length) {
      // Replace the generic first nudge without counting a view as a quiz answer.
      l.jobs = l.jobs.filter((j) => j.type !== 'unopened')
      l.jobs.unshift({ type: 'landing', due: now + 30 * minute })
    }
  }
  if (['start', 'save'].includes(x.action) && !active(b)) {
    if (!(l.waitlist?.until > now)) interacted(l, now)
    if (x.action === 'save') {
      check(
        x.rev === l.rev,
        'Your details changed. Please reopen the link to refresh.',
        409,
      )
      for (const k of core) {
        const v = x.answers?.[k]
        if (typeof v === 'string' && v.trim() && l.answers[k] !== v.trim()) {
          l.answers[k] = str(v, 140)
          l.sources[k] = { from: 'Quiz', at: now }
        }
      }
      l.rev++
    }
    // Record the next question returned by the adaptive quiz, once per
    // sale. A response from the API cannot prove the customer read it.
    const key = core.find((k) => !l.answers[k])
    if (key) {
      l.quizSteps ??= {}
      l.quizSteps[key] ??= now
    }
  }
  const canWait = () =>
    !active(b) &&
    !l.lost &&
    !paymentHold(s, l) &&
    l.mode !== 'Stopped' &&
    core.every((k) => l.answers[k])
  if (x.action === 'waitlist' || x.action === 'leave') {
    check(x.rev === l.rev, 'Your details changed. Please refresh.', 409)
    if (x.action === 'leave') {
      delete l.waitlist
    } else {
      check(
        Number.isSafeInteger(x.time) && x.time > now && x.time < now + 8 * day,
        'Invalid preferred time.',
        400,
      )
      const until = Math.min(
        at(dateKey(x.time)),
        x.time - p.leadHours * hour,
        l.expires,
      )
      check(
        canWait() &&
          x.time !== b?.start &&
          calendarTimes(p, now).includes(x.time) &&
          until > now,
        'Choose a valid preferred time after completing the quiz.',
        400,
      )
      check(
        !slots(s, l, now).includes(x.time),
        'This time is open. Refresh to reserve it.',
        409,
      )
      l.waitlist = { time: x.time, created: now, until }
      l.jobs = []
    }
    l.rev++
    audit(
      s,
      'Booking',
      x.action === 'leave' ? 'Left waiting list' : 'Requested preferred time',
      l.id,
    )
  }
  if (x.action === 'book' && !recovered) {
    check(
      core.every((k) => l.answers[k]),
      'Please finish the short quiz.',
      400,
    )
    if (!active(b) || b.start !== x.time) {
      check(
        x.rev === l.rev && x.replace === b?.id && x.version === b?.version,
        'Your booking changed. Refresh first.',
        409,
      )
      check(digest, 'Refresh your booking page and try again.', 400)
      check(
        x.duration === undefined || x.duration === p.duration,
        'The meeting length changed. Refresh to check your time.',
        409,
      )
      b = reserve(s, l, x.time, now, x.utilityConsent === true)
      l.token = id()
      l.retry = { digest, time: x.time, until: now + 10 * minute }
    }
  }
  if (['cancel', 'rsvp', 'withdraw'].includes(x.action)) {
    check(
      active(b) &&
        b.start > now &&
        x.booking === b.id &&
        x.version === b.version,
      'Meeting already changed.',
      409,
    )
    if (x.action === 'withdraw') {
      check(
        restoreOriginal(s, b, now),
        'Original slot unavailable. Please refresh.',
        409,
      )
      b = current(s, l)
    } else if (x.action === 'cancel') decide(s, b, 'cancel')
    else {
      check(b.status === 'Confirmed')
      b.rsvp = true
    }
  }
  const u = s.users.find((v) => v.id === b?.host)
  const openings = slots(s, l, now)
  const openSet = new Set(openings)
  return {
    name: p.name,
    ...(recovered || x.action === 'book'
      ? { manageToken: bookingToken(l), recovered }
      : {}),
    duration: p.duration,
    answers: Object.fromEntries(
      core.filter((k) => l.answers[k]).map((k) => [k, l.answers[k]]),
    ),
    rev: l.rev,
    slots: openings,
    waitlist: l.waitlist?.until > now ? l.waitlist.time : undefined,
    unavailable: canWait()
      ? calendarTimes(p, now).filter(
          (t) =>
            t !== b?.start && !openSet.has(t) && t > now + p.leadHours * hour,
        )
      : [],
    demo,
    booking: b && {
      id: b.id,
      duration: (b.end - b.start) / minute,
      start: b.start,
      originalStart: originalSlot(s, b)?.start,
      started: now >= b.start,
      ended: now >= b.end,
      status: b.status,
      rsvp: b.rsvp,
      version: b.version,
      ...(b.status === 'Confirmed' &&
      now < b.end &&
      u &&
      !u.suspended &&
      granted(u, p)
        ? { host: u.name, link: u.link }
        : {}),
    },
  }
}
export async function action(s, db, u, x, embedding, prepared, newId) {
  const a = x.action,
    head = u.role === 'Head'
  const l = s.leads.find((v) => v.id === x.lead)
  const p = s.pages.find((v) => v.id === x.page)
  const b = s.bookings.find((v) => v.id === x.booking)
  const now = Date.now()
  const user = s.users.find((v) => v.id === x.user)
  const requireLead = () => check(l && canSee(u, l, s))
  if (a === 'new') {
    check(granted(u, p))
    const lead = contact(newId ?? id(), p.id, str(x.name), now, id)
    lead.owner = u.role === 'Staff' ? u.id : x.owner || ''
    if (lead.owner)
      check(
        s.users.some(
          (t) =>
            t.id === lead.owner &&
            access(t, p.id) &&
            t.team === p.team &&
            !t.suspended,
        ),
      )
    check(x.ad == null || typeof x.ad === 'string', 'Check the ad source.', 400)
    lead.ad = x.ad?.trim().slice(0, 100) || ''
    lead.window = now
    s.leads.push(lead)
    return {
      id: lead.id,
      ctx: demo && x.text ? inbound(s, lead, x.text) : null,
    }
  } else if (a === 'closeWaitlist') {
    requireLead()
    check(
      l.waitlist && x.rev === l.rev,
      'The waiting list entry has changed.',
      409,
    )
    delete l.waitlist
    l.rev++
  } else if (a === 'activateService') {
    requireLead()
    activateService(s, l, u, x, now)
    return {}
  } else if (a === 'cycle' || a === 'resolveDelivery') {
    requireLead()
    if (a === 'cycle') startCycle(s, l, u, x, now)
    else resolveDelivery(s, l, u, x, now)
    return {}
  } else if (a === 'incoming') {
    requireLead()
    check(demo)
    return { ctx: inbound(s, l, x.text) }
  } else if (a === 'reply') {
    requireLead()
    check(
      l.mode !== 'Stopped' && l.window > now,
      'Messaging window closed or customer opted out.',
      400,
    )
    l.mode = 'Human'
    l.rev++
    l.jobs = []
    const manual = outgoing(s, l, str(x.text, 600), !!x.card, u.name, 'manual')
    manual.author = u.id
  } else if (a === 'profile') {
    requireLead()
    check(
      x.rev === l.rev,
      'This record has changed. Reopen the profile for the latest details.',
      409,
    )
    if (x.paymentDue !== undefined && x.paymentDue !== (l.paymentDue || '')) {
      const due = x.paymentDue
      check(due === '' || validDate(due), 'Enter a valid payment date.', 400)
      check(
        !paymentHold(s, l),
        'This sale already has a verified or pending payment.',
        409,
      )
      if (due) l.paymentDue = due
      else delete l.paymentDue
      l.history.unshift({
        at: now,
        by: u.name,
        text:
          'Sale ' +
          cycleOf(l) +
          (due ? ' · Payment due ' + due : ' · Payment deadline cleared'),
      })
    }
    if (x.owner !== undefined && u.role !== 'Staff') {
      check(
        !active(current(s, l)),
        'The active meeting controls assignment.',
        409,
      )
      check(
        !x.owner ||
          s.users.some(
            (t) =>
              t.id === x.owner &&
              !t.suspended &&
              access(t, l.page) &&
              t.team === pageOf(s, l).team,
          ),
      )
      l.owner = x.owner
    }
    for (const [k, v] of Object.entries(x.answers || {}))
      if (
        Object.hasOwn(fields, k) &&
        typeof v === 'string' &&
        (l.answers[k] || '') !== v.trim()
      ) {
        if (v.trim()) l.answers[k] = str(v, 140)
        else delete l.answers[k]
        l.sources[k] = { at: now, from: u.name }
      }
    if (x.lost !== undefined) {
      const reason = String(x.lost).trim().slice(0, 180)
      check(
        !reason || (!active(current(s, l)) && !paymentHold(s, l)),
        'Resolve the appointment and payment before marking this lead lost.',
        409,
      )
      l.lost = reason
      if (l.lost) delete l.waitlist
      if (l.lost) l.jobs = []
    }
    if (x.note)
      l.history.unshift({ at: now, by: u.name, text: str(x.note, 800) })
    l.rev++
  } else if (a === 'eligibility') {
    requireLead()
    check(
      head && l.adOrigin && l.created + 7 * day > now && l.mode !== 'Stopped',
    )
    const until = num(x.until, now, l.created + 7 * day)
    const evidence = str(x.evidence, 160)
    l.verifiedWindow = { until, evidence, at: now, by: u.id }
    l.window = Math.max(l.last + day, until)
    audit(s, u.name, 'Ad eligibility confirmed', l.id)
  } else if (a === 'mode') {
    requireLead()
    check(
      ['Active', 'Human', 'Stopped'].includes(x.mode) && l.mode !== 'Stopped',
    )
    l.mode = x.mode
    if (l.mode === 'Stopped') delete l.waitlist
    l.jobs = []
    l.rev++
  } else if (a === 'renew') {
    requireLead()
    l.token = id()
    delete l.retry
    const meeting = current(s, l)
    l.expires = Math.max(
      now + 7 * day,
      (meeting?.start || 0) + day,
      (originalSlot(s, meeting)?.start || 0) + day,
    )
  } else if (a === 'meeting') {
    check(
      b &&
        b.version === x.version &&
        canSee(
          u,
          s.leads.find((z) => z.id === b.lead),
          s,
        ),
      'Offer has changed or is unavailable.',
      409,
    )
    check(b.host === u.id || u.role !== 'Staff')
    decide(s, b, x.decision)
  } else if (a === 'schedule') {
    check(user && (user.id === u.id || head || manages(s, u, user)))
    hours(x.start, x.end)
    const link =
      typeof x.link === 'string' && URL.canParse(x.link)
        ? new URL(x.link)
        : null
    check(
      x.link === '' ||
        (link?.protocol === 'https:' &&
          !link.username &&
          !link.password &&
          x.link.length < 500),
      'Use a valid HTTPS meeting URL.',
      400,
    )
    check(Array.isArray(x.days), 'Select valid work dates.', 400)
    const dates = new Set(
      Array.from({ length: 8 }, (_, i) => dateKey(now + i * day)),
    )
    const blocks =
      x.breaks ??
      (user.breaks || []).filter((b) => !b.date || dates.has(b.date))
    check(
      Array.isArray(blocks) && blocks.length <= 24,
      'Use up to 24 breaks.',
      400,
    )
    const breaks = blocks.map((block) => {
      check(
        block && (block.date === '' || dates.has(block.date)),
        'Choose a date in the current schedule.',
        400,
      )
      hours(block.start, block.end)
      return { date: block.date, start: block.start, end: block.end }
    })
    check(
      !s.bookings.some(
        (b) =>
          b.host === user.id &&
          b.until > now &&
          ['Protected', 'Confirmed'].includes(b.status) &&
          onBreak(breaks, b.start, b.until),
      ),
      'This break overlaps a confirmed meeting or its buffer. Change the break or resolve the meeting first.',
      409,
    )
    const days = [...new Set(x.days.filter((d) => dates.has(d)))]
    Object.assign(user, {
      days,
      breaks,
      start: x.start,
      end: x.end,
      link: x.link,
      optIn: !!x.optIn,
    })
    if (head) {
      user.cap = whole(x.cap, 1, 100)
      user.quota = whole(x.quota, 1, 100)
    }
    recheck(s)
  } else if (a === 'assignPages') {
    check(canAssign(s, u, user))
    const allowed = (key) =>
      granted(
        u,
        s.pages.find((p) => p.id === key),
      )
    check(Array.isArray(x.pages) && x.pages.every(allowed))
    const before = managedPages(s, u, user)
    check(
      Array.isArray(x.expected) &&
        x.expected.length === before.length &&
        before.every((key) => x.expected.includes(key)),
      'Page access changed. Reopen the assignment.',
      409,
    )
    const pages = [...new Set(x.pages)]
    user.pages = [...user.pages.filter((key) => !allowed(key)), ...pages]
    audit(
      s,
      u.name,
      'Assigned Pages',
      user.name + ' · ' + (pages.join(', ') || 'None in scope'),
    )
    recheck(s)
    return {}
  } else if (a === 'member') {
    check(
      head &&
        (!x.user || user) &&
        user?.role !== 'Head' &&
        ['Team Leader', 'Staff'].includes(x.role),
    )
    if (user && x.expectedPages !== undefined)
      check(
        Array.isArray(x.expectedPages) &&
          x.expectedPages.length === user.pages.length &&
          user.pages.every((key) => x.expectedPages.includes(key)),
        'Page access changed. Reopen the member before saving.',
        409,
      )
    const email = str(x.email).toLowerCase()
    check(
      /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) &&
        !s.users.some((v) => v.id !== x.user && v.email === email),
      'Enter a unique email.',
      400,
    )
    const team = str(x.team)
    check(
      Array.isArray(x.pages) &&
        x.pages.every((key) =>
          s.pages.some((p) => p.id === key && p.team === team),
        ),
      'Choose only Pages that belong to this team.',
      400,
    )
    const v = user || person(id(), str(x.name), x.role, email)
    if (v.role !== x.role && x.role === 'Team Leader') v.optIn = false
    if (!user) s.users.push(v)
    Object.assign(v, {
      email,
      name: str(x.name),
      role: x.role,
      pages: [...new Set(x.pages)],
      team,
    })
    recheck(s)
  } else if (a === 'suspend') {
    check(user && user.role !== 'Head' && (head || manages(s, u, user)))
    check(
      x.expected === undefined || x.expected === !!user.suspended,
      'Account status was changed. Refresh before continuing.',
      409,
    )
    const reason = str(x.reason, 200)
    user.suspended = user.suspended ? '' : reason
    if (!user.suspended) user.days = []
    audit(
      s,
      u.name,
      user.suspended ? 'Suspended' : 'Restored',
      user.name + ' • ' + reason,
    )
    recheck(s)
  } else if (a === 'page') {
    check(head)
    const key = str(x.key)
    check(
      /^[a-zA-Z0-9_-]+$/.test(key) && !s.pages.some((p) => p.id === key),
      'Page ID invalid or already in use.',
      400,
    )
    s.pages.push({ ...pageDefaults(key, str(x.name)), team: str(x.team) })
  } else if (a === 'settings') {
    check(head && p)
    const previousTeam = p.team
    hours(x.open, x.close)
    check(typeof x.reminders === 'string', 'Enter reminder minutes.', 400)
    const reminders = [
      ...new Set(x.reminders.split(',').map((v) => num(v, 1, 10080))),
    ]
    check(
      reminders.length <= 6 && reminders.every(Number.isInteger),
      'Use up to six whole-minute reminders.',
      400,
    )
    Object.assign(p, {
      bot: !!x.bot,
      team: str(x.team),
      name: str(x.name),
      open: x.open,
      close: x.close,
      reminders,
      adWindow: !!x.adWindow,
      step: whole(x.step, 10, 120),
      duration: whole(x.duration, 10, 180),
      buffer: whole(x.buffer, 0, 90),
      offerMinutes: whole(x.offerMinutes, 1, 60),
      leadHours: whole(x.leadHours, 2, 144),
      budget: pesos(num(x.budget, 0, 1e8)),
      target: whole(x.target, 1, 1000),
    })
    // A move revokes previous team grants, including if the Page later returns.
    if (previousTeam !== p.team)
      for (const member of s.users) {
        if (member.team !== p.team && member.pages.includes(p.id))
          member.pages = member.pages.filter((key) => key !== p.id)
      }
    recheck(s)
  } else if (a === 'knowledge') {
    check(head && p)
    check(
      Array.isArray(x.packages) &&
        x.packages.length <= 12 &&
        typeof x.knowledge === 'string' &&
        x.knowledge.length <= 20000,
      'Check your knowledge and packages.',
      400,
    )
    check(
      new Set(x.packages.map((k) => str(k.name, 50).toLowerCase())).size ===
        x.packages.length,
      'Package names must be unique.',
      400,
    )
    p.knowledge = x.knowledge
    p.packages = x.packages.slice(0, 12).map((k) => ({
      name: str(k.name, 50),
      fee: pesos(k.fee),
      details: str(k.details, 220),
    }))
    p.embeddings = embedding || []
    p.published = now
  } else if (a === 'spend') {
    check(
      head &&
        p &&
        validDate(x.date) &&
        x.date >= dateKey(s.created - (demo ? 7 * day : 0)) &&
        x.date <= dateKey(),
      'Use a date within tracking coverage.',
      400,
    )
    const ad = str(x.ad)
    const old = s.spend.find(
      (z) => z.page === p.id && z.date === x.date && z.ad === ad,
    )
    if (old) {
      old.amount = pesos(x.amount)
      old.source = 'Manual'
      old.updated = now
    } else
      s.spend.push({
        id: id(),
        page: p.id,
        ad,
        date: x.date,
        amount: pesos(x.amount),
      })
  } else if (a === 'payment') {
    requireLead()
    check(
      cycleOf(x) === cycleOf(l),
      'The sale has changed. Reopen the payment form.',
      409,
    )
    check(
      !head ||
        s.users.some(
          (v) =>
            v.role === 'Team Leader' &&
            !v.suspended &&
            granted(v, pageOf(s, l)),
        ),
      'Assign an independent Team Leader to this Page before the Head submits a receipt.',
      409,
    )
    const ref = str(x.ref).toUpperCase()
    const settings = receiptSettings()
    check(
      settings.ready,
      'Check receipt encryption and retention settings.',
      503,
    )
    const { digest, file } = prepared || (await prepareImage(x.file))
    check(
      !s.payments.some(
        (r) => r.state !== 'Rejected' && (r.ref === ref || r.digest === digest),
      ),
      'Reference or receipt already submitted.',
      409,
    )
    const r = {
      id: id(),
      seller: u.id,
      cycle: cycleOf(l),
      ref,
      digest,
      retentionDays: settings.days,
      amount: pesos(x.amount, 0.01),
      offer: str(x.offer),
      lead: l.id,
      page: l.page,
      state: 'Pending',
      created: now,
      paidAt: num(x.paidAt, l.cycleAt || l.created - minute, now),
    }
    await db.put('receipt:' + r.id, sealReceipt(r, file))
    s.payments.unshift(r)
    delete l.waitlist
    l.jobs = []
    l.rev++
  } else if (a === 'review' || a === 'receipt') {
    const r = s.payments.find((r) => r.id === x.payment)
    check(
      r &&
        canSee(
          u,
          s.leads.find((z) => z.id === r.lead),
          s,
        ) &&
        (u.role !== 'Staff' || u.id === r.seller),
    )
    if (a === 'receipt') {
      const file = await readReceipt(db, r, now)
      audit(s, u.name, 'Receipt opened', r.id)
      return { file }
    }
    const reason = str(x.reason, 250)
    if (x.state === 'Request reversal') {
      requestReversal(s, r, u, reason, now)
      return {}
    }
    check(
      permitsReview(u, r, x.state),
      'Another reviewer must verify pending receipts.',
      403,
    )
    if (r.reversalRequest) {
      check(
        !!x.requestId && x.requestId === r.reversalRequest.id,
        'Reversal request changed. Open it again.',
        409,
      )
      r.reversalHistory = [
        ...(r.reversalHistory || []),
        {
          ...r.reversalRequest,
          reviewed: now,
          reviewer: u.id,
          decision: x.state,
          note: reason,
        },
      ]
      delete r.reversalRequest
      if (x.state === 'Declined') {
        audit(s, u.name, 'Declined reversal', r.id)
        return {}
      }
    }
    if (x.state === 'Verified' && !r.sample) await readReceipt(db, r, now)
    scheduleRemoval(r, now)
    const customer = s.leads.find((l) => l.id === r.lead)
    if (inCycle(r, customer)) {
      customer.rev++
      customer.jobs = []
      if (x.state === 'Verified') customer.lost = ''
      else if (customer.mode !== 'Stopped') customer.mode = 'Human'
    }
    if (r.reviewed)
      r.priorReview = {
        reviewed: r.reviewed,
        reviewer: r.reviewer,
        reason: r.reason,
        state: r.state,
      }
    Object.assign(r, {
      state: x.state,
      reviewer: u.id,
      reviewed: now,
      reason,
    })
    if (
      x.state === 'Reversed' &&
      customer.terms?.some((t) => t.cycle === cycleOf(r)) &&
      !s.payments.some(
        (other) =>
          other.lead === customer.id &&
          cycleOf(other) === cycleOf(r) &&
          other.state === 'Verified',
      )
    ) {
      customer.terms = customer.terms.filter((t) => t.cycle !== cycleOf(r))
      customer.history.unshift({
        by: u.name,
        at: now,
        text: 'Service cancelled after payment reversal · Sale ' + cycleOf(r),
      })
      if (!inCycle(r, customer)) customer.rev++
    }
    audit(s, u.name, x.state, r.ref + ' • ' + r.reason)
  } else check(false, 'Unknown operation.', 400)
  audit(s, u.name, a, x.lead || x.user || x.page || '')
  return {}
}
