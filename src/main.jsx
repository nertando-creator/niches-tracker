import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles/tokens.css'
import './styles/app.css'
import App from './App.jsx'
import { installGlobalHandlers, logInfo } from './lib/logger.js'
import { APP_VERSION } from './lib/version.js'

installGlobalHandlers()
logInfo('app', `Niches Tracker ${APP_VERSION} запущен`)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
