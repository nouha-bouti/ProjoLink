import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  X,
  ArrowRight,
  LogOut,
  Moon,
  Sun,
  WifiOff,
  QrCode,
  AlertOctagon,
  Loader,
  Clock,
  UserPlus,
  Users,
} from 'lucide-react';
import { AlertItem, BaseRole, CommandActionType, Language, Room, UserAccount } from '../types';
import { LedStrip } from './LedStrip';

/* Global Ctrl+K Command Palette */
interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  rooms: Room[];
  onSelectRoom: (roomId: string) => void;
  onRunCommand: (rooms: string[], action: CommandActionType) => void;
  onNavigate: (tab: string) => void;
  onToggleTheme: () => void;
  incidentCount?: number;
}

export const CommandPaletteModal: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  rooms,
  incidentCount,
  onSelectRoom,
  onRunCommand,
  onNavigate,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items: {
      id: string;
      label: string;
      hint: string;
      run: () => void;
    }[] = [];

    // Direct room matches
    rooms.forEach((r) => {
      const goLabel = `Go to room ${r.id}`;
      const restartLabel = `Restart gateway ${r.id}`;
      if (
        !q ||
        r.id.toLowerCase().includes(q) ||
        goLabel.toLowerCase().includes(q)
      ) {
        items.push({
          id: `go-${r.id}`,
          label: goLabel,
          hint: `${r.buildingName} · ${r.projectorModel}`,
          run: () => {
            onSelectRoom(r.id);
            onClose();
          },
        });
      }
      if (q && (restartLabel.toLowerCase().includes(q) || q.includes('restart'))) {
        if (r.id.toLowerCase().includes(q.replace('restart', '').replace('gateway', '').trim()) || !q.replace('restart', '').replace('gateway', '').trim()) {
          items.push({
            id: `rst-${r.id}`,
            label: restartLabel,
            hint: r.leds.session === 'active' ? 'Blocked (in session)' : 'Reboot gateway',
            run: () => {
              if (r.leds.session !== 'active') {
                onRunCommand([r.id], 'reboot_gateway');
              } else {
                onSelectRoom(r.id);
              }
              onClose();
            },
          });
        }
      }
    });

    // Global views
    const navItems = [
      { id: 'nav-overview', label: 'Go to Overview', hint: 'Home dashboard', tab: 'overview' },
      { id: 'nav-alerts', label: 'Open Alerts', hint: 'Active fault queue', tab: 'alerts' },
      { id: 'nav-history', label: 'Open History', hint: incidentCount != null ? `${incidentCount} incidents & CSV` : 'Incidents & CSV', tab: 'history' },
      { id: 'nav-stats', label: 'Open Statistics', hint: 'Before vs After evaluation', tab: 'statistics' },
      { id: 'nav-compat', label: 'Run Compatibility Check', hint: 'Will this room work?', tab: 'compatibility' },
      { id: 'nav-accounts', label: 'Open Accounts & permissions', hint: 'Manage team access', tab: 'accounts' },
      { id: 'nav-debug', label: 'Open Technical Log', hint: 'Live MQTT stream', tab: 'debug' },
      { id: 'nav-help', label: 'Open Help & LED Legend', hint: 'Hardware guide', tab: 'help' },
    ];

    navItems.forEach((n) => {
      if (!q || n.label.toLowerCase().includes(q) || n.hint.toLowerCase().includes(q)) {
        items.push({
          id: n.id,
          label: n.label,
          hint: n.hint,
          run: () => {
            onNavigate(n.tab);
            onClose();
          },
        });
      }
    });

    if (!q || 'toggle dark light theme'.includes(q)) {
      items.push({
        id: 'theme-toggle',
        label: 'Toggle light / dark theme',
        hint: 'Appearance',
        run: () => {
          onToggleTheme();
          onClose();
        },
      });
    }

    return items.slice(0, 9);
  }, [query, rooms, onSelectRoom, onRunCommand, onNavigate, onToggleTheme, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4 bg-[#0b0b0c]/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/12 dark:border-[#232326] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 flex items-center gap-3 border-b border-[#0b0b0c]/8 dark:border-[#232326]">
          <Search className="w-4 h-4 text-[#8a8d93] shrink-0" strokeWidth={1.5} />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && suggestions[0]) {
                suggestions[0].run();
              }
            }}
            placeholder='Try "go to room S12" or "restart gateway S12"...'
            className="flex-1 bg-transparent text-sm text-[#0b0b0c] dark:text-white placeholder:text-[#8a8d93] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-[#EFEFF0] dark:bg-[#0b0b0c] text-[#8a8d93] cursor-pointer"
          >
            ESC
          </button>
        </div>

        <div className="p-2 max-h-80 overflow-y-auto divide-y divide-[#0b0b0c]/4 dark:divide-[#232326]/60">
          {suggestions.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8a8d93]">
              No matching rooms or commands.
            </div>
          ) : (
            suggestions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.run}
                className="w-full px-3.5 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-left hover:bg-[#EFEFF0]/80 dark:hover:bg-[#0b0b0c] transition-colors cursor-pointer"
              >
                <div>
                  <div className="text-xs sm:text-sm font-semibold text-[#0b0b0c] dark:text-white">
                    {item.label}
                  </div>
                  <div className="text-[11px] text-[#8a8d93]">{item.hint}</div>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

