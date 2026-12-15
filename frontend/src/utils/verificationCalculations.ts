import type {
  VerificationRecord,
  VerificationMetrics,
  VerificationStatus,
  ImplementationStatus,
} from '@/types';

/**
 * ============================================================
 * MEASUREMENT AND VERIFICATION (M&V) CALCULATION UTILITIES
 *
 * Core rules:
 * 1. Measured Difference (kWh) = Baseline Energy (kWh) - Post-Action Energy (kWh)
 *    - Positive difference = lower post-action consumption (reduction).
 *    - Negative difference = higher post-action consumption (increase).
 *    - Zero difference = no measurable change.
 * 2. Percentage Reduction = (Measured Difference / Baseline Energy) * 100
 *    - Returns null when baseline <= 0 or missing, rendered as 'N/A'.
 * 3. A positive difference alone does NOT constitute verified savings without
 *    sufficient comparable data and operational/environmental context.
 * 4. Missing context triggers 'inconclusive' status.
 * 5. Simulation estimates are NEVER treated as verified savings.
 * ============================================================
 */

/**
 * Calculates raw energy difference between pre-action baseline and post-action measurements.
 * Returns null if either measurement is missing or invalid.
 */
export function calculateMeasuredDifference(
  baselineKwh: number | null | undefined,
  postActionKwh: number | null | undefined,
): number | null {
  if (
    baselineKwh === null ||
    baselineKwh === undefined ||
    isNaN(baselineKwh) ||
    postActionKwh === null ||
    postActionKwh === undefined ||
    isNaN(postActionKwh)
  ) {
    return null;
  }
  return Number((baselineKwh - postActionKwh).toFixed(1));
}

/**
 * Calculates percentage reduction relative to the baseline.
 * Returns null when baseline is missing, non-positive, or difference is unavailable.
 */
export function calculatePercentageReduction(
  measuredDiffKwh: number | null | undefined,
  baselineKwh: number | null | undefined,
): number | null {
  if (
    measuredDiffKwh === null ||
    measuredDiffKwh === undefined ||
    isNaN(measuredDiffKwh) ||
    baselineKwh === null ||
    baselineKwh === undefined ||
    isNaN(baselineKwh) ||
    baselineKwh <= 0
  ) {
    return null;
  }
  return Number(((measuredDiffKwh / baselineKwh) * 100).toFixed(1));
}

export interface VerificationEvaluationInput {
  baselineKwh?: number | null;
  postActionKwh?: number | null;
  implementationStatus: ImplementationStatus;
  hasSufficientData?: boolean;
  hasEnvironmentalContext?: boolean;
}

export interface VerificationEvaluationResult {
  status: VerificationStatus;
  statusLabel: string;
  isAdjusted: boolean;
  notes: string;
}

/**
 * Determines M&V verification status strictly following IPMVP principles and domain rules.
 */
