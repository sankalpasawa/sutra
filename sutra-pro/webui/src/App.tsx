import { lazy, Suspense, type ReactElement } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { StandardLayout } from './components/shell/StandardLayout'
import { Waiting } from './components/ui/States'
import { RouteErrorBoundary } from './components/RouteErrorBoundary'
import { StartScreen } from './screens/StartScreen'

// Start opens with the app; every other page is fetched when it is first opened (D896).
const ProjectScreen = lazy(() => import('./screens/ProjectScreen').then((m) => ({ default: m.ProjectScreen })))
const TeamScreen = lazy(() => import('./screens/TeamScreen').then((m) => ({ default: m.TeamScreen })))
const TeamKnows = lazy(() => import('./screens/team/knows/KnowsPage').then((m) => ({ default: m.TeamKnows })))
const VaultScreen = lazy(() => import('./screens/VaultScreen').then((m) => ({ default: m.VaultScreen })))
const LibraryScreen = lazy(() => import('./screens/LibraryScreen').then((m) => ({ default: m.LibraryScreen })))
const NewProjectScreen = lazy(() => import('./screens/NewProjectScreen').then((m) => ({ default: m.NewProjectScreen })))
const AgentOrgScreen = lazy(() => import('./screens/AgentOrgScreen').then((m) => ({ default: m.AgentOrgScreen })))
const AttentionScreen = lazy(() => import('./screens/AttentionScreen').then((m) => ({ default: m.AttentionScreen })))
const SettingsScreen = lazy(() => import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })))
const ReportsScreen = lazy(() => import('./screens/ReportsScreen').then((m) => ({ default: m.ReportsScreen })))
const LogsScreen = lazy(() => import('./screens/LogsScreen').then((m) => ({ default: m.LogsScreen })))
const WorkScreen = lazy(() => import('./screens/WorkScreen').then((m) => ({ default: m.WorkScreen })))
const RecipesScreen = lazy(() => import('./screens/RecipesScreen').then((m) => ({ default: m.RecipesScreen })))
const RawChatScreen = lazy(() => import('./screens/RawChatScreen').then((m) => ({ default: m.RawChatScreen })))
const ChatPage = lazy(() => import('./components/chat/ChatPage').then((m) => ({ default: m.ChatPage })))

/** Each screen is wrapped so one render error shows a recoverable message instead
 *  of black-screening the whole app — the shell (the sidebar) stays usable. A page
 *  that is still being fetched after a moment shows its grey bars. */
const guard = (el: ReactElement): ReactElement => (
  <RouteErrorBoundary>
    <Suspense fallback={<div className="k-coming"><Waiting label="The page is being opened" /></div>}>{el}</Suspense>
  </RouteErrorBoundary>
)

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
        <Route path="team/:deptId/knows" element={guard(<TeamKnows />)} />
        <Route path="settings" element={guard(<SettingsScreen />)} />
        <Route path="settings/diagnostics" element={guard(<ReportsScreen />)} />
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
