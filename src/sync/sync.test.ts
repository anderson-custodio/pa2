import { describe, expect, it } from 'vitest';
import { MonthRecord, Recorrencia } from '../types/finance';
import { WrongPassphraseError, contentHash, decryptJson, deriveKey, encryptJson } from './crypto';
import { LocalStore, RemoteRepo, SyncedEntry, syncOnce } from './engine';
import { mergeRecorrencias, resolveMonth } from './merge';

const month = (id: string, updatedAt: string, over: Partial<MonthRecord> = {}): MonthRecord => ({
  id,
  label: id,
  updatedAt,
  rates: { usdBrl: 5, btcBrl: 1, precos: {} },
  saidas: [],
  entradas: [],
  investimentos: [],
  emprestados: [],
  dividas: [],
  bensDireitos: [],
  ...over
});
const rec = (id: string, updatedAt: string, descricao = id): Recorrencia => ({
  id, kind: 'saida', tipo: 'Geral', descricao, valorFixo: 1, ativo: true, updatedAt
});

class FakeRemote implements RemoteRepo {
  rows = new Map<string, { version: number; payload: string }>();
  beforeUpdate?: () => Promise<void>;
  listVersions = async () => [...this.rows].map(([id, r]) => ({ id, version: r.version }));
  fetchRows = async (ids: string[]) => ids.filter(i => this.rows.has(i)).map(id => ({ id, ...this.rows.get(id)! }));
  insert = async (id: string, payload: string) => {
    if (this.rows.has(id)) return false;
    this.rows.set(id, { version: 1, payload });
    return true;
  };
  update = async (id: string, expected: number, payload: string) => {
    await this.beforeUpdate?.();
    const row = this.rows.get(id);
    if (!row || row.version !== expected) return false;
    this.rows.set(id, { version: expected + 1, payload });
    return true;
  };
}

class FakeLocal implements LocalStore {
  months = new Map<string, MonthRecord>();
  recs: Recorrencia[] = [];
  synced: Record<string, SyncedEntry> = {};
  getMonths = async () => [...this.months.values()].sort((a, b) => a.id.localeCompare(b.id));
  putMonth = async (m: MonthRecord) => void this.months.set(m.id, m);
  getRecorrencias = async () => this.recs;
  replaceRecorrencias = async (l: Recorrencia[]) => void (this.recs = l);
  getSynced = async () => ({ ...this.synced });
  setSynced = async (id: string, e: SyncedEntry) => void (this.synced[id] = e);
}

const key = await deriveKey('frase secreta', 'account-1');

describe('crypto', () => {
  it('round-trips JSON and never leaks the plaintext', async () => {
    const payload = await encryptJson(key, { valor: 967690.47, nome: 'Casa' });
    expect(payload).not.toContain('Casa');
    expect(await decryptJson(key, payload)).toEqual({ valor: 967690.47, nome: 'Casa' });
  });
  it('uses a fresh IV every time', async () => {
    expect(await encryptJson(key, 1)).not.toBe(await encryptJson(key, 1));
  });
  it('fails with a clear error on the wrong passphrase', async () => {
    const other = await deriveKey('outra frase', 'account-1');
    await expect(decryptJson(other, await encryptJson(key, { a: 1 }))).rejects.toBeInstanceOf(WrongPassphraseError);
  });
  it('hashes objects independently of key order', async () => {
    expect(await contentHash({ a: 1, b: { c: 2, d: 3 } })).toBe(await contentHash({ b: { d: 3, c: 2 }, a: 1 }));
  });
});

