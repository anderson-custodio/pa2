import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'pa2:theme';
const THEME_COLOR: Record<ResolvedTheme, string> = { dark: '#0f172a', light: '#f8fafc' };
const listeners = new Set<() => void>();
const media = window.matchMedia('(prefers-color-scheme: dark)');

export function getPreference(): ThemePreference {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

const resolve = (pref: ThemePreference): ResolvedTheme =>
  pref === 'system' ? (media.matches ? 'dark' : 'light') : pref;

function apply() {
  const theme = resolve(getPreference());
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  listeners.forEach(notify => notify());
}

export function setPreference(pref: ThemePreference) {
  if (pref === 'system') localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, pref);
  apply();
}

export function initTheme() {
  media.addEventListener('change', apply);
  apply();
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export const usePreference = () => useSyncExternalStore(subscribe, getPreference);
export const useResolvedTheme = () => useSyncExternalStore(subscribe, () => resolve(getPreference()));
