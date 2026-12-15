import type { TimeRange } from '@/types';
import { Calendar } from 'lucide-react';
import './DashboardHeader.css';

interface DashboardHeaderProps {
  department: string;
  timeRange: TimeRange;
  onTimeRangeChange: (range: TimeRange) => void;
}

export function DashboardHeader({
  department,
  timeRange,
  onTimeRangeChange,
}: DashboardHeaderProps) {
  return (
    <div className="dashboard-header">
      <div className="dashboard-header__main">
        <div className="dashboard-header__title-row">
          <h2 className="dashboard-header__title">Energy Overview</h2>
        </div>
        <p className="dashboard-header__subtitle">
          <span className="dashboard-header__dept">{department}</span>
        </p>
      </div>

      <div className="dashboard-header__controls">
        <div className="time-range-selector" role="group" aria-label="Select data time interval">
          <span className="time-range-selector__icon">
            <Calendar size={14} />
          </span>
          <button
            type="button"
            className={`time-range-selector__btn ${timeRange === 'today' ? 'time-range-selector__btn--active' : ''}`}
            onClick={() => onTimeRangeChange('today')}
            aria-pressed={timeRange === 'today'}
          >
            Today
          </button>
          <button
            type="button"
            className={`time-range-selector__btn ${timeRange === '7d' ? 'time-range-selector__btn--active' : ''}`}
            onClick={() => onTimeRangeChange('7d')}
            aria-pressed={timeRange === '7d'}
          >
            7 Days
          </button>
          <button
            type="button"
            className={`time-range-selector__btn ${timeRange === '30d' ? 'time-range-selector__btn--active' : ''}`}
            onClick={() => onTimeRangeChange('30d')}
            aria-pressed={timeRange === '30d'}
          >
            30 Days
          </button>
        </div>
      </div>
    </div>
  );
}

