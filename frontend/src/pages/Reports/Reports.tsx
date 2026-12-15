import { useState, useMemo } from 'react';
import {
  Printer,
  Download,
  AlertTriangle,
  Info,
  Loader2,
} from 'lucide-react';
import type {
  EnergyReportCategory,
  AnalyticsDateRange,
  ReportFilterOptions,
  RoomTypeFilter,
} from '@/types';
import { useDepartment, useRooms, useReport } from '@/hooks/useApi';
import {
  downloadCsvFile,
  validateCustomDateRange,
  AVAILABLE_DEMO_DATE_RANGE,
} from '@/utils/analyticsCalculations';
import {
  getReportData,
  generateReportCsv,
  type DisplayReportPayload,
} from '@/utils/reportGenerators';
import './Reports.css';

interface CategoryTab {
  id: EnergyReportCategory;
  label: string;
  shortDesc: string;
}

const CATEGORY_TABS: CategoryTab[] = [
  { id: 'consumption', label: 'Energy Consumption', shortDesc: 'Department totals, interval demand & baselines' },
  { id: 'room_breakdown', label: 'Room-Wise Energy', shortDesc: 'Zonal consumption shares & load allocation' },
  { id: 'inefficiency', label: 'Inefficiencies & Anomalies', shortDesc: 'Off-hours load deviations & alert records' },
  { id: 'recommendation_action', label: 'Recommendations & Actions', shortDesc: 'Optimization proposals & simulation models' },
  { id: 'savings_verification', label: 'Savings Verification (M&V)', shortDesc: 'Pre- & post-action comparisons under IPMVP' },
];

const DATE_RANGE_OPTIONS: { value: AnalyticsDateRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 Days' },
  { value: '30d', label: 'Last 30 Days' },
  { value: '90d', label: 'Last 90 Days' },
  { value: 'custom', label: 'Custom Range' },
];

