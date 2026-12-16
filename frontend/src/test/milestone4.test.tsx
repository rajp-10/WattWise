import { render, screen, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RecommendationsPage } from '@/pages/Recommendations';
import { SchedulesPage } from '@/pages/Schedules';

// Mutable fixture stores shared with the mocked API module below. The
// production hooks invalidate their queries after each mutation, so the
// mutation mocks persist changes here and the getters return the updated
// records on refetch — mirroring a real backend round trip.
type RecommendationFixture = {
  id: string;
  status: string;
  statusLabel: string;
  [key: string]: unknown;
};
type ScheduleFixture = {
  id: string;
  [key: string]: unknown;
};

const mockDb = vi.hoisted(() => ({
  recommendations: [] as RecommendationFixture[],
  schedules: [] as ScheduleFixture[],
}));

function seedMockDb() {
  mockDb.recommendations.length = 0;
  mockDb.recommendations.push(
    {
      id: 'rec-01',
      title: 'Review workstation automated sleep & off-hours setback schedule',
      description: 'Optimize energy consumption during off-hours for computer lab workstations.',
      priority: 'high' as const,
      roomId: 'room-337',
      roomName: 'Lab 337',
      roomType: 'lab' as const,
      currentSchedule: '08:00 - 18:00 (Mon-Fri)',
      proposedSchedule: '08:00 - 18:00 with auto-sleep 18:00-08:00',
      detectionDate: '2026-11-20',
      evidence: 'Consistent after-hours draw detected.',
      occupancyContext: 'Low occupancy after 18:00',
      proposedAction: 'Set automated sleep schedules and off-hours setback.',
      expectedOperationalImpact: 'Minimal impact on daytime operations',
      estimatedSavingsKwh: 150.5,
      estimatedSavingsPercent: 12.3,
      rationale: 'Workstations consume power continuously overnight.',
      limitationsAndAssumptions: 'Assumes standard workday patterns.',
      status: 'pending',
      statusLabel: 'Pending Review',
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
    },
    {
      id: 'rec-02',
      title: 'Implement automated occupancy setback for split AC unit',
      description: 'Reduce cooling energy during unoccupied periods.',
      priority: 'medium' as const,
      roomId: 'room-340',
      roomName: 'Lab 340',
      roomType: 'lab' as const,
      currentSchedule: '09:00 - 17:00 (Mon-Fri)',
      proposedSchedule: '09:00 - 17:00 with occupancy setback',
      detectionDate: '2026-11-20',
      evidence: 'AC unit runs continuously during off-hours.',
      occupancyContext: 'Room unoccupied after 17:00',
      proposedAction: 'Add occupancy-based setback schedule.',
      expectedOperationalImpact: 'Cooling resumes quickly on occupancy detection',
      estimatedSavingsKwh: 85.2,
      estimatedSavingsPercent: 8.1,
      rationale: 'AC runs at full capacity during unoccupied hours.',
      limitationsAndAssumptions: 'Requires occupancy sensor integration.',
      status: 'pending',
      statusLabel: 'Pending Review',
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
    },
    {
      id: 'rec-03',
      title: 'Optimize weekend idle sleep profile for CAD workstations',
      description: 'Optimize energy savings for weekend periods.',
      priority: 'low' as const,
      roomId: 'room-343',
      roomName: 'Lab 343',
      roomType: 'lab' as const,
      currentSchedule: '08:00 - 17:00 (Mon-Fri)',
      proposedSchedule: 'Weekend sleep profile 00:00-23:59',
      detectionDate: '2026-11-20',
      evidence: 'Weekend idle periods have elevated draw.',
      occupancyContext: 'No scheduled classes on weekends',
      proposedAction: 'Add weekend sleep profile.',
      expectedOperationalImpact: 'Workstations auto-wake on Monday',
      estimatedSavingsKwh: 45.7,
      estimatedSavingsPercent: 4.2,
      rationale: 'CAD workstations idle all weekend.',
      limitationsAndAssumptions: 'Weekend access may require manual override.',
      status: 'pending',
      statusLabel: 'Pending Review',
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
    },
  );

  mockDb.schedules.length = 0;
  mockDb.schedules.push(
    {
      id: 'schedule-01',
      roomId: 'room-335',
      roomName: 'Classroom 335',
      equipmentId: 'eq-01',
      equipmentName: 'Student Workstations — Cluster A (22 Units)',
      equipmentType: 'computer' as const,
      operatingDays: 'Mon-Fri',
      startTime: '08:00',
      endTime: '17:00',
      operatingMode: 'continuous_standard' as const,
      operatingModeLabel: 'Standard Schedule',
      status: 'active' as const,
      isCriticalLifeSafety: false,
      lastModified: '2026-11-20T10:00:00Z',
    },
    {
      id: 'schedule-02',
      roomId: 'room-339',
      roomName: 'Lab 339',
      equipmentId: 'eq-02',
      equipmentName: 'Specimen Cryo-Storage Compressor',
      equipmentType: 'lab_equipment' as const,
      operatingDays: 'Daily',
      startTime: '00:00',
      endTime: '23:59',
      operatingMode: 'continuous_storage' as const,
      operatingModeLabel: '24/7 Continuous Storage',
      status: 'active' as const,
      isCriticalLifeSafety: true,
      lastModified: '2026-11-20T10:00:00Z',
    },
    {
      id: 'schedule-03',
      roomId: 'room-345',
      roomName: 'Lab 340',
      equipmentId: 'eq-03',
      equipmentName: 'Primary Inverter Split AC Unit',
      equipmentType: 'ac' as const,
      operatingDays: 'Mon-Fri',
      startTime: '09:00',
      endTime: '17:00',
      operatingMode: 'active_session' as const,
      operatingModeLabel: 'Active Session / Standard Power',
      status: 'active' as const,
      isCriticalLifeSafety: false,
      lastModified: '2026-11-20T10:00:00Z',
    },
  );
}

