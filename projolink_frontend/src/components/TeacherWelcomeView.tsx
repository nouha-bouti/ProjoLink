import React, { useState } from 'react';
import { ArrowLeft, Wifi, Check, AlertCircle } from 'lucide-react';
import { Room } from '../types';
import { LedStrip } from './LedStrip';

interface TeacherWelcomeViewProps {
  room: Room;
  onReportProblem: (roomId: string) => void;
  onExit: () => void;
}

export const TeacherWelcomeView: React.FC<TeacherWelcomeViewProps> = ({
  room,
  onReportProblem,
  onExit,
}) => {
  const [reported, setReported] = useState(false);

  const isFaulty =
    room.leds.gateway === 'fault' ||
    room.leds.internet === 'fault' ||
    room.leds.projector === 'fault';

  return (
    <div className="min-h-screen w-full bg-[#EFEFF0] dark:bg-[#0b0b0c] p-4 sm:p-6 flex flex-col items-center justify-center">
      <div className="w-full max-w-sm space-y-4">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Back to technician console</span>
        </button>

        {/* Tiny mobile-first QR screen served by the gateway */}
        <div
          className={`rounded-[32px] p-7 border shadow-2xl flex flex-col justify-between min-h-[540px] ${
            isFaulty
              ? 'bg-[#C8102E] text-white border-[#C8102E]'
              : 'bg-white dark:bg-[#151517] text-[#0b0b0c] dark:text-white border-[#0b0b0c]/10 dark:border-[#232326]'
          }`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold opacity-75">ProjoLink</span>
              <LedStrip
                leds={room.leds}
                size="xs"
                onRedCard={isFaulty}
              />
            </div>

            <div className="pt-2">
              <div className="font-display text-6xl font-bold tracking-tight tabular-nums leading-none">
                {room.id}
              </div>
              <div className="mt-3 inline-flex items-center gap-2 font-mono text-xs opacity-80">
                <Wifi className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{room.wifiSsid}</span>
              </div>
            </div>
          </div>

          <div className="my-8 space-y-3">
            {isFaulty ? (
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" strokeWidth={1.75} />
                <p className="font-display text-2xl font-semibold leading-snug">
                  Projector not answering. Technicians have been notified.
                </p>
              </div>
            ) : (
              <p className="font-display text-2xl font-semibold leading-snug">
                Ready: you can project and keep Internet
              </p>
            )}
          </div>

          <div className="space-y-3">
            <button
              type="button"
              disabled={reported}
              onClick={() => {
                onReportProblem(room.id);
                setReported(true);
              }}
              className={`w-full h-14 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 transition-opacity cursor-pointer ${
                isFaulty
                  ? 'bg-[#0b0b0c] text-white'
                  : 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
              } disabled:opacity-75`}
            >
              {reported ? (
                <>
                  <Check className="w-4 h-4" strokeWidth={2} />
                  <span>Technicians notified</span>
                </>
              ) : (
                <span>Report a problem</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