/* Notifications Panel */
interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
  alerts: AlertItem[];
  onTakeAlert: (id: string) => void;
  onOpenRoom: (roomId: string) => void;
}

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({
  open,
  onClose,
  alerts,
  onTakeAlert,
  onOpenRoom,
}) => {
  if (!open) return null;

  const today = alerts.slice(0, 3);
  const earlier = alerts.slice(3);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0b0b0c]/40 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white dark:bg-[#151517] h-full p-6 flex flex-col justify-between border-l border-[#0b0b0c]/10 dark:border-[#232326] shadow-2xl overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-[#0b0b0c]/8 dark:border-[#232326]">
            <div>
              <h3 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
                Notifications
              </h3>
              <p className="text-xs text-[#8a8d93] mt-0.5">
                Live classroom alerts and technician handoffs
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-semibold text-[#8a8d93]">Today</div>
            {today.map((a) => (
              <div
                key={a.id}
                className="p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c] flex items-start justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    onOpenRoom(a.roomId);
                    onClose();
                  }}
                  className="text-left flex-1 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-display text-base font-bold tabular-nums ${
                        a.status === 'active'
                          ? 'text-[#C8102E]'
                          : 'text-[#0b0b0c] dark:text-white'
                      }`}
                    >
                      {a.roomId}
                    </span>
                    <span className="font-mono text-[11px] text-[#8a8d93]">{a.openedAt}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#0b0b0c] dark:text-white/90">
                    {a.title}
                  </p>
                </button>

                {a.status === 'active' ? (
                  <button
                    type="button"
                    onClick={() => onTakeAlert(a.id)}
                    className="px-3 py-1.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-[11px] font-semibold shrink-0 cursor-pointer"
                  >
                    Take it
                  </button>
                ) : (
                  <span className="text-[11px] text-[#8a8d93] shrink-0 capitalize">
                    {a.status}
                  </span>
                )}
              </div>
            ))}
          </div>

          {earlier.length > 0 && (
            <div className="space-y-3">
              <div className="text-[11px] font-semibold text-[#8a8d93]">Earlier</div>
              {earlier.map((a) => (
                <div
                  key={a.id}
                  className="p-4 rounded-[18px] border border-[#0b0b0c]/8 dark:border-[#232326] flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-bold tabular-nums">
                        {a.roomId}
                      </span>
                      <span className="font-mono text-[11px] text-[#8a8d93]">{a.openedAt}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#8a8d93]">{a.title}</p>
                  </div>
                  <span className="text-[11px] text-[#8a8d93]">Resolved</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
};

/* Profile Popover Menu */
interface ProfilePopoverProps {
  open: boolean;
  onClose: () => void;
  currentUser: UserAccount;
  simulatedRole: Exclude<BaseRole, 'Custom'> | null;
  onChangeSimulatedRole: (role: Exclude<BaseRole, 'Custom'> | null) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  brokerOffline: boolean;
  onToggleBrokerOffline: () => void;
  forceEmptyAccounts: boolean;
  onToggleEmptyAccounts: () => void;
  onPreviewInvite: () => void;
  onPreviewInactivity: () => void;
  onTriggerSkeleton: () => void;
  onTrigger404: () => void;
  onOpenTeacherQr: () => void;
  onSignOut: () => void;
}

export const ProfilePopover: React.FC<ProfilePopoverProps> = ({
  open,
  onClose,
  currentUser,
  simulatedRole,
  onChangeSimulatedRole,
  isDark,
  onToggleTheme,
  language,
  onChangeLanguage,
  brokerOffline,
  onToggleBrokerOffline,
  forceEmptyAccounts,
  onToggleEmptyAccounts,
  onPreviewInvite,
  onPreviewInactivity,
  onTriggerSkeleton,
  onTrigger404,
  onOpenTeacherQr,
  onSignOut,
}) => {
  if (!open) return null;

  const activeRole = simulatedRole ?? (currentUser.role === 'Custom' ? 'Technician' : currentUser.role);

  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute right-4 sm:right-8 top-20 w-80 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] shadow-2xl p-4 space-y-4 max-h-[82vh] overflow-y-auto"
      >
        <div className="pb-3 border-b border-[#0b0b0c]/8 dark:border-[#232326]">
          <div className="font-display text-base font-semibold text-[#0b0b0c] dark:text-white">
            {currentUser.name}
          </div>
          <div className="text-xs text-[#8a8d93] truncate">{currentUser.email}</div>
          <div className="mt-1 text-[11px] font-semibold text-[#0b0b0c] dark:text-white">
            {currentUser.role} ·{' '}
            {currentUser.roomScope.allRooms
              ? 'All rooms'
              : `Scoped (${currentUser.roomScope.buildings.join(', ') || currentUser.roomScope.rooms.join(', ')})`}
          </div>
        </div>

        {/* Theme & Language */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full px-3 py-2 rounded-2xl bg-[#EFEFF0]/70 dark:bg-[#0b0b0c] flex items-center justify-between text-xs font-semibold cursor-pointer"
          >
            <span>Theme</span>
            <span className="inline-flex items-center gap-1.5">
              {isDark ? <Moon className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />}
              {isDark ? 'Dark' : 'Light'}
            </span>
          </button>

          <div className="flex items-center justify-between px-3 py-2 rounded-2xl bg-[#EFEFF0]/70 dark:bg-[#0b0b0c]">
            <span className="text-xs font-semibold">Language</span>
            <div className="inline-flex items-center gap-1">
              {(['FR', 'EN', 'AR'] as Language[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onChangeLanguage(lang)}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                    language === lang
                      ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                      : 'text-[#8a8d93]'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>

          <div className="px-3 py-2 rounded-2xl bg-[#EFEFF0]/70 dark:bg-[#0b0b0c] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Role preview</span>
              {simulatedRole && (
                <button
                  type="button"
                  onClick={() => onChangeSimulatedRole(null)}
                  className="text-[10px] font-semibold text-[#C8102E] cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['Admin', 'Technician', 'Read-only'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onChangeSimulatedRole(r === 'Admin' ? null : r)}
                  className={`py-1 rounded-full text-[10px] font-semibold cursor-pointer ${
                    activeRole === r
                      ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                      : 'text-[#8a8d93]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* System State & Previews */}
        <div className="pt-2 border-t border-[#0b0b0c]/8 dark:border-[#232326] space-y-1">
          <div className="px-2 pb-1 text-[10px] font-semibold text-[#8a8d93]">
            System state &amp; previews
          </div>
          <button
            type="button"
            onClick={() => {
              onPreviewInvite();
              onClose();
            }}
            className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
            <span>Invitation &amp; first-login screen</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onToggleEmptyAccounts();
              onClose();
            }}
            className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
              <span>Empty Accounts state</span>
            </span>
            <span className="font-mono text-[10px] text-[#0b0b0c] dark:text-white">
              {forceEmptyAccounts ? 'ON' : 'OFF'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onPreviewInactivity();
              onClose();
            }}
            className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
            <span>30m inactivity prompt</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenTeacherQr();
              onClose();
            }}
            className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
            <span>Teacher welcome QR page</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onToggleBrokerOffline();
              onClose();
            }}
            className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
              <span>Broker offline banner</span>
            </span>
            <span className="font-mono text-[10px] text-[#C8102E]">
              {brokerOffline ? 'ON' : 'OFF'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onTriggerSkeleton();
              onClose();
            }}
            className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 cursor-pointer"
          >
            <Loader className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
            <span>Preview loading skeletons</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onTrigger404();
              onClose();
            }}
            className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 cursor-pointer"
          >
            <AlertOctagon className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
            <span>Preview 404 screen</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#C8102E] inline-flex items-center justify-center gap-2 hover:bg-[#C8102E]/8 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );
};