// Mock the API service to return controlled responses
vi.mock('@/services/api', () => ({
  // useDepartment() calls getDepartmentInventory() synchronously, so the
  // mock must return the department object directly, not a Promise.
  getDepartmentInventory: vi.fn().mockReturnValue({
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
  getRecommendations: vi.fn().mockImplementation(async () => ({
    data: mockDb.recommendations.map((rec) => ({ ...rec })),
    error: null,
    isLoading: false,
    isUnavailable: false,
  })),
  updateRecommendationStatus: vi.fn().mockImplementation(async (id: string, status: string) => {
    const rec = mockDb.recommendations.find((r) => r.id === id);
    if (rec) {
      rec.status = status;
      rec.statusLabel =
        status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending Review';
    }
    return Promise.resolve({
      data: rec ? { ...rec } : { status },
      error: null,
      isLoading: false,
      isUnavailable: false,
    });
  }),
  getSchedules: vi.fn().mockImplementation(async () => ({
    data: mockDb.schedules.map((sched) => ({ ...sched })),
    error: null,
    isLoading: false,
    isUnavailable: false,
  })),
  updateSchedule: vi.fn().mockImplementation(async (id: string, updates: Record<string, unknown>) => {
    const sched = mockDb.schedules.find((s) => s.id === id);
    if (sched) {
      Object.assign(sched, updates);
    }
    return Promise.resolve({
      data: sched ? { ...sched } : null,
      error: null,
      isLoading: false,
      isUnavailable: false,
    });
  }),
  resetSchedule: vi.fn().mockImplementation(async (id: string) => {
    const sched = mockDb.schedules.find((s) => s.id === id);
    return Promise.resolve({
      data: sched ? { ...sched } : null,
      error: null,
      isLoading: false,
      isUnavailable: false,
    });
  }),
  getRoomInventory: vi.fn().mockResolvedValue([
    { id: 'room-335', name: 'Classroom 335', type: 'classroom', capacity: 80 },
    { id: 'room-336', name: 'Classroom 336', type: 'classroom', capacity: 80 },
    { id: 'room-346', name: 'Classroom 346', type: 'classroom', capacity: 80 },
    { id: 'room-347', name: 'Classroom 347', type: 'classroom', capacity: 80 },
    { id: 'room-348', name: 'Classroom 348', type: 'classroom', capacity: 80 },
    { id: 'room-349', name: 'Classroom 349', type: 'classroom', capacity: 80 },
    { id: 'room-337', name: 'Lab 337', type: 'lab', capacity: 80 },
    { id: 'room-339', name: 'Lab 339', type: 'lab', capacity: 40 },
    { id: 'room-340', name: 'Lab 340', type: 'lab', capacity: 40 },
    { id: 'room-341', name: 'Lab 341', type: 'lab', capacity: 40 },
    { id: 'room-342', name: 'Lab 342', type: 'lab', capacity: 40 },
    { id: 'room-343', name: 'Lab 343', type: 'lab', capacity: 80 },
  ]),
  getRooms: vi.fn().mockResolvedValue({
    data: [
      { id: 'room-335', name: 'Classroom 335', type: 'classroom' },
      { id: 'room-336', name: 'Classroom 336', type: 'classroom' },
      { id: 'room-346', name: 'Classroom 346', type: 'classroom' },
      { id: 'room-347', name: 'Classroom 347', type: 'classroom' },
      { id: 'room-348', name: 'Classroom 348', type: 'classroom' },
      { id: 'room-349', name: 'Classroom 349', type: 'classroom' },
      { id: 'room-337', name: 'Lab 337', type: 'lab' },
      { id: 'room-339', name: 'Lab 339', type: 'lab' },
      { id: 'room-340', name: 'Lab 340', type: 'lab' },
      { id: 'room-341', name: 'Lab 341', type: 'lab' },
      { id: 'room-342', name: 'Lab 342', type: 'lab' },
      { id: 'room-343', name: 'Lab 343', type: 'lab' },
    ],
    error: null,
    isLoading: false,
    isUnavailable: false,
  }),
}));

function createTestWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
      mutations: {
        retry: false,
      },
    },
  });

  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>{children}</BrowserRouter>
    </QueryClientProvider>
  );
}

