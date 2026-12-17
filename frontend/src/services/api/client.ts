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
        let backendMessage: string | undefined;
        let fieldErrorDetails: string | undefined;
        try {
          const errBody = (await response.json()) as {
            message?: string;
            detail?: string;
            fieldErrors?: Record<string, string>;
          };
          backendMessage = errBody.message || errBody.detail;
          if (errBody.fieldErrors && Object.keys(errBody.fieldErrors).length > 0) {
            fieldErrorDetails = Object.entries(errBody.fieldErrors)
              .map(([field, msg]) => `${field}: ${msg}`)
              .join('; ');
          }
        } catch {
          // ignore non-JSON error body
        }
        const combinedMessage = fieldErrorDetails
          ? `${backendMessage ? `${backendMessage}: ` : ''}${fieldErrorDetails}`
          : backendMessage;
        if (response.status === 404) {
          return { data: null, error: combinedMessage || 'Resource not found', isLoading: false, isUnavailable: false };
        }
        if (response.status >= 500) {
          return { data: null, error: combinedMessage || 'Backend service unavailable', isLoading: false, isUnavailable: true };
        }
        return { data: null, error: combinedMessage || `HTTP ${response.status}`, isLoading: false, isUnavailable: false };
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

// ============================================================
// Phase 5–11 Backend DTOs & Endpoints (contracts/APIContract.md)
// ============================================================

export interface PageResponseDto<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
}

export interface BuildingDto {
  buildingId: string;
  orgId: string;
  buildingName: string;
  timezone: string;
  createdAt: string;
}

export interface ZoneDto {
  zoneId: string;
  orgId: string;
  buildingId: string;
  floorId: string | null;
  zoneName: string;
  zoneType: 'COMPUTER_LAB' | 'CLASSROOM' | 'FACULTY_OFFICE';
  floorNumber: number | null;
  floorAreaSqm: number;
  maxOccupancy: number;
  ratedHvacKw: number;
  ratedLightingKw: number;
  ratedEquipmentKw: number;
  scheduledOpenLocal: string | null;
  scheduledCloseLocal: string | null;
  createdAt: string;
}

export interface EquipmentDto {
  equipmentId: string;
  orgId: string;
  buildingId: string;
  zoneId: string;
  equipmentCode: string;
  equipmentName: string;
  equipmentType: 'HVAC' | 'LIGHTING' | 'COMPUTER' | 'SERVER' | 'OTHER';
  ratedPowerKw: number;
  status: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
  manufacturer: string | null;
  modelNumber: string | null;
  installedAt: string | null;
  createdAt: string;
}

export interface BuildingEnergySummaryDto {
  buildingId: string;
  buildingName: string;
  timezone: string;
  readingCount: number;
  validEnergyReadings: number;
  totalEnergyKwh: number;
  avgEnergyKwh: number | null;
  peakEnergyKwh: number | null;
  avgOccupancy: number | null;
  firstReadingUtc: string | null;
  lastReadingUtc: string | null;
}

export interface DailyEnergyPointDto {
  date: string;
  totalEnergyKwh: number;
  avgEnergyKwh: number | null;
  readingCount: number;
  avgOccupancy: number | null;
}

export interface HourlyEnergyPointDto {
  timestampUtc: string;
  totalEnergyKwh: number;
  avgEnergyKwh: number | null;
  readingCount: number;
  avgOccupancy: number | null;
}

export interface ZoneComparisonItemDto {
  zoneId: string;
  zoneName: string;
  zoneType: string;
  floorAreaSqm: number;
  totalEnergyKwh: number;
  avgEnergyKwh: number | null;
  energyPerSqm: number | null;
  readingCount: number;
  avgOccupancy: number | null;
}

export interface EnergyReadingDto {
  readingId: number;
  zoneId: string;
  timestampUtc: string;
  intervalMinutes: number;
  energyKwh: number | null;
  occupancyCount: number | null;
  scheduleState: string;
  hvacMode: string;
  equipmentState: string;
  lightingState: string | null;
  outdoorTempC: number | null;
  outdoorHumidityPct: number | null;
  indoorTempC: number | null;
  setpointTempC: number | null;
  isHoliday: boolean;
  dataQualityFlag: string;
}

export interface MlHealthDto {
  status: string;
  model_loaded: boolean;
  model_version: string | null;
  data_classification: string | null;
  zones: string[];
}

export interface PersistedPredictionDto {
  predictionId: string;
  orgId: string;
  buildingId: string;
  zoneId: string;
  timestampUtc: string;
  actualEnergyKwh: number | null;
  expectedKwh: number | null;
  residualScaleKwh: number | null;
  modelUsed: string;
  modelVersion: string;
  predictionStatus: string;
  dataQuality: string;
  dataQualityReasons: string[];
  requestId: string;
  processedAt: string;
}

