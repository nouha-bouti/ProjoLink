import React, { useMemo, useState } from 'react';
import { Check, Download, ShieldAlert, ChevronDown } from 'lucide-react';
import { AuditLogItem, SystemSettings } from '../types';
import { SectionHeader, SegmentedPills, StatusBadge, SurfaceCard } from './ui';

/* 12. Settings */
interface SettingsPanelProps {
  settings: SystemSettings;
  onSaveSettings: (next: SystemSettings) => void;
  onApplyTheme: (pref: 'light' | 'dark' | 'auto') => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onSaveSettings,
  onApplyTheme,
}) => {
  const [section, setSection] = useState<'detection' | 'notifications' | 'broker' | 'appearance'>(
    'detection'
  );
  const [draft, setDraft] = useState<SystemSettings>(settings);
  const [dirty, setDirty] = useState(false);
  const [smtpTested, setSmtpTested] = useState<string | null>(null);
  const [brokerTested, setBrokerTested] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const patch = (partial: Partial<SystemSettings>) => {
    setDraft((prev) => ({ ...prev, ...partial }));
    setDirty(true);
    setSavedNotice(false);
  };

  return (
    <div className="relative space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sub-navigation */}
        <SurfaceCard padded="sm" className="lg:col-span-3 space-y-1">
          {(
            [
              { id: 'detection', label: 'Detection' },
              { id: 'notifications', label: 'Notifications' },
              { id: 'broker', label: 'Broker' },
              { id: 'appearance', label: 'Appearance' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`w-full px-4 py-2.5 rounded-full text-left text-xs font-semibold transition-colors cursor-pointer ${
                section === item.id
                  ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                  : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </SurfaceCard>

        {/* Right Content */}
        <SurfaceCard padded="lg" className="lg:col-span-9 space-y-6">
          {section === 'detection' && (
            <div className="space-y-5">
              <SectionHeader
                title="Detection thresholds"
                subtitle="Control how fast ProjoLink flags silent gateways and uplink probes"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">
                    Heartbeat timeout (seconds)
                  </label>
                  <input
                    type="number"
                    min={30}
                    max={300}
                    step={15}
                    value={draft.heartbeatTimeoutSec}
                    onChange={(e) =>
                      patch({ heartbeatTimeoutSec: Number(e.target.value) || 90 })
                    }
                    className="mt-1.5 w-full h-10 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-sm font-semibold focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">
                    Internet test period (seconds)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={300}
                    step={15}
                    value={draft.internetTestPeriodSec}
                    onChange={(e) =>
                      patch({ internetTestPeriodSec: Number(e.target.value) || 60 })
                    }
                    className="mt-1.5 w-full h-10 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-sm font-semibold focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                  />
                </div>
              </div>

              <div className="p-4 rounded-[18px] bg-[#EFEFF0]/75 dark:bg-[#0b0b0c] flex items-center justify-between gap-4">
                <span className="text-xs text-[#8a8d93]">Live threshold behavior</span>
                <StatusBadge tone="ink">
                  Alert after {draft.heartbeatTimeoutSec} s of silence
                </StatusBadge>
              </div>
            </div>
          )}

          {section === 'notifications' && (
            <div className="space-y-5">
              <SectionHeader
                title="E-mail notifications"
                subtitle="Campus SMTP dispatch for unacknowledged critical faults"
              />

              <label className="flex items-center justify-between p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c] cursor-pointer">
                <div>
                  <div className="text-sm font-semibold">Enable e-mail alerts</div>
                  <div className="text-xs text-[#8a8d93]">
                    Sends plain-language fault summary to on-duty technicians
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.emailEnabled}
                  onChange={(e) => patch({ emailEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[#0b0b0c] dark:accent-white cursor-pointer"
                />
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSmtpTested('SMTP test e-mail delivered to Karim (240 ms)')}
                  className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold hover:bg-[#EFEFF0] dark:hover:bg-[#232326] transition-colors cursor-pointer"
                >
                  Send SMTP test
                </button>
                {smtpTested && (
                  <StatusBadge tone="ink">
                    <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                    {smtpTested}
                  </StatusBadge>
                )}
              </div>
            </div>
          )}

          {section === 'broker' && (
            <div className="space-y-5">
              <SectionHeader
                title="MQTT Broker"
                subtitle="Encrypted telemetry transport between classroom gateways and console"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-[#8a8d93]">Broker host</label>
                  <input
                    type="text"
                    value={draft.brokerHost}
                    onChange={(e) => patch({ brokerHost: e.target.value })}
                    className="mt-1.5 w-full h-10 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8a8d93]">TLS Port</label>
                  <input
                    type="number"
                    value={draft.brokerPort}
                    onChange={(e) => patch({ brokerPort: Number(e.target.value) || 8883 })}
                    className="mt-1.5 w-full h-10 px-4 rounded-2xl bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] font-mono text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#0b0b0c] dark:focus:ring-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-[18px] bg-[#EFEFF0]/65 dark:bg-[#0b0b0c]">
                <span className="text-xs font-medium">
                  TLS 1.3 certificate verification: {draft.brokerTls ? 'Enabled' : 'Disabled'}
                </span>
                <button
                  type="button"
                  onClick={() => setBrokerTested('TLS handshake OK on port 8883 (14 ms)')}
                  className="px-4 py-1.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold cursor-pointer"
                >
                  Test connection
                </button>
              </div>
              {brokerTested && (
                <StatusBadge tone="ink">
                  <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                  {brokerTested}
                </StatusBadge>
              )}
            </div>
          )}

          {section === 'appearance' && (
            <div className="space-y-5">
              <SectionHeader
                title="Appearance"
                subtitle="Choose light, dark, or follow system setting"
              />

              <SegmentedPills
                value={draft.themePreference}
                onChange={(mode) => {
                  patch({ themePreference: mode });
                  onApplyTheme(mode);
                }}
                options={[
                  { id: 'light', label: 'Light' },
                  { id: 'dark', label: 'Dark' },
                  { id: 'auto', label: 'Auto' },
                ]}
              />
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* Sticky Save Changes Bar */}
      {(dirty || savedNotice) && (
        <div className="sticky bottom-4 z-20 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] px-5 py-3 flex items-center justify-between gap-4 shadow-2xl">
          <span className="text-xs font-medium">
            {savedNotice
              ? 'Settings saved and synced to gateways.'
              : 'You have unsaved configuration changes.'}
          </span>
          <div className="flex items-center gap-2">
            {dirty && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(settings);
                    setDirty(false);
                  }}
                  className="px-3.5 py-1.5 rounded-full text-xs opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSaveSettings(draft);
                    setDirty(false);
                    setSavedNotice(true);
                    setTimeout(() => setSavedNotice(false), 2400);
                  }}
                  className="px-4 py-1.5 rounded-full bg-[#C8102E] text-white text-xs font-semibold cursor-pointer"
                >
                  Save changes
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* 13. Audit Log */
interface AuditLogPanelProps {
  auditLog: AuditLogItem[];
}

export const AuditLogPanel: React.FC<AuditLogPanelProps> = ({ auditLog }) => {
  const [personFilter, setPersonFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState<'ALL' | 'OVERRIDE'>('ALL');

  const people = useMemo(
    () => Array.from(new Set(auditLog.map((a) => a.who))),
    [auditLog]
  );

  const filtered = useMemo(() => {
    return auditLog.filter((item) => {
      if (personFilter !== 'ALL' && item.who !== personFilter) return false;
      if (actionFilter === 'OVERRIDE' && !item.isOverride) return false;
      return true;
    });
  }, [auditLog, personFilter, actionFilter]);

  const exportAuditCsv = () => {
    const csv = [
      'ID,Who,What,Room,When,Result,Override',
      ...filtered.map(
        (a) =>
          `${a.id},"${a.who}","${a.what}",${a.roomId},"${a.when}",${a.result},${Boolean(
            a.isOverride
          )}`
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'projolink-audit-log.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <SurfaceCard padded="md" className="space-y-4">
        <SectionHeader
          title="Audit log"
          subtitle="Read-only record of commands, changes, and admin session-lock overrides"
          right={
            <button
              type="button"
              onClick={exportAuditCsv}
              className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] bg-white dark:bg-[#151517] text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Export CSV</span>
            </button>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <select
              aria-label="Filter audit log by person"
              value={personFilter}
              onChange={(e) => setPersonFilter(e.target.value)}
              className="appearance-none h-9 pl-4 pr-9 rounded-full bg-[#EFEFF0]/80 dark:bg-[#0b0b0c] text-xs font-semibold text-[#0b0b0c] dark:text-white focus:outline-none cursor-pointer"
            >
              <option value="ALL">All staff</option>
              {people.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-[#8a8d93] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
          </div>

          <SegmentedPills
            value={actionFilter}
            onChange={setActionFilter}
            options={[
              { id: 'ALL', label: 'All actions' },
              { id: 'OVERRIDE', label: 'Overrides only' },
            ]}
          />
        </div>
      </SurfaceCard>

      <SurfaceCard padded="none" className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#0b0b0c]/8 dark:border-[#232326] text-[11px] font-semibold text-[#8a8d93]">
                <th className="py-3.5 px-5">Who</th>
                <th className="py-3.5 px-4">What</th>
                <th className="py-3.5 px-4">Room</th>
                <th className="py-3.5 px-4">When</th>
                <th className="py-3.5 px-5">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326] text-xs sm:text-sm">
              {filtered.map((item) => (
                <tr
                  key={item.id}
                  className={
                    item.isOverride
                      ? 'bg-[#8a8d93]/14 dark:bg-[#8a8d93]/14'
                      : 'hover:bg-[#EFEFF0]/45 dark:hover:bg-[#0b0b0c]/40 transition-colors'
                  }
                >
                  <td className="py-3.5 px-5 font-semibold text-[#0b0b0c] dark:text-white">
                    {item.who}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2">
                      {item.isOverride && (
                        <ShieldAlert className="w-3.5 h-3.5 text-[#C8102E] shrink-0" strokeWidth={1.5} />
                      )}
                      <span>{item.what}</span>
                    </div>
                    {item.reason && (
                      <div className="mt-0.5 text-[11px] text-[#8a8d93]">
                        Reason: {item.reason}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 font-display text-base font-bold tabular-nums">
                    {item.roomId}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs text-[#8a8d93] tabular-nums">
                    {item.when}
                  </td>
                  <td className="py-3.5 px-5">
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SurfaceCard>
    </div>
  );
};
