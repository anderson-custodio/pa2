import { describe, expect, it } from 'vitest';
import { CashFlowItem, InvestmentItem, MonthRecord, Recorrencia } from '../types/finance';
import {
  calculateMonthSummary,
  countsInBalance,
  addRecurrenceToMonth,
  applyRecurrenceToMonths,
  createEmptyMonth,
  generateNextMonth,
  liquidityDays,
  liquidityLadder,
  parcelaForMonth,
  removeFlowItem,
  resolveInvestmentBrl,
  shiftMonth,
  upsertFlowItem,
  vencimentosProximos
} from './calculations';

const rates = { usdBrl: 5, btcBrl: 300_000, precos: { ABC: 10 } };

const month = (over: Partial<MonthRecord> = {}): MonthRecord => ({
  id: '2026-11',
  label: 'Nov 26',
  updatedAt: '2026-11-01T00:00:00Z',
  rates,
  saidas: [],
  entradas: [],
  investimentos: [],
  emprestados: [],
  dividas: [],
  bensDireitos: [],
  ...over
});
const flow = (over: Partial<CashFlowItem>): CashFlowItem => ({
  id: crypto.randomUUID(), kind: 'saida', tipo: 'Geral', descricao: 'x', valor: 0, pago: false, ...over
});
const inv = (over: Partial<InvestmentItem>): InvestmentItem => ({
  id: crypto.randomUUID(), nome: 'x', valorBrl: 0, liquidezDias: 0, contaNoSaldo: true, ...over
});
const rec = (over: Partial<Recorrencia>): Recorrencia => ({
  id: crypto.randomUUID(), kind: 'saida', tipo: 'Geral', descricao: 'x', valorFixo: null, ativo: true,
  updatedAt: '2026-11-01T00:00:00Z', ...over
});

describe('month arithmetic', () => {
  it('crosses year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2025-08', -8)).toBe('2024-12');
  });
  it('derives the installment from the start month', () => {
    const r = rec({ mesInicial: '2025-08', parcelaTotal: 360 });
    expect(parcelaForMonth(r, '2025-11')).toBe(4);
    expect(parcelaForMonth(r, '2026-12')).toBe(17);
  });
});

describe('investments', () => {
  it('prices USD tickers and BTC from the month rates', () => {
    expect(resolveInvestmentBrl(inv({ ticker: 'ABC', quantidade: 3, moeda: 'USD', valorBrl: 1 }), rates)).toBe(150);
    expect(resolveInvestmentBrl(inv({ moeda: 'BTC', quantidade: 0.01 }), rates)).toBe(3000);
    expect(resolveInvestmentBrl(inv({ ticker: 'XYZ', quantidade: 3, valorBrl: 42 }), rates)).toBe(42);
  });
  it('counts RSU tranches only from the vesting month', () => {
    const t = inv({ vestingEm: '2026-12-01', contaNoSaldo: false });
    expect(countsInBalance(t, '2026-11')).toBe(false);
    expect(countsInBalance(t, '2026-12')).toBe(true);
    expect(countsInBalance(inv({ contaNoSaldo: false }), '2030-01')).toBe(false);
  });
  it('measures liquidity from the month end, not today', () => {
    expect(liquidityDays(inv({ vencimento: '2026-12-31' }), '2026-11')).toBe(31);
    expect(liquidityDays(inv({ vencimento: '2020-01-01' }), '2026-11')).toBe(0);
    expect(liquidityDays(inv({ liquidezDias: 1000 }), '2026-11')).toBe(1000);
  });
  it('builds a cumulative liquidity ladder with owned investments only', () => {
    const m = month({
      investimentos: [
        inv({ valorBrl: 100 }),
        inv({ valorBrl: 50, liquidezDias: 400 }),
        inv({ valorBrl: 999, contaNoSaldo: false })
      ]
    });
    const ladder = Object.fromEntries(liquidityLadder(m).map(b => [b.label, b.valor]));
    expect(ladder['0 dia']).toBe(100);
    expect(ladder['1 ano']).toBe(100);
    expect(ladder['2 anos']).toBe(150);
  });

  it('counts bank-account assets as available today and reports them separately', () => {
    const m = month({
      investimentos: [inv({ valorBrl: 100 })],
      bensDireitos: [
        { id: 'a', categoria: 'Conta', descricao: 'Saldo Contas', valor: 40 },
        { id: 'b', categoria: 'Bem', descricao: 'Carro', valor: 1000 },
        { id: 'c', descricao: 'Sem categoria', valor: 5 }
      ]
    });
    const ladder = Object.fromEntries(liquidityLadder(m).map(b => [b.label, b.valor]));
    expect(ladder['0 dia']).toBe(140);
    const s = calculateMonthSummary(m);
    expect(s.totalContas).toBe(40);
    expect(s.totalBensDireitos).toBe(1045);
    expect(s.saldoProjetado).toBe(1145);
  });
});

