import { useEffect, useMemo, useRef, useState } from 'react'
import { useCivicStore } from '../../store'
import { API_BASE } from '../../config'
import { authHeaders } from '../../auth'
import { EmptyState, Chip, ChipRow } from '../common/Page'

interface CallRow {
  id: number
  tgid: number
  tag: string | null
  started_at: string
  duration_s: number | null
  transcription: string | null
  /** [word, probability] pairs from the speech server, when it sends them. */
  words?: [string, number][] | null
}

/** Words under this probability are marked as doubtful (same rule as poller/street_corrections.py). */
const DOUBT_BELOW = 0.5

/**
 * The text split into plain and doubtful pieces. Words are found in order; one that is not near the expected
 * place (a corrected street name, say) is skipped and stays plain.
 */
function doubtfulPieces(text: string, words: [string, number][] | null | undefined): { s: string; doubt: boolean }[] {
  const out: { s: string; doubt: boolean }[] = []
  let pos = 0
  let last = 0
  for (const item of words ?? []) {
    if (!Array.isArray(item) || typeof item[0] !== 'string' || typeof item[1] !== 'number') continue
    const word = item[0].trim().replace(/^[.,!?;:"'()]+|[.,!?;:"'()]+$/g, '')
    if (!word) continue
    const k = text.indexOf(word, pos)
    if (k < 0 || k - pos > 40) continue
    if (item[1] < DOUBT_BELOW) {
      if (k > last) out.push({ s: text.slice(last, k), doubt: false })
      out.push({ s: word, doubt: true })
      last = k + word.length
    }
    pos = k + word.length
  }
  if (last < text.length) out.push({ s: text.slice(last), doubt: false })
  return out
}

const HOURS = 24
const REFRESH_MS = 15_000

const hhmmss = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })

/**
 * P25 call history from the recordings table: one row per call with its
 * talkgroup, duration and transcript, plus search and talkgroup filters.
 */
