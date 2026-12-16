import { useState, useMemo } from 'react';
import {
  Clock,
  Search,
  RotateCcw,
  Check,
  X,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { useSchedules, useUpdateSchedule, useResetSchedule, useRooms } from '@/hooks/useApi';
import type { OperatingScheduleItem, OperatingMode } from '@/types';
import './Schedules.css';

export function SchedulesPage() {
  const { data: schedulesRes, isLoading: schedulesLoading } = useSchedules();
  const { data: roomsRes } = useRooms();
  const updateScheduleMutation = useUpdateSchedule();
  const resetScheduleMutation = useResetSchedule();

  const schedules = schedulesRes?.data || [];
  const rooms = roomsRes?.data || [];
  const isBackendUnavailable = schedulesRes?.isUnavailable;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoom, setSelectedRoom] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Editing state
  const [editingSchedule, setEditingSchedule] = useState<OperatingScheduleItem | null>(null);
  const [formDays, setFormDays] = useState('Mon-Fri');
  const [formStartTime, setFormStartTime] = useState('08:00');
  const [formEndTime, setFormEndTime] = useState('18:00');
  const [formMode, setFormMode] = useState<OperatingMode>('active_session');
  const [formSetbackTemp, setFormSetbackTemp] = useState<number>(26);
  const [validationError, setValidationError] = useState('');
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  // Filtered schedules
  const filteredSchedules = useMemo(() => {
    return schedules.filter((item) => {
      // Search
      const matchesSearch =
        searchQuery === '' ||
        item.equipmentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.roomName.toLowerCase().includes(searchQuery.toLowerCase());

      // Room filter
      const matchesRoom = selectedRoom === 'all' || item.roomId === selectedRoom;

      // Category filter
      const matchesCategory =
        selectedCategory === 'all' || item.equipmentType === selectedCategory;

      return matchesSearch && matchesRoom && matchesCategory;
    });
  }, [schedules, searchQuery, selectedRoom, selectedCategory]);

  const handleOpenEdit = (schedule: OperatingScheduleItem) => {
    setEditingSchedule(schedule);
    setFormDays(schedule.operatingDays);
    setFormStartTime(schedule.startTime);
    setFormEndTime(schedule.endTime);
    setFormMode(schedule.operatingMode);
    setFormSetbackTemp(schedule.setbackTemperature || 26);
    setValidationError('');
    setShowSaveConfirm(false);
  };

  const handleValidateAndPrompt = () => {
    setValidationError('');

    // Time validation
    if (!formStartTime || !formEndTime) {
      setValidationError('Start time and end time are required.');
      return;
    }

    if (formStartTime >= formEndTime && !(formStartTime === '00:00' && formEndTime === '23:59')) {
      setValidationError('Start time must be earlier than end time.');
      return;
    }

    setShowSaveConfirm(true);
  };

  const handleExecuteSave = () => {
    if (!editingSchedule) return;

    const modeLabels: Record<OperatingMode, string> = {
      active_session: 'Active Session / Standard',
      auto_sleep: 'Auto-Sleep / Power Management',
      continuous_storage: '24/7 Continuous Storage',
      continuous_vent: 'Continuous Ventilation During Sessions',
      thermostat_setback: `Thermostat Setback (${formSetbackTemp}°C idle)`,
      event_reservation: 'Event Reservation Automated Lock',
      schedule_linked: 'Schedule-Linked Lighting',
      timed_ventilation: 'Timed Ventilation Draft',
    };

    updateScheduleMutation.mutate({
      id: editingSchedule.id,
      updates: {
        operatingDays: formDays,
        startTime: formStartTime,
        endTime: formEndTime,
        operatingMode: formMode,
        operatingModeLabel: modeLabels[formMode],
        setbackTemperature: formMode === 'thermostat_setback' ? formSetbackTemp : undefined,
      },
    });

    setFeedbackToast(`Operating schedule updated for "${editingSchedule.equipmentName}".`);
    setTimeout(() => setFeedbackToast(null), 4000);
    setEditingSchedule(null);
    setShowSaveConfirm(false);
  };

  const handleResetToBaseline = () => {
    if (!editingSchedule) return;
    resetScheduleMutation.mutate(editingSchedule.id);
    setFeedbackToast(`Schedule reset to baseline for "${editingSchedule.equipmentName}".`);
    setTimeout(() => setFeedbackToast(null), 4000);
    setEditingSchedule(null);
  };

  return (
    <div className="schedules-page">
      {/* Header */}
      <div className="schedules-header">
        <div>
          <div className="schedules-header__title-row">
            <h2 className="schedules-header__title">Operating Schedules</h2>
          </div>
          <p className="schedules-header__subtitle">
            Configure simulated equipment operating profiles &amp; setback parameters &bull; CSIT-CY Department
          </p>
        </div>

        <div className="schedule-scope-chip">
          <Clock size={14} />
          <span>8 Monitored Equipment Schedules</span>
        </div>
      </div>

      {/* Backend Unavailable Banner */}
      {isBackendUnavailable && !schedulesLoading && (
        <div className="backend-unavailable-banner" role="status">
          <AlertTriangle size={16} />
          <span>Backend unavailable — displaying empty state. Configure VITE_API_BASE_URL to connect.</span>
        </div>
      )}

      {/* Safety & Integration Notice */}
      <div className="schedules-notice">
        <AlertTriangle size={16} className="schedules-notice__icon" />
        <span className="schedules-notice__text">
          <strong>Operating Schedule Safety &amp; Integration Governance:</strong> Schedule configurations target integration-ready BACnet/Modbus gateway interfaces. Laboratory refrigeration, specimen cold storage and emergency ventilation maintain continuous operating constraints requiring signed protocol verification.
        </span>
      </div>

      {/* Toolbar / Filters */}
      <div className="schedules-controls">
        <div className="search-box">
          <Search size={15} className="search-box__icon" />
          <input
            type="text"
            className="search-box__input"
            placeholder="Search equipment or room..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search schedules"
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
          {/* Room */}
          <div className="filter-item">
            <label htmlFor="sched-room-select" className="filter-label">Room:</label>
            <select
              id="sched-room-select"
              className="filter-select"
              value={selectedRoom}
              onChange={(e) => setSelectedRoom(e.target.value)}
            >
              <option value="all">All Rooms</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {/* Category */}
          <div className="filter-item">
            <label htmlFor="sched-cat-select" className="filter-label">Category:</label>
            <select
              id="sched-cat-select"
              className="filter-select"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
            >
              <option value="all">All Categories</option>
              <option value="ac">Air Conditioning</option>
              <option value="computer">Computers</option>
              <option value="lab_equipment">Laboratory Equipment</option>
              <option value="projector">AV / Interactive</option>
              <option value="fan">Ventilation</option>
              <option value="light">Lighting</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>
      </div>

      {/* Feedback Toast */}
      {feedbackToast && (
        <div className="operation-toast" role="status">
          <CheckCircle2 size={14} />
          <span>{feedbackToast}</span>
        </div>
      )}

      {/* Schedules Table */}
      <div className="schedules-table-card">
        <div className="schedules-table-wrap">
          <table className="schedules-table">
            <thead>
              <tr>
                <th scope="col">Room</th>
                <th scope="col">Equipment / Asset</th>
                <th scope="col">Operating Days</th>
                <th scope="col" className="text-center">Hours (Start - End)</th>
                <th scope="col">Operating Mode</th>
                <th scope="col">Status</th>
                <th scope="col">Last Modified</th>
                <th scope="col" className="text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {schedulesLoading ? (
                <tr>
                  <td colSpan={8} className="schedules-table__empty">
                    <div className="login-loading__spinner" style={{width: 24, height: 24}} />
                    Loading schedule data...
                  </td>
                </tr>
              ) : filteredSchedules.length === 0 ? (
                <tr>
                  <td colSpan={8} className="schedules-table__empty">
                    No operating schedules match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredSchedules.map((item) => (
                  <tr key={item.id} className="schedules-table__row">
                    {/* Room */}
                    <td>
                      <div className="sched-room-name">{item.roomName}</div>
                    </td>

                    {/* Equipment */}
                    <td>
                      <div className="sched-eq-name">{item.equipmentName}</div>
                      <div className="sched-eq-type">{item.equipmentType.replace('_', ' ')}</div>
                    </td>

                    {/* Days */}
                    <td>
                      <span className="sched-days-tag">{item.operatingDays}</span>
                    </td>

                    {/* Hours */}
                    <td className="text-center tabular-nums">
                      <span className="sched-time-range">
                        {item.startTime} — {item.endTime}
                      </span>
                    </td>

                    {/* Mode */}
                    <td>
                      <span className="sched-mode-label">{item.operatingModeLabel}</span>
                      {item.isCriticalLifeSafety && (
                        <span className="critical-safety-pill">Critical Storage</span>
                      )}
                    </td>

                    {/* Status */}
                    <td>
                      <span
                        className={`status-badge ${
                          item.status === 'modified'
                            ? 'status-badge--info'
                            : 'status-badge--secondary'
                        }`}
                      >
                        {item.status.toUpperCase()}
                      </span>
                    </td>

                    {/* Last Modified */}
                    <td>
                      <span className="sched-modified-text">{item.lastModified}</span>
                    </td>

                    {/* Action */}
                    <td className="text-center">
                      <button
                        className="btn-table-action"
                        onClick={() => handleOpenEdit(item)}
                        title="Edit operating schedule parameters"
                      >
                        Edit Schedule
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Schedule Edit Modal */}
      {editingSchedule && (
        <div className="modal-backdrop" onClick={() => setEditingSchedule(null)}>
          <div className="modal-card modal-card--sched" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__header">
              <div>
                <h3 className="modal-card__title">
                  Edit Operating Schedule — {editingSchedule.equipmentName}
                </h3>
                <span className="modal-card__code">
                  Room: {editingSchedule.roomName} &bull; Type: {editingSchedule.equipmentType.replace('_', ' ')}
                </span>
              </div>
              <button
                className="modal-card__close"
                onClick={() => setEditingSchedule(null)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-card__body">
              {editingSchedule.isCriticalLifeSafety && (
                <div className="critical-warning-box">
                  <AlertTriangle size={16} className="critical-warning-box__icon" />
                  <div>
                    <strong>Critical Life-Safety / Specimen Integrity Constraint:</strong>
                    <p>
                      This equipment provides continuous cooling for scientific research specimens. Continuous 24/7 power must be preserved. Schedule modifications require signed lab protocol verification and BACnet/Modbus gateway coordination.
                    </p>
                  </div>
                </div>
              )}

              {validationError && (
                <div className="modal-error-box" role="alert">
                  <AlertTriangle size={14} />
                  <span>{validationError}</span>
                </div>
              )}

              {!showSaveConfirm ? (
                <div className="sched-edit-form">
                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="form-days-select" className="form-label">
                        Operating Days:
                      </label>
                      <select
                        id="form-days-select"
                        className="form-select"
                        value={formDays}
                        onChange={(e) => setFormDays(e.target.value)}
                        disabled={editingSchedule.isCriticalLifeSafety}
                      >
                        <option value="Mon-Fri">Mon-Fri (Standard Weekday)</option>
                        <option value="Mon-Sat">Mon-Sat (Extended Academic)</option>
                        <option value="Daily">Daily (7 Days / Continuous)</option>
                        <option value="Event-Linked">Event-Linked (On Demand)</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label htmlFor="form-mode-select" className="form-label">
                        Operating Mode:
                      </label>
                      <select
                        id="form-mode-select"
                        className="form-select"
                        value={formMode}
                        onChange={(e) => setFormMode(e.target.value as OperatingMode)}
                        disabled={editingSchedule.isCriticalLifeSafety}
                      >
                        <option value="active_session">Active Session / Standard Power</option>
                        <option value="auto_sleep">Auto-Sleep / Power Management</option>
                        <option value="thermostat_setback">Thermostat Setback Control</option>
                        <option value="continuous_storage">24/7 Continuous Storage</option>
                        <option value="continuous_vent">Continuous Ventilation During Sessions</option>
                        <option value="schedule_linked">Schedule-Linked Lighting</option>
                        <option value="event_reservation">Event Reservation Automated Lock</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="form-start-time" className="form-label">
                        Start Time (HH:mm):
                      </label>
                      <input
                        id="form-start-time"
                        type="time"
                        className="form-input"
                        value={formStartTime}
                        onChange={(e) => setFormStartTime(e.target.value)}
                        disabled={editingSchedule.isCriticalLifeSafety}
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="form-end-time" className="form-label">
                        End Time (HH:mm):
                      </label>
                      <input
                        id="form-end-time"
                        type="time"
                        className="form-input"
                        value={formEndTime}
                        onChange={(e) => setFormEndTime(e.target.value)}
                        disabled={editingSchedule.isCriticalLifeSafety}
                      />
                    </div>
                  </div>

                  {formMode === 'thermostat_setback' && (
                    <div className="form-group">
                      <label htmlFor="form-setback-temp" className="form-label">
                        Unoccupied Thermostat Setback (°C):
                      </label>
                      <input
                        id="form-setback-temp"
                        type="number"
                        min={24}
                        max={30}
                        className="form-input form-input--number"
                        value={formSetbackTemp}
                        onChange={(e) => setFormSetbackTemp(Number(e.target.value))}
                      />
                      <span className="form-help-text">
                        Standard setback raises cooling setpoint during vacancy to prevent unnecessary refrigeration cycling.
                      </span>
                    </div>
                  )}

                  <div className="sched-integration-notice">
                    <p>
                      Schedule configurations are recorded in the system audit trail and target integration-ready BACnet/Modbus gateway interfaces for facilities team deployment.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="sched-confirm-box">
                  <h4 className="sched-confirm-title">Confirm Operating Schedule Adjustment</h4>
                  <p className="sched-confirm-desc">
                    You are configuring simulated operating parameters for{' '}
                    <strong>{editingSchedule.equipmentName}</strong> ({editingSchedule.roomName}):
                  </p>

                  <div className="confirm-summary-card">
                    <div className="confirm-summary-row">
                      <span>Operating Days:</span>
                      <strong>{formDays}</strong>
                    </div>
                    <div className="confirm-summary-row">
                      <span>Operating Window:</span>
                      <strong>{formStartTime} &mdash; {formEndTime}</strong>
                    </div>
                    <div className="confirm-summary-row">
                      <span>Operating Mode:</span>
                      <strong>{formMode.replace('_', ' ').toUpperCase()}</strong>
                    </div>
                    {formMode === 'thermostat_setback' && (
                      <div className="confirm-summary-row">
                        <span>Setback Temperature:</span>
                        <strong>{formSetbackTemp}°C</strong>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="modal-card__footer">
              <div className="modal-footer-left">
                {editingSchedule.status === 'modified' && (
                  <button
                    className="btn-reset-baseline"
                    onClick={handleResetToBaseline}
                    title="Restore original baseline schedule"
                  >
                    <RotateCcw size={13} />
                    <span>Reset to Baseline</span>
                  </button>
                )}
              </div>

              <div className="modal-footer-right">
                <button
                  className="btn-secondary"
                  onClick={() => {
                    if (showSaveConfirm) {
                      setShowSaveConfirm(false);
                    } else {
                      setEditingSchedule(null);
                    }
                  }}
                >
                  {showSaveConfirm ? 'Back to Edit' : 'Cancel'}
                </button>

                {!showSaveConfirm ? (
                  <button
                    className="btn-action-primary"
                    onClick={handleValidateAndPrompt}
                    disabled={editingSchedule.isCriticalLifeSafety}
                  >
                    Review &amp; Save Schedule
                  </button>
                ) : (
                  <button
                    className="btn-action-primary"
                    onClick={handleExecuteSave}
                  >
                    <Check size={14} />
                    <span>Confirm &amp; Save Schedule</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}