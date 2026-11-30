import { MonthRecord, Recorrencia } from '../types/finance';

const time = (iso: string) => Date.parse(iso) || 0;

export const isEmptyMonth = (m: MonthRecord) =>
  [m.saidas, m.entradas, m.investimentos, m.emprestados, m.dividas, m.bensDireitos].every(list => list.length === 0);

/**
 * Month-level last-write-wins by `updatedAt`. A conflict means local edits that were never uploaded lost.
 * A local month with no items always loses: "Começar do zero" stamps a fresh `updatedAt`, which would otherwise
 * overwrite the real month of the same id that lives in the cloud.
 */
export function resolveMonth(
  local: MonthRecord | undefined,
  remote: MonthRecord,
  localDirty: boolean
): { winner: 'local' | 'remote'; conflict: boolean } {
  if (!local || (isEmptyMonth(local) && !isEmptyMonth(remote))) return { winner: 'remote', conflict: false };
  if (time(remote.updatedAt) > time(local.updatedAt)) return { winner: 'remote', conflict: localDirty };
  return { winner: 'local', conflict: false };
}

/** Recurrences merge per item (newest `updatedAt` wins), so edits on different recurrences never conflict. */
export function mergeRecorrencias(local: Recorrencia[], remote: Recorrencia[]): Recorrencia[] {
  const byId = new Map(local.map(r => [r.id, r]));
  for (const r of remote) {
    const mine = byId.get(r.id);
    if (!mine || time(r.updatedAt) > time(mine.updatedAt)) byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}
