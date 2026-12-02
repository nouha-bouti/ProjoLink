import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  MoreHorizontal,
  Edit3,
  KeyRound,
  Ban,
  Trash2,
  Lock,
  X,
  ExternalLink,
  ShieldAlert,
  Check,
  Undo2,
} from 'lucide-react';
import {
  AccountPermissions,
  AccountStatus,
  AuditLogItem,
  BaseRole,
  RoleDefinition,
  Room,
  RoomScope,
  UserAccount,
} from '../types';
import { ROLE_PRESETS } from '../config/rolePresets';
import {
  KpiCard,
  PageHeader,
  SectionHeader,
  SegmentedPills,
  StatusBadge,
  SurfaceCard,
} from './ui';
import { LedStrip } from './LedStrip';
import { CreateAccountDrawer, EditAccountDrawer } from './AccountDrawers';

interface AccountsViewProps {
  users: UserAccount[];
  roles: RoleDefinition[];
  rooms: Room[];
  auditLog: AuditLogItem[];
  currentUser: UserAccount;
  forceEmptyState?: boolean;
  undoBanner: { userId: string; name: string } | null;
  onDismissUndo: () => void;
  onUndoCreate: (userId: string) => void;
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
}

const MATRIX_PERMISSIONS: { key: keyof AccountPermissions; label: string }[] = [
  { key: 'viewDashboard', label: 'View dashboard' },
  { key: 'acknowledgeAlerts', label: 'Acknowledge alerts' },
  { key: 'sendCommands', label: 'Send commands' },
  { key: 'overrideBlockedCommands', label: 'Override blocked commands' },
  { key: 'manageRooms', label: 'Manage rooms' },
  { key: 'exportData', label: 'Export data' },
  { key: 'manageAccounts', label: 'Manage accounts' },
];

function getInitials(user: UserAccount): string {
  const first = user.firstName?.[0] ?? user.name[0] ?? '';
  const last = user.lastName?.[0] ?? '';
  return `${first}${last}`.toUpperCase() || 'U';
}