describe('merge rules', () => {
  const t1 = '2026-01-01T00:00:00Z';
  const t2 = '2026-01-02T00:00:00Z';
  it('takes the newer side and flags a conflict only when local edits were never uploaded', () => {
    expect(resolveMonth(undefined, month('m', t1), false)).toEqual({ winner: 'remote', conflict: false });
    expect(resolveMonth(month('m', t1), month('m', t2), false)).toEqual({ winner: 'remote', conflict: false });
    expect(resolveMonth(month('m', t1), month('m', t2), true)).toEqual({ winner: 'remote', conflict: true });
    expect(resolveMonth(month('m', t2), month('m', t1), true)).toEqual({ winner: 'local', conflict: false });
  });
  it('never lets a newer empty local month beat a cloud month that has data', () => {
    const real = month('m', t1, { saidas: [{ id: 's', kind: 'saida', tipo: 'Geral', descricao: 'Luz', valor: 1, pago: false }] });
    expect(resolveMonth(month('m', t2), real, true)).toEqual({ winner: 'remote', conflict: false });
    expect(resolveMonth(month('m', t2), month('m', t1), true).winner).toBe('local');
  });
  it('a deletion tombstone beats the older live copy held by another device', () => {
    const live = rec('a', t1);
    const tombstone: Recorrencia = { ...rec('a', t2), ativo: false, excluidaEm: t2 };
    expect(mergeRecorrencias([live], [tombstone])).toEqual([tombstone]);
    expect(mergeRecorrencias([tombstone], [live])).toEqual([tombstone]);
  });
  it('merges recurrences per item', () => {
    const merged = mergeRecorrencias([rec('a', t2, 'local'), rec('b', t1)], [rec('a', t1, 'remote'), rec('c', t1)]);
    expect(merged.map(r => [r.id, r.descricao])).toEqual([['a', 'local'], ['b', 'b'], ['c', 'c']]);
  });
});

