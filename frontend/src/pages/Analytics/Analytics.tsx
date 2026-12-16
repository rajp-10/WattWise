import { useState, useMemo } from 'react';
import {
  Calendar,
  AlertTriangle,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Link } from 'react-router-dom';
import {
  useRoomAnalytics,
  useTelemetry,
  useDepartment,
  useAlerts,
} from '@/hooks/useApi';
import type {
  AnalyticsDateRange,
} from '@/types';
import './Analytics.css';

interface TooltipPayloadItem {
  value: number;
  dataKey: string;
  name: string;
  color: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
}

function AnalyticsChartTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const actualItem = payload.find((p) => p.dataKey === 'actualKwh');
  const baselineItem = payload.find((p) => p.dataKey === 'baselineKwh');

  const actual = actualItem?.value;
  const baseline = baselineItem?.value;
  const diff = actual != null && baseline != null ? actual - baseline : null;

  return (
    <div className="analytics-tooltip">
      <div className="analytics-tooltip__header">{label}</div>
      <div className="analytics-tooltip__rows">
        {actual != null && (
          <div className="analytics-tooltip__row">
            <span className="tooltip-dot tooltip-dot--actual" />
            <span className="tooltip-label">Actual Consumption:</span>
            <span className="tooltip-val tabular-nums">{actual.toFixed(1)} kWh</span>
          </div>
        )}
        {baseline != null && (
          <div className="analytics-tooltip__row">
            <span className="tooltip-dot tooltip-dot--baseline" />
            <span className="tooltip-label">Expected Baseline:</span>
            <span className="tooltip-val tabular-nums">{baseline.toFixed(1)} kWh</span>
          </div>
        )}
        {diff != null && (
          <div className="analytics-tooltip__diff">
            <span>Variance:</span>
            <strong
              className={`tabular-nums ${
                diff > 0 ? 'text-variance-elevated' : 'text-variance-favorable'
              }`}
            >
              {diff > 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)} kWh
            </strong>
          </div>
        )}
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  // Filters state
  const [selectedRange, setSelectedRange] = useState<AnalyticsDateRange>('today');
  const [customStart] = useState<string>('2026-11-15');
  const [customEnd] = useState<string>('2026-11-22');

  // Table filtering and sorting
  const [tableTypeFilter, setTableTypeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'actual' | 'variance' | 'share'>('actual');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const { department } = useDepartment();
  const { data: telemetryRes, isLoading: telemetryLoading } = useTelemetry(selectedRange, customStart, customEnd);
  const { data: roomRes, isLoading: roomsLoading } = useRoomAnalytics(selectedRange, customStart, customEnd);
  const { data: alertsRes } = useAlerts({ status: 'active' });

  const telemetryData = telemetryRes?.data;
  const roomRows = roomRes?.data || [];
  const alerts = alertsRes?.data || [];

  const totalActual = roomRows.reduce((sum, r) => sum + r.actualKwh, 0);
  const totalBaseline = roomRows.reduce((sum, r) => sum + r.baselineKwh, 0);

  const varianceKwh = Number((totalActual - totalBaseline).toFixed(1));
  const variancePercent =
    totalBaseline > 0
      ? Number((((totalActual - totalBaseline) / totalBaseline) * 100).toFixed(1))
      : null;

  // Filtered & sorted table rows
  const displayRoomRows = useMemo(() => {
    const filtered = roomRows.filter((r) => {
      if (tableTypeFilter !== 'all' && r.type !== tableTypeFilter) {
        return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      let valA = a.actualKwh;
      let valB = b.actualKwh;
      if (sortBy === 'variance') {
        valA = a.varianceKwh;
        valB = b.varianceKwh;
      } else if (sortBy === 'share') {
        valA = a.shareOfTotalPercent;
        valB = b.shareOfTotalPercent;
      }
      return sortOrder === 'asc' ? valA - valB : valB - valA;
    });
  }, [roomRows, tableTypeFilter, sortBy, sortOrder]);

  const handleSort = (field: 'actual' | 'variance' | 'share') => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('desc');
    }
  };

  return (
    <div className="analytics-page">
      {/* 1. Page Header */}
      <div className="analytics-header">
        <div className="analytics-header__left">
          <div className="analytics-header__title-row">
            <h2 className="analytics-header__title">Energy Analytics & Historical Analysis</h2>
          </div>
          <p className="analytics-header__subtitle">
            Historical consumption tracking, baseline variance analysis & room-level energy comparisons &bull; {department.name}
          </p>
        </div>
      </div>

      {/* 2. Date Range Toolbar & Filter Presets */}
      <div className="analytics-toolbar">
        <div className="range-presets" role="group" aria-label="Date range presets">
          <button
            className={`preset-pill ${selectedRange === 'today' ? 'preset-pill--active' : ''}`}
            onClick={() => {
              setSelectedRange('today');
            }}
          >
            Today
          </button>
          <button
            className={`preset-pill ${selectedRange === '7d' ? 'preset-pill--active' : ''}`}
            onClick={() => {
              setSelectedRange('7d');
            }}
          >
            Last 7 Days
          </button>
          <button
            className={`preset-pill ${selectedRange === '30d' ? 'preset-pill--active' : ''}`}
            onClick={() => {
              setSelectedRange('30d');
            }}
          >
            Last 30 Days
          </button>
          <button
            className={`preset-pill ${selectedRange === '90d' ? 'preset-pill--active' : ''}`}
            onClick={() => {
              setSelectedRange('90d');
            }}
          >
            Last 90 Days
          </button>
        </div>

        <div className="active-range-chip">
          <Calendar size={13} />
          <span>Scope: {telemetryData?.rangeLabel || 'Loading...'}</span>
        </div>
      </div>

      {/* 3. Performance Metrics Strip (6 KPI Cards) */}
      <div className="analytics-metrics-strip" data-testid="analytics-kpi-cards">
        {telemetryLoading || roomsLoading ? (
          <div className="analytics-loading" role="status">
            <Loader2 size={32} className="login-loading__spinner" />
          </div>
        ) : (
          <>
            <div className="analytics-metric-card">
              <span className="metric-label">Total Energy Consumption</span>
              <div className="metric-value-row">
                <span className="metric-value tabular-nums">{totalActual.toLocaleString()}</span>
                <span className="metric-unit">kWh</span>
              </div>
            </div>

            <div className="analytics-metric-card">
              <span className="metric-label">Expected Baseline</span>
              <div className="metric-value-row">
                <span className="metric-value tabular-nums">{totalBaseline.toLocaleString()}</span>
                <span className="metric-unit">kWh</span>
              </div>
            </div>

            <div className="analytics-metric-card">
              <span className="metric-label">Consumption Variance</span>
              <div className="metric-value-row">
                <span
                  className={`metric-value tabular-nums ${
                    varianceKwh > 0 ? 'text-variance-elevated' : 'text-variance-favorable'
                  }`}
                >
                  {varianceKwh > 0 ? `+${varianceKwh}` : varianceKwh}
                </span>
                <span className="metric-unit">kWh</span>
              </div>
            </div>

            <div className="analytics-metric-card">
              <span className="metric-label">Variance Percentage</span>
              <div className="metric-value-row">
                <span
                  className={`metric-value tabular-nums ${
                    variancePercent !== null && variancePercent > 0
                      ? 'text-variance-elevated'
                      : 'text-variance-favorable'
                  }`}
                >
                  {variancePercent !== null ? (
                    <>{`+${variancePercent.toFixed(1)}%`}</>
                  ) : (
                    'N/A'
                  )}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 4. Historical Trend Chart Card */}
      <div className="analytics-chart-card">
        <div className="chart-card-header">
          <h3 className="chart-card-title">Historical Consumption Trend</h3>
        </div>

        {telemetryLoading ? (
          <div className="analytics-loading" role="status">
            <Loader2 size={32} className="login-loading__spinner" />
          </div>
        ) : telemetryData?.points && telemetryData.points.length > 0 ? (
          <div className="chart-container" style={{ width: '100%', height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={telemetryData.points}
                margin={{ top: 10, right: 20, left: 0, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#D5DCDA" vertical={false} />
                <XAxis
                  dataKey="time"
                  stroke="#687579"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: '#D5DCDA' }}
                  dy={8}
                />
                <YAxis
                  stroke="#687579"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  unit=" kWh"
                  dx={-4}
                />
                <Tooltip content={<AnalyticsChartTooltip />} />
                <Legend
                  verticalAlign="top"
                  align="right"
                  wrapperStyle={{ paddingBottom: '12px', fontSize: '12px' }}
                />
                <Area
                  type="monotone"
                  dataKey="actualKwh"
                  name="Actual Consumption"
                  stroke="#202629"
                  strokeWidth={2}
                  fill="#B7D957"
                  fillOpacity={0.25}
                />
                <Line
                  type="monotone"
                  dataKey="baselineKwh"
                  name="Expected Baseline"
                  stroke="#C28A36"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="chart-empty-state">
            <AlertTriangle size={24} className="chart-empty-state__icon" />
            <h4>No Telemetry Readings Available</h4>
          </div>
        )}
      </div>

      {/* 6. Room-Wise Energy Comparison Table */}
      <div className="room-comparison-section">
        <div className="room-comparison-header">
          <h3 className="section-title">Room-Wise Energy Comparison</h3>
          <div className="table-controls">
            <label htmlFor="type-filter" className="table-control-label">Type:</label>
            <select
              id="type-filter"
              className="table-select"
              value={tableTypeFilter}
              onChange={(e) => setTableTypeFilter(e.target.value)}
            >
              <option value="all">All Types</option>
              <option value="classroom">Classrooms</option>
              <option value="lab">Laboratories</option>
            </select>
          </div>
        </div>

        <div className="room-table-container">
          <table className="analytics-table">
            <thead>
              <tr>
                <th scope="col">Room / Zone</th>
                <th
                  scope="col"
                  className="th-sortable"
                  onClick={() => handleSort('actual')}
                >
                  <span>Actual (kWh)</span>
                </th>
                <th scope="col">Baseline (kWh)</th>
                <th
                  scope="col"
                  className="th-sortable"
                  onClick={() => handleSort('variance')}
                >
                  <span>Variance</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {roomsLoading ? (
                <tr><td colSpan={4}>Loading...</td></tr>
              ) : displayRoomRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="table-empty">No room data available.</td>
                </tr>
              ) : (
                displayRoomRows.map((room) => (
                  <tr key={room.id} className="room-row">
                    <td>
                      <div className="room-identity">
                        <span className="room-name">{room.name}</span>
                        <span className="room-type-tag">{room.type}</span>
                      </div>
                    </td>
                    <td className="tabular-nums font-semibold">
                      {room.actualKwh.toFixed(1)}
                    </td>
                    <td className="tabular-nums text-secondary">
                      {room.baselineKwh.toFixed(1)}
                    </td>
                    <td
                      className={`tabular-nums font-medium ${
                        room.varianceKwh > 0 ? 'text-variance-elevated' : 'text-variance-favorable'
                      }`}
                    >
                      {room.varianceKwh > 0 ? `+${room.varianceKwh.toFixed(1)}` : room.varianceKwh.toFixed(1)}
                      <span className="variance-pct">
                        ({room.variancePercent !== null ? `${room.variancePercent > 0 ? '+' : ''}${room.variancePercent.toFixed(1)}%` : 'N/A'})
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 7. Potential Inefficiency Investigations */}
      <div className="anomaly-investigation-section">
        <div className="anomaly-investigation-header">
          <div className="anomaly-title-row">
            <AlertTriangle size={18} className="anomaly-icon" />
            <h3 className="section-title">Potential Inefficiency Investigations</h3>
          </div>
          <p className="section-subtitle">
            Active anomaly alerts requiring facility follow-up &bull; {department.name}
          </p>
        </div>

        {alerts.length > 0 ? (
          <div className="anomaly-cards-grid">
            {alerts.map((alert) => (
              <article key={alert.id} className="anomaly-card">
                <div className="anomaly-card__top">
                  <span className="anomaly-room">{alert.roomName}</span>
                  <span className="anomaly-date">
                    {new Date(alert.detectedAt).toLocaleDateString()}
                  </span>
                </div>
                <h4 className="anomaly-card__title">{alert.title}</h4>
                <p className="anomaly-card__desc">{alert.description}</p>
                {alert.evidence && (
                  <div className="anomaly-card__evidence">
                    <strong>Evidence</strong>
                    <p>{alert.evidence}</p>
                  </div>
                )}
                <div className="anomaly-card__footer">
                  <span className="anomaly-disclaimer">
                    Automated anomaly detection — verify on site before actioning.
                  </span>
                  <Link to="/alerts" className="btn-investigate-link">
                    Investigate in Alerts <ArrowRight size={12} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="section-subtitle">
            No active energy anomalies detected across department rooms.
          </p>
        )}
      </div>
    </div>
  );
}