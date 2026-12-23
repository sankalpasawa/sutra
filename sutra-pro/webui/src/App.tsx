import type { ReactElement } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { StandardLayout } from './components/shell/StandardLayout'
import { RouteErrorBoundary } from './components/RouteErrorBoundary'
import { StartScreen } from './screens/StartScreen'
import { ProjectScreen } from './screens/ProjectScreen'
import { TeamScreen } from './screens/TeamScreen'
import { VaultScreen } from './screens/VaultScreen'
import { LibraryScreen } from './screens/LibraryScreen'
import { NewProjectScreen } from './screens/NewProjectScreen'
import { AgentOrgScreen } from './screens/AgentOrgScreen'
import { AttentionScreen } from './screens/AttentionScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { DiagnosticsScreen } from './screens/settings/diagnostics/DiagnosticsScreen'
import { LogsScreen } from './screens/LogsScreen'
import { WorkScreen } from './screens/WorkScreen'
import { RecipesScreen } from './screens/RecipesScreen'
import { RawChatScreen } from './screens/RawChatScreen'
import { ChatPage } from './components/chat/ChatPage'

/** Each screen is wrapped so one render error shows a recoverable message instead
 *  of black-screening the whole app — the shell (the sidebar) stays usable. */
const guard = (el: ReactElement): ReactElement => <RouteErrorBoundary>{el}</RouteErrorBoundary>

export default function App(): ReactElement {
  return (
    <Routes>
      <Route element={<StandardLayout />}>
        <Route index element={guard(<StartScreen />)} />
        <Route path="attention" element={guard(<AttentionScreen />)} />
        <Route path="agent-org" element={guard(<AgentOrgScreen />)} />
        <Route path="library" element={guard(<LibraryScreen />)} />
        <Route path="new" element={guard(<NewProjectScreen />)} />
        <Route path="project/:id" element={guard(<ProjectScreen />)} />
        <Route path="team/:deptId" element={guard(<TeamScreen />)} />
        <Route path="settings" element={guard(<SettingsScreen />)} />
        <Route path="settings/diagnostics" element={guard(<DiagnosticsScreen />)} />
        <Route path="logs" element={guard(<LogsScreen />)} />
        <Route path="work" element={guard(<WorkScreen />)} />
        <Route path="recipes" element={guard(<RecipesScreen />)} />
        <Route path="raw" element={guard(<RawChatScreen />)} />
        <Route path="chat/:sid" element={guard(<ChatPage />)} />
        <Route path="vault" element={guard(<VaultScreen />)} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
