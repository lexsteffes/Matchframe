import { useEffect, useState } from 'react'
import { Sidebar } from './components/Sidebar'
import * as dbx from './lib/dropbox'
import { startSync } from './lib/sync'
import { startBackups } from './lib/videoBackup'
import { useRoute } from './lib/router'
import { AnalyseView } from './views/AnalyseView'
import { ConnectView } from './views/ConnectView'
import { KaderView } from './views/KaderView'
import { Placeholder } from './views/Placeholder'
import { ProjectsView } from './views/ProjectsView'
import { StorageView } from './views/StorageView'
import { BoardsView } from './views/BoardsView'
import { ScenesView } from './views/ScenesView'
import TechTest from './views/TechTest'

export default function App() {
  const route = useRoute()
  const [connected, setConnected] = useState(dbx.isConnected())
  const [account, setAccount] = useState<string | null>(() => localStorage.getItem('mf.account'))
  const [loginError, setLoginError] = useState<string | null>(null)
  const [finishingLogin, setFinishingLogin] = useState(() => new URL(window.location.href).searchParams.has('code'))

  useEffect(() => {
    ;(async () => {
      try {
        if (await dbx.completeLoginFromUrl()) setConnected(true)
      } catch (e) {
        setLoginError((e as Error).message)
      } finally {
        setFinishingLogin(false)
      }
      if (dbx.isConnected()) {
        startSync()
        startBackups()
        dbx
          .accountName()
          .then((name) => {
            setAccount(name)
            localStorage.setItem('mf.account', name)
          })
          .catch(() => setConnected(dbx.isConnected()))
      }
    })()
  }, [])

  if (finishingLogin) return <div className="center-screen muted">Verbinde mit Dropbox …</div>
  if (!connected) return <ConnectView error={loginError} onConnected={() => window.location.reload()} />

  const disconnect = () => {
    dbx.disconnect()
    setConnected(false)
    setAccount(null)
  }

  return (
    <div className="shell">
      <Sidebar route={route} account={account} onDisconnect={disconnect} />
      <main className="content">
        {route.name === 'projekte' && <ProjectsView />}
        {route.name === 'projekt' && <AnalyseView key={route.id} projectId={route.id} />}
        {route.name === 'kader' && <KaderView />}
        {route.name === 'technik' && <TechTest />}
        {route.name === 'speicher' && <StorageView />}
        {route.name === 'boards' && <BoardsView />}
        {route.name === 'szenen' && <ScenesView key={route.projectId ?? 'alle'} projectId={route.projectId} />}
        {route.name === 'bald' && <Placeholder what={route.what} />}
      </main>
    </div>
  )
}
