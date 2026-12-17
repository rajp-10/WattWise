import { useState } from 'react';
import type { TimeRange } from '@/types';
import {
  useCurrentDemand,
  useRooms,
  useAlerts,
  useActivities,
  useDepartment,
} from '@/hooks/useApi';
import { DashboardHeader } from '@/components/dashboard/DashboardHeader/DashboardHeader';
import { MetricsStrip } from '@/components/dashboard/MetricsStrip/MetricsStrip';
import { EnergyChart } from '@/components/dashboard/EnergyChart/EnergyChart';
import { RoomEnergyTable } from '@/components/dashboard/RoomEnergyTable/RoomEnergyTable';
import { RecentAlerts } from '@/components/dashboard/RecentAlerts/RecentAlerts';
import { RecentActivity } from '@/components/dashboard/RecentActivity/RecentActivity';
import { ClassroomOccupancyMonitor } from '@/components/dashboard/ClassroomOccupancyMonitor/ClassroomOccupancyMonitor';
import './Dashboard.css';

export function DashboardPage() {
  const [timeRange, setTimeRange] = useState<TimeRange>('today');

  const { department } = useDepartment();
  const { data: currentDemandRes, isLoading: demandLoading } = useCurrentDemand();
  const { data: roomsRes, isLoading: roomsLoading } = useRooms();
  const { data: alertsRes } = useAlerts({ status: 'active' });
  const { data: activitiesRes } = useActivities(10);

  const currentDemand = currentDemandRes?.data;
  const rooms = roomsRes?.data || [];
  const alerts = alertsRes?.data || [];
  const activities = activitiesRes?.data || [];

  // Calculate metrics from real data
  const energyConsumedToday = rooms.reduce((sum, r) => sum + r.energyKwh, 0);
  const baselineExpectedKwh = rooms.reduce((sum, r) => sum + r.baselineKwh, 0);
  const baselineVarianceKwh = Number((energyConsumedToday - baselineExpectedKwh).toFixed(1));
  const baselineVariancePercent = baselineExpectedKwh > 0
    ? Number((((energyConsumedToday - baselineExpectedKwh) / baselineExpectedKwh) * 100).toFixed(1))
    : 0;

  const metrics = {
    energyConsumedToday,
    currentDemandKw: currentDemand?.currentDemandKw ?? 0,
    potentialWasteAlerts: alerts.filter(a => a.status === 'active').length,
    baselineVarianceKwh,
    baselineVariancePercent,
    baselineExpectedKwh,
  };

  // Map rooms to RoomEnergyRow format for the table
  const roomEnergyData = rooms.map(room => {
    return {
      id: room.id,
      name: room.name,
      type: room.type,
      zoneCode: room.zoneCode,
      floorNumber: room.floorNumber,
      floorName: room.floorName,
      occupancyCount: room.currentOccupancy,
      capacity: room.capacity,
      isOccupied: room.isOccupied,
      scheduleStatus: room.scheduleStatus,
      energyKwh: room.energyKwh,
      baselineKwh: room.baselineKwh,
      variancePercent: room.variancePercent,
      status: room.status,
      statusLabel: room.statusLabel,
    };
  });

  // Determine chart data based on time range - use aggregated telemetry when backend available
  // For now, compute from rooms when backend unavailable
  const chartData = rooms.map(r => ({
    time: r.name,
    actualKwh: r.energyKwh,
    baselineKwh: r.baselineKwh,
  }));

  const isAnyLoading = demandLoading || roomsLoading;

  return (
    <div className="dashboard-page">
      {/* 1. Page Header with Department subtitle & Time range selector */}
      <DashboardHeader
        department={department.name}
        timeRange={timeRange}
        onTimeRangeChange={setTimeRange}
      />

      {/* 2. Classroom Occupancy Scenario Monitor - passes real room data */}
      <ClassroomOccupancyMonitor rooms={rooms} />

      {/* 3. Compact Horizontal Metrics Strip */}
      {isAnyLoading ? (
        <div className="analytics-loading" role="status">
          <div className="login-loading__spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
        </div>
      ) : (
        <MetricsStrip metrics={metrics} />
      )}

      {/* 4. Recharts Main Time-Series Consumption vs Baseline Chart */}
      <EnergyChart data={chartData} timeRange={timeRange} />

      {/* 5. Room-Wise Energy Consumption Table */}
      <RoomEnergyTable rooms={roomEnergyData} />

      {/* 6. Bottom Section: Potential Inefficiencies & Recent Activity */}
      <div className="dashboard-bottom-grid">
        <RecentAlerts alerts={alerts} />
        <RecentActivity activities={activities} />
      </div>
    </div>
  );
}