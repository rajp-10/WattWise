import type {
  Room,
  Equipment,
  Alert,
  Recommendation,
  OperatingScheduleItem,
  ActivityEvent,
  VerificationRecord,
  ChartDataPoint,
  Department,
  AnalyticsDateRange,
  AggregationInterval,
  RoomAnalyticsSummary,
  ReportFilterOptions,
  ReportPayload,
} from '@/types';

/**
 * Centralized API Service Layer for WattWise
 *
 * All operational data fetching goes through this service.
 * In production, this connects to the Java backend.
 * For integration-ready development, returns proper empty/unavailable states
 * when backend is not connected.
 */

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

interface ApiResponse<T> {
  data: T | null;
  error: string | null;
  isLoading: boolean;
  isUnavailable: boolean; // True when backend is not connected/configured
}

async function fetchApi<T>(
  endpoint: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  const url = `${API_BASE}${endpoint}`;

  try {
    const response = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
      ...options,
    });

    if (!response.ok) {
      if (response.status === 404) {
        return { data: null, error: 'Resource not found', isLoading: false, isUnavailable: false };
      }
      if (response.status >= 500) {
        return { data: null, error: 'Backend service unavailable', isLoading: false, isUnavailable: true };
      }
      return { data: null, error: `HTTP ${response.status}`, isLoading: false, isUnavailable: false };
    }

    const data = await response.json();
    return { data, error: null, isLoading: false, isUnavailable: false };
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

// ============================================================
// Department & Static Inventory (Preserved - 6 classrooms + 6 labs)
// ============================================================

export async function getDepartment(): Promise<ApiResponse<Department>> {
  return fetchApi<Department>('/department');
}

// Static department inventory - these are configuration, not operational data
export const DEPARTMENT_INVENTORY: Department = {
  id: 'dept-csit-cy',
  name: 'CSIT-CY Department',
  code: 'CSIT-CY',
  campus: 'North Campus',
  totalRooms: 12,
  totalMonitoredRooms: 12,
  status: 'operational',
  statusLabel: 'Operational',
  address: 'CSIT Building, Academic District, University North Campus',
  totalEnergyKwh: 0,
  expectedBaselineKwh: 0,
  baselineVariancePercent: 0,
};

export function getDepartmentInventory(): Department {
  return DEPARTMENT_INVENTORY;
}

// ============================================================
// Rooms - Operational Data (Requires Backend)
// ============================================================

export async function getRooms(): Promise<ApiResponse<Room[]>> {
  return fetchApi<Room[]>('/rooms');
}

export async function getRoom(roomId: string): Promise<ApiResponse<Room>> {
  return fetchApi<Room>(`/rooms/${roomId}`);
}

// ============================================================
// Equipment - Operational Data (Requires Backend)
// ============================================================

export async function getEquipment(roomId?: string): Promise<ApiResponse<Equipment[]>> {
  const endpoint = roomId ? `/rooms/${roomId}/equipment` : '/equipment';
  return fetchApi<Equipment[]>(endpoint);
}

// ============================================================
// Alerts - Operational Data (Requires Backend)
// ============================================================

export async function getAlerts(filters?: { status?: Alert['status']; roomId?: string }): Promise<ApiResponse<Alert[]>> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.roomId) params.set('roomId', filters.roomId);
  const query = params.toString() ? `?${params.toString()}` : '';
  return fetchApi<Alert[]>(`/alerts${query}`);
}

