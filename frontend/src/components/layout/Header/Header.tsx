import { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, Bell, X, BellOff, AlertCircle, CheckCircle, Info, Clock } from 'lucide-react';
import { useWorkflow } from '@/context/WorkflowContext';
import { useOrg } from '@/context/OrgContext';
import { useAlerts, useActivities } from '@/hooks/useApi';
import type { Alert, ActivityEvent } from '@/types';
import './Header.css';

interface HeaderProps {
  onMenuClick: () => void;
  onSidebarToggle: () => void;
  sidebarHidden: boolean;
}

const PAGE_TITLES: Record<string, string> = {
  '/': 'Energy Overview',
  '/rooms': 'Classrooms & Labs',
  '/equipment': 'Equipment',
  '/analytics': 'Energy Analytics',
  '/alerts': 'Alerts',
  '/recommendations': 'Recommendations',
  '/schedules': 'Schedules',
  '/simulation': 'Schedule & Energy Simulation',
  '/savings': 'Savings Verification',
  '/reports': 'Reports',
  '/audit': 'Audit Log',
  '/settings': 'Settings',
};

function getPageTitle(pathname: string): string {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname]!;
  return 'WattWise';
}

function formatTimeAgo(timestamp: string): string {
  // Simple time formatting for demo
  return timestamp;
}

