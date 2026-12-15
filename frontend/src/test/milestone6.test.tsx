import { render, screen, fireEvent, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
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
    const renderVerification = () => {
      return render(
        <BrowserRouter>
          <VerificationPage />
        </BrowserRouter>,
      );
    };

    beforeEach(() => {
      vi.clearAllMocks();
      HTMLAnchorElement.prototype.click = vi.fn();
    });

    it('renders page header, title, subtitle, and integration-ready indicator', () => {
      renderVerification();

      expect(
        screen.getByRole('heading', { name: /savings verification & m&v audit/i }),
      ).toBeInTheDocument();
      expect(screen.getByText(/csit-cy department/i)).toBeInTheDocument();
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
    const renderReports = () => {
      return render(
        <BrowserRouter>
          <ReportsPage />
        </BrowserRouter>,
      );
    };

    beforeEach(() => {
      vi.clearAllMocks();
      HTMLAnchorElement.prototype.click = vi.fn();
      window.print = vi.fn();
    });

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
        expect(csv).toContain(payload.title.toUpperCase());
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
      renderReports();

      const printBtn = screen.getByRole('button', { name: /print \/ save pdf/i });
      fireEvent.click(printBtn);

      expect(window.print).toHaveBeenCalledTimes(1);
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
