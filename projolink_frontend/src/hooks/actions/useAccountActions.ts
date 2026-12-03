// Manage → Accounts: users, invitations, roles, access requests (all audited by the backend).
import * as API from '../../api/projolink';
import { AccountPermissions, BaseRole, RoleDefinition, RoomScope, UserAccount } from '../../types';
import { errorText, ShowNotice } from '../useNotice';
import { ProjoLinkData } from '../useProjoLinkData';

export function useAccountActions(
  data: ProjoLinkData,
  showNotice: ShowNotice,
  setUndoBanner: (banner: { userId: string; name: string } | null) => void
) {
  const roleIdFor = (role: BaseRole, current?: UserAccount) => {
    if (current?.roleId && current.role === role) return Number(current.roleId);
    const match =
      role === 'Custom'
        ? data.roles.find((r) => !r.builtIn) ?? data.roles.find((r) => r.baseRole === 'Technician')
        : data.roles.find((r) => r.builtIn && r.baseRole === role);
    return Number(match?.id ?? 0);
  };

  const accountAction = async (call: () => Promise<unknown>) => {
    try {
      await call();
    } catch (e) {
      showNotice(errorText(e));
    } finally {
      data.loadUsers();
      data.loadAudit();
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
        roleId: roleIdFor(updated.role, data.users.find((u) => u.id === updated.id)),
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
      data.loadRoles();
      data.loadAudit();
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleRequestAccess = () => {
    API.requestAccess()
      .then(() => showNotice('Request sent to your administrators.'))
      .catch((e) => showNotice(errorText(e)));
  };

  return {
    handleCreateUser, handleUndoCreateUser, handleUpdateUser, handleResetPassword, handleForceSignOut,
    handleToggleDisable, handleDeleteUser, handleResendInvite, handleCancelInvite, handleResendAllExpired,
    handleAddCustomRole, handleRequestAccess,
  };
}
