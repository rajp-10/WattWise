import type {
  EnergyReportCategory,
  ReportFilterOptions,
  Department,
  Room,
} from '@/types';
import { getDepartmentInventory } from '@/services/api';

/**
 * Report display payload generated from API data.
 * Distinct from the core API ReportPayload returned by POST /reports.
 */
export interface DisplayReportPayload {
  category: EnergyReportCategory;
  title: string;
  subtitle: string;
  scopeLabel: string;
  generationDate: string;
  summaryMetrics: { label: string; value: string; unit?: string }[];
  columns: string[];
  rows: (string | number)[][];
  disclaimers: string[];
}

export const REPORT_CATEGORY_TITLES: Record<EnergyReportCategory, string> = {
  consumption: 'Energy Consumption Report',
  room_breakdown: 'Room-Wise Energy Consumption & Load Share Allocation Report',
  inefficiency: 'Inefficiency & Anomalies Report',
  recommendation_action: 'Recommendations & Actions Report',
  savings_verification: 'Measurement and Verification (M&V) Savings Audit Report',
};

const PERIOD_LABELS: Record<ReportFilterOptions['dateRange'], string> = {
  today: 'Today',
  '7d': 'Last 7 Days',
  '30d': 'Last 30 Days',
  '90d': 'Last 90 Days',
  custom: 'Custom Range',
};

const FALLBACK_DEPARTMENT: Department = {
  id: 'dept-csit-cy',
  name: 'CSIT-CY Department',
  code: 'CSIT-CY',
  campus: 'North Campus',
  totalRooms: 12,
  totalMonitoredRooms: 12,
  status: 'operational',
  statusLabel: 'Operational',
  totalEnergyKwh: 0,
  expectedBaselineKwh: 0,
  baselineVariancePercent: 0,
};

interface ReportRowSource {
  id: string;
  name: string;
  type: string;
  actualKwh: number;
  baselineKwh: number;
  status: string;
}

const ROOM_LEDGER_COLUMNS = [
  'Room ID',
  'Room Name',
  'Type',
  'Actual (kWh)',
  'Baseline (kWh)',
  'Variance (kWh)',
  'Status',
];

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function buildPayload(
  filters: ReportFilterOptions,
  department: Department,
  sources: ReportRowSource[],
): DisplayReportPayload {
  const generationDate = new Date().toISOString();
  const periodLabel =
    filters.dateRange === 'custom' && filters.customStart && filters.customEnd
      ? `${filters.customStart} to ${filters.customEnd}`
      : PERIOD_LABELS[filters.dateRange] ?? 'Selected Period';

  const totalActual = sources.reduce((sum, r) => sum + r.actualKwh, 0);
  const totalBaseline = sources.reduce((sum, r) => sum + r.baselineKwh, 0);
  const totalVariance = totalActual - totalBaseline;
  const flagged = sources.filter((r) => r.status !== 'within_baseline');
  const highest = sources.reduce<ReportRowSource | null>(
    (max, r) => (max === null || r.actualKwh > max.actualKwh ? r : max),
    null,
  );

  let summaryMetrics: DisplayReportPayload['summaryMetrics'];
  let disclaimers: string[];
  let visible = sources;

  switch (filters.category) {
    case 'room_breakdown':
      summaryMetrics = [
        { label: 'Monitored Rooms', value: String(sources.length), unit: 'rooms' },
        { label: 'Department Total', value: totalActual.toFixed(1), unit: 'kWh' },
        {
          label: 'Highest Consumer',
          value: highest ? highest.name : 'N/A',
          unit: highest ? `${highest.actualKwh.toFixed(1)} kWh` : undefined,
        },
      ];
      disclaimers = [
        'Room shares are proportional allocations of metered department consumption.',
        'Partial-day totals may understate full-period consumption for individual rooms.',
      ];
      break;
    case 'inefficiency':
      visible = sources.filter(
        (r) =>
          r.status !== 'within_baseline' ||
          (r.baselineKwh > 0 && r.actualKwh > r.baselineKwh * 1.1),
      );
      summaryMetrics = [
        { label: 'Flagged Rooms', value: String(flagged.length), unit: 'rooms' },
        { label: 'Off-Baseline Variance', value: totalVariance.toFixed(1), unit: 'kWh' },
        { label: 'Rooms Reviewed', value: String(sources.length), unit: 'rooms' },
      ];
      disclaimers = [
        'Flagged rooms exceed baseline tolerance; field investigation is required before drawing conclusions.',
        'Anomalies are detections, not verified waste determinations.',
      ];
      break;
    case 'recommendation_action':
      summaryMetrics = [
        { label: 'Rooms Monitored', value: String(sources.length), unit: 'rooms' },
        { label: 'Rooms Flagged', value: String(flagged.length), unit: 'rooms' },
        { label: 'Department Variance', value: totalVariance.toFixed(1), unit: 'kWh' },
      ];
      disclaimers = [
        'Recommendations are proposals requiring facility approval; estimated savings are not verified savings.',
        'Simulation estimates are never treated as verified measurements.',
      ];
      break;
    case 'savings_verification':
      summaryMetrics = [
        { label: 'Spaces in Scope', value: String(sources.length), unit: 'rooms' },
        { label: 'Baseline Energy', value: totalBaseline.toFixed(1), unit: 'kWh' },
        { label: 'Verified Savings', value: 'N/A', unit: 'kWh' },
      ];
      disclaimers = [
        'Verified savings require comparable baseline and post-action measurement periods under IPMVP.',
        'Simulation estimates are never treated as verified savings; see the Savings Verification module for M&V audit records.',
      ];
      break;
    case 'consumption':
    default:
      summaryMetrics = [
        { label: 'Total Rooms', value: String(sources.length), unit: 'rooms' },
        { label: 'Total Actual', value: totalActual.toFixed(1), unit: 'kWh' },
        { label: 'Total Baseline', value: totalBaseline.toFixed(1), unit: 'kWh' },
        { label: 'Variance', value: totalVariance.toFixed(1), unit: 'kWh' },
      ];
      disclaimers = [
        'Variance is calculated against the department baseline profile.',
        'Partial-day totals may understate full-period consumption.',
      ];
      break;
  }

  const rows = visible.map((r) => [
    r.id,
    r.name,
    r.type,
    Number(r.actualKwh.toFixed(1)),
    Number(r.baselineKwh.toFixed(1)),
    Number((r.actualKwh - r.baselineKwh).toFixed(1)),
    r.status,
  ]);

  return {
    category: filters.category,
    title: REPORT_CATEGORY_TITLES[filters.category],
    subtitle: `${department.name} — ${periodLabel}`,
    scopeLabel: `${department.name} (${sources.length} monitored spaces in scope)`,
    generationDate,
    summaryMetrics,
    columns: [...ROOM_LEDGER_COLUMNS],
    rows,
    disclaimers,
  };
}

