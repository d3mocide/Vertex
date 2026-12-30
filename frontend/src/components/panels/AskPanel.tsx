import { useEffect, useRef, useState, type FormEvent } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import { API_BASE } from '../../config'
import { authHeaders } from '../../auth'
import { useCivicPick } from '../../store'

/*
 * Ask Vertex — a question in plain words, answered by the AI model from
 * Vertex's own data (backend/ask.py). Shows which data was checked, so an
 * answer can be judged. The conversation lives in this tab only.
 */

interface Step { label: string; detail: string; ok: boolean }
interface Exchange { id: number; question: string; steps: Step[]; answer?: string; error?: string }
type AskEvent =
  | ({ type: 'lookup' } & Step)
  | { type: 'answer'; text: string }
  | { type: 'error'; text: string }

const EXAMPLES = [
  'What’s going on right now?',
  'Any fires or crashes near home today?',
  'How are the roads and the weather?',
  'What aircraft are overhead?',
]
const MAX_QUESTION = 500
// Earlier exchanges sent along so follow-up questions make sense.
const REMEMBER = 3

// The answer is model output: text only, no links or images it could point somewhere.
const ALLOWED = ['p', 'ul', 'ol', 'li', 'strong', 'em']
const ANSWER_MD: Components = {
  p: ({ children }) => <p className="text-[13px] leading-relaxed text-on-surface">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-4 stack-y-1 text-[13px] leading-relaxed text-on-surface marker:text-amber-gold">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-4 stack-y-1 text-[13px] leading-relaxed text-on-surface marker:text-amber-gold">{children}</ol>,
  strong: ({ children }) => <strong className="font-bold text-white">{children}</strong>,
}

async function refusal(resp: Response): Promise<string> {
  try {
    const body = await resp.json() as { detail?: unknown }
    if (typeof body.detail === 'string') return body.detail
  } catch { /* not JSON */ }
  return 'The question could not be sent.'
}

/** Reads the server's event stream, calling `onEvent` for each complete event. */
async function readEvents(resp: Response, onEvent: (e: AskEvent) => void): Promise<void> {
  if (!resp.body) return
  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''
    for (const part of parts) {
      if (part.startsWith('data: ')) onEvent(JSON.parse(part.slice(6)) as AskEvent)
    }
  }
}

function StepList({ steps, working }: { steps: Step[]; working: boolean }) {
  if (steps.length === 0 && !working) return null
  return (
    <ul className="stack-y-1 border-l border-white/10 pl-3" aria-label="Data checked">
      {steps.map((s, i) => (
        <li key={i} className="flex items-baseline gap-2 text-[11px] text-on-surface-variant">
          <span className="shrink-0">{s.ok ? 'Checked' : 'Could not check'} {s.label.toLowerCase()}</span>
          {s.detail && <span className="font-mono min-w-0 wrap-break-word">{s.detail}</span>}
        </li>
      ))}
      {working && (
        <li className="flex items-center gap-2 text-[11px] text-amber-gold">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-gold animate-pulse" aria-hidden="true" />
          {steps.length === 0 ? 'Working out what to check' : 'Reading the results'}
        </li>
      )}
    </ul>
  )
}

