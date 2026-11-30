import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Plus,
  Trash2,
  ArrowDownCircle,
  ArrowUpCircle,
  Repeat,
  AlertTriangle,
  Link2
} from 'lucide-react';
import { MonthRecord, CashFlowItem, FlowKind, FlowKey, Recorrencia } from '../types/finance';
import {
  formatBRL,
  calculateMonthSummary,
  semaforo,
  upsertFlowItem,
  removeFlowItem,
  shiftMonth,
  vencimentosProximos
} from '../utils/calculations';
import { db } from '../utils/db';
import { VinculosEditor, formatVinculos } from './VinculosEditor';

interface Props {
  month: MonthRecord;
  onUpdate: (update: (m: MonthRecord) => MonthRecord) => void;
}

const SEMAFORO_TEXT = { verde: 'text-emerald-400', amarelo: 'text-amber-400', vermelho: 'text-rose-400' };
const INPUT_CLASS =
  'bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-emerald-500';

const keyOf = (kind: FlowKind): FlowKey => (kind === 'saida' ? 'saidas' : 'entradas');

const plural = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

const vencimentoText = (diasAte: number, data: string) => {
  const dayMonth = `${data.slice(8)}/${data.slice(5, 7)}`;
  if (diasAte < 0) return `atrasada há ${plural(-diasAte)}`;
  if (diasAte === 0) return `vence hoje (${dayMonth})`;
  return `vence em ${plural(diasAte)} (${dayMonth})`;
};

const groupByTipo = (items: CashFlowItem[]) => {
  const groups = new Map<string, CashFlowItem[]>();
  for (const item of items) groups.set(item.tipo, [...(groups.get(item.tipo) ?? []), item]);
  return [...groups.entries()];
};

interface ValueEditorProps {
  item: CashFlowItem;
  onCommit: (valor: number) => void;
}

const ValueEditor: React.FC<ValueEditorProps> = ({ item, onCommit }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const color = item.kind === 'saida' ? 'text-rose-300' : 'text-emerald-300';
  const suggestion = item.valor === 0 ? item.valorSugerido : undefined;

  const commit = () => {
    const parsed = parseFloat(draft.replace(',', '.'));
    if (!isNaN(parsed) && parsed >= 0 && parsed !== item.valor) onCommit(parsed);
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        type="number"
        step="0.01"
        inputMode="decimal"
        autoFocus
        value={draft}
        placeholder={suggestion ? `último: ${formatBRL(suggestion)}` : '0,00'}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setEditing(false);
        }}
        className="w-28 bg-slate-950 border border-emerald-500 rounded-lg px-2 py-1 text-sm text-right tabular-nums focus:outline-none"
      />
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      {suggestion !== undefined && (
        <button
          onClick={() => onCommit(suggestion)}
          className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300"
          title="Usar o último valor"
        >
          usar
        </button>
      )}
      <button
        onClick={() => {
          setDraft(item.valor ? String(item.valor) : '');
          setEditing(true);
        }}
        className={`text-sm font-semibold tabular-nums ${item.valor === 0 && suggestion ? 'text-slate-500' : color}`}
      >
        {suggestion !== undefined ? `último: ${formatBRL(suggestion)}` : formatBRL(item.valor)}
      </button>
    </div>
  );
};