function NotificationPanel({ alerts, activities, onClose }: { alerts: Alert[]; activities: ActivityEvent[]; onClose: () => void }) {
  const activeAlerts = alerts.filter(a => a.status === 'active');
  const resolvedAlerts = alerts.filter(a => a.status === 'resolved');
  const allNotifications = [
    ...activeAlerts.map(a => ({
      id: a.id,
      type: 'alert' as const,
      severity: a.severity,
      title: a.title,
      description: a.description,
      time: a.detectedAt,
      roomName: a.roomName,
      status: a.status,
    })),
    ...resolvedAlerts.map(a => ({
      id: a.id,
      type: 'alert' as const,
      severity: a.severity,
      title: a.title,
      description: a.description,
      time: a.detectedAt,
      roomName: a.roomName,
      status: a.status,
    })),
    ...activities.map(a => ({
      id: a.id,
      type: 'activity' as const,
      severity: 'info' as const,
      title: a.title,
      description: a.description,
      time: a.timestamp,
      roomName: '',
      status: 'active' as const,
    })),
  ].sort((a, b) => b.time.localeCompare(a.time));

  const unreadCount = activeAlerts.length + activities.length;

  return (
    <div className="notification-panel" role="dialog" aria-label="Notifications">
      <div className="notification-panel__header">
        <h3 className="notification-panel__title">
          <Bell size={16} /> Notifications
        </h3>
        <div className="notification-panel__header-actions">
          {unreadCount > 0 && (
            <span className="notification-panel__badge">{unreadCount}</span>
          )}
          <button
            className="notification-panel__close"
            onClick={onClose}
            aria-label="Close notifications"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="notification-panel__tabs" role="tablist">
        <button
          role="tab"
          aria-selected={true}
          className="notification-panel__tab notification-panel__tab--active"
        >
          <AlertCircle size={14} /> Alerts ({activeAlerts.length})
        </button>
        <button
          role="tab"
          aria-selected={false}
          className="notification-panel__tab"
        >
          <Info size={14} /> Activity ({activities.length})
        </button>
        <button
          role="tab"
          aria-selected={false}
          className="notification-panel__tab"
        >
          <Clock size={14} /> All ({allNotifications.length})
        </button>
      </div>

      <div className="notification-panel__content">
        {allNotifications.length === 0 ? (
          <div className="notification-panel__empty">
            <BellOff size={32} />
            <p>No notifications</p>
            <span>All caught up!</span>
          </div>
        ) : (
          <ul className="notification-panel__list" role="list">
            {allNotifications.map((notification) => (
              <li
                key={notification.id}
                className={`notification-panel__item notification-panel__item--${notification.type} ${notification.status === 'active' ? 'notification-panel__item--unread' : ''}`}
              >
                <div className="notification-panel__item-icon">
                  {notification.type === 'alert' ? (
                    notification.severity === 'critical' ? (
                      <AlertCircle size={16} className="icon--critical" />
                    ) : notification.severity === 'warning' ? (
                      <AlertCircle size={16} className="icon--warning" />
                    ) : (
                      <Info size={16} className="icon--info" />
                    )
                  ) : (
                    <CheckCircle size={16} className="icon--activity" />
                  )}
                </div>
                <div className="notification-panel__item-content">
                  <div className="notification-panel__item-header">
                    <span className="notification-panel__item-title">{notification.title}</span>
                    <span className="notification-panel__item-time">{formatTimeAgo(notification.time)}</span>
                  </div>
                  <p className="notification-panel__item-description">{notification.description}</p>
                  {notification.roomName && (
                    <span className="notification-panel__item-room">{notification.roomName}</span>
                  )}
                </div>
                {notification.status === 'active' && notification.type === 'alert' && (
                  <span className="notification-panel__item-dot" aria-label="Unread" />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="notification-panel__footer">
        <button className="notification-panel__view-all" onClick={onClose}>
          View all in Alerts page →
        </button>
      </div>
    </div>
  );
}

export function Header({ onMenuClick, onSidebarToggle, sidebarHidden }: HeaderProps) {
  const location = useLocation();
  const title = getPageTitle(location.pathname);
  const { activities: workflowActivities } = useWorkflow();
  const {
    organizations,
    buildings,
    selectedOrgId,
    selectedBuildingId,
    userRole,
    setSelectedOrgId,
    setSelectedBuildingId,
  } = useOrg();
  const { data: alertsRes } = useAlerts({ status: 'active' });
  const { data: activitiesRes } = useActivities(20);

  const alerts = alertsRes?.data || [];
  const activities = activitiesRes?.data || [];

  // Fallback to workflow activities when backend unavailable
  const effectiveActivities = alertsRes?.isUnavailable ? workflowActivities : activities;

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Close notification panel when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        notificationsOpen &&
        notificationRef.current &&
        !notificationRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notificationsOpen]);

  const toggleNotifications = () => {
    setNotificationsOpen(prev => !prev);
  };

  const activeAlertCount = alerts.filter(a => a.status === 'active').length;
  const totalNotificationCount = activeAlertCount + effectiveActivities.length;

  return (
    <header className="header">
      <div className="header__left">
        {/* Desktop: Sidebar toggle button */}
        {!/mobile|Android/i.test(navigator.userAgent) && (
          <button
            className="header__sidebar-toggle"
            onClick={onSidebarToggle}
            aria-label={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
          >
            {sidebarHidden ? <Menu size={20} strokeWidth={1.8} /> : <X size={20} strokeWidth={2} />}
          </button>
        )}
        {/* Mobile: Menu button for navigation drawer */}
        {/mobile|Android/i.test(navigator.userAgent) && (
          <button
            className="header__menu-btn"
            onClick={onMenuClick}
            aria-label="Open navigation drawer"
          >
            <Menu size={20} strokeWidth={1.8} />
          </button>
        )}
        <div className="header__title-group">
          <h1 className="header__title">{title}</h1>
          <span className="header__context">
            {buildings.find((b) => b.buildingId === selectedBuildingId)?.buildingName ||
              organizations.find((o) => o.orgId === selectedOrgId)?.orgName ||
              'CSIT-CY Department'}
            {userRole ? ` • ${userRole}` : ''}
          </span>
        </div>
      </div>

      <div className="header__right">
        {organizations.length > 0 && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginRight: '0.5rem' }}>
            <select
              aria-label="Select organization"
              value={selectedOrgId ?? ''}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              style={{ fontSize: '0.8rem', padding: '0.25rem 0.45rem', borderRadius: 6 }}
            >
              {organizations.map((o) => (
                <option key={o.orgId} value={o.orgId}>
                  {o.orgName || o.orgId}
                </option>
              ))}
            </select>
            {buildings.length > 0 && (
              <select
                aria-label="Select building"
                value={selectedBuildingId ?? ''}
                onChange={(e) => setSelectedBuildingId(e.target.value)}
                style={{ fontSize: '0.8rem', padding: '0.25rem 0.45rem', borderRadius: 6 }}
              >
                {buildings.map((b) => (
                  <option key={b.buildingId} value={b.buildingId}>
                    {b.buildingName || b.buildingId}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        <div className="header__updated">
          <span className="header__updated-label">Updated</span>
          <span className="header__updated-time">
            {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>

        {/* Notifications Button with Panel */}
        <div className="header__notifications" ref={notificationRef}>
          <button
            ref={buttonRef}
            className="header__icon-btn header__icon-btn--notifications"
            onClick={toggleNotifications}
            aria-label="Notifications"
            aria-expanded={notificationsOpen}
            aria-haspopup="dialog"
          >
            <Bell size={18} strokeWidth={1.8} />
            {totalNotificationCount > 0 && (
              <span className="header__badge">{totalNotificationCount}</span>
            )}
          </button>

          {notificationsOpen && (
            <NotificationPanel
              alerts={alerts}
              activities={effectiveActivities}
              onClose={() => setNotificationsOpen(false)}
            />
          )}
        </div>
      </div>
    </header>
  );
}