export function ReportsPage() {
  const [category, setCategory] = useState<EnergyReportCategory>('consumption');
  const [dateRange, setDateRange] = useState<AnalyticsDateRange>('today');
  const [customStart, setCustomStart] = useState<string>('2026-11-15');
  const [customEnd, setCustomEnd] = useState<string>('2026-11-22');
  const [roomType, setRoomType] = useState<RoomTypeFilter>('all');
  const [roomId, setRoomId] = useState<string>('all');

  const { department } = useDepartment();
  const { data: roomsRes, isLoading: roomsLoading } = useRooms();

  const filterOptions: ReportFilterOptions = useMemo(
    () => ({ category, dateRange, customStart, customEnd, roomType, roomId }),
    [category, dateRange, customStart, customEnd, roomType, roomId],
  );

  // Server-side report contract requested for backend status; the printable
  // document is composed locally from operational room data so it degrades
  // gracefully (empty states, no fabricated measurements) when the backend
  // is unavailable.
  const { data: reportRes } = useReport(filterOptions);
  const rooms = roomsRes?.data || [];
  const isBackendUnavailable = Boolean(reportRes?.isUnavailable || roomsRes?.isUnavailable);

  const report: DisplayReportPayload = useMemo(
    () => getReportData(filterOptions, department, rooms),
    [filterOptions, department, rooms],
  );

  const customDateError = useMemo(() => {
    if (dateRange !== 'custom') return null;
    return validateCustomDateRange(customStart, customEnd);
  }, [dateRange, customStart, customEnd]);

  const handleExportCsv = () => {
    const dateStamp = new Date().toISOString().split('T')[0];
    downloadCsvFile(
      generateReportCsv(report),
      `wattwise_report_${category}_${dateStamp}.csv`,
    );
  };

  const handlePrint = () => window.print();

  return (
    <div className="reports-page">
      {/* Header */}
      <div className="reports-header no-print">
        <div className="reports-header__left">
          <h2 className="reports-header__title">Energy Reports &amp; Analytics Generator</h2>
          <p className="reports-header__subtitle">
            Generate, inspect, print, and export compliance-ready facility energy reports &bull;{' '}
            {department?.name || 'Department'}
          </p>
        </div>
        <div className="reports-header__actions">
          <button className="btn-action-outline" onClick={handlePrint}>
            <Printer size={14} />
            <span>Print / Save PDF</span>
          </button>
          <button className="btn-action-primary" onClick={handleExportCsv}>
            <Download size={14} />
            <span>Export Report CSV</span>
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="report-categories-strip no-print" role="tablist" aria-label="Report categories">
        {CATEGORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={category === tab.id}
            className={`category-tab-btn ${category === tab.id ? 'category-tab-btn--active' : ''}`}
            onClick={() => setCategory(tab.id)}
          >
            <span className="tab-label">{tab.label}</span>
            <span className="tab-sub">{tab.shortDesc}</span>
          </button>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="reports-toolbar no-print">
        <div className="toolbar-section">
          <label htmlFor="report-date-range" className="toolbar-section-label">
            Date Range:
          </label>
          <select
            id="report-date-range"
            className="date-input"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as AnalyticsDateRange)}
          >
            {DATE_RANGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {dateRange === 'custom' && (
          <div className="custom-date-inputs">
            <div className="date-input-wrap">
              <label htmlFor="report-custom-start" className="date-label">
                Start:
              </label>
              <input
                id="report-custom-start"
                type="date"
                className="date-input"
                min={AVAILABLE_DEMO_DATE_RANGE.min}
                max={AVAILABLE_DEMO_DATE_RANGE.max}
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
              />
            </div>
            <div className="date-input-wrap">
              <label htmlFor="report-custom-end" className="date-label">
                End:
              </label>
              <input
                id="report-custom-end"
                type="date"
                className="date-input"
                min={AVAILABLE_DEMO_DATE_RANGE.min}
                max={AVAILABLE_DEMO_DATE_RANGE.max}
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="toolbar-section">
          <label htmlFor="report-room-type" className="toolbar-section-label">
            Room Type:
          </label>
          <select
            id="report-room-type"
            className="date-input"
            value={roomType}
            onChange={(e) => setRoomType(e.target.value as RoomTypeFilter)}
          >
            <option value="all">All Rooms</option>
            <option value="classroom">Classrooms</option>
            <option value="lab">Labs</option>
          </select>
        </div>

        <div className="toolbar-section">
          <label htmlFor="report-room-scope" className="toolbar-section-label">
            Room Scope:
          </label>
          <select
            id="report-room-scope"
            className="date-input"
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
          >
            <option value="all">All Rooms ({rooms.length})</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {customDateError && (
        <div className="report-error-banner">
          <AlertTriangle size={16} />
          <span>{customDateError}</span>
        </div>
      )}

      {!roomsLoading && isBackendUnavailable && rooms.length === 0 && (
        <div className="report-error-banner">
          <AlertTriangle size={16} />
          <span>
            Backend unavailable — connect the WattWise API (VITE_API_BASE_URL) to populate this
            report. No placeholder measurements are shown.
          </span>
        </div>
      )}

      {/* Printable Document Sheet */}
      <div className="report-preview-sheet">
        <div className="doc-header">
          <div>
            <span className="doc-org-name">{department?.name}</span>
            <h1 className="doc-title">{report.title}</h1>
            <p className="doc-subtitle">{report.subtitle}</p>
          </div>
          <div className="doc-header__right">
            <div className="meta-row">
              <span className="meta-label">Scope:</span>
              <span className="meta-val">{report.scopeLabel}</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Generated:</span>
              <span className="meta-val">
                {new Date(report.generationDate).toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        <div className="doc-disclaimer-box">
          <Info size={16} className="disclaimer-icon" />
          <p>
            <strong>Data Provenance &amp; Architecture Disclosure:</strong> This report is compiled
            from operational telemetry returned by the WattWise API. When the backend is not
            connected, empty states are shown instead of placeholder measurements. Compliance-grade
            verification requires calibrated physical sub-meters.
          </p>
        </div>

        <div className="doc-kpi-grid">
          {report.summaryMetrics.map((metric, i) => (
            <div key={i} className="doc-kpi-card">
              <span className="doc-kpi-label">{metric.label}</span>
              <div className="doc-kpi-val-row">
                <span className="doc-kpi-val">{metric.value}</span>
                {metric.unit && <span className="doc-kpi-unit">{metric.unit}</span>}
              </div>
            </div>
          ))}
        </div>

        <div className="doc-table-section">
          <h3 className="table-title">Detailed Measurement &amp; Allocation Ledger</h3>
          <div className="doc-table-container">
            <table className="doc-table">
              <thead>
                <tr>
                  {report.columns.map((column, i) => (
                    <th key={i}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {roomsLoading ? (
                  <tr>
                    <td colSpan={report.columns.length} className="doc-table-empty">
                      <Loader2 size={14} /> Loading report data...
                    </td>
                  </tr>
                ) : report.rows.length === 0 ? (
                  <tr>
                    <td colSpan={report.columns.length} className="doc-table-empty">
                      No data available for the selected criteria.
                    </td>
                  </tr>
                ) : (
                  report.rows.map((row, i) => (
                    <tr key={i} className="doc-table__row">
                      {row.map((cell, j) => (
                        <td key={j}>{cell}</td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="doc-notes-section">
          <h3 className="notes-heading">Report Notes &amp; Methodology</h3>
          <ul className="notes-list">
            {report.disclaimers.map((note, i) => (
              <li key={i}>{note}</li>
            ))}
          </ul>
        </div>

        <div className="doc-signoff-section">
          <div className="signoff-box">
            <span className="signoff-label">Prepared By</span>
            <div className="signoff-line"></div>
            <span className="signoff-name">
              {department?.name || 'Department'} — Facilities Energy Management
            </span>
            <span className="signoff-stamp">WattWise Reporting</span>
          </div>
          <div className="signoff-box">
            <span className="signoff-label">Reviewed By</span>
            <div className="signoff-line"></div>
            <span className="signoff-name">Department Administration</span>
            <span className="signoff-stamp">Pending Signature</span>
          </div>
        </div>
      </div>
    </div>
  );
}
