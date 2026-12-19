import type { WeatherAlert } from './storeTypes'

/**
 * Deduplicate weather alerts that represent repeated NOAA Weather Radio (NWR)
 * rebroadcasts or duplicate county/event products.
 *
 * Keeps the authoritative CAP/NWS entry when both exist, preserving `rf_heard`
 * and picking the latest expiration time so duplicate RF rebroadcasts never
 * flood the Environment banner, Incidents count, or Header badge.
 */
export function dedupeWeatherAlerts(alerts: WeatherAlert[] | undefined | null): WeatherAlert[] {
  if (!alerts || alerts.length === 0) return []
  const byKey = new Map<string, WeatherAlert>()

  for (const raw of alerts) {
    if (raw.test) continue
    const ev = (raw.event || '').trim().toLowerCase()
    const area = (raw.area_desc || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const head = (raw.headline || '').trim().toLowerCase().replace(/\s+/g, ' ')
    // NWR radio alerts often repeat the exact same event+counties with different nwr_ids;
    // when an NWS CAP alert already covers the exact same event, merge NWR-only duplicates into it.
    const key = raw.source === 'nwr'
      ? `nwr:${ev}|${area || head}`
      : `cap:${ev}|${head || area}`

    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, { ...raw })
      continue
    }
    const existingExp = existing.expires ? Date.parse(existing.expires) : 0
    const nextExp = raw.expires ? Date.parse(raw.expires) : 0
    byKey.set(key, {
      ...existing,
      expires: nextExp > existingExp ? raw.expires : existing.expires,
      rf_heard: Boolean(existing.rf_heard || raw.rf_heard || raw.source === 'nwr'),
    })
  }

  // Drop NWR-only rows when a CAP/NWS alert of the exact same event is already present
  // and the NWR row explicitly says the NWS feed already had it (`nwr_cap_first`).
  const capEvents = new Set<string>()
  for (const a of byKey.values()) {
    if (a.source !== 'nwr') capEvents.add((a.event || '').trim().toLowerCase())
  }

  const out: WeatherAlert[] = []
  for (const a of byKey.values()) {
    const ev = (a.event || '').trim().toLowerCase()
    if (a.source === 'nwr' && a.nwr_cap_first && capEvents.has(ev)) continue
    out.push(a)
  }

  // Severe / Extreme / Warning first
  return out.sort((a, b) => {
    const rank = (x: WeatherAlert) =>
      /extreme/i.test(x.severity) ? 4
        : /severe|warning/i.test(`${x.severity} ${x.event}`) ? 3
          : /watch/i.test(x.event) ? 2 : 1
    return rank(b) - rank(a)
  })
}
