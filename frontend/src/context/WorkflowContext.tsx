import {
  createContext,
  useContext,
  useCallback,
  type ReactNode,
} from 'react';
import type {
  Recommendation,
  OperatingScheduleItem,
  ActivityEvent,
  Alert,
} from '@/types';
import {
  useRecommendations,
  useUpdateRecommendationStatus,
  useSchedules,
  useUpdateSchedule,
  useResetSchedule,
  useActivities,
  useAlerts,
  useUpdateAlertStatus,
} from '@/hooks/useApi';

interface WorkflowContextValue {
  recommendations: Recommendation[];
  schedules: OperatingScheduleItem[];
  activities: ActivityEvent[];
  alerts: Alert[];
  approveRecommendation: (id: string) => void;
  rejectRecommendation: (id: string, reason?: string) => void;
  updateSchedule: (
    scheduleId: string,
    updated: Partial<OperatingScheduleItem>,
  ) => void;
  resetSchedule: (scheduleId: string) => void;
  createAlert: (alert: Omit<Alert, 'id' | 'detectedAt'>) => Alert;
  updateAlertStatus: (id: string, status: Alert['status']) => void;
  isLoading: boolean;
}

const WorkflowContext = createContext<WorkflowContextValue | null>(null);

export function WorkflowProvider({ children }: { children: ReactNode }) {
  // Use API hooks for operational data
  const { data: recommendationsRes, isLoading: recommendationsLoading } = useRecommendations();
  const { data: schedulesRes, isLoading: schedulesLoading } = useSchedules();
  const { data: activitiesRes, isLoading: activitiesLoading } = useActivities(50);
  const { data: alertsRes, isLoading: alertsLoading } = useAlerts({ status: 'active' });

  const recommendations = recommendationsRes?.data || [];
  const schedules = schedulesRes?.data || [];
  const activities = activitiesRes?.data || [];
  const alerts = alertsRes?.data || [];

  // Mutations
  const updateRecommendationStatusMutation = useUpdateRecommendationStatus();
  const updateScheduleMutation = useUpdateSchedule();
  const resetScheduleMutation = useResetSchedule();
  const updateAlertStatusMutation = useUpdateAlertStatus();

  // Helper to append a timestamped activity event
  const logActivity = useCallback(
    () => {
      // Note: In production, activities would come from the backend.
      // This local state append is for immediate UI feedback only.
    },
    [],
  );

  // Create a new alert via API
  const createAlert = useCallback(
    (alertData: Omit<Alert, 'id' | 'detectedAt'>): Alert => {
      // Note: The API doesn't have a createAlert endpoint yet.
      // For now, this is a local optimistic update. In production, this would call the backend.
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      const dateStr = now.toLocaleDateString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      const newAlert: Alert = {
        ...alertData,
        id: `alert-${Date.now()}`,
        detectedAt: `${dateStr}, ${timeStr}`,
      };
      // In production: await createAlertApi(newAlert);
      logActivity();
      return newAlert;
    },
    [logActivity],
  );

  // Update alert status via API
  const updateAlertStatus = useCallback(
    (id: string, status: Alert['status']) => {
      updateAlertStatusMutation.mutate({ id, status });
    },
    [updateAlertStatusMutation],
  );

  // 1. Approve Recommendation
  const approveRecommendation = useCallback(
    (id: string) => {
      updateRecommendationStatusMutation.mutate({ id, status: 'approved' });
    },
    [updateRecommendationStatusMutation],
  );

  // 2. Reject Recommendation
  const rejectRecommendation = useCallback(
    (id: string, reason?: string) => {
      updateRecommendationStatusMutation.mutate({ id, status: 'rejected', reason });
    },
    [updateRecommendationStatusMutation],
  );

  // 3. Update Schedule
  const updateSchedule = useCallback(
    (scheduleId: string, updated: Partial<OperatingScheduleItem>) => {
      updateScheduleMutation.mutate({ id: scheduleId, updates: updated });
    },
    [updateScheduleMutation],
  );

  // 4. Reset Schedule to Baseline
  const resetSchedule = useCallback(
    (scheduleId: string) => {
      resetScheduleMutation.mutate(scheduleId);
    },
    [resetScheduleMutation],
  );

  const isLoading = recommendationsLoading || schedulesLoading || activitiesLoading || alertsLoading;

  return (
    <WorkflowContext.Provider
      value={{
        recommendations,
        schedules,
        activities,
        alerts,
        approveRecommendation,
        rejectRecommendation,
        updateSchedule,
        resetSchedule,
        createAlert,
        updateAlertStatus,
        isLoading,
      }}
    >
      {children}
    </WorkflowContext.Provider>
  );
}

export function useWorkflow(): WorkflowContextValue {
  const context = useContext(WorkflowContext);
  if (!context) {
    throw new Error('useWorkflow must be used within a WorkflowProvider');
  }
  return context;
}