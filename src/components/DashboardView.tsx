import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  ComposedChart,
  ReferenceLine,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend
} from 'recharts';
import { MonthRecord } from '../types/finance';
import { SEMAFORO, calculateMonthSummary, formatBRL, liquidityLadder } from '../utils/calculations';

interface Props {
  months: MonthRecord[];
  selectedMonthId: string;
}

type Period = 12 | 24 | 'all';

const PERIODS: { value: Period; label: string }[] = [
  { value: 12, label: '12 meses' },
  { value: 24, label: '24 meses' },
  { value: 'all', label: 'Tudo' }
];

const TIPO_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a78bfa', '#f43f5e', '#2dd4bf', '#64748b'];
const OTHERS = 'Outros';
const TOP_TIPOS = 6;

const compactBRL = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1
});
const axisBRL = (v: number) => compactBRL.format(v);
const tooltipBRL = (v: number) => formatBRL(v);
const tooltipStyle = { backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' };
const axisProps = { stroke: '#94a3b8', fontSize: 11 };

const ChartCard: React.FC<{ title: string; action?: React.ReactNode; children: React.ReactElement }> = ({
  title,
  action,
  children
}) => (
  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
    <div className="flex items-center justify-between mb-3">
      <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
      {action}
    </div>
    <div className="w-full">
      <ResponsiveContainer width="100%" height={224}>
        {children}
      </ResponsiveContainer>
    </div>
  </div>
);

export const DashboardView: React.FC<Props> = ({ months, selectedMonthId }) => {
  const [period, setPeriod] = useState<Period>(12);
  const [isolatedTipo, setIsolatedTipo] = useState<string | null>(null);

  const visibleMonths = useMemo(() => (period === 'all' ? months : months.slice(-period)), [months, period]);

  const chartData = useMemo(
    () =>
      visibleMonths.map(m => {
        const s = calculateMonthSummary(m);
        return {
          name: m.label,
          entradas: s.totalEntradas,
          saidas: s.totalSaidas,
          comprometimento: s.taxaComprometimento,
          saldoProjetado: s.saldoProjetado,
          patrimonioPotencial: s.patrimonioPotencial,
          vested: s.totalInvestimentos,
          naoVested: s.totalNaoVested,
          dividas: s.totalDividas,
          bensDireitos: s.totalBensDireitos,
          emprestados: s.totalEmprestados,
          gastosPorTipo: s.gastosPorTipo
        };
      }),
    [visibleMonths]
  );

  const { tipoData, tipoKeys } = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const row of chartData)
      for (const [tipo, valor] of Object.entries(row.gastosPorTipo)) totals[tipo] = (totals[tipo] ?? 0) + valor;
    const ranked = Object.entries(totals)
      .sort((a, b) => b[1] - a[1])
      .map(([tipo]) => tipo);
    const top = ranked.slice(0, TOP_TIPOS);
    const hasOthers = ranked.length > TOP_TIPOS;
    const data = chartData.map(row => {
      const point: Record<string, number | string> = { name: row.name };
      let others = 0;
      for (const [tipo, valor] of Object.entries(row.gastosPorTipo)) {
        if (top.includes(tipo)) point[tipo] = valor;
        else others += valor;
      }
      if (hasOthers) point[OTHERS] = others;
      return point;
    });
    return { tipoData: data, tipoKeys: hasOthers ? [...top, OTHERS] : top };
  }, [chartData]);

  const selectedMonth = months.find(m => m.id === selectedMonthId);
  const ladder = useMemo(() => (selectedMonth ? liquidityLadder(selectedMonth) : []), [selectedMonth]);

  const latest = chartData[chartData.length - 1];

  return (
    <div className="space-y-4">
      <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800">
        {PERIODS.map(p => (
          <button
            key={p.label}
            onClick={() => setPeriod(p.value)}
            className={`flex-1 py-2 rounded-lg text-xs font-medium transition ${
              period === p.value
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {latest && (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
            <span className="text-xs text-slate-400">Patrimônio líquido ({latest.name})</span>
            <p className="text-lg font-bold text-emerald-400">{formatBRL(latest.saldoProjetado)}</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
            <span className="text-xs text-slate-400">Patrimônio potencial</span>
            <p className="text-lg font-bold text-sky-400">{formatBRL(latest.patrimonioPotencial)}</p>
          </div>
        </div>
      )}

      <ChartCard title="Patrimônio líquido vs Patrimônio potencial">
        <AreaChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="name" {...axisProps} />
          <YAxis {...axisProps} tickFormatter={axisBRL} width={64} />
          <Tooltip contentStyle={tooltipStyle} formatter={tooltipBRL} />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Area type="monotone" dataKey="saldoProjetado" name="Patrimônio líquido" stroke="#10b981" fill="#10b981" fillOpacity={0.2} strokeWidth={2} />
          <Area type="monotone" dataKey="patrimonioPotencial" name="Patrimônio potencial" stroke="#38bdf8" fill="none" strokeWidth={2} strokeDasharray="4 3" />
        </AreaChart>
      </ChartCard>

      <ChartCard title="Entradas vs Saídas e % de comprometimento">
        <ComposedChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="name" {...axisProps} />
          <YAxis yAxisId="valor" {...axisProps} tickFormatter={axisBRL} width={64} />
          <YAxis yAxisId="taxa" orientation="right" {...axisProps} tickFormatter={v => `${v}%`} width={44} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v: number, name: string) => (name === 'Comprometimento' ? `${v.toFixed(1)}%` : formatBRL(v))}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Bar yAxisId="valor" dataKey="entradas" name="Entradas" fill="#10b981" radius={[3, 3, 0, 0]} />
          <Bar yAxisId="valor" dataKey="saidas" name="Saídas" fill="#f43f5e" radius={[3, 3, 0, 0]} />
          <ReferenceLine yAxisId="taxa" y={SEMAFORO.verde} stroke="#10b981" strokeDasharray="4 4" />
          <ReferenceLine yAxisId="taxa" y={SEMAFORO.amarelo} stroke="#f59e0b" strokeDasharray="4 4" />
          <Line yAxisId="taxa" type="monotone" dataKey="comprometimento" name="Comprometimento" stroke="#e2e8f0" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ChartCard>

      <ChartCard title="Investimentos: vested vs não vested">
        <AreaChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="name" {...axisProps} />
          <YAxis {...axisProps} tickFormatter={axisBRL} width={64} />
          <Tooltip contentStyle={tooltipStyle} formatter={tooltipBRL} />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Area type="monotone" stackId="inv" dataKey="vested" name="Vested" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.4} />
          <Area type="monotone" stackId="inv" dataKey="naoVested" name="Não vested" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.4} />
        </AreaChart>
      </ChartCard>

      <ChartCard title="Dívidas, Bens & Direitos e A receber">
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="name" {...axisProps} />
          <YAxis {...axisProps} tickFormatter={axisBRL} width={64} />
          <Tooltip contentStyle={tooltipStyle} formatter={tooltipBRL} />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Line type="monotone" dataKey="dividas" name="Dívidas" stroke="#f43f5e" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="bensDireitos" name="Bens & Direitos" stroke="#a78bfa" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="emprestados" name="A receber" stroke="#f59e0b" strokeWidth={2} dot={false} />
        </LineChart>
      </ChartCard>

      <ChartCard
        title={isolatedTipo ? `Gastos por categoria: ${isolatedTipo}` : 'Gastos por categoria'}
        action={
          isolatedTipo && (
            <button
              onClick={() => setIsolatedTipo(null)}
              className="text-[11px] px-2 py-1 rounded-lg bg-slate-800 text-slate-300 hover:text-slate-100 transition"
            >
              Mostrar todos
            </button>
          )
        }
      >
        <BarChart data={tipoData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="name" {...axisProps} />
          <YAxis {...axisProps} tickFormatter={axisBRL} width={64} />
          <Tooltip contentStyle={tooltipStyle} formatter={tooltipBRL} />
          <Legend
            wrapperStyle={{ fontSize: '11px', cursor: 'pointer' }}
            onClick={entry => {
              const tipo = String(entry.dataKey);
              setIsolatedTipo(current => (current === tipo ? null : tipo));
            }}
          />
          {tipoKeys.map((tipo, idx) =>
            isolatedTipo && isolatedTipo !== tipo ? null : (
              <Bar key={tipo} dataKey={tipo} stackId="gastos" fill={TIPO_COLORS[idx % TIPO_COLORS.length]} />
            )
          )}
        </BarChart>
      </ChartCard>

      {selectedMonth && (
        <ChartCard title={`Liquidez acumulada em ${selectedMonth.label}`}>
          <BarChart data={ladder}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="label" {...axisProps} />
            <YAxis {...axisProps} tickFormatter={axisBRL} width={64} />
            <Tooltip contentStyle={tooltipStyle} formatter={tooltipBRL} />
            <Bar dataKey="valor" name="Disponível até o prazo" fill="#2dd4bf" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ChartCard>
      )}
    </div>
  );
};
