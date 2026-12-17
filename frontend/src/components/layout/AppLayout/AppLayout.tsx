import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { LiveOperationsBar } from '@/components/common/LiveOperationsBar';
import './AppLayout.css';

export function AppLayout() {
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleSidebar = () => setSidebarHidden((prev) => !prev);
  const toggleMobile = () => setMobileOpen((prev) => !prev);

  return (
    <div
      className={`app-layout ${sidebarHidden ? 'app-layout--sidebar-hidden' : ''}`}
    >
      {!sidebarHidden && (
        <Sidebar
          mobileOpen={mobileOpen}
          onMobileToggle={toggleMobile}
        />
      )}

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="app-layout__overlay"
          onClick={toggleMobile}
          aria-hidden="true"
        />
      )}

      <div className="app-layout__main">
        <Header
          onMenuClick={toggleMobile}
          onSidebarToggle={toggleSidebar}
          sidebarHidden={sidebarHidden}
        />
        <main className="app-layout__content">
          <LiveOperationsBar />
          <Outlet />
        </main>
      </div>
    </div>
  );
}

