// One function per backend endpoint used by the console.
import { AccountPermissions, CommandActionType, RoomScope, SystemSettings } from '../types';
import {
  ApiAlert,
  ApiStats,
  ApiAudit,
  ApiCommand,
  ApiIncident,
  ApiRole,
  ApiRoom,
  ApiRoomEvent,
  ApiTimelineBlock,
  ApiUser,
} from './adapters';
import { api, numericId } from './client';

// ---- Auth ----
export const login = (email: string, password: string) =>
  api<ApiUser>('/auth/login', { method: 'POST', body: { email, password }, silent401: true });
export const logout = () => api('/auth/logout', { method: 'POST', silent401: true });
export const me = () => api<ApiUser>('/auth/me', { silent401: true });
export const forgotPassword = (email: string) =>
  api('/auth/forgot-password', { method: 'POST', body: { email } });

// ---- Rooms ----
export const listRooms = () => api<ApiRoom[]>('/rooms');
export const roomEvents = (roomId: string, limit = 10) =>
  api<ApiRoomEvent[]>(`/rooms/${roomId}/events?limit=${limit}`);
export const roomTimeline = (roomId: string) => api<ApiTimelineBlock[]>(`/rooms/${roomId}/timeline`);
export const runDiagnostics = (roomId: string) => api(`/rooms/${roomId}/diagnostics`, { method: 'POST' });
export const resolveRoom = (roomId: string) => api<ApiRoom>(`/rooms/${roomId}/resolve`, { method: 'POST' });
export const createRoom = (body: {
  id: string;
  buildingId: string;
  floor: number;
  projectorModel?: string;
  connectionMode?: 'Ethernet' | 'Wi-Fi client';
  pjlinkSupported?: boolean;
  wifiSsid?: string;
  mapPos?: { x: number; y: number; w: number; h: number };
}) => api<ApiRoom>('/rooms', { method: 'POST', body });
export const getRoom = (roomId: string) => api<ApiRoom>(`/rooms/${roomId}`);

// ---- Provisioning (install wizard) ----
export interface ApiGateway {
  id: number;
  mac: string;
  roomId: string | null;
  firmwareVersion: string | null;
  ip: string | null;
  status: 'discovered' | 'claimed' | 'retired';
  firstSeenAt: string;
  lastSeenAt: string | null;
}
export interface ApiCompatRun {
  id: number;
  status: 'running' | 'pass' | 'fail' | 'timeout';
  checks: string[];
  results: Record<string, { status: 'pass' | 'fail'; detail?: string; fixHint?: string }>;
}
export const discoveredGateways = () => api<ApiGateway[]>('/provisioning/gateways?status=discovered');
export const claimGateway = (mac: string, roomId: string) =>
  api<ApiGateway>('/provisioning/claim', { method: 'POST', body: { mac, roomId } });
export const startCompatRun = (targetLabel: string, gatewayMac: string, checks: string[], simulateFail: string[] = []) =>
  api<ApiCompatRun>('/compatibility-runs', {
    method: 'POST',
    body: { targetLabel, gatewayMac, checks, simulateFail },
  });
export const getCompatRun = (id: number) => api<ApiCompatRun>(`/compatibility-runs/${id}`);
export const teacherLink = (roomId: string) =>
  api<{ roomId: string; url: string; token: string }>(`/rooms/${roomId}/teacher-link`);
export const teacherReport = (token: string, message?: string) =>
  api(`/public/rooms/${token}/report`, { method: 'POST', body: { message } });

// ---- Alerts / incidents / commands ----
export const listAlerts = () => api<ApiAlert[]>('/alerts');
export const acknowledgeAlert = (id: string) => api<ApiAlert>(`/alerts/${numericId(id)}/acknowledge`, { method: 'POST' });
export const resolveAlert = (id: string) => api<ApiAlert>(`/alerts/${numericId(id)}/resolve`, { method: 'POST' });
export const saveAlertNotes = (id: string, notes: string) =>
  api<ApiAlert>(`/alerts/${numericId(id)}`, { method: 'PATCH', body: { notes } });
export const listIncidents = () => api<ApiIncident[]>('/incidents?limit=500');
export const listCommands = () => api<ApiCommand[]>('/commands');
export const sendCommand = (rooms: string[], action: CommandActionType, overrideReason?: string) =>
  api<ApiCommand>('/commands', { method: 'POST', body: { rooms, action, overrideReason } });

// ---- Accounts & roles ----
export const listUsers = () => api<ApiUser[]>('/users');
export const createUser = (body: {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  roleId: number;
  customRoleLabel?: string;
  permissions: AccountPermissions;
  roomScope: RoomScope;
  accessMode: 'invite' | 'temp_password';
  tempPassword?: string;
}) => api<{ user: ApiUser; devInviteUrl: string | null }>('/users', { method: 'POST', body });
export const updateUser = (id: string, body: Record<string, unknown>) =>
  api<ApiUser>(`/users/${numericId(id)}`, { method: 'PATCH', body });
export const deleteUser = (id: string, undo = false) =>
  api(`/users/${numericId(id)}${undo ? '?undo=true' : ''}`, { method: 'DELETE' });
export const disableUser = (id: string) => api<ApiUser>(`/users/${numericId(id)}/disable`, { method: 'POST' });
export const enableUser = (id: string) => api<ApiUser>(`/users/${numericId(id)}/enable`, { method: 'POST' });
export const sendPasswordReset = (id: string) => api(`/users/${numericId(id)}/reset-password`, { method: 'POST' });
export const forceSignOut = (id: string) => api(`/users/${numericId(id)}/force-sign-out`, { method: 'POST' });
export const resendInvite = (id: string) => api(`/users/${numericId(id)}/resend-invite`, { method: 'POST' });
export const cancelInvite = (id: string) => api(`/users/${numericId(id)}/invite`, { method: 'DELETE' });
export const resendExpiredInvites = () => api('/users/invites/resend-expired', { method: 'POST' });
export const requestAccess = () => api('/access-requests', { method: 'POST', body: { area: 'accounts' } });
export const listRoles = () => api<ApiRole[]>('/roles');
export const createRole = (name: string, summary: string, permissions: AccountPermissions) =>
  api<ApiRole>('/roles', { method: 'POST', body: { name, summary, permissions } });

// ---- Audit & settings ----
export const listAudit = () => api<ApiAudit[]>('/audit?limit=300');
export const getSettings = () => api<SystemSettings>('/settings');
export const saveSettings = (patch: Partial<SystemSettings>) =>
  api<SystemSettings>('/settings', { method: 'PATCH', body: patch });

// ---- Statistics ----
/** offset=1 returns the previous period of the same length (for trend badges). */
export const getStats = (range: '7d' | '30d' | 'semester', building: string, offset = 0) =>
  api<ApiStats>(`/stats?range=${range}&building=${building}&offset=${offset}`);