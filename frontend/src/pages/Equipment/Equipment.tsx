import { useState, useMemo } from 'react';
import {
  Search,
  AirVent,
  Monitor,
  Lightbulb,
  FlaskConical,
  Fan,
  Tv,
  X,
  Info,
  CheckCircle2,
  Clock,
  PowerOff,
} from 'lucide-react';
import type { Equipment, EquipmentType, EquipmentState, Room } from '@/types';
import { useEquipment, useRooms } from '@/hooks/useApi';
import './Equipment.css';

export function EquipmentPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedRoom, setSelectedRoom] = useState<string>('all');
  const [selectedState, setSelectedState] = useState<string>('all');
  const [activeEquipment, setActiveEquipment] = useState<Equipment | null>(null);

  const { data: equipmentRes } = useEquipment();
  const { data: roomsRes } = useRooms();
  const equipment = equipmentRes?.data || [];
  const rooms = roomsRes?.data || [];

  const filteredEquipment = useMemo(() => {
    return equipment.filter((item) => {
      // Search
      const matchesSearch =
        searchQuery === '' ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.roomName.toLowerCase().includes(searchQuery.toLowerCase());

      // Type filter
      const matchesType = selectedType === 'all' || item.type === selectedType;

      // Room filter
      const matchesRoom = selectedRoom === 'all' || item.roomId === selectedRoom;

      // State filter
      const matchesState = selectedState === 'all' || item.state === selectedState;

      return matchesSearch && matchesType && matchesRoom && matchesState;
    });
  }, [equipment, searchQuery, selectedType, selectedRoom, selectedState]);

  const getEquipmentIcon = (type: EquipmentType) => {
    switch (type) {
      case 'ac':
        return <AirVent size={14} className="eq-icon--ac" />;
      case 'computer':
        return <Monitor size={14} className="eq-icon--pc" />;
      case 'light':
        return <Lightbulb size={14} className="eq-icon--light" />;
      case 'lab_equipment':
        return <FlaskConical size={14} className="eq-icon--lab" />;
      case 'fan':
        return <Fan size={14} className="eq-icon--fan" />;
      default:
        return <Tv size={14} className="eq-icon--other" />;
    }
  };

  const getStateBadge = (state: EquipmentState) => {
    switch (state) {
      case 'on':
        return (
          <span className="status-badge status-badge--success">
            <CheckCircle2 size={12} /> ON / ACTIVE
          </span>
        );
      case 'standby':
        return (
          <span className="status-badge status-badge--info">
            <Clock size={12} /> STANDBY
          </span>
        );
      case 'off':
      default:
        return (
          <span className="status-badge status-badge--secondary">
            <PowerOff size={12} /> OFF / IDLE
          </span>
        );
    }
  };

  // Aggregates
  const totalUnits = equipment.length;
  const activeCount = equipment.filter((e: typeof equipment[0]) => e.state === 'on').length;
  const standbyCount = equipment.filter((e: typeof equipment[0]) => e.state === 'standby').length;
  const totalRatedWatts = equipment.reduce((acc: number, e: typeof equipment[0]) => acc + e.ratedPowerWatts, 0);

  return (
    <div className="equipment-page">
      {/* Header */}
      <div className="equipment-header">
        <div>
          <div className="equipment-header__title-row">
            <h2 className="equipment-header__title">Sub-Metered Equipment</h2>
          </div>
          <p className="equipment-header__subtitle">
            Connected sub-metered asset inventory &bull; CSIT-CY Department
          </p>
        </div>

        <div className="eq-summary-chips">
          <div className="summary-chip">
            <span className="summary-chip__label">Total Assets</span>
            <span className="summary-chip__val tabular-nums">{totalUnits}</span>
          </div>
          <div className="summary-chip">
            <span className="summary-chip__label">Active / Drawing</span>
            <span className="summary-chip__val summary-chip__val--active tabular-nums">
              {activeCount}
            </span>
          </div>
          <div className="summary-chip">
            <span className="summary-chip__label">Standby</span>
            <span className="summary-chip__val tabular-nums">{standbyCount}</span>
          </div>
          <div className="summary-chip">
            <span className="summary-chip__label">Connected Capacity</span>
            <span className="summary-chip__val tabular-nums">
              {(totalRatedWatts / 1000).toFixed(1)} kW
            </span>
          </div>
        </div>
      </div>

      {/* Notice Banner */}
      <div className="equipment-notice">
        <Info size={16} className="equipment-notice__icon" />
        <span className="equipment-notice__text">
          <strong>Engineering Telemetry Note:</strong> Rated power (Watts) specifies manufacturer electrical capacity, not measured energy consumption. WattWise implements an integration-ready architecture supporting MQTT/CoAP telemetry ingestion, BACnet/IP and Modbus RTU/TCP gateway connectivity, and WebSocket real-time data streaming. Production deployment requires physical sub-meter installation and BMS interconnection. No physical remote actuation is performed.
        </span>
      </div>

      {/* Controls & Filter Bar */}
      <div className="equipment-controls">
        <div className="search-box">
          <Search size={15} className="search-box__icon" />
          <input
            type="text"
            className="search-box__input"
            placeholder="Search equipment or room..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search equipment"
          />
          {searchQuery && (
            <button
              className="search-box__clear"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="filters-group">
          {/* Type Filter */}
          <div className="filter-item">
            <label htmlFor="eq-type-select" className="filter-label">Type:</label>
            <select
              id="eq-type-select"
              className="filter-select"
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
            >
              <option value="all">All Types ({totalUnits})</option>
              <option value="ac">Air Conditioners</option>
              <option value="computer">Computers & Desktops</option>
              <option value="light">Lighting Arrays</option>
              <option value="lab_equipment">Laboratory Equipment</option>
              <option value="fan">Ventilation Fans</option>
              <option value="projector">Projectors / AV</option>
            </select>
          </div>

          {/* Room Filter */}
          <div className="filter-item">
            <label htmlFor="eq-room-select" className="filter-label">Room:</label>
            <select
              id="eq-room-select"
              className="filter-select"
              value={selectedRoom}
              onChange={(e) => setSelectedRoom(e.target.value)}
            >
              <option value="all">All Rooms ({rooms.length})</option>
              {rooms.map((r: Room) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {/* State Filter */}
          <div className="filter-item">
            <label htmlFor="eq-state-select" className="filter-label">State:</label>
            <select
              id="eq-state-select"
              className="filter-select"
              value={selectedState}
              onChange={(e) => setSelectedState(e.target.value)}
            >
              <option value="all">All States</option>
              <option value="on">On / Active</option>
              <option value="standby">Standby</option>
              <option value="off">Off / Idle</option>
            </select>
          </div>
        </div>
      </div>

      {/* Equipment Table */}
      <div className="equipment-table-card">
        <div className="equipment-table-wrap">
          <table className="equipment-table">
            <thead>
              <tr>
                <th scope="col">Asset & Classification</th>
                <th scope="col">Room Association</th>
                <th scope="col" className="text-right">
                  Rated Power (W)
                  <span className="th-subnote"> (Capacity)</span>
                </th>
                <th scope="col">Operating Schedule</th>
                <th scope="col">Last Telemetry State</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredEquipment.length === 0 ? (
                <tr>
                  <td colSpan={7} className="equipment-table__empty">
                    No equipment matches the selected search and filter criteria.
                  </td>
                </tr>
              ) : (
                filteredEquipment.map((item) => (
                  <tr key={item.id} className="equipment-table__row">
                    {/* Name & Type */}
                    <td>
                      <div className="eq-identity">
                        <span className="eq-icon-wrap">
                          {getEquipmentIcon(item.type)}
                        </span>
                        <div>
                          <div className="eq-name">{item.name}</div>
                          <div className="eq-type-label">
                            {item.type.replace('_', ' ')}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Room */}
                    <td>
                      <div className="eq-room-name">{item.roomName}</div>
                      <div className="eq-room-id">{item.roomId}</div>
                    </td>

                    {/* Rated Watts */}
                    <td className="text-right tabular-nums font-semibold">
                      {item.ratedPowerWatts} W
                    </td>

                    {/* Operating Schedule */}
                    <td>
                      <span className="eq-sched">{item.operatingSchedule}</span>
                    </td>

                    {/* Last State */}
                    <td>
                      <span className="eq-reported">{item.lastReportedState}</span>
                    </td>

                    {/* Status */}
                    <td>{getStateBadge(item.state)}</td>

                    {/* Action */}
                    <td className="text-center">
                      <button
                        className="btn-table-action"
                        onClick={() => setActiveEquipment(item)}
                        title="View equipment specifications"
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Equipment Detail Modal */}
      {activeEquipment && (
        <div className="modal-backdrop" onClick={() => setActiveEquipment(null)}>
          <div className="modal-card modal-card--eq" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div className="eq-modal-title-row">
                <div className="eq-modal-icon">
                  {getEquipmentIcon(activeEquipment.type)}
                </div>
                <div>
                  <h3 className="modal-card__title">{activeEquipment.name}</h3>
                  <span className="modal-card__code">
                    Asset ID: {activeEquipment.id} &bull; {activeEquipment.type.replace('_', ' ')}
                  </span>
                </div>
              </div>

              <button
                className="modal-card__close"
                onClick={() => setActiveEquipment(null)}
                aria-label="Close details"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-card__body">
              <div className="eq-detail-grid">
                <div className="spec-item">
                  <span className="spec-label">Assigned Room</span>
                  <span className="spec-val font-semibold">{activeEquipment.roomName}</span>
                </div>

                <div className="spec-item">
                  <span className="spec-label">Operating State</span>
                  <div>{getStateBadge(activeEquipment.state)}</div>
                </div>

                <div className="spec-item">
                  <span className="spec-label">Rated Electrical Capacity</span>
                  <span className="spec-val tabular-nums font-semibold">
                    {activeEquipment.ratedPowerWatts} Watts ({(activeEquipment.ratedPowerWatts / 1000).toFixed(2)} kW)
                  </span>
                </div>

                <div className="spec-item">
                  <span className="spec-label">Configured Schedule Profile</span>
                  <span className="spec-val">{activeEquipment.operatingSchedule}</span>
                </div>

                <div className="spec-item" style={{ gridColumn: 'span 2' }}>
                  <span className="spec-label">Simulated Telemetry Reading</span>
                  <span className="spec-val">{activeEquipment.lastReportedState}</span>
                </div>
              </div>

              <div className="eq-verification-notice">
                <p>
                  <strong>Verification & Safety Governance:</strong> WattWise operates in read-only verification mode. Equipment operating states and schedule profiles are simulated telemetry for energy anomaly identification.
                </p>
              </div>
            </div>

            <div className="modal-card__footer">
              <button
                className="btn-secondary"
                onClick={() => setActiveEquipment(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
