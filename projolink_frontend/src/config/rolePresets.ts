import { AccountPermissions, BaseRole } from '../types';

// Default permissions of the three built-in roles (same values as the backend's ROLE_PRESETS).
export const ROLE_PRESETS: Record<Exclude<BaseRole, 'Custom'>, AccountPermissions> = {
  Admin: {
    viewDashboard: true,
    acknowledgeAlerts: true,
    sendCommands: true,
    overrideBlockedCommands: true,
    manageRooms: true,
    exportData: true,
    manageAccounts: true,
  },
  Technician: {
    viewDashboard: true,
    acknowledgeAlerts: true,
    sendCommands: true,
    overrideBlockedCommands: false,
    manageRooms: true,
    exportData: true,
    manageAccounts: false,
  },
  'Read-only': {
    viewDashboard: true,
    acknowledgeAlerts: false,
    sendCommands: false,
    overrideBlockedCommands: false,
    manageRooms: false,
    exportData: false,
    manageAccounts: false,
  },
};
