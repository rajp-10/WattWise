import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { LoginPage } from '@/pages/Login';
import { RegisterPage } from '@/pages/Register';
import { AuthGuard } from '@/app/AuthGuard';
import { Sidebar } from '@/components/layout/Sidebar';
import type { AuthState } from '@/types';

/* ============================================================
   Phase 5A — Login / registration page tests.
   `useAuth` is mocked at the hook module (test-only double);
   no fake responses exist in production code. Routing is
   exercised through MemoryRouter with the same paths as the
   real router definition.
   ============================================================ */

type AuthResult = { success: boolean; error?: string };

interface MockAuth extends AuthState {
  login: ReturnType<typeof vi.fn<(email: string, password: string) => Promise<AuthResult>>>;
  register: ReturnType<
    typeof vi.fn<(fullName: string, email: string, password: string) => Promise<AuthResult>>
  >;
  logout: ReturnType<typeof vi.fn<() => void>>;
  refreshAuth: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
  getAuthHeaders: ReturnType<typeof vi.fn<() => Record<string, string>>>;
}

const mockAuth = vi.hoisted<MockAuth>(() => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  refreshAuth: vi.fn(async () => false),
  getAuthHeaders: vi.fn(() => ({})),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockAuth,
}));

function resetMockAuth(overrides: Partial<MockAuth> = {}) {
  mockAuth.user = null;
  mockAuth.isAuthenticated = false;
  mockAuth.isLoading = false;
  mockAuth.login.mockReset();
  mockAuth.register.mockReset();
  mockAuth.login.mockResolvedValue({ success: true });
  mockAuth.register.mockResolvedValue({ success: true });
  mockAuth.refreshAuth.mockReset();
  mockAuth.refreshAuth.mockResolvedValue(false);
  mockAuth.getAuthHeaders.mockReset();
  mockAuth.getAuthHeaders.mockReturnValue({});
  Object.assign(mockAuth, overrides);
}

beforeEach(() => {
  resetMockAuth();
});

function renderAuthRoutes(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/" element={<div>Dashboard landing</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function fillLogin(email: string, password: string) {
  fireEvent.change(screen.getByLabelText(/^email$/i), {
    target: { value: email },
  });
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: password },
  });
}

function fillRegister(
  fullName: string,
  email: string,
  password: string,
  confirmPassword: string,
) {
  fireEvent.change(screen.getByLabelText(/full name/i), {
    target: { value: fullName },
  });
  fireEvent.change(screen.getByLabelText(/^email$/i), {
    target: { value: email },
  });
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText(/confirm password/i), {
    target: { value: confirmPassword },
  });
}

