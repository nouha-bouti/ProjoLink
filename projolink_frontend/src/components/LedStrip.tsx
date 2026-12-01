import React from 'react';
import { FourLedState } from '../types';

interface LedStripProps {
  leds: FourLedState;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero';
  showLabels?: boolean;
  inverted?: boolean; // on dark ink surfaces (e.g. Login left panel, red hero card, terminal)
  onRedCard?: boolean; // when sitting directly on #C8102E card
  pulseAll?: boolean; // slow pulse for Login & Empty states
  brokerOffline?: boolean;
}

export const LedStrip: React.FC<LedStripProps> = ({
  leds,
  size = 'sm',
  showLabels = false,
  inverted = false,
  onRedCard = false,
  pulseAll = false,
  brokerOffline = false,
}) => {
  const items: { key: keyof FourLedState; label: string; state: 'ok' | 'fault' | 'active' | 'idle' }[] = [
    { key: 'gateway', label: 'Gateway', state: leds.gateway },
    { key: 'internet', label: 'Internet', state: leds.internet },
    { key: 'projector', label: 'Projector', state: leds.projector },
    { key: 'session', label: 'Session', state: leds.session },
  ];

  const dotDims = {
    xs: 'w-2 h-2',
    sm: 'w-2.5 h-2.5',
    md: 'w-3 h-3',
    lg: 'w-4 h-4',
    hero: 'w-7 h-7 sm:w-9 sm:h-9',
  }[size];

  const ringPad = {
    xs: 'p-[2px]',
    sm: 'p-[3px]',
    md: 'p-[3px]',
    lg: 'p-1',
    hero: 'p-1.5 sm:p-2',
  }[size];

  const gapClass = {
    xs: 'gap-1.5',
    sm: 'gap-2',
    md: 'gap-3.5',
    lg: 'gap-4',
    hero: 'gap-5 sm:gap-7',
  }[size];

  return (
    <div
      className={`inline-flex items-center ${gapClass}`}
      role="group"
      aria-label={`Gateway ${leds.gateway}, Internet ${leds.internet}, Projector ${leds.projector}, Session ${leds.session}`}
    >
      {items.map((item, idx) => {
        const isFault = item.state === 'fault';
        const isIdle = item.state === 'idle';
        const isActive = item.state === 'active';

        let outerRing = '';
        let innerDot = '';

        if (brokerOffline) {
          outerRing = 'ring-1 ring-[#8a8d93]/35';
          innerDot = 'bg-[#8a8d93]/40';
        } else if (onRedCard) {
          if (isFault) {
            outerRing = 'ring-1 ring-white/80 bg-white/15';
            innerDot = 'bg-white animate-led-fault';
          } else if (isIdle) {
            outerRing = 'ring-1 ring-white/30';
            innerDot = 'border border-white/50 bg-transparent';
          } else {
            outerRing = 'ring-1 ring-white/40';
            innerDot = 'bg-white/90';
          }
        } else if (inverted) {
          if (isFault) {
            outerRing = 'ring-1 ring-[#C8102E]/60 bg-[#C8102E]/15';
            innerDot = 'bg-[#C8102E] animate-led-fault';
          } else if (isIdle) {
            outerRing = 'ring-1 ring-white/20';
            innerDot = 'border border-white/45 bg-transparent';
          } else if (isActive) {
            outerRing = 'ring-1 ring-white/50 bg-white/10';
            innerDot = 'bg-white';
          } else {
            outerRing = 'ring-1 ring-white/25';
            innerDot = 'bg-white/90';
          }
        } else {
          if (isFault) {
            outerRing = 'ring-1 ring-[#C8102E]/50 bg-[#C8102E]/10';
            innerDot = 'bg-[#C8102E] animate-led-fault';
          } else if (isIdle) {
            outerRing = 'ring-1 ring-[#8a8d93]/25 dark:ring-white/15';
            innerDot = 'border-[1.5px] border-[#8a8d93]/70 dark:border-[#8a8d93]/70 bg-transparent';
          } else if (isActive) {
            outerRing = 'ring-1 ring-[#0b0b0c]/40 dark:ring-white/45 bg-[#0b0b0c]/5 dark:bg-white/10';
            innerDot = 'bg-[#0b0b0c] dark:bg-white';
          } else {
            // Healthy: quiet ink dot with a thin ring, no color
            outerRing = 'ring-1 ring-[#0b0b0c]/20 dark:ring-white/25';
            innerDot = 'bg-[#0b0b0c] dark:bg-[#F4F4F5]';
          }
        }

        const pulseStyle = pulseAll
          ? { animationDelay: `${idx * 350}ms` }
          : undefined;

        return (
          <div
            key={item.key}
            className="flex flex-col items-center gap-1.5"
            title={`${item.label}: ${item.state}`}
          >
            <span
              style={pulseStyle}
              className={`rounded-full inline-flex items-center justify-center transition-colors duration-200 ${ringPad} ${outerRing} ${
                pulseAll ? 'animate-led-slow' : ''
              }`}
            >
              <span className={`rounded-full block ${dotDims} ${innerDot}`} />
            </span>
            {showLabels && (
              <span
                className={`text-[11px] font-medium whitespace-nowrap ${
                  isFault
                    ? 'text-[#C8102E] font-semibold'
                    : inverted
                    ? 'text-white/75'
                    : 'text-[#8a8d93]'
                }`}
              >
                {item.label}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};
