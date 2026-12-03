import React, { useEffect, useState } from 'react';
import {
  LayoutGrid,
  Monitor,
  Bell,
  Clock,
  BarChart3,
  SlidersHorizontal,
  Terminal,
  HelpCircle,
  Sun,
  Moon,
  Search,
  WifiOff,
  Radio,
  Users,
} from 'lucide-react';
import { AuditLogItem, BaseRole, Language, MainTab, ManageSubTab, UserAccount } from './types';
import { ROLE_PRESETS } from './config/rolePresets';
import { TRANSLATIONS } from './i18n/translations';
import * as API from './api/projolink';
import { ApiError, setUnauthorizedHandler } from './api/client';
import { toUser } from './api/adapters';
import { errorText, useNotice } from './hooks/useNotice';
import { useProjoLinkData } from './hooks/useProjoLinkData';
import { useAppShell } from './hooks/useAppShell';
import { useUrlNavigation } from './hooks/useUrlNavigation';
import { useAlertActions } from './hooks/actions/useAlertActions';
import { useRoomActions } from './hooks/actions/useRoomActions';
import { useSettingsActions } from './hooks/actions/useSettingsActions';
import { useAccountActions } from './hooks/actions/useAccountActions';
import { LoginView } from './components/LoginView';
import { InvitationLoginView } from './components/InvitationLoginView';
import { OverviewView } from './components/OverviewView';
import { RoomsView } from './components/RoomsView';
import { RoomDetailView } from './components/RoomDetailView';
import { AlertsView } from './components/AlertsView';
import { HistoryView } from './components/HistoryView';
import { CommandsView } from './components/CommandsView';
import { StatisticsView } from './components/StatisticsView';
import { ManageView } from './components/ManageView';
import { TechnicalLogView } from './components/TechnicalLogView';
import { HelpView } from './components/HelpView';
import { TeacherWelcomeView } from './components/TeacherWelcomeView';
import {
  CommandPaletteModal,
  InactivityModal,
  NotFoundView,
  NotificationsDrawer,
  ProfilePopover,
} from './components/Overlays';
import { LedStrip } from './components/LedStrip';

/**
 * App shell: navigation state, session, and the page layout.
 *
 *   data      useProjoLinkData   everything loaded from the backend + live updates
 *   actions   hooks/actions/*    what each button does (alerts, rooms, settings, accounts)
 *   shell     useAppShell        dark mode, idle timeout, Ctrl+K
 *
 * The components in components/ only receive data and callbacks (presentational components).
 */
