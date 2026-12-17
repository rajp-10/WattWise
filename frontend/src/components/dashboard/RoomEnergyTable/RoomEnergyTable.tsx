import { useState } from 'react';
import type { RoomEnergyRow, RoomEnergyStatus } from '@/types';
import { ArrowUpDown, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import './RoomEnergyTable.css';

interface RoomEnergyTableProps {
  rooms: RoomEnergyRow[];
}

type SortField = 'name' | 'energyKwh' | 'variancePercent' | 'occupancyCount';
type SortOrder = 'asc' | 'desc';

export function RoomEnergyTable({ rooms }: RoomEnergyTableProps) {
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('energyKwh');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const filteredRooms = rooms.filter((r) => {
    if (filterStatus === 'all') return true;
    return r.status === filterStatus;
  });

  const sortedRooms = [...filteredRooms].sort((a, b) => {
    const modifier = sortOrder === 'asc' ? 1 : -1;
    if (sortField === 'name') {
      return a.name.localeCompare(b.name) * modifier;
    }
    return (a[sortField] - b[sortField]) * modifier;
  });

  const getStatusBadge = (status: RoomEnergyStatus, label: string) => {
    switch (status) {
      case 'potential_waste':
        return (
          <span className="status-badge status-badge--critical" title="High deviation outside scheduled hours">
            <AlertCircle size={12} strokeWidth={2.5} />
            {label}
          </span>
        );
      case 'elevated':
        return (
          <span className="status-badge status-badge--warning" title="Elevated draw requiring review">
            <Clock size={12} strokeWidth={2.5} />
            {label}
          </span>
        );
      case 'within_baseline':
      default:
        return (
          <span className="status-badge status-badge--success" title="Within simulated operational baseline bounds">
            <CheckCircle2 size={12} strokeWidth={2.5} />
            {label}
          </span>
        );
    }
  };

  return (
    <div className="room-table-card">
      <div className="room-table-card__header">
        <div className="room-table-card__title-group">
          <h3 className="room-table-card__title">Room-Wise Energy Consumption</h3>
          <p className="room-table-card__subtitle">
            Monitored spaces in CSIT-CY Department &bull; Energy consumption compared with expected baseline
          </p>
        </div>

        <div className="room-table-card__filter-group">
          <span className="room-table-card__filter-label">Filter:</span>
          <select
            className="room-table-card__select"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filter rooms by energy status"
          >
            <option value="all">All Rooms ({rooms.length})</option>
            <option value="potential_waste">Potential waste only</option>
            <option value="elevated">Possible inefficiency</option>
            <option value="within_baseline">Within baseline</option>
          </select>
        </div>
      </div>

      <div className="room-table-card__wrap">
        <table className="room-table">
          <thead>
            <tr>
              <th scope="col" onClick={() => handleSort('name')} className="room-table__sortable">
                <span className="room-table__th-content">
                  Room
                  <ArrowUpDown size={12} />
                </span>
              </th>
              <th scope="col" onClick={() => handleSort('occupancyCount')} className="room-table__sortable">
                <span className="room-table__th-content">
                  Occupancy Status
                  <ArrowUpDown size={12} />
                </span>
              </th>
              <th
                scope="col"
                onClick={() => handleSort('energyKwh')}
                className="room-table__sortable room-table__cell--numeric"
              >
                <span className="room-table__th-content room-table__th-content--right">
                  Energy Today (kWh)
                  <ArrowUpDown size={12} />
                </span>
              </th>
              <th scope="col" className="room-table__cell--numeric">
                Expected Baseline
              </th>
              <th
                scope="col"
                onClick={() => handleSort('variancePercent')}
                className="room-table__sortable room-table__cell--numeric"
              >
                <span className="room-table__th-content room-table__th-content--right">
                  Variance
                  <ArrowUpDown size={12} />
                </span>
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {sortedRooms.map((room) => {
              const isOverBaseline = room.variancePercent > 10;
              return (
                <tr key={room.id} className="room-table__row">
                  {/* Room name */}
                  <td className="room-table__cell-main">
                    <div className="room-name">{room.name}</div>
                    <div className="room-meta">
                      {[
                        room.type.replace('_', ' '),
                        room.zoneCode,
                        room.floorName || (room.floorNumber != null ? `Floor ${room.floorNumber}` : null),
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </div>
                  </td>

                  {/* Occupancy */}
                  <td>
                    <div className="occupancy-info">
                      <span className="occupancy-count tabular-nums">
                        {room.occupancyCount} / {room.capacity}
                      </span>
                      <span
                        className={`occupancy-tag ${room.isOccupied ? 'occupancy-tag--active' : 'occupancy-tag--vacant'}`}
                      >
                        {room.isOccupied ? 'In use' : 'Vacant'}
                      </span>
                    </div>
                    <div className="schedule-meta">
                      {room.scheduleStatus === 'outside_schedule'
                        ? 'Outside scheduled hours'
                        : 'Scheduled active'}
                    </div>
                  </td>

                  {/* Energy consumption */}
                  <td className="room-table__cell--numeric">
                    <span className="energy-val tabular-nums font-semibold">
                      {room.energyKwh.toFixed(1)}
                    </span>
                    <span className="energy-unit"> kWh</span>
                  </td>

                  {/* Expected baseline */}
                  <td className="room-table__cell--numeric">
                    <span className="energy-baseline tabular-nums">
                      {room.baselineKwh.toFixed(1)} kWh
                    </span>
                  </td>

                  {/* Variance */}
                  <td className="room-table__cell--numeric">
                    <span
                      className={`variance-val tabular-nums ${isOverBaseline ? 'variance-val--alert' : 'variance-val--normal'}`}
                    >
                      {room.variancePercent > 0 ? `+${room.variancePercent.toFixed(1)}%` : `${room.variancePercent.toFixed(1)}%`}
                    </span>
                  </td>

                  {/* Status */}
                  <td>
                    {getStatusBadge(room.status, room.statusLabel)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="room-table-card__footer">
        <span className="room-table-card__disclaimer">
          * Anomaly status indicates empirical deviation from simulated baseline models and does not constitute confirmed mechanical malfunction.
        </span>
      </div>
    </div>
  );
}

