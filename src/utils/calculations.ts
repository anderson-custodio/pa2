import {
  CashFlowItem,
  ExchangeRates,
  FlowKey,
  InvestmentItem,
  MonthRecord,
  MonthSummary,
  Recorrencia,
  Vinculo,
  VinculoAlvo
} from '../types/finance';

const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export const LIQUIDITY_BUCKETS = [
  { label: '0 dia', dias: 0 },
  { label: '7 dias', dias: 7 },
  { label: '1 mês', dias: 30 },
  { label: '1 ano', dias: 365 },
  { label: '2 anos', dias: 730 },
  { label: '3 anos', dias: 1095 },
  { label: '5 anos', dias: 1825 },
  { label: '10 anos', dias: 3650 },
  { label: '20 anos', dias: 7300 }
];
export const SEMAFORO = { verde: 70, amarelo: 90 };

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));

const monthIndex = (id: string) => {
  const [y, m] = id.split('-').map(Number);
  return y * 12 + (m - 1);
};

export function createEmptyMonth(id: string): MonthRecord {
  return {
    id,
    label: monthLabel(id),
    updatedAt: new Date().toISOString(),
    rates: { usdBrl: 0, btcBrl: 0, precos: {} },
    saidas: [],
    entradas: [],
    investimentos: [],
    emprestados: [],
    dividas: [],
    bensDireitos: []
  };
}

