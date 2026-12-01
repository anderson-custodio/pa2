import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Plus, Trash2, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { AssetCategoria, AssetItem, DebtItem, InvestmentItem, MonthRecord, Moeda } from '../types/finance';
import {
  calculateMonthSummary,
  countsInBalance,
  formatBRL,
  liquidityDays,
  resolveInvestmentBrl
} from '../utils/calculations';
import { fetchTickerPrices } from '../utils/quotes';

interface Props {
  month: MonthRecord;
  previousMonth?: MonthRecord;
  onUpdate: (update: (m: MonthRecord) => MonthRecord) => void;
}

const isNative = Capacitor.isNativePlatform();

const INPUT_CLASS =
  'bg-surface border border-line rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-accent';
const CARD_CLASS = 'bg-panel border border-line rounded-xl p-3';
const DEBT_CATEGORIES: DebtItem['categoria'][] = ['Cartão', 'Financiamento', 'Empréstimo'];
const MOEDAS: Moeda[] = ['BRL', 'USD', 'BTC'];
const ASSET_CATEGORIES: AssetCategoria[] = ['Conta', 'Bem'];

const parseNumber = (raw: string) => {
  const parsed = parseFloat(raw.replace(',', '.'));
  return isNaN(parsed) ? 0 : parsed;
};

interface FieldProps {
  type?: 'text' | 'number' | 'date';
  value: string | number | undefined;
  onCommit: (raw: string) => void;
  placeholder?: string;
  className?: string;
  readOnly?: boolean;
}

const Field: React.FC<FieldProps> = ({ type = 'text', value, onCommit, placeholder, className = '', readOnly }) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type={type}
      step={type === 'number' ? 'any' : undefined}
      inputMode={type === 'number' ? 'decimal' : undefined}
      readOnly={readOnly}
      placeholder={placeholder}
      value={draft ?? (value === undefined ? '' : String(value))}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
      className={`${INPUT_CLASS} ${readOnly ? 'opacity-70' : ''} ${className}`}
    />
  );
};

interface ValueListProps<T extends { id: string; descricao: string; valor: number }> {
  title: string;
  items: T[];
  previousItems?: T[];
  onChange: (change: (items: T[]) => T[]) => void;
  newItem: () => T;
  renderExtra?: (item: T, update: (patch: Partial<T>) => void) => React.ReactNode;
}

function ValueList<T extends { id: string; descricao: string; valor: number }>({
  title,
  items,
  previousItems,
  onChange,
  newItem,
  renderExtra
}: ValueListProps<T>) {
  const update = (id: string, patch: Partial<T>) =>
    onChange(list => list.map(i => (i.id === id ? { ...i, ...patch } : i)));

  return (
    <section className={`${CARD_CLASS} space-y-2`}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-fg">{title}</h3>
        <span className="text-xs text-muted tabular-nums">
          {formatBRL(items.reduce((acc, i) => acc + i.valor, 0))}
        </span>
      </div>
      {items.map(item => {
        const previous = previousItems?.find(i => i.descricao === item.descricao);
        const diff = previous === undefined ? undefined : item.valor - previous.valor;
        return (
          <div key={item.id} className="space-y-1">
            <div className="flex items-center gap-2">
              {renderExtra?.(item, patch => update(item.id, patch))}
              <Field
                value={item.descricao}
                onCommit={raw => update(item.id, { descricao: raw } as Partial<T>)}
                className="flex-1 min-w-0"
              />
              <Field
                type="number"
                value={item.valor}
                onCommit={raw => update(item.id, { valor: parseNumber(raw) } as Partial<T>)}
                className="w-28 text-right tabular-nums"
              />
              <button
                onClick={() => onChange(list => list.filter(i => i.id !== item.id))}
                className="text-subtle hover:text-neg p-1 transition"
                title="Remover"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 text-[11px] text-muted">
              <span>anterior: {previous === undefined ? '—' : formatBRL(previous.valor)}</span>
              {diff !== undefined && (
                <span className={diff >= 0 ? 'text-pos' : 'text-neg'}>
                  {diff >= 0 ? '+' : ''}
                  {formatBRL(diff)}
                </span>
              )}
            </div>
          </div>
        );
      })}
      <button
        onClick={() => onChange(list => [...list, newItem()])}
        className="flex items-center gap-1 text-xs text-pos hover:text-pos-soft"
      >
        <Plus className="w-3.5 h-3.5" /> Adicionar
      </button>
    </section>
  );
}

