import React, { useMemo, useState } from 'react';
import { Search, ChevronDown, Info } from 'lucide-react';
import { LedStrip } from './LedStrip';

export const HelpView: React.FC = () => {
  const [faqQuery, setFaqQuery] = useState('');
  const [openAccordion, setOpenAccordion] = useState<string>('projector-red');

  const stateMeanings = [
    {
      id: 'all-quiet',
      title: 'All four dots quiet (Session hollow or solid)',
      body: 'The Raspberry Pi gateway is checking in every 15 seconds, campus Internet DNS works, and the projector answered its last PJLink/ping check. Solid 4th dot means a teacher is actively casting.',
    },
    {
      id: 'projector-red',
      title: 'Dot 3 (Projector) is red and blinking',
      body: 'The gateway and campus network are fine, but the projector did not answer on Ethernet (PJLink port 4352) or Wi-Fi. Often the ceiling breaker or projector power strip was switched off.',
    },
    {
      id: 'internet-red',
      title: 'Dot 2 (Internet) is red and blinking',
      body: 'Teachers in the room can still connect to the gateway Wi-Fi and project local slides, but campus DNS or external Internet failed. Check the floor switch VLAN uplink.',
    },
    {
      id: 'gateway-red',
      title: 'Dot 1 (Gateway) is red',
      body: 'No MQTT heartbeat arrived within the configured threshold (default 90 s). Either the gateway lost power/PoE or the room wall jack is disconnected.',
    },
  ];

  const faqs = [
    {
      q: 'Why is the Restart gateway button disabled in some rooms?',
      a: 'Whenever Dot 4 (Session) detects an active teacher presentation, ProjoLink locks restarts so a technician never cuts off a live lecture by accident. Admins can still override with a logged reason.',
    },
    {
      q: 'Does a green/quiet Projector dot guarantee slides are visible on the screen?',
      a: 'No. ProjoLink verifies power, network reachability, and PJLink telemetry. It cannot see whether the projector lens shutter is closed or an HDMI source cable is unplugged from a laptop.',
    },
    {
      q: 'How does the Teacher Welcome Page work without login?',
      a: 'The gateway serves a tiny local status page over the classroom Wi-Fi QR code. Teachers tap one button to report a fault directly into the technician alert queue.',
    },
    {
      q: 'Why does the console use red only for faults?',
      a: 'Following calm supervision principles, healthy rooms stay visually quiet in ink and paper tones so your eye immediately lands on the one or two rooms needing action.',
    },
  ];

  const filteredFaqs = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter(
      (f) => f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q)
    );
  }, [faqQuery]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
          Help & hardware legend
        </h1>
        <p className="text-xs sm:text-sm text-[#8a8d93] mt-0.5">
          Understanding the physical four-LED strip and plain-language states
        </p>
      </div>

      {/* Honest Reminder Banner */}
      <div className="rounded-[20px] bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] px-5 py-4 flex items-center gap-3">
        <Info className="w-4 h-4 shrink-0" strokeWidth={1.5} />
        <p className="text-xs sm:text-sm font-medium">
          The dashboard shows equipment status, not proof that the image is on the wall.
        </p>
      </div>

      {/* Physical Box Visual Legend */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Physical Box SVG Drawing */}
        <div className="lg:col-span-5 rounded-[24px] bg-[#0b0b0c] text-white p-7 flex flex-col justify-between border border-[#232326]">
          <div className="flex items-center justify-between">
            <span className="font-display text-lg font-semibold">ProjoLink Gateway Unit</span>
            <span className="font-mono text-[11px] text-[#8a8d93]">REV 2.4</span>
          </div>

          <div className="my-8 flex items-center justify-center">
            <div className="w-full max-w-[300px] rounded-[22px] bg-[#151517] border border-[#232326] p-6 space-y-5 shadow-2xl">
              <div className="flex items-center justify-between text-[10px] font-mono text-[#8a8d93]">
                <span>PROJOLINK-GW</span>
                <span>ETH / WLAN</span>
              </div>
              <div className="py-4 flex justify-center rounded-2xl bg-[#0b0b0c] border border-[#232326]">
                <LedStrip
                  leds={{ gateway: 'ok', internet: 'ok', projector: 'fault', session: 'active' }}
                  size="lg"
                  showLabels
                  inverted
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-[#8a8d93]">
                <span>5V USB-C</span>
                <span>PJLINK · MQTT 8883</span>
              </div>
            </div>
          </div>

          <p className="text-xs text-[#8a8d93]">
            The four status indicators on the wall box match the exact left-to-right order in every ProjoLink card.
          </p>
        </div>

        {/* Right: LED Legend & Accordion */}
        <div className="lg:col-span-7 rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 sm:p-7 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
              What does this state mean?
            </h2>
            <p className="text-xs text-[#8a8d93] mt-0.5">
              Tap any pattern to see the cause and recommended check
            </p>
          </div>

          <div className="divide-y divide-[#0b0b0c]/8 dark:divide-[#232326]">
            {stateMeanings.map((item) => {
              const isOpen = openAccordion === item.id;
              return (
                <div key={item.id} className="py-3.5">
                  <button
                    type="button"
                    onClick={() => setOpenAccordion(isOpen ? '' : item.id)}
                    className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <span className="text-sm font-semibold text-[#0b0b0c] dark:text-white">
                      {item.title}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#8a8d93] transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      strokeWidth={1.5}
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-2.5 text-xs sm:text-sm text-[#8a8d93] leading-relaxed">
                      {item.body}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Short FAQ with Search */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
            Frequently asked questions
          </h2>
          <div className="relative w-full sm:w-72">
            <Search
              className="w-3.5 h-3.5 text-[#8a8d93] absolute left-3.5 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={faqQuery}
              onChange={(e) => setFaqQuery(e.target.value)}
              placeholder="Search help..."
              className="w-full h-9 pl-9 pr-4 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredFaqs.map((f) => (
            <div
              key={f.q}
              className="p-4 rounded-[18px] bg-[#EFEFF0]/60 dark:bg-[#0b0b0c] space-y-1.5"
            >
              <h3 className="text-xs sm:text-sm font-semibold text-[#0b0b0c] dark:text-white">
                {f.q}
              </h3>
              <p className="text-xs text-[#8a8d93] leading-relaxed">{f.a}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