export function shiftMonth(id: string, delta: number): string {
  const idx = monthIndex(id) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

export const monthsBetween = (from: string, to: string) => monthIndex(to) - monthIndex(from);

export function monthLabel(id: string): string {
  const [y, m] = id.split('-');
  return `${MONTH_NAMES[Number(m) - 1]} ${y.slice(-2)}`;
}

export function monthEndIso(id: string): string {
  const [y, m] = id.split('-').map(Number);
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${id}-${String(day).padStart(2, '0')}`;
}

export function countsInBalance(inv: InvestmentItem, monthId: string): boolean {
  if (inv.vestingEm) return inv.vestingEm <= monthEndIso(monthId);
  return inv.contaNoSaldo !== false;
}

export function resolveInvestmentBrl(inv: InvestmentItem, rates: ExchangeRates): number {
  const qty = inv.quantidade;
  if (qty && inv.moeda === 'BTC') return round2(qty * rates.btcBrl);
  const price = inv.ticker ? rates.precos?.[inv.ticker] : undefined;
  if (qty && price) return round2(qty * price * (inv.moeda === 'USD' ? rates.usdBrl : 1));
  return inv.valorBrl;
}

/** Days until the money is available, measured from the month end so past months stay stable. */
export function liquidityDays(inv: InvestmentItem, monthId: string): number {
  if (!inv.vencimento) return inv.liquidezDias;
  const diff = Date.parse(inv.vencimento) - Date.parse(monthEndIso(monthId));
  return Math.max(0, Math.ceil(diff / 86_400_000));
}

export function liquidityLadder(month: MonthRecord) {
  const owned = [
    ...month.investimentos
      .filter(i => countsInBalance(i, month.id))
      .map(i => ({ dias: liquidityDays(i, month.id), valor: resolveInvestmentBrl(i, month.rates) })),
    ...month.bensDireitos.filter(a => a.categoria === 'Conta').map(a => ({ dias: 0, valor: a.valor }))
  ];
  return LIQUIDITY_BUCKETS.map(b => ({
    ...b,
    valor: sum(owned.filter(o => o.dias <= b.dias).map(o => o.valor))
  }));
}

export function calculateMonthSummary(month: MonthRecord): MonthSummary {
  const val = (xs: { valor: number }[]) => sum(xs.map(i => i.valor));
  const totalEntradas = val(month.entradas);
  const totalEntradasPagas = val(month.entradas.filter(i => i.pago));
  const totalSaidas = val(month.saidas);
  const totalSaidasPagas = val(month.saidas.filter(i => i.pago));

  const invValues = month.investimentos.map(i => ({
    owned: countsInBalance(i, month.id),
    valor: resolveInvestmentBrl(i, month.rates)
  }));
  const totalInvestimentos = sum(invValues.filter(i => i.owned).map(i => i.valor));
  const totalNaoVested = sum(invValues.filter(i => !i.owned).map(i => i.valor));
  const totalEmprestados = val(month.emprestados);
  const totalDividas = val(month.dividas);
  const totalBensDireitos = val(month.bensDireitos);
  const totalContas = val(month.bensDireitos.filter(a => a.categoria === 'Conta'));
  const saldoProjetado = round2(totalInvestimentos + totalBensDireitos + totalEmprestados - totalDividas);

  const expected = (xs: CashFlowItem[]) => sum(xs.map(i => i.valor || i.valorSugerido || 0));
  const entradasPrevistas = expected(month.entradas);
  const saidasPrevistas = expected(month.saidas);

  const gastosPorTipo: Record<string, number> = {};
  for (const s of month.saidas) gastosPorTipo[s.tipo] = round2((gastosPorTipo[s.tipo] ?? 0) + s.valor);

  return {
    totalEntradas,
    totalEntradasPagas,
    totalEntradasPendentes: round2(totalEntradas - totalEntradasPagas),
    totalSaidas,
    totalSaidasPagas,
    totalSaidasPendentes: round2(totalSaidas - totalSaidasPagas),
    contasSemValor: [...month.saidas, ...month.entradas].filter(i => !i.valor).length,
    taxaComprometimentoPrevista: entradasPrevistas > 0 ? round2((saidasPrevistas / entradasPrevistas) * 100) : 0,
    saldoFluxoPrevisto: round2(entradasPrevistas - saidasPrevistas),
    taxaComprometimento: totalEntradas > 0 ? round2((totalSaidas / totalEntradas) * 100) : 0,
    saldoFluxoMes: round2(totalEntradas - totalSaidas),
    totalInvestimentos,
    totalNaoVested,
    totalEmprestados,
    totalDividas,
    totalBensDireitos,
    totalContas,
    saldoProjetado,
    patrimonioPotencial: round2(saldoProjetado + totalNaoVested),
    gastosPorTipo
  };
}

export function semaforo(taxa: number): 'verde' | 'amarelo' | 'vermelho' {
  if (taxa <= SEMAFORO.verde) return 'verde';
  if (taxa <= SEMAFORO.amarelo) return 'amarelo';
  return 'vermelho';
}

export interface Vencimento {
  item: CashFlowItem;
  data: string;
  diasAte: number;
}

/** Unpaid outflows of the month that are overdue or due within `dias` days from `hojeIso` (YYYY-MM-DD). */
export function vencimentosProximos(month: MonthRecord, hojeIso: string, dias = 7): Vencimento[] {
  const lastDay = Number(monthEndIso(month.id).slice(-2));
  return month.saidas
    .filter(i => !i.pago && i.diaVencimento)
    .map(item => {
      const data = `${month.id}-${String(Math.min(item.diaVencimento!, lastDay)).padStart(2, '0')}`;
      return { item, data, diasAte: Math.round((Date.parse(data) - Date.parse(hojeIso)) / 86_400_000) };
    })
    .filter(v => v.diasAte <= dias)
    .sort((a, b) => a.diasAte - b.diasAte);
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function parcelaForMonth(rec: Recorrencia, monthId: string): number | undefined {
  if (!rec.mesInicial || !rec.parcelaTotal) return undefined;
  return monthsBetween(rec.mesInicial, monthId) + 1;
}

function isActiveIn(rec: Recorrencia, monthId: string): boolean {
  if (!rec.ativo || rec.excluidaEm) return false;
  const p = parcelaForMonth(rec, monthId);
  return p === undefined || (p >= 1 && p <= (rec.parcelaTotal ?? 0));
}

const matchesRecurrence = (item: CashFlowItem, rec: Recorrencia) =>
  item.recorrenciaId === rec.id ||
  (item.kind === rec.kind && item.tipo === rec.tipo && item.descricao.startsWith(rec.descricao));

export function itemFromRecurrence(rec: Recorrencia, monthId: string, previous?: MonthRecord): CashFlowItem {
  const prev = previous?.[rec.kind === 'saida' ? 'saidas' : 'entradas'].find(i => matchesRecurrence(i, rec));
  const parcelaAtual = parcelaForMonth(rec, monthId);
  return {
    id: crypto.randomUUID(),
    kind: rec.kind,
    tipo: rec.tipo,
    descricao: rec.descricao,
    valor: rec.valorFixo ?? 0,
    pago: false,
    recorrenciaId: rec.id,
    ...(parcelaAtual !== undefined && { parcelaAtual, parcelaTotal: rec.parcelaTotal }),
    ...(rec.vinculos?.length && { vinculos: rec.vinculos.map(v => ({ ...v })) }),
    ...(rec.diaVencimento && { diaVencimento: rec.diaVencimento }),
    ...(rec.valorFixo === null && prev?.valor ? { valorSugerido: prev.valor } : {})
  };
}

/** Builds the next month: flows come only from active recurrences; balances (investments, debts, assets) carry over. */
export function generateNextMonth(source: MonthRecord, recorrencias: Recorrencia[]): MonthRecord {
  const id = shiftMonth(source.id, 1);
  const active = recorrencias.filter(r => isActiveIn(r, id));
  const fromKind = (kind: CashFlowItem['kind']) =>
    active.filter(r => r.kind === kind).map(r => itemFromRecurrence(r, id, source));
  const copy = <T extends { id: string }>(xs: T[]) => xs.map(x => ({ ...x, id: crypto.randomUUID() }));

  return {
    id,
    label: monthLabel(id),
    updatedAt: new Date().toISOString(),
    rates: { ...source.rates, precos: { ...source.rates.precos } },
    saidas: fromKind('saida'),
    entradas: fromKind('entrada'),
    investimentos: source.investimentos.map(i => ({
      ...i,
      id: crypto.randomUUID(),
      valorBrl: resolveInvestmentBrl(i, source.rates)
    })),
    emprestados: copy(source.emprestados),
    dividas: copy(source.dividas),
    bensDireitos: copy(source.bensDireitos)
  };
}

export type AddRecurrenceResult = { status: 'added'; month: MonthRecord } | { status: 'inactive' | 'exists' };

/** Adds the recurrence item to one month unless it is inactive there or an equivalent item already exists. */
export function addRecurrenceToMonth(rec: Recorrencia, target: MonthRecord, previous?: MonthRecord): AddRecurrenceResult {
  if (!isActiveIn(rec, target.id)) return { status: 'inactive' };
  const key = rec.kind === 'saida' ? 'saidas' : 'entradas';
  if (target[key].some(item => matchesRecurrence(item, rec))) return { status: 'exists' };
  return {
    status: 'added',
    month: { ...target, [key]: [...target[key], itemFromRecurrence(rec, target.id, previous)], updatedAt: new Date().toISOString() }
  };
}

/**
 * Adds a new recurrence to months that already exist: same year as `selectedMonthId`, from the installment-1 month
 * (or the selected month when there are no installments) onwards. Existing items are never touched, so a month that
 * already has an equivalent item is skipped. Returns only the months that changed.
 */
export function applyRecurrenceToMonths(rec: Recorrencia, months: MonthRecord[], selectedMonthId: string): MonthRecord[] {
  const year = selectedMonthId.slice(0, 4);
  const start = rec.mesInicial && rec.parcelaTotal ? rec.mesInicial : selectedMonthId;
  const byId = new Map(months.map(m => [m.id, m]));
  return months
    .filter(m => m.id.startsWith(year) && m.id >= start)
    .map(m => addRecurrenceToMonth(rec, m, byId.get(shiftMonth(m.id, -1))))
    .flatMap(r => (r.status === 'added' ? [r.month] : []));
}

const paidValue = (i?: CashFlowItem) => (i?.pago ? i.valor : 0);

export const VINCULO_ALVOS: { alvo: VinculoAlvo; label: string; operacaoPadrao: Vinculo['operacao'] }[] = [
  { alvo: 'dividas', label: 'Dívida', operacaoPadrao: 'subtrai' },
  { alvo: 'bensDireitos', label: 'Bem / Conta', operacaoPadrao: 'soma' },
  { alvo: 'emprestados', label: 'Emprestado', operacaoPadrao: 'subtrai' },
  { alvo: 'investimentos', label: 'Investimento', operacaoPadrao: 'soma' }
];

/** Names a link can point to; auto-priced investments are excluded because their value comes from quantity x price. */
export function vinculoTargets(month: MonthRecord, alvo: VinculoAlvo): string[] {
  if (alvo === 'investimentos') return month.investimentos.filter(i => !(i.ticker && i.quantidade)).map(i => i.nome);
  return month[alvo].map(i => i.descricao);
}

function applyVinculos(month: MonthRecord, vinculos: Vinculo[] | undefined, amount: number): MonthRecord {
  if (!vinculos?.length || !amount) return month;
  let next = month;
  for (const v of vinculos) {
    const delta = v.operacao === 'soma' ? amount : -amount;
    next =
      v.alvo === 'investimentos'
        ? { ...next, investimentos: next.investimentos.map(i => (i.nome === v.nome ? { ...i, valorBrl: round2(i.valorBrl + delta) } : i)) }
        : { ...next, [v.alvo]: next[v.alvo].map(i => (i.descricao === v.nome ? { ...i, valor: round2(i.valor + delta) } : i)) };
  }
  return next;
}

/** Reverts the effect of the previous version of the item, then applies the new one, so edits, unpay and link changes stay consistent. */
export function upsertFlowItem(month: MonthRecord, key: FlowKey, item: CashFlowItem): MonthRecord {
  const before = month[key].find(i => i.id === item.id);
  const list = before ? month[key].map(i => (i.id === item.id ? item : i)) : [...month[key], item];
  let next: MonthRecord = { ...month, [key]: list };
  next = applyVinculos(next, before?.vinculos, -paidValue(before));
  next = applyVinculos(next, item.vinculos, paidValue(item));
  return { ...next, updatedAt: new Date().toISOString() };
}

export function removeFlowItem(month: MonthRecord, key: FlowKey, id: string): MonthRecord {
  const before = month[key].find(i => i.id === id);
  const next = applyVinculos({ ...month, [key]: month[key].filter(i => i.id !== id) }, before?.vinculos, -paidValue(before));
  return { ...next, updatedAt: new Date().toISOString() };
}
