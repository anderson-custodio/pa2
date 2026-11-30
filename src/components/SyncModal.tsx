import React, { useEffect, useRef, useState } from 'react';
import { Download, Upload, Share2, X, Check, AlertTriangle } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { SyncSettings } from './SyncSettings';
import { exportDatabaseToJson, importDatabaseFromJson, markExported } from '../utils/db';

const isNative = Capacitor.isNativePlatform();
const backupFileName = () => `contas_db_${new Date().toISOString().slice(0, 10)}.json`;
const isCancel = (err: unknown) => /cancel/i.test(err instanceof Error ? err.message : String(err));

interface Props {
  onClose: () => void;
  onSyncComplete: () => void;
}

export const SyncModal: React.FC<Props> = ({ onClose, onSyncComplete }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [persisted, setPersisted] = useState<boolean | null>(null);

  useEffect(() => {
    if (!navigator.storage?.persisted) return setPersisted(false);
    navigator.storage.persisted().then(setPersisted, () => setPersisted(false));
  }, []);

  const handleDownloadJson = async () => {
    const json = await exportDatabaseToJson('Web');
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFileName();
    a.click();
    URL.revokeObjectURL(url);
    markExported();
    setError('');
    setStatus('Backup JSON exportado! Salve na pasta compartilhada do Google Drive.');
  };

  // The Android share sheet lists Drive ("Salvar no Drive") and lets the user pick the folder.
  const handleShareNative = async () => {
    setError('');
    try {
      const json = await exportDatabaseToJson(isNative ? 'Android' : 'Web-Share');
      const fileName = backupFileName();
      if (isNative) {
        const { uri } = await Filesystem.writeFile({
          path: fileName,
          data: json,
          directory: Directory.Cache,
          encoding: Encoding.UTF8
        });
        await Share.share({ title: 'Backup PA2', dialogTitle: 'Salvar backup do PA2', files: [uri] });
      } else {
        const file = new File([json], fileName, { type: 'application/json' });
        if (!navigator.canShare?.({ files: [file] })) return handleDownloadJson();
        await navigator.share({ title: 'Backup PA2', files: [file] });
      }
      markExported();
      setStatus('Backup enviado.');
    } catch (err: unknown) {
      if (isCancel(err)) return setStatus('Envio cancelado.');
      setStatus('');
      setError(`Erro ao enviar o backup: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setConflicts([]);
    if (importMode === 'replace' && !confirm('Substituir tudo apaga todos os dados locais e usa apenas o arquivo. Continuar?')) {
      return;
    }
    try {
      const text = await file.text();
      const result = await importDatabaseFromJson(text, importMode);
      setStatus(`Sincronizado! ${result.imported} meses novos, ${result.updated} atualizados.`);
      setConflicts(result.conflicts);
      onSyncComplete();
    } catch (err: unknown) {
      setStatus('');
      setError(`Erro ao importar: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">Backup e sincronização</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <SyncSettings />

        <hr className="border-slate-800" />

        <p className="text-xs text-slate-400 leading-relaxed">
          Seus dados ficam salvos localmente no aparelho (IndexedDB). Para sincronizar com sua esposa, exporte o arquivo JSON para a pasta compartilhada no Google Drive ou importe a versão mais recente dela.
        </p>
        <p className="text-[11px] text-slate-500 break-all">
          Armazenamento persistente: {persisted === null ? 'verificando...' : persisted ? 'sim' : 'não'} · origem:{' '}
          {window.location.protocol}//{window.location.host || '(arquivo local)'}
        </p>

        <div className={isNative ? 'grid grid-cols-1 gap-2.5' : 'grid grid-cols-2 gap-2.5'}>
          {!isNative && (
            <button
              onClick={handleDownloadJson}
              className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold py-3 px-3 rounded-xl transition"
            >
              <Download className="w-4 h-4" /> Baixar JSON
            </button>
          )}
          <button
            onClick={handleShareNative}
            className="flex items-center justify-center gap-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold py-3 px-3 rounded-xl transition"
          >
            <Share2 className="w-4 h-4" /> Enviar p/ Drive
          </button>
        </div>

        <div className="border-t border-slate-800 pt-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">Modo de Importação:</span>
            <select
              value={importMode}
              onChange={e => setImportMode(e.target.value as 'merge' | 'replace')}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-200"
            >
              <option value="merge">Mesclar (Mais recente vence)</option>
              <option value="replace">Substituir tudo</option>
            </select>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileImport}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold py-3 rounded-xl transition"
          >
            <Upload className="w-4 h-4" /> Importar JSON do Drive
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs p-3 rounded-xl">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {conflicts.length > 0 && (
          <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs p-3 rounded-xl">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Os meses a seguir foram editados nos dois aparelhos e sua versão local foi sobrescrita:{' '}
              {conflicts.join(', ')}.
            </span>
          </div>
        )}

        {status && (
          <div className="flex items-start gap-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs p-3 rounded-xl">
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{status}</span>
          </div>
        )}
      </div>
    </div>
  );
};