/* 18. 404 / Error Screen */
export const NotFoundView: React.FC<{ onBackOverview: () => void }> = ({
  onBackOverview,
}) => {
  return (
    <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] py-20 px-6 flex flex-col items-center justify-center text-center gap-6">
      <div className="font-display text-7xl sm:text-8xl font-bold tracking-tight text-[#8a8d93] tabular-nums leading-none">
        404
      </div>
      <LedStrip
        leds={{ gateway: 'ok', internet: 'ok', projector: 'fault', session: 'idle' }}
        size="lg"
      />
      <div className="space-y-1.5 max-w-sm">
        <h2 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
          Classroom or route not found
        </h2>
        <p className="text-xs sm:text-sm text-[#8a8d93]">
          That gateway address does not exist on this campus broker.
        </p>
      </div>
      <button
        type="button"
        onClick={onBackOverview}
        className="px-6 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold cursor-pointer"
      >
        Back to Overview
      </button>
    </div>
  );
};

/* Session Inactivity Prompt (30 min idle) */
export const InactivityModal: React.FC<{
  open: boolean;
  onStaySignedIn: () => void;
  onSignOut: () => void;
}> = ({ open, onStaySignedIn, onSignOut }) => {
  const [secondsLeft, setSecondsLeft] = useState(120);

  useEffect(() => {
    if (!open) {
      setSecondsLeft(120);
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          onSignOut();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, onSignOut]);

  if (!open) return null;

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b0b0c]/55 backdrop-blur-[2px]">
      <div className="w-full max-w-sm rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] p-6 sm:p-7 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="w-10 h-10 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] flex items-center justify-center text-[#0b0b0c] dark:text-white">
            <Clock className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <span className="font-mono text-xs font-semibold text-[#C8102E] tabular-nums">
            {mins}:{secs}
          </span>
        </div>

        <div>
          <h2 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
            Still there?
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-[#8a8d93] leading-relaxed">
            Your ProjoLink session has been idle for 30 minutes and will lock shortly to protect classroom gateways.
          </p>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onStaySignedIn}
            className="flex-1 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold cursor-pointer"
          >
            Stay signed in
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
};