import React, { useMemo, useState } from 'react';
import { Check, Mail, ArrowRight, X, Plus } from 'lucide-react';
import { AlertItem, AlertStatus } from '../types';
import { LedStrip } from './LedStrip';

interface AlertsViewProps {
  alerts: AlertItem[];
  onTakeAlert: (alertId: string) => void;
  onResolveAlert: (alertId: string) => void;
  onSaveNotes: (alertId: string, notes: string) => void;
  onOpenRoom: (roomId: string) => void;
  emailRecipients: string[];
  onUpdateRecipients: (list: string[]) => void;
  onBackOverview: () => void;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  alerts,
  onTakeAlert,
  onResolveAlert,
  onSaveNotes,
  onOpenRoom,
  emailRecipients,
  onUpdateRecipients,
  onBackOverview,
}) => {
  const [tab, setTab] = useState<AlertStatus>('active');
  const [selectedId, setSelectedId] = useState<string>(alerts[0]?.id ?? '');
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');

  const visibleAlerts = useMemo(
    () => alerts.filter((a) => a.status === tab),
    [alerts, tab]
  );

  const selectedAlert = useMemo(() => {
    const found = visibleAlerts.find((a) => a.id === selectedId);
    return found ?? visibleAlerts[0] ?? null;
  }, [visibleAlerts, selectedId]);

  const counts = useMemo(
    () => ({
      active: alerts.filter((a) => a.status === 'active').length,
      acknowledged: alerts.filter((a) => a.status === 'acknowledged').length,
      resolved: alerts.filter((a) => a.status === 'resolved').length,
    }),
    [alerts]
  );

  const handleSelectAlert = (a: AlertItem) => {
    setSelectedId(a.id);
    setNoteDraft(a.notes);
    setNoteSavedFlash(false);
  };

  const handleSaveNote = () => {
    if (!selectedAlert) return;
    onSaveNotes(selectedAlert.id, noteDraft);
    setNoteSavedFlash(true);
    setTimeout(() => setNoteSavedFlash(false), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
            Alerts
          </h1>
          <p className="text-xs sm:text-sm text-[#8a8d93] mt-0.5">
            One-tap triage · assign to yourself, inspect state, or resolve
          </p>
        </div>

        <button
          type="button"
          onClick={() => setEmailModalOpen(true)}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white hover:border-[#0b0b0c] dark:hover:border-white transition-colors cursor-pointer"
        >
          <Mail className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Who gets e-mails?</span>
        </button>
      </div>

      {/* Three Status Tabs */}
      <div className="inline-flex items-center p-1 rounded-full bg-white dark:bg-[#151517] border border-[#0b0b0c]/8 dark:border-[#232326]">
        {(
          [
            { id: 'active', label: `Active (${counts.active})` },
            { id: 'acknowledged', label: `Acknowledged (${counts.acknowledged})` },
            { id: 'resolved', label: `Resolved (${counts.resolved})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              const first = alerts.find((a) => a.status === t.id);
              if (first) {
                setSelectedId(first.id);
                setNoteDraft(first.notes);
              }
            }}
            className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Empty State with large 4-dot strip animation */}
      {visibleAlerts.length === 0 ? (
        <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] py-16 px-6 text-center flex flex-col items-center justify-center gap-5">
          <div className="p-5 rounded-[20px] bg-[#EFEFF0] dark:bg-[#0b0b0c]">
            <LedStrip
              leds={{ gateway: 'ok', internet: 'ok', projector: 'ok', session: 'idle' }}
              size="lg"
              pulseAll
            />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
              No incidents. Enjoy the quiet.
            </h2>
            <p className="text-xs text-[#8a8d93]">
              No {tab} alerts right now across the 40 campus classrooms.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackOverview}
            className="px-5 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold cursor-pointer"
          >
            Back to Overview
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Alert Cards List */}
          <div className="lg:col-span-7 space-y-3">
            {visibleAlerts.map((alert) => {
              const isSelected = selectedAlert?.id === alert.id;
              return (
                <div
                  key={alert.id}
                  onClick={() => handleSelectAlert(alert)}
                  className={`rounded-[24px] bg-white dark:bg-[#151517] border p-5 flex items-center justify-between gap-4 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#0b0b0c] dark:border-white shadow-sm'
                      : 'border-[#0b0b0c]/8 dark:border-[#232326] hover:border-[#0b0b0c]/25 dark:hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    {/* Slim internal severity bar */}
                    <span
                      className={`w-1.5 h-12 rounded-full shrink-0 ${
                        alert.severity === 'critical'
                          ? 'bg-[#C8102E]'
                          : 'bg-[#8a8d93]'
                      }`}
                      aria-hidden="true"
                    />

                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-display text-xl font-bold text-[#0b0b0c] dark:text-white tabular-nums">
                          {alert.roomId}
                        </span>
                        <span className="text-[#8a8d93]" aria-hidden="true">·</span>
                        <span className="text-xs font-medium text-[#8a8d93] capitalize">
                          {alert.severity}
                        </span>
                        <span className="text-[#8a8d93]" aria-hidden="true">·</span>
                        <span className="font-mono text-xs text-[#8a8d93] tabular-nums">
                          open {alert.durationMinutes} min
                        </span>
                      </div>

                      <h3 className="mt-1 text-sm sm:text-base font-semibold text-[#0b0b0c] dark:text-white truncate">
                        {alert.title}
                      </h3>

                      {alert.assignedTo && (
                        <p className="mt-1 text-xs text-[#8a8d93]">
                          Assigned to {alert.assignedTo}
                        </p>
                      )}
                    </div>
                  </div>

                  <div
                    className="shrink-0 flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {alert.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onTakeAlert(alert.id)}
                        className="px-4 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                      >
                        Take it
                      </button>
                    )}
                    {alert.status === 'acknowledged' && (
                      <button
                        type="button"
                        onClick={() => onResolveAlert(alert.id)}
                        className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Resolve
                      </button>
                    )}
                    {alert.status === 'resolved' && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8a8d93]">
                        <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Closed
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Panel: Alert Detail & Notes */}
          {selectedAlert && (
            <div className="lg:col-span-5 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 space-y-5 lg:sticky lg:top-6">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#0b0b0c]/6 dark:border-[#232326]">
                <div>
                  <span className="font-mono text-[11px] text-[#8a8d93]">
                    {selectedAlert.id} · Opened {selectedAlert.openedAt}
                  </span>
                  <h2 className="mt-1 font-display text-2xl font-bold text-[#0b0b0c] dark:text-white">
                    Room {selectedAlert.roomId}
                  </h2>
                </div>
                <LedStrip leds={selectedAlert.ledsSnapshot} size="sm" />
              </div>

              <div className="space-y-2">
                <div className="text-sm font-semibold text-[#0b0b0c] dark:text-white">
                  {selectedAlert.title}
                </div>
                <p className="text-xs sm:text-sm text-[#8a8d93] leading-relaxed">
                  {selectedAlert.detail}
                </p>
              </div>

              <div className="p-4 rounded-[18px] bg-[#EFEFF0]/70 dark:bg-[#0b0b0c] space-y-1.5">
                <div className="text-[11px] font-semibold text-[#8a8d93]">
                  Suggested next step
                </div>
                <p className="text-xs text-[#0b0b0c] dark:text-white leading-relaxed">
                  {selectedAlert.suggestedFix}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="alert-notes"
                    className="text-xs font-semibold text-[#0b0b0c] dark:text-white"
                  >
                    Technician notes
                  </label>
                  {noteSavedFlash && (
                    <span className="text-[11px] font-medium text-[#0b0b0c] dark:text-white">
                      Saved
                    </span>
                  )}
                </div>
                <textarea
                  id="alert-notes"
                  rows={3}
                  value={noteDraft || selectedAlert.notes}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Add field check note, cable swap, or ticket ref..."
                  className="w-full rounded-[16px] bg-[#EFEFF0]/70 dark:bg-[#0b0b0c] border border-[#0b0b0c]/10 dark:border-[#232326] p-3 text-xs text-[#0b0b0c] dark:text-white placeholder:text-[#8a8d93] focus:outline-none focus:border-[#0b0b0c] dark:focus:border-white"
                />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleSaveNote}
                    className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white hover:bg-[#EFEFF0] dark:hover:bg-[#232326] transition-colors cursor-pointer"
                  >
                    Save note
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenRoom(selectedAlert.roomId)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0b0b0c] dark:text-white hover:text-[#C8102E] transition-colors cursor-pointer"
                  >
                    <span>Open room {selectedAlert.roomId}</span>
                    <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Email Recipients Modal */}
      {emailModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b0b0c]/45 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
                  Alert e-mail recipients
                </h3>
                <p className="text-xs text-[#8a8d93] mt-0.5">
                  Notified when a fault persists beyond 90 s
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="h-8 w-8 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-2">
              {emailRecipients.map((em) => (
                <div
                  key={em}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[#EFEFF0]/70 dark:bg-[#0b0b0c]"
                >
                  <span className="font-mono text-xs text-[#0b0b0c] dark:text-white">
                    {em}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRecipients(emailRecipients.filter((x) => x !== em))
                    }
                    className="text-xs text-[#8a8d93] hover:text-[#C8102E] cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newEmail.includes('@')) {
                  onUpdateRecipients([...emailRecipients, newEmail.trim()]);
                  setNewEmail('');
                }
              }}
              className="flex items-center gap-2"
            >
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="technician@univ-constantine2.dz"
                className="flex-1 h-10 px-4 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs text-[#0b0b0c] dark:text-white focus:outline-none"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Add
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};