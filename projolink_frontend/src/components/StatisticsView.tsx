import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { BuildingId } from '../types';
import * as API from '../api/projolink';
import { ApiStats, ApiStatsPoint } from '../api/adapters';
import { ApiError } from '../api/client';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

/** The chart always shows 7 bars: 7 days, or 30 days / a semester grouped into 7 slices. */
const toSevenBars = (points: ApiStatsPoint[], range: '7d' | '30d' | 'semester') => {
  if (points.length === 0) return [];
  if (range === '7d' && points.length <= 7) {
    return points.map((p) => ({
      label: p.label === 'Today' ? 'Today' : p.label.slice(0, 3),
      uptimePct: Number(p.uptimePct.toFixed(1)),
      downtimePct: Number(p.downtimePct.toFixed(1)),
      incidents: p.incidents,
    }));
  }
  const groups = Math.min(7, points.length);
  return Array.from({ length: groups }, (_, g) => {
    const from = Math.round((g * points.length) / groups);
    const to = Math.round(((g + 1) * points.length) / groups);
    const slice = points.slice(from, to);
    const up = slice.reduce((sum, p) => sum + p.uptimePct, 0) / slice.length;
    return {
      label: shortDate(slice[0].start),
      uptimePct: Number(up.toFixed(1)),
      downtimePct: Number((100 - up).toFixed(1)),
      incidents: slice.reduce((sum, p) => sum + p.incidents, 0),
    };
  });
};

/** Trend badge text: "↑ 0.4 pts" for percentages, "↓ 22%" for relative changes. */
const pointsTrend = (cur?: number, prev?: number) => {
  if (cur == null || prev == null) return '—';
  const d = cur - prev;
  return `${d >= 0 ? '↑' : '↓'} ${Math.abs(d).toFixed(1)} pts`;
};
const relativeTrend = (cur?: number | null, prev?: number | null) => {
  if (cur == null || prev == null) return '—';
  if (prev === 0) return cur === 0 ? '0%' : 'new';
  const pct = Math.round(((cur - prev) / prev) * 100);
  return `${pct <= 0 ? '↓' : '↑'} ${Math.abs(pct)}%`;
};

/** Before vs After banner helpers (numbers come from /api/stats). */
const fmtNum = (v?: number | null, unit = '') =>
  v == null ? '—' : `${Number.isInteger(v) ? v : v.toFixed(1)}${unit}`;
const fasterBadge = (before?: number | null, after?: number | null) => {
  if (before == null || after == null || before <= 0) return '—';
  const pct = Math.round(((before - after) / before) * 100);
  return pct >= 0 ? `↓ ${pct}% faster` : `↑ ${Math.abs(pct)}% slower`;
};
const ptsBadge = (before?: number | null, after?: number | null) => {
  if (before == null || after == null) return '—';
  const d = after - before;
  return d >= 0 ? `↑ +${d.toFixed(1)} pts` : `↓ ${Math.abs(d).toFixed(1)} pts`;
};

interface StatisticsViewProps {
  roomCount?: number;
}

