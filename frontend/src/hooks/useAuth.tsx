import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';
import type { AdminUser, AuthState, BackendUserProfile } from '@/types';

export function mapUserProfile(raw: BackendUserProfile): AdminUser {
  const email = (raw.email ?? '').trim();
  const fullName = (raw.fullName ?? raw.name ?? '').trim();
  const displayName = fullName || (email ? (email.split('@')[0] ?? '') : '') || 'User';
  const normalizedRole =
    typeof raw.role === 'string' &&
    ['admin', 'operator', 'analyst', 'viewer'].includes(raw.role.toLowerCase())
      ? (raw.role.toLowerCase() as AdminUser['role'])
      : 'viewer';

  return {
    id: raw.userId ?? raw.id ?? '',
    name: displayName,
    fullName: fullName || displayName,
    email,
    role: normalizedRole,
  };
}
import {
  apiClient,
  clearApiAuthConfig,
  configureApiAuth,
  login as loginRequest,
  logout as logoutRequest,
  refreshToken as refreshTokenRequest,
  register as registerRequest,
} from '@/services/api/client';

/* ============================================================
   Authentication Context — WattWise Frontend (contract v0.1)
   - Only the access token is kept in JavaScript memory.
   - The refresh token is an HttpOnly cookie managed by the
     browser; its value is never read or stored here.
   - The user profile is fetched via GET /users/me after
     login, registration, and session restoration.
   ============================================================ */

type AuthResult = { success: boolean; error?: string };

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<AuthResult>;
  register: (fullName: string, email: string, password: string) => Promise<AuthResult>;
  logout: () => void;
  refreshAuth: () => Promise<boolean>;
  getAuthHeaders: () => Record<string, string>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
  });

  // Access token lives only in this ref (memory), never in storage.
  const accessTokenRef = useRef<string | null>(null);
  // Guards against stale async results overwriting cleared auth state.
  const authEpochRef = useRef(0);
  // Single in-flight refresh promise shared by concurrent callers.
  const pendingRefreshRef = useRef<Promise<boolean> | null>(null);

  const clearAuthState = useCallback(() => {
    authEpochRef.current += 1;
    accessTokenRef.current = null;
    setAuthState({ user: null, isAuthenticated: false, isLoading: false });
  }, []);

  // Fetch the profile for the current access token and mark authenticated.
  const fetchCurrentUser = useCallback(async (): Promise<AdminUser | null> => {
    const epoch = authEpochRef.current;
    const response = await apiClient.get<BackendUserProfile>('/users/me');
    if (!response.data || epoch !== authEpochRef.current) {
      return null;
    }
    const mappedUser = mapUserProfile(response.data);
    setAuthState({ user: mappedUser, isAuthenticated: true, isLoading: false });
    return mappedUser;
  }, []);

  // Refresh the access token using the HttpOnly cookie.
  // Concurrent callers share one in-flight request.
  const refreshAccessToken = useCallback(async (): Promise<boolean> => {
    if (pendingRefreshRef.current) {
      return pendingRefreshRef.current;
    }

    const epoch = authEpochRef.current;
    const promise = (async (): Promise<boolean> => {
      const response = await refreshTokenRequest();
      const token = response.data?.accessToken;
      if (!response.error && token) {
        // Ignore the result if auth state was cleared/changed meanwhile.
        if (epoch !== authEpochRef.current) return false;
        accessTokenRef.current = token;
        return true;
      }
      if (epoch === authEpochRef.current) {
        clearAuthState();
      }
      return false;
    })();

    pendingRefreshRef.current = promise;
    try {
      return await promise;
    } finally {
      if (pendingRefreshRef.current === promise) {
        pendingRefreshRef.current = null;
      }
    }
  }, [clearAuthState]);

  // Wire the API client to this context: Bearer token injection,
  // single-retry after a successful refresh, and auth-failure clearing.
  useEffect(() => {
    configureApiAuth({
      getAccessToken: () => accessTokenRef.current,
      refreshAccessToken,
      onAuthFailure: clearAuthState,
    });
    return () => clearApiAuthConfig();
  }, [refreshAccessToken, clearAuthState]);

  // Restore the session on mount via the refresh cookie + /users/me.
  // Runs even when no access token is in memory (e.g. after a page reload).
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const refreshed = await refreshAccessToken();
      if (cancelled) return;
      if (!refreshed) {
        setAuthState({ user: null, isAuthenticated: false, isLoading: false });
        return;
      }
      const profile = await fetchCurrentUser();
      if (!cancelled && !profile) {
        setAuthState({ user: null, isAuthenticated: false, isLoading: false });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshAccessToken, fetchCurrentUser]);

  // Shared flow for login/registration: store the access token in
  // memory, then load the profile from /users/me.
  const authenticate = useCallback(
    async (
      request: () => Promise<{ data: { accessToken: string } | null; error: string | null }>,
      fallbackError: string,
    ): Promise<AuthResult> => {
      authEpochRef.current += 1;
      accessTokenRef.current = null;
      pendingRefreshRef.current = null;
      setAuthState({ user: null, isAuthenticated: false, isLoading: true });

      try {
        const response = await request();
        const token = response.data?.accessToken;
        if (response.error || !token) {
          clearAuthState();
          return { success: false, error: response.error ?? fallbackError };
        }

        accessTokenRef.current = token;
        const profile = await fetchCurrentUser();
        if (!profile) {
          clearAuthState();
          return { success: false, error: 'Could not load the authenticated user profile.' };
        }
        return { success: true };
      } catch (err) {
        clearAuthState();
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Authentication service unavailable',
        };
      }
    },
    [clearAuthState, fetchCurrentUser],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<AuthResult> =>
      authenticate(() => loginRequest(email, password), 'Invalid email or password.'),
    [authenticate],
  );

  const register = useCallback(
    async (fullName: string, email: string, password: string): Promise<AuthResult> =>
      authenticate(
        () => registerRequest(fullName, email, password),
        'Registration failed. Please try again.',
      ),
    [authenticate],
  );

  const logout = useCallback(() => {
    // Fire-and-forget server logout (clears the HttpOnly cookie),
    // then drop all in-memory auth state.
    void (async () => {
      try {
        await logoutRequest();
      } catch {
        // Server logout is best-effort; local state is cleared regardless.
      } finally {
        clearAuthState();
      }
    })();
  }, [clearAuthState]);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    const token = accessTokenRef.current;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const value: AuthContextValue = {
    ...authState,
    login,
    register,
    logout,
    refreshAuth: refreshAccessToken,
    getAuthHeaders,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