export function evaluateVerificationStatus(
  input: VerificationEvaluationInput,
): VerificationEvaluationResult {
  const {
    baselineKwh,
    postActionKwh,
    implementationStatus,
    hasSufficientData = true,
    hasEnvironmentalContext = false,
  } = input;

  // 1. If physical implementation has not occurred or is unconfirmed
  if (implementationStatus === 'not_implemented') {
    return {
      status: 'not_started',
      statusLabel: 'Not Started (Action Not Implemented)',
      isAdjusted: false,
      notes: 'Administrative approval or simulation does not constitute physical implementation.',
    };
  }

  // 2. If post-action measurements are absent
  if (postActionKwh === null || postActionKwh === undefined || isNaN(postActionKwh)) {
    return {
      status: 'awaiting_post_data',
      statusLabel: 'Awaiting Post-Action Telemetry',
      isAdjusted: false,
      notes: 'No post-action meter readings exist for this facility asset.',
    };
  }

  // 3. If baseline is missing or non-positive
  if (baselineKwh === null || baselineKwh === undefined || isNaN(baselineKwh) || baselineKwh <= 0) {
    return {
      status: 'inconclusive',
      statusLabel: 'Inconclusive (Invalid Baseline)',
      isAdjusted: false,
      notes: 'Baseline measurement is zero or unavailable; mathematical comparison is impossible.',
    };
  }

  // 4. If measurement period is insufficient or intervals are inconsistent
  if (!hasSufficientData) {
    return {
      status: 'inconclusive',
      statusLabel: 'Inconclusive (Insufficient Measurement Intervals)',
      isAdjusted: false,
      notes: 'Measurement duration too brief to establish statistical confidence.',
    };
  }

  // 5. If environmental / occupancy context is absent, cannot establish verified status
  if (!hasEnvironmentalContext) {
    return {
      status: 'inconclusive',
      statusLabel: 'Inconclusive (Missing Operational Context)',
      isAdjusted: false,
      notes: 'Unadjusted before-and-after comparison without occupancy or weather normalization cannot establish verified savings.',
    };
  }

  // 6. Evaluated with sufficient comparable context
  const diff = calculateMeasuredDifference(baselineKwh, postActionKwh);
  if (diff === null) {
    return {
      status: 'inconclusive',
      statusLabel: 'Inconclusive',
      isAdjusted: true,
      notes: 'Unable to calculate energy difference.',
    };
  }

  if (diff > 0.1) {
    return {
      status: 'verified_positive',
      statusLabel: 'Verified Positive (Measured Savings)',
      isAdjusted: true,
      notes: 'Empirically verified consumption reduction against comparable baseline.',
    };
  } else if (diff >= -0.1 && diff <= 0.1) {
    return {
      status: 'no_savings',
      statusLabel: 'No Measurable Savings (Neutral)',
      isAdjusted: true,
      notes: 'Post-action consumption is within 0.1 kWh of baseline (no statistically significant change).',
    };
  } else {
    return {
      status: 'negative_result',
      statusLabel: 'Negative Result (Consumption Increased)',
      isAdjusted: true,
      notes: 'Post-action consumption is higher than pre-action baseline.',
    };
  }
}

/**
 * Calculates aggregate summary metrics from active verification records.
 * If no records meet verified criteria, totalVerifiedSavingsKwh is null (rendered as N/A).
 */
export function calculateVerificationMetrics(
  records: VerificationRecord[],
  tariffPerKwh?: number | null,
): VerificationMetrics {
  const totalRecords = records.length;
  const completedRecords = records.filter(
    (r) =>
      r.status === 'verified_positive' ||
      r.status === 'no_savings' ||
      r.status === 'negative_result',
  ).length;

  const pendingRecords = records.filter(
    (r) =>
      r.status === 'not_started' ||
      r.status === 'awaiting_post_data' ||
      r.status === 'in_progress',
  ).length;

  const inconclusiveRecords = records.filter((r) => r.status === 'inconclusive').length;

  const verifiedPositiveRecords = records.filter((r) => r.status === 'verified_positive');

  if (verifiedPositiveRecords.length === 0) {
    return {
      totalRecords,
      completedRecords,
      pendingRecords,
      inconclusiveRecords,
      totalVerifiedSavingsKwh: null, // N/A
      totalVerifiedCostSavings: null, // N/A
      statusLabel: 'Awaiting real measurement data',
    };
  }

  const totalVerifiedSavingsKwh = Number(
    verifiedPositiveRecords
      .reduce((sum, r) => sum + (r.measuredDifferenceKwh ?? 0), 0)
      .toFixed(1),
  );

  const totalVerifiedCostSavings =
    tariffPerKwh && tariffPerKwh > 0
      ? Number((totalVerifiedSavingsKwh * tariffPerKwh).toFixed(2))
      : null;

  return {
    totalRecords,
    completedRecords,
    pendingRecords,
    inconclusiveRecords,
    totalVerifiedSavingsKwh,
    totalVerifiedCostSavings,
    statusLabel: 'Empirically Verified Records Active',
  };
}

