/* ============================================================
   WattWise Core Type Definitions
   CSIT-CY Department Model: 12 Spaces (6 Classrooms + 6 Labs)
   No building/floor/zone hierarchy
   ============================================================ */

// --- Auth ---
export interface BackendUserProfile {
  userId?: string;
  id?: string;
  fullName?: string;
  name?: string;
  email?: string;
  role?: OrganizationRole | 'admin' | 'operator' | 'analyst' | 'viewer';
}

export interface AdminUser {
  id: string;
  name: string;
  fullName?: string;
  email: string;
  role: 'admin' | 'operator' | 'analyst' | 'viewer';
}

export interface AuthState {
  user: AdminUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

// --- Department ---
export interface Department {
  id: string;
  name: string;
  code: string;
  campus: string;
  totalRooms: number;
  totalMonitoredRooms: number;
  status: 'operational' | 'monitoring' | 'under_maintenance';
  statusLabel: string;
  address?: string;
  totalEnergyKwh: number;
  expectedBaselineKwh: number;
  baselineVariancePercent: number;
}

// --- Room ---
export type RoomType = 'classroom' | 'lab';

export type RoomEnergyStatus =
  | 'within_baseline'
  | 'elevated'
  | 'potential_waste';

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  zoneCode?: string;
  roomNumber?: string;
  zoneType?: string;
  buildingId?: string;
  buildingName?: string;
  floorNumber?: number | null;
  floorName?: string | null;
  floorAreaSqm?: number;
  ratedHvacKw?: number;
  ratedLightingKw?: number;
  ratedEquipmentKw?: number;
  capacity: number;
  currentOccupancy: number;
  isOccupied: boolean;
  scheduleStatus: 'in_schedule' | 'outside_schedule';
  scheduleSummary: string;
  equipmentCount: number;
  energyKwh: number;
  baselineKwh: number;
  variancePercent: number;
  status: RoomEnergyStatus;
  statusLabel: string;
}

// Room table display row
export interface RoomEnergyRow {
  id: string;
  name: string;
  type: RoomType;
  zoneCode?: string;
  floorNumber?: number | null;
  floorName?: string | null;
  occupancyCount: number;
  capacity: number;
  isOccupied: boolean;
  scheduleStatus: 'in_schedule' | 'outside_schedule';
  energyKwh: number;
  baselineKwh: number;
  variancePercent: number;
  status: RoomEnergyStatus;
  statusLabel: string;
}

// --- Equipment ---
export type EquipmentType =
  | 'ac'
  | 'fan'
  | 'light'
  | 'computer'
  | 'lab_equipment'
  | 'projector'
  | 'other';

export type EquipmentState = 'on' | 'off' | 'standby' | 'unknown';

export interface Equipment {
  id: string;
  roomId: string;
  roomName: string;
  name: string;
  type: EquipmentType;
  ratedPowerWatts: number;
  state: EquipmentState;
  operatingSchedule: string;
  lastReportedState: string;
  dataSource: 'sensor' | 'manual' | 'simulated';
}

// --- Operating Schedule Item ---
export type OperatingMode =
  | 'active_session'
  | 'auto_sleep'
  | 'continuous_storage'
  | 'continuous_vent'
  | 'thermostat_setback'
  | 'event_reservation'
  | 'schedule_linked'
  | 'timed_ventilation';

export interface OperatingScheduleItem {
  id: string;
  roomId: string;
  roomName: string;
  equipmentId?: string;
  equipmentName: string;
  equipmentType: EquipmentType;
  operatingDays: string; // e.g. "Mon-Fri" or "Daily"
  startTime: string;     // "08:00"
  endTime: string;       // "18:00"
  operatingMode: OperatingMode;
  operatingModeLabel: string;
  status: 'active' | 'modified' | 'baseline';
  setbackTemperature?: number; // Optional °C setback for ACs
  isCriticalLifeSafety?: boolean; // Critical storage / safety systems
  lastModified: string;
}

