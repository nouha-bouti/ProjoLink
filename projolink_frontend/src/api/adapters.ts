// Converts backend JSON into the exact frontend types the components already use,
// including the display strings ("Today · 10:42", "18 min ago", "Pass (18 ms)"...).
// Components stay untouched: they keep receiving Room, AlertItem, IncidentRecord, etc.

import {
  AccountPermissions,
  AlertItem,
  AuditLogItem,
  BuildingId,
  CommandActionType,
  CommandLogItem,
  FourLedState,
  IncidentRecord,
  RoleDefinition,
  Room,
  RoomEvent,
  SystemSettings,
  TimelineBlock,
  UserAccount,
  BaseRole,
} from '../types';

// ---------- Backend shapes (camelCase JSON from FastAPI) ----------

export interface ApiRoom {
  id: string;
  name: string;
  building: string;
  buildingName: string;
  floor: number;
  leds: FourLedState;
  gatewayVersion: string | null;
  lastUpdate: string | null;
  lastHeartbeatAt: string | null;
  lastHeartbeatSec: number | null;
  latencyMs: number | null;
  wifiSignalDbm: number | null;
  wifiChannel: number | null;
  wifiSsid: string | null;
  internetTest: { ok: boolean | null; latencyMs: number | null; error: string | null };
  projectorReachable: string | null;
  projectorModel: string | null;
  connectionMode: 'Ethernet' | 'Wi-Fi client';
  pjlinkSupported: boolean;
  diagnosisHeadline: string | null;
  diagnosisNextStep: string | null;
  faultSinceMin: number | null;
  mapPos: { x: number; y: number; w: number; h: number };
}

export interface ApiRoomEvent {
  id: number;
  at: string;
  kind: RoomEvent['kind'];
  title: string;
}

export interface ApiTimelineBlock {
  hour: number;
  gateway: 'ok' | 'fault';
  internet: 'ok' | 'fault';
  projector: 'ok' | 'fault';
  session: 'active' | 'idle';
}

export interface ApiAlert {
  id: number;
  code: string;
  roomId: string;
  title: string;
  detail: string;
  severity: AlertItem['severity'];
  status: AlertItem['status'];
  openedAt: string;
  durationMinutes: number;
  assignedTo: string | null;
  notes: string;
  ledsSnapshot: FourLedState;
  suggestedFix: string;
}

export interface ApiIncident {
  id: number;
  code: string;
  roomId: string;
  faultLabel: IncidentRecord['faultType'];
  startedAt: string;
  detectedAfterSec: number;
  recoveredAfterMin: number;
  durationMin: number;
  resolvedBy: string;
  timeline: { at: string; label: string; kind: 'fault' | 'info' | 'ok' }[];
}

export interface ApiCommand {
  id: number;
  code: string;
  rooms: string[];
  action: CommandActionType;
  actionLabel: string;
  issuedBy: string;
  issuedAt: string;
  status: CommandLogItem['status'];
  overrideUsed: boolean;
  detail: string | null;
}

export interface ApiUser {
  id: number;
  code: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone: string | null;
  roleId: number;
  role: BaseRole;
  roleName: string;
  customRoleLabel: string | null;
  status: UserAccount['status'];
  inviteExpired: boolean;
  inviteSentAt: string | null;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  language: 'EN' | 'FR' | 'AR';
  theme: 'light' | 'dark' | 'auto';
  isCurrentUser: boolean;
  roomScope: { allRooms: boolean; buildings: string[]; rooms: string[] };
  permissions: AccountPermissions;
}

export interface ApiRole {
  id: number;
  name: string;
  summary: string;
  builtIn: boolean;
  baseRole: BaseRole;
  permissions: AccountPermissions;
}

export interface ApiAudit {
  id: number;
  code: string;
  who: string;
  what: string;
  roomId: string;
  when: string;
  result: AuditLogItem['result'];
  isOverride: boolean;
  reason: string | null;
}

// ---------- Time formatting (browser local time) ----------

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const dayDiff = (d: Date) => Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);

