import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LiveOperationsBar } from '@/components/common/LiveOperationsBar';
import * as orgContext from '@/context/OrgContext';
import * as clientApi from '@/services/api/client';
import { getRooms } from '@/services/api';

describe('Phase 10 & 12 LiveOperationsBar Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function renderWithClient() {
    const qc = new QueryClient();
    return render(
      <QueryClientProvider client={qc}>
        <LiveOperationsBar />
      </QueryClientProvider>,
    );
  }

  it('hides action buttons for VIEWER role while showing building and role badge', () => {
    vi.spyOn(orgContext, 'useOrg').mockReturnValue({
      organizations: [],
      buildings: [],
      zones: [],
      selectedOrgId: 'ORG-1',
      selectedBuildingId: 'BLD-ENG-01',
      selectedZoneId: null,
      userRole: 'VIEWER',
      isLoading: false,
      error: null,
      setSelectedOrgId: vi.fn(),
      setSelectedBuildingId: vi.fn(),
      setSelectedZoneId: vi.fn(),
      refreshScope: vi.fn(),
    });

    renderWithClient();
    expect(screen.getByText('Building: BLD-ENG-01')).toBeInTheDocument();
    expect(screen.getByText('VIEWER')).toBeInTheDocument();
    expect(screen.queryByText('Run Predictions')).not.toBeInTheDocument();
    expect(screen.queryByText('Simulate Next Command')).not.toBeInTheDocument();
  });

  it('allows OPERATOR to trigger predictions and displays error notice on ML failure', async () => {
    vi.spyOn(orgContext, 'useOrg').mockReturnValue({
      organizations: [],
      buildings: [],
      zones: [],
      selectedOrgId: 'ORG-1',
      selectedBuildingId: 'BLD-ENG-01',
      selectedZoneId: null,
      userRole: 'OPERATOR',
      isLoading: false,
      error: null,
      setSelectedOrgId: vi.fn(),
      setSelectedBuildingId: vi.fn(),
      setSelectedZoneId: vi.fn(),
      refreshScope: vi.fn(),
    });

    vi.spyOn(clientApi, 'runMlPredictions').mockResolvedValueOnce({
      data: null,
      error: 'ML service is currently unavailable',
      isLoading: false,
      isUnavailable: true,
    });

    renderWithClient();
    fireEvent.click(screen.getByText('Run Predictions'));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('ML service is currently unavailable');
    });
  });

  it('maps room numbers, lab names, floors, and area from backend zones + floors APIs', async () => {
    vi.spyOn(orgContext, 'getActiveBuildingScope').mockReturnValue({
      orgId: 'ORG-DEMO-EDU',
      buildingId: 'BLD-ENG-01',
      buildingName: 'Engineering Block A',
      zoneId: null,
      userRole: 'ADMIN',
      zones: [],
    });

    vi.spyOn(clientApi, 'getZones').mockResolvedValueOnce({
      data: [
        {
          zoneId: 'ZONE-LAB-101',
          orgId: 'ORG-DEMO-EDU',
          buildingId: 'BLD-ENG-01',
          floorId: 'fl-1',
          zoneName: 'CS Computing Lab 101',
          zoneType: 'COMPUTER_LAB',
          floorNumber: 1,
          floorAreaSqm: 140,
          maxOccupancy: 50,
          ratedHvacKw: 18,
          ratedLightingKw: 2.8,
          ratedEquipmentKw: 22,
          scheduledOpenLocal: '08:00',
          scheduledCloseLocal: '19:00',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      error: null,
      isLoading: false,
      isUnavailable: false,
    });

    vi.spyOn(clientApi, 'getZoneComparison').mockResolvedValueOnce({
      data: [
        {
          zoneId: 'ZONE-LAB-101',
          zoneName: 'CS Computing Lab 101',
          zoneType: 'COMPUTER_LAB',
          floorAreaSqm: 140,
          readingCount: 24,
          totalEnergyKwh: 320.5,
          avgEnergyKwh: 13.35,
          energyPerSqm: 2.29,
          avgOccupancy: 28,
        },
      ],
      error: null,
      isLoading: false,
      isUnavailable: false,
    });

    vi.spyOn(clientApi, 'getFloors').mockResolvedValueOnce({
      data: [
        {
          floorId: 'fl-1',
          buildingId: 'BLD-ENG-01',
          orgId: 'ORG-DEMO-EDU',
          floorNumber: 1,
          floorName: 'First Floor - Labs',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      error: null,
      isLoading: false,
      isUnavailable: false,
    });

    vi.spyOn(clientApi, 'getPersistedPredictions').mockResolvedValueOnce({
      data: {
        content: [
          {
            predictionId: 'pred-1',
            orgId: 'ORG-DEMO-EDU',
            buildingId: 'BLD-ENG-01',
            zoneId: 'ZONE-LAB-101',
            timestampUtc: '2026-01-15T10:30:00Z',
            actualEnergyKwh: 320.5,
            expectedKwh: 250.0,
            residualScaleKwh: 10.0,
            modelUsed: 'rf',
            modelVersion: '1.0.0',
            predictionStatus: 'OK',
            dataQuality: 'VALID',
            dataQualityReasons: [],
            requestId: 'req-1',
            processedAt: '2026-01-15T10:31:00Z',
          },
        ],
        page: 0,
        size: 500,
        totalElements: 1,
        totalPages: 1,
        first: true,
        last: true,
      },
      error: null,
      isLoading: false,
      isUnavailable: false,
    });

    vi.spyOn(clientApi, 'getPersistedAnomalies').mockResolvedValueOnce({
      data: {
        content: [],
        page: 0,
        size: 200,
        totalElements: 0,
        totalPages: 0,
        first: true,
        last: true,
      },
      error: null,
      isLoading: false,
      isUnavailable: false,
    });

    const res = await getRooms();
    expect(res.error).toBeNull();
    expect(res.data).toHaveLength(1);
    expect(res.data![0]).toMatchObject({
      id: 'ZONE-LAB-101',
      name: 'CS Computing Lab 101',
      type: 'lab',
      zoneCode: 'ZONE-LAB-101',
      roomNumber: '101',
      buildingName: 'Engineering Block A',
      floorNumber: 1,
      floorName: 'First Floor - Labs',
      floorAreaSqm: 140,
      baselineKwh: 250,
      variancePercent: 28.2,
    });
  });
});
