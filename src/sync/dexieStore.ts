import { db } from '../utils/db';
import { LocalStore, SyncedEntry } from './engine';

const ENTRY = 'entry:';

export const dexieStore: LocalStore = {
  getMonths: () => db.months.orderBy('id').toArray(),
  putMonth: async month => {
    await db.months.put(month);
  },
  getRecorrencias: () => db.recorrencias.toArray(),
  replaceRecorrencias: list =>
    db.transaction('rw', db.recorrencias, async () => {
      await db.recorrencias.clear();
      await db.recorrencias.bulkPut(list);
    }),
  getSynced: async () => {
    const rows = await db.syncMeta.where('id').startsWith(ENTRY).toArray();
    const out: Record<string, SyncedEntry> = {};
    for (const r of rows) out[r.id.slice(ENTRY.length)] = { version: r.version ?? 0, hash: r.hash ?? '' };
    return out;
  },
  setSynced: async (id, entry) => {
    await db.syncMeta.put({ id: ENTRY + id, ...entry });
  }
};

export const loadStoredKey = async () => (await db.syncMeta.get('key'))?.key;
export const storeKey = (key: CryptoKey) => db.syncMeta.put({ id: 'key', key });
export const clearSyncMeta = () => db.syncMeta.clear();