/**
 * Builds a display report payload from operational room data returned by the API.
 * Pure function — safe to call with a single filters argument.
 */
export function getReportData(
  filters: ReportFilterOptions,
  department?: Department,
  rooms: Room[] = [],
): DisplayReportPayload {
  const dept =
    department ??
    (typeof getDepartmentInventory === 'function'
      ? getDepartmentInventory()
      : FALLBACK_DEPARTMENT);

  const filtered = rooms.filter((room) => {
    const matchesType =
      !filters.roomType || filters.roomType === 'all' || room.type === filters.roomType;
    const matchesRoom =
      !filters.roomId || filters.roomId === 'all' || room.id === filters.roomId;
    return matchesType && matchesRoom;
  });

  return buildPayload(
    filters,
    dept,
    filtered.map((room) => ({
      id: room.id,
      name: room.name,
      type: room.type,
      actualKwh: num(room.energyKwh),
      baselineKwh: num(room.baselineKwh),
      status: room.status,
    })),
  );
}

/**
 * Pure generator accepting pre-mapped rows (actualKwh/energyKwh tolerant).
 */
export function generateReportPayload(
  filters: ReportFilterOptions,
  department: Department,
  data: any[],
): DisplayReportPayload {
  return buildPayload(
    filters,
    department,
    (data ?? []).map((item: any) => ({
      id: String(item?.id ?? ''),
      name: String(item?.name || item?.roomName || ''),
      type: String(item?.type || 'N/A'),
      actualKwh: num(item?.actualKwh ?? item?.energyKwh),
      baselineKwh: num(item?.baselineKwh),
      status: String(item?.status || 'N/A'),
    })),
  );
}

function escapeCsvCell(value: string | number): string {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Serializes a display report payload to the WattWise CSV export format.
 */
export function generateReportCsv(payload: DisplayReportPayload): string {
  const lines: string[] = [
    '# WATTWISE ENERGY OPTIMIZATION & VERIFICATION PLATFORM',
    '# DATA PROVENANCE: SYNTHETIC DATASET — INTEGRATION-READY ARCHITECTURE',
    `# Title: ${payload.title}`,
    `# Generated: ${payload.generationDate}`,
    `# Scope: ${payload.scopeLabel}`,
    payload.columns.map(escapeCsvCell).join(','),
    ...payload.rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return lines.join('\n');
}
