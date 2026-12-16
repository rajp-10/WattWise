import { useState, useMemo } from 'react';
import {
  Loader2,
  AlertTriangle,
  X,
  Search,
  ChevronsUpDown,
} from 'lucide-react';
import { useAuditLogs } from '@/hooks/useApi';
import type { AuditLogEvent } from '@/types';
import './AuditLog.css';

export function AuditLogPage() {
  const {
    data: eventsRes,
    isLoading,
    isError,
    error,
  } = useAuditLogs();

  const events: AuditLogEvent[] = eventsRes?.data || [];
  const isBackendUnavailable = eventsRes?.isUnavailable;

  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');

  const setStatusFromSelect = (value: string) => {
    setStatusFilter(value as 'all' | 'success' | 'failed');
  };
  const setOutcomeFromSelect = (value: string) => {
    setOutcomeFilter(value as 'all' | 'success' | 'failed' | 'pending');
  };
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'success' | 'failed' | 'pending'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d' | 'custom'>('all');
  const [dateRange, setDateRange] = useState<{ start: string; end: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEvent, setSelectedEvent] = useState<AuditLogEvent | null>(null);
  const [page, setPage] = useState(1);

  const pageSize = 10;

  const paginatedEvents = useMemo(() => {
    let result = events;

    // Status filter
    if (statusFilter !== 'all') {
      result = result.filter(
        (e: AuditLogEvent) => e.outcome === statusFilter,
      );
    }

    // Action filter
    if (actionFilter !== 'all') {
      result = result.filter(
        (e: AuditLogEvent) => e.action_type === actionFilter,
      );
    }

    // Role filter
    if (roleFilter !== 'all') {
      result = result.filter(
        (e: AuditLogEvent) => e.user_role === roleFilter,
      );
    }

    // Outcome filter
    if (outcomeFilter !== 'all') {
      result = result.filter(
        (e: AuditLogEvent) => e.outcome === outcomeFilter,
      );
    }

    // Date range filter
    if (dateFilter !== 'all' && dateRange) {
      const start = new Date(dateRange.start);
      const end = new Date(dateRange.end);
      result = result.filter((e: AuditLogEvent) => {
        const eventDate = new Date(e.timestamp);
        return eventDate >= start && eventDate <= end;
      });
    }

    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.trim().toLowerCase();
      result = result.filter(
        (e: AuditLogEvent) =>
          e.timestamp.toLowerCase().includes(query) ||
          e.user.toLowerCase().includes(query) ||
          e.action_type.toLowerCase().includes(query) ||
          e.affected_resource.toLowerCase().includes(query) ||
          (e.details && e.details.toLowerCase().includes(query)),
      );
    }

    // Sort by timestamp descending
    const sorted = [...result].sort(
      (a: { timestamp: string }, b: { timestamp: string }) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
    return sorted;
  }, [events, statusFilter, actionFilter, roleFilter, outcomeFilter, dateFilter, dateRange, searchQuery]);

  // Summary metrics
  const totalEvents = events.length;
  const successfulEvents = events.filter((e) => e.outcome === 'success').length;
  const failedEvents = events.filter((e) => e.outcome === 'failed').length;

  // Page calculation
  const totalPages = Math.ceil(paginatedEvents.length / pageSize);
  const startIndex = (page - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const currentPageEvents = paginatedEvents.slice(startIndex, endIndex);

  // Handle backend unavailable
  if (isBackendUnavailable && !isLoading && !isError) {
    return (
      <div className="audit-page">
        <div className="empty-state-banner" role="status">
          <AlertTriangle size={48} className="empty-state-icon" />
          <h3>No audit data available</h3>
          <p>Backend unavailable — displaying empty state. Configure VITE_API_BASE_URL to connect.</p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="audit-page">
        <div className="loading-state">
          <Loader2 size={32} className="login-loading__spinner" />
          <span>Loading audit logs...</span>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="audit-page">
        <div className="error-state" role="alert">
          <AlertTriangle size={32} />
          <span>Failed to load audit logs: {String(error)}</span>
        </div>
      </div>
    );
  }

  if (totalEvents === 0) {
    return (
      <div className="audit-page">
        <div className="empty-state-banner" role="status">
          <AlertTriangle size={48} className="empty-state-icon" />
          <h3>No audit events recorded</h3>
          <p>No audit events have been logged yet. Actions such as recommendation approvals, schedule modifications, and simulated equipment commands will appear here.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="audit-page">
      {/* 1. Header */}
      <header className="audit-header">
        <div className="audit-header__left">
          <h2 className="audit-header__title">Audit Log</h2>
          <p className="audit-header__subtitle">System actions and administrative events</p>
        </div>

        <div className="audit-header__actions">
          <button
            className="btn-icon btn-icon--secondary"
            onClick={() => setSelectedEvent(null)}
            title="Clear selection"
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* 2. Filter Toolbar */}
      <div className="audit-toolbar">
        <div className="toolbar-group">
          <label htmlFor="audit-status-filter" className="toolbar-label">Outcome:</label>
          <select
            id="audit-status-filter"
            className="toolbar-select"
            value={statusFilter}
            onChange={(e) => setStatusFromSelect((e.target as HTMLSelectElement).value)}
          >
            <option value="all">All Outcomes</option>
            <option value="success">Successful</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        <div className="toolbar-group">
          <label htmlFor="audit-action-filter" className="toolbar-label">Action Type:</label>
          <select
            id="audit-action-filter"
            className="toolbar-select"
            value={actionFilter}
            onChange={(e) => setActionFilter((e.target as HTMLSelectElement).value)}
          >
            <option value="all">All Action Types</option>
            <option value="recommendation_approval">Recommendation Approval</option>
            <option value="schedule_modification">Schedule Modification</option>
            <option value="equipment_command">Equipment Command</option>
            <option value="admin_action">Administrative Action</option>
          </select>
        </div>

        <div className="toolbar-group">
          <label htmlFor="audit-role-filter" className="toolbar-label">User Role:</label>
          <select
            id="audit-role-filter"
            className="toolbar-select"
            value={roleFilter}
            onChange={(e) => setRoleFilter((e.target as HTMLSelectElement).value)}
          >
            <option value="all">All Roles</option>
            <option value="admin">Admin</option>
            <option value="faculty">Faculty</option>
            <option value="student">Student</option>
          </select>
        </div>

        <div className="toolbar-group">
          <label htmlFor="audit-outcome-filter" className="toolbar-label">Outcome:</label>
          <select
            id="audit-outcome-filter"
            className="toolbar-select"
            value={outcomeFilter}
            onChange={(e) => setOutcomeFromSelect((e.target as HTMLSelectElement).value)}
          >
            <option value="all">All Outcomes</option>
            <option value="success">Successful</option>
            <option value="failed">Failed</option>
            <option value="pending">Pending</option>
          </select>
        </div>

        <div className="toolbar-group">
          <label htmlFor="audit-search" className="toolbar-label">Search:</label>
          <input
            type="text"
            id="audit-search"
            className="toolbar-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search timestamp, user, action..." />
        </div>

        <div className="toolbar-group">
          <label htmlFor="audit-date-filter" className="toolbar-label">Date Range:</label>
          <select
            id="audit-date-filter"
            className="toolbar-select"
            value={dateFilter}
            onChange={(e) => {
              const value = (e.target as HTMLSelectElement).value;
              setDateFilter(value as 'all' | 'today' | '7d' | '30d' | 'custom');
              if (value === 'custom') {
                setDateRange(null);
              } else if (value === 'all') {
                setDateRange(null);
              } else {
                const now = new Date();
                if (value === 'today') {
                  setDateRange({
                    start: new Date(now.setHours(0, 0, 0, 0)).toISOString(),
                    end: new Date(now.setHours(23, 59, 59, 999)).toISOString(),
                  });
                } else if (value === '7d') {
                  const sevenDaysAgo = new Date(now);
                  sevenDaysAgo.setDate(now.getDate() - 6);
                  setDateRange({
                    start: sevenDaysAgo.toISOString(),
                    end: new Date(now.setHours(23, 59, 59, 999)).toISOString(),
                  });
                } else if (value === '30d') {
                  const thirtyDaysAgo = new Date(now);
                  thirtyDaysAgo.setDate(now.getDate() - 29);
                  setDateRange({
                    start: thirtyDaysAgo.toISOString(),
                    end: new Date(now.setHours(23, 59, 59, 999)).toISOString(),
                  });
                }
              }
            }}
          >
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="custom">Custom Range...</option>
          </select>
        </div>
      </div>

      {/* 3. Summary Cards */}
      <div className="audit-summary-strip">
        <div className="audit-metric-card">
          <div className="metric-value tabular-nums">
            {totalEvents > 0 ? totalEvents : '—'}
          </div>
          <div className="metric-sub">Total Events</div>
        </div>

        <div className="audit-metric-card audit-metric-card--success">
          <div className="metric-value tabular-nums">
            {successfulEvents > 0 ? successfulEvents : '—'}
          </div>
          <div className="metric-sub">Successful</div>
        </div>

        <div className="audit-metric-card audit-metric-card--failed">
          <div className="metric-value tabular-nums">
            {failedEvents > 0 ? failedEvents : '—'}
          </div>
          <div className="metric-sub">Failed</div>
        </div>
      </div>

      {/* 4. Audit Table */}
      <div className="audit-table-container">
        <table className="audit-table">
          <thead>
            <tr>
              <th scope="col">Timestamp</th>
              <th scope="col">User</th>
              <th scope="col">Role</th>
              <th scope="col">Action Type</th>
              <th scope="col">Affected Resource</th>
              <th scope="col">Outcome</th>
              <th scope="col" className="text-right">Details</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} className="table-empty-cell">
                  <Loader2 size={20} className="login-loading__spinner" />
                  <span>Loading audit logs...</span>
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={7} className="table-empty-cell table-empty-cell--error">
                  <AlertTriangle size={20} />
                  <span>Failed to load: {String(error)}</span>
                </td>
              </tr>
            ) : currentPageEvents.length === 0 ? (
              <tr>
                <td colSpan={7} className="table-empty-cell">
                  <Search size={20} className="empty-icon" />
                  <p>No audit events match the selected filters.</p>
                </td>
              </tr>
            ) : currentPageEvents.map((event: AuditLogEvent) => (
              <tr
                key={event.id}
                className="audit-table__row"
                onMouseEnter={() => {
                  if (totalEvents > 0 && event.outcome === 'failed') {
                    return setSelectedEvent(event);
                  }
                }}
                onMouseLeave={() => setSelectedEvent(null)}
              >
                <td className="font-mono text-xs">
                  {new Date(event.timestamp).toLocaleString()}
                </td>
                <td>{event.user}</td>
                <td>
                  <span className="role-badge role-badge--{event.user_role}">
                    {event.user_role}
                  </span>
                </td>
                <td>
                  <span className="action-badge action-badge--{
                    event.action_type === 'recommendation_approval'
                      ? 'success'
                      : event.action_type === 'schedule_modification'
                        ? 'warning'
                        : event.action_type === 'equipment_command'
                          ? 'info'
                          : 'secondary'
                  }">
                    {event.action_type.replace('_', ' ')}
                  </span>
                </td>
                <td>{event.affected_resource}</td>
                <td>
                  <span className="outcome-badge outcome-badge--{
                    event.outcome === 'success' ? 'success' :
                    event.outcome === 'failed' ? 'failed' : 'pending'
                  }">
                    {event.outcome}
                  </span>
                </td>
                <td className="text-right">
                  <button
                    className="btn-inspect-audit"
                    onClick={() => setSelectedEvent(event)}
                    title={`View audit details for event ${event.id}`}
                  >
                    <span>View</span>
                    <ChevronsUpDown size={12} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 5. Pagination */}
      {totalPages > 1 && currentPageEvents.length > 0 && (
        <div className="audit-pagination">
          <button
            className="pagination-btn"
            disabled={page === 1}
            onClick={() => setPage(1)}
          >
            First
          </button>
          <button
            className="pagination-btn"
            disabled={page === 1 || totalEvents === 0}
            onClick={() => setPage(prev => Math.max(prev - 1, 1))}
          >
            Previous
          </button>
          <span className="pagination-info">
            Page {page} of {totalPages} — {totalEvents} events
          </span>
          <button
            className="pagination-btn"
            disabled={page === totalPages || totalEvents === 0}
            onClick={() => setPage(prev => Math.min(prev + 1, totalPages))}
          >
            Next
          </button>
          <button
            className="pagination-btn"
            disabled={page === totalPages || totalEvents === 0}
            onClick={() => setPage(totalPages)}
          >
            Last
          </button>
        </div>
      )}

      {/* 6. Event Details Modal */}
      {selectedEvent && (
        <div className="audit-modal-backdrop" onClick={() => setSelectedEvent(null)}>
          <div
            className="audit-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="audit-modal__header">
              <div>
                <span className="audit-modal__tag">Audit Event &bull; {selectedEvent.id}</span>
                <h3 id="audit-modal-title" className="audit-modal__title">
                  {selectedEvent.action_type.replace('_', ' ')}
                </h3>
              </div>
              <button
                className="btn-close-modal"
                onClick={() => setSelectedEvent(null)}
                aria-label="Close audit panel"
              >
                <X size={18} />
              </button>
            </div>

            <div className="audit-modal__body">
              <div className="audit-info-grid">
                <div className="audit-info-item">
                  <span className="info-label">Timestamp</span>
                  <span className="info-value">{new Date(
                    selectedEvent.timestamp,
                  ).toLocaleString()}</span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">User</span>
                  <span className="info-value">{selectedEvent.user}</span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">Role</span>
                  <span className="info-value font-semibold">
                    {selectedEvent.user_role}
                  </span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">Action Type</span>
                  <span className="info-value font-semibold">
                    {selectedEvent.action_type.replace('_', ' ')}
                  </span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">Affected Resource</span>
                  <span className="info-value">{selectedEvent.affected_resource}</span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">Outcome</span>
                  <span className="info-value font-semibold outcome-badge outcome-badge--{
                    selectedEvent.outcome === 'success' ? 'success' :
                    selectedEvent.outcome === 'failed' ? 'failed' : 'pending'
                  }">
                    {selectedEvent.outcome}
                  </span>
                </div>
              </div>

              <div className="audit-info-grid">
                <div className="audit-info-item">
                  <span className="info-label">Details</span>
                  <span className="info-value">{selectedEvent.details || 'No additional details'}</span>
                </div>
                <div className="audit-info-item">
                  <span className="info-label">ID</span>
                  <span className="info-value font-mono">{selectedEvent.id}</span>
                </div>
              </div>
            </div>

            <div className="audit-modal__footer">
              <span className="footer-disclaimer">
                WattWise Audit Log • Integration-Ready • No live backend integration
              </span>
              <button className="btn-modal-close" onClick={() => setSelectedEvent(null)}>
                Close Audit View
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}