import type { Route } from '../lib/router'
import { useEffect, useState } from 'react'
import { getBackupStatus, onBackupStatus } from '../lib/videoBackup'
import { clearLocalData, flush, getSyncStatus, onSyncStatus, type SyncStatus } from '../lib/sync'
import { Icon, Logo } from './Icon'

function useSyncStatus() {
  const [s, setS] = useState<SyncStatus>(getSyncStatus)
  useEffect(() => onSyncStatus(setS), [])
  return s
}

function SyncBadge() {
  const s = useSyncStatus()
  const [b, setB] = useState(getBackupStatus)
  useEffect(() => onBackupStatus(setB), [])
  const n = s.pending
  const changes = `${n} Änderung${n === 1 ? '' : 'en'}`
  const [cls, icon, tip] = !s.online
    ? ['warn', 'cloudOff', n ? `Offline – ${changes} auf diesem Gerät gespeichert. Werden hochgeladen, sobald wieder Internet da ist.` : 'Offline – alles auf diesem Gerät verfügbar. Änderungen werden später hochgeladen.']
    : s.error
      ? ['err', 'cloudUp', `Hochladen nach Dropbox klappt gerade nicht (${changes} warten). Klicken zum erneut Versuchen.`]
      : b.current
        ? ['busy', 'cloudUp', `Video „${b.current}“ wird in Dropbox gesichert … ${Math.round(b.progress * 100)} %${b.waiting > 1 ? ` (noch ${b.waiting - 1} weitere)` : ''}. Bitte Matchframe offen lassen.`]
        : n || s.syncing
        ? ['busy', 'cloudUp', `Wird nach Dropbox hochgeladen … (${changes})`]
        : ['ok', 'cloud', 'Alles in Dropbox gespeichert']
  return (
    <button className={'rail-btn sync-badge ' + cls} data-tip={tip} aria-label={tip} onClick={() => void flush()}>
      <Icon name={icon} />
      {n > 0 && <span className="sync-count">{n > 99 ? '99+' : n}</span>}
    </button>
  )
}

const items: { href: string; label: string; icon: string; match: (r: Route) => boolean; soon?: string }[] = [
  { href: '#/projekte', label: 'Projekte', icon: 'projects', match: (r) => r.name === 'projekte' || r.name === 'projekt' },
  { href: '#/boards', label: 'Tagging-Boards', icon: 'boards', match: (r) => r.name === 'boards' },
  { href: '#/szenen', label: 'Szenen', icon: 'scenes', match: (r) => r.name === 'szenen' },
  { href: '#/kader', label: 'Kader', icon: 'squad', match: (r) => r.name === 'kader' },
]

/** Schmale Symbolleiste – Namen erscheinen beim Darüberfahren. */
export function Sidebar({ route, account, onDisconnect }: { route: Route; account: string | null; onDisconnect: () => void }) {
  return (
    <nav className="sidebar rail" aria-label="Hauptnavigation">
      <a href="#/projekte" className="brand" data-tip="Matchframe" aria-label="Matchframe">
        <Logo />
      </a>
      <ul className="nav">
        {items.map((it) => {
          const active = it.match(route)
          return (
            <li key={it.href}>
              <a href={it.href} className={(active ? 'active ' : '') + (it.soon ? 'is-soon' : '')} aria-current={active ? 'page' : undefined} data-tip={it.label} aria-label={it.label}>
                <Icon name={it.icon} />
              </a>
            </li>
          )
        })}
      </ul>
      <ul className="nav rail-foot">
        <li>
          <SyncBadge />
        </li>
        <li>
          <a href="#/speicher" className={route.name === 'speicher' ? 'active' : undefined} data-tip="Lokale Videos" aria-label="Lokale Videos">
            <Icon name="video" />
          </a>
        </li>
        <li>
          <a href="#/technik" className={route.name === 'technik' ? 'active' : undefined} data-tip="Technik-Test" aria-label="Technik-Test">
            <Icon name="settings" />
          </a>
        </li>
        <li>
          <button className="rail-btn" onClick={async () => {
              const n = getSyncStatus().pending
              const msg = n
                ? `Achtung: ${n} Änderung${n === 1 ? ' ist' : 'en sind'} noch nicht in Dropbox hochgeladen und gehen beim Abmelden verloren.\n\nTrotzdem abmelden?`
                : 'Von Dropbox abmelden?\n\nDie Daten bleiben in deiner Dropbox, lokale Videos bleiben auf diesem Gerät.'
              if (!window.confirm(msg)) return
              await clearLocalData()
              onDisconnect()
            }} data-tip={`Dropbox verbunden${account ? ' – ' + account : ''} · Abmelden`} aria-label="Dropbox abmelden">
            <Icon name="dropbox" />
            <span className="dot rail-dot" />
          </button>
        </li>
      </ul>
    </nav>
  )
}