export function P25CallLog() {
  const radio = useCivicStore((s) => s.radio)
  const [calls, setCalls] = useState<CallRow[] | null>(null)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedTg, setSelectedTg] = useState<string>('all')
  const [transcribedOnly, setTranscribedOnly] = useState(false)
  const [playingId, setPlayingId] = useState<number | null>(null)
  const [loadingId, setLoadingId] = useState<number | null>(null)
  const [playErrorId, setPlayErrorId] = useState<number | null>(null)
  const clipAudioRef = useRef<HTMLAudioElement | null>(null)
  const clipUrlRef = useRef<string | null>(null)

  const stopClip = () => {
    if (clipAudioRef.current) {
      clipAudioRef.current.pause()
      clipAudioRef.current.src = ''
      clipAudioRef.current = null
    }
    if (clipUrlRef.current) {
      URL.revokeObjectURL(clipUrlRef.current)
      clipUrlRef.current = null
    }
    setPlayingId(null)
    setLoadingId(null)
  }

  useEffect(() => () => stopClip(), [])

  const togglePlayCall = async (callId: number) => {
    if (playingId === callId) {
      stopClip()
      return
    }
    stopClip()
    setPlayErrorId(null)
    setLoadingId(callId)
    try {
      window.dispatchEvent(new CustomEvent('vertex:p25-clip-play'))
      const res = await fetch(`${API_BASE}/radio/recordings/${callId}/file`, { headers: authHeaders() })
      if (!res.ok) throw new Error(String(res.status))
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      clipUrlRef.current = url
      const audio = new Audio(url)
      clipAudioRef.current = audio
      audio.onended = () => stopClip()
      audio.onerror = () => { stopClip(); setPlayErrorId(callId) }
      await audio.play()
      setLoadingId(null)
      setPlayingId(callId)
    } catch {
      stopClip()
      setPlayErrorId(callId)
    }
  }

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/radio/recordings?hours=${HOURS}&limit=200`, { headers: authHeaders() })
        if (!res.ok) throw new Error(String(res.status))
        const data = (await res.json()) as CallRow[]
        if (!cancelled) { setCalls(data); setError(false) }
      } catch {
        if (!cancelled) setError(true)
      }
    }
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => { cancelled = true; clearInterval(t) }
  }, [])

  const onAir = radio?.state === 'call' || radio?.state === 'encrypted'

  // Top talkgroups by volume in the loaded window for 1-click filtering
  const topTalkgroups = useMemo(() => {
    if (!calls) return []
    const counts = new Map<string, { label: string; count: number }>()
    for (const c of calls) {
      const key = String(c.tgid)
      const prev = counts.get(key)
      if (prev) prev.count++
      else counts.set(key, { label: c.tag || `TG ${c.tgid}`, count: 1 })
    }
    return [...counts.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 6)
      .map(([tgid, info]) => ({ tgid, ...info }))
  }, [calls])

  const filteredCalls = useMemo(() => {
    if (!calls) return null
    const q = query.trim().toLowerCase()
    return calls.filter((c) => {
      if (selectedTg !== 'all' && String(c.tgid) !== selectedTg) return false
      if (transcribedOnly && !c.transcription?.trim()) return false
      if (!q) return true
      const tag = (c.tag || `TG ${c.tgid}`).toLowerCase()
      const text = (c.transcription || '').toLowerCase()
      return tag.includes(q) || text.includes(q) || String(c.tgid).includes(q)
    })
  }, [calls, query, selectedTg, transcribedOnly])

  const isFiltered = query.trim().length > 0 || selectedTg !== 'all' || transcribedOnly

  return (
    <div className="flex-1 min-h-0 border border-white/10 bg-onyx-deep/40 flex flex-col">
      <div className="bg-white/5 px-3 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <span className="label-caps">
          Calls · last {HOURS}h
          {filteredCalls && calls
            ? isFiltered
              ? ` · ${filteredCalls.length} of ${calls.length}${calls.length === 200 ? '+' : ''}`
              : ` · ${calls.length}${calls.length === 200 ? '+' : ''}`
            : ''}
        </span>
        <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-[180px] sm:max-w-xs justify-end">
          <div className="relative flex-1">
            <span className="ms text-[14px] text-on-surface-variant absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true">
              search
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter talkgroup or transcript…"
              aria-label="Filter P25 calls"
              className="w-full h-9 lg:h-7 bg-onyx-black/60 border border-white/10 pl-7 pr-7 font-mono text-[11px] text-on-surface placeholder-on-surface-variant/60 focus:outline-hidden focus:border-amber-gold/60"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 lg:w-5 lg:h-5 flex items-center justify-center text-on-surface-variant hover:text-on-surface"
                aria-label="Clear call filter"
              >
                <span className="ms text-[14px]">close</span>
              </button>
            )}
          </div>
          {error && <span className="font-mono text-[11px] text-amber-gold shrink-0">Refresh failed</span>}
        </div>
      </div>

      {topTalkgroups.length > 0 && (
        <div className="px-3 py-1.5 border-b border-white/5 bg-onyx-black/25 shrink-0">
          <ChipRow>
            <Chip active={selectedTg === 'all'} onClick={() => setSelectedTg('all')}>
              All <span className="opacity-70">{calls?.length ?? 0}</span>
            </Chip>
            {topTalkgroups.map((tg) => (
              <Chip
                key={tg.tgid}
                active={selectedTg === tg.tgid}
                onClick={() => setSelectedTg(selectedTg === tg.tgid ? 'all' : tg.tgid)}
                activeClass="border-amber-p25 text-amber-p25 bg-amber-p25/10 font-bold"
              >
                {tg.label} <span className="opacity-70">{tg.count}</span>
              </Chip>
            ))}
            <span className="w-px h-4 bg-white/10" aria-hidden="true" />
            <Chip
              active={transcribedOnly}
              onClick={() => setTranscribedOnly((v) => !v)}
              activeClass="border-amber-gold text-amber-gold bg-amber-gold/10"
            >
              Transcribed
            </Chip>
          </ChipRow>
        </div>
      )}

      <ul className="flex-1 overflow-y-auto custom-scrollbar">
        {onAir && (
          <li className="flex items-center gap-3 px-3 py-2.5 border-b border-white/5 bg-red-emergency/10">
            <span className="w-2 h-2 rounded-full bg-red-emergency animate-pulse shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0 text-[13px] font-semibold text-on-surface truncate">
              {radio?.tag || (radio?.tgid ? `TG ${radio.tgid}` : 'Active call')}
            </span>
            <span className="font-mono text-[11px] text-red-emergency font-bold shrink-0">
              {radio?.state === 'encrypted' ? 'ENCRYPTED' : 'ON AIR'}
            </span>
          </li>
        )}

        {filteredCalls == null && !error && (
          <li className="p-3"><EmptyState icon="hourglass_empty">Loading call history…</EmptyState></li>
        )}
        {filteredCalls != null && filteredCalls.length === 0 && (
          <li className="p-3">
            <EmptyState icon={isFiltered ? 'filter_alt_off' : 'radio'}>
              {isFiltered ? 'No calls match the active filter.' : `No calls recorded in the last ${HOURS} hours.`}
            </EmptyState>
          </li>
        )}

        {filteredCalls?.map((c) => {
          const text = c.transcription?.trim()
          const isPlaying = playingId === c.id
          const isLoading = loadingId === c.id
          const hasErr = playErrorId === c.id
          return (
            <li
              key={c.id}
              className={`px-3 py-2.5 border-b border-white/5 last:border-b-0 transition-colors ${
                isPlaying ? 'bg-amber-gold/10 border-l-2 border-l-amber-gold' : 'hover:bg-white/[0.03]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void togglePlayCall(c.id)}
                  className={`w-8 h-8 lg:w-6 lg:h-6 shrink-0 flex items-center justify-center border transition-colors ${
                    isPlaying
                      ? 'border-amber-gold bg-amber-gold text-onyx-black'
                      : hasErr
                        ? 'border-red-emergency/50 text-red-emergency'
                        : 'border-white/15 bg-white/5 text-on-surface-variant hover:border-amber-gold/60 hover:text-amber-gold'
                  }`}
                  title={isPlaying ? 'Pause recording' : hasErr ? 'Audio unavailable' : 'Play recorded call'}
                  aria-label={isPlaying ? `Pause call ${c.tag || c.tgid}` : `Play call ${c.tag || c.tgid}`}
                >
                  <span className={`ms text-[16px] lg:text-[14px] leading-none ${isLoading ? 'animate-pulse' : ''}`} aria-hidden="true">
                    {isPlaying ? 'pause' : 'play_arrow'}
                  </span>
                </button>
                <span className="font-mono text-[11px] lg:text-[12px] text-on-surface-variant shrink-0">{hhmmss(c.started_at)}</span>
                <button
                  type="button"
                  onClick={() => setSelectedTg(selectedTg === String(c.tgid) ? 'all' : String(c.tgid))}
                  className="flex-1 min-w-0 text-left text-[13px] font-semibold text-on-surface hover:text-amber-gold truncate transition-colors"
                  title={`Filter by ${c.tag || `TG ${c.tgid}`}`}
                >
                  {c.tag || `TG ${c.tgid}`}
                </button>
                <span className="font-mono text-[11px] text-on-surface-variant shrink-0">
                  {c.duration_s != null ? `${Math.round(c.duration_s)}s` : ''}
                </span>
              </div>
              <p className={`mt-1 pl-10.5 lg:pl-8.5 text-[13px] leading-snug ${text ? 'text-on-surface-variant' : 'text-on-surface-variant/50 italic'}`}>
                {text ? (
                  <>
                    “
                    {doubtfulPieces(text, c.words).map((p, k) =>
                      p.doubt ? (
                        <span
                          key={k}
                          className="underline decoration-dotted decoration-amber-gold/70 underline-offset-2"
                          title="The speech model was unsure of this word"
                        >
                          {p.s}
                        </span>
                      ) : (
                        p.s
                      ),
                    )}
                    ”
                  </>
                ) : c.transcription == null ? 'Transcribing…' : 'No speech detected'}
              </p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