describe('Phase 5A auth pages', () => {
  it('1. renders the sign-in page at /login', () => {
    renderAuthRoutes('/login');

    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Enter your account details to access WattWise.'),
    ).toBeInTheDocument();
    expect(screen.getByText('WattWise')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in' }),
    ).toBeInTheDocument();

    const emailInput = screen.getByLabelText(/^email$/i);
    expect(emailInput).toHaveAttribute('type', 'email');
    expect(emailInput).toHaveAttribute('autocomplete', 'email');

    const passwordInput = screen.getByLabelText(/^password$/i);
    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(passwordInput).toHaveAttribute('autocomplete', 'current-password');
  });

  it('2. renders the registration page at /register', () => {
    renderAuthRoutes('/register');

    expect(
      screen.getByRole('heading', { name: 'Create account' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Create your WattWise account to get started.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Create account' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/full name/i)).toHaveAttribute(
      'autocomplete',
      'name',
    );
    expect(screen.getByLabelText(/^password$/i)).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
  });

  it('3. navigates between sign-in and registration', async () => {
    renderAuthRoutes('/login');

    fireEvent.click(
      screen.getByRole('link', { name: 'Create account' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Create account' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
  });

  it('4. rejects an empty sign-in form with accessible field errors', async () => {
    renderAuthRoutes('/login');

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByText('Enter your email address.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();

    const emailInput = screen.getByLabelText(/^email$/i);
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput).toHaveAttribute(
      'aria-describedby',
      'login-email-error',
    );
    expect(mockAuth.login).not.toHaveBeenCalled();
  });

  it('4b. rejects an empty registration form', async () => {
    renderAuthRoutes('/register');

    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('Enter your full name.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(screen.getByText('Re-enter your password.')).toBeInTheDocument();
    expect(mockAuth.register).not.toHaveBeenCalled();
  });

  it('5. rejects an invalid email format before submitting', async () => {
    renderAuthRoutes('/login');

    fillLogin('not-an-email', 'secret123');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByText('Enter a valid email address.'),
    ).toBeInTheDocument();
    expect(mockAuth.login).not.toHaveBeenCalled();
  });

  it('5b. rejects whitespace-only registration name and bad email', async () => {
    renderAuthRoutes('/register');

    fillRegister('   ', 'bad-email', 'secret123', 'secret123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('Enter your full name.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(mockAuth.register).not.toHaveBeenCalled();
  });

  it('6. toggles password visibility accessibly (independently per field)', () => {
    renderAuthRoutes('/register');

    const passwordInput = screen.getByLabelText(
      /^password$/i,
    ) as HTMLInputElement;
    const confirmInput = screen.getByLabelText(
      /confirm password/i,
    ) as HTMLInputElement;
    const toggles = screen.getAllByRole('button', { name: 'Show password' });
    expect(toggles).toHaveLength(2);

    // First toggle belongs to the password field.
    fireEvent.click(toggles[0]!);
    expect(passwordInput.type).toBe('text');
    expect(confirmInput.type).toBe('password');
    expect(
      screen.getByRole('button', { name: 'Hide password' }),
    ).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(passwordInput.type).toBe('password');
  });

  it('7. rejects mismatched registration passwords', async () => {
    renderAuthRoutes('/register');

    fillRegister('Demo User', 'demo@wattwise.test', 'secret123', 'different123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('Passwords do not match.'),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/confirm password/i),
    ).toHaveAttribute('aria-invalid', 'true');
    expect(mockAuth.register).not.toHaveBeenCalled();
  });

  it('8. submits the correct login payload (trimmed email, untrimmed password)', async () => {
    renderAuthRoutes('/login');

    fillLogin('  user@example.com  ', '  secret  ');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(mockAuth.login).toHaveBeenCalledTimes(1);
    });
    expect(mockAuth.login).toHaveBeenCalledWith(
      'user@example.com',
      '  secret  ',
    );
  });

  it('9. submits the correct registration payload without confirmPassword', async () => {
    renderAuthRoutes('/register');

    fillRegister(
      '  Demo User  ',
      '  demo@wattwise.test  ',
      '  secret123  ',
      '  secret123  ',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(mockAuth.register).toHaveBeenCalledTimes(1);
    });
    expect(mockAuth.register).toHaveBeenCalledWith(
      'Demo User',
      'demo@wattwise.test',
      '  secret123  ',
    );
    expect(mockAuth.register.mock.calls[0]).toHaveLength(3);
  });

  it('10. shows a safe message for failed authentication (no raw client text)', async () => {
    mockAuth.login.mockResolvedValue({ success: false, error: 'HTTP 401' });
    renderAuthRoutes('/login');

    fillLogin('user@example.com', 'wrong-password');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Incorrect email or password.');
    expect(alert).not.toHaveTextContent('HTTP 401');
    // Stays on the sign-in page.
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
  });

  it('10b. shows a safe message for a registration conflict', async () => {
    mockAuth.register.mockResolvedValue({ success: false, error: 'HTTP 409' });
    renderAuthRoutes('/register');

    fillRegister('Demo User', 'demo@wattwise.test', 'secret123456', 'secret123456');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Unable to create your account. Check your details or try signing in.',
    );
    expect(alert).not.toHaveTextContent('409');
  });

  it('10c. validates minimum 12-character password on registration', async () => {
    renderAuthRoutes('/register');

    fillRegister('Demo User', 'demo@wattwise.test', 'short123', 'short123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('Password must be at least 12 characters.'),
    ).toBeInTheDocument();
    expect(mockAuth.register).not.toHaveBeenCalled();
  });

  it('10d. maps backend field validation errors into user-friendly registration alerts', async () => {
    mockAuth.register.mockResolvedValue({
      success: false,
      error: 'Request validation failed: password: Password must be between 12 and 72 characters',
    });
    renderAuthRoutes('/register');

    fillRegister('Demo User', 'demo@wattwise.test', 'secret123456', 'secret123456');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Password must be between 12 and 72 characters.');
  });

  it('11. shows a connection error when the backend is unavailable', async () => {
    mockAuth.login.mockResolvedValue({
      success: false,
      error: 'Failed to fetch',
    });
    renderAuthRoutes('/login');

    fillLogin('user@example.com', 'secret123');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "We couldn't connect to WattWise. Please try again.",
    );
    expect(alert).not.toHaveTextContent('Failed to fetch');
  });

  it('12. shows loading state and prevents duplicate submissions', async () => {
    let resolveLogin: (value: AuthResult) => void = () => undefined;
    mockAuth.login.mockImplementation(
      () =>
        new Promise<AuthResult>((resolve) => {
          resolveLogin = resolve;
        }),
    );
    renderAuthRoutes('/login');

    fillLogin('user@example.com', 'secret123');
    const submitButton = screen.getByRole('button', { name: 'Sign in' });
    fireEvent.click(submitButton);

    expect(
      await screen.findByRole('button', { name: /signing in/i }),
    ).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(/signing in/i);

    // Duplicate submission attempts are ignored while pending.
    fireEvent.click(submitButton);
    expect(mockAuth.login).toHaveBeenCalledTimes(1);

    resolveLogin({ success: true });
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: /signing in/i }),
      ).not.toBeInTheDocument();
    });
  });

  it('13. navigates to the authenticated landing route after success', async () => {
    resetMockAuth({
      isAuthenticated: true,
      user: {
        id: 'user-1',
        name: 'Demo User',
        email: 'demo@wattwise.test',
        role: 'admin',
      },
    });
    renderAuthRoutes('/login');

    expect(
      await screen.findByText('Dashboard landing'),
    ).toBeInTheDocument();
  });

  it('14. direct /login and /register render without redirect when unauthenticated', () => {
    const { unmount } = renderAuthRoutes('/login');
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Dashboard landing')).not.toBeInTheDocument();
    unmount();

    renderAuthRoutes('/register');
    expect(
      screen.getByRole('heading', { name: 'Create account' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Dashboard landing')).not.toBeInTheDocument();
  });

  it('14b. protected content is not rendered for unauthenticated users (guard intact)', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route
            path="/"
            element={
              <AuthGuard>
                <div>Protected dashboard</div>
              </AuthGuard>
            }
          />
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Protected dashboard')).not.toBeInTheDocument();
  });

  it('15. Sidebar renders safely even with incomplete user profile fields', () => {
    resetMockAuth({
      isAuthenticated: true,
      user: {
        id: 'user-incomplete',
        email: 'operator@wattwise.test',
        role: 'operator',
      } as unknown as AuthState['user'],
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar mobileOpen={false} onMobileToggle={() => undefined} />
      </MemoryRouter>,
    );

    expect(screen.getByText('operator')).toBeInTheDocument();
    expect(screen.getByText('O')).toBeInTheDocument();
    expect(screen.getByText('Operator')).toBeInTheDocument();
  });

  it('16. Sidebar falls back to User/U when name, fullName, and email are all empty', () => {
    resetMockAuth({
      isAuthenticated: true,
      user: {
        id: 'user-empty',
      } as unknown as AuthState['user'],
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar mobileOpen={false} onMobileToggle={() => undefined} />
      </MemoryRouter>,
    );

    expect(screen.getByText('User')).toBeInTheDocument();
    expect(screen.getByText('U')).toBeInTheDocument();
    expect(screen.getByText('Member')).toBeInTheDocument();
  });
});
