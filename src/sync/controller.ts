import { Capacitor } from '@capacitor/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { liveQuery } from 'dexie';
import { db } from '../utils/db';
import { WrongPassphraseError, deriveKey } from './crypto';
import { clearSyncMeta, dexieStore, loadStoredKey, storeKey } from './dexieStore';
import { syncOnce } from './engine';
import { supabaseRepo } from './supabaseRepo';

const CONFIG_KEY = 'pa2:sync-config';
const LAST_SYNC_KEY = 'pa2:last-sync-at';
const DEBOUNCE_MS = 2000;

export interface SyncConfig {
  url: string;
  publishableKey: string;
  email: string;
}

export interface SyncState {
  status: 'off' | 'idle' | 'syncing' | 'offline' | 'error';
  message?: string;
  lastSyncAt?: number;
  /** Months whose never-uploaded local edits lost to a newer cloud version in the last run. */
  conflicts: string[];
}

let state: SyncState = { status: 'off', conflicts: [] };
const listeners = new Set<() => void>();
let client: SupabaseClient | null = null;
let cryptoKey: CryptoKey | null = null;
let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let teardown: (() => void) | undefined;

const setState = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch };
  listeners.forEach(l => l());
};

export const getSyncState = () => state;
export const subscribeSync = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function getSyncConfig(): SyncConfig | null {
  try {
    return JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as SyncConfig | null;
  } catch {
    return null;
  }
}

const makeClient = (config: SyncConfig) =>
  createClient(config.url, config.publishableKey, {
    auth: { storageKey: 'pa2-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

const isNetworkError = (err: unknown) =>
  !navigator.onLine || /failed to fetch|network|load failed|timeout/i.test(err instanceof Error ? err.message : String(err));

export async function syncNow(): Promise<void> {
  if (!client || !cryptoKey) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  setState({ status: 'syncing', message: undefined });
  try {
    const device = Capacitor.isNativePlatform() ? 'android' : 'web';
    const result = await syncOnce(supabaseRepo(client, device), dexieStore, cryptoKey);
    const lastSyncAt = Date.now();
    localStorage.setItem(LAST_SYNC_KEY, String(lastSyncAt));
    setState({ status: 'idle', lastSyncAt, conflicts: result.conflicts });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof WrongPassphraseError) setState({ status: 'error', message });
    else if (isNetworkError(err)) setState({ status: 'offline', message: 'Sem conexão. Tentando de novo quando voltar.' });
    else setState({ status: 'error', message });
  } finally {
    running = false;
    if (again) {
      again = false;
      schedule(0);
    }
  }
}

function schedule(delay = DEBOUNCE_MS) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

function watch() {
  teardown?.();
  const sub = liveQuery(() => Promise.all([db.months.toArray(), db.recorrencias.toArray()])).subscribe({
    next: () => schedule(),
    error: () => undefined
  });
  const trigger = () => {
    if (document.visibilityState === 'visible') schedule(0);
  };
  window.addEventListener('online', trigger);
  window.addEventListener('focus', trigger);
  document.addEventListener('visibilitychange', trigger);
  teardown = () => {
    sub.unsubscribe();
    window.removeEventListener('online', trigger);
    window.removeEventListener('focus', trigger);
    document.removeEventListener('visibilitychange', trigger);
  };
}

/** Restores a previous setup (config in localStorage, key in IndexedDB, session in the Supabase client). */
export async function startSync(): Promise<void> {
  const config = getSyncConfig();
  const key = await loadStoredKey();
  if (!config || !key) return;
  client = makeClient(config);
  cryptoKey = key;
  setState({ status: 'idle', lastSyncAt: Number(localStorage.getItem(LAST_SYNC_KEY)) || undefined });
  watch();
  schedule(0);
}

export async function configureSync(config: SyncConfig, password: string, passphrase: string): Promise<void> {
  const next = makeClient(config);
  const { data, error } = await next.auth.signInWithPassword({ email: config.email, password });
  if (error || !data.user) throw new Error(error?.message ?? 'Não foi possível entrar com essa conta.');
  const key = await deriveKey(passphrase, data.user.id);
  await storeKey(key);
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  client = next;
  cryptoKey = key;
  setState({ status: 'idle', conflicts: [], message: undefined });
  watch();
  await syncNow();
}

export async function disableSync(): Promise<void> {
  teardown?.();
  teardown = undefined;
  clearTimeout(timer);
  await client?.auth.signOut().catch(() => undefined);
  client = null;
  cryptoKey = null;
  localStorage.removeItem(CONFIG_KEY);
  localStorage.removeItem(LAST_SYNC_KEY);
  await clearSyncMeta();
  setState({ status: 'off', message: undefined, lastSyncAt: undefined, conflicts: [] });
}
