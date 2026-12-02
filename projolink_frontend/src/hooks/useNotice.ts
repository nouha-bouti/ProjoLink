// The small red message at the bottom of the screen, and the text to show for an API error.
import { useState } from 'react';
import { ApiError } from '../api/client';

export const errorText = (e: unknown) =>
  e instanceof ApiError
    ? e.status >= 500
      ? 'The ProjoLink server had a problem. Check the backend terminal.'
      : e.message
    : 'Cannot reach the ProjoLink server. Is the backend running?';

export function useNotice() {
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const showNotice = (msg: string) => {
    setCommandNotice(msg);
    window.setTimeout(() => setCommandNotice(null), 4500);
  };
  return { commandNotice, showNotice };
}

export type ShowNotice = (msg: string) => void;