export const StatisticsView: React.FC<StatisticsViewProps> = ({ roomCount }) => {
  const [range, setRange] = useState<'7d' | '30d' | 'semester'>('7d');
  const [scope, setScope] = useState<'ALL' | BuildingId>('ALL');
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [stats, setStats] = useState<ApiStats | null>(null);
  const [previous, setPrevious] = useState<ApiStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Real statistics from the backend: current period + previous period for the trends.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    Promise.all([API.getStats(range, scope, 0), API.getStats(range, scope, 1)])
      .then(([cur, prev]) => {
        if (cancelled) return;
        setStats(cur);
        setPrevious(prev);
      })
      .catch((e) => {
        // Before: errors were hidden and the old numbers stayed, as if the filter did nothing.
        if (!cancelled) {
          setLoadError(e instanceof ApiError ? e.message : 'Cannot reach the ProjoLink server.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range, scope]);

  const periodLabel = range === '7d' ? 'last 7 days' : range === '30d' ? 'last 30 days' : 'this semester (16 weeks)';
  const scopeLabel = scope === 'ALL' ? 'all rooms' : `building ${scope}`;

  const series = useMemo(() => toSevenBars(stats?.series ?? [], range), [stats, range]);
  const fmtPct = (v?: number) => (v == null ? '—' : `${v.toFixed(1)}%`);

  const handleExportReport = () => {
    const csv = [
      'Period,Scope,Day,UptimePct,DowntimePct,Incidents',
      ...series.map((s) => `${range},${scope},${s.label},${s.uptimePct},${s.downtimePct},${s.incidents}`),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `projolink-evaluation-${range}-${scope}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header + Selectors + Export */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
            Statistics & Evaluation
          </h1>
          <p className={`text-xs sm:text-sm mt-0.5 ${loadError ? 'text-[#C8102E]' : 'text-[#8a8d93]'}`}>
            {loadError
              ? `Could not load ${periodLabel} for ${scopeLabel}: ${loadError}`
              : loading
              ? `Loading ${periodLabel} · ${scopeLabel}…`
              : `Objective 5 pilot impact · ${periodLabel} · ${scopeLabel}${stats ? ` (${stats.rooms} rooms)` : ''}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 rounded-full bg-white dark:bg-[#151517] border border-[#0b0b0c]/8 dark:border-[#232326]">
            {(
              [
                { id: '7d', label: '7 days' },
                { id: '30d', label: '30 days' },
                { id: 'semester', label: 'Semester' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  range === r.id
                    ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                    : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter statistics by building"
            value={scope}
            onChange={(e) => setScope(e.target.value as 'ALL' | BuildingId)}
            className="h-9 px-4 rounded-full bg-white dark:bg-[#151517] border border-[#0b0b0c]/8 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white focus:outline-none cursor-pointer"
          >
            <option value="ALL">All {roomCount ?? stats?.rooms ?? 40} rooms</option>
            <option value="S">Building S (Science)</option>
            <option value="A">Building A (Amphitheaters)</option>
            <option value="B">Building B (Business)</option>
            <option value="C">Building C (Computer Labs)</option>
          </select>

          <button
            type="button"
            onClick={handleExportReport}
            className="px-4 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Export report (CSV/PDF)</span>
          </button>
        </div>
      </div>

      {/* Hero Card: Before vs After ProjoLink */}
      <div className="rounded-[24px] bg-[#0b0b0c] dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] text-white p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-4 space-y-2">
          <span className="text-xs font-medium text-[#8a8d93]">
            Before vs After ProjoLink
          </span>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold leading-tight [text-wrap:balance]">
            Faster class starts, fewer silent dropouts.
          </h2>
          <p className="text-xs text-[#8a8d93] leading-relaxed">
            Measured across {stats?.sessions != null ? stats.sessions.toLocaleString('en-US') : '—'} classroom
            sessions compared to{' '}
            {(stats?.baselineNote || 'Pre-gateway HDMI & Wi-Fi baseline').replace(/^./, (c) => c.toLowerCase())}.
          </p>
        </div>

        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="rounded-[20px] bg-white/[0.06] border border-white/10 p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs text-white/70">Time to first usable image</span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#C8102E] text-white text-[11px] font-semibold tabular-nums">
                {fasterBadge(stats?.baselineFirstImageMin, stats?.firstImageMin)}
              </span>
            </div>
            <div className="mt-4 flex items-baseline gap-3">
              <span className="font-display text-2xl text-[#8a8d93] line-through tabular-nums">
                {fmtNum(stats?.baselineFirstImageMin, ' min')}
              </span>
              <span className="text-[#8a8d93]">→</span>
              <span className="font-display text-4xl sm:text-5xl font-bold text-white tabular-nums">
                {fmtNum(stats?.firstImageMin, ' min')}
              </span>
            </div>
          </div>

          <div className="rounded-[20px] bg-white/[0.06] border border-white/10 p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs text-white/70">First-try projection success</span>
              <span className="px-2.5 py-0.5 rounded-full bg-white text-[#0b0b0c] text-[11px] font-semibold tabular-nums">
                {ptsBadge(stats?.baselineFirstTryPct, stats?.firstTryPct)}
              </span>
            </div>
            <div className="mt-4 flex items-baseline gap-3">
              <span className="font-display text-2xl text-[#8a8d93] line-through tabular-nums">
                {fmtNum(stats?.baselineFirstTryPct, '%')}
              </span>
              <span className="text-[#8a8d93]">→</span>
              <span className="font-display text-4xl sm:text-5xl font-bold text-white tabular-nums">
                {fmtNum(stats?.firstTryPct, '%')}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Evaluation Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#8a8d93]">Internet kept in session</span>
            <span className="px-2 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold tabular-nums">
              {pointsTrend(stats?.internetUptimePct, previous?.internetUptimePct)}
            </span>
          </div>
          <div className="mt-4 font-display text-3xl sm:text-4xl font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
            {fmtPct(stats?.internetUptimePct)}
          </div>
          <p className="mt-1.5 text-xs text-[#8a8d93]">
            Teachers keep campus & web access while casting
          </p>
        </div>

        <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#8a8d93]">Session interruptions</span>
            <span className="px-2 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold tabular-nums">
              {relativeTrend(stats?.interruptionsPerWeek, previous?.interruptionsPerWeek)}
            </span>
          </div>
          <div className="mt-4 font-display text-3xl sm:text-4xl font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
            {stats ? stats.interruptionsPerWeek.toFixed(1) : '—'} <span className="text-base text-[#8a8d93] font-medium">/ wk</span>
          </div>
          <p className="mt-1.5 text-xs text-[#8a8d93]">
            Protected by live-session restart lock
          </p>
        </div>

        <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#8a8d93]">Fleet availability</span>
            <span className="px-2 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold tabular-nums">
              {pointsTrend(stats?.uptimePct, previous?.uptimePct)}
            </span>
          </div>
          <div className="mt-4 font-display text-3xl sm:text-4xl font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
            {fmtPct(stats?.uptimePct)}
          </div>
          <p className="mt-1.5 text-xs text-[#8a8d93]">
            Classroom teaching hours 08:00–18:00
          </p>
        </div>

        <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#8a8d93]">Detect / recover delay</span>
            <span className="px-2 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold tabular-nums">
              {relativeTrend(stats?.avgDetectSec, previous?.avgDetectSec)}
            </span>
          </div>
          <div className="mt-4 font-display text-3xl sm:text-4xl font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
            {stats?.avgDetectSec != null ? Math.round(stats.avgDetectSec) : '—'} s{' '}
            <span className="text-lg text-[#8a8d93]">/ {stats?.mttrMin != null ? Math.round(stats.mttrMin) : '—'} m</span>
          </div>
          <p className="mt-1.5 text-xs text-[#8a8d93]">
            Proactive detection before teacher reports
          </p>
        </div>
      </div>

      {/* Large Stacked Uptime vs Hatched Red Downtime Chart */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 sm:p-7">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
              Uptime vs Downtime
            </h2>
            <p className="text-xs text-[#8a8d93] mt-0.5">
              Solid ink bars show available teaching time; hatched red caps highlight loss
            </p>
          </div>

          <div className="flex items-center gap-5 text-xs text-[#8a8d93]">
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-3 rounded-[4px] bg-[#0b0b0c] dark:bg-white" />
              Uptime
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-3 rounded-[4px] bg-hatched-red border border-[#C8102E]" />
              Downtime (loss)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-3 sm:gap-5 items-end h-64 pt-6 border-t border-[#0b0b0c]/6 dark:border-[#232326]">
          {series.map((day) => {
            // Amplify visual loss cap so 1–2% downtime is clearly visible in the Finexy style
            const lossHeightPct = Math.min(36, Math.max(day.downtimePct > 0 ? 10 : 0, day.downtimePct * 12));
            const upHeightPct = 100 - lossHeightPct;
            const isHovered = hoveredDay === day.label;

            return (
              <div
                key={day.label}
                onMouseEnter={() => setHoveredDay(day.label)}
                onMouseLeave={() => setHoveredDay(null)}
                className="flex flex-col items-center h-full justify-end gap-3 group cursor-pointer"
              >
                <div className="relative w-full max-w-[54px] flex-1 flex flex-col justify-end gap-1.5">
                  {isHovered && (
                    <div className="absolute -top-10 left-1/2 -translate-x-1/2 z-10 px-2.5 py-1 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-[10px] font-mono font-semibold whitespace-nowrap shadow-lg tabular-nums">
                      {day.uptimePct}% up · {day.downtimePct}% loss
                    </div>
                  )}

                  {lossHeightPct > 0 && (
                    <div
                      style={{ height: `${lossHeightPct}%` }}
                      className="w-full rounded-[10px] bg-hatched-red border border-[#C8102E] transition-opacity"
                    />
                  )}

                  <div
                    style={{ height: `${upHeightPct}%` }}
                    className="w-full rounded-[12px] bg-[#0b0b0c] dark:bg-[#F4F4F5] group-hover:opacity-85 transition-opacity"
                  />
                </div>

                <div className="text-center">
                  <div className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                    {day.label}
                  </div>
                  <div className="font-mono text-[10px] text-[#8a8d93] tabular-nums">
                    {day.uptimePct}%
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};