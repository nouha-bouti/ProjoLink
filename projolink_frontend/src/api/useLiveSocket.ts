// Live updates from the backend over WebSocket (/api/ws), with automatic reconnect.
import { useEffect, useRef } from 'react';

export type LiveEvent =
  | { type: 'room.updated'; data: { id: string } & Record<string, unknown> }
  | { type: 'room.deleted'; data: { id: string } }
  | { type: 'alert.created' | 'alert.updated'; data: Record<string, unknown> }
  | { type: 'command.created' | 'command.updated'; data: Record<string, unknown> }
  | { type: 'broker.status'; data: { online: boolean } }
  | { type: string; data: unknown };

export function useLiveSocket(
  enabled: boolean,
  onEvent: (event: LiveEvent) => void,
  onConnectionChange: (connected: boolean) => void
) {
  // Keep the latest callbacks without reconnecting on every render.
  const handlers = useRef({ onEvent, onConnectionChange });
  handlers.current = { onEvent, onConnectionChange };

  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let retry = 1000;
    let stopped = false;
    let timer: number | undefined;
    let ping: number | undefined;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/api/ws`);
      ws.onopen = () => {
        retry = 1000;
        handlers.current.onConnectionChange(true);
        ping = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('ping'), 25_000);
      };
      ws.onmessage = (msg) => {
        try {
          handlers.current.onEvent(JSON.parse(msg.data));
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        window.clearInterval(ping);
        if (stopped) return;
        handlers.current.onConnectionChange(false);
        timer = window.setTimeout(connect, retry);
        retry = Math.min(retry * 2, 15_000);
      };
    };

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(ping);
      ws?.close();
    };
  }, [enabled]);
}
