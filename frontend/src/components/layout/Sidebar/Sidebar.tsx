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
  const location = useLocation();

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
          <div className="sidebar__user" title={user.email}>
            <div className="sidebar__avatar">
              {user.name.charAt(0).toUpperCase()}
            </div>
            <div className="sidebar__user-info">
              <span className="sidebar__user-name">{user.name}</span>
              <span className="sidebar__user-role">Administrator</span>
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