describe('syncOnce', () => {
  it('uploads everything on the first run and is a no-op afterwards', async () => {
    const remote = new FakeRemote();
    const local = new FakeLocal();
    await local.putMonth(month('2026-01', '2026-01-01T00:00:00Z'));
    local.recs = [rec('r1', '2026-01-01T00:00:00Z')];
    expect(await syncOnce(remote, local, key)).toMatchObject({ pulled: 0, pushed: 2, conflicts: [] });
    expect([...remote.rows.keys()].sort()).toEqual(['2026-01', 'recorrencias']);
    expect([...remote.rows.values()].every(r => !r.payload.includes('2026'))).toBe(true);
    expect(await syncOnce(remote, local, key)).toMatchObject({ pulled: 0, pushed: 0 });
  });

  it('a second device downloads the first device data', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    await a.putMonth(month('2026-01', '2026-01-01T00:00:00Z', { dividas: [{ id: 'd', categoria: 'Empréstimo', descricao: 'X', valor: 10 }] }));
    a.recs = [rec('r1', '2026-01-01T00:00:00Z')];
    await syncOnce(remote, a, key);

    const b = new FakeLocal();
    expect(await syncOnce(remote, b, key)).toMatchObject({ pulled: 2, pushed: 0, conflicts: [] });
    expect((await b.getMonths())[0].dividas[0].valor).toBe(10);
    expect(b.recs).toHaveLength(1);
  });

  it('propagates an edit and bumps the remote version', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    const b = new FakeLocal();
    await a.putMonth(month('2026-01', '2026-01-01T00:00:00Z'));
    await syncOnce(remote, a, key);
    await syncOnce(remote, b, key);

    await a.putMonth(month('2026-01', '2026-01-03T00:00:00Z', { saidas: [{ id: 's', kind: 'saida', tipo: 'Geral', descricao: 'Luz', valor: 50, pago: true }] }));
    await syncOnce(remote, a, key);
    expect(remote.rows.get('2026-01')!.version).toBe(2);
    await syncOnce(remote, b, key);
    expect((await b.getMonths())[0].saidas[0].valor).toBe(50);
  });

  it('reports a conflict when the same month was edited on both devices', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    const b = new FakeLocal();
    await a.putMonth(month('2026-01', '2026-01-01T00:00:00Z'));
    await syncOnce(remote, a, key);
    await syncOnce(remote, b, key);

    await a.putMonth(month('2026-01', '2026-01-05T00:00:00Z', { label: 'editado em A' }));
    await syncOnce(remote, a, key);
    await b.putMonth(month('2026-01', '2026-01-04T00:00:00Z', { label: 'editado em B' }));
    const result = await syncOnce(remote, b, key);
    expect(result.conflicts).toEqual(['editado em A']);
    expect((await b.getMonths())[0].label).toBe('editado em A');
  });

  it('merges and retries when another device wins the compare-and-set race', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    const b = new FakeLocal();
    await a.putMonth(month('2026-01', '2026-01-01T00:00:00Z'));
    await syncOnce(remote, a, key);
    await syncOnce(remote, b, key);

    await b.putMonth(month('2026-01', '2026-01-04T00:00:00Z', { label: 'B' }));
    remote.beforeUpdate = async () => {
      remote.beforeUpdate = undefined;
      await a.putMonth(month('2026-01', '2026-01-03T00:00:00Z', { label: 'A' }));
      await syncOnce(remote, a, key);
    };
    const result = await syncOnce(remote, b, key);
    expect(result.pushed).toBe(1);
    expect((await a.getMonths())[0].label).toBe('A');
    await syncOnce(remote, a, key);
    expect((await a.getMonths())[0].label).toBe('B');
    expect(remote.rows.get('2026-01')!.version).toBe(3);
  });

  it('a fresh device that started from scratch does not wipe the cloud month', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    await a.putMonth(month('2026-11', '2026-01-01T00:00:00Z', { dividas: [{ id: 'd', categoria: 'Empréstimo', descricao: 'X', valor: 10 }] }));
    await syncOnce(remote, a, key);

    const phone = new FakeLocal();
    await phone.putMonth(month('2026-11', '2026-02-01T00:00:00Z'));
    const result = await syncOnce(remote, phone, key);
    expect(result.pushed).toBe(0);
    expect((await phone.getMonths())[0].dividas).toHaveLength(1);
    expect(remote.rows.get('2026-11')!.version).toBe(1);
  });

  it('propagates a recurrence deletion instead of letting the other device resurrect it', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    const b = new FakeLocal();
    a.recs = [rec('x', '2026-01-01T00:00:00Z'), rec('y', '2026-01-01T00:00:00Z')];
    await syncOnce(remote, a, key);
    await syncOnce(remote, b, key);

    const gone = { ...a.recs[0], ativo: false, excluidaEm: '2026-01-02T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' };
    a.recs = [gone, a.recs[1]];
    await syncOnce(remote, a, key);
    await syncOnce(remote, b, key);
    await syncOnce(remote, a, key);

    for (const device of [a, b]) {
      expect(device.recs.find(r => r.id === 'x')?.excluidaEm).toBe('2026-01-02T00:00:00Z');
      expect(device.recs.filter(r => !r.excluidaEm).map(r => r.id)).toEqual(['y']);
    }
  });

  it('keeps local-only recurrences while adopting remote ones', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    const b = new FakeLocal();
    a.recs = [rec('a', '2026-01-01T00:00:00Z')];
    b.recs = [rec('b', '2026-01-01T00:00:00Z')];
    await syncOnce(remote, a, key);
    await syncOnce(remote, b, key);
    await syncOnce(remote, a, key);
    expect(a.recs.map(r => r.id)).toEqual(['a', 'b']);
    expect(b.recs.map(r => r.id)).toEqual(['a', 'b']);
  });

  it('stops with a clear error when the passphrase does not match the cloud data', async () => {
    const remote = new FakeRemote();
    const a = new FakeLocal();
    await a.putMonth(month('2026-01', '2026-01-01T00:00:00Z'));
    await syncOnce(remote, a, key);
    const wrong = await deriveKey('errada', 'account-1');
    await expect(syncOnce(remote, new FakeLocal(), wrong)).rejects.toBeInstanceOf(WrongPassphraseError);
  });
});
