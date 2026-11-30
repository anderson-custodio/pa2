import React, { useState } from 'react';
import { AlertTriangle, Cloud, RefreshCw } from 'lucide-react';
import { SyncState, configureSync, disableSync, getSyncConfig, syncNow } from '../sync/controller';
import { useSyncState } from '../sync/useSync';

const MIN_PASSPHRASE_LENGTH = 8;
const MINUTE_MS = 60_000;

const INPUT_CLASS =
  'w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500';

interface FormValues {
  url: string;
  publishableKey: string;
  email: string;
  password: string;
  passphrase: string;
  passphraseRepeat: string;
}

const EMPTY_FORM: FormValues = { url: '', publishableKey: '', email: '', password: '', passphrase: '', passphraseRepeat: '' };

const validate = (form: FormValues): string | null => {
  const url = form.url.trim();
  const key = form.publishableKey.trim();
  if (!url || !key || !form.email.trim() || !form.password || !form.passphrase || !form.passphraseRepeat) {
    return 'Preencha todos os campos.';
  }
  if (!url.startsWith('https://')) return 'A URL do projeto deve começar com https://.';
  if (key.startsWith('sb_secret_')) return 'Essa é a chave secreta. Use a chave publishable.';
  if (!key.startsWith('sb_publishable_') && !key.startsWith('eyJ')) return 'Chave publishable inválida.';
  if (form.passphrase !== form.passphraseRepeat) return 'As senhas de cifra não são iguais.';
  if (form.passphrase.length < MIN_PASSPHRASE_LENGTH) {
    return `A senha de cifra deve ter pelo menos ${MIN_PASSPHRASE_LENGTH} caracteres.`;
  }
  return null;
};

const formatAgo = (timestamp: number): string => {
  const minutes = Math.floor((Date.now() - timestamp) / MINUTE_MS);
  if (minutes < 1) return 'agora há pouco';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return `há ${Math.floor(hours / 24)} d`;
};

const statusLine = (state: SyncState): string => {
  switch (state.status) {
    case 'syncing':
      return 'Sincronizando...';
    case 'offline':
      return 'Sem conexão';
    case 'error':
      return `Erro: ${state.message ?? 'falha desconhecida'}`;
    default:
      return state.lastSyncAt ? `Sincronizado ${formatAgo(state.lastSyncAt)}` : 'Sincronizado';
  }
};

const ErrorBox: React.FC<{ message: string }> = ({ message }) => (
  <div className="flex items-start gap-2 bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs p-3 rounded-xl text-left">
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
    <span>{message}</span>
  </div>
);

const Field: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
  placeholder?: string;
  disabled: boolean;
}> = ({ label, value, onChange, secret, placeholder, disabled }) => (
  <label className="block space-y-1 text-left">
    <span className="text-[11px] font-medium text-slate-400">{label}</span>
    <input
      type={secret ? 'password' : 'text'}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      autoComplete={secret ? 'new-password' : 'off'}
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      className={INPUT_CLASS}
    />
  </label>
);

const SetupForm: React.FC = () => {
  const [form, setForm] = useState<FormValues>(EMPTY_FORM);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const setField = (field: keyof FormValues) => (value: string) => setForm(prev => ({ ...prev, [field]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate(form);
    if (problem) return setError(problem);
    setError('');
    setBusy(true);
    try {
      await configureSync(
        { url: form.url.trim(), publishableKey: form.publishableKey.trim(), email: form.email.trim() },
        form.password,
        form.passphrase
      );
      setForm(EMPTY_FORM);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Não foi possível ativar a sincronização.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} autoComplete="off" className="space-y-3">
      <p className="text-xs text-slate-400 leading-relaxed text-left">
        Os dados são cifrados no aparelho antes de ir para a nuvem. Se você perder a senha de cifra, a cópia da nuvem
        não pode ser lida.
      </p>
      <Field label="URL do projeto" value={form.url} onChange={setField('url')} placeholder="https://..." disabled={busy} />
      <Field label="Chave publishable" value={form.publishableKey} onChange={setField('publishableKey')} disabled={busy} />
      <Field label="E-mail da conta do casal" value={form.email} onChange={setField('email')} disabled={busy} />
      <Field label="Senha da conta" value={form.password} onChange={setField('password')} secret disabled={busy} />
      <Field label="Senha de cifra" value={form.passphrase} onChange={setField('passphrase')} secret disabled={busy} />
      <Field
        label="Repita a senha de cifra"
        value={form.passphraseRepeat}
        onChange={setField('passphraseRepeat')}
        secret
        disabled={busy}
      />
      {error && <ErrorBox message={error} />}
      <button
        type="submit"
        disabled={busy}
        className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold py-3 rounded-xl transition"
      >
        <Cloud className="w-4 h-4" /> {busy ? 'Ativando...' : 'Ativar sincronização'}
      </button>
    </form>
  );
};

const ConfiguredPanel: React.FC<{ state: SyncState }> = ({ state }) => {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const email = getSyncConfig()?.email;

  const handleSyncNow = async () => {
    setError('');
    setBusy(true);
    try {
      await syncNow();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Não foi possível sincronizar.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (!confirm('Desativar a sincronização neste aparelho? Os dados locais continuam salvos aqui.')) return;
    setError('');
    try {
      await disableSync();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Não foi possível desativar a sincronização.');
    }
  };

  return (
    <div className="space-y-3">
      <div className="text-xs space-y-1">
        <p className="text-slate-300 break-all">Conta: {email ?? '(desconhecida)'}</p>
        <p className={state.status === 'error' ? 'text-rose-300' : state.status === 'offline' ? 'text-amber-300' : 'text-slate-400'}>
          {statusLine(state)}
        </p>
      </div>

      {state.conflicts.length > 0 && (
        <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs p-3 rounded-xl">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Estes meses tinham edições locais que foram substituídas por uma versão mais nova da nuvem:{' '}
            {state.conflicts.join(', ')}.
          </span>
        </div>
      )}

      {error && <ErrorBox message={error} />}

      <button
        onClick={handleSyncNow}
        disabled={busy || state.status === 'syncing'}
        className="w-full flex items-center justify-center gap-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold py-3 rounded-xl transition"
      >
        <RefreshCw className={`w-4 h-4 ${busy || state.status === 'syncing' ? 'animate-spin' : ''}`} /> Sincronizar agora
      </button>
      <button
        onClick={handleDisable}
        className="w-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold py-3 rounded-xl transition"
      >
        Desativar neste aparelho
      </button>
      <p className="text-[11px] text-slate-500 leading-relaxed">
        Desativar só interrompe a sincronização neste aparelho. Os dados locais são mantidos e a cópia da nuvem não é
        apagada.
      </p>
    </div>
  );
};

export const SyncSettings: React.FC = () => {
  const state = useSyncState();

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-bold text-slate-100">Sincronização na nuvem</h3>
      {state.status === 'off' ? <SetupForm /> : <ConfiguredPanel state={state} />}
    </section>
  );
};
