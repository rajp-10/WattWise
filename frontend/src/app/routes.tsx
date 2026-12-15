import {
  createBrowserRouter,
  Navigate,
  type RouteObject,
} from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { LoginPage } from '@/pages/Login';
import { DashboardPage } from '@/pages/Dashboard';
import { RoomsPage } from '@/pages/Rooms';
import { EquipmentPage } from '@/pages/Equipment';
import { AlertsPage } from '@/pages/Alerts';
import { RecommendationsPage } from '@/pages/Recommendations';
import { SchedulesPage } from '@/pages/Schedules';
import { AnalyticsPage } from '@/pages/Analytics';
import { VerificationPage } from '@/pages/Verification';
import { ReportsPage } from '@/pages/Reports';
import { PlaceholderPage } from '@/components/common/PlaceholderPage';
import { AuthGuard } from './AuthGuard';

const protectedRoutes: RouteObject[] = [
  {
    index: true,
    element: <DashboardPage />,
  },
  {
    path: 'rooms',
    element: <RoomsPage />,
  },
  {
    path: 'equipment',
    element: <EquipmentPage />,
  },
  {
    path: 'analytics',
    element: <AnalyticsPage />,
  },
  {
    path: 'alerts',
    element: <AlertsPage />,
  },
  {
    path: 'recommendations',
    element: <RecommendationsPage />,
  },
  {
    path: 'schedules',
    element: <SchedulesPage />,
  },
  {
    path: 'savings',
    element: <VerificationPage />,
  },
  {
    path: 'reports',
    element: <ReportsPage />,
  },
  {
    path: 'audit',
    element: (
      <PlaceholderPage
        title="Audit Log"
        description="Audit history coming in Milestone 5."
      />
    ),
  },
  {
    path: 'settings',
    element: (
      <PlaceholderPage
        title="Settings"
        description="Application settings coming in a future milestone."
      />
    ),
  },
];

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/',
    element: (
      <AuthGuard>
        <AppLayout />
      </AuthGuard>
    ),
    children: protectedRoutes,
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
]);

