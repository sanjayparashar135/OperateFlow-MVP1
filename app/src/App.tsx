import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/layout/AppShell'
import { ModuleUnavailable } from './components/layout/ModuleUnavailable'
import { DashboardPage } from './pages/DashboardPage'

function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="intake" element={<ModuleUnavailable path="/intake" />} />
        <Route
          path="requests"
          element={<ModuleUnavailable path="/requests" />}
        />
        <Route
          path="architect"
          element={<ModuleUnavailable path="/architect" />}
        />
        <Route
          path="observability"
          element={<ModuleUnavailable path="/observability" />}
        />
        <Route
          path="administration"
          element={<ModuleUnavailable path="/administration" />}
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  )
}

export default App
