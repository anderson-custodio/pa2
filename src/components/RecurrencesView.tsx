import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2, Pencil, ToggleLeft, ToggleRight, X } from 'lucide-react';
import { FlowKind, Recorrencia, Vinculo } from '../types/finance';
import { formatBRL, monthLabel, parcelaForMonth, shiftMonth } from '../utils/calculations';
import { db } from '../utils/db';
import { VinculosEditor, formatVinculos } from './VinculosEditor';

interface Props {
  selectedMonthId: string;
}

interface FormState {
  id?: string;
  kind: FlowKind;
  tipo: string;
  descricao: string;
  valorFixo: string;
  variavel: boolean;
  diaVencimento: string;
  mesInicial: string;
  parcelaTotal: string;
  vinculos: Vinculo[];
  ativo: boolean;
}

const EMPTY_FORM: FormState = {
  kind: 'saida',
  tipo: '',
  descricao: '',
  valorFixo: '',
  variavel: false,
  diaVencimento: '',
  mesInicial: '',
  parcelaTotal: '',
  vinculos: [],
  ativo: true
};

const INPUT_CLASS =
  'w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-emerald-500';

const toForm = (rec: Recorrencia): FormState => ({
  id: rec.id,
  kind: rec.kind,
  tipo: rec.tipo,
  descricao: rec.descricao,
  valorFixo: rec.valorFixo === null ? '' : String(rec.valorFixo),
  variavel: rec.valorFixo === null,
  diaVencimento: rec.diaVencimento ? String(rec.diaVencimento) : '',
  mesInicial: rec.mesInicial ?? '',
  parcelaTotal: rec.parcelaTotal ? String(rec.parcelaTotal) : '',
  vinculos: rec.vinculos ?? [],
  ativo: rec.ativo
});

const fromForm = (form: FormState): Recorrencia | null => {
  const valorFixo = form.variavel ? null : parseFloat(form.valorFixo.replace(',', '.'));
  const parcelaTotal = parseInt(form.parcelaTotal, 10);
  const dia = parseInt(form.diaVencimento, 10);
  if (!form.descricao.trim() || (valorFixo !== null && isNaN(valorFixo))) return null;
  const hasInstallments = !!form.mesInicial && parcelaTotal > 0;
  return {
    id: form.id ?? crypto.randomUUID(),
    kind: form.kind,
    tipo: form.tipo.trim() || 'Geral',
    descricao: form.descricao.trim(),
    valorFixo,
    ...(dia > 0 && { diaVencimento: dia }),
    ...(hasInstallments && { mesInicial: form.mesInicial, parcelaTotal }),
    ...(form.vinculos.length && { vinculos: form.vinculos }),
    ativo: form.ativo,
    updatedAt: new Date().toISOString()
  };
};