export interface PersistedAnomalyDto {
  anomalyId: string;
  orgId: string;
  buildingId: string;
  zoneId: string;
  timestampUtc: string;
  actualEnergyKwh: number | null;
  expectedEnergyKwh: number | null;
  residualKwh: number | null;
  thresholdKwh: number | null;
  zScore: number | null;
  direction: string | null;
  anomalyStatus: string;
  anomalyDetected: boolean;
  severity: string | null;
  persistenceIntervals: number;
  dataQuality: string;
  dataQualityReasons: string[];
  modelUsed: string;
  modelVersion: string;
  predictionStatus: string;
  evidence: string[];
  requestId: string;
  processedAt: string;
}

export interface RecommendationDto {
  recommendationId: string;
  orgId: string;
  buildingId: string;
  zoneId: string;
  anomalyId: string;
  policyId: string;
  title: string;
  description: string;
  reason: string;
  actionSummary: string;
  expectedBenefit: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

export interface RecommendationAuditDto {
  auditId: string;
  recommendationId: string;
  orgId: string;
  actorUserId: string;
  action: 'CREATED' | 'APPROVED' | 'REJECTED';
  previousStatus: string | null;
  newStatus: string;
  reason: string | null;
  correlationId: string | null;
  createdAt: string;
}

export interface EquipmentCommandDto {
  commandId: string;
  orgId: string;
  buildingId: string;
  zoneId: string;
  equipmentId: string;
  recommendationId: string;
  policyId: string;
  commandAction: 'ENABLE_WORKSTATION_SLEEP' | 'APPLY_HVAC_SETBACK';
  commandPayload: string;
  status: 'PENDING' | 'SIMULATED' | 'FAILED';
  isSimulated: boolean;
  initiatedBy: string;
  createdAt: string;
  executedAt: string | null;
  resultSummary: string | null;
  failureReason: string | null;
  correlationId: string | null;
}

export interface EquipmentCommandAuditDto {
  auditId: string;
  commandId: string;
  orgId: string;
  actorUserId: string;
  action: 'CREATED' | 'SIMULATED' | 'FAILED';
  previousStatus: string | null;
  newStatus: string;
  details: string | null;
  correlationId: string | null;
  createdAt: string;
}

export interface ZoneSavingsDto {
  zoneVerificationId: string;
  zoneId: string;
  totalIntervals: number;
  scoreableIntervals: number;
  excludedIntervals: number;
  actualKwh: number;
  expectedKwh: number;
  savingsKwh: number;
  savingsPct: number | null;
  uncertaintyKwh: number | null;
  lowerBoundKwh: number | null;
  upperBoundKwh: number | null;
  fractionalSavingsUncertaintyPct: number | null;
  estimatedCostSavings: number | null;
  status: string;
  summary: string;
}

export interface SavingsVerificationDto {
  verificationId: string;
  orgId: string;
  buildingId: string;
  interventionId: string | null;
  baselineStartUtc: string | null;
  baselineEndUtc: string | null;
  reportingStartUtc: string;
  reportingEndUtc: string;
  confidenceLevel: number;
  minScoreableIntervals: number;
  autocorrelationRho: number;
  tariffPerKwh: number | null;
  currencyCode: string | null;
  totalZones: number;
  scoreableZones: number;
  scoreableIntervals: number;
  actualKwh: number;
  expectedKwh: number;
  savingsKwh: number;
  savingsPct: number | null;
  uncertaintyKwh: number | null;
  lowerBoundKwh: number | null;
  upperBoundKwh: number | null;
  fractionalSavingsUncertaintyPct: number | null;
  estimatedCostSavings: number | null;
  costSavingsLowerBound: number | null;
  costSavingsUpperBound: number | null;
  status: string;
  modelVersion: string;
  dataClassification: string;
  requestId: string;
  initiatedBy: string;
  createdAt: string;
  zones: ZoneSavingsDto[];
}

export const getBuildings = (orgId: string) =>
  apiClient.get<BuildingDto[]>(`/organizations/${encodeURIComponent(orgId)}/buildings`);

export const createBuilding = (orgId: string, buildingName: string, timezone: string) =>
  apiClient.post<BuildingDto>(`/organizations/${encodeURIComponent(orgId)}/buildings`, { buildingName, timezone });

export interface FloorDto {
  floorId: string;
  buildingId: string;
  orgId: string;
  floorNumber: number;
  floorName: string | null;
  createdAt: string;
}

export const getFloors = (buildingId: string) =>
  apiClient.get<FloorDto[]>(`/buildings/${encodeURIComponent(buildingId)}/floors`);

export const getZones = (buildingId: string) =>
  apiClient.get<ZoneDto[]>(`/buildings/${encodeURIComponent(buildingId)}/zones`);

export const getZoneEquipment = (zoneId: string) =>
  apiClient.get<EquipmentDto[]>(`/zones/${encodeURIComponent(zoneId)}/equipment`);

export const getBuildingSummary = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<BuildingEnergySummaryDto>(`/buildings/${encodeURIComponent(buildingId)}/analytics/summary`, params);

export const getDailyAnalytics = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<DailyEnergyPointDto[]>(`/buildings/${encodeURIComponent(buildingId)}/analytics/daily`, params);

export const getHourlyAnalytics = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<HourlyEnergyPointDto[]>(`/buildings/${encodeURIComponent(buildingId)}/analytics/hourly`, params);

export const getZoneComparison = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<ZoneComparisonItemDto[]>(`/buildings/${encodeURIComponent(buildingId)}/analytics/zone-comparison`, params);

export const getHistoricalReadings = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<PageResponseDto<EnergyReadingDto>>(`/buildings/${encodeURIComponent(buildingId)}/analytics/readings`, params);

export const getMlHealth = () =>
  apiClient.get<MlHealthDto>('/ml/health');

export const runMlPredictions = (buildingId: string, body: { zoneId?: string; from?: string; to?: string } = {}) =>
  apiClient.post(`/buildings/${encodeURIComponent(buildingId)}/ml/predict`, body);

export const runMlAnomalies = (buildingId: string, body: { zoneId?: string; from?: string; to?: string } = {}) =>
  apiClient.post(`/buildings/${encodeURIComponent(buildingId)}/ml/anomalies`, body);

export const getPersistedPredictions = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<PageResponseDto<PersistedPredictionDto>>(`/buildings/${encodeURIComponent(buildingId)}/ml/predictions`, params);

export const getPersistedAnomalies = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<PageResponseDto<PersistedAnomalyDto>>(`/buildings/${encodeURIComponent(buildingId)}/ml/anomalies`, params);

export const generateRecommendations = (buildingId: string, body: { zoneId?: string; from?: string; to?: string } = {}) =>
  apiClient.post(`/buildings/${encodeURIComponent(buildingId)}/recommendations/generate`, body);

export const getBuildingRecommendations = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<PageResponseDto<RecommendationDto>>(`/buildings/${encodeURIComponent(buildingId)}/recommendations`, params);

export const approveRecommendation = (recommendationId: string) =>
  apiClient.post<RecommendationDto>(`/recommendations/${encodeURIComponent(recommendationId)}/approve`);

export const rejectRecommendation = (recommendationId: string, reason: string) =>
  apiClient.post<RecommendationDto>(`/recommendations/${encodeURIComponent(recommendationId)}/reject`, { reason });

export const getRecommendationAudit = (recommendationId: string) =>
  apiClient.get<RecommendationAuditDto[]>(`/recommendations/${encodeURIComponent(recommendationId)}/audit`);

export const createEquipmentCommand = (
  recommendationId: string,
  equipmentId: string,
  commandAction: 'ENABLE_WORKSTATION_SLEEP' | 'APPLY_HVAC_SETBACK',
) =>
  apiClient.post<EquipmentCommandDto>(`/recommendations/${encodeURIComponent(recommendationId)}/commands`, {
    equipmentId,
    commandAction,
  });

export const simulateEquipmentCommand = (commandId: string) =>
  apiClient.post<EquipmentCommandDto>(`/commands/${encodeURIComponent(commandId)}/simulate`);

export const getBuildingCommands = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<PageResponseDto<EquipmentCommandDto>>(`/buildings/${encodeURIComponent(buildingId)}/commands`, params);

export const getCommandAudit = (commandId: string) =>
  apiClient.get<EquipmentCommandAuditDto[]>(`/commands/${encodeURIComponent(commandId)}/audit`);

export const verifyBuildingSavings = (
  buildingId: string,
  body: {
    reportingStartUtc: string;
    reportingEndUtc: string;
    interventionId?: string;
    baselineStartUtc?: string;
    baselineEndUtc?: string;
    confidenceLevel?: number;
    minScoreableIntervals?: number;
    autocorrelationRho?: number;
    tariffPerKwh?: number;
    currencyCode?: string;
  },
) => apiClient.post<SavingsVerificationDto>(`/buildings/${encodeURIComponent(buildingId)}/savings/verify`, body);

export const getBuildingSavings = (buildingId: string, params?: Record<string, string>) =>
  apiClient.get<PageResponseDto<SavingsVerificationDto>>(`/buildings/${encodeURIComponent(buildingId)}/savings`, params);
