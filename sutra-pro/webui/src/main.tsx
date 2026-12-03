import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { initTheme } from './lib/theme'
import './styles/tokens.css'
import './styles/base.css'
import './styles/shell.css'
import './styles/screens.css'

initTheme()

const root = document.getElementById('root')
if (!root) throw new Error('Sutra Pro webui: #root element not found')

// HashRouter: the Electron/FastAPI server answers one page and 404s unknown
// paths, so client routes live in the fragment (/#/project/123) and need no
// server-side route config. See webui/README.md "Serving".
createRoot(root).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
)
