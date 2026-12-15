import type { Alert } from '@/types';
import { AlertTriangle, Clock, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import './RecentAlerts.css';

interface RecentAlertsProps {
  alerts: Alert[];
}

export function RecentAlerts({ alerts }: RecentAlertsProps) {
  return (
    <div className="recent-alerts-card">
      <div className="recent-alerts-card__header">
        <div className="recent-alerts-card__title-wrap">
          <span className="recent-alerts-card__icon">
            <AlertTriangle size={16} strokeWidth={2.2} />
          </span>
          <div>
            <h3 className="recent-alerts-card__title">Potential Energy Waste Alerts</h3>
            <p className="recent-alerts-card__subtitle">
              Evidence-based anomalies requiring operational review
            </p>
          </div>
        </div>
        <Link to="/alerts" className="recent-alerts-card__link">
          View all alerts
          <ChevronRight size={14} />
        </Link>
      </div>

      <div className="recent-alerts-list">
        {alerts.map((alert) => {
          const isWarning = alert.severity === 'warning';
          return (
            <div key={alert.id} className="alert-item">
              <div className="alert-item__top">
                <div className="alert-item__room-group">
                  <span className="alert-item__room">{alert.roomName}</span>
                  <span
                    className={`status-badge ${isWarning ? 'status-badge--warning' : 'status-badge--info'}`}
                  >
                    {isWarning ? 'Potential waste' : 'Needs review'}
                  </span>
                </div>
                <div className="alert-item__timestamp">
                  <Clock size={12} />
                  <span>{alert.detectedAt}</span>
                </div>
              </div>

              <div className="alert-item__title">{alert.title}</div>
              <div className="alert-item__desc">{alert.description}</div>
              <div className="alert-item__evidence">
                <span className="alert-item__evidence-label">Evidence:</span> {alert.evidence}
              </div>

              <div className="alert-item__status-row">
                <span className="alert-item__state">
                  Status: <strong>{alert.status === 'active' ? 'Under investigation' : alert.status}</strong>
                </span>
                <span className="alert-item__classification">
                  Empirical anomaly (Unconfirmed)
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
