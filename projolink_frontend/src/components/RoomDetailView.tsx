import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  Terminal,
  QrCode,
  Play,
  RotateCcw,
  X,
  Check,
  AlertCircle,
  Wifi,
  Activity,
  Monitor,
  Globe,
} from 'lucide-react';
import { CommandActionType, CommandLogItem, Room } from '../types';

const COMMAND_LABELS: Record<CommandActionType, string> = {
  restart_service: 'Restart service',
  retest_internet: 'Re-run Internet test',
  retest_projector: 'Re-test projector',
  reboot_gateway: 'Reboot gateway',
  reconnect_mqtt: 'Reconnect MQTT',
};
import { LedStrip } from './LedStrip';

interface RoomDetailViewProps {
  room: Room;
  onBack: () => void;
  onRunCommand: (
    rooms: string[],
    action: CommandActionType,
    overrideReason?: string
  ) => void;
  onRunDiagnostics: (roomId: string) => void;
  onResolveRoomFault: (roomId: string) => void;
  onOpenTeacherView: (roomId: string) => void;
  brokerOffline: boolean;
  /** Most recent command sent to this room (newest first in the log). */
  latestCommand?: CommandLogItem;
}

export const RoomDetailView: React.FC<RoomDetailViewProps> = ({
  room,
  onBack,
  onRunCommand: sendCommand,
  onRunDiagnostics,
  onResolveRoomFault,
  onOpenTeacherView,
  brokerOffline,
  latestCommand,
}) => {
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<string | null>(null);
  // Feedback for the action buttons, shown in the same banner as the diagnostics result.
  const [awaitingCommand, setAwaitingCommand] = useState(false);
  const onRunCommand = (rooms: string[], action: CommandActionType, overrideReason?: string) => {
    sendCommand(rooms, action, overrideReason);
    setAwaitingCommand(true);
    setDiagResult(`${COMMAND_LABELS[action]} sent to ${room.id}… waiting for the gateway's answer.`);
  };
  useEffect(() => {
    if (!awaitingCommand || !latestCommand || latestCommand.status === 'sent') return;
    setAwaitingCommand(false);
    const detail = latestCommand.detail ? ` · ${latestCommand.detail.replace(`${room.id}: `, '')}` : '';
    setDiagResult(`${latestCommand.actionLabel}: ${latestCommand.status}${detail}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestCommand?.id, latestCommand?.status]);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [hoveredHour, setHoveredHour] = useState<{
    hour: number;
    lane: string;
    state: string;
  } | null>(null);

  const isFaulty =
    room.leds.gateway === 'fault' ||
    room.leds.internet === 'fault' ||
    room.leds.projector === 'fault';
  const sessionActive = room.leds.session === 'active';

  const handleDiagnostics = () => {
    setDiagRunning(true);
    setDiagResult(null);
    onRunDiagnostics(room.id);
    setTimeout(() => {
      setDiagRunning(false);
      // Result from the backend's live diagnosis of this room (updated by the gateway reports).
      setDiagResult(
        [room.diagnosisHeadline, room.diagnosisNextStep !== 'No action needed.' ? room.diagnosisNextStep : null]
          .filter(Boolean)
          .join(' ') || 'Diagnostics requested. Results will appear as the gateway reports back.'
      );
    }, 900);
  };

  const lanes: { key: 'gateway' | 'internet' | 'projector' | 'session'; label: string }[] = [
    { key: 'gateway', label: 'Gateway' },
    { key: 'internet', label: 'Internet' },
    { key: 'projector', label: 'Projector' },
    { key: 'session', label: 'Session' },
  ];

  return (
    <div className="space-y-5">
      {/* Back breadcrumb */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Back to rooms</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenTeacherView(room.id)}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-[#0b0b0c]/12 dark:border-[#232326] bg-white dark:bg-[#151517] text-xs font-medium text-[#0b0b0c] dark:text-white hover:border-[#0b0b0c] dark:hover:border-white transition-colors cursor-pointer"
        >
          <QrCode className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Teacher QR view</span>
        </button>
      </div>

      {/* Room Header */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-6">
          <div>
            <div className="text-xs font-medium text-[#8a8d93]">
              {room.buildingName} · Floor {room.floor} · {room.projectorModel}
            </div>
            <h1
              className={`font-display text-5xl sm:text-6xl font-bold tracking-tight tabular-nums leading-none mt-1 ${
                isFaulty && !brokerOffline
                  ? 'text-[#C8102E]'
                  : 'text-[#0b0b0c] dark:text-white'
              }`}
            >
              {room.id}
            </h1>
          </div>

          <div className="sm:pl-6 sm:border-l border-[#0b0b0c]/10 dark:border-[#232326]">
            <LedStrip
              leds={room.leds}
              size="md"
              showLabels
              brokerOffline={brokerOffline}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDiagnostics}
            disabled={diagRunning}
            className="px-5 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-60 transition-opacity whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{diagRunning ? 'Running checks...' : 'Run diagnostics'}</span>
          </button>

          <button
            type="button"
            disabled={sessionActive}
            onClick={() => onRunCommand([room.id], 'reboot_gateway')}
            className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white hover:bg-[#EFEFF0] dark:hover:bg-[#232326] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Restart gateway</span>
          </button>

          <button
            type="button"
            onClick={() => setCommandsOpen(true)}
            className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white hover:bg-[#EFEFF0] dark:hover:bg-[#232326] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Commands</span>
          </button>
        </div>
      </div>

      {/* Live Session Safety Banner */}
      {sessionActive && (
        <div className="rounded-[18px] bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Lock className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span className="text-xs sm:text-sm font-semibold">
              Presentation in progress. Restart disabled.
            </span>
          </div>
          <span className="font-mono text-[11px] opacity-75 whitespace-nowrap">
            SSID: {room.wifiSsid}
          </span>
        </div>
      )}

      {/* Diagnostic Live Result */}
      {diagResult && (
        <div className="rounded-[18px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/15 dark:border-[#232326] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-xs font-medium text-[#0b0b0c] dark:text-white">
            {isFaulty ? (
              <AlertCircle className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.5} />
            ) : (
              <Check className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            )}
            <span>{diagResult}</span>
          </div>
          <button
            type="button"
            onClick={() => setDiagResult(null)}
            className="text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {/* Bento Grid: Hero Diagnosis + 24h Timeline + Metrics + Mini History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Hero Diagnosis Card */}
        <div
          className={`lg:col-span-5 rounded-[24px] p-6 sm:p-7 flex flex-col justify-between min-h-[240px] ${
            isFaulty && !brokerOffline
              ? 'bg-[#C8102E] text-white'
              : 'bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] text-[#0b0b0c] dark:text-white'
          }`}
        >
          <div>
            <span
              className={`text-xs font-medium ${
                isFaulty && !brokerOffline ? 'text-white/80' : 'text-[#8a8d93]'
              }`}
            >
              Plain-language diagnosis
            </span>
            <h2 className="mt-3 font-display text-2xl font-semibold leading-snug [text-wrap:balance]">
              {room.diagnosisHeadline}
            </h2>
          </div>

          <div className="mt-6 space-y-4">
            <p
              className={`text-xs sm:text-sm leading-relaxed ${
                isFaulty && !brokerOffline ? 'text-white/90' : 'text-[#8a8d93]'
              }`}
            >
              Suggested next step: {room.diagnosisNextStep}
            </p>

            {isFaulty && (
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onRunCommand(
                      [room.id],
                      room.leds.projector === 'fault'
                        ? 'retest_projector'
                        : 'retest_internet'
                    )
                  }
                  className="px-4 py-2 rounded-full bg-[#0b0b0c] text-white text-xs font-semibold hover:bg-white hover:text-[#0b0b0c] transition-colors cursor-pointer"
                >
                  {room.leds.projector === 'fault' ? 'Re-test projector' : 'Re-run Internet test'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResolveRoomFault(room.id);
                    setDiagResult(
                      `${room.id} marked fixed. The gateway re-tests now: if the fault is still real, it turns red again within ~10 s.`
                    );
                  }}
                  className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Mark fixed
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 24-Hour Four-Lane Timeline Strip */}
        <div className="lg:col-span-7 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 sm:p-7 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
                Last 24 hours
              </h2>
              <p className="text-xs text-[#8a8d93] mt-0.5">
                Four status lanes · hatched red marks failed intervals
              </p>
            </div>
            {hoveredHour ? (
              <span className="font-mono text-xs text-[#0b0b0c] dark:text-white tabular-nums">
                {String(hoveredHour.hour).padStart(2, '0')}:00 · {hoveredHour.lane} ({hoveredHour.state})
              </span>
            ) : (
              <span className="font-mono text-[11px] text-[#8a8d93]">00:00 → 23:00</span>
            )}
          </div>

          <div className="space-y-3.5">
            {lanes.map((lane) => (
              <div key={lane.key} className="grid grid-cols-12 items-center gap-3">
                <span className="col-span-3 sm:col-span-2 text-xs font-medium text-[#8a8d93]">
                  {lane.label}
                </span>
                <div className="col-span-9 sm:col-span-10 grid grid-cols-24 gap-1 h-6">
                  {room.timeline24h.map((block) => {
                    const val = block[lane.key];
                    const isFault = val === 'fault';
                    const isActive = val === 'active';
                    return (
                      <div
                        key={block.hour}
                        onMouseEnter={() =>
                          setHoveredHour({
                            hour: block.hour,
                            lane: lane.label,
                            state: val,
                          })
                        }
                        onMouseLeave={() => setHoveredHour(null)}
                        className={`rounded-[4px] transition-opacity ${
                          isFault
                            ? 'bg-hatched-red border border-[#C8102E]'
                            : lane.key === 'session'
                            ? isActive
                              ? 'bg-[#0b0b0c] dark:bg-white'
                              : 'bg-[#EFEFF0] dark:bg-[#232326]'
                            : 'bg-[#0b0b0c]/15 dark:bg-white/20'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-[#0b0b0c]/6 dark:border-[#232326] flex flex-wrap items-center gap-5 text-[11px] text-[#8a8d93]">
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-3 rounded-[3px] bg-[#0b0b0c]/15 dark:bg-white/20" />
              Quiet / healthy
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-3 rounded-[3px] bg-[#0b0b0c] dark:bg-white" />
              Live session
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-3 rounded-[3px] bg-hatched-red border border-[#C8102E]" />
              Downtime / fault
            </span>
          </div>
        </div>

        {/* Metrics Bento */}
        <div className="lg:col-span-7 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6">
          <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white mb-4">
            Gateway & link telemetry
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c]">
              <div className="flex items-center gap-1.5 text-xs text-[#8a8d93]">
                <Activity className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Last heartbeat</span>
              </div>
              <div className="mt-2 font-mono text-lg font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
                {room.lastHeartbeatSec} s ago
              </div>
              <div className="mt-1 text-[11px] text-[#8a8d93] font-mono">
                FW {room.gatewayVersion}
              </div>
            </div>

            <div className="p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c]">
              <div className="flex items-center gap-1.5 text-xs text-[#8a8d93]">
                <Globe className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Internet test</span>
              </div>
              <div
                className={`mt-2 font-mono text-base font-semibold tabular-nums ${
                  room.leds.internet === 'fault'
                    ? 'text-[#C8102E]'
                    : 'text-[#0b0b0c] dark:text-white'
                }`}
              >
                {room.internetTest}
              </div>
              <div className="mt-1 text-[11px] text-[#8a8d93] font-mono">
                Latency {room.latencyMs > 0 ? `${room.latencyMs} ms` : '—'}
              </div>
            </div>

            <div className="p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c]">
              <div className="flex items-center gap-1.5 text-xs text-[#8a8d93]">
                <Wifi className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Wi-Fi signal</span>
              </div>
              <div className="mt-2 font-mono text-lg font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
                {room.wifiSignalDbm} dBm
              </div>
              <div className="mt-1 text-[11px] text-[#8a8d93] font-mono">
                Ch {room.wifiChannel} · {room.wifiSsid}
              </div>
            </div>

            <div className="col-span-2 sm:col-span-3 p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[#8a8d93]">
                <Monitor className="w-4 h-4" strokeWidth={1.5} />
                <span>Projector reachability ({room.connectionMode})</span>
              </div>
              <div
                className={`font-mono text-xs sm:text-sm font-semibold ${
                  room.leds.projector === 'fault'
                    ? 'text-[#C8102E]'
                    : 'text-[#0b0b0c] dark:text-white'
                }`}
              >
                {room.projectorReachable}
              </div>
            </div>
          </div>
        </div>

        {/* Mini History (last 5 events) */}
        <div className="lg:col-span-5 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
              Recent room history
            </h2>
            <span className="text-xs text-[#8a8d93]">Last {room.events.length} events</span>
          </div>

          <div className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326]">
            {room.events.slice(0, 5).map((ev) => (
              <div key={ev.id} className="py-3 flex items-start justify-between gap-3">
                <p
                  className={`text-xs leading-snug ${
                    ev.kind === 'fault'
                      ? 'text-[#C8102E] font-medium'
                      : 'text-[#0b0b0c] dark:text-white/90'
                  }`}
                >
                  {ev.title}
                </p>
                <span className="font-mono text-[11px] text-[#8a8d93] shrink-0 tabular-nums">
                  {ev.time}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Commands Side Drawer */}
      {commandsOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0b0b0c]/40 backdrop-blur-[2px]">
          <div className="w-full max-w-md bg-white dark:bg-[#151517] h-full p-6 sm:p-7 flex flex-col justify-between border-l border-[#0b0b0c]/10 dark:border-[#232326] shadow-2xl">
            <div>
              <div className="flex items-center justify-between pb-5 border-b border-[#0b0b0c]/8 dark:border-[#232326]">
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
                    Commands · {room.id}
                  </h3>
                  <p className="text-xs text-[#8a8d93] mt-0.5">
                    Send targeted actions directly to this gateway
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCommandsOpen(false)}
                  className="h-9 w-9 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              {sessionActive && (
                <div className="mt-4 p-3.5 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs text-[#0b0b0c] dark:text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>Restart actions are locked during a live presentation.</span>
                </div>
              )}

              <div className="mt-5 space-y-2.5">
                {(
                  [
                    {
                      action: 'retest_projector',
                      label: 'Re-test projector',
                      desc: 'Send PJLink power & input poll immediately.',
                      destructive: false,
                    },
                    {
                      action: 'retest_internet',
                      label: 'Re-run Internet test',
                      desc: 'Check campus DNS and external gateway route.',
                      destructive: false,
                    },
                    {
                      action: 'reconnect_mqtt',
                      label: 'Reconnect MQTT',
                      desc: 'Refresh TLS broker session without dropping Wi-Fi.',
                      destructive: false,
                    },
                    {
                      action: 'restart_service',
                      label: 'Restart casting service',
                      desc: 'Restarts projection receiver daemon (~3 s).',
                      destructive: true,
                    },
                    {
                      action: 'reboot_gateway',
                      label: 'Reboot gateway',
                      desc: 'Full hardware reboot (~35 s downtime).',
                      destructive: true,
                    },
                  ] as const
                ).map((cmd) => {
                  const locked = cmd.destructive && sessionActive;
                  return (
                    <button
                      key={cmd.action}
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        onRunCommand([room.id], cmd.action);
                        setCommandsOpen(false);
                      }}
                      className="w-full p-4 rounded-[18px] border border-[#0b0b0c]/10 dark:border-[#232326] text-left hover:border-[#0b0b0c] dark:hover:border-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-[#0b0b0c] dark:text-white">
                          {cmd.label}
                        </span>
                        {locked && (
                          <span className="text-[11px] font-medium text-[#8a8d93]">
                            Blocked
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#8a8d93]">{cmd.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCommandsOpen(false)}
              className="w-full py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};