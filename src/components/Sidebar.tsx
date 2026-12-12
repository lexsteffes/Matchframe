import type { Route } from '../lib/router'
import { Icon, Logo } from './Icon'

const items: { href: string; label: string; icon: string; match: (r: Route) => boolean; soon?: string }[] = [
  { href: '#/projekte', label: 'Projekte', icon: 'projects', match: (r) => r.name === 'projekte' || r.name === 'projekt' },
  { href: '#/boards', label: 'Tagging-Boards', icon: 'boards', match: (r) => r.name === 'bald' && r.what === 'boards', soon: 'M2' },
  { href: '#/szenen', label: 'Szenen', icon: 'scenes', match: (r) => r.name === 'bald' && r.what === 'szenen', soon: 'M3' },
  { href: '#/editor', label: 'Clip-Editor', icon: 'editor', match: (r) => r.name === 'bald' && r.what === 'editor', soon: 'M4' },
  { href: '#/export', label: 'Export', icon: 'export', match: (r) => r.name === 'bald' && r.what === 'export', soon: 'M5' },
  { href: '#/kader', label: 'Kader', icon: 'squad', match: (r) => r.name === 'kader' },
]

export function Sidebar({ route, account, onDisconnect }: { route: Route; account: string | null; onDisconnect: () => void }) {
  return (
    <nav className="sidebar" aria-label="Hauptnavigation">
      <a href="#/projekte" className="brand">
        <Logo />
        <span>Matchframe</span>
      </a>
      <ul className="nav">
        {items.map((it) => {
          const active = it.match(route)
          return (
            <li key={it.href}>
              <a href={it.href} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}>
                <Icon name={it.icon} />
                <span>{it.label}</span>
                {it.soon && <span className="soon">{it.soon}</span>}
              </a>
            </li>
          )
        })}
      </ul>
      <div className="sidebar-foot">
        <div className="conn">
          <span className="dot" />
          <div>
            <div className="conn-title">Dropbox verbunden</div>
            {account && <div className="conn-sub">{account}</div>}
          </div>
        </div>
        <div className="foot-links">
          <a href="#/speicher" className={route.name === 'speicher' ? 'active' : undefined}>
            Lokale Videos
          </a>
          <a href="#/technik" className={route.name === 'technik' ? 'active' : undefined}>
            Technik-Test
          </a>
          <button className="link" onClick={onDisconnect}>
            Abmelden
          </button>
        </div>
      </div>
    </nav>
  )
}
