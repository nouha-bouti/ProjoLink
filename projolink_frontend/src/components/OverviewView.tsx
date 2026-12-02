import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Lock, ArrowRight, CheckCircle2 } from 'lucide-react';
import { BuildingId, IncidentRecord, Language, Room } from '../types';
import { localDate } from '../api/adapters';
import { TRANSLATIONS } from '../i18n/translations';
import { LedStrip } from './LedStrip';

interface OverviewViewProps {
  rooms: Room[];
  onSelectRoom: (roomId: string) => void;
  onNavigateAlerts: () => void;
  brokerOffline: boolean;
  isLoading: boolean;
  language: Language;
  incidents?: IncidentRecord[];
  firstName?: string;
}

// "Good morning/afternoon/evening, <first name>." from the browser's local time.
const greetingFor = (language: Language, firstName: string, hour: number) => {
  const name = firstName.trim();
  const words: Record<Language, string> = {
    EN: hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening',
    FR: hour < 18 ? 'Bonjour' : 'Bonsoir',
    AR: hour < 12 ? 'صباح الخير' : 'مساء الخير',
  };
  const sep = language === 'AR' ? '، ' : ', ';
  return name ? `${words[language]}${sep}${name}.` : `${words[language]}.`;
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  rooms,
  onSelectRoom,
  onNavigateAlerts,
  brokerOffline,
  isLoading,
  language,
  incidents = [],
  firstName = '',
}) => {
  const [buildingFilter, setBuildingFilter] = useState<'ALL' | BuildingId>('ALL');
  const [stateFilter, setStateFilter] = useState<'ALL' | 'FAULT' | 'HEALTHY'>('ALL');
  const [sessionFilter, setSessionFilter] = useState<'ALL' | 'LIVE'>('ALL');

  const t = TRANSLATIONS[language];
  const greeting = greetingFor(language, firstName, new Date().getHours());
  const allQuietText = t.allQuiet.replace('40', String(rooms.length));

  const isRoomFaulty = (r: Room) =>
    r.leds.gateway === 'fault' || r.leds.internet === 'fault' || r.leds.projector === 'fault';

  const faultyRooms = useMemo(() => rooms.filter(isRoomFaulty), [rooms]);
  const onlineCount = rooms.length - faultyRooms.length;
  const needYouText = language === 'EN' && faultyRooms.length === 1 ? 'room needs you.' : t.roomsNeedYou;
  const liveRoomsCount = useMemo(
    () => rooms.filter((r) => r.leds.session === 'active').length,
    [rooms]
  );

  // KPI values computed from the real incident history (last 7 days vs the 7 days before).
  const kpi = useMemo(() => {
    const today = localDate();
    const todayMs = new Date(`${today}T00:00:00`).getTime();
    const daysAgo = (dateISO: string) =>
      Math.round((todayMs - new Date(`${dateISO}T00:00:00`).getTime()) / 86_400_000);
    const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const median = (xs: number[]) => {
      if (!xs.length) return null;
      const s = [...xs].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };
    const last7 = incidents.filter((i) => daysAgo(i.dateISO) < 7);
    const prev7 = incidents.filter((i) => daysAgo(i.dateISO) >= 7 && daysAgo(i.dateISO) < 14);
    const recovery = (list: IncidentRecord[]) =>
      mean(list.filter((i) => i.resolvedBy !== 'Open').map((i) => i.recoveredAfterMin));
    const avgRecovery = recovery(last7);
    const prevRecovery = recovery(prev7);
    const detect = median(last7.map((i) => i.detectedAfterSec));
    const incidentsToday = incidents.filter((i) => i.dateISO === today).length;
    let recoveryTrend = '7 days';
    if (avgRecovery != null && prevRecovery) {
      const pct = Math.round(((avgRecovery - prevRecovery) / prevRecovery) * 100);
      recoveryTrend = `${pct <= 0 ? '↓' : '↑'} ${Math.abs(pct)}%`;
    }
    return {
      avgRecovery: avgRecovery == null ? '—' : String(Math.max(1, Math.round(avgRecovery))),
      detect: detect == null ? '—' : String(Math.round(detect)),
      recoveryTrend,
      incidentsToday,
    };
  }, [incidents]);

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (buildingFilter !== 'ALL' && r.building !== buildingFilter) return false;
      if (stateFilter === 'FAULT' && !isRoomFaulty(r)) return false;
      if (stateFilter === 'HEALTHY' && isRoomFaulty(r)) return false;
      if (sessionFilter === 'LIVE' && r.leds.session !== 'active') return false;
      return true;
    });
  }, [rooms, buildingFilter, stateFilter, sessionFilter]);

  const liveFeed = useMemo(() => {
    const items: { id: string; roomId: string; title: string; time: string; isFault: boolean }[] = [];
    // Prioritize faulty rooms first, then recent events across rooms
    faultyRooms.forEach((r) => {
      const ev = r.events[0];
      if (ev) {
        items.push({
          id: `${r.id}-${ev.id}`,
          roomId: r.id,
          title: ev.title,
          time: ev.time,
          isFault: true,
        });
      }
    });
    rooms
      .filter((r) => !isRoomFaulty(r))
      .slice(0, 6)
      .forEach((r) => {
        const ev = r.events[0];
        if (ev) {
          items.push({
            id: `${r.id}-${ev.id}`,
            roomId: r.id,
            title: ev.title,
            time: ev.time,
            isFault: false,
          });
        }
      });
    return items.slice(0, 7);
  }, [rooms, faultyRooms]);

  if (isLoading) {
    return (
      <div className="space-y-6 animate-pulse" aria-label="Loading overview">
        <div className="h-10 w-80 rounded-xl bg-[#0b0b0c]/10 dark:bg-white/10" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 h-52 rounded-[24px] bg-[#0b0b0c]/10 dark:bg-white/10" />
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="h-52 rounded-[24px] bg-white dark:bg-[#151517]" />
            <div className="h-52 rounded-[24px] bg-white dark:bg-[#151517]" />
            <div className="h-52 rounded-[24px] bg-white dark:bg-[#151517]" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 h-80 rounded-[24px] bg-white dark:bg-[#151517]" />
          <div className="lg:col-span-4 h-80 rounded-[24px] bg-white dark:bg-[#151517]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Contextual Greeting Headline */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-[34px] font-semibold tracking-tight text-[#0b0b0c] dark:text-white leading-tight [text-wrap:balance]">
            {faultyRooms.length > 0 ? (
              <>
                {greeting}{' '}
                <span className="text-[#C8102E]">
                  {faultyRooms.length} {needYouText}
                </span>
              </>
            ) : (
              <>
                {greeting} {allQuietText}
              </>
            )}
          </h1>
          <p className="mt-1 text-sm text-[#8a8d93]">
            Campus supervision · {rooms.length} classrooms monitored · Gateway · Internet · Projector · Session
          </p>
        </div>

        <button
          type="button"
          onClick={onNavigateAlerts}
          className="self-start sm:self-auto px-4 py-2 rounded-full border border-[#0b0b0c]/12 dark:border-[#232326] bg-white dark:bg-[#151517] text-xs font-semibold text-[#0b0b0c] dark:text-white hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          View alert queue ({faultyRooms.length})
        </button>
      </div>

      {/* Top Asymmetric Bento: Hero Fault Card + 3 Metric Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Hero Card */}
        {faultyRooms.length > 0 ? (
          <div className="lg:col-span-5 rounded-[24px] bg-[#C8102E] text-white p-6 sm:p-7 flex flex-col justify-between min-h-[210px] shadow-[0_18px_40px_-20px_rgba(200,16,46,0.55)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="text-xs font-medium text-white/80">
                  Rooms needing attention
                </span>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="font-display text-5xl font-bold tabular-nums leading-none">
                    {faultyRooms.length}
                  </span>
                  <span className="text-xs text-white/85 font-medium">
                    active hardware or link faults
                  </span>
                </div>
              </div>
              <LedStrip
                leds={faultyRooms[0].leds}
                size="sm"
                onRedCard
                brokerOffline={brokerOffline}
              />
            </div>

            <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-center gap-2.5 flex-wrap">
                {faultyRooms.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onSelectRoom(r.id)}
                    className="px-3.5 py-2 rounded-2xl bg-white/15 hover:bg-white/25 transition-colors text-left cursor-pointer"
                  >
                    <div className="font-display text-xl font-bold leading-none tabular-nums">
                      {r.id}
                    </div>
                    <div className="mt-1 text-[11px] text-white/85 whitespace-nowrap">
                      {r.leds.projector === 'fault'
                        ? 'Projector offline'
                        : r.leds.internet === 'fault'
                        ? 'Internet lost'
                        : 'Gateway offline'}
                    </div>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => onSelectRoom(faultyRooms[0].id)}
                className="px-5 py-2.5 rounded-full bg-[#0b0b0c] text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-white hover:text-[#0b0b0c] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{t.fixFirst}</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>
        ) : (
          <div className="lg:col-span-5 rounded-[24px] bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] p-6 sm:p-7 flex flex-col justify-between min-h-[210px]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium opacity-75">Campus status</span>
              <CheckCircle2 className="w-5 h-5 opacity-80" strokeWidth={1.5} />
            </div>
            <div>
              <div className="font-display text-4xl font-bold tabular-nums">0 faults</div>
              <p className="mt-1.5 text-sm opacity-75">
                All {rooms.length} projection gateways and uplinks are quiet and answering.
              </p>
            </div>
          </div>
        )}

        {/* Three White/Surface KPI Cards */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 flex flex-col justify-between min-h-[210px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#8a8d93]">{t.roomsOnline}</span>
              <span className="px-2 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
                {kpi.incidentsToday} incident{kpi.incidentsToday === 1 ? '' : 's'} today
              </span>
            </div>
            <div>
              <div className="font-display text-4xl sm:text-[42px] font-semibold tracking-tight text-[#0b0b0c] dark:text-white tabular-nums leading-none">
                {onlineCount}
                <span className="text-xl text-[#8a8d93] font-medium">/{rooms.length}</span>
              </div>
              <p className="mt-2.5 text-xs text-[#8a8d93]">
                {rooms.length ? Math.round((onlineCount / rooms.length) * 100) : 0}% fleet ready for class
              </p>
            </div>
          </div>

          <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 flex flex-col justify-between min-h-[210px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#8a8d93]">{t.sessionsLive}</span>
              <span className="px-2 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
                {rooms.length ? Math.round((liveRoomsCount / rooms.length) * 100) : 0}% of rooms
              </span>
            </div>
            <div>
              <div className="font-display text-4xl sm:text-[42px] font-semibold tracking-tight text-[#0b0b0c] dark:text-white tabular-nums leading-none">
                {liveRoomsCount}
              </div>
              <p className="mt-2.5 text-xs text-[#8a8d93]">
                Restart lock active on live rooms
              </p>
            </div>
          </div>

          <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 flex flex-col justify-between min-h-[210px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#8a8d93]">{t.avgRecovery}</span>
              <span className="px-2 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold text-[#0b0b0c] dark:text-white tabular-nums">
                {kpi.recoveryTrend}
              </span>
            </div>
            <div>
              <div className="font-display text-4xl sm:text-[42px] font-semibold tracking-tight text-[#0b0b0c] dark:text-white tabular-nums leading-none">
                {kpi.avgRecovery} <span className="text-xl text-[#8a8d93] font-medium">min</span>
              </div>
              <p className="mt-2.5 text-xs text-[#8a8d93]">
                Median detection {kpi.detect} s via MQTT
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Split: Room Wall (8 cols) + Live Feed (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Room Wall */}
        <section className="lg:col-span-8 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-5 border-b border-[#0b0b0c]/6 dark:border-[#232326]">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
                Room wall
              </h2>
              <p className="text-xs text-[#8a8d93] mt-0.5">
                Silence means healthy · red means act · click any room to inspect
              </p>
            </div>

            {/* Filter Chips */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Building */}
              <div className="inline-flex items-center p-1 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c]">
                {(['ALL', 'S', 'A', 'B', 'C'] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBuildingFilter(b)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      buildingFilter === b
                        ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                        : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                    }`}
                  >
                    {b === 'ALL' ? 'All' : `Bldg ${b}`}
                  </button>
                ))}
              </div>

              {/* State */}
              <div className="inline-flex items-center p-1 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c]">
                {(['ALL', 'FAULT', 'HEALTHY'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStateFilter(s)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      stateFilter === s
                        ? s === 'FAULT'
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                        : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                    }`}
                  >
                    {s === 'ALL' ? 'Any state' : s === 'FAULT' ? 'Faults' : 'Healthy'}
                  </button>
                ))}
              </div>

              {/* Live Session */}
              <button
                type="button"
                onClick={() => setSessionFilter((v) => (v === 'ALL' ? 'LIVE' : 'ALL'))}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  sessionFilter === 'LIVE'
                    ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] border-transparent'
                    : 'border-[#0b0b0c]/12 dark:border-[#232326] text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                }`}
              >
                In session ({liveRoomsCount})
              </button>
            </div>
          </div>

          {filteredRooms.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <p className="text-sm font-medium text-[#0b0b0c] dark:text-white">
                No rooms match these filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setBuildingFilter('ALL');
                  setStateFilter('ALL');
                  setSessionFilter('ALL');
                }}
                className="text-xs font-semibold text-[#C8102E] hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
              {filteredRooms.map((room) => {
                const faulty = isRoomFaulty(room);
                const live = room.leds.session === 'active';

                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => onSelectRoom(room.id)}
                    className={`group relative text-left rounded-[18px] p-3.5 transition-all duration-150 cursor-pointer ${
                      brokerOffline
                        ? 'bg-hatched-steel opacity-60 border border-[#8a8d93]/30'
                        : faulty
                        ? 'bg-[#C8102E]/[0.03] dark:bg-[#C8102E]/[0.08] border-[1.5px] border-[#C8102E] hover:bg-[#C8102E]/[0.07]'
                        : 'bg-[#EFEFF0]/55 dark:bg-[#0b0b0c]/60 border border-[#0b0b0c]/6 dark:border-[#232326] hover:border-[#0b0b0c]/25 dark:hover:border-white/25 hover:bg-white dark:hover:bg-[#1a1a1d]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span
                        className={`font-display text-2xl font-bold tracking-tight tabular-nums leading-none ${
                          faulty && !brokerOffline
                            ? 'text-[#C8102E]'
                            : 'text-[#0b0b0c] dark:text-white'
                        }`}
                      >
                        {room.id}
                      </span>

                      {live && !brokerOffline ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-[#8a8d93]"
                          title="Restart blocked while presentation is live"
                        >
                          <Lock className="w-3 h-3" strokeWidth={1.5} />
                        </span>
                      ) : (
                        <ArrowUpRight
                          className="w-3.5 h-3.5 text-[#8a8d93] opacity-0 group-hover:opacity-100 transition-opacity"
                          strokeWidth={1.5}
                        />
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <LedStrip
                        leds={room.leds}
                        size="xs"
                        brokerOffline={brokerOffline}
                      />
                      {live && !brokerOffline && (
                        <span className="text-[10px] font-medium text-[#0b0b0c] dark:text-white/80 whitespace-nowrap">
                          {t.inSession}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Feed Card (Recent Activities) */}
        <section className="lg:col-span-4 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6">
          <div className="flex items-center justify-between pb-4 border-b border-[#0b0b0c]/6 dark:border-[#232326]">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
                Live feed
              </h2>
              <p className="text-xs text-[#8a8d93] mt-0.5">Latest room events</p>
            </div>
            <span className="font-mono text-[11px] text-[#8a8d93]">
              {brokerOffline ? 'Paused' : 'MQTT live'}
            </span>
          </div>

          <div className="mt-3 divide-y divide-[#0b0b0c]/6 dark:divide-[#232326]">
            {liveFeed.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectRoom(item.roomId)}
                className="w-full py-3.5 flex items-start justify-between gap-3 text-left hover:bg-[#EFEFF0]/50 dark:hover:bg-[#0b0b0c]/40 -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-display text-sm font-bold tabular-nums ${
                        item.isFault
                          ? 'text-[#C8102E]'
                          : 'text-[#0b0b0c] dark:text-white'
                      }`}
                    >
                      {item.roomId}
                    </span>
                    <span className="text-[#8a8d93]" aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] text-[#8a8d93] tabular-nums">
                      {item.time}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#0b0b0c]/80 dark:text-white/80 leading-snug truncate">
                    {item.title}
                  </p>
                </div>

                <span
                  className={`mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                    item.isFault
                      ? 'bg-[#C8102E]/10 text-[#C8102E]'
                      : 'bg-[#EFEFF0] dark:bg-[#232326] text-[#8a8d93]'
                  }`}
                >
                  {item.isFault ? 'Act' : 'Quiet'}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};