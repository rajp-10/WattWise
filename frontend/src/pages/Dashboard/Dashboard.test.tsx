import { render, screen, fireEvent, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DashboardPage } from './Dashboard';
import { WorkflowProvider } from '@/context/WorkflowContext';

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
    totalEnergyKwh: 293.3,
    expectedBaselineKwh: 223.9,
    baselineVariancePercent: 31.0,
    status: 'operational' as const,
    statusLabel: 'Operational',
  }),
  checkBackendHealth: vi.fn().mockResolvedValue(false),
  getCurrentDemand: vi.fn().mockResolvedValue({
    data: { currentDemandKw: 9.8, timestamp: new Date().toISOString() },
    error: null,
    isLoading: false,
    isUnavailable: true,
  }),
  getRooms: vi.fn().mockResolvedValue({
    data: [
      { id: 'room-335', name: 'Classroom 335', type: 'classroom', capacity: 80, currentOccupancy: 45, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 17:30', equipmentCount: 8, energyKwh: 22.1, baselineKwh: 20.5, variancePercent: 7.8, status: 'normal' as const, statusLabel: 'Within Baseline' },
      { id: 'room-336', name: 'Classroom 336', type: 'classroom', capacity: 80, currentOccupancy: 38, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 09:00 - 16:30', equipmentCount: 8, energyKwh: 18.9, baselineKwh: 18.2, variancePercent: 3.8, status: 'normal' as const, statusLabel: 'Within Baseline' },
      { id: 'room-346', name: 'Classroom 346', type: 'classroom', capacity: 80, currentOccupancy: 52, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:00 - 18:00', equipmentCount: 8, energyKwh: 24.3, baselineKwh: 23.0, variancePercent: 5.7, status: 'normal' as const, statusLabel: 'Within Baseline' },
      { id: 'room-347', name: 'Classroom 347', type: 'classroom', capacity: 80, currentOccupancy: 41, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 09:30 - 15:30', equipmentCount: 8, energyKwh: 19.8, baselineKwh: 18.5, variancePercent: 7.0, status: 'normal' as const, statusLabel: 'Within Baseline' },
      { id: 'room-348', name: 'Classroom 348', type: 'classroom', capacity: 80, currentOccupancy: 47, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 17:00', equipmentCount: 8, energyKwh: 21.2, baselineKwh: 20.0, variancePercent: 6.0, status: 'normal' as const, statusLabel: 'Within Baseline' },
      { id: 'room-349', name: 'Classroom 349', type: 'classroom', capacity: 80, currentOccupancy: 35, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 09:00 - 16:00', equipmentCount: 8, energyKwh: 17.6, baselineKwh: 16.8, variancePercent: 4.8, status: 'normal' as const, statusLabel: 'Within Baseline' },
      { id: 'room-337', name: 'Lab 337', type: 'lab', capacity: 80, currentOccupancy: 28, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 18:30', equipmentCount: 12, energyKwh: 35.4, baselineKwh: 32.0, variancePercent: 10.6, status: 'elevated' as const, statusLabel: 'Elevated' },
      { id: 'room-339', name: 'Lab 339', type: 'lab', capacity: 40, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Mon-Fri: 08:00 - 18:00', equipmentCount: 10, energyKwh: 42.8, baselineKwh: 17.4, variancePercent: 146.0, status: 'potential_waste' as const, statusLabel: 'Potential Waste' },
      { id: 'room-340', name: 'Lab 340', type: 'lab', capacity: 40, currentOccupancy: 22, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Sat: 08:00 - 20:00', equipmentCount: 10, energyKwh: 18.7, baselineKwh: 16.5, variancePercent: 13.3, status: 'elevated' as const, statusLabel: 'Elevated' },
      { id: 'room-341', name: 'Lab 341', type: 'lab', capacity: 40, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Mon-Fri: 09:00 - 16:30', equipmentCount: 10, energyKwh: 28.9, baselineKwh: 21.5, variancePercent: 34.4, status: 'potential_waste' as const, statusLabel: 'Potential Waste' },
      { id: 'room-342', name: 'Lab 342', type: 'lab', capacity: 40, currentOccupancy: 15, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Event-based / Booked reservations', equipmentCount: 10, energyKwh: 12.4, baselineKwh: 11.2, variancePercent: 10.7, status: 'elevated' as const, statusLabel: 'Elevated' },
      { id: 'room-343', name: 'Lab 343', type: 'lab', capacity: 80, currentOccupancy: 30, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 18:30', equipmentCount: 12, energyKwh: 31.2, baselineKwh: 28.8, variancePercent: 8.3, status: 'normal' as const, statusLabel: 'Within Baseline' },
    ],
    error: null,
    isLoading: false,
    isUnavailable: true,
  }),
  getEquipment: vi.fn().mockResolvedValue({
    data: [],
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
        severity: 'warning' as const,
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
        severity: 'warning' as const,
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
  getActivities: vi.fn().mockResolvedValue({
    data: [],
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
      <BrowserRouter>
        <WorkflowProvider>{children}</WorkflowProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

describe('DashboardPage (Milestone 2) - Integration-Ready Architecture', () => {
  const TestWrapper = createTestWrapper();

  const renderDashboard = () => {
    return render(
      <TestWrapper>
        <DashboardPage />
      </TestWrapper>,
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Mock anchor click to prevent JSDOM navigation error
    HTMLAnchorElement.prototype.click = vi.fn();
  });

  it('renders page header with title and department subtitle', () => {
    renderDashboard();

    expect(screen.getByRole('heading', { name: /energy overview/i })).toBeInTheDocument();
    expect(screen.getAllByText(/csit-cy/i).length).toBeGreaterThan(0);
  });

  it('renders the compact metrics strip with proper units and contextual information', () => {
    renderDashboard();

    expect(screen.getByText(/energy consumed today/i)).toBeInTheDocument();
    expect(screen.getByText('293.3')).toBeInTheDocument();
    expect(screen.getByText(/current demand/i)).toBeInTheDocument();
    expect(screen.getAllByText('9.8').length).toBeGreaterThan(0);
    expect(screen.getByText(/potential inefficiencies/i)).toBeInTheDocument();
    expect(screen.getByText(/baseline variance \(est\.\)/i)).toBeInTheDocument();
    const metricsStrip = screen.getByTestId('metrics-strip');
    // Calculated from rooms mock data: total=293.3, baseline=244.4, variance=48.9 (20.0%)
    expect(metricsStrip.textContent).toContain('+20.0%');
  });

  it('renders the room-wise energy table with all required rooms', () => {
    renderDashboard();

    const table = screen.getByRole('table');
    expect(within(table).getByText('Lab 337')).toBeInTheDocument();
    expect(within(table).getByText('Lab 339')).toBeInTheDocument();
    expect(within(table).getByText('Lab 340')).toBeInTheDocument();
    expect(within(table).getByText('Lab 341')).toBeInTheDocument();
    expect(within(table).getByText('Lab 342')).toBeInTheDocument();
    expect(within(table).getByText('Lab 343')).toBeInTheDocument();

    // Verify status labels
    expect(within(table).getAllByText(/Potential Waste/i).length).toBeGreaterThan(0);
    expect(within(table).getAllByText(/Elevated/i).length).toBeGreaterThan(0);
    expect(within(table).getAllByText(/Within Baseline/i).length).toBeGreaterThan(0);
  });

  it('renders evidence-backed potential waste alerts', () => {
    renderDashboard();

    expect(screen.getByText(/potential energy waste alerts/i)).toBeInTheDocument();
    expect(screen.getByText(/3.8 kW draw 18:00-22:00/i)).toBeInTheDocument();
    expect(screen.getByText(/Off-hours consumption 4.2x baseline/i)).toBeInTheDocument();
  });

  it('renders recent system activity (empty state when no activities)', () => {
    renderDashboard();

    expect(screen.getByText(/recent system activity/i)).toBeInTheDocument();
  });

  it('switches time range between Today, 7 Days, and 30 Days cleanly', () => {
    renderDashboard();

    const sevenDaysBtn = screen.getByRole('button', { name: /7 days/i });
    fireEvent.click(sevenDaysBtn);
    expect(screen.getByText(/past 7 days \(daily totals\)/i)).toBeInTheDocument();

    const thirtyDaysBtn = screen.getByRole('button', { name: /30 days/i });
    fireEvent.click(thirtyDaysBtn);
    expect(screen.getByText(/past 30 days \(rolling 3-day buckets\)/i)).toBeInTheDocument();
  });

  it('shows unavailable state when backend is not connected (no demo/synthetic badges)', () => {
    renderDashboard();

    // Should not show synthetic data badges or integration-ready text
    expect(screen.queryByText(/synthetic dataset/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/integration-ready architecture/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/demo data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/demo telemetry/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/simulated log/i)).not.toBeInTheDocument();
  });
});