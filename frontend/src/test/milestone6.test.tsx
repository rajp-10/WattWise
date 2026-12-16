import { render, screen, fireEvent, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { VerificationPage } from '@/pages/Verification';
import { ReportsPage } from '@/pages/Reports';
import {
  calculateMeasuredDifference,
  calculatePercentageReduction,
  evaluateVerificationStatus,
  calculateVerificationMetrics,
} from '@/utils/verificationCalculations';
import {
  getReportData,
  generateReportCsv,
} from '@/utils/reportGenerators';
import type { VerificationRecord } from '@/types';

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
  getVerificationRecords: vi.fn().mockResolvedValue({
    data: [
      {
        id: 'ver-01',
        recommendationId: 'rec-01',
        recommendationTitle: 'Review workstation automated sleep & off-hours setback schedule',
        roomId: 'room-337',
        roomName: 'Lab 337',
        implementationStatus: 'not_implemented' as const,
        baselinePeriod: { start: '2026-11-01', end: '2026-11-10', label: 'Nov 1-10' },
        baselineKwh: 50,
        postActionKwh: null,
        measuredDifferenceKwh: null,
        percentageReduction: null,
        status: 'not_started',
        statusLabel: 'Not Started',
        isAdjusted: false,
        dataQualityNotes: [],
        evidenceSummary: '',
      },
      {
        id: 'ver-02',
        recommendationId: 'rec-02',
        recommendationTitle: 'Implement automated occupancy setback for split AC unit',
        roomId: 'room-340',
        roomName: 'Lab 340',
        implementationStatus: 'unknown' as const,
        baselinePeriod: { start: '2026-11-01', end: '2026-11-10', label: 'Nov 1-10' },
        baselineKwh: 45,
        postActionKwh: null,
        measuredDifferenceKwh: null,
        percentageReduction: null,
        status: 'unknown',
        statusLabel: 'Awaiting Post-Action Telemetry',
        isAdjusted: false,
        dataQualityNotes: [],
        evidenceSummary: '',
      },
      {
        id: 'ver-03',
        recommendationId: 'rec-03',
        recommendationTitle: 'Optimize weekend idle sleep profile for CAD workstations',
        roomId: 'room-343',
        roomName: 'Lab 343',
        implementationStatus: 'fully_implemented' as const,
        baselinePeriod: { start: '2026-11-01', end: '2026-11-10', label: 'Nov 1-10' },
        baselineKwh: 40,
        postActionKwh: 35,
        measuredDifferenceKwh: -5,
        percentageReduction: 12.5,
        status: 'inconclusive',
        statusLabel: 'Inconclusive',
        isAdjusted: true,
        dataQualityNotes: ['Missing environmental context'],
        evidenceSummary: 'Weekend sleep profile partially effective.',
      },
    ],
    error: null,
    isLoading: false,
  }),
  getRooms: vi.fn().mockResolvedValue({
    data: [
      { id: 'room-335', name: 'Classroom 335', type: 'classroom', energyKwh: 22.1, baselineKwh: 20.5, status: 'within_baseline' },
      { id: 'room-336', name: 'Classroom 336', type: 'classroom', energyKwh: 18.9, baselineKwh: 18.2, status: 'within_baseline' },
      { id: 'room-346', name: 'Classroom 346', type: 'classroom', energyKwh: 24.3, baselineKwh: 23.0, status: 'within_baseline' },
      { id: 'room-347', name: 'Classroom 347', type: 'classroom', energyKwh: 19.8, baselineKwh: 18.5, status: 'within_baseline' },
      { id: 'room-348', name: 'Classroom 348', type: 'classroom', energyKwh: 21.2, baselineKwh: 20.0, status: 'within_baseline' },
      { id: 'room-349', name: 'Classroom 349', type: 'classroom', energyKwh: 17.6, baselineKwh: 16.8, status: 'within_baseline' },
      { id: 'room-337', name: 'Lab 337', type: 'lab', energyKwh: 35.4, baselineKwh: 32.0, status: 'elevated' },
      { id: 'room-339', name: 'Lab 339', type: 'lab', energyKwh: 42.8, baselineKwh: 17.4, status: 'potential_waste' },
      { id: 'room-340', name: 'Lab 340', type: 'lab', energyKwh: 18.7, baselineKwh: 16.5, status: 'elevated' },
      { id: 'room-341', name: 'Lab 341', type: 'lab', energyKwh: 28.9, baselineKwh: 21.5, status: 'potential_waste' },
      { id: 'room-342', name: 'Lab 342', type: 'lab', energyKwh: 12.4, baselineKwh: 11.2, status: 'elevated' },
      { id: 'room-343', name: 'Lab 343', type: 'lab', energyKwh: 31.2, baselineKwh: 28.8, status: 'within_baseline' },
    ],
    error: null,
    isLoading: false,
    isUnavailable: true,
  }),
  getReport: vi.fn().mockResolvedValue({
    data: {
      id: 'report-01',
      title: 'Test Report',
      category: 'savings_verification' as const,
      dateRange: 'today',
      rooms: [],
      totalEnergyKwh: 0,
      baselineKwh: 0,
      postActionKwh: 0,
      measuredDifferenceKwh: 0,
      percentageReduction: null,
      status: 'unavailable' as const,
      statusLabel: 'Unavailable',
      disclaimers: ['Dataset is synthetic simulated data.'],
    },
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

const TestWrapper = createTestWrapper();

function renderVerification() {
  return render(
    <TestWrapper>
      <VerificationPage />
    </TestWrapper>,
  );
}

function renderReports() {
  return render(
    <TestWrapper>
      <ReportsPage />
    </TestWrapper>,
  );
}

describe('Milestone 6: Savings Verification & Energy Reports', () => {
  describe('Measurement & Verification (M&V) Pure Calculations (Isolated Fixtures)', () => {
    it('calculates positive, zero, and negative measured differences accurately', () => {
      // Positive: baseline 100 kWh, post 80 kWh -> diff = +20 kWh
      expect(calculateMeasuredDifference(100.0, 80.0)).toBe(20.0);

      // Zero: baseline 100 kWh, post 100 kWh -> diff = 0.0 kWh
      expect(calculateMeasuredDifference(100.0, 100.0)).toBe(0.0);

      // Negative: baseline 100 kWh, post 120 kWh -> diff = -20 kWh (consumption increased)
      expect(calculateMeasuredDifference(100.0, 120.0)).toBe(-20.0);
    });

    it('safely handles missing, null, or undefined measurements', () => {
      expect(calculateMeasuredDifference(null, 80.0)).toBeNull();
      expect(calculateMeasuredDifference(100.0, null)).toBeNull();
      expect(calculateMeasuredDifference(undefined, undefined)).toBeNull();
    });

    it('calculates percentage reduction and safeguards zero or missing baseline', () => {
      // Normal positive reduction
      expect(calculatePercentageReduction(20.0, 100.0)).toBe(20.0);

      // Normal negative reduction
      expect(calculatePercentageReduction(-20.0, 100.0)).toBe(-20.0);

      // Zero baseline safeguard: must return null (rendered as 'N/A')
      expect(calculatePercentageReduction(20.0, 0)).toBeNull();
      expect(calculatePercentageReduction(20.0, -10)).toBeNull();
      expect(calculatePercentageReduction(null, 100.0)).toBeNull();
      expect(calculatePercentageReduction(20.0, null)).toBeNull();
    });

    it('enforces status rules: approved or simulated action without implementation returns not_started', () => {
      const result = evaluateVerificationStatus({
        baselineKwh: 48.6,
        postActionKwh: null,
        implementationStatus: 'not_implemented',
      });
      expect(result.status).toBe('not_started');
      expect(result.statusLabel).toContain('Not Started');
      expect(result.notes).toContain('does not constitute physical implementation');
    });

    it('enforces status rules: missing post-action telemetry returns awaiting_post_data', () => {
      const result = evaluateVerificationStatus({
        baselineKwh: 11.2,
        postActionKwh: null,
        implementationStatus: 'unknown',
      });
      expect(result.status).toBe('awaiting_post_data');
      expect(result.statusLabel).toContain('Awaiting Post-Action Telemetry');
    });

    it('enforces status rules: unadjusted comparison without environmental context returns inconclusive', () => {
      const result = evaluateVerificationStatus({
        baselineKwh: 50.0,
        postActionKwh: 40.0,
        implementationStatus: 'fully_implemented',
        hasSufficientData: true,
        hasEnvironmentalContext: false, // Missing context
      });
      expect(result.status).toBe('inconclusive');
      expect(result.statusLabel).toContain('Inconclusive');
      expect(result.notes).toContain('Unadjusted before-and-after comparison');
    });

    it('enforces status rules: verified positive, neutral, and negative outcomes when fully adjusted', () => {
      // Positive
      const pos = evaluateVerificationStatus({
        baselineKwh: 50.0,
        postActionKwh: 40.0,
        implementationStatus: 'fully_implemented',
        hasSufficientData: true,
        hasEnvironmentalContext: true,
      });
      expect(pos.status).toBe('verified_positive');

      // Neutral
      const neutral = evaluateVerificationStatus({
        baselineKwh: 50.0,
        postActionKwh: 50.05,
        implementationStatus: 'fully_implemented',
        hasSufficientData: true,
        hasEnvironmentalContext: true,
      });
      expect(neutral.status).toBe('no_savings');

      // Negative
      const neg = evaluateVerificationStatus({
        baselineKwh: 50.0,
        postActionKwh: 60.0,
        implementationStatus: 'fully_implemented',
        hasSufficientData: true,
        hasEnvironmentalContext: true,
      });
      expect(neg.status).toBe('negative_result');
    });

    it('calculates verification summary metrics returning N/A when no records are verified positive', () => {
      const records: VerificationRecord[] = [
        {
          id: 'test-01',
          recommendationId: 'rec-01',
          recommendationTitle: 'Test Rec',
          roomId: 'room-01',
          roomName: 'Lab',
          implementationStatus: 'not_implemented',
          baselinePeriod: { start: '2026-11-01', end: '2026-11-10', label: 'Period' },
          baselineKwh: 50,
          postActionKwh: null,
          measuredDifferenceKwh: null,
          percentageReduction: null,
          status: 'not_started',
          statusLabel: 'Not Started',
          isAdjusted: false,
          dataQualityNotes: [],
          evidenceSummary: '',
        },
      ];

      const metrics = calculateVerificationMetrics(records);
      expect(metrics.totalRecords).toBe(1);
      expect(metrics.completedRecords).toBe(0);
      expect(metrics.pendingRecords).toBe(1);
      expect(metrics.totalVerifiedSavingsKwh).toBeNull(); // N/A
      expect(metrics.totalVerifiedCostSavings).toBeNull(); // N/A
      expect(metrics.statusLabel).toBe('Awaiting real measurement data');
    });
  });

  describe('VerificationPage Component', () => {
    it('renders page header, title, subtitle, and integration-ready indicator', () => {
      renderVerification();

      expect(
        screen.getByRole('heading', { name: /savings verification & m&v audit/i }),
      ).toBeInTheDocument();
      // Scoped query within .verification-header to avoid duplicate match
      // Verification.tsx renders department.name at :109 inside .verification-header subtitle
      // The department name appears after the last "• " in the subtitle paragraph
      const departmentTexts = within(
        screen.getByRole('heading', { name: /savings verification & m&v audit/i })
          .closest('.verification-header')!,
      ).getAllByText(/CSIT-CY Department/i);
      expect(departmentTexts.length).toBeGreaterThan(0);
      expect(screen.getByText(/integration-ready m&v framework/i)).toBeInTheDocument();
    });

    it('renders the M&V Governance banner showing 5-phase separation', () => {
      renderVerification();

      expect(
        screen.getByText(/m&v governance & verification integrity standards/i),
      ).toBeInTheDocument();
      expect(screen.getByText('1. Proposed')).toBeInTheDocument();
      expect(screen.getByText('2. Approved')).toBeInTheDocument();
      expect(screen.getByText('3. Simulated')).toBeInTheDocument();
      expect(screen.getByText('4. Physically Implemented')).toBeInTheDocument();
      expect(screen.getByText('5. Verified')).toBeInTheDocument();
    });

    it('renders summary metric cards showing N/A for verified savings', () => {
      renderVerification();

      expect(screen.getAllByText(/verification records/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('3').length).toBeGreaterThanOrEqual(1);

      expect(screen.getAllByText(/verified positive/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(1);

      expect(screen.getAllByText(/total verified energy savings/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('N/A').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/awaiting real measurement data/i).length).toBeGreaterThanOrEqual(1);
    });

    it('renders the verification records table with all demonstration items and honest prototype states', () => {
      renderVerification();

      const table = screen.getByRole('table');
      expect(table).toBeInTheDocument();

      expect(within(table).getByText('ver-01')).toBeInTheDocument();
      expect(within(table).getByText('ver-02')).toBeInTheDocument();
      expect(within(table).getByText('ver-03')).toBeInTheDocument();

      // Check implementation status badges
      expect(within(table).getAllByText('NOT IMPLEMENTED').length).toBeGreaterThan(0);
      expect(within(table).getAllByText('UNKNOWN').length).toBeGreaterThan(0);

      // Check verification statuses
      expect(within(table).getByText(/not started/i)).toBeInTheDocument();
      expect(within(table).getByText(/awaiting post-action telemetry/i)).toBeInTheDocument();
      expect(within(table).getByText(/inconclusive/i)).toBeInTheDocument();
    });

    it('filters verification records by status and room', () => {
      renderVerification();

      const statusSelect = screen.getByLabelText(/verification status:/i);
      fireEvent.change(statusSelect, { target: { value: 'not_started' } });

      const table = screen.getByRole('table');
      expect(within(table).getByText('ver-01')).toBeInTheDocument();
      expect(within(table).queryByText('ver-02')).not.toBeInTheDocument();

      // Reset
      fireEvent.change(statusSelect, { target: { value: 'all' } });
      expect(within(table).getByText('ver-02')).toBeInTheDocument();
    });

    it('opens slide-over inspection modal when clicking Inspect and closes on button click', () => {
      renderVerification();

      const inspectBtns = screen.getAllByRole('button', { name: /inspect/i });
      fireEvent.click(inspectBtns[0]!);

      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText(/m&v verification audit record/i)).toBeInTheDocument();
      expect(screen.getByText(/separation of model estimate vs\. physical reality/i)).toBeInTheDocument();

      // Close modal
      const closeBtn = screen.getByRole('button', { name: /close audit view/i });
      fireEvent.click(closeBtn);

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('triggers CSV export of M&V records without error', () => {
      renderVerification();

      const mockCreateObjectURL = vi.fn().mockReturnValue('blob:test');
      const mockRevokeObjectURL = vi.fn();
      window.URL.createObjectURL = mockCreateObjectURL;
      window.URL.revokeObjectURL = mockRevokeObjectURL;

      const exportBtn = screen.getByRole('button', { name: /export m&v audit csv/i });
      fireEvent.click(exportBtn);

      expect(mockCreateObjectURL).toHaveBeenCalled();
      expect(mockRevokeObjectURL).toHaveBeenCalled();
    });
  });

  describe('ReportsPage Component & Report Generators', () => {
    it('generates compliant report payloads and CSV for all 5 categories', () => {
      const categories: ('consumption' | 'room_breakdown' | 'inefficiency' | 'recommendation_action' | 'savings_verification')[] = [
        'consumption',
        'room_breakdown',
        'inefficiency',
        'recommendation_action',
        'savings_verification',
      ];

      categories.forEach((cat) => {
        const payload = getReportData({
          category: cat,
          dateRange: 'today',
          roomType: 'all',
          roomId: 'all',
        });

        expect(payload.title).toBeTruthy();
        expect(payload.columns.length).toBeGreaterThan(0);
        expect(payload.disclaimers.length).toBeGreaterThan(0);

        const csv = generateReportCsv(payload);
        expect(csv).toContain('# WATTWISE ENERGY OPTIMIZATION & VERIFICATION PLATFORM');
        expect(csv).toContain('# DATA PROVENANCE: SYNTHETIC DATASET — INTEGRATION-READY ARCHITECTURE');
        // Generator emits original-case title; preserve the actual title text
        expect(csv).toContain(`# Title: ${payload.title}`);
      });
    });

    it('renders Reports page header, action buttons, category tabs, and preview document', () => {
      renderReports();

      expect(
        screen.getByRole('heading', { name: /energy reports & analytics generator/i }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /print \/ save pdf/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /export report csv/i })).toBeInTheDocument();

      // Check category tabs
      expect(screen.getByRole('tab', { name: /energy consumption/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /room-wise energy/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /inefficiencies & anomalies/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /recommendations & actions/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /savings verification/i })).toBeInTheDocument();

      // Check document preview
      expect(screen.getByText(/data provenance & architecture disclosure/i)).toBeInTheDocument();
      expect(screen.getByText(/detailed measurement & allocation ledger/i)).toBeInTheDocument();
    });

    it('switches between report categories updating the preview document content', () => {
      renderReports();

      // Click "Room-Wise Energy"
      const roomTab = screen.getByRole('tab', { name: /room-wise energy/i });
      fireEvent.click(roomTab);

      expect(
        screen.getByRole('heading', {
          name: /room-wise energy consumption & load share allocation report/i,
        }),
      ).toBeInTheDocument();

      // Click "Savings Verification (M&V)"
      const verTab = screen.getByRole('tab', { name: /savings verification/i });
      fireEvent.click(verTab);

      expect(
        screen.getByRole('heading', {
          name: /measurement and verification \(m&v\) savings audit report/i,
        }),
      ).toBeInTheDocument();
    });

    it('filters report data by room scope and room type', () => {
      renderReports();

      // Switch to room breakdown
      fireEvent.click(screen.getByRole('tab', { name: /room-wise energy/i }));

      // Select Classrooms
      const roomTypeSelect = screen.getByLabelText(/room type:/i);
      fireEvent.change(roomTypeSelect, { target: { value: 'classroom' } });

      const table = screen.getByRole('table');
      // Should find 6 classroom rows in the Room Type column
      const classroomCells = within(table).getAllByText('classroom');
      expect(classroomCells.length).toBe(6);
      expect(within(table).queryByText('lab')).not.toBeInTheDocument();

      // Select Labs
      fireEvent.change(roomTypeSelect, { target: { value: 'lab' } });
      const labCells = within(table).getAllByText('lab');
      expect(labCells.length).toBe(6);
      expect(within(table).queryByText('classroom')).not.toBeInTheDocument();
    });

    it('triggers window.print when Print / Save PDF button is clicked', () => {
      const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
      renderReports();

      const printBtn = screen.getByRole('button', { name: /print \/ save pdf/i });
      fireEvent.click(printBtn);

      expect(printSpy).toHaveBeenCalledTimes(1);
      printSpy.mockRestore();
    });

    it('triggers report CSV download without error', () => {
      renderReports();

      const mockCreateObjectURL = vi.fn().mockReturnValue('blob:test');
      const mockRevokeObjectURL = vi.fn();
      window.URL.createObjectURL = mockCreateObjectURL;
      window.URL.revokeObjectURL = mockRevokeObjectURL;

      const exportBtn = screen.getByRole('button', { name: /export report csv/i });
      fireEvent.click(exportBtn);

      expect(mockCreateObjectURL).toHaveBeenCalled();
      expect(mockRevokeObjectURL).toHaveBeenCalled();
    });
  });
});