export const PatrimonyView: React.FC<Props> = ({ month, previousMonth, onUpdate }) => {
  const summary = calculateMonthSummary(month);
  const [loadingRates, setLoadingRates] = useState(false);
  const [ratesError, setRatesError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [newTicker, setNewTicker] = useState('');

  const save = (patch: (m: MonthRecord) => Partial<MonthRecord>) =>
    onUpdate(m => ({ ...m, ...patch(m), updatedAt: new Date().toISOString() }));

  const setRates = (patch: Partial<MonthRecord['rates']>) => save(m => ({ rates: { ...m.rates, ...patch } }));

  const setPreco = (ticker: string, value: number) =>
    save(m => ({ rates: { ...m.rates, precos: { ...m.rates.precos, [ticker]: value } } }));

  const fetchLiveRates = async () => {
    setLoadingRates(true);
    setRatesError('');
    try {
      // Coinbase public rates need no API key and allow CORS; AwesomeAPI returns 429 without a key.
      const toBrl = async (currency: 'USD' | 'BTC') => {
        const res = await fetch(`https://api.coinbase.com/v2/exchange-rates?currency=${currency}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return Math.round(parseFloat(data.data?.rates?.BRL) * 10_000) / 10_000;
      };
      const [usdBrl, btcBrl] = await Promise.all([toBrl('USD'), toBrl('BTC')]);
      if (isNaN(usdBrl) || isNaN(btcBrl)) throw new Error('resposta sem cotações');
      const tickers = isNative ? Object.keys(month.rates.precos) : [];
      const quotes = await fetchTickerPrices(tickers);
      save(m => ({ rates: { ...m.rates, usdBrl, btcBrl, precos: { ...m.rates.precos, ...quotes.prices } } }));
      if (quotes.failed.length > 0) {
        setRatesError(`Sem cotação para ${quotes.failed.join(', ')}. O preço anterior foi mantido; edite manualmente se precisar.`);
      }
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'erro desconhecido';
      setRatesError(`Não foi possível atualizar as cotações (${reason}). Edite manualmente.`);
    } finally {
      setLoadingRates(false);
    }
  };

  const updateInvestment = (id: string, patch: Partial<InvestmentItem>) =>
    save(m => ({ investimentos: m.investimentos.map(i => (i.id === id ? { ...i, ...patch } : i)) }));

  const addInvestment = () =>
    save(m => ({
      investimentos: [
        ...m.investimentos,
        { id: crypto.randomUUID(), nome: 'Novo investimento', valorBrl: 0, liquidezDias: 0, contaNoSaldo: true }
      ]
    }));

  const previousValueOf = (nome: string) => {
    const prev = previousMonth?.investimentos.find(i => i.nome === nome);
    return prev && previousMonth ? resolveInvestmentBrl(prev, previousMonth.rates) : undefined;
  };

  const isComputed = (inv: InvestmentItem) =>
    !!inv.quantidade && (inv.moeda === 'BTC' || (!!inv.ticker && !!month.rates.precos[inv.ticker]));

  const emptyToUndefined = (raw: string) => raw.trim() || undefined;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className={`${CARD_CLASS} col-span-2 sm:col-span-3`}>
          <span className="text-xs text-muted">Patrimônio líquido</span>
          <p className={`text-2xl font-bold ${summary.saldoProjetado >= 0 ? 'text-pos' : 'text-neg'}`}>
            {formatBRL(summary.saldoProjetado)}
          </p>
          <p className="text-xs text-subtle mt-1" title="Patrimônio líquido + RSU não vested">
            Patrimônio potencial{' '}
            <span className="text-fg-2 font-semibold tabular-nums">{formatBRL(summary.patrimonioPotencial)}</span>{' '}
            <span className="text-[10px]">(Patrimônio líquido + RSU não vested)</span>
          </p>
        </div>
        <div className={CARD_CLASS}>
          <span className="text-xs text-muted">Investimentos</span>
          <p className="text-base font-bold text-pos">{formatBRL(summary.totalInvestimentos)}</p>
        </div>
        <div className={CARD_CLASS}>
          <span className="text-xs text-muted">Bens & Direitos</span>
          <p className="text-base font-bold text-fg">{formatBRL(summary.totalBensDireitos)}</p>
          {summary.totalContas > 0 && (
            <span className="text-[11px] text-subtle">em contas {formatBRL(summary.totalContas)}</span>
          )}
        </div>
        <div className={CARD_CLASS}>
          <span className="text-xs text-muted">A receber</span>
          <p className="text-base font-bold text-warn">{formatBRL(summary.totalEmprestados)}</p>
        </div>
        <div className={CARD_CLASS}>
          <span className="text-xs text-muted">Dívidas</span>
          <p className="text-base font-bold text-neg">{formatBRL(summary.totalDividas)}</p>
        </div>
      </div>

      <section className={`${CARD_CLASS} space-y-3`}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-fg">Cotações</h3>
          <button
            onClick={fetchLiveRates}
            disabled={loadingRates}
            className="flex items-center gap-1.5 bg-raised hover:bg-raised-2 border border-line-strong text-xs text-pos-soft px-2.5 py-1.5 rounded-lg transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRates ? 'animate-spin' : ''}`} />
            {isNative ? 'Atualizar cotações' : 'Atualizar USD/BTC'}
          </button>
        </div>
        {ratesError && (
          <p className="text-xs text-neg-soft bg-neg/10 border border-neg/30 rounded-lg p-2">{ratesError}</p>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <label className="text-xs text-muted space-y-1">
            <span>USD/BRL</span>
            <Field
              type="number"
              value={month.rates.usdBrl}
              onCommit={raw => setRates({ usdBrl: parseNumber(raw) })}
              className="w-full"
            />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>BTC/BRL</span>
            <Field
              type="number"
              value={month.rates.btcBrl}
              onCommit={raw => setRates({ btcBrl: parseNumber(raw) })}
              className="w-full"
            />
          </label>
          {Object.entries(month.rates.precos).map(([ticker, price]) => (
            <label key={ticker} className="text-xs text-muted space-y-1">
              <span>{ticker}</span>
              <Field
                type="number"
                value={price}
                onCommit={raw => setPreco(ticker, parseNumber(raw))}
                className="w-full"
              />
            </label>
          ))}
        </div>
        <form
          onSubmit={e => {
            e.preventDefault();
            const ticker = newTicker.trim().toUpperCase();
            if (ticker && !(ticker in month.rates.precos)) setPreco(ticker, 0);
            setNewTicker('');
          }}
          className="flex items-center gap-2"
        >
          <input
            value={newTicker}
            onChange={e => setNewTicker(e.target.value)}
            placeholder="Novo ticker"
            className={`${INPUT_CLASS} w-32`}
          />
          <button type="submit" className="text-xs text-pos hover:text-pos-soft">
            Adicionar
          </button>
        </form>
      </section>

      <section className={`${CARD_CLASS} space-y-2`}>
        <h3 className="text-sm font-semibold text-fg">Investimentos</h3>
        {month.investimentos.map(inv => {
          const current = resolveInvestmentBrl(inv, month.rates);
          const previous = previousValueOf(inv.nome);
          const diff = previous === undefined ? undefined : current - previous;
          const percent = previous ? (diff! / previous) * 100 : undefined;
          const owned = countsInBalance(inv, month.id);
          const expanded = expandedId === inv.id;
          return (
            <div key={inv.id} className="border border-line rounded-lg p-2.5 space-y-2">
              {inv.ticker && inv.quantidade && inv.moeda !== 'BTC' && !month.rates.precos[inv.ticker] && (
                <p className="text-[11px] text-warn">
                  Sem preço de {inv.ticker} em Cotações: usando o valor manual.
                </p>
              )}
              <div className="flex items-center gap-2">
                <Field
                  value={inv.nome}
                  onCommit={raw => updateInvestment(inv.id, { nome: raw })}
                  className="flex-1 min-w-0"
                />
                {isComputed(inv) ? (
                  <div className="w-32 text-right">
                    <p className="text-sm font-semibold tabular-nums text-fg">{formatBRL(current)}</p>
                    <p className="text-[10px] text-subtle">
                      {inv.quantidade} × {inv.moeda === 'BTC' ? 'BTC' : inv.ticker}
                    </p>
                  </div>
                ) : (
                  <Field
                    type="number"
                    value={inv.valorBrl}
                    onCommit={raw => updateInvestment(inv.id, { valorBrl: parseNumber(raw) })}
                    className="w-32 text-right tabular-nums"
                  />
                )}
                <button
                  onClick={() => setExpandedId(expanded ? null : inv.id)}
                  className="text-subtle hover:text-fg p-1"
                  title="Detalhes"
                >
                  {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => save(m => ({ investimentos: m.investimentos.filter(i => i.id !== inv.id) }))}
                  className="text-subtle hover:text-neg p-1 transition"
                  title="Remover"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                <span>anterior: {previous === undefined ? '—' : formatBRL(previous)}</span>
                {diff !== undefined && (
                  <span className={diff >= 0 ? 'text-pos' : 'text-neg'}>
                    {diff >= 0 ? '+' : ''}
                    {formatBRL(diff)}
                    {percent !== undefined && ` (${percent >= 0 ? '+' : ''}${percent.toFixed(1)}%)`}
                  </span>
                )}
                <span>liquidez: {liquidityDays(inv, month.id)} d</span>
                {!owned && (
                  <span className="px-1.5 py-0.5 rounded bg-warn/10 border border-warn/30 text-warn-soft">
                    não vested
                  </span>
                )}
              </div>

              {expanded && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-muted">
                  <label className="space-y-1">
                    <span>Quantidade</span>
                    <Field
                      type="number"
                      value={inv.quantidade}
                      onCommit={raw => updateInvestment(inv.id, { quantidade: raw ? parseNumber(raw) : undefined })}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Ticker</span>
                    <Field
                      value={inv.ticker}
                      onCommit={raw => updateInvestment(inv.id, { ticker: emptyToUndefined(raw)?.toUpperCase() })}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Moeda</span>
                    <select
                      value={inv.moeda ?? ''}
                      onChange={e =>
                        updateInvestment(inv.id, { moeda: (e.target.value || undefined) as Moeda | undefined })
                      }
                      className={`${INPUT_CLASS} w-full`}
                    >
                      <option value="">—</option>
                      {MOEDAS.map(m => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span>Vencimento</span>
                    <Field
                      type="date"
                      value={inv.vencimento}
                      onCommit={raw => updateInvestment(inv.id, { vencimento: emptyToUndefined(raw) })}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Vesting em</span>
                    <Field
                      type="date"
                      value={inv.vestingEm}
                      onCommit={raw => updateInvestment(inv.id, { vestingEm: emptyToUndefined(raw) })}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Liquidez (dias)</span>
                    <Field
                      type="number"
                      value={inv.liquidezDias}
                      onCommit={raw => updateInvestment(inv.id, { liquidezDias: parseNumber(raw) })}
                      className="w-full"
                    />
                  </label>
                  <label className="flex items-center gap-2 col-span-2 sm:col-span-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inv.contaNoSaldo}
                      onChange={e => updateInvestment(inv.id, { contaNoSaldo: e.target.checked })}
                      className="rounded border-line-strong bg-surface text-accent focus:ring-0"
                    />
                    Conta no saldo
                  </label>
                </div>
              )}
            </div>
          );
        })}
        <button onClick={addInvestment} className="flex items-center gap-1 text-xs text-pos hover:text-pos-soft">
          <Plus className="w-3.5 h-3.5" /> Adicionar
        </button>
      </section>

      <ValueList
        title="Dívidas"
        items={month.dividas}
        previousItems={previousMonth?.dividas}
        onChange={change => save(m => ({ dividas: change(m.dividas) }))}
        newItem={() => ({ id: crypto.randomUUID(), categoria: 'Cartão' as const, descricao: 'Nova dívida', valor: 0 })}
        renderExtra={(item, update) => (
          <select
            value={item.categoria}
            onChange={e => update({ categoria: e.target.value as DebtItem['categoria'] })}
            className={`${INPUT_CLASS} w-28`}
          >
            {DEBT_CATEGORIES.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      />

      <ValueList
        title="Bens & Direitos"
        items={month.bensDireitos}
        previousItems={previousMonth?.bensDireitos}
        onChange={change => save(m => ({ bensDireitos: change(m.bensDireitos) }))}
        newItem={() => ({ id: crypto.randomUUID(), categoria: 'Bem' as const, descricao: 'Novo bem', valor: 0 })}
        renderExtra={(item: AssetItem, update) => (
          <select
            value={item.categoria ?? 'Bem'}
            onChange={e => update({ categoria: e.target.value as AssetCategoria })}
            className={`${INPUT_CLASS} w-20`}
          >
            {ASSET_CATEGORIES.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      />

      <ValueList
        title="A receber"
        items={month.emprestados}
        previousItems={previousMonth?.emprestados}
        onChange={change => save(m => ({ emprestados: change(m.emprestados) }))}
        newItem={() => ({ id: crypto.randomUUID(), descricao: 'Novo empréstimo', valor: 0 })}
      />
    </div>
  );
};
