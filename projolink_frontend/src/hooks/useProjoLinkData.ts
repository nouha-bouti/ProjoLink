/**
 * Store of everything the console shows, loaded from the FastAPI backend.
 *
 * - Loaders (loadRooms, loadAlerts...) fetch one domain and keep the last known state on error.
 * - Observer: the WebSocket listener below reacts to live events (room.updated, alert.created...)
 *   and refreshes only what changed, with a short debounce so a burst gives one request.
 * - Components still receive the same Room[] / AlertItem[] shapes as in the design
 *   (adapters.ts converts the API JSON: Adapter pattern).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as API from '../api/projolink';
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
} from '../api/adapters';
import { LiveEvent, useLiveSocket } from '../api/useLiveSocket';
import { DEFAULT_SETTINGS } from '../config/defaultSettings';
import {
  AccountPermissions,
  AlertItem,
  AuditLogItem,
  CommandLogItem,
  IncidentRecord,
  RoleDefinition,
  Room,
  RoomEvent,
  SystemSettings,
  TimelineBlock,
  UserAccount,
} from '../types';

// Same order as the backend (building, floor, id), so a room added live lands in its place.
const byBackendOrder = (a: ApiRoom, b: ApiRoom) =>
  a.building.localeCompare(b.building) || a.floor - b.floor || a.id.localeCompare(b.id);

interface StoreOptions {
  isAuthenticated: boolean;
  selectedRoomId: string | null;
  setBrokerOffline: (offline: boolean) => void;
  setIsLoadingSkeleton: (loading: boolean) => void;
}

export function useProjoLinkData({
  isAuthenticated,
  selectedRoomId,
  setBrokerOffline,
  setIsLoadingSkeleton,
}: StoreOptions) {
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

  const permsRef = useRef<AccountPermissions | null>(null);
  permsRef.current = me?.permissions ?? null;

  // ---- loaders ------------------------------------------------------------------------------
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
    [loadRooms, loadAlerts, loadIncidents, loadCommands, loadRoles, loadSettings, loadUsers, loadAudit, loadEvents,
      setIsLoadingSkeleton]
  );

  // ---- live updates (Observer) ---------------------------------------------------------------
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
            : [...prev, room].sort(byBackendOrder)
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

  return {
    me, setMe, apiRooms, setApiRooms, rooms, alerts, setAlerts, incidents, commandLog, setCommandLog,
    users, setUsers, roles, auditLog, setAuditLog, settings, setSettings,
    loadRooms, loadEvents, loadTimeline, loadAlerts, loadIncidents, loadCommands, loadAudit, loadUsers,
    loadRoles, loadSettings, loadAll,
  };
}

export type ProjoLinkData = ReturnType<typeof useProjoLinkData>;
