import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Wallet,
  Landmark,
  BarChart3,
  CloudCog,
  CloudOff,
  RefreshCw,
  Check,
  AlertTriangle,
  CopyPlus,
  Calendar,
  Repeat
} from 'lucide-react';
import { db, getLastExportAt } from './utils/db';
import { WelcomeView } from './components/WelcomeView';
import { MonthRecord } from './types/finance';
import { calculateMonthSummary, generateNextMonth, shiftMonth, monthLabel } from './utils/calculations';
import { MonthlyFlowView } from './components/MonthlyFlowView';
import { PatrimonyView } from './components/PatrimonyView';
import { DashboardView } from './components/DashboardView';
import { RecurrencesView } from './components/RecurrencesView';
import { SyncModal } from './components/SyncModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startSync } from './sync/controller';
import { useSyncState } from './sync/useSync';

const SELECT_CLASS =
  'bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-100 focus:outline-none focus:border-emerald-500';

type Tab = 'fluxo' | 'patrimonio' | 'dashboard' | 'recorrencias';

const BACKUP_MAX_AGE_DAYS = 7;
const DAY_MS = 86_400_000;

const SYNC_INDICATORS = {
  syncing: { title: 'Sincronizando...', icon: <RefreshCw className="w-4 h-4 text-sky-400 animate-spin" /> },
  idle: { title: 'Sincronizado com a nuvem', icon: <Check className="w-4 h-4 text-emerald-400" /> },
  offline: { title: 'Sem conexão: sincroniza quando voltar', icon: <CloudOff className="w-4 h-4 text-amber-400" /> },
  error: { title: 'Erro na sincronização', icon: <AlertTriangle className="w-4 h-4 text-rose-400" /> }
} as const;

