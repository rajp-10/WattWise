import { useState, useMemo } from 'react';
import {
  AlertTriangle,
  Search,
  Clock,
  AlertCircle,
  Info,
  Check,
  ShieldAlert,
} from 'lucide-react';
import { useAlerts, useUpdateAlertStatus } from '@/hooks/useApi';
import type { AlertSeverity, AlertStatus } from '@/types';
import './Alerts.css';

type FilterTab = 'all' | 'warning' | 'critical' | 'under_investigation' | 'resolved';

export function AlertsPage() {
  const { data: alertsRes, isLoading: alertsLoading } = useAlerts({ status: 'active' });
  const updateAlertStatusMutation = useUpdateAlertStatus();

  const alerts = alertsRes?.data || [];
  const isBackendUnavailable = alertsRes?.isUnavailable;
  const alertsLoadingState = alertsLoading;

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAlertId, setSelectedAlertId] = useState<string>(alerts[0]?.id || '');

  const filteredAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      // Search
      const matchesSearch =
        searchQuery === '' ||
        alert.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        alert.roomName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        alert.evidence.toLowerCase().includes(searchQuery.toLowerCase());

      // Filter tabs
      let matchesTab = true;
      if (filterTab === 'warning') matchesTab = alert.severity === 'warning';
      if (filterTab === 'critical') matchesTab = alert.severity === 'critical';
      if (filterTab === 'under_investigation') matchesTab = alert.status === 'active';
      if (filterTab === 'resolved') matchesTab = alert.status === 'resolved';

      return matchesSearch && matchesTab;
    });
  }, [alerts, searchQuery, filterTab]);

  const selectedAlert = alerts.find((a) => a.id === selectedAlertId) || filteredAlerts[0] || null;

  const handleUpdateStatus = (id: string, newStatus: AlertStatus) => {
    updateAlertStatusMutation.mutate({ id, status: newStatus });
  };

  const getSeverityBadge = (severity: AlertSeverity) => {
    switch (severity) {
      case 'critical':
        return (
          <span className="status-badge status-badge--critical">
            <AlertCircle size={12} /> CRITICAL
          </span>
        );
      case 'warning':
        return (
          <span className="status-badge status-badge--warning">
            <AlertTriangle size={12} /> POTENTIAL WASTE
          </span>
        );
      case 'info':
      default:
        return (
          <span className="status-badge status-badge--info">
            <Info size={12} /> INFORMATIONAL
          </span>
        );
    }
  };

  // Counts for tabs
  const warningCount = alerts.filter((a) => a.severity === 'warning').length;
  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
  const activeCount = alerts.filter((a) => a.status === 'active').length;
  const resolvedCount = alerts.filter((a) => a.status === 'resolved').length;

  return (
    <div className="alerts-page">
      {/* Header */}
      <div className="alerts-header">
        <div>
          <div className="alerts-header__title-row">
            <h2 className="alerts-header__title">Energy Inefficiency Alerts</h2>
            <span className="data-quality-indicator">
              <Info size={12} />
              <span>Integration-Ready Telemetry Architecture</span>
            </span>
          </div>
          <p className="alerts-header__subtitle">
            Facility operational anomalies &bull; CSIT-CY Department
          </p>
        </div>

        <div className="alerts-badge-strip">
          <span className="alert-count-pill alert-count-pill--active">
            {activeCount} Under Investigation
          </span>
          <span className="alert-count-pill">
            {resolvedCount} Resolved Records
          </span>
        </div>
      </div>

      {/* Backend Unavailable Banner */}
      {isBackendUnavailable && !alertsLoadingState && (
        <div className="backend-unavailable-banner" role="status">
          <AlertTriangle size={16} />
          <span>Backend unavailable — displaying empty state. Configure VITE_API_BASE_URL to connect.</span>
        </div>
      )}

      {/* Responsible Language Disclaimer */}
      <div className="alerts-disclaimer">
        <ShieldAlert size={16} className="alerts-disclaimer__icon" />
        <span className="alerts-disclaimer__text">
          <strong>Responsible Anomaly Governance:</strong> Telemetry variations identify empirical deviations from modeled operating baselines. They do not constitute confirmed waste or hardware failure and require on-site facility verification.
        </span>
      </div>

      {/* Filter Tabs & Search */}
      <div className="alerts-toolbar">
        <div className="alerts-tabs" role="tablist">
          <button
            className={`tab-btn ${filterTab === 'all' ? 'tab-btn--active' : ''}`}
            onClick={() => setFilterTab('all')}
          >
            All Alerts ({alerts.length})
          </button>
          <button
            className={`tab-btn ${filterTab === 'warning' ? 'tab-btn--active' : ''}`}
            onClick={() => setFilterTab('warning')}
          >
            Warning ({warningCount})
          </button>
          <button
            className={`tab-btn ${filterTab === 'critical' ? 'tab-btn--active' : ''}`}
            onClick={() => setFilterTab('critical')}
          >
            Critical ({criticalCount})
          </button>
          <button
            className={`tab-btn ${filterTab === 'under_investigation' ? 'tab-btn--active' : ''}`}
            onClick={() => setFilterTab('under_investigation')}
          >
            Under Investigation ({activeCount})
          </button>
          <button
            className={`tab-btn ${filterTab === 'resolved' ? 'tab-btn--active' : ''}`}
            onClick={() => setFilterTab('resolved')}
          >
            Resolved ({resolvedCount})
          </button>
        </div>

        <div className="search-box">
          <Search size={14} className="search-box__icon" />
          <input
            type="text"
            className="search-box__input"
            placeholder="Search alerts by room or evidence..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search alerts"
          />
        </div>
      </div>

      {/* 2-Column Layout: Alert List (left) + Alert Detail View (right) */}
      <div className="alerts-split-layout">
        {/* Left Column: Alert List */}
        <div className="alerts-list-column">
          {alertsLoadingState ? (
            <div className="alerts-empty-card">
              <div className="login-loading__spinner" style={{width: 24, height: 24}} />
              Loading alert data...
            </div>
          ) : filteredAlerts.length === 0 ? (
            <div className="alerts-empty-card">
              <p>No alerts match the selected filter criteria.</p>
            </div>
          ) : (
            filteredAlerts.map((alert) => {
              const isSelected = selectedAlert?.id === alert.id;
              const isResolved = alert.status === 'resolved';

              return (
                <div
                  key={alert.id}
                  className={`alert-card ${isSelected ? 'alert-card--selected' : ''} ${
                    isResolved ? 'alert-card--resolved' : ''
                  }`}
                  onClick={() => setSelectedAlertId(alert.id)}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSelected}
                >
                  <div className="alert-card__top">
                    <span className="alert-card__room">{alert.roomName}</span>
                    {getSeverityBadge(alert.severity)}
                  </div>

                  <h4 className="alert-card__title">{alert.title}</h4>

                  <p className="alert-card__evidence-preview">{alert.evidence}</p>

                  <div className="alert-card__bottom">
                    <span className="alert-card__time">
                      <Clock size={11} />
                      {alert.detectedAt}
                    </span>
                    <span
                      className={`alert-card__status ${
                        isResolved ? 'status-text--resolved' : 'status-text--active'
                      }`}
                    >
                      {alert.status === 'active' ? 'Under investigation' : alert.status}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Column: Detailed Investigation View */}
        <div className="alert-detail-column">
          {selectedAlert ? (
            <div className="detail-panel">
              <div className="detail-panel__header">
                <div className="detail-panel__title-group">
                  <div className="detail-panel__top-meta">
                    <span className="detail-panel__room-tag">{selectedAlert.roomName}</span>
                    {getSeverityBadge(selectedAlert.severity)}
                    <span className="detail-panel__time">
                      Detected: <strong>{selectedAlert.detectedAt}</strong>
                    </span>
                  </div>
                  <h3 className="detail-panel__title">{selectedAlert.title}</h3>
                </div>

                <div className="detail-panel__status-badge">
                  Status:{' '}
                  <strong className="status-highlight">
                    {selectedAlert.status === 'active'
                      ? 'Under Investigation'
                      : selectedAlert.status.toUpperCase()}
                  </strong>
                </div>
              </div>

              <div className="detail-panel__body">
                {/* 1. Summary Explanation */}
                <div className="detail-section">
                  <h4 className="detail-section__title">Anomaly Assessment & Description</h4>
                  <p className="detail-section__desc">{selectedAlert.description}</p>
                </div>

                {/* 2. Supporting Telemetry & Threshold */}
                <div className="detail-section">
                  <h4 className="detail-section__title">Supporting Empirical Telemetry</h4>
                  <div className="evidence-callout">
                    <div className="evidence-callout__row">
                      <span className="evidence-label">Observed Telemetry:</span>
                      <span className="evidence-val">{selectedAlert.evidence}</span>
                    </div>
                    {selectedAlert.threshold && (
                      <div className="evidence-callout__row">
                        <span className="evidence-label">Configured Threshold:</span>
                        <span className="evidence-val font-semibold">{selectedAlert.threshold}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Contextual Data: Occupancy & Schedule */}
                <div className="detail-section">
                  <h4 className="detail-section__title">Operational Facility Context</h4>
                  <div className="context-grid">
                    <div className="context-item">
                      <span className="context-label">Occupancy Context</span>
                      <p className="context-text">{selectedAlert.occupancyContext || 'Telemetry indicates vacancy.'}</p>
                    </div>
                    <div className="context-item">
                      <span className="context-label">Operating Schedule Context</span>
                      <p className="context-text">{selectedAlert.scheduleContext || 'Standard operating hours apply.'}</p>
                    </div>
                  </div>
                </div>

                {/* 4. Recommended Investigation Steps */}
                {selectedAlert.investigationSteps && selectedAlert.investigationSteps.length > 0 && (
                  <div className="detail-section">
                    <h4 className="detail-section__title">Recommended Facility Investigation Steps</h4>
                    <ol className="investigation-steps-list">
                      {selectedAlert.investigationSteps.map((step, idx) => (
                        <li key={idx} className="step-item">
                          <span className="step-number">{idx + 1}</span>
                          <span className="step-text">{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>

              {/* Action Bar */}
              <div className="detail-panel__footer">
                <span className="footer-disclaimer">
                  Status updates record investigation progress for facility team tracking.
                </span>

                <div className="footer-actions">
                  {selectedAlert.status === 'active' ? (
                    <>
                      <button
                        className="btn-action-primary"
                        onClick={() => handleUpdateStatus(selectedAlert.id, 'resolved')}
                        title="Mark this anomaly as resolved after facility verification"
                      >
                        <Check size={14} />
                        <span>Mark as Resolved</span>
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn-action-secondary"
                      onClick={() => handleUpdateStatus(selectedAlert.id, 'active')}
                      title="Reopen investigation for further review"
                    >
                      <span>Reopen for Investigation</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="detail-panel detail-panel--empty">
              <p>Select an alert to view supporting evidence and recommended steps.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}