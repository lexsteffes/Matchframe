import type { Route } from '../lib/router'
import { Icon, Logo } from './Icon'

const items: { href: string; label: string; icon: string; match: (r: Route) => boolean; soon?: string }[] = [
  { href: '#/projekte', label: 'Projekte', icon: 'projects', match: (r) => r.name === 'projekte' || r.name === 'projekt' },
  { href: '#/boards', label: 'Tagging-Boards', icon: 'boards', match: (r) => r.name === 'boards' },
  { href: '#/szenen', label: 'Szenen', icon: 'scenes', match: (r) => r.name === 'szenen' },
  { href: '#/export', label: 'Export (kommt bald)', icon: 'export', match: (r) => r.name === 'bald' && r.what === 'export', soon: 'M5' },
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
          <button className="rail-btn" onClick={() => window.confirm('Von Dropbox abmelden?') && onDisconnect()} data-tip={`Dropbox verbunden${account ? ' – ' + account : ''} · Abmelden`} aria-label="Dropbox abmelden">
            <Icon name="dropbox" />
            <span className="dot rail-dot" />
          </button>
        </li>
      </ul>
    </nav>
  )
}
