import React, { useMemo, useState } from 'react';
import {
  Search,
  MoreHorizontal,
  Lock,
  List,
  Map as MapIcon,
  ChevronDown,
  QrCode,
  Activity,
  RotateCcw,
} from 'lucide-react';
import { BuildingId, CommandActionType, Room } from '../types';
import { LedStrip } from './LedStrip';

interface RoomsViewProps {
  rooms: Room[];
  onSelectRoom: (roomId: string) => void;
  onRunCommand: (rooms: string[], action: CommandActionType) => void;
  onOpenTeacherView: (roomId: string) => void;
  brokerOffline: boolean;
}

type SavedFilter = 'all' | 'faulty' | 'live' | 'wifi' | 'ethernet';

export const RoomsView: React.FC<RoomsViewProps> = ({
  rooms,
  onSelectRoom,
  onRunCommand,
  onOpenTeacherView,
  brokerOffline,
}) => {
  const [viewMode, setViewMode] = useState<'list' | 'floorplan'>('list');
  const [search, setSearch] = useState('');
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Floor plan states
  const [activeBuilding, setActiveBuilding] = useState<BuildingId>('S');
  const [activeFloor, setActiveFloor] = useState<number>(1);
  const [hoveredRoom, setHoveredRoom] = useState<Room | null>(null);

  const isFaulty = (r: Room) =>
    r.leds.gateway === 'fault' || r.leds.internet === 'fault' || r.leds.projector === 'fault';

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((r) => {
      if (q) {
        const hay = `${r.id} ${r.buildingName} ${r.projectorModel} ${r.gatewayVersion}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (savedFilter === 'faulty' && !isFaulty(r)) return false;
      if (savedFilter === 'live' && r.leds.session !== 'active') return false;
      if (savedFilter === 'wifi' && r.connectionMode !== 'Wi-Fi client') return false;
      if (savedFilter === 'ethernet' && r.connectionMode !== 'Ethernet') return false;
      return true;
    });
  }, [rooms, search, savedFilter]);

  const floorRooms = useMemo(() => {
    return filteredRooms.filter(
      (r) => r.building === activeBuilding && r.floor === activeFloor
    );
  }, [filteredRooms, activeBuilding, activeFloor]);

  const buildingAvailableFloors = useMemo(() => {
    const set = new Set(rooms.filter((r) => r.building === activeBuilding).map((r) => r.floor));
    return Array.from(set).sort((a, b) => b - a);
  }, [rooms, activeBuilding]);

  const savedFilterLabels: Record<SavedFilter, string> = {
    all: `Saved filters: All rooms (${rooms.length})`,
    faulty: 'Faulty rooms only',
    live: 'Live sessions active',
    wifi: 'Wi-Fi client projectors',
    ethernet: 'Ethernet PJLink rooms',
  };

  return (
    <div className="space-y-5">
      {/* Header & View Switch */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
            Rooms directory
          </h1>
          <p className="text-xs sm:text-sm text-[#8a8d93] mt-0.5">
            {filteredRooms.length} classrooms shown · switch between tabular list and floor plan
          </p>
        </div>

        {/* List | Floor plan segmented switch */}
        <div className="inline-flex items-center p-1 rounded-full bg-white dark:bg-[#151517] border border-[#0b0b0c]/8 dark:border-[#232326] self-start">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'list'
                ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
            }`}
          >
            <List className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>List</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('floorplan')}
            className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'floorplan'
                ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Floor plan</span>
          </button>
        </div>
      </div>

      {/* Search + Saved Filters Bar */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-3.5 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-[#8a8d93] absolute left-3.5 top-1/2 -translate-y-1/2"
            strokeWidth={1.5}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by room (S12), building, projector model, or firmware..."
            className="w-full h-10 pl-10 pr-4 rounded-full bg-[#EFEFF0]/70 dark:bg-[#0b0b0c] text-sm text-[#0b0b0c] dark:text-white placeholder:text-[#8a8d93] focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
          />
        </div>

        <div className="relative shrink-0">
          <select
            aria-label="Saved filters"
            value={savedFilter}
            onChange={(e) => setSavedFilter(e.target.value as SavedFilter)}
            className="appearance-none h-10 pl-4 pr-9 rounded-full bg-[#EFEFF0]/70 dark:bg-[#0b0b0c] text-xs font-semibold text-[#0b0b0c] dark:text-white border border-transparent focus:border-[#0b0b0c] dark:focus:border-white focus:outline-none cursor-pointer"
          >
            {(Object.keys(savedFilterLabels) as SavedFilter[]).map((key) => (
              <option key={key} value={key}>
                {savedFilterLabels[key]}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-3.5 h-3.5 text-[#8a8d93] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2"
            strokeWidth={1.5}
          />
        </div>
      </div>

      {/* View Content */}
      {viewMode === 'list' ? (
        <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] overflow-visible">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#0b0b0c]/8 dark:border-[#232326] text-[11px] font-semibold text-[#8a8d93]">
                  <th className="py-3.5 px-5">Room</th>
                  <th className="py-3.5 px-4">Building</th>
                  <th className="py-3.5 px-4">Projector</th>
                  <th className="py-3.5 px-4">Gateway</th>
                  <th className="py-3.5 px-4">Last heartbeat</th>
                  <th className="py-3.5 px-4">4-LED state</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326] text-sm">
                {filteredRooms.map((room) => {
                  const faulty = isFaulty(room);
                  const live = room.leds.session === 'active';
                  return (
                    <tr
                      key={room.id}
                      onClick={() => onSelectRoom(room.id)}
                      className={`group transition-colors cursor-pointer ${
                        faulty && !brokerOffline
                          ? 'bg-[#C8102E]/[0.03] hover:bg-[#C8102E]/[0.07]'
                          : 'hover:bg-[#EFEFF0]/60 dark:hover:bg-[#0b0b0c]/50'
                      }`}
                    >
                      <td className="py-3 px-5">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`font-display text-lg font-bold tabular-nums ${
                              faulty && !brokerOffline
                                ? 'text-[#C8102E]'
                                : 'text-[#0b0b0c] dark:text-white'
                            }`}
                          >
                            {room.id}
                          </span>
                          {live && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#8a8d93]">
                              <Lock className="w-3 h-3" strokeWidth={1.5} />
                              In session
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#0b0b0c] dark:text-white/90">
                        {room.buildingName} · F{room.floor}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#8a8d93]">
                        {room.projectorModel}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#8a8d93]">
                        {room.gatewayVersion}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#0b0b0c] dark:text-white tabular-nums">
                        {brokerOffline ? 'Paused' : `${room.lastHeartbeatSec} s ago`}
                      </td>
                      <td className="py-3 px-4">
                        <LedStrip leds={room.leds} size="sm" brokerOffline={brokerOffline} />
                      </td>
                      <td
                        className="py-3 px-5 text-right relative"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          aria-label={`Actions for ${room.id}`}
                          onClick={() =>
                            setOpenMenuId((cur) => (cur === room.id ? null : room.id))
                          }
                          className="h-8 w-8 rounded-full inline-flex items-center justify-center text-[#8a8d93] hover:bg-[#EFEFF0] dark:hover:bg-[#232326] hover:text-[#0b0b0c] dark:hover:text-white transition-colors cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" strokeWidth={1.5} />
                        </button>

                        {openMenuId === room.id && (
                          <div className="absolute right-5 top-11 z-30 w-48 rounded-2xl bg-white dark:bg-[#1a1a1d] border border-[#0b0b0c]/10 dark:border-[#232326] shadow-xl p-1.5 text-left">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onSelectRoom(room.id);
                              }}
                              className="w-full px-3 py-2 rounded-xl text-xs font-medium text-[#0b0b0c] dark:text-white hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center gap-2 cursor-pointer"
                            >
                              <Activity className="w-3.5 h-3.5" strokeWidth={1.5} />
                              Open room detail
                            </button>
                            <button
                              type="button"
                              disabled={live}
                              onClick={() => {
                                setOpenMenuId(null);
                                onRunCommand([room.id], 'restart_service');
                              }}
                              className="w-full px-3 py-2 rounded-xl text-xs font-medium text-[#0b0b0c] dark:text-white hover:bg-[#EFEFF0] dark:hover:bg-[#232326] disabled:opacity-40 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                              {live ? 'Restart blocked' : 'Restart service'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onOpenTeacherView(room.id);
                              }}
                              className="w-full px-3 py-2 rounded-xl text-xs font-medium text-[#0b0b0c] dark:text-white hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center gap-2 cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" strokeWidth={1.5} />
                              Teacher QR view
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Floor Plan View */
        <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6 space-y-5">
          {/* Building selector pills */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center p-1 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c]">
              {(['S', 'A', 'B', 'C'] as BuildingId[]).map((b) => {
                const bFaults = rooms.filter((r) => r.building === b && isFaulty(r)).length;
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      setActiveBuilding(b);
                      const floors = rooms
                        .filter((r) => r.building === b)
                        .map((r) => r.floor);
                      if (!floors.includes(activeFloor)) {
                        setActiveFloor(floors[0] ?? 0);
                      }
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                      activeBuilding === b
                        ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                        : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                    }`}
                  >
                    <span>Building {b}</span>
                    {bFaults > 0 && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#C8102E]" />
                    )}
                  </button>
                );
              })}
            </div>

            <span className="text-xs text-[#8a8d93]">
              Hover any room for live 4-LED state · Click to open
            </span>
          </div>

          <div className="flex flex-col md:flex-row gap-5 items-stretch">
            {/* Vertical Floor Pill Selector */}
            <div className="flex md:flex-col items-center justify-center gap-2 p-2 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] self-start">
              {buildingAvailableFloors.map((fl) => (
                <button
                  key={fl}
                  type="button"
                  onClick={() => setActiveFloor(fl)}
                  className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeFloor === fl
                      ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                      : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                  }`}
                >
                  Floor {fl}
                </button>
              ))}
            </div>

            {/* Abstract Building Outline Canvas */}
            <div className="relative flex-1 min-h-[380px] rounded-[20px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c] border border-dashed border-[#0b0b0c]/15 dark:border-[#232326] p-6 overflow-hidden">
              {/* Architectural corridor reference line */}
              <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-8 rounded-full bg-[#0b0b0c]/[0.03] dark:bg-white/[0.03] pointer-events-none flex items-center justify-center">
                <span className="font-mono text-[10px] tracking-widest text-[#8a8d93]/70">
                  CORRIDOR · BLDG {activeBuilding} · FLOOR {activeFloor}
                </span>
              </div>

              {floorRooms.map((room) => {
                const faulty = isFaulty(room);
                const live = room.leds.session === 'active';
                return (
                  <button
                    key={room.id}
                    type="button"
                    onMouseEnter={() => setHoveredRoom(room)}
                    onMouseLeave={() => setHoveredRoom((cur) => (cur?.id === room.id ? null : cur))}
                    onClick={() => onSelectRoom(room.id)}
                    style={{
                      left: `${room.mapPos.x}%`,
                      top: `${room.mapPos.y}%`,
                      width: `${room.mapPos.w}%`,
                      height: `${room.mapPos.h}%`,
                    }}
                    className={`absolute rounded-[18px] p-3 flex flex-col justify-between text-left transition-all cursor-pointer ${
                      brokerOffline
                        ? 'bg-hatched-steel opacity-65 border border-[#8a8d93]/40'
                        : faulty
                        ? 'bg-white dark:bg-[#151517] border-2 border-[#C8102E] shadow-[0_12px_28px_-12px_rgba(200,16,46,0.45)]'
                        : 'bg-white dark:bg-[#151517] border border-[#0b0b0c]/12 dark:border-[#232326] hover:border-[#0b0b0c] dark:hover:border-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`font-display text-lg sm:text-xl font-bold tabular-nums ${
                          faulty && !brokerOffline
                            ? 'text-[#C8102E]'
                            : 'text-[#0b0b0c] dark:text-white'
                        }`}
                      >
                        {room.id}
                      </span>
                      {live && <Lock className="w-3 h-3 text-[#8a8d93]" strokeWidth={1.5} />}
                    </div>
                    <LedStrip leds={room.leds} size="xs" brokerOffline={brokerOffline} />
                  </button>
                );
              })}

              {/* Hover Mini Card */}
              {hoveredRoom && (
                <div className="pointer-events-none absolute bottom-4 right-4 z-20 w-64 rounded-[18px] bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] p-4 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-lg font-bold tabular-nums">
                      {hoveredRoom.id}
                    </span>
                    <span className="font-mono text-[11px] opacity-70">
                      {hoveredRoom.projectorModel}
                    </span>
                  </div>
                  <div className="mt-3">
                    <LedStrip
                      leds={hoveredRoom.leds}
                      size="sm"
                      showLabels
                      inverted
                      brokerOffline={brokerOffline}
                    />
                  </div>
                  <p className="mt-3 text-[11px] opacity-80 leading-snug">
                    {hoveredRoom.diagnosisHeadline}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};