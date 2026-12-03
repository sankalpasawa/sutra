import type { ReactElement } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { StandardLayout } from './components/shell/StandardLayout'
import { VaultLayout } from './components/shell/VaultLayout'
import { StartScreen } from './screens/StartScreen'
import { ProjectScreen } from './screens/ProjectScreen'
import { VaultScreen } from './screens/VaultScreen'
import { LibraryScreen } from './screens/LibraryScreen'
import { NewProjectScreen } from './screens/NewProjectScreen'
import { AgentOrgScreen } from './screens/AgentOrgScreen'
import { AttentionScreen } from './screens/AttentionScreen'
import { SettingsScreen } from './screens/SettingsScreen'

export default function App(): ReactElement {
  return (
    <Routes>
      <Route element={<StandardLayout />}>
        <Route index element={<StartScreen />} />
        <Route path="attention" element={<AttentionScreen />} />
        <Route path="agent-org" element={<AgentOrgScreen />} />
        <Route path="library" element={<LibraryScreen />} />
        <Route path="new" element={<NewProjectScreen />} />
        <Route path="project/:id" element={<ProjectScreen />} />
        <Route path="settings" element={<SettingsScreen />} />
      </Route>
      <Route element={<VaultLayout />}>
        <Route path="vault" element={<VaultScreen />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
