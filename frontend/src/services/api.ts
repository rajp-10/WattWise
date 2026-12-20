import type {
  Room,
  Equipment,
  Alert,
  Recommendation,
  OperatingScheduleItem,
  ActivityEvent,
  AuditLogEvent,
  VerificationRecord,
  ChartDataPoint,
  Department,
  AnalyticsDateRange,
  AggregationInterval,
  RoomAnalyticsSummary,
  ReportFilterOptions,
  ReportPayload,
} from '@/types';
import {
  apiClient,
  type ApiResponse,
  getFloors,
  getZones,
  getZoneEquipment,
  getBuildingSummary,
  getDailyAnalytics,
  getHourlyAnalytics,
  getZoneComparison,
  getPersistedPredictions,
  getPersistedAnomalies,
  getBuildingRecommendations,
  getRecommendationAudit,
  approveRecommendation,
  rejectRecommendation,
  getBuildingCommands,
  getCommandAudit,
  getBuildingSavings,
  getMlHealth,
  type ZoneDto,
  type EquipmentDto,
  type PersistedAnomalyDto,
  type RecommendationDto,
  type EquipmentCommandDto,
  type SavingsVerificationDto,
} from './api/client';
import { getActiveBuildingScope } from '@/context/OrgContext';

export {
  createOrganization,
  getOrganizations,
  getOrganizationMembers,
  addOrganizationMember,
  getBuildings,
  createBuilding,
  getFloors,
  getZones,
  getZoneEquipment,
  getBuildingSummary,
  getDailyAnalytics,
  getHourlyAnalytics,
  getZoneComparison,
  getHistoricalReadings,
  getMlHealth,
  runMlPredictions,
  runMlAnomalies,
  getPersistedPredictions,
  getPersistedAnomalies,
  generateRecommendations,
  getBuildingRecommendations,
  approveRecommendation,
  rejectRecommendation,
  getRecommendationAudit,
  createEquipmentCommand,
  simulateEquipmentCommand,
  getBuildingCommands,
  getCommandAudit,
  verifyBuildingSavings,
  getBuildingSavings,
} from './api/client';

function ok<T>(data: T): ApiResponse<T> {
  return { data, error: null, isLoading: false, isUnavailable: false };
}

function mapZoneType(zoneType: ZoneDto['zoneType']): Room['type'] {
  return zoneType === 'COMPUTER_LAB' ? 'lab' : 'classroom';
}

function mapEquipmentType(type: EquipmentDto['equipmentType']): Equipment['type'] {
  switch (type) {
    case 'HVAC':
      return 'ac';
    case 'LIGHTING':
      return 'light';
    case 'COMPUTER':
    case 'SERVER':
      return 'computer';
    default:
      return 'other';
  }
}

function mapAnomalySeverity(severity: string | null): Alert['severity'] {
  const s = (severity || '').toUpperCase();
  if (s === 'HIGH' || s === 'CRITICAL') return 'critical';
  if (s === 'MEDIUM') return 'warning';
  return 'info';
}

function mapAnomalyToAlert(a: PersistedAnomalyDto, zones: ZoneDto[]): Alert {
  const zone = zones.find((z) => z.zoneId === a.zoneId);
  return {
    id: a.anomalyId,
    roomId: a.zoneId,
    roomName: zone?.zoneName || a.zoneId,
    severity: mapAnomalySeverity(a.severity),
    status: a.anomalyStatus === 'ANOMALY' ? 'active' : 'acknowledged',
    title: `${a.anomalyStatus}: ${zone?.zoneName || a.zoneId}`,
    description:
      a.evidence && a.evidence.length > 0
        ? a.evidence.join('; ')
        : `Observed ${a.actualEnergyKwh ?? 'N/A'} kWh vs expected ${a.expectedEnergyKwh ?? 'N/A'} kWh`,
    evidence: (a.evidence || []).join('; ') || `Residual ${a.residualKwh ?? 'N/A'} kWh (z=${a.zScore ?? 'N/A'})`,
    threshold: a.thresholdKwh != null ? `${a.thresholdKwh} kWh` : undefined,
    detectedAt: a.timestampUtc,
  };
}

