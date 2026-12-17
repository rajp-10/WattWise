/* ============================================================
   Authentication error mapping for the sign-in / registration
   pages.

   The backend's exact error envelope is not yet confirmed
   (docs/BACKEND_API_CONTRACT.md section 8), so failures are
   mapped defensively from the API client's normalized error
   strings. Raw client messages (HTTP status codes, network
   error text) are never shown to users.
   ============================================================ */

/** Basic email-shape check applied to the trimmed address. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CONNECTION_ERROR_MARKERS = [
  'unavailable',
  'failed to fetch',
  'network',
  'load failed',
  'invalid response',
];

function isConnectionError(error: string): boolean {
  const normalized = error.toLowerCase();
  return CONNECTION_ERROR_MARKERS.some((marker) => normalized.includes(marker));
}

export function mapLoginError(error: string | undefined): string {
  if (!error) {
    return 'Incorrect email or password.';
  }
  if (isConnectionError(error)) {
    return "We couldn't connect to WattWise. Please try again.";
  }
  const normalized = error.toLowerCase();
  if (normalized.includes('429') || normalized.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (normalized.includes('400')) {
    return 'Check your details and try signing in again.';
  }
  if (normalized.includes('profile')) {
    return 'Unable to complete sign-in. Please try again.';
  }
  return 'Incorrect email or password.';
}

export function mapRegisterError(error: string | undefined): string {
  if (!error) {
    return 'Unable to create your account. Please try again.';
  }
  if (isConnectionError(error)) {
    return "We couldn't connect to WattWise. Please try again.";
  }
  const normalized = error.toLowerCase();
  if (
    normalized.includes('409') ||
    normalized.includes('already exists') ||
    normalized.includes('conflict') ||
    normalized.includes('duplicate')
  ) {
    return 'Unable to create your account. Check your details or try signing in.';
  }
  if (
    normalized.includes('password') &&
    (normalized.includes('12') || normalized.includes('between') || normalized.includes('size'))
  ) {
    return 'Password must be between 12 and 72 characters.';
  }
  if (
    normalized.includes('400') ||
    normalized.includes('validation') ||
    normalized.includes('invalid')
  ) {
    return 'Unable to create your account. Check your details and try again.';
  }
  if (normalized.includes('429') || normalized.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (normalized.includes('profile')) {
    return 'Your account was created, but sign-in could not be completed. Please try signing in.';
  }
  return 'Unable to create your account. Please try again.';
}
