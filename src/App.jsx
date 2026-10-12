import { useEffect, useState } from 'react'
import ChannelsTable from './components/ChannelsTable.jsx'
import ConfigError from './components/ConfigError.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import LoginScreen from './components/LoginScreen.jsx'
import LogsPanel from './components/LogsPanel.jsx'
import SettingsModal from './components/SettingsModal.jsx'
import Toolbar from './components/Toolbar.jsx'
import { useSettings } from './hooks/useSettings.js'
import { configProblems, getSession, onAuthChange } from './lib/db.js'
import { DEMO_MODE, DEMO_ROWS } from './lib/demo.js'
import { logError } from './lib/logger.js'

function Workspace() {
  const s = useSettings()
  const [settingsOpen, setSettingsOpen] = useState(false)

  if (!s.ready) return <div className="center muted">Загрузка…</div>

  const rows = DEMO_MODE ? DEMO_ROWS : []
  return (
    <div className="workspace">
      <Toolbar demo={DEMO_MODE} onOpenSettings={() => setSettingsOpen(true)} />
      <ChannelsTable
        rows={rows}
        columns={s.columns}
        deltaVisible={s.deltaVisible}
        onToggleDelta={s.toggleDelta}
        onResize={s.setWidth}
        onMove={s.moveColumn}
      />
      {settingsOpen && (
        <SettingsModal
          columns={s.columns}
          onToggle={s.toggleVisible}
          onReset={s.resetColumns}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  )
}

export default function App() {
  const hasConfigError = configProblems.length > 0
  const [phase, setPhase] = useState(hasConfigError ? 'config' : 'boot') // boot | login | app
  const [userId, setUserId] = useState(null)

  useEffect(() => {
    if (hasConfigError) {
      configProblems.forEach((p) => logError('config', p))
      return
    }
    let alive = true
    const apply = (session) => {
      setUserId(session?.user?.id ?? null)
      setPhase(session ? 'app' : 'login')
    }
    getSession()
      .then((session) => alive && apply(session))
      .catch(() => alive && apply(null))
    const off = onAuthChange((_event, session) => alive && apply(session))
    return () => {
      alive = false
      off()
    }
  }, [hasConfigError])

  let content
  if (phase === 'config') content = <ConfigError problems={configProblems} />
  else if (phase === 'boot') content = <div className="center muted">Загрузка…</div>
  else if (phase === 'login') content = <LoginScreen />
  else content = <Workspace key={userId} />

  return (
    <div className="shell">
      <main className="shell-main">
        <ErrorBoundary>{content}</ErrorBoundary>
      </main>
      <footer className="footer">
        <div className="footer-left" />
        <LogsPanel />
      </footer>
    </div>
  )
}