describe('summary', () => {
  const m = month({
    entradas: [flow({ kind: 'entrada', valor: 10_000, pago: true }), flow({ kind: 'entrada', valor: 2_000 })],
    saidas: [flow({ tipo: 'Cartão', valor: 3_000.1, pago: true }), flow({ tipo: 'Cartão', valor: 0.2 }), flow({ tipo: 'Moradia', valor: 0 })],
    investimentos: [inv({ valorBrl: 1_000 }), inv({ valorBrl: 500, contaNoSaldo: false })],
    emprestados: [{ id: 'e', descricao: 'e', valor: 100 }],
    dividas: [{ id: 'd', categoria: 'Financiamento', descricao: 'd', valor: 400 }],
    bensDireitos: [{ id: 'b', descricao: 'b', valor: 2_000 }]
  });
  const s = calculateMonthSummary(m);

  it('uses total income for the commitment rate and avoids float drift', () => {
    expect(s.totalSaidas).toBe(3000.3);
    expect(s.taxaComprometimento).toBe(25);
    expect(s.totalEntradasPendentes).toBe(2_000);
    expect(s.totalSaidasPendentes).toBe(0.2);
    expect(s.contasSemValor).toBe(1);
  });
  it('forecasts the commitment rate with the last known value of empty items', () => {
    const f = calculateMonthSummary(month({
      entradas: [flow({ kind: 'entrada', valor: 0, valorSugerido: 10_000 })],
      saidas: [flow({ valor: 1_000 }), flow({ valor: 0, valorSugerido: 4_000 })]
    }));
    expect(f.taxaComprometimento).toBe(0);
    expect(f.taxaComprometimentoPrevista).toBe(50);
    expect(f.saldoFluxoPrevisto).toBe(5_000);
    expect(f.contasSemValor).toBe(2);
  });
  it('keeps unvested out of the balance and inside the potential equity', () => {
    expect(s.saldoProjetado).toBe(1_000 + 2_000 + 100 - 400);
    expect(s.patrimonioPotencial).toBe(s.saldoProjetado + 500);
    expect(s.gastosPorTipo).toEqual({ Cartão: 3000.3, Moradia: 0 });
  });
});

