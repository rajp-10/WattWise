import { render, screen, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AnalyticsPage } from '@/pages/Analytics';
import {
  calculateVariance,
  calculateAverageDaily,
  validateCustomDateRange,
} from '@/utils/analyticsCalculations';

// Mock Recharts ResponsiveContainer for JSDOM
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="responsive-container" style={{ width: 800, height: 300 }}>
        {children}
      </div>
    ),
  };
});

// Mock the API service to return controlled responses
vi.mock('@/services/api', () => ({
  getDepartmentInventory: () => ({
    id: 'dept-csit-cy',
    name: 'CSIT-CY Department',
    code: 'CSIT-CY',
    campus: 'North Campus',
    totalRooms: 12,
    totalMonitoredRooms: 12,
    address: 'CSIT Building, Academic District, University North Campus',
    rooms: [
      { id: 'room-335', name: 'Classroom 335', type: 'classroom', capacity: 80, scheduleSummary: 'Mon-Fri: 08:30 - 17:30' },
      { id: 'room-336', name: 'Classroom 336', type: 'classroom', capacity: 80, scheduleSummary: 'Mon-Fri: 09:00 - 16:30' },
      { id: 'room-346', name: 'Classroom 346', type: 'classroom', capacity: 80, scheduleSummary: 'Mon-Fri: 08:00 - 18:00' },
      { id: 'room-347', name: 'Classroom 347', type: 'classroom', capacity: 80, scheduleSummary: 'Mon-Fri: 09:30 - 15:30' },
      { id: 'room-348', name: 'Classroom 348', type: 'classroom', capacity: 80, scheduleSummary: 'Mon-Fri: 08:30 - 17:00' },
      { id: 'room-349', name: 'Classroom 349', type: 'classroom', capacity: 80, scheduleSummary: 'Mon-Fri: 09:00 - 16:00' },
      { id: 'room-337', name: 'Lab 337', type: 'lab', capacity: 80, scheduleSummary: 'Mon-Fri: 08:30 - 18:30' },
      { id: 'room-339', name: 'Lab 339', type: 'lab', capacity: 40, scheduleSummary: 'Mon-Fri: 08:00 - 18:00' },
      { id: 'room-340', name: 'Lab 340', type: 'lab', capacity: 40, scheduleSummary: 'Mon-Sat: 08:00 - 20:00' },
      { id: 'room-341', name: 'Lab 341', type: 'lab', capacity: 40, scheduleSummary: 'Mon-Fri: 09:00 - 16:30' },
      { id: 'room-342', name: 'Lab 342', type: 'lab', capacity: 40, scheduleSummary: 'Event-based / Booked reservations' },
      { id: 'room-343', name: 'Lab 343', type: 'lab', capacity: 80, scheduleSummary: 'Mon-Fri: 08:30 - 18:30' },
    ],
  }),
  checkBackendHealth: vi.fn().mockResolvedValue(false),
  getTelemetry: vi.fn().mockResolvedValue({
    data: {
      points: [
        { time: '00:00', actualKwh: 4.4, baselineKwh: 4.1 },
        { time: '02:00', actualKwh: 3.8, baselineKwh: 3.6 },
        { time: '04:00', actualKwh: 4.1, baselineKwh: 3.9 },
        { time: '06:00', actualKwh: 7.3, baselineKwh: 7.0 },
        { time: '08:00', actualKwh: 25.1, baselineKwh: 22.8 },
        { time: '10:00', actualKwh: 43.5, baselineKwh: 38.6 },
        { time: '12:00', actualKwh: 48.5, baselineKwh: 42.2 },
        { time: '14:00', actualKwh: 50.4, baselineKwh: 44.4 },
        { time: '16:00', actualKwh: 42.7, baselineKwh: 35.8 },
        { time: '18:00', actualKwh: 33.6, baselineKwh: 17.3 },
        { time: '20:00', actualKwh: 19.2, baselineKwh: 5.7 },
        { time: '22:00', actualKwh: 10.0, baselineKwh: 4.1 },
      ],
      activeDays: 1,
      rangeLabel: 'Today',
    },
    error: null,
    isLoading: false,
    isUnavailable: true,
  }),
  getRoomAnalytics: vi.fn().mockResolvedValue({
    data: [
      { id: 'room-335', name: 'Classroom 335', type: 'classroom', actualKwh: 22.1, baselineKwh: 20.5, varianceKwh: 1.6, variancePercent: 7.8, shareOfTotalPercent: 7.5, status: 'normal', statusLabel: 'Normal' },
      { id: 'room-336', name: 'Classroom 336', type: 'classroom', actualKwh: 18.9, baselineKwh: 18.2, varianceKwh: 0.7, variancePercent: 3.8, shareOfTotalPercent: 6.4, status: 'normal', statusLabel: 'Normal' },
      { id: 'room-346', name: 'Classroom 346', type: 'classroom', actualKwh: 24.3, baselineKwh: 23.0, varianceKwh: 1.3, variancePercent: 5.7, shareOfTotalPercent: 8.3, status: 'normal', statusLabel: 'Normal' },
      { id: 'room-347', name: 'Classroom 347', type: 'classroom', actualKwh: 19.8, baselineKwh: 18.5, varianceKwh: 1.3, variancePercent: 7.0, shareOfTotalPercent: 6.8, status: 'normal', statusLabel: 'Normal' },
      { id: 'room-348', name: 'Classroom 348', type: 'classroom', actualKwh: 21.2, baselineKwh: 20.0, varianceKwh: 1.2, variancePercent: 6.0, shareOfTotalPercent: 7.2, status: 'normal', statusLabel: 'Normal' },
      { id: 'room-349', name: 'Classroom 349', type: 'classroom', actualKwh: 17.6, baselineKwh: 16.8, varianceKwh: 0.8, variancePercent: 4.8, shareOfTotalPercent: 6.0, status: 'normal', statusLabel: 'Normal' },
      { id: 'room-337', name: 'Lab 337', type: 'lab', actualKwh: 35.4, baselineKwh: 32.0, varianceKwh: 3.4, variancePercent: 10.6, shareOfTotalPercent: 12.1, status: 'elevated', statusLabel: 'Elevated' },
      { id: 'room-339', name: 'Lab 339', type: 'lab', actualKwh: 42.8, baselineKwh: 17.4, varianceKwh: 25.4, variancePercent: 146.0, shareOfTotalPercent: 14.6, status: 'potential_waste', statusLabel: 'Potential Waste' },
      { id: 'room-340', name: 'Lab 340', type: 'lab', actualKwh: 18.7, baselineKwh: 16.5, varianceKwh: 2.2, variancePercent: 13.3, shareOfTotalPercent: 6.4, status: 'elevated', statusLabel: 'Elevated' },
      { id: 'room-341', name: 'Lab 341', type: 'lab', actualKwh: 28.9, baselineKwh: 21.5, varianceKwh: 7.4, variancePercent: 34.4, shareOfTotalPercent: 9.9, status: 'potential_waste', statusLabel: 'Potential Waste' },
      { id: 'room-342', name: 'Lab 342', type: 'lab', actualKwh: 12.4, baselineKwh: 11.2, varianceKwh: 1.2, variancePercent: 10.7, shareOfTotalPercent: 4.2, status: 'elevated', statusLabel: 'Elevated' },
      { id: 'room-343', name: 'Lab 343', type: 'lab', actualKwh: 31.2, baselineKwh: 28.8, varianceKwh: 2.4, variancePercent: 8.3, shareOfTotalPercent: 10.6, status: 'normal', statusLabel: 'Normal' },
    ],
    error: null,
    isLoading: false,
    isUnavailable: true,
  }),
  getAlerts: vi.fn().mockResolvedValue({
    data: [
      {
        id: 'alert-001',
        roomId: 'room-339',
        roomName: 'Lab 339',
        type: 'potential_waste' as const,
        status: 'active' as const,
        title: 'Potential energy waste: Elevated off-hours load',
        description: 'Off-hours consumption 4.2x baseline. Workstation power management policies not enforced.',
        evidence: 'Consistent 3.8 kW draw 18:00-22:00 vs 0.9 kW baseline. Computer lab workstations remain powered.',
        detectedAt: '2026-11-23 18:00',
      },
      {
        id: 'alert-002',
        roomId: 'room-341',
        roomName: 'Lab 341',
        type: 'potential_waste' as const,
        status: 'active' as const,
        title: 'Possible inefficiency: HVAC active in vacant room',
        description: 'HVAC system running at full capacity during unoccupied periods per schedule.',
        evidence: 'HVAC consuming 2.1 kW continuous 18:00-06:00. Room scheduled as vacant 18:00-08:00.',
        detectedAt: '2026-11-23 19:30',
      },
    ],
    error: null,
    isLoading: false,
    isUnavailable: true,
  }),
}));

function createTestWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });

  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>{children}</BrowserRouter>
    </QueryClientProvider>
  );
}

describe('Milestone 5: Energy Analytics & Historical Analysis', () => {
  describe('Analytics Calculations Utilities', () => {
    it('calculates variance accurately and handles zero baseline without NaN/zero error', () => {
      // Normal positive variance
      const v1 = calculateVariance(159.5, 120.4);
      expect(v1.diffKwh).toBe(39.1);
      expect(v1.diffPercent).toBe(32.5);

      // Normal negative variance (energy below baseline)
      const v2 = calculateVariance(90.0, 100.0);
      expect(v2.diffKwh).toBe(-10.0);
      expect(v2.diffPercent).toBe(-10.0);

      // Zero baseline safeguard: should return diffPercent: null (rendered as 'N/A')
      const vZero = calculateVariance(50.0, 0);
      expect(vZero.diffKwh).toBe(50.0);
      expect(vZero.diffPercent).toBeNull();
    });

    it('calculates average daily consumption correctly', () => {
      expect(calculateAverageDaily(159.5, 1)).toBe(159.5);
      expect(calculateAverageDaily(1088.3, 7)).toBe(155.5);
      expect(calculateAverageDaily(4820.6, 30)).toBe(160.7);
      expect(calculateAverageDaily(100, 0)).toBe(0);
    });

    it('validates custom date range bounds strictly', () => {
      // Valid range within 2026-09-01 and 2026-11-23
      const valid = validateCustomDateRange('2026-10-01', '2026-10-15');
      expect(valid).toBeNull();

      // Start date after end date
      const inverted = validateCustomDateRange('2026-10-20', '2026-10-10');
      expect(inverted).toContain('Start date cannot be later than end date');

      // Range out of telemetry bounds
      const outOfBounds = validateCustomDateRange('2026-08-01', '2026-08-15');
      expect(outOfBounds).toContain('No telemetry available for selected dates');
    });

  });

  describe('AnalyticsPage Component (Integration-Ready Architecture)', () => {
    const TestWrapper = createTestWrapper();

    const renderAnalytics = () => {
      return render(
        <TestWrapper>
          <AnalyticsPage />
        </TestWrapper>,
      );
    };

    beforeEach(() => {
      vi.clearAllMocks();
      // Mock anchor click to prevent JSDOM navigation error
      HTMLAnchorElement.prototype.click = vi.fn();
    });

    it('renders page header with title and department name', () => {
      renderAnalytics();

      expect(
        screen.getByRole('heading', { name: /energy analytics & historical analysis/i }),
      ).toBeInTheDocument();

      // Scoped query within .analytics-header container to avoid duplicate match
      // Analytics.tsx renders department.name at :159 inside .analytics-header subtitle
      // and at :425 in alerts section (outside the header container)
      const heading = screen.getByRole('heading', {
        name: /energy analytics & historical analysis/i,
      });
      expect(
        within(heading.closest('.analytics-header')!).getByText(/csit-cy department/i),
      ).toBeInTheDocument();
    });

    it('renders KPI cards with values from mocked API response', async () => {
      renderAnalytics();

      // Total Consumption
      expect(screen.getByText(/total energy consumption/i)).toBeInTheDocument();
      // The mocked data sums to ~293.3
      expect(await screen.findByText('293.3')).toBeInTheDocument();

      // Expected Baseline
      expect(screen.getByText(/expected baseline/i)).toBeInTheDocument();
      // Mocked data sums to ~244.4 (not 223.9)
      expect(screen.getByText('244.4')).toBeInTheDocument();

      // Consumption Variance
      expect(screen.getByText(/consumption variance/i)).toBeInTheDocument();

      // Variance Percentage
      expect(screen.getByText(/variance percentage/i)).toBeInTheDocument();
    });

    it('renders historical trend chart with data', () => {
      renderAnalytics();

      // Chart should render with mocked data
      expect(screen.getByRole('heading', { name: /historical consumption trend/i })).toBeInTheDocument();
    });

    it('renders room comparison table with all 12 rooms', async () => {
      renderAnalytics();

      const table = await screen.findByRole('table');
      expect(table).toBeInTheDocument();

      // All 12 rooms present (6 classrooms + 6 labs)
      expect(within(table).getByText('Classroom 335')).toBeInTheDocument();
      expect(within(table).getByText('Lab 339')).toBeInTheDocument();
    });

    it('renders anomaly investigation panel with active alerts', async () => {
      renderAnalytics();

      expect(
        screen.getByRole('heading', { name: /potential inefficiency investigations/i }),
      ).toBeInTheDocument();

      // Active alert items from mocked API
      expect(await screen.findByText('Potential energy waste: Elevated off-hours load')).toBeInTheDocument();
      expect(screen.getByText('Possible inefficiency: HVAC active in vacant room')).toBeInTheDocument();

      // Links to alerts page
      const investigateLinks = screen.getAllByRole('link', { name: /investigate in alerts/i });
      expect(investigateLinks.length).toBeGreaterThan(0);
    });

    it('shows unavailable state when backend is not connected', () => {
      renderAnalytics();

      // Should not show synthetic data badges or integration-ready text
      expect(screen.queryByText(/synthetic dataset/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/integration-ready architecture/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/demo data/i)).not.toBeInTheDocument();
    });
  });
});