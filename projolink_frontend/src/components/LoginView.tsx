import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Moon, Sun, Check } from 'lucide-react';
import { LedStrip } from './LedStrip';

interface LoginViewProps {
  // Returns an error message to show, or null when sign-in succeeded.
  onLogin: (email: string, password: string) => Promise<string | null>;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLogin,
  isDark,
  onToggleTheme,
}) => {
  const [email, setEmail] = useState('karim.benali@univ-constantine2.dz');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@') || password.trim().length < 4) {
      setErrorMsg('Enter your staff email and password to continue.');
      setShaking(false);
      requestAnimationFrame(() => setShaking(true));
      return;
    }
    setErrorMsg(null);
    onLogin(email.trim(), password).then((err) => {
      if (err) {
        setErrorMsg(err);
        setShaking(false);
        requestAnimationFrame(() => setShaking(true));
      }
    });
  };

  const triggerErrorDemo = () => {
    setPassword('');
    setErrorMsg('Invalid credentials. Check your staff password and try again.');
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  };

  return (
    <div className="min-h-screen w-full bg-[#EFEFF0] dark:bg-[#0b0b0c] p-3 sm:p-6 flex items-center justify-center transition-colors duration-200">
      <div className="relative w-full max-w-[1220px] min-h-[680px] rounded-[32px] overflow-hidden bg-white dark:bg-[#151517] border border-[#0b0b0c]/8 dark:border-[#232326] shadow-[0_24px_80px_-24px_rgba(11,11,12,0.18)] grid grid-cols-1 lg:grid-cols-12">
        {/* Corner Light/Dark toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="absolute top-5 right-5 z-20 h-10 w-10 rounded-full border border-[#0b0b0c]/10 dark:border-[#232326] bg-[#EFEFF0]/80 dark:bg-[#0b0b0c]/80 flex items-center justify-center text-[#0b0b0c] dark:text-white hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] transition-colors cursor-pointer"
        >
          {isDark ? <Sun className="w-4 h-4" strokeWidth={1.5} /> : <Moon className="w-4 h-4" strokeWidth={1.5} />}
        </button>

        {/* Left panel: ink #0b0b0c with huge slowly pulsing 4-LED strip */}
        <div className="lg:col-span-6 bg-[#0b0b0c] text-white p-8 sm:p-12 lg:p-14 flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="font-display text-2xl font-bold tracking-tight text-white">
              ProjoLink
            </span>
            <span className="font-mono text-xs text-[#8a8d93] tabular-nums">
              40 gateways · Campus North
            </span>
          </div>

          <div className="my-12 lg:my-0 flex flex-col items-start gap-8">
            <div className="p-6 sm:p-8 rounded-[24px] bg-[#151517] border border-[#232326] inline-flex flex-col gap-5">
              <LedStrip
                leds={{ gateway: 'ok', internet: 'ok', projector: 'ok', session: 'active' }}
                size="hero"
                showLabels
                inverted
                pulseAll
              />
            </div>

            <div className="space-y-3 max-w-md">
              <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-semibold leading-[1.1] tracking-tight text-white [text-wrap:balance]">
                Know which room is down before the teacher does.
              </h1>
              <p className="text-sm sm:text-base text-[#8a8d93] leading-relaxed">
                Quiet classroom supervision across every projection gateway, uplink, and PJLink endpoint.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-6 text-xs text-[#8a8d93] font-mono">
            <span>Gateway</span>
            <span aria-hidden="true">·</span>
            <span>Internet</span>
            <span aria-hidden="true">·</span>
            <span>Projector</span>
            <span aria-hidden="true">·</span>
            <span>Session</span>
          </div>
        </div>

        {/* Right panel: sign-in card */}
        <div className="lg:col-span-6 p-8 sm:p-12 lg:p-16 flex flex-col justify-between bg-white dark:bg-[#151517]">
          <div className="pt-4 lg:pt-8" />

          <div className={`w-full max-w-[380px] mx-auto ${shaking ? 'animate-gentle-shake' : ''}`}>
            <div className="mb-8">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
                Technician sign in
              </h2>
              <p className="mt-2 text-sm text-[#8a8d93]">
                Sign in with your campus IT account to monitor active classrooms.
              </p>
            </div>

            {forgotOpen ? (
              <div className="space-y-5">
                {resetSent ? (
                  <div className="p-5 rounded-[20px] bg-[#EFEFF0] dark:bg-[#0b0b0c] border border-[#0b0b0c]/10 dark:border-[#232326] space-y-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#0b0b0c] dark:text-white">
                      <Check className="w-4 h-4" strokeWidth={1.75} />
                      Reset link dispatched
                    </div>
                    <p className="text-xs text-[#8a8d93] leading-relaxed">
                      Check <span className="font-mono text-[#0b0b0c] dark:text-white">{email}</span> for a one-time access link from campus IT.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <label className="block">
                      <span className="text-xs font-medium text-[#8a8d93]">Staff email</span>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1.5 w-full px-0 py-2.5 bg-transparent border-b border-[#0b0b0c]/20 dark:border-white/20 text-[#0b0b0c] dark:text-white text-sm focus:outline-none focus:border-[#0b0b0c] dark:focus:border-white transition-colors"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setResetSent(true)}
                      className="w-full h-11 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      Send reset link
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setForgotOpen(false);
                    setResetSent(false);
                  }}
                  className="text-xs font-medium text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white transition-colors cursor-pointer"
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6" noValidate>
                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-[#8a8d93]">
                    Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="karim.benali@univ-constantine2.dz"
                    className={`mt-1 w-full py-2.5 bg-transparent border-b-2 text-sm text-[#0b0b0c] dark:text-white focus:outline-none transition-colors ${
                      errorMsg && !email.includes('@')
                        ? 'border-[#C8102E]'
                        : 'border-[#0b0b0c]/15 dark:border-[#232326] focus:border-[#0b0b0c] dark:focus:border-white'
                    }`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="login-password" className="block text-xs font-medium text-[#8a8d93]">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setForgotOpen(true)}
                      className="text-xs font-medium text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="••••••••••••"
                      className={`w-full py-2.5 pr-9 bg-transparent border-b-2 text-sm text-[#0b0b0c] dark:text-white focus:outline-none transition-colors ${
                        errorMsg
                          ? 'border-[#C8102E]'
                          : 'border-[#0b0b0c]/15 dark:border-[#232326] focus:border-[#0b0b0c] dark:focus:border-white'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                      ) : (
                        <Eye className="w-4 h-4" strokeWidth={1.5} />
                      )}
                    </button>
                  </div>

                  {errorMsg && (
                    <p className="mt-2 text-xs font-medium text-[#C8102E]" role="alert">
                      {errorMsg}
                    </p>
                  )}
                </div>

                <div className="pt-2 space-y-3">
                  <button
                    type="submit"
                    className="w-full h-12 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] transition-all cursor-pointer"
                  >
                    <span>Sign in</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                  </button>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={triggerErrorDemo}
                      className="text-[11px] text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white underline underline-offset-4 cursor-pointer"
                    >
                    </button>
                    <button
                      type="button"
                      onClick={() => onLogin(email.trim() || 'karim.benali@univ-constantine2.dz', password).then((err) => err && setErrorMsg(err))}
                      className="text-[11px] font-medium text-[#0b0b0c] dark:text-white hover:underline underline-offset-4 cursor-pointer"
                    >
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          <div className="pt-8 text-center lg:text-left">
            <p className="text-xs text-[#8a8d93]">
              Access reserved to authorized staff
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};