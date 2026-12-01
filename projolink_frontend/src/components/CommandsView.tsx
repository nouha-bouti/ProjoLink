import React, { useMemo, useRef, useState } from 'react';
import {
  RotateCcw,
  Globe,
  Monitor,
  Power,
  Wifi,
  Lock,
  ShieldAlert,
  Check,
  X,
} from 'lucide-react';
import { CommandActionType, CommandLogItem, Room } from '../types';

interface CommandsViewProps {
  rooms: Room[];
  commandLog: CommandLogItem[];
  onRunCommand: (
    rooms: string[],
    action: CommandActionType,
    overrideReason?: string
  ) => void;
}

export const CommandsView: React.FC<CommandsViewProps> = ({
  rooms,
  commandLog,
  onRunCommand,
}) => {
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>(['S12']);
  const [overrideModalAction, setOverrideModalAction] = useState<CommandActionType | null>(null);
  // After "Run", scroll to the command log so the new line (sent → confirmed/failed) is visible.
  const logRef = useRef<HTMLDivElement>(null);
  const showLog = () =>
    window.setTimeout(() => logRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  const [overrideReason, setOverrideReason] = useState('');

  const selectedRooms = useMemo(
    () => rooms.filter((r) => selectedRoomIds.includes(r.id)),
    [rooms, selectedRoomIds]
  );

  const liveSelectedRooms = useMemo(
    () => selectedRooms.filter((r) => r.leds.session === 'active'),
    [selectedRooms]
  );

  const hasLiveSessionSelected = liveSelectedRooms.length > 0;

  const toggleRoom = (id: string) => {
    setSelectedRoomIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const actions: {
    id: CommandActionType;
    label: string;
    desc: string;
    destructive: boolean;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'restart_service',
      label: 'Restart service',
      desc: 'Restarts the projection casting daemon without rebooting Linux.',
      destructive: true,
      icon: <RotateCcw className="w-5 h-5" strokeWidth={1.5} />,
    },
    {
      id: 'retest_internet',
      label: 'Re-run Internet test',
      desc: 'Probes campus DNS and gateway uplink latency immediately.',
      destructive: false,
      icon: <Globe className="w-5 h-5" strokeWidth={1.5} />,
    },
    {
      id: 'retest_projector',
      label: 'Re-test projector',
      desc: 'Queries PJLink power & input status on local room link.',
      destructive: false,
      icon: <Monitor className="w-5 h-5" strokeWidth={1.5} />,
    },
    {
      id: 'reboot_gateway',
      label: 'Reboot gateway',
      desc: 'Full hardware power-cycle (~35 s reconnect window).',
      destructive: true,
      icon: <Power className="w-5 h-5" strokeWidth={1.5} />,
    },
    {
      id: 'reconnect_mqtt',
      label: 'Reconnect MQTT',
      desc: 'Re-establishes TLS broker session while keeping Wi-Fi up.',
      destructive: false,
      icon: <Wifi className="w-5 h-5" strokeWidth={1.5} />,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
          Remote commands
        </h1>
        <p className="text-xs sm:text-sm text-[#8a8d93] mt-0.5">
          Dispatch safe actions to one or multiple rooms · live sessions are protected automatically
        </p>
      </div>

      {/* Multi-room Selector */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0b0b0c] dark:text-white">
              Target rooms ({selectedRoomIds.length} selected)
            </h2>
            <p className="text-xs text-[#8a8d93]">
              Select several rooms to apply the same action in parallel
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSelectedRoomIds(
                  rooms
                    .filter(
                      (r) =>
                        r.leds.gateway === 'fault' ||
                        r.leds.internet === 'fault' ||
                        r.leds.projector === 'fault'
                    )
                    .map((r) => r.id)
                )
              }
              className="px-3 py-1.5 rounded-full bg-[#C8102E]/10 text-[#C8102E] text-xs font-semibold hover:bg-[#C8102E]/20 transition-colors cursor-pointer"
            >
              Select faulty ({rooms.filter((r) => r.leds.gateway === 'fault' || r.leds.internet === 'fault' || r.leds.projector === 'fault').length})
            </button>
            <button
              type="button"
              onClick={() =>
                setSelectedRoomIds(rooms.filter((r) => r.building === 'S').map((r) => r.id))
              }
              className="px-3 py-1.5 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold text-[#0b0b0c] dark:text-white cursor-pointer"
            >
              Building S
            </button>
            <button
              type="button"
              onClick={() => setSelectedRoomIds([])}
              className="px-3 py-1.5 rounded-full text-xs font-medium text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto pt-1">
          {rooms.map((r) => {
            const active = selectedRoomIds.includes(r.id);
            const live = r.leds.session === 'active';
            const faulty =
              r.leds.gateway === 'fault' ||
              r.leds.internet === 'fault' ||
              r.leds.projector === 'fault';

            return (
              <button
                key={r.id}
                type="button"
                onClick={() => toggleRoom(r.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] border-transparent'
                    : faulty
                    ? 'border-[#C8102E] text-[#C8102E] bg-white dark:bg-[#151517]'
                    : 'border-[#0b0b0c]/12 dark:border-[#232326] text-[#0b0b0c] dark:text-white hover:border-[#0b0b0c]/40'
                }`}
              >
                <span className="tabular-nums">{r.id}</span>
                {live && <Lock className="w-3 h-3 opacity-70" strokeWidth={1.5} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Actions Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {actions.map((act) => {
          const isBlocked = act.destructive && hasLiveSessionSelected;
          const noRooms = selectedRoomIds.length === 0;

          return (
            <div
              key={act.id}
              className={`rounded-[24px] p-5 border flex flex-col justify-between min-h-[175px] transition-all ${
                isBlocked
                  ? 'bg-[#EFEFF0] dark:bg-[#151517]/60 border-[#0b0b0c]/10 dark:border-[#232326] text-[#8a8d93]'
                  : 'bg-white dark:bg-[#151517] border-[#0b0b0c]/6 dark:border-[#232326]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span
                    className={
                      isBlocked ? 'text-[#8a8d93]' : 'text-[#0b0b0c] dark:text-white'
                    }
                  >
                    {act.icon}
                  </span>
                  {isBlocked && <Lock className="w-4 h-4 text-[#8a8d93]" strokeWidth={1.5} />}
                </div>
                <h3
                  className={`mt-3 font-display text-base font-semibold ${
                    isBlocked ? 'text-[#8a8d93]' : 'text-[#0b0b0c] dark:text-white'
                  }`}
                >
                  {act.label}
                </h3>
                <p className="mt-1.5 text-xs text-[#8a8d93] leading-relaxed">
                  {act.desc}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-[#0b0b0c]/6 dark:border-[#232326]">
                {isBlocked ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[#8a8d93]">
                      Blocked: presentation in progress
                    </div>
                    <button
                      type="button"
                      onClick={() => setOverrideModalAction(act.id)}
                      className="text-[11px] font-semibold text-[#C8102E] hover:underline cursor-pointer"
                    >
                      Override (admin)
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={noRooms}
                    onClick={() => {
                      onRunCommand(selectedRoomIds, act.id);
                      showLog();
                    }}
                    className="w-full py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer disabled:cursor-not-allowed"
                  >
                    Run on {selectedRoomIds.length || 0} room{selectedRoomIds.length === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Command Log */}
      <div ref={logRef} className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#0b0b0c]/6 dark:border-[#232326] flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
            Command log
          </h2>
          <span className="text-xs text-[#8a8d93]">{commandLog.length} recent dispatches</span>
        </div>

        <div className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326]">
          {commandLog.map((cmd) => (
            <div
              key={cmd.id}
              className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
            >
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-mono text-xs text-[#8a8d93] tabular-nums">
                  {cmd.timestamp}
                </span>
                <span className="font-semibold text-[#0b0b0c] dark:text-white">
                  {cmd.actionLabel}
                </span>
                <span className="font-mono text-xs text-[#0b0b0c] dark:text-white bg-[#EFEFF0] dark:bg-[#0b0b0c] px-2.5 py-0.5 rounded-full">
                  {cmd.rooms.join(', ')}
                </span>
                {cmd.overrideUsed && (
                  <span className="text-[11px] font-semibold text-[#C8102E]">
                    Admin override
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                {cmd.detail && (
                  <span className="font-mono text-[11px] text-[#8a8d93]">{cmd.detail}</span>
                )}
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    cmd.status === 'confirmed'
                      ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                      : cmd.status === 'failed'
                      ? 'bg-[#C8102E]/12 text-[#C8102E]'
                      : 'bg-[#EFEFF0] dark:bg-[#232326] text-[#8a8d93]'
                  }`}
                >
                  {cmd.status === 'confirmed' && <Check className="w-3 h-3" strokeWidth={1.75} />}
                  {cmd.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Admin Override Confirmation Modal */}
      {overrideModalAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b0b0c]/50 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-[24px] bg-white dark:bg-[#151517] border border-[#C8102E]/40 p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[#C8102E]">
                <ShieldAlert className="w-5 h-5" strokeWidth={1.5} />
                <h3 className="font-display text-lg font-semibold">
                  Confirm admin override
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOverrideModalAction(null)}
                className="h-8 w-8 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-[#8a8d93] leading-relaxed">
              Live presentation active in{' '}
              <span className="font-semibold text-[#0b0b0c] dark:text-white">
                {liveSelectedRooms.map((r) => r.id).join(', ')}
              </span>
              . Overriding will interrupt the projected image and be recorded in the audit log.
            </p>

            <div>
              <label className="text-xs font-medium text-[#8a8d93]">
                Reason for audit log
              </label>
              <input
                type="text"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="e.g. Teacher confirmed frozen HDMI screen"
                className="mt-1.5 w-full h-10 px-4 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs text-[#0b0b0c] dark:text-white focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOverrideModalAction(null)}
                className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onRunCommand(
                    selectedRoomIds,
                    overrideModalAction,
                    overrideReason.trim() || 'Admin emergency override'
                  );
                  setOverrideReason('');
                  setOverrideModalAction(null);
                  showLog();
                }}
                className="px-4 py-2 rounded-full bg-[#C8102E] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                Confirm override
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};