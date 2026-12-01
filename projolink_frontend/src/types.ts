export type LedStatus = 'ok' | 'fault' | 'idle' | 'active';

export interface FourLedState {
  gateway: 'ok' | 'fault';
  internet: 'ok' | 'fault';
  projector: 'ok' | 'fault';
  session: 'active' | 'idle';
}

export type BuildingId = 'S' | 'A' | 'B' | 'C';

export interface TimelineBlock {
  hour: number; // 0..23
  gateway: 'ok' | 'fault';
  internet: 'ok' | 'fault';
  projector: 'ok' | 'fault';
  session: 'active' | 'idle';
}

export interface RoomEvent {
  id: string;
  time: string;
  title: string;
  kind: 'fault' | 'recovery' | 'session' | 'command';
}

export interface Room {
  id: string; // e.g., "S12"
  name: string;
  building: BuildingId;
  buildingName: string;
  floor: number; // 0, 1, 2, 3
  leds: FourLedState;
  gatewayVersion: string;
  lastUpdate: string;
  lastHeartbeatSec: number;
  latencyMs: number;
  wifiSignalDbm: number;
  wifiChannel: number;
  wifiSsid: string;
  internetTest: string; // e.g. 'Pass (18 ms)', 'DNS timeout'
  projectorReachable: string;
  projectorModel: string;
  connectionMode: 'Ethernet' | 'Wi-Fi client';
  pjlinkSupported: boolean;
  diagnosisHeadline?: string;
  diagnosisNextStep?: string;
  faultSinceMin?: number;
  events: RoomEvent[];
  timeline24h: TimelineBlock[];
  // Floorplan abstract coordinates (percentage 0..100 inside building wing)
  mapPos: { x: number; y: number; w: number; h: number };
}

export type AlertStatus = 'active' | 'acknowledged' | 'resolved';
export type AlertSeverity = 'critical' | 'warning';

export interface AlertItem {
  id: string;
  roomId: string;
  title: string;
  detail: string;
  severity: AlertSeverity;
  status: AlertStatus;
  openedAt: string;
  durationMinutes: number;
  assignedTo?: string;
  notes: string;
  ledsSnapshot: FourLedState;
  suggestedFix: string;
}

export interface IncidentRecord {
  id: string;
  roomId: string;
  faultType: 'Projector not answering' | 'Internet drop' | 'Gateway offline' | 'Wi-Fi interference';
  startedAt: string;
  dateISO: string;
  detectedAfterSec: number;
  recoveredAfterMin: number;
  durationMin: number;
  resolvedBy: string;
  timeline: { time: string; label: string; kind: 'fault' | 'info' | 'ok' }[];
}

export type CommandActionType =
  | 'restart_service'
  | 'retest_internet'
  | 'retest_projector'
  | 'reboot_gateway'
  | 'reconnect_mqtt';

export interface CommandLogItem {
  id: string;
  rooms: string[];
  action: CommandActionType;
  actionLabel: string;
  issuedBy: string;
  timestamp: string;
  status: 'sent' | 'confirmed' | 'failed';
  overrideUsed?: boolean;
  detail?: string;
}

export type BaseRole = 'Admin' | 'Technician' | 'Read-only' | 'Custom';

export type AccountStatus = 'active' | 'invited' | 'disabled';

export interface AccountPermissions {
  viewDashboard: boolean;
  acknowledgeAlerts: boolean;
  sendCommands: boolean;
  overrideBlockedCommands: boolean;
  manageRooms: boolean;
  exportData: boolean;
  manageAccounts: boolean;
}

export interface RoomScope {
  allRooms: boolean;
  buildings: BuildingId[];
  rooms: string[];
}

export interface UserAccount {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone?: string;
  role: BaseRole;
  roleId?: string; // backend role id (set when loaded from the API)
  customRoleLabel?: string;
  status: AccountStatus;
  inviteExpired?: boolean;
  inviteToken?: string;
  inviteSentAt?: string;
  mustChangePassword?: boolean;
  lastLogin: string;
  isCurrentUser?: boolean;
  roomScope: RoomScope;
  permissions: AccountPermissions;
}

export interface RoleDefinition {
  id: string;
  name: string;
  summary: string;
  builtIn: boolean;
  baseRole: BaseRole;
  permissions: AccountPermissions;
}

export interface AuditLogItem {
  id: string;
  who: string;
  what: string;
  roomId: string;
  when: string;
  result: 'Success' | 'Blocked' | 'Failed';
  isOverride?: boolean;
  reason?: string;
}

export interface MqttMessage {
  id: string;
  timestamp: string;
  topic: string;
  qos: 0 | 1 | 2;
  retained: boolean;
  payload: string;
}

export interface SystemSettings {
  heartbeatTimeoutSec: number;
  internetTestPeriodSec: number;
  emailEnabled: boolean;
  emailRecipients: string[];
  escalateAfterMin: number;
  brokerHost: string;
  brokerPort: number;
  brokerTls: boolean;
  themePreference: 'light' | 'dark' | 'auto';
}

export type MainTab =
  | 'overview'
  | 'rooms'
  | 'alerts'
  | 'history'
  | 'statistics'
  | 'manage'
  | 'debug'
  | 'help';

export type ManageSubTab = 'rooms' | 'compatibility' | 'users' | 'settings' | 'audit';

export type Language = 'EN' | 'FR' | 'AR';
