import type { ActivityEvent } from '@/types';
import { Activity, Bell, Lightbulb, CalendarCheck } from 'lucide-react';
import './RecentActivity.css';

interface RecentActivityProps {
  activities: ActivityEvent[];
}

export function RecentActivity({ activities }: RecentActivityProps) {
  const getEventIcon = (type: ActivityEvent['type']) => {
    switch (type) {
      case 'alert':
        return <Bell size={13} className="activity-icon--alert" />;
      case 'recommendation':
        return <Lightbulb size={13} className="activity-icon--rec" />;
      case 'schedule':
      default:
        return <CalendarCheck size={13} className="activity-icon--sched" />;
    }
  };

  return (
    <div className="recent-activity-card">
      <div className="recent-activity-card__header">
        <div className="recent-activity-card__title-wrap">
          <span className="recent-activity-card__icon">
            <Activity size={16} strokeWidth={2.2} />
          </span>
          <div>
            <h3 className="recent-activity-card__title">Recent System Activity</h3>
            <p className="recent-activity-card__subtitle">
              Automated triggers & schedule adjustments
            </p>
          </div>
        </div>
      </div>

      <div className="activity-timeline">
        {activities.map((act) => (
          <div key={act.id} className="activity-item">
            <div className="activity-item__icon-col">
              <span className="activity-item__icon-bubble">
                {getEventIcon(act.type)}
              </span>
              <span className="activity-item__line" />
            </div>

            <div className="activity-item__content">
              <div className="activity-item__meta">
                <span className="activity-item__title">{act.title}</span>
                <span className="activity-item__time tabular-nums">{act.timestamp}</span>
              </div>
              <p className="activity-item__desc">{act.description}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="recent-activity-card__footer">
        <span className="recent-activity-card__note">
          Events represent background telemetry processing and recommendation rules engine dispatch.
        </span>
      </div>
    </div>
  );
}

