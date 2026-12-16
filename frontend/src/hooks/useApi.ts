import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getRooms,
  getRoom,
  getEquipment,
  getAlerts,
  updateAlertStatus,
  getTelemetry,
  getRoomAnalytics,
  getAggregatedTelemetry,
  getRecommendations,
  updateRecommendationStatus,
  getSchedules,
  updateSchedule,
  resetSchedule,
  getActivities,
  getVerificationRecords,
  getReport,
  exportReportCsv,
  getCurrentDemand,
  checkBackendHealth,
  getDepartmentInventory,
  getOrganizations,
  getOrganizationMembers,
  createOrganization,
  addOrganizationMember,
} from '@/services/api';
import type {
  Recommendation,
  OperatingScheduleItem,
  VerificationRecord,
  ReportFilterOptions,
  AnalyticsDateRange,
  AggregationInterval,
  Alert,
  Department,
  OrganizationRole,
} from '@/types';

// ============================================================
// Backend Health Check
// ============================================================

export function useBackendHealth() {
  return useQuery({
    queryKey: ['backend-health'],
    queryFn: checkBackendHealth,
    staleTime: 30000, // 30 seconds
    retry: 1,
  });
}

// ============================================================
// Department (Static Inventory - Always Available)
// ============================================================

export function useDepartment(): { department: Department; isStatic: true } {
  // Static department inventory - always available, no loading state needed
  return { department: getDepartmentInventory(), isStatic: true };
}

// ============================================================
// Rooms - Operational Data
// ============================================================

export function useRooms() {
  return useQuery({
    queryKey: ['rooms'],
    queryFn: getRooms,
    staleTime: 60000, // 1 minute
    retry: 1,
  });
}

export function useRoom(roomId: string) {
  return useQuery({
    queryKey: ['rooms', roomId],
    queryFn: () => getRoom(roomId),
    enabled: !!roomId,
    staleTime: 60000,
    retry: 1,
  });
}

// ============================================================
// Equipment - Operational Data
// ============================================================

export function useEquipment(roomId?: string) {
  return useQuery({
    queryKey: ['equipment', roomId || 'all'],
    queryFn: () => getEquipment(roomId),
    staleTime: 60000,
    retry: 1,
  });
}

// ============================================================
// Alerts - Operational Data
// ============================================================

export function useAlerts(filters?: { status?: Alert['status']; roomId?: string }) {
  return useQuery({
    queryKey: ['alerts', filters],
    queryFn: () => getAlerts(filters),
    staleTime: 30000,
    retry: 1,
  });
}

export function useUpdateAlertStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: Alert['status'] }) =>
      updateAlertStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

// ============================================================
// Telemetry / Historical Data - Operational Data
// ============================================================

export function useTelemetry(
  range: AnalyticsDateRange,
  customStart?: string,
  customEnd?: string
) {
  return useQuery({
    queryKey: ['telemetry', range, customStart, customEnd],
    queryFn: () => getTelemetry(range, customStart, customEnd),
    staleTime: 60000,
    retry: 1,
  });
}

export function useRoomAnalytics(
  range: AnalyticsDateRange,
  customStart?: string,
  customEnd?: string
) {
  return useQuery({
    queryKey: ['room-analytics', range, customStart, customEnd],
    queryFn: () => getRoomAnalytics(range, customStart, customEnd),
    staleTime: 60000,
    retry: 1,
  });
}

export function useAggregatedTelemetry(
  range: AnalyticsDateRange,
  aggregation: AggregationInterval,
  customStart?: string,
  customEnd?: string
) {
  return useQuery({
    queryKey: ['telemetry', 'aggregated', range, aggregation, customStart, customEnd],
    queryFn: () => getAggregatedTelemetry(range, aggregation, customStart, customEnd),
    staleTime: 60000,
    retry: 1,
  });
}

export function useCurrentDemand() {
  return useQuery({
    queryKey: ['current-demand'],
    queryFn: getCurrentDemand,
    staleTime: 10000, // 10 seconds for real-time feel
    retry: 1,
    refetchInterval: 30000, // Refetch every 30 seconds
  });
}

// ============================================================
// Recommendations - Operational Data
// ============================================================

export function useRecommendations(filters?: { status?: Recommendation['status']; roomId?: string }) {
  return useQuery({
    queryKey: ['recommendations', filters],
    queryFn: () => getRecommendations(filters),
    staleTime: 60000,
    retry: 1,
  });
}

export function useUpdateRecommendationStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: Recommendation['status']; reason?: string }) =>
      updateRecommendationStatus(id, status, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

// ============================================================
// Schedules - Operational Data
// ============================================================

export function useSchedules(roomId?: string) {
  return useQuery({
    queryKey: ['schedules', roomId || 'all'],
    queryFn: () => getSchedules(roomId),
    staleTime: 60000,
    retry: 1,
  });
}

export function useUpdateSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<OperatingScheduleItem> }) =>
      updateSchedule(id, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

export function useResetSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => resetSchedule(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

// ============================================================
// Activity / Audit - Operational Data
// ============================================================

export function useActivities(limit?: number) {
  return useQuery({
    queryKey: ['activities', limit],
    queryFn: () => getActivities(limit),
    staleTime: 30000,
    retry: 1,
  });
}

// ============================================================
// Audit Logs — Backend endpoint not confirmed
// ============================================================

export function useAuditLogs(_filters?: {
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
}) {
  // Audit endpoint not implemented in backend — return explicitly unavailable
  return useQuery({
    queryKey: ['audit-logs'],
    queryFn: async () => ({
      data: null,
      error: null,
      isLoading: false,
      isUnavailable: true,
    }),
    staleTime: 60000,
    retry: false,
  });
}

// ============================================================
// Verification / M&V - Operational Data
// ============================================================

export function useVerificationRecords(filters?: { roomId?: string; status?: VerificationRecord['status'] }) {
  return useQuery({
    queryKey: ['verification', filters],
    queryFn: () => getVerificationRecords(filters),
    staleTime: 60000,
    retry: 1,
  });
}

// ============================================================
// Reports - Operational Data
// ============================================================

export function useReport(filters: ReportFilterOptions) {
  return useQuery({
    queryKey: ['report', filters],
    queryFn: () => getReport(filters),
    staleTime: 60000,
    retry: 1,
    enabled: !!filters.category,
  });
}

export function useExportReport() {
  return useMutation({
    mutationFn: (filters: ReportFilterOptions) => exportReportCsv(filters),
  });
}

// ============================================================
// Organization - Operational Data
// ============================================================

export function useOrganizations() {
  return useQuery({
    queryKey: ['organizations'],
    queryFn: getOrganizations,
    staleTime: 60000,
    retry: 1,
  });
}

export function useOrganizationMembers(orgId?: string) {
  return useQuery({
    queryKey: ['organization-members', orgId],
    queryFn: () => getOrganizationMembers(orgId!),
    enabled: !!orgId,
    staleTime: 60000,
    retry: 1,
  });
}

export function useCreateOrganization() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orgName: string) => createOrganization(orgName),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
  });
}

export function useAddOrganizationMember() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ orgId, email, role }: { orgId: string; email: string; role: OrganizationRole }) =>
      addOrganizationMember(orgId, email, role),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['organization-members', variables.orgId] });
    },
  });
}