// --- Alert ---
export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertStatus = 'active' | 'acknowledged' | 'resolved' | 'dismissed';

export interface Alert {
  id: string;
  roomId: string;
  roomName: string;
  severity: AlertSeverity;
  status: AlertStatus;
  title: string;
  description: string;
  evidence: string;
  threshold?: string;
  occupancyContext?: string;
  scheduleContext?: string;
  investigationSteps?: string[];
  detectedAt: string;
  resolvedAt?: string;
}

// --- Recommendation ---
export type RecommendationPriority = 'high' | 'medium' | 'low';
export type RecommendationStatus = 'pending' | 'approved' | 'rejected' | 'simulated';

export interface Recommendation {
  id: string;
  roomId: string;
  roomName: string;
  equipmentId?: string;
  equipmentName?: string;
  title: string;
  priority: RecommendationPriority;
  status: RecommendationStatus;
  detectionDate: string;
  evidence: string;
  occupancyContext: string;
  currentSchedule: string;
  proposedAction: string;
  proposedSchedule: string;
  expectedOperationalImpact: string;
  estimatedSavingsKwh: number;
  estimatedSavingsPercent: number;
  rationale: string;
  limitationsAndAssumptions: string;
  simulationId?: string;
  reviewedAt?: string;
}

// --- Simulation ---
export type SimulationStatus = 'idle' | 'running' | 'completed' | 'cancelled';

export interface SimulationResult {
  simulationId: string;
  recommendationId: string;
  roomName: string;
  equipmentName: string;
  baselineModelKwh: number;
  proposedModelKwh: number;
  estimatedDiffKwh: number;
  estimatedDiffPercent: number;
  simulatedPeriod: string;
  assumptions: string[];
  operationalFeasibility: 'high' | 'medium' | 'requires_supervision';
  status: 'completed' | 'neutral_impact' | 'negative_impact';
  completedAt: string;
}

export interface SimulationRun {
  id: string;
  recommendationId: string;
  title: string;
  roomName: string;
  equipmentName: string;
  originalSchedule: string;
  proposedSchedule: string;
  status: SimulationStatus;
  progressPercent: number;
  result?: SimulationResult;
}

// --- Energy Reading & Chart ---
export type TimeRange = 'today' | '7d' | '30d';
export type AnalyticsDateRange = 'today' | '7d' | '30d' | '90d' | 'custom';
export type AggregationInterval = 'interval' | 'daily' | 'weekly' | 'monthly';

export interface RoomAnalyticsSummary {
  id: string;
  name: string;
  type: RoomType;
  actualKwh: number;
  baselineKwh: number;
  varianceKwh: number;
  variancePercent: number | null; // null if baseline is zero or unavailable (displayed as N/A)
  shareOfTotalPercent: number;
  status: RoomEnergyStatus;
  statusLabel: string;
  hasActiveAlert: boolean;
  alertTitle?: string;
  alertId?: string;
}

export interface ChartDataPoint {
  time: string;
  actualKwh: number | null;
  baselineKwh: number;
  demandKw?: number;
}

export interface EnergyReading {
  timestamp: string;
  roomId?: string;
  energyKwh: number;
  baselineKwh?: number;
  demandKw?: number;
  occupancy?: number;
  temperature?: number;
}

// --- Savings Verification ---
export type DataQuality = 'synthetic' | 'estimated' | 'simulated' | 'verified';

export type VerificationStatus =
  | 'not_started'
  | 'awaiting_post_data'
  | 'in_progress'
  | 'verified_positive'
  | 'no_savings'
  | 'negative_result'
  | 'inconclusive';

export type ImplementationStatus =
  | 'not_implemented'
  | 'pilot_trial'
  | 'fully_implemented'
  | 'unknown';

