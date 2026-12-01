export type FlowKind = 'saida' | 'entrada';
export type FlowKey = 'saidas' | 'entradas';
export type Moeda = 'BRL' | 'USD' | 'BTC';
export type VinculoAlvo = 'dividas' | 'bensDireitos' | 'emprestados' | 'investimentos';

/** When the flow item is paid, its value is added to or subtracted from the balance item with this name. */
export interface Vinculo {
  alvo: VinculoAlvo;
  nome: string;
  operacao: 'soma' | 'subtrai';
}

export interface CashFlowItem {
  id: string;
  kind: FlowKind;
  tipo: string;
  descricao: string;
  valor: number;
  pago: boolean;
  parcelaAtual?: number;
  parcelaTotal?: number;
  recorrenciaId?: string;
  diaVencimento?: number;
  vinculos?: Vinculo[];
  /** Last known value, shown as a hint for variable bills that still need a value. */
  valorSugerido?: number;
}

export interface Recorrencia {
  id: string;
  kind: FlowKind;
  tipo: string;
  descricao: string;
  /** null = variable amount, filled every month. */
  valorFixo: number | null;
  diaVencimento?: number;
  /** YYYY-MM of installment 1; the installment number is derived from the month, never stored. */
  mesInicial?: string;
  parcelaTotal?: number;
  vinculos?: Vinculo[];
  ativo: boolean;
  /** Tombstone: a deleted recurrence is kept so the deletion syncs; without it another device would resurrect it. */
  excluidaEm?: string;
  updatedAt: string;
}

export interface InvestmentItem {
  id: string;
  nome: string;
  valorBrl: number;
  liquidezDias: number;
  /** ISO date; when present, liquidity is computed from it relative to the month end. */
  vencimento?: string;
  ticker?: string;
  quantidade?: number;
  moeda?: Moeda;
  /** false = not yours yet (unvested RSU without a date). */
  contaNoSaldo: boolean;
  /** ISO vesting date; counts in the balance from the month that contains it. Overrides contaNoSaldo. */
  vestingEm?: string;
}

export interface ReceivableItem {
  id: string;
  descricao: string;
  valor: number;
}

export interface DebtItem {
  id: string;
  categoria: 'Cartão' | 'Financiamento' | 'Empréstimo';
  descricao: string;
  valor: number;
}

export type AssetCategoria = 'Conta' | 'Bem';

export interface AssetItem {
  id: string;
  /** `Conta` = bank balance, available today (counts in the liquidity ladder at 0 days). Missing means `Bem`. */
  categoria?: AssetCategoria;
  descricao: string;
  valor: number;
}

export interface ExchangeRates {
  usdBrl: number;
  btcBrl: number;
  /** Asset prices in their own currency, keyed by ticker (e.g. ABC, XYZ). */
  precos: Record<string, number>;
}

export interface MonthRecord {
  id: string;
  label: string;
  updatedAt: string;
  rates: ExchangeRates;
  saidas: CashFlowItem[];
  entradas: CashFlowItem[];
  investimentos: InvestmentItem[];
  emprestados: ReceivableItem[];
  dividas: DebtItem[];
  bensDireitos: AssetItem[];
}

export interface MonthSummary {
  totalEntradas: number;
  totalEntradasPagas: number;
  totalEntradasPendentes: number;
  totalSaidas: number;
  totalSaidasPagas: number;
  totalSaidasPendentes: number;
  /** Inflows and outflows still without a value (amount unknown). */
  contasSemValor: number;
  /** Commitment rate using the last known value (valorSugerido) for items still without a value. */
  taxaComprometimentoPrevista: number;
  saldoFluxoPrevisto: number;
  /** % of total income spent (total outflows / total inflows). */
  taxaComprometimento: number;
  saldoFluxoMes: number;
  /** Investments that are already yours. */
  totalInvestimentos: number;
  /** Unvested investments (promise, not equity). */
  totalNaoVested: number;
  totalEmprestados: number;
  totalDividas: number;
  /** Assets only (house, car, FGTS...); investments are not included. */
  totalBensDireitos: number;
  /** Part of `totalBensDireitos` held in bank accounts (`categoria === 'Conta'`). */
  totalContas: number;
  /** Investments (vested) + assets + receivables - debts. */
  saldoProjetado: number;
  /** saldoProjetado + unvested investments. */
  patrimonioPotencial: number;
  gastosPorTipo: Record<string, number>;
}

export interface BackupPayload {
  schemaVersion: number;
  exportedAt: string;
  deviceTag: string;
  months: MonthRecord[];
  recorrencias?: Recorrencia[];
}
