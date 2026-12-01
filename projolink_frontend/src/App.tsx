import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  AccountPermissions,
  AlertItem,
  AuditLogItem,
  BaseRole,
  CommandActionType,
  CommandLogItem,
  IncidentRecord,
  Language,
  MainTab,
  ManageSubTab,
  RoleDefinition,
  Room,
  RoomEvent,
  RoomScope,
  SystemSettings,
  TimelineBlock,
  UserAccount,
} from './types';
import { DEFAULT_SETTINGS, ROLE_PRESETS, TRANSLATIONS } from './data/mockData';
import * as API from './api/projolink';
import { ApiError, setUnauthorizedHandler } from './api/client';
import {
  ApiRoom,
  toAlert,
  toAudit,
  toCommand,
  toIncident,
  toRole,
  toRoom,
  toRoomEvent,
  toTimeline,
  toUser,
} from './api/adapters';
import { useLiveSocket, LiveEvent } from './api/useLiveSocket';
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

export default function App() {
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

  // System states
  const [brokerOffline, setBrokerOffline] = useState(false);
  const [isLoadingSkeleton, setIsLoadingSkeleton] = useState(false);
  const [simulatedRole, setSimulatedRole] = useState<Exclude<BaseRole, 'Custom'> | null>(null);
  const [forceEmptyAccounts, setForceEmptyAccounts] = useState(false);
  const [inactivityOpen, setInactivityOpen] = useState(false);
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const [undoBanner, setUndoBanner] = useState<{ userId: string; name: string } | null>(null);

  // Overlays
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Domain state: loaded from the FastAPI backend (no more mock data)
  const [me, setMe] = useState<UserAccount | null>(null);
  const [apiRooms, setApiRooms] = useState<ApiRoom[]>([]);
  const [roomEvents, setRoomEvents] = useState<Record<string, RoomEvent[]>>({});
  const [roomTimelines, setRoomTimelines] = useState<Record<string, TimelineBlock[]>>({});
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [commandLog, setCommandLog] = useState<CommandLogItem[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLogItem[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);

  // Components keep receiving the same Room[] shape as before.
  const rooms: Room[] = useMemo(
    () =>
      apiRooms.map((r) =>
        toRoom(r, { events: roomEvents[r.id], timeline24h: roomTimelines[r.id] })
      ),
    [apiRooms, roomEvents, roomTimelines]
  );

  const baseCurrentUser = (me ?? users.find((u) => u.isCurrentUser)) as UserAccount;

  const currentUser: UserAccount = simulatedRole
    ? {
        ...baseCurrentUser,
        role: simulatedRole,
        permissions: { ...ROLE_PRESETS[simulatedRole] },
      }
    : baseCurrentUser;

  // ---------------------------------------------------------------------------
  // Backend loading
  // ---------------------------------------------------------------------------
  const showNotice = (msg: string) => {
    setCommandNotice(msg);
    window.setTimeout(() => setCommandNotice(null), 4500);
  };
  const errorText = (e: unknown) =>
    e instanceof ApiError
      ? e.status >= 500
        ? 'The ProjoLink server had a problem. Check the backend terminal.'
        : e.message
      : 'Cannot reach the ProjoLink server. Is the backend running?';

  const permsRef = useRef<AccountPermissions | null>(null);
  permsRef.current = me?.permissions ?? null;

  const loadRooms = useCallback(async (): Promise<ApiRoom[]> => {
    try {
      const list = await API.listRooms();
      setApiRooms(list);
      return list;
    } catch {
      return []; // keep last known state on screen
    }
  }, []);

  const loadEvents = useCallback(async (roomIds: string[]) => {
    // Small batches so 40 rooms don't hit the backend all at once.
    for (let i = 0; i < roomIds.length; i += 6) {
      const batch = roomIds.slice(i, i + 6);
      const results = await Promise.all(
        batch.map((id) => API.roomEvents(id, 10).then((ev) => [id, ev] as const).catch(() => null))
      );
      setRoomEvents((prev) => {
        const next = { ...prev };
        results.forEach((r) => {
          if (r) next[r[0]] = r[1].map(toRoomEvent);
        });
        return next;
      });
    }
  }, []);

  const loadTimeline = useCallback(async (roomId: string) => {
    try {
      const blocks = await API.roomTimeline(roomId);
      setRoomTimelines((prev) => ({ ...prev, [roomId]: toTimeline(blocks) }));
    } catch {
      /* ignore */
    }
  }, []);

  const loadAlerts = useCallback(async () => {
    try {
      setAlerts((await API.listAlerts()).map(toAlert));
    } catch {
      /* ignore */
    }
  }, []);
  const loadIncidents = useCallback(async () => {
    try {
      setIncidents((await API.listIncidents()).map(toIncident));
    } catch {
      /* ignore */
    }
  }, []);
  const loadCommands = useCallback(async () => {
    try {
      setCommandLog((await API.listCommands()).map(toCommand));
    } catch {
      /* ignore */
    }
  }, []);
  const loadAudit = useCallback(async () => {
    if (!permsRef.current?.manageAccounts) return;
    try {
      setAuditLog((await API.listAudit()).map(toAudit));
    } catch {
      /* ignore */
    }
  }, []);
  const loadUsers = useCallback(async () => {
    if (!permsRef.current?.manageAccounts) return;
    try {
      setUsers((await API.listUsers()).map(toUser));
    } catch {
      /* ignore */
    }
  }, []);
  const loadRoles = useCallback(async () => {
    try {
      setRoles((await API.listRoles()).map(toRole));
    } catch {
      /* ignore */
    }
  }, []);
  const loadSettings = useCallback(async () => {
    try {
      setSettings(await API.getSettings());
    } catch {
      /* ignore */
    }
  }, []);

  const loadAll = useCallback(
    async (user: UserAccount) => {
      permsRef.current = user.permissions;
      setUsers([user]); // replaced by the full list for account managers
      setIsLoadingSkeleton(true);
      const [roomList] = await Promise.all([
        loadRooms(),
        loadAlerts(),
        loadIncidents(),
        loadCommands(),
        loadRoles(),
        loadSettings(),
        loadUsers(),
        loadAudit(),
      ]);
      setIsLoadingSkeleton(false);
      loadEvents(roomList.map((r) => r.id));
    },
    [loadRooms, loadAlerts, loadIncidents, loadCommands, loadRoles, loadSettings, loadUsers, loadAudit, loadEvents]
  );

  const startSession = (apiUser: Parameters<typeof toUser>[0]) => {
    const user = toUser(apiUser);
    setMe(user);
    setUserEmail(user.email);
    setLanguage(apiUser.language);
    if (apiUser.theme === 'dark') setIsDark(true);
    else if (apiUser.theme === 'light') setIsDark(false);
    setIsAuthenticated(true);
    loadAll(user);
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

  // Debounced reloads: a burst of live events triggers one fetch.
  const timers = useRef<Record<string, number>>({});
  const debounced = (key: string, fn: () => void, ms = 400) => {
    window.clearTimeout(timers.current[key]);
    timers.current[key] = window.setTimeout(fn, ms);
  };

  const onLiveEvent = (event: LiveEvent) => {
    switch (event.type) {
      case 'room.updated': {
        const room = event.data as unknown as ApiRoom;
        setApiRooms((prev) =>
          prev.some((r) => r.id === room.id)
            ? prev.map((r) => (r.id === room.id ? room : r))
            : [...prev, room]
        );
        debounced(`events-${room.id}`, () => loadEvents([room.id]));
        if (room.id === selectedRoomId) debounced(`timeline-${room.id}`, () => loadTimeline(room.id));
        break;
      }
      case 'room.deleted': {
        const id = (event.data as { id: string }).id;
        setApiRooms((prev) => prev.filter((r) => r.id !== id));
        break;
      }
      case 'alert.created':
      case 'alert.updated':
        debounced('alerts', () => {
          loadAlerts();
          loadIncidents();
          loadAudit();
        });
        break;
      case 'command.created':
      case 'command.updated':
        debounced('commands', () => {
          loadCommands();
          loadAudit();
        });
        break;
      case 'broker.status':
        setBrokerOffline(!(event.data as { online: boolean }).online);
        break;
    }
  };

  useLiveSocket(isAuthenticated, onLiveEvent, (connected) => {
    if (!connected) setBrokerOffline(true);
    else if (me) {
      // Reconnected: reload what may have changed while offline.
      loadRooms();
      loadAlerts();
      loadCommands();
    }
  });

  // Refresh "last heartbeat N s ago" and alert durations regularly.
  useEffect(() => {
    if (!isAuthenticated) return;
    const roomsTimer = window.setInterval(loadRooms, 15_000);
    const alertsTimer = window.setInterval(loadAlerts, 60_000);
    return () => {
      window.clearInterval(roomsTimer);
      window.clearInterval(alertsTimer);
    };
  }, [isAuthenticated, loadRooms, loadAlerts]);

  // Room detail needs its 24 h timeline and latest events.
  useEffect(() => {
    if (!selectedRoomId) return;
    loadTimeline(selectedRoomId);
    loadEvents([selectedRoomId]);
  }, [selectedRoomId, loadTimeline, loadEvents]);

  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Make the document itself non-scrollable once authenticated (the app shell manages scrolling)
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    if (isAuthenticated) {
      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
      html.style.height = '100%';
      body.style.height = '100%';
      body.style.margin = '0';
    } else {
      html.style.overflow = '';
      body.style.overflow = '';
      html.style.height = '';
      body.style.height = '';
    }
    return () => {
      html.style.overflow = '';
      body.style.overflow = '';
      html.style.height = '';
      body.style.height = '';
    };
  }, [isAuthenticated]);

  // 30-minute session inactivity timer
  useEffect(() => {
    if (!isAuthenticated) return;
    let idleTimer: number;
    const resetTimer = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setInactivityOpen(true);
      }, 30 * 60 * 1000);
    };
    resetTimer();
    window.addEventListener('mousemove', resetTimer);
    window.addEventListener('keydown', resetTimer);
    window.addEventListener('click', resetTimer);
    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('click', resetTimer);
    };
  }, [isAuthenticated]);

  // Auto-dismiss 10-second Undo banner
  useEffect(() => {
    if (!undoBanner) return;
    const t = window.setTimeout(() => setUndoBanner(null), 10000);
    return () => window.clearTimeout(t);
  }, [undoBanner]);

  // Global Ctrl+K / Cmd+K listener
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isAuthenticated && !teacherQrRoomId && !invitePreviewUserId) {
          setPaletteOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isAuthenticated, teacherQrRoomId, invitePreviewUserId]);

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

  // ---------------------------------------------------------------------------
  // Actions: every button now calls the backend, then refreshes from it.
  // ---------------------------------------------------------------------------
  const handleTakeAlert = async (alertId: string) => {
    try {
      const updated = toAlert(await API.acknowledgeAlert(alertId));
      setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      loadAudit();
    } catch (e) {
      showNotice(errorText(e));
      loadAlerts(); // the alert changed elsewhere: show its real state
    }
  };

  const handleResolveRoomFault = async (roomId: string) => {
    try {
      const room = await API.resolveRoom(roomId);
      setApiRooms((prev) => prev.map((r) => (r.id === room.id ? room : r)));
      loadAlerts();
      loadIncidents();
      loadEvents([roomId]);
      loadTimeline(roomId);
      loadAudit();
    } catch (e) {
      showNotice(errorText(e));
      loadRooms();
      loadAlerts();
    }
  };

  const handleResolveAlert = (alertId: string) => {
    const target = alerts.find((a) => a.id === alertId);
    if (target) {
      handleResolveRoomFault(target.roomId);
    }
  };

  const handleSaveAlertNotes = async (alertId: string, notes: string) => {
    try {
      const updated = toAlert(await API.saveAlertNotes(alertId, notes));
      setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    } catch (e) {
      showNotice(errorText(e));
      loadAlerts();
    }
  };

  const handleRunCommand = async (
    targetRoomIds: string[],
    action: CommandActionType,
    overrideReason?: string
  ) => {
    // "Simulate role" in the profile menu is a client-side preview: block locally like before.
    if (simulatedRole) {
      if (!currentUser.permissions.sendCommands) {
        showNotice(`Blocked: ${currentUser.role} accounts cannot publish commands to classroom gateways.`);
        return;
      }
      if (overrideReason && !currentUser.permissions.overrideBlockedCommands) {
        showNotice(`Blocked: ${currentUser.role} role cannot override live classroom session locks.`);
        return;
      }
    }
    // The backend checks permissions, room scope and the live-session lock, and audits everything.
    try {
      const cmd = toCommand(await API.sendCommand(targetRoomIds, action, overrideReason));
      setCommandLog((prev) => [cmd, ...prev.filter((c) => c.id !== cmd.id)]);
    } catch (e) {
      showNotice(e instanceof ApiError && e.status < 500 ? `Blocked: ${e.message}` : errorText(e));
    } finally {
      loadAudit();
      loadCommands();
    }
  };

  const handleRunDiagnostics = async (roomId: string) => {
    try {
      await API.runDiagnostics(roomId);
      loadEvents([roomId]);
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleTeacherReport = async (roomId: string) => {
    try {
      const link = await API.teacherLink(roomId);
      await API.teacherReport(link.token);
      loadAlerts();
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleAddRoom = async (newRoom: Room) => {
    try {
      await API.createRoom({
        id: newRoom.id,
        buildingId: newRoom.building,
        floor: newRoom.floor,
        projectorModel: newRoom.projectorModel,
        connectionMode: newRoom.connectionMode,
        pjlinkSupported: newRoom.pjlinkSupported,
        wifiSsid: newRoom.wifiSsid,
        mapPos: newRoom.mapPos,
      });
      await loadRooms();
      loadAudit();
      showNotice(`Room ${newRoom.id} registered. Pair its gateway with the Install wizard to start monitoring.`);
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleSaveSettings = async (next: SystemSettings) => {
    try {
      setSettings(await API.saveSettings(next));
      loadAudit();
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleUpdateRecipients = async (list: string[]) => {
    try {
      setSettings(await API.saveSettings({ emailRecipients: list }));
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const triggerSkeletonPreview = () => {
    navigateTopTab('overview');
    setIsLoadingSkeleton(true);
    setTimeout(() => setIsLoadingSkeleton(false), 1600);
  };

  // Account Lifecycle Handlers (audited by the backend)
  const roleIdFor = (role: BaseRole, current?: UserAccount) => {
    if (current?.roleId && current.role === role) return Number(current.roleId);
    const match =
      role === 'Custom'
        ? roles.find((r) => !r.builtIn) ?? roles.find((r) => r.baseRole === 'Technician')
        : roles.find((r) => r.builtIn && r.baseRole === role);
    return Number(match?.id ?? 0);
  };

  const accountAction = async (call: () => Promise<unknown>) => {
    try {
      await call();
    } catch (e) {
      showNotice(errorText(e));
    } finally {
      loadUsers();
      loadAudit();
    }
  };

  const handleCreateUser = (payload: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    role: BaseRole;
    permissions: AccountPermissions;
    roomScope: RoomScope;
    accessMode: 'invite' | 'temp_password';
    tempPassword?: string;
  }) =>
    accountAction(async () => {
      const res = await API.createUser({
        firstName: payload.firstName,
        lastName: payload.lastName,
        email: payload.email,
        phone: payload.phone || undefined,
        roleId: roleIdFor(payload.role),
        permissions: payload.permissions,
        roomScope: payload.roomScope,
        accessMode: payload.accessMode,
        tempPassword: payload.tempPassword,
      });
      if (res.devInviteUrl) console.info('[dev] Invitation link:', res.devInviteUrl);
      setUndoBanner({ userId: res.user.code, name: res.user.name });
    });

  const handleUndoCreateUser = (userId: string) => {
    setUndoBanner(null);
    return accountAction(() => API.deleteUser(userId, true));
  };

  const handleUpdateUser = (updated: UserAccount, summaryChange: string) =>
    accountAction(() =>
      API.updateUser(updated.id, {
        firstName: updated.firstName,
        lastName: updated.lastName,
        email: updated.email,
        phone: updated.phone ?? null,
        roleId: roleIdFor(updated.role, users.find((u) => u.id === updated.id)),
        customRoleLabel: updated.customRoleLabel ?? null,
        permissions: updated.permissions,
        roomScope: updated.roomScope,
        changeSummary: summaryChange,
      })
    );

  const handleResetPassword = (target: UserAccount) =>
    accountAction(() => API.sendPasswordReset(target.id));

  const handleForceSignOut = (target: UserAccount) =>
    accountAction(() => API.forceSignOut(target.id));

  const handleToggleDisable = (target: UserAccount) => {
    if (target.isCurrentUser) return;
    return accountAction(() =>
      target.status === 'disabled' ? API.enableUser(target.id) : API.disableUser(target.id)
    );
  };

  const handleDeleteUser = (target: UserAccount) => {
    if (target.isCurrentUser) return;
    return accountAction(() => API.deleteUser(target.id));
  };

  const handleResendInvite = (target: UserAccount) =>
    accountAction(() => API.resendInvite(target.id));

  const handleCancelInvite = (target: UserAccount) =>
    accountAction(() => API.cancelInvite(target.id));

  const handleResendAllExpired = () => accountAction(() => API.resendExpiredInvites());

  const handleAddCustomRole = async (roleDef: RoleDefinition) => {
    try {
      await API.createRole(roleDef.name, roleDef.summary, roleDef.permissions);
      loadRoles();
      loadAudit();
    } catch (e) {
      showNotice(errorText(e));
    }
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

  const handleRequestAccess = () => {
    API.requestAccess()
      .then(() => showNotice('Request sent to your administrators.'))
      .catch((e) => showNotice(errorText(e)));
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