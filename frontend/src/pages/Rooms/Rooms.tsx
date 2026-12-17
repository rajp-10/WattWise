import { useState, useMemo } from 'react';
import {
  DoorOpen,
  Search,
  Users,
  Clock,
  Cpu,
  AlertTriangle,
  X,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import {
  useRooms,
  useEquipment,
  useAlerts,
  useDepartment,
} from '@/hooks/useApi';
import type { Room, Equipment, Alert } from '@/types';
import { Link } from 'react-router-dom';
import './Rooms.css';

export function RoomsPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [occupancyFilter, setOccupancyFilter] = useState<'all' | 'occupied' | 'vacant'>('all');
  const [activeRoomDetail, setActiveRoomDetail] = useState<Room | null>(null);

  const { department } = useDepartment();
  const { data: roomsRes, isLoading: roomsLoading, isError: roomsError, error: roomsErrorMsg } = useRooms();
  const { data: equipmentRes, isLoading: equipmentLoading } = useEquipment();
  const { data: alertsRes } = useAlerts({ status: 'active' });

  const rooms = roomsRes?.data || [];
  const equipment = equipmentRes?.data || [];
  const alerts = alertsRes?.data || [];

  // Check if backend is unavailable
  const isBackendUnavailable = roomsRes?.isUnavailable || equipmentRes?.isUnavailable || alertsRes?.isUnavailable;

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((room) => {
      // Search by room name, room/zone code, room number, or floor
      const matchesSearch =
        q === '' ||
        room.name.toLowerCase().includes(q) ||
        room.id.toLowerCase().includes(q) ||
        (room.zoneCode && room.zoneCode.toLowerCase().includes(q)) ||
        (room.roomNumber && room.roomNumber.toLowerCase().includes(q)) ||
        (room.floorName && room.floorName.toLowerCase().includes(q)) ||
        (room.floorNumber != null && `floor ${room.floorNumber}`.includes(q));

      // Type filter
      const matchesType =
        selectedType === 'all' ||
        (selectedType === 'office'
          ? room.zoneType === 'FACULTY_OFFICE'
          : room.type === selectedType);

      // Occupancy filter
      const matchesOccupancy =
        occupancyFilter === 'all' ||
        (occupancyFilter === 'occupied' && room.isOccupied) ||
        (occupancyFilter === 'vacant' && !room.isOccupied);

      return matchesSearch && matchesType && matchesOccupancy;
    });
  }, [rooms, searchQuery, selectedType, occupancyFilter]);

  // Total statistics across rooms
  const totalOccupants = rooms.reduce((acc, r) => acc + r.currentOccupancy, 0);
  const totalCapacity = rooms.reduce((acc, r) => acc + r.capacity, 0);

  // Helper functions moved from facilityData.ts
  const getEquipmentForRoom = (roomId: string): Equipment[] => {
    return equipment.filter((e) => e.roomId === roomId);
  };

  const getAlertsForRoom = (roomId: string): Alert[] => {
    return alerts.filter((a) => a.roomId === roomId);
  };

  return (
    <div className="rooms-page">
      {/* Header */}
      <div className="rooms-header">
        <div>
          <div className="rooms-header__title-row">
            <h2 className="rooms-header__title">Classrooms & Labs</h2>
          </div>
          <p className="rooms-header__subtitle">
            {department.name} • {department.totalMonitoredRooms} monitored spaces
          </p>
        </div>

        <div className="rooms-summary-badge">
          <Users size={14} />
          <span>
            Campus Occupancy: <strong>{totalOccupants} / {totalCapacity}</strong>
          </span>
        </div>
      </div>

      {/* Backend Unavailable Banner */}
      {isBackendUnavailable && !roomsLoading && (
        <div className="backend-unavailable-banner" role="status">
          <AlertTriangle size={16} />
          <span>Backend unavailable — displaying empty state. Configure VITE_API_BASE_URL to connect.</span>
        </div>
      )}

      {/* Control Bar: Search & Filters */}
      <div className="rooms-controls">
        <div className="search-box">
          <Search size={15} className="search-box__icon" />
          <input
            type="text"
            className="search-box__input"
            placeholder="Search by room name, number, or floor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search rooms"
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
          {/* Room Type Selector */}
          <div className="filter-item">
            <label htmlFor="room-type-select" className="filter-label">Type:</label>
            <select
              id="room-type-select"
              className="filter-select"
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
            >
              <option value="all">All Types</option>
              <option value="classroom">Classroom</option>
              <option value="lab">Lab</option>
              <option value="office">Faculty Office</option>
            </select>
          </div>

          {/* Occupancy Toggle */}
          <div className="occupancy-btn-group" role="group" aria-label="Filter by occupancy">
            <button
              className={`filter-btn ${occupancyFilter === 'all' ? 'filter-btn--active' : ''}`}
              onClick={() => setOccupancyFilter('all')}
            >
              All
            </button>
            <button
              className={`filter-btn ${occupancyFilter === 'occupied' ? 'filter-btn--active' : ''}`}
              onClick={() => setOccupancyFilter('occupied')}
            >
              In Use
            </button>
            <button
              className={`filter-btn ${occupancyFilter === 'vacant' ? 'filter-btn--active' : ''}`}
              onClick={() => setOccupancyFilter('vacant')}
            >
              Vacant
            </button>
          </div>
        </div>
      </div>

      {/* Room Table */}
      <div className="rooms-table-card">
        <div className="rooms-table-wrap">
          <table className="rooms-table">
            <thead>
              <tr>
                <th scope="col">Room</th>
                <th scope="col">Type</th>
                <th scope="col">Occupancy</th>
                <th scope="col" className="text-right">Energy Today</th>
                <th scope="col" className="text-right">Baseline</th>
                <th scope="col" className="text-right">Variance</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {roomsLoading ? (
                <tr>
                  <td colSpan={8} className="rooms-table__empty">
                    <Loader2 size={20} className="login-loading__spinner" />
                    Loading room telemetry...
                  </td>
                </tr>
              ) : roomsError ? (
                <tr>
                  <td colSpan={8} className="rooms-table__empty rooms-table__error">
                    <AlertTriangle size={20} />
                    Failed to load rooms: {roomsErrorMsg instanceof Error ? roomsErrorMsg.message : String(roomsErrorMsg)}
                  </td>
                </tr>
              ) : filteredRooms.length === 0 ? (
                <tr>
                  <td colSpan={8} className="rooms-table__empty">
                    {rooms.length === 0
                      ? 'No monitored rooms or labs found for the selected building. Select an organization/building in the header or import zones_metadata.csv.'
                      : 'No monitored rooms match the selected filter criteria.'}
                  </td>
                </tr>
              ) : (
                filteredRooms.map((room) => {
                  const isElevated = room.status !== 'within_baseline';
                  return (
                    <tr key={room.id} className="rooms-table__row">
                      {/* Name & Location */}
                      <td>
                        <div className="r-name">{room.name}</div>
                        {(room.zoneCode || room.floorName || room.floorNumber != null || room.floorAreaSqm != null) && (
                          <div className="r-meta" style={{ fontSize: '0.75rem', opacity: 0.78, marginTop: '2px' }}>
                            {[
                              room.roomNumber ? `Room ${room.roomNumber}` : null,
                              room.zoneCode || room.id,
                              room.floorName || (room.floorNumber != null ? `Floor ${room.floorNumber}` : null),
                              room.floorAreaSqm != null ? `${room.floorAreaSqm} m²` : null,
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        )}
                      </td>

                      {/* Type */}
                      <td>
                        <div className="r-type">
                          {room.zoneType === 'FACULTY_OFFICE'
                            ? 'Faculty Office'
                            : room.type === 'classroom'
                              ? 'Classroom'
                              : 'Laboratory'}
                        </div>
                      </td>

                      {/* Occupancy */}
                      <td>
                        <div className="r-occ-group">
                          <span className="r-occ-val tabular-nums">
                            {room.currentOccupancy} / {room.capacity}
                          </span>
                          <span
                            className={`occupancy-tag ${room.isOccupied ? 'occupancy-tag--active' : 'occupancy-tag--vacant'}`}
                          >
                            {room.isOccupied ? 'In use' : 'Vacant'}
                          </span>
                        </div>
                      </td>

                      {/* Energy Today */}
                      <td className="text-right">
                        <span className="r-energy tabular-nums font-semibold">
                          {room.energyKwh.toFixed(1)}
                        </span>
                        <span className="r-unit"> kWh</span>
                      </td>

                      {/* Baseline */}
                      <td className="text-right tabular-nums r-baseline">
                        {room.baselineKwh.toFixed(1)} kWh
                      </td>

                      {/* Variance */}
                      <td className="text-right">
                        <span
                          className={`tabular-nums font-semibold ${isElevated ? 'variance-val--alert' : 'variance-val--normal'}`}
                        >
                          {room.variancePercent > 0
                            ? `+${room.variancePercent.toFixed(1)}%`
                            : `${room.variancePercent.toFixed(1)}%`}
                        </span>
                      </td>

                      {/* Status */}
                      <td>
                        <span
                          className={`status-badge ${
                            room.status === 'potential_waste'
                              ? 'status-badge--critical'
                              : room.status === 'elevated'
                              ? 'status-badge--warning'
                              : 'status-badge--success'
                          }`}
                        >
                          {room.statusLabel}
                        </span>
                      </td>

                      {/* Action */}
                      <td className="text-center">
                        <button
                          className="btn-table-action"
                          onClick={() => setActiveRoomDetail(room)}
                          title="Inspect equipment and alerts for this space"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Room Detail Drawer / Modal */}
      {activeRoomDetail && (
        <div className="modal-backdrop" onClick={() => setActiveRoomDetail(null)}>
          <div className="modal-card modal-card--room" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div className="room-modal-title-row">
                <div className="room-modal-icon">
                  <DoorOpen size={20} />
                </div>
                <div>
                  <h3 className="modal-card__title">{activeRoomDetail.name}</h3>
                  <span className="modal-card__code">
                    {[
                      activeRoomDetail.zoneType === 'FACULTY_OFFICE'
                        ? 'Faculty Office'
                        : activeRoomDetail.type === 'classroom'
                          ? 'Classroom'
                          : 'Laboratory',
                      activeRoomDetail.zoneCode || activeRoomDetail.id,
                      activeRoomDetail.floorName ||
                        (activeRoomDetail.floorNumber != null
                          ? `Floor ${activeRoomDetail.floorNumber}`
                          : null),
                      activeRoomDetail.buildingName,
                      activeRoomDetail.floorAreaSqm != null
                        ? `${activeRoomDetail.floorAreaSqm} m²`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </div>
              </div>

              <button
                className="modal-card__close"
                onClick={() => setActiveRoomDetail(null)}
                aria-label="Close details"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-card__body">
              {/* Telemetry Strip */}
              <div className="room-detail-strip">
                <div className="room-strip-cell">
                  <span className="strip-label">Energy Consumed Today</span>
                  <span className="strip-value tabular-nums font-semibold">
                    {activeRoomDetail.energyKwh.toFixed(1)} kWh
                  </span>
                  <span className="strip-sub">
                    Expected: {activeRoomDetail.baselineKwh.toFixed(1)} kWh
                  </span>
                </div>

                <div className="room-strip-cell">
                  <span className="strip-label">Live Occupancy Status</span>
                  <span className="strip-value tabular-nums font-semibold">
                    {activeRoomDetail.currentOccupancy} / {activeRoomDetail.capacity}
                  </span>
                  <span className="strip-sub">
                    {activeRoomDetail.isOccupied ? 'Space actively occupied' : 'Space confirmed vacant'}
                  </span>
                </div>

                <div className="room-strip-cell">
                  <span className="strip-label">Anomaly Status</span>
                  <div className="strip-value">
                    <span
                      className={`status-badge ${
                        activeRoomDetail.status === 'potential_waste'
                          ? 'status-badge--critical'
                          : activeRoomDetail.status === 'elevated'
                          ? 'status-badge--warning'
                          : 'status-badge--success'
                      }`}
                    >
                      {activeRoomDetail.statusLabel}
                    </span>
                  </div>
                  <span className="strip-sub">
                    Variance: {activeRoomDetail.variancePercent > 0 ? `+${activeRoomDetail.variancePercent}%` : `${activeRoomDetail.variancePercent}%`}
                  </span>
                </div>
              </div>

              {/* Operating Schedule & Location Specs */}
              <div className="room-schedule-box">
                <div className="room-schedule-box__header">
                  <Clock size={15} />
                  <span>Configured Operating Schedule</span>
                </div>
                <div className="room-schedule-box__content">
                  <strong>{activeRoomDetail.scheduleSummary}</strong>
                  <span className="schedule-state-tag">
                    {activeRoomDetail.scheduleStatus === 'in_schedule' ? 'Inside active schedule' : 'Outside operational hours'}
                  </span>
                </div>
                {(activeRoomDetail.ratedHvacKw != null ||
                  activeRoomDetail.ratedLightingKw != null ||
                  activeRoomDetail.ratedEquipmentKw != null) && (
                  <div style={{ fontSize: '0.78rem', opacity: 0.85, marginTop: '6px' }}>
                    Rated Loads: HVAC {activeRoomDetail.ratedHvacKw ?? 0} kW • Lighting{' '}
                    {activeRoomDetail.ratedLightingKw ?? 0} kW • Equipment{' '}
                    {activeRoomDetail.ratedEquipmentKw ?? 0} kW
                  </div>
                )}
              </div>

              {/* Connected Equipment List */}
              <div className="room-equipment-section">
                <div className="room-equipment-section__header">
                  <div className="eq-title-row">
                    <Cpu size={15} />
                    <h4>Approximate Equipment Inventory ({getEquipmentForRoom(activeRoomDetail.id).length})</h4>
                  </div>
                  <Link to="/equipment" className="view-equipment-link">
                    View in Inventory <ExternalLink size={12} />
                  </Link>
                </div>

                {equipmentLoading ? (
                  <div className="room-eq-list">
                    <div className="room-eq-item">
                      <Loader2 size={20} className="login-loading__spinner" />
                      <span>Loading equipment data...</span>
                    </div>
                  </div>
                ) : (
                  <div className="room-eq-list">
                    {getEquipmentForRoom(activeRoomDetail.id).map((eq) => (
                      <div key={eq.id} className="room-eq-item">
                        <div className="room-eq-info">
                          <span className="room-eq-name">{eq.name}</span>
                          <span className="room-eq-sub">
                            Rated: {eq.ratedPowerWatts}W &bull; {eq.operatingSchedule}
                          </span>
                        </div>
                        <div className="room-eq-state">
                          <span
                            className={`status-badge ${
                              eq.state === 'on'
                                ? 'status-badge--success'
                                : eq.state === 'standby'
                                ? 'status-badge--info'
                                : 'status-badge--secondary'
                            }`}
                          >
                            {eq.state.toUpperCase()}
                          </span>
                        </div>
                      </div>
                    ))}
                    {getEquipmentForRoom(activeRoomDetail.id).length === 0 && (
                      <div className="room-eq-item">
                        <span className="text-muted">No equipment data available</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Active Alerts for this Room */}
              {getAlertsForRoom(activeRoomDetail.id).length > 0 && (
                <div className="room-alerts-section">
                  <div className="room-alerts-section__header">
                    <AlertTriangle size={15} className="alert-icon-warning" />
                    <h4>Active Facility Inefficiency Flags</h4>
                  </div>
                  {getAlertsForRoom(activeRoomDetail.id).map((alt) => (
                    <div key={alt.id} className="room-alert-item">
                      <div className="room-alert-top">
                        <span className="room-alert-title">{alt.title}</span>
                        <span className="room-alert-time">{alt.detectedAt}</span>
                      </div>
                      <p className="room-alert-evidence">{alt.evidence}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-card__footer">
              <button
                className="btn-secondary"
                onClick={() => setActiveRoomDetail(null)}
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