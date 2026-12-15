import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  ArrowRight,
  TrendingDown,
  Info,
  Check,
  X,
  Loader2,
} from 'lucide-react';
import {
  useRecommendations,
  useUpdateRecommendationStatus,
  useDepartment,
} from '@/hooks/useApi';
import type { Recommendation, RecommendationPriority } from '@/types';
import './Recommendations.css';

export function RecommendationsPage() {
  const { department } = useDepartment();
  const { data: recommendationsRes, isLoading, isError, error } = useRecommendations();
  const updateStatusMutation = useUpdateRecommendationStatus();

  const recommendations = recommendationsRes?.data || [];
  const isBackendUnavailable = recommendationsRes?.isUnavailable;

  const [selectedRecId, setSelectedRecId] = useState<string>(
    recommendations[0]?.id || '',
  );
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');

  // Confirmation modal state
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    type: 'approve' | 'reject';
    rec: Recommendation | null;
  }>({
    isOpen: false,
    type: 'approve',
    rec: null,
  });
  const [rejectReason, setRejectReason] = useState('');

  // Selected recommendation
  const selectedRec =
    recommendations.find((r) => r.id === selectedRecId) ||
    recommendations[0] ||
    null;

  // Filtered recommendations list
  const filteredRecs = recommendations.filter((r) => {
    const matchesPriority =
      filterPriority === 'all' || r.priority === filterPriority;
    const matchesStatus =
      filterStatus === 'all' || r.status === filterStatus;
    return matchesPriority && matchesStatus;
  });

  // Summary counts
  const totalCount = recommendations.length;
  const pendingCount = recommendations.filter((r) => r.status === 'pending').length;
  const approvedCount = recommendations.filter((r) => r.status === 'approved').length;
  const rejectedCount = recommendations.filter((r) => r.status === 'rejected').length;

  const handleOpenConfirm = (type: 'approve' | 'reject', rec: Recommendation) => {
    setConfirmModal({ isOpen: true, type, rec });
    setRejectReason('');
  };

  const handleConfirmAction = () => {
    if (!confirmModal.rec) return;
    if (confirmModal.type === 'approve') {
      updateStatusMutation.mutate({ id: confirmModal.rec.id, status: 'approved' });
    } else {
      updateStatusMutation.mutate({ id: confirmModal.rec.id, status: 'rejected', reason: rejectReason || undefined });
    }
    setConfirmModal({ isOpen: false, type: 'approve', rec: null });
  };

  const getPriorityBadge = (priority: RecommendationPriority) => {
    switch (priority) {
      case 'high':
        return (
          <span className="priority-pill priority-pill--high">
            <AlertTriangle size={11} /> High Priority
          </span>
        );
      case 'medium':
        return (
          <span className="priority-pill priority-pill--medium">
            <Clock size={11} /> Medium Priority
          </span>
        );
      case 'low':
      default:
        return (
          <span className="priority-pill priority-pill--low">
            <Info size={11} /> Low Priority
          </span>
        );
    }
  };

  const getStatusBadge = (status: Recommendation['status']) => {
    switch (status) {
      case 'approved':
        return (
          <span className="status-badge status-badge--success">
            <CheckCircle2 size={12} /> Approved
          </span>
        );
      case 'rejected':
        return (
          <span className="status-badge status-badge--critical">
            <XCircle size={12} /> Rejected
          </span>
        );
      case 'pending':
      default:
        return (
          <span className="status-badge status-badge--warning">
            <Clock size={12} /> Pending Review
          </span>
        );
    }
  };

  return (
    <div className="recommendations-page">
      {/* Header */}
      <div className="recommendations-header">
        <div>
          <div className="recommendations-header__title-row">
            <h2 className="recommendations-header__title">Optimization Recommendations</h2>
          </div>
          <p className="recommendations-header__subtitle">
            Algorithmic efficiency proposals generated from facility telemetry analysis • {department.name}
          </p>
        </div>
      </div>

      {/* Backend Unavailable Banner */}
      {isBackendUnavailable && !isLoading && (
        <div className="backend-unavailable-banner" role="status">
          <AlertTriangle size={16} />
          <span>Backend unavailable — displaying empty state. Configure VITE_API_BASE_URL to connect.</span>
        </div>
      )}

      {/* Summary Metrics Strip */}
      <div className="rec-summary-strip">
        <div className="rec-metric-card">
          <span className="rec-metric-label">Total Generated</span>
          <span className="rec-metric-value tabular-nums">{totalCount}</span>
          <span className="rec-metric-sub">Across {department.totalMonitoredRooms} monitored spaces ({department.code})</span>
        </div>
        <div className="rec-metric-card">
          <span className="rec-metric-label">Pending Review</span>
          <span className="rec-metric-value rec-metric-value--pending tabular-nums">
            {pendingCount}
          </span>
          <span className="rec-metric-sub">Awaiting admin assessment</span>
        </div>
        <div className="rec-metric-card">
          <span className="rec-metric-label">Approved</span>
          <span className="rec-metric-value rec-metric-value--approved tabular-nums">
            {approvedCount}
          </span>
          <span className="rec-metric-sub">Ready for implementation</span>
        </div>
        <div className="rec-metric-card">
          <span className="rec-metric-label">Rejected</span>
          <span className="rec-metric-value rec-metric-value--rejected tabular-nums">
            {rejectedCount}
          </span>
          <span className="rec-metric-sub">Archived with explanation</span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rec-toolbar">
        <div className="rec-filter-group">
          <label htmlFor="priority-filter" className="rec-filter-label">Priority:</label>
          <select
            id="priority-filter"
            className="rec-filter-select"
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
          >
            <option value="all">All Priorities</option>
            <option value="high">High Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="low">Low Priority</option>
          </select>

          <label htmlFor="status-filter" className="rec-filter-label">Status:</label>
          <select
            id="status-filter"
            className="rec-filter-select"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>

        <div className="rec-toolbar-hint">
          <span>Workflow: Review Evidence → Approve → Implement Change</span>
        </div>
      </div>

      {/* Split Layout: List (Left) + Detail Panel (Right) */}
      <div className="rec-split-layout">
        {/* Left Column: Recommendation Cards */}
        <div className="rec-list-column">
          {isLoading ? (
            <div className="rec-loading-state">
              <Loader2 size={24} className="login-loading__spinner" />
              <span>Loading recommendations...</span>
            </div>
          ) : isError ? (
            <div className="rec-error-state">
              <AlertTriangle size={24} />
              <span>Failed to load: {error instanceof Error ? error.message : String(error)}</span>
            </div>
          ) : filteredRecs.length === 0 ? (
            <div className="rec-empty-state">
              <p>No recommendations match the selected filters.</p>
            </div>
          ) : (
            filteredRecs.map((rec) => {
              const isSelected = selectedRec?.id === rec.id;
              return (
                <div
                  key={rec.id}
                  className={`rec-card ${isSelected ? 'rec-card--selected' : ''} ${
                    rec.status === 'rejected' ? 'rec-card--rejected' : ''
                  }`}
                  onClick={() => setSelectedRecId(rec.id)}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSelected}
                >
                  <div className="rec-card__top">
                    <span className="rec-card__room">{rec.roomName}</span>
                    {getPriorityBadge(rec.priority)}
                  </div>

                  <h4 className="rec-card__title">{rec.title}</h4>

                  <p className="rec-card__evidence-preview">{rec.evidence}</p>

                  <div className="rec-card__footer">
                    <span className="rec-card__savings">
                      <TrendingDown size={12} />
                      Est. ~{rec.estimatedSavingsKwh} kWh/day (-{rec.estimatedSavingsPercent}%)
                    </span>
                    {getStatusBadge(rec.status)}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Column: Detailed Proposal Panel */}
        <div className="rec-detail-column">
          {selectedRec ? (
            <div className="rec-detail-panel">
              <div className="rec-detail-panel__header">
                <div>
                  <div className="rec-detail-panel__top-meta">
                    <span className="rec-room-pill">{selectedRec.roomName}</span>
                    {getPriorityBadge(selectedRec.priority)}
                    <span className="rec-date">Detected: {selectedRec.detectionDate}</span>
                  </div>
                  <h3 className="rec-detail-panel__title">{selectedRec.title}</h3>
                </div>

                <div className="rec-status-wrap">
                  {getStatusBadge(selectedRec.status)}
                </div>
              </div>

              <div className="rec-detail-panel__body">
                {/* 1. Supporting Evidence & Telemetry */}
                <div className="rec-section">
                  <h4 className="rec-section__title">Supporting Evidence & Anomaly Telemetry</h4>
                  <div className="rec-evidence-box">
                    <p className="rec-evidence-text">{selectedRec.evidence}</p>
                    <div className="rec-context-row">
                      <div className="context-chip">
                        <span className="context-chip__label">Occupancy Context</span>
                        <span className="context-chip__val">{selectedRec.occupancyContext}</span>
                      </div>
                      <div className="context-chip">
                        <span className="context-chip__label">Current Schedule</span>
                        <span className="context-chip__val">{selectedRec.currentSchedule}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Proposed Action & Schedule Adjustment */}
                <div className="rec-section">
                  <h4 className="rec-section__title">Proposed Facility Action</h4>
                  <div className="rec-proposal-box">
                    <p className="rec-proposal-action">{selectedRec.proposedAction}</p>
                    <div className="rec-schedule-compare">
                      <div className="compare-col">
                        <span className="compare-col__label">Current Configuration</span>
                        <span className="compare-col__val">{selectedRec.currentSchedule}</span>
                      </div>
                      <ArrowRight size={16} className="compare-arrow" />
                      <div className="compare-col compare-col--proposed">
                        <span className="compare-col__label">Proposed Schedule Adjustment</span>
                        <span className="compare-col__val">{selectedRec.proposedSchedule}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Estimated Energy Impact & Operational Assessment */}
                <div className="rec-section">
                  <h4 className="rec-section__title">Estimated Impact & Model Estimates</h4>
                  <div className="rec-impact-grid">
                    <div className="impact-cell">
                      <span className="impact-label">Estimated Energy Reduction</span>
                      <span className="impact-value tabular-nums">
                        ~{selectedRec.estimatedSavingsKwh} kWh / day
                      </span>
                      <span className="impact-sub">
                        Estimated -{selectedRec.estimatedSavingsPercent}% of room consumption
                      </span>
                      <span className="impact-disclaimer">
                        * Modeled simulation estimate — not verified savings
                      </span>
                    </div>

                    <div className="impact-cell">
                      <span className="impact-label">Expected Operational Impact</span>
                      <p className="impact-desc">{selectedRec.expectedOperationalImpact}</p>
                    </div>
                  </div>
                </div>

                {/* 4. Rationale & Assumptions */}
                <div className="rec-section">
                  <h4 className="rec-section__title">Rationale & Environmental Assumptions</h4>
                  <p className="rec-rationale-text">{selectedRec.rationale}</p>
                  <div className="rec-assumptions-box">
                    <span className="assumptions-label">Limitations & Assumptions:</span>
                    <p className="assumptions-text">{selectedRec.limitationsAndAssumptions}</p>
                  </div>
                </div>
              </div>

              {/* Action Buttons Toolbar */}
              <div className="rec-detail-panel__footer">
                <span className="rec-footer-disclaimer">
                  Approval records the decision for implementation planning. No remote equipment control is executed.
                </span>

                <div className="rec-footer-actions">
                  {selectedRec.status === 'pending' && (
                    <>
                      <button
                        className="btn-reject"
                        onClick={() => handleOpenConfirm('reject', selectedRec)}
                        disabled={updateStatusMutation.isPending}
                      >
                        <X size={14} />
                        <span>Reject</span>
                      </button>
                      <button
                        className="btn-approve"
                        onClick={() => handleOpenConfirm('approve', selectedRec)}
                        disabled={updateStatusMutation.isPending}
                      >
                        <Check size={14} />
                        <span>Approve</span>
                      </button>
                    </>
                  )}

                  {selectedRec.status === 'approved' && (
                    <span className="rec-status-note">
                      <CheckCircle2 size={14} /> Approved — Ready for facilities team implementation
                    </span>
                  )}

                  {selectedRec.status === 'rejected' && (
                    <button
                      className="btn-reopen"
                      onClick={() => handleOpenConfirm('approve', selectedRec)}
                      disabled={updateStatusMutation.isPending}
                    >
                      <span>Reconsider & Approve</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rec-detail-panel rec-detail-panel--empty">
              <p>Select a recommendation to inspect supporting evidence and model estimates.</p>
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmModal.isOpen && confirmModal.rec && (
        <div className="modal-backdrop" onClick={() => setConfirmModal({ isOpen: false, type: 'approve', rec: null })}>
          <div className="modal-card modal-card--confirm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <h3 className="modal-card__title">
                {confirmModal.type === 'approve'
                  ? 'Confirm Recommendation Approval'
                  : 'Confirm Recommendation Rejection'}
              </h3>
              <button
                className="modal-card__close"
                onClick={() => setConfirmModal({ isOpen: false, type: 'approve', rec: null })}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-card__body">
              <p className="confirm-body-text">
                {confirmModal.type === 'approve' ? (
                  <>
                    Are you sure you want to approve <strong>"{confirmModal.rec.title}"</strong> for{' '}
                    <strong>{confirmModal.rec.roomName}</strong>?
                    <br />
                    <br />
                    This will mark the recommendation as <strong>Approved</strong> and unlock the{' '}
                    <strong>Energy Simulation Workflow</strong>. No physical equipment commands or BMS overrides will be sent.
                  </>
                ) : (
                  <>
                    Are you sure you want to reject <strong>"{confirmModal.rec.title}"</strong>?
                    <br />
                    <br />
                    The recommendation will be archived. You may provide an operational reason below:
                  </>
                )}
              </p>

              {confirmModal.type === 'reject' && (
                <div className="confirm-field">
                  <label htmlFor="reject-reason" className="confirm-label">
                    Operational Reason (Optional):
                  </label>
                  <textarea
                    id="reject-reason"
                    className="confirm-textarea"
                    placeholder="e.g., Specialized evening lab research session requires un-slept workstations."
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    rows={3}
                  />
                </div>
              )}
            </div>

            <div className="modal-card__footer">
              <button
                className="btn-secondary"
                onClick={() => setConfirmModal({ isOpen: false, type: 'approve', rec: null })}
              >
                Cancel
              </button>
              <button
                className={confirmModal.type === 'approve' ? 'btn-approve' : 'btn-reject'}
                onClick={handleConfirmAction}
                disabled={updateStatusMutation.isPending}
              >
                {updateStatusMutation.isPending ? (
                  <>
                    <Loader2 size={14} className="login-loading__spinner" />
                    Processing...
                  </>
                ) : (
                  confirmModal.type === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}