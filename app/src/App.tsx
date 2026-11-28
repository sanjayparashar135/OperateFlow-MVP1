import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from './components/auth/RequireAuth'
import { AppShell } from './components/layout/AppShell'
import { AuthProvider } from './context/AuthContext'
import { AdministrationPage } from './pages/AdministrationPage'
import { ArchitectRequestPage } from './pages/ArchitectRequestPage'
import { ArchitectWorkbenchPage } from './pages/ArchitectWorkbenchPage'
import { DashboardPage } from './pages/DashboardPage'
import { IntakePage } from './pages/IntakePage'
import { LandingPage } from './pages/LandingPage'
import { LoginPage } from './pages/LoginPage'
import { ObservabilityPage } from './pages/ObservabilityPage'
import { RequestDetailPage } from './pages/RequestDetailPage'
import { RequestsPage } from './pages/RequestsPage'

function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="intake" element={<IntakePage />} />
            <Route path="intake/:requestId" element={<IntakePage />} />
            <Route path="requests" element={<RequestsPage />} />
            <Route path="requests/:requestId" element={<RequestDetailPage />} />
            <Route path="architect" element={<ArchitectWorkbenchPage />} />
            <Route
              path="architect/:requestId"
              element={<ArchitectRequestPage />}
            />
            <Route path="administration" element={<AdministrationPage />} />
            <Route path="observability" element={<ObservabilityPage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  )
}

export default App
