import { at, dateKey, day, hour, minute } from '../shared.js'
export function pageDefaults(id, name) {
  return {
    id,
    name,
    team: 'Sales',
    bot: false,
    activeSince: Date.now(),
    rotation: '',
    duration: 30,
    buffer: 10,
    step: 30,
    leadHours: 2,
    offerMinutes: 10,
    open: '09:00',
    close: '18:00',
    reminders: [1440, 120, 15],
    packages: [],
    knowledge: '',
    adWindow: false,
    target: 10,
    budget: 0,
    embeddings: [],
  }
}
export function person(id, name, role, email, pages = []) {
  return {
    id,
    name,
    email,
    role,
    pages,
    team: 'Sales',
    link: '',
    start: '09:00',
    end: '18:00',
    days: [],
    cap: 6,
    quota: 4,
    optIn: role === 'Staff',
    suspended: '',
  }
}
export function contact(id, page, name, now, key) {
  return {
    id,
    page,
    name,
    created: now,
    last: now,
    token: key(),
    expires: now + 7 * day,
    answers: {},
    sources: {},
    scores: {},
    messages: [],
    history: [],
    jobs: [],
    mode: 'Active',
    window: now + 24 * hour,
    ad: '',
    rev: 0,
  }
}
export function initial(local, key) {
  const now = Date.now()
  const head = person(
    'head',
    local ? 'CJ Lara' : 'Head',
    'Head',
    local ? 'head@example.test' : process.env.HEAD_EMAIL?.trim().toLowerCase(),
  )
  const s = {
    pages: [],
    users: [head],
    leads: [],
    bookings: [],
    payments: [],
    spend: [],
    audit: [],
    sent: [],
    tick: now,
    created: now,
    health: {},
    aiSpend: {},
  }
  if (!local) return s
  const days = Array.from({ length: 7 }, (_, i) => dateKey(now + i * day))
  s.pages = ['Marketista PH', 'Growth Studio'].map((name, i) => ({
    ...pageDefaults('p' + i, name),
    bot: true,
    budget: 2500,
    packages: [
      {
        name: 'Starter',
        fee: 5500,
        details: '1 campaign, audience setup and monthly report',
      },
      {
        name: 'Growth',
        fee: 9500,
        details: '3 campaigns, creative testing and weekly reports',
      },
      {
        name: 'Scale',
        fee: 15500,
        details: '5 campaigns and weekly consultations',
      },
    ],
    knowledge:
      'Ad spend is separate from our management fee. Direct billing goes to Meta.\nConsultations are free and take 30 minutes.\nWe help local businesses generate inquiries through Facebook Ads.',
  }))
  const hosts = [
    'Mika Santos',
    'Nico Ramos',
    'Alyssa Cruz',
    'Gabriel Reyes',
    'Lara Flores',
  ].map((name, i) => ({
    ...person(
      'u' + i,
      name,
      i === 0 ? 'Team Leader' : 'Staff',
      'staff' + i + '@example.test',
      i === 3 ? ['p0'] : ['p0', 'p1'],
    ),
    optIn: true,
    days: i === 4 ? [days[0]] : days,
    link: 'https://example.com/meeting/demo-' + i,
    cap: 6,
    quota: 3,
  }))
  s.users.push(...hosts)
  const names = [
    'Sofia Mendoza',
    'Marco Lim',
    'Bea Garcia',
    'Paolo Tan',
    'Anne Villanueva',
    'Miguel Diaz',
    'Kyla David',
    'Luis Castillo',
    'Jo Aquino',
    'Katrina Sy',
    'Trina Paz',
    'Camille Torres',
    'Angelo Cruz',
    'Joy Lopez',
    'Ralph Chua',
    'Ria Flores',
    'Leo Vega',
    'Isabel Reyes',
    'Carlo Ramos',
    'Jessa Ong',
    'Janine Lee',
    'Andre Bautista',
    'Nina Santos',
    'Ricky Uy',
    'Ella Salvador',
    'Eric Navarro',
    'Kim Lopez',
    'Nikki Luna',
    'Mia Perez',
    'Ivan Abad',
    'Joey Santiago',
    'Diana Bello',
    'Mark Ramos',
    'Dani Gomez',
    'Ari Castro',
    'Janine Sison',
    'Noah Pineda',
    'Anya Cruz',
    'Tam Flores',
    'Chesca Rivera',
    'Ian Suarez',
    'Jessa Ponce',
    'Cris Zamora',
    'Pia De Leon',
    'Renz Aquino',
    'Ella Co',
    'Juan Manuel',
    'Chloe Ramos',
    'JM Marquez',
    'Mariel Concepcion',
    'Carmina Yap',
    'Lena Tan',
    'Dale Domingo',
    'Kevin Lee',
    'Jess Mercado',
    'Anj Perez',
    'Jasper Dizon',
    'Trisha Reyes',
    'Mara San Jose',
    'Bianca Go',
  ]
  const businesses = [
    'Dental clinic',
    'Coffee shop',
    'Clothing brand',
    'Skin studio',
    'Furniture store',
    'Gym',
    'Bakery',
    'Real estate',
  ]
  const ad = ['Clinic leads', 'Local business', 'Grow your sales']
  let index = 0,
    paid = 0
  for (let d = 0; d < 7; d++) {
    const dt = dateKey(now - d * day)
    ad.forEach((a, i) =>
      s.spend.push({
        id: key(),
        page: i === 2 ? 'p1' : 'p0',
        ad: a,
        date: dt,
        amount: [620, 440, 525][i],
      }),
    )
    for (let j = 0; j < [10, 14, 8, 11, 6, 7, 4][d]; j++) {
      const i = index++,
        p = i % 3 === 2 ? 'p1' : 'p0'
      const created = d
        ? at(dt, '09:00') + j * 30 * minute
        : now - (i + 1) * 5 * minute
      const l = contact(key(), p, names[i], created, key)
      const host = hosts[i % 4 === 3 && p === 'p1' ? 1 : i % 4]
      l.ad = ad[i % 3]
      l.owner = host.id
      const pack = s.pages[0].packages[i % 3]
      const info = businesses[i % 8]
      l.messages.push({
        by: 'Customer',
        text:
          j % 5 === 4
            ? 'Hello po, paano mag-start?'
            : 'May ' + info + ' ako. Magkano po ang ' + pack.name + '?',
        at: created,
      })
      if (j % 5 !== 4) {
        l.answers = { business: info, goal: 'More inquiries' }
        l.scores[pack.name] = 2
        l.messages.push({
          by: 'Assistant',
          text:
            pack.name +
            ' is ₱' +
            pack.fee.toLocaleString('en-US') +
            '/month, separate po ang ads budget. Pili tayo ng oras para bukas?',
          at: created + minute,
          card: true,
        })
      }
      if (j === 3 || j === 6) l.interaction = created + minute
      if (j < [4, 4, 3, 4, 2, 2, 1][d]) {
        const start =
          d >= 2
            ? at(dateKey(created + day), '10:00') + j * hour
            : at(days[1], '09:00') + (d * 4 + j) * hour
        const status =
          d >= 2
            ? i % 7 === 0
              ? 'No-show'
              : 'Attended'
            : j === 2
              ? 'Pending'
              : 'Confirmed'
        l.answers.ads = 'Not running'
        l.answers.budget = '₱500/day'
        l.interaction = created + minute
        const b = {
          id: key(),
          lead: l.id,
          page: p,
          host: host.id,
          attempted: [host.id],
          start,
          end: start + 30 * minute,
          until: start + 40 * minute,
          status,
          created: created + minute,
          deadline: now + 10 * minute,
          cutoff: now + 30 * minute,
          version: 1,
          reminded: [],
          sample: true,
        }
        if (status !== 'Pending') b.confirmedAt = created + 2 * minute
        s.bookings.push(b)
      }
      if ((d > 1 && j === 0) || (d === 1 && j === 5) || (d === 0 && j === 5)) {
        s.payments.push({
          id: key(),
          page: p,
          lead: l.id,
          seller: host.id,
          ref: 'PH-' + (8400 + paid++),
          amount: pack.fee,
          offer: pack.name,
          state: 'Verified',
          paidAt: created + (d > 1 ? day + 6 * hour : 3 * minute),
          created,
          reviewer: 'head',
          sample: true,
        })
      }
      s.leads.push(l)
    }
  }
  return s
}
