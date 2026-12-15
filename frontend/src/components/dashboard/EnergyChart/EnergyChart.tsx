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
import type { ChartDataPoint, TimeRange } from '@/types';
import './EnergyChart.css';

interface EnergyChartProps {
  data: ChartDataPoint[];
  timeRange: TimeRange;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    value: number;
    dataKey: string;
    name: string;
    color: string;
  }>;
  label?: string;
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const actualItem = payload.find((p) => p.dataKey === 'actualKwh');
  const baselineItem = payload.find((p) => p.dataKey === 'baselineKwh');

  const actual = actualItem?.value;
  const baseline = baselineItem?.value;
  const diff = actual != null && baseline != null ? actual - baseline : null;

  return (
    <div className="energy-chart-tooltip">
      <div className="energy-chart-tooltip__header">{label}</div>
      <div className="energy-chart-tooltip__rows">
        {actual != null && (
          <div className="energy-chart-tooltip__row">
            <span className="energy-chart-tooltip__dot energy-chart-tooltip__dot--actual" />
            <span className="energy-chart-tooltip__label">Actual Consumption:</span>
            <span className="energy-chart-tooltip__val tabular-nums">
              {actual.toFixed(1)} kWh
            </span>
          </div>
        )}
        {baseline != null && (
          <div className="energy-chart-tooltip__row">
            <span className="energy-chart-tooltip__dot energy-chart-tooltip__dot--baseline" />
            <span className="energy-chart-tooltip__label">Expected Baseline:</span>
            <span className="energy-chart-tooltip__val tabular-nums">
              {baseline.toFixed(1)} kWh
            </span>
          </div>
        )}
        {diff != null && (
          <div className="energy-chart-tooltip__diff">
            <span>Variance:</span>
            <strong
              className={`tabular-nums ${diff > 0 ? 'energy-chart-tooltip__diff--elevated' : 'energy-chart-tooltip__diff--favorable'}`}
            >
              {diff > 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)} kWh
            </strong>
          </div>
        )}
      </div>
    </div>
  );
}

export function EnergyChart({ data, timeRange }: EnergyChartProps) {
  const getIntervalLabel = () => {
    switch (timeRange) {
      case 'today':
        return 'Today (2-Hour Intervals)';
      case '7d':
        return 'Past 7 Days (Daily Totals)';
      case '30d':
        return 'Past 30 Days (Rolling 3-Day Buckets)';
      default:
        return 'Energy Profile';
    }
  };

  return (
    <div className="energy-chart-card">
      <div className="energy-chart-card__header">
        <div>
          <h3 className="energy-chart-card__title">
            Consumption Profile vs. Expected Baseline
          </h3>
          <p className="energy-chart-card__subtitle">
            Energy consumption compared with expected baseline &bull; {getIntervalLabel()}
          </p>
        </div>
        <div className="energy-chart-card__badge-wrap">
          <span className="energy-chart-card__unit-tag">Units: kWh</span>
        </div>
      </div>

      <div className="energy-chart-card__body">
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart
            data={data}
            margin={{ top: 12, right: 16, left: -10, bottom: 0 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="#D5DCDA"
              opacity={0.7}
            />
            <XAxis
              dataKey="time"
              tickLine={false}
              axisLine={{ stroke: '#D5DCDA' }}
              tick={{ fill: '#687579', fontSize: 11 }}
              dy={6}
            />
            <YAxis
              tickLine={false}
              axisLine={{ stroke: '#D5DCDA' }}
              tick={{ fill: '#687579', fontSize: 11 }}
              dx={-4}
            />
            <Tooltip content={<CustomTooltip />} />
            <Legend
              verticalAlign="top"
              align="right"
              iconType="plainline"
              wrapperStyle={{ paddingBottom: 12, fontSize: 12 }}
              formatter={(value) => (
                <span style={{ color: '#202629', fontWeight: 500 }}>
                  {value === 'actualKwh'
                    ? 'Actual Consumption (kWh)'
                    : 'Expected Baseline (kWh)'}
                </span>
              )}
            />
            {/* Actual energy consumption area */}
            <Area
              type="monotone"
              dataKey="actualKwh"
              name="actualKwh"
              stroke="#202629"
              strokeWidth={2}
              fill="rgba(48, 58, 62, 0.08)"
              activeDot={{ r: 4, stroke: '#202629', strokeWidth: 2, fill: '#FFFFFF' }}
            />
            {/* Baseline expected energy line */}
            <Line
              type="monotone"
              dataKey="baselineKwh"
              name="baselineKwh"
              stroke="#537A91"
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
              activeDot={{ r: 4, stroke: '#537A91', strokeWidth: 2, fill: '#FFFFFF' }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="energy-chart-card__footer">
        <span className="energy-chart-card__note">
          Baseline modeled using historical operating hours and occupancy patterns.
        </span>
      </div>
    </div>
  );
}