function mapRecommendation(r: RecommendationDto, zones: ZoneDto[]): Recommendation {
  const zone = zones.find((z) => z.zoneId === r.zoneId);
  const statusMap: Record<RecommendationDto['status'], Recommendation['status']> = {
    PENDING: 'pending',
    APPROVED: 'approved',
    REJECTED: 'rejected',
  };
  return {
    id: r.recommendationId,
    roomId: r.zoneId,
    roomName: zone?.zoneName || r.zoneId,
    title: r.title,
    priority: 'high',
    status: statusMap[r.status],
    detectionDate: r.createdAt,
    evidence: r.reason,
    occupancyContext: `Policy: ${r.policyId}`,
    currentSchedule: zone?.scheduledOpenLocal && zone?.scheduledCloseLocal
      ? `${zone.scheduledOpenLocal}–${zone.scheduledCloseLocal}`
      : 'Configured in building',
    proposedAction: r.actionSummary,
    proposedSchedule: r.policyId,
    expectedOperationalImpact: r.expectedBenefit || 'Pending post-implementation verification',
    estimatedSavingsKwh: 0,
    estimatedSavingsPercent: 0,
    rationale: r.description,
    limitationsAndAssumptions: r.expectedBenefit || 'Actual savings require Phase 11 verification.',
    reviewedAt: r.reviewedAt || undefined,
  };
}

function mapSavingsStatus(status: string): VerificationRecord['status'] {
  switch (status) {
    case 'VERIFIED_SAVINGS':
      return 'verified_positive';
    case 'INCREASED_USAGE':
      return 'negative_result';
    case 'INCONCLUSIVE':
      return 'inconclusive';
    default:
      return 'awaiting_post_data';
  }
}

function mapSavingsToRecord(s: SavingsVerificationDto): VerificationRecord {
  const firstZone = s.zones?.[0];
  return {
    id: s.verificationId,
    recommendationId: s.interventionId || s.verificationId,
    recommendationTitle: s.interventionId
      ? `Intervention ${s.interventionId}`
      : `Building ${s.buildingId} Verification`,
    roomId: firstZone?.zoneId || s.buildingId,
    roomName: firstZone?.zoneId || s.buildingId,
    implementationStatus: 'fully_implemented',
    baselinePeriod: {
      start: s.baselineStartUtc || s.reportingStartUtc,
      end: s.baselineEndUtc || s.reportingStartUtc,
      label: s.baselineStartUtc ? `${s.baselineStartUtc.slice(0, 10)} → ${(s.baselineEndUtc || '').slice(0, 10)}` : 'Counterfactual baseline',
    },
    postActionPeriod: {
      start: s.reportingStartUtc,
      end: s.reportingEndUtc,
      label: `${s.reportingStartUtc.slice(0, 10)} → ${s.reportingEndUtc.slice(0, 10)}`,
    },
    baselineKwh: s.expectedKwh,
    postActionKwh: s.actualKwh,
    measuredDifferenceKwh: s.savingsKwh,
    percentageReduction: s.savingsPct,
    status: mapSavingsStatus(s.status),
    statusLabel: s.status.replace(/_/g, ' '),
    isAdjusted: true,
    dataQualityNotes: [
      `Model ${s.modelVersion}`,
      `90% CI: [${s.lowerBoundKwh ?? 'N/A'}, ${s.upperBoundKwh ?? 'N/A'}] kWh`,
      s.estimatedCostSavings != null
        ? `Estimated Cost Savings: ${s.currencyCode || ''} ${s.estimatedCostSavings}`
        : 'Cost savings not computed (no tariff supplied)',
    ],
    evidenceSummary:
      firstZone?.summary ||
      `Verified ${s.savingsKwh} kWh (${s.savingsPct ?? 0}%) across ${s.scoreableIntervals} intervals`,
    reviewedAt: s.createdAt,
  };
}

function mapCommandToActivity(c: EquipmentCommandDto): ActivityEvent {
  return {
    id: c.commandId,
    type: 'simulation',
    title: `${c.commandAction} (${c.status})`,
    description: c.resultSummary || c.failureReason || `Simulated command in ${c.zoneId}`,
    timestamp: c.executedAt || c.createdAt,
    source: 'simulated',
  };
}

export const DEPARTMENT_INVENTORY: Department = {
  id: 'dept-wattwise',
  name: 'WattWise Building Portfolio',
  code: 'WATTWISE',
  campus: 'Live Backend',
  totalRooms: 0,
  totalMonitoredRooms: 0,
  status: 'operational',
  statusLabel: 'Operational',
  address: 'Connected via Spring Boot API',
  totalEnergyKwh: 0,
  expectedBaselineKwh: 0,
  baselineVariancePercent: 0,
};

