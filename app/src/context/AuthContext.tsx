import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  apiRequest,
  type AuthMode,
  type AuthUser,
  type DemoPersona,
  type Permissions,
} from '../lib/api'

interface AuthContextValue {
  user: AuthUser | null
  permissions: Permissions | null
  authMode: AuthMode | null
  sessionEpoch: number
  loading: boolean
  refresh: () => Promise<void>
  login: (email: string, password: string) => Promise<{
    permissions: Permissions
    user: AuthUser
  }>
  selectPersona: (personaKey: string) => Promise<{
    permissions: Permissions
    user: AuthUser
  }>
  logout: () => Promise<void>
  loadDemoPersonas: () => Promise<DemoPersona[]>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [permissions, setPermissions] = useState<Permissions | null>(null)
  const [authMode, setAuthMode] = useState<AuthMode | null>(null)
  const [sessionEpoch, setSessionEpoch] = useState(0)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const mode = await apiRequest<{ authMode: AuthMode }>(
        '/api/v1/auth/mode',
      )
      setAuthMode(mode.authMode)
    } catch {
      setAuthMode(null)
    }

    try {
      const data = await apiRequest<{
        user: AuthUser
        permissions: Permissions
        authMode?: AuthMode
      }>('/api/v1/auth/me')
      setUser(data.user)
      setPermissions(data.permissions)
      if (data.authMode) setAuthMode(data.authMode)
    } catch {
      setUser(null)
      setPermissions(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<{
      user: AuthUser
      permissions: Permissions
    }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    setUser(data.user)
    setPermissions(data.permissions)
    setSessionEpoch((value) => value + 1)
    return { permissions: data.permissions, user: data.user }
  }, [])

  const selectPersona = useCallback(async (personaKey: string) => {
    const data = await apiRequest<{
      user: AuthUser
      permissions: Permissions
    }>('/api/v1/auth/demo/select', {
      method: 'POST',
      body: JSON.stringify({ personaKey }),
    })
    setUser(data.user)
    setPermissions(data.permissions)
    setAuthMode('demo')
    setSessionEpoch((value) => value + 1)
    return { permissions: data.permissions, user: data.user }
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' })
    } finally {
      setUser(null)
      setPermissions(null)
      setSessionEpoch((value) => value + 1)
    }
  }, [])

  const loadDemoPersonas = useCallback(async () => {
    const data = await apiRequest<{ personas: DemoPersona[] }>(
      '/api/v1/auth/demo/personas',
    )
    return data.personas
  }, [])

  const value = useMemo(
    () => ({
      user,
      permissions,
      authMode,
      sessionEpoch,
      loading,
      refresh,
      login,
      selectPersona,
      logout,
      loadDemoPersonas,
    }),
    [
      user,
      permissions,
      authMode,
      sessionEpoch,
      loading,
      refresh,
      login,
      selectPersona,
      logout,
      loadDemoPersonas,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return ctx
}
