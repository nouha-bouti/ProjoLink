import React from 'react';
import {
  AccountPermissions,
  AuditLogItem,
  BaseRole,
  ManageSubTab,
  RoleDefinition,
  Room,
  RoomScope,
  SystemSettings,
  UserAccount,
} from '../types';
import { ManageRoomsAndWizard } from './ManageRoomsAndWizard';
import { CompatibilityCheckView } from './CompatibilityCheckView';
import { AccountsView } from './AccountsView';
import { AuditLogPanel, SettingsPanel } from './ManageUsersSettingsAudit';
import { PageHeader, SegmentedPills } from './ui';

interface ManageViewProps {
  subTab: ManageSubTab;
  onChangeSubTab: (tab: ManageSubTab) => void;
  rooms: Room[];
  onAddRoom: (room: Room) => void;
  users: UserAccount[];
  roles: RoleDefinition[];
  currentUser: UserAccount;
  forceEmptyAccounts?: boolean;
  undoBanner: { userId: string; name: string } | null;
  onDismissUndo: () => void;
  onUndoCreateUser: (userId: string) => void;
  onCreateUser: (payload: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    role: BaseRole;
    permissions: AccountPermissions;
    roomScope: RoomScope;
    accessMode: 'invite' | 'temp_password';
    tempPassword?: string;
  }) => void;
  onUpdateUser: (updated: UserAccount, summaryChange: string) => void;
  onResetPassword: (user: UserAccount) => void;
  onForceSignOut: (user: UserAccount) => void;
  onToggleDisable: (user: UserAccount) => void;
  onDeleteUser: (user: UserAccount) => void;
  onResendInvite: (user: UserAccount) => void;
  onCancelInvite: (user: UserAccount) => void;
  onResendAllExpired: () => void;
  onAddCustomRole: (role: RoleDefinition) => void;
  onPreviewInvite: (userId: string) => void;
  onBackOverview: () => void;
  onRequestAccess: () => void;
  settings: SystemSettings;
  onSaveSettings: (next: SystemSettings) => void;
  onApplyTheme: (pref: 'light' | 'dark' | 'auto') => void;
  auditLog: AuditLogItem[];
}

export const ManageView: React.FC<ManageViewProps> = ({
  subTab,
  onChangeSubTab,
  rooms,
  onAddRoom,
  users,
  roles,
  currentUser,
  forceEmptyAccounts,
  undoBanner,
  onDismissUndo,
  onUndoCreateUser,
  onCreateUser,
  onUpdateUser,
  onResetPassword,
  onForceSignOut,
  onToggleDisable,
  onDeleteUser,
  onResendInvite,
  onCancelInvite,
  onResendAllExpired,
  onAddCustomRole,
  onPreviewInvite,
  onBackOverview,
  onRequestAccess,
  settings,
  onSaveSettings,
  onApplyTheme,
  auditLog,
}) => {
  // The "Accounts" option is removed from the Manage tab bar.
  // The Accounts page ('users') is still rendered below when reached through
  // the command palette, the profile menu, or the invitation preview.
  const tabs: { id: ManageSubTab; label: string }[] = [
    { id: 'rooms', label: 'Rooms & gateways' },
    { id: 'compatibility', label: 'Compatibility check' },
    { id: 'settings', label: 'Settings' },
    { id: 'audit', label: 'Audit log' },
  ];

  const isAccountsPage = subTab === 'users';

  return (
    <div className="space-y-6">
      {/* "Manage fleet" header + tab bar are hidden on the Accounts page */}
      {!isAccountsPage && (
        <PageHeader
          title="Manage fleet"
          description="Gateways, pre-install compatibility, staff accounts, broker settings, and audit trail"
          actions={
            <SegmentedPills
              variant="surface"
              value={subTab}
              onChange={onChangeSubTab}
              options={tabs}
            />
          }
        />
      )}

      {subTab === 'rooms' && (
        <ManageRoomsAndWizard rooms={rooms} onAddRoom={onAddRoom} />
      )}
      {subTab === 'compatibility' && <CompatibilityCheckView />}
      {isAccountsPage && (
        <AccountsView
          users={users}
          roles={roles}
          rooms={rooms}
          auditLog={auditLog}
          currentUser={currentUser}
          forceEmptyState={forceEmptyAccounts}
          undoBanner={undoBanner}
          onDismissUndo={onDismissUndo}
          onUndoCreate={onUndoCreateUser}
          onCreateUser={onCreateUser}
          onUpdateUser={onUpdateUser}
          onResetPassword={onResetPassword}
          onForceSignOut={onForceSignOut}
          onToggleDisable={onToggleDisable}
          onDeleteUser={onDeleteUser}
          onResendInvite={onResendInvite}
          onCancelInvite={onCancelInvite}
          onResendAllExpired={onResendAllExpired}
          onAddCustomRole={onAddCustomRole}
          onPreviewInvite={onPreviewInvite}
          onBackOverview={onBackOverview}
          onRequestAccess={onRequestAccess}
        />
      )}
      {subTab === 'settings' && (
        <SettingsPanel
          settings={settings}
          onSaveSettings={onSaveSettings}
          onApplyTheme={onApplyTheme}
        />
      )}
      {subTab === 'audit' && <AuditLogPanel auditLog={auditLog} />}
    </div>
  );
};