export function getDepartmentInventory(): Department {
  return DEPARTMENT_INVENTORY;
}

function extractRoomNumber(zoneName: string | null | undefined, zoneId: string): string | undefined {
  const fromName = zoneName?.match(/\b(\d{2,4}[A-Za-z]?)\b/);
  if (fromName?.[1]) return fromName[1];
  const fromId = zoneId.match(/(\d{2,4}[A-Za-z]?)$/);
  return fromId?.[1] || undefined;
}

export async function getDepartment(): Promise<ApiResponse<Department>> {
  const { buildingId, zones } = getActiveBuildingScope();
  if (!buildingId) return ok(DEPARTMENT_INVENTORY);
  const res = await getBuildingSummary(buildingId);
  if (res.error || !res.data) {
    return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  }
  return ok({
    ...DEPARTMENT_INVENTORY,
    id: res.data.buildingId,
    name: res.data.buildingName,
    code: res.data.buildingId,
    campus: res.data.timezone,
    totalRooms: zones.length,
    totalMonitoredRooms: zones.length,
    totalEnergyKwh: res.data.totalEnergyKwh,
  });
}

export async function getRooms(): Promise<ApiResponse<Room[]>> {
  const { buildingId, buildingName } = getActiveBuildingScope();
  if (!buildingId) return ok([]);
  const [zonesRes, cmpRes, floorsRes, predRes, anomalyRes] = await Promise.all([
    getZones(buildingId),
    getZoneComparison(buildingId),
    getFloors(buildingId),
    getPersistedPredictions(buildingId, { page: '0', size: '500' }),
    getPersistedAnomalies(buildingId, { status: 'ANOMALY', page: '0', size: '200' }),
  ]);
  if (zonesRes.error) {
    return { data: null, error: zonesRes.error, isLoading: false, isUnavailable: zonesRes.isUnavailable };
  }
  const cmpByZone = new Map((cmpRes.data || []).map((c) => [c.zoneId, c]));
  const floorById = new Map((floorsRes.data || []).map((f) => [f.floorId, f]));
  const floorByNum = new Map((floorsRes.data || []).map((f) => [f.floorNumber, f]));

  const predTotals = new Map<string, { actual: number; expected: number }>();
  for (const p of predRes.data?.content || []) {
    if (p.expectedKwh != null && p.actualEnergyKwh != null) {
      const prev = predTotals.get(p.zoneId) ?? { actual: 0, expected: 0 };
      prev.actual += p.actualEnergyKwh;
      prev.expected += p.expectedKwh;
      predTotals.set(p.zoneId, prev);
    }
  }

  const anomalyZones = new Set((anomalyRes.data?.content || []).map((a) => a.zoneId));

  const rooms: Room[] = (zonesRes.data || []).map((z) => {
    const cmp = cmpByZone.get(z.zoneId);
    const total = cmp?.totalEnergyKwh ?? 0;
    const pred = predTotals.get(z.zoneId);
    const hasPred = Boolean(pred && pred.expected > 0 && pred.actual > 0);
    const variancePercent = hasPred
      ? Number((((pred!.actual - pred!.expected) / pred!.expected) * 100).toFixed(1))
      : 0;
    const baselineKwh = hasPred && total > 0
      ? Number(((pred!.expected / pred!.actual) * total).toFixed(1))
      : total;
    const hasAnomaly = anomalyZones.has(z.zoneId);
    const status: Room['status'] = hasAnomaly
      ? 'potential_waste'
      : variancePercent > 10
        ? 'elevated'
        : 'within_baseline';

    const floorMatch =
      (z.floorId ? floorById.get(z.floorId) : undefined) ??
      (z.floorNumber != null ? floorByNum.get(z.floorNumber) : undefined);
    const floorNumber = z.floorNumber ?? floorMatch?.floorNumber ?? null;
    const floorName =
      floorMatch?.floorName || (floorNumber != null ? `Floor ${floorNumber}` : null);

    return {
      id: z.zoneId,
      name: z.zoneName || z.zoneId,
      type: mapZoneType(z.zoneType),
      zoneCode: z.zoneId,
      roomNumber: extractRoomNumber(z.zoneName, z.zoneId),
      zoneType: z.zoneType,
      buildingId: z.buildingId,
      buildingName: buildingName ?? z.buildingId,
      floorNumber,
      floorName,
      floorAreaSqm: z.floorAreaSqm,
      ratedHvacKw: z.ratedHvacKw,
      ratedLightingKw: z.ratedLightingKw,
      ratedEquipmentKw: z.ratedEquipmentKw,
      capacity: z.maxOccupancy,
      currentOccupancy: Math.round(cmp?.avgOccupancy ?? 0),
      isOccupied: (cmp?.avgOccupancy ?? 0) > 0,
      scheduleStatus: z.scheduledOpenLocal ? 'in_schedule' : 'outside_schedule',
      scheduleSummary:
        z.scheduledOpenLocal && z.scheduledCloseLocal
          ? `${z.scheduledOpenLocal}–${z.scheduledCloseLocal}`
          : 'Unscheduled',
      equipmentCount: 0,
      energyKwh: total,
      baselineKwh,
      variancePercent,
      status,
      statusLabel: hasAnomaly
        ? 'Potential Waste'
        : z.zoneType.replace(/_/g, ' '),
    };
  });
  return ok(rooms);
}