export default function App() {
  // ---- UI state ---------------------------------------------------------------------------------
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [userEmail, setUserEmail] = useState('');
  const [isDark, setIsDark] = useState(false);
  const [language, setLanguage] = useState<Language>('EN');

  // Navigation
  const [activeTab, setActiveTab] = useState<MainTab>('overview');
  const [manageSubTab, setManageSubTab] = useState<ManageSubTab>('rooms');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [commandsSubView, setCommandsSubView] = useState(false);
  const [teacherQrRoomId, setTeacherQrRoomId] = useState<string | null>(null);
  const [invitePreviewUserId, setInvitePreviewUserId] = useState<string | null>(null);
  const [show404, setShow404] = useState(false);

  // Simulation & UX
  const [brokerOffline, setBrokerOffline] = useState(false);
  const [isLoadingSkeleton, setIsLoadingSkeleton] = useState(false);
  const [simulatedRole, setSimulatedRole] = useState<Exclude<BaseRole, 'Custom'> | null>(null);
  const [forceEmptyAccounts, setForceEmptyAccounts] = useState(false);
  const [inactivityOpen, setInactivityOpen] = useState(false);
  const [undoBanner, setUndoBanner] = useState<{ userId: string; name: string } | null>(null);

  // Overlays
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // ---- data (from the backend) ----------------------------------------------------------------
  const { commandNotice, showNotice } = useNotice();
  const data = useProjoLinkData({ isAuthenticated, selectedRoomId, setBrokerOffline, setIsLoadingSkeleton });
  const { me, setMe, rooms, alerts, incidents, commandLog, users, setUsers, roles, auditLog, setAuditLog, settings } =
    data;

  const baseCurrentUser = (me ?? users.find((u) => u.isCurrentUser)) as UserAccount;

  const currentUser: UserAccount = simulatedRole
    ? {
        ...baseCurrentUser,
        role: simulatedRole,
        permissions: { ...ROLE_PRESETS[simulatedRole] },
      }
    : baseCurrentUser;

  // ---- session ------------------------------------------------------------------------------------
  const startSession = (apiUser: Parameters<typeof toUser>[0]) => {
    const user = toUser(apiUser);
    setMe(user);
    setUserEmail(user.email);
    setLanguage(apiUser.language);
    if (apiUser.theme === 'dark') setIsDark(true);
    else if (apiUser.theme === 'light') setIsDark(false);
    setIsAuthenticated(true);
    data.loadAll(user);
  };

  const endSession = () => {
    setIsAuthenticated(false);
    setMe(null);
    setSimulatedRole(null);
    setSelectedRoomId(null);
    setActiveTab('overview');
  };

  const handleSignOut = () => {
    // The request leaves with the session cookie first; the screen goes back to login right away,
    // even if the backend is slow or stopped.
    API.logout().catch(() => undefined);
    window.history.replaceState(null, '', '/'); // the next person who signs in starts on Overview
    endSession();
  };

  // Restore the session after a page reload (the cookie is still valid).
  useEffect(() => {
    setUnauthorizedHandler(endSession);
    API.me()
      .then(startSession)
      .catch(() => undefined)
      .finally(() => setAuthChecked(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useAppShell({
    isDark,
    isAuthenticated,
    paletteAllowed: isAuthenticated && !teacherQrRoomId && !invitePreviewUserId,
    undoBanner,
    clearUndoBanner: () => setUndoBanner(null),
    onIdle: () => setInactivityOpen(true),
    togglePalette: () => setPaletteOpen((prev) => !prev),
  });

  // Each page has its own address (reload, Back / Forward, shareable links).
  useUrlNavigation(
    isAuthenticated,
    { activeTab, manageSubTab, selectedRoomId, commandsSubView, show404 },
    { setActiveTab, setManageSubTab, setSelectedRoomId, setCommandsSubView, setShow404 }
  );

  const t = TRANSLATIONS[language];
  const activeAlertsCount = alerts.filter((a) => a.status === 'active').length;

  const appendAudit = (
    what: string,
    roomId = '—',
    result: AuditLogItem['result'] = 'Success',
    who = currentUser.name,
    extra?: Partial<AuditLogItem>
  ) => {
    setAuditLog((prev) => [
      {
        id: `AUD-${Math.floor(400 + Math.random() * 599)}`,
        who,
        what,
        roomId,
        when: 'Just now',
        result,
        ...extra,
      },
      ...prev,
    ]);
  };

  // ---- navigation ---------------------------------------------------------------------------------
  const openRoomDetail = (roomId: string) => {
    setShow404(false);
    setCommandsSubView(false);
    setSelectedRoomId(roomId);
    setActiveTab('rooms');
  };

  const navigateTopTab = (tab: MainTab) => {
    setShow404(false);
    setCommandsSubView(false);
    setSelectedRoomId(null);
    setActiveTab(tab);
  };

  // ---- actions: every button calls the backend, then refreshes from it --------------------------
  const { handleTakeAlert, handleResolveRoomFault, handleResolveAlert, handleSaveAlertNotes } =
    useAlertActions(data, showNotice);
  const { handleRunCommand, handleRunDiagnostics, handleTeacherReport, handleAddRoom } = useRoomActions(
    data,
    showNotice,
    currentUser,
    !!simulatedRole
  );
  const { handleSaveSettings, handleUpdateRecipients } = useSettingsActions(data, showNotice);
  const {
    handleCreateUser,
    handleUndoCreateUser,
    handleUpdateUser,
    handleResetPassword,
    handleForceSignOut,
    handleToggleDisable,
    handleDeleteUser,
    handleResendInvite,
    handleCancelInvite,
    handleResendAllExpired,
    handleAddCustomRole,
    handleRequestAccess,
  } = useAccountActions(data, showNotice, setUndoBanner);

  const triggerSkeletonPreview = () => {
    navigateTopTab('overview');
    setIsLoadingSkeleton(true);
    setTimeout(() => setIsLoadingSkeleton(false), 1600);
  };

  // Invitation screen preview (profile menu): stays a local preview. Real invitations
  // arrive by e-mail with a link to /invite/<token>.
  const handleActivateInvite = (userId: string) => {
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              status: 'active',
              inviteExpired: false,
              lastLogin: 'Just now',
            }
          : u
      )
    );
    setInvitePreviewUserId(null);
  };

  // Wait for the session check so a signed-in user doesn't see the login screen flash.
  if (!authChecked) return null;

  // 1. Login Screen
  if (!isAuthenticated || !me) {
    return (
      <LoginView
        onLogin={async (email, password) => {
          try {
            startSession(await API.login(email, password));
            return null;
          } catch (e) {
            return e instanceof ApiError && e.status < 500
              ? e.message
              : errorText(e);
          }
        }}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />
    );
  }

  // E. Invitation & First Login Preview Screen
  if (invitePreviewUserId) {
    const invitedUser =
      users.find((u) => u.id === invitePreviewUserId) ??
      users.find((u) => u.status === 'invited') ??
      users[0];
    return (
      <InvitationLoginView
        user={invitedUser}
        isDark={isDark}
        language={language}
        onChangeTheme={(dark) => setIsDark(dark)}
        onChangeLanguage={setLanguage}
        onActivate={handleActivateInvite}
        onRequestNewLink={(u) =>
          appendAudit(`Requested new 48 h invitation link`, '—', 'Success', u.name)
        }
        onExit={() => setInvitePreviewUserId(null)}
      />
    );
  }

  // 16. Teacher Welcome QR Page
  if (teacherQrRoomId) {
    const targetRoom = rooms.find((r) => r.id === teacherQrRoomId) ?? rooms[0];
    return (
      <TeacherWelcomeView
        room={targetRoom}
        onReportProblem={handleTeacherReport}
        onExit={() => setTeacherQrRoomId(null)}
      />
    );
  }

  const selectedRoom = selectedRoomId
    ? rooms.find((r) => r.id === selectedRoomId) ?? null
    : null;

  const topNavItems: { id: MainTab; label: string }[] = [
    { id: 'overview', label: t.overview },
    { id: 'rooms', label: t.rooms },
    { id: 'alerts', label: t.alerts },
    { id: 'history', label: t.history },
    { id: 'statistics', label: t.statistics },
    { id: 'manage', label: t.manage },
  ];

  return (
    // Full-viewport root: exactly the window size, never scrolls itself.
    <div
      dir={language === 'AR' ? 'rtl' : 'ltr'}
      className="h-screen h-dvh w-screen max-w-full overflow-hidden bg-[#F7F7F8] dark:bg-[#101012] transition-colors duration-200"
    >
      {/* App shell: edge-to-edge column (banner / header / body) */}
      <div className="h-full w-full flex flex-col overflow-hidden bg-[#F7F7F8] dark:bg-[#101012]">
        {/* 18. Broker Offline Slim Red Banner */}
        {brokerOffline && (
          <div className="shrink-0 bg-[#C8102E] text-white px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-medium">
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>Live data paused. Showing last known state, 2 min ago.</span>
            </div>
            <button
              type="button"
              onClick={() => setBrokerOffline(false)}
              className="px-3 py-1 rounded-full bg-[#0b0b0c] text-white text-[11px] font-semibold hover:bg-white hover:text-[#0b0b0c] transition-colors cursor-pointer"
            >
              Reconnect
            </button>
          </div>
        )}

        {/* Top Bar: Wordmark — Pill Navigation — Search / Bell / Profile (always stays in place) */}
        <header className="shrink-0 px-3 sm:px-7 py-3 sm:py-4 flex items-center justify-between gap-2 sm:gap-4 border-b border-[#0b0b0c]/6 dark:border-[#232326] bg-white/80 dark:bg-[#151517]/80 backdrop-blur-sm">
          {/* Left: ProjoLink wordmark + mini 4-LED identity */}
          <button
            type="button"
            onClick={() => navigateTopTab('overview')}
            className="flex items-center gap-3 shrink-0 cursor-pointer"
          >
            <LedStrip
              leds={{
                gateway: brokerOffline ? 'fault' : 'ok',
                internet: 'ok',
                projector: activeAlertsCount > 0 ? 'fault' : 'ok',
                session: 'active',
              }}
              size="xs"
              brokerOffline={brokerOffline}
            />
            <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#0b0b0c] dark:text-white whitespace-nowrap">
              ProjoLink
            </span>
          </button>

          {/* Center: Pill-shaped Top Navigation (active tab filled in dark) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex min-w-0 items-center gap-1 p-1.5 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c]"
          >
            {topNavItems.map((item) => {
              const isActive =
                !show404 && !commandsSubView && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTopTab(item.id)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                      : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'alerts' && activeAlertsCount > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                        isActive
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-[#C8102E]/12 text-[#C8102E]'
                      }`}
                    >
                      {activeAlertsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: Ctrl+K Trigger, Bell, Profile */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Jump or command"
              className="h-9 px-3 sm:px-3.5 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Jump or command...</span>
              <kbd className="hidden md:inline font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-[#151517] text-[#8a8d93] border border-[#0b0b0c]/10 dark:border-[#232326]">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              aria-label="Open notifications"
              className="relative h-9 w-9 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] flex items-center justify-center text-[#0b0b0c] dark:text-white hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" strokeWidth={1.5} />
              {activeAlertsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#C8102E]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              aria-label="Open profile menu"
              className="h-9 px-2.5 sm:pl-2 sm:pr-3 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
            >
              <span className="w-5 h-5 rounded-full bg-white/15 dark:bg-[#0b0b0c]/10 flex items-center justify-center text-[10px] font-bold">
                {`${currentUser.firstName[0] ?? 'K'}${currentUser.lastName[0] ?? 'B'}`.toUpperCase()}
              </span>
              <span className="hidden sm:inline">{currentUser.firstName}</span>
            </button>
          </div>
        </header>

        {/* Mobile/Tablet Secondary Pill Nav (scrolls horizontally inside itself only) */}
        <div className="lg:hidden shrink-0 px-3 sm:px-4 py-2.5 border-b border-[#0b0b0c]/6 dark:border-[#232326] bg-white/60 dark:bg-[#151517]/60 overflow-x-auto overflow-y-hidden flex items-center gap-1.5">
          {topNavItems.map((item) => {
            const isActive = !show404 && !commandsSubView && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTopTab(item.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                    : 'bg-[#EFEFF0] dark:bg-[#0b0b0c] text-[#8a8d93]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Shell Body: fixed Icon Rail + the ONLY scrolling region (main) */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Fixed left icon rail: full height of the body, never scrolls with the page.
              Narrower on phones, but always visible so no feature is hidden. */}
          <aside className="flex flex-col items-center justify-between h-full min-h-0 w-14 md:w-[68px] shrink-0 py-3 md:py-5 border-r border-[#0b0b0c]/6 dark:border-[#232326] bg-white/50 dark:bg-[#151517]/50 overflow-hidden">
            {/* Navigation icons: scroll inside the rail only if the window is extremely short */}
            <div className="flex flex-col items-center gap-2 min-h-0 flex-1 overflow-y-auto overflow-x-hidden w-full py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(
                [
                  {
                    id: 'rail-overview',
                    label: 'Overview',
                    icon: <LayoutGrid className="w-4 h-4" strokeWidth={1.5} />,
                    active: !commandsSubView && activeTab === 'overview',
                    onClick: () => navigateTopTab('overview'),
                  },
                  {
                    id: 'rail-rooms',
                    label: 'Rooms & Floor plan',
                    icon: <Monitor className="w-4 h-4" strokeWidth={1.5} />,
                    active: !commandsSubView && activeTab === 'rooms',
                    onClick: () => navigateTopTab('rooms'),
                  },
                  {
                    id: 'rail-commands',
                    label: 'Remote commands',
                    icon: <Radio className="w-4 h-4" strokeWidth={1.5} />,
                    active: commandsSubView,
                    onClick: () => {
                      setShow404(false);
                      setSelectedRoomId(null);
                      setCommandsSubView(true);
                    },
                  },
                  {
                    id: 'rail-history',
                    label: 'History',
                    icon: <Clock className="w-4 h-4" strokeWidth={1.5} />,
                    active: !commandsSubView && activeTab === 'history',
                    onClick: () => navigateTopTab('history'),
                  },
                  {
                    id: 'rail-stats',
                    label: 'Statistics',
                    icon: <BarChart3 className="w-4 h-4" strokeWidth={1.5} />,
                    active: !commandsSubView && activeTab === 'statistics',
                    onClick: () => navigateTopTab('statistics'),
                  },
                  {
                    id: 'rail-manage',
                    label: 'Manage & Compatibility',
                    icon: <SlidersHorizontal className="w-4 h-4" strokeWidth={1.5} />,
                    active: !commandsSubView && activeTab === 'manage' && manageSubTab !== 'users',
                    onClick: () => {
                      navigateTopTab('manage');
                      if (manageSubTab === 'users') setManageSubTab('rooms');
                    },
                  },
                  {
                    id: 'rail-accounts',
                    label: 'Accounts & permissions',
                    icon: <Users className="w-4 h-4" strokeWidth={1.5} />,
                    active: !commandsSubView && activeTab === 'manage' && manageSubTab === 'users',
                    onClick: () => {
                      navigateTopTab('manage');
                      setManageSubTab('users');
                    },
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onClick={item.onClick}
                  className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    item.active
                      ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                      : 'text-[#8a8d93] hover:bg-[#EFEFF0] dark:hover:bg-[#232326] hover:text-[#0b0b0c] dark:hover:text-white'
                  }`}
                >
                  {item.icon}
                </button>
              ))}
            </div>

            {/* Bottom buttons: Technical log, Help, Theme. shrink-0 pins them in view at all times. */}
            <div className="flex flex-col items-center gap-2 shrink-0 pt-2">
              <button
                type="button"
                title="Technical MQTT log (debug)"
                aria-label="Technical MQTT log"
                onClick={() => navigateTopTab('debug')}
                className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  activeTab === 'debug'
                    ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                    : 'text-[#8a8d93] hover:bg-[#EFEFF0] dark:hover:bg-[#232326] hover:text-[#0b0b0c] dark:hover:text-white'
                }`}
              >
                <Terminal className="w-4 h-4" strokeWidth={1.5} />
              </button>

              <button
                type="button"
                title="Help & LED legend"
                aria-label="Help & LED legend"
                onClick={() => navigateTopTab('help')}
                className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  activeTab === 'help'
                    ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                    : 'text-[#8a8d93] hover:bg-[#EFEFF0] dark:hover:bg-[#232326] hover:text-[#0b0b0c] dark:hover:text-white'
                }`}
              >
                <HelpCircle className="w-4 h-4" strokeWidth={1.5} />
              </button>

              <button
                type="button"
                title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label="Toggle light/dark mode"
                onClick={() => setIsDark((d) => !d)}
                className="h-10 w-10 shrink-0 rounded-full border border-[#0b0b0c]/10 dark:border-[#232326] flex items-center justify-center text-[#0b0b0c] dark:text-white hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] transition-colors cursor-pointer"
              >
                {isDark ? (
                  <Sun className="w-4 h-4" strokeWidth={1.5} />
                ) : (
                  <Moon className="w-4 h-4" strokeWidth={1.5} />
                )}
              </button>
            </div>
          </aside>

          {/* Main Content Viewport: the only vertical scroller; no horizontal scroll */}
          <main className="flex-1 min-w-0 min-h-0 h-full overflow-y-auto overflow-x-hidden p-3 sm:p-6 lg:p-8">
            {show404 ? (
              <NotFoundView onBackOverview={() => navigateTopTab('overview')} />
            ) : commandsSubView ? (
              <CommandsView
                rooms={rooms}
                commandLog={commandLog}
                onRunCommand={handleRunCommand}
              />
            ) : selectedRoom ? (
              <RoomDetailView
                room={selectedRoom}
                onBack={() => setSelectedRoomId(null)}
                onRunCommand={handleRunCommand}
                onRunDiagnostics={handleRunDiagnostics}
                onResolveRoomFault={handleResolveRoomFault}
                onOpenTeacherView={(rid) => setTeacherQrRoomId(rid)}
                brokerOffline={brokerOffline}
                latestCommand={commandLog.find((c) => c.rooms.includes(selectedRoom.id))}
              />
            ) : activeTab === 'overview' ? (
              <OverviewView
                rooms={rooms}
                onSelectRoom={openRoomDetail}
                onNavigateAlerts={() => navigateTopTab('alerts')}
                brokerOffline={brokerOffline}
                isLoading={isLoadingSkeleton}
                language={language}
                incidents={incidents}
                firstName={currentUser.firstName}
              />
            ) : activeTab === 'rooms' ? (
              <RoomsView
                rooms={rooms}
                onSelectRoom={openRoomDetail}
                onRunCommand={handleRunCommand}
                onOpenTeacherView={(rid) => setTeacherQrRoomId(rid)}
                brokerOffline={brokerOffline}
              />
            ) : activeTab === 'alerts' ? (
              <AlertsView
                alerts={alerts}
                onTakeAlert={handleTakeAlert}
                onResolveAlert={handleResolveAlert}
                onSaveNotes={handleSaveAlertNotes}
                onOpenRoom={openRoomDetail}
                emailRecipients={settings.emailRecipients}
                onUpdateRecipients={handleUpdateRecipients}
                onBackOverview={() => navigateTopTab('overview')}
              />
            ) : activeTab === 'history' ? (
              <HistoryView incidents={incidents} onOpenRoom={openRoomDetail} />
            ) : activeTab === 'statistics' ? (
              <StatisticsView roomCount={rooms.length} />
            ) : activeTab === 'manage' ? (
              <ManageView
                subTab={manageSubTab}
                onChangeSubTab={setManageSubTab}
                rooms={rooms}
                onAddRoom={handleAddRoom}
                users={users}
                roles={roles}
                currentUser={currentUser}
                forceEmptyAccounts={forceEmptyAccounts}
                undoBanner={undoBanner}
                onDismissUndo={() => setUndoBanner(null)}
                onUndoCreateUser={handleUndoCreateUser}
                onCreateUser={handleCreateUser}
                onUpdateUser={handleUpdateUser}
                onResetPassword={handleResetPassword}
                onForceSignOut={handleForceSignOut}
                onToggleDisable={handleToggleDisable}
                onDeleteUser={handleDeleteUser}
                onResendInvite={handleResendInvite}
                onCancelInvite={handleCancelInvite}
                onResendAllExpired={handleResendAllExpired}
                onAddCustomRole={handleAddCustomRole}
                onPreviewInvite={(uid) => setInvitePreviewUserId(uid)}
                onBackOverview={() => navigateTopTab('overview')}
                onRequestAccess={handleRequestAccess}
                settings={settings}
                onSaveSettings={handleSaveSettings}
                onApplyTheme={(pref) => {
                  if (pref === 'dark') setIsDark(true);
                  else if (pref === 'light') setIsDark(false);
                  else
                    setIsDark(
                      window.matchMedia('(prefers-color-scheme: dark)').matches
                    );
                }}
                auditLog={auditLog}
              />
            ) : activeTab === 'debug' ? (
              <TechnicalLogView />
            ) : (
              <HelpView />
            )}
          </main>
        </div>
      </div>

      {/* Command notice toast: fixed to the viewport, outside the scrolling region */}
      {commandNotice && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:bottom-6 sm:right-6 z-40 sm:max-w-md rounded-full bg-[#C8102E] text-white px-5 py-3 text-xs font-semibold shadow-xl">
          {commandNotice}
        </div>
      )}

      {/* Global Overlays */}
      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        rooms={rooms}
        incidentCount={incidents.length}
        onSelectRoom={openRoomDetail}
        onRunCommand={handleRunCommand}
        onNavigate={(target) => {
          if (target === 'compatibility') {
            navigateTopTab('manage');
            setManageSubTab('compatibility');
          } else if (target === 'accounts') {
            navigateTopTab('manage');
            setManageSubTab('users');
          } else {
            navigateTopTab(target as MainTab);
          }
        }}
        onToggleTheme={() => setIsDark((d) => !d)}
      />

      <NotificationsDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        alerts={alerts}
        onTakeAlert={handleTakeAlert}
        onOpenRoom={openRoomDetail}
      />

      <ProfilePopover
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        currentUser={currentUser}
        simulatedRole={simulatedRole}
        onChangeSimulatedRole={setSimulatedRole}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        language={language}
        onChangeLanguage={setLanguage}
        brokerOffline={brokerOffline}
        onToggleBrokerOffline={() => setBrokerOffline((b) => !b)}
        forceEmptyAccounts={forceEmptyAccounts}
        onToggleEmptyAccounts={() => {
          setForceEmptyAccounts((v) => !v);
          navigateTopTab('manage');
          setManageSubTab('users');
        }}
        onPreviewInvite={() => {
          const target = users.find((u) => u.status === 'invited') ?? users[0];
          setInvitePreviewUserId(target.id);
        }}
        onPreviewInactivity={() => setInactivityOpen(true)}
        onTriggerSkeleton={triggerSkeletonPreview}
        onTrigger404={() => setShow404(true)}
        onOpenTeacherQr={() => setTeacherQrRoomId('S12')}
        onSignOut={() => {
          setProfileOpen(false);
          handleSignOut();
        }}
      />

      <InactivityModal
        open={inactivityOpen}
        onStaySignedIn={() => setInactivityOpen(false)}
        onSignOut={() => {
          setInactivityOpen(false);
          handleSignOut();
        }}
      />
    </div>
  );
}