import { useCivicPick } from '../../store'
import { dedupeWeatherAlerts } from '../../weatherAlerts'

function aqiColor(aqi: number | undefined): string {
  if (aqi == null) return 'text-on-surface-variant'
  if (aqi <= 50)  return 'text-green-ais'
  if (aqi <= 100) return 'text-amber-gold'
  if (aqi <= 150) return 'text-amber-p25'
  return 'text-red-emergency'
}

/**
 * Compact header environmental readout chip: temperature, wind (on 2xl+ desktop),
 * AQI, and NWS alert status in one clickable chip that opens the Environment page.
 */
export function EnvChips({ variant = 'mobile' }: { variant?: 'mobile' | 'desktop' } = {}) {
  const { weather, setActiveTab } = useCivicPick('weather', 'setActiveTab')
  const uniqueAlerts = dedupeWeatherAlerts(weather.alerts)
  const hasSevere = uniqueAlerts.some((a) => a.severity === 'Extreme' || a.severity === 'Severe')
  const alertCount = uniqueAlerts.length
  const isDesktop = variant === 'desktop'
  const topEvent = uniqueAlerts[0]?.event
  return (
    <button
      type="button"
      onClick={() => setActiveTab('environment')}
      title={topEvent ? `Open Environment — Active: ${topEvent}` : 'Open Environment'}
      className={`flex items-center gap-2 border border-white/10 bg-black/40 hover:border-amber-gold/50 transition-colors font-mono text-on-surface min-w-0 shrink-0 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold ${
        isDesktop ? 'h-8 px-2.5 text-[11px]' : 'h-9 px-2.5 text-[12px]'
      }`}
      aria-label={`Conditions: ${weather.temp_f != null ? Math.round(weather.temp_f) + ' degrees' : 'temperature unknown'}, AQI ${weather.aqi ?? 'unknown'}, ${alertCount ? alertCount + ' NWS alerts' : 'no NWS alerts'}. Open environment.`}
    >
      <span className="font-semibold">{weather.temp_f != null ? `${Math.round(weather.temp_f)}°F` : '—'}</span>
      {isDesktop && weather.wind_mph != null && (
        <>
          <span className="hidden 2xl:inline h-3 w-px bg-white/15" aria-hidden="true" />
          <span className="hidden 2xl:inline text-on-surface-variant">
            {Math.round(weather.wind_mph)} mph{weather.wind_dir ? ` ${weather.wind_dir}` : ''}
          </span>
        </>
      )}
      <span className="h-3 w-px bg-white/15" aria-hidden="true" />
      <span className="flex items-center gap-1">
        <span className="text-on-surface-variant">AQI</span>
        <span className={`font-bold ${aqiColor(weather.aqi)}`}>{weather.aqi ?? '—'}</span>
      </span>
      <span className="h-3 w-px bg-white/15" aria-hidden="true" />
      {alertCount ? (
        <span className={`flex items-center gap-1 ${hasSevere ? 'text-red-emergency' : 'text-amber-gold'}`}>
          <span className="ms text-[15px] leading-none" aria-hidden="true" style={{ fontVariationSettings: "'FILL' 1" }}>
            {hasSevere ? 'emergency_home' : 'warning'}
          </span>
          <span className="font-bold">{alertCount}</span>
        </span>
      ) : (
        <span className="ms text-[15px] leading-none text-green-ais" aria-hidden="true">check_circle</span>
      )}
    </button>
  )
}