export async function getRoom(roomId: string): Promise<ApiResponse<Room>> {
  const roomsRes = await getRooms();
  if (roomsRes.error) return { data: null, error: roomsRes.error, isLoading: false, isUnavailable: roomsRes.isUnavailable };
  const found = (roomsRes.data || []).find((r) => r.id === roomId) ?? null;
  if (!found) return { data: null, error: 'Zone not found', isLoading: false, isUnavailable: false };
  return ok(found);
}

export async function getEquipment(roomId?: string): Promise<ApiResponse<Equipment[]>> {
  const { zones, buildingId } = getActiveBuildingScope();
  if (roomId) {
    const res = await getZoneEquipment(roomId);
    if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
    const zone = zones.find((z) => z.zoneId === roomId);
    return ok(
      (res.data || []).map((e) => ({
        id: e.equipmentId,
        roomId: e.zoneId,
        roomName: zone?.zoneName || e.zoneId,
        name: `${e.equipmentCode} — ${e.equipmentName}`,
        type: mapEquipmentType(e.equipmentType),
        ratedPowerWatts: Math.round(e.ratedPowerKw * 1000),
        state: e.status === 'ACTIVE' ? 'on' : e.status === 'INACTIVE' ? 'off' : 'unknown',
        operatingSchedule: e.status,
        lastReportedState: e.createdAt,
        dataSource: 'sensor',
      })),
    );
  }
  if (!buildingId || zones.length === 0) return ok([]);
  const results = await Promise.all(zones.map((z) => getZoneEquipment(z.zoneId)));
  const combined: Equipment[] = [];
  results.forEach((res, idx) => {
    const z = zones[idx]!;
    (res.data || []).forEach((e) => {
      combined.push({
        id: e.equipmentId,
        roomId: e.zoneId,
        roomName: z.zoneName || e.zoneId,
        name: `${e.equipmentCode} — ${e.equipmentName}`,
        type: mapEquipmentType(e.equipmentType),
        ratedPowerWatts: Math.round(e.ratedPowerKw * 1000),
        state: e.status === 'ACTIVE' ? 'on' : e.status === 'INACTIVE' ? 'off' : 'unknown',
        operatingSchedule: e.status,
        lastReportedState: e.createdAt,
        dataSource: 'sensor',
      });
    });
  });
  return ok(combined);
}

export async function getAlerts(filters?: { status?: Alert['status']; roomId?: string }): Promise<ApiResponse<Alert[]>> {
  const { buildingId, zones } = getActiveBuildingScope();
  if (!buildingId) return ok([]);
  const params: Record<string, string> = { page: '0', size: '50' };
  if (filters?.roomId) params.zoneId = filters.roomId;
  if (filters?.status === 'active') params.status = 'ANOMALY';
  const res = await getPersistedAnomalies(buildingId, params);
  if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  return ok((res.data?.content || []).map((a) => mapAnomalyToAlert(a, zones)));
}