describe('vinculos', () => {
  const base = month({
    dividas: [{ id: 'd', categoria: 'Financiamento', descricao: 'Carro', valor: 1_000 }],
    bensDireitos: [{ id: 'b', descricao: 'Carro', valor: 5_000 }]
  });
  const carro = [
    { alvo: 'dividas', nome: 'Carro', operacao: 'subtrai' },
    { alvo: 'bensDireitos', nome: 'Carro', operacao: 'soma' }
  ] as const;
  const parcela = flow({ vinculos: [...carro], valor: 100 });

  it('moves the paid value from debt to asset and reverts on unpay/remove', () => {
    const added = upsertFlowItem(base, 'saidas', parcela);
    expect(added.dividas[0].valor).toBe(1_000);
    const paid = upsertFlowItem(added, 'saidas', { ...parcela, pago: true });
    expect(paid.dividas[0].valor).toBe(900);
    expect(paid.bensDireitos[0].valor).toBe(5_100);
    const edited = upsertFlowItem(paid, 'saidas', { ...parcela, pago: true, valor: 150 });
    expect(edited.dividas[0].valor).toBe(850);
    const removed = removeFlowItem(edited, 'saidas', parcela.id);
    expect(removed.dividas[0].valor).toBe(1_000);
    expect(removed.bensDireitos[0].valor).toBe(5_000);
  });

  it('received loan lowers the receivable; investment contribution and withdrawal move the balance', () => {
    const m = month({
      emprestados: [{ id: 'e', descricao: 'Fulano', valor: 1_000 }],
      investimentos: [inv({ nome: 'Caixinha', valorBrl: 500 })]
    });
    const rec1 = flow({ kind: 'entrada', valor: 235.28, pago: true, vinculos: [{ alvo: 'emprestados', nome: 'Fulano', operacao: 'subtrai' }] });
    const aporte = flow({ valor: 200, pago: true, vinculos: [{ alvo: 'investimentos', nome: 'Caixinha', operacao: 'soma' }] });
    const resgate = flow({ kind: 'entrada', valor: 50, pago: true, vinculos: [{ alvo: 'investimentos', nome: 'Caixinha', operacao: 'subtrai' }] });
    let r = upsertFlowItem(m, 'entradas', rec1);
    r = upsertFlowItem(r, 'saidas', aporte);
    r = upsertFlowItem(r, 'entradas', resgate);
    expect(r.emprestados[0].valor).toBe(764.72);
    expect(r.investimentos[0].valorBrl).toBe(650);
  });

  it('changing the link target moves the effect from the old target to the new one', () => {
    const m = month({
      dividas: [
        { id: 'a', categoria: 'Empréstimo', descricao: 'Banco', valor: 1_000 },
        { id: 'b', categoria: 'Financiamento', descricao: 'Casa', valor: 1_000 }
      ]
    });
    const pag = flow({ valor: 100, pago: true, vinculos: [{ alvo: 'dividas', nome: 'Banco', operacao: 'subtrai' }] });
    const r1 = upsertFlowItem(m, 'saidas', pag);
    const r2 = upsertFlowItem(r1, 'saidas', { ...pag, vinculos: [{ alvo: 'dividas', nome: 'Casa', operacao: 'subtrai' }] });
    expect(r2.dividas.map(d => d.valor)).toEqual([1_000, 900]);
  });
});

describe('generateNextMonth', () => {
  const source = month({
    id: '2026-12',
    saidas: [flow({ tipo: 'Moradia', descricao: 'Água', valor: 120, pago: true }), flow({ descricao: 'Avulso', valor: 50 })],
    investimentos: [inv({ ticker: 'ABC', quantidade: 2, moeda: 'USD', valorBrl: 0 })],
    dividas: [{ id: 'd', categoria: 'Financiamento', descricao: 'Casa', valor: 1_000 }]
  });
  const recs = [
    rec({ tipo: 'Moradia', descricao: 'Água' }),
    rec({ descricao: 'Financiamento', valorFixo: 2_000, mesInicial: '2025-08', parcelaTotal: 360 }),
    rec({ descricao: 'Acabou', valorFixo: 10, mesInicial: '2026-01', parcelaTotal: 12 }),
    rec({ descricao: 'Inativa', valorFixo: 10, ativo: false })
  ];
  const next = generateNextMonth(source, recs);

  it('creates flows only from active recurrences, unpaid', () => {
    expect(next.id).toBe('2027-01');
    expect(next.label).toBe('Jan 27');
    expect(next.saidas.map(i => i.descricao)).toEqual(['Água', 'Financiamento']);
    expect(next.saidas.every(i => !i.pago)).toBe(true);
  });
  it('leaves variable bills empty with the last value as a hint', () => {
    const agua = next.saidas.find(i => i.descricao === 'Água')!;
    expect(agua.valor).toBe(0);
    expect(agua.valorSugerido).toBe(120);
  });
  it('advances installments and carries balances', () => {
    expect(next.saidas.find(i => i.descricao === 'Financiamento')).toMatchObject({ parcelaAtual: 18, parcelaTotal: 360, valor: 2_000 });
    expect(next.dividas[0].valor).toBe(1_000);
    expect(next.investimentos[0].valorBrl).toBe(100);
  });
});

describe('vencimentosProximos', () => {
  const m = month({
    id: '2027-02',
    saidas: [
      flow({ descricao: 'atrasada', diaVencimento: 3 }),
      flow({ descricao: 'em 5 dias', diaVencimento: 15 }),
      flow({ descricao: 'longe', diaVencimento: 25 }),
      flow({ descricao: 'paga', diaVencimento: 12, pago: true }),
      flow({ descricao: 'dia 31 em fevereiro', diaVencimento: 31 })
    ]
  });
  it('lists unpaid overdue and upcoming bills, clamping the day to the month end', () => {
    expect(vencimentosProximos(m, '2027-02-10').map(v => [v.item.descricao, v.diasAte])).toEqual([
      ['atrasada', -7],
      ['em 5 dias', 5]
    ]);
    expect(vencimentosProximos(m, '2027-02-25').slice(-1)[0]).toMatchObject({ data: '2027-02-28', diasAte: 3 });
  });
});

