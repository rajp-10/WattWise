/* ============================================================
   API Client — Central HTTP client for WattWise backend integration
   Base URL configured through VITE_API_BASE_URL (default: /api/v1)
   Authentication (contract v0.1):
   - Access token sent as `Authorization: Bearer <token>` on
     protected requests; the token itself is held by the auth
     context and supplied via configureApiAuth().
   - Browser credentials (cookies) always included.
   - The refresh token is an HttpOnly cookie; its value is never
     read by this client.
   - `X-Refresh-Request: true` is sent only for /auth/refresh
     and /auth/logout.
   ============================================================ */

import type { AuditLogEvent, Organization, OrganizationMember, OrganizationRole } from '@/types';

export type { AuditLogEvent, Organization, OrganizationMember, CreateOrganizationRequest, AddMemberRequest, OrganizationRole } from '@/types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export interface ApiResponse<T> {
  data: T | null;
  error: string | null;
  isLoading: boolean;
  isUnavailable: boolean; // True when backend is not connected/configured
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string>;
  // When true, no Authorization header is attached (auth endpoints).
  skipAuth?: boolean;
}

interface ApiAuthConfig {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<boolean>;
  onAuthFailure: () => void;
}

let authConfig: ApiAuthConfig | null = null;

/** Registered by the auth provider so the client can attach tokens
    and recover from expiry without any global/window workarounds. */
export function configureApiAuth(config: ApiAuthConfig): void {
  authConfig = config;
}

export function clearApiAuthConfig(): void {
  authConfig = null;
}

function isAuthPath(path: string): boolean {
  return path.startsWith('/auth/');
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private buildUrl(path: string, params?: Record<string, string>): string {
    const url = new URL(`${this.baseUrl}${path}`, window.location.origin);
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        url.searchParams.set(key, value);
      });
    }
    return url.toString();
  }

  private async request<T>(
    path: string,
    options: RequestOptions = {},
    isRetry = false,
  ): Promise<ApiResponse<T>> {
    const { params, skipAuth, ...fetchOptions } = options;
    const url = this.buildUrl(path, params);

    const headers = new Headers(fetchOptions.headers);
    headers.set('Content-Type', 'application/json');
    const token = skipAuth ? null : authConfig?.getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        headers,
        credentials: 'include',
      });

      // Expired/invalid access token on a protected endpoint:
      // refresh once (deduplicated by the auth provider) and retry.
      if (response.status === 401 && !isRetry && !isAuthPath(path) && authConfig) {
        const refreshed = await authConfig.refreshAccessToken();
        if (refreshed) {
          return this.request<T>(path, options, true);
        }
        authConfig.onAuthFailure();
      }

      if (!response.ok) {
        if (response.status === 401) {
          authConfig?.onAuthFailure();
        }
        if (response.status === 404) {
          return { data: null, error: 'Resource not found', isLoading: false, isUnavailable: false };
        }
        if (response.status >= 500) {
          return { data: null, error: 'Backend service unavailable', isLoading: false, isUnavailable: true };
        }
        return { data: null, error: `HTTP ${response.status}`, isLoading: false, isUnavailable: false };
      }

      if (response.status === 204) {
        return { data: null, error: null, isLoading: false, isUnavailable: false };
      }

      const text = await response.text();
      if (!text) {
        return { data: null, error: null, isLoading: false, isUnavailable: false };
      }
      try {
        const data = JSON.parse(text) as T;
        return { data, error: null, isLoading: false, isUnavailable: false };
      } catch {
        return { data: null, error: 'Invalid response from server', isLoading: false, isUnavailable: false };
      }
    } catch (err) {
      // Network error or backend not reachable
      return {
        data: null,
        error: err instanceof Error ? err.message : 'Network error',
        isLoading: false,
        isUnavailable: true,
      };
    }
  }

  async get<T>(
    path: string,
    params?: Record<string, string>,
    options?: Omit<RequestOptions, 'method' | 'body' | 'params'>,
  ): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: 'GET', params, ...options });
  }

  async post<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, 'method' | 'body'>,
  ): Promise<ApiResponse<T>> {
    return this.request<T>(path, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
      ...options,
    });
  }

  async put<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, 'method' | 'body'>,
  ): Promise<ApiResponse<T>> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
      ...options,
    });
  }

  async patch<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, 'method' | 'body'>,
  ): Promise<ApiResponse<T>> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
      ...options,
    });
  }

  async delete<T>(
    path: string,
    options?: Omit<RequestOptions, 'method' | 'body'>,
  ): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: 'DELETE', ...options });
  }
}