export async function updateAlertStatus(id: string, status: Alert['status']): Promise<ApiResponse<Alert>> {
  return ok({
    id,
    roomId: '',
    roomName: '',
    severity: 'info',
    status,
    title: 'Alert status updated locally',
    description: '',
    evidence: '',
    detectedAt: new Date().toISOString(),
  });
}

export async function getTelemetry(
  range: AnalyticsDateRange,
  customStart?: string,
  customEnd?: string,
): Promise<ApiResponse<{ points: ChartDataPoint[]; activeDays: number; rangeLabel: string }>> {
  const { buildingId, zoneId } = getActiveBuildingScope();
  if (!buildingId) return ok({ points: [], activeDays: 0, rangeLabel: range });
  const params: Record<string, string> = {};
  if (zoneId) params.zoneId = zoneId;
  if (customStart) params.from = customStart;
  if (customEnd) params.to = customEnd;
  const res = await getDailyAnalytics(buildingId, params);
  if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  const points: ChartDataPoint[] = (res.data || []).map((d) => ({
    time: d.date,
    actualKwh: d.totalEnergyKwh,
    baselineKwh: d.avgEnergyKwh ?? d.totalEnergyKwh,
  }));
  return ok({ points, activeDays: points.length, rangeLabel: range });
}

export async function getRoomAnalytics(
  _range: AnalyticsDateRange,
  customStart?: string,
  customEnd?: string,
): Promise<ApiResponse<RoomAnalyticsSummary[]>> {
  const { buildingId } = getActiveBuildingScope();
  if (!buildingId) return ok([]);
  const params: Record<string, string> = {};
  if (customStart) params.from = customStart;
  if (customEnd) params.to = customEnd;
  const [res, roomsRes] = await Promise.all([
    getZoneComparison(buildingId, params),
    getRooms(),
  ]);
  if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  const items = res.data || [];
  const roomMap = new Map((roomsRes.data || []).map((r) => [r.id, r]));
  const grandTotal = items.reduce((acc, i) => acc + i.totalEnergyKwh, 0);
  return ok(
    items.map((z) => {
      const room = roomMap.get(z.zoneId);
      const baselineKwh = room ? room.baselineKwh : (z.avgEnergyKwh ?? z.totalEnergyKwh);
      const varianceKwh = Number((z.totalEnergyKwh - baselineKwh).toFixed(1));
      const variancePercent = baselineKwh > 0
        ? Number(((varianceKwh / baselineKwh) * 100).toFixed(1))
        : null;
      return {
        id: z.zoneId,
        name: z.zoneName || z.zoneId,
        type: z.zoneType === 'COMPUTER_LAB' ? 'lab' : 'classroom',
        actualKwh: z.totalEnergyKwh,
        baselineKwh,
        varianceKwh,
        variancePercent,
        shareOfTotalPercent: grandTotal > 0 ? Number(((z.totalEnergyKwh / grandTotal) * 100).toFixed(1)) : 0,
        status: room?.status ?? 'within_baseline',
        statusLabel: room?.statusLabel ?? z.zoneType.replace(/_/g, ' '),
        hasActiveAlert: room?.status === 'potential_waste',
      };
    }),
  );
}

export async function getAggregatedTelemetry(
  _range: AnalyticsDateRange,
  aggregation: AggregationInterval,
  customStart?: string,
  customEnd?: string,
): Promise<ApiResponse<ChartDataPoint[]>> {
  const { buildingId, zoneId } = getActiveBuildingScope();
  if (!buildingId) return ok([]);
  const params: Record<string, string> = {};
  if (zoneId) params.zoneId = zoneId;
  if (customStart) params.from = customStart;
  if (customEnd) params.to = customEnd;

  if (aggregation === 'interval') {
    const res = await getHourlyAnalytics(buildingId, params);
    if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
    return ok(
      (res.data || []).map((h) => ({
        time: h.timestampUtc,
        actualKwh: h.totalEnergyKwh,
        baselineKwh: h.avgEnergyKwh ?? h.totalEnergyKwh,
      })),
    );
  }
  const res = await getDailyAnalytics(buildingId, params);
  if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  return ok(
    (res.data || []).map((d) => ({
      time: d.date,
      actualKwh: d.totalEnergyKwh,
      baselineKwh: d.avgEnergyKwh ?? d.totalEnergyKwh,
    })),
  );
}

