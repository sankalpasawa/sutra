import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { initTheme } from './lib/theme'
import { Movement } from './motion/Movement'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/tokens-old.css'
import './styles/base.css'
import './styles/kit.css'
import './styles/components.css'
import './styles/shell.css'
import './styles/screens.css'
import './styles/library.css'
import './styles/project.css'
import './styles/graph.css'
import './styles/vault.css'
import './styles/attention.css'
import './styles/settings.css'
import './styles/project-extras.css'
import './styles/start-extras.css'
import './styles/a11y.css'
import './styles/layout.css'

initTheme()

const root = document.getElementById('root')
if (!root) throw new Error('Sutra Pro webui: #root element not found')

// HashRouter: the Electron/FastAPI server answers one page and 404s unknown
// paths, so client routes live in the fragment (/#/project/123) and need no
// server-side route config. See webui/README.md "Serving".
// Movement makes every Framer animation follow the pick in Settings, Look (or the
// computer's prefers-reduced-motion): transforms dropped, opacity kept.
createRoot(root).render(
  <StrictMode>
    <Movement>
      <HashRouter>
        <App />
      </HashRouter>
    </Movement>
  </StrictMode>,
)
