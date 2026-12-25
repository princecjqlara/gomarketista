import { dateKey, short, clock } from '../shared.js'
import { contactTransaction, check, demo, id } from './store.js'
const env = process.env
export function mappings() {
  const routes = JSON.parse(env.META_AD_ROUTES || '{}')
  const seen = new Set()
  for (const [pid, item] of Object.entries(routes)) {
    check(
      /^\d+$/.test(pid) &&
        /^\d+$/.test(item.account) &&
        Array.isArray(item.ads),
      'Invalid ad routing configuration.',
      503,
    )
    for (const ad of item.ads) {
      check(
        typeof ad === 'string' && /^\d+$/.test(ad) && !seen.has(ad),
        'Map each ad ID to only one Page.',
        503,
      )
      seen.add(ad)
    }
  }
  return routes
}
export const adsReady = () =>
  !demo && !!(env.META_AD_ROUTES && env.META_ADS_TOKEN)
export async function insights(pid, route, date) {
  const endpoint = new URL(
    'https://graph.facebook.com/' +
      (env.GRAPH_VERSION || 'v27.0') +
      '/act_' +
      route.account +
      '/insights',
  )
  endpoint.search = new URLSearchParams({
    fields:
      'ad_id,ad_name,campaign_id,adset_id,account_currency,spend,date_start',
    level: 'ad',
    time_range: JSON.stringify({ since: date, until: date }),
    filtering: JSON.stringify([
      { field: 'ad.id', operator: 'IN', value: route.ads },
    ]),
    limit: '500',
  })
  const r = await fetch(endpoint, {
    headers: { authorization: 'Bearer ' + env.META_ADS_TOKEN },
    signal: AbortSignal.timeout(8500),
  })
  const payload = await r.json()
  check(
    r.ok && Array.isArray(payload.data) && !payload.paging?.next,
    'Incomplete Meta response. Check ad routes and ads_read access.',
    502,
  )
  return payload.data.map((v) => {
    check(
      v.account_currency === 'PHP' &&
        v.date_start === date &&
        route.ads.includes(v.ad_id) &&
        Number.isFinite(+v.spend) &&
        +v.spend >= 0,
      'Check ad, currency and account timezone.',
      400,
    )
    return {
      page: pid,
      ad: v.ad_id,
      date,
      amount: +v.spend,
      campaign: v.campaign_id,
      adset: v.adset_id,
      title: v.ad_name,
      source: 'Meta',
      updated: Date.now(),
    }
  })
}
export async function syncSpend() {
  if (!adsReady()) return
  const routes = mappings(),
    date = dateKey()
  const pages = await contactTransaction([], (s) =>
    s.pages
      .filter((p) => routes[p.id] && dateKey(p.activeSince) < date)
      .map((p) => p.id),
  )
  for (const pid of pages) {
    try {
      const rows = await insights(pid, routes[pid], date)
      await contactTransaction([], (s) => {
        if (date !== dateKey()) return
        for (const row of rows) {
          const old = s.spend.find(
            (v) => v.page === pid && v.ad === row.ad && v.date === date,
          )
          if (old) Object.assign(old, row)
          else s.spend.push({ ...row, id: id() })
        }
        s.health[pid] = {
          at: Date.now(),
          message: 'Synced ' + rows.length + ' ads today',
        }
      })
    } catch (e) {
      await contactTransaction([], (s) => {
        s.health[pid] = {
          at: Date.now(),
          message: e.status ? e.message : 'Ads sync unavailable',
        }
      })
    }
  }
}
export function utility(p, l, b, kind) {
  if (
    !b ||
    !l.psid ||
    !['reminder', 'confirmation', 'reschedule', 'cancel'].includes(kind)
  )
    return
  const name = env['UTILITY_' + kind.toUpperCase() + '_' + p.id]
  if (!name || !b.utilityConsent || !env.UTILITY_LANGUAGE) return
  return {
    template: {
      name,
      language: { code: env.UTILITY_LANGUAGE },
      components: [
        {
          type: 'BODY',
          parameters: [
            {
              type: 'text',
              text: short(b.start) + ' ' + clock(b.start) + ' Manila time',
            },
            { type: 'text', text: b.id.slice(0, 8).toUpperCase() },
          ],
        },
      ],
    },
  }
}