function formatScopeText(scope: RoomScope): string | null {
  if (scope.allRooms) return null;
  const parts: string[] = [];
  if (scope.buildings.length > 0) {
    parts.push(
      scope.buildings.length === 1
        ? `Building ${scope.buildings[0]}`
        : `Buildings ${scope.buildings.join(', ')}`
    );
  }
  if (scope.rooms.length > 0) {
    parts.push(scope.rooms.join(', '));
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  users,
  roles,
  rooms,
  auditLog,
  currentUser,
  forceEmptyState = false,
  undoBanner,
  onDismissUndo,
  onUndoCreate,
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
}) => {
  const [subTab, setSubTab] = useState<'people' | 'roles'>('people');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | BaseRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AccountStatus>('ALL');
  const [viewMode, setViewMode] = useState<'list' | 'cards'>('list');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editDrawerTab, setEditDrawerTab] = useState<'profile' | 'role' | 'security' | 'activity'>('profile');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [accessRequested, setAccessRequested] = useState(false);

  // Custom role modal state (Section D)
  const [customRoleModalOpen, setCustomRoleModalOpen] = useState(false);
  const [customRoleBase, setCustomRoleBase] = useState<'Admin' | 'Technician' | 'Read-only'>(
    'Technician'
  );
  const [customRoleName, setCustomRoleName] = useState('Night technician');
  const [customRoleSummary, setCustomRoleSummary] = useState(
    'Evening supervision and room diagnostics without account management.'
  );
  const [customRolePerms, setCustomRolePerms] = useState<AccountPermissions>({
    ...ROLE_PRESETS.Technician,
    manageRooms: false,
  });

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuId]);

  const showNotice = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => setActionFeedback(null), 3500);
  };

  // F. Non-admin permission denied screen
  if (!currentUser.permissions.manageAccounts) {
    return (
      <SurfaceCard
        padded="lg"
        className="py-16 flex flex-col items-center justify-center text-center gap-5 max-w-xl mx-auto"
      >
        <div className="w-12 h-12 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] flex items-center justify-center text-[#0b0b0c] dark:text-white">
          <ShieldAlert className="w-5 h-5" strokeWidth={1.5} />
        </div>
        <div className="space-y-1.5 max-w-md">
          <h2 className="font-display text-2xl font-semibold text-[#0b0b0c] dark:text-white">
            This area is for admins
          </h2>
          <p className="text-xs sm:text-sm text-[#8a8d93] leading-relaxed">
            You are signed in as <strong className="text-[#0b0b0c] dark:text-white">{currentUser.role}</strong>. Only administrators can create accounts, edit permissions, or revoke access.
          </p>
        </div>

        {accessRequested && (
          <StatusBadge tone="ink">
            <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
            Access request sent to admins
          </StatusBadge>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={onBackOverview}
            className="px-5 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold cursor-pointer"
          >
            Back to Overview
          </button>
          <button
            type="button"
            disabled={accessRequested}
            onClick={() => {
              onRequestAccess();
              setAccessRequested(true);
            }}
            className="px-5 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold hover:bg-[#EFEFF0] dark:hover:bg-[#232326] disabled:opacity-50 cursor-pointer"
          >
            {accessRequested ? 'Request sent' : 'Request access'}
          </button>
        </div>
      </SurfaceCard>
    );
  }

  const adminCount = useMemo(
    () => users.filter((u) => u.role === 'Admin' && u.status !== 'disabled').length,
    [users]
  );
  const totalAdmins = useMemo(() => users.filter((u) => u.role === 'Admin').length, [users]);
  const totalTechnicians = useMemo(
    () => users.filter((u) => u.role === 'Technician').length,
    [users]
  );
  const totalReadOnly = useMemo(
    () => users.filter((u) => u.role === 'Read-only').length,
    [users]
  );
  const pendingInvites = useMemo(
    () => users.filter((u) => u.status === 'invited'),
    [users]
  );
  const expiredInvites = useMemo(
    () => users.filter((u) => u.status === 'invited' && u.inviteExpired),
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (q) {
        const hay = `${u.name} ${u.email} ${u.customRoleLabel ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const editingUser = useMemo(
    () => (editingUserId ? users.find((u) => u.id === editingUserId) ?? null : null),
    [users, editingUserId]
  );

  const isEmptyList = forceEmptyState || users.length <= 1;

  const renderRoleBadge = (user: UserAccount) => {
    const label = user.customRoleLabel || user.role;
    if (user.role === 'Admin') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] whitespace-nowrap">
          {label}
        </span>
      );
    }
    if (user.role === 'Technician' || user.role === 'Custom') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-[#0b0b0c]/45 dark:border-white/45 text-[#0b0b0c] dark:text-white whitespace-nowrap">
          {label}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EFEFF0] dark:bg-[#232326] text-[#8a8d93] whitespace-nowrap">
        {label}
      </span>
    );
  };

  const renderStatusIndicator = (user: UserAccount) => {
    if (user.status === 'active') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[#0b0b0c] dark:text-white whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-[#0b0b0c] dark:border-white inline-block shrink-0" />
          <span>Active</span>
        </span>
      );
    }
    if (user.status === 'invited') {
      return (
        <span
          className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap ${
            user.inviteExpired ? 'text-[#C8102E] font-medium' : 'text-[#8a8d93]'
          }`}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full inline-block shrink-0 ${
              user.inviteExpired
                ? 'bg-hatched-red border border-[#C8102E]'
                : 'bg-hatched-steel border border-[#8a8d93]/70'
            }`}
          />
          <span>{user.inviteExpired ? 'Expired' : 'Invited'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-[#8a8d93] whitespace-nowrap">
        <span className="relative w-2.5 h-2.5 rounded-full bg-[#8a8d93]/35 inline-flex items-center justify-center shrink-0">
          <span className="w-3 h-[1.5px] bg-[#8a8d93] -rotate-45 block" />
        </span>
        <span>Disabled</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* A. Header + People | Roles Tab Switch */}
      <PageHeader
        title="Who can access ProjoLink"
        description={`${users.length} ${users.length === 1 ? 'person' : 'people'} · ${
          pendingInvites.length === 0
            ? 'no invitations waiting'
            : pendingInvites.length === 1
            ? '1 invitation waiting'
            : `${pendingInvites.length} invitations waiting`
        }`}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedPills
              variant="surface"
              value={subTab}
              onChange={setSubTab}
              options={[
                { id: 'people', label: 'People' },
                { id: 'roles', label: 'Roles' },
              ]}
            />
            {subTab === 'people' ? (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="px-4 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Create account</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCustomRoleModalOpen(true)}
                className="px-4 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>New custom role</span>
              </button>
            )}
          </div>
        }
      />

      {/* Calm Action / Undo Banners */}
      {undoBanner && (
        <div className="rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] px-5 py-2.5 flex items-center justify-between gap-4 shadow-md">
          <span className="text-xs font-medium">
            Account created for <strong>{undoBanner.name}</strong>.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUndoCreate(undoBanner.userId)}
              className="px-3 py-1 rounded-full bg-white/15 dark:bg-[#0b0b0c]/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white/25 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" strokeWidth={1.75} />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={onDismissUndo}
              aria-label="Dismiss"
              className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {actionFeedback && !undoBanner && (
        <div className="rounded-full bg-[#EFEFF0] dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] px-5 py-2.5 text-xs font-medium text-[#0b0b0c] dark:text-white flex items-center gap-2">
          <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>{actionFeedback}</span>
        </div>
      )}

      {subTab === 'people' ? (
        isEmptyList ? (
          /* F. Empty state when only current user exists */
          <SurfaceCard
            padded="lg"
            className="py-16 flex flex-col items-center justify-center text-center gap-6"
          >
            <LedStrip
              leds={{ gateway: 'ok', internet: 'ok', projector: 'ok', session: 'idle' }}
              size="lg"
              pulseAll
            />
            <div className="space-y-1.5 max-w-sm">
              <h2 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
                Just you for now. Invite your first teammate.
              </h2>
              <p className="text-xs sm:text-sm text-[#8a8d93]">
                Add technicians for specific buildings or read-only stakeholders to follow classroom uptime.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-5 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Create account</span>
            </button>
          </SurfaceCard>
        ) : (
          <div className="space-y-5">
            {/* A. Top Bento: 3 Clickable Role Cards + Conditional 4th Signal-Red Expired Card */}
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                expiredInvites.length > 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
              } gap-4`}
            >
              <button
                type="button"
                onClick={() =>
                  setRoleFilter((prev) => (prev === 'Admin' ? 'ALL' : 'Admin'))
                }
                className={`text-left rounded-[24px] transition-all cursor-pointer ${
                  roleFilter === 'Admin'
                    ? 'ring-2 ring-[#0b0b0c] dark:ring-white'
                    : ''
                }`}
              >
                <KpiCard
                  label="Admins"
                  value={totalAdmins}
                  chip={roleFilter === 'Admin' ? 'Filtered' : 'Full control'}
                  chipTone={roleFilter === 'Admin' ? 'ink' : 'neutral'}
                  hint="Manage accounts, settings & overrides"
                  minHeight="min-h-[146px]"
                />
              </button>

              <button
                type="button"
                onClick={() =>
                  setRoleFilter((prev) =>
                    prev === 'Technician' ? 'ALL' : 'Technician'
                  )
                }
                className={`text-left rounded-[24px] transition-all cursor-pointer ${
                  roleFilter === 'Technician'
                    ? 'ring-2 ring-[#0b0b0c] dark:ring-white'
                    : ''
                }`}
              >
                <KpiCard
                  label="Technicians"
                  value={totalTechnicians}
                  chip={roleFilter === 'Technician' ? 'Filtered' : 'Operations'}
                  chipTone={roleFilter === 'Technician' ? 'ink' : 'neutral'}
                  hint="Alerts, diagnostics & remote commands"
                  minHeight="min-h-[146px]"
                />
              </button>

              <button
                type="button"
                onClick={() =>
                  setRoleFilter((prev) =>
                    prev === 'Read-only' ? 'ALL' : 'Read-only'
                  )
                }
                className={`text-left rounded-[24px] transition-all cursor-pointer ${
                  roleFilter === 'Read-only'
                    ? 'ring-2 ring-[#0b0b0c] dark:ring-white'
                    : ''
                }`}
              >
                <KpiCard
                  label="Read-only"
                  value={totalReadOnly}
                  chip={roleFilter === 'Read-only' ? 'Filtered' : 'Observers'}
                  chipTone={roleFilter === 'Read-only' ? 'ink' : 'neutral'}
                  hint="Dashboards & history without edits"
                  minHeight="min-h-[146px]"
                />
              </button>

              {expiredInvites.length > 0 && (
                <div className="rounded-[24px] bg-[#C8102E] text-white p-5 sm:p-6 flex flex-col justify-between min-h-[146px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-white/80">
                      Needs attention
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold tabular-nums">
                      48 h limit
                    </span>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <div className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight leading-tight">
                        {expiredInvites.length}{' '}
                        {expiredInvites.length === 1
                          ? 'invitation expired'
                          : 'invitations expired'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onResendAllExpired();
                        showNotice(
                          `Resent fresh 48 h invitations to ${expiredInvites.length} teammates.`
                        );
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-white text-[#0b0b0c] text-xs font-semibold hover:opacity-90 shrink-0 cursor-pointer"
                    >
                      Resend
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* A. Tools Row: Search, Role & Status Chips, List / Cards Toggle */}
            <SurfaceCard padded="sm" className="space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search
                    className="w-4 h-4 text-[#8a8d93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.5}
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or e-mail..."
                    className="w-full h-10 pl-10 pr-4 rounded-full bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-xs sm:text-sm text-[#0b0b0c] dark:text-white placeholder:text-[#8a8d93] focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedPills
                    value={viewMode}
                    onChange={setViewMode}
                    options={[
                      { id: 'list', label: 'List' },
                      { id: 'cards', label: 'Cards' },
                    ]}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#8a8d93] mr-1">
                    Role:
                  </span>
                  {(['ALL', 'Admin', 'Technician', 'Read-only', 'Custom'] as const).map(
                    (r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRoleFilter(r)}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                          roleFilter === r
                            ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                            : 'bg-[#EFEFF0] dark:bg-[#0b0b0c] text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                        }`}
                      >
                        {r === 'ALL' ? 'All roles' : r}
                      </button>
                    )
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#8a8d93] mr-1">
                    Status:
                  </span>
                  {(['ALL', 'active', 'invited', 'disabled'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setStatusFilter(s)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                        statusFilter === s
                          ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                          : 'bg-[#EFEFF0] dark:bg-[#0b0b0c] text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
                      }`}
                    >
                      {s === 'ALL' ? 'All statuses' : s}
                    </button>
                  ))}
                </div>
              </div>
            </SurfaceCard>

            {/* A. People List or Cards View */}
            {filteredUsers.length === 0 ? (
              <SurfaceCard padded="lg" className="py-14 text-center space-y-2">
                <p className="text-sm font-semibold text-[#0b0b0c] dark:text-white">
                  No staff match these filters
                </p>
                <p className="text-xs text-[#8a8d93]">
                  Clear search or reset the role and status filters to view all {users.length} accounts.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setRoleFilter('ALL');
                    setStatusFilter('ALL');
                  }}
                  className="mt-2 px-4 py-1.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
                >
                  Reset filters
                </button>
              </SurfaceCard>
            ) : viewMode === 'list' ? (
              <SurfaceCard
                padded="none"
                className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326]"
              >
                {filteredUsers.map((user) => {
                  const isSelf = Boolean(user.isCurrentUser);
                  const isLastAdmin = user.role === 'Admin' && adminCount <= 1;
                  const scopeLabel = formatScopeText(user.roomScope);
                  const menuOpen = openMenuId === user.id;

                  return (
                    <div
                      key={user.id}
                      onClick={() => {
                        setEditDrawerTab('profile');
                        setEditingUserId(user.id);
                      }}
                      className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#EFEFF0]/45 dark:hover:bg-[#0b0b0c]/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-full font-display text-xs font-bold flex items-center justify-center shrink-0 ${
                            user.status === 'disabled'
                              ? 'bg-[#EFEFF0] dark:bg-[#232326] text-[#8a8d93]'
                              : 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                          }`}
                        >
                          {getInitials(user)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-sm font-semibold truncate ${
                                user.status === 'disabled'
                                  ? 'text-[#8a8d93] line-through'
                                  : 'text-[#0b0b0c] dark:text-white'
                              }`}
                            >
                              {user.name}
                            </span>
                            {isSelf && <StatusBadge tone="ink">You</StatusBadge>}
                            {scopeLabel && (
                              <span className="text-[11px] text-[#8a8d93]">
                                · {scopeLabel}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-xs text-[#8a8d93] truncate">
                            {user.email}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-3 sm:gap-4 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {user.status === 'invited' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onResendInvite(user);
                                showNotice(`Invitation resent to ${user.email}`);
                              }}
                              className="px-2.5 py-1 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              Resend
                            </button>
                            <button
                              type="button"
                              onClick={() => onPreviewInvite(user.id)}
                              title="Preview first-login screen"
                              className="px-2.5 py-1 rounded-full border border-[#0b0b0c]/12 dark:border-[#232326] text-[11px] font-semibold text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                              <span>Preview</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onCancelInvite(user);
                                showNotice(`Cancelled invitation for ${user.name}`);
                              }}
                              className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-[#8a8d93] hover:text-[#C8102E] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}

                        {renderRoleBadge(user)}
                        <div className="min-w-[78px]">{renderStatusIndicator(user)}</div>

                        <span className="hidden md:inline font-mono text-xs text-[#8a8d93] tabular-nums min-w-[110px] text-right">
                          {user.lastLogin}
                        </span>

                        {/* "..." Row Action Menu */}
                        <div className="relative">
                          <button
                            type="button"
                            aria-label={`Actions for ${user.name}`}
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === user.id ? null : user.id))
                            }
                            className="h-8 w-8 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
                          >
                            <MoreHorizontal className="w-4 h-4" strokeWidth={1.5} />
                          </button>

                          {menuOpen && (
                            <div className="absolute right-0 top-9 z-30 w-48 rounded-[18px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] shadow-xl p-1.5 space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setEditDrawerTab('profile');
                                  setEditingUserId(user.id);
                                }}
                                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
                                <span>Edit</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onResetPassword(user);
                                  showNotice(`Password reset link sent to ${user.email}`);
                                }}
                                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
                                <span>Reset password</span>
                              </button>

                              <button
                                type="button"
                                disabled={isSelf}
                                title={
                                  isSelf
                                    ? 'You cannot disable your own account'
                                    : undefined
                                }
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onToggleDisable(user);
                                  showNotice(
                                    user.status === 'disabled'
                                      ? `Enabled ${user.name}`
                                      : `Disabled ${user.name}`
                                  );
                                }}
                                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium hover:bg-[#EFEFF0] dark:hover:bg-[#0b0b0c] flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5 text-[#8a8d93]" strokeWidth={1.5} />
                                <span>{user.status === 'disabled' ? 'Enable' : 'Disable'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={isSelf || isLastAdmin}
                                title={
                                  isSelf
                                    ? 'You cannot delete your own account'
                                    : isLastAdmin
                                    ? 'At least one Admin must remain'
                                    : undefined
                                }
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setEditDrawerTab('security');
                                  setEditingUserId(user.id);
                                }}
                                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-[#C8102E] hover:bg-[#C8102E]/8 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </SurfaceCard>
            ) : (
              /* Cards View */
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredUsers.map((user) => {
                  const isSelf = Boolean(user.isCurrentUser);
                  const scopeLabel = formatScopeText(user.roomScope);
                  return (
                    <SurfaceCard
                      key={user.id}
                      padded="md"
                      className="flex flex-col justify-between gap-4 hover:border-[#0b0b0c]/20 dark:hover:border-white/20 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-full font-display text-xs font-bold flex items-center justify-center shrink-0 ${
                              user.status === 'disabled'
                                ? 'bg-[#EFEFF0] dark:bg-[#232326] text-[#8a8d93]'
                                : 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                            }`}
                          >
                            {getInitials(user)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold truncate">
                                {user.name}
                              </span>
                              {isSelf && <StatusBadge tone="ink">You</StatusBadge>}
                            </div>
                            <div className="font-mono text-[11px] text-[#8a8d93] truncate">
                              {user.email}
                            </div>
                          </div>
                        </div>
                        {renderRoleBadge(user)}
                      </div>

                      <div className="flex items-center justify-between text-xs pt-2 border-t border-[#0b0b0c]/6 dark:border-[#232326]">
                        {renderStatusIndicator(user)}
                        <span className="font-mono text-[11px] text-[#8a8d93] tabular-nums">
                          {scopeLabel ? `${scopeLabel} · ` : ''}
                          {user.lastLogin}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        {user.status === 'invited' ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onResendInvite(user);
                                showNotice(`Invitation resent to ${user.email}`);
                              }}
                              className="px-3 py-1.5 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-[11px] font-semibold cursor-pointer"
                            >
                              Resend
                            </button>
                            <button
                              type="button"
                              onClick={() => onPreviewInvite(user.id)}
                              className="px-3 py-1.5 rounded-full border border-[#0b0b0c]/12 dark:border-[#232326] text-[11px] font-semibold cursor-pointer"
                            >
                              Preview
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#8a8d93]">
                            {user.phone || 'Campus directory'}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => setEditingUserId(user.id)}
                          className="px-3.5 py-1.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-[11px] font-semibold cursor-pointer"
                        >
                          Manage
                        </button>
                      </div>
                    </SurfaceCard>
                  );
                })}
              </div>
            )}
          </div>
        )
      ) : (
        /* D. Roles Overview Tab */
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {roles.map((r) => {
              const memberCount = users.filter((u) =>
                r.builtIn ? u.role === r.name : u.customRoleLabel === r.name
              ).length;
              return (
                <SurfaceCard key={r.id} padded="md" className="flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
                        {r.name}
                      </span>
                      {r.builtIn ? (
                        <span
                          title="Built-in roles are locked"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8a8d93]"
                        >
                          <Lock className="w-3 h-3" strokeWidth={1.5} />
                          Built-in
                        </span>
                      ) : (
                        <StatusBadge tone="ink">Custom</StatusBadge>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-[#8a8d93] leading-relaxed">{r.summary}</p>
                  </div>
                  <div className="pt-3 border-t border-[#0b0b0c]/6 dark:border-[#232326] flex items-center justify-between text-xs">
                    <span className="text-[#8a8d93]">Assigned people</span>
                    <span className="font-display text-base font-semibold tabular-nums">
                      {memberCount}
                    </span>
                  </div>
                </SurfaceCard>
              );
            })}
          </div>

          {/* Clean Permission Matrix */}
          <SurfaceCard padded="md" className="space-y-4">
            <SectionHeader
              title="Permission matrix"
              subtitle="Built-in roles stay locked; create a custom role for shift-specific teams"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#0b0b0c]/8 dark:border-[#232326] text-[11px] font-semibold text-[#8a8d93]">
                    <th className="py-3 pr-4">Capability</th>
                    {roles.map((r) => (
                      <th key={r.id} className="py-3 px-4 text-center whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          {r.builtIn && <Lock className="w-3 h-3" strokeWidth={1.5} />}
                          <span>{r.name}</span>
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326] text-xs sm:text-sm">
                  {MATRIX_PERMISSIONS.map((perm) => (
                    <tr key={perm.key}>
                      <td className="py-3.5 pr-4 font-medium text-[#0b0b0c] dark:text-white">
                        {perm.label}
                      </td>
                      {roles.map((r) => (
                        <td key={r.id} className="py-3.5 px-4 text-center">
                          {r.permissions[perm.key] ? (
                            <span
                              aria-label="Allowed"
                              className="inline-block w-2.5 h-2.5 rounded-full bg-[#0b0b0c] dark:bg-white"
                            />
                          ) : (
                            <span aria-label="Not allowed" className="text-[#8a8d93]">
                              —
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* B. Create Account Drawer */}
      <CreateAccountDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        existingUsers={users}
        rooms={rooms}
        onOpenExisting={(existing) => {
          setCreateOpen(false);
          setEditingUserId(existing.id);
        }}
        onCreate={(payload) => {
          onCreateUser(payload);
          setCreateOpen(false);
        }}
      />

      {/* C. Edit Account Drawer */}
      <EditAccountDrawer
        user={editingUser}
        initialTab={editDrawerTab}
        onClose={() => setEditingUserId(null)}
        adminCount={adminCount}
        rooms={rooms}
        auditLog={auditLog}
        onSaveUser={(updated, summary) => {
          onUpdateUser(updated, summary);
          setEditingUserId(null);
          showNotice(`Saved changes for ${updated.name}`);
        }}
        onResetPassword={onResetPassword}
        onForceSignOut={onForceSignOut}
        onToggleDisable={(u) => {
          onToggleDisable(u);
          showNotice(
            u.status === 'disabled' ? `Enabled ${u.name}` : `Disabled ${u.name}`
          );
        }}
        onDeleteUser={(u) => {
          onDeleteUser(u);
          setEditingUserId(null);
          showNotice(`Deleted account for ${u.name}`);
        }}
      />

      {/* D. + New Custom Role Modal */}
      {customRoleModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b0b0c]/45 backdrop-blur-[2px]"
          onClick={() => setCustomRoleModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (!customRoleName.trim()) return;
              onAddCustomRole({
                id: `ROLE-${Date.now().toString().slice(-4)}`,
                name: customRoleName.trim(),
                summary: customRoleSummary.trim() || 'Custom role',
                builtIn: false,
                baseRole: 'Custom',
                permissions: { ...customRolePerms },
              });
              setCustomRoleModalOpen(false);
              showNotice(`Created custom role "${customRoleName.trim()}"`);
            }}
            className="w-full max-w-lg rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
                  New custom role
                </h3>
                <p className="text-xs text-[#8a8d93]">
                  Duplicate an existing role preset and fine-tune permissions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomRoleModalOpen(false)}
                className="h-8 w-8 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-[#8a8d93]">Duplicate from</label>
                <div className="mt-1.5">
                  <SegmentedPills
                    value={customRoleBase}
                    onChange={(b) => {
                      setCustomRoleBase(b);
                      setCustomRolePerms({ ...ROLE_PRESETS[b] });
                    }}
                    options={[
                      { id: 'Admin', label: 'Admin' },
                      { id: 'Technician', label: 'Technician' },
                      { id: 'Read-only', label: 'Read-only' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[#8a8d93]">Role name</label>
                <input
                  type="text"
                  required
                  value={customRoleName}
                  onChange={(e) => setCustomRoleName(e.target.value)}
                  placeholder="Night technician"
                  className="mt-1.5 w-full h-11 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-sm font-medium focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#8a8d93]">Short description</label>
                <input
                  type="text"
                  value={customRoleSummary}
                  onChange={(e) => setCustomRoleSummary(e.target.value)}
                  className="mt-1.5 w-full h-11 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-xs focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {MATRIX_PERMISSIONS.map((perm) => (
                  <label
                    key={perm.key}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[#EFEFF0]/60 dark:bg-[#0b0b0c] text-xs cursor-pointer"
                  >
                    <span>{perm.label}</span>
                    <input
                      type="checkbox"
                      checked={customRolePerms[perm.key]}
                      onChange={() =>
                        setCustomRolePerms((prev) => ({
                          ...prev,
                          [perm.key]: !prev[perm.key],
                        }))
                      }
                      className="w-4 h-4 accent-[#0b0b0c] dark:accent-white cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomRoleModalOpen(false)}
                className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold cursor-pointer"
              >
                Save role
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