export const clock = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const clockSec = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
/** "YYYY-MM-DD" in local time (used by the History "Today" filter). */
export const localDate = (iso: string | Date = new Date()) => {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** "Today · 10:42" / "Yesterday · 15:24" / "Nov 23 · 14:15" */
export const dayClock = (iso: string) => {
  const d = new Date(iso);
  const diff = dayDiff(d);
  const prefix = diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return `${prefix} · ${clock(iso)}`;
};
/** "10:42" today, otherwise "Yesterday · 15:24" / "Nov 23 · 14:15" */
const shortWhen = (iso: string) => (dayDiff(new Date(iso)) === 0 ? clock(iso) : dayClock(iso));
/** Event list: "10:42" today, "Yesterday", "Nov 23" */
const eventTime = (iso: string) => {
  const d = new Date(iso);
  const diff = dayDiff(d);
  return diff === 0 ? clock(iso) : diff === 1 ? 'Yesterday' : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};
/** "Just now", "18 min ago", "3 h ago", "Yesterday", "4 d ago", "Nov 10" */
export const ago = (iso: string) => {
  const d = new Date(iso);
  const min = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (dayDiff(d) === 0) return `${Math.floor(min / 60)} h ago`;
  const diff = dayDiff(d);
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return `${diff} d ago`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

// ---------- Adapters ----------

const EMPTY_TIMELINE: TimelineBlock[] = Array.from({ length: 24 }, (_, i) => ({
  hour: (new Date().getHours() + 1 + i) % 24,
  gateway: 'ok',
  internet: 'ok',
  projector: 'ok',
  session: 'idle',
}));

export const toRoom = (r: ApiRoom, extras?: { events?: RoomEvent[]; timeline24h?: TimelineBlock[] }): Room => {
  const it = r.internetTest;
  const internetTest =
    it.ok === false ? it.error ?? 'Failed' : it.ok ? `Pass (${it.latencyMs ?? '—'} ms)` : 'Not tested yet';
  return {
    id: r.id,
    name: r.name,
    building: r.building as BuildingId,
    buildingName: r.buildingName,
    floor: r.floor,
    leds: r.leds,
    gatewayVersion: r.gatewayVersion ? `v${r.gatewayVersion.replace(/^v/, '')}` : '—',
    lastUpdate: r.lastUpdate ? localDate(r.lastUpdate) : '—',
    lastHeartbeatSec: r.lastHeartbeatSec ?? 0,
    latencyMs: r.latencyMs ?? 0,
    wifiSignalDbm: r.wifiSignalDbm ?? 0,
    wifiChannel: r.wifiChannel ?? 0,
    wifiSsid: r.wifiSsid ?? '',
    internetTest,
    projectorReachable: r.projectorReachable ?? '—',
    projectorModel: r.projectorModel ?? '—',
    connectionMode: r.connectionMode,
    pjlinkSupported: r.pjlinkSupported,
    diagnosisHeadline: r.diagnosisHeadline ?? undefined,
    diagnosisNextStep: r.diagnosisNextStep ?? undefined,
    faultSinceMin: r.faultSinceMin ?? undefined,
    events: extras?.events ?? [],
    timeline24h: extras?.timeline24h ?? EMPTY_TIMELINE,
    mapPos: r.mapPos,
  };
};

export const toRoomEvent = (e: ApiRoomEvent): RoomEvent => ({
  id: String(e.id),
  time: eventTime(e.at),
  title: e.title,
  kind: e.kind,
});

export const toTimeline = (blocks: ApiTimelineBlock[]): TimelineBlock[] =>
  blocks.map((b) => ({
    hour: b.hour,
    gateway: b.gateway,
    internet: b.internet,
    projector: b.projector,
    session: b.session,
  }));

export const toAlert = (a: ApiAlert): AlertItem => ({
  id: a.code,
  roomId: a.roomId,
  title: a.title,
  detail: a.detail,
  severity: a.severity,
  status: a.status,
  openedAt: shortWhen(a.openedAt),
  durationMinutes: a.durationMinutes,
  assignedTo: a.assignedTo ?? undefined,
  notes: a.notes,
  ledsSnapshot: a.ledsSnapshot,
  suggestedFix: a.suggestedFix,
});

export const toIncident = (i: ApiIncident): IncidentRecord => ({
  id: i.code,
  roomId: i.roomId,
  faultType: i.faultLabel,
  startedAt: dayClock(i.startedAt),
  dateISO: localDate(i.startedAt),
  detectedAfterSec: i.detectedAfterSec,
  recoveredAfterMin: i.recoveredAfterMin,
  durationMin: i.durationMin,
  resolvedBy: i.resolvedBy,
  timeline: i.timeline.map((t) => ({ time: clockSec(t.at), label: t.label, kind: t.kind })),
});

export const toCommand = (c: ApiCommand): CommandLogItem => ({
  id: c.code,
  rooms: c.rooms,
  action: c.action,
  actionLabel: c.actionLabel,
  issuedBy: c.issuedBy,
  timestamp: clockSec(c.issuedAt),
  status: c.status,
  overrideUsed: c.overrideUsed,
  detail: c.detail ?? undefined,
});

export const toUser = (u: ApiUser): UserAccount => {
  let lastLogin: string;
  if (u.status === 'invited') {
    lastLogin = u.inviteExpired
      ? 'Invitation expired'
      : `Invitation sent · ${u.inviteSentAt ? ago(u.inviteSentAt) : '—'}`;
  } else if (!u.lastLoginAt) {
    lastLogin = u.mustChangePassword ? 'Temp password · Never signed in' : 'Never signed in';
  } else {
    lastLogin = ago(u.lastLoginAt);
  }
  return {
    id: u.code,
    firstName: u.firstName,
    lastName: u.lastName,
    name: u.name,
    email: u.email,
    phone: u.phone ?? undefined,
    role: u.role,
    roleId: String(u.roleId),
    customRoleLabel: u.customRoleLabel ?? (u.role === 'Custom' ? u.roleName : undefined),
    status: u.status,
    inviteExpired: u.inviteExpired,
    inviteSentAt: u.inviteSentAt ? ago(u.inviteSentAt) : undefined,
    mustChangePassword: u.mustChangePassword,
    lastLogin,
    isCurrentUser: u.isCurrentUser,
    roomScope: {
      allRooms: u.roomScope.allRooms,
      buildings: u.roomScope.buildings as BuildingId[],
      rooms: u.roomScope.rooms,
    },
    permissions: u.permissions,
  };
};

export const toRole = (r: ApiRole): RoleDefinition => ({
  id: String(r.id),
  name: r.name,
  summary: r.summary,
  builtIn: r.builtIn,
  baseRole: r.baseRole,
  permissions: r.permissions,
});

export const toAudit = (a: ApiAudit): AuditLogItem => ({
  id: a.code,
  who: a.who,
  what: a.what,
  roomId: a.roomId,
  when: dayClock(a.when),
  result: a.result,
  isOverride: a.isOverride || undefined,
  reason: a.reason ?? undefined,
});

export const toSettings = (s: SystemSettings): SystemSettings => ({ ...s });

export interface ApiStatsPoint {
  label: string;
  start: string;
  uptimePct: number;
  downtimePct: number;
  incidents: number;
}

export interface ApiStats {
  range: string;
  scope: string;
  rooms: number;
  uptimePct: number;
  internetUptimePct: number;
  incidents: number;
  interruptions: number;
  interruptionsPerWeek: number;
  mttrMin: number | null;
  avgDetectSec: number | null;
  autoRecoveredPct: number | null;
  series: ApiStatsPoint[];
  byFaultType: Record<string, number>;
  worstRooms: { roomId: string; incidents: number }[];
  // Before vs After banner
  sessions?: number;
  firstImageMin?: number | null;
  firstTryPct?: number | null;
  baselineFirstImageMin?: number | null;
  baselineFirstTryPct?: number | null;
  baselineNote?: string | null;
}

export interface ApiMqttMessage {
  id: string;
  timestamp: string;
  topic: string;
  qos: 0 | 1 | 2;
  retained: boolean;
  payload: string;
}