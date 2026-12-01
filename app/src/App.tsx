import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from './components/auth/RequireAuth'
import { AppShell } from './components/layout/AppShell'
import { AuthProvider } from './context/AuthContext'
import { ArchitectRequestPage } from './pages/ArchitectRequestPage'
import { ArchitectWorkbenchPage } from './pages/ArchitectWorkbenchPage'
import { DashboardPage } from './pages/DashboardPage'
import { DeliveryPlanningDetailPage } from './pages/DeliveryPlanningDetailPage'
import { DeliveryPlanningPage } from './pages/DeliveryPlanningPage'
import { DeliverySchedulePage } from './pages/DeliverySchedulePage'
import { DeliveryWorkPage } from './pages/DeliveryWorkPage'
import { EscalationsPage } from './pages/EscalationsPage'
import { ExecutionWorkspacePage } from './pages/ExecutionWorkspacePage'
import { IntakePage } from './pages/IntakePage'
import { LandingPage } from './pages/LandingPage'
import { LoginPage } from './pages/LoginPage'
import { MyAssignmentsPage } from './pages/MyAssignmentsPage'
import { OperationsWorkPage } from './pages/OperationsWorkPage'
import { ObservabilityPage } from './pages/ObservabilityPage'
import { RequestDetailPage } from './pages/RequestDetailPage'
import { RequestsPage } from './pages/RequestsPage'
import { ResourceManagementPage } from './pages/ResourceManagementPage'
import { AdminConfigPage } from './pages/admin/AdminConfigPage'
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage'
import { AdminDebuggerPage } from './pages/admin/AdminDebuggerPage'
import { AdminEvaluationRunPage } from './pages/admin/AdminEvaluationRunPage'
import { AdminEvaluationsPage } from './pages/admin/AdminEvaluationsPage'
import { AdminFeedbackPage } from './pages/admin/AdminFeedbackPage'
import { AdminHealthPage } from './pages/admin/AdminHealthPage'
import { AdminLayout } from './pages/admin/AdminLayout'
import { AdminPromptsPage } from './pages/admin/AdminPromptsPage'
import { AdminTemplatesPage } from './pages/admin/AdminTemplatesPage'
import { AdminUsersPage } from './pages/admin/AdminUsersPage'
import { AdminBackendDataPage } from './pages/admin/AdminBackendDataPage'
import { NotFoundPage } from './pages/NotFoundPage'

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
            <Route path="delivery-planning" element={<DeliveryPlanningPage />} />
            <Route
              path="delivery-planning/:flowId"
              element={<DeliveryPlanningDetailPage />}
            />
            <Route path="resources" element={<ResourceManagementPage />} />
            <Route
              path="delivery-schedule"
              element={<DeliverySchedulePage />}
            />
            <Route path="my-assignments" element={<MyAssignmentsPage />} />
            <Route
              path="my-assignments/:cycleId"
              element={<ExecutionWorkspacePage mode="developer" />}
            />
            <Route path="delivery-work" element={<DeliveryWorkPage />} />
            <Route path="escalations" element={<EscalationsPage />} />
            <Route
              path="escalations/:escalationId"
              element={<EscalationsPage />}
            />
            <Route path="operations-work" element={<OperationsWorkPage />} />
            <Route
              path="operations-work/:cycleId"
              element={<ExecutionWorkspacePage mode="operations" />}
            />
            <Route path="admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="observability" element={<ObservabilityPage />} />
              <Route path="debugger" element={<AdminDebuggerPage />} />
              <Route path="evaluations" element={<AdminEvaluationsPage />} />
              <Route
                path="evaluations/:runId"
                element={<AdminEvaluationRunPage />}
              />
              <Route path="feedback" element={<AdminFeedbackPage />} />
              <Route path="prompts" element={<AdminPromptsPage />} />
              <Route path="config" element={<AdminConfigPage />} />
              <Route path="templates" element={<AdminTemplatesPage />} />
              <Route path="users" element={<AdminUsersPage />} />
              <Route path="backend-data" element={<AdminBackendDataPage />} />
              <Route path="health" element={<AdminHealthPage />} />
            </Route>
            {/* Compatibility redirects for relocated admin surfaces */}
            <Route
              path="administration"
              element={<Navigate to="/admin/templates" replace />}
            />
            <Route
              path="observability"
              element={<Navigate to="/admin/observability" replace />}
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  )
}

export default App
