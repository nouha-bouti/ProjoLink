import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Copy, Check, Search } from 'lucide-react';
import { MqttMessage } from '../types';
import { ApiMqttMessage } from '../api/adapters';

const pad = (n: number, len = 2) => String(n).padStart(len, '0');
const toLogTime = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
};

export const TechnicalLogView: React.FC = () => {
  const [messages, setMessages] = useState<MqttMessage[]>([]);
  const [paused, setPaused] = useState(false);
  const [topicFilter, setTopicFilter] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // Real MQTT traffic relayed by the backend (/api/ws/mqtt). The last ~100 messages arrive first.
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    let ws: WebSocket | null = null;
    let retry: number | undefined;
    let stopped = false;
    const connect = () => {
      ws = new WebSocket(`${proto}://${window.location.host}/api/ws/mqtt`);
      ws.onmessage = (event) => {
        if (pausedRef.current) return;
        try {
          const frame = JSON.parse(event.data) as { type: string; data: ApiMqttMessage };
          if (frame.type !== 'mqtt.message') return;
          const m = frame.data;
          setMessages((prev) => [
            { id: `${m.id}-${m.topic}`, timestamp: toLogTime(m.timestamp), topic: m.topic, qos: m.qos, retained: m.retained, payload: m.payload },
            ...prev.slice(0, 99),
          ]);
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        if (!stopped) retry = window.setTimeout(connect, 3000);
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      ws?.close();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = topicFilter.trim().toLowerCase().replace('/#', '');
    if (!q) return messages;
    return messages.filter((m) => m.topic.toLowerCase().includes(q));
  }, [messages, topicFilter]);

  const copyLine = (msg: MqttMessage) => {
    const line = `[${msg.timestamp}] ${msg.topic} (QoS ${msg.qos}, retained=${msg.retained}) ${msg.payload}`;
    navigator.clipboard?.writeText(line);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0b0b0c] dark:text-white">
              Technical log
            </h1>
            <span className="px-2.5 py-0.5 rounded-full bg-[#EFEFF0] dark:bg-[#232326] text-[11px] font-semibold text-[#8a8d93]">
              For debugging
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#8a8d93] mt-0.5">
            Raw MQTT stream from classroom gateways · use wildcard filters like projolink/s12/#
          </p>
        </div>
      </div>

      {/* Always-dark terminal-style card even in light mode */}
      <div className="rounded-[24px] bg-[#0b0b0c] text-[#F4F4F5] border border-[#232326] p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#232326]">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-3.5 h-3.5 text-[#8a8d93] absolute left-3.5 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              placeholder="Filter by topic (e.g. projolink/s12/#)"
              className="w-full h-9 pl-9 pr-4 rounded-full bg-[#151517] border border-[#232326] font-mono text-xs text-white placeholder:text-[#8a8d93] focus:outline-none focus:border-white/40"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="px-4 py-2 rounded-full bg-[#151517] border border-[#232326] text-xs font-semibold text-white inline-flex items-center gap-2 hover:bg-white hover:text-[#0b0b0c] transition-colors cursor-pointer"
            >
              {paused ? (
                <>
                  <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Resume stream</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Pause stream</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="space-y-1.5 max-h-[500px] overflow-y-auto font-mono text-xs">
          {filtered.map((m) => (
            <div
              key={m.id}
              className="group px-3 py-2.5 rounded-xl hover:bg-[#151517] flex flex-col lg:flex-row lg:items-center justify-between gap-2 transition-colors"
            >
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <span className="text-[#8a8d93] tabular-nums shrink-0">{m.timestamp}</span>
                <span className="text-white font-semibold shrink-0">{m.topic}</span>
                <span className="text-[10px] text-[#8a8d93] shrink-0">
                  QoS {m.qos} · {m.retained ? 'retained' : 'live'}
                </span>
                <span className="text-[#8a8d93] break-all">{m.payload}</span>
              </div>

              <button
                type="button"
                onClick={() => copyLine(m)}
                aria-label="Copy MQTT message"
                className="self-end lg:self-auto px-2.5 py-1 rounded-full bg-[#151517] border border-[#232326] text-[10px] text-[#8a8d93] hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedId === m.id ? (
                  <>
                    <Check className="w-3 h-3" strokeWidth={1.75} />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" strokeWidth={1.5} />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};