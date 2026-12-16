/**
 * Bounds of available telemetry in the system.
 * When backend data is unavailable, this documents the effective window.
 */
export const AVAILABLE_DEMO_DATE_RANGE = {
  min: '2026-09-01',
  max: '2026-11-23',
};

/**
 * Safely calculates variance between actual and baseline energy.
 * Returns null for variancePercent when baseline is <= 0 to prevent division by zero or misleading % values.
 */
export function calculateVariance(
  actualKwh: number,
  baselineKwh: number,
): { diffKwh: number; diffPercent: number | null } {
  const diffKwh = Number((actualKwh - baselineKwh).toFixed(1));
  if (baselineKwh <= 0) {
    return { diffKwh, diffPercent: null };
  }
  const diffPercent = Number(((diffKwh / baselineKwh) * 100).toFixed(1));
  return { diffKwh, diffPercent };
}

/**
 * Calculates average daily consumption across active days.
 * Handles zero days safely.
 */
export function calculateAverageDaily(totalKwh: number, days: number): number {
  if (days <= 0) return 0;
  return Number((totalKwh / days).toFixed(1));
}

/**
 * Validates a custom date range.
 * Returns an error string if invalid, or null if valid.
 */
export function validateCustomDateRange(
  startStr: string,
  endStr: string,
): string | null {
  if (!startStr || !endStr) {
    return 'Both start and end dates are required.';
  }

  const start = new Date(startStr);
  const end = new Date(endStr);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return 'Invalid date format.';
  }

  if (start > end) {
    return 'Start date cannot be later than end date.';
  }

  // Bounds check against available demo data
  const minDate = new Date(AVAILABLE_DEMO_DATE_RANGE.min);
  const maxDate = new Date(AVAILABLE_DEMO_DATE_RANGE.max);

  if (end < minDate || start > maxDate) {
    return `No telemetry available for selected dates. Telemetry window: ${AVAILABLE_DEMO_DATE_RANGE.min} to ${AVAILABLE_DEMO_DATE_RANGE.max}.`;
  }

  return null;
}

/**
 * Downloads a CSV file with the given content.
 */
export function downloadCsvFile(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}