describe('createEmptyMonth', () => {
  it('starts a month with no items and empty rates', () => {
    const m = createEmptyMonth('2027-03');
    expect(m.label).toBe('Mar 27');
    expect(calculateMonthSummary(m).saldoProjetado).toBe(0);
    expect(m.rates.precos).toEqual({});
  });
});

describe('applyRecurrenceToMonths', () => {
  const m = (id: string, over: Partial<MonthRecord> = {}) => month({ id, label: id, ...over });
  const all = [m('2025-12'), m('2026-01'), m('2026-02'), m('2026-03'), m('2027-01')];

  it('fills existing months of the selected year from the selected month when there are no installments', () => {
    const r = rec({ descricao: 'Caixinha', valorFixo: 100 });
    const changed = applyRecurrenceToMonths(r, all, '2026-02');
    expect(changed.map(x => x.id)).toEqual(['2026-02', '2026-03']);
    expect(changed[0].saidas[0]).toMatchObject({ descricao: 'Caixinha', valor: 100, pago: false, recorrenciaId: r.id });
  });

  it('starts at the installment-1 month and stops after the last installment', () => {
    const r = rec({ valorFixo: 50, mesInicial: '2026-02', parcelaTotal: 2 });
    const changed = applyRecurrenceToMonths(r, all, '2026-03');
    expect(changed.map(x => [x.id, x.saidas[0].parcelaAtual])).toEqual([['2026-02', 1], ['2026-03', 2]]);
  });

  it('skips months that already hold an equivalent item and never edits existing items', () => {
    const existing = flow({ descricao: 'Caixinha Marena', valor: 999, pago: true });
    const r = rec({ descricao: 'Caixinha', valorFixo: 100 });
    const changed = applyRecurrenceToMonths(r, [m('2026-02', { saidas: [existing] }), m('2026-03')], '2026-02');
    expect(changed.map(x => x.id)).toEqual(['2026-03']);
  });

  it('adds inflows to entradas and ignores inactive recurrences', () => {
    expect(applyRecurrenceToMonths(rec({ kind: 'entrada', valorFixo: 1 }), all, '2026-01')[0].entradas).toHaveLength(1);
    expect(applyRecurrenceToMonths(rec({ ativo: false }), all, '2026-01')).toEqual([]);
  });
});

describe('addRecurrenceToMonth', () => {
  it('adds to one month, using the previous month as the variable-value hint', () => {
    const r = rec({ descricao: 'Luz', valorFixo: null });
    const previous = month({ id: '2026-11', saidas: [flow({ descricao: 'Luz', valor: 80, recorrenciaId: r.id })] });
    const result = addRecurrenceToMonth(r, month({ id: '2026-12' }), previous);
    expect(result.status).toBe('added');
    if (result.status === 'added') expect(result.month.saidas[0]).toMatchObject({ valor: 0, valorSugerido: 80 });
  });

  it('reports why nothing was added', () => {
    const r = rec({ descricao: 'Luz', valorFixo: 1 });
    expect(addRecurrenceToMonth(r, month({ saidas: [flow({ descricao: 'Luz' })] })).status).toBe('exists');
    expect(addRecurrenceToMonth({ ...r, ativo: false }, month()).status).toBe('inactive');
    expect(addRecurrenceToMonth({ ...r, mesInicial: '2026-01', parcelaTotal: 2 }, month({ id: '2026-11' })).status).toBe('inactive');
  });
});

describe('deleted recurrences', () => {
  it('never generate items, neither in a new month nor in existing ones', () => {
    const gone = rec({ descricao: 'Luz', valorFixo: 1, excluidaEm: '2026-11-02T00:00:00Z' });
    expect(generateNextMonth(month(), [gone]).saidas).toEqual([]);
    expect(applyRecurrenceToMonths(gone, [month({ id: '2026-12' })], '2026-12')).toEqual([]);
    expect(addRecurrenceToMonth(gone, month()).status).toBe('inactive');
  });
});