export async function getRecommendations(filters?: {
  status?: Recommendation['status'];
  roomId?: string;
}): Promise<ApiResponse<Recommendation[]>> {
  const { buildingId, zones } = getActiveBuildingScope();
  if (!buildingId) return ok([]);
  const params: Record<string, string> = { page: '0', size: '50' };
  if (filters?.roomId) params.zoneId = filters.roomId;
  if (filters?.status && filters.status !== 'simulated') {
    params.status = filters.status.toUpperCase();
  }
  const res = await getBuildingRecommendations(buildingId, params);
  if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  return ok((res.data?.content || []).map((r) => mapRecommendation(r, zones)));
}

export async function updateRecommendationStatus(
  id: string,
  status: Recommendation['status'],
  reason?: string,
): Promise<ApiResponse<Recommendation>> {
  const { zones } = getActiveBuildingScope();
  const res =
    status === 'approved'
      ? await approveRecommendation(id)
      : await rejectRecommendation(id, reason || 'Rejected by reviewer');
  if (res.error || !res.data) {
    return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  }
  return ok(mapRecommendation(res.data, zones));
}

export async function getSchedules(roomId?: string): Promise<ApiResponse<OperatingScheduleItem[]>> {
  const { zones } = getActiveBuildingScope();
  const filtered = roomId ? zones.filter((z) => z.zoneId === roomId) : zones;
  return ok(
    filtered
      .filter((z) => z.scheduledOpenLocal && z.scheduledCloseLocal)
      .map((z) => ({
        id: z.zoneId,
        roomId: z.zoneId,
        roomName: z.zoneName || z.zoneId,
        equipmentName: z.zoneName || z.zoneId,
        equipmentType: z.zoneType === 'COMPUTER_LAB' ? 'computer' : 'ac',
        operatingDays: 'Mon–Sat',
        startTime: z.scheduledOpenLocal || '08:00',
        endTime: z.scheduledCloseLocal || '18:00',
        operatingMode: 'schedule_linked',
        operatingModeLabel: z.zoneType.replace(/_/g, ' '),
        status: 'baseline',
        lastModified: z.createdAt,
      })),
  );
}

export async function updateSchedule(
  id: string,
  updates: Partial<OperatingScheduleItem>,
): Promise<ApiResponse<OperatingScheduleItem>> {
  return {
    data: {
      id,
      roomId: id,
      roomName: updates.roomName || id,
      equipmentName: updates.equipmentName || id,
      equipmentType: updates.equipmentType || 'ac',
      operatingDays: updates.operatingDays || 'Mon–Fri',
      startTime: updates.startTime || '08:00',
      endTime: updates.endTime || '18:00',
      operatingMode: updates.operatingMode || 'schedule_linked',
      operatingModeLabel: 'Configured',
      status: 'modified',
      lastModified: new Date().toISOString(),
    },
    error: null,
    isLoading: false,
    isUnavailable: false,
  };
}

export async function resetSchedule(id: string): Promise<ApiResponse<OperatingScheduleItem>> {
  return updateSchedule(id, { status: 'baseline' });
}

export async function getActivities(limit = 25): Promise<ApiResponse<ActivityEvent[]>> {
  const { buildingId } = getActiveBuildingScope();
  if (!buildingId) return ok([]);
  const res = await getBuildingCommands(buildingId, { page: '0', size: String(limit) });
  if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  return ok((res.data?.content || []).map(mapCommandToActivity));
}