export const RecurrencesView: React.FC<Props> = ({ selectedMonthId }) => {
  const recorrencias = useLiveQuery(() => db.recorrencias.toArray(), []) ?? [];
  const latestMonth = useLiveQuery(() => db.months.orderBy('id').last(), []);
  const [form, setForm] = useState<FormState | null>(null);

  const patch = (changes: Partial<FormState>) => setForm(f => (f ? { ...f, ...changes } : f));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const rec = fromForm(form);
    if (!rec) return;
    await db.recorrencias.put(rec);
    setForm(null);
  };

  const toggleAtivo = (rec: Recorrencia) =>
    db.recorrencias.put({ ...rec, ativo: !rec.ativo, updatedAt: new Date().toISOString() });

  const remove = (rec: Recorrencia) => {
    if (confirm(`Excluir a recorrência "${rec.descricao}"?`)) db.recorrencias.delete(rec.id);
  };

  const sorted = [...recorrencias].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.tipo.localeCompare(b.tipo) || a.descricao.localeCompare(b.descricao)
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">Recorrências ({recorrencias.length})</h2>
        <button
          onClick={() => setForm(EMPTY_FORM)}
          className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-2 rounded-lg transition"
        >
          <Plus className="w-4 h-4" /> Nova
        </button>
      </div>

      {form && (
        <form onSubmit={save} className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">{form.id ? 'Editar recorrência' : 'Nova recorrência'}</span>
            <button type="button" onClick={() => setForm(null)} className="text-slate-400 hover:text-slate-200">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-400">
            <label className="space-y-1">
              <span>Tipo de lançamento</span>
              <select
                value={form.kind}
                onChange={e => patch({ kind: e.target.value as FlowKind })}
                className={INPUT_CLASS}
              >
                <option value="saida">Saída</option>
                <option value="entrada">Entrada</option>
              </select>
            </label>
            <label className="space-y-1">
              <span>Categoria</span>
              <input value={form.tipo} onChange={e => patch({ tipo: e.target.value })} className={INPUT_CLASS} />
            </label>
            <label className="space-y-1 col-span-2">
              <span>Descrição</span>
              <input
                value={form.descricao}
                onChange={e => patch({ descricao: e.target.value })}
                className={INPUT_CLASS}
                required
              />
            </label>
            <label className="space-y-1">
              <span>Valor fixo (R$)</span>
              <input
                type="number"
                step="0.01"
                value={form.valorFixo}
                disabled={form.variavel}
                onChange={e => patch({ valorFixo: e.target.value })}
                className={`${INPUT_CLASS} disabled:opacity-40`}
              />
            </label>
            <label className="flex items-center gap-2 pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.variavel}
                onChange={e => patch({ variavel: e.target.checked })}
                className="rounded border-slate-700 bg-slate-950 text-emerald-500 focus:ring-0"
              />
              Valor variável
            </label>
            <label className="space-y-1">
              <span>Dia de vencimento</span>
              <input
                type="number"
                min={1}
                max={31}
                value={form.diaVencimento}
                onChange={e => patch({ diaVencimento: e.target.value })}
                className={INPUT_CLASS}
              />
            </label>
            <label className="space-y-1">
              <span>Mês da parcela 1</span>
              <input
                type="month"
                value={form.mesInicial}
                onChange={e => patch({ mesInicial: e.target.value })}
                className={INPUT_CLASS}
              />
            </label>
            <label className="space-y-1">
              <span>Total de parcelas</span>
              <input
                type="number"
                min={1}
                value={form.parcelaTotal}
                onChange={e => patch({ parcelaTotal: e.target.value })}
                className={INPUT_CLASS}
              />
            </label>
            <div className="col-span-2 space-y-1">
              <span>Vínculos</span>
              <VinculosEditor vinculos={form.vinculos} month={latestMonth} onChange={vinculos => patch({ vinculos })} />
            </div>
            <label className="flex items-center gap-2 col-span-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.ativo}
                onChange={e => patch({ ativo: e.target.checked })}
                className="rounded border-slate-700 bg-slate-950 text-emerald-500 focus:ring-0"
              />
              Ativa
            </label>
          </div>
          <button
            type="submit"
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold py-2 rounded-lg transition"
          >
            Salvar
          </button>
        </form>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800/80">
        {sorted.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Nenhuma recorrência.</p>}
        {sorted.map(rec => {
          const parcela = parcelaForMonth(rec, selectedMonthId);
          const endMonth = rec.mesInicial && rec.parcelaTotal ? shiftMonth(rec.mesInicial, rec.parcelaTotal - 1) : undefined;
          return (
            <div key={rec.id} className={`p-3 flex items-start gap-3 ${rec.ativo ? '' : 'opacity-50'}`}>
              <button onClick={() => toggleAtivo(rec)} className="mt-0.5 shrink-0" title={rec.ativo ? 'Desativar' : 'Ativar'}>
                {rec.ativo ? (
                  <ToggleRight className="w-6 h-6 text-emerald-400" />
                ) : (
                  <ToggleLeft className="w-6 h-6 text-slate-500" />
                )}
              </button>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                      rec.kind === 'saida' ? 'bg-rose-500/10 text-rose-300' : 'bg-emerald-500/10 text-emerald-300'
                    }`}
                  >
                    {rec.kind === 'saida' ? 'saída' : 'entrada'}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">{rec.tipo}</span>
                </div>
                <p className="text-sm font-medium text-slate-100 truncate">{rec.descricao}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                  <span>{rec.valorFixo === null ? 'variável' : formatBRL(rec.valorFixo)}</span>
                  {rec.diaVencimento && <span>dia {rec.diaVencimento}</span>}
                  {parcela !== undefined && rec.parcelaTotal && (
                    <span>
                      parcela {parcela}/{rec.parcelaTotal} em {monthLabel(selectedMonthId)}
                    </span>
                  )}
                  {rec.mesInicial && rec.parcelaTotal && (
                    <span>
                      início {monthLabel(rec.mesInicial)}, {rec.parcelaTotal} parcelas
                    </span>
                  )}
                  {endMonth && <span>termina em {monthLabel(endMonth)}</span>}
                  {rec.vinculos?.length ? <span>{formatVinculos(rec.vinculos)}</span> : null}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setForm(toForm(rec))}
                  className="text-slate-500 hover:text-sky-400 p-1 transition"
                  title="Editar"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  onClick={() => remove(rec)}
                  className="text-slate-500 hover:text-rose-400 p-1 transition"
                  title="Excluir"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
