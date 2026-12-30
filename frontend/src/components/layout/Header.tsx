import { useState, useRef, useEffect } from 'react'
import { SystemEvent, NavTab, useCivicPick } from '../../store'
import { exportDashboardSnapshot } from '../../snapshotExport'
import { EnvChips } from './EnvBar'

const TABS: { id: NavTab; label: string; icon: string }[] = [
  { id: 'dashboard',      label: 'Dashboard',      icon: 'space_dashboard' },
  { id: 'safety',         label: 'Map',            icon: 'map'             },
  { id: 'incidents',      label: 'Incidents',      icon: 'report'          },
  { id: 'infrastructure', label: 'Infrastructure', icon: 'traffic'         },
  { id: 'environment',    label: 'Environment',    icon: 'eco'             },
  { id: 'comms',          label: 'Comms',          icon: 'forum'           },
  { id: 'flightlog',      label: 'Flight Log',     icon: 'flight'          },
  { id: 'intel',          label: 'News',           icon: 'newspaper'       },
]

function NotificationsDropdown({ events, onClose }: { events: SystemEvent[]; onClose: () => void }) {
  const severityColor = (s: string) => {
    if (s === 'critical' || s === 'high') return 'text-red-emergency'
    if (s === 'medium') return 'text-amber-gold'
    return 'text-on-surface-variant'
  }

  return (
    <div
      className="absolute right-0 top-full mt-2 w-[min(20rem,calc(100vw-1.5rem))] bg-onyx-deep border border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.6)] z-50"
      role="menu"
      aria-label="Recent events"
    >
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/10">
        <span className="font-bold text-[11px] tracking-[0.2em] uppercase text-amber-gold">EVENTS</span>
        <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface transition-colors p-0.5 focus:outline-hidden" aria-label="Close">
          <span className="ms text-[16px]">close</span>
        </button>
      </div>
      <div className="max-h-80 overflow-y-auto">
        {events.length === 0 ? (
          <div className="px-4 py-4 text-[11px] text-on-surface-variant uppercase tracking-wide">No events yet</div>
        ) : (
          [...events].reverse().map((ev) => (
            <div key={ev.event_id} className="px-4 py-2.5 border-b border-white/5 hover:bg-surface-container transition-colors">
              <div className={`font-bold text-[11px] tracking-widest uppercase ${severityColor(ev.severity)}`}>{ev.event_type.replace(/_/g, ' ')}</div>
              <div className="text-[11px] text-on-surface mt-0.5">{ev.summary}</div>
              <div className="font-mono text-[11px] text-on-surface-variant mt-0.5">{new Date(ev.ts).toLocaleTimeString()}</div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

/** `flush`: no background of its own — the phone top bar (App.tsx) paints
    one surface behind the header and the space under the status bar. */
export function Header({ flush = false }: { flush?: boolean } = {}) {
  const { activeTab, setActiveTab, setWallMode, mode, setSettingsOpen, setHelpOpen, systemEvents, askAvailable, askOpen, setAskOpen } = useCivicPick('activeTab', 'setActiveTab', 'setWallMode', 'mode', 'setSettingsOpen', 'setHelpOpen', 'systemEvents', 'askAvailable', 'askOpen', 'setAskOpen')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const notifRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!notificationsOpen) return
    const handler = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [notificationsOpen])

  return (
    <header
      className={`
        border-b flex justify-between items-center gap-2 lg:gap-4 w-full px-3 sm:px-4 lg:px-5 h-12 lg:h-14 shrink-0
        transition-all duration-300 relative overflow-visible z-50
        ${flush
          ? (mode === 'critical' ? 'border-red-emergency/20' : 'border-white/6')
          : mode === 'critical'
            ? 'bg-red-emergency/10 border-red-emergency/25 backdrop-blur-xl shadow-[0_4px_30px_rgba(0,0,0,0.5)]'
            : 'bg-white/4 border-white/8 backdrop-blur-xl shadow-[0_4px_30px_rgba(0,0,0,0.5)]'}
      `}
    >
      {/* Glass reflection effect */}
      {!flush && <div className="absolute inset-0 bg-linear-to-b from-white/7 to-transparent pointer-events-none" />}

      {/* Amber gradient underline */}
      {mode !== 'critical' && (
        <div
          className="absolute left-0 right-0 -bottom-px h-px pointer-events-none"
          style={{ background: 'linear-gradient(90deg, transparent, #FFB800 20%, #FFB800 80%, transparent)', opacity: 0.35 }}
          aria-hidden="true"
        />
      )}

      {/* Brand lockup — canonical Scope mark (Direction 07) + wordmark */}
      <button
        type="button"
        onClick={() => setActiveTab(window.innerWidth >= 1024 ? 'dashboard' : 'safety')}
        className="flex items-center gap-2 lg:gap-2.5 shrink-0 select-none relative z-10 opacity-95 hover:opacity-100 transition-opacity focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
        aria-label="Vertex home"
        title="Return to Dashboard"
      >
        <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true" className="w-5 h-5 lg:w-6 lg:h-6 shrink-0 text-white">
          <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square">
            <path d="M2 8 V2 H8"/>
            <path d="M24 2 H30 V8"/>
            <path d="M30 24 V30 H24"/>
            <path d="M8 30 H2 V24"/>
          </g>
          <polygon points="16,7 25,16 16,25 7,16" fill="none" stroke="currentColor" strokeWidth="2"/>
          <rect x="14" y="14" width="4" height="4" fill="#FFB800"/>
        </svg>
        <span className="hidden min-[380px]:inline lg:hidden font-black text-[11px] tracking-[0.2em] uppercase text-amber-gold leading-none">
          VERTEX
        </span>
        <span className="hidden lg:inline text-[15px] font-black tracking-wider text-white uppercase leading-none">
          VERTEX
        </span>
      </button>

      {/* Desktop navigation tabs — single-line, horizontally scrollable if viewport narrows */}
      <nav
        className="hidden lg:flex items-center gap-2.5 xl:gap-3 2xl:gap-4 h-full min-w-0 flex-1 overflow-x-auto no-scrollbar relative z-10 border-l border-white/10 pl-3 2xl:pl-4"
        aria-label="Main navigation"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`${activeTab === tab.id ? 'nav-link-active' : 'nav-link'} whitespace-nowrap shrink-0`}
            aria-current={activeTab === tab.id ? 'page' : undefined}
          >
            <span
              className="ms text-[14px] mr-1 2xl:mr-1.5 leading-none hidden xl:inline"
              aria-hidden="true"
            >
              {tab.icon}
            </span>
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Mobile conditions summary */}
      <div className="lg:hidden flex-1 min-w-0 flex justify-center relative z-10">
        <EnvChips variant="mobile" />
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-1.5 sm:gap-2 text-on-surface-variant relative z-10 shrink-0">
        {/* Desktop compact environmental readout chip (replaces EnvBar) */}
        <div className="hidden lg:flex items-center mr-1">
          <EnvChips variant="desktop" />
        </div>

        {/* Icon buttons */}
        <div className="flex items-center gap-1 sm:gap-1.5 text-on-surface-variant">
          {askAvailable && (
            <button
              onClick={() => setAskOpen(!askOpen)}
              className={`hidden lg:block hover:text-amber-gold transition-colors p-2 lg:p-1 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold ${askOpen ? 'text-amber-gold' : ''}`}
              aria-label="Ask Vertex"
              aria-expanded={askOpen}
              title="Ask Vertex a question"
            >
              <span className="ms text-[18px]">chat</span>
            </button>
          )}
          <div className="relative" ref={notifRef}>
            <button
              onClick={() => setNotificationsOpen((o) => !o)}
              className={`hover:text-amber-gold transition-colors p-2 lg:p-1 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold relative ${notificationsOpen ? 'text-amber-gold' : ''}`}
              aria-label={`Notifications${systemEvents.length > 0 ? ` (${systemEvents.length})` : ''}`}
              aria-expanded={notificationsOpen}
            >
              <span className="ms text-[18px]">notifications</span>
              {systemEvents.length > 0 && (
                <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-red-emergency" aria-hidden="true" />
              )}
            </button>
            {notificationsOpen && (
              <NotificationsDropdown events={systemEvents} onClose={() => setNotificationsOpen(false)} />
            )}
          </div>
          <button
            onClick={() => setWallMode(true)}
            className="hidden lg:block hover:text-amber-gold transition-colors p-2 lg:p-1 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
            aria-label="Wall Display Mode"
            title="Wall Display mode (Esc to exit)"
          >
            <span className="ms text-[18px]">fullscreen</span>
          </button>
          <button
            onClick={() => exportDashboardSnapshot()}
            className="hidden lg:block hover:text-amber-gold transition-colors p-2 lg:p-1 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
            aria-label="Export snapshot"
            title="Export map snapshot"
          >
            <span className="ms text-[18px]">photo_camera</span>
          </button>
          <button
            onClick={() => setHelpOpen(true)}
            className="hidden lg:block hover:text-amber-gold transition-colors p-2 lg:p-1 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
            aria-label="Documentation"
            title="Documentation"
          >
            <span className="ms text-[18px]">help_outline</span>
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="hover:text-amber-gold transition-colors p-2 lg:p-1 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
            aria-label="Settings"
          >
            <span className="ms text-[18px]">settings</span>
          </button>
        </div>
      </div>
    </header>
  )
}