export async function updateAlertStatus(id: string, status: Alert['status']): Promise<ApiResponse<Alert>> {
  return fetchApi<Alert>(`/alerts/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

// ============================================================
// Telemetry / Historical Data - Operational Data (Requires Backend)
// ============================================================

export async function getTelemetry(
  range: AnalyticsDateRange,
  customStart?: string,
  customEnd?: string
): Promise<ApiResponse<{ points: ChartDataPoint[]; activeDays: number; rangeLabel: string }>> {
  const params = new URLSearchParams();
  params.set('range', range);
  if (customStart) params.set('start', customStart);
  if (customEnd) params.set('end', customEnd);
  return fetchApi<{ points: ChartDataPoint[]; activeDays: number; rangeLabel: string }>(`/telemetry?${params.toString()}`);
}

export async function getRoomAnalytics(
  range: AnalyticsDateRange,
  customStart?: string,
  customEnd?: string
): Promise<ApiResponse<RoomAnalyticsSummary[]>> {
  const params = new URLSearchParams();
  params.set('range', range);
  if (customStart) params.set('start', customStart);
  if (customEnd) params.set('end', customEnd);
  return fetchApi<RoomAnalyticsSummary[]>(`/analytics/rooms?${params.toString()}`);
}

export async function getAggregatedTelemetry(
  range: AnalyticsDateRange,
  aggregation: AggregationInterval,
  customStart?: string,
  customEnd?: string
): Promise<ApiResponse<ChartDataPoint[]>> {
  const params = new URLSearchParams();
  params.set('range', range);
  params.set('aggregation', aggregation);
  if (customStart) params.set('start', customStart);
  if (customEnd) params.set('end', customEnd);
  return fetchApi<ChartDataPoint[]>(`/telemetry/aggregated?${params.toString()}`);
}

// ============================================================
// Recommendations - Operational Data (Requires Backend)
// ============================================================

export async function getRecommendations(filters?: { status?: Recommendation['status']; roomId?: string }): Promise<ApiResponse<Recommendation[]>> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.roomId) params.set('roomId', filters.roomId);
  const query = params.toString() ? `?${params.toString()}` : '';
  return fetchApi<Recommendation[]>(`/recommendations${query}`);
}

export async function updateRecommendationStatus(
  id: string,
  status: Recommendation['status'],
  reason?: string
): Promise<ApiResponse<Recommendation>> {
  return fetchApi<Recommendation>(`/recommendations/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, reason }),
  });
}

// ============================================================
// Schedules - Operational Data (Requires Backend)
// ============================================================

export async function getSchedules(roomId?: string): Promise<ApiResponse<OperatingScheduleItem[]>> {
  const endpoint = roomId ? `/rooms/${roomId}/schedules` : '/schedules';
  return fetchApi<OperatingScheduleItem[]>(endpoint);
}

export async function updateSchedule(
  id: string,
  updates: Partial<OperatingScheduleItem>
): Promise<ApiResponse<OperatingScheduleItem>> {
  return fetchApi<OperatingScheduleItem>(`/schedules/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function resetSchedule(id: string): Promise<ApiResponse<OperatingScheduleItem>> {
  return fetchApi<OperatingScheduleItem>(`/schedules/${id}/reset`, {
    method: 'POST',
  });
}

// ============================================================
// Activity / Audit - Operational Data (Requires Backend)
// ============================================================

export async function getActivities(limit?: number): Promise<ApiResponse<ActivityEvent[]>> {
  const params = limit ? `?limit=${limit}` : '';
  return fetchApi<ActivityEvent[]>(`/activities${params}`);
}

// ============================================================
// Verification / M&V - Operational Data (Requires Backend)
// ============================================================

export async function getVerificationRecords(filters?: { roomId?: string; status?: VerificationRecord['status'] }): Promise<ApiResponse<VerificationRecord[]>> {
  const params = new URLSearchParams();
  if (filters?.roomId) params.set('roomId', filters.roomId);
  if (filters?.status) params.set('status', filters.status);
  const query = params.toString() ? `?${params.toString()}` : '';
  return fetchApi<VerificationRecord[]>(`/verification${query}`);
}

// ============================================================
// Reports - Operational Data (Requires Backend)
// ============================================================

export async function getReport(filters: ReportFilterOptions): Promise<ApiResponse<ReportPayload>> {
  return fetchApi<ReportPayload>('/reports', {
    method: 'POST',
    body: JSON.stringify(filters),
  });
}

export async function exportReportCsv(filters: ReportFilterOptions): Promise<ApiResponse<Blob>> {
  const response = await fetch(`${API_BASE}/reports/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(filters),
  });

  if (!response.ok) {
    return { data: null, error: `HTTP ${response.status}`, isLoading: false, isUnavailable: response.status >= 500 };
  }

  const blob = await response.blob();
  return { data: blob, error: null, isLoading: false, isUnavailable: false };
}

// ============================================================
// Current Demand (Real-time) - Operational Data (Requires Backend)
// ============================================================

export async function getCurrentDemand(): Promise<ApiResponse<{ currentDemandKw: number; timestamp: string }>> {
  return fetchApi<{ currentDemandKw: number; timestamp: string }>('/telemetry/current-demand');
}

// ============================================================
// Helper: Check if backend is available
// ============================================================

export async function checkBackendHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/health`, { method: 'HEAD' });
    return response.ok;
  } catch {
    return false;
  }
}

// ============================================================
// Organizations — Re-export from authenticated client
// ============================================================

export { createOrganization, getOrganizations, getOrganizationMembers, addOrganizationMember } from './api/client';