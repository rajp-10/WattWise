import type { DashboardMetrics } from '@/types';
import { Zap, Gauge, AlertTriangle, TrendingUp } from 'lucide-react';
import './MetricsStrip.css';

interface MetricsStripProps {
  metrics: DashboardMetrics;
}

export function MetricsStrip({ metrics }: MetricsStripProps) {
  const isPositiveVariance = metrics.baselineVarianceKwh > 0;

  return (
    <section className="metrics-strip" aria-label="Energy summary metrics" data-testid="metrics-strip">
      {/* Metric 1: Energy Consumed Today */}
      <div className="metric-cell">
        <div className="metric-cell__header">
          <span className="metric-cell__icon">
            <Zap size={15} strokeWidth={2} />
          </span>
          <span className="metric-cell__label">Energy Consumed Today</span>
        </div>
        <div className="metric-cell__body">
          <span className="metric-cell__value tabular-nums">
            {metrics.energyConsumedToday.toFixed(1)}
          </span>
          <span className="metric-cell__unit">kWh</span>
        </div>
        <div className="metric-cell__footer">
          <span className="metric-cell__context">
            Expected baseline: <strong>{metrics.baselineExpectedKwh.toFixed(1)} kWh</strong>
          </span>
        </div>
      </div>

      {/* Metric 2: Current Demand */}
      <div className="metric-cell">
        <div className="metric-cell__header">
          <span className="metric-cell__icon">
            <Gauge size={15} strokeWidth={2} />
          </span>
          <span className="metric-cell__label">Current Demand</span>
        </div>
        <div className="metric-cell__body">
          <span className="metric-cell__value tabular-nums">
            {metrics.currentDemandKw.toFixed(1)}
          </span>
          <span className="metric-cell__unit">kW</span>
        </div>
        <div className="metric-cell__footer">
          <span className="metric-cell__context">
            Reporting interval: <strong>Last 15 min</strong>
          </span>
        </div>
      </div>

      {/* Metric 3: Potential Waste Alerts */}
      <div className="metric-cell">
        <div className="metric-cell__header">
          <span className="metric-cell__icon metric-cell__icon--warning">
            <AlertTriangle size={15} strokeWidth={2} />
          </span>
          <span className="metric-cell__label">Potential Inefficiencies</span>
        </div>
        <div className="metric-cell__body">
          <span className="metric-cell__value tabular-nums">
            {metrics.potentialWasteAlerts}
          </span>
          <span className="metric-cell__unit">flagged</span>
        </div>
        <div className="metric-cell__footer">
          <span className="status-badge status-badge--warning">
            Needs facility review
          </span>
        </div>
      </div>

      {/* Metric 4: Estimated Baseline Variance */}
      <div className="metric-cell">
        <div className="metric-cell__header">
          <span className="metric-cell__icon">
            <TrendingUp size={15} strokeWidth={2} />
          </span>
          <span className="metric-cell__label">Baseline Variance (Est.)</span>
        </div>
        <div className="metric-cell__body">
          <span className={`metric-cell__value tabular-nums ${isPositiveVariance ? 'metric-cell__value--elevated' : 'metric-cell__value--favorable'}`}>
            {isPositiveVariance ? `+${metrics.baselineVarianceKwh.toFixed(1)}` : metrics.baselineVarianceKwh.toFixed(1)}
          </span>
          <span className="metric-cell__unit">kWh</span>
        </div>
        <div className="metric-cell__footer">
          <span className="metric-cell__context">
            {isPositiveVariance ? (
              <span className="metric-cell__variance-tag metric-cell__variance-tag--elevated">
                +{metrics.baselineVariancePercent.toFixed(1)}% vs model
              </span>
            ) : (
              <span className="metric-cell__variance-tag metric-cell__variance-tag--favorable">
                {metrics.baselineVariancePercent.toFixed(1)}% vs model
              </span>
            )}
            <span className="metric-cell__subnote">Subject to verification</span>
          </span>
        </div>
      </div>
    </section>
  );
}

