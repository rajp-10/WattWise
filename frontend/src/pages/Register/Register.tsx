import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { PasswordField } from '@/components/auth/PasswordField';
import { EMAIL_PATTERN, mapRegisterError } from '@/components/auth/authErrors';

export function RegisterPage() {
  const { isAuthenticated, isLoading: authLoading, register } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullNameError, setFullNameError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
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

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    let nextNameError = '';
    let nextEmailError = '';
    let nextPasswordError = '';
    let nextConfirmError = '';

    if (!trimmedName) {
      nextNameError = 'Enter your full name.';
    } else if (trimmedName.length > 120) {
      nextNameError = 'Full name must be 120 characters or fewer.';
    }
    if (!trimmedEmail) {
      nextEmailError = 'Enter your email address.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextEmailError = 'Enter a valid email address.';
    }
    if (!password) {
      nextPasswordError = 'Enter your password.';
    } else if (password.length < 12) {
      nextPasswordError = 'Password must be at least 12 characters.';
    } else if (password.length > 72) {
      nextPasswordError = 'Password must be 72 characters or fewer.';
    }
    if (!confirmPassword) {
      nextConfirmError = 'Re-enter your password.';
    } else if (password && confirmPassword !== password) {
      nextConfirmError = 'Passwords do not match.';
    }

    setFullNameError(nextNameError);
    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setConfirmPasswordError(nextConfirmError);
    setError('');

    const firstInvalidId = nextNameError
      ? 'register-full-name'
      : nextEmailError
        ? 'register-email'
        : nextPasswordError
          ? 'register-password'
          : nextConfirmError
            ? 'register-confirm-password'
            : null;

    if (firstInvalidId) {
      document.getElementById(firstInvalidId)?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      // confirmPassword is a client-side check only and is never sent.
      const result = await register(trimmedName, trimmedEmail, password);
      if (!result.success) {
        setError(mapRegisterError(result.error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <h1 className="auth-form__heading">Create account</h1>
      <p className="auth-form__intro">
        Create your WattWise account to get started.
      </p>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <div className="auth-form__error" role="alert">
            {error}
          </div>
        )}

        <div className="auth-form__field">
          <label className="auth-form__label" htmlFor="register-full-name">
            Full name
          </label>
          <input
            id="register-full-name"
            className="auth-form__input"
            type="text"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (fullNameError) setFullNameError('');
            }}
            placeholder="Enter your full name"
            autoComplete="name"
            autoFocus
            disabled={isSubmitting}
            aria-invalid={fullNameError ? true : undefined}
            aria-describedby={
              fullNameError ? 'register-full-name-error' : undefined
            }
          />
          {fullNameError && (
            <p className="auth-form__field-error" id="register-full-name-error">
              {fullNameError}
            </p>
          )}
        </div>

        <div className="auth-form__field">
          <label className="auth-form__label" htmlFor="register-email">
            Email
          </label>
          <input
            id="register-email"
            className="auth-form__input"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError('');
            }}
            placeholder="Enter your email"
            autoComplete="email"
            disabled={isSubmitting}
            aria-invalid={emailError ? true : undefined}
            aria-describedby={emailError ? 'register-email-error' : undefined}
          />
          {emailError && (
            <p className="auth-form__field-error" id="register-email-error">
              {emailError}
            </p>
          )}
        </div>

        <PasswordField
          id="register-password"
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (passwordError) setPasswordError('');
            if (confirmPasswordError && value === confirmPassword) {
              setConfirmPasswordError('');
            }
          }}
          placeholder="At least 12 characters"
          autoComplete="new-password"
          disabled={isSubmitting}
          error={passwordError || undefined}
        />

        <PasswordField
          id="register-confirm-password"
          label="Confirm password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            if (confirmPasswordError && value === password) {
              setConfirmPasswordError('');
            }
          }}
          placeholder="Re-enter your password"
          autoComplete="new-password"
          disabled={isSubmitting}
          error={confirmPasswordError || undefined}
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
              Creating account…
            </>
          ) : (
            'Create account'
          )}
        </button>
        {isSubmitting && (
          <p className="auth-sr-only" role="status">
            Creating account…
          </p>
        )}
      </form>

      <p className="auth-form__switch">
        Already have an account?{' '}
        <Link className="auth-form__switch-link" to="/login">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
