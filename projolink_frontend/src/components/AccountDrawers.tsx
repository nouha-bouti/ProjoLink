import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Check,
  Shield,
  Wrench,
  Eye,
  ChevronDown,
  Copy,
  RefreshCw,
  AlertTriangle,
  KeyRound,
  LogOut,
  Ban,
  Trash2,
  Lock,
} from 'lucide-react';
import {
  AccountPermissions,
  AuditLogItem,
  BaseRole,
  BuildingId,
  Room,
  RoomScope,
  UserAccount,
} from '../types';
import { ROLE_PRESETS } from '../config/rolePresets';
import { SegmentedPills, StatusBadge } from './ui';

const PERMISSION_ROWS: { key: keyof AccountPermissions; label: string }[] = [
  { key: 'viewDashboard', label: 'View dashboard' },
  { key: 'acknowledgeAlerts', label: 'Acknowledge alerts' },
  { key: 'sendCommands', label: 'Send commands' },
  { key: 'overrideBlockedCommands', label: 'Override blocked commands' },
  { key: 'manageRooms', label: 'Manage rooms' },
  { key: 'exportData', label: 'Export data' },
  { key: 'manageAccounts', label: 'Manage accounts' },
];

function inferRoleFromPermissions(perms: AccountPermissions): BaseRole {
  const keys = Object.keys(ROLE_PRESETS.Admin) as (keyof AccountPermissions)[];
  if (keys.every((k) => perms[k] === ROLE_PRESETS.Admin[k])) return 'Admin';
  if (keys.every((k) => perms[k] === ROLE_PRESETS.Technician[k])) return 'Technician';
  if (keys.every((k) => perms[k] === ROLE_PRESETS['Read-only'][k])) return 'Read-only';
  return 'Custom';
}

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
  let out = 'Pj!';
  for (let i = 0; i < 11; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function formatScopeLabel(scope: RoomScope): string {
  if (scope.allRooms) return 'all rooms';
  const parts: string[] = [];
  if (scope.buildings.length > 0) {
    parts.push(
      scope.buildings.length === 1
        ? `Building ${scope.buildings[0]}`
        : `Buildings ${scope.buildings.join(', ')}`
    );
  }
  if (scope.rooms.length > 0) {
    parts.push(`rooms ${scope.rooms.join(', ')}`);
  }
  return parts.length > 0 ? parts.join(' & ') : 'all rooms';
}

/* ============================================================================
   B. Create Account Drawer (3 Steps)
============================================================================ */
interface CreateAccountDrawerProps {
  open: boolean;
  onClose: () => void;
  existingUsers: UserAccount[];
  rooms: Room[];
  onOpenExisting: (user: UserAccount) => void;
  onCreate: (payload: {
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
}

export const CreateAccountDrawer: React.FC<CreateAccountDrawerProps> = ({
  open,
  onClose,
  existingUsers,
  rooms,
  onOpenExisting,
  onCreate,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // Step 2
  const [role, setRole] = useState<BaseRole>('Technician');
  const [permissions, setPermissions] = useState<AccountPermissions>({
    ...ROLE_PRESETS.Technician,
  });
  const [customOpen, setCustomOpen] = useState(false);
  const [scopeMode, setScopeMode] = useState<'all' | 'scoped'>('all');
  const [scopedBuildings, setScopedBuildings] = useState<BuildingId[]>([]);
  const [scopedRooms, setScopedRooms] = useState<string[]>([]);

  // Step 3
  const [accessMode, setAccessMode] = useState<'invite' | 'temp_password'>('invite');
  const [tempPassword, setTempPassword] = useState(generateTempPassword);
  const [copiedPwd, setCopiedPwd] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(1);
      setFirstName('');
      setLastName('');
      setEmail('');
      setPhone('');
      setRole('Technician');
      setPermissions({ ...ROLE_PRESETS.Technician });
      setCustomOpen(false);
      setScopeMode('all');
      setScopedBuildings([]);
      setScopedRooms([]);
      setAccessMode('invite');
      setTempPassword(generateTempPassword());
      setCopiedPwd(false);
    }
  }, [open]);

  const trimmedEmail = email.trim().toLowerCase();
  const duplicateUser = useMemo(
    () =>
      trimmedEmail
        ? existingUsers.find((u) => u.email.toLowerCase() === trimmedEmail) ?? null
        : null,
    [existingUsers, trimmedEmail]
  );

  const isEmailFormatValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const isNonCampusDomain =
    isEmailFormatValid && !trimmedEmail.endsWith('@univ-constantine2.dz');

  const canAdvanceStep1 =
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    isEmailFormatValid &&
    !duplicateUser;

  const currentScope: RoomScope =
    scopeMode === 'all' || (scopedBuildings.length === 0 && scopedRooms.length === 0)
      ? { allRooms: true, buildings: [], rooms: [] }
      : { allRooms: false, buildings: scopedBuildings, rooms: scopedRooms };

  const selectPresetRole = (r: Exclude<BaseRole, 'Custom'>) => {
    setRole(r);
    setPermissions({ ...ROLE_PRESETS[r] });
  };

  const togglePermission = (key: keyof AccountPermissions) => {
    const next = { ...permissions, [key]: !permissions[key] };
    setPermissions(next);
    setRole(inferRoleFromPermissions(next));
  };

  const toggleBuilding = (b: BuildingId) => {
    setScopedBuildings((prev) =>
      prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]
    );
  };

  const toggleRoomChip = (id: string) => {
    setScopedRooms((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  if (!open) return null;

  const shortDisplayName = `${firstName.trim() || 'New'} ${
    lastName.trim() ? `${lastName.trim()[0].toUpperCase()}.` : 'User'
  }`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0b0b0c]/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#151517] h-full flex flex-col justify-between border-l border-[#0b0b0c]/10 dark:border-[#232326] shadow-2xl overflow-hidden"
      >
        {/* Top Drawer Header + Slim 3-step Progress Bar */}
        <div className="px-6 sm:px-7 pt-6 pb-4 border-b border-[#0b0b0c]/8 dark:border-[#232326] space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="font-mono text-[11px] text-[#8a8d93]">
                Step {step} of 3 · {step === 1 ? 'Who' : step === 2 ? 'Role' : 'Access'}
              </span>
              <h2 className="mt-0.5 font-display text-2xl font-semibold text-[#0b0b0c] dark:text-white">
                Create account
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="h-9 w-9 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          {/* Slim 3-step progress bar */}
          <div className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as const).map((s) => (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-colors ${
                  s <= step
                    ? 'bg-[#0b0b0c] dark:bg-white'
                    : 'bg-[#EFEFF0] dark:bg-[#232326]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-6 space-y-6">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
                  Who is this person?
                </h3>
                <p className="text-xs text-[#8a8d93] mt-0.5">
                  Enter their identity as it appears in the campus directory.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">First name</label>
                  <input
                    type="text"
                    autoFocus
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Karim"
                    className="mt-1.5 w-full h-12 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-sm font-medium text-[#0b0b0c] dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">Last name</label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Bensalem"
                    className="mt-1.5 w-full h-12 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-sm font-medium text-[#0b0b0c] dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[#8a8d93]">Staff e-mail</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@univ-constantine2.dz"
                  className={`mt-1.5 w-full h-12 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-sm text-[#0b0b0c] dark:text-white focus:outline-none focus:ring-1 ${
                    duplicateUser
                      ? 'ring-1 ring-[#C8102E]'
                      : 'focus:ring-[#0b0b0c] dark:focus:ring-white'
                  }`}
                />
                {duplicateUser ? (
                  <p className="mt-2 text-xs font-medium text-[#C8102E] flex items-center gap-1.5">
                    <span>This person already has an account.</span>
                    <button
                      type="button"
                      onClick={() => onOpenExisting(duplicateUser)}
                      className="underline font-semibold cursor-pointer"
                    >
                      Open it?
                    </button>
                  </p>
                ) : isNonCampusDomain ? (
                  <p className="mt-2 text-xs text-[#C8102E] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>External e-mail domain — expected @univ-constantine2.dz</span>
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] text-[#8a8d93]">
                    Used for sign-in and alert notifications.
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-medium text-[#8a8d93]">
                  Phone number (optional)
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+213 555 00 00 00"
                  className="mt-1.5 w-full h-12 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-sm text-[#0b0b0c] dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                />
                <p className="mt-1.5 text-[11px] text-[#8a8d93]">
                  Shown to teammates during urgent classroom interventions.
                </p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
                    Choose their role
                  </h3>
                  <p className="text-xs text-[#8a8d93] mt-0.5">
                    Pick a standard role or customize individual permissions below.
                  </p>
                </div>
                {role === 'Custom' && <StatusBadge tone="ink">Custom</StatusBadge>}
              </div>

              {/* Three selectable role cards in a row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    {
                      id: 'Admin' as const,
                      icon: <Shield className="w-4 h-4" strokeWidth={1.5} />,
                      line: 'Runs the system.',
                      bullets: ['Everything included', 'Accounts & settings', 'Command overrides'],
                    },
                    {
                      id: 'Technician' as const,
                      icon: <Wrench className="w-4 h-4" strokeWidth={1.5} />,
                      line: 'Fixes rooms.',
                      bullets: ['Views everything', 'Acknowledges alerts', 'Commands & rooms'],
                    },
                    {
                      id: 'Read-only' as const,
                      icon: <Eye className="w-4 h-4" strokeWidth={1.5} />,
                      line: 'Watches.',
                      bullets: ['Dashboards only', 'History & stats', 'No remote actions'],
                    },
                  ] as const
                ).map((card) => {
                  const selected = role === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => selectPresetRole(card.id)}
                      className={`p-4 rounded-[20px] border text-left transition-all flex flex-col justify-between cursor-pointer ${
                        selected
                          ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] border-transparent'
                          : 'bg-[#EFEFF0]/55 dark:bg-[#0b0b0c] border-[#0b0b0c]/10 dark:border-[#232326] text-[#0b0b0c] dark:text-white hover:border-[#0b0b0c]/30'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          {card.icon}
                          <span className="text-xs font-bold">{card.id}</span>
                        </div>
                        <p className="mt-2.5 text-xs font-semibold opacity-90">{card.line}</p>
                        <ul className="mt-2.5 space-y-1 text-[11px] opacity-75">
                          {card.bullets.map((b) => (
                            <li key={b} className="flex items-center gap-1.5">
                              <Check className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Collapsible Custom Permissions */}
              <div className="rounded-[20px] border border-[#0b0b0c]/10 dark:border-[#232326] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setCustomOpen((v) => !v)}
                  className="w-full px-4 py-3.5 flex items-center justify-between text-xs font-semibold text-[#0b0b0c] dark:text-white bg-[#EFEFF0]/45 dark:bg-[#0b0b0c]/60 cursor-pointer"
                >
                  <span>Custom permissions ({role === 'Custom' ? 'Modified' : role})</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#8a8d93] transition-transform ${
                      customOpen ? 'rotate-180' : ''
                    }`}
                    strokeWidth={1.5}
                  />
                </button>
                {customOpen && (
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {PERMISSION_ROWS.map((p) => (
                      <label
                        key={p.key}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-[#EFEFF0]/50 dark:bg-[#0b0b0c] text-xs cursor-pointer"
                      >
                        <span>{p.label}</span>
                        <input
                          type="checkbox"
                          checked={permissions[p.key]}
                          onChange={() => togglePermission(p.key)}
                          className="w-4 h-4 accent-[#0b0b0c] dark:accent-white cursor-pointer"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Room Scope */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                      Room scope (optional)
                    </div>
                    <p className="text-[11px] text-[#8a8d93]">
                      Limit responsibility to specific buildings or rooms
                    </p>
                  </div>
                  <SegmentedPills
                    value={scopeMode}
                    onChange={setScopeMode}
                    options={[
                      { id: 'all', label: 'All rooms' },
                      { id: 'scoped', label: 'Specific' },
                    ]}
                  />
                </div>

                {scopeMode === 'scoped' && (
                  <div className="p-4 rounded-[20px] bg-[#EFEFF0]/55 dark:bg-[#0b0b0c] space-y-3">
                    <div className="text-[11px] font-semibold text-[#8a8d93]">Buildings</div>
                    <div className="flex flex-wrap gap-2">
                      {(['S', 'A', 'B', 'C'] as BuildingId[]).map((b) => {
                        const active = scopedBuildings.includes(b);
                        return (
                          <button
                            key={b}
                            type="button"
                            onClick={() => toggleBuilding(b)}
                            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                                : 'bg-white dark:bg-[#151517] text-[#8a8d93] border border-[#0b0b0c]/10 dark:border-[#232326]'
                            }`}
                          >
                            Building {b}
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-[11px] font-semibold text-[#8a8d93] pt-1">
                      Or individual rooms
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {rooms.slice(0, 16).map((r) => {
                        const active = scopedRooms.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => toggleRoomChip(r.id)}
                            className={`px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold cursor-pointer ${
                              active
                                ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                                : 'bg-white dark:bg-[#151517] text-[#8a8d93]'
                            }`}
                          >
                            {r.id}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
                  How should they sign in?
                </h3>
                <p className="text-xs text-[#8a8d93] mt-0.5">
                  Invitation tokens are single-use and expire automatically after 48 hours.
                </p>
              </div>

              <SegmentedPills
                value={accessMode}
                onChange={setAccessMode}
                options={[
                  { id: 'invite', label: 'Send invitation (recommended)' },
                  { id: 'temp_password', label: 'Set a temporary password' },
                ]}
              />

              {accessMode === 'invite' ? (
                <div className="p-5 rounded-[20px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c] space-y-2">
                  <div className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                    Single-use e-mail link (valid 48 h)
                  </div>
                  <p className="text-xs text-[#8a8d93] leading-relaxed">
                    ProjoLink will e-mail{' '}
                    <span className="font-mono text-[#0b0b0c] dark:text-white">{trimmedEmail}</span>{' '}
                    a secure activation link so they choose their own password on first visit.
                  </p>
                </div>
              ) : (
                <div className="p-5 rounded-[20px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c] space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                      Generated strong password
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTempPassword(generateTempPassword());
                        setCopiedPwd(false);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" strokeWidth={1.5} />
                      Regenerate
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <code className="flex-1 h-11 px-4 rounded-2xl bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] font-mono text-sm flex items-center select-all">
                      {tempPassword}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(tempPassword);
                        setCopiedPwd(true);
                        setTimeout(() => setCopiedPwd(false), 1800);
                      }}
                      className="h-11 px-4 rounded-2xl bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedPwd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedPwd ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-[#8a8d93]">
                    <input
                      type="checkbox"
                      checked
                      disabled
                      className="w-4 h-4 accent-[#0b0b0c] dark:accent-white"
                    />
                    <span>Must change password at first login (enforced)</span>
                  </label>
                </div>
              )}

              {/* Plain-language Summary Card */}
              <div className="p-5 rounded-[20px] bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] space-y-1.5">
                <div className="text-[11px] opacity-70">Summary</div>
                <p className="text-sm font-semibold leading-relaxed">
                  {shortDisplayName} will be a {role} for {formatScopeLabel(currentScope)} and{' '}
                  {accessMode === 'invite'
                    ? 'receive an invitation by e-mail.'
                    : 'sign in with a temporary password.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Footer Controls */}
        <div className="px-6 sm:px-7 py-4 border-t border-[#0b0b0c]/8 dark:border-[#232326] flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
            >
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
          )}

          {step < 3 ? (
            <button
              type="button"
              disabled={step === 1 && !canAdvanceStep1}
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="px-6 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                onCreate({
                  firstName: firstName.trim(),
                  lastName: lastName.trim(),
                  email: trimmedEmail,
                  phone: phone.trim(),
                  role,
                  permissions,
                  roomScope: currentScope,
                  accessMode,
                  tempPassword: accessMode === 'temp_password' ? tempPassword : undefined,
                })
              }
              className="px-6 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              Create account
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   C. Edit Account Drawer (4 Tabs)
============================================================================ */
interface EditAccountDrawerProps {
  user: UserAccount | null;
  initialTab?: 'profile' | 'role' | 'security' | 'activity';
  onClose: () => void;
  adminCount: number;
  rooms: Room[];
  auditLog: AuditLogItem[];
  onSaveUser: (updated: UserAccount, summaryChange: string) => void;
  onResetPassword: (user: UserAccount) => void;
  onForceSignOut: (user: UserAccount) => void;
  onToggleDisable: (user: UserAccount) => void;
  onDeleteUser: (user: UserAccount) => void;
}

export const EditAccountDrawer: React.FC<EditAccountDrawerProps> = ({
  user,
  initialTab = 'profile',
  onClose,
  adminCount,
  rooms,
  auditLog,
  onSaveUser,
  onResetPassword,
  onForceSignOut,
  onToggleDisable,
  onDeleteUser,
}) => {
  const [tab, setTab] = useState<'profile' | 'role' | 'security' | 'activity'>('profile');
  const [draft, setDraft] = useState<UserAccount | null>(user);
  const [confirmDeleteName, setConfirmDeleteName] = useState('');
  const [deleteStepOpen, setDeleteStepOpen] = useState(false);
  const [securityFeedback, setSecurityFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDraft(user);
    setTab(initialTab);
    setConfirmDeleteName('');
    setDeleteStepOpen(initialTab === 'security');
    setSecurityFeedback(null);
  }, [user?.id, initialTab]);

  if (!user || !draft) return null;

  const isLastAdmin = user.role === 'Admin' && adminCount <= 1;
  const isSelf = Boolean(user.isCurrentUser);

  const userActivity = auditLog
    .filter((a) => a.who.toLowerCase() === user.name.toLowerCase())
    .slice(0, 10);

  const isDirty =
    draft.firstName !== user.firstName ||
    draft.lastName !== user.lastName ||
    draft.email !== user.email ||
    (draft.phone ?? '') !== (user.phone ?? '') ||
    draft.role !== user.role ||
    JSON.stringify(draft.permissions) !== JSON.stringify(user.permissions) ||
    JSON.stringify(draft.roomScope) !== JSON.stringify(user.roomScope);

  // Plain-language role change preview
  const roleChangePreview = (() => {
    if (!isDirty) return null;
    if (user.permissions.sendCommands && !draft.permissions.sendCommands) {
      return `After saving, ${draft.firstName} will no longer be able to send commands.`;
    }
    if (!user.permissions.sendCommands && draft.permissions.sendCommands) {
      return `After saving, ${draft.firstName} will be able to send remote commands.`;
    }
    if (user.permissions.manageAccounts && !draft.permissions.manageAccounts) {
      return `After saving, ${draft.firstName} will no longer be able to manage accounts.`;
    }
    if (draft.role !== user.role) {
      return `After saving, ${draft.firstName}'s role will change from ${user.role} to ${draft.role}.`;
    }
    return `Profile and permission updates are ready to save.`;
  })();

  const handlePresetRole = (nextRole: Exclude<BaseRole, 'Custom'>) => {
    if (isLastAdmin && nextRole !== 'Admin') return;
    setDraft({
      ...draft,
      role: nextRole,
      permissions: { ...ROLE_PRESETS[nextRole] },
    });
  };

  const handleTogglePerm = (key: keyof AccountPermissions) => {
    if (isLastAdmin && key === 'manageAccounts') return;
    const nextPerms = { ...draft.permissions, [key]: !draft.permissions[key] };
    setDraft({
      ...draft,
      role: inferRoleFromPermissions(nextPerms),
      permissions: nextPerms,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0b0b0c]/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#151517] h-full flex flex-col justify-between border-l border-[#0b0b0c]/10 dark:border-[#232326] shadow-2xl overflow-hidden"
      >
        {/* Header + Tabs */}
        <div className="px-6 sm:px-7 pt-6 pb-4 border-b border-[#0b0b0c]/8 dark:border-[#232326] space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] font-display text-sm font-bold flex items-center justify-center shrink-0">
                {`${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
                    {user.name}
                  </h2>
                  {isSelf && <StatusBadge tone="ink">You</StatusBadge>}
                </div>
                <p className="font-mono text-xs text-[#8a8d93]">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <SegmentedPills
            value={tab}
            onChange={setTab}
            options={[
              { id: 'profile', label: 'Profile' },
              { id: 'role', label: 'Role & permissions' },
              { id: 'security', label: 'Security' },
              { id: 'activity', label: 'Activity' },
            ]}
          />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-6 space-y-5">
          {tab === 'profile' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">First name</label>
                  <input
                    type="text"
                    value={draft.firstName}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        firstName: e.target.value,
                        name: `${e.target.value} ${draft.lastName}`.trim(),
                      })
                    }
                    className="mt-1.5 w-full h-11 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-sm focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">Last name</label>
                  <input
                    type="text"
                    value={draft.lastName}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        lastName: e.target.value,
                        name: `${draft.firstName} ${e.target.value}`.trim(),
                      })
                    }
                    className="mt-1.5 w-full h-11 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-sm focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[#8a8d93]">Staff e-mail</label>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  className="mt-1.5 w-full h-11 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-sm focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#8a8d93]">Phone number</label>
                <input
                  type="tel"
                  value={draft.phone ?? ''}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  placeholder="+213 555 00 00 00"
                  className="mt-1.5 w-full h-11 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-sm focus:outline-none"
                />
              </div>

              <div className="pt-2 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                    Room scope
                  </span>
                  <SegmentedPills
                    value={draft.roomScope.allRooms ? 'all' : 'scoped'}
                    onChange={(m) =>
                      setDraft({
                        ...draft,
                        roomScope:
                          m === 'all'
                            ? { allRooms: true, buildings: [], rooms: [] }
                            : {
                                allRooms: false,
                                buildings: draft.roomScope.buildings.length
                                  ? draft.roomScope.buildings
                                  : ['S'],
                                rooms: draft.roomScope.rooms,
                              },
                      })
                    }
                    options={[
                      { id: 'all', label: 'All rooms' },
                      { id: 'scoped', label: 'Scoped' },
                    ]}
                  />
                </div>

                {!draft.roomScope.allRooms && (
                  <div className="p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c] space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      {(['S', 'A', 'B', 'C'] as BuildingId[]).map((b) => {
                        const active = draft.roomScope.buildings.includes(b);
                        return (
                          <button
                            key={b}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? draft.roomScope.buildings.filter((x) => x !== b)
                                : [...draft.roomScope.buildings, b];
                              setDraft({
                                ...draft,
                                roomScope: { ...draft.roomScope, buildings: next },
                              });
                            }}
                            className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                              active
                                ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                                : 'bg-white dark:bg-[#151517] text-[#8a8d93]'
                            }`}
                          >
                            Building {b}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {rooms.slice(0, 10).map((r) => {
                        const active = draft.roomScope.rooms.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? draft.roomScope.rooms.filter((x) => x !== r.id)
                                : [...draft.roomScope.rooms, r.id];
                              setDraft({
                                ...draft,
                                roomScope: { ...draft.roomScope, rooms: next },
                              });
                            }}
                            className={`px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold cursor-pointer ${
                              active
                                ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                                : 'bg-white dark:bg-[#151517] text-[#8a8d93]'
                            }`}
                          >
                            {r.id}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'role' && (
            <div className="space-y-5">
              {isLastAdmin && (
                <div className="p-3.5 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs flex items-center gap-2.5 text-[#0b0b0c] dark:text-white">
                  <Lock className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>
                    {user.firstName} is the last remaining Admin and cannot be demoted.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                {(['Admin', 'Technician', 'Read-only'] as const).map((r) => {
                  const active = draft.role === r;
                  const disabled = isLastAdmin && r !== 'Admin';
                  return (
                    <button
                      key={r}
                      type="button"
                      disabled={disabled}
                      title={disabled ? 'At least one Admin must remain' : undefined}
                      onClick={() => handlePresetRole(r)}
                      className={`p-3.5 rounded-[18px] border text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] border-transparent'
                          : 'bg-[#EFEFF0]/55 dark:bg-[#0b0b0c] border-[#0b0b0c]/10 dark:border-[#232326]'
                      }`}
                    >
                      <div className="text-xs font-bold">{r}</div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#8a8d93]">Permissions</span>
                  <StatusBadge tone={draft.role === 'Custom' ? 'ink' : 'quiet'}>
                    {draft.role}
                  </StatusBadge>
                </div>

                <div className="space-y-2">
                  {PERMISSION_ROWS.map((p) => (
                    <label
                      key={p.key}
                      className="flex items-center justify-between p-3 rounded-2xl bg-[#EFEFF0]/55 dark:bg-[#0b0b0c] text-xs font-medium cursor-pointer"
                    >
                      <span>{p.label}</span>
                      <input
                        type="checkbox"
                        disabled={isLastAdmin && p.key === 'manageAccounts'}
                        checked={draft.permissions[p.key]}
                        onChange={() => handleTogglePerm(p.key)}
                        className="w-4 h-4 accent-[#0b0b0c] dark:accent-white cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {roleChangePreview && (
                <div className="p-4 rounded-2xl bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-medium">
                  {roleChangePreview}
                </div>
              )}
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-4">
              {securityFeedback && (
                <div className="p-3.5 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold flex items-center gap-2">
                  <Check className="w-4 h-4" strokeWidth={1.75} />
                  <span>{securityFeedback}</span>
                </div>
              )}

              <div className="p-4 rounded-[20px] border border-[#0b0b0c]/10 dark:border-[#232326] flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">Reset password</div>
                  <p className="text-xs text-[#8a8d93] mt-0.5">
                    Sends a single-use reset link to {user.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onResetPassword(user);
                    setSecurityFeedback(`Password reset link sent to ${user.email}.`);
                  }}
                  className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#EFEFF0] dark:hover:bg-[#232326] shrink-0 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Send link</span>
                </button>
              </div>

              <div className="p-4 rounded-[20px] border border-[#0b0b0c]/10 dark:border-[#232326] flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">Force sign-out everywhere</div>
                  <p className="text-xs text-[#8a8d93] mt-0.5">
                    Revokes all active browser and tablet sessions immediately
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onForceSignOut(user);
                    setSecurityFeedback(`All sessions signed out for ${user.name}.`);
                  }}
                  className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#EFEFF0] dark:hover:bg-[#232326] shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Sign out all</span>
                </button>
              </div>

              <div className="p-4 rounded-[20px] border border-[#0b0b0c]/10 dark:border-[#232326] flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">
                    {user.status === 'disabled' ? 'Enable account' : 'Disable account'}
                  </div>
                  <p className="text-xs text-[#8a8d93] mt-0.5">
                    {isSelf
                      ? 'You cannot disable your own account.'
                      : 'Reversible — keeps audit trail intact while blocking login.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSelf}
                  title={isSelf ? 'You cannot disable your own account' : undefined}
                  onClick={() => onToggleDisable(user)}
                  className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{user.status === 'disabled' ? 'Enable' : 'Disable'}</span>
                </button>
              </div>

              {/* Danger Zone: Delete requiring typing name */}
              <div className="p-4 rounded-[20px] border border-[#C8102E]/35 bg-[#C8102E]/[0.03] space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-[#C8102E]">Delete account</div>
                    <p className="text-xs text-[#8a8d93] mt-0.5">
                      {isSelf
                        ? 'You cannot delete the account you are signed in with.'
                        : isLastAdmin
                        ? 'The last remaining Admin cannot be deleted.'
                        : 'Permanently removes access. Audit log entries remain.'}
                    </p>
                  </div>
                  {!deleteStepOpen && (
                    <button
                      type="button"
                      disabled={isSelf || isLastAdmin}
                      title={
                        isSelf
                          ? 'Cannot delete your own account'
                          : isLastAdmin
                          ? 'Last remaining Admin cannot be deleted'
                          : undefined
                      }
                      onClick={() => setDeleteStepOpen(true)}
                      className="px-4 py-2 rounded-full bg-[#C8102E] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

                {deleteStepOpen && (
                  <div className="pt-2 space-y-2.5 border-t border-[#C8102E]/20">
                    <label className="block text-xs text-[#0b0b0c] dark:text-white">
                      Type <strong className="font-mono">{user.name}</strong> to confirm deletion
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={confirmDeleteName}
                        onChange={(e) => setConfirmDeleteName(e.target.value)}
                        placeholder={user.name}
                        className="flex-1 h-10 px-3.5 rounded-full bg-white dark:bg-[#0b0b0c] border border-[#C8102E]/40 text-xs focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={confirmDeleteName.trim() !== user.name}
                        onClick={() => onDeleteUser(user)}
                        className="px-4 h-10 rounded-full bg-[#C8102E] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        Confirm delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'activity' && (
            <div className="space-y-3">
              <div className="text-xs text-[#8a8d93]">
                Last {userActivity.length} recorded actions for {user.name}
              </div>
              {userActivity.length === 0 ? (
                <div className="p-8 rounded-[20px] bg-[#EFEFF0]/60 dark:bg-[#0b0b0c] text-center text-xs text-[#8a8d93]">
                  No recent actions recorded in the audit log yet.
                </div>
              ) : (
                <div className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326] rounded-[20px] border border-[#0b0b0c]/8 dark:border-[#232326] overflow-hidden">
                  {userActivity.map((item) => (
                    <div key={item.id} className="px-4 py-3 flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium text-[#0b0b0c] dark:text-white">
                          {item.what}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#8a8d93]">
                          {item.when} {item.roomId !== '—' ? `· Room ${item.roomId}` : ''}
                        </div>
                      </div>
                      <StatusBadge
                        tone={
                          item.result === 'Failed'
                            ? 'fault'
                            : item.result === 'Success'
                            ? 'ink'
                            : 'quiet'
                        }
                      >
                        {item.result}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Bottom Bar */}
        <div className="px-6 sm:px-7 py-4 border-t border-[#0b0b0c]/8 dark:border-[#232326] bg-white dark:bg-[#151517] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!isDirty}
            onClick={() => onSaveUser(draft, roleChangePreview ?? 'Updated account details')}
            className="px-6 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
};
