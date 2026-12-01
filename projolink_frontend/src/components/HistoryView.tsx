import React, { useMemo, useState } from 'react';
import { Download, X, ArrowUpRight } from 'lucide-react';
import { IncidentRecord } from '../types';
import { localDate } from '../api/adapters';

interface HistoryViewProps {
  incidents: IncidentRecord[];
  onOpenRoom: (roomId: string) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  incidents,
  onOpenRoom,
}) => {
  const [roomFilter, setRoomFilter] = useState<string>('ALL');
  const [faultFilter, setFaultFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | 'TODAY' | '7D'>('ALL');
  const [durationFilter, setDurationFilter] = useState<'ALL' | 'SHORT' | 'LONG'>('ALL');
  const [selectedIncident, setSelectedIncident] = useState<IncidentRecord | null>(null);

  const uniqueRooms = useMemo(
    () => Array.from(new Set(incidents.map((i) => i.roomId))).sort(),
    [incidents]
  );

  const filtered = useMemo(() => {
    return incidents.filter((inc) => {
      if (roomFilter !== 'ALL' && inc.roomId !== roomFilter) return false;
      if (faultFilter !== 'ALL' && inc.faultType !== faultFilter) return false;
      if (dateFilter === 'TODAY' && inc.dateISO !== localDate()) return false;
      if (durationFilter === 'SHORT' && inc.durationMin > 5) return false;
      if (durationFilter === 'LONG' && inc.durationMin <= 5) return false;
      return true;
    });
  }, [incidents, roomFilter, faultFilter, dateFilter, durationFilter]);

  const handleExportCsv = () => {
    const header = 'ID,Room,Fault,Started,DetectedAfterSec,RecoveredAfterMin,DurationMin,ResolvedBy\n';
    const rows = filtered
      .map(
        (r) =>
          `${r.id},${r.roomId},"${r.faultType}","${r.startedAt}",${r.detectedAfterSec},${r.recoveredAfterMin},${r.durationMin},"${r.resolvedBy}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'projolink-incident-history.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Count and medians from the incidents currently shown (real data, follows the filters).
  const totalDisplayedCount = filtered.length;
  const medianOf = (xs: number[]) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  };
  const medianDetection = medianOf(filtered.map((r) => r.detectedAfterSec));
  const medianRecovery = medianOf(
    filtered.filter((r) => r.resolvedBy !== 'Open').map((r) => r.recoveredAfterMin)
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
            Incident history
          </h1>
          <p className="text-xs sm:text-sm text-[#8a8d93] mt-0.5">
            Detection speed, downtime duration, and resolution trail
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="self-start sm:self-auto px-4 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filter Bar of Pills */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-4 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by room"
          value={roomFilter}
          onChange={(e) => setRoomFilter(e.target.value)}
          className="h-9 px-4 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold text-[#0b0b0c] dark:text-white focus:outline-none cursor-pointer"
        >
          <option value="ALL">All rooms</option>
          {uniqueRooms.map((r) => (
            <option key={r} value={r}>
              Room {r}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by fault type"
          value={faultFilter}
          onChange={(e) => setFaultFilter(e.target.value)}
          className="h-9 px-4 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold text-[#0b0b0c] dark:text-white focus:outline-none cursor-pointer"
        >
          <option value="ALL">All fault types</option>
          <option value="Projector not answering">Projector not answering</option>
          <option value="Internet drop">Internet drop</option>
          <option value="Gateway offline">Gateway offline</option>
          <option value="Wi-Fi interference">Wi-Fi interference</option>
        </select>

        <div className="inline-flex items-center p-1 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c]">
          {(
            [
              { id: 'ALL', label: 'All dates' },
              { id: 'TODAY', label: 'Today' },
              { id: '7D', label: 'Last 7 days' },
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDateFilter(d.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                dateFilter === d.id
                  ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                  : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center p-1 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c]">
          {(
            [
              { id: 'ALL', label: 'Any duration' },
              { id: 'SHORT', label: '≤ 5 min' },
              { id: 'LONG', label: '> 5 min' },
            ] as const
          ).map((du) => (
            <button
              key={du.id}
              type="button"
              onClick={() => setDurationFilter(du.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                durationFilter === du.id
                  ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                  : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
              }`}
            >
              {du.label}
            </button>
          ))}
        </div>
      </div>

      {/* Slim Summary */}
      <div className="px-2 flex flex-wrap items-center gap-2 text-xs font-medium text-[#8a8d93]">
        <span className="font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
          {totalDisplayedCount} incidents
        </span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">median detection {medianDetection ?? '—'} s</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">median recovery {medianRecovery ?? '—'} min</span>
      </div>

      {/* Main Table */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#0b0b0c]/8 dark:border-[#232326] text-[11px] font-semibold text-[#8a8d93]">
                <th className="py-3.5 px-5">Room</th>
                <th className="py-3.5 px-4">Fault</th>
                <th className="py-3.5 px-4">Started</th>
                <th className="py-3.5 px-4">Detected after</th>
                <th className="py-3.5 px-4">Recovered after</th>
                <th className="py-3.5 px-4">Duration</th>
                <th className="py-3.5 px-5">Resolved by</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326] text-xs sm:text-sm">
              {filtered.map((inc) => {
                const barWidth = Math.min(100, Math.max(14, inc.durationMin * 8));
                return (
                  <tr
                    key={inc.id}
                    onClick={() => setSelectedIncident(inc)}
                    className="hover:bg-[#EFEFF0]/65 dark:hover:bg-[#0b0b0c]/50 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-5">
                      <span className="font-display text-base font-bold text-[#0b0b0c] dark:text-white tabular-nums">
                        {inc.roomId}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#0b0b0c] dark:text-white">
                      {inc.faultType}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#8a8d93] tabular-nums">
                      {inc.startedAt}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#0b0b0c] dark:text-white tabular-nums">
                      {inc.detectedAfterSec} s
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#0b0b0c] dark:text-white tabular-nums">
                      {inc.recoveredAfterMin > 0 ? `${inc.recoveredAfterMin} min` : '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3 min-w-[130px]">
                        <div className="w-20 h-2.5 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-hatched-red"
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs text-[#0b0b0c] dark:text-white tabular-nums">
                          {inc.durationMin} min
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-5 text-xs">
                      <span
                        className={
                          inc.resolvedBy === 'Open'
                            ? 'font-semibold text-[#C8102E]'
                            : 'text-[#8a8d93]'
                        }
                      >
                        {inc.resolvedBy}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Incident Timeline Slide-Over */}
      {selectedIncident && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0b0b0c]/40 backdrop-blur-[2px]">
          <div className="w-full max-w-md bg-white dark:bg-[#151517] h-full p-6 sm:p-7 flex flex-col justify-between border-l border-[#0b0b0c]/10 dark:border-[#232326] shadow-2xl overflow-y-auto">
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#0b0b0c]/8 dark:border-[#232326]">
                <div>
                  <span className="font-mono text-[11px] text-[#8a8d93]">
                    {selectedIncident.id} · {selectedIncident.startedAt}
                  </span>
                  <h3 className="mt-1 font-display text-2xl font-bold text-[#0b0b0c] dark:text-white">
                    Room {selectedIncident.roomId} · {selectedIncident.faultType}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIncident(null)}
                  className="h-8 w-8 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-2xl bg-[#EFEFF0]/70 dark:bg-[#0b0b0c]">
                  <div className="text-[11px] text-[#8a8d93]">Detected</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                    {selectedIncident.detectedAfterSec} s
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#EFEFF0]/70 dark:bg-[#0b0b0c]">
                  <div className="text-[11px] text-[#8a8d93]">Duration</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                    {selectedIncident.durationMin} min
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#EFEFF0]/70 dark:bg-[#0b0b0c]">
                  <div className="text-[11px] text-[#8a8d93]">Owner</div>
                  <div className="mt-1 text-xs font-semibold truncate">
                    {selectedIncident.resolvedBy}
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-xs font-semibold text-[#8a8d93]">
                  Incident timeline
                </h4>
                <div className="space-y-4 pl-3 border-l border-[#0b0b0c]/15 dark:border-[#232326]">
                  {selectedIncident.timeline.map((step, i) => (
                    <div key={i} className="relative pl-4">
                      <span
                        className={`absolute -left-[17px] top-1.5 w-2.5 h-2.5 rounded-full ${
                          step.kind === 'fault'
                            ? 'bg-[#C8102E]'
                            : step.kind === 'ok'
                            ? 'bg-[#0b0b0c] dark:bg-white'
                            : 'bg-[#8a8d93]'
                        }`}
                      />
                      <div className="font-mono text-[11px] text-[#8a8d93] tabular-nums">
                        {step.time}
                      </div>
                      <div className="mt-0.5 text-xs sm:text-sm text-[#0b0b0c] dark:text-white">
                        {step.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-6 flex items-center justify-between gap-3 border-t border-[#0b0b0c]/8 dark:border-[#232326]">
              <button
                type="button"
                onClick={() => {
                  const rid = selectedIncident.roomId;
                  setSelectedIncident(null);
                  onOpenRoom(rid);
                }}
                className="px-4 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Inspect room {selectedIncident.roomId}</span>
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => setSelectedIncident(null)}
                className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};