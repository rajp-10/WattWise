import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { PasswordField } from '@/components/auth/PasswordField';
import { EMAIL_PATTERN, mapLoginError } from '@/components/auth/authErrors';

export function LoginPage() {
  const { isAuthenticated, isLoading: authLoading, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (authLoading) {
    return (
      <AuthLayout>
        <div className="auth-loading" role="status" aria-label="Loading">
          <Loader2 size={28} className="auth-spinner" aria-hidden="true" />
        </div>
      </AuthLayout>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }

    const trimmedEmail = email.trim();
    let nextEmailError = '';
    let nextPasswordError = '';

    if (!trimmedEmail) {
      nextEmailError = 'Enter your email address.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextEmailError = 'Enter a valid email address.';
    }
    if (!password) {
      nextPasswordError = 'Enter your password.';
    }

    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setError('');

    if (nextEmailError || nextPasswordError) {
      document
        .getElementById(nextEmailError ? 'login-email' : 'login-password')
        ?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await login(trimmedEmail, password);
      if (!result.success) {
        setError(mapLoginError(result.error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <h1 className="auth-form__heading">Sign in</h1>
      <p className="auth-form__intro">
        Enter your account details to access WattWise.
      </p>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <div className="auth-form__error" role="alert">
            {error}
          </div>
        )}

        <div className="auth-form__field">
          <label className="auth-form__label" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            className="auth-form__input"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError('');
            }}
            placeholder="Enter your email"
            autoComplete="email"
            autoFocus
            disabled={isSubmitting}
            aria-invalid={emailError ? true : undefined}
            aria-describedby={emailError ? 'login-email-error' : undefined}
          />
          {emailError && (
            <p className="auth-form__field-error" id="login-email-error">
              {emailError}
            </p>
          )}
        </div>

        <PasswordField
          id="login-password"
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (passwordError) setPasswordError('');
          }}
          placeholder="Enter password"
          autoComplete="current-password"
          disabled={isSubmitting}
          error={passwordError || undefined}
        />

        <button
          type="submit"
          className="auth-form__submit"
          disabled={isSubmitting}
          aria-busy={isSubmitting || undefined}
        >
          {isSubmitting ? (
            <>
              <Loader2 size={16} className="auth-spinner" aria-hidden="true" />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>
        {isSubmitting && (
          <p className="auth-sr-only" role="status">
            Signing in…
          </p>
        )}
      </form>

      <p className="auth-form__switch">
        Don&apos;t have an account?{' '}
        <Link className="auth-form__switch-link" to="/register">
          Create account
        </Link>
      </p>
    </AuthLayout>
  );
}