export function AskPanel() {
  const { askAvailable, setAskAvailable, askOpen, setAskOpen, wallMode } = useCivicPick(
    'askAvailable', 'setAskAvailable', 'askOpen', 'setAskOpen', 'wallMode')
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [question, setQuestion] = useState('')
  const [paused, setPaused] = useState(false)
  const running = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const endRef = useRef<HTMLDivElement>(null)

  // On load, and again each time the panel opens (an admin may have paused the AI).
  useEffect(() => {
    let current = true
    fetch(`${API_BASE}/ask/status`)
      .then((r) => (r.ok ? r.json() : { enabled: false, paused: false }))
      .then((s: { enabled: boolean; paused: boolean }) => {
        if (!current) return
        setAskAvailable(s.enabled)
        setPaused(s.paused)
      })
      .catch(() => undefined)
    return () => { current = false }
  }, [askOpen, setAskAvailable])

  useEffect(() => () => running.current?.abort(), [])

  useEffect(() => {
    if (!askOpen) return
    inputRef.current?.focus()
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setAskOpen(false) }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [askOpen, setAskOpen])

  useEffect(() => {
    if (askOpen) endRef.current?.scrollIntoView({ block: 'end' })
  }, [exchanges, askOpen])

  if (!askAvailable || !askOpen || wallMode) return null

  const ask = async (text: string) => {
    const asked = text.trim()
    if (!asked || busy) return
    const id = Date.now()
    const history = exchanges.filter((x) => x.answer).slice(-REMEMBER).flatMap((x) => [
      { role: 'user', content: x.question },
      { role: 'assistant', content: (x.answer ?? '').slice(0, 4000) },
    ])
    const update = (change: (x: Exchange) => Exchange) =>
      setExchanges((all) => all.map((x) => (x.id === id ? change(x) : x)))
    const controller = new AbortController()
    running.current = controller
    setExchanges((all) => [...all, { id, question: asked, steps: [] }])
    setQuestion('')
    setBusy(true)
    let finished = false
    try {
      const resp = await fetch(`${API_BASE}/ask`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: asked, history }),
        signal: controller.signal,
      })
      if (!resp.ok) throw new Error(await refusal(resp))
      await readEvents(resp, (e) => {
        if (e.type === 'lookup') {
          update((x) => ({ ...x, steps: [...x.steps, { label: e.label, detail: e.detail, ok: e.ok }] }))
        } else {
          finished = true
          update((x) => (e.type === 'answer' ? { ...x, answer: e.text } : { ...x, error: e.text }))
        }
      })
      if (!finished) throw new Error('The connection was lost before the answer arrived.')
    } catch (err) {
      const message = controller.signal.aborted ? 'Stopped.'
        : err instanceof TypeError ? 'Vertex could not be reached.'
        : err instanceof Error ? err.message : 'Something went wrong.'
      update((x) => ({ ...x, error: message }))
    } finally {
      if (running.current === controller) running.current = null
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void ask(question)
  }

  return (
    <section
      className="fixed inset-0 lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[440px] z-60 pt-safe-chrome pb-safe bg-onyx-deep lg:border-l border-white/10 shadow-[0_0_80px_rgba(0,0,0,0.8)] flex flex-col"
      role="dialog"
      aria-label="Ask Vertex"
    >
      <header className="flex items-center gap-3 px-4 py-3 border-b border-amber-gold-muted shrink-0">
        <span className="ms text-[20px] leading-none text-amber-gold" aria-hidden="true">chat</span>
        <h2 className="font-bold text-[15px] lg:text-sm uppercase tracking-tight text-on-surface">Ask Vertex</h2>
        {exchanges.length > 0 && !busy && (
          <button
            type="button"
            onClick={() => setExchanges([])}
            className="ml-auto label-caps text-[11px] hover:text-amber-gold transition-colors p-1 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
          >
            Clear
          </button>
        )}
        <button
          type="button"
          onClick={() => setAskOpen(false)}
          className={`${exchanges.length > 0 && !busy ? '' : 'ml-auto'} w-9 h-9 flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold`}
          aria-label="Close"
        >
          <span className="ms text-[20px]">close</span>
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 stack-y-6" aria-live="polite">
        {exchanges.length === 0 && (
          <div className="stack-y-4">
            <p className="text-[13px] leading-relaxed text-on-surface-variant">
              Ask about incidents, roads, weather, aircraft, ships, radio calls or news. Vertex looks it up in its own data.
            </p>
            <div className="stack-y-2">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={paused}
                  onClick={() => void ask(example)}
                  className="block w-full text-left px-3 py-2.5 text-[13px] text-on-surface border border-white/10 bg-surface-container/40 hover:border-amber-gold/60 disabled:opacity-40 transition-colors focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}

        {exchanges.map((x) => (
          <article key={x.id} className="stack-y-3">
            <h3 className="text-[14px] font-semibold leading-snug text-white wrap-break-word">{x.question}</h3>
            <StepList steps={x.steps} working={!x.answer && !x.error} />
            {x.answer && (
              <div className="stack-y-2 wrap-break-word">
                <ReactMarkdown components={ANSWER_MD} allowedElements={ALLOWED} unwrapDisallowed>{x.answer}</ReactMarkdown>
              </div>
            )}
            {x.error && <p className="text-[13px] text-amber-gold" role="alert">{x.error}</p>}
          </article>
        ))}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="shrink-0 border-t border-white/10 p-4 stack-y-2">
        {paused && <p className="text-[12px] text-amber-gold">AI features are paused by an administrator.</p>}
        <div className="flex items-end gap-2">
          <label className="flex-1 min-w-0">
            <span className="sr-only">Your question</span>
            <textarea
              ref={inputRef}
              rows={2}
              value={question}
              maxLength={MAX_QUESTION}
              disabled={paused}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void ask(question)
                }
              }}
              placeholder={exchanges.length > 0 ? 'Ask a follow-up' : 'Type a question'}
              className="tactical-input resize-none text-[16px] lg:text-[13px]"
            />
          </label>
          {busy
            ? <button type="button" onClick={() => running.current?.abort()} className="btn-ghost shrink-0">Stop</button>
            : <button type="submit" disabled={paused || !question.trim()} className="btn-primary shrink-0 disabled:opacity-40">Ask</button>}
        </div>
        <p className="text-[11px] leading-snug text-on-surface-variant">
          Answers are written by AI and can be wrong. In an emergency, follow official instructions.
        </p>
      </form>
    </section>
  )
}
