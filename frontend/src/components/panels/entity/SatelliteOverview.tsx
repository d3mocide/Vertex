import type { OverviewProps } from './AircraftOverview'

function numVal(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function snrTone(snr: number): { text: string; bar: string } {
  if (snr >= 5)   return { text: 'text-green-ais',     bar: 'bg-green-ais' }
  if (snr >= -5)  return { text: 'text-amber-gold',    bar: 'bg-amber-gold' }
  return { text: 'text-red-emergency', bar: 'bg-red-emergency' }
}

export function SatelliteOverview({ entity, getIdentity }: OverviewProps) {
  const id = entity.identity ?? {}
  const satName = String(id.satellite ?? id.sat_name ?? id.sat ?? entity.display_name ?? 'Unknown Satellite')
  const norad = id.norad ?? id.norad_id ?? id.catalog_id ?? null
  const station = id.station ?? id.ground_station ?? id.gs ?? null
  const snr = numVal(id.snr ?? id.last_snr ?? entity.signal_quality)
  const rssi = numVal(id.rssi ?? id.last_rssi)
  const freq = numVal(id.freq ?? id.frequency ?? id.freq_mhz)
  const freqMhz = freq != null ? (freq > 10_000 ? freq / 1_000_000 : freq) : null
  const mode = id.mode ?? id.modulation ?? null
  const sf = numVal(id.sf ?? id.spreading_factor)
  const bw = numVal(id.bw ?? id.bandwidth)
  const cr = id.cr ?? id.coding_rate ?? null
  const crcOk = typeof id.crc_error === 'boolean' ? !id.crc_error : typeof id.crc_ok === 'boolean' ? id.crc_ok : null
  const packets = numVal(id.packets ?? id.packet_count ?? id.rx_count)

  // Map SNR (-20..+15 dB typical LoRa/TinyGS range) to 0..100% bar fill
  const snrPct = snr != null ? Math.max(4, Math.min(100, Math.round(((snr + 20) / 35) * 100))) : 0
  const snrStyle = snr != null ? snrTone(snr) : null

  const handledKeys = new Set([
    'satellite', 'sat_name', 'sat', 'norad', 'norad_id', 'catalog_id',
    'station', 'ground_station', 'gs', 'snr', 'last_snr', 'rssi', 'last_rssi',
    'freq', 'frequency', 'freq_mhz', 'mode', 'modulation', 'sf', 'spreading_factor',
    'bw', 'bandwidth', 'cr', 'coding_rate', 'crc_error', 'crc_ok', 'packets', 'packet_count', 'rx_count',
  ])
  const extraEntries = Object.entries(id).filter(
    ([k, v]) => !handledKeys.has(k) && v != null && v !== '' && typeof v !== 'object',
  )

  return (
    <div className="stack-y-3">
      {/* Satellite header readout */}
      <div className="bg-white/5 border border-violet-space/30 p-2.5">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="ms text-[15px] text-violet-space shrink-0" aria-hidden="true">satellite_alt</span>
            <span className="font-mono text-[13px] font-bold text-on-surface truncate">{satName}</span>
          </div>
          {norad != null && (
            <span className="font-mono text-[10px] uppercase tracking-widest px-1.5 py-0.5 border border-violet-space/40 text-violet-space shrink-0">
              NORAD {String(norad)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-on-surface-variant uppercase tracking-wider">
          {station != null && <span>GS · {String(station)}</span>}
          {crcOk != null && (
            <span className={crcOk ? 'text-green-ais' : 'text-red-emergency'}>
              {crcOk ? 'CRC OK' : 'CRC ERR'}
            </span>
          )}
          {packets != null && <span>{packets} PKT{packets === 1 ? '' : 'S'}</span>}
        </div>
      </div>

      {/* RF Link Telemetry (SNR & RSSI) */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-white/5 border border-white/10 p-2">
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="label-caps text-[10px]">SNR</span>
            <span className={`font-mono text-[12px] font-bold ${snrStyle?.text ?? 'text-on-surface-variant'}`}>
              {snr != null ? `${snr > 0 ? '+' : ''}${snr.toFixed(1)} dB` : '--'}
            </span>
          </div>
          <div className="h-1.5 bg-white/10 w-full overflow-hidden">
            {snr != null && snrStyle && (
              <div className={`h-full ${snrStyle.bar}`} style={{ width: `${snrPct}%` }} />
            )}
          </div>
        </div>

        <div className="bg-white/5 border border-white/10 p-2">
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="label-caps text-[10px]">RSSI</span>
            <span className="font-mono text-[12px] font-bold text-on-surface">
              {rssi != null ? `${Math.round(rssi)} dBm` : '--'}
            </span>
          </div>
          <div className="font-mono text-[10px] text-on-surface-variant uppercase truncate">
            {freqMhz != null ? `${freqMhz.toFixed(3)} MHz` : 'Freq --'}
          </div>
        </div>
      </div>

      {/* Modulation & Orbital Metadata */}
      <div>
        <span className="label-caps text-[11px] text-amber-gold-dim mb-1.5 block">Downlink & Position</span>
        <div className="stack-y-1">
          {(mode != null || sf != null || bw != null) && (
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-[11px] text-on-surface-variant shrink-0">Modulation</span>
              <span className="font-mono text-[11px] text-on-surface text-right">
                {[mode ? String(mode) : null, sf != null ? `SF${sf}` : null, bw != null ? `${bw} kHz` : null, cr ? `CR ${String(cr)}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          )}
          <div className="flex justify-between items-baseline gap-2">
            <span className="text-[11px] text-on-surface-variant shrink-0">Source</span>
            <span className="font-mono text-[11px] text-on-surface text-right">{entity.source}</span>
          </div>
          {entity.altitude != null && (
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-[11px] text-on-surface-variant shrink-0">Altitude</span>
              <span className="font-mono text-[11px] text-on-surface text-right">{Math.round(entity.altitude).toLocaleString()} m</span>
            </div>
          )}
          {entity.lat != null && entity.lon != null && (
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-[11px] text-on-surface-variant shrink-0">Ground Point</span>
              <span className="font-mono text-[11px] text-on-surface text-right">
                {entity.lat.toFixed(4)}, {entity.lon.toFixed(4)}
              </span>
            </div>
          )}
          {extraEntries.map(([label, val]) => (
            <div key={label} className="flex justify-between items-baseline gap-2">
              <span className="text-[11px] text-on-surface-variant shrink-0 capitalize">{label.replace(/_/g, ' ')}</span>
              <span className="font-mono text-[11px] text-on-surface text-right wrap-break-word">{String(val)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Keep getIdentity referenced for prop parity */}
      {getIdentity('comment') !== '--' && (
        <div className="bg-onyx-deep border border-white/10 p-2 font-mono text-[11px] text-on-surface-variant leading-relaxed">
          {getIdentity('comment')}
        </div>
      )}

      <div className="flex justify-between items-center pt-2 border-t border-white/10">
        <div className="flex items-center gap-1 text-on-surface-variant">
          <span className="ms text-[11px]">schedule</span>
          <span className="text-[11px] uppercase tracking-wider">Last Packet</span>
        </div>
        <span className="font-mono text-[11px] text-amber-gold">
          {entity.last_seen ? new Date(entity.last_seen).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--'}
        </span>
      </div>
    </div>
  )
}
