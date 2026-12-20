import { useCallback, useEffect, useState } from 'react';
import type { PageSize } from './export';

export type ThemeChoice = 'auto' | 'light' | 'dark' | 'paper' | 'ink';

export interface Settings {
  theme: ThemeChoice;
  fontSize: number;
  width: number;
  allowRemoteImages: boolean;
  pageSize: PageSize;
  pageNumbers: boolean;
  sidebar: boolean;
}

const DEFAULTS: Settings = { theme: 'auto', fontSize: 16, width: 760, allowRemoteImages: false, pageSize: 'A4', pageNumbers: true, sidebar: true };
const KEY = 'redline.settings.v1';

export function useSettings() {
  const [s, set] = useState<Settings>(() => {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; }
  });
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(s)); }, [s]);
  const update = useCallback((patch: Partial<Settings>) => set(prev => ({ ...prev, ...patch })), []);
  return [s, update] as const;
}

export function useSystemDark() {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const f = () => setDark(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return dark;
}

export const resolveTheme = (t: ThemeChoice, systemDark: boolean) => (t === 'auto' ? (systemDark ? 'dark' : 'light') : t);
export const isDarkTheme = (t: string) => t === 'dark' || t === 'ink';
