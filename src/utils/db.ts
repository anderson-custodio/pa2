import Dexie, { Table } from 'dexie';
import { BackupPayload, MonthRecord, Recorrencia } from '../types/finance';

/** `key` row holds the non-extractable AES key; `entry:<id>` rows hold the last synced version and content hash. */
export interface SyncMetaRow {
  id: string;
  key?: CryptoKey;
  version?: number;
  hash?: string;
}

export const SCHEMA_VERSION = 2;
const LAST_SYNC_KEY = 'contas:lastSyncAt';
const LAST_EXPORT_KEY = 'contas:lastExportAt';

export const getLastExportAt = (): number | null => Number(localStorage.getItem(LAST_EXPORT_KEY)) || null;

/** Call only after the file was actually saved or shared, so cancelling does not hide the backup reminder. */
export const markExported = () => localStorage.setItem(LAST_EXPORT_KEY, String(Date.now()));

export class ContasDatabase extends Dexie {
  months!: Table<MonthRecord, string>;
  recorrencias!: Table<Recorrencia, string>;
  syncMeta!: Table<SyncMetaRow, string>;

  constructor() {
    super('ContasPatrimonioDB');
    this.version(1).stores({ months: 'id, label, updatedAt' });
    // Versions up to 8 only held test data, so they restart empty. Real usage starts at v8:
    // future versions MUST migrate data in place and never clear tables.
    this.version(8)
      .stores({ months: 'id', recorrencias: 'id' })
      .upgrade(async tx => {
        await tx.table('months').clear();
        await tx.table('recorrencias').clear();
      });
    // v9 only adds a table; existing data is untouched.
    this.version(9).stores({ months: 'id', recorrencias: 'id', syncMeta: 'id' });
  }
}

export const db = new ContasDatabase();


export async function exportDatabaseToJson(deviceTag = 'Dispositivo'): Promise<string> {
  const payload: BackupPayload = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    deviceTag,
    months: await db.months.orderBy('id').toArray(),
    recorrencias: await db.recorrencias.toArray()
  };
  return JSON.stringify(payload, null, 2);
}

export interface ImportResult {
  imported: number;
  updated: number;
  /** Months edited on both devices since the last import here; the incoming version won and local edits were lost. */
  conflicts: string[];
}

const newer = (a: { updatedAt: string }, b: { updatedAt: string }) => Date.parse(a.updatedAt) > Date.parse(b.updatedAt);

/** Last-write-wins per month and per recurrence, based on `updatedAt`. */
export async function importDatabaseFromJson(jsonText: string, mode: 'merge' | 'replace' = 'merge'): Promise<ImportResult> {
  const parsed = JSON.parse(jsonText) as BackupPayload;
  if (!parsed || !Array.isArray(parsed.months)) {
    throw new Error('Arquivo JSON inválido: estrutura de meses não encontrada.');
  }
  if ((parsed.schemaVersion ?? 1) < SCHEMA_VERSION) {
    throw new Error(`Arquivo no schema v${parsed.schemaVersion ?? 1}; o app usa v${SCHEMA_VERSION}. Exporte novamente a partir do app atualizado.`);
  }
  const recorrencias = parsed.recorrencias ?? [];

  if (mode === 'replace') {
    await db.transaction('rw', db.months, db.recorrencias, async () => {
      await db.months.clear();
      await db.recorrencias.clear();
      await db.months.bulkPut(parsed.months);
      await db.recorrencias.bulkPut(recorrencias);
    });
    return { imported: parsed.months.length, updated: 0, conflicts: [] };
  }

  const lastSync = Number(localStorage.getItem(LAST_SYNC_KEY) ?? 0);
  const changedSinceSync = (m: { updatedAt: string }) => Date.parse(m.updatedAt) > lastSync;
  const result: ImportResult = { imported: 0, updated: 0, conflicts: [] };
  await db.transaction('rw', db.months, db.recorrencias, async () => {
    for (const incoming of parsed.months) {
      const existing = await db.months.get(incoming.id);
      if (!existing) {
        await db.months.put(incoming);
        result.imported++;
      } else if (newer(incoming, existing)) {
        if (lastSync && changedSinceSync(existing) && changedSinceSync(incoming)) result.conflicts.push(existing.label);
        await db.months.put(incoming);
        result.updated++;
      }
    }
    for (const incoming of recorrencias) {
      const existing = await db.recorrencias.get(incoming.id);
      if (!existing || newer(incoming, existing)) await db.recorrencias.put(incoming);
    }
  });
  localStorage.setItem(LAST_SYNC_KEY, String(Date.now()));
  return result;
}
