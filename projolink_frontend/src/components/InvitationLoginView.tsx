import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, Check, ArrowLeft, Sun, Moon, Clock } from 'lucide-react';
import { Language, UserAccount } from '../types';
import { LedStrip } from './LedStrip';
import { SegmentedPills } from './ui';

interface InvitationLoginViewProps {
  user: UserAccount;
  isDark: boolean;
  language: Language;
  onChangeTheme: (dark: boolean) => void;
  onChangeLanguage: (lang: Language) => void;
  onActivate: (userId: string) => void;
  onRequestNewLink: (user: UserAccount) => void;
  onExit: () => void;
}

export const InvitationLoginView: React.FC<InvitationLoginViewProps> = ({
  user,
  isDark,
  language,
  onChangeTheme,
  onChangeLanguage,
  onActivate,
  onRequestNewLink,
  onExit,
}) => {
  const [simulateExpired, setSimulateExpired] = useState(Boolean(user.inviteExpired));
  const [step, setStep] = useState<'password' | 'preferences'>('password');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [requestedNewLink, setRequestedNewLink] = useState(false);

  const checks = useMemo(
    () => [
      { id: 'len', label: 'At least 8 characters', ok: password.length >= 8 },
      { id: 'num', label: 'At least one number', ok: /\d/.test(password) },
      {
        id: 'case',
        label: 'Upper & lowercase letters',
        ok: /[a-z]/.test(password) && /[A-Z]/.test(password),
      },
      {
        id: 'sym',
        label: 'One special symbol (!@#$...)',
        ok: /[^A-Za-z0-9]/.test(password),
      },
    ],
    [password]
  );

  const strengthCount = checks.filter((c) => c.ok).length;
  const strengthLabel =
    strengthCount <= 1
      ? 'Weak'
      : strengthCount === 2
      ? 'Fair'
      : strengthCount === 3
      ? 'Good'
      : 'Strong';

  const canActivate =
    strengthCount >= 3 && password.length >= 8 && password === confirmPassword;

  const scopeSummary = user.roomScope.allRooms
    ? 'All 40 rooms'
    : [
        user.roomScope.buildings.length
          ? `Building ${user.roomScope.buildings.join(', ')}`
          : '',
        user.roomScope.rooms.length ? user.roomScope.rooms.join(', ') : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Assigned rooms';

  return (
    <div className="min-h-screen w-full bg-[#0b0b0c] text-white flex flex-col justify-between p-4 sm:p-8">
      {/* Top Preview Bar */}
      <div className="max-w-3xl w-full mx-auto flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExit}
          className="px-3.5 py-1.5 rounded-full border border-white/15 text-xs font-semibold text-white/85 hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Back to console</span>
        </button>

        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white/10">
          <button
            type="button"
            onClick={() => {
              setSimulateExpired(false);
              setRequestedNewLink(false);
            }}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
              !simulateExpired ? 'bg-white text-[#0b0b0c]' : 'text-white/70'
            }`}
          >
            Valid link
          </button>
          <button
            type="button"
            onClick={() => setSimulateExpired(true)}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
              simulateExpired ? 'bg-[#C8102E] text-white' : 'text-white/70'
            }`}
          >
            Expired link
          </button>
        </div>
      </div>

      {/* Centered Card with Animating 4-LED Strip */}
      <div className="my-auto py-8 flex flex-col items-center">
        <div className="mb-7 flex flex-col items-center gap-3">
          <LedStrip
            leds={{
              gateway: 'ok',
              internet: 'ok',
              projector: simulateExpired ? 'fault' : 'ok',
              session: 'idle',
            }}
            size="lg"
            inverted
            pulseAll={!simulateExpired}
          />
          <span className="font-display text-sm font-semibold tracking-tight text-white/75">
            ProjoLink
          </span>
        </div>

        <div className="w-full max-w-md rounded-[28px] bg-white text-[#0b0b0c] p-7 sm:p-8 shadow-2xl space-y-6">
          {simulateExpired ? (
            /* Friendly Expired Link Screen */
            <div className="space-y-5">
              <div className="w-10 h-10 rounded-full bg-[#C8102E]/10 text-[#C8102E] flex items-center justify-center">
                <Clock className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-[#0b0b0c]">
                  This invitation link expired
                </h1>
                <p className="mt-2 text-xs sm:text-sm text-[#8a8d93] leading-relaxed">
                  Single-use activation links stay valid for 48 hours. Yours for{' '}
                  <span className="font-mono text-[#0b0b0c]">{user.email}</span> is no longer active.
                </p>
              </div>

              {requestedNewLink ? (
                <div className="p-4 rounded-2xl bg-[#EFEFF0] text-xs font-medium text-[#0b0b0c] flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>
                    Request sent. An administrator will send you a fresh 48-hour link shortly.
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onRequestNewLink(user);
                    setRequestedNewLink(true);
                  }}
                  className="w-full py-3 rounded-full bg-[#0b0b0c] text-white text-xs sm:text-sm font-semibold hover:opacity-90 cursor-pointer"
                >
                  Request a new link
                </button>
              )}

              <button
                type="button"
                onClick={onExit}
                className="w-full py-2.5 rounded-full border border-[#0b0b0c]/12 text-xs font-semibold text-[#8a8d93] hover:text-[#0b0b0c] cursor-pointer"
              >
                Return to sign in
              </button>
            </div>
          ) : step === 'password' ? (
            /* Valid First-Login Activation Form */
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight text-[#0b0b0c]">
                  Welcome to ProjoLink, {user.firstName}.
                </h1>
                <p className="mt-1.5 text-xs sm:text-sm text-[#8a8d93]">
                  You have been invited as{' '}
                  <strong className="text-[#0b0b0c]">{user.role}</strong> · {scopeSummary}
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">
                    Choose your password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      type={showPwd ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full h-11 pl-4 pr-11 rounded-2xl bg-[#EFEFF0] text-sm text-[#0b0b0c] focus:outline-none focus:ring-1 focus:ring-[#0b0b0c]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPwd((v) => !v)}
                      aria-label={showPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8a8d93] hover:text-[#0b0b0c] cursor-pointer"
                    >
                      {showPwd ? (
                        <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                      ) : (
                        <Eye className="w-4 h-4" strokeWidth={1.5} />
                      )}
                    </button>
                  </div>

                  {/* Strength meter */}
                  <div className="mt-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#8a8d93]">Password strength</span>
                      <span
                        className={`font-semibold ${
                          strengthCount <= 1 ? 'text-[#C8102E]' : 'text-[#0b0b0c]'
                        }`}
                      >
                        {password ? strengthLabel : 'Enter password'}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((idx) => (
                        <div
                          key={idx}
                          className={`h-1.5 rounded-full transition-colors ${
                            idx <= strengthCount
                              ? strengthCount <= 1
                                ? 'bg-[#C8102E]'
                                : 'bg-[#0b0b0c]'
                              : 'bg-[#EFEFF0]'
                          }`}
                        />
                      ))}
                    </div>

                    {/* Checklist */}
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                      {checks.map((c) => (
                        <li
                          key={c.id}
                          className={`flex items-center gap-1.5 text-[11px] ${
                            c.ok ? 'text-[#0b0b0c] font-medium' : 'text-[#8a8d93]'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded-full flex items-center justify-center border ${
                              c.ok
                                ? 'bg-[#0b0b0c] border-[#0b0b0c] text-white'
                                : 'border-[#8a8d93]/40'
                            }`}
                          >
                            {c.ok && <Check className="w-2.5 h-2.5" strokeWidth={2} />}
                          </span>
                          <span>{c.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">
                    Confirm password
                  </label>
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="mt-1.5 w-full h-11 px-4 rounded-2xl bg-[#EFEFF0] text-sm text-[#0b0b0c] focus:outline-none focus:ring-1 focus:ring-[#0b0b0c]"
                  />
                  {confirmPassword.length > 0 && confirmPassword !== password && (
                    <p className="mt-1.5 text-[11px] font-medium text-[#C8102E]">
                      Passwords do not match yet.
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={!canActivate}
                onClick={() => setStep('preferences')}
                className="w-full py-3 rounded-full bg-[#0b0b0c] text-white text-xs sm:text-sm font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                Activate my account
              </button>
            </div>
          ) : (
            /* Optional Post-Activation Preferences Step */
            <div className="space-y-6">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EFEFF0] text-[11px] font-semibold text-[#0b0b0c]">
                  <Check className="w-3 h-3" strokeWidth={2} />
                  Account activated
                </span>
                <h2 className="mt-3 font-display text-2xl font-semibold text-[#0b0b0c]">
                  Choose your workspace preferences
                </h2>
                <p className="mt-1 text-xs text-[#8a8d93]">
                  Optional — you can change language or theme anytime from your profile menu.
                </p>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#EFEFF0]">
                  <span className="text-xs font-semibold">Language</span>
                  <SegmentedPills
                    variant="surface"
                    value={language}
                    onChange={onChangeLanguage}
                    options={[
                      { id: 'FR', label: 'FR' },
                      { id: 'EN', label: 'EN' },
                      { id: 'AR', label: 'AR' },
                    ]}
                  />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#EFEFF0]">
                  <span className="text-xs font-semibold">Appearance</span>
                  <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white border border-[#0b0b0c]/10">
                    <button
                      type="button"
                      onClick={() => onChangeTheme(false)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        !isDark ? 'bg-[#0b0b0c] text-white' : 'text-[#8a8d93]'
                      }`}
                    >
                      <Sun className="w-3 h-3" strokeWidth={1.5} />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTheme(true)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        isDark ? 'bg-[#0b0b0c] text-white' : 'text-[#8a8d93]'
                      }`}
                    >
                      <Moon className="w-3 h-3" strokeWidth={1.5} />
                      <span>Dark</span>
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onActivate(user.id)}
                className="w-full py-3 rounded-full bg-[#0b0b0c] text-white text-xs sm:text-sm font-semibold hover:opacity-90 cursor-pointer"
              >
                Continue to ProjoLink
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="text-center text-[11px] text-white/40">
        Access reserved to authorized campus AV &amp; IT staff
      </div>
    </div>
  );
};
