import { useState, useCallback, useEffect } from 'react';
import {
  Zap,
  AlertCircle,
  CheckCircle,
  XCircle,
  Users,
  UserX,
  Activity,
  Settings,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useWorkflow } from '@/context/WorkflowContext';
import type { Room } from '@/types';
import './ClassroomOccupancyMonitor.css';

interface ClassroomOccupancyMonitorProps {
  rooms: Room[];
}

interface TelemetryData {
  roomId: string;
  occupancy: number;
  energyKwh: number;
  hvacStatus: 'active' | 'idle' | 'setback';
  pirStatus: 'motion' | 'no_motion';
  lastUpdate: string;
  connectionStatus: 'connected' | 'disconnected' | 'degraded';
}

export function ClassroomOccupancyMonitor({ rooms }: ClassroomOccupancyMonitorProps) {
  const { alerts, createAlert } = useWorkflow();

  // Filter only classrooms (6 rooms)
  const classrooms = rooms.filter((r) => r.type === 'classroom');

  // Selected classroom - default to first
  const [selectedRoomId, setSelectedRoomId] = useState<string>(
    classrooms[0]?.id || '',
  );
  const selectedRoom = classrooms.find((r) => r.id === selectedRoomId) || classrooms[0];

  // Simulated real-time telemetry data (would come from WebSocket/API in production)
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [isLive, setIsLive] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

  // Initialize telemetry for selected room
  const initializeTelemetry = useCallback((room: Room) => {
    setTelemetry({
      roomId: room.id,
      occupancy: room.currentOccupancy,
      energyKwh: room.energyKwh,
      hvacStatus: room.isOccupied ? 'active' : (room.energyKwh > room.baselineKwh ? 'active' : 'idle'),
      pirStatus: room.isOccupied ? 'motion' : 'no_motion',
      lastUpdate: new Date().toISOString(),
      connectionStatus: 'connected',
    });
    setLastRefresh(new Date());
  }, []);

  // Initialize on mount and room change
  const handleRoomChange = useCallback((roomId: string) => {
    setSelectedRoomId(roomId);
    const room = classrooms.find((r) => r.id === roomId);
    if (room) initializeTelemetry(room);
  }, [classrooms, initializeTelemetry]);

  // Refresh telemetry data (simulates polling/WebSocket update)
  const handleRefresh = useCallback(() => {
    if (!selectedRoom) return;

    // In production, this would fetch from API/WebSocket
    // For integration-ready demo, we simulate live updates
    setTelemetry((prev) => {
      if (!prev) return null;
      const now = new Date();
      const occupancyVariance = Math.floor(Math.random() * 5) - 2;
      const energyVariance = (Math.random() * 0.6 - 0.3).toFixed(1);

      return {
        ...prev,
        occupancy: Math.max(0, Math.min(selectedRoom.capacity, selectedRoom.currentOccupancy + occupancyVariance)),
        energyKwh: Math.max(0, Number((selectedRoom.energyKwh + Number(energyVariance)).toFixed(1))),
        hvacStatus: selectedRoom.energyKwh > selectedRoom.baselineKwh ? 'active' : 'idle',
        pirStatus: selectedRoom.isOccupied ? 'motion' : 'no_motion',
        lastUpdate: now.toISOString(),
        connectionStatus: 'connected',
      };
    });
    setLastRefresh(new Date());
  }, [selectedRoom]);

  // Check for waste condition (VACANT + Active HVAC above baseline)
  const checkWasteCondition = useCallback(() => {
    if (!selectedRoom || !telemetry) return;

    const isVacant = telemetry.occupancy === 0;
    const isAboveBaseline = telemetry.energyKwh > selectedRoom.baselineKwh;

    if (isVacant && isAboveBaseline) {
      // Check if alert already exists for this room
      const existingAlert = alerts.find(
        (a) => a.roomId === selectedRoom.id && a.status === 'active'
      );

      if (!existingAlert) {
        createAlert({
          roomId: selectedRoom.id,
          roomName: selectedRoom.name,
          severity: 'warning',
          status: 'active',
          title: `Potential energy waste: Elevated off-hours load in ${selectedRoom.name}`,
          description: `Energy draw remains elevated outside scheduled hours with room confirmed vacant. ${selectedRoom.name} is consuming ${telemetry.energyKwh} kWh against a baseline of ${selectedRoom.baselineKwh} kWh.`,
          evidence: `Measured draw: ${telemetry.energyKwh} kWh with 0 occupants detected (PIR: no motion). Baseline threshold: ${selectedRoom.baselineKwh} kWh.`,
          threshold: `${selectedRoom.baselineKwh} kWh maximum baseline threshold outside scheduled operating hours`,
          occupancyContext: `0 occupants detected (Capacity: ${selectedRoom.capacity}) confirmed for extended period. Room is VACANT. PIR sensor: No motion detected.`,
          scheduleContext: `Configured operating hours: ${selectedRoom.scheduleSummary}. Telemetry: Vacant room with active HVAC equipment.`,
          investigationSteps: [
            'Inspect AC unit and lighting controls to verify automated setback trigger execution.',
            'Confirm whether equipment was manually left on by evening staff or if occupancy sensors failed.',
            'Check physical room lock status to ensure unmonitored room access has not occurred.',
            'If elevated load persists without authorized booking, notify department facilities supervisor.',
          ],
        });
      }
    }
  }, [selectedRoom, telemetry, alerts, createAlert]);

  // Initialize telemetry on mount
  useEffect(() => {
    if (selectedRoom && !telemetry) {
      initializeTelemetry(selectedRoom);
    }
  }, [selectedRoom, telemetry, initializeTelemetry]);

  const formatTime = (isoString: string) => {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const getConnectionIndicator = (status: TelemetryData['connectionStatus']) => {
    switch (status) {
      case 'connected':
        return (
          <span className="connection-status connected">
            <Wifi size={14} /> Live Telemetry Stream
          </span>
        );
      case 'degraded':
        return (
          <span className="connection-status degraded">
            <Wifi size={14} /> Degraded Signal
          </span>
        );
      case 'disconnected':
        return (
          <span className="connection-status disconnected">
            <WifiOff size={14} /> Connection Lost
          </span>
        );
    }
  };

  const getHvacStatusBadge = (status: TelemetryData['hvacStatus']) => {
    switch (status) {
      case 'active':
        return <span className="hvac-badge active"><Activity size={12} /> Active Cooling</span>;
      case 'idle':
        return <span className="hvac-badge idle"><CheckCircle size={12} /> Idle (Setback)</span>;
      case 'setback':
        return <span className="hvac-badge setback"><Settings size={12} /> Setback Mode</span>;
    }
  };

  return (
    <div className="occupancy-monitor">
      {/* Header */}
      <div className="occupancy-monitor__header">
        <div className="occupancy-monitor__title-group">
          <h3 className="occupancy-monitor__title">
            <Activity size={20} className="occupancy-monitor__icon" />
            Classroom IoT Occupancy & HVAC Telemetry Monitor
          </h3>
          <p className="occupancy-monitor__subtitle">
            Real-time PIR sensor feeds, HVAC unit status, and energy telemetry for CSIT-CY classrooms
          </p>
        </div>
        <div className="occupancy-monitor__badges">
          <span className="badge badge--info">{classrooms.length} Classrooms Monitored</span>
          {getConnectionIndicator(telemetry?.connectionStatus || 'connected')}
        </div>
      </div>

      {/* Controls Row */}
      <div className="occupancy-monitor__controls">
        <div className="control-group">
          <label htmlFor="room-select" className="control-label">
            <Settings size={14} /> Select Classroom
          </label>
          <select
            id="room-select"
            className="control-select"
            value={selectedRoomId}
            onChange={(e) => handleRoomChange(e.target.value)}
          >
            {classrooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name} — {room.capacity} Capacity
              </option>
            ))}
          </select>
        </div>

        <div className="control-group control-group--status">
          <label className="control-label">Sensor Telemetry Status</label>
          <div className="status-display">
            {selectedRoom && telemetry && (
              <>
                <span className={`status-indicator ${telemetry.occupancy > 0 ? 'status--occupied' : 'status--vacant'}`}>
                  {telemetry.occupancy > 0 ? (
                    <>
                      <Users size={12} /> Occupied ({telemetry.occupancy}/{selectedRoom.capacity})
                    </>
                  ) : (
                    <>
                      <UserX size={12} /> Vacant — No Motion Detected
                    </>
                  )}
                </span>
                <span className="status-energy">
                  <Zap size={12} /> {telemetry.energyKwh} kWh / {selectedRoom.baselineKwh} kWh baseline
                </span>
                <span className="status-hvac">
                  {getHvacStatusBadge(telemetry.hvacStatus)}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="control-group control-group--refresh">
          <button
            className="btn-refresh"
            onClick={handleRefresh}
            disabled={!isLive}
            title="Refresh telemetry from IoT sensors"
          >
            <RefreshCw size={16} className={isLive ? 'spinning' : ''} />
            <span>Refresh Telemetry</span>
          </button>
          <span className="last-updated">
            Updated: {formatTime(lastRefresh.toISOString())}
          </span>
        </div>
      </div>

      {/* Telemetry Data Grid */}
      <div className="occupancy-monitor__telemetry-card">
        <h4 className="telemetry-card__title">Live Sensor Telemetry</h4>
        <div className="telemetry-info-grid">
          <div className="telemetry-item telemetry-item--primary">
            <span className="telemetry-label">Target Space:</span>
            <span className="telemetry-value font-semibold">{selectedRoom?.name}</span>
          </div>
          <div className="telemetry-item">
            <span className="telemetry-label">PIR Motion Sensor:</span>
            <span className="telemetry-value">
              {telemetry?.pirStatus === 'motion' ? (
                <span className="pir-active"><Activity size={14} /> Motion Detected — {telemetry.occupancy} Occupants</span>
              ) : (
                <span className="pir-inactive"><XCircle size={14} /> No Motion — 0 Occupants</span>
              )}
            </span>
          </div>
          <div className="telemetry-item">
            <span className="telemetry-label">HVAC Unit Status:</span>
            <span className="telemetry-value">
              {getHvacStatusBadge(telemetry?.hvacStatus || 'idle')}
            </span>
          </div>
          <div className="telemetry-item">
            <span className="telemetry-label">Real-Time Energy Draw:</span>
            <span className="telemetry-value tabular-nums telemetry-value--energy">
              {telemetry?.energyKwh} kWh
            </span>
          </div>
          <div className="telemetry-item">
            <span className="telemetry-label">Baseline Threshold:</span>
            <span className="telemetry-value tabular-nums">
              {selectedRoom?.baselineKwh} kWh
            </span>
          </div>
          <div className="telemetry-item">
            <span className="telemetry-label">Variance vs Baseline:</span>
            <span className={`telemetry-value tabular-nums ${(telemetry && telemetry.energyKwh > (selectedRoom?.baselineKwh || 0)) ? 'variance--positive' : 'variance--negative'}`}>
              {telemetry ? ((telemetry.energyKwh - (selectedRoom?.baselineKwh || 0)) / (selectedRoom?.baselineKwh || 1) * 100).toFixed(1) : 0}%
            </span>
          </div>
          <div className="telemetry-item">
            <span className="telemetry-label">Operating Schedule:</span>
            <span className="telemetry-value">{selectedRoom?.scheduleSummary}</span>
          </div>
          <div className="telemetry-item">
            <span className="telemetry-label">Current Schedule State:</span>
            <span className={`telemetry-value ${selectedRoom?.scheduleStatus === 'in_schedule' ? 'schedule--active' : 'schedule--inactive'}`}>
              {selectedRoom?.scheduleStatus === 'in_schedule' ? 'In Scheduled Hours' : 'Outside Scheduled Hours'}
            </span>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="occupancy-monitor__actions">
        <button
          className="btn-check-waste"
          onClick={checkWasteCondition}
        >
          <AlertCircle size={18} className="btn-icon" />
          <span>Check Waste Condition</span>
          <span className="btn-hint">Evaluates PIR occupancy state against energy consumption thresholds</span>
        </button>

        <button
          className="btn-toggle-live"
          onClick={() => setIsLive(!isLive)}
        >
          {isLive ? (
            <>
              <Wifi size={16} className="btn-icon" />
              <span>Pause Live Stream</span>
            </>
          ) : (
            <>
              <WifiOff size={16} className="btn-icon" />
              <span>Resume Live Stream</span>
            </>
          )}
        </button>
      </div>

      {/* Business Logic Explanation */}
      <div className="occupancy-monitor__logic">
        <h4 className="logic-title">Automated Telemetry & Waste Detection Rules</h4>
        <div className="logic-grid">
          <div className="logic-card logic-card--alert">
            <div className="logic-card__icon">
              <AlertCircle size={20} />
            </div>
            <div className="logic-card__content">
              <span className="logic-card__label">VACANT (PIR: No Motion) + HVAC Active + Above Baseline</span>
              <span className="logic-card__result">→ WASTE ALERT GENERATED</span>
              <p className="logic-card__desc">Room empty, no motion detected, but consuming power above baseline triggers automated waste alert</p>
            </div>
          </div>
          <div className="logic-card logic-card--ok">
            <div className="logic-card__icon">
              <CheckCircle size={20} />
            </div>
            <div className="logic-card__content">
              <span className="logic-card__label">OCCUPIED (PIR: Motion) + HVAC Active</span>
              <span className="logic-card__result">→ NO ALERT</span>
              <p className="logic-card__desc">Expected energy use during scheduled occupied hours with confirmed occupancy</p>
            </div>
          </div>
          <div className="logic-card logic-card--ok">
            <div className="logic-card__icon">
              <CheckCircle size={20} />
            </div>
            <div className="logic-card__content">
              <span className="logic-card__label">VACANT/OCCUPIED + Energy at Baseline</span>
              <span className="logic-card__result">→ NO ALERT</span>
              <p className="logic-card__desc">Consumption within expected range regardless of occupancy state</p>
            </div>
          </div>
          <div className="logic-card logic-card--info">
            <div className="logic-card__icon">
              <Settings size={20} />
            </div>
            <div className="logic-card__content">
              <span className="logic-card__label">VACANT + HVAC in Setback Mode</span>
              <span className="logic-card__result">→ OPTIMIZED</span>
              <p className="logic-card__desc">Automated setback engaged — HVAC reduced to minimum ventilation per schedule</p>
            </div>
          </div>
        </div>
      </div>

      {/* Integration Readiness Notice */}
      <div className="occupancy-monitor__integration-note">
        <h4 className="integration-note__title">Integration Readiness</h4>
        <ul className="integration-note__list">
          <li>PIR occupancy sensors → MQTT/CoAP endpoint: <code>wattwise/telemetry/occupancy/&#123;roomId&#125;</code></li>
          <li>HVAC BMS integration → BACnet/IP or Modbus TCP gateway for setpoint control</li>
          <li>Energy meters → Modbus RTU/TCP or pulse counter interface per room</li>
          <li>WebSocket server for real-time dashboard updates: <code>ws://api.wattwise.local/telemetry</code></li>
          <li>Alert webhook endpoints for BMS/CAFM integration: <code>POST /api/v1/alerts/webhook</code></li>
        </ul>
        <p className="integration-note__disclaimer">
          <strong>Note:</strong> Current telemetry values are simulated for demonstration. Production deployment requires IoT gateway provisioning, sensor calibration, and BMS integration per room.
        </p>
      </div>
    </div>
  );
}