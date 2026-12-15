import { render, screen, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import { WorkflowProvider } from '@/context/WorkflowContext';
import { RecommendationsPage } from '@/pages/Recommendations';
import { SchedulesPage } from '@/pages/Schedules';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <BrowserRouter>
      <WorkflowProvider>{ui}</WorkflowProvider>
    </BrowserRouter>,
  );
}

describe('Milestone 4: Recommendations & Schedules', () => {
  describe('RecommendationsPage', () => {
    it('renders recommendations overview, status metrics, and recommendation cards', () => {
      renderWithProviders(<RecommendationsPage />);

      expect(
        screen.getByRole('heading', { name: /optimization recommendations/i }),
      ).toBeInTheDocument();

      // Check summary strip metric label
      expect(screen.getAllByText(/pending review/i).length).toBeGreaterThan(0);

      // Check card presence
      expect(
        screen.getAllByText('Review workstation automated sleep & off-hours setback schedule').length,
      ).toBeGreaterThan(0);
      expect(
        screen.getByText('Implement automated occupancy setback for split AC unit'),
      ).toBeInTheDocument();
    });

    it('filters recommendations by priority', () => {
      renderWithProviders(<RecommendationsPage />);

      const prioritySelect = screen.getByLabelText(/priority:/i);
      fireEvent.change(prioritySelect, { target: { value: 'high' } });

      // Computer Lab 1 (rec-01) is high priority
      expect(
        screen.getAllByText('Review workstation automated sleep & off-hours setback schedule').length,
      ).toBeGreaterThan(0);
      // rec-03 is low priority, should be filtered out
      expect(
        screen.queryByText('Optimize weekend idle sleep profile for CAD workstations'),
      ).not.toBeInTheDocument();
    });

    it('inspects recommendation evidence and allows approval with modal confirmation', () => {
      renderWithProviders(<RecommendationsPage />);

      // Select Computer Lab 1 recommendation card (first match)
      const labCard = screen.getAllByText('Review workstation automated sleep & off-hours setback schedule')[0]!;
      fireEvent.click(labCard);

      // Should show evidence details in detail panel
      expect(
        screen.getByText(/supporting evidence & anomaly telemetry/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/proposed facility action/i)).toBeInTheDocument();

      // Click Approve button in detail panel footer
      const approveBtn = screen.getByRole('button', { name: /^approve$/i });
      fireEvent.click(approveBtn);

      // Confirmation modal appears
      expect(
        screen.getByText(/confirm recommendation approval/i),
      ).toBeInTheDocument();

      // Confirm approval
      const confirmApproveBtn = screen.getByRole('button', {
        name: /^confirm approval$/i,
      });
      fireEvent.click(confirmApproveBtn);

      // Verify status badge changed to Approved
      expect(screen.getAllByText(/approved/i).length).toBeGreaterThan(0);
    });

    it('allows rejecting a recommendation with a documented reason', () => {
      renderWithProviders(<RecommendationsPage />);

      // Select Engineering Classroom card
      const classCard = screen.getByText('Implement automated occupancy setback for split AC unit');
      fireEvent.click(classCard);

      // Click Reject button
      const rejectBtn = screen.getByRole('button', { name: /^reject$/i });
      fireEvent.click(rejectBtn);

      // Reject modal should appear
      expect(screen.getByText(/confirm recommendation rejection/i)).toBeInTheDocument();
      const textarea = screen.getByPlaceholderText(/specialized evening lab/i);
      fireEvent.change(textarea, {
        target: { value: 'Evening tutoring sessions run late this semester.' },
      });

      const confirmRejectBtn = screen.getByRole('button', {
        name: /^confirm rejection$/i,
      });
      fireEvent.click(confirmRejectBtn);

      // Check rejection status
      expect(screen.getAllByText(/rejected/i).length).toBeGreaterThan(0);
    });
  });

  describe('SchedulesPage', () => {
    it('renders operating schedules table with active room configurations', () => {
      renderWithProviders(<SchedulesPage />);

      expect(
        screen.getByRole('heading', { name: /operating schedules/i }),
      ).toBeInTheDocument();
      expect(screen.getByText(/csit-cy department/i)).toBeInTheDocument();

      // Schedules table should contain equipment rows
      expect(screen.getByText('Student Workstations — Cluster A (22 Units)')).toBeInTheDocument();
      expect(screen.getByText('Specimen Cryo-Storage Compressor')).toBeInTheDocument();
    });

    it('highlights life-safety critical constraints for cryogenic equipment', () => {
      renderWithProviders(<SchedulesPage />);

      // Physics Lab cryo storage should have safety badges
      expect(screen.getByText(/critical storage/i)).toBeInTheDocument();
      expect(screen.getByText(/24\/7 continuous storage/i)).toBeInTheDocument();
    });

    it('filters schedules by category', () => {
      renderWithProviders(<SchedulesPage />);

      const categorySelect = screen.getByLabelText(/category:/i);
      fireEvent.change(categorySelect, { target: { value: 'computer' } });

      expect(screen.getByText('Student Workstations — Cluster A (22 Units)')).toBeInTheDocument();
      expect(screen.queryByText('Primary Inverter Split AC Unit')).not.toBeInTheDocument();
    });

    it('validates operating hours and updates a schedule', () => {
      renderWithProviders(<SchedulesPage />);

      // Find an edit button for non-safety equipment (first row is Computer Lab 1 workstations)
      const editButtons = screen.getAllByRole('button', { name: /edit schedule/i });
      fireEvent.click(editButtons[0]!);

      // Modal opens
      expect(screen.getByText(/edit operating schedule/i)).toBeInTheDocument();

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
      expect(
        screen.getByText(/confirm operating schedule adjustment/i),
      ).toBeInTheDocument();
      const confirmSaveBtn = screen.getByRole('button', {
        name: /confirm & save schedule/i,
      });
      fireEvent.click(confirmSaveBtn);

      // Verify updated time is displayed in table
      expect(screen.getByText(/07:30 — 18:30/i)).toBeInTheDocument();
    });
  });
});
