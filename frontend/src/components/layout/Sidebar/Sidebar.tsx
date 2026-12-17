import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  DoorOpen,
  Cpu,
  BarChart3,
  AlertTriangle,
  Lightbulb,
  Clock,
  PiggyBank,
  FileText,
  ClipboardList,
  Settings,
  LogOut,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useOrg } from '@/context/OrgContext';
import './Sidebar.css';

interface SidebarProps {
  mobileOpen: boolean;
  onMobileToggle: () => void;
}

const NAV_ITEMS = [
  { path: '/', label: 'Overview', icon: LayoutDashboard },
  { path: '/rooms', label: 'Classrooms & Labs', icon: DoorOpen },
  { path: '/equipment', label: 'Equipment', icon: Cpu },
  { path: '/analytics', label: 'Energy Analytics', icon: BarChart3 },
  { path: '/alerts', label: 'Alerts', icon: AlertTriangle },
  { path: '/recommendations', label: 'Recommendations', icon: Lightbulb },
  { path: '/schedules', label: 'Schedules', icon: Clock },
  { path: '/savings', label: 'Savings Verification', icon: PiggyBank },
  { path: '/reports', label: 'Reports', icon: FileText },
  { path: '/audit', label: 'Audit Log', icon: ClipboardList },
  { path: '/settings', label: 'Settings', icon: Settings },
] as const;

export function Sidebar({ mobileOpen, onMobileToggle }: SidebarProps) {
  const { user, logout } = useAuth();
  const { userRole } = useOrg();
  const location = useLocation();

  const displayName =
    (user?.name || user?.fullName || user?.email?.split('@')[0] || 'User').trim() || 'User';
  const avatarInitial = displayName.charAt(0).toUpperCase() || 'U';
  const roleLabelMap: Record<string, string> = {
    ADMIN: 'Administrator',
    OPERATOR: 'Operator',
    ANALYST: 'Analyst',
    VIEWER: 'Viewer',
  };
  const roleLabel = userRole
    ? (roleLabelMap[userRole] ?? userRole)
    : user?.role
      ? (roleLabelMap[user.role.toUpperCase()] ?? 'Member')
      : 'Member';

  return (
    <aside className="sidebar">
      {/* Brand */}
      <div className="sidebar__brand">
        <div className="sidebar__logo">
          <Zap size={20} strokeWidth={2.5} />
        </div>
        <span className="sidebar__wordmark">WattWise</span>
      </div>

      {/* Navigation */}
      <nav className="sidebar__nav" aria-label="Main navigation">
        <ul className="sidebar__list">
          {NAV_ITEMS.map(({ path, label, icon: Icon }) => {
            const isActive =
              path === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(path);

            const handleClick = () => {
              if (mobileOpen) onMobileToggle();
            };

            return (
              <li key={path}>
                <NavLink
                  to={path}
                  className={`sidebar__link ${isActive ? 'sidebar__link--active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={handleClick}
                >
                  <Icon size={18} strokeWidth={1.8} />
                  <span className="sidebar__label">{label}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer */}
      <div className="sidebar__footer">
        {user && (
          <div className="sidebar__user" title={user.email || displayName}>
            <div className="sidebar__avatar">
              {avatarInitial}
            </div>
            <div className="sidebar__user-info">
              <span className="sidebar__user-name">{displayName}</span>
              <span className="sidebar__user-role">{roleLabel}</span>
            </div>
          </div>
        )}
        <button
          className="sidebar__action"
          onClick={logout}
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut size={18} strokeWidth={1.8} />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  );
}