export const MonthlyFlowView: React.FC<Props> = ({ month, onUpdate }) => {
  const [activeKind, setActiveKind] = useState<FlowKind>('saida');
  const [tipo, setTipo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [recurringFor, setRecurringFor] = useState<string | null>(null);
  const [variavel, setVariavel] = useState(false);
  const [vinculosFor, setVinculosFor] = useState<string | null>(null);

  const summary = calculateMonthSummary(month);
  const key = keyOf(activeKind);
  const items = month[key];
  const groups = groupByTipo(items);
  const tiposDoMes = [...new Set(items.map(i => i.tipo))];
  const incompleto = summary.contasSemValor > 0;
  const taxaExibida = incompleto ? summary.taxaComprometimentoPrevista : summary.taxaComprometimento;
  const compromissoColor = SEMAFORO_TEXT[semaforo(taxaExibida)];

  const today = new Date().toISOString().slice(0, 10);
  const vencimentos = vencimentosProximos(month, today);

  const addItem = (item: CashFlowItem) => onUpdate(m => upsertFlowItem(m, keyOf(item.kind), item));

  const patchItem = (item: CashFlowItem, patch: Partial<CashFlowItem> | ((cur: CashFlowItem) => Partial<CashFlowItem>)) =>
    onUpdate(m => {
      const itemKey = keyOf(item.kind);
      const cur = m[itemKey].find(i => i.id === item.id);
      return cur ? upsertFlowItem(m, itemKey, { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) }) : m;
    });

  const removeItem = (item: CashFlowItem) => onUpdate(m => removeFlowItem(m, keyOf(item.kind), item.id));

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = valor ? parseFloat(valor.replace(',', '.')) : 0;
    if (!descricao.trim() || isNaN(numericVal) || numericVal < 0) return;
    addItem({
      id: crypto.randomUUID(),
      kind: activeKind,
      tipo: tipo.trim() || 'Geral',
      descricao: descricao.trim(),
      valor: numericVal,
      pago: false
    });
    setDescricao('');
    setValor('');
  };

  const makeRecurring = async (item: CashFlowItem) => {
    const recorrencia: Recorrencia = {
      id: crypto.randomUUID(),
      kind: item.kind,
      tipo: item.tipo,
      descricao: item.descricao,
      valorFixo: variavel ? null : item.valor,
      ...(item.parcelaAtual && item.parcelaTotal
        ? { mesInicial: shiftMonth(month.id, -(item.parcelaAtual - 1)), parcelaTotal: item.parcelaTotal }
        : {}),
      ...(item.vinculos?.length && { vinculos: item.vinculos }),
      ativo: true,
      updatedAt: new Date().toISOString()
    };
    await db.recorrencias.put(recorrencia);
    patchItem(item, { recorrenciaId: recorrencia.id });
    setRecurringFor(null);
    setVariavel(false);
  };

  return (
    <div className="space-y-4">
      {vencimentos.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-3 py-2 bg-slate-800/50 text-xs font-semibold text-slate-300 uppercase tracking-wide">
            Vencimentos
          </div>
          <div className="divide-y divide-slate-800/80">
            {vencimentos.map(({ item, data, diasAte }) => (
              <button
                key={item.id}
                onClick={() => patchItem(item, { pago: true })}
                title="Marcar como paga"
                className="w-full flex items-center justify-between gap-2 p-3 text-left"
              >
                <span className="text-sm font-medium text-slate-100 truncate">{item.descricao}</span>
                <span className={`text-xs shrink-0 ${diasAte < 0 ? 'text-rose-400' : 'text-amber-400'}`}>
                  {vencimentoText(diasAte, data)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
          <span className="text-xs text-slate-400">Entradas</span>
          <p className="text-lg font-bold text-emerald-400">{formatBRL(summary.totalEntradas)}</p>
          <span className="text-[11px] text-slate-500">pendentes {formatBRL(summary.totalEntradasPendentes)}</span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
          <span className="text-xs text-slate-400">Saídas</span>
          <p className="text-lg font-bold text-rose-400">{formatBRL(summary.totalSaidas)}</p>
          <span className="text-[11px] text-slate-500">pendentes {formatBRL(summary.totalSaidasPendentes)}</span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
          <span className="text-xs text-slate-400">Saldo do mês</span>
          <p className={`text-lg font-bold ${summary.saldoFluxoMes >= 0 ? 'text-sky-400' : 'text-rose-400'}`}>
            {formatBRL(summary.saldoFluxoMes)}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
          <span className="text-xs text-slate-400">Comprometimento{incompleto && ' (previsto)'}</span>
          <p className={`text-lg font-bold ${compromissoColor}`}>{taxaExibida.toFixed(1)}%</p>
          {incompleto && (
            <span className="text-[11px] text-slate-500">
              lançado {summary.taxaComprometimento.toFixed(1)}% · saldo previsto {formatBRL(summary.saldoFluxoPrevisto)}
            </span>
          )}
        </div>
      </div>

      {summary.contasSemValor > 0 && (
        <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs p-2.5 rounded-xl">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {summary.contasSemValor} {summary.contasSemValor === 1 ? 'conta sem valor' : 'contas sem valor'}
        </div>
      )}

      <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800">
        <button
          onClick={() => setActiveKind('saida')}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition ${
            activeKind === 'saida'
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ArrowDownCircle className="w-4 h-4" />
          Saídas ({month.saidas.length})
        </button>
        <button
          onClick={() => setActiveKind('entrada')}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition ${
            activeKind === 'entrada'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ArrowUpCircle className="w-4 h-4" />
          Entradas ({month.entradas.length})
        </button>
      </div>

      <form onSubmit={handleAdd} className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            list="tipos-do-mes"
            placeholder="Categoria (ex: Moradia)"
            value={tipo}
            onChange={e => setTipo(e.target.value)}
            className={`sm:col-span-3 ${INPUT_CLASS}`}
          />
          <datalist id="tipos-do-mes">
            {tiposDoMes.map(t => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <input
            type="text"
            placeholder="Descrição"
            value={descricao}
            onChange={e => setDescricao(e.target.value)}
            className={`sm:col-span-5 ${INPUT_CLASS}`}
            required
          />
          <input
            type="number"
            step="0.01"
            placeholder="Valor (R$)"
            value={valor}
            onChange={e => setValor(e.target.value)}
            className={`sm:col-span-2 ${INPUT_CLASS}`}
          />
          <button
            type="submit"
            className="sm:col-span-2 flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-2 rounded-lg transition"
          >
            <Plus className="w-4 h-4" /> Adicionar
          </button>
        </div>
      </form>

      {groups.length === 0 && (
        <p className="p-6 text-center text-sm text-slate-500 bg-slate-900 border border-slate-800 rounded-xl">
          Nenhum lançamento nesta categoria.
        </p>
      )}

      {groups.map(([groupTipo, groupItems]) => (
        <div key={groupTipo} className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 bg-slate-800/50">
            <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">{groupTipo}</span>
            <span className="text-xs font-semibold text-slate-300 tabular-nums">
              {formatBRL(groupItems.reduce((acc, i) => acc + i.valor, 0))}
            </span>
          </div>
          <div className="divide-y divide-slate-800/80">
            {groupItems.map(item => (
              <div key={item.id}>
                <div className="flex items-center justify-between p-3 gap-2">
                  <button
                    onClick={() => patchItem(item, cur => ({ pago: !cur.pago }))}
                    className="flex items-center gap-3 text-left flex-1 min-w-0"
                  >
                    {item.pago ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <Circle className="w-5 h-5 text-slate-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <span
                        className={`block text-sm font-medium truncate ${
                          item.pago ? 'text-slate-400 line-through' : 'text-slate-100'
                        }`}
                      >
                        {item.descricao}
                      </span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {item.parcelaAtual && item.parcelaTotal && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300">
                            {item.parcelaAtual}/{item.parcelaTotal}
                          </span>
                        )}
                        {item.diaVencimento && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                            dia {item.diaVencimento}
                          </span>
                        )}
                        {item.recorrenciaId && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                            recorrente
                          </span>
                        )}
                        {item.vinculos?.length ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-300 truncate">
                            {formatVinculos(item.vinculos)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <ValueEditor item={item} onCommit={valorNovo => patchItem(item, { valor: valorNovo })} />
                    <button
                      onClick={() => setVinculosFor(vinculosFor === item.id ? null : item.id)}
                      className={`p-1 transition ${
                        item.vinculos?.length || vinculosFor === item.id
                          ? 'text-violet-300'
                          : 'text-slate-500 hover:text-violet-300'
                      }`}
                      title="Vínculos"
                    >
                      <Link2 className="w-4 h-4" />
                    </button>
                    {!item.recorrenciaId && (
                      <button
                        onClick={() => {
                          setRecurringFor(recurringFor === item.id ? null : item.id);
                          setVariavel(false);
                        }}
                        className="text-slate-500 hover:text-emerald-400 p-1 transition"
                        title="Tornar recorrente"
                      >
                        <Repeat className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => removeItem(item)}
                      className="text-slate-500 hover:text-rose-400 p-1 transition"
                      title="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {vinculosFor === item.id && (
                  <div className="px-3 pb-3">
                    <VinculosEditor
                      vinculos={item.vinculos ?? []}
                      month={month}
                      onChange={vinculos => patchItem(item, { vinculos })}
                    />
                  </div>
                )}

                {recurringFor === item.id && (
                  <div className="flex items-center justify-between gap-2 px-3 pb-3 text-xs">
                    <label className="flex items-center gap-2 text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={variavel}
                        onChange={e => setVariavel(e.target.checked)}
                        className="rounded border-slate-700 bg-slate-950 text-emerald-500 focus:ring-0"
                      />
                      Valor variável
                    </label>
                    <button
                      onClick={() => makeRecurring(item)}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3 py-1.5 rounded-lg transition"
                    >
                      Tornar recorrente
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};
