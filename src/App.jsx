import { useEffect, useState } from 'react'
import ConfigError from './components/ConfigError.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import LoginScreen from './components/LoginScreen.jsx'
import LogsPanel from './components/LogsPanel.jsx'
import Workspace from './components/Workspace.jsx'
import { configProblems, getSession, onAuthChange } from './lib/db.js'
import { logError } from './lib/logger.js'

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
        <div className="footer-left" id="footer-left" />
        <div className="footer-right">
          <div className="footer-quota" id="footer-quota" />
          <LogsPanel />
        </div>
      </footer>
    </div>
  )
}
