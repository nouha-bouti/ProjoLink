/**
 * Keeps the address bar and the screen in sync, so every page has its own URL:
 *
 *   /                      Overview            /manage/rooms           Manage → Rooms & gateways
 *   /rooms                 Rooms               /manage/compatibility   Manage → Compatibility check
 *   /rooms/B04             Room B04            /manage/accounts        Manage → Accounts
 *   /alerts  /history  /statistics             /manage/settings        Manage → Settings
 *   /commands              Remote commands     /manage/audit           Manage → Audit log
 *   /technical-log  /help
 *
 * Reload keeps the page, Back / Forward work, and a URL can be shared. The screen state stays
 * in App (no router library): this hook only translates state ⇄ URL with the History API.
 */
import { useEffect, useRef } from 'react';
import { MainTab, ManageSubTab } from '../types';

export interface NavState {
  activeTab: MainTab;
  manageSubTab: ManageSubTab;
  selectedRoomId: string | null;
  commandsSubView: boolean;
  show404: boolean;
}

interface NavSetters {
  setActiveTab: (tab: MainTab) => void;
  setManageSubTab: (tab: ManageSubTab) => void;
  setSelectedRoomId: (id: string | null) => void;
  setCommandsSubView: (on: boolean) => void;
  setShow404: (on: boolean) => void;
}

const TAB_PATHS: Record<MainTab, string> = {
  overview: '/',
  rooms: '/rooms',
  alerts: '/alerts',
  history: '/history',
  statistics: '/statistics',
  manage: '/manage',
  debug: '/technical-log',
  help: '/help',
};

const MANAGE_PATHS: Record<ManageSubTab, string> = {
  rooms: 'rooms',
  compatibility: 'compatibility',
  users: 'accounts',
  settings: 'settings',
  audit: 'audit',
};

// Links that arrive by e-mail or QR code: not console pages, so this hook leaves them alone.
const EXTERNAL_PREFIXES = ['/invite/', '/reset-password/', '/t/'];

export function pathFor(s: NavState): string | null {
  if (s.show404) return null; // keep the wrong address visible on the 404 page
  if (s.commandsSubView) return '/commands';
  if (s.selectedRoomId) return `/rooms/${encodeURIComponent(s.selectedRoomId)}`;
  if (s.activeTab === 'manage') return `/manage/${MANAGE_PATHS[s.manageSubTab]}`;
  return TAB_PATHS[s.activeTab];
}

export function parsePath(path: string): Partial<NavState> | 'external' | null {
  const clean = path.replace(/\/+$/, '') || '/';
  if (EXTERNAL_PREFIXES.some((p) => clean.startsWith(p))) return 'external';
  const base: NavState = {
    activeTab: 'overview',
    manageSubTab: 'rooms',
    selectedRoomId: null,
    commandsSubView: false,
    show404: false,
  };
  if (clean === '/commands') return { ...base, commandsSubView: true };
  const room = clean.match(/^\/rooms\/([^/]+)$/);
  if (room) return { ...base, activeTab: 'rooms', selectedRoomId: decodeURIComponent(room[1]).toUpperCase() };
  const manage = clean.match(/^\/manage(?:\/([^/]+))?$/);
  if (manage) {
    const sub = (Object.keys(MANAGE_PATHS) as ManageSubTab[]).find((k) => MANAGE_PATHS[k] === (manage[1] ?? 'rooms'));
    return sub ? { ...base, activeTab: 'manage', manageSubTab: sub } : null;
  }
  const tab = (Object.keys(TAB_PATHS) as MainTab[]).find((k) => TAB_PATHS[k] === clean);
  return tab ? { ...base, activeTab: tab } : null; // null = unknown page → 404
}

export function useUrlNavigation(isAuthenticated: boolean, state: NavState, set: NavSetters) {
  const skipNextSync = useRef(false);

  const applyPath = (afterSignIn: boolean) => {
    const parsed = parsePath(window.location.pathname);
    if (parsed === 'external') return;
    // Right after sign-in the sync effect below still sees the old screen in the same commit:
    // don't let it overwrite the address we are opening.
    if (afterSignIn) skipNextSync.current = true;
    if (parsed === null) {
      set.setShow404(true);
      return;
    }
    set.setActiveTab(parsed.activeTab!);
    set.setManageSubTab(parsed.manageSubTab!);
    set.setSelectedRoomId(parsed.selectedRoomId ?? null);
    set.setCommandsSubView(!!parsed.commandsSubView);
    set.setShow404(false);
  };

  // After sign-in (or a reload with a valid session): open the page in the address bar.
  useEffect(() => {
    if (isAuthenticated) applyPath(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Back / Forward buttons.
  useEffect(() => {
    const onPop = () => applyPath(false);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Screen changed → new history entry, so Back returns to the previous page.
  const target = pathFor(state);
  useEffect(() => {
    if (!isAuthenticated) return; // signed out: keep the address, it is reopened after sign-in
    if (skipNextSync.current) {
      skipNextSync.current = false;
      return;
    }
    if (target && target !== window.location.pathname) {
      if (parsePath(window.location.pathname) === 'external') {
        window.history.replaceState(null, '', target);
      } else {
        window.history.pushState(null, '', target);
      }
    }
  }, [isAuthenticated, target]);
}
