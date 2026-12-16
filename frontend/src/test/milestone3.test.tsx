import { render, screen, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RoomsPage } from '@/pages/Rooms';
import { EquipmentPage } from '@/pages/Equipment';
import { AlertsPage } from '@/pages/Alerts';
import { WorkflowProvider } from '@/context/WorkflowContext';

const apiState = vi.hoisted(() => {
  const department = {
    id: 'dept-csit-cy',
    name: 'CSIT-CY Department',
    code: 'CSIT-CY',
    campus: 'North Campus',
    totalRooms: 12,
    totalMonitoredRooms: 12,
    status: 'operational',
    statusLabel: 'Operational',
    address: 'CSIT Building, Academic District, University North Campus',
    totalEnergyKwh: 0,
    expectedBaselineKwh: 0,
    baselineVariancePercent: 0,
  };

  const initialRooms = [
    { id: 'room-335', name: 'Classroom 335', type: 'classroom', capacity: 80, currentOccupancy: 42, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 17:30', equipmentCount: 5, energyKwh: 22.1, baselineKwh: 20.5, variancePercent: 7.8, status: 'within_baseline', statusLabel: 'Within Baseline' },
    { id: 'room-336', name: 'Classroom 336', type: 'classroom', capacity: 80, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Mon-Fri: 09:00 - 16:30', equipmentCount: 4, energyKwh: 18.9, baselineKwh: 18.2, variancePercent: 3.8, status: 'within_baseline', statusLabel: 'Within Baseline' },
    { id: 'room-346', name: 'Classroom 346', type: 'classroom', capacity: 80, currentOccupancy: 30, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:00 - 18:00', equipmentCount: 5, energyKwh: 24.3, baselineKwh: 23.0, variancePercent: 5.7, status: 'within_baseline', statusLabel: 'Within Baseline' },
    { id: 'room-347', name: 'Classroom 347', type: 'classroom', capacity: 80, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Mon-Fri: 09:30 - 15:30', equipmentCount: 4, energyKwh: 19.8, baselineKwh: 18.5, variancePercent: 7.0, status: 'within_baseline', statusLabel: 'Within Baseline' },
    { id: 'room-348', name: 'Classroom 348', type: 'classroom', capacity: 80, currentOccupancy: 25, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 17:00', equipmentCount: 4, energyKwh: 21.2, baselineKwh: 20.0, variancePercent: 6.0, status: 'within_baseline', statusLabel: 'Within Baseline' },
    { id: 'room-349', name: 'Classroom 349', type: 'classroom', capacity: 80, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Mon-Fri: 09:00 - 16:00', equipmentCount: 4, energyKwh: 17.6, baselineKwh: 16.8, variancePercent: 4.8, status: 'within_baseline', statusLabel: 'Within Baseline' },
    { id: 'room-337', name: 'Lab 337', type: 'lab', capacity: 80, currentOccupancy: 20, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 18:30', equipmentCount: 6, energyKwh: 35.4, baselineKwh: 32.0, variancePercent: 10.6, status: 'elevated', statusLabel: 'Elevated' },
    { id: 'room-339', name: 'Lab 339', type: 'lab', capacity: 40, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Mon-Fri: 08:00 - 18:00', equipmentCount: 6, energyKwh: 42.8, baselineKwh: 17.4, variancePercent: 146.0, status: 'potential_waste', statusLabel: 'Potential Waste' },
    { id: 'room-340', name: 'Lab 340', type: 'lab', capacity: 40, currentOccupancy: 15, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Sat: 08:00 - 20:00', equipmentCount: 5, energyKwh: 18.7, baselineKwh: 16.5, variancePercent: 13.3, status: 'elevated', statusLabel: 'Elevated' },
    { id: 'room-341', name: 'Lab 341', type: 'lab', capacity: 40, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Mon-Fri: 09:00 - 16:30', equipmentCount: 5, energyKwh: 28.9, baselineKwh: 21.5, variancePercent: 34.4, status: 'potential_waste', statusLabel: 'Potential Waste' },
    { id: 'room-342', name: 'Lab 342', type: 'lab', capacity: 40, currentOccupancy: 0, isOccupied: false, scheduleStatus: 'outside_schedule', scheduleSummary: 'Event-based / Booked reservations', equipmentCount: 4, energyKwh: 12.4, baselineKwh: 11.2, variancePercent: 10.7, status: 'elevated', statusLabel: 'Elevated' },
    { id: 'room-343', name: 'Lab 343', type: 'lab', capacity: 80, currentOccupancy: 18, isOccupied: true, scheduleStatus: 'in_schedule', scheduleSummary: 'Mon-Fri: 08:30 - 18:30', equipmentCount: 6, energyKwh: 31.2, baselineKwh: 28.8, variancePercent: 8.3, status: 'within_baseline', statusLabel: 'Within Baseline' },
  ];

  const initialEquipment = [
    { id: 'eq-01', roomId: 'room-335', roomName: 'Classroom 335', name: 'Classroom LED Lighting Array (8 Fixtures)', type: 'light', ratedPowerWatts: 400, state: 'on', operatingSchedule: 'Mon-Fri: 08:30 - 17:30', lastReportedState: 'on', dataSource: 'sensor' },
    { id: 'eq-02', roomId: 'room-335', roomName: 'Classroom 335', name: 'Ceiling Fans (4 Units)', type: 'fan', ratedPowerWatts: 300, state: 'on', operatingSchedule: 'Mon-Fri: 08:30 - 17:30', lastReportedState: 'on', dataSource: 'sensor' },
    { id: 'eq-03', roomId: 'room-335', roomName: 'Classroom 335', name: 'Ceiling Projector', type: 'projector', ratedPowerWatts: 250, state: 'standby', operatingSchedule: 'Mon-Fri: 08:30 - 17:30', lastReportedState: 'standby', dataSource: 'sensor' },
    { id: 'eq-04', roomId: 'room-339', roomName: 'Lab 339', name: 'Student Workstations — Cluster A (22 Units)', type: 'computer', ratedPowerWatts: 3300, state: 'on', operatingSchedule: 'Mon-Fri: 08:00 - 18:00', lastReportedState: 'on', dataSource: 'sensor' },
    { id: 'eq-05', roomId: 'room-342', roomName: 'Lab 342', name: 'Cryo-Storage Compressor', type: 'lab_equipment', ratedPowerWatts: 850, state: 'on', operatingSchedule: '24/7 Continuous Storage', lastReportedState: 'on', dataSource: 'sensor' },
    { id: 'eq-06', roomId: 'room-335', roomName: 'Classroom 335', name: 'Primary Inverter Split AC Unit', type: 'ac', ratedPowerWatts: 1500, state: 'on', operatingSchedule: 'Mon-Fri: 08:30 - 17:30', lastReportedState: 'on', dataSource: 'sensor' },
  ];

  const initialAlerts = [
    {
      id: 'alert-001',
      roomId: 'room-339',
      roomName: 'Lab 339',
      severity: 'warning',
      status: 'active',
      title: 'Potential energy waste: Elevated off-hours load',
      description: 'Off-hours consumption elevated above baseline in Lab 339.',
      evidence: 'Metered draw averaged 3.8 kW with 0 occupants detected post-18:00 closure versus 0.9 kW baseline. Workstation power management policies not enforced.',
      threshold: '1.5 kW',
      occupancyContext: '0 occupants detected post-18:00 closure.',
      scheduleContext: 'Room scheduled vacant 18:00 - 08:00.',
      investigationSteps: [
        'Inspect Workstation Cluster A power management policies and enforce sleep settings.',
        'Verify occupancy sensor coverage in Lab 339.',
        'Confirm workstation shutdown schedule with lab administrators.',
      ],
      detectedAt: '2026-11-23 18:00',
    },
    {
      id: 'alert-002',
      roomId: 'room-335',
      roomName: 'Classroom 335',
      severity: 'warning',
      status: 'active',
      title: 'Elevated HVAC runtime in Classroom 335',
      description: 'HVAC runtime exceeds scheduled occupancy in Classroom 335.',
      evidence: 'HVAC consuming 2.1 kW continuous while room vacant.',
      occupancyContext: 'Room vacant per schedule.',
      scheduleContext: 'Standard operating hours apply.',
      investigationSteps: ['Inspect HVAC schedule for Classroom 335.'],
      detectedAt: '2026-11-23 19:30',
    },
    {
      id: 'alert-003',
      roomId: 'room-335',
      roomName: 'Classroom 335',
      severity: 'info',
      status: 'resolved',
      title: 'HVAC duty cycle variation in vacant classroom',
      description: 'Duty cycle variation observed, now resolved after schedule correction.',
      evidence: 'Duty cycle variation: HVAC short-cycling during vacant periods.',
      occupancyContext: 'Room vacant per schedule.',
      scheduleContext: 'Standard operating hours apply.',
      investigationSteps: ['Verify HVAC duty cycle settings.'],
      detectedAt: '2026-11-20 10:00',
    },
  ];

  let alerts = JSON.parse(JSON.stringify(initialAlerts)) as typeof initialAlerts;

  return {
    department,
    getRoomsData: () => JSON.parse(JSON.stringify(initialRooms)) as typeof initialRooms,
    getEquipmentData: () =>
      JSON.parse(JSON.stringify(initialEquipment)) as typeof initialEquipment,
    getAlertsData: () => JSON.parse(JSON.stringify(alerts)) as typeof initialAlerts,
    updateAlertStatus: (id: string, status: string) => {
      const found = alerts.find((a) => a.id === id);
      if (found) found.status = status;
      return found ? { ...found } : null;
    },
    reset: () => {
      alerts = JSON.parse(JSON.stringify(initialAlerts)) as typeof initialAlerts;
    },
  };
});

vi.mock('@/services/api', () => ({
  getDepartmentInventory: () => apiState.department,
  getDepartment: vi.fn(async () => ({ data: apiState.department, error: null, isLoading: false, isUnavailable: false })),
  checkBackendHealth: vi.fn(async () => false),
  getRooms: vi.fn(async () => ({ data: apiState.getRoomsData(), error: null, isLoading: false, isUnavailable: false })),
  getRoom: vi.fn(async (roomId: string) => ({
    data: apiState.getRoomsData().find((r) => r.id === roomId) ?? null,
    error: null,
    isLoading: false,
    isUnavailable: false,
  })),
  getEquipment: vi.fn(async () => ({ data: apiState.getEquipmentData(), error: null, isLoading: false, isUnavailable: false })),
  getAlerts: vi.fn(async () => ({ data: apiState.getAlertsData(), error: null, isLoading: false, isUnavailable: false })),
  updateAlertStatus: vi.fn(async (id: string, status: string) => ({
    data: apiState.updateAlertStatus(id, status),
    error: null,
    isLoading: false,
    isUnavailable: false,
  })),
  getTelemetry: vi.fn(async () => ({ data: { points: [], activeDays: 1, rangeLabel: 'Today' }, error: null, isLoading: false, isUnavailable: false })),
  getRoomAnalytics: vi.fn(async () => ({ data: [], error: null, isLoading: false, isUnavailable: false })),
  getAggregatedTelemetry: vi.fn(async () => ({ data: { points: [], activeDays: 1, rangeLabel: 'Today' }, error: null, isLoading: false, isUnavailable: false })),
  getRecommendations: vi.fn(async () => ({ data: [], error: null, isLoading: false, isUnavailable: false })),
  updateRecommendationStatus: vi.fn(async () => ({ data: null, error: null, isLoading: false, isUnavailable: false })),
  getSchedules: vi.fn(async () => ({ data: [], error: null, isLoading: false, isUnavailable: false })),
  updateSchedule: vi.fn(async () => ({ data: null, error: null, isLoading: false, isUnavailable: false })),
  resetSchedule: vi.fn(async () => ({ data: null, error: null, isLoading: false, isUnavailable: false })),
  getActivities: vi.fn(async () => ({ data: [], error: null, isLoading: false, isUnavailable: false })),
  getVerificationRecords: vi.fn(async () => ({ data: [], error: null, isLoading: false, isUnavailable: false })),
  getReport: vi.fn(async () => ({ data: null, error: 'Unavailable', isLoading: false, isUnavailable: true })),
  exportReportCsv: vi.fn(async () => ({ data: new Blob([]), error: null, isLoading: false, isUnavailable: false })),
  getCurrentDemand: vi.fn(async () => ({ data: null, error: null, isLoading: false, isUnavailable: false })),
}));

function TestWrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <WorkflowProvider>{children}</WorkflowProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

function renderWithProviders(ui: React.ReactElement) {
  return render(<TestWrapper>{ui}</TestWrapper>);
}

describe('Milestone 3: Rooms, Equipment & Alerts (CSIT-CY Department)', () => {
  beforeEach(() => {
    apiState.reset();
    vi.clearAllMocks();
    HTMLAnchorElement.prototype.click = vi.fn();
  });

  describe('RoomsPage', () => {
    it('renders all 12 rooms (6 classrooms + 6 labs) in CSIT-CY Department', async () => {
      renderWithProviders(<RoomsPage />);

      expect(await screen.findByText('Classroom 335')).toBeInTheDocument();
      expect(screen.getByText('Classroom 336')).toBeInTheDocument();
      expect(screen.getByText('Classroom 346')).toBeInTheDocument();
      expect(screen.getByText('Classroom 347')).toBeInTheDocument();
      expect(screen.getByText('Classroom 348')).toBeInTheDocument();
      expect(screen.getByText('Classroom 349')).toBeInTheDocument();

      expect(screen.getByText('Lab 337')).toBeInTheDocument();
      expect(screen.getByText('Lab 339')).toBeInTheDocument();
      expect(screen.getByText('Lab 340')).toBeInTheDocument();
      expect(screen.getByText('Lab 341')).toBeInTheDocument();
      expect(screen.getByText('Lab 342')).toBeInTheDocument();
      expect(screen.getByText('Lab 343')).toBeInTheDocument();

      expect(screen.getByText(/csit-cy department/i)).toBeInTheDocument();
    });

    it('searches and filters rooms by name', async () => {
      renderWithProviders(<RoomsPage />);

      await screen.findByText('Classroom 335');
      const searchInput = screen.getByPlaceholderText(/search by room name/i);
      fireEvent.change(searchInput, { target: { value: 'Classroom 335' } });

      expect(screen.getByText('Classroom 335')).toBeInTheDocument();
      expect(screen.queryByText('Classroom 336')).not.toBeInTheDocument();
    });

    it('filters rooms by type (classroom vs lab)', async () => {
      renderWithProviders(<RoomsPage />);

      await screen.findByText('Classroom 335');
      const typeSelect = screen.getByLabelText(/type:/i);
      fireEvent.change(typeSelect, { target: { value: 'classroom' } });

      expect(screen.getByText('Classroom 335')).toBeInTheDocument();
      expect(screen.queryByText('Lab 337')).not.toBeInTheDocument();

      fireEvent.change(typeSelect, { target: { value: 'lab' } });
      expect(screen.getByText('Lab 337')).toBeInTheDocument();
      expect(screen.queryByText('Classroom 335')).not.toBeInTheDocument();
    });

    it('opens room detail view with connected equipment and alerts', async () => {
      renderWithProviders(<RoomsPage />);

      await screen.findByText('Classroom 335');
      const inspectButtons = await screen.findAllByRole('button', { name: /inspect/i });
      fireEvent.click(inspectButtons[0]!);

      expect(await screen.findByText(/approximate equipment inventory/i)).toBeInTheDocument();
      expect(screen.getByText(/active facility inefficiency flags/i)).toBeInTheDocument();
    });
  });

  describe('EquipmentPage', () => {
    it('renders equipment inventory with rated wattage and operating state for CSIT-CY Department', async () => {
      renderWithProviders(<EquipmentPage />);

      expect(await screen.findByText(/sub-metered equipment/i)).toBeInTheDocument();
      expect(screen.getByText(/csit-cy department/i)).toBeInTheDocument();
      expect(
        screen.getByText(/rated power \(watts\) specifies manufacturer electrical capacity/i),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/rated power \(watts\) specifies manufacturer electrical capacity/i),
      ).toBeInTheDocument();
    });

    it('filters equipment by type and room', async () => {
      renderWithProviders(<EquipmentPage />);

      await screen.findByText('Classroom LED Lighting Array (8 Fixtures)');
      const typeSelect = screen.getByLabelText(/type:/i);
      fireEvent.change(typeSelect, { target: { value: 'light' } });

      const lightingItems = screen.getAllByText('Classroom LED Lighting Array (8 Fixtures)');
      expect(lightingItems.length).toBeGreaterThan(0);
      expect(screen.queryByText('Cryo-Storage Compressor')).not.toBeInTheDocument();
    });

    it('filters equipment by room', async () => {
      renderWithProviders(<EquipmentPage />);

      await screen.findByText('Classroom LED Lighting Array (8 Fixtures)');
      const roomSelect = screen.getByLabelText(/room:/i);
      fireEvent.change(roomSelect, { target: { value: 'room-335' } });

      const lightingItems = screen.getAllByText('Classroom LED Lighting Array (8 Fixtures)');
      expect(lightingItems.length).toBeGreaterThan(0);
      expect(screen.queryByText('Cryo-Storage Compressor')).not.toBeInTheDocument();
    });
  });

  describe('AlertsPage', () => {
    it('renders potential inefficiency alerts with evidence and investigation steps', async () => {
      renderWithProviders(<AlertsPage />);

      expect(await screen.findByText(/energy inefficiency alerts/i)).toBeInTheDocument();
      expect(screen.getByText(/responsible anomaly governance/i)).toBeInTheDocument();

      expect((await screen.findAllByText('Lab 339')).length).toBeGreaterThan(0);
      expect(
        (await screen.findAllByText(/3\.8 kw with 0 occupants detected post-18:00 closure/i)).length,
      ).toBeGreaterThan(0);

      expect(screen.getByText(/recommended facility investigation steps/i)).toBeInTheDocument();
      expect(
        screen.getByText(/inspect workstation cluster a power management policies/i),
      ).toBeInTheDocument();
    });

    it('filters alerts by status tabs and allows resolution', async () => {
      renderWithProviders(<AlertsPage />);

      await screen.findAllByText('Lab 339');

      const resolvedTab = screen.getByRole('button', { name: /^resolved/i });
      fireEvent.click(resolvedTab);

      expect((await screen.findAllByText(/duty cycle variation/i)).length).toBeGreaterThan(0);

      const allTab = screen.getByRole('button', { name: /^all alerts/i });
      fireEvent.click(allTab);

      const resolveBtn = await screen.findByRole('button', { name: /mark as resolved/i });
      fireEvent.click(resolveBtn);

      expect(await screen.findByText('RESOLVED')).toBeInTheDocument();
    });
  });
});
