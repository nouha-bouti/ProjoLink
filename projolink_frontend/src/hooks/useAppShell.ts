// Page-level behaviour that is not about data: dark mode, scrolling, idle timeout, Ctrl+K.
import { useEffect } from 'react';

interface ShellOptions {
  isDark: boolean;
  isAuthenticated: boolean;
  paletteAllowed: boolean;
  undoBanner: unknown;
  clearUndoBanner: () => void;
  onIdle: () => void;
  togglePalette: () => void;
}

export function useAppShell({
  isDark,
  isAuthenticated,
  paletteAllowed,
  undoBanner,
  clearUndoBanner,
  onIdle,
  togglePalette,
}: ShellOptions) {
  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Make the document itself non-scrollable once authenticated (the app shell manages scrolling)
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    if (isAuthenticated) {
      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
      html.style.height = '100%';
      body.style.height = '100%';
      body.style.margin = '0';
    } else {
      html.style.overflow = '';
      body.style.overflow = '';
      html.style.height = '';
      body.style.height = '';
    }
    return () => {
      html.style.overflow = '';
      body.style.overflow = '';
      html.style.height = '';
      body.style.height = '';
    };
  }, [isAuthenticated]);

  // 30-minute session inactivity timer
  useEffect(() => {
    if (!isAuthenticated) return;
    let idleTimer: number;
    const resetTimer = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(onIdle, 30 * 60 * 1000);
    };
    resetTimer();
    window.addEventListener('mousemove', resetTimer);
    window.addEventListener('keydown', resetTimer);
    window.addEventListener('click', resetTimer);
    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('click', resetTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Auto-dismiss 10-second Undo banner
  useEffect(() => {
    if (!undoBanner) return;
    const t = window.setTimeout(clearUndoBanner, 10000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undoBanner]);

  // Global Ctrl+K / Cmd+K listener
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (paletteAllowed) togglePalette();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteAllowed]);
}
