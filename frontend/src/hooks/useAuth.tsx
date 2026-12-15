import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react';
import type { AdminUser, AuthState } from '@/types';

/* ============================================================
   Authentication Context
   ============================================================
   Connects to backend authentication API.
   Session persisted in localStorage with token.
   Falls back to clear unauthenticated state when backend unavailable.
   ============================================================ */

const SESSION_KEY = 'wattwise_auth_token';
const USER_KEY = 'wattwise_user';

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
  });

  // Check for existing session on mount
  useEffect(() => {
    const token = localStorage.getItem(SESSION_KEY);
    const userStr = localStorage.getItem(USER_KEY);

    if (token && userStr) {
      try {
        const user = JSON.parse(userStr) as AdminUser;
        // Validate token with backend
        validateSession(token)
          .then((valid) => {
            if (valid) {
              setState({
                user,
                isAuthenticated: true,
                isLoading: false,
              });
            } else {
              // Token invalid, clear storage
              localStorage.removeItem(SESSION_KEY);
              localStorage.removeItem(USER_KEY);
              setState({ user: null, isAuthenticated: false, isLoading: false });
            }
          })
          .catch(() => {
            // Backend unavailable - clear session for security
            localStorage.removeItem(SESSION_KEY);
            localStorage.removeItem(USER_KEY);
            setState({ user: null, isAuthenticated: false, isLoading: false });
          });
      } catch {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(USER_KEY);
        setState({ user: null, isAuthenticated: false, isLoading: false });
      }
    } else {
      setState((prev) => ({ ...prev, isLoading: false }));
    }
  }, []);

  const validateSession = async (token: string): Promise<boolean> => {
    try {
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || '/api/v1'}/auth/validate`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  const login = useCallback(
    async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
      setState((prev) => ({ ...prev, isLoading: true }));

      try {
        const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || '/api/v1'}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });

        const data = await response.json();

        if (!response.ok) {
          return { success: false, error: data.error || 'Invalid email or password.' };
        }

        // Store token and user
        localStorage.setItem(SESSION_KEY, data.token);
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));

        setState({
          user: data.user,
          isAuthenticated: true,
          isLoading: false,
        });

        return { success: true };
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Authentication service unavailable';
        setState({ user: null, isAuthenticated: false, isLoading: false });
        return { success: false, error: errorMessage };
      }
    },
    [],
  );

  const logout = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(USER_KEY);
    setState({
      user: null,
      isAuthenticated: false,
      isLoading: false,
    });
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}