export interface VerificationRecord {
  id: string;
  recommendationId: string;
  recommendationTitle: string;
  roomId: string;
  roomName: string;
  equipmentId?: string;
  equipmentName?: string;
  implementationStatus: ImplementationStatus;
  baselinePeriod: { start: string; end: string; label: string };
  postActionPeriod?: { start: string; end: string; label: string };
  baselineKwh: number;
  postActionKwh: number | null;
  measuredDifferenceKwh: number | null;
  percentageReduction: number | null;
  simulatedSavingsKwh?: number;
  status: VerificationStatus;
  statusLabel: string;
  isAdjusted: boolean;
  adjustmentNotes?: string;
  dataQualityNotes: string[];
  evidenceSummary: string;
  reviewedAt?: string;
}

export interface VerificationMetrics {
  totalRecords: number;
  completedRecords: number;
  pendingRecords: number;
  inconclusiveRecords: number;
  totalVerifiedSavingsKwh: number | null; // null if no records genuinely verified
  totalVerifiedCostSavings: number | null; // null if tariff or savings not verified
  statusLabel: string;
}

export interface SavingsReport {
  id: string;
  period: string;
  startDate: string;
  endDate: string;
  baselineKwh: number;
  actualKwh: number;
  savingsKwh: number;
  savingsPercent: number;
  financialEstimate?: number;
  tariffPerKwh?: number;
  avoidedEmissionsKg?: number;
  emissionFactor?: number;
  dataQuality: DataQuality;
  methodology: string;
  isConclusive: boolean;
}

// --- Energy Reports ---
export type EnergyReportCategory =
  | 'consumption'
  | 'room_breakdown'
  | 'inefficiency'
  | 'recommendation_action'
  | 'savings_verification';

export type RoomTypeFilter = 'all' | 'classroom' | 'lab';

export interface ReportPayload {
  id: string;
  category: EnergyReportCategory;
  generatedAt: string;
  period: string;
  data: unknown;
  summary: string;
  isConclusive: boolean;
}

export interface ReportFilterOptions {
  category: EnergyReportCategory;
  dateRange: AnalyticsDateRange;
  customStart?: string;
  customEnd?: string;
  roomType?: RoomTypeFilter; // 'all' | 'classroom' | 'lab'
  roomId: string; // 'all' | specific room id
}

// --- Activity & Audit ---
export interface ActivityEvent {
  id: string;
  timestamp: string;
  type: 'alert' | 'recommendation' | 'schedule' | 'simulation';
  title: string;
  description: string;
  source: 'simulated' | 'demo';
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  action: string;
  target: string;
  details: string;
}

// --- Audit Log Event ---
export interface AuditLogEvent {
  id: string;
  timestamp: string;
  user: string;
  user_role: 'admin' | 'faculty' | 'student';
  action_type: 'recommendation_approval' | 'schedule_modification' | 'equipment_command' | 'admin_action';
  affected_resource: string;
  outcome: 'success' | 'failed' | 'pending';
  details?: string;
}

// --- Organization ---
export type OrganizationRole = 'ADMIN' | 'OPERATOR' | 'ANALYST' | 'VIEWER';

export interface Organization {
  orgId: string;
  orgName: string;
}

export interface OrganizationMember {
  userId: string;
  fullName: string;
  email: string;
  role: OrganizationRole;
}

export interface CreateOrganizationRequest {
  orgName: string;
}

export interface AddMemberRequest {
  email: string;
  role: OrganizationRole;
}

// --- Dashboard Aggregates ---
export interface DashboardMetrics {
  energyConsumedToday: number;
  currentDemandKw: number;
  potentialWasteAlerts: number;
  baselineVarianceKwh: number;
  baselineVariancePercent: number;
  baselineExpectedKwh: number;
}

export interface RoomSummary {
  id: string;
  name: string;
  type: RoomType;
  occupancy: number;
  energyKwh: number;
  equipmentOn: number;
  equipmentTotal: number;
  status: 'normal' | 'attention' | 'critical';
}

// --- API Wrapper ---
export interface ApiResponse<T> {
  data: T;
  message?: string;
  timestamp: string;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}