import { useState, useMemo } from 'react';
import {
  ShieldCheck,
  Download,
  Info,
  ArrowRight,
  X,
  HelpCircle,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import {
  useVerificationRecords,
  useDepartment,
  useRooms,
} from '@/hooks/useApi';
import type { VerificationRecord } from '@/types';
import { downloadCsvFile } from '@/utils/analyticsCalculations';
import './Verification.css';

export function VerificationPage() {
  const { department } = useDepartment();
  const { data: roomsRes } = useRooms();
  const { data: recordsRes, isLoading, isError, error } = useVerificationRecords();

  const records = recordsRes?.data || [];
  const rooms = roomsRes?.data || [];
  const isBackendUnavailable = recordsRes?.isUnavailable;

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [selectedRecord, setSelectedRecord] = useState<VerificationRecord | null>(null);

  // Filtered table records
  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) {
        return false;
      }
      if (roomFilter !== 'all' && r.roomId !== roomFilter) {
        return false;
      }
      return true;
    });
  }, [records, statusFilter, roomFilter]);

  // Handle CSV export of verification records
  const handleExportCsv = () => {
    const lines: string[] = [];
    lines.push('# WATTWISE SAVINGS VERIFICATION & M&V AUDIT EXPORT');
    lines.push('# Integration-Ready M&V Framework — Awaiting Backend Telemetry');
    lines.push('# Verification records reflect modeled estimates — physical M&V metering required for confirmed savings');
    lines.push(`# EXPORT TIMESTAMP: ${new Date().toISOString()}`);
    lines.push('');

    const headers = [
      'Verification ID',
      'Target Room',
      'Related Recommendation',
      'Physical Implementation Status',
      'Baseline Period',
      'Baseline Energy (kWh)',
      'Post-Action Energy (kWh)',
      'Measured Difference (kWh)',
      'Percentage Reduction (%)',
      'Simulated Estimate (kWh/day)',
      'Verification Status',
      'Adjustment Notes',
    ];
    lines.push(headers.map((h) => `"${h}"`).join(','));

    filteredRecords.forEach((r) => {
      const vals = [
        r.id,
        r.roomName,
        r.recommendationTitle,
        r.implementationStatus.replace('_', ' ').toUpperCase(),
        r.baselinePeriod.label,
        r.baselineKwh.toFixed(1),
        r.postActionKwh !== null ? r.postActionKwh.toFixed(1) : 'None Recorded',
        r.measuredDifferenceKwh !== null ? String(r.measuredDifferenceKwh) : 'N/A',
        r.percentageReduction !== null ? `${r.percentageReduction}%` : 'N/A',
        r.simulatedSavingsKwh !== undefined ? `${r.simulatedSavingsKwh} kWh/day` : 'N/A',
        r.statusLabel,
        r.adjustmentNotes || 'None',
      ];
      lines.push(vals.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    });

    const csvContent = lines.join('\r\n');
    downloadCsvFile(csvContent, `wattwise_verification_audit_${Date.now()}.csv`);
  };

  // Summary metrics
  const totalRecords = records.length;
  const completedRecords = records.filter((r) => r.status === 'verified_positive').length;
  const pendingRecords = records.filter((r) => r.status === 'awaiting_post_data').length;
  const inconclusiveRecords = records.filter((r) => r.status === 'inconclusive').length;

  return (
    <div className="verification-page">
      {/* 1. Header */}
      <div className="verification-header">
        <div className="verification-header__left">
          <div className="verification-header__title-row">
            <h2 className="verification-header__title">Savings Verification & M&V Audit</h2>
          </div>
          <p className="verification-header__subtitle">
            Formal Measurement and Verification (M&V) under IPMVP guidelines • Integration-Ready M&V Framework • {department.name}
          </p>
        </div>

        <div className="verification-header__actions">
          <button
            className="btn-export-csv"
            onClick={handleExportCsv}
            title="Download CSV export of current verification records"
          >
            <Download size={14} />
            <span>Export M&V Audit CSV</span>
          </button>
        </div>
      </div>

      {/* Backend Unavailable Banner */}
      {isBackendUnavailable && !isLoading && (
        <div className="backend-unavailable-banner" role="status">
          <AlertTriangle size={16} />
          <span>Backend unavailable — displaying empty state. Configure VITE_API_BASE_URL to connect.</span>
        </div>
      )}

      {/* 2. Governance Principles Banner */}
      <div className="verification-banner" role="region" aria-label="M&V Governance Principles">
        <div className="banner-icon-wrap">
          <ShieldCheck size={20} className="banner-icon" />
        </div>
        <div className="banner-content">
          <h4 className="banner-title">M&V Governance & Verification Integrity Standards</h4>
          <p className="banner-text">
            WattWise strictly distinguishes <strong>Simulated Model Estimates</strong> from <strong>Empirically Verified Savings</strong>.
            An administrative approval or hypothetical simulation run does NOT constitute physical execution or verified energy reduction.
            True verified savings require physical implementation evidence, continuous post-action telemetry, and a normalized baseline comparison.
          </p>
          <div className="banner-tags">
            <span className="banner-tag">1. Proposed</span>
            <span className="banner-tag-arrow">&rarr;</span>
            <span className="banner-tag">2. Approved</span>
            <span className="banner-tag-arrow">&rarr;</span>
            <span className="banner-tag">3. Simulated</span>
            <span className="banner-tag-arrow">&rarr;</span>
            <span className="banner-tag">4. Physically Implemented</span>
            <span className="banner-tag-arrow">&rarr;</span>
            <span className="banner-tag banner-tag--highlight">5. Verified</span>
          </div>
        </div>
      </div>

      {/* 3. Summary Metrics Strip */}
      <div className="verification-metrics-strip">
        <div className="verification-metric-card">
          <span className="metric-label">Verification Records</span>
          <div className="metric-value-row">
            <span className="metric-value tabular-nums">{totalRecords}</span>
            <span className="metric-unit">records</span>
          </div>
          <span className="metric-sub">Monitored M&V audit items</span>
        </div>

        <div className="verification-metric-card">
          <span className="metric-label">Verified Positive</span>
          <div className="metric-value-row">
            <span className="metric-value tabular-nums">{completedRecords}</span>
            <span className="metric-unit">verified</span>
          </div>
          <span className="metric-sub">Confirmed physical reductions</span>
        </div>

        <div className="verification-metric-card">
          <span className="metric-label">Pending / Awaiting Telemetry</span>
          <div className="metric-value-row">
            <span className="metric-value tabular-nums">{pendingRecords}</span>
            <span className="metric-unit">awaiting</span>
          </div>
          <span className="metric-sub">Missing post-action logging</span>
        </div>

        <div className="verification-metric-card">
          <span className="metric-label">Inconclusive Records</span>
          <div className="metric-value-row">
            <span className="metric-value tabular-nums">{inconclusiveRecords}</span>
            <span className="metric-unit">inconclusive</span>
          </div>
          <span className="metric-sub">Lacks operational normalization</span>
        </div>

        <div className="verification-metric-card verification-metric-card--savings">
          <span className="metric-label">Total Verified Energy Savings</span>
          <div className="metric-value-row">
            <span className="metric-value text-muted tabular-nums">N/A</span>
          </div>
          <span className="metric-sub">Awaiting real measurement data</span>
        </div>
      </div>

      {/* 4. Filter Toolbar */}
      <div className="verification-toolbar">
        <div className="filter-group">
          <label htmlFor="ver-status-filter" className="filter-label">Verification Status:</label>
          <select
            id="ver-status-filter"
            className="filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Verification Statuses</option>
            <option value="not_started">Not Started (Not Implemented)</option>
            <option value="awaiting_post_data">Awaiting Post-Action Data</option>
            <option value="in_progress">In Progress</option>
            <option value="verified_positive">Verified Positive</option>
            <option value="no_savings">No Measurable Savings</option>
            <option value="negative_result">Negative Result</option>
            <option value="inconclusive">Inconclusive</option>
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="ver-room-filter" className="filter-label">Room:</label>
          <select
            id="ver-room-filter"
            className="filter-select"
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
          >
            <option value="all">All Monitored Rooms</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="record-count-chip">
          Showing <strong>{filteredRecords.length}</strong> of {records.length} M&V records
        </div>
      </div>

      {/* 5. Records Table */}
      <div className="verification-table-container">
        <table className="verification-table">
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">Room / Asset</th>
              <th scope="col">Related Recommendation</th>
              <th scope="col">Implementation Status</th>
              <th scope="col">Baseline Consumption</th>
              <th scope="col">Post-Action Consumption</th>
              <th scope="col">Measured Difference</th>
              <th scope="col">Verification Status</th>
              <th scope="col" className="text-right">Audit</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={9} className="table-empty-cell">
                  <Loader2 size={20} className="login-loading__spinner" />
                  <span>Loading verification records...</span>
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={9} className="table-empty-cell table-empty-cell--error">
                  <AlertTriangle size={20} />
                  <span>Failed to load: {error instanceof Error ? error.message : String(error)}</span>
                </td>
              </tr>
            ) : filteredRecords.length === 0 ? (
              <tr>
                <td colSpan={9} className="table-empty-cell">
                  <HelpCircle size={20} className="empty-icon" />
                  <p>No verification records match the selected filters.</p>
                </td>
              </tr>
            ) : (
              filteredRecords.map((r) => (
                <tr key={r.id} className="verification-table__row">
                  <td className="font-mono text-xs">{r.id}</td>
                  <td>
                    <strong>{r.roomName}</strong>
                    <span className="table-subtext">{r.equipmentName || 'Zonal Asset'}</span>
                  </td>
                  <td>
                    <div className="rec-summary-cell">
                      <span className="rec-title">{r.recommendationTitle}</span>
                      <span className="rec-id-tag">{r.recommendationId}</span>
                    </div>
                  </td>
                  <td>
                    <span
                      className={`impl-pill ${
                        r.implementationStatus === 'fully_implemented'
                          ? 'impl-pill--implemented'
                          : r.implementationStatus === 'pilot_trial'
                          ? 'impl-pill--pilot'
                          : r.implementationStatus === 'unknown'
                          ? 'impl-pill--unknown'
                          : 'impl-pill--not-implemented'
                      }`}
                    >
                      {r.implementationStatus.replace('_', ' ').toUpperCase()}
                    </span>
                  </td>
                  <td className="tabular-nums">
                    {r.baselineKwh.toFixed(1)} kWh
                    <span className="table-subtext">{r.baselinePeriod.label.split('(')[0]}</span>
                  </td>
                  <td className="tabular-nums">
                    {r.postActionKwh !== null ? (
                      `${r.postActionKwh.toFixed(1)} kWh`
                    ) : (
                      <span className="text-muted">None Recorded</span>
                    )}
                  </td>
                  <td>
                    <div className="diff-cell tabular-nums">
                      {r.measuredDifferenceKwh !== null ? (
                        <>
                          <strong
                            className={
                              r.measuredDifferenceKwh > 0
                                ? 'text-variance-favorable'
                                : 'text-variance-elevated'
                            }
                          >
                            {r.measuredDifferenceKwh > 0
                              ? `+${r.measuredDifferenceKwh} kWh`
                              : `${r.measuredDifferenceKwh} kWh`}
                          </strong>
                          <span className="diff-pct-sub">
                            ({r.percentageReduction !== null ? `${r.percentageReduction}%` : 'N/A'})
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">N/A</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`ver-status-badge ${
                        r.status === 'verified_positive'
                          ? 'ver-status-badge--positive'
                          : r.status === 'inconclusive'
                          ? 'ver-status-badge--inconclusive'
                          : r.status === 'awaiting_post_data'
                          ? 'ver-status-badge--awaiting'
                          : 'ver-status-badge--not-started'
                      }`}
                    >
                      {r.statusLabel}
                    </span>
                  </td>
                  <td className="text-right">
                    <button
                      className="btn-inspect-audit"
                      onClick={() => setSelectedRecord(r)}
                      title={`Inspect full M&V audit trail for ${r.id}`}
                    >
                      <span>Inspect</span>
                      <ArrowRight size={12} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 6. Detail Inspection Slide-over / Modal */}
      {selectedRecord && (
        <div className="audit-modal-backdrop" onClick={() => setSelectedRecord(null)}>
          <div
            className="audit-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="audit-modal__header">
              <div>
                <span className="audit-modal__tag">M&V Verification Audit Record &bull; {selectedRecord.id}</span>
                <h3 id="audit-modal-title" className="audit-modal__title">
                  {selectedRecord.recommendationTitle}
                </h3>
              </div>
              <button
                className="btn-close-modal"
                onClick={() => setSelectedRecord(null)}
                aria-label="Close audit panel"
              >
                <X size={18} />
              </button>
            </div>

            <div className="audit-modal__body">
              {/* Primary Info Grid */}
              <div className="audit-info-grid">
                <div className="audit-info-item">
                  <span className="info-label">Monitored Space</span>
                  <span className="info-value">{selectedRecord.roomName}</span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">Equipment Asset</span>
                  <span className="info-value">{selectedRecord.equipmentName || 'Zonal Equipment'}</span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">Physical Implementation</span>
                  <span className="info-value font-semibold">
                    {selectedRecord.implementationStatus.replace('_', ' ').toUpperCase()}
                  </span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">Verification Status</span>
                  <span className="info-value font-semibold">{selectedRecord.statusLabel}</span>
                </div>
              </div>

              {/* Baseline vs Post-Action Comparison */}
              <div className="audit-comparison-card">
                <h4 className="card-heading">Energy Measurement Comparison</h4>
                <div className="comparison-cols">
                  <div className="comp-col">
                    <span className="comp-label">Pre-Action Baseline</span>
                    <strong className="comp-val tabular-nums">{selectedRecord.baselineKwh.toFixed(1)} kWh/day</strong>
                    <span className="comp-period">{selectedRecord.baselinePeriod.label}</span>
                  </div>
                  <div className="comp-divider">&rarr;</div>
                  <div className="comp-col">
                    <span className="comp-label">Post-Action Measured</span>
                    <strong className="comp-val tabular-nums">
                      {selectedRecord.postActionKwh !== null
                        ? `${selectedRecord.postActionKwh.toFixed(1)} kWh/day`
                        : 'None Recorded'}
                    </strong>
                    <span className="comp-period">
                      {selectedRecord.postActionPeriod?.label || 'No post-action readings recorded'}
                    </span>
                  </div>
                  <div className="comp-divider">=</div>
                  <div className="comp-col">
                    <span className="comp-label">Measured Reduction</span>
                    <strong
                      className={`comp-val tabular-nums ${
                        selectedRecord.measuredDifferenceKwh !== null && selectedRecord.measuredDifferenceKwh > 0
                          ? 'text-variance-favorable'
                          : 'text-muted'
                      }`}
                    >
                      {selectedRecord.measuredDifferenceKwh !== null
                        ? `${selectedRecord.measuredDifferenceKwh > 0 ? `+${selectedRecord.measuredDifferenceKwh}` : selectedRecord.measuredDifferenceKwh} kWh`
                        : 'N/A'}
                    </strong>
                    <span className="comp-period">
                      {selectedRecord.percentageReduction !== null
                        ? `${selectedRecord.percentageReduction}% reduction`
                        : 'Reduction unavailable'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Distinction between simulated and verified */}
              <div className="audit-sim-card">
                <div className="sim-header">
                  <Info size={15} />
                  <span>Separation of Model Estimate vs. Physical Reality</span>
                </div>
                <div className="sim-body">
                  <div className="sim-metric">
                    <span className="sim-label">Simulated Model Estimate:</span>
                    <span className="sim-val">
                      {selectedRecord.simulatedSavingsKwh !== undefined
                        ? `${selectedRecord.simulatedSavingsKwh} kWh/day (Hypothetical Projection)`
                        : 'Not Simulated'}
                    </span>
                  </div>
                  <div className="sim-metric">
                    <span className="sim-label">Empirically Verified Savings:</span>
                    <span className="sim-val text-muted">
                      N/A (No physical implementation or hardware telemetry)
                    </span>
                  </div>
                </div>
              </div>

              {/* Data Quality Notes */}
              <div className="audit-evidence-section">
                <h4 className="section-title">Supporting Telemetry Evidence & Limitations</h4>
                <p className="evidence-summary">{selectedRecord.evidenceSummary}</p>

                <h5 className="notes-title">Data Quality Observations:</h5>
                <ul className="audit-notes-list">
                  {selectedRecord.dataQualityNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                  <li>
                    <strong>Adjustment Status:</strong> {selectedRecord.adjustmentNotes}
                  </li>
                </ul>
              </div>
            </div>

            <div className="audit-modal__footer">
              <span className="footer-disclaimer">
                WattWise Integration-Ready M&V Framework • IPMVP Option B/C Compliance Architecture
              </span>
              <button className="btn-modal-close" onClick={() => setSelectedRecord(null)}>
                Close Audit View
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}