export async function getAuditLogs(filters?: {
  user_role?: 'admin' | 'faculty' | 'student';
  action_type?:
    | 'recommendation_approval'
    | 'schedule_modification'
    | 'equipment_command'
    | 'admin_action';
  outcome?: 'success' | 'failed' | 'pending';
  search?: string;
}): Promise<ApiResponse<AuditLogEvent[]>> {
  const { buildingId, userRole } = getActiveBuildingScope();
  if (!buildingId) return ok([]);

  const [recsRes, cmdsRes] = await Promise.all([
    getBuildingRecommendations(buildingId, { page: '0', size: '50' }),
    getBuildingCommands(buildingId, { page: '0', size: '50' }),
  ]);

  if (recsRes.error && cmdsRes.error) {
    return {
      data: null,
      error: recsRes.error || cmdsRes.error,
      isLoading: false,
      isUnavailable: Boolean(recsRes.isUnavailable || cmdsRes.isUnavailable),
    };
  }

  const recs = recsRes.data?.content || [];
  const cmds = cmdsRes.data?.content || [];

  const [recAudits, cmdAudits] = await Promise.all([
    Promise.all(recs.map((r) => getRecommendationAudit(r.recommendationId))),
    Promise.all(cmds.map((c) => getCommandAudit(c.commandId))),
  ]);

  const mappedRole: AuditLogEvent['user_role'] =
    userRole === 'ADMIN' || userRole === 'OPERATOR' ? 'admin' : 'faculty';

  const events: AuditLogEvent[] = [];

  recAudits.forEach((auditRes, idx) => {
    const rec = recs[idx]!;
    (auditRes.data || []).forEach((a) => {
      events.push({
        id: a.auditId,
        timestamp: a.createdAt,
        user: a.actorUserId,
        user_role: mappedRole,
        action_type: a.action === 'CREATED' ? 'admin_action' : 'recommendation_approval',
        affected_resource: `${rec.zoneId} — ${rec.title}`,
        outcome: a.action === 'REJECTED' ? 'failed' : 'success',
        details: `${a.action} (${a.previousStatus ?? 'NEW'} → ${a.newStatus})${a.reason ? `: ${a.reason}` : ''}`,
      });
    });
  });

  cmdAudits.forEach((auditRes, idx) => {
    const cmd = cmds[idx]!;
    (auditRes.data || []).forEach((a) => {
      events.push({
        id: a.auditId,
        timestamp: a.createdAt,
        user: a.actorUserId,
        user_role: mappedRole,
        action_type: 'equipment_command',
        affected_resource: `${cmd.zoneId} — ${cmd.commandAction}`,
        outcome:
          a.newStatus === 'FAILED'
            ? 'failed'
            : a.newStatus === 'PENDING'
              ? 'pending'
              : 'success',
        details: `${a.action} (${a.previousStatus ?? 'NEW'} → ${a.newStatus})${a.details ? `: ${a.details}` : ''}`,
      });
    });
  });

  let filtered = events.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
  if (filters?.action_type) {
    filtered = filtered.filter((e) => e.action_type === filters.action_type);
  }
  if (filters?.outcome) {
    filtered = filtered.filter((e) => e.outcome === filters.outcome);
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (e) =>
        e.user.toLowerCase().includes(q) ||
        e.affected_resource.toLowerCase().includes(q) ||
        (e.details && e.details.toLowerCase().includes(q)),
    );
  }
  return ok(filtered);
}

export async function getVerificationRecords(_filters?: {
  roomId?: string;
  status?: VerificationRecord['status'];
}): Promise<ApiResponse<VerificationRecord[]>> {
  const { buildingId } = getActiveBuildingScope();
  if (!buildingId) return ok([]);
  const res = await getBuildingSavings(buildingId, { page: '0', size: '25' });
  if (res.error) return { data: null, error: res.error, isLoading: false, isUnavailable: res.isUnavailable };
  return ok((res.data?.content || []).map(mapSavingsToRecord));
}

export async function getReport(_filters: ReportFilterOptions): Promise<ApiResponse<ReportPayload>> {
  return { data: null, error: 'Report generation is handled client-side from verified analytics', isLoading: false, isUnavailable: false };
}

export async function exportReportCsv(_filters: ReportFilterOptions): Promise<ApiResponse<Blob>> {
  return { data: null, error: 'Use client-side CSV export', isLoading: false, isUnavailable: false };
}

export async function getCurrentDemand(): Promise<ApiResponse<{ currentDemandKw: number; timestamp: string }>> {
  const { buildingId } = getActiveBuildingScope();
  if (!buildingId) return ok({ currentDemandKw: 0, timestamp: new Date().toISOString() });
  const res = await getHourlyAnalytics(buildingId);
  const latest = res.data && res.data.length > 0 ? res.data[res.data.length - 1] : null;
  return ok({
    currentDemandKw: latest?.totalEnergyKwh ?? 0,
    timestamp: latest?.timestampUtc ?? new Date().toISOString(),
  });
}

export async function checkBackendHealth(): Promise<boolean> {
  const res = await getMlHealth();
  if (!res.error && res.data) return true;
  // Fallback to authenticated /users/me if ML service is offline
  const me = await apiClient.get('/users/me');
  return !me.error;
}