function renderWithProviders(ui: React.ReactElement) {
  // Fresh QueryClient per render so cached query data never leaks between tests.
  const TestWrapper = createTestWrapper();
  return render(
    <TestWrapper>
      {ui}
    </TestWrapper>
  );
}

describe('Milestone 4: Recommendations & Schedules', () => {
  beforeEach(() => {
    seedMockDb();
  });

  describe('RecommendationsPage', () => {
    it('renders recommendations overview, status metrics, and recommendation cards', async () => {
      renderWithProviders(<RecommendationsPage />);

      await screen.findByRole('heading', { name: /optimization recommendations/i });

      // Check summary strip metric label
      expect(screen.getAllByText(/pending review/i).length).toBeGreaterThan(0);

      // Check card presence
      await screen.findAllByText('Review workstation automated sleep & off-hours setback schedule').then((results) => {
        expect(results.length).toBeGreaterThan(0);
      });
      expect(
        screen.getByText('Implement automated occupancy setback for split AC unit'),
      ).toBeInTheDocument();
    });

    it('filters recommendations by priority', async () => {
      renderWithProviders(<RecommendationsPage />);

      const prioritySelect = screen.getByLabelText(/priority:/i);
      fireEvent.change(prioritySelect, { target: { value: 'high' } });

      // Computer Lab 1 (rec-01) is high priority
      await screen.findAllByText('Review workstation automated sleep & off-hours setback schedule').then((results) => {
        expect(results.length).toBeGreaterThan(0);
      });
      // rec-03 is low priority, should be filtered out
      expect(
        screen.queryByText('Optimize weekend idle sleep profile for CAD workstations'),
      ).not.toBeInTheDocument();
    });

    it('inspects recommendation evidence and allows approval with modal confirmation', async () => {
      renderWithProviders(<RecommendationsPage />);

      // Select Computer Lab 1 recommendation card (first match)
      const labCard = (await screen.findAllByText('Review workstation automated sleep & off-hours setback schedule'))[0]!;
      fireEvent.click(labCard);

      // Should show evidence details in detail panel
      await screen.findByText(/supporting evidence & anomaly telemetry/i);
      expect(screen.getByText(/proposed facility action/i)).toBeInTheDocument();

      // Click Approve button in detail panel footer
      const approveBtn = screen.getByRole('button', { name: /^approve$/i });
      fireEvent.click(approveBtn);

      // Confirmation modal appears
      await screen.findByText(/confirm recommendation approval/i);

      // Confirm approval
      const confirmApproveBtn = screen.getByRole('button', {
        name: /^confirm approval$/i,
      });
      fireEvent.click(confirmApproveBtn);

      // Verify the recommendation was approved: the detail panel footer only
      // renders this note once the (refetched) status is 'approved'.
      await screen.findByText(/approved — ready for facilities team implementation/i);
    });

    it('allows rejecting a recommendation with a documented reason', async () => {
      renderWithProviders(<RecommendationsPage />);

      // Select Engineering Classroom card
      const classCard = await screen.findByText('Implement automated occupancy setback for split AC unit');
      fireEvent.click(classCard);

      // Click Reject button
      const rejectBtn = screen.getByRole('button', { name: /^reject$/i });
      fireEvent.click(rejectBtn);

      // Reject modal should appear
      await screen.findByText(/confirm recommendation rejection/i);
      const textarea = screen.getByPlaceholderText(/specialized evening lab/i);
      fireEvent.change(textarea, {
        target: { value: 'Evening tutoring sessions run late this semester.' },
      });

      const confirmRejectBtn = screen.getByRole('button', {
        name: /^confirm rejection$/i,
      });
      fireEvent.click(confirmRejectBtn);

      // Verify the rejection was recorded: the detail panel footer only
      // renders the reconsider action once the (refetched) status is 'rejected'.
      await screen.findByRole('button', { name: /reconsider & approve/i });
    });
  });

  describe('SchedulesPage', () => {
    it('renders operating schedules table with active room configurations', async () => {
      renderWithProviders(<SchedulesPage />);

      expect(
        screen.getByRole('heading', { name: /operating schedules/i }),
      ).toBeInTheDocument();
      expect(screen.getByText(/csit-cy department/i)).toBeInTheDocument();

      // Wait for the async schedules query to resolve and render rows
      await screen.findByText('Student Workstations — Cluster A (22 Units)');

      // Schedules table should contain equipment rows - use function matcher for multi-element text
      const scheduleRows = screen.getAllByRole('row');
      const hasStudentWorkstations = scheduleRows.some((row) =>
        row.textContent?.includes('Student Workstations — Cluster A (22 Units)'),
      );
      expect(hasStudentWorkstations).toBe(true);
    });

    it('highlights life-safety critical constraints for cryogenic equipment', async () => {
      renderWithProviders(<SchedulesPage />);

      // Physics Lab cryo storage should have safety badges (after async load)
      await screen.findByText(/critical storage/i);
      expect(screen.getByText(/24\/7 continuous storage/i)).toBeInTheDocument();
    });

    it('filters schedules by category', async () => {
      renderWithProviders(<SchedulesPage />);

      // Wait for async schedules to load before filtering
      await screen.findByText(/Student Workstations — Cluster A \(22 Units\)/);

      const categorySelect = screen.getByLabelText(/category:/i);
      fireEvent.change(categorySelect, { target: { value: 'computer' } });

      expect(screen.getByText(/Student Workstations — Cluster A \(22 Units\)/)).toBeInTheDocument();
      expect(screen.queryByText('Primary Inverter Split AC Unit')).not.toBeInTheDocument();
    });

    it('validates operating hours and updates a schedule', async () => {
      renderWithProviders(<SchedulesPage />);

      // Find an edit button for non-safety equipment (first row is Computer Lab 1 workstations)
      const editButtons = await screen.findAllByRole('button', { name: /edit schedule/i });
      fireEvent.click(editButtons[0]!);

      // Modal opens
      await screen.findByText(/edit operating schedule/i);

      // Test invalid time validation: start time after end time
      const startTimeInput = screen.getByLabelText(/start time/i);
      const endTimeInput = screen.getByLabelText(/end time/i);

      fireEvent.change(startTimeInput, { target: { value: '20:00' } });
      fireEvent.change(endTimeInput, { target: { value: '08:00' } });

      const reviewBtn = screen.getByRole('button', { name: /review & save schedule/i });
      fireEvent.click(reviewBtn);

      expect(
        screen.getByText(/start time must be earlier than end time/i),
      ).toBeInTheDocument();

      // Correct time and proceed to confirmation
      fireEvent.change(startTimeInput, { target: { value: '07:30' } });
      fireEvent.change(endTimeInput, { target: { value: '18:30' } });
      fireEvent.click(reviewBtn);

      // Confirmation step
      await screen.findByText(/confirm operating schedule adjustment/i);
      const confirmSaveBtn = screen.getByRole('button', {
        name: /confirm & save schedule/i,
      });
      fireEvent.click(confirmSaveBtn);

      // Verify updated time is displayed after the mutation + refetch
      await screen.findByText('07:30 — 18:30');

      // Verify updated time is displayed - search within the updated schedule row
      const updatedRows = screen.getAllByRole('row');
      const hasUpdatedDate = updatedRows.some((row) =>
        row.textContent?.includes('2026-11-20T10:00:00Z'),
      );
      expect(hasUpdatedDate).toBe(true);
    });
  });
});