const backupWarning = (lastExportAt: number | null): string | null => {
  if (lastExportAt === null) return 'Sem backup';
  const days = Math.floor((Date.now() - lastExportAt) / DAY_MS);
  return days > BACKUP_MAX_AGE_DAYS ? `Backup há ${days} dias` : null;
};

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('fluxo');
  const [selectedMonthId, setSelectedMonthId] = useState<string>('');
  const [showSync, setShowSync] = useState(false);
  const [lastExportAt, setLastExportAt] = useState(getLastExportAt);
  const syncState = useSyncState();

  useEffect(() => {
    navigator.storage?.persist?.();
    startSync();
  }, []);

  const closeSync = () => {
    setShowSync(false);
    setLastExportAt(getLastExportAt());
  };

  const loadedMonths = useLiveQuery(() => db.months.orderBy('id').toArray(), []);
  const months = loadedMonths ?? [];

  useEffect(() => {
    if (months.length > 0 && (!selectedMonthId || !months.some(m => m.id === selectedMonthId))) {
      setSelectedMonthId(months[months.length - 1].id);
    }
  }, [months, selectedMonthId]);

  const currentMonth = months.find(m => m.id === selectedMonthId);
  const warning = syncState.status === 'idle' ? null : backupWarning(lastExportAt);
  const syncIndicator = syncState.status === 'off' ? null : SYNC_INDICATORS[syncState.status];
  const years = [...new Set(months.map(m => m.id.slice(0, 4)))];
  const selectedYear = selectedMonthId.slice(0, 4);

  const handleUpdateMonth = (update: (m: MonthRecord) => MonthRecord) =>
    db.transaction('rw', db.months, async () => {
      const fresh = await db.months.get(selectedMonthId);
      if (fresh) await db.months.put(update(fresh));
    });

  const handleCloneNextMonth = async () => {
    if (!currentMonth) return;
    const { contasSemValor } = calculateMonthSummary(currentMonth);
    const pendentes = currentMonth.saidas.filter(s => !s.pago).length;
    if (pendentes > 0 || contasSemValor > 0) {
      const next = monthLabel(shiftMonth(currentMonth.id, 1));
      const proceed = confirm(
        `Há ${pendentes} contas pendentes e ${contasSemValor} sem valor em ${currentMonth.label}. Criar ${next} mesmo assim?`
      );
      if (!proceed) return;
    }
    const nextMonth = generateNextMonth(currentMonth, await db.recorrencias.toArray());
    const exists = await db.months.get(nextMonth.id);
    if (exists) {
      alert(`O mês ${nextMonth.label} já existe!`);
      setSelectedMonthId(nextMonth.id);
      return;
    }
    await db.months.put(nextMonth);
    setSelectedMonthId(nextMonth.id);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur border-b border-slate-800/80">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-400" />
            <select
              aria-label="Ano"
              value={selectedYear}
              onChange={e => {
                const inYear = months.filter(m => m.id.startsWith(e.target.value));
                const sameMonth = inYear.find(m => m.id.slice(5) === selectedMonthId.slice(5));
                setSelectedMonthId((sameMonth ?? inYear[inYear.length - 1]).id);
              }}
              className={SELECT_CLASS}
            >
              {years.map(y => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              aria-label="Mês"
              value={selectedMonthId}
              onChange={e => setSelectedMonthId(e.target.value)}
              className={SELECT_CLASS}
            >
              {months
                .filter(m => m.id.startsWith(selectedYear))
                .map(m => (
                  <option key={m.id} value={m.id}>
                    {monthLabel(m.id).split(' ')[0]}
                  </option>
                ))}
            </select>

            <button
              onClick={handleCloneNextMonth}
              title="Criar o próximo mês a partir das recorrências"
              className="flex items-center gap-1 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-emerald-400 px-2.5 py-1.5 rounded-lg transition"
            >
              <CopyPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Novo mês</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {warning && (
              <button
                onClick={() => setShowSync(true)}
                className="text-[10px] font-medium px-2 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300"
              >
                {warning}
              </button>
            )}
            {syncIndicator && (
              <button
                onClick={() => setShowSync(true)}
                title={
                  syncState.status === 'error' && syncState.message
                    ? `${syncIndicator.title}: ${syncState.message}`
                    : syncIndicator.title
                }
                className="p-1.5"
              >
                {syncIndicator.icon}
              </button>
            )}
            <button
              onClick={() => setShowSync(true)}
              className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 px-3 py-1.5 rounded-lg transition"
            >
              <CloudCog className="w-4 h-4 text-sky-400" />
              <span>Backup</span>
            </button>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="max-w-3xl mx-auto px-4 pt-4">
        <ErrorBoundary>
          {loadedMonths?.length === 0 ? (
            <WelcomeView />
          ) : !currentMonth ? (
            <div className="text-center py-20 text-slate-500 text-sm">Carregando base local...</div>
          ) : (
            <>
              {activeTab === 'fluxo' && (
                <MonthlyFlowView month={currentMonth} onUpdate={handleUpdateMonth} />
              )}
              {activeTab === 'patrimonio' && (
                <PatrimonyView
                  month={currentMonth}
                  previousMonth={months.find(m => m.id === shiftMonth(currentMonth.id, -1))}
                  onUpdate={handleUpdateMonth}
                />
              )}
              {activeTab === 'dashboard' && (
                <DashboardView months={months} selectedMonthId={selectedMonthId} />
              )}
              {activeTab === 'recorrencias' && (
                <RecurrencesView selectedMonthId={selectedMonthId} />
              )}
            </>
          )}
        </ErrorBoundary>
      </main>

      {/* Navegação Inferior (Mobile-First) */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-slate-900/95 backdrop-blur border-t border-slate-800">
        <div className="max-w-3xl mx-auto flex">
          <button
            onClick={() => setActiveTab('fluxo')}
            className={`flex-1 py-3 flex flex-col items-center gap-1 text-xs font-medium transition ${
              activeTab === 'fluxo' ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span>Fluxo Mensal</span>
          </button>
          <button
            onClick={() => setActiveTab('patrimonio')}
            className={`flex-1 py-3 flex flex-col items-center gap-1 text-xs font-medium transition ${
              activeTab === 'patrimonio' ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Landmark className="w-5 h-5" />
            <span>Patrimônio</span>
          </button>
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex-1 py-3 flex flex-col items-center gap-1 text-xs font-medium transition ${
              activeTab === 'dashboard' ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span>Dashboard</span>
          </button>
          <button
            onClick={() => setActiveTab('recorrencias')}
            className={`flex-1 py-3 flex flex-col items-center gap-1 text-xs font-medium transition ${
              activeTab === 'recorrencias' ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Repeat className="w-5 h-5" />
            <span>Recorrências</span>
          </button>
        </div>
      </nav>

      {showSync && (
        <SyncModal
          onClose={closeSync}
          onSyncComplete={() => {}}
        />
      )}
    </div>
  );
}

export default App;
