import { MonthRecord, Recorrencia } from '../types/finance';
import { contentHash, decryptJson, encryptJson } from './crypto';
import { mergeRecorrencias, resolveMonth } from './merge';

export const RECORRENCIAS_ID = 'recorrencias';
const MAX_PUSH_ATTEMPTS = 3;

export interface RemoteRow {
  id: string;
  version: number;
  payload: string;
}

export interface RemoteRepo {
  listVersions(): Promise<{ id: string; version: number }[]>;
  fetchRows(ids: string[]): Promise<RemoteRow[]>;
  /** Returns false when a row with this id already exists (another device created it first). */
  insert(id: string, payload: string): Promise<boolean>;
  /** Compare-and-set: writes version `expectedVersion + 1` only if the row is still at `expectedVersion`. */
  update(id: string, expectedVersion: number, payload: string): Promise<boolean>;
}

export interface SyncedEntry {
  version: number;
  hash: string;
}

export interface LocalStore {
  getMonths(): Promise<MonthRecord[]>;
  putMonth(month: MonthRecord): Promise<void>;
  getRecorrencias(): Promise<Recorrencia[]>;
  replaceRecorrencias(list: Recorrencia[]): Promise<void>;
  getSynced(): Promise<Record<string, SyncedEntry>>;
  setSynced(id: string, entry: SyncedEntry): Promise<void>;
}

export interface SyncResult {
  pulled: number;
  pushed: number;
  /** Labels of months where local, never-uploaded edits lost to a newer remote version. */
  conflicts: string[];
}

const sortRecs = (list: Recorrencia[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));

export async function syncOnce(remote: RemoteRepo, local: LocalStore, key: CryptoKey): Promise<SyncResult> {
  const result: SyncResult = { pulled: 0, pushed: 0, conflicts: [] };
  const synced = await local.getSynced();

  const apply = async (row: RemoteRow) => {
    if (row.id === RECORRENCIAS_ID) {
      const remoteRecs = sortRecs(await decryptJson<Recorrencia[]>(key, row.payload));
      await local.replaceRecorrencias(mergeRecorrencias(await local.getRecorrencias(), remoteRecs));
      synced[row.id] = { version: row.version, hash: await contentHash(remoteRecs) };
    } else {
      const remoteMonth = await decryptJson<MonthRecord>(key, row.payload);
      const mine = (await local.getMonths()).find(m => m.id === row.id);
      const dirty = !!mine && (await contentHash(mine)) !== synced[row.id]?.hash;
      const { winner, conflict } = resolveMonth(mine, remoteMonth, dirty);
      if (winner === 'remote') await local.putMonth(remoteMonth);
      if (conflict) result.conflicts.push(remoteMonth.label);
      synced[row.id] = { version: row.version, hash: await contentHash(remoteMonth) };
    }
    await local.setSynced(row.id, synced[row.id]);
    result.pulled++;
  };

  const remoteVersions = await remote.listVersions();
  const stale = remoteVersions.filter(r => synced[r.id]?.version !== r.version).map(r => r.id);
  for (const row of await remote.fetchRows(stale)) await apply(row);

  const push = async (id: string, read: () => Promise<unknown>) => {
    for (let attempt = 0; attempt < MAX_PUSH_ATTEMPTS; attempt++) {
      const value = await read();
      const hash = await contentHash(value);
      const known = synced[id];
      if (known?.hash === hash) return;
      const payload = await encryptJson(key, value);
      const ok = known ? await remote.update(id, known.version, payload) : await remote.insert(id, payload);
      if (ok) {
        synced[id] = { version: (known?.version ?? 0) + 1, hash };
        await local.setSynced(id, synced[id]);
        result.pushed++;
        return;
      }
      // Another device wrote first: take its version, merge, and try again on top of it.
      for (const row of await remote.fetchRows([id])) await apply(row);
    }
    throw new Error(`Não foi possível enviar "${id}": a nuvem mudou várias vezes durante a sincronização.`);
  };

  for (const month of await local.getMonths()) {
    await push(month.id, async () => (await local.getMonths()).find(m => m.id === month.id));
  }
  await push(RECORRENCIAS_ID, async () => sortRecs(await local.getRecorrencias()));
  return result;
}