export const apiClient = new ApiClient(API_BASE_URL);

// ============================================================
// Authentication Endpoints (contract v0.1)
// Login/registration return exactly:
//   userId, email, accessToken, tokenType, expiresIn
// The refresh token is delivered as an HttpOnly cookie and is
// never exposed to JavaScript, so it appears in no type below.
// ============================================================

export interface AuthTokenResponse {
  userId: string;
  email: string;
  accessToken: string;
  tokenType: string;
  expiresIn: number;
}

export type RegisterResponse = AuthTokenResponse;
export type LoginResponse = AuthTokenResponse;

// Only the access token is consumed from the refresh response.
export interface RefreshResponse {
  accessToken: string;
}

export type LogoutResponse = null;

// Register a new user
export async function register(
  fullName: string,
  email: string,
  password: string
): Promise<ApiResponse<RegisterResponse>> {
  return apiClient.post<RegisterResponse>(
    '/auth/register',
    { fullName, email, password },
    { skipAuth: true },
  );
}

// Login user
export async function login(
  email: string,
  password: string
): Promise<ApiResponse<LoginResponse>> {
  return apiClient.post<LoginResponse>(
    '/auth/login',
    { email, password },
    { skipAuth: true },
  );
}

// Refresh access token (HttpOnly cookie + X-Refresh-Request header)
export async function refreshToken(): Promise<ApiResponse<RefreshResponse>> {
  return apiClient.post<RefreshResponse>('/auth/refresh', undefined, {
    headers: { 'X-Refresh-Request': 'true' },
    skipAuth: true,
  });
}

// Logout user (HttpOnly cookie cleared by backend + X-Refresh-Request header)
export async function logout(): Promise<ApiResponse<LogoutResponse>> {
  return apiClient.post<LogoutResponse>('/auth/logout', undefined, {
    headers: { 'X-Refresh-Request': 'true' },
  });
}

// ============================================================
// Audit Log Endpoint
// ============================================================

// Fetch audit logs with optional filtering
export async function getAuditLogs(filters?: {
  user_role?: 'admin' | 'faculty' | 'student';
  action_type?:
    | 'recommendation_approval'
    | 'schedule_modification'
    | 'equipment_command'
    | 'admin_action';
  outcome?:
    | 'success'
    | 'failed'
    | 'pending';
  search?: string;
}): Promise<ApiResponse<AuditLogEvent[]>> {
  const params: Record<string, string> = {};

  if (filters) {
    if (filters.user_role) {
      params.user_role = filters.user_role;
    }
    if (filters.action_type) {
      params.action_type = filters.action_type;
    }
    if (filters.outcome) {
      params.outcome = filters.outcome;
    }
    if (filters.search) {
      params.search = filters.search;
    }
  }

  return apiClient.get<AuditLogEvent[]>('/audit-logs', params);
}

// ============================================================
// Organization Endpoints (contract v0.1)
// ============================================================

// Create a new organization
export async function createOrganization(
  orgName: string
): Promise<ApiResponse<Organization>> {
  return apiClient.post<Organization>('/organizations', { orgName });
}

// List organizations for the current user
export async function getOrganizations(): Promise<ApiResponse<Organization[]>> {
  return apiClient.get<Organization[]>('/organizations');
}

// Get organization members
export async function getOrganizationMembers(
  orgId: string
): Promise<ApiResponse<OrganizationMember[]>> {
  return apiClient.get<OrganizationMember[]>(`/organizations/${orgId}/members`);
}

// Add a member to an organization
export async function addOrganizationMember(
  orgId: string,
  email: string,
  role: OrganizationRole
): Promise<ApiResponse<OrganizationMember>> {
  return apiClient.post<OrganizationMember>(
    `/organizations/${orgId}/members`,
    { email, role }
  );
}
