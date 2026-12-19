import { useEffect } from 'react'
import { useCivicPick } from '../../store'
import { GeofencePanel } from './GeofencePanel'

export function GeofenceController() {
  const { activeMapDrawer, setActiveMapDrawer } = useCivicPick('activeMapDrawer', 'setActiveMapDrawer')
  const open = activeMapDrawer === 'zones'

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setActiveMapDrawer(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, setActiveMapDrawer])

  return (
    <div className="relative">
      {/* Trigger button */}
      <button
        onClick={() => setActiveMapDrawer(open ? null : 'zones')}
        className={`
          relative flex items-center gap-2 px-3 py-2
          hud-panel border border-amber-gold-muted text-[11px] font-mono uppercase tracking-widest shadow-2xl
          hover:border-amber-gold/60 transition-colors focus:outline-hidden
          ${open ? 'text-amber-gold border-amber-gold' : 'text-on-surface-variant'}
        `}
        aria-expanded={open}
        title="Geofence Zones Editor"
      >
        <span className="ms text-[16px] leading-none">pentagon</span>
        ZONES
      </button>

      {/* Editor Panel — shares the unified right Map Inspector slot */}
      {open && (
        <div
          role="dialog"
          aria-label="Geofence Editor"
          className="fixed inset-x-2 bottom-[calc(7.25rem+env(safe-area-inset-bottom))] lg:bottom-auto lg:inset-x-auto lg:top-[calc(var(--chrome-top)+5.5rem)] lg:right-4 z-45 lg:w-[400px] max-h-[58vh] lg:max-h-[calc(100vh-9.5rem)] overflow-y-auto hud-panel p-4 cursor-default"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <span className="ms text-[16px] text-amber-gold leading-none">pentagon</span>
              <span className="font-bold text-[11px] tracking-[0.2em] uppercase text-amber-gold">Geofence Editor</span>
            </div>
            <button
              onClick={() => setActiveMapDrawer(null)}
              className="ms text-[18px] text-on-surface-variant hover:text-on-surface leading-none p-1 focus:outline-hidden"
              title="Close editor"
              aria-label="Close geofence editor"
            >
              close
            </button>
          </div>
          <GeofencePanel />
        </div>
      )}
    </div>
  )
}
