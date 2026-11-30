import React, { useRef, useState } from 'react';
import { Upload, FilePlus2, Cloud } from 'lucide-react';
import { db, importDatabaseFromJson } from '../utils/db';
import { createEmptyMonth } from '../utils/calculations';
import { SyncSettings } from './SyncSettings';

export const WelcomeView: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSync, setShowSync] = useState(false);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await importDatabaseFromJson(await file.text(), 'replace');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Não foi possível importar o arquivo.');
    } finally {
      setBusy(false);
    }
  };

  const startFromScratch = () => db.months.put(createEmptyMonth(new Date().toISOString().slice(0, 7)));

  return (
    <div className="max-w-md mx-auto py-12 space-y-5 text-center">
      <div className="space-y-2">
        <h1 className="text-lg font-bold text-slate-100">Bem-vindo ao PA2 · Patrimônio a Dois</h1>
        <p className="text-sm text-slate-400 leading-relaxed">
          Os dados ficam só neste aparelho. Para começar, importe o backup JSON salvo no seu Drive
          (por exemplo, <code className="text-slate-300">contas_db.json</code>) ou comece um mês vazio.
        </p>
      </div>

      <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleImport} className="hidden" />
      <button
        onClick={() => fileInputRef.current?.click()}
        disabled={busy}
        className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold py-3 rounded-xl transition"
      >
        <Upload className="w-4 h-4" /> {busy ? 'Importando...' : 'Importar backup'}
      </button>
      <button
        onClick={startFromScratch}
        disabled={busy}
        className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-semibold py-3 rounded-xl transition"
      >
        <FilePlus2 className="w-4 h-4" /> Começar do zero
      </button>
      <button
        onClick={() => setShowSync(open => !open)}
        disabled={busy}
        className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-semibold py-3 rounded-xl transition"
      >
        <Cloud className="w-4 h-4" /> Configurar sincronização
      </button>
      {showSync && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <SyncSettings />
        </div>
      )}

      {error && (
        <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 p-3 rounded-xl">{error}</p>
      )}
    </div>